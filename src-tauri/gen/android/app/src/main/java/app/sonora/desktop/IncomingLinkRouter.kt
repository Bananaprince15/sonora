package app.sonora.desktop

import app.sonora.desktop.data.NativeTrackItem
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import okhttp3.Request
import org.schabi.newpipe.extractor.ServiceList
import org.schabi.newpipe.extractor.playlist.PlaylistInfo
import org.schabi.newpipe.extractor.stream.StreamInfo
import java.util.concurrent.atomic.AtomicLong

sealed interface IncomingLinkTarget {
    data class YouTubeTrack(val videoId: String, val url: String) : IncomingLinkTarget
    data class YouTubePlaylist(val listId: String, val url: String) : IncomingLinkTarget
    data class SpotifyTrack(val url: String) : IncomingLinkTarget
    data class SpotifyCollection(val url: String) : IncomingLinkTarget
    data class SpotifyShortLink(val url: String) : IncomingLinkTarget
    data object Unsupported : IncomingLinkTarget
}

data class IncomingShareEvent(
    val id: Long,
    val rawText: String,
    val extractedUrl: String?,
    val target: IncomingLinkTarget
)

data class YouTubePlaylistPreview(
    val title: String,
    val author: String,
    val artworkUrl: String?,
    val tracks: List<NativeTrackItem>
)

/**
 * Cold/warm Android Share-Sheet & deep-link router for YouTube, YouTube Music,
 * and Spotify links shared from WhatsApp, browsers, or media apps.
 */
object IncomingLinkRouter {
    private val seq = AtomicLong(1L)
    private val _pendingEvent = MutableStateFlow<IncomingShareEvent?>(null)
    val pendingEvent: StateFlow<IncomingShareEvent?> = _pendingEvent.asStateFlow()

    private val URL_REGEX = Regex("""(https?://[^\s<>"')\]}]+|spotify:(?:track|album|playlist):[A-Za-z0-9]+)""", RegexOption.IGNORE_CASE)
    private val YT_VIDEO_ID_REGEX = Regex("""(?:[?&]v=|youtu\.be/|youtube\.com/(?:shorts|embed)/)([A-Za-z0-9_-]{11})""", RegexOption.IGNORE_CASE)
    private val YT_LIST_ID_REGEX = Regex("""[?&]list=([A-Za-z0-9_-]{10,})""", RegexOption.IGNORE_CASE)
    private val SPOTIFY_SHORT_REGEX = Regex("""^https?://(?:spotify\.link|spoti\.fi|spotify\.app\.link)/""", RegexOption.IGNORE_CASE)
    private val SPOTIFY_TRACK_REGEX = Regex("""(?:open\.spotify\.com/(?:intl-[a-zA-Z-]+/)?track/|spotify:track:)([A-Za-z0-9]+)""", RegexOption.IGNORE_CASE)
    private val SPOTIFY_COL_REGEX = Regex("""(?:open\.spotify\.com/(?:intl-[a-zA-Z-]+/)?(?:playlist|album)/|spotify:(?:playlist|album):)([A-Za-z0-9]+)""", RegexOption.IGNORE_CASE)

    fun extractFirstUrl(rawText: String?): String? {
        if (rawText.isNullOrBlank()) return null
        val match = URL_REGEX.find(rawText)?.groupValues?.getOrNull(1) ?: return null
        return match.trimEnd('.', ',', ';', '!', '?')
    }

    fun classifyUrl(url: String?): IncomingLinkTarget {
        if (url.isNullOrBlank()) return IncomingLinkTarget.Unsupported
        val clean = url.trim()
        val low = clean.lowercase()

        if (SPOTIFY_SHORT_REGEX.containsMatchIn(clean)) {
            return IncomingLinkTarget.SpotifyShortLink(clean)
        }
        if (SPOTIFY_TRACK_REGEX.containsMatchIn(clean)) {
            return IncomingLinkTarget.SpotifyTrack(clean)
        }
        if (SPOTIFY_COL_REGEX.containsMatchIn(clean)) {
            return IncomingLinkTarget.SpotifyCollection(clean)
        }

        val isYouTube = low.contains("youtube.com") || low.contains("youtu.be")
        if (isYouTube) {
            val listId = YT_LIST_ID_REGEX.find(clean)?.groupValues?.getOrNull(1)
            val videoId = YT_VIDEO_ID_REGEX.find(clean)?.groupValues?.getOrNull(1)
            // Pure playlist links (or watch links without videoId) route to playlist preview
            if (listId != null && (low.contains("/playlist") || videoId == null)) {
                return IncomingLinkTarget.YouTubePlaylist(listId, "https://www.youtube.com/playlist?list=$listId")
            }
            if (videoId != null) {
                return IncomingLinkTarget.YouTubeTrack(videoId, "https://www.youtube.com/watch?v=$videoId")
            }
        }
        return IncomingLinkTarget.Unsupported
    }

    fun enqueueRawInput(rawText: String?) {
        if (rawText.isNullOrBlank()) return
        val extracted = extractFirstUrl(rawText)
        val target = classifyUrl(extracted)
        _pendingEvent.value = IncomingShareEvent(
            id = seq.incrementAndGet(),
            rawText = rawText,
            extractedUrl = extracted,
            target = target
        )
    }

    fun consumeEvent(id: Long) {
        if (_pendingEvent.value?.id == id) {
            _pendingEvent.value = null
        }
    }

    suspend fun resolveShortSpotifyUrl(shortUrl: String): String = withContext(Dispatchers.IO) {
        runCatching {
            val client = SonoraHttpClient.withTimeouts(connectSec = 6, readSec = 8, writeSec = 5)
            val req = Request.Builder()
                .url(shortUrl)
                .get()
                .header("User-Agent", "Mozilla/5.0 (Android) SONORA/1.0.0")
                .build()
            client.newCall(req).execute().use { resp ->
                resp.request.url.toString()
            }
        }.getOrDefault(shortUrl)
    }

    suspend fun resolveYouTubeTrack(videoId: String): NativeTrackItem? = withContext(Dispatchers.IO) {
        runCatching {
            OnDeviceYouTubeExtractor.ensureInitialized()
            val url = "https://www.youtube.com/watch?v=$videoId"
            val info = OnDeviceYouTubeExtractor.newPipeSemaphore.withPermit {
                StreamInfo.getInfo(ServiceList.YouTube, url)
            }
            val thumb = info.thumbnails.maxByOrNull { it.width }?.url
            val cleanArtist = info.uploaderName.orEmpty().removeSuffix(" - Topic").ifBlank { "YouTube" }
            NativeTrackItem(
                canonicalId = "yt:$videoId",
                title = info.name.orEmpty().ifBlank { "Shared Track" },
                artist = cleanArtist,
                album = "Single",
                artworkUrl = ArtworkUrlResolver.resolve(thumb, ArtworkSlot.HERO) ?: thumb,
                durationMs = (info.duration.coerceAtLeast(0L)) * 1000L,
                sourceType = "youtube",
                matchedVideoId = videoId
            )
        }.getOrNull()
    }

    suspend fun resolveYouTubePlaylist(listId: String): YouTubePlaylistPreview? = withContext(Dispatchers.IO) {
        runCatching {
            OnDeviceYouTubeExtractor.ensureInitialized()
            val url = "https://www.youtube.com/playlist?list=$listId"
            val info = OnDeviceYouTubeExtractor.newPipeSemaphore.withPermit {
                PlaylistInfo.getInfo(ServiceList.YouTube, url)
            }
            val tracks = info.relatedItems.filterIsInstance<org.schabi.newpipe.extractor.stream.StreamInfoItem>()
                .take(100)
                .mapNotNull { item ->
                    val vid = YT_VIDEO_ID_REGEX.find(item.url.orEmpty())?.groupValues?.getOrNull(1)
                        ?: return@mapNotNull null
                    val thumb = item.thumbnails.maxByOrNull { it.width }?.url
                    NativeTrackItem(
                        canonicalId = "yt:$vid",
                        title = item.name.orEmpty().ifBlank { "Untitled" },
                        artist = item.uploaderName.orEmpty().removeSuffix(" - Topic").ifBlank { "YouTube" },
                        album = info.name.orEmpty().ifBlank { "YouTube Playlist" },
                        artworkUrl = thumb,
                        durationMs = (item.duration.coerceAtLeast(0L)) * 1000L,
                        sourceType = "youtube",
                        matchedVideoId = vid
                    )
                }
            if (tracks.isEmpty()) return@runCatching null
            YouTubePlaylistPreview(
                title = info.name.orEmpty().ifBlank { "YouTube Playlist" },
                author = info.uploaderName.orEmpty().ifBlank { "YouTube" },
                artworkUrl = info.thumbnails.maxByOrNull { it.width }?.url ?: tracks.firstOrNull()?.artworkUrl,
                tracks = tracks
            )
        }.getOrNull()
    }
}
