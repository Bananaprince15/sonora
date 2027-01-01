package app.sonora.desktop.data

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import app.sonora.desktop.MainActivity
import app.sonora.desktop.R
import app.sonora.desktop.db.ArtistNewReleaseEntity
import app.sonora.desktop.db.SonoraDatabase
import kotlinx.coroutines.flow.first
import java.util.concurrent.TimeUnit

/**
 * Lightweight periodic WorkManager job (every 48 hours on connected network) that checks
 * followed artists for new releases and populates Library's quiet `New Releases` section.
 * Posts a single quiet notification ONLY if enabled in Settings and permission is granted.
 */
class NewReleasesWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val db = SonoraDatabase.getInstance(applicationContext)
        val followed = db.followedArtistDao().getAll()
        if (followed.isEmpty()) return Result.success()

        val discovered = mutableListOf<ArtistNewReleaseEntity>()
        for (artist in followed.take(40)) {
            val latest = runCatching {
                ArtistRepository.fetchLatestReleaseForFollowedArtist(artist)
            }.getOrNull() ?: continue
            discovered.add(latest)
            db.followedArtistDao().updateLatestRelease(artist.artistId, latest.collectionId)
        }

        if (discovered.isNotEmpty()) {
            db.artistNewReleaseDao().upsertAll(discovered)
            val cutoff = System.currentTimeMillis() - (180L * 24L * 3_600_000L)
            db.artistNewReleaseDao().pruneOlderThan(cutoff)

            val alertsEnabled = runCatching {
                SonoraPreferences.settingsSnapshot(applicationContext).first().newReleaseNotifications
            }.getOrDefault(false)
            if (alertsEnabled) {
                postQuietReleaseNotification(applicationContext, discovered)
            }
        }
        return Result.success()
    }

    private fun postQuietReleaseNotification(context: Context, releases: List<ArtistNewReleaseEntity>) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED
            ) {
                return
            }
        }
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        val channel = NotificationChannel(
            CHANNEL_ID,
            "New Releases",
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            setShowBadge(false)
        }
        nm.createNotificationChannel(channel)

        val first = releases.first()
        val body = if (releases.size == 1) {
            "${first.artistName} released \"${first.title}\""
        } else {
            "${releases.size} new releases from artists you follow"
        }

        val pi = PendingIntent.getActivity(
            context,
            4208,
            Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            },
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        val notif = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_sonora)
            .setContentTitle("New Releases Radar")
            .setContentText(body)
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setContentIntent(pi)
            .build()

        runCatching {
            NotificationManagerCompat.from(context).notify(NOTIF_ID, notif)
        }
    }

    companion object {
        private const val UNIQUE_WORK_NAME = "sonora_new_releases_radar"
        private const val CHANNEL_ID = "sonora_new_releases"
        private const val NOTIF_ID = 4208

        fun schedulePeriodic(context: Context) {
            val req = PeriodicWorkRequestBuilder<NewReleasesWorker>(48L, TimeUnit.HOURS)
                .setConstraints(
                    Constraints.Builder()
                        .setRequiredNetworkType(NetworkType.CONNECTED)
                        .build()
                )
                .build()
            runCatching {
                WorkManager.getInstance(context.applicationContext)
                    .enqueueUniquePeriodicWork(
                        UNIQUE_WORK_NAME,
                        ExistingPeriodicWorkPolicy.KEEP,
                        req
                    )
            }
        }
    }
}
