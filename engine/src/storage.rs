use std::{
    sync::{
        Arc,
        atomic::{AtomicU64, Ordering},
    },
    time::Duration,
};

use bytes::Bytes;
use futures_util::{Stream, StreamExt};
use object_store::{
    Error as StoreError, ObjectStore, ObjectStoreExt, WriteMultipart, local::LocalFileSystem,
    path::Path,
};
use tokio::time::timeout;

use crate::error::EngineError;

/// How long an upload may send nothing before it is given up.
const STALLED_AFTER: Duration = Duration::from_secs(30);

/// Parts of 5 MB that may wait to be written. More would only use more memory.
const WAITING_PARTS: usize = 2;

/// The only place that builds file keys. Keys use the dataset's id and never
/// the user's file name.
pub struct Storage {
    store: Arc<dyn ObjectStore>,
    uploads: AtomicU64,
}

impl Storage {
    /// Keeps files in a folder on this computer and creates it if needed.
    pub fn local(folder: &std::path::Path) -> Result<Self, String> {
        std::fs::create_dir_all(folder)
            .map_err(|error| format!("cannot create {}: {error}", folder.display()))?;
        let store = LocalFileSystem::new_with_prefix(folder)
            .map_err(|error| format!("cannot use {}: {error}", folder.display()))?;
        Ok(Self::new(Arc::new(store)))
    }

    fn new(store: Arc<dyn ObjectStore>) -> Self {
        Self {
            store,
            uploads: AtomicU64::new(0),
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
        let file = self.store.get(&key(dataset_id, "original.csv")).await?;
        Ok(file.bytes().await?)
    }

    /// The stored result of an analysis, if it has ended.
    pub async fn read_analysis(&self, dataset_id: &str) -> Result<Option<Bytes>, EngineError> {
        match self.store.get(&key(dataset_id, "analysis.json")).await {
            Ok(file) => Ok(Some(file.bytes().await?)),
            Err(StoreError::NotFound { .. }) => Ok(None),
            Err(error) => Err(error.into()),
        }
    }

    pub async fn write_analysis(&self, dataset_id: &str, json: Vec<u8>) -> Result<(), EngineError> {
        let key = key(dataset_id, "analysis.json");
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
        if self.has_original(dataset_id).await? {
            return Err(EngineError::AlreadyUploaded);
        }

        // Two uploads for one dataset at the same time need different names.
        let number = self.uploads.fetch_add(1, Ordering::Relaxed);
        let incoming = key(dataset_id, &format!("incoming-{number}"));

        let mut upload = WriteMultipart::new(self.store.put_multipart(&incoming).await?);
        if let Err(error) = receive(&mut upload, body, max_bytes).await {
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
}

/// Ids with characters such as `/` are escaped, so a key cannot leave its folder.
fn key(dataset_id: &str, file: &str) -> Path {
    Path::from_iter(["datasets", dataset_id, file])
}

async fn receive<E>(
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
        upload.wait_for_capacity(WAITING_PARTS).await?;
        upload.put(piece);
    }

    if received == 0 {
        return Err(EngineError::EmptyFile);
    }
    Ok(())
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
}
