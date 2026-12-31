package app.sonora.desktop

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.net.Uri
import androidx.palette.graphics.Palette
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.Request

data class ArtworkDynamicPalette(
    val dominantHex: String,
    val darkMutedHex: String,
    val vibrantHex: String
)

/**
 * Extracts dominant, dark-muted, and vibrant colors from album artwork using AndroidX `Palette`
 * to drive the Now Playing dynamic ambient theme.
 */
object ArtworkPaletteExtractor {

    private val DEFAULT_PALETTE = ArtworkDynamicPalette(
        dominantHex = "#3A281E",
        darkMutedHex = "#1A120E",
        vibrantHex = "#FA2D48"
    )

    private val httpClient by lazy {
        SonoraHttpClient.withTimeouts(connectSec = 5, readSec = 6, writeSec = 5)
    }

    suspend fun extractFromUri(context: Context, artworkUri: String?): ArtworkDynamicPalette =
        withContext(Dispatchers.IO) {
            if (artworkUri.isNullOrBlank()) return@withContext DEFAULT_PALETTE
            val bitmap = loadScaledBitmap(context, artworkUri) ?: return@withContext DEFAULT_PALETTE
            try {
                extractFromBitmap(bitmap)
            } finally {
                bitmap.recycle()
            }
        }

    fun extractFromBitmap(bitmap: Bitmap): ArtworkDynamicPalette {
        val palette = Palette.from(bitmap).maximumColorCount(16).generate()
        val dominant = palette.getDominantColor(Color.parseColor(DEFAULT_PALETTE.dominantHex))
        val darkMuted = palette.getDarkMutedColor(
            palette.getDarkVibrantColor(Color.parseColor(DEFAULT_PALETTE.darkMutedHex))
        )
        val vibrant = palette.getVibrantColor(Color.parseColor(DEFAULT_PALETTE.vibrantHex))
        return ArtworkDynamicPalette(
            dominantHex = colorIntToHex(darkenIfTooBright(dominant, 0.42f)),
            darkMutedHex = colorIntToHex(darkenIfTooBright(darkMuted, 0.24f)),
            vibrantHex = colorIntToHex(vibrant)
        )
    }

    private fun darkenIfTooBright(color: Int, maxLuminance: Float): Int {
        val hsv = FloatArray(3)
        Color.colorToHSV(color, hsv)
        if (hsv[2] > maxLuminance) {
            hsv[2] = maxLuminance
        }
        return Color.HSVToColor(hsv)
    }

    private fun colorIntToHex(color: Int): String {
        return String.format("#%06X", 0xFFFFFF and color)
    }

    private fun loadScaledBitmap(context: Context, uriStr: String): Bitmap? {
        return try {
            val opts = BitmapFactory.Options().apply {
                inSampleSize = 4
                inPreferredConfig = Bitmap.Config.RGB_565
            }
            when {
                uriStr.startsWith("http://") || uriStr.startsWith("https://") -> {
                    val req = Request.Builder().url(uriStr).get().build()
                    httpClient.newCall(req).execute().use { resp ->
                        if (!resp.isSuccessful) return null
                        val bodyStream = resp.body?.byteStream() ?: return null
                        bodyStream.use { input -> BitmapFactory.decodeStream(input, null, opts) }
                    }
                }
                uriStr.startsWith("content://") -> {
                    context.contentResolver.openInputStream(Uri.parse(uriStr))?.use { input ->
                        BitmapFactory.decodeStream(input, null, opts)
                    }
                }
                else -> null
            }
        } catch (_: Throwable) {
            null
        }
    }
}
