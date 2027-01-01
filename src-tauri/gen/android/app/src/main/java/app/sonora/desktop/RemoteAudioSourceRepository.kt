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
import kotlin.math.abs

/**
 * Thrown when the user has not configured a REST API Server URL in Settings yet.
 */
class ServerUrlNotConfiguredException :
    IllegalStateException("No Server URL configured. Open Settings to enter your API server URL.")

/**
 * Persistent SharedPreferences store for the primary REST API Server URL and optional backup URLs.
 * Automatically prepends `https://` when a scheme is omitted.
 */
object RemoteServerPrefs {
    private const val PREFS_NAME = "sonora_remote_api_prefs"
    private const val KEY_SERVER_URL = "server_base_url"
    private const val KEY_BACKUP_URLS = "backup_server_urls_json"
    private const val KEY_PLAYBACK_MODE = "playback_engine_mode"
    private const val KEY_CODEC_PREF = "audio_codec_preference"
    private const val KEY_SKIP_SILENCE = "audio_skip_silence"
    private const val KEY_USB_BIT_PERFECT = "audio_usb_bit_perfect"
    private const val KEY_NORMALIZATION = "audio_normalization"
    private const val KEY_CROSSFADE_MS = "audio_crossfade_ms"
    const val DEFAULT_CROSSFADE_MS = 9_000
    private const val KEY_EQ_STATE_JSON = "audio_eq_state_json"
    private const val KEY_AUTOPLAY_ENABLED = "audio_autoplay_enabled"
    private const val KEY_EQ_PRESET_NAME = "audio_eq_preset_name"
    private const val KEY_PREFER_STUDIO_MASTERS = "audio_prefer_studio_masters"
    private const val KEY_SKIP_SPONSORBLOCK = "audio_skip_sponsorblock"
    private const val KEY_GAPLESS_ENABLED = "audio_gapless_enabled"
    private const val KEY_STEREO_BALANCE = "audio_stereo_balance"
    private const val KEY_MONO_DOWNMIX = "audio_mono_downmix"
    const val MODE_ON_DEVICE = "on_device"
    const val MODE_REMOTE = "remote"
    const val CODEC_OPUS = "opus"
    const val CODEC_AAC = "aac"

    fun getStereoBalance(context: Context): Float = try {
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getFloat(KEY_STEREO_BALANCE, 0.0f).coerceIn(-1.0f, 1.0f)
    } catch (_: Throwable) {
        0.0f
    }

    fun setStereoBalance(context: Context, balance: Float) {
        try {
            context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit().putFloat(KEY_STEREO_BALANCE, balance.coerceIn(-1.0f, 1.0f)).apply()
        } catch (_: Throwable) {
        }
    }

    fun getMonoDownmix(context: Context): Boolean = try {
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getBoolean(KEY_MONO_DOWNMIX, false)
    } catch (_: Throwable) {
        false
    }

    fun setMonoDownmix(context: Context, enabled: Boolean) {
        try {
            context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit().putBoolean(KEY_MONO_DOWNMIX, enabled).apply()
        } catch (_: Throwable) {
        }
    }

    fun getPreferStudioMasters(context: Context): Boolean = try {
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getBoolean(KEY_PREFER_STUDIO_MASTERS, true)
    } catch (_: Throwable) {
        true
    }

    fun setPreferStudioMasters(context: Context, enabled: Boolean) {
        try {
            context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit().putBoolean(KEY_PREFER_STUDIO_MASTERS, enabled).apply()
        } catch (_: Throwable) {
        }
    }

    fun getSkipSponsorBlock(context: Context): Boolean = try {
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getBoolean(KEY_SKIP_SPONSORBLOCK, true)
    } catch (_: Throwable) {
        true
    }

    fun setSkipSponsorBlock(context: Context, enabled: Boolean) {
        try {
            context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit().putBoolean(KEY_SKIP_SPONSORBLOCK, enabled).apply()
        } catch (_: Throwable) {
        }
    }

    fun getGaplessEnabled(context: Context): Boolean = try {
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getBoolean(KEY_GAPLESS_ENABLED, true)
    } catch (_: Throwable) {
        true
    }

    fun setGaplessEnabled(context: Context, enabled: Boolean) {
        try {
            context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit().putBoolean(KEY_GAPLESS_ENABLED, enabled).apply()
        } catch (_: Throwable) {
        }
    }

    fun getAutoplayEnabled(context: Context): Boolean {
        return try {
            context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .getBoolean(KEY_AUTOPLAY_ENABLED, true)
        } catch (_: Throwable) {
            true
        }
    }

    fun setAutoplayEnabled(context: Context, enabled: Boolean) {
        try {
            context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit().putBoolean(KEY_AUTOPLAY_ENABLED, enabled).apply()
        } catch (_: Throwable) {
        }
    }

    fun getEqPresetName(context: Context): String {
        return try {
            context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .getString(KEY_EQ_PRESET_NAME, "Flat")?.takeIf { it.isNotBlank() } ?: "Flat"
        } catch (_: Throwable) {
            "Flat"
        }
    }

    fun setEqPresetName(context: Context, name: String) {
        val clean = name.trim().ifBlank { "Flat" }
        try {
            context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit().putString(KEY_EQ_PRESET_NAME, clean).apply()
        } catch (_: Throwable) {
        }
    }

    fun getCodecPreference(context: Context): String {
        return try {
            val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val saved = prefs.getString(KEY_CODEC_PREF, CODEC_OPUS)
            if (saved == CODEC_AAC) CODEC_AAC else CODEC_OPUS
        } catch (_: Throwable) {
            CODEC_OPUS
        }
    }

    fun setCodecPreference(context: Context, pref: String): String {
        val clean = if (pref == CODEC_AAC) CODEC_AAC else CODEC_OPUS
        try {
            val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit().putString(KEY_CODEC_PREF, clean).apply()
        } catch (_: Throwable) {
        }
        return clean
    }

    fun getSkipSilenceEnabled(context: Context): Boolean {
        return try {
            context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .getBoolean(KEY_SKIP_SILENCE, false)
        } catch (_: Throwable) {
            false
        }
    }

    fun setSkipSilenceEnabled(context: Context, enabled: Boolean) {
        try {
            context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit().putBoolean(KEY_SKIP_SILENCE, enabled).apply()
        } catch (_: Throwable) {
        }
    }

    fun getUsbBitPerfectEnabled(context: Context): Boolean {
        return try {
            context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .getBoolean(KEY_USB_BIT_PERFECT, false)
        } catch (_: Throwable) {
            false
        }
    }

    fun setUsbBitPerfectEnabled(context: Context, enabled: Boolean) {
        try {
            context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit().putBoolean(KEY_USB_BIT_PERFECT, enabled).apply()
        } catch (_: Throwable) {
        }
    }

    fun getNormalizationEnabled(context: Context): Boolean {
        return try {
            context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .getBoolean(KEY_NORMALIZATION, false)
        } catch (_: Throwable) {
            false
        }
    }

    fun getCrossfadeMs(context: Context): Int {
        return try {
            context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .getInt(KEY_CROSSFADE_MS, DEFAULT_CROSSFADE_MS).coerceIn(0, 12_000)
        } catch (_: Throwable) {
            DEFAULT_CROSSFADE_MS
        }
    }

    fun setCrossfadeMs(context: Context, ms: Int) {
        try {
            context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit().putInt(KEY_CROSSFADE_MS, ms.coerceIn(0, 12_000)).apply()
        } catch (_: Throwable) {
        }
    }

    fun setNormalizationEnabled(context: Context, enabled: Boolean) {
        try {
            context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit().putBoolean(KEY_NORMALIZATION, enabled).apply()
        } catch (_: Throwable) {
        }
    }

    fun getEqStateJson(context: Context): String {
        return try {
            context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .getString(KEY_EQ_STATE_JSON, "") ?: ""
        } catch (_: Throwable) {
            ""
        }
    }

    fun setEqStateJson(context: Context, json: String) {
        try {
            context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit().putString(KEY_EQ_STATE_JSON, json).apply()
        } catch (_: Throwable) {
        }
    }

    fun getPlaybackMode(context: Context): String {
        return try {
            val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val saved = prefs.getString(KEY_PLAYBACK_MODE, MODE_ON_DEVICE)
            if (saved == MODE_REMOTE) MODE_REMOTE else MODE_ON_DEVICE
        } catch (_: Throwable) {
            MODE_ON_DEVICE
        }
    }

    fun setPlaybackMode(context: Context, mode: String): String {
        val clean = if (mode == MODE_REMOTE) MODE_REMOTE else MODE_ON_DEVICE
        try {
            val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit().putString(KEY_PLAYBACK_MODE, clean).apply()
        } catch (_: Throwable) {
        }
        return clean
    }

    fun normalizeUrl(raw: String): String {
        val cleaned = raw
            .replace(Regex("[`\"'*<>\\[\\]()\\s]+"), "")
            .trim()
        if (cleaned.isEmpty()) return ""
        val withScheme = if (
            cleaned.startsWith("http://", ignoreCase = true) ||
            cleaned.startsWith("https://", ignoreCase = true)
        ) {
            cleaned
        } else {
            "https://$cleaned"
        }
        return try {
            val uri = java.net.URI(withScheme)
            val scheme = (uri.scheme ?: "https").lowercase()
            val host = uri.host
            if (!host.isNullOrBlank()) {
                val portPart = if (uri.port > 0) ":${uri.port}" else ""
                "$scheme://$host$portPart"
            } else {
                // Fallback if URI couldn't extract host (e.g. non-standard characters)
                val match = Regex("^(https?://[^/?#]+)", RegexOption.IGNORE_CASE).find(withScheme)
                (match?.groupValues?.get(1) ?: withScheme).trimEnd('/')
            }
        } catch (_: Throwable) {
            val match = Regex("^(https?://[^/?#]+)", RegexOption.IGNORE_CASE).find(withScheme)
            (match?.groupValues?.get(1) ?: withScheme).trimEnd('/')
        }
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

    fun getBackupServerUrls(context: Context): List<String> {
        return try {
            val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val raw = prefs.getString(KEY_BACKUP_URLS, "[]") ?: "[]"
            val arr = JSONArray(raw)
            val out = mutableListOf<String>()
            for (i in 0 until arr.length()) {
                val u = normalizeUrl(arr.optString(i, ""))
                if (u.isNotEmpty() && !out.contains(u)) {
                    out.add(u)
                }
            }
            out
        } catch (_: Throwable) {
            emptyList()
        }
    }

    fun setBackupServerUrls(context: Context, rawUrls: List<String>): List<String> {
        val clean = rawUrls.map { normalizeUrl(it) }.filter { it.isNotEmpty() }.distinct()
        try {
            val arr = JSONArray()
            clean.forEach { arr.put(it) }
            val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit().putString(KEY_BACKUP_URLS, arr.toString()).apply()
        } catch (_: Throwable) {
        }
        return clean
    }

    fun getAllConfiguredServers(context: Context): List<String> {
        val all = mutableListOf<String>()
        val primary = getServerUrl(context)
        if (primary.isNotEmpty()) all.add(primary)
        for (backup in getBackupServerUrls(context)) {
            if (!all.contains(backup)) all.add(backup)
        }
        return all
    }
}

data class ItunesCatalogTrack(
    val id: String,
    val title: String,
    val artist: String,
    val album: String,
    val durationMs: Long,
    val artworkUrl: String?,
    val releaseYear: Int?,
    val genre: String?,
    val previewUrl: String?
)

data class ItunesSearchOutcome(
    val ok: Boolean,
    val tracks: List<ItunesCatalogTrack> = emptyList(),
    val errorMessage: String? = null
)

/**
 * Structured response envelope used by the WebView JS bridge for clean error & retry UI.
 */
data class RemoteSearchOutcome(
    val ok: Boolean,
    val tracks: List<AudioTrack> = emptyList(),
    val errorCode: String? = null,
    val errorMessage: String? = null,
    val usedServerUrl: String? = null
)

data class RemoteServerCheck(
    val url: String,
    val ok: Boolean,
    val message: String,
    val elapsedMs: Long = 0L
)

data class RemoteTestOutcome(
    val ok: Boolean,
    val message: String,
    val checks: List<RemoteServerCheck> = emptyList()
)

data class ResolvedOfficialTrack(
    val matchedTrackId: String,
    val matchedTitle: String,
    val matchedChannel: String,
    val serverUrl: String,
    val serverIndex: Int,
    val stream: AudioStream,
    val fallbackStreams: List<AudioStream> = emptyList()
)

private data class HttpResponsePayload(
    val statusCode: Int,
    val body: String
)

/**
 * Implementation of [AudioSourceRepository] backed by OkHttp with:
 * - Official iTunes Search API catalog lookup (clean metadata + 600x600 artwork)
 * - Two-pass anti-remix official-track matching (`- Topic`, `VEVO`, artist match, sanitized title)
 * - Multi-format stream prioritization (`audio/mp4` progressive -> `audio/webm` / `opus`)
 * - Both Piped (`/search`, `/streams/{id}`) and Invidious (`/api/v1/search`, `/api/v1/videos/{id}`) support
 * - Multi-server failover & automatic retry on HTTP 403/404/416 or timeout
 * - Instant offline playback lookup from Room DB
 */
class RemoteAudioSourceRepository(
    private val context: Context
) : AudioSourceRepository {

    companion object {
        private const val TAG = "SonoraPlayback"
        private const val MOBILE_USER_AGENT =
            "Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36"

        private val HARD_BANNED_MODIFIERS = listOf(
            "nightcore" to Regex("\\bnightcore\\b", RegexOption.IGNORE_CASE),
            "slowed" to Regex("\\bslowed\\b", RegexOption.IGNORE_CASE),
            "reverb" to Regex("\\breverb\\b", RegexOption.IGNORE_CASE),
            "sped up" to Regex("\\bsped\\s*up\\b", RegexOption.IGNORE_CASE),
            "8d" to Regex("\\b8d\\b", RegexOption.IGNORE_CASE),
            "karaoke" to Regex("\\bkaraoke\\b", RegexOption.IGNORE_CASE),
            "ringtone" to Regex("\\bringtone\\b", RegexOption.IGNORE_CASE),
            "mashup" to Regex("\\bmashup\\b", RegexOption.IGNORE_CASE)
        )

        private val STRICT_BANNED_MODIFIERS = HARD_BANNED_MODIFIERS + listOf(
            "remix" to Regex("\\bremix\\b", RegexOption.IGNORE_CASE),
            "cover" to Regex("\\bcover\\b", RegexOption.IGNORE_CASE),
            "instrumental" to Regex("\\binstrumental\\b", RegexOption.IGNORE_CASE),
            "live" to Regex("\\blive\\b", RegexOption.IGNORE_CASE)
        )

        private val NOISY_TITLE_SUFFIXES = listOf(
            Regex("\\s*[\\[(]\\s*(?:feat\\.?|ft\\.?)[^\\])]*[\\])]", RegexOption.IGNORE_CASE),
            Regex("\\s*[\\[(]\\s*(?:explicit|clean|deluxe(?:\\s+edition)?|bonus\\s+track|single\\s+version|radio\\s+edit|remastered(?:\\s+\\d{4})?|\\d{4}\\s+remaster)\\s*[\\])]", RegexOption.IGNORE_CASE),
            Regex("\\s+-\\s+From\\s+.+$", RegexOption.IGNORE_CASE),
            Regex("\\s*\\|\\s*.+$")
        )

        fun sanitizeCatalogTitle(rawTitle: String): String {
            var cleaned = rawTitle.trim()
            for (regex in NOISY_TITLE_SUFFIXES) {
                cleaned = cleaned.replace(regex, "")
            }
            return cleaned.replace(Regex("\\s+"), " ").trim().ifEmpty { rawTitle.trim() }
        }

        fun extractPrimaryArtist(rawArtist: String): String {
            val split = rawArtist
                .split(Regex("\\s*(?:,|&|\\bfeat\\.?\\b|\\bft\\.?\\b|\\bx\\b)\\s*", RegexOption.IGNORE_CASE))
                .firstOrNull { it.isNotBlank() }
            return (split ?: rawArtist).replace(Regex("\\s+"), " ").trim()
        }

        private val sharedHttpClient: OkHttpClient by lazy {
            SonoraHttpClient.withTimeouts(connectSec = 12, readSec = 15, writeSec = 12, callSec = 18)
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

        private fun normalizeText(raw: String): String {
            return raw.lowercase()
                .replace(Regex("[^a-z0-9\\s]"), " ")
                .replace(Regex("\\s+"), " ")
                .trim()
        }

        /**
         * Scores a candidate stream item against an official track's metadata.
         * Returns `Int.MIN_VALUE` if the candidate contains a banned modifier absent from the official title.
         */
        fun scoreOfficialAudioCandidate(
            candidateTitle: String,
            candidateChannel: String,
            candidateDurationMs: Long,
            officialTitle: String,
            officialArtist: String,
            officialDurationMs: Long,
            broadFallback: Boolean = false
        ): Int {
            val officialTitleLower = officialTitle.lowercase()
            val candidateTitleLower = candidateTitle.lowercase()

            // Always reject Shorts (< 45s) unless official track itself is short
            if (candidateDurationMs in 1L..44_999L && (officialDurationMs == 0L || officialDurationMs >= 60_000L)) {
                return Int.MIN_VALUE
            }

            // Always reject banned junk tags absent from the official title
            val junkRegexes = listOf(
                Regex("\\bkaraoke\\b", RegexOption.IGNORE_CASE),
                Regex("\\bnightcore\\b", RegexOption.IGNORE_CASE),
                Regex("\\bslowed\\b", RegexOption.IGNORE_CASE),
                Regex("\\b8d\\b", RegexOption.IGNORE_CASE),
                Regex("\\bmashup\\b", RegexOption.IGNORE_CASE),
                Regex("\\bmegamix\\b", RegexOption.IGNORE_CASE),
                Regex("\\bdj\\s*nonstop\\b|\\bnonstop\\s*dj\\b", RegexOption.IGNORE_CASE)
            )
            for (rx in junkRegexes) {
                if (rx.containsMatchIn(candidateTitleLower) && !rx.containsMatchIn(officialTitleLower)) {
                    return Int.MIN_VALUE
                }
            }

            val modifiers = if (broadFallback) {
                HARD_BANNED_MODIFIERS + ("remix" to Regex("\\bremix\\b", RegexOption.IGNORE_CASE))
            } else {
                STRICT_BANNED_MODIFIERS
            }
            for ((_, regex) in modifiers) {
                if (regex.containsMatchIn(candidateTitleLower) && !regex.containsMatchIn(officialTitleLower)) {
                    return Int.MIN_VALUE
                }
            }

            var score = 0
            val candTitleNorm = normalizeText(candidateTitle)
            val candChanNorm = normalizeText(candidateChannel)
            val offTitleNorm = normalizeText(sanitizeCatalogTitle(officialTitle))
            val offArtistNorm = normalizeText(extractPrimaryArtist(officialArtist))
            val rawChanTrim = candidateChannel.trim()

            // Core title words match check (handles romanized/alternate spacing)
            val titleWords = offTitleNorm.split(' ').filter { it.length >= 2 }
            val titleWordMatches = titleWords.count { candTitleNorm.contains(it) }
            val coreTitleMatched =
                (offTitleNorm.isNotEmpty() && candTitleNorm.contains(offTitleNorm)) ||
                    (titleWords.isNotEmpty() && titleWordMatches >= ((titleWords.size + 1) / 2))

            // Primary artist match check (crucial for Sinhala / Tamil / non-Latin YouTube titles)
            val artistMatched = offArtistNorm.isNotEmpty() &&
                (candChanNorm.contains(offArtistNorm) || candTitleNorm.contains(offArtistNorm))
            val diffSec = if (officialDurationMs > 0L && candidateDurationMs > 0L) {
                abs(candidateDurationMs - officialDurationMs) / 1000L
            } else {
                Long.MAX_VALUE
            }
            val artistAndDurationMatched = artistMatched &&
                (officialDurationMs <= 0L || candidateDurationMs <= 0L || diffSec <= 45L)

            // Reject only genuinely unrelated uploads (neither core title nor artist+duration matches)
            if (!coreTitleMatched && !artistAndDurationMatched) {
                return Int.MIN_VALUE
            }

            // Prioritize official label/artist channels
            when {
                rawChanTrim.endsWith(" - Topic", ignoreCase = true) -> score += 120
                rawChanTrim.contains("VEVO", ignoreCase = true) -> score += 100
                offArtistNorm.isNotEmpty() && candChanNorm == offArtistNorm -> score += 90
                offArtistNorm.isNotEmpty() && candChanNorm.contains(offArtistNorm) -> score += 55
            }

            // Title match quality
            when {
                offTitleNorm.isNotEmpty() && candTitleNorm == offTitleNorm -> score += 80
                offTitleNorm.isNotEmpty() && candTitleNorm.contains(offTitleNorm) -> score += 60
                coreTitleMatched -> score += 40
                artistAndDurationMatched -> score += 35
            }

            if (candidateTitleLower.contains("official audio")) {
                score += 30
            } else if (broadFallback && (candidateTitleLower.contains("lyric") || candidateTitleLower.contains("audio"))) {
                score += 22
            } else if (candidateTitleLower.contains("official video") || candidateTitleLower.contains("music video")) {
                score += 10
            }

            // Duration proximity (±40s friendly for non-Latin official uploads)
            if (officialDurationMs > 0L && candidateDurationMs > 0L) {
                score += if (!broadFallback) {
                    when {
                        diffSec <= 5L -> 100
                        diffSec <= 20L -> 80
                        diffSec <= 40L -> 50
                        diffSec <= 90L -> -45
                        else -> -100
                    }
                } else {
                    when {
                        diffSec <= 10L -> 90
                        diffSec <= 40L -> 65
                        diffSec <= 90L -> -20
                        else -> -90
                    }
                }
            }

            return score
        }

        private fun isRetryableStatus(code: Int): Boolean {
            return code == 403 || code == 404 || code == 408 || code == 416 || code == 429 || code in 500..504
        }
    }

    suspend fun searchItunesCatalog(query: String, limit: Int = 25): ItunesSearchOutcome =
        withContext(Dispatchers.IO) {
            val clean = query.trim()
            if (clean.isEmpty()) return@withContext ItunesSearchOutcome(ok = true, tracks = emptyList())

            val encoded = URLEncoder.encode(clean, "UTF-8")
            val url = "https://itunes.apple.com/search?term=$encoded&media=music&entity=song&limit=$limit"
            val result = executeGet(url)
            val payload = result.getOrElse { err ->
                return@withContext ItunesSearchOutcome(
                    ok = false,
                    errorMessage = if (err is SocketTimeoutException) {
                        "iTunes catalog search timed out after 12s."
                    } else {
                        err.localizedMessage ?: "Failed to search official music catalog."
                    }
                )
            }
            if (payload.statusCode != 200) {
                return@withContext ItunesSearchOutcome(
                    ok = false,
                    errorMessage = "iTunes Search returned HTTP ${payload.statusCode}"
                )
            }

            try {
                val root = JSONObject(payload.body)
                val results = root.optJSONArray("results") ?: JSONArray()
                val tracks = mutableListOf<ItunesCatalogTrack>()
                for (i in 0 until results.length()) {
                    val item = results.optJSONObject(i) ?: continue
                    val rawId = item.optLong("trackId", 0L)
                    if (rawId <= 0L) continue
                    val title = item.optString("trackName", "").trim()
                    val artist = item.optString("artistName", "").trim()
                    if (title.isEmpty() || artist.isEmpty()) continue
                    val album = item.optString("collectionName", "Single").ifBlank { "Single" }
                    val durMs = item.optLong("trackTimeMillis", 0L).coerceAtLeast(0L)
                    val artRaw = item.optString("artworkUrl100", "").trim()
                    val art600 = artRaw
                        .replace("100x100bb", "600x600bb")
                        .replace("100x100", "600x600")
                        .takeIf { it.isNotBlank() && it != "null" }
                    val releaseDate = item.optString("releaseDate", "")
                    val releaseYear = releaseDate.take(4).toIntOrNull()
                    val genre = item.optString("primaryGenreName", "").takeIf { it.isNotBlank() && it != "null" }
                    val previewUrl = item.optString("previewUrl", "").takeIf { it.isNotBlank() && it != "null" }

                    tracks.add(
                        ItunesCatalogTrack(
                            id = "itunes:$rawId",
                            title = title,
                            artist = artist,
                            album = album,
                            durationMs = durMs,
                            artworkUrl = art600,
                            releaseYear = releaseYear,
                            genre = genre,
                            previewUrl = previewUrl
                        )
                    )
                }
                ItunesSearchOutcome(ok = true, tracks = tracks)
            } catch (err: Throwable) {
                ItunesSearchOutcome(ok = false, errorMessage = "Invalid iTunes Search JSON: ${err.localizedMessage}")
            }
        }

    suspend fun testConnection(): RemoteTestOutcome = withContext(Dispatchers.IO) {
        val servers = RemoteServerPrefs.getAllConfiguredServers(context)
        if (servers.isEmpty()) {
            return@withContext RemoteTestOutcome(
                ok = false,
                message = "No Server URL saved. Enter a URL and tap Save Server URL first."
            )
        }

        val checks = servers.map { baseUrl -> checkSingleServer(baseUrl) }
        val connectedCount = checks.count { it.ok }
        val summary = if (checks.size == 1) {
            checks[0].message
        } else {
            checks.mapIndexed { idx, c ->
                val label = if (idx == 0) "Primary" else "Backup $idx"
                "$label (${c.url}): ${c.message}"
            }.joinToString(" | ")
        }

        RemoteTestOutcome(
            ok = connectedCount > 0,
            message = if (connectedCount > 0 && checks.size == 1) "Connected" else summary,
            checks = checks
        )
    }

    private fun checkSingleServer(baseUrl: String): RemoteServerCheck {
        val startedMs = System.currentTimeMillis()
        fun elapsed() = (System.currentTimeMillis() - startedMs).coerceAtLeast(1L)
        val pipedRes = executeGet("$baseUrl/search?q=test&filter=music_songs")
        pipedRes.onSuccess { payload ->
            if (payload.statusCode == 200) {
                return RemoteServerCheck(url = baseUrl, ok = true, message = "Connected", elapsedMs = elapsed())
            }
            if (payload.statusCode == 404) {
                val invidiousRes = executeGet("$baseUrl/api/v1/search?q=test&type=video")
                invidiousRes.onSuccess { invPayload ->
                    return if (invPayload.statusCode == 200) {
                        RemoteServerCheck(url = baseUrl, ok = true, message = "Connected", elapsedMs = elapsed())
                    } else {
                        RemoteServerCheck(
                            url = baseUrl,
                            ok = false,
                            message = "HTTP ${invPayload.statusCode} from /api/v1/search",
                            elapsedMs = elapsed()
                        )
                    }
                }.onFailure { err ->
                    return RemoteServerCheck(
                        url = baseUrl,
                        ok = false,
                        message = if (err is SocketTimeoutException) "Timed out (12s)" else (err.localizedMessage ?: err.javaClass.simpleName),
                        elapsedMs = elapsed()
                    )
                }
            }
            return RemoteServerCheck(url = baseUrl, ok = false, message = "HTTP ${payload.statusCode}", elapsedMs = elapsed())
        }.onFailure { err ->
            return RemoteServerCheck(
                url = baseUrl,
                ok = false,
                message = if (err is SocketTimeoutException) "Timed out (12s)" else (err.localizedMessage ?: err.javaClass.simpleName),
                elapsedMs = elapsed()
            )
        }
        return RemoteServerCheck(url = baseUrl, ok = false, message = "Connection failed", elapsedMs = elapsed())
    }

    private fun upgradeArtwork600(raw: String?): String? {
        val trimmed = raw?.trim().orEmpty()
        if (trimmed.isEmpty() || trimmed == "null") return null
        return trimmed
            .replace(Regex("\\d{2,4}x\\d{2,4}bb"), "600x600bb")
            .replace(Regex("\\d{2,4}x\\d{2,4}(?=\\.(?:jpg|jpeg|png|webp))", RegexOption.IGNORE_CASE), "600x600")
    }

    private fun extractAlbumIdFromAppleUrl(url: String): String {
        val m = Regex("/album/[^/]+/(\\d+)").find(url) ?: Regex("/id(\\d+)").find(url)
        return m?.groupValues?.get(1).orEmpty()
    }

    private fun parseAppleRssV2Albums(body: String): JSONArray? {
        return try {
            val root = JSONObject(body)
            val results = root.optJSONObject("feed")?.optJSONArray("results") ?: return null
            if (results.length() == 0) return null
            val out = JSONArray()
            for (i in 0 until results.length()) {
                val item = results.optJSONObject(i) ?: continue
                val id = item.optString("id", "").trim()
                val title = item.optString("name", "").trim()
                val artist = item.optString("artistName", "").trim()
                if (id.isEmpty() || title.isEmpty()) continue
                val genres = item.optJSONArray("genres")
                val genreName = genres?.optJSONObject(0)?.optString("name", "")?.takeIf { it.isNotBlank() }
                val art = upgradeArtwork600(item.optString("artworkUrl100", ""))
                out.put(JSONObject().apply {
                    put("id", id)
                    put("collectionId", id)
                    put("title", title)
                    put("artist", artist.ifBlank { "Unknown Artist" })
                    put("releaseDate", item.optString("releaseDate", ""))
                    put("genre", genreName ?: JSONObject.NULL)
                    put("artworkUrl", art ?: JSONObject.NULL)
                    put("trackCount", JSONObject.NULL)
                })
            }
            if (out.length() > 0) out else null
        } catch (_: Throwable) {
            null
        }
    }

    private fun parseAppleRssV2Songs(body: String): JSONArray? {
        return try {
            val root = JSONObject(body)
            val results = root.optJSONObject("feed")?.optJSONArray("results") ?: return null
            if (results.length() == 0) return null
            val out = JSONArray()
            for (i in 0 until results.length()) {
                val item = results.optJSONObject(i) ?: continue
                val id = item.optString("id", "").trim()
                val title = item.optString("name", "").trim()
                val artist = item.optString("artistName", "").trim()
                if (id.isEmpty() || title.isEmpty()) continue
                val url = item.optString("url", "")
                val collectionId = extractAlbumIdFromAppleUrl(url)
                val genres = item.optJSONArray("genres")
                val genreName = genres?.optJSONObject(0)?.optString("name", "")?.takeIf { it.isNotBlank() }
                val art = upgradeArtwork600(item.optString("artworkUrl100", ""))
                out.put(JSONObject().apply {
                    put("id", "itunes:$id")
                    put("collectionId", collectionId.takeIf { it.isNotEmpty() } ?: JSONObject.NULL)
                    put("title", title)
                    put("artist", artist.ifBlank { "Unknown Artist" })
                    put("album", title)
                    put("releaseDate", item.optString("releaseDate", ""))
                    put("genre", genreName ?: JSONObject.NULL)
                    put("artworkUrl", art ?: JSONObject.NULL)
                    put("durationMs", 0L)
                })
            }
            if (out.length() > 0) out else null
        } catch (_: Throwable) {
            null
        }
    }

    private fun parseItunesLegacyRssAlbums(body: String): JSONArray? {
        return try {
            val entries = JSONObject(body).optJSONObject("feed")?.optJSONArray("entry") ?: return null
            if (entries.length() == 0) return null
            val out = JSONArray()
            for (i in 0 until entries.length()) {
                val item = entries.optJSONObject(i) ?: continue
                val title = item.optJSONObject("im:name")?.optString("label", "")?.trim().orEmpty()
                val artist = item.optJSONObject("im:artist")?.optString("label", "")?.trim().orEmpty()
                val id = item.optJSONObject("id")?.optJSONObject("attributes")?.optString("im:id", "")?.trim().orEmpty()
                if (id.isEmpty() || title.isEmpty()) continue
                val images = item.optJSONArray("im:image")
                val biggestImg = if (images != null && images.length() > 0) {
                    images.optJSONObject(images.length() - 1)?.optString("label", "")
                } else null
                val genre = item.optJSONObject("category")?.optJSONObject("attributes")?.optString("label", "")
                    ?.takeIf { it.isNotBlank() }
                val releaseDate = item.optJSONObject("im:releaseDate")?.optString("label", "").orEmpty()
                val trackCount = item.optJSONObject("im:itemCount")?.optString("label", "")?.toIntOrNull()
                out.put(JSONObject().apply {
                    put("id", id)
                    put("collectionId", id)
                    put("title", title)
                    put("artist", artist.ifBlank { "Unknown Artist" })
                    put("releaseDate", releaseDate)
                    put("genre", genre ?: JSONObject.NULL)
                    put("artworkUrl", upgradeArtwork600(biggestImg) ?: JSONObject.NULL)
                    put("trackCount", trackCount ?: JSONObject.NULL)
                })
            }
            if (out.length() > 0) out else null
        } catch (_: Throwable) {
            null
        }
    }

    private fun parseItunesLegacyRssSongs(body: String): JSONArray? {
        return try {
            val entries = JSONObject(body).optJSONObject("feed")?.optJSONArray("entry") ?: return null
            if (entries.length() == 0) return null
            val out = JSONArray()
            for (i in 0 until entries.length()) {
                val item = entries.optJSONObject(i) ?: continue
                val title = item.optJSONObject("im:name")?.optString("label", "")?.trim().orEmpty()
                val artist = item.optJSONObject("im:artist")?.optString("label", "")?.trim().orEmpty()
                val id = item.optJSONObject("id")?.optJSONObject("attributes")?.optString("im:id", "")?.trim().orEmpty()
                if (id.isEmpty() || title.isEmpty()) continue
                val images = item.optJSONArray("im:image")
                val biggestImg = if (images != null && images.length() > 0) {
                    images.optJSONObject(images.length() - 1)?.optString("label", "")
                } else null
                val colObj = item.optJSONObject("im:collection")
                val albumTitle = colObj?.optJSONObject("im:name")?.optString("label", "")?.trim().orEmpty()
                val colHref = colObj?.optJSONObject("link")?.optJSONObject("attributes")?.optString("href", "").orEmpty()
                val collectionId = extractAlbumIdFromAppleUrl(colHref)
                val genre = item.optJSONObject("category")?.optJSONObject("attributes")?.optString("label", "")
                    ?.takeIf { it.isNotBlank() }
                val releaseDate = item.optJSONObject("im:releaseDate")?.optString("label", "").orEmpty()
                out.put(JSONObject().apply {
                    put("id", "itunes:$id")
                    put("collectionId", collectionId.takeIf { it.isNotEmpty() } ?: JSONObject.NULL)
                    put("title", title)
                    put("artist", artist.ifBlank { "Unknown Artist" })
                    put("album", albumTitle.ifBlank { title })
                    put("releaseDate", releaseDate)
                    put("genre", genre ?: JSONObject.NULL)
                    put("artworkUrl", upgradeArtwork600(biggestImg) ?: JSONObject.NULL)
                    put("durationMs", 0L)
                })
            }
            if (out.length() > 0) out else null
        } catch (_: Throwable) {
            null
        }
    }

    /**
     * Fetches official popular chart albums & songs via OkHttp (avoiding WebView CORS restrictions):
     * Tries Apple Music RSS v2 first, falling back seamlessly to `itunes.apple.com/{cc}/rss/...`.
     */
    suspend fun fetchAppleChartFeed(regionCode: String): String = withContext(Dispatchers.IO) {
        val cc = when (regionCode.lowercase().trim()) {
            "lk", "in", "us", "gb" -> regionCode.lowercase().trim()
            else -> "us"
        }

        var sourceUsed = "apple-rss-v2"
        var albums: JSONArray? = null
        var songs: JSONArray? = null
        val errors = mutableListOf<String>()

        val v2AlbRes = executeGet("https://rss.marketingtools.apple.com/api/v2/$cc/music/most-played/25/albums.json")
        v2AlbRes.onSuccess { p ->
            if (p.statusCode == 200) albums = parseAppleRssV2Albums(p.body)
            else errors.add("v2 albums HTTP ${p.statusCode}")
        }.onFailure { errors.add("v2 albums: ${it.localizedMessage}") }

        val v2SngRes = executeGet("https://rss.marketingtools.apple.com/api/v2/$cc/music/most-played/25/songs.json")
        v2SngRes.onSuccess { p ->
            if (p.statusCode == 200) songs = parseAppleRssV2Songs(p.body)
            else errors.add("v2 songs HTTP ${p.statusCode}")
        }.onFailure { errors.add("v2 songs: ${it.localizedMessage}") }

        if (albums == null) {
            sourceUsed = "itunes-rss"
            val legAlb = executeGet("https://itunes.apple.com/$cc/rss/topalbums/limit=25/json")
            legAlb.onSuccess { p ->
                if (p.statusCode == 200) albums = parseItunesLegacyRssAlbums(p.body)
                else errors.add("rss albums HTTP ${p.statusCode}")
            }.onFailure { errors.add("rss albums: ${it.localizedMessage}") }
        }

        if (songs == null) {
            sourceUsed = if (albums != null && sourceUsed == "apple-rss-v2") "mixed" else "itunes-rss"
            val legSng = executeGet("https://itunes.apple.com/$cc/rss/topsongs/limit=25/json")
            legSng.onSuccess { p ->
                if (p.statusCode == 200) songs = parseItunesLegacyRssSongs(p.body)
                else errors.add("rss songs HTTP ${p.statusCode}")
            }.onFailure { errors.add("rss songs: ${it.localizedMessage}") }
        }

        val ok = (albums != null && albums!!.length() > 0) || (songs != null && songs!!.length() > 0)
        JSONObject().apply {
            put("ok", ok)
            put("source", sourceUsed)
            put("region", cc)
            put("albums", albums ?: JSONArray())
            put("songs", songs ?: JSONArray())
            put("error", if (ok) JSONObject.NULL else errors.joinToString(" | ").ifBlank { "Unable to fetch charts." })
        }.toString()
    }

    /**
     * Fetches official album metadata and full tracklist from `itunes.apple.com/lookup?id=...&entity=song`.
     */
    suspend fun lookupItunesAlbum(collectionId: String): String = withContext(Dispatchers.IO) {
        val cleanId = collectionId.replace(Regex("[^0-9]"), "")
        if (cleanId.isEmpty()) {
            return@withContext JSONObject().apply {
                put("ok", false)
                put("error", "Invalid album collection ID.")
                put("tracks", JSONArray())
            }.toString()
        }

        val res = executeGet("https://itunes.apple.com/lookup?id=$cleanId&entity=song")
        val payload = res.getOrElse { err ->
            return@withContext JSONObject().apply {
                put("ok", false)
                put("error", err.localizedMessage ?: "Failed to load album details.")
                put("tracks", JSONArray())
            }.toString()
        }
        if (payload.statusCode != 200) {
            return@withContext JSONObject().apply {
                put("ok", false)
                put("error", "iTunes Lookup returned HTTP ${payload.statusCode}")
                put("tracks", JSONArray())
            }.toString()
        }

        try {
            val results = JSONObject(payload.body).optJSONArray("results") ?: JSONArray()
            var collectionObj: JSONObject? = null
            val tracks = JSONArray()
            for (i in 0 until results.length()) {
                val item = results.optJSONObject(i) ?: continue
                when (item.optString("wrapperType", "")) {
                    "collection" -> {
                        val art = upgradeArtwork600(item.optString("artworkUrl100", ""))
                        collectionObj = JSONObject().apply {
                            put("id", item.optLong("collectionId", 0L).toString())
                            put("collectionId", item.optLong("collectionId", 0L).toString())
                            put("title", item.optString("collectionName", "Album"))
                            put("artist", item.optString("artistName", "Unknown Artist"))
                            put("releaseDate", item.optString("releaseDate", ""))
                            put("genre", item.optString("primaryGenreName", "").takeIf { it.isNotBlank() } ?: JSONObject.NULL)
                            put("artworkUrl", art ?: JSONObject.NULL)
                            put("trackCount", item.optInt("trackCount", 0))
                        }
                    }
                    "track" -> {
                        val tid = item.optLong("trackId", 0L)
                        if (tid <= 0L) continue
                        val art = upgradeArtwork600(item.optString("artworkUrl100", ""))
                        val rel = item.optString("releaseDate", "")
                        tracks.put(JSONObject().apply {
                            put("id", "itunes:$tid")
                            put("title", item.optString("trackName", "Untitled"))
                            put("artist", item.optString("artistName", "Unknown Artist"))
                            put("album", item.optString("collectionName", "Album"))
                            put("durationMs", item.optLong("trackTimeMillis", 0L).coerceAtLeast(0L))
                            put("artworkUrl", art ?: JSONObject.NULL)
                            put("releaseYear", rel.take(4).toIntOrNull() ?: JSONObject.NULL)
                            put("genre", item.optString("primaryGenreName", "").takeIf { it.isNotBlank() } ?: JSONObject.NULL)
                            put("previewUrl", item.optString("previewUrl", "").takeIf { it.isNotBlank() } ?: JSONObject.NULL)
                            put("trackNumber", item.optInt("trackNumber", tracks.length() + 1))
                        })
                    }
                }
            }
            JSONObject().apply {
                put("ok", true)
                put("collection", collectionObj ?: JSONObject.NULL)
                put("tracks", tracks)
            }.toString()
        } catch (err: Throwable) {
            JSONObject().apply {
                put("ok", false)
                put("error", err.localizedMessage ?: "Invalid album JSON.")
                put("tracks", JSONArray())
            }.toString()
        }
    }

    override suspend fun searchTracks(query: String): List<AudioTrack> {
        return searchTracksDetailed(query).tracks
    }

    suspend fun searchTracksDetailed(query: String, startServerIndex: Int = 0): RemoteSearchOutcome =
        withContext(Dispatchers.IO) {
            val servers = RemoteServerPrefs.getAllConfiguredServers(context)
            if (servers.isEmpty()) {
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

            val errors = mutableListOf<String>()
            var lastCode = "network_error"

            for (i in startServerIndex.coerceIn(0, servers.size - 1) until servers.size) {
                val baseUrl = servers[i]
                val outcome = searchOnSingleServer(baseUrl, cleanQuery)
                if (outcome.ok) {
                    return@withContext outcome.copy(usedServerUrl = baseUrl)
                }
                lastCode = outcome.errorCode ?: lastCode
                errors.add("$baseUrl → ${outcome.errorMessage ?: "error"}")
            }

            RemoteSearchOutcome(
                ok = false,
                errorCode = lastCode,
                errorMessage = errors.joinToString("; ")
            )
        }

    private fun searchOnSingleServer(baseUrl: String, cleanQuery: String): RemoteSearchOutcome {
        val encoded = URLEncoder.encode(cleanQuery, "UTF-8")
        val pipedUrl = "$baseUrl/search?q=$encoded&filter=music_songs"

        val pipedResult = executeGet(pipedUrl)
        val pipedPayload = pipedResult.getOrElse { err ->
            val code = if (err is SocketTimeoutException) "timeout" else "network_error"
            val msg = if (err is SocketTimeoutException) "Timed out after 12s" else (err.localizedMessage ?: "Failed to connect")
            return RemoteSearchOutcome(ok = false, errorCode = code, errorMessage = msg)
        }

        if (pipedPayload.statusCode == 200) {
            val parsed = parsePipedSearchJson(pipedPayload.body)
            if (parsed != null) {
                return RemoteSearchOutcome(ok = true, tracks = parsed, usedServerUrl = baseUrl)
            }
            return searchInvidiousFallback(baseUrl, encoded, "Invalid Piped search JSON")
        }

        if (pipedPayload.statusCode == 404) {
            return searchInvidiousFallback(baseUrl, encoded, "HTTP 404 on /search")
        }

        return RemoteSearchOutcome(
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
            RemoteSearchOutcome(ok = true, tracks = parsed, usedServerUrl = baseUrl)
        } else {
            RemoteSearchOutcome(
                ok = false,
                errorCode = "parse_error",
                errorMessage = "Invalid JSON from /api/v1/search"
            )
        }
    }

    suspend fun matchAndResolveOfficialTrack(
        officialTrackId: String,
        title: String,
        artist: String,
        durationMs: Long,
        startServerIndex: Int = 0
    ): Result<AudioStream> {
        return matchAndResolveOfficialTrackDetailed(
            officialTrackId = officialTrackId,
            title = title,
            artist = artist,
            durationMs = durationMs,
            startServerIndex = startServerIndex
        ).map { it.stream }
    }

    suspend fun matchAndResolveOfficialTrackDetailed(
        officialTrackId: String,
        title: String,
        artist: String,
        durationMs: Long,
        startServerIndex: Int = 0,
        excludeIds: Set<String> = emptySet()
    ): Result<ResolvedOfficialTrack> = withContext(Dispatchers.IO) {
        // 1) Check offline local Room cache first for instant playback
        OfflineDownloadManager.getLocalAudioUri(context, officialTrackId)?.let { localUri ->
            return@withContext Result.success(
                ResolvedOfficialTrack(
                    matchedTrackId = officialTrackId,
                    matchedTitle = title,
                    matchedChannel = "Offline Cache",
                    serverUrl = "local://offline",
                    serverIndex = -1,
                    stream = AudioStream(url = localUri, mimeType = null, bitrateKbps = null, sampleRateHz = null)
                )
            )
        }

        val mode = RemoteServerPrefs.getPlaybackMode(context)
        val codecPref = RemoteServerPrefs.getCodecPreference(context)
        val servers = RemoteServerPrefs.getAllConfiguredServers(context)
        var onDeviceError: String? = null

        // 1.5) Try OpenSubsonic / Navidrome exact lossless match when enabled & preferred
        val subsonicMatch = OpenSubsonicClient.findExactTrackMatch(
            context = context,
            title = title,
            artist = artist,
            durationMs = durationMs
        )
        if (subsonicMatch != null) {
            return@withContext Result.success(subsonicMatch)
        }

        // 1.75) Dual-Source Waterfall: Manual Override -> Optional 320 kbps Studio Master
        val waterfallMatch = AudioSourceWaterfall.resolveWithWaterfall(
            context = context,
            canonicalId = officialTrackId,
            title = title,
            artist = artist,
            durationMs = durationMs,
            excludeIds = excludeIds,
            codecPref = codecPref
        )
        if (waterfallMatch != null) {
            return@withContext Result.success(waterfallMatch)
        }

        // 2) Try On-Device NewPipeExtractor (48 kHz Opus fallback) when in On-Device (Recommended) mode
        if (mode == RemoteServerPrefs.MODE_ON_DEVICE) {
            val localRes = OnDeviceYouTubeExtractor.searchAndResolveOfficialTrack(
                title = title,
                artist = artist,
                durationMs = durationMs,
                excludeIds = excludeIds,
                codecPref = codecPref
            )
            if (localRes.isSuccess) {
                val resolved = localRes.getOrThrow()
                val tagged = resolved.copy(
                    stream = resolved.stream.copy(sourceTag = resolved.stream.sourceTag ?: "OnDevice-Opus")
                )
                PlaybackLogBuffer.log(
                    source = tagged.stream.sourceTag ?: "OnDevice-Opus",
                    videoId = tagged.matchedTrackId,
                    mime = tagged.stream.mimeType,
                    bitrateKbps = tagged.stream.bitrateKbps,
                    sampleRateHz = tagged.stream.sampleRateHz,
                    message = "Resolved on-device NewPipe fallback '${tagged.matchedTitle}'"
                )
                return@withContext Result.success(tagged)
            }
            onDeviceError = localRes.exceptionOrNull()?.let { err ->
                val msg = err.localizedMessage?.trim().orEmpty()
                if (msg.isNotEmpty()) msg else err.javaClass.simpleName
            } ?: "Extraction failed"
            android.util.Log.e(TAG, "On-device NewPipe failed for '$title' by '$artist': $onDeviceError")

            if (servers.isEmpty()) {
                return@withContext Result.failure(IOException("On-device: $onDeviceError"))
            }
        } else if (servers.isEmpty()) {
            return@withContext Result.failure(ServerUrlNotConfiguredException())
        }

        val cleanTitle = sanitizeCatalogTitle(title)
        val primaryArtist = extractPrimaryArtist(artist)
        val pass1Query = "$cleanTitle $primaryArtist official audio".trim()
        val pass2Query = "$cleanTitle $primaryArtist".trim()
        val triedIds = excludeIds.toMutableSet()
        var candidatesTried = 0
        val errors = mutableListOf<String>()

        val safeStart = startServerIndex.coerceIn(0, servers.size - 1)
        for (idx in safeStart until servers.size) {
            val baseUrl = servers[idx]
            val passes = listOf(pass1Query to false, pass2Query to true)
            for ((q, broadFallback) in passes) {
                if (candidatesTried >= 5) break
                val searchRes = searchOnSingleServer(baseUrl, q)
                if (!searchRes.ok) {
                    val errText = searchRes.errorMessage ?: "search failed"
                    android.util.Log.e(TAG, "Search failed on $baseUrl query='$q': $errText")
                    errors.add(errText)
                    continue
                }

                val ranked = searchRes.tracks
                    .filter { it.id.isNotBlank() && !triedIds.contains(it.id) }
                    .map { candidate ->
                        candidate to scoreOfficialAudioCandidate(
                            candidateTitle = candidate.title,
                            candidateChannel = candidate.artist,
                            candidateDurationMs = candidate.durationMs,
                            officialTitle = title,
                            officialArtist = artist,
                            officialDurationMs = durationMs,
                            broadFallback = broadFallback
                        )
                    }
                    .filter { it.second != Int.MIN_VALUE }
                    .sortedByDescending { it.second }
                    .map { it.first }

                if (ranked.isEmpty()) {
                    errors.add("No relevant match for '$cleanTitle' ($q)")
                    continue
                }

                val perPassLimit = (5 - candidatesTried).coerceAtLeast(1)
                for (candidate in ranked.take(perPassLimit)) {
                    if (!triedIds.add(candidate.id)) continue
                    candidatesTried += 1
                    val resolved = resolveStreamsOnSingleServerWithRetry(baseUrl, candidate.id)
                    if (resolved.isSuccess) {
                        val streams = resolved.getOrThrow()
                        return@withContext Result.success(
                            ResolvedOfficialTrack(
                                matchedTrackId = candidate.id,
                                matchedTitle = candidate.title,
                                matchedChannel = candidate.artist,
                                serverUrl = baseUrl,
                                serverIndex = idx,
                                stream = streams.first(),
                                fallbackStreams = streams.drop(1)
                            )
                        )
                    } else {
                        val errMsg = resolved.exceptionOrNull()?.localizedMessage ?: "stream unavailable"
                        android.util.Log.e(TAG, "Candidate ${candidate.id} failed on $baseUrl: $errMsg")
                        errors.add("${candidate.id}: $errMsg")
                    }
                    if (candidatesTried >= 5) break
                }
            }
        }

        val remoteDiag = errors.distinct().take(2).joinToString("; ")
            .ifBlank { "No playable remote stream returned for '$cleanTitle'" }
        val finalMsg = if (onDeviceError != null) {
            "On-device: $onDeviceError | Remote: $remoteDiag"
        } else {
            "Remote: $remoteDiag"
        }
        Result.failure(IOException(finalMsg))
    }

    override suspend fun resolveStreamUrl(trackId: String): Result<AudioStream> {
        return resolveStreamUrl(trackId, startServerIndex = 0)
    }

    suspend fun refreshExpiredTrackStream(track: AndroidQueueTrack): Result<ResolvedOfficialTrack> =
        withContext(Dispatchers.IO) {
            SonoraMediaCache.evictTrack(context, track.id)

            // 1) Offline download short-circuit
            OfflineDownloadManager.getLocalAudioUri(context, track.id)?.let { localUri ->
                return@withContext Result.success(
                    ResolvedOfficialTrack(
                        matchedTrackId = track.matchedRemoteId ?: track.id,
                        matchedTitle = track.title,
                        matchedChannel = "Offline Cache",
                        serverUrl = "local://offline",
                        serverIndex = -1,
                        stream = AudioStream(url = localUri, mimeType = track.codec, bitrateKbps = track.bitrateKbps, sampleRateHz = track.sampleRateHz)
                    )
                )
            }

            val mode = RemoteServerPrefs.getPlaybackMode(context)
            val codecPref = RemoteServerPrefs.getCodecPreference(context)
            val servers = RemoteServerPrefs.getAllConfiguredServers(context)
            val vidId = track.matchedRemoteId?.takeIf { it.isNotBlank() && !it.startsWith("itunes:") && !it.startsWith("sp:") }

            // 2) Fast path: re-extract fresh 48 kHz Opus (or preferred codec) directly by videoId
            if (mode == RemoteServerPrefs.MODE_ON_DEVICE && vidId != null) {
                val fastRes = OnDeviceYouTubeExtractor.resolveByVideoId(vidId, codecPref)
                if (fastRes.isSuccess) {
                    val streams = fastRes.getOrThrow()
                    if (streams.isNotEmpty()) {
                        return@withContext Result.success(
                            ResolvedOfficialTrack(
                                matchedTrackId = vidId,
                                matchedTitle = track.title,
                                matchedChannel = track.artistName,
                                serverUrl = "device://newpipe",
                                serverIndex = -1,
                                stream = streams.first(),
                                fallbackStreams = streams.drop(1).take(5)
                            )
                        )
                    }
                }
            }

            // 3) Full resolution path (on-device first, optional remote fallback ONLY if serverUrl is configured)
            val fullRes = matchAndResolveOfficialTrackDetailed(
                officialTrackId = track.id,
                title = track.title,
                artist = track.artistName,
                durationMs = track.durationMs
            )
            if (fullRes.isSuccess) return@withContext fullRes

            if (servers.isEmpty()) {
                return@withContext fullRes
            }
            if (vidId != null) {
                val remoteRes = resolveStreamUrl(vidId, startServerIndex = 0)
                if (remoteRes.isSuccess) {
                    val stream = remoteRes.getOrThrow()
                    return@withContext Result.success(
                        ResolvedOfficialTrack(
                            matchedTrackId = vidId,
                            matchedTitle = track.title,
                            matchedChannel = track.artistName,
                            serverUrl = servers.firstOrNull().orEmpty(),
                            serverIndex = 0,
                            stream = stream
                        )
                    )
                }
            }
            fullRes
        }

    suspend fun resolveStreamUrl(trackId: String, startServerIndex: Int = 0): Result<AudioStream> =
        withContext(Dispatchers.IO) {
            OfflineDownloadManager.getLocalAudioUri(context, trackId)?.let { localUri ->
                return@withContext Result.success(
                    AudioStream(url = localUri, mimeType = null, bitrateKbps = null, sampleRateHz = null)
                )
            }

            val cleanId = trackId.removePrefix("remote:").trim()
            if (cleanId.isEmpty()) {
                return@withContext Result.failure(IllegalArgumentException("Empty trackId"))
            }

            val mode = RemoteServerPrefs.getPlaybackMode(context)
            val codecPref = RemoteServerPrefs.getCodecPreference(context)
            val servers = RemoteServerPrefs.getAllConfiguredServers(context)
            var onDeviceError: String? = null

            if (mode == RemoteServerPrefs.MODE_ON_DEVICE) {
                val localRes = OnDeviceYouTubeExtractor.resolveByVideoId(cleanId, codecPref)
                if (localRes.isSuccess) {
                    val first = localRes.getOrNull()?.firstOrNull()
                    if (first != null) return@withContext Result.success(first)
                }
                onDeviceError = localRes.exceptionOrNull()?.localizedMessage?.trim().takeUnless { it.isNullOrEmpty() }
                    ?: "On-device extraction failed"
                if (servers.isEmpty()) {
                    return@withContext Result.failure(IOException("On-device: $onDeviceError"))
                }
            } else if (servers.isEmpty()) {
                return@withContext Result.failure(ServerUrlNotConfiguredException())
            }

            val errors = mutableListOf<String>()
            val safeStart = startServerIndex.coerceIn(0, servers.size - 1)
            for (idx in safeStart until servers.size) {
                val baseUrl = servers[idx]
                val res = resolveStreamsOnSingleServerWithRetry(baseUrl, cleanId)
                if (res.isSuccess) {
                    return@withContext Result.success(res.getOrThrow().first())
                }
                val errMsg = res.exceptionOrNull()?.localizedMessage ?: "failed"
                android.util.Log.e(TAG, "resolveStreamUrl $cleanId failed on $baseUrl: $errMsg")
                errors.add("$baseUrl → $errMsg")
            }

            val prefix = if (onDeviceError != null) "On-device: $onDeviceError | Remote: " else ""
            Result.failure(IOException(prefix + errors.joinToString(" | ")))
        }

    private fun resolveStreamsOnSingleServerWithRetry(baseUrl: String, cleanId: String): Result<List<AudioStream>> {
        var lastError: Throwable? = null
        for (attempt in 0..1) {
            val res = resolveStreamsOnSingleServer(baseUrl, cleanId)
            if (res.isSuccess) return res
            lastError = res.exceptionOrNull()
            val msg = lastError?.message.orEmpty()
            val retryable = lastError is SocketTimeoutException ||
                msg.contains("403") || msg.contains("404") || msg.contains("416") ||
                msg.contains("50") || msg.contains("Timed out")
            if (!retryable || attempt == 1) break
        }
        return Result.failure(lastError ?: IOException("Stream resolution failed on $baseUrl"))
    }

    private fun resolveStreamsOnSingleServer(baseUrl: String, cleanId: String): Result<List<AudioStream>> {
        val encodedId = URLEncoder.encode(cleanId, "UTF-8")
        val pipedUrl = "$baseUrl/streams/$encodedId"

        val pipedResult = executeGet(pipedUrl)
        pipedResult.onSuccess { payload ->
            if (payload.statusCode == 200) {
                val streams = parsePipedStreamsJson(payload.body, baseUrl)
                if (streams.isNotEmpty()) {
                    return Result.success(streams)
                }
            }
        }

        // Fallback to Invidious /api/v1/videos/{trackId}
        val invidiousUrl = "$baseUrl/api/v1/videos/$encodedId"
        val invResult = executeGet(invidiousUrl)
        val invPayload = invResult.getOrElse { err ->
            val pipedErr = pipedResult.exceptionOrNull()?.let {
                if (it is SocketTimeoutException) "Timed out (12s)" else it.localizedMessage
            } ?: pipedResult.getOrNull()?.let { "HTTP ${it.statusCode}" } ?: "unknown error"
            val invErr = if (err is SocketTimeoutException) "Timed out (12s)" else (err.localizedMessage ?: err.javaClass.simpleName)
            return Result.failure(IOException("Piped ($pipedErr) & Invidious ($invErr) failed."))
        }

        if (invPayload.statusCode != 200) {
            val pipedStatus = pipedResult.getOrNull()?.statusCode?.let { "Piped HTTP $it" }
                ?: (pipedResult.exceptionOrNull()?.localizedMessage ?: "Piped failed")
            return Result.failure(
                IOException("$pipedStatus; Invidious HTTP ${invPayload.statusCode}")
            )
        }

        val invStreams = parseInvidiousStreamsJson(invPayload.body, baseUrl)
        return if (invStreams.isNotEmpty()) {
            Result.success(invStreams)
        } else {
            Result.failure(IOException("HTTP 200 but 0 audio streams parsed for '$cleanId'"))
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

    private fun resolveRelativeStreamUrl(rawUrl: String, baseUrl: String): String? {
        val trimmed = rawUrl.trim()
        if (trimmed.isEmpty() || trimmed == "null") return null
        val lower = trimmed.lowercase()
        if (lower.contains("mhtml") || lower.contains("storyboard")) return null
        val resolved = if (trimmed.startsWith("/")) {
            "${baseUrl.trimEnd('/')}$trimmed"
        } else {
            trimmed
        }
        return if (resolved.startsWith("http://", ignoreCase = true) || resolved.startsWith("https://", ignoreCase = true)) {
            resolved
        } else {
            null
        }
    }

    private fun prioritizeCompatibleStreams(candidates: List<AudioStream>): List<AudioStream> {
        val codecPref = RemoteServerPrefs.getCodecPreference(context)
        fun rankStream(s: AudioStream): Int {
            val mime = s.mimeType?.lowercase().orEmpty()
            val kbps = s.bitrateKbps ?: 0
            val isMp4 = mime.contains("mp4") || mime.contains("m4a") || mime.contains("aac") || mime.contains("mp4a")
            val isWebm = mime.contains("webm") || mime.contains("opus")
            return if (codecPref == RemoteServerPrefs.CODEC_AAC) {
                when {
                    isMp4 && kbps in 128..320 -> 500 + kbps
                    isMp4 -> 400 + kbps
                    isWebm && kbps >= 120 -> 300 + kbps
                    isWebm -> 200 + kbps
                    else -> 100 + kbps
                }
            } else {
                // Default: Opus 48 kHz first
                when {
                    isWebm && kbps >= 200 -> 600 + kbps
                    isWebm && kbps >= 120 -> 500 + kbps
                    isWebm -> 400 + kbps
                    isMp4 && kbps >= 200 -> 350 + kbps
                    isMp4 && kbps >= 128 -> 300 + kbps
                    isMp4 -> 200 + kbps
                    else -> 100 + kbps
                }
            }
        }
        return candidates
            .distinctBy { it.url }
            .sortedByDescending { rankStream(it) }
            .map { s ->
                val mime = s.mimeType?.lowercase().orEmpty()
                val defaultSr = if (mime.contains("opus") || mime.contains("webm")) 48_000
                    else if (mime.contains("mp4") || mime.contains("m4a") || mime.contains("aac")) 44_100
                    else s.sampleRateHz
                s.copy(sampleRateHz = s.sampleRateHz ?: defaultSr, sourceTag = s.sourceTag ?: "Railway-Proxy")
            }
            .take(5)
    }

    private fun parsePipedStreamsJson(body: String, baseUrl: String): List<AudioStream> {
        return try {
            val root = JSONObject(body)
            val audioStreams = root.optJSONArray("audioStreams") ?: return emptyList()
            val collected = mutableListOf<AudioStream>()

            for (i in 0 until audioStreams.length()) {
                val streamObj = audioStreams.optJSONObject(i) ?: continue
                val mimeType = streamObj.optString("mimeType", "").takeIf { it.isNotBlank() && it != "null" }
                if (mimeType?.contains("mhtml", ignoreCase = true) == true) continue
                val url = resolveRelativeStreamUrl(streamObj.optString("url", ""), baseUrl) ?: continue

                val bitrateBps = streamObj.optLong("bitrate", 0L).coerceAtLeast(0L)
                val codec = streamObj.optString("codec", "").takeIf { it.isNotBlank() && it != "null" }
                val bitrateKbps = if (bitrateBps > 0L) (bitrateBps / 1000L).toInt() else null
                val effectiveMime = mimeType ?: codec?.let { "audio/$it" }

                collected.add(
                    AudioStream(
                        url = url,
                        mimeType = effectiveMime,
                        bitrateKbps = bitrateKbps,
                        sampleRateHz = null
                    )
                )
            }
            prioritizeCompatibleStreams(collected)
        } catch (_: Throwable) {
            emptyList()
        }
    }

    private fun parseInvidiousStreamsJson(body: String, baseUrl: String): List<AudioStream> {
        return try {
            val root = JSONObject(body)
            val adaptiveFormats = root.optJSONArray("adaptiveFormats") ?: return emptyList()
            val collected = mutableListOf<AudioStream>()

            for (i in 0 until adaptiveFormats.length()) {
                val fmt = adaptiveFormats.optJSONObject(i) ?: continue
                val typeRaw = fmt.optString("type", "").trim()
                if (!typeRaw.startsWith("audio/", ignoreCase = true)) continue
                if (typeRaw.contains("mhtml", ignoreCase = true)) continue

                val url = resolveRelativeStreamUrl(fmt.optString("url", ""), baseUrl) ?: continue

                val bitrateBps = fmt.optString("bitrate", "").toLongOrNull()
                    ?: fmt.optLong("bitrate", 0L).coerceAtLeast(0L)
                val mimeOnly = typeRaw.substringBefore(';').trim()
                val bitrateKbps = if (bitrateBps > 0L) (bitrateBps / 1000L).toInt() else null
                collected.add(
                    AudioStream(
                        url = url,
                        mimeType = mimeOnly,
                        bitrateKbps = bitrateKbps,
                        sampleRateHz = null
                    )
                )
            }
            prioritizeCompatibleStreams(collected)
        } catch (_: Throwable) {
            emptyList()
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
