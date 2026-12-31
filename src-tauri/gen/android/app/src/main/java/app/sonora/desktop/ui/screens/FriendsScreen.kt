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
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.sonora.desktop.data.NativeTrackItem
import app.sonora.desktop.ui.components.DETAIL_TOP_CLEARANCE
import app.sonora.desktop.ui.components.FloatingBackButton
import app.sonora.desktop.ui.icons.PhIcon
import app.sonora.desktop.ui.icons.SonoraIcons
import app.sonora.desktop.ui.theme.GroupedSurface
import app.sonora.desktop.ui.theme.LocalSonoraColors
import app.sonora.desktop.ui.theme.OledBlack
import app.sonora.desktop.ui.theme.SecondarySurface
import app.sonora.desktop.ui.theme.tabular
import app.sonora.desktop.viewmodel.FriendsUiState

@Composable
fun FriendsScreen(
    state: FriendsUiState,
    currentTrack: NativeTrackItem?,
    onBack: () -> Unit,
    onSaveHandle: (String) -> Unit,
    onAddFriend: (String) -> Unit,
    onRefresh: () -> Unit,
    onSendTrackToFriend: (String) -> Unit,
    onStartOrJoinJam: (String) -> Unit,
    onLeaveJam: () -> Unit
) {
    val colors = LocalSonoraColors.current
    var handleDraft by remember(state.myHandle) { mutableStateOf(state.myHandle) }
    var friendCodeDraft by remember { mutableStateOf("") }
    var jamCodeDraft by remember { mutableStateOf(state.myFriendCode) }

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
                Row(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 4.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = "Friends",
                        style = MaterialTheme.typography.headlineMedium.copy(fontSize = 30.sp),
                        color = Color.White
                    )
                    if (state.isSupabaseConfigured) {
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(10.dp))
                                .background(SecondarySurface)
                                .clickable(onClick = onRefresh)
                                .padding(horizontal = 12.dp, vertical = 7.dp)
                        ) {
                            PhIcon(SonoraIcons.Refresh, "Refresh Friends", tint = Color.White, size = 18.dp)
                        }
                    }
                }
            }

            if (!state.isSupabaseConfigured) {
                item {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(22.dp))
                            .background(GroupedSurface)
                            .padding(18.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Text("Offline-safe social mode", style = MaterialTheme.typography.titleSmall, color = Color.White)
                        Text(
                            "Live Friends activity, Queue Drops, and Listen Together (Jam) activate automatically when SUPABASE_URL and SUPABASE_ANON_KEY are configured in local.properties.",
                            style = MaterialTheme.typography.bodySmall,
                            color = Color(0xFF8E8E93)
                        )
                    }
                }
            }

            // Your Identity card
            item {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(22.dp))
                        .background(GroupedSurface)
                        .padding(18.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("Your Profile", style = MaterialTheme.typography.titleSmall, color = Color.White)
                        if (state.myFriendCode.isNotBlank()) {
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(SecondarySurface)
                                    .padding(horizontal = 10.dp, vertical = 4.dp)
                            ) {
                                Text(
                                    text = "CODE ${state.myFriendCode}",
                                    style = MaterialTheme.typography.labelSmall.tabular,
                                    color = colors.accent
                                )
                            }
                        }
                    }
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        OutlinedTextField(
                            value = handleDraft,
                            onValueChange = { handleDraft = it },
                            placeholder = { Text("@handle") },
                            singleLine = true,
                            colors = OutlinedTextFieldDefaults.colors(
                                focusedBorderColor = colors.accent,
                                unfocusedBorderColor = Color.White.copy(alpha = 0.14f),
                                focusedTextColor = Color.White,
                                unfocusedTextColor = Color.White
                            ),
                            modifier = Modifier.weight(1f)
                        )
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(12.dp))
                                .background(colors.accent)
                                .clickable { onSaveHandle(handleDraft) }
                                .padding(horizontal = 16.dp, vertical = 14.dp)
                        ) {
                            Text("Save", style = MaterialTheme.typography.labelLarge, color = Color.White)
                        }
                    }
                    if (!state.statusMessage.isNullOrBlank()) {
                        Text(state.statusMessage, style = MaterialTheme.typography.bodySmall, color = Color(0xFF8E8E93))
                    }
                }
            }

            // Listen Together (Jam)
            item {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(22.dp))
                        .background(GroupedSurface)
                        .padding(18.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column {
                            Text("Listen Together (Jam)", style = MaterialTheme.typography.titleSmall, color = Color.White)
                            Text(
                                if (state.activeJamRoom != null)
                                    "Room ${state.activeJamRoom} · 450ms drift sync"
                                else "Start or join a synchronized room",
                                style = MaterialTheme.typography.bodySmall.tabular,
                                color = Color(0xFF8E8E93)
                            )
                        }
                        Box(
                            modifier = Modifier
                                .size(9.dp)
                                .clip(CircleShape)
                                .background(if (state.jamConnected) Color(0xFF30D158) else Color(0xFF48484A))
                        )
                    }

                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        OutlinedTextField(
                            value = jamCodeDraft,
                            onValueChange = { jamCodeDraft = it.uppercase().take(8) },
                            placeholder = { Text("Room code") },
                            singleLine = true,
                            colors = OutlinedTextFieldDefaults.colors(
                                focusedBorderColor = colors.accent,
                                unfocusedBorderColor = Color.White.copy(alpha = 0.14f),
                                focusedTextColor = Color.White,
                                unfocusedTextColor = Color.White
                            ),
                            modifier = Modifier.weight(1f)
                        )
                        if (state.activeJamRoom != null) {
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(12.dp))
                                    .background(SecondarySurface)
                                    .clickable(onClick = onLeaveJam)
                                    .padding(horizontal = 16.dp, vertical = 14.dp)
                            ) {
                                Text("Leave", style = MaterialTheme.typography.labelLarge, color = colors.danger)
                            }
                        } else {
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(12.dp))
                                    .background(colors.accent)
                                    .clickable { onStartOrJoinJam(jamCodeDraft) }
                                    .padding(horizontal = 16.dp, vertical = 14.dp)
                            ) {
                                Text("Join", style = MaterialTheme.typography.labelLarge, color = Color.White)
                            }
                        }
                    }
                }
            }

            // Add Friend by Code
            item {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(22.dp))
                        .background(GroupedSurface)
                        .padding(18.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Text("Add Friend", style = MaterialTheme.typography.titleSmall, color = Color.White)
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        OutlinedTextField(
                            value = friendCodeDraft,
                            onValueChange = { friendCodeDraft = it.uppercase().take(8) },
                            placeholder = { Text("6-char Friend Code") },
                            singleLine = true,
                            colors = OutlinedTextFieldDefaults.colors(
                                focusedBorderColor = colors.accent,
                                unfocusedBorderColor = Color.White.copy(alpha = 0.14f),
                                focusedTextColor = Color.White,
                                unfocusedTextColor = Color.White
                            ),
                            modifier = Modifier.weight(1f)
                        )
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(12.dp))
                                .background(SecondarySurface)
                                .clickable {
                                    if (friendCodeDraft.isNotBlank()) {
                                        onAddFriend(friendCodeDraft)
                                        friendCodeDraft = ""
                                    }
                                }
                                .padding(horizontal = 16.dp, vertical = 14.dp)
                        ) {
                            Text("Add", style = MaterialTheme.typography.labelLarge, color = colors.accent)
                        }
                    }
                }
            }

            // Friends activity list
            item {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(22.dp))
                        .background(GroupedSurface)
                ) {
                    if (state.friends.isEmpty()) {
                        Column(modifier = Modifier.padding(18.dp)) {
                            Text("No friends linked yet", style = MaterialTheme.typography.bodyLarge, color = Color.White)
                            Spacer(Modifier.height(4.dp))
                            Text(
                                "Share your Friend Code above to see live listening activity and drop tracks into each other's queues.",
                                style = MaterialTheme.typography.bodySmall,
                                color = Color(0xFF8E8E93)
                            )
                        }
                    } else {
                        state.friends.forEachIndexed { idx, friend ->
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(18.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(40.dp)
                                        .clip(CircleShape)
                                        .background(SecondarySurface),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Text(
                                        friend.handle.take(1).uppercase().ifBlank { "?" },
                                        style = MaterialTheme.typography.titleSmall,
                                        color = Color.White
                                    )
                                }
                                Spacer(Modifier.width(12.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        "@${friend.handle}",
                                        style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.SemiBold),
                                        color = Color.White
                                    )
                                    Text(
                                        if (!friend.nowPlayingTitle.isNullOrBlank())
                                            "Listening to ${friend.nowPlayingTitle}" +
                                                (friend.nowPlayingArtist?.let { " · $it" } ?: "")
                                        else "Code ${friend.friendCode}",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = Color(0xFF8E8E93),
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                                if (currentTrack != null) {
                                    Spacer(Modifier.width(8.dp))
                                    Box(
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(10.dp))
                                            .background(SecondarySurface)
                                            .clickable { onSendTrackToFriend(friend.friendCode) }
                                            .padding(horizontal = 10.dp, vertical = 7.dp)
                                    ) {
                                        Text("Send", style = MaterialTheme.typography.labelMedium, color = colors.accent)
                                    }
                                }
                            }
                            if (idx < state.friends.lastIndex) {
                                HorizontalDivider(
                                    color = Color.White.copy(alpha = 0.06f),
                                    thickness = 1.dp,
                                    modifier = Modifier.padding(horizontal = 18.dp)
                                )
                            }
                        }
                    }
                }
            }
        }

        FloatingBackButton(onClick = onBack)
    }
}
