package tech.vesten.app.ui

import android.graphics.BitmapFactory
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.outlined.FavoriteBorder
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Favorite
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.delay
import tech.vesten.app.R
import tech.vesten.app.data.MomentView

private const val STORY_DURATION_MS = 6000L
private const val STORY_TICK_MS = 50L

@Composable
fun EmberStoryViewer(
    embers: List<MomentView>,
    initialEmberId: String,
    state: UiState,
    onDismiss: () -> Unit,
    onOpenUser: (String) -> Unit,
    onToggleWarm: (MomentView) -> Unit,
    onAddComment: ((MomentView, String) -> Unit)? = null,
    onDeleteMoment: ((String) -> Unit)? = null,
) {
    if (embers.isEmpty()) {
        LaunchedEffect(Unit) { onDismiss() }
        return
    }

    var currentIndex by remember(initialEmberId) {
        val idx = embers.indexOfFirst { it.id == initialEmberId }
        mutableIntStateOf(if (idx >= 0) idx else 0)
    }
    val safeIndex = currentIndex.coerceIn(0, embers.lastIndex)
    val current = embers[safeIndex]
    val isMine = current.authorId == state.userId

    var progress by remember(current.id, safeIndex) { mutableFloatStateOf(0f) }
    var isHolding by remember { mutableStateOf(false) }
    var replyText by remember(current.id) { mutableStateOf("") }
    var replyFocused by remember { mutableStateOf(false) }
    val paused = isHolding || replyFocused || replyText.isNotEmpty()

    LaunchedEffect(current.id, safeIndex, paused, embers.size) {
        while (!paused) {
            delay(STORY_TICK_MS)
            val next = progress + (STORY_TICK_MS.toFloat() / STORY_DURATION_MS.toFloat())
            if (next >= 1f) {
                if (safeIndex < embers.lastIndex) {
                    currentIndex = safeIndex + 1
                    progress = 0f
                } else {
                    onDismiss()
                }
                break
            } else {
                progress = next
            }
        }
    }

    val primaryImage = current.attachments.firstOrNull { it.kind == "image" }
    val imageBytes = primaryImage?.let { state.mediaCache[it.id] }
    val imageBitmap = remember(imageBytes) {
        imageBytes?.let { runCatching { BitmapFactory.decodeByteArray(it, 0, it.size)?.asImageBitmap() }.getOrNull() }
    }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(
            usePlatformDefaultWidth = false,
            decorFitsSystemWindows = false,
        ),
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(Color.Black),
        ) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .pointerInput(safeIndex, embers.size) {
                        detectTapGestures(
                            onPress = {
                                isHolding = true
                                tryAwaitRelease()
                                isHolding = false
                            },
                            onTap = { offset ->
                                if (offset.x < size.width * 0.35f) {
                                    if (safeIndex > 0) {
                                        currentIndex = safeIndex - 1
                                        progress = 0f
                                    } else {
                                        progress = 0f
                                    }
                                } else {
                                    if (safeIndex < embers.lastIndex) {
                                        currentIndex = safeIndex + 1
                                        progress = 0f
                                    } else {
                                        onDismiss()
                                    }
                                }
                            },
                        )
                    },
                contentAlignment = Alignment.Center,
            ) {
                if (imageBitmap != null) {
                    Image(
                        bitmap = imageBitmap,
                        contentDescription = primaryImage?.name,
                        contentScale = ContentScale.Fit,
                        modifier = Modifier.fillMaxSize(),
                    )
                } else {
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .background(
                                Brush.verticalGradient(
                                    listOf(
                                        Color(0xFF141821),
                                        Color(0xFF1C2333),
                                        Color(0xFF0E1117),
                                    ),
                                ),
                            )
                            .padding(horizontal = 32.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        if (current.text.isNotBlank()) {
                            Text(
                                current.text,
                                color = Color.White,
                                fontSize = 24.sp,
                                lineHeight = 32.sp,
                                fontWeight = FontWeight.Medium,
                                textAlign = TextAlign.Center,
                            )
                        }
                    }
                }
            }

            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(140.dp)
                    .align(Alignment.TopCenter)
                    .background(
                        Brush.verticalGradient(
                            listOf(Color.Black.copy(alpha = 0.72f), Color.Transparent),
                        ),
                    ),
            )

            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(190.dp)
                    .align(Alignment.BottomCenter)
                    .background(
                        Brush.verticalGradient(
                            listOf(Color.Transparent, Color.Black.copy(alpha = 0.85f)),
                        ),
                    ),
            )

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .align(Alignment.TopCenter)
                    .statusBarsPadding()
                    .padding(horizontal = 12.dp, vertical = 10.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    embers.forEachIndexed { idx, _ ->
                        val segment = when {
                            idx < safeIndex -> 1f
                            idx == safeIndex -> progress.coerceIn(0f, 1f)
                            else -> 0f
                        }
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .height(2.5.dp)
                                .clip(RoundedCornerShape(2.dp))
                                .background(Color.White.copy(alpha = 0.30f)),
                        ) {
                            Box(
                                modifier = Modifier
                                    .fillMaxHeight()
                                    .fillMaxWidth(segment)
                                    .background(Color.White),
                            )
                        }
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Row(
                        modifier = Modifier
                            .weight(1f)
                            .clickable {
                                onDismiss()
                                onOpenUser(current.authorId)
                            },
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        AvatarCircle(
                            name = current.authorHandle,
                            size = 36.dp,
                            ringActive = false,
                            avatarBytes = state.avatarCache[current.authorId],
                        )
                        Column {
                            Text(
                                "@${current.authorHandle}",
                                color = Color.White,
                                fontSize = 14.sp,
                                fontWeight = FontWeight.SemiBold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            val subtitle = buildString {
                                append(formatRelativeTime(current.createdAt))
                                current.expiresAt?.let {
                                    if (isNotEmpty()) append(" • ")
                                    append(stringResource(R.string.home_ember_expires, formatShortTime(it)))
                                }
                            }
                            if (subtitle.isNotBlank()) {
                                Text(
                                    subtitle,
                                    color = Color.White.copy(alpha = 0.78f),
                                    fontSize = 11.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                    }

                    if (isMine && onDeleteMoment != null) {
                        IconButton(
                            onClick = {
                                onDeleteMoment(current.id)
                                if (embers.size <= 1) onDismiss()
                            },
                        ) {
                            Icon(
                                Icons.Outlined.DeleteOutline,
                                contentDescription = stringResource(R.string.action_delete),
                                tint = Color.White,
                            )
                        }
                    }

                    IconButton(onClick = onDismiss) {
                        Icon(
                            Icons.Rounded.Close,
                            contentDescription = stringResource(R.string.action_close),
                            tint = Color.White,
                        )
                    }
                }
            }

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .align(Alignment.BottomCenter)
                    .navigationBarsPadding()
                    .imePadding()
                    .padding(horizontal = 14.dp, vertical = 14.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                if (imageBitmap != null && current.text.isNotBlank()) {
                    Text(
                        current.text,
                        color = Color.White,
                        fontSize = 15.sp,
                        lineHeight = 20.sp,
                        modifier = Modifier.padding(horizontal = 4.dp),
                    )
                }

                if (current.comments.isNotEmpty()) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(Color.Black.copy(alpha = 0.45f))
                            .padding(horizontal = 12.dp, vertical = 8.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        current.comments.takeLast(2).forEach { cm ->
                            Text(
                                "@${cm.authorHandle} ${cm.text}",
                                color = Color.White.copy(alpha = 0.9f),
                                fontSize = 12.sp,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    if (onAddComment != null) {
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(24.dp))
                                .border(1.dp, Color.White.copy(alpha = 0.45f), RoundedCornerShape(24.dp))
                                .background(Color.Black.copy(alpha = 0.35f))
                                .padding(horizontal = 16.dp, vertical = 11.dp),
                            contentAlignment = Alignment.CenterStart,
                        ) {
                            if (replyText.isEmpty()) {
                                Text(
                                    stringResource(R.string.home_reply_hint),
                                    color = Color.White.copy(alpha = 0.65f),
                                    fontSize = 14.sp,
                                )
                            }
                            BasicTextField(
                                value = replyText,
                                onValueChange = { replyText = it },
                                singleLine = true,
                                textStyle = TextStyle(color = Color.White, fontSize = 14.sp),
                                cursorBrush = SolidColor(Color.White),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .onFocusChanged { replyFocused = it.isFocused },
                            )
                        }
                    } else {
                        Spacer(modifier = Modifier.weight(1f))
                    }

                    IconButton(
                        onClick = { onToggleWarm(current) },
                        modifier = Modifier
                            .size(44.dp)
                            .clip(CircleShape)
                            .background(Color.Black.copy(alpha = 0.35f)),
                    ) {
                        Icon(
                            if (current.warmedByMe) Icons.Rounded.Favorite else Icons.Outlined.FavoriteBorder,
                            contentDescription = null,
                            tint = if (current.warmedByMe) MaterialTheme.colorScheme.primary else Color.White,
                        )
                    }

                    if (onAddComment != null && replyText.trim().isNotEmpty()) {
                        IconButton(
                            onClick = {
                                val text = replyText.trim()
                                replyText = ""
                                onAddComment(current, text)
                            },
                            modifier = Modifier
                                .size(44.dp)
                                .clip(CircleShape)
                                .background(MaterialTheme.colorScheme.primary),
                        ) {
                            Icon(
                                Icons.AutoMirrored.Rounded.Send,
                                contentDescription = stringResource(R.string.action_send),
                                tint = Color.White,
                            )
                        }
                    }
                }
            }
        }
    }
}
