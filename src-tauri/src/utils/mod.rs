pub mod error;

pub use error::{SonoraError, SonoraResult};

use std::path::PathBuf;
use tracing_subscriber::{fmt, EnvFilter};

/// Initializes structured logging once for the native backend.
pub fn init_logging() {
    let filter = EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| EnvFilter::new("sonora=info,sonora_lib=info,warn"));

    let _ = fmt().with_env_filter(filter).with_target(true).try_init();
}

/// Returns the platform-appropriate persistent application data directory for SONORA.
pub fn resolve_data_dir() -> SonoraResult<PathBuf> {
    let base = dirs::data_local_dir()
        .or_else(dirs::home_dir)
        .ok_or_else(|| SonoraError::Internal("Could not determine OS data directory".into()))?;
    Ok(base.join("sonora"))
}
