use tauri::State;

use crate::database::GUEST_USER_ID;
use crate::services::auth::{
    delete_user_account, export_user_library_json, get_user_profile, login_user, register_user,
    revoke_session, update_user_profile, AuthSessionResponse, LibraryExportPayload,
    UserProfileModel,
};
use crate::services::AppState;
use crate::utils::SonoraResult;

#[tauri::command]
pub fn auth_current_user(state: State<'_, AppState>) -> SonoraResult<UserProfileModel> {
    get_user_profile(&state.db, &state.current_user_id())
}

#[tauri::command]
pub fn auth_register(
    state: State<'_, AppState>,
    username: String,
    email: Option<String>,
    password: String,
    display_name: String,
) -> SonoraResult<AuthSessionResponse> {
    let session = register_user(&state.db, &username, email.as_deref(), &password, &display_name)?;
    state.set_current_user_id(session.user.id.clone());
    Ok(session)
}

#[tauri::command]
pub fn auth_login(
    state: State<'_, AppState>,
    identifier: String,
    password: String,
) -> SonoraResult<AuthSessionResponse> {
    let session = login_user(&state.db, &identifier, &password)?;
    state.set_current_user_id(session.user.id.clone());
    Ok(session)
}

#[tauri::command]
pub fn auth_logout(state: State<'_, AppState>, session_token: Option<String>) -> SonoraResult<UserProfileModel> {
    if let Some(tok) = session_token {
        let _ = revoke_session(&state.db, &tok);
    }
    state.set_current_user_id(GUEST_USER_ID.into());
    get_user_profile(&state.db, GUEST_USER_ID)
}

#[tauri::command]
pub fn auth_update_profile(
    state: State<'_, AppState>,
    display_name: String,
    bio: String,
    private_listening: bool,
    sync_server_url: Option<String>,
) -> SonoraResult<UserProfileModel> {
    update_user_profile(
        &state.db,
        &state.current_user_id(),
        &display_name,
        &bio,
        private_listening,
        sync_server_url.as_deref(),
    )
}

#[tauri::command]
pub fn auth_delete_account(state: State<'_, AppState>) -> SonoraResult<UserProfileModel> {
    let uid = state.current_user_id();
    delete_user_account(&state.db, &uid)?;
    state.set_current_user_id(GUEST_USER_ID.into());
    get_user_profile(&state.db, GUEST_USER_ID)
}

#[tauri::command]
pub fn library_export_json(state: State<'_, AppState>) -> SonoraResult<LibraryExportPayload> {
    export_user_library_json(&state.db, &state.current_user_id())
}
