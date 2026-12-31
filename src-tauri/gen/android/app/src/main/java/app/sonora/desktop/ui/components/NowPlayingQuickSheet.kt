package app.sonora.desktop.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.sonora.desktop.data.NativeTrackItem
import app.sonora.desktop.ui.icons.PhIcon
import app.sonora.desktop.ui.icons.SonoraIcons
import app.sonora.desktop.ui.theme.GroupedSurface
import app.sonora.desktop.ui.theme.LocalSonoraColors
import app.sonora.desktop.ui.theme.SecondarySurface
import app.sonora.desktop.ui.theme.tabular
import app.sonora.desktop.viewmodel.PlaybackUiState
import app.sonora.desktop.viewmodel.SonoraRepeatMode
import coil.compose.AsyncImage
import coil.request.ImageRequest
import kotlinx.coroutines.flow.StateFlow

/**
 * Phase 1 native Now Playing quick sheet (full fluid-mesh Now Playing & Synced Lyrics arrive in Phase 2).
 * Collects high-frequency `positionMsFlow` strictly inside the leaf scrubber composable.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NowPlayingQuickSheet(
    state: PlaybackUiState,
    positionMsFlow: StateFlow<Long>,
    onDismiss: () -> Unit,
    onPlayPause: () -> Unit,
    onSkipNext: () -> Unit,
    onSkipPrevious: () -> Unit,
    onSeek: (Long) -> Unit,
    onToggleShuffle: () -> Unit,
    onCycleRepeat: () -> Unit,
    onToggleLike: (NativeTrackItem) -> Unit,
    onPlayQueueIndex: (Int) -> Unit,
    onRemoveQueueIndex: (Int) -> Unit
) {
    val colors = LocalSonoraColors.current
    val context = LocalContext.current
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val track = state.currentTrack ?: state.lastPlayedTrack

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = GroupedSurface,
        contentColor = colors.textPrimary,
        dragHandle = {
            Box(
                modifier = Modifier
                    .padding(top = 10.dp, bottom = 6.dp)
                    .size(width = 36.dp, height = 4.dp)
                    .clip(RoundedCornerShape(2.dp))
                    .background(colors.textMuted.copy(alpha = 0.4f))
            )
        }
    ) {
        if (track == null) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(32.dp)
                    .navigationBarsPadding(),
                contentAlignment = Alignment.Center
            ) {
                Text("Nothing playing yet", style = MaterialTheme.typography.bodyMedium)
            }
            return@ModalBottomSheet
        }

        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(horizontal = 24.dp, vertical = 10.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            // Artwork
            Box(
                modifier = Modifier
                    .fillMaxWidth(0.76f)
                    .aspectRatio(1f)
                    .clip(RoundedCornerShape(16.dp))
                    .background(SecondarySurface),
                contentAlignment = Alignment.Center
            ) {
                if (track.artworkUrl != null) {
                    AsyncImage(
                        model = ImageRequest.Builder(context)
                            .data(track.artworkUrl)
                            .size(720)
                            .crossfade(true)
                            .build(),
                        contentDescription = track.title,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize()
                    )
                } else {
                    PhIcon(SonoraIcons.MusicNote, null, tint = colors.textMuted, size = 48.dp)
                }
            }

            Spacer(Modifier.height(20.dp))

            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = track.title,
                        style = MaterialTheme.typography.titleLarge.copy(fontSize = 21.sp),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Spacer(Modifier.height(2.dp))
                    Text(
                        text = track.artist,
                        style = MaterialTheme.typography.bodyLarge,
                        color = colors.textSecondary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
                IconButton(onClick = { onToggleLike(track) }) {
                    PhIcon(
                        resId = if (state.isLiked) SonoraIcons.HeartFill else SonoraIcons.Heart,
                        contentDescription = "Like",
                        tint = if (state.isLiked) colors.accent else colors.textSecondary,
                        size = 24.dp
                    )
                }
            }

            Spacer(Modifier.height(14.dp))

            // Leaf scrubber composable (only this subtree recomposes on position ticks)
            LeafScrubberRow(
                positionMsFlow = positionMsFlow,
                durationMs = state.durationMs.coerceAtLeast(track.durationMs),
                audioFormatSpec = state.audioFormatSpec,
                onSeek = onSeek
            )

            Spacer(Modifier.height(12.dp))

            // Transport controls
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                IconButton(onClick = onToggleShuffle) {
                    PhIcon(
                        SonoraIcons.Shuffle,
                        contentDescription = "Shuffle",
                        tint = if (state.shuffleEnabled) colors.accent else colors.textMuted,
                        size = 20.dp
                    )
                }
                IconButton(onClick = onSkipPrevious, modifier = Modifier.size(48.dp)) {
                    PhIcon(SonoraIcons.SkipBackFill, "Previous", tint = colors.textPrimary, size = 30.dp)
                }
                IconButton(onClick = onPlayPause, modifier = Modifier.size(56.dp)) {
                    PhIcon(
                        resId = if (state.isPlaying) SonoraIcons.PauseFill else SonoraIcons.PlayFill,
                        contentDescription = if (state.isPlaying) "Pause" else "Play",
                        tint = colors.textPrimary,
                        size = 42.dp
                    )
                }
                IconButton(onClick = onSkipNext, modifier = Modifier.size(48.dp)) {
                    PhIcon(SonoraIcons.SkipForwardFill, "Next", tint = colors.textPrimary, size = 30.dp)
                }
                IconButton(onClick = onCycleRepeat) {
                    PhIcon(
                        resId = if (state.repeatMode == SonoraRepeatMode.ONE) SonoraIcons.RepeatOnce else SonoraIcons.Repeat,
                        contentDescription = "Repeat",
                        tint = if (state.repeatMode != SonoraRepeatMode.OFF) colors.accent else colors.textMuted,
                        size = 20.dp
                    )
                }
            }

            if (state.queue.isNotEmpty()) {
                Spacer(Modifier.height(16.dp))
                HorizontalDivider(color = colors.divider)
                Spacer(Modifier.height(10.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text("Up Next", style = MaterialTheme.typography.titleSmall)
                    Text("${state.queue.size} tracks", style = MaterialTheme.typography.labelMedium.tabular, color = colors.textMuted)
                }
                Spacer(Modifier.height(6.dp))
                LazyColumn(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(168.dp)
                ) {
                    itemsIndexed(state.queue, key = { i, t -> "${t.canonicalId}_$i" }) { idx, qTrack ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable { onPlayQueueIndex(idx) }
                                .padding(vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = qTrack.title,
                                    style = MaterialTheme.typography.bodyMedium.copy(
                                        fontWeight = if (idx == state.currentIndex) FontWeight.Bold else FontWeight.Medium,
                                        color = if (idx == state.currentIndex) colors.accent else colors.textPrimary
                                    ),
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                                Text(
                                    text = qTrack.artist,
                                    style = MaterialTheme.typography.bodySmall,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                            if (idx != state.currentIndex) {
                                IconButton(
                                    onClick = { onRemoveQueueIndex(idx) },
                                    modifier = Modifier.size(32.dp)
                                ) {
                                    PhIcon(SonoraIcons.Close, "Remove", tint = colors.textMuted, size = 16.dp)
                                }
                            }
                        }
                    }
                }
            }
            Spacer(Modifier.height(8.dp))
        }
    }
}

@Composable
private fun LeafScrubberRow(
    positionMsFlow: StateFlow<Long>,
    durationMs: Long,
    audioFormatSpec: String?,
    onSeek: (Long) -> Unit
) {
    val colors = LocalSonoraColors.current
    val posMs by positionMsFlow.collectAsState()
    var dragging by remember { mutableStateOf(false) }
    var dragFraction by remember { mutableFloatStateOf(0f) }

    val safeDur = durationMs.coerceAtLeast(1L)
    val fraction = if (dragging) dragFraction else (posMs.toFloat() / safeDur.toFloat()).coerceIn(0f, 1f)
    val shownPos = if (dragging) (dragFraction * safeDur).toLong() else posMs
    val remaining = (durationMs - shownPos).coerceAtLeast(0L)

    Column(modifier = Modifier.fillMaxWidth()) {
        Slider(
            value = fraction,
            onValueChange = {
                dragging = true
                dragFraction = it
            },
            onValueChangeFinished = {
                dragging = false
                onSeek((dragFraction * safeDur).toLong())
            },
            colors = SliderDefaults.colors(
                thumbColor = colors.textPrimary,
                activeTrackColor = colors.textPrimary,
                inactiveTrackColor = colors.textPrimary.copy(alpha = 0.22f)
            ),
            modifier = Modifier
                .fillMaxWidth()
                .height(28.dp)
        )
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Text(
                text = formatDurationMs(shownPos).ifEmpty { "0:00" },
                style = MaterialTheme.typography.labelMedium.tabular,
                color = colors.textMuted
            )
            if (!audioFormatSpec.isNullOrBlank()) {
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(6.dp))
                        .background(colors.textPrimary.copy(alpha = 0.08f))
                        .padding(horizontal = 8.dp, vertical = 2.dp)
                ) {
                    Text(
                        text = audioFormatSpec.uppercase(),
                        style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp),
                        color = colors.textSecondary,
                        maxLines = 1
                    )
                }
            }
            Text(
                text = if (durationMs > 0L) "-${formatDurationMs(remaining)}" else "0:00",
                style = MaterialTheme.typography.labelMedium.tabular,
                color = colors.textMuted
            )
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TrackActionSheet(
    track: NativeTrackItem,
    isLiked: Boolean,
    isPinned: Boolean,
    playlists: List<app.sonora.desktop.viewmodel.PlaylistUiSummary>,
    onDismiss: () -> Unit,
    onPlayNext: () -> Unit,
    onAddToQueue: () -> Unit,
    onToggleLike: () -> Unit,
    onTogglePin: () -> Unit,
    onDownload: () -> Unit,
    onAddToPlaylist: (String) -> Unit,
    onRemoveFromCurrentPlaylist: (() -> Unit)? = null
) {
    val colors = LocalSonoraColors.current
    var pickingPlaylist by remember { mutableStateOf(false) }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = GroupedSurface,
        contentColor = colors.textPrimary
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(horizontal = 20.dp, vertical = 8.dp)
        ) {
            Text(track.title, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(track.artist, style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Spacer(Modifier.height(14.dp))
            HorizontalDivider(color = colors.divider)

            if (pickingPlaylist) {
                Text(
                    text = "Choose a playlist",
                    style = MaterialTheme.typography.labelLarge,
                    modifier = Modifier.padding(vertical = 10.dp)
                )
                if (playlists.isEmpty()) {
                    Text(
                        "Create a playlist in Library first.",
                        style = MaterialTheme.typography.bodyMedium,
                        modifier = Modifier.padding(vertical = 12.dp)
                    )
                } else {
                    playlists.forEach { pl ->
                        ActionRow(
                            label = pl.name,
                            iconRes = SonoraIcons.Library,
                            onClick = {
                                onAddToPlaylist(pl.id)
                                onDismiss()
                            }
                        )
                    }
                }
            } else {
                ActionRow("Play Next", SonoraIcons.PlayNext) { onPlayNext(); onDismiss() }
                ActionRow("Add to Queue", SonoraIcons.Queue) { onAddToQueue(); onDismiss() }
                ActionRow(if (isLiked) "Remove Like" else "Like Song", if (isLiked) SonoraIcons.HeartFill else SonoraIcons.Heart) { onToggleLike(); onDismiss() }
                ActionRow(if (isPinned) "Unpin" else "Pin to Library", if (isPinned) SonoraIcons.PinFill else SonoraIcons.Pin) { onTogglePin(); onDismiss() }
                ActionRow("Add to Playlist", SonoraIcons.Plus) { pickingPlaylist = true }
                ActionRow("Download Offline", SonoraIcons.DownloadSimple) { onDownload(); onDismiss() }
                if (onRemoveFromCurrentPlaylist != null) {
                    ActionRow("Remove from Playlist", SonoraIcons.Trash, tint = colors.danger) {
                        onRemoveFromCurrentPlaylist()
                        onDismiss()
                    }
                }
            }
            Spacer(Modifier.height(10.dp))
        }
    }
}

@Composable
private fun ActionRow(
    label: String,
    iconRes: Int,
    tint: androidx.compose.ui.graphics.Color? = null,
    onClick: () -> Unit
) {
    val colors = LocalSonoraColors.current
    val fg = tint ?: colors.textPrimary
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(vertical = 13.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.bodyLarge,
            color = fg,
            modifier = Modifier.weight(1f)
        )
        Spacer(Modifier.width(12.dp))
        PhIcon(iconRes, null, tint = fg.copy(alpha = 0.85f), size = 20.dp)
    }
}
