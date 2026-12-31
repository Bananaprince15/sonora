package app.sonora.desktop

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.Request
import org.json.JSONArray
import java.net.URLEncoder
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap

data class SponsorSegment(
    val uuid: String,
    val startMs: Long,
    val endMs: Long,
    val category: String
)

data class SponsorSkipEvent(
    val uuid: String,
    val trackId: String,
    val startMs: Long,
    val endMs: Long,
    val label: String = "Skipped non-music intro"
)

/**
 * Privacy-preserving SponsorBlock client fetching `music_offtopic` skip segments
 * by 4-char SHA-256 videoId hash prefix. Strictly cached in memory with 3s timeouts
 * and silently ignored on HTTP 404 or network failure.
 */
object SponsorBlockClient {
    private const val ENDPOINT_PREFIX = "https://sponsor.ajay.app/api/skipSegments/"
    private val cache = ConcurrentHashMap<String, List<SponsorSegment>>()

    private val httpClient by lazy {
        SonoraHttpClient.withTimeouts(connectSec = 3, readSec = 3, writeSec = 3)
    }

    internal fun sha256Prefix4(videoId: String): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(videoId.toByteArray(Charsets.UTF_8))
        val hex = StringBuilder(digest.size * 2)
        for (b in digest) {
            hex.append("%02x".format(b))
        }
        return hex.substring(0, 4)
    }

    fun getCachedSegments(videoId: String): List<SponsorSegment>? = cache[videoId]

    suspend fun fetchMusicOfftopicSegments(videoId: String): List<SponsorSegment> = withContext(Dispatchers.IO) {
        val cleanId = videoId.trim()
        if (!cleanId.matches(Regex("^[A-Za-z0-9_-]{11}$"))) {
            return@withContext emptyList()
        }
        cache[cleanId]?.let { return@withContext it }

        try {
            val prefix = sha256Prefix4(cleanId)
            val categories = URLEncoder.encode("""["music_offtopic"]""", "UTF-8")
            val url = "$ENDPOINT_PREFIX$prefix?service=YouTube&categories=$categories"
            val req = Request.Builder()
                .url(url)
                .get()
                .header("Accept", "application/json")
                .header("User-Agent", "SONORA/0.9.0 (Android)")
                .build()

            val parsed = httpClient.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@use emptyList<SponsorSegment>()
                val body = resp.body?.string().orEmpty()
                if (body.isBlank()) return@use emptyList<SponsorSegment>()
                parseSegmentsJson(body, cleanId)
            }
            cache[cleanId] = parsed
            parsed
        } catch (_: Throwable) {
            emptyList()
        }
    }

    internal fun parseSegmentsJson(rawJson: String, targetVideoId: String): List<SponsorSegment> {
        return try {
            val videos = JSONArray(rawJson)
            val out = mutableListOf<SponsorSegment>()
            for (i in 0 until videos.length()) {
                val vidObj = videos.optJSONObject(i) ?: continue
                if (vidObj.optString("videoID") != targetVideoId) continue
                val segs = vidObj.optJSONArray("segments") ?: continue
                for (j in 0 until segs.length()) {
                    val seg = segs.optJSONObject(j) ?: continue
                    val category = seg.optString("category")
                    val actionType = seg.optString("actionType")
                    if (category != "music_offtopic" || actionType != "skip") continue
                    val arr = seg.optJSONArray("segment") ?: continue
                    if (arr.length() < 2) continue
                    val startMs = (arr.optDouble(0, -1.0) * 1000.0).toLong()
                    val endMs = (arr.optDouble(1, -1.0) * 1000.0).toLong()
                    val uuid = seg.optString("UUID").ifBlank { "$targetVideoId:$startMs:$endMs" }
                    if (startMs >= 0L && endMs - startMs >= 1_500L) {
                        out.add(SponsorSegment(uuid = uuid, startMs = startMs, endMs = endMs, category = category))
                    }
                }
            }
            out.sortedBy { it.startMs }
        } catch (_: Throwable) {
            emptyList()
        }
    }
}
