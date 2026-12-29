package tech.vesten.app.ui

import android.graphics.BitmapFactory
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Send
import androidx.compose.material.icons.outlined.AddCircleOutline
import androidx.compose.material.icons.outlined.Archive
import androidx.compose.material.icons.outlined.Block
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.CameraAlt
import androidx.compose.material.icons.outlined.ChatBubbleOutline
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.FavoriteBorder
import androidx.compose.material.icons.outlined.Image
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.PersonRemove
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material.icons.outlined.Shield
import androidx.compose.material.icons.outlined.StarOutline
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Favorite
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material.icons.rounded.SystemUpdate
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import tech.vesten.app.BuildConfig
import tech.vesten.app.R
import tech.vesten.app.data.FriendView
import tech.vesten.app.data.MomentView
import tech.vesten.app.data.PlanView
import tech.vesten.app.ui.theme.EmeraldLive

@Composable
fun AvatarCircle(
    name: String,
    size: Dp = 42.dp,
    ringActive: Boolean = false,
    online: Boolean = false,
    avatarBytes: ByteArray? = null,
    onClick: (() -> Unit)? = null,
) {
    val initials = name.trim().trimStart('@').take(2).uppercase().ifBlank { "V" }
    val bitmap = rememberDecodedImage(avatarBytes, 256)
    val ringBrush = Brush.linearGradient(
        listOf(
            MaterialTheme.colorScheme.primary,
            MaterialTheme.colorScheme.primary.copy(alpha = 0.72f),
            MaterialTheme.colorScheme.tertiary,
        ),
    )
    val ringModifier = if (ringActive) {
        Modifier
            .border(
                width = 2.5.dp,
                brush = ringBrush,
                shape = CircleShape,
            )
            .padding(3.dp)
    } else {
        Modifier
    }
    val clickModifier = if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier
    Box(modifier = Modifier.size(size + if (ringActive) 6.dp else 0.dp).then(clickModifier)) {
        Box(
            modifier = ringModifier
                .fillMaxSize()
                .clip(CircleShape)
                .background(
                    Brush.linearGradient(
                        listOf(MaterialTheme.colorScheme.primaryContainer, MaterialTheme.colorScheme.surfaceVariant),
                    ),
                ),
            contentAlignment = Alignment.Center,
        ) {
            if (bitmap != null) {
                Image(bitmap = bitmap, contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
            } else {
                Text(initials, color = MaterialTheme.colorScheme.onPrimaryContainer, fontWeight = FontWeight.SemiBold, fontSize = (size.value * 0.34f).sp)
            }
        }
        if (online) {
            Box(
                modifier = Modifier
                    .align(Alignment.BottomEnd)
                    .size(12.dp)
                    .clip(CircleShape)
                    .background(MaterialTheme.colorScheme.background)
                    .padding(2.dp)
                    .clip(CircleShape)
                    .background(EmeraldLive),
            )
        }
    }
}

@Composable
fun AuthScreen(
    state: UiState,
    onSignIn: (String, String) -> Unit,
    onRegister: (String, String, String) -> Unit,
    onCheckHandle: (String) -> Unit,
    onOpenRecover: () -> Unit,
    onClearError: () -> Unit,
) {
    var tab by remember { mutableIntStateOf(0) }
    var handle by remember { mutableStateOf("") }
    var displayName by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }

    FrostAmbientBackground {
        BoxWithConstraints(
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .imePadding(),
        ) {
            val scrollState = rememberScrollState()
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = maxHeight)
                    .verticalScroll(scrollState)
                    .padding(horizontal = 24.dp, vertical = 20.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterVertically),
            ) {
                Box(
                    modifier = Modifier
                        .size(72.dp)
                        .clip(RoundedCornerShape(20.dp))
                        .background(MaterialTheme.colorScheme.surface)
                        .border(1.dp, MaterialTheme.colorScheme.outline, RoundedCornerShape(20.dp))
                        .padding(8.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Image(
                        painter = painterResource(R.drawable.vesten_mark),
                        contentDescription = stringResource(R.string.app_name),
                        contentScale = ContentScale.Fit,
                        modifier = Modifier.fillMaxSize(),
                    )
                }
                Text(stringResource(R.string.app_name), fontSize = 32.sp, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onBackground)
                Text(stringResource(R.string.auth_tagline), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 14.sp)
                TabRow(
                    selectedTabIndex = tab,
                    containerColor = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.8f),
                    modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)),
                ) {
                    Tab(selected = tab == 0, onClick = { tab = 0; onClearError() }, text = { Text(stringResource(R.string.auth_sign_in)) })
                    Tab(selected = tab == 1, onClick = { tab = 1; onClearError() }, text = { Text(stringResource(R.string.auth_create_account)) })
                }
                if (state.error != null) {
                    Surface(color = MaterialTheme.colorScheme.error.copy(alpha = 0.14f), shape = RoundedCornerShape(10.dp), modifier = Modifier.fillMaxWidth()) {
                        Text(state.error, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(12.dp), fontSize = 13.sp)
                    }
                }
                OutlinedTextField(
                    value = handle,
                    onValueChange = {
                        handle = it
                        if (tab == 1) onCheckHandle(it)
                    },
                    label = { Text(stringResource(R.string.auth_handle)) },
                    placeholder = { Text(stringResource(R.string.auth_handle_placeholder)) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(12.dp),
                )
                if (tab == 1 && state.handleAvailable != null) {
                    Text(
                        if (state.handleAvailable) stringResource(R.string.auth_handle_available)
                        else (state.handleReason ?: stringResource(R.string.auth_handle_taken)),
                        color = if (state.handleAvailable) EmeraldLive else MaterialTheme.colorScheme.error,
                        fontSize = 12.sp,
                        modifier = Modifier.align(Alignment.Start),
                    )
                }
                if (tab == 1) {
                    OutlinedTextField(
                        value = displayName,
                        onValueChange = { displayName = it },
                        label = { Text(stringResource(R.string.auth_display_name)) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(12.dp),
                    )
                }
                OutlinedTextField(
                    value = password,
                    onValueChange = { password = it },
                    label = { Text(stringResource(R.string.auth_password)) },
                    visualTransformation = PasswordVisualTransformation(),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(12.dp),
                )
                Button(
                    onClick = { if (tab == 0) onSignIn(handle, password) else onRegister(handle, displayName, password) },
                    enabled = !state.busy,
                    modifier = Modifier.fillMaxWidth().height(50.dp),
                    shape = RoundedCornerShape(12.dp),
                ) {
                    if (state.busy) CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary)
                    else Text(
                        if (tab == 0) stringResource(R.string.auth_sign_in) else stringResource(R.string.auth_create_account),
                        fontWeight = FontWeight.SemiBold,
                    )
                }
                if (tab == 0) {
                    TextButton(onClick = onOpenRecover) {
                        Text(stringResource(R.string.auth_forgot_password), fontSize = 13.sp)
                    }
                }
            }
        }
    }
}

@Composable
fun RecoveryCodesScreen(codes: List<String>, onDone: () -> Unit) {
    Column(modifier = Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).padding(24.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Spacer(Modifier.height(24.dp))
        Text(stringResource(R.string.recovery_title), fontSize = 24.sp, fontWeight = FontWeight.Bold)
        Text(stringResource(R.string.recovery_desc), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 14.sp)
        LazyColumn(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            items(codes) { code ->
                Surface(shape = RoundedCornerShape(10.dp), color = MaterialTheme.colorScheme.surfaceVariant, modifier = Modifier.fillMaxWidth()) {
                    Text(code, modifier = Modifier.padding(14.dp), fontWeight = FontWeight.Medium, fontSize = 15.sp)
                }
            }
        }
        Button(onClick = onDone, modifier = Modifier.fillMaxWidth().height(50.dp), shape = RoundedCornerShape(12.dp)) {
            Text(stringResource(R.string.recovery_saved))
        }
    }
}

@Composable
fun HomeFeedScreen(
    state: UiState,
    onOpenChats: () -> Unit,
    onOpenNotifications: () -> Unit,
    onOpenEmberCapture: () -> Unit,
    onOpenCreate: () -> Unit,
    onOpenUser: (String) -> Unit,
    onToggleWarm: (MomentView) -> Unit,
    onAddComment: (MomentView, String) -> Unit,
    onDeleteComment: (String, String) -> Unit,
    onEditMoment: (MomentView, String) -> Unit,
    onArchiveMoment: (String) -> Unit,
    onDeleteMoment: (String) -> Unit,
    onLoadMore: () -> Unit,
    onInstallUpdate: () -> Unit,
    onRefresh: () -> Unit = {},
) {
    val embers = state.moments.filter { it.kind == "ember" }
    val feed = state.moments.filter { it.kind == "moment" }
    var commentTarget by remember { mutableStateOf<MomentView?>(null) }
    var commentText by remember { mutableStateOf("") }
    var editTarget by remember { mutableStateOf<MomentView?>(null) }
    var editDraft by remember { mutableStateOf("") }
    var activeEmber by remember { mutableStateOf<MomentView?>(null) }
    var viewingPhoto by remember { mutableStateOf<Pair<ByteArray, String>?>(null) }

    viewingPhoto?.let { (bytes, name) ->
        FullScreenImageViewer(bytes = bytes, contentDescription = name, onDismiss = { viewingPhoto = null })
    }

    activeEmber?.let { ember ->
        EmberStoryViewer(
            embers = embers,
            initialEmberId = ember.id,
            state = state,
            onDismiss = { activeEmber = null },
            onOpenUser = onOpenUser,
            onToggleWarm = onToggleWarm,
            onAddComment = onAddComment,
            onDeleteMoment = onDeleteMoment,
        )
    }

    editTarget?.let { target ->
        AlertDialog(
            onDismissRequest = { editTarget = null },
            title = { Text(stringResource(R.string.home_edit_moment)) },
            text = { OutlinedTextField(value = editDraft, onValueChange = { editDraft = it }, modifier = Modifier.fillMaxWidth().height(120.dp)) },
            dismissButton = { TextButton(onClick = { editTarget = null }) { Text(stringResource(R.string.action_cancel)) } },
            confirmButton = {
                Button(onClick = { onEditMoment(target, editDraft); editTarget = null }) { Text(stringResource(R.string.action_save)) }
            },
        )
    }

    FrostAmbientBackground {
        Column(modifier = Modifier.fillMaxSize()) {
            Row(
                modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Image(
                    painter = painterResource(R.drawable.vesten_mark),
                    contentDescription = stringResource(R.string.app_name),
                    contentScale = ContentScale.Fit,
                    modifier = Modifier.size(30.dp),
                )
                Text(stringResource(R.string.app_name), fontSize = 22.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                if (state.isSyncing) {
                    Box(modifier = Modifier.size(40.dp), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.primary)
                    }
                } else {
                    IconButton(onClick = onRefresh) {
                        Icon(Icons.Rounded.Refresh, contentDescription = stringResource(R.string.action_refresh))
                    }
                }
                IconButton(onClick = onOpenEmberCapture) {
                    Icon(Icons.Outlined.CameraAlt, contentDescription = stringResource(R.string.action_camera))
                }
                IconButton(onClick = onOpenNotifications) {
                    Box {
                        Icon(Icons.Outlined.Notifications, contentDescription = stringResource(R.string.activity_title))
                        if (state.unreadNotifications > 0) {
                            Box(modifier = Modifier.align(Alignment.TopEnd).size(9.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primary))
                        }
                    }
                }
                IconButton(onClick = onOpenChats) {
                    Icon(Icons.Outlined.CalendarMonth, contentDescription = stringResource(R.string.nav_plans))
                }
            }
            HorizontalDivider(color = MaterialTheme.colorScheme.outline.copy(alpha = 0.45f))

            if (state.updateAvailable != null) {
                val prog = state.updateProgress
                Surface(color = MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.92f), modifier = Modifier.fillMaxWidth().padding(12.dp), shape = RoundedCornerShape(12.dp)) {
                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            if (state.updateDownloading) {
                                CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimaryContainer)
                            } else {
                                Icon(Icons.Rounded.SystemUpdate, contentDescription = null, tint = MaterialTheme.colorScheme.onPrimaryContainer)
                            }
                            Text(
                                if (state.updateDownloading && prog != null) prog.label
                                else stringResource(R.string.home_update_available, state.updateAvailable.version.orEmpty()),
                                color = MaterialTheme.colorScheme.onPrimaryContainer,
                                fontWeight = FontWeight.SemiBold,
                                fontSize = 13.sp,
                                modifier = Modifier.weight(1f),
                            )
                            TextButton(onClick = onInstallUpdate, enabled = !state.updateDownloading) {
                                Text(if (state.updateDownloading) "..." else stringResource(R.string.action_update))
                            }
                        }
                        val changelogText = state.updateAvailable?.notes
                            ?.lineSequence()
                            ?.map { it.trim().trimStart('#', '-', '*', ' ').replace("**", "") }
                            ?.filter { it.length > 3 }
                            ?.take(3)
                            ?.joinToString("\n")
                        if (!changelogText.isNullOrBlank() && !state.updateDownloading) {
                            Text(changelogText, color = MaterialTheme.colorScheme.onPrimaryContainer, fontSize = 12.sp)
                        }
                        if (state.updateDownloading) {
                            val frac = prog?.fraction
                            if (frac != null) LinearProgressIndicator(progress = { frac }, modifier = Modifier.fillMaxWidth())
                            else LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                        }
                    }
                }
            }

            LazyColumn(modifier = Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
                item {
                    LazyRow(contentPadding = PaddingValues(horizontal = 14.dp, vertical = 12.dp), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                        item {
                            Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.clickable { onOpenEmberCapture() }) {
                                Box(
                                    modifier = Modifier
                                        .size(66.dp)
                                        .clip(CircleShape)
                                        .background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.8f))
                                        .border(1.5.dp, MaterialTheme.colorScheme.outline, CircleShape),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Icon(Icons.Outlined.AddCircleOutline, contentDescription = stringResource(R.string.home_your_ember), tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(28.dp))
                                }
                                Spacer(Modifier.height(4.dp))
                                Text(stringResource(R.string.home_your_ember), fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                        items(embers, key = { it.id }) { ember ->
                            Column(
                                horizontalAlignment = Alignment.CenterHorizontally,
                                modifier = Modifier.width(68.dp).clickable { activeEmber = ember },
                            ) {
                                AvatarCircle(
                                    name = ember.authorHandle,
                                    size = 60.dp,
                                    ringActive = true,
                                    avatarBytes = state.avatarCache[ember.authorId],
                                )
                                Spacer(Modifier.height(4.dp))
                                Text(
                                    ember.authorHandle,
                                    fontSize = 11.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.clickable { onOpenUser(ember.authorId) },
                                )
                            }
                        }
                    }
                    HorizontalDivider(color = MaterialTheme.colorScheme.outline.copy(alpha = 0.35f))
                }

                if (feed.isEmpty()) {
                    item {
                        if (state.isSyncing) {
                            Box(modifier = Modifier.fillMaxWidth().padding(48.dp), contentAlignment = Alignment.Center) {
                                CircularProgressIndicator(color = MaterialTheme.colorScheme.primary)
                            }
                        } else {
                            Column(modifier = Modifier.fillMaxWidth().padding(40.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text(stringResource(R.string.home_no_moments), fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
                                Text(stringResource(R.string.home_no_moments_sub), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 13.sp)
                                Button(onClick = onOpenCreate, shape = RoundedCornerShape(10.dp)) { Text(stringResource(R.string.home_new_post)) }
                            }
                        }
                    }
                }

                items(feed, key = { it.id }) { moment ->
                    val isMine = moment.authorId == state.userId
                    val editedSuffix = stringResource(R.string.home_edited)
                    Column(modifier = Modifier.fillMaxWidth()) {
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            AvatarCircle(
                                name = moment.authorHandle,
                                size = 36.dp,
                                avatarBytes = state.avatarCache[moment.authorId],
                                onClick = { onOpenUser(moment.authorId) },
                            )
                            Column(modifier = Modifier.weight(1f).clickable { onOpenUser(moment.authorId) }) {
                                Text("@${moment.authorHandle}", fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                                Text(
                                    buildString {
                                        append(moment.audience.replaceFirstChar { it.uppercase() })
                                        if (moment.editedAt != null) append(" • $editedSuffix")
                                    },
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    fontSize = 11.sp,
                                )
                            }
                            if (isMine) {
                                IconButton(onClick = { editDraft = moment.text; editTarget = moment }) { Icon(Icons.Outlined.Edit, contentDescription = stringResource(R.string.action_edit), modifier = Modifier.size(18.dp)) }
                                IconButton(onClick = { onArchiveMoment(moment.id) }) { Icon(Icons.Outlined.Archive, contentDescription = stringResource(R.string.action_archive), modifier = Modifier.size(18.dp)) }
                                IconButton(onClick = { onDeleteMoment(moment.id) }) { Icon(Icons.Outlined.DeleteOutline, contentDescription = stringResource(R.string.action_delete), tint = MaterialTheme.colorScheme.error, modifier = Modifier.size(18.dp)) }
                            }
                        }
                        if (moment.text.isNotBlank()) {
                            Surface(color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.62f), shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp)) {
                                Text(moment.text, modifier = Modifier.padding(16.dp), fontSize = 15.sp, lineHeight = 22.sp)
                            }
                        }
                        moment.attachments.forEach { att ->
                            val bytes = state.mediaCache[att.id]
                            if (att.kind == "image") {
                                if (bytes != null) {
                                    val bmp = rememberDecodedImage(bytes, 1280)
                                    if (bmp != null) {
                                        Image(
                                            bitmap = bmp,
                                            contentDescription = att.name,
                                            contentScale = ContentScale.Crop,
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .height(240.dp)
                                                .padding(horizontal = 14.dp, vertical = 6.dp)
                                                .clip(RoundedCornerShape(14.dp))
                                                .clickable { viewingPhoto = bytes to att.name },
                                        )
                                    }
                                } else {
                                    Box(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .height(160.dp)
                                            .padding(horizontal = 14.dp, vertical = 6.dp)
                                            .clip(RoundedCornerShape(14.dp))
                                            .background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.55f)),
                                        contentAlignment = Alignment.Center,
                                    ) {
                                        CircularProgressIndicator(modifier = Modifier.size(22.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.primary)
                                    }
                                }
                            }
                        }
                        Row(modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                            IconButton(onClick = { onToggleWarm(moment) }) {
                                Icon(if (moment.warmedByMe) Icons.Rounded.Favorite else Icons.Outlined.FavoriteBorder, contentDescription = null, tint = if (moment.warmedByMe) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface)
                            }
                            IconButton(onClick = { commentTarget = moment; commentText = "" }) {
                                Icon(Icons.Outlined.ChatBubbleOutline, contentDescription = stringResource(R.string.action_reply))
                            }
                            Text(stringResource(R.string.home_replies_count, moment.comments.size), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.sp)
                        }
                        if (isMine && moment.warms.isNotEmpty()) {
                            LazyRow(
                                contentPadding = PaddingValues(horizontal = 16.dp),
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                items(moment.warms, key = { it.userId }) { w ->
                                    Text(
                                        "@${w.handle}",
                                        fontSize = 11.sp,
                                        color = MaterialTheme.colorScheme.primary,
                                        modifier = Modifier.clickable { onOpenUser(w.userId) },
                                    )
                                }
                            }
                        }
                        moment.comments.forEach { cm ->
                            Row(modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 2.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text(
                                    "@${cm.authorHandle}",
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = MaterialTheme.colorScheme.primary,
                                    modifier = Modifier.clickable { onOpenUser(cm.authorId) },
                                )
                                Text(cm.text, fontSize = 13.sp, modifier = Modifier.weight(1f))
                                if (isMine || cm.authorId == state.userId) {
                                    IconButton(onClick = { onDeleteComment(moment.id, cm.id) }, modifier = Modifier.size(28.dp)) {
                                        Icon(Icons.Rounded.Close, contentDescription = stringResource(R.string.action_remove), modifier = Modifier.size(14.dp))
                                    }
                                }
                            }
                        }
                        if (commentTarget?.id == moment.id) {
                            Row(modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedTextField(value = commentText, onValueChange = { commentText = it }, placeholder = { Text(stringResource(R.string.home_reply_hint)) }, singleLine = true, modifier = Modifier.weight(1f), shape = RoundedCornerShape(20.dp))
                                TextButton(onClick = { onAddComment(moment, commentText); commentTarget = null; commentText = "" }) { Text(stringResource(R.string.action_post)) }
                            }
                        }
                        HorizontalDivider(modifier = Modifier.padding(top = 8.dp), color = MaterialTheme.colorScheme.outline.copy(alpha = 0.28f))
                    }
                }

                if (state.momentsNextToken != null) {
                    item {
                        Box(modifier = Modifier.fillMaxWidth().padding(16.dp), contentAlignment = Alignment.Center) {
                            OutlinedButton(onClick = onLoadMore) { Text(stringResource(R.string.home_load_more)) }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun FriendsScreen(
    state: UiState,
    onLookup: (String) -> Unit,
    onSendRequest: (String) -> Unit,
    onAccept: (String) -> Unit,
    onDecline: (String) -> Unit,
    onToggleInner: (String, Boolean) -> Unit,
    onRemoveFriend: (String) -> Unit,
    onBlock: (String) -> Unit,
    onSafetyNumber: (FriendView) -> Unit,
    onStartDm: (FriendView) -> Unit,
    onOpenUser: (String) -> Unit,
) {
    var query by remember { mutableStateOf("") }
    Column(modifier = Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
        Text(stringResource(R.string.friends_title), fontSize = 22.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(16.dp))
        Row(modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(
                value = query,
                onValueChange = { query = it; onLookup(it) },
                leadingIcon = { Icon(Icons.Outlined.Search, contentDescription = null) },
                placeholder = { Text(stringResource(R.string.friends_find_hint)) },
                singleLine = true,
                modifier = Modifier.weight(1f),
                shape = RoundedCornerShape(12.dp),
            )
            Button(onClick = { onSendRequest(query); query = "" }, shape = RoundedCornerShape(12.dp)) { Text(stringResource(R.string.action_add)) }
        }
        state.lookupResult?.let { user ->
            if (!user.isSelf) {
                Surface(color = MaterialTheme.colorScheme.surfaceVariant, shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 6.dp)) {
                    Row(modifier = Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text("@${user.handle}", fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f).clickable { if (user.isFriend) onOpenUser(user.id) })
                        Text(
                            when {
                                user.isFriend -> stringResource(R.string.friends_already)
                                user.outgoingRequestId != null -> stringResource(R.string.friends_request_sent)
                                else -> stringResource(R.string.friends_ready_add)
                            },
                            fontSize = 12.sp,
                        )
                    }
                }
            }
        }
        Spacer(Modifier.height(8.dp))
        LazyColumn(modifier = Modifier.fillMaxSize(), contentPadding = PaddingValues(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            if (state.incoming.isNotEmpty()) {
                item { Text(stringResource(R.string.friends_incoming), fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                items(state.incoming, key = { it.requestId }) { req ->
                    Surface(shape = RoundedCornerShape(12.dp), color = MaterialTheme.colorScheme.surface) {
                        Row(modifier = Modifier.fillMaxWidth().padding(12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            AvatarCircle(req.handle, size = 40.dp, onClick = { onOpenUser(req.id) })
                            Column(modifier = Modifier.weight(1f).clickable { onOpenUser(req.id) }) {
                                Text("@${req.handle}", fontWeight = FontWeight.SemiBold)
                                if (req.note.isNotBlank()) Text(req.note, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            IconButton(onClick = { onAccept(req.requestId) }) { Icon(Icons.Rounded.Check, contentDescription = null, tint = EmeraldLive) }
                            IconButton(onClick = { onDecline(req.requestId) }) { Icon(Icons.Rounded.Close, contentDescription = null, tint = MaterialTheme.colorScheme.error) }
                        }
                    }
                }
            }
            if (state.outgoing.isNotEmpty()) {
                item { Text(stringResource(R.string.friends_outgoing, state.outgoing.size), fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                items(state.outgoing, key = { it.requestId }) { req ->
                    Surface(shape = RoundedCornerShape(12.dp), color = MaterialTheme.colorScheme.surface) {
                        Text(
                            stringResource(R.string.friends_pending, req.handle),
                            modifier = Modifier.fillMaxWidth().clickable { onOpenUser(req.id) }.padding(12.dp),
                            fontSize = 13.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
            item { Text(stringResource(R.string.friends_circle, state.friends.size), fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onSurfaceVariant) }
            items(state.friends, key = { it.id }) { friend ->
                Surface(shape = RoundedCornerShape(12.dp), color = MaterialTheme.colorScheme.surface) {
                    Column(modifier = Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            AvatarCircle(
                                friend.displayName,
                                size = 44.dp,
                                online = friend.online,
                                avatarBytes = state.avatarCache[friend.id],
                                onClick = { onOpenUser(friend.id) },
                            )
                            Column(modifier = Modifier.weight(1f).clickable { onOpenUser(friend.id) }) {
                                Text(friend.displayName, fontWeight = FontWeight.SemiBold)
                                val sub = when {
                                    friend.online -> "@${friend.handle} • ${stringResource(R.string.presence_online)}"
                                    !friend.lastSeenAt.isNullOrBlank() -> "@${friend.handle} • ${stringResource(R.string.presence_last_seen, formatRelativeTime(friend.lastSeenAt))}"
                                    else -> "@${friend.handle}"
                                }
                                Text(sub, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            OutlinedButton(onClick = { onStartDm(friend) }, shape = RoundedCornerShape(10.dp)) { Text(stringResource(R.string.action_message)) }
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                            IconButton(onClick = { onToggleInner(friend.id, !friend.innerCircle) }) {
                                Icon(if (friend.innerCircle) Icons.Rounded.Star else Icons.Outlined.StarOutline, contentDescription = stringResource(R.string.friends_inner_circle), tint = if (friend.innerCircle) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            IconButton(onClick = { onSafetyNumber(friend) }) {
                                Icon(Icons.Outlined.Shield, contentDescription = stringResource(R.string.friends_safety_number))
                            }
                            IconButton(onClick = { onRemoveFriend(friend.id) }) {
                                Icon(Icons.Outlined.PersonRemove, contentDescription = stringResource(R.string.action_unfriend))
                            }
                            IconButton(onClick = { onBlock(friend.id) }) {
                                Icon(Icons.Outlined.Block, contentDescription = stringResource(R.string.action_block), tint = MaterialTheme.colorScheme.error)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun CreatePostScreen(
    state: UiState,
    onLocalError: (String) -> Unit = {},
    onCreate: (String, String, String, String?, Int?, List<PendingAttachment>) -> Unit,
) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var kind by remember { mutableStateOf("moment") }
    var audience by remember { mutableStateOf("friends") }
    var selectedCrewId by remember { mutableStateOf<String?>(null) }
    var text by remember { mutableStateOf("") }
    var ttl by remember { mutableIntStateOf(24) }
    var picking by remember { mutableStateOf(false) }
    val pending = remember { mutableStateListOf<PendingAttachment>() }
    val crews = state.conversations.filter { it.type == "crew" }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetMultipleContents()) { uris ->
        val slots = (4 - pending.size).coerceAtLeast(0)
        if (slots == 0 || uris.isEmpty()) return@rememberLauncherForActivityResult
        picking = true
        scope.launch {
            val loaded = mutableListOf<PendingAttachment>()
            var firstError: String? = null
            withContext(Dispatchers.IO) {
                uris.take(slots).forEachIndexed { idx, uri ->
                    when (val res = readUriBytesLimited(ctx, uri, 24L * 1024L * 1024L)) {
                        is UriReadResult.Ok -> {
                            val mime = ctx.contentResolver.getType(uri) ?: "image/jpeg"
                            loaded.add(PendingAttachment("photo-${pending.size + idx + 1}.jpg", mime, "image", res.bytes))
                        }
                        is UriReadResult.TooLarge -> {
                            if (firstError == null) firstError = "Images must be ${res.limitMb} MB or smaller."
                        }
                        is UriReadResult.Failed -> {
                            if (firstError == null) firstError = res.message
                        }
                    }
                }
            }
            picking = false
            pending.addAll(loaded)
            firstError?.let(onLocalError)
        }
    }

    LazyColumn(modifier = Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).imePadding(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item { Text(stringResource(R.string.create_title), fontSize = 22.sp, fontWeight = FontWeight.Bold) }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                FilterChip(selected = kind == "moment", onClick = { kind = "moment" }, label = { Text(stringResource(R.string.ember_mode_moment)) })
                FilterChip(selected = kind == "ember", onClick = { kind = "ember" }, label = { Text(stringResource(R.string.ember_mode_ember)) })
            }
        }
        if (kind == "ember") {
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf(1, 6, 24, 72).forEach { h ->
                        FilterChip(selected = ttl == h, onClick = { ttl = h }, label = { Text("${h}h") })
                    }
                }
            }
        }
        item {
            Text(stringResource(R.string.create_audience), fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onSurfaceVariant)
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                item { FilterChip(selected = audience == "friends", onClick = { audience = "friends"; selectedCrewId = null }, label = { Text(stringResource(R.string.ember_audience_friends)) }) }
                item { FilterChip(selected = audience == "inner", onClick = { audience = "inner"; selectedCrewId = null }, label = { Text(stringResource(R.string.ember_audience_inner)) }) }
                if (crews.isNotEmpty()) {
                    item { FilterChip(selected = audience == "crew", onClick = { audience = "crew"; selectedCrewId = crews.first().id }, label = { Text(stringResource(R.string.ember_audience_crew)) }) }
                }
                item { FilterChip(selected = audience == "only_me", onClick = { audience = "only_me"; selectedCrewId = null }, label = { Text(stringResource(R.string.ember_audience_only_me)) }) }
            }
        }
        if (audience == "crew" && crews.isNotEmpty()) {
            item {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(crews, key = { it.id }) { c ->
                        FilterChip(selected = selectedCrewId == c.id, onClick = { selectedCrewId = c.id }, label = { Text(c.title) })
                    }
                }
            }
        }
        item {
            OutlinedTextField(value = text, onValueChange = { text = it }, placeholder = { Text(stringResource(R.string.create_write_hint)) }, modifier = Modifier.fillMaxWidth().height(150.dp), shape = RoundedCornerShape(14.dp))
        }
        item {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedButton(onClick = { picker.launch("image/*") }, enabled = pending.size < 4 && !picking) {
                    Icon(Icons.Outlined.Image, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(if (picking) "Loading..." else stringResource(R.string.create_add_photos, pending.size))
                }
                if (pending.isNotEmpty()) {
                    TextButton(onClick = { pending.clear() }) { Text(stringResource(R.string.action_clear)) }
                }
            }
        }
        if (pending.isNotEmpty()) {
            item {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    items(pending.size) { index ->
                        val att = pending[index]
                        val thumb = rememberDecodedImage(att.bytes, 360)
                        Box(
                            modifier = Modifier
                                .size(92.dp)
                                .clip(RoundedCornerShape(12.dp))
                                .background(MaterialTheme.colorScheme.surfaceVariant),
                        ) {
                            if (thumb != null) {
                                Image(bitmap = thumb, contentDescription = att.name, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
                            }
                            IconButton(
                                onClick = { if (index < pending.size) pending.removeAt(index) },
                                modifier = Modifier
                                    .align(Alignment.TopEnd)
                                    .padding(4.dp)
                                    .size(22.dp)
                                    .clip(CircleShape)
                                    .background(Color.Black.copy(alpha = 0.6f)),
                            ) {
                                Icon(Icons.Rounded.Close, contentDescription = stringResource(R.string.action_remove), tint = Color.White, modifier = Modifier.size(14.dp))
                            }
                        }
                    }
                }
            }
        }
        item {
            Button(
                onClick = {
                    onCreate(kind, text, audience, selectedCrewId, if (kind == "ember") ttl else null, pending.toList())
                    text = ""
                    pending.clear()
                },
                enabled = (text.isNotBlank() || pending.isNotEmpty()) && !state.busy,
                modifier = Modifier.fillMaxWidth().height(50.dp),
                shape = RoundedCornerShape(12.dp),
            ) {
                Text(if (kind == "ember") stringResource(R.string.ember_share_ember) else stringResource(R.string.ember_post_moment), fontWeight = FontWeight.SemiBold)
            }
        }
    }
}

@Composable
fun PlansScreen(
    plans: List<PlanView>,
    onRsvp: (PlanView, String) -> Unit,
    onEditPlan: (PlanView, String, String, String, String) -> Unit,
    onExportIcs: (PlanView) -> Unit,
) {
    var editing by remember { mutableStateOf<PlanView?>(null) }
    editing?.let { p ->
        CreatePlanDialog(
            initialTitle = p.title,
            initialLocation = p.location,
            initialNotes = p.notes,
            dialogTitle = stringResource(R.string.plans_edit_title),
            onDismiss = { editing = null },
            onSave = { title, iso, loc, notes ->
                onEditPlan(p, title, iso, loc, notes)
                editing = null
            },
        )
    }

    Column(modifier = Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
        Text(stringResource(R.string.plans_title), fontSize = 22.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(16.dp))
        if (plans.isEmpty()) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text(stringResource(R.string.plans_empty), color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        } else {
            LazyColumn(contentPadding = PaddingValues(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(plans, key = { it.id }) { plan ->
                    Surface(shape = RoundedCornerShape(14.dp), color = MaterialTheme.colorScheme.surface) {
                        Column(modifier = Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Icon(Icons.Outlined.CalendarMonth, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(plan.title, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
                                    Text(stringResource(R.string.plans_summary, plan.conversationTitle, plan.goingCount, plan.maybeCount), fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                                IconButton(onClick = { editing = plan }) { Icon(Icons.Outlined.Edit, contentDescription = stringResource(R.string.action_edit), modifier = Modifier.size(18.dp)) }
                            }
                            if (plan.location.isNotBlank()) Text(plan.location, fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            if (plan.notes.isNotBlank()) Text(plan.notes, fontSize = 13.sp)
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                listOf(
                                    "going" to stringResource(R.string.plans_going),
                                    "maybe" to stringResource(R.string.plans_maybe),
                                    "cant" to stringResource(R.string.plans_cant),
                                ).forEach { (key, label) ->
                                    FilterChip(selected = plan.myRsvp == key, onClick = { onRsvp(plan, key) }, label = { Text(label) })
                                }
                            }
                            TextButton(onClick = { onExportIcs(plan) }) { Text(stringResource(R.string.plans_add_calendar)) }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun ProfileScreen(
    state: UiState,
    onSaveProfile: (String, String, String) -> Unit,
    onUploadAvatar: (ByteArray) -> Unit,
    onRemoveAvatar: () -> Unit,
    onOpenSettings: () -> Unit,
    onOpenArchived: () -> Unit,
    onCheckUpdates: () -> Unit,
    onInstallUpdate: () -> Unit,
    onSignOut: () -> Unit,
    onLocalError: (String) -> Unit = {},
) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var editMode by remember { mutableStateOf(false) }
    var name by remember(state.displayName) { mutableStateOf(state.displayName) }
    var bio by remember(state.bio) { mutableStateOf(state.bio) }
    var status by remember(state.status) { mutableStateOf(state.status) }
    val myPosts = state.moments.filter { it.authorId == state.userId && it.kind == "moment" }
    val avatarPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) {
            scope.launch {
                val res = withContext(Dispatchers.IO) { readUriBytesLimited(ctx, uri, 24L * 1024L * 1024L) }
                when (res) {
                    is UriReadResult.Ok -> onUploadAvatar(res.bytes)
                    is UriReadResult.TooLarge -> onLocalError("Avatar must be ${res.limitMb} MB or smaller.")
                    is UriReadResult.Failed -> onLocalError(res.message)
                }
            }
        }
    }

    LazyColumn(modifier = Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).imePadding(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                AvatarCircle(state.displayName.ifBlank { state.handle }, size = 76.dp, avatarBytes = state.myAvatarBytes)
                Row(modifier = Modifier.weight(1f), horizontalArrangement = Arrangement.SpaceEvenly) {
                    StatBlock("${myPosts.size}", stringResource(R.string.profile_posts))
                    StatBlock("${state.friends.size}", stringResource(R.string.profile_friends))
                    StatBlock("${state.plans.size}", stringResource(R.string.profile_plans))
                }
            }
            Spacer(Modifier.height(10.dp))
            Text(state.displayName.ifBlank { state.handle }, fontWeight = FontWeight.Bold, fontSize = 16.sp)
            Text("@${state.handle}", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 13.sp)
            if (state.bio.isNotBlank()) Text(state.bio, fontSize = 14.sp, modifier = Modifier.padding(top = 4.dp))
            if (state.status.isNotBlank()) Text(state.status, fontSize = 12.sp, color = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(top = 2.dp))
            Spacer(Modifier.height(10.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = { editMode = !editMode }, modifier = Modifier.weight(1f), shape = RoundedCornerShape(10.dp)) {
                    Text(if (editMode) stringResource(R.string.profile_close_edit) else stringResource(R.string.profile_edit))
                }
                OutlinedButton(onClick = onOpenSettings, modifier = Modifier.weight(1f), shape = RoundedCornerShape(10.dp)) {
                    Icon(Icons.Outlined.Settings, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(stringResource(R.string.profile_settings))
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 6.dp)) {
                OutlinedButton(onClick = onOpenArchived, modifier = Modifier.weight(1f), shape = RoundedCornerShape(10.dp)) { Text(stringResource(R.string.profile_archived)) }
                OutlinedButton(onClick = onCheckUpdates, modifier = Modifier.weight(1f), shape = RoundedCornerShape(10.dp)) { Text(stringResource(R.string.profile_check_updates)) }
            }
        }
        if (editMode) {
            item {
                Surface(shape = RoundedCornerShape(14.dp), color = MaterialTheme.colorScheme.surface) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedButton(onClick = { avatarPicker.launch("image/*") }) { Text(stringResource(R.string.profile_upload_photo)) }
                            if (state.avatarMediaId != null) TextButton(onClick = onRemoveAvatar) { Text(stringResource(R.string.profile_remove_photo)) }
                        }
                        OutlinedTextField(value = name, onValueChange = { name = it }, label = { Text(stringResource(R.string.auth_display_name)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(value = status, onValueChange = { status = it }, label = { Text(stringResource(R.string.profile_status)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(value = bio, onValueChange = { bio = it }, label = { Text(stringResource(R.string.profile_bio)) }, modifier = Modifier.fillMaxWidth())
                        Button(onClick = { onSaveProfile(name, bio, status); editMode = false }, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(10.dp)) { Text(stringResource(R.string.profile_save)) }
                    }
                }
            }
        }
        if (state.updateAvailable != null) {
            item {
                val prog = state.updateProgress
                Surface(shape = RoundedCornerShape(14.dp), color = MaterialTheme.colorScheme.primaryContainer) {
                    Column(modifier = Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            if (state.updateDownloading) {
                                CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimaryContainer)
                            }
                            Text(
                                if (state.updateDownloading && prog != null) prog.label
                                else stringResource(R.string.profile_version_ready, state.updateAvailable.version.orEmpty()),
                                modifier = Modifier.weight(1f),
                                fontWeight = FontWeight.SemiBold,
                                fontSize = 13.sp,
                            )
                            Button(onClick = onInstallUpdate, enabled = !state.updateDownloading, shape = RoundedCornerShape(10.dp)) {
                                Text(if (state.updateDownloading) "..." else stringResource(R.string.action_install))
                            }
                        }
                        val changelogText = state.updateAvailable?.notes
                            ?.lineSequence()
                            ?.map { it.trim().trimStart('#', '-', '*', ' ').replace("**", "") }
                            ?.filter { it.length > 3 }
                            ?.take(3)
                            ?.joinToString("\n")
                        if (!changelogText.isNullOrBlank() && !state.updateDownloading) {
                            Text(changelogText, color = MaterialTheme.colorScheme.onPrimaryContainer, fontSize = 12.sp)
                        }
                        if (state.updateDownloading) {
                            val frac = prog?.fraction
                            if (frac != null) LinearProgressIndicator(progress = { frac }, modifier = Modifier.fillMaxWidth())
                            else LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                        }
                    }
                }
            }
        }
        item {
            HorizontalDivider(color = MaterialTheme.colorScheme.outline.copy(alpha = 0.5f))
            Spacer(Modifier.height(6.dp))
            Text(stringResource(R.string.profile_your_posts), fontWeight = FontWeight.SemiBold)
        }
        if (myPosts.isEmpty()) {
            item { Text(stringResource(R.string.profile_nothing_posted), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 13.sp) }
        } else {
            items(myPosts, key = { it.id }) { p ->
                Surface(shape = RoundedCornerShape(12.dp), color = MaterialTheme.colorScheme.surface) {
                    Column(modifier = Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (p.text.isNotBlank()) {
                            Text(p.text, fontSize = 14.sp)
                        }
                        p.attachments.forEach { att ->
                            if (att.kind == "image") {
                                val bytes = state.mediaCache[att.id]
                                val bmp = rememberDecodedImage(bytes, 960)
                                if (bmp != null) {
                                    Image(
                                        bitmap = bmp,
                                        contentDescription = att.name,
                                        contentScale = ContentScale.Crop,
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .height(190.dp)
                                            .clip(RoundedCornerShape(10.dp)),
                                    )
                                } else {
                                    Box(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .height(110.dp)
                                            .clip(RoundedCornerShape(10.dp))
                                            .background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.55f)),
                                        contentAlignment = Alignment.Center,
                                    ) {
                                        CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.primary)
                                    }
                                }
                            }
                        }
                        if (p.text.isBlank() && p.attachments.isEmpty()) {
                            Text(stringResource(R.string.user_profile_posts), fontSize = 14.sp)
                        }
                    }
                }
            }
        }
        item {
            Spacer(Modifier.height(8.dp))
            Text("Vesten v${BuildConfig.VERSION_NAME}", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            TextButton(onClick = onSignOut) { Text(stringResource(R.string.profile_sign_out), color = MaterialTheme.colorScheme.error) }
        }
    }
}

@Composable
private fun StatBlock(value: String, label: String) {
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        Text(value, fontWeight = FontWeight.Bold, fontSize = 18.sp)
        Text(label, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}
