package app.sonora.desktop.ui.components

import android.view.HapticFeedbackConstants
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SwipeToDismissBox
import androidx.compose.material3.SwipeToDismissBoxValue
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.material3.rememberSwipeToDismissBoxState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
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

/**
 * Native drag-to-reorder Queue sheet with Up Next / History switcher,
 * in-place ExoPlayer moveMediaItem reordering, swipe-left remove, swipe-right Play Next,
 * Clear with Undo banner, and Save Queue as Playlist.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun QueueSheet(
    state: PlaybackUiState,
    onDismiss: () -> Unit,
    onPlayQueueIndex: (Int) -> Unit,
    onPlayHistoryTrack: (NativeTrackItem) -> Unit,
    onMoveQueueItem: (Int, Int) -> Unit,
    onRemoveQueueItem: (Int) -> Unit,
    onPromoteToNext: (Int) -> Unit,
    onToggleShuffle: () -> Unit,
    onCycleRepeat: () -> Unit,
    onToggleAutoplay: () -> Unit,
    onClearQueue: () -> Unit,
    onUndoClear: () -> Unit,
    onSaveQueueAsPlaylist: (String) -> Unit
) {
    val colors = LocalSonoraColors.current
    val context = LocalContext.current
    val view = LocalView.current
    val density = LocalDensity.current
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)

    var selectedTab by remember { mutableIntStateOf(0) } // 0 = Up Next, 1 = History
    var saveDialogOpen by remember { mutableStateOf(false) }
    var playlistNameDraft by remember { mutableStateOf("Queue Mix") }

    val rowHeightPx = with(density) { 64.dp.toPx() }
    var draggedIndex by remember { mutableIntStateOf(-1) }
    var dragOffsetY by remember { mutableFloatStateOf(0f) }

    val remainingCount = if (state.currentIndex >= 0) {
        (state.queue.size - state.currentIndex).coerceAtLeast(0)
    } else state.queue.size
    val totalRemainingMs = state.queue
        .drop((state.currentIndex.coerceAtLeast(0)))
        .sumOf { it.durationMs.coerceAtLeast(0L) }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = GroupedSurface.copy(alpha = 0.96f),
        contentColor = Color.White
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .heightIn(min = 380.dp, max = 640.dp)
                .padding(horizontal = 20.dp)
        ) {
            // Up Next / History Switcher
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(10.dp))
                    .background(SecondarySurface)
                    .padding(3.dp)
            ) {
                QueueTabChip("Up Next", selected = selectedTab == 0, modifier = Modifier.weight(1f)) { selectedTab = 0 }
                QueueTabChip("History", selected = selectedTab == 1, modifier = Modifier.weight(1f)) { selectedTab = 1 }
            }

            Spacer(Modifier.height(12.dp))

            if (selectedTab == 0) {
                // Header counts & bare controls
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(
                        text = "$remainingCount tracks · ${formatTotalMinutes(totalRemainingMs)}",
                        style = MaterialTheme.typography.labelMedium.tabular,
                        color = colors.textMuted
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                        QueueControlIcon(SonoraIcons.Shuffle, "Shuffle", state.shuffleEnabled, onToggleShuffle)
                        QueueControlIcon(
                            if (state.repeatMode == SonoraRepeatMode.ONE) SonoraIcons.RepeatOnce else SonoraIcons.Repeat,
                            "Repeat",
                            state.repeatMode != SonoraRepeatMode.OFF,
                            onCycleRepeat
                        )
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .background(if (state.autoplayEnabled) colors.accent.copy(alpha = 0.22f) else Color.Transparent)
                                .clickable(onClick = onToggleAutoplay)
                                .padding(horizontal = 8.dp, vertical = 5.dp)
                        ) {
                            Text(
                                text = "∞",
                                fontSize = 16.sp,
                                fontWeight = FontWeight.Bold,
                                color = if (state.autoplayEnabled) colors.accent else colors.textMuted
                            )
                        }
                        if (state.queue.isNotEmpty()) {
                            QueueControlIcon(SonoraIcons.Plus, "Save as Playlist", false) {
                                playlistNameDraft = "Queue ${state.queue.size}"
                                saveDialogOpen = true
                            }
                            QueueControlIcon(SonoraIcons.Trash, "Clear Queue", false, onClearQueue)
                        }
                    }
                }

                if (state.undoClearQueue != null) {
                    Spacer(Modifier.height(8.dp))
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(10.dp))
                            .background(SecondarySurface)
                            .padding(horizontal = 14.dp, vertical = 10.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("Queue cleared", style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
                        Text(
                            "Undo",
                            style = MaterialTheme.typography.labelLarge,
                            color = colors.accent,
                            modifier = Modifier.clickable(onClick = onUndoClear)
                        )
                    }
                }

                Spacer(Modifier.height(8.dp))
                HorizontalDivider(color = colors.divider)

                if (state.queue.isEmpty()) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(220.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Text("Queue is empty", style = MaterialTheme.typography.bodyMedium, color = colors.textMuted)
                    }
                } else {
                    LazyColumn(
                        modifier = Modifier
                            .fillMaxWidth()
                            .weight(1f, fill = false)
                    ) {
                        itemsIndexed(state.queue, key = { idx, t -> "${t.canonicalId}_$idx" }) { idx, qTrack ->
                            val isActive = idx == state.currentIndex
                            val isDragged = idx == draggedIndex
                            val dismissState = rememberSwipeToDismissBoxState(
                                confirmValueChange = { value ->
                                    when (value) {
                                        SwipeToDismissBoxValue.EndToStart -> {
                                            view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                                            onRemoveQueueItem(idx)
                                            false
                                        }
                                        SwipeToDismissBoxValue.StartToEnd -> {
                                            view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                                            onPromoteToNext(idx)
                                            false
                                        }
                                        else -> false
                                    }
                                }
                            )

                            SwipeToDismissBox(
                                state = dismissState,
                                backgroundContent = {
                                    val dir = dismissState.dismissDirection
                                    val bg = when (dir) {
                                        SwipeToDismissBoxValue.StartToEnd -> Color(0xFF0A84FF).copy(alpha = 0.28f)
                                        SwipeToDismissBoxValue.EndToStart -> colors.danger.copy(alpha = 0.28f)
                                        else -> Color.Transparent
                                    }
                                    val align = if (dir == SwipeToDismissBoxValue.StartToEnd) Alignment.CenterStart else Alignment.CenterEnd
                                    val label = if (dir == SwipeToDismissBoxValue.StartToEnd) "Play Next" else "Remove"
                                    Box(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .height(62.dp)
                                            .background(bg)
                                            .padding(horizontal = 20.dp),
                                        contentAlignment = align
                                    ) {
                                        if (dir != SwipeToDismissBoxValue.Settled) {
                                            Text(label, style = MaterialTheme.typography.labelLarge, color = Color.White)
                                        }
                                    }
                                },
                                modifier = Modifier
                                    .zIndex(if (isDragged) 2f else 0f)
                                    .graphicsLayer {
                                        translationY = if (isDragged) dragOffsetY else 0f
                                        scaleX = if (isDragged) 1.02f else 1f
                                        scaleY = if (isDragged) 1.02f else 1f
                                    }
                            ) {
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .height(62.dp)
                                        .background(if (isDragged) SecondarySurface else Color.Transparent)
                                        .clickable { onPlayQueueIndex(idx) }
                                        .padding(horizontal = 4.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    if (qTrack.artworkUrl != null) {
                                        AsyncImage(
                                            model = ImageRequest.Builder(context)
                                                .data(qTrack.artworkUrl)
                                                .size(160)
                                                .build(),
                                            contentDescription = qTrack.title,
                                            contentScale = ContentScale.Crop,
                                            modifier = Modifier
                                                .size(44.dp)
                                                .clip(RoundedCornerShape(8.dp))
                                        )
                                    } else {
                                        Box(
                                            modifier = Modifier
                                                .size(44.dp)
                                                .clip(RoundedCornerShape(8.dp))
                                                .background(SecondarySurface),
                                            contentAlignment = Alignment.Center
                                        ) {
                                            PhIcon(SonoraIcons.MusicNote, null, tint = colors.textMuted, size = 18.dp)
                                        }
                                    }
                                    Spacer(Modifier.width(12.dp))
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            text = qTrack.title,
                                            style = MaterialTheme.typography.bodyMedium.copy(
                                                fontWeight = if (isActive) FontWeight.Bold else FontWeight.Medium
                                            ),
                                            color = if (isActive) colors.accent else Color.White,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                        Text(
                                            text = qTrack.artist,
                                            style = MaterialTheme.typography.bodySmall,
                                            color = colors.textMuted,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                    }
                                    // Tactile drag handle (keyed on track ID so swapping rows never cancels drag)
                                    val currentIdx by rememberUpdatedState(idx)
                                    val currentQueueSize by rememberUpdatedState(state.queue.size)
                                    Column(
                                        modifier = Modifier
                                            .size(38.dp)
                                            .pointerInput(qTrack.canonicalId) {
                                                detectDragGesturesAfterLongPress(
                                                    onDragStart = {
                                                        draggedIndex = currentIdx
                                                        dragOffsetY = 0f
                                                        view.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
                                                    },
                                                    onDrag = { change, dragAmount ->
                                                        change.consume()
                                                        dragOffsetY += dragAmount.y
                                                        if (dragOffsetY > rowHeightPx * 0.72f && draggedIndex in 0 until currentQueueSize - 1) {
                                                            val next = draggedIndex + 1
                                                            onMoveQueueItem(draggedIndex, next)
                                                            draggedIndex = next
                                                            dragOffsetY -= rowHeightPx
                                                            view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                                                        } else if (dragOffsetY < -rowHeightPx * 0.72f && draggedIndex > 0) {
                                                            val next = draggedIndex - 1
                                                            onMoveQueueItem(draggedIndex, next)
                                                            draggedIndex = next
                                                            dragOffsetY += rowHeightPx
                                                            view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                                                        }
                                                    },
                                                    onDragEnd = {
                                                        draggedIndex = -1
                                                        dragOffsetY = 0f
                                                    },
                                                    onDragCancel = {
                                                        draggedIndex = -1
                                                        dragOffsetY = 0f
                                                    }
                                                )
                                            },
                                        verticalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterVertically),
                                        horizontalAlignment = Alignment.CenterHorizontally
                                    ) {
                                        repeat(2) {
                                            Box(
                                                modifier = Modifier
                                                    .size(width = 16.dp, height = 2.dp)
                                                    .clip(RoundedCornerShape(1.dp))
                                                    .background(Color.White.copy(alpha = 0.36f))
                                            )
                                        }
                                    }
                                }
                            }
                            HorizontalDivider(color = colors.divider, modifier = Modifier.padding(start = 60.dp))
                        }
                    }
                }
            } else {
                // History Tab
                if (state.history.isEmpty()) {
                    Box(
                        modifier = Modifier.fillMaxWidth().height(220.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Text("No listening history yet", style = MaterialTheme.typography.bodyMedium, color = colors.textMuted)
                    }
                } else {
                    LazyColumn(
                        modifier = Modifier
                            .fillMaxWidth()
                            .weight(1f, fill = false)
                    ) {
                        itemsIndexed(state.history, key = { i, t -> "h_${t.canonicalId}_$i" }) { _, hTrack ->
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable { onPlayHistoryTrack(hTrack) }
                                    .padding(vertical = 10.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                if (hTrack.artworkUrl != null) {
                                    AsyncImage(
                                        model = ImageRequest.Builder(context)
                                            .data(hTrack.artworkUrl)
                                            .size(160)
                                            .build(),
                                        contentDescription = hTrack.title,
                                        contentScale = ContentScale.Crop,
                                        modifier = Modifier
                                            .size(42.dp)
                                            .clip(RoundedCornerShape(8.dp))
                                    )
                                    Spacer(Modifier.width(12.dp))
                                }
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(hTrack.title, style = MaterialTheme.typography.bodyMedium, color = Color.White, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text(hTrack.artist, style = MaterialTheme.typography.bodySmall, color = colors.textMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                }
                            }
                            HorizontalDivider(color = colors.divider)
                        }
                    }
                }
            }
            Spacer(Modifier.height(14.dp))
        }
    }

    if (saveDialogOpen) {
        AlertDialog(
            onDismissRequest = { saveDialogOpen = false },
            containerColor = GroupedSurface,
            title = { Text("Save Queue as Playlist", color = Color.White) },
            text = {
                OutlinedTextField(
                    value = playlistNameDraft,
                    onValueChange = { playlistNameDraft = it },
                    singleLine = true,
                    label = { Text("Playlist name") }
                )
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        onSaveQueueAsPlaylist(playlistNameDraft)
                        saveDialogOpen = false
                    }
                ) {
                    Text("Save", color = colors.accent)
                }
            },
            dismissButton = {
                TextButton(onClick = { saveDialogOpen = false }) {
                    Text("Cancel", color = colors.textMuted)
                }
            }
        )
    }
}

@Composable
private fun QueueTabChip(
    label: String,
    selected: Boolean,
    modifier: Modifier = Modifier,
    onClick: () -> Unit
) {
    Box(
        modifier = modifier
            .clip(RoundedCornerShape(8.dp))
            .background(if (selected) Color.White.copy(alpha = 0.14f) else Color.Transparent)
            .clickable(onClick = onClick)
            .padding(vertical = 8.dp),
        contentAlignment = Alignment.Center
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelLarge,
            color = if (selected) Color.White else Color.White.copy(alpha = 0.56f)
        )
    }
}

@Composable
private fun QueueControlIcon(
    iconRes: Int,
    desc: String,
    active: Boolean,
    onClick: () -> Unit
) {
    val colors = LocalSonoraColors.current
    IconButton(onClick = onClick, modifier = Modifier.size(34.dp)) {
        PhIcon(
            iconRes,
            desc,
            tint = if (active) colors.accent else colors.textMuted,
            size = 18.dp
        )
    }
}

private fun formatTotalMinutes(ms: Long): String {
    val totalMin = (ms / 60_000L).coerceAtLeast(0L)
    return if (totalMin >= 60L) {
        "${totalMin / 60L}h ${totalMin % 60L}m"
    } else {
        "${totalMin}m"
    }
}
