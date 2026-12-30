package app.sonora.desktop

import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.BaseAudioProcessor
import androidx.media3.common.util.UnstableApi
import java.nio.ByteBuffer
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow

/**
 * High-headroom PCM stereo AudioProcessor inserted into ExoPlayer's DefaultAudioSink.
 * Supports BOTH 32-bit float PCM (`ENCODING_PCM_FLOAT`) and 16-bit PCM (`ENCODING_PCM_16BIT`).
 * Applies stereo L/R balance, mono downmix, preamp, and peak-safe loudness normalization
 * (attenuating loud tracks toward -14 LUFS without ever pushing gain above 1.0f).
 */
@OptIn(UnstableApi::class)
class StereoBalanceAudioProcessor : BaseAudioProcessor() {

    @Volatile
    private var balance: Float = 0.0f

    @Volatile
    private var monoDownmix: Boolean = false

    @Volatile
    private var linearGain: Float = 1.0f

    fun updateParameters(
        balanceValue: Float,
        mono: Boolean,
        preampDb: Float,
        normalizationEnabled: Boolean,
        replayGainDb: Float,
        trackLoudnessDb: Float? = null
    ) {
        balance = balanceValue.coerceIn(-1.0f, 1.0f)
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
        val bal = balance
        val mono = monoDownmix
        val gain = linearGain
        val leftScale = gain * (if (bal > 0f) (1.0f - bal) else 1.0f)
        val rightScale = gain * (if (bal < 0f) (1.0f + bal) else 1.0f)

        if (inputAudioFormat.encoding == C.ENCODING_PCM_FLOAT) {
            if (inputAudioFormat.channelCount == 2) {
                while (inputBuffer.remaining() >= 8) {
                    val rawL = inputBuffer.float
                    val rawR = inputBuffer.float
                    val baseL = if (mono) 0.5f * (rawL + rawR) else rawL
                    val baseR = if (mono) baseL else rawR
                    out.putFloat((baseL * leftScale).coerceIn(-1.0f, 1.0f))
                    out.putFloat((baseR * rightScale).coerceIn(-1.0f, 1.0f))
                }
            } else {
                while (inputBuffer.remaining() >= 4) {
                    out.putFloat((inputBuffer.float * gain).coerceIn(-1.0f, 1.0f))
                }
            }
        } else {
            if (inputAudioFormat.channelCount == 2) {
                while (inputBuffer.remaining() >= 4) {
                    val rawL = inputBuffer.short.toFloat()
                    val rawR = inputBuffer.short.toFloat()
                    val baseL = if (mono) 0.5f * (rawL + rawR) else rawL
                    val baseR = if (mono) baseL else rawR
                    out.putShort(max(-32768f, min(32767f, baseL * leftScale)).toInt().toShort())
                    out.putShort(max(-32768f, min(32767f, baseR * rightScale)).toInt().toShort())
                }
            } else {
                while (inputBuffer.remaining() >= 2) {
                    val sample = inputBuffer.short.toFloat() * gain
                    out.putShort(max(-32768f, min(32767f, sample)).toInt().toShort())
                }
            }
        }

        inputBuffer.position(inputBuffer.limit())
        out.flip()
    }
}
