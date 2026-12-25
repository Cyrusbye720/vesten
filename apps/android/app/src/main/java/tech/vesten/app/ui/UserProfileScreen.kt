package tech.vesten.app.ui

import android.graphics.BitmapFactory
import androidx.compose.foundation.Image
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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.outlined.Block
import androidx.compose.material.icons.outlined.ChatBubbleOutline
import androidx.compose.material.icons.outlined.FavoriteBorder
import androidx.compose.material.icons.outlined.PersonAdd
import androidx.compose.material.icons.outlined.PersonRemove
import androidx.compose.material.icons.outlined.Shield
import androidx.compose.material.icons.outlined.StarOutline
import androidx.compose.material.icons.rounded.Favorite
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import tech.vesten.app.R
import tech.vesten.app.data.FriendView
import tech.vesten.app.data.MomentView
import tech.vesten.app.ui.theme.EmeraldLive

@Composable
fun UserProfileScreen(
    state: UiState,
    userId: String,
    onBack: () -> Unit,
    onStartDm: (FriendView) -> Unit,
    onToggleInner: (String, Boolean) -> Unit,
    onSafetyNumber: (FriendView) -> Unit,
    onRemoveFriend: (String) -> Unit,
    onBlock: (String) -> Unit,
    onAddFriend: (String) -> Unit,
    onToggleWarm: (MomentView) -> Unit,
    onAddComment: ((MomentView, String) -> Unit)? = null,
    onDeleteMoment: ((String) -> Unit)? = null,
) {
    val friend = state.friends.firstOrNull { it.id == userId }
    val member = remember(state.conversations, userId) {
        state.conversations.asSequence().flatMap { it.members.asSequence() }.firstOrNull { it.id == userId }
    }
    val authorMoment = state.moments.firstOrNull { it.authorId == userId }
    val notifActor = state.notifications.firstOrNull { it.actorId == userId }
    val handle = friend?.handle ?: member?.handle ?: authorMoment?.authorHandle ?: notifActor?.actorHandle
    val displayName = friend?.displayName?.ifBlank { handle.orEmpty() } ?: handle ?: stringResource(R.string.user_profile_title)
    val online = friend?.online ?: member?.online ?: false
    val lastSeenAt = friend?.lastSeenAt ?: member?.lastSeenAt
    val activeEmbers = state.moments.filter { it.authorId == userId && it.kind == "ember" }
    val visiblePosts = state.moments.filter { it.authorId == userId && it.kind == "moment" }
    var viewingEmber by remember { mutableStateOf<MomentView?>(null) }
    var viewingPhoto by remember { mutableStateOf<Pair<ByteArray, String>?>(null) }

    viewingPhoto?.let { (bytes, name) ->
        FullScreenImageViewer(bytes = bytes, contentDescription = name, onDismiss = { viewingPhoto = null })
    }

    viewingEmber?.let { ember ->
        EmberStoryViewer(
            embers = activeEmbers,
            initialEmberId = ember.id,
            state = state,
            onDismiss = { viewingEmber = null },
            onOpenUser = { },
            onToggleWarm = onToggleWarm,
            onAddComment = onAddComment,
            onDeleteMoment = onDeleteMoment,
        )
    }
    val presenceText = when {
        online -> stringResource(R.string.presence_online)
        !lastSeenAt.isNullOrBlank() -> stringResource(R.string.presence_last_seen, formatRelativeTime(lastSeenAt))
        else -> stringResource(R.string.presence_offline)
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .statusBarsPadding()
            .navigationBarsPadding(),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 6.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = onBack) {
                Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = stringResource(R.string.action_back))
            }
            Text(
                if (!handle.isNullOrBlank()) "@$handle" else stringResource(R.string.user_profile_title),
                fontSize = 19.sp,
                fontWeight = FontWeight.Bold,
            )
        }
        HorizontalDivider(color = MaterialTheme.colorScheme.outline.copy(alpha = 0.45f))

        if (handle.isNullOrBlank()) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text(stringResource(R.string.user_profile_not_found), color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            return
        }

        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            item {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(16.dp),
                    ) {
                        AvatarCircle(
                            name = displayName,
                            size = 76.dp,
                            ringActive = activeEmbers.isNotEmpty(),
                            online = online,
                            avatarBytes = state.avatarCache[userId],
                            onClick = if (activeEmbers.isNotEmpty()) {
                                { viewingEmber = activeEmbers.first() }
                            } else null,
                        )
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(displayName, fontWeight = FontWeight.Bold, fontSize = 20.sp)
                            Text("@$handle", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 13.sp)
                            Text(
                                presenceText,
                                color = if (online) EmeraldLive else MaterialTheme.colorScheme.onSurfaceVariant,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Medium,
                            )
                        }
                    }
                    if (!friend?.bio.isNullOrBlank()) {
                        Text(friend?.bio.orEmpty(), fontSize = 14.sp, modifier = Modifier.padding(top = 6.dp))
                    }
                    if (!friend?.status.isNullOrBlank()) {
                        Text(friend?.status.orEmpty(), fontSize = 12.sp, color = MaterialTheme.colorScheme.primary)
                    }
                }
            }

            item {
                if (friend != null) {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                            Button(
                                onClick = { onStartDm(friend) },
                                modifier = Modifier.weight(1f),
                                shape = RoundedCornerShape(12.dp),
                            ) {
                                Text(stringResource(R.string.action_message))
                            }
                            OutlinedButton(
                                onClick = { onToggleInner(friend.id, !friend.innerCircle) },
                                modifier = Modifier.weight(1f),
                                shape = RoundedCornerShape(12.dp),
                            ) {
                                Icon(
                                    if (friend.innerCircle) Icons.Rounded.Star else Icons.Outlined.StarOutline,
                                    contentDescription = null,
                                    tint = if (friend.innerCircle) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface,
                                    modifier = Modifier.size(16.dp),
                                )
                                Spacer(Modifier.width(6.dp))
                                Text(
                                    if (friend.innerCircle) stringResource(R.string.user_profile_in_inner)
                                    else stringResource(R.string.friends_inner_circle),
                                    fontSize = 12.sp,
                                    maxLines = 1,
                                )
                            }
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                            OutlinedButton(
                                onClick = { onSafetyNumber(friend) },
                                modifier = Modifier.weight(1f),
                                shape = RoundedCornerShape(12.dp),
                            ) {
                                Icon(Icons.Outlined.Shield, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(4.dp))
                                Text(stringResource(R.string.friends_safety_number), fontSize = 12.sp, maxLines = 1)
                            }
                            OutlinedButton(
                                onClick = { onRemoveFriend(friend.id); onBack() },
                                shape = RoundedCornerShape(12.dp),
                            ) {
                                Icon(Icons.Outlined.PersonRemove, contentDescription = stringResource(R.string.action_unfriend), modifier = Modifier.size(16.dp))
                            }
                            OutlinedButton(
                                onClick = { onBlock(friend.id); onBack() },
                                colors = ButtonDefaults.outlinedButtonColors(contentColor = MaterialTheme.colorScheme.error),
                                shape = RoundedCornerShape(12.dp),
                            ) {
                                Icon(Icons.Outlined.Block, contentDescription = stringResource(R.string.action_block), modifier = Modifier.size(16.dp))
                            }
                        }
                    }
                } else {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        Button(
                            onClick = { onAddFriend(handle) },
                            modifier = Modifier.weight(1f),
                            shape = RoundedCornerShape(12.dp),
                        ) {
                            Icon(Icons.Outlined.PersonAdd, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text(stringResource(R.string.user_profile_add_friend))
                        }
                        OutlinedButton(
                            onClick = { onBlock(userId); onBack() },
                            colors = ButtonDefaults.outlinedButtonColors(contentColor = MaterialTheme.colorScheme.error),
                            shape = RoundedCornerShape(12.dp),
                        ) {
                            Icon(Icons.Outlined.Block, contentDescription = stringResource(R.string.action_block), modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text(stringResource(R.string.action_block))
                        }
                    }
                }
            }

            item {
                HorizontalDivider(color = MaterialTheme.colorScheme.outline.copy(alpha = 0.45f))
                Spacer(Modifier.height(6.dp))
                Text("${stringResource(R.string.user_profile_posts)} (${visiblePosts.size})", fontWeight = FontWeight.SemiBold)
            }

            if (visiblePosts.isEmpty()) {
                item {
                    Text(stringResource(R.string.user_profile_no_posts), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 13.sp)
                }
            } else {
                items(visiblePosts, key = { it.id }) { moment ->
                    Surface(shape = RoundedCornerShape(14.dp), color = MaterialTheme.colorScheme.surface) {
                        Column(modifier = Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                                Text(moment.audience.replaceFirstChar { it.uppercase() }, fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                Text(formatRelativeTime(moment.createdAt), fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            if (moment.text.isNotBlank()) {
                                Text(moment.text, fontSize = 14.sp, lineHeight = 20.sp)
                            }
                            moment.attachments.forEach { att ->
                                val bytes = state.mediaCache[att.id]
                                if (att.kind == "image" && bytes != null) {
                                    val bmp = remember(bytes) { runCatching { BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap() }.getOrNull() }
                                    if (bmp != null) {
                                        Image(
                                            bitmap = bmp,
                                            contentDescription = att.name,
                                            contentScale = ContentScale.Crop,
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .height(200.dp)
                                                .clip(RoundedCornerShape(12.dp))
                                                .clickable { viewingPhoto = bytes to att.name },
                                        )
                                    }
                                }
                            }
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                IconButton(onClick = { onToggleWarm(moment) }, modifier = Modifier.size(32.dp)) {
                                    Icon(
                                        if (moment.warmedByMe) Icons.Rounded.Favorite else Icons.Outlined.FavoriteBorder,
                                        contentDescription = null,
                                        tint = if (moment.warmedByMe) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface,
                                        modifier = Modifier.size(18.dp),
                                    )
                                }
                                Spacer(Modifier.width(4.dp))
                                Icon(Icons.Outlined.ChatBubbleOutline, contentDescription = null, modifier = Modifier.size(16.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                                Spacer(Modifier.width(4.dp))
                                Text("${moment.comments.size}", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                    }
                }
            }
        }
    }
}
