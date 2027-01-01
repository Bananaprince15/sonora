package app.sonora.desktop.ui.screens

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.sonora.desktop.data.AlbumDetailResult
import app.sonora.desktop.data.NativeCatalogRepository
import app.sonora.desktop.data.NativeTrackItem
import app.sonora.desktop.ui.components.DETAIL_TOP_CLEARANCE
import app.sonora.desktop.ui.components.FloatingBackButton
import app.sonora.desktop.ui.components.PlaylistCollageArt
import app.sonora.desktop.ui.components.TrackRow
import app.sonora.desktop.ui.icons.PhIcon
import app.sonora.desktop.ui.icons.SonoraIcons
import app.sonora.desktop.ui.theme.GroupedSurface
import app.sonora.desktop.ui.theme.LocalSonoraColors
import app.sonora.desktop.ui.theme.OledBlack
import app.sonora.desktop.ui.theme.SecondarySurface
import app.sonora.desktop.ui.theme.sonoraSharedArtwork
import app.sonora.desktop.ui.theme.tabular
import app.sonora.desktop.viewmodel.LibraryUiState
import app.sonora.desktop.viewmodel.LibraryViewModel
import coil.compose.AsyncImage
import coil.request.ImageRequest

@Composable
fun AlbumDetailScreen(
    collectionId: String,
    activeTrackId: String?,
    onBack: () -> Unit,
    onPlayTracks: (List<NativeTrackItem>, Int) -> Unit,
    onPlayNext: (NativeTrackItem) -> Unit,
    onAddToQueue: (NativeTrackItem) -> Unit,
    onTrackMore: (NativeTrackItem) -> Unit,
    onOpenArtist: ((String) -> Unit)? = null
) {
    val colors = LocalSonoraColors.current
    val context = LocalContext.current
    var loading by remember { mutableStateOf(true) }
    var detail by remember { mutableStateOf<AlbumDetailResult?>(null) }

    LaunchedEffect(collectionId) {
        loading = true
        detail = NativeCatalogRepository.fetchAlbumDetail(context, collectionId)
        loading = false
    }

    Box(modifier = Modifier.fillMaxSize().background(OledBlack)) {
        if (loading) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = colors.accent)
            }
        } else {
            val res = detail
            val album = res?.album
            val tracks = res?.tracks.orEmpty()
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(bottom = 112.dp)
            ) {
                item(key = "alb_hero") {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .statusBarsPadding()
                            .padding(top = DETAIL_TOP_CLEARANCE, start = 20.dp, end = 20.dp, bottom = 18.dp),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        Box(
                            modifier = Modifier
                                .size(224.dp)
                                .sonoraSharedArtwork("art-alb-$collectionId", RoundedCornerShape(14.dp))
                                .clip(RoundedCornerShape(14.dp))
                                .background(GroupedSurface),
                            contentAlignment = Alignment.Center
                        ) {
                            app.sonora.desktop.ui.components.HeroArtworkImage(
                                rawUrl = album?.artworkUrl,
                                contentDescription = album?.title ?: "Album",
                                isArtistPortrait = false,
                                placeholderCacheKey = album?.artworkUrl,
                                emptyIconSize = 40.dp,
                                modifier = Modifier.fillMaxSize()
                            )
                        }
                        Spacer(Modifier.height(18.dp))
                        Text(
                            text = album?.title ?: "Album",
                            style = MaterialTheme.typography.headlineMedium,
                            textAlign = TextAlign.Center,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis
                        )
                        Spacer(Modifier.height(4.dp))
                        Text(
                            text = listOfNotNull(album?.artist, album?.releaseDate?.take(4)?.takeIf { it.isNotBlank() }).joinToString(" · "),
                            style = MaterialTheme.typography.bodyMedium,
                            color = if (onOpenArtist != null && !album?.artist.isNullOrBlank()) colors.accent else colors.textSecondary,
                            modifier = if (onOpenArtist != null && !album?.artist.isNullOrBlank()) {
                                Modifier.clickable { onOpenArtist(album?.artist.orEmpty()) }
                            } else Modifier
                        )
                        Spacer(Modifier.height(18.dp))
                        PlayShuffleRow(
                            enabled = tracks.isNotEmpty(),
                            onPlay = { onPlayTracks(tracks, 0) },
                            onShuffle = { onPlayTracks(tracks.shuffled(), 0) }
                        )
                    }
                }
                if (tracks.isEmpty()) {
                    item(key = "alb_err") {
                        Box(Modifier.fillMaxWidth().padding(32.dp), contentAlignment = Alignment.Center) {
                            Text(res?.error ?: "No tracks found.", style = MaterialTheme.typography.bodyMedium)
                        }
                    }
                } else {
                    itemsIndexed(tracks, key = { i, t -> "${t.canonicalId}_$i" }) { idx, track ->
                        TrackRow(
                            track = track,
                            isActive = track.canonicalId == activeTrackId,
                            leadingIndex = if (track.trackNumber > 0) track.trackNumber else idx + 1,
                            onClick = { onPlayTracks(tracks, idx) },
                            onPlayNext = { onPlayNext(track) },
                            onAddToQueue = { onAddToQueue(track) },
                            onMoreClick = { onTrackMore(track) }
                        )
                    }
                }
            }
        }
        FloatingBackButton(onClick = onBack, modifier = Modifier.align(Alignment.TopStart))
    }
}

@Composable
fun PlaylistDetailScreen(
    routeKey: String, // "smart:liked" | "mix:chill" | Room playlistId
    libraryState: LibraryUiState,
    libraryViewModel: LibraryViewModel,
    activeTrackId: String?,
    onBack: () -> Unit,
    onPlayTracks: (List<NativeTrackItem>, Int) -> Unit,
    onPlayNext: (NativeTrackItem) -> Unit,
    onAddToQueue: (NativeTrackItem) -> Unit,
    onTrackMore: (NativeTrackItem, String?) -> Unit
) {
    val colors = LocalSonoraColors.current
    val context = LocalContext.current

    val isSmart = routeKey.startsWith("smart:")
    val isMix = routeKey.startsWith("mix:")
    val isRoomPlaylist = !isSmart && !isMix

    var mixTracks by remember(routeKey) { mutableStateOf<List<NativeTrackItem>>(emptyList()) }
    var mixLoading by remember(routeKey) { mutableStateOf(isMix) }
    var mixRefreshTick by remember { mutableStateOf(0) }

    val mixCategory = remember(routeKey) {
        if (isMix) NativeCatalogRepository.BROWSE_CATEGORIES.firstOrNull { it.id == routeKey.removePrefix("mix:") } else null
    }

    LaunchedEffect(routeKey, mixRefreshTick) {
        if (!isMix) return@LaunchedEffect
        mixLoading = true
        mixTracks = NativeCatalogRepository.generateMix(
            context = context,
            categoryId = routeKey.removePrefix("mix:"),
            hideDjRemixes = true,
            forceRefresh = mixRefreshTick > 0
        )
        mixLoading = false
    }

    val roomTracksFlow = remember(routeKey) {
        if (isRoomPlaylist) libraryViewModel.observePlaylistTracks(routeKey) else null
    }
    val roomTracks = roomTracksFlow?.collectAsState(initial = emptyList())?.value.orEmpty()
    val playlistSummary = if (isRoomPlaylist) libraryState.playlists.firstOrNull { it.id == routeKey } else null

    val rawTracks = when {
        isMix -> mixTracks
        routeKey == "smart:liked" -> libraryState.likedSongs
        routeKey == "smart:offline" -> libraryState.downloads
        routeKey == "smart:recent" -> libraryState.recentHistory
        routeKey == "smart:most_played" -> libraryState.mostPlayed
        routeKey == "smart:local" -> libraryState.localTracks
        else -> roomTracks
    }

    val title = when {
        isMix -> mixCategory?.title ?: "Mix"
        routeKey == "smart:liked" -> "Liked Songs"
        routeKey == "smart:offline" -> "Offline Ready"
        routeKey == "smart:recent" -> "Recently Added"
        routeKey == "smart:most_played" -> "Most Played"
        routeKey == "smart:local" -> "On This Device"
        else -> playlistSummary?.name ?: "Playlist"
    }

    var filterQuery by remember { mutableStateOf("") }
    var sortMode by remember { mutableStateOf("order") } // "order" | "title" | "artist"
    var sortMenuOpen by remember { mutableStateOf(false) }
    var renameDialogOpen by remember { mutableStateOf(false) }
    var renameInput by remember(playlistSummary?.name) { mutableStateOf(playlistSummary?.name.orEmpty()) }
    var deleteConfirmOpen by remember { mutableStateOf(false) }

    val coverPicker = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenDocument()
    ) { uri ->
        if (uri != null && isRoomPlaylist) {
            libraryViewModel.updatePlaylistCover(routeKey, uri)
        }
    }

    val displayedTracks = remember(rawTracks, filterQuery, sortMode) {
        val filtered = if (filterQuery.isBlank()) rawTracks else {
            val q = filterQuery.trim().lowercase()
            rawTracks.filter { it.title.lowercase().contains(q) || it.artist.lowercase().contains(q) }
        }
        when (sortMode) {
            "title" -> filtered.sortedBy { it.title.lowercase() }
            "artist" -> filtered.sortedBy { it.artist.lowercase() }
            else -> filtered
        }
    }

    Box(modifier = Modifier.fillMaxSize().background(OledBlack)) {
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(bottom = 112.dp)
        ) {
            item(key = "pl_hero") {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .statusBarsPadding()
                        .padding(top = DETAIL_TOP_CLEARANCE, start = 20.dp, end = 20.dp, bottom = 14.dp),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    val collage = remember(rawTracks) { rawTracks.mapNotNull { it.artworkUrl }.distinct().take(4) }
                    PlaylistCollageArt(
                        customArtworkUrl = playlistSummary?.artworkUrl,
                        collageUrls = collage,
                        contentDescription = title,
                        modifier = Modifier
                            .size(196.dp)
                            .sonoraSharedArtwork("art-pl-$routeKey", RoundedCornerShape(16.dp)),
                        shape = RoundedCornerShape(16.dp),
                        iconSize = 44.dp
                    )
                    Spacer(Modifier.height(16.dp))
                    Text(
                        text = title,
                        style = MaterialTheme.typography.headlineMedium,
                        textAlign = TextAlign.Center,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )
                    Spacer(Modifier.height(4.dp))
                    Text(
                        text = "${rawTracks.size} track${if (rawTracks.size == 1) "" else "s"}",
                        style = MaterialTheme.typography.labelMedium.tabular,
                        color = colors.textMuted
                    )
                    Spacer(Modifier.height(16.dp))
                    PlayShuffleRow(
                        enabled = displayedTracks.isNotEmpty(),
                        onPlay = { onPlayTracks(displayedTracks, 0) },
                        onShuffle = { onPlayTracks(displayedTracks.shuffled(), 0) }
                    )

                    // Action row: Mix Shuffle Refresh OR Playlist tools
                    Spacer(Modifier.height(10.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.Center,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        if (isMix) {
                            TextButton(onClick = { mixRefreshTick += 1 }) {
                                PhIcon(SonoraIcons.Refresh, null, tint = colors.accent, size = 16.dp)
                                Spacer(Modifier.width(6.dp))
                                Text("Shuffle Refresh", color = colors.accent)
                            }
                        }
                        if (isRoomPlaylist) {
                            IconButton(onClick = { renameDialogOpen = true }) {
                                PhIcon(SonoraIcons.Edit, "Rename playlist", tint = colors.textSecondary, size = 19.dp)
                            }
                            IconButton(onClick = { coverPicker.launch(arrayOf("image/*")) }) {
                                PhIcon(SonoraIcons.Plus, "Change cover", tint = colors.textSecondary, size = 19.dp)
                            }
                            IconButton(onClick = { libraryViewModel.downloadAllTracks(rawTracks) }) {
                                PhIcon(SonoraIcons.DownloadSimple, "Download all", tint = colors.textSecondary, size = 19.dp)
                            }
                            IconButton(onClick = { deleteConfirmOpen = true }) {
                                PhIcon(SonoraIcons.Trash, "Delete playlist", tint = colors.danger, size = 19.dp)
                            }
                        }
                    }

                    // In-playlist Search + Sort
                    if (rawTracks.size > 3) {
                        Spacer(Modifier.height(6.dp))
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Row(
                                modifier = Modifier
                                    .weight(1f)
                                    .height(40.dp)
                                    .clip(RoundedCornerShape(12.dp))
                                    .background(GroupedSurface)
                                    .padding(horizontal = 12.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                PhIcon(SonoraIcons.Search, null, tint = colors.textMuted, size = 15.dp)
                                Spacer(Modifier.width(8.dp))
                                Box(Modifier.weight(1f), contentAlignment = Alignment.CenterStart) {
                                    if (filterQuery.isEmpty()) {
                                        Text("Find in playlist", style = MaterialTheme.typography.bodySmall)
                                    }
                                    BasicTextField(
                                        value = filterQuery,
                                        onValueChange = { filterQuery = it },
                                        singleLine = true,
                                        textStyle = MaterialTheme.typography.bodyMedium.copy(color = colors.textPrimary),
                                        cursorBrush = SolidColor(colors.accent),
                                        modifier = Modifier.fillMaxWidth()
                                    )
                                }
                            }
                            Box {
                                Box(
                                    modifier = Modifier
                                        .size(40.dp)
                                        .clip(RoundedCornerShape(12.dp))
                                        .background(GroupedSurface)
                                        .clickable { sortMenuOpen = true },
                                    contentAlignment = Alignment.Center
                                ) {
                                    PhIcon(SonoraIcons.Sort, "Sort", tint = colors.textPrimary, size = 18.dp)
                                }
                                DropdownMenu(
                                    expanded = sortMenuOpen,
                                    onDismissRequest = { sortMenuOpen = false },
                                    modifier = Modifier.background(SecondarySurface)
                                ) {
                                    listOf("order" to "Custom Order", "title" to "Title", "artist" to "Artist").forEach { (k, label) ->
                                        DropdownMenuItem(
                                            text = { Text(label, color = if (sortMode == k) colors.accent else colors.textPrimary) },
                                            onClick = {
                                                sortMode = k
                                                sortMenuOpen = false
                                            }
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }

            if (mixLoading) {
                item(key = "mix_loading") {
                    Box(Modifier.fillMaxWidth().padding(36.dp), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator(color = colors.accent)
                    }
                }
            } else if (displayedTracks.isEmpty()) {
                item(key = "pl_empty") {
                    Box(Modifier.fillMaxWidth().padding(36.dp), contentAlignment = Alignment.Center) {
                        Text("No tracks here yet.", style = MaterialTheme.typography.bodyMedium)
                    }
                }
            } else {
                itemsIndexed(displayedTracks, key = { i, t -> "${t.canonicalId}_$i" }) { idx, track ->
                    TrackRow(
                        track = track,
                        isActive = track.canonicalId == activeTrackId,
                        onClick = { onPlayTracks(displayedTracks, idx) },
                        onPlayNext = { onPlayNext(track) },
                        onAddToQueue = { onAddToQueue(track) },
                        onMoreClick = { onTrackMore(track, if (isRoomPlaylist) routeKey else null) }
                    )
                }
            }
        }

        FloatingBackButton(onClick = onBack, modifier = Modifier.align(Alignment.TopStart))
    }

    if (renameDialogOpen) {
        AlertDialog(
            onDismissRequest = { renameDialogOpen = false },
            containerColor = GroupedSurface,
            title = { Text("Rename Playlist") },
            text = {
                OutlinedTextField(
                    value = renameInput,
                    onValueChange = { renameInput = it },
                    singleLine = true,
                    shape = RoundedCornerShape(12.dp)
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    libraryViewModel.renamePlaylist(routeKey, renameInput)
                    renameDialogOpen = false
                }) {
                    Text("Save", color = colors.accent)
                }
            },
            dismissButton = {
                TextButton(onClick = { renameDialogOpen = false }) {
                    Text("Cancel", color = colors.textSecondary)
                }
            }
        )
    }

    if (deleteConfirmOpen) {
        AlertDialog(
            onDismissRequest = { deleteConfirmOpen = false },
            containerColor = GroupedSurface,
            title = { Text("Delete \"$title\"?") },
            text = { Text("This removes the playlist from your library. Offline files stay intact.") },
            confirmButton = {
                TextButton(onClick = {
                    deleteConfirmOpen = false
                    libraryViewModel.deletePlaylist(routeKey)
                    onBack()
                }) {
                    Text("Delete", color = colors.danger)
                }
            },
            dismissButton = {
                TextButton(onClick = { deleteConfirmOpen = false }) {
                    Text("Cancel", color = colors.textSecondary)
                }
            }
        )
    }
}

@Composable
private fun PlayShuffleRow(
    enabled: Boolean,
    onPlay: () -> Unit,
    onShuffle: () -> Unit
) {
    val colors = LocalSonoraColors.current
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Button(
            onClick = onPlay,
            enabled = enabled,
            shape = RoundedCornerShape(12.dp),
            colors = ButtonDefaults.buttonColors(containerColor = colors.accent, contentColor = Color.White),
            modifier = Modifier.weight(1f).height(46.dp)
        ) {
            PhIcon(SonoraIcons.PlayFill, null, tint = Color.White, size = 16.dp)
            Spacer(Modifier.width(6.dp))
            Text("Play", style = MaterialTheme.typography.labelLarge)
        }
        Button(
            onClick = onShuffle,
            enabled = enabled,
            shape = RoundedCornerShape(12.dp),
            colors = ButtonDefaults.buttonColors(containerColor = GroupedSurface, contentColor = colors.accent),
            modifier = Modifier.weight(1f).height(46.dp)
        ) {
            PhIcon(SonoraIcons.Shuffle, null, tint = colors.accent, size = 16.dp)
            Spacer(Modifier.width(6.dp))
            Text("Shuffle", style = MaterialTheme.typography.labelLarge, color = colors.accent)
        }
    }
}
