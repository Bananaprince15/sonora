package app.sonora.desktop.ui

import android.content.Intent
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import app.sonora.desktop.data.NativeTrackItem
import app.sonora.desktop.data.SonoraPreferences
import app.sonora.desktop.data.SonoraSettingsSnapshot
import app.sonora.desktop.ui.components.EqualizerSheet
import app.sonora.desktop.ui.components.LyricsOverlay
import app.sonora.desktop.ui.components.QueueSheet
import app.sonora.desktop.ui.components.SonoraFloatingBar
import app.sonora.desktop.ui.components.SpotifyImportSheet
import app.sonora.desktop.ui.components.TrackActionSheet
import app.sonora.desktop.ui.screens.AlbumDetailScreen
import app.sonora.desktop.ui.screens.FriendsScreen
import app.sonora.desktop.ui.screens.HomeScreen
import app.sonora.desktop.ui.screens.LibraryScreen
import app.sonora.desktop.ui.screens.LicensesScreen
import app.sonora.desktop.ui.screens.NowPlayingScreen
import app.sonora.desktop.ui.screens.PlaylistDetailScreen
import app.sonora.desktop.ui.screens.SearchScreen
import app.sonora.desktop.ui.screens.SettingsScreen
import app.sonora.desktop.ui.theme.OledBlack
import app.sonora.desktop.ui.theme.SecondarySurface
import app.sonora.desktop.ui.theme.SonoraTheme
import app.sonora.desktop.viewmodel.FriendsViewModel
import app.sonora.desktop.viewmodel.HomeViewModel
import app.sonora.desktop.viewmodel.LibraryViewModel
import app.sonora.desktop.viewmodel.LyricsViewModel
import app.sonora.desktop.viewmodel.PlaybackViewModel
import app.sonora.desktop.viewmodel.SearchViewModel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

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
    val settings by SonoraPreferences.settingsSnapshot(context).collectAsState(initial = SonoraSettingsSnapshot())

    val playbackState by playbackViewModel.uiState.collectAsState()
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
    var spotifyImportOpen by remember { mutableStateOf(false) }
    var actionTrack by remember { mutableStateOf<Pair<NativeTrackItem, String?>?>(null) }
    var friendPickerTrack by remember { mutableStateOf<NativeTrackItem?>(null) }
    var toastText by remember { mutableStateOf<String?>(null) }

    fun showToast(msg: String) {
        scope.launch {
            toastText = msg
            delay(2100L)
            if (toastText == msg) toastText = null
        }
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
            showToast(msg)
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

    // Native Predictive Back Stack: modals -> Lyrics/Queue/EQ -> Now Playing -> NavHost -> Home -> background
    BackHandler {
        when {
            friendPickerTrack != null -> friendPickerTrack = null
            actionTrack != null -> actionTrack = null
            spotifyImportOpen -> {
                if (!importState.saving) {
                    spotifyImportOpen = false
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
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(OledBlack)
        ) {
            NavHost(
                navController = navController,
                startDestination = "home",
                modifier = Modifier.fillMaxSize()
            ) {
                composable("home") {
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

                composable("search") {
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
                        onTrackMore = { track -> actionTrack = track to null }
                    )
                }

                composable("library") {
                    LibraryScreen(
                        state = libraryState,
                        onOpenSmartList = { key ->
                            navController.navigate("playlist/${Uri.encode(key)}")
                        },
                        onOpenPlaylist = { id ->
                            navController.navigate("playlist/${Uri.encode(id)}")
                        },
                        onOpenSpotifyImport = {
                            libraryViewModel.resetImportState()
                            spotifyImportOpen = true
                        },
                        onCreatePlaylist = { name -> libraryViewModel.createPlaylist(name) },
                        onPlayTracks = { list, idx -> playbackViewModel.playQueue(list, idx, true) }
                    )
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
                    AlbumDetailScreen(
                        collectionId = Uri.decode(cid),
                        activeTrackId = playbackState.currentTrack?.canonicalId,
                        onBack = { navController.popBackStack() },
                        onPlayTracks = { list, idx -> playbackViewModel.playQueue(list, idx, true) },
                        onPlayNext = playbackViewModel::playNext,
                        onAddToQueue = playbackViewModel::addToQueue,
                        onTrackMore = { track -> actionTrack = track to null }
                    )
                }

                composable(
                    route = "playlist/{playlistId}",
                    arguments = listOf(navArgument("playlistId") { type = NavType.StringType })
                ) { entry ->
                    val pid = entry.arguments?.getString("playlistId").orEmpty()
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

            // Single-row Floating Spatial Chrome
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
                    if (currentRoute != "search") {
                        navController.navigate("search") { launchSingleTop = true }
                    }
                },
                onMiniPlayerClick = { nowPlayingOpen = true },
                onPlayPauseClick = playbackViewModel::togglePlayPause,
                onSkipNext = playbackViewModel::skipNext,
                onSkipPrevious = playbackViewModel::skipPrevious,
                modifier = Modifier.align(Alignment.BottomCenter)
            )

            // Full-Screen Gesture-Driven Now Playing Sheet
            AnimatedVisibility(
                visible = nowPlayingOpen,
                enter = slideInVertically(initialOffsetY = { it }) + fadeIn(),
                exit = slideOutVertically(targetOffsetY = { it }) + fadeOut()
            ) {
                NowPlayingScreen(
                    state = playbackState,
                    positionMsFlow = playbackViewModel.positionMs,
                    sponsorSkipEvents = playbackViewModel.sponsorSkipEvents,
                    lyricsState = lyricsState,
                    playlists = libraryState.playlists,
                    motionEnabled = settings.motionAndTiltEffects,
                    overlayActive = lyricsOpen || queueOpen || eqOpen,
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

            // 60-120fps Synced Lyrics Overlay
            AnimatedVisibility(
                visible = lyricsOpen,
                enter = fadeIn() + slideInVertically(initialOffsetY = { it / 6 }),
                exit = fadeOut() + slideOutVertically(targetOffsetY = { it / 6 })
            ) {
                LyricsOverlay(
                    track = playbackState.currentTrack ?: playbackState.lastPlayedTrack,
                    isPlaying = playbackState.isPlaying,
                    lyricsState = lyricsState,
                    positionMsFlow = playbackViewModel.positionMs,
                    motionEnabled = settings.motionAndTiltEffects,
                    onClose = { lyricsOpen = false },
                    onSeek = playbackViewModel::seekTo,
                    onPlayPause = playbackViewModel::togglePlayPause,
                    onToggleTranslate = lyricsViewModel::toggleTranslate,
                    onTogglePronunciation = lyricsViewModel::togglePronunciation,
                    onAdjustOffset = lyricsViewModel::adjustOffset,
                    onRefresh = lyricsViewModel::refreshLyrics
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
                    onToggleAutoSwitchByDevice = playbackViewModel::setAutoSwitchDeviceEq
                )
            }

            if (spotifyImportOpen) {
                SpotifyImportSheet(
                    state = importState,
                    onDismiss = {
                        spotifyImportOpen = false
                        libraryViewModel.resetImportState()
                    },
                    onImportLink = libraryViewModel::importSpotifyLink,
                    onPickCsvUri = libraryViewModel::parseSpotifyCsvUri,
                    onParseCsvText = libraryViewModel::parseSpotifyCsvText,
                    onSaveImport = { name, dest ->
                        libraryViewModel.saveSpotifyImport(name, dest)
                        spotifyImportOpen = false
                        showToast("Imported to Library")
                    },
                    onBackToInput = libraryViewModel::clearImportPreview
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
                    onSendToFriend = { handleSendToFriend(track) },
                    onShare = { handleShareTrack(track) },
                    onRemoveFromCurrentPlaylist = currentPlId?.let { plId ->
                        { libraryViewModel.removeTrackFromPlaylist(plId, track.canonicalId) }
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

            // Quiet Toast Banner (kept above modals)
            AnimatedVisibility(
                visible = toastText != null,
                enter = fadeIn(),
                exit = fadeOut(),
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .padding(top = 56.dp, start = 24.dp, end = 24.dp)
            ) {
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(12.dp))
                        .background(SecondarySurface)
                        .padding(horizontal = 16.dp, vertical = 10.dp)
                ) {
                    Text(
                        text = toastText.orEmpty(),
                        style = MaterialTheme.typography.labelLarge
                    )
                }
            }
        }
    }
}
