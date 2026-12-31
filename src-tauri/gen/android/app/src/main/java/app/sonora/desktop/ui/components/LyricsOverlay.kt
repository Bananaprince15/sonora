package app.sonora.desktop.ui.components

import android.os.SystemClock
import android.view.HapticFeedbackConstants
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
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
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import app.sonora.desktop.SyncedLyricLine
import app.sonora.desktop.data.NativeTrackItem
import app.sonora.desktop.ui.icons.PhIcon
import app.sonora.desktop.ui.icons.SonoraIcons
import app.sonora.desktop.ui.theme.LocalSonoraColors
import app.sonora.desktop.ui.theme.specularGlass
import app.sonora.desktop.ui.theme.tabular
import app.sonora.desktop.viewmodel.LyricsUiState
import coil.compose.AsyncImage
import coil.request.ImageRequest
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.isActive
import kotlin.math.abs

/**
 * Full-screen 60–120fps word-by-word synced lyrics overlay running directly on
 * the shared Live Fluid Mesh Canvas. Uses zero per-line CSS/Compose blur for locked smoothness.
 */
@Composable
fun LyricsOverlay(
    track: NativeTrackItem?,
    isPlaying: Boolean,
    lyricsState: LyricsUiState,
    positionMsFlow: StateFlow<Long>,
    motionEnabled: Boolean,
    onClose: () -> Unit,
    onSeek: (Long) -> Unit,
    onPlayPause: () -> Unit,
    onToggleTranslate: () -> Unit,
    onTogglePronunciation: () -> Unit,
    onAdjustOffset: (Long) -> Unit,
    onRefresh: () -> Unit
) {
    val context = LocalContext.current
    val view = LocalView.current
    val colors = LocalSonoraColors.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val listState = rememberLazyListState()

    val basePosMs by positionMsFlow.collectAsState()
    var lastAnchorPosMs by remember { mutableLongStateOf(basePosMs) }
    var lastAnchorElapsedMs by remember { mutableLongStateOf(SystemClock.elapsedRealtime()) }
    LaunchedEffect(basePosMs) {
        lastAnchorPosMs = basePosMs
        lastAnchorElapsedMs = SystemClock.elapsedRealtime()
    }

    var smoothPosMs by remember { mutableLongStateOf(basePosMs) }
    LaunchedEffect(isPlaying, lyricsState.trackId, lifecycleOwner) {
        if (!isPlaying) {
            smoothPosMs = basePosMs
            return@LaunchedEffect
        }
        lifecycleOwner.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (isActive) {
                withFrameNanos {
                    val elapsed = (SystemClock.elapsedRealtime() - lastAnchorElapsedMs).coerceIn(0L, 1200L)
                    smoothPosMs = lastAnchorPosMs + elapsed
                }
            }
        }
    }

    var showOffsetStrip by remember { mutableStateOf(false) }
    var userScrolling by remember { mutableStateOf(false) }
    val isDragging by remember { derivedStateOf { listState.isScrollInProgress } }

    LaunchedEffect(isDragging) {
        if (isDragging) {
            userScrolling = true
        } else if (userScrolling) {
            delay(3000L)
            userScrolling = false
        }
    }

    val effectiveMs = smoothPosMs + lyricsState.offsetMs
    val lines = lyricsState.lines
    val activeIdx = remember(lines, effectiveMs) {
        if (lines.isEmpty()) -1
        else {
            var idx = -1
            for (i in lines.indices) {
                if (lines[i].timeMs <= effectiveMs) idx = i else break
            }
            idx
        }
    }

    LaunchedEffect(activeIdx, userScrolling) {
        if (!userScrolling && activeIdx >= 0 && activeIdx < lines.size) {
            listState.animateScrollToItem(
                index = (activeIdx - 2).coerceAtLeast(0),
                scrollOffset = 0
            )
        }
    }

    Box(modifier = Modifier.fillMaxSize()) {
        FluidMeshBackground(
            artworkUrl = track?.artworkUrl,
            active = true,
            motionEnabled = motionEnabled
        )

        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
        ) {
            // Compact sticky header
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 20.dp, vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                if (track?.artworkUrl != null) {
                    AsyncImage(
                        model = ImageRequest.Builder(context)
                            .data(track.artworkUrl)
                            .size(160)
                            .crossfade(true)
                            .build(),
                        contentDescription = track.title,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier
                            .size(44.dp)
                            .clip(RoundedCornerShape(8.dp))
                    )
                    Spacer(Modifier.width(12.dp))
                }
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = track?.title ?: "Lyrics",
                        style = MaterialTheme.typography.titleSmall.copy(fontSize = 15.sp),
                        color = Color.White,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = track?.artist ?: lyricsState.source.uppercase(),
                        style = MaterialTheme.typography.bodySmall,
                        color = Color.White.copy(alpha = 0.64f),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }

                HeaderChipButton(
                    label = "Tr",
                    active = lyricsState.translateEnabled,
                    onClick = onToggleTranslate
                )
                Spacer(Modifier.width(6.dp))
                HeaderChipButton(
                    label = "Aa",
                    active = lyricsState.pronunciationEnabled,
                    onClick = onTogglePronunciation
                )
                Spacer(Modifier.width(6.dp))
                HeaderChipButton(
                    label = "±",
                    active = showOffsetStrip || lyricsState.offsetMs != 0L,
                    onClick = { showOffsetStrip = !showOffsetStrip }
                )
                Spacer(Modifier.width(8.dp))
                Box(
                    modifier = Modifier
                        .size(40.dp)
                        .specularGlass(CircleShape)
                        .clip(CircleShape)
                        .clickable(onClick = onClose),
                    contentAlignment = Alignment.Center
                ) {
                    PhIcon(SonoraIcons.Close, "Close Lyrics", tint = Color.White, size = 18.dp)
                }
            }

            if (showOffsetStrip) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 24.dp, vertical = 4.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .background(Color.Black.copy(alpha = 0.34f))
                        .padding(horizontal = 12.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text("Sync Offset", style = MaterialTheme.typography.labelMedium, color = Color.White.copy(alpha = 0.72f))
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OffsetBtn("-0.2s") { onAdjustOffset(-200L) }
                        Text(
                            text = "%+.1fs".format(lyricsState.offsetMs / 1000.0),
                            style = MaterialTheme.typography.labelLarge.tabular,
                            color = Color.White
                        )
                        OffsetBtn("+0.2s") { onAdjustOffset(200L) }
                        if (lyricsState.offsetMs != 0L) {
                            OffsetBtn("Reset") { onAdjustOffset(-lyricsState.offsetMs) }
                        }
                    }
                }
            }

            // Main lyrics scroll area with edge fade masks
            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .graphicsLayer(compositingStrategy = CompositingStrategy.Offscreen)
                    .drawWithContent {
                        drawContent()
                        drawRect(
                            brush = Brush.verticalGradient(
                                0f to Color.Transparent,
                                0.08f to Color.Black,
                                0.90f to Color.Black,
                                1f to Color.Transparent
                            ),
                            blendMode = BlendMode.DstIn
                        )
                    }
            ) {
                when {
                    lyricsState.loading -> {
                        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                            CircularProgressIndicator(color = Color.White.copy(alpha = 0.8f), strokeWidth = 2.dp)
                        }
                    }
                    lyricsState.isInstrumental -> {
                        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                            InterludeDots()
                        }
                    }
                    lines.isNotEmpty() -> {
                        LazyColumn(
                            state = listState,
                            contentPadding = PaddingValues(horizontal = 24.dp, vertical = 72.dp),
                            verticalArrangement = Arrangement.spacedBy(22.dp),
                            modifier = Modifier.fillMaxSize()
                        ) {
                            // Breathing dots for long intro before first line
                            if (activeIdx == -1 && (lines.firstOrNull()?.timeMs ?: 0L) > 5_000L) {
                                item(key = "intro_dots") { InterludeDots() }
                            }
                            itemsIndexed(lines, key = { idx, l -> "${l.timeMs}_$idx" }) { idx, line ->
                                val isActive = idx == activeIdx
                                val distance = if (activeIdx < 0) 2 else abs(idx - activeIdx)
                                val targetAlpha = when {
                                    userScrolling -> if (isActive) 1f else 0.72f
                                    isActive -> 1f
                                    distance == 1 -> 0.42f
                                    distance == 2 -> 0.28f
                                    else -> 0.16f
                                }
                                val animatedAlpha by animateFloatAsState(targetAlpha, tween(220), label = "lyric_alpha")
                                val lineEndMs = lines.getOrNull(idx + 1)?.timeMs ?: (line.timeMs + 3_600L)
                                val gapAfterMs = lineEndMs - line.timeMs

                                val trText = if (lyricsState.translateEnabled) {
                                    lyricsState.translations.getOrNull(idx)?.takeIf { it.isNotBlank() && it != line.text }
                                } else null
                                val pronText = if (lyricsState.pronunciationEnabled) {
                                    lyricsState.pronunciations.getOrNull(idx)?.takeIf { it.isNotBlank() && it != line.text }
                                        ?: line.transliteration
                                } else null

                                Column(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .alpha(animatedAlpha)
                                        .clickable {
                                            view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                                            onSeek((line.timeMs - lyricsState.offsetMs).coerceAtLeast(0L))
                                        }
                                ) {
                                    if (isActive) {
                                        WordLitActiveLine(
                                            text = line.text,
                                            lineStartMs = line.timeMs,
                                            lineEndMs = lineEndMs,
                                            currentMs = effectiveMs
                                        )
                                    } else {
                                        Text(
                                            text = line.text,
                                            style = MaterialTheme.typography.headlineSmall.copy(
                                                fontSize = 26.sp,
                                                lineHeight = 33.sp,
                                                fontWeight = FontWeight.Bold,
                                                letterSpacing = (-0.5).sp
                                            ),
                                            color = Color.White
                                        )
                                    }

                                    if (!pronText.isNullOrBlank()) {
                                        Spacer(Modifier.height(4.dp))
                                        Text(
                                            text = pronText,
                                            style = MaterialTheme.typography.bodyMedium.copy(fontSize = 15.sp),
                                            color = Color.White.copy(alpha = if (isActive) 0.78f else 0.56f)
                                        )
                                    }
                                    if (!trText.isNullOrBlank()) {
                                        Spacer(Modifier.height(3.dp))
                                        Text(
                                            text = trText,
                                            style = MaterialTheme.typography.bodyMedium.copy(
                                                fontSize = 15.5.sp,
                                                fontWeight = FontWeight.Medium
                                            ),
                                            color = Color.White.copy(alpha = if (isActive) 0.74f else 0.52f)
                                        )
                                    }
                                    if (isActive && gapAfterMs > 7_500L && effectiveMs > line.timeMs + 3_500L) {
                                        Spacer(Modifier.height(12.dp))
                                        InterludeDots()
                                    }
                                }
                            }
                        }
                    }
                    !lyricsState.plainLyrics.isNullOrBlank() -> {
                        LazyColumn(
                            contentPadding = PaddingValues(horizontal = 24.dp, vertical = 48.dp),
                            modifier = Modifier.fillMaxSize()
                        ) {
                            item {
                                Text(
                                    text = lyricsState.plainLyrics,
                                    style = MaterialTheme.typography.titleLarge.copy(
                                        fontSize = 22.sp,
                                        lineHeight = 34.sp
                                    ),
                                    color = Color.White.copy(alpha = 0.88f)
                                )
                            }
                        }
                    }
                    else -> {
                        Column(
                            modifier = Modifier
                                .fillMaxSize()
                                .padding(horizontal = 32.dp),
                            verticalArrangement = Arrangement.Center,
                            horizontalAlignment = Alignment.CenterHorizontally
                        ) {
                            Text(
                                "No synced lyrics found for this track.",
                                style = MaterialTheme.typography.titleMedium,
                                color = Color.White.copy(alpha = 0.78f)
                            )
                            Spacer(Modifier.height(14.dp))
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(Color.White.copy(alpha = 0.14f))
                                    .clickable(onClick = onRefresh)
                                    .padding(horizontal = 16.dp, vertical = 10.dp)
                            ) {
                                Text("Retry Search", style = MaterialTheme.typography.labelLarge, color = Color.White)
                            }
                        }
                    }
                }
            }

            // Compact bottom mini control bar
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 24.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text(
                    text = when (lyricsState.source) {
                        "youtube-captions" -> "YOUTUBE CAPTIONS"
                        else -> "LRCLIB"
                    },
                    style = MaterialTheme.typography.labelSmall.copy(letterSpacing = 0.8.sp),
                    color = Color.White.copy(alpha = 0.45f)
                )
                Box(
                    modifier = Modifier
                        .size(44.dp)
                        .specularGlass(CircleShape)
                        .clip(CircleShape)
                        .clickable(onClick = onPlayPause),
                    contentAlignment = Alignment.Center
                ) {
                    PhIcon(
                        if (isPlaying) SonoraIcons.PauseFill else SonoraIcons.PlayFill,
                        if (isPlaying) "Pause" else "Play",
                        tint = Color.White,
                        size = 20.dp
                    )
                }
                Text(
                    text = if (userScrolling) "Sync" else formatDurationMs(effectiveMs).ifEmpty { "0:00" },
                    style = MaterialTheme.typography.labelMedium.tabular,
                    color = if (userScrolling) colors.accent else Color.White.copy(alpha = 0.56f),
                    modifier = Modifier.clickable(enabled = userScrolling) { userScrolling = false }
                )
            }
        }
    }
}

@Composable
private fun WordLitActiveLine(
    text: String,
    lineStartMs: Long,
    lineEndMs: Long,
    currentMs: Long
) {
    val words = remember(text) { text.split(" ").filter { it.isNotEmpty() } }
    val duration = (lineEndMs - lineStartMs).coerceAtLeast(600L)
    val lineProgress = ((currentMs - lineStartMs).toFloat() / duration.toFloat()).coerceIn(0f, 1f)
    val activeWordIdx = (lineProgress * words.size).toInt().coerceIn(0, (words.size - 1).coerceAtLeast(0))

    val annotated = buildAnnotatedString {
        words.forEachIndexed { i, word ->
            val wordStart = i.toFloat() / words.size
            val wordEnd = (i + 1).toFloat() / words.size
            val color = when {
                lineProgress >= wordEnd -> Color.White
                lineProgress >= wordStart -> Color.White.copy(alpha = 0.96f)
                else -> Color.White.copy(alpha = 0.36f)
            }
            withStyle(
                SpanStyle(
                    color = color,
                    fontWeight = FontWeight.Bold
                )
            ) {
                append(word)
            }
            if (i < words.lastIndex) append(" ")
        }
    }

    val liftPx = if (activeWordIdx >= 0 && lineProgress in 0.02f..0.98f) -4 else 0
    Text(
        text = annotated,
        style = MaterialTheme.typography.headlineSmall.copy(
            fontSize = 27.sp,
            lineHeight = 34.sp,
            letterSpacing = (-0.5).sp
        ),
        modifier = Modifier.offset { IntOffset(0, liftPx) }
    )
}

@Composable
private fun InterludeDots() {
    val transition = rememberInfiniteTransition(label = "interlude_dots")
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        repeat(3) { idx ->
            val alpha by transition.animateFloat(
                initialValue = 0.25f,
                targetValue = 0.95f,
                animationSpec = infiniteRepeatable(
                    animation = tween(750, delayMillis = idx * 180),
                    repeatMode = RepeatMode.Reverse
                ),
                label = "dot_$idx"
            )
            Box(
                modifier = Modifier
                    .size(9.dp)
                    .alpha(alpha)
                    .clip(CircleShape)
                    .background(Color.White)
            )
        }
    }
}

@Composable
private fun HeaderChipButton(
    label: String,
    active: Boolean,
    onClick: () -> Unit
) {
    Box(
        modifier = Modifier
            .height(34.dp)
            .clip(RoundedCornerShape(10.dp))
            .background(if (active) Color.White.copy(alpha = 0.24f) else Color.White.copy(alpha = 0.10f))
            .clickable(onClick = onClick)
            .padding(horizontal = 10.dp),
        contentAlignment = Alignment.Center
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold),
            color = if (active) Color.White else Color.White.copy(alpha = 0.72f)
        )
    }
}

@Composable
private fun OffsetBtn(label: String, onClick: () -> Unit) {
    Box(
        modifier = Modifier
            .clip(RoundedCornerShape(8.dp))
            .background(Color.White.copy(alpha = 0.14f))
            .clickable(onClick = onClick)
            .padding(horizontal = 10.dp, vertical = 4.dp)
    ) {
        Text(label, style = MaterialTheme.typography.labelSmall.tabular, color = Color.White)
    }
}
