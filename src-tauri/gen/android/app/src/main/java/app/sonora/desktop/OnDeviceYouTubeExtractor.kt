package app.sonora.desktop

import android.util.Log
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request as OkHttpRequest
import okhttp3.RequestBody.Companion.toRequestBody
import org.schabi.newpipe.extractor.MediaFormat
import org.schabi.newpipe.extractor.NewPipe
import org.schabi.newpipe.extractor.ServiceList
import org.schabi.newpipe.extractor.downloader.Downloader
import org.schabi.newpipe.extractor.downloader.Request as NpRequest
import org.schabi.newpipe.extractor.downloader.Response as NpResponse
import org.schabi.newpipe.extractor.exceptions.ReCaptchaException
import org.schabi.newpipe.extractor.localization.Localization
import org.schabi.newpipe.extractor.stream.StreamInfo
import org.schabi.newpipe.extractor.stream.StreamInfoItem
import java.io.IOException
import java.util.concurrent.TimeUnit

/**
 * On-device YouTube audio extractor powered by NewPipeExtractor (v0.27.2) + OkHttp.
 * Uses a single shared desktop User-Agent across both Downloader requests and ExoPlayer
 * HTTP playback so signed googlevideo URLs validate consistently.
 */
object OnDeviceYouTubeExtractor {
    const val TAG = "SonoraExtractor"
    /** Cap concurrent NewPipeExtractor fetches to avoid cold-start CPU/network stalls. */
    internal val newPipeSemaphore = Semaphore(permits = 2)
    const val DESKTOP_USER_AGENT =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0"
    const val SELF_TEST_VIDEO_URL = "https://www.youtube.com/watch?v=z5y8Clp_TdE"

    @Volatile
    private var initialized = false
    private val initLock = Any()

    private val httpClient: OkHttpClient
        get() = SonoraHttpClient.shared

    private class SonoraNewPipeDownloader : Downloader() {
        @Throws(IOException::class, ReCaptchaException::class)
        override fun execute(request: NpRequest): NpResponse {
            val method = request.httpMethod()
            val url = request.url()
            val dataToSend = request.dataToSend()

            val body = when {
                dataToSend != null -> dataToSend.toRequestBody(null)
                method.equals("POST", ignoreCase = true) -> ByteArray(0).toRequestBody(null)
                else -> null
            }

            val builder = OkHttpRequest.Builder()
                .url(url)
                .method(method, body)

            var hasUserAgent = false
            for ((headerName, values) in request.headers()) {
                if (headerName.equals("User-Agent", ignoreCase = true)) {
                    hasUserAgent = true
                }
                for (headerValue in values) {
                    builder.addHeader(headerName, headerValue)
                }
            }
            if (!hasUserAgent) {
                builder.addHeader("User-Agent", DESKTOP_USER_AGENT)
            }

            httpClient.newCall(builder.build()).execute().use { response ->
                val responseCode = response.code
                val responseMessage = response.message
                val responseHeaders = response.headers.toMultimap()
                val responseBody = response.body?.string()
                val latestUrl = response.request.url.toString()

                if (responseCode == 429) {
                    throw ReCaptchaException("reCaptcha Challenge requested (HTTP 429)", url)
                }

                return NpResponse(
                    responseCode,
                    responseMessage,
                    responseHeaders,
                    responseBody,
                    latestUrl
                )
            }
        }
    }

    fun ensureInitialized() {
        if (initialized) return
        synchronized(initLock) {
            if (initialized) return
            try {
                NewPipe.init(SonoraNewPipeDownloader(), Localization.DEFAULT)
                initialized = true
                Log.i(TAG, "NewPipeExtractor initialized with desktop UA")
            } catch (err: Throwable) {
                Log.e(TAG, "NewPipeExtractor init failed", err)
                throw err
            }
        }
    }

    data class SelfTestResult(
        val ok: Boolean,
        val activeMode: String,
        val newPipeStatus: String,
        val audioStreamCount: Int,
        val hasHls: Boolean,
        val topMimeType: String?,
        val topBitrateKbps: Int?,
        val httpProbeStatus: Int?,
        val error: String?
    )

    private fun formatThrowable(err: Throwable): String {
        val cls = err.javaClass.simpleName.ifBlank { err.javaClass.name }
        val msg = err.localizedMessage?.trim().orEmpty()
        return if (msg.isNotEmpty()) "$cls: $msg" else cls
    }

    private fun extractVideoId(url: String): String {
        val regex = Regex("(?:[?&]v=|youtu\\.be/|/shorts/|/live/)([A-Za-z0-9_-]{11})")
        return regex.find(url)?.groupValues?.getOrNull(1) ?: url.trim()
    }

    private fun collectPlayableStreams(
        info: StreamInfo,
        codecPref: String = RemoteServerPrefs.CODEC_OPUS
    ): List<AudioStream> {
        val result = mutableListOf<AudioStream>()
        val seen = mutableSetOf<String>()

        fun pushUnique(stream: AudioStream) {
            val u = stream.url.trim()
            if (u.isEmpty() || !u.startsWith("http")) return
            if (seen.add(u)) result.add(stream.copy(url = u))
        }

        val audioStreams = info.audioStreams ?: emptyList()

        // Priority 1 (default): Opus 48 kHz (itag 774 256kbps -> itag 251 ~128-160kbps VBR -> other Opus)
        val opus = audioStreams
            .filter {
                it.isUrl && it.content.isNotBlank() && (
                    it.format == MediaFormat.WEBMA_OPUS ||
                        it.format?.mimeType?.contains("opus", true) == true ||
                        it.format?.mimeType?.contains("webm", true) == true
                    )
            }
            .sortedWith(
                compareByDescending<org.schabi.newpipe.extractor.stream.AudioStream> {
                    when {
                        it.itag == 774 || it.averageBitrate >= 200 -> 3
                        it.itag == 251 || it.averageBitrate in 120..199 -> 2
                        else -> 1
                    }
                }.thenByDescending { it.averageBitrate }
            )

        // Priority 2: M4A / AAC (itag 141 256kbps -> itag 140 128kbps -> other M4A)
        val m4a = audioStreams
            .filter {
                it.isUrl && it.content.isNotBlank() && (
                    it.format == MediaFormat.M4A ||
                        it.format?.mimeType?.contains("mp4", true) == true ||
                        it.format?.mimeType?.contains("aac", true) == true
                    )
            }
            .sortedWith(
                compareByDescending<org.schabi.newpipe.extractor.stream.AudioStream> {
                    when {
                        it.itag == 141 || it.averageBitrate >= 200 -> 3
                        it.itag == 140 || it.averageBitrate in 120..199 -> 2
                        else -> 1
                    }
                }.thenByDescending { it.averageBitrate }
            )

        val otherAudio = audioStreams
            .filter { it.isUrl && it.content.isNotBlank() && it !in opus && it !in m4a }
            .sortedByDescending { it.averageBitrate }

        val orderedAudio = if (codecPref == RemoteServerPrefs.CODEC_AAC) {
            m4a + opus + otherAudio
        } else {
            opus + m4a + otherAudio
        }

        for (s in orderedAudio) {
            val isOpus = s in opus
            val isM4a = s in m4a
            val mime = s.format?.mimeType ?: when {
                isOpus -> "audio/webm"
                isM4a -> "audio/mp4"
                else -> "audio/mp4"
            }
            val defaultRate = when {
                isOpus -> 48_000
                isM4a -> 44_100
                else -> null
            }
            val tag = when {
                isOpus -> "OnDevice-Opus"
                isM4a -> "OnDevice-AAC"
                else -> "OnDevice-Audio"
            }
            val loudness = try {
                // NewPipeExtractor StreamInfo exposes loudnessDb optionally via reflection/accessor when present
                val m = info.javaClass.methods.firstOrNull { it.name == "getLoudnessDb" && it.parameterCount == 0 }
                (m?.invoke(info) as? Number)?.toFloat()
            } catch (_: Throwable) {
                null
            }
            pushUnique(
                AudioStream(
                    url = s.content,
                    mimeType = mime,
                    bitrateKbps = s.averageBitrate.takeIf { it > 0 },
                    sampleRateHz = defaultRate,
                    loudnessDb = loudness,
                    sourceTag = tag
                )
            )
        }

        // Priority 3: HLS manifest fallback (played via media3-exoplayer-hls DefaultMediaSourceFactory)
        val hlsUrl = info.hlsUrl?.trim().orEmpty()
        if (hlsUrl.startsWith("http")) {
            pushUnique(
                AudioStream(
                    url = hlsUrl,
                    mimeType = "application/x-mpegURL",
                    bitrateKbps = null,
                    sampleRateHz = null,
                    sourceTag = "OnDevice-HLS"
                )
            )
        }

        // Priority 4: Progressive muxed MP4 fallback (!isVideoOnly) strictly as last resort
        val muxed = (info.videoStreams ?: emptyList())
            .filter { !it.isVideoOnly && it.isUrl && it.content.isNotBlank() }
            .sortedByDescending { it.height }
        for (v in muxed) {
            pushUnique(
                AudioStream(
                    url = v.content,
                    mimeType = v.format?.mimeType ?: "video/mp4",
                    bitrateKbps = null,
                    sampleRateHz = null,
                    sourceTag = "OnDevice-Muxed"
                )
            )
        }

        return result
    }

    suspend fun searchAndResolveOfficialTrack(
        title: String,
        artist: String,
        durationMs: Long,
        excludeIds: Set<String> = emptySet(),
        codecPref: String = RemoteServerPrefs.CODEC_OPUS,
        requestId: String = ""
    ): Result<ResolvedOfficialTrack> = withContext(Dispatchers.IO) {
        try {
            ensureInitialized()
        } catch (err: Throwable) {
            PlaybackLogBuffer.log(
                source = "OnDevice-Init",
                requestId = requestId,
                errorCode = err.javaClass.simpleName,
                message = formatThrowable(err)
            )
            return@withContext Result.failure(IOException(formatThrowable(err), err))
        }

        val cleanTitle = RemoteAudioSourceRepository.sanitizeCatalogTitle(title)
        val primaryArtist = RemoteAudioSourceRepository.extractPrimaryArtist(artist)
        val pass1Query = "$cleanTitle $primaryArtist official audio".trim()
        val pass2Query = "$cleanTitle $primaryArtist".trim()
        val triedIds = excludeIds.toMutableSet()
        val errors = mutableListOf<String>()
        var candidatesTried = 0

        val maxCandidates = 3
        for ((q, broadFallback) in listOf(pass1Query to false, pass2Query to true)) {
            if (candidatesTried >= maxCandidates) break
            val items: List<StreamInfoItem> = try {
                val extractor = ServiceList.YouTube.getSearchExtractor(q)
                extractor.fetchPage()
                extractor.initialPage.items.filterIsInstance<StreamInfoItem>()
            } catch (err: Throwable) {
                val formatted = formatThrowable(err)
                Log.e("SonoraPlayback", "On-device search failed for '$q': $formatted", err)
                errors.add("Search '$q' → $formatted")
                continue
            }

            if (items.isEmpty()) {
                errors.add("Search '$q' returned 0 items")
                continue
            }

            val ranked = items
                .filter { it.url.isNotBlank() && !triedIds.contains(extractVideoId(it.url)) }
                .map { item ->
                    val durMs = if (item.duration > 0) item.duration * 1000L else 0L
                    item to RemoteAudioSourceRepository.scoreOfficialAudioCandidate(
                        candidateTitle = item.name.orEmpty(),
                        candidateChannel = item.uploaderName.orEmpty(),
                        candidateDurationMs = durMs,
                        officialTitle = title,
                        officialArtist = artist,
                        officialDurationMs = durationMs,
                        broadFallback = broadFallback
                    )
                }
                .filter { it.second != Int.MIN_VALUE }
                .sortedByDescending { it.second }
                .map { it.first }

            if (ranked.isEmpty()) {
                val sample = items.take(3).joinToString(" | ") { "${it.name} (${it.duration}s)" }
                errors.add("Filtered out ${items.size} items for '$q' [$sample]")
                continue
            }

            val perPassLimit = (maxCandidates - candidatesTried).coerceAtLeast(1)
            for (item in ranked.take(perPassLimit)) {
                val videoId = extractVideoId(item.url)
                if (!triedIds.add(videoId)) continue
                candidatesTried += 1
                try {
                    val info = newPipeSemaphore.withPermit { StreamInfo.getInfo(ServiceList.YouTube, item.url) }
                    SonoraRecommendationEngine.cacheStreamInfo(videoId, info)
                    val streams = collectPlayableStreams(info, codecPref)
                    if (streams.isNotEmpty()) {
                        val top = streams.first()
                        Log.i(
                            "SonoraPlayback",
                            "Resolved '$title' -> '${info.name}' ($videoId), ${streams.size} streams, top=${top.mimeType} ${top.bitrateKbps}kbps (${top.sourceTag})"
                        )
                        PlaybackLogBuffer.log(
                            source = top.sourceTag ?: "OnDevice-Opus",
                            requestId = requestId,
                            videoId = videoId,
                            mime = top.mimeType,
                            bitrateKbps = top.bitrateKbps,
                            sampleRateHz = top.sampleRateHz,
                            message = "Resolved '${info.name}' (${streams.size} streams, pref=$codecPref)"
                        )
                        return@withContext Result.success(
                            ResolvedOfficialTrack(
                                matchedTrackId = videoId,
                                matchedTitle = info.name ?: item.name.orEmpty(),
                                matchedChannel = info.uploaderName ?: item.uploaderName.orEmpty(),
                                serverUrl = "device://newpipe",
                                serverIndex = -1,
                                stream = top,
                                fallbackStreams = streams.drop(1).take(5)
                            )
                        )
                    } else {
                        val msg = "StreamInfo($videoId) had 0 audio/HLS/muxed streams"
                        Log.e("SonoraPlayback", msg)
                        PlaybackLogBuffer.log(
                            source = "OnDevice",
                            requestId = requestId,
                            videoId = videoId,
                            errorCode = "NO_STREAMS",
                            message = msg
                        )
                        errors.add(msg)
                    }
                } catch (err: Throwable) {
                    val formatted = formatThrowable(err)
                    Log.e("SonoraPlayback", "StreamInfo failed for $videoId (${item.name}): $formatted", err)
                    PlaybackLogBuffer.log(
                        source = "OnDevice",
                        requestId = requestId,
                        videoId = videoId,
                        errorCode = err.javaClass.simpleName,
                        message = formatted
                    )
                    errors.add("$videoId → $formatted")
                }
                if (candidatesTried >= maxCandidates) break
            }
        }

        val summary = if (errors.isNotEmpty()) {
            errors.distinct().take(2).joinToString(" ; ")
        } else {
            "No playable stream returned for '$cleanTitle'"
        }
        Result.failure(IOException(summary))
    }

    suspend fun resolveByVideoId(
        videoIdOrUrl: String,
        codecPref: String = RemoteServerPrefs.CODEC_OPUS
    ): Result<List<AudioStream>> =
        withContext(Dispatchers.IO) {
            try {
                ensureInitialized()
                val url = if (videoIdOrUrl.startsWith("http")) {
                    videoIdOrUrl
                } else {
                    "https://www.youtube.com/watch?v=${extractVideoId(videoIdOrUrl)}"
                }
                val info = newPipeSemaphore.withPermit { StreamInfo.getInfo(ServiceList.YouTube, url) }
                val streams = collectPlayableStreams(info, codecPref)
                if (streams.isNotEmpty()) {
                    Result.success(streams)
                } else {
                    Result.failure(IOException("StreamInfo returned 0 playable streams for $url"))
                }
            } catch (err: Throwable) {
                val formatted = formatThrowable(err)
                Log.e(TAG, "resolveByVideoId failed for $videoIdOrUrl: $formatted", err)
                Result.failure(IOException(formatted, err))
            }
        }

    suspend fun runSelfTest(
        activeMode: String,
        codecPref: String = RemoteServerPrefs.CODEC_OPUS
    ): SelfTestResult = withContext(Dispatchers.IO) {
        try {
            ensureInitialized()
            val info = newPipeSemaphore.withPermit { StreamInfo.getInfo(ServiceList.YouTube, SELF_TEST_VIDEO_URL) }
            val audioCount = info.audioStreams?.size ?: 0
            val hasHls = !info.hlsUrl.isNullOrBlank()
            val playable = collectPlayableStreams(info, codecPref)
            val top = playable.firstOrNull()
            val probeCode = top?.url?.let { probeStreamHttpStatus(it) }
            val status = "OK: $audioCount audio streams, HLS: ${if (hasHls) "yes" else "no"}, pref: $codecPref"
            PlaybackLogBuffer.log(
                source = top?.sourceTag ?: "OnDevice-SelfTest",
                videoId = "z5y8Clp_TdE",
                mime = top?.mimeType,
                bitrateKbps = top?.bitrateKbps,
                sampleRateHz = top?.sampleRateHz,
                errorCode = if (probeCode != null && probeCode >= 400) "HTTP_$probeCode" else null,
                message = "Self-test $status (HTTP ${probeCode ?: "err"})"
            )
            SelfTestResult(
                ok = playable.isNotEmpty(),
                activeMode = activeMode,
                newPipeStatus = status,
                audioStreamCount = audioCount,
                hasHls = hasHls,
                topMimeType = top?.mimeType,
                topBitrateKbps = top?.bitrateKbps,
                httpProbeStatus = probeCode,
                error = if (playable.isEmpty()) "No playable stream URLs returned" else null
            )
        } catch (err: Throwable) {
            val formatted = formatThrowable(err)
            Log.e(TAG, "Self-test failed: $formatted", err)
            PlaybackLogBuffer.log(
                source = "OnDevice-SelfTest",
                videoId = "z5y8Clp_TdE",
                errorCode = err.javaClass.simpleName,
                message = formatted
            )
            SelfTestResult(
                ok = false,
                activeMode = activeMode,
                newPipeStatus = formatted,
                audioStreamCount = 0,
                hasHls = false,
                topMimeType = null,
                topBitrateKbps = null,
                httpProbeStatus = null,
                error = formatted
            )
        }
    }

    private fun probeStreamHttpStatus(url: String): Int? {
        return try {
            val req = OkHttpRequest.Builder()
                .url(url)
                .header("User-Agent", DESKTOP_USER_AGENT)
                .header("Range", "bytes=0-1")
                .get()
                .build()
            httpClient.newCall(req).execute().use { resp -> resp.code }
        } catch (err: Throwable) {
            Log.e(TAG, "HTTP probe failed for $url: ${formatThrowable(err)}", err)
            null
        }
    }
}
