package app.sonora.desktop

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Base64
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.Tracks
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import app.sonora.desktop.db.ListeningEventEntity
import app.sonora.desktop.db.SonoraDatabase
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.cos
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
    val fallbackMimeTypes: List<String?> = emptyList()
)

/**
 * Thread-safe coordinator linking SonoraPlaybackService (Media3 Foreground Service)
 * with SonoraAndroidBridge (WebView UI) while surviving UI minimize, screen lock, and rotation.
 */
object SonoraPlaybackCoordinator {
    private val mainHandler = Handler(Looper.getMainLooper())
    var service: SonoraPlaybackService? = null
    var snapshotListener: ((String) -> Unit)? = null
    var downloadProgressListener: ((String) -> Unit)? = null

    @Volatile
    var latestSnapshotJson: String = JSONObject().apply {
        put("status", "stopped")
        put("positionMs", 0)
        put("durationMs", 0)
    }.toString()

    fun ensureServiceStarted(context: Context, onReady: (SonoraPlaybackService) -> Unit) {
        mainHandler.post {
            val existing = service
            if (existing != null) {
                onReady(existing)
                return@post
            }
            pendingActions.add(onReady)
            val intent = Intent(context.applicationContext, SonoraPlaybackService::class.java)
            try {
                context.applicationContext.startService(intent)
            } catch (_: Throwable) {
                try {
                    androidx.core.content.ContextCompat.startForegroundService(context.applicationContext, intent)
                } catch (_: Throwable) {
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

    fun emitDownloadProgress(json: String) {
        downloadProgressListener?.invoke(json)
    }
}

/**
 * Native Android Foreground Media Playback Service powered by AndroidX Media3 ExoPlayer.
 * Features:
 * - Dual-player equal-power Crossfade / AutoMix (0s–12s) + true gapless playback at 0s
 * - Hardware Equalizer (5/10-band), BassBoost, and LoudnessEnhancer (Volume Normalization)
 * - Automatic stream re-resolution & multi-server backup failover on HTTP 403/404 or timeout
 * - Sleep timer End-of-Track mode
 * - Dynamic Palette extraction on Dispatchers.IO emitted with snapshots
 * - Room DB listening stats recording (Mini-Wrapped / Listening Insights)
 * - Full background playback, lockscreen controls, notification controls, and Bluetooth media buttons
 */
class SonoraPlaybackService : MediaSessionService() {

    companion object {
        private const val PREFS_NAME = "sonora_playback_recovery"
    }

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private lateinit var activePlayer: ExoPlayer
    private lateinit var standbyPlayer: ExoPlayer
    private var mediaSession: MediaSession? = null
    private val balanceProcessor = StereoBalanceAudioProcessor()
    private val audioEffects = SonoraAudioEffectsController()
    private val handler = Handler(Looper.getMainLooper())

    private var queueTracks: MutableList<AndroidQueueTrack> = mutableListOf()
    private var crossfadeMs: Int = 0
    private var userVolume: Float = 0.85f
    private var isMuted: Boolean = false
    private var sleepTimerEndOfTrack: Boolean = false
    private var lastError: String? = null
    private var activeAudioQuality: AudioQualityInfo? = null
    private var activePalette: ArtworkDynamicPalette? = null
    private var lastPaletteArtwork: String? = null

    // Dual-player crossfade state
    private var preloadedNextIndex: Int = -1
    private var isCrossfading: Boolean = false
    private var crossfadeStartMs: Long = 0L
    private var crossfadeTargetIndex: Int = -1

    // Auto-failover / retry state per track
    private val retryAttemptsByTrack = mutableMapOf<String, Int>()
    private val triedCandidateIdsByTrack = mutableMapOf<String, MutableSet<String>>()
    private val triedStreamUrlsByTrack = mutableMapOf<String, MutableSet<String>>()

    // Listening stats tracker
    private var activeTrackStartedAtMs: Long = 0L
    private var activeTrackRef: AndroidQueueTrack? = null

    private val progressTicker = object : Runnable {
        override fun run() {
            if (!isCrossfading) {
                maybePrepareOrStartCrossfade()
            }
            broadcastSnapshot(persist = false)
            if (this@SonoraPlaybackService::activePlayer.isInitialized && activePlayer.isPlaying && !isCrossfading) {
                handler.postDelayed(this, 250L)
            }
        }
    }

    private val crossfadeRampRunnable = object : Runnable {
        override fun run() {
            if (!isCrossfading) return
            val elapsed = (System.currentTimeMillis() - crossfadeStartMs).toFloat()
            val window = crossfadeMs.coerceAtLeast(500).toFloat()
            val t = (elapsed / window).coerceIn(0f, 1f)

            if (!isMuted) {
                // Equal-power crossfade curve (cos fade-out, sin fade-in)
                val outGain = cos(t * Math.PI / 2.0).toFloat()
                val inGain = sin(t * Math.PI / 2.0).toFloat()
                activePlayer.volume = (userVolume * outGain).coerceIn(0f, 1f)
                standbyPlayer.volume = (userVolume * inGain).coerceIn(0f, 1f)
            } else {
                activePlayer.volume = 0f
                standbyPlayer.volume = 0f
            }

            broadcastSnapshot(persist = false)
            if (t >= 1f) {
                completeCrossfadeSwap()
            } else {
                handler.postDelayed(this, 60L)
            }
        }
    }

    @OptIn(UnstableApi::class)
    private fun createExoPlayerInstance(
        renderersFactory: DefaultRenderersFactory,
        mediaSourceFactory: DefaultMediaSourceFactory,
        audioAttrs: AudioAttributes
    ): ExoPlayer {
        val instance = ExoPlayer.Builder(this, renderersFactory)
            .setMediaSourceFactory(mediaSourceFactory)
            .setAudioAttributes(audioAttrs, /* handleAudioFocus = */ true)
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .build()

        instance.addListener(object : Player.Listener {
            override fun onAudioSessionIdChanged(audioSessionId: Int) {
                if (instance === activePlayer) {
                    audioEffects.attachToSession(audioSessionId)
                }
            }

            override fun onTracksChanged(tracks: Tracks) {
                if (instance !== activePlayer) return
                activeAudioQuality = MusicPlayerController.extractActiveAudioQuality(tracks)
                broadcastSnapshot(persist = false)
            }

            override fun onIsPlayingChanged(isPlaying: Boolean) {
                if (instance !== activePlayer) return
                handler.removeCallbacks(progressTicker)
                if (isPlaying) {
                    audioEffects.attachToSession(activePlayer.audioSessionId)
                    if (activeTrackStartedAtMs == 0L) {
                        activeTrackStartedAtMs = System.currentTimeMillis()
                        activeTrackRef = queueTracks.getOrNull(activePlayer.currentMediaItemIndex)
                    }
                    handler.post(progressTicker)
                }
                broadcastSnapshot(persist = true)
            }

            override fun onPlaybackStateChanged(playbackState: Int) {
                if (instance !== activePlayer) return
                if (playbackState == Player.STATE_ENDED) {
                    flushActiveListeningEvent()
                    if (sleepTimerEndOfTrack) {
                        sleepTimerEndOfTrack = false
                        activePlayer.playWhenReady = false
                    }
                }
                broadcastSnapshot(persist = true)
            }

            override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
                if (instance !== activePlayer) return
                flushActiveListeningEvent()
                if (sleepTimerEndOfTrack && reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO) {
                    sleepTimerEndOfTrack = false
                    activePlayer.playWhenReady = false
                }
                activeAudioQuality = null
                val nextTrack = queueTracks.getOrNull(activePlayer.currentMediaItemIndex)
                activeTrackRef = nextTrack
                activeTrackStartedAtMs = if (activePlayer.isPlaying) System.currentTimeMillis() else 0L
                extractPaletteAsync(nextTrack?.artworkPath)
                broadcastSnapshot(persist = true)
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
                handlePlaybackErrorWithFailover(error)
            }
        })
        return instance
    }

    @OptIn(UnstableApi::class)
    override fun onCreate() {
        super.onCreate()

        val renderersFactory = object : DefaultRenderersFactory(this) {
            override fun buildAudioSink(
                context: Context,
                enableFloatOutput: Boolean,
                enableAudioTrackPlaybackParams: Boolean
            ): AudioSink {
                return DefaultAudioSink.Builder(context)
                    .setEnableFloatOutput(enableFloatOutput)
                    .setEnableAudioTrackPlaybackParams(enableAudioTrackPlaybackParams)
                    .setAudioProcessors(arrayOf(balanceProcessor))
                    .build()
            }
        }

        val httpFactory = DefaultHttpDataSource.Factory()
            .setAllowCrossProtocolRedirects(true)
            .setConnectTimeoutMs(12_000)
            .setReadTimeoutMs(15_000)
            .setUserAgent("Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36")

        val dataSourceFactory = DefaultDataSource.Factory(this, httpFactory)
        val mediaSourceFactory = DefaultMediaSourceFactory(this)
            .setDataSourceFactory(dataSourceFactory)

        val audioAttrs = AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
            .build()

        activePlayer = createExoPlayerInstance(renderersFactory, mediaSourceFactory, audioAttrs)
        standbyPlayer = createExoPlayerInstance(renderersFactory, mediaSourceFactory, audioAttrs)

        val launchIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val sessionActivityPi = PendingIntent.getActivity(
            this,
            0,
            launchIntent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        mediaSession = MediaSession.Builder(this, activePlayer)
            .setSessionActivity(sessionActivityPi)
            .build()

        restorePersistedSessionIfEmpty()
        SonoraPlaybackCoordinator.onServiceReady(this)
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? {
        return mediaSession
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        flushActiveListeningEvent()
        saveSessionState()
        if (!activePlayer.playWhenReady || activePlayer.mediaItemCount == 0) {
            stopSelf()
        }
    }

    override fun onDestroy() {
        flushActiveListeningEvent()
        saveSessionState()
        handler.removeCallbacks(progressTicker)
        handler.removeCallbacks(crossfadeRampRunnable)
        SonoraPlaybackCoordinator.onServiceDestroyed(this)
        audioEffects.release()
        serviceScope.cancel()
        mediaSession?.release()
        mediaSession = null
        runCatching { activePlayer.release() }
        runCatching { standbyPlayer.release() }
        super.onDestroy()
    }

    // =========================================================================
    // Auto-Retry & Multi-Server Failover on HTTP 403/404 or Timeout
    // =========================================================================

    private fun handlePlaybackErrorWithFailover(error: PlaybackException) {
        val idx = activePlayer.currentMediaItemIndex
        val track = queueTracks.getOrNull(idx)
        val resumePos = activePlayer.currentPosition.coerceAtLeast(0L)
        val errMsg = error.localizedMessage ?: "Audio playback error"
        val candidateId = track?.matchedRemoteId ?: track?.id ?: "unknown"
        android.util.Log.e(
            "SonoraPlayback",
            "PlaybackException candidate=$candidateId code=${error.errorCode} (${error.errorCodeName}) msg=$errMsg",
            error
        )

        val isRecoverable = error.errorCode == PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS ||
            error.errorCode == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED ||
            error.errorCode == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT ||
            error.errorCode == PlaybackException.ERROR_CODE_DECODING_FAILED ||
            error.errorCode == PlaybackException.ERROR_CODE_DECODER_INIT_FAILED ||
            error.errorCode == PlaybackException.ERROR_CODE_PARSING_CONTAINER_MALFORMED ||
            error.errorCode == PlaybackException.ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED ||
            errMsg.contains("403") || errMsg.contains("404") || errMsg.contains("416") ||
            errMsg.contains("timeout", ignoreCase = true)

        if (track == null || !isRecoverable || track.sourceUri.startsWith("file://") || track.sourceUri.startsWith("content://")) {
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

        serviceScope.launch {
            val repo = RemoteAudioSourceRepository(applicationContext)
            val resolved = if (track.id.startsWith("itunes:")) {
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
                    android.util.Log.e("SonoraPlayback", "Failover exhausted for track=${track.id}: ${retryErr.localizedMessage}")
                    lastError = retryErr.localizedMessage ?: formatCompactPlaybackError(error, errMsg)
                    broadcastSnapshot(persist = false)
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
        if (isCrossfading) {
            handler.removeCallbacks(crossfadeRampRunnable)
            isCrossfading = false
            crossfadeTargetIndex = -1
            standbyPlayer.stop()
            standbyPlayer.clearMediaItems()
            activePlayer.volume = if (isMuted) 0f else userVolume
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
        if (crossfadeMs <= 0 || !activePlayer.isPlaying || queueTracks.size < 2) return
        if (sleepTimerEndOfTrack) return
        val dur = activePlayer.duration
        if (dur <= 0L || dur == C.TIME_UNSET || dur < crossfadeMs * 2L) return

        val remaining = dur - activePlayer.currentPosition
        val nextIdx = computeNextQueueIndex() ?: return
        if (nextIdx == activePlayer.currentMediaItemIndex && activePlayer.repeatMode != Player.REPEAT_MODE_ONE) return

        // Preload upcoming track into standbyPlayer ~14s before track end
        if (remaining <= crossfadeMs + 4000L && preloadedNextIndex != nextIdx) {
            val nextTrack = queueTracks.getOrNull(nextIdx) ?: return
            preloadedNextIndex = nextIdx
            standbyPlayer.stop()
            standbyPlayer.setMediaItems(queueTracks.map { buildMediaItem(it) }, nextIdx, 0L)
            standbyPlayer.repeatMode = activePlayer.repeatMode
            standbyPlayer.shuffleModeEnabled = activePlayer.shuffleModeEnabled
            standbyPlayer.playbackParameters = activePlayer.playbackParameters
            standbyPlayer.volume = 0f
            standbyPlayer.prepare()
            standbyPlayer.playWhenReady = false
            extractPaletteAsync(nextTrack.artworkPath)
        }

        // Trigger equal-power crossfade ramp when entering the fade window
        if (remaining <= crossfadeMs && preloadedNextIndex == nextIdx) {
            isCrossfading = true
            crossfadeStartMs = System.currentTimeMillis()
            crossfadeTargetIndex = nextIdx
            standbyPlayer.volume = 0f
            standbyPlayer.playWhenReady = true
            handler.post(crossfadeRampRunnable)
        }
    }

    private fun completeCrossfadeSwap() {
        handler.removeCallbacks(crossfadeRampRunnable)
        isCrossfading = false
        preloadedNextIndex = -1
        crossfadeTargetIndex = -1

        val oldActive = activePlayer
        val newActive = standbyPlayer
        flushActiveListeningEvent()

        oldActive.playWhenReady = false
        oldActive.stop()
        oldActive.clearMediaItems()
        oldActive.volume = if (isMuted) 0f else userVolume

        activePlayer = newActive
        standbyPlayer = oldActive
        activePlayer.volume = if (isMuted) 0f else userVolume

        runCatching {
            mediaSession?.player = activePlayer
        }
        audioEffects.attachToSession(activePlayer.audioSessionId)
        activeAudioQuality = MusicPlayerController.extractActiveAudioQuality(activePlayer.currentTracks)
        activeTrackRef = queueTracks.getOrNull(activePlayer.currentMediaItemIndex)
        activeTrackStartedAtMs = System.currentTimeMillis()
        extractPaletteAsync(activeTrackRef?.artworkPath)

        handler.removeCallbacks(progressTicker)
        handler.post(progressTicker)
        broadcastSnapshot(persist = true)
    }

    // =========================================================================
    // Playback & Queue Control API (called on main thread)
    // =========================================================================

    fun loadQueueAndPlay(tracks: List<AndroidQueueTrack>, startIndex: Int, autoPlay: Boolean) {
        cancelCrossfade()
        flushActiveListeningEvent()
        lastError = null
        preloadedNextIndex = -1
        retryAttemptsByTrack.clear()
        triedCandidateIdsByTrack.clear()
        triedStreamUrlsByTrack.clear()
        queueTracks = tracks.toMutableList()
        val mediaItems = tracks.map { buildMediaItem(it) }
        val safeIdx = if (mediaItems.isEmpty()) 0 else startIndex.coerceIn(0, mediaItems.size - 1)

        if (mediaItems.isEmpty()) {
            activePlayer.stop()
            activePlayer.clearMediaItems()
            broadcastSnapshot(persist = true)
            return
        }

        activePlayer.setMediaItems(mediaItems, safeIdx, 0L)
        activePlayer.prepare()
        activePlayer.playWhenReady = autoPlay
        activePlayer.volume = if (isMuted) 0f else userVolume
        audioEffects.attachToSession(activePlayer.audioSessionId)
        val active = queueTracks.getOrNull(safeIdx)
        activeTrackRef = active
        activeTrackStartedAtMs = if (autoPlay) System.currentTimeMillis() else 0L
        extractPaletteAsync(active?.artworkPath)
        broadcastSnapshot(persist = true)
    }

    fun playPause(shouldPlay: Boolean?) {
        val target = shouldPlay ?: !activePlayer.isPlaying
        if (target && activePlayer.playbackState == Player.STATE_IDLE && activePlayer.mediaItemCount > 0) {
            activePlayer.prepare()
        }
        if (target && activePlayer.playbackState == Player.STATE_ENDED) {
            activePlayer.seekTo(activePlayer.currentMediaItemIndex, 0L)
        }
        activePlayer.playWhenReady = target
        broadcastSnapshot(persist = true)
    }

    fun stopPlayback() {
        cancelCrossfade()
        flushActiveListeningEvent()
        activePlayer.playWhenReady = false
        activePlayer.seekTo(0L)
        broadcastSnapshot(persist = true)
    }

    fun seekToMs(positionMs: Long) {
        if (activePlayer.mediaItemCount > 0) {
            cancelCrossfade()
            activePlayer.seekTo(positionMs.coerceAtLeast(0L))
            broadcastSnapshot(persist = true)
        }
    }

    fun skipNext() {
        cancelCrossfade()
        flushActiveListeningEvent()
        if (activePlayer.hasNextMediaItem()) {
            activePlayer.seekToNextMediaItem()
        } else if (activePlayer.mediaItemCount > 0) {
            activePlayer.seekTo(0, 0L)
        }
        broadcastSnapshot(persist = true)
    }

    fun skipPrevious() {
        cancelCrossfade()
        if (activePlayer.currentPosition > 3500L) {
            activePlayer.seekTo(0L)
        } else if (activePlayer.hasPreviousMediaItem()) {
            flushActiveListeningEvent()
            activePlayer.seekToPreviousMediaItem()
        } else if (activePlayer.mediaItemCount > 0) {
            activePlayer.seekTo(0, 0L)
        }
        broadcastSnapshot(persist = true)
    }

    fun setVolumeAndMute(volume: Float, muted: Boolean) {
        userVolume = volume.coerceIn(0f, 1f)
        isMuted = muted
        if (!isCrossfading) {
            activePlayer.volume = if (isMuted) 0f else userVolume
        }
        broadcastSnapshot(persist = true)
    }

    fun setPlaybackSpeed(speed: Float) {
        val clamped = speed.coerceIn(0.5f, 2.0f)
        activePlayer.playbackParameters = PlaybackParameters(clamped)
        standbyPlayer.playbackParameters = PlaybackParameters(clamped)
        broadcastSnapshot(persist = true)
    }

    fun setShuffleAndRepeat(shuffle: Boolean, repeatModeStr: String) {
        val rep = when (repeatModeStr) {
            "one" -> Player.REPEAT_MODE_ONE
            "all" -> Player.REPEAT_MODE_ALL
            else -> Player.REPEAT_MODE_OFF
        }
        activePlayer.shuffleModeEnabled = shuffle
        activePlayer.repeatMode = rep
        standbyPlayer.shuffleModeEnabled = shuffle
        standbyPlayer.repeatMode = rep
        broadcastSnapshot(persist = true)
    }

    fun setSleepTimerEndOfTrack(enabled: Boolean) {
        sleepTimerEndOfTrack = enabled
        broadcastSnapshot(persist = false)
    }

    fun applyDspSettings(dspJson: JSONObject) {
        val eqEnabled = dspJson.optBoolean("eqEnabled", false)
        val bandsArr = dspJson.optJSONArray("bandsDb") ?: JSONArray()
        val bands = FloatArray(bandsArr.length().coerceAtLeast(5)) { idx ->
            if (idx < bandsArr.length()) bandsArr.optDouble(idx, 0.0).toFloat() else 0f
        }
        val preampDb = dspJson.optDouble("preampDb", 0.0).toFloat()
        val bassDb = dspJson.optDouble("bassBoostDb", 0.0).toFloat()
        val trebleDb = dspJson.optDouble("trebleBoostDb", 0.0).toFloat()
        val balance = dspJson.optDouble("balance", 0.0).toFloat()
        val mono = dspJson.optBoolean("monoDownmix", false)
        val norm = dspJson.optBoolean("normalizationEnabled", true)
        val replayGain = dspJson.optDouble("replaygainDb", 0.0).toFloat()
        crossfadeMs = dspJson.optInt("crossfadeMs", 0).coerceIn(0, 12000)

        balanceProcessor.updateParameters(balance, mono, preampDb, norm, replayGain)
        audioEffects.attachToSession(activePlayer.audioSessionId)
        audioEffects.updateDsp(eqEnabled, bands, bassDb, trebleDb, norm, preampDb)
    }

    private fun extractPaletteAsync(artworkUri: String?) {
        if (artworkUri.isNullOrBlank()) {
            activePalette = null
            lastPaletteArtwork = null
            return
        }
        if (artworkUri == lastPaletteArtwork && activePalette != null) return
        lastPaletteArtwork = artworkUri
        serviceScope.launch {
            val extracted = ArtworkPaletteExtractor.extractFromUri(applicationContext, artworkUri)
            handler.post {
                if (lastPaletteArtwork == artworkUri) {
                    activePalette = extracted
                    broadcastSnapshot(persist = false)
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

        serviceScope.launch {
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

        val art = track.artworkPath?.trim()
        if (!art.isNullOrEmpty()) {
            try {
                if (art.startsWith("data:image/") && art.contains(";base64,")) {
                    val b64 = art.substringAfter(";base64,")
                    val bytes = Base64.decode(b64, Base64.DEFAULT)
                    metaBuilder.setArtworkData(bytes, MediaMetadata.PICTURE_TYPE_FRONT_COVER)
                } else if (art.startsWith("http://") || art.startsWith("https://") || art.startsWith("content://") || art.startsWith("file://")) {
                    metaBuilder.setArtworkUri(Uri.parse(art))
                } else {
                    metaBuilder.setArtworkUri(Uri.fromFile(java.io.File(art)))
                }
            } catch (_: Throwable) {
            }
        }

        val uri = when {
            track.sourceUri.startsWith("content://") ||
                track.sourceUri.startsWith("http://") ||
                track.sourceUri.startsWith("https://") ||
                track.sourceUri.startsWith("file://") -> Uri.parse(track.sourceUri)
            else -> Uri.fromFile(java.io.File(track.sourceUri))
        }

        val explicitMime = track.codec?.lowercase()?.let { c ->
            when {
                c.contains("audio/mp4") || c == "mp4" || c == "m4a" || c == "aac" -> androidx.media3.common.MimeTypes.AUDIO_MP4
                c.contains("audio/webm") || c == "webm" || c == "opus" -> androidx.media3.common.MimeTypes.AUDIO_WEBM
                c.startsWith("audio/") -> c.substringBefore(';').trim()
                else -> null
            }
        }

        return MediaItem.Builder()
            .setMediaId(track.id)
            .setUri(uri)
            .apply {
                if (explicitMime != null) {
                    setMimeType(explicitMime)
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

        // Combine live ExoPlayer Format with resolved stream metadata fallback
        val effectiveQualityBadge = activeAudioQuality?.let { q ->
            if (q.bitrateKbps != null && q.bitrateKbps > 0) {
                q.formatBadge()
            } else {
                q.copy(bitrateKbps = activeTrack?.bitrateKbps).formatBadge()
            }
        } ?: activeTrack?.let { t ->
            if (!t.codec.isNullOrBlank() || (t.bitrateKbps ?: 0) > 0) {
                AudioQualityInfo(
                    mimeType = t.codec,
                    codecLabel = (t.codec ?: "AAC").uppercase(),
                    bitrateKbps = t.bitrateKbps,
                    sampleRateHz = t.sampleRateHz ?: 44_100
                ).formatBadge()
            } else null
        }

        return JSONObject().apply {
            put("status", statusStr)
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
            put("audioQualityLabel", effectiveQualityBadge ?: JSONObject.NULL)
            put("bitrateKbps", activeAudioQuality?.bitrateKbps ?: activeTrack?.bitrateKbps ?: JSONObject.NULL)
            put("sampleRateHz", activeAudioQuality?.sampleRateHz ?: activeTrack?.sampleRateHz ?: JSONObject.NULL)
            put("sleepTimerEndOfTrack", sleepTimerEndOfTrack)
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

    private fun broadcastSnapshot(persist: Boolean) {
        if (!this::activePlayer.isInitialized) return
        if (persist) {
            saveSessionState()
        }
        SonoraPlaybackCoordinator.emitSnapshot(buildSnapshotJsonString())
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
                        matchedRemoteId = obj.optString("matchedRemoteId").takeIf { it.isNotEmpty() }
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
        } catch (_: Throwable) {
        }
    }
}
