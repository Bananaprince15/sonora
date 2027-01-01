package app.sonora.desktop

import android.media.audiofx.DynamicsProcessing
import android.os.Build
import android.util.Log
import androidx.media3.common.C
import kotlin.math.sqrt

/**
 * Audiophile 10-band DSP Engine bound to ExoPlayer's audioSessionId.
 *
 * Primary path (Android 9+ / API 28+): Native `android.media.audiofx.DynamicsProcessing`
 * with stereo 10-band Pre-EQ (`[32, 64, 125, 250, 500, 1k, 2k, 4k, 8k, 16k]` Hz),
 * geometric-mean cutoff edges, anti-clipping auto-preamp, smooth bass-boost shelf,
 * and a linked true-peak Limiter (`attack=1ms, release=60ms, ratio=10:1, threshold=-0.3dB`).
 *
 * Fallback path: Delegates cleanly to legacy `SonoraAudioEffectsController` only if
 * `DynamicsProcessing` throws on a restricted OEM audio HAL. Every create/update/release
 * call is wrapped safely so OEM audio HAL quirks can never crash or lock up playback.
 */
class SonoraAudioDspEngine {

    companion object {
        private const val TAG = "SonoraDspEngine"
        val BAND_CENTERS_HZ = floatArrayOf(
            32f, 64f, 125f, 250f, 500f, 1000f, 2000f, 4000f, 8000f, 16000f
        )
    }

    private var currentSessionId: Int = C.AUDIO_SESSION_ID_UNSET
    private var dynamicsProcessing: DynamicsProcessing? = null
    private var legacyFallback: SonoraAudioEffectsController? = null

    private var eqEnabled: Boolean = false
    private var bandsDb: FloatArray = FloatArray(10) { 0f }
    private var bassBoostDb: Float = 0f
    private var trebleBoostDb: Float = 0f
    private var normalizationEnabled: Boolean = false
    private var preampDb: Float = 0f
    @Volatile
    private var limiterActiveFlag: Boolean = false

    fun isLimiterActive(): Boolean = limiterActiveFlag
    fun isDynamicsProcessingActive(): Boolean = dynamicsProcessing != null && (eqEnabled || bassBoostDb > 0.05f)

    @Synchronized
    fun attachToSession(audioSessionId: Int) {
        if (audioSessionId == C.AUDIO_SESSION_ID_UNSET || audioSessionId <= 0) return
        if (audioSessionId == currentSessionId && (dynamicsProcessing != null || legacyFallback != null)) {
            applyCurrentSettings()
            return
        }
        release()
        currentSessionId = audioSessionId

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            try {
                val config = DynamicsProcessing.Config.Builder(
                    /* variant = */ DynamicsProcessing.VARIANT_FAVOR_FREQUENCY_RESOLUTION,
                    /* channelCount = */ 2,
                    /* preEqInUse = */ true,
                    /* preEqBandCount = */ 10,
                    /* mbcInUse = */ false,
                    /* mbcBandCount = */ 0,
                    /* postEqInUse = */ false,
                    /* postEqBandCount = */ 0,
                    /* limiterInUse = */ true
                ).build()
                dynamicsProcessing = DynamicsProcessing(0, audioSessionId, config)
                Log.i(TAG, "DynamicsProcessing 10-band EQ + Limiter attached (session=$audioSessionId)")
            } catch (err: Throwable) {
                Log.w(TAG, "DynamicsProcessing unavailable on session $audioSessionId, falling back to legacy EQ: ${err.message}")
                PlaybackLogBuffer.log(
                    source = "DSP",
                    errorCode = err.javaClass.simpleName,
                    message = "DynamicsProcessing init failed (session=$audioSessionId): ${err.message.orEmpty()}"
                )
                dynamicsProcessing = null
                attachLegacyFallbackSafely(audioSessionId)
            }
        } else {
            attachLegacyFallbackSafely(audioSessionId)
        }

        applyCurrentSettings()
    }

    private fun attachLegacyFallbackSafely(audioSessionId: Int) {
        try {
            legacyFallback?.release()
        } catch (_: Throwable) {
        }
        legacyFallback = try {
            SonoraAudioEffectsController().also { it.attachToSession(audioSessionId) }
        } catch (err: Throwable) {
            Log.w(TAG, "Legacy EQ fallback unavailable on session $audioSessionId: ${err.message}")
            PlaybackLogBuffer.log(
                source = "DSP",
                errorCode = err.javaClass.simpleName,
                message = "Legacy EQ fallback failed (session=$audioSessionId): ${err.message.orEmpty()}"
            )
            null
        }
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
        bandsDb = resampleTo10Bands(newBandsDb)
        bassBoostDb = bassDb.coerceIn(0f, 6f)
        trebleBoostDb = trebleDb.coerceIn(-6f, 6f)
        normalizationEnabled = normalization
        preampDb = preamp.coerceIn(-12f, 12f)
        applyCurrentSettings()
    }

    private fun resampleTo10Bands(input: FloatArray): FloatArray {
        if (input.isEmpty()) return FloatArray(10) { 0f }
        if (input.size == 10) return FloatArray(10) { i -> input[i].coerceIn(-8f, 8f) }
        return FloatArray(10) { idx ->
            val pos = (idx.toFloat() / 9f) * (input.size - 1).toFloat()
            val lo = pos.toInt().coerceIn(0, input.size - 1)
            val hi = (lo + 1).coerceIn(0, input.size - 1)
            val frac = pos - lo
            (input[lo] * (1f - frac) + input[hi] * frac).coerceIn(-8f, 8f)
        }
    }

    @Synchronized
    private fun applyCurrentSettings() {
        val dp = dynamicsProcessing
        if (dp != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            try {
                val active = eqEnabled || bassBoostDb > 0.05f
                if (!active) {
                    dp.enabled = false
                    limiterActiveFlag = false
                    return
                }

                // Smooth bass boost shelf across 32 Hz, 64 Hz, and 125 Hz + treble shelf at 8k/16k
                val effectiveGains = FloatArray(10) { i ->
                    val shelf = when (i) {
                        0 -> bassBoostDb * 1.0f
                        1 -> bassBoostDb * 0.75f
                        2 -> bassBoostDb * 0.40f
                        8 -> trebleBoostDb * 0.40f
                        9 -> trebleBoostDb * 0.75f
                        else -> 0f
                    }
                    (bandsDb[i] + shelf).coerceIn(-12f, 12f)
                }

                val preEq = DynamicsProcessing.Eq(true, true, 10)
                for (i in 0 until 10) {
                    val cutoffUpper = if (i < 9) {
                        sqrt(BAND_CENTERS_HZ[i] * BAND_CENTERS_HZ[i + 1])
                    } else {
                        20_000f
                    }
                    preEq.setBand(i, DynamicsProcessing.EqBand(true, cutoffUpper, effectiveGains[i]))
                }
                dp.setPreEqAllChannelsTo(preEq)

                // Anti-clipping auto-preamp: pull input down whenever any band is boosted
                val maxBoost = effectiveGains.maxOrNull()?.coerceAtLeast(0f) ?: 0f
                val autoPreamp = if (maxBoost > 0f) -(maxBoost + 0.8f) else 0f
                val totalInputGain = (autoPreamp + preampDb.coerceAtMost(0f)).coerceIn(-18f, 0f)
                dp.setInputGainAllChannelsTo(totalInputGain)

                // Linked true-peak Limiter preserving dynamic punch with zero clipping
                val limiter = DynamicsProcessing.Limiter(
                    /* inUse = */ true,
                    /* enabled = */ true,
                    /* linkGroup = */ 0,
                    /* attackTime = */ 1f,
                    /* releaseTime = */ 60f,
                    /* ratio = */ 10f,
                    /* threshold = */ -0.3f,
                    /* postGain = */ 0f
                )
                dp.setLimiterAllChannelsTo(limiter)
                dp.enabled = true
                limiterActiveFlag = true
            } catch (err: Throwable) {
                Log.w(TAG, "Failed applying DynamicsProcessing, falling back to legacy EQ: ${err.message}")
                PlaybackLogBuffer.log(
                    source = "DSP",
                    errorCode = err.javaClass.simpleName,
                    message = "DynamicsProcessing apply failed: ${err.message.orEmpty()}"
                )
                val sessionId = currentSessionId
                try {
                    dp.enabled = false
                } catch (_: Throwable) {
                }
                try {
                    dp.release()
                } catch (_: Throwable) {
                }
                dynamicsProcessing = null
                limiterActiveFlag = false
                if (sessionId != C.AUDIO_SESSION_ID_UNSET && sessionId > 0) {
                    attachLegacyFallbackSafely(sessionId)
                    try {
                        legacyFallback?.updateDsp(
                            enabled = eqEnabled,
                            newBandsDb = bandsDb,
                            bassDb = bassBoostDb,
                            trebleDb = trebleBoostDb,
                            normalization = normalizationEnabled,
                            preamp = preampDb
                        )
                    } catch (fbErr: Throwable) {
                        Log.w(TAG, "Legacy EQ update failed: ${fbErr.message}")
                        PlaybackLogBuffer.log(
                            source = "DSP",
                            errorCode = fbErr.javaClass.simpleName,
                            message = "Legacy EQ update failed: ${fbErr.message.orEmpty()}"
                        )
                    }
                }
            }
            return
        }

        // Legacy fallback path
        try {
            legacyFallback?.updateDsp(
                enabled = eqEnabled,
                newBandsDb = bandsDb,
                bassDb = bassBoostDb,
                trebleDb = trebleBoostDb,
                normalization = normalizationEnabled,
                preamp = preampDb
            )
        } catch (err: Throwable) {
            Log.w(TAG, "Legacy EQ apply failed: ${err.message}")
            PlaybackLogBuffer.log(
                source = "DSP",
                errorCode = err.javaClass.simpleName,
                message = "Legacy EQ apply failed: ${err.message.orEmpty()}"
            )
        }
        limiterActiveFlag = false
    }

    @Synchronized
    fun release() {
        try {
            dynamicsProcessing?.enabled = false
        } catch (_: Throwable) {
        }
        try {
            dynamicsProcessing?.release()
        } catch (_: Throwable) {
        }
        dynamicsProcessing = null
        try {
            legacyFallback?.release()
        } catch (_: Throwable) {
        }
        legacyFallback = null
        limiterActiveFlag = false
        currentSessionId = C.AUDIO_SESSION_ID_UNSET
    }
}
