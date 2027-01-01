package app.sonora.desktop.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.pulltorefresh.PullToRefreshDefaults
import androidx.compose.material3.pulltorefresh.rememberPullToRefreshState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.BiasAlignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.sonora.desktop.ArtworkTier
import app.sonora.desktop.ArtworkUrlUpgrader
import app.sonora.desktop.data.ArtistDetailResult
import app.sonora.desktop.data.ArtistRepository
import app.sonora.desktop.data.NativeAlbumItem
import app.sonora.desktop.data.NativeTrackItem
import app.sonora.desktop.data.SimilarArtistItem
import app.sonora.desktop.db.FollowedArtistEntity
import app.sonora.desktop.db.SonoraDatabase
import app.sonora.desktop.ui.components.FloatingBackButton
import app.sonora.desktop.ui.components.HeroArtworkImage
import app.sonora.desktop.ui.components.TrackRow
import app.sonora.desktop.ui.icons.PhIcon
import app.sonora.desktop.ui.icons.SonoraIcons
import app.sonora.desktop.ui.theme.GroupedSurface
import app.sonora.desktop.ui.theme.LocalSonoraColors
import app.sonora.desktop.ui.theme.OledBlack
import app.sonora.desktop.ui.theme.SecondarySurface
import app.sonora.desktop.ui.theme.UnboundedFontFamily
import app.sonora.desktop.ui.theme.sonoraSharedArtwork
import app.sonora.desktop.ui.theme.tabular
import coil.compose.AsyncImage
import coil.request.ImageRequest
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * Editorial Artist Discography screen with full-bleed 360dp upper-center-biased parallax hero
 * melting seamlessly into #000000, pull-to-refresh, ID-verified Top Songs, separate Albums vs
 * Singles & EPs carousels, and 108dp circular Similar Artists navigation carrying Deezer IDs.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ArtistDetailScreen(
    artistName: String,
    activeTrackId: String?,
    onBack: () -> Unit,
    onPlayTracks: (List<NativeTrackItem>, Int) -> Unit,
    onPlayNext: (NativeTrackItem) -> Unit,
    onAddToQueue: (NativeTrackItem) -> Unit,
    onTrackMore: (NativeTrackItem) -> Unit,
    onOpenAlbum: (String) -> Unit,
    onOpenArtist: (name: String, deezerArtistId: String?) -> Unit,
    onShowToast: (String) -> Unit,
    deezerArtistId: String? = null,
    knownTrackTitle: String? = null
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val colors = LocalSonoraColors.current
    val db = remember(context) { SonoraDatabase.getInstance(context) }
    val listState = rememberLazyListState()
    val pullState = rememberPullToRefreshState()

    var loading by remember(artistName, deezerArtistId) { mutableStateOf(true) }
    var refreshing by remember(artistName, deezerArtistId) { mutableStateOf(false) }
    var detail by remember(artistName, deezerArtistId) { mutableStateOf<ArtistDetailResult?>(null) }
    var showAllSongs by remember(artistName, deezerArtistId) { mutableStateOf(false) }

    LaunchedEffect(artistName, deezerArtistId, knownTrackTitle) {
        loading = true
        detail = ArtistRepository.fetchArtistDetail(
            context = context,
            artistName = artistName,
            deezerArtistId = deezerArtistId,
            knownTrackTitle = knownTrackTitle,
            forceRefresh = false
        )
        loading = false
    }

    val effectiveArtistId = detail?.artistId?.takeIf { it.isNotBlank() }
        ?: deezerArtistId?.let { "dz:$it" }
        ?: artistName
    val isFollowedFlow = remember(effectiveArtistId) {
        db.followedArtistDao().observeIsFollowed(effectiveArtistId)
    }
    val isFollowed by isFollowedFlow.collectAsState(initial = false)

    val stickyBarAlpha by remember {
        derivedStateOf {
            if (listState.firstVisibleItemIndex > 0) 1f
            else (listState.firstVisibleItemScrollOffset / 420f).coerceIn(0f, 1f)
        }
    }

    Box(modifier = Modifier.fillMaxSize().background(OledBlack)) {
        if (loading && detail == null) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = colors.accent)
            }
        } else {
            val res = detail
            val displayName = res?.name?.ifBlank { artistName } ?: artistName
            val songs = res?.topSongs.orEmpty()
            val shownSongs = if (showAllSongs) songs else songs.take(5)

            PullToRefreshBox(
                isRefreshing = refreshing,
                onRefresh = {
                    scope.launch {
                        refreshing = true
                        detail = ArtistRepository.fetchArtistDetail(
                            context = context,
                            artistName = artistName,
                            deezerArtistId = deezerArtistId ?: detail?.deezerArtistId,
                            knownTrackTitle = knownTrackTitle,
                            forceRefresh = true
                        )
                        refreshing = false
                    }
                },
                state = pullState,
                indicator = {
                    PullToRefreshDefaults.Indicator(
                        state = pullState,
                        isRefreshing = refreshing,
                        color = colors.accent,
                        containerColor = GroupedSurface,
                        modifier = Modifier
                            .align(Alignment.TopCenter)
                            .statusBarsPadding()
                    )
                },
                modifier = Modifier.fillMaxSize()
            ) {
                LazyColumn(
                    state = listState,
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(bottom = 112.dp)
                ) {
                    // Full-bleed 360dp artist hero with upper-center portrait bias
                    item(key = "artist_hero") {
                        val scrollOffset = if (listState.firstVisibleItemIndex == 0) {
                            listState.firstVisibleItemScrollOffset.toFloat()
                        } else 0f

                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(360.dp)
                        ) {
                            HeroArtworkImage(
                                rawUrl = res?.artworkUrl,
                                contentDescription = displayName,
                                isArtistPortrait = res?.isFallbackArtwork != true,
                                alignment = BiasAlignment(0f, -0.35f),
                                contentScale = ContentScale.Crop,
                                emptyIconRes = SonoraIcons.User,
                                emptyIconSize = 68.dp,
                                modifier = Modifier
                                    .fillMaxSize()
                                    .graphicsLayer {
                                        translationY = scrollOffset * 0.42f
                                        val s = 1f + (scrollOffset / 2200f).coerceIn(0f, 0.08f)
                                        scaleX = s
                                        scaleY = s
                                    }
                            )

                            // Extra subtle darkening if falling back to album art instead of press photo
                            if (res?.isFallbackArtwork == true) {
                                Box(
                                    modifier = Modifier
                                        .fillMaxSize()
                                        .background(Color.Black.copy(alpha = 0.24f))
                                )
                            }

                            // Clean vertical scrim melting seamlessly into OLED #000000
                            Box(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .background(
                                        Brush.verticalGradient(
                                            0f to Color.Black.copy(alpha = 0.28f),
                                            0.40f to Color.Transparent,
                                            0.74f to Color.Black.copy(alpha = 0.65f),
                                            1f to OledBlack
                                        )
                                    )
                            )

                            Column(
                                modifier = Modifier
                                    .align(Alignment.BottomStart)
                                    .fillMaxWidth()
                                    .padding(horizontal = 20.dp, vertical = 14.dp)
                            ) {
                                val metaLine = res?.subtitle ?: res?.genre?.uppercase()
                                if (!metaLine.isNullOrBlank()) {
                                    Text(
                                        text = metaLine,
                                        style = MaterialTheme.typography.labelSmall.copy(letterSpacing = 0.8.sp),
                                        color = Color.White.copy(alpha = 0.72f),
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    Spacer(Modifier.height(4.dp))
                                }
                                Text(
                                    text = displayName,
                                    style = MaterialTheme.typography.headlineLarge.copy(
                                        fontFamily = UnboundedFontFamily,
                                        fontSize = 31.sp,
                                        lineHeight = 36.sp,
                                        letterSpacing = (-0.8).sp
                                    ),
                                    color = Color.White,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                        }
                    }

                    // Side-by-side Play + Follow / Following buttons
                    item(key = "artist_actions") {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 20.dp, vertical = 10.dp),
                            horizontalArrangement = Arrangement.spacedBy(12.dp)
                        ) {
                            Row(
                                modifier = Modifier
                                    .weight(1f)
                                    .height(46.dp)
                                    .clip(RoundedCornerShape(12.dp))
                                    .background(if (songs.isNotEmpty()) colors.accent else GroupedSurface)
                                    .clickable(enabled = songs.isNotEmpty()) { onPlayTracks(songs, 0) },
                                horizontalArrangement = Arrangement.Center,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                PhIcon(SonoraIcons.PlayFill, null, tint = Color.White, size = 18.dp)
                                Spacer(Modifier.width(8.dp))
                                Text(
                                    text = "Play",
                                    style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.Bold),
                                    color = Color.White
                                )
                            }

                            Row(
                                modifier = Modifier
                                    .weight(1f)
                                    .height(46.dp)
                                    .clip(RoundedCornerShape(12.dp))
                                    .background(if (isFollowed) Color.White.copy(alpha = 0.14f) else SecondarySurface)
                                    .clickable {
                                        scope.launch(Dispatchers.IO) {
                                            if (isFollowed) {
                                                db.followedArtistDao().deleteById(effectiveArtistId)
                                                db.artistNewReleaseDao().deleteByArtist(effectiveArtistId)
                                            } else {
                                                val latestId = res?.latestRelease?.collectionId
                                                db.followedArtistDao().upsert(
                                                    FollowedArtistEntity(
                                                        artistId = effectiveArtistId,
                                                        name = displayName,
                                                        artworkUrl = ArtworkUrlUpgrader.upgrade(
                                                            res?.artworkUrl,
                                                            ArtworkTier.CARD,
                                                            isArtistPortrait = res?.isFallbackArtwork != true
                                                        ),
                                                        followedAt = System.currentTimeMillis(),
                                                        latestReleaseId = latestId
                                                    )
                                                )
                                            }
                                        }
                                        onShowToast(if (isFollowed) "Unfollowed $displayName" else "Following $displayName")
                                    },
                                horizontalArrangement = Arrangement.Center,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                if (isFollowed) {
                                    PhIcon(SonoraIcons.Check, null, tint = colors.accent, size = 16.dp)
                                    Spacer(Modifier.width(6.dp))
                                }
                                Text(
                                    text = if (isFollowed) "Following" else "Follow",
                                    style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.SemiBold),
                                    color = if (isFollowed) colors.accent else Color.White
                                )
                            }
                        }
                        Spacer(Modifier.height(10.dp))
                    }

                    // 1. Latest Release (most recent studio album, EP, or single sorted by true releaseDate)
                    res?.latestRelease?.let { latest ->
                        item(key = "artist_latest_release") {
                            val yr = latest.releaseDate.take(4)
                            val typeLabel = if (latest.trackCount >= 6) "Album" else "Single"
                            Text(
                                text = "Latest Release",
                                style = MaterialTheme.typography.titleLarge,
                                modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp)
                            )
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 20.dp)
                                    .clip(RoundedCornerShape(16.dp))
                                    .background(GroupedSurface)
                                    .clickable { onOpenAlbum(latest.collectionId) }
                                    .padding(12.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(84.dp)
                                        .sonoraSharedArtwork("art-alb-${latest.collectionId}", RoundedCornerShape(10.dp))
                                        .clip(RoundedCornerShape(10.dp))
                                        .background(SecondarySurface),
                                    contentAlignment = Alignment.Center
                                ) {
                                    val cardArt = ArtworkUrlUpgrader.upgrade(latest.artworkUrl, ArtworkTier.CARD)
                                    if (!cardArt.isNullOrBlank()) {
                                        AsyncImage(
                                            model = ImageRequest.Builder(context).data(cardArt).size(400).crossfade(true).build(),
                                            contentDescription = latest.title,
                                            contentScale = ContentScale.Crop,
                                            modifier = Modifier.fillMaxSize()
                                        )
                                    } else {
                                        PhIcon(SonoraIcons.MusicNote, null, tint = colors.textMuted, size = 24.dp)
                                    }
                                }
                                Spacer(Modifier.width(14.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = if (yr.isNotBlank()) "$typeLabel · $yr" else typeLabel,
                                        style = MaterialTheme.typography.labelSmall.tabular,
                                        color = colors.accent
                                    )
                                    Spacer(Modifier.height(3.dp))
                                    Text(
                                        text = latest.title,
                                        style = MaterialTheme.typography.titleMedium,
                                        color = Color.White,
                                        maxLines = 2,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    val dateStr = latest.releaseDate.take(10)
                                    if (dateStr.length >= 7) {
                                        Spacer(Modifier.height(2.dp))
                                        Text(
                                            text = dateStr,
                                            style = MaterialTheme.typography.bodySmall.tabular,
                                            color = colors.textMuted
                                        )
                                    }
                                }
                                PhIcon(SonoraIcons.ChevronRight, null, tint = colors.textMuted, size = 18.dp)
                            }
                            Spacer(Modifier.height(20.dp))
                        }
                    }

                    // 2. Top Songs (5-row preview + See All)
                    if (songs.isNotEmpty()) {
                        item(key = "artist_songs_header") {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 20.dp, vertical = 8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Text("Top Songs", style = MaterialTheme.typography.titleLarge)
                                if (songs.size > 5) {
                                    Text(
                                        text = if (showAllSongs) "Show Less" else "See All",
                                        style = MaterialTheme.typography.labelLarge,
                                        color = colors.accent,
                                        modifier = Modifier.clickable { showAllSongs = !showAllSongs }
                                    )
                                }
                            }
                        }
                        itemsIndexed(shownSongs, key = { idx, t -> "${t.canonicalId}_$idx" }) { idx, track ->
                            TrackRow(
                                track = track,
                                isActive = track.canonicalId == activeTrackId,
                                leadingIndex = idx + 1,
                                onClick = { onPlayTracks(songs, idx) },
                                onPlayNext = { onPlayNext(track) },
                                onAddToQueue = { onAddToQueue(track) },
                                onMoreClick = { onTrackMore(track) }
                            )
                        }
                    }

                    // 3. Albums (strictly studio albums, newest-first)
                    if (!res?.albums.isNullOrEmpty()) {
                        item(key = "artist_albums") {
                            Spacer(Modifier.height(22.dp))
                            Text(
                                text = "Albums",
                                style = MaterialTheme.typography.titleLarge,
                                modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp)
                            )
                            ReleaseCarousel(res?.albums.orEmpty(), onOpenAlbum)
                        }
                    }

                    // 4. Singles & EPs (strictly separated, newest-first)
                    if (!res?.singles.isNullOrEmpty()) {
                        item(key = "artist_singles") {
                            Spacer(Modifier.height(22.dp))
                            Text(
                                text = "Singles & EPs",
                                style = MaterialTheme.typography.titleLarge,
                                modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp)
                            )
                            ReleaseCarousel(res?.singles.orEmpty(), onOpenAlbum)
                        }
                    }

                    // 5. Similar Artists (108dp circular portraits carrying Deezer artist IDs)
                    if (!res?.similarArtists.isNullOrEmpty()) {
                        item(key = "artist_similar") {
                            Spacer(Modifier.height(24.dp))
                            Text(
                                text = "Similar Artists",
                                style = MaterialTheme.typography.titleLarge,
                                modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp)
                            )
                            SimilarArtistsRow(res?.similarArtists.orEmpty()) { sim ->
                                onOpenArtist(sim.name, sim.deezerArtistId)
                            }
                        }
                    }

                    if (songs.isEmpty() && res?.albums.isNullOrEmpty() && res?.singles.isNullOrEmpty()) {
                        item(key = "artist_empty") {
                            Box(
                                modifier = Modifier.fillMaxWidth().padding(32.dp),
                                contentAlignment = Alignment.Center
                            ) {
                                Text(
                                    text = res?.error ?: "No releases found.",
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = colors.textMuted
                                )
                            }
                        }
                    }
                }
            }

            // Sticky frosted top bar on scroll
            if (stickyBarAlpha > 0.02f) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .alpha(stickyBarAlpha)
                        .background(Color(0xEB101012))
                        .statusBarsPadding()
                        .height(58.dp)
                        .padding(start = 66.dp, end = 16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(
                        text = displayName,
                        style = MaterialTheme.typography.titleMedium,
                        color = Color.White,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f)
                    )
                    if (songs.isNotEmpty()) {
                        Box(
                            modifier = Modifier
                                .size(34.dp)
                                .clip(RoundedCornerShape(10.dp))
                                .background(colors.accent)
                                .clickable { onPlayTracks(songs, 0) },
                            contentAlignment = Alignment.Center
                        ) {
                            PhIcon(SonoraIcons.PlayFill, "Play", tint = Color.White, size = 16.dp)
                        }
                    }
                }
            }
        }

        // High-contrast floating circular glass back button over bright artist photos
        FloatingBackButton(
            onClick = onBack,
            fillColor = Color(0xB8101014),
            modifier = Modifier.align(Alignment.TopStart)
        )
    }
}

@Composable
private fun ReleaseCarousel(
    items: List<NativeAlbumItem>,
    onOpenAlbum: (String) -> Unit
) {
    val context = LocalContext.current
    val colors = LocalSonoraColors.current
    LazyRow(
        contentPadding = PaddingValues(horizontal = 20.dp),
        horizontalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        items(items, key = { it.collectionId }) { album ->
            Column(
                modifier = Modifier
                    .width(164.dp)
                    .clickable { onOpenAlbum(album.collectionId) }
            ) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .aspectRatio(1f)
                        .sonoraSharedArtwork("art-alb-${album.collectionId}", RoundedCornerShape(12.dp))
                        .clip(RoundedCornerShape(12.dp))
                        .background(GroupedSurface),
                    contentAlignment = Alignment.Center
                ) {
                    val cardArt = ArtworkUrlUpgrader.upgrade(album.artworkUrl, ArtworkTier.CARD)
                    if (!cardArt.isNullOrBlank()) {
                        AsyncImage(
                            model = ImageRequest.Builder(context).data(cardArt).size(500).crossfade(true).build(),
                            contentDescription = album.title,
                            contentScale = ContentScale.Crop,
                            modifier = Modifier.fillMaxSize()
                        )
                    } else {
                        PhIcon(SonoraIcons.MusicNote, null, tint = colors.textMuted, size = 28.dp)
                    }
                }
                Spacer(Modifier.height(7.dp))
                Text(
                    text = album.title,
                    style = MaterialTheme.typography.titleSmall,
                    color = Color.White,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                val yr = album.releaseDate.take(4)
                if (yr.isNotBlank()) {
                    Text(
                        text = yr,
                        style = MaterialTheme.typography.bodySmall.tabular,
                        color = colors.textMuted,
                        maxLines = 1
                    )
                }
            }
        }
    }
}

@Composable
private fun SimilarArtistsRow(
    artists: List<SimilarArtistItem>,
    onOpenArtist: (SimilarArtistItem) -> Unit
) {
    val context = LocalContext.current
    val colors = LocalSonoraColors.current
    LazyRow(
        contentPadding = PaddingValues(horizontal = 20.dp),
        horizontalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        items(artists, key = { it.artistId }) { artist ->
            Column(
                modifier = Modifier
                    .width(108.dp)
                    .clickable { onOpenArtist(artist) },
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Box(
                    modifier = Modifier
                        .size(108.dp)
                        .clip(CircleShape)
                        .background(GroupedSurface),
                    contentAlignment = Alignment.Center
                ) {
                    val cardArt = ArtworkUrlUpgrader.upgrade(artist.artworkUrl, ArtworkTier.CARD, isArtistPortrait = true)
                    if (!cardArt.isNullOrBlank()) {
                        AsyncImage(
                            model = ImageRequest.Builder(context).data(cardArt).size(360).crossfade(true).build(),
                            contentDescription = artist.name,
                            contentScale = ContentScale.Crop,
                            alignment = BiasAlignment(0f, -0.25f),
                            modifier = Modifier.fillMaxSize()
                        )
                    } else {
                        PhIcon(SonoraIcons.User, null, tint = colors.textMuted, size = 34.dp)
                    }
                }
                Spacer(Modifier.height(8.dp))
                Text(
                    text = artist.name,
                    style = MaterialTheme.typography.labelLarge,
                    color = Color.White,
                    maxLines = 2,
                    textAlign = TextAlign.Center,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
    }
}
