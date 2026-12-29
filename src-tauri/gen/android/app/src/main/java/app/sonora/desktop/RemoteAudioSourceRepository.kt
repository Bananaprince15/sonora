package app.sonora.desktop

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URL
import java.net.URLEncoder

/**
 * Thrown when the user has not configured a REST API Server URL in Settings yet.
 */
class ServerUrlNotConfiguredException :
    IllegalStateException("No Server URL configured. Open Settings to enter your API server URL.")

/**
 * Persistent SharedPreferences store for the user-configurable REST API Server URL.
 */
object RemoteServerPrefs {
    private const val PREFS_NAME = "sonora_remote_api_prefs"
    private const val KEY_SERVER_URL = "server_base_url"

    fun normalizeUrl(raw: String): String {
        return raw.trim().trimEnd('/')
    }

    fun getServerUrl(context: Context): String {
        return try {
            val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            normalizeUrl(prefs.getString(KEY_SERVER_URL, "") ?: "")
        } catch (_: Throwable) {
            ""
        }
    }

    fun setServerUrl(context: Context, rawUrl: String): String {
        val normalized = normalizeUrl(rawUrl)
        try {
            val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit().putString(KEY_SERVER_URL, normalized).apply()
        } catch (_: Throwable) {
        }
        return normalized
    }
}

/**
 * Structured response envelope used by the WebView JS bridge for clean error & retry UI.
 */
data class RemoteSearchOutcome(
    val ok: Boolean,
    val tracks: List<AudioTrack> = emptyList(),
    val errorCode: String? = null,
    val errorMessage: String? = null
)

/**
 * Implementation of [AudioSourceRepository] backed by a user-configurable REST API server.
 *
 * Expected JSON endpoints against `{baseUrl}`:
 * - Search: `GET {baseUrl}/search?q={query}&filter=music_songs`
 *   Parses `items[]` with `url`, `title`, `uploaderName`, `duration` (seconds), and `thumbnail`.
 * - Streams: `GET {baseUrl}/streams/{trackId}`
 *   Parses `audioStreams[]` with `url`, `mimeType`, `bitrate` (bps), and `codec`,
 *   selecting the highest-bitrate stream with a non-empty `url` for Media3 ExoPlayer.
 */
class RemoteAudioSourceRepository(
    private val context: Context,
    private val connectTimeoutMs: Int = 10_000,
    private val readTimeoutMs: Int = 15_000
) : AudioSourceRepository {

    companion object {
        fun extractTrackIdFromUrl(rawUrl: String): String {
            val trimmed = rawUrl.trim()
            if (trimmed.isEmpty()) return ""
            val vIndex = trimmed.indexOf("v=")
            if (vIndex >= 0) {
                val afterV = trimmed.substring(vIndex + 2)
                return afterV.substringBefore('&').substringBefore('#').trim()
            }
            if (trimmed.contains("/streams/")) {
                return trimmed.substringAfter("/streams/").substringBefore('?').substringBefore('/').trim()
            }
            return trimmed.substringAfterLast('/').substringBefore('?').trim()
        }
    }

    override suspend fun searchTracks(query: String): List<AudioTrack> {
        return searchTracksDetailed(query).tracks
    }

    suspend fun searchTracksDetailed(query: String): RemoteSearchOutcome = withContext(Dispatchers.IO) {
        val baseUrl = RemoteServerPrefs.getServerUrl(context)
        if (baseUrl.isBlank()) {
            return@withContext RemoteSearchOutcome(
                ok = false,
                errorCode = "no_server_url",
                errorMessage = "No Server URL configured. Open Settings to enter your server URL."
            )
        }

        val cleanQuery = query.trim()
        if (cleanQuery.isEmpty()) {
            return@withContext RemoteSearchOutcome(ok = true, tracks = emptyList())
        }

        val encoded = URLEncoder.encode(cleanQuery, "UTF-8")
        val endpoint = "$baseUrl/search?q=$encoded&filter=music_songs"

        val bodyResult = httpGet(endpoint)
        val body = bodyResult.getOrElse { err ->
            val code = if (err is SocketTimeoutException) "timeout" else "network_error"
            return@withContext RemoteSearchOutcome(
                ok = false,
                errorCode = code,
                errorMessage = err.localizedMessage ?: "Failed to connect to server"
            )
        }

        try {
            val root = JSONObject(body)
            val items = root.optJSONArray("items") ?: JSONArray()
            val tracks = mutableListOf<AudioTrack>()

            for (i in 0 until items.length()) {
                val item = items.optJSONObject(i) ?: continue
                val rawUrl = item.optString("url", "")
                val trackId = extractTrackIdFromUrl(rawUrl)
                if (trackId.isEmpty()) continue

                val title = item.optString("title", "Untitled").ifBlank { "Untitled" }
                val artist = item.optString("uploaderName", "Unknown Artist").ifBlank { "Unknown Artist" }
                val durationSec = item.optLong("duration", 0L).coerceAtLeast(0L)
                val thumbnail = item.optString("thumbnail", "").takeIf { it.isNotBlank() && it != "null" }

                tracks.add(
                    AudioTrack(
                        id = trackId,
                        title = title,
                        artist = artist,
                        album = "Remote Server",
                        durationMs = durationSec * 1000L,
                        artworkUrl = thumbnail,
                        sourceUri = "remote:$trackId",
                        isLocal = false
                    )
                )
            }

            RemoteSearchOutcome(ok = true, tracks = tracks)
        } catch (err: Throwable) {
            RemoteSearchOutcome(
                ok = false,
                errorCode = "parse_error",
                errorMessage = "Invalid search JSON from server: ${err.localizedMessage ?: "unknown error"}"
            )
        }
    }

    override suspend fun resolveStreamUrl(trackId: String): Result<AudioStream> = withContext(Dispatchers.IO) {
        val baseUrl = RemoteServerPrefs.getServerUrl(context)
        if (baseUrl.isBlank()) {
            return@withContext Result.failure(ServerUrlNotConfiguredException())
        }

        val cleanId = trackId.removePrefix("remote:").trim()
        if (cleanId.isEmpty()) {
            return@withContext Result.failure(IllegalArgumentException("Empty trackId"))
        }

        val endpoint = "$baseUrl/streams/${URLEncoder.encode(cleanId, "UTF-8")}"
        val bodyResult = httpGet(endpoint)
        val body = bodyResult.getOrElse { err ->
            return@withContext Result.failure(err)
        }

        try {
            val root = JSONObject(body)
            val audioStreams = root.optJSONArray("audioStreams") ?: JSONArray()

            var bestStream: AudioStream? = null
            var bestBitrateBps = -1L

            for (i in 0 until audioStreams.length()) {
                val streamObj = audioStreams.optJSONObject(i) ?: continue
                val url = streamObj.optString("url", "").trim()
                if (url.isEmpty() || url == "null") continue

                val bitrateBps = streamObj.optLong("bitrate", 0L).coerceAtLeast(0L)
                if (bitrateBps > bestBitrateBps) {
                    bestBitrateBps = bitrateBps
                    val mimeType = streamObj.optString("mimeType", "").takeIf { it.isNotBlank() && it != "null" }
                    val codec = streamObj.optString("codec", "").takeIf { it.isNotBlank() && it != "null" }
                    val bitrateKbps = if (bitrateBps > 0L) (bitrateBps / 1000L).toInt() else null
                    val effectiveMime = mimeType ?: codec?.let { "audio/$it" }

                    bestStream = AudioStream(
                        url = url,
                        mimeType = effectiveMime,
                        bitrateKbps = bitrateKbps,
                        sampleRateHz = null
                    )
                }
            }

            if (bestStream != null) {
                Result.success(bestStream)
            } else {
                Result.failure(IOException("No playable audio streams returned for track '$cleanId'."))
            }
        } catch (err: Throwable) {
            Result.failure(IOException("Invalid stream response JSON: ${err.localizedMessage ?: "unknown error"}"))
        }
    }

    private fun httpGet(urlStr: String): Result<String> {
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                instanceFollowRedirects = true
                connectTimeout = connectTimeoutMs
                readTimeout = readTimeoutMs
                setRequestProperty("Accept", "application/json")
                setRequestProperty("User-Agent", "SONORA/0.4.1 (Android; Media3)")
            }
            val code = conn.responseCode
            if (code in 200..299) {
                val text = conn.inputStream.bufferedReader().use { it.readText() }
                Result.success(text)
            } else {
                Result.failure(IOException("HTTP $code from server"))
            }
        } catch (err: SocketTimeoutException) {
            Result.failure(err)
        } catch (err: Throwable) {
            Result.failure(err)
        } finally {
            conn?.disconnect()
        }
    }
}
