package app.sonora.desktop

import android.Manifest
import android.app.ForegroundServiceStartNotAllowedException
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.media.AudioMixerAttributes
import android.media.audiofx.Visualizer
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.util.Base64
import android.util.Log
import androidx.annotation.OptIn
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.Tracks
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.HttpDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.session.CacheBitmapLoader
import androidx.media3.session.CommandButton
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionResult
import app.sonora.desktop.db.LikedSongEntity
import app.sonora.desktop.db.ListeningEventEntity
import app.sonora.desktop.db.PlayHistoryEntity
import app.sonora.desktop.db.SonoraDatabase
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.atomic.AtomicLong
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin

data class AndroidQueueTrack(
    val id: String,
    val title: String,
    val artistName: String,
    val albumTitle: String,
    val sourceUri: String,
    val artworkPath: String?,
    val durationMs: Long,
    val codec: String? = null,
    val bitrateKbps: Int? = null,
    val sampleRateHz: Int? = null,
    val matchedRemoteId: String? = null,
    val serverIndex: Int = 0,
    val fallbackStreamUris: List<String> = emptyList(),
    val fallbackMimeTypes: List<String?> = emptyList(),
    val providerId: String = "remote_api",
    val loudnessDb: Float? = null,
    val sourceTag: String? = null,
    val bitDepth: Int? = null,
    val trackNumber: Int = 0
)

data class WidgetTrackSnapshot(
    val trackId: String,
    val title: String,
    val artist: String,
    val artworkUrl: String?,
    val isPlaying: Boolean,
    val dominantHex: String?,
    val vibrantHex: String?
)

/**
 * Thread-safe coordinator linking SonoraPlaybackService (Media3 Foreground Service)
 * with SonoraAndroidBridge (WebView UI) and SonoraWidgetProvider.
 */
object SonoraPlaybackCoordinator {
    private val mainHandler = Handler(Looper.getMainLooper())
    @Volatile
    var service: SonoraPlaybackService? = null
    var snapshotListener: ((String) -> Unit)? = null
    var fullSnapshotListener: ((String) -> Unit)? = null
    /** Tiny 1s `{p,t,b,buf}` progress ticks; never carries the queue. */
    var tickListener: ((String) -> Unit)? = null
    var downloadProgressListener: ((String) -> Unit)? = null
    var likedSongsListener: ((String) -> Unit)? = null
    var openNowPlayingListener: (() -> Unit)? = null

    @Volatile
    var latestSnapshotJson: String = JSONObject().apply {
        put("status", "stopped")
        put("positionMs", 0)
        put("durationMs", 0)
    }.toString()

    @Volatile
    var latestFullSnapshotJson: String = JSONObject().apply {
        put("currentTrack", JSONObject.NULL)
        put("queue", JSONArray())
        put("currentIndex", -1)
        put("queueIndex", -1)
        put("positionMs", 0L)
        put("durationMs", 0L)
        put("syncEpochMs", System.currentTimeMillis())
        put("status", "stopped")
        put("isPlaying", false)
        put("isBuffering", false)
        put("isLiked", false)
        put("shuffleMode", false)
        put("shuffle", false)
        put("repeatMode", "off")
        put("autoplayEnabled", true)
        put("audioFormatSpec", JSONObject.NULL)
        put("audioQualityLabel", JSONObject.NULL)
        put("sleepTimerRemainingMs", 0L)
        put("activeEqPreset", "Flat")
        put("playbackSpeed", 1.0)
        put("volume", 0.85)
        put("muted", false)
        put("error", JSONObject.NULL)
    }.toString()

    /** Additive reactive flows for the native Jetpack Compose UI layer. */
    val fullSnapshotFlow = MutableStateFlow(latestFullSnapshotJson)
    val tickFlow = MutableStateFlow("")
    val openNowPlayingFlow = MutableSharedFlow<Unit>(extraBufferCapacity = 4)
    val sponsorSkipFlow = MutableSharedFlow<SponsorSkipEvent>(extraBufferCapacity = 4)
    val ambientStateFlow = MutableStateFlow(AmbientMixerState())

    fun getAdjustedFullSnapshotJson(): String {
        return try {
            val obj = JSONObject(latestFullSnapshotJson)
            val now = System.currentTimeMillis()
            val syncEpoch = obj.optLong("syncEpochMs", now)
            val delta = (now - syncEpoch).coerceIn(0L, 12 * 3_600_000L)
            val isPlaying = obj.optBoolean("isPlaying", false)
            val speed = obj.optDouble("playbackSpeed", 1.0).coerceIn(0.5, 2.0)
            val dur = obj.optLong("durationMs", 0L).coerceAtLeast(0L)
            if (isPlaying && delta > 0L) {
                val adv = obj.optLong("positionMs", 0L) + (delta * speed).toLong()
                obj.put("positionMs", if (dur > 0L) adv.coerceAtMost(dur) else adv)
                obj.put("syncEpochMs", now)
            }
            val sleepEndAt = if (obj.has("sleepTimerEndAtMs") && !obj.isNull("sleepTimerEndAtMs")) {
                obj.optLong("sleepTimerEndAtMs", 0L)
            } else 0L
            val sleepRem = if (sleepEndAt > now) (sleepEndAt - now) else 0L
            obj.put("sleepTimerRemainingMs", sleepRem)
            obj.toString()
        } catch (_: Throwable) {
            latestFullSnapshotJson
        }
    }

    fun ensureServiceStarted(
        context: Context,
        requireForeground: Boolean = false,
        onReady: (SonoraPlaybackService) -> Unit
    ) {
        mainHandler.post {
            val appCtx = context.applicationContext
            val intent = Intent(appCtx, SonoraPlaybackService::class.java)
            if (requireForeground) {
                try {
                    ContextCompat.startForegroundService(appCtx, intent)
                } catch (fgsErr: Throwable) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && fgsErr is ForegroundServiceStartNotAllowedException) {
                        Log.w("SonoraFGS", "startForegroundService blocked by OS background policy", fgsErr)
                        runCatching { appCtx.startService(intent) }
                    } else {
                        Log.w("SonoraFGS", "startForegroundService failed; falling back to startService: ${fgsErr.message}")
                        runCatching { appCtx.startService(intent) }
                    }
                }
            }
            val existing = service
            if (existing != null) {
                onReady(existing)
                return@post
            }
            pendingActions.add(onReady)
            if (!requireForeground) {
                try {
                    appCtx.startService(intent)
                } catch (err: Throwable) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && err is ForegroundServiceStartNotAllowedException) {
                        Log.w("SonoraFGS", "startService blocked by OS background policy", err)
                    } else {
                        try {
                            ContextCompat.startForegroundService(appCtx, intent)
                        } catch (fgsErr: Throwable) {
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && fgsErr is ForegroundServiceStartNotAllowedException) {
                                Log.w("SonoraFGS", "startForegroundService blocked by OS background policy", fgsErr)
                            } else {
                                Log.w("SonoraFGS", "Unable to start playback service: ${fgsErr.message}")
                            }
                        }
                    }
                }
            }
        }
    }

    private val pendingActions = mutableListOf<(SonoraPlaybackService) -> Unit>()

    fun onServiceReady(instance: SonoraPlaybackService) {
        service = instance
        val copy = pendingActions.toList()
        pendingActions.clear()
        for (action in copy) {
            action(instance)
        }
    }

    fun onServiceDestroyed(instance: SonoraPlaybackService) {
        if (service === instance) {
            service = null
        }
    }

    fun emitSnapshot(json: String) {
        latestSnapshotJson = json
        snapshotListener?.invoke(json)
    }

    fun emitTick(json: String) {
        tickFlow.value = json
        tickListener?.invoke(json)
    }

    fun emitFullSnapshot(compactJson: String, fullJson: String) {
        latestSnapshotJson = compactJson
        latestFullSnapshotJson = fullJson
        fullSnapshotFlow.value = fullJson
        snapshotListener?.invoke(compactJson)
        fullSnapshotListener?.invoke(fullJson)
    }

    fun emitDownloadProgress(json: String) {
        downloadProgressListener?.invoke(json)
    }

    fun emitLikedSongs(json: String) {
        likedSongsListener?.invoke(json)
    }

    fun emitOpenNowPlaying() {
        openNowPlayingFlow.tryEmit(Unit)
        openNowPlayingListener?.invoke()
    }

    fun emitSponsorSkip(event: SponsorSkipEvent) {
        sponsorSkipFlow.tryEmit(event)
    }
}

/**
 * Native Android Foreground Media Playback Service powered by AndroidX Media3 ExoPlayer.
 * - Smooth DefaultLoadControl (15s/60s/2.5s/5s) + 15s/25s HTTP timeouts
 * - Startup-only stall watchdog (cancelled at STATE_READY or pos > 0)
 * - Mid-song transient IO recovery (resumePos preserved without restarting from 0:00)
 * - True in-place ExoPlayer queue mutations (add/play-next/move/remove never restart active track)
 * - Full System MediaSession with 512x512 artwork loader, custom Heart/Like action, and 4x2 Widget sync
 * - Optional bass-reactive Visualizer (only when RECORD_AUDIO is already granted; never prompts)
 */
class SonoraPlaybackService : MediaSessionService() {

    companion object {
        private const val PREFS_NAME = "sonora_playback_recovery"
        private const val TAG = "SonoraPlayback"
        const val CUSTOM_CMD_TOGGLE_LIKE = "SONORA_TOGGLE_LIKE"
        const val PLAYBACK_CHANNEL_ID = "sonora_media_playback"
        const val ACTION_FOCUS_PLAY_PAUSE = "app.sonora.desktop.action.FOCUS_PLAY_PAUSE"
        const val ACTION_FOCUS_STOP = "app.sonora.desktop.action.FOCUS_STOP"
        private const val FOCUS_NOTIF_ID = 4207
        private const val PENDING_SCHEME_PREFIX = "sonora://pending/"
        private const val STARTUP_STALL_TIMEOUT_MS = 14_000L

        @Volatile
        var instance: SonoraPlaybackService? = null
    }

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private lateinit var activePlayer: ExoPlayer
    private lateinit var crossfadeEngine: CrossfadeEngine
    private var mediaSession: MediaSession? = null
    private val balanceProcessor = StereoBalanceAudioProcessor()
    private val audioEffects = SonoraAudioDspEngine()
    private val handler = Handler(Looper.getMainLooper())

    private var queueTracks: MutableList<AndroidQueueTrack> = mutableListOf()
    private var crossfadeMs: Int = RemoteServerPrefs.DEFAULT_CROSSFADE_MS
    private var gaplessEnabled: Boolean = true
    private var skipSponsorBlockEnabled: Boolean = true
    private var userVolume: Float = 0.85f
    private var isMuted: Boolean = false
    private var currentPlaybackSpeed: Float = 1.0f
    private var currentPlaybackPitch: Float = 1.0f
    private var lockPitchEnabled: Boolean = true
    private var sleepTimerEndOfTrack: Boolean = false
    private var sleepTimerEndAtMs: Long = 0L
    private var skipSilenceEnabled: Boolean = false
    private var usbBitPerfectEnabled: Boolean = false
    private var usbBitPerfectActive: Boolean = false
    private var audioManagerRef: AudioManager? = null
    private var lastAudioAttrs: AudioAttributes? = null
    private var lastError: String? = null
    private var activeAudioQuality: AudioQualityInfo? = null
    private var activePalette: ArtworkDynamicPalette? = null
    private var lastPaletteArtwork: String? = null
    private var activeTrackLiked: Boolean = false
    private var lastPreloadedTrackId: String? = null

    private var focusWakeLock: PowerManager.WakeLock? = null
    private val ambientEngine = AmbientNoiseEngine { next ->
        SonoraPlaybackCoordinator.ambientStateFlow.value = next
    }
    private val focusTimerTicker = object : Runnable {
        override fun run() {
            val endAt = ambientEngine.currentState().timerEndAtMs
            if (endAt <= 0L) return
            val rem = endAt - System.currentTimeMillis()
            if (rem <= 0L) {
                stopAmbientMixer()
                return
            }
            if (rem <= 5_000L) {
                ambientEngine.setFadeMultiplier((rem.toFloat() / 5_000f).coerceIn(0f, 1f))
            } else {
                ambientEngine.setFadeMultiplier(1f)
            }
            handler.postDelayed(this, 200L)
        }
    }

    // SponsorBlock non-music intro/outro skip state
    @Volatile
    private var activeSponsorSegments: List<SponsorSegment> = emptyList()
    private val suppressedSponsorUuids = mutableSetOf<String>()
    private var lastSponsorFetchedKey: String? = null

    // Optional passive Visualizer bass telemetry (0f..1f)
    private var visualizer: Visualizer? = null
    @Volatile
    private var currentBassEnergy: Float = 0f

    // Saved secondary deck builder inputs for lazy CrossfadeEngine instantiation
    private var cachedRenderersFactory: DefaultRenderersFactory? = null
    private var cachedMediaSourceFactory: DefaultMediaSourceFactory? = null
    private var cachedLoadControl: DefaultLoadControl? = null

    // Auto-failover / retry / mid-song recovery state per track
    private val retryAttemptsByTrack = mutableMapOf<String, Int>()
    private val midSongIoRecoveredByTrack = mutableSetOf<String>()
    private val triedCandidateIdsByTrack = mutableMapOf<String, MutableSet<String>>()
    private val triedStreamUrlsByTrack = mutableMapOf<String, MutableSet<String>>()
    private val resolvingQueuedIds = mutableSetOf<String>()

    // Listening stats tracker (30s or 50% rule -> play_history)
    private var activeTrackStartedAtMs: Long = 0L
    private var activeTrackAccumulatedMs: Long = 0L
    private var activeTrackLastTickMs: Long = 0L
    private var activeTrackHistoryRowId: Long = -1L
    private var activeTrackRef: AndroidQueueTrack? = null

    // Production hardening: monotonic requestId, single-retry stream refresh, pause age, thread-safe caches
    private val activeRequestId = AtomicLong(0L)
    private val streamRefreshRetriedByTrack = mutableSetOf<String>()
    private var pausedAtElapsedMs: Long = 0L
    @Volatile
    private var cachedWidgetSnapshot: WidgetTrackSnapshot? = null
    @Volatile
    private var isPlayerCurrentlyPlaying: Boolean = false
    private var autoplayEnabled: Boolean = true
    private var activeEqPresetName: String = "Flat"

    // ConnectivityManager Wi-Fi <-> Mobile Data handoff monitoring (active ONLY while remote item loaded)
    private var connectivityManager: ConnectivityManager? = null
    private var networkCallbackRegistered: Boolean = false
    private var lastValidatedNetworkHandle: Long? = null
    private var pendingNetworkRecoveryTrackId: String? = null
    private var pendingNetworkRecoveryPosMs: Long = 0L
    private var pendingNetworkRecoveryWasPlaying: Boolean = true
    private var pendingNetworkRecoveryReqId: Long = -1L

    private val networkHandoffRecoveryRunnable = Runnable {
        if (!this::activePlayer.isInitialized) return@Runnable
        val idx = activePlayer.currentMediaItemIndex
        val track = queueTracks.getOrNull(idx) ?: return@Runnable
        if (track.sourceUri.startsWith("file://") || track.sourceUri.startsWith("content://")) return@Runnable
        val stalled = (activePlayer.playbackState == Player.STATE_BUFFERING || activePlayer.playbackState == Player.STATE_IDLE) &&
            activePlayer.playWhenReady
        if (!stalled) return@Runnable
        if (streamRefreshRetriedByTrack.add(track.id)) {
            val resumePos = activePlayer.currentPosition.coerceAtLeast(0L)
            val reqId = activeRequestId.get()
            Log.i(TAG, "Network handoff stall recovery triggered for track=${track.id} at ${resumePos}ms")
            recoverTrackWithFreshStream(
                idx = idx,
                track = track,
                resumePositionMs = resumePos,
                wasPlaying = true,
                requestId = reqId,
                originalError = PlaybackException(
                    "Network handoff stalled stream",
                    null,
                    PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED
                )
            )
        }
    }

    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onCapabilitiesChanged(network: Network, networkCapabilities: NetworkCapabilities) {
            val validated = networkCapabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
                networkCapabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
            if (!validated) return
            val newHandle = network.networkHandle
            handler.post {
                val prevHandle = lastValidatedNetworkHandle
                lastValidatedNetworkHandle = newHandle
                if (!this@SonoraPlaybackService::activePlayer.isInitialized) return@post

                // 1) Resume a deferred HTTP/IO error recovery captured while offline
                val pendingId = pendingNetworkRecoveryTrackId
                if (pendingId != null && pendingNetworkRecoveryReqId == activeRequestId.get()) {
                    val idx = activePlayer.currentMediaItemIndex
                    val track = queueTracks.getOrNull(idx)
                    val pos = pendingNetworkRecoveryPosMs
                    val wasPlaying = pendingNetworkRecoveryWasPlaying
                    val reqId = pendingNetworkRecoveryReqId
                    clearPendingNetworkRecovery()
                    if (track != null && track.id == pendingId) {
                        recoverTrackWithFreshStream(
                            idx = idx,
                            track = track,
                            resumePositionMs = pos,
                            wasPlaying = wasPlaying,
                            requestId = reqId,
                            originalError = PlaybackException(
                                "Stream interrupted during network switch",
                                null,
                                PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED
                            )
                        )
                    }
                    return@post
                }

                // 2) Detect Wi-Fi <-> Mobile Data handoff while actively buffering/stalled on remote stream
                if (prevHandle != null && prevHandle != newHandle) {
                    val track = queueTracks.getOrNull(activePlayer.currentMediaItemIndex)
                    val isRemote = track != null &&
                        !track.sourceUri.startsWith("file://") &&
                        !track.sourceUri.startsWith("content://")
                    if (isRemote && activePlayer.playWhenReady && activePlayer.playbackState != Player.STATE_READY) {
                        handler.removeCallbacks(networkHandoffRecoveryRunnable)
                        handler.postDelayed(networkHandoffRecoveryRunnable, 1_800L)
                    }
                }
            }
        }
    }

    private inline fun runOnMain(crossinline block: () -> Unit) {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            block()
        } else {
            handler.post { block() }
        }
    }

    private fun clearPendingNetworkRecovery() {
        pendingNetworkRecoveryTrackId = null
        pendingNetworkRecoveryPosMs = 0L
        pendingNetworkRecoveryWasPlaying = true
        pendingNetworkRecoveryReqId = -1L
    }

    private fun isNetworkValidated(): Boolean {
        return try {
            val cm = connectivityManager ?: (getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager)
                .also { connectivityManager = it } ?: return true
            val active = cm.activeNetwork ?: return false
            val caps = cm.getNetworkCapabilities(active) ?: return false
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
                caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
        } catch (_: Throwable) {
            true
        }
    }

    private fun updateNetworkCallbackRegistration() {
        val active = if (this::activePlayer.isInitialized) {
            queueTracks.getOrNull(activePlayer.currentMediaItemIndex)
        } else null
        val shouldRegister = active != null &&
            !active.sourceUri.startsWith("file://") &&
            !active.sourceUri.startsWith("content://")

        val cm = connectivityManager ?: (getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager)
            .also { connectivityManager = it } ?: return

        if (shouldRegister && !networkCallbackRegistered) {
            try {
                val req = NetworkRequest.Builder()
                    .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                    .build()
                cm.registerNetworkCallback(req, networkCallback)
                networkCallbackRegistered = true
                lastValidatedNetworkHandle = cm.activeNetwork?.networkHandle
            } catch (err: Throwable) {
                Log.w(TAG, "registerNetworkCallback failed: ${err.message}")
            }
        } else if (!shouldRegister && networkCallbackRegistered) {
            unregisterNetworkCallbackSafely()
        }
    }

    private fun unregisterNetworkCallbackSafely() {
        handler.removeCallbacks(networkHandoffRecoveryRunnable)
        clearPendingNetworkRecovery()
        if (!networkCallbackRegistered) return
        try {
            connectivityManager?.unregisterNetworkCallback(networkCallback)
        } catch (_: Throwable) {
        } finally {
            networkCallbackRegistered = false
        }
    }

    private val sleepTimerTicker = object : Runnable {
        override fun run() {
            if (sleepTimerEndAtMs <= 0L || !this@SonoraPlaybackService::activePlayer.isInitialized) return
            val remainingMs = sleepTimerEndAtMs - System.currentTimeMillis()
            if (remainingMs <= 0L) {
                sleepTimerEndAtMs = 0L
                activePlayer.playWhenReady = false
                activePlayer.volume = if (isMuted) 0f else userVolume
                broadcastSnapshot(persist = true)
                return
            }
            if (remainingMs <= 8_000L && !isMuted && !crossfadeEngine.isCrossfading) {
                val factor = (remainingMs.toFloat() / 8_000f).coerceIn(0f, 1f)
                activePlayer.volume = userVolume * factor
            }
            handler.postDelayed(this, 200L)
        }
    }

    private val startupStallWatchdog = Runnable {
        if (!this::activePlayer.isInitialized) return@Runnable
        if (activePlayer.playbackState == Player.STATE_BUFFERING && activePlayer.currentPosition == 0L && activePlayer.playWhenReady) {
            Log.w(TAG, "Startup stall watchdog fired at pos=0ms; attempting failover")
            val timeoutErr = PlaybackException(
                "Stream buffering timed out",
                null,
                PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT
            )
            handlePlaybackErrorWithFailover(timeoutErr)
        }
    }

    private val progressTicker = object : Runnable {
        override fun run() {
            val now = System.currentTimeMillis()
            if (this@SonoraPlaybackService::activePlayer.isInitialized && activePlayer.isPlaying) {
                if (activeTrackLastTickMs > 0L) {
                    activeTrackAccumulatedMs += (now - activeTrackLastTickMs).coerceIn(0L, 1_500L)
                }
                activeTrackLastTickMs = now
                maybeRecordPlayHistory(completed = false)
            } else {
                activeTrackLastTickMs = 0L
            }

            if (this@SonoraPlaybackService::crossfadeEngine.isInitialized && !crossfadeEngine.isCrossfading) {
                maybePrepareOrStartCrossfade()
            }
            if (activePlayer.currentPosition > 0L) {
                handler.removeCallbacks(startupStallWatchdog)
            }

            val dur = activePlayer.duration
            val pos = activePlayer.currentPosition

            // SponsorBlock non-music intro/outro automatic skip
            if (
                skipSponsorBlockEnabled &&
                this@SonoraPlaybackService::crossfadeEngine.isInitialized &&
                !crossfadeEngine.isCrossfading &&
                activePlayer.isPlaying &&
                activeSponsorSegments.isNotEmpty()
            ) {
                val activeTrack = queueTracks.getOrNull(activePlayer.currentMediaItemIndex)
                val hit = activeSponsorSegments.firstOrNull { seg ->
                    seg.uuid !in suppressedSponsorUuids &&
                        pos >= seg.startMs &&
                        pos < seg.endMs - 400L
                }
                if (hit != null && activeTrack != null) {
                    suppressedSponsorUuids.add(hit.uuid)
                    val isOutro = dur > 0L && dur != C.TIME_UNSET && hit.endMs >= dur - 1_500L
                    val label = if (isOutro) "Skipped non-music outro" else "Skipped non-music intro"
                    SonoraPlaybackCoordinator.emitSponsorSkip(
                        SponsorSkipEvent(
                            uuid = hit.uuid,
                            trackId = activeTrack.id,
                            startMs = hit.startMs,
                            endMs = hit.endMs,
                            label = label
                        )
                    )
                    if (isOutro && activePlayer.hasNextMediaItem()) {
                        skipNext()
                        return
                    } else {
                        activePlayer.seekTo(hit.endMs.coerceAtLeast(0L))
                    }
                }
            }

            // Zero-gap next-track preload at 20s remaining (or 75% on short tracks)
            if (dur > 0L && dur != C.TIME_UNSET && pos >= 0L) {
                val remaining = dur - pos
                val shouldPreload = remaining <= 20_000L || (dur < 60_000L && pos >= (dur * 3L) / 4L)
                if (shouldPreload) {
                    val nextTrack = queueTracks.getOrNull(activePlayer.currentMediaItemIndex + 1)
                    if (nextTrack != null && nextTrack.id != lastPreloadedTrackId && isPendingTrack(nextTrack)) {
                        lastPreloadedTrackId = nextTrack.id
                        prefetchUpcomingPendingTrack()
                    }
                }
            }
            // Perf: only a tiny tick (no queue JSON) every ~1000ms while playing; zero ticks when paused.
            broadcastTickThrottled(now)
            if (this@SonoraPlaybackService::activePlayer.isInitialized && activePlayer.isPlaying && !crossfadeEngine.isCrossfading) {
                handler.postDelayed(this, 250L)
            }
        }
    }

    @OptIn(UnstableApi::class)
    private fun createExoPlayerInstance(
        renderersFactory: DefaultRenderersFactory,
        mediaSourceFactory: DefaultMediaSourceFactory,
        loadControl: DefaultLoadControl,
        audioAttrs: AudioAttributes,
        handleAudioFocus: Boolean
    ): ExoPlayer {
        val instance = ExoPlayer.Builder(this, renderersFactory)
            .setLoadControl(loadControl)
            .setMediaSourceFactory(mediaSourceFactory)
            .setAudioAttributes(audioAttrs, handleAudioFocus)
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .build()
        val effectivePitch = if (lockPitchEnabled) 1.0f else currentPlaybackPitch
        if (currentPlaybackSpeed != 1.0f || effectivePitch != 1.0f) {
            instance.playbackParameters = PlaybackParameters(currentPlaybackSpeed, effectivePitch)
        }

        instance.addListener(object : Player.Listener {
            override fun onAudioSessionIdChanged(audioSessionId: Int) {
                if (instance === activePlayer) {
                    audioEffects.attachToSession(audioSessionId)
                    attachOptionalVisualizer(audioSessionId)
                }
            }

            override fun onTracksChanged(tracks: Tracks) {
                if (instance !== activePlayer) return
                activeAudioQuality = MusicPlayerController.extractActiveAudioQuality(tracks)
                val active = queueTracks.getOrNull(activePlayer.currentMediaItemIndex)
                activeAudioQuality?.let { q ->
                    PlaybackLogBuffer.log(
                        source = active?.sourceTag ?: "ExoPlayer",
                        videoId = active?.matchedRemoteId ?: active?.id,
                        mime = q.mimeType,
                        bitrateKbps = q.bitrateKbps,
                        sampleRateHz = q.sampleRateHz,
                        message = "Decoded ${q.formatBadge()}${if (q.isHiRes) " [HI-RES]" else if (q.isLossless) " [LOSSLESS]" else ""}"
                    )
                }
                balanceProcessor.updateParameters(
                    balanceValue = currentBalance,
                    mono = currentMonoDownmix,
                    preampDb = currentPreampDb,
                    normalizationEnabled = currentNormalizationEnabled,
                    replayGainDb = 0f,
                    trackLoudnessDb = active?.loudnessDb
                )
                refreshUsbBitPerfectMixer()
                broadcastSnapshot(persist = false)
            }

            override fun onIsPlayingChanged(isPlaying: Boolean) {
                if (instance !== activePlayer) return
                isPlayerCurrentlyPlaying = isPlaying
                handler.removeCallbacks(progressTicker)
                if (isPlaying) {
                    pausedAtElapsedMs = 0L
                    handler.removeCallbacks(startupStallWatchdog)
                    handler.removeCallbacks(networkHandoffRecoveryRunnable)
                    audioEffects.attachToSession(activePlayer.audioSessionId)
                    attachOptionalVisualizer(activePlayer.audioSessionId)
                    if (activeTrackStartedAtMs == 0L) {
                        activeTrackStartedAtMs = System.currentTimeMillis()
                        activeTrackRef = queueTracks.getOrNull(activePlayer.currentMediaItemIndex)
                    }
                    activeTrackLastTickMs = System.currentTimeMillis()
                    ensureMediaSessionRegisteredAndNotified()
                    handler.post(progressTicker)
                } else {
                    if (activePlayer.mediaItemCount > 0) {
                        pausedAtElapsedMs = SystemClock.elapsedRealtime()
                    }
                    if (activeTrackLastTickMs > 0L) {
                        activeTrackAccumulatedMs += (System.currentTimeMillis() - activeTrackLastTickMs).coerceIn(0L, 1_500L)
                        activeTrackLastTickMs = 0L
                    }
                    currentBassEnergy = 0f
                }
                broadcastSnapshot(persist = true)
                SonoraWidgetProvider.pushUpdate(applicationContext)
            }

            override fun onPlaybackStateChanged(playbackState: Int) {
                if (instance !== activePlayer) return
                when (playbackState) {
                    Player.STATE_BUFFERING -> {
                        if (activePlayer.currentPosition == 0L && activePlayer.playWhenReady) {
                            handler.removeCallbacks(startupStallWatchdog)
                            handler.postDelayed(startupStallWatchdog, STARTUP_STALL_TIMEOUT_MS)
                        }
                    }
                    Player.STATE_READY -> {
                        handler.removeCallbacks(startupStallWatchdog)
                        handler.removeCallbacks(networkHandoffRecoveryRunnable)
                    }
                    Player.STATE_ENDED -> {
                        handler.removeCallbacks(startupStallWatchdog)
                        handler.removeCallbacks(networkHandoffRecoveryRunnable)
                        maybeRecordPlayHistory(completed = true)
                        flushActiveListeningEvent()
                        if (sleepTimerEndOfTrack) {
                            sleepTimerEndOfTrack = false
                            activePlayer.playWhenReady = false
                        }
                    }
                    Player.STATE_IDLE -> {
                        handler.removeCallbacks(startupStallWatchdog)
                    }
                }
                broadcastSnapshot(persist = true)
            }

            override fun onPositionDiscontinuity(
                oldPosition: Player.PositionInfo,
                newPosition: Player.PositionInfo,
                reason: Int
            ) {
                if (instance !== activePlayer) return
                broadcastSnapshot(persist = false)
            }

            override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
                if (instance !== activePlayer) return
                activeRequestId.incrementAndGet()
                pausedAtElapsedMs = 0L
                handler.removeCallbacks(startupStallWatchdog)
                handler.removeCallbacks(networkHandoffRecoveryRunnable)
                clearPendingNetworkRecovery()
                val dur = activePlayer.duration
                val wasNearEnd = reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO || (dur > 0L && activeTrackAccumulatedMs >= (dur * 9L) / 10L)
                maybeRecordPlayHistory(completed = wasNearEnd)
                flushActiveListeningEvent()
                if (sleepTimerEndOfTrack && reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO) {
                    sleepTimerEndOfTrack = false
                    activePlayer.playWhenReady = false
                }
                activeAudioQuality = null
                activeTrackAccumulatedMs = 0L
                activeTrackLastTickMs = if (activePlayer.isPlaying) System.currentTimeMillis() else 0L
                activeTrackHistoryRowId = -1L
                lastPreloadedTrackId = null
                val curIdx = activePlayer.currentMediaItemIndex
                val nextTrack = queueTracks.getOrNull(curIdx)
                activeTrackRef = nextTrack
                activeTrackStartedAtMs = if (activePlayer.isPlaying) System.currentTimeMillis() else 0L
                updateNetworkCallbackRegistration()
                extractPaletteAsync(nextTrack?.artworkPath)
                refreshActiveTrackLikeState()
                refreshUsbBitPerfectMixer()
                suppressedSponsorUuids.clear()
                activeSponsorSegments = emptyList()
                lastSponsorFetchedKey = null
                if (nextTrack != null && !isPendingTrack(nextTrack)) {
                    fetchSponsorSegmentsForTrack(nextTrack)
                }
                if (nextTrack != null && isPendingTrack(nextTrack)) {
                    resolveQueuedTrackAsync(nextTrack, playWhenReady = activePlayer.playWhenReady)
                } else {
                    prefetchUpcomingPendingTrack()
                }
                broadcastSnapshot(persist = true)
                SonoraWidgetProvider.pushUpdate(applicationContext)
            }

            override fun onShuffleModeEnabledChanged(shuffleModeEnabled: Boolean) {
                if (instance !== activePlayer) return
                broadcastSnapshot(persist = true)
            }

            override fun onRepeatModeChanged(repeatMode: Int) {
                if (instance !== activePlayer) return
                broadcastSnapshot(persist = true)
            }

            override fun onPlayerError(error: PlaybackException) {
                if (instance !== activePlayer) return
                handler.removeCallbacks(startupStallWatchdog)
                handlePlaybackErrorWithFailover(error)
            }
        })
        return instance
    }

    @OptIn(UnstableApi::class)
    override fun onCreate() {
        super.onCreate()
        instance = this

        // Explicitly create low-importance playback notification channel before MediaSession starts
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(NotificationManager::class.java)
            if (nm != null && nm.getNotificationChannel(PLAYBACK_CHANNEL_ID) == null) {
                val ch = NotificationChannel(
                    PLAYBACK_CHANNEL_ID,
                    getString(R.string.playback_notification_channel_name),
                    NotificationManager.IMPORTANCE_LOW
                ).apply {
                    setShowBadge(false)
                    setSound(null, null)
                    enableVibration(false)
                    lockscreenVisibility = Notification.VISIBILITY_PUBLIC
                }
                nm.createNotificationChannel(ch)
            }
        }

        // Clean monochrome Sonora vector icon in system notification shade
        setMediaNotificationProvider(
            DefaultMediaNotificationProvider.Builder(this)
                .setChannelId(PLAYBACK_CHANNEL_ID)
                .setChannelName(R.string.playback_notification_channel_name)
                .build()
                .apply {
                    setSmallIcon(R.drawable.ic_stat_sonora)
                }
        )

        setListener(object : Listener {
            override fun onForegroundServiceStartNotAllowedException() {
                Log.w(TAG, "Media3 FGS start blocked by OS background policy")
            }
        })

        // Track current audio parameters for peak-safe loudness normalization
        skipSilenceEnabled = RemoteServerPrefs.getSkipSilenceEnabled(this)
        usbBitPerfectEnabled = RemoteServerPrefs.getUsbBitPerfectEnabled(this)
        currentNormalizationEnabled = RemoteServerPrefs.getNormalizationEnabled(this)
        currentBalance = RemoteServerPrefs.getStereoBalance(this)
        currentMonoDownmix = RemoteServerPrefs.getMonoDownmix(this)
        balanceProcessor.updateParameters(
            balanceValue = currentBalance,
            mono = currentMonoDownmix,
            preampDb = currentPreampDb,
            normalizationEnabled = currentNormalizationEnabled,
            replayGainDb = 0f,
            trackLoudnessDb = null
        )
        crossfadeMs = RemoteServerPrefs.getCrossfadeMs(this)
        gaplessEnabled = RemoteServerPrefs.getGaplessEnabled(this)
        skipSponsorBlockEnabled = RemoteServerPrefs.getSkipSponsorBlock(this)
        autoplayEnabled = RemoteServerPrefs.getAutoplayEnabled(this)
        activeEqPresetName = RemoteServerPrefs.getEqPresetName(this)
        connectivityManager = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
        audioManagerRef = getSystemService(Context.AUDIO_SERVICE) as? AudioManager

        val renderersFactory = object : DefaultRenderersFactory(this) {
            override fun buildAudioSink(
                context: Context,
                enableFloatOutput: Boolean,
                enableAudioTrackPlaybackParams: Boolean
            ): AudioSink {
                return DefaultAudioSink.Builder(context)
                    .setEnableFloatOutput(true)
                    .setEnableAudioTrackPlaybackParams(true)
                    .setAudioProcessors(arrayOf(balanceProcessor))
                    .build()
            }
        }

        val loadControl = DefaultLoadControl.Builder()
            .setBufferDurationsMs(
                /* minBufferMs = */ 15_000,
                /* maxBufferMs = */ 60_000,
                /* bufferForPlaybackMs = */ 2_500,
                /* bufferForPlaybackAfterRebufferMs = */ 5_000
            )
            .setPrioritizeTimeOverSizeThresholds(true)
            .build()

        val httpFactory = DefaultHttpDataSource.Factory()
            .setAllowCrossProtocolRedirects(true)
            .setConnectTimeoutMs(15_000)
            .setReadTimeoutMs(25_000)
            .setUserAgent(OnDeviceYouTubeExtractor.DESKTOP_USER_AGENT)

        val cachedHttpFactory = SonoraMediaCache.buildCacheDataSourceFactory(this, httpFactory)
        val dataSourceFactory = DefaultDataSource.Factory(this, cachedHttpFactory)
        val mediaSourceFactory = DefaultMediaSourceFactory(this)
            .setDataSourceFactory(dataSourceFactory)

        val audioAttrs = AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
            .build()
        lastAudioAttrs = audioAttrs
        cachedRenderersFactory = renderersFactory
        cachedMediaSourceFactory = mediaSourceFactory
        cachedLoadControl = loadControl

        activePlayer = createExoPlayerInstance(renderersFactory, mediaSourceFactory, loadControl, audioAttrs, handleAudioFocus = true)
        crossfadeEngine = CrossfadeEngine(
            handler = handler,
            createSecondaryPlayer = {
                createExoPlayerInstance(
                    cachedRenderersFactory ?: renderersFactory,
                    cachedMediaSourceFactory ?: mediaSourceFactory,
                    cachedLoadControl ?: loadControl,
                    lastAudioAttrs ?: audioAttrs,
                    handleAudioFocus = false
                )
            },
            buildMediaItem = ::buildMediaItem,
            onTick = { broadcastTickThrottled(System.currentTimeMillis()) },
            onSwapComplete = { incoming, outgoing -> completeCrossfadeSwap(incoming, outgoing) }
        )
        activePlayer.skipSilenceEnabled = skipSilenceEnabled && !isCurrentQueueStudioAlbum()

        // Restore persisted EQ state if present
        val savedEqJson = RemoteServerPrefs.getEqStateJson(this)
        if (savedEqJson.isNotBlank()) {
            try {
                applyDspSettings(JSONObject(savedEqJson))
            } catch (_: Throwable) {
            }
        }

        try {
            audioManagerRef?.registerAudioDeviceCallback(usbDeviceCallback, handler)
        } catch (_: Throwable) {
        }

        val launchIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra(SonoraWidgetProvider.EXTRA_OPEN_NOW_PLAYING, true)
        }
        val sessionActivityPi = PendingIntent.getActivity(
            this,
            0,
            launchIntent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        val toggleLikeCmd = SessionCommand(CUSTOM_CMD_TOGGLE_LIKE, Bundle.EMPTY)

        val sessionCallback = object : MediaSession.Callback {
            override fun onConnect(
                session: MediaSession,
                controller: MediaSession.ControllerInfo
            ): MediaSession.ConnectionResult {
                val baseSessionCmds = MediaSession.ConnectionResult.DEFAULT_SESSION_COMMANDS
                    .buildUpon()
                    .add(toggleLikeCmd)
                    .build()
                val playerCmds = MediaSession.ConnectionResult.DEFAULT_PLAYER_COMMANDS
                    .buildUpon()
                    .add(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM)
                    .build()
                return MediaSession.ConnectionResult.AcceptedResultBuilder(session)
                    .setAvailableSessionCommands(baseSessionCmds)
                    .setAvailablePlayerCommands(playerCmds)
                    .build()
            }

            override fun onCustomCommand(
                session: MediaSession,
                controller: MediaSession.ControllerInfo,
                customCommand: SessionCommand,
                args: Bundle
            ): ListenableFuture<SessionResult> {
                if (customCommand.customAction == CUSTOM_CMD_TOGGLE_LIKE) {
                    toggleActiveTrackLikeFromNative()
                    return Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
                }
                return super.onCustomCommand(session, controller, customCommand, args)
            }
        }

        mediaSession = MediaSession.Builder(this, activePlayer)
            .setSessionActivity(sessionActivityPi)
            .setBitmapLoader(CacheBitmapLoader(SonoraBitmapLoader(this)))
            .setCallback(sessionCallback)
            .build()

        mediaSession?.let { session ->
            if (!isSessionAdded(session)) {
                addSession(session)
            }
        }

        restorePersistedSessionIfEmpty()
        refreshActiveTrackLikeState()
        updateMediaSessionLikeButton(activeTrackLiked)
        SonoraPlaybackCoordinator.onServiceReady(this)
        SonoraWidgetProvider.pushUpdate(applicationContext)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val action = intent?.action
        when (action) {
            ACTION_FOCUS_PLAY_PAUSE -> {
                handler.post { toggleSoloFocusPlayPause() }
                return super.onStartCommand(intent, flags, startId)
            }
            ACTION_FOCUS_STOP -> {
                handler.post { stopAmbientMixer() }
                return super.onStartCommand(intent, flags, startId)
            }
            SonoraWidgetProvider.ACTION_WIDGET_PLAY_PAUSE,
            SonoraWidgetProvider.ACTION_WIDGET_NEXT,
            SonoraWidgetProvider.ACTION_WIDGET_PREV,
            SonoraWidgetProvider.ACTION_WIDGET_TOGGLE_LIKE -> {
                handler.post {
                    restorePersistedSessionIfEmpty()
                    handleWidgetAction(action)
                }
            }
        }
        return super.onStartCommand(intent, flags, startId)
    }

    fun handleWidgetAction(action: String) {
        handler.post {
            when (action) {
                SonoraWidgetProvider.ACTION_WIDGET_PLAY_PAUSE -> playPause(null)
                SonoraWidgetProvider.ACTION_WIDGET_NEXT -> skipNext()
                SonoraWidgetProvider.ACTION_WIDGET_PREV -> skipPrevious()
                SonoraWidgetProvider.ACTION_WIDGET_TOGGLE_LIKE -> toggleActiveTrackLikeFromNative()
            }
        }
    }

    fun getWidgetSnapshot(): WidgetTrackSnapshot? {
        return cachedWidgetSnapshot
    }

    private fun ensureMediaSessionRegisteredAndNotified() {
        val session = mediaSession ?: return
        try {
            if (!isSessionAdded(session)) {
                addSession(session)
            }
            triggerNotificationUpdate()
        } catch (err: Throwable) {
            Log.w(TAG, "ensureMediaSessionRegisteredAndNotified failed: ${err.message}")
        }
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? {
        return mediaSession
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        flushActiveListeningEvent()
        saveSessionState()
        val keepPlaying = (this::activePlayer.isInitialized &&
            activePlayer.playWhenReady &&
            activePlayer.mediaItemCount > 0 &&
            activePlayer.playbackState != Player.STATE_ENDED) ||
            ambientEngine.isSoloRunning()
        if (!keepPlaying) {
            stopSelf()
        }
    }

    override fun onDestroy() {
        flushActiveListeningEvent()
        maybeRecordPlayHistory(completed = false)
        saveSessionState()
        handler.removeCallbacks(startupStallWatchdog)
        handler.removeCallbacks(progressTicker)
        handler.removeCallbacks(sleepTimerTicker)
        handler.removeCallbacks(focusTimerTicker)
        ambientEngine.release()
        cancelFocusNotification()
        releaseFocusWakeLock()
        unregisterNetworkCallbackSafely()
        try {
            audioManagerRef?.unregisterAudioDeviceCallback(usbDeviceCallback)
        } catch (_: Throwable) {
        }
        clearUsbBitPerfectMixer()
        releaseOptionalVisualizer()
        SonoraPlaybackCoordinator.onServiceDestroyed(this)
        if (instance === this) instance = null
        audioEffects.release()
        serviceScope.cancel()
        mediaSession?.release()
        mediaSession = null
        runCatching { activePlayer.release() }
        if (this::crossfadeEngine.isInitialized) {
            crossfadeEngine.release()
        }
        super.onDestroy()
    }

    // =========================================================================
    // Single Source of Truth Like Sync (Room + MediaSession + WebView + Widget)
    // =========================================================================

    private fun updateMediaSessionLikeButton(liked: Boolean) {
        val session = mediaSession ?: return
        val btn = CommandButton.Builder()
            .setDisplayName(if (liked) "Unlike" else "Like")
            .setIconResId(if (liked) R.drawable.ic_heart_filled else R.drawable.ic_heart_outline)
            .setSessionCommand(SessionCommand(CUSTOM_CMD_TOGGLE_LIKE, Bundle.EMPTY))
            .build()
        runCatching {
            session.setCustomLayout(listOf(btn))
        }
    }

    fun syncLikeStatusFromBridge(canonicalId: String, liked: Boolean) {
        runOnMain {
            val active = if (this::activePlayer.isInitialized) {
                queueTracks.getOrNull(activePlayer.currentMediaItemIndex)
            } else null
            if (active != null && active.id == canonicalId) {
                activeTrackLiked = liked
                updateMediaSessionLikeButton(liked)
                broadcastSnapshot(persist = false)
            }
            SonoraWidgetProvider.pushUpdate(applicationContext)
        }
    }

    private fun refreshActiveTrackLikeState() {
        val active = if (this::activePlayer.isInitialized) {
            queueTracks.getOrNull(activePlayer.currentMediaItemIndex)
        } else null
        if (active == null) {
            activeTrackLiked = false
            updateMediaSessionLikeButton(false)
            return
        }
        serviceScope.launch(Dispatchers.IO) {
            val liked = runCatching {
                SonoraDatabase.getInstance(applicationContext).likedSongDao().isLiked(active.id)
            }.getOrDefault(false)
            handler.post {
                val cur = queueTracks.getOrNull(activePlayer.currentMediaItemIndex)
                if (cur?.id == active.id) {
                    activeTrackLiked = liked
                    updateMediaSessionLikeButton(liked)
                    broadcastSnapshot(persist = false)
                    SonoraWidgetProvider.pushUpdate(applicationContext)
                }
            }
        }
    }

    fun toggleActiveTrackLikeFromNative() {
        runOnMain {
            if (!this::activePlayer.isInitialized) return@runOnMain
            val active = queueTracks.getOrNull(activePlayer.currentMediaItemIndex) ?: return@runOnMain
            serviceScope.launch(Dispatchers.IO) {
                try {
                    val dao = SonoraDatabase.getInstance(applicationContext).likedSongDao()
                    val already = dao.isLiked(active.id)
                    val nextLiked = !already
                    if (already) {
                        dao.deleteById(active.id)
                    } else {
                        dao.upsert(
                            LikedSongEntity(
                                canonicalId = active.id,
                                title = active.title.ifBlank { "Untitled" },
                                artist = active.artistName.ifBlank { "Unknown Artist" },
                                album = active.albumTitle.ifBlank { "Single" },
                                artworkUrl = active.artworkPath,
                                durationMs = active.durationMs.coerceAtLeast(0L),
                                collectionId = null,
                                sourceType = active.providerId.ifBlank { "remote_api" },
                                streamRef = active.matchedRemoteId ?: active.sourceUri.takeIf { it.isNotBlank() && !it.startsWith(PENDING_SCHEME_PREFIX) },
                                likedAt = System.currentTimeMillis()
                            )
                        )
                    }
                    val all = dao.getAll()
                    val arr = JSONArray()
                    for (it in all) {
                        arr.put(JSONObject().apply {
                            put("canonicalId", it.canonicalId)
                            put("title", it.title)
                            put("artist", it.artist)
                            put("album", it.album)
                            put("artworkUrl", it.artworkUrl ?: JSONObject.NULL)
                            put("durationMs", it.durationMs)
                            put("collectionId", it.collectionId ?: JSONObject.NULL)
                            put("sourceType", it.sourceType)
                            put("streamRef", it.streamRef ?: JSONObject.NULL)
                            put("likedAt", it.likedAt)
                        })
                    }
                    val payload = JSONObject().apply {
                        put("ok", true)
                        put("canonicalId", active.id)
                        put("liked", nextLiked)
                        put("count", all.size)
                        put("items", arr)
                    }.toString()

                    handler.post {
                        activeTrackLiked = nextLiked
                        updateMediaSessionLikeButton(nextLiked)
                        SonoraPlaybackCoordinator.emitLikedSongs(payload)
                        broadcastSnapshot(persist = false)
                        SonoraWidgetProvider.pushUpdate(applicationContext)
                    }
                } catch (err: Throwable) {
                    Log.e("SonoraLibrary", "toggleActiveTrackLikeFromNative failed", err)
                }
            }
        }
    }

    // =========================================================================
    // Optional Bass-Reactive Visualizer (Zero Mic Prompt, Zero Crash)
    // =========================================================================

    private fun attachOptionalVisualizer(audioSessionId: Int) {
        if (audioSessionId == C.AUDIO_SESSION_ID_UNSET || audioSessionId <= 0) return
        val granted = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        if (!granted) {
            releaseOptionalVisualizer()
            return
        }
        if (visualizer != null) return
        try {
            val captureSize = Visualizer.getCaptureSizeRange()[0].coerceAtLeast(128)
            visualizer = Visualizer(audioSessionId).apply {
                this.captureSize = captureSize
                setDataCaptureListener(object : Visualizer.OnDataCaptureListener {
                    override fun onWaveFormDataCapture(v: Visualizer?, waveform: ByteArray?, samplingRate: Int) = Unit
                    override fun onFftDataCapture(v: Visualizer?, fft: ByteArray?, samplingRate: Int) {
                        if (fft == null || fft.size < 16 || !isPlayerCurrentlyPlaying) {
                            currentBassEnergy = 0f
                            return
                        }
                        var sum = 0.0
                        var count = 0
                        var i = 2
                        while (i < 16 && i + 1 < fft.size) {
                            val r = fft[i].toDouble()
                            val im = fft[i + 1].toDouble()
                            sum += hypot(r, im)
                            count++
                            i += 2
                        }
                        val avg = if (count > 0) sum / count else 0.0
                        val norm = (avg / 48.0).coerceIn(0.0, 1.0).toFloat()
                        currentBassEnergy = currentBassEnergy * 0.72f + norm * 0.28f
                    }
                }, Visualizer.getMaxCaptureRate() / 2, false, true)
                enabled = true
            }
        } catch (_: Throwable) {
            releaseOptionalVisualizer()
        }
    }

    private fun releaseOptionalVisualizer() {
        currentBassEnergy = 0f
        runCatching { visualizer?.enabled = false }
        runCatching { visualizer?.release() }
        visualizer = null
    }

    // =========================================================================
    // Auto-Retry, Transparent HTTP 403/410 Recovery & Multi-Server Failover
    // =========================================================================

    private fun isExpiredHttpOrNetworkError(error: PlaybackException): Boolean {
        if (error.errorCode in 2000..2008) return true
        var cause: Throwable? = error.cause
        var depth = 0
        while (cause != null && depth < 6) {
            if (cause is HttpDataSource.InvalidResponseCodeException) {
                if (cause.responseCode == 403 || cause.responseCode == 410 || cause.responseCode == 404) {
                    return true
                }
            }
            if (cause is HttpDataSource.HttpDataSourceException) {
                return true
            }
            cause = cause.cause
            depth++
        }
        val msg = error.localizedMessage.orEmpty()
        return msg.contains("403") || msg.contains("410") || msg.contains("404") ||
            msg.contains("timeout", ignoreCase = true)
    }

    private fun recoverTrackWithFreshStream(
        idx: Int,
        track: AndroidQueueTrack,
        resumePositionMs: Long,
        wasPlaying: Boolean,
        requestId: Long,
        originalError: PlaybackException
    ) {
        serviceScope.launch(Dispatchers.IO) {
            val repo = RemoteAudioSourceRepository(applicationContext)
            val refreshed = repo.refreshExpiredTrackStream(track)
            handler.post {
                if (!this@SonoraPlaybackService::activePlayer.isInitialized) return@post
                if (requestId != activeRequestId.get()) {
                    Log.i(TAG, "Discarding stale stream recovery for track=${track.id} (req=$requestId)")
                    return@post
                }
                if (idx !in queueTracks.indices || queueTracks[idx].id != track.id) return@post

                refreshed.onSuccess { matched ->
                    val updated = queueTracks[idx].copy(
                        sourceUri = matched.stream.url,
                        codec = matched.stream.mimeType ?: track.codec,
                        bitrateKbps = matched.stream.bitrateKbps ?: track.bitrateKbps,
                        sampleRateHz = matched.stream.sampleRateHz ?: track.sampleRateHz,
                        matchedRemoteId = matched.matchedTrackId.ifBlank { track.matchedRemoteId },
                        serverIndex = matched.serverIndex,
                        fallbackStreamUris = matched.fallbackStreams.map { it.url },
                        fallbackMimeTypes = matched.fallbackStreams.map { it.mimeType },
                        loudnessDb = matched.stream.loudnessDb ?: track.loudnessDb,
                        sourceTag = matched.stream.sourceTag ?: track.sourceTag,
                        bitDepth = matched.stream.bitDepth ?: track.bitDepth
                    )
                    queueTracks[idx] = updated
                    lastError = null
                    activePlayer.replaceMediaItem(idx, buildMediaItem(updated))
                    activePlayer.seekTo(idx, resumePositionMs)
                    activePlayer.prepare()
                    activePlayer.playWhenReady = wasPlaying
                    updateNetworkCallbackRegistration()
                    broadcastSnapshot(persist = true)
                    Log.i(TAG, "Transparent stream recovery succeeded for track=${track.id} at ${resumePositionMs}ms")
                }.onFailure { err ->
                    Log.e(TAG, "Transparent stream recovery failed for track=${track.id}: ${err.localizedMessage}")
                    lastError = err.localizedMessage
                        ?: formatCompactPlaybackError(originalError, originalError.localizedMessage ?: "Stream unavailable")
                    broadcastSnapshot(persist = false)
                }
            }
        }
    }

    private fun handlePlaybackErrorWithFailover(error: PlaybackException) {
        val idx = activePlayer.currentMediaItemIndex
        val track = queueTracks.getOrNull(idx)
        val resumePos = activePlayer.currentPosition.coerceAtLeast(0L)
        val wasPlaying = activePlayer.playWhenReady
        val reqId = activeRequestId.get()
        val pausedDurationMs = if (pausedAtElapsedMs > 0L) {
            (SystemClock.elapsedRealtime() - pausedAtElapsedMs).coerceAtLeast(0L)
        } else 0L
        val errMsg = error.localizedMessage ?: "Audio playback error"
        val candidateId = track?.matchedRemoteId ?: track?.id ?: "unknown"
        Log.e(
            TAG,
            "PlaybackException candidate=$candidateId code=${error.errorCode} (${error.errorCodeName}) pos=$resumePos pausedMs=$pausedDurationMs msg=$errMsg",
            error
        )

        if (track == null) {
            lastError = formatCompactPlaybackError(error, errMsg)
            broadcastSnapshot(persist = false)
            return
        }

        // If this track was queued lazily with a pending URI, resolve it now instead of failing
        if (isPendingTrack(track)) {
            resolveQueuedTrackAsync(track, playWhenReady = wasPlaying)
            return
        }

        val isLocal = track.sourceUri.startsWith("file://") || track.sourceUri.startsWith("content://")
        val isExpiredOrHttpErr = isExpiredHttpOrNetworkError(error)

        // Transparent silent recovery for expired HTTP 403/410/404 or dead sockets mid-track / after >5m pause
        if (!isLocal && isExpiredOrHttpErr && (resumePos > 0L || pausedDurationMs > 5L * 60_000L)) {
            if (streamRefreshRetriedByTrack.add(track.id)) {
                lastError = null
                if (!isNetworkValidated()) {
                    Log.i(TAG, "Deferring stream recovery for track=${track.id} until network is validated")
                    pendingNetworkRecoveryTrackId = track.id
                    pendingNetworkRecoveryPosMs = resumePos
                    pendingNetworkRecoveryWasPlaying = wasPlaying
                    pendingNetworkRecoveryReqId = reqId
                    updateNetworkCallbackRegistration()
                    return
                }
                Log.i(TAG, "Transparent expired/IO recovery for track=${track.id} at ${resumePos}ms")
                recoverTrackWithFreshStream(
                    idx = idx,
                    track = track,
                    resumePositionMs = resumePos,
                    wasPlaying = wasPlaying,
                    requestId = reqId,
                    originalError = error
                )
                return
            }
        }

        val isTransientIo = error.errorCode in 2000..2008
        // Mid-song transient IO drop: save resumePos and re-prepare the SAME stream once without jumping or restarting at 0:00
        if (isTransientIo && resumePos > 3_000L && midSongIoRecoveredByTrack.add(track.id)) {
            Log.i(TAG, "Mid-song transient IO recovery for track=${track.id} at ${resumePos}ms")
            lastError = null
            activePlayer.prepare()
            activePlayer.seekTo(idx, resumePos)
            activePlayer.playWhenReady = wasPlaying
            broadcastSnapshot(persist = false)
            return
        }

        val isRecoverable = isTransientIo ||
            error.errorCode == PlaybackException.ERROR_CODE_DECODING_FAILED ||
            error.errorCode == PlaybackException.ERROR_CODE_DECODER_INIT_FAILED ||
            error.errorCode == PlaybackException.ERROR_CODE_PARSING_CONTAINER_MALFORMED ||
            error.errorCode == PlaybackException.ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED ||
            errMsg.contains("403") || errMsg.contains("410") || errMsg.contains("404") || errMsg.contains("416") ||
            errMsg.contains("timeout", ignoreCase = true)

        if (!isRecoverable || isLocal) {
            lastError = formatCompactPlaybackError(error, errMsg)
            broadcastSnapshot(persist = false)
            return
        }

        val triedUrls = triedStreamUrlsByTrack.getOrPut(track.id) { mutableSetOf() }
        triedUrls.add(track.sourceUri)
        val triedCandidates = triedCandidateIdsByTrack.getOrPut(track.id) { mutableSetOf() }
        if (!track.matchedRemoteId.isNullOrBlank()) {
            triedCandidates.add(track.matchedRemoteId)
        }

        // 1) Try next compatible audio format on the current candidate first
        for (i in track.fallbackStreamUris.indices) {
            val nextUri = track.fallbackStreamUris[i]
            if (nextUri.isNotBlank() && triedUrls.add(nextUri)) {
                val nextMime = track.fallbackMimeTypes.getOrNull(i)
                val updated = track.copy(
                    sourceUri = nextUri,
                    codec = nextMime ?: track.codec
                )
                if (idx in queueTracks.indices && queueTracks[idx].id == track.id) {
                    queueTracks[idx] = updated
                    lastError = null
                    activePlayer.replaceMediaItem(idx, buildMediaItem(updated))
                    activePlayer.seekTo(idx, resumePos)
                    activePlayer.prepare()
                    activePlayer.playWhenReady = true
                    broadcastSnapshot(persist = false)
                    return
                }
            }
        }

        // 2) Re-resolve a fresh candidate / backup server skipping already-tried candidate IDs
        val attempts = retryAttemptsByTrack[track.id] ?: 0
        if (attempts >= 3) {
            lastError = formatCompactPlaybackError(error, errMsg)
            broadcastSnapshot(persist = false)
            return
        }
        retryAttemptsByTrack[track.id] = attempts + 1
        val nextServerIdx = if (attempts == 0) track.serverIndex else track.serverIndex + 1

        serviceScope.launch(Dispatchers.IO) {
            val repo = RemoteAudioSourceRepository(applicationContext)
            val resolved = if (track.id.startsWith("itunes:") || track.id.startsWith("sp:")) {
                repo.matchAndResolveOfficialTrackDetailed(
                    officialTrackId = track.id,
                    title = track.title,
                    artist = track.artistName,
                    durationMs = track.durationMs,
                    startServerIndex = nextServerIdx,
                    excludeIds = triedCandidates.toSet()
                ).map { matched ->
                    Triple(matched.stream, matched.serverIndex, matched)
                }
            } else {
                val targetId = track.matchedRemoteId ?: track.id
                repo.resolveStreamUrl(targetId, startServerIndex = nextServerIdx)
                    .map { stream -> Triple(stream, nextServerIdx, null as ResolvedOfficialTrack?) }
            }

            handler.post {
                resolved.onSuccess { (stream, usedServerIdx, matched) ->
                    val newCandidateId = matched?.matchedTrackId ?: track.matchedRemoteId
                    if (!newCandidateId.isNullOrBlank()) triedCandidates.add(newCandidateId)
                    val fbUris = matched?.fallbackStreams?.map { it.url } ?: emptyList()
                    val fbMimes = matched?.fallbackStreams?.map { it.mimeType } ?: emptyList()
                    val updated = track.copy(
                        sourceUri = stream.url,
                        codec = stream.mimeType ?: track.codec,
                        bitrateKbps = stream.bitrateKbps ?: track.bitrateKbps,
                        sampleRateHz = stream.sampleRateHz ?: track.sampleRateHz,
                        matchedRemoteId = newCandidateId,
                        serverIndex = usedServerIdx,
                        fallbackStreamUris = fbUris,
                        fallbackMimeTypes = fbMimes
                    )
                    if (idx in queueTracks.indices && queueTracks[idx].id == track.id) {
                        queueTracks[idx] = updated
                        lastError = null
                        activePlayer.replaceMediaItem(idx, buildMediaItem(updated))
                        activePlayer.seekTo(idx, resumePos)
                        activePlayer.prepare()
                        activePlayer.playWhenReady = true
                        broadcastSnapshot(persist = true)
                    }
                }.onFailure { retryErr ->
                    Log.e(TAG, "Failover exhausted for track=${track.id}: ${retryErr.localizedMessage}")
                    lastError = retryErr.localizedMessage ?: formatCompactPlaybackError(error, errMsg)
                    broadcastSnapshot(persist = false)
                }
            }
        }
    }

    private fun isPendingTrack(track: AndroidQueueTrack): Boolean {
        return track.sourceUri.isBlank() ||
            track.sourceUri.startsWith(PENDING_SCHEME_PREFIX) ||
            track.sourceUri.startsWith("itunes:") ||
            track.sourceUri.startsWith("sp:")
    }

    private fun prefetchUpcomingPendingTrack() {
        val nextIdx = activePlayer.currentMediaItemIndex + 1
        val next = queueTracks.getOrNull(nextIdx) ?: return
        if (isPendingTrack(next)) {
            resolveQueuedTrackAsync(next, playWhenReady = false)
        }
    }

    private fun resolveQueuedTrackAsync(track: AndroidQueueTrack, playWhenReady: Boolean) {
        if (!resolvingQueuedIds.add(track.id)) return
        serviceScope.launch(Dispatchers.IO) {
            val repo = RemoteAudioSourceRepository(applicationContext)
            val result = repo.matchAndResolveOfficialTrackDetailed(
                officialTrackId = track.id,
                title = track.title,
                artist = track.artistName,
                durationMs = track.durationMs
            )
            handler.post {
                resolvingQueuedIds.remove(track.id)
                val targetIdx = queueTracks.indexOfFirst { it.id == track.id }
                if (targetIdx !in queueTracks.indices) return@post
                result.onSuccess { matched ->
                    val updated = queueTracks[targetIdx].copy(
                        sourceUri = matched.stream.url,
                        codec = matched.stream.mimeType ?: track.codec,
                        bitrateKbps = matched.stream.bitrateKbps ?: track.bitrateKbps,
                        sampleRateHz = matched.stream.sampleRateHz ?: track.sampleRateHz,
                        matchedRemoteId = matched.matchedTrackId,
                        serverIndex = matched.serverIndex,
                        fallbackStreamUris = matched.fallbackStreams.map { it.url },
                        fallbackMimeTypes = matched.fallbackStreams.map { it.mimeType },
                        loudnessDb = matched.stream.loudnessDb ?: track.loudnessDb,
                        sourceTag = matched.stream.sourceTag ?: track.sourceTag,
                        bitDepth = matched.stream.bitDepth ?: track.bitDepth
                    )
                    queueTracks[targetIdx] = updated
                    val isCurrent = targetIdx == activePlayer.currentMediaItemIndex
                    if (!isCurrent) {
                        // Replace upcoming item in place WITHOUT touching active playback
                        activePlayer.replaceMediaItem(targetIdx, buildMediaItem(updated))
                    } else if (playWhenReady) {
                        lastError = null
                        activeTrackRef = updated
                        activePlayer.replaceMediaItem(targetIdx, buildMediaItem(updated))
                        activePlayer.seekTo(targetIdx, 0L)
                        activePlayer.prepare()
                        activePlayer.playWhenReady = true
                        fetchSponsorSegmentsForTrack(updated)
                        broadcastSnapshot(persist = true)
                    }
                }.onFailure { err ->
                    if (targetIdx == activePlayer.currentMediaItemIndex && playWhenReady) {
                        lastError = err.localizedMessage ?: "Stream unavailable"
                        broadcastSnapshot(persist = false)
                    }
                }
            }
        }
    }

    private fun formatCompactPlaybackError(error: PlaybackException, fallbackMsg: String): String {
        val msg = fallbackMsg.lowercase()
        return when {
            msg.contains("403") -> "HTTP 403 from stream host"
            msg.contains("404") -> "HTTP 404 stream not found"
            msg.contains("416") -> "HTTP 416 range error"
            error.errorCode == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT || msg.contains("timeout") ->
                "Server timeout"
            error.errorCode == PlaybackException.ERROR_CODE_DECODING_FAILED ||
                error.errorCode == PlaybackException.ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED ->
                "Unsupported audio format"
            else -> fallbackMsg
        }
    }

    // =========================================================================
    // Dual-Player Crossfade / AutoMix Engine (0s–12s)
    // =========================================================================

    private fun cancelCrossfade() {
        if (this::crossfadeEngine.isInitialized) {
            crossfadeEngine.cancel(
                primary = if (this::activePlayer.isInitialized) activePlayer else null,
                userVolume = userVolume,
                isMuted = isMuted
            )
        }
    }

    private fun computeNextQueueIndex(): Int? {
        if (queueTracks.isEmpty()) return null
        val cur = activePlayer.currentMediaItemIndex
        if (activePlayer.repeatMode == Player.REPEAT_MODE_ONE) return cur
        if (cur + 1 < queueTracks.size) return cur + 1
        if (activePlayer.repeatMode == Player.REPEAT_MODE_ALL) return 0
        return null
    }

    private fun maybePrepareOrStartCrossfade() {
        if (!this::crossfadeEngine.isInitialized || !this::activePlayer.isInitialized) return
        val nextIdx = computeNextQueueIndex() ?: return
        crossfadeEngine.maybePrepareOrStart(
            primary = activePlayer,
            queueTracks = queueTracks,
            nextIdx = nextIdx,
            crossfadeMs = crossfadeMs,
            gaplessEnabled = gaplessEnabled,
            sleepTimerEndOfTrack = sleepTimerEndOfTrack,
            isPendingTrack = ::isPendingTrack,
            userVolume = userVolume,
            isMuted = isMuted,
            prefetchNext = ::prefetchUpcomingPendingTrack,
            onPreloadNextArtwork = ::extractPaletteAsync,
            volumeProvider = { userVolume to isMuted }
        )
    }

    private fun completeCrossfadeSwap(incoming: ExoPlayer, outgoing: ExoPlayer?) {
        val oldActive = outgoing ?: activePlayer
        flushActiveListeningEvent()

        oldActive.playWhenReady = false
        oldActive.stop()
        oldActive.clearMediaItems()
        oldActive.volume = if (isMuted) 0f else userVolume

        activePlayer = incoming
        crossfadeEngine.adoptOutgoingAsSecondary(oldActive)
        activePlayer.volume = if (isMuted) 0f else userVolume

        lastAudioAttrs?.let { attrs ->
            oldActive.setAudioAttributes(attrs, false)
            activePlayer.setAudioAttributes(attrs, true)
        }
        runCatching {
            mediaSession?.player = activePlayer
        }
        ensureMediaSessionRegisteredAndNotified()
        audioEffects.attachToSession(activePlayer.audioSessionId)
        attachOptionalVisualizer(activePlayer.audioSessionId)
        activeAudioQuality = MusicPlayerController.extractActiveAudioQuality(activePlayer.currentTracks)
        val newActiveTrack = queueTracks.getOrNull(activePlayer.currentMediaItemIndex)
        activeTrackRef = newActiveTrack
        activeTrackStartedAtMs = System.currentTimeMillis()
        suppressedSponsorUuids.clear()
        activeSponsorSegments = emptyList()
        lastSponsorFetchedKey = null
        if (newActiveTrack != null && !isPendingTrack(newActiveTrack)) {
            fetchSponsorSegmentsForTrack(newActiveTrack)
        }
        extractPaletteAsync(newActiveTrack?.artworkPath)
        refreshActiveTrackLikeState()

        handler.removeCallbacks(progressTicker)
        handler.post(progressTicker)
        broadcastSnapshot(persist = true)
        SonoraWidgetProvider.pushUpdate(applicationContext)
    }

    // =========================================================================
    // Playback & Zero-Interruption In-Place Queue Control API
    // =========================================================================

    fun stopAndClearForNewTrack() {
        runOnMain {
            activeRequestId.incrementAndGet()
            pausedAtElapsedMs = 0L
            clearPendingNetworkRecovery()
            cancelCrossfade()
            handler.removeCallbacks(startupStallWatchdog)
            handler.removeCallbacks(networkHandoffRecoveryRunnable)
            if (this::activePlayer.isInitialized) {
                activePlayer.playWhenReady = false
                activePlayer.stop()
                activePlayer.clearMediaItems()
            }
            unregisterNetworkCallbackSafely()
        }
    }

    fun loadQueueAndPlay(tracks: List<AndroidQueueTrack>, startIndex: Int, autoPlay: Boolean) {
        runOnMain {
            activeRequestId.incrementAndGet()
            pausedAtElapsedMs = 0L
            clearPendingNetworkRecovery()
            cancelCrossfade()
            handler.removeCallbacks(startupStallWatchdog)
            handler.removeCallbacks(networkHandoffRecoveryRunnable)
            flushActiveListeningEvent()
            lastError = null
            crossfadeEngine.resetPreload()
            retryAttemptsByTrack.clear()
            midSongIoRecoveredByTrack.clear()
            streamRefreshRetriedByTrack.clear()
            triedCandidateIdsByTrack.clear()
            triedStreamUrlsByTrack.clear()
            queueTracks = tracks.toMutableList()
            val mediaItems = tracks.map { buildMediaItem(it) }
            val safeIdx = if (mediaItems.isEmpty()) 0 else startIndex.coerceIn(0, mediaItems.size - 1)

            if (mediaItems.isEmpty()) {
                activePlayer.stop()
                activePlayer.clearMediaItems()
                activeTrackRef = null
                activeTrackLiked = false
                updateMediaSessionLikeButton(false)
                updateNetworkCallbackRegistration()
                broadcastSnapshot(persist = true)
                SonoraWidgetProvider.pushUpdate(applicationContext)
                return@runOnMain
            }

            activePlayer.setMediaItems(mediaItems, safeIdx, 0L)
            activePlayer.prepare()
            activePlayer.playWhenReady = autoPlay
            activePlayer.volume = if (isMuted) 0f else userVolume
            if (autoPlay) {
                ensureMediaSessionRegisteredAndNotified()
            }
            audioEffects.attachToSession(activePlayer.audioSessionId)
            val active = queueTracks.getOrNull(safeIdx)
            activeTrackRef = active
            activeTrackStartedAtMs = if (autoPlay) System.currentTimeMillis() else 0L
            updateNetworkCallbackRegistration()
            extractPaletteAsync(active?.artworkPath)
            refreshActiveTrackLikeState()
            suppressedSponsorUuids.clear()
            activeSponsorSegments = emptyList()
            lastSponsorFetchedKey = null
            if (active != null && isPendingTrack(active)) {
                resolveQueuedTrackAsync(active, playWhenReady = autoPlay)
            } else {
                if (active != null) {
                    fetchSponsorSegmentsForTrack(active)
                }
                prefetchUpcomingPendingTrack()
            }
            broadcastSnapshot(persist = true)
            SonoraWidgetProvider.pushUpdate(applicationContext)
        }
    }

    /** Appends a track to the end of the queue IN PLACE without restarting or stuttering active playback. */
    fun addTrackToQueueInPlace(track: AndroidQueueTrack) {
        runOnMain {
            if (activePlayer.mediaItemCount == 0 || queueTracks.isEmpty()) {
                loadQueueAndPlay(listOf(track), 0, false)
                return@runOnMain
            }
            queueTracks.add(track)
            activePlayer.addMediaItem(buildMediaItem(track))
            crossfadeEngine.resetPreload()
            if (queueTracks.size == activePlayer.currentMediaItemIndex + 2 && isPendingTrack(track)) {
                resolveQueuedTrackAsync(track, playWhenReady = false)
            }
            broadcastSnapshot(persist = true)
        }
    }

    /** Inserts a track immediately after the active track IN PLACE without interrupting playback. */
    fun playNextInQueueInPlace(track: AndroidQueueTrack) {
        runOnMain {
            if (activePlayer.mediaItemCount == 0 || queueTracks.isEmpty()) {
                loadQueueAndPlay(listOf(track), 0, false)
                return@runOnMain
            }
            cancelCrossfade()
            val insertIdx = (activePlayer.currentMediaItemIndex + 1).coerceIn(0, queueTracks.size)
            queueTracks.add(insertIdx, track)
            activePlayer.addMediaItem(insertIdx, buildMediaItem(track))
            crossfadeEngine.resetPreload()
            if (isPendingTrack(track)) {
                resolveQueuedTrackAsync(track, playWhenReady = false)
            }
            broadcastSnapshot(persist = true)
        }
    }

    /** Removes a queued track IN PLACE without disturbing active audio (unless removing the active track itself). */
    fun removeQueueItemInPlace(index: Int) {
        runOnMain {
            if (index !in queueTracks.indices || index >= activePlayer.mediaItemCount) return@runOnMain
            cancelCrossfade()
            queueTracks.removeAt(index)
            activePlayer.removeMediaItem(index)
            crossfadeEngine.resetPreload()
            if (queueTracks.isEmpty()) {
                activeTrackRef = null
                activeTrackLiked = false
                updateMediaSessionLikeButton(false)
                updateNetworkCallbackRegistration()
                SonoraWidgetProvider.pushUpdate(applicationContext)
            }
            broadcastSnapshot(persist = true)
        }
    }

    /** Moves a queued track IN PLACE without calling setMediaItems() or prepare(). */
    fun moveQueueItemInPlace(fromIndex: Int, toIndex: Int) {
        runOnMain {
            if (
                fromIndex == toIndex ||
                fromIndex !in queueTracks.indices ||
                toIndex !in queueTracks.indices ||
                fromIndex >= activePlayer.mediaItemCount ||
                toIndex >= activePlayer.mediaItemCount
            ) {
                return@runOnMain
            }
            cancelCrossfade()
            val moved = queueTracks.removeAt(fromIndex)
            queueTracks.add(toIndex, moved)
            activePlayer.moveMediaItem(fromIndex, toIndex)
            crossfadeEngine.resetPreload()
            broadcastSnapshot(persist = true)
        }
    }

    /** Replaces the active track's underlying audio stream (Studio 320k or alternate YouTube version) at the same position. */
    fun switchActiveTrackVersion(
        videoId: String,
        title: String,
        channel: String,
        sourceType: String = "youtube",
        streamUrl: String? = null,
        onComplete: ((Boolean, String?) -> Unit)? = null
    ) {
        val cleanId = videoId.trim()
        if (cleanId.isEmpty() && streamUrl.isNullOrBlank()) {
            onComplete?.invoke(false, "Invalid audio version id")
            return
        }
        runOnMain {
            if (!this::activePlayer.isInitialized || queueTracks.isEmpty()) {
                onComplete?.invoke(false, "No active track")
                return@runOnMain
            }
            val idx = activePlayer.currentMediaItemIndex
            val track = queueTracks.getOrNull(idx) ?: run {
                onComplete?.invoke(false, "No active track")
                return@runOnMain
            }
            cancelCrossfade()
            val reqId = activeRequestId.incrementAndGet()
            val resumePos = activePlayer.currentPosition.coerceAtLeast(0L)
            val wasPlaying = activePlayer.playWhenReady
            val codecPref = RemoteServerPrefs.getCodecPreference(applicationContext)

            serviceScope.launch(Dispatchers.IO) {
                SonoraMediaCache.evictTrack(applicationContext, track.id)

                if (sourceType == "studio_aac320" && !streamUrl.isNullOrBlank()) {
                    runOnMain {
                        if (reqId != activeRequestId.get() || idx !in queueTracks.indices || idx >= activePlayer.mediaItemCount) {
                            onComplete?.invoke(false, "Track changed during switch")
                            return@runOnMain
                        }
                        val updated = track.copy(
                            sourceUri = streamUrl,
                            codec = "audio/mp4",
                            bitrateKbps = 320,
                            sampleRateHz = 44_100,
                            matchedRemoteId = cleanId.ifEmpty { track.matchedRemoteId },
                            fallbackStreamUris = emptyList(),
                            fallbackMimeTypes = emptyList(),
                            sourceTag = "Studio-AAC320"
                        )
                        queueTracks[idx] = updated
                        activeTrackRef = updated
                        lastError = null
                        activeSponsorSegments = emptyList()
                        suppressedSponsorUuids.clear()
                        lastSponsorFetchedKey = null
                        activePlayer.replaceMediaItem(idx, buildMediaItem(updated))
                        activePlayer.seekTo(idx, resumePos)
                        activePlayer.prepare()
                        activePlayer.playWhenReady = wasPlaying
                        PlaybackLogBuffer.log(
                            source = "Studio-AAC320",
                            videoId = cleanId.ifEmpty { track.id },
                            mime = "audio/mp4",
                            bitrateKbps = 320,
                            sampleRateHz = 44_100,
                            message = "Switched audio version for ${track.id} -> Studio-AAC320 ($title)"
                        )
                        broadcastSnapshot(persist = true)
                        onComplete?.invoke(true, null)
                    }
                    return@launch
                }

                val res = OnDeviceYouTubeExtractor.resolveByVideoId(cleanId, codecPref)
                runOnMain {
                    if (reqId != activeRequestId.get() || idx !in queueTracks.indices || idx >= activePlayer.mediaItemCount) {
                        onComplete?.invoke(false, "Track changed during switch")
                        return@runOnMain
                    }
                    res.onSuccess { streams ->
                        val primary = streams.first()
                        val fallbacks = streams.drop(1)
                        val updated = track.copy(
                            sourceUri = primary.url,
                            codec = primary.mimeType ?: track.codec,
                            bitrateKbps = primary.bitrateKbps ?: track.bitrateKbps,
                            sampleRateHz = primary.sampleRateHz ?: track.sampleRateHz,
                            matchedRemoteId = cleanId,
                            fallbackStreamUris = fallbacks.map { it.url },
                            fallbackMimeTypes = fallbacks.map { it.mimeType },
                            loudnessDb = primary.loudnessDb ?: track.loudnessDb,
                            sourceTag = "ManualOverride",
                            bitDepth = primary.bitDepth ?: track.bitDepth
                        )
                        queueTracks[idx] = updated
                        activeTrackRef = updated
                        lastError = null
                        activeSponsorSegments = emptyList()
                        suppressedSponsorUuids.clear()
                        lastSponsorFetchedKey = null
                        activePlayer.replaceMediaItem(idx, buildMediaItem(updated))
                        activePlayer.seekTo(idx, resumePos)
                        activePlayer.prepare()
                        activePlayer.playWhenReady = wasPlaying
                        fetchSponsorSegmentsForTrack(updated)
                        PlaybackLogBuffer.log(
                            source = "ManualOverride",
                            videoId = cleanId,
                            mime = updated.codec,
                            bitrateKbps = updated.bitrateKbps,
                            sampleRateHz = updated.sampleRateHz,
                            message = "Switched audio version for ${track.id} -> ManualOverride:$cleanId ($channel)"
                        )
                        broadcastSnapshot(persist = true)
                        Log.i(TAG, "Switched audio version for ${track.id} -> $cleanId ($title)")
                        onComplete?.invoke(true, null)
                    }.onFailure { err ->
                        Log.w(TAG, "switchActiveTrackVersion failed for $cleanId: ${err.localizedMessage}")
                        onComplete?.invoke(false, err.localizedMessage ?: "Unable to switch version")
                    }
                }
            }
        }
    }

    /** Clears a saved override and re-resolves the active track via the automatic audio waterfall. */
    fun resetTrackVersionToAuto(canonicalId: String, onComplete: ((Boolean, String?) -> Unit)? = null) {
        runOnMain {
            if (!this::activePlayer.isInitialized || queueTracks.isEmpty()) {
                onComplete?.invoke(false, "No active track")
                return@runOnMain
            }
            val idx = activePlayer.currentMediaItemIndex
            val track = queueTracks.getOrNull(idx)
            if (track == null || track.id != canonicalId) {
                onComplete?.invoke(true, null)
                return@runOnMain
            }
            cancelCrossfade()
            val reqId = activeRequestId.incrementAndGet()
            val resumePos = activePlayer.currentPosition.coerceAtLeast(0L)
            val wasPlaying = activePlayer.playWhenReady
            serviceScope.launch(Dispatchers.IO) {
                SonoraMediaCache.evictTrack(applicationContext, track.id)
                val repo = RemoteAudioSourceRepository(applicationContext)
                val res = repo.matchAndResolveOfficialTrackDetailed(
                    officialTrackId = track.id,
                    title = track.title,
                    artist = track.artistName,
                    durationMs = track.durationMs
                )
                runOnMain {
                    if (reqId != activeRequestId.get() || idx !in queueTracks.indices || idx >= activePlayer.mediaItemCount) {
                        onComplete?.invoke(false, "Track changed during reset")
                        return@runOnMain
                    }
                    res.onSuccess { matched ->
                        val updated = track.copy(
                            sourceUri = matched.stream.url,
                            codec = matched.stream.mimeType ?: track.codec,
                            bitrateKbps = matched.stream.bitrateKbps ?: track.bitrateKbps,
                            sampleRateHz = matched.stream.sampleRateHz ?: track.sampleRateHz,
                            matchedRemoteId = matched.matchedTrackId,
                            serverIndex = matched.serverIndex,
                            fallbackStreamUris = matched.fallbackStreams.map { it.url },
                            fallbackMimeTypes = matched.fallbackStreams.map { it.mimeType },
                            loudnessDb = matched.stream.loudnessDb ?: track.loudnessDb,
                            sourceTag = matched.stream.sourceTag ?: track.sourceTag,
                            bitDepth = matched.stream.bitDepth ?: track.bitDepth
                        )
                        queueTracks[idx] = updated
                        activeTrackRef = updated
                        lastError = null
                        activeSponsorSegments = emptyList()
                        suppressedSponsorUuids.clear()
                        lastSponsorFetchedKey = null
                        activePlayer.replaceMediaItem(idx, buildMediaItem(updated))
                        activePlayer.seekTo(idx, resumePos)
                        activePlayer.prepare()
                        activePlayer.playWhenReady = wasPlaying
                        fetchSponsorSegmentsForTrack(updated)
                        broadcastSnapshot(persist = true)
                        onComplete?.invoke(true, null)
                    }.onFailure { err ->
                        onComplete?.invoke(false, err.localizedMessage ?: "Auto re-resolution failed")
                    }
                }
            }
        }
    }

    fun playPause(shouldPlay: Boolean?) {
        runOnMain {
            val target = shouldPlay ?: !activePlayer.isPlaying
            if (!target) {
                cancelCrossfade()
            }
            if (target && activePlayer.playbackState == Player.STATE_IDLE && activePlayer.mediaItemCount > 0) {
                activePlayer.prepare()
            }
            if (target && activePlayer.playbackState == Player.STATE_ENDED) {
                activePlayer.seekTo(activePlayer.currentMediaItemIndex, 0L)
            }
            activePlayer.playWhenReady = target
            if (target) {
                ensureMediaSessionRegisteredAndNotified()
                updateNetworkCallbackRegistration()
            }
            broadcastSnapshot(persist = true)
            SonoraWidgetProvider.pushUpdate(applicationContext)
        }
    }

    fun stopPlayback() {
        runOnMain {
            cancelCrossfade()
            handler.removeCallbacks(startupStallWatchdog)
            handler.removeCallbacks(networkHandoffRecoveryRunnable)
            clearPendingNetworkRecovery()
            flushActiveListeningEvent()
            activePlayer.playWhenReady = false
            activePlayer.seekTo(0L)
            currentBassEnergy = 0f
            isPlayerCurrentlyPlaying = false
            broadcastSnapshot(persist = true)
            SonoraWidgetProvider.pushUpdate(applicationContext)
        }
    }

    fun seekToMs(positionMs: Long) {
        runOnMain {
            if (activePlayer.mediaItemCount > 0) {
                cancelCrossfade()
                handler.removeCallbacks(startupStallWatchdog)
                activePlayer.seekTo(positionMs.coerceAtLeast(0L))
                broadcastSnapshot(persist = true)
            }
        }
    }

    fun skipNext() {
        runOnMain {
            activeRequestId.incrementAndGet()
            pausedAtElapsedMs = 0L
            clearPendingNetworkRecovery()
            cancelCrossfade()
            handler.removeCallbacks(startupStallWatchdog)
            handler.removeCallbacks(networkHandoffRecoveryRunnable)
            flushActiveListeningEvent()
            if (activePlayer.hasNextMediaItem()) {
                activePlayer.seekToNextMediaItem()
            } else if (activePlayer.mediaItemCount > 0) {
                activePlayer.seekTo(0, 0L)
            }
            broadcastSnapshot(persist = true)
        }
    }

    fun skipPrevious() {
        runOnMain {
            cancelCrossfade()
            handler.removeCallbacks(startupStallWatchdog)
            if (activePlayer.currentPosition > 3500L) {
                activePlayer.seekTo(0L)
            } else {
                activeRequestId.incrementAndGet()
                pausedAtElapsedMs = 0L
                clearPendingNetworkRecovery()
                handler.removeCallbacks(networkHandoffRecoveryRunnable)
                if (activePlayer.hasPreviousMediaItem()) {
                    flushActiveListeningEvent()
                    activePlayer.seekToPreviousMediaItem()
                } else if (activePlayer.mediaItemCount > 0) {
                    activePlayer.seekTo(0, 0L)
                }
            }
            broadcastSnapshot(persist = true)
        }
    }

    fun setVolumeAndMute(volume: Float, muted: Boolean) {
        runOnMain {
            userVolume = volume.coerceIn(0f, 1f)
            isMuted = muted
            if (!crossfadeEngine.isCrossfading) {
                activePlayer.volume = if (isMuted) 0f else userVolume
            }
            broadcastSnapshot(persist = true)
        }
    }

    fun setPlaybackSpeed(speed: Float) {
        setPlaybackSpeedAndPitch(
            speed = speed,
            pitch = if (lockPitchEnabled) 1.0f else currentPlaybackPitch,
            lockPitch = lockPitchEnabled
        )
    }

    fun setPlaybackSpeedAndPitch(speed: Float, pitch: Float, lockPitch: Boolean) {
        runOnMain {
            val clampedSpeed = speed.coerceIn(0.5f, 2.0f)
            val clampedPitch = pitch.coerceIn(0.5f, 2.0f)
            currentPlaybackSpeed = clampedSpeed
            currentPlaybackPitch = clampedPitch
            lockPitchEnabled = lockPitch
            val effectivePitch = if (lockPitch) 1.0f else clampedPitch
            val params = PlaybackParameters(clampedSpeed, effectivePitch)
            activePlayer.playbackParameters = params
            crossfadeEngine.getSecondaryOrNull()?.let { it.playbackParameters = params }
            broadcastSnapshot(persist = true)
        }
    }

    fun setStereoBalanceAndMono(balance: Float, mono: Boolean) {
        runOnMain {
            val clampedBalance = balance.coerceIn(-1.0f, 1.0f)
            val wasBypassed = balanceProcessor.isBypassed()
            currentBalance = clampedBalance
            currentMonoDownmix = mono
            RemoteServerPrefs.setStereoBalance(applicationContext, clampedBalance)
            RemoteServerPrefs.setMonoDownmix(applicationContext, mono)
            val active = if (this::activePlayer.isInitialized) {
                queueTracks.getOrNull(activePlayer.currentMediaItemIndex)
            } else null
            balanceProcessor.updateParameters(
                balanceValue = clampedBalance,
                mono = mono,
                preampDb = currentPreampDb,
                normalizationEnabled = currentNormalizationEnabled,
                replayGainDb = 0f,
                trackLoudnessDb = active?.loudnessDb
            )
            // Media3 caches AudioProcessor.isActive() on pipeline flush; force one flush when leaving bypass mid-track
            if (wasBypassed && !balanceProcessor.isBypassed() && this::activePlayer.isInitialized && activePlayer.mediaItemCount > 0) {
                activePlayer.seekTo(activePlayer.currentPosition)
            }
            broadcastSnapshot(persist = false)
        }
    }

    fun updateAmbientMixer(
        brown: Float,
        pink: Float,
        rain: Float,
        masterVol: Float,
        blendWithMusic: Boolean
    ) {
        runOnMain {
            ambientEngine.updateLevels(brown, pink, rain, masterVol, blendWithMusic)
            val st = ambientEngine.currentState()
            if (!st.hasActiveLevels) {
                handler.removeCallbacks(focusTimerTicker)
                cancelFocusNotification()
                releaseFocusWakeLock()
            } else if (!blendWithMusic) {
                if (this::activePlayer.isInitialized && activePlayer.playWhenReady) {
                    activePlayer.playWhenReady = false
                }
                if (st.soloModeActive) {
                    acquireFocusWakeLock()
                    startSoloFocusForeground(isPlaying = true)
                } else {
                    releaseFocusWakeLock()
                }
            } else {
                cancelFocusNotification()
                releaseFocusWakeLock()
            }
        }
    }

    fun toggleSoloFocusPlayPause() {
        runOnMain {
            val st = ambientEngine.currentState()
            if (!st.hasActiveLevels) return@runOnMain
            if (st.blendWithMusic) return@runOnMain
            val nextPaused = st.soloModeActive
            ambientEngine.setSoloPaused(nextPaused)
            if (nextPaused) {
                releaseFocusWakeLock()
                startSoloFocusForeground(isPlaying = false)
            } else {
                if (this::activePlayer.isInitialized && activePlayer.playWhenReady) {
                    activePlayer.playWhenReady = false
                }
                acquireFocusWakeLock()
                startSoloFocusForeground(isPlaying = true)
            }
        }
    }

    fun stopAmbientMixer() {
        runOnMain {
            handler.removeCallbacks(focusTimerTicker)
            ambientEngine.stopAll()
            cancelFocusNotification()
            releaseFocusWakeLock()
        }
    }

    fun setAmbientFocusTimerMinutes(minutes: Int) {
        runOnMain {
            handler.removeCallbacks(focusTimerTicker)
            if (minutes <= 0) {
                ambientEngine.setTimerEndAtMs(0L)
            } else {
                val endAt = System.currentTimeMillis() + minutes * 60_000L
                ambientEngine.setTimerEndAtMs(endAt)
                handler.post(focusTimerTicker)
            }
        }
    }

    private fun acquireFocusWakeLock() {
        try {
            if (focusWakeLock == null) {
                val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager
                focusWakeLock = pm?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "sonora:focus_mixer")?.apply {
                    setReferenceCounted(false)
                }
            }
            if (focusWakeLock?.isHeld != true) {
                focusWakeLock?.acquire(4 * 60 * 60 * 1000L)
            }
        } catch (err: Throwable) {
            Log.w(TAG, "Focus WakeLock acquire failed: ${err.message}")
        }
    }

    private fun releaseFocusWakeLock() {
        runCatching {
            if (focusWakeLock?.isHeld == true) {
                focusWakeLock?.release()
            }
        }
    }

    private fun startSoloFocusForeground(isPlaying: Boolean) {
        try {
            val openAppIntent = Intent(this, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val contentPi = PendingIntent.getActivity(
                this, 420, openAppIntent,
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            )
            val toggleIntent = Intent(this, SonoraPlaybackService::class.java).apply {
                action = ACTION_FOCUS_PLAY_PAUSE
            }
            val togglePi = PendingIntent.getService(
                this, 421, toggleIntent,
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            )
            val stopIntent = Intent(this, SonoraPlaybackService::class.java).apply {
                action = ACTION_FOCUS_STOP
            }
            val stopPi = PendingIntent.getService(
                this, 422, stopIntent,
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            )
            val notification = NotificationCompat.Builder(this, PLAYBACK_CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_sonora)
                .setContentTitle("SONORA Focus Mixer")
                .setContentText(if (isPlaying) "Ambient soundscape playing" else "Ambient soundscape paused")
                .setContentIntent(contentPi)
                .setOngoing(isPlaying)
                .setSilent(true)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .addAction(
                    if (isPlaying) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play,
                    if (isPlaying) "Pause" else "Play",
                    togglePi
                )
                .addAction(
                    android.R.drawable.ic_menu_close_clear_cancel,
                    "Stop",
                    stopPi
                )
                .build()

            if (isPlaying) {
                ServiceCompat.startForeground(
                    this,
                    FOCUS_NOTIF_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                )
            } else {
                val nm = getSystemService(NotificationManager::class.java)
                nm?.notify(FOCUS_NOTIF_ID, notification)
            }
        } catch (err: Throwable) {
            Log.w(TAG, "Unable to start Focus Mixer foreground notification: ${err.message}")
        }
    }

    private fun cancelFocusNotification() {
        try {
            val musicActive = this::activePlayer.isInitialized && activePlayer.isPlaying
            if (!musicActive) {
                runCatching { ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE) }
            }
            val nm = getSystemService(NotificationManager::class.java)
            nm?.cancel(FOCUS_NOTIF_ID)
        } catch (_: Throwable) {
        }
    }

    fun setShuffleAndRepeat(shuffle: Boolean, repeatModeStr: String) {
        runOnMain {
            val rep = when (repeatModeStr) {
                "one" -> Player.REPEAT_MODE_ONE
                "all" -> Player.REPEAT_MODE_ALL
                else -> Player.REPEAT_MODE_OFF
            }
            activePlayer.shuffleModeEnabled = shuffle
            activePlayer.repeatMode = rep
            crossfadeEngine.getSecondaryOrNull()?.let {
                it.shuffleModeEnabled = shuffle
                it.repeatMode = rep
            }
            broadcastSnapshot(persist = true)
        }
    }

    private var currentBalance: Float = 0f
    private var currentMonoDownmix: Boolean = false
    private var currentPreampDb: Float = 0f
    private var currentNormalizationEnabled: Boolean = false

    private val usbDeviceCallback = object : AudioDeviceCallback() {
        override fun onAudioDevicesAdded(addedDevices: Array<out AudioDeviceInfo>?) {
            refreshUsbBitPerfectMixer()
        }

        override fun onAudioDevicesRemoved(removedDevices: Array<out AudioDeviceInfo>?) {
            refreshUsbBitPerfectMixer()
        }
    }

    private fun isCurrentQueueStudioAlbum(): Boolean {
        if (queueTracks.size < 4) return false
        val firstAlbum = queueTracks.firstOrNull()?.albumTitle?.trim().orEmpty()
        if (firstAlbum.isEmpty() || firstAlbum.equals("Single", true) || firstAlbum.equals("Unknown Album", true)) return false
        return queueTracks.count { it.albumTitle.equals(firstAlbum, true) } >= queueTracks.size - 1
    }

    private fun findUsbOutputDevice(): AudioDeviceInfo? {
        val mgr = audioManagerRef ?: return null
        return mgr.getDevices(AudioManager.GET_DEVICES_OUTPUTS).firstOrNull {
            it.type == AudioDeviceInfo.TYPE_USB_DEVICE || it.type == AudioDeviceInfo.TYPE_USB_HEADSET
        }
    }

    private fun clearUsbBitPerfectMixer() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            try {
                val mgr = audioManagerRef ?: return
                val attrs = lastAudioAttrs?.audioAttributesV21?.audioAttributes ?: return
                val usb = findUsbOutputDevice() ?: return
                mgr.clearPreferredMixerAttributes(attrs, usb)
            } catch (_: Throwable) {
            }
        }
        usbBitPerfectActive = false
    }

    private fun refreshUsbBitPerfectMixer() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            usbBitPerfectActive = false
            return
        }
        val active = if (this::activePlayer.isInitialized) queueTracks.getOrNull(activePlayer.currentMediaItemIndex) else null
        val isLosslessTrack = activeAudioQuality?.isLossless == true ||
            active?.codec?.lowercase()?.let { it.contains("flac") || it.contains("wav") || it.contains("alac") } == true ||
            active?.sourceTag == "OpenSubsonic" ||
            active?.providerId == "local"

        if (!usbBitPerfectEnabled || !isLosslessTrack) {
            clearUsbBitPerfectMixer()
            return
        }
        val usb = findUsbOutputDevice()
        if (usb == null) {
            usbBitPerfectActive = false
            return
        }
        try {
            val mgr = audioManagerRef ?: return
            val attrs = lastAudioAttrs?.audioAttributesV21?.audioAttributes ?: return
            val supported = mgr.getSupportedMixerAttributes(usb)
            val bitPerfectAttr = supported.firstOrNull {
                it.mixerBehavior == AudioMixerAttributes.MIXER_BEHAVIOR_BIT_PERFECT
            }
            if (bitPerfectAttr != null) {
                val applied = mgr.setPreferredMixerAttributes(attrs, usb, bitPerfectAttr)
                usbBitPerfectActive = applied
                Log.i(TAG, "USB-C Bit-Perfect mixer applied=$applied on ${usb.productName}")
            } else {
                usbBitPerfectActive = false
            }
        } catch (err: Throwable) {
            Log.w(TAG, "USB-C Bit-Perfect mixer unsupported: ${err.message}")
            usbBitPerfectActive = false
        }
    }

    fun setAutoplayEnabled(enabled: Boolean) {
        runOnMain {
            autoplayEnabled = enabled
            RemoteServerPrefs.setAutoplayEnabled(applicationContext, enabled)
            broadcastSnapshot(persist = false)
        }
    }

    fun setSleepTimerEndOfTrack(enabled: Boolean) {
        runOnMain {
            sleepTimerEndOfTrack = enabled
            if (enabled) {
                sleepTimerEndAtMs = 0L
                handler.removeCallbacks(sleepTimerTicker)
                if (this::activePlayer.isInitialized) {
                    activePlayer.volume = if (isMuted) 0f else userVolume
                }
            }
            broadcastSnapshot(persist = false)
        }
    }

    fun setSleepTimerDurationMs(durationMs: Long) {
        runOnMain {
            handler.removeCallbacks(sleepTimerTicker)
            if (durationMs > 0L) {
                sleepTimerEndOfTrack = false
                sleepTimerEndAtMs = System.currentTimeMillis() + durationMs
                handler.post(sleepTimerTicker)
            } else {
                sleepTimerEndAtMs = 0L
                if (this::activePlayer.isInitialized) {
                    activePlayer.volume = if (isMuted) 0f else userVolume
                }
            }
            broadcastSnapshot(persist = false)
        }
    }

    fun setSkipSilenceEnabled(enabled: Boolean) {
        runOnMain {
            skipSilenceEnabled = enabled
            RemoteServerPrefs.setSkipSilenceEnabled(applicationContext, enabled)
            if (this::activePlayer.isInitialized) {
                activePlayer.skipSilenceEnabled = enabled && !isCurrentQueueStudioAlbum()
            }
            broadcastSnapshot(persist = false)
        }
    }

    private fun fetchSponsorSegmentsForTrack(track: AndroidQueueTrack) {
        if (
            !skipSponsorBlockEnabled ||
            track.sourceUri.startsWith("file://") ||
            track.sourceUri.startsWith("content://") ||
            track.sourceTag == "Studio-AAC320" ||
            track.providerId.equals("subsonic", true) ||
            track.providerId.equals("local", true)
        ) {
            activeSponsorSegments = emptyList()
            lastSponsorFetchedKey = null
            return
        }
        val ytRegex = Regex("^[A-Za-z0-9_-]{11}$")
        val candidate = track.matchedRemoteId?.trim().takeIf { !it.isNullOrEmpty() && ytRegex.matches(it) }
            ?: track.id.removePrefix("yt:").trim().takeIf { ytRegex.matches(it) }
        if (candidate == null) {
            activeSponsorSegments = emptyList()
            lastSponsorFetchedKey = null
            return
        }
        val key = "${track.id}:$candidate"
        if (lastSponsorFetchedKey == key) return
        lastSponsorFetchedKey = key
        serviceScope.launch(Dispatchers.IO) {
            val segs = SponsorBlockClient.fetchMusicOfftopicSegments(candidate)
            handler.post {
                if (activeTrackRef?.id == track.id && lastSponsorFetchedKey == key) {
                    activeSponsorSegments = segs
                    broadcastSnapshot(persist = false)
                }
            }
        }
    }

    fun undoSponsorBlockSkip(uuid: String, startMs: Long) {
        runOnMain {
            suppressedSponsorUuids.add(uuid)
            if (this::activePlayer.isInitialized && activePlayer.mediaItemCount > 0) {
                cancelCrossfade()
                activePlayer.seekTo(startMs.coerceAtLeast(0L))
                broadcastSnapshot(persist = false)
            }
        }
    }

    fun setGaplessEnabled(enabled: Boolean) {
        runOnMain {
            gaplessEnabled = enabled
            RemoteServerPrefs.setGaplessEnabled(applicationContext, enabled)
            broadcastSnapshot(persist = false)
        }
    }

    fun setSponsorBlockEnabled(enabled: Boolean) {
        runOnMain {
            skipSponsorBlockEnabled = enabled
            RemoteServerPrefs.setSkipSponsorBlock(applicationContext, enabled)
            if (!enabled) {
                activeSponsorSegments = emptyList()
                lastSponsorFetchedKey = null
            } else {
                activeTrackRef?.takeIf { !isPendingTrack(it) }?.let { fetchSponsorSegmentsForTrack(it) }
            }
            broadcastSnapshot(persist = false)
        }
    }

    fun setUsbBitPerfectEnabled(enabled: Boolean) {
        runOnMain {
            usbBitPerfectEnabled = enabled
            RemoteServerPrefs.setUsbBitPerfectEnabled(applicationContext, enabled)
            refreshUsbBitPerfectMixer()
            broadcastSnapshot(persist = false)
        }
    }

    fun applyDspSettings(dspJson: JSONObject) {
        runOnMain {
            val eqEnabled = dspJson.optBoolean("eqEnabled", false)
            val bandsArr = dspJson.optJSONArray("bandsDb") ?: JSONArray()
            val bands = FloatArray(bandsArr.length().coerceAtLeast(10)) { idx ->
                if (idx < bandsArr.length()) bandsArr.optDouble(idx, 0.0).toFloat() else 0f
            }
            val preampDb = dspJson.optDouble("preampDb", 0.0).toFloat()
            val bassDb = dspJson.optDouble("bassBoostDb", 0.0).toFloat()
            val trebleDb = dspJson.optDouble("trebleBoostDb", 0.0).toFloat()
            val balance = if (dspJson.has("balance")) {
                dspJson.optDouble("balance", currentBalance.toDouble()).toFloat().coerceIn(-1.0f, 1.0f)
            } else {
                currentBalance
            }
            val mono = if (dspJson.has("monoDownmix")) {
                dspJson.optBoolean("monoDownmix", currentMonoDownmix)
            } else {
                currentMonoDownmix
            }
            val norm = dspJson.optBoolean("normalizationEnabled", false)
            val replayGain = dspJson.optDouble("replaygainDb", 0.0).toFloat()
            crossfadeMs = dspJson.optInt("crossfadeMs", RemoteServerPrefs.DEFAULT_CROSSFADE_MS).coerceIn(0, 12000)
            RemoteServerPrefs.setCrossfadeMs(applicationContext, crossfadeMs)

            val presetName = dspJson.optString("presetName", dspJson.optString("eqPresetName", "")).trim()
            if (presetName.isNotEmpty()) {
                activeEqPresetName = presetName
                RemoteServerPrefs.setEqPresetName(applicationContext, presetName)
            }

            currentBalance = balance
            currentMonoDownmix = mono
            currentPreampDb = preampDb
            currentNormalizationEnabled = norm
            RemoteServerPrefs.setNormalizationEnabled(applicationContext, norm)
            RemoteServerPrefs.setEqStateJson(applicationContext, dspJson.toString())

            val active = if (this::activePlayer.isInitialized) queueTracks.getOrNull(activePlayer.currentMediaItemIndex) else null
            balanceProcessor.updateParameters(
                balanceValue = balance,
                mono = mono,
                preampDb = preampDb,
                normalizationEnabled = norm,
                replayGainDb = replayGain,
                trackLoudnessDb = active?.loudnessDb
            )
            if (this::activePlayer.isInitialized) {
                audioEffects.attachToSession(activePlayer.audioSessionId)
            }
            audioEffects.updateDsp(eqEnabled, bands, bassDb, trebleDb, norm, preampDb)
            broadcastSnapshot(persist = false)
        }
    }

    private fun extractPaletteAsync(artworkUri: String?) {
        if (artworkUri.isNullOrBlank()) {
            activePalette = null
            lastPaletteArtwork = null
            return
        }
        if (artworkUri == lastPaletteArtwork && activePalette != null) return
        lastPaletteArtwork = artworkUri
        serviceScope.launch(Dispatchers.IO) {
            val extracted = ArtworkPaletteExtractor.extractFromUri(applicationContext, artworkUri)
            handler.post {
                if (lastPaletteArtwork == artworkUri) {
                    activePalette = extracted
                    broadcastSnapshot(persist = false)
                    SonoraWidgetProvider.pushUpdate(applicationContext)
                }
            }
        }
    }

    private fun maybeRecordPlayHistory(completed: Boolean) {
        val track = activeTrackRef ?: return
        val listened = activeTrackAccumulatedMs
        val dur = track.durationMs
        val thresholdMet = listened >= 30_000L || (dur > 0L && listened >= dur / 2L && listened >= 10_000L)
        if (!thresholdMet && !completed) return

        val existingRowId = activeTrackHistoryRowId
        serviceScope.launch(Dispatchers.IO) {
            runCatching {
                val dao = SonoraDatabase.getInstance(applicationContext).playHistoryDao()
                if (existingRowId > 0L) {
                    dao.updateProgress(existingRowId, listened.coerceAtLeast(1000L), completed)
                } else if (thresholdMet) {
                    val insertedId = dao.insert(
                        PlayHistoryEntity(
                            canonicalId = track.id,
                            title = track.title.ifBlank { "Untitled" },
                            artist = track.artistName.ifBlank { "Unknown Artist" },
                            album = track.albumTitle.ifBlank { "Single" },
                            artworkUrl = track.artworkPath,
                            listenedMs = listened.coerceAtLeast(1000L),
                            completed = completed,
                            playedAt = System.currentTimeMillis()
                        )
                    )
                    handler.post {
                        if (activeTrackRef?.id == track.id && activeTrackHistoryRowId <= 0L) {
                            activeTrackHistoryRowId = insertedId
                        }
                    }
                }
            }
        }
    }

    private fun flushActiveListeningEvent() {
        val track = activeTrackRef ?: return
        val startedAt = activeTrackStartedAtMs
        activeTrackStartedAtMs = 0L
        if (startedAt <= 0L) return
        val elapsedMs = (System.currentTimeMillis() - startedAt).coerceAtLeast(0L)
        val cappedMs = if (track.durationMs > 0L) elapsedMs.coerceAtMost(track.durationMs + 5000L) else elapsedMs
        if (cappedMs < 5_000L) return

        serviceScope.launch(Dispatchers.IO) {
            runCatching {
                SonoraDatabase.getInstance(applicationContext).listeningStatsDao().insertEvent(
                    ListeningEventEntity(
                        trackId = track.id,
                        title = track.title,
                        artistName = track.artistName,
                        albumTitle = track.albumTitle,
                        artworkUrl = track.artworkPath,
                        durationListenedMs = cappedMs,
                        playedAtMs = System.currentTimeMillis()
                    )
                )
            }
        }
    }

    private fun buildMediaItem(track: AndroidQueueTrack): MediaItem {
        val metaBuilder = MediaMetadata.Builder()
            .setTitle(track.title)
            .setArtist(track.artistName)
            .setAlbumTitle(track.albumTitle)
            .setAlbumArtist(track.artistName)
        if (track.durationMs > 0L) {
            metaBuilder.setDurationMs(track.durationMs)
        }

        val art = track.artworkPath?.trim()
        val isLocalContentAudio = track.sourceUri.startsWith("content://")
        if (!art.isNullOrEmpty() && !(isLocalContentAudio && art.startsWith("data:image/"))) {
            try {
                if (art.startsWith("data:image/") && art.contains(";base64,")) {
                    val b64 = art.substringAfter(";base64,")
                    val rawBytes = Base64.decode(b64, Base64.DEFAULT)
                    val safeBytes = if (rawBytes.size > WidgetArtRenderer.MAX_ARTWORK_IPC_BYTES) {
                        WidgetArtRenderer.downscaleAndCompressInlineArtwork(
                            rawBytes,
                            maxPx = WidgetArtRenderer.MAX_MEDIA_SESSION_PX,
                            maxBytes = WidgetArtRenderer.MAX_ARTWORK_IPC_BYTES
                        ) ?: rawBytes
                    } else {
                        rawBytes
                    }
                    if (safeBytes.size <= WidgetArtRenderer.MAX_ARTWORK_IPC_BYTES * 2) {
                        metaBuilder.setArtworkData(safeBytes, MediaMetadata.PICTURE_TYPE_FRONT_COVER)
                    }
                } else if (art.startsWith("http://") || art.startsWith("https://")) {
                    val upgraded = ArtworkUrlResolver.resolve(art, ArtworkSlot.LOCK_SCREEN) ?: art
                    metaBuilder.setArtworkUri(Uri.parse(upgraded))
                } else if (art.startsWith("content://") || art.startsWith("file://")) {
                    metaBuilder.setArtworkUri(Uri.parse(art))
                } else {
                    metaBuilder.setArtworkUri(Uri.fromFile(java.io.File(art)))
                }
            } catch (_: Throwable) {
            }
        } else if (isLocalContentAudio) {
            // Let SonoraBitmapLoader extract full 1200x1200 embedded/MediaStore cover art for Lock Screen
            metaBuilder.setArtworkUri(Uri.parse(track.sourceUri))
        }

        val effectiveSource = if (track.sourceUri.isBlank() || track.sourceUri.startsWith("itunes:")) {
            "$PENDING_SCHEME_PREFIX${track.id}"
        } else {
            track.sourceUri
        }

        val uri = when {
            effectiveSource.startsWith("content://") ||
                effectiveSource.startsWith("http://") ||
                effectiveSource.startsWith("https://") ||
                effectiveSource.startsWith("file://") ||
                effectiveSource.startsWith(PENDING_SCHEME_PREFIX) -> Uri.parse(effectiveSource)
            else -> Uri.fromFile(java.io.File(effectiveSource))
        }

        val explicitMime = track.codec?.lowercase()?.let { c ->
            when {
                c.contains("mpegurl") || c.contains("m3u8") -> MimeTypes.APPLICATION_M3U8
                c.contains("audio/mp4") || c == "mp4" || c == "m4a" || c == "aac" -> MimeTypes.AUDIO_MP4
                c.contains("audio/webm") || c == "webm" || c == "opus" -> MimeTypes.AUDIO_WEBM
                c.contains("flac") -> MimeTypes.AUDIO_FLAC
                c.startsWith("audio/") -> c.substringBefore(';').trim()
                else -> null
            }
        }

        val isHttpProgressive = (effectiveSource.startsWith("http://") || effectiveSource.startsWith("https://")) &&
            explicitMime != MimeTypes.APPLICATION_M3U8 &&
            !effectiveSource.contains(".m3u8", ignoreCase = true)
        val codecTag = when {
            track.sourceTag == "Studio-AAC320" -> "aac320"
            track.sourceTag == "ManualOverride" && !track.matchedRemoteId.isNullOrBlank() -> "ov:${track.matchedRemoteId}"
            explicitMime == MimeTypes.AUDIO_WEBM -> "opus"
            explicitMime == MimeTypes.AUDIO_FLAC -> "flac"
            explicitMime == MimeTypes.AUDIO_MP4 -> "aac"
            else -> (track.codec ?: "audio").lowercase().substringAfter('/').take(8)
        }

        return MediaItem.Builder()
            .setMediaId(track.id)
            .setUri(uri)
            .apply {
                if (explicitMime != null) {
                    setMimeType(explicitMime)
                }
                if (isHttpProgressive) {
                    setCustomCacheKey("sonora:${track.id}:$codecTag")
                }
            }
            .setMediaMetadata(metaBuilder.build())
            .build()
    }

    fun buildSnapshotJsonString(): String {
        val idx = activePlayer.currentMediaItemIndex
        val activeTrack = queueTracks.getOrNull(idx)
        val rawDur = activePlayer.duration
        val durationMs = when {
            rawDur > 0L && rawDur != C.TIME_UNSET -> rawDur
            activeTrack != null && activeTrack.durationMs > 0L -> activeTrack.durationMs
            else -> 0L
        }
        val statusStr = when {
            activePlayer.playbackState == Player.STATE_BUFFERING -> "buffering"
            activePlayer.isPlaying -> "playing"
            activePlayer.playbackState == Player.STATE_READY && !activePlayer.playWhenReady && activePlayer.mediaItemCount > 0 -> "paused"
            else -> "stopped"
        }
        val repeatStr = when (activePlayer.repeatMode) {
            Player.REPEAT_MODE_ONE -> "one"
            Player.REPEAT_MODE_ALL -> "all"
            else -> "off"
        }

        val effectiveQuality = activeAudioQuality?.let { q ->
            if (q.bitrateKbps != null && q.bitrateKbps > 0) q
            else q.copy(bitrateKbps = activeTrack?.bitrateKbps)
        } ?: activeTrack?.let { t ->
            if (!t.codec.isNullOrBlank() || (t.bitrateKbps ?: 0) > 0) {
                val c = t.codec.orEmpty().lowercase()
                val label = when {
                    c.contains("flac") -> "FLAC"
                    c.contains("alac") -> "ALAC"
                    c.contains("wav") || c.contains("pcm") -> "PCM"
                    c.contains("opus") || c.contains("webm") -> "OPUS"
                    c.contains("mp4") || c.contains("m4a") || c.contains("aac") -> "AAC"
                    c.contains("mp3") || c.contains("mpeg") -> "MP3"
                    else -> c.substringAfter('/').uppercase().ifBlank { "AUDIO" }
                }
                val lossless = label == "FLAC" || label == "ALAC" || label == "PCM"
                val sr = t.sampleRateHz ?: if (label == "OPUS") 48_000 else 44_100
                AudioQualityInfo(
                    mimeType = t.codec,
                    codecLabel = label,
                    bitrateKbps = t.bitrateKbps,
                    sampleRateHz = sr,
                    bitDepth = t.bitDepth,
                    isLossless = lossless,
                    isHiRes = lossless && (sr >= 88_200 || (t.bitDepth ?: 0) >= 24)
                )
            } else null
        }

        val effectiveQualityBadge = effectiveQuality?.formatBadge()
        val activeSource = activeTrack?.let { t ->
            when {
                t.sourceUri.startsWith("content://") -> "Local"
                t.sourceUri.startsWith("file://") -> "Offline"
                !t.sourceTag.isNullOrBlank() -> {
                    val tag = when {
                        t.sourceTag == "Studio-AAC320" -> "aac320"
                        t.sourceTag == "ManualOverride" && !t.matchedRemoteId.isNullOrBlank() -> "ov:${t.matchedRemoteId}"
                        t.codec?.contains("webm", true) == true || t.codec?.contains("opus", true) == true -> "opus"
                        else -> "aac"
                    }
                    val key = "sonora:${t.id}:$tag"
                    if (SonoraMediaCache.isCached(applicationContext, key)) "Cache (${t.sourceTag})" else t.sourceTag
                }
                else -> "Stream"
            }
        }

        return JSONObject().apply {
            put("status", statusStr)
            put("isPlaying", activePlayer.isPlaying)
            put("syncEpochMs", System.currentTimeMillis())
            put("trackId", activeTrack?.id ?: JSONObject.NULL)
            put("queueIndex", if (activePlayer.mediaItemCount > 0) idx else -1)
            put("positionMs", activePlayer.currentPosition.coerceAtLeast(0L))
            put("bufferedPositionMs", activePlayer.bufferedPosition.coerceAtLeast(0L))
            put("durationMs", durationMs)
            put("volume", userVolume.toDouble())
            put("muted", isMuted)
            put("shuffle", activePlayer.shuffleModeEnabled)
            put("repeatMode", repeatStr)
            put("playbackSpeed", activePlayer.playbackParameters.speed.toDouble())
            put("playbackPitch", currentPlaybackPitch.toDouble())
            put("lockPitch", lockPitchEnabled)
            put("stereoBalance", currentBalance.toDouble())
            put("monoDownmix", currentMonoDownmix)
            put("audioQualityLabel", effectiveQualityBadge ?: JSONObject.NULL)
            put("bitrateKbps", effectiveQuality?.bitrateKbps ?: JSONObject.NULL)
            put("sampleRateHz", effectiveQuality?.sampleRateHz ?: JSONObject.NULL)
            put("bitDepth", effectiveQuality?.bitDepth ?: JSONObject.NULL)
            put("isLossless", effectiveQuality?.isLossless ?: false)
            put("isHiRes", effectiveQuality?.isHiRes ?: false)
            put("limiterActive", audioEffects.isLimiterActive())
            put("skipSilenceEnabled", skipSilenceEnabled)
            put("usbBitPerfectActive", usbBitPerfectActive)
            put("activeSourceTag", activeSource ?: JSONObject.NULL)
            put("sleepTimerEndOfTrack", sleepTimerEndOfTrack)
            put("sleepTimerEndAtMs", if (sleepTimerEndAtMs > 0L) sleepTimerEndAtMs else JSONObject.NULL)
            put("bassEnergy", if (activePlayer.isPlaying && currentBassEnergy > 0.01f) currentBassEnergy.toDouble() else JSONObject.NULL)
            if (activePalette != null) {
                put("palette", JSONObject().apply {
                    put("dominantHex", activePalette!!.dominantHex)
                    put("darkMutedHex", activePalette!!.darkMutedHex)
                    put("vibrantHex", activePalette!!.vibrantHex)
                })
            } else {
                put("palette", JSONObject.NULL)
            }
            put("error", lastError ?: JSONObject.NULL)
        }.toString()
    }

    private fun serializeQueueTrackJson(t: AndroidQueueTrack, liked: Boolean = false): JSONObject {
        return JSONObject().apply {
            put("id", t.id)
            put("title", t.title)
            put("artistName", t.artistName)
            put("albumTitle", t.albumTitle)
            put("sourceUri", t.sourceUri)
            put("artworkPath", t.artworkPath ?: JSONObject.NULL)
            put("durationMs", t.durationMs)
            put("codec", t.codec ?: JSONObject.NULL)
            put("bitrateKbps", t.bitrateKbps ?: JSONObject.NULL)
            put("sampleRateHz", t.sampleRateHz ?: JSONObject.NULL)
            put("matchedRemoteId", t.matchedRemoteId ?: JSONObject.NULL)
            put("providerId", t.providerId)
            put("sourceTag", t.sourceTag ?: JSONObject.NULL)
            put("bitDepth", t.bitDepth ?: JSONObject.NULL)
            put("trackNumber", t.trackNumber)
            put("liked", liked)
        }
    }

    fun buildFullPlaybackSnapshotJson(): String {
        val compact = JSONObject(buildSnapshotJsonString())
        val idx = if (this::activePlayer.isInitialized && activePlayer.mediaItemCount > 0) {
            activePlayer.currentMediaItemIndex
        } else -1
        val activeTrack = queueTracks.getOrNull(idx)
        val queueArr = JSONArray()
        for (i in 0 until queueTracks.size.coerceAtMost(250)) {
            val t = queueTracks[i]
            queueArr.put(serializeQueueTrackJson(t, liked = (i == idx && activeTrackLiked)))
        }
        val sponsorArr = JSONArray()
        for (seg in activeSponsorSegments) {
            sponsorArr.put(
                JSONObject().apply {
                    put("u", seg.uuid)
                    put("s", seg.startMs)
                    put("e", seg.endMs)
                }
            )
        }
        val now = System.currentTimeMillis()
        val sleepRem = if (sleepTimerEndAtMs > now) (sleepTimerEndAtMs - now) else 0L
        val statusStr = compact.optString("status", "stopped")
        val audioSpec = if (compact.has("audioQualityLabel") && !compact.isNull("audioQualityLabel")) {
            compact.opt("audioQualityLabel")
        } else JSONObject.NULL

        return compact.apply {
            put("currentTrack", if (activeTrack != null) serializeQueueTrackJson(activeTrack, liked = activeTrackLiked) else JSONObject.NULL)
            put("queue", queueArr)
            put("currentIndex", idx)
            put("isBuffering", statusStr == "buffering")
            put("isLiked", activeTrackLiked)
            put("shuffleMode", compact.optBoolean("shuffle", false))
            put("autoplayEnabled", autoplayEnabled)
            put("audioFormatSpec", audioSpec)
            put("sleepTimerRemainingMs", sleepRem)
            put("sleepTimerEndAtMs", if (sleepTimerEndAtMs > now) sleepTimerEndAtMs else 0L)
            put("sleepTimerEndOfTrack", sleepTimerEndOfTrack)
            put("limiterActive", audioEffects.isLimiterActive())
            put("activeEqPreset", activeEqPresetName)
            put("sponsorSegments", sponsorArr)
        }.toString()
    }

    private fun updateCachedWidgetSnapshot() {
        val active = if (this::activePlayer.isInitialized) {
            queueTracks.getOrNull(activePlayer.currentMediaItemIndex)
        } else null
        cachedWidgetSnapshot = if (active != null) {
            WidgetTrackSnapshot(
                trackId = active.id,
                title = active.title,
                artist = active.artistName,
                artworkUrl = active.artworkPath,
                isPlaying = isPlayerCurrentlyPlaying,
                dominantHex = activePalette?.dominantHex,
                vibrantHex = activePalette?.vibrantHex
            )
        } else null
    }

    private var lastTickEmitMs = 0L

    /** Light progress tick: `{ p: positionMs, t: durationMs, b: bufferedMs, buf: isBuffering }`. */
    private fun broadcastTickThrottled(nowMs: Long) {
        if (!this::activePlayer.isInitialized) return
        if (nowMs - lastTickEmitMs < 1_000L) return
        lastTickEmitMs = nowMs
        updateCachedWidgetSnapshot()
        val dur = activePlayer.duration
        val tick = JSONObject().apply {
            put("p", activePlayer.currentPosition.coerceAtLeast(0L))
            put("t", if (dur == C.TIME_UNSET) 0L else dur.coerceAtLeast(0L))
            put("b", activePlayer.bufferedPosition.coerceAtLeast(0L))
            put("buf", activePlayer.playbackState == Player.STATE_BUFFERING)
        }
        SonoraPlaybackCoordinator.emitTick(tick.toString())
    }

    private fun broadcastSnapshot(persist: Boolean) {
        if (!this::activePlayer.isInitialized) return
        updateCachedWidgetSnapshot()
        if (persist) {
            saveSessionState()
        }
        val compactJson = buildSnapshotJsonString()
        val fullJson = buildFullPlaybackSnapshotJson()
        SonoraPlaybackCoordinator.emitFullSnapshot(compactJson, fullJson)
    }

    private fun saveSessionState() {
        if (!this::activePlayer.isInitialized) return
        try {
            val arr = JSONArray()
            for (t in queueTracks.take(250)) {
                arr.put(JSONObject().apply {
                    put("id", t.id)
                    put("title", t.title)
                    put("artistName", t.artistName)
                    put("albumTitle", t.albumTitle)
                    put("sourceUri", t.sourceUri)
                    put("artworkPath", t.artworkPath ?: "")
                    put("durationMs", t.durationMs)
                    put("codec", t.codec ?: "")
                    put("bitrateKbps", t.bitrateKbps ?: 0)
                    put("sampleRateHz", t.sampleRateHz ?: 0)
                    put("matchedRemoteId", t.matchedRemoteId ?: "")
                    put("providerId", t.providerId)
                })
            }
            getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString("queue", arr.toString())
                .putInt("index", activePlayer.currentMediaItemIndex.coerceAtLeast(0))
                .putLong("positionMs", activePlayer.currentPosition.coerceAtLeast(0L))
                .putFloat("volume", userVolume)
                .putBoolean("shuffle", activePlayer.shuffleModeEnabled)
                .putInt("repeatMode", activePlayer.repeatMode)
                .apply()
        } catch (_: Throwable) {
        }
    }

    private fun restorePersistedSessionIfEmpty() {
        if (activePlayer.mediaItemCount > 0) return
        try {
            val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val rawQueue = prefs.getString("queue", null) ?: return
            val arr = JSONArray(rawQueue)
            if (arr.length() == 0) return

            val restored = mutableListOf<AndroidQueueTrack>()
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                restored.add(
                    AndroidQueueTrack(
                        id = obj.optString("id"),
                        title = obj.optString("title", "Untitled"),
                        artistName = obj.optString("artistName", "Unknown Artist"),
                        albumTitle = obj.optString("albumTitle", "Unknown Album"),
                        sourceUri = obj.optString("sourceUri"),
                        artworkPath = obj.optString("artworkPath").takeIf { it.isNotEmpty() },
                        durationMs = obj.optLong("durationMs", 0L),
                        codec = obj.optString("codec").takeIf { it.isNotEmpty() },
                        bitrateKbps = obj.optInt("bitrateKbps", 0).takeIf { it > 0 },
                        sampleRateHz = obj.optInt("sampleRateHz", 0).takeIf { it > 0 },
                        matchedRemoteId = obj.optString("matchedRemoteId").takeIf { it.isNotEmpty() },
                        providerId = obj.optString("providerId", "remote_api")
                    )
                )
            }
            if (restored.isEmpty()) return

            queueTracks = restored
            val savedIndex = prefs.getInt("index", 0).coerceIn(0, restored.size - 1)
            val savedPos = prefs.getLong("positionMs", 0L).coerceAtLeast(0L)
            userVolume = prefs.getFloat("volume", 0.85f).coerceIn(0f, 1f)
            activePlayer.volume = userVolume
            activePlayer.shuffleModeEnabled = prefs.getBoolean("shuffle", false)
            activePlayer.repeatMode = prefs.getInt("repeatMode", Player.REPEAT_MODE_OFF)
            activePlayer.setMediaItems(restored.map { buildMediaItem(it) }, savedIndex, savedPos)
            activePlayer.prepare()
            activePlayer.playWhenReady = false
            extractPaletteAsync(restored.getOrNull(savedIndex)?.artworkPath)
            refreshActiveTrackLikeState()
        } catch (_: Throwable) {
        }
    }
}
