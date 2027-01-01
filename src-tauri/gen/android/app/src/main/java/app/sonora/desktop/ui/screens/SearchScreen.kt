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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.sonora.desktop.data.NativeTrackItem
import app.sonora.desktop.ui.components.TrackRow
import app.sonora.desktop.ui.icons.PhIcon
import app.sonora.desktop.ui.icons.SonoraIcons
import app.sonora.desktop.ui.theme.GroupedSurface
import app.sonora.desktop.ui.theme.LocalSonoraColors
import app.sonora.desktop.ui.theme.OledBlack
import app.sonora.desktop.viewmodel.SearchUiState

@Composable
fun SearchScreen(
    state: SearchUiState,
    activeTrackId: String?,
    onQueryChange: (String) -> Unit,
    onSubmitQuery: (String) -> Unit,
    onRemoveRecent: (String) -> Unit,
    onClearRecents: () -> Unit,
    onOpenMix: (String) -> Unit,
    onPlayTracks: (List<NativeTrackItem>, Int) -> Unit,
    onPlayNext: (NativeTrackItem) -> Unit,
    onAddToQueue: (NativeTrackItem) -> Unit,
    onTrackMore: (NativeTrackItem) -> Unit,
    focusTrigger: Int = 0
) {
    val colors = LocalSonoraColors.current
    val keyboard = LocalSoftwareKeyboardController.current
    val focusRequester = remember { FocusRequester() }
    var textFieldValue by remember {
        mutableStateOf(TextFieldValue(state.query, TextRange(state.query.length)))
    }

    LaunchedEffect(state.query) {
        if (textFieldValue.text != state.query) {
            textFieldValue = TextFieldValue(state.query, TextRange(state.query.length))
        }
    }

    LaunchedEffect(focusTrigger) {
        if (focusTrigger > 0) {
            textFieldValue = textFieldValue.copy(selection = TextRange(0, textFieldValue.text.length))
            runCatching { focusRequester.requestFocus() }
            keyboard?.show()
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(OledBlack)
            .statusBarsPadding()
    ) {
        // Pinned Search Header + #141416 Bar (16dp radius)
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(OledBlack)
                .padding(horizontal = 16.dp, vertical = 14.dp)
        ) {
            Text(
                text = "Search",
                style = MaterialTheme.typography.headlineLarge,
                modifier = Modifier.padding(bottom = 12.dp)
            )
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(48.dp)
                    .clip(RoundedCornerShape(16.dp))
                    .background(GroupedSurface)
                    .padding(horizontal = 14.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                PhIcon(SonoraIcons.Search, null, tint = colors.textMuted, size = 18.dp)
                Spacer(Modifier.width(10.dp))
                Box(modifier = Modifier.weight(1f), contentAlignment = Alignment.CenterStart) {
                    if (textFieldValue.text.isEmpty()) {
                        Text(
                            text = "Songs, artists, albums",
                            style = MaterialTheme.typography.bodyLarge,
                            color = colors.textMuted
                        )
                    }
                    BasicTextField(
                        value = textFieldValue,
                        onValueChange = { next ->
                            textFieldValue = next
                            if (next.text != state.query) onQueryChange(next.text)
                        },
                        singleLine = true,
                        textStyle = MaterialTheme.typography.bodyLarge.copy(color = colors.textPrimary),
                        cursorBrush = SolidColor(colors.accent),
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                        keyboardActions = KeyboardActions(
                            onSearch = {
                                keyboard?.hide()
                                onSubmitQuery(textFieldValue.text)
                            }
                        ),
                        modifier = Modifier
                            .fillMaxWidth()
                            .focusRequester(focusRequester)
                    )
                }
                if (textFieldValue.text.isNotEmpty()) {
                    IconButton(onClick = {
                        textFieldValue = TextFieldValue("")
                        onQueryChange("")
                    }, modifier = Modifier.size(30.dp)) {
                        PhIcon(SonoraIcons.Close, "Clear search", tint = colors.textMuted, size = 16.dp)
                    }
                }
            }
            if (state.isSearchingRemote) {
                Spacer(Modifier.height(6.dp))
                LinearProgressIndicator(
                    color = colors.accent,
                    trackColor = GroupedSurface,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(2.dp)
                )
            }
        }

        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(bottom = 112.dp)
        ) {
            if (state.query.isBlank()) {
                // Recent Searches (up to 8)
                if (state.recentSearches.isNotEmpty()) {
                    item(key = "recent_header") {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 16.dp, vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text("Recent Searches", style = MaterialTheme.typography.titleMedium)
                            Text(
                                text = "Clear",
                                style = MaterialTheme.typography.labelLarge,
                                color = colors.accent,
                                modifier = Modifier.clickable(onClick = onClearRecents)
                            )
                        }
                    }
                    items(state.recentSearches, key = { "rec_$it" }) { term ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable { onSubmitQuery(term) }
                                .padding(start = 16.dp, end = 8.dp, top = 10.dp, bottom = 10.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            PhIcon(SonoraIcons.Timer, null, tint = colors.textMuted, size = 16.dp)
                            Spacer(Modifier.width(12.dp))
                            Text(
                                text = term,
                                style = MaterialTheme.typography.bodyLarge,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f)
                            )
                            IconButton(onClick = { onRemoveRecent(term) }, modifier = Modifier.size(32.dp)) {
                                PhIcon(SonoraIcons.Close, "Remove", tint = colors.textMuted, size = 14.dp)
                            }
                        }
                        HorizontalDivider(
                            modifier = Modifier.padding(horizontal = 16.dp),
                            thickness = 0.5.dp,
                            color = colors.divider
                        )
                    }
                    item(key = "recent_spacer") { Spacer(Modifier.height(18.dp)) }
                }

                // Clean 2-column Browse Categories Grid (flat dark editorial tints, zero waves/circles)
                item(key = "cat_header") {
                    Text(
                        text = "Browse Categories",
                        style = MaterialTheme.typography.titleLarge,
                        modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp)
                    )
                }
                val rows = state.categories.chunked(2)
                items(rows.indices.toList(), key = { "cat_row_$it" }) { rIdx ->
                    val pair = rows[rIdx]
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 16.dp, vertical = 5.dp),
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        pair.forEach { cat ->
                            Column(
                                modifier = Modifier
                                    .weight(1f)
                                    .height(86.dp)
                                    .clip(RoundedCornerShape(16.dp))
                                    .background(Color(cat.tintHex))
                                    .clickable { onOpenMix(cat.id) }
                                    .padding(14.dp),
                                verticalArrangement = Arrangement.SpaceBetween
                            ) {
                                Text(
                                    text = cat.title,
                                    style = MaterialTheme.typography.titleMedium.copy(fontSize = 15.5.sp),
                                    color = colors.textPrimary,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                                Text(
                                    text = cat.subtitle,
                                    style = MaterialTheme.typography.bodySmall,
                                    color = colors.textSecondary,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                        }
                        if (pair.size == 1) Spacer(Modifier.weight(1f))
                    }
                }
            } else {
                // Instant local library matches (<15ms)
                if (state.localMatches.isNotEmpty()) {
                    item(key = "local_header") {
                        Text(
                            text = "In Your Library",
                            style = MaterialTheme.typography.titleSmall,
                            color = colors.textMuted,
                            modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)
                        )
                    }
                    items(state.localMatches, key = { "loc_${it.canonicalId}" }) { track ->
                        TrackRow(
                            track = track,
                            isActive = track.canonicalId == activeTrackId,
                            onClick = { onPlayTracks(state.localMatches, state.localMatches.indexOf(track).coerceAtLeast(0)) },
                            onPlayNext = { onPlayNext(track) },
                            onAddToQueue = { onAddToQueue(track) },
                            onMoreClick = { onTrackMore(track) }
                        )
                    }
                }

                // Remote NewPipeExtractor + iTunes catalog results
                if (state.remoteResults.isNotEmpty()) {
                    item(key = "remote_header") {
                        Text(
                            text = "Results",
                            style = MaterialTheme.typography.titleSmall,
                            color = colors.textMuted,
                            modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)
                        )
                    }
                    items(state.remoteResults, key = { "rem_${it.canonicalId}" }) { track ->
                        TrackRow(
                            track = track,
                            isActive = track.canonicalId == activeTrackId,
                            onClick = { onPlayTracks(state.remoteResults, state.remoteResults.indexOf(track).coerceAtLeast(0)) },
                            onPlayNext = { onPlayNext(track) },
                            onAddToQueue = { onAddToQueue(track) },
                            onMoreClick = { onTrackMore(track) }
                        )
                    }
                } else if (!state.isSearchingRemote && state.localMatches.isEmpty()) {
                    item(key = "empty_search") {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(36.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(
                                text = "No results for \"${state.query}\"",
                                style = MaterialTheme.typography.bodyMedium
                            )
                        }
                    }
                }
            }
        }
    }
}
