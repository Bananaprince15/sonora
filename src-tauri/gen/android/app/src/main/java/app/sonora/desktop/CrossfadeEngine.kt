package app.sonora.desktop

import android.os.Handler
import android.os.SystemClock
import androidx.media3.common.C
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

/**
 * Crash-proof single-player equal-power crossfade engine (0s–12s).
 *
 * Eliminates dual-`ExoPlayer` deck swapping, shared `AudioProcessor` corruption,
 * `SimpleCache` deadlocks, `AudioEffect` session churn, and `MediaSession` player
 * swaps by ramping the single immutable primary `ExoPlayer` smoothly:
 *   equal-power fade-out -> instant transition to `nextIndex` -> equal-power fade-in.
 */
class CrossfadeEngine(
    private val handler: Handler,
    private val onTick: () -> Unit,
    private val onLog: (String) -> Unit = {},
    private val onComplete: () -> Unit = {}
) {
    companion object {
        const val RAMP_STEP_MS = 30L
        private const val FADE_IN_BUFFER_WAIT_MAX_MS = 3_000L

        /** Equal-power curve preventing mid-transition loudness dips. */
        fun equalPowerGains(t: Float): Pair<Float, Float> {
            val clamped = t.coerceIn(0f, 1f)
            val angle = clamped * (PI / 2.0)
            return cos(angle).toFloat() to sin(angle).toFloat()
        }

        /**
         * Bypass crossfade completely when disabled or when transitioning between consecutive
         * tracks belonging to the same non-single studio album with Gapless Playback ON.
         */
        fun shouldBypassForAlbumGapless(
            gaplessEnabled: Boolean,
            crossfadeMs: Int,
            current: AndroidQueueTrack?,
            next: AndroidQueueTrack?
        ): Boolean {
            if (crossfadeMs <= 0) return true
            if (!gaplessEnabled || current == null || next == null) return false
            val curAlb = current.albumTitle.trim()
            val nextAlb = next.albumTitle.trim()
            if (curAlb.isEmpty() || nextAlb.isEmpty()) return false
            if (curAlb.equals("Single", true) || curAlb.equals("Unknown Album", true)) return false
            if (!curAlb.equals(nextAlb, true)) return false

            return if (current.trackNumber > 0 && next.trackNumber > 0) {
                next.trackNumber == current.trackNumber + 1
            } else {
                true
            }
        }
    }

    private enum class Phase {
        IDLE,
        FADE_OUT,
        FADE_IN
    }

    var isCrossfading: Boolean = false
        private set

    private var phase: Phase = Phase.IDLE
    private var targetNextIndex: Int = -1
    private var phaseStartElapsedMs: Long = 0L
    private var fadeOutMs: Long = 0L
    private var fadeInMs: Long = 0L
    private var fadeInWaitingForReadySinceMs: Long = 0L
    private var boundPlayer: ExoPlayer? = null
    private var volumeProvider: (() -> Pair<Float, Boolean>)? = null

    private val rampRunnable = object : Runnable {
        override fun run() {
            if (!isCrossfading || phase == Phase.IDLE) return
            val player = boundPlayer ?: run {
                cancel(null)
                return
            }
            val (rawUserVol, muted) = volumeProvider?.invoke() ?: (1f to false)
            val userVol = rawUserVol.coerceIn(0f, 1f)

            try {
                val now = SystemClock.elapsedRealtime()
                when (phase) {
                    Phase.IDLE -> return

                    Phase.FADE_OUT -> {
                        if (!player.isPlaying || player.playerError != null || !player.playWhenReady) {
                            cancel(player, userVol, muted)
                            return
                        }
                        val elapsed = (now - phaseStartElapsedMs).coerceAtLeast(0L).toFloat()
                        val window = fadeOutMs.coerceAtLeast(400L).toFloat()
                        val t = (elapsed / window).coerceIn(0f, 1f)
                        val (outGain, _) = equalPowerGains(t)
                        player.volume = if (muted) 0f else (userVol * outGain).coerceIn(0f, 1f)
                        onTick()

                        val dur = player.duration
                        val nearEnd = dur > 0L && dur != C.TIME_UNSET && (dur - player.currentPosition) <= 150L
                        if (t >= 1f || nearEnd) {
                            player.volume = 0f
                            val nextIdx = targetNextIndex
                            phase = Phase.FADE_IN
                            phaseStartElapsedMs = now
                            fadeInWaitingForReadySinceMs = now
                            if (nextIdx in 0 until player.mediaItemCount && player.currentMediaItemIndex != nextIdx) {
                                player.seekTo(nextIdx, 0L)
                            }
                            player.playWhenReady = true
                            onLog("Crossfade fade-out complete; transitioning to idx=$nextIdx")
                        }
                        handler.postDelayed(this, RAMP_STEP_MS)
                    }

                    Phase.FADE_IN -> {
                        if (
                            player.playerError != null ||
                            !player.playWhenReady ||
                            player.playbackState == Player.STATE_IDLE ||
                            player.playbackState == Player.STATE_ENDED
                        ) {
                            cancel(player, userVol, muted)
                            return
                        }
                        if (player.playbackState == Player.STATE_BUFFERING) {
                            if (now - fadeInWaitingForReadySinceMs < FADE_IN_BUFFER_WAIT_MAX_MS) {
                                phaseStartElapsedMs = now
                                handler.postDelayed(this, RAMP_STEP_MS)
                                return
                            }
                            // Buffering waited long enough — finish immediately at full volume
                            finishCleanly(player, userVol, muted)
                            return
                        }
                        val elapsed = (now - phaseStartElapsedMs).coerceAtLeast(0L).toFloat()
                        val window = fadeInMs.coerceAtLeast(400L).toFloat()
                        val t = (elapsed / window).coerceIn(0f, 1f)
                        val (_, inGain) = equalPowerGains(t)
                        player.volume = if (muted) 0f else (userVol * inGain).coerceIn(0f, 1f)
                        onTick()

                        if (t >= 1f) {
                            finishCleanly(player, userVol, muted)
                        } else {
                            handler.postDelayed(this, RAMP_STEP_MS)
                        }
                    }
                }
            } catch (err: Throwable) {
                onLog("Crossfade error: ${err.javaClass.simpleName}: ${err.message.orEmpty()}")
                cancel(player, userVol, muted)
            }
        }
    }

    private fun finishCleanly(player: ExoPlayer, userVol: Float, muted: Boolean) {
        val completedIdx = targetNextIndex
        handler.removeCallbacks(rampRunnable)
        try {
            player.volume = if (muted) 0f else userVol.coerceIn(0f, 1f)
        } finally {
            isCrossfading = false
            phase = Phase.IDLE
            targetNextIndex = -1
            phaseStartElapsedMs = 0L
            fadeInWaitingForReadySinceMs = 0L
            boundPlayer = null
            volumeProvider = null
        }
        onLog("Crossfade complete -> idx=$completedIdx")
        onComplete()
    }

    fun resetPreload() {
        // Single-player crossfade uses ExoPlayer's native queue + ResolvingDataSource prefetch.
    }

    fun maybePrepareOrStart(
        primary: ExoPlayer,
        queueTracks: List<AndroidQueueTrack>,
        nextIdx: Int,
        crossfadeMs: Int,
        gaplessEnabled: Boolean,
        sleepTimerEndOfTrack: Boolean,
        isPendingTrack: (AndroidQueueTrack) -> Boolean,
        userVolume: Float,
        isMuted: Boolean,
        prefetchNext: () -> Unit,
        onPreloadNextArtwork: (String?) -> Unit,
        volumeProvider: () -> Pair<Float, Boolean>
    ) {
        if (isCrossfading || !primary.isPlaying || queueTracks.size < 2 || sleepTimerEndOfTrack) return
        if (nextIdx !in queueTracks.indices || nextIdx !in 0 until primary.mediaItemCount) return
        val curIdx = primary.currentMediaItemIndex
        val currentTrack = queueTracks.getOrNull(curIdx)
        val nextTrack = queueTracks.getOrNull(nextIdx) ?: return
        if (nextIdx == curIdx && primary.repeatMode != Player.REPEAT_MODE_ONE) return

        val dur = primary.duration
        if (dur <= 0L || dur == C.TIME_UNSET) return
        val remaining = dur - primary.currentPosition

        val halfWindowMs = (crossfadeMs / 2L).coerceIn(400L, 4_500L)
        if (isPendingTrack(nextTrack) && remaining <= halfWindowMs + 6_000L) {
            prefetchNext()
        }

        if (shouldBypassForAlbumGapless(gaplessEnabled, crossfadeMs, currentTrack, nextTrack)) return
        if (dur <= (crossfadeMs * 1.5f).toLong()) return

        if (remaining <= halfWindowMs + 1_500L) {
            prefetchNext()
            onPreloadNextArtwork(nextTrack.artworkPath)
        }

        if (remaining <= halfWindowMs) {
            fadeOutMs = halfWindowMs
            fadeInMs = halfWindowMs
            targetNextIndex = nextIdx
            phase = Phase.FADE_OUT
            isCrossfading = true
            phaseStartElapsedMs = SystemClock.elapsedRealtime()
            fadeInWaitingForReadySinceMs = 0L
            boundPlayer = primary
            this.volumeProvider = volumeProvider
            if (!isMuted && primary.volume > userVolume) {
                primary.volume = userVolume.coerceIn(0f, 1f)
            }
            onLog("Crossfade start (single-player) $curIdx->$nextIdx (${crossfadeMs}ms)")
            handler.removeCallbacks(rampRunnable)
            handler.post(rampRunnable)
        }
    }

    /**
     * Called from `onMediaItemTransition(REASON_AUTO)`. If the primary player naturally
     * advanced to `targetNextIndex` during fade-out, smoothly enter fade-in without cancelling.
     */
    fun onNaturalAutoTransition(
        player: ExoPlayer,
        newIndex: Int,
        userVolume: Float,
        isMuted: Boolean
    ): Boolean {
        if (!isCrossfading || phase != Phase.FADE_OUT || newIndex != targetNextIndex) {
            return false
        }
        val now = SystemClock.elapsedRealtime()
        phase = Phase.FADE_IN
        phaseStartElapsedMs = now
        fadeInWaitingForReadySinceMs = now
        boundPlayer = player
        player.volume = if (isMuted) 0f else 0f
        handler.removeCallbacks(rampRunnable)
        handler.post(rampRunnable)
        onLog("Crossfade auto-transition -> fade-in idx=$newIndex (targetVol=${userVolume.coerceIn(0f, 1f)})")
        return true
    }

    fun cancel(primary: ExoPlayer?, userVolume: Float = 1f, isMuted: Boolean = false) {
        val wasActive = isCrossfading || phase != Phase.IDLE
        try {
            handler.removeCallbacks(rampRunnable)
        } finally {
            isCrossfading = false
            phase = Phase.IDLE
            targetNextIndex = -1
            phaseStartElapsedMs = 0L
            fadeInWaitingForReadySinceMs = 0L
            boundPlayer = null
            volumeProvider = null
            // Unconditionally restore player volume so no cancelled fade can ever mute future tracks.
            val targetVol = if (isMuted) 0f else userVolume.coerceIn(0f, 1f)
            runCatching { primary?.volume = targetVol }
            if (wasActive) {
                onLog("Crossfade cancelled; volume restored=$targetVol")
            }
        }
    }

    fun release() {
        cancel(primary = boundPlayer)
    }
}
