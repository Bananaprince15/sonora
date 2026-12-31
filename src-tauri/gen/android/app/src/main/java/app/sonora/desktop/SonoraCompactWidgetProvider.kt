package app.sonora.desktop

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import androidx.core.content.ContextCompat
import app.sonora.desktop.db.SonoraDatabase
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import org.json.JSONArray

/**
 * 4x1 Compact Liquid Glass Home Screen Widget sharing WidgetArtRenderer
 * and live playback/like synchronization with SonoraWidgetProvider (4x2).
 */
class SonoraCompactWidgetProvider : AppWidgetProvider() {

    companion object {
        private const val RECOVERY_PREFS = "sonora_playback_recovery"
        private val widgetScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

        fun pushUpdate(context: Context) {
            val appCtx = context.applicationContext
            val mgr = AppWidgetManager.getInstance(appCtx) ?: return
            val ids = mgr.getAppWidgetIds(ComponentName(appCtx, SonoraCompactWidgetProvider::class.java))
            if (ids.isEmpty()) return

            widgetScope.launch {
                val live = SonoraPlaybackCoordinator.service?.getWidgetSnapshot()
                var title = "Ready to play"
                var artist = "SONORA"
                var artworkUrl: String? = null
                var isPlaying = false
                var liked = false
                var dominantHex: String? = "#18365C"
                var vibrantHex: String? = "#0A84FF"

                if (live != null) {
                    title = live.title
                    artist = live.artist
                    artworkUrl = live.artworkUrl
                    isPlaying = live.isPlaying
                    dominantHex = live.dominantHex
                    vibrantHex = live.vibrantHex
                    liked = if (live.trackId.isNotBlank()) {
                        runCatching {
                            SonoraDatabase.getInstance(appCtx).likedSongDao().isLiked(live.trackId)
                        }.getOrDefault(false)
                    } else false
                } else {
                    val prefs = appCtx.getSharedPreferences(RECOVERY_PREFS, Context.MODE_PRIVATE)
                    val rawQueue = prefs.getString("queue", null)
                    if (!rawQueue.isNullOrBlank()) {
                        runCatching {
                            val arr = JSONArray(rawQueue)
                            if (arr.length() > 0) {
                                val idx = prefs.getInt("index", 0).coerceIn(0, arr.length() - 1)
                                val obj = arr.optJSONObject(idx)
                                if (obj != null) {
                                    title = obj.optString("title", "Ready to play").ifBlank { "Ready to play" }
                                    artist = obj.optString("artistName", "SONORA").ifBlank { "SONORA" }
                                    artworkUrl = obj.optString("artworkPath").takeIf { it.isNotBlank() && it != "null" }
                                    val id = obj.optString("id", "")
                                    if (id.isNotBlank()) {
                                        liked = SonoraDatabase.getInstance(appCtx).likedSongDao().isLiked(id)
                                    }
                                }
                            }
                        }
                    }
                }

                val glassBg = WidgetArtRenderer.renderGlassCardBackground(
                    dominantHex = dominantHex,
                    vibrantHex = vibrantHex
                )
                val artBmp = WidgetArtRenderer.loadCenterCroppedBitmap(appCtx, artworkUrl, 160)?.let { raw ->
                    WidgetArtRenderer.renderRoundedArtwork(raw, sizePx = 160, cornerRadiusPx = 24f)
                }

                val openAppIntent = Intent(appCtx, MainActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                    putExtra(SonoraWidgetProvider.EXTRA_OPEN_NOW_PLAYING, true)
                }
                val openPi = PendingIntent.getActivity(
                    appCtx,
                    200,
                    openAppIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )

                val views = RemoteViews(appCtx.packageName, R.layout.widget_sonora_4x1).apply {
                    setImageViewBitmap(R.id.widget_compact_bg, glassBg)
                    if (artBmp != null) {
                        setImageViewBitmap(R.id.widget_compact_art, artBmp)
                    } else {
                        setImageViewResource(R.id.widget_compact_art, R.drawable.widget_art_placeholder)
                    }
                    setTextViewText(R.id.widget_compact_title, title)
                    setTextViewText(R.id.widget_compact_artist, artist)
                    setImageViewResource(
                        R.id.widget_compact_play,
                        if (isPlaying) R.drawable.ic_widget_pause else R.drawable.ic_widget_play
                    )
                    setImageViewResource(
                        R.id.widget_compact_like,
                        if (liked) R.drawable.ic_heart_filled else R.drawable.ic_heart_outline
                    )
                    setOnClickPendingIntent(R.id.widget_compact_art, openPi)
                    setOnClickPendingIntent(R.id.widget_compact_title, openPi)
                    setOnClickPendingIntent(
                        R.id.widget_compact_play,
                        broadcastPi(appCtx, SonoraWidgetProvider.ACTION_WIDGET_PLAY_PAUSE, 202)
                    )
                    setOnClickPendingIntent(
                        R.id.widget_compact_next,
                        broadcastPi(appCtx, SonoraWidgetProvider.ACTION_WIDGET_NEXT, 203)
                    )
                    setOnClickPendingIntent(
                        R.id.widget_compact_like,
                        broadcastPi(appCtx, SonoraWidgetProvider.ACTION_WIDGET_TOGGLE_LIKE, 204)
                    )
                }

                for (id in ids) {
                    mgr.updateAppWidget(id, views)
                }
            }
        }

        private fun broadcastPi(context: Context, action: String, reqCode: Int): PendingIntent {
            val intent = Intent(context, SonoraCompactWidgetProvider::class.java).apply {
                this.action = action
            }
            return PendingIntent.getBroadcast(
                context,
                reqCode,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
        }
    }

    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        pushUpdate(context)
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        val act = intent.action ?: return
        if (act == SonoraWidgetProvider.ACTION_WIDGET_PLAY_PAUSE ||
            act == SonoraWidgetProvider.ACTION_WIDGET_NEXT ||
            act == SonoraWidgetProvider.ACTION_WIDGET_PREV ||
            act == SonoraWidgetProvider.ACTION_WIDGET_TOGGLE_LIKE
        ) {
            val liveService = SonoraPlaybackCoordinator.service
            if (liveService != null) {
                liveService.handleWidgetAction(act)
                return
            }
            if (act == SonoraWidgetProvider.ACTION_WIDGET_TOGGLE_LIKE) {
                val pending = goAsync()
                val appCtx = context.applicationContext
                widgetScope.launch {
                    try {
                        SonoraWidgetProvider.togglePersistedActiveLikeOffline(appCtx)
                        SonoraWidgetProvider.pushUpdate(appCtx)
                    } finally {
                        pending.finish()
                    }
                }
                return
            }
            SonoraWidgetProvider.safeStartServiceForWidgetAction(context, act)
        }
    }
}
