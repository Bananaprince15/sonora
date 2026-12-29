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
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors

/**
 * WebView JavaScript bridge (`window.__SONORA_ANDROID__`) connecting the shared SONORA React UI
 * to native Android Media3 background playback, 10-band DynamicsProcessing DSP, MediaStore/SAF
 * local music scanning, runtime permissions, system bars, and haptics.
 */
class SonoraAndroidBridge(
    private val activity: MainActivity,
    private val webView: WebView
) {
    private val ioExecutor = Executors.newSingleThreadExecutor()

    init {
        SonoraPlaybackCoordinator.snapshotListener = { snapshotJson ->
            emitEventToWebView("sonora:android-playback", snapshotJson)
        }
        // Start/bind playback service eagerly so any persisted session is immediately available
        SonoraPlaybackCoordinator.ensureServiceStarted(activity) { svc ->
            emitEventToWebView("sonora:android-playback", svc.buildSnapshotJsonString())
        }
    }

    fun destroy() {
        SonoraPlaybackCoordinator.snapshotListener = null
        ioExecutor.shutdownNow()
    }

    private fun emitEventToWebView(eventName: String, jsonPayload: String) {
        activity.runOnUiThread {
            if (!activity.isFinishing && !activity.isDestroyed) {
                val js = "window.dispatchEvent(new CustomEvent('$eventName', { detail: $jsonPayload }));"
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
            put("creator", "Created by Banana Prince")
        }.toString()
    }

    // =========================================================================
    // Playback, Queue & Hardware DSP Commands
    // =========================================================================

    @JavascriptInterface
    fun loadQueue(tracksJson: String, startIndex: Int, autoPlay: Boolean) {
        val parsed = mutableListOf<AndroidQueueTrack>()
        try {
            val arr = JSONArray(tracksJson)
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                parsed.add(
                    AndroidQueueTrack(
                        id = o.optString("id"),
                        title = o.optString("title", "Untitled"),
                        artistName = o.optString("artistName", "Unknown Artist"),
                        albumTitle = o.optString("albumTitle", "Unknown Album"),
                        sourceUri = o.optString("sourceUri"),
                        artworkPath = o.optString("artworkPath").takeIf { it.isNotEmpty() && it != "null" },
                        durationMs = o.optLong("durationMs", 0L)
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
        ioExecutor.execute {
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
                ioExecutor.execute {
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
                ioExecutor.execute {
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
    // Configurable Remote REST API Server (SharedPreferences + Native OkHttp/HTTP)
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
    fun testRemoteServerConnection(requestId: String) {
        ioExecutor.execute {
            val repo = RemoteAudioSourceRepository(activity.applicationContext)
            val outcome = kotlinx.coroutines.runBlocking {
                repo.testConnection()
            }
            val json = JSONObject().apply {
                put("requestId", requestId)
                put("ok", outcome.ok)
                put("message", outcome.message)
            }.toString()
            emitEventToWebView("sonora:android-remote-test", json)
        }
    }

    @JavascriptInterface
    fun searchRemoteApi(requestId: String, query: String) {
        ioExecutor.execute {
            val repo = RemoteAudioSourceRepository(activity.applicationContext)
            val outcome = kotlinx.coroutines.runBlocking {
                repo.searchTracksDetailed(query)
            }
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
        }
    }

    @JavascriptInterface
    fun resolveRemoteStream(requestId: String, trackId: String) {
        ioExecutor.execute {
            val repo = RemoteAudioSourceRepository(activity.applicationContext)
            val result = kotlinx.coroutines.runBlocking {
                repo.resolveStreamUrl(trackId)
            }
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
