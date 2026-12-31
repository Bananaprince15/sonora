package app.sonora.desktop

import android.content.Context
import android.util.Log
import app.sonora.desktop.db.LikedSongEntity
import app.sonora.desktop.db.PlaylistEntity
import app.sonora.desktop.db.PlaylistTrackEntity
import app.sonora.desktop.db.SonoraDatabase
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.util.Locale
import java.util.concurrent.atomic.AtomicInteger

data class SpotifyParsedTrack(
    val canonicalId: String,
    val spotifyTrackId: String?,
    val title: String,
    val artist: String,
    val album: String,
    val durationMs: Long,
    val artworkUrl: String?
)

data class SpotifyImportPreview(
    val ok: Boolean,
    val kind: String,
    val sourceUrl: String,
    val name: String,
    val artworkUrl: String?,
    val tracks: List<SpotifyParsedTrack>,
    val truncatedAt100: Boolean = false,
    val error: String? = null
) {
    fun toJson(requestId: String): String = JSONObject().apply {
        put("requestId", requestId)
        put("ok", ok)
        put("kind", kind)
        put("sourceUrl", sourceUrl)
        put("name", name)
        put("artworkUrl", artworkUrl ?: JSONObject.NULL)
        put("truncatedAt100", truncatedAt100)
        put("error", error ?: JSONObject.NULL)
        put("count", tracks.size)
        val arr = JSONArray()
        for (t in tracks) {
            arr.put(JSONObject().apply {
                put("canonicalId", t.canonicalId)
                put("spotifyTrackId", t.spotifyTrackId ?: JSONObject.NULL)
                put("title", t.title)
                put("artist", t.artist)
                put("album", t.album)
                put("durationMs", t.durationMs)
                put("artworkUrl", t.artworkUrl ?: JSONObject.NULL)
            })
        }
        put("tracks", arr)
    }.toString()
}

/**
 * Keyless Spotify playlist/album/track importer supporting:
 * 1) Public Spotify links & short share URLs via embed `__NEXT_DATA__` JSON (zero API keys)
 * 2) Unlimited RFC-4180 CSV (Exportify / Spotify format) & plain-text `Artist - Title` lists
 * 3) Fast non-blocking Room inserts with on-demand NewPipe playback + max-3-concurrent iTunes art enrichment
 */
object SpotifyImporter {
    private const val TAG = "SpotifyImporter"
    private const val CHROME_UA =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

    private val NEXT_DATA_REGEX = Regex(
        """<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)</script>""",
        setOf(RegexOption.IGNORE_CASE)
    )
    private val SPOTIFY_URI_REGEX = Regex(
        """^spotify:(?:user:[^:]+:)?(playlist|album|track):([A-Za-z0-9]+)""",
        RegexOption.IGNORE_CASE
    )
    private val SPOTIFY_URL_REGEX = Regex(
        """(?:open\.spotify\.com/(?:intl-[a-zA-Z-]+/)?)(playlist|album|track)/([A-Za-z0-9]+)""",
        RegexOption.IGNORE_CASE
    )
    private val SHORT_HOST_REGEX = Regex(
        """^https?://(?:spotify\.link|spoti\.fi|spotify\.app\.link)/""",
        RegexOption.IGNORE_CASE
    )
    private val LEADING_INDEX_REGEX = Regex("""^\s*\d+[.)\]]\s+""")
    private val artworkSemaphore = Semaphore(permits = 3)

    private fun client() = SonoraHttpClient.withTimeouts(
        connectSec = 10,
        readSec = 15,
        writeSec = 10,
        callSec = 20
    )

    private fun normalizeSpaces(raw: String): String =
        raw.replace('\u00A0', ' ').replace(Regex("\\s+"), " ").trim()

    private fun stableSlugId(title: String, artist: String): String {
        val digest = MessageDigest.getInstance("SHA-1")
            .digest("${title.lowercase(Locale.US)}|${artist.lowercase(Locale.US)}".toByteArray(StandardCharsets.UTF_8))
        val hex = digest.take(8).joinToString("") { "%02x".format(it) }
        return "sp:$hex"
    }

    private fun extractSpotifyIdFromUri(uri: String?): String? {
        if (uri.isNullOrBlank()) return null
        val match = SPOTIFY_URI_REGEX.find(uri.trim())
        if (match != null && match.groupValues[1].equals("track", ignoreCase = true)) {
            return match.groupValues[2]
        }
        val urlMatch = SPOTIFY_URL_REGEX.find(uri.trim())
        if (urlMatch != null && urlMatch.groupValues[1].equals("track", ignoreCase = true)) {
            return urlMatch.groupValues[2]
        }
        return null
    }

    private fun extractKindAndId(urlOrUri: String): Pair<String, String>? {
        val trimmed = urlOrUri.trim()
        SPOTIFY_URI_REGEX.find(trimmed)?.let { m ->
            return m.groupValues[1].lowercase(Locale.US) to m.groupValues[2]
        }
        val cleanNoQuery = trimmed.substringBefore('?').substringBefore('#')
        SPOTIFY_URL_REGEX.find(cleanNoQuery)?.let { m ->
            return m.groupValues[1].lowercase(Locale.US) to m.groupValues[2]
        }
        return null
    }

    private fun resolveShortUrlIfNeeded(rawUrl: String): String {
        if (!SHORT_HOST_REGEX.containsMatchIn(rawUrl)) return rawUrl
        return try {
            val req = Request.Builder()
                .url(rawUrl)
                .header("User-Agent", CHROME_UA)
                .get()
                .build()
            client().newCall(req).execute().use { resp ->
                resp.request.url.toString()
            }
        } catch (err: Throwable) {
            Log.w(TAG, "Short Spotify link redirect resolution failed: ${err.message}")
            rawUrl
        }
    }

    private fun pickBestCoverArt(entity: JSONObject): String? {
        val coverSources = entity.optJSONObject("coverArt")?.optJSONArray("sources")
        if (coverSources != null && coverSources.length() > 0) {
            var bestUrl: String? = null
            var bestWidth = -1
            for (i in 0 until coverSources.length()) {
                val src = coverSources.optJSONObject(i) ?: continue
                val url = src.optString("url", "").trim()
                val width = src.optInt("width", 0)
                if (url.isNotEmpty() && width >= bestWidth) {
                    bestWidth = width
                    bestUrl = url
                }
            }
            if (!bestUrl.isNullOrBlank()) return bestUrl
        }

        val visualSources = entity.optJSONObject("visualIdentity")?.optJSONArray("image")
        if (visualSources != null && visualSources.length() > 0) {
            var bestUrl: String? = null
            var bestWidth = -1
            for (i in 0 until visualSources.length()) {
                val src = visualSources.optJSONObject(i) ?: continue
                val url = src.optString("url", "").trim()
                val width = src.optInt("maxWidth", src.optInt("width", 0))
                if (url.isNotEmpty() && width >= bestWidth) {
                    bestWidth = width
                    bestUrl = url
                }
            }
            if (!bestUrl.isNullOrBlank()) return bestUrl
        }
        return null
    }

    private fun fetchOEmbedThumbnail(canonicalUrl: String): String? {
        return try {
            val encoded = URLEncoder.encode(canonicalUrl, StandardCharsets.UTF_8.name())
            val req = Request.Builder()
                .url("https://open.spotify.com/oembed?url=$encoded")
                .header("User-Agent", CHROME_UA)
                .get()
                .build()
            client().newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return null
                val body = resp.body?.string() ?: return null
                val json = JSONObject(body)
                json.optString("thumbnail_url", "").trim().takeIf { it.isNotEmpty() }
            }
        } catch (_: Throwable) {
            null
        }
    }

    suspend fun importFromLink(rawInput: String): SpotifyImportPreview = withContext(Dispatchers.IO) {
        val cleanedInput = rawInput.trim()
        if (cleanedInput.isEmpty()) {
            return@withContext SpotifyImportPreview(
                ok = false, kind = "unknown", sourceUrl = "", name = "",
                artworkUrl = null, tracks = emptyList(),
                error = "Paste a Spotify playlist, album, or track link first."
            )
        }

        val resolvedUrl = resolveShortUrlIfNeeded(cleanedInput)
        val parsedRef = extractKindAndId(resolvedUrl) ?: return@withContext SpotifyImportPreview(
            ok = false, kind = "unknown", sourceUrl = cleanedInput, name = "",
            artworkUrl = null, tracks = emptyList(),
            error = "That doesn't look like a valid Spotify playlist, album, or track link."
        )

        val (kind, spotifyId) = parsedRef
        val canonicalUrl = "https://open.spotify.com/$kind/$spotifyId"
        val embedUrl = "https://open.spotify.com/embed/$kind/$spotifyId"

        try {
            val req = Request.Builder()
                .url(embedUrl)
                .header("User-Agent", CHROME_UA)
                .header("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")
                .header("Accept-Language", "en-US,en;q=0.9")
                .get()
                .build()

            val html = client().newCall(req).execute().use { resp ->
                if (resp.code == 404 || resp.code == 403) {
                    return@withContext SpotifyImportPreview(
                        ok = false, kind = kind, sourceUrl = canonicalUrl, name = "",
                        artworkUrl = null, tracks = emptyList(),
                        error = "This Spotify $kind is private or unavailable. Make it public or use CSV Import."
                    )
                }
                if (!resp.isSuccessful) {
                    return@withContext SpotifyImportPreview(
                        ok = false, kind = kind, sourceUrl = canonicalUrl, name = "",
                        artworkUrl = null, tracks = emptyList(),
                        error = "Spotify returned HTTP ${resp.code}. Try again or use CSV Import."
                    )
                }
                resp.body?.string().orEmpty()
            }

            val nextDataMatch = NEXT_DATA_REGEX.find(html) ?: return@withContext SpotifyImportPreview(
                ok = false, kind = kind, sourceUrl = canonicalUrl, name = "",
                artworkUrl = null, tracks = emptyList(),
                error = "Could not read playlist metadata from Spotify. Try CSV Import instead."
            )

            val root = JSONObject(nextDataMatch.groupValues[1])
            val dataObj = root.optJSONObject("props")
                ?.optJSONObject("pageProps")
                ?.optJSONObject("state")
                ?.optJSONObject("data")
            val entity = dataObj?.optJSONObject("entity")
                ?: dataObj?.optJSONObject("defaultAudioFileObject")
                ?: return@withContext SpotifyImportPreview(
                    ok = false, kind = kind, sourceUrl = canonicalUrl, name = "",
                    artworkUrl = null, tracks = emptyList(),
                    error = "Spotify playlist appears empty or private. Try CSV Import instead."
                )

            val collectionName = normalizeSpaces(
                entity.optString("name").ifBlank { entity.optString("title", "Imported Playlist") }
            ).ifBlank { "Imported Playlist" }

            var artworkUrl = pickBestCoverArt(entity)
            if (artworkUrl.isNullOrBlank()) {
                artworkUrl = fetchOEmbedThumbnail(canonicalUrl)
            }

            val tracks = mutableListOf<SpotifyParsedTrack>()
            val seenIds = mutableSetOf<String>()

            val trackList = entity.optJSONArray("trackList")
                ?: entity.optJSONObject("tracks")?.optJSONArray("items")

            if (kind == "track" && (trackList == null || trackList.length() == 0)) {
                val trackTitle = normalizeSpaces(entity.optString("name").ifBlank { entity.optString("title", "") })
                val artistsArr = entity.optJSONArray("artists")
                val artistNames = if (artistsArr != null && artistsArr.length() > 0) {
                    (0 until artistsArr.length())
                        .mapNotNull { artistsArr.optJSONObject(it)?.optString("name")?.let(::normalizeSpaces) }
                        .filter { it.isNotEmpty() }
                        .joinToString(", ")
                } else {
                    normalizeSpaces(entity.optString("subtitle", ""))
                }.ifBlank { "Unknown Artist" }
                val durMs = entity.optLong("duration", entity.optLong("duration_ms", 0L)).coerceAtLeast(0L)
                val spId = extractSpotifyIdFromUri(entity.optString("uri")) ?: spotifyId
                if (trackTitle.isNotEmpty()) {
                    tracks.add(
                        SpotifyParsedTrack(
                            canonicalId = "sp:$spId",
                            spotifyTrackId = spId,
                            title = trackTitle,
                            artist = artistNames,
                            album = "Single",
                            durationMs = durMs,
                            artworkUrl = artworkUrl
                        )
                    )
                }
            } else if (trackList != null) {
                for (i in 0 until trackList.length()) {
                    val rawItem = trackList.optJSONObject(i) ?: continue
                    val item = rawItem.optJSONObject("track") ?: rawItem
                    val title = normalizeSpaces(
                        item.optString("title").ifBlank { item.optString("name", "") }
                    )
                    if (title.isEmpty()) continue

                    val artist = run {
                        val sub = normalizeSpaces(item.optString("subtitle", ""))
                        if (sub.isNotEmpty()) return@run sub
                        val arr = item.optJSONArray("artists")
                        if (arr != null && arr.length() > 0) {
                            val joined = (0 until arr.length())
                                .mapNotNull { arr.optJSONObject(it)?.optString("name")?.let(::normalizeSpaces) }
                                .filter { it.isNotEmpty() }
                                .joinToString(", ")
                            if (joined.isNotEmpty()) return@run joined
                        }
                        "Unknown Artist"
                    }

                    val durMs = item.optLong("duration", item.optLong("duration_ms", 0L)).coerceAtLeast(0L)
                    val spId = extractSpotifyIdFromUri(item.optString("uri"))
                    val canonicalId = if (!spId.isNullOrBlank()) "sp:$spId" else stableSlugId(title, artist)
                    if (!seenIds.add(canonicalId)) continue

                    val itemAlbum = if (kind == "album") collectionName else {
                        normalizeSpaces(item.optJSONObject("album")?.optString("name").orEmpty()).ifBlank { "Single" }
                    }
                    tracks.add(
                        SpotifyParsedTrack(
                            canonicalId = canonicalId,
                            spotifyTrackId = spId,
                            title = title,
                            artist = artist,
                            album = itemAlbum,
                            durationMs = durMs,
                            artworkUrl = if (kind == "album") artworkUrl else null
                        )
                    )
                }
            }

            if (tracks.isEmpty()) {
                return@withContext SpotifyImportPreview(
                    ok = false, kind = kind, sourceUrl = canonicalUrl, name = collectionName,
                    artworkUrl = artworkUrl, tracks = emptyList(),
                    error = "No playable tracks found in this Spotify $kind. It may be private or region-locked — try CSV Import."
                )
            }

            SpotifyImportPreview(
                ok = true,
                kind = kind,
                sourceUrl = canonicalUrl,
                name = collectionName,
                artworkUrl = artworkUrl,
                tracks = tracks,
                truncatedAt100 = (kind == "playlist" && tracks.size == 100)
            )
        } catch (err: Throwable) {
            Log.e(TAG, "importFromLink failed: ${err.message}", err)
            SpotifyImportPreview(
                ok = false, kind = kind, sourceUrl = canonicalUrl, name = "",
                artworkUrl = null, tracks = emptyList(),
                error = "Could not reach Spotify (${err.localizedMessage ?: "network error"}). Check connection or use CSV Import."
            )
        }
    }

    /** RFC-4180 CSV parser supporting quoted fields containing commas, escaped quotes (""), and CRLF. */
    fun parseRfc4180Csv(input: String): List<List<String>> {
        val cleaned = input.removePrefix("\uFEFF")
        val rows = mutableListOf<List<String>>()
        var row = mutableListOf<String>()
        val field = StringBuilder()
        var inQuotes = false
        var i = 0
        val len = cleaned.length

        while (i < len) {
            val ch = cleaned[i]
            if (inQuotes) {
                if (ch == '"') {
                    if (i + 1 < len && cleaned[i + 1] == '"') {
                        field.append('"')
                        i += 1
                    } else {
                        inQuotes = false
                    }
                } else {
                    field.append(ch)
                }
            } else {
                when (ch) {
                    '"' -> inQuotes = true
                    ',' -> {
                        row.add(field.toString())
                        field.setLength(0)
                    }
                    '\r' -> {
                        row.add(field.toString())
                        field.setLength(0)
                        if (row.any { it.isNotBlank() }) rows.add(row)
                        row = mutableListOf()
                        if (i + 1 < len && cleaned[i + 1] == '\n') i += 1
                    }
                    '\n' -> {
                        row.add(field.toString())
                        field.setLength(0)
                        if (row.any { it.isNotBlank() }) rows.add(row)
                        row = mutableListOf()
                    }
                    else -> field.append(ch)
                }
            }
            i += 1
        }
        if (field.isNotEmpty() || row.isNotEmpty()) {
            row.add(field.toString())
            if (row.any { it.isNotBlank() }) rows.add(row)
        }
        return rows
    }

    private fun parseDurationMs(raw: String?): Long {
        if (raw.isNullOrBlank()) return 0L
        val trimmed = raw.trim()
        trimmed.toLongOrNull()?.let { return it.coerceAtLeast(0L) }
        val parts = trimmed.split(':').mapNotNull { it.trim().toLongOrNull() }
        return when (parts.size) {
            2 -> (parts[0] * 60L + parts[1]) * 1000L
            3 -> (parts[0] * 3600L + parts[1] * 60L + parts[2]) * 1000L
            else -> 0L
        }
    }

    fun parseCsvOrText(rawContent: String, suggestedName: String = "Imported Playlist"): SpotifyImportPreview {
        val cleaned = rawContent.removePrefix("\uFEFF").trim()
        if (cleaned.isEmpty()) {
            return SpotifyImportPreview(
                ok = false, kind = "csv", sourceUrl = "", name = suggestedName,
                artworkUrl = null, tracks = emptyList(),
                error = "The selected file or text is empty."
            )
        }

        val cleanName = suggestedName
            .removeSuffix(".csv")
            .removeSuffix(".txt")
            .replace('_', ' ')
            .trim()
            .ifBlank { "Imported Playlist" }

        val csvRows = parseRfc4180Csv(cleaned)
        val header = csvRows.firstOrNull()?.map { normalizeSpaces(it).lowercase(Locale.US) } ?: emptyList()

        val titleIdx = header.indexOfFirst { it in setOf("track name", "title", "song", "name", "track") }
        val artistIdx = header.indexOfFirst { it in setOf("artist name(s)", "artist", "artists", "artist name") }
        val albumIdx = header.indexOfFirst { it in setOf("album name", "album") }
        val durIdx = header.indexOfFirst { it in setOf("duration (ms)", "duration_ms", "duration") }
        val uriIdx = header.indexOfFirst { it in setOf("track uri", "spotify uri", "uri") }

        val tracks = mutableListOf<SpotifyParsedTrack>()
        val seen = mutableSetOf<String>()

        if (titleIdx >= 0 && csvRows.size > 1) {
            for (r in 1 until csvRows.size) {
                val cols = csvRows[r]
                val title = normalizeSpaces(cols.getOrNull(titleIdx).orEmpty())
                if (title.isEmpty()) continue
                val artistRaw = if (artistIdx >= 0) cols.getOrNull(artistIdx).orEmpty() else ""
                val artist = normalizeSpaces(artistRaw.replace(";", ", ")).ifBlank { "Unknown Artist" }
                val album = if (albumIdx >= 0) normalizeSpaces(cols.getOrNull(albumIdx).orEmpty()).ifBlank { "Single" } else "Single"
                val durMs = if (durIdx >= 0) parseDurationMs(cols.getOrNull(durIdx)) else 0L
                val spId = if (uriIdx >= 0) extractSpotifyIdFromUri(cols.getOrNull(uriIdx)) else null
                val canonicalId = if (!spId.isNullOrBlank()) "sp:$spId" else stableSlugId(title, artist)
                val dedupeKey = "${title.lowercase(Locale.US)}|${artist.lowercase(Locale.US)}"
                if (!seen.add(canonicalId) || !seen.add(dedupeKey)) continue
                tracks.add(
                    SpotifyParsedTrack(
                        canonicalId = canonicalId,
                        spotifyTrackId = spId,
                        title = title,
                        artist = artist,
                        album = album,
                        durationMs = durMs,
                        artworkUrl = null
                    )
                )
            }
            if (tracks.isNotEmpty()) {
                return SpotifyImportPreview(
                    ok = true,
                    kind = "csv",
                    sourceUrl = "",
                    name = cleanName,
                    artworkUrl = null,
                    tracks = tracks,
                    truncatedAt100 = false
                )
            }
        }

        // Plain-text fallback: "Artist - Title" one per line
        val lines = cleaned.split(Regex("\\r?\\n"))
        for (rawLine in lines) {
            val line = normalizeSpaces(LEADING_INDEX_REGEX.replace(rawLine, ""))
            if (line.isEmpty() || line.startsWith("#")) continue
            val sep = when {
                line.contains(" - ") -> " - "
                line.contains(" — ") -> " — "
                line.contains(" – ") -> " – "
                else -> null
            }
            val artist: String
            val title: String
            if (sep != null) {
                artist = line.substringBefore(sep).trim().ifBlank { "Unknown Artist" }
                title = line.substringAfter(sep).trim()
            } else {
                artist = "Unknown Artist"
                title = line
            }
            if (title.isEmpty()) continue
            val canonicalId = stableSlugId(title, artist)
            val dedupeKey = "${title.lowercase(Locale.US)}|${artist.lowercase(Locale.US)}"
            if (!seen.add(canonicalId) || !seen.add(dedupeKey)) continue
            tracks.add(
                SpotifyParsedTrack(
                    canonicalId = canonicalId,
                    spotifyTrackId = null,
                    title = title,
                    artist = artist,
                    album = "Single",
                    durationMs = 0L,
                    artworkUrl = null
                )
            )
        }

        return if (tracks.isNotEmpty()) {
            SpotifyImportPreview(
                ok = true,
                kind = "text",
                sourceUrl = "",
                name = cleanName,
                artworkUrl = null,
                tracks = tracks,
                truncatedAt100 = false
            )
        } else {
            SpotifyImportPreview(
                ok = false,
                kind = "csv",
                sourceUrl = "",
                name = cleanName,
                artworkUrl = null,
                tracks = emptyList(),
                error = "No tracks recognized. Use Exportify CSV headers or one \"Artist - Title\" per line."
            )
        }
    }

    /** Fast non-blocking Room save (zero eager YouTube stream extraction). */
    suspend fun saveImportedToLibrary(
        context: Context,
        destination: String,
        playlistName: String,
        playlistArtworkUrl: String?,
        sourceUrl: String?,
        tracks: List<SpotifyParsedTrack>,
        onProgress: (saved: Int, total: Int) -> Unit
    ): Pair<String?, Int> = withContext(Dispatchers.IO) {
        val db = SonoraDatabase.getInstance(context.applicationContext)
        val now = System.currentTimeMillis()
        val total = tracks.size
        var saved = 0

        if (destination == "liked") {
            val likedDao = db.likedSongDao()
            val entities = tracks.mapIndexed { idx, t ->
                LikedSongEntity(
                    canonicalId = t.canonicalId,
                    title = t.title.ifBlank { "Untitled" },
                    artist = t.artist.ifBlank { "Unknown Artist" },
                    album = t.album.ifBlank { "Single" },
                    artworkUrl = t.artworkUrl ?: playlistArtworkUrl,
                    durationMs = t.durationMs.coerceAtLeast(0L),
                    collectionId = null,
                    sourceType = "spotify_import",
                    streamRef = "sonora://pending/${t.canonicalId}",
                    likedAt = now - idx
                )
            }
            for (chunk in entities.chunked(250)) {
                likedDao.upsertAll(chunk)
                saved += chunk.size
                onProgress(saved, total)
            }
            null to saved
        } else {
            val plDao = db.playlistDao()
            val playlistId = "pl-sp-$now"
            plDao.upsertPlaylist(
                PlaylistEntity(
                    id = playlistId,
                    name = playlistName.trim().ifBlank { "Imported Playlist" },
                    description = "Imported from Spotify (${tracks.size} tracks)",
                    artworkUrl = playlistArtworkUrl,
                    source = "spotify",
                    sourceUrl = sourceUrl?.takeIf { it.isNotBlank() },
                    createdAt = now,
                    updatedAt = now
                )
            )
            val entities = tracks.mapIndexed { idx, t ->
                PlaylistTrackEntity(
                    playlistId = playlistId,
                    canonicalId = t.canonicalId,
                    title = t.title.ifBlank { "Untitled" },
                    artist = t.artist.ifBlank { "Unknown Artist" },
                    album = t.album.ifBlank { "Single" },
                    artworkUrl = t.artworkUrl ?: playlistArtworkUrl,
                    durationMs = t.durationMs.coerceAtLeast(0L),
                    position = idx,
                    addedAt = now
                )
            }
            for (chunk in entities.chunked(250)) {
                plDao.upsertTracks(chunk)
                saved += chunk.size
                onProgress(saved, total)
            }
            playlistId to saved
        }
    }

    /** Lightweight background artwork enrichment capped at 3 concurrent iTunes Search API requests. */
    suspend fun enrichImportedArtwork(
        context: Context,
        playlistId: String?,
        destination: String,
        tracks: List<SpotifyParsedTrack>,
        onBatchUpdated: () -> Unit
    ) = withContext(Dispatchers.IO) {
        val targets = tracks.filter { it.artworkUrl.isNullOrBlank() }.take(120)
        if (targets.isEmpty()) return@withContext
        val db = SonoraDatabase.getInstance(context.applicationContext)
        val plDao = db.playlistDao()
        val likedDao = db.likedSongDao()
        val updatedCount = AtomicInteger(0)
        var firstArtSet = false

        coroutineScope {
            targets.map { t ->
                async(Dispatchers.IO) {
                    artworkSemaphore.withPermit {
                        val art = fetchItunesCardArt(t.title, t.artist) ?: return@withPermit
                        if (destination == "liked") {
                            runCatching { likedDao.updateArtwork(t.canonicalId, art) }
                        } else if (!playlistId.isNullOrBlank()) {
                            runCatching { plDao.updateTrackArtwork(playlistId, t.canonicalId, art) }
                            if (!firstArtSet) {
                                firstArtSet = true
                                runCatching {
                                    if (plDao.getPlaylistById(playlistId)?.artworkUrl.isNullOrBlank()) {
                                        plDao.updatePlaylistArtwork(playlistId, art, System.currentTimeMillis())
                                    }
                                }
                            }
                        }
                        if (updatedCount.incrementAndGet() % 8 == 0) {
                            onBatchUpdated()
                        }
                    }
                }
            }.awaitAll()
        }
        if (updatedCount.get() > 0) {
            onBatchUpdated()
        }
    }

    private fun fetchItunesCardArt(title: String, artist: String): String? {
        return try {
            val primaryArtist = artist.split(",", ";", "&").firstOrNull()?.trim().orEmpty()
            val query = "$title $primaryArtist".trim()
            if (query.isEmpty()) return null
            val encoded = URLEncoder.encode(query, StandardCharsets.UTF_8.name())
            val req = Request.Builder()
                .url("https://itunes.apple.com/search?term=$encoded&media=music&entity=song&limit=1")
                .header("Accept", "application/json")
                .get()
                .build()
            client().newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return null
                val body = resp.body?.string() ?: return null
                val arr = JSONObject(body).optJSONArray("results") ?: return null
                val art100 = arr.optJSONObject(0)?.optString("artworkUrl100", "").orEmpty()
                if (art100.isBlank()) null else ArtworkUrlResolver.resolve(art100, ArtworkSlot.CARD)
            }
        } catch (_: Throwable) {
            null
        }
    }
}
