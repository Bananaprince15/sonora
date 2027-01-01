package app.sonora.desktop.ui.theme

import android.content.Context
import android.provider.Settings
import androidx.compose.animation.AnimatedVisibilityScope
import androidx.compose.animation.BoundsTransform
import androidx.compose.animation.ExperimentalSharedTransitionApi
import androidx.compose.animation.SharedTransitionScope
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.unit.dp

/** Reads Android's system reduced-motion setting (`ANIMATOR_DURATION_SCALE == 0f`). */
fun isSystemReducedMotion(context: Context): Boolean = runCatching {
    Settings.Global.getFloat(
        context.contentResolver,
        Settings.Global.ANIMATOR_DURATION_SCALE,
        1f
    ) == 0f
}.getOrDefault(false)

@OptIn(ExperimentalSharedTransitionApi::class)
val LocalSharedTransitionScope = compositionLocalOf<SharedTransitionScope?> { null }

val LocalAnimatedVisibilityScope = compositionLocalOf<AnimatedVisibilityScope?> { null }

val LocalReducedMotion = compositionLocalOf { false }

/**
 * Shared-element / shared-bounds artwork modifier that degrades gracefully to a no-op
 * when reduced motion is enabled or when rendered outside a `SharedTransitionLayout`.
 */
@OptIn(ExperimentalSharedTransitionApi::class)
@Composable
fun Modifier.sonoraSharedArtwork(
    key: String,
    shape: Shape = RoundedCornerShape(12.dp),
    useBounds: Boolean = false
): Modifier {
    if (LocalReducedMotion.current) return this
    val sharedScope = LocalSharedTransitionScope.current ?: return this
    val animScope = LocalAnimatedVisibilityScope.current ?: return this
    val boundsTransform = BoundsTransform { _, _ ->
        spring(dampingRatio = 0.86f, stiffness = Spring.StiffnessMediumLow)
    }
    return with(sharedScope) {
        val state = rememberSharedContentState(key = key)
        if (useBounds) {
            this@sonoraSharedArtwork.sharedBounds(
                sharedContentState = state,
                animatedVisibilityScope = animScope,
                boundsTransform = boundsTransform,
                clipInOverlayDuringTransition = OverlayClip(shape)
            )
        } else {
            this@sonoraSharedArtwork.sharedElement(
                sharedContentState = state,
                animatedVisibilityScope = animScope,
                boundsTransform = boundsTransform,
                clipInOverlayDuringTransition = OverlayClip(shape)
            )
        }
    }
}
