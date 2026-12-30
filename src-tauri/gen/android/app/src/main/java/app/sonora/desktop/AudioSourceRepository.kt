package app.sonora.desktop

import android.content.ContentUris
import android.content.Context
import android.provider.MediaStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * Clean domain track model used by the native Android playback repository layer.
 */
data class AudioTrack(
    val id: String,
    val title: String,
    val artist: String,
    val album: String,
    val durationMs: Long,
    val artworkUrl: String?,
    val sourceUri: String,
    val mimeType: String? = null,
    val bitrateKbps: Int? = null,
    val sampleRateHz: Int? = null,
    val isLocal: Boolean = false
)

/**
 * Resolved playable audio stream metadata passed to AndroidX Media3 ExoPlayer.
 */
data class AudioStream(
    val url: String,
    val mimeType: String? = null,
    val bitrateKbps: Int? = null,
    val sampleRateHz: Int? = null,
    val loudnessDb: Float? = null,
    val sourceTag: String? = null,
    val bitDepth: Int? = null
)

/**
 * Decoupled repository interface for searching and resolving playable audio streams.
 */
interface AudioSourceRepository {
    suspend fun searchTracks(query: String): List<AudioTrack>
    suspend fun resolveStreamUrl(trackId: String): Result<AudioStream>
}

/**
 * Ready-to-test implementation backed by local Android device audio (`MediaStore.Audio`)
 * plus direct open Creative Commons `.mp3` / `.m4a` sample streams for immediate playback verification.
 */
class DemoAudioSourceRepository(
    private val context: Context
) : AudioSourceRepository {

    private val openSampleTracks: List<AudioTrack> = listOf(
        AudioTrack(
            id = "demo:helix-1",
            title = "SoundHelix Acoustic Session I",
            artist = "T. Schürger",
            album = "SONORA Reference Demo",
            durationMs = 372_000L,
            artworkUrl = null,
            sourceUri = "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3",
            mimeType = "audio/mpeg",
            bitrateKbps = 192,
            sampleRateHz = 44100,
            isLocal = false
        ),
        AudioTrack(
            id = "demo:helix-2",
            title = "SoundHelix Electronic Pulse II",
            artist = "T. Schürger",
            album = "SONORA Reference Demo",
            durationMs = 425_000L,
            artworkUrl = null,
            sourceUri = "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-2.mp3",
            mimeType = "audio/mpeg",
            bitrateKbps = 192,
            sampleRateHz = 44100,
            isLocal = false
        ),
        AudioTrack(
            id = "demo:helix-3",
            title = "SoundHelix Ambient Horizon III",
            artist = "T. Schürger",
            album = "SONORA Reference Demo",
            durationMs = 344_000L,
            artworkUrl = null,
            sourceUri = "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-3.mp3",
            mimeType = "audio/mpeg",
            bitrateKbps = 192,
            sampleRateHz = 44100,
            isLocal = false
        )
    )

    private val resolvedCache = mutableMapOf<String, AudioTrack>()

    override suspend fun searchTracks(query: String): List<AudioTrack> = withContext(Dispatchers.IO) {
        val needle = query.trim().lowercase()
        val localTracks = queryMediaStoreAudio(needle)
        val matchingSamples = if (needle.isEmpty()) {
            openSampleTracks
        } else {
            openSampleTracks.filter {
                it.title.lowercase().contains(needle) ||
                    it.artist.lowercase().contains(needle) ||
                    it.album.lowercase().contains(needle)
            }
        }
        val combined = localTracks + matchingSamples
        combined.forEach { resolvedCache[it.id] = it }
        combined
    }

    override suspend fun resolveStreamUrl(trackId: String): Result<AudioStream> = withContext(Dispatchers.IO) {
        val cached = resolvedCache[trackId] ?: openSampleTracks.firstOrNull { it.id == trackId }
        if (cached != null) {
            return@withContext Result.success(
                AudioStream(
                    url = cached.sourceUri,
                    mimeType = cached.mimeType,
                    bitrateKbps = cached.bitrateKbps,
                    sampleRateHz = cached.sampleRateHz
                )
            )
        }

        if (trackId.startsWith("local:")) {
            val numericId = trackId.removePrefix("local:").toLongOrNull()
            if (numericId != null) {
                val uri = ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, numericId)
                return@withContext Result.success(AudioStream(url = uri.toString()))
            }
        }

        if (trackId.startsWith("http://") || trackId.startsWith("https://") || trackId.startsWith("content://")) {
            return@withContext Result.success(AudioStream(url = trackId))
        }

        Result.failure(IllegalArgumentException("Unknown trackId: $trackId"))
    }

    private fun queryMediaStoreAudio(needle: String): List<AudioTrack> {
        val results = mutableListOf<AudioTrack>()
        val projection = arrayOf(
            MediaStore.Audio.Media._ID,
            MediaStore.Audio.Media.TITLE,
            MediaStore.Audio.Media.ARTIST,
            MediaStore.Audio.Media.ALBUM,
            MediaStore.Audio.Media.ALBUM_ID,
            MediaStore.Audio.Media.DURATION,
            MediaStore.Audio.Media.MIME_TYPE
        )
        val selection = "${MediaStore.Audio.Media.IS_MUSIC} != 0"
        val sortOrder = "${MediaStore.Audio.Media.TITLE} ASC"

        try {
            context.contentResolver.query(
                MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
                projection,
                selection,
                null,
                sortOrder
            )?.use { cursor ->
                val idCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media._ID)
                val titleCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.TITLE)
                val artistCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ARTIST)
                val albumCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM)
                val albumIdCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM_ID)
                val durationCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DURATION)
                val mimeCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.MIME_TYPE)

                while (cursor.moveToNext()) {
                    val mediaId = cursor.getLong(idCol)
                    val title = cursor.getString(titleCol).orEmpty().ifBlank { "Untitled" }
                    val artist = cursor.getString(artistCol).orEmpty().ifBlank { "Unknown Artist" }
                    val album = cursor.getString(albumCol).orEmpty().ifBlank { "Local Library" }
                    if (needle.isNotEmpty() &&
                        !title.lowercase().contains(needle) &&
                        !artist.lowercase().contains(needle) &&
                        !album.lowercase().contains(needle)
                    ) {
                        continue
                    }

                    val contentUri = ContentUris.withAppendedId(
                        MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
                        mediaId
                    )
                    val albumId = cursor.getLong(albumIdCol)
                    val artworkUri = if (albumId > 0) {
                        "content://media/external/audio/albumart/$albumId"
                    } else {
                        null
                    }

                    results.add(
                        AudioTrack(
                            id = "local:$mediaId",
                            title = title,
                            artist = artist,
                            album = album,
                            durationMs = cursor.getLong(durationCol).coerceAtLeast(0L),
                            artworkUrl = artworkUri,
                            sourceUri = contentUri.toString(),
                            mimeType = cursor.getString(mimeCol),
                            isLocal = true
                        )
                    )
                    if (results.size >= 150) break
                }
            }
        } catch (_: SecurityException) {
            // Permission not granted yet; caller can still use open sample streams
        } catch (_: Throwable) {
        }
        return results
    }
}
