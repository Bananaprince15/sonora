package app.sonora.desktop

import android.content.Context
import android.net.Uri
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
 * Manages local offline audio & artwork caching in app-private storage indexed by Room DB.
 */
object OfflineDownloadManager {

    private const val AUDIO_DIR_NAME = "offline_audio"
    private const val ART_DIR_NAME = "offline_art"
    private const val MOBILE_USER_AGENT = "Mozilla/5.0 (Android 14; Mobile)"

    private val httpClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(12, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .writeTimeout(30, TimeUnit.SECONDS)
            .followRedirects(true)
            .followSslRedirects(true)
            .build()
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
            lower.contains("webm") || lower.contains("opus") -> "webm"
            lower.contains("ogg") || lower.contains("vorbis") -> "ogg"
            lower.contains("mp4") || lower.contains("m4a") || lower.contains("aac") -> "m4a"
            lower.contains("wav") -> "wav"
            else -> "mp3"
        }
    }

    suspend fun getLocalAudioUri(context: Context, trackId: String): String? = withContext(Dispatchers.IO) {
        try {
            val dao = SonoraDatabase.getInstance(context).offlineDownloadDao()
            val row = dao.getByTrackId(trackId) ?: return@withContext null
            val file = File(row.localAudioPath)
            if (file.exists() && file.length() > 1024L) {
                Uri.fromFile(file).toString()
            } else {
                dao.deleteByTrackId(trackId)
                null
            }
        } catch (_: Throwable) {
            null
        }
    }

    suspend fun listDownloads(context: Context): List<OfflineDownloadEntity> = withContext(Dispatchers.IO) {
        try {
            val dao = SonoraDatabase.getInstance(context).offlineDownloadDao()
            val all = dao.getAll()
            val valid = mutableListOf<OfflineDownloadEntity>()
            for (row in all) {
                val f = File(row.localAudioPath)
                if (f.exists() && f.length() > 0L) {
                    valid.add(row)
                } else {
                    dao.deleteByTrackId(row.trackId)
                }
            }
            valid
        } catch (_: Throwable) {
            emptyList()
        }
    }

    suspend fun removeDownload(context: Context, trackId: String): Boolean = withContext(Dispatchers.IO) {
        try {
            val dao = SonoraDatabase.getInstance(context).offlineDownloadDao()
            val existing = dao.getByTrackId(trackId)
            if (existing != null) {
                runCatching { File(existing.localAudioPath).delete() }
                existing.localArtworkPath?.let { p -> runCatching { File(p).delete() } }
                dao.deleteByTrackId(trackId)
            }
            true
        } catch (_: Throwable) {
            false
        }
    }

    suspend fun getTotalStorageBytes(context: Context): Long = withContext(Dispatchers.IO) {
        try {
            SonoraDatabase.getInstance(context).offlineDownloadDao().getTotalStorageBytes()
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

        val audioDir = File(context.applicationContext.filesDir, AUDIO_DIR_NAME).apply { mkdirs() }
        val artDir = File(context.applicationContext.filesDir, ART_DIR_NAME).apply { mkdirs() }

        onProgress(trackId, 0, 0L, 0L, "resolving", null)

        var resolvedUrl = reqTrack.sourceUri.trim()
        var mimeType = reqTrack.mimeType
        var bitrateKbps = reqTrack.bitrateKbps

        val needsResolution = resolvedUrl.isEmpty() ||
            resolvedUrl.startsWith("itunes:") ||
            resolvedUrl.startsWith("remote:") ||
            (!resolvedUrl.startsWith("http://") && !resolvedUrl.startsWith("https://"))

        if (needsResolution) {
            val repo = RemoteAudioSourceRepository(context.applicationContext)
            val resolvedResult = if (trackId.startsWith("itunes:") || resolvedUrl.startsWith("itunes:")) {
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
        }

        val safeKey = safeFileKey(trackId)
        val ext = extensionForMime(mimeType)
        val tempFile = File(audioDir, "$safeKey.$ext.part")
        val targetFile = File(audioDir, "$safeKey.$ext")

        try {
            val request = Request.Builder()
                .url(resolvedUrl)
                .get()
                .header("User-Agent", MOBILE_USER_AGENT)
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

                // Cache artwork alongside the audio file when available
                var localArtPath: String? = null
                val artUrl = reqTrack.artworkUrl?.trim()
                if (!artUrl.isNullOrEmpty() && (artUrl.startsWith("http://") || artUrl.startsWith("https://"))) {
                    localArtPath = downloadArtworkFile(artUrl, File(artDir, "$safeKey.jpg"))
                }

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
                    fileSizeBytes = targetFile.length(),
                    downloadedAtMs = System.currentTimeMillis()
                )

                SonoraDatabase.getInstance(context).offlineDownloadDao().upsert(entity)
                onProgress(trackId, 100, entity.fileSizeBytes, entity.fileSizeBytes, "completed", null)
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
                .header("User-Agent", MOBILE_USER_AGENT)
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
