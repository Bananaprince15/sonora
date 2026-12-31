package app.sonora.desktop.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember

@Composable
fun SonoraTheme(
    accent: AccentOption = AccentOption.CORAL,
    content: @Composable () -> Unit
) {
    val sonoraColors = remember(accent) {
        SonoraColors(accent = accent.color)
    }
    val colorScheme = remember(accent) {
        darkColorScheme(
            primary = accent.color,
            onPrimary = TextPrimary,
            secondary = SecondarySurface,
            onSecondary = TextPrimary,
            background = OledBlack,
            onBackground = TextPrimary,
            surface = GroupedSurface,
            onSurface = TextPrimary,
            surfaceVariant = SecondarySurface,
            onSurfaceVariant = TextSecondary,
            outline = HairlineDivider,
            error = DangerRed,
            onError = TextPrimary
        )
    }

    CompositionLocalProvider(LocalSonoraColors provides sonoraColors) {
        MaterialTheme(
            colorScheme = colorScheme,
            typography = SonoraTypography,
            content = content
        )
    }
}
