package app.sonora.desktop.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.pulltorefresh.PullToRefreshDefaults
import androidx.compose.material3.pulltorefresh.rememberPullToRefreshState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.sonora.desktop.data.NativeAlbumItem
import app.sonora.desktop.data.NativeTrackItem
import app.sonora.desktop.ui.icons.PhIcon
import app.sonora.desktop.ui.icons.SonoraIcons
import app.sonora.desktop.ui.theme.GroupedSurface
import app.sonora.desktop.ui.theme.LocalSonoraColors
import app.sonora.desktop.ui.theme.OledBlack
import app.sonora.desktop.ui.theme.SecondarySurface
import app.sonora.desktop.ui.theme.sonoraSharedArtwork
import app.sonora.desktop.ui.theme.tabular
import app.sonora.desktop.viewmodel.HomeUiState
import coil.compose.AsyncImage
import coil.request.ImageRequest
import java.util.Calendar

private val REGION_OPTIONS = listOf(
    "global" to "Global",
    "lk" to "Sri Lanka",
    "in" to "India",
    "gb" to "UK"
)

private fun greetingForHour(): String {
    val hour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY)
    return when {
        hour < 12 -> "Good morning"
        hour < 18 -> "Good afternoon"
        else -> "Good evening"
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HomeScreen(
    state: HomeUiState,
    activeTrackId: String?,
    listState: LazyListState,
    onRefresh: () -> Unit,
    onSelectRegion: (String) -> Unit,
    onOpenLibrary: () -> Unit,
    onOpenFriends: () -> Unit,
    onOpenSettings: () -> Unit,
    onOpenAlbum: (NativeAlbumItem) -> Unit,
    onOpenMix: (String) -> Unit,
    onPlayTracks: (List<NativeTrackItem>, Int) -> Unit,
    onTrackMore: (NativeTrackItem) -> Unit
) {
    val colors = LocalSonoraColors.current
    val context = LocalContext.current
    val pullState = rememberPullToRefreshState()
    var regionMenuOpen by remember { mutableStateOf(false) }
    val greeting = remember { greetingForHour() }
    val currentRegionLabel = REGION_OPTIONS.firstOrNull { it.first == state.chartRegion }?.second ?: "Global"

    PullToRefreshBox(
        isRefreshing = state.isRefreshing,
        onRefresh = onRefresh,
        state = pullState,
        indicator = {
            PullToRefreshDefaults.Indicator(
                state = pullState,
                isRefreshing = state.isRefreshing,
                containerColor = SecondarySurface,
                color = colors.accent,
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .statusBarsPadding()
            )
        },
        modifier = Modifier
            .fillMaxSize()
            .background(OledBlack)
    ) {
        LazyColumn(
            state = listState,
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(bottom = 112.dp)
        ) {
            // 1. Clean Unbounded Greeting + Bare Top-Right Icons (Library, Friends, Settings)
            item(key = "home_header") {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .statusBarsPadding()
                        .padding(start = 16.dp, end = 6.dp, top = 16.dp, bottom = 14.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = greeting,
                        style = MaterialTheme.typography.headlineLarge.copy(fontSize = 26.sp),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f)
                    )
                    IconButton(onClick = onOpenLibrary) {
                        PhIcon(SonoraIcons.Library, "Library", tint = colors.textPrimary, size = 21.dp)
                    }
                    IconButton(onClick = onOpenFriends) {
                        PhIcon(SonoraIcons.Friends, "Friends", tint = colors.textPrimary, size = 21.dp)
                    }
                    IconButton(onClick = onOpenSettings) {
                        PhIcon(SonoraIcons.Settings, "Settings", tint = colors.textPrimary, size = 21.dp)
                    }
                }
            }

            // 2. Borderless 2x2 Jump Back In Grid (#141416, 12dp radius, flush square artwork)
            if (state.jumpBackIn.isNotEmpty()) {
                item(key = "home_jump_back_in") {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 16.dp, vertical = 4.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        val rows = state.jumpBackIn.take(4).chunked(2)
                        rows.forEach { pair ->
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                pair.forEach { track ->
                                    JumpBackInTile(
                                        track = track,
                                        isActive = track.canonicalId == activeTrackId,
                                        onClick = { onPlayTracks(state.jumpBackIn, state.jumpBackIn.indexOf(track).coerceAtLeast(0)) },
                                        modifier = Modifier.weight(1f)
                                    )
                                }
                                if (pair.size == 1) Spacer(Modifier.weight(1f))
                            }
                        }
                    }
                    Spacer(Modifier.height(22.dp))
                }
            }

            // 3. Top Albums Carousel + Inline Region Selector ("Global ▾")
            item(key = "home_albums_header") {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(start = 16.dp, end = 16.dp, bottom = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text("Top Albums", style = MaterialTheme.typography.titleLarge)
                    Box {
                        Row(
                            modifier = Modifier
                                .clip(RoundedCornerShape(10.dp))
                                .background(GroupedSurface)
                                .clickable { regionMenuOpen = true }
                                .padding(horizontal = 11.dp, vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            Text(
                                text = currentRegionLabel,
                                style = MaterialTheme.typography.labelLarge.copy(fontSize = 13.sp),
                                color = colors.textPrimary
                            )
                            PhIcon(SonoraIcons.ChevronDown, "Select region", tint = colors.textSecondary, size = 14.dp)
                        }
                        DropdownMenu(
                            expanded = regionMenuOpen,
                            onDismissRequest = { regionMenuOpen = false },
                            modifier = Modifier.background(SecondarySurface)
                        ) {
                            REGION_OPTIONS.forEach { (code, label) ->
                                DropdownMenuItem(
                                    text = {
                                        Text(
                                            text = label,
                                            color = if (code == state.chartRegion) colors.accent else colors.textPrimary,
                                            fontWeight = if (code == state.chartRegion) FontWeight.Bold else FontWeight.Medium
                                        )
                                    },
                                    onClick = {
                                        regionMenuOpen = false
                                        onSelectRegion(code)
                                    }
                                )
                            }
                        }
                    }
                }
            }

            if (state.isLoading && state.topAlbums.isEmpty()) {
                item(key = "home_albums_skeleton") {
                    LazyRow(
                        contentPadding = PaddingValues(horizontal = 16.dp),
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        items(4, key = { "alb_sk_$it" }) {
                            Column(modifier = Modifier.width(148.dp)) {
                                Box(
                                    modifier = Modifier
                                        .size(148.dp)
                                        .clip(RoundedCornerShape(12.dp))
                                        .background(GroupedSurface)
                                )
                                Spacer(Modifier.height(8.dp))
                                Box(modifier = Modifier.width(110.dp).height(12.dp).clip(RoundedCornerShape(4.dp)).background(GroupedSurface))
                            }
                        }
                    }
                    Spacer(Modifier.height(26.dp))
                }
            } else if (state.topAlbums.isNotEmpty()) {
                item(key = "home_albums_row") {
                    LazyRow(
                        contentPadding = PaddingValues(horizontal = 16.dp),
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        items(state.topAlbums, key = { it.collectionId }) { album ->
                            AlbumCard(album = album, onClick = { onOpenAlbum(album) })
                        }
                    }
                    Spacer(Modifier.height(26.dp))
                }
            }

            // 4. Unified Borderless Top Songs Carousel (3-row vertical columns on #000000)
            if (state.topSongs.isNotEmpty()) {
                item(key = "home_songs_header") {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(start = 16.dp, end = 16.dp, bottom = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text("Top Songs", style = MaterialTheme.typography.titleLarge)
                        Text(
                            text = currentRegionLabel,
                            style = MaterialTheme.typography.labelMedium,
                            color = colors.textMuted
                        )
                    }
                }
                item(key = "home_songs_row") {
                    val columns = remember(state.topSongs) { state.topSongs.take(18).chunked(3) }
                    LazyRow(
                        contentPadding = PaddingValues(horizontal = 16.dp),
                        horizontalArrangement = Arrangement.spacedBy(14.dp)
                    ) {
                        items(columns.indices.toList(), key = { "col_$it" }) { colIdx ->
                            val colTracks = columns[colIdx]
                            Column(
                                modifier = Modifier.width(292.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                colTracks.forEachIndexed { rowIdx, song ->
                                    val globalIdx = colIdx * 3 + rowIdx
                                    CompactChartSongRow(
                                        rank = globalIdx + 1,
                                        track = song,
                                        isActive = song.canonicalId == activeTrackId,
                                        onClick = { onPlayTracks(state.topSongs, globalIdx) },
                                        onMoreClick = { onTrackMore(song) }
                                    )
                                }
                            }
                        }
                    }
                    Spacer(Modifier.height(26.dp))
                }
            }

            // 5. Made From Your Plays (multi-artist related recommendations)
            if (state.madeForYouTracks.isNotEmpty()) {
                item(key = "home_made_header") {
                    Column(modifier = Modifier.padding(horizontal = 16.dp, vertical = 2.dp)) {
                        Text("Made From Your Plays", style = MaterialTheme.typography.titleLarge)
                        Spacer(Modifier.height(2.dp))
                        Text(
                            text = state.madeForYouSubtitle,
                            style = MaterialTheme.typography.bodySmall,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                    Spacer(Modifier.height(12.dp))
                }
                item(key = "home_made_row") {
                    LazyRow(
                        contentPadding = PaddingValues(horizontal = 16.dp),
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        items(state.madeForYouTracks, key = { "mfy_${it.canonicalId}" }) { track ->
                            Column(
                                modifier = Modifier
                                    .width(136.dp)
                                    .clickable {
                                        onPlayTracks(
                                            state.madeForYouTracks,
                                            state.madeForYouTracks.indexOf(track).coerceAtLeast(0)
                                        )
                                    }
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(136.dp)
                                        .clip(RoundedCornerShape(12.dp))
                                        .background(GroupedSurface),
                                    contentAlignment = Alignment.Center
                                ) {
                                    if (track.artworkUrl != null) {
                                        AsyncImage(
                                            model = ImageRequest.Builder(context)
                                                .data(track.artworkUrl)
                                                .size(360)
                                                .crossfade(true)
                                                .build(),
                                            contentDescription = track.title,
                                            contentScale = ContentScale.Crop,
                                            modifier = Modifier.fillMaxSize()
                                        )
                                    } else {
                                        PhIcon(SonoraIcons.MusicNote, null, tint = colors.textMuted, size = 28.dp)
                                    }
                                }
                                Spacer(Modifier.height(7.dp))
                                Text(
                                    text = track.title,
                                    style = MaterialTheme.typography.titleSmall,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                                Text(
                                    text = track.artist,
                                    style = MaterialTheme.typography.bodySmall,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                        }
                    }
                    Spacer(Modifier.height(26.dp))
                }
            }

            // 6. Compact Quick Mixes Strip
            item(key = "home_mixes_header") {
                Text(
                    text = "Quick Mixes",
                    style = MaterialTheme.typography.titleLarge,
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp)
                )
            }
            item(key = "home_mixes_row") {
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 16.dp, vertical = 6.dp),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    items(state.quickMixes, key = { it.id }) { cat ->
                        Box(
                            modifier = Modifier
                                .width(142.dp)
                                .height(68.dp)
                                .clip(RoundedCornerShape(14.dp))
                                .background(Color(cat.tintHex))
                                .clickable { onOpenMix(cat.id) }
                                .padding(14.dp),
                            contentAlignment = Alignment.BottomStart
                        ) {
                            Text(
                                text = cat.title,
                                style = MaterialTheme.typography.titleSmall.copy(fontSize = 15.sp),
                                color = colors.textPrimary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun JumpBackInTile(
    track: NativeTrackItem,
    isActive: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val colors = LocalSonoraColors.current
    val context = LocalContext.current
    Row(
        modifier = modifier
            .height(56.dp)
            .clip(RoundedCornerShape(12.dp))
            .background(GroupedSurface)
            .clickable(onClick = onClick),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Box(
            modifier = Modifier
                .size(56.dp)
                .background(SecondarySurface),
            contentAlignment = Alignment.Center
        ) {
            if (track.artworkUrl != null) {
                val thumbUrl = app.sonora.desktop.ArtworkUrlUpgrader.upgrade(
                    track.artworkUrl,
                    app.sonora.desktop.ArtworkTier.THUMB
                ) ?: track.artworkUrl
                AsyncImage(
                    model = ImageRequest.Builder(context).data(thumbUrl).size(200).crossfade(true).build(),
                    contentDescription = track.title,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize()
                )
            } else {
                PhIcon(SonoraIcons.MusicNote, null, tint = colors.textMuted, size = 18.dp)
            }
        }
        Text(
            text = track.title,
            style = MaterialTheme.typography.titleSmall.copy(
                fontSize = 13.5.sp,
                color = if (isActive) colors.accent else colors.textPrimary
            ),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier
                .weight(1f)
                .padding(horizontal = 10.dp)
        )
    }
}

@Composable
private fun AlbumCard(album: NativeAlbumItem, onClick: () -> Unit) {
    val colors = LocalSonoraColors.current
    val context = LocalContext.current
    Column(
        modifier = Modifier
            .width(148.dp)
            .clickable(onClick = onClick)
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(1f)
                .sonoraSharedArtwork("art-alb-${album.collectionId}", RoundedCornerShape(12.dp))
                .clip(RoundedCornerShape(12.dp))
                .background(GroupedSurface),
            contentAlignment = Alignment.Center
        ) {
            if (album.artworkUrl != null) {
                val cardUrl = app.sonora.desktop.ArtworkUrlUpgrader.upgrade(
                    album.artworkUrl,
                    app.sonora.desktop.ArtworkTier.CARD
                ) ?: album.artworkUrl
                AsyncImage(
                    model = ImageRequest.Builder(context).data(cardUrl).size(500).crossfade(true).build(),
                    contentDescription = album.title,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize()
                )
            } else {
                PhIcon(SonoraIcons.MusicNote, null, tint = colors.textMuted, size = 28.dp)
            }
        }
        Spacer(Modifier.height(7.dp))
        Text(
            text = album.title,
            style = MaterialTheme.typography.titleSmall,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
        Text(
            text = album.artist,
            style = MaterialTheme.typography.bodySmall,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
    }
}

@Composable
private fun CompactChartSongRow(
    rank: Int,
    track: NativeTrackItem,
    isActive: Boolean,
    onClick: () -> Unit,
    onMoreClick: () -> Unit
) {
    val colors = LocalSonoraColors.current
    val context = LocalContext.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .height(54.dp)
            .clickable(onClick = onClick),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Box(
            modifier = Modifier
                .size(48.dp)
                .clip(RoundedCornerShape(8.dp))
                .background(GroupedSurface),
            contentAlignment = Alignment.Center
        ) {
            if (track.artworkUrl != null) {
                val thumbUrl = app.sonora.desktop.ArtworkUrlUpgrader.upgrade(
                    track.artworkUrl,
                    app.sonora.desktop.ArtworkTier.THUMB
                ) ?: track.artworkUrl
                AsyncImage(
                    model = ImageRequest.Builder(context).data(thumbUrl).size(200).crossfade(true).build(),
                    contentDescription = track.title,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize()
                )
            } else {
                PhIcon(SonoraIcons.MusicNote, null, tint = colors.textMuted, size = 16.dp)
            }
        }
        Spacer(Modifier.width(10.dp))
        Text(
            text = rank.toString(),
            style = MaterialTheme.typography.labelMedium.tabular,
            color = if (isActive) colors.accent else colors.textMuted,
            modifier = Modifier.width(20.dp)
        )
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = track.title,
                style = MaterialTheme.typography.titleSmall.copy(
                    color = if (isActive) colors.accent else colors.textPrimary
                ),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Text(
                text = track.artist,
                style = MaterialTheme.typography.bodySmall,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
        IconButton(onClick = onMoreClick, modifier = Modifier.size(34.dp)) {
            PhIcon(SonoraIcons.DotsThree, "Options", tint = colors.textMuted, size = 18.dp)
        }
    }
}
