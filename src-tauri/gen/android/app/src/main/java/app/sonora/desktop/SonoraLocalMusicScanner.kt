package app.sonora.desktop

import android.content.ContentUris
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.provider.MediaStore
import android.util.Base64
import android.util.Size
import androidx.documentfile.provider.DocumentFile
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream

/**
 * Native Android Local Music Scanner supporting:
 * 1. MediaStore.Audio.Media scoped audio queries (Android 11–15)
 * 2. Storage Access Framework (SAF) user-picked folders (ACTION_OPEN_DOCUMENT_TREE)
 * 3. Storage Access Framework user-picked individual audio files (ACTION_OPEN_DOCUMENT)
 * Extracts clean cover art thumbnails with per-album deduplication so UI & Lock-Screen render smoothly.
 */
object SonoraLocalMusicScanner {

    private val SUPPORTED_EXTENSIONS = setOf("mp3", "flac", "wav", "ogg", "oga", "opus", "m4a", "aac", "m4b")
    private val albumThumbCache = HashMap<String, String>()

    fun scanMediaStore(context: Context): JSONArray {
        return LocalAudioRepository.scanAll(context)
    }

    internal fun loadAlbumArtThumbnail(context: Context, audioUri: Uri, albumId: Long): String? {
        return loadMediaStoreAlbumThumbnail(context, audioUri, albumId)
    }

    @Suppress("unused")
    private fun legacyScanMediaStore(context: Context): JSONArray {
        val out = JSONArray()
        val projection = arrayOf(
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
        val selection = "${MediaStore.Audio.Media.IS_MUSIC} != 0"
        val sortOrder = "${MediaStore.Audio.Media.TITLE} COLLATE NOCASE ASC"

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
            val durCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DURATION)
            val yearCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.YEAR)
            val trackCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.TRACK)
            val sizeCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.SIZE)
            val mimeCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.MIME_TYPE)
            val nameCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DISPLAY_NAME)

            while (cursor.moveToNext()) {
                val durationMs = cursor.getLong(durCol)
                if (durationMs in 1..4000) continue // skip tiny UI notification chimes

                val mediaId = cursor.getLong(idCol)
                val contentUri = ContentUris.withAppendedId(
                    MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
                    mediaId
                )
                val displayName = cursor.getString(nameCol) ?: "Track $mediaId"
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
                val mime = cursor.getString(mimeCol) ?: ""
                val codec = codecFromMimeOrName(mime, displayName)

                val artDataUrl = loadMediaStoreAlbumThumbnail(context, contentUri, albumId)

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
                    if (artDataUrl != null) put("artworkPath", artDataUrl)
                })
            }
        }
        return out
    }

    fun scanSafFolderTree(context: Context, treeUri: Uri): JSONArray {
        val out = JSONArray()
        val rootDoc = DocumentFile.fromTreeUri(context, treeUri) ?: return out
        val queue = ArrayDeque<DocumentFile>()
        queue.add(rootDoc)

        var inspected = 0
        while (queue.isNotEmpty() && inspected < 2500) {
            val current = queue.removeFirst()
            if (current.isDirectory) {
                current.listFiles().forEach { queue.add(it) }
            } else if (current.isFile && isSupportedAudioDocument(current)) {
                inspected++
                extractSafTrackMetadata(context, current)?.let { out.put(it) }
            }
        }
        return out
    }

    fun scanSafFiles(context: Context, uris: List<Uri>): JSONArray {
        val out = JSONArray()
        for (uri in uris) {
            val doc = DocumentFile.fromSingleUri(context, uri) ?: continue
            extractSafTrackMetadata(context, doc)?.let { out.put(it) }
        }
        return out
    }

    private fun isSupportedAudioDocument(doc: DocumentFile): Boolean {
        val mime = doc.type ?: ""
        if (mime.startsWith("audio/")) return true
        val ext = doc.name?.substringAfterLast('.', "")?.lowercase() ?: ""
        return SUPPORTED_EXTENSIONS.contains(ext)
    }

    private fun extractSafTrackMetadata(context: Context, doc: DocumentFile): JSONObject? {
        val uri = doc.uri
        val fallbackName = doc.name?.substringBeforeLast('.') ?: "Audio Track"
        val sizeBytes = doc.length().coerceAtLeast(0L)
        var title = fallbackName
        var artist = "Unknown Artist"
        var album = "Unknown Album"
        var durationMs = 0L
        var year: Int? = null
        var genre: String? = null
        var trackNum: Int? = null
        var bitrateKbps: Int? = null
        var artworkDataUri: String? = null

        val retriever = MediaMetadataRetriever()
        try {
            retriever.setDataSource(context, uri)
            retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE)
                ?.trim()?.takeIf { it.isNotEmpty() }?.let { title = it }
            retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST)
                ?.trim()?.takeIf { it.isNotEmpty() }?.let { artist = it }
            retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ALBUM)
                ?.trim()?.takeIf { it.isNotEmpty() }?.let { album = it }
            retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)
                ?.toLongOrNull()?.let { durationMs = it }
            retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_YEAR)
                ?.take(4)?.toIntOrNull()?.takeIf { it in 1900..2100 }?.let { year = it }
            retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_GENRE)
                ?.trim()?.takeIf { it.isNotEmpty() }?.let { genre = it }
            retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_CD_TRACK_NUMBER)
                ?.substringBefore('/')?.trim()?.toIntOrNull()?.let { trackNum = it }
            retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_BITRATE)
                ?.toIntOrNull()?.let { bitrateKbps = it / 1000 }

            val cacheKey = "saf:$artist:$album"
            artworkDataUri = albumThumbCache[cacheKey]
            if (artworkDataUri == null && albumThumbCache.size < 400) {
                retriever.embeddedPicture?.let { bytes ->
                    encodeScaledJpegDataUrl(bytes)?.let { encoded ->
                        albumThumbCache[cacheKey] = encoded
                        artworkDataUri = encoded
                    }
                }
            }
        } catch (_: Throwable) {
        } finally {
            try {
                retriever.release()
            } catch (_: Throwable) {
            }
        }

        val codec = codecFromMimeOrName(doc.type ?: "", doc.name ?: "")

        return JSONObject().apply {
            put("filePath", uri.toString())
            put("fileSizeBytes", sizeBytes)
            put("fileHash", "saf:$title:$artist:${durationMs / 1000}:$sizeBytes")
            put("title", title)
            put("artistName", artist)
            put("albumTitle", album)
            if (trackNum != null) put("trackNumber", trackNum)
            put("discNumber", 1)
            put("durationMs", durationMs)
            if (year != null) put("releaseYear", year)
            if (genre != null) put("genre", genre)
            if (bitrateKbps != null) put("bitrateKbps", bitrateKbps)
            put("codec", codec)
            if (artworkDataUri != null) put("artworkPath", artworkDataUri)
        }
    }

    private fun loadMediaStoreAlbumThumbnail(context: Context, audioUri: Uri, albumId: Long): String? {
        val key = "ms_album:$albumId"
        albumThumbCache[key]?.let { return it.ifEmpty { null } }
        if (albumThumbCache.size >= 450) return null

        try {
            val bmp = context.contentResolver.loadThumbnail(audioUri, Size(300, 300), null)
            val encoded = try {
                bitmapToDataUrl(bmp, quality = 80)
            } finally {
                if (!bmp.isRecycled) bmp.recycle()
            }
            albumThumbCache[key] = encoded
            return encoded
        } catch (_: Throwable) {
            albumThumbCache[key] = ""
            return null
        }
    }

    /**
     * Extracts full high-resolution cover artwork for Now Playing / Lock Screen / Album Detail.
     * Prefers embedded picture bytes from `MediaMetadataRetriever` before falling back to
     * `ContentResolver.loadThumbnail` at `maxSide x maxSide` (Android 10+).
     */
    fun extractHighResLocalArtworkBitmap(
        context: Context,
        audioUri: Uri,
        maxSide: Int = 1200
    ): Bitmap? {
        val retriever = MediaMetadataRetriever()
        try {
            retriever.setDataSource(context, audioUri)
            retriever.embeddedPicture?.let { bytes ->
                decodeScaledBitmap(bytes, maxSide)?.let { return it }
            }
        } catch (_: Throwable) {
        } finally {
            try {
                retriever.release()
            } catch (_: Throwable) {
            }
        }

        return try {
            context.contentResolver.loadThumbnail(audioUri, Size(maxSide, maxSide), null)
        } catch (_: Throwable) {
            null
        }
    }

    fun extractHighResLocalArtworkDataUrl(
        context: Context,
        audioUri: Uri,
        maxSide: Int = 1200
    ): String? {
        val bmp = extractHighResLocalArtworkBitmap(context, audioUri, maxSide) ?: return null
        return try {
            bitmapToDataUrl(bmp, quality = 88)
        } finally {
            if (!bmp.isRecycled) bmp.recycle()
        }
    }

    private fun decodeScaledBitmap(rawBytes: ByteArray, maxSide: Int): Bitmap? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.size, bounds)
        var sampleSize = 1
        while (bounds.outWidth / sampleSize > maxSide * 2 || bounds.outHeight / sampleSize > maxSide * 2) {
            sampleSize *= 2
        }
        val decoded = BitmapFactory.decodeByteArray(
            rawBytes,
            0,
            rawBytes.size,
            BitmapFactory.Options().apply { inSampleSize = sampleSize }
        ) ?: return null
        val ratio = minOf(
            maxSide.toFloat() / decoded.width.coerceAtLeast(1),
            maxSide.toFloat() / decoded.height.coerceAtLeast(1),
            1.0f
        )
        if (ratio >= 1.0f) return decoded
        val targetW = (decoded.width * ratio).toInt().coerceAtLeast(1)
        val targetH = (decoded.height * ratio).toInt().coerceAtLeast(1)
        val scaled = Bitmap.createScaledBitmap(decoded, targetW, targetH, true)
        if (scaled !== decoded) decoded.recycle()
        return scaled
    }

    private fun encodeScaledJpegDataUrl(rawBytes: ByteArray): String? {
        val scaled = decodeScaledBitmap(rawBytes, maxSide = 300) ?: return null
        return try {
            bitmapToDataUrl(scaled, quality = 80)
        } finally {
            if (!scaled.isRecycled) scaled.recycle()
        }
    }

    private fun bitmapToDataUrl(bitmap: Bitmap, quality: Int = 80): String {
        val baos = ByteArrayOutputStream()
        bitmap.compress(Bitmap.CompressFormat.JPEG, quality, baos)
        val b64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP)
        return "data:image/jpeg;base64,$b64"
    }

    private fun codecFromMimeOrName(mime: String, name: String): String {
        val ext = name.substringAfterLast('.', "").lowercase()
        if (SUPPORTED_EXTENSIONS.contains(ext)) return ext
        return when {
            mime.contains("flac") -> "flac"
            mime.contains("mpeg") || mime.contains("mp3") -> "mp3"
            mime.contains("wav") -> "wav"
            mime.contains("ogg") || mime.contains("vorbis") || mime.contains("opus") -> "ogg"
            mime.contains("mp4") || mime.contains("aac") || mime.contains("m4a") -> "m4a"
            else -> "audio"
        }
    }
}
