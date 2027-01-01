package app.sonora.desktop.viewmodel

import android.app.Application
import android.content.ComponentName
import androidx.core.content.ContextCompat
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import app.sonora.desktop.AmbientMixerState
import app.sonora.desktop.AndroidQueueTrack
import app.sonora.desktop.AudioSourceWaterfall
import app.sonora.desktop.AudioVersionOption
import app.sonora.desktop.OfflineDownloadManager
import app.sonora.desktop.RemoteServerPrefs
import app.sonora.desktop.SonoraAudioRouteMonitor
import app.sonora.desktop.SonoraPlaybackCoordinator
import app.sonora.desktop.SonoraPlaybackService
import app.sonora.desktop.SponsorSegment
import app.sonora.desktop.SponsorSkipEvent
import app.sonora.desktop.data.NativeTrackItem
import app.sonora.desktop.data.SonoraPreferences
import app.sonora.desktop.data.TrackDownloadWorker
import app.sonora.desktop.db.LikedSongEntity
import app.sonora.desktop.db.PinnedItemEntity
import app.sonora.desktop.db.SonoraDatabase
import app.sonora.desktop.db.TrackSourceOverrideEntity
import app.sonora.desktop.ui.components.SonoraToastEvent
import com.google.common.util.concurrent.ListenableFuture
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.firstOrNull
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

enum class SonoraRepeatMode(val wireName: String) {
    OFF("off"),
    ALL("all"),
    ONE("one");

    fun next(): SonoraRepeatMode = when (this) {
        OFF -> ALL
        ALL -> ONE
        ONE -> OFF
    }

    companion object {
        fun fromWire(raw: String?): SonoraRepeatMode = when (raw?.lowercase()) {
            "all" -> ALL
            "one" -> ONE
            else -> OFF
        }
    }
}

data class EqUiState(
    val enabled: Boolean = false,
    val presetName: String = "Flat",
    val bandsDb: List<Float> = List(10) { 0f },
    val bassBoostDb: Float = 0f,
    val trebleBoostDb: Float = 0f,
    val preampDb: Float = 0f,
    val normalizationEnabled: Boolean = false,
    val limiterActive: Boolean = false,
    val activeRouteKey: String = SonoraAudioRouteMonitor.ROUTE_SPEAKER,
    val activeRouteLabel: String = "Phone Speaker",
    val autoSwitchByDevice: Boolean = true
) {
    companion object {
        val BAND_LABELS = listOf("32", "64", "125", "250", "500", "1k", "2k", "4k", "8k", "16k")

        val PRESETS: Map<String, List<Float>> = linkedMapOf(
            "Flat" to listOf(0f, 0f, 0f, 0f, 0f, 0f, 0f, 0f, 0f, 0f),
            "Acoustic" to listOf(2f, 2f, 1.5f, 0f, 1f, 1.5f, 2.5f, 3f, 2f, 1f),
            "Bass Punch" to listOf(5.5f, 5f, 3.5f, 1.5f, 0f, -0.5f, 0.5f, 1.5f, 2f, 1f),
            "Vocal Clarity" to listOf(-1.5f, -1f, 0f, 1.5f, 3.5f, 4f, 3f, 1.5f, 0.5f, 0f),
            "Late Night" to listOf(2.5f, 2f, 1f, 0f, -0.5f, 0f, 0.5f, 1f, -0.5f, -1.5f),
            "Electronic" to listOf(4.5f, 4f, 2f, 0f, -1f, 0.5f, 2f, 3f, 4f, 3.5f)
        )
    }

    fun toDspJson(crossfadeMs: Int): JSONObject = JSONObject().apply {
        put("eqEnabled", enabled)
        put("presetName", presetName)
        put("bandsDb", JSONArray().apply { bandsDb.forEach { put(it.toDouble()) } })
        put("bassBoostDb", bassBoostDb.toDouble())
        put("trebleBoostDb", trebleBoostDb.toDouble())
        put("preampDb", preampDb.toDouble())
        put("normalizationEnabled", normalizationEnabled)
        put("crossfadeMs", crossfadeMs)
    }
}

/**
 * Static/rare playback state. NEVER holds high-frequency `positionMs` so Home,
 * Search, and Library experience 0 recompositions while music plays.
 */
data class PlaybackUiState(
    val currentTrack: NativeTrackItem? = null,
    val queue: List<NativeTrackItem> = emptyList(),
    val currentIndex: Int = -1,
    val isPlaying: Boolean = false,
    val isBuffering: Boolean = false,
    val shuffleEnabled: Boolean = false,
    val repeatMode: SonoraRepeatMode = SonoraRepeatMode.OFF,
    val autoplayEnabled: Boolean = true,
    val isLiked: Boolean = false,
    val likedIds: Set<String> = emptySet(),
    val pinnedIds: Set<String> = emptySet(),
    val audioFormatSpec: String? = null,
    val durationMs: Long = 0L,
    val sleepTimerEndAtMs: Long = 0L,
    val sleepTimerEndOfTrack: Boolean = false,
    val activeEqPreset: String = "Flat",
    val limiterActive: Boolean = false,
    val eqState: EqUiState = EqUiState(),
    val playbackSpeed: Float = 1.0f,
    val playbackPitch: Float = 1.0f,
    val lockPitch: Boolean = true,
    val stereoBalance: Float = 0.0f,
    val monoDownmix: Boolean = false,
    val history: List<NativeTrackItem> = emptyList(),
    val undoClearQueue: List<NativeTrackItem>? = null,
    val undoClearIndex: Int = 0,
    val audioVersionOptions: List<AudioVersionOption> = emptyList(),
    val activeOverrideExists: Boolean = false,
    val loadingAudioVersions: Boolean = false,
    val sponsorSegments: List<SponsorSegment> = emptyList(),
    val playbackError: String? = null,
    val lastPlayedTrack: NativeTrackItem? = null
)

class PlaybackViewModel(application: Application) : AndroidViewModel(application) {
    private val appCtx = application.applicationContext
    private val db = SonoraDatabase.getInstance(appCtx)

    private val _uiState = MutableStateFlow(PlaybackUiState())
    val uiState: StateFlow<PlaybackUiState> = _uiState.asStateFlow()

    val ambientState: StateFlow<AmbientMixerState> = SonoraPlaybackCoordinator.ambientStateFlow

    /** Strictly separated high-frequency position flow collected only inside leaf scrubbers/timers. */
    private val _positionMs = MutableStateFlow(0L)
    val positionMs: StateFlow<Long> = _positionMs.asStateFlow()

    private val _openNowPlayingEvents = MutableSharedFlow<Unit>(extraBufferCapacity = 4)
    val openNowPlayingEvents: SharedFlow<Unit> = _openNowPlayingEvents.asSharedFlow()

    private val _sponsorSkipEvents = MutableSharedFlow<SponsorSkipEvent>(extraBufferCapacity = 4)
    val sponsorSkipEvents: SharedFlow<SponsorSkipEvent> = _sponsorSkipEvents.asSharedFlow()

    private val _toastEvents = MutableSharedFlow<String>(extraBufferCapacity = 8)
    val toastEvents: SharedFlow<String> = _toastEvents.asSharedFlow()

    private val _richToastEvents = MutableSharedFlow<SonoraToastEvent>(extraBufferCapacity = 8)
    val richToastEvents: SharedFlow<SonoraToastEvent> = _richToastEvents.asSharedFlow()

    private var controllerFuture: ListenableFuture<MediaController>? = null
    private var mediaController: MediaController? = null
    private var tickerJob: Job? = null
    private var playQueueJob: Job? = null
    private var lastPersistedTrackId: String? = null
    private var routeMonitor: SonoraAudioRouteMonitor? = null

    private val playerListener = object : Player.Listener {
        override fun onIsPlayingChanged(isPlaying: Boolean) {
            _uiState.update { it.copy(isPlaying = isPlaying) }
            updatePositionTicker(isPlaying)
        }

        override fun onPlaybackStateChanged(playbackState: Int) {
            val buffering = playbackState == Player.STATE_BUFFERING
            _uiState.update { it.copy(isBuffering = buffering) }
        }
    }

    init {
        connectMediaController()
        initAudioRouteMonitor()
        loadInitialEqState()
        observeCoordinatorFlows()
        observeLikedPinnedAndHistory()
        loadLastPlayedTrack()
    }

    private fun initAudioRouteMonitor() {
        routeMonitor = SonoraAudioRouteMonitor(appCtx) { stateJson ->
            val routeKey = stateJson.optString("route", SonoraAudioRouteMonitor.ROUTE_SPEAKER)
            val routeLabel = stateJson.optString("label", SonoraAudioRouteMonitor.labelForRoute(routeKey))
            val autoSwitch = stateJson.optBoolean("autoSwitchEnabled", true)
            val appliedProfile = stateJson.optJSONObject("appliedProfile")
            _uiState.update { prev ->
                val nextEq = if (appliedProfile != null) {
                    parseEqJson(appliedProfile, prev.eqState).copy(
                        activeRouteKey = routeKey,
                        activeRouteLabel = routeLabel,
                        autoSwitchByDevice = autoSwitch
                    )
                } else {
                    prev.eqState.copy(
                        activeRouteKey = routeKey,
                        activeRouteLabel = routeLabel,
                        autoSwitchByDevice = autoSwitch
                    )
                }
                prev.copy(
                    eqState = nextEq,
                    activeEqPreset = nextEq.presetName
                )
            }
        }.also { monitor ->
            monitor.start()
            val curRoute = monitor.detectCurrentRoute()
            _uiState.update { prev ->
                prev.copy(
                    eqState = prev.eqState.copy(
                        activeRouteKey = curRoute,
                        activeRouteLabel = SonoraAudioRouteMonitor.labelForRoute(curRoute),
                        autoSwitchByDevice = monitor.isAutoSwitchEnabled()
                    )
                )
            }
        }
    }

    private fun loadInitialEqState() {
        viewModelScope.launch(Dispatchers.IO) {
            val snap = SonoraPreferences.settingsSnapshot(appCtx).first()
            val savedJson = RemoteServerPrefs.getEqStateJson(appCtx)
            val base = EqUiState(
                presetName = snap.eqPreset,
                normalizationEnabled = snap.volumeNormalization,
                autoSwitchByDevice = snap.autoSwitchEqByDevice,
                activeRouteKey = routeMonitor?.detectCurrentRoute() ?: SonoraAudioRouteMonitor.ROUTE_SPEAKER,
                activeRouteLabel = SonoraAudioRouteMonitor.labelForRoute(
                    routeMonitor?.detectCurrentRoute() ?: SonoraAudioRouteMonitor.ROUTE_SPEAKER
                )
            )
            val hydrated = if (savedJson.isNotBlank()) {
                runCatching { parseEqJson(JSONObject(savedJson), base) }.getOrDefault(base)
            } else {
                base
            }
            _uiState.update {
                it.copy(
                    eqState = hydrated,
                    activeEqPreset = hydrated.presetName,
                    autoplayEnabled = snap.autoplaySimilarTracks,
                    stereoBalance = snap.stereoBalance,
                    monoDownmix = snap.monoDownmix
                )
            }
        }
    }

    private fun parseEqJson(obj: JSONObject, fallback: EqUiState): EqUiState {
        val arr = obj.optJSONArray("bandsDb")
        val bands = if (arr != null && arr.length() >= 10) {
            List(10) { i -> arr.optDouble(i, 0.0).toFloat().coerceIn(-8f, 8f) }
        } else {
            fallback.bandsDb
        }
        return fallback.copy(
            enabled = obj.optBoolean("eqEnabled", fallback.enabled),
            presetName = obj.optString("presetName", obj.optString("eqPresetName", fallback.presetName))
                .ifBlank { fallback.presetName },
            bandsDb = bands,
            bassBoostDb = obj.optDouble("bassBoostDb", fallback.bassBoostDb.toDouble()).toFloat().coerceIn(0f, 6f),
            trebleBoostDb = obj.optDouble("trebleBoostDb", fallback.trebleBoostDb.toDouble()).toFloat().coerceIn(-6f, 6f),
            preampDb = obj.optDouble("preampDb", fallback.preampDb.toDouble()).toFloat().coerceIn(-12f, 12f),
            normalizationEnabled = obj.optBoolean("normalizationEnabled", fallback.normalizationEnabled)
        )
    }

    private fun connectMediaController() {
        try {
            val token = SessionToken(appCtx, ComponentName(appCtx, SonoraPlaybackService::class.java))
            val future = MediaController.Builder(appCtx, token).buildAsync()
            controllerFuture = future
            future.addListener({
                val ctrl = runCatching { future.get() }.getOrNull() ?: return@addListener
                mediaController = ctrl
                ctrl.addListener(playerListener)
                _positionMs.value = ctrl.currentPosition.coerceAtLeast(0L)
                updatePositionTicker(ctrl.isPlaying)
            }, ContextCompat.getMainExecutor(appCtx))
        } catch (_: Throwable) {
            controllerFuture = null
        }
    }

    private fun loadLastPlayedTrack() {
        viewModelScope.launch(Dispatchers.IO) {
            val raw = SonoraPreferences.lastTrackJson(appCtx).firstOrNull() ?: return@launch
            val track = NativeTrackItem.fromJsonString(raw) ?: return@launch
            _uiState.update { it.copy(lastPlayedTrack = track) }
        }
    }

    private fun observeLikedPinnedAndHistory() {
        viewModelScope.launch(Dispatchers.IO) {
            db.likedSongDao().observeAll().collect { rows ->
                val ids = rows.map { it.canonicalId }.toSet()
                _uiState.update { state ->
                    val activeLiked = state.currentTrack?.canonicalId?.let { it in ids } ?: false
                    state.copy(likedIds = ids, isLiked = activeLiked)
                }
            }
        }
        viewModelScope.launch(Dispatchers.IO) {
            db.pinnedItemDao().observeAll().collect { rows ->
                _uiState.update { it.copy(pinnedIds = rows.map { p -> p.itemId }.toSet()) }
            }
        }
        viewModelScope.launch(Dispatchers.IO) {
            db.playHistoryDao().observeRecent(30).collect { rows ->
                val mapped = rows.map { row ->
                    NativeTrackItem(
                        canonicalId = row.canonicalId,
                        title = row.title,
                        artist = row.artist,
                        album = row.album,
                        artworkUrl = row.artworkUrl,
                        durationMs = row.listenedMs,
                        sourceType = "history"
                    )
                }
                _uiState.update { it.copy(history = mapped) }
            }
        }
    }

    private fun observeCoordinatorFlows() {
        viewModelScope.launch(Dispatchers.IO) {
            SonoraPlaybackCoordinator.fullSnapshotFlow.collect { raw ->
                applyFullSnapshotJson(raw)
            }
        }
        viewModelScope.launch(Dispatchers.IO) {
            SonoraPlaybackCoordinator.tickFlow.collect { raw ->
                if (raw.isBlank()) return@collect
                runCatching {
                    val o = JSONObject(raw)
                    val pos = o.optLong("p", 0L).coerceAtLeast(0L)
                    val dur = o.optLong("t", 0L).coerceAtLeast(0L)
                    val buf = o.optBoolean("buf", false)
                    _positionMs.value = pos
                    _uiState.update { state ->
                        if (state.durationMs == dur && state.isBuffering == buf) state
                        else state.copy(
                            durationMs = if (dur > 0L) dur else state.durationMs,
                            isBuffering = buf
                        )
                    }
                }
            }
        }
        viewModelScope.launch {
            SonoraPlaybackCoordinator.openNowPlayingFlow.collect {
                _openNowPlayingEvents.tryEmit(Unit)
            }
        }
        viewModelScope.launch {
            SonoraPlaybackCoordinator.sponsorSkipFlow.collect { event ->
                _sponsorSkipEvents.tryEmit(event)
            }
        }
    }

    private fun applyFullSnapshotJson(raw: String) {
        if (raw.isBlank()) return
        runCatching {
            val o = JSONObject(raw)
            val currentObj = o.optJSONObject("currentTrack")
            val currentTrack = currentObj?.let { parseTrackJson(it) }
            val queueArr = o.optJSONArray("queue") ?: JSONArray()
            val queue = buildList {
                for (i in 0 until queueArr.length()) {
                    val item = queueArr.optJSONObject(i) ?: continue
                    parseTrackJson(item)?.let(::add)
                }
            }
            val sponsorArr = o.optJSONArray("sponsorSegments")
            val sponsorSegments = buildList {
                if (sponsorArr != null) {
                    for (i in 0 until sponsorArr.length()) {
                        val s = sponsorArr.optJSONObject(i) ?: continue
                        val start = s.optLong("s", -1L)
                        val end = s.optLong("e", -1L)
                        val uuid = s.optString("u").ifBlank { "$start-$end" }
                        if (start >= 0L && end > start) {
                            add(SponsorSegment(uuid = uuid, startMs = start, endMs = end, category = "music_offtopic"))
                        }
                    }
                }
            }
            val idx = o.optInt("currentIndex", o.optInt("queueIndex", -1))
            val isPlaying = o.optBoolean("isPlaying", false) || o.optString("status") == "playing"
            val isBuffering = o.optBoolean("isBuffering", false) || o.optString("status") == "buffering"
            val shuffle = o.optBoolean("shuffleMode", o.optBoolean("shuffle", false))
            val repeat = SonoraRepeatMode.fromWire(o.optString("repeatMode", "off"))
            val autoplay = o.optBoolean("autoplayEnabled", true)
            val dur = o.optLong("durationMs", currentTrack?.durationMs ?: 0L).coerceAtLeast(0L)
            val pos = o.optLong("positionMs", 0L).coerceAtLeast(0L)
            val sleepEndAt = o.optLong("sleepTimerEndAtMs", 0L).coerceAtLeast(0L)
            val sleepEot = o.optBoolean("sleepTimerEndOfTrack", false)
            val limiter = o.optBoolean("limiterActive", false)
            val eqPreset = o.optString("activeEqPreset").takeIf { it.isNotBlank() && it != "null" }
            val speed = o.optDouble("playbackSpeed", 1.0).toFloat().coerceIn(0.5f, 2.0f)
            val pitch = o.optDouble("playbackPitch", 1.0).toFloat().coerceIn(0.5f, 2.0f)
            val lockPitch = o.optBoolean("lockPitch", true)
            val balance = o.optDouble("stereoBalance", 0.0).toFloat().coerceIn(-1.0f, 1.0f)
            val mono = o.optBoolean("monoDownmix", false)
            val formatSpec = o.optString("audioFormatSpec")
                .ifBlank { o.optString("audioQualityLabel") }
                .takeIf { it.isNotBlank() && it != "null" }
            val err = o.optString("error").takeIf { it.isNotBlank() && it != "null" }

            _positionMs.value = pos
            _uiState.update { prev ->
                val likedNow = currentTrack?.canonicalId?.let { it in prev.likedIds }
                    ?: o.optBoolean("isLiked", false)
                val nextPreset = eqPreset ?: prev.activeEqPreset
                prev.copy(
                    currentTrack = currentTrack,
                    queue = queue,
                    currentIndex = idx,
                    isPlaying = isPlaying,
                    isBuffering = isBuffering,
                    shuffleEnabled = shuffle,
                    repeatMode = repeat,
                    autoplayEnabled = autoplay,
                    isLiked = likedNow,
                    audioFormatSpec = formatSpec,
                    durationMs = dur,
                    sleepTimerEndAtMs = sleepEndAt,
                    sleepTimerEndOfTrack = sleepEot,
                    activeEqPreset = nextPreset,
                    limiterActive = limiter,
                    eqState = prev.eqState.copy(limiterActive = limiter, presetName = nextPreset),
                    playbackSpeed = speed,
                    playbackPitch = pitch,
                    lockPitch = lockPitch,
                    stereoBalance = balance,
                    monoDownmix = mono,
                    sponsorSegments = sponsorSegments,
                    playbackError = err,
                    lastPlayedTrack = currentTrack ?: prev.lastPlayedTrack
                )
            }
            updatePositionTicker(isPlaying)
            if (currentTrack != null && currentTrack.canonicalId != lastPersistedTrackId) {
                lastPersistedTrackId = currentTrack.canonicalId
                val safeRef = currentTrack.streamRef?.takeIf {
                    it.startsWith("file://") || it.startsWith("content://")
                }
                val persistedTrack = currentTrack.copy(streamRef = safeRef)
                viewModelScope.launch(Dispatchers.IO) {
                    SonoraPreferences.saveLastTrack(appCtx, persistedTrack.toJsonString())
                }
            }
        }
    }

    private fun parseTrackJson(o: JSONObject): NativeTrackItem? {
        val id = o.optString("id").ifBlank { o.optString("canonicalId") }.trim()
        if (id.isEmpty()) return null
        return NativeTrackItem(
            canonicalId = id,
            title = o.optString("title").ifBlank { "Untitled" },
            artist = o.optString("artistName").ifBlank { o.optString("artist", "Unknown Artist") },
            album = o.optString("albumTitle").ifBlank { o.optString("album", "Single") },
            artworkUrl = o.optString("artworkPath").ifBlank { o.optString("artworkUrl") }
                .takeIf { it.isNotBlank() && it != "null" },
            durationMs = o.optLong("durationMs", 0L).coerceAtLeast(0L),
            sourceType = o.optString("providerId", "catalog"),
            streamRef = o.optString("sourceUri").takeIf { it.isNotBlank() && it != "null" },
            matchedVideoId = o.optString("matchedRemoteId").takeIf { it.isNotBlank() && it != "null" },
            trackNumber = o.optInt("trackNumber", 0)
        )
    }

    private fun updatePositionTicker(isPlaying: Boolean) {
        if (!isPlaying) {
            tickerJob?.cancel()
            tickerJob = null
            return
        }
        if (tickerJob?.isActive == true) return
        tickerJob = viewModelScope.launch {
            while (isActive) {
                val ctrl = mediaController
                if (ctrl != null && ctrl.isPlaying) {
                    _positionMs.value = ctrl.currentPosition.coerceAtLeast(0L)
                }
                delay(250L)
            }
        }
    }

    fun getLatestPositionMs(): Long = mediaController?.currentPosition?.coerceAtLeast(0L) ?: _positionMs.value

    fun showToast(message: String) {
        _toastEvents.tryEmit(message)
    }

    private suspend fun toQueueTrackWithOffline(track: NativeTrackItem): AndroidQueueTrack {
        val offlineUri = runCatching { OfflineDownloadManager.getLocalAudioUri(appCtx, track.canonicalId) }.getOrNull()
        return track.toAndroidQueueTrack(offlinePath = offlineUri)
    }

    fun playQueue(tracks: List<NativeTrackItem>, startIndex: Int = 0, autoPlay: Boolean = true) {
        if (tracks.isEmpty()) return
        val safeIdx = startIndex.coerceIn(0, tracks.lastIndex)
        playQueueJob?.cancel()
        playQueueJob = viewModelScope.launch(Dispatchers.IO) {
            val queue = tracks.mapIndexed { idx, item ->
                if (idx == safeIdx || idx == safeIdx + 1) toQueueTrackWithOffline(item)
                else item.toAndroidQueueTrack()
            }
            SonoraPlaybackCoordinator.ensureServiceStarted(appCtx, requireForeground = autoPlay) { svc ->
                svc.loadQueueAndPlay(queue, safeIdx, autoPlay)
            }
        }
    }

    fun playTrack(track: NativeTrackItem) {
        playQueue(listOf(track), 0, autoPlay = true)
    }

    fun playNext(track: NativeTrackItem) {
        viewModelScope.launch(Dispatchers.IO) {
            val qTrack = toQueueTrackWithOffline(track)
            SonoraPlaybackCoordinator.ensureServiceStarted(appCtx, requireForeground = false) { svc ->
                svc.playNextInQueueInPlace(qTrack)
            }
            _toastEvents.tryEmit("Playing Next: ${track.title}")
        }
    }

    fun addToQueue(track: NativeTrackItem) {
        viewModelScope.launch(Dispatchers.IO) {
            val qTrack = toQueueTrackWithOffline(track)
            SonoraPlaybackCoordinator.ensureServiceStarted(appCtx, requireForeground = false) { svc ->
                svc.addTrackToQueueInPlace(qTrack)
            }
            _toastEvents.tryEmit("Added to Queue: ${track.title}")
        }
    }

    fun removeFromQueue(index: Int) {
        val state = _uiState.value
        val removed = state.queue.getOrNull(index) ?: return
        _uiState.update { prev ->
            if (index !in prev.queue.indices) return@update prev
            val next = prev.queue.toMutableList().apply { removeAt(index) }
            val nextIdx = when {
                next.isEmpty() -> -1
                index < prev.currentIndex -> prev.currentIndex - 1
                index == prev.currentIndex -> prev.currentIndex.coerceAtMost(next.lastIndex)
                else -> prev.currentIndex
            }
            prev.copy(queue = next, currentIndex = nextIdx)
        }
        SonoraPlaybackCoordinator.ensureServiceStarted(appCtx, requireForeground = false) { svc ->
            svc.removeQueueItemInPlace(index)
        }
        _richToastEvents.tryEmit(
            SonoraToastEvent(
                message = "Removed ${removed.title}",
                actionLabel = "Undo",
                durationMs = 4_000L,
                onAction = {
                    viewModelScope.launch(Dispatchers.IO) {
                        val qTrack = toQueueTrackWithOffline(removed)
                        val restoreIdx = index
                        SonoraPlaybackCoordinator.ensureServiceStarted(appCtx, requireForeground = false) { svc ->
                            val targetSize = _uiState.value.queue.size
                            svc.addTrackToQueueInPlace(qTrack)
                            if (restoreIdx in 0 until targetSize) {
                                svc.moveQueueItemInPlace(targetSize, restoreIdx)
                            }
                        }
                    }
                }
            )
        )
    }

    fun moveQueueItem(fromIndex: Int, toIndex: Int) {
        if (fromIndex == toIndex) return
        _uiState.update { state ->
            if (fromIndex !in state.queue.indices || toIndex !in state.queue.indices) return@update state
            val next = state.queue.toMutableList()
            val moved = next.removeAt(fromIndex)
            next.add(toIndex, moved)
            val nextIdx = when (state.currentIndex) {
                fromIndex -> toIndex
                in (fromIndex + 1)..toIndex -> state.currentIndex - 1
                in toIndex until fromIndex -> state.currentIndex + 1
                else -> state.currentIndex
            }
            state.copy(queue = next, currentIndex = nextIdx)
        }
        SonoraPlaybackCoordinator.ensureServiceStarted(appCtx, requireForeground = false) { svc ->
            svc.moveQueueItemInPlace(fromIndex, toIndex)
        }
    }

    fun promoteQueueItemToNext(index: Int) {
        val state = _uiState.value
        val cur = state.currentIndex
        if (index !in state.queue.indices || index == cur || cur < 0) return
        val target = if (index > cur) cur + 1 else cur
        if (target == index) return
        moveQueueItem(index, target)
        _toastEvents.tryEmit("Moved to Play Next")
    }

    fun clearQueueWithUndo() {
        val prev = _uiState.value.queue
        val prevIdx = _uiState.value.currentIndex.coerceAtLeast(0)
        if (prev.isEmpty()) return
        _uiState.update {
            it.copy(
                queue = emptyList(),
                currentIndex = -1,
                undoClearQueue = prev,
                undoClearIndex = prevIdx
            )
        }
        SonoraPlaybackCoordinator.ensureServiceStarted(appCtx, requireForeground = false) { svc ->
            svc.loadQueueAndPlay(emptyList(), 0, false)
        }
        _richToastEvents.tryEmit(
            SonoraToastEvent(
                message = "Queue cleared",
                actionLabel = "Undo",
                durationMs = 4_000L,
                onAction = { restoreClearedQueue() },
                onExpired = { dismissUndoClear() }
            )
        )
    }

    fun restoreClearedQueue() {
        val saved = _uiState.value.undoClearQueue ?: return
        val idx = _uiState.value.undoClearIndex
        _uiState.update { it.copy(undoClearQueue = null) }
        playQueue(saved, idx, autoPlay = false)
    }

    fun dismissUndoClear() {
        _uiState.update { it.copy(undoClearQueue = null) }
    }

    fun resetPlaybackEngine() {
        playQueueJob?.cancel()
        playQueueJob = null
        _uiState.update {
            it.copy(
                playbackError = null,
                isBuffering = false,
                isPlaying = false,
                queue = emptyList(),
                currentIndex = -1,
                currentTrack = null
            )
        }
        _positionMs.value = 0L
        SonoraPlaybackCoordinator.ensureServiceStarted(appCtx, requireForeground = false) { svc ->
            svc.resetPlaybackEngine {
                _richToastEvents.tryEmit(
                    SonoraToastEvent(message = "Playback engine reset")
                )
            }
        }
    }

    fun togglePlayPause() {
        val state = _uiState.value
        if (state.currentTrack == null) {
            resumeLastPlayed()
            return
        }
        val target = !state.isPlaying
        SonoraPlaybackCoordinator.ensureServiceStarted(appCtx, requireForeground = target) { svc ->
            svc.playPause(target)
        }
    }

    fun resumeLastPlayed() {
        val last = _uiState.value.lastPlayedTrack ?: return
        playTrack(last)
    }

    fun skipNext() {
        SonoraPlaybackCoordinator.ensureServiceStarted(appCtx, requireForeground = false) { svc ->
            svc.skipNext()
        }
    }

    fun skipPrevious() {
        SonoraPlaybackCoordinator.ensureServiceStarted(appCtx, requireForeground = false) { svc ->
            svc.skipPrevious()
        }
    }

    fun seekTo(positionMs: Long) {
        val clamped = positionMs.coerceAtLeast(0L)
        _positionMs.value = clamped
        SonoraPlaybackCoordinator.ensureServiceStarted(appCtx, requireForeground = false) { svc ->
            svc.seekToMs(clamped)
        }
    }

    fun seekByDelta(deltaMs: Long) {
        val cur = getLatestPositionMs()
        val dur = _uiState.value.durationMs
        val target = if (dur > 0L) (cur + deltaMs).coerceIn(0L, dur) else (cur + deltaMs).coerceAtLeast(0L)
        seekTo(target)
    }

    fun toggleShuffle() {
        val next = !_uiState.value.shuffleEnabled
        val repeat = _uiState.value.repeatMode
        SonoraPlaybackCoordinator.ensureServiceStarted(appCtx, requireForeground = false) { svc ->
            svc.setShuffleAndRepeat(next, repeat.wireName)
        }
    }

    fun cycleRepeat() {
        val next = _uiState.value.repeatMode.next()
        val shuffle = _uiState.value.shuffleEnabled
        SonoraPlaybackCoordinator.ensureServiceStarted(appCtx, requireForeground = false) { svc ->
            svc.setShuffleAndRepeat(shuffle, next.wireName)
        }
    }

    fun setAutoplayEnabled(enabled: Boolean) {
        _uiState.update { it.copy(autoplayEnabled = enabled) }
        viewModelScope.launch(Dispatchers.IO) { SonoraPreferences.setAutoplay(appCtx, enabled) }
        SonoraPlaybackCoordinator.ensureServiceStarted(appCtx, requireForeground = false) { svc ->
            svc.setAutoplayEnabled(enabled)
        }
    }

    /**
     * Sleep timer selector:
     * - `0`: Cancel sleep timer
     * - `-1`: End of current track
     * - `> 0`: Minutes countdown (SonoraPlaybackService handles the 8s linear fade-out)
     */
    fun setSleepTimerMinutes(minutes: Int) {
        when {
            minutes == 0 -> {
                _uiState.update { it.copy(sleepTimerEndAtMs = 0L, sleepTimerEndOfTrack = false) }
                SonoraPlaybackCoordinator.ensureServiceStarted(appCtx, requireForeground = false) { svc ->
                    svc.setSleepTimerEndOfTrack(false)
                    svc.setSleepTimerDurationMs(0L)
                }
                _toastEvents.tryEmit("Sleep timer off")
            }
            minutes < 0 -> {
                _uiState.update { it.copy(sleepTimerEndAtMs = 0L, sleepTimerEndOfTrack = true) }
                SonoraPlaybackCoordinator.ensureServiceStarted(appCtx, requireForeground = false) { svc ->
                    svc.setSleepTimerDurationMs(0L)
                    svc.setSleepTimerEndOfTrack(true)
                }
                _toastEvents.tryEmit("Sleep at end of track")
            }
            else -> {
                val ms = minutes * 60_000L
                val endAt = System.currentTimeMillis() + ms
                _uiState.update { it.copy(sleepTimerEndAtMs = endAt, sleepTimerEndOfTrack = false) }
                SonoraPlaybackCoordinator.ensureServiceStarted(appCtx, requireForeground = false) { svc ->
                    svc.setSleepTimerDurationMs(ms)
                }
                _toastEvents.tryEmit("Sleep timer: ${minutes}m")
            }
        }
    }

    fun applyDspState(next: EqUiState) {
        val crossfadeMs = RemoteServerPrefs.getCrossfadeMs(appCtx)
        val json = next.toDspJson(crossfadeMs)
        _uiState.update { it.copy(eqState = next, activeEqPreset = next.presetName) }
        viewModelScope.launch(Dispatchers.IO) {
            SonoraPreferences.setEqPreset(appCtx, next.presetName)
            SonoraPreferences.setNormalization(appCtx, next.normalizationEnabled)
            if (next.autoSwitchByDevice) {
                routeMonitor?.saveProfile(next.activeRouteKey, json.toString())
            }
        }
        SonoraPlaybackCoordinator.ensureServiceStarted(appCtx, requireForeground = false) { svc ->
            svc.applyDspSettings(json)
        }
    }

    fun selectEqPreset(presetName: String) {
        val bands = EqUiState.PRESETS[presetName] ?: return
        val enabled = presetName != "Flat" || _uiState.value.eqState.bassBoostDb > 0.05f
        applyDspState(_uiState.value.eqState.copy(enabled = enabled, presetName = presetName, bandsDb = bands))
    }

    fun setAutoSwitchDeviceEq(enabled: Boolean) {
        routeMonitor?.setAutoSwitchEnabled(enabled)
        _uiState.update { it.copy(eqState = it.eqState.copy(autoSwitchByDevice = enabled)) }
        viewModelScope.launch(Dispatchers.IO) {
            SonoraPreferences.setAutoSwitchEqByDevice(appCtx, enabled)
        }
    }

    fun setCrossfadeSec(sec: Int) {
        val clamped = sec.coerceIn(0, 12)
        viewModelScope.launch(Dispatchers.IO) { SonoraPreferences.setCrossfadeSec(appCtx, clamped) }
        val json = _uiState.value.eqState.toDspJson(clamped * 1000)
        SonoraPlaybackCoordinator.ensureServiceStarted(appCtx, requireForeground = false) { svc ->
            svc.applyDspSettings(json)
        }
    }

    fun setNormalization(enabled: Boolean) {
        applyDspState(_uiState.value.eqState.copy(normalizationEnabled = enabled))
    }

    fun setSkipSilence(enabled: Boolean) {
        viewModelScope.launch(Dispatchers.IO) { SonoraPreferences.setTrimSilence(appCtx, enabled) }
        SonoraPlaybackCoordinator.ensureServiceStarted(appCtx, requireForeground = false) { svc ->
            svc.setSkipSilenceEnabled(enabled)
        }
    }

    fun setUsbBitPerfect(enabled: Boolean) {
        viewModelScope.launch(Dispatchers.IO) { SonoraPreferences.setUsbBitPerfect(appCtx, enabled) }
        SonoraPlaybackCoordinator.ensureServiceStarted(appCtx, requireForeground = false) { svc ->
            svc.setUsbBitPerfectEnabled(enabled)
        }
    }

    fun setGaplessEnabled(enabled: Boolean) {
        viewModelScope.launch(Dispatchers.IO) { SonoraPreferences.setGapless(appCtx, enabled) }
        SonoraPlaybackCoordinator.ensureServiceStarted(appCtx, requireForeground = false) { svc ->
            svc.setGaplessEnabled(enabled)
        }
    }

    fun setPlaybackSpeedAndPitch(speed: Float, pitch: Float, lockPitch: Boolean) {
        val clampedSpeed = speed.coerceIn(0.5f, 2.0f)
        val clampedPitch = pitch.coerceIn(0.5f, 2.0f)
        _uiState.update {
            it.copy(
                playbackSpeed = clampedSpeed,
                playbackPitch = clampedPitch,
                lockPitch = lockPitch
            )
        }
        SonoraPlaybackCoordinator.ensureServiceStarted(appCtx, requireForeground = false) { svc ->
            svc.setPlaybackSpeedAndPitch(clampedSpeed, clampedPitch, lockPitch)
        }
    }

    fun resetSpeedAndPitch() {
        setPlaybackSpeedAndPitch(speed = 1.0f, pitch = 1.0f, lockPitch = true)
    }

    fun setStereoBalance(balance: Float) {
        val clamped = balance.coerceIn(-1.0f, 1.0f)
        _uiState.update { it.copy(stereoBalance = clamped) }
        viewModelScope.launch(Dispatchers.IO) {
            SonoraPreferences.setStereoBalance(appCtx, clamped)
        }
        SonoraPlaybackCoordinator.ensureServiceStarted(appCtx, requireForeground = false) { svc ->
            svc.setStereoBalanceAndMono(clamped, _uiState.value.monoDownmix)
        }
    }

    fun setMonoDownmix(mono: Boolean) {
        _uiState.update { it.copy(monoDownmix = mono) }
        viewModelScope.launch(Dispatchers.IO) {
            SonoraPreferences.setMonoDownmix(appCtx, mono)
        }
        SonoraPlaybackCoordinator.ensureServiceStarted(appCtx, requireForeground = false) { svc ->
            svc.setStereoBalanceAndMono(_uiState.value.stereoBalance, mono)
        }
    }

    fun updateAmbientMixer(
        brown: Float,
        pink: Float,
        rain: Float,
        masterVol: Float,
        blendWithMusic: Boolean
    ) {
        val requireFg = !blendWithMusic && (brown > 0.005f || pink > 0.005f || rain > 0.005f)
        SonoraPlaybackCoordinator.ensureServiceStarted(appCtx, requireForeground = requireFg) { svc ->
            svc.updateAmbientMixer(brown, pink, rain, masterVol, blendWithMusic)
        }
    }

    fun toggleSoloFocusPlayPause() {
        SonoraPlaybackCoordinator.ensureServiceStarted(appCtx, requireForeground = false) { svc ->
            svc.toggleSoloFocusPlayPause()
        }
    }

    fun stopAmbientMixer() {
        SonoraPlaybackCoordinator.ensureServiceStarted(appCtx, requireForeground = false) { svc ->
            svc.stopAmbientMixer()
        }
    }

    fun setAmbientFocusTimerMinutes(minutes: Int) {
        SonoraPlaybackCoordinator.ensureServiceStarted(appCtx, requireForeground = false) { svc ->
            svc.setAmbientFocusTimerMinutes(minutes)
        }
        if (minutes > 0) {
            _toastEvents.tryEmit("Focus timer: ${minutes}m")
        }
    }

    fun setPreferStudioMasters(enabled: Boolean) {
        viewModelScope.launch(Dispatchers.IO) { SonoraPreferences.setPreferStudioMasters(appCtx, enabled) }
    }

    fun setSkipSponsorBlock(enabled: Boolean) {
        viewModelScope.launch(Dispatchers.IO) { SonoraPreferences.setSkipSponsorBlock(appCtx, enabled) }
        SonoraPlaybackCoordinator.ensureServiceStarted(appCtx, requireForeground = false) { svc ->
            svc.setSponsorBlockEnabled(enabled)
        }
    }

    fun undoSponsorSkip(event: SponsorSkipEvent) {
        SonoraPlaybackCoordinator.ensureServiceStarted(appCtx, requireForeground = false) { svc ->
            svc.undoSponsorBlockSkip(event.uuid, event.startMs)
        }
    }

    fun loadAudioVersionCandidates(track: NativeTrackItem) {
        _uiState.update { it.copy(loadingAudioVersions = true, audioVersionOptions = emptyList()) }
        viewModelScope.launch(Dispatchers.IO) {
            val hasOverride = runCatching {
                db.trackSourceOverrideDao().getByCanonicalId(track.canonicalId) != null
            }.getOrDefault(false)
            val options = runCatching {
                AudioSourceWaterfall.fetchVersionCandidates(
                    context = appCtx,
                    title = track.title,
                    artist = track.artist,
                    durationMs = track.durationMs
                )
            }.getOrDefault(emptyList())
            _uiState.update {
                it.copy(
                    loadingAudioVersions = false,
                    audioVersionOptions = options,
                    activeOverrideExists = hasOverride
                )
            }
        }
    }

    fun clearAudioVersionCandidates() {
        _uiState.update { it.copy(loadingAudioVersions = false, audioVersionOptions = emptyList()) }
    }

    fun selectAudioVersion(track: NativeTrackItem, option: AudioVersionOption) {
        _toastEvents.tryEmit("Switching audio version...")
        _uiState.update { it.copy(activeOverrideExists = true) }
        viewModelScope.launch(Dispatchers.IO) {
            runCatching {
                db.trackSourceOverrideDao().upsert(
                    TrackSourceOverrideEntity(
                        canonicalId = track.canonicalId,
                        overrideVideoId = option.videoId,
                        sourceType = option.sourceType,
                        streamUrl = option.streamUrl,
                        title = option.title,
                        channel = option.channel,
                        updatedAt = System.currentTimeMillis()
                    )
                )
            }
            SonoraPlaybackCoordinator.ensureServiceStarted(appCtx, requireForeground = false) { svc ->
                svc.switchActiveTrackVersion(
                    videoId = option.videoId ?: option.id,
                    title = option.title,
                    channel = option.channel,
                    sourceType = option.sourceType,
                    streamUrl = option.streamUrl
                ) { ok, err ->
                    if (ok) {
                        _toastEvents.tryEmit("Switched to ${option.channel}")
                    } else {
                        _toastEvents.tryEmit(err ?: "Could not switch version")
                    }
                }
            }
        }
        clearAudioVersionCandidates()
    }

    fun resetAudioVersionOverride(track: NativeTrackItem) {
        _uiState.update { it.copy(activeOverrideExists = false) }
        viewModelScope.launch(Dispatchers.IO) {
            runCatching {
                db.trackSourceOverrideDao().deleteByCanonicalId(track.canonicalId)
            }
            SonoraPlaybackCoordinator.ensureServiceStarted(appCtx, requireForeground = false) { svc ->
                svc.resetTrackVersionToAuto(track.canonicalId) { ok, err ->
                    if (ok) {
                        _toastEvents.tryEmit("Reset to automatic audio")
                    } else {
                        _toastEvents.tryEmit(err ?: "Could not reset version")
                    }
                }
            }
        }
        clearAudioVersionCandidates()
    }

    fun toggleLike(track: NativeTrackItem) {
        val prevState = _uiState.value
        val wasLiked = track.canonicalId in prevState.likedIds
        val nextLiked = !wasLiked

        // Optimistic 0ms UI response before Room I/O completes
        _uiState.update { state ->
            val nextIds = if (nextLiked) state.likedIds + track.canonicalId else state.likedIds - track.canonicalId
            val activeNow = state.currentTrack?.canonicalId == track.canonicalId
            state.copy(
                likedIds = nextIds,
                isLiked = if (activeNow) nextLiked else state.isLiked
            )
        }
        SonoraPlaybackCoordinator.service?.syncLikeStatusFromBridge(track.canonicalId, nextLiked)

        viewModelScope.launch(Dispatchers.IO) {
            val dao = db.likedSongDao()
            if (nextLiked) {
                dao.upsert(
                    LikedSongEntity(
                        canonicalId = track.canonicalId,
                        title = track.title,
                        artist = track.artist,
                        album = track.album,
                        artworkUrl = track.artworkUrl,
                        durationMs = track.durationMs,
                        collectionId = track.collectionId,
                        sourceType = track.sourceType,
                        streamRef = track.streamRef ?: "sonora://pending/${track.canonicalId}",
                        likedAt = System.currentTimeMillis()
                    )
                )
                _richToastEvents.tryEmit(SonoraToastEvent(message = "Saved to Liked Songs"))
            } else {
                val previousEntity = dao.getAll().firstOrNull { it.canonicalId == track.canonicalId }
                dao.deleteById(track.canonicalId)
                val hasDownload = runCatching {
                    OfflineDownloadManager.getLocalAudioUri(appCtx, track.canonicalId) != null
                }.getOrDefault(false)
                if (hasDownload) {
                    // Delay permanent offline file deletion for 4 seconds until Undo expires
                    _richToastEvents.tryEmit(
                        SonoraToastEvent(
                            message = "Removed from Liked Songs",
                            actionLabel = "Undo",
                            durationMs = 4_000L,
                            onAction = {
                                _uiState.update { st ->
                                    st.copy(
                                        likedIds = st.likedIds + track.canonicalId,
                                        isLiked = if (st.currentTrack?.canonicalId == track.canonicalId) true else st.isLiked
                                    )
                                }
                                SonoraPlaybackCoordinator.service?.syncLikeStatusFromBridge(track.canonicalId, true)
                                viewModelScope.launch(Dispatchers.IO) {
                                    if (previousEntity != null) dao.upsert(previousEntity)
                                    else dao.upsert(
                                        LikedSongEntity(
                                            canonicalId = track.canonicalId,
                                            title = track.title,
                                            artist = track.artist,
                                            album = track.album,
                                            artworkUrl = track.artworkUrl,
                                            durationMs = track.durationMs,
                                            collectionId = track.collectionId,
                                            sourceType = track.sourceType,
                                            streamRef = track.streamRef ?: "sonora://pending/${track.canonicalId}",
                                            likedAt = System.currentTimeMillis()
                                        )
                                    )
                                }
                            },
                            onExpired = {
                                viewModelScope.launch(Dispatchers.IO) {
                                    OfflineDownloadManager.removeDownload(appCtx, track.canonicalId)
                                }
                            }
                        )
                    )
                } else {
                    _richToastEvents.tryEmit(SonoraToastEvent(message = "Removed from Liked Songs"))
                }
            }
        }
    }

    fun togglePin(track: NativeTrackItem) {
        val wasPinned = track.canonicalId in _uiState.value.pinnedIds
        val pinId = "track:${track.canonicalId}"

        // Optimistic 0ms UI update
        if (wasPinned) {
            _uiState.update { it.copy(pinnedIds = it.pinnedIds - track.canonicalId) }
        }

        viewModelScope.launch(Dispatchers.IO) {
            val dao = db.pinnedItemDao()
            val existing = dao.getById(pinId)
            if (existing != null) {
                dao.deleteById(pinId)
                _richToastEvents.tryEmit(
                    SonoraToastEvent(
                        message = "Unpinned ${track.title}",
                        actionLabel = "Undo",
                        durationMs = 4_000L,
                        onAction = {
                            _uiState.update { it.copy(pinnedIds = it.pinnedIds + track.canonicalId) }
                            viewModelScope.launch(Dispatchers.IO) {
                                dao.upsert(existing)
                            }
                        }
                    )
                )
            } else {
                val count = dao.countAll()
                if (count >= 6) {
                    _uiState.update { it.copy(pinnedIds = it.pinnedIds - track.canonicalId) }
                    _richToastEvents.tryEmit(SonoraToastEvent(message = "Pin limit reached (6 max)"))
                    return@launch
                }
                _uiState.update { it.copy(pinnedIds = it.pinnedIds + track.canonicalId) }
                dao.upsert(
                    PinnedItemEntity(
                        pinId = pinId,
                        itemType = "track",
                        itemId = track.canonicalId,
                        title = track.title,
                        subtitle = track.artist,
                        artworkUrl = track.artworkUrl,
                        collectionId = track.collectionId,
                        position = count,
                        pinnedAt = System.currentTimeMillis()
                    )
                )
                _richToastEvents.tryEmit(SonoraToastEvent(message = "Pinned to Library"))
            }
        }
    }

    fun downloadTrack(track: NativeTrackItem) {
        TrackDownloadWorker.enqueue(appCtx, track)
        _toastEvents.tryEmit("Downloading ${track.title}")
    }

    override fun onCleared() {
        tickerJob?.cancel()
        routeMonitor?.stop()
        routeMonitor = null
        mediaController?.removeListener(playerListener)
        controllerFuture?.let { MediaController.releaseFuture(it) }
        mediaController = null
        controllerFuture = null
        super.onCleared()
    }
}
