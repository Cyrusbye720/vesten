package tech.vesten.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import tech.vesten.app.R
import tech.vesten.app.data.ConversationView
import tech.vesten.app.data.FriendView
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

@Composable
fun CreateCrewDialog(
    friends: List<FriendView>,
    onDismiss: () -> Unit,
    onCreate: (String, String, List<String>) -> Unit,
) {
    var name by remember { mutableStateOf("") }
    var note by remember { mutableStateOf("") }
    val selected = remember { mutableStateListOf<String>() }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.crew_create_title)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(value = name, onValueChange = { name = it }, label = { Text(stringResource(R.string.crew_name)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = note, onValueChange = { note = it }, label = { Text(stringResource(R.string.crew_note)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Text(stringResource(R.string.crew_select_friends), fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                friends.forEach { f ->
                    val checked = f.id in selected
                    Row(
                        modifier = Modifier.fillMaxWidth().clickable {
                            if (checked) selected.remove(f.id) else selected.add(f.id)
                        },
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Checkbox(checked = checked, onCheckedChange = { if (it) selected.add(f.id) else selected.remove(f.id) })
                        Text("${f.displayName} (@${f.handle})", fontSize = 13.sp)
                    }
                }
            }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.action_cancel)) } },
        confirmButton = {
            Button(onClick = { onCreate(name, note, selected.toList()) }, enabled = name.isNotBlank() && selected.isNotEmpty()) {
                Text(stringResource(R.string.action_save))
            }
        },
    )
}

@Composable
fun JoinCrewDialog(
    state: UiState,
    onDismiss: () -> Unit,
    onPreview: (String) -> Unit,
    onJoin: () -> Unit,
) {
    var link by remember { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.crew_join_title)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedTextField(value = link, onValueChange = { link = it }, label = { Text(stringResource(R.string.crew_invite_link)) }, modifier = Modifier.fillMaxWidth())
                Button(onClick = { onPreview(link) }, modifier = Modifier.fillMaxWidth()) { Text(stringResource(R.string.crew_check_invite)) }
                state.invitePreview?.let { preview ->
                    Surface(shape = RoundedCornerShape(10.dp), color = MaterialTheme.colorScheme.surfaceVariant) {
                        Column(modifier = Modifier.fillMaxWidth().padding(12.dp)) {
                            Text(state.invitePreviewName, fontWeight = FontWeight.SemiBold)
                            Text(stringResource(R.string.presence_members_count, preview.memberCount), fontSize = 12.sp)
                        }
                    }
                }
            }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.action_close)) } },
        confirmButton = {
            if (state.invitePreview != null) {
                Button(onClick = onJoin) { Text(stringResource(R.string.crew_join_button)) }
            }
        },
    )
}

@Composable
fun CrewInfoScreen(
    state: UiState,
    conversation: ConversationView,
    onBack: () -> Unit,
    onLoadInvites: () -> Unit,
    onUpdateMeta: (String, String) -> Unit,
    onAddMember: (FriendView) -> Unit,
    onRemoveMember: (String) -> Unit,
    onTransferOwner: (String) -> Unit,
    onCreateInvite: () -> Unit,
    onRevokeInvite: (String) -> Unit,
    onLeave: () -> Unit,
    onOpenUser: (String) -> Unit,
) {
    LaunchedEffect(conversation.id) { onLoadInvites() }
    var name by remember(conversation.title) { mutableStateOf(conversation.title) }
    var note by remember(conversation.note) { mutableStateOf(conversation.note) }
    val clipboard = LocalClipboardManager.current
    val memberIds = conversation.members.map { it.id }.toSet()
    val addableFriends = state.friends.filterNot { it.id in memberIds }
    val isOwner = conversation.role == "owner"

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .statusBarsPadding()
            .navigationBarsPadding(),
    ) {
        Row(modifier = Modifier.fillMaxWidth().padding(8.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = stringResource(R.string.action_back)) }
            Text(stringResource(R.string.crew_info_title), fontSize = 20.sp, fontWeight = FontWeight.Bold)
        }
        HorizontalDivider()
        LazyColumn(contentPadding = PaddingValues(14.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item {
                Surface(shape = RoundedCornerShape(14.dp), color = MaterialTheme.colorScheme.surface) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(value = name, onValueChange = { name = it }, label = { Text(stringResource(R.string.crew_name)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(value = note, onValueChange = { note = it }, label = { Text(stringResource(R.string.crew_note)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                        Button(onClick = { onUpdateMeta(name, note) }) { Text(stringResource(R.string.crew_save_details)) }
                    }
                }
            }
            item {
                Surface(shape = RoundedCornerShape(14.dp), color = MaterialTheme.colorScheme.surface) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(stringResource(R.string.crew_members, conversation.members.size), fontWeight = FontWeight.SemiBold)
                        conversation.members.forEach { m ->
                            Row(
                                modifier = Modifier.fillMaxWidth().clickable { onOpenUser(m.id) },
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                AvatarCircle(
                                    name = m.handle,
                                    size = 34.dp,
                                    online = m.online,
                                    avatarBytes = state.avatarCache[m.id],
                                    onClick = { onOpenUser(m.id) },
                                )
                                Text("@${m.handle} (${m.role})", modifier = Modifier.weight(1f), fontSize = 14.sp)
                                if (isOwner && m.id != state.userId) {
                                    TextButton(onClick = { onTransferOwner(m.id) }) { Text(stringResource(R.string.crew_make_owner), fontSize = 12.sp) }
                                    TextButton(onClick = { onRemoveMember(m.id) }) { Text(stringResource(R.string.action_remove), color = MaterialTheme.colorScheme.error, fontSize = 12.sp) }
                                }
                            }
                        }
                    }
                }
            }
            if (addableFriends.isNotEmpty()) {
                item {
                    Surface(shape = RoundedCornerShape(14.dp), color = MaterialTheme.colorScheme.surface) {
                        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(stringResource(R.string.crew_add_friends), fontWeight = FontWeight.SemiBold)
                            addableFriends.forEach { f ->
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                ) {
                                    AvatarCircle(
                                        name = f.displayName,
                                        size = 32.dp,
                                        online = f.online,
                                        avatarBytes = state.avatarCache[f.id],
                                        onClick = { onOpenUser(f.id) },
                                    )
                                    Text(
                                        "${f.displayName} (@${f.handle})",
                                        modifier = Modifier.weight(1f).clickable { onOpenUser(f.id) },
                                        fontSize = 13.sp,
                                    )
                                    OutlinedButton(onClick = { onAddMember(f) }) { Text(stringResource(R.string.action_add)) }
                                }
                            }
                        }
                    }
                }
            }
            item {
                Surface(shape = RoundedCornerShape(14.dp), color = MaterialTheme.colorScheme.surface) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            Text(stringResource(R.string.crew_invite_links), fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                            Button(onClick = onCreateInvite) { Text(stringResource(R.string.crew_new_link)) }
                        }
                        state.latestInviteLink?.let { link ->
                            Text(link, fontSize = 11.sp, color = MaterialTheme.colorScheme.primary)
                            OutlinedButton(onClick = { clipboard.setText(AnnotatedString(link)) }) { Text(stringResource(R.string.crew_copy_link)) }
                        }
                        state.crewInvites.forEach { inv ->
                            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                Text(stringResource(R.string.crew_uses, inv.uses, inv.maxUses), modifier = Modifier.weight(1f), fontSize = 13.sp)
                                TextButton(onClick = { onRevokeInvite(inv.id) }) { Text(stringResource(R.string.action_revoke), color = MaterialTheme.colorScheme.error) }
                            }
                        }
                    }
                }
            }
            item {
                Button(
                    onClick = onLeave,
                    colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error),
                    modifier = Modifier.fillMaxWidth(),
                ) { Text(stringResource(R.string.crew_leave)) }
            }
        }
    }
}

@Composable
fun CreatePlanDialog(
    initialTitle: String = "",
    initialDate: String = "",
    initialLocation: String = "",
    initialNotes: String = "",
    dialogTitle: String? = null,
    onDismiss: () -> Unit,
    onSave: (String, String, String, String) -> Unit,
) {
    val defaultDate = remember {
        SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date(System.currentTimeMillis() + 86_400_000L))
    }
    val heading = dialogTitle ?: stringResource(R.string.plans_make_title)
    var title by remember { mutableStateOf(initialTitle) }
    var date by remember { mutableStateOf(initialDate.ifBlank { defaultDate }) }
    var time by remember { mutableStateOf("18:00") }
    var location by remember { mutableStateOf(initialLocation) }
    var notes by remember { mutableStateOf(initialNotes) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(heading) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(value = title, onValueChange = { title = it }, label = { Text(stringResource(R.string.plans_field_title)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(value = date, onValueChange = { date = it }, label = { Text(stringResource(R.string.plans_field_date)) }, singleLine = true, modifier = Modifier.weight(1f))
                    OutlinedTextField(value = time, onValueChange = { time = it }, label = { Text(stringResource(R.string.plans_field_time)) }, singleLine = true, modifier = Modifier.weight(0.8f))
                }
                OutlinedTextField(value = location, onValueChange = { location = it }, label = { Text(stringResource(R.string.plans_field_location)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = notes, onValueChange = { notes = it }, label = { Text(stringResource(R.string.plans_field_notes)) }, modifier = Modifier.fillMaxWidth())
            }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.action_cancel)) } },
        confirmButton = {
            Button(
                onClick = {
                    val parser = SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US)
                    val parsed = runCatching { parser.parse("$date $time") }.getOrNull() ?: Date(System.currentTimeMillis() + 86_400_000L)
                    val iso = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }.format(parsed)
                    onSave(title, iso, location, notes)
                },
                enabled = title.isNotBlank(),
            ) { Text(stringResource(R.string.action_save)) }
        },
    )
}
