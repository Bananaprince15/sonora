package app.sonora.desktop

import android.content.Context
import app.sonora.desktop.db.CachedLyricsEntity
import app.sonora.desktop.db.SonoraDatabase
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.schabi.newpipe.extractor.ServiceList
import org.schabi.newpipe.extractor.stream.StreamInfo
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.text.BreakIterator
import java.util.concurrent.TimeUnit
import kotlin.math.abs

data class SyncedLyricWord(
    val text: String,
    val startMs: Long,
    val endMs: Long
)

data class SyncedLyricLine(
    val timeMs: Long,
    val text: String,
    val transliteration: String? = null,
    val words: List<SyncedLyricWord> = emptyList(),
    val endTimeMs: Long = 0L
)

data class LyricsState(
    val trackKey: String = "",
    val lines: List<SyncedLyricLine> = emptyList(),
    val rawSyncedLrc: String? = null,
    val plainLyrics: String? = null,
    val translatedLrc: String? = null,
    val activeLineIndex: Int = -1,
    val activeLineText: String? = null,
    val isInstrumental: Boolean = false,
    val source: String = "lrclib",
    val fromCache: Boolean = false
)

/**
 * Native Kotlin LRCLIB repository backed by Room DB offline caching and OkHttp.
 * Fetches time-synced `.lrc` lyrics from `https://lrclib.net/api/get` (with `/api/search` fallback),
 * falls back to YouTube Music / NewPipeExtractor timed captions for regional tracks,
 * parses Enhanced LRC word tags or computes grapheme-cluster-weighted word timing windows,
 * and caches results locally in Room for 0ms offline replay.
 */
class LyricsRepository(
    private val context: Context? = null
) {

    companion object {
        private val LRC_TIME_REGEX = Regex("\\[(\\d{1,3}):(\\d{2})(?:\\.(\\d{1,3}))?]")
        private val ENHANCED_WORD_TIME_REGEX = Regex("<\\d{1,3}:\\d{2}(?:\\.\\d{1,3})?>")
        private val ENHANCED_WORD_CAPTURE_REGEX = Regex("<(\\d{1,3}):(\\d{2})(?:\\.(\\d{1,3}))?>\\s*([^<]+)")
        private val WHITESPACE_SPLIT_REGEX = Regex("\\s+")
        private const val MOBILE_USER_AGENT = "SONORA/0.8.1 (Android; Hi-Fi Audio)"

        fun countGraphemeClusters(text: String): Int {
            if (text.isEmpty()) return 0
            val it = BreakIterator.getCharacterInstance()
            it.setText(text)
            var count = 0
            var start = it.first()
            var end = it.next()
            while (end != BreakIterator.DONE) {
                if (text.substring(start, end).isNotBlank()) {
                    count++
                }
                start = end
                end = it.next()
            }
            return count.coerceAtLeast(1)
        }

        private fun parseFracMillis(fracRaw: String): Long = when (fracRaw.length) {
            0 -> 0L
            1 -> (fracRaw.toLongOrNull() ?: 0L) * 100L
            2 -> (fracRaw.toLongOrNull() ?: 0L) * 10L
            else -> fracRaw.take(3).toLongOrNull() ?: 0L
        }

        /**
         * Populates `endTimeMs` and word-level timing windows across sorted lyric lines
         * without splitting Unicode/Sinhala/Hindi/Tamil grapheme clusters mid-word.
         */
        fun populateWordTimings(rawLines: List<SyncedLyricLine>): List<SyncedLyricLine> {
            if (rawLines.isEmpty()) return emptyList()
            val sorted = rawLines.sortedBy { it.timeMs }
            return sorted.mapIndexed { idx, line ->
                val nextStart = sorted.getOrNull(idx + 1)?.timeMs
                val graphemeCount = countGraphemeClusters(line.text)
                val maxEstEnd = line.timeMs + (graphemeCount * 95L).coerceIn(1_800L, 6_500L)
                val cappedEnd = if (nextStart != null && nextStart > line.timeMs) {
                    minOf(nextStart, maxEstEnd)
                } else {
                    maxEstEnd
                }
                val safeEnd = cappedEnd.coerceAtLeast(line.timeMs + 600L)

                // Keep intact Enhanced LRC words if already parsed for this line
                if (line.words.isNotEmpty()) {
                    val fixedWords = line.words.mapIndexed { wIdx, w ->
                        val nextWStart = line.words.getOrNull(wIdx + 1)?.startMs ?: safeEnd
                        w.copy(
                            startMs = w.startMs.coerceIn(line.timeMs, safeEnd),
                            endMs = (if (w.endMs > w.startMs) w.endMs else nextWStart)
                                .coerceIn(w.startMs.coerceIn(line.timeMs, safeEnd) + 60L, maxOf(safeEnd, w.startMs + 80L))
                        )
                    }
                    line.copy(words = fixedWords, endTimeMs = fixedWords.last().endMs.coerceAtLeast(safeEnd))
                } else {
                    val tokens = line.text.trim().split(WHITESPACE_SPLIT_REGEX).filter { it.isNotEmpty() }
                    if (tokens.isEmpty()) {
                        line.copy(words = emptyList(), endTimeMs = safeEnd)
                    } else {
                        val weights = tokens.map { tok -> countGraphemeClusters(tok).toLong().coerceAtLeast(1L) }
                        val totalWeight = weights.sum().coerceAtLeast(1L)
                        val spanMs = (safeEnd - line.timeMs).coerceAtLeast(tokens.size * 80L)
                        var cursor = line.timeMs
                        val computed = tokens.mapIndexed { wIdx, tok ->
                            val wDur = if (wIdx == tokens.lastIndex) {
                                (line.timeMs + spanMs - cursor).coerceAtLeast(60L)
                            } else {
                                ((spanMs * weights[wIdx]) / totalWeight).coerceAtLeast(60L)
                            }
                            val wStart = cursor
                            val wEnd = (wStart + wDur).coerceAtLeast(wStart + 60L)
                            cursor = wEnd
                            SyncedLyricWord(text = tok, startMs = wStart, endMs = wEnd)
                        }
                        line.copy(words = computed, endTimeMs = safeEnd)
                    }
                }
            }
        }

        private val httpClient: OkHttpClient by lazy {
            SonoraHttpClient.withTimeouts(connectSec = 10, readSec = 12, writeSec = 10)
        }

        private val HANGUL_INITIALS = arrayOf(
            "g", "kk", "n", "d", "tt", "r", "m", "b", "pp",
            "s", "ss", "", "j", "jj", "ch", "k", "t", "p", "h"
        )
        private val HANGUL_VOWELS = arrayOf(
            "a", "ae", "ya", "yae", "eo", "e", "yeo", "ye", "o", "wa", "wae",
            "oe", "yo", "u", "wo", "we", "wi", "yu", "eu", "ui", "i"
        )
        private val HANGUL_FINALS = arrayOf(
            "", "k", "k", "ks", "n", "nj", "nh", "t", "l", "lk", "lm", "lb", "ls", "lt", "lp", "lh",
            "m", "p", "ps", "t", "t", "ng", "t", "t", "k", "t", "p", "h"
        )

        private val CYRILLIC_MAP = mapOf(
            'а' to "a", 'б' to "b", 'в' to "v", 'г' to "g", 'д' to "d", 'е' to "e", 'ё' to "yo",
            'ж' to "zh", 'з' to "z", 'и' to "i", 'й' to "y", 'к' to "k", 'л' to "l", 'м' to "m",
            'н' to "n", 'о' to "o", 'п' to "p", 'р' to "r", 'с' to "s", 'т' to "t", 'у' to "u",
            'ф' to "f", 'х' to "kh", 'ц' to "ts", 'ч' to "ch", 'ш' to "sh", 'щ' to "shch",
            'ъ' to "", 'ы' to "y", 'ь' to "", 'э' to "e", 'ю' to "yu", 'я' to "ya"
        )

        private val KANA_MAP = mapOf(
            'あ' to "a", 'い' to "i", 'う' to "u", 'え' to "e", 'お' to "o",
            'か' to "ka", 'き' to "ki", 'く' to "ku", 'け' to "ke", 'こ' to "ko",
            'さ' to "sa", 'し' to "shi", 'す' to "su", 'せ' to "se", 'そ' to "so",
            'た' to "ta", 'ち' to "chi", 'つ' to "tsu", 'て' to "te", 'と' to "to",
            'な' to "na", 'に' to "ni", 'ぬ' to "nu", 'ね' to "ne", 'の' to "no",
            'は' to "ha", 'ひ' to "hi", 'ふ' to "fu", 'へ' to "he", 'ほ' to "ho",
            'ま' to "ma", 'み' to "mi", 'む' to "mu", 'め' to "me", 'も' to "mo",
            'や' to "ya", 'ゆ' to "yu", 'よ' to "yo",
            'ら' to "ra", 'り' to "ri", 'る' to "ru", 'れ' to "re", 'ろ' to "ro",
            'わ' to "wa", 'を' to "wo", 'ん' to "n",
            'が' to "ga", 'ぎ' to "gi", 'ぐ' to "gu", 'げ' to "ge", 'ご' to "go",
            'ざ' to "za", 'じ' to "ji", 'ず' to "zu", 'ぜ' to "ze", 'ぞ' to "zo",
            'だ' to "da", 'ぢ' to "ji", 'づ' to "zu", 'で' to "de", 'ど' to "do",
            'ば' to "ba", 'び' to "bi", 'ぶ' to "bu", 'べ' to "be", 'ぼ' to "bo",
            'ぱ' to "pa", 'ぴ' to "pi", 'ぷ' to "pu", 'ぺ' to "pe", 'ぽ' to "po",
            'ア' to "a", 'イ' to "i", 'ウ' to "u", 'エ' to "e", 'オ' to "o",
            'カ' to "ka", 'キ' to "ki", 'ク' to "ku", 'ケ' to "ke", 'コ' to "ko",
            'サ' to "sa", 'シ' to "shi", 'ス' to "su", 'セ' to "se", 'ソ' to "so",
            'タ' to "ta", 'チ' to "chi", 'ツ' to "tsu", 'テ' to "te", 'ト' to "to",
            'ナ' to "na", 'ニ' to "ni", 'ヌ' to "nu", 'ネ' to "ne", 'ノ' to "no",
            'ハ' to "ha", 'ヒ' to "hi", 'フ' to "fu", 'ヘ' to "he", 'ホ' to "ho",
            'マ' to "ma", 'ミ' to "mi", 'ム' to "mu", 'メ' to "me", 'モ' to "mo",
            'ヤ' to "ya", 'ユ' to "yu", 'ヨ' to "yo",
            'ラ' to "ra", 'リ' to "ri", 'ル' to "ru", 'レ' to "re", 'ロ' to "ro",
            'ワ' to "wa", 'ヲ' to "wo", 'ン' to "n", 'ー' to "-"
        )

        fun containsNonLatinScript(text: String): Boolean {
            return text.any { ch ->
                ch.code > 0x024F && ch != '♪' && ch != '’' && ch != '‘' && ch != '“' && ch != '”' && ch != '—' && ch != '–' && ch != '…'
            }
        }

        fun transliterateLine(text: String): String? {
            if (!containsNonLatinScript(text)) return null
            val out = StringBuilder()
            for (ch in text) {
                val code = ch.code
                when {
                    code in 0xAC00..0xD7A3 -> {
                        val sIndex = code - 0xAC00
                        val l = sIndex / 588
                        val v = (sIndex % 588) / 28
                        val t = sIndex % 28
                        out.append(HANGUL_INITIALS[l]).append(HANGUL_VOWELS[v]).append(HANGUL_FINALS[t])
                    }
                    KANA_MAP.containsKey(ch) -> out.append(KANA_MAP[ch])
                    CYRILLIC_MAP.containsKey(ch.lowercaseChar()) -> {
                        val r = CYRILLIC_MAP[ch.lowercaseChar()] ?: ""
                        out.append(if (ch.isUpperCase()) r.replaceFirstChar { it.uppercase() } else r)
                    }
                    else -> out.append(ch)
                }
            }
            val result = out.toString().trim()
            return if (result.isNotEmpty() && result != text.trim()) result else null
        }

        fun buildTranslatedLrc(lines: List<SyncedLyricLine>): String? {
            var hasAny = false
            val sb = StringBuilder()
            for (line in lines) {
                val tr = line.transliteration ?: transliterateLine(line.text) ?: continue
                hasAny = true
                val mins = line.timeMs / 60_000L
                val secs = (line.timeMs % 60_000L) / 1000L
                val cs = (line.timeMs % 1000L) / 10L
                sb.append("[%02d:%02d.%02d]%s\n".format(mins, secs, cs, tr))
            }
            return if (hasAny) sb.toString().trimEnd() else null
        }
    }

    private val _lyricsState = MutableStateFlow(LyricsState())
    val lyricsState: StateFlow<LyricsState> = _lyricsState.asStateFlow()

    suspend fun loadLyrics(
        trackName: String,
        artistName: String,
        durationMs: Long,
        forceRefresh: Boolean = false,
        albumName: String = "",
        videoId: String? = null
    ): LyricsState = withContext(Dispatchers.IO) {
        val cleanTitle = cleanQueryTerm(trackName)
        val cleanArtist = cleanQueryTerm(artistName)
        val cleanAlbum = cleanAlbumTerm(albumName)
        val key = "${cleanTitle.lowercase()}::${cleanArtist.lowercase()}"

        if (cleanTitle.isBlank()) {
            val empty = LyricsState(trackKey = key)
            _lyricsState.value = empty
            return@withContext empty
        }

        // 1) Check Room DB cache first so lyrics work 100% offline
        val dao = context?.let { runCatching { SonoraDatabase.getInstance(it).lyricsDao() }.getOrNull() }
        if (!forceRefresh && dao != null) {
            runCatching { dao.getByKey(key) }.getOrNull()?.let { cached ->
                val parsed = if (!cached.syncedLrc.isNullOrBlank()) {
                    parseLrc(cached.syncedLrc).map { line ->
                        line.copy(transliteration = transliterateLine(line.text))
                    }
                } else {
                    emptyList()
                }
                val fromDb = LyricsState(
                    trackKey = key,
                    lines = parsed,
                    rawSyncedLrc = cached.syncedLrc,
                    plainLyrics = cached.plainLyrics,
                    translatedLrc = cached.translatedLrc ?: buildTranslatedLrc(parsed),
                    activeLineIndex = if (parsed.isNotEmpty()) 0 else -1,
                    activeLineText = parsed.firstOrNull()?.text,
                    isInstrumental = cached.isInstrumental,
                    source = cached.source,
                    fromCache = true
                )
                _lyricsState.value = fromDb
                return@withContext fromDb
            }
        }

        // 2) Fetch from LRCLIB via OkHttp (/api/get with album -> /api/search preferring synced ±12s)
        val durationSec = (durationMs / 1000L).toInt().coerceAtLeast(0)
        val exactJson = fetchExactLrclib(cleanTitle, cleanArtist, cleanAlbum, durationSec)
        val payload = exactJson?.takeIf { it.optString("syncedLyrics", "").isNotBlank() && it.optString("syncedLyrics") != "null" }
            ?: fetchSearchLrclib(cleanTitle, cleanArtist, durationSec)
            ?: exactJson

        val syncedRawFromLrclib = payload?.optString("syncedLyrics", "")?.takeIf { it.isNotBlank() && it != "null" }
        val plainRawFromLrclib = payload?.optString("plainLyrics", "")?.takeIf { it.isNotBlank() && it != "null" }
        val instrumental = payload?.optBoolean("instrumental", false) ?: false

        // 2.5) If LRCLIB has no synced lyrics (common for Sinhala / regional tracks), try YouTube captions BEFORE plain fallback
        if (syncedRawFromLrclib == null && !instrumental) {
            val ytLines = fetchYouTubeCaptionsFallback(cleanTitle, cleanArtist, videoId)
            if (ytLines.isNotEmpty()) {
                val lrcStr = buildLrcFromLines(ytLines)
                val translitLrc = buildTranslatedLrc(ytLines)
                val ytPlain = plainRawFromLrclib ?: ytLines.joinToString("\n") { it.text }
                if (dao != null) {
                    runCatching {
                        dao.upsert(
                            CachedLyricsEntity(
                                trackKey = key,
                                trackTitle = cleanTitle,
                                artistName = cleanArtist,
                                syncedLrc = lrcStr,
                                plainLyrics = ytPlain,
                                translatedLrc = translitLrc,
                                isInstrumental = false,
                                source = "youtube-captions",
                                cachedAtMs = System.currentTimeMillis()
                            )
                        )
                    }
                }
                val ytState = LyricsState(
                    trackKey = key,
                    lines = ytLines,
                    rawSyncedLrc = lrcStr,
                    plainLyrics = ytPlain,
                    translatedLrc = translitLrc,
                    activeLineIndex = 0,
                    activeLineText = ytLines.first().text,
                    isInstrumental = false,
                    source = "youtube-captions",
                    fromCache = false
                )
                _lyricsState.value = ytState
                return@withContext ytState
            }
        }

        if (payload == null) {
            val notFound = LyricsState(trackKey = key)
            _lyricsState.value = notFound
            return@withContext notFound
        }

        val syncedRaw = syncedRawFromLrclib
        val plainRaw = plainRawFromLrclib
        val parsed = if (syncedRaw != null) {
            parseLrc(syncedRaw).map { line ->
                line.copy(transliteration = transliterateLine(line.text))
            }
        } else {
            emptyList()
        }
        val translatedLrc = buildTranslatedLrc(parsed)

        // 3) Persist to Room DB for offline availability (preserving raw Enhanced LRC tags)
        if (dao != null && (syncedRaw != null || plainRaw != null || instrumental)) {
            runCatching {
                dao.upsert(
                    CachedLyricsEntity(
                        trackKey = key,
                        trackTitle = cleanTitle,
                        artistName = cleanArtist,
                        syncedLrc = syncedRaw,
                        plainLyrics = plainRaw,
                        translatedLrc = translatedLrc,
                        isInstrumental = instrumental,
                        source = "lrclib",
                        cachedAtMs = System.currentTimeMillis()
                    )
                )
            }
        }

        val next = LyricsState(
            trackKey = key,
            lines = parsed,
            rawSyncedLrc = syncedRaw,
            plainLyrics = plainRaw,
            translatedLrc = translatedLrc,
            activeLineIndex = if (parsed.isNotEmpty()) 0 else -1,
            activeLineText = parsed.firstOrNull()?.text,
            isInstrumental = instrumental,
            source = "lrclib",
            fromCache = false
        )
        _lyricsState.value = next
        next
    }

    private suspend fun fetchYouTubeCaptionsFallback(
        title: String,
        artist: String,
        videoId: String?
    ): List<SyncedLyricLine> = withContext(Dispatchers.IO) {
        try {
            OnDeviceYouTubeExtractor.ensureInitialized()
            val vid = videoId?.takeIf { it.matches(Regex("^[A-Za-z0-9_-]{11}$")) }
                ?: run {
                    val search = org.schabi.newpipe.extractor.ServiceList.YouTube.getSearchExtractor("$title $artist".trim())
                    search.fetchPage()
                    val firstUrl = search.initialPage.items
                        .filterIsInstance<org.schabi.newpipe.extractor.stream.StreamInfoItem>()
                        .firstOrNull()?.url.orEmpty()
                    Regex("(?:[?&]v=|youtu\\.be/)([A-Za-z0-9_-]{11})").find(firstUrl)?.groupValues?.getOrNull(1)
                }
                ?: return@withContext emptyList()

            val info = SonoraRecommendationEngine.getCachedStreamInfo(vid)
                ?: run {
                    val fetched = OnDeviceYouTubeExtractor.newPipeSemaphore.withPermit {
                        StreamInfo.getInfo(ServiceList.YouTube, "https://www.youtube.com/watch?v=$vid")
                    }
                    SonoraRecommendationEngine.cacheStreamInfo(vid, fetched)
                    fetched
                }

            val subs = info.subtitles ?: return@withContext emptyList()
            if (subs.isEmpty()) return@withContext emptyList()
            val preferNativeScript = containsNonLatinScript(title)
            val chosen = if (preferNativeScript) {
                subs.firstOrNull { !it.isAutoGenerated && !it.languageTag.startsWith("en", true) }
                    ?: subs.firstOrNull { !it.isAutoGenerated }
                    ?: subs.firstOrNull { !it.languageTag.startsWith("en", true) }
                    ?: subs.first()
            } else {
                subs.firstOrNull { !it.isAutoGenerated && it.languageTag.startsWith("en", true) }
                    ?: subs.firstOrNull { !it.isAutoGenerated }
                    ?: subs.firstOrNull { it.languageTag.startsWith("en", true) }
                    ?: subs.first()
            }

            val url = chosen.content ?: return@withContext emptyList()
            val body = httpGet(url) ?: return@withContext emptyList()
            val ext = chosen.extension?.lowercase().orEmpty()
            val rawLines = when {
                ext.contains("vtt") || body.trimStart().startsWith("WEBVTT") -> parseVttCaptions(body)
                else -> parseXmlCaptions(body)
            }
            populateWordTimings(rawLines.map { it.copy(transliteration = transliterateLine(it.text)) })
        } catch (_: Throwable) {
            emptyList()
        }
    }

    private fun parseVttCaptions(vtt: String): List<SyncedLyricLine> {
        val timeRegex = Regex("(?:(\\d{1,2}):)?(\\d{2}):(\\d{2})\\.(\\d{3})\\s*-->")
        val lines = mutableListOf<SyncedLyricLine>()
        var currentMs = -1L
        val buffer = StringBuilder()
        fun flush() {
            if (currentMs >= 0L && buffer.isNotEmpty()) {
                val clean = buffer.toString()
                    .replace(Regex("<[^>]+>"), "")
                    .replace("&amp;", "&")
                    .replace("&quot;", "\"")
                    .replace("&#39;", "'")
                    .replace(Regex("\\s+"), " ")
                    .trim()
                if (clean.isNotEmpty() && lines.lastOrNull()?.text != clean) {
                    lines.add(SyncedLyricLine(currentMs, clean))
                }
            }
            buffer.clear()
        }
        for (raw in vtt.lineSequence()) {
            val trimmed = raw.trim()
            val m = timeRegex.find(trimmed)
            if (m != null) {
                flush()
                val h = m.groupValues[1].toLongOrNull() ?: 0L
                val min = m.groupValues[2].toLongOrNull() ?: 0L
                val s = m.groupValues[3].toLongOrNull() ?: 0L
                val ms = m.groupValues[4].toLongOrNull() ?: 0L
                currentMs = h * 3_600_000L + min * 60_000L + s * 1_000L + ms
            } else if (trimmed.isEmpty()) {
                flush()
                currentMs = -1L
            } else if (currentMs >= 0L && !trimmed.startsWith("WEBVTT") && !trimmed.matches(Regex("^\\d+$"))) {
                if (buffer.isNotEmpty()) buffer.append(' ')
                buffer.append(trimmed)
            }
        }
        flush()
        return lines
    }

    private fun parseXmlCaptions(xml: String): List<SyncedLyricLine> {
        val out = mutableListOf<SyncedLyricLine>()
        val tagRegex = Regex("""<text[^>]*start="([0-9.]+)"[^>]*>([\s\S]*?)</text>""", RegexOption.IGNORE_CASE)
        for (m in tagRegex.findAll(xml)) {
            val startMs = ((m.groupValues[1].toDoubleOrNull() ?: continue) * 1000.0).toLong()
            val text = m.groupValues[2]
                .replace(Regex("<[^>]+>"), "")
                .replace("&amp;", "&")
                .replace("&quot;", "\"")
                .replace("&#39;", "'")
                .replace(Regex("\\s+"), " ")
                .trim()
            if (text.isNotEmpty() && out.lastOrNull()?.text != text) {
                out.add(SyncedLyricLine(startMs, text))
            }
        }
        return out
    }

    private fun buildLrcFromLines(lines: List<SyncedLyricLine>): String =
        lines.joinToString("\n") { line ->
            val mins = line.timeMs / 60_000L
            val secs = (line.timeMs % 60_000L) / 1000L
            val cs = (line.timeMs % 1000L) / 10L
            "[%02d:%02d.%02d]%s".format(mins, secs, cs, line.text)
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
            val bodyNoBrackets = rawLine.replace(LRC_TIME_REGEX, "").trim()
            val lyricText = bodyNoBrackets
                .replace(ENHANCED_WORD_TIME_REGEX, "")
                .replace(WHITESPACE_SPLIT_REGEX, " ")
                .trim()
            if (lyricText.isEmpty()) continue

            val enhancedMatches = ENHANCED_WORD_CAPTURE_REGEX.findAll(bodyNoBrackets).toList()
            val parsedWords = if (enhancedMatches.isNotEmpty()) {
                val built = mutableListOf<SyncedLyricWord>()
                for (em in enhancedMatches) {
                    val wm = em.groupValues[1].toLongOrNull() ?: 0L
                    val ws = em.groupValues[2].toLongOrNull() ?: 0L
                    val wf = parseFracMillis(em.groupValues[3])
                    val wStart = wm * 60_000L + ws * 1_000L + wf
                    val rawChunk = em.groupValues[4].replace(WHITESPACE_SPLIT_REGEX, " ").trim()
                    if (rawChunk.isNotEmpty()) {
                        // Split chunk by whitespace only if multiple words share one tag
                        val subWords = rawChunk.split(WHITESPACE_SPLIT_REGEX).filter { it.isNotEmpty() }
                        for (sw in subWords) {
                            built.add(SyncedLyricWord(text = sw, startMs = wStart, endMs = 0L))
                        }
                    }
                }
                built
            } else {
                emptyList()
            }

            for (m in matches) {
                val mins = m.groupValues[1].toLongOrNull() ?: 0L
                val secs = m.groupValues[2].toLongOrNull() ?: 0L
                val millis = parseFracMillis(m.groupValues[3])
                val timestampMs = mins * 60_000L + secs * 1_000L + millis
                out.add(SyncedLyricLine(timeMs = timestampMs, text = lyricText, words = parsedWords))
            }
        }
        return populateWordTimings(out)
    }

    private fun cleanQueryTerm(raw: String): String {
        return raw
            .replace(
                Regex(
                    "\\s*[\\[(](?:feat\\.?|ft\\.?|featuring|explicit|clean|remaster(?:ed)?|deluxe|bonus|official|30s preview|remix|audio|video|hd|4k)[^\\])]*[\\])]",
                    RegexOption.IGNORE_CASE
                ),
                ""
            )
            .replace(Regex("\\s+(?:feat\\.?|ft\\.?|featuring)\\s+.+$", RegexOption.IGNORE_CASE), "")
            .replace(Regex("\\s*-\\s*(?:radio edit|remaster(?:ed)?(?:\\s*\\d{4})?|explicit|clean|single version|album version)$", RegexOption.IGNORE_CASE), "")
            .replace(Regex("\\s*-\\s*Topic$", RegexOption.IGNORE_CASE), "")
            .replace(Regex("\\s+"), " ")
            .trim()
    }

    private fun cleanAlbumTerm(raw: String): String {
        val cleaned = cleanQueryTerm(raw)
        if (cleaned.isBlank()) return ""
        val lower = cleaned.lowercase()
        return if (lower == "single" || lower == "unknown album" || lower.startsWith("audius") || lower.startsWith("youtube")) "" else cleaned
    }

    private fun fetchExactLrclib(title: String, artist: String, album: String, durationSec: Int): JSONObject? {
        val qs = buildString {
            append("track_name=").append(URLEncoder.encode(title, "UTF-8"))
            if (artist.isNotBlank()) {
                append("&artist_name=").append(URLEncoder.encode(artist, "UTF-8"))
            }
            if (album.isNotBlank()) {
                append("&album_name=").append(URLEncoder.encode(album, "UTF-8"))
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
                val hasSynced = obj.optString("syncedLyrics", "").let { it.isNotBlank() && it != "null" }
                val hasPlain = obj.optString("plainLyrics", "").let { it.isNotBlank() && it != "null" }
                if (!hasSynced && !hasPlain) continue
                var score = if (hasSynced) 80 else 15
                val d = obj.optInt("duration", 0)
                if (durationSec > 0 && d > 0) {
                    val diff = abs(d - durationSec)
                    score += if (diff <= 12) (40 - diff * 2) else -(diff * 2)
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
        return try {
            val req = Request.Builder()
                .url(urlStr)
                .get()
                .header("User-Agent", MOBILE_USER_AGENT)
                .header("Accept", "application/json")
                .build()
            httpClient.newCall(req).execute().use { resp ->
                if (resp.isSuccessful) resp.body?.string() else null
            }
        } catch (_: Throwable) {
            null
        }
    }
}
