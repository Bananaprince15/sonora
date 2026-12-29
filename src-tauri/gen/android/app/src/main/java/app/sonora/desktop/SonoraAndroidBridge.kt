package app.sonora.desktop

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.view.HapticFeedbackConstants
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.content.ContextCompat
import app.sonora.desktop.db.LikedSongEntity
import app.sonora.desktop.db.ListeningEventEntity
import app.sonora.desktop.db.SonoraDatabase
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

/**
 * WebView JavaScript bridge (`window.__SONORA_ANDROID__`) connecting the shared SONORA React UI
 * to native Android Media3 dual-player playback, Equalizer/BassBoost/LoudnessEnhancer DSP,
 * Room DB offline lyrics/downloads/listening stats, iTunes catalog search, anti-remix matching,
 * MediaStore/SAF scanning, permissions, system bars, and haptics.
 */
class SonoraAndroidBridge(
    private val activity: MainActivity,
    private val webView: WebView
) {
    private val bridgeScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    init {
        SonoraPlaybackCoordinator.snapshotListener = { snapshotJson ->
            emitEventToWebView("sonora:android-playback", snapshotJson)
        }
        SonoraPlaybackCoordinator.downloadProgressListener = { progressJson ->
            emitEventToWebView("sonora:android-download-progress", progressJson)
        }
        // Start/bind playback service eagerly so any persisted session is immediately available
        SonoraPlaybackCoordinator.ensureServiceStarted(activity) { svc ->
            emitEventToWebView("sonora:android-playback", svc.buildSnapshotJsonString())
        }
    }

    fun destroy() {
        SonoraPlaybackCoordinator.snapshotListener = null
        SonoraPlaybackCoordinator.downloadProgressListener = null
        bridgeScope.cancel()
    }

    private fun emitEventToWebView(eventName: String, jsonPayload: String) {
        val safeJson = jsonPayload
            .replace("\u2028", "\\u2028")
            .replace("\u2029", "\\u2029")
        activity.runOnUiThread {
            if (!activity.isFinishing && !activity.isDestroyed) {
                val js = "window.dispatchEvent(new CustomEvent('$eventName', { detail: $safeJson }));"
                webView.evaluateJavascript(js, null)
            }
        }
    }

    @JavascriptInterface
    fun isAndroid(): Boolean = true

    @JavascriptInterface
    fun getPlatformMetaJson(): String {
        return JSONObject().apply {
            put("platform", "android")
            put("sdkInt", Build.VERSION.SDK_INT)
            put("release", Build.VERSION.RELEASE ?: "11+")
            put("manufacturer", Build.MANUFACTURER ?: "Android")
            put("model", Build.MODEL ?: "Device")
            put("versionName", BuildConfig.VERSION_NAME)
            put("versionCode", BuildConfig.VERSION_CODE)
            put("creator", "Created by Banana Prince")
        }.toString()
    }

    // =========================================================================
    // Playback, Queue, Sleep Timer & Hardware DSP Commands
    // =========================================================================

    @JavascriptInterface
    fun loadQueue(tracksJson: String, startIndex: Int, autoPlay: Boolean) {
        val parsed = mutableListOf<AndroidQueueTrack>()
        try {
            val arr = JSONArray(tracksJson)
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                val fbArr = o.optJSONArray("fallbackStreams")
                val fbUris = mutableListOf<String>()
                val fbMimes = mutableListOf<String?>()
                if (fbArr != null) {
                    for (j in 0 until fbArr.length()) {
                        val fbObj = fbArr.optJSONObject(j) ?: continue
                        val fbUrl = fbObj.optString("url", "").trim()
                        if (fbUrl.isNotEmpty() && fbUrl != "null") {
                            fbUris.add(fbUrl)
                            fbMimes.add(fbObj.optString("mimeType").takeIf { it.isNotEmpty() && it != "null" })
                        }
                    }
                }
                parsed.add(
                    AndroidQueueTrack(
                        id = o.optString("id"),
                        title = o.optString("title", "Untitled"),
                        artistName = o.optString("artistName", "Unknown Artist"),
                        albumTitle = o.optString("albumTitle", "Unknown Album"),
                        sourceUri = o.optString("sourceUri"),
                        artworkPath = o.optString("artworkPath").takeIf { it.isNotEmpty() && it != "null" },
                        durationMs = o.optLong("durationMs", 0L),
                        codec = o.optString("codec").takeIf { it.isNotEmpty() && it != "null" },
                        bitrateKbps = o.optInt("bitrateKbps", 0).takeIf { it > 0 },
                        sampleRateHz = o.optInt("sampleRateHz", 0).takeIf { it > 0 },
                        matchedRemoteId = o.optString("matchedRemoteId").takeIf { it.isNotEmpty() && it != "null" },
                        fallbackStreamUris = fbUris,
                        fallbackMimeTypes = fbMimes
                    )
                )
            }
        } catch (_: Throwable) {
        }

        requestNotificationPermissionIfNeeded()
        SonoraPlaybackCoordinator.ensureServiceStarted(activity) { svc ->
            svc.loadQueueAndPlay(parsed, startIndex, autoPlay)
        }
    }

    @JavascriptInterface
    fun playPause() {
        SonoraPlaybackCoordinator.ensureServiceStarted(activity) { svc ->
            svc.playPause(null)
        }
    }

    @JavascriptInterface
    fun setPlaying(playing: Boolean) {
        SonoraPlaybackCoordinator.ensureServiceStarted(activity) { svc ->
            svc.playPause(playing)
        }
    }

    @JavascriptInterface
    fun stop() {
        SonoraPlaybackCoordinator.service?.let { svc ->
            activity.runOnUiThread { svc.stopPlayback() }
        }
    }

    @JavascriptInterface
    fun seekTo(positionMs: Long) {
        SonoraPlaybackCoordinator.ensureServiceStarted(activity) { svc ->
            svc.seekToMs(positionMs)
        }
    }

    @JavascriptInterface
    fun next() {
        SonoraPlaybackCoordinator.ensureServiceStarted(activity) { svc ->
            svc.skipNext()
        }
    }

    @JavascriptInterface
    fun previous() {
        SonoraPlaybackCoordinator.ensureServiceStarted(activity) { svc ->
            svc.skipPrevious()
        }
    }

    @JavascriptInterface
    fun setVolume(volume: Float, muted: Boolean) {
        SonoraPlaybackCoordinator.ensureServiceStarted(activity) { svc ->
            svc.setVolumeAndMute(volume, muted)
        }
    }

    @JavascriptInterface
    fun setSpeed(speed: Float) {
        SonoraPlaybackCoordinator.ensureServiceStarted(activity) { svc ->
            svc.setPlaybackSpeed(speed)
        }
    }

    @JavascriptInterface
    fun setShuffleRepeat(shuffle: Boolean, repeatMode: String) {
        SonoraPlaybackCoordinator.ensureServiceStarted(activity) { svc ->
            svc.setShuffleAndRepeat(shuffle, repeatMode)
        }
    }

    @JavascriptInterface
    fun setSleepTimerEndOfTrack(enabled: Boolean) {
        SonoraPlaybackCoordinator.ensureServiceStarted(activity) { svc ->
            svc.setSleepTimerEndOfTrack(enabled)
        }
    }

    @JavascriptInterface
    fun setDsp(dspJson: String) {
        try {
            val obj = JSONObject(dspJson)
            SonoraPlaybackCoordinator.ensureServiceStarted(activity) { svc ->
                svc.applyDspSettings(obj)
            }
        } catch (_: Throwable) {
        }
    }

    @JavascriptInterface
    fun getSnapshotJson(): String {
        return SonoraPlaybackCoordinator.latestSnapshotJson
    }

    // =========================================================================
    // Android Local Music: MediaStore Scan & Storage Access Framework Pickers
    // =========================================================================

    @JavascriptInterface
    fun scanDeviceMusic() {
        val perm = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            Manifest.permission.READ_MEDIA_AUDIO
        } else {
            Manifest.permission.READ_EXTERNAL_STORAGE
        }

        val alreadyGranted = ContextCompat.checkSelfPermission(activity, perm) == PackageManager.PERMISSION_GRANTED
        if (alreadyGranted) {
            runMediaStoreScanAsync()
        } else {
            activity.runOnUiThread {
                activity.requestPermissions(arrayOf(perm)) { granted ->
                    if (granted == true || ContextCompat.checkSelfPermission(activity, perm) == PackageManager.PERMISSION_GRANTED) {
                        runMediaStoreScanAsync()
                    } else {
                        val denied = JSONObject().apply {
                            put("ok", false)
                            put("source", "mediastore")
                            put("error", "Audio storage permission was not granted. You can still pick individual folders or files below.")
                        }.toString()
                        emitEventToWebView("sonora:android-scan-result", denied)
                    }
                }
            }
        }
    }

    private fun runMediaStoreScanAsync() {
        bridgeScope.launch {
            try {
                val tracks = SonoraLocalMusicScanner.scanMediaStore(activity.applicationContext)
                val payload = JSONObject().apply {
                    put("ok", true)
                    put("source", "mediastore")
                    put("folderLabel", "Android Device Music (MediaStore)")
                    put("authoritativePrefix", "content://media/")
                    put("tracks", tracks)
                }.toString()
                emitEventToWebView("sonora:android-scan-result", payload)
            } catch (err: Throwable) {
                val failed = JSONObject().apply {
                    put("ok", false)
                    put("source", "mediastore")
                    put("error", err.localizedMessage ?: "MediaStore scan failed")
                }.toString()
                emitEventToWebView("sonora:android-scan-result", failed)
            }
        }
    }

    @JavascriptInterface
    fun pickSafMusicFolder() {
        activity.runOnUiThread {
            val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
                addFlags(
                    Intent.FLAG_GRANT_READ_URI_PERMISSION or
                        Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION or
                        Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
                )
            }
            activity.launchActivityForResult(intent) { result ->
                val treeUri = if (result?.resultCode == Activity.RESULT_OK) result.data?.data else null
                if (treeUri == null) return@launchActivityForResult
                try {
                    activity.contentResolver.takePersistableUriPermission(
                        treeUri,
                        Intent.FLAG_GRANT_READ_URI_PERMISSION
                    )
                } catch (_: Throwable) {
                }
                bridgeScope.launch {
                    val tracks = SonoraLocalMusicScanner.scanSafFolderTree(activity.applicationContext, treeUri)
                    val label = treeUri.lastPathSegment?.substringAfterLast(':') ?: "Android Music Folder"
                    val payload = JSONObject().apply {
                        put("ok", true)
                        put("source", "saf_folder")
                        put("folderLabel", "Folder: $label")
                        put("tracks", tracks)
                    }.toString()
                    emitEventToWebView("sonora:android-scan-result", payload)
                }
            }
        }
    }

    @JavascriptInterface
    fun pickSafAudioFiles() {
        activity.runOnUiThread {
            val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = "audio/*"
                putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
            }
            activity.launchActivityForResult(intent) { result ->
                if (result?.resultCode != Activity.RESULT_OK || result.data == null) return@launchActivityForResult
                val uris = mutableListOf<Uri>()
                val clip = result.data?.clipData
                if (clip != null) {
                    for (i in 0 until clip.itemCount) {
                        clip.getItemAt(i)?.uri?.let { uris.add(it) }
                    }
                } else {
                    result.data?.data?.let { uris.add(it) }
                }
                if (uris.isEmpty()) return@launchActivityForResult
                for (u in uris) {
                    try {
                        activity.contentResolver.takePersistableUriPermission(u, Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    } catch (_: Throwable) {
                    }
                }
                bridgeScope.launch {
                    val tracks = SonoraLocalMusicScanner.scanSafFiles(activity.applicationContext, uris)
                    val payload = JSONObject().apply {
                        put("ok", true)
                        put("source", "saf_files")
                        put("folderLabel", "Imported Audio Files")
                        put("tracks", tracks)
                    }.toString()
                    emitEventToWebView("sonora:android-scan-result", payload)
                }
            }
        }
    }

    // =========================================================================
    // System Chrome & Tactile Haptics
    // =========================================================================

    @JavascriptInterface
    fun performHaptic() {
        activity.runOnUiThread {
            webView.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
        }
    }

    @JavascriptInterface
    fun setSystemBarColors(statusHex: String, navHex: String) {
        activity.runOnUiThread {
            try {
                activity.window.statusBarColor = Color.parseColor(statusHex)
                activity.window.navigationBarColor = Color.parseColor(navHex)
            } catch (_: Throwable) {
            }
        }
    }

    // =========================================================================
    // Configurable Primary + Backup Servers, iTunes Catalog & Official Matching
    // =========================================================================

    @JavascriptInterface
    fun getRemoteServerUrl(): String {
        return RemoteServerPrefs.getServerUrl(activity.applicationContext)
    }

    @JavascriptInterface
    fun setRemoteServerUrl(url: String) {
        RemoteServerPrefs.setServerUrl(activity.applicationContext, url)
    }

    @JavascriptInterface
    fun getBackupServerUrlsJson(): String {
        val arr = JSONArray()
        RemoteServerPrefs.getBackupServerUrls(activity.applicationContext).forEach { arr.put(it) }
        return arr.toString()
    }

    @JavascriptInterface
    fun setBackupServerUrlsJson(json: String) {
        try {
            val arr = JSONArray(json)
            val list = mutableListOf<String>()
            for (i in 0 until arr.length()) {
                val u = arr.optString(i, "").trim()
                if (u.isNotEmpty()) list.add(u)
            }
            RemoteServerPrefs.setBackupServerUrls(activity.applicationContext, list)
        } catch (_: Throwable) {
        }
    }

    @JavascriptInterface
    fun testRemoteServerConnection(requestId: String) {
        bridgeScope.launch {
            try {
                val repo = RemoteAudioSourceRepository(activity.applicationContext)
                val outcome = repo.testConnection()
                val checksArr = JSONArray()
                for (c in outcome.checks) {
                    checksArr.put(JSONObject().apply {
                        put("url", c.url)
                        put("ok", c.ok)
                        put("message", c.message)
                        put("elapsedMs", c.elapsedMs)
                    })
                }
                val json = JSONObject().apply {
                    put("requestId", requestId)
                    put("ok", outcome.ok)
                    put("message", outcome.message)
                    put("elapsedMs", outcome.checks.firstOrNull()?.elapsedMs ?: 0L)
                    put("checks", checksArr)
                }.toString()
                emitEventToWebView("sonora:android-remote-test", json)
            } catch (err: Throwable) {
                val json = JSONObject().apply {
                    put("requestId", requestId)
                    put("ok", false)
                    put("message", err.localizedMessage ?: err.javaClass.simpleName)
                    put("checks", JSONArray())
                }.toString()
                emitEventToWebView("sonora:android-remote-test", json)
            }
        }
    }

    @JavascriptInterface
    fun searchItunesCatalog(requestId: String, query: String) {
        bridgeScope.launch {
            try {
                val repo = RemoteAudioSourceRepository(activity.applicationContext)
                val outcome = repo.searchItunesCatalog(query, 25)
                val arr = JSONArray()
                for (t in outcome.tracks) {
                    arr.put(JSONObject().apply {
                        put("id", t.id)
                        put("title", t.title)
                        put("artist", t.artist)
                        put("album", t.album)
                        put("durationMs", t.durationMs)
                        put("artworkUrl", t.artworkUrl ?: JSONObject.NULL)
                        put("releaseYear", t.releaseYear ?: JSONObject.NULL)
                        put("genre", t.genre ?: JSONObject.NULL)
                        put("previewUrl", t.previewUrl ?: JSONObject.NULL)
                    })
                }
                val json = JSONObject().apply {
                    put("requestId", requestId)
                    put("ok", outcome.ok)
                    put("error", outcome.errorMessage ?: JSONObject.NULL)
                    put("tracks", arr)
                }.toString()
                emitEventToWebView("sonora:android-itunes-search", json)
            } catch (err: Throwable) {
                val json = JSONObject().apply {
                    put("requestId", requestId)
                    put("ok", false)
                    put("error", err.localizedMessage ?: "Catalog search failed")
                    put("tracks", JSONArray())
                }.toString()
                emitEventToWebView("sonora:android-itunes-search", json)
            }
        }
    }

    @JavascriptInterface
    fun matchAndResolveOfficialTrack(requestId: String, trackJson: String) {
        bridgeScope.launch {
            try {
                val obj = JSONObject(trackJson)
                val officialId = obj.optString("id", "").trim()
                val title = obj.optString("title", "").trim()
                val artist = obj.optString("artist", "").trim()
                val durationMs = obj.optLong("durationMs", 0L)

                val repo = RemoteAudioSourceRepository(activity.applicationContext)
                val result = repo.matchAndResolveOfficialTrackDetailed(
                    officialTrackId = officialId,
                    title = title,
                    artist = artist,
                    durationMs = durationMs
                )
                val json = JSONObject().apply {
                    put("requestId", requestId)
                    result.onSuccess { matched ->
                        put("ok", true)
                        put("matchedTrackId", matched.matchedTrackId)
                        put("matchedTitle", matched.matchedTitle)
                        put("matchedChannel", matched.matchedChannel)
                        put("serverUrl", matched.serverUrl)
                        put("stream", JSONObject().apply {
                            put("url", matched.stream.url)
                            put("mimeType", matched.stream.mimeType ?: JSONObject.NULL)
                            put("bitrateKbps", matched.stream.bitrateKbps ?: JSONObject.NULL)
                        })
                        val fbJson = JSONArray()
                        for (fb in matched.fallbackStreams) {
                            fbJson.put(JSONObject().apply {
                                put("url", fb.url)
                                put("mimeType", fb.mimeType ?: JSONObject.NULL)
                                put("bitrateKbps", fb.bitrateKbps ?: JSONObject.NULL)
                            })
                        }
                        put("fallbackStreams", fbJson)
                    }.onFailure { err ->
                        put("ok", false)
                        put("errorCode", if (err is ServerUrlNotConfiguredException) "no_server_url" else "stream_error")
                        put("error", err.localizedMessage ?: "Could not match an official audio stream.")
                    }
                }.toString()
                emitEventToWebView("sonora:android-official-match", json)
            } catch (err: Throwable) {
                val json = JSONObject().apply {
                    put("requestId", requestId)
                    put("ok", false)
                    put("errorCode", "stream_error")
                    put("error", err.localizedMessage ?: "Invalid official track request.")
                }.toString()
                emitEventToWebView("sonora:android-official-match", json)
            }
        }
    }

    @JavascriptInterface
    fun searchRemoteApi(requestId: String, query: String) {
        bridgeScope.launch {
            try {
                val repo = RemoteAudioSourceRepository(activity.applicationContext)
                val outcome = repo.searchTracksDetailed(query)
                val json = JSONObject().apply {
                    put("requestId", requestId)
                    put("ok", outcome.ok)
                    put("errorCode", outcome.errorCode ?: JSONObject.NULL)
                    put("error", outcome.errorMessage ?: JSONObject.NULL)
                    val arr = JSONArray()
                    for (t in outcome.tracks) {
                        arr.put(JSONObject().apply {
                            put("id", t.id)
                            put("title", t.title)
                            put("artist", t.artist)
                            put("album", t.album)
                            put("durationMs", t.durationMs)
                            put("artworkUrl", t.artworkUrl ?: JSONObject.NULL)
                        })
                    }
                    put("tracks", arr)
                }.toString()
                emitEventToWebView("sonora:android-remote-search", json)
            } catch (err: Throwable) {
                val json = JSONObject().apply {
                    put("requestId", requestId)
                    put("ok", false)
                    put("errorCode", "network_error")
                    put("error", err.localizedMessage ?: "Remote search failed")
                    put("tracks", JSONArray())
                }.toString()
                emitEventToWebView("sonora:android-remote-search", json)
            }
        }
    }

    @JavascriptInterface
    fun resolveRemoteStream(requestId: String, trackId: String) {
        bridgeScope.launch {
            try {
                val repo = RemoteAudioSourceRepository(activity.applicationContext)
                val result = repo.resolveStreamUrl(trackId)
                val json = JSONObject().apply {
                    put("requestId", requestId)
                    result.onSuccess { stream ->
                        put("ok", true)
                        put("stream", JSONObject().apply {
                            put("url", stream.url)
                            put("mimeType", stream.mimeType ?: JSONObject.NULL)
                            put("bitrateKbps", stream.bitrateKbps ?: JSONObject.NULL)
                        })
                    }.onFailure { err ->
                        put("ok", false)
                        put(
                            "errorCode",
                            if (err is ServerUrlNotConfiguredException) "no_server_url" else "stream_error"
                        )
                        put("error", err.localizedMessage ?: "Failed to resolve audio stream")
                    }
                }.toString()
                emitEventToWebView("sonora:android-remote-stream", json)
            } catch (err: Throwable) {
                val json = JSONObject().apply {
                    put("requestId", requestId)
                    put("ok", false)
                    put("errorCode", "stream_error")
                    put("error", err.localizedMessage ?: "Failed to resolve audio stream")
                }.toString()
                emitEventToWebView("sonora:android-remote-stream", json)
            }
        }
    }

    // =========================================================================
    // Room DB Synced & Offline Lyrics
    // =========================================================================

    @JavascriptInterface
    fun loadNativeLyrics(
        requestId: String,
        title: String,
        artist: String,
        durationMs: Long,
        forceRefresh: Boolean
    ) {
        bridgeScope.launch {
            try {
                val repo = LyricsRepository(activity.applicationContext)
                val state = repo.loadLyrics(title, artist, durationMs, forceRefresh)
                val linesArr = JSONArray()
                for (l in state.lines) {
                    linesArr.put(JSONObject().apply {
                        put("timeMs", l.timeMs)
                        put("text", l.text)
                        put("transliteration", l.transliteration ?: JSONObject.NULL)
                    })
                }
                val json = JSONObject().apply {
                    put("requestId", requestId)
                    put("found", state.lines.isNotEmpty() || !state.plainLyrics.isNullOrBlank() || state.isInstrumental)
                    put("isSynced", state.lines.isNotEmpty())
                    put("isInstrumental", state.isInstrumental)
                    put("plainLyrics", state.plainLyrics ?: JSONObject.NULL)
                    put("translatedLrc", state.translatedLrc ?: JSONObject.NULL)
                    put("source", state.source)
                    put("fromCache", state.fromCache)
                    put("lines", linesArr)
                }.toString()
                emitEventToWebView("sonora:android-lyrics", json)
            } catch (_: Throwable) {
                val json = JSONObject().apply {
                    put("requestId", requestId)
                    put("found", false)
                    put("isSynced", false)
                    put("isInstrumental", false)
                    put("plainLyrics", JSONObject.NULL)
                    put("translatedLrc", JSONObject.NULL)
                    put("source", "error")
                    put("fromCache", false)
                    put("lines", JSONArray())
                }.toString()
                emitEventToWebView("sonora:android-lyrics", json)
            }
        }
    }

    // =========================================================================
    // Room DB Offline Downloads Manager
    // =========================================================================

    @JavascriptInterface
    fun downloadTrackOffline(trackJson: String) {
        bridgeScope.launch {
            try {
                val o = JSONObject(trackJson)
                val req = DownloadRequestTrack(
                    trackId = o.optString("id", ""),
                    title = o.optString("title", "Untitled"),
                    artistName = o.optString("artistName", "Unknown Artist"),
                    albumTitle = o.optString("albumTitle", "Single"),
                    durationMs = o.optLong("durationMs", 0L),
                    sourceUri = o.optString("sourceUri", ""),
                    artworkUrl = o.optString("artworkPath").takeIf { it.isNotEmpty() && it != "null" },
                    mimeType = o.optString("codec").takeIf { it.isNotEmpty() && it != "null" },
                    bitrateKbps = o.optInt("bitrateKbps", 0).takeIf { it > 0 }
                )
                OfflineDownloadManager.downloadTrack(activity.applicationContext, req) { trackId, pct, dlBytes, totalBytes, status, err ->
                    val payload = JSONObject().apply {
                        put("trackId", trackId)
                        put("pct", pct)
                        put("bytesDownloaded", dlBytes)
                        put("totalBytes", totalBytes)
                        put("status", status)
                        put("error", err ?: JSONObject.NULL)
                    }.toString()
                    SonoraPlaybackCoordinator.emitDownloadProgress(payload)
                }
            } catch (err: Throwable) {
                val payload = JSONObject().apply {
                    put("trackId", "")
                    put("pct", 0)
                    put("status", "failed")
                    put("error", err.localizedMessage ?: "Download request failed")
                }.toString()
                SonoraPlaybackCoordinator.emitDownloadProgress(payload)
            }
        }
    }

    @JavascriptInterface
    fun listOfflineDownloadsJson(): String {
        return try {
            kotlinx.coroutines.runBlocking(Dispatchers.IO) {
                val items = OfflineDownloadManager.listDownloads(activity.applicationContext)
                val arr = JSONArray()
                for (it in items) {
                    arr.put(JSONObject().apply {
                        put("trackId", it.trackId)
                        put("title", it.title)
                        put("artistName", it.artistName)
                        put("albumTitle", it.albumTitle)
                        put("durationMs", it.durationMs)
                        put("localAudioPath", it.localAudioPath)
                        put("localArtworkPath", it.localArtworkPath ?: JSONObject.NULL)
                        put("remoteArtworkUrl", it.remoteArtworkUrl ?: JSONObject.NULL)
                        put("mimeType", it.mimeType ?: JSONObject.NULL)
                        put("bitrateKbps", it.bitrateKbps ?: JSONObject.NULL)
                        put("fileSizeBytes", it.fileSizeBytes)
                        put("downloadedAtMs", it.downloadedAtMs)
                    })
                }
                JSONObject().apply {
                    put("items", arr)
                    put("totalBytes", items.sumOf { it.fileSizeBytes })
                }.toString()
            }
        } catch (_: Throwable) {
            """{"items":[],"totalBytes":0}"""
        }
    }

    @JavascriptInterface
    fun removeOfflineDownload(trackId: String) {
        bridgeScope.launch {
            OfflineDownloadManager.removeDownload(activity.applicationContext, trackId)
        }
    }

    @JavascriptInterface
    fun getOfflineAudioPath(trackId: String): String {
        return try {
            kotlinx.coroutines.runBlocking(Dispatchers.IO) {
                OfflineDownloadManager.getLocalAudioUri(activity.applicationContext, trackId) ?: ""
            }
        } catch (_: Throwable) {
            ""
        }
    }

    // =========================================================================
    // Room DB Listening Stats (Mini-Wrapped / Listening Insights)
    // =========================================================================

    @JavascriptInterface
    fun getListeningStatsJson(): String {
        return try {
            kotlinx.coroutines.runBlocking(Dispatchers.IO) {
                val dao = SonoraDatabase.getInstance(activity.applicationContext).listeningStatsDao()
                val totalPlays = dao.getTotalPlays()
                val totalMs = dao.getTotalListenedMs()
                val topTracks = dao.getTopTracks(15)
                val topArtists = dao.getTopArtists(15)
                val recent = dao.getRecentEvents(30)

                val tracksArr = JSONArray()
                for (t in topTracks) {
                    tracksArr.put(JSONObject().apply {
                        put("trackId", t.trackId)
                        put("title", t.title)
                        put("artistName", t.artistName)
                        put("albumTitle", t.albumTitle)
                        put("artworkUrl", t.artworkUrl ?: JSONObject.NULL)
                        put("playCount", t.playCount)
                        put("totalListenedMs", t.totalListenedMs)
                    })
                }

                val artistsArr = JSONArray()
                for (a in topArtists) {
                    artistsArr.put(JSONObject().apply {
                        put("artistName", a.artistName)
                        put("artworkUrl", a.artworkUrl ?: JSONObject.NULL)
                        put("playCount", a.playCount)
                        put("totalListenedMs", a.totalListenedMs)
                    })
                }

                val recentArr = JSONArray()
                for (r in recent) {
                    recentArr.put(JSONObject().apply {
                        put("trackId", r.trackId)
                        put("title", r.title)
                        put("artistName", r.artistName)
                        put("albumTitle", r.albumTitle)
                        put("artworkUrl", r.artworkUrl ?: JSONObject.NULL)
                        put("durationListenedMs", r.durationListenedMs)
                        put("playedAtMs", r.playedAtMs)
                    })
                }

                JSONObject().apply {
                    put("totalPlays", totalPlays)
                    put("totalListenedMs", totalMs)
                    put("topTracks", tracksArr)
                    put("topArtists", artistsArr)
                    put("recentEvents", recentArr)
                }.toString()
            }
        } catch (_: Throwable) {
            """{"totalPlays":0,"totalListenedMs":0,"topTracks":[],"topArtists":[],"recentEvents":[]}"""
        }
    }

    @JavascriptInterface
    fun recordListeningEvent(eventJson: String) {
        bridgeScope.launch {
            runCatching {
                val o = JSONObject(eventJson)
                SonoraDatabase.getInstance(activity.applicationContext).listeningStatsDao().insertEvent(
                    ListeningEventEntity(
                        trackId = o.optString("trackId", ""),
                        title = o.optString("title", "Untitled"),
                        artistName = o.optString("artistName", "Unknown Artist"),
                        albumTitle = o.optString("albumTitle", "Single"),
                        artworkUrl = o.optString("artworkUrl").takeIf { it.isNotEmpty() && it != "null" },
                        durationListenedMs = o.optLong("durationListenedMs", 0L).coerceAtLeast(0L),
                        playedAtMs = System.currentTimeMillis()
                    )
                )
            }
        }
    }

    // =========================================================================
    // Apple Music RSS v2 / iTunes Charts, Album Lookup & Cache Management
    // =========================================================================

    @JavascriptInterface
    fun fetchAppleCharts(requestId: String, regionCode: String) {
        bridgeScope.launch {
            try {
                val repo = RemoteAudioSourceRepository(activity.applicationContext)
                val raw = repo.fetchAppleChartFeed(regionCode)
                val obj = JSONObject(raw)
                obj.put("requestId", requestId)
                emitEventToWebView("sonora:android-apple-charts", obj.toString())
            } catch (err: Throwable) {
                val fallback = JSONObject().apply {
                    put("requestId", requestId)
                    put("ok", false)
                    put("source", "error")
                    put("region", regionCode)
                    put("albums", JSONArray())
                    put("songs", JSONArray())
                    put("error", err.localizedMessage ?: "Failed to load charts.")
                }.toString()
                emitEventToWebView("sonora:android-apple-charts", fallback)
            }
        }
    }

    @JavascriptInterface
    fun fetchItunesAlbumLookup(requestId: String, collectionId: String) {
        bridgeScope.launch {
            try {
                val repo = RemoteAudioSourceRepository(activity.applicationContext)
                val raw = repo.lookupItunesAlbum(collectionId)
                val obj = JSONObject(raw)
                obj.put("requestId", requestId)
                emitEventToWebView("sonora:android-album-lookup", obj.toString())
            } catch (err: Throwable) {
                val fallback = JSONObject().apply {
                    put("requestId", requestId)
                    put("ok", false)
                    put("tracks", JSONArray())
                    put("error", err.localizedMessage ?: "Failed to load album tracks.")
                }.toString()
                emitEventToWebView("sonora:android-album-lookup", fallback)
            }
        }
    }

    @JavascriptInterface
    fun getCacheSummaryJson(): String {
        return try {
            kotlinx.coroutines.runBlocking(Dispatchers.IO) {
                val db = SonoraDatabase.getInstance(activity.applicationContext)
                val offlineBytes = db.offlineDownloadDao().getTotalStorageBytes()
                val offlineCount = db.offlineDownloadDao().getAll().size
                val lyricsBytes = db.lyricsDao().totalBytes()
                val lyricsCount = db.lyricsDao().countAll()
                JSONObject().apply {
                    put("offlineBytes", offlineBytes)
                    put("offlineCount", offlineCount)
                    put("lyricsBytes", lyricsBytes)
                    put("lyricsCount", lyricsCount)
                }.toString()
            }
        } catch (_: Throwable) {
            """{"offlineBytes":0,"offlineCount":0,"lyricsBytes":0,"lyricsCount":0}"""
        }
    }

    @JavascriptInterface
    fun clearAppCache(): String {
        return try {
            kotlinx.coroutines.runBlocking(Dispatchers.IO) {
                val ctx = activity.applicationContext
                val db = SonoraDatabase.getInstance(ctx)
                db.lyricsDao().clearAll()
                db.offlineDownloadDao().clearAll()
                java.io.File(ctx.filesDir, "offline_audio").deleteRecursively()
                java.io.File(ctx.filesDir, "offline_art").deleteRecursively()
                """{"ok":true}"""
            }
        } catch (err: Throwable) {
            JSONObject().apply {
                put("ok", false)
                put("error", err.localizedMessage ?: "Failed to clear cache")
            }.toString()
        }
    }

    // =========================================================================
    // Room DB Liked Songs (Single Source of Truth)
    // =========================================================================

    private fun serializeLikedSongs(items: List<LikedSongEntity>): JSONArray {
        val arr = JSONArray()
        for (it in items) {
            arr.put(JSONObject().apply {
                put("canonicalId", it.canonicalId)
                put("title", it.title)
                put("artist", it.artist)
                put("album", it.album)
                put("artworkUrl", it.artworkUrl ?: JSONObject.NULL)
                put("durationMs", it.durationMs)
                put("collectionId", it.collectionId ?: JSONObject.NULL)
                put("sourceType", it.sourceType)
                put("streamRef", it.streamRef ?: JSONObject.NULL)
                put("likedAt", it.likedAt)
            })
        }
        return arr
    }

    @JavascriptInterface
    fun getLikedSongsJson(): String {
        return try {
            kotlinx.coroutines.runBlocking(Dispatchers.IO) {
                val items = SonoraDatabase.getInstance(activity.applicationContext).likedSongDao().getAll()
                JSONObject().apply {
                    put("ok", true)
                    put("count", items.size)
                    put("items", serializeLikedSongs(items))
                }.toString()
            }
        } catch (err: Throwable) {
            android.util.Log.e("SonoraLibrary", "getLikedSongsJson failed", err)
            """{"ok":false,"count":0,"items":[]}"""
        }
    }

    @JavascriptInterface
    fun toggleLikedSong(trackJson: String) {
        bridgeScope.launch {
            try {
                val o = JSONObject(trackJson)
                val canonicalId = o.optString("canonicalId", o.optString("id", "")).trim()
                if (canonicalId.isEmpty()) {
                    throw IllegalArgumentException("Missing canonicalId")
                }
                val dao = SonoraDatabase.getInstance(activity.applicationContext).likedSongDao()
                val alreadyLiked = dao.isLiked(canonicalId)
                val nextLiked = !alreadyLiked
                if (alreadyLiked) {
                    dao.deleteById(canonicalId)
                } else {
                    val entity = LikedSongEntity(
                        canonicalId = canonicalId,
                        title = o.optString("title", "Untitled").ifBlank { "Untitled" },
                        artist = o.optString("artist", o.optString("artistName", "Unknown Artist")).ifBlank { "Unknown Artist" },
                        album = o.optString("album", o.optString("albumTitle", "Single")).ifBlank { "Single" },
                        artworkUrl = o.optString("artworkUrl", o.optString("artworkPath", ""))
                            .takeIf { it.isNotBlank() && it != "null" },
                        durationMs = o.optLong("durationMs", 0L).coerceAtLeast(0L),
                        collectionId = o.optString("collectionId", o.optString("albumId", ""))
                            .takeIf { it.isNotBlank() && it != "null" },
                        sourceType = o.optString("sourceType", o.optString("providerId", "remote_api"))
                            .ifBlank { "remote_api" },
                        streamRef = o.optString("streamRef", "")
                            .takeIf { it.isNotBlank() && it != "null" },
                        likedAt = System.currentTimeMillis()
                    )
                    dao.upsert(entity)
                }
                val all = dao.getAll()
                val payload = JSONObject().apply {
                    put("ok", true)
                    put("canonicalId", canonicalId)
                    put("liked", nextLiked)
                    put("count", all.size)
                    put("items", serializeLikedSongs(all))
                }.toString()
                emitEventToWebView("sonora:android-liked-songs", payload)
            } catch (err: Throwable) {
                android.util.Log.e("SonoraLibrary", "toggleLikedSong failed", err)
                val payload = JSONObject().apply {
                    put("ok", false)
                    put("error", err.localizedMessage ?: "Failed to update Liked Songs")
                }.toString()
                emitEventToWebView("sonora:android-liked-songs", payload)
            }
        }
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val perm = Manifest.permission.POST_NOTIFICATIONS
            if (ContextCompat.checkSelfPermission(activity, perm) != PackageManager.PERMISSION_GRANTED) {
                activity.runOnUiThread {
                    activity.requestPermissions(arrayOf(perm)) { _ -> }
                }
            }
        }
    }
}
