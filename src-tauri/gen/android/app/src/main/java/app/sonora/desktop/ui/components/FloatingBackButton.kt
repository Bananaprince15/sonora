package app.sonora.desktop.ui.components

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.unit.dp
import app.sonora.desktop.ui.icons.PhIcon
import app.sonora.desktop.ui.icons.SonoraIcons
import app.sonora.desktop.ui.theme.GlassFillObsidian
import app.sonora.desktop.ui.theme.LocalSonoraColors
import app.sonora.desktop.ui.theme.specularGlass

/** Top clearance required beneath status bar so the 44dp floating back button never overlaps titles. */
val DETAIL_TOP_CLEARANCE = 68.dp

@Composable
fun FloatingBackButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    fillColor: Color = GlassFillObsidian
) {
    val colors = LocalSonoraColors.current
    val haptic = LocalHapticFeedback.current
    Box(
        modifier = modifier
            .statusBarsPadding()
            .padding(start = 16.dp, top = 12.dp)
            .size(44.dp)
            .specularGlass(CircleShape, fillColor = fillColor)
            .clickable {
                haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                onClick()
            },
        contentAlignment = Alignment.Center
    ) {
        PhIcon(
            resId = SonoraIcons.ChevronLeft,
            contentDescription = "Back",
            tint = colors.textPrimary,
            size = 20.dp
        )
    }
}
