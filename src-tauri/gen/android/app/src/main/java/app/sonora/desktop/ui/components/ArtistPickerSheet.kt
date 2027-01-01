package app.sonora.desktop.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.BiasAlignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.sonora.desktop.data.ArtistRepository
import app.sonora.desktop.ui.icons.PhIcon
import app.sonora.desktop.ui.icons.SonoraIcons
import app.sonora.desktop.ui.theme.GroupedSurface
import app.sonora.desktop.ui.theme.LocalSonoraColors
import app.sonora.desktop.ui.theme.SecondarySurface
import coil.compose.AsyncImage
import coil.request.ImageRequest

/**
 * Compact "View Artist" picker shown when tapping a multi-artist credit string
 * (e.g., "J Balvin & Willy William") so users never land on a broken combined search.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ArtistPickerSheet(
    artists: List<String>,
    onSelect: (artistName: String, deezerArtistId: String?) -> Unit,
    onDismiss: () -> Unit
) {
    val colors = LocalSonoraColors.current
    val context = LocalContext.current
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)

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
            Text(
                text = "View Artist",
                style = MaterialTheme.typography.titleLarge,
                color = Color.White
            )
            Spacer(Modifier.height(10.dp))
            artists.forEachIndexed { idx, artistName ->
                var portraitUrl by remember(artistName) { mutableStateOf<String?>(null) }
                var dzId by remember(artistName) { mutableStateOf<String?>(null) }
                LaunchedEffect(artistName) {
                    val (url, id) = ArtistRepository.fetchQuickArtistPortrait(artistName)
                    portraitUrl = url
                    dzId = id
                }

                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .clickable { onSelect(artistName, dzId) }
                        .padding(vertical = 10.dp, horizontal = 4.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Box(
                        modifier = Modifier
                            .size(48.dp)
                            .clip(CircleShape)
                            .background(SecondarySurface),
                        contentAlignment = Alignment.Center
                    ) {
                        if (!portraitUrl.isNullOrBlank()) {
                            AsyncImage(
                                model = ImageRequest.Builder(context)
                                    .data(portraitUrl)
                                    .size(160)
                                    .crossfade(true)
                                    .build(),
                                contentDescription = artistName,
                                contentScale = ContentScale.Crop,
                                alignment = BiasAlignment(0f, -0.25f),
                                modifier = Modifier.fillMaxSize()
                            )
                        } else {
                            PhIcon(SonoraIcons.User, null, tint = colors.textMuted, size = 20.dp)
                        }
                    }
                    Spacer(Modifier.width(14.dp))
                    Text(
                        text = artistName,
                        style = MaterialTheme.typography.bodyLarge,
                        color = Color.White,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f)
                    )
                    PhIcon(SonoraIcons.ChevronRight, null, tint = colors.textMuted, size = 16.dp)
                }
                if (idx < artists.lastIndex) {
                    HorizontalDivider(
                        modifier = Modifier.padding(start = 66.dp),
                        thickness = 0.5.dp,
                        color = colors.divider
                    )
                }
            }
            Spacer(Modifier.height(14.dp))
        }
    }
}
