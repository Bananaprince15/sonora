package app.sonora.desktop

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.SocketTimeoutException
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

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

data class RemoteTestOutcome(
    val ok: Boolean,
    val message: String
)

private data class HttpResponsePayload(
    val statusCode: Int,
    val body: String
)

/**
 * Implementation of [AudioSourceRepository] backed by OkHttp and a user-configurable REST API server
 * supporting both Piped (`/search`, `/streams/{id}`) and Invidious (`/api/v1/search`, `/api/v1/videos/{id}`)
 * API formats with automatic fallback.
 */
class RemoteAudioSourceRepository(
    private val context: Context
) : AudioSourceRepository {

    companion object {
        private const val MOBILE_USER_AGENT = "Mozilla/5.0 (Android 14; Mobile)"

        private val sharedHttpClient: OkHttpClient by lazy {
            OkHttpClient.Builder()
                .connectTimeout(12, TimeUnit.SECONDS)
                .readTimeout(12, TimeUnit.SECONDS)
                .writeTimeout(12, TimeUnit.SECONDS)
                .callTimeout(16, TimeUnit.SECONDS)
                .followRedirects(true)
                .followSslRedirects(true)
                .build()
        }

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

    suspend fun testConnection(): RemoteTestOutcome = withContext(Dispatchers.IO) {
        val baseUrl = RemoteServerPrefs.getServerUrl(context)
        if (baseUrl.isBlank()) {
            return@withContext RemoteTestOutcome(
                ok = false,
                message = "No Server URL saved. Enter a URL and tap Save Server URL first."
            )
        }

        val pipedRes = executeGet("$baseUrl/search?q=test&filter=music_songs")
        pipedRes.onSuccess { payload ->
            if (payload.statusCode == 200) {
                return@withContext RemoteTestOutcome(ok = true, message = "Connected")
            }
            if (payload.statusCode == 404) {
                val invidiousRes = executeGet("$baseUrl/api/v1/search?q=test&type=video")
                invidiousRes.onSuccess { invPayload ->
                    return@withContext if (invPayload.statusCode == 200) {
                        RemoteTestOutcome(ok = true, message = "Connected")
                    } else {
                        RemoteTestOutcome(
                            ok = false,
                            message = "HTTP ${invPayload.statusCode} from $baseUrl/api/v1/search"
                        )
                    }
                }.onFailure { err ->
                    return@withContext RemoteTestOutcome(
                        ok = false,
                        message = err.localizedMessage ?: err.javaClass.simpleName
                    )
                }
            }
            return@withContext RemoteTestOutcome(
                ok = false,
                message = "HTTP ${payload.statusCode} from $baseUrl"
            )
        }.onFailure { err ->
            return@withContext RemoteTestOutcome(
                ok = false,
                message = err.localizedMessage ?: err.javaClass.simpleName
            )
        }

        RemoteTestOutcome(ok = false, message = "Connection failed")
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
        val pipedUrl = "$baseUrl/search?q=$encoded&filter=music_songs"

        val pipedResult = executeGet(pipedUrl)
        val pipedPayload = pipedResult.getOrElse { err ->
            val code = if (err is SocketTimeoutException) "timeout" else "network_error"
            return@withContext RemoteSearchOutcome(
                ok = false,
                errorCode = code,
                errorMessage = err.localizedMessage ?: "Failed to connect to server"
            )
        }

        if (pipedPayload.statusCode == 200) {
            val parsed = parsePipedSearchJson(pipedPayload.body)
            if (parsed != null) {
                return@withContext RemoteSearchOutcome(ok = true, tracks = parsed)
            }
            // Failed to parse Piped JSON -> fall back to Invidious search endpoint
            return@withContext searchInvidiousFallback(baseUrl, encoded, "Invalid Piped search JSON")
        }

        if (pipedPayload.statusCode == 404) {
            return@withContext searchInvidiousFallback(baseUrl, encoded, "HTTP 404 on /search")
        }

        RemoteSearchOutcome(
            ok = false,
            errorCode = "http_error",
            errorMessage = "HTTP ${pipedPayload.statusCode} from /search"
        )
    }

    private fun searchInvidiousFallback(
        baseUrl: String,
        encodedQuery: String,
        priorReason: String
    ): RemoteSearchOutcome {
        val invidiousUrl = "$baseUrl/api/v1/search?q=$encodedQuery&type=video"
        val invResult = executeGet(invidiousUrl)
        val invPayload = invResult.getOrElse { err ->
            val code = if (err is SocketTimeoutException) "timeout" else "network_error"
            return RemoteSearchOutcome(
                ok = false,
                errorCode = code,
                errorMessage = "$priorReason; Invidious fallback failed: ${err.localizedMessage ?: err.javaClass.simpleName}"
            )
        }

        if (invPayload.statusCode != 200) {
            return RemoteSearchOutcome(
                ok = false,
                errorCode = "http_error",
                errorMessage = "$priorReason; Invidious /api/v1/search returned HTTP ${invPayload.statusCode}"
            )
        }

        val parsed = parseInvidiousSearchJson(invPayload.body)
        return if (parsed != null) {
            RemoteSearchOutcome(ok = true, tracks = parsed)
        } else {
            RemoteSearchOutcome(
                ok = false,
                errorCode = "parse_error",
                errorMessage = "Invalid JSON from /api/v1/search"
            )
        }
    }

    private fun parsePipedSearchJson(body: String): List<AudioTrack>? {
        return try {
            val root = JSONObject(body)
            val items = root.optJSONArray("items") ?: return null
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
            tracks
        } catch (_: Throwable) {
            null
        }
    }

    private fun parseInvidiousSearchJson(body: String): List<AudioTrack>? {
        return try {
            val items = JSONArray(body)
            val tracks = mutableListOf<AudioTrack>()

            for (i in 0 until items.length()) {
                val item = items.optJSONObject(i) ?: continue
                val videoId = item.optString("videoId", "").trim()
                if (videoId.isEmpty()) continue

                val title = item.optString("title", "Untitled").ifBlank { "Untitled" }
                val artist = item.optString("author", "Unknown Artist").ifBlank { "Unknown Artist" }
                val durationSec = item.optLong("lengthSeconds", 0L).coerceAtLeast(0L)
                val thumbs = item.optJSONArray("videoThumbnails")
                val thumbnail = thumbs?.optJSONObject(0)?.optString("url", "")
                    ?.takeIf { it.isNotBlank() && it != "null" }

                tracks.add(
                    AudioTrack(
                        id = videoId,
                        title = title,
                        artist = artist,
                        album = "Remote Server",
                        durationMs = durationSec * 1000L,
                        artworkUrl = thumbnail,
                        sourceUri = "remote:$videoId",
                        isLocal = false
                    )
                )
            }
            tracks
        } catch (_: Throwable) {
            null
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

        val encodedId = URLEncoder.encode(cleanId, "UTF-8")
        val pipedUrl = "$baseUrl/streams/$encodedId"

        val pipedResult = executeGet(pipedUrl)
        pipedResult.onSuccess { payload ->
            if (payload.statusCode == 200) {
                parsePipedStreamsJson(payload.body)?.let { stream ->
                    return@withContext Result.success(stream)
                }
            }
        }

        // Fallback to Invidious /api/v1/videos/{trackId}
        val invidiousUrl = "$baseUrl/api/v1/videos/$encodedId"
        val invResult = executeGet(invidiousUrl)
        val invPayload = invResult.getOrElse { err ->
            val pipedErr = pipedResult.exceptionOrNull()?.localizedMessage
                ?: pipedResult.getOrNull()?.let { "HTTP ${it.statusCode}" }
                ?: "unknown error"
            return@withContext Result.failure(
                IOException("Piped ($pipedErr) & Invidious (${err.localizedMessage ?: err.javaClass.simpleName}) both failed.")
            )
        }

        if (invPayload.statusCode != 200) {
            val pipedStatus = pipedResult.getOrNull()?.statusCode?.let { "Piped HTTP $it" }
                ?: (pipedResult.exceptionOrNull()?.localizedMessage ?: "Piped failed")
            return@withContext Result.failure(
                IOException("$pipedStatus; Invidious /api/v1/videos/$cleanId returned HTTP ${invPayload.statusCode}")
            )
        }

        val invStream = parseInvidiousStreamsJson(invPayload.body)
        if (invStream != null) {
            Result.success(invStream)
        } else {
            Result.failure(IOException("No playable audio streams found in /streams or /api/v1/videos for '$cleanId'."))
        }
    }

    private fun parsePipedStreamsJson(body: String): AudioStream? {
        return try {
            val root = JSONObject(body)
            val audioStreams = root.optJSONArray("audioStreams") ?: return null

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
            bestStream
        } catch (_: Throwable) {
            null
        }
    }

    private fun parseInvidiousStreamsJson(body: String): AudioStream? {
        return try {
            val root = JSONObject(body)
            val adaptiveFormats = root.optJSONArray("adaptiveFormats") ?: return null

            var bestStream: AudioStream? = null
            var bestBitrateBps = -1L

            for (i in 0 until adaptiveFormats.length()) {
                val fmt = adaptiveFormats.optJSONObject(i) ?: continue
                val typeRaw = fmt.optString("type", "").trim()
                if (!typeRaw.startsWith("audio/", ignoreCase = true)) continue

                val url = fmt.optString("url", "").trim()
                if (url.isEmpty() || url == "null") continue

                val bitrateBps = fmt.optString("bitrate", "").toLongOrNull()
                    ?: fmt.optLong("bitrate", 0L).coerceAtLeast(0L)

                if (bitrateBps > bestBitrateBps) {
                    bestBitrateBps = bitrateBps
                    val mimeOnly = typeRaw.substringBefore(';').trim()
                    val bitrateKbps = if (bitrateBps > 0L) (bitrateBps / 1000L).toInt() else null
                    bestStream = AudioStream(
                        url = url,
                        mimeType = mimeOnly,
                        bitrateKbps = bitrateKbps,
                        sampleRateHz = null
                    )
                }
            }
            bestStream
        } catch (_: Throwable) {
            null
        }
    }

    private fun executeGet(urlStr: String): Result<HttpResponsePayload> {
        return try {
            val req = Request.Builder()
                .url(urlStr)
                .get()
                .header("User-Agent", MOBILE_USER_AGENT)
                .header("Accept", "application/json")
                .build()

            sharedHttpClient.newCall(req).execute().use { resp ->
                val bodyText = resp.body?.string() ?: ""
                Result.success(HttpResponsePayload(statusCode = resp.code, body = bodyText))
            }
        } catch (err: SocketTimeoutException) {
            Result.failure(err)
        } catch (err: Throwable) {
            Result.failure(err)
        }
    }
}
