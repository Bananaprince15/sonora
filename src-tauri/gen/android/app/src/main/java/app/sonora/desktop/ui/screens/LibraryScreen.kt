package app.sonora.desktop.ui.screens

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
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.sonora.desktop.data.NativeTrackItem
import app.sonora.desktop.ui.components.PlaylistCollageArt
import app.sonora.desktop.ui.icons.PhIcon
import app.sonora.desktop.ui.icons.SonoraIcons
import app.sonora.desktop.ui.theme.GroupedSurface
import app.sonora.desktop.ui.theme.LocalSonoraColors
import app.sonora.desktop.ui.theme.OledBlack
import app.sonora.desktop.ui.theme.SecondarySurface
import app.sonora.desktop.ui.theme.sonoraSharedArtwork
import app.sonora.desktop.ui.theme.tabular
import app.sonora.desktop.viewmodel.LibraryUiState
import app.sonora.desktop.viewmodel.PlaylistUiSummary
import coil.compose.AsyncImage
import coil.request.ImageRequest

private fun formatMb(bytes: Long): String {
    if (bytes <= 0L) return "0 MB"
    val mb = bytes / (1024.0 * 1024.0)
    return if (mb < 1.0) "${(bytes / 1024L).coerceAtLeast(1L)} KB" else String.format("%.1f MB", mb)
}

@Composable
fun LibraryScreen(
    state: LibraryUiState,
    onOpenSmartList: (String) -> Unit,
    onOpenPlaylist: (String) -> Unit,
    onOpenSpotifyImport: () -> Unit,
    onCreatePlaylist: (String) -> Unit,
    onPlayTracks: (List<NativeTrackItem>, Int) -> Unit,
    focusMixerActive: Boolean = false,
    onOpenFocusMixer: () -> Unit = {},
    onOpenArtist: (String) -> Unit = {},
    onOpenAlbum: (String) -> Unit = {}
) {
    val colors = LocalSonoraColors.current
    val context = LocalContext.current
    var showCreateDialog by remember { mutableStateOf(false) }
    var newPlName by remember { mutableStateOf("") }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(OledBlack),
        contentPadding = PaddingValues(bottom = 112.dp)
    ) {
        item(key = "lib_header") {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .statusBarsPadding()
                    .padding(start = 16.dp, end = 6.dp, top = 16.dp, bottom = 14.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = "Library",
                    style = MaterialTheme.typography.headlineLarge,
                    modifier = Modifier.weight(1f)
                )
                IconButton(onClick = onOpenFocusMixer) {
                    PhIcon(
                        SonoraIcons.CloudRain,
                        "Ambient Focus Mixer",
                        tint = if (focusMixerActive) colors.accent else colors.textPrimary,
                        size = 21.dp
                    )
                }
                IconButton(onClick = onOpenSpotifyImport) {
                    PhIcon(SonoraIcons.Import, "Import from Spotify", tint = colors.textPrimary, size = 21.dp)
                }
                IconButton(onClick = { showCreateDialog = true }) {
                    PhIcon(SonoraIcons.Plus, "New Playlist", tint = colors.textPrimary, size = 22.dp)
                }
            }
        }

        // Grouped Smart Lists Card (#141416, 22dp radius, whisper-thin 1dp inset dividers)
        item(key = "lib_smart_lists") {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp)
                    .clip(RoundedCornerShape(22.dp))
                    .background(GroupedSurface)
            ) {
                SmartListRow(
                    iconRes = SonoraIcons.HeartFill,
                    title = "Liked Songs",
                    countLabel = "${state.likedSongs.size}",
                    accentTint = true,
                    onClick = { onOpenSmartList("smart:liked") }
                )
                InsetDivider()
                SmartListRow(
                    iconRes = SonoraIcons.DownloadSimple,
                    title = "Offline Ready",
                    countLabel = if (state.activeDownloadCount > 0) {
                        "${state.downloads.size} · ${state.activeDownloadCount} active"
                    } else {
                        "${state.downloads.size} · ${formatMb(state.downloadTotalBytes)}"
                    },
                    onClick = { onOpenSmartList("smart:offline") }
                )
                InsetDivider()
                SmartListRow(
                    iconRes = SonoraIcons.Timer,
                    title = "Recently Added",
                    countLabel = "${state.recentHistory.size}",
                    onClick = { onOpenSmartList("smart:recent") }
                )
                InsetDivider()
                SmartListRow(
                    iconRes = SonoraIcons.Sliders,
                    title = "Most Played",
                    countLabel = "${state.mostPlayed.size}",
                    onClick = { onOpenSmartList("smart:most_played") }
                )
                InsetDivider()
                SmartListRow(
                    iconRes = SonoraIcons.MusicNote,
                    title = "On This Device",
                    countLabel = "${state.localTracks.size}",
                    onClick = { onOpenSmartList("smart:local") }
                )
            }
            Spacer(Modifier.height(22.dp))
        }

        // Pinned Grid
        if (state.pinnedItems.isNotEmpty()) {
            item(key = "lib_pinned_header") {
                Text(
                    text = "Pinned",
                    style = MaterialTheme.typography.titleLarge,
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)
                )
            }
            item(key = "lib_pinned_grid") {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    state.pinnedItems.chunked(2).forEach { pair ->
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            pair.forEach { pin ->
                                Row(
                                    modifier = Modifier
                                        .weight(1f)
                                        .height(58.dp)
                                        .clip(RoundedCornerShape(12.dp))
                                        .background(GroupedSurface)
                                        .clickable {
                                            onPlayTracks(
                                                listOf(
                                                    NativeTrackItem(
                                                        canonicalId = pin.itemId,
                                                        title = pin.title,
                                                        artist = pin.subtitle,
                                                        artworkUrl = pin.artworkUrl,
                                                        collectionId = pin.collectionId
                                                    )
                                                ),
                                                0
                                            )
                                        },
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Box(
                                        modifier = Modifier
                                            .size(58.dp)
                                            .background(SecondarySurface),
                                        contentAlignment = Alignment.Center
                                    ) {
                                        if (!pin.artworkUrl.isNullOrBlank()) {
                                            AsyncImage(
                                                model = ImageRequest.Builder(context).data(pin.artworkUrl).size(160).build(),
                                                contentDescription = pin.title,
                                                contentScale = ContentScale.Crop,
                                                modifier = Modifier.fillMaxSize()
                                            )
                                        } else {
                                            PhIcon(SonoraIcons.PinFill, null, tint = colors.accent, size = 18.dp)
                                        }
                                    }
                                    Column(modifier = Modifier.weight(1f).padding(horizontal = 10.dp)) {
                                        Text(pin.title, style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                        Text(pin.subtitle, style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    }
                                }
                            }
                            if (pair.size == 1) Spacer(Modifier.weight(1f))
                        }
                    }
                }
                Spacer(Modifier.height(22.dp))
            }
        }

        // Quiet New Releases Radar (populated every 48h by NewReleasesWorker)
        if (state.newReleases.isNotEmpty()) {
            item(key = "lib_new_releases") {
                Text(
                    text = "New Releases",
                    style = MaterialTheme.typography.titleLarge,
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)
                )
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 16.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    items(state.newReleases, key = { it.releaseId }) { rel ->
                        Column(
                            modifier = Modifier
                                .width(132.dp)
                                .clickable { onOpenAlbum(rel.collectionId) }
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(132.dp)
                                    .sonoraSharedArtwork("art-alb-${rel.collectionId}", RoundedCornerShape(12.dp))
                                    .clip(RoundedCornerShape(12.dp))
                                    .background(GroupedSurface),
                                contentAlignment = Alignment.Center
                            ) {
                                if (!rel.artworkUrl.isNullOrBlank()) {
                                    val cardUrl = app.sonora.desktop.ArtworkUrlUpgrader.upgrade(
                                        rel.artworkUrl,
                                        app.sonora.desktop.ArtworkTier.CARD
                                    ) ?: rel.artworkUrl
                                    AsyncImage(
                                        model = ImageRequest.Builder(context).data(cardUrl).size(500).crossfade(true).build(),
                                        contentDescription = rel.title,
                                        contentScale = ContentScale.Crop,
                                        modifier = Modifier.fillMaxSize()
                                    )
                                } else {
                                    PhIcon(SonoraIcons.MusicNote, null, tint = colors.textMuted, size = 24.dp)
                                }
                            }
                            Spacer(Modifier.height(6.dp))
                            Text(rel.title, style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(rel.artistName, style = MaterialTheme.typography.bodySmall, color = colors.textMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
                Spacer(Modifier.height(22.dp))
            }
        }

        // Followed Artists row
        if (state.followedArtists.isNotEmpty()) {
            item(key = "lib_followed_artists") {
                Text(
                    text = "Following",
                    style = MaterialTheme.typography.titleLarge,
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)
                )
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 16.dp),
                    horizontalArrangement = Arrangement.spacedBy(14.dp)
                ) {
                    items(state.followedArtists, key = { it.artistId }) { artist ->
                        Column(
                            modifier = Modifier
                                .width(78.dp)
                                .clickable { onOpenArtist(artist.artistId.takeIf { !it.startsWith("name:") } ?: artist.name) },
                            horizontalAlignment = Alignment.CenterHorizontally
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(72.dp)
                                    .clip(CircleShape)
                                    .background(GroupedSurface),
                                contentAlignment = Alignment.Center
                            ) {
                                if (!artist.artworkUrl.isNullOrBlank()) {
                                    val cardUrl = app.sonora.desktop.ArtworkUrlUpgrader.upgrade(
                                        artist.artworkUrl,
                                        app.sonora.desktop.ArtworkTier.CARD,
                                        isArtistPortrait = true
                                    ) ?: artist.artworkUrl
                                    AsyncImage(
                                        model = ImageRequest.Builder(context).data(cardUrl).size(280).crossfade(true).build(),
                                        contentDescription = artist.name,
                                        contentScale = ContentScale.Crop,
                                        alignment = androidx.compose.ui.BiasAlignment(0f, -0.25f),
                                        modifier = Modifier.fillMaxSize()
                                    )
                                } else {
                                    PhIcon(SonoraIcons.User, null, tint = colors.textMuted, size = 24.dp)
                                }
                            }
                            Spacer(Modifier.height(6.dp))
                            Text(
                                text = artist.name,
                                style = MaterialTheme.typography.labelMedium,
                                maxLines = 1,
                                textAlign = TextAlign.Center,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                }
                Spacer(Modifier.height(22.dp))
            }
        }

        // Playlists Section (with 2x2 Artwork Collages)
        item(key = "lib_pl_header") {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text("Playlists", style = MaterialTheme.typography.titleLarge)
                Text(
                    text = "Import from Spotify",
                    style = MaterialTheme.typography.labelLarge,
                    color = colors.accent,
                    modifier = Modifier.clickable(onClick = onOpenSpotifyImport)
                )
            }
        }

        if (state.playlists.isEmpty()) {
            item(key = "lib_pl_empty") {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp, vertical = 6.dp)
                        .clip(RoundedCornerShape(22.dp))
                        .background(GroupedSurface)
                        .padding(22.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    PhIcon(SonoraIcons.Library, null, tint = colors.textMuted, size = 28.dp)
                    Text("No playlists yet", style = MaterialTheme.typography.titleMedium)
                    Text(
                        "Create a playlist or import directly from a Spotify link or CSV file.",
                        style = MaterialTheme.typography.bodySmall
                    )
                    Spacer(Modifier.height(4.dp))
                    Button(
                        onClick = onOpenSpotifyImport,
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = colors.accent)
                    ) {
                        Text("Import from Spotify")
                    }
                }
            }
        } else {
            items(state.playlists, key = { it.id }) { pl ->
                PlaylistSummaryRow(playlist = pl, onClick = { onOpenPlaylist(pl.id) })
            }
        }
    }

    if (showCreateDialog) {
        AlertDialog(
            onDismissRequest = { showCreateDialog = false },
            containerColor = GroupedSurface,
            title = { Text("New Playlist", style = MaterialTheme.typography.titleLarge) },
            text = {
                OutlinedTextField(
                    value = newPlName,
                    onValueChange = { newPlName = it },
                    placeholder = { Text("Playlist name") },
                    singleLine = true,
                    shape = RoundedCornerShape(12.dp)
                )
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        if (newPlName.isNotBlank()) onCreatePlaylist(newPlName)
                        newPlName = ""
                        showCreateDialog = false
                    }
                ) {
                    Text("Create", color = colors.accent)
                }
            },
            dismissButton = {
                TextButton(onClick = { showCreateDialog = false }) {
                    Text("Cancel", color = colors.textSecondary)
                }
            }
        )
    }
}

@Composable
private fun SmartListRow(
    iconRes: Int,
    title: String,
    countLabel: String,
    accentTint: Boolean = false,
    onClick: () -> Unit
) {
    val colors = LocalSonoraColors.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        PhIcon(
            resId = iconRes,
            contentDescription = null,
            tint = if (accentTint) colors.accent else colors.textPrimary,
            size = 20.dp
        )
        Spacer(Modifier.width(14.dp))
        Text(
            text = title,
            style = MaterialTheme.typography.bodyLarge,
            modifier = Modifier.weight(1f)
        )
        Text(
            text = countLabel,
            style = MaterialTheme.typography.labelMedium.tabular,
            color = colors.textMuted
        )
        Spacer(Modifier.width(8.dp))
        PhIcon(SonoraIcons.ChevronRight, null, tint = colors.textMuted, size = 16.dp)
    }
}

@Composable
private fun InsetDivider() {
    HorizontalDivider(
        modifier = Modifier.padding(start = 50.dp, end = 16.dp),
        thickness = 1.dp,
        color = LocalSonoraColors.current.divider
    )
}

@Composable
private fun PlaylistSummaryRow(
    playlist: PlaylistUiSummary,
    onClick: () -> Unit
) {
    val colors = LocalSonoraColors.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        PlaylistCollageArt(
            customArtworkUrl = playlist.artworkUrl,
            collageUrls = playlist.collageUrls,
            contentDescription = playlist.name,
            modifier = Modifier
                .size(58.dp)
                .sonoraSharedArtwork("art-pl-${playlist.id}", RoundedCornerShape(10.dp)),
            shape = RoundedCornerShape(10.dp),
            iconSize = 22.dp
        )
        Spacer(Modifier.width(14.dp))
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = playlist.name,
                style = MaterialTheme.typography.titleMedium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Text(
                text = buildString {
                    append("${playlist.trackCount} track${if (playlist.trackCount == 1) "" else "s"}")
                    if (playlist.source == "spotify") append(" · Spotify")
                },
                style = MaterialTheme.typography.bodySmall.tabular,
                color = colors.textMuted,
                maxLines = 1
            )
        }
        PhIcon(SonoraIcons.ChevronRight, null, tint = colors.textMuted, size = 16.dp)
    }
}
