package app.sonora.desktop

import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.annotation.OptIn
import androidx.core.content.ContextCompat
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.MimeTypes
import androidx.media3.common.Player
import androidx.media3.common.Tracks
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.session.MediaController
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import androidx.media3.session.SessionToken
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.util.Locale

/**
 * Live audio format telemetry read directly from AndroidX Media3 `Player.Listener.onTracksChanged`.
 */
data class AudioQualityInfo(
    val mimeType: String? = null,
    val codecLabel: String = "MP3",
    val bitrateKbps: Int? = null,
    val sampleRateHz: Int? = null,
    val bitDepth: Int? = null,
    val isLossless: Boolean = false,
    val isHiRes: Boolean = false
) {
    fun formatBadge(): String {
        val parts = mutableListOf(codecLabel)
        if (bitrateKbps != null && bitrateKbps > 0) {
            parts.add("$bitrateKbps kbps")
        }
        if (sampleRateHz != null && sampleRateHz > 0) {
            val khz = sampleRateHz / 1000.0
            val formattedKhz = if (sampleRateHz % 1000 == 0) {
                "${sampleRateHz / 1000} kHz"
            } else {
                String.format(Locale.US, "%.1f kHz", khz)
            }
            parts.add(formattedKhz)
        }
        if (bitDepth != null && bitDepth >= 16) {
            parts.add("$bitDepth-bit")
        }
        return parts.joinToString(" · ")
    }

    companion object {
        fun fromFormat(format: Format): AudioQualityInfo {
            val mime = format.sampleMimeType
            val codecLabel = when {
                mime == null -> "AUDIO"
                mime.contains("flac", ignoreCase = true) -> "FLAC"
                mime.contains("alac", ignoreCase = true) -> "ALAC"
                mime.contains("opus", ignoreCase = true) -> "OPUS"
                mime.contains("vorbis", ignoreCase = true) -> "OGG"
                mime.contains("mp4a", ignoreCase = true) || mime.contains("aac", ignoreCase = true) -> "AAC"
                mime.contains("mpeg", ignoreCase = true) -> "MP3"
                mime == MimeTypes.AUDIO_RAW || mime.contains("wav", ignoreCase = true) -> "PCM"
                else -> mime.substringAfter('/').uppercase(Locale.US)
            }
            val rawBitrate = when {
                format.averageBitrate > 0 -> format.averageBitrate
                format.bitrate > 0 -> format.bitrate
                else -> Format.NO_VALUE
            }
            val kbps = if (rawBitrate > 0) (rawBitrate / 1000).coerceAtLeast(32) else null
            val sr = if (format.sampleRate > 0) format.sampleRate else null
            val depth = when (format.pcmEncoding) {
                C.ENCODING_PCM_24BIT, C.ENCODING_PCM_24BIT_BIG_ENDIAN -> 24
                C.ENCODING_PCM_32BIT, C.ENCODING_PCM_32BIT_BIG_ENDIAN, C.ENCODING_PCM_FLOAT -> 32
                C.ENCODING_PCM_16BIT, C.ENCODING_PCM_16BIT_BIG_ENDIAN -> 16
                else -> if (codecLabel == "FLAC" || codecLabel == "ALAC" || codecLabel == "PCM") 16 else null
            }
            val lossless = codecLabel == "FLAC" || codecLabel == "ALAC" || codecLabel == "PCM"
            val hiRes = lossless && ((sr ?: 0) >= 88_200 || (depth ?: 0) >= 24)
            return AudioQualityInfo(
                mimeType = mime,
                codecLabel = codecLabel,
                bitrateKbps = kbps,
                sampleRateHz = sr,
                bitDepth = if (lossless) depth else null,
                isLossless = lossless,
                isHiRes = hiRes
            )
        }
    }
}

/**
 * Native AndroidX Media3 `MediaSessionService` providing background playback, audio focus,
 * lockscreen controls, notification controls, and headset/Bluetooth media button handling.
 */
class MusicPlaybackService : MediaSessionService() {

    private var mediaSession: MediaSession? = null
    private lateinit var player: ExoPlayer

    @OptIn(UnstableApi::class)
    override fun onCreate() {
        super.onCreate()

        val loadControl = androidx.media3.exoplayer.DefaultLoadControl.Builder()
            .setBufferDurationsMs(15_000, 60_000, 2_500, 5_000)
            .setPrioritizeTimeOverSizeThresholds(true)
            .build()

        val httpFactory = DefaultHttpDataSource.Factory()
            .setAllowCrossProtocolRedirects(true)
            .setConnectTimeoutMs(15_000)
            .setReadTimeoutMs(25_000)
            .setUserAgent(OnDeviceYouTubeExtractor.DESKTOP_USER_AGENT)

        val mediaSourceFactory = DefaultMediaSourceFactory(this)
            .setDataSourceFactory(DefaultDataSource.Factory(this, httpFactory))

        val audioAttributes = AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
            .build()

        player = ExoPlayer.Builder(this)
            .setLoadControl(loadControl)
            .setMediaSourceFactory(mediaSourceFactory)
            .setAudioAttributes(audioAttributes, /* handleAudioFocus = */ true)
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .build()

        val activityIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val sessionActivityPendingIntent = PendingIntent.getActivity(
            this,
            0,
            activityIntent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        mediaSession = MediaSession.Builder(this, player)
            .setSessionActivity(sessionActivityPendingIntent)
            .build()
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? {
        return mediaSession
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        if (!player.playWhenReady || player.mediaItemCount == 0) {
            stopSelf()
        }
    }

    override fun onDestroy() {
        mediaSession?.run {
            player.release()
            release()
        }
        mediaSession = null
        super.onDestroy()
    }
}

/**
 * UI-facing reactive `MediaController` facade connected to `MusicPlaybackService`.
 * Exposes `StateFlow`s for track, transport state, positions, live Media3 `AudioQualityInfo`,
 * LRCLIB synced lyrics, and AndroidX `Palette` artwork colors.
 */
class MusicPlayerController(
    private val context: Context,
    private val sourceRepository: AudioSourceRepository = RemoteAudioSourceRepository(context),
    val lyricsRepository: LyricsRepository = LyricsRepository()
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var controller: MediaController? = null
    private var tickerJob: Job? = null

    private val _currentTrack = MutableStateFlow<AudioTrack?>(null)
    val currentTrack: StateFlow<AudioTrack?> = _currentTrack.asStateFlow()

    private val _isPlaying = MutableStateFlow(false)
    val isPlaying: StateFlow<Boolean> = _isPlaying.asStateFlow()

    private val _currentPositionMs = MutableStateFlow(0L)
    val currentPositionMs: StateFlow<Long> = _currentPositionMs.asStateFlow()

    private val _durationMs = MutableStateFlow(0L)
    val durationMs: StateFlow<Long> = _durationMs.asStateFlow()

    private val _bufferedPositionMs = MutableStateFlow(0L)
    val bufferedPositionMs: StateFlow<Long> = _bufferedPositionMs.asStateFlow()

    private val _audioQuality = MutableStateFlow(AudioQualityInfo())
    val audioQuality: StateFlow<AudioQualityInfo> = _audioQuality.asStateFlow()

    private val _shuffleMode = MutableStateFlow(false)
    val shuffleMode: StateFlow<Boolean> = _shuffleMode.asStateFlow()

    private val _repeatMode = MutableStateFlow(Player.REPEAT_MODE_OFF)
    val repeatMode: StateFlow<Int> = _repeatMode.asStateFlow()

    private val _dynamicPalette = MutableStateFlow(
        ArtworkDynamicPalette("#3A281E", "#1A120E", "#FA2D48")
    )
    val dynamicPalette: StateFlow<ArtworkDynamicPalette> = _dynamicPalette.asStateFlow()

    private val trackLookup = mutableMapOf<String, AudioTrack>()

    fun connect() {
        val token = SessionToken(context, ComponentName(context, MusicPlaybackService::class.java))
        val future = MediaController.Builder(context, token).buildAsync()
        future.addListener({
            val mc = try {
                future.get()
            } catch (_: Throwable) {
                return@addListener
            }
            controller = mc
            attachListener(mc)
            syncStateFromPlayer(mc)
        }, ContextCompat.getMainExecutor(context))
    }

    suspend fun playTrack(track: AudioTrack) {
        val resolved = sourceRepository.resolveStreamUrl(track.id).getOrElse {
            AudioStream(url = track.sourceUri, mimeType = track.mimeType, bitrateKbps = track.bitrateKbps, sampleRateHz = track.sampleRateHz)
        }
        val enriched = track.copy(
            sourceUri = resolved.url,
            mimeType = resolved.mimeType ?: track.mimeType,
            bitrateKbps = resolved.bitrateKbps ?: track.bitrateKbps,
            sampleRateHz = resolved.sampleRateHz ?: track.sampleRateHz
        )
        trackLookup[enriched.id] = enriched
        _currentTrack.value = enriched

        val metadata = MediaMetadata.Builder()
            .setTitle(enriched.title)
            .setArtist(enriched.artist)
            .setAlbumTitle(enriched.album)
            .apply {
                if (!enriched.artworkUrl.isNullOrBlank()) {
                    setArtworkUri(Uri.parse(enriched.artworkUrl))
                }
            }
            .build()

        val mediaItem = MediaItem.Builder()
            .setMediaId(enriched.id)
            .setUri(enriched.sourceUri)
            .setMediaMetadata(metadata)
            .build()

        controller?.apply {
            setMediaItem(mediaItem)
            prepare()
            play()
        }

        scope.launch {
            lyricsRepository.loadLyrics(enriched.title, enriched.artist, enriched.durationMs)
        }
        scope.launch {
            _dynamicPalette.value = ArtworkPaletteExtractor.extractFromUri(context, enriched.artworkUrl)
        }
    }

    fun togglePlayPause() {
        val mc = controller ?: return
        if (mc.isPlaying) mc.pause() else mc.play()
    }

    fun seekTo(positionMs: Long) {
        controller?.seekTo(positionMs.coerceAtLeast(0L))
        _currentPositionMs.value = positionMs.coerceAtLeast(0L)
        lyricsRepository.syncToPosition(positionMs)
    }

    fun setShuffle(enabled: Boolean) {
        controller?.shuffleModeEnabled = enabled
        _shuffleMode.value = enabled
    }

    fun setRepeatMode(mode: Int) {
        controller?.repeatMode = mode
        _repeatMode.value = mode
    }

    fun release() {
        tickerJob?.cancel()
        controller?.release()
        controller = null
    }

    private fun attachListener(mc: MediaController) {
        mc.addListener(object : Player.Listener {
            override fun onIsPlayingChanged(isPlaying: Boolean) {
                _isPlaying.value = isPlaying
                if (isPlaying) startPositionTicker() else tickerJob?.cancel()
            }

            override fun onTracksChanged(tracks: Tracks) {
                extractActiveAudioQuality(tracks)?.let { quality ->
                    _audioQuality.value = quality
                }
            }

            override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
                val id = mediaItem?.mediaId ?: return
                trackLookup[id]?.let { track ->
                    _currentTrack.value = track
                    scope.launch {
                        lyricsRepository.loadLyrics(track.title, track.artist, track.durationMs)
                    }
                    scope.launch {
                        _dynamicPalette.value = ArtworkPaletteExtractor.extractFromUri(context, track.artworkUrl)
                    }
                }
            }

            override fun onShuffleModeEnabledChanged(shuffleModeEnabled: Boolean) {
                _shuffleMode.value = shuffleModeEnabled
            }

            override fun onRepeatModeChanged(repeatMode: Int) {
                _repeatMode.value = repeatMode
            }
        })
    }

    private fun syncStateFromPlayer(mc: MediaController) {
        _isPlaying.value = mc.isPlaying
        _currentPositionMs.value = mc.currentPosition.coerceAtLeast(0L)
        _durationMs.value = mc.duration.takeIf { it > 0 && it != C.TIME_UNSET } ?: 0L
        _bufferedPositionMs.value = mc.bufferedPosition.coerceAtLeast(0L)
        _shuffleMode.value = mc.shuffleModeEnabled
        _repeatMode.value = mc.repeatMode
        extractActiveAudioQuality(mc.currentTracks)?.let { _audioQuality.value = it }
        if (mc.isPlaying) startPositionTicker()
    }

    private fun startPositionTicker() {
        tickerJob?.cancel()
        tickerJob = scope.launch {
            while (isActive) {
                val mc = controller ?: break
                val pos = mc.currentPosition.coerceAtLeast(0L)
                _currentPositionMs.value = pos
                _bufferedPositionMs.value = mc.bufferedPosition.coerceAtLeast(0L)
                val dur = mc.duration
                if (dur > 0 && dur != C.TIME_UNSET) {
                    _durationMs.value = dur
                }
                lyricsRepository.syncToPosition(pos)
                delay(250L)
            }
        }
    }

    companion object {
        fun extractActiveAudioQuality(tracks: Tracks): AudioQualityInfo? {
            for (group in tracks.groups) {
                if (group.type == C.TRACK_TYPE_AUDIO && group.isSelected) {
                    for (i in 0 until group.length) {
                        if (group.isTrackSelected(i)) {
                            return AudioQualityInfo.fromFormat(group.getTrackFormat(i))
                        }
                    }
                }
            }
            return null
        }
    }
}
