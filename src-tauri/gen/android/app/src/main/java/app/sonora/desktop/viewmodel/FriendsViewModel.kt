package app.sonora.desktop.viewmodel

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import app.sonora.desktop.data.FriendProfile
import app.sonora.desktop.data.FriendsRepository
import app.sonora.desktop.data.NativeTrackItem
import app.sonora.desktop.data.SonoraPreferences
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import okhttp3.WebSocket
import org.json.JSONObject

data class FriendsUiState(
    val isSupabaseConfigured: Boolean = FriendsRepository.isConfigured,
    val myHandle: String = "",
    val myFriendCode: String = "",
    val friends: List<FriendProfile> = emptyList(),
    val activeJamRoom: String? = null,
    val jamConnected: Boolean = false,
    val statusMessage: String? = null,
    val busy: Boolean = false
)

class FriendsViewModel(application: Application) : AndroidViewModel(application) {
    private val appCtx = application.applicationContext
    private val _uiState = MutableStateFlow(FriendsUiState())
    val uiState: StateFlow<FriendsUiState> = _uiState.asStateFlow()

    private var jamSocket: WebSocket? = null

    init {
        viewModelScope.launch(Dispatchers.IO) {
            val snap = SonoraPreferences.settingsSnapshot(appCtx).first()
            val code = snap.friendCode.ifBlank {
                FriendsRepository.generateFriendCode(android.os.Build.MODEL + System.currentTimeMillis().toString().takeLast(4))
            }
            if (snap.friendCode.isBlank()) {
                SonoraPreferences.setSocialIdentity(appCtx, snap.userHandle, code)
            }
            _uiState.update {
                it.copy(
                    myHandle = snap.userHandle,
                    myFriendCode = code
                )
            }
            if (FriendsRepository.isConfigured) {
                refreshFriends()
            }
        }
    }

    fun saveHandle(handle: String) {
        val clean = handle.trim().removePrefix("@")
        if (clean.isEmpty()) return
        val code = _uiState.value.myFriendCode.ifBlank { FriendsRepository.generateFriendCode(clean) }
        viewModelScope.launch(Dispatchers.IO) {
            _uiState.update { it.copy(busy = true, statusMessage = null) }
            SonoraPreferences.setSocialIdentity(appCtx, clean, code)
            val res = FriendsRepository.upsertProfile(clean, code)
            _uiState.update {
                it.copy(
                    busy = false,
                    myHandle = clean,
                    myFriendCode = code,
                    statusMessage = if (res.isSuccess) "Profile saved (@$clean)" else res.exceptionOrNull()?.localizedMessage
                )
            }
        }
    }

    fun refreshFriends() {
        val code = _uiState.value.myFriendCode
        if (code.isBlank()) return
        viewModelScope.launch(Dispatchers.IO) {
            val list = FriendsRepository.fetchFriends(code)
            _uiState.update { it.copy(friends = list) }
        }
    }

    fun addFriendByCode(targetCode: String) {
        viewModelScope.launch(Dispatchers.IO) {
            _uiState.update { it.copy(busy = true, statusMessage = null) }
            val res = FriendsRepository.addFriendByCode(_uiState.value.myFriendCode, targetCode)
            if (res.isSuccess) {
                refreshFriends()
                _uiState.update { it.copy(busy = false, statusMessage = "Friend added") }
            } else {
                _uiState.update { it.copy(busy = false, statusMessage = res.exceptionOrNull()?.localizedMessage) }
            }
        }
    }

    fun sendTrackToFriend(friendCode: String, track: NativeTrackItem, onResult: (String) -> Unit) {
        viewModelScope.launch(Dispatchers.IO) {
            val from = _uiState.value.myHandle.ifBlank { "Sonora" }
            val res = FriendsRepository.sendToFriendQueue(from, friendCode, track)
            val msg = if (res.isSuccess) "Sent \"${track.title}\" to @$friendCode"
            else res.exceptionOrNull()?.localizedMessage ?: "Unable to send track"
            onResult(msg)
        }
    }

    fun startOrJoinJam(
        roomCode: String,
        getLocalPositionMs: () -> Long,
        onSeekToRemote: (Long) -> Unit,
        onPlayRemoteTrack: (NativeTrackItem) -> Unit
    ) {
        val clean = roomCode.trim().uppercase().ifBlank { _uiState.value.myFriendCode }
        if (clean.isBlank()) return
        leaveJam()
        _uiState.update { it.copy(activeJamRoom = clean, jamConnected = false, statusMessage = "Connecting to Jam $clean...") }
        if (!FriendsRepository.isConfigured) {
            _uiState.update { it.copy(statusMessage = "Configure Supabase keys in local.properties for live Jam sync.") }
            return
        }
        jamSocket = FriendsRepository.openJamSocket(
            roomCode = clean,
            onSyncReceived = { payload ->
                val localPos = getLocalPositionMs()
                val elapsed = (System.currentTimeMillis() - payload.sentAtMs).coerceIn(0L, 5_000L)
                val targetPos = if (payload.isPlaying) payload.positionMs + elapsed else payload.positionMs
                if (FriendsRepository.shouldCorrectDrift(localPos, targetPos)) {
                    onSeekToRemote(targetPos)
                }
                onPlayRemoteTrack(
                    NativeTrackItem(
                        canonicalId = payload.trackId,
                        title = payload.title,
                        artist = payload.artist,
                        artworkUrl = payload.artworkUrl
                    )
                )
            },
            onStatusChanged = { connected ->
                _uiState.update {
                    it.copy(
                        jamConnected = connected,
                        statusMessage = if (connected) "Live Jam synced (450ms drift guard)" else "Jam disconnected"
                    )
                }
            }
        )
    }

    fun broadcastJamState(track: NativeTrackItem, positionMs: Long, isPlaying: Boolean) {
        val socket = jamSocket ?: return
        val room = _uiState.value.activeJamRoom ?: return
        val payload = JSONObject().apply {
            put("topic", "realtime:sonora-jam-${room.lowercase()}")
            put("event", "broadcast")
            put("payload", JSONObject().apply {
                put("type", "broadcast")
                put("event", "sync")
                put("payload", JSONObject().apply {
                    put("trackId", track.canonicalId)
                    put("title", track.title)
                    put("artist", track.artist)
                    put("artworkUrl", track.artworkUrl ?: JSONObject.NULL)
                    put("positionMs", positionMs)
                    put("isPlaying", isPlaying)
                    put("sentAtMs", System.currentTimeMillis())
                })
            })
            put("ref", "2")
        }
        socket.send(payload.toString())
    }

    fun leaveJam() {
        jamSocket?.close(1000, "Leaving Jam")
        jamSocket = null
        _uiState.update { it.copy(activeJamRoom = null, jamConnected = false, statusMessage = null) }
    }

    override fun onCleared() {
        leaveJam()
        super.onCleared()
    }
}
