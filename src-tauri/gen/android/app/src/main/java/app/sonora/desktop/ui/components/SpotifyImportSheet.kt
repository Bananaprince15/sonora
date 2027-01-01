package app.sonora.desktop.ui.components

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.sonora.desktop.ui.icons.PhIcon
import app.sonora.desktop.ui.icons.SonoraIcons
import app.sonora.desktop.ui.theme.GroupedSurface
import app.sonora.desktop.ui.theme.LocalSonoraColors
import app.sonora.desktop.ui.theme.SecondarySurface
import app.sonora.desktop.ui.theme.tabular
import app.sonora.desktop.viewmodel.SpotifyImportUiState
import coil.compose.AsyncImage
import coil.request.ImageRequest

/**
 * Native Compose "Import from Spotify" sheet wired directly to `SpotifyImporter.kt`.
 * Uses `OpenDocument` launched with the wildcard MIME type so SAF never blocks CSV/text files.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SpotifyImportSheet(
    state: SpotifyImportUiState,
    onDismiss: () -> Unit,
    onImportLink: (String) -> Unit,
    onPickCsvUri: (android.net.Uri) -> Unit,
    onParseCsvText: (rawText: String, suggestedName: String) -> Unit,
    onSaveImport: (name: String, destination: String) -> Unit,
    onBackToInput: () -> Unit,
    initialLinkUrl: String? = null
) {
    val colors = LocalSonoraColors.current
    val context = LocalContext.current
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)

    var mode by remember { mutableStateOf("link") } // "link" | "csv"
    var linkInput by remember(initialLinkUrl) { mutableStateOf(initialLinkUrl.orEmpty()) }
    var rawTextInput by remember { mutableStateOf("") }
    var customCsvName by remember { mutableStateOf("") }
    var editablePlaylistName by remember { mutableStateOf("") }
    var destination by remember { mutableStateOf("playlist") } // "playlist" | "liked"

    val docPicker = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenDocument()
    ) { uri ->
        if (uri != null) onPickCsvUri(uri)
    }

    LaunchedEffect(initialLinkUrl) {
        if (!initialLinkUrl.isNullOrBlank()) {
            mode = "link"
            linkInput = initialLinkUrl
            onImportLink(initialLinkUrl)
        }
    }

    LaunchedEffect(state.preview?.name) {
        state.preview?.name?.let { editablePlaylistName = it }
    }

    ModalBottomSheet(
        onDismissRequest = { if (!state.saving) onDismiss() },
        sheetState = sheetState,
        containerColor = GroupedSurface,
        contentColor = colors.textPrimary
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(horizontal = 20.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("Import from Spotify", style = MaterialTheme.typography.titleLarge)
                    Text(
                        "Keyless metadata import · plays in 48 kHz Opus",
                        style = MaterialTheme.typography.bodySmall
                    )
                }
                Box(
                    modifier = Modifier
                        .size(34.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .background(SecondarySurface)
                        .clickable { if (!state.saving) onDismiss() },
                    contentAlignment = Alignment.Center
                ) {
                    PhIcon(SonoraIcons.Close, "Close", tint = colors.textPrimary, size = 16.dp)
                }
            }

            if (state.preview == null) {
                // Segmented Mode Tabs (crisp 10dp rounded rectangles, zero pills)
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(SecondarySurface)
                        .padding(4.dp),
                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    SegmentedChoice("Spotify Link", selected = mode == "link", modifier = Modifier.weight(1f)) { mode = "link" }
                    SegmentedChoice("CSV & Text", selected = mode == "csv", modifier = Modifier.weight(1f)) { mode = "csv" }
                }

                if (mode == "link") {
                    OutlinedTextField(
                        value = linkInput,
                        onValueChange = { linkInput = it },
                        placeholder = { Text("https://open.spotify.com/playlist/...", color = colors.textMuted) },
                        singleLine = true,
                        shape = RoundedCornerShape(12.dp),
                        colors = fieldColors(),
                        modifier = Modifier.fillMaxWidth()
                    )
                    Text(
                        "Supports public playlists, albums, tracks, /intl-xx/, ?si=, spotify.link & spotify: URIs.",
                        style = MaterialTheme.typography.bodySmall
                    )
                    Button(
                        onClick = { onImportLink(linkInput) },
                        enabled = !state.loading && linkInput.isNotBlank(),
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = colors.accent),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(48.dp)
                    ) {
                        if (state.loading) {
                            CircularProgressIndicator(strokeWidth = 2.dp, color = Color.White, modifier = Modifier.size(18.dp))
                        } else {
                            Text("Fetch Tracks", style = MaterialTheme.typography.labelLarge)
                        }
                    }
                } else {
                    Button(
                        onClick = { docPicker.launch(arrayOf("*/*")) },
                        enabled = !state.loading,
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = SecondarySurface, contentColor = colors.textPrimary),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(46.dp)
                    ) {
                        PhIcon(SonoraIcons.Import, null, tint = colors.textPrimary, size = 18.dp)
                        Spacer(Modifier.width(8.dp))
                        Text("Pick .csv or .txt File", style = MaterialTheme.typography.labelLarge)
                    }
                    OutlinedTextField(
                        value = customCsvName,
                        onValueChange = { customCsvName = it },
                        placeholder = { Text("Playlist name (optional)", color = colors.textMuted) },
                        singleLine = true,
                        shape = RoundedCornerShape(12.dp),
                        colors = fieldColors(),
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = rawTextInput,
                        onValueChange = { rawTextInput = it },
                        placeholder = { Text("Paste Exportify CSV or 'Artist - Track' lines", color = colors.textMuted) },
                        minLines = 3,
                        maxLines = 5,
                        shape = RoundedCornerShape(12.dp),
                        colors = fieldColors(),
                        modifier = Modifier.fillMaxWidth()
                    )
                    Button(
                        onClick = { onParseCsvText(rawTextInput, customCsvName.ifBlank { "Imported Playlist" }) },
                        enabled = !state.loading && rawTextInput.isNotBlank(),
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = colors.accent),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(48.dp)
                    ) {
                        if (state.loading) {
                            CircularProgressIndicator(strokeWidth = 2.dp, color = Color.White, modifier = Modifier.size(18.dp))
                        } else {
                            Text("Parse Tracks", style = MaterialTheme.typography.labelLarge)
                        }
                    }
                }
            } else {
                val preview = state.preview
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Box(
                        modifier = Modifier
                            .size(56.dp)
                            .clip(RoundedCornerShape(10.dp))
                            .background(SecondarySurface),
                        contentAlignment = Alignment.Center
                    ) {
                        if (!preview.artworkUrl.isNullOrBlank()) {
                            AsyncImage(
                                model = ImageRequest.Builder(context).data(preview.artworkUrl).size(180).build(),
                                contentDescription = preview.name,
                                contentScale = ContentScale.Crop,
                                modifier = Modifier.size(56.dp)
                            )
                        } else {
                            PhIcon(SonoraIcons.MusicNote, null, tint = colors.textMuted, size = 22.dp)
                        }
                    }
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            "${preview.tracks.size} tracks ready",
                            style = MaterialTheme.typography.titleMedium.tabular
                        )
                        Text(
                            preview.sourceUrl.ifBlank { "CSV / Text import" },
                            style = MaterialTheme.typography.bodySmall,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }

                if (preview.truncatedAt100) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(10.dp))
                            .background(colors.accent.copy(alpha = 0.14f))
                            .padding(10.dp)
                    ) {
                        Text(
                            "Spotify links include up to 100 tracks. For larger playlists or Liked Songs, use CSV Import.",
                            style = MaterialTheme.typography.bodySmall,
                            color = colors.textPrimary
                        )
                    }
                }

                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(SecondarySurface)
                        .padding(4.dp),
                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    SegmentedChoice("Save as New Playlist", destination == "playlist", Modifier.weight(1f)) { destination = "playlist" }
                    SegmentedChoice("Add to Liked Songs", destination == "liked", Modifier.weight(1f)) { destination = "liked" }
                }

                if (destination == "playlist") {
                    OutlinedTextField(
                        value = editablePlaylistName,
                        onValueChange = { editablePlaylistName = it },
                        label = { Text("Playlist name", color = colors.textSecondary) },
                        singleLine = true,
                        shape = RoundedCornerShape(12.dp),
                        colors = fieldColors(),
                        modifier = Modifier.fillMaxWidth()
                    )
                }

                LazyColumn(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(170.dp)
                ) {
                    items(preview.tracks.take(60), key = { it.canonicalId }) { t ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(t.title, style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.SemiBold, color = colors.textPrimary), maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text(t.artist, style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                            if (t.durationMs > 0L) {
                                Text(formatDurationMs(t.durationMs), style = MaterialTheme.typography.labelMedium.tabular, color = colors.textMuted)
                            }
                        }
                    }
                }

                if (state.saving) {
                    val progress = if (state.savedTotal > 0) state.savedProgress.toFloat() / state.savedTotal else 0f
                    LinearProgressIndicator(
                        progress = { progress },
                        color = colors.accent,
                        trackColor = SecondarySurface,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Text(
                        "Saving ${state.savedProgress} / ${state.savedTotal}...",
                        style = MaterialTheme.typography.labelMedium.tabular
                    )
                } else {
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                        Button(
                            onClick = onBackToInput,
                            shape = RoundedCornerShape(12.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = SecondarySurface, contentColor = colors.textPrimary),
                            modifier = Modifier.weight(1f).height(48.dp)
                        ) {
                            Text("Back")
                        }
                        Button(
                            onClick = { onSaveImport(editablePlaylistName, destination) },
                            shape = RoundedCornerShape(12.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = colors.accent),
                            modifier = Modifier.weight(1.6f).height(48.dp)
                        ) {
                            Text("Import ${preview.tracks.size}")
                        }
                    }
                }
            }

            if (!state.error.isNullOrBlank()) {
                Text(
                    text = state.error,
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.danger
                )
            }
            if (!state.completedMessage.isNullOrBlank()) {
                Text(
                    text = state.completedMessage,
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.queueGreen
                )
            }
            Spacer(Modifier.height(6.dp))
        }
    }
}

@Composable
private fun SegmentedChoice(
    label: String,
    selected: Boolean,
    modifier: Modifier = Modifier,
    onClick: () -> Unit
) {
    val colors = LocalSonoraColors.current
    Box(
        modifier = modifier
            .clip(RoundedCornerShape(10.dp))
            .background(if (selected) Color(0xFF2C2C30) else Color.Transparent)
            .clickable(onClick = onClick)
            .padding(vertical = 9.dp, horizontal = 8.dp),
        contentAlignment = Alignment.Center
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelLarge,
            color = if (selected) colors.textPrimary else colors.textSecondary,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
    }
}

@Composable
private fun fieldColors() = OutlinedTextFieldDefaults.colors(
    focusedBorderColor = LocalSonoraColors.current.accent,
    unfocusedBorderColor = LocalSonoraColors.current.divider,
    focusedTextColor = LocalSonoraColors.current.textPrimary,
    unfocusedTextColor = LocalSonoraColors.current.textPrimary,
    cursorColor = LocalSonoraColors.current.accent
)
