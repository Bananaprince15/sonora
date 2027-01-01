package app.sonora.desktop.ui.components

import android.os.SystemClock
import android.view.HapticFeedbackConstants
import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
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
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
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
 * Full-screen 60–120fps word-by-word luminous synced lyrics overlay over the shared
 * Live Fluid Mesh Canvas. Renders intact Unicode/Sinhala/Hindi/Tamil words inside `FlowRow`
 * with horizontal gradient sweep, -2dp active-word lift, soft glow shadow, zero blur,
 * and 1–4 consecutive-line Shareable Lyric Poster Card selection mode.
 */
@OptIn(ExperimentalLayoutApi::class, ExperimentalFoundationApi::class)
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
    onRefresh: () -> Unit,
    playbackSpeed: Float = 1f,
    onShowToast: (String) -> Unit = {}
) {
    val context = LocalContext.current
    val view = LocalView.current
    val colors = LocalSonoraColors.current
    val listState = rememberLazyListState()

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

    var smoothPosMs by remember { mutableLongStateOf(basePosMs) }
    LaunchedEffect(isPlaying, lyricsState.trackId, playbackSpeed, lifecycleStarted) {
        if (!isPlaying || !lifecycleStarted) {
            smoothPosMs = basePosMs
            return@LaunchedEffect
        }
        while (isActive) {
            withFrameNanos {
                val elapsed = (SystemClock.elapsedRealtime() - lastAnchorElapsedMs).coerceIn(0L, 1200L)
                smoothPosMs = lastAnchorPosMs + (elapsed * playbackSpeed).toLong()
            }
        }
    }

    var showOffsetStrip by remember { mutableStateOf(false) }
    var userScrolling by remember { mutableStateOf(false) }
    var selectionMode by remember(lyricsState.trackId) { mutableStateOf(false) }
    var selectedRange by remember(lyricsState.trackId) { mutableStateOf<IntRange?>(null) }
    var cardSheetOpen by remember { mutableStateOf(false) }

    val isDragging by remember { derivedStateOf { listState.isScrollInProgress } }

    BackHandler(enabled = cardSheetOpen || selectionMode) {
        if (cardSheetOpen) {
            cardSheetOpen = false
        } else {
            selectionMode = false
            selectedRange = null
        }
    }

    fun toggleLineSelection(idx: Int, maxCount: Int) {
        view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
        val cur = selectedRange
        selectedRange = when {
            cur == null -> idx..idx
            idx in cur -> {
                when {
                    cur.first == cur.last -> null
                    idx == cur.first -> (cur.first + 1)..cur.last
                    idx == cur.last -> cur.first..(cur.last - 1)
                    else -> idx..idx
                }
            }
            idx == cur.first - 1 && cur.count() < 4 -> idx..cur.last
            idx == cur.last + 1 && cur.count() < 4 -> cur.first..idx
            idx >= cur.first && idx - cur.first < 4 -> cur.first..idx
            idx < cur.first && cur.last - idx < 4 -> idx..cur.last
            else -> {
                onShowToast("Select up to 4 consecutive lines")
                idx..idx.coerceAtMost(maxCount - 1)
            }
        }
    }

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
    val plainLineItems = remember(lyricsState.plainLyrics) {
        lyricsState.plainLyrics?.lineSequence()?.map { it.trim() }?.filter { it.isNotEmpty() }?.toList().orEmpty()
    }
    val selectableCount = if (lines.isNotEmpty()) lines.size else plainLineItems.size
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

    LaunchedEffect(activeIdx, userScrolling, selectionMode) {
        if (!userScrolling && !selectionMode && activeIdx >= 0 && activeIdx < lines.size) {
            listState.animateScrollToItem(
                index = (activeIdx - 2).coerceAtLeast(0),
                scrollOffset = 0
            )
        }
    }

    Box(modifier = Modifier.fillMaxSize()) {
        FluidMeshBackground(
            artworkUrl = track?.artworkUrl,
            active = !cardSheetOpen,
            motionEnabled = motionEnabled
        )

        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
        ) {
            // Compact Top Bar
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
                            .size(42.dp)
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

                if (selectableCount > 0) {
                    HeaderIconChip(
                        iconRes = SonoraIcons.ShareNetwork,
                        contentDescription = "Create Lyric Card",
                        active = selectionMode,
                        onClick = {
                            if (selectionMode) {
                                selectionMode = false
                                selectedRange = null
                            } else {
                                selectionMode = true
                                userScrolling = true
                                selectedRange = if (lines.isNotEmpty() && activeIdx in lines.indices) {
                                    activeIdx..activeIdx
                                } else 0..0
                            }
                        }
                    )
                    Spacer(Modifier.width(6.dp))
                }
                HeaderGlassChip(
                    label = "Tr",
                    active = lyricsState.translateEnabled,
                    onClick = onToggleTranslate
                )
                Spacer(Modifier.width(6.dp))
                HeaderGlassChip(
                    label = "Aa",
                    active = lyricsState.pronunciationEnabled,
                    onClick = onTogglePronunciation
                )
                Spacer(Modifier.width(6.dp))
                HeaderGlassChip(
                    label = "±",
                    active = showOffsetStrip || lyricsState.offsetMs != 0L,
                    onClick = { showOffsetStrip = !showOffsetStrip }
                )
                Spacer(Modifier.width(8.dp))
                Box(
                    modifier = Modifier
                        .size(38.dp)
                        .specularGlass(CircleShape)
                        .clickable {
                            if (selectionMode) {
                                selectionMode = false
                                selectedRange = null
                            } else {
                                onClose()
                            }
                        },
                    contentAlignment = Alignment.Center
                ) {
                    PhIcon(SonoraIcons.Close, "Close Lyrics", tint = Color.White, size = 18.dp)
                }
            }

            if (showOffsetStrip) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 20.dp, vertical = 4.dp)
                        .specularGlass(RoundedCornerShape(10.dp))
                        .padding(horizontal = 12.dp, vertical = 7.dp),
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
                            verticalArrangement = Arrangement.spacedBy(20.dp),
                            modifier = Modifier.fillMaxSize()
                        ) {
                            if (activeIdx == -1 && (lines.firstOrNull()?.timeMs ?: 0L) > 5_000L) {
                                item(key = "intro_dots") { InterludeDots() }
                            }
                            itemsIndexed(lines, key = { idx, l -> "${l.timeMs}_$idx" }) { idx, line ->
                                val isActive = idx == activeIdx
                                val isSelected = selectedRange?.contains(idx) == true
                                val distance = if (activeIdx < 0) 2 else abs(idx - activeIdx)
                                val targetAlpha = when {
                                    selectionMode -> if (isSelected) 1f else 0.45f
                                    userScrolling -> if (isActive) 1f else 0.72f
                                    isActive -> 1f
                                    distance == 1 -> 0.34f
                                    distance == 2 -> 0.24f
                                    else -> 0.18f
                                }
                                val animatedAlpha by animateFloatAsState(targetAlpha, tween(220), label = "lyric_alpha")
                                val lineEndMs = if (line.endTimeMs > line.timeMs) {
                                    line.endTimeMs
                                } else {
                                    lines.getOrNull(idx + 1)?.timeMs ?: (line.timeMs + 3_600L)
                                }
                                val nextStartMs = lines.getOrNull(idx + 1)?.timeMs ?: lineEndMs
                                val interludeGapMs = (nextStartMs - lineEndMs).coerceAtLeast(0L)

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
                                        .then(
                                            if (isSelected) {
                                                Modifier
                                                    .clip(RoundedCornerShape(14.dp))
                                                    .background(Color.White.copy(alpha = 0.08f))
                                                    .border(1.5.dp, colors.accent, RoundedCornerShape(14.dp))
                                                    .padding(horizontal = 12.dp, vertical = 8.dp)
                                            } else {
                                                Modifier
                                            }
                                        )
                                        .combinedClickable(
                                            onClick = {
                                                if (selectionMode) {
                                                    toggleLineSelection(idx, lines.size)
                                                } else {
                                                    view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                                                    onSeek((line.timeMs - lyricsState.offsetMs).coerceAtLeast(0L))
                                                }
                                            },
                                            onLongClick = {
                                                view.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
                                                selectionMode = true
                                                userScrolling = true
                                                selectedRange = idx..idx
                                            }
                                        )
                                ) {
                                    if (isActive && !selectionMode) {
                                        WordLitActiveLine(
                                            line = line,
                                            lineEndMs = lineEndMs,
                                            currentMs = effectiveMs
                                        )
                                    } else {
                                        Text(
                                            text = line.text,
                                            style = MaterialTheme.typography.headlineSmall.copy(
                                                fontSize = 27.sp,
                                                lineHeight = 35.sp,
                                                fontWeight = FontWeight.Bold,
                                                letterSpacing = (-0.5).sp
                                            ),
                                            color = Color.White
                                        )
                                    }

                                    if (!pronText.isNullOrBlank()) {
                                        Spacer(Modifier.height(5.dp))
                                        Text(
                                            text = pronText,
                                            style = MaterialTheme.typography.bodyMedium.copy(fontSize = 15.sp),
                                            color = Color.White.copy(alpha = if (isActive) 0.80f else 0.56f)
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
                                            color = Color.White.copy(alpha = if (isActive) 0.78f else 0.52f)
                                        )
                                    }
                                    if (isActive && !selectionMode && interludeGapMs > 5_000L && effectiveMs >= lineEndMs - 200L) {
                                        Spacer(Modifier.height(14.dp))
                                        InterludeDots()
                                    }
                                }
                            }
                        }
                    }
                    plainLineItems.isNotEmpty() -> {
                        LazyColumn(
                            contentPadding = PaddingValues(horizontal = 24.dp, vertical = 48.dp),
                            verticalArrangement = Arrangement.spacedBy(12.dp),
                            modifier = Modifier.fillMaxSize()
                        ) {
                            itemsIndexed(plainLineItems, key = { idx, _ -> "plain_$idx" }) { idx, textLine ->
                                val isSelected = selectedRange?.contains(idx) == true
                                Text(
                                    text = textLine,
                                    style = MaterialTheme.typography.titleLarge.copy(
                                        fontSize = 22.sp,
                                        lineHeight = 32.sp
                                    ),
                                    color = Color.White.copy(alpha = if (!selectionMode || isSelected) 0.90f else 0.42f),
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .then(
                                            if (isSelected) {
                                                Modifier
                                                    .clip(RoundedCornerShape(12.dp))
                                                    .background(Color.White.copy(alpha = 0.08f))
                                                    .border(1.5.dp, colors.accent, RoundedCornerShape(12.dp))
                                                    .padding(horizontal = 12.dp, vertical = 6.dp)
                                            } else Modifier
                                        )
                                        .combinedClickable(
                                            onClick = {
                                                if (selectionMode) toggleLineSelection(idx, plainLineItems.size)
                                            },
                                            onLongClick = {
                                                view.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
                                                selectionMode = true
                                                selectedRange = idx..idx
                                            }
                                        )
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
                                    .specularGlass(RoundedCornerShape(10.dp))
                                    .clickable(onClick = onRefresh)
                                    .padding(horizontal = 16.dp, vertical = 10.dp)
                            ) {
                                Text("Retry Search", style = MaterialTheme.typography.labelLarge, color = Color.White)
                            }
                        }
                    }
                }
            }

            if (selectionMode) {
                val chosenCount = selectedRange?.count() ?: 0
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 20.dp, vertical = 12.dp)
                        .specularGlass(RoundedCornerShape(16.dp))
                        .padding(horizontal = 14.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(
                        text = "$chosenCount/4 lines selected",
                        style = MaterialTheme.typography.labelLarge.tabular,
                        color = Color.White
                    )
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Text(
                            text = "Cancel",
                            style = MaterialTheme.typography.labelLarge,
                            color = Color.White.copy(alpha = 0.72f),
                            modifier = Modifier
                                .clickable {
                                    selectionMode = false
                                    selectedRange = null
                                }
                                .padding(horizontal = 6.dp, vertical = 4.dp)
                        )
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(12.dp))
                                .background(if (chosenCount in 1..4) colors.accent else Color.White.copy(alpha = 0.16f))
                                .clickable(enabled = chosenCount in 1..4 && track != null) {
                                    cardSheetOpen = true
                                }
                                .padding(horizontal = 16.dp, vertical = 9.dp)
                        ) {
                            Text(
                                text = "Create Card",
                                style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.Bold),
                                color = Color.White
                            )
                        }
                    }
                }
            } else {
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

    if (cardSheetOpen && track != null && selectedRange != null) {
        val range = selectedRange!!
        val selectedTexts = if (lines.isNotEmpty()) {
            range.mapNotNull { i -> lines.getOrNull(i)?.text?.takeIf { it.isNotBlank() } }
        } else {
            range.mapNotNull { i -> plainLineItems.getOrNull(i)?.takeIf { it.isNotBlank() } }
        }
        if (selectedTexts.isNotEmpty()) {
            LyricCardSheet(
                track = track,
                selectedLines = selectedTexts.take(4),
                onDismiss = { cardSheetOpen = false },
                onShowToast = onShowToast
            )
        }
    }
}

@Composable
private fun HeaderIconChip(
    iconRes: Int,
    contentDescription: String,
    active: Boolean,
    onClick: () -> Unit
) {
    Box(
        modifier = Modifier
            .size(34.dp)
            .specularGlass(RoundedCornerShape(10.dp))
            .background(if (active) Color.White.copy(alpha = 0.22f) else Color.Transparent, RoundedCornerShape(10.dp))
            .clickable(onClick = onClick),
        contentAlignment = Alignment.Center
    ) {
        PhIcon(
            resId = iconRes,
            contentDescription = contentDescription,
            tint = if (active) Color.White else Color.White.copy(alpha = 0.78f),
            size = 17.dp
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun WordLitActiveLine(
    line: SyncedLyricLine,
    lineEndMs: Long,
    currentMs: Long
) {
    val liftPx = with(LocalDensity.current) { (-2).dp.toPx() }
    val baseStyle = MaterialTheme.typography.headlineSmall.copy(
        fontSize = 27.sp,
        lineHeight = 35.sp,
        fontWeight = FontWeight.Bold,
        letterSpacing = (-0.5).sp
    )
    val glowShadow = Shadow(
        color = Color.White.copy(alpha = 0.38f),
        offset = Offset.Zero,
        blurRadius = 18f
    )

    val words = line.words
    if (words.isEmpty()) {
        val dur = (lineEndMs - line.timeMs).coerceAtLeast(600L)
        val p = ((currentMs - line.timeMs).toFloat() / dur.toFloat()).coerceIn(0f, 1f)
        Text(
            text = line.text,
            style = baseStyle.copy(
                shadow = glowShadow,
                brush = Brush.horizontalGradient(
                    0f to Color.White,
                    p.coerceAtLeast(0.01f) to Color.White,
                    (p + 0.14f).coerceAtMost(1f) to Color.White.copy(alpha = 0.34f),
                    1f to Color.White.copy(alpha = 0.34f)
                )
            ),
            modifier = Modifier.graphicsLayer { translationY = liftPx }
        )
        return
    }

    FlowRow(
        horizontalArrangement = Arrangement.spacedBy(7.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp),
        modifier = Modifier.fillMaxWidth()
    ) {
        words.forEach { w ->
            val wordSpan = (w.endMs - w.startMs).coerceAtLeast(1L).toFloat()
            val wp = ((currentMs - w.startMs).toFloat() / wordSpan).coerceIn(0f, 1f)
            val isSinging = wp in 0.01f..0.99f
            val isDone = wp >= 1f

            when {
                isDone -> Text(
                    text = w.text,
                    style = baseStyle.copy(shadow = glowShadow),
                    color = Color.White,
                    modifier = Modifier.graphicsLayer { translationY = liftPx }
                )
                isSinging -> Text(
                    text = w.text,
                    style = baseStyle.copy(
                        shadow = glowShadow,
                        brush = Brush.horizontalGradient(
                            0f to Color.White,
                            wp.coerceAtLeast(0.02f) to Color.White,
                            (wp + 0.24f).coerceAtMost(1f) to Color.White.copy(alpha = 0.34f),
                            1f to Color.White.copy(alpha = 0.34f)
                        )
                    ),
                    modifier = Modifier.graphicsLayer { translationY = liftPx * wp }
                )
                else -> Text(
                    text = w.text,
                    style = baseStyle,
                    color = Color.White.copy(alpha = 0.34f)
                )
            }
        }
    }
}

@Composable
private fun InterludeDots() {
    val transition = rememberInfiniteTransition(label = "interlude_dots")
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        repeat(3) { idx ->
            val alpha by transition.animateFloat(
                initialValue = 0.24f,
                targetValue = 0.96f,
                animationSpec = infiniteRepeatable(
                    animation = tween(720, delayMillis = idx * 200),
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
private fun HeaderGlassChip(
    label: String,
    active: Boolean,
    onClick: () -> Unit
) {
    Box(
        modifier = Modifier
            .height(34.dp)
            .specularGlass(RoundedCornerShape(10.dp))
            .background(if (active) Color.White.copy(alpha = 0.20f) else Color.Transparent, RoundedCornerShape(10.dp))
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
