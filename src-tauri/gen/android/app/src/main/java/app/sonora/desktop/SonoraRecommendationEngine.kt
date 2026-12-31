package app.sonora.desktop

import android.content.Context
import android.util.Log
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import org.schabi.newpipe.extractor.ServiceList
import org.schabi.newpipe.extractor.stream.StreamInfo
import org.schabi.newpipe.extractor.stream.StreamInfoItem
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap

/**
 * On-device music recommendation & trending engine powered by NewPipeExtractor's
 * YouTube `relatedItems` graph and Deezer public global charts.
 * Zero paid API keys and zero Railway dependency.
 */
object SonoraRecommendationEngine {
    private const val TAG = "SonoraRecommend"
    private const val STREAM_INFO_TTL_MS = 30 * 60 * 1000L // 30 min
    private const val MAX_CACHE_ENTRIES = 24
    private const val MIN_MUSIC_DURATION_SEC = 90L
    private const val MAX_MUSIC_DURATION_SEC = 480L

    private val JUNK_KEYWORDS = listOf(
        "karaoke",
        "8d audio",
        " 8d ",
        "slowed",
        "reverb",
        "nightcore",
        "sped up",
        "instrumental",
        "reaction",
        "interview",
        "tutorial",
        "ringtone",
        "nonstop",
        "non-stop",
        "mashup",
        "megamix",
        "full album",
        "jukebox",
        "podcast",
        "episode"
    )

    private val VIDEO_ID_REGEX = Regex("(?:[?&]v=|youtu\\.be/|/shorts/|/live/)([A-Za-z0-9_-]{11})")
    private val RAW_ID_REGEX = Regex("^[A-Za-z0-9_-]{11}$")

    private data class CachedStreamInfo(val info: StreamInfo, val cachedAtMs: Long)

    private val streamInfoCache = ConcurrentHashMap<String, CachedStreamInfo>()

    fun cacheStreamInfo(videoId: String, info: StreamInfo) {
        val cleanId = videoId.trim()
        if (cleanId.isEmpty()) return
        if (streamInfoCache.size >= MAX_CACHE_ENTRIES) {
            val oldest = streamInfoCache.entries.minByOrNull { it.value.cachedAtMs }?.key
            if (oldest != null) streamInfoCache.remove(oldest)
        }
        streamInfoCache[cleanId] = CachedStreamInfo(info, System.currentTimeMillis())
    }

    fun getCachedStreamInfo(videoId: String): StreamInfo? {
        val cleanId = videoId.trim()
        if (cleanId.isEmpty()) return null
        val entry = streamInfoCache[cleanId] ?: return null
        if (System.currentTimeMillis() - entry.cachedAtMs > STREAM_INFO_TTL_MS) {
            streamInfoCache.remove(cleanId)
            return null
        }
        return entry.info
    }

    private fun extractVideoId(raw: String): String? {
        val trimmed = raw.trim()
        if (RAW_ID_REGEX.matches(trimmed)) return trimmed
        return VIDEO_ID_REGEX.find(trimmed)?.groupValues?.getOrNull(1)
    }

    private fun normalizeTitle(raw: String): String {
        return raw
            .lowercase(Locale.ROOT)
            .replace(Regex("\\([^)]*(?:official|video|audio|lyric|hd|4k|mv|remaster|explicit|clean)[^)]*\\)"), " ")
            .replace(Regex("\\[[^\\]]*(?:official|video|audio|lyric|hd|4k|mv|remaster|explicit|clean)[^\\]]*\\]"), " ")
            .replace(Regex("[^a-z0-9\\u0D80-\\u0DFF\\u0900-\\u097F\\s]"), " ")
            .replace(Regex("\\s+"), " ")
            .trim()
    }

    private fun primaryArtistKey(raw: String): String {
        val cleaned = raw
            .replace(Regex("\\s*-\\s*Topic$", RegexOption.IGNORE_CASE), "")
            .replace(Regex("\\s*VEVO$", RegexOption.IGNORE_CASE), "")
            .replace(Regex("\\s*Official$", RegexOption.IGNORE_CASE), "")
            .split(Regex("\\s*(?:,|&|\\bfeat\\.?\\b|\\bft\\.?\\b|\\bx\\b)\\s*", RegexOption.IGNORE_CASE))
            .firstOrNull()
            ?.trim()
            .orEmpty()
        return cleaned.lowercase(Locale.ROOT).replace(Regex("[^a-z0-9\\u0D80-\\u0DFF\\u0900-\\u097F\\s]"), " ").trim()
    }

    private fun cleanDisplayArtist(raw: String): String {
        return raw
            .replace(Regex("\\s*-\\s*Topic$", RegexOption.IGNORE_CASE), "")
            .replace(Regex("\\s*VEVO$", RegexOption.IGNORE_CASE), "")
            .trim()
            .ifBlank { "Unknown Artist" }
    }

    private fun isOfficialUploader(uploader: String): Boolean {
        val u = uploader.lowercase(Locale.ROOT)
        return u.endsWith("- topic") || u.contains("vevo") || u.contains("official")
    }

    private fun isJunkTitle(title: String): Boolean {
        val padded = " ${title.lowercase(Locale.ROOT)} "
        return JUNK_KEYWORDS.any { padded.contains(it) }
    }

    private fun bestThumbnailUrl(item: StreamInfoItem): String? {
        return item.thumbnails
            ?.maxByOrNull { (it.width * it.height).coerceAtLeast(it.width) }
            ?.url
            ?.takeIf { it.isNotBlank() }
    }

    private suspend fun resolveSeedVideoId(videoIdOrTrackJson: String): String? {
        val trimmed = videoIdOrTrackJson.trim()
        if (trimmed.isEmpty()) return null

        extractVideoId(trimmed)?.let { return it }

        var title = ""
        var artist = ""
        var embeddedId = ""
        if (trimmed.startsWith("{")) {
            try {
                val obj = JSONObject(trimmed)
                embeddedId = obj.optString("videoId").ifBlank {
                    obj.optString("matchedRemoteId")
                }.ifBlank {
                    obj.optString("id")
                }
                extractVideoId(embeddedId)?.let { return it }
                title = obj.optString("title")
                artist = obj.optString("artist").ifBlank { obj.optString("artistName") }
            } catch (_: Throwable) {
                return null
            }
        } else {
            title = trimmed
        }

        val cleanTitle = RemoteAudioSourceRepository.sanitizeCatalogTitle(title)
        val primaryArtist = RemoteAudioSourceRepository.extractPrimaryArtist(artist)
        val query = "$cleanTitle $primaryArtist".trim()
        if (query.isEmpty()) return null

        return try {
            OnDeviceYouTubeExtractor.ensureInitialized()
            val extractor = ServiceList.YouTube.getSearchExtractor(query)
            extractor.fetchPage()
            extractor.initialPage.items
                .filterIsInstance<StreamInfoItem>()
                .firstOrNull { item ->
                    item.duration in MIN_MUSIC_DURATION_SEC..MAX_MUSIC_DURATION_SEC &&
                        !isJunkTitle(item.name.orEmpty()) &&
                        extractVideoId(item.url.orEmpty()) != null
                }
                ?.let { extractVideoId(it.url.orEmpty()) }
        } catch (err: Throwable) {
            Log.w(TAG, "Seed search failed for '$query': ${err.message}")
            null
        }
    }

    private suspend fun filterAndUpgradeItems(
        context: Context,
        rawItems: List<StreamInfoItem>,
        excludeVideoIds: Set<String>,
        limit: Int
    ): JSONArray = coroutineScope {
        data class Candidate(
            val videoId: String,
            val title: String,
            val artist: String,
            val durationMs: Long,
            val thumbUrl: String?,
            val officialScore: Int,
            val dedupeKey: String
        )

        val candidatesByKey = LinkedHashMap<String, Candidate>()
        val seenIds = excludeVideoIds.toMutableSet()

        for (item in rawItems) {
            val url = item.url.orEmpty()
            val videoId = extractVideoId(url) ?: continue
            if (seenIds.contains(videoId)) continue
            val durSec = item.duration
            if (durSec < MIN_MUSIC_DURATION_SEC || durSec > MAX_MUSIC_DURATION_SEC) continue
            val rawTitle = item.name?.trim().orEmpty()
            if (rawTitle.isEmpty() || isJunkTitle(rawTitle)) continue

            val rawUploader = item.uploaderName?.trim().orEmpty()
            val isLyricDup = rawTitle.lowercase(Locale.ROOT).contains("lyric")
            val officialScore = when {
                rawUploader.lowercase(Locale.ROOT).endsWith("- topic") -> 4
                rawUploader.lowercase(Locale.ROOT).contains("vevo") -> 3
                isOfficialUploader(rawUploader) -> 2
                isLyricDup -> 0
                else -> 1
            }
            val normTitle = normalizeTitle(rawTitle)
            if (normTitle.isEmpty()) continue
            val artistKey = primaryArtistKey(rawUploader)
            val dedupeKey = "$normTitle::$artistKey"

            val existing = candidatesByKey[dedupeKey]
            if (existing == null || officialScore > existing.officialScore) {
                seenIds.add(videoId)
                candidatesByKey[dedupeKey] = Candidate(
                    videoId = videoId,
                    title = rawTitle.replace(Regex("\\s*\\((?:Official\\s*(?:Music\\s*)?Video|Official\\s*Audio|Lyric\\s*Video|Lyrics)\\)", RegexOption.IGNORE_CASE), "").trim().ifBlank { rawTitle },
                    artist = cleanDisplayArtist(rawUploader),
                    durationMs = durSec * 1000L,
                    thumbUrl = bestThumbnailUrl(item),
                    officialScore = officialScore,
                    dedupeKey = dedupeKey
                )
            }
        }

        val picked = candidatesByKey.values
            .sortedByDescending { it.officialScore }
            .take(limit.coerceIn(1, 30))

        // Upgrade artwork in parallel via ArtworkUrlResolver (iTunes crisp square art preferred)
        val upgraded = picked.map { cand ->
            async(Dispatchers.IO) {
                val upgradedArt = try {
                    ArtworkUrlResolver.upgradeYouTubeArtworkViaItunes(
                        context = context,
                        canonicalId = "yt:${cand.videoId}",
                        title = cand.title,
                        artist = cand.artist
                    ) ?: ArtworkUrlResolver.resolve(cand.thumbUrl, ArtworkSlot.CARD)
                } catch (_: Throwable) {
                    ArtworkUrlResolver.resolve(cand.thumbUrl, ArtworkSlot.CARD)
                }
                JSONObject().apply {
                    put("id", "yt:${cand.videoId}")
                    put("videoId", cand.videoId)
                    put("title", cand.title)
                    put("artist", cand.artist)
                    put("album", "YouTube Music")
                    put("durationMs", cand.durationMs)
                    put("artworkUrl", upgradedArt ?: JSONObject.NULL)
                    put("releaseDate", "")
                    put("genre", JSONObject.NULL)
                    put("source", "newpipe-related")
                }
            }
        }.awaitAll()

        JSONArray().apply {
            upgraded.forEach { put(it) }
        }
    }

    suspend fun getRelatedTracks(
        context: Context,
        videoIdOrTrackJson: String,
        limit: Int = 12
    ): String = withContext(Dispatchers.IO) {
        try {
            OnDeviceYouTubeExtractor.ensureInitialized()
            val seedVideoId = resolveSeedVideoId(videoIdOrTrackJson)
                ?: return@withContext JSONObject().apply {
                    put("ok", false)
                    put("tracks", JSONArray())
                    put("error", "Could not resolve seed video ID")
                }.toString()

            val info = getCachedStreamInfo(seedVideoId) ?: run {
                val fetched = OnDeviceYouTubeExtractor.newPipeSemaphore.withPermit {
                    StreamInfo.getInfo(
                        ServiceList.YouTube,
                        "https://www.youtube.com/watch?v=$seedVideoId"
                    )
                }
                cacheStreamInfo(seedVideoId, fetched)
                fetched
            }

            val relatedRaw = (info.relatedItems ?: emptyList()).filterIsInstance<StreamInfoItem>()
            val tracks = filterAndUpgradeItems(
                context = context,
                rawItems = relatedRaw,
                excludeVideoIds = setOf(seedVideoId),
                limit = limit
            )

            JSONObject().apply {
                put("ok", tracks.length() > 0)
                put("seedVideoId", seedVideoId)
                put("seedTitle", info.name.orEmpty())
                put("source", "newpipe-related")
                put("tracks", tracks)
            }.toString()
        } catch (err: Throwable) {
            Log.e(TAG, "getRelatedTracks failed: ${err.message}", err)
            JSONObject().apply {
                put("ok", false)
                put("tracks", JSONArray())
                put("error", err.localizedMessage ?: err.javaClass.simpleName)
            }.toString()
        }
    }

    suspend fun searchTrendingMusic(
        context: Context,
        queries: List<String>,
        limit: Int = 20
    ): String = withContext(Dispatchers.IO) {
        try {
            OnDeviceYouTubeExtractor.ensureInitialized()
            val collectedRaw = mutableListOf<StreamInfoItem>()
            coroutineScope {
                val jobs = queries.filter { it.isNotBlank() }.take(4).map { q ->
                    async(Dispatchers.IO) {
                        try {
                            OnDeviceYouTubeExtractor.newPipeSemaphore.withPermit {
                                val extractor = ServiceList.YouTube.getSearchExtractor(q)
                                extractor.fetchPage()
                                extractor.initialPage.items.filterIsInstance<StreamInfoItem>()
                            }
                        } catch (err: Throwable) {
                            Log.w(TAG, "Trending query failed '$q': ${err.message}")
                            emptyList()
                        }
                    }
                }
                jobs.awaitAll().forEach { collectedRaw.addAll(it) }
            }

            val tracks = filterAndUpgradeItems(
                context = context,
                rawItems = collectedRaw,
                excludeVideoIds = emptySet(),
                limit = limit
            )

            JSONObject().apply {
                put("ok", tracks.length() > 0)
                put("source", "newpipe-trending")
                put("tracks", tracks)
            }.toString()
        } catch (err: Throwable) {
            Log.e(TAG, "searchTrendingMusic failed: ${err.message}", err)
            JSONObject().apply {
                put("ok", false)
                put("tracks", JSONArray())
                put("error", err.localizedMessage ?: err.javaClass.simpleName)
            }.toString()
        }
    }

    suspend fun fetchGlobalDeezerCharts(): String = withContext(Dispatchers.IO) {
        val client = SonoraHttpClient.withTimeouts(connectSec = 8, readSec = 10, writeSec = 6)
        try {
            val tracksJson = client.newCall(
                Request.Builder()
                    .url("https://api.deezer.com/chart/0/tracks?limit=35")
                    .header("Accept", "application/json")
                    .build()
            ).execute().use { resp ->
                if (!resp.isSuccessful) "" else resp.body?.string().orEmpty()
            }

            val albumsJson = client.newCall(
                Request.Builder()
                    .url("https://api.deezer.com/chart/0/albums?limit=25")
                    .header("Accept", "application/json")
                    .build()
            ).execute().use { resp ->
                if (!resp.isSuccessful) "" else resp.body?.string().orEmpty()
            }

            val songsArr = JSONArray()
            if (tracksJson.isNotBlank()) {
                val data = JSONObject(tracksJson).optJSONArray("data") ?: JSONArray()
                for (i in 0 until data.length()) {
                    val item = data.optJSONObject(i) ?: continue
                    val id = item.optLong("id", 0L)
                    val title = item.optString("title").trim()
                    if (id <= 0L || title.isEmpty()) continue
                    val artistObj = item.optJSONObject("artist")
                    val albumObj = item.optJSONObject("album")
                    val cover = albumObj?.optString("cover_xl")?.takeIf { it.isNotBlank() }
                        ?: albumObj?.optString("cover_big")?.takeIf { it.isNotBlank() }
                        ?: albumObj?.optString("cover_medium")?.takeIf { it.isNotBlank() }
                    songsArr.put(
                        JSONObject().apply {
                            put("id", "deezer:$id")
                            put("collectionId", albumObj?.optLong("id")?.takeIf { it > 0L }?.let { "dzalb:$it" } ?: JSONObject.NULL)
                            put("title", title)
                            put("artist", artistObj?.optString("name").orEmpty().ifBlank { "Unknown Artist" })
                            put("album", albumObj?.optString("title").orEmpty().ifBlank { title })
                            put("releaseDate", "")
                            put("genre", JSONObject.NULL)
                            put("artworkUrl", cover ?: JSONObject.NULL)
                            put("durationMs", item.optLong("duration", 0L) * 1000L)
                        }
                    )
                }
            }

            val albumsArr = JSONArray()
            if (albumsJson.isNotBlank()) {
                val data = JSONObject(albumsJson).optJSONArray("data") ?: JSONArray()
                for (i in 0 until data.length()) {
                    val item = data.optJSONObject(i) ?: continue
                    val id = item.optLong("id", 0L)
                    val title = item.optString("title").trim()
                    if (id <= 0L || title.isEmpty()) continue
                    val artistObj = item.optJSONObject("artist")
                    val cover = item.optString("cover_xl").takeIf { it.isNotBlank() }
                        ?: item.optString("cover_big").takeIf { it.isNotBlank() }
                        ?: item.optString("cover_medium").takeIf { it.isNotBlank() }
                    albumsArr.put(
                        JSONObject().apply {
                            put("id", "dzalb:$id")
                            put("collectionId", "dzalb:$id")
                            put("title", title)
                            put("artist", artistObj?.optString("name").orEmpty().ifBlank { "Unknown Artist" })
                            put("releaseDate", "")
                            put("genre", JSONObject.NULL)
                            put("artworkUrl", cover ?: JSONObject.NULL)
                            put("trackCount", JSONObject.NULL)
                        }
                    )
                }
            }

            JSONObject().apply {
                put("ok", songsArr.length() > 0 || albumsArr.length() > 0)
                put("source", "deezer-global-chart")
                put("region", "us")
                put("songs", songsArr)
                put("albums", albumsArr)
            }.toString()
        } catch (err: Throwable) {
            Log.e(TAG, "fetchGlobalDeezerCharts failed: ${err.message}", err)
            JSONObject().apply {
                put("ok", false)
                put("source", "error")
                put("songs", JSONArray())
                put("albums", JSONArray())
                put("error", err.localizedMessage ?: err.javaClass.simpleName)
            }.toString()
        }
    }
}
