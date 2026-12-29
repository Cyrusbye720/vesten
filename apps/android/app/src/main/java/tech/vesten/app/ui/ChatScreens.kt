package tech.vesten.app.ui

import android.Manifest
import android.content.pm.PackageManager
import android.graphics.BitmapFactory
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.animateFloatAsState
import androidx.core.content.ContextCompat
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.Reply
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.outlined.AttachFile
import androidx.compose.material.icons.outlined.EmojiEmotions
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.CameraAlt
import androidx.compose.material.icons.outlined.GroupAdd
import androidx.compose.material.icons.outlined.Image
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Link
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Mic
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.StarOutline
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Download
import androidx.compose.material.icons.rounded.ErrorOutline
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SmallFloatingActionButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import tech.vesten.app.R
import tech.vesten.app.data.MessageView
import tech.vesten.app.ui.theme.EmeraldLive
import tech.vesten.app.ui.theme.parseHexColor
import kotlin.math.roundToInt

private val SeenStarBlue = Color(0xFF5CD6FF)

@Composable
fun ChatsInboxScreen(
    state: UiState,
    onBack: () -> Unit,
    onOpenConversation: (String) -> Unit,
    onOpenCreateCrew: () -> Unit,
    onOpenJoinInvite: () -> Unit,
    onOpenUser: (String) -> Unit,
    onRefresh: () -> Unit = {},
    applySystemBars: Boolean = true,
) {
    val rootModifier = Modifier
        .fillMaxSize()
        .background(MaterialTheme.colorScheme.background)
        .let { if (applySystemBars) it.statusBarsPadding().navigationBarsPadding() else it }

    Column(modifier = rootModifier) {
        Row(modifier = Modifier.fillMaxWidth().padding(horizontal = 6.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = stringResource(R.string.action_back)) }
            Text(stringResource(R.string.chats_title), fontSize = 20.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            if (state.isSyncing) {
                Box(modifier = Modifier.size(40.dp), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.primary)
                }
            } else {
                IconButton(onClick = onRefresh) { Icon(Icons.Rounded.Refresh, contentDescription = stringResource(R.string.action_refresh)) }
            }
            IconButton(onClick = onOpenJoinInvite) { Icon(Icons.Outlined.Link, contentDescription = stringResource(R.string.chats_join_invite)) }
            IconButton(onClick = onOpenCreateCrew) { Icon(Icons.Outlined.GroupAdd, contentDescription = stringResource(R.string.chats_new_crew)) }
        }
        HorizontalDivider(color = MaterialTheme.colorScheme.outline.copy(alpha = 0.45f))
        if (state.conversations.isEmpty()) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                if (state.isSyncing) {
                    CircularProgressIndicator(color = MaterialTheme.colorScheme.primary)
                } else {
                    Text(stringResource(R.string.chats_empty), color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        } else {
            LazyColumn(modifier = Modifier.fillMaxSize(), contentPadding = PaddingValues(vertical = 6.dp)) {
                items(state.conversations, key = { it.id }) { conv ->
                    val otherId = conv.otherUserId
                    val presenceText = if (conv.type == "crew") {
                        val onlineCount = conv.members.count { it.online && it.id != state.userId }
                        if (onlineCount > 0) stringResource(R.string.presence_members_online, conv.members.size, onlineCount)
                        else stringResource(R.string.presence_members_count, conv.members.size)
                    } else {
                        when {
                            conv.online -> stringResource(R.string.presence_online)
                            !conv.otherLastSeenAt.isNullOrBlank() -> stringResource(R.string.presence_last_seen, formatRelativeTime(conv.otherLastSeenAt))
                            else -> stringResource(R.string.presence_offline)
                        }
                    }
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { onOpenConversation(conv.id) }
                            .padding(horizontal = 16.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        AvatarCircle(
                            name = conv.title,
                            size = 50.dp,
                            online = conv.online,
                            avatarBytes = otherId?.let { state.avatarCache[it] },
                            onClick = if (conv.type != "crew" && otherId != null) {
                                { onOpenUser(otherId) }
                            } else null,
                        )
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text(
                                    conv.title,
                                    fontWeight = if (conv.unread > 0) FontWeight.Bold else FontWeight.SemiBold,
                                    fontSize = 15.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.weight(1f, fill = false),
                                )
                                Text(
                                    presenceText,
                                    fontSize = 11.sp,
                                    color = if (conv.type != "crew" && conv.online) EmeraldLive else MaterialTheme.colorScheme.onSurfaceVariant,
                                    maxLines = 1,
                                )
                            }
                            Text(conv.preview, fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                        if (conv.unread > 0) {
                            Box(modifier = Modifier.size(22.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primary), contentAlignment = Alignment.Center) {
                                Text("${conv.unread}", color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun ChatThreadScreen(
    state: UiState,
    conversationId: String,
    onBack: () -> Unit,
    onSend: (String, String?) -> Unit,
    onTyping: () -> Unit = {},
    onSendSticker: (ByteArray, String) -> Unit = { _, _ -> },
    onSendMedia: (PendingAttachment, String?) -> Unit,
    onEditMessage: (String, String) -> Unit,
    onDeleteMessage: (String) -> Unit,
    onToggleReaction: (MessageView, String) -> Unit,
    onLoadOlder: () -> Unit,
    onCreatePlan: (String, String, String, String) -> Unit,
    onOpenCrewInfo: () -> Unit,
    onOpenChatInfo: () -> Unit = {},
    onOpenUser: (String) -> Unit,
    onRetry: (MessageView) -> Unit = {},
    onSaveImage: (ByteArray, String) -> Unit = { _, _ -> },
    onSaveVideo: (ByteArray, String, String) -> Unit = { _, _, _ -> },
    onDownloadFile: (String, String, String?) -> Unit = { _, _, _ -> },
    onEnsureMedia: (String) -> Unit = {},
    onLocalError: (String) -> Unit = {},
    onLocalBanner: (String) -> Unit = {},
) {
    val ctx = LocalContext.current
    val clipboard = LocalClipboardManager.current
    val uriHandler = LocalUriHandler.current
    val scope = rememberCoroutineScope()
    val conv = state.conversations.firstOrNull { it.id == conversationId }
    var draft by remember { mutableStateOf("") }
    var showStickerMaker by remember { mutableStateOf(false) }
    var replyTarget by remember { mutableStateOf<MessageView?>(null) }
    var actionTarget by remember { mutableStateOf<MessageView?>(null) }
    var editTarget by remember { mutableStateOf<MessageView?>(null) }
    var editText by remember { mutableStateOf("") }
    var searchOpen by remember { mutableStateOf(false) }
    var searchQuery by remember { mutableStateOf("") }
    var planOpen by remember { mutableStateOf(false) }
    val listState = rememberLazyListState()
    val visibleMessages = remember(state.messages, searchQuery) {
        if (searchQuery.isBlank()) state.messages
        else state.messages.filter { it.text.contains(searchQuery, ignoreCase = true) }
    }
    val lastOutgoingIndex = remember(visibleMessages) {
        visibleMessages.indexOfLast { it.mine && !it.deleted }
    }
    val showJumpToLatest by remember {
        derivedStateOf {
            val info = listState.layoutInfo
            val lastVisible = info.visibleItemsInfo.lastOrNull()?.index ?: 0
            info.totalItemsCount > 0 && lastVisible < info.totalItemsCount - 2
        }
    }
    val typingAt = state.typingUsers[conversationId]
    val isTyping = typingAt != null && System.currentTimeMillis() - typingAt < 4000
    val headerSubtitle = when {
        isTyping -> "typing…"
        conv == null -> stringResource(R.string.chats_encrypted)
        conv.type == "crew" -> {
            val onlineCount = conv.members.count { it.online && it.id != state.userId }
            if (onlineCount > 0) stringResource(R.string.presence_members_online, conv.members.size, onlineCount)
            else stringResource(R.string.presence_members_count, conv.members.size)
        }
        conv.online -> stringResource(R.string.presence_online)
        !conv.otherLastSeenAt.isNullOrBlank() -> stringResource(R.string.presence_last_seen, formatRelativeTime(conv.otherLastSeenAt))
        else -> stringResource(R.string.presence_offline)
    }

    fun queryDisplayName(uri: Uri, fallback: String): String {
        return runCatching {
            ctx.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cur ->
                if (cur.moveToFirst()) cur.getString(0) else null
            }
        }.getOrNull()?.takeIf { it.isNotBlank() } ?: fallback
    }

    fun sendPickedUri(uri: Uri, defaultMime: String, defaultName: String) {
        val pendingReplyId = replyTarget?.id
        scope.launch {
            val outcome = withContext(Dispatchers.IO) {
                runCatching {
                    val mime = ctx.contentResolver.getType(uri) ?: defaultMime
                    val kind = when {
                        mime.startsWith("image/") -> "image"
                        mime.startsWith("video/") -> "video"
                        mime.startsWith("audio/") -> "voice"
                        else -> "file"
                    }
                    val fallbackName = when (kind) {
                        "video" -> "video.mp4"
                        "voice" -> "voice.m4a"
                        "image" -> "photo.jpg"
                        else -> defaultName
                    }
                    val name = queryDisplayName(uri, fallbackName)
                    val readResult = readUriBytesLimited(ctx, uri, 24L * 1024L * 1024L)
                    Triple(name, mime, kind) to readResult
                }.getOrNull()
            }
            if (outcome == null) {
                onLocalError("Could not read the selected file.")
                return@launch
            }
            val (meta, readResult) = outcome
            when (readResult) {
                is UriReadResult.Ok -> {
                    onSendMedia(PendingAttachment(meta.first, meta.second, meta.third, readResult.bytes), pendingReplyId)
                    replyTarget = null
                }
                is UriReadResult.TooLarge -> onLocalError("Files must be ${readResult.limitMb} MB or smaller.")
                is UriReadResult.Failed -> onLocalError(readResult.message)
            }
        }
    }

    val mediaPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) sendPickedUri(uri, "application/octet-stream", "attachment")
    }

    var viewingPhoto by remember { mutableStateOf<Pair<ByteArray, String>?>(null) }
    var viewingVideoUri by remember { mutableStateOf<Uri?>(null) }
    var pendingVideoPlayId by remember { mutableStateOf<String?>(null) }
    var cameraOpen by remember { mutableStateOf(false) }

    var isRecordingVoice by remember { mutableStateOf(false) }
    var voiceSeconds by remember { mutableIntStateOf(0) }
    var voiceRecorder by remember { mutableStateOf<MediaRecorder?>(null) }
    var voiceFile by remember { mutableStateOf<File?>(null) }

    fun stopAndCleanupVoice(send: Boolean) {
        val rec = voiceRecorder
        val file = voiceFile
        voiceRecorder = null
        voiceFile = null
        isRecordingVoice = false
        voiceSeconds = 0
        if (rec != null) {
            runCatching { rec.stop() }
            runCatching { rec.reset() }
            runCatching { rec.release() }
        }
        if (send && file != null && file.exists()) {
            val pendingReplyId = replyTarget?.id
            replyTarget = null
            scope.launch {
                val bytes = withContext(Dispatchers.IO) {
                    val data = runCatching { file.readBytes() }.getOrNull()
                    runCatching { file.delete() }
                    data
                }
                if (bytes != null && bytes.size > 512) {
                    onSendMedia(PendingAttachment("voice_${System.currentTimeMillis()}.m4a", "audio/mp4", "voice", bytes), pendingReplyId)
                } else {
                    onLocalError("Voice note was too short.")
                }
            }
        } else {
            runCatching { file?.delete() }
        }
    }

    fun startVoiceRecording() {
        val outFile = File(ctx.cacheDir, "vesten_rec_${System.currentTimeMillis()}.m4a")
        val rec = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) MediaRecorder(ctx) else @Suppress("DEPRECATION") MediaRecorder()
        val ok = runCatching {
            rec.setAudioSource(MediaRecorder.AudioSource.MIC)
            rec.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
            rec.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
            rec.setAudioEncodingBitRate(64000)
            rec.setAudioSamplingRate(44100)
            rec.setAudioChannels(1)
            rec.setOutputFile(outFile.absolutePath)
            rec.prepare()
            rec.start()
        }.isSuccess
        if (ok) {
            voiceRecorder = rec
            voiceFile = outFile
            voiceSeconds = 0
            isRecordingVoice = true
        } else {
            runCatching { rec.release() }
            runCatching { outFile.delete() }
            onLocalError("Could not access microphone right now.")
        }
    }

    val micPermLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) startVoiceRecording()
        else onLocalError("Allow microphone permission to record voice notes.")
    }

    LaunchedEffect(isRecordingVoice) {
        if (isRecordingVoice) {
            while (isRecordingVoice) {
                delay(1000)
                voiceSeconds += 1
            }
        }
    }

    DisposableEffect(Unit) {
        onDispose {
            if (voiceRecorder != null) stopAndCleanupVoice(false)
        }
    }

    val galleryPicker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) sendPickedUri(uri, "image/jpeg", "photo.jpg")
    }

    LaunchedEffect(pendingVideoPlayId, state.mediaCache) {
        val mid = pendingVideoPlayId ?: return@LaunchedEffect
        val bytes = state.mediaCache[mid] ?: return@LaunchedEffect
        val safeId = mid.replace(Regex("[^a-zA-Z0-9_-]"), "_")
        val file = File(ctx.cacheDir, "vesten_vid_$safeId.mp4")
        runCatching {
            if (!file.exists() || file.length() != bytes.size.toLong()) {
                file.writeBytes(bytes)
            }
            viewingVideoUri = Uri.fromFile(file)
            pendingVideoPlayId = null
        }
    }

    if (cameraOpen) {
        ChatCameraDialog(
            onCaptured = { bytes ->
                onSendMedia(PendingAttachment("camera.jpg", "image/jpeg", "image", bytes), replyTarget?.id)
                replyTarget = null
            },
            onVideoCaptured = { bytes, mime, name ->
                onSendMedia(PendingAttachment(name, mime, "video", bytes), replyTarget?.id)
                replyTarget = null
            },
            onDismiss = { cameraOpen = false },
        )
    }

    viewingVideoUri?.let { uri ->
        VideoPlayerDialog(
            videoUri = uri,
            onDismiss = { viewingVideoUri = null },
        )
    }

    viewingPhoto?.let { (bytes, name) ->
        FullScreenImageViewer(
            bytes = bytes,
            contentDescription = name,
            onSave = { onSaveImage(bytes, name) },
            onDismiss = { viewingPhoto = null },
        )
    }

    val lastMsgId = visibleMessages.lastOrNull()?.id
    val lastMsgMine = visibleMessages.lastOrNull()?.mine == true
    LaunchedEffect(conversationId) {
        if (visibleMessages.isNotEmpty() && searchQuery.isBlank()) {
            listState.scrollToItem(visibleMessages.size - 1)
        }
    }
    LaunchedEffect(lastMsgId) {
        if (visibleMessages.isNotEmpty() && searchQuery.isBlank() && (lastMsgMine || !showJumpToLatest)) {
            listState.scrollToItem(visibleMessages.size - 1)
        }
    }

    if (planOpen) {
        CreatePlanDialog(
            onDismiss = { planOpen = false },
            onSave = { title, iso, loc, notes ->
                onCreatePlan(title, iso, loc, notes)
                planOpen = false
            },
        )
    }

    actionTarget?.let { target ->
        AlertDialog(
            onDismissRequest = { actionTarget = null },
            title = { Text(stringResource(R.string.chats_message_actions)) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf("❤️", "😂", "👍", "🔥", "💙", "😮").forEach { emoji ->
                            TextButton(onClick = { onToggleReaction(target, emoji); actionTarget = null }) {
                                Text(emoji, fontSize = 18.sp)
                            }
                        }
                    }
                    OutlinedButton(onClick = { replyTarget = target; actionTarget = null }, modifier = Modifier.fillMaxWidth()) { Text(stringResource(R.string.action_reply)) }
                    val copyPayload = target.text.trim().ifBlank { target.mediaName.orEmpty() }
                    if (copyPayload.isNotBlank()) {
                        OutlinedButton(
                            onClick = {
                                clipboard.setText(AnnotatedString(copyPayload))
                                onLocalBanner("Copied.")
                                actionTarget = null
                            },
                            modifier = Modifier.fillMaxWidth(),
                        ) { Text("Copy") }
                    }
                    extractMessageUrls(target.text).firstOrNull()?.let { firstUrl ->
                        OutlinedButton(
                            onClick = {
                                runCatching { uriHandler.openUri(firstUrl) }
                                    .onFailure { onLocalError("Could not open that link.") }
                                actionTarget = null
                            },
                            modifier = Modifier.fillMaxWidth(),
                        ) { Text("Open ${urlHostLabel(firstUrl)}") }
                        OutlinedButton(
                            onClick = {
                                clipboard.setText(AnnotatedString(firstUrl))
                                onLocalBanner("Link copied.")
                                actionTarget = null
                            },
                            modifier = Modifier.fillMaxWidth(),
                        ) { Text("Copy link") }
                    }
                    if (target.mine && target.kind == "text") {
                        OutlinedButton(onClick = { editText = target.text; editTarget = target; actionTarget = null }, modifier = Modifier.fillMaxWidth()) { Text(stringResource(R.string.action_edit)) }
                    }
                    if (target.mine) {
                        TextButton(onClick = { onDeleteMessage(target.id); actionTarget = null }, modifier = Modifier.fillMaxWidth()) {
                            Text(stringResource(R.string.action_delete), color = MaterialTheme.colorScheme.error)
                        }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { actionTarget = null }) { Text(stringResource(R.string.action_close)) } },
        )
    }

    editTarget?.let { target ->
        AlertDialog(
            onDismissRequest = { editTarget = null },
            title = { Text(stringResource(R.string.chats_edit_message)) },
            text = { OutlinedTextField(value = editText, onValueChange = { editText = it }, modifier = Modifier.fillMaxWidth()) },
            dismissButton = { TextButton(onClick = { editTarget = null }) { Text(stringResource(R.string.action_cancel)) } },
            confirmButton = { Button(onClick = { onEditMessage(target.id, editText); editTarget = null }) { Text(stringResource(R.string.action_save)) } },
        )
    }

    val chatTheme = state.chatThemes[conversationId]
    val threadBg = chatTheme?.bgHex?.let { parseHexColor(it, MaterialTheme.colorScheme.background) } ?: MaterialTheme.colorScheme.background

    Column(modifier = Modifier.fillMaxSize().background(threadBg).statusBarsPadding().navigationBarsPadding().imePadding()) {
        Row(
            modifier = Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface).padding(horizontal = 4.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = stringResource(R.string.action_back)) }
            val otherId = conv?.otherUserId
            AvatarCircle(
                name = conv?.title ?: "Chat",
                size = 36.dp,
                online = conv?.online ?: false,
                avatarBytes = otherId?.let { state.avatarCache[it] },
                onClick = {
                    if (conv?.type == "crew") onOpenCrewInfo() else onOpenChatInfo()
                },
            )
            Column(
                modifier = Modifier
                    .weight(1f)
                    .padding(start = 6.dp)
                    .clickable {
                        if (conv?.type == "crew") onOpenCrewInfo() else onOpenChatInfo()
                    },
            ) {
                Text(conv?.title ?: stringResource(R.string.chats_title), fontWeight = FontWeight.SemiBold, fontSize = 15.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(
                        headerSubtitle,
                        fontSize = 11.sp,
                        color = if (conv?.type != "crew" && conv?.online == true) EmeraldLive else MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                    )
                    if (state.isSyncing) {
                        CircularProgressIndicator(modifier = Modifier.size(11.dp), strokeWidth = 1.6.dp, color = MaterialTheme.colorScheme.primary)
                    }
                }
            }
            IconButton(onClick = { searchOpen = !searchOpen; if (!searchOpen) searchQuery = "" }) { Icon(Icons.Outlined.Search, contentDescription = stringResource(R.string.action_search)) }
            IconButton(onClick = { planOpen = true }) { Icon(Icons.Outlined.CalendarMonth, contentDescription = stringResource(R.string.chats_make_plan)) }
            if (conv?.type == "crew") {
                IconButton(onClick = onOpenCrewInfo) { Icon(Icons.Outlined.Info, contentDescription = stringResource(R.string.chats_crew_info)) }
            } else {
                IconButton(onClick = onOpenChatInfo) { Icon(Icons.Outlined.Info, contentDescription = "Chat details", tint = MaterialTheme.colorScheme.primary) }
            }
        }
        if (searchOpen) {
            OutlinedTextField(
                value = searchQuery,
                onValueChange = { searchQuery = it },
                placeholder = { Text(stringResource(R.string.chats_search_hint)) },
                singleLine = true,
                modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp),
            )
        }
        HorizontalDivider(color = MaterialTheme.colorScheme.outline.copy(alpha = 0.45f))

        Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
            if (conv == null && !state.isSyncing) {
                Column(
                    modifier = Modifier.align(Alignment.Center).padding(24.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(
                        "This chat could not be unlocked with your current keys.",
                        fontSize = 14.sp,
                        fontWeight = FontWeight.SemiBold,
                    )
                    Text(
                        "Go back to Friends and tap Message to start a fresh encrypted chat.",
                        fontSize = 12.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            if (visibleMessages.isEmpty() && state.isSyncing) {
                CircularProgressIndicator(modifier = Modifier.align(Alignment.Center), color = MaterialTheme.colorScheme.primary)
            }
            LazyColumn(
                state = listState,
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 10.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                if (state.messagesNextToken != null && searchQuery.isBlank()) {
                    item {
                        Box(modifier = Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                            TextButton(onClick = onLoadOlder) { Text(stringResource(R.string.chats_load_older)) }
                        }
                    }
                }
                itemsIndexed(visibleMessages, key = { _, it -> it.id }) { index, msg ->
                    val replied = msg.replyToId?.let { rid -> state.messages.firstOrNull { it.id == rid } }
                    val isLastOutgoing = index == lastOutgoingIndex
                    val showSeen = msg.mine && !msg.deleted && !msg.pending && !msg.failed && isSeenAtOrAfter(conv?.peerLastReadAt, msg.createdAt)
                    val showDelivered = msg.mine && !msg.deleted && !msg.pending && !msg.failed && !showSeen && !msg.deliveredAt.isNullOrBlank()
                    SwipeToReplyRow(
                        enabled = !msg.deleted && !msg.failed,
                        onReply = { replyTarget = msg },
                    ) {
                        val style = state.bubbleStyle
                        val accent = MaterialTheme.colorScheme.primary
                        val defaultOther = MaterialTheme.colorScheme.surfaceVariant
                        val outHex = chatTheme?.outgoingHex ?: style.outgoingHex
                        val inHex = chatTheme?.incomingHex ?: style.incomingHex
                        val outColor = remember(outHex, accent) {
                            outHex?.let { parseHexColor(it, accent) } ?: accent
                        }
                        val inColor = remember(inHex, defaultOther) {
                            inHex?.let { parseHexColor(it, defaultOther) } ?: defaultOther
                        }
                        val radiusVal = (chatTheme?.radiusDp ?: style.radiusDp).coerceIn(6, 24)
                        val fontVal = (chatTheme?.fontSizeSp ?: style.fontSizeSp).coerceIn(12, 20)
                        val corner = radiusVal.dp
                        val tailCorner = (radiusVal / 4).coerceIn(3, 8).dp
                        val msgFontSp = fontVal.sp
                        val outLum = 0.2126f * outColor.red + 0.7152f * outColor.green + 0.0722f * outColor.blue
                        val inLum = 0.2126f * inColor.red + 0.7152f * inColor.green + 0.0722f * inColor.blue
                        val outText = if (outLum > 0.58f) Color(0xFF1A1416) else Color.White
                        val inText = if (inLum > 0.58f) Color(0xFF1E1718) else Color(0xFFF4ECEB)

                        Column(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalAlignment = if (msg.mine) Alignment.End else Alignment.Start,
                        ) {
                            Surface(
                                shape = RoundedCornerShape(
                                    topStart = corner,
                                    topEnd = corner,
                                    bottomStart = if (msg.mine) corner else tailCorner,
                                    bottomEnd = if (msg.mine) tailCorner else corner,
                                ),
                                color = when {
                                    msg.mine && msg.failed -> MaterialTheme.colorScheme.errorContainer
                                    msg.mine && msg.pending -> outColor.copy(alpha = 0.72f)
                                    msg.mine -> outColor
                                    else -> inColor
                                },
                                modifier = Modifier.widthIn(max = 290.dp).combinedClickable(
                                    onClick = { if (msg.failed) onRetry(msg) },
                                    onLongClick = { if (!msg.deleted) actionTarget = msg },
                                ),
                            ) {
                                Column(modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    if (!msg.mine && conv?.type == "crew" && msg.senderId != null) {
                                        Text(
                                            "@${msg.senderHandle}",
                                            fontSize = 11.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            color = accent,
                                            modifier = Modifier.clickable { onOpenUser(msg.senderId) },
                                        )
                                    }
                                    if (replied != null) {
                                        Text(
                                            stringResource(R.string.chats_replying_to, replyPreviewSnippet(replied)),
                                            fontSize = 11.sp,
                                            color = if (msg.mine) outText.copy(alpha = 0.8f) else inText.copy(alpha = 0.72f),
                                        )
                                    }
                                    if (msg.mediaId != null && (msg.mediaKind == "image" || msg.mediaKind == "sticker")) {
                                        val bytes = state.mediaCache[msg.mediaId]
                                        val bmp = rememberDecodedImage(bytes, 1080)
                                        if (bmp != null) {
                                            Box(
                                                modifier = Modifier
                                                    .fillMaxWidth()
                                                    .height(180.dp)
                                                    .clip(RoundedCornerShape(10.dp))
                                                    .clickable { bytes?.let { viewingPhoto = it to (msg.mediaName ?: "photo.jpg") } },
                                            ) {
                                                Image(
                                                    bitmap = bmp,
                                                    contentDescription = msg.mediaName,
                                                    contentScale = ContentScale.Crop,
                                                    modifier = Modifier.fillMaxSize(),
                                                )
                                                if (msg.pending) {
                                                    Box(
                                                        modifier = Modifier
                                                            .fillMaxSize()
                                                            .background(Color.Black.copy(alpha = 0.48f)),
                                                        contentAlignment = Alignment.Center,
                                                    ) {
                                                        Column(
                                                            horizontalAlignment = Alignment.CenterHorizontally,
                                                            verticalArrangement = Arrangement.spacedBy(6.dp),
                                                        ) {
                                                            CircularProgressIndicator(
                                                                modifier = Modifier.size(26.dp),
                                                                strokeWidth = 2.5.dp,
                                                                color = Color.White,
                                                            )
                                                            Text("Uploading...", fontSize = 11.sp, color = Color.White, fontWeight = FontWeight.Medium)
                                                        }
                                                    }
                                                }
                                            }
                                        } else {
                                            Row(
                                                modifier = Modifier.padding(vertical = 12.dp, horizontal = 4.dp),
                                                verticalAlignment = Alignment.CenterVertically,
                                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                            ) {
                                                CircularProgressIndicator(
                                                    modifier = Modifier.size(16.dp),
                                                    strokeWidth = 2.dp,
                                                    color = if (msg.mine) outText else accent,
                                                )
                                                Text(
                                                    if (msg.pending) "Uploading..." else stringResource(R.string.chats_loading_photo),
                                                    fontSize = 12.sp,
                                                    color = if (msg.mine) outText else inText,
                                                )
                                            }
                                        }
                                    } else if (msg.mediaId != null && (msg.mediaKind == "voice" || msg.mediaKind == "audio")) {
                                        val mid = msg.mediaId
                                        val bytes = state.mediaCache[mid]
                                        LaunchedEffect(mid) {
                                            if (bytes == null && !msg.pending && !mid.startsWith("local:")) {
                                                onEnsureMedia(mid)
                                            }
                                        }
                                        val ext = when {
                                            msg.mediaMime?.contains("ogg") == true -> "ogg"
                                            msg.mediaMime?.contains("webm") == true -> "webm"
                                            msg.mediaMime?.contains("mpeg") == true -> "mp3"
                                            msg.mediaMime?.contains("wav") == true -> "wav"
                                            else -> "m4a"
                                        }
                                        val audioFile = remember(mid, bytes?.size) {
                                            bytes?.let { raw ->
                                                runCatching {
                                                    val safeId = mid.replace(Regex("[^a-zA-Z0-9_-]"), "_")
                                                    val f = File(ctx.cacheDir, "vesten_aud_$safeId.$ext")
                                                    if (!f.exists() || f.length() != raw.size.toLong()) f.writeBytes(raw)
                                                    f
                                                }.getOrNull()
                                            }
                                        }
                                        if (audioFile != null && !msg.pending) {
                                            VoiceNoteBubble(
                                                audioFile = audioFile,
                                                seed = msg.id,
                                                durationSec = 0,
                                                tint = if (msg.mine) outText else accent,
                                            )
                                        } else {
                                            Row(
                                                modifier = Modifier.padding(vertical = 8.dp, horizontal = 4.dp),
                                                verticalAlignment = Alignment.CenterVertically,
                                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                            ) {
                                                CircularProgressIndicator(
                                                    modifier = Modifier.size(16.dp),
                                                    strokeWidth = 2.dp,
                                                    color = if (msg.mine) outText else accent,
                                                )
                                                Text(
                                                    if (msg.pending) "Sending voice note..." else "Loading voice note...",
                                                    fontSize = 12.sp,
                                                    color = if (msg.mine) outText else inText,
                                                )
                                            }
                                        }
                                    } else if (msg.mediaId != null && msg.mediaKind == "video") {
                                        val mid = msg.mediaId
                                        val bytes = state.mediaCache[mid]
                                        val isLoadingThis = pendingVideoPlayId == mid && bytes == null
                                        val sizeMb = msg.mediaSize?.takeIf { it > 0L }?.let { String.format("%.1f MB", it / (1024.0 * 1024.0)) }
                                        Surface(
                                            shape = RoundedCornerShape(10.dp),
                                            color = Color.Black.copy(alpha = 0.28f),
                                            modifier = Modifier
                                                .widthIn(min = 210.dp, max = 250.dp)
                                                .clickable(enabled = !msg.pending) {
                                                    if (bytes != null) {
                                                        val safeId = mid.replace(Regex("[^a-zA-Z0-9_-]"), "_")
                                                        val f = File(ctx.cacheDir, "vesten_vid_$safeId.mp4")
                                                        runCatching {
                                                            if (!f.exists() || f.length() != bytes.size.toLong()) f.writeBytes(bytes)
                                                            viewingVideoUri = Uri.fromFile(f)
                                                        }
                                                    } else {
                                                        pendingVideoPlayId = mid
                                                        onEnsureMedia(mid)
                                                    }
                                                },
                                        ) {
                                            Row(
                                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 12.dp),
                                                verticalAlignment = Alignment.CenterVertically,
                                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                                            ) {
                                                Box(
                                                    modifier = Modifier
                                                        .size(40.dp)
                                                        .clip(CircleShape)
                                                        .background((if (msg.mine) outText else accent).copy(alpha = 0.22f)),
                                                    contentAlignment = Alignment.Center,
                                                ) {
                                                    if (msg.pending || isLoadingThis) {
                                                        CircularProgressIndicator(
                                                            modifier = Modifier.size(18.dp),
                                                            strokeWidth = 2.dp,
                                                            color = if (msg.mine) outText else accent,
                                                        )
                                                    } else {
                                                        Icon(
                                                            Icons.Rounded.PlayArrow,
                                                            contentDescription = "Play video",
                                                            tint = if (msg.mine) outText else accent,
                                                            modifier = Modifier.size(22.dp),
                                                        )
                                                    }
                                                }
                                                Column(modifier = Modifier.weight(1f)) {
                                                    Text(
                                                        if (msg.pending) "Uploading video..." else (msg.mediaName ?: "Video"),
                                                        fontSize = 13.sp,
                                                        fontWeight = FontWeight.Medium,
                                                        color = if (msg.mine) outText else inText,
                                                        maxLines = 1,
                                                        overflow = TextOverflow.Ellipsis,
                                                    )
                                                    Text(
                                                        if (isLoadingThis) "Loading video..." else (sizeMb ?: "Tap to play"),
                                                        fontSize = 11.sp,
                                                        color = (if (msg.mine) outText else inText).copy(alpha = 0.72f),
                                                    )
                                                }
                                                if (bytes != null && !msg.pending) {
                                                    IconButton(
                                                        onClick = {
                                                            onSaveVideo(bytes, msg.mediaName ?: "video.mp4", msg.mediaMime ?: "video/mp4")
                                                        },
                                                        modifier = Modifier.size(30.dp),
                                                    ) {
                                                        Icon(
                                                            Icons.Rounded.Download,
                                                            contentDescription = "Save video",
                                                            tint = if (msg.mine) outText else inText,
                                                            modifier = Modifier.size(18.dp),
                                                        )
                                                    }
                                                }
                                            }
                                        }
                                    } else if (msg.mediaId != null) {
                                        val mid = msg.mediaId
                                        val fileName = msg.mediaName ?: "attachment"
                                        val sizeLabel = formatAttachmentBytes(msg.mediaSize)
                                        Surface(
                                            shape = RoundedCornerShape(10.dp),
                                            color = Color.Black.copy(alpha = 0.2f),
                                            modifier = Modifier
                                                .widthIn(min = 200.dp, max = 250.dp)
                                                .clickable(enabled = !msg.pending) {
                                                    onDownloadFile(mid, fileName, msg.mediaMime)
                                                },
                                        ) {
                                            Row(
                                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                                                verticalAlignment = Alignment.CenterVertically,
                                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                                            ) {
                                                Box(
                                                    modifier = Modifier
                                                        .size(36.dp)
                                                        .clip(CircleShape)
                                                        .background((if (msg.mine) outText else accent).copy(alpha = 0.2f)),
                                                    contentAlignment = Alignment.Center,
                                                ) {
                                                    if (msg.pending) {
                                                        CircularProgressIndicator(
                                                            modifier = Modifier.size(16.dp),
                                                            strokeWidth = 2.dp,
                                                            color = if (msg.mine) outText else accent,
                                                        )
                                                    } else {
                                                        Icon(
                                                            Icons.Rounded.Download,
                                                            contentDescription = "Download file",
                                                            tint = if (msg.mine) outText else accent,
                                                            modifier = Modifier.size(18.dp),
                                                        )
                                                    }
                                                }
                                                Column(modifier = Modifier.weight(1f)) {
                                                    Text(
                                                        fileName,
                                                        fontSize = 13.sp,
                                                        fontWeight = FontWeight.Medium,
                                                        color = if (msg.mine) outText else inText,
                                                        maxLines = 1,
                                                        overflow = TextOverflow.Ellipsis,
                                                    )
                                                    Text(
                                                        if (msg.pending) "Uploading..." else "$sizeLabel | Tap to save",
                                                        fontSize = 11.sp,
                                                        color = (if (msg.mine) outText else inText).copy(alpha = 0.72f),
                                                    )
                                                }
                                            }
                                        }
                                    }
                                    if (msg.text.isNotBlank()) {
                                        val editedLabel = stringResource(R.string.home_edited)
                                        Text(
                                            buildString {
                                                append(msg.text)
                                                if (msg.editedAt != null) append(" ($editedLabel)")
                                            },
                                            color = if (msg.mine && msg.failed) MaterialTheme.colorScheme.onErrorContainer else if (msg.mine) outText else inText,
                                            fontSize = msgFontSp,
                                            lineHeight = (fontVal + 5).sp,
                                        )
                                        val urls = remember(msg.text) { extractMessageUrls(msg.text) }
                                        if (urls.isNotEmpty()) {
                                            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                                urls.forEach { url ->
                                                    val host = urlHostLabel(url)
                                                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                                        Surface(
                                                            shape = RoundedCornerShape(16.dp),
                                                            color = Color.Black.copy(alpha = 0.2f),
                                                            modifier = Modifier.clickable {
                                                                runCatching { uriHandler.openUri(url) }
                                                                    .onFailure { onLocalError("Could not open that link.") }
                                                            },
                                                        ) {
                                                            Row(
                                                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                                                                verticalAlignment = Alignment.CenterVertically,
                                                                horizontalArrangement = Arrangement.spacedBy(4.dp),
                                                            ) {
                                                                Icon(
                                                                    Icons.Outlined.Link,
                                                                    contentDescription = null,
                                                                    tint = if (msg.mine) outText else accent,
                                                                    modifier = Modifier.size(13.dp),
                                                                )
                                                                Text(
                                                                    "Open $host",
                                                                    fontSize = 11.sp,
                                                                    fontWeight = FontWeight.Medium,
                                                                    color = if (msg.mine) outText else accent,
                                                                    maxLines = 1,
                                                                    overflow = TextOverflow.Ellipsis,
                                                                )
                                                            }
                                                        }
                                                        Surface(
                                                            shape = RoundedCornerShape(16.dp),
                                                            color = Color.Black.copy(alpha = 0.14f),
                                                            modifier = Modifier.clickable {
                                                                clipboard.setText(AnnotatedString(url))
                                                                onLocalBanner("Link copied.")
                                                            },
                                                        ) {
                                                            Text(
                                                                "Copy link",
                                                                fontSize = 10.sp,
                                                                color = (if (msg.mine) outText else inText).copy(alpha = 0.85f),
                                                                modifier = Modifier.padding(horizontal = 7.dp, vertical = 4.dp),
                                                            )
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                            if (msg.reactions.isNotEmpty()) {
                                Text(msg.reactions.joinToString(" ") { it.emoji }, fontSize = 12.sp, modifier = Modifier.padding(horizontal = 6.dp, vertical = 1.dp))
                            }
                            if (msg.mine && !msg.deleted) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                                    modifier = Modifier
                                        .padding(horizontal = 6.dp, vertical = 1.dp)
                                        .let { if (msg.failed) it.clickable { onRetry(msg) } else it },
                                ) {
                                    StarReceiptIndicator(
                                        pending = msg.pending,
                                        failed = msg.failed,
                                        delivered = showDelivered,
                                        seen = showSeen,
                                    )
                                    if (msg.failed) {
                                        Text(
                                            stringResource(R.string.presence_failed),
                                            fontSize = 10.sp,
                                            color = MaterialTheme.colorScheme.error,
                                        )
                                    } else if (isLastOutgoing) {
                                        val label = when {
                                            msg.pending -> stringResource(R.string.presence_sending)
                                            showSeen -> stringResource(R.string.presence_seen, formatShortTime(conv?.peerLastReadAt))
                                            showDelivered -> stringResource(R.string.presence_delivered)
                                            else -> stringResource(R.string.presence_sent)
                                        }
                                        Text(
                                            label,
                                            fontSize = 10.sp,
                                            color = if (showSeen) SeenStarBlue else MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                    } else if (msg.createdAt.isNotBlank()) {
                                        Text(
                                            formatShortTime(msg.createdAt),
                                            fontSize = 10.sp,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
            if (showJumpToLatest) {
                SmallFloatingActionButton(
                    onClick = {
                        if (visibleMessages.isNotEmpty()) {
                            scope.launch { listState.animateScrollToItem(visibleMessages.size - 1) }
                        }
                    },
                    containerColor = MaterialTheme.colorScheme.surface,
                    contentColor = MaterialTheme.colorScheme.primary,
                    modifier = Modifier.align(Alignment.BottomEnd).padding(12.dp),
                ) {
                    Icon(Icons.Rounded.KeyboardArrowDown, contentDescription = stringResource(R.string.chats_jump_latest))
                }
            }
        }

        if (!state.connected) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(MaterialTheme.colorScheme.surfaceVariant)
                    .padding(horizontal = 14.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                CircularProgressIndicator(modifier = Modifier.size(12.dp), strokeWidth = 1.6.dp, color = MaterialTheme.colorScheme.primary)
                Text(
                    "Reconnecting. Queued messages will send when back online.",
                    fontSize = 11.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        replyTarget?.let { r ->
            Row(modifier = Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceVariant).padding(horizontal = 14.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(stringResource(R.string.chats_replying_to, replyPreviewSnippet(r)), fontSize = 12.sp, modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                IconButton(onClick = { replyTarget = null }, modifier = Modifier.size(24.dp)) { Icon(Icons.Rounded.Close, contentDescription = stringResource(R.string.action_cancel), modifier = Modifier.size(16.dp)) }
            }
        }
        HorizontalDivider(color = MaterialTheme.colorScheme.outline.copy(alpha = 0.45f))
        if (isRecordingVoice) {
            val recTime = "%02d:%02d".format(voiceSeconds / 60, voiceSeconds % 60)
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(MaterialTheme.colorScheme.surface)
                    .padding(horizontal = 12.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                IconButton(
                    onClick = { stopAndCleanupVoice(false) },
                    modifier = Modifier.size(40.dp).clip(CircleShape).background(MaterialTheme.colorScheme.errorContainer),
                ) {
                    Icon(Icons.Rounded.Close, contentDescription = "Cancel recording", tint = MaterialTheme.colorScheme.onErrorContainer)
                }
                Row(
                    modifier = Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(22.dp))
                        .background(MaterialTheme.colorScheme.surfaceVariant)
                        .padding(horizontal = 14.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Box(modifier = Modifier.size(10.dp).clip(CircleShape).background(Color(0xFFD9304E)))
                    Text("Recording voice note", fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurface, modifier = Modifier.weight(1f))
                    Text(recTime, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.primary)
                }
                IconButton(
                    onClick = { stopAndCleanupVoice(true) },
                    enabled = voiceSeconds >= 1,
                    modifier = Modifier.size(44.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primary),
                ) {
                    Icon(Icons.AutoMirrored.Rounded.Send, contentDescription = "Send voice note", tint = MaterialTheme.colorScheme.onPrimary)
                }
            }
        } else {
            Row(
                modifier = Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface).padding(horizontal = 8.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                IconButton(
                    onClick = { cameraOpen = true },
                    modifier = Modifier.size(38.dp),
                ) {
                    Icon(Icons.Outlined.CameraAlt, contentDescription = stringResource(R.string.action_camera), tint = MaterialTheme.colorScheme.primary)
                }
                IconButton(
                    onClick = { showStickerMaker = true },
                    modifier = Modifier.size(38.dp),
                ) {
                    Icon(Icons.Outlined.EmojiEmotions, contentDescription = "Sticker studio", tint = MaterialTheme.colorScheme.primary)
                }
                IconButton(
                    onClick = { galleryPicker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageAndVideo)) },
                    modifier = Modifier.size(38.dp),
                ) {
                    Icon(Icons.Outlined.Image, contentDescription = stringResource(R.string.action_gallery), tint = MaterialTheme.colorScheme.primary)
                }
                IconButton(
                    onClick = { mediaPicker.launch("*/*") },
                    modifier = Modifier.size(34.dp),
                ) {
                    Icon(Icons.Outlined.AttachFile, contentDescription = stringResource(R.string.chats_attach))
                }
                OutlinedTextField(value = draft, onValueChange = { draft = it; if (it.isNotBlank()) onTyping() }, placeholder = { Text(stringResource(R.string.chats_message_hint)) }, modifier = Modifier.weight(1f), shape = RoundedCornerShape(24.dp), maxLines = 4)
                if (draft.isNotBlank()) {
                    IconButton(
                        onClick = { val toSend = draft; val rid = replyTarget?.id; draft = ""; replyTarget = null; onSend(toSend, rid) },
                        modifier = Modifier.size(44.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primary),
                    ) {
                        Icon(Icons.AutoMirrored.Rounded.Send, contentDescription = stringResource(R.string.action_send), tint = MaterialTheme.colorScheme.onPrimary)
                    }
                } else {
                    IconButton(
                        onClick = {
                            if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                                startVoiceRecording()
                            } else {
                                micPermLauncher.launch(Manifest.permission.RECORD_AUDIO)
                            }
                        },
                        modifier = Modifier.size(44.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primary),
                    ) {
                        Icon(Icons.Outlined.Mic, contentDescription = "Record voice note", tint = MaterialTheme.colorScheme.onPrimary)
                    }
                }
            }
        }
    }
    if (showStickerMaker) {
        StickerMakerDialog(
            onDismiss = { showStickerMaker = false },
            onCreate = { bytes, label ->
                showStickerMaker = false
                onSendSticker(bytes, label)
            },
        )
    }
}

private val messageUrlRegex = Regex("""((?:https?://|www\.)\S+)""", RegexOption.IGNORE_CASE)

private fun extractMessageUrls(text: String): List<String> {
    if (text.isBlank()) return emptyList()
    val seen = LinkedHashSet<String>()
    for (match in messageUrlRegex.findAll(text)) {
        val trimmed = match.value.trimEnd('.', ',', '!', '?', ')', ']', ';', ':')
        val normalized = if (trimmed.startsWith("www.", ignoreCase = true)) "https://$trimmed" else trimmed
        val lower = normalized.lowercase()
        if (lower.startsWith("https://") || lower.startsWith("http://")) {
            seen.add(normalized)
            if (seen.size >= 3) break
        }
    }
    return seen.toList()
}

private fun urlHostLabel(url: String): String =
    url.removePrefix("https://")
        .removePrefix("http://")
        .substringBefore('/')
        .substringBefore('?')
        .removePrefix("www.")
        .ifBlank { "link" }

private fun formatAttachmentBytes(bytes: Long?): String {
    if (bytes == null || bytes <= 0L) return "Encrypted file"
    return when {
        bytes < 1024L -> "$bytes B"
        bytes < 1024L * 1024L -> String.format("%.1f KB", bytes / 1024.0)
        else -> String.format("%.1f MB", bytes / (1024.0 * 1024.0))
    }
}

private fun replyPreviewSnippet(msg: MessageView): String {
    val clean = msg.text.trim()
    if (clean.isNotEmpty()) return clean.take(40)
    if (msg.mediaId != null) {
        return when (msg.mediaKind) {
            "image" -> "Photo"
            "video" -> "Video"
            "voice", "audio" -> "Voice note"
            "sticker" -> "Sticker"
            else -> msg.mediaName ?: "File"
        }
    }
    return "Message"
}

@Composable
private fun StarReceiptIndicator(
    pending: Boolean,
    failed: Boolean,
    delivered: Boolean,
    seen: Boolean,
) {
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    when {
        failed -> Icon(
            Icons.Rounded.ErrorOutline,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.error,
            modifier = Modifier.size(13.dp),
        )
        pending -> Icon(
            Icons.Outlined.StarOutline,
            contentDescription = null,
            tint = muted.copy(alpha = 0.7f),
            modifier = Modifier.size(12.dp),
        )
        seen -> Row(horizontalArrangement = Arrangement.spacedBy((-3).dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Rounded.Star, contentDescription = null, tint = SeenStarBlue, modifier = Modifier.size(12.dp))
            Icon(Icons.Rounded.Star, contentDescription = null, tint = SeenStarBlue, modifier = Modifier.size(12.dp))
        }
        delivered -> Row(horizontalArrangement = Arrangement.spacedBy((-3).dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Rounded.Star, contentDescription = null, tint = muted, modifier = Modifier.size(12.dp))
            Icon(Icons.Rounded.Star, contentDescription = null, tint = muted, modifier = Modifier.size(12.dp))
        }
        else -> Icon(
            Icons.Rounded.Star,
            contentDescription = null,
            tint = muted.copy(alpha = 0.85f),
            modifier = Modifier.size(12.dp),
        )
    }
}

@Composable
private fun SwipeToReplyRow(
    enabled: Boolean,
    onReply: () -> Unit,
    content: @Composable () -> Unit,
) {
    val density = LocalDensity.current
    val haptic = LocalHapticFeedback.current
    val maxDragPx = with(density) { 68.dp.toPx() }
    val thresholdPx = with(density) { 46.dp.toPx() }
    var rawOffset by remember { mutableFloatStateOf(0f) }
    var triggeredHaptic by remember { mutableStateOf(false) }
    val animatedOffset by animateFloatAsState(targetValue = rawOffset, label = "reply_offset")
    val progress = (animatedOffset / thresholdPx).coerceIn(0f, 1f)

    Box(
        modifier = Modifier
            .fillMaxWidth()
            .let { base ->
                if (!enabled) base
                else base.pointerInput(Unit) {
                    detectHorizontalDragGestures(
                        onDragStart = { triggeredHaptic = false },
                        onHorizontalDrag = { _, dragAmount ->
                            val next = (rawOffset + dragAmount).coerceIn(0f, maxDragPx)
                            rawOffset = next
                            if (!triggeredHaptic && next >= thresholdPx) {
                                triggeredHaptic = true
                                haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                            }
                        },
                        onDragEnd = {
                            if (rawOffset >= thresholdPx) onReply()
                            rawOffset = 0f
                            triggeredHaptic = false
                        },
                        onDragCancel = {
                            rawOffset = 0f
                            triggeredHaptic = false
                        },
                    )
                }
            },
        contentAlignment = Alignment.CenterStart,
    ) {
        if (animatedOffset > 2f) {
            Box(
                modifier = Modifier
                    .padding(start = 4.dp)
                    .size(30.dp)
                    .scale(0.6f + 0.4f * progress)
                    .alpha(progress)
                    .clip(CircleShape)
                    .background(MaterialTheme.colorScheme.primary.copy(alpha = 0.2f)),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    Icons.AutoMirrored.Rounded.Reply,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.primary,
                    modifier = Modifier.size(16.dp),
                )
            }
        }
        Box(modifier = Modifier.offset { IntOffset(animatedOffset.roundToInt(), 0) }) {
            content()
        }
    }
}

@Composable
fun NotificationsScreen(
    state: UiState,
    onBack: () -> Unit,
    onMarkAllRead: () -> Unit,
    onOpenUser: (String) -> Unit,
) {
    Column(modifier = Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).statusBarsPadding().navigationBarsPadding()) {
        Row(modifier = Modifier.fillMaxWidth().padding(horizontal = 6.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = stringResource(R.string.action_back)) }
            Text(stringResource(R.string.activity_title), fontSize = 20.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            TextButton(onClick = onMarkAllRead) { Text(stringResource(R.string.activity_mark_read)) }
        }
        HorizontalDivider(color = MaterialTheme.colorScheme.outline.copy(alpha = 0.45f))
        if (state.notifications.isEmpty()) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text(stringResource(R.string.activity_empty), color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        } else {
            LazyColumn(contentPadding = PaddingValues(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items(state.notifications, key = { it.id }) { n ->
                    val handle = n.actorHandle ?: "Someone"
                    val label = when (n.type) {
                        "friend_request" -> stringResource(R.string.activity_friend_request, handle)
                        "friend_accept" -> stringResource(R.string.activity_friend_accept, handle)
                        "moment" -> stringResource(R.string.activity_moment, handle)
                        "ember" -> stringResource(R.string.activity_ember, handle)
                        "comment" -> stringResource(R.string.activity_comment, handle)
                        "warm" -> stringResource(R.string.activity_warm, handle)
                        "plan" -> stringResource(R.string.activity_plan)
                        else -> stringResource(R.string.activity_generic)
                    }
                    val actorId = n.actorId
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = MaterialTheme.colorScheme.surface,
                        modifier = Modifier
                            .fillMaxWidth()
                            .let { base ->
                                if (!actorId.isNullOrBlank()) base.clickable { onOpenUser(actorId) } else base
                            },
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            if (!actorId.isNullOrBlank()) {
                                AvatarCircle(
                                    name = handle,
                                    size = 38.dp,
                                    avatarBytes = state.avatarCache[actorId],
                                    onClick = { onOpenUser(actorId) },
                                )
                            }
                            Column(modifier = Modifier.weight(1f)) {
                                Text(label, fontSize = 14.sp)
                                if (n.createdAt.isNotBlank()) {
                                    Spacer(Modifier.height(2.dp))
                                    Text(formatRelativeTime(n.createdAt), fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                            }
                            Spacer(Modifier.width(4.dp))
                        }
                    }
                }
            }
        }
    }
}
