package app.sonora.desktop.viewmodel

import android.app.Application
import android.net.Uri
import android.provider.OpenableColumns
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import androidx.work.WorkInfo
import androidx.work.WorkManager
import app.sonora.desktop.LocalAudioRepository
import app.sonora.desktop.OfflineDownloadManager
import app.sonora.desktop.SpotifyImportPreview
import app.sonora.desktop.SpotifyImporter
import app.sonora.desktop.data.NativeTrackItem
import app.sonora.desktop.data.TrackDownloadWorker
import app.sonora.desktop.db.ArtistNewReleaseEntity
import app.sonora.desktop.db.FollowedArtistEntity
import app.sonora.desktop.db.PinnedItemEntity
import app.sonora.desktop.db.PlaylistEntity
import app.sonora.desktop.db.PlaylistTrackEntity
import app.sonora.desktop.db.SonoraDatabase
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.io.File
import java.io.FileOutputStream

data class PlaylistUiSummary(
    val id: String,
    val name: String,
    val description: String,
    val artworkUrl: String?,
    val collageUrls: List<String>,
    val trackCount: Int,
    val totalDurationMs: Long,
    val source: String,
    val updatedAt: Long
)

data class SpotifyImportUiState(
    val loading: Boolean = false,
    val saving: Boolean = false,
    val savedProgress: Int = 0,
    val savedTotal: Int = 0,
    val preview: SpotifyImportPreview? = null,
    val error: String? = null,
    val completedMessage: String? = null
)

data class LibraryUiState(
    val likedSongs: List<NativeTrackItem> = emptyList(),
    val pinnedItems: List<PinnedItemEntity> = emptyList(),
    val downloads: List<NativeTrackItem> = emptyList(),
    val downloadTotalBytes: Long = 0L,
    val activeDownloadCount: Int = 0,
    val localTracks: List<NativeTrackItem> = emptyList(),
    val recentHistory: List<NativeTrackItem> = emptyList(),
    val mostPlayed: List<NativeTrackItem> = emptyList(),
    val playlists: List<PlaylistUiSummary> = emptyList(),
    val followedArtists: List<FollowedArtistEntity> = emptyList(),
    val newReleases: List<ArtistNewReleaseEntity> = emptyList()
)

class LibraryViewModel(application: Application) : AndroidViewModel(application) {
    private val appCtx = application.applicationContext
    private val db = SonoraDatabase.getInstance(appCtx)

    private val _uiState = MutableStateFlow(LibraryUiState())
    val uiState: StateFlow<LibraryUiState> = _uiState.asStateFlow()

    private val _importState = MutableStateFlow(SpotifyImportUiState())
    val importState: StateFlow<SpotifyImportUiState> = _importState.asStateFlow()

    init {
        observeLibraryData()
        observeActiveDownloads()
        scanLocalAudio()
    }

    private fun observeLibraryData() {
        viewModelScope.launch(Dispatchers.IO) {
            combine(
                db.likedSongDao().observeAll(),
                db.pinnedItemDao().observeAll(),
                db.downloadedTrackDao().observeAll(),
                db.playlistDao().observeAllPlaylists(),
                db.playlistDao().observeTrackCounts()
            ) { liked, pins, dls, playlists, counts ->
                val countMap = counts.associateBy { it.playlistId }
                val summaries = playlists.map { pl ->
                    val plTracks = runCatching { db.playlistDao().getTracksForPlaylist(pl.id) }.getOrDefault(emptyList())
                    val collage = plTracks.mapNotNull { it.artworkUrl?.takeIf { u -> u.isNotBlank() } }
                        .distinct()
                        .take(4)
                    val c = countMap[pl.id]
                    PlaylistUiSummary(
                        id = pl.id,
                        name = pl.name,
                        description = pl.description,
                        artworkUrl = pl.artworkUrl,
                        collageUrls = collage,
                        trackCount = c?.trackCount ?: plTracks.size,
                        totalDurationMs = c?.totalDurationMs ?: plTracks.sumOf { it.durationMs },
                        source = pl.source,
                        updatedAt = pl.updatedAt
                    )
                }
                LibraryUiState(
                    likedSongs = liked.map {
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
                    },
                    pinnedItems = pins,
                    downloads = dls.map {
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
                    },
                    downloadTotalBytes = dls.sumOf { it.fileSizeBytes },
                    activeDownloadCount = _uiState.value.activeDownloadCount,
                    localTracks = _uiState.value.localTracks,
                    recentHistory = _uiState.value.recentHistory,
                    mostPlayed = _uiState.value.mostPlayed,
                    playlists = summaries,
                    followedArtists = _uiState.value.followedArtists,
                    newReleases = _uiState.value.newReleases
                )
            }.collect { next ->
                _uiState.value = next
            }
        }

        viewModelScope.launch(Dispatchers.IO) {
            db.followedArtistDao().observeAll().collect { artists ->
                _uiState.update { it.copy(followedArtists = artists) }
            }
        }

        viewModelScope.launch(Dispatchers.IO) {
            db.artistNewReleaseDao().observeRecent(20).collect { releases ->
                _uiState.update { it.copy(newReleases = releases) }
            }
        }

        viewModelScope.launch(Dispatchers.IO) {
            db.playHistoryDao().observeRecent(100).collect { history ->
                val recentDistinct = LinkedHashMap<String, NativeTrackItem>()
                val counts = mutableMapOf<String, Pair<NativeTrackItem, Int>>()
                for (h in history) {
                    val item = NativeTrackItem(
                        canonicalId = h.canonicalId,
                        title = h.title,
                        artist = h.artist,
                        album = h.album,
                        artworkUrl = h.artworkUrl,
                        sourceType = "history"
                    )
                    recentDistinct.putIfAbsent(h.canonicalId, item)
                    val prev = counts[h.canonicalId]
                    counts[h.canonicalId] = if (prev == null) item to 1 else prev.first to (prev.second + 1)
                }
                val topPlayed = counts.values.sortedByDescending { it.second }.map { it.first }.take(30)
                _uiState.update {
                    it.copy(
                        recentHistory = recentDistinct.values.take(30),
                        mostPlayed = topPlayed
                    )
                }
            }
        }
    }

    private fun observeActiveDownloads() {
        viewModelScope.launch(Dispatchers.IO) {
            WorkManager.getInstance(appCtx)
                .getWorkInfosByTagFlow(TrackDownloadWorker.TAG)
                .collect { infos ->
                    val active = infos.count {
                        it.state == WorkInfo.State.RUNNING || it.state == WorkInfo.State.ENQUEUED
                    }
                    _uiState.update { it.copy(activeDownloadCount = active) }
                }
        }
    }

    fun scanLocalAudio() {
        viewModelScope.launch(Dispatchers.IO) {
            if (!LocalAudioRepository.hasAudioPermission(appCtx)) return@launch
            val arr = runCatching { LocalAudioRepository.scanAll(appCtx) }.getOrNull() ?: return@launch
            val items = buildList {
                for (i in 0 until arr.length()) {
                    val o = arr.optJSONObject(i) ?: continue
                    val id = o.optString("id").trim()
                    if (id.isEmpty()) continue
                    add(
                        NativeTrackItem(
                            canonicalId = id,
                            title = o.optString("title", "Untitled"),
                            artist = o.optString("artistName").ifBlank { o.optString("artist", "Local Audio") },
                            album = o.optString("albumTitle").ifBlank { o.optString("album", "Local") },
                            artworkUrl = o.optString("artworkPath").takeIf { it.isNotBlank() && it != "null" },
                            durationMs = o.optLong("durationMs", 0L),
                            sourceType = "local",
                            streamRef = o.optString("sourceUri").takeIf { it.isNotBlank() }
                        )
                    )
                }
            }
            _uiState.update { it.copy(localTracks = items) }
        }
    }

    fun observePlaylistTracks(playlistId: String): Flow<List<NativeTrackItem>> =
        db.playlistDao().observeTracksForPlaylist(playlistId).map { rows ->
            rows.map {
                NativeTrackItem(
                    canonicalId = it.canonicalId,
                    title = it.title,
                    artist = it.artist,
                    album = it.album,
                    artworkUrl = it.artworkUrl,
                    durationMs = it.durationMs,
                    sourceType = "playlist",
                    streamRef = "sonora://pending/${it.canonicalId}",
                    trackNumber = it.position + 1
                )
            }
        }

    fun createPlaylist(name: String, description: String = "") {
        val clean = name.trim()
        if (clean.isEmpty()) return
        viewModelScope.launch(Dispatchers.IO) {
            val now = System.currentTimeMillis()
            db.playlistDao().upsertPlaylist(
                PlaylistEntity(
                    id = "pl-$now",
                    name = clean,
                    description = description.trim(),
                    artworkUrl = null,
                    source = "local",
                    sourceUrl = null,
                    createdAt = now,
                    updatedAt = now
                )
            )
        }
    }

    fun saveTracksAsPlaylist(name: String, tracks: List<NativeTrackItem>, onSaved: ((String) -> Unit)? = null) {
        val clean = name.trim()
        if (clean.isEmpty() || tracks.isEmpty()) return
        viewModelScope.launch(Dispatchers.IO) {
            val now = System.currentTimeMillis()
            val plId = "pl-$now"
            db.playlistDao().upsertPlaylist(
                PlaylistEntity(
                    id = plId,
                    name = clean,
                    description = "Saved from Queue",
                    artworkUrl = tracks.firstOrNull()?.artworkUrl,
                    source = "local",
                    sourceUrl = null,
                    createdAt = now,
                    updatedAt = now
                )
            )
            db.playlistDao().upsertTracks(
                tracks.mapIndexed { idx, t ->
                    PlaylistTrackEntity(
                        playlistId = plId,
                        canonicalId = t.canonicalId,
                        title = t.title,
                        artist = t.artist,
                        album = t.album,
                        artworkUrl = t.artworkUrl,
                        durationMs = t.durationMs,
                        position = idx,
                        addedAt = now + idx
                    )
                }
            )
            onSaved?.invoke(plId)
        }
    }

    fun renamePlaylist(playlistId: String, newName: String, newDescription: String = "") {
        val clean = newName.trim()
        if (clean.isEmpty()) return
        viewModelScope.launch(Dispatchers.IO) {
            val existing = db.playlistDao().getPlaylistById(playlistId) ?: return@launch
            db.playlistDao().updatePlaylistMeta(
                id = playlistId,
                name = clean,
                description = newDescription.ifBlank { existing.description },
                updatedAt = System.currentTimeMillis()
            )
        }
    }

    fun updatePlaylistCover(playlistId: String, sourceUri: Uri) {
        viewModelScope.launch(Dispatchers.IO) {
            runCatching {
                val dir = File(appCtx.filesDir, "playlist_covers").apply { mkdirs() }
                val dest = File(dir, "$playlistId-${System.currentTimeMillis()}.jpg")
                appCtx.contentResolver.openInputStream(sourceUri)?.use { input ->
                    FileOutputStream(dest).use { out -> input.copyTo(out) }
                } ?: return@runCatching
                db.playlistDao().updatePlaylistArtwork(
                    id = playlistId,
                    artworkUrl = Uri.fromFile(dest).toString(),
                    updatedAt = System.currentTimeMillis()
                )
            }
        }
    }

    fun deletePlaylist(playlistId: String) {
        viewModelScope.launch(Dispatchers.IO) {
            db.playlistDao().deleteTracksForPlaylist(playlistId)
            db.playlistDao().deletePlaylistById(playlistId)
        }
    }

    fun addTrackToPlaylist(playlistId: String, track: NativeTrackItem) {
        viewModelScope.launch(Dispatchers.IO) {
            val current = db.playlistDao().getTracksForPlaylist(playlistId)
            val now = System.currentTimeMillis()
            db.playlistDao().upsertTracks(
                listOf(
                    PlaylistTrackEntity(
                        playlistId = playlistId,
                        canonicalId = track.canonicalId,
                        title = track.title,
                        artist = track.artist,
                        album = track.album,
                        artworkUrl = track.artworkUrl,
                        durationMs = track.durationMs,
                        position = current.size,
                        addedAt = now
                    )
                )
            )
            val pl = db.playlistDao().getPlaylistById(playlistId)
            if (pl != null) {
                db.playlistDao().updatePlaylistMeta(pl.id, pl.name, pl.description, now)
            }
        }
    }

    fun removeTrackFromPlaylist(
        playlistId: String,
        canonicalId: String,
        onRemoved: ((PlaylistTrackEntity) -> Unit)? = null
    ) {
        viewModelScope.launch(Dispatchers.IO) {
            val existing = db.playlistDao().getTracksForPlaylist(playlistId)
                .firstOrNull { it.canonicalId == canonicalId }
            db.playlistDao().deleteTrackFromPlaylist(playlistId, canonicalId)
            if (existing != null) {
                onRemoved?.invoke(existing)
            }
        }
    }

    fun restorePlaylistTrack(entity: PlaylistTrackEntity) {
        viewModelScope.launch(Dispatchers.IO) {
            db.playlistDao().upsertTracks(listOf(entity))
            val pl = db.playlistDao().getPlaylistById(entity.playlistId)
            if (pl != null) {
                db.playlistDao().updatePlaylistMeta(pl.id, pl.name, pl.description, System.currentTimeMillis())
            }
        }
    }

    fun removeDownload(canonicalId: String) {
        viewModelScope.launch(Dispatchers.IO) {
            OfflineDownloadManager.removeDownload(appCtx, canonicalId)
        }
    }

    fun downloadAllTracks(tracks: List<NativeTrackItem>) {
        tracks.forEach { TrackDownloadWorker.enqueue(appCtx, it) }
    }

    // ---- Native Spotify Import (delegates directly to SpotifyImporter.kt) ----

    fun importSpotifyLink(url: String) {
        val clean = url.trim()
        if (clean.isEmpty()) {
            _importState.update { it.copy(error = "Paste a Spotify link first.") }
            return
        }
        viewModelScope.launch(Dispatchers.IO) {
            _importState.update { it.copy(loading = true, error = null, completedMessage = null) }
            val preview = SpotifyImporter.importFromLink(clean)
            if (!preview.ok || preview.tracks.isEmpty()) {
                _importState.update {
                    it.copy(
                        loading = false,
                        error = preview.error ?: "Could not load tracks. Make sure the playlist is public."
                    )
                }
            } else {
                _importState.update { it.copy(loading = false, preview = preview, error = null) }
            }
        }
    }

    fun parseSpotifyCsvUri(uri: Uri) {
        viewModelScope.launch(Dispatchers.IO) {
            _importState.update { it.copy(loading = true, error = null, completedMessage = null) }
            val fileName = runCatching {
                appCtx.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                    if (c.moveToFirst()) c.getString(0) else null
                }
            }.getOrNull() ?: "Imported Playlist"
            val rawText = runCatching {
                appCtx.contentResolver.openInputStream(uri)?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
            }.getOrDefault("")
            val preview = SpotifyImporter.parseCsvOrText(rawText, fileName)
            if (!preview.ok || preview.tracks.isEmpty()) {
                _importState.update {
                    it.copy(loading = false, error = preview.error ?: "No tracks found in that file.")
                }
            } else {
                _importState.update { it.copy(loading = false, preview = preview, error = null) }
            }
        }
    }

    fun parseSpotifyCsvText(rawText: String, suggestedName: String = "Imported Playlist") {
        viewModelScope.launch(Dispatchers.IO) {
            _importState.update { it.copy(loading = true, error = null, completedMessage = null) }
            val preview = SpotifyImporter.parseCsvOrText(rawText, suggestedName)
            if (!preview.ok || preview.tracks.isEmpty()) {
                _importState.update {
                    it.copy(loading = false, error = preview.error ?: "No tracks parsed.")
                }
            } else {
                _importState.update { it.copy(loading = false, preview = preview, error = null) }
            }
        }
    }

    fun saveSpotifyImport(playlistName: String, destination: String) {
        val preview = _importState.value.preview ?: return
        viewModelScope.launch(Dispatchers.IO) {
            _importState.update {
                it.copy(saving = true, savedProgress = 0, savedTotal = preview.tracks.size, error = null)
            }
            val (playlistId, savedCount) = SpotifyImporter.saveImportedToLibrary(
                context = appCtx,
                destination = destination,
                playlistName = playlistName.ifBlank { preview.name },
                playlistArtworkUrl = preview.artworkUrl,
                sourceUrl = preview.sourceUrl,
                tracks = preview.tracks
            ) { saved, total ->
                _importState.update { it.copy(savedProgress = saved, savedTotal = total) }
            }

            _importState.update {
                it.copy(
                    saving = false,
                    preview = null,
                    completedMessage = if (destination == "liked") {
                        "Added $savedCount tracks to Liked Songs"
                    } else {
                        "Saved $savedCount tracks to \"$playlistName\""
                    }
                )
            }

            // Background artwork enrichment capped at 3 concurrent iTunes requests
            launch(Dispatchers.IO) {
                runCatching {
                    SpotifyImporter.enrichImportedArtwork(
                        context = appCtx,
                        playlistId = playlistId,
                        destination = destination,
                        tracks = preview.tracks
                    ) {}
                }
            }
        }
    }

    fun clearImportPreview() {
        _importState.update { it.copy(preview = null, error = null) }
    }

    fun resetImportState() {
        _importState.value = SpotifyImportUiState()
    }
}
