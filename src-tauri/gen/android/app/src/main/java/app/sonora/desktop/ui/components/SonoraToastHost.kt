package app.sonora.desktop.ui.components

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import app.sonora.desktop.ui.theme.LocalSonoraColors
import app.sonora.desktop.ui.theme.specularGlass
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.util.concurrent.atomic.AtomicLong

data class SonoraToastEvent(
    val id: Long = nextId.incrementAndGet(),
    val message: String,
    val actionLabel: String? = null,
    val durationMs: Long = if (actionLabel != null) 4_000L else 2_400L,
    val onAction: (() -> Unit)? = null,
    val onExpired: (() -> Unit)? = null
) {
    companion object {
        private val nextId = AtomicLong(1L)
    }
}

@Stable
class SonoraToastController(private val scope: CoroutineScope) {
    var activeEvent by mutableStateOf<SonoraToastEvent?>(null)
        private set

    private var timerJob: Job? = null

    fun show(
        message: String,
        actionLabel: String? = null,
        durationMs: Long = if (actionLabel != null) 4_000L else 2_400L,
        onAction: (() -> Unit)? = null,
        onExpired: (() -> Unit)? = null
    ) {
        showEvent(
            SonoraToastEvent(
                message = message,
                actionLabel = actionLabel,
                durationMs = durationMs,
                onAction = onAction,
                onExpired = onExpired
            )
        )
    }

    fun showEvent(event: SonoraToastEvent) {
        val previous = activeEvent
        timerJob?.cancel()
        if (previous != null && previous.id != event.id) {
            previous.onExpired?.invoke()
        }
        activeEvent = event
        timerJob = scope.launch {
            delay(event.durationMs)
            if (activeEvent?.id == event.id) {
                activeEvent = null
                event.onExpired?.invoke()
            }
        }
    }

    fun triggerAction() {
        val current = activeEvent ?: return
        timerJob?.cancel()
        activeEvent = null
        current.onAction?.invoke()
    }

    fun dismiss() {
        val current = activeEvent ?: return
        timerJob?.cancel()
        activeEvent = null
        current.onExpired?.invoke()
    }
}

/**
 * Unified floating specular-glass toast host positioned cleanly above the bottom floating dock.
 * Supports 4-second Undo actions with deferred destructive side effects via `onExpired`.
 */
@Composable
fun SonoraToastHost(
    controller: SonoraToastController,
    bottomPadding: Dp = 90.dp,
    modifier: Modifier = Modifier
) {
    val colors = LocalSonoraColors.current
    val event = controller.activeEvent

    AnimatedVisibility(
        visible = event != null,
        enter = slideInVertically(initialOffsetY = { it / 2 }) + fadeIn(),
        exit = slideOutVertically(targetOffsetY = { it / 2 }) + fadeOut(),
        modifier = modifier
            .navigationBarsPadding()
            .padding(start = 20.dp, end = 20.dp, bottom = bottomPadding)
    ) {
        if (event != null) {
            Row(
                modifier = Modifier
                    .specularGlass(RoundedCornerShape(14.dp), fillColor = Color(0xEC161619))
                    .padding(horizontal = 16.dp, vertical = 11.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(14.dp)
            ) {
                Text(
                    text = event.message,
                    style = MaterialTheme.typography.labelLarge,
                    color = Color.White,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f, fill = false)
                )
                if (!event.actionLabel.isNullOrBlank() && event.onAction != null) {
                    Text(
                        text = event.actionLabel,
                        style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.Bold),
                        color = colors.accent,
                        modifier = Modifier.clickable { controller.triggerAction() }
                    )
                }
            }
        }
    }
}
