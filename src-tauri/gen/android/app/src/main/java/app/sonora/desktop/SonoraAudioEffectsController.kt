package app.sonora.desktop

import android.media.audiofx.BassBoost
import android.media.audiofx.Equalizer
import android.media.audiofx.LoudnessEnhancer
import android.util.Log
import androidx.media3.common.C

/**
 * Hardware/DSP Audio Effects controller bound directly to ExoPlayer's audioSessionId.
 * Attaches Android's native `Equalizer` (supporting 5-band and 10-band profiles),
 * `BassBoost`, and `LoudnessEnhancer` (Volume Normalization).
 * Each effect is wrapped individually so OEM audio HAL restrictions never crash playback.
 */
class SonoraAudioEffectsController {

    companion object {
        private const val TAG = "SonoraAudioFX"
    }

    private var currentSessionId: Int = C.AUDIO_SESSION_ID_UNSET
    private var equalizer: Equalizer? = null
    private var bassBoost: BassBoost? = null
    private var loudnessEnhancer: LoudnessEnhancer? = null

    private var eqEnabled: Boolean = false
    private var bandsDb: FloatArray = FloatArray(5) { 0f }
    private var bassBoostDb: Float = 0f
    private var trebleBoostDb: Float = 0f
    private var normalizationEnabled: Boolean = false
    private var preampDb: Float = 0f

    @Synchronized
    fun attachToSession(audioSessionId: Int) {
        if (audioSessionId == C.AUDIO_SESSION_ID_UNSET || audioSessionId <= 0) return
        if (audioSessionId == currentSessionId && (equalizer != null || bassBoost != null || loudnessEnhancer != null)) {
            applyCurrentSettings()
            return
        }
        release()
        currentSessionId = audioSessionId

        try {
            equalizer = Equalizer(0, audioSessionId).apply { enabled = eqEnabled }
        } catch (err: Throwable) {
            Log.w(TAG, "Equalizer unavailable on session $audioSessionId: ${err.message}")
            equalizer = null
        }

        try {
            bassBoost = BassBoost(0, audioSessionId).apply { enabled = eqEnabled && bassBoostDb > 0f }
        } catch (err: Throwable) {
            Log.w(TAG, "BassBoost unavailable on session $audioSessionId: ${err.message}")
            bassBoost = null
        }

        try {
            loudnessEnhancer = LoudnessEnhancer(audioSessionId).apply { enabled = normalizationEnabled }
        } catch (err: Throwable) {
            Log.w(TAG, "LoudnessEnhancer unavailable on session $audioSessionId: ${err.message}")
            loudnessEnhancer = null
        }

        applyCurrentSettings()
    }

    @Synchronized
    fun updateDsp(
        enabled: Boolean,
        newBandsDb: FloatArray,
        bassDb: Float,
        trebleDb: Float,
        normalization: Boolean = normalizationEnabled,
        preamp: Float = preampDb
    ) {
        eqEnabled = enabled
        bandsDb = if (newBandsDb.isEmpty()) {
            FloatArray(5) { 0f }
        } else {
            FloatArray(newBandsDb.size) { i -> newBandsDb[i].coerceIn(-15f, 15f) }
        }
        bassBoostDb = bassDb.coerceIn(-12f, 12f)
        trebleBoostDb = trebleDb.coerceIn(-12f, 12f)
        normalizationEnabled = normalization
        preampDb = preamp.coerceIn(-12f, 12f)
        applyCurrentSettings()
    }

    @Synchronized
    private fun applyCurrentSettings() {
        equalizer?.let { eq ->
            try {
                eq.enabled = eqEnabled
                val hwBands = eq.numberOfBands.toInt().coerceAtLeast(1)
                val range = eq.bandLevelRange
                val minMb = range[0].toInt()
                val maxMb = range[1].toInt()

                for (b in 0 until hwBands) {
                    val srcDb = sampleBandGainDb(b, hwBands)
                    val shelf = when {
                        b == 0 -> bassBoostDb * 0.45f
                        b == hwBands - 1 -> trebleBoostDb * 0.65f
                        else -> 0f
                    }
                    val totalDb = if (eqEnabled) (srcDb + shelf).coerceIn(-15f, 15f) else 0f
                    val millibels = (totalDb * 100f).toInt().coerceIn(minMb, maxMb).toShort()
                    eq.setBandLevel(b.toShort(), millibels)
                }
            } catch (err: Throwable) {
                Log.w(TAG, "Failed updating Equalizer bands: ${err.message}")
            }
        }

        bassBoost?.let { bb ->
            try {
                val active = eqEnabled && bassBoostDb > 0f
                bb.enabled = active
                if (bb.strengthSupported) {
                    val strength = ((bassBoostDb.coerceAtLeast(0f) / 12f) * 1000f)
                        .toInt()
                        .coerceIn(0, 1000)
                        .toShort()
                    bb.setStrength(strength)
                }
            } catch (err: Throwable) {
                Log.w(TAG, "Failed updating BassBoost: ${err.message}")
            }
        }

        loudnessEnhancer?.let { le ->
            try {
                val active = normalizationEnabled || (eqEnabled && preampDb > 0f)
                le.enabled = active
                val targetGainDb = (if (normalizationEnabled) 3.5f else 0f) + preampDb.coerceAtLeast(0f)
                val targetMb = (targetGainDb * 100f).toInt().coerceIn(0, 700)
                le.setTargetGain(if (active) targetMb else 0)
            } catch (err: Throwable) {
                Log.w(TAG, "Failed updating LoudnessEnhancer: ${err.message}")
            }
        }
    }

    private fun sampleBandGainDb(hwIndex: Int, hwCount: Int): Float {
        if (bandsDb.isEmpty()) return 0f
        if (bandsDb.size == hwCount) return bandsDb[hwIndex]
        if (hwCount == 1) return bandsDb[0]
        // Linearly interpolate between 5-band or 10-band source curve and hardware band count
        val pos = (hwIndex.toFloat() / (hwCount - 1).toFloat()) * (bandsDb.size - 1).toFloat()
        val low = pos.toInt().coerceIn(0, bandsDb.size - 1)
        val high = (low + 1).coerceIn(0, bandsDb.size - 1)
        val frac = pos - low
        return bandsDb[low] * (1f - frac) + bandsDb[high] * frac
    }

    @Synchronized
    fun release() {
        runCatching { equalizer?.release() }
        runCatching { bassBoost?.release() }
        runCatching { loudnessEnhancer?.release() }
        equalizer = null
        bassBoost = null
        loudnessEnhancer = null
        currentSessionId = C.AUDIO_SESSION_ID_UNSET
    }
}
