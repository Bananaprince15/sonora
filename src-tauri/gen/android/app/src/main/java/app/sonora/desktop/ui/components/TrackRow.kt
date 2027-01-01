package app.sonora.desktop.ui.components

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.sonora.desktop.data.NativeTrackItem
import app.sonora.desktop.ui.icons.PhIcon
import app.sonora.desktop.ui.icons.SonoraIcons
import app.sonora.desktop.ui.theme.LocalSonoraColors
import app.sonora.desktop.ui.theme.OledBlack
import app.sonora.desktop.ui.theme.SecondarySurface
import app.sonora.desktop.ui.theme.tabular
import coil.compose.AsyncImage
import coil.request.ImageRequest

fun formatDurationMs(ms: Long): String {
    if (ms <= 0L) return ""
    val totalSec = ms / 1000L
    val min = totalSec / 60L
    val sec = totalSec % 60L
    return "$min:${sec.toString().padStart(2, '0')}"
}

/**
 * Borderless 58dp OLED track row with 0.5dp inset hairline divider, 160px Coil thumbnail,
 * resistance-damped right-swipe (short -> Play Next #0A84FF, deep -> Add to Queue #30D158),
 * and long-press / overflow menu trigger.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun TrackRow(
    track: NativeTrackItem,
    isActive: Boolean,
    onClick: () -> Unit,
    onPlayNext: (() -> Unit)? = null,
    onAddToQueue: (() -> Unit)? = null,
    onMoreClick: (() -> Unit)? = null,
    leadingIndex: Int? = null,
    showDivider: Boolean = true,
    modifier: Modifier = Modifier
) {
    val colors = LocalSonoraColors.current
    val haptic = LocalHapticFeedback.current
    val context = LocalContext.current

    var dragX by remember { mutableFloatStateOf(0f) }
    var crossedPlayNext by remember { mutableStateOf(false) }
    var crossedQueue by remember { mutableStateOf(false) }

    val animX by animateFloatAsState(
        targetValue = dragX,
        animationSpec = spring(dampingRatio = 0.82f, stiffness = 480f),
        label = "track_swipe"
    )
    val isDeep = dragX > 220f
    val trayColor by animateColorAsState(
        targetValue = when {
            dragX <= 8f -> Color.Transparent
            isDeep -> colors.queueGreen
            else -> colors.playNext
        },
        label = "swipe_tray_color"
    )

    Column(modifier = modifier.fillMaxWidth()) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(62.dp)
                .background(OledBlack)
        ) {
            if (dragX > 4f && (onPlayNext != null || onAddToQueue != null)) {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(trayColor)
                        .padding(horizontal = 20.dp),
                    contentAlignment = Alignment.CenterStart
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        PhIcon(
                            resId = if (isDeep) SonoraIcons.Queue else SonoraIcons.PlayNext,
                            contentDescription = null,
                            tint = Color.White,
                            size = 18.dp
                        )
                        Text(
                            text = if (isDeep) "Add to Queue" else "Play Next",
                            style = MaterialTheme.typography.labelLarge,
                            color = Color.White
                        )
                    }
                }
            }

            Row(
                modifier = Modifier
                    .fillMaxSize()
                    .graphicsLayer { translationX = animX }
                    .background(OledBlack)
                    .then(
                        if (onPlayNext != null || onAddToQueue != null) {
                            Modifier.pointerInput(track.canonicalId) {
                                detectHorizontalDragGestures(
                                    onDragEnd = {
                                        if (dragX > 220f && onAddToQueue != null) {
                                            onAddToQueue()
                                        } else if (dragX > 110f && onPlayNext != null) {
                                            onPlayNext()
                                        }
                                        dragX = 0f
                                        crossedPlayNext = false
                                        crossedQueue = false
                                    },
                                    onDragCancel = {
                                        dragX = 0f
                                        crossedPlayNext = false
                                        crossedQueue = false
                                    },
                                    onHorizontalDrag = { _, dragAmount ->
                                        val next = (dragX + dragAmount).coerceIn(0f, 300f)
                                        if (next > 110f && !crossedPlayNext) {
                                            crossedPlayNext = true
                                            haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                        }
                                        if (next > 220f && !crossedQueue) {
                                            crossedQueue = true
                                            haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                                        }
                                        dragX = next
                                    }
                                )
                            }
                        } else Modifier
                    )
                    .combinedClickable(
                        onClick = onClick,
                        onLongClick = {
                            if (onMoreClick != null) {
                                haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                                onMoreClick()
                            }
                        }
                    )
                    .padding(start = 16.dp, end = 6.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                if (leadingIndex != null) {
                    Text(
                        text = leadingIndex.toString(),
                        style = MaterialTheme.typography.labelMedium.tabular,
                        color = if (isActive) colors.accent else colors.textMuted,
                        modifier = Modifier.width(26.dp)
                    )
                } else {
                    Box(
                        modifier = Modifier
                            .size(48.dp)
                            .clip(RoundedCornerShape(8.dp))
                            .background(SecondarySurface),
                        contentAlignment = Alignment.Center
                    ) {
                        val thumbUrl = remember(track.artworkUrl) {
                            app.sonora.desktop.ArtworkUrlUpgrader.upgrade(
                                track.artworkUrl,
                                app.sonora.desktop.ArtworkTier.THUMB
                            )
                        }
                        if (thumbUrl != null) {
                            AsyncImage(
                                model = ImageRequest.Builder(context)
                                    .data(thumbUrl)
                                    .size(200)
                                    .crossfade(true)
                                    .build(),
                                contentDescription = track.title,
                                contentScale = ContentScale.Crop,
                                modifier = Modifier.fillMaxSize()
                            )
                        } else {
                            PhIcon(
                                resId = SonoraIcons.MusicNote,
                                contentDescription = null,
                                tint = colors.textMuted,
                                size = 18.dp
                            )
                        }
                    }
                    Spacer(Modifier.width(12.dp))
                }

                Column(
                    modifier = Modifier.weight(1f),
                    verticalArrangement = Arrangement.Center
                ) {
                    Text(
                        text = track.title,
                        style = MaterialTheme.typography.bodyLarge.copy(
                            fontWeight = if (isActive) FontWeight.Bold else FontWeight.SemiBold,
                            fontSize = 15.sp,
                            color = if (isActive) colors.accent else colors.textPrimary
                        ),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Spacer(Modifier.height(2.dp))
                    val dur = formatDurationMs(track.durationMs)
                    Text(
                        text = if (dur.isNotEmpty()) "${track.artist} · $dur" else track.artist,
                        style = MaterialTheme.typography.bodySmall.tabular,
                        color = colors.textSecondary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }

                if (onMoreClick != null) {
                    IconButton(
                        onClick = onMoreClick,
                        modifier = Modifier.size(40.dp)
                    ) {
                        PhIcon(
                            resId = SonoraIcons.DotsThree,
                            contentDescription = "Track options",
                            tint = colors.textMuted,
                            size = 20.dp
                        )
                    }
                } else {
                    Spacer(Modifier.width(10.dp))
                }
            }
        }

        if (showDivider) {
            HorizontalDivider(
                modifier = Modifier.padding(start = if (leadingIndex != null) 42.dp else 76.dp, end = 16.dp),
                thickness = 0.5.dp,
                color = colors.divider
            )
        }
    }
}
