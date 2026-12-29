import Foundation

struct CipherEnvelopeDTO: Codable {
    let ciphertext: String
    let nonce: String
}

struct SessionUserDTO: Codable {
    let id: String
    let handle: String
}

struct UserSettingsDTO: Codable {
    let discoverable: Bool
    let presenceVisible: Bool
    let typingEnabled: Bool
}

struct MeUserDTO: Codable {
    let id: String
    let handle: String
    let createdAt: String?
    let avatarMediaId: String?
    let settings: UserSettingsDTO?
    let profile: CipherEnvelopeDTO?
    let handleChangeAllowedAt: String?
    let stepUp: Bool?
}

struct AuthResponseDTO: Codable {
    let user: SessionUserDTO
    let keyBackup: String?
    let kdfSalt: String?
    let token: String?
    let clientIp: String?
}

struct HandleAvailabilityDTO: Codable {
    let available: Bool
    let reason: String?
}

struct RecoveryStartDTO: Codable {
    let resetToken: String
    let wrappedBackup: String
}

struct RawFriendDTO: Codable, Identifiable {
    let id: String
    let handle: String
    let pubBox: String
    let pubSign: String
    let innerCircle: Bool?
    let online: Bool
    let lastSeenAt: String?
    let avatarMediaId: String?
    let wrappedKey: String?
    let profile: CipherEnvelopeDTO?
    let needsMyKey: Bool
}

struct FriendRequestDTO: Codable, Identifiable {
    let requestId: String
    let id: String
    let handle: String
    let note: String?
}

struct FriendsResponseDTO: Codable {
    let friends: [RawFriendDTO]
    let incoming: [FriendRequestDTO]
    let outgoing: [FriendRequestDTO]?
}

struct LookupUserDTO: Codable {
    let id: String
    let handle: String
    let isSelf: Bool
    let isFriend: Bool
    let blockedByMe: Bool?
    let outgoingRequestId: String?
    let incomingRequestId: String?
}

struct LookupResponseDTO: Codable {
    let found: Bool
    let user: LookupUserDTO?
}

struct BlockedUserDTO: Codable, Identifiable {
    let id: String
    let handle: String
    let createdAt: String?
}

struct ConvMemberDTO: Codable, Identifiable {
    let id: String
    let handle: String
    let role: String?
    let wrappedKey: String
    let online: Bool
    let lastSeenAt: String?
    let lastReadAt: String?
    let avatarMediaId: String?
}

struct ReactionCipherDTO: Codable {
    let userId: String
    let ciphertext: String
    let nonce: String
}

struct LastMessageDTO: Codable {
    let id: String
    let senderId: String?
    let ciphertext: String?
    let nonce: String?
    let createdAt: String?
    let deleted: Bool
}

struct RawConversationDTO: Codable, Identifiable {
    let id: String
    let type: String
    let role: String?
    let wrappedKey: String
    let lastReadAt: String?
    let disappearSeconds: Int?
    let pinnedMessageId: String?
    let myReadReceiptsEnabled: Bool?
    let myTypingVisible: Bool?
    let myWallpaperMediaId: String?
    let meta: CipherEnvelopeDTO?
    let members: [ConvMemberDTO]
    let lastMessage: LastMessageDTO?
    let unread: Int
}

struct RawMessageDTO: Codable, Identifiable {
    let id: String
    let senderId: String?
    let replyToId: String?
    let ciphertext: String?
    let nonce: String?
    let createdAt: String
    let deliveredAt: String?
    let editedAt: String?
    let forwarded: Bool?
    let expiresAt: String?
    let deleted: Bool
    let reactions: [ReactionCipherDTO]?
}

struct StickerItemDTO: Codable, Identifiable {
    let id: String
    let mediaId: String
    let label: String
    let pack: String
    let createdAt: String
}

struct QrLookupDTO: Codable {
    let requestId: String
    let pubBox: String
    let deviceLabel: String
    let expiresAt: String
}

struct SavedAccountDTO: Codable, Identifiable {
    var id: String { userId }
    let userId: String
    let handle: String
    let lastUsedAt: Double
}

struct MessagesPageDTO: Codable {
    let messages: [RawMessageDTO]
    let nextPageToken: String?
}

struct MomentCommentDTO: Codable, Identifiable {
    let id: String
    let authorId: String?
    let authorHandle: String
    let ciphertext: String
    let nonce: String
}

struct MomentWarmDTO: Codable {
    let userId: String
    let handle: String
    let ciphertext: String
    let nonce: String
}

struct RawMomentDTO: Codable, Identifiable {
    let id: String
    let authorId: String
    let authorHandle: String
    let authorPubBox: String?
    let authorAvatarMediaId: String?
    let kind: String
    let crewId: String?
    let ciphertext: String
    let nonce: String
    let createdAt: String?
    let editedAt: String?
    let archivedAt: String?
    let expiresAt: String?
    let wrappedKey: String
    let warmedByMe: Bool
    let comments: [MomentCommentDTO]
    let warms: [MomentWarmDTO]?
}

struct MomentsPageDTO: Codable {
    let items: [RawMomentDTO]
    let nextPageToken: String?
}

struct PlanRsvpDTO: Codable {
    let userId: String
    let ciphertext: String
    let nonce: String
}

struct RawPlanDTO: Codable, Identifiable {
    let id: String
    let conversationId: String
    let ciphertext: String
    let nonce: String
    let rsvps: [PlanRsvpDTO]
}

struct NotificationDTO: Codable, Identifiable {
    let id: String
    let type: String
    let actorId: String?
    let actorHandle: String?
    let entityId: String?
    let createdAt: String?
    let readAt: String?
}

struct SessionItemDTO: Codable, Identifiable {
    let id: String
    let ip: String?
    let userAgent: String
    let current: Bool
}

struct SecurityEventDTO: Codable, Identifiable {
    let id: String
    let type: String
    let ip: String?
}

struct EmailStatusDTO: Codable {
    let configured: Bool
    let verifiedEmail: String?
    let pendingEmail: String?
}

struct CrewInviteItemDTO: Codable, Identifiable {
    let id: String
    let maxUses: Int
    let uses: Int
}

struct CrewInviteCreatedDTO: Codable {
    let id: String
    let token: String
}

struct CrewInvitePreviewDTO: Codable {
    let id: String
    let conversationId: String
    let wrappedKeyBlob: String
    let meta: CipherEnvelopeDTO?
    let memberCount: Int
}

struct UpdateInfoDTO: Codable {
    let version: String?
    let url: String?
    let notes: String?
}

struct UserTarget: Identifiable, Hashable {
    let userId: String
    let handle: String

    var id: String {
        userId.isEmpty ? "@\(handle.lowercased())" : userId
    }
}

struct FriendView: Identifiable, Codable {
    let id: String
    let handle: String
    let displayName: String
    let bio: String
    let status: String
    let pubBox: String
    let pubSign: String
    let innerCircle: Bool
    var online: Bool
    var lastSeenAt: String?
    let avatarMediaId: String?
    let profileKeyB64: String?
}

struct ConversationMemberView: Identifiable, Hashable, Codable {
    let id: String
    let handle: String
    let role: String
    var online: Bool
    var lastSeenAt: String?
    var lastReadAt: String?
    let avatarMediaId: String?
}

struct ConversationView: Identifiable, Hashable, Codable {
    let id: String
    let type: String
    let role: String
    let keyB64: String
    let title: String
    let note: String
    let subtitle: String
    var preview: String
    var unread: Int
    var online: Bool
    var lastSeenAt: String?
    let otherUserId: String?
    var disappearSeconds: Int = 0
    var pinnedMessageId: String?
    var myReadReceiptsEnabled: Bool = true
    var myTypingVisible: Bool = true
    var myWallpaperMediaId: String?
    var members: [ConversationMemberView]

    var peerMember: ConversationMemberView? {
        guard type == "dm", let otherUserId else { return nil }
        return members.first(where: { $0.id == otherUserId })
    }

    func latestPeerReadAt(excluding myUserId: String) -> String? {
        if type == "dm" {
            return peerMember?.lastReadAt
        }
        var latestDate: Date?
        var latestRaw: String?
        for member in members where member.id != myUserId {
            guard let raw = member.lastReadAt, let parsed = DateFormatting.parseIso(raw) else { continue }
            if latestDate == nil || parsed > latestDate! {
                latestDate = parsed
                latestRaw = raw
            }
        }
        return latestRaw
    }
}

struct ReactionView: Identifiable, Equatable, Codable {
    var id: String { "\(userId)-\(emoji)" }
    let userId: String
    let emoji: String
}

enum MessageSendState: String, Equatable, Codable {
    case sending
    case sent
    case failed
}

struct MessageView: Identifiable, Equatable, Codable {
    let id: String
    let senderId: String?
    let senderHandle: String
    let replyToId: String?
    let mine: Bool
    let kind: String
    var text: String
    var mediaId: String?
    let mediaName: String?
    let mediaKind: String?
    var mediaSize: Int64? = nil
    var createdAt: String
    var deliveredAt: String? = nil
    var editedAt: String?
    var deleted: Bool
    var reactions: [ReactionView]
    var sendState: MessageSendState = .sent
}

struct MomentCommentView: Identifiable {
    let id: String
    let authorId: String
    let authorHandle: String
    let text: String
}

struct MomentWarmView: Identifiable {
    var id: String { userId }
    let userId: String
    let handle: String
    let emoji: String
}

struct MomentAttachmentView: Identifiable {
    let id: String
    let name: String
    let mime: String
    let kind: String
    let size: UInt64
}

struct MomentView: Identifiable {
    let id: String
    let authorId: String
    let authorHandle: String
    let kind: String
    let crewId: String?
    let audience: String
    let text: String
    let createdAt: String?
    let editedAt: String?
    let archivedAt: String?
    let expiresAt: String?
    let postKeyB64: String
    let warmedByMe: Bool
    let attachments: [MomentAttachmentView]
    let warms: [MomentWarmView]
    let comments: [MomentCommentView]
}

struct PlanView: Identifiable {
    let id: String
    let conversationId: String
    let conversationTitle: String
    let convKeyB64: String
    let title: String
    let startsAt: String
    let location: String
    let notes: String
    let goingCount: Int
    let maybeCount: Int
    let myRsvp: String?
}

enum DateFormatting {
    private static let isoWithFractional: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()

    private static let isoPlain: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime]
        return f
    }()

    private static let timeFormatter: DateFormatter = {
        let f = DateFormatter()
        f.dateStyle = .none
        f.timeStyle = .short
        return f
    }()

    private static let dateTimeFormatter: DateFormatter = {
        let f = DateFormatter()
        f.dateFormat = "MMM d, HH:mm"
        return f
    }()

    static func isoNow() -> String {
        isoWithFractional.string(from: Date())
    }

    static func parseIso(_ raw: String?) -> Date? {
        guard let raw, !raw.isEmpty else { return nil }
        return isoWithFractional.date(from: raw) ?? isoPlain.date(from: raw)
    }

    static func relativeString(for date: Date) -> String {
        let delta = max(0, Date().timeIntervalSince(date))
        if delta < 60 { return I18n.t("presence.justNow") }
        let minutes = Int(delta / 60)
        if minutes < 60 { return "\(minutes)m" }
        let hours = Int(delta / 3600)
        if hours < 24 { return "\(hours)h" }
        let days = Int(delta / 86400)
        if days < 7 { return "\(days)d" }
        return dateTimeFormatter.string(from: date)
    }

    static func presenceText(online: Bool, lastSeenAt: String?) -> String {
        if online { return I18n.t("presence.online") }
        if let date = parseIso(lastSeenAt) {
            return I18n.tf("presence.lastSeen", relativeString(for: date))
        }
        return I18n.t("presence.offline")
    }

    static func shortTimeOrDate(_ date: Date) -> String {
        if Calendar.current.isDateInToday(date) {
            return timeFormatter.string(from: date)
        }
        return dateTimeFormatter.string(from: date)
    }

    static func isDelivered(for message: MessageView) -> Bool {
        guard message.mine, !message.deleted, message.sendState == .sent else { return false }
        return !(message.deliveredAt ?? "").isEmpty
    }

    static func seenLabel(for message: MessageView, in conversation: ConversationView, myUserId: String) -> String? {
        guard message.mine, !message.deleted, message.sendState == .sent else { return nil }
        guard let rawRead = conversation.latestPeerReadAt(excluding: myUserId),
              let readDate = parseIso(rawRead),
              let msgDate = parseIso(message.createdAt) else { return nil }
        guard readDate.timeIntervalSince(msgDate) >= -2 else { return nil }
        return I18n.tf("chat.seen", shortTimeOrDate(readDate))
    }

    static func expiresLabel(_ iso: String?) -> String? {
        guard let date = parseIso(iso) else { return nil }
        let remaining = date.timeIntervalSince(Date())
        if remaining <= 0 { return nil }
        let minutes = Int(remaining / 60)
        if minutes < 60 { return I18n.tf("ember.expires", "\(max(1, minutes))m") }
        let hours = Int(remaining / 3600)
        return I18n.tf("ember.expires", "\(hours)h")
    }
}
