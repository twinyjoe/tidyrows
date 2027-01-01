use std::{collections::HashSet, io::ErrorKind, sync::Arc, time::Duration};

use bytes::Bytes;
use futures_util::{Stream, StreamExt, TryStreamExt, stream::BoxStream};
use object_store::{
    ClientOptions, Error as StoreError, ObjectStore, ObjectStoreExt, aws::AmazonS3Builder,
    buffered::BufWriter, local::LocalFileSystem, path::Path,
};
use tokio::{
    io::AsyncWriteExt,
    sync::{Mutex, RwLock, RwLockReadGuard},
    task::spawn_blocking,
    time::timeout,
};

use crate::error::EngineError;

/// How long an upload may send nothing before it is given up.
const STALLED_AFTER: Duration = Duration::from_secs(30);

/// A smaller file is written in one go, a larger one in parts of this size. S3
/// allows no smaller parts.
const PART_BYTES: usize = 5 * 1024 * 1024;

/// Parts that may wait to be written. More would only use more memory.
const WAITING_PARTS: usize = 2;

/// How long a bucket may send nothing before the request counts as failed.
const SILENT_FOR: Duration = Duration::from_secs(60);

/// Where files go when they are not on this computer. Works with every service
/// that understands the S3 API, such as Backblaze B2.
pub struct Bucket {
    pub endpoint: String,
    pub region: String,
    pub name: String,
    pub key_id: String,
    pub secret_key: String,
}

/// The only place that builds file keys. Keys use the dataset's id and never
/// the user's file name.
pub struct Storage {
    store: Arc<dyn ObjectStore>,
    /// The same store again when files are on this computer. See `delete`.
    local: Option<Arc<LocalFileSystem>>,
    /// Held while an original is made visible, so only one can win. B2 does not
    /// say that it can check this itself. It is enough with one engine.
    finishing: Mutex<()>,
    /// Datasets deleted since the engine started. Whatever is still working on
    /// one of them must not write its files again. Ids are never reused.
    deleted: RwLock<HashSet<String>>,
}

impl Storage {
    /// Keeps files in a folder on this computer and creates it if needed.
    pub fn local(folder: &std::path::Path) -> Result<Self, String> {
        std::fs::create_dir_all(folder)
            .map_err(|error| format!("cannot create {}: {error}", folder.display()))?;
        let store = LocalFileSystem::new_with_prefix(folder)
            .map_err(|error| format!("cannot use {}: {error}", folder.display()))?;
        let store = Arc::new(store);
        Ok(Self {
            local: Some(Arc::clone(&store)),
            ..Self::new(store)
        })
    }

    /// Keeps files in a bucket. Does not connect yet, see `check`.
    pub fn bucket(bucket: Bucket) -> Result<Self, String> {
        // The usual limit is 30 seconds for a whole answer. A clean file goes to
        // the browser while it is read, which takes longer on a slow connection.
        let client = ClientOptions::new()
            .with_allow_http(bucket.endpoint.starts_with("http://"))
            .with_timeout_disabled()
            .with_read_timeout(SILENT_FOR);
        let store = AmazonS3Builder::new()
            .with_endpoint(bucket.endpoint)
            .with_region(bucket.region)
            .with_bucket_name(bucket.name)
            .with_access_key_id(bucket.key_id)
            .with_secret_access_key(bucket.secret_key)
            .with_client_options(client)
            .build()
            .map_err(|error| format!("cannot use the bucket: {error}"))?;
        Ok(Self::new(Arc::new(store)))
    }

    /// Fails if the storage cannot be used, such as with a wrong key or bucket.
    pub async fn check(&self) -> Result<(), EngineError> {
        // Asking for one file would not do: a missing bucket gives the same
        // answer as a missing file.
        let nothing = Path::from("startup-check");
        self.store.list(Some(&nothing)).try_next().await?;
        Ok(())
    }

    fn new(store: Arc<dyn ObjectStore>) -> Self {
        Self {
            store,
            local: None,
            finishing: Mutex::default(),
            deleted: RwLock::default(),
        }
    }

    #[cfg(test)]
    pub fn in_memory() -> Self {
        Self::new(Arc::new(object_store::memory::InMemory::new()))
    }

    pub async fn has_original(&self, dataset_id: &str) -> Result<bool, EngineError> {
        match self.store.head(&key(dataset_id, "original.csv")).await {
            Ok(_) => Ok(true),
            Err(StoreError::NotFound { .. }) => Ok(false),
            Err(error) => Err(error.into()),
        }
    }

    /// Reads the whole file into memory.
    pub async fn read_original(&self, dataset_id: &str) -> Result<Bytes, EngineError> {
        let file = self.read(&key(dataset_id, "original.csv")).await?;
        file.ok_or(EngineError::FileNotFound)
    }

    /// The stored result of an analysis, if it has ended.
    pub async fn read_analysis(&self, dataset_id: &str) -> Result<Option<Bytes>, EngineError> {
        self.read(&key(dataset_id, "analysis.json")).await
    }

    pub async fn write_analysis(&self, dataset_id: &str, json: Vec<u8>) -> Result<(), EngineError> {
        let key = key(dataset_id, "analysis.json");
        let _kept = self.unless_deleted(dataset_id).await?;
        self.store.put(&key, json.into()).await?;
        Ok(())
    }

    /// Stores a file that arrives in pieces. It appears under its final key only
    /// when it is complete, and never replaces a file that is already there.
    pub async fn store_original<E>(
        &self,
        dataset_id: &str,
        body: impl Stream<Item = Result<Bytes, E>> + Unpin,
        max_bytes: u64,
    ) -> Result<(), EngineError> {
        drop(self.unless_deleted(dataset_id).await?);
        if self.has_original(dataset_id).await? {
            return Err(EngineError::AlreadyUploaded);
        }

        // Nobody can see the file before `finish`, or after `abort`.
        let mut upload = self.writer(key(dataset_id, "original.csv"));
        let mut received = self.receive(dataset_id, &mut upload, body, max_bytes).await;

        // Both are held until the end. Another upload then finds this original,
        // and a deletion waits for it, then takes it.
        let _only_one = self.finishing.lock().await;
        let kept = self.unless_deleted(dataset_id).await;
        if received.is_ok() {
            received = match &kept {
                Err(_) => Err(EngineError::FileNotFound),
                // It was not there at the start, but an upload can take long.
                Ok(_) => match self.has_original(dataset_id).await {
                    Ok(false) => Ok(()),
                    Ok(true) => Err(EngineError::AlreadyUploaded),
                    Err(error) => Err(error),
                },
            };
        }
        if let Err(error) = received {
            // Fails if a deletion already took the half-written file.
            let _ = upload.abort().await;
            return Err(error);
        }
        finish(upload).await
    }

    fn writer(&self, key: Path) -> BufWriter {
        BufWriter::with_capacity(Arc::clone(&self.store), key, PART_BYTES)
            .with_max_concurrency(WAITING_PARTS)
    }

    /// Starts a clean file. It cannot be seen before `finish_clean`.
    pub async fn start_clean(
        &self,
        dataset_id: &str,
        run_id: &str,
    ) -> Result<BufWriter, EngineError> {
        drop(self.unless_deleted(dataset_id).await?);
        Ok(self.writer(run_key(dataset_id, run_id, "csv")))
    }

    /// Adds a piece to a clean file. Stops if the dataset was deleted.
    pub async fn add_to_clean(
        &self,
        dataset_id: &str,
        file: &mut BufWriter,
        piece: Bytes,
    ) -> Result<(), EngineError> {
        drop(self.unless_deleted(dataset_id).await?);
        file.put(piece).await?;
        Ok(())
    }

    /// Makes a clean file visible with its preview and result, then removes the
    /// earlier runs of this dataset.
    pub async fn finish_clean(
        &self,
        dataset_id: &str,
        run_id: &str,
        mut file: BufWriter,
        preview: Vec<u8>,
        result: Vec<u8>,
    ) -> Result<(), EngineError> {
        // Held until the end, so a deletion waits and then takes all of it.
        let Ok(_kept) = self.unless_deleted(dataset_id).await else {
            let _ = file.abort().await;
            return Err(EngineError::FileNotFound);
        };
        finish(file).await?;
        let new = ["csv", "preview.json", "json"].map(|kind| run_key(dataset_id, run_id, kind));
        self.store.put(&new[1], preview.into()).await?;
        // The result comes last, because it says that the rest is there.
        self.store.put(&new[2], result.into()).await?;

        let runs = Path::from_iter(["datasets", dataset_id, "runs"]);
        let files = self.store.list(Some(&runs));
        let old = files
            .map_ok(|file| file.location)
            .try_filter(move |key| std::future::ready(!new.contains(key)))
            .boxed();
        self.delete_all(old).await
    }

    /// Stores why a run failed. The clean file of an earlier run stays.
    pub async fn write_failed_run(
        &self,
        dataset_id: &str,
        run_id: &str,
        result: Vec<u8>,
    ) -> Result<(), EngineError> {
        let _kept = self.unless_deleted(dataset_id).await?;
        let key = run_key(dataset_id, run_id, "json");
        self.store.put(&key, result.into()).await?;
        Ok(())
    }

    /// The stored result of a run, if it has ended.
    pub async fn read_run(
        &self,
        dataset_id: &str,
        run_id: &str,
    ) -> Result<Option<Bytes>, EngineError> {
        self.read(&run_key(dataset_id, run_id, "json")).await
    }

    pub async fn read_preview(&self, dataset_id: &str, run_id: &str) -> Result<Bytes, EngineError> {
        let preview = self
            .read(&run_key(dataset_id, run_id, "preview.json"))
            .await?;
        preview.ok_or(EngineError::FileNotFound)
    }

    /// The clean file as a stream, with its size.
    pub async fn open_clean(
        &self,
        dataset_id: &str,
        run_id: &str,
    ) -> Result<(u64, impl Stream<Item = Result<Bytes, StoreError>> + use<>), EngineError> {
        match self.store.get(&run_key(dataset_id, run_id, "csv")).await {
            Ok(file) => Ok((file.meta.size, file.into_stream())),
            Err(StoreError::NotFound { .. }) => Err(EngineError::FileNotFound),
            Err(error) => Err(error.into()),
        }
    }

    /// Deletes everything stored for a dataset, for good. It is safe to repeat,
    /// also while the file is still being uploaded, analysed or cleaned.
    pub async fn delete(&self, dataset_id: &str) -> Result<(), EngineError> {
        let folder = Path::from_iter(["datasets", dataset_id]);
        // An empty id would mean the folder with everyone's files.
        if folder.parts().count() != 2 {
            return Err(EngineError::Internal);
        }
        // From here on nothing new is written for this dataset.
        self.deleted.write().await.insert(dataset_id.to_owned());

        match &self.local {
            Some(local) => {
                // The store does not list half-written files, which stay behind
                // when the engine is killed. So the whole folder has to go.
                let folder = local.path_to_filesystem(&folder)?;
                let removed = spawn_blocking(move || std::fs::remove_dir_all(folder))
                    .await
                    .map_err(|_| EngineError::Internal)?;
                match removed {
                    Err(error) if error.kind() != ErrorKind::NotFound => {
                        Err(EngineError::Storage(StoreError::Generic {
                            store: "LocalFileSystem",
                            source: error.into(),
                        }))
                    }
                    _ => Ok(()),
                }
            }
            None => {
                let files = self.store.list(Some(&folder));
                let keys = files.map_ok(|file| file.location).boxed();
                self.delete_all(keys).await
            }
        }
    }

    async fn delete_all(
        &self,
        keys: BoxStream<'static, Result<Path, StoreError>>,
    ) -> Result<(), EngineError> {
        let mut results = self.store.delete_stream(keys);
        while let Some(result) = results.next().await {
            match result {
                Ok(_) | Err(StoreError::NotFound { .. }) => {}
                Err(error) => return Err(error.into()),
            }
        }
        Ok(())
    }

    async fn read(&self, key: &Path) -> Result<Option<Bytes>, EngineError> {
        match self.store.get(key).await {
            Ok(file) => Ok(Some(file.bytes().await?)),
            Err(StoreError::NotFound { .. }) => Ok(None),
            Err(error) => Err(error.into()),
        }
    }

    /// Gives an error for a deleted dataset. Otherwise a deletion waits until
    /// the result is dropped, so hold it while writing.
    async fn unless_deleted(
        &self,
        dataset_id: &str,
    ) -> Result<RwLockReadGuard<'_, HashSet<String>>, EngineError> {
        let deleted = self.deleted.read().await;
        if deleted.contains(dataset_id) {
            return Err(EngineError::FileNotFound);
        }
        Ok(deleted)
    }

    async fn receive<E>(
        &self,
        dataset_id: &str,
        upload: &mut BufWriter,
        mut body: impl Stream<Item = Result<Bytes, E>> + Unpin,
        max_bytes: u64,
    ) -> Result<(), EngineError> {
        let mut received = 0;
        while let Some(piece) = timeout(STALLED_AFTER, body.next())
            .await
            .map_err(|_| EngineError::UploadInterrupted)?
        {
            let piece = piece.map_err(|_| EngineError::UploadInterrupted)?;
            received += piece.len() as u64;
            if received > max_bytes {
                return Err(EngineError::FileTooLarge);
            }
            // Stops at once instead of receiving the rest for nothing.
            drop(self.unless_deleted(dataset_id).await?);
            upload.put(piece).await?;
        }

        if received == 0 {
            return Err(EngineError::EmptyFile);
        }
        Ok(())
    }
}

/// Writes the rest of a file and makes it visible.
async fn finish(mut file: BufWriter) -> Result<(), EngineError> {
    // The writer wraps the storage's error in a general one.
    file.shutdown().await.map_err(|error| {
        let error = error.downcast::<StoreError>();
        error.map_or(EngineError::Internal, EngineError::Storage)
    })
}

/// Ids with characters such as `/` are escaped, so a key cannot leave its folder.
fn key(dataset_id: &str, file: &str) -> Path {
    Path::from_iter(["datasets", dataset_id, file])
}

fn run_key(dataset_id: &str, run_id: &str, kind: &str) -> Path {
    let file = format!("{run_id}.{kind}");
    Path::from_iter(["datasets", dataset_id, "runs", &file])
}

#[cfg(test)]
mod tests {
    use std::{convert::Infallible, fs, path::PathBuf};

    use futures_util::stream;
    use tempfile::{TempDir, tempdir};

    use super::*;

    fn pieces(text: &[&'static str]) -> impl Stream<Item = Result<Bytes, Infallible>> + Unpin {
        stream::iter(text.iter().map(|t| Ok(Bytes::from(*t))).collect::<Vec<_>>())
    }

    fn storage() -> (TempDir, Storage) {
        let folder = tempdir().unwrap();
        let storage = Storage::local(folder.path()).unwrap();
        (folder, storage)
    }

    /// Every file below a folder, so leftovers are noticed.
    fn files(folder: &std::path::Path) -> Vec<PathBuf> {
        let mut found = Vec::new();
        for entry in fs::read_dir(folder).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                found.extend(files(&path));
            } else {
                found.push(path);
            }
        }
        found
    }

    #[tokio::test]
    async fn joins_the_pieces_into_one_file() {
        let (folder, storage) = storage();
        let body = pieces(&["a,b\n", "1,", "2\n"]);
        storage.store_original("id", body, 8).await.unwrap();

        let file = folder.path().join("datasets/id/original.csv");
        assert_eq!(fs::read(file).unwrap(), b"a,b\n1,2\n");
        assert_eq!(files(&folder.path().join("datasets/id")).len(), 1);
    }

    #[tokio::test]
    async fn joins_the_parts_of_a_large_file() {
        let (folder, storage) = storage();
        // Every line is different, so a part in the wrong place would show.
        let text: String = (0..1_500_000).map(|n| format!("{n},x\n")).collect();
        let text = Bytes::from(text);
        assert!(text.len() > 2 * PART_BYTES);
        let chunks: Vec<_> = (0..text.len())
            .step_by(70_000)
            .map(|at| Ok::<_, Infallible>(text.slice(at..text.len().min(at + 70_000))))
            .collect();
        let size = text.len() as u64;
        storage
            .store_original("id", stream::iter(chunks), size)
            .await
            .unwrap();

        assert!(storage.read_original("id").await.unwrap() == text);
        assert_eq!(files(&folder.path().join("datasets/id")).len(), 1);
    }

    #[tokio::test]
    async fn never_replaces_an_original() {
        let (folder, storage) = storage();
        storage
            .store_original("id", pieces(&["first"]), 100)
            .await
            .unwrap();

        let second = storage.store_original("id", pieces(&["second"]), 100).await;
        assert!(matches!(second, Err(EngineError::AlreadyUploaded)));
        let file = folder.path().join("datasets/id/original.csv");
        assert_eq!(fs::read(file).unwrap(), b"first");
    }

    #[tokio::test]
    async fn only_one_of_two_uploads_at_the_same_time_wins() {
        let (folder, storage) = storage();
        // Both wait until the other has also found no original.
        let barrier = &tokio::sync::Barrier::new(2);
        let upload = |text: &'static str| {
            let body = stream::once(async move {
                barrier.wait().await;
                Ok::<_, Infallible>(Bytes::from(text))
            });
            storage.store_original("id", Box::pin(body), 100)
        };
        let (a, b) = tokio::join!(upload("a"), upload("b"));

        assert_ne!(a.is_ok(), b.is_ok());
        let lost = if a.is_ok() { b } else { a };
        assert!(matches!(lost, Err(EngineError::AlreadyUploaded)));
        assert_eq!(files(&folder.path().join("datasets/id")).len(), 1);
    }

    #[tokio::test]
    async fn a_failed_upload_leaves_nothing_behind() {
        let (folder, storage) = storage();

        let result = storage
            .store_original("id", pieces(&["12345", "6"]), 5)
            .await;
        assert!(matches!(result, Err(EngineError::FileTooLarge)));

        let result = storage.store_original("id", pieces(&[]), 5).await;
        assert!(matches!(result, Err(EngineError::EmptyFile)));

        let broken = stream::iter([Ok(Bytes::from("12")), Err("connection lost")]);
        let result = storage.store_original("id", broken, 5).await;
        assert!(matches!(result, Err(EngineError::UploadInterrupted)));

        assert_eq!(files(folder.path()), Vec::<PathBuf>::new());

        // The same dataset can still be uploaded properly.
        storage
            .store_original("id", pieces(&["12345"]), 5)
            .await
            .unwrap();
    }

    #[tokio::test(start_paused = true)]
    async fn gives_up_on_an_upload_that_stops_sending() {
        let storage = Storage::in_memory();
        let silent = stream::pending::<Result<Bytes, Infallible>>();
        let result = storage.store_original("id", silent, 5).await;
        assert!(matches!(result, Err(EngineError::UploadInterrupted)));
    }

    #[tokio::test]
    async fn an_id_cannot_leave_the_folder() {
        let (folder, storage) = storage();
        for id in ["../../outside", "..", "/etc", "a/b"] {
            storage.store_original(id, pieces(&["x"]), 5).await.unwrap();
        }
        let datasets = folder.path().join("datasets");
        let files = files(folder.path());
        assert_eq!(files.len(), 4);
        for file in files {
            // One folder for the id, directly below `datasets`.
            assert_eq!(file.parent().unwrap().parent().unwrap(), datasets);
        }
    }

    #[tokio::test]
    async fn deletes_everything_of_one_dataset() {
        let (folder, storage) = storage();
        for id in ["id", "other"] {
            storage.store_original(id, pieces(&["x"]), 5).await.unwrap();
            storage.write_analysis(id, b"{}".to_vec()).await.unwrap();
        }
        // What an engine that is killed during an upload leaves behind.
        let datasets = folder.path().join("datasets");
        fs::write(datasets.join("id/original.csv#1"), "half").unwrap();

        storage.delete("id").await.unwrap();
        assert!(!datasets.join("id").exists());
        assert_eq!(files(&datasets.join("other")).len(), 2);

        // Nothing is left, and asking again is fine.
        storage.delete("id").await.unwrap();
        storage.delete("never-uploaded").await.unwrap();
    }

    #[tokio::test]
    async fn deletes_from_a_store_without_folders() {
        let storage = Storage::in_memory();
        for id in ["id", "id-2"] {
            storage.store_original(id, pieces(&["x"]), 5).await.unwrap();
        }
        storage.delete("id").await.unwrap();
        storage.delete("id").await.unwrap();
        assert!(!storage.has_original("id").await.unwrap());
        assert!(storage.has_original("id-2").await.unwrap());
    }

    /// Needs a bucket, so it runs only when asked for:
    /// `cargo test real_bucket -- --ignored`. It uses the `S3_` settings from
    /// engine/.env and removes what it stores.
    #[tokio::test]
    #[ignore = "needs the settings of a bucket"]
    async fn works_with_a_real_bucket() {
        let _ = dotenvy::from_path(".env");
        let storage = crate::config::open_storage(|name| match name {
            "STORAGE_BACKEND" => Some("s3".to_string()),
            _ => std::env::var(name).ok(),
        })
        .unwrap();
        storage.check().await.unwrap();

        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap();
        let id = &format!("test-{}", now.as_nanos());
        let other = &format!("{id}-2");
        // One that fits into a single request, and one of three parts.
        let small = Bytes::from("a,b\n1,2\n");
        let large: String = (0..1_500_000).map(|n| format!("{n},x\n")).collect();
        let large = Bytes::from(large);
        let upload = async |id: &str, text: &Bytes| {
            let pieces = (0..text.len())
                .step_by(70_000)
                .map(|at| Ok::<_, Infallible>(text.slice(at..text.len().min(at + 70_000))));
            let body = stream::iter(pieces.collect::<Vec<_>>());
            storage.store_original(id, body, 20_000_000).await
        };

        upload(other, &small).await.unwrap();
        upload(id, &large).await.unwrap();
        let second = upload(id, &small).await;
        assert!(matches!(second, Err(EngineError::AlreadyUploaded)));
        assert!(storage.read_original(id).await.unwrap() == large);
        assert!(storage.read_original(other).await.unwrap() == small);

        // Given up after the first part was already sent.
        let half = format!("{id}-half");
        let body = stream::iter([Ok(large.slice(..6_000_000)), Err("connection lost")]);
        let stopped = storage.store_original(&half, body, 20_000_000).await;
        assert!(matches!(stopped, Err(EngineError::UploadInterrupted)));
        assert!(!storage.has_original(&half).await.unwrap());

        assert_eq!(storage.read_analysis(id).await.unwrap(), None);
        storage.write_analysis(id, b"{}".to_vec()).await.unwrap();
        for (run, text) in [("first", &small), ("second", &large)] {
            let mut file = storage.start_clean(id, run).await.unwrap();
            for at in (0..text.len()).step_by(70_000) {
                let piece = text.slice(at..text.len().min(at + 70_000));
                storage.add_to_clean(id, &mut file, piece).await.unwrap();
            }
            let (preview, result) = (b"[]".to_vec(), b"{}".to_vec());
            storage
                .finish_clean(id, run, file, preview, result)
                .await
                .unwrap();
            let (size, file) = storage.open_clean(id, run).await.unwrap();
            let pieces: Vec<Bytes> = file.try_collect().await.unwrap();
            assert_eq!(size, text.len() as u64);
            assert!(pieces.concat() == text[..]);
        }
        // Only the newest clean file stays.
        assert!(storage.open_clean(id, "first").await.is_err());

        for _ in 0..2 {
            storage.delete(id).await.unwrap();
        }
        assert!(!storage.has_original(id).await.unwrap());
        assert!(storage.open_clean(id, "second").await.is_err());
        // Its name starts the same way.
        assert!(storage.has_original(other).await.unwrap());
        storage.delete(other).await.unwrap();
    }

    #[tokio::test]
    async fn a_deleted_dataset_stays_deleted() {
        let (folder, storage) = storage();
        storage.delete("id").await.unwrap();

        let upload = storage.store_original("id", pieces(&["x"]), 5).await;
        assert!(matches!(upload, Err(EngineError::FileNotFound)));
        let analysis = storage.write_analysis("id", b"{}".to_vec()).await;
        assert!(matches!(analysis, Err(EngineError::FileNotFound)));
        assert_eq!(files(folder.path()), Vec::<PathBuf>::new());
    }

    #[tokio::test]
    async fn deleting_stops_an_upload_that_is_still_arriving() {
        // Deleted before another piece arrives, and deleted before the end.
        for later in [vec!["more"], vec![]] {
            let (folder, storage) = storage();
            let barrier = &tokio::sync::Barrier::new(2);
            let rest = stream::once(async move {
                barrier.wait().await; // The first piece has arrived.
                barrier.wait().await; // The dataset is deleted.
                stream::iter(later.into_iter().map(|t| Ok::<_, Infallible>(t.into())))
            })
            .flatten();
            // Large enough to be written before the rest arrives.
            let first = Bytes::from(vec![b'x'; PART_BYTES + 1]);
            let body = stream::iter([Ok(first)]).chain(rest);

            let (upload, ()) = tokio::join!(
                storage.store_original("id", Box::pin(body), 10_000_000),
                async {
                    barrier.wait().await;
                    assert_eq!(files(folder.path()).len(), 1);
                    storage.delete("id").await.unwrap();
                    barrier.wait().await;
                }
            );
            assert!(matches!(upload, Err(EngineError::FileNotFound)));
            assert_eq!(files(folder.path()), Vec::<PathBuf>::new());
        }
    }

    #[tokio::test]
    async fn deleting_a_strange_id_touches_nothing_else() {
        let (folder, storage) = storage();
        storage
            .store_original("id", pieces(&["x"]), 5)
            .await
            .unwrap();
        assert!(storage.delete("").await.is_err());
        for id in ["..", ".", "../datasets", "/", "id/original.csv", "*"] {
            let _ = storage.delete(id).await;
        }
        assert_eq!(files(folder.path()).len(), 1);
    }
}
