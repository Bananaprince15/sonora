package app.sonora.desktop

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RadialGradient
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Shader
import android.net.Uri
import android.util.Base64
import android.util.LruCache
import androidx.annotation.OptIn
import androidx.media3.common.util.BitmapLoader
import androidx.media3.common.util.UnstableApi
import com.google.common.util.concurrent.ListenableFuture
import com.google.common.util.concurrent.SettableFuture
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import kotlin.math.min

/**
 * Off-main-thread bitmap renderer & memory-safe LRU cache for:
 * 1) 4x2 Liquid Glass AppWidget backgrounds and 160x160 rounded album artwork
 * 2) 512x512 center-cropped artwork Bitmaps for Media3 MediaSession (Lock Screen, Notification, Bluetooth AVRCP)
 */
object WidgetArtRenderer {

    private const val MAX_CACHE_BYTES = 6 * 1024 * 1024 // 6 MB cap

    private val bitmapCache = object : LruCache<String, Bitmap>(MAX_CACHE_BYTES) {
        override fun sizeOf(key: String, value: Bitmap): Int = value.byteCount
    }

    fun loadCenterCroppedBitmap(context: Context, artworkUri: String?, sizePx: Int): Bitmap? {
        if (artworkUri.isNullOrBlank()) return null
        val key = "$artworkUri@$sizePx"
        bitmapCache.get(key)?.let { cached ->
            if (!cached.isRecycled) return cached
        }

        val raw = decodeRawBitmap(context, artworkUri) ?: return null
        return try {
            val cropped = centerCropSquare(raw, sizePx)
            if (cropped !== raw) raw.recycle()
            bitmapCache.put(key, cropped)
            cropped
        } catch (_: Throwable) {
            if (!raw.isRecycled) raw.recycle()
            null
        }
    }

    private fun decodeRawBitmap(context: Context, uriStr: String): Bitmap? {
        return try {
            val trimmed = uriStr.trim()
            if (trimmed.startsWith("data:image/") && trimmed.contains(";base64,")) {
                val bytes = Base64.decode(trimmed.substringAfter(";base64,"), Base64.DEFAULT)
                return BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
            }
            val stream = when {
                trimmed.startsWith("http://") || trimmed.startsWith("https://") -> {
                    val conn = (URL(trimmed).openConnection() as HttpURLConnection).apply {
                        connectTimeout = 6_000
                        readTimeout = 8_000
                        instanceFollowRedirects = true
                        setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14; Mobile)")
                    }
                    if (conn.responseCode in 200..299) conn.inputStream else null
                }
                trimmed.startsWith("content://") -> {
                    context.contentResolver.openInputStream(Uri.parse(trimmed))
                }
                trimmed.startsWith("file://") -> {
                    val path = Uri.parse(trimmed).path ?: return null
                    File(path).takeIf { it.exists() }?.inputStream()
                }
                else -> {
                    File(trimmed).takeIf { it.exists() }?.inputStream()
                }
            } ?: return null

            stream.use { input ->
                BitmapFactory.decodeStream(input, null, BitmapFactory.Options().apply {
                    inPreferredConfig = Bitmap.Config.ARGB_8888
                })
            }
        } catch (_: Throwable) {
            null
        }
    }

    private fun centerCropSquare(source: Bitmap, targetPx: Int): Bitmap {
        val side = min(source.width, source.height).coerceAtLeast(1)
        val left = ((source.width - side) / 2).coerceAtLeast(0)
        val top = ((source.height - side) / 2).coerceAtLeast(0)
        val srcRect = Rect(left, top, left + side, top + side)
        val out = Bitmap.createBitmap(targetPx, targetPx, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(out)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
        canvas.drawBitmap(source, srcRect, Rect(0, 0, targetPx, targetPx), paint)
        return out
    }

    fun renderRoundedArtwork(source: Bitmap, sizePx: Int = 160, cornerRadiusPx: Float = 26f): Bitmap {
        val out = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(out)
        val rect = RectF(1f, 1f, sizePx - 1f, sizePx - 1f)
        val path = Path().apply {
            addRoundRect(rect, cornerRadiusPx, cornerRadiusPx, Path.Direction.CW)
        }
        canvas.save()
        canvas.clipPath(path)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
        val side = min(source.width, source.height).coerceAtLeast(1)
        val left = ((source.width - side) / 2).coerceAtLeast(0)
        val top = ((source.height - side) / 2).coerceAtLeast(0)
        canvas.drawBitmap(source, Rect(left, top, left + side, top + side), rect, paint)
        canvas.restore()

        val border = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = 2f
            color = Color.parseColor("#2EFFFFFF")
        }
        canvas.drawRoundRect(rect, cornerRadiusPx, cornerRadiusPx, border)
        return out
    }

    fun renderGlassCardBackground(
        dominantHex: String?,
        vibrantHex: String?,
        widthPx: Int = 520,
        heightPx: Int = 240
    ): Bitmap {
        val out = Bitmap.createBitmap(widthPx, heightPx, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(out)
        val rect = RectF(1.5f, 1.5f, widthPx - 1.5f, heightPx - 1.5f)
        val radius = 44f

        val path = Path().apply {
            addRoundRect(rect, radius, radius, Path.Direction.CW)
        }

        canvas.save()
        canvas.clipPath(path)

        // Translucent obsidian Liquid Glass base (#CC121216)
        canvas.drawColor(Color.parseColor("#CC121216"))

        val domColor = parseSafeColor(dominantHex, Color.parseColor("#18365C"))
        val vibColor = parseSafeColor(vibrantHex, Color.parseColor("#0A84FF"))

        val blob1Paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            shader = RadialGradient(
                widthPx * 0.22f,
                heightPx * 0.28f,
                widthPx * 0.56f,
                withAlpha(domColor, 94), // ~37% alpha
                Color.TRANSPARENT,
                Shader.TileMode.CLAMP
            )
        }
        canvas.drawRect(rect, blob1Paint)

        val blob2Paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            shader = RadialGradient(
                widthPx * 0.82f,
                heightPx * 0.78f,
                widthPx * 0.52f,
                withAlpha(vibColor, 76), // ~30% alpha
                Color.TRANSPARENT,
                Shader.TileMode.CLAMP
            )
        }
        canvas.drawRect(rect, blob2Paint)
        canvas.restore()

        // Crisp 1dp specular hairline stroke (#2EFFFFFF)
        val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = 2.5f
            color = Color.parseColor("#2EFFFFFF")
        }
        canvas.drawRoundRect(rect, radius, radius, strokePaint)
        return out
    }

    private fun parseSafeColor(hex: String?, fallback: Int): Int {
        if (hex.isNullOrBlank()) return fallback
        return try {
            Color.parseColor(hex)
        } catch (_: Throwable) {
            fallback
        }
    }

    private fun withAlpha(color: Int, alpha: Int): Int {
        return Color.argb(alpha.coerceIn(0, 255), Color.red(color), Color.green(color), Color.blue(color))
    }
}

/**
 * Media3 BitmapLoader producing 512x512 center-cropped bitmaps for Lock Screen,
 * Notification Shade, and Bluetooth AVRCP / Android Auto.
 */
@OptIn(UnstableApi::class)
class SonoraBitmapLoader(private val context: Context) : BitmapLoader {
    private val loaderScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun supportsMimeType(mimeType: String): Boolean {
        return mimeType.startsWith("image/")
    }

    override fun decodeBitmap(data: ByteArray): ListenableFuture<Bitmap> {
        val future = SettableFuture.create<Bitmap>()
        loaderScope.launch {
            try {
                val raw = BitmapFactory.decodeByteArray(data, 0, data.size)
                if (raw == null) {
                    future.setException(IllegalArgumentException("Unable to decode image bytes"))
                    return@launch
                }
                val side = min(raw.width, raw.height).coerceAtLeast(1)
                val out = Bitmap.createBitmap(512, 512, Bitmap.Config.ARGB_8888)
                val c = Canvas(out)
                val left = ((raw.width - side) / 2).coerceAtLeast(0)
                val top = ((raw.height - side) / 2).coerceAtLeast(0)
                c.drawBitmap(raw, Rect(left, top, left + side, top + side), Rect(0, 0, 512, 512), Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG))
                raw.recycle()
                future.set(out)
            } catch (err: Throwable) {
                future.setException(err)
            }
        }
        return future
    }

    override fun loadBitmap(uri: Uri): ListenableFuture<Bitmap> {
        val future = SettableFuture.create<Bitmap>()
        loaderScope.launch {
            try {
                val bmp = WidgetArtRenderer.loadCenterCroppedBitmap(context, uri.toString(), 512)
                if (bmp != null) {
                    future.set(bmp)
                } else {
                    future.setException(IllegalStateException("Artwork load returned null for $uri"))
                }
            } catch (err: Throwable) {
                future.setException(err)
            }
        }
        return future
    }
}
