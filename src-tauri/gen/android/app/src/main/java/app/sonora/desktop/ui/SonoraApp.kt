package app.sonora.desktop.ui

import android.content.Intent
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.ExperimentalSharedTransitionApi
import androidx.compose.animation.SharedTransitionLayout
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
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
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import app.sonora.desktop.IncomingLinkRouter
import app.sonora.desktop.IncomingLinkTarget
import app.sonora.desktop.SpotifyImporter
import app.sonora.desktop.YouTubePlaylistPreview
import app.sonora.desktop.data.ArtistCreditParser
import app.sonora.desktop.data.NativeTrackItem
import app.sonora.desktop.data.SonoraPreferences
import app.sonora.desktop.data.SonoraSettingsSnapshot
import app.sonora.desktop.ui.components.ArtistPickerSheet
import app.sonora.desktop.ui.components.EqualizerSheet
import app.sonora.desktop.ui.components.FocusMixerSheet
import app.sonora.desktop.ui.components.LyricsOverlay
import app.sonora.desktop.ui.components.QueueSheet
import app.sonora.desktop.ui.components.SonoraFloatingBar
import app.sonora.desktop.ui.components.SonoraToastController
import app.sonora.desktop.ui.components.SonoraToastHost
import app.sonora.desktop.ui.components.SpotifyImportSheet
import app.sonora.desktop.ui.components.TrackActionSheet
import app.sonora.desktop.ui.screens.AlbumDetailScreen
import app.sonora.desktop.ui.screens.ArtistDetailScreen
import app.sonora.desktop.ui.screens.FriendsScreen
import app.sonora.desktop.ui.screens.HomeScreen
import app.sonora.desktop.ui.screens.LibraryScreen
import app.sonora.desktop.ui.screens.LicensesScreen
import app.sonora.desktop.ui.screens.NowPlayingScreen
import app.sonora.desktop.ui.screens.PlaylistDetailScreen
import app.sonora.desktop.ui.screens.SearchScreen
import app.sonora.desktop.ui.screens.SettingsScreen
import app.sonora.desktop.ui.theme.GroupedSurface
import app.sonora.desktop.ui.theme.LocalAnimatedVisibilityScope
import app.sonora.desktop.ui.theme.LocalReducedMotion
import app.sonora.desktop.ui.theme.LocalSharedTransitionScope
import app.sonora.desktop.ui.theme.LocalSonoraColors
import app.sonora.desktop.ui.theme.OledBlack
import app.sonora.desktop.ui.theme.SecondarySurface
import app.sonora.desktop.ui.theme.SonoraTheme
import app.sonora.desktop.ui.theme.isSystemReducedMotion
import app.sonora.desktop.ui.theme.specularGlass
import app.sonora.desktop.ui.theme.tabular
import app.sonora.desktop.viewmodel.FriendsViewModel
import app.sonora.desktop.viewmodel.HomeViewModel
import app.sonora.desktop.viewmodel.LibraryViewModel
import app.sonora.desktop.viewmodel.LyricsViewModel
import app.sonora.desktop.viewmodel.PlaybackViewModel
import app.sonora.desktop.viewmodel.SearchViewModel
import coil.compose.AsyncImage
import coil.request.ImageRequest
import kotlinx.coroutines.launch

@OptIn(ExperimentalSharedTransitionApi::class)
@Composable
fun SonoraApp(
    onExitToBackground: () -> Unit,
    playbackViewModel: PlaybackViewModel = viewModel(),
    homeViewModel: HomeViewModel = viewModel(),
    searchViewModel: SearchViewModel = viewModel(),
    libraryViewModel: LibraryViewModel = viewModel(),
    lyricsViewModel: LyricsViewModel = viewModel(),
    friendsViewModel: FriendsViewModel = viewModel()
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val reducedMotion = remember(context) { isSystemReducedMotion(context) }
    val toastController = remember(scope) { SonoraToastController(scope) }
    val settings by SonoraPreferences.settingsSnapshot(context).collectAsState(initial = SonoraSettingsSnapshot())

    val playbackState by playbackViewModel.uiState.collectAsState()
    val ambientState by playbackViewModel.ambientState.collectAsState()
    val incomingShare by IncomingLinkRouter.pendingEvent.collectAsState()
    val homeState by homeViewModel.uiState.collectAsState()
    val searchState by searchViewModel.uiState.collectAsState()
    val libraryState by libraryViewModel.uiState.collectAsState()
    val importState by libraryViewModel.importState.collectAsState()
    val lyricsState by lyricsViewModel.uiState.collectAsState()
    val friendsState by friendsViewModel.uiState.collectAsState()

    val navController = rememberNavController()
    val backEntry by navController.currentBackStackEntryAsState()
    val currentRoute = backEntry?.destination?.route ?: "home"
    val homeListState = rememberLazyListState()

    var nowPlayingOpen by remember { mutableStateOf(false) }
    var lyricsOpen by remember { mutableStateOf(false) }
    var queueOpen by remember { mutableStateOf(false) }
    var eqOpen by remember { mutableStateOf(false) }
    var focusMixerOpen by remember { mutableStateOf(false) }
    var spotifyImportOpen by remember { mutableStateOf(false) }
    var prefilledSpotifyUrl by remember { mutableStateOf<String?>(null) }
    var incomingStatusText by remember { mutableStateOf<String?>(null) }
    var ytPlaylistPreview by remember { mutableStateOf<YouTubePlaylistPreview?>(null) }
    var actionTrack by remember { mutableStateOf<Pair<NativeTrackItem, String?>?>(null) }
    var friendPickerTrack by remember { mutableStateOf<NativeTrackItem?>(null) }
    var artistPickerChoices by remember { mutableStateOf<Pair<List<String>, String?>?>(null) }
    var searchFocusTrigger by remember { mutableIntStateOf(0) }

    fun navigateToArtist(artistName: String, dzId: String? = null, knownTrackTitle: String? = null) {
        val clean = artistName.trim()
        if (clean.isEmpty() && dzId.isNullOrBlank()) return
        val encName = Uri.encode(clean.ifBlank { dzId.orEmpty() })
        val encDz = Uri.encode(dzId.orEmpty())
        val encTrack = Uri.encode(knownTrackTitle.orEmpty())
        navController.navigate("artist/$encName?dzId=$encDz&track=$encTrack")
    }

    fun requestOpenArtist(rawCredit: String, knownTrackTitle: String? = null, directDzId: String? = null) {
        if (!directDzId.isNullOrBlank()) {
            navigateToArtist(rawCredit, dzId = directDzId, knownTrackTitle = knownTrackTitle)
            return
        }
        val clean = rawCredit.trim()
        if (clean.startsWith("dz:")) {
            navigateToArtist("", dzId = clean.removePrefix("dz:"), knownTrackTitle = knownTrackTitle)
            return
        }
        val split = ArtistCreditParser.splitArtists(clean)
        when {
            split.isEmpty() -> Unit
            split.size == 1 -> navigateToArtist(split.first(), knownTrackTitle = knownTrackTitle)
            else -> artistPickerChoices = split to knownTrackTitle
        }
    }

    fun showToast(msg: String) {
        toastController.show(msg)
    }

    fun handleSendToFriend(track: NativeTrackItem) {
        when (friendsState.friends.size) {
            0 -> {
                nowPlayingOpen = false
                navController.navigate("friends") { launchSingleTop = true }
                showToast("Add a friend first")
            }
            1 -> {
                friendsViewModel.sendTrackToFriend(friendsState.friends.first().friendCode, track, ::showToast)
            }
            else -> {
                friendPickerTrack = track
            }
        }
    }

    fun handleShareTrack(track: NativeTrackItem) {
        val shareIntent = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_TEXT, "Listening to ${track.title} by ${track.artist} on SONORA")
        }
        runCatching {
            context.startActivity(Intent.createChooser(shareIntent, "Share track"))
        }
    }

    LaunchedEffect(Unit) {
        playbackViewModel.openNowPlayingEvents.collect {
            nowPlayingOpen = true
        }
    }

    LaunchedEffect(Unit) {
        playbackViewModel.toastEvents.collect { msg ->
            toastController.show(msg)
        }
    }

    LaunchedEffect(Unit) {
        playbackViewModel.richToastEvents.collect { evt ->
            toastController.showEvent(evt)
        }
    }

    // Handle incoming Share-Sheet & deep-link intents (cold & warm)
    LaunchedEffect(incomingShare?.id) {
        val event = incomingShare ?: return@LaunchedEffect
        IncomingLinkRouter.consumeEvent(event.id)
        try {
            val resolvedTarget = if (event.target is IncomingLinkTarget.SpotifyShortLink) {
                incomingStatusText = "Resolving Spotify link..."
                val resolvedUrl = IncomingLinkRouter.resolveShortSpotifyUrl(event.target.url)
                IncomingLinkRouter.classifyUrl(resolvedUrl)
            } else {
                event.target
            }
            when (resolvedTarget) {
                is IncomingLinkTarget.YouTubeTrack -> {
                    incomingStatusText = "Opening shared track..."
                    val track = IncomingLinkRouter.resolveYouTubeTrack(resolvedTarget.videoId)
                    if (track != null) {
                        playbackViewModel.playTrack(track)
                        nowPlayingOpen = true
                    } else {
                        showToast("Could not load YouTube track")
                    }
                }
                is IncomingLinkTarget.YouTubePlaylist -> {
                    incomingStatusText = "Loading playlist..."
                    val preview = IncomingLinkRouter.resolveYouTubePlaylist(resolvedTarget.listId)
                    if (preview != null) {
                        ytPlaylistPreview = preview
                    } else {
                        showToast("Could not load YouTube playlist")
                    }
                }
                is IncomingLinkTarget.SpotifyTrack -> {
                    incomingStatusText = "Opening shared track..."
                    val res = SpotifyImporter.importFromLink(resolvedTarget.url)
                    val first = res.tracks.firstOrNull()
                    if (res.ok && first != null) {
                        playbackViewModel.playTrack(
                            NativeTrackItem(
                                canonicalId = first.canonicalId,
                                title = first.title,
                                artist = first.artist,
                                album = first.album,
                                artworkUrl = first.artworkUrl ?: res.artworkUrl,
                                durationMs = first.durationMs,
                                sourceType = "spotify"
                            )
                        )
                        nowPlayingOpen = true
                    } else {
                        showToast(res.error ?: "Could not open Spotify track")
                    }
                }
                is IncomingLinkTarget.SpotifyCollection -> {
                    prefilledSpotifyUrl = resolvedTarget.url
                    libraryViewModel.resetImportState()
                    spotifyImportOpen = true
                }
                is IncomingLinkTarget.SpotifyShortLink,
                IncomingLinkTarget.Unsupported -> {
                    showToast("No supported YouTube or Spotify link found")
                }
            }
        } finally {
            incomingStatusText = null
        }
    }

    // Load synced lyrics whenever active track or its matched YouTube videoId changes while Now Playing or Lyrics is open
    LaunchedEffect(
        playbackState.currentTrack?.canonicalId,
        playbackState.currentTrack?.matchedVideoId,
        nowPlayingOpen,
        lyricsOpen
    ) {
        if (nowPlayingOpen || lyricsOpen) {
            lyricsViewModel.loadForTrack(playbackState.currentTrack ?: playbackState.lastPlayedTrack)
        }
    }

    // Broadcast live playback state to active Listen Together (Jam) room
    LaunchedEffect(playbackState.currentTrack?.canonicalId, playbackState.isPlaying, friendsState.jamConnected) {
        val activeTrack = playbackState.currentTrack
        if (friendsState.jamConnected && activeTrack != null) {
            friendsViewModel.broadcastJamState(
                track = activeTrack,
                positionMs = playbackViewModel.getLatestPositionMs(),
                isPlaying = playbackState.isPlaying
            )
        }
    }

    // Native Predictive Back Stack: modals -> Lyrics/Queue/EQ/Focus -> Now Playing -> NavHost -> Home -> background
    BackHandler {
        when {
            artistPickerChoices != null -> artistPickerChoices = null
            friendPickerTrack != null -> friendPickerTrack = null
            actionTrack != null -> actionTrack = null
            ytPlaylistPreview != null -> ytPlaylistPreview = null
            focusMixerOpen -> focusMixerOpen = false
            spotifyImportOpen -> {
                if (!importState.saving) {
                    spotifyImportOpen = false
                    prefilledSpotifyUrl = null
                    libraryViewModel.resetImportState()
                }
            }
            eqOpen -> eqOpen = false
            queueOpen -> queueOpen = false
            lyricsOpen -> lyricsOpen = false
            nowPlayingOpen -> nowPlayingOpen = false
            navController.previousBackStackEntry != null -> navController.popBackStack()
            currentRoute != "home" -> navController.navigate("home") {
                popUpTo("home") { inclusive = false }
                launchSingleTop = true
            }
            else -> onExitToBackground()
        }
    }

    SonoraTheme(accent = settings.accentOption) {
        SharedTransitionLayout {
            CompositionLocalProvider(
                LocalSharedTransitionScope provides this,
                LocalReducedMotion provides reducedMotion
            ) {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(OledBlack)
                ) {
                    NavHost(
                        navController = navController,
                        startDestination = "home",
                        enterTransition = { fadeIn(tween(if (reducedMotion) 120 else 220)) },
                        exitTransition = { fadeOut(tween(if (reducedMotion) 120 else 220)) },
                        modifier = Modifier.fillMaxSize()
                    ) {
                        composable("home") {
                            CompositionLocalProvider(LocalAnimatedVisibilityScope provides this) {
                                HomeScreen(
                                    state = homeState,
                                    activeTrackId = playbackState.currentTrack?.canonicalId,
                                    listState = homeListState,
                                    onRefresh = homeViewModel::refresh,
                                    onSelectRegion = homeViewModel::selectChartRegion,
                                    onOpenLibrary = { navController.navigate("library") { launchSingleTop = true } },
                                    onOpenFriends = { navController.navigate("friends") { launchSingleTop = true } },
                                    onOpenSettings = { navController.navigate("settings") { launchSingleTop = true } },
                                    onOpenAlbum = { alb ->
                                        navController.navigate("album/${Uri.encode(alb.collectionId)}")
                                    },
                                    onOpenMix = { catId ->
                                        navController.navigate("playlist/${Uri.encode("mix:$catId")}")
                                    },
                                    onPlayTracks = { list, idx -> playbackViewModel.playQueue(list, idx, true) },
                                    onTrackMore = { track -> actionTrack = track to null }
                                )
                            }
                        }

                        composable("search") {
                            CompositionLocalProvider(LocalAnimatedVisibilityScope provides this) {
                                SearchScreen(
                                    state = searchState,
                                    activeTrackId = playbackState.currentTrack?.canonicalId,
                                    onQueryChange = searchViewModel::onQueryChange,
                                    onSubmitQuery = searchViewModel::submitQuery,
                                    onRemoveRecent = searchViewModel::removeRecent,
                                    onClearRecents = searchViewModel::clearRecents,
                                    onOpenMix = { catId ->
                                        navController.navigate("playlist/${Uri.encode("mix:$catId")}")
                                    },
                                    onPlayTracks = { list, idx -> playbackViewModel.playQueue(list, idx, true) },
                                    onPlayNext = playbackViewModel::playNext,
                                    onAddToQueue = playbackViewModel::addToQueue,
                                    onTrackMore = { track -> actionTrack = track to null },
                                    focusTrigger = searchFocusTrigger
                                )
                            }
                        }

                        composable("library") {
                            CompositionLocalProvider(LocalAnimatedVisibilityScope provides this) {
                                LibraryScreen(
                                    state = libraryState,
                                    onOpenSmartList = { key ->
                                        navController.navigate("playlist/${Uri.encode(key)}")
                                    },
                                    onOpenPlaylist = { id ->
                                        navController.navigate("playlist/${Uri.encode(id)}")
                                    },
                                    onOpenSpotifyImport = {
                                        prefilledSpotifyUrl = null
                                        libraryViewModel.resetImportState()
                                        spotifyImportOpen = true
                                    },
                                    onCreatePlaylist = { name -> libraryViewModel.createPlaylist(name) },
                                    onPlayTracks = { list, idx -> playbackViewModel.playQueue(list, idx, true) },
                                    focusMixerActive = ambientState.isRunning,
                                    onOpenFocusMixer = { focusMixerOpen = true },
                                    onOpenArtist = { key -> requestOpenArtist(key) },
                                    onOpenAlbum = { cid -> navController.navigate("album/${Uri.encode(cid)}") }
                                )
                            }
                        }

                        composable("friends") {
                            FriendsScreen(
                                state = friendsState,
                                currentTrack = playbackState.currentTrack,
                                onBack = { navController.popBackStack() },
                                onSaveHandle = friendsViewModel::saveHandle,
                                onAddFriend = friendsViewModel::addFriendByCode,
                                onRefresh = friendsViewModel::refreshFriends,
                                onSendTrackToFriend = { code ->
                                    playbackState.currentTrack?.let { tr ->
                                        friendsViewModel.sendTrackToFriend(code, tr, ::showToast)
                                    }
                                },
                                onStartOrJoinJam = { code ->
                                    friendsViewModel.startOrJoinJam(
                                        roomCode = code,
                                        getLocalPositionMs = playbackViewModel::getLatestPositionMs,
                                        onSeekToRemote = playbackViewModel::seekTo,
                                        onPlayRemoteTrack = playbackViewModel::playTrack
                                    )
                                },
                                onLeaveJam = friendsViewModel::leaveJam
                            )
                        }

                        composable("settings") {
                            SettingsScreen(
                                limiterActive = playbackState.limiterActive,
                                onBack = { navController.popBackStack() },
                                onOpenEqualizer = { eqOpen = true },
                                onOpenSpotifyImport = {
                                    prefilledSpotifyUrl = null
                                    libraryViewModel.resetImportState()
                                    spotifyImportOpen = true
                                },
                                onOpenLicenses = { navController.navigate("licenses") { launchSingleTop = true } },
                                onApplyCrossfade = playbackViewModel::setCrossfadeSec,
                                onApplyNormalization = playbackViewModel::setNormalization,
                                onApplyGapless = playbackViewModel::setGaplessEnabled,
                                onApplySkipSilence = playbackViewModel::setSkipSilence,
                                onApplyAutoplay = playbackViewModel::setAutoplayEnabled,
                                onApplyUsbBitPerfect = playbackViewModel::setUsbBitPerfect,
                                onApplyAutoSwitchEq = playbackViewModel::setAutoSwitchDeviceEq,
                                onApplyPreferStudioMasters = playbackViewModel::setPreferStudioMasters,
                                onApplySkipSponsorBlock = playbackViewModel::setSkipSponsorBlock,
                                onResetPlaybackEngine = playbackViewModel::resetPlaybackEngine,
                                onShowToast = ::showToast
                            )
                        }

                        composable("licenses") {
                            LicensesScreen(onBack = { navController.popBackStack() })
                        }

                        composable(
                            route = "album/{collectionId}",
                            arguments = listOf(navArgument("collectionId") { type = NavType.StringType })
                        ) { entry ->
                            val cid = entry.arguments?.getString("collectionId").orEmpty()
                            CompositionLocalProvider(LocalAnimatedVisibilityScope provides this) {
                                AlbumDetailScreen(
                                    collectionId = Uri.decode(cid),
                                    activeTrackId = playbackState.currentTrack?.canonicalId,
                                    onBack = { navController.popBackStack() },
                                    onPlayTracks = { list, idx -> playbackViewModel.playQueue(list, idx, true) },
                                    onPlayNext = playbackViewModel::playNext,
                                    onAddToQueue = playbackViewModel::addToQueue,
                                    onTrackMore = { track -> actionTrack = track to null },
                                    onOpenArtist = { credit -> requestOpenArtist(credit) }
                                )
                            }
                        }

                        composable(
                            route = "artist/{artistName}?dzId={dzId}&track={track}",
                            arguments = listOf(
                                navArgument("artistName") { type = NavType.StringType },
                                navArgument("dzId") { type = NavType.StringType; defaultValue = "" },
                                navArgument("track") { type = NavType.StringType; defaultValue = "" }
                            )
                        ) { entry ->
                            val rawName = Uri.decode(entry.arguments?.getString("artistName").orEmpty())
                            val dzId = Uri.decode(entry.arguments?.getString("dzId").orEmpty()).takeIf { it.isNotBlank() }
                            val trackHint = Uri.decode(entry.arguments?.getString("track").orEmpty()).takeIf { it.isNotBlank() }
                            CompositionLocalProvider(LocalAnimatedVisibilityScope provides this) {
                                ArtistDetailScreen(
                                    artistName = rawName,
                                    deezerArtistId = dzId,
                                    knownTrackTitle = trackHint,
                                    activeTrackId = playbackState.currentTrack?.canonicalId,
                                    onBack = { navController.popBackStack() },
                                    onPlayTracks = { list, idx -> playbackViewModel.playQueue(list, idx, true) },
                                    onPlayNext = playbackViewModel::playNext,
                                    onAddToQueue = playbackViewModel::addToQueue,
                                    onTrackMore = { track -> actionTrack = track to null },
                                    onOpenAlbum = { cid -> navController.navigate("album/${Uri.encode(cid)}") },
                                    onOpenArtist = { name, nextDzId -> requestOpenArtist(name, directDzId = nextDzId) },
                                    onShowToast = ::showToast
                                )
                            }
                        }

                        composable(
                            route = "playlist/{playlistId}",
                            arguments = listOf(navArgument("playlistId") { type = NavType.StringType })
                        ) { entry ->
                            val pid = entry.arguments?.getString("playlistId").orEmpty()
                            CompositionLocalProvider(LocalAnimatedVisibilityScope provides this) {
                                PlaylistDetailScreen(
                                    routeKey = Uri.decode(pid),
                                    libraryState = libraryState,
                                    libraryViewModel = libraryViewModel,
                                    activeTrackId = playbackState.currentTrack?.canonicalId,
                                    onBack = { navController.popBackStack() },
                                    onPlayTracks = { list, idx -> playbackViewModel.playQueue(list, idx, true) },
                                    onPlayNext = playbackViewModel::playNext,
                                    onAddToQueue = playbackViewModel::addToQueue,
                                    onTrackMore = { track, currentPlId -> actionTrack = track to currentPlId }
                                )
                            }
                        }
                    }

                    // Single-row Floating Spatial Chrome (shared artwork bounds into Now Playing)
                    AnimatedVisibility(
                        visible = !nowPlayingOpen,
                        enter = fadeIn(tween(if (reducedMotion) 120 else 180)),
                        exit = fadeOut(tween(if (reducedMotion) 120 else 180)),
                        modifier = Modifier.align(Alignment.BottomCenter)
                    ) {
                        CompositionLocalProvider(LocalAnimatedVisibilityScope provides this) {
                            SonoraFloatingBar(
                                playbackState = playbackState,
                                isOnHome = currentRoute == "home",
                                isOnSearch = currentRoute == "search",
                                onHomeClick = {
                                    if (currentRoute == "home") {
                                        scope.launch { homeListState.animateScrollToItem(0) }
                                    } else {
                                        navController.navigate("home") {
                                            popUpTo("home") { inclusive = false }
                                            launchSingleTop = true
                                        }
                                    }
                                },
                                onSearchClick = {
                                    if (currentRoute == "search") {
                                        searchFocusTrigger++
                                    } else {
                                        navController.navigate("search") { launchSingleTop = true }
                                    }
                                },
                                onMiniPlayerClick = { nowPlayingOpen = true },
                                onPlayPauseClick = playbackViewModel::togglePlayPause,
                                onSkipNext = playbackViewModel::skipNext,
                                onSkipPrevious = playbackViewModel::skipPrevious
                            )
                        }
                    }

                    // Full-Screen Gesture-Driven Now Playing Sheet
                    AnimatedVisibility(
                        visible = nowPlayingOpen,
                        enter = if (reducedMotion) fadeIn(tween(120)) else slideInVertically(initialOffsetY = { it }) + fadeIn(),
                        exit = if (reducedMotion) fadeOut(tween(120)) else slideOutVertically(targetOffsetY = { it }) + fadeOut()
                    ) {
                        CompositionLocalProvider(LocalAnimatedVisibilityScope provides this) {
                            NowPlayingScreen(
                                state = playbackState,
                                positionMsFlow = playbackViewModel.positionMs,
                                sponsorSkipEvents = playbackViewModel.sponsorSkipEvents,
                                lyricsState = lyricsState,
                                playlists = libraryState.playlists,
                                motionEnabled = settings.motionAndTiltEffects && !reducedMotion,
                                overlayActive = lyricsOpen || queueOpen || eqOpen || focusMixerOpen,
                                onDismiss = { nowPlayingOpen = false },
                                onPlayPause = playbackViewModel::togglePlayPause,
                                onSkipNext = playbackViewModel::skipNext,
                                onSkipPrevious = playbackViewModel::skipPrevious,
                                onSeek = playbackViewModel::seekTo,
                                onSeekByDelta = playbackViewModel::seekByDelta,
                                onUndoSponsorSkip = playbackViewModel::undoSponsorSkip,
                                onToggleShuffle = playbackViewModel::toggleShuffle,
                                onCycleRepeat = playbackViewModel::cycleRepeat,
                                onToggleLike = playbackViewModel::toggleLike,
                                onTogglePin = playbackViewModel::togglePin,
                                onAddToQueue = playbackViewModel::addToQueue,
                                onDownload = playbackViewModel::downloadTrack,
                                onAddToPlaylist = { plId, tr ->
                                    libraryViewModel.addTrackToPlaylist(plId, tr)
                                    showToast("Added to playlist")
                                },
                                onGoToAlbum = { cid ->
                                    nowPlayingOpen = false
                                    navController.navigate("album/${Uri.encode(cid)}")
                                },
                                onGoToArtist = { artistName, knownTrack ->
                                    nowPlayingOpen = false
                                    requestOpenArtist(artistName, knownTrackTitle = knownTrack)
                                },
                                onOpenFocusMixer = { focusMixerOpen = true },
                                onOpenLyrics = { lyricsOpen = true },
                                onOpenEqualizer = { eqOpen = true },
                                onOpenQueue = { queueOpen = true },
                                onSetSleepTimerMinutes = playbackViewModel::setSleepTimerMinutes,
                                onRequestAudioVersions = playbackViewModel::loadAudioVersionCandidates,
                                onSelectAudioVersion = playbackViewModel::selectAudioVersion,
                                onResetAudioVersion = playbackViewModel::resetAudioVersionOverride,
                                onClearAudioVersions = playbackViewModel::clearAudioVersionCandidates,
                                onSendToFriend = ::handleSendToFriend,
                                onShare = ::handleShareTrack
                            )
                        }
                    }

                    // 60-120fps Synced Lyrics Overlay
                    AnimatedVisibility(
                        visible = lyricsOpen,
                        enter = if (reducedMotion) fadeIn(tween(120)) else fadeIn() + slideInVertically(initialOffsetY = { it / 6 }),
                        exit = if (reducedMotion) fadeOut(tween(120)) else fadeOut() + slideOutVertically(targetOffsetY = { it / 6 })
                    ) {
                        LyricsOverlay(
                            track = playbackState.currentTrack ?: playbackState.lastPlayedTrack,
                            isPlaying = playbackState.isPlaying,
                            lyricsState = lyricsState,
                            positionMsFlow = playbackViewModel.positionMs,
                            motionEnabled = settings.motionAndTiltEffects && !reducedMotion,
                            onClose = { lyricsOpen = false },
                            onSeek = playbackViewModel::seekTo,
                            onPlayPause = playbackViewModel::togglePlayPause,
                            onToggleTranslate = lyricsViewModel::toggleTranslate,
                            onTogglePronunciation = lyricsViewModel::togglePronunciation,
                            onAdjustOffset = lyricsViewModel::adjustOffset,
                            onRefresh = lyricsViewModel::refreshLyrics,
                            playbackSpeed = playbackState.playbackSpeed,
                            onShowToast = ::showToast
                        )
                    }

                    if (queueOpen) {
                        QueueSheet(
                            state = playbackState,
                            onDismiss = { queueOpen = false },
                            onPlayQueueIndex = { idx -> playbackViewModel.playQueue(playbackState.queue, idx, true) },
                            onPlayHistoryTrack = { tr -> playbackViewModel.playTrack(tr) },
                            onMoveQueueItem = playbackViewModel::moveQueueItem,
                            onRemoveQueueItem = playbackViewModel::removeFromQueue,
                            onPromoteToNext = playbackViewModel::promoteQueueItemToNext,
                            onToggleShuffle = playbackViewModel::toggleShuffle,
                            onCycleRepeat = playbackViewModel::cycleRepeat,
                            onToggleAutoplay = { playbackViewModel.setAutoplayEnabled(!playbackState.autoplayEnabled) },
                            onClearQueue = playbackViewModel::clearQueueWithUndo,
                            onUndoClear = playbackViewModel::restoreClearedQueue,
                            onSaveQueueAsPlaylist = { name ->
                                libraryViewModel.saveTracksAsPlaylist(name, playbackState.queue) {
                                    showToast("Saved \"$name\"")
                                }
                            }
                        )
                    }

                    if (eqOpen) {
                        EqualizerSheet(
                            eqState = playbackState.eqState,
                            onDismiss = { eqOpen = false },
                            onUpdateEq = playbackViewModel::applyDspState,
                            onSelectPreset = playbackViewModel::selectEqPreset,
                            onToggleAutoSwitchByDevice = playbackViewModel::setAutoSwitchDeviceEq,
                            playbackSpeed = playbackState.playbackSpeed,
                            playbackPitch = playbackState.playbackPitch,
                            lockPitch = playbackState.lockPitch,
                            stereoBalance = playbackState.stereoBalance,
                            monoDownmix = playbackState.monoDownmix,
                            onSetSpeedAndPitch = playbackViewModel::setPlaybackSpeedAndPitch,
                            onResetSpeedAndPitch = playbackViewModel::resetSpeedAndPitch,
                            onSetStereoBalance = playbackViewModel::setStereoBalance,
                            onSetMonoDownmix = playbackViewModel::setMonoDownmix
                        )
                    }

                    if (focusMixerOpen) {
                        FocusMixerSheet(
                            state = ambientState,
                            onUpdateLevels = playbackViewModel::updateAmbientMixer,
                            onToggleSoloPlayPause = playbackViewModel::toggleSoloFocusPlayPause,
                            onStopAll = playbackViewModel::stopAmbientMixer,
                            onSetTimerMinutes = playbackViewModel::setAmbientFocusTimerMinutes,
                            onDismiss = { focusMixerOpen = false }
                        )
                    }

                    if (spotifyImportOpen) {
                        SpotifyImportSheet(
                            state = importState,
                            onDismiss = {
                                spotifyImportOpen = false
                                prefilledSpotifyUrl = null
                                libraryViewModel.resetImportState()
                            },
                            onImportLink = libraryViewModel::importSpotifyLink,
                            onPickCsvUri = libraryViewModel::parseSpotifyCsvUri,
                            onParseCsvText = libraryViewModel::parseSpotifyCsvText,
                            onSaveImport = { name, dest ->
                                libraryViewModel.saveSpotifyImport(name, dest)
                                spotifyImportOpen = false
                                prefilledSpotifyUrl = null
                                showToast("Imported to Library")
                            },
                            onBackToInput = libraryViewModel::clearImportPreview,
                            initialLinkUrl = prefilledSpotifyUrl
                        )
                    }

                    artistPickerChoices?.let { (artists, knownTrack) ->
                        ArtistPickerSheet(
                            artists = artists,
                            onSelect = { name, dzId ->
                                artistPickerChoices = null
                                navigateToArtist(name, dzId = dzId, knownTrackTitle = knownTrack)
                            },
                            onDismiss = { artistPickerChoices = null }
                        )
                    }

                    ytPlaylistPreview?.let { preview ->
                        YouTubePlaylistPreviewSheet(
                            preview = preview,
                            onDismiss = { ytPlaylistPreview = null },
                            onPlayAll = {
                                playbackViewModel.playQueue(preview.tracks, 0, true)
                                ytPlaylistPreview = null
                                nowPlayingOpen = true
                            },
                            onSavePlaylist = {
                                libraryViewModel.saveTracksAsPlaylist(preview.title, preview.tracks) {
                                    showToast("Saved \"${preview.title}\"")
                                }
                                ytPlaylistPreview = null
                            }
                        )
                    }

                    actionTrack?.let { (track, currentPlId) ->
                        TrackActionSheet(
                            track = track,
                            isLiked = track.canonicalId in playbackState.likedIds,
                            isPinned = track.canonicalId in playbackState.pinnedIds,
                            playlists = libraryState.playlists,
                            onDismiss = { actionTrack = null },
                            onPlayNext = { playbackViewModel.playNext(track) },
                            onAddToQueue = { playbackViewModel.addToQueue(track) },
                            onToggleLike = { playbackViewModel.toggleLike(track) },
                            onTogglePin = { playbackViewModel.togglePin(track) },
                            onDownload = { playbackViewModel.downloadTrack(track) },
                            onAddToPlaylist = { plId ->
                                libraryViewModel.addTrackToPlaylist(plId, track)
                                showToast("Added to playlist")
                            },
                            onGoToAlbum = track.collectionId?.takeIf { it.isNotBlank() }?.let { cid ->
                                { navController.navigate("album/${Uri.encode(cid)}") }
                            },
                            onGoToArtist = track.artist.takeIf { it.isNotBlank() }?.let { art ->
                                { requestOpenArtist(art, knownTrackTitle = track.title) }
                            },
                            onSendToFriend = { handleSendToFriend(track) },
                            onShare = { handleShareTrack(track) },
                            onRemoveFromCurrentPlaylist = currentPlId?.let { plId ->
                                {
                                    libraryViewModel.removeTrackFromPlaylist(plId, track.canonicalId) { removed ->
                                        toastController.show(
                                            message = "Removed ${track.title}",
                                            actionLabel = "Undo",
                                            durationMs = 4_000L,
                                            onAction = { libraryViewModel.restorePlaylistTrack(removed) }
                                        )
                                    }
                                }
                            }
                        )
                    }

                    friendPickerTrack?.let { tr ->
                        AlertDialog(
                            onDismissRequest = { friendPickerTrack = null },
                            containerColor = SecondarySurface,
                            title = { Text("Send \"${tr.title}\" to", style = MaterialTheme.typography.titleMedium) },
                            text = {
                                Column(modifier = Modifier.fillMaxWidth()) {
                                    friendsState.friends.forEach { friend ->
                                        Text(
                                            text = "@${friend.handle}",
                                            style = MaterialTheme.typography.bodyLarge,
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .clickable {
                                                    friendsViewModel.sendTrackToFriend(friend.friendCode, tr, ::showToast)
                                                    friendPickerTrack = null
                                                }
                                                .padding(vertical = 12.dp)
                                        )
                                    }
                                }
                            },
                            confirmButton = {
                                TextButton(onClick = { friendPickerTrack = null }) {
                                    Text("Cancel")
                                }
                            }
                        )
                    }

                    // Non-blocking top status pill while resolving incoming shared links
                    AnimatedVisibility(
                        visible = incomingStatusText != null,
                        enter = fadeIn(),
                        exit = fadeOut(),
                        modifier = Modifier
                            .align(Alignment.TopCenter)
                            .padding(top = 56.dp, start = 24.dp, end = 24.dp)
                    ) {
                        Row(
                            modifier = Modifier
                                .specularGlass(RoundedCornerShape(14.dp))
                                .padding(horizontal = 16.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            CircularProgressIndicator(
                                modifier = Modifier.size(16.dp),
                                strokeWidth = 2.dp,
                                color = LocalSonoraColors.current.accent
                            )
                            Text(
                                text = incomingStatusText.orEmpty(),
                                style = MaterialTheme.typography.labelLarge
                            )
                        }
                    }

                    // Unified floating specular-glass 4-second Undo toast above the floating dock
                    SonoraToastHost(
                        controller = toastController,
                        bottomPadding = if (nowPlayingOpen) 88.dp else 92.dp,
                        modifier = Modifier.align(Alignment.BottomCenter)
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun YouTubePlaylistPreviewSheet(
    preview: YouTubePlaylistPreview,
    onDismiss: () -> Unit,
    onPlayAll: () -> Unit,
    onSavePlaylist: () -> Unit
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
                .padding(horizontal = 20.dp, vertical = 8.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically
            ) {
                AsyncImage(
                    model = ImageRequest.Builder(context)
                        .data(preview.artworkUrl)
                        .size(200)
                        .crossfade(true)
                        .build(),
                    contentDescription = preview.title,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier
                        .size(64.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .background(SecondarySurface)
                )
                Spacer(Modifier.width(14.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = preview.title,
                        style = MaterialTheme.typography.titleMedium,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = "${preview.author} · ${preview.tracks.size} tracks",
                        style = MaterialTheme.typography.bodySmall.tabular,
                        color = colors.textMuted,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
            Spacer(Modifier.height(14.dp))
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(12.dp))
                        .background(colors.accent)
                        .clickable(onClick = onPlayAll)
                        .padding(vertical = 12.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        text = "Play All",
                        style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.SemiBold),
                        color = Color.White
                    )
                }
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(12.dp))
                        .background(SecondarySurface)
                        .clickable(onClick = onSavePlaylist)
                        .padding(vertical = 12.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        text = "Save as Playlist",
                        style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.SemiBold),
                        color = Color.White
                    )
                }
            }
            Spacer(Modifier.height(14.dp))
            LazyColumn(
                modifier = Modifier
                    .fillMaxWidth()
                    .height((preview.tracks.size.coerceAtMost(5) * 52).dp)
            ) {
                items(preview.tracks.take(25), key = { it.canonicalId }) { track ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = track.title,
                                style = MaterialTheme.typography.bodyMedium,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                text = track.artist,
                                style = MaterialTheme.typography.bodySmall,
                                color = colors.textMuted,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                }
            }
            Spacer(Modifier.height(8.dp))
        }
    }
}
