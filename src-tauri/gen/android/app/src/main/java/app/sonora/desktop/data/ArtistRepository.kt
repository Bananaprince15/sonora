package app.sonora.desktop.data

import app.sonora.desktop.ArtworkSlot
import app.sonora.desktop.ArtworkUrlResolver
import app.sonora.desktop.OnDeviceYouTubeExtractor
import app.sonora.desktop.SonoraHttpClient
import app.sonora.desktop.db.ArtistNewReleaseEntity
import app.sonora.desktop.db.FollowedArtistEntity
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import org.schabi.newpipe.extractor.ServiceList
import org.schabi.newpipe.extractor.stream.StreamInfoItem
import java.net.URLEncoder
import java.time.Instant
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.temporal.ChronoUnit
import java.util.concurrent.ConcurrentHashMap

data class SimilarArtistItem(
    val artistId: String,
    val name: String,
    val artworkUrl: String?
)

data class ArtistDetailResult(
    val ok: Boolean,
    val artistId: String,
    val name: String,
    val artworkUrl: String?,
    val genre: String? = null,
    val latestRelease: NativeAlbumItem? = null,
    val topSongs: List<NativeTrackItem> = emptyList(),
    val albums: List<NativeAlbumItem> = emptyList(),
    val singles: List<NativeAlbumItem> = emptyList(),
    val similarArtists: List<SimilarArtistItem> = emptyList(),
    val error: String? = null
)

/**
 * Editorial Artist Discography repository combining iTunes Lookup/Search, Deezer portraits
 * & related artists, and NewPipeExtractor fallback tracks. Cached in memory for 12 hours.
 */
object ArtistRepository {
    private const val CACHE_TTL_MS = 12L * 3_600_000L
    private const val LATEST_RELEASE_WINDOW_DAYS = 180L

    private data class CacheEntry(val result: ArtistDetailResult, val fetchedAtMs: Long)
    private val cache = ConcurrentHashMap<String, CacheEntry>()

    private val httpClient by lazy {
        SonoraHttpClient.withTimeouts(connectSec = 7, readSec = 10, writeSec = 6)
    }

    private fun normalizeKey(raw: String): String = raw.trim().lowercase()

    fun clearCache() {
        cache.clear()
    }

    internal fun isWithinLatestWindow(releaseDateStr: String, today: LocalDate = LocalDate.now()): Boolean {
        val parsed = parseReleaseDate(releaseDateStr) ?: return false
        val days = ChronoUnit.DAYS.between(parsed, today)
        return days in -7L..LATEST_RELEASE_WINDOW_DAYS
    }

    internal fun parseReleaseDate(raw: String): LocalDate? {
        val s = raw.trim()
        if (s.isEmpty()) return null
        return runCatching { OffsetDateTime.parse(s).toLocalDate() }
            .recoverCatching { Instant.parse(s).atZone(java.time.ZoneOffset.UTC).toLocalDate() }
            .recoverCatching { LocalDate.parse(s.take(10)) }
            .getOrNull()
    }

    suspend fun fetchArtistDetail(artistKeyOrName: String): ArtistDetailResult = withContext(Dispatchers.IO) {
        val clean = artistKeyOrName.trim()
        if (clean.isEmpty()) {
            return@withContext ArtistDetailResult(false, "", "Artist", null, error = "Invalid artist")
        }
        val cacheKey = normalizeKey(clean)
        val now = System.currentTimeMillis()
        cache[cacheKey]?.let { entry ->
            if (now - entry.fetchedAtMs < CACHE_TTL_MS && entry.result.ok) {
                return@withContext entry.result
            }
        }

        val result = loadArtistUncached(clean)
        if (result.ok) {
            cache[cacheKey] = CacheEntry(result, now)
            cache[normalizeKey(result.artistId)] = CacheEntry(result, now)
            cache[normalizeKey(result.name)] = CacheEntry(result, now)
        }
        result
    }

    private suspend fun loadArtistUncached(artistKeyOrName: String): ArtistDetailResult = coroutineScope {
        val isNumericId = artistKeyOrName.all { it.isDigit() } && artistKeyOrName.length >= 4
        var resolvedId = if (isNumericId) artistKeyOrName else ""
        var resolvedName = if (isNumericId) "" else artistKeyOrName
        var primaryGenre: String? = null

        if (resolvedId.isEmpty()) {
            val found = searchItunesArtist(artistKeyOrName)
            if (found != null) {
                resolvedId = found.first
                resolvedName = found.second.ifBlank { artistKeyOrName }
                primaryGenre = found.third
            }
        }

        val songsJob = async(Dispatchers.IO) {
            if (resolvedId.isNotEmpty()) fetchItunesArtistSongs(resolvedId) else emptyList()
        }
        val releasesJob = async(Dispatchers.IO) {
            if (resolvedId.isNotEmpty()) fetchItunesArtistReleases(resolvedId) else emptyList()
        }
        val deezerJob = async(Dispatchers.IO) {
            fetchDeezerArtistAndRelated(resolvedName.ifBlank { artistKeyOrName })
        }

        val iTunesSongs = songsJob.await()
        val allReleases = releasesJob.await()
        val (deezerPortrait, deezerRelated) = deezerJob.await()

        val finalName = resolvedName
            .ifBlank { iTunesSongs.firstOrNull()?.artist.orEmpty() }
            .ifBlank { allReleases.firstOrNull()?.artist.orEmpty() }
            .ifBlank { artistKeyOrName }
        val finalId = resolvedId.ifBlank { "name:${normalizeKey(finalName)}" }

        if (primaryGenre.isNullOrBlank()) {
            primaryGenre = allReleases.firstOrNull()?.genre
        }

        // Split Albums vs Singles & EPs (avoid duplicates by normalized title)
        val seenRel = mutableSetOf<String>()
        val dedupedReleases = allReleases
            .sortedByDescending { parseReleaseDate(it.releaseDate) ?: LocalDate.MIN }
            .filter { rel -> seenRel.add("${normalizeKey(rel.title)}_${rel.trackCount <= 3}") }

        val albums = dedupedReleases.filter { rel ->
            val low = rel.title.lowercase()
            !low.contains(" - single") && !low.contains(" - ep") && rel.trackCount >= 6
        }
        val singles = dedupedReleases.filter { rel ->
            val low = rel.title.lowercase()
            low.contains(" - single") || low.contains(" - ep") || rel.trackCount < 6
        }

        val latestRelease = dedupedReleases.firstOrNull { isWithinLatestWindow(it.releaseDate) }

        // Fallback via NewPipeExtractor if iTunes returned few songs (e.g. regional Sinhala/indie artists)
        val finalSongs = if (iTunesSongs.size >= 4) {
            iTunesSongs
        } else {
            val ytSongs = fetchNewPipeArtistSongs(finalName)
            (iTunesSongs + ytSongs).distinctBy { normalizeKey(it.title) }
        }

        val portrait = deezerPortrait
            ?: ArtworkUrlResolver.resolve(albums.firstOrNull()?.artworkUrl, ArtworkSlot.HERO)
            ?: ArtworkUrlResolver.resolve(finalSongs.firstOrNull()?.artworkUrl, ArtworkSlot.HERO)

        val similar = if (deezerRelated.isNotEmpty()) {
            deezerRelated
        } else {
            fetchItunesFallbackSimilarArtists(finalName, primaryGenre)
        }

        ArtistDetailResult(
            ok = finalSongs.isNotEmpty() || dedupedReleases.isNotEmpty(),
            artistId = finalId,
            name = finalName,
            artworkUrl = portrait,
            genre = primaryGenre,
            latestRelease = latestRelease,
            topSongs = finalSongs,
            albums = albums,
            singles = singles,
            similarArtists = similar.filterNot { it.name.equals(finalName, ignoreCase = true) }.take(12),
            error = if (finalSongs.isEmpty() && dedupedReleases.isEmpty()) "No discography found for $finalName" else null
        )
    }

    /** Lightweight release check for periodic WorkManager radar. */
    suspend fun fetchLatestReleaseForFollowedArtist(artist: FollowedArtistEntity): ArtistNewReleaseEntity? =
        withContext(Dispatchers.IO) {
            val lookupId = if (artist.artistId.all { it.isDigit() }) {
                artist.artistId
            } else {
                searchItunesArtist(artist.name)?.first ?: return@withContext null
            }
            val newest = fetchItunesArtistReleases(lookupId)
                .maxByOrNull { parseReleaseDate(it.releaseDate) ?: LocalDate.MIN }
                ?: return@withContext null
            if (!isWithinLatestWindow(newest.releaseDate)) return@withContext null
            if (artist.latestReleaseId == newest.collectionId) return@withContext null
            ArtistNewReleaseEntity(
                releaseId = "${artist.artistId}:${newest.collectionId}",
                artistId = artist.artistId,
                artistName = artist.name,
                title = newest.title,
                artworkUrl = newest.artworkUrl,
                releaseDate = newest.releaseDate.take(10),
                releaseType = if (newest.trackCount >= 6) "Album" else "Single",
                collectionId = newest.collectionId,
                discoveredAt = System.currentTimeMillis()
            )
        }

    private fun getJson(url: String): JSONObject? = runCatching {
        val req = Request.Builder()
            .url(url)
            .get()
            .header("Accept", "application/json")
            .header("User-Agent", "SONORA/1.0.0 (Android)")
            .build()
        httpClient.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) return@use null
            val body = resp.body?.string().orEmpty()
            if (body.isBlank()) null else JSONObject(body)
        }
    }.getOrNull()

    private fun searchItunesArtist(name: String): Triple<String, String, String?>? {
        val enc = URLEncoder.encode(name, "UTF-8")
        val obj = getJson("https://itunes.apple.com/search?term=$enc&entity=musicArtist&limit=5") ?: return null
        val results = obj.optJSONArray("results") ?: return null
        val target = normalizeKey(name)
        var best: JSONObject? = null
        for (i in 0 until results.length()) {
            val item = results.optJSONObject(i) ?: continue
            val aName = item.optString("artistName")
            if (normalizeKey(aName) == target) {
                best = item
                break
            }
            if (best == null) best = item
        }
        val b = best ?: return null
        val id = b.optLong("artistId", 0L).takeIf { it > 0L }?.toString() ?: return null
        return Triple(id, b.optString("artistName"), b.optString("primaryGenreName").takeIf { it.isNotBlank() })
    }

    private fun fetchItunesArtistSongs(artistId: String): List<NativeTrackItem> {
        val obj = getJson("https://itunes.apple.com/lookup?id=$artistId&entity=song&limit=25") ?: return emptyList()
        val arr = obj.optJSONArray("results") ?: return emptyList()
        return buildList {
            for (i in 0 until arr.length()) {
                val r = arr.optJSONObject(i) ?: continue
                if (r.optString("wrapperType") != "track") continue
                val tid = r.optLong("trackId", 0L)
                if (tid <= 0L) continue
                val art = ArtworkUrlResolver.resolve(r.optString("artworkUrl100"), ArtworkSlot.THUMB)
                add(
                    NativeTrackItem(
                        canonicalId = "itunes:$tid",
                        title = r.optString("trackName").ifBlank { "Untitled" },
                        artist = r.optString("artistName"),
                        album = r.optString("collectionName").ifBlank { "Single" },
                        artworkUrl = art,
                        durationMs = r.optLong("trackTimeMillis", 0L),
                        collectionId = r.optLong("collectionId", 0L).takeIf { it > 0L }?.toString(),
                        sourceType = "itunes",
                        trackNumber = r.optInt("trackNumber", 0)
                    )
                )
            }
        }
    }

    private fun fetchItunesArtistReleases(artistId: String): List<NativeAlbumItem> {
        val obj = getJson("https://itunes.apple.com/lookup?id=$artistId&entity=album&limit=40") ?: return emptyList()
        val arr = obj.optJSONArray("results") ?: return emptyList()
        return buildList {
            for (i in 0 until arr.length()) {
                val r = arr.optJSONObject(i) ?: continue
                if (r.optString("wrapperType") != "collection") continue
                val cid = r.optLong("collectionId", 0L)
                if (cid <= 0L) continue
                val art = ArtworkUrlResolver.resolve(r.optString("artworkUrl100"), ArtworkSlot.CARD)
                add(
                    NativeAlbumItem(
                        id = "itunes_alb:$cid",
                        collectionId = cid.toString(),
                        title = r.optString("collectionName").ifBlank { "Release" },
                        artist = r.optString("artistName"),
                        releaseDate = r.optString("releaseDate"),
                        genre = r.optString("primaryGenreName").takeIf { it.isNotBlank() },
                        artworkUrl = art,
                        trackCount = r.optInt("trackCount", 0)
                    )
                )
            }
        }
    }

    private fun fetchDeezerArtistAndRelated(name: String): Pair<String?, List<SimilarArtistItem>> {
        val enc = URLEncoder.encode(name, "UTF-8")
        val searchObj = getJson("https://api.deezer.com/search/artist?q=$enc&limit=3") ?: return null to emptyList()
        val data = searchObj.optJSONArray("data") ?: return null to emptyList()
        val first = data.optJSONObject(0) ?: return null to emptyList()
        val dzId = first.optLong("id", 0L)
        val portrait = first.optString("picture_xl").takeIf { it.isNotBlank() && !it.contains("default") }
            ?: first.optString("picture_big").takeIf { it.isNotBlank() }
        if (dzId <= 0L) return portrait to emptyList()

        val relObj = getJson("https://api.deezer.com/artist/$dzId/related?limit=12")
        val relArr = relObj?.optJSONArray("data") ?: JSONArray()
        val related = buildList {
            for (i in 0 until relArr.length()) {
                val r = relArr.optJSONObject(i) ?: continue
                val rName = r.optString("name").trim()
                if (rName.isEmpty()) continue
                val pic = r.optString("picture_medium").takeIf { it.isNotBlank() }
                    ?: r.optString("picture_big").takeIf { it.isNotBlank() }
                add(
                    SimilarArtistItem(
                        artistId = "name:${normalizeKey(rName)}",
                        name = rName,
                        artworkUrl = pic
                    )
                )
            }
        }
        return portrait to related
    }

    private suspend fun fetchNewPipeArtistSongs(artistName: String): List<NativeTrackItem> =
        runCatching {
            OnDeviceYouTubeExtractor.ensureInitialized()
            val items = OnDeviceYouTubeExtractor.newPipeSemaphore.withPermit {
                val search = ServiceList.YouTube.getSearchExtractor("$artistName songs")
                search.fetchPage()
                search.initialPage.items.filterIsInstance<StreamInfoItem>()
            }
            items.filter { it.duration in 60L..480L }.take(12).mapNotNull { item ->
                val vid = Regex("(?:[?&]v=|youtu\\.be/)([A-Za-z0-9_-]{11})")
                    .find(item.url.orEmpty())?.groupValues?.getOrNull(1) ?: return@mapNotNull null
                NativeTrackItem(
                    canonicalId = "yt:$vid",
                    title = item.name.orEmpty().ifBlank { "Untitled" },
                    artist = item.uploaderName.orEmpty().removeSuffix(" - Topic").ifBlank { artistName },
                    album = "Single",
                    artworkUrl = item.thumbnails.maxByOrNull { it.width }?.url,
                    durationMs = item.duration * 1000L,
                    sourceType = "youtube",
                    matchedVideoId = vid
                )
            }
        }.getOrDefault(emptyList())

    private fun fetchItunesFallbackSimilarArtists(artistName: String, genre: String?): List<SimilarArtistItem> {
        val term = genre?.takeIf { it.isNotBlank() } ?: artistName
        val enc = URLEncoder.encode(term, "UTF-8")
        val obj = getJson("https://itunes.apple.com/search?term=$enc&entity=musicArtist&limit=10") ?: return emptyList()
        val arr = obj.optJSONArray("results") ?: return emptyList()
        return buildList {
            for (i in 0 until arr.length()) {
                val r = arr.optJSONObject(i) ?: continue
                val id = r.optLong("artistId", 0L).takeIf { it > 0L }?.toString() ?: continue
                val name = r.optString("artistName").trim()
                if (name.isEmpty() || name.equals(artistName, true)) continue
                add(SimilarArtistItem(artistId = id, name = name, artworkUrl = null))
            }
        }
    }
}
