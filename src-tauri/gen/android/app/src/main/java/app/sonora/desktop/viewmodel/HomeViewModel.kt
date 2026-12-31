package app.sonora.desktop.viewmodel

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import app.sonora.desktop.data.BrowseCategory
import app.sonora.desktop.data.NativeAlbumItem
import app.sonora.desktop.data.NativeCatalogRepository
import app.sonora.desktop.data.NativeTrackItem
import app.sonora.desktop.data.SonoraPreferences
import app.sonora.desktop.db.SonoraDatabase
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class HomeUiState(
    val chartRegion: String = "global",
    val hideDjRemixes: Boolean = true,
    val isLoading: Boolean = true,
    val isRefreshing: Boolean = false,
    val jumpBackIn: List<NativeTrackItem> = emptyList(),
    val topAlbums: List<NativeAlbumItem> = emptyList(),
    val topSongs: List<NativeTrackItem> = emptyList(),
    val madeForYouSubtitle: String = "Personalized mixes from your plays",
    val madeForYouTracks: List<NativeTrackItem> = emptyList(),
    val quickMixes: List<BrowseCategory> = NativeCatalogRepository.BROWSE_CATEGORIES.take(6),
    val error: String? = null
)

class HomeViewModel(application: Application) : AndroidViewModel(application) {
    private val appCtx = application.applicationContext
    private val db = SonoraDatabase.getInstance(appCtx)

    private val _uiState = MutableStateFlow(HomeUiState())
    val uiState: StateFlow<HomeUiState> = _uiState.asStateFlow()

    private var initialLoadDone = false

    init {
        observeJumpBackIn()
        observePrefsAndLoad()
    }

    private fun observeJumpBackIn() {
        viewModelScope.launch(Dispatchers.IO) {
            db.playHistoryDao().observeRecent(40).collect { rows ->
                val distinct = LinkedHashMap<String, NativeTrackItem>()
                for (r in rows) {
                    if (!distinct.containsKey(r.canonicalId)) {
                        distinct[r.canonicalId] = NativeTrackItem(
                            canonicalId = r.canonicalId,
                            title = r.title,
                            artist = r.artist,
                            album = r.album,
                            artworkUrl = r.artworkUrl,
                            sourceType = "history"
                        )
                    }
                    if (distinct.size >= 4) break
                }
                _uiState.update { it.copy(jumpBackIn = distinct.values.toList()) }
            }
        }
    }

    private fun observePrefsAndLoad() {
        viewModelScope.launch(Dispatchers.IO) {
            combine(
                SonoraPreferences.chartRegion(appCtx),
                SonoraPreferences.hideDjRemixes(appCtx)
            ) { region, hideDj -> region to hideDj }
                .distinctUntilChanged()
                .collect { (region, hideDj) ->
                    _uiState.update { it.copy(chartRegion = region, hideDjRemixes = hideDj) }
                    loadHomeContent(region, hideDj, forceRefresh = false)
                }
        }
    }

    fun selectChartRegion(region: String) {
        viewModelScope.launch(Dispatchers.IO) {
            SonoraPreferences.setChartRegion(appCtx, region)
        }
    }

    fun refresh() {
        val state = _uiState.value
        if (state.isRefreshing) return
        viewModelScope.launch(Dispatchers.IO) {
            _uiState.update { it.copy(isRefreshing = true, error = null) }
            loadHomeContent(state.chartRegion, state.hideDjRemixes, forceRefresh = true)
            _uiState.update { it.copy(isRefreshing = false) }
        }
    }

    private suspend fun loadHomeContent(
        region: String,
        hideDjRemixes: Boolean,
        forceRefresh: Boolean
    ) {
        if (!initialLoadDone) {
            _uiState.update { it.copy(isLoading = true) }
        }
        val charts = NativeCatalogRepository.fetchCharts(
            context = appCtx,
            region = region,
            hideDjRemixes = hideDjRemixes,
            forceRefresh = forceRefresh
        )
        _uiState.update {
            it.copy(
                isLoading = false,
                topAlbums = charts.albums,
                topSongs = charts.songs,
                error = charts.error
            )
        }
        initialLoadDone = true

        // Load personalized related tracks after charts render so initial frame stays instant
        val madeForYou = NativeCatalogRepository.buildMadeFromYourPlays(
            context = appCtx,
            hideDjRemixes = hideDjRemixes
        )
        _uiState.update {
            it.copy(
                madeForYouSubtitle = madeForYou.subtitle,
                madeForYouTracks = madeForYou.tracks
            )
        }
    }
}
