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
    val deliveredAt: String? = null,
    val editedAt: String? = null,
    val deleted: Boolean,
    val reactions: List<CachedReaction> = emptyList(),
)

@Serializable
data class CachedMomentComment(
    val id: String,
    val authorId: String,
    val authorHandle: String,
    val text: String,
)

@Serializable
data class CachedMomentWarm(
    val userId: String,
    val handle: String,
    val emoji: String,
)

@Serializable
data class CachedMomentAttachment(
    val id: String,
    val name: String,
    val mime: String,
    val kind: String,
    val size: Long,
)

@Serializable
data class CachedMoment(
    val id: String,
    val authorId: String,
    val authorHandle: String,
    val kind: String,
    val crewId: String? = null,
    val audience: String,
    val text: String,
    val createdAt: String,
    val editedAt: String? = null,
    val archivedAt: String? = null,
    val expiresAt: String? = null,
    val postKeyB64: String,
    val warmedByMe: Boolean,
    val attachments: List<CachedMomentAttachment> = emptyList(),
    val warms: List<CachedMomentWarm> = emptyList(),
    val comments: List<CachedMomentComment> = emptyList(),
)

@Serializable
data class CachedOutboxItem(
    val id: String,
    val conversationId: String,
    val text: String,
    val replyToId: String? = null,
    val createdAt: String,
)

@Serializable
data class CachedFriend(
    val id: String,
    val handle: String,
    val displayName: String,
    val bio: String = "",
    val status: String = "",
    val pubBox: String,
    val pubSign: String,
    val online: Boolean = false,
    val lastSeenAt: String? = null,
    val innerCircle: Boolean = false,
    val avatarMediaId: String? = null,
    val profileKeyB64: String? = null,
)

@Serializable
data class ChatCachePayload(
    val displayName: String = "",
    val bio: String = "",
    val status: String = "",
    val friends: List<CachedFriend> = emptyList(),
    val conversations: List<CachedConversation> = emptyList(),
    val messagesByConv: Map<String, List<CachedMessage>> = emptyMap(),
    val moments: List<CachedMoment> = emptyList(),
    val outbox: List<CachedOutboxItem> = emptyList(),
)

class ChatCache(context: Context) {
    private val rootDir = File(context.filesDir, "chat_cache")
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }
    private val maxMessagesPerConversation = 80
    private val maxMoments = 40

    private fun userFile(userId: String): File {
        val safe = userId.replace(Regex("[^a-zA-Z0-9_-]"), "_")
        return File(rootDir, "$safe.json")
    }

    fun load(userId: String): Pair<List<ConversationView>, Map<String, List<MessageView>>> {
        val (convs, msgs, _) = loadAll(userId)
        return convs to msgs
    }

    fun loadAll(userId: String): Triple<List<ConversationView>, Map<String, List<MessageView>>, List<MomentView>> {
        if (userId.isBlank()) return Triple(emptyList(), emptyMap(), emptyList())
        val file = userFile(userId)
        if (!file.exists()) return Triple(emptyList(), emptyMap(), emptyList())
        val payload = runCatching { json.decodeFromString<ChatCachePayload>(file.readText()) }.getOrNull()
            ?: return Triple(emptyList(), emptyMap(), emptyList())
        val convs = payload.conversations.map { it.toView() }
        val msgs = payload.messagesByConv.mapValues { (_, list) -> list.map { it.toView() } }
        val moments = payload.moments.map { it.toView() }
        return Triple(convs, msgs, moments)
    }

    fun loadProfile(userId: String): Triple<String, String, String>? {
        if (userId.isBlank()) return null
        val file = userFile(userId)
        if (!file.exists()) return null
        val payload = runCatching { json.decodeFromString<ChatCachePayload>(file.readText()) }.getOrNull() ?: return null
        return Triple(payload.displayName, payload.bio, payload.status)
    }

    fun loadFriends(userId: String): List<FriendView> {
        if (userId.isBlank()) return emptyList()
        val file = userFile(userId)
        if (!file.exists()) return emptyList()
        val payload = runCatching { json.decodeFromString<ChatCachePayload>(file.readText()) }.getOrNull() ?: return emptyList()
        return payload.friends.map { it.toView() }
    }

    fun loadOutbox(userId: String): List<CachedOutboxItem> {
        if (userId.isBlank()) return emptyList()
        val file = userFile(userId)
        if (!file.exists()) return emptyList()
        val payload = runCatching { json.decodeFromString<ChatCachePayload>(file.readText()) }.getOrNull()
            ?: return emptyList()
        return payload.outbox
    }

    fun save(
        userId: String,
        conversations: List<ConversationView>,
        messagesByConv: Map<String, List<MessageView>>,
        moments: List<MomentView> = emptyList(),
        outbox: List<CachedOutboxItem> = emptyList(),
        displayName: String = "",
        bio: String = "",
        status: String = "",
        friends: List<FriendView> = emptyList(),
    ) {
        if (userId.isBlank()) return
        synchronized(this) {
            runCatching {
                rootDir.mkdirs()
                val trimmedMessages = messagesByConv.mapValues { (_, list) ->
                    list.takeLast(maxMessagesPerConversation).map { it.toCached() }
                }
                val payload = ChatCachePayload(
                    displayName = displayName,
                    bio = bio,
                    status = status,
                    friends = friends.map { it.toCached() },
                    conversations = conversations.map { it.toCached() },
                    messagesByConv = trimmedMessages,
                    moments = moments.take(maxMoments).map { it.toCached() },
                    outbox = outbox,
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
    }

    fun clearUser(userId: String) {
        if (userId.isNotBlank()) runCatching { userFile(userId).delete() }
    }

    fun clearAll() {
        runCatching { rootDir.deleteRecursively() }
    }

    private fun FriendView.toCached(): CachedFriend = CachedFriend(
        id = id,
        handle = handle,
        displayName = displayName,
        bio = bio,
        status = status,
        pubBox = pubBox,
        pubSign = pubSign,
        online = online,
        lastSeenAt = lastSeenAt,
        innerCircle = innerCircle,
        avatarMediaId = avatarMediaId,
        profileKeyB64 = profileKeyB64,
    )

    private fun CachedFriend.toView(): FriendView = FriendView(
        id = id,
        handle = handle,
        displayName = displayName,
        bio = bio,
        status = status,
        pubBox = pubBox,
        pubSign = pubSign,
        online = online,
        lastSeenAt = lastSeenAt,
        innerCircle = innerCircle,
        avatarMediaId = avatarMediaId,
        profileKeyB64 = profileKeyB64,
    )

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
        deliveredAt = deliveredAt,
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
        deliveredAt = deliveredAt,
        editedAt = editedAt,
        deleted = deleted,
        reactions = reactions.map { ReactionView(it.userId, it.emoji) },
        pending = false,
        failed = false,
    )

    private fun MomentView.toCached(): CachedMoment = CachedMoment(
        id = id,
        authorId = authorId,
        authorHandle = authorHandle,
        kind = kind,
        crewId = crewId,
        audience = audience,
        text = text,
        createdAt = createdAt,
        editedAt = editedAt,
        archivedAt = archivedAt,
        expiresAt = expiresAt,
        postKeyB64 = postKeyB64,
        warmedByMe = warmedByMe,
        attachments = attachments.map { CachedMomentAttachment(it.id, it.name, it.mime, it.kind, it.size) },
        warms = warms.map { CachedMomentWarm(it.userId, it.handle, it.emoji) },
        comments = comments.map { CachedMomentComment(it.id, it.authorId, it.authorHandle, it.text) },
    )

    private fun CachedMoment.toView(): MomentView = MomentView(
        id = id,
        authorId = authorId,
        authorHandle = authorHandle,
        kind = kind,
        crewId = crewId,
        audience = audience,
        text = text,
        createdAt = createdAt,
        editedAt = editedAt,
        archivedAt = archivedAt,
        expiresAt = expiresAt,
        postKeyB64 = postKeyB64,
        warmedByMe = warmedByMe,
        attachments = attachments.map { MomentAttachmentView(it.id, it.name, it.mime, it.kind, it.size) },
        warms = warms.map { MomentWarmView(it.userId, it.handle, it.emoji) },
        comments = comments.map { MomentCommentView(it.id, it.authorId, it.authorHandle, it.text) },
    )
}
