package app.sonora.desktop.ui.components

import android.os.SystemClock
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import app.sonora.desktop.SyncedLyricLine
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.isActive
import kotlin.math.roundToInt

/**
 * Isolated leaf composable collecting `positionMsFlow` and driving 60–120fps word-by-word
 * light-up lyrics using `withFrameNanos`. Keeps Sinhala/Hindi/Tamil ligatures intact by
 * rendering each space-delimited word separately inside `FlowRow`.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun InlineSyncedLyric(
    lines: List<SyncedLyricLine>,
    plainLyrics: String?,
    offsetMs: Long,
    isPlaying: Boolean,
    active: Boolean,
    positionMsFlow: StateFlow<Long>,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    playbackSpeed: Float = 1f
) {
    val hasSynced = lines.isNotEmpty()
    val plainFirstLine = remember(plainLyrics) {
        plainLyrics?.lineSequence()?.map { it.trim() }?.firstOrNull { it.isNotEmpty() }
    }

    if (!hasSynced && plainFirstLine == null) {
        Box(modifier = modifier.height(0.dp))
        return
    }

    if (!hasSynced && plainFirstLine != null) {
        Box(
            modifier = modifier
                .fillMaxWidth()
                .clickable(onClick = onClick),
            contentAlignment = Alignment.CenterStart
        ) {
            Text(
                text = plainFirstLine,
                style = MaterialTheme.typography.bodyLarge.copy(
                    fontSize = 16.5.sp,
                    lineHeight = 22.sp,
                    fontWeight = FontWeight.Medium
                ),
                color = Color.White.copy(alpha = 0.56f),
                maxLines = 2,
                overflow = TextOverflow.Ellipsis
            )
        }
        return
    }

    val basePosMs by positionMsFlow.collectAsState()
    var lastAnchorPosMs by remember { mutableLongStateOf(basePosMs) }
    var lastAnchorElapsedMs by remember { mutableLongStateOf(SystemClock.elapsedRealtime()) }
    LaunchedEffect(basePosMs) {
        lastAnchorPosMs = basePosMs
        lastAnchorElapsedMs = SystemClock.elapsedRealtime()
    }

    var lifecycleStarted by remember { mutableStateOf(true) }
    LifecycleEventEffect(Lifecycle.Event.ON_START) { lifecycleStarted = true }
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { lifecycleStarted = false }

    var livePosMs by remember { mutableLongStateOf(basePosMs) }
    LaunchedEffect(active, isPlaying, lines, playbackSpeed, lifecycleStarted) {
        if (!active || !isPlaying || !lifecycleStarted || lines.isEmpty()) {
            livePosMs = basePosMs
            return@LaunchedEffect
        }
        while (isActive) {
            withFrameNanos {
                val elapsed = (SystemClock.elapsedRealtime() - lastAnchorElapsedMs).coerceIn(0L, 1200L)
                livePosMs = lastAnchorPosMs + (elapsed * playbackSpeed).toLong()
            }
        }
    }

    val effectiveMs = livePosMs + offsetMs
    val activeIdx = remember(lines, effectiveMs) {
        var idx = 0
        for (i in lines.indices) {
            if (lines[i].timeMs <= effectiveMs) idx = i else break
        }
        idx
    }
    val currentLine = lines.getOrNull(activeIdx) ?: return
    val slideOffsetPx = with(LocalDensity.current) { 6.dp.toPx().roundToInt() }

    Box(
        modifier = modifier
            .fillMaxWidth()
            .clickable(onClick = onClick),
        contentAlignment = Alignment.CenterStart
    ) {
        AnimatedContent(
            targetState = activeIdx,
            transitionSpec = {
                (fadeIn(tween(220)) + slideInVertically(tween(240)) { slideOffsetPx }) togetherWith
                    (fadeOut(tween(160)) + slideOutVertically(tween(180)) { -slideOffsetPx })
            },
            label = "inline_lyric_line"
        ) { targetIdx ->
            val shown = lines.getOrNull(targetIdx) ?: currentLine
            val words = shown.words
            if (words.isEmpty()) {
                val lineEnd = if (shown.endTimeMs > shown.timeMs) shown.endTimeMs else (shown.timeMs + 3_500L)
                val p = ((effectiveMs - shown.timeMs).toFloat() / (lineEnd - shown.timeMs).toFloat()).coerceIn(0f, 1f)
                Text(
                    text = shown.text,
                    style = MaterialTheme.typography.bodyLarge.copy(
                        fontSize = 17.sp,
                        lineHeight = 23.sp,
                        fontWeight = FontWeight.SemiBold,
                        brush = Brush.horizontalGradient(
                            0f to Color.White,
                            p.coerceAtLeast(0.01f) to Color.White,
                            (p + 0.10f).coerceAtMost(1f) to Color.White.copy(alpha = 0.36f),
                            1f to Color.White.copy(alpha = 0.36f)
                        )
                    ),
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
            } else {
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                    verticalArrangement = Arrangement.spacedBy(1.dp),
                    maxLines = 2,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    words.forEach { w ->
                        val wp = when {
                            effectiveMs >= w.endMs -> 1f
                            effectiveMs <= w.startMs -> 0f
                            else -> ((effectiveMs - w.startMs).toFloat() / (w.endMs - w.startMs).coerceAtLeast(1L).toFloat()).coerceIn(0f, 1f)
                        }
                        val wordStyle = MaterialTheme.typography.bodyLarge.copy(
                            fontSize = 17.sp,
                            lineHeight = 23.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                        when {
                            wp >= 1f -> Text(text = w.text, style = wordStyle, color = Color.White)
                            wp <= 0f -> Text(text = w.text, style = wordStyle, color = Color.White.copy(alpha = 0.36f))
                            else -> Text(
                                text = w.text,
                                style = wordStyle.copy(
                                    brush = Brush.horizontalGradient(
                                        0f to Color.White,
                                        wp.coerceAtLeast(0.02f) to Color.White,
                                        (wp + 0.22f).coerceAtMost(1f) to Color.White.copy(alpha = 0.36f),
                                        1f to Color.White.copy(alpha = 0.36f)
                                    )
                                )
                            )
                        }
                    }
                }
            }
        }
    }
}
