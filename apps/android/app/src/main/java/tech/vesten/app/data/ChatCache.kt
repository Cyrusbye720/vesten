package tech.vesten.app.data

import android.content.Context
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.io.File

@Serializable
data class CachedMember(
    val id: String,
    val handle: String,
    val role: String,
    val online: Boolean,
    val lastSeenAt: String? = null,
    val lastReadAt: String? = null,
)

@Serializable
data class CachedConversation(
    val id: String,
    val type: String,
    val role: String,
    val keyB64: String,
    val title: String,
    val note: String,
    val subtitle: String,
    val preview: String,
    val unread: Int,
    val online: Boolean,
    val otherUserId: String? = null,
    val otherLastSeenAt: String? = null,
    val peerLastReadAt: String? = null,
    val members: List<CachedMember> = emptyList(),
)

@Serializable
data class CachedReaction(
    val userId: String,
    val emoji: String,
)

@Serializable
data class CachedMessage(
    val id: String,
    val senderId: String? = null,
    val senderHandle: String,
    val replyToId: String? = null,
    val mine: Boolean,
    val kind: String,
    val text: String,
    val mediaId: String? = null,
    val mediaName: String? = null,
    val mediaMime: String? = null,
    val mediaKind: String? = null,
    val mediaSize: Long? = null,
    val createdAt: String,
    val editedAt: String? = null,
    val deleted: Boolean,
    val reactions: List<CachedReaction> = emptyList(),
)

@Serializable
data class ChatCachePayload(
    val conversations: List<CachedConversation> = emptyList(),
    val messagesByConv: Map<String, List<CachedMessage>> = emptyMap(),
)

class ChatCache(context: Context) {
    private val rootDir = File(context.filesDir, "chat_cache")
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }
    private val maxMessagesPerConversation = 80

    private fun userFile(userId: String): File {
        val safe = userId.replace(Regex("[^a-zA-Z0-9_-]"), "_")
        return File(rootDir, "$safe.json")
    }

    fun load(userId: String): Pair<List<ConversationView>, Map<String, List<MessageView>>> {
        if (userId.isBlank()) return emptyList<ConversationView>() to emptyMap()
        val file = userFile(userId)
        if (!file.exists()) return emptyList<ConversationView>() to emptyMap()
        val payload = runCatching { json.decodeFromString<ChatCachePayload>(file.readText()) }.getOrNull()
            ?: return emptyList<ConversationView>() to emptyMap()
        val convs = payload.conversations.map { it.toView() }
        val msgs = payload.messagesByConv.mapValues { (_, list) -> list.map { it.toView() } }
        return convs to msgs
    }

    fun save(
        userId: String,
        conversations: List<ConversationView>,
        messagesByConv: Map<String, List<MessageView>>,
    ) {
        if (userId.isBlank()) return
        runCatching {
            rootDir.mkdirs()
            val trimmedMessages = messagesByConv.mapValues { (_, list) ->
                list.filterNot { it.pending }.takeLast(maxMessagesPerConversation).map { it.toCached() }
            }
            val payload = ChatCachePayload(
                conversations = conversations.map { it.toCached() },
                messagesByConv = trimmedMessages,
            )
            val target = userFile(userId)
            val tmp = File(rootDir, "${target.name}.tmp")
            tmp.writeText(json.encodeToString(payload))
            if (!tmp.renameTo(target)) {
                target.writeText(tmp.readText())
                tmp.delete()
            }
        }
    }

    fun clearUser(userId: String) {
        if (userId.isNotBlank()) runCatching { userFile(userId).delete() }
    }

    fun clearAll() {
        runCatching { rootDir.deleteRecursively() }
    }

    private fun ConversationView.toCached(): CachedConversation = CachedConversation(
        id = id,
        type = type,
        role = role,
        keyB64 = keyB64,
        title = title,
        note = note,
        subtitle = subtitle,
        preview = preview,
        unread = unread,
        online = online,
        otherUserId = otherUserId,
        otherLastSeenAt = otherLastSeenAt,
        peerLastReadAt = peerLastReadAt,
        members = members.map {
            CachedMember(
                id = it.id,
                handle = it.handle,
                role = it.role,
                online = it.online,
                lastSeenAt = it.lastSeenAt,
                lastReadAt = it.lastReadAt,
            )
        },
    )

    private fun CachedConversation.toView(): ConversationView = ConversationView(
        id = id,
        type = type,
        role = role,
        keyB64 = keyB64,
        title = title,
        note = note,
        subtitle = subtitle,
        preview = preview,
        unread = unread,
        online = online,
        otherUserId = otherUserId,
        otherLastSeenAt = otherLastSeenAt,
        peerLastReadAt = peerLastReadAt,
        members = members.map {
            ConversationMemberView(
                id = it.id,
                handle = it.handle,
                role = it.role,
                online = it.online,
                lastSeenAt = it.lastSeenAt,
                lastReadAt = it.lastReadAt,
            )
        },
    )

    private fun MessageView.toCached(): CachedMessage = CachedMessage(
        id = id,
        senderId = senderId,
        senderHandle = senderHandle,
        replyToId = replyToId,
        mine = mine,
        kind = kind,
        text = text,
        mediaId = mediaId,
        mediaName = mediaName,
        mediaMime = mediaMime,
        mediaKind = mediaKind,
        mediaSize = mediaSize,
        createdAt = createdAt,
        editedAt = editedAt,
        deleted = deleted,
        reactions = reactions.map { CachedReaction(it.userId, it.emoji) },
    )

    private fun CachedMessage.toView(): MessageView = MessageView(
        id = id,
        senderId = senderId,
        senderHandle = senderHandle,
        replyToId = replyToId,
        mine = mine,
        kind = kind,
        text = text,
        mediaId = mediaId,
        mediaName = mediaName,
        mediaMime = mediaMime,
        mediaKind = mediaKind,
        mediaSize = mediaSize,
        createdAt = createdAt,
        editedAt = editedAt,
        deleted = deleted,
        reactions = reactions.map { ReactionView(it.userId, it.emoji) },
        pending = false,
    )
}
