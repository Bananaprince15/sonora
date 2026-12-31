package app.sonora.desktop.ui.theme

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

private val SpecularRimBrush = Brush.verticalGradient(
    0.0f to Color.White.copy(alpha = 0.24f),
    0.48f to Color.White.copy(alpha = 0.04f),
    1.0f to Color.White.copy(alpha = 0.12f)
)

/**
 * 120fps specular obsidian glass rim strictly for floating chrome
 * (floating bottom bar, circular search/home/back buttons).
 * Uses zero GPU blur readback so scrolling beneath stays locked at 120fps.
 */
fun Modifier.specularGlass(
    shape: Shape = CircleShape,
    fillColor: Color = GlassFillObsidian,
    elevation: Dp = 10.dp
): Modifier = this
    .shadow(
        elevation = elevation,
        shape = shape,
        ambientColor = Color.Black.copy(alpha = 0.65f),
        spotColor = Color.Black.copy(alpha = 0.65f)
    )
    .clip(shape)
    .background(color = fillColor, shape = shape)
    .border(width = 1.dp, brush = SpecularRimBrush, shape = shape)
