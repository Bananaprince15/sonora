package app.sonora.desktop

import android.Manifest
import android.app.Activity
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.provider.MediaStore
import android.util.Base64
import android.util.Log
import android.view.HapticFeedbackConstants
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import app.sonora.desktop.db.LikedSongEntity
import app.sonora.desktop.db.ListeningEventEntity
import app.sonora.desktop.db.PinnedItemEntity
import app.sonora.desktop.db.PlaylistEntity
import app.sonora.desktop.db.PlaylistTrackEntity
import app.sonora.desktop.db.SonoraDatabase
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.ConcurrentHashMap

/**
 * WebView JavaScript bridge (`window.__SONORA_ANDROID__`) connecting the shared SONORA React UI
 * to native Android Media3 dual-player playback, Equalizer/BassBoost/LoudnessEnhancer DSP,
 * Room DB offline lyrics/translations/pins/downloads/listening stats, iTunes catalog search,
 * anti-remix matching, MediaStore/SAF scanning, permissions, system bars, gyro, and haptics.
 */
class SonoraAndroidBridge(
    private val activity: MainActivity,
    private val webView: WebView
) {
    private val bridgeScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    // Pre-warmed in-memory caches so @JavascriptInterface reads return immediately without blocking JS.
    @Volatile private var cachedPinnedItemsJson: String = """{"ok":true,"count":0,"items":[]}"""
    @Volatile private var cachedLikedSongsJson: String = """{"ok":true,"count":0,"items":[]}"""
    @Volatile private var cachedListeningStatsJson: String =
        """{"totalPlays":0,"totalListenedMs":0,"topTracks":[],"topArtists":[],"recentEvents":[]}"""
    private val cachedListeningStatsWindowMap = ConcurrentHashMap<Int, String>()
    @Volatile private var cachedCacheSummaryJson: String =
        """{"offlineBytes":0,"offlineCount":0,"lyricsBytes":0,"lyricsCount":0,"streamCacheBytes":0,"cacheCapMb":2048}"""
    @Volatile private var cachedOfflineDownloadsJson: String = """{"items":[],"totalBytes":0}"""
    private val cachedOfflinePaths = ConcurrentHashMap<String, String>()
    private val cachedLyricsOffsets = ConcurrentHashMap<String, Long>()
    @Volatile private var cachedPlaylistsJson: String = """{"ok":true,"items":[]}"""
    private val cachedPlaylistTracksMap = ConcurrentHashMap<String, String>()

    private val audioRouteMonitor = SonoraAudioRouteMonitor(activity) { payload ->
        emitEventToWebView("sonora:android-audio-route", payload.toString())
    }

    init {
        SonoraPlaybackCoordinator.snapshotListener = { snapshotJson ->
            emitEventToWebView("sonora:android-playback", snapshotJson)
        }
        SonoraPlaybackCoordinator.tickListener = { tickJson ->
            emitEventToWebView("sonora:android-tick", tickJson)
        }
        SonoraPlaybackCoordinator.fullSnapshotListener = { fullJson ->
            emitEventToWebView("sonora:android-full-snapshot", fullJson)
        }
        SonoraPlaybackCoordinator.downloadProgressListener = { progressJson ->
            emitEventToWebView("sonora:android-download-progress", progressJson)
        }
        SonoraPlaybackCoordinator.likedSongsListener = { likedJson ->
            emitEventToWebView("sonora:android-liked-songs", likedJson)
        }
        SonoraPlaybackCoordinator.openNowPlayingListener = {
            emitEventToWebView("sonora:open-now-playing", "{}")
        }
        audioRouteMonitor.start()
        // Start/bind playback service eagerly so any persisted session is immediately available
        SonoraPlaybackCoordinator.ensureServiceStarted(activity) { svc ->
            emitEventToWebView("sonora:android-playback", svc.buildSnapshotJsonString())
            emitEventToWebView("sonora:android-full-snapshot", svc.buildFullPlaybackSnapshotJson())
        }
        warmBridgeCachesAsync()
    }

    private fun warmBridgeCachesAsync() {
        bridgeScope.launch(Dispatchers.IO) {
            refreshPinnedItemsCacheAsync(emit = true)
            refreshLikedSongsCacheAsync(emit = true)
            refreshOfflineDownloadsCacheAsync()
            refreshListeningStatsCacheAsync(emit = false)
            refreshCacheSummaryCacheAsync(emit = false)
            refreshPlaylistsCacheAsync(emit = true)
            runCatching {
                val offsets = SonoraDatabase.getInstance(activity.applicationContext).lyricsOffsetDao().getAll()
                for (row in offsets) {
                    cachedLyricsOffsets[row.canonicalId] = row.offsetMs
                }
            }
        }
    }

    private suspend fun buildOfflineDownloadsJson(): String {
        val items = OfflineDownloadManager.listDownloads(activity.applicationContext)
        val arr = JSONArray()
        cachedOfflinePaths.clear()
        for (it in items) {
            cachedOfflinePaths[it.trackId] = it.localAudioPath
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
        return JSONObject().apply {
            put("items", arr)
            put("totalBytes", items.sumOf { it.fileSizeBytes })
        }.toString()
    }

    private fun refreshOfflineDownloadsCacheAsync() {
        bridgeScope.launch(Dispatchers.IO) {
            runCatching {
                cachedOfflineDownloadsJson = buildOfflineDownloadsJson()
            }
        }
    }

    private suspend fun buildListeningStatsJson(): String {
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

        return JSONObject().apply {
            put("totalPlays", totalPlays)
            put("totalListenedMs", totalMs)
            put("topTracks", tracksArr)
            put("topArtists", artistsArr)
            put("recentEvents", recentArr)
        }.toString()
    }

    private fun refreshListeningStatsCacheAsync(emit: Boolean) {
        bridgeScope.launch(Dispatchers.IO) {
            runCatching {
                val fresh = buildListeningStatsJson()
                val changed = fresh != cachedListeningStatsJson
                cachedListeningStatsJson = fresh
                if (emit && changed) {
                    emitEventToWebView("sonora:android-listening-stats", fresh)
                }
            }
        }
    }

    private suspend fun buildListeningStatsForWindowJson(windowDays: Int): String {
        val db = SonoraDatabase.getInstance(activity.applicationContext)
        val phDao = db.playHistoryDao()
        val sinceMs = if (windowDays > 0) {
            System.currentTimeMillis() - (windowDays.toLong() * 86_400_000L)
        } else 0L

        val totalPlays = phDao.countPlaysSince(sinceMs)
        val totalMs = phDao.sumListenedMsSince(sinceMs)
        val topTracks = phDao.getTopTracksSince(sinceMs, 15)
        val topArtists = phDao.getTopArtistsSince(sinceMs, 15)
        val recent = phDao.getRecentSince(sinceMs, 30)
        val allTs = phDao.getAllPlayedAtDesc()
        val streakDays = computeListeningStreakDays(allTs)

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
        val seenJump = mutableSetOf<String>()
        val jumpArr = JSONArray()
        for (r in recent) {
            val obj = JSONObject().apply {
                put("trackId", r.canonicalId)
                put("title", r.title)
                put("artistName", r.artist)
                put("albumTitle", r.album)
                put("artworkUrl", r.artworkUrl ?: JSONObject.NULL)
                put("durationListenedMs", r.listenedMs)
                put("playedAtMs", r.playedAt)
            }
            recentArr.put(obj)
            if (seenJump.add(r.canonicalId) && jumpArr.length() < 12) {
                jumpArr.put(obj)
            }
        }

        if (totalPlays == 0 && sinceMs == 0L) {
            return buildListeningStatsJson()
        }

        return JSONObject().apply {
            put("windowDays", windowDays)
            put("totalPlays", totalPlays)
            put("totalListenedMs", totalMs)
            put("streakDays", streakDays)
            put("topTracks", tracksArr)
            put("topArtists", artistsArr)
            put("recentEvents", recentArr)
            put("jumpBackIn", jumpArr)
        }.toString()
    }

    private fun refreshListeningStatsWindowCacheAsync(windowDays: Int, emit: Boolean) {
        bridgeScope.launch(Dispatchers.IO) {
            runCatching {
                val fresh = buildListeningStatsForWindowJson(windowDays)
                val prev = cachedListeningStatsWindowMap.put(windowDays, fresh)
                if (emit && prev != fresh) {
                    emitEventToWebView("sonora:android-listening-stats", fresh)
                }
            }
        }
    }

    private suspend fun buildCacheSummaryJson(): String {
        val ctx = activity.applicationContext
        val db = SonoraDatabase.getInstance(ctx)
        val v4Bytes = db.downloadedTrackDao().getTotalStorageBytes()
        val v4Count = db.downloadedTrackDao().getAll().size
        val offlineBytes = if (v4Bytes > 0L) v4Bytes else db.offlineDownloadDao().getTotalStorageBytes()
        val offlineCount = if (v4Count > 0) v4Count else db.offlineDownloadDao().getAll().size
        val lyricsBytes = db.lyricsDao().totalBytes()
        val lyricsCount = db.lyricsDao().countAll()
        val streamCacheBytes = SonoraMediaCache.getCacheUsageBytes(ctx)
        val cacheCapMb = SonoraMediaCache.getCacheCapMb(ctx)
        return JSONObject().apply {
            put("offlineBytes", offlineBytes)
            put("offlineCount", offlineCount)
            put("lyricsBytes", lyricsBytes)
            put("lyricsCount", lyricsCount)
            put("streamCacheBytes", streamCacheBytes)
            put("cacheCapMb", cacheCapMb)
        }.toString()
    }

    private fun refreshCacheSummaryCacheAsync(emit: Boolean) {
        bridgeScope.launch(Dispatchers.IO) {
            runCatching {
                val fresh = buildCacheSummaryJson()
                val changed = fresh != cachedCacheSummaryJson
                cachedCacheSummaryJson = fresh
                if (emit && changed) {
                    emitEventToWebView("sonora:android-cache-summary", fresh)
                }
            }
        }
    }

    private fun refreshPinnedItemsCacheAsync(emit: Boolean) {
        bridgeScope.launch(Dispatchers.IO) {
            runCatching {
                val items = SonoraDatabase.getInstance(activity.applicationContext).pinnedItemDao().getAll()
                val fresh = JSONObject().apply {
                    put("ok", true)
                    put("count", items.size)
                    put("items", serializePinnedItems(items))
                }.toString()
                val changed = fresh != cachedPinnedItemsJson
                cachedPinnedItemsJson = fresh
                if (emit && changed) {
                    emitEventToWebView("sonora:android-pinned-items", fresh)
                }
            }
        }
    }

    private fun refreshLikedSongsCacheAsync(emit: Boolean) {
        bridgeScope.launch(Dispatchers.IO) {
            runCatching {
                val items = SonoraDatabase.getInstance(activity.applicationContext).likedSongDao().getAll()
                val fresh = JSONObject().apply {
                    put("ok", true)
                    put("count", items.size)
                    put("items", serializeLikedSongs(items))
                }.toString()
                val changed = fresh != cachedLikedSongsJson
                cachedLikedSongsJson = fresh
                if (emit && changed) {
                    emitEventToWebView("sonora:android-liked-songs", fresh)
                }
            }
        }
    }

    fun pushFullSnapshotNow() {
        try {
            val svc = SonoraPlaybackCoordinator.service
            if (svc != null) {
                activity.runOnUiThread {
                    runCatching {
                        emitEventToWebView("sonora:android-full-snapshot", svc.buildFullPlaybackSnapshotJson())
                    }
                }
            } else {
                emitEventToWebView(
                    "sonora:android-full-snapshot",
                    SonoraPlaybackCoordinator.getAdjustedFullSnapshotJson()
                )
            }
        } catch (err: Throwable) {
            Log.w("SonoraBridge", "pushFullSnapshotNow failed: ${err.message}")
        }
    }

    fun destroy() {
        audioRouteMonitor.stop()
        SonoraPlaybackCoordinator.snapshotListener = null
        SonoraPlaybackCoordinator.fullSnapshotListener = null
        SonoraPlaybackCoordinator.tickListener = null
        SonoraPlaybackCoordinator.downloadProgressListener = null
        SonoraPlaybackCoordinator.likedSongsListener = null
        SonoraPlaybackCoordinator.openNowPlayingListener = null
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
        return try {
            JSONObject().apply {
                put("platform", "android")
                put("sdkInt", Build.VERSION.SDK_INT)
                put("release", Build.VERSION.RELEASE ?: "11+")
                put("manufacturer", Build.MANUFACTURER ?: "Android")
                put("model", Build.MODEL ?: "Device")
                put("versionName", BuildConfig.VERSION_NAME)
                put("versionCode", BuildConfig.VERSION_CODE)
                put("creator", "Created by Banana Prince")
            }.toString()
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "getPlatformMetaJson failed", err)
            """{"platform":"android"}"""
        }
    }

    // =========================================================================
    // Playback, Zero-Interruption In-Place Queue, Sleep Timer & Hardware DSP
    // =========================================================================

    private fun parseQueueTrack(o: JSONObject): AndroidQueueTrack {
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
        return AndroidQueueTrack(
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
            loudnessDb = if (o.has("loudnessDb") && !o.isNull("loudnessDb")) o.optDouble("loudnessDb").toFloat() else null,
            sourceTag = o.optString("sourceTag").takeIf { it.isNotBlank() && it != "null" },
            bitDepth = o.optInt("bitDepth", 0).takeIf { it >= 16 },
            matchedRemoteId = o.optString("matchedRemoteId").takeIf { it.isNotEmpty() && it != "null" },
            fallbackStreamUris = fbUris,
            fallbackMimeTypes = fbMimes,
            providerId = o.optString("providerId", "remote_api").ifBlank { "remote_api" }
        )
    }

    @JavascriptInterface
    fun loadQueue(tracksJson: String, startIndex: Int, autoPlay: Boolean) {
        try {
            val parsed = mutableListOf<AndroidQueueTrack>()
            val arr = JSONArray(tracksJson)
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                parsed.add(parseQueueTrack(o))
            }
            requestNotificationPermissionIfNeeded()
            SonoraPlaybackCoordinator.ensureServiceStarted(activity, requireForeground = autoPlay) { svc ->
                svc.loadQueueAndPlay(parsed, startIndex, autoPlay)
            }
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "loadQueue failed", err)
        }
    }

    @JavascriptInterface
    fun addToQueue(trackJson: String) {
        try {
            val track = parseQueueTrack(JSONObject(trackJson))
            SonoraPlaybackCoordinator.ensureServiceStarted(activity) { svc ->
                svc.addTrackToQueueInPlace(track)
            }
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "addToQueue failed", err)
        }
    }

    @JavascriptInterface
    fun playNextInQueue(trackJson: String) {
        try {
            val track = parseQueueTrack(JSONObject(trackJson))
            SonoraPlaybackCoordinator.ensureServiceStarted(activity) { svc ->
                svc.playNextInQueueInPlace(track)
            }
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "playNextInQueue failed", err)
        }
    }

    @JavascriptInterface
    fun removeQueueItem(index: Int) {
        try {
            SonoraPlaybackCoordinator.ensureServiceStarted(activity) { svc ->
                svc.removeQueueItemInPlace(index)
            }
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "removeQueueItem failed", err)
        }
    }

    @JavascriptInterface
    fun moveQueueItem(fromIndex: Int, toIndex: Int) {
        try {
            SonoraPlaybackCoordinator.ensureServiceStarted(activity) { svc ->
                svc.moveQueueItemInPlace(fromIndex, toIndex)
            }
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "moveQueueItem failed", err)
        }
    }

    @JavascriptInterface
    fun playPause() {
        try {
            requestNotificationPermissionIfNeeded()
            SonoraPlaybackCoordinator.ensureServiceStarted(activity, requireForeground = true) { svc ->
                svc.playPause(null)
            }
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "playPause failed", err)
        }
    }

    @JavascriptInterface
    fun setPlaying(playing: Boolean) {
        try {
            if (playing) requestNotificationPermissionIfNeeded()
            SonoraPlaybackCoordinator.ensureServiceStarted(activity, requireForeground = playing) { svc ->
                svc.playPause(playing)
            }
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "setPlaying failed", err)
        }
    }

    @JavascriptInterface
    fun stop() {
        try {
            SonoraPlaybackCoordinator.service?.let { svc ->
                activity.runOnUiThread { svc.stopPlayback() }
            }
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "stop failed", err)
        }
    }

    @JavascriptInterface
    fun seekTo(positionMs: Long) {
        try {
            SonoraPlaybackCoordinator.ensureServiceStarted(activity) { svc ->
                svc.seekToMs(positionMs)
            }
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "seekTo failed", err)
        }
    }

    @JavascriptInterface
    fun next() {
        try {
            SonoraPlaybackCoordinator.ensureServiceStarted(activity) { svc ->
                svc.skipNext()
            }
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "next failed", err)
        }
    }

    @JavascriptInterface
    fun previous() {
        try {
            SonoraPlaybackCoordinator.ensureServiceStarted(activity) { svc ->
                svc.skipPrevious()
            }
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "previous failed", err)
        }
    }

    @JavascriptInterface
    fun setVolume(volume: Float, muted: Boolean) {
        try {
            SonoraPlaybackCoordinator.ensureServiceStarted(activity) { svc ->
                svc.setVolumeAndMute(volume, muted)
            }
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "setVolume failed", err)
        }
    }

    @JavascriptInterface
    fun setSpeed(speed: Float) {
        try {
            SonoraPlaybackCoordinator.ensureServiceStarted(activity) { svc ->
                svc.setPlaybackSpeed(speed)
            }
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "setSpeed failed", err)
        }
    }

    @JavascriptInterface
    fun setShuffleRepeat(shuffle: Boolean, repeatMode: String) {
        try {
            SonoraPlaybackCoordinator.ensureServiceStarted(activity) { svc ->
                svc.setShuffleAndRepeat(shuffle, repeatMode)
            }
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "setShuffleRepeat failed", err)
        }
    }

    @JavascriptInterface
    fun setAutoplayEnabled(enabled: Boolean) {
        try {
            RemoteServerPrefs.setAutoplayEnabled(activity.applicationContext, enabled)
            SonoraPlaybackCoordinator.service?.setAutoplayEnabled(enabled)
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "setAutoplayEnabled failed", err)
        }
    }

    @JavascriptInterface
    fun getAutoplayEnabled(): Boolean {
        return try {
            RemoteServerPrefs.getAutoplayEnabled(activity.applicationContext)
        } catch (_: Throwable) {
            true
        }
    }

    @JavascriptInterface
    fun setSleepTimerEndOfTrack(enabled: Boolean) {
        try {
            SonoraPlaybackCoordinator.ensureServiceStarted(activity) { svc ->
                svc.setSleepTimerEndOfTrack(enabled)
            }
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "setSleepTimerEndOfTrack failed", err)
        }
    }

    @JavascriptInterface
    fun setDsp(dspJson: String) {
        try {
            val obj = JSONObject(dspJson)
            SonoraPlaybackCoordinator.ensureServiceStarted(activity) { svc ->
                svc.applyDspSettings(obj)
            }
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "setDsp failed", err)
        }
    }

    @JavascriptInterface
    fun getSnapshotJson(): String {
        return try {
            SonoraPlaybackCoordinator.latestSnapshotJson
        } catch (_: Throwable) {
            """{"status":"stopped","positionMs":0,"durationMs":0}"""
        }
    }

    @JavascriptInterface
    fun getFullPlaybackSnapshot(): String {
        return try {
            SonoraPlaybackCoordinator.getAdjustedFullSnapshotJson()
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "getFullPlaybackSnapshot failed", err)
            """{"currentTrack":null,"queue":[],"currentIndex":-1,"status":"stopped","isPlaying":false,"positionMs":0,"durationMs":0}"""
        }
    }

    // =========================================================================
    // Android Local Music: MediaStore Scan & Storage Access Framework Pickers
    // =========================================================================

    @JavascriptInterface
    fun scanDeviceMusic() {
        try {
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
                    try {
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
                    } catch (err: Throwable) {
                        Log.e("SonoraBridge", "scanDeviceMusic permission request failed", err)
                    }
                }
            }
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "scanDeviceMusic failed", err)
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
        try {
            activity.runOnUiThread {
                try {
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
                            try {
                                val tracks = SonoraLocalMusicScanner.scanSafFolderTree(activity.applicationContext, treeUri)
                                val label = treeUri.lastPathSegment?.substringAfterLast(':') ?: "Android Music Folder"
                                val payload = JSONObject().apply {
                                    put("ok", true)
                                    put("source", "saf_folder")
                                    put("folderLabel", "Folder: $label")
                                    put("tracks", tracks)
                                }.toString()
                                emitEventToWebView("sonora:android-scan-result", payload)
                            } catch (err: Throwable) {
                                Log.e("SonoraBridge", "pickSafMusicFolder scan failed", err)
                            }
                        }
                    }
                } catch (err: Throwable) {
                    Log.e("SonoraBridge", "pickSafMusicFolder launch failed", err)
                }
            }
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "pickSafMusicFolder failed", err)
        }
    }

    @JavascriptInterface
    fun pickSafAudioFiles() {
        try {
            activity.runOnUiThread {
                try {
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
                            try {
                                val tracks = SonoraLocalMusicScanner.scanSafFiles(activity.applicationContext, uris)
                                val payload = JSONObject().apply {
                                    put("ok", true)
                                    put("source", "saf_files")
                                    put("folderLabel", "Imported Audio Files")
                                    put("tracks", tracks)
                                }.toString()
                                emitEventToWebView("sonora:android-scan-result", payload)
                            } catch (err: Throwable) {
                                Log.e("SonoraBridge", "pickSafAudioFiles scan failed", err)
                            }
                        }
                    }
                } catch (err: Throwable) {
                    Log.e("SonoraBridge", "pickSafAudioFiles launch failed", err)
                }
            }
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "pickSafAudioFiles failed", err)
        }
    }

    // =========================================================================
    // System Chrome & Tactile Haptics
    // =========================================================================

    @JavascriptInterface
    fun performHaptic() {
        try {
            activity.runOnUiThread {
                try {
                    webView.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                } catch (err: Throwable) {
                    Log.e("SonoraBridge", "performHaptic UI call failed", err)
                }
            }
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "performHaptic failed", err)
        }
    }

    @JavascriptInterface
    fun triggerHaptic(type: String) {
        try {
            val code = when (type.lowercase().trim()) {
                "tick" -> HapticFeedbackConstants.CLOCK_TICK
                "confirm" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    HapticFeedbackConstants.CONFIRM
                } else {
                    HapticFeedbackConstants.CONTEXT_CLICK
                }
                "heavy" -> HapticFeedbackConstants.LONG_PRESS
                "reject" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    HapticFeedbackConstants.REJECT
                } else {
                    HapticFeedbackConstants.LONG_PRESS
                }
                else -> HapticFeedbackConstants.CLOCK_TICK
            }
            activity.runOnUiThread {
                try {
                    webView.performHapticFeedback(code)
                } catch (err: Throwable) {
                    Log.e("SonoraBridge", "triggerHaptic UI call failed", err)
                }
            }
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "triggerHaptic failed", err)
        }
    }

    @JavascriptInterface
    fun setSystemBarColors(statusHex: String, navHex: String) {
        try {
            activity.runOnUiThread {
                try {
                    activity.window.statusBarColor = Color.parseColor(statusHex)
                    activity.window.navigationBarColor = Color.parseColor(navHex)
                } catch (err: Throwable) {
                    Log.e("SonoraBridge", "setSystemBarColors parse/apply failed", err)
                }
            }
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "setSystemBarColors failed", err)
        }
    }

    // =========================================================================
    // Configurable Primary + Backup Servers, iTunes Catalog & Official Matching
    // =========================================================================

    @JavascriptInterface
    fun getRemoteServerUrl(): String {
        return try {
            RemoteServerPrefs.getServerUrl(activity.applicationContext)
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "getRemoteServerUrl failed", err)
            ""
        }
    }

    @JavascriptInterface
    fun setRemoteServerUrl(url: String) {
        try {
            RemoteServerPrefs.setServerUrl(activity.applicationContext, url)
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "setRemoteServerUrl failed", err)
        }
    }

    @JavascriptInterface
    fun getBackupServerUrlsJson(): String {
        return try {
            val arr = JSONArray()
            RemoteServerPrefs.getBackupServerUrls(activity.applicationContext).forEach { arr.put(it) }
            arr.toString()
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "getBackupServerUrlsJson failed", err)
            "[]"
        }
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
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "setBackupServerUrlsJson failed", err)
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
    fun getPlaybackMode(): String {
        return try {
            RemoteServerPrefs.getPlaybackMode(activity.applicationContext)
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "getPlaybackMode failed", err)
            RemoteServerPrefs.MODE_ON_DEVICE
        }
    }

    @JavascriptInterface
    fun setPlaybackMode(mode: String) {
        try {
            RemoteServerPrefs.setPlaybackMode(activity.applicationContext, mode)
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "setPlaybackMode failed", err)
        }
    }

    @JavascriptInterface
    fun runPlaybackDiagnostics(requestId: String) {
        bridgeScope.launch {
            try {
                val mode = RemoteServerPrefs.getPlaybackMode(activity.applicationContext)
                val codecPref = RemoteServerPrefs.getCodecPreference(activity.applicationContext)
                val res = OnDeviceYouTubeExtractor.runSelfTest(mode, codecPref)
                val json = JSONObject().apply {
                    put("requestId", requestId)
                    put("ok", res.ok)
                    put("activeMode", if (res.activeMode == RemoteServerPrefs.MODE_REMOTE) "Remote Server" else "On-Device")
                    put("newPipeStatus", res.newPipeStatus)
                    put("audioStreamCount", res.audioStreamCount)
                    put("hasHls", res.hasHls)
                    put("topMimeType", res.topMimeType ?: JSONObject.NULL)
                    put("topBitrateKbps", res.topBitrateKbps ?: JSONObject.NULL)
                    put("httpProbeStatus", res.httpProbeStatus ?: JSONObject.NULL)
                    put("error", res.error ?: JSONObject.NULL)
                }.toString()
                emitEventToWebView("sonora:android-playback-diagnostics", json)
            } catch (err: Throwable) {
                val json = JSONObject().apply {
                    put("requestId", requestId)
                    put("ok", false)
                    put("activeMode", RemoteServerPrefs.getPlaybackMode(activity.applicationContext))
                    put("newPipeStatus", "${err.javaClass.simpleName}: ${err.localizedMessage ?: "error"}")
                    put("error", err.localizedMessage ?: "Diagnostics failed")
                }.toString()
                emitEventToWebView("sonora:android-playback-diagnostics", json)
            }
        }
    }

    private val activeRequestId = java.util.concurrent.atomic.AtomicLong(0L)

    @JavascriptInterface
    fun playTrackOnDevice(trackJson: String) {
        try {
            val reqId = "native-${System.currentTimeMillis()}"
            matchAndResolveOfficialTrack(reqId, trackJson)
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "playTrackOnDevice failed", err)
        }
    }

    @JavascriptInterface
    fun matchAndResolveOfficialTrack(requestId: String, trackJson: String) {
        val mySeq = activeRequestId.incrementAndGet()
        try {
            SonoraPlaybackService.instance?.stopAndClearForNewTrack()
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "stopAndClearForNewTrack failed", err)
        }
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
                if (activeRequestId.get() != mySeq) {
                    Log.i("SonoraPlayback", "Discarding stale resolution for '$title' (seq=$mySeq, active=${activeRequestId.get()})")
                    return@launch
                }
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
                            put("sampleRateHz", matched.stream.sampleRateHz ?: JSONObject.NULL)
                            put("sourceTag", matched.stream.sourceTag ?: JSONObject.NULL)
                            put("bitDepth", matched.stream.bitDepth ?: JSONObject.NULL)
                            put("loudnessDb", matched.stream.loudnessDb?.toDouble() ?: JSONObject.NULL)
                        })
                        val fbJson = JSONArray()
                        for (fb in matched.fallbackStreams) {
                            fbJson.put(JSONObject().apply {
                                put("url", fb.url)
                                put("mimeType", fb.mimeType ?: JSONObject.NULL)
                                put("bitrateKbps", fb.bitrateKbps ?: JSONObject.NULL)
                                put("sampleRateHz", fb.sampleRateHz ?: JSONObject.NULL)
                                put("sourceTag", fb.sourceTag ?: JSONObject.NULL)
                                put("bitDepth", fb.bitDepth ?: JSONObject.NULL)
                            })
                        }
                        put("fallbackStreams", fbJson)
                    }.onFailure { err ->
                        Log.e("SonoraPlayback", "Track resolution failed for '$title' by '$artist'", err)
                        put("ok", false)
                        put("errorCode", if (err is ServerUrlNotConfiguredException) "no_server_url" else "stream_error")
                        put("error", err.localizedMessage ?: "Could not match an official audio stream.")
                    }
                }.toString()
                emitEventToWebView("sonora:android-official-match", json)
            } catch (err: Throwable) {
                if (activeRequestId.get() != mySeq) return@launch
                Log.e("SonoraPlayback", "matchAndResolveOfficialTrack threw", err)
                val json = JSONObject().apply {
                    put("requestId", requestId)
                    put("ok", false)
                    put("errorCode", "stream_error")
                    put("error", "${err.javaClass.simpleName}: ${err.localizedMessage ?: "Invalid official track request."}")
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
        loadNativeLyricsWithAlbum(requestId, title, artist, "", durationMs, forceRefresh)
    }

    @JavascriptInterface
    fun loadNativeLyricsWithAlbum(
        requestId: String,
        title: String,
        artist: String,
        album: String,
        durationMs: Long,
        forceRefresh: Boolean
    ) {
        bridgeScope.launch {
            try {
                val repo = LyricsRepository(activity.applicationContext)
                val state = repo.loadLyrics(title, artist, durationMs, forceRefresh, album)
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
                    put("rawSyncedLrc", state.rawSyncedLrc ?: JSONObject.NULL)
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
                    put("rawSyncedLrc", JSONObject.NULL)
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

    @JavascriptInterface
    fun getLyricsOffsetMs(canonicalId: String): Long {
        val cleanId = canonicalId.trim()
        if (cleanId.isEmpty()) return 0L
        cachedLyricsOffsets[cleanId]?.let { return it }
        bridgeScope.launch(Dispatchers.IO) {
            runCatching {
                val v = SonoraDatabase.getInstance(activity.applicationContext)
                    .lyricsOffsetDao()
                    .getOffsetMs(cleanId) ?: 0L
                cachedLyricsOffsets[cleanId] = v
            }
        }
        return 0L
    }

    @JavascriptInterface
    fun setLyricsOffsetMs(canonicalId: String, offsetMs: Long) {
        val cleanId = canonicalId.trim()
        if (cleanId.isEmpty()) return
        val clamped = offsetMs.coerceIn(-5000L, 5000L)
        cachedLyricsOffsets[cleanId] = clamped
        bridgeScope.launch(Dispatchers.IO) {
            try {
                val dao = SonoraDatabase.getInstance(activity.applicationContext).lyricsOffsetDao()
                if (clamped == 0L) {
                    dao.deleteById(cleanId)
                } else {
                    dao.upsert(
                        app.sonora.desktop.db.LyricsOffsetEntity(
                            canonicalId = cleanId,
                            offsetMs = clamped,
                            updatedAt = System.currentTimeMillis()
                        )
                    )
                }
            } catch (_: Throwable) {
            }
        }
    }

    @JavascriptInterface
    fun getHighResLocalArtwork(requestId: String, contentUri: String) {
        bridgeScope.launch {
            val dataUrl = try {
                if (contentUri.isNotBlank()) {
                    SonoraLocalMusicScanner.extractHighResLocalArtworkDataUrl(
                        activity.applicationContext,
                        Uri.parse(contentUri.trim()),
                        maxSide = 1200
                    )
                } else null
            } catch (_: Throwable) {
                null
            }
            val payload = JSONObject().apply {
                put("requestId", requestId)
                put("contentUri", contentUri)
                put("dataUrl", dataUrl ?: JSONObject.NULL)
            }.toString()
            emitEventToWebView("sonora:android-local-artwork", payload)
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
        refreshOfflineDownloadsCacheAsync()
        return cachedOfflineDownloadsJson
    }

    @JavascriptInterface
    fun removeOfflineDownload(trackId: String) {
        cachedOfflinePaths.remove(trackId)
        bridgeScope.launch(Dispatchers.IO) {
            try {
                OfflineDownloadManager.removeDownload(activity.applicationContext, trackId)
                cachedOfflineDownloadsJson = buildOfflineDownloadsJson()
            } catch (err: Throwable) {
                Log.e("SonoraBridge", "removeOfflineDownload failed", err)
            }
        }
    }

    @JavascriptInterface
    fun getOfflineAudioPath(trackId: String): String {
        if (trackId.isBlank()) return ""
        cachedOfflinePaths[trackId]?.let { return it }
        bridgeScope.launch(Dispatchers.IO) {
            runCatching {
                val uri = OfflineDownloadManager.getLocalAudioUri(activity.applicationContext, trackId) ?: ""
                cachedOfflinePaths[trackId] = uri
            }
        }
        return ""
    }

    // =========================================================================
    // Room DB Listening Stats (Mini-Wrapped / Listening Insights)
    // =========================================================================

    @JavascriptInterface
    fun getListeningStatsJson(): String {
        refreshListeningStatsCacheAsync(emit = true)
        return cachedListeningStatsJson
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
    fun getRelatedTracks(requestId: String, videoIdOrTrackJson: String, limit: Int) {
        bridgeScope.launch {
            try {
                val raw = SonoraRecommendationEngine.getRelatedTracks(
                    context = activity.applicationContext,
                    videoIdOrTrackJson = videoIdOrTrackJson,
                    limit = limit
                )
                val obj = JSONObject(raw)
                obj.put("requestId", requestId)
                emitEventToWebView("sonora:android-related-tracks", obj.toString())
            } catch (err: Throwable) {
                Log.e("SonoraBridge", "getRelatedTracks failed", err)
                val fallback = JSONObject().apply {
                    put("requestId", requestId)
                    put("ok", false)
                    put("tracks", JSONArray())
                    put("error", err.localizedMessage ?: "Failed to load related tracks.")
                }.toString()
                emitEventToWebView("sonora:android-related-tracks", fallback)
            }
        }
    }

    @JavascriptInterface
    fun searchTrendingYouTubeMusic(requestId: String, queriesJson: String, limit: Int) {
        bridgeScope.launch {
            try {
                val arr = JSONArray(queriesJson)
                val queries = mutableListOf<String>()
                for (i in 0 until arr.length()) {
                    val q = arr.optString(i).trim()
                    if (q.isNotEmpty()) queries.add(q)
                }
                val raw = SonoraRecommendationEngine.searchTrendingMusic(
                    context = activity.applicationContext,
                    queries = queries,
                    limit = limit
                )
                val obj = JSONObject(raw)
                obj.put("requestId", requestId)
                emitEventToWebView("sonora:android-yt-trending", obj.toString())
            } catch (err: Throwable) {
                Log.e("SonoraBridge", "searchTrendingYouTubeMusic failed", err)
                val fallback = JSONObject().apply {
                    put("requestId", requestId)
                    put("ok", false)
                    put("tracks", JSONArray())
                    put("error", err.localizedMessage ?: "Failed to load trending music.")
                }.toString()
                emitEventToWebView("sonora:android-yt-trending", fallback)
            }
        }
    }

    @JavascriptInterface
    fun fetchGlobalDeezerCharts(requestId: String) {
        bridgeScope.launch {
            try {
                val raw = SonoraRecommendationEngine.fetchGlobalDeezerCharts()
                val obj = JSONObject(raw)
                obj.put("requestId", requestId)
                emitEventToWebView("sonora:android-deezer-charts", obj.toString())
            } catch (err: Throwable) {
                Log.e("SonoraBridge", "fetchGlobalDeezerCharts failed", err)
                val fallback = JSONObject().apply {
                    put("requestId", requestId)
                    put("ok", false)
                    put("source", "error")
                    put("albums", JSONArray())
                    put("songs", JSONArray())
                    put("error", err.localizedMessage ?: "Failed to load global charts.")
                }.toString()
                emitEventToWebView("sonora:android-deezer-charts", fallback)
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
        refreshCacheSummaryCacheAsync(emit = true)
        return cachedCacheSummaryJson
    }

    @JavascriptInterface
    fun clearAppCache(): String {
        cachedOfflinePaths.clear()
        cachedOfflineDownloadsJson = """{"items":[],"totalBytes":0}"""
        cachedCacheSummaryJson =
            """{"offlineBytes":0,"offlineCount":0,"lyricsBytes":0,"lyricsCount":0,"streamCacheBytes":0,"cacheCapMb":2048}"""
        bridgeScope.launch(Dispatchers.IO) {
            try {
                val ctx = activity.applicationContext
                val db = SonoraDatabase.getInstance(ctx)
                db.lyricsDao().clearAll()
                db.lyricsTranslationDao().clearAll()
                db.offlineDownloadDao().clearAll()
                db.downloadedTrackDao().clearAll()
                java.io.File(ctx.filesDir, "offline_audio").deleteRecursively()
                java.io.File(ctx.filesDir, "offline_art").deleteRecursively()
                ctx.getExternalFilesDir(Environment.DIRECTORY_MUSIC)?.let {
                    java.io.File(it, "sonora_offline").deleteRecursively()
                }
                ctx.getExternalFilesDir(Environment.DIRECTORY_PICTURES)?.let {
                    java.io.File(it, "sonora_offline_art").deleteRecursively()
                }
                SonoraMediaCache.clearAudioCache(ctx)
                refreshCacheSummaryCacheAsync(emit = true)
            } catch (err: Throwable) {
                Log.e("SonoraBridge", "clearAppCache failed", err)
            }
        }
        return """{"ok":true,"queued":true}"""
    }

    // =========================================================================
    // Room DB Lyrics Translation Service (Chunked GTX + Cache)
    // =========================================================================

    @JavascriptInterface
    fun requestLyricsTranslation(canonicalId: String, targetLang: String, linesJson: String) {
        bridgeScope.launch {
            try {
                val linesArr = JSONArray(linesJson)
                val lines = List(linesArr.length()) { idx -> linesArr.optString(idx, "") }
                val res = LyricsTranslator.translateLines(
                    context = activity.applicationContext,
                    canonicalId = canonicalId,
                    targetLang = targetLang,
                    lines = lines
                )
                val trArr = JSONArray()
                res.translations.forEach { trArr.put(it) }
                val prArr = JSONArray()
                res.pronunciations.forEach { prArr.put(it) }
                val payload = JSONObject().apply {
                    put("ok", res.ok)
                    put("canonicalId", res.canonicalId)
                    put("targetLang", res.targetLang)
                    put("fromCache", res.fromCache)
                    put("translations", trArr)
                    put("pronunciations", prArr)
                    put("error", res.error ?: JSONObject.NULL)
                }.toString()
                emitEventToWebView("sonora-lyrics-translated", payload)
            } catch (err: Throwable) {
                val payload = JSONObject().apply {
                    put("ok", false)
                    put("canonicalId", canonicalId)
                    put("targetLang", targetLang)
                    put("fromCache", false)
                    put("translations", JSONArray())
                    put("pronunciations", JSONArray())
                    put("error", err.localizedMessage ?: "Translation unavailable")
                }.toString()
                emitEventToWebView("sonora-lyrics-translated", payload)
            }
        }
    }

    // =========================================================================
    // Room DB Pinned Library Items (Up to 6 Pins)
    // =========================================================================

    private fun serializePinnedItems(items: List<PinnedItemEntity>): JSONArray {
        val arr = JSONArray()
        for (it in items) {
            arr.put(JSONObject().apply {
                put("pinId", it.pinId)
                put("itemType", it.itemType)
                put("itemId", it.itemId)
                put("title", it.title)
                put("subtitle", it.subtitle)
                put("artworkUrl", it.artworkUrl ?: JSONObject.NULL)
                put("collectionId", it.collectionId ?: JSONObject.NULL)
                put("position", it.position)
                put("pinnedAt", it.pinnedAt)
            })
        }
        return arr
    }

    @JavascriptInterface
    fun getPinnedItems(): String {
        refreshPinnedItemsCacheAsync(emit = true)
        return cachedPinnedItemsJson
    }

    @JavascriptInterface
    fun pinItem(itemJson: String): String {
        return try {
            val o = JSONObject(itemJson)
            val itemType = o.optString("itemType", "PLAYLIST").uppercase().ifBlank { "PLAYLIST" }
            val itemId = o.optString("itemId", "").trim()
            val pinId = o.optString("pinId", "$itemType:$itemId").trim()
            if (itemId.isEmpty() || pinId.isEmpty()) {
                return """{"ok":false,"error":"Missing pin itemId"}"""
            }
            bridgeScope.launch(Dispatchers.IO) {
                try {
                    val dao = SonoraDatabase.getInstance(activity.applicationContext).pinnedItemDao()
                    val existing = dao.getById(pinId)
                    val allBefore = dao.getAll()
                    if (existing == null && allBefore.size >= 6) {
                        val resp = JSONObject().apply {
                            put("ok", false)
                            put("errorCode", "max_pins")
                            put("error", "You can pin up to 6 items. Unpin one to add another.")
                            put("count", allBefore.size)
                            put("items", serializePinnedItems(allBefore))
                        }.toString()
                        cachedPinnedItemsJson = JSONObject().apply {
                            put("ok", true)
                            put("count", allBefore.size)
                            put("items", serializePinnedItems(allBefore))
                        }.toString()
                        emitEventToWebView("sonora:android-pinned-items", resp)
                        return@launch
                    }
                    val position = existing?.position ?: allBefore.size.coerceAtMost(5)
                    dao.upsert(
                        PinnedItemEntity(
                            pinId = pinId,
                            itemType = itemType,
                            itemId = itemId,
                            title = o.optString("title", "Pinned item").ifBlank { "Pinned item" },
                            subtitle = o.optString("subtitle", ""),
                            artworkUrl = o.optString("artworkUrl").takeIf { it.isNotBlank() && it != "null" },
                            collectionId = o.optString("collectionId").takeIf { it.isNotBlank() && it != "null" },
                            position = position,
                            pinnedAt = existing?.pinnedAt ?: System.currentTimeMillis()
                        )
                    )
                    val all = dao.getAll()
                    val resp = JSONObject().apply {
                        put("ok", true)
                        put("pinId", pinId)
                        put("count", all.size)
                        put("items", serializePinnedItems(all))
                    }.toString()
                    cachedPinnedItemsJson = resp
                    emitEventToWebView("sonora:android-pinned-items", resp)
                } catch (err: Throwable) {
                    android.util.Log.e("SonoraLibrary", "pinItem async failed", err)
                }
            }
            JSONObject().apply {
                put("ok", true)
                put("queued", true)
                put("pinId", pinId)
            }.toString()
        } catch (err: Throwable) {
            android.util.Log.e("SonoraLibrary", "pinItem failed", err)
            JSONObject().apply {
                put("ok", false)
                put("error", err.localizedMessage ?: "Failed to pin item")
            }.toString()
        }
    }

    @JavascriptInterface
    fun unpinItem(pinId: String): String {
        val cleanId = pinId.trim()
        if (cleanId.isEmpty()) return """{"ok":false,"error":"Missing pinId"}"""
        bridgeScope.launch(Dispatchers.IO) {
            try {
                val dao = SonoraDatabase.getInstance(activity.applicationContext).pinnedItemDao()
                dao.deleteById(cleanId)
                val remaining = dao.getAll()
                remaining.forEachIndexed { idx, item ->
                    if (item.position != idx) dao.updatePosition(item.pinId, idx)
                }
                val all = dao.getAll()
                val resp = JSONObject().apply {
                    put("ok", true)
                    put("pinId", cleanId)
                    put("count", all.size)
                    put("items", serializePinnedItems(all))
                }.toString()
                cachedPinnedItemsJson = resp
                emitEventToWebView("sonora:android-pinned-items", resp)
            } catch (err: Throwable) {
                android.util.Log.e("SonoraLibrary", "unpinItem async failed", err)
            }
        }
        return JSONObject().apply {
            put("ok", true)
            put("queued", true)
            put("pinId", cleanId)
        }.toString()
    }

    @JavascriptInterface
    fun reorderPinnedItems(pinIdsJson: String): String {
        return try {
            val arr = JSONArray(pinIdsJson)
            val ids = mutableListOf<String>()
            for (i in 0 until arr.length()) {
                val id = arr.optString(i, "").trim()
                if (id.isNotEmpty()) ids.add(id)
            }
            bridgeScope.launch(Dispatchers.IO) {
                try {
                    val dao = SonoraDatabase.getInstance(activity.applicationContext).pinnedItemDao()
                    ids.forEachIndexed { idx, id -> dao.updatePosition(id, idx) }
                    val all = dao.getAll()
                    val resp = JSONObject().apply {
                        put("ok", true)
                        put("count", all.size)
                        put("items", serializePinnedItems(all))
                    }.toString()
                    cachedPinnedItemsJson = resp
                    emitEventToWebView("sonora:android-pinned-items", resp)
                } catch (err: Throwable) {
                    android.util.Log.e("SonoraLibrary", "reorderPinnedItems async failed", err)
                }
            }
            """{"ok":true,"queued":true}"""
        } catch (err: Throwable) {
            android.util.Log.e("SonoraLibrary", "reorderPinnedItems failed", err)
            JSONObject().apply {
                put("ok", false)
                put("error", err.localizedMessage ?: "Failed to reorder pins")
            }.toString()
        }
    }

    // =========================================================================
    // Haptic Patterns, Gyro Control & 2026 Replay PNG Export (MediaStore)
    // =========================================================================

    @JavascriptInterface
    fun performHapticPattern(patternName: String) {
        try {
            activity.runOnUiThread {
                try {
                    val vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                        val mgr = activity.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
                        mgr?.defaultVibrator
                    } else {
                        @Suppress("DEPRECATION")
                        activity.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
                    }
                    if (vibrator == null || !vibrator.hasVibrator()) {
                        webView.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                        return@runOnUiThread
                    }
                    when (patternName.lowercase()) {
                        "double" -> vibrator.vibrate(
                            VibrationEffect.createWaveform(longArrayOf(0, 18, 55, 22), intArrayOf(0, 160, 0, 185), -1)
                        )
                        "countdown" -> vibrator.vibrate(
                            VibrationEffect.createOneShot(24, 150)
                        )
                        "midnight_fireworks" -> vibrator.vibrate(
                            VibrationEffect.createWaveform(
                                longArrayOf(0, 45, 70, 55, 80, 95, 110, 140),
                                intArrayOf(0, 180, 0, 210, 0, 235, 0, 255),
                                -1
                            )
                        )
                        else -> webView.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                    }
                } catch (_: Throwable) {
                    try {
                        webView.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                    } catch (_: Throwable) {
                    }
                }
            }
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "performHapticPattern failed", err)
        }
    }

    @JavascriptInterface
    fun setGyroEnabled(enabled: Boolean) {
        try {
            activity.setGyroEnabled(enabled)
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "setGyroEnabled failed", err)
        }
    }

    @JavascriptInterface
    fun saveReplayCardPng(requestId: String, base64Png: String, filename: String) {
        bridgeScope.launch {
            try {
                val cleanB64 = base64Png.substringAfter("base64,", base64Png).trim()
                val bytes = Base64.decode(cleanB64, Base64.DEFAULT)
                val safeName = filename.replace(Regex("[^a-zA-Z0-9._-]"), "_").ifBlank { "sonora_2026_replay.png" }

                val values = ContentValues().apply {
                    put(MediaStore.Images.Media.DISPLAY_NAME, safeName)
                    put(MediaStore.Images.Media.MIME_TYPE, "image/png")
                    put(MediaStore.Images.Media.RELATIVE_PATH, "${Environment.DIRECTORY_PICTURES}/Sonora")
                    put(MediaStore.Images.Media.IS_PENDING, 1)
                }

                val resolver = activity.contentResolver
                val uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
                    ?: throw IllegalStateException("Could not create MediaStore entry")

                resolver.openOutputStream(uri)?.use { out ->
                    out.write(bytes)
                    out.flush()
                } ?: throw IllegalStateException("Could not open output stream")

                values.clear()
                values.put(MediaStore.Images.Media.IS_PENDING, 0)
                resolver.update(uri, values, null, null)

                emitEventToWebView(
                    "sonora:android-save-image",
                    JSONObject().apply {
                        put("requestId", requestId)
                        put("ok", true)
                        put("uri", uri.toString())
                        put("filename", safeName)
                    }.toString()
                )
            } catch (err: Throwable) {
                emitEventToWebView(
                    "sonora:android-save-image",
                    JSONObject().apply {
                        put("requestId", requestId)
                        put("ok", false)
                        put("error", err.localizedMessage ?: "Failed to save image")
                    }.toString()
                )
            }
        }
    }

    // =========================================================================
    // Room DB Liked Songs (Single Source of Truth + MediaSession + Widget Sync)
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
        refreshLikedSongsCacheAsync(emit = true)
        return cachedLikedSongsJson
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
                cachedLikedSongsJson = payload
                emitEventToWebView("sonora:android-liked-songs", payload)
                SonoraPlaybackCoordinator.service?.syncLikeStatusFromBridge(canonicalId, nextLiked)
                SonoraWidgetProvider.pushUpdate(activity.applicationContext)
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

    // =========================================================================
    // v0.5.6 Audiophile Controls, SimpleCache, Inspector, OpenSubsonic & SAF Backup
    // =========================================================================

    @JavascriptInterface
    fun getAudioCodecPreference(): String {
        return try {
            RemoteServerPrefs.getCodecPreference(activity.applicationContext)
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "getAudioCodecPreference failed", err)
            RemoteServerPrefs.CODEC_OPUS
        }
    }

    @JavascriptInterface
    fun setAudioCodecPreference(pref: String) {
        try {
            val clean = RemoteServerPrefs.setCodecPreference(activity.applicationContext, pref)
            PlaybackLogBuffer.log(source = "Settings", message = "Audio codec preference set to $clean")
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "setAudioCodecPreference failed", err)
        }
    }

    @JavascriptInterface
    fun getAudioAdvancedPrefsJson(): String {
        return try {
            val ctx = activity.applicationContext
            JSONObject().apply {
                put("codecPref", RemoteServerPrefs.getCodecPreference(ctx))
                put("skipSilenceEnabled", RemoteServerPrefs.getSkipSilenceEnabled(ctx))
                put("usbBitPerfectEnabled", RemoteServerPrefs.getUsbBitPerfectEnabled(ctx))
                put("normalizationEnabled", RemoteServerPrefs.getNormalizationEnabled(ctx))
                put("cacheCapMb", SonoraMediaCache.getCacheCapMb(ctx))
                put("sdkInt", Build.VERSION.SDK_INT)
            }.toString()
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "getAudioAdvancedPrefsJson failed", err)
            """{"codecPref":"opus","skipSilenceEnabled":false,"usbBitPerfectEnabled":false,"normalizationEnabled":false,"cacheCapMb":2048,"sdkInt":${Build.VERSION.SDK_INT}}"""
        }
    }

    @JavascriptInterface
    fun setSkipSilenceEnabled(enabled: Boolean) {
        try {
            RemoteServerPrefs.setSkipSilenceEnabled(activity.applicationContext, enabled)
            SonoraPlaybackCoordinator.ensureServiceStarted(activity.applicationContext) { svc ->
                svc.setSkipSilenceEnabled(enabled)
            }
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "setSkipSilenceEnabled failed", err)
        }
    }

    @JavascriptInterface
    fun setUsbBitPerfectEnabled(enabled: Boolean) {
        try {
            RemoteServerPrefs.setUsbBitPerfectEnabled(activity.applicationContext, enabled)
            SonoraPlaybackCoordinator.ensureServiceStarted(activity.applicationContext) { svc ->
                svc.setUsbBitPerfectEnabled(enabled)
            }
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "setUsbBitPerfectEnabled failed", err)
        }
    }

    @JavascriptInterface
    fun setSleepTimerDurationMs(durationMs: Long) {
        try {
            SonoraPlaybackCoordinator.ensureServiceStarted(activity.applicationContext) { svc ->
                svc.setSleepTimerDurationMs(durationMs.coerceAtLeast(0L))
            }
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "setSleepTimerDurationMs failed", err)
        }
    }

    @JavascriptInterface
    fun getAudioCacheCapMb(): Long {
        return try {
            SonoraMediaCache.getCacheCapMb(activity.applicationContext)
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "getAudioCacheCapMb failed", err)
            2048L
        }
    }

    @JavascriptInterface
    fun setAudioCacheCapMb(capMb: Long) {
        try {
            SonoraMediaCache.setCacheCapMb(activity.applicationContext, capMb)
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "setAudioCacheCapMb failed", err)
        }
    }

    @JavascriptInterface
    fun clearAudioStreamCache(): String {
        return try {
            val freed = SonoraMediaCache.clearAudioCache(activity.applicationContext)
            JSONObject().apply {
                put("ok", true)
                put("freedBytes", freed)
            }.toString()
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "clearAudioStreamCache failed", err)
            JSONObject().apply {
                put("ok", false)
                put("error", err.localizedMessage ?: "Failed to clear audio cache")
            }.toString()
        }
    }

    @JavascriptInterface
    fun getPlaybackLogsJson(): String {
        return try {
            PlaybackLogBuffer.toJsonArrayString()
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "getPlaybackLogsJson failed", err)
            "[]"
        }
    }

    @JavascriptInterface
    fun clearPlaybackLogs() {
        try {
            PlaybackLogBuffer.clear()
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "clearPlaybackLogs failed", err)
        }
    }

    @JavascriptInterface
    fun hasLocalAudioPermission(): Boolean {
        return try {
            LocalAudioRepository.hasAudioPermission(activity.applicationContext)
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "hasLocalAudioPermission failed", err)
            false
        }
    }

    @JavascriptInterface
    fun getOpenSubsonicConfigJson(): String {
        return try {
            OpenSubsonicClient.configToJson(activity.applicationContext)
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "getOpenSubsonicConfigJson failed", err)
            """{"serverUrl":"","username":"","password":"","enabled":false,"preferCloudFirst":true}"""
        }
    }

    @JavascriptInterface
    fun saveOpenSubsonicConfig(configJson: String): String {
        return try {
            val o = JSONObject(configJson)
            val saved = OpenSubsonicClient.saveConfig(
                activity.applicationContext,
                OpenSubsonicConfig(
                    serverUrl = o.optString("serverUrl", ""),
                    username = o.optString("username", ""),
                    password = o.optString("password", ""),
                    enabled = o.optBoolean("enabled", false),
                    preferCloudFirst = o.optBoolean("preferCloudFirst", true)
                )
            )
            JSONObject().apply {
                put("ok", true)
                put("serverUrl", saved.serverUrl)
                put("username", saved.username)
                put("enabled", saved.enabled)
                put("preferCloudFirst", saved.preferCloudFirst)
            }.toString()
        } catch (err: Throwable) {
            JSONObject().apply {
                put("ok", false)
                put("error", err.localizedMessage ?: "Invalid OpenSubsonic config")
            }.toString()
        }
    }

    @JavascriptInterface
    fun testOpenSubsonicConnection(requestId: String, configJson: String) {
        bridgeScope.launch {
            try {
                val o = JSONObject(configJson)
                val res = OpenSubsonicClient.testConnection(
                    rawUrl = o.optString("serverUrl", ""),
                    username = o.optString("username", ""),
                    password = o.optString("password", "")
                )
                val payload = JSONObject().apply {
                    put("requestId", requestId)
                    res.onSuccess { msg ->
                        put("ok", true)
                        put("message", msg)
                    }.onFailure { err ->
                        put("ok", false)
                        put("message", err.localizedMessage ?: "Connection failed")
                    }
                }.toString()
                emitEventToWebView("sonora:android-opensubsonic-test", payload)
            } catch (err: Throwable) {
                emitEventToWebView(
                    "sonora:android-opensubsonic-test",
                    JSONObject().apply {
                        put("requestId", requestId)
                        put("ok", false)
                        put("message", err.localizedMessage ?: "Test failed")
                    }.toString()
                )
            }
        }
    }

    @JavascriptInterface
    fun fetchOpenSubsonicLibrary(requestId: String) {
        bridgeScope.launch {
            try {
                val raw = OpenSubsonicClient.browseLibraryJson(activity.applicationContext)
                val out = JSONObject(raw).apply { put("requestId", requestId) }.toString()
                emitEventToWebView("sonora:android-opensubsonic-library", out)
            } catch (err: Throwable) {
                Log.e("SonoraBridge", "fetchOpenSubsonicLibrary failed", err)
                emitEventToWebView(
                    "sonora:android-opensubsonic-library",
                    JSONObject().apply {
                        put("requestId", requestId)
                        put("ok", false)
                        put("error", err.localizedMessage ?: "OpenSubsonic library fetch failed")
                    }.toString()
                )
            }
        }
    }

    @JavascriptInterface
    fun fetchOpenSubsonicCollectionTracks(requestId: String, kind: String, id: String) {
        bridgeScope.launch {
            try {
                val raw = OpenSubsonicClient.getCollectionTracksJson(activity.applicationContext, kind, id)
                val out = JSONObject(raw).apply { put("requestId", requestId) }.toString()
                emitEventToWebView("sonora:android-opensubsonic-tracks", out)
            } catch (err: Throwable) {
                Log.e("SonoraBridge", "fetchOpenSubsonicCollectionTracks failed", err)
                emitEventToWebView(
                    "sonora:android-opensubsonic-tracks",
                    JSONObject().apply {
                        put("requestId", requestId)
                        put("ok", false)
                        put("error", err.localizedMessage ?: "OpenSubsonic tracks fetch failed")
                    }.toString()
                )
            }
        }
    }

    @JavascriptInterface
    fun getListeningStatsForWindowJson(windowDays: Int): String {
        refreshListeningStatsWindowCacheAsync(windowDays, emit = true)
        return cachedListeningStatsWindowMap[windowDays] ?: cachedListeningStatsJson
    }

    private fun computeListeningStreakDays(timestampsDesc: List<Long>): Int {
        if (timestampsDesc.isEmpty()) return 0
        val cal = java.util.Calendar.getInstance()
        val uniqueDays = mutableSetOf<Long>()
        for (ts in timestampsDesc) {
            cal.timeInMillis = ts
            cal.set(java.util.Calendar.HOUR_OF_DAY, 0)
            cal.set(java.util.Calendar.MINUTE, 0)
            cal.set(java.util.Calendar.SECOND, 0)
            cal.set(java.util.Calendar.MILLISECOND, 0)
            uniqueDays.add(cal.timeInMillis)
        }
        val sorted = uniqueDays.sortedDescending()
        var streak = 0
        var prevDay = sorted.first()
        cal.timeInMillis = System.currentTimeMillis()
        cal.set(java.util.Calendar.HOUR_OF_DAY, 0)
        cal.set(java.util.Calendar.MINUTE, 0)
        cal.set(java.util.Calendar.SECOND, 0)
        cal.set(java.util.Calendar.MILLISECOND, 0)
        val today = cal.timeInMillis
        if ((today - prevDay) > 2L * 86_400_000L) return 0
        streak = 1
        for (i in 1 until sorted.size) {
            val d = sorted[i]
            val diff = prevDay - d
            if (diff in 43_200_000L..129_600_000L) {
                streak++
                prevDay = d
            } else if (diff > 129_600_000L) {
                break
            }
        }
        return streak
    }

    @JavascriptInterface
    fun exportLibraryBackup(requestId: String, frontendStateJson: String) {
        try {
            val dateStr = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US).format(java.util.Date())
            activity.runOnUiThread {
                try {
                    val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "application/json"
                        putExtra(Intent.EXTRA_TITLE, "sonora-backup-$dateStr.json")
                    }
                    activity.launchActivityForResult(intent) { result ->
                        val uri = if (result?.resultCode == Activity.RESULT_OK) result.data?.data else null
                        if (uri == null) {
                            emitEventToWebView(
                                "sonora:android-backup-result",
                                JSONObject().apply {
                                    put("requestId", requestId)
                                    put("ok", false)
                                    put("cancelled", true)
                                }.toString()
                            )
                            return@launchActivityForResult
                        }
                        bridgeScope.launch {
                            try {
                                val ctx = activity.applicationContext
                                val db = SonoraDatabase.getInstance(ctx)
                                val liked = db.likedSongDao().getAll()
                                val pins = db.pinnedItemDao().getAll()
                                val history = db.playHistoryDao().getAllForBackup()

                                val pinsArr = JSONArray()
                                for (p in pins) {
                                    pinsArr.put(JSONObject().apply {
                                        put("pinId", p.pinId)
                                        put("itemType", p.itemType)
                                        put("itemId", p.itemId)
                                        put("title", p.title)
                                        put("subtitle", p.subtitle)
                                        put("artworkUrl", p.artworkUrl ?: JSONObject.NULL)
                                        put("collectionId", p.collectionId ?: JSONObject.NULL)
                                        put("position", p.position)
                                        put("pinnedAt", p.pinnedAt)
                                    })
                                }

                                val histArr = JSONArray()
                                for (h in history) {
                                    histArr.put(JSONObject().apply {
                                        put("canonicalId", h.canonicalId)
                                        put("title", h.title)
                                        put("artist", h.artist)
                                        put("album", h.album)
                                        put("artworkUrl", h.artworkUrl ?: JSONObject.NULL)
                                        put("listenedMs", h.listenedMs)
                                        put("completed", h.completed)
                                        put("playedAt", h.playedAt)
                                    })
                                }

                                val root = JSONObject().apply {
                                    put("schema", "sonora-backup-v1")
                                    put("exportedAt", System.currentTimeMillis())
                                    put("likedSongs", serializeLikedSongs(liked))
                                    put("pinnedItems", pinsArr)
                                    put("playHistory", histArr)
                                    put("nativePrefs", JSONObject().apply {
                                        put("codecPref", RemoteServerPrefs.getCodecPreference(ctx))
                                        put("skipSilenceEnabled", RemoteServerPrefs.getSkipSilenceEnabled(ctx))
                                        put("usbBitPerfectEnabled", RemoteServerPrefs.getUsbBitPerfectEnabled(ctx))
                                        put("normalizationEnabled", RemoteServerPrefs.getNormalizationEnabled(ctx))
                                        put("cacheCapMb", SonoraMediaCache.getCacheCapMb(ctx))
                                        put("playbackMode", RemoteServerPrefs.getPlaybackMode(ctx))
                                    })
                                    put("frontendState", try { JSONObject(frontendStateJson) } catch (_: Throwable) { JSONObject() })
                                }

                                activity.contentResolver.openOutputStream(uri)?.use { out ->
                                    out.write(root.toString(2).toByteArray(Charsets.UTF_8))
                                    out.flush()
                                } ?: throw IllegalStateException("Could not open backup file for writing")

                                emitEventToWebView(
                                    "sonora:android-backup-result",
                                    JSONObject().apply {
                                        put("requestId", requestId)
                                        put("ok", true)
                                        put("likedCount", liked.size)
                                        put("pinnedCount", pins.size)
                                        put("historyCount", history.size)
                                    }.toString()
                                )
                            } catch (err: Throwable) {
                                emitEventToWebView(
                                    "sonora:android-backup-result",
                                    JSONObject().apply {
                                        put("requestId", requestId)
                                        put("ok", false)
                                        put("error", err.localizedMessage ?: "Export failed")
                                    }.toString()
                                )
                            }
                        }
                    }
                } catch (err: Throwable) {
                    Log.e("SonoraBridge", "exportLibraryBackup launch failed", err)
                    emitEventToWebView(
                        "sonora:android-backup-result",
                        JSONObject().apply {
                            put("requestId", requestId)
                            put("ok", false)
                            put("error", err.localizedMessage ?: "Export failed")
                        }.toString()
                    )
                }
            }
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "exportLibraryBackup failed", err)
        }
    }

    @JavascriptInterface
    fun importLibraryBackup(requestId: String) {
        try {
            activity.runOnUiThread {
                try {
                    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "application/json"
                    }
                    activity.launchActivityForResult(intent) { result ->
                        val uri = if (result?.resultCode == Activity.RESULT_OK) result.data?.data else null
                        if (uri == null) {
                            emitEventToWebView(
                                "sonora:android-restore-result",
                                JSONObject().apply {
                                    put("requestId", requestId)
                                    put("ok", false)
                                    put("cancelled", true)
                                }.toString()
                            )
                            return@launchActivityForResult
                        }
                        bridgeScope.launch {
                            try {
                                val raw = activity.contentResolver.openInputStream(uri)?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }
                                    ?: throw IllegalStateException("Could not read backup file")
                                val root = JSONObject(raw)
                                val ctx = activity.applicationContext
                                val db = SonoraDatabase.getInstance(ctx)

                                var likedCount = 0
                                root.optJSONArray("likedSongs")?.let { arr ->
                                    val dao = db.likedSongDao()
                                    for (i in 0 until arr.length()) {
                                        val o = arr.optJSONObject(i) ?: continue
                                        val cid = o.optString("canonicalId").trim()
                                        if (cid.isEmpty()) continue
                                        dao.upsert(
                                            LikedSongEntity(
                                                canonicalId = cid,
                                                title = o.optString("title", "Untitled"),
                                                artist = o.optString("artist", "Unknown Artist"),
                                                album = o.optString("album", "Single"),
                                                artworkUrl = o.optString("artworkUrl").takeIf { it.isNotBlank() && it != "null" },
                                                durationMs = o.optLong("durationMs", 0L),
                                                collectionId = o.optString("collectionId").takeIf { it.isNotBlank() && it != "null" },
                                                sourceType = o.optString("sourceType", "remote_api"),
                                                streamRef = o.optString("streamRef").takeIf { it.isNotBlank() && it != "null" },
                                                likedAt = o.optLong("likedAt", System.currentTimeMillis())
                                            )
                                        )
                                        likedCount++
                                    }
                                }

                                var pinnedCount = 0
                                root.optJSONArray("pinnedItems")?.let { arr ->
                                    val dao = db.pinnedItemDao()
                                    for (i in 0 until arr.length()) {
                                        val o = arr.optJSONObject(i) ?: continue
                                        val pid = o.optString("pinId").trim()
                                        if (pid.isEmpty()) continue
                                        dao.upsert(
                                            app.sonora.desktop.db.PinnedItemEntity(
                                                pinId = pid,
                                                itemType = o.optString("itemType", "PLAYLIST"),
                                                itemId = o.optString("itemId", pid),
                                                title = o.optString("title", "Pinned"),
                                                subtitle = o.optString("subtitle", ""),
                                                artworkUrl = o.optString("artworkUrl").takeIf { it.isNotBlank() && it != "null" },
                                                collectionId = o.optString("collectionId").takeIf { it.isNotBlank() && it != "null" },
                                                position = o.optInt("position", i),
                                                pinnedAt = o.optLong("pinnedAt", System.currentTimeMillis())
                                            )
                                        )
                                        pinnedCount++
                                    }
                                }

                                var historyCount = 0
                                root.optJSONArray("playHistory")?.let { arr ->
                                    val batch = mutableListOf<app.sonora.desktop.db.PlayHistoryEntity>()
                                    for (i in 0 until arr.length()) {
                                        val o = arr.optJSONObject(i) ?: continue
                                        val cid = o.optString("canonicalId").trim()
                                        if (cid.isEmpty()) continue
                                        batch.add(
                                            app.sonora.desktop.db.PlayHistoryEntity(
                                                canonicalId = cid,
                                                title = o.optString("title", "Untitled"),
                                                artist = o.optString("artist", "Unknown Artist"),
                                                album = o.optString("album", "Single"),
                                                artworkUrl = o.optString("artworkUrl").takeIf { it.isNotBlank() && it != "null" },
                                                listenedMs = o.optLong("listenedMs", 0L),
                                                completed = o.optBoolean("completed", false),
                                                playedAt = o.optLong("playedAt", System.currentTimeMillis())
                                            )
                                        )
                                    }
                                    if (batch.isNotEmpty()) {
                                        db.playHistoryDao().upsertAll(batch)
                                        historyCount = batch.size
                                    }
                                }

                                root.optJSONObject("nativePrefs")?.let { p ->
                                    if (p.has("codecPref")) RemoteServerPrefs.setCodecPreference(ctx, p.optString("codecPref"))
                                    if (p.has("skipSilenceEnabled")) RemoteServerPrefs.setSkipSilenceEnabled(ctx, p.optBoolean("skipSilenceEnabled"))
                                    if (p.has("usbBitPerfectEnabled")) RemoteServerPrefs.setUsbBitPerfectEnabled(ctx, p.optBoolean("usbBitPerfectEnabled"))
                                    if (p.has("normalizationEnabled")) RemoteServerPrefs.setNormalizationEnabled(ctx, p.optBoolean("normalizationEnabled"))
                                    if (p.has("cacheCapMb")) SonoraMediaCache.setCacheCapMb(ctx, p.optLong("cacheCapMb", 2048L))
                                    if (p.has("playbackMode")) RemoteServerPrefs.setPlaybackMode(ctx, p.optString("playbackMode"))
                                }

                                val fe = root.optJSONObject("frontendState") ?: JSONObject()
                                val playlistCount = fe.optJSONArray("playlists")?.length() ?: 0

                                emitEventToWebView(
                                    "sonora:android-restore-result",
                                    JSONObject().apply {
                                        put("requestId", requestId)
                                        put("ok", true)
                                        put("likedCount", likedCount)
                                        put("pinnedCount", pinnedCount)
                                        put("historyCount", historyCount)
                                        put("playlistCount", playlistCount)
                                        put("frontendState", fe)
                                    }.toString()
                                )
                            } catch (err: Throwable) {
                                emitEventToWebView(
                                    "sonora:android-restore-result",
                                    JSONObject().apply {
                                        put("requestId", requestId)
                                        put("ok", false)
                                        put("error", err.localizedMessage ?: "Import failed")
                                    }.toString()
                                )
                            }
                        }
                    }
                } catch (err: Throwable) {
                    Log.e("SonoraBridge", "importLibraryBackup launch failed", err)
                    emitEventToWebView(
                        "sonora:android-restore-result",
                        JSONObject().apply {
                            put("requestId", requestId)
                            put("ok", false)
                            put("error", err.localizedMessage ?: "Import failed")
                        }.toString()
                    )
                }
            }
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "importLibraryBackup failed", err)
        }
    }

    // =========================================================================
    // Wi-Fi Detection, Per-Device EQ Profiles & Native Lyric Card Share Sheet
    // =========================================================================

    @JavascriptInterface
    fun isOnWifi(): Boolean {
        return try {
            val cm = activity.applicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
                ?: return false
            val active = cm.activeNetwork ?: return false
            val caps = cm.getNetworkCapabilities(active) ?: return false
            caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
        } catch (_: Throwable) {
            false
        }
    }

    @JavascriptInterface
    fun getAudioRouteState(): String {
        return try {
            audioRouteMonitor.buildStateJson(appliedProfile = null, changed = false).toString()
        } catch (err: Throwable) {
            JSONObject().apply {
                put("route", SonoraAudioRouteMonitor.ROUTE_SPEAKER)
                put("label", "Phone Speaker")
                put("autoSwitchEnabled", true)
                put("profiles", JSONObject())
                put("changed", false)
            }.toString()
        }
    }

    @JavascriptInterface
    fun setDeviceEqAutoSwitch(enabled: Boolean): String {
        return try {
            audioRouteMonitor.setAutoSwitchEnabled(enabled).toString()
        } catch (_: Throwable) {
            getAudioRouteState()
        }
    }

    @JavascriptInterface
    fun saveDeviceEqProfile(routeKey: String, profileJson: String): String {
        return try {
            audioRouteMonitor.saveProfile(routeKey, profileJson).toString()
        } catch (_: Throwable) {
            getAudioRouteState()
        }
    }

    @JavascriptInterface
    fun shareImageBase64(requestId: String, base64Png: String, title: String) {
        bridgeScope.launch {
            try {
                val cleanB64 = base64Png.substringAfter("base64,", base64Png).trim()
                val bytes = Base64.decode(cleanB64, Base64.DEFAULT)
                val outFile = File(activity.cacheDir, "sonora_lyric_card.png")
                outFile.writeBytes(bytes)
                val uri = FileProvider.getUriForFile(
                    activity,
                    "${activity.packageName}.fileprovider",
                    outFile
                )
                val shareIntent = Intent(Intent.ACTION_SEND).apply {
                    type = "image/png"
                    putExtra(Intent.EXTRA_STREAM, uri)
                    putExtra(Intent.EXTRA_TEXT, title.ifBlank { "Shared from SONORA" })
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                activity.runOnUiThread {
                    try {
                        val chooser = Intent.createChooser(shareIntent, "Share Lyric Card")
                        chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        activity.startActivity(chooser)
                    } catch (err: Throwable) {
                        Log.e("SonoraShare", "Could not launch Share Sheet", err)
                    }
                }
                emitEventToWebView(
                    "sonora:android-share-image",
                    JSONObject().apply {
                        put("requestId", requestId)
                        put("ok", true)
                    }.toString()
                )
            } catch (err: Throwable) {
                Log.e("SonoraShare", "shareImageBase64 failed", err)
                emitEventToWebView(
                    "sonora:android-share-image",
                    JSONObject().apply {
                        put("requestId", requestId)
                        put("ok", false)
                        put("error", err.localizedMessage ?: "Share failed")
                    }.toString()
                )
            }
        }
    }

    private suspend fun buildPlaylistsJson(): String {
        val dao = SonoraDatabase.getInstance(activity.applicationContext).playlistDao()
        val lists = dao.getAllPlaylists()
        val counts = dao.getTrackCounts().associateBy { it.playlistId }
        val arr = JSONArray()
        for (pl in lists) {
            val stats = counts[pl.id]
            arr.put(JSONObject().apply {
                put("id", pl.id)
                put("name", pl.name)
                put("description", pl.description)
                put("artworkPath", pl.artworkUrl ?: JSONObject.NULL)
                put("source", pl.source)
                put("sourceUrl", pl.sourceUrl ?: JSONObject.NULL)
                put("trackCount", stats?.trackCount ?: 0)
                put("totalDurationMs", stats?.totalDurationMs ?: 0L)
                put("createdAt", pl.createdAt)
                put("updatedAt", pl.updatedAt)
            })
        }
        return JSONObject().apply {
            put("ok", true)
            put("items", arr)
        }.toString()
    }

    private suspend fun buildPlaylistTracksJson(playlistId: String): String {
        val rows = SonoraDatabase.getInstance(activity.applicationContext).playlistDao().getTracksForPlaylist(playlistId)
        val arr = JSONArray()
        for (r in rows) {
            arr.put(JSONObject().apply {
                put("id", r.canonicalId)
                put("title", r.title)
                put("artistName", r.artist)
                put("albumTitle", r.album)
                put("artworkPath", r.artworkUrl ?: JSONObject.NULL)
                put("durationMs", r.durationMs)
                put("position", r.position)
                put("addedAt", r.addedAt)
                put("sourceUri", "sonora://pending/${r.canonicalId}")
                put("providerId", if (r.canonicalId.startsWith("sp:")) "spotify_import" else "remote_api")
            })
        }
        return JSONObject().apply {
            put("ok", true)
            put("playlistId", playlistId)
            put("items", arr)
        }.toString()
    }

    private fun refreshPlaylistsCacheAsync(emit: Boolean) {
        bridgeScope.launch(Dispatchers.IO) {
            runCatching {
                val fresh = buildPlaylistsJson()
                val changed = fresh != cachedPlaylistsJson
                cachedPlaylistsJson = fresh
                if (emit && changed) {
                    emitEventToWebView("sonora:android-playlists", fresh)
                }
            }
        }
    }

    private fun refreshPlaylistTracksCacheAsync(playlistId: String, emit: Boolean) {
        bridgeScope.launch(Dispatchers.IO) {
            runCatching {
                val fresh = buildPlaylistTracksJson(playlistId)
                val prev = cachedPlaylistTracksMap.put(playlistId, fresh)
                if (emit && prev != fresh) {
                    emitEventToWebView("sonora:android-playlist-tracks", fresh)
                }
            }
        }
    }

    // =========================================================================
    // Keyless Spotify Importer & Native Room Playlists (v0.6.7)
    // =========================================================================

    @JavascriptInterface
    fun importSpotifyLink(requestId: String, url: String) {
        bridgeScope.launch(Dispatchers.IO) {
            try {
                val preview = SpotifyImporter.importFromLink(url)
                emitEventToWebView("sonora:android-spotify-preview", preview.toJson(requestId))
            } catch (err: Throwable) {
                Log.e("SonoraBridge", "importSpotifyLink failed", err)
                emitEventToWebView(
                    "sonora:android-spotify-preview",
                    JSONObject().apply {
                        put("requestId", requestId)
                        put("ok", false)
                        put("error", err.localizedMessage ?: "Failed to import Spotify link")
                        put("tracks", JSONArray())
                    }.toString()
                )
            }
        }
    }

    @JavascriptInterface
    fun pickSpotifyCsvFile(requestId: String) {
        try {
            activity.runOnUiThread {
                try {
                    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "*/*"
                        putExtra(
                            Intent.EXTRA_MIME_TYPES,
                            arrayOf("text/csv", "text/comma-separated-values", "application/csv", "text/plain")
                        )
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }
                    activity.launchActivityForResult(intent) { result ->
                        val uri = if (result?.resultCode == Activity.RESULT_OK) result.data?.data else null
                        if (uri == null) {
                            emitEventToWebView(
                                "sonora:android-spotify-preview",
                                JSONObject().apply {
                                    put("requestId", requestId)
                                    put("ok", false)
                                    put("cancelled", true)
                                    put("tracks", JSONArray())
                                }.toString()
                            )
                            return@launchActivityForResult
                        }
                        bridgeScope.launch(Dispatchers.IO) {
                            try {
                                val fileName = runCatching {
                                    activity.contentResolver.query(uri, arrayOf(android.provider.OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                                        if (c.moveToFirst()) c.getString(0) else null
                                    }
                                }.getOrNull() ?: "Imported Playlist"
                                val rawText = activity.contentResolver.openInputStream(uri)?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
                                val preview = SpotifyImporter.parseCsvOrText(rawText, fileName)
                                emitEventToWebView("sonora:android-spotify-preview", preview.toJson(requestId))
                            } catch (err: Throwable) {
                                Log.e("SonoraBridge", "pickSpotifyCsvFile parse failed", err)
                                emitEventToWebView(
                                    "sonora:android-spotify-preview",
                                    JSONObject().apply {
                                        put("requestId", requestId)
                                        put("ok", false)
                                        put("error", err.localizedMessage ?: "Failed to read file")
                                        put("tracks", JSONArray())
                                    }.toString()
                                )
                            }
                        }
                    }
                } catch (err: Throwable) {
                    Log.e("SonoraBridge", "pickSpotifyCsvFile launch failed", err)
                    emitEventToWebView(
                        "sonora:android-spotify-preview",
                        JSONObject().apply {
                            put("requestId", requestId)
                            put("ok", false)
                            put("error", err.localizedMessage ?: "Could not open file picker")
                            put("tracks", JSONArray())
                        }.toString()
                    )
                }
            }
        } catch (err: Throwable) {
            Log.e("SonoraBridge", "pickSpotifyCsvFile failed", err)
        }
    }

    @JavascriptInterface
    fun parseSpotifyCsvText(requestId: String, suggestedName: String, rawText: String) {
        bridgeScope.launch(Dispatchers.IO) {
            try {
                val preview = SpotifyImporter.parseCsvOrText(rawText, suggestedName)
                emitEventToWebView("sonora:android-spotify-preview", preview.toJson(requestId))
            } catch (err: Throwable) {
                Log.e("SonoraBridge", "parseSpotifyCsvText failed", err)
                emitEventToWebView(
                    "sonora:android-spotify-preview",
                    JSONObject().apply {
                        put("requestId", requestId)
                        put("ok", false)
                        put("error", err.localizedMessage ?: "Failed to parse track list")
                        put("tracks", JSONArray())
                    }.toString()
                )
            }
        }
    }

    @JavascriptInterface
    fun saveSpotifyImport(requestId: String, payloadJson: String) {
        bridgeScope.launch(Dispatchers.IO) {
            try {
                val obj = JSONObject(payloadJson)
                val destination = obj.optString("destination", "playlist").ifBlank { "playlist" }
                val name = obj.optString("name", "Imported Playlist").ifBlank { "Imported Playlist" }
                val artworkUrl = obj.optString("artworkUrl", "").takeIf { it.isNotBlank() && it != "null" }
                val sourceUrl = obj.optString("sourceUrl", "").takeIf { it.isNotBlank() && it != "null" }
                val arr = obj.optJSONArray("tracks") ?: JSONArray()
                val tracks = mutableListOf<SpotifyParsedTrack>()
                for (i in 0 until arr.length()) {
                    val t = arr.optJSONObject(i) ?: continue
                    val title = t.optString("title", "").trim()
                    if (title.isEmpty()) continue
                    val cid = t.optString("canonicalId", "").trim().ifBlank { "sp:${title.hashCode()}" }
                    tracks.add(
                        SpotifyParsedTrack(
                            canonicalId = cid,
                            spotifyTrackId = t.optString("spotifyTrackId", "").takeIf { it.isNotBlank() && it != "null" },
                            title = title,
                            artist = t.optString("artist", "Unknown Artist").ifBlank { "Unknown Artist" },
                            album = t.optString("album", "Single").ifBlank { "Single" },
                            durationMs = t.optLong("durationMs", 0L).coerceAtLeast(0L),
                            artworkUrl = t.optString("artworkUrl", "").takeIf { it.isNotBlank() && it != "null" }
                        )
                    )
                }

                val (playlistId, savedCount) = SpotifyImporter.saveImportedToLibrary(
                    context = activity.applicationContext,
                    destination = destination,
                    playlistName = name,
                    playlistArtworkUrl = artworkUrl,
                    sourceUrl = sourceUrl,
                    tracks = tracks
                ) { saved, total ->
                    emitEventToWebView(
                        "sonora:android-spotify-save-progress",
                        JSONObject().apply {
                            put("requestId", requestId)
                            put("saved", saved)
                            put("total", total)
                        }.toString()
                    )
                }

                if (destination == "liked") {
                    refreshLikedSongsCacheAsync(emit = true)
                } else {
                    if (!playlistId.isNullOrBlank()) {
                        cachedPlaylistTracksMap[playlistId] = buildPlaylistTracksJson(playlistId)
                    }
                    val freshPl = buildPlaylistsJson()
                    cachedPlaylistsJson = freshPl
                    emitEventToWebView("sonora:android-playlists", freshPl)
                }

                emitEventToWebView(
                    "sonora:android-spotify-save-result",
                    JSONObject().apply {
                        put("requestId", requestId)
                        put("ok", true)
                        put("destination", destination)
                        put("playlistId", playlistId ?: JSONObject.NULL)
                        put("savedCount", savedCount)
                        put("name", name)
                    }.toString()
                )

                // Non-blocking background artwork enrichment (max 3 concurrent iTunes queries)
                SpotifyImporter.enrichImportedArtwork(
                    context = activity.applicationContext,
                    playlistId = playlistId,
                    destination = destination,
                    tracks = tracks
                ) {
                    if (destination == "liked") {
                        refreshLikedSongsCacheAsync(emit = true)
                    } else {
                        refreshPlaylistsCacheAsync(emit = true)
                        if (!playlistId.isNullOrBlank()) {
                            refreshPlaylistTracksCacheAsync(playlistId, emit = true)
                        }
                    }
                }
            } catch (err: Throwable) {
                Log.e("SonoraBridge", "saveSpotifyImport failed", err)
                emitEventToWebView(
                    "sonora:android-spotify-save-result",
                    JSONObject().apply {
                        put("requestId", requestId)
                        put("ok", false)
                        put("error", err.localizedMessage ?: "Failed to save imported tracks")
                    }.toString()
                )
            }
        }
    }

    @JavascriptInterface
    fun getNativePlaylistsJson(): String {
        refreshPlaylistsCacheAsync(emit = true)
        return cachedPlaylistsJson
    }

    @JavascriptInterface
    fun getNativePlaylistTracksJson(playlistId: String): String {
        val cleanId = playlistId.trim()
        if (cleanId.isEmpty()) return """{"ok":true,"playlistId":"","items":[]}"""
        refreshPlaylistTracksCacheAsync(cleanId, emit = true)
        return cachedPlaylistTracksMap[cleanId]
            ?: JSONObject().apply {
                put("ok", true)
                put("playlistId", cleanId)
                put("items", JSONArray())
            }.toString()
    }

    @JavascriptInterface
    fun createNativePlaylist(name: String, description: String): String {
        val cleanName = name.trim().ifBlank { "New Playlist" }
        val id = "pl-${System.currentTimeMillis()}"
        val now = System.currentTimeMillis()
        bridgeScope.launch(Dispatchers.IO) {
            runCatching {
                val dao = SonoraDatabase.getInstance(activity.applicationContext).playlistDao()
                dao.upsertPlaylist(
                    PlaylistEntity(
                        id = id,
                        name = cleanName,
                        description = description.trim(),
                        artworkUrl = null,
                        source = "local",
                        sourceUrl = null,
                        createdAt = now,
                        updatedAt = now
                    )
                )
                val fresh = buildPlaylistsJson()
                cachedPlaylistsJson = fresh
                emitEventToWebView("sonora:android-playlists", fresh)
            }
        }
        return JSONObject().apply {
            put("id", id)
            put("name", cleanName)
            put("description", description.trim())
            put("trackCount", 0)
            put("totalDurationMs", 0L)
            put("createdAt", now)
            put("updatedAt", now)
        }.toString()
    }

    @JavascriptInterface
    fun deleteNativePlaylist(playlistId: String) {
        val cleanId = playlistId.trim()
        if (cleanId.isEmpty()) return
        cachedPlaylistTracksMap.remove(cleanId)
        bridgeScope.launch(Dispatchers.IO) {
            runCatching {
                val dao = SonoraDatabase.getInstance(activity.applicationContext).playlistDao()
                dao.deleteTracksForPlaylist(cleanId)
                dao.deletePlaylistById(cleanId)
                val fresh = buildPlaylistsJson()
                cachedPlaylistsJson = fresh
                emitEventToWebView("sonora:android-playlists", fresh)
            }
        }
    }

    @JavascriptInterface
    fun addTrackToNativePlaylist(playlistId: String, trackJson: String) {
        val cleanId = playlistId.trim()
        if (cleanId.isEmpty()) return
        bridgeScope.launch(Dispatchers.IO) {
            runCatching {
                val o = JSONObject(trackJson)
                val canonicalId = o.optString("id", "").trim()
                if (canonicalId.isEmpty()) return@runCatching
                val dao = SonoraDatabase.getInstance(activity.applicationContext).playlistDao()
                val existing = dao.getTracksForPlaylist(cleanId)
                val now = System.currentTimeMillis()
                dao.upsertTracks(
                    listOf(
                        PlaylistTrackEntity(
                            playlistId = cleanId,
                            canonicalId = canonicalId,
                            title = o.optString("title", "Untitled").ifBlank { "Untitled" },
                            artist = o.optString("artistName", "Unknown Artist").ifBlank { "Unknown Artist" },
                            album = o.optString("albumTitle", "Single").ifBlank { "Single" },
                            artworkUrl = o.optString("artworkPath").takeIf { it.isNotBlank() && it != "null" },
                            durationMs = o.optLong("durationMs", 0L).coerceAtLeast(0L),
                            position = existing.size,
                            addedAt = now
                        )
                    )
                )
                refreshPlaylistsCacheAsync(emit = true)
                refreshPlaylistTracksCacheAsync(cleanId, emit = true)
            }
        }
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            try {
                val perm = Manifest.permission.POST_NOTIFICATIONS
                if (ContextCompat.checkSelfPermission(activity, perm) == PackageManager.PERMISSION_GRANTED) {
                    return
                }
                val prefs = activity.applicationContext.getSharedPreferences(
                    "sonora_permissions_prefs",
                    Context.MODE_PRIVATE
                )
                if (prefs.getBoolean("post_notifications_requested", false)) {
                    return
                }
                prefs.edit().putBoolean("post_notifications_requested", true).apply()
                activity.runOnUiThread {
                    try {
                        activity.requestPermissions(arrayOf(perm)) { _ -> }
                    } catch (err: Throwable) {
                        Log.e("SonoraBridge", "POST_NOTIFICATIONS request failed", err)
                    }
                }
            } catch (err: Throwable) {
                Log.e("SonoraBridge", "requestNotificationPermissionIfNeeded failed", err)
            }
        }
    }
}
