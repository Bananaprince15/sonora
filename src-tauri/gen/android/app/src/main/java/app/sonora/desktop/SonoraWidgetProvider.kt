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
 * 4x2 Liquid Glass Home Screen Widget with off-main-thread tinted glass rendering,
 * rounded album artwork, live Heart/Like toggle, and cold-start safe ForegroundService resume.
 */
class SonoraWidgetProvider : AppWidgetProvider() {

    companion object {
        const val ACTION_WIDGET_PLAY_PAUSE = "app.sonora.desktop.action.WIDGET_PLAY_PAUSE"
        const val ACTION_WIDGET_NEXT = "app.sonora.desktop.action.WIDGET_NEXT"
        const val ACTION_WIDGET_PREV = "app.sonora.desktop.action.WIDGET_PREV"
        const val ACTION_WIDGET_TOGGLE_LIKE = "app.sonora.desktop.action.WIDGET_TOGGLE_LIKE"
        const val EXTRA_OPEN_NOW_PLAYING = "open_now_playing"

        private const val RECOVERY_PREFS = "sonora_playback_recovery"
        private val widgetScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

        fun pushUpdate(context: Context) {
            val appCtx = context.applicationContext
            SonoraCompactWidgetProvider.pushUpdate(appCtx)
            val mgr = AppWidgetManager.getInstance(appCtx) ?: return
            val ids = mgr.getAppWidgetIds(ComponentName(appCtx, SonoraWidgetProvider::class.java))
            if (ids.isEmpty()) return

            widgetScope.launch {
                val state = resolveWidgetState(appCtx)
                val glassBg = WidgetArtRenderer.renderGlassCardBackground(
                    dominantHex = state.dominantHex,
                    vibrantHex = state.vibrantHex
                )
                val artBmp = WidgetArtRenderer.loadCenterCroppedBitmap(appCtx, state.artworkUrl, 240)?.let { raw ->
                    WidgetArtRenderer.renderRoundedArtwork(raw, sizePx = 240, cornerRadiusPx = 36f)
                }

                val views = RemoteViews(appCtx.packageName, R.layout.widget_sonora_4x2).apply {
                    setImageViewBitmap(R.id.widget_glass_bg, glassBg)
                    if (artBmp != null) {
                        setImageViewBitmap(R.id.widget_artwork, artBmp)
                    } else {
                        setImageViewResource(R.id.widget_artwork, R.drawable.widget_art_placeholder)
                    }
                    setTextViewText(R.id.widget_title, state.title)
                    setTextViewText(R.id.widget_artist, state.artist)
                    setImageViewResource(
                        R.id.widget_btn_play,
                        if (state.isPlaying) R.drawable.ic_widget_pause else R.drawable.ic_widget_play
                    )
                    setImageViewResource(
                        R.id.widget_btn_like,
                        if (state.liked) R.drawable.ic_heart_filled else R.drawable.ic_heart_outline
                    )

                    val openAppIntent = Intent(appCtx, MainActivity::class.java).apply {
                        flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                        putExtra(EXTRA_OPEN_NOW_PLAYING, true)
                    }
                    val openPi = PendingIntent.getActivity(
                        appCtx,
                        100,
                        openAppIntent,
                        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                    )
                    setOnClickPendingIntent(R.id.widget_artwork, openPi)
                    setOnClickPendingIntent(R.id.widget_title, openPi)

                    setOnClickPendingIntent(
                        R.id.widget_btn_prev,
                        broadcastPi(appCtx, ACTION_WIDGET_PREV, 101)
                    )
                    setOnClickPendingIntent(
                        R.id.widget_btn_play,
                        broadcastPi(appCtx, ACTION_WIDGET_PLAY_PAUSE, 102)
                    )
                    setOnClickPendingIntent(
                        R.id.widget_btn_next,
                        broadcastPi(appCtx, ACTION_WIDGET_NEXT, 103)
                    )
                    setOnClickPendingIntent(
                        R.id.widget_btn_like,
                        broadcastPi(appCtx, ACTION_WIDGET_TOGGLE_LIKE, 104)
                    )
                }

                for (id in ids) {
                    mgr.updateAppWidget(id, views)
                }
            }
        }

        private fun broadcastPi(context: Context, action: String, reqCode: Int): PendingIntent {
            val intent = Intent(context, SonoraWidgetProvider::class.java).apply {
                this.action = action
            }
            return PendingIntent.getBroadcast(
                context,
                reqCode,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
        }

        private data class WidgetState(
            val title: String,
            val artist: String,
            val artworkUrl: String?,
            val isPlaying: Boolean,
            val liked: Boolean,
            val dominantHex: String?,
            val vibrantHex: String?
        )

        private suspend fun resolveWidgetState(context: Context): WidgetState {
            val live = SonoraPlaybackCoordinator.service?.getWidgetSnapshot()
            if (live != null) {
                val liked = if (live.trackId.isNotBlank()) {
                    runCatching {
                        SonoraDatabase.getInstance(context).likedSongDao().isLiked(live.trackId)
                    }.getOrDefault(false)
                } else false
                return WidgetState(
                    title = live.title,
                    artist = live.artist,
                    artworkUrl = live.artworkUrl,
                    isPlaying = live.isPlaying,
                    liked = liked,
                    dominantHex = live.dominantHex,
                    vibrantHex = live.vibrantHex
                )
            }

            // Cold-start fallback from persisted recovery queue
            val prefs = context.getSharedPreferences(RECOVERY_PREFS, Context.MODE_PRIVATE)
            val rawQueue = prefs.getString("queue", null)
            if (!rawQueue.isNullOrBlank()) {
                try {
                    val arr = JSONArray(rawQueue)
                    if (arr.length() > 0) {
                        val idx = prefs.getInt("index", 0).coerceIn(0, arr.length() - 1)
                        val obj = arr.optJSONObject(idx)
                        if (obj != null) {
                            val id = obj.optString("id", "")
                            val liked = if (id.isNotBlank()) {
                                runCatching {
                                    SonoraDatabase.getInstance(context).likedSongDao().isLiked(id)
                                }.getOrDefault(false)
                            } else false
                            return WidgetState(
                                title = obj.optString("title", "Ready to play").ifBlank { "Ready to play" },
                                artist = obj.optString("artistName", "SONORA").ifBlank { "SONORA" },
                                artworkUrl = obj.optString("artworkPath").takeIf { it.isNotBlank() && it != "null" },
                                isPlaying = false,
                                liked = liked,
                                dominantHex = "#18365C",
                                vibrantHex = "#0A84FF"
                            )
                        }
                    }
                } catch (_: Throwable) {
                }
            }

            return WidgetState(
                title = "Ready to play",
                artist = "SONORA",
                artworkUrl = null,
                isPlaying = false,
                liked = false,
                dominantHex = "#18365C",
                vibrantHex = "#0A84FF"
            )
        }
    }

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        pushUpdate(context)
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        val action = intent.action ?: return
        if (
            action != ACTION_WIDGET_PLAY_PAUSE &&
            action != ACTION_WIDGET_NEXT &&
            action != ACTION_WIDGET_PREV &&
            action != ACTION_WIDGET_TOGGLE_LIKE
        ) {
            return
        }

        val liveService = SonoraPlaybackCoordinator.service
        if (liveService != null) {
            liveService.handleWidgetAction(action)
            return
        }

        // Safely cold-start SonoraPlaybackService to resume last persisted track
        val svcIntent = Intent(context.applicationContext, SonoraPlaybackService::class.java).apply {
            this.action = action
        }
        try {
            ContextCompat.startForegroundService(context.applicationContext, svcIntent)
        } catch (_: Throwable) {
            runCatching { context.applicationContext.startService(svcIntent) }
        }
    }
}
