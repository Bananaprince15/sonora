package app.sonora.desktop

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

data class SyncedLyricLine(
    val timeMs: Long,
    val text: String
)

data class LyricsState(
    val trackKey: String = "",
    val lines: List<SyncedLyricLine> = emptyList(),
    val plainLyrics: String? = null,
    val activeLineIndex: Int = -1,
    val activeLineText: String? = null,
    val isInstrumental: Boolean = false
)

/**
 * Native Kotlin LRCLIB repository that fetches time-synced `.lrc` lyrics from the public
 * LRCLIB API (`https://lrclib.net/api/get` with `/api/search` fallback), parses `[mm:ss.xx]`
 * timestamps, and exposes a reactive `StateFlow<LyricsState>` synced to `currentPositionMs`.
 */
class LyricsRepository {

    companion object {
        private val LRC_TIME_REGEX = Regex("\\[(\\d{1,2}):(\\d{2})(?:\\.(\\d{1,3}))?]")
    }

    private val _lyricsState = MutableStateFlow(LyricsState())
    val lyricsState: StateFlow<LyricsState> = _lyricsState.asStateFlow()

    suspend fun loadLyrics(
        trackName: String,
        artistName: String,
        durationMs: Long
    ): LyricsState = withContext(Dispatchers.IO) {
        val cleanTitle = cleanQueryTerm(trackName)
        val cleanArtist = cleanQueryTerm(artistName)
        val key = "$cleanTitle::$cleanArtist"

        if (cleanTitle.isBlank()) {
            val empty = LyricsState(trackKey = key)
            _lyricsState.value = empty
            return@withContext empty
        }

        val durationSec = (durationMs / 1000L).toInt().coerceAtLeast(0)
        val exactJson = fetchExactLrclib(cleanTitle, cleanArtist, durationSec)
        val payload = exactJson ?: fetchSearchLrclib(cleanTitle, cleanArtist, durationSec)

        if (payload == null) {
            val notFound = LyricsState(trackKey = key)
            _lyricsState.value = notFound
            return@withContext notFound
        }

        val syncedRaw = payload.optString("syncedLyrics", "").takeIf { it.isNotBlank() && it != "null" }
        val plainRaw = payload.optString("plainLyrics", "").takeIf { it.isNotBlank() && it != "null" }
        val instrumental = payload.optBoolean("instrumental", false)
        val parsed = if (syncedRaw != null) parseLrc(syncedRaw) else emptyList()

        val next = LyricsState(
            trackKey = key,
            lines = parsed,
            plainLyrics = plainRaw,
            activeLineIndex = if (parsed.isNotEmpty()) 0 else -1,
            activeLineText = parsed.firstOrNull()?.text,
            isInstrumental = instrumental
        )
        _lyricsState.value = next
        next
    }

    fun syncToPosition(positionMs: Long) {
        val current = _lyricsState.value
        if (current.lines.isEmpty()) return
        var activeIdx = -1
        for (i in current.lines.indices) {
            if (current.lines[i].timeMs <= positionMs) {
                activeIdx = i
            } else {
                break
            }
        }
        if (activeIdx != current.activeLineIndex) {
            _lyricsState.value = current.copy(
                activeLineIndex = activeIdx,
                activeLineText = current.lines.getOrNull(activeIdx)?.text
            )
        }
    }

    fun parseLrc(lrcContent: String): List<SyncedLyricLine> {
        val out = mutableListOf<SyncedLyricLine>()
        for (rawLine in lrcContent.lineSequence()) {
            val matches = LRC_TIME_REGEX.findAll(rawLine).toList()
            if (matches.isEmpty()) continue
            val lyricText = rawLine.replace(LRC_TIME_REGEX, "").trim()
            if (lyricText.isEmpty()) continue
            for (m in matches) {
                val mins = m.groupValues[1].toLongOrNull() ?: 0L
                val secs = m.groupValues[2].toLongOrNull() ?: 0L
                val fracRaw = m.groupValues[3]
                val millis = when (fracRaw.length) {
                    0 -> 0L
                    1 -> (fracRaw.toLongOrNull() ?: 0L) * 100L
                    2 -> (fracRaw.toLongOrNull() ?: 0L) * 10L
                    else -> fracRaw.take(3).toLongOrNull() ?: 0L
                }
                val timestampMs = mins * 60_000L + secs * 1_000L + millis
                out.add(SyncedLyricLine(timeMs = timestampMs, text = lyricText))
            }
        }
        return out.sortedBy { it.timeMs }
    }

    private fun cleanQueryTerm(raw: String): String {
        return raw
            .replace(Regex("\\s*[\\[(](?:feat\\.?|ft\\.?|official|30s preview|remix|audio|video)[^\\])]*[\\])]", RegexOption.IGNORE_CASE), "")
            .replace(Regex("\\s+"), " ")
            .trim()
    }

    private fun fetchExactLrclib(title: String, artist: String, durationSec: Int): JSONObject? {
        val qs = buildString {
            append("track_name=").append(URLEncoder.encode(title, "UTF-8"))
            if (artist.isNotBlank()) {
                append("&artist_name=").append(URLEncoder.encode(artist, "UTF-8"))
            }
            if (durationSec >= 35) {
                append("&duration=").append(durationSec)
            }
        }
        val body = httpGet("https://lrclib.net/api/get?$qs") ?: return null
        return try {
            JSONObject(body)
        } catch (_: Throwable) {
            null
        }
    }

    private fun fetchSearchLrclib(title: String, artist: String, durationSec: Int): JSONObject? {
        val q = if (artist.isNotBlank()) "$title $artist" else title
        val body = httpGet("https://lrclib.net/api/search?q=${URLEncoder.encode(q, "UTF-8")}") ?: return null
        return try {
            val arr = JSONArray(body)
            var best: JSONObject? = null
            var bestScore = Int.MIN_VALUE
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                var score = 0
                if (obj.optString("syncedLyrics", "").isNotBlank()) score += 50
                val d = obj.optInt("duration", 0)
                if (durationSec > 0 && d > 0) {
                    val diff = kotlin.math.abs(d - durationSec)
                    score -= diff
                }
                if (score > bestScore) {
                    bestScore = score
                    best = obj
                }
            }
            best
        } catch (_: Throwable) {
            null
        }
    }

    private fun httpGet(urlStr: String): String? {
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 7_000
                readTimeout = 8_000
                setRequestProperty("User-Agent", "SONORA/0.4.0 (Android; Hi-Fi Audio)")
                setRequestProperty("Accept", "application/json")
            }
            if (conn.responseCode in 200..299) {
                conn.inputStream.bufferedReader().use { it.readText() }
            } else {
                null
            }
        } catch (_: Throwable) {
            null
        } finally {
            conn?.disconnect()
        }
    }
}
