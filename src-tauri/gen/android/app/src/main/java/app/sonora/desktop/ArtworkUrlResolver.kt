package app.sonora.desktop

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.net.URLEncoder
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

enum class ArtworkSlot(
    val appleDim: String,
    val subsonicSize: Int,
    val targetPx: Int
) {
    HERO("1400x1400bb", 1200, 1400),
    HERO_FALLBACK("1200x1200bb", 1200, 1200),
    LOCK_SCREEN("1200x1200bb", 1200, 720),
    CARD("600x600bb", 600, 600),
    THUMB("300x300bb", 400, 300),
    WIDGET("600x600bb", 400, 240)
}

/**
 * Centralized high-resolution album artwork URL resolver mirrored with `src/utils/artwork.ts`.
 * Rewrites Apple/iTunes (`mzstatic.com`), OpenSubsonic `/rest/getCoverArt`, and YouTube thumbnail URLs
 * dynamically per display slot, and upgrades blurry YouTube thumbnails via iTunes official square art.
 */
object ArtworkUrlResolver {
    private const val PREFS_NAME = "sonora_hq_artwork_cache"
    private val APPLE_DIM_BB_REGEX = Regex("\\d{2,4}x\\d{2,4}bb")
    private val APPLE_DIM_PLAIN_REGEX = Regex("\\d{2,4}x\\d{2,4}(?=\\.(?:jpg|jpeg|png|webp))", RegexOption.IGNORE_CASE)
    private val SUBSONIC_SIZE_REGEX = Regex("([?&]size=)\\d+", RegexOption.IGNORE_CASE)
    private val YT_VIDEO_ID_REGEX = Regex("https?://(?:i\\.ytimg\\.com|img\\.youtube\\.com)/vi(?:_webp)?/([^/?#]+)/", RegexOption.IGNORE_CASE)
    private val YT_THUMB_VARIANT_REGEX = Regex("(/vi(?:_webp)?/[^/?#]+/)[^/?#]+", RegexOption.IGNORE_CASE)
    private val LETTERBOX_YT_REGEX = Regex("/vi(?:_webp)?/[^/?#]+/(?:hqdefault|sddefault|mqdefault|default)\\.(?:jpg|webp)", RegexOption.IGNORE_CASE)

    private val memoryCache = ConcurrentHashMap<String, String>()

    private val httpClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(6, TimeUnit.SECONDS)
            .readTimeout(8, TimeUnit.SECONDS)
            .followRedirects(true)
            .build()
    }

    fun isYouTubeThumbnail(url: String?): Boolean {
        if (url.isNullOrBlank()) return false
        val lower = url.lowercase()
        return lower.contains("i.ytimg.com") ||
            lower.contains("img.youtube.com") ||
            lower.contains("yt3.ggpht.com")
    }

    fun isLetterboxedYouTubeFallback(url: String?): Boolean {
        if (url.isNullOrBlank()) return false
        val lower = url.lowercase()
        if (!lower.contains("i.ytimg.com") && !lower.contains("img.youtube.com")) return false
        return LETTERBOX_YT_REGEX.containsMatchIn(lower)
    }

    fun getYouTubeCandidates(url: String?): List<String> {
        if (url.isNullOrBlank()) return emptyList()
        val match = YT_VIDEO_ID_REGEX.find(url) ?: return listOf(url)
        val videoId = match.groupValues.getOrNull(1)?.takeIf { it.isNotBlank() } ?: return listOf(url)
        return listOf(
            "https://i.ytimg.com/vi/$videoId/maxresdefault.jpg",
            "https://i.ytimg.com/vi/$videoId/sddefault.jpg",
            "https://i.ytimg.com/vi/$videoId/hqdefault.jpg"
        )
    }

    fun resolve(rawUrl: String?, slot: ArtworkSlot): String? {
        if (rawUrl.isNullOrBlank()) return null
        val trimmed = rawUrl.trim()
        if (trimmed.isEmpty()) return null

        val lower = trimmed.lowercase()
        if (lower.contains("mzstatic.com")) {
            val plainDim = slot.appleDim.removeSuffix("bb")
            return when {
                APPLE_DIM_BB_REGEX.containsMatchIn(trimmed) ->
                    trimmed.replace(APPLE_DIM_BB_REGEX, slot.appleDim)
                APPLE_DIM_PLAIN_REGEX.containsMatchIn(trimmed) ->
                    trimmed.replace(APPLE_DIM_PLAIN_REGEX, plainDim)
                else -> trimmed
            }
        }

        if (lower.contains("/rest/getcoverart")) {
            return if (SUBSONIC_SIZE_REGEX.containsMatchIn(trimmed)) {
                trimmed.replace(SUBSONIC_SIZE_REGEX, "$1${slot.subsonicSize}")
            } else {
                val sep = if (trimmed.contains("?")) "&" else "?"
                "$trimmed${sep}size=${slot.subsonicSize}"
            }
        }

        if (lower.contains("i.ytimg.com") || lower.contains("img.youtube.com")) {
            val variant = when (slot) {
                ArtworkSlot.HERO, ArtworkSlot.HERO_FALLBACK, ArtworkSlot.LOCK_SCREEN, ArtworkSlot.CARD ->
                    "maxresdefault.jpg"
                ArtworkSlot.THUMB, ArtworkSlot.WIDGET ->
                    "hqdefault.jpg"
            }
            if (YT_THUMB_VARIANT_REGEX.containsMatchIn(trimmed)) {
                return trimmed.replace(YT_THUMB_VARIANT_REGEX, "$1$variant")
            }
        }

        if (lower.contains("img.hearthis.at")) {
            return if (slot == ArtworkSlot.THUMB) {
                trimmed.replace("w500_h500", "w200_h200")
            } else {
                trimmed.replace("w200_h200", "w500_h500")
            }
        }

        return trimmed
    }

    suspend fun upgradeYouTubeArtworkViaItunes(
        context: Context,
        canonicalId: String,
        title: String,
        artist: String
    ): String? = withContext(Dispatchers.IO) {
        val key = canonicalId.trim()
        if (key.isEmpty()) return@withContext null

        memoryCache[key]?.let { cached ->
            return@withContext cached.ifEmpty { null }
        }

        val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        if (prefs.contains(key)) {
            val saved = prefs.getString(key, "").orEmpty()
            memoryCache[key] = saved
            return@withContext saved.ifEmpty { null }
        }

        val cleanTitle = RemoteAudioSourceRepository.sanitizeCatalogTitle(title)
        val primaryArtist = RemoteAudioSourceRepository.extractPrimaryArtist(artist)
        val query = "$cleanTitle $primaryArtist".trim()
        if (query.isEmpty()) return@withContext null

        try {
            val encoded = URLEncoder.encode(query, "UTF-8")
            val req = Request.Builder()
                .url("https://itunes.apple.com/search?term=$encoded&entity=song&limit=3")
                .header("Accept", "application/json")
                .get()
                .build()
            httpClient.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@withContext null
                val body = resp.body?.string().orEmpty()
                val results = JSONObject(body).optJSONArray("results")
                if (results != null && results.length() > 0) {
                    val best = results.optJSONObject(0)
                    val art100 = best?.optString("artworkUrl100").orEmpty()
                    if (art100.isNotBlank()) {
                        val upgraded = resolve(art100, ArtworkSlot.HERO) ?: art100
                        memoryCache[key] = upgraded
                        prefs.edit().putString(key, upgraded).apply()
                        return@withContext upgraded
                    }
                }
            }
        } catch (_: Throwable) {
            return@withContext null
        }

        memoryCache[key] = ""
        prefs.edit().putString(key, "").apply()
        null
    }
}
