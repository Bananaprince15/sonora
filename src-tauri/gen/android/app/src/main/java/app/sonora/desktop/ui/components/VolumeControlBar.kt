package app.sonora.desktop.ui.components

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioManager
import android.view.HapticFeedbackConstants
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import app.sonora.desktop.ui.icons.PhIcon
import app.sonora.desktop.ui.icons.SonoraIcons
import kotlin.math.roundToInt

/**
 * Minimal horizontal Now Playing volume bar bidirectionally synced with Android
 * `AudioManager.STREAM_MUSIC`. Registers `VOLUME_CHANGED_ACTION` receiver ONLY while
 * composed (Now Playing open) and unregisters cleanly on close.
 */
@Composable
fun VolumeControlBar(
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    val view = LocalView.current
    val audioManager = remember(context) {
        context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
    }
    val maxVolume = remember(audioManager) {
        (audioManager?.getStreamMaxVolume(AudioManager.STREAM_MUSIC) ?: 15).coerceAtLeast(1)
    }

    var dragging by remember { mutableStateOf(false) }
    var targetFraction by remember {
        val current = audioManager?.getStreamVolume(AudioManager.STREAM_MUSIC) ?: maxVolume / 2
        mutableFloatStateOf((current.toFloat() / maxVolume.toFloat()).coerceIn(0f, 1f))
    }
    var lastHitStep by remember { mutableIntStateOf(-1) }

    val smoothFraction by animateFloatAsState(
        targetValue = targetFraction,
        animationSpec = if (dragging) spring(stiffness = Spring.StiffnessHigh) else spring(stiffness = Spring.StiffnessMediumLow),
        label = "volume_smooth"
    )
    val trackHeight by animateDpAsState(
        targetValue = if (dragging) 8.dp else 4.dp,
        animationSpec = spring(dampingRatio = 0.72f, stiffness = Spring.StiffnessMedium),
        label = "volume_track_h"
    )

    fun applyVolumeFraction(f: Float) {
        val clamped = f.coerceIn(0f, 1f)
        targetFraction = clamped
        val step = (clamped * maxVolume).roundToInt().coerceIn(0, maxVolume)
        if (step != lastHitStep && (step == 0 || step == maxVolume)) {
            view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
        }
        lastHitStep = step
        runCatching {
            audioManager?.setStreamVolume(AudioManager.STREAM_MUSIC, step, 0)
        }
    }

    DisposableEffect(context, audioManager, maxVolume) {
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(ctx: Context?, intent: Intent?) {
                if (intent?.action == "android.media.VOLUME_CHANGED_ACTION" && !dragging) {
                    val vol = audioManager?.getStreamVolume(AudioManager.STREAM_MUSIC) ?: return
                    targetFraction = (vol.toFloat() / maxVolume.toFloat()).coerceIn(0f, 1f)
                }
            }
        }
        val filter = IntentFilter("android.media.VOLUME_CHANGED_ACTION")
        ContextCompat.registerReceiver(context, receiver, filter, ContextCompat.RECEIVER_EXPORTED)
        onDispose {
            runCatching { context.unregisterReceiver(receiver) }
        }
    }

    Row(
        modifier = modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Box(
            modifier = Modifier
                .size(28.dp)
                .clickable { applyVolumeFraction(0f) },
            contentAlignment = Alignment.Center
        ) {
            PhIcon(
                resId = if (smoothFraction <= 0.02f) SonoraIcons.VolumeMute else SonoraIcons.VolumeLow,
                contentDescription = "Mute",
                tint = Color.White.copy(alpha = 0.56f),
                size = 16.dp
            )
        }
        Spacer(Modifier.width(8.dp))
        Box(
            modifier = Modifier
                .weight(1f)
                .height(24.dp)
                .pointerInput(maxVolume) {
                    detectTapGestures { offset ->
                        applyVolumeFraction(offset.x / size.width.toFloat())
                    }
                }
                .pointerInput(maxVolume) {
                    detectHorizontalDragGestures(
                        onDragStart = { offset ->
                            dragging = true
                            applyVolumeFraction(offset.x / size.width.toFloat())
                        },
                        onHorizontalDrag = { change, _ ->
                            change.consume()
                            applyVolumeFraction(change.position.x / size.width.toFloat())
                        },
                        onDragEnd = { dragging = false },
                        onDragCancel = { dragging = false }
                    )
                },
            contentAlignment = Alignment.Center
        ) {
            Canvas(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(trackHeight)
            ) {
                val r = size.height / 2f
                drawRoundRect(
                    color = Color.White.copy(alpha = 0.20f),
                    topLeft = Offset.Zero,
                    size = Size(size.width, size.height),
                    cornerRadius = CornerRadius(r, r)
                )
                val fillW = (size.width * smoothFraction).coerceIn(0f, size.width)
                if (fillW > 0f) {
                    drawRoundRect(
                        color = Color.White.copy(alpha = if (dragging) 0.96f else 0.72f),
                        topLeft = Offset.Zero,
                        size = Size(fillW, size.height),
                        cornerRadius = CornerRadius(r, r)
                    )
                }
            }
        }
        Spacer(Modifier.width(8.dp))
        Box(
            modifier = Modifier
                .size(28.dp)
                .clickable { applyVolumeFraction(1f) },
            contentAlignment = Alignment.Center
        ) {
            PhIcon(
                resId = SonoraIcons.VolumeHigh,
                contentDescription = "Max Volume",
                tint = Color.White.copy(alpha = 0.56f),
                size = 16.dp
            )
        }
    }
}
