package app.sonora.desktop.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.sonora.desktop.ui.components.DETAIL_TOP_CLEARANCE
import app.sonora.desktop.ui.components.FloatingBackButton
import app.sonora.desktop.ui.theme.GroupedSurface
import app.sonora.desktop.ui.theme.LocalSonoraColors
import app.sonora.desktop.ui.theme.OledBlack

private data class LicenseEntry(
    val name: String,
    val license: String,
    val description: String
)

private val SonoraLicenseList = listOf(
    LicenseEntry(
        name = "NewPipe Extractor",
        license = "GPL-3.0",
        description = "On-device stream metadata, search, captions, and related-track graph extraction."
    ),
    LicenseEntry(
        name = "AndroidX Media3, Jetpack Compose, Room, WorkManager, DataStore",
        license = "Apache-2.0",
        description = "Foreground audio playback, ExoPlayer, native declarative UI, database, background downloads, and preferences."
    ),
    LicenseEntry(
        name = "OkHttp",
        license = "Apache-2.0",
        description = "Shared HTTP & WebSocket networking stack with pooled connections and strict timeouts."
    ),
    LicenseEntry(
        name = "Coil",
        license = "Apache-2.0",
        description = "Fast coroutine-backed artwork loading, downsampling, and memory/disk caching."
    ),
    LicenseEntry(
        name = "Kotlin, kotlinx.coroutines, kotlinx.serialization",
        license = "Apache-2.0",
        description = "Language runtime, structured concurrency, and safe data serialization."
    ),
    LicenseEntry(
        name = "Phosphor Icons",
        license = "MIT",
        description = "Uniform minimalist vector iconography."
    ),
    LicenseEntry(
        name = "Figtree, Unbounded",
        license = "SIL OFL 1.1",
        description = "Bundled offline display and body typefaces."
    ),
    LicenseEntry(
        name = "SponsorBlock",
        license = "CC BY-NC-SA 4.0",
        description = "Crowd-sourced non-music intro and outro skip segments for YouTube music videos."
    )
)

@Composable
fun LicensesScreen(onBack: () -> Unit) {
    val colors = LocalSonoraColors.current

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(OledBlack)
    ) {
        LazyColumn(
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, bottom = 120.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
        ) {
            item {
                Spacer(Modifier.height(DETAIL_TOP_CLEARANCE))
                Text(
                    text = "Open-source licenses",
                    style = MaterialTheme.typography.headlineMedium.copy(fontSize = 28.sp),
                    color = Color.White,
                    modifier = Modifier.padding(horizontal = 4.dp)
                )
            }

            item {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(22.dp))
                        .background(GroupedSurface)
                ) {
                    SonoraLicenseList.forEachIndexed { idx, entry ->
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(18.dp)
                        ) {
                            Text(
                                text = entry.name,
                                style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.SemiBold),
                                color = Color.White
                            )
                            Spacer(Modifier.height(2.dp))
                            Text(
                                text = entry.license,
                                style = MaterialTheme.typography.labelMedium,
                                color = colors.accent
                            )
                            Spacer(Modifier.height(6.dp))
                            Text(
                                text = entry.description,
                                style = MaterialTheme.typography.bodySmall,
                                color = Color(0xFF8E8E93)
                            )
                        }
                        if (idx < SonoraLicenseList.lastIndex) {
                            HorizontalDivider(
                                color = Color.White.copy(alpha = 0.06f),
                                thickness = 1.dp,
                                modifier = Modifier.padding(horizontal = 18.dp)
                            )
                        }
                    }
                }
            }

            item {
                Text(
                    text = "Lyrics come from LRCLIB and YouTube Music.",
                    style = MaterialTheme.typography.bodySmall,
                    color = Color(0xFF8E8E93),
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                )
            }
        }

        FloatingBackButton(onClick = onBack)
    }
}
