package app.sonora.desktop.ui.screens

import android.view.HapticFeedbackConstants
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.basicMarquee
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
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
import app.sonora.desktop.AudioVersionOption
import app.sonora.desktop.SponsorSkipEvent
import app.sonora.desktop.data.NativeTrackItem
import app.sonora.desktop.ui.components.AudioRouteIndicator
import app.sonora.desktop.ui.components.AudioVersionSheet
import app.sonora.desktop.ui.components.ExpandingScrubber
import app.sonora.desktop.ui.components.FluidMeshBackground
import app.sonora.desktop.ui.components.HeroArtworkImage
import app.sonora.desktop.ui.components.InlineSyncedLyric
import app.sonora.desktop.ui.components.TrackActionSheet
import app.sonora.desktop.ui.components.VolumeControlBar
import app.sonora.desktop.ui.components.formatDurationMs
import app.sonora.desktop.ui.components.rememberArtworkPalette
import app.sonora.desktop.ui.icons.PhIcon
import app.sonora.desktop.ui.icons.SonoraIcons
import app.sonora.desktop.ui.theme.GroupedSurface
import app.sonora.desktop.ui.theme.LocalSonoraColors
import app.sonora.desktop.ui.theme.SecondarySurface
import app.sonora.desktop.ui.theme.sonoraSharedArtwork
import app.sonora.desktop.ui.theme.specularGlass
import app.sonora.desktop.ui.theme.tabular
import app.sonora.desktop.viewmodel.LyricsUiState
import app.sonora.desktop.viewmodel.PlaybackUiState
import app.sonora.desktop.viewmodel.PlaylistUiSummary
import app.sonora.desktop.viewmodel.SonoraRepeatMode
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import coil.compose.AsyncImage
import coil.request.ImageRequest
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

/**
 * Flagship edge-to-edge full-screen Now Playing player.
 * Collects `positionMsFlow` strictly inside isolated `InlineSyncedLyric` and `ExpandingScrubber`
 * leaf composables so static controls perform 0 recompositions per frame while audio plays.
 */
@Composable
fun NowPlayingScreen(
    state: PlaybackUiState,
    positionMsFlow: StateFlow<Long>,
    sponsorSkipEvents: SharedFlow<SponsorSkipEvent>,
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
    onUndoSponsorSkip: (SponsorSkipEvent) -> Unit,
    onToggleShuffle: () -> Unit,
    onCycleRepeat: () -> Unit,
    onToggleLike: (NativeTrackItem) -> Unit,
    onTogglePin: (NativeTrackItem) -> Unit,
    onAddToQueue: (NativeTrackItem) -> Unit,
    onDownload: (NativeTrackItem) -> Unit,
    onAddToPlaylist: (String, NativeTrackItem) -> Unit,
    onGoToAlbum: ((String) -> Unit)?,
    onGoToArtist: ((artistName: String, knownTrackTitle: String?) -> Unit)? = null,
    onOpenFocusMixer: (() -> Unit)? = null,
    onOpenLyrics: () -> Unit,
    onOpenEqualizer: () -> Unit,
    onOpenQueue: () -> Unit,
    onSetSleepTimerMinutes: (Int) -> Unit,
    onRequestAudioVersions: (NativeTrackItem) -> Unit,
    onSelectAudioVersion: (NativeTrackItem, AudioVersionOption) -> Unit,
    onResetAudioVersion: (NativeTrackItem) -> Unit,
    onClearAudioVersions: () -> Unit,
    onSendToFriend: ((NativeTrackItem) -> Unit)? = null,
    onShare: ((NativeTrackItem) -> Unit)? = null
) {
    val context = LocalContext.current
    val view = LocalView.current
    val scope = rememberCoroutineScope()
    val colors = LocalSonoraColors.current
    val track = state.currentTrack ?: state.lastPlayedTrack

    val density = LocalDensity.current
    val screenHeightPx = with(density) { LocalConfiguration.current.screenHeightDp.dp.toPx() }
    val dragOffsetY = remember { Animatable(screenHeightPx * 0.20f) }

    LaunchedEffect(Unit) {
        dragOffsetY.animateTo(
            targetValue = 0f,
            animationSpec = spring(dampingRatio = 0.88f, stiffness = Spring.StiffnessMediumLow)
        )
    }

    BackHandler(enabled = !overlayActive) {
        scope.launch {
            dragOffsetY.animateTo(screenHeightPx, tween(200))
            onDismiss()
        }
    }

    var menuOpen by remember { mutableStateOf(false) }
    var sleepSheetOpen by remember { mutableStateOf(false) }
    var versionPickerOpen by remember { mutableStateOf(false) }
    var specDialogOpen by remember { mutableStateOf(false) }
    var seekFlashLabel by remember { mutableStateOf<String?>(null) }
    var seekFlashIsLeft by remember { mutableStateOf(false) }
    var centerLikeFlash by remember { mutableStateOf(false) }
    var activeSponsorToast by remember { mutableStateOf<SponsorSkipEvent?>(null) }
    val artDragX = remember { Animatable(0f) }
    val swipeThresholdPx = with(density) { 72.dp.toPx() }

    LaunchedEffect(sponsorSkipEvents) {
        sponsorSkipEvents.collect { evt ->
            activeSponsorToast = evt
        }
    }
    LaunchedEffect(activeSponsorToast) {
        if (activeSponsorToast != null) {
            delay(2_500L)
            activeSponsorToast = null
        }
    }
    LaunchedEffect(centerLikeFlash) {
        if (centerLikeFlash) {
            delay(650L)
            centerLikeFlash = false
        }
    }

    val palette = rememberArtworkPalette(track?.artworkUrl)
    val dominantArtColor = palette.firstOrNull() ?: Color(0xFF1F2B47)
    val hasLyricsAvailable = lyricsState.lines.isNotEmpty() || !lyricsState.plainLyrics.isNullOrBlank()

    val artScale by animateFloatAsState(
        targetValue = if (state.isPlaying) 1.0f else 0.86f,
        animationSpec = spring(dampingRatio = Spring.DampingRatioLowBouncy, stiffness = Spring.StiffnessMediumLow),
        label = "np_art_scale"
    )
    var heartPopKey by remember { mutableIntStateOf(0) }
    val heartScale = remember { Animatable(1f) }
    LaunchedEffect(heartPopKey) {
        if (heartPopKey > 0) {
            heartScale.snapTo(0.80f)
            heartScale.animateTo(1.24f, spring(dampingRatio = 0.44f, stiffness = Spring.StiffnessMedium))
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
            .pointerInput(overlayActive) {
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
                        if (dragOffsetY.value > screenHeightPx * 0.20f || velY > 850f) {
                            scope.launch {
                                dragOffsetY.animateTo(screenHeightPx, tween(210))
                                onDismiss()
                            }
                        } else {
                            scope.launch {
                                dragOffsetY.animateTo(0f, spring(dampingRatio = 0.85f, stiffness = Spring.StiffnessMedium))
                            }
                        }
                    },
                    onDragCancel = {
                        scope.launch { dragOffsetY.animateTo(0f, spring(stiffness = Spring.StiffnessMedium)) }
                    }
                )
            }
    ) {
        // Full-bleed Fluid Mesh behind status bar AND navigation bar
        FluidMeshBackground(
            artworkUrl = track?.artworkUrl,
            active = !overlayActive,
            motionEnabled = motionEnabled,
            paletteOverride = palette
        )

        // Subtle artwork top ambient melt into the live Fluid Mesh
        if (track?.artworkUrl != null) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(220.dp)
                    .background(
                        Brush.verticalGradient(
                            0f to dominantArtColor.copy(alpha = 0.36f),
                            1f to Color.Transparent
                        )
                    )
            )
        }

        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .padding(horizontal = 24.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            // Grabber cleanly at statusBarsPadding() + 8.dp
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable(
                        interactionSource = remember { MutableInteractionSource() },
                        indication = null
                    ) { onDismiss() }
                    .padding(top = 8.dp, bottom = 14.dp),
                contentAlignment = Alignment.Center
            ) {
                Box(
                    modifier = Modifier
                        .size(width = 36.dp, height = 4.dp)
                        .clip(CircleShape)
                        .background(Color.White.copy(alpha = 0.35f))
                )
            }

            if (track == null) {
                Spacer(Modifier.weight(1f))
                Text("Nothing playing yet", style = MaterialTheme.typography.titleMedium, color = Color.White.copy(alpha = 0.7f))
                Spacer(Modifier.weight(1f))
            } else {
                Spacer(Modifier.weight(0.45f))

                // Generous 88% width hero artwork with shared bounds, swipe-to-skip, and 25/50/25 double-tap zones
                Box(
                    modifier = Modifier
                        .fillMaxWidth(0.88f)
                        .aspectRatio(1f)
                        .sonoraSharedArtwork(
                            key = "mini-art-${track.canonicalId}",
                            shape = RoundedCornerShape(18.dp),
                            useBounds = true
                        )
                        .graphicsLayer {
                            translationX = artDragX.value
                            rotationZ = (artDragX.value / (swipeThresholdPx * 2f)).coerceIn(-1f, 1f) * 4f
                            scaleX = artScale
                            scaleY = artScale
                            shadowElevation = if (state.isPlaying) 52f else 20f
                            ambientShadowColor = dominantArtColor.copy(alpha = 0.68f)
                            spotShadowColor = dominantArtColor.copy(alpha = 0.80f)
                            shape = RoundedCornerShape(18.dp)
                            clip = false
                        }
                        .clip(RoundedCornerShape(18.dp))
                        .background(SecondarySurface)
                        .border(0.5.dp, Color.White.copy(alpha = 0.16f), RoundedCornerShape(18.dp))
                        .pointerInput(track.canonicalId) {
                            val velTracker = VelocityTracker()
                            detectHorizontalDragGestures(
                                onDragStart = { velTracker.resetTracking() },
                                onHorizontalDrag = { change, dragAmount ->
                                    change.consume()
                                    velTracker.addPosition(change.uptimeMillis, change.position)
                                    scope.launch {
                                        artDragX.snapTo((artDragX.value + dragAmount * 0.78f).coerceIn(-swipeThresholdPx * 2f, swipeThresholdPx * 2f))
                                    }
                                },
                                onDragEnd = {
                                    val vx = velTracker.calculateVelocity().x
                                    val dx = artDragX.value
                                    when {
                                        dx < -swipeThresholdPx || vx < -900f -> {
                                            view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                                            onSkipNext()
                                        }
                                        dx > swipeThresholdPx || vx > 900f -> {
                                            view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                                            onSkipPrevious()
                                        }
                                    }
                                    scope.launch {
                                        artDragX.animateTo(0f, spring(dampingRatio = 0.78f, stiffness = Spring.StiffnessMediumLow))
                                    }
                                },
                                onDragCancel = {
                                    scope.launch {
                                        artDragX.animateTo(0f, spring(dampingRatio = 0.8f, stiffness = Spring.StiffnessMedium))
                                    }
                                }
                            )
                        }
                        .pointerInput(track.canonicalId) {
                            detectTapGestures(
                                onDoubleTap = { offset ->
                                    when {
                                        offset.x < size.width * 0.25f -> {
                                            view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                                            onSeekByDelta(-10_000L)
                                            seekFlashIsLeft = true
                                            seekFlashLabel = "-10s"
                                        }
                                        offset.x > size.width * 0.75f -> {
                                            view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                                            onSeekByDelta(10_000L)
                                            seekFlashIsLeft = false
                                            seekFlashLabel = "+10s"
                                        }
                                        else -> {
                                            heartPopKey++
                                            centerLikeFlash = true
                                            view.performHapticFeedback(HapticFeedbackConstants.CONFIRM)
                                            onToggleLike(track)
                                        }
                                    }
                                }
                            )
                        },
                    contentAlignment = Alignment.Center
                ) {
                    HeroArtworkImage(
                        rawUrl = track.artworkUrl,
                        contentDescription = track.title,
                        isArtistPortrait = false,
                        placeholderCacheKey = track.artworkUrl,
                        emptyIconSize = 64.dp,
                        modifier = Modifier.fillMaxSize()
                    )

                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .background(
                                Brush.linearGradient(
                                    0f to Color.White.copy(alpha = 0.08f),
                                    0.45f to Color.Transparent,
                                    1f to Color.Black.copy(alpha = 0.12f)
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

                    androidx.compose.animation.AnimatedVisibility(
                        visible = centerLikeFlash,
                        enter = fadeIn(tween(120)),
                        exit = fadeOut(tween(280)),
                        modifier = Modifier.align(Alignment.Center)
                    ) {
                        Box(
                            modifier = Modifier
                                .size(68.dp)
                                .clip(CircleShape)
                                .background(Color.Black.copy(alpha = 0.50f)),
                            contentAlignment = Alignment.Center
                        ) {
                            PhIcon(
                                resId = SonoraIcons.HeartFill,
                                contentDescription = null,
                                tint = if (state.isLiked) colors.accent else Color.White,
                                size = 34.dp
                            )
                        }
                    }
                }

                Spacer(Modifier.weight(0.65f))

                // Clean Metadata Row with two 40dp circular subtle glass icon buttons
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
                            style = MaterialTheme.typography.bodyLarge.copy(fontSize = 16.sp),
                            color = Color.White.copy(alpha = 0.72f),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = if (onGoToArtist != null && track.artist.isNotBlank()) {
                                Modifier.clickable {
                                    onDismiss()
                                    onGoToArtist(track.artist, track.title)
                                }
                            } else Modifier
                        )
                    }
                    Spacer(Modifier.width(10.dp))
                    Box(
                        modifier = Modifier
                            .size(40.dp)
                            .clip(CircleShape)
                            .background(Color.White.copy(alpha = 0.10f))
                            .clickable {
                                heartPopKey++
                                view.performHapticFeedback(HapticFeedbackConstants.CONFIRM)
                                onToggleLike(track)
                            },
                        contentAlignment = Alignment.Center
                    ) {
                        PhIcon(
                            resId = if (state.isLiked) SonoraIcons.HeartFill else SonoraIcons.Heart,
                            contentDescription = "Like",
                            tint = if (state.isLiked) colors.accent else Color.White.copy(alpha = 0.88f),
                            size = 21.dp,
                            modifier = Modifier.scale(heartScale.value)
                        )
                    }
                    Spacer(Modifier.width(8.dp))
                    Box(
                        modifier = Modifier
                            .size(40.dp)
                            .clip(CircleShape)
                            .background(Color.White.copy(alpha = 0.10f))
                            .clickable { menuOpen = true },
                        contentAlignment = Alignment.Center
                    ) {
                        PhIcon(
                            SonoraIcons.DotsThree,
                            contentDescription = "More actions",
                            tint = Color.White.copy(alpha = 0.88f),
                            size = 22.dp
                        )
                    }
                }

                Spacer(Modifier.height(14.dp))

                // Isolated leaf: 60-120fps word-by-word inline synced lyric preview
                InlineSyncedLyric(
                    lines = lyricsState.lines,
                    plainLyrics = lyricsState.plainLyrics,
                    offsetMs = lyricsState.offsetMs,
                    isPlaying = state.isPlaying,
                    active = !overlayActive,
                    positionMsFlow = positionMsFlow,
                    onClick = onOpenLyrics,
                    playbackSpeed = state.playbackSpeed
                )

                Spacer(Modifier.height(6.dp))

                // Isolated leaf: Custom Apple expanding scrubber with fine-scrubbing & lyric preview
                ExpandingScrubber(
                    positionMsFlow = positionMsFlow,
                    durationMs = state.durationMs.coerceAtLeast(track.durationMs),
                    audioFormatSpec = state.audioFormatSpec,
                    onSeek = onSeek,
                    onSpecClick = { specDialogOpen = true },
                    sponsorSegments = state.sponsorSegments,
                    playbackSpeed = state.playbackSpeed,
                    onSpeedClick = onOpenEqualizer,
                    syncedLines = lyricsState.lines,
                    syncOffsetMs = lyricsState.offsetMs
                )

                Spacer(Modifier.height(18.dp))

                // Tactile bare Phosphor transport controls
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    TransportIconButton(
                        iconRes = SonoraIcons.Shuffle,
                        contentDescription = "Shuffle",
                        tint = if (state.shuffleEnabled) Color.White else Color.White.copy(alpha = 0.48f),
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
                        hitSize = 68.dp,
                        circleWash = true,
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
                        tint = if (state.repeatMode != SonoraRepeatMode.OFF) Color.White else Color.White.copy(alpha = 0.48f),
                        iconSize = 20.dp,
                        showActiveDot = state.repeatMode != SonoraRepeatMode.OFF,
                        onClick = onCycleRepeat
                    )
                }

                Spacer(Modifier.height(12.dp))

                // Isolated leaf: Hardware-synced STREAM_MUSIC volume bar
                VolumeControlBar()

                Spacer(Modifier.height(6.dp))

                // Live audio output route indicator + System Media Output Switcher trigger
                AudioRouteIndicator()

                Spacer(Modifier.weight(0.4f))

                // Floating Specular Glass Utility Dock (4 clean Phosphor icons)
                FloatingUtilityDock(
                    lyricsAvailable = hasLyricsAvailable,
                    sleepTimerEndAtMs = state.sleepTimerEndAtMs,
                    sleepTimerEndOfTrack = state.sleepTimerEndOfTrack,
                    eqActive = state.eqState.enabled,
                    onLyrics = onOpenLyrics,
                    onEqualizer = onOpenEqualizer,
                    onSleepTimer = { sleepSheetOpen = true },
                    onQueue = onOpenQueue
                )

                Spacer(Modifier.height(12.dp))
            }
        }

        // Understated 2.5s SponsorBlock skip toast with one-tap Undo
        androidx.compose.animation.AnimatedVisibility(
            visible = activeSponsorToast != null && !overlayActive,
            enter = fadeIn(tween(150)),
            exit = fadeOut(tween(220)),
            modifier = Modifier
                .align(Alignment.TopCenter)
                .statusBarsPadding()
                .padding(top = 34.dp, start = 24.dp, end = 24.dp)
        ) {
            val evt = activeSponsorToast
            if (evt != null) {
                Row(
                    modifier = Modifier
                        .specularGlass(RoundedCornerShape(14.dp))
                        .padding(horizontal = 14.dp, vertical = 9.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Text(
                        text = evt.label,
                        style = MaterialTheme.typography.labelLarge,
                        color = Color.White
                    )
                    Text(
                        text = "Undo",
                        style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.Bold),
                        color = colors.accent,
                        modifier = Modifier.clickable {
                            onUndoSponsorSkip(evt)
                            activeSponsorToast = null
                        }
                    )
                }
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
            onGoToArtist = onGoToArtist?.takeIf { track.artist.isNotBlank() }?.let { open ->
                { onDismiss(); open(track.artist, track.title) }
            },
            onOpenFocusMixer = onOpenFocusMixer,
            onSwitchAudioVersion = {
                versionPickerOpen = true
                onRequestAudioVersions(track)
            },
            onSendToFriend = onSendToFriend?.let { send -> { send(track) } },
            onShare = onShare?.let { share -> { share(track) } }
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
        AudioVersionSheet(
            trackTitle = track.title,
            activeMatchedId = track.matchedVideoId,
            hasSavedOverride = state.activeOverrideExists,
            loading = state.loadingAudioVersions,
            options = state.audioVersionOptions,
            onSelect = { opt ->
                versionPickerOpen = false
                onSelectAudioVersion(track, opt)
            },
            onResetToAuto = {
                versionPickerOpen = false
                onResetAudioVersion(track)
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
private fun TransportIconButton(
    iconRes: Int,
    contentDescription: String,
    tint: Color,
    iconSize: Dp,
    hitSize: Dp = 48.dp,
    circleWash: Boolean = false,
    showActiveDot: Boolean = false,
    onClick: () -> Unit
) {
    val view = LocalView.current
    val interactionSource = remember { MutableInteractionSource() }
    val pressed by interactionSource.collectIsPressedAsState()
    val scale by animateFloatAsState(
        targetValue = if (pressed) 0.86f else 1f,
        animationSpec = spring(dampingRatio = 0.55f, stiffness = Spring.StiffnessHigh),
        label = "np_transport_scale"
    )
    val shape = if (circleWash) CircleShape else RoundedCornerShape(12.dp)

    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        modifier = Modifier
            .size(hitSize)
            .clip(shape)
            .background(
                when {
                    pressed -> Color.White.copy(alpha = 0.16f)
                    circleWash -> Color.White.copy(alpha = 0.08f)
                    else -> Color.Transparent
                }
            )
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
private fun FloatingUtilityDock(
    lyricsAvailable: Boolean,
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
        modifier = Modifier
            .height(54.dp)
            .specularGlass(CircleShape)
            .padding(horizontal = 24.dp),
        horizontalArrangement = Arrangement.spacedBy(20.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        DockIcon(SonoraIcons.Quotes, "Synced Lyrics", active = lyricsAvailable, onClick = onLyrics)
        DockIcon(SonoraIcons.Sliders, "Equalizer", active = eqActive, onClick = onEqualizer)
        Row(
            modifier = Modifier
                .clip(RoundedCornerShape(10.dp))
                .background(if (sleepBadge != null) Color.White.copy(alpha = 0.16f) else Color.Transparent)
                .clickable(onClick = onSleepTimer)
                .padding(horizontal = 8.dp, vertical = 7.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            PhIcon(
                SonoraIcons.Timer,
                "Sleep Timer",
                tint = if (sleepBadge != null) Color.White else Color.White.copy(alpha = 0.65f),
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
        DockIcon(SonoraIcons.Queue, "Queue", active = false, onClick = onQueue)
    }
}

@Composable
private fun DockIcon(
    iconRes: Int,
    label: String,
    active: Boolean,
    onClick: () -> Unit
) {
    Box(
        modifier = Modifier
            .clip(RoundedCornerShape(10.dp))
            .background(if (active) Color.White.copy(alpha = 0.14f) else Color.Transparent)
            .clickable(onClick = onClick)
            .padding(horizontal = 8.dp, vertical = 7.dp),
        contentAlignment = Alignment.Center
    ) {
        PhIcon(
            iconRes,
            label,
            tint = if (active) Color.White else Color.White.copy(alpha = 0.65f),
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
