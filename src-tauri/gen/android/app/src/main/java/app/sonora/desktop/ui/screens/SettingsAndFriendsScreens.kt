package app.sonora.desktop.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.sonora.desktop.RemoteServerPrefs
import app.sonora.desktop.SonoraMediaCache
import app.sonora.desktop.SonoraPlaybackCoordinator
import app.sonora.desktop.data.SonoraPreferences
import app.sonora.desktop.ui.components.DETAIL_TOP_CLEARANCE
import app.sonora.desktop.ui.components.FloatingBackButton
import app.sonora.desktop.ui.icons.PhIcon
import app.sonora.desktop.ui.icons.SonoraIcons
import app.sonora.desktop.ui.theme.AccentOption
import app.sonora.desktop.ui.theme.GroupedSurface
import app.sonora.desktop.ui.theme.LocalSonoraColors
import app.sonora.desktop.ui.theme.OledBlack
import app.sonora.desktop.ui.theme.SecondarySurface
import app.sonora.desktop.ui.theme.tabular
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

@Composable
fun SettingsScreen(
    accentOption: AccentOption,
    chartRegion: String,
    hideDjRemixes: Boolean,
    onBack: () -> Unit,
    onOpenSpotifyImport: () -> Unit,
    onShowToast: (String) -> Unit
) {
    val colors = LocalSonoraColors.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var codec by remember { mutableStateOf(RemoteServerPrefs.getCodecPreference(context)) }
    var crossfadeSec by remember { mutableIntStateOf(RemoteServerPrefs.getCrossfadeMs(context) / 1000) }
    var normalization by remember { mutableStateOf(RemoteServerPrefs.getNormalizationEnabled(context)) }
    var cacheCapMb by remember { mutableStateOf(SonoraMediaCache.getCacheCapMb(context)) }
    var cacheSizeLabel by remember {
        mutableStateOf(
            String.format("%.1f MB", SonoraMediaCache.getCacheUsageBytes(context) / (1024.0 * 1024.0))
        )
    }

    Box(modifier = Modifier.fillMaxSize().background(OledBlack)) {
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(top = DETAIL_TOP_CLEARANCE, bottom = 112.dp, start = 16.dp, end = 16.dp)
        ) {
            item(key = "set_header") {
                Text(
                    text = "Settings",
                    style = MaterialTheme.typography.headlineLarge,
                    modifier = Modifier
                        .statusBarsPadding()
                        .padding(bottom = 18.dp)
                )
            }

            item(key = "set_appearance") {
                SectionLabel("APPEARANCE")
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(22.dp))
                        .background(GroupedSurface)
                        .padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Text("Accent Color", style = MaterialTheme.typography.bodyLarge)
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                        AccentOption.entries.forEach { option ->
                            val selected = option == accentOption
                            Row(
                                modifier = Modifier
                                    .weight(1f)
                                    .clip(RoundedCornerShape(12.dp))
                                    .background(if (selected) Color(0xFF28282E) else SecondarySurface)
                                    .clickable {
                                        scope.launch(Dispatchers.IO) {
                                            SonoraPreferences.setAccentOption(context, option)
                                        }
                                    }
                                    .padding(horizontal = 12.dp, vertical = 12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.Center
                            ) {
                                Box(Modifier.size(12.dp).clip(CircleShape).background(option.color))
                                Spacer(Modifier.width(8.dp))
                                Text(option.label, style = MaterialTheme.typography.labelLarge)
                            }
                        }
                    }
                    HorizontalDivider(color = colors.divider)
                    Text("Chart Region", style = MaterialTheme.typography.bodyLarge)
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
                        listOf("global" to "Global", "lk" to "LK", "in" to "India", "gb" to "UK").forEach { (k, label) ->
                            ChipChoice(label, chartRegion == k, Modifier.weight(1f)) {
                                scope.launch(Dispatchers.IO) { SonoraPreferences.setChartRegion(context, k) }
                            }
                        }
                    }
                    HorizontalDivider(color = colors.divider)
                    ToggleRow("Hide DJ Mixes & Remixes", "Keep charts and mixes focused on originals", hideDjRemixes) { checked ->
                        scope.launch(Dispatchers.IO) { SonoraPreferences.setHideDjRemixes(context, checked) }
                    }
                }
                Spacer(Modifier.height(20.dp))
            }

            item(key = "set_audio") {
                SectionLabel("AUDIO & PLAYBACK")
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(22.dp))
                        .background(GroupedSurface)
                        .padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Text("Audio Codec Preference", style = MaterialTheme.typography.bodyLarge)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        ChipChoice("Opus 48 kHz", codec == RemoteServerPrefs.CODEC_OPUS, Modifier.weight(1f)) {
                            codec = RemoteServerPrefs.setCodecPreference(context, RemoteServerPrefs.CODEC_OPUS)
                        }
                        ChipChoice("AAC", codec == RemoteServerPrefs.CODEC_AAC, Modifier.weight(1f)) {
                            codec = RemoteServerPrefs.setCodecPreference(context, RemoteServerPrefs.CODEC_AAC)
                        }
                    }
                    HorizontalDivider(color = colors.divider)
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column(Modifier.weight(1f)) {
                            Text("Crossfade", style = MaterialTheme.typography.bodyLarge)
                            Text("${crossfadeSec}s smooth transition", style = MaterialTheme.typography.bodySmall.tabular)
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            listOf(0, 5, 9, 12).forEach { s ->
                                ChipChoice("${s}s", crossfadeSec == s) {
                                    crossfadeSec = s
                                    RemoteServerPrefs.setCrossfadeMs(context, s * 1000)
                                }
                            }
                        }
                    }
                    HorizontalDivider(color = colors.divider)
                    ToggleRow("Volume Normalization", "Balance track loudness automatically", normalization) { checked ->
                        normalization = checked
                        RemoteServerPrefs.setNormalizationEnabled(context, checked)
                        SonoraPlaybackCoordinator.service?.applyDspSettings(
                            org.json.JSONObject().put("normalizationEnabled", checked)
                        )
                    }
                }
                Spacer(Modifier.height(20.dp))
            }

            item(key = "set_storage") {
                SectionLabel("STORAGE & LIBRARY")
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(22.dp))
                        .background(GroupedSurface)
                        .padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Text("Audio Cache Limit", style = MaterialTheme.typography.bodyLarge)
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
                        listOf(500L to "500 MB", 1024L to "1 GB", 2048L to "2 GB", 4096L to "4 GB").forEach { (mb, label) ->
                            ChipChoice(label, cacheCapMb == mb, Modifier.weight(1f)) {
                                cacheCapMb = mb
                                SonoraMediaCache.setCacheCapMb(context, mb)
                            }
                        }
                    }
                    HorizontalDivider(color = colors.divider)
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(Modifier.weight(1f)) {
                            Text("Clear Audio Cache", style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text("$cacheSizeLabel stream buffer · keeps downloads", style = MaterialTheme.typography.bodySmall.tabular, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                        Spacer(Modifier.width(10.dp))
                        Button(
                            onClick = {
                                scope.launch(Dispatchers.IO) {
                                    SonoraMediaCache.clearAudioCache(context)
                                    cacheSizeLabel = "0.0 MB"
                                }
                                onShowToast("Audio stream cache cleared")
                            },
                            shape = RoundedCornerShape(10.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = SecondarySurface, contentColor = colors.textPrimary),
                            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp)
                        ) {
                            Text("Clear", style = MaterialTheme.typography.labelLarge)
                        }
                    }
                    HorizontalDivider(color = colors.divider)
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable(onClick = onOpenSpotifyImport)
                            .padding(vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(Modifier.weight(1f)) {
                            Text("Import from Spotify", style = MaterialTheme.typography.bodyLarge)
                            Text("Link, CSV file, or plain text list", style = MaterialTheme.typography.bodySmall)
                        }
                        PhIcon(SonoraIcons.ChevronRight, null, tint = colors.textMuted, size = 16.dp)
                    }
                }
            }
        }
        FloatingBackButton(onClick = onBack, modifier = Modifier.align(Alignment.TopStart))
    }
}

@Composable
fun FriendsScreen(onBack: () -> Unit) {
    val colors = LocalSonoraColors.current
    Box(modifier = Modifier.fillMaxSize().background(OledBlack)) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .padding(top = DETAIL_TOP_CLEARANCE, start = 24.dp, end = 24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Text("Friends", style = MaterialTheme.typography.headlineLarge, modifier = Modifier.fillMaxWidth())
            Spacer(Modifier.height(48.dp))
            PhIcon(SonoraIcons.Friends, null, tint = colors.textMuted, size = 40.dp)
            Text("Social listening arrives in Phase 3", style = MaterialTheme.typography.titleMedium)
            Text(
                "Phase 1 migrates Home, Search, Library, and Floating Spatial Chrome to 100% native Jetpack Compose.",
                style = MaterialTheme.typography.bodySmall
            )
        }
        FloatingBackButton(onClick = onBack, modifier = Modifier.align(Alignment.TopStart))
    }
}

@Composable
private fun SectionLabel(text: String) {
    Text(
        text = text,
        style = MaterialTheme.typography.labelSmall,
        modifier = Modifier.padding(start = 6.dp, bottom = 8.dp)
    )
}

@Composable
private fun ChipChoice(
    label: String,
    selected: Boolean,
    modifier: Modifier = Modifier,
    onClick: () -> Unit
) {
    val colors = LocalSonoraColors.current
    Box(
        modifier = modifier
            .clip(RoundedCornerShape(10.dp))
            .background(if (selected) colors.accent else SecondarySurface)
            .clickable(onClick = onClick)
            .padding(horizontal = 10.dp, vertical = 8.dp),
        contentAlignment = Alignment.Center
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelMedium,
            color = if (selected) Color.White else colors.textSecondary,
            maxLines = 1
        )
    }
}

@Composable
private fun ToggleRow(
    title: String,
    subtitle: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit
) {
    val colors = LocalSonoraColors.current
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.bodyLarge)
            Text(subtitle, style = MaterialTheme.typography.bodySmall)
        }
        Spacer(Modifier.width(12.dp))
        Switch(
            checked = checked,
            onCheckedChange = onCheckedChange,
            colors = SwitchDefaults.colors(
                checkedThumbColor = Color.White,
                checkedTrackColor = colors.accent
            )
        )
    }
}
