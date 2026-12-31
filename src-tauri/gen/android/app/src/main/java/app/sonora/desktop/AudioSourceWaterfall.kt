package app.sonora.desktop

import android.content.Context
import android.util.Base64
import app.sonora.desktop.db.SonoraDatabase
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import okhttp3.Request
import org.json.JSONObject
import org.schabi.newpipe.extractor.ServiceList
import org.schabi.newpipe.extractor.stream.StreamInfoItem
import java.net.URLEncoder
import javax.crypto.Cipher
import javax.crypto.spec.SecretKeySpec
import kotlin.math.abs

data class AudioVersionOption(
    val id: String,
    val videoId: String?,
    val streamUrl: String?,
    val sourceType: String, // "youtube" | "studio_aac320"
    val title: String,
    val channel: String,
    val thumbnailUrl: String?,
    val durationMs: Long,
    val isOfficial: Boolean,
    val isStudioMaster: Boolean
)

/**
 * Dual-source audio resolution waterfall:
 * 1) Per-track manual override stored in Room `track_source_overrides`.
 * 2) Optional 320 kbps AAC Studio Master lookup (strict title >= 0.85, artist & ±8s duration match, 3.5s cap).
 * 3) Seamless fallback to on-device NewPipeExtractor 48 kHz Opus (`itag 251`/`774`).
 */
object AudioSourceWaterfall {
    private const val JIOSAAVN_KEY = "38346591"
    private const val LOOKUP_TIMEOUT_MS = 3_500L
    private const val MIN_TITLE_SIMILARITY = 0.85
    private const val MAX_DURATION_DIFF_MS = 8_000L

    private val BANNED_VARIANT_TOKENS = listOf(
        "karaoke", "slowed", "reverb", "8d", "nightcore", "cover", "instrumental", "remix", "dj mix"
    )

    private val httpClient by lazy {
        SonoraHttpClient.withTimeouts(connectSec = 3, readSec = 3, writeSec = 3)
    }

    internal fun normalizeText(raw: String): String {
        return raw.lowercase()
            .replace(Regex("\\s*[\\[(][^\\])]*(?:feat\\.?|ft\\.?|official|audio|video|lyrics?|hd|4k|remaster(?:ed)?|explicit|clean)[^\\])]*[\\])]"), " ")
            .replace(Regex("\\s+-\\s*(?:topic|vevo|official|audio|single|remaster(?:ed)?)$"), " ")
            .replace(Regex("[^\\p{L}\\p{N}\\s]+"), " ")
            .replace(Regex("\\s+"), " ")
            .trim()
    }

    internal fun titleSimilarity(a: String, b: String): Double {
        val na = normalizeText(a)
        val nb = normalizeText(b)
        if (na.isEmpty() || nb.isEmpty()) return 0.0
        if (na == nb) return 1.0
        val maxLen = maxOf(na.length, nb.length)
        val dist = levenshtein(na, nb)
        return (1.0 - dist.toDouble() / maxLen.toDouble()).coerceIn(0.0, 1.0)
    }

    private fun levenshtein(a: String, b: String): Int {
        val prev = IntArray(b.length + 1) { it }
        val curr = IntArray(b.length + 1)
        for (i in 1..a.length) {
            curr[0] = i
            for (j in 1..b.length) {
                val cost = if (a[i - 1] == b[j - 1]) 0 else 1
                curr[j] = minOf(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost)
            }
            curr.copyInto(prev)
        }
        return prev[b.length]
    }

    internal fun primaryArtistMatches(targetArtist: String, candidateArtists: String): Boolean {
        val primary = normalizeText(
            targetArtist.split(",", "&", "feat.", "ft.", " x ", " X ").firstOrNull().orEmpty()
        )
        if (primary.isEmpty()) return true
        val cand = normalizeText(candidateArtists)
        if (cand.contains(primary)) return true
        val tokens = primary.split(" ").filter { it.length >= 3 }
        return tokens.isNotEmpty() && tokens.all { cand.contains(it) }
    }

    private fun hasBannedVariantMismatch(targetTitle: String, candidateTitle: String): Boolean {
        val tLow = targetTitle.lowercase()
        val cLow = candidateTitle.lowercase()
        return BANNED_VARIANT_TOKENS.any { tok -> cLow.contains(tok) && !tLow.contains(tok) }
    }

    private fun decryptJioSaavnUrl(encryptedBase64: String, upgrade320: Boolean): String? {
        return try {
            val cipher = Cipher.getInstance("DES/ECB/PKCS5Padding")
            val keySpec = SecretKeySpec(JIOSAAVN_KEY.toByteArray(Charsets.UTF_8), "DES")
            cipher.init(Cipher.DECRYPT_MODE, keySpec)
            val decoded = Base64.decode(encryptedBase64.trim(), Base64.DEFAULT)
            var url = String(cipher.doFinal(decoded), Charsets.UTF_8).trim()
            if (url.startsWith("http://")) {
                url = "https://" + url.removePrefix("http://")
            }
            if (upgrade320) {
                url = url
                    .replace("_96.mp4", "_320.mp4")
                    .replace("_160.mp4", "_320.mp4")
            }
            url.takeIf { it.startsWith("https://") }
        } catch (_: Throwable) {
            null
        }
    }

    private fun isStreamReachable(url: String): Boolean {
        return try {
            val req = Request.Builder()
                .url(url)
                .header("Range", "bytes=0-1")
                .header("User-Agent", OnDeviceYouTubeExtractor.DESKTOP_USER_AGENT)
                .build()
            httpClient.newCall(req).execute().use { resp ->
                resp.code == 200 || resp.code == 206
            }
        } catch (_: Throwable) {
            false
        }
    }

    suspend fun lookupStudioMaster320k(
        title: String,
        artist: String,
        durationMs: Long
    ): AudioVersionOption? = withContext(Dispatchers.IO) {
        withTimeoutOrNull(LOOKUP_TIMEOUT_MS) {
            val primaryArtist = artist.split(",", "&", "feat.", "ft.").firstOrNull()?.trim().orEmpty()
            val query = "${title.trim()} $primaryArtist".trim()
            if (query.isEmpty()) return@withTimeoutOrNull null

            val candidate = fetchFromJioSaavnOfficial(query, title, artist, durationMs)
                ?: fetchFromSaavnDevFallback(query, title, artist, durationMs)
                ?: return@withTimeoutOrNull null

            val url = candidate.streamUrl ?: return@withTimeoutOrNull null
            if (!isStreamReachable(url)) return@withTimeoutOrNull null
            candidate
        }
    }

    private fun fetchFromJioSaavnOfficial(
        query: String,
        targetTitle: String,
        targetArtist: String,
        targetDurationMs: Long
    ): AudioVersionOption? {
        return try {
            val enc = URLEncoder.encode(query, "UTF-8")
            val url = "https://www.jiosaavn.com/api.php?__call=search.getResults&_format=json&_marker=0&api_version=4&ctx=web6dot0&q=$enc&n=8"
            val req = Request.Builder()
                .url(url)
                .header("User-Agent", OnDeviceYouTubeExtractor.DESKTOP_USER_AGENT)
                .header("Accept", "application/json")
                .build()
            httpClient.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@use null
                val body = resp.body?.string().orEmpty()
                val arr = JSONObject(body).optJSONArray("results") ?: return@use null
                for (i in 0 until arr.length()) {
                    val o = arr.optJSONObject(i) ?: continue
                    val candTitle = o.optString("title")
                        .replace("&quot;", "\"")
                        .replace("&#039;", "'")
                        .replace("&amp;", "&")
                    val info = o.optJSONObject("more_info") ?: continue
                    val candArtists = info.optJSONObject("artistMap")
                        ?.optJSONArray("primary_artists")
                        ?.let { a ->
                            (0 until a.length()).joinToString(", ") { idx ->
                                a.optJSONObject(idx)?.optString("name").orEmpty()
                            }
                        }.orEmpty()
                        .ifBlank { o.optString("subtitle") }
                    val durSec = info.optString("duration").toLongOrNull() ?: o.optString("duration").toLongOrNull() ?: 0L
                    val candDurMs = durSec * 1000L

                    if (!isStrictMatch(targetTitle, targetArtist, targetDurationMs, candTitle, candArtists, candDurMs)) continue
                    val encUrl = info.optString("encrypted_media_url").takeIf { it.isNotBlank() } ?: continue
                    val has320 = info.optString("320kbps").equals("true", ignoreCase = true)
                    if (!has320) continue
                    val streamUrl = decryptJioSaavnUrl(encUrl, upgrade320 = true) ?: continue
                    val img = o.optString("image").replace("150x150", "500x500").takeIf { it.startsWith("http") }
                    val songId = o.optString("id").ifBlank { "jio_$i" }
                    return@use AudioVersionOption(
                        id = "studio:$songId",
                        videoId = null,
                        streamUrl = streamUrl,
                        sourceType = "studio_aac320",
                        title = candTitle,
                        channel = candArtists.ifBlank { "Studio Master" },
                        thumbnailUrl = img,
                        durationMs = candDurMs,
                        isOfficial = true,
                        isStudioMaster = true
                    )
                }
                null
            }
        } catch (_: Throwable) {
            null
        }
    }

    private fun fetchFromSaavnDevFallback(
        query: String,
        targetTitle: String,
        targetArtist: String,
        targetDurationMs: Long
    ): AudioVersionOption? {
        return try {
            val enc = URLEncoder.encode(query, "UTF-8")
            val url = "https://saavn.dev/api/search/songs?query=$enc&limit=8"
            val req = Request.Builder()
                .url(url)
                .header("Accept", "application/json")
                .header("User-Agent", "SONORA/0.9.0 (Android)")
                .build()
            httpClient.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@use null
                val dataArr = JSONObject(resp.body?.string().orEmpty())
                    .optJSONObject("data")
                    ?.optJSONArray("results") ?: return@use null
                for (i in 0 until dataArr.length()) {
                    val o = dataArr.optJSONObject(i) ?: continue
                    val candTitle = o.optString("name")
                    val artistsObj = o.optJSONObject("artists")?.optJSONArray("primary")
                    val candArtists = if (artistsObj != null) {
                        (0 until artistsObj.length()).joinToString(", ") { idx ->
                            artistsObj.optJSONObject(idx)?.optString("name").orEmpty()
                        }
                    } else o.optString("primaryArtists")
                    val candDurMs = o.optLong("duration", 0L) * 1000L
                    if (!isStrictMatch(targetTitle, targetArtist, targetDurationMs, candTitle, candArtists, candDurMs)) continue

                    val downloads = o.optJSONArray("downloadUrl") ?: continue
                    var url320: String? = null
                    for (j in 0 until downloads.length()) {
                        val d = downloads.optJSONObject(j) ?: continue
                        if (d.optString("quality").contains("320")) {
                            url320 = d.optString("url").takeIf { it.startsWith("http") }
                        }
                    }
                    if (url320 == null) continue
                    val images = o.optJSONArray("image")
                    val thumb = images?.optJSONObject(images.length() - 1)?.optString("url")?.takeIf { it.startsWith("http") }
                    return@use AudioVersionOption(
                        id = "studio:${o.optString("id", "dev_$i")}",
                        videoId = null,
                        streamUrl = url320,
                        sourceType = "studio_aac320",
                        title = candTitle,
                        channel = candArtists.ifBlank { "Studio Master" },
                        thumbnailUrl = thumb,
                        durationMs = candDurMs,
                        isOfficial = true,
                        isStudioMaster = true
                    )
                }
                null
            }
        } catch (_: Throwable) {
            null
        }
    }

    internal fun isStrictMatch(
        targetTitle: String,
        targetArtist: String,
        targetDurationMs: Long,
        candTitle: String,
        candArtists: String,
        candDurationMs: Long
    ): Boolean {
        if (hasBannedVariantMismatch(targetTitle, candTitle)) return false
        if (titleSimilarity(targetTitle, candTitle) < MIN_TITLE_SIMILARITY) return false
        if (!primaryArtistMatches(targetArtist, candArtists)) return false
        if (targetDurationMs > 0L && candDurationMs > 0L) {
            if (abs(candDurationMs - targetDurationMs) > MAX_DURATION_DIFF_MS) return false
        }
        return true
    }

    /**
     * Step 1 (Manual Override) + Step 2 (Optional 320 kbps Studio Master).
     * Returns null so caller falls through cleanly to Step 3 (NewPipeExtractor 48 kHz Opus).
     */
    suspend fun resolveWithWaterfall(
        context: Context,
        canonicalId: String,
        title: String,
        artist: String,
        durationMs: Long,
        excludeIds: Set<String>,
        codecPref: String
    ): ResolvedOfficialTrack? = withContext(Dispatchers.IO) {
        // Step 1: Room manual override
        val override = runCatching {
            SonoraDatabase.getInstance(context).trackSourceOverrideDao().getByCanonicalId(canonicalId)
        }.getOrNull()
        if (override != null && override.overrideVideoId !in excludeIds) {
            when (override.sourceType) {
                "youtube" -> {
                    val vid = override.overrideVideoId?.takeIf { it.isNotBlank() }
                    if (vid != null) {
                        val res = OnDeviceYouTubeExtractor.resolveByVideoId(vid, codecPref)
                        res.getOrNull()?.takeIf { it.isNotEmpty() }?.let { streams ->
                            val primary = streams.first().copy(sourceTag = "ManualOverride")
                            PlaybackLogBuffer.log(
                                source = "ManualOverride",
                                videoId = vid,
                                mime = primary.mimeType,
                                bitrateKbps = primary.bitrateKbps,
                                sampleRateHz = primary.sampleRateHz,
                                message = "Resolved manual YouTube override for $canonicalId"
                            )
                            return@withContext ResolvedOfficialTrack(
                                matchedTrackId = vid,
                                matchedTitle = override.title.ifBlank { title },
                                matchedChannel = override.channel.ifBlank { artist },
                                serverUrl = "local://override",
                                serverIndex = -2,
                                stream = primary,
                                fallbackStreams = streams.drop(1)
                            )
                        }
                    }
                }
                "studio_aac320" -> {
                    val url = override.streamUrl?.takeIf { it.startsWith("http") }
                    if (url != null && withTimeoutOrNull(2_500L) { isStreamReachable(url) } == true) {
                        val stream = AudioStream(
                            url = url,
                            mimeType = "audio/mp4",
                            bitrateKbps = 320,
                            sampleRateHz = 44_100,
                            sourceTag = "Studio-AAC320"
                        )
                        PlaybackLogBuffer.log(
                            source = "Studio-AAC320",
                            videoId = override.canonicalId,
                            mime = "audio/mp4",
                            bitrateKbps = 320,
                            sampleRateHz = 44_100,
                            message = "Resolved manual Studio 320k override"
                        )
                        return@withContext ResolvedOfficialTrack(
                            matchedTrackId = override.canonicalId,
                            matchedTitle = override.title.ifBlank { title },
                            matchedChannel = override.channel.ifBlank { "Studio Master" },
                            serverUrl = "studio://aac320",
                            serverIndex = -3,
                            stream = stream
                        )
                    }
                }
            }
        }

        // Step 2: Optional 320 kbps AAC Studio Master waterfall
        if (RemoteServerPrefs.getPreferStudioMasters(context) && excludeIds.isEmpty()) {
            val studio = lookupStudioMaster320k(title, artist, durationMs)
            if (studio?.streamUrl != null) {
                val stream = AudioStream(
                    url = studio.streamUrl,
                    mimeType = "audio/mp4",
                    bitrateKbps = 320,
                    sampleRateHz = 44_100,
                    sourceTag = "Studio-AAC320"
                )
                PlaybackLogBuffer.log(
                    source = "Studio-AAC320",
                    videoId = studio.id,
                    mime = "audio/mp4",
                    bitrateKbps = 320,
                    sampleRateHz = 44_100,
                    message = "Matched 320 kbps studio master '${studio.title}' (${studio.channel})"
                )
                return@withContext ResolvedOfficialTrack(
                    matchedTrackId = studio.id,
                    matchedTitle = studio.title,
                    matchedChannel = studio.channel,
                    serverUrl = "studio://aac320",
                    serverIndex = -3,
                    stream = stream
                )
            }
        }

        null
    }

    /** Fetch Studio 320k candidate (if available) + top 6 YouTube candidates for Switch Audio Version sheet. */
    suspend fun fetchVersionCandidates(
        context: Context,
        title: String,
        artist: String,
        durationMs: Long
    ): List<AudioVersionOption> = coroutineScope {
        val primaryArtist = normalizeText(artist.split(",", "&", "feat.", "ft.").firstOrNull().orEmpty())
        val studioJob = async(Dispatchers.IO) {
            runCatching { lookupStudioMaster320k(title, artist, durationMs) }.getOrNull()
        }
        val ytJob = async(Dispatchers.IO) {
            runCatching {
                OnDeviceYouTubeExtractor.ensureInitialized()
                val query = "${title.trim()} ${artist.trim()}".trim()
                val items = OnDeviceYouTubeExtractor.newPipeSemaphore.withPermit {
                    val search = ServiceList.YouTube.getSearchExtractor(query)
                    search.fetchPage()
                    search.initialPage.items.filterIsInstance<StreamInfoItem>()
                }
                items.take(6).mapNotNull { item ->
                    val vid = Regex("(?:[?&]v=|youtu\\.be/)([A-Za-z0-9_-]{11})")
                        .find(item.url.orEmpty())?.groupValues?.getOrNull(1) ?: return@mapNotNull null
                    val channel = item.uploaderName.orEmpty().ifBlank { "YouTube" }
                    val isOfficial = channel.endsWith("- Topic", ignoreCase = true) ||
                        channel.contains("VEVO", ignoreCase = true) ||
                        (primaryArtist.isNotEmpty() && normalizeText(channel).contains(primaryArtist))
                    val thumb = item.thumbnails.maxByOrNull { it.width }?.url
                    AudioVersionOption(
                        id = "yt:$vid",
                        videoId = vid,
                        streamUrl = null,
                        sourceType = "youtube",
                        title = item.name.orEmpty().ifBlank { title },
                        channel = channel,
                        thumbnailUrl = thumb,
                        durationMs = (item.duration.coerceAtLeast(0L)) * 1000L,
                        isOfficial = isOfficial,
                        isStudioMaster = false
                    )
                }
            }.getOrDefault(emptyList())
        }
        buildList {
            studioJob.await()?.let(::add)
            addAll(ytJob.await())
        }
    }
}
