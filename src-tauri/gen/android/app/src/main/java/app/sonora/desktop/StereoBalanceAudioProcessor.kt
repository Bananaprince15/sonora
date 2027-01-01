package app.sonora.desktop

import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.BaseAudioProcessor
import androidx.media3.common.util.UnstableApi
import java.nio.ByteBuffer
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow

/**
 * High-headroom PCM stereo AudioProcessor inserted into ExoPlayer's DefaultAudioSink.
 * Supports BOTH 32-bit float PCM (`ENCODING_PCM_FLOAT`) and 16-bit PCM (`ENCODING_PCM_16BIT`).
 * Applies stereo L/R balance, mono downmix, preamp, and peak-safe loudness normalization
 * (attenuating loud tracks toward -14 LUFS without ever pushing gain above 1.0f).
 * Completely bypasses (`isActive() == false`) when centered stereo at unity gain.
 */
@OptIn(UnstableApi::class)
class StereoBalanceAudioProcessor : BaseAudioProcessor() {

    @Volatile
    var stereoBalance: Float = 0.0f
        private set

    @Volatile
    var monoDownmix: Boolean = false
        private set

    @Volatile
    private var linearGain: Float = 1.0f

    private var smoothedLeftGain: Float = 1.0f
    private var smoothedRightGain: Float = 1.0f
    private var smoothedMonoMix: Float = 0.0f

    companion object {
        private const val SMOOTH_ALPHA = 0.004f
    }

    fun isBypassed(): Boolean =
        abs(stereoBalance) <= 0.0005f && !monoDownmix && linearGain >= 0.9999f

    override fun isActive(): Boolean = super.isActive() && !isBypassed()

    fun updateParameters(
        balanceValue: Float,
        mono: Boolean,
        preampDb: Float,
        normalizationEnabled: Boolean,
        replayGainDb: Float,
        trackLoudnessDb: Float? = null
    ) {
        stereoBalance = balanceValue.coerceIn(-1.0f, 1.0f)
        monoDownmix = mono

        // Peak-safe normalization toward -14 LUFS: attenuate only, never boost above 1.0x
        val normAttenuationDb = if (normalizationEnabled) {
            when {
                trackLoudnessDb != null && trackLoudnessDb > -14f -> (-14f - trackLoudnessDb).coerceIn(-18f, 0f)
                replayGainDb < 0f -> replayGainDb.coerceIn(-18f, 0f)
                else -> 0f
            }
        } else {
            0f
        }
        val safePreampDb = preampDb.coerceIn(-18f, 0f)
        val totalDb = (safePreampDb + normAttenuationDb).coerceIn(-24f, 0f)
        linearGain = 10.0.pow(totalDb.toDouble() / 20.0).toFloat().coerceIn(0f, 1.0f)
    }

    private fun targetLeftGain(): Float =
        linearGain * (if (stereoBalance > 0f) (1.0f - stereoBalance) else 1.0f)

    private fun targetRightGain(): Float =
        linearGain * (if (stereoBalance < 0f) (1.0f + stereoBalance) else 1.0f)

    override fun onFlush() {
        smoothedLeftGain = targetLeftGain()
        smoothedRightGain = targetRightGain()
        smoothedMonoMix = if (monoDownmix) 1.0f else 0.0f
    }

    override fun onConfigure(inputAudioFormat: AudioProcessor.AudioFormat): AudioProcessor.AudioFormat {
        val encodingOk =
            inputAudioFormat.encoding == C.ENCODING_PCM_FLOAT ||
                inputAudioFormat.encoding == C.ENCODING_PCM_16BIT
        if (!encodingOk) {
            return AudioProcessor.AudioFormat.NOT_SET
        }
        return if (inputAudioFormat.channelCount == 2 || inputAudioFormat.channelCount == 1) {
            inputAudioFormat
        } else {
            AudioProcessor.AudioFormat.NOT_SET
        }
    }

    override fun queueInput(inputBuffer: ByteBuffer) {
        val remaining = inputBuffer.remaining()
        if (remaining == 0) return

        val out = replaceOutputBuffer(remaining)
        val tLeft = targetLeftGain()
        val tRight = targetRightGain()
        val tMono = if (monoDownmix) 1.0f else 0.0f
        val tGain = linearGain
        var sLeft = smoothedLeftGain
        var sRight = smoothedRightGain
        var sMono = smoothedMonoMix

        if (inputAudioFormat.encoding == C.ENCODING_PCM_FLOAT) {
            if (inputAudioFormat.channelCount == 2) {
                while (inputBuffer.remaining() >= 8) {
                    sLeft += (tLeft - sLeft) * SMOOTH_ALPHA
                    sRight += (tRight - sRight) * SMOOTH_ALPHA
                    sMono += (tMono - sMono) * SMOOTH_ALPHA
                    val rawL = inputBuffer.float
                    val rawR = inputBuffer.float
                    val monoSample = 0.5f * (rawL + rawR)
                    val baseL = rawL + (monoSample - rawL) * sMono
                    val baseR = rawR + (monoSample - rawR) * sMono
                    out.putFloat((baseL * sLeft).coerceIn(-1.0f, 1.0f))
                    out.putFloat((baseR * sRight).coerceIn(-1.0f, 1.0f))
                }
            } else {
                while (inputBuffer.remaining() >= 4) {
                    sLeft += (tGain - sLeft) * SMOOTH_ALPHA
                    out.putFloat((inputBuffer.float * sLeft).coerceIn(-1.0f, 1.0f))
                }
            }
        } else {
            if (inputAudioFormat.channelCount == 2) {
                while (inputBuffer.remaining() >= 4) {
                    sLeft += (tLeft - sLeft) * SMOOTH_ALPHA
                    sRight += (tRight - sRight) * SMOOTH_ALPHA
                    sMono += (tMono - sMono) * SMOOTH_ALPHA
                    val rawL = inputBuffer.short.toFloat()
                    val rawR = inputBuffer.short.toFloat()
                    val monoSample = 0.5f * (rawL + rawR)
                    val baseL = rawL + (monoSample - rawL) * sMono
                    val baseR = rawR + (monoSample - rawR) * sMono
                    out.putShort(max(-32768f, min(32767f, baseL * sLeft)).toInt().toShort())
                    out.putShort(max(-32768f, min(32767f, baseR * sRight)).toInt().toShort())
                }
            } else {
                while (inputBuffer.remaining() >= 2) {
                    sLeft += (tGain - sLeft) * SMOOTH_ALPHA
                    val sample = inputBuffer.short.toFloat() * sLeft
                    out.putShort(max(-32768f, min(32767f, sample)).toInt().toShort())
                }
            }
        }

        smoothedLeftGain = sLeft
        smoothedRightGain = sRight
        smoothedMonoMix = sMono
        inputBuffer.position(inputBuffer.limit())
        out.flip()
    }
}
