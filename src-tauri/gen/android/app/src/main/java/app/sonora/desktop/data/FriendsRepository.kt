package app.sonora.desktop.data

import app.sonora.desktop.BuildConfig
import app.sonora.desktop.SonoraHttpClient
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.abs

data class FriendProfile(
    val id: String,
    val handle: String,
    val friendCode: String,
    val nowPlayingTitle: String? = null,
    val nowPlayingArtist: String? = null,
    val updatedAtMs: Long = 0L
)

data class JamSyncPayload(
    val roomCode: String,
    val trackId: String,
    val title: String,
    val artist: String,
    val artworkUrl: String?,
    val positionMs: Long,
    val isPlaying: Boolean,
    val sentAtMs: Long
)

/**
 * Native Kotlin client for Supabase `profiles`, `friendships`, `queue_drops`,
 * and WebSocket Listen Together (Jam) with 450ms drift correction.
 * Gracefully enters offline-safe mode when Supabase keys are not configured.
 */
object FriendsRepository {
    const val DRIFT_THRESHOLD_MS = 450L
    private val JSON_MEDIA = "application/json; charset=utf-8".toMediaType()

    val isConfigured: Boolean
        get() = BuildConfig.SUPABASE_URL.isNotBlank() && BuildConfig.SUPABASE_ANON_KEY.isNotBlank()

    private fun baseUrl(): String = BuildConfig.SUPABASE_URL.trimEnd('/')
    private fun anonKey(): String = BuildConfig.SUPABASE_ANON_KEY.trim()

    fun shouldCorrectDrift(localPositionMs: Long, remotePositionMs: Long): Boolean =
        abs(localPositionMs - remotePositionMs) > DRIFT_THRESHOLD_MS

    fun generateFriendCode(seed: String): String {
        val alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
        val hash = seed.hashCode().let { if (it < 0) -it else it }
        return buildString {
            var n = hash + 1337
            repeat(6) {
                append(alphabet[n % alphabet.length])
                n = (n / alphabet.length) + 17
            }
        }
    }

    private fun authHeaders(builder: Request.Builder): Request.Builder =
        builder
            .header("apikey", anonKey())
            .header("Authorization", "Bearer ${anonKey()}")
            .header("Content-Type", "application/json")

    suspend fun upsertProfile(handle: String, friendCode: String): Result<FriendProfile> = withContext(Dispatchers.IO) {
        if (!isConfigured) {
            return@withContext Result.success(
                FriendProfile(
                    id = "local-$friendCode",
                    handle = handle.trim().removePrefix("@").ifBlank { "listener" },
                    friendCode = friendCode
                )
            )
        }
        try {
            val cleanHandle = handle.trim().removePrefix("@").ifBlank { "listener" }
            val body = JSONObject().apply {
                put("handle", cleanHandle)
                put("friend_code", friendCode)
                put("updated_at", System.currentTimeMillis())
            }.toString()
            val req = authHeaders(
                Request.Builder()
                    .url("${baseUrl()}/rest/v1/profiles")
                    .header("Prefer", "resolution=merge-duplicates,return=representation")
                    .post(body.toRequestBody(JSON_MEDIA))
            ).build()
            SonoraHttpClient.shared.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) {
                    return@withContext Result.failure(IllegalStateException("Supabase HTTP ${resp.code}"))
                }
                val arr = JSONArray(resp.body?.string().orEmpty().ifBlank { "[]" })
                val obj = arr.optJSONObject(0) ?: JSONObject()
                Result.success(
                    FriendProfile(
                        id = obj.optString("id", friendCode),
                        handle = obj.optString("handle", cleanHandle),
                        friendCode = obj.optString("friend_code", friendCode)
                    )
                )
            }
        } catch (err: Throwable) {
            Result.failure(err)
        }
    }

    suspend fun fetchFriends(myFriendCode: String): List<FriendProfile> = withContext(Dispatchers.IO) {
        if (!isConfigured) return@withContext emptyList()
        return@withContext try {
            val req = authHeaders(
                Request.Builder()
                    .url("${baseUrl()}/rest/v1/friendships?select=friend_code,friend_handle,now_playing_title,now_playing_artist,updated_at&owner_code=eq.$myFriendCode")
                    .get()
            ).build()
            SonoraHttpClient.shared.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@use emptyList()
                val arr = JSONArray(resp.body?.string().orEmpty().ifBlank { "[]" })
                buildList {
                    for (i in 0 until arr.length()) {
                        val o = arr.optJSONObject(i) ?: continue
                        val code = o.optString("friend_code").trim()
                        if (code.isEmpty()) continue
                        add(
                            FriendProfile(
                                id = code,
                                handle = o.optString("friend_handle", "friend"),
                                friendCode = code,
                                nowPlayingTitle = o.optString("now_playing_title").takeIf { it.isNotBlank() && it != "null" },
                                nowPlayingArtist = o.optString("now_playing_artist").takeIf { it.isNotBlank() && it != "null" },
                                updatedAtMs = o.optLong("updated_at", 0L)
                            )
                        )
                    }
                }
            }
        } catch (_: Throwable) {
            emptyList()
        }
    }

    suspend fun addFriendByCode(myFriendCode: String, targetCode: String): Result<Unit> = withContext(Dispatchers.IO) {
        val clean = targetCode.trim().uppercase()
        if (clean.length != 6) return@withContext Result.failure(IllegalArgumentException("Enter a 6-character Friend Code."))
        if (!isConfigured) return@withContext Result.failure(IllegalStateException("Configure SUPABASE_URL and SUPABASE_ANON_KEY in local.properties to sync online friends."))
        try {
            val body = JSONObject().apply {
                put("owner_code", myFriendCode)
                put("friend_code", clean)
                put("updated_at", System.currentTimeMillis())
            }.toString()
            val req = authHeaders(
                Request.Builder()
                    .url("${baseUrl()}/rest/v1/friendships")
                    .post(body.toRequestBody(JSON_MEDIA))
            ).build()
            SonoraHttpClient.shared.newCall(req).execute().use { resp ->
                if (resp.isSuccessful) Result.success(Unit)
                else Result.failure(IllegalStateException("Friend lookup failed (HTTP ${resp.code})"))
            }
        } catch (err: Throwable) {
            Result.failure(err)
        }
    }

    suspend fun sendToFriendQueue(
        fromHandle: String,
        targetFriendCode: String,
        track: NativeTrackItem
    ): Result<Unit> = withContext(Dispatchers.IO) {
        if (!isConfigured) {
            return@withContext Result.failure(IllegalStateException("Supabase is not configured on this build."))
        }
        try {
            val body = JSONObject().apply {
                put("from_handle", fromHandle)
                put("to_friend_code", targetFriendCode.trim().uppercase())
                put("track_id", track.canonicalId)
                put("title", track.title)
                put("artist", track.artist)
                put("artwork_url", track.artworkUrl ?: JSONObject.NULL)
                put("duration_ms", track.durationMs)
                put("created_at", System.currentTimeMillis())
            }.toString()
            val req = authHeaders(
                Request.Builder()
                    .url("${baseUrl()}/rest/v1/queue_drops")
                    .post(body.toRequestBody(JSON_MEDIA))
            ).build()
            SonoraHttpClient.shared.newCall(req).execute().use { resp ->
                if (resp.isSuccessful) Result.success(Unit)
                else Result.failure(IllegalStateException("Could not send track (HTTP ${resp.code})"))
            }
        } catch (err: Throwable) {
            Result.failure(err)
        }
    }

    fun openJamSocket(
        roomCode: String,
        onSyncReceived: (JamSyncPayload) -> Unit,
        onStatusChanged: (connected: Boolean) -> Unit
    ): WebSocket? {
        if (!isConfigured) return null
        val wsUrl = baseUrl()
            .replaceFirst("https://", "wss://")
            .replaceFirst("http://", "ws://") +
            "/realtime/v1/websocket?apikey=${anonKey()}&vsn=1.0.0"

        val req = Request.Builder().url(wsUrl).build()
        return SonoraHttpClient.shared.newWebSocket(req, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                onStatusChanged(true)
                val joinMsg = JSONObject().apply {
                    put("topic", "realtime:sonora-jam-${roomCode.lowercase()}")
                    put("event", "phx_join")
                    put("payload", JSONObject())
                    put("ref", "1")
                }
                webSocket.send(joinMsg.toString())
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                runCatching {
                    val msg = JSONObject(text)
                    val p = msg.optJSONObject("payload")?.optJSONObject("payload") ?: return@runCatching
                    val tid = p.optString("trackId").trim()
                    if (tid.isEmpty()) return@runCatching
                    onSyncReceived(
                        JamSyncPayload(
                            roomCode = roomCode,
                            trackId = tid,
                            title = p.optString("title", "Untitled"),
                            artist = p.optString("artist", "Unknown Artist"),
                            artworkUrl = p.optString("artworkUrl").takeIf { it.isNotBlank() && it != "null" },
                            positionMs = p.optLong("positionMs", 0L),
                            isPlaying = p.optBoolean("isPlaying", false),
                            sentAtMs = p.optLong("sentAtMs", System.currentTimeMillis())
                        )
                    )
                }
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                onStatusChanged(false)
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                onStatusChanged(false)
            }
        })
    }
}
