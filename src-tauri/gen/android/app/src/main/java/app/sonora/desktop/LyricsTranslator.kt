package app.sonora.desktop

import android.content.Context
import android.util.Log
import app.sonora.desktop.db.LyricsTranslationEntity
import app.sonora.desktop.db.SonoraDatabase
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

data class LyricsTranslationResult(
    val ok: Boolean,
    val canonicalId: String,
    val targetLang: String,
    val translations: List<String>,
    val pronunciations: List<String>,
    val fromCache: Boolean,
    val error: String? = null
)

/**
 * Native Kotlin Lyrics Translation Service backed by Room (`lyrics_translations`)
 * and Google Translate's lightweight public GTX endpoint with 1:1 line alignment
 * for both translated lines (`dt=t`) and romanized pronunciations (`dt=rm`).
 */
object LyricsTranslator {
    private const val TAG = "SonoraLyricsTranslator"
    private const val MAX_LINES_PER_CHUNK = 15
    private const val MAX_CHARS_PER_CHUNK = 1400

    private val client = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(12, TimeUnit.SECONDS)
        .followRedirects(true)
        .build()

    suspend fun translateLines(
        context: Context,
        canonicalId: String,
        targetLang: String,
        lines: List<String>
    ): LyricsTranslationResult = withContext(Dispatchers.IO) {
        val cleanId = canonicalId.trim()
        val lang = targetLang.trim().lowercase().ifEmpty { "en" }
        val cacheKey = "$cleanId:$lang"

        if (cleanId.isEmpty() || lines.isEmpty()) {
            return@withContext LyricsTranslationResult(
                ok = false,
                canonicalId = cleanId,
                targetLang = lang,
                translations = emptyList(),
                pronunciations = emptyList(),
                fromCache = false,
                error = "No lyrics lines to translate"
            )
        }

        val dao = runCatching { SonoraDatabase.getInstance(context.applicationContext).lyricsTranslationDao() }.getOrNull()
        val cached = runCatching { dao?.getByKey(cacheKey) }.getOrNull()
        if (cached != null) {
            val cachedTr = jsonArrayToList(cached.translationsJson)
            val cachedPr = jsonArrayToList(cached.pronunciationsJson)
            if (cachedTr.size == lines.size) {
                return@withContext LyricsTranslationResult(
                    ok = true,
                    canonicalId = cleanId,
                    targetLang = lang,
                    translations = cachedTr,
                    pronunciations = if (cachedPr.size == lines.size) cachedPr else List(lines.size) { "" },
                    fromCache = true
                )
            }
        }

        val outTranslations = MutableList(lines.size) { "" }
        val outPronunciations = MutableList(lines.size) { "" }

        // Collect non-empty indices to preserve instrumental / blank lines cleanly
        val nonEmptyIndices = mutableListOf<Int>()
        for (i in lines.indices) {
            val t = lines[i].trim()
            if (t.isNotEmpty() && t != "♪" && t != "•••") {
                nonEmptyIndices.add(i)
            }
        }

        if (nonEmptyIndices.isEmpty()) {
            return@withContext LyricsTranslationResult(
                ok = true,
                canonicalId = cleanId,
                targetLang = lang,
                translations = outTranslations,
                pronunciations = outPronunciations,
                fromCache = false
            )
        }

        try {
            var cursor = 0
            while (cursor < nonEmptyIndices.size) {
                val batchIndices = mutableListOf<Int>()
                var charCount = 0
                while (cursor < nonEmptyIndices.size && batchIndices.size < MAX_LINES_PER_CHUNK) {
                    val lineIdx = nonEmptyIndices[cursor]
                    val lineText = lines[lineIdx].trim()
                    val added = lineText.length + if (batchIndices.isEmpty()) 0 else 1
                    if (batchIndices.isNotEmpty() && charCount + added > MAX_CHARS_PER_CHUNK) {
                        break
                    }
                    batchIndices.add(lineIdx)
                    charCount += added
                    cursor++
                }

                val joined = batchIndices.joinToString("\n") { lines[it].trim().replace('\n', ' ') }
                val (batchTr, batchPr) = fetchTranslateChunk(joined, lang)
                val trSplit = batchTr.split('\n')
                val prSplit = if (batchPr.isNotBlank()) batchPr.split('\n') else emptyList()

                for (j in batchIndices.indices) {
                    val targetIdx = batchIndices[j]
                    outTranslations[targetIdx] = trSplit.getOrNull(j)?.trim() ?: ""
                    outPronunciations[targetIdx] = prSplit.getOrNull(j)?.trim() ?: ""
                }
            }

            runCatching {
                dao?.upsert(
                    LyricsTranslationEntity(
                        cacheKey = cacheKey,
                        canonicalId = cleanId,
                        targetLang = lang,
                        translationsJson = listToJsonArray(outTranslations),
                        pronunciationsJson = listToJsonArray(outPronunciations),
                        updatedAt = System.currentTimeMillis()
                    )
                )
            }

            LyricsTranslationResult(
                ok = true,
                canonicalId = cleanId,
                targetLang = lang,
                translations = outTranslations,
                pronunciations = outPronunciations,
                fromCache = false
            )
        } catch (err: Throwable) {
            Log.w(TAG, "Translation failed for $cacheKey: ${err.localizedMessage}")
            LyricsTranslationResult(
                ok = false,
                canonicalId = cleanId,
                targetLang = lang,
                translations = emptyList(),
                pronunciations = emptyList(),
                fromCache = false,
                error = err.localizedMessage ?: "Translation unavailable"
            )
        }
    }

    private fun fetchTranslateChunk(queryText: String, targetLang: String): Pair<String, String> {
        val encoded = URLEncoder.encode(queryText, "UTF-8")
        val url = "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=$targetLang&dt=t&dt=rm&q=$encoded"
        val req = Request.Builder()
            .url(url)
            .header("User-Agent", "Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36")
            .header("Accept", "application/json")
            .build()

        client.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) {
                throw IllegalStateException("HTTP ${resp.code}")
            }
            val body = resp.body?.string() ?: throw IllegalStateException("Empty response")
            val root = JSONArray(body)
            val segments = root.optJSONArray(0) ?: return Pair("", "")
            val trBuilder = StringBuilder()
            val rmBuilder = StringBuilder()

            for (i in 0 until segments.length()) {
                val seg = segments.optJSONArray(i) ?: continue
                val seg0 = if (!seg.isNull(0)) seg.optString(0, "") else ""
                val seg1 = if (!seg.isNull(1)) seg.optString(1, "") else ""
                val seg2 = if (seg.length() > 2 && !seg.isNull(2)) seg.optString(2, "") else ""
                val seg3 = if (seg.length() > 3 && !seg.isNull(3)) seg.optString(3, "") else ""

                if (seg0.isNotEmpty() && seg1.isNotEmpty()) {
                    trBuilder.append(seg0)
                } else if (seg0.isEmpty() && seg1.isEmpty()) {
                    if (seg3.isNotEmpty()) {
                        rmBuilder.append(seg3)
                    } else if (seg2.isNotEmpty()) {
                        rmBuilder.append(seg2)
                    }
                }
            }
            return Pair(trBuilder.toString(), rmBuilder.toString())
        }
    }

    private fun listToJsonArray(items: List<String>): String {
        val arr = JSONArray()
        for (item in items) arr.put(item)
        return arr.toString()
    }

    private fun jsonArrayToList(raw: String): List<String> {
        return try {
            val arr = JSONArray(raw)
            List(arr.length()) { idx -> arr.optString(idx, "") }
        } catch (_: Throwable) {
            emptyList()
        }
    }
}
