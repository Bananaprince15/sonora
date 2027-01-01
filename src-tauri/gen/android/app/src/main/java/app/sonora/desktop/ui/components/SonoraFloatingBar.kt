package app.sonora.desktop.ui.components

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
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
import app.sonora.desktop.ui.icons.PhIcon
import app.sonora.desktop.ui.icons.SonoraIcons
import app.sonora.desktop.ArtworkTier
import app.sonora.desktop.ArtworkUrlUpgrader
import app.sonora.desktop.ui.theme.FigtreeFontFamily
import app.sonora.desktop.ui.theme.LocalSonoraColors
import app.sonora.desktop.ui.theme.SecondarySurface
import app.sonora.desktop.ui.theme.sonoraSharedArtwork
import app.sonora.desktop.ui.theme.specularGlass
import app.sonora.desktop.viewmodel.PlaybackUiState
import coil.compose.AsyncImage
import coil.request.ImageRequest

/**
 * Single-row floating spatial bottom chrome:
 * [ Home (56dp) ]  [  Pill Mini-Player (weight 1f x 56dp)  ]  [ Search (56dp) ]
 */
@Composable
fun SonoraFloatingBar(
    playbackState: PlaybackUiState,
    isOnHome: Boolean,
    isOnSearch: Boolean,
    onHomeClick: () -> Unit,
    onSearchClick: () -> Unit,
    onMiniPlayerClick: () -> Unit,
    onPlayPauseClick: () -> Unit,
    onSkipNext: () -> Unit,
    onSkipPrevious: () -> Unit,
    modifier: Modifier = Modifier
) {
    val colors = LocalSonoraColors.current
    val haptic = LocalHapticFeedback.current
    val context = LocalContext.current

    val displayTrack = playbackState.currentTrack ?: playbackState.lastPlayedTrack
    var dragOffsetX by remember { mutableFloatStateOf(0f) }
    val animatedOffsetX by animateFloatAsState(
        targetValue = dragOffsetX,
        animationSpec = spring(dampingRatio = 0.78f, stiffness = 460f),
        label = "mini_swipe_x"
    )
    var dragOffsetY by remember { mutableFloatStateOf(0f) }

    Box(
        modifier = modifier
            .fillMaxWidth()
            .background(
                Brush.verticalGradient(
                    0.0f to Color.Transparent,
                    0.55f to Color.Black.copy(alpha = 0.78f),
                    1.0f to Color.Black.copy(alpha = 0.96f)
                )
            )
            .navigationBarsPadding()
            .padding(start = 16.dp, end = 16.dp, bottom = 12.dp, top = 16.dp)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(58.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            // 1. Left Circular Glass Home Button (56dp)
            Box(
                modifier = Modifier
                    .size(56.dp)
                    .specularGlass(CircleShape)
                    .clickable(onClick = {
                        haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                        onHomeClick()
                    }),
                contentAlignment = Alignment.Center
            ) {
                PhIcon(
                    resId = if (isOnHome) SonoraIcons.HomeFill else SonoraIcons.Home,
                    contentDescription = "Home",
                    tint = if (isOnHome) colors.accent else colors.textPrimary,
                    size = 22.dp
                )
            }

            // 2. Center Floating Pill Mini-Player (weight 1f x 56dp)
            Box(
                modifier = Modifier
                    .weight(1f)
                    .height(56.dp)
                    .specularGlass(CircleShape)
                    .clickable(onClick = onMiniPlayerClick)
                    .pointerInput(displayTrack?.canonicalId) {
                        detectHorizontalDragGestures(
                            onDragEnd = {
                                if (dragOffsetX < -96f) {
                                    haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                    onSkipNext()
                                } else if (dragOffsetX > 96f) {
                                    haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                    onSkipPrevious()
                                }
                                dragOffsetX = 0f
                            },
                            onDragCancel = { dragOffsetX = 0f },
                            onHorizontalDrag = { _, dragAmount ->
                                dragOffsetX = (dragOffsetX + dragAmount * 0.65f).coerceIn(-160f, 160f)
                            }
                        )
                    }
                    .pointerInput(displayTrack?.canonicalId) {
                        detectVerticalDragGestures(
                            onDragEnd = {
                                if (dragOffsetY < -52f) {
                                    onMiniPlayerClick()
                                }
                                dragOffsetY = 0f
                            },
                            onDragCancel = { dragOffsetY = 0f },
                            onVerticalDrag = { _, dragAmount ->
                                if (dragAmount < 0f) dragOffsetY += dragAmount
                            }
                        )
                    },
                contentAlignment = Alignment.CenterStart
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(start = 7.dp, end = 6.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    // Circular 42dp Coil Artwork with shared bounds continuity into Now Playing hero
                    val miniArtUrl = remember(displayTrack?.artworkUrl) {
                        ArtworkUrlUpgrader.upgrade(
                            displayTrack?.artworkUrl,
                            ArtworkTier.THUMB
                        )
                    }
                    Box(
                        modifier = Modifier
                            .size(42.dp)
                            .then(
                                if (displayTrack != null) {
                                    Modifier.sonoraSharedArtwork(
                                        key = "mini-art-${displayTrack.canonicalId}",
                                        shape = CircleShape,
                                        useBounds = true
                                    )
                                } else Modifier
                            )
                            .clip(CircleShape)
                            .background(SecondarySurface),
                        contentAlignment = Alignment.Center
                    ) {
                        if (miniArtUrl != null) {
                            AsyncImage(
                                model = ImageRequest.Builder(context)
                                    .data(miniArtUrl)
                                    .size(200)
                                    .crossfade(true)
                                    .build(),
                                contentDescription = displayTrack?.title,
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

                    // Single crisp bold Figtree title with right horizontal fade mask
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .padding(horizontal = 12.dp)
                            .graphicsLayer { translationX = animatedOffsetX }
                            .graphicsLayer(compositingStrategy = CompositingStrategy.Offscreen)
                            .drawWithContent {
                                drawContent()
                                drawRect(
                                    brush = Brush.horizontalGradient(
                                        0.0f to Color.Black,
                                        0.84f to Color.Black,
                                        1.0f to Color.Transparent
                                    ),
                                    blendMode = BlendMode.DstIn
                                )
                            }
                    ) {
                        Text(
                            text = displayTrack?.title ?: "Sonora",
                            style = MaterialTheme.typography.bodyLarge.copy(
                                fontFamily = FigtreeFontFamily,
                                fontWeight = FontWeight.Bold,
                                fontSize = 15.sp,
                                color = if (displayTrack != null) colors.textPrimary else colors.textSecondary
                            ),
                            maxLines = 1,
                            softWrap = false,
                            overflow = TextOverflow.Clip
                        )
                    }

                    // Bare 22dp Play/Pause button (14dp effective visual end margin)
                    IconButton(
                        onClick = {
                            haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                            onPlayPauseClick()
                        },
                        modifier = Modifier
                            .padding(end = 2.dp)
                            .size(40.dp)
                    ) {
                        if (playbackState.isBuffering && playbackState.currentTrack != null) {
                            CircularProgressIndicator(
                                strokeWidth = 2.dp,
                                color = colors.textPrimary,
                                modifier = Modifier.size(18.dp)
                            )
                        } else {
                            PhIcon(
                                resId = if (playbackState.isPlaying) SonoraIcons.PauseFill else SonoraIcons.PlayFill,
                                contentDescription = if (playbackState.isPlaying) "Pause" else "Play",
                                tint = colors.textPrimary,
                                size = 22.dp
                            )
                        }
                    }
                }
            }

            // 3. Right Circular Glass Search Button (56dp)
            Box(
                modifier = Modifier
                    .size(56.dp)
                    .specularGlass(CircleShape)
                    .clickable(onClick = {
                        haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                        onSearchClick()
                    }),
                contentAlignment = Alignment.Center
            ) {
                PhIcon(
                    resId = if (isOnSearch) SonoraIcons.SearchFill else SonoraIcons.Search,
                    contentDescription = "Search",
                    tint = if (isOnSearch) colors.accent else colors.textPrimary,
                    size = 22.dp
                )
            }
        }
    }
}
