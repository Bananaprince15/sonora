package app.sonora.desktop.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import app.sonora.desktop.ArtworkTier
import app.sonora.desktop.ArtworkUrlUpgrader
import app.sonora.desktop.ui.icons.PhIcon
import app.sonora.desktop.ui.icons.SonoraIcons
import app.sonora.desktop.ui.theme.GroupedSurface
import app.sonora.desktop.ui.theme.LocalSonoraColors
import coil.compose.AsyncImage
import coil.request.ImageRequest
import coil.size.Size

/**
 * Hero artwork loader that always requests `ArtworkTier.HERO` at `Size.ORIGINAL`
 * (preventing Coil list-thumbnail bleed) and cascades cleanly through fallback URLs
 * when 1400px `mzstatic` or YouTube `maxresdefault.jpg` assets return 404.
 */
@Composable
fun HeroArtworkImage(
    rawUrl: String?,
    contentDescription: String?,
    modifier: Modifier = Modifier,
    isArtistPortrait: Boolean = false,
    fallbackUrl: String? = null,
    placeholderCacheKey: String? = null,
    alignment: Alignment = Alignment.Center,
    contentScale: ContentScale = ContentScale.Crop,
    emptyIconRes: Int = SonoraIcons.MusicNote,
    emptyIconSize: Dp = 44.dp
) {
    val context = LocalContext.current
    val colors = LocalSonoraColors.current

    val candidates = remember(rawUrl, fallbackUrl, isArtistPortrait) {
        val primary = ArtworkUrlUpgrader.upgrade(rawUrl, ArtworkTier.HERO, isArtistPortrait = isArtistPortrait)
        val primaryFallback = ArtworkUrlUpgrader.fallbackHeroUrl(primary)
        val secondary = ArtworkUrlUpgrader.upgrade(fallbackUrl, ArtworkTier.HERO, isArtistPortrait = false)
        listOfNotNull(primary, primaryFallback, secondary, rawUrl?.takeIf { it.isNotBlank() }).distinct()
    }
    var candidateIndex by remember(rawUrl, fallbackUrl, isArtistPortrait) { mutableIntStateOf(0) }
    val currentUrl = candidates.getOrNull(candidateIndex)

    Box(
        modifier = modifier.background(GroupedSurface),
        contentAlignment = Alignment.Center
    ) {
        if (currentUrl != null) {
            AsyncImage(
                model = ImageRequest.Builder(context)
                    .data(currentUrl)
                    .size(Size.ORIGINAL)
                    .crossfade(true)
                    .apply {
                        if (!placeholderCacheKey.isNullOrBlank()) {
                            placeholderMemoryCacheKey(placeholderCacheKey)
                        }
                    }
                    .build(),
                contentDescription = contentDescription,
                contentScale = contentScale,
                alignment = alignment,
                onError = {
                    if (candidateIndex < candidates.lastIndex) {
                        candidateIndex++
                    }
                },
                modifier = Modifier.fillMaxSize()
            )
        } else {
            PhIcon(emptyIconRes, null, tint = colors.textMuted, size = emptyIconSize)
        }
    }
}
