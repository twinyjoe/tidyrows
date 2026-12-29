use std::{error::Error, net::Ipv4Addr, process::ExitCode};

use tidyrows_engine::{config::Config, routes};
use tokio::net::TcpListener;

#[tokio::main]
async fn main() -> ExitCode {
    tracing_subscriber::fmt::init();

    match run().await {
        Ok(()) => ExitCode::SUCCESS,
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

    // Only this machine can connect. Deployment will need a wider address.
    let port = config.port;
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, port))
        .await
        .map_err(|error| format!("cannot listen on port {port}: {error}"))?;
    tracing::info!(
        "engine running, check http://{}/health",
        listener.local_addr()?
    );

    axum::serve(listener, routes::router(config)).await?;
    Ok(())
}
