use serde::Serialize;
use thiserror::Error;

/// Unified application error type serialized cleanly across the Tauri IPC boundary.
#[derive(Debug, Error)]
pub enum SonoraError {
    #[error("Validation error: {0}")]
    Validation(String),

    #[error("Security policy violation: {0}")]
    Security(String),

    #[error("Resource not found: {0}")]
    NotFound(String),

    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),

    #[error("Audio subsystem error: {0}")]
    Audio(String),

    #[error("Database error: {0}")]
    Database(String),

    #[error("Provider unavailable: {0}")]
    ProviderUnavailable(String),

    #[error("Internal error: {0}")]
    Internal(String),
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SerializedError {
    pub code: &'static str,
    pub message: String,
}

impl SonoraError {
    pub fn code(&self) -> &'static str {
        match self {
            SonoraError::Validation(_) => "VALIDATION_ERROR",
            SonoraError::Security(_) => "SECURITY_ERROR",
            SonoraError::NotFound(_) => "NOT_FOUND",
            SonoraError::Io(_) => "IO_ERROR",
            SonoraError::Audio(_) => "AUDIO_ERROR",
            SonoraError::Database(_) => "DATABASE_ERROR",
            SonoraError::ProviderUnavailable(_) => "PROVIDER_UNAVAILABLE",
            SonoraError::Internal(_) => "INTERNAL_ERROR",
        }
    }
}

impl Serialize for SonoraError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        SerializedError {
            code: self.code(),
            message: self.to_string(),
        }
        .serialize(serializer)
    }
}

pub type SonoraResult<T> = Result<T, SonoraError>;
