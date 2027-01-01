package app.sonora.desktop.ui.components

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.sonora.desktop.data.NativeTrackItem
import app.sonora.desktop.ui.icons.PhIcon
import app.sonora.desktop.ui.icons.SonoraIcons
import app.sonora.desktop.ui.theme.GroupedSurface
import app.sonora.desktop.ui.theme.LocalSonoraColors
import app.sonora.desktop.viewmodel.PlaylistUiSummary

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TrackActionSheet(
    track: NativeTrackItem,
    isLiked: Boolean,
    isPinned: Boolean,
    playlists: List<PlaylistUiSummary>,
    onDismiss: () -> Unit,
    onPlayNext: () -> Unit,
    onAddToQueue: () -> Unit,
    onToggleLike: () -> Unit,
    onTogglePin: () -> Unit,
    onDownload: () -> Unit,
    onAddToPlaylist: (String) -> Unit,
    onGoToAlbum: (() -> Unit)? = null,
    onGoToArtist: (() -> Unit)? = null,
    onOpenFocusMixer: (() -> Unit)? = null,
    onSwitchAudioVersion: (() -> Unit)? = null,
    onSendToFriend: (() -> Unit)? = null,
    onShare: (() -> Unit)? = null,
    onRemoveFromCurrentPlaylist: (() -> Unit)? = null
) {
    val colors = LocalSonoraColors.current
    var pickingPlaylist by remember { mutableStateOf(false) }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = GroupedSurface,
        contentColor = colors.textPrimary
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(horizontal = 20.dp, vertical = 8.dp)
        ) {
            Text(
                track.title,
                style = MaterialTheme.typography.titleMedium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Text(
                track.artist,
                style = MaterialTheme.typography.bodySmall,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Spacer(Modifier.height(14.dp))
            HorizontalDivider(color = colors.divider)

            if (pickingPlaylist) {
                Text(
                    text = "Choose a playlist",
                    style = MaterialTheme.typography.labelLarge,
                    modifier = Modifier.padding(vertical = 10.dp)
                )
                if (playlists.isEmpty()) {
                    Text(
                        "Create a playlist in Library first.",
                        style = MaterialTheme.typography.bodyMedium,
                        modifier = Modifier.padding(vertical = 12.dp)
                    )
                } else {
                    playlists.forEach { pl ->
                        TrackActionRow(
                            label = pl.name,
                            iconRes = SonoraIcons.Library,
                            onClick = {
                                onAddToPlaylist(pl.id)
                                onDismiss()
                            }
                        )
                    }
                }
            } else {
                TrackActionRow("Play Next", SonoraIcons.PlayNext) { onPlayNext(); onDismiss() }
                TrackActionRow("Add to Queue", SonoraIcons.Queue) { onAddToQueue(); onDismiss() }
                TrackActionRow(
                    if (isLiked) "Remove Like" else "Like Song",
                    if (isLiked) SonoraIcons.HeartFill else SonoraIcons.Heart
                ) { onToggleLike(); onDismiss() }
                TrackActionRow(
                    if (isPinned) "Unpin" else "Pin to Library",
                    if (isPinned) SonoraIcons.PinFill else SonoraIcons.Pin
                ) { onTogglePin(); onDismiss() }
                TrackActionRow("Add to Playlist", SonoraIcons.Plus) { pickingPlaylist = true }
                TrackActionRow("Download Offline", SonoraIcons.DownloadSimple) { onDownload(); onDismiss() }
                if (onGoToArtist != null) {
                    TrackActionRow("Go to Artist", SonoraIcons.User) { onGoToArtist(); onDismiss() }
                }
                if (onGoToAlbum != null) {
                    TrackActionRow("Go to Album", SonoraIcons.MusicNote) { onGoToAlbum(); onDismiss() }
                }
                if (onOpenFocusMixer != null) {
                    TrackActionRow("Ambient Focus Mixer", SonoraIcons.CloudRain) { onOpenFocusMixer(); onDismiss() }
                }
                if (onSwitchAudioVersion != null) {
                    TrackActionRow("Switch Audio Version", SonoraIcons.Refresh) { onSwitchAudioVersion(); onDismiss() }
                }
                if (onSendToFriend != null) {
                    TrackActionRow("Send to Friend", SonoraIcons.Friends) { onSendToFriend(); onDismiss() }
                }
                if (onShare != null) {
                    TrackActionRow("Share", SonoraIcons.Share) { onShare(); onDismiss() }
                }
                if (onRemoveFromCurrentPlaylist != null) {
                    TrackActionRow("Remove from Playlist", SonoraIcons.Trash, tint = colors.danger) {
                        onRemoveFromCurrentPlaylist()
                        onDismiss()
                    }
                }
            }
            Spacer(Modifier.height(10.dp))
        }
    }
}

@Composable
private fun TrackActionRow(
    label: String,
    iconRes: Int,
    tint: Color? = null,
    onClick: () -> Unit
) {
    val colors = LocalSonoraColors.current
    val fg = tint ?: colors.textPrimary
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(vertical = 13.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.bodyLarge,
            color = fg,
            modifier = Modifier.weight(1f)
        )
        Spacer(Modifier.width(12.dp))
        PhIcon(iconRes, null, tint = fg.copy(alpha = 0.85f), size = 20.dp)
    }
}
