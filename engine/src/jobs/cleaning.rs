use std::{
    collections::HashMap,
    io::{self, Write},
    sync::{Arc, MutexGuard, PoisonError},
};

use bytes::Bytes;
use object_store::buffered::BufWriter;
use serde::Serialize;
use tokio::{sync::mpsc, task::spawn_blocking};

use super::Jobs;
use crate::{
    clean::{Changes, Options, Preview, clean},
    csv::read_csv,
    error::{EngineError, ErrorBody},
};

/// The clean file goes to the storage in pieces of this size, so it is never in
/// memory as a whole.
const PIECE_BYTES: usize = 1024 * 1024;
const WAITING_PIECES: usize = 4;

/// The answer to "how is the cleaning going?".
#[derive(Serialize)]
#[serde(rename_all = "camelCase", tag = "status")]
enum Outcome {
    Done { changes: Changes },
    Failed { error: ErrorBody },
}

impl Jobs {
    /// Starts cleaning a file with these options. Asking again while it runs, or
    /// after it is done, changes nothing. An earlier run of the same file that is
    /// still going gives up, because only the newest clean file is kept.
    pub async fn start_cleaning(
        self: &Arc<Self>,
        dataset_id: &str,
        run_id: &str,
        options: Options,
    ) -> Result<(), EngineError> {
        if !self.storage.has_original(dataset_id).await? {
            return Err(EngineError::FileNotFound);
        }
        let stored = self.storage.read_run(dataset_id, run_id).await?;
        if stored.is_some_and(|json| json.starts_with(br#"{"status":"done""#)) {
            return Ok(());
        }
        let Some(run) = Run::add(self, dataset_id, run_id) else {
            return Ok(());
        };

        tokio::spawn(async move {
            match run.finish(options).await {
                // Deleted or replaced in the meantime, so nobody needs the result.
                Ok(()) | Err(EngineError::FileNotFound) => {}
                // Nothing was stored, so the web app sees the job as lost.
                Err(error) => tracing::error!("a clean file could not be stored: {error}"),
            }
        });
        Ok(())
    }

    /// The state as JSON: `none`, `running`, or the stored result.
    pub async fn cleaning_status(
        &self,
        dataset_id: &str,
        run_id: &str,
    ) -> Result<Vec<u8>, EngineError> {
        if self.is_newest(dataset_id, run_id) {
            return Ok(br#"{"status":"running"}"#.to_vec());
        }
        let result = self.storage.read_run(dataset_id, run_id).await?;
        Ok(result.map_or_else(|| br#"{"status":"none"}"#.to_vec(), Into::into))
    }

    fn is_newest(&self, dataset_id: &str, run_id: &str) -> bool {
        self.cleaning().get(dataset_id).is_some_and(|r| r == run_id)
    }

    fn cleaning(&self) -> MutexGuard<'_, HashMap<String, String>> {
        self.cleaning.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// Marks a run as running until it is dropped, even if it panics.
struct Run {
    jobs: Arc<Jobs>,
    dataset_id: String,
    run_id: String,
}

impl Run {
    /// Gives nothing if this run is already going. Takes the place of another.
    fn add(jobs: &Arc<Jobs>, dataset_id: &str, run_id: &str) -> Option<Self> {
        let earlier = jobs
            .cleaning()
            .insert(dataset_id.to_owned(), run_id.to_owned());
        (earlier.as_deref() != Some(run_id)).then(|| Self {
            jobs: Arc::clone(jobs),
            dataset_id: dataset_id.to_owned(),
            run_id: run_id.to_owned(),
        })
    }

    async fn finish(&self, options: Options) -> Result<(), EngineError> {
        let (storage, dataset_id, run_id) = (&self.jobs.storage, &self.dataset_id, &self.run_id);
        let _slot = self.jobs.slots.acquire().await;
        self.check_wanted()?;
        // Fails at once for a deleted dataset.
        let mut file = storage.start_clean(dataset_id, run_id).await?;

        let error = match self.clean_into(&mut file, options).await {
            Ok((changes, preview)) => {
                let preview = to_json(&preview)?;
                let result = to_json(&Outcome::Done { changes })?;
                return storage
                    .finish_clean(dataset_id, run_id, file, preview, result)
                    .await;
            }
            Err(error) => error,
        };

        // Fails if a deletion already took the half-written file.
        let _ = file.abort().await;
        if matches!(error, EngineError::FileNotFound) {
            return Err(error);
        }
        error.log();
        let result = to_json(&Outcome::Failed {
            error: error.body(),
        })?;
        storage.write_failed_run(dataset_id, run_id, result).await
    }

    /// Cleans the original into a new file, piece by piece.
    async fn clean_into(
        &self,
        file: &mut BufWriter,
        options: Options,
    ) -> Result<(Changes, Preview), EngineError> {
        let storage = &self.jobs.storage;
        let original = storage.read_original(&self.dataset_id).await?;
        let (sender, mut pieces) = mpsc::channel(WAITING_PIECES);

        let work = spawn_blocking(move || {
            let table = read_csv(&original)?;
            drop(original);
            let cleaned = clean(&table, &options)?;
            let preview = cleaned.write(&mut Pieces::new(sender))?;
            Ok((cleaned.changes, preview))
        });

        let mut copied = Ok(());
        while let Some(piece) = pieces.recv().await {
            copied = self.check_wanted();
            if copied.is_ok() {
                copied = storage.add_to_clean(&self.dataset_id, file, piece).await;
            }
            if copied.is_err() {
                break;
            }
        }
        // Without a receiver the work above stops at its next piece.
        drop(pieces);
        let result = work.await.map_err(|_| EngineError::Internal)?;
        copied?;
        self.check_wanted()?;
        result
    }

    /// Gives an error once a newer run has taken over.
    fn check_wanted(&self) -> Result<(), EngineError> {
        if self.jobs.is_newest(&self.dataset_id, &self.run_id) {
            Ok(())
        } else {
            Err(EngineError::FileNotFound)
        }
    }
}

impl Drop for Run {
    fn drop(&mut self) {
        let mut cleaning = self.jobs.cleaning();
        if cleaning.get(&self.dataset_id) == Some(&self.run_id) {
            cleaning.remove(&self.dataset_id);
        }
    }
}

fn to_json(value: &impl Serialize) -> Result<Vec<u8>, EngineError> {
    serde_json::to_vec(value).map_err(|_| EngineError::Internal)
}

/// Collects what is written and sends it on in larger pieces.
struct Pieces {
    sender: mpsc::Sender<Bytes>,
    buffer: Vec<u8>,
}

impl Pieces {
    fn new(sender: mpsc::Sender<Bytes>) -> Self {
        Self {
            sender,
            buffer: Vec::with_capacity(PIECE_BYTES),
        }
    }
}

impl Write for Pieces {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        self.buffer.extend_from_slice(bytes);
        if self.buffer.len() >= PIECE_BYTES {
            self.flush()?;
        }
        Ok(bytes.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        if self.buffer.is_empty() {
            return Ok(());
        }
        let next = Vec::with_capacity(PIECE_BYTES);
        let piece = std::mem::replace(&mut self.buffer, next);
        self.sender
            .blocking_send(piece.into())
            .map_err(|_| io::ErrorKind::BrokenPipe.into())
    }
}

#[cfg(test)]
mod tests {
    use std::{convert::Infallible, fs, path::Path, time::Duration};

    use futures_util::{TryStreamExt, stream};
    use serde_json::Value;
    use tempfile::{TempDir, tempdir};

    use super::*;
    use crate::storage::Storage;

    const SAMPLE: &str = include_str!("../../sample/orders.csv");
    const SMALL_FILE: &str = include_str!("../../../fixtures/small-orders.csv");

    fn contract() -> Value {
        serde_json::from_str(include_str!("../../../contracts/clean-run.json")).unwrap()
    }

    fn options() -> Options {
        serde_json::from_str(include_str!("../../../contracts/clean-options.json")).unwrap()
    }

    async fn upload(storage: &Storage, id: &str, file: &str) {
        let body = stream::iter([Ok::<_, Infallible>(Bytes::from(file.to_owned()))]);
        let size = file.len() as u64;
        storage.store_original(id, body, size).await.unwrap();
    }

    async fn jobs_with(file: &str) -> (TempDir, Arc<Jobs>) {
        let folder = tempdir().unwrap();
        let storage = Arc::new(Storage::local(folder.path()).unwrap());
        upload(&storage, "id", file).await;
        (folder, Arc::new(Jobs::new(storage)))
    }

    async fn status(jobs: &Jobs, run: &str) -> Value {
        serde_json::from_slice(&jobs.cleaning_status("id", run).await.unwrap()).unwrap()
    }

    async fn finished(jobs: &Jobs, run: &str) -> Value {
        for _ in 0..1000 {
            let status = status(jobs, run).await;
            if status["status"] != "running" {
                return status;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        panic!("the run did not finish");
    }

    async fn clean_file(jobs: &Jobs, run: &str) -> Result<String, EngineError> {
        let (size, file) = jobs.storage.open_clean("id", run).await?;
        let pieces: Vec<Bytes> = file.try_collect().await?;
        let file = pieces.concat();
        assert_eq!(file.len() as u64, size);
        Ok(String::from_utf8(file).unwrap())
    }

    /// Names of the stored files of the runs, also half-written ones.
    fn stored(folder: &TempDir) -> Vec<String> {
        let Ok(files) = fs::read_dir(folder.path().join("datasets/id/runs")) else {
            return Vec::new();
        };
        let name = |file: io::Result<fs::DirEntry>| file.unwrap().file_name();
        let mut names: Vec<_> = files
            .map(|file| name(file).into_string().unwrap())
            .collect();
        names.sort();
        names
    }

    /// Waits until every job has let go of its slot.
    async fn all_done(jobs: &Jobs) {
        drop(jobs.slots.acquire().await.unwrap());
    }

    #[tokio::test]
    async fn goes_from_none_to_running_to_done() {
        let (_folder, jobs) = jobs_with(SMALL_FILE).await;
        assert_eq!(status(&jobs, "run").await, contract()["none"]);

        // The run cannot get past this until the slot is free again.
        let busy = jobs.slots.acquire().await.unwrap();
        for _ in 0..2 {
            jobs.start_cleaning("id", "run", options()).await.unwrap();
        }
        assert_eq!(status(&jobs, "run").await, contract()["running"]);
        assert!(clean_file(&jobs, "run").await.is_err());
        drop(busy);

        assert_eq!(finished(&jobs, "run").await, contract()["done"]);
        let expected = "code,ordered_on,amount,tax_rate,city,note\n\
            001,2026-09-01,0,20,Lakeview,\n\
            002,2026-09-02,0.307692,20,Lakeview,\n\
            003,2026-04-03,0.153846,20,Riverside,\n\
            004,2026-09-25,0.461538,20,Nowhere,\n\
            005,2026-09-05,1,20,Riverside,\n\
            006,2026-09-06,0.615385,20,Old Town,\n\
            007,2026-09-07,0.307692,20,Riverside,\n";
        assert_eq!(clean_file(&jobs, "run").await.unwrap(), expected);
        assert!(jobs.cleaning().is_empty());
    }

    #[tokio::test]
    async fn the_original_stays_the_same_byte_for_byte() {
        let (folder, jobs) = jobs_with(SAMPLE).await;
        let original = folder.path().join("datasets/id/original.csv");
        let changed_at = |path: &Path| fs::metadata(path).unwrap().modified().unwrap();
        let before = changed_at(&original);
        for run in ["a", "b"] {
            jobs.start_cleaning("id", run, Options::default())
                .await
                .unwrap();
            assert_eq!(finished(&jobs, run).await["status"], "done");
        }
        assert_eq!(fs::read(&original).unwrap(), SAMPLE.as_bytes());
        assert_eq!(changed_at(&original), before);
        assert_ne!(clean_file(&jobs, "b").await.unwrap(), SAMPLE);
    }

    #[tokio::test]
    async fn the_preview_matches_a_file_of_many_pieces() {
        let rows: String = (0..200_000).map(|n| format!(" {n},x  y\n")).collect();
        let (_folder, jobs) = jobs_with(&format!("a,b\n{rows}")).await;
        jobs.start_cleaning("id", "run", Options::default())
            .await
            .unwrap();
        assert_eq!(finished(&jobs, "run").await["changes"]["rowCount"], 200_000);

        let file = clean_file(&jobs, "run").await.unwrap();
        assert!(file.len() > PIECE_BYTES);
        let expected = (0..200_000).map(|n| format!("{n},x y"));
        assert!(file.lines().skip(1).eq(expected));

        let preview = jobs.storage.read_preview("id", "run").await.unwrap();
        let preview: Value = serde_json::from_slice(&preview).unwrap();
        let shown = preview["rows"].as_array().unwrap();
        assert_eq!(shown.len(), 100);
        for (row, line) in shown.iter().zip(file.lines().skip(1)) {
            let cells = row["cells"].as_array().unwrap();
            let cells: Vec<_> = cells.iter().map(|c| c.as_str().unwrap()).collect();
            assert_eq!(cells.join(","), line);
        }
    }

    #[tokio::test]
    async fn only_the_newest_clean_file_is_kept() {
        let (folder, jobs) = jobs_with(SMALL_FILE).await;
        for run in ["a", "b"] {
            jobs.start_cleaning("id", run, Options::default())
                .await
                .unwrap();
            assert_eq!(finished(&jobs, run).await["status"], "done");
        }
        assert_eq!(stored(&folder), ["b.csv", "b.json", "b.preview.json"]);
        assert_eq!(status(&jobs, "a").await, contract()["none"]);
    }

    #[tokio::test]
    async fn an_earlier_run_that_is_still_going_gives_up() {
        let (folder, jobs) = jobs_with(SMALL_FILE).await;
        let busy = jobs.slots.acquire().await.unwrap();
        for run in ["a", "b"] {
            jobs.start_cleaning("id", run, Options::default())
                .await
                .unwrap();
        }
        assert_eq!(status(&jobs, "a").await, contract()["none"]);
        drop(busy);

        assert_eq!(finished(&jobs, "b").await["status"], "done");
        all_done(&jobs).await;
        assert_eq!(stored(&folder), ["b.csv", "b.json", "b.preview.json"]);
    }

    #[tokio::test]
    async fn a_failed_run_says_why_and_keeps_the_earlier_file() {
        let (folder, jobs) = jobs_with("a,b,c,d,e\n1,2026-09-01,$5,x,y\n1,,€6,x,y\n").await;
        jobs.start_cleaning("id", "good", Options::default())
            .await
            .unwrap();
        assert_eq!(finished(&jobs, "good").await["status"], "done");

        jobs.start_cleaning("id", "bad", options()).await.unwrap();
        assert_eq!(finished(&jobs, "bad").await, contract()["failed"]);
        let expected = ["bad.json", "good.csv", "good.json", "good.preview.json"];
        assert_eq!(stored(&folder), expected);
    }

    #[tokio::test]
    async fn deleting_a_file_before_or_during_cleaning_leaves_nothing() {
        // Two parts of 5 MB. The first one shows up while the other is still written.
        let long = "x".repeat(100);
        let rows: String = (0..100_000).map(|n| format!(" {n},{long}\n")).collect();
        let file = format!("a,b\n{rows}");
        for wait_for_file in [false, true] {
            let (folder, jobs) = jobs_with(&file).await;
            let busy = jobs.slots.acquire().await.unwrap();
            jobs.start_cleaning("id", "run", Options::default())
                .await
                .unwrap();
            if wait_for_file {
                drop(busy);
                while stored(&folder).is_empty() {
                    tokio::time::sleep(Duration::from_millis(1)).await;
                }
                assert_eq!(status(&jobs, "run").await, contract()["running"]);
                jobs.storage.delete("id").await.unwrap();
            } else {
                jobs.storage.delete("id").await.unwrap();
                drop(busy);
            }

            assert_eq!(finished(&jobs, "run").await, contract()["none"]);
            all_done(&jobs).await;
            assert!(!folder.path().join("datasets/id").exists());
            let again = jobs.start_cleaning("id", "new", Options::default()).await;
            assert!(matches!(again, Err(EngineError::FileNotFound)));
        }
    }

    #[tokio::test]
    async fn cleaning_one_file_leaves_the_others_alone() {
        let (_folder, jobs) = jobs_with(SMALL_FILE).await;
        upload(&jobs.storage, "other", "a\n1\n").await;
        let other = jobs.start_cleaning("other", "run", Options::default());
        other.await.unwrap();
        jobs.start_cleaning("id", "run", Options::default())
            .await
            .unwrap();
        assert_eq!(finished(&jobs, "run").await["status"], "done");
        all_done(&jobs).await;
        assert!(jobs.storage.open_clean("other", "run").await.is_ok());
    }
}
