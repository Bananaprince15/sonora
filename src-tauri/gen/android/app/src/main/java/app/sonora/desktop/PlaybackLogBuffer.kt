package app.sonora.desktop

import org.json.JSONArray
import org.json.JSONObject

/**
 * Thread-safe in-memory ring buffer (last 60 entries) for the in-app Playback Inspector.
 * Captures requestId, active source, videoId, decoded MIME/bitrate/sampleRate, and errors
 * so playback issues can be diagnosed directly on-device without ADB.
 */
object PlaybackLogBuffer {
    private const val MAX_ENTRIES = 120

    data class Entry(
        val timestampMs: Long,
        val requestId: String,
        val source: String,
        val videoId: String?,
        val mime: String?,
        val bitrateKbps: Int?,
        val sampleRateHz: Int?,
        val errorCode: String?,
        val message: String
    )

    private val entries = ArrayDeque<Entry>(MAX_ENTRIES)

    @Synchronized
    fun log(
        source: String,
        message: String,
        requestId: String = "",
        videoId: String? = null,
        mime: String? = null,
        bitrateKbps: Int? = null,
        sampleRateHz: Int? = null,
        errorCode: String? = null
    ) {
        if (entries.size >= MAX_ENTRIES) {
            entries.removeFirst()
        }
        entries.addLast(
            Entry(
                timestampMs = System.currentTimeMillis(),
                requestId = requestId,
                source = source,
                videoId = videoId,
                mime = mime,
                bitrateKbps = bitrateKbps,
                sampleRateHz = sampleRateHz,
                errorCode = errorCode,
                message = message.take(360)
            )
        )
    }

    @Synchronized
    fun toJsonArrayString(): String {
        val arr = JSONArray()
        for (e in entries.asReversed()) {
            arr.put(JSONObject().apply {
                put("timestampMs", e.timestampMs)
                put("requestId", e.requestId)
                put("source", e.source)
                put("videoId", e.videoId ?: JSONObject.NULL)
                put("mime", e.mime ?: JSONObject.NULL)
                put("bitrateKbps", e.bitrateKbps ?: JSONObject.NULL)
                put("sampleRateHz", e.sampleRateHz ?: JSONObject.NULL)
                put("errorCode", e.errorCode ?: JSONObject.NULL)
                put("message", e.message)
            })
        }
        return arr.toString()
    }

    @Synchronized
    fun clear() {
        entries.clear()
    }
}
