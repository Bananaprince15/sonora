use std::path::{Component, Path, PathBuf};

use crate::utils::{SonoraError, SonoraResult};

/// Audio file extensions permitted by SONORA's media validation layer.
pub const SUPPORTED_AUDIO_EXTENSIONS: &[&str] = &[
    "mp3", "flac", "wav", "ogg", "oga", "opus", "m4a", "aac", "alac", "aiff", "aif", "m4b",
];

/// Sanitizes user-supplied display strings (playlist names, notes, search queries)
/// by stripping ASCII control characters and enforcing a maximum Unicode scalar length.
pub fn sanitize_text_input(input: &str, max_len: usize) -> SonoraResult<String> {
    let cleaned: String = input
        .chars()
        .filter(|c| !c.is_control() || *c == '\n' || *c == '\t')
        .collect();
    let trimmed = cleaned.trim().to_string();

    if trimmed.chars().count() > max_len {
        return Err(SonoraError::Validation(format!(
            "Input exceeds maximum allowed length of {max_len} characters"
        )));
    }

    Ok(trimmed)
}

/// Validates that a user-provided path does not attempt parent-directory traversal (`..`)
/// and is non-empty.
pub fn validate_safe_path(raw_path: &str) -> SonoraResult<PathBuf> {
    let trimmed = raw_path.trim();
    if trimmed.is_empty() {
        return Err(SonoraError::Validation("Path cannot be empty".into()));
    }
    if trimmed.contains('\0') {
        return Err(SonoraError::Security("Null byte detected in path".into()));
    }

    let path = PathBuf::from(trimmed);
    for component in path.components() {
        if matches!(component, Component::ParentDir) {
            return Err(SonoraError::Security(
                "Parent directory traversal ('..') is not allowed".into(),
            ));
        }
    }

    Ok(path)
}

/// Checks whether a file path carries a supported audio extension.
pub fn is_supported_audio_file(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| {
            let lower = ext.to_ascii_lowercase();
            SUPPORTED_AUDIO_EXTENSIONS.contains(&lower.as_str())
        })
        .unwrap_or(false)
}

/// Validates that a path is safe and has a supported audio extension.
pub fn validate_audio_file_path(raw_path: &str) -> SonoraResult<PathBuf> {
    let path = validate_safe_path(raw_path)?;
    if !is_supported_audio_file(&path) {
        return Err(SonoraError::Validation(
            "Unsupported audio file extension".into(),
        ));
    }
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_parent_traversal() {
        let err = validate_safe_path("/music/../../etc/passwd").unwrap_err();
        assert_eq!(err.code(), "SECURITY_ERROR");
    }

    #[test]
    fn rejects_null_bytes() {
        let err = validate_safe_path("/music/song.flac\0.txt").unwrap_err();
        assert_eq!(err.code(), "SECURITY_ERROR");
    }

    #[test]
    fn accepts_supported_audio_extensions_case_insensitively() {
        assert!(validate_audio_file_path("/music/track.FLAC").is_ok());
        assert!(validate_audio_file_path("/music/track.mp3").is_ok());
        assert!(validate_audio_file_path("/music/book.m4b").is_ok());
        assert!(validate_audio_file_path(r"C:\Users\Alex\Music\01_Resonance.flac").is_ok());
    }

    #[test]
    fn rejects_unsupported_extension() {
        let err = validate_audio_file_path("/music/payload.exe").unwrap_err();
        assert_eq!(err.code(), "VALIDATION_ERROR");
    }

    #[test]
    fn sanitizes_control_characters_and_enforces_length() {
        let clean = sanitize_text_input("  Late\u{0007} Night Jazz  ", 64).unwrap();
        assert_eq!(clean, "Late Night Jazz");
        assert!(sanitize_text_input("abcdef", 3).is_err());
    }
}
