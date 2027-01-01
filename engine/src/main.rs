use std::{
    error::Error,
    process::{self, ExitCode},
    sync::Arc,
};

use tidyrows_engine::{config::Config, routes};
use tokio::{
    net::TcpListener,
    signal::unix::{SignalKind, signal},
};

#[tokio::main]
async fn main() -> ExitCode {
    tracing_subscriber::fmt::init();

    match run().await {
        // Leaves at once. Returning would wait until a running job is finished, and
        // its result would be lost anyway. The web app offers another try.
        Ok(()) => process::exit(0),
        Err(error) => {
            tracing::error!("engine stopped: {error}");
            ExitCode::FAILURE
        }
    }
}

async fn run() -> Result<(), Box<dyn Error>> {
    // Real environment variables win over the file, which is optional.
    if let Err(error) = dotenvy::from_path(".env")
        && !error.not_found()
    {
        // The cause can quote a secret from the file.
        return Err("engine/.env cannot be read".into());
    }
    let config = Config::from_env()?;

    let port = config.port;
    let listener = TcpListener::bind((config.host, port))
        .await
        .map_err(|error| format!("cannot listen on port {port}: {error}"))?;
    tracing::info!(
        "engine running, check http://{}/health",
        listener.local_addr()?
    );

    // Names a wrong key or bucket in the log at once, not at the first upload. The
    // engine runs anyway, because the sample needs no storage.
    let storage = Arc::clone(&config.storage);
    tokio::spawn(async move {
        match storage.check().await {
            Ok(()) => tracing::info!("the storage answers"),
            Err(error) => error.log(),
        }
    });

    // Hosts send this signal before they stop or replace the engine. Uploads and
    // downloads that are still going may finish, as long as the host waits.
    let mut stop = signal(SignalKind::terminate())?;
    axum::serve(listener, routes::router(config))
        .with_graceful_shutdown(async move {
            stop.recv().await;
            tracing::info!("asked to stop");
        })
        .await?;
    Ok(())
}
