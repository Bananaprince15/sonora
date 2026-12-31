package app.sonora.desktop.data

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.Data
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import app.sonora.desktop.DownloadRequestTrack
import app.sonora.desktop.OfflineDownloadManager

/**
 * WorkManager-backed background track downloader delegating to Sonora's
 * existing OfflineDownloadManager (preserving Room offline index & 48 kHz Opus priority).
 */
class TrackDownloadWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val trackId = inputData.getString(KEY_TRACK_ID)?.trim().orEmpty()
        if (trackId.isEmpty()) return Result.failure()

        val req = DownloadRequestTrack(
            trackId = trackId,
            title = inputData.getString(KEY_TITLE).orEmpty().ifBlank { "Untitled" },
            artistName = inputData.getString(KEY_ARTIST).orEmpty().ifBlank { "Unknown Artist" },
            albumTitle = inputData.getString(KEY_ALBUM).orEmpty().ifBlank { "Single" },
            durationMs = inputData.getLong(KEY_DURATION_MS, 0L),
            sourceUri = inputData.getString(KEY_SOURCE_URI).orEmpty(),
            artworkUrl = inputData.getString(KEY_ARTWORK_URL)?.takeIf { it.isNotBlank() }
        )

        var lastPct = -1
        val outcome = OfflineDownloadManager.downloadTrack(
            context = applicationContext,
            reqTrack = req
        ) { _, pct, _, _, status, _ ->
            if (pct != lastPct && (pct == 0 || pct == 100 || pct - lastPct >= 8)) {
                lastPct = pct
                setProgressAsync(
                    workDataOf(
                        KEY_TRACK_ID to trackId,
                        KEY_PROGRESS to pct,
                        KEY_STATUS to status
                    )
                )
            }
        }

        return if (outcome.isSuccess) {
            Result.success(
                workDataOf(
                    KEY_TRACK_ID to trackId,
                    KEY_PROGRESS to 100,
                    KEY_STATUS to "completed"
                )
            )
        } else {
            val msg = outcome.exceptionOrNull()?.localizedMessage ?: "Download failed"
            Result.failure(
                workDataOf(
                    KEY_TRACK_ID to trackId,
                    KEY_STATUS to "failed",
                    KEY_ERROR to msg
                )
            )
        }
    }

    companion object {
        const val TAG = "sonora_download"
        const val KEY_TRACK_ID = "track_id"
        const val KEY_TITLE = "title"
        const val KEY_ARTIST = "artist"
        const val KEY_ALBUM = "album"
        const val KEY_DURATION_MS = "duration_ms"
        const val KEY_SOURCE_URI = "source_uri"
        const val KEY_ARTWORK_URL = "artwork_url"
        const val KEY_PROGRESS = "progress"
        const val KEY_STATUS = "status"
        const val KEY_ERROR = "error"

        fun enqueue(context: Context, track: NativeTrackItem) {
            val data: Data = workDataOf(
                KEY_TRACK_ID to track.canonicalId,
                KEY_TITLE to track.title,
                KEY_ARTIST to track.artist,
                KEY_ALBUM to track.album,
                KEY_DURATION_MS to track.durationMs,
                KEY_SOURCE_URI to (track.streamRef ?: "sonora://pending/${track.canonicalId}"),
                KEY_ARTWORK_URL to (track.artworkUrl ?: "")
            )
            val request = OneTimeWorkRequestBuilder<TrackDownloadWorker>()
                .setInputData(data)
                .setConstraints(
                    Constraints.Builder()
                        .setRequiredNetworkType(NetworkType.CONNECTED)
                        .build()
                )
                .addTag(TAG)
                .addTag("dl_${track.canonicalId}")
                .build()

            WorkManager.getInstance(context.applicationContext)
                .enqueueUniqueWork(
                    "sonora_dl_${track.canonicalId}",
                    ExistingWorkPolicy.KEEP,
                    request
                )
        }
    }
}
