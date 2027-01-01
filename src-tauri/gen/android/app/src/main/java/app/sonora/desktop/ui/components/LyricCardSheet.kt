package app.sonora.desktop.ui.components

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.graphics.drawable.BitmapDrawable
import android.os.Build
import android.provider.MediaStore
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.FileProvider
import androidx.core.content.res.ResourcesCompat
import androidx.core.graphics.ColorUtils
import app.sonora.desktop.R
import app.sonora.desktop.data.NativeTrackItem
import app.sonora.desktop.ui.icons.PhIcon
import app.sonora.desktop.ui.icons.SonoraIcons
import app.sonora.desktop.ui.theme.FigtreeFontFamily
import app.sonora.desktop.ui.theme.GroupedSurface
import app.sonora.desktop.ui.theme.LocalSonoraColors
import app.sonora.desktop.ui.theme.SecondarySurface
import app.sonora.desktop.ui.theme.UnboundedFontFamily
import coil.compose.AsyncImage
import coil.imageLoader
import coil.request.ImageRequest
import coil.request.SuccessResult
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.io.FileOutputStream

enum class LyricCardAspect(val label: String, val widthPx: Int, val heightPx: Int, val ratio: Float) {
    STORY("Story 9:16", 1080, 1920, 9f / 16f),
    SQUARE("Square 1:1", 1080, 1080, 1f)
}

enum class LyricCardStyle(val label: String) {
    ARTWORK_MESH("Artwork Mesh"),
    PURE_OBSIDIAN("Pure Obsidian"),
    EDITORIAL_LIGHT("Editorial Light")
}

/**
 * Shareable Lyric Poster Card Creator with live proportional preview, Story 9:16 & Square 1:1
 * ratios, 3 zero-slop editorial themes, toggleable SONORA micro-wordmark, and off-screen
 * high-resolution PNG export via `StaticLayout` (full Unicode/Sinhala shaping support).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LyricCardSheet(
    track: NativeTrackItem,
    selectedLines: List<String>,
    onDismiss: () -> Unit,
    onShowToast: (String) -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val colors = LocalSonoraColors.current
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)

    var aspect by remember { mutableStateOf(LyricCardAspect.STORY) }
    var style by remember { mutableStateOf(LyricCardStyle.ARTWORK_MESH) }
    var showWordmark by remember { mutableStateOf(true) }
    var exporting by remember { mutableStateOf(false) }

    val artPalette = rememberArtworkPalette(track.artworkUrl)

    ModalBottomSheet(
        onDismissRequest = { if (!exporting) onDismiss() },
        sheetState = sheetState,
        shape = RoundedCornerShape(topStart = 22.dp, topEnd = 22.dp),
        containerColor = GroupedSurface,
        contentColor = Color.White
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(horizontal = 20.dp, vertical = 6.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("Lyric Card", style = MaterialTheme.typography.titleMedium)
                Box(
                    modifier = Modifier
                        .size(32.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .background(SecondarySurface)
                        .clickable { if (!exporting) onDismiss() },
                    contentAlignment = Alignment.Center
                ) {
                    PhIcon(SonoraIcons.Close, "Close", tint = Color.White, size = 16.dp)
                }
            }

            Spacer(Modifier.height(12.dp))

            // Live proportional poster preview
            val previewMaxHeight = if (aspect == LyricCardAspect.STORY) 310.dp else 248.dp
            Box(
                modifier = Modifier
                    .height(previewMaxHeight)
                    .aspectRatio(aspect.ratio)
                    .clip(RoundedCornerShape(18.dp))
                    .shadow(16.dp, RoundedCornerShape(18.dp)),
                contentAlignment = Alignment.Center
            ) {
                PosterCardPreview(
                    track = track,
                    lines = selectedLines,
                    style = style,
                    aspect = aspect,
                    palette = artPalette,
                    showWordmark = showWordmark
                )
            }

            Spacer(Modifier.height(14.dp))

            // Aspect Ratio toggle
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(SecondarySurface)
                    .padding(4.dp),
                horizontalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                LyricCardAspect.entries.forEach { option ->
                    val active = aspect == option
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(9.dp))
                            .background(if (active) colors.accent else Color.Transparent)
                            .clickable { aspect = option }
                            .padding(vertical = 8.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = option.label,
                            style = MaterialTheme.typography.labelLarge.copy(
                                fontWeight = if (active) FontWeight.Bold else FontWeight.Medium
                            ),
                            color = if (active) Color.White else colors.textSecondary
                        )
                    }
                }
            }

            Spacer(Modifier.height(10.dp))

            // Style picker (3 tasteful editorial themes)
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                LyricCardStyle.entries.forEach { option ->
                    val active = style == option
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(10.dp))
                            .background(if (active) Color.White.copy(alpha = 0.16f) else SecondarySurface)
                            .border(
                                width = 1.dp,
                                color = if (active) colors.accent else Color.Transparent,
                                shape = RoundedCornerShape(10.dp)
                            )
                            .clickable { style = option }
                            .padding(vertical = 9.dp, horizontal = 6.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = option.label,
                            style = MaterialTheme.typography.labelSmall.copy(
                                fontWeight = if (active) FontWeight.Bold else FontWeight.Medium
                            ),
                            color = if (active) Color.White else colors.textSecondary,
                            maxLines = 1
                        )
                    }
                }
            }

            Spacer(Modifier.height(8.dp))

            // Micro-wordmark toggle
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text("Show SONORA wordmark", style = MaterialTheme.typography.bodyMedium, color = Color.White)
                Switch(
                    checked = showWordmark,
                    onCheckedChange = { showWordmark = it },
                    colors = SwitchDefaults.colors(
                        checkedTrackColor = colors.accent,
                        checkedThumbColor = Color.White
                    )
                )
            }

            Spacer(Modifier.height(10.dp))

            // Export Actions
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .height(48.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .background(SecondarySurface)
                        .clickable(enabled = !exporting) {
                            exporting = true
                            scope.launch {
                                val ok = saveLyricCardToGallery(context, track, selectedLines, aspect, style, artPalette, showWordmark)
                                exporting = false
                                onShowToast(if (ok) "Saved to Gallery" else "Could not save image")
                            }
                        },
                    contentAlignment = Alignment.Center
                ) {
                    if (exporting) {
                        CircularProgressIndicator(color = colors.accent, modifier = Modifier.size(18.dp), strokeWidth = 2.dp)
                    } else {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                            PhIcon(SonoraIcons.DownloadSimple, null, tint = Color.White, size = 18.dp)
                            Text("Save to Gallery", style = MaterialTheme.typography.labelLarge, color = Color.White)
                        }
                    }
                }
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .height(48.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .background(colors.accent)
                        .clickable(enabled = !exporting) {
                            exporting = true
                            scope.launch {
                                val ok = shareLyricCardPng(context, track, selectedLines, aspect, style, artPalette, showWordmark)
                                exporting = false
                                if (!ok) onShowToast("Could not share lyric card")
                            }
                        },
                    contentAlignment = Alignment.Center
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                        PhIcon(SonoraIcons.ShareNetwork, null, tint = Color.White, size = 18.dp)
                        Text("Share Card", style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.Bold), color = Color.White)
                    }
                }
            }
            Spacer(Modifier.height(14.dp))
        }
    }
}

@Composable
private fun PosterCardPreview(
    track: NativeTrackItem,
    lines: List<String>,
    style: LyricCardStyle,
    aspect: LyricCardAspect,
    palette: List<Color>,
    showWordmark: Boolean
) {
    val context = LocalContext.current
    val isLight = style == LyricCardStyle.EDITORIAL_LIGHT
    val primaryText = if (isLight) Color(0xFF121214) else Color.White
    val mutedText = if (isLight) Color(0xFF121214).copy(alpha = 0.62f) else Color.White.copy(alpha = 0.68f)
    val c0 = palette.getOrElse(0) { Color(0xFF1E2D3D) }
    val c1 = palette.getOrElse(1) { Color(0xFF111824) }

    val outerModifier = when (style) {
        LyricCardStyle.ARTWORK_MESH -> Modifier
            .fillMaxSize()
            .background(Brush.linearGradient(listOf(c0, c1, Color(0xFF0A0C10))))
        LyricCardStyle.PURE_OBSIDIAN -> Modifier
            .fillMaxSize()
            .background(Color.Black)
        LyricCardStyle.EDITORIAL_LIGHT -> Modifier
            .fillMaxSize()
            .background(Color(0xFFF5F4F0))
    }

    Box(modifier = outerModifier) {
        if (style == LyricCardStyle.ARTWORK_MESH) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(
                        Brush.verticalGradient(
                            0f to Color.Black.copy(alpha = 0.14f),
                            1f to Color.Black.copy(alpha = 0.56f)
                        )
                    )
            )
        }
        val innerCardMod = if (style == LyricCardStyle.PURE_OBSIDIAN) {
            Modifier
                .fillMaxSize()
                .padding(14.dp)
                .clip(RoundedCornerShape(14.dp))
                .background(Color(0xFF141416))
                .border(0.5.dp, Color.White.copy(alpha = 0.08f), RoundedCornerShape(14.dp))
                .padding(18.dp)
        } else {
            Modifier
                .fillMaxSize()
                .padding(if (aspect == LyricCardAspect.STORY) 20.dp else 18.dp)
        }

        Column(
            modifier = innerCardMod,
            verticalArrangement = Arrangement.SpaceBetween
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    modifier = Modifier
                        .size(if (aspect == LyricCardAspect.STORY) 38.dp else 34.dp)
                        .clip(RoundedCornerShape(7.dp))
                        .background(if (isLight) Color(0xFFE5E2DA) else Color(0xFF222226)),
                    contentAlignment = Alignment.Center
                ) {
                    if (!track.artworkUrl.isNullOrBlank()) {
                        AsyncImage(
                            model = ImageRequest.Builder(context).data(track.artworkUrl).size(200).build(),
                            contentDescription = track.title,
                            contentScale = ContentScale.Crop,
                            modifier = Modifier.fillMaxSize()
                        )
                    } else {
                        PhIcon(SonoraIcons.MusicNote, null, tint = mutedText, size = 18.dp)
                    }
                }
                Spacer(Modifier.width(10.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = track.title,
                        style = MaterialTheme.typography.titleSmall.copy(
                            fontFamily = FigtreeFontFamily,
                            fontWeight = FontWeight.Bold,
                            fontSize = if (aspect == LyricCardAspect.STORY) 11.5.sp else 11.sp
                        ),
                        color = primaryText,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = track.artist,
                        style = MaterialTheme.typography.bodySmall.copy(
                            fontFamily = FigtreeFontFamily,
                            fontSize = 9.5.sp
                        ),
                        color = mutedText,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                val previewSize = when {
                    lines.size >= 4 -> if (aspect == LyricCardAspect.STORY) 13.5.sp else 12.5.sp
                    lines.size == 3 -> if (aspect == LyricCardAspect.STORY) 15.sp else 13.5.sp
                    else -> if (aspect == LyricCardAspect.STORY) 17.sp else 15.sp
                }
                lines.forEach { lyricLine ->
                    Text(
                        text = lyricLine,
                        style = MaterialTheme.typography.titleMedium.copy(
                            fontFamily = FigtreeFontFamily,
                            fontWeight = FontWeight.Bold,
                            fontSize = previewSize,
                            lineHeight = previewSize * 1.28f
                        ),
                        color = primaryText
                    )
                }
            }

            Box(modifier = Modifier.fillMaxWidth()) {
                if (showWordmark) {
                    Text(
                        text = "SONORA",
                        style = MaterialTheme.typography.labelSmall.copy(
                            fontFamily = UnboundedFontFamily,
                            fontWeight = FontWeight.Bold,
                            fontSize = 8.sp,
                            letterSpacing = 1.6.sp
                        ),
                        color = mutedText.copy(alpha = if (isLight) 0.55f else 0.62f),
                        modifier = Modifier.align(Alignment.BottomEnd)
                    )
                }
            }
        }
    }
}

private suspend fun renderLyricCardBitmap(
    context: Context,
    track: NativeTrackItem,
    lines: List<String>,
    aspect: LyricCardAspect,
    style: LyricCardStyle,
    palette: List<Color>,
    showWordmark: Boolean
): Bitmap = withContext(Dispatchers.IO) {
    val w = aspect.widthPx
    val h = aspect.heightPx
    val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bmp)

    val isLight = style == LyricCardStyle.EDITORIAL_LIGHT
    val primaryArgb = if (isLight) 0xFF121214.toInt() else 0xFFFFFFFF.toInt()
    val mutedArgb = if (isLight) ColorUtils.setAlphaComponent(0xFF121214.toInt(), 160)
    else ColorUtils.setAlphaComponent(0xFFFFFFFF.toInt(), 175)

    // 1) Background layer
    val bgPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    when (style) {
        LyricCardStyle.ARTWORK_MESH -> {
            val c0 = palette.getOrElse(0) { Color(0xFF1E2D3D) }.toArgb()
            val c1 = palette.getOrElse(1) { Color(0xFF111824) }.toArgb()
            val c2 = palette.getOrElse(2) { Color(0xFF0A0C10) }.toArgb()
            bgPaint.shader = LinearGradient(
                0f, 0f, w.toFloat(), h.toFloat(),
                intArrayOf(c0, c1, c2),
                floatArrayOf(0f, 0.58f, 1f),
                Shader.TileMode.CLAMP
            )
            canvas.drawRect(0f, 0f, w.toFloat(), h.toFloat(), bgPaint)

            // Readability scrim
            val scrim = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                shader = LinearGradient(
                    0f, 0f, 0f, h.toFloat(),
                    intArrayOf(0x24000000, 0x8C000000.toInt()),
                    null,
                    Shader.TileMode.CLAMP
                )
            }
            canvas.drawRect(0f, 0f, w.toFloat(), h.toFloat(), scrim)
        }
        LyricCardStyle.PURE_OBSIDIAN -> {
            canvas.drawColor(0xFF000000.toInt())
            val inset = 72f
            val cardRect = RectF(inset, inset, w - inset, h - inset)
            bgPaint.color = 0xFF141416.toInt()
            canvas.drawRoundRect(cardRect, 52f, 52f, bgPaint)
            val borderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                this.style = Paint.Style.STROKE
                strokeWidth = 2f
                color = 0x18FFFFFF
            }
            canvas.drawRoundRect(cardRect, 52f, 52f, borderPaint)
        }
        LyricCardStyle.EDITORIAL_LIGHT -> {
            canvas.drawColor(0xFFF5F4F0.toInt())
        }
    }

    val figtreeBold = ResourcesCompat.getFont(context, R.font.figtree_bold) ?: Typeface.DEFAULT_BOLD
    val figtreeMedium = ResourcesCompat.getFont(context, R.font.figtree_medium) ?: Typeface.DEFAULT
    val unboundedBold = ResourcesCompat.getFont(context, R.font.unbounded_bold) ?: Typeface.DEFAULT_BOLD

    val padX = if (style == LyricCardStyle.PURE_OBSIDIAN) 136f else 96f
    val padTop = if (aspect == LyricCardAspect.STORY) 170f else 112f
    val padBottom = if (aspect == LyricCardAspect.STORY) 140f else 96f
    val contentWidth = (w - padX * 2f).toInt().coerceAtLeast(200)

    // 2) Artwork (~144px matching ~52dp at 3x) + Track Title/Artist
    val artSize = 144f
    val artRect = RectF(padX, padTop, padX + artSize, padTop + artSize)
    val artBmp = loadSoftwareArtwork(context, track.artworkUrl, 360)
    if (artBmp != null) {
        drawRoundedCenterCropBitmap(canvas, artBmp, artRect, 26f)
    } else {
        val placeholderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = if (isLight) 0xFFE5E2DA.toInt() else 0xFF242428.toInt()
        }
        canvas.drawRoundRect(artRect, 26f, 26f, placeholderPaint)
    }

    val metaX = padX + artSize + 34f
    val metaWidth = (w - padX - metaX).toInt().coerceAtLeast(100)
    val titlePaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
        color = primaryArgb
        textSize = 44f
        typeface = figtreeBold
    }
    val artistPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
        color = mutedArgb
        textSize = 34f
        typeface = figtreeMedium
    }
    val ellipsizedTitle = android.text.TextUtils.ellipsize(track.title, titlePaint, metaWidth.toFloat(), android.text.TextUtils.TruncateAt.END)
    val ellipsizedArtist = android.text.TextUtils.ellipsize(track.artist, artistPaint, metaWidth.toFloat(), android.text.TextUtils.TruncateAt.END)
    canvas.drawText(ellipsizedTitle.toString(), metaX, padTop + 62f, titlePaint)
    canvas.drawText(ellipsizedArtist.toString(), metaX, padTop + 112f, artistPaint)

    // 3) Selected lyric lines (StaticLayout for crisp Unicode/Sinhala shaping + shrink-to-fit)
    val lyricsTop = padTop + artSize + if (aspect == LyricCardAspect.STORY) 90f else 62f
    val lyricsBottom = h - padBottom - if (showWordmark) 88f else 24f
    val maxLyricsHeight = (lyricsBottom - lyricsTop).coerceAtLeast(120f)
    val joinedLyrics = lines.joinToString("\n")

    var chosenSize = if (aspect == LyricCardAspect.STORY) 78f else 62f
    var chosenLayout: StaticLayout? = null
    while (chosenSize >= 30f) {
        val lp = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            color = primaryArgb
            textSize = chosenSize
            typeface = figtreeBold
        }
        val layout = StaticLayout.Builder
            .obtain(joinedLyrics, 0, joinedLyrics.length, lp, contentWidth)
            .setAlignment(Layout.Alignment.ALIGN_NORMAL)
            .setLineSpacing(chosenSize * 0.14f, 1.0f)
            .setIncludePad(true)
            .build()
        chosenLayout = layout
        if (layout.height <= maxLyricsHeight) break
        chosenSize -= 4f
    }

    chosenLayout?.let { layout ->
        val drawY = lyricsTop + ((maxLyricsHeight - layout.height).coerceAtLeast(0f) * 0.48f)
        canvas.save()
        canvas.translate(padX, drawY)
        layout.draw(canvas)
        canvas.restore()
    }

    // 4) Whisper-quiet SONORA micro-wordmark in Unbounded at bottom right
    if (showWordmark) {
        val wmPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            color = ColorUtils.setAlphaComponent(primaryArgb, if (isLight) 128 else 148)
            textSize = 26f
            typeface = unboundedBold
            letterSpacing = 0.18f
            textAlign = Paint.Align.RIGHT
        }
        canvas.drawText("SONORA", w - padX, h - padBottom, wmPaint)
    }

    bmp
}

private suspend fun loadSoftwareArtwork(context: Context, url: String?, sizePx: Int): Bitmap? {
    if (url.isNullOrBlank()) return null
    return runCatching {
        val req = ImageRequest.Builder(context)
            .data(url)
            .size(sizePx)
            .allowHardware(false)
            .build()
        val res = context.imageLoader.execute(req)
        (res as? SuccessResult)?.drawable?.let { (it as? BitmapDrawable)?.bitmap }
    }.getOrNull()
}

private fun drawRoundedCenterCropBitmap(canvas: Canvas, src: Bitmap, dst: RectF, radius: Float) {
    val shader = BitmapShader(src, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP)
    val scale = maxOf(dst.width() / src.width.toFloat(), dst.height() / src.height.toFloat())
    val dx = dst.left + (dst.width() - src.width * scale) * 0.5f
    val dy = dst.top + (dst.height() - src.height * scale) * 0.5f
    val matrix = Matrix().apply {
        setScale(scale, scale)
        postTranslate(dx, dy)
    }
    shader.setLocalMatrix(matrix)
    val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { this.shader = shader }
    canvas.drawRoundRect(dst, radius, radius, paint)
}

private suspend fun shareLyricCardPng(
    context: Context,
    track: NativeTrackItem,
    lines: List<String>,
    aspect: LyricCardAspect,
    style: LyricCardStyle,
    palette: List<Color>,
    showWordmark: Boolean
): Boolean = withContext(Dispatchers.IO) {
    runCatching {
        val bmp = renderLyricCardBitmap(context, track, lines, aspect, style, palette, showWordmark)
        val dir = File(context.cacheDir, "shared_cards").apply { mkdirs() }
        val file = File(dir, "lyric_card.png")
        FileOutputStream(file).use { out ->
            bmp.compress(Bitmap.CompressFormat.PNG, 100, out)
        }
        bmp.recycle()
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
        val intent = Intent(Intent.ACTION_SEND).apply {
            type = "image/png"
            putExtra(Intent.EXTRA_STREAM, uri)
            putExtra(Intent.EXTRA_TEXT, "\"${lines.joinToString(" / ")}\" — ${track.title} by ${track.artist}")
            clipData = android.content.ClipData.newRawUri("Lyric Card", uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        withContext(Dispatchers.Main) {
            context.startActivity(Intent.createChooser(intent, "Share Lyric Card"))
        }
        true
    }.getOrDefault(false)
}

private suspend fun saveLyricCardToGallery(
    context: Context,
    track: NativeTrackItem,
    lines: List<String>,
    aspect: LyricCardAspect,
    style: LyricCardStyle,
    palette: List<Color>,
    showWordmark: Boolean
): Boolean = withContext(Dispatchers.IO) {
    runCatching {
        val bmp = renderLyricCardBitmap(context, track, lines, aspect, style, palette, showWordmark)
        try {
            val filename = "sonora_lyric_${System.currentTimeMillis()}.png"
            val values = ContentValues().apply {
                put(MediaStore.Images.Media.DISPLAY_NAME, filename)
                put(MediaStore.Images.Media.MIME_TYPE, "image/png")
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/SONORA")
                    put(MediaStore.Images.Media.IS_PENDING, 1)
                }
            }
            val resolver = context.contentResolver
            val uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
                ?: return@runCatching false
            resolver.openOutputStream(uri)?.use { out ->
                bmp.compress(Bitmap.CompressFormat.PNG, 100, out)
            } ?: return@runCatching false
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                values.clear()
                values.put(MediaStore.Images.Media.IS_PENDING, 0)
                resolver.update(uri, values, null, null)
            }
            true
        } finally {
            bmp.recycle()
        }
    }.getOrDefault(false)
}
