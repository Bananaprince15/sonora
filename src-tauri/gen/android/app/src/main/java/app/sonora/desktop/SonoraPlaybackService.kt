package app.sonora.desktop

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Base64
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.Tracks
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import org.json.JSONArray
import org.json.JSONObject

data class AndroidQueueTrack(
    val id: String,
    val title: String,
    val artistName: String,
    val albumTitle: String,
    val sourceUri: String,
    val artworkPath: String?,
    val durationMs: Long
)

/**
 * Thread-safe coordinator linking SonoraPlaybackService (Media3 Foreground Service)
 * with SonoraAndroidBridge (WebView UI) while surviving UI minimize, screen lock, and rotation.
 */
object SonoraPlaybackCoordinator {
    private val mainHandler = Handler(Looper.getMainLooper())
    var service: SonoraPlaybackService? = null
    var snapshotListener: ((String) -> Unit)? = null

    @Volatile
    var latestSnapshotJson: String = JSONObject().apply {
        put("status", "stopped")
        put("positionMs", 0)
        put("durationMs", 0)
    }.toString()

    fun ensureServiceStarted(context: Context, onReady: (SonoraPlaybackService) -> Unit) {
        mainHandler.post {
            val existing = service
            if (existing != null) {
                onReady(existing)
                return@post
            }
            pendingActions.add(onReady)
            val intent = Intent(context.applicationContext, SonoraPlaybackService::class.java)
            try {
                context.applicationContext.startService(intent)
            } catch (_: Throwable) {
                try {
                    androidx.core.content.ContextCompat.startForegroundService(context.applicationContext, intent)
                } catch (_: Throwable) {
                }
            }
        }
    }

    private val pendingActions = mutableListOf<(SonoraPlaybackService) -> Unit>()

    fun onServiceReady(instance: SonoraPlaybackService) {
        service = instance
        val copy = pendingActions.toList()
        pendingActions.clear()
        for (action in copy) {
            action(instance)
        }
    }

    fun onServiceDestroyed(instance: SonoraPlaybackService) {
        if (service === instance) {
            service = null
        }
    }

    fun emitSnapshot(json: String) {
        latestSnapshotJson = json
        snapshotListener?.invoke(json)
    }
}

/**
 * Mandatory Android Foreground Media Playback Service powered by AndroidX Media3.
 * Handles:
 * - Background playback when minimized or screen is locked (WAKE_MODE_NETWORK + mediaPlayback foreground type)
 * - Native Android MediaSession, Lock-Screen controls, Notification controls, and Bluetooth AVRCP / wired remotes
 * - AudioFocus management (ducking & phone-call pause/resume) and BecomingNoisy (headphone unplug auto-pause)
 * - Real 10-band DynamicsProcessing Equalizer + StereoBalanceAudioProcessor DSP
 * - Persistent session recovery across OS low-memory process recreation
 */
class SonoraPlaybackService : MediaSessionService() {

    companion object {
        private const val PREFS_NAME = "sonora_playback_recovery"
    }

    private lateinit var player: ExoPlayer
    private var mediaSession: MediaSession? = null
    private val balanceProcessor = StereoBalanceAudioProcessor()
    private val audioEffects = SonoraAudioEffectsController()
    private val handler = Handler(Looper.getMainLooper())

    private var queueTracks: MutableList<AndroidQueueTrack> = mutableListOf()
    private var crossfadeMs: Int = 0
    private var userVolume: Float = 0.85f
    private var isMuted: Boolean = false
    private var lastError: String? = null
    private var activeAudioQuality: AudioQualityInfo? = null

    private val progressTicker = object : Runnable {
        override fun run() {
            applyCrossfadeEnvelopeIfNeeded()
            broadcastSnapshot(persist = false)
            if (this@SonoraPlaybackService::player.isInitialized && player.isPlaying) {
                handler.postDelayed(this, 250L)
            }
        }
    }

    @OptIn(UnstableApi::class)
    override fun onCreate() {
        super.onCreate()

        val renderersFactory = object : DefaultRenderersFactory(this) {
            override fun buildAudioSink(
                context: Context,
                enableFloatOutput: Boolean,
                enableAudioTrackPlaybackParams: Boolean
            ): AudioSink {
                return DefaultAudioSink.Builder(context)
                    .setEnableFloatOutput(enableFloatOutput)
                    .setEnableAudioTrackPlaybackParams(enableAudioTrackPlaybackParams)
                    .setAudioProcessors(arrayOf(balanceProcessor))
                    .build()
            }
        }

        // Enable cross-domain & cross-protocol 301/302 redirects (required for Audius creator nodes,
        // Hearthis.at stream CDNs, Internet Archive mirrors, and Jamendo audio servers).
        val httpFactory = DefaultHttpDataSource.Factory()
            .setAllowCrossProtocolRedirects(true)
            .setConnectTimeoutMs(12_000)
            .setReadTimeoutMs(16_000)
            .setUserAgent("SONORA/0.4.0 (Android; Hi-Fi Audio)")

        val dataSourceFactory = DefaultDataSource.Factory(this, httpFactory)
        val mediaSourceFactory = DefaultMediaSourceFactory(this)
            .setDataSourceFactory(dataSourceFactory)

        val audioAttrs = AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
            .build()

        player = ExoPlayer.Builder(this, renderersFactory)
            .setMediaSourceFactory(mediaSourceFactory)
            .setAudioAttributes(audioAttrs, /* handleAudioFocus = */ true)
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .build()

        player.addListener(object : Player.Listener {
            override fun onAudioSessionIdChanged(audioSessionId: Int) {
                audioEffects.attachToSession(audioSessionId)
            }

            override fun onTracksChanged(tracks: Tracks) {
                activeAudioQuality = MusicPlayerController.extractActiveAudioQuality(tracks)
                broadcastSnapshot(persist = false)
            }

            override fun onIsPlayingChanged(isPlaying: Boolean) {
                handler.removeCallbacks(progressTicker)
                if (isPlaying) {
                    audioEffects.attachToSession(player.audioSessionId)
                    handler.post(progressTicker)
                }
                broadcastSnapshot(persist = true)
            }

            override fun onPlaybackStateChanged(playbackState: Int) {
                broadcastSnapshot(persist = true)
            }

            override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
                activeAudioQuality = null
                broadcastSnapshot(persist = true)
            }

            override fun onShuffleModeEnabledChanged(shuffleModeEnabled: Boolean) {
                broadcastSnapshot(persist = true)
            }

            override fun onRepeatModeChanged(repeatMode: Int) {
                broadcastSnapshot(persist = true)
            }

            override fun onPlayerError(error: PlaybackException) {
                lastError = error.localizedMessage ?: "Audio playback error"
                broadcastSnapshot(persist = false)
            }
        })

        val launchIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val sessionActivityPi = PendingIntent.getActivity(
            this,
            0,
            launchIntent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        mediaSession = MediaSession.Builder(this, player)
            .setSessionActivity(sessionActivityPi)
            .build()

        restorePersistedSessionIfEmpty()
        SonoraPlaybackCoordinator.onServiceReady(this)
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? {
        return mediaSession
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        saveSessionState()
        if (!player.playWhenReady || player.mediaItemCount == 0) {
            stopSelf()
        }
    }

    override fun onDestroy() {
        saveSessionState()
        handler.removeCallbacks(progressTicker)
        SonoraPlaybackCoordinator.onServiceDestroyed(this)
        audioEffects.release()
        mediaSession?.run {
            player.release()
            release()
        }
        mediaSession = null
        super.onDestroy()
    }

    // =========================================================================
    // Playback & Queue Control API (called on main thread)
    // =========================================================================

    fun loadQueueAndPlay(tracks: List<AndroidQueueTrack>, startIndex: Int, autoPlay: Boolean) {
        lastError = null
        queueTracks = tracks.toMutableList()
        val mediaItems = tracks.map { buildMediaItem(it) }
        val safeIdx = if (mediaItems.isEmpty()) 0 else startIndex.coerceIn(0, mediaItems.size - 1)

        if (mediaItems.isEmpty()) {
            player.stop()
            player.clearMediaItems()
            broadcastSnapshot(persist = true)
            return
        }

        player.setMediaItems(mediaItems, safeIdx, 0L)
        player.prepare()
        player.playWhenReady = autoPlay
        audioEffects.attachToSession(player.audioSessionId)
        broadcastSnapshot(persist = true)
    }

    fun playPause(shouldPlay: Boolean?) {
        val target = shouldPlay ?: !player.isPlaying
        if (target && player.playbackState == Player.STATE_IDLE && player.mediaItemCount > 0) {
            player.prepare()
        }
        if (target && player.playbackState == Player.STATE_ENDED) {
            player.seekTo(player.currentMediaItemIndex, 0L)
        }
        player.playWhenReady = target
        broadcastSnapshot(persist = true)
    }

    fun stopPlayback() {
        player.playWhenReady = false
        player.seekTo(0L)
        broadcastSnapshot(persist = true)
    }

    fun seekToMs(positionMs: Long) {
        if (player.mediaItemCount > 0) {
            player.seekTo(positionMs.coerceAtLeast(0L))
            broadcastSnapshot(persist = true)
        }
    }

    fun skipNext() {
        if (player.hasNextMediaItem()) {
            player.seekToNextMediaItem()
        } else if (player.mediaItemCount > 0) {
            player.seekTo(0, 0L)
        }
        broadcastSnapshot(persist = true)
    }

    fun skipPrevious() {
        if (player.currentPosition > 3500L) {
            player.seekTo(0L)
        } else if (player.hasPreviousMediaItem()) {
            player.seekToPreviousMediaItem()
        } else if (player.mediaItemCount > 0) {
            player.seekTo(0, 0L)
        }
        broadcastSnapshot(persist = true)
    }

    fun setVolumeAndMute(volume: Float, muted: Boolean) {
        userVolume = volume.coerceIn(0f, 1f)
        isMuted = muted
        player.volume = if (isMuted) 0f else userVolume
        broadcastSnapshot(persist = true)
    }

    fun setPlaybackSpeed(speed: Float) {
        val clamped = speed.coerceIn(0.5f, 2.0f)
        player.playbackParameters = PlaybackParameters(clamped)
        broadcastSnapshot(persist = true)
    }

    fun setShuffleAndRepeat(shuffle: Boolean, repeatModeStr: String) {
        player.shuffleModeEnabled = shuffle
        player.repeatMode = when (repeatModeStr) {
            "one" -> Player.REPEAT_MODE_ONE
            "all" -> Player.REPEAT_MODE_ALL
            else -> Player.REPEAT_MODE_OFF
        }
        broadcastSnapshot(persist = true)
    }

    fun applyDspSettings(dspJson: JSONObject) {
        val eqEnabled = dspJson.optBoolean("eqEnabled", false)
        val bandsArr = dspJson.optJSONArray("bandsDb") ?: JSONArray()
        val bands = FloatArray(10) { idx -> bandsArr.optDouble(idx, 0.0).toFloat() }
        val preampDb = dspJson.optDouble("preampDb", 0.0).toFloat()
        val bassDb = dspJson.optDouble("bassBoostDb", 0.0).toFloat()
        val trebleDb = dspJson.optDouble("trebleBoostDb", 0.0).toFloat()
        val balance = dspJson.optDouble("balance", 0.0).toFloat()
        val mono = dspJson.optBoolean("monoDownmix", false)
        val norm = dspJson.optBoolean("normalizationEnabled", true)
        val replayGain = dspJson.optDouble("replaygainDb", 0.0).toFloat()
        crossfadeMs = dspJson.optInt("crossfadeMs", 0).coerceIn(0, 12000)

        balanceProcessor.updateParameters(balance, mono, preampDb, norm, replayGain)
        audioEffects.attachToSession(player.audioSessionId)
        audioEffects.updateDsp(eqEnabled, bands, bassDb, trebleDb)
    }

    private fun applyCrossfadeEnvelopeIfNeeded() {
        if (isMuted) {
            player.volume = 0f
            return
        }
        if (crossfadeMs <= 0 || !player.isPlaying) {
            player.volume = userVolume
            return
        }
        val dur = player.duration
        val pos = player.currentPosition
        if (dur <= 0L || dur == C.TIME_UNSET || dur < crossfadeMs * 2L) {
            player.volume = userVolume
            return
        }
        val fadeWindow = crossfadeMs.toFloat()
        val gainFactor = when {
            pos < crossfadeMs -> (pos.toFloat() / fadeWindow).coerceIn(0.15f, 1.0f)
            (dur - pos) < crossfadeMs -> ((dur - pos).toFloat() / fadeWindow).coerceIn(0.15f, 1.0f)
            else -> 1.0f
        }
        player.volume = (userVolume * gainFactor).coerceIn(0f, 1f)
    }

    private fun buildMediaItem(track: AndroidQueueTrack): MediaItem {
        val metaBuilder = MediaMetadata.Builder()
            .setTitle(track.title)
            .setArtist(track.artistName)
            .setAlbumTitle(track.albumTitle)

        val art = track.artworkPath?.trim()
        if (!art.isNullOrEmpty()) {
            try {
                if (art.startsWith("data:image/") && art.contains(";base64,")) {
                    val b64 = art.substringAfter(";base64,")
                    val bytes = Base64.decode(b64, Base64.DEFAULT)
                    metaBuilder.setArtworkData(bytes, MediaMetadata.PICTURE_TYPE_FRONT_COVER)
                } else if (art.startsWith("http://") || art.startsWith("https://") || art.startsWith("content://") || art.startsWith("file://")) {
                    metaBuilder.setArtworkUri(Uri.parse(art))
                } else {
                    metaBuilder.setArtworkUri(Uri.fromFile(java.io.File(art)))
                }
            } catch (_: Throwable) {
            }
        }

        val uri = when {
            track.sourceUri.startsWith("content://") ||
                track.sourceUri.startsWith("http://") ||
                track.sourceUri.startsWith("https://") ||
                track.sourceUri.startsWith("file://") -> Uri.parse(track.sourceUri)
            else -> Uri.fromFile(java.io.File(track.sourceUri))
        }

        return MediaItem.Builder()
            .setMediaId(track.id)
            .setUri(uri)
            .setMediaMetadata(metaBuilder.build())
            .build()
    }

    fun buildSnapshotJsonString(): String {
        val idx = player.currentMediaItemIndex
        val activeTrack = queueTracks.getOrNull(idx)
        val rawDur = player.duration
        val durationMs = when {
            rawDur > 0L && rawDur != C.TIME_UNSET -> rawDur
            activeTrack != null && activeTrack.durationMs > 0L -> activeTrack.durationMs
            else -> 0L
        }
        val statusStr = when {
            player.playbackState == Player.STATE_BUFFERING -> "buffering"
            player.isPlaying -> "playing"
            player.playbackState == Player.STATE_READY && !player.playWhenReady && player.mediaItemCount > 0 -> "paused"
            else -> "stopped"
        }
        val repeatStr = when (player.repeatMode) {
            Player.REPEAT_MODE_ONE -> "one"
            Player.REPEAT_MODE_ALL -> "all"
            else -> "off"
        }

        return JSONObject().apply {
            put("status", statusStr)
            put("trackId", activeTrack?.id ?: JSONObject.NULL)
            put("queueIndex", if (player.mediaItemCount > 0) idx else -1)
            put("positionMs", player.currentPosition.coerceAtLeast(0L))
            put("bufferedPositionMs", player.bufferedPosition.coerceAtLeast(0L))
            put("durationMs", durationMs)
            put("volume", userVolume.toDouble())
            put("muted", isMuted)
            put("shuffle", player.shuffleModeEnabled)
            put("repeatMode", repeatStr)
            put("playbackSpeed", player.playbackParameters.speed.toDouble())
            put("audioQualityLabel", activeAudioQuality?.formatBadge() ?: JSONObject.NULL)
            put("bitrateKbps", activeAudioQuality?.bitrateKbps ?: JSONObject.NULL)
            put("sampleRateHz", activeAudioQuality?.sampleRateHz ?: JSONObject.NULL)
            put("error", lastError ?: JSONObject.NULL)
        }.toString()
    }

    private fun broadcastSnapshot(persist: Boolean) {
        if (!this::player.isInitialized) return
        if (persist) {
            saveSessionState()
        }
        SonoraPlaybackCoordinator.emitSnapshot(buildSnapshotJsonString())
    }

    private fun saveSessionState() {
        if (!this::player.isInitialized) return
        try {
            val arr = JSONArray()
            for (t in queueTracks.take(250)) {
                arr.put(JSONObject().apply {
                    put("id", t.id)
                    put("title", t.title)
                    put("artistName", t.artistName)
                    put("albumTitle", t.albumTitle)
                    put("sourceUri", t.sourceUri)
                    put("artworkPath", t.artworkPath ?: "")
                    put("durationMs", t.durationMs)
                })
            }
            getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString("queue", arr.toString())
                .putInt("index", player.currentMediaItemIndex.coerceAtLeast(0))
                .putLong("positionMs", player.currentPosition.coerceAtLeast(0L))
                .putFloat("volume", userVolume)
                .putBoolean("shuffle", player.shuffleModeEnabled)
                .putInt("repeatMode", player.repeatMode)
                .apply()
        } catch (_: Throwable) {
        }
    }

    private fun restorePersistedSessionIfEmpty() {
        if (player.mediaItemCount > 0) return
        try {
            val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val rawQueue = prefs.getString("queue", null) ?: return
            val arr = JSONArray(rawQueue)
            if (arr.length() == 0) return

            val restored = mutableListOf<AndroidQueueTrack>()
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                restored.add(
                    AndroidQueueTrack(
                        id = obj.optString("id"),
                        title = obj.optString("title", "Untitled"),
                        artistName = obj.optString("artistName", "Unknown Artist"),
                        albumTitle = obj.optString("albumTitle", "Unknown Album"),
                        sourceUri = obj.optString("sourceUri"),
                        artworkPath = obj.optString("artworkPath").takeIf { it.isNotEmpty() },
                        durationMs = obj.optLong("durationMs", 0L)
                    )
                )
            }
            if (restored.isEmpty()) return

            queueTracks = restored
            val savedIndex = prefs.getInt("index", 0).coerceIn(0, restored.size - 1)
            val savedPos = prefs.getLong("positionMs", 0L).coerceAtLeast(0L)
            userVolume = prefs.getFloat("volume", 0.85f).coerceIn(0f, 1f)
            player.volume = userVolume
            player.shuffleModeEnabled = prefs.getBoolean("shuffle", false)
            player.repeatMode = prefs.getInt("repeatMode", Player.REPEAT_MODE_OFF)
            player.setMediaItems(restored.map { buildMediaItem(it) }, savedIndex, savedPos)
            player.prepare()
            player.playWhenReady = false
        } catch (_: Throwable) {
        }
    }
}
