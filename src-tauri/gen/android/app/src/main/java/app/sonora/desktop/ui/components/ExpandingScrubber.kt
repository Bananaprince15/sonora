package app.sonora.desktop.ui.components

import android.view.HapticFeedbackConstants
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.sonora.desktop.SponsorSegment
import app.sonora.desktop.ui.theme.tabular
import kotlinx.coroutines.flow.StateFlow

/**
 * Isolated leaf composable collecting `positionMsFlow` so NowPlayingScreen performs zero
 * recompositions per frame while audio plays.
 * Custom Apple expanding scrubber: 5dp resting -> 9dp dragging with rounded capsule ends,
 * NO vertical thumb bar, CLOCK_TICK haptics, faint SponsorBlock skip zone markers,
 * and single-line elapsed / spec badge / remaining row.
 */
@Composable
fun ExpandingScrubber(
    positionMsFlow: StateFlow<Long>,
    durationMs: Long,
    audioFormatSpec: String?,
    onSeek: (Long) -> Unit,
    onSpecClick: () -> Unit,
    modifier: Modifier = Modifier,
    sponsorSegments: List<SponsorSegment> = emptyList(),
    playbackSpeed: Float = 1.0f,
    onSpeedClick: (() -> Unit)? = null
) {
    val view = LocalView.current
    val posMs by positionMsFlow.collectAsState()
    var dragging by remember { mutableStateOf(false) }
    var dragFraction by remember { mutableFloatStateOf(0f) }
    var lastBucket by remember { mutableIntStateOf(-1) }

    val safeDur = durationMs.coerceAtLeast(1L)
    val fraction = if (dragging) dragFraction else (posMs.toFloat() / safeDur.toFloat()).coerceIn(0f, 1f)
    val shownPos = if (dragging) (dragFraction * safeDur).toLong() else posMs
    val remaining = (durationMs - shownPos).coerceAtLeast(0L)
    val barHeight by animateDpAsState(
        targetValue = if (dragging) 9.dp else 5.dp,
        animationSpec = spring(dampingRatio = 0.72f, stiffness = Spring.StiffnessMedium),
        label = "expanding_scrubber_h"
    )

    Column(modifier = modifier.fillMaxWidth()) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(26.dp)
                .pointerInput(safeDur) {
                    detectTapGestures { offset ->
                        val f = (offset.x / size.width.toFloat()).coerceIn(0f, 1f)
                        view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                        onSeek((f * safeDur).toLong())
                    }
                }
                .pointerInput(safeDur) {
                    detectHorizontalDragGestures(
                        onDragStart = { offset ->
                            dragging = true
                            dragFraction = (offset.x / size.width.toFloat()).coerceIn(0f, 1f)
                            view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                        },
                        onHorizontalDrag = { change, _ ->
                            change.consume()
                            val f = (change.position.x / size.width.toFloat()).coerceIn(0f, 1f)
                            dragFraction = f
                            val bucket = (f * 20).toInt()
                            if (bucket != lastBucket && (bucket == 0 || bucket == 10 || bucket == 20)) {
                                view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                            }
                            lastBucket = bucket
                        },
                        onDragEnd = {
                            dragging = false
                            lastBucket = -1
                            onSeek((dragFraction * safeDur).toLong())
                        },
                        onDragCancel = {
                            dragging = false
                            lastBucket = -1
                        }
                    )
                },
            contentAlignment = Alignment.Center
        ) {
            Canvas(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(barHeight)
            ) {
                val r = size.height / 2f
                drawRoundRect(
                    color = Color.White.copy(alpha = 0.22f),
                    topLeft = Offset.Zero,
                    size = Size(size.width, size.height),
                    cornerRadius = CornerRadius(r, r)
                )
                // Faint SponsorBlock non-music zone markers
                if (durationMs > 0L && sponsorSegments.isNotEmpty()) {
                    for (seg in sponsorSegments) {
                        val sFrac = (seg.startMs.toFloat() / safeDur.toFloat()).coerceIn(0f, 1f)
                        val eFrac = (seg.endMs.toFloat() / safeDur.toFloat()).coerceIn(sFrac, 1f)
                        val segW = ((eFrac - sFrac) * size.width).coerceAtLeast(3.dp.toPx())
                        drawRoundRect(
                            color = Color(0xFFFFD60A).copy(alpha = 0.30f),
                            topLeft = Offset(sFrac * size.width, 0f),
                            size = Size(segW.coerceAtMost(size.width - sFrac * size.width), size.height),
                            cornerRadius = CornerRadius(r, r)
                        )
                    }
                }
                val fillW = (size.width * fraction).coerceIn(0f, size.width)
                if (fillW > 0f) {
                    if (dragging) {
                        drawRoundRect(
                            color = Color.White.copy(alpha = 0.28f),
                            topLeft = Offset(0f, -2.dp.toPx()),
                            size = Size(fillW, size.height + 4.dp.toPx()),
                            cornerRadius = CornerRadius(r + 2.dp.toPx(), r + 2.dp.toPx())
                        )
                    }
                    drawRoundRect(
                        color = Color.White,
                        topLeft = Offset.Zero,
                        size = Size(fillW, size.height),
                        cornerRadius = CornerRadius(r, r)
                    )
                }
            }
        }

        Spacer(Modifier.height(8.dp))

        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Text(
                text = formatDurationMs(shownPos).ifEmpty { "0:00" },
                style = MaterialTheme.typography.labelMedium.tabular.copy(fontSize = 12.sp),
                color = Color.White.copy(alpha = 0.56f)
            )
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(8.dp))
                        .background(Color.White.copy(alpha = 0.08f))
                        .clickable(onClick = onSpecClick)
                        .padding(horizontal = 9.dp, vertical = 3.dp)
                ) {
                    Text(
                        text = (audioFormatSpec?.takeIf { it.isNotBlank() } ?: "OPUS · 48 kHz").uppercase(),
                        style = MaterialTheme.typography.labelSmall.tabular.copy(
                            fontSize = 10.5.sp,
                            fontWeight = FontWeight.Medium,
                            letterSpacing = 0.4.sp
                        ),
                        color = Color.White.copy(alpha = 0.65f),
                        maxLines = 1
                    )
                }
                if (kotlin.math.abs(playbackSpeed - 1.0f) > 0.01f) {
                    val speedText = if (playbackSpeed % 0.1f == 0f || kotlin.math.abs(playbackSpeed * 10f - kotlin.math.round(playbackSpeed * 10f)) < 0.01f) {
                        "%.1fx".format(playbackSpeed)
                    } else {
                        "%.2fx".format(playbackSpeed)
                    }
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .background(Color.White.copy(alpha = 0.14f))
                            .clickable(onClick = onSpeedClick ?: onSpecClick)
                            .padding(horizontal = 7.dp, vertical = 3.dp)
                    ) {
                        Text(
                            text = speedText,
                            style = MaterialTheme.typography.labelSmall.tabular.copy(
                                fontSize = 10.5.sp,
                                fontWeight = FontWeight.SemiBold
                            ),
                            color = Color.White.copy(alpha = 0.88f),
                            maxLines = 1
                        )
                    }
                }
            }
            Text(
                text = if (durationMs > 0L) "-${formatDurationMs(remaining)}" else "0:00",
                style = MaterialTheme.typography.labelMedium.tabular.copy(fontSize = 12.sp),
                color = Color.White.copy(alpha = 0.56f)
            )
        }
    }
}
