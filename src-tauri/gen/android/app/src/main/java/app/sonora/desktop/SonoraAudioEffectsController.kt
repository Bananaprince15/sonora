package app.sonora.desktop

import android.media.audiofx.BassBoost
import android.media.audiofx.DynamicsProcessing
import android.media.audiofx.Equalizer
import android.util.Log
import androidx.media3.common.C

/**
 * Hardware/DSP Audio Effects controller bound to ExoPlayer's audioSessionId.
 * Configures Android 11+ 10-band DynamicsProcessing Post-EQ (31 Hz – 16 kHz) plus Bass & Treble shelf shaping,
 * with graceful fallback to standard Android Equalizer + BassBoost on custom vendor audio HALs.
 */
class SonoraAudioEffectsController {

    companion object {
        private const val TAG = "SonoraAudioFX"
        private val CUTOFF_FREQUENCIES = floatArrayOf(
            45f, 90f, 180f, 360f, 720f, 1400f, 2800f, 5600f, 11200f, 20000f
        )
    }

    private var currentSessionId: Int = C.AUDIO_SESSION_ID_UNSET
    private var dynamics: DynamicsProcessing? = null
    private var fallbackEq: Equalizer? = null
    private var fallbackBass: BassBoost? = null

    private var eqEnabled: Boolean = false
    private var bandsDb: FloatArray = FloatArray(10) { 0f }
    private var bassBoostDb: Float = 0f
    private var trebleBoostDb: Float = 0f

    @Synchronized
    fun attachToSession(audioSessionId: Int) {
        if (audioSessionId == C.AUDIO_SESSION_ID_UNSET || audioSessionId <= 0) return
        if (audioSessionId == currentSessionId && (dynamics != null || fallbackEq != null)) {
            applyCurrentSettings()
            return
        }
        release()
        currentSessionId = audioSessionId

        try {
            val config = DynamicsProcessing.Config.Builder(
                DynamicsProcessing.VARIANT_FAVOR_FREQUENCY_RESOLUTION,
                2,
                false,
                0,
                false,
                0,
                true,
                10,
                false
            ).build()

            val dp = DynamicsProcessing(0, audioSessionId, config)
            dp.enabled = eqEnabled
            dynamics = dp
            applyCurrentSettings()
            return
        } catch (err: Throwable) {
            Log.w(TAG, "DynamicsProcessing unavailable on session $audioSessionId, falling back to Equalizer: ${err.message}")
        }

        try {
            fallbackEq = Equalizer(0, audioSessionId).apply { enabled = eqEnabled }
            fallbackBass = BassBoost(0, audioSessionId).apply { enabled = eqEnabled }
            applyCurrentSettings()
        } catch (err: Throwable) {
            Log.w(TAG, "Fallback Equalizer unavailable: ${err.message}")
        }
    }

    @Synchronized
    fun updateDsp(
        enabled: Boolean,
        newBandsDb: FloatArray,
        bassDb: Float,
        trebleDb: Float
    ) {
        eqEnabled = enabled
        for (i in 0 until 10) {
            bandsDb[i] = if (i < newBandsDb.size) newBandsDb[i].coerceIn(-15f, 15f) else 0f
        }
        bassBoostDb = bassDb.coerceIn(-12f, 12f)
        trebleBoostDb = trebleDb.coerceIn(-12f, 12f)
        applyCurrentSettings()
    }

    @Synchronized
    private fun applyCurrentSettings() {
        dynamics?.let { dp ->
            try {
                dp.enabled = eqEnabled
                for (b in 0 until 10) {
                    val shelfOffset = when (b) {
                        0 -> bassBoostDb * 1.0f
                        1 -> bassBoostDb * 0.75f
                        2 -> bassBoostDb * 0.4f
                        7 -> trebleBoostDb * 0.4f
                        8 -> trebleBoostDb * 0.75f
                        9 -> trebleBoostDb * 1.0f
                        else -> 0f
                    }
                    val gain = if (eqEnabled) (bandsDb[b] + shelfOffset).coerceIn(-15f, 15f) else 0f
                    val band = DynamicsProcessing.EqBand(eqEnabled, CUTOFF_FREQUENCIES[b], gain)
                    dp.setPostEqBandAllChannelsTo(b, band)
                }
            } catch (err: Throwable) {
                Log.w(TAG, "Failed updating DynamicsProcessing bands: ${err.message}")
            }
            return
        }

        fallbackEq?.let { eq ->
            try {
                eq.enabled = eqEnabled
                val count = eq.numberOfBands.toInt()
                val range = eq.bandLevelRange
                val minMb = range[0].toInt()
                val maxMb = range[1].toInt()
                for (b in 0 until count) {
                    val mappedIdx = ((b.toFloat() / count.coerceAtLeast(1)) * 10).toInt().coerceIn(0, 9)
                    val db = if (eqEnabled) bandsDb[mappedIdx] else 0f
                    val millibels = (db * 100f).toInt().coerceIn(minMb, maxMb).toShort()
                    eq.setBandLevel(b.toShort(), millibels)
                }
            } catch (_: Throwable) {
            }
        }

        fallbackBass?.let { bb ->
            try {
                bb.enabled = eqEnabled && bassBoostDb > 0f
                if (bb.strengthSupported) {
                    val strength = ((bassBoostDb.coerceAtLeast(0f) / 12f) * 1000f).toInt().coerceIn(0, 1000).toShort()
                    bb.setStrength(strength)
                }
            } catch (_: Throwable) {
            }
        }
    }

    @Synchronized
    fun release() {
        try {
            dynamics?.release()
        } catch (_: Throwable) {
        }
        try {
            fallbackEq?.release()
        } catch (_: Throwable) {
        }
        try {
            fallbackBass?.release()
        } catch (_: Throwable) {
        }
        dynamics = null
        fallbackEq = null
        fallbackBass = null
        currentSessionId = C.AUDIO_SESSION_ID_UNSET
    }
}
