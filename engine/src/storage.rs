use std::{
    collections::HashSet,
    io::ErrorKind,
    sync::{
        Arc,
        atomic::{AtomicU64, Ordering},
    },
    time::Duration,
};

use bytes::Bytes;
use futures_util::{Stream, StreamExt, TryStreamExt, stream::BoxStream};
use object_store::{
    Error as StoreError, ObjectStore, ObjectStoreExt, WriteMultipart, local::LocalFileSystem,
    path::Path,
};
use tokio::{
    sync::{RwLock, RwLockReadGuard},
    task::spawn_blocking,
    time::timeout,
};

use crate::error::EngineError;

/// How long an upload may send nothing before it is given up.
const STALLED_AFTER: Duration = Duration::from_secs(30);

/// Parts of 5 MB that may wait to be written. More would only use more memory.
const WAITING_PARTS: usize = 2;

/// The only place that builds file keys. Keys use the dataset's id and never
/// the user's file name.
pub struct Storage {
    store: Arc<dyn ObjectStore>,
    /// The same store again when files are on this computer. See `delete`.
    local: Option<Arc<LocalFileSystem>>,
    uploads: AtomicU64,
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

    fn new(store: Arc<dyn ObjectStore>) -> Self {
        Self {
            store,
            local: None,
            uploads: AtomicU64::new(0),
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
        let original = key(dataset_id, "original.csv");
        let kept = self.unless_deleted(dataset_id).await?;
        if self.has_original(dataset_id).await? {
            return Err(EngineError::AlreadyUploaded);
        }

        // Two uploads for one dataset at the same time need different names.
        let number = self.uploads.fetch_add(1, Ordering::Relaxed);
        let incoming = key(dataset_id, &format!("incoming-{number}"));

        let mut upload = WriteMultipart::new(self.store.put_multipart(&incoming).await?);
        // An upload can take long, and a deletion must not wait for it.
        drop(kept);
        let received = self.receive(dataset_id, &mut upload, body, max_bytes).await;

        // Held until the end. A deletion waits for the final file, then takes it.
        let Ok(_kept) = self.unless_deleted(dataset_id).await else {
            // Fails if the deletion already took the half-written file.
            let _ = upload.abort().await;
            return Err(EngineError::FileNotFound);
        };
        if let Err(error) = received {
            upload.abort().await?;
            return Err(error);
        }
        upload.finish().await?;

        let moved = self.store.rename_if_not_exists(&incoming, &original).await;
        if let Err(error) = moved {
            self.store.delete(&incoming).await?;
            return Err(match error {
                StoreError::AlreadyExists { .. } => EngineError::AlreadyUploaded,
                other => other.into(),
            });
        }
        Ok(())
    }

    /// Starts a clean file. It cannot be seen before `finish_clean`.
    pub async fn start_clean(
        &self,
        dataset_id: &str,
        run_id: &str,
    ) -> Result<WriteMultipart, EngineError> {
        let key = run_key(dataset_id, run_id, "csv");
        let _kept = self.unless_deleted(dataset_id).await?;
        let file = self.store.put_multipart(&key).await?;
        Ok(WriteMultipart::new(file))
    }

    /// Adds a piece to a clean file. Stops if the dataset was deleted.
    pub async fn add_to_clean(
        &self,
        dataset_id: &str,
        file: &mut WriteMultipart,
        piece: Bytes,
    ) -> Result<(), EngineError> {
        drop(self.unless_deleted(dataset_id).await?);
        file.wait_for_capacity(WAITING_PARTS).await?;
        file.put(piece);
        Ok(())
    }

    /// Makes a clean file visible with its preview and result, then removes the
    /// earlier runs of this dataset.
    pub async fn finish_clean(
        &self,
        dataset_id: &str,
        run_id: &str,
        file: WriteMultipart,
        preview: Vec<u8>,
        result: Vec<u8>,
    ) -> Result<(), EngineError> {
        // Held until the end, so a deletion waits and then takes all of it.
        let Ok(_kept) = self.unless_deleted(dataset_id).await else {
            let _ = file.abort().await;
            return Err(EngineError::FileNotFound);
        };
        file.finish().await?;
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
        upload: &mut WriteMultipart,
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
            upload.wait_for_capacity(WAITING_PARTS).await?;
            upload.put(piece);
        }

        if received == 0 {
            return Err(EngineError::EmptyFile);
        }
        Ok(())
    }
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
        fs::write(datasets.join("id/incoming-0#1"), "half").unwrap();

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
            let body = pieces(&["first"]).chain(rest);

            let (upload, ()) =
                tokio::join!(storage.store_original("id", Box::pin(body), 100), async {
                    barrier.wait().await;
                    assert_eq!(files(folder.path()).len(), 1);
                    storage.delete("id").await.unwrap();
                    barrier.wait().await;
                });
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
