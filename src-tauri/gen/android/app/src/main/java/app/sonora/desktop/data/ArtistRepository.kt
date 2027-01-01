package app.sonora.desktop.data

import android.content.Context
import app.sonora.desktop.ArtworkTier
import app.sonora.desktop.ArtworkUrlUpgrader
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
import org.schabi.newpipe.extractor.channel.ChannelInfo
import org.schabi.newpipe.extractor.channel.ChannelInfoItem
import org.schabi.newpipe.extractor.channel.tabs.ChannelTabInfo
import org.schabi.newpipe.extractor.channel.tabs.ChannelTabs
import org.schabi.newpipe.extractor.services.youtube.linkHandler.YoutubeSearchQueryHandlerFactory
import org.schabi.newpipe.extractor.stream.StreamInfoItem
import java.io.File
import java.net.URLEncoder
import java.security.MessageDigest
import java.text.Normalizer
import java.time.Instant
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneOffset
import java.time.temporal.ChronoUnit
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap

data class SimilarArtistItem(
    val artistId: String,
    val name: String,
    val artworkUrl: String?,
    val deezerArtistId: String? = null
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
    val error: String? = null,
    val deezerArtistId: String? = null,
    val subtitle: String? = null,
    val sourceTag: String? = null,
    val isFallbackArtwork: Boolean = false
)

/**
 * ID-verified multi-source artist resolution & discography repository:
 * 1) Primary: Deezer Public API (exact normalized name + nb_fan + known-track tie-break,
 *    original picture_xl press portrait, verified top tracks, album/EP/single separation, related artists)
 * 2) Secondary / Cross-verification: Apple iTunes Lookup (strictly item.artistId == itunesArtistId)
 *    + Apple Music artistLinkUrl og:image portrait upgraded to 1400x1400cc.jpg
 * 3) Regional / Indie fallback: On-device NewPipeExtractor Official Artist / - Topic Channel
 * Backed by a 12-hour memory + disk JSON cache (`cacheDir/artist_profiles/`).
 */
object ArtistRepository {
    private const val CACHE_TTL_MS = 12L * 3_600_000L
    private const val LATEST_RELEASE_WINDOW_DAYS = 180L
    private const val DISK_CACHE_DIR = "artist_profiles"
    private const val USER_AGENT =
        "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"

    private data class CacheEntry(val result: ArtistDetailResult, val fetchedAtMs: Long)
    private data class PortraitCacheEntry(val portraitUrl: String?, val deezerId: String?, val fetchedAtMs: Long)

    private val memoryCache = ConcurrentHashMap<String, CacheEntry>()
    private val portraitCache = ConcurrentHashMap<String, PortraitCacheEntry>()

    private val httpClient by lazy {
        SonoraHttpClient.withTimeouts(connectSec = 5, readSec = 6, writeSec = 5, callSec = 9)
    }
    private val quickClient by lazy {
        SonoraHttpClient.withTimeouts(connectSec = 3, readSec = 4, writeSec = 3, callSec = 5)
    }

    private val DIACRITICS_REGEX = Regex("\\p{InCombiningDiacriticalMarks}+")
    private val SPAM_REGEX = Regex(
        """\b(karaoke|tribute|8d audio|slowed\s*\+?\s*reverb|nightcore|cover version|made famous|in the style of|ringtone|megamix|nonstop|non-stop|reaction|interview|vlog|tutorial|podcast)\b""",
        RegexOption.IGNORE_CASE
    )
    private val EDITION_SUFFIX_REGEX = Regex(
        """\s*(?:-\s*(?:single|ep)|[\(\[]\s*(?:deluxe|super deluxe|expanded|clean|explicit|remastered|remaster|\d{4}\s+remaster|bonus track|special edition|anniversary edition|platinum edition|complete edition).*?[\)\]])\s*$""",
        RegexOption.IGNORE_CASE
    )
    private val OG_IMAGE_PROP_FIRST = Regex(
        """<meta[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']""",
        RegexOption.IGNORE_CASE
    )
    private val OG_IMAGE_CONTENT_FIRST = Regex(
        """<meta[^>]*content=["']([^"']+)["'][^>]*property=["']og:image["']""",
        RegexOption.IGNORE_CASE
    )
    private val YT_VIDEO_ID_REGEX = Regex("""(?:[?&]v=|youtu\.be/|youtube\.com/shorts/)([A-Za-z0-9_-]{11})""")

    private data class DeezerBundle(
        val id: String?,
        val name: String?,
        val portraitUrl: String?,
        val fans: Long,
        val topSongs: List<NativeTrackItem>,
        val albums: List<NativeAlbumItem>,
        val singles: List<NativeAlbumItem>,
        val related: List<SimilarArtistItem>
    )

    private data class ItunesBundle(
        val id: String?,
        val name: String?,
        val genre: String?,
        val artistLinkUrl: String?,
        val portraitUrl: String?,
        val songs: List<NativeTrackItem>,
        val albums: List<NativeAlbumItem>,
        val singles: List<NativeAlbumItem>
    )

    private data class YouTubeBundle(
        val channelName: String?,
        val portraitUrl: String?,
        val subscribers: Long,
        val songs: List<NativeTrackItem>
    )

    fun normalizeKey(raw: String): String {
        val decomposed = Normalizer.normalize(raw.trim().lowercase(Locale.US), Normalizer.Form.NFD)
        return DIACRITICS_REGEX.replace(decomposed, "")
            .replace(Regex("[^\\p{L}\\p{N}\\s]"), " ")
            .replace(Regex("\\s+"), " ")
            .trim()
    }

    private fun normalizeReleaseBaseTitle(raw: String): String {
        var cleaned = raw.trim()
        repeat(2) {
            cleaned = cleaned.replace(EDITION_SUFFIX_REGEX, "").trim()
        }
        return normalizeKey(cleaned)
    }

    private fun isSpamTitle(raw: String): Boolean {
        val low = raw.trim().lowercase(Locale.US)
        if (low == "various artists" || low.startsWith("various artists ")) return true
        return SPAM_REGEX.containsMatchIn(low)
    }

    private fun isExactOrTightNameMatch(candidate: String, target: String): Boolean {
        val c = normalizeKey(candidate)
        val t = normalizeKey(target)
        if (c.isEmpty() || t.isEmpty()) return false
        return c == t || c.removePrefix("the ") == t.removePrefix("the ")
    }

    fun clearCache(context: Context? = null) {
        memoryCache.clear()
        portraitCache.clear()
        context?.let { ctx ->
            runCatching { File(ctx.applicationContext.cacheDir, DISK_CACHE_DIR).deleteRecursively() }
        }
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
            .recoverCatching { Instant.parse(s).atZone(ZoneOffset.UTC).toLocalDate() }
            .recoverCatching { LocalDate.parse(s.take(10)) }
            .recoverCatching {
                if (s.length == 4 && s.all { it.isDigit() }) LocalDate.of(s.toInt(), 1, 1)
                else throw IllegalArgumentException("Not a date")
            }
            .getOrNull()
    }

    suspend fun fetchArtistDetail(artistKeyOrName: String): ArtistDetailResult {
        val clean = artistKeyOrName.trim()
        val dzId = clean.removePrefix("dz:").takeIf { clean.startsWith("dz:") && it.all(Char::isDigit) }
        return fetchArtistDetail(
            context = null,
            artistName = if (dzId != null) "" else clean,
            deezerArtistId = dzId,
            knownTrackTitle = null,
            forceRefresh = false
        )
    }

    suspend fun fetchArtistDetail(
        context: Context?,
        artistName: String,
        deezerArtistId: String? = null,
        knownTrackTitle: String? = null,
        forceRefresh: Boolean = false
    ): ArtistDetailResult = withContext(Dispatchers.IO) {
        val cleanName = artistName.trim()
        val cleanDzId = deezerArtistId?.trim()?.takeIf { it.isNotEmpty() && it.all(Char::isDigit) }
        if (cleanName.isEmpty() && cleanDzId == null) {
            return@withContext ArtistDetailResult(false, "", "Artist", null, error = "Invalid artist")
        }

        val cacheKey = if (cleanDzId != null) "dz:$cleanDzId" else "name:${normalizeKey(cleanName)}"
        val now = System.currentTimeMillis()

        if (!forceRefresh) {
            memoryCache[cacheKey]?.let { entry ->
                if (now - entry.fetchedAtMs < CACHE_TTL_MS && entry.result.ok) {
                    return@withContext entry.result
                }
            }
            if (context != null) {
                readDiskCache(context, cacheKey, now)?.let { cached ->
                    memoryCache[cacheKey] = CacheEntry(cached, now)
                    return@withContext cached
                }
            }
        }

        val result = loadArtistVerified(cleanName, cleanDzId, knownTrackTitle)
        if (result.ok) {
            memoryCache[cacheKey] = CacheEntry(result, now)
            result.deezerArtistId?.let { dz ->
                memoryCache["dz:$dz"] = CacheEntry(result, now)
            }
            if (result.name.isNotBlank()) {
                memoryCache["name:${normalizeKey(result.name)}"] = CacheEntry(result, now)
            }
            if (context != null) {
                writeDiskCache(context, cacheKey, result, now)
            }
        }
        result
    }

    /** Lightweight portrait lookup for ArtistPickerSheet (<= 4s timeout, cached in memory). */
    suspend fun fetchQuickArtistPortrait(artistName: String): Pair<String?, String?> = withContext(Dispatchers.IO) {
        val clean = artistName.trim()
        val key = normalizeKey(clean)
        if (key.isEmpty()) return@withContext null to null
        val now = System.currentTimeMillis()
        portraitCache[key]?.let { entry ->
            if (now - entry.fetchedAtMs < CACHE_TTL_MS) {
                return@withContext entry.portraitUrl to entry.deezerId
            }
        }
        val dzPair = runCatching {
            val enc = URLEncoder.encode(clean, "UTF-8")
            val obj = getJson("https://api.deezer.com/search/artist?q=$enc&limit=8", quickClient)
            val data = obj?.optJSONArray("data") ?: return@runCatching null
            val best = pickBestDeezerArtist(data, clean, null) ?: return@runCatching null
            val id = best.optLong("id", 0L).takeIf { it > 0L }?.toString()
            val rawPic = best.optString("picture_xl")
                .ifBlank { best.optString("picture_big") }
                .ifBlank { best.optString("picture_medium") }
            val upgraded = ArtworkUrlUpgrader.upgrade(rawPic, ArtworkTier.CARD, isArtistPortrait = true)
            upgraded to id
        }.getOrNull()

        val result = dzPair ?: (null to null)
        portraitCache[key] = PortraitCacheEntry(result.first, result.second, now)
        result
    }

    private suspend fun loadArtistVerified(
        requestedName: String,
        requestedDzId: String?,
        knownTrackTitle: String?
    ): ArtistDetailResult = coroutineScope {
        val isLegacyNumericItunes = requestedDzId == null &&
            requestedName.length >= 4 &&
            requestedName.all { it.isDigit() }
        val lookupName = if (isLegacyNumericItunes) "" else requestedName

        // 1. Primary (Deezer) + 2. Secondary (iTunes) run in parallel on Dispatchers.IO
        val deezerDeferred = async(Dispatchers.IO) {
            resolveDeezerBundle(lookupName, requestedDzId, knownTrackTitle)
        }
        val itunesDeferred = async(Dispatchers.IO) {
            resolveItunesBundle(
                requestedName = lookupName,
                knownItunesId = requestedName.takeIf { isLegacyNumericItunes },
                knownTrackTitle = knownTrackTitle,
                needOgPortrait = true
            )
        }

        var dz = deezerDeferred.await()
        var it = itunesDeferred.await()

        // If we started from a Deezer ID only, cross-verify iTunes using Deezer's canonical name
        if (lookupName.isEmpty() && !dz.name.isNullOrBlank() && it.id == null) {
            it = resolveItunesBundle(
                requestedName = dz.name.orEmpty(),
                knownItunesId = null,
                knownTrackTitle = knownTrackTitle,
                needOgPortrait = dz.portraitUrl.isNullOrBlank()
            )
        }
        // Conversely if we started from an iTunes numeric ID only, cross-verify Deezer using iTunes' name
        if (dz.id == null && !it.name.isNullOrBlank() && lookupName.isEmpty()) {
            dz = resolveDeezerBundle(it.name.orEmpty(), null, knownTrackTitle)
        }

        val resolvedName = dz.name?.takeIf { it.isNotBlank() }
            ?: it.name?.takeIf { it.isNotBlank() }
            ?: requestedName.ifBlank { "Artist" }

        // Merge songs (Deezer top tracks first for true popularity ordering, then unique iTunes songs)
        val mergedSongs = buildList {
            val seen = mutableSetOf<String>()
            for (s in dz.topSongs + it.songs) {
                if (isSpamTitle(s.title)) continue
                val key = normalizeKey(s.title)
                if (key.isNotEmpty() && seen.add(key)) add(s)
            }
        }

        // 3. Regional / Indie fallback via NewPipeExtractor Official Artist / - Topic Channel
        val yt = if (mergedSongs.size < 3) {
            resolveYouTubeArtistChannel(resolvedName)
        } else {
            YouTubeBundle(null, null, 0L, emptyList())
        }

        val finalName = resolvedName
            .ifBlank { yt.channelName.orEmpty() }
            .ifBlank { requestedName.ifBlank { "Artist" } }

        val finalSongs = if (mergedSongs.size >= 3) {
            mergedSongs
        } else {
            val seen = mergedSongs.map { normalizeKey(it.title) }.toMutableSet()
            mergedSongs + yt.songs.filter { !isSpamTitle(it.title) && seen.add(normalizeKey(it.title)) }
        }

        val mergedAlbums = mergeAndDedupeReleases(dz.albums + it.albums)
        val mergedSingles = mergeAndDedupeReleases(dz.singles + it.singles)

        // Latest release sorted by true releaseDate across studio albums and singles/EPs
        val latestRelease = (mergedAlbums + mergedSingles)
            .filter { parseReleaseDate(it.releaseDate) != null }
            .maxByOrNull { parseReleaseDate(it.releaseDate) ?: LocalDate.MIN }

        // Portrait priority: Deezer picture_xl -> Apple og:image (1400cc) -> YT Channel banner/avatar (=s1600) -> latest album cover
        val officialPortrait = dz.portraitUrl?.takeUnless { ArtworkUrlUpgrader.isPlaceholderPortrait(it) }
            ?: it.portraitUrl?.takeUnless { ArtworkUrlUpgrader.isPlaceholderPortrait(it) }
            ?: yt.portraitUrl?.takeUnless { ArtworkUrlUpgrader.isPlaceholderPortrait(it) }

        val fallbackCover = ArtworkUrlUpgrader.upgrade(
            latestRelease?.artworkUrl ?: mergedAlbums.firstOrNull()?.artworkUrl ?: finalSongs.firstOrNull()?.artworkUrl,
            ArtworkTier.HERO,
            isArtistPortrait = false
        )
        val finalPortrait = officialPortrait ?: fallbackCover
        val isFallbackArt = officialPortrait == null && fallbackCover != null

        val finalId = it.id ?: dz.id?.let { "dz:$it" } ?: "name:${normalizeKey(finalName)}"
        val sourceTag = when {
            dz.id != null && it.id != null -> "Deezer · Apple Music"
            dz.id != null -> "Deezer"
            it.id != null -> "Apple Music"
            yt.songs.isNotEmpty() -> "YouTube Music"
            else -> null
        }
        val subtitle = buildList {
            it.genre?.takeIf { g -> g.isNotBlank() }?.let(::add)
            if (dz.fans >= 1_000L) add("${formatFanCount(dz.fans)} fans")
            else if (yt.subscribers >= 1_000L) add("${formatFanCount(yt.subscribers)} subscribers")
        }.joinToString(" · ").takeIf { it.isNotBlank() }

        val similar = if (dz.related.isNotEmpty()) {
            dz.related
        } else {
            fetchItunesFallbackSimilarArtists(finalName, it.genre)
        }.filterNot { normalizeKey(it.name) == normalizeKey(finalName) }.take(12)

        ArtistDetailResult(
            ok = finalSongs.isNotEmpty() || mergedAlbums.isNotEmpty() || mergedSingles.isNotEmpty(),
            artistId = finalId,
            name = finalName,
            artworkUrl = finalPortrait,
            genre = it.genre,
            latestRelease = latestRelease,
            topSongs = finalSongs.take(25),
            albums = mergedAlbums,
            singles = mergedSingles,
            similarArtists = similar,
            error = if (finalSongs.isEmpty() && mergedAlbums.isEmpty() && mergedSingles.isEmpty()) {
                "No verified discography found for $finalName"
            } else null,
            deezerArtistId = dz.id,
            subtitle = subtitle,
            sourceTag = sourceTag,
            isFallbackArtwork = isFallbackArt
        )
    }

    private suspend fun resolveDeezerBundle(
        requestedName: String,
        requestedDzId: String?,
        knownTrackTitle: String?
    ): DeezerBundle = coroutineScope {
        val artistObj: JSONObject? = if (!requestedDzId.isNullOrBlank()) {
            getJson("https://api.deezer.com/artist/$requestedDzId")
        } else if (requestedName.isNotBlank()) {
            val enc = URLEncoder.encode(requestedName, "UTF-8")
            val search = getJson("https://api.deezer.com/search/artist?q=$enc&limit=10")
            val arr = search?.optJSONArray("data")
            if (arr != null) pickBestDeezerArtist(arr, requestedName, knownTrackTitle) else null
        } else {
            null
        }

        val dzId = artistObj?.optLong("id", 0L)?.takeIf { it > 0L }?.toString()
            ?: return@coroutineScope DeezerBundle(null, null, null, 0L, emptyList(), emptyList(), emptyList(), emptyList())
        val name = artistObj.optString("name").trim().takeIf { it.isNotEmpty() }
        val fans = artistObj.optLong("nb_fan", 0L)
        val rawPic = artistObj.optString("picture_xl")
            .ifBlank { artistObj.optString("picture_big") }
            .ifBlank { artistObj.optString("picture_medium") }
        val portrait = ArtworkUrlUpgrader.upgrade(rawPic, ArtworkTier.HERO, isArtistPortrait = true)

        val topJob = async(Dispatchers.IO) { fetchDeezerTopTracks(dzId, name ?: requestedName) }
        val discogJob = async(Dispatchers.IO) { fetchDeezerAlbums(dzId, name ?: requestedName) }
        val relJob = async(Dispatchers.IO) { fetchDeezerRelated(dzId) }

        val topSongs = topJob.await()
        val (albums, singles) = discogJob.await()
        val related = relJob.await()

        DeezerBundle(
            id = dzId,
            name = name,
            portraitUrl = portrait,
            fans = fans,
            topSongs = topSongs,
            albums = albums,
            singles = singles,
            related = related
        )
    }

    private fun pickBestDeezerArtist(
        data: JSONArray,
        targetName: String,
        knownTrackTitle: String?
    ): JSONObject? {
        val exactCandidates = mutableListOf<JSONObject>()
        for (i in 0 until data.length()) {
            val item = data.optJSONObject(i) ?: continue
            val name = item.optString("name").trim()
            if (name.isEmpty() || isSpamTitle(name)) continue
            if (isExactOrTightNameMatch(name, targetName)) {
                exactCandidates.add(item)
            }
        }
        if (exactCandidates.isEmpty()) return null
        if (exactCandidates.size == 1) return exactCandidates.first()

        // Disambiguate homonym artists by checking knownTrackTitle in top tracks (capped to top 3 by fans)
        val sortedByFans = exactCandidates.sortedByDescending { it.optLong("nb_fan", 0L) }
        if (!knownTrackTitle.isNullOrBlank()) {
            val targetTrackNorm = normalizeKey(knownTrackTitle)
            if (targetTrackNorm.isNotEmpty()) {
                for (cand in sortedByFans.take(3)) {
                    val cid = cand.optLong("id", 0L)
                    if (cid <= 0L) continue
                    val topObj = getJson("https://api.deezer.com/artist/$cid/top?limit=15", quickClient)
                    val topArr = topObj?.optJSONArray("data") ?: continue
                    for (j in 0 until topArr.length()) {
                        val tTitle = topArr.optJSONObject(j)?.optString("title").orEmpty()
                        val normT = normalizeKey(tTitle)
                        if (normT == targetTrackNorm || normT.contains(targetTrackNorm) || targetTrackNorm.contains(normT)) {
                            return cand
                        }
                    }
                }
            }
        }
        return sortedByFans.first()
    }

    private fun fetchDeezerTopTracks(dzId: String, fallbackArtist: String): List<NativeTrackItem> {
        val obj = getJson("https://api.deezer.com/artist/$dzId/top?limit=25") ?: return emptyList()
        val arr = obj.optJSONArray("data") ?: return emptyList()
        return buildList {
            for (i in 0 until arr.length()) {
                val r = arr.optJSONObject(i) ?: continue
                val tid = r.optLong("id", 0L)
                if (tid <= 0L) continue
                val title = r.optString("title").trim()
                if (title.isEmpty() || isSpamTitle(title)) continue
                val albObj = r.optJSONObject("album")
                val albId = albObj?.optLong("id", 0L)?.takeIf { it > 0L }
                val rawArt = albObj?.optString("cover_xl")
                    ?.ifBlank { albObj.optString("cover_big") }
                    ?.ifBlank { albObj.optString("cover_medium") }
                add(
                    NativeTrackItem(
                        canonicalId = "deezer:$tid",
                        title = title,
                        artist = r.optJSONObject("artist")?.optString("name").orEmpty().ifBlank { fallbackArtist },
                        album = albObj?.optString("title").orEmpty().ifBlank { "Single" },
                        artworkUrl = ArtworkUrlUpgrader.upgrade(rawArt, ArtworkTier.CARD),
                        durationMs = r.optLong("duration", 0L) * 1000L,
                        collectionId = albId?.let { "dzalb:$it" },
                        sourceType = "deezer",
                        trackNumber = i + 1
                    )
                )
            }
        }
    }

    private fun fetchDeezerAlbums(dzId: String, artistName: String): Pair<List<NativeAlbumItem>, List<NativeAlbumItem>> {
        val obj = getJson("https://api.deezer.com/artist/$dzId/albums?limit=60") ?: return emptyList<NativeAlbumItem>() to emptyList()
        val arr = obj.optJSONArray("data") ?: return emptyList<NativeAlbumItem>() to emptyList()
        val albums = mutableListOf<NativeAlbumItem>()
        val singles = mutableListOf<NativeAlbumItem>()
        for (i in 0 until arr.length()) {
            val r = arr.optJSONObject(i) ?: continue
            val aid = r.optLong("id", 0L)
            if (aid <= 0L) continue
            val title = r.optString("title").trim()
            if (title.isEmpty() || isSpamTitle(title)) continue
            val recordType = r.optString("record_type").lowercase(Locale.US)
            if (recordType == "compile") continue // filter compilation bloat
            val rawCover = r.optString("cover_xl")
                .ifBlank { r.optString("cover_big") }
                .ifBlank { r.optString("cover_medium") }
            val item = NativeAlbumItem(
                id = "dzalb:$aid",
                collectionId = "dzalb:$aid",
                title = title,
                artist = artistName,
                releaseDate = r.optString("release_date"),
                genre = null,
                artworkUrl = ArtworkUrlUpgrader.upgrade(rawCover, ArtworkTier.CARD),
                trackCount = if (recordType == "album") maxOf(r.optInt("nb_tracks", 0), 6) else r.optInt("nb_tracks", 1)
            )
            when (recordType) {
                "album" -> albums.add(item)
                "ep", "single" -> singles.add(item)
                else -> if (item.trackCount >= 6) albums.add(item) else singles.add(item)
            }
        }
        return albums to singles
    }

    private fun fetchDeezerRelated(dzId: String): List<SimilarArtistItem> {
        val obj = getJson("https://api.deezer.com/artist/$dzId/related?limit=12") ?: return emptyList()
        val arr = obj.optJSONArray("data") ?: return emptyList()
        return buildList {
            for (i in 0 until arr.length()) {
                val r = arr.optJSONObject(i) ?: continue
                val id = r.optLong("id", 0L).takeIf { it > 0L }?.toString() ?: continue
                val name = r.optString("name").trim()
                if (name.isEmpty() || isSpamTitle(name)) continue
                val rawPic = r.optString("picture_xl")
                    .ifBlank { r.optString("picture_big") }
                    .ifBlank { r.optString("picture_medium") }
                add(
                    SimilarArtistItem(
                        artistId = "dz:$id",
                        name = name,
                        artworkUrl = ArtworkUrlUpgrader.upgrade(rawPic, ArtworkTier.CARD, isArtistPortrait = true),
                        deezerArtistId = id
                    )
                )
            }
        }
    }

    private suspend fun resolveItunesBundle(
        requestedName: String,
        knownItunesId: String?,
        knownTrackTitle: String?,
        needOgPortrait: Boolean
    ): ItunesBundle = coroutineScope {
        var resolvedId = knownItunesId
        var resolvedName: String? = null
        var genre: String? = null
        var artistLinkUrl: String? = null

        if (resolvedId.isNullOrBlank() && requestedName.isNotBlank()) {
            val enc = URLEncoder.encode(requestedName, "UTF-8")
            val obj = getJson("https://itunes.apple.com/search?term=$enc&entity=musicArtist&limit=10")
            val results = obj?.optJSONArray("results")
            if (results != null) {
                val exact = mutableListOf<JSONObject>()
                for (i in 0 until results.length()) {
                    val item = results.optJSONObject(i) ?: continue
                    val name = item.optString("artistName").trim()
                    if (name.isEmpty() || isSpamTitle(name)) continue
                    if (isExactOrTightNameMatch(name, requestedName)) {
                        exact.add(item)
                    }
                }
                val chosen = if (exact.size > 1 && !knownTrackTitle.isNullOrBlank()) {
                    val targetNorm = normalizeKey(knownTrackTitle)
                    exact.firstOrNull { cand ->
                        val cid = cand.optLong("artistId", 0L)
                        cid > 0L && fetchItunesArtistSongs(cid.toString()).any {
                            val n = normalizeKey(it.title)
                            n == targetNorm || n.contains(targetNorm)
                        }
                    } ?: exact.firstOrNull()
                } else {
                    exact.firstOrNull()
                }
                if (chosen != null) {
                    resolvedId = chosen.optLong("artistId", 0L).takeIf { it > 0L }?.toString()
                    resolvedName = chosen.optString("artistName").trim().takeIf { it.isNotEmpty() }
                    genre = chosen.optString("primaryGenreName").trim().takeIf { it.isNotEmpty() }
                    artistLinkUrl = chosen.optString("artistLinkUrl").trim().takeIf { it.isNotEmpty() }
                }
            }
        }

        val id = resolvedId ?: return@coroutineScope ItunesBundle(null, null, null, null, null, emptyList(), emptyList(), emptyList())

        val songsJob = async(Dispatchers.IO) { fetchItunesArtistSongs(id) }
        val releasesJob = async(Dispatchers.IO) { fetchItunesArtistReleases(id) }
        val portraitJob = async(Dispatchers.IO) {
            if (needOgPortrait && !artistLinkUrl.isNullOrBlank()) fetchAppleMusicOgPortrait(artistLinkUrl) else null
        }

        val songs = songsJob.await()
        val (albums, singles) = releasesJob.await()
        val ogPortrait = portraitJob.await()

        ItunesBundle(
            id = id,
            name = resolvedName ?: songs.firstOrNull()?.artist ?: albums.firstOrNull()?.artist,
            genre = genre ?: albums.firstOrNull()?.genre ?: singles.firstOrNull()?.genre,
            artistLinkUrl = artistLinkUrl,
            portraitUrl = ogPortrait,
            songs = songs,
            albums = albums,
            singles = singles
        )
    }

    private fun fetchAppleMusicOgPortrait(artistLinkUrl: String): String? = runCatching {
        val req = Request.Builder()
            .url(artistLinkUrl)
            .get()
            .header("User-Agent", USER_AGENT)
            .header("Accept", "text/html,application/xhtml+xml")
            .build()
        val html = httpClient.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) return@use ""
            resp.body?.string().orEmpty().take(120_000)
        }
        if (html.isBlank()) return@runCatching null
        val ogUrl = OG_IMAGE_PROP_FIRST.find(html)?.groupValues?.getOrNull(1)
            ?: OG_IMAGE_CONTENT_FIRST.find(html)?.groupValues?.getOrNull(1)
            ?: return@runCatching null
        if (ArtworkUrlUpgrader.isPlaceholderPortrait(ogUrl)) return@runCatching null
        ArtworkUrlUpgrader.upgrade(ogUrl, ArtworkTier.HERO, isArtistPortrait = true)
    }.getOrNull()

    private fun fetchItunesArtistSongs(artistId: String): List<NativeTrackItem> {
        val numericId = artistId.toLongOrNull() ?: return emptyList()
        val obj = getJson("https://itunes.apple.com/lookup?id=$artistId&entity=song&limit=30") ?: return emptyList()
        val arr = obj.optJSONArray("results") ?: return emptyList()
        return buildList {
            for (i in 0 until arr.length()) {
                val r = arr.optJSONObject(i) ?: continue
                if (r.optString("wrapperType") != "track") continue
                // Strict artistId verification to eliminate wrong-artist pollution
                if (r.optLong("artistId", -1L) != numericId) continue
                val tid = r.optLong("trackId", 0L)
                if (tid <= 0L) continue
                val title = r.optString("trackName").trim()
                if (title.isEmpty() || isSpamTitle(title)) continue
                val art = ArtworkUrlUpgrader.upgrade(r.optString("artworkUrl100"), ArtworkTier.CARD)
                add(
                    NativeTrackItem(
                        canonicalId = "itunes:$tid",
                        title = title,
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

    private fun fetchItunesArtistReleases(artistId: String): Pair<List<NativeAlbumItem>, List<NativeAlbumItem>> {
        val numericId = artistId.toLongOrNull() ?: return emptyList<NativeAlbumItem>() to emptyList()
        val obj = getJson("https://itunes.apple.com/lookup?id=$artistId&entity=album&limit=60") ?: return emptyList<NativeAlbumItem>() to emptyList()
        val arr = obj.optJSONArray("results") ?: return emptyList<NativeAlbumItem>() to emptyList()
        val albums = mutableListOf<NativeAlbumItem>()
        val singles = mutableListOf<NativeAlbumItem>()
        for (i in 0 until arr.length()) {
            val r = arr.optJSONObject(i) ?: continue
            if (r.optString("wrapperType") != "collection") continue
            // Strict artistId verification to eliminate compilation / wrong-artist pollution
            if (r.optLong("artistId", -1L) != numericId) continue
            val cid = r.optLong("collectionId", 0L)
            if (cid <= 0L) continue
            val title = r.optString("collectionName").trim()
            if (title.isEmpty() || isSpamTitle(title)) continue
            val artistName = r.optString("artistName").trim()
            if (isSpamTitle(artistName)) continue
            val count = r.optInt("trackCount", 0)
            val low = title.lowercase(Locale.US)
            val isSingleOrEp = low.contains(" - single") || low.contains(" - ep") || count < 6
            val item = NativeAlbumItem(
                id = "itunes_alb:$cid",
                collectionId = cid.toString(),
                title = title,
                artist = artistName,
                releaseDate = r.optString("releaseDate"),
                genre = r.optString("primaryGenreName").takeIf { it.isNotBlank() },
                artworkUrl = ArtworkUrlUpgrader.upgrade(r.optString("artworkUrl100"), ArtworkTier.CARD),
                trackCount = count
            )
            if (isSingleOrEp) singles.add(item) else albums.add(item)
        }
        return albums to singles
    }

    private suspend fun resolveYouTubeArtistChannel(artistName: String): YouTubeBundle = runCatching {
        OnDeviceYouTubeExtractor.ensureInitialized()
        val targetNorm = normalizeKey(artistName)

        val matchedChannel = OnDeviceYouTubeExtractor.newPipeSemaphore.withPermit {
            val filtersToTry = listOf(
                listOf(YoutubeSearchQueryHandlerFactory.MUSIC_ARTISTS),
                listOf(YoutubeSearchQueryHandlerFactory.CHANNELS)
            )
            var found: ChannelInfoItem? = null
            for (filter in filtersToTry) {
                val search = runCatching {
                    val ex = ServiceList.YouTube.getSearchExtractor(artistName, filter, "")
                    ex.fetchPage()
                    ex
                }.getOrNull() ?: continue
                val channels = search.initialPage.items.filterIsInstance<ChannelInfoItem>()
                val scored = channels.mapNotNull { ch ->
                    val rawName = ch.name.orEmpty().trim()
                    val cleanChName = rawName.removeSuffix(" - Topic").trim()
                    if (isSpamTitle(rawName)) return@mapNotNull null
                    val exact = isExactOrTightNameMatch(cleanChName, artistName)
                    val contains = normalizeKey(cleanChName).contains(targetNorm) && targetNorm.length >= 4
                    if (!exact && !contains) return@mapNotNull null
                    val score = (if (exact) 1_000_000L else 100_000L) +
                        (if (ch.isVerified) 250_000L else 0L) +
                        (if (rawName.endsWith(" - Topic")) 200_000L else 0L) +
                        ch.subscriberCount.coerceAtLeast(0L).coerceAtMost(200_000L)
                    ch to score
                }.sortedByDescending { it.second }
                if (scored.isNotEmpty()) {
                    found = scored.first().first
                    break
                }
            }
            found
        } ?: return@runCatching YouTubeBundle(null, null, 0L, emptyList())

        val channelData = OnDeviceYouTubeExtractor.newPipeSemaphore.withPermit {
            val info = ChannelInfo.getInfo(ServiceList.YouTube, matchedChannel.url)
            val rawBanner = info.banners.maxByOrNull { it.width }?.url
            val rawAvatar = info.avatars.maxByOrNull { it.width }?.url
            val portrait = ArtworkUrlUpgrader.upgrade(
                rawBanner?.takeIf { it.isNotBlank() } ?: rawAvatar,
                ArtworkTier.HERO,
                isArtistPortrait = true
            )
            val preferredTab = info.tabs.firstOrNull { tab ->
                tab.contentFilters.any { it.equals(ChannelTabs.TRACKS, true) }
            } ?: info.tabs.firstOrNull { tab ->
                tab.contentFilters.any { it.equals(ChannelTabs.VIDEOS, true) }
            }
            val streams = if (preferredTab != null) {
                runCatching {
                    ChannelTabInfo.getInfo(ServiceList.YouTube, preferredTab)
                        .relatedItems
                        .filterIsInstance<StreamInfoItem>()
                }.getOrDefault(emptyList())
            } else {
                emptyList()
            }
            Triple(info, portrait, streams)
        }

        val (info, portrait, streams) = channelData
        val cleanChannelName = info.name.orEmpty().removeSuffix(" - Topic").trim().ifBlank { artistName }
        val filteredSongs = streams
            .filter { it.duration in 90L..480L }
            .filterNot { isSpamTitle(it.name.orEmpty()) }
            .take(20)
            .mapNotNull { item ->
                val vid = YT_VIDEO_ID_REGEX.find(item.url.orEmpty())?.groupValues?.getOrNull(1)
                    ?: return@mapNotNull null
                val rawThumb = item.thumbnails.maxByOrNull { it.width }?.url
                NativeTrackItem(
                    canonicalId = "yt:$vid",
                    title = item.name.orEmpty().ifBlank { "Untitled" },
                    artist = item.uploaderName.orEmpty().removeSuffix(" - Topic").ifBlank { cleanChannelName },
                    album = "Single",
                    artworkUrl = ArtworkUrlUpgrader.upgrade(rawThumb, ArtworkTier.CARD),
                    durationMs = item.duration * 1000L,
                    sourceType = "youtube",
                    matchedVideoId = vid
                )
            }

        YouTubeBundle(
            channelName = cleanChannelName,
            portraitUrl = portrait,
            subscribers = info.subscriberCount.coerceAtLeast(0L),
            songs = filteredSongs
        )
    }.getOrDefault(YouTubeBundle(null, null, 0L, emptyList()))

    private fun mergeAndDedupeReleases(raw: List<NativeAlbumItem>): List<NativeAlbumItem> {
        val byKey = linkedMapOf<String, NativeAlbumItem>()
        for (item in raw) {
            if (isSpamTitle(item.title) || isSpamTitle(item.artist)) continue
            val key = normalizeReleaseBaseTitle(item.title)
            if (key.isEmpty()) continue
            val existing = byKey[key]
            if (existing == null) {
                byKey[key] = item
            } else {
                val itemDate = parseReleaseDate(item.releaseDate)
                val existingDate = parseReleaseDate(existing.releaseDate)
                val betterArt = when {
                    existing.artworkUrl.isNullOrBlank() -> item.artworkUrl
                    item.artworkUrl.isNullOrBlank() -> existing.artworkUrl
                    item.artworkUrl.contains("1400x1400") || item.artworkUrl.contains("1000x1000") -> item.artworkUrl
                    else -> existing.artworkUrl
                }
                val betterDate = when {
                    existingDate == null && itemDate != null -> item.releaseDate
                    existingDate != null && itemDate != null && existing.releaseDate.length < item.releaseDate.length -> item.releaseDate
                    else -> existing.releaseDate
                }
                val preferItem = !existing.title.lowercase(Locale.US).contains("deluxe") &&
                    item.title.lowercase(Locale.US).contains("deluxe")
                byKey[key] = if (preferItem) {
                    existing.copy(artworkUrl = betterArt, releaseDate = betterDate)
                } else {
                    existing.copy(
                        artworkUrl = betterArt,
                        releaseDate = betterDate,
                        trackCount = maxOf(existing.trackCount, item.trackCount)
                    )
                }
            }
        }
        return byKey.values.sortedByDescending { parseReleaseDate(it.releaseDate) ?: LocalDate.MIN }
    }

    /** Lightweight release check for periodic WorkManager radar. */
    suspend fun fetchLatestReleaseForFollowedArtist(artist: FollowedArtistEntity): ArtistNewReleaseEntity? =
        withContext(Dispatchers.IO) {
            val detail = fetchArtistDetail(
                context = null,
                artistName = artist.name,
                deezerArtistId = artist.artistId.removePrefix("dz:").takeIf { artist.artistId.startsWith("dz:") },
                forceRefresh = true
            )
            val newest = detail.latestRelease ?: return@withContext null
            if (!isWithinLatestWindow(newest.releaseDate)) return@withContext null
            if (artist.latestReleaseId == newest.collectionId) return@withContext null
            ArtistNewReleaseEntity(
                releaseId = "${artist.artistId}:${newest.collectionId}",
                artistId = artist.artistId,
                artistName = artist.name,
                title = newest.title,
                artworkUrl = ArtworkUrlUpgrader.upgrade(newest.artworkUrl, ArtworkTier.CARD),
                releaseDate = newest.releaseDate.take(10),
                releaseType = if (newest.trackCount >= 6) "Album" else "Single",
                collectionId = newest.collectionId,
                discoveredAt = System.currentTimeMillis()
            )
        }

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
                if (name.isEmpty() || isSpamTitle(name) || isExactOrTightNameMatch(name, artistName)) continue
                add(SimilarArtistItem(artistId = id, name = name, artworkUrl = null))
            }
        }
    }

    private fun getJson(url: String, client: okhttp3.OkHttpClient = httpClient): JSONObject? = runCatching {
        val req = Request.Builder()
            .url(url)
            .get()
            .header("Accept", "application/json")
            .header("User-Agent", "SONORA/1.1.0 (Android)")
            .build()
        client.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) return@use null
            val body = resp.body?.string().orEmpty()
            if (body.isBlank()) null else JSONObject(body)
        }
    }.getOrNull()

    private fun formatFanCount(fans: Long): String = when {
        fans >= 1_000_000L -> String.format(Locale.US, "%.1fM", fans / 1_000_000.0)
        fans >= 1_000L -> String.format(Locale.US, "%dK", fans / 1_000L)
        else -> fans.toString()
    }

    private fun diskCacheFile(context: Context, key: String): File {
        val dir = File(context.applicationContext.cacheDir, DISK_CACHE_DIR).apply { mkdirs() }
        val sha = MessageDigest.getInstance("SHA-1").digest(key.toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it) }
        return File(dir, "$sha.json")
    }

    private fun readDiskCache(context: Context, key: String, nowMs: Long): ArtistDetailResult? = runCatching {
        val f = diskCacheFile(context, key)
        if (!f.exists()) return@runCatching null
        val obj = JSONObject(f.readText(Charsets.UTF_8))
        val fetchedAt = obj.optLong("fetchedAtMs", 0L)
        if (nowMs - fetchedAt >= CACHE_TTL_MS) return@runCatching null
        fun parseAlbum(o: JSONObject?) = o?.let {
            NativeAlbumItem(
                id = it.optString("id"),
                collectionId = it.optString("collectionId"),
                title = it.optString("title"),
                artist = it.optString("artist"),
                releaseDate = it.optString("releaseDate"),
                genre = it.optString("genre").takeIf { g -> g.isNotBlank() && g != "null" },
                artworkUrl = it.optString("artworkUrl").takeIf { u -> u.isNotBlank() && u != "null" },
                trackCount = it.optInt("trackCount", 0)
            )
        }
        fun parseAlbums(arr: JSONArray?) = buildList {
            if (arr != null) for (i in 0 until arr.length()) parseAlbum(arr.optJSONObject(i))?.let(::add)
        }
        val songsArr = obj.optJSONArray("topSongs")
        val songs = buildList {
            if (songsArr != null) {
                for (i in 0 until songsArr.length()) {
                    val s = songsArr.optJSONObject(i) ?: continue
                    add(
                        NativeTrackItem(
                            canonicalId = s.optString("canonicalId"),
                            title = s.optString("title"),
                            artist = s.optString("artist"),
                            album = s.optString("album"),
                            artworkUrl = s.optString("artworkUrl").takeIf { u -> u.isNotBlank() && u != "null" },
                            durationMs = s.optLong("durationMs", 0L),
                            collectionId = s.optString("collectionId").takeIf { c -> c.isNotBlank() && c != "null" },
                            sourceType = s.optString("sourceType", "catalog"),
                            matchedVideoId = s.optString("matchedVideoId").takeIf { v -> v.isNotBlank() && v != "null" },
                            trackNumber = s.optInt("trackNumber", 0)
                        )
                    )
                }
            }
        }
        val simArr = obj.optJSONArray("similarArtists")
        val sim = buildList {
            if (simArr != null) {
                for (i in 0 until simArr.length()) {
                    val s = simArr.optJSONObject(i) ?: continue
                    add(
                        SimilarArtistItem(
                            artistId = s.optString("artistId"),
                            name = s.optString("name"),
                            artworkUrl = s.optString("artworkUrl").takeIf { u -> u.isNotBlank() && u != "null" },
                            deezerArtistId = s.optString("deezerArtistId").takeIf { d -> d.isNotBlank() && d != "null" }
                        )
                    )
                }
            }
        }
        ArtistDetailResult(
            ok = obj.optBoolean("ok", true),
            artistId = obj.optString("artistId"),
            name = obj.optString("name"),
            artworkUrl = obj.optString("artworkUrl").takeIf { u -> u.isNotBlank() && u != "null" },
            genre = obj.optString("genre").takeIf { g -> g.isNotBlank() && g != "null" },
            latestRelease = parseAlbum(obj.optJSONObject("latestRelease")),
            topSongs = songs,
            albums = parseAlbums(obj.optJSONArray("albums")),
            singles = parseAlbums(obj.optJSONArray("singles")),
            similarArtists = sim,
            deezerArtistId = obj.optString("deezerArtistId").takeIf { d -> d.isNotBlank() && d != "null" },
            subtitle = obj.optString("subtitle").takeIf { s -> s.isNotBlank() && s != "null" },
            sourceTag = obj.optString("sourceTag").takeIf { s -> s.isNotBlank() && s != "null" },
            isFallbackArtwork = obj.optBoolean("isFallbackArtwork", false)
        )
    }.getOrNull()

    private fun writeDiskCache(context: Context, key: String, result: ArtistDetailResult, fetchedAtMs: Long) {
        runCatching {
            fun albumJson(a: NativeAlbumItem) = JSONObject().apply {
                put("id", a.id)
                put("collectionId", a.collectionId)
                put("title", a.title)
                put("artist", a.artist)
                put("releaseDate", a.releaseDate)
                put("genre", a.genre ?: JSONObject.NULL)
                put("artworkUrl", a.artworkUrl ?: JSONObject.NULL)
                put("trackCount", a.trackCount)
            }
            val payload = JSONObject().apply {
                put("fetchedAtMs", fetchedAtMs)
                put("ok", result.ok)
                put("artistId", result.artistId)
                put("name", result.name)
                put("artworkUrl", result.artworkUrl ?: JSONObject.NULL)
                put("genre", result.genre ?: JSONObject.NULL)
                put("deezerArtistId", result.deezerArtistId ?: JSONObject.NULL)
                put("subtitle", result.subtitle ?: JSONObject.NULL)
                put("sourceTag", result.sourceTag ?: JSONObject.NULL)
                put("isFallbackArtwork", result.isFallbackArtwork)
                put("latestRelease", result.latestRelease?.let(::albumJson) ?: JSONObject.NULL)
                put("topSongs", JSONArray().apply {
                    result.topSongs.forEach { t ->
                        put(JSONObject().apply {
                            put("canonicalId", t.canonicalId)
                            put("title", t.title)
                            put("artist", t.artist)
                            put("album", t.album)
                            put("artworkUrl", t.artworkUrl ?: JSONObject.NULL)
                            put("durationMs", t.durationMs)
                            put("collectionId", t.collectionId ?: JSONObject.NULL)
                            put("sourceType", t.sourceType)
                            put("matchedVideoId", t.matchedVideoId ?: JSONObject.NULL)
                            put("trackNumber", t.trackNumber)
                        })
                    }
                })
                put("albums", JSONArray().apply { result.albums.forEach { put(albumJson(it)) } })
                put("singles", JSONArray().apply { result.singles.forEach { put(albumJson(it)) } })
                put("similarArtists", JSONArray().apply {
                    result.similarArtists.forEach { s ->
                        put(JSONObject().apply {
                            put("artistId", s.artistId)
                            put("name", s.name)
                            put("artworkUrl", s.artworkUrl ?: JSONObject.NULL)
                            put("deezerArtistId", s.deezerArtistId ?: JSONObject.NULL)
                        })
                    }
                })
            }
            diskCacheFile(context, key).writeText(payload.toString(), Charsets.UTF_8)
        }
    }
}
