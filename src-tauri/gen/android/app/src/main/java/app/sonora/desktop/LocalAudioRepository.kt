package app.sonora.desktop

import android.Manifest
import android.content.ContentUris
import android.content.Context
import android.content.pm.PackageManager
import android.media.MediaMetadataRetriever
import android.os.Build
import android.provider.MediaStore
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject

/**
 * Native Local Hi-Res Audio Scanner backed by `MediaStore.Audio.Media.EXTERNAL_CONTENT_URI`.
 * Checks `READ_MEDIA_AUDIO` (Android 13+) or `READ_EXTERNAL_STORAGE` (Android <= 12) cleanly,
 * indexing `.flac`, `.wav`, `.alac`, `.m4a`, `.opus`, `.ogg`, and `.mp3` with bitrate & sample rate.
 */
object LocalAudioRepository {

    private val SUPPORTED_EXTENSIONS = setOf("flac", "wav", "alac", "m4a", "opus", "ogg", "oga", "mp3", "aac", "m4b")

    fun requiredAudioPermission(): String {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            Manifest.permission.READ_MEDIA_AUDIO
        } else {
            Manifest.permission.READ_EXTERNAL_STORAGE
        }
    }

    fun hasAudioPermission(context: Context): Boolean {
        return ContextCompat.checkSelfPermission(context, requiredAudioPermission()) == PackageManager.PERMISSION_GRANTED
    }

    fun scanAll(context: Context): JSONArray {
        val out = JSONArray()
        if (!hasAudioPermission(context)) {
            return out
        }

        val cols = mutableListOf(
            MediaStore.Audio.Media._ID,
            MediaStore.Audio.Media.TITLE,
            MediaStore.Audio.Media.ARTIST,
            MediaStore.Audio.Media.ALBUM,
            MediaStore.Audio.Media.ALBUM_ID,
            MediaStore.Audio.Media.DURATION,
            MediaStore.Audio.Media.YEAR,
            MediaStore.Audio.Media.TRACK,
            MediaStore.Audio.Media.SIZE,
            MediaStore.Audio.Media.MIME_TYPE,
            MediaStore.Audio.Media.DISPLAY_NAME
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            cols.add(MediaStore.Audio.Media.BITRATE)
        }

        val selection = "${MediaStore.Audio.Media.IS_MUSIC} != 0"
        val sortOrder = "${MediaStore.Audio.Media.TITLE} COLLATE NOCASE ASC"

        try {
            context.contentResolver.query(
                MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
                cols.toTypedArray(),
                selection,
                null,
                sortOrder
            )?.use { cursor ->
                val idCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media._ID)
                val titleCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.TITLE)
                val artistCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ARTIST)
                val albumCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM)
                val albumIdCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM_ID)
                val durCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DURATION)
                val yearCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.YEAR)
                val trackCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.TRACK)
                val sizeCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.SIZE)
                val mimeCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.MIME_TYPE)
                val nameCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DISPLAY_NAME)
                val bitrateCol = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    cursor.getColumnIndex(MediaStore.Audio.Media.BITRATE)
                } else {
                    -1
                }

                while (cursor.moveToNext()) {
                    val durationMs = cursor.getLong(durCol)
                    if (durationMs in 1..4000) continue

                    val displayName = cursor.getString(nameCol) ?: continue
                    val ext = displayName.substringAfterLast('.', "").lowercase()
                    val mime = cursor.getString(mimeCol) ?: ""
                    if (ext !in SUPPORTED_EXTENSIONS && !mime.startsWith("audio/")) continue

                    val mediaId = cursor.getLong(idCol)
                    val contentUri = ContentUris.withAppendedId(
                        MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
                        mediaId
                    )
                    val rawTitle = cursor.getString(titleCol)?.trim().takeIf { !it.isNullOrEmpty() }
                        ?: displayName.substringBeforeLast('.')
                    val rawArtist = cursor.getString(artistCol)?.trim()
                        ?.takeIf { it.isNotEmpty() && it != "<unknown>" } ?: "Unknown Artist"
                    val rawAlbum = cursor.getString(albumCol)?.trim()
                        ?.takeIf { it.isNotEmpty() && it != "<unknown>" } ?: "Unknown Album"
                    val albumId = cursor.getLong(albumIdCol)
                    val year = cursor.getInt(yearCol).takeIf { it in 1900..2100 }
                    val rawTrackNum = cursor.getInt(trackCol)
                    val trackNum = (rawTrackNum % 1000).takeIf { it > 0 }
                    val discNum = (rawTrackNum / 1000).takeIf { it > 0 } ?: 1
                    val sizeBytes = cursor.getLong(sizeCol).coerceAtLeast(0L)
                    val codec = when {
                        ext in SUPPORTED_EXTENSIONS -> ext
                        mime.contains("flac") -> "flac"
                        mime.contains("wav") -> "wav"
                        mime.contains("alac") -> "alac"
                        mime.contains("opus") -> "opus"
                        mime.contains("ogg") || mime.contains("vorbis") -> "ogg"
                        mime.contains("mp4") || mime.contains("m4a") || mime.contains("aac") -> "m4a"
                        else -> "mp3"
                    }

                    var bitrateKbps: Int? = if (bitrateCol >= 0) {
                        val raw = cursor.getInt(bitrateCol)
                        if (raw > 0) (raw / 1000).coerceAtLeast(16) else null
                    } else null
                    var sampleRateHz: Int? = null
                    var bitDepth: Int? = null

                    // Inspect lossless formats for true sample rate & bit depth
                    if (codec == "flac" || codec == "wav" || codec == "alac") {
                        val retriever = MediaMetadataRetriever()
                        try {
                            retriever.setDataSource(context, contentUri)
                            if (bitrateKbps == null) {
                                retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_BITRATE)
                                    ?.toIntOrNull()?.let { bitrateKbps = (it / 1000).coerceAtLeast(16) }
                            }
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                                retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_SAMPLERATE)
                                    ?.toIntOrNull()?.takeIf { it > 0 }?.let { sampleRateHz = it }
                                retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_BITS_PER_SAMPLE)
                                    ?.toIntOrNull()?.takeIf { it >= 16 }?.let { bitDepth = it }
                            }
                        } catch (_: Throwable) {
                        } finally {
                            try {
                                retriever.release()
                            } catch (_: Throwable) {
                            }
                        }
                    }

                    val artDataUrl = SonoraLocalMusicScanner.loadAlbumArtThumbnail(context, contentUri, albumId)

                    out.put(JSONObject().apply {
                        put("filePath", contentUri.toString())
                        put("fileSizeBytes", sizeBytes)
                        put("fileHash", "ms:$rawTitle:$rawArtist:${durationMs / 1000}:$sizeBytes")
                        put("title", rawTitle)
                        put("artistName", rawArtist)
                        put("albumTitle", rawAlbum)
                        if (trackNum != null) put("trackNumber", trackNum)
                        put("discNumber", discNum)
                        put("durationMs", durationMs.coerceAtLeast(0L))
                        if (year != null) put("releaseYear", year)
                        put("codec", codec)
                        if (bitrateKbps != null) put("bitrateKbps", bitrateKbps)
                        if (sampleRateHz != null) put("sampleRateHz", sampleRateHz)
                        if (bitDepth != null) put("bitDepth", bitDepth)
                        if (artDataUrl != null) put("artworkPath", artDataUrl)
                    })
                }
            }
        } catch (_: Throwable) {
        }

        return out
    }
}
