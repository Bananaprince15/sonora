package app.sonora.desktop

import android.content.Context
import android.net.Uri
import android.os.Environment
import app.sonora.desktop.db.DownloadedTrackEntity
import app.sonora.desktop.db.OfflineDownloadEntity
import app.sonora.desktop.db.SonoraDatabase
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

data class DownloadRequestTrack(
    val trackId: String,
    val title: String,
    val artistName: String,
    val albumTitle: String,
    val durationMs: Long,
    val sourceUri: String,
    val artworkUrl: String?,
    val mimeType: String? = null,
    val bitrateKbps: Int? = null
)

/**
 * Manages local offline audio & artwork caching in `DIRECTORY_MUSIC/sonora_offline/`
 * indexed in Room DB (`downloaded_tracks`, with non-destructive read fallback to `offline_downloads`).
 */
object OfflineDownloadManager {

    private const val AUDIO_DIR_NAME = "sonora_offline"
    private const val ART_DIR_NAME = "sonora_offline_art"

    private val httpClient: OkHttpClient by lazy {
        SonoraHttpClient.withTimeouts(connectSec = 15, readSec = 30, writeSec = 30)
    }

    private fun getOfflineAudioDir(context: Context): File {
        val base = context.applicationContext.getExternalFilesDir(Environment.DIRECTORY_MUSIC)
            ?: context.applicationContext.filesDir
        return File(base, AUDIO_DIR_NAME).apply { mkdirs() }
    }

    private fun getOfflineArtDir(context: Context): File {
        val base = context.applicationContext.getExternalFilesDir(Environment.DIRECTORY_PICTURES)
            ?: context.applicationContext.filesDir
        return File(base, ART_DIR_NAME).apply { mkdirs() }
    }

    private fun safeFileKey(trackId: String): String {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest(trackId.toByteArray(Charsets.UTF_8))
        return digest.take(16).joinToString("") { "%02x".format(it) }
    }

    private fun extensionForMime(mimeType: String?): String {
        val lower = mimeType?.lowercase().orEmpty()
        return when {
            lower.contains("flac") -> "flac"
            lower.contains("alac") -> "m4a"
            lower.contains("webm") || lower.contains("opus") -> "webm"
            lower.contains("ogg") || lower.contains("vorbis") -> "ogg"
            lower.contains("mp4") || lower.contains("m4a") || lower.contains("aac") -> "m4a"
            lower.contains("wav") -> "wav"
            else -> "mp3"
        }
    }

    suspend fun getLocalAudioUri(context: Context, trackId: String): String? = withContext(Dispatchers.IO) {
        try {
            val db = SonoraDatabase.getInstance(context)
            db.downloadedTrackDao().getById(trackId)?.let { row ->
                val f = File(row.localFilePath)
                if (f.exists() && f.length() > 1024L) {
                    return@withContext Uri.fromFile(f).toString()
                }
            }
            val legacy = db.offlineDownloadDao().getByTrackId(trackId) ?: return@withContext null
            val file = File(legacy.localAudioPath)
            if (file.exists() && file.length() > 1024L) {
                Uri.fromFile(file).toString()
            } else {
                db.offlineDownloadDao().deleteByTrackId(trackId)
                null
            }
        } catch (_: Throwable) {
            null
        }
    }

    suspend fun listDownloads(context: Context): List<OfflineDownloadEntity> = withContext(Dispatchers.IO) {
        try {
            val db = SonoraDatabase.getInstance(context)
            val result = mutableListOf<OfflineDownloadEntity>()
            val seen = mutableSetOf<String>()

            for (row in db.downloadedTrackDao().getAll()) {
                val f = File(row.localFilePath)
                if (f.exists() && f.length() > 0L) {
                    seen.add(row.canonicalId)
                    result.add(
                        OfflineDownloadEntity(
                            trackId = row.canonicalId,
                            title = row.title,
                            artistName = row.artist,
                            albumTitle = row.album,
                            durationMs = row.durationMs,
                            localAudioPath = row.localFilePath,
                            localArtworkPath = row.artworkUrl?.takeIf { !it.startsWith("http") },
                            remoteArtworkUrl = row.artworkUrl?.takeIf { it.startsWith("http") },
                            mimeType = row.codec,
                            bitrateKbps = row.bitrate,
                            fileSizeBytes = row.fileSizeBytes,
                            downloadedAtMs = row.downloadedAt
                        )
                    )
                } else {
                    db.downloadedTrackDao().deleteById(row.canonicalId)
                }
            }

            for (row in db.offlineDownloadDao().getAll()) {
                if (row.trackId in seen) continue
                val f = File(row.localAudioPath)
                if (f.exists() && f.length() > 0L) {
                    result.add(row)
                } else {
                    db.offlineDownloadDao().deleteByTrackId(row.trackId)
                }
            }
            result
        } catch (_: Throwable) {
            emptyList()
        }
    }

    suspend fun removeDownload(context: Context, trackId: String): Boolean = withContext(Dispatchers.IO) {
        try {
            val db = SonoraDatabase.getInstance(context)
            db.downloadedTrackDao().getById(trackId)?.let { row ->
                runCatching { File(row.localFilePath).delete() }
                row.artworkUrl?.takeIf { !it.startsWith("http") }?.let { p -> runCatching { File(p).delete() } }
                db.downloadedTrackDao().deleteById(trackId)
            }
            db.offlineDownloadDao().getByTrackId(trackId)?.let { existing ->
                runCatching { File(existing.localAudioPath).delete() }
                existing.localArtworkPath?.let { p -> runCatching { File(p).delete() } }
                db.offlineDownloadDao().deleteByTrackId(trackId)
            }
            true
        } catch (_: Throwable) {
            false
        }
    }

    suspend fun getTotalStorageBytes(context: Context): Long = withContext(Dispatchers.IO) {
        try {
            val db = SonoraDatabase.getInstance(context)
            val v4Bytes = db.downloadedTrackDao().getTotalStorageBytes()
            if (v4Bytes > 0L) v4Bytes else db.offlineDownloadDao().getTotalStorageBytes()
        } catch (_: Throwable) {
            0L
        }
    }

    suspend fun downloadTrack(
        context: Context,
        reqTrack: DownloadRequestTrack,
        onProgress: (trackId: String, pct: Int, downloadedBytes: Long, totalBytes: Long, status: String, error: String?) -> Unit
    ): Result<OfflineDownloadEntity> = withContext(Dispatchers.IO) {
        val trackId = reqTrack.trackId.trim()
        if (trackId.isEmpty()) {
            val msg = "Invalid track ID for download."
            onProgress(trackId, 0, 0L, 0L, "failed", msg)
            return@withContext Result.failure(IllegalArgumentException(msg))
        }

        val audioDir = getOfflineAudioDir(context)
        val artDir = getOfflineArtDir(context)

        onProgress(trackId, 0, 0L, 0L, "resolving", null)

        var resolvedUrl = reqTrack.sourceUri.trim()
        var mimeType = reqTrack.mimeType
        var bitrateKbps = reqTrack.bitrateKbps
        var sampleRateHz: Int? = null

        val needsResolution = resolvedUrl.isEmpty() ||
            resolvedUrl.startsWith("itunes:") ||
            resolvedUrl.startsWith("sp:") ||
            resolvedUrl.startsWith("sonora://pending/") ||
            resolvedUrl.startsWith("remote:") ||
            (!resolvedUrl.startsWith("http://") && !resolvedUrl.startsWith("https://"))

        if (needsResolution) {
            val repo = RemoteAudioSourceRepository(context.applicationContext)
            val resolvedResult = if (
                trackId.startsWith("itunes:") ||
                trackId.startsWith("sp:") ||
                resolvedUrl.startsWith("itunes:") ||
                resolvedUrl.startsWith("sp:") ||
                resolvedUrl.startsWith("sonora://pending/")
            ) {
                repo.matchAndResolveOfficialTrack(
                    officialTrackId = trackId,
                    title = reqTrack.title,
                    artist = reqTrack.artistName,
                    durationMs = reqTrack.durationMs
                )
            } else {
                repo.resolveStreamUrl(trackId)
            }

            val resolved = resolvedResult.getOrElse { err ->
                val msg = err.localizedMessage ?: "Could not resolve audio stream for offline download."
                onProgress(trackId, 0, 0L, 0L, "failed", msg)
                return@withContext Result.failure(err)
            }
            resolvedUrl = resolved.url
            mimeType = resolved.mimeType ?: mimeType
            bitrateKbps = resolved.bitrateKbps ?: bitrateKbps
            sampleRateHz = resolved.sampleRateHz
        }

        val safeKey = safeFileKey(trackId)
        val ext = extensionForMime(mimeType)
        val tempFile = File(audioDir, "$safeKey.$ext.part")
        val targetFile = File(audioDir, "$safeKey.$ext")

        try {
            val request = Request.Builder()
                .url(resolvedUrl)
                .get()
                .header("User-Agent", OnDeviceYouTubeExtractor.DESKTOP_USER_AGENT)
                .build()

            httpClient.newCall(request).execute().use { response ->
                if (!response.isSuccessful) {
                    val msg = "Download failed: HTTP ${response.code}"
                    onProgress(trackId, 0, 0L, 0L, "failed", msg)
                    return@withContext Result.failure(IOException(msg))
                }
                val body = response.body ?: throw IOException("Empty audio response body")
                val totalBytes = body.contentLength().coerceAtLeast(0L)
                val contentType = response.header("Content-Type") ?: mimeType

                var downloadedBytes = 0L
                var lastPct = -1
                val buf = ByteArray(16 * 1024)

                body.byteStream().use { input ->
                    FileOutputStream(tempFile).use { output ->
                        while (true) {
                            val read = input.read(buf)
                            if (read == -1) break
                            output.write(buf, 0, read)
                            downloadedBytes += read
                            val pct = if (totalBytes > 0L) {
                                ((downloadedBytes * 100L) / totalBytes).toInt().coerceIn(0, 99)
                            } else {
                                50
                            }
                            if (pct != lastPct && (pct % 4 == 0 || pct >= 99)) {
                                lastPct = pct
                                onProgress(trackId, pct, downloadedBytes, totalBytes, "downloading", null)
                            }
                        }
                        output.flush()
                    }
                }

                if (downloadedBytes <= 1024L) {
                    tempFile.delete()
                    throw IOException("Downloaded audio file was unexpectedly empty.")
                }

                if (targetFile.exists()) targetFile.delete()
                if (!tempFile.renameTo(targetFile)) {
                    tempFile.copyTo(targetFile, overwrite = true)
                    tempFile.delete()
                }

                var localArtPath: String? = null
                val artUrl = reqTrack.artworkUrl?.trim()
                if (!artUrl.isNullOrEmpty() && (artUrl.startsWith("http://") || artUrl.startsWith("https://"))) {
                    localArtPath = downloadArtworkFile(artUrl, File(artDir, "$safeKey.jpg"))
                }

                val now = System.currentTimeMillis()
                val fileSize = targetFile.length()
                val db = SonoraDatabase.getInstance(context)

                db.downloadedTrackDao().upsert(
                    DownloadedTrackEntity(
                        canonicalId = trackId,
                        title = reqTrack.title,
                        artist = reqTrack.artistName,
                        album = reqTrack.albumTitle,
                        artworkUrl = localArtPath ?: artUrl,
                        durationMs = reqTrack.durationMs,
                        localFilePath = targetFile.absolutePath,
                        codec = contentType ?: ext,
                        bitrate = bitrateKbps,
                        sampleRate = sampleRateHz,
                        fileSizeBytes = fileSize,
                        downloadedAt = now
                    )
                )

                val entity = OfflineDownloadEntity(
                    trackId = trackId,
                    title = reqTrack.title,
                    artistName = reqTrack.artistName,
                    albumTitle = reqTrack.albumTitle,
                    durationMs = reqTrack.durationMs,
                    localAudioPath = targetFile.absolutePath,
                    localArtworkPath = localArtPath,
                    remoteArtworkUrl = artUrl,
                    mimeType = contentType,
                    bitrateKbps = bitrateKbps,
                    fileSizeBytes = fileSize,
                    downloadedAtMs = now
                )

                db.offlineDownloadDao().upsert(entity)
                PlaybackLogBuffer.log(
                    source = "OfflineDownload",
                    videoId = trackId,
                    mime = contentType,
                    bitrateKbps = bitrateKbps,
                    sampleRateHz = sampleRateHz,
                    message = "Saved offline (${fileSize / 1024} KB): ${reqTrack.title}"
                )
                onProgress(trackId, 100, fileSize, fileSize, "completed", null)
                Result.success(entity)
            }
        } catch (err: Throwable) {
            runCatching { tempFile.delete() }
            val msg = err.localizedMessage ?: "Offline download failed."
            onProgress(trackId, 0, 0L, 0L, "failed", msg)
            Result.failure(err)
        }
    }

    private fun downloadArtworkFile(urlStr: String, target: File): String? {
        return try {
            val req = Request.Builder()
                .url(urlStr)
                .get()
                .header("User-Agent", OnDeviceYouTubeExtractor.DESKTOP_USER_AGENT)
                .build()
            httpClient.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return null
                val bytes = resp.body?.bytes() ?: return null
                if (bytes.isEmpty()) return null
                FileOutputStream(target).use { it.write(bytes) }
                target.absolutePath
            }
        } catch (_: Throwable) {
            null
        }
    }
}
