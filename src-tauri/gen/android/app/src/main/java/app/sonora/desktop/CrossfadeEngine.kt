package app.sonora.desktop

import android.os.Handler
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

/**
 * True overlapping equal-power dual-deck crossfade engine (0s–12s) with smart
 * sequential studio-album gapless bypass and lazy secondary ExoPlayer creation
 * (`handleAudioFocus = false` so it never steals focus from the primary deck).
 */
class CrossfadeEngine(
    private val handler: Handler,
    private val createSecondaryPlayer: () -> ExoPlayer,
    private val buildMediaItem: (AndroidQueueTrack) -> MediaItem,
    private val onTick: () -> Unit,
    private val onSwapComplete: (incomingPlayer: ExoPlayer, outgoingPlayer: ExoPlayer?) -> Unit
) {
    companion object {
        const val RAMP_STEP_MS = 30L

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

    private var secondaryPlayer: ExoPlayer? = null
    var isCrossfading: Boolean = false
        private set
    var preloadedNextIndex: Int = -1
        private set
    private var crossfadeStartMs: Long = 0L
    private var activeCrossfadeMs: Int = 0
    private var getOutgoingPlayer: (() -> ExoPlayer?)? = null
    private var getVolumeState: (() -> Pair<Float, Boolean>)? = null

    private val rampRunnable = object : Runnable {
        override fun run() {
            if (!isCrossfading) return
            val outgoing = getOutgoingPlayer?.invoke()
            val incoming = secondaryPlayer
            if (outgoing == null || incoming == null) {
                cancel(outgoing)
                return
            }

            val elapsed = (System.currentTimeMillis() - crossfadeStartMs).toFloat()
            val window = activeCrossfadeMs.coerceAtLeast(500).toFloat()
            val t = (elapsed / window).coerceIn(0f, 1f)
            val (userVol, muted) = getVolumeState?.invoke() ?: (1f to false)

            if (muted) {
                outgoing.volume = 0f
                incoming.volume = 0f
            } else {
                val (outGain, inGain) = equalPowerGains(t)
                outgoing.volume = (userVol * outGain).coerceIn(0f, 1f)
                incoming.volume = (userVol * inGain).coerceIn(0f, 1f)
            }

            onTick()
            if (t >= 1f) {
                completeSwap()
            } else {
                handler.postDelayed(this, RAMP_STEP_MS)
            }
        }
    }

    fun getSecondaryOrNull(): ExoPlayer? = secondaryPlayer

    fun adoptOutgoingAsSecondary(outgoing: ExoPlayer) {
        secondaryPlayer = outgoing
    }

    fun resetPreload() {
        preloadedNextIndex = -1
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
        val curIdx = primary.currentMediaItemIndex
        val currentTrack = queueTracks.getOrNull(curIdx)
        val nextTrack = queueTracks.getOrNull(nextIdx) ?: return
        if (shouldBypassForAlbumGapless(gaplessEnabled, crossfadeMs, currentTrack, nextTrack)) return

        val dur = primary.duration
        if (dur <= 0L || dur == C.TIME_UNSET || dur <= (crossfadeMs * 2.5f).toLong()) return
        if (nextIdx == curIdx && primary.repeatMode != Player.REPEAT_MODE_ONE) return

        val remaining = dur - primary.currentPosition
        if (isPendingTrack(nextTrack)) {
            if (remaining <= crossfadeMs + 6_000L) prefetchNext()
            return
        }

        if (remaining <= crossfadeMs + 1_500L && preloadedNextIndex != nextIdx) {
            preloadedNextIndex = nextIdx
            val deck = secondaryPlayer ?: createSecondaryPlayer().also { secondaryPlayer = it }
            deck.stop()
            deck.setMediaItems(queueTracks.map(buildMediaItem), nextIdx, 0L)
            deck.repeatMode = primary.repeatMode
            deck.shuffleModeEnabled = primary.shuffleModeEnabled
            deck.playbackParameters = primary.playbackParameters
            deck.volume = 0f
            deck.prepare()
            deck.playWhenReady = false
            onPreloadNextArtwork(nextTrack.artworkPath)
        }

        if (remaining <= crossfadeMs && preloadedNextIndex == nextIdx) {
            val deck = secondaryPlayer ?: return
            isCrossfading = true
            activeCrossfadeMs = crossfadeMs
            crossfadeStartMs = System.currentTimeMillis()
            getOutgoingPlayer = { primary }
            getVolumeState = volumeProvider
            deck.volume = if (isMuted) 0f else 0f
            deck.playWhenReady = true
            if (primary.volume > userVolume) primary.volume = userVolume
            handler.post(rampRunnable)
        }
    }

    private fun completeSwap() {
        handler.removeCallbacks(rampRunnable)
        val incoming = secondaryPlayer ?: run {
            isCrossfading = false
            preloadedNextIndex = -1
            return
        }
        val outgoing = getOutgoingPlayer?.invoke()
        isCrossfading = false
        preloadedNextIndex = -1
        getOutgoingPlayer = null
        getVolumeState = null
        onSwapComplete(incoming, outgoing)
    }

    fun cancel(primary: ExoPlayer?, userVolume: Float = 1f, isMuted: Boolean = false) {
        handler.removeCallbacks(rampRunnable)
        val wasActive = isCrossfading
        isCrossfading = false
        preloadedNextIndex = -1
        getOutgoingPlayer = null
        getVolumeState = null
        if (wasActive || secondaryPlayer != null) {
            runCatching {
                secondaryPlayer?.playWhenReady = false
                secondaryPlayer?.stop()
                secondaryPlayer?.clearMediaItems()
            }
        }
        if (primary != null && wasActive) {
            primary.volume = if (isMuted) 0f else userVolume
        }
    }

    fun release() {
        cancel(primary = null)
        runCatching { secondaryPlayer?.release() }
        secondaryPlayer = null
    }
}
