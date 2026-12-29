mod cleaning;

use std::{
    collections::{HashMap, HashSet},
    sync::{Arc, Mutex, MutexGuard, PoisonError},
};

use serde::Serialize;
use serde_json::Value;
use tokio::{sync::Semaphore, task::spawn_blocking};

use crate::{
    analyze::{Report, analyze},
    csv::read_csv,
    error::{EngineError, ErrorBody},
    storage::Storage,
};

/// Each job holds a whole file in memory, so only a few may run at once.
const JOBS_AT_ONCE: usize = 2;

/// Runs analysis and cleaning in the background.
///
/// Results are stored next to the file. Which jobs are running is known only
/// here, so this works for one engine and not for several side by side.
pub struct Jobs {
    storage: Arc<Storage>,
    running: Mutex<HashSet<String>>,
    /// The newest cleaning run of each dataset, while it is running.
    cleaning: Mutex<HashMap<String, String>>,
    slots: Semaphore,
}

/// The answer to "how is the analysis going?".
#[derive(Serialize)]
#[serde(rename_all = "camelCase", tag = "status")]
enum Outcome {
    Done { report: Box<Report> },
    Failed { error: ErrorBody },
}

impl Jobs {
    pub fn new(storage: Arc<Storage>) -> Self {
        Self {
            storage,
            running: Mutex::default(),
            cleaning: Mutex::default(),
            slots: Semaphore::new(JOBS_AT_ONCE),
        }
    }

    /// Starts the analysis of an uploaded file. Asking again while it runs, or
    /// after it is done, changes nothing. A failed one starts again.
    pub async fn start(self: &Arc<Self>, dataset_id: &str) -> Result<(), EngineError> {
        let Some(running) = Running::add(self, dataset_id) else {
            return Ok(());
        };
        if !self.storage.has_original(dataset_id).await? {
            return Err(EngineError::FileNotFound);
        }
        if self.stored_status(dataset_id).await?.as_deref() == Some("done") {
            return Ok(());
        }

        tokio::spawn(async move {
            match running.jobs.run(&running.dataset_id).await {
                // Deleted in the meantime, so nobody needs the result.
                Ok(()) | Err(EngineError::FileNotFound) => {}
                // Nothing was stored, so the web app sees the job as lost.
                Err(error) => tracing::error!("a result could not be stored: {error}"),
            }
        });
        Ok(())
    }

    /// The state as JSON: `none`, `running`, or the stored result.
    pub async fn status(&self, dataset_id: &str) -> Result<Vec<u8>, EngineError> {
        if self.running().contains(dataset_id) {
            return Ok(br#"{"status":"running"}"#.to_vec());
        }
        let result = self.storage.read_analysis(dataset_id).await?;
        Ok(result.map_or_else(|| br#"{"status":"none"}"#.to_vec(), Into::into))
    }

    async fn run(&self, dataset_id: &str) -> Result<(), EngineError> {
        let outcome = match self.analyze_original(dataset_id).await {
            Ok(report) => Outcome::Done {
                report: Box::new(report),
            },
            Err(error) => {
                error.log();
                Outcome::Failed {
                    error: error.body(),
                }
            }
        };
        let result = serde_json::to_vec(&outcome).map_err(|_| EngineError::Internal)?;
        self.storage.write_analysis(dataset_id, result).await
    }

    async fn analyze_original(&self, dataset_id: &str) -> Result<Report, EngineError> {
        let _slot = self.slots.acquire().await;
        let file = self.storage.read_original(dataset_id).await?;
        spawn_blocking(move || analyze(&read_csv(&file)?))
            .await
            .map_err(|_| EngineError::Internal)?
    }

    async fn stored_status(&self, dataset_id: &str) -> Result<Option<String>, EngineError> {
        let result = self.storage.read_analysis(dataset_id).await?;
        Ok(result
            .and_then(|json| serde_json::from_slice::<Value>(&json).ok())
            .and_then(|json| json["status"].as_str().map(str::to_owned)))
    }

    fn running(&self) -> MutexGuard<'_, HashSet<String>> {
        self.running.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// Marks a job as running until it is dropped, even if the job panics.
struct Running {
    jobs: Arc<Jobs>,
    dataset_id: String,
}

impl Running {
    /// Gives nothing if this job is already running.
    fn add(jobs: &Arc<Jobs>, dataset_id: &str) -> Option<Self> {
        let is_new = jobs.running().insert(dataset_id.to_owned());
        is_new.then(|| Self {
            jobs: Arc::clone(jobs),
            dataset_id: dataset_id.to_owned(),
        })
    }
}

impl Drop for Running {
    fn drop(&mut self) {
        self.jobs.running().remove(&self.dataset_id);
    }
}

#[cfg(test)]
mod tests {
    use std::{convert::Infallible, time::Duration};

    use bytes::Bytes;
    use futures_util::stream;
    use serde_json::json;

    use super::*;

    const SMALL_FILE: &str = include_str!("../../fixtures/small-orders.csv");

    fn contract() -> Value {
        serde_json::from_str(include_str!("../../contracts/analysis.json")).unwrap()
    }

    async fn jobs_with(file: &'static str) -> Arc<Jobs> {
        let storage = Arc::new(Storage::in_memory());
        let body = stream::iter([Ok::<_, Infallible>(Bytes::from(file))]);
        storage.store_original("id", body, 10_000).await.unwrap();
        Arc::new(Jobs::new(storage))
    }

    async fn status(jobs: &Jobs) -> Value {
        serde_json::from_slice(&jobs.status("id").await.unwrap()).unwrap()
    }

    async fn finished(jobs: &Jobs) -> Value {
        for _ in 0..500 {
            let status = status(jobs).await;
            if status["status"] != "running" {
                return status;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        panic!("the job did not finish");
    }

    #[tokio::test]
    async fn goes_from_none_to_running_to_done() {
        let jobs = jobs_with(SMALL_FILE).await;
        assert_eq!(status(&jobs).await, contract()["none"]);

        // The job cannot get past this until the slots are free again.
        let busy = jobs.slots.acquire_many(2).await.unwrap();
        jobs.start("id").await.unwrap();
        jobs.start("id").await.unwrap();
        assert_eq!(status(&jobs).await, contract()["running"]);
        drop(busy);

        let done = finished(&jobs).await;
        assert_eq!(done["status"], "done");
        assert_eq!(done["report"]["score"]["value"], 85);
        assert!(jobs.running().is_empty());
    }

    #[tokio::test]
    async fn a_failure_is_stored_and_can_be_tried_again() {
        let jobs = jobs_with("a,b\n1,2\n").await;
        let error = EngineError::Internal.body();
        let failed = serde_json::to_vec(&Outcome::Failed { error }).unwrap();
        jobs.storage.write_analysis("id", failed).await.unwrap();
        assert_eq!(status(&jobs).await["error"]["code"], "INTERNAL");

        jobs.start("id").await.unwrap();
        assert_eq!(finished(&jobs).await["status"], "done");
    }

    #[tokio::test]
    async fn a_finished_analysis_does_not_run_again() {
        let jobs = jobs_with("a,b\n1,2\n").await;
        let done = json!({ "status": "done", "report": "kept" });
        let stored = serde_json::to_vec(&done).unwrap();
        jobs.storage.write_analysis("id", stored).await.unwrap();

        jobs.start("id").await.unwrap();
        assert_eq!(finished(&jobs).await, done);
    }

    #[tokio::test]
    async fn an_unreadable_file_fails_in_the_agreed_shape() {
        let storage = Arc::new(Storage::in_memory());
        let body = stream::iter([Ok::<_, Infallible>(Bytes::from_static(b"a,b\n1,2\n3\n"))]);
        storage.store_original("id", body, 100).await.unwrap();
        let jobs = Arc::new(Jobs::new(storage));

        jobs.start("id").await.unwrap();
        assert_eq!(finished(&jobs).await, contract()["failed"]);
    }

    #[tokio::test]
    async fn deleting_a_file_during_its_analysis_leaves_no_result() {
        let jobs = jobs_with(SMALL_FILE).await;
        let busy = jobs.slots.acquire_many(2).await.unwrap();
        jobs.start("id").await.unwrap();
        jobs.storage.delete("id").await.unwrap();
        drop(busy);

        assert_eq!(finished(&jobs).await, contract()["none"]);
        let again = jobs.start("id").await;
        assert!(matches!(again, Err(EngineError::FileNotFound)));
    }

    #[tokio::test]
    async fn needs_an_uploaded_file() {
        let jobs = Arc::new(Jobs::new(Arc::new(Storage::in_memory())));
        let result = jobs.start("id").await;
        assert!(matches!(result, Err(EngineError::FileNotFound)));
        assert!(jobs.running().is_empty());
    }
}
