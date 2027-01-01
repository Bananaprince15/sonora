package app.sonora.desktop.ui.components

import android.content.Context
import android.content.Intent
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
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
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.sonora.desktop.ui.icons.PhIcon
import app.sonora.desktop.ui.icons.SonoraIcons
import app.sonora.desktop.ui.theme.GroupedSurface
import app.sonora.desktop.ui.theme.LocalSonoraColors
import app.sonora.desktop.ui.theme.SecondarySurface

private data class AudioOutputInfo(
    val label: String,
    val iconRes: Int,
    val kind: String
)

private fun queryConnectedOutputs(context: Context): List<AudioOutputInfo> {
    val mgr = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        ?: return listOf(AudioOutputInfo("Phone Speaker", SonoraIcons.VolumeHigh, "speaker"))
    val devices = runCatching { mgr.getDevices(AudioManager.GET_DEVICES_OUTPUTS) }.getOrNull().orEmpty()
    val outputs = mutableListOf<AudioOutputInfo>()
    var hasUsb = false
    var hasWired = false
    var hasBt = false
    for (d in devices) {
        val rawName = d.productName?.toString()?.trim().orEmpty()
        when (d.type) {
            AudioDeviceInfo.TYPE_USB_DEVICE,
            AudioDeviceInfo.TYPE_USB_HEADSET,
            AudioDeviceInfo.TYPE_USB_ACCESSORY -> {
                if (!hasUsb) {
                    hasUsb = true
                    outputs.add(
                        AudioOutputInfo(
                            label = rawName.ifBlank { "USB-C DAC" },
                            iconRes = SonoraIcons.Usb,
                            kind = "usb"
                        )
                    )
                }
            }
            AudioDeviceInfo.TYPE_WIRED_HEADSET,
            AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
            AudioDeviceInfo.TYPE_LINE_ANALOG -> {
                if (!hasWired) {
                    hasWired = true
                    outputs.add(
                        AudioOutputInfo(
                            label = "Wired Headphones",
                            iconRes = SonoraIcons.Headphones,
                            kind = "wired"
                        )
                    )
                }
            }
            AudioDeviceInfo.TYPE_BLUETOOTH_A2DP,
            AudioDeviceInfo.TYPE_BLUETOOTH_SCO -> {
                if (!hasBt) {
                    hasBt = true
                    outputs.add(
                        AudioOutputInfo(
                            label = rawName.ifBlank { "Bluetooth Audio" },
                            iconRes = SonoraIcons.Bluetooth,
                            kind = "bt"
                        )
                    )
                }
            }
            else -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
                    (d.type == AudioDeviceInfo.TYPE_BLE_HEADSET || d.type == AudioDeviceInfo.TYPE_BLE_SPEAKER) &&
                    !hasBt
                ) {
                    hasBt = true
                    outputs.add(
                        AudioOutputInfo(
                            label = rawName.ifBlank { "Bluetooth Audio" },
                            iconRes = SonoraIcons.Bluetooth,
                            kind = "bt"
                        )
                    )
                }
            }
        }
    }
    outputs.add(AudioOutputInfo("Phone Speaker", SonoraIcons.VolumeHigh, "speaker"))
    return outputs
}

private fun pickActiveOutput(outputs: List<AudioOutputInfo>): AudioOutputInfo =
    outputs.firstOrNull { it.kind == "usb" }
        ?: outputs.firstOrNull { it.kind == "wired" }
        ?: outputs.firstOrNull { it.kind == "bt" }
        ?: outputs.first()

/**
 * Quiet, borderless live audio output indicator wired to `AudioManager.registerAudioDeviceCallback`.
 * Tapping launches Android's native System Media Output Switcher dialog, falling back cleanly
 * to an in-app output & volume sheet if the OEM ROM does not expose the system dialog.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AudioRouteIndicator(
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    val colors = LocalSonoraColors.current
    var outputs by remember(context) { mutableStateOf(queryConnectedOutputs(context)) }
    var fallbackSheetOpen by remember { mutableStateOf(false) }

    DisposableEffect(context) {
        val mgr = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        val handler = Handler(Looper.getMainLooper())
        val callback = object : AudioDeviceCallback() {
            override fun onAudioDevicesAdded(addedDevices: Array<out AudioDeviceInfo>?) {
                outputs = queryConnectedOutputs(context)
            }

            override fun onAudioDevicesRemoved(removedDevices: Array<out AudioDeviceInfo>?) {
                outputs = queryConnectedOutputs(context)
            }
        }
        runCatching { mgr?.registerAudioDeviceCallback(callback, handler) }
        onDispose {
            runCatching { mgr?.unregisterAudioDeviceCallback(callback) }
        }
    }

    val active = pickActiveOutput(outputs)

    Row(
        modifier = modifier
            .clip(RoundedCornerShape(10.dp))
            .clickable {
                val launched = runCatching {
                    val intent = Intent("com.android.systemui.action.LAUNCH_MEDIA_OUTPUT_DIALOG").apply {
                        putExtra("package_name", context.packageName)
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    context.startActivity(intent)
                }.isSuccess
                if (!launched) {
                    outputs = queryConnectedOutputs(context)
                    fallbackSheetOpen = true
                }
            }
            .padding(horizontal = 10.dp, vertical = 5.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp)
    ) {
        PhIcon(
            resId = active.iconRes,
            contentDescription = active.label,
            tint = Color.White.copy(alpha = 0.68f),
            size = 14.dp
        )
        Text(
            text = active.label,
            style = MaterialTheme.typography.labelMedium.copy(
                fontSize = 12.sp,
                fontWeight = FontWeight.Medium
            ),
            color = Color.White.copy(alpha = 0.68f),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
    }

    if (fallbackSheetOpen) {
        val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
        ModalBottomSheet(
            onDismissRequest = { fallbackSheetOpen = false },
            sheetState = sheetState,
            shape = RoundedCornerShape(topStart = 22.dp, topEnd = 22.dp),
            containerColor = GroupedSurface,
            contentColor = Color.White
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .navigationBarsPadding()
                    .padding(horizontal = 20.dp, vertical = 8.dp)
            ) {
                Text("Audio Output", style = MaterialTheme.typography.titleLarge, color = Color.White)
                Spacer(Modifier.height(12.dp))
                outputs.forEachIndexed { idx, out ->
                    val isSelected = out == active
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        PhIcon(
                            out.iconRes,
                            null,
                            tint = if (isSelected) colors.accent else Color.White.copy(alpha = 0.7f),
                            size = 20.dp
                        )
                        Spacer(Modifier.width(12.dp))
                        Text(
                            text = out.label,
                            style = MaterialTheme.typography.bodyLarge,
                            color = if (isSelected) colors.accent else Color.White,
                            modifier = Modifier.weight(1f)
                        )
                        if (isSelected) {
                            PhIcon(SonoraIcons.Check, "Active", tint = colors.accent, size = 18.dp)
                        }
                    }
                    if (idx < outputs.lastIndex) {
                        HorizontalDivider(thickness = 0.5.dp, color = colors.divider)
                    }
                }
                Spacer(Modifier.height(14.dp))
                VolumeControlBar()
                Spacer(Modifier.height(16.dp))
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(SecondarySurface)
                        .clickable {
                            fallbackSheetOpen = false
                            runCatching {
                                context.startActivity(
                                    Intent(Settings.ACTION_BLUETOOTH_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                )
                            }.onFailure {
                                runCatching {
                                    context.startActivity(
                                        Intent(Settings.ACTION_SOUND_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                    )
                                }
                            }
                        }
                        .padding(vertical = 12.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        text = "Open System Audio Settings",
                        style = MaterialTheme.typography.labelLarge,
                        color = Color.White
                    )
                }
                Spacer(Modifier.height(10.dp))
            }
        }
    }
}
