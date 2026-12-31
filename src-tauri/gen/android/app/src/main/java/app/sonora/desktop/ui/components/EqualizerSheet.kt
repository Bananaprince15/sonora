package app.sonora.desktop.ui.components

import android.view.HapticFeedbackConstants
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectVerticalDragGestures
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
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.sonora.desktop.ui.theme.GroupedSurface
import app.sonora.desktop.ui.theme.LocalSonoraColors
import app.sonora.desktop.ui.theme.SecondarySurface
import app.sonora.desktop.ui.theme.tabular
import app.sonora.desktop.viewmodel.EqUiState
import kotlin.math.roundToInt

/**
 * Native 10-band DynamicsProcessing Equalizer & Limiter sheet with
 * vertical glass sliders (32 Hz – 16 kHz, -8 dB to +8 dB), Bass Boost, presets,
 * active audio route indicator, and per-device Auto-Switch EQ toggle.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun EqualizerSheet(
    eqState: EqUiState,
    onDismiss: () -> Unit,
    onUpdateEq: (EqUiState) -> Unit,
    onSelectPreset: (String) -> Unit,
    onToggleAutoSwitchByDevice: (Boolean) -> Unit
) {
    val colors = LocalSonoraColors.current
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val presetNames = remember { EqUiState.PRESETS.keys.toList() + "Custom" }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = GroupedSurface.copy(alpha = 0.96f),
        contentColor = Color.White
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(horizontal = 20.dp, vertical = 6.dp)
        ) {
            // Title + Master Toggle
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Column {
                    Text("10-Band Equalizer", style = MaterialTheme.typography.titleMedium)
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Box(
                            modifier = Modifier
                                .size(6.dp)
                                .clip(CircleShape)
                                .background(if (eqState.limiterActive) Color(0xFF30D158) else colors.textMuted)
                        )
                        Text(
                            text = "${eqState.activeRouteLabel} · ${if (eqState.limiterActive) "Limiter Active (-0.3 dB)" else "Limiter Ready (-0.3 dB)"}",
                            style = MaterialTheme.typography.labelSmall.tabular,
                            color = colors.textMuted
                        )
                    }
                }
                Switch(
                    checked = eqState.enabled,
                    onCheckedChange = { onUpdateEq(eqState.copy(enabled = it)) },
                    colors = SwitchDefaults.colors(
                        checkedTrackColor = colors.accent,
                        checkedThumbColor = Color.White
                    )
                )
            }

            Spacer(Modifier.height(14.dp))

            // Preset chips (rounded rectangles, zero pills)
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                items(presetNames) { name ->
                    val selected = eqState.presetName.equals(name, ignoreCase = true)
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(10.dp))
                            .background(if (selected) colors.accent else SecondarySurface)
                            .clickable {
                                if (name != "Custom") onSelectPreset(name)
                            }
                            .padding(horizontal = 13.dp, vertical = 8.dp)
                    ) {
                        Text(
                            text = name,
                            style = MaterialTheme.typography.labelMedium.copy(
                                fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium
                            ),
                            color = if (selected) Color.White else colors.textSecondary
                        )
                    }
                }
            }

            Spacer(Modifier.height(20.dp))

            // 10 vertical band sliders
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(16.dp))
                    .background(SecondarySurface.copy(alpha = 0.7f))
                    .padding(horizontal = 8.dp, vertical = 14.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                eqState.bandsDb.forEachIndexed { idx, valueDb ->
                    VerticalEqSlider(
                        label = EqUiState.BAND_LABELS.getOrElse(idx) { "" },
                        valueDb = valueDb,
                        enabled = eqState.enabled,
                        accentColor = colors.accent,
                        modifier = Modifier.weight(1f),
                        onValueChange = { nextDb ->
                            val updatedBands = eqState.bandsDb.toMutableList().apply {
                                this[idx] = nextDb
                            }
                            onUpdateEq(
                                eqState.copy(
                                    enabled = true,
                                    presetName = "Custom",
                                    bandsDb = updatedBands
                                )
                            )
                        }
                    )
                }
            }

            Spacer(Modifier.height(16.dp))

            // Bass Boost
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text("Bass Boost", style = MaterialTheme.typography.bodyMedium, color = Color.White)
                Text(
                    "+%.1f dB".format(eqState.bassBoostDb),
                    style = MaterialTheme.typography.labelMedium.tabular,
                    color = colors.textMuted
                )
            }
            Slider(
                value = eqState.bassBoostDb,
                onValueChange = { onUpdateEq(eqState.copy(enabled = eqState.enabled || it > 0.05f, bassBoostDb = it)) },
                valueRange = 0f..6f,
                colors = SliderDefaults.colors(
                    thumbColor = Color.White,
                    activeTrackColor = colors.accent,
                    inactiveTrackColor = Color.White.copy(alpha = 0.16f)
                )
            )

            HorizontalDivider(color = colors.divider)
            Spacer(Modifier.height(8.dp))

            // Auto-switch EQ by output device
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("Auto-Switch EQ by Device", style = MaterialTheme.typography.bodyMedium, color = Color.White)
                    Text(
                        "Remember separate tuning for Speaker, Bluetooth & USB DAC.",
                        style = MaterialTheme.typography.labelSmall,
                        color = colors.textMuted
                    )
                }
                Spacer(Modifier.width(12.dp))
                Switch(
                    checked = eqState.autoSwitchByDevice,
                    onCheckedChange = onToggleAutoSwitchByDevice,
                    colors = SwitchDefaults.colors(
                        checkedTrackColor = colors.accent,
                        checkedThumbColor = Color.White
                    )
                )
            }
            Spacer(Modifier.height(12.dp))
        }
    }
}

@Composable
private fun VerticalEqSlider(
    label: String,
    valueDb: Float,
    enabled: Boolean,
    accentColor: Color,
    modifier: Modifier = Modifier,
    onValueChange: (Float) -> Unit
) {
    val view = LocalView.current
    var lastRounded by remember { mutableIntStateOf(valueDb.roundToInt()) }

    Column(
        modifier = modifier,
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Text(
            text = if (valueDb > 0.05f) "+${valueDb.roundToInt()}" else "${valueDb.roundToInt()}",
            style = MaterialTheme.typography.labelSmall.tabular.copy(fontSize = 10.sp),
            color = if (enabled) Color.White.copy(alpha = 0.78f) else Color.White.copy(alpha = 0.35f)
        )
        Spacer(Modifier.height(6.dp))
        Box(
            modifier = Modifier
                .width(28.dp)
                .height(152.dp)
                .pointerInput(Unit) {
                    detectTapGestures { offset ->
                        val frac = 1f - (offset.y / size.height.toFloat()).coerceIn(0f, 1f)
                        val db = ((frac * 16f) - 8f).coerceIn(-8f, 8f)
                        view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                        onValueChange(db)
                    }
                }
                .pointerInput(Unit) {
                    detectVerticalDragGestures { change, _ ->
                        change.consume()
                        val frac = 1f - (change.position.y / size.height.toFloat()).coerceIn(0f, 1f)
                        val db = ((frac * 16f) - 8f).coerceIn(-8f, 8f)
                        val r = db.roundToInt()
                        if (r != lastRounded) {
                            lastRounded = r
                            if (r == 0) view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                        }
                        onValueChange(db)
                    }
                },
            contentAlignment = Alignment.Center
        ) {
            Canvas(modifier = Modifier.size(width = 6.dp, height = 148.dp)) {
                val r = size.width / 2f
                val midY = size.height / 2f
                drawRoundRect(
                    color = Color.White.copy(alpha = 0.14f),
                    topLeft = Offset.Zero,
                    size = size,
                    cornerRadius = CornerRadius(r, r)
                )
                val normalized = (valueDb / 8f).coerceIn(-1f, 1f)
                val activeTop = if (normalized >= 0f) midY - (midY * normalized) else midY
                val activeH = (midY * kotlin.math.abs(normalized)).coerceAtLeast(2f)
                drawRoundRect(
                    color = if (enabled) accentColor else Color.White.copy(alpha = 0.3f),
                    topLeft = Offset(0f, activeTop),
                    size = Size(size.width, activeH),
                    cornerRadius = CornerRadius(r, r)
                )
                val thumbY = midY - (midY * normalized)
                drawCircle(
                    color = if (enabled) Color.White else Color.White.copy(alpha = 0.45f),
                    radius = 7.dp.toPx(),
                    center = Offset(size.width / 2f, thumbY)
                )
            }
        }
        Spacer(Modifier.height(6.dp))
        Text(
            text = label,
            style = MaterialTheme.typography.labelSmall.tabular.copy(fontSize = 10.sp),
            color = Color.White.copy(alpha = 0.56f),
            maxLines = 1
        )
    }
}
