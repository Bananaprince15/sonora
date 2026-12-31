package app.sonora.desktop.ui.theme

import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color

val OledBlack = Color(0xFF000000)
val GroupedSurface = Color(0xFF141416)
val SecondarySurface = Color(0xFF1C1C1E)
val GlassFillObsidian = Color(0xD9161619)
val HairlineDivider = Color(0x0FFFFFFF) // White @ 6%
val TextPrimary = Color(0xFFFFFFFF)
val TextSecondary = Color(0xB3FFFFFF) // 70%
val TextMuted = Color(0x80FFFFFF) // 50%

val AccentCoral = Color(0xFFFF4F5E)
val AccentBlue = Color(0xFF0A84FF)

val ActionPlayNext = Color(0xFF0A84FF)
val ActionQueue = Color(0xFF30D158)
val DangerRed = Color(0xFFFF453A)

enum class AccentOption(val key: String, val label: String, val color: Color) {
    CORAL("coral", "Coral Red", AccentCoral),
    BLUE("blue", "Apple Blue", AccentBlue);

    companion object {
        fun fromKey(key: String?): AccentOption =
            entries.firstOrNull { it.key.equals(key, ignoreCase = true) } ?: CORAL
    }
}

@Immutable
data class SonoraColors(
    val background: Color = OledBlack,
    val surface: Color = GroupedSurface,
    val surfaceSecondary: Color = SecondarySurface,
    val divider: Color = HairlineDivider,
    val textPrimary: Color = TextPrimary,
    val textSecondary: Color = TextSecondary,
    val textMuted: Color = TextMuted,
    val accent: Color = AccentCoral,
    val playNext: Color = ActionPlayNext,
    val queueGreen: Color = ActionQueue,
    val danger: Color = DangerRed
)

val LocalSonoraColors = staticCompositionLocalOf { SonoraColors() }
