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
import okhttp3.Request
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream
import kotlin.math.min

/**
 * Off-main-thread bitmap renderer & memory-safe LRU cache for:
 * 1) 4x2 / 4x1 Liquid Glass AppWidget backgrounds and <= 240x240 rounded album artwork
 * 2) <= 512x512 center-cropped artwork Bitmaps for Media3 MediaSession (Lock Screen, Notification, Bluetooth AVRCP)
 */
object WidgetArtRenderer {

    private const val MAX_CACHE_BYTES = 8 * 1024 * 1024 // 8 MB cap
    private const val MAX_IMAGE_BYTES = 8 * 1024 * 1024 // 8 MB download cap
    const val MAX_MEDIA_SESSION_PX = 512
    const val MAX_WIDGET_ART_PX = 240
    const val MAX_ARTWORK_IPC_BYTES = 240_000

    private val httpClient by lazy {
        SonoraHttpClient.withTimeouts(connectSec = 6, readSec = 8, writeSec = 6)
    }

    private val bitmapCache = object : LruCache<String, Bitmap>(MAX_CACHE_BYTES) {
        override fun sizeOf(key: String, value: Bitmap): Int = value.byteCount
    }

    private val glassBgCache = object : LruCache<String, Bitmap>(3 * 1024 * 1024) {
        override fun sizeOf(key: String, value: Bitmap): Int = value.byteCount
    }

    fun loadCenterCroppedBitmap(context: Context, artworkUri: String?, sizePx: Int): Bitmap? {
        if (artworkUri.isNullOrBlank()) return null
        val cappedPx = sizePx.coerceIn(64, MAX_MEDIA_SESSION_PX)
        val key = "$artworkUri@$cappedPx"
        bitmapCache.get(key)?.let { cached ->
            if (!cached.isRecycled) return cached
        }

        val (raw, cropLetterbox) = decodeBestRawBitmap(context, artworkUri, cappedPx) ?: return null
        return try {
            val cropped = centerCropSquare(raw, cappedPx, cropLetterbox)
            if (cropped !== raw && !raw.isRecycled) raw.recycle()
            bitmapCache.put(key, cropped)
            cropped
        } catch (_: Throwable) {
            if (!raw.isRecycled) raw.recycle()
            null
        }
    }

    fun downscaleAndCompressInlineArtwork(rawBytes: ByteArray, maxPx: Int = MAX_MEDIA_SESSION_PX, maxBytes: Int = MAX_ARTWORK_IPC_BYTES): ByteArray? {
        val raw = decodeBytesSampled(rawBytes, maxPx) ?: return null
        return try {
            val cropped = centerCropSquare(raw, min(maxPx, min(raw.width, raw.height).coerceAtLeast(1)), false)
            if (cropped !== raw && !raw.isRecycled) raw.recycle()
            try {
                encodeJpegUnderBytes(cropped, maxBytes)
            } finally {
                if (!cropped.isRecycled) cropped.recycle()
            }
        } catch (_: Throwable) {
            if (!raw.isRecycled) raw.recycle()
            null
        }
    }

    fun encodeJpegUnderBytes(bitmap: Bitmap, maxBytes: Int = MAX_ARTWORK_IPC_BYTES): ByteArray {
        val qualities = intArrayOf(86, 76, 66, 54, 42)
        var last = ByteArray(0)
        for (q in qualities) {
            val out = ByteArrayOutputStream()
            bitmap.compress(Bitmap.CompressFormat.JPEG, q, out)
            val bytes = out.toByteArray()
            last = bytes
            if (bytes.size <= maxBytes) return bytes
        }
        return last
    }

    private fun decodeBestRawBitmap(context: Context, uriStr: String, sizePx: Int): Pair<Bitmap, Boolean>? {
        val trimmed = uriStr.trim()
        if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
            val primarySlot = if (sizePx >= 480) ArtworkSlot.LOCK_SCREEN else ArtworkSlot.WIDGET
            val candidates = linkedSetOf<String>()
            ArtworkUrlResolver.resolve(trimmed, primarySlot)?.let { candidates.add(it) }
            if (trimmed.contains("mzstatic.com", ignoreCase = true)) {
                ArtworkUrlResolver.resolve(trimmed, ArtworkSlot.CARD)?.let { candidates.add(it) }
            }
            if (ArtworkUrlResolver.isYouTubeThumbnail(trimmed)) {
                candidates.addAll(ArtworkUrlResolver.getYouTubeCandidates(trimmed))
            }
            candidates.add(trimmed)

            for (cand in candidates) {
                val bmp = decodeRawBitmap(context, cand, sizePx)
                if (bmp != null) {
                    val crop = ArtworkUrlResolver.isLetterboxedYouTubeFallback(cand)
                    return bmp to crop
                }
            }
            return null
        }

        // Prefer embedded/MediaStore cover art capped to safe IPC size for local audio content:// URIs
        if (trimmed.startsWith("content://") &&
            (trimmed.contains("/audio/", ignoreCase = true) || trimmed.contains("externalstorage", ignoreCase = true))
        ) {
            val hiRes = SonoraLocalMusicScanner.extractHighResLocalArtworkBitmap(
                context,
                Uri.parse(trimmed),
                maxSide = sizePx.coerceAtMost(MAX_MEDIA_SESSION_PX)
            )
            if (hiRes != null) return hiRes to false
        }

        val fallback = decodeRawBitmap(context, trimmed, sizePx) ?: return null
        return fallback to false
    }

    private fun readBoundedBytes(input: InputStream, maxBytes: Int = MAX_IMAGE_BYTES): ByteArray? {
        val out = ByteArrayOutputStream()
        val buf = ByteArray(8192)
        var total = 0
        while (true) {
            val n = input.read(buf)
            if (n <= 0) break
            total += n
            if (total > maxBytes) return null
            out.write(buf, 0, n)
        }
        return out.toByteArray()
    }

    private fun decodeBytesSampled(bytes: ByteArray, targetPx: Int): Bitmap? {
        if (bytes.isEmpty()) return null
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
        var sample = 1
        while (bounds.outWidth / sample > targetPx * 2 || bounds.outHeight / sample > targetPx * 2) {
            sample *= 2
        }
        val opts = BitmapFactory.Options().apply {
            inSampleSize = sample
            inPreferredConfig = Bitmap.Config.ARGB_8888
        }
        return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts)
    }

    private fun decodeRawBitmap(context: Context, uriStr: String, targetPx: Int): Bitmap? {
        return try {
            val trimmed = uriStr.trim()
            if (trimmed.startsWith("data:image/") && trimmed.contains(";base64,")) {
                val bytes = Base64.decode(trimmed.substringAfter(";base64,"), Base64.DEFAULT)
                return decodeBytesSampled(bytes, targetPx)
            }
            val bytes = when {
                trimmed.startsWith("http://") || trimmed.startsWith("https://") -> {
                    val req = Request.Builder()
                        .url(trimmed)
                        .header("User-Agent", OnDeviceYouTubeExtractor.DESKTOP_USER_AGENT)
                        .get()
                        .build()
                    httpClient.newCall(req).execute().use { resp ->
                        if (!resp.isSuccessful) return null
                        resp.body?.byteStream()?.use { input -> readBoundedBytes(input) }
                    }
                }
                trimmed.startsWith("content://") -> {
                    context.contentResolver.openInputStream(Uri.parse(trimmed))?.use { input ->
                        readBoundedBytes(input)
                    }
                }
                trimmed.startsWith("file://") -> {
                    val path = Uri.parse(trimmed).path ?: return null
                    File(path).takeIf { it.exists() }?.inputStream()?.use { input -> readBoundedBytes(input) }
                }
                else -> {
                    File(trimmed).takeIf { it.exists() }?.inputStream()?.use { input -> readBoundedBytes(input) }
                }
            } ?: return null

            decodeBytesSampled(bytes, targetPx)
        } catch (_: Throwable) {
            null
        }
    }

    private fun centerCropSquare(source: Bitmap, targetPx: Int, cropLetterbox: Boolean = false): Bitmap {
        val ratio = source.width.toFloat() / source.height.coerceAtLeast(1).toFloat()
        val trimBars = cropLetterbox && kotlin.math.abs(ratio - 1.333f) < 0.08f
        val barPx = if (trimBars) (source.height * 0.125f).toInt() else 0
        val usableTop = barPx.coerceAtMost(source.height / 4)
        val usableH = (source.height - usableTop * 2).coerceAtLeast(1)
        val side = min(source.width, usableH).coerceAtLeast(1)
        val left = ((source.width - side) / 2).coerceAtLeast(0)
        val top = (usableTop + (usableH - side) / 2).coerceAtLeast(0)
        val srcRect = Rect(left, top, left + side, top + side)
        val out = Bitmap.createBitmap(targetPx, targetPx, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(out)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
        canvas.drawBitmap(source, srcRect, Rect(0, 0, targetPx, targetPx), paint)
        return out
    }

    fun renderRoundedArtwork(source: Bitmap, sizePx: Int = MAX_WIDGET_ART_PX, cornerRadiusPx: Float = 36f): Bitmap {
        val cappedPx = sizePx.coerceIn(48, MAX_WIDGET_ART_PX)
        val out = Bitmap.createBitmap(cappedPx, cappedPx, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(out)
        val rect = RectF(1f, 1f, cappedPx - 1f, cappedPx - 1f)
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
        widthPx: Int = 400,
        heightPx: Int = 184
    ): Bitmap {
        val safeW = widthPx.coerceIn(120, 440)
        val safeH = heightPx.coerceIn(64, 220)
        val cacheKey = "${dominantHex ?: ""}:${vibrantHex ?: ""}:${safeW}x${safeH}"
        glassBgCache.get(cacheKey)?.let { cached ->
            if (!cached.isRecycled) return cached
        }

        val out = Bitmap.createBitmap(safeW, safeH, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(out)
        val rect = RectF(1.5f, 1.5f, safeW - 1.5f, safeH - 1.5f)
        val radius = 34f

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
                safeW * 0.22f,
                safeH * 0.28f,
                safeW * 0.56f,
                withAlpha(domColor, 94),
                Color.TRANSPARENT,
                Shader.TileMode.CLAMP
            )
        }
        canvas.drawRect(rect, blob1Paint)

        val blob2Paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            shader = RadialGradient(
                safeW * 0.82f,
                safeH * 0.78f,
                safeW * 0.52f,
                withAlpha(vibColor, 76),
                Color.TRANSPARENT,
                Shader.TileMode.CLAMP
            )
        }
        canvas.drawRect(rect, blob2Paint)
        canvas.restore()

        // Crisp 1dp specular hairline stroke (#2EFFFFFF)
        val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = 2f
            color = Color.parseColor("#2EFFFFFF")
        }
        canvas.drawRoundRect(rect, radius, radius, strokePaint)
        glassBgCache.put(cacheKey, out)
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
 * Media3 BitmapLoader producing <= 512x512 center-cropped bitmaps for Lock Screen,
 * Notification Shade, and Bluetooth AVRCP / Android Auto (strictly within Binder IPC limits).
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
                val maxPx = WidgetArtRenderer.MAX_MEDIA_SESSION_PX
                val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                BitmapFactory.decodeByteArray(data, 0, data.size, bounds)
                var sample = 1
                while (bounds.outWidth / sample > maxPx * 2 || bounds.outHeight / sample > maxPx * 2) {
                    sample *= 2
                }
                val raw = BitmapFactory.decodeByteArray(
                    data,
                    0,
                    data.size,
                    BitmapFactory.Options().apply { inSampleSize = sample }
                )
                if (raw == null) {
                    future.setException(IllegalArgumentException("Unable to decode image bytes"))
                    return@launch
                }
                val side = min(raw.width, raw.height).coerceAtLeast(1)
                val out = Bitmap.createBitmap(maxPx, maxPx, Bitmap.Config.ARGB_8888)
                val c = Canvas(out)
                val left = ((raw.width - side) / 2).coerceAtLeast(0)
                val top = ((raw.height - side) / 2).coerceAtLeast(0)
                c.drawBitmap(
                    raw,
                    Rect(left, top, left + side, top + side),
                    Rect(0, 0, maxPx, maxPx),
                    Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
                )
                if (!raw.isRecycled) raw.recycle()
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
                val bmp = WidgetArtRenderer.loadCenterCroppedBitmap(
                    context,
                    uri.toString(),
                    WidgetArtRenderer.MAX_MEDIA_SESSION_PX
                )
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
