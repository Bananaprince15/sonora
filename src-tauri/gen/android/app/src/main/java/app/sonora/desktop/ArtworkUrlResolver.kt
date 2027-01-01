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
    HERO("1000x1000bb", 1000, 1000),
    HERO_FALLBACK("600x600bb", 600, 600),
    LOCK_SCREEN("600x600bb", 600, 512),
    CARD("400x400bb", 400, 400),
    THUMB("200x200bb", 200, 200),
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
        SonoraHttpClient.withTimeouts(connectSec = 6, readSec = 8, writeSec = 6)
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
        if (lower.contains("dzcdn.net") ||
            lower.contains("lh3.googleusercontent.com") ||
            lower.contains("yt3.ggpht.com") ||
            lower.contains("yt3.googleusercontent.com") ||
            lower.contains("mzstatic.com") ||
            lower.contains("i.ytimg.com") ||
            lower.contains("img.youtube.com") ||
            lower.contains("/rest/getcoverart") ||
            lower.contains("img.hearthis.at")
        ) {
            val tier = when (slot) {
                ArtworkSlot.HERO -> ArtworkTier.HERO
                ArtworkSlot.HERO_FALLBACK, ArtworkSlot.LOCK_SCREEN, ArtworkSlot.CARD -> ArtworkTier.CARD
                ArtworkSlot.THUMB, ArtworkSlot.WIDGET -> ArtworkTier.THUMB
            }
            if (slot == ArtworkSlot.HERO_FALLBACK && lower.contains("mzstatic.com")) {
                return ArtworkUrlUpgrader.upgrade(trimmed, ArtworkTier.HERO)?.let {
                    ArtworkUrlUpgrader.fallbackHeroUrl(it) ?: it
                }
            }
            return ArtworkUrlUpgrader.upgrade(trimmed, tier)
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
