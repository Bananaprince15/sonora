package app.sonora.desktop.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import app.sonora.desktop.AmbientMixerState
import app.sonora.desktop.ui.icons.PhIcon
import app.sonora.desktop.ui.icons.SonoraIcons
import app.sonora.desktop.ui.theme.GroupedSurface
import app.sonora.desktop.ui.theme.LocalSonoraColors
import app.sonora.desktop.ui.theme.SecondarySurface
import app.sonora.desktop.ui.theme.tabular
import kotlinx.coroutines.delay
import kotlin.math.roundToInt

/**
 * Minimalist OLED Ambient Focus Mixer sheet driving `AmbientNoiseEngine` procedural
 * 48 kHz float stereo synthesis (Deep Brown, Warm Pink, Soft Rain).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FocusMixerSheet(
    state: AmbientMixerState,
    onUpdateLevels: (brown: Float, pink: Float, rain: Float, masterVol: Float, blendWithMusic: Boolean) -> Unit,
    onToggleSoloPlayPause: () -> Unit,
    onStopAll: () -> Unit,
    onSetTimerMinutes: (Int) -> Unit,
    onDismiss: () -> Unit
) {
    val colors = LocalSonoraColors.current
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var customTimerOpen by remember { mutableStateOf(false) }
    var customMinutesText by remember { mutableStateOf("30") }
    var nowMs by remember { mutableLongStateOf(System.currentTimeMillis()) }

    LaunchedEffect(state.timerEndAtMs) {
        if (state.timerEndAtMs > 0L) {
            while (true) {
                nowMs = System.currentTimeMillis()
                if (nowMs >= state.timerEndAtMs) break
                delay(1_000L)
            }
        }
    }

    val remainingSec = if (state.timerEndAtMs > nowMs) {
        ((state.timerEndAtMs - nowMs) / 1000L).coerceAtLeast(0L)
    } else 0L
    val countdownLabel = if (remainingSec > 0L) {
        val m = remainingSec / 60L
        val s = remainingSec % 60L
        "%d:%02d".format(m, s)
    } else null

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        shape = RoundedCornerShape(topStart = 22.dp, topEnd = 22.dp),
        containerColor = GroupedSurface,
        contentColor = Color.White
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(horizontal = 20.dp, vertical = 6.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    PhIcon(
                        resId = SonoraIcons.CloudRain,
                        contentDescription = null,
                        tint = if (state.isRunning) colors.accent else Color.White,
                        size = 22.dp
                    )
                    Column {
                        Text("Ambient Focus Mixer", style = MaterialTheme.typography.titleMedium)
                        Text(
                            text = when {
                                state.soloModeActive -> "Solo Focus · screen-off active"
                                state.isRunning && state.blendWithMusic -> "Blending under music"
                                else -> "48 kHz procedural DSP · zero audio files"
                            },
                            style = MaterialTheme.typography.labelSmall,
                            color = colors.textMuted
                        )
                    }
                }
                if (state.hasActiveLevels) {
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(10.dp))
                            .background(SecondarySurface)
                            .clickable(onClick = onStopAll)
                            .padding(horizontal = 12.dp, vertical = 7.dp)
                    ) {
                        Text("Stop", style = MaterialTheme.typography.labelMedium, color = colors.danger)
                    }
                }
            }

            Spacer(Modifier.height(16.dp))
            HorizontalDivider(color = colors.divider)
            Spacer(Modifier.height(14.dp))

            AmbientVoiceSlider(
                label = "Brown Noise",
                subtitle = "Deep warm low-end (~210 Hz)",
                value = state.brownLevel,
                accentColor = colors.accent,
                onValueChange = { onUpdateLevels(it, state.pinkLevel, state.rainLevel, state.masterVolume, state.blendWithMusic) }
            )
            Spacer(Modifier.height(10.dp))
            AmbientVoiceSlider(
                label = "Pink Noise",
                subtitle = "6-octave balanced warmth",
                value = state.pinkLevel,
                accentColor = colors.accent,
                onValueChange = { onUpdateLevels(state.brownLevel, it, state.rainLevel, state.masterVolume, state.blendWithMusic) }
            )
            Spacer(Modifier.height(10.dp))
            AmbientVoiceSlider(
                label = "Rain",
                subtitle = "Soft breeze & micro-droplets",
                value = state.rainLevel,
                accentColor = colors.accent,
                onValueChange = { onUpdateLevels(state.brownLevel, state.pinkLevel, it, state.masterVolume, state.blendWithMusic) }
            )

            Spacer(Modifier.height(8.dp))
            HorizontalDivider(color = colors.divider)
            Spacer(Modifier.height(12.dp))

            // Blend with Music toggle
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("Blend with Music", style = MaterialTheme.typography.bodyMedium, color = Color.White)
                    Text(
                        text = if (state.blendWithMusic) {
                            "Plays alongside music without stealing focus"
                        } else {
                            "Solo Focus Mode with lock-screen controls"
                        },
                        style = MaterialTheme.typography.labelSmall,
                        color = colors.textMuted
                    )
                }
                Spacer(Modifier.width(12.dp))
                Switch(
                    checked = state.blendWithMusic,
                    onCheckedChange = { blend ->
                        onUpdateLevels(state.brownLevel, state.pinkLevel, state.rainLevel, state.masterVolume, blend)
                    },
                    colors = SwitchDefaults.colors(
                        checkedTrackColor = colors.accent,
                        checkedThumbColor = Color.White
                    )
                )
            }

            Spacer(Modifier.height(8.dp))
            AmbientVoiceSlider(
                label = if (state.blendWithMusic) "Blend Volume" else "Master Volume",
                subtitle = null,
                value = state.masterVolume,
                accentColor = colors.accent,
                onValueChange = { onUpdateLevels(state.brownLevel, state.pinkLevel, state.rainLevel, it, state.blendWithMusic) }
            )

            if (!state.blendWithMusic && state.hasActiveLevels) {
                Spacer(Modifier.height(6.dp))
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(44.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .background(colors.accent)
                        .clickable(onClick = onToggleSoloPlayPause),
                    horizontalArrangement = Arrangement.Center,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    PhIcon(
                        resId = if (state.soloModeActive) SonoraIcons.PauseFill else SonoraIcons.PlayFill,
                        contentDescription = null,
                        tint = Color.White,
                        size = 18.dp
                    )
                    Spacer(Modifier.width(8.dp))
                    Text(
                        text = if (state.soloModeActive) "Pause Solo Focus" else "Resume Solo Focus",
                        style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.Bold),
                        color = Color.White
                    )
                }
            }

            Spacer(Modifier.height(12.dp))
            HorizontalDivider(color = colors.divider)
            Spacer(Modifier.height(12.dp))

            // Focus Timer Row
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text("Focus Timer", style = MaterialTheme.typography.bodyMedium, color = Color.White)
                Text(
                    text = countdownLabel ?: "Off (5s fade-out)",
                    style = MaterialTheme.typography.labelMedium.tabular,
                    color = if (countdownLabel != null) colors.accent else colors.textMuted
                )
            }
            Spacer(Modifier.height(10.dp))
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                listOf(25 to "25m", 45 to "45m", 60 to "60m").forEach { (mins, label) ->
                    TimerChip(
                        label = label,
                        active = false,
                        modifier = Modifier.weight(1f),
                        onClick = { onSetTimerMinutes(mins) }
                    )
                }
                TimerChip(
                    label = "Custom",
                    active = false,
                    modifier = Modifier.weight(1f),
                    onClick = { customTimerOpen = true }
                )
                if (countdownLabel != null) {
                    TimerChip(
                        label = "Off",
                        active = true,
                        modifier = Modifier.weight(0.8f),
                        onClick = { onSetTimerMinutes(0) }
                    )
                }
            }
            Spacer(Modifier.height(16.dp))
        }
    }

    if (customTimerOpen) {
        AlertDialog(
            onDismissRequest = { customTimerOpen = false },
            containerColor = GroupedSurface,
            title = { Text("Custom Focus Timer", color = Color.White) },
            text = {
                OutlinedTextField(
                    value = customMinutesText,
                    onValueChange = { raw -> customMinutesText = raw.filter { it.isDigit() }.take(3) },
                    label = { Text("Minutes (1–240)") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    modifier = Modifier.fillMaxWidth()
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    val mins = customMinutesText.toIntOrNull()?.coerceIn(1, 240) ?: 30
                    onSetTimerMinutes(mins)
                    customTimerOpen = false
                }) {
                    Text("Start", color = colors.accent)
                }
            },
            dismissButton = {
                TextButton(onClick = { customTimerOpen = false }) {
                    Text("Cancel", color = colors.textSecondary)
                }
            }
        )
    }
}

@Composable
private fun AmbientVoiceSlider(
    label: String,
    subtitle: String?,
    value: Float,
    accentColor: Color,
    onValueChange: (Float) -> Unit
) {
    val colors = LocalSonoraColors.current
    Column(modifier = Modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Column {
                Text(label, style = MaterialTheme.typography.bodyMedium, color = Color.White)
                if (!subtitle.isNullOrBlank()) {
                    Text(subtitle, style = MaterialTheme.typography.labelSmall, color = colors.textMuted)
                }
            }
            Text(
                text = "${(value * 100f).roundToInt()}%",
                style = MaterialTheme.typography.labelMedium.tabular,
                color = if (value > 0.005f) Color.White else colors.textMuted
            )
        }
        Slider(
            value = value,
            onValueChange = { onValueChange(it.coerceIn(0f, 1f)) },
            valueRange = 0f..1f,
            colors = SliderDefaults.colors(
                thumbColor = Color.White,
                activeTrackColor = accentColor,
                inactiveTrackColor = Color.White.copy(alpha = 0.16f)
            )
        )
    }
}

@Composable
private fun TimerChip(
    label: String,
    active: Boolean,
    modifier: Modifier = Modifier,
    onClick: () -> Unit
) {
    val colors = LocalSonoraColors.current
    Box(
        modifier = modifier
            .height(36.dp)
            .clip(RoundedCornerShape(10.dp))
            .background(if (active) colors.accent else SecondarySurface)
            .clickable(onClick = onClick),
        contentAlignment = Alignment.Center
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelMedium.tabular.copy(
                fontWeight = if (active) FontWeight.Bold else FontWeight.Medium
            ),
            color = if (active) Color.White else colors.textSecondary
        )
    }
}
