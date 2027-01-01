package app.sonora.desktop.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import app.sonora.desktop.ui.icons.PhIcon
import app.sonora.desktop.ui.icons.SonoraIcons
import app.sonora.desktop.ui.theme.LocalSonoraColors
import app.sonora.desktop.ui.theme.SecondarySurface
import coil.compose.AsyncImage
import coil.request.ImageRequest

/**
 * Native Compose 2x2 playlist artwork collage (falls back to single cover when
 * a custom artworkUrl is set or fewer than 4 distinct track covers exist).
 */
@Composable
fun PlaylistCollageArt(
    customArtworkUrl: String?,
    collageUrls: List<String>,
    contentDescription: String?,
    modifier: Modifier = Modifier,
    shape: Shape = RoundedCornerShape(12.dp),
    iconSize: Dp = 24.dp
) {
    val colors = LocalSonoraColors.current
    val context = LocalContext.current

    Box(
        modifier = modifier
            .clip(shape)
            .background(SecondarySurface),
        contentAlignment = Alignment.Center
    ) {
        when {
            !customArtworkUrl.isNullOrBlank() -> {
                val tier = if (iconSize >= 36.dp) app.sonora.desktop.ArtworkTier.HERO else app.sonora.desktop.ArtworkTier.CARD
                val url = app.sonora.desktop.ArtworkUrlUpgrader.upgrade(customArtworkUrl, tier) ?: customArtworkUrl
                AsyncImage(
                    model = ImageRequest.Builder(context)
                        .data(url)
                        .size(if (iconSize >= 36.dp) coil.size.Size.ORIGINAL else coil.size.Size(360, 360))
                        .crossfade(true)
                        .build(),
                    contentDescription = contentDescription,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize()
                )
            }
            collageUrls.size >= 4 -> {
                Column(modifier = Modifier.fillMaxSize()) {
                    Row(modifier = Modifier.weight(1f)) {
                        CollageTile(collageUrls[0], Modifier.weight(1f).fillMaxHeight())
                        CollageTile(collageUrls[1], Modifier.weight(1f).fillMaxHeight())
                    }
                    Row(modifier = Modifier.weight(1f)) {
                        CollageTile(collageUrls[2], Modifier.weight(1f).fillMaxHeight())
                        CollageTile(collageUrls[3], Modifier.weight(1f).fillMaxHeight())
                    }
                }
            }
            collageUrls.isNotEmpty() -> {
                val tier = if (iconSize >= 36.dp) app.sonora.desktop.ArtworkTier.HERO else app.sonora.desktop.ArtworkTier.CARD
                val url = app.sonora.desktop.ArtworkUrlUpgrader.upgrade(collageUrls.first(), tier) ?: collageUrls.first()
                AsyncImage(
                    model = ImageRequest.Builder(context)
                        .data(url)
                        .size(if (iconSize >= 36.dp) coil.size.Size.ORIGINAL else coil.size.Size(360, 360))
                        .crossfade(true)
                        .build(),
                    contentDescription = contentDescription,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize()
                )
            }
            else -> {
                PhIcon(
                    resId = SonoraIcons.MusicNote,
                    contentDescription = null,
                    tint = colors.textMuted,
                    size = iconSize
                )
            }
        }
    }
}

@Composable
private fun CollageTile(url: String, modifier: Modifier) {
    val context = LocalContext.current
    AsyncImage(
        model = ImageRequest.Builder(context)
            .data(url)
            .size(180)
            .crossfade(true)
            .build(),
        contentDescription = null,
        contentScale = ContentScale.Crop,
        modifier = modifier
    )
}
