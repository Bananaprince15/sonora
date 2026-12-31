package app.sonora.desktop.ui.components

import android.view.HapticFeedbackConstants
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.basicMarquee
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.sonora.desktop.SyncedLyricLine
import app.sonora.desktop.data.NativeTrackItem
import app.sonora.desktop.ui.icons.PhIcon
import app.sonora.desktop.ui.icons.SonoraIcons
import app.sonora.desktop.ui.theme.GroupedSurface
import app.sonora.desktop.ui.theme.LocalSonoraColors
import app.sonora.desktop.ui.theme.SecondarySurface
import app.sonora.desktop.ui.theme.tabular
import app.sonora.desktop.viewmodel.AudioVersionCandidate
import app.sonora.desktop.viewmodel.LyricsUiState
import app.sonora.desktop.viewmodel.PlaybackUiState
import app.sonora.desktop.viewmodel.PlaylistUiSummary
import app.sonora.desktop.viewmodel.SonoraRepeatMode
import coil.compose.AsyncImage
import coil.request.ImageRequest
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

/**
 * Full-screen gesture-driven Now Playing sheet with Live Fluid Mesh background,
 * breathing 1000×1000 hero artwork, inline word-synced lyric preview, expanding
 * Canvas scrubber (leaf state collector), bare tactile transport, and 4 bottom utility icons.
 */
@Composable
fun NowPlayingSheet(
    state: PlaybackUiState,
    positionMsFlow: StateFlow<Long>,
    lyricsState: LyricsUiState,
    playlists: List<PlaylistUiSummary>,
    motionEnabled: Boolean,
    overlayActive: Boolean,
    onDismiss: () -> Unit,
    onPlayPause: () -> Unit,
    onSkipNext: () -> Unit,
    onSkipPrevious: () -> Unit,
    onSeek: (Long) -> Unit,
    onSeekByDelta: (Long) -> Unit,
    onToggleShuffle: () -> Unit,
    onCycleRepeat: () -> Unit,
    onToggleLike: (NativeTrackItem) -> Unit,
    onTogglePin: (NativeTrackItem) -> Unit,
    onAddToQueue: (NativeTrackItem) -> Unit,
    onDownload: (NativeTrackItem) -> Unit,
    onAddToPlaylist: (String, NativeTrackItem) -> Unit,
    onGoToAlbum: ((String) -> Unit)?,
    onOpenLyrics: () -> Unit,
    onOpenEqualizer: () -> Unit,
    onOpenQueue: () -> Unit,
    onSetSleepTimerMinutes: (Int) -> Unit,
    onRequestAudioVersions: (NativeTrackItem) -> Unit,
    onSelectAudioVersion: (AudioVersionCandidate) -> Unit,
    onClearAudioVersions: () -> Unit,
    onSendToFriend: ((NativeTrackItem) -> Unit)? = null
) {
    val context = LocalContext.current
    val view = LocalView.current
    val scope = rememberCoroutineScope()
    val colors = LocalSonoraColors.current
    val track = state.currentTrack ?: state.lastPlayedTrack

    val density = LocalDensity.current
    val screenHeightPx = with(density) { LocalConfiguration.current.screenHeightDp.dp.toPx() }
    val dragOffsetY = remember { Animatable(screenHeightPx * 0.28f) }

    LaunchedEffect(Unit) {
        dragOffsetY.animateTo(
            targetValue = 0f,
            animationSpec = spring(dampingRatio = 0.88f, stiffness = Spring.StiffnessMediumLow)
        )
    }

    var menuOpen by remember { mutableStateOf(false) }
    var sleepSheetOpen by remember { mutableStateOf(false) }
    var versionPickerOpen by remember { mutableStateOf(false) }
    var specDialogOpen by remember { mutableStateOf(false) }
    var seekFlashLabel by remember { mutableStateOf<String?>(null) }
    var seekFlashIsLeft by remember { mutableStateOf(false) }

    val palette = rememberArtworkPalette(track?.artworkUrl)
    val dominantArtColor = palette.firstOrNull() ?: Color(0xFF1F2B47)

    val artScale by animateFloatAsState(
        targetValue = if (state.isPlaying) 1.0f else 0.85f,
        animationSpec = spring(dampingRatio = Spring.DampingRatioLowBouncy, stiffness = Spring.StiffnessMediumLow),
        label = "hero_art_scale"
    )
    var heartPopKey by remember { mutableIntStateOf(0) }
    val heartScale = remember { Animatable(1f) }
    LaunchedEffect(heartPopKey) {
        if (heartPopKey > 0) {
            heartScale.snapTo(0.82f)
            heartScale.animateTo(1.22f, spring(dampingRatio = 0.45f, stiffness = Spring.StiffnessMedium))
            heartScale.animateTo(1f, spring(dampingRatio = 0.65f, stiffness = Spring.StiffnessMediumLow))
        }
    }

    LaunchedEffect(seekFlashLabel) {
        if (seekFlashLabel != null) {
            delay(650L)
            seekFlashLabel = null
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .offset { IntOffset(0, dragOffsetY.value.roundToInt().coerceAtLeast(0)) }
            .pointerInput(Unit) {
                val velocityTracker = VelocityTracker()
                detectVerticalDragGestures(
                    onDragStart = { velocityTracker.resetTracking() },
                    onVerticalDrag = { change, dragAmount ->
                        if (!overlayActive && (dragAmount > 0f || dragOffsetY.value > 0f)) {
                            change.consume()
                            velocityTracker.addPosition(change.uptimeMillis, change.position)
                            scope.launch {
                                dragOffsetY.snapTo((dragOffsetY.value + dragAmount).coerceAtLeast(0f))
                            }
                        }
                    },
                    onDragEnd = {
                        val velY = velocityTracker.calculateVelocity().y
                        if (dragOffsetY.value > screenHeightPx * 0.22f || velY > 900f) {
                            scope.launch {
                                dragOffsetY.animateTo(screenHeightPx, tween(210))
                                onDismiss()
                            }
                        } else {
                            scope.launch {
                                dragOffsetY.animateTo(
                                    0f,
                                    spring(dampingRatio = 0.85f, stiffness = Spring.StiffnessMedium)
                                )
                            }
                        }
                    },
                    onDragCancel = {
                        scope.launch { dragOffsetY.animateTo(0f, spring(stiffness = Spring.StiffnessMedium)) }
                    }
                )
            }
    ) {
        FluidMeshBackground(
            artworkUrl = track?.artworkUrl,
            active = !overlayActive,
            motionEnabled = motionEnabled,
            paletteOverride = palette
        )

        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .padding(horizontal = 24.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            // Grabber
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable(
                        interactionSource = remember { MutableInteractionSource() },
                        indication = null
                    ) { onDismiss() }
                    .padding(top = 10.dp, bottom = 14.dp),
                contentAlignment = Alignment.Center
            ) {
                Box(
                    modifier = Modifier
                        .size(width = 36.dp, height = 4.dp)
                        .clip(RoundedCornerShape(2.dp))
                        .background(Color.White.copy(alpha = 0.36f))
                )
            }

            if (track == null) {
                Spacer(Modifier.weight(1f))
                Text("Nothing playing yet", style = MaterialTheme.typography.titleMedium, color = Color.White.copy(alpha = 0.7f))
                Spacer(Modifier.weight(1f))
            } else {
                Spacer(Modifier.weight(0.45f))

                // Hero Artwork with breathing play/pause scale & edge double-tap ±10s seek
                Box(
                    modifier = Modifier
                        .fillMaxWidth(0.92f)
                        .aspectRatio(1f)
                        .graphicsLayer {
                            scaleX = artScale
                            scaleY = artScale
                            shadowElevation = if (state.isPlaying) 48f else 18f
                            ambientShadowColor = dominantArtColor.copy(alpha = 0.65f)
                            spotShadowColor = dominantArtColor.copy(alpha = 0.78f)
                            shape = RoundedCornerShape(16.dp)
                            clip = false
                        }
                        .clip(RoundedCornerShape(16.dp))
                        .background(SecondarySurface)
                        .border(0.5.dp, Color.White.copy(alpha = 0.16f), RoundedCornerShape(16.dp))
                        .pointerInput(track.canonicalId) {
                            detectTapGestures(
                                onDoubleTap = { offset ->
                                    if (offset.x < size.width * 0.42f) {
                                        view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                                        onSeekByDelta(-10_000L)
                                        seekFlashIsLeft = true
                                        seekFlashLabel = "-10s"
                                    } else if (offset.x > size.width * 0.58f) {
                                        view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                                        onSeekByDelta(10_000L)
                                        seekFlashIsLeft = false
                                        seekFlashLabel = "+10s"
                                    }
                                }
                            )
                        },
                    contentAlignment = Alignment.Center
                ) {
                    if (track.artworkUrl != null) {
                        AsyncImage(
                            model = ImageRequest.Builder(context)
                                .data(track.artworkUrl)
                                .size(1000)
                                .crossfade(true)
                                .build(),
                            contentDescription = track.title,
                            contentScale = ContentScale.Crop,
                            modifier = Modifier.fillMaxSize()
                        )
                    } else {
                        PhIcon(SonoraIcons.MusicNote, null, tint = Color.White.copy(alpha = 0.35f), size = 64.dp)
                    }

                    // Diagonal whisper-soft glass sheen
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .background(
                                Brush.linearGradient(
                                    0f to Color.White.copy(alpha = 0.08f),
                                    0.45f to Color.Transparent,
                                    1f to Color.Black.copy(alpha = 0.10f)
                                )
                            )
                    )

                    androidx.compose.animation.AnimatedVisibility(
                        visible = seekFlashLabel != null,
                        enter = fadeIn(tween(120)),
                        exit = fadeOut(tween(260)),
                        modifier = Modifier
                            .align(if (seekFlashIsLeft) Alignment.CenterStart else Alignment.CenterEnd)
                            .padding(horizontal = 18.dp)
                    ) {
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(10.dp))
                                .background(Color.Black.copy(alpha = 0.56f))
                                .padding(horizontal = 12.dp, vertical = 7.dp)
                        ) {
                            Text(
                                text = seekFlashLabel.orEmpty(),
                                style = MaterialTheme.typography.titleSmall.tabular,
                                color = Color.White
                            )
                        }
                    }
                }

                Spacer(Modifier.weight(0.65f))

                // Borderless Metadata Row
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = track.title,
                            style = MaterialTheme.typography.titleLarge.copy(
                                fontSize = 22.sp,
                                fontWeight = FontWeight.Bold,
                                letterSpacing = (-0.5).sp
                            ),
                            color = Color.White,
                            maxLines = 1,
                            modifier = Modifier.basicMarquee()
                        )
                        Spacer(Modifier.height(2.dp))
                        Text(
                            text = track.artist,
                            style = MaterialTheme.typography.bodyLarge.copy(fontSize = 17.sp),
                            color = Color.White.copy(alpha = 0.68f),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                    Spacer(Modifier.width(8.dp))
                    IconButton(
                        onClick = {
                            heartPopKey++
                            view.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP)
                            onToggleLike(track)
                        },
                        modifier = Modifier.size(38.dp)
                    ) {
                        PhIcon(
                            resId = if (state.isLiked) SonoraIcons.HeartFill else SonoraIcons.Heart,
                            contentDescription = "Like",
                            tint = if (state.isLiked) colors.accent else Color.White.copy(alpha = 0.85f),
                            size = 24.dp,
                            modifier = Modifier.scale(heartScale.value)
                        )
                    }
                    IconButton(
                        onClick = { menuOpen = true },
                        modifier = Modifier.size(38.dp)
                    ) {
                        PhIcon(
                            SonoraIcons.DotsThree,
                            contentDescription = "More actions",
                            tint = Color.White.copy(alpha = 0.88f),
                            size = 24.dp
                        )
                    }
                }

                Spacer(Modifier.height(14.dp))

                // Inline Synced Lyric Preview (leaf collector, zero border/box)
                InlineSyncedLyricLeaf(
                    lines = lyricsState.lines,
                    offsetMs = lyricsState.offsetMs,
                    positionMsFlow = positionMsFlow,
                    onClick = onOpenLyrics,
                    modifier = Modifier.fillMaxWidth()
                )

                Spacer(Modifier.height(18.dp))

                // Expanding Apple Scrubber (leaf collector) + single centered spec tag
                NowPlayingScrubberLeaf(
                    positionMsFlow = positionMsFlow,
                    durationMs = state.durationMs.coerceAtLeast(track.durationMs),
                    audioFormatSpec = state.audioFormatSpec,
                    onSeek = onSeek,
                    onSpecClick = { specDialogOpen = true }
                )

                Spacer(Modifier.height(22.dp))

                // Bare Transport Row
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    TransportIconButton(
                        iconRes = SonoraIcons.Shuffle,
                        contentDescription = "Shuffle",
                        tint = if (state.shuffleEnabled) Color.White else Color.White.copy(alpha = 0.45f),
                        iconSize = 20.dp,
                        showActiveDot = state.shuffleEnabled,
                        onClick = onToggleShuffle
                    )
                    TransportIconButton(
                        iconRes = SonoraIcons.SkipBackFill,
                        contentDescription = "Previous",
                        tint = Color.White,
                        iconSize = 30.dp,
                        onClick = onSkipPrevious
                    )
                    TransportIconButton(
                        iconRes = if (state.isPlaying) SonoraIcons.PauseFill else SonoraIcons.PlayFill,
                        contentDescription = if (state.isPlaying) "Pause" else "Play",
                        tint = Color.White,
                        iconSize = 44.dp,
                        hitSize = 64.dp,
                        onClick = onPlayPause
                    )
                    TransportIconButton(
                        iconRes = SonoraIcons.SkipForwardFill,
                        contentDescription = "Next",
                        tint = Color.White,
                        iconSize = 30.dp,
                        onClick = onSkipNext
                    )
                    TransportIconButton(
                        iconRes = if (state.repeatMode == SonoraRepeatMode.ONE) SonoraIcons.RepeatOnce else SonoraIcons.Repeat,
                        contentDescription = "Repeat",
                        tint = if (state.repeatMode != SonoraRepeatMode.OFF) Color.White else Color.White.copy(alpha = 0.45f),
                        iconSize = 20.dp,
                        showActiveDot = state.repeatMode != SonoraRepeatMode.OFF,
                        onClick = onCycleRepeat
                    )
                }

                Spacer(Modifier.weight(0.55f))

                // Quiet Bottom 4-Icon Utility Row
                BottomUtilityRow(
                    sleepTimerEndAtMs = state.sleepTimerEndAtMs,
                    sleepTimerEndOfTrack = state.sleepTimerEndOfTrack,
                    eqActive = state.eqState.enabled,
                    onLyrics = onOpenLyrics,
                    onEqualizer = onOpenEqualizer,
                    onSleepTimer = { sleepSheetOpen = true },
                    onQueue = onOpenQueue
                )

                Spacer(Modifier.height(14.dp))
            }
        }
    }

    if (menuOpen && track != null) {
        TrackActionSheet(
            track = track,
            isLiked = state.isLiked,
            isPinned = track.canonicalId in state.pinnedIds,
            playlists = playlists,
            onDismiss = { menuOpen = false },
            onPlayNext = { /* already playing */ },
            onAddToQueue = { onAddToQueue(track) },
            onToggleLike = { onToggleLike(track) },
            onTogglePin = { onTogglePin(track) },
            onDownload = { onDownload(track) },
            onAddToPlaylist = { plId -> onAddToPlaylist(plId, track) },
            onGoToAlbum = track.collectionId?.takeIf { it.isNotBlank() }?.let { cid ->
                { onDismiss(); onGoToAlbum?.invoke(cid) }
            },
            onSwitchAudioVersion = {
                versionPickerOpen = true
                onRequestAudioVersions(track)
            },
            onSendToFriend = onSendToFriend?.let { send -> { send(track) } }
        )
    }

    if (sleepSheetOpen) {
        SleepTimerSheet(
            sleepTimerEndAtMs = state.sleepTimerEndAtMs,
            sleepTimerEndOfTrack = state.sleepTimerEndOfTrack,
            onSelectMinutes = { mins ->
                onSetSleepTimerMinutes(mins)
                sleepSheetOpen = false
            },
            onDismiss = { sleepSheetOpen = false }
        )
    }

    if (versionPickerOpen && track != null) {
        AudioVersionPickerDialog(
            trackTitle = track.title,
            loading = state.loadingAudioVersions,
            candidates = state.audioVersionCandidates,
            onSelect = { candidate ->
                versionPickerOpen = false
                onSelectAudioVersion(candidate)
            },
            onDismiss = {
                versionPickerOpen = false
                onClearAudioVersions()
            }
        )
    }

    if (specDialogOpen && track != null) {
        AlertDialog(
            onDismissRequest = { specDialogOpen = false },
            containerColor = GroupedSurface,
            title = { Text("Audio Stream Details", color = Color.White) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(
                        text = state.audioFormatSpec?.uppercase() ?: "OPUS · 48 KHZ",
                        style = MaterialTheme.typography.titleSmall.tabular,
                        color = colors.accent
                    )
                    Text("Source: ${track.sourceType.uppercase()}", style = MaterialTheme.typography.bodySmall)
                    Text("Output: ${state.eqState.activeRouteLabel}", style = MaterialTheme.typography.bodySmall)
                    Text(
                        "EQ: ${state.activeEqPreset} (${if (state.limiterActive) "Limiter Active" else "Limiter Ready"})",
                        style = MaterialTheme.typography.bodySmall
                    )
                }
            },
            confirmButton = {
                TextButton(onClick = { specDialogOpen = false }) {
                    Text("Close", color = colors.accent)
                }
            }
        )
    }
}

@Composable
private fun InlineSyncedLyricLeaf(
    lines: List<SyncedLyricLine>,
    offsetMs: Long,
    positionMsFlow: StateFlow<Long>,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val posMs by positionMsFlow.collectAsState()
    val effectiveMs = posMs + offsetMs
    val activeIdx = remember(lines, effectiveMs) {
        if (lines.isEmpty()) -1
        else {
            var idx = -1
            for (i in lines.indices) {
                if (lines[i].timeMs <= effectiveMs) idx = i else break
            }
            idx.coerceAtLeast(0)
        }
    }
    val currentLine = lines.getOrNull(activeIdx)
    val nextStart = lines.getOrNull(activeIdx + 1)?.timeMs ?: ((currentLine?.timeMs ?: 0L) + 3500L)
    val progress = if (currentLine != null && nextStart > currentLine.timeMs) {
        ((effectiveMs - currentLine.timeMs).toFloat() / (nextStart - currentLine.timeMs).toFloat()).coerceIn(0f, 1f)
    } else 0f

    Box(
        modifier = modifier
            .height(24.dp)
            .clickable(onClick = onClick),
        contentAlignment = Alignment.CenterStart
    ) {
        if (currentLine != null) {
            AnimatedContent(
                targetState = currentLine.text,
                transitionSpec = { fadeIn(tween(180)) togetherWith fadeOut(tween(140)) },
                label = "inline_lyric"
            ) { lineText ->
                Text(
                    text = lineText,
                    style = MaterialTheme.typography.bodyMedium.copy(
                        fontSize = 15.5.sp,
                        fontWeight = FontWeight.Medium,
                        brush = Brush.horizontalGradient(
                            0f to Color.White,
                            progress.coerceAtLeast(0.01f) to Color.White,
                            (progress + 0.08f).coerceAtMost(1f) to Color.White.copy(alpha = 0.36f),
                            1f to Color.White.copy(alpha = 0.36f)
                        )
                    ),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
        } else {
            Text(
                text = "Synced Lyrics",
                style = MaterialTheme.typography.bodyMedium.copy(fontSize = 15.sp),
                color = Color.White.copy(alpha = 0.38f)
            )
        }
    }
}

@Composable
private fun NowPlayingScrubberLeaf(
    positionMsFlow: StateFlow<Long>,
    durationMs: Long,
    audioFormatSpec: String?,
    onSeek: (Long) -> Unit,
    onSpecClick: () -> Unit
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
        label = "scrubber_height"
    )

    Column(modifier = Modifier.fillMaxWidth()) {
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
                            if (bucket != lastBucket && (bucket == 0 || bucket == 20)) {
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
                val fillW = (size.width * fraction).coerceIn(0f, size.width)
                if (fillW > 0f) {
                    drawRoundRect(
                        color = Color.White.copy(alpha = if (dragging) 0.98f else 0.90f),
                        topLeft = Offset.Zero,
                        size = Size(fillW, size.height),
                        cornerRadius = CornerRadius(r, r)
                    )
                }
            }
        }

        Spacer(Modifier.height(6.dp))

        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Text(
                text = formatDurationMs(shownPos).ifEmpty { "0:00" },
                style = MaterialTheme.typography.labelMedium.tabular.copy(fontSize = 12.sp),
                color = Color.White.copy(alpha = 0.54f)
            )
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .background(Color.White.copy(alpha = 0.08f))
                    .clickable(onClick = onSpecClick)
                    .padding(horizontal = 8.dp, vertical = 2.dp)
            ) {
                Text(
                    text = (audioFormatSpec?.takeIf { it.isNotBlank() } ?: "OPUS · 48 kHz").uppercase(),
                    style = MaterialTheme.typography.labelSmall.copy(
                        fontSize = 10.sp,
                        letterSpacing = 0.4.sp
                    ),
                    color = Color.White.copy(alpha = 0.56f),
                    maxLines = 1
                )
            }
            Text(
                text = if (durationMs > 0L) "-${formatDurationMs(remaining)}" else "0:00",
                style = MaterialTheme.typography.labelMedium.tabular.copy(fontSize = 12.sp),
                color = Color.White.copy(alpha = 0.54f)
            )
        }
    }
}

@Composable
private fun TransportIconButton(
    iconRes: Int,
    contentDescription: String,
    tint: Color,
    iconSize: Dp,
    hitSize: Dp = 48.dp,
    showActiveDot: Boolean = false,
    onClick: () -> Unit
) {
    val view = LocalView.current
    val interactionSource = remember { MutableInteractionSource() }
    val pressed by interactionSource.collectIsPressedAsState()
    val scale by animateFloatAsState(
        targetValue = if (pressed) 0.86f else 1f,
        animationSpec = spring(dampingRatio = 0.55f, stiffness = Spring.StiffnessHigh),
        label = "transport_press"
    )

    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        modifier = Modifier
            .size(hitSize)
            .clip(RoundedCornerShape(12.dp))
            .background(if (pressed) Color.White.copy(alpha = 0.14f) else Color.Transparent)
            .clickable(
                interactionSource = interactionSource,
                indication = null,
                onClick = {
                    view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                    onClick()
                }
            ),
        verticalArrangement = Arrangement.Center
    ) {
        PhIcon(
            resId = iconRes,
            contentDescription = contentDescription,
            tint = tint,
            size = iconSize,
            modifier = Modifier.scale(scale)
        )
        if (showActiveDot) {
            Spacer(Modifier.height(4.dp))
            Box(
                modifier = Modifier
                    .size(4.dp)
                    .clip(CircleShape)
                    .background(Color.White)
            )
        }
    }
}

@Composable
private fun BottomUtilityRow(
    sleepTimerEndAtMs: Long,
    sleepTimerEndOfTrack: Boolean,
    eqActive: Boolean,
    onLyrics: () -> Unit,
    onEqualizer: () -> Unit,
    onSleepTimer: () -> Unit,
    onQueue: () -> Unit
) {
    var nowMs by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(sleepTimerEndAtMs) {
        if (sleepTimerEndAtMs > 0L) {
            while (true) {
                nowMs = System.currentTimeMillis()
                if (nowMs >= sleepTimerEndAtMs) break
                delay(15_000L)
            }
        }
    }
    val sleepMinutesLeft = if (sleepTimerEndAtMs > nowMs) {
        (((sleepTimerEndAtMs - nowMs) + 59_999L) / 60_000L).toInt()
    } else 0
    val sleepBadge = when {
        sleepTimerEndOfTrack -> "EOT"
        sleepMinutesLeft > 0 -> "${sleepMinutesLeft}m"
        else -> null
    }

    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceEvenly,
        verticalAlignment = Alignment.CenterVertically
    ) {
        UtilityIcon(SonoraIcons.Quotes, "Synced Lyrics", active = false, onClick = onLyrics)
        UtilityIcon(SonoraIcons.Sliders, "Equalizer", active = eqActive, onClick = onEqualizer)
        Row(
            modifier = Modifier
                .clip(RoundedCornerShape(10.dp))
                .background(if (sleepBadge != null) Color.White.copy(alpha = 0.16f) else Color.Transparent)
                .clickable(onClick = onSleepTimer)
                .padding(horizontal = 10.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            PhIcon(
                SonoraIcons.Timer,
                "Sleep Timer",
                tint = if (sleepBadge != null) Color.White else Color.White.copy(alpha = 0.62f),
                size = 21.dp
            )
            if (sleepBadge != null) {
                Spacer(Modifier.width(5.dp))
                Text(
                    text = sleepBadge,
                    style = MaterialTheme.typography.labelSmall.tabular,
                    color = Color.White
                )
            }
        }
        UtilityIcon(SonoraIcons.Queue, "Queue", active = false, onClick = onQueue)
    }
}

@Composable
private fun UtilityIcon(
    iconRes: Int,
    label: String,
    active: Boolean,
    onClick: () -> Unit
) {
    Box(
        modifier = Modifier
            .clip(RoundedCornerShape(10.dp))
            .background(if (active) Color.White.copy(alpha = 0.16f) else Color.Transparent)
            .clickable(onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 8.dp),
        contentAlignment = Alignment.Center
    ) {
        PhIcon(
            iconRes,
            label,
            tint = if (active) Color.White else Color.White.copy(alpha = 0.62f),
            size = 21.dp
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SleepTimerSheet(
    sleepTimerEndAtMs: Long,
    sleepTimerEndOfTrack: Boolean,
    onSelectMinutes: (Int) -> Unit,
    onDismiss: () -> Unit
) {
    val colors = LocalSonoraColors.current
    val armed = sleepTimerEndOfTrack || sleepTimerEndAtMs > System.currentTimeMillis()
    val options = listOf(
        15 to "15 minutes",
        30 to "30 minutes",
        45 to "45 minutes",
        60 to "1 hour",
        -1 to "End of current track"
    )

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = GroupedSurface,
        contentColor = Color.White
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(horizontal = 22.dp, vertical = 8.dp)
        ) {
            Text("Sleep Timer", style = MaterialTheme.typography.titleMedium)
            Text(
                "Fades volume smoothly over the final 8 seconds.",
                style = MaterialTheme.typography.bodySmall,
                color = colors.textMuted
            )
            Spacer(Modifier.height(12.dp))
            HorizontalDivider(color = colors.divider)
            options.forEach { (mins, label) ->
                val isSelected = (mins == -1 && sleepTimerEndOfTrack)
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { onSelectMinutes(mins) }
                        .padding(vertical = 14.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = label,
                        style = MaterialTheme.typography.bodyLarge,
                        color = if (isSelected) colors.accent else Color.White,
                        modifier = Modifier.weight(1f)
                    )
                    if (isSelected) {
                        PhIcon(SonoraIcons.Check, null, tint = colors.accent, size = 18.dp)
                    }
                }
            }
            if (armed) {
                HorizontalDivider(color = colors.divider)
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { onSelectMinutes(0) }
                        .padding(vertical = 14.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = "Turn Off Timer",
                        style = MaterialTheme.typography.bodyLarge,
                        color = colors.danger
                    )
                }
            }
            Spacer(Modifier.height(10.dp))
        }
    }
}

@Composable
private fun AudioVersionPickerDialog(
    trackTitle: String,
    loading: Boolean,
    candidates: List<AudioVersionCandidate>,
    onSelect: (AudioVersionCandidate) -> Unit,
    onDismiss: () -> Unit
) {
    val colors = LocalSonoraColors.current
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = GroupedSurface,
        title = { Text("Switch Audio Version", color = Color.White, style = MaterialTheme.typography.titleMedium) },
        text = {
            if (loading) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(vertical = 20.dp),
                    horizontalArrangement = Arrangement.Center,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    CircularProgressIndicator(color = colors.accent, modifier = Modifier.size(22.dp), strokeWidth = 2.dp)
                    Spacer(Modifier.width(12.dp))
                    Text("Searching alternate uploads...", style = MaterialTheme.typography.bodySmall)
                }
            } else if (candidates.isEmpty()) {
                Text("No alternate versions found for \"$trackTitle\".", style = MaterialTheme.typography.bodySmall)
            } else {
                LazyColumn(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(280.dp)
                ) {
                    items(candidates, key = { it.videoId }) { item ->
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable { onSelect(item) }
                                .padding(vertical = 10.dp)
                        ) {
                            Text(item.title, style = MaterialTheme.typography.bodyMedium, color = Color.White, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            Spacer(Modifier.height(2.dp))
                            Text(
                                "${item.channel} · ${formatDurationMs(item.durationMs)}",
                                style = MaterialTheme.typography.labelSmall.tabular,
                                color = colors.textMuted,
                                maxLines = 1
                            )
                        }
                        HorizontalDivider(color = colors.divider)
                    }
                }
            }
        },
        confirmButton = {
            TextButton(onClick = onDismiss) {
                Text("Cancel", color = colors.textSecondary)
            }
        }
    )
}
