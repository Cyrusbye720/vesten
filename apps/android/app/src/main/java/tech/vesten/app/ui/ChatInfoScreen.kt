package tech.vesten.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.outlined.Block
import androidx.compose.material.icons.outlined.Flag
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.PersonRemove
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import tech.vesten.app.R
import tech.vesten.app.ui.theme.ChatThemeSpec
import tech.vesten.app.ui.theme.EmeraldLive
import tech.vesten.app.ui.theme.parseHexColor

private data class ChatThemePreset(
    val name: String,
    val spec: ChatThemeSpec,
)

private val chatPresets = listOf(
    ChatThemePreset("Default", ChatThemeSpec()),
    ChatThemePreset("Rose Gold", ChatThemeSpec(outgoingHex = "#D89A8E", incomingHex = "#241B1E", bgHex = "#120E0F")),
    ChatThemePreset("Blush", ChatThemeSpec(outgoingHex = "#B86F66", incomingHex = "#F2E9E6", bgHex = "#FAF5F3")),
    ChatThemePreset("Ocean", ChatThemeSpec(outgoingHex = "#4B86B4", incomingHex = "#1B2838", bgHex = "#0E1621")),
    ChatThemePreset("Pine", ChatThemeSpec(outgoingHex = "#4FA88B", incomingHex = "#1D2824", bgHex = "#0E1412")),
    ChatThemePreset("Dusk", ChatThemeSpec(outgoingHex = "#C08497", incomingHex = "#26202E", bgHex = "#141118")),
    ChatThemePreset("Graphite", ChatThemeSpec(outgoingHex = "#5C7CFA", incomingHex = "#1E222B", bgHex = "#0F1115")),
)

@Composable
fun ChatInfoScreen(
    state: UiState,
    conversationId: String,
    onBack: () -> Unit,
    onOpenUser: (String) -> Unit,
    onRemoveFriend: (String) -> Unit,
    onBlock: (String) -> Unit,
    onReport: (String, String, String) -> Unit,
    onUpdateChatTheme: (String, ChatThemeSpec?) -> Unit,
    onUpdateDisappearTimer: (String, Int) -> Unit = { _, _ -> },
    onUpdateChatPrivacy: (String, Boolean?, Boolean?) -> Unit = { _, _, _ -> },
) {
    val conv = state.conversations.firstOrNull { it.id == conversationId }
    val otherId = conv?.otherUserId
    val friend = otherId?.let { id -> state.friends.firstOrNull { it.id == id } }
    val currentTheme = state.chatThemes[conversationId] ?: ChatThemeSpec()
    var wheelTarget by remember { mutableStateOf("outgoing") }
    var reportOpen by remember { mutableStateOf(false) }
    var reportReason by remember { mutableStateOf("Harassment") }
    var reportDetails by remember { mutableStateOf("") }
    var confirmUnfriend by remember { mutableStateOf(false) }
    var confirmBlock by remember { mutableStateOf(false) }

    if (reportOpen && otherId != null) {
        AlertDialog(
            onDismissRequest = { reportOpen = false },
            title = { Text("Report user") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        items(listOf("Harassment", "Spam", "Impersonation", "Other")) { reason ->
                            FilterChip(
                                selected = reportReason == reason,
                                onClick = { reportReason = reason },
                                label = { Text(reason, fontSize = 11.sp) },
                            )
                        }
                    }
                    OutlinedTextField(
                        value = reportDetails,
                        onValueChange = { reportDetails = it.take(400) },
                        label = { Text("Optional details") },
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            },
            dismissButton = {
                TextButton(onClick = { reportOpen = false }) { Text(stringResource(R.string.action_cancel)) }
            },
            confirmButton = {
                Button(
                    onClick = {
                        onReport(otherId, reportReason, reportDetails)
                        reportDetails = ""
                        reportOpen = false
                    },
                ) { Text("Submit report") }
            },
        )
    }

    if (confirmUnfriend && otherId != null) {
        AlertDialog(
            onDismissRequest = { confirmUnfriend = false },
            title = { Text("Unfriend ${conv.title}?") },
            dismissButton = {
                TextButton(onClick = { confirmUnfriend = false }) { Text(stringResource(R.string.action_cancel)) }
            },
            confirmButton = {
                Button(
                    onClick = {
                        onRemoveFriend(otherId)
                        confirmUnfriend = false
                        onBack()
                    },
                ) { Text(stringResource(R.string.action_unfriend)) }
            },
        )
    }

    if (confirmBlock && otherId != null) {
        AlertDialog(
            onDismissRequest = { confirmBlock = false },
            title = { Text("Block ${conv.title}?") },
            dismissButton = {
                TextButton(onClick = { confirmBlock = false }) { Text(stringResource(R.string.action_cancel)) }
            },
            confirmButton = {
                Button(
                    onClick = {
                        onBlock(otherId)
                        confirmBlock = false
                        onBack()
                    },
                ) { Text(stringResource(R.string.action_block)) }
            },
        )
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
            Text("Chat details", fontSize = 19.sp, fontWeight = FontWeight.Bold)
        }
        HorizontalDivider(color = MaterialTheme.colorScheme.outline.copy(alpha = 0.45f))

        LazyColumn(
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            item {
                Column(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    AvatarCircle(
                        name = conv?.title ?: "Chat",
                        size = 82.dp,
                        online = conv?.online == true,
                        avatarBytes = otherId?.let { state.avatarCache[it] },
                    )
                    Text(conv?.title ?: "Chat", fontSize = 21.sp, fontWeight = FontWeight.Bold)
                    val presence = when {
                        conv?.online == true -> stringResource(R.string.presence_online)
                        !conv?.otherLastSeenAt.isNullOrBlank() -> stringResource(R.string.presence_last_seen, formatRelativeTime(conv?.otherLastSeenAt))
                        else -> stringResource(R.string.presence_offline)
                    }
                    Text(
                        presence,
                        fontSize = 12.sp,
                        color = if (conv?.online == true) EmeraldLive else MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    if (otherId != null) {
                        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.padding(top = 8.dp)) {
                            ChatActionCircle(icon = Icons.Outlined.Person, label = "Profile") { onOpenUser(otherId) }
                            if (friend != null) {
                                ChatActionCircle(icon = Icons.Outlined.PersonRemove, label = "Unfriend") { confirmUnfriend = true }
                            }
                            ChatActionCircle(icon = Icons.Outlined.Block, label = "Block", danger = true) { confirmBlock = true }
                            ChatActionCircle(icon = Icons.Outlined.Flag, label = "Report", danger = true) { reportOpen = true }
                        }
                    }
                }
            }

            item {
                HorizontalDivider(color = MaterialTheme.colorScheme.outline.copy(alpha = 0.4f))
            }

            item {
                val accent = MaterialTheme.colorScheme.primary
                val outCol = currentTheme.outgoingHex?.let { parseHexColor(it, accent) } ?: accent
                val inCol = currentTheme.incomingHex?.let { parseHexColor(it, MaterialTheme.colorScheme.surfaceVariant) } ?: MaterialTheme.colorScheme.surfaceVariant
                val bgCol = currentTheme.bgHex?.let { parseHexColor(it, MaterialTheme.colorScheme.background) } ?: MaterialTheme.colorScheme.background
                val corner = (currentTheme.radiusDp ?: state.bubbleStyle.radiusDp).dp
                val fsz = (currentTheme.fontSizeSp ?: state.bubbleStyle.fontSizeSp).sp

                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = MaterialTheme.colorScheme.surface,
                    modifier = Modifier.fillMaxWidth().border(1.dp, MaterialTheme.colorScheme.outline, RoundedCornerShape(14.dp)),
                ) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            Text("Chat theme", fontWeight = FontWeight.SemiBold, fontSize = 16.sp, modifier = Modifier.weight(1f))
                            TextButton(onClick = { onUpdateChatTheme(conversationId, null) }) { Text("Reset", fontSize = 12.sp) }
                        }

                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(12.dp))
                                .background(bgCol)
                                .border(1.dp, MaterialTheme.colorScheme.outline, RoundedCornerShape(12.dp))
                                .padding(12.dp),
                        ) {
                            Column(verticalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
                                Surface(color = inCol, shape = RoundedCornerShape(corner)) {
                                    Text(
                                        "Custom look just for this chat",
                                        color = MaterialTheme.colorScheme.onSurface,
                                        fontSize = fsz,
                                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
                                    )
                                }
                                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                                    Surface(color = outCol, shape = RoundedCornerShape(corner)) {
                                        Text(
                                            "Looks clean",
                                            color = Color.White,
                                            fontSize = fsz,
                                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
                                        )
                                    }
                                }
                            }
                        }

                        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            items(chatPresets) { preset ->
                                val selected = preset.name != "Default" && currentTheme.outgoingHex == preset.spec.outgoingHex && currentTheme.bgHex == preset.spec.bgHex
                                OutlinedButton(
                                    onClick = {
                                        if (preset.name == "Default") onUpdateChatTheme(conversationId, null)
                                        else onUpdateChatTheme(conversationId, preset.spec)
                                    },
                                    shape = RoundedCornerShape(12.dp),
                                ) {
                                    preset.spec.outgoingHex?.let { hx ->
                                        Box(
                                            modifier = Modifier
                                                .size(12.dp)
                                                .clip(CircleShape)
                                                .background(parseHexColor(hx, accent)),
                                        )
                                        Spacer(Modifier.width(6.dp))
                                    }
                                    Text(
                                        preset.name,
                                        fontSize = 12.sp,
                                        fontWeight = if (selected) FontWeight.Bold else FontWeight.Normal,
                                    )
                                }
                            }
                        }

                        LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            items(listOf("outgoing" to "My bubble", "incoming" to "Their bubble", "bg" to "Background")) { (key, label) ->
                                FilterChip(
                                    selected = wheelTarget == key,
                                    onClick = { wheelTarget = key },
                                    label = { Text(label, fontSize = 11.sp) },
                                )
                            }
                        }

                        val wheelHex = when (wheelTarget) {
                            "incoming" -> currentTheme.incomingHex ?: "#241B1E"
                            "bg" -> currentTheme.bgHex ?: "#120E0F"
                            else -> currentTheme.outgoingHex ?: "#D89A8E"
                        }

                        ColorWheelPicker(
                            selectedHex = wheelHex,
                            onColorSelected = { hex ->
                                val updated = when (wheelTarget) {
                                    "incoming" -> currentTheme.copy(incomingHex = hex)
                                    "bg" -> currentTheme.copy(bgHex = hex)
                                    else -> currentTheme.copy(outgoingHex = hex)
                                }
                                onUpdateChatTheme(conversationId, updated)
                            },
                        )

                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                            Text("Corners", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.width(60.dp))
                            listOf(8 to "Sharp", 16 to "Rounded", 22 to "Pill").forEach { (r, label) ->
                                FilterChip(
                                    selected = (currentTheme.radiusDp ?: state.bubbleStyle.radiusDp) == r,
                                    onClick = { onUpdateChatTheme(conversationId, currentTheme.copy(radiusDp = r)) },
                                    label = { Text(label, fontSize = 11.sp) },
                                )
                            }
                        }

                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                            Text("Text size", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.width(60.dp))
                            listOf(13 to "Small", 15 to "Default", 17 to "Large").forEach { (sz, label) ->
                                FilterChip(
                                    selected = (currentTheme.fontSizeSp ?: state.bubbleStyle.fontSizeSp) == sz,
                                    onClick = { onUpdateChatTheme(conversationId, currentTheme.copy(fontSizeSp = sz)) },
                                    label = { Text(label, fontSize = 11.sp) },
                                )
                            }
                        }
                    }
                }
            }
            item {
                Surface(
                    shape = RoundedCornerShape(16.dp),
                    color = MaterialTheme.colorScheme.surface,
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
                ) {
                    Column(
                        modifier = Modifier.fillMaxWidth().padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Text("Privacy & disappearing messages", fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            listOf(0 to "Off", 86400 to "24h", 604800 to "7d").forEach { (secs, label) ->
                                FilterChip(
                                    selected = (conv?.disappearSeconds ?: 0) == secs,
                                    onClick = { onUpdateDisappearTimer(conversationId, secs) },
                                    label = { Text(label, fontSize = 12.sp) },
                                )
                            }
                        }
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text("Send read receipts", fontSize = 13.sp)
                            Switch(
                                checked = conv?.myReadReceiptsEnabled ?: true,
                                onCheckedChange = { onUpdateChatPrivacy(conversationId, it, null) },
                            )
                        }
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text("Show typing indicator", fontSize = 13.sp)
                            Switch(
                                checked = conv?.myTypingVisible ?: true,
                                onCheckedChange = { onUpdateChatPrivacy(conversationId, null, it) },
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ChatActionCircle(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    label: String,
    danger: Boolean = false,
    onClick: () -> Unit,
) {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(4.dp),
        modifier = Modifier.clickable(onClick = onClick).padding(horizontal = 6.dp),
    ) {
        Box(
            modifier = Modifier
                .size(44.dp)
                .clip(CircleShape)
                .background(if (danger) MaterialTheme.colorScheme.error.copy(alpha = 0.14f) else MaterialTheme.colorScheme.surfaceVariant),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                icon,
                contentDescription = label,
                tint = if (danger) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface,
                modifier = Modifier.size(20.dp),
            )
        }
        Text(
            label,
            fontSize = 11.sp,
            color = if (danger) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}
