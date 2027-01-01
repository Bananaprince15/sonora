package app.sonora.desktop

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.Process
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlin.math.PI
import kotlin.math.sin
import kotlin.math.tanh
import kotlin.random.Random

data class AmbientMixerState(
    val brownLevel: Float = 0f,
    val pinkLevel: Float = 0f,
    val rainLevel: Float = 0f,
    val masterVolume: Float = 0.45f,
    val blendWithMusic: Boolean = true,
    val isRunning: Boolean = false,
    val soloModeActive: Boolean = false,
    val timerEndAtMs: Long = 0L
) {
    val hasActiveLevels: Boolean
        get() = brownLevel > 0.005f || pinkLevel > 0.005f || rainLevel > 0.005f
}

/**
 * Real-time procedural stereo DSP ambient noise synthesizer (zero bundled MP3s).
 * Runs at 48 kHz ENCODING_PCM_FLOAT on a dedicated AUDIO-priority thread without
 * stealing Android AudioFocus from ExoPlayer. Releases AudioTrack immediately when
 * all levels hit 0% or stopped so idle CPU/battery usage is strictly 0%.
 */
class AmbientNoiseEngine(
    private val onStateChanged: ((AmbientMixerState) -> Unit)? = null
) {
    companion object {
        private const val SAMPLE_RATE = 48_000
        private const val FRAMES_PER_CHUNK = 512
        private const val TWO_PI = (2.0 * PI).toFloat()
    }

    @Volatile private var brownTarget = 0f
    @Volatile private var pinkTarget = 0f
    @Volatile private var rainTarget = 0f
    @Volatile private var masterTarget = 0.45f
    @Volatile private var fadeMultiplierTarget = 1f
    @Volatile private var blendMode = true
    @Volatile private var soloPaused = false
    @Volatile private var timerEndAtMs = 0L
    @Volatile private var running = false

    private var workerThread: Thread? = null
    private val lock = Any()

    private val _state = MutableStateFlow(AmbientMixerState())
    val state: StateFlow<AmbientMixerState> = _state.asStateFlow()

    fun isRunning(): Boolean = running

    fun isSoloRunning(): Boolean = running && !blendMode && !soloPaused

    fun currentState(): AmbientMixerState = _state.value

    fun updateLevels(
        brown: Float,
        pink: Float,
        rain: Float,
        masterVolume: Float,
        blendWithMusic: Boolean
    ) {
        synchronized(lock) {
            brownTarget = brown.coerceIn(0f, 1f)
            pinkTarget = pink.coerceIn(0f, 1f)
            rainTarget = rain.coerceIn(0f, 1f)
            masterTarget = masterVolume.coerceIn(0f, 1f)
            blendMode = blendWithMusic

            val anyActive = brownTarget > 0.005f || pinkTarget > 0.005f || rainTarget > 0.005f
            if (!anyActive) {
                soloPaused = false
                timerEndAtMs = 0L
                fadeMultiplierTarget = 1f
                stopLocked()
            } else {
                fadeMultiplierTarget = 1f
                if (blendWithMusic) {
                    soloPaused = false
                    startLocked()
                } else if (!soloPaused) {
                    startLocked()
                }
            }
            emitStateLocked()
        }
    }

    fun setSoloPaused(paused: Boolean) {
        synchronized(lock) {
            soloPaused = paused
            val anyActive = brownTarget > 0.005f || pinkTarget > 0.005f || rainTarget > 0.005f
            if (paused || !anyActive) {
                stopLocked()
            } else if (!blendMode) {
                startLocked()
            }
            emitStateLocked()
        }
    }

    fun setFadeMultiplier(multiplier: Float) {
        fadeMultiplierTarget = multiplier.coerceIn(0f, 1f)
    }

    fun setTimerEndAtMs(endAtMs: Long) {
        synchronized(lock) {
            timerEndAtMs = endAtMs.coerceAtLeast(0L)
            if (timerEndAtMs == 0L) fadeMultiplierTarget = 1f
            emitStateLocked()
        }
    }

    fun stopAll() {
        synchronized(lock) {
            brownTarget = 0f
            pinkTarget = 0f
            rainTarget = 0f
            soloPaused = false
            timerEndAtMs = 0L
            fadeMultiplierTarget = 1f
            stopLocked()
            emitStateLocked()
        }
    }

    fun release() {
        stopAll()
    }

    private fun startLocked() {
        if (running && workerThread?.isAlive == true) return
        running = true
        val t = Thread({ runDspLoop() }, "SonoraAmbientDsp").apply {
            isDaemon = true
        }
        workerThread = t
        t.start()
    }

    private fun stopLocked() {
        running = false
        val t = workerThread
        workerThread = null
        if (t != null && t !== Thread.currentThread()) {
            t.interrupt()
            runCatching { t.join(250L) }
        }
    }

    private fun emitStateLocked() {
        val next = AmbientMixerState(
            brownLevel = brownTarget,
            pinkLevel = pinkTarget,
            rainLevel = rainTarget,
            masterVolume = masterTarget,
            blendWithMusic = blendMode,
            isRunning = running,
            soloModeActive = !blendMode && (brownTarget > 0.005f || pinkTarget > 0.005f || rainTarget > 0.005f) && !soloPaused,
            timerEndAtMs = timerEndAtMs
        )
        _state.value = next
        onStateChanged?.invoke(next)
    }

    private fun createAudioTrack(): AudioTrack? {
        return try {
            val minBufBytes = AudioTrack.getMinBufferSize(
                SAMPLE_RATE,
                AudioFormat.CHANNEL_OUT_STEREO,
                AudioFormat.ENCODING_PCM_FLOAT
            )
            if (minBufBytes <= 0) return null
            val targetBytes = maxOf(minBufBytes * 2, FRAMES_PER_CHUNK * 2 * 4 * 4)
            AudioTrack.Builder()
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build()
                )
                .setAudioFormat(
                    AudioFormat.Builder()
                        .setEncoding(AudioFormat.ENCODING_PCM_FLOAT)
                        .setSampleRate(SAMPLE_RATE)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_STEREO)
                        .build()
                )
                .setBufferSizeInBytes(targetBytes)
                .setTransferMode(AudioTrack.MODE_STREAM)
                .build()
        } catch (_: Throwable) {
            null
        }
    }

    private fun runDspLoop() {
        runCatching { Process.setThreadPriority(Process.THREAD_PRIORITY_AUDIO) }
        val track = createAudioTrack() ?: run {
            synchronized(lock) {
                running = false
                emitStateLocked()
            }
            return
        }

        val buffer = FloatArray(FRAMES_PER_CHUNK * 2)
        val rng = Random(System.nanoTime())

        // Deep brown noise state (~210 Hz LPF roll-off)
        var brownIntL = 0f
        var brownIntR = 0f
        var brownLpL = 0f
        var brownLpR = 0f
        val brownLpAlpha = 0.028f // ~214 Hz at 48 kHz

        // Voss-McCartney 6-octave pink filter state (stereo decorrelated)
        val pinkOctavesL = FloatArray(6)
        val pinkOctavesR = FloatArray(6)
        var pinkSumL = 0f
        var pinkSumR = 0f
        var pinkCounter = 0
        var pinkLpL = 0f
        var pinkLpR = 0f
        val pinkLpAlpha = 0.40f // gentle ~4 kHz warmth roll-off

        // Soft rain bed + stochastic micro-droplet envelopes
        val rainRowsL = FloatArray(6)
        val rainRowsR = FloatArray(6)
        var rainSumL = 0f
        var rainSumR = 0f
        var rainHpL = 0f
        var rainHpR = 0f
        var rainLpL = 0f
        var rainLpR = 0f
        var dropEnvL = 0f
        var dropEnvR = 0f
        var breezePhase = 0f

        var smoothBrown = 0f
        var smoothPink = 0f
        var smoothRain = 0f
        var smoothMaster = masterTarget
        var smoothFade = fadeMultiplierTarget

        try {
            track.play()
            while (running && !Thread.currentThread().isInterrupted) {
                val tb = brownTarget
                val tp = pinkTarget
                val tr = rainTarget
                val tm = masterTarget
                val tf = fadeMultiplierTarget

                for (i in 0 until FRAMES_PER_CHUNK) {
                    smoothBrown += (tb - smoothBrown) * 0.002f
                    smoothPink += (tp - smoothPink) * 0.002f
                    smoothRain += (tr - smoothRain) * 0.002f
                    smoothMaster += (tm - smoothMaster) * 0.002f
                    smoothFade += (tf - smoothFade) * 0.002f

                    val wL = rng.nextFloat() * 2f - 1f
                    val wR = rng.nextFloat() * 2f - 1f

                    // 1) Deep Brown Noise (leaky integrator + ~210 Hz 1-pole LPF)
                    brownIntL = (brownIntL + wL * 0.028f) * 0.992f
                    brownIntR = (brownIntR + wR * 0.028f) * 0.992f
                    brownLpL += (brownIntL - brownLpL) * brownLpAlpha
                    brownLpR += (brownIntR - brownLpR) * brownLpAlpha
                    val bL = tanh((brownLpL * 3.8f).toDouble()).toFloat()
                    val bR = tanh((brownLpR * 3.8f).toDouble()).toFloat()

                    // 2) Warm Pink Noise (Voss-McCartney 6-octave filter)
                    pinkCounter = (pinkCounter + 1) and 0x3F
                    val rowIdx = Integer.numberOfTrailingZeros(pinkCounter).coerceAtMost(5)
                    pinkSumL -= pinkOctavesL[rowIdx]
                    pinkSumR -= pinkOctavesR[rowIdx]
                    val nextPinkL = (rng.nextFloat() * 2f - 1f)
                    val nextPinkR = (rng.nextFloat() * 2f - 1f)
                    pinkOctavesL[rowIdx] = nextPinkL
                    pinkOctavesR[rowIdx] = nextPinkR
                    pinkSumL += nextPinkL
                    pinkSumR += nextPinkR
                    val rawPinkL = (pinkSumL + wL) * 0.105f
                    val rawPinkR = (pinkSumR + wR) * 0.105f
                    pinkLpL += (rawPinkL - pinkLpL) * pinkLpAlpha
                    pinkLpR += (rawPinkR - pinkLpR) * pinkLpAlpha

                    // 3) Soft Rain (band-shaped pink bed + breeze modulation + stochastic droplets)
                    rainSumL -= rainRowsL[rowIdx]
                    rainSumR -= rainRowsR[rowIdx]
                    val rnL = rng.nextFloat() * 2f - 1f
                    val rnR = rng.nextFloat() * 2f - 1f
                    rainRowsL[rowIdx] = rnL
                    rainRowsR[rowIdx] = rnR
                    rainSumL += rnL
                    rainSumR += rnR
                    val rainBaseL = (rainSumL + wL) * 0.095f
                    val rainBaseR = (rainSumR + wR) * 0.095f
                    rainHpL += (rainBaseL - rainHpL) * 0.075f
                    rainHpR += (rainBaseR - rainHpR) * 0.075f
                    val hpOutL = rainBaseL - rainHpL
                    val hpOutR = rainBaseR - rainHpR
                    rainLpL += (hpOutL - rainLpL) * 0.42f
                    rainLpR += (hpOutR - rainLpR) * 0.42f

                    breezePhase += TWO_PI / (SAMPLE_RATE * 11f)
                    if (breezePhase >= TWO_PI) breezePhase -= TWO_PI
                    val breeze = 0.80f + 0.20f * sin(breezePhase)

                    if (rng.nextFloat() < 0.00055f) {
                        dropEnvL = (0.20f + rng.nextFloat() * 0.35f)
                    }
                    if (rng.nextFloat() < 0.00055f) {
                        dropEnvR = (0.20f + rng.nextFloat() * 0.35f)
                    }
                    dropEnvL *= 0.9945f
                    dropEnvR *= 0.9945f
                    val dropletL = dropEnvL * wL * 0.72f
                    val dropletR = dropEnvR * wR * 0.72f
                    val rL = rainLpL * breeze + dropletL
                    val rR = rainLpR * breeze + dropletR

                    val gain = smoothMaster * smoothFade
                    val outL = (bL * smoothBrown + pinkLpL * smoothPink + rL * smoothRain) * gain
                    val outR = (bR * smoothBrown + pinkLpR * smoothPink + rR * smoothRain) * gain
                    val idx = i * 2
                    buffer[idx] = tanh(outL.toDouble()).toFloat().coerceIn(-0.98f, 0.98f)
                    buffer[idx + 1] = tanh(outR.toDouble()).toFloat().coerceIn(-0.98f, 0.98f)
                }

                track.write(buffer, 0, buffer.size, AudioTrack.WRITE_BLOCKING)
            }
        } catch (_: Throwable) {
            // Interrupted during clean stop/release
        } finally {
            runCatching {
                track.pause()
                track.flush()
                track.stop()
            }
            runCatching { track.release() }
        }
    }
}
