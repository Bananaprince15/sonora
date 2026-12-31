package app.sonora.desktop.viewmodel

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import app.sonora.desktop.LyricsRepository
import app.sonora.desktop.LyricsTranslator
import app.sonora.desktop.SyncedLyricLine
import app.sonora.desktop.data.NativeTrackItem
import app.sonora.desktop.data.SonoraPreferences
import app.sonora.desktop.db.LyricsOffsetEntity
import app.sonora.desktop.db.SonoraDatabase
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class LyricsUiState(
    val trackId: String = "",
    val lines: List<SyncedLyricLine> = emptyList(),
    val plainLyrics: String? = null,
    val isInstrumental: Boolean = false,
    val source: String = "lrclib",
    val loading: Boolean = false,
    val offsetMs: Long = 0L,
    val translateEnabled: Boolean = false,
    val pronunciationEnabled: Boolean = false,
    val targetLang: String = "en",
    val translations: List<String> = emptyList(),
    val pronunciations: List<String> = emptyList(),
    val translating: Boolean = false
)

class LyricsViewModel(application: Application) : AndroidViewModel(application) {
    private val appCtx = application.applicationContext
    private val repo = LyricsRepository(appCtx)
    private val db = SonoraDatabase.getInstance(appCtx)

    private val _uiState = MutableStateFlow(LyricsUiState())
    val uiState: StateFlow<LyricsUiState> = _uiState.asStateFlow()

    private var currentTrack: NativeTrackItem? = null
    private var lastLoadedVideoId: String? = null
    private var loadJob: Job? = null

    init {
        viewModelScope.launch(Dispatchers.IO) {
            SonoraPreferences.lyricsTargetLang(appCtx).collect { lang ->
                _uiState.update { it.copy(targetLang = lang) }
            }
        }
    }

    private fun extractVideoId(track: NativeTrackItem): String? {
        val vidRegex = Regex("^[A-Za-z0-9_-]{11}$")
        return track.matchedVideoId?.takeIf { it.matches(vidRegex) }
            ?: track.streamRef?.takeIf { it.matches(vidRegex) }
            ?: track.canonicalId.removePrefix("yt:").takeIf { track.canonicalId.startsWith("yt:") && it.matches(vidRegex) }
    }

    fun loadForTrack(track: NativeTrackItem?, forceRefresh: Boolean = false) {
        if (track == null) {
            currentTrack = null
            lastLoadedVideoId = null
            _uiState.value = LyricsUiState(targetLang = _uiState.value.targetLang)
            return
        }
        val maybeVideoId = extractVideoId(track)
        val sameTrackLoaded = currentTrack?.canonicalId == track.canonicalId && _uiState.value.trackId == track.canonicalId
        val shouldRetryWithVideoId = sameTrackLoaded &&
            !maybeVideoId.isNullOrBlank() &&
            lastLoadedVideoId != maybeVideoId &&
            _uiState.value.lines.isEmpty() &&
            !_uiState.value.loading
        if (!forceRefresh && sameTrackLoaded && !shouldRetryWithVideoId) {
            return
        }
        currentTrack = track
        lastLoadedVideoId = maybeVideoId
        loadJob?.cancel()
        loadJob = viewModelScope.launch(Dispatchers.IO) {
            val savedOffset = runCatching { db.lyricsOffsetDao().getOffsetMs(track.canonicalId) }.getOrNull() ?: 0L
            _uiState.update {
                it.copy(
                    trackId = track.canonicalId,
                    loading = true,
                    offsetMs = savedOffset,
                    lines = if (shouldRetryWithVideoId) it.lines else emptyList(),
                    plainLyrics = if (shouldRetryWithVideoId) it.plainLyrics else null,
                    translations = if (shouldRetryWithVideoId) it.translations else emptyList(),
                    pronunciations = if (shouldRetryWithVideoId) it.pronunciations else emptyList()
                )
            }
            val result = repo.loadLyrics(
                trackName = track.title,
                artistName = track.artist,
                durationMs = track.durationMs,
                forceRefresh = forceRefresh || shouldRetryWithVideoId,
                albumName = track.album,
                videoId = maybeVideoId
            )
            if (currentTrack?.canonicalId != track.canonicalId) return@launch
            _uiState.update {
                it.copy(
                    loading = false,
                    lines = result.lines,
                    plainLyrics = result.plainLyrics,
                    isInstrumental = result.isInstrumental,
                    source = result.source
                )
            }
            if (_uiState.value.translateEnabled || _uiState.value.pronunciationEnabled) {
                fetchTranslationsIfNeeded()
            }
        }
    }

    fun refreshLyrics() {
        loadForTrack(currentTrack, forceRefresh = true)
    }

    fun adjustOffset(deltaMs: Long) {
        val trackId = currentTrack?.canonicalId ?: return
        val next = (_uiState.value.offsetMs + deltaMs).coerceIn(-10_000L, 10_000L)
        _uiState.update { it.copy(offsetMs = next) }
        viewModelScope.launch(Dispatchers.IO) {
            runCatching {
                db.lyricsOffsetDao().upsert(
                    LyricsOffsetEntity(
                        canonicalId = trackId,
                        offsetMs = next,
                        updatedAt = System.currentTimeMillis()
                    )
                )
            }
        }
    }

    fun toggleTranslate() {
        val next = !_uiState.value.translateEnabled
        _uiState.update { it.copy(translateEnabled = next) }
        if (next) fetchTranslationsIfNeeded()
    }

    fun togglePronunciation() {
        val next = !_uiState.value.pronunciationEnabled
        _uiState.update { it.copy(pronunciationEnabled = next) }
        if (next) fetchTranslationsIfNeeded()
    }

    private fun fetchTranslationsIfNeeded() {
        val state = _uiState.value
        val trackId = currentTrack?.canonicalId ?: return
        if (state.lines.isEmpty() || state.translating) return
        if (state.translations.size == state.lines.size && state.pronunciations.size == state.lines.size) return

        viewModelScope.launch(Dispatchers.IO) {
            _uiState.update { it.copy(translating = true) }
            val res = LyricsTranslator.translateLines(
                context = appCtx,
                canonicalId = trackId,
                targetLang = state.targetLang,
                lines = state.lines.map { it.text }
            )
            if (currentTrack?.canonicalId != trackId) return@launch
            _uiState.update {
                it.copy(
                    translating = false,
                    translations = if (res.ok) res.translations else it.translations,
                    pronunciations = if (res.ok) res.pronunciations else it.pronunciations
                )
            }
        }
    }
}
