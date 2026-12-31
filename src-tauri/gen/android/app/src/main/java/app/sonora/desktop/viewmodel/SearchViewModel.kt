package app.sonora.desktop.viewmodel

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import app.sonora.desktop.data.BrowseCategory
import app.sonora.desktop.data.NativeCatalogRepository
import app.sonora.desktop.data.NativeTrackItem
import app.sonora.desktop.data.SonoraPreferences
import app.sonora.desktop.db.SonoraDatabase
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.firstOrNull
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class SearchUiState(
    val query: String = "",
    val recentSearches: List<String> = emptyList(),
    val localMatches: List<NativeTrackItem> = emptyList(),
    val remoteResults: List<NativeTrackItem> = emptyList(),
    val isSearchingRemote: Boolean = false,
    val categories: List<BrowseCategory> = NativeCatalogRepository.BROWSE_CATEGORIES
)

class SearchViewModel(application: Application) : AndroidViewModel(application) {
    private val appCtx = application.applicationContext
    private val db = SonoraDatabase.getInstance(appCtx)

    private val _uiState = MutableStateFlow(SearchUiState())
    val uiState: StateFlow<SearchUiState> = _uiState.asStateFlow()

    private var cachedLibraryTracks: List<NativeTrackItem> = emptyList()
    private var searchJob: Job? = null

    init {
        viewModelScope.launch(Dispatchers.IO) {
            SonoraPreferences.recentSearches(appCtx).collect { recents ->
                _uiState.update { it.copy(recentSearches = recents) }
            }
        }
        viewModelScope.launch(Dispatchers.IO) {
            db.likedSongDao().observeAll().collect { liked ->
                rebuildLocalIndex(liked = liked.map {
                    NativeTrackItem(
                        canonicalId = it.canonicalId,
                        title = it.title,
                        artist = it.artist,
                        album = it.album,
                        artworkUrl = it.artworkUrl,
                        durationMs = it.durationMs,
                        collectionId = it.collectionId,
                        sourceType = it.sourceType,
                        streamRef = it.streamRef
                    )
                })
            }
        }
    }

    private suspend fun rebuildLocalIndex(liked: List<NativeTrackItem>) {
        val downloads = runCatching { db.downloadedTrackDao().getAll() }.getOrDefault(emptyList())
            .map {
                NativeTrackItem(
                    canonicalId = it.canonicalId,
                    title = it.title,
                    artist = it.artist,
                    album = it.album,
                    artworkUrl = it.artworkUrl,
                    durationMs = it.durationMs,
                    sourceType = "offline",
                    streamRef = it.localFilePath
                )
            }
        val map = LinkedHashMap<String, NativeTrackItem>()
        for (item in (downloads + liked)) map.putIfAbsent(item.canonicalId, item)
        cachedLibraryTracks = map.values.toList()
        val q = _uiState.value.query
        if (q.isNotBlank()) {
            _uiState.update { it.copy(localMatches = filterLocal(q)) }
        }
    }

    private fun filterLocal(query: String): List<NativeTrackItem> {
        val needle = query.trim().lowercase()
        if (needle.isEmpty()) return emptyList()
        return cachedLibraryTracks.filter {
            it.title.lowercase().contains(needle) ||
                it.artist.lowercase().contains(needle) ||
                it.album.lowercase().contains(needle)
        }.take(8)
    }

    fun onQueryChange(newQuery: String) {
        _uiState.update {
            it.copy(
                query = newQuery,
                localMatches = filterLocal(newQuery)
            )
        }
        searchJob?.cancel()
        val clean = newQuery.trim()
        if (clean.isEmpty()) {
            _uiState.update { it.copy(remoteResults = emptyList(), isSearchingRemote = false) }
            return
        }
        searchJob = viewModelScope.launch(Dispatchers.IO) {
            delay(280L)
            _uiState.update { it.copy(isSearchingRemote = true) }
            val hideDj = SonoraPreferences.hideDjRemixes(appCtx).firstOrNull() ?: true
            val results = NativeCatalogRepository.searchCatalog(appCtx, clean, hideDj)
            _uiState.update { state ->
                if (state.query.trim() == clean) {
                    state.copy(remoteResults = results, isSearchingRemote = false)
                } else state
            }
        }
    }

    fun submitQuery(query: String = _uiState.value.query) {
        val clean = query.trim()
        if (clean.isEmpty()) return
        onQueryChange(clean)
        viewModelScope.launch(Dispatchers.IO) {
            SonoraPreferences.addRecentSearch(appCtx, clean)
        }
    }

    fun removeRecent(term: String) {
        viewModelScope.launch(Dispatchers.IO) {
            SonoraPreferences.removeRecentSearch(appCtx, term)
        }
    }

    fun clearRecents() {
        viewModelScope.launch(Dispatchers.IO) {
            SonoraPreferences.clearRecentSearches(appCtx)
        }
    }
}
