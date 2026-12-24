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
 * Real-time PCM stereo AudioProcessor inserted into ExoPlayer's DefaultAudioSink.
 * Applies stereo L/R balance, mono downmix, preamp/normalization gain, and smooth fade envelope.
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
        replayGainDb: Float
    ) {
        balance = balanceValue.coerceIn(-1.0f, 1.0f)
        monoDownmix = mono
        val totalDb = preampDb + (if (normalizationEnabled) replayGainDb else 0.0f)
        linearGain = 10.0.pow((totalDb.toDouble().coerceIn(-18.0, 12.0)) / 20.0).toFloat()
    }

    override fun onConfigure(inputAudioFormat: AudioProcessor.AudioFormat): AudioProcessor.AudioFormat {
        if (inputAudioFormat.encoding != C.ENCODING_PCM_16BIT) {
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

        if (inputAudioFormat.channelCount == 2) {
            while (inputBuffer.remaining() >= 4) {
                val rawL = inputBuffer.short.toFloat()
                val rawR = inputBuffer.short.toFloat()
                val baseL: Float
                val baseR: Float
                if (mono) {
                    val mid = 0.5f * (rawL + rawR)
                    baseL = mid
                    baseR = mid
                } else {
                    baseL = rawL
                    baseR = rawR
                }
                val outL = max(-32768f, min(32767f, baseL * leftScale)).toInt().toShort()
                val outR = max(-32768f, min(32767f, baseR * rightScale)).toInt().toShort()
                out.putShort(outL)
                out.putShort(outR)
            }
        } else {
            while (inputBuffer.remaining() >= 2) {
                val sample = inputBuffer.short.toFloat() * gain
                val clamped = max(-32768f, min(32767f, sample)).toInt().toShort()
                out.putShort(clamped)
            }
        }

        inputBuffer.position(inputBuffer.limit())
        out.flip()
    }
}
