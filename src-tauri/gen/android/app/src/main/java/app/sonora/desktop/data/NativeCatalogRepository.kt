package app.sonora.desktop.data

import android.content.Context
import android.util.Log
import app.sonora.desktop.AndroidQueueTrack
import app.sonora.desktop.ArtworkSlot
import app.sonora.desktop.ArtworkUrlResolver
import app.sonora.desktop.RemoteAudioSourceRepository
import app.sonora.desktop.SonoraHttpClient
import app.sonora.desktop.SonoraRecommendationEngine
import app.sonora.desktop.db.SonoraDatabase
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap

data class NativeTrackItem(
    val canonicalId: String,
    val title: String,
    val artist: String,
    val album: String = "Single",
    val artworkUrl: String? = null,
    val durationMs: Long = 0L,
    val collectionId: String? = null,
    val sourceType: String = "catalog",
    val streamRef: String? = null,
    val trackNumber: Int = 0,
    val matchedVideoId: String? = null
) {
    fun toAndroidQueueTrack(offlinePath: String? = null): AndroidQueueTrack {
        val uri = when {
            !offlinePath.isNullOrBlank() -> offlinePath
            !streamRef.isNullOrBlank() && (
                streamRef.startsWith("http") ||
                    streamRef.startsWith("content://") ||
                    streamRef.startsWith("file://")
                ) -> streamRef
            else -> "sonora://pending/$canonicalId"
        }
        return AndroidQueueTrack(
            id = canonicalId,
            title = title.ifBlank { "Untitled" },
            artistName = artist.ifBlank { "Unknown Artist" },
            albumTitle = album.ifBlank { "Single" },
            sourceUri = uri,
            artworkPath = artworkUrl,
            durationMs = durationMs.coerceAtLeast(0L),
            providerId = sourceType,
            trackNumber = trackNumber
        )
    }

    fun toJsonString(): String = JSONObject().apply {
        put("canonicalId", canonicalId)
        put("title", title)
        put("artist", artist)
        put("album", album)
        put("artworkUrl", artworkUrl ?: JSONObject.NULL)
        put("durationMs", durationMs)
        put("collectionId", collectionId ?: JSONObject.NULL)
        put("sourceType", sourceType)
        put("streamRef", streamRef ?: JSONObject.NULL)
    }.toString()

    companion object {
        fun fromJsonString(raw: String): NativeTrackItem? = runCatching {
            val o = JSONObject(raw)
            val id = o.optString("canonicalId").ifBlank { o.optString("id") }.trim()
            if (id.isEmpty()) return null
            NativeTrackItem(
                canonicalId = id,
                title = o.optString("title").ifBlank { "Untitled" },
                artist = o.optString("artist").ifBlank { o.optString("artistName", "Unknown Artist") },
                album = o.optString("album").ifBlank { o.optString("albumTitle", "Single") },
                artworkUrl = o.optString("artworkUrl").ifBlank { o.optString("artworkPath") }
                    .takeIf { it.isNotBlank() && it != "null" },
                durationMs = o.optLong("durationMs", 0L),
                collectionId = o.optString("collectionId").takeIf { it.isNotBlank() && it != "null" },
                sourceType = o.optString("sourceType", "catalog"),
                streamRef = o.optString("streamRef").ifBlank { o.optString("sourceUri") }
                    .takeIf { it.isNotBlank() && it != "null" }
            )
        }.getOrNull()
    }
}

data class NativeAlbumItem(
    val id: String,
    val collectionId: String,
    val title: String,
    val artist: String,
    val releaseDate: String = "",
    val genre: String? = null,
    val artworkUrl: String? = null,
    val trackCount: Int = 0
)

data class ChartFeedResult(
    val region: String,
    val source: String,
    val albums: List<NativeAlbumItem>,
    val songs: List<NativeTrackItem>,
    val fetchedAtMs: Long = System.currentTimeMillis(),
    val error: String? = null
)

data class AlbumDetailResult(
    val ok: Boolean,
    val album: NativeAlbumItem?,
    val tracks: List<NativeTrackItem>,
    val error: String? = null
)

data class MadeForYouResult(
    val subtitle: String,
    val tracks: List<NativeTrackItem>,
    val seedArtists: List<String>
)

data class BrowseCategory(
    val id: String,
    val title: String,
    val subtitle: String,
    val tintHex: Long,
    val seeds: List<String>
)

/**
 * Native Kotlin catalog repository powering Home charts, Made From Your Plays,
 * Search, Dynamic Multi-Seed Mixes, and Album Detail directly against Sonora's
 * existing backend engines (zero WebView / zero JS bridge).
 */
object NativeCatalogRepository {
    private const val TAG = "NativeCatalog"
    private const val CHART_TTL_MS = 3 * 60 * 60 * 1000L // 3 hours

    val BROWSE_CATEGORIES: List<BrowseCategory> = listOf(
        BrowseCategory(
            id = "chill",
            title = "Chill",
            subtitle = "Warm acoustic & mellow cuts",
            tintHex = 0xFF1A2530,
            seeds = listOf(
                "chill indie pop hits",
                "mellow acoustic songs",
                "lo-fi bedroom pop vocals",
                "soft R&B afternoon vibes",
                "Clairo Cigarettes After Sex Men I Trust",
                "chill sunset acoustic"
            )
        ),
        BrowseCategory(
            id = "late_night",
            title = "Late Night",
            subtitle = "Slow R&B & midnight drives",
            tintHex = 0xFF1E1B28,
            seeds = listOf(
                "late night R&B slow jams",
                "The Weeknd Frank Ocean PARTYNEXTDOOR",
                "midnight indie soul",
                "dark moody R&B songs",
                "ambient night drive music",
                "Brent Faiyaz Bryson Tiller hits"
            )
        ),
        BrowseCategory(
            id = "workout",
            title = "Workout",
            subtitle = "High-energy gym & cardio",
            tintHex = 0xFF2B1C1E,
            seeds = listOf(
                "high energy hip hop gym",
                "upbeat electronic dance hits",
                "fast tempo workout pop",
                "trap hype workout tracks",
                "running cardio bangers",
                "gym motivation music"
            )
        ),
        BrowseCategory(
            id = "sri_lankan",
            title = "Sri Lankan Hits",
            subtitle = "Colombo trending & Sinhala favorites",
            tintHex = 0xFF242118,
            seeds = listOf(
                "new Sinhala songs 2026",
                "Sri Lanka top trending songs",
                "Sinhala acoustic hits",
                "Colombo pop rap Sinhala",
                "Yugantha Perera Dhyan Hewage Ridma Weerawardena",
                "Yohani Costa Umaria Sinhala hits",
                "Sinhala romance hits"
            )
        ),
        BrowseCategory(
            id = "hindi",
            title = "Hindi Hits",
            subtitle = "Bollywood & Indian indie pop",
            tintHex = 0xFF2A1D24,
            seeds = listOf(
                "Bollywood trending hits 2026",
                "Arijit Singh Sachet Tandon Mithoon",
                "Indian indie pop hits",
                "Punjabi pop global hits",
                "Bollywood late night acoustic",
                "latest Hindi film songs"
            )
        ),
        BrowseCategory(
            id = "focus",
            title = "Focus",
            subtitle = "Deep work & clean grooves",
            tintHex = 0xFF192622,
            seeds = listOf(
                "deep focus electronic minimal",
                "ambient study music calm",
                "soft piano modern classical",
                "Khruangbin Tycho Bonobo",
                "calm instrumental beats",
                "coding focus playlist"
            )
        ),
        BrowseCategory(
            id = "party",
            title = "Party",
            subtitle = "Club anthems & weekend energy",
            tintHex = 0xFF291D1A,
            seeds = listOf(
                "dance club anthems 2026",
                "global pop party hits",
                "Afrobeats party bangers",
                "Latin pop reggaeton hits",
                "Calvin Harris Fred again Dua Lipa",
                "weekend upbeat hits"
            )
        ),
        BrowseCategory(
            id = "hiphop",
            title = "Hip-Hop",
            subtitle = "Modern rap & timeless classics",
            tintHex = 0xFF1F1F24,
            seeds = listOf(
                "hip hop trending hits 2026",
                "Kendrick Lamar Drake J Cole",
                "Metro Boomin Travis Scott Future",
                "melodic rap hits",
                "90s hip hop classics",
                "UK rap central cee dave"
            )
        )
    )

    private val DJ_REMIX_REGEX = Regex(
        """\b(dj\s+mix|nonstop|non-stop|megamix|mashup|8d\s+audio|slowed|reverb|nightcore|sped\s*up|karaoke|bootleg|club\s+remix|extended\s+mix|jukebox)\b""",
        RegexOption.IGNORE_CASE
    )

    private val chartCache = ConcurrentHashMap<String, ChartFeedResult>()
    private val lastMixSeeds = ConcurrentHashMap<String, Set<String>>()
    private val recentlyShownIds = LinkedHashMap<String, Long>()
    private val NOVELTY_WINDOW_MS = 6 * 60 * 60 * 1000L

    private fun isFilteredOut(title: String, hideDjRemixes: Boolean): Boolean {
        if (!hideDjRemixes) return false
        return DJ_REMIX_REGEX.containsMatchIn(title)
    }

    private fun dedupeKey(title: String, artist: String): String {
        val t = title.lowercase(Locale.ROOT).replace(Regex("[^a-z0-9\\u0D80-\\u0DFF\\u0900-\\u097F]"), "")
        val a = artist.lowercase(Locale.ROOT).split(",", "&", "feat", "ft.").firstOrNull().orEmpty()
            .replace(Regex("[^a-z0-9\\u0D80-\\u0DFF\\u0900-\\u097F]"), "")
        return "$t::$a"
    }

    private fun parseTracksArray(arr: JSONArray?, sourceType: String, hideDj: Boolean): List<NativeTrackItem> {
        if (arr == null) return emptyList()
        val out = mutableListOf<NativeTrackItem>()
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            val id = o.optString("id").ifBlank { o.optString("videoId") }.trim()
            val title = o.optString("title").trim()
            if (id.isEmpty() || title.isEmpty()) continue
            if (isFilteredOut(title, hideDj)) continue
            val artist = o.optString("artist").ifBlank { o.optString("artistName", "Unknown Artist") }.trim()
            val rawArt = o.optString("artworkUrl").takeIf { it.isNotBlank() && it != "null" }
            val art = ArtworkUrlResolver.resolve(rawArt, ArtworkSlot.CARD) ?: rawArt
            out.add(
                NativeTrackItem(
                    canonicalId = id,
                    title = title,
                    artist = artist,
                    album = o.optString("album").ifBlank { "Single" },
                    artworkUrl = art,
                    durationMs = o.optLong("durationMs", 0L).coerceAtLeast(0L),
                    collectionId = o.optString("collectionId").takeIf { it.isNotBlank() && it != "null" },
                    sourceType = o.optString("source", sourceType),
                    streamRef = o.optString("videoId").takeIf { it.isNotBlank() && it != "null" }
                )
            )
        }
        return out
    }

    private fun parseAlbumsArray(arr: JSONArray?): List<NativeAlbumItem> {
        if (arr == null) return emptyList()
        val out = mutableListOf<NativeAlbumItem>()
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            val id = o.optString("collectionId").ifBlank { o.optString("id") }.trim()
            val title = o.optString("title").trim()
            if (id.isEmpty() || title.isEmpty()) continue
            val rawArt = o.optString("artworkUrl").takeIf { it.isNotBlank() && it != "null" }
            val art = ArtworkUrlResolver.resolve(rawArt, ArtworkSlot.CARD) ?: rawArt
            out.add(
                NativeAlbumItem(
                    id = id,
                    collectionId = id,
                    title = title,
                    artist = o.optString("artist").ifBlank { "Unknown Artist" }.trim(),
                    releaseDate = o.optString("releaseDate", ""),
                    genre = o.optString("genre").takeIf { it.isNotBlank() && it != "null" },
                    artworkUrl = art,
                    trackCount = o.optInt("trackCount", 0)
                )
            )
        }
        return out
    }

    private fun diversifyByArtist(items: List<NativeTrackItem>, maxPerArtist: Int = 2): List<NativeTrackItem> {
        val counts = mutableMapOf<String, Int>()
        val result = mutableListOf<NativeTrackItem>()
        for (item in items) {
            val artistKey = item.artist.lowercase(Locale.ROOT).split(",", "&", "feat", "ft.").firstOrNull()?.trim().orEmpty()
            val count = counts[artistKey] ?: 0
            if (count >= maxPerArtist) continue
            if (result.isNotEmpty() && result.last().artist.equals(item.artist, ignoreCase = true)) continue
            counts[artistKey] = count + 1
            result.add(item)
        }
        return result
    }

    private fun markShown(items: List<NativeTrackItem>) {
        val now = System.currentTimeMillis()
        synchronized(recentlyShownIds) {
            val iter = recentlyShownIds.entries.iterator()
            while (iter.hasNext()) {
                if (now - iter.next().value > NOVELTY_WINDOW_MS) iter.remove()
            }
            for (t in items) {
                recentlyShownIds[t.canonicalId] = now
            }
            while (recentlyShownIds.size > 160) {
                val firstKey = recentlyShownIds.entries.firstOrNull()?.key ?: break
                recentlyShownIds.remove(firstKey)
            }
        }
    }

    suspend fun fetchCharts(
        context: Context,
        region: String,
        hideDjRemixes: Boolean = true,
        forceRefresh: Boolean = false
    ): ChartFeedResult = withContext(Dispatchers.IO) {
        val cleanRegion = when (region.lowercase().trim()) {
            "lk", "in", "gb", "global" -> region.lowercase().trim()
            else -> "global"
        }
        val cached = chartCache[cleanRegion]
        if (!forceRefresh && cached != null && (System.currentTimeMillis() - cached.fetchedAtMs) < CHART_TTL_MS) {
            return@withContext cached
        }

        val repo = RemoteAudioSourceRepository(context.applicationContext)
        val result = when (cleanRegion) {
            "global" -> fetchGlobalCharts(repo, hideDjRemixes)
            "lk" -> fetchSriLankaCharts(context.applicationContext, repo, hideDjRemixes)
            else -> fetchAppleRegionalCharts(repo, cleanRegion, hideDjRemixes)
        }
        if (result.songs.isNotEmpty() || result.albums.isNotEmpty()) {
            chartCache[cleanRegion] = result
        }
        result
    }

    private suspend fun fetchGlobalCharts(
        repo: RemoteAudioSourceRepository,
        hideDjRemixes: Boolean
    ): ChartFeedResult = coroutineScope {
        val deezerRaw = runCatching { SonoraRecommendationEngine.fetchGlobalDeezerCharts() }.getOrNull()
        if (!deezerRaw.isNullOrBlank()) {
            val obj = runCatching { JSONObject(deezerRaw) }.getOrNull()
            if (obj != null && obj.optBoolean("ok", false)) {
                val songs = parseTracksArray(obj.optJSONArray("songs"), "deezer-chart", hideDjRemixes)
                val albums = parseAlbumsArray(obj.optJSONArray("albums"))
                if (songs.isNotEmpty() || albums.isNotEmpty()) {
                    return@coroutineScope ChartFeedResult(
                        region = "global",
                        source = "deezer-global",
                        albums = albums,
                        songs = songs
                    )
                }
            }
        }

        // Reciprocal-rank fallback across 3 diverse regions (never US-only)
        val regions = listOf("gb", "us", "in")
        val feeds = regions.map { cc ->
            async(Dispatchers.IO) { runCatching { JSONObject(repo.fetchAppleChartFeed(cc)) }.getOrNull() }
        }.awaitAll().filterNotNull()

        val songScores = linkedMapOf<String, Pair<NativeTrackItem, Double>>()
        val albumScores = linkedMapOf<String, Pair<NativeAlbumItem, Double>>()
        for (feed in feeds) {
            parseTracksArray(feed.optJSONArray("songs"), "apple-chart", hideDjRemixes).forEachIndexed { idx, s ->
                val k = dedupeKey(s.title, s.artist)
                val prev = songScores[k]
                val score = 1.0 / (idx + 5.0)
                songScores[k] = if (prev == null) s to score else prev.first to (prev.second + score)
            }
            parseAlbumsArray(feed.optJSONArray("albums")).forEachIndexed { idx, a ->
                val k = dedupeKey(a.title, a.artist)
                val prev = albumScores[k]
                val score = 1.0 / (idx + 5.0)
                albumScores[k] = if (prev == null) a to score else prev.first to (prev.second + score)
            }
        }

        ChartFeedResult(
            region = "global",
            source = "multi-region-rrf",
            albums = albumScores.values.sortedByDescending { it.second }.map { it.first }.take(25),
            songs = songScores.values.sortedByDescending { it.second }.map { it.first }.take(30)
        )
    }

    private suspend fun fetchSriLankaCharts(
        context: Context,
        repo: RemoteAudioSourceRepository,
        hideDjRemixes: Boolean
    ): ChartFeedResult = coroutineScope {
        val appleDeferred = async(Dispatchers.IO) {
            runCatching { JSONObject(repo.fetchAppleChartFeed("lk")) }.getOrNull()
        }
        val ytDeferred = async(Dispatchers.IO) {
            runCatching {
                JSONObject(
                    SonoraRecommendationEngine.searchTrendingMusic(
                        context = context,
                        queries = listOf("Sri Lanka trending music", "top Sinhala songs 2026"),
                        limit = 18
                    )
                )
            }.getOrNull()
        }
        val appleObj = appleDeferred.await()
        val ytObj = ytDeferred.await()
        val appleSongs = parseTracksArray(appleObj?.optJSONArray("songs"), "apple-lk", hideDjRemixes)
        val ytSongs = parseTracksArray(ytObj?.optJSONArray("tracks"), "yt-lk-trending", hideDjRemixes)
        val mergedSongs = LinkedHashMap<String, NativeTrackItem>()
        for (item in (ytSongs + appleSongs)) {
            mergedSongs.putIfAbsent(dedupeKey(item.title, item.artist), item)
        }
        val albums = parseAlbumsArray(appleObj?.optJSONArray("albums"))
        ChartFeedResult(
            region = "lk",
            source = "lk-blend",
            albums = albums,
            songs = diversifyByArtist(mergedSongs.values.toList(), maxPerArtist = 2).take(28)
        )
    }

    private suspend fun fetchAppleRegionalCharts(
        repo: RemoteAudioSourceRepository,
        region: String,
        hideDjRemixes: Boolean
    ): ChartFeedResult {
        return try {
            val obj = JSONObject(repo.fetchAppleChartFeed(region))
            ChartFeedResult(
                region = region,
                source = obj.optString("source", "apple-rss"),
                albums = parseAlbumsArray(obj.optJSONArray("albums")),
                songs = parseTracksArray(obj.optJSONArray("songs"), "apple-$region", hideDjRemixes),
                error = obj.optString("error").takeIf { it.isNotBlank() && it != "null" }
            )
        } catch (err: Throwable) {
            Log.w(TAG, "Regional chart fetch failed ($region): ${err.message}")
            ChartFeedResult(
                region = region,
                source = "error",
                albums = emptyList(),
                songs = emptyList(),
                error = err.localizedMessage ?: "Unable to load charts"
            )
        }
    }

    suspend fun buildMadeFromYourPlays(
        context: Context,
        hideDjRemixes: Boolean = true
    ): MadeForYouResult = withContext(Dispatchers.IO) {
        val db = SonoraDatabase.getInstance(context.applicationContext)
        val history = runCatching { db.playHistoryDao().getRecentSince(0L, 40) }.getOrDefault(emptyList())
        val liked = runCatching { db.likedSongDao().getAll() }.getOrDefault(emptyList())

        data class Seed(val id: String, val title: String, val artist: String, val album: String, val art: String?)

        val distinctSeeds = mutableListOf<Seed>()
        val seenArtists = mutableSetOf<String>()
        for (h in history) {
            val aKey = h.artist.lowercase(Locale.ROOT).trim()
            if (aKey.isEmpty() || !seenArtists.add(aKey)) continue
            distinctSeeds.add(Seed(h.canonicalId, h.title, h.artist, h.album, h.artworkUrl))
            if (distinctSeeds.size >= 3) break
        }
        if (distinctSeeds.size < 3) {
            for (l in liked) {
                val aKey = l.artist.lowercase(Locale.ROOT).trim()
                if (aKey.isEmpty() || !seenArtists.add(aKey)) continue
                distinctSeeds.add(Seed(l.canonicalId, l.title, l.artist, l.album, l.artworkUrl))
                if (distinctSeeds.size >= 3) break
            }
        }

        if (distinctSeeds.isEmpty()) {
            val fallback = fetchCharts(context, "global", hideDjRemixes = hideDjRemixes)
            return@withContext MadeForYouResult(
                subtitle = "Trending worldwide to get you started",
                tracks = fallback.songs.shuffled().take(16),
                seedArtists = emptyList()
            )
        }

        val relatedLists = coroutineScope {
            distinctSeeds.map { seed ->
                async(Dispatchers.IO) {
                    val payload = JSONObject().apply {
                        put("id", seed.id)
                        put("title", seed.title)
                        put("artist", seed.artist)
                    }.toString()
                    val raw = runCatching {
                        SonoraRecommendationEngine.getRelatedTracks(context.applicationContext, payload, limit = 8)
                    }.getOrNull()
                    if (raw.isNullOrBlank()) emptyList()
                    else parseTracksArray(JSONObject(raw).optJSONArray("tracks"), "newpipe-related", hideDjRemixes)
                }
            }.awaitAll()
        }

        val merged = LinkedHashMap<String, NativeTrackItem>()
        for (list in relatedLists) {
            for (t in list) merged.putIfAbsent(dedupeKey(t.title, t.artist), t)
        }
        val familiar = distinctSeeds.map {
            NativeTrackItem(
                canonicalId = it.id,
                title = it.title,
                artist = it.artist,
                album = it.album,
                artworkUrl = it.art,
                sourceType = "history"
            )
        }
        for (f in familiar) merged.putIfAbsent(dedupeKey(f.title, f.artist), f)

        val finalList = diversifyByArtist(merged.values.toList().shuffled(), maxPerArtist = 2).take(18)
        val artistNames = distinctSeeds.map { it.artist }.distinct().take(3)
        val subtitle = when (artistNames.size) {
            0 -> "Fresh picks tailored to your listening"
            1 -> "Inspired by ${artistNames[0]}"
            2 -> "Inspired by ${artistNames[0]} & ${artistNames[1]}"
            else -> "Inspired by ${artistNames[0]}, ${artistNames[1]} & more"
        }

        MadeForYouResult(
            subtitle = subtitle,
            tracks = finalList,
            seedArtists = artistNames
        )
    }

    suspend fun searchCatalog(
        context: Context,
        query: String,
        hideDjRemixes: Boolean = true
    ): List<NativeTrackItem> = withContext(Dispatchers.IO) {
        val clean = query.trim()
        if (clean.isEmpty()) return@withContext emptyList()
        val repo = RemoteAudioSourceRepository(context.applicationContext)

        val itunesDeferred = async(Dispatchers.IO) {
            runCatching { repo.searchItunesCatalog(clean, limit = 20) }.getOrNull()
        }
        val ytDeferred = async(Dispatchers.IO) {
            runCatching {
                JSONObject(
                    SonoraRecommendationEngine.searchTrendingMusic(
                        context = context,
                        queries = listOf(clean),
                        limit = 14
                    )
                )
            }.getOrNull()
        }

        val out = LinkedHashMap<String, NativeTrackItem>()
        itunesDeferred.await()?.tracks?.forEach { t ->
            if (!isFilteredOut(t.title, hideDjRemixes)) {
                val art = ArtworkUrlResolver.resolve(t.artworkUrl, ArtworkSlot.CARD) ?: t.artworkUrl
                out.putIfAbsent(
                    dedupeKey(t.title, t.artist),
                    NativeTrackItem(
                        canonicalId = t.id,
                        title = t.title,
                        artist = t.artist,
                        album = t.album.ifBlank { "Single" },
                        artworkUrl = art,
                        durationMs = t.durationMs,
                        collectionId = null,
                        sourceType = "itunes"
                    )
                )
            }
        }
        ytDeferred.await()?.let { obj ->
            for (t in parseTracksArray(obj.optJSONArray("tracks"), "newpipe-search", hideDjRemixes)) {
                out.putIfAbsent(dedupeKey(t.title, t.artist), t)
            }
        }
        out.values.toList()
    }

    suspend fun generateMix(
        context: Context,
        categoryId: String,
        hideDjRemixes: Boolean = true,
        forceRefresh: Boolean = false
    ): List<NativeTrackItem> = withContext(Dispatchers.IO) {
        val category = BROWSE_CATEGORIES.firstOrNull { it.id == categoryId } ?: BROWSE_CATEGORIES.first()
        val prevSeeds = if (forceRefresh) lastMixSeeds[category.id].orEmpty() else emptySet()
        val freshPool = category.seeds.filterNot { it in prevSeeds }.ifEmpty { category.seeds }
        val chosen = freshPool.shuffled().take(3)
        lastMixSeeds[category.id] = chosen.toSet()

        val raw = runCatching {
            JSONObject(
                SonoraRecommendationEngine.searchTrendingMusic(
                    context = context,
                    queries = chosen,
                    limit = 28
                )
            )
        }.getOrNull()

        val parsed = parseTracksArray(raw?.optJSONArray("tracks"), "mix-${category.id}", hideDjRemixes)
        val recentSnapshot = synchronized(recentlyShownIds) { recentlyShownIds.keys.toSet() }
        val unseen = parsed.filterNot { it.canonicalId in recentSnapshot }
        val seen = parsed.filter { it.canonicalId in recentSnapshot }
        val combined = diversifyByArtist(unseen.shuffled() + seen.shuffled(), maxPerArtist = 2).take(22)
        markShown(combined)
        combined
    }

    suspend fun fetchAlbumDetail(
        context: Context,
        collectionId: String,
        fallbackTitle: String = "",
        fallbackArtist: String = "",
        fallbackArt: String? = null
    ): AlbumDetailResult = withContext(Dispatchers.IO) {
        if (collectionId.startsWith("dzalb:")) {
            val dzId = collectionId.removePrefix("dzalb:").trim()
            return@withContext fetchDeezerAlbum(dzId, fallbackTitle, fallbackArtist, fallbackArt)
        }
        val repo = RemoteAudioSourceRepository(context.applicationContext)
        return@withContext try {
            val obj = JSONObject(repo.lookupItunesAlbum(collectionId))
            val ok = obj.optBoolean("ok", false)
            val colObj = obj.optJSONObject("collection")
            val album = if (colObj != null) {
                NativeAlbumItem(
                    id = colObj.optString("collectionId", collectionId),
                    collectionId = colObj.optString("collectionId", collectionId),
                    title = colObj.optString("title", fallbackTitle.ifBlank { "Album" }),
                    artist = colObj.optString("artist", fallbackArtist.ifBlank { "Unknown Artist" }),
                    releaseDate = colObj.optString("releaseDate", ""),
                    genre = colObj.optString("genre").takeIf { it.isNotBlank() && it != "null" },
                    artworkUrl = ArtworkUrlResolver.resolve(colObj.optString("artworkUrl"), ArtworkSlot.HERO) ?: fallbackArt,
                    trackCount = colObj.optInt("trackCount", 0)
                )
            } else {
                NativeAlbumItem(collectionId, collectionId, fallbackTitle.ifBlank { "Album" }, fallbackArtist, artworkUrl = fallbackArt)
            }
            val tracksArr = obj.optJSONArray("tracks") ?: JSONArray()
            val tracks = buildList {
                for (i in 0 until tracksArr.length()) {
                    val t = tracksArr.optJSONObject(i) ?: continue
                    val id = t.optString("id").trim()
                    if (id.isEmpty()) continue
                    add(
                        NativeTrackItem(
                            canonicalId = id,
                            title = t.optString("title", "Untitled"),
                            artist = t.optString("artist", album.artist),
                            album = t.optString("album", album.title),
                            artworkUrl = t.optString("artworkUrl").takeIf { it.isNotBlank() && it != "null" } ?: album.artworkUrl,
                            durationMs = t.optLong("durationMs", 0L),
                            collectionId = collectionId,
                            sourceType = "itunes",
                            trackNumber = t.optInt("trackNumber", i + 1)
                        )
                    )
                }
            }
            AlbumDetailResult(ok = ok && tracks.isNotEmpty(), album = album, tracks = tracks, error = obj.optString("error").takeIf { !ok && it.isNotBlank() && it != "null" })
        } catch (err: Throwable) {
            AlbumDetailResult(ok = false, album = null, tracks = emptyList(), error = err.localizedMessage ?: "Failed to load album")
        }
    }

    private fun fetchDeezerAlbum(
        dzId: String,
        fallbackTitle: String,
        fallbackArtist: String,
        fallbackArt: String?
    ): AlbumDetailResult {
        return try {
            val req = Request.Builder()
                .url("https://api.deezer.com/album/$dzId")
                .header("Accept", "application/json")
                .build()
            SonoraHttpClient.withTimeouts(connectSec = 8, readSec = 10, writeSec = 6)
                .newCall(req).execute().use { resp ->
                    if (!resp.isSuccessful) {
                        return AlbumDetailResult(false, null, emptyList(), "Deezer returned HTTP ${resp.code}")
                    }
                    val obj = JSONObject(resp.body?.string().orEmpty())
                    val rawCover = obj.optString("cover_xl").takeIf { it.isNotBlank() }
                        ?: obj.optString("cover_big").takeIf { it.isNotBlank() }
                        ?: fallbackArt
                    val cover = app.sonora.desktop.ArtworkUrlUpgrader.upgrade(
                        rawCover,
                        app.sonora.desktop.ArtworkTier.HERO
                    ) ?: rawCover
                    val albumTitle = obj.optString("title").ifBlank { fallbackTitle.ifBlank { "Album" } }
                    val artistName = obj.optJSONObject("artist")?.optString("name").orEmpty().ifBlank { fallbackArtist.ifBlank { "Unknown Artist" } }
                    val album = NativeAlbumItem(
                        id = "dzalb:$dzId",
                        collectionId = "dzalb:$dzId",
                        title = albumTitle,
                        artist = artistName,
                        releaseDate = obj.optString("release_date", ""),
                        artworkUrl = cover,
                        trackCount = obj.optInt("nb_tracks", 0)
                    )
                    val data = obj.optJSONObject("tracks")?.optJSONArray("data") ?: JSONArray()
                    val tracks = buildList {
                        for (i in 0 until data.length()) {
                            val t = data.optJSONObject(i) ?: continue
                            val tid = t.optLong("id", 0L)
                            if (tid <= 0L) continue
                            add(
                                NativeTrackItem(
                                    canonicalId = "deezer:$tid",
                                    title = t.optString("title", "Untitled"),
                                    artist = t.optJSONObject("artist")?.optString("name").orEmpty().ifBlank { artistName },
                                    album = albumTitle,
                                    artworkUrl = cover,
                                    durationMs = t.optLong("duration", 0L) * 1000L,
                                    collectionId = "dzalb:$dzId",
                                    sourceType = "deezer",
                                    trackNumber = i + 1
                                )
                            )
                        }
                    }
                    AlbumDetailResult(ok = tracks.isNotEmpty(), album = album, tracks = tracks)
                }
        } catch (err: Throwable) {
            AlbumDetailResult(false, null, emptyList(), err.localizedMessage ?: "Failed to load album")
        }
    }
}
