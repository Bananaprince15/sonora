package app.sonora.desktop.ui.components

import android.graphics.Bitmap
import android.graphics.Color as AndroidColor
import android.graphics.drawable.BitmapDrawable
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.core.graphics.ColorUtils
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.palette.graphics.Palette
import coil.imageLoader
import coil.request.ImageRequest
import coil.request.SuccessResult
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.isActive
import kotlinx.coroutines.withContext
import kotlin.math.cos
import kotlin.math.sin

private val DefaultPalette = listOf(
    Color(0xFF1F2B47),
    Color(0xFF121829),
    Color(0xFF33203A),
    Color(0xFF0A101D)
)

/**
 * Boosts saturation (~1.25x) and clamps lightness <= 0.42f so dark emerald covers glow
 * rich teal and warm covers glow deep terracotta without washing out white typography.
 */
private fun enrichAmbientColor(argb: Int): Color {
    val hsl = FloatArray(3)
    ColorUtils.colorToHSL(argb, hsl)
    hsl[1] = (hsl[1] * 1.25f).coerceIn(0.28f, 0.88f)
    hsl[2] = hsl[2].coerceIn(0.14f, 0.42f)
    return Color(ColorUtils.HSLToColor(hsl))
}

@Composable
fun rememberArtworkPalette(artworkUrl: String?): List<Color> {
    val context = LocalContext.current
    var palette by remember { mutableStateOf(DefaultPalette) }

    LaunchedEffect(artworkUrl) {
        if (artworkUrl.isNullOrBlank()) {
            palette = DefaultPalette
            return@LaunchedEffect
        }
        val extracted = withContext(Dispatchers.IO) {
            try {
                val request = ImageRequest.Builder(context)
                    .data(artworkUrl)
                    .size(160)
                    .allowHardware(false)
                    .build()
                val res = context.imageLoader.execute(request)
                val bmp: Bitmap? = (res as? SuccessResult)?.drawable?.let { dr ->
                    (dr as? BitmapDrawable)?.bitmap
                }
                if (bmp == null) return@withContext DefaultPalette
                val p = Palette.from(bmp).maximumColorCount(12).generate()
                val candidates = listOfNotNull(
                    p.vibrantSwatch?.rgb,
                    p.darkVibrantSwatch?.rgb,
                    p.mutedSwatch?.rgb,
                    p.darkMutedSwatch?.rgb,
                    p.dominantSwatch?.rgb
                ).distinct()
                val fallbackArgb = candidates.firstOrNull() ?: DefaultPalette.first().toArgb()
                List(4) { idx ->
                    val raw = candidates.getOrNull(idx) ?: when (idx) {
                        1 -> ColorUtils.blendARGB(fallbackArgb, AndroidColor.BLACK, 0.35f)
                        2 -> ColorUtils.blendARGB(fallbackArgb, AndroidColor.WHITE, 0.08f)
                        else -> ColorUtils.blendARGB(fallbackArgb, AndroidColor.BLACK, 0.55f)
                    }
                    enrichAmbientColor(raw)
                }
            } catch (_: Throwable) {
                DefaultPalette
            }
        }
        palette = extracted
    }
    return palette
}

/**
 * Artwork-driven Live Fluid Mesh Canvas.
 * Uses `LifecycleEventEffect` to pause immediately on `ON_STOP` / backgrounding and resumes on `ON_START`.
 * Smoothly crossfades palettes over 700ms with bottom readability scrim and anti-banding grain.
 */
@Composable
fun FluidMeshBackground(
    artworkUrl: String?,
    active: Boolean,
    motionEnabled: Boolean,
    modifier: Modifier = Modifier,
    paletteOverride: List<Color>? = null
) {
    val rawPalette = paletteOverride ?: rememberArtworkPalette(artworkUrl)
    val c0 by animateColorAsState(rawPalette.getOrElse(0) { DefaultPalette[0] }, tween(700), label = "mesh_c0")
    val c1 by animateColorAsState(rawPalette.getOrElse(1) { DefaultPalette[1] }, tween(700), label = "mesh_c1")
    val c2 by animateColorAsState(rawPalette.getOrElse(2) { DefaultPalette[2] }, tween(700), label = "mesh_c2")
    val c3 by animateColorAsState(rawPalette.getOrElse(3) { DefaultPalette[3] }, tween(700), label = "mesh_c3")

    var lifecycleStarted by remember { mutableStateOf(true) }
    LifecycleEventEffect(Lifecycle.Event.ON_START) { lifecycleStarted = true }
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { lifecycleStarted = false }

    var phaseSec by remember { mutableFloatStateOf(0f) }

    LaunchedEffect(active, motionEnabled, lifecycleStarted) {
        if (!active || !motionEnabled || !lifecycleStarted) return@LaunchedEffect
        var lastNanos = 0L
        var lastStepNanos = 0L
        while (isActive) {
            withFrameNanos { frameNanos ->
                if (lastNanos == 0L) {
                    lastNanos = frameNanos
                    lastStepNanos = frameNanos
                } else if (frameNanos - lastStepNanos >= 33_000_000L) {
                    val dt = ((frameNanos - lastNanos) / 1_000_000_000f).coerceIn(0f, 0.25f)
                    phaseSec += dt
                    lastNanos = frameNanos
                    lastStepNanos = frameNanos
                }
            }
        }
    }

    val grainSeeds = remember {
        val pts = FloatArray(180 * 2)
        var s = 1337
        for (i in pts.indices) {
            s = (s * 1103515245 + 12345) and 0x7fffffff
            pts[i] = (s % 10_000) / 10_000f
        }
        pts
    }

    Box(
        modifier = modifier
            .fillMaxSize()
            .background(Color(0xFF070709))
    ) {
        Canvas(modifier = Modifier.fillMaxSize()) {
            val w = size.width
            val h = size.height
            val maxDim = maxOf(w, h)
            val t = phaseSec

            drawRect(color = c3.copy(alpha = 0.88f))

            val p0 = Offset(
                x = w * (0.28f + 0.22f * sin(t * 0.42f)),
                y = h * (0.24f + 0.16f * cos(t * 0.31f))
            )
            val p1 = Offset(
                x = w * (0.76f + 0.20f * cos(t * 0.35f + 1.1f)),
                y = h * (0.36f + 0.18f * sin(t * 0.29f + 0.7f))
            )
            val p2 = Offset(
                x = w * (0.34f + 0.24f * cos(t * 0.33f + 2.4f)),
                y = h * (0.68f + 0.15f * sin(t * 0.39f + 1.8f))
            )
            val p3 = Offset(
                x = w * (0.72f + 0.18f * sin(t * 0.28f + 3.2f)),
                y = h * (0.78f + 0.14f * cos(t * 0.37f + 2.0f))
            )

            drawCircle(
                brush = Brush.radialGradient(
                    colors = listOf(c0.copy(alpha = 0.90f), c0.copy(alpha = 0f)),
                    center = p0,
                    radius = maxDim * 0.78f
                ),
                radius = maxDim * 0.78f,
                center = p0
            )
            drawCircle(
                brush = Brush.radialGradient(
                    colors = listOf(c1.copy(alpha = 0.82f), c1.copy(alpha = 0f)),
                    center = p1,
                    radius = maxDim * 0.74f
                ),
                radius = maxDim * 0.74f,
                center = p1
            )
            drawCircle(
                brush = Brush.radialGradient(
                    colors = listOf(c2.copy(alpha = 0.78f), c2.copy(alpha = 0f)),
                    center = p2,
                    radius = maxDim * 0.72f
                ),
                radius = maxDim * 0.72f,
                center = p2
            )
            drawCircle(
                brush = Brush.radialGradient(
                    colors = listOf(c0.copy(alpha = 0.45f), Color.Transparent),
                    center = p3,
                    radius = maxDim * 0.65f
                ),
                radius = maxDim * 0.65f,
                center = p3
            )

            // Soft readability scrim
            drawRect(
                brush = Brush.verticalGradient(
                    0.0f to Color.Black.copy(alpha = 0.12f),
                    0.55f to Color.Black.copy(alpha = 0.28f),
                    1.0f to Color.Black.copy(alpha = 0.68f)
                )
            )

            // Subtle ~2% monochrome anti-banding grain
            for (i in 0 until 180) {
                val gx = grainSeeds[i * 2] * w
                val gy = grainSeeds[i * 2 + 1] * h
                drawCircle(
                    color = Color.White.copy(alpha = 0.022f),
                    radius = 1.2f,
                    center = Offset(gx, gy)
                )
            }
        }
    }
}
