use argon2::{
    password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
    Argon2,
};
use chrono::{Duration, Utc};
use rand::rngs::OsRng;
use rand::RngCore;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::database::{Database, GUEST_USER_ID};
use crate::security::sanitize_text_input;
use crate::utils::{SonoraError, SonoraResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserProfileModel {
    pub id: String,
    pub username: String,
    pub email: Option<String>,
    pub email_verified: bool,
    pub display_name: String,
    pub avatar_path: Option<String>,
    pub bio: String,
    pub is_guest: bool,
    pub private_listening: bool,
    pub sync_server_url: Option<String>,
    pub followers_count: i64,
    pub following_count: i64,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthSessionResponse {
    pub user: UserProfileModel,
    pub session_token: String,
    pub expires_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryExportPayload {
    pub version: String,
    pub exported_at: String,
    pub user_id: String,
    pub liked_track_uris: Vec<String>,
    pub playlists: Vec<ExportedPlaylist>,
    pub settings: std::collections::HashMap<String, serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportedPlaylist {
    pub name: String,
    pub description: String,
    pub is_public: bool,
    pub track_uris: Vec<String>,
}

fn hash_password(password: &str) -> SonoraResult<String> {
    if password.len() < 8 {
        return Err(SonoraError::Validation(
            "Password must be at least 8 characters long".into(),
        ));
    }
    let salt = SaltString::generate(&mut OsRng);
    Argon2::default()
        .hash_password(password.as_bytes(), &salt)
        .map(|h| h.to_string())
        .map_err(|e| SonoraError::Internal(format!("Password hashing failed: {e}")))
}

fn verify_password(password: &str, stored_hash: &str) -> bool {
    let Ok(parsed) = PasswordHash::new(stored_hash) else {
        return false;
    };
    Argon2::default()
        .verify_password(password.as_bytes(), &parsed)
        .is_ok()
}

fn generate_session_token() -> (String, String) {
    let mut raw = [0u8; 32];
    OsRng.fill_bytes(&mut raw);
    let token = hex::encode(raw);
    let mut hasher = Sha256::new();
    hasher.update(token.as_bytes());
    let token_hash = hex::encode(hasher.finalize());
    (token, token_hash)
}

pub fn get_user_profile(db: &Database, user_id: &str) -> SonoraResult<UserProfileModel> {
    let conn = db.conn()?;
    conn.query_row(
        "SELECT u.id, u.username, u.email, u.email_verified, u.display_name, u.avatar_path, u.bio,
                u.is_guest, u.private_listening, u.sync_server_url, u.created_at,
                (SELECT COUNT(*) FROM user_follows WHERE followee_id = u.id) AS followers_count,
                (SELECT COUNT(*) FROM user_follows WHERE follower_id = u.id) AS following_count
         FROM users u WHERE u.id = ?1",
        params![user_id],
        |r| {
            Ok(UserProfileModel {
                id: r.get(0)?,
                username: r.get(1)?,
                email: r.get(2)?,
                email_verified: r.get::<_, i64>(3)? != 0,
                display_name: r.get(4)?,
                avatar_path: r.get(5)?,
                bio: r.get(6)?,
                is_guest: r.get::<_, i64>(7)? != 0,
                private_listening: r.get::<_, i64>(8)? != 0,
                sync_server_url: r.get(9)?,
                created_at: r.get(10)?,
                followers_count: r.get(11)?,
                following_count: r.get(12)?,
            })
        },
    )
    .map_err(|e| SonoraError::NotFound(format!("User not found: {e}")))
}

pub fn register_user(
    db: &Database,
    username: &str,
    email: Option<&str>,
    password: &str,
    display_name: &str,
) -> SonoraResult<AuthSessionResponse> {
    let clean_username = sanitize_text_input(username, 40)?.to_lowercase();
    if clean_username.len() < 3 || !clean_username.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') {
        return Err(SonoraError::Validation(
            "Username must be 3-40 characters (letters, numbers, _, -)".into(),
        ));
    }
    let clean_display = sanitize_text_input(display_name, 80)?;
    let display = if clean_display.is_empty() {
        clean_username.clone()
    } else {
        clean_display
    };
    let password_hash = hash_password(password)?;
    let user_id = Uuid::new_v4().to_string();
    let (token, token_hash) = generate_session_token();
    let expires_at = (Utc::now() + Duration::days(30)).to_rfc3339();

    {
        let conn = db.conn()?;
        conn.execute(
            "INSERT INTO users (id, username, email, password_hash, display_name, is_guest)
             VALUES (?1, ?2, ?3, ?4, ?5, 0)",
            params![user_id, clean_username, email, password_hash, display],
        )
        .map_err(|e| SonoraError::Validation(format!("Username or email already exists: {e}")))?;

        conn.execute(
            "INSERT OR IGNORE INTO playback_state (user_id) VALUES (?1)",
            params![user_id],
        )
        .map_err(|e| SonoraError::Database(e.to_string()))?;

        conn.execute(
            "INSERT INTO user_sessions (id, user_id, token_hash, device_name, expires_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                Uuid::new_v4().to_string(),
                user_id,
                token_hash,
                format!("SONORA Desktop ({})", std::env::consts::OS),
                expires_at
            ],
        )
        .map_err(|e| SonoraError::Database(e.to_string()))?;
    }

    let user = get_user_profile(db, &user_id)?;
    Ok(AuthSessionResponse {
        user,
        session_token: token,
        expires_at,
    })
}

pub fn login_user(db: &Database, identifier: &str, password: &str) -> SonoraResult<AuthSessionResponse> {
    let clean_id = sanitize_text_input(identifier, 120)?.to_lowercase();
    let row: Option<(String, Option<String>)> = {
        let conn = db.conn()?;
        conn.query_row(
            "SELECT id, password_hash FROM users WHERE (LOWER(username) = ?1 OR LOWER(email) = ?1) AND is_guest = 0",
            params![clean_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(|e| SonoraError::Database(e.to_string()))?
    };

    let (user_id, stored_hash) = row
        .ok_or_else(|| SonoraError::Security("Invalid username/email or password".into()))?;
    let hash = stored_hash
        .ok_or_else(|| SonoraError::Security("Account does not have password login configured".into()))?;
    if !verify_password(password, &hash) {
        return Err(SonoraError::Security("Invalid username/email or password".into()));
    }

    let (token, token_hash) = generate_session_token();
    let expires_at = (Utc::now() + Duration::days(30)).to_rfc3339();
    {
        let conn = db.conn()?;
        conn.execute(
            "INSERT INTO user_sessions (id, user_id, token_hash, device_name, expires_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                Uuid::new_v4().to_string(),
                user_id,
                token_hash,
                format!("SONORA Desktop ({})", std::env::consts::OS),
                expires_at
            ],
        )
        .map_err(|e| SonoraError::Database(e.to_string()))?;
    }

    let user = get_user_profile(db, &user_id)?;
    Ok(AuthSessionResponse {
        user,
        session_token: token,
        expires_at,
    })
}

pub fn revoke_session(db: &Database, session_token: &str) -> SonoraResult<()> {
    let mut hasher = Sha256::new();
    hasher.update(session_token.as_bytes());
    let token_hash = hex::encode(hasher.finalize());
    let conn = db.conn()?;
    conn.execute(
        "UPDATE user_sessions SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE token_hash = ?1",
        params![token_hash],
    )
    .map_err(|e| SonoraError::Database(e.to_string()))?;
    Ok(())
}

pub fn update_user_profile(
    db: &Database,
    user_id: &str,
    display_name: &str,
    bio: &str,
    private_listening: bool,
    sync_server_url: Option<&str>,
) -> SonoraResult<UserProfileModel> {
    let clean_name = sanitize_text_input(display_name, 80)?;
    let clean_bio = sanitize_text_input(bio, 400)?;
    let clean_sync = sync_server_url
        .map(|s| s.trim().to_string())
        .filter(|s| s.starts_with("https://") || s.starts_with("http://"));

    {
        let conn = db.conn()?;
        conn.execute(
            "UPDATE users SET display_name = ?1, bio = ?2, private_listening = ?3, sync_server_url = ?4,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?5",
            params![
                clean_name,
                clean_bio,
                if private_listening { 1 } else { 0 },
                clean_sync,
                user_id
            ],
        )
        .map_err(|e| SonoraError::Database(e.to_string()))?;
    }
    get_user_profile(db, user_id)
}

pub fn delete_user_account(db: &Database, user_id: &str) -> SonoraResult<()> {
    if user_id == GUEST_USER_ID {
        return Err(SonoraError::Validation(
            "Cannot delete the built-in offline guest profile".into(),
        ));
    }
    let conn = db.conn()?;
    conn.execute("DELETE FROM users WHERE id = ?1", params![user_id])
        .map_err(|e| SonoraError::Database(e.to_string()))?;
    Ok(())
}

pub fn export_user_library_json(db: &Database, user_id: &str) -> SonoraResult<LibraryExportPayload> {
    let liked = db.list_tracks(user_id, "title", true, false, 2000, 0)?;
    let playlists_raw = db.list_playlists(user_id)?;
    let mut playlists = Vec::new();
    for pl in playlists_raw {
        let tracks = db.get_playlist_tracks(user_id, &pl.id)?;
        playlists.push(ExportedPlaylist {
            name: pl.name,
            description: pl.description,
            is_public: pl.is_public,
            track_uris: tracks.into_iter().map(|t| t.source_uri).collect(),
        });
    }
    let settings = db.get_all_settings(user_id)?;

    Ok(LibraryExportPayload {
        version: "1.0".into(),
        exported_at: Utc::now().to_rfc3339(),
        user_id: user_id.into(),
        liked_track_uris: liked.into_iter().map(|t| t.source_uri).collect(),
        playlists,
        settings,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn registers_logs_in_verifies_argon2_rejects_bad_password_and_deletes_account() {
        let db = Database::open_in_memory().unwrap();
        let reg = register_user(&db, "audiophile", Some("hi@sonora.test"), "SuperSecure123!", "Alex Studio").unwrap();
        assert_eq!(reg.user.username, "audiophile");
        assert!(!reg.session_token.is_empty());

        // Reject wrong password
        assert!(login_user(&db, "audiophile", "WrongPass999!").is_err());

        // Accept correct password
        let login = login_user(&db, "hi@sonora.test", "SuperSecure123!").unwrap();
        assert_eq!(login.user.id, reg.user.id);

        // Update profile
        let updated = update_user_profile(&db, &reg.user.id, "Alex Mastering", "Vinyl lover", true, None).unwrap();
        assert_eq!(updated.display_name, "Alex Mastering");
        assert!(updated.private_listening);

        // Revoke session & delete account
        revoke_session(&db, &login.session_token).unwrap();
        delete_user_account(&db, &reg.user.id).unwrap();
        assert!(get_user_profile(&db, &reg.user.id).is_err());
    }
}
