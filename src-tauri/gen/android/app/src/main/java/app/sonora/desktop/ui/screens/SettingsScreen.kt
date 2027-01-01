package app.sonora.desktop.ui.screens

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.sonora.desktop.BuildConfig
import app.sonora.desktop.OfflineDownloadManager
import app.sonora.desktop.OpenSubsonicClient
import app.sonora.desktop.OpenSubsonicConfig
import app.sonora.desktop.PlaybackLogBuffer
import app.sonora.desktop.SonoraMediaCache
import app.sonora.desktop.data.SonoraBackupManager
import app.sonora.desktop.data.SonoraPreferences
import app.sonora.desktop.data.SonoraSettingsSnapshot
import app.sonora.desktop.data.SonoraUpdater
import app.sonora.desktop.data.UpdateCheckResult
import app.sonora.desktop.db.SonoraDatabase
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
import kotlinx.coroutines.withContext

private val MutedValueColor = Color(0xFF8E8E93)
private val InsetDividerColor = Color.White.copy(alpha = 0.06f)

@Composable
fun SettingsScreen(
    limiterActive: Boolean,
    onBack: () -> Unit,
    onOpenEqualizer: () -> Unit,
    onOpenSpotifyImport: () -> Unit,
    onOpenLicenses: () -> Unit,
    onApplyCrossfade: (Int) -> Unit,
    onApplyNormalization: (Boolean) -> Unit,
    onApplyGapless: (Boolean) -> Unit,
    onApplySkipSilence: (Boolean) -> Unit,
    onApplyAutoplay: (Boolean) -> Unit,
    onApplyUsbBitPerfect: (Boolean) -> Unit,
    onApplyAutoSwitchEq: (Boolean) -> Unit,
    onApplyPreferStudioMasters: (Boolean) -> Unit,
    onApplySkipSponsorBlock: (Boolean) -> Unit,
    onResetPlaybackEngine: () -> Unit = {},
    onShowToast: (String) -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val colors = LocalSonoraColors.current
    val prefs by SonoraPreferences.settingsSnapshot(context).collectAsState(initial = SonoraSettingsSnapshot())

    var cacheBytes by remember { mutableLongStateOf(0L) }
    var downloadBytes by remember { mutableLongStateOf(0L) }
    var lyricsBytes by remember { mutableLongStateOf(0L) }
    var advancedExpanded by remember { mutableStateOf(false) }
    var inspectorOpen by remember { mutableStateOf(false) }
    var resetEngineDialogOpen by remember { mutableStateOf(false) }
    var subsonicOpen by remember { mutableStateOf(false) }
    var remoteUrlOpen by remember { mutableStateOf(false) }
    var updateResult by remember { mutableStateOf<UpdateCheckResult?>(null) }
    var checkingUpdate by remember { mutableStateOf(false) }
    var updateDownloadProgress by remember { mutableFloatStateOf(-1f) }
    var regionDialogOpen by remember { mutableStateOf(false) }
    var langDialogOpen by remember { mutableStateOf(false) }
    var cacheLimitDialogOpen by remember { mutableStateOf(false) }
    var crossfadeDialogOpen by remember { mutableStateOf(false) }

    fun refreshStorage() {
        scope.launch(Dispatchers.IO) {
            val c = runCatching { SonoraMediaCache.getCacheUsageBytes(context) }.getOrDefault(0L)
            val d = runCatching { OfflineDownloadManager.getTotalStorageBytes(context) }.getOrDefault(0L)
            val lBytes = runCatching { SonoraDatabase.getInstance(context).lyricsDao().totalBytes() }.getOrDefault(0L)
            cacheBytes = c
            downloadBytes = d
            lyricsBytes = lBytes.coerceAtLeast(0L)
        }
    }

    LaunchedEffect(Unit) { refreshStorage() }

    val exportLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.CreateDocument("application/json")
    ) { uri ->
        if (uri != null) {
            scope.launch {
                val res = SonoraBackupManager.exportToUri(context, uri)
                onShowToast(
                    if (res.ok) "Exported ${res.likedCount} likes, ${res.playlistCount} playlists"
                    else res.error ?: "Backup failed"
                )
            }
        }
    }

    val importLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri ->
        if (uri != null) {
            scope.launch {
                val res = SonoraBackupManager.importFromUri(context, uri)
                onShowToast(
                    if (res.ok) "Restored ${res.likedCount} likes, ${res.playlistCount} playlists"
                    else res.error ?: "Restore failed"
                )
            }
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(OledBlack)
    ) {
        LazyColumn(
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, bottom = 124.dp),
            verticalArrangement = Arrangement.spacedBy(20.dp),
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
        ) {
            item {
                Spacer(Modifier.height(DETAIL_TOP_CLEARANCE))
                Text(
                    text = "Settings",
                    style = MaterialTheme.typography.headlineMedium.copy(fontSize = 31.sp),
                    color = Color.White,
                    modifier = Modifier.padding(horizontal = 4.dp)
                )
            }

            // AUDIO & PLAYBACK
            item {
                SettingsSectionHeader("Audio & Playback")
                SettingsCard {
                    SettingsValueRow(
                        label = "Audio Codec",
                        value = if (prefs.audioCodec == "opus") "Opus 48 kHz" else "AAC",
                        onClick = {
                            val next = if (prefs.audioCodec == "opus") "aac" else "opus"
                            scope.launch { SonoraPreferences.setAudioCodec(context, next) }
                        }
                    )
                    InsetDivider()
                    SettingsValueRow(
                        label = "10-Band EQ",
                        value = "${prefs.eqPreset} (${if (limiterActive) "Limiter Active" else "Limiter Ready"})",
                        onClick = onOpenEqualizer
                    )
                    InsetDivider()
                    SettingsValueRow(
                        label = "Crossfade / AutoMix",
                        value = if (prefs.crossfadeSec == 0) "Off" else "${prefs.crossfadeSec}s",
                        onClick = { crossfadeDialogOpen = true }
                    )
                    InsetDivider()
                    SettingsToggleRow("Volume Normalization", prefs.volumeNormalization, onApplyNormalization)
                    InsetDivider()
                    SettingsToggleRow("Gapless Playback", prefs.gaplessPlayback, onApplyGapless)
                    InsetDivider()
                    SettingsToggleRow("Prefer 320 kbps Studio Masters", prefs.preferStudioMasters, onApplyPreferStudioMasters)
                    InsetDivider()
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { onApplySkipSponsorBlock(!prefs.skipSponsorBlock) }
                            .padding(horizontal = 18.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "Skip Non-Music Intros & Outros",
                                style = MaterialTheme.typography.bodyLarge,
                                color = Color.White
                            )
                            Text(
                                text = "Uses SponsorBlock to skip skits & silence in music videos",
                                style = MaterialTheme.typography.labelSmall,
                                color = MutedValueColor
                            )
                        }
                        Spacer(Modifier.width(12.dp))
                        Switch(
                            checked = prefs.skipSponsorBlock,
                            onCheckedChange = onApplySkipSponsorBlock,
                            colors = SwitchDefaults.colors(
                                checkedTrackColor = colors.accent,
                                checkedThumbColor = Color.White
                            )
                        )
                    }
                    InsetDivider()
                    SettingsToggleRow("Trim Dead Silence", prefs.trimDeadSilence, onApplySkipSilence)
                    InsetDivider()
                    SettingsToggleRow("Autoplay Similar Tracks", prefs.autoplaySimilarTracks, onApplyAutoplay)
                    InsetDivider()
                    SettingsToggleRow("USB-C Bit-Perfect Output", prefs.usbBitPerfectOutput, onApplyUsbBitPerfect)
                    InsetDivider()
                    SettingsToggleRow("Auto-Switch EQ by Device", prefs.autoSwitchEqByDevice, onApplyAutoSwitchEq)
                }
            }

            // STORAGE & LIBRARY
            item {
                SettingsSectionHeader("Storage & Library")
                SettingsCard {
                    SettingsToggleRow("Offline Mode", prefs.offlineMode) { next ->
                        scope.launch { SonoraPreferences.setOfflineMode(context, next) }
                    }
                    InsetDivider()
                    SettingsToggleRow("Auto-Download Liked Songs (Wi-Fi)", prefs.autoDownloadLikedWifi) { next ->
                        scope.launch { SonoraPreferences.setAutoDownloadLikedWifi(context, next) }
                    }
                    InsetDivider()
                    SettingsValueRow(
                        label = "Audio Cache Limit",
                        value = formatCacheLimit(prefs.audioCacheLimitMb),
                        onClick = { cacheLimitDialogOpen = true }
                    )
                    InsetDivider()
                    StorageBreakdownBar(cacheBytes, downloadBytes, lyricsBytes)
                    InsetDivider()
                    // Single-line Clear Audio Cache row with one compact Clear button
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 18.dp, vertical = 14.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "Clear Audio Cache",
                                style = MaterialTheme.typography.bodyLarge,
                                color = Color.White,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                text = "${formatBytes(cacheBytes)} stream buffer · keeps downloads",
                                style = MaterialTheme.typography.labelSmall.tabular,
                                color = MutedValueColor,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                        Spacer(Modifier.width(12.dp))
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(10.dp))
                                .background(SecondarySurface)
                                .clickable {
                                    scope.launch(Dispatchers.IO) {
                                        val freed = SonoraMediaCache.clearAudioCache(context)
                                        cacheBytes = SonoraMediaCache.getCacheUsageBytes(context)
                                        withContext(Dispatchers.Main) {
                                            onShowToast("Cleared ${formatBytes(freed)} cache")
                                        }
                                    }
                                }
                                .padding(horizontal = 14.dp, vertical = 8.dp)
                        ) {
                            Text("Clear", style = MaterialTheme.typography.labelLarge, color = colors.accent)
                        }
                    }
                    InsetDivider()
                    SettingsValueRow("Import from Spotify", "Link or CSV", onClick = onOpenSpotifyImport)
                    InsetDivider()
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 18.dp, vertical = 14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Text(
                            text = "Backup & Restore",
                            style = MaterialTheme.typography.bodyLarge,
                            color = Color.White,
                            modifier = Modifier.weight(1f)
                        )
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(10.dp))
                                .background(SecondarySurface)
                                .clickable { exportLauncher.launch("sonora-backup.json") }
                                .padding(horizontal = 12.dp, vertical = 7.dp)
                        ) {
                            Text("Export", style = MaterialTheme.typography.labelMedium, color = Color.White)
                        }
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(10.dp))
                                .background(SecondarySurface)
                                .clickable { importLauncher.launch(arrayOf("*/*")) }
                                .padding(horizontal = 12.dp, vertical = 7.dp)
                        ) {
                            Text("Import", style = MaterialTheme.typography.labelMedium, color = colors.accent)
                        }
                    }
                }
            }

            // APPEARANCE & EXPERIENCE
            item {
                SettingsSectionHeader("Appearance & Experience")
                SettingsCard {
                    SettingsValueRow(
                        label = "Chart Region",
                        value = regionLabel(prefs.chartRegion),
                        onClick = { regionDialogOpen = true }
                    )
                    InsetDivider()
                    SettingsToggleRow("Hide DJ mixes & remixes", prefs.hideDjRemixes) { next ->
                        scope.launch { SonoraPreferences.setHideDjRemixes(context, next) }
                    }
                    InsetDivider()
                    SettingsValueRow(
                        label = "Default Lyrics Translation",
                        value = langLabel(prefs.lyricsTargetLang),
                        onClick = { langDialogOpen = true }
                    )
                    InsetDivider()
                    SettingsToggleRow("New Year 2027 Edition", prefs.newYear2027Edition) { next ->
                        scope.launch { SonoraPreferences.setNewYear2027(context, next) }
                    }
                    InsetDivider()
                    SettingsToggleRow("Motion & Tilt Effects", prefs.motionAndTiltEffects) { next ->
                        scope.launch { SonoraPreferences.setMotionAndTilt(context, next) }
                    }
                    InsetDivider()
                    SettingsToggleRow("New Release Alerts", prefs.newReleaseNotifications) { next ->
                        scope.launch { SonoraPreferences.setNewReleaseNotifications(context, next) }
                    }
                    InsetDivider()
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 18.dp, vertical = 14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text("Accent Color", style = MaterialTheme.typography.bodyLarge, color = Color.White)
                        Row(
                            modifier = Modifier
                                .clip(RoundedCornerShape(10.dp))
                                .background(SecondarySurface)
                                .padding(3.dp),
                            horizontalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            AccentOption.entries.forEach { option ->
                                val selected = prefs.accentOption == option
                                Box(
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(8.dp))
                                        .background(if (selected) option.color else Color.Transparent)
                                        .clickable {
                                            scope.launch { SonoraPreferences.setAccentOption(context, option) }
                                        }
                                        .padding(horizontal = 12.dp, vertical = 6.dp)
                                ) {
                                    Text(
                                        text = if (option == AccentOption.CORAL) "Coral" else "Blue",
                                        style = MaterialTheme.typography.labelMedium,
                                        color = if (selected) Color.White else MutedValueColor
                                    )
                                }
                            }
                        }
                    }
                }
            }

            // SOURCES & ADVANCED (Collapsible)
            item {
                SettingsSectionHeader("Sources & Advanced")
                SettingsCard {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { advancedExpanded = !advancedExpanded }
                            .padding(horizontal = 18.dp, vertical = 18.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text(
                            text = if (advancedExpanded) "Hide Advanced Sources" else "Sources & Diagnostics",
                            style = MaterialTheme.typography.bodyLarge,
                            color = Color.White
                        )
                        PhIcon(
                            if (advancedExpanded) SonoraIcons.ChevronDown else SonoraIcons.ChevronRight,
                            null,
                            tint = MutedValueColor,
                            size = 18.dp
                        )
                    }
                    AnimatedVisibility(visible = advancedExpanded) {
                        Column {
                            InsetDivider()
                            SettingsValueRow(
                                label = "Music Source",
                                value = if (prefs.musicSource == "on_device") "On-Device" else "Remote",
                                onClick = {
                                    val next = if (prefs.musicSource == "on_device") "remote" else "on_device"
                                    scope.launch { SonoraPreferences.setMusicSource(context, next) }
                                }
                            )
                            InsetDivider()
                            SettingsValueRow(
                                label = "Remote Server URL",
                                value = prefs.remoteServerUrl.ifBlank { "None (recommended)" },
                                onClick = { remoteUrlOpen = true }
                            )
                            InsetDivider()
                            SettingsValueRow(
                                label = "OpenSubsonic / Navidrome",
                                value = if (OpenSubsonicClient.getConfig(context).enabled) "Enabled" else "Off",
                                onClick = { subsonicOpen = true }
                            )
                            InsetDivider()
                            SettingsValueRow(
                                label = "Playback Inspector",
                                value = "View logs",
                                onClick = { inspectorOpen = true }
                            )
                            InsetDivider()
                            SettingsValueRow(
                                label = "Reset Playback Engine",
                                value = "Recover",
                                onClick = { resetEngineDialogOpen = true }
                            )
                        }
                    }
                }
            }

            // ABOUT
            item {
                SettingsSectionHeader("About")
                SettingsCard {
                    SettingsValueRow("Version", BuildConfig.VERSION_NAME, onClick = null)
                    InsetDivider()
                    SettingsValueRow(
                        label = "Check for Updates",
                        value = if (checkingUpdate) "Checking..." else "GitHub Releases",
                        onClick = {
                            if (!checkingUpdate) {
                                checkingUpdate = true
                                scope.launch {
                                    val res = SonoraUpdater.checkForUpdates()
                                    checkingUpdate = false
                                    if (res.ok && !res.updateAvailable) {
                                        onShowToast("Sonora ${BuildConfig.VERSION_NAME} is up to date")
                                    } else {
                                        updateResult = res
                                    }
                                }
                            }
                        }
                    )
                    InsetDivider()
                    SettingsValueRow("Open-source licenses", "", onClick = onOpenLicenses, showChevron = true)
                }
            }
        }

        FloatingBackButton(onClick = onBack)
    }

    if (regionDialogOpen) {
        SingleChoiceDialog(
            title = "Chart Region",
            options = listOf("global" to "Global", "lk" to "Sri Lanka", "in" to "India", "gb" to "UK"),
            selectedKey = prefs.chartRegion,
            onSelect = { key ->
                scope.launch { SonoraPreferences.setChartRegion(context, key) }
                regionDialogOpen = false
            },
            onDismiss = { regionDialogOpen = false }
        )
    }

    if (langDialogOpen) {
        SingleChoiceDialog(
            title = "Default Lyrics Translation",
            options = listOf("en" to "English", "si" to "Sinhala", "hi" to "Hindi", "ta" to "Tamil", "es" to "Spanish", "ja" to "Japanese", "ko" to "Korean"),
            selectedKey = prefs.lyricsTargetLang,
            onSelect = { key ->
                scope.launch { SonoraPreferences.setLyricsTargetLang(context, key) }
                langDialogOpen = false
            },
            onDismiss = { langDialogOpen = false }
        )
    }

    if (cacheLimitDialogOpen) {
        SingleChoiceDialog(
            title = "Audio Cache Limit",
            options = listOf("500" to "500 MB", "1024" to "1 GB", "2048" to "2 GB", "4096" to "4 GB"),
            selectedKey = prefs.audioCacheLimitMb.toString(),
            onSelect = { key ->
                val mb = key.toLongOrNull() ?: 2048L
                scope.launch { SonoraPreferences.setAudioCacheLimitMb(context, mb) }
                cacheLimitDialogOpen = false
            },
            onDismiss = { cacheLimitDialogOpen = false }
        )
    }

    if (crossfadeDialogOpen) {
        SingleChoiceDialog(
            title = "Crossfade / AutoMix",
            options = listOf("0" to "Off", "3" to "3s", "6" to "6s", "9" to "9s", "12" to "12s"),
            selectedKey = prefs.crossfadeSec.toString(),
            onSelect = { key ->
                onApplyCrossfade(key.toIntOrNull() ?: 9)
                crossfadeDialogOpen = false
            },
            onDismiss = { crossfadeDialogOpen = false }
        )
    }

    if (resetEngineDialogOpen) {
        AlertDialog(
            onDismissRequest = { resetEngineDialogOpen = false },
            containerColor = GroupedSurface,
            title = { Text("Reset Playback Engine?", color = Color.White) },
            text = {
                Text(
                    "Cancels active loads, resets ExoPlayer, restores volume to 100%, and clears only the temporary stream cache. Your Liked Songs, Playlists, and Offline Downloads are preserved.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = Color.White.copy(alpha = 0.78f)
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    resetEngineDialogOpen = false
                    onResetPlaybackEngine()
                    cacheBytes = 0L
                }) { Text("Reset", color = colors.danger) }
            },
            dismissButton = {
                TextButton(onClick = { resetEngineDialogOpen = false }) {
                    Text("Cancel", color = MutedValueColor)
                }
            }
        )
    }

    if (remoteUrlOpen) {
        var draft by remember { mutableStateOf(prefs.remoteServerUrl) }
        AlertDialog(
            onDismissRequest = { remoteUrlOpen = false },
            containerColor = GroupedSurface,
            title = { Text("Remote Server URL", color = Color.White) },
            text = {
                OutlinedTextField(
                    value = draft,
                    onValueChange = { draft = it },
                    placeholder = { Text("Leave empty for on-device only") },
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = colors.accent,
                        unfocusedBorderColor = Color.White.copy(alpha = 0.16f),
                        focusedTextColor = Color.White,
                        unfocusedTextColor = Color.White
                    )
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    scope.launch { SonoraPreferences.setRemoteServerUrl(context, draft.trim()) }
                    remoteUrlOpen = false
                }) { Text("Save", color = colors.accent) }
            },
            dismissButton = {
                TextButton(onClick = { remoteUrlOpen = false }) { Text("Cancel", color = MutedValueColor) }
            }
        )
    }

    if (subsonicOpen) {
        OpenSubsonicDialog(context, onShowToast = onShowToast, onDismiss = { subsonicOpen = false })
    }

    if (inspectorOpen) {
        PlaybackInspectorDialog(context, onShowToast = onShowToast, onDismiss = { inspectorOpen = false })
    }

    updateResult?.let { upd ->
        AlertDialog(
            onDismissRequest = {
                if (updateDownloadProgress < 0f) updateResult = null
            },
            containerColor = GroupedSurface,
            title = {
                Text(
                    text = if (upd.updateAvailable) "Update Available: v${upd.latestVersion}" else "Update Check",
                    color = Color.White
                )
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        text = upd.error ?: upd.notes.ifBlank { "A newer version of Sonora is ready to install." },
                        style = MaterialTheme.typography.bodySmall,
                        color = MutedValueColor
                    )
                    if (updateDownloadProgress >= 0f) {
                        LinearProgressIndicator(
                            progress = { updateDownloadProgress },
                            color = colors.accent,
                            modifier = Modifier.fillMaxWidth()
                        )
                    }
                }
            },
            confirmButton = {
                if (upd.updateAvailable && !upd.apkDownloadUrl.isNullOrBlank()) {
                    TextButton(
                        onClick = {
                            updateDownloadProgress = 0f
                            scope.launch {
                                val r = SonoraUpdater.downloadAndInstall(context, upd.apkDownloadUrl) { p ->
                                    updateDownloadProgress = p
                                }
                                updateDownloadProgress = -1f
                                if (r.isFailure) {
                                    onShowToast(r.exceptionOrNull()?.localizedMessage ?: "Download failed")
                                }
                                updateResult = null
                            }
                        }
                    ) { Text("Download & Install", color = colors.accent) }
                } else {
                    TextButton(onClick = { updateResult = null }) { Text("OK", color = colors.accent) }
                }
            },
            dismissButton = {
                if (upd.updateAvailable && updateDownloadProgress < 0f) {
                    TextButton(onClick = { updateResult = null }) { Text("Later", color = MutedValueColor) }
                }
            }
        )
    }
}

@Composable
private fun SettingsSectionHeader(title: String) {
    Text(
        text = title.uppercase(),
        style = MaterialTheme.typography.labelSmall.copy(
            letterSpacing = 0.8.sp,
            fontWeight = FontWeight.SemiBold
        ),
        color = MutedValueColor,
        modifier = Modifier.padding(start = 10.dp, bottom = 8.dp)
    )
}

@Composable
private fun SettingsCard(content: @Composable () -> Unit) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(22.dp))
            .background(GroupedSurface)
    ) {
        content()
    }
}

@Composable
private fun InsetDivider() {
    HorizontalDivider(
        color = InsetDividerColor,
        thickness = 1.dp,
        modifier = Modifier.padding(horizontal = 18.dp)
    )
}

@Composable
private fun SettingsToggleRow(
    label: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit
) {
    val colors = LocalSonoraColors.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable { onCheckedChange(!checked) }
            .padding(horizontal = 18.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.bodyLarge,
            color = Color.White,
            modifier = Modifier.weight(1f)
        )
        Spacer(Modifier.width(12.dp))
        Switch(
            checked = checked,
            onCheckedChange = onCheckedChange,
            colors = SwitchDefaults.colors(
                checkedTrackColor = colors.accent,
                checkedThumbColor = Color.White
            )
        )
    }
}

@Composable
private fun SettingsValueRow(
    label: String,
    value: String,
    onClick: (() -> Unit)?,
    showChevron: Boolean = onClick != null
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(horizontal = 18.dp, vertical = 18.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.bodyLarge,
            color = Color.White,
            modifier = Modifier.weight(1f),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
        if (value.isNotEmpty()) {
            Spacer(Modifier.width(10.dp))
            Text(
                text = value,
                style = MaterialTheme.typography.bodyMedium.tabular,
                color = MutedValueColor,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
        if (showChevron) {
            Spacer(Modifier.width(6.dp))
            PhIcon(SonoraIcons.ChevronRight, null, tint = MutedValueColor.copy(alpha = 0.7f), size = 16.dp)
        }
    }
}

@Composable
private fun StorageBreakdownBar(
    cacheBytes: Long,
    downloadBytes: Long,
    lyricsBytes: Long
) {
    val total = (cacheBytes + downloadBytes + lyricsBytes).coerceAtLeast(1L)
    val cFrac = (cacheBytes.toFloat() / total.toFloat()).coerceIn(0f, 1f)
    val dFrac = (downloadBytes.toFloat() / total.toFloat()).coerceIn(0f, 1f)
    val lFrac = (lyricsBytes.toFloat() / total.toFloat()).coerceIn(0f, 1f)

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 18.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(8.dp)
                .clip(RoundedCornerShape(4.dp))
                .background(SecondarySurface)
        ) {
            if (cFrac > 0.01f) Box(Modifier.weight(cFrac).fillMaxHeight().background(Color(0xFF0A84FF)))
            if (dFrac > 0.01f) Box(Modifier.weight(dFrac).fillMaxHeight().background(Color(0xFF30D158)))
            if (lFrac > 0.01f) Box(Modifier.weight(lFrac).fillMaxHeight().background(Color(0xFFFF9F0A)))
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Text("Cache ${formatBytes(cacheBytes)}", style = MaterialTheme.typography.labelSmall.tabular, color = MutedValueColor)
            Text("Downloads ${formatBytes(downloadBytes)}", style = MaterialTheme.typography.labelSmall.tabular, color = MutedValueColor)
            Text("Lyrics ${formatBytes(lyricsBytes)}", style = MaterialTheme.typography.labelSmall.tabular, color = MutedValueColor)
        }
    }
}

@Composable
private fun SingleChoiceDialog(
    title: String,
    options: List<Pair<String, String>>,
    selectedKey: String,
    onSelect: (String) -> Unit,
    onDismiss: () -> Unit
) {
    val colors = LocalSonoraColors.current
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = GroupedSurface,
        title = { Text(title, color = Color.White) },
        text = {
            Column {
                options.forEach { (key, label) ->
                    val selected = key == selectedKey
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { onSelect(key) }
                            .padding(vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text(label, color = if (selected) colors.accent else Color.White)
                        if (selected) PhIcon(SonoraIcons.Check, null, tint = colors.accent, size = 18.dp)
                    }
                }
            }
        },
        confirmButton = {
            TextButton(onClick = onDismiss) { Text("Close", color = MutedValueColor) }
        }
    )
}

@Composable
private fun OpenSubsonicDialog(
    context: Context,
    onShowToast: (String) -> Unit,
    onDismiss: () -> Unit
) {
    val colors = LocalSonoraColors.current
    val scope = rememberCoroutineScope()
    val existing = remember { OpenSubsonicClient.getConfig(context) }
    var url by remember { mutableStateOf(existing.serverUrl) }
    var user by remember { mutableStateOf(existing.username) }
    var pass by remember { mutableStateOf(existing.password) }
    var enabled by remember { mutableStateOf(existing.enabled) }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = GroupedSurface,
        title = { Text("OpenSubsonic / Navidrome", color = Color.White) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text("Enabled", color = Color.White)
                    Switch(checked = enabled, onCheckedChange = { enabled = it })
                }
                OutlinedTextField(value = url, onValueChange = { url = it }, label = { Text("Server URL") }, singleLine = true)
                OutlinedTextField(value = user, onValueChange = { user = it }, label = { Text("Username") }, singleLine = true)
                OutlinedTextField(value = pass, onValueChange = { pass = it }, label = { Text("Password") }, singleLine = true)
            }
        },
        confirmButton = {
            TextButton(onClick = {
                OpenSubsonicClient.saveConfig(
                    context,
                    OpenSubsonicConfig(url.trim(), user.trim(), pass, enabled, existing.preferCloudFirst)
                )
                onShowToast("OpenSubsonic saved")
                onDismiss()
            }) { Text("Save", color = colors.accent) }
        },
        dismissButton = {
            TextButton(onClick = {
                scope.launch {
                    val res = OpenSubsonicClient.testConnection(url.trim(), user.trim(), pass)
                    onShowToast(if (res.isSuccess) "Connected: ${res.getOrNull()}" else "Failed: ${res.exceptionOrNull()?.message}")
                }
            }) { Text("Test", color = Color.White) }
        }
    )
}

@Composable
private fun PlaybackInspectorDialog(
    context: Context,
    onShowToast: (String) -> Unit,
    onDismiss: () -> Unit
) {
    val colors = LocalSonoraColors.current
    var rawLogs by remember { mutableStateOf(PlaybackLogBuffer.toJsonArrayString()) }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = GroupedSurface,
        title = { Text("Playback Inspector", color = Color.White) },
        text = {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(280.dp)
                    .clip(RoundedCornerShape(10.dp))
                    .background(OledBlack)
                    .verticalScroll(rememberScrollState())
                    .padding(10.dp)
            ) {
                Text(
                    text = rawLogs,
                    style = MaterialTheme.typography.bodySmall.copy(
                        fontFamily = FontFamily.Monospace,
                        fontSize = 10.sp,
                        lineHeight = 14.sp
                    ),
                    color = Color.White.copy(alpha = 0.82f)
                )
            }
        },
        confirmButton = {
            TextButton(onClick = {
                val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                cm?.setPrimaryClip(ClipData.newPlainText("Sonora Logs", rawLogs))
                onShowToast("Logs copied")
            }) { Text("Copy", color = colors.accent) }
        },
        dismissButton = {
            Row {
                TextButton(onClick = {
                    PlaybackLogBuffer.clear()
                    rawLogs = "[]"
                }) { Text("Clear", color = colors.danger) }
                TextButton(onClick = onDismiss) { Text("Close", color = MutedValueColor) }
            }
        }
    )
}

private fun formatBytes(bytes: Long): String {
    if (bytes <= 0L) return "0 MB"
    val mb = bytes / (1024.0 * 1024.0)
    return if (mb >= 1024.0) "%.2f GB".format(mb / 1024.0) else "%.1f MB".format(mb)
}

private fun formatCacheLimit(mb: Long): String =
    if (mb >= 1024L) "${mb / 1024L} GB" else "$mb MB"

private fun regionLabel(code: String): String = when (code.lowercase()) {
    "lk" -> "Sri Lanka"
    "in" -> "India"
    "gb" -> "UK"
    else -> "Global"
}

private fun langLabel(code: String): String = when (code.lowercase()) {
    "si" -> "Sinhala"
    "hi" -> "Hindi"
    "ta" -> "Tamil"
    "es" -> "Spanish"
    "ja" -> "Japanese"
    "ko" -> "Korean"
    else -> "English"
}
