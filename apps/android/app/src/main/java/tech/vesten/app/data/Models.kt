package tech.vesten.app.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
data class CipherEnvelopeDto(
    val ciphertext: String,
    val nonce: String,
)

@Serializable
data class SessionUserDto(
    val id: String,
    val handle: String,
)

@Serializable
data class UserSettingsDto(
    val discoverable: Boolean = true,
    val presenceVisible: Boolean = true,
    val typingEnabled: Boolean = true,
)

@Serializable
data class MeUserDto(
    val id: String,
    val handle: String,
    val createdAt: String = "",
    val avatarMediaId: String? = null,
    val settings: UserSettingsDto = UserSettingsDto(),
    val profile: CipherEnvelopeDto? = null,
    val handleChangeAllowedAt: String? = null,
    val stepUp: Boolean = false,
)

@Serializable
data class AuthResponseDto(
    val user: SessionUserDto,
    val keyBackup: String? = null,
    val kdfSalt: String? = null,
    val token: String? = null,
    val clientIp: String? = null,
)

@Serializable
data class HandleAvailabilityDto(
    val available: Boolean = false,
    val reason: String? = null,
)

@Serializable
data class RecoveryStartDto(
    val resetToken: String,
    val wrappedBackup: String,
    val expiresAt: String = "",
)

@Serializable
data class RawFriendDto(
    val id: String,
    val handle: String,
    val pubBox: String,
    val pubSign: String,
    val innerCircle: Boolean = false,
    val online: Boolean = false,
    val lastSeenAt: String? = null,
    val avatarMediaId: String? = null,
    val wrappedKey: String? = null,
    val profile: CipherEnvelopeDto? = null,
    val needsMyKey: Boolean = false,
)

@Serializable
data class FriendRequestDto(
    val requestId: String,
    val id: String,
    val handle: String,
    val note: String = "",
    val createdAt: String = "",
)

@Serializable
data class FriendsResponseDto(
    val friends: List<RawFriendDto> = emptyList(),
    val incoming: List<FriendRequestDto> = emptyList(),
    val outgoing: List<FriendRequestDto> = emptyList(),
)

@Serializable
data class LookupUserDto(
    val id: String,
    val handle: String,
    val isSelf: Boolean = false,
    val isFriend: Boolean = false,
    val blockedByMe: Boolean = false,
    val outgoingRequestId: String? = null,
    val incomingRequestId: String? = null,
)

@Serializable
data class LookupResponseDto(
    val found: Boolean = false,
    val user: LookupUserDto? = null,
)

@Serializable
data class BlockedUserDto(
    val id: String,
    val handle: String,
    val createdAt: String = "",
)

@Serializable
data class ConversationMemberDto(
    val id: String,
    val handle: String,
    val role: String = "member",
    val wrappedKey: String,
    val online: Boolean = false,
    val lastSeenAt: String? = null,
    val lastReadAt: String? = null,
    val avatarMediaId: String? = null,
)

@Serializable
data class LastMessageDto(
    val id: String,
    val senderId: String? = null,
    val ciphertext: String? = null,
    val nonce: String? = null,
    val createdAt: String = "",
    val deleted: Boolean = false,
)

@Serializable
data class RawConversationDto(
    val id: String,
    val type: String,
    val createdAt: String = "",
    val role: String = "member",
    val wrappedKey: String,
    val lastReadAt: String? = null,
    val disappearSeconds: Int = 0,
    val pinnedMessageId: String? = null,
    val myReadReceiptsEnabled: Boolean = true,
    val myTypingVisible: Boolean = true,
    val myWallpaperMediaId: String? = null,
    val meta: CipherEnvelopeDto? = null,
    val members: List<ConversationMemberDto> = emptyList(),
    val lastMessage: LastMessageDto? = null,
    val unread: Int = 0,
)

@Serializable
data class ReactionCipherDto(
    val userId: String,
    val ciphertext: String,
    val nonce: String,
)

@Serializable
data class RawMessageDto(
    val id: String,
    val senderId: String? = null,
    val replyToId: String? = null,
    val ciphertext: String? = null,
    val nonce: String? = null,
    val createdAt: String = "",
    val deliveredAt: String? = null,
    val editedAt: String? = null,
    val forwarded: Boolean = false,
    val expiresAt: String? = null,
    val deleted: Boolean = false,
    val reactions: List<ReactionCipherDto> = emptyList(),
)

@Serializable
data class StickerItemDto(
    val id: String,
    val mediaId: String,
    val label: String = "",
    val pack: String = "Personal",
    val createdAt: String = "",
)

@Serializable
data class QrLookupDto(
    val requestId: String,
    val pubBox: String,
    val deviceLabel: String = "Vesten Desktop",
    val expiresAt: String = "",
)

@Serializable
data class SavedAccountDto(
    val userId: String,
    val handle: String,
    val lastUsedAt: Long = 0L,
)

@Serializable
data class MessagesPageDto(
    val messages: List<RawMessageDto> = emptyList(),
    val nextPageToken: String? = null,
)

@Serializable
data class MomentCommentCipherDto(
    val id: String,
    val authorId: String,
    val authorHandle: String,
    val ciphertext: String,
    val nonce: String,
    val createdAt: String = "",
)

@Serializable
data class MomentWarmCipherDto(
    val userId: String,
    val handle: String,
    val ciphertext: String,
    val nonce: String,
)

@Serializable
data class RawMomentDto(
    val id: String,
    val authorId: String,
    val authorHandle: String,
    val authorPubBox: String,
    val authorAvatarMediaId: String? = null,
    val kind: String,
    val crewId: String? = null,
    val ciphertext: String,
    val nonce: String,
    val createdAt: String = "",
    val deliveredAt: String? = null,
    val editedAt: String? = null,
    val archivedAt: String? = null,
    val expiresAt: String? = null,
    val wrappedKey: String,
    val mediaIds: List<String> = emptyList(),
    val comments: List<MomentCommentCipherDto> = emptyList(),
    val warmedByMe: Boolean = false,
    val warms: List<MomentWarmCipherDto> = emptyList(),
)

@Serializable
data class MomentsPageDto(
    val items: List<RawMomentDto> = emptyList(),
    val nextPageToken: String? = null,
)

@Serializable
data class PlanRsvpCipherDto(
    val userId: String,
    val ciphertext: String,
    val nonce: String,
)

@Serializable
data class RawPlanDto(
    val id: String,
    val conversationId: String,
    val createdBy: String? = null,
    val messageId: String? = null,
    val ciphertext: String,
    val nonce: String,
    val createdAt: String = "",
    val updatedAt: String = "",
    val rsvps: List<PlanRsvpCipherDto> = emptyList(),
)

@Serializable
data class NotificationItemDto(
    val id: String,
    val type: String,
    val actorId: String? = null,
    val actorHandle: String? = null,
    val entityId: String? = null,
    val createdAt: String = "",
    val readAt: String? = null,
)

@Serializable
data class SessionItemDto(
    val id: String,
    val createdAt: String = "",
    val lastSeenAt: String = "",
    val expiresAt: String = "",
    val ip: String? = null,
    val userAgent: String = "",
    val current: Boolean = false,
)

@Serializable
data class SecurityEventDto(
    val id: String,
    val type: String,
    val ip: String? = null,
    val userAgent: String = "",
    val createdAt: String = "",
)

@Serializable
data class EmailStatusDto(
    val configured: Boolean = false,
    val provider: String = "none",
    val verifiedEmail: String? = null,
    val verifiedAt: String? = null,
    val resetCooldownUntil: String? = null,
    val pendingEmail: String? = null,
    val pendingExpiresAt: String? = null,
)

@Serializable
data class CrewInviteItemDto(
    val id: String,
    val maxUses: Int = 10,
    val uses: Int = 0,
    val expiresAt: String = "",
    val createdAt: String = "",
)

@Serializable
data class CrewInviteCreatedDto(
    val id: String,
    val token: String,
    val maxUses: Int = 10,
    val expiresAt: String = "",
)

@Serializable
data class CrewInvitePreviewDto(
    val id: String,
    val conversationId: String,
    val wrappedKeyBlob: String,
    val meta: CipherEnvelopeDto? = null,
    val memberCount: Int = 0,
    val expiresAt: String = "",
)

@Serializable
data class ReleaseAssetDto(
    val name: String,
    val url: String,
    val size: Long = 0,
)

@Serializable
data class ReleaseAssetsDto(
    val android: ReleaseAssetDto? = null,
    val sha256sums: ReleaseAssetDto? = null,
)

@Serializable
data class UpdateInfoDto(
    val version: String? = null,
    val url: String? = null,
    val notes: String? = null,
    val assets: ReleaseAssetsDto? = null,
    @SerialName("privateRepo") val privateRepo: Boolean? = null,
)

data class FriendView(
    val id: String,
    val handle: String,
    val displayName: String,
    val bio: String,
    val status: String,
    val pubBox: String,
    val pubSign: String,
    val online: Boolean,
    val lastSeenAt: String? = null,
    val innerCircle: Boolean,
    val avatarMediaId: String? = null,
    val profileKeyB64: String? = null,
)

data class ConversationMemberView(
    val id: String,
    val handle: String,
    val role: String,
    val online: Boolean,
    val lastSeenAt: String? = null,
    val lastReadAt: String? = null,
)

data class ConversationView(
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
    val otherUserId: String?,
    val otherLastSeenAt: String? = null,
    val peerLastReadAt: String? = null,
    val disappearSeconds: Int = 0,
    val pinnedMessageId: String? = null,
    val myReadReceiptsEnabled: Boolean = true,
    val myTypingVisible: Boolean = true,
    val myWallpaperMediaId: String? = null,
    val members: List<ConversationMemberView>,
)

data class ReactionView(
    val userId: String,
    val emoji: String,
)

data class MessageView(
    val id: String,
    val senderId: String?,
    val senderHandle: String,
    val replyToId: String?,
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
    val editedAt: String?,
    val deleted: Boolean,
    val reactions: List<ReactionView> = emptyList(),
    val pending: Boolean = false,
    val failed: Boolean = false,
)

data class WsEvent(
    val type: String,
    val conversationId: String? = null,
    val userId: String? = null,
    val readAt: String? = null,
    val deliveredAt: String? = null,
    val actorHandle: String? = null,
    val senderHandle: String? = null,
    val notifType: String? = null,
    val online: Boolean? = null,
    val lastSeenAt: String? = null,
    val message: RawMessageDto? = null,
)

data class MomentCommentView(
    val id: String,
    val authorId: String,
    val authorHandle: String,
    val text: String,
)

data class MomentWarmView(
    val userId: String,
    val handle: String,
    val emoji: String,
)

data class MomentAttachmentView(
    val id: String,
    val name: String,
    val mime: String,
    val kind: String,
    val size: Long,
)

data class MomentView(
    val id: String,
    val authorId: String,
    val authorHandle: String,
    val kind: String,
    val crewId: String?,
    val audience: String,
    val text: String,
    val createdAt: String,
    val editedAt: String?,
    val archivedAt: String?,
    val expiresAt: String?,
    val postKeyB64: String,
    val warmedByMe: Boolean,
    val attachments: List<MomentAttachmentView> = emptyList(),
    val warms: List<MomentWarmView> = emptyList(),
    val comments: List<MomentCommentView> = emptyList(),
)

data class PlanView(
    val id: String,
    val conversationId: String,
    val conversationTitle: String,
    val convKeyB64: String,
    val title: String,
    val startsAt: String,
    val location: String,
    val notes: String,
    val myRsvp: String?,
    val goingCount: Int,
    val maybeCount: Int,
    val cantCount: Int,
)
