import Foundation
import UIKit
import UserNotifications

@MainActor
final class VestenViewModel: ObservableObject {
    @Published var signedIn = false
    @Published var busy = false
    @Published var errorMessage: String?
    @Published var banner: String?
    @Published var userId = ""
    @Published var handle = ""
    @Published var displayName = ""
    @Published var bio = ""
    @Published var statusText = ""
    @Published var avatarMediaId: String?
    @Published var discoverable = true
    @Published var presenceVisible = true
    @Published var typingEnabled = true
    private var lastTypingSent: [String: Date] = [:]
    @Published var typingUsers: [String: Date] = [:]
    @Published var stepUpActive = false
    @Published var handleAvailable: Bool?
    @Published var handleReason: String?
    @Published var recoveryResetToken: String?
    @Published var recoveryWrappedBackup: String?
    @Published var recoveryHandle = ""
    @Published var recoveryCodes: [String] = []
    @Published var friends: [FriendView] = []
    @Published var incoming: [FriendRequestDTO] = []
    @Published var outgoing: [FriendRequestDTO] = []
    @Published var lookupResult: LookupUserDTO?
    @Published var blocks: [BlockedUserDTO] = []
    @Published var conversations: [ConversationView] = []
    @Published var messages: [MessageView] = []
    @Published var messagesNextToken: String?
    @Published var moments: [MomentView] = []
    @Published var momentsNextToken: String?
    @Published var archivedMoments: [MomentView] = []
    @Published var plans: [PlanView] = []
    @Published var notifications: [NotificationDTO] = []
    @Published var sessions: [SessionItemDTO] = []
    @Published var securityEvents: [SecurityEventDTO] = []
    @Published var emailStatus: EmailStatusDTO?
    @Published var emailBusy = false
    @Published var emailError: String?
    @Published var emailNotice: String?
    @Published var crewInvites: [CrewInviteItemDTO] = []
    @Published var latestInviteLink: String?
    @Published var invitePreview: CrewInvitePreviewDTO?
    @Published var invitePreviewName = ""
    @Published var invitePreviewSecret = ""
    @Published var invitePreviewToken = ""
    @Published var safetyNumbers: [String] = []
    @Published var safetyPeerHandle = ""
    @Published var mediaCache: [String: Data] = [:]
    @Published var avatarCache: [String: Data] = [:]
    @Published var unreadNotifications = 0
    @Published var unreadChats = 0
    @Published var isSyncing = false
    @Published var isConnected = true
    @Published var refreshRateSec = 2
    @Published var updateAvailable: UpdateInfoDTO?
    @Published var pinEnabled = false
    @Published var pinLocked = false
    @Published var pinError: String?
    @Published var signedOutNotice: String?

    private let api = VestenApi()
    private let decoder = JSONDecoder()
    private var ring: KeyRing?
    private var wsTask: URLSessionWebSocketTask?
    private var wsLoopTask: Task<Void, Never>?
    private var syncLoopTask: Task<Void, Never>?
    private var wsConnected = false
    private var refreshInFlight = false
    private var activeConversationId: String?
    private var messagesCache: [String: [MessageView]] = [:]
    private var pendingPhotoData: [String: Data] = [:]
    private var pendingMediaItems: [String: (data: Data, name: String, mime: String, kind: String)] = [:]
    private var hasCompletedInitialLoad = false

    init() {
        api.onUnauthorized = { [weak self] in
            Task { @MainActor in
                self?.handleSessionRevoked()
            }
        }
        let savedRefresh = UserDefaults.standard.integer(forKey: "vesten_refresh_rate_sec")
        refreshRateSec = (2...15).contains(savedRefresh) ? savedRefresh : 2
        if let token = KeychainStore.load(key: "token"),
           let rawRing = KeychainStore.load(key: "keyring") {
            let parts = rawRing.split(separator: "|").map(String.init)
            if parts.count == 5 {
                api.token = token
                ring = KeyRing(boxPublicKey: parts[0], boxPrivateKey: parts[1], signPublicKey: parts[2], signPrivateKey: parts[3], profileKey: parts[4])
                userId = KeychainStore.load(key: "user_id") ?? ""
                handle = KeychainStore.load(key: "handle") ?? ""
                if let cached = ChatCacheStore.load(userId: userId) {
                    if let name = cached.displayName, !name.isEmpty { displayName = name }
                    if let cachedBio = cached.bio { bio = cachedBio }
                    if let cachedStatus = cached.statusText { statusText = cachedStatus }
                    if let cachedFriends = cached.friends { friends = cachedFriends }
                    conversations = cached.conversations
                    messagesCache = cached.messagesByConversation
                    recomputeUnreadChats()
                }
                signedIn = true
                let hasPin = (KeychainStore.load(key: "pin_salt") != nil && KeychainStore.load(key: "pin_verifier") != nil)
                pinEnabled = hasPin
                pinLocked = hasPin
                Task { await refreshAll(); startRealtime(); startSyncLoop() }
            }
        }
        Task { await checkForUpdates() }
    }

    private func handleSessionRevoked() {
        guard signedIn, api.token != nil else { return }
        wsLoopTask?.cancel()
        syncLoopTask?.cancel()
        wsTask?.cancel(with: .goingAway, reason: nil)
        wsConnected = false
        api.token = nil
        ring = nil
        KeychainStore.delete(key: "token")
        KeychainStore.delete(key: "keyring")
        conversations = []
        messages = []
        messagesCache = [:]
        pendingPhotoData = [:]
        pendingMediaItems = [:]
        signedIn = false
        pinLocked = false
        signedOutNotice = "Your session ended because your password was changed or this device was signed out. Sign in again to continue."
    }

    func setRefreshRate(_ seconds: Int) {
        let clamped = min(15, max(2, seconds))
        refreshRateSec = clamped
        UserDefaults.standard.set(clamped, forKey: "vesten_refresh_rate_sec")
        if signedIn {
            startSyncLoop()
        }
    }

    func requestNotificationPermissionOnce() {
        guard !UserDefaults.standard.bool(forKey: "vesten_notif_prompted") else { return }
        UserDefaults.standard.set(true, forKey: "vesten_notif_prompted")
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .badge, .sound]) { _, _ in }
    }

    private func postLocalNotification(title: String, body: String) {
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.sound = .default
        let request = UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil)
        UNUserNotificationCenter.current().add(request)
    }

    func normalizedJpegData(_ data: Data, quality: CGFloat = 0.82) -> Data {
        if let image = UIImage(data: data), let jpeg = image.jpegData(compressionQuality: quality) {
            return jpeg
        }
        return data
    }

    func checkHandleAvailable(_ raw: String) async {
        let clean = raw.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: "@", with: "").lowercased()
        guard clean.count >= 3 else { handleAvailable = nil; handleReason = nil; return }
        if let res = try? await api.handleAvailable(handle: clean) {
            handleAvailable = res.available
            handleReason = res.reason
        }
    }

    private func lastLoginIpKey(for cleanHandle: String) -> String {
        "vesten_last_login_ip_\(cleanHandle.lowercased())"
    }

    private func loadLastLoginIp(for cleanHandle: String) -> String? {
        let value = UserDefaults.standard.string(forKey: lastLoginIpKey(for: cleanHandle))?
            .trimmingCharacters(in: .whitespacesAndNewlines)
        return (value?.isEmpty == false) ? value : nil
    }

    private func saveLastLoginIp(_ ip: String?, for cleanHandle: String) {
        guard let trimmed = ip?.trimmingCharacters(in: .whitespacesAndNewlines), !trimmed.isEmpty else { return }
        UserDefaults.standard.set(trimmed, forKey: lastLoginIpKey(for: cleanHandle))
    }

    private func persistChatCache() {
        guard !userId.isEmpty else { return }
        ChatCacheStore.save(
            userId: userId,
            displayName: displayName,
            bio: bio,
            statusText: statusText,
            friends: friends,
            conversations: conversations,
            messagesCache: messagesCache
        )
    }

    func signIn(handleInput: String, password: String) async {
        let clean = handleInput.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: "@", with: "").lowercased()
        guard !clean.isEmpty, !password.isEmpty else { errorMessage = I18n.t("auth.enterCreds"); return }
        busy = true; errorMessage = nil
        do {
            let salt = try await api.prelogin(handle: clean)
            let derived = try vestenDeriveMaster(password: password, saltB64: salt)
            let prevIp = loadLastLoginIp(for: clean)
            let auth = try await api.login(handle: clean, authKey: derived.authKey, previousIp: prevIp)
            guard let token = auth.token, let backup = auth.keyBackup else { throw ApiError.invalid }
            let unlocked = try vestenUnwrapKeyRing(packed: backup, wrappingKeyB64: derived.wrapKey)
            saveLastLoginIp(auth.clientIp, for: clean)
            persistSession(token: token, user: auth.user, ring: unlocked)
            if let cached = ChatCacheStore.load(userId: auth.user.id) {
                conversations = cached.conversations
                messagesCache = cached.messagesByConversation
                recomputeUnreadChats()
            }
            signedIn = true
            requestNotificationPermissionOnce()
            await refreshAll()
            startRealtime()
            startSyncLoop()
        } catch { errorMessage = error.localizedDescription }
        busy = false
    }

    func register(handleInput: String, displayNameInput: String, password: String) async {
        let clean = handleInput.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: "@", with: "").lowercased()
        guard clean.count >= 3, password.count >= 10 else { errorMessage = I18n.t("auth.registerHint"); return }
        busy = true; errorMessage = nil
        do {
            let salt = vestenNewSalt()
            let derived = try vestenDeriveMaster(password: password, saltB64: salt)
            let newRing = vestenCreateKeyRing()
            let backup = try vestenWrapKeyRing(ring: newRing, wrappingKeyB64: derived.wrapKey)
            let name = displayNameInput.isEmpty ? clean : displayNameInput
            let prof = try vestenEncryptProfile(profileKeyB64: newRing.profileKey, profile: ProfileData(displayName: name, bio: "", status: ""))
            let selfWrapped = try vestenWrapKeyFor(secretB64: newRing.profileKey, recipientPubB64: newRing.boxPublicKey)
            let kit = try vestenGenerateRecoveryKit(ring: newRing)
            let entries = kit.entries.map { ["hash": $0.hash, "wrappedBackup": $0.wrappedBackup] }
            let auth = try await api.register(
                handle: clean, authKey: derived.authKey, kdfSalt: salt, pubBox: newRing.boxPublicKey,
                pubSign: newRing.signPublicKey, keyBackup: backup, profileCt: prof.ciphertext,
                profileNonce: prof.nonce, selfWrappedKey: selfWrapped, recoveryCodes: entries
            )
            guard let token = auth.token else { throw ApiError.invalid }
            saveLastLoginIp(auth.clientIp, for: clean)
            persistSession(token: token, user: auth.user, ring: newRing)
            displayName = name; recoveryCodes = kit.codes; signedIn = true
            requestNotificationPermissionOnce()
            await refreshAll()
            startRealtime()
            startSyncLoop()
        } catch { errorMessage = error.localizedDescription }
        busy = false
    }

    func startRecovery(handleInput: String, code: String) async {
        let clean = handleInput.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: "@", with: "").lowercased()
        errorMessage = nil
        do {
            let hash = vestenHashRecoveryCode(code: code)
            let res = try await api.recoveryStart(handle: clean, codeHash: hash)
            recoveryResetToken = res.resetToken; recoveryWrappedBackup = res.wrappedBackup; recoveryHandle = clean
        } catch { errorMessage = error.localizedDescription }
    }

    func completeRecovery(code: String, newPassword: String) async {
        guard let resetToken = recoveryResetToken, let wrapped = recoveryWrappedBackup else { return }
        guard newPassword.count >= 10 else { errorMessage = I18n.t("auth.registerHint"); return }
        do {
            let recovered = try vestenRecoverKeyRing(wrappedBackup: wrapped, code: code)
            let salt = vestenNewSalt()
            let derived = try vestenDeriveMaster(password: newPassword, saltB64: salt)
            let backup = try vestenWrapKeyRing(ring: recovered, wrappingKeyB64: derived.wrapKey)
            let kit = try vestenGenerateRecoveryKit(ring: recovered)
            let auth = try await api.recoveryComplete(resetToken: resetToken, authKey: derived.authKey, kdfSalt: salt, keyBackup: backup, codes: kit.entries.map { ["hash": $0.hash, "wrappedBackup": $0.wrappedBackup] })
            guard let token = auth.token else { throw ApiError.invalid }
            persistSession(token: token, user: auth.user, ring: recovered)
            recoveryResetToken = nil; recoveryWrappedBackup = nil; recoveryCodes = kit.codes; signedIn = true
            await refreshAll(); startRealtime(); startSyncLoop()
        } catch { errorMessage = error.localizedDescription }
    }

    func requestEmailReset(address: String) async {
        try? await api.requestEmailReset(address: address.trimmingCharacters(in: .whitespaces))
    }

    func signOut() async {
        await api.logout()
        wsLoopTask?.cancel()
        wsLoopTask = nil
        syncLoopTask?.cancel()
        syncLoopTask = nil
        wsConnected = false
        wsTask?.cancel(with: .goingAway, reason: nil)
        wsTask = nil
        let previousUserId = userId
        api.token = nil; ring = nil
        activeConversationId = nil
        messagesCache = [:]
        pendingPhotoData = [:]
        pendingMediaItems = [:]
        messages = []
        conversations = []
        hasCompletedInitialLoad = false
        if !previousUserId.isEmpty {
            ChatCacheStore.clear(userId: previousUserId)
        } else {
            ChatCacheStore.clearAll()
        }
        MediaCacheStore.clear()
        ["token", "keyring", "user_id", "handle"].forEach { KeychainStore.delete(key: $0) }
        signedIn = false
    }

    func leaveActiveConversation(_ conversationId: String) {
        if activeConversationId == conversationId {
            activeConversationId = nil
        }
    }

    func recomputeUnreadChats() {
        unreadChats = conversations.reduce(0) { $0 + $1.unread }
    }

    func refreshAll() async {
        guard let currentRing = ring, !refreshInFlight else { return }
        refreshInFlight = true
        isSyncing = true
        defer {
            refreshInFlight = false
            isSyncing = false
        }
        do {
            let previousUnreadNotifs = unreadNotifications
            async let meReq = api.me()
            async let fRespReq = api.friends()
            async let rawConvsReq = api.conversations()
            async let mPageReq = api.moments()
            async let rawPlansReq = api.plans()
            async let notifsReq = api.notifications()
            let (me, fResp, rawConvs, mPage, rawPlans, notifsResult) = try await (
                meReq, fRespReq, rawConvsReq, mPageReq, rawPlansReq, notifsReq
            )
            let myProf = me.profile.flatMap { try? vestenDecryptProfile(profileKeyB64: currentRing.profileKey, envelope: CipherEnvelope(ciphertext: $0.ciphertext, nonce: $0.nonce)) }
            var friendList: [FriendView] = []
            var friendMap: [String: FriendView] = [:]
            for f in fResp.friends {
                if f.needsMyKey, let wrapped = try? vestenWrapKeyFor(secretB64: currentRing.profileKey, recipientPubB64: f.pubBox) {
                    try? await api.shareProfileKey(friendId: f.id, wrappedKey: wrapped)
                }
                var label = f.handle
                var fBio = ""
                var fStatus = ""
                var fKey: String?
                if let wk = f.wrappedKey, let prof = f.profile,
                   let unwrapped = try? vestenUnwrapKeyFor(wrappedB64: wk, pubB64: currentRing.boxPublicKey, privB64: currentRing.boxPrivateKey) {
                    fKey = unwrapped
                    if let dec = try? vestenDecryptProfile(profileKeyB64: unwrapped, envelope: CipherEnvelope(ciphertext: prof.ciphertext, nonce: prof.nonce)) {
                        if !dec.displayName.isEmpty { label = dec.displayName }
                        fBio = dec.bio
                        fStatus = dec.status
                    }
                }
                let view = FriendView(
                    id: f.id,
                    handle: f.handle,
                    displayName: label,
                    bio: fBio,
                    status: fStatus,
                    pubBox: f.pubBox,
                    pubSign: f.pubSign,
                    innerCircle: f.innerCircle ?? false,
                    online: f.online,
                    lastSeenAt: f.lastSeenAt,
                    avatarMediaId: f.avatarMediaId,
                    profileKeyB64: fKey
                )
                friendList.append(view); friendMap[f.id] = view
            }

            var convViews: [ConversationView] = []
            var convMap: [String: ConversationView] = [:]
            for c in rawConvs {
                guard let key = try? vestenUnwrapKeyFor(wrappedB64: c.wrappedKey, pubB64: currentRing.boxPublicKey, privB64: currentRing.boxPrivateKey) else { continue }
                let other = c.members.first { $0.id != me.id }
                let meta = c.meta.flatMap { try? vestenDecryptCrewMeta(convKeyB64: key, envelope: CipherEnvelope(ciphertext: $0.ciphertext, nonce: $0.nonce)) }
                let title = c.type == "crew" ? (meta?.name ?? "Crew") : (other.map { friendMap[$0.id]?.displayName ?? "@\($0.handle)" } ?? "Direct message")
                let preview: String
                if let lm = c.lastMessage {
                    if lm.deleted { preview = I18n.t("chat.messageRemoved") }
                    else if let ct = lm.ciphertext, let n = lm.nonce, let p = try? vestenDecryptMessage(convKeyB64: key, envelope: CipherEnvelope(ciphertext: ct, nonce: n)) {
                        preview = p.kind == "media" ? I18n.t("chat.sharedMedia") : p.text
                    } else { preview = I18n.t("chat.encryptedMessage") }
                } else { preview = I18n.t("chat.startConversation") }
                let memberViews = c.members.map {
                    ConversationMemberView(
                        id: $0.id,
                        handle: $0.handle,
                        role: $0.role ?? "member",
                        online: $0.online,
                        lastSeenAt: $0.lastSeenAt,
                        lastReadAt: $0.lastReadAt,
                        avatarMediaId: $0.avatarMediaId
                    )
                }
                let view = ConversationView(
                    id: c.id,
                    type: c.type,
                    role: c.role ?? "member",
                    keyB64: key,
                    title: title,
                    note: meta?.note ?? "",
                    subtitle: c.type == "crew" ? I18n.tf("chat.membersCount", c.members.count) : "@\(other?.handle ?? "")",
                    preview: preview,
                    unread: c.unread,
                    online: other?.online ?? false,
                    lastSeenAt: other?.lastSeenAt ?? other.flatMap { friendMap[$0.id]?.lastSeenAt },
                    otherUserId: other?.id,
                    disappearSeconds: c.disappearSeconds ?? 0,
                    pinnedMessageId: c.pinnedMessageId,
                    myReadReceiptsEnabled: c.myReadReceiptsEnabled ?? true,
                    myTypingVisible: c.myTypingVisible ?? true,
                    myWallpaperMediaId: c.myWallpaperMediaId,
                    members: memberViews
                )
                convViews.append(view); convMap[c.id] = view
            }

            let momentViews = decodeMoments(mPage.items, ring: currentRing)

            let planViews: [PlanView] = rawPlans.compactMap { p in
                guard let conv = convMap[p.conversationId],
                      let data = try? vestenDecryptPlan(convKeyB64: conv.keyB64, envelope: CipherEnvelope(ciphertext: p.ciphertext, nonce: p.nonce)) else { return nil }
                var going = 0; var maybe = 0; var my: String?
                for r in p.rsvps {
                    let s = try? vestenDecryptRsvp(convKeyB64: conv.keyB64, envelope: CipherEnvelope(ciphertext: r.ciphertext, nonce: r.nonce))
                    if s == "going" { going += 1 }
                    if s == "maybe" { maybe += 1 }
                    if r.userId == me.id { my = s }
                }
                return PlanView(id: p.id, conversationId: p.conversationId, conversationTitle: conv.title, convKeyB64: conv.keyB64, title: data.title, startsAt: data.startsAt, location: data.location, notes: data.notes, goingCount: going, maybeCount: maybe, myRsvp: my)
            }

            let (notifs, unreadN) = notifsResult
            userId = me.id; handle = me.handle; avatarMediaId = me.avatarMediaId
            discoverable = me.settings?.discoverable ?? true
            presenceVisible = me.settings?.presenceVisible ?? true
            typingEnabled = me.settings?.typingEnabled ?? true
            stepUpActive = me.stepUp ?? false
            displayName = (myProf?.displayName.isEmpty == false ? myProf?.displayName : nil) ?? me.handle
            bio = myProf?.bio ?? ""; statusText = myProf?.status ?? ""
            friends = friendList; incoming = fResp.incoming; outgoing = fResp.outgoing ?? []
            conversations = convViews; moments = momentViews; momentsNextToken = mPage.nextPageToken
            plans = planViews; notifications = notifs; unreadNotifications = unreadN
            recomputeUnreadChats()
            persistChatCache()

            if hasCompletedInitialLoad && unreadN > previousUnreadNotifs {
                if let latest = notifs.first {
                    postLocalNotification(title: I18n.t("app.name"), body: notificationLabel(for: latest))
                }
            }
            hasCompletedInitialLoad = true

            if let mid = me.avatarMediaId { Task { await fetchMedia(id: mid, keyB64: currentRing.profileKey, isAvatar: true, ownerId: me.id) } }
            for f in friendList where f.avatarMediaId != nil && f.profileKeyB64 != nil {
                Task { await fetchMedia(id: f.avatarMediaId!, keyB64: f.profileKeyB64!, isAvatar: true, ownerId: f.id) }
            }
            for m in momentViews {
                for a in m.attachments where a.kind == "image" {
                    Task { await fetchMedia(id: a.id, keyB64: m.postKeyB64, isAvatar: false, ownerId: a.id) }
                }
            }
        } catch {}
    }

    func notificationLabel(for item: NotificationDTO) -> String {
        let actor = item.actorHandle ?? "Someone"
        switch item.type {
        case "friend_request": return I18n.tf("activity.friendRequest", actor)
        case "friend_accept": return I18n.tf("activity.friendAccept", actor)
        case "moment": return I18n.tf("activity.moment", actor)
        case "ember": return I18n.tf("activity.ember", actor)
        case "comment": return I18n.tf("activity.comment", actor)
        case "warm": return I18n.tf("activity.warm", actor)
        case "plan": return I18n.t("activity.plan")
        default: return I18n.t("activity.generic")
        }
    }

    private func decodeMoments(_ raw: [RawMomentDTO], ring currentRing: KeyRing) -> [MomentView] {
        raw.compactMap { m in
            guard let pk = try? vestenUnwrapKeyFor(wrappedB64: m.wrappedKey, pubB64: currentRing.boxPublicKey, privB64: currentRing.boxPrivateKey),
                  let dec = try? vestenDecryptMoment(momentKeyB64: pk, envelope: CipherEnvelope(ciphertext: m.ciphertext, nonce: m.nonce)) else { return nil }
            let comments: [MomentCommentView] = m.comments.compactMap { cm in
                guard let text = try? vestenDecryptComment(momentKeyB64: pk, envelope: CipherEnvelope(ciphertext: cm.ciphertext, nonce: cm.nonce)) else { return nil }
                return MomentCommentView(id: cm.id, authorId: cm.authorId ?? "", authorHandle: cm.authorHandle, text: text)
            }
            let warms: [MomentWarmView] = (m.warms ?? []).compactMap { w in
                let e = (try? vestenDecryptWarm(momentKeyB64: pk, envelope: CipherEnvelope(ciphertext: w.ciphertext, nonce: w.nonce))) ?? "♥"
                return MomentWarmView(userId: w.userId, handle: w.handle, emoji: e)
            }
            let atts = dec.attachments.map { MomentAttachmentView(id: $0.id, name: $0.name, mime: $0.mime, kind: $0.kind, size: $0.size) }
            return MomentView(
                id: m.id,
                authorId: m.authorId,
                authorHandle: m.authorHandle,
                kind: m.kind,
                crewId: m.crewId,
                audience: dec.audience ?? "friends",
                text: dec.text,
                createdAt: m.createdAt,
                editedAt: m.editedAt,
                archivedAt: m.archivedAt,
                expiresAt: m.expiresAt,
                postKeyB64: pk,
                warmedByMe: m.warmedByMe,
                attachments: atts,
                warms: warms,
                comments: comments
            )
        }
    }

    func fetchMedia(id: String, keyB64: String, isAvatar: Bool, ownerId: String) async {
        if isAvatar && avatarCache[ownerId] != nil { return }
        if !isAvatar && mediaCache[id] != nil { return }
        if let cached = MediaCacheStore.read(id),
           let plain = try? vestenDecryptBlob(keyB64: keyB64, combined: cached) {
            if isAvatar { avatarCache[ownerId] = plain } else { mediaCache[id] = plain }
            return
        }
        if let enc = try? await api.downloadMedia(mediaId: id),
           let plain = try? vestenDecryptBlob(keyB64: keyB64, combined: enc) {
            MediaCacheStore.write(id, data: enc)
            if isAvatar { avatarCache[ownerId] = plain } else { mediaCache[id] = plain }
        }
    }

    func loadMoreMoments() async {
        guard let tok = momentsNextToken, let currentRing = ring,
              let page = try? await api.moments(archived: false, pageToken: tok) else { return }
        let existing = Set(moments.map(\.id))
        let newItems = decodeMoments(page.items, ring: currentRing).filter { !existing.contains($0.id) }
        moments.append(contentsOf: newItems)
        momentsNextToken = page.nextPageToken
        for m in newItems {
            for a in m.attachments where a.kind == "image" {
                Task { await fetchMedia(id: a.id, keyB64: m.postKeyB64, isAvatar: false, ownerId: a.id) }
            }
        }
    }

    func loadArchivedMoments() async {
        guard let currentRing = ring, let page = try? await api.moments(archived: true) else { return }
        archivedMoments = decodeMoments(page.items, ring: currentRing)
    }

    func loadAccountSecurityData() async {
        if let s = try? await api.sessions() { sessions = s }
        if let e = try? await api.securityEvents() { securityEvents = e }
        if let em = try? await api.emailStatus() { emailStatus = em }
        if let b = try? await api.blocks() { blocks = b }
    }

    private func setConversationMessages(_ convId: String, _ updated: [MessageView]) {
        messagesCache[convId] = updated
        if activeConversationId == convId {
            messages = updated
        }
        persistChatCache()
    }

    private func mergeMessages(convId: String, incoming: [MessageView]) {
        var byId: [String: MessageView] = [:]
        let current = messagesCache[convId] ?? []
        for item in current {
            byId[item.id] = item
        }
        for var item in incoming {
            if item.deliveredAt == nil, let prev = byId[item.id]?.deliveredAt {
                item.deliveredAt = prev
            }
            byId[item.id] = item
        }
        let sorted = byId.values.sorted { lhs, rhs in
            if lhs.createdAt != rhs.createdAt {
                return lhs.createdAt < rhs.createdAt
            }
            return lhs.id < rhs.id
        }
        setConversationMessages(convId, sorted)
    }

    private func mediaPreviewLabel(_ kind: String?) -> String {
        switch kind {
        case "image": return "Photo"
        case "video": return "Video"
        case "voice", "audio": return "Voice note"
        case "sticker": return "Sticker"
        default: return I18n.t("chat.sharedMedia")
        }
    }

    func ensureMediaLoaded(conv: ConversationView, mediaId: String) async {
        await fetchMedia(id: mediaId, keyB64: conv.keyB64, isAvatar: false, ownerId: mediaId)
    }

    private func applyDeliveredReceipt(convId: String, recipientId: String, deliveredAt: String) {
        guard recipientId != userId, let deliveredDate = DateFormatting.parseIso(deliveredAt) else { return }
        var list = messagesCache[convId] ?? []
        guard !list.isEmpty else { return }
        var changed = false
        for idx in list.indices {
            if list[idx].mine && !list[idx].deleted && (list[idx].deliveredAt ?? "").isEmpty,
               let msgDate = DateFormatting.parseIso(list[idx].createdAt),
               msgDate <= deliveredDate {
                list[idx].deliveredAt = deliveredAt
                changed = true
            }
        }
        if changed {
            setConversationMessages(convId, list)
        }
    }

    private func appendOrUpdateMessage(convId: String, message: MessageView) {
        var list = messagesCache[convId] ?? []
        if let idx = list.firstIndex(where: { $0.id == message.id }) {
            list[idx] = message
        } else {
            list.append(message)
        }
        setConversationMessages(convId, list)
    }

    private func updateConversationSummary(convId: String, preview: String, moveToTop: Bool, incrementUnread: Bool = false) {
        guard let idx = conversations.firstIndex(where: { $0.id == convId }) else { return }
        conversations[idx].preview = preview
        if incrementUnread {
            conversations[idx].unread += 1
        }
        if moveToTop && idx != 0 {
            let moved = conversations.remove(at: idx)
            conversations.insert(moved, at: 0)
        }
        recomputeUnreadChats()
    }

    private func updateMemberReadAt(convId: String, memberId: String, readAt: String) {
        guard let cIdx = conversations.firstIndex(where: { $0.id == convId }),
              let mIdx = conversations[cIdx].members.firstIndex(where: { $0.id == memberId }) else { return }
        conversations[cIdx].members[mIdx].lastReadAt = readAt
    }

    func openConversation(_ conv: ConversationView) async {
        let switched = activeConversationId != conv.id
        activeConversationId = conv.id
        if switched {
            messages = messagesCache[conv.id] ?? []
        }
        isSyncing = true
        defer { isSyncing = false }
        do {
            let page = try await api.messages(conversationId: conv.id)
            let decoded = decodeMessages(page.messages, conv: conv)
            mergeMessages(convId: conv.id, incoming: decoded)
            messagesNextToken = page.nextPageToken
            for m in decoded where m.mediaId != nil && (m.mediaKind == "image" || m.mediaKind == "voice" || m.mediaKind == "audio" || m.mediaKind == "sticker") {
                Task { await fetchMedia(id: m.mediaId!, keyB64: conv.keyB64, isAvatar: false, ownerId: m.mediaId!) }
            }
            if conv.unread > 0 || decoded.last?.mine == false {
                if let cIdx = conversations.firstIndex(where: { $0.id == conv.id }) {
                    conversations[cIdx].unread = 0
                    recomputeUnreadChats()
                }
                if let readAt = try? await api.markRead(conversationId: conv.id) {
                    updateMemberReadAt(convId: conv.id, memberId: userId, readAt: readAt)
                }
            }
        } catch {}
    }

    func loadOlderMessages(_ conv: ConversationView) async {
        guard let tok = messagesNextToken, let page = try? await api.messages(conversationId: conv.id, pageToken: tok) else { return }
        let decoded = decodeMessages(page.messages, conv: conv)
        var current = messagesCache[conv.id] ?? []
        let existing = Set(current.map(\.id))
        let older = decoded.filter { !existing.contains($0.id) }
        current.insert(contentsOf: older, at: 0)
        setConversationMessages(conv.id, current)
        messagesNextToken = page.nextPageToken
        for m in older where m.mediaId != nil && m.mediaKind == "image" {
            Task { await fetchMedia(id: m.mediaId!, keyB64: conv.keyB64, isAvatar: false, ownerId: m.mediaId!) }
        }
    }

    private func decodeSingleMessage(_ m: RawMessageDTO, conv: ConversationView, friendHandles: [String: String]) -> MessageView {
        let p = (!m.deleted && m.ciphertext != nil && m.nonce != nil)
            ? try? vestenDecryptMessage(convKeyB64: conv.keyB64, envelope: CipherEnvelope(ciphertext: m.ciphertext!, nonce: m.nonce!))
            : nil
        let reacts: [ReactionView] = (m.reactions ?? []).compactMap { r in
            guard let e = try? vestenDecryptReaction(convKeyB64: conv.keyB64, envelope: CipherEnvelope(ciphertext: r.ciphertext, nonce: r.nonce)) else { return nil }
            return ReactionView(userId: r.userId, emoji: e)
        }
        let sender = m.senderId == userId ? handle : (m.senderId.flatMap { friendHandles[$0] } ?? conv.members.first(where: { $0.id == m.senderId })?.handle ?? "friend")
        return MessageView(
            id: m.id,
            senderId: m.senderId,
            senderHandle: sender,
            replyToId: m.replyToId,
            mine: m.senderId == userId,
            kind: p?.kind ?? "text",
            text: m.deleted ? I18n.t("chat.messageRemoved") : (p?.text ?? I18n.t("chat.encryptedMessage")),
            mediaId: p?.mediaId,
            mediaName: p?.mediaName,
            mediaKind: p?.mediaKind,
            mediaSize: p?.mediaSize.map { Int64(clamping: $0) },
            createdAt: m.createdAt,
            deliveredAt: m.deliveredAt,
            editedAt: m.editedAt,
            deleted: m.deleted,
            reactions: reacts,
            sendState: .sent
        )
    }

    private func decodeMessages(_ raw: [RawMessageDTO], conv: ConversationView) -> [MessageView] {
        let fmap = Dictionary(friends.map { ($0.id, $0.handle) }, uniquingKeysWith: { first, _ in first })
        return raw.map { decodeSingleMessage($0, conv: conv, friendHandles: fmap) }
    }

    func sendMessage(conv: ConversationView, text: String, replyToId: String? = nil, existingId: String? = nil) async {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        let msgId = existingId ?? vestenNewId()
        let optimistic = MessageView(
            id: msgId,
            senderId: userId,
            senderHandle: handle,
            replyToId: replyToId,
            mine: true,
            kind: "text",
            text: trimmed,
            mediaId: nil,
            mediaName: nil,
            mediaKind: nil,
            createdAt: DateFormatting.isoNow(),
            editedAt: nil,
            deleted: false,
            reactions: [],
            sendState: .sending
        )
        appendOrUpdateMessage(convId: conv.id, message: optimistic)
        updateConversationSummary(convId: conv.id, preview: trimmed, moveToTop: true)
        do {
            let env = try vestenEncryptMessage(convKeyB64: conv.keyB64, text: trimmed)
            let serverMsg = try await api.sendMessage(conversationId: conv.id, id: msgId, ciphertext: env.ciphertext, nonce: env.nonce, replyToId: replyToId)
            var list = messagesCache[conv.id] ?? []
            if let idx = list.firstIndex(where: { $0.id == msgId }) {
                list[idx].sendState = .sent
                if let serverCreated = serverMsg?.createdAt {
                    list[idx].createdAt = serverCreated
                }
                if let delivered = serverMsg?.deliveredAt {
                    list[idx].deliveredAt = delivered
                }
                setConversationMessages(conv.id, list)
            }
            updateMemberReadAt(convId: conv.id, memberId: userId, readAt: serverMsg?.createdAt ?? DateFormatting.isoNow())
        } catch {
            var list = messagesCache[conv.id] ?? []
            if let idx = list.firstIndex(where: { $0.id == msgId }) {
                list[idx].sendState = .failed
                setConversationMessages(conv.id, list)
            }
            errorMessage = error.localizedDescription
        }
    }

    func sendPhotoMessage(conv: ConversationView, data: Data, replyToId: String? = nil, existingId: String? = nil) async {
        let jpegData = normalizedJpegData(data)
        await sendMediaMessage(conv: conv, data: jpegData, name: "photo.jpg", mime: "image/jpeg", kind: "image", replyToId: replyToId, existingId: existingId)
    }

    func sendMediaMessage(
        conv: ConversationView,
        data: Data,
        name: String,
        mime: String,
        kind: String,
        replyToId: String? = nil,
        existingId: String? = nil
    ) async {
        let payloadData = kind == "image" ? normalizedJpegData(data) : data
        let payloadMime = kind == "image" ? "image/jpeg" : mime
        if payloadData.count > 24 * 1024 * 1024 {
            errorMessage = "Files must be 24 MB or smaller."
            return
        }
        let msgId = existingId ?? vestenNewId()
        let tempMediaId = "local-\(msgId)"
        if kind == "image" {
            pendingPhotoData[msgId] = payloadData
        }
        pendingMediaItems[msgId] = (payloadData, name, payloadMime, kind)
        mediaCache[tempMediaId] = payloadData
        let optimistic = MessageView(
            id: msgId,
            senderId: userId,
            senderHandle: handle,
            replyToId: replyToId,
            mine: true,
            kind: "media",
            text: "",
            mediaId: tempMediaId,
            mediaName: name,
            mediaKind: kind,
            mediaSize: Int64(payloadData.count),
            createdAt: DateFormatting.isoNow(),
            editedAt: nil,
            deleted: false,
            reactions: [],
            sendState: .sending
        )
        appendOrUpdateMessage(convId: conv.id, message: optimistic)
        updateConversationSummary(convId: conv.id, preview: mediaPreviewLabel(kind), moveToTop: true)
        do {
            let enc = try vestenEncryptBlob(keyB64: conv.keyB64, data: payloadData)
            let mid = try await api.uploadMedia(bytes: enc, conversationId: conv.id)
            mediaCache[mid] = payloadData
            let env = try vestenEncryptMediaMessage(convKeyB64: conv.keyB64, text: "", mediaId: mid, mediaName: name, mediaMime: payloadMime, mediaKind: kind, mediaSize: UInt64(payloadData.count))
            let serverMsg = try await api.sendMessage(conversationId: conv.id, id: msgId, ciphertext: env.ciphertext, nonce: env.nonce, replyToId: replyToId)
            var list = messagesCache[conv.id] ?? []
            if let idx = list.firstIndex(where: { $0.id == msgId }) {
                list[idx].mediaId = mid
                list[idx].sendState = .sent
                if let serverCreated = serverMsg?.createdAt {
                    list[idx].createdAt = serverCreated
                }
                setConversationMessages(conv.id, list)
            }
            mediaCache.removeValue(forKey: tempMediaId)
            pendingPhotoData.removeValue(forKey: msgId)
            pendingMediaItems.removeValue(forKey: msgId)
            updateMemberReadAt(convId: conv.id, memberId: userId, readAt: serverMsg?.createdAt ?? DateFormatting.isoNow())
        } catch {
            var list = messagesCache[conv.id] ?? []
            if let idx = list.firstIndex(where: { $0.id == msgId }) {
                list[idx].sendState = .failed
                setConversationMessages(conv.id, list)
            }
            errorMessage = error.localizedDescription
        }
    }

    func retryFailedMessage(conv: ConversationView, message: MessageView) async {
        guard message.sendState == .failed else { return }
        if message.kind == "media", let item = pendingMediaItems[message.id] {
            await sendMediaMessage(conv: conv, data: item.data, name: item.name, mime: item.mime, kind: item.kind, replyToId: message.replyToId, existingId: message.id)
        } else if message.kind == "media", let data = pendingPhotoData[message.id] {
            await sendPhotoMessage(conv: conv, data: data, replyToId: message.replyToId, existingId: message.id)
        } else {
            await sendMessage(conv: conv, text: message.text, replyToId: message.replyToId, existingId: message.id)
        }
    }

    func editMessage(conv: ConversationView, messageId: String, newText: String) async {
        let trimmed = newText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        var list = messagesCache[conv.id] ?? []
        let previous = list.first(where: { $0.id == messageId })
        if let idx = list.firstIndex(where: { $0.id == messageId }) {
            list[idx].text = trimmed
            list[idx].editedAt = DateFormatting.isoNow()
            setConversationMessages(conv.id, list)
        }
        do {
            let env = try vestenEncryptMessage(convKeyB64: conv.keyB64, text: trimmed)
            let updated = try await api.editMessage(id: messageId, ciphertext: env.ciphertext, nonce: env.nonce)
            if let editedAt = updated?.editedAt, let idx = list.firstIndex(where: { $0.id == messageId }) {
                list[idx].editedAt = editedAt
                setConversationMessages(conv.id, list)
            }
        } catch {
            if let previous, let idx = list.firstIndex(where: { $0.id == messageId }) {
                list[idx] = previous
                setConversationMessages(conv.id, list)
            }
            errorMessage = error.localizedDescription
        }
    }

    func deleteMessage(conv: ConversationView, messageId: String) async {
        var list = messagesCache[conv.id] ?? []
        let previous = list.first(where: { $0.id == messageId })
        if let idx = list.firstIndex(where: { $0.id == messageId }) {
            list[idx].deleted = true
            list[idx].text = I18n.t("chat.messageRemoved")
            list[idx].mediaId = nil
            list[idx].reactions = []
            setConversationMessages(conv.id, list)
        }
        do {
            try await api.deleteMessage(id: messageId)
        } catch {
            if let previous, let idx = list.firstIndex(where: { $0.id == messageId }) {
                list[idx] = previous
                setConversationMessages(conv.id, list)
            }
            errorMessage = error.localizedDescription
        }
    }

    func toggleReaction(conv: ConversationView, message: MessageView, emoji: String) async {
        let removing = message.reactions.contains(where: { $0.userId == userId && $0.emoji == emoji })
        var list = messagesCache[conv.id] ?? []
        let previousReactions = message.reactions
        if let idx = list.firstIndex(where: { $0.id == message.id }) {
            list[idx].reactions.removeAll(where: { $0.userId == userId })
            if !removing {
                list[idx].reactions.append(ReactionView(userId: userId, emoji: emoji))
            }
            setConversationMessages(conv.id, list)
        }
        do {
            if removing {
                try await api.removeReaction(id: message.id)
            } else {
                let env = try vestenEncryptReaction(convKeyB64: conv.keyB64, emoji: emoji)
                try await api.reactMessage(id: message.id, ciphertext: env.ciphertext, nonce: env.nonce)
            }
        } catch {
            if let idx = list.firstIndex(where: { $0.id == message.id }) {
                list[idx].reactions = previousReactions
                setConversationMessages(conv.id, list)
            }
        }
    }

    func startDm(friend: FriendView) async -> ConversationView? {
        guard let currentRing = ring else { return nil }
        if let existing = conversations.first(where: { $0.type == "dm" && $0.otherUserId == friend.id }) { return existing }
        do {
            let ck = vestenNewConversationKey()
            let ws = try vestenWrapKeyFor(secretB64: ck, recipientPubB64: currentRing.boxPublicKey)
            let wo = try vestenWrapKeyFor(secretB64: ck, recipientPubB64: friend.pubBox)
            let id = try await api.openDm(userId: friend.id, wrappedSelf: ws, wrappedOther: wo)
            await refreshAll()
            if let opened = conversations.first(where: { $0.id == id }) {
                return opened
            }
            let freshKey = vestenNewConversationKey()
            let freshWs = try vestenWrapKeyFor(secretB64: freshKey, recipientPubB64: currentRing.boxPublicKey)
            let freshWo = try vestenWrapKeyFor(secretB64: freshKey, recipientPubB64: friend.pubBox)
            let freshId = try await api.openDm(userId: friend.id, wrappedSelf: freshWs, wrappedOther: freshWo, forceNew: true)
            await refreshAll()
            return conversations.first { $0.id == freshId }
        } catch { errorMessage = error.localizedDescription; return nil }
    }

    func createCrew(name: String, note: String, memberIds: [String]) async -> ConversationView? {
        guard let currentRing = ring else { return nil }
        do {
            let ck = vestenNewConversationKey()
            let meta = try vestenEncryptCrewMeta(convKeyB64: ck, meta: DecryptedCrewMeta(name: name, note: note))
            var members: [[String: String]] = [["userId": userId, "wrappedKey": try vestenWrapKeyFor(secretB64: ck, recipientPubB64: currentRing.boxPublicKey)]]
            for f in friends where memberIds.contains(f.id) {
                members.append(["userId": f.id, "wrappedKey": try vestenWrapKeyFor(secretB64: ck, recipientPubB64: f.pubBox)])
            }
            let id = try await api.createCrew(metaCt: meta.ciphertext, metaNonce: meta.nonce, members: members)
            await refreshAll()
            return conversations.first { $0.id == id }
        } catch { errorMessage = error.localizedDescription; return nil }
    }

    func updateCrewMeta(_ conv: ConversationView, name: String, note: String) async {
        if let env = try? vestenEncryptCrewMeta(convKeyB64: conv.keyB64, meta: DecryptedCrewMeta(name: name, note: note)) {
            try? await api.updateCrewMeta(convId: conv.id, metaCt: env.ciphertext, metaNonce: env.nonce)
            await refreshAll()
        }
    }

    func addCrewMember(_ conv: ConversationView, friend: FriendView) async {
        if let wk = try? vestenWrapKeyFor(secretB64: conv.keyB64, recipientPubB64: friend.pubBox) {
            try? await api.addCrewMember(convId: conv.id, userId: friend.id, wrappedKey: wk)
            await refreshAll()
        }
    }
    func removeCrewMember(_ convId: String, userId: String) async { try? await api.removeCrewMember(convId: convId, userId: userId); await refreshAll() }
    func transferCrewOwner(_ convId: String, userId: String) async { try? await api.transferCrewOwner(convId: convId, userId: userId); await refreshAll() }
    func leaveCrew(_ convId: String) async { try? await api.leaveCrew(convId: convId); await refreshAll() }
    func loadCrewInvites(_ convId: String) async { if let list = try? await api.listCrewInvites(convId: convId) { crewInvites = list } }
    func revokeCrewInvite(_ convId: String, inviteId: String) async { try? await api.revokeCrewInvite(convId: convId, inviteId: inviteId); await loadCrewInvites(convId) }

    func createCrewInvite(_ conv: ConversationView) async {
        if let wrapped = try? vestenWrapCrewInvite(crewKeyB64: conv.keyB64),
           let created = try? await api.createCrewInvite(convId: conv.id, wrappedKeyBlob: wrapped.wrappedKeyBlob) {
            latestInviteLink = "https://vesten.tech/join/\(created.token)#\(wrapped.linkSecret)"
            await loadCrewInvites(conv.id)
        }
    }

    func previewInvite(_ raw: String) async {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        let afterJoin = trimmed.contains("/join/") ? String(trimmed.split(separator: "/").last ?? "") : trimmed
        let parts = afterJoin.split(separator: "#").map(String.init)
        guard parts.count == 2 else { errorMessage = "Paste the full invite link including # key."; return }
        if let p = try? await api.previewInvite(token: parts[0]),
           let ck = try? vestenUnwrapCrewInvite(wrappedBlob: p.wrappedKeyBlob, linkSecret: parts[1]) {
            invitePreview = p; invitePreviewToken = parts[0]; invitePreviewSecret = parts[1]
            invitePreviewName = p.meta.flatMap { try? vestenDecryptCrewMeta(convKeyB64: ck, envelope: CipherEnvelope(ciphertext: $0.ciphertext, nonce: $0.nonce)).name } ?? "Crew"
        } else { errorMessage = "Invalid or expired invite." }
    }

    func joinPreviewedInvite() async -> ConversationView? {
        guard let p = invitePreview, let currentRing = ring,
              let ck = try? vestenUnwrapCrewInvite(wrappedBlob: p.wrappedKeyBlob, linkSecret: invitePreviewSecret),
              let ws = try? vestenWrapKeyFor(secretB64: ck, recipientPubB64: currentRing.boxPublicKey),
              let cid = try? await api.joinInvite(token: invitePreviewToken, wrappedKey: ws) else { return nil }
        invitePreview = nil; await refreshAll()
        return conversations.first { $0.id == cid }
    }

    func createPost(kind: String, text: String, audience: String, crewId: String?, ttlHours: Int?, photos: [Data]) async {
        guard let currentRing = ring else { return }
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty || !photos.isEmpty else { return }
        do {
            let postKey = vestenNewConversationKey()
            var atts: [MomentAttachment] = []
            var mediaIds: [String] = []
            for (i, raw) in photos.prefix(4).enumerated() {
                let d = normalizedJpegData(raw)
                let enc = try vestenEncryptBlob(keyB64: postKey, data: d)
                let mid = try await api.uploadMedia(bytes: enc, conversationId: nil)
                mediaIds.append(mid)
                mediaCache[mid] = d
                atts.append(MomentAttachment(id: mid, name: "photo-\(i + 1).jpg", mime: "image/jpeg", size: UInt64(d.count), kind: "image"))
            }
            let env = try vestenEncryptMoment(momentKeyB64: postKey, content: DecryptedMomentContent(text: trimmed, attachments: atts, audience: audience, crewId: crewId))
            let recips: [FriendView] = {
                switch audience {
                case "only_me": return []
                case "inner": return friends.filter(\.innerCircle)
                case "crew":
                    let mids = Set(conversations.first { $0.id == crewId }?.members.map(\.id) ?? [])
                    return friends.filter { mids.contains($0.id) }
                default: return friends
                }
            }()
            var keys: [[String: String]] = [["userId": userId, "wrappedKey": try vestenWrapKeyFor(secretB64: postKey, recipientPubB64: currentRing.boxPublicKey)]]
            for f in recips {
                if let wk = try? vestenWrapKeyFor(secretB64: postKey, recipientPubB64: f.pubBox) { keys.append(["userId": f.id, "wrappedKey": wk]) }
            }
            try await api.createMoment(id: vestenNewId(), kind: kind, ciphertext: env.ciphertext, nonce: env.nonce, audience: audience, crewId: crewId, ttlHours: ttlHours, keys: keys, mediaIds: mediaIds)
            await refreshAll()
        } catch { errorMessage = error.localizedDescription }
    }

    func editMoment(_ m: MomentView, newText: String) async {
        let atts = m.attachments.map { MomentAttachment(id: $0.id, name: $0.name, mime: $0.mime, size: $0.size, kind: $0.kind) }
        if let env = try? vestenEncryptMoment(momentKeyB64: m.postKeyB64, content: DecryptedMomentContent(text: newText, attachments: atts, audience: m.audience, crewId: m.crewId)) {
            try? await api.editMoment(id: m.id, ciphertext: env.ciphertext, nonce: env.nonce)
            await refreshAll()
        }
    }
    func archiveMoment(id: String, archived: Bool) async { try? await api.archiveMoment(id: id, archived: archived); await refreshAll(); await loadArchivedMoments() }
    func deleteMoment(id: String) async { try? await api.deleteMoment(id: id); await refreshAll(); await loadArchivedMoments() }
    func deleteComment(momentId: String, commentId: String) async { try? await api.deleteComment(momentId: momentId, commentId: commentId); await refreshAll() }

    func toggleWarm(_ moment: MomentView) async {
        if moment.warmedByMe { try? await api.unwarmMoment(momentId: moment.id) }
        else if let env = try? vestenEncryptWarm(momentKeyB64: moment.postKeyB64, emoji: "♥") {
            try? await api.warmMoment(momentId: moment.id, ciphertext: env.ciphertext, nonce: env.nonce)
        }
        await refreshAll()
    }

    func addComment(_ moment: MomentView, text: String) async {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, let env = try? vestenEncryptComment(momentKeyB64: moment.postKeyB64, text: trimmed) else { return }
        try? await api.addComment(momentId: moment.id, id: vestenNewId(), ciphertext: env.ciphertext, nonce: env.nonce)
        await refreshAll()
    }

    func createPlan(_ conv: ConversationView, title: String, startsAtIso: String, location: String, notes: String) async {
        if let pEnv = try? vestenEncryptPlan(convKeyB64: conv.keyB64, plan: DecryptedPlan(title: title, startsAt: startsAtIso, location: location, notes: notes)),
           let mEnv = try? vestenEncryptMessage(convKeyB64: conv.keyB64, text: "Plan: \(title)") {
            try? await api.createPlan(convId: conv.id, planId: vestenNewId(), msgId: vestenNewId(), planCt: pEnv.ciphertext, planNonce: pEnv.nonce, msgCt: mEnv.ciphertext, msgNonce: mEnv.nonce)
            await refreshAll()
        }
    }

    func updatePlan(_ plan: PlanView, title: String, startsAtIso: String, location: String, notes: String) async {
        if let env = try? vestenEncryptPlan(convKeyB64: plan.convKeyB64, plan: DecryptedPlan(title: title, startsAt: startsAtIso, location: location, notes: notes)) {
            try? await api.updatePlan(id: plan.id, ciphertext: env.ciphertext, nonce: env.nonce)
            await refreshAll()
        }
    }

    func rsvpPlan(_ plan: PlanView, status: String) async {
        if let env = try? vestenEncryptRsvp(convKeyB64: plan.convKeyB64, status: status) {
            try? await api.rsvpPlan(planId: plan.id, ciphertext: env.ciphertext, nonce: env.nonce)
            await refreshAll()
        }
    }

    func planIcs(_ plan: PlanView) -> String {
        vestenBuildPlanIcs(id: plan.id, title: plan.title, startsAtIso: plan.startsAt, location: plan.location, notes: plan.notes, conversationTitle: plan.conversationTitle)
    }

    func lookupUser(_ handleInput: String) async {
        let clean = handleInput.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: "@", with: "").lowercased()
        guard clean.count >= 2 else { lookupResult = nil; return }
        lookupResult = (try? await api.lookupUser(handle: clean))?.user
    }

    func fetchLookupUser(_ handleInput: String) async -> LookupUserDTO? {
        let clean = handleInput.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: "@", with: "").lowercased()
        guard clean.count >= 2 else { return nil }
        return (try? await api.lookupUser(handle: clean))?.user
    }

    func sendFriendRequest(_ handleInput: String) async {
        let clean = handleInput.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: "@", with: "").lowercased()
        guard !clean.isEmpty else { return }
        do { try await api.sendFriendRequest(handle: clean); await refreshAll() } catch { errorMessage = error.localizedDescription }
    }

    func acceptRequest(_ id: String) async { try? await api.acceptRequest(id: id); await refreshAll() }
    func declineRequest(_ id: String) async { try? await api.declineRequest(id: id); await refreshAll() }
    func removeFriend(_ id: String) async { try? await api.removeFriend(id: id); await refreshAll() }
    func setInnerCircle(_ id: String, inner: Bool) async { try? await api.setInnerCircle(id: id, inner: inner); await refreshAll() }
    func blockUser(_ id: String) async { try? await api.blockUser(id: id); await refreshAll(); await loadAccountSecurityData() }
    func unblockUser(_ id: String) async { try? await api.unblockUser(id: id); await loadAccountSecurityData() }

    func showSafetyNumber(_ friend: FriendView) {
        guard let currentRing = ring,
              let digits = try? vestenSafetyNumber(myBoxPub: currentRing.boxPublicKey, mySignPub: currentRing.signPublicKey, theirBoxPub: friend.pubBox, theirSignPub: friend.pubSign) else { return }
        safetyNumbers = digits; safetyPeerHandle = friend.handle
    }

    func saveProfile(name: String, bio: String, status: String) async {
        guard let currentRing = ring, let env = try? vestenEncryptProfile(profileKeyB64: currentRing.profileKey, profile: ProfileData(displayName: name, bio: bio, status: status)) else { return }
        try? await api.updateProfile(ciphertext: env.ciphertext, nonce: env.nonce); await refreshAll()
    }
    func uploadAvatar(_ data: Data) async {
        let jpeg = normalizedJpegData(data)
        guard let currentRing = ring, let enc = try? vestenEncryptBlob(keyB64: currentRing.profileKey, data: jpeg),
              let mid = try? await api.uploadMedia(bytes: enc, conversationId: nil) else { return }
        try? await api.setAvatar(mediaId: mid); avatarCache[userId] = jpeg; await refreshAll()
    }
    func removeAvatar() async { try? await api.removeAvatar(); avatarCache.removeValue(forKey: userId); await refreshAll() }
    func changeHandle(_ raw: String) async {
        if let updated = try? await api.changeHandle(handle: raw.trimmingCharacters(in: .whitespaces).replacingOccurrences(of: "@", with: "").lowercased()) {
            handle = updated; KeychainStore.save(updated, key: "handle"); await refreshAll()
        }
    }
    func sendTyping(conversationId: String) {
        guard typingEnabled else { return }
        if let last = lastTypingSent[conversationId], Date().timeIntervalSince(last) < 3 { return }
        lastTypingSent[conversationId] = Date()
        Task { try? await api.sendTyping(conversationId: conversationId) }
    }

    func updateSettings(discoverable: Bool?, presence: Bool?, typing: Bool?) async {
        try? await api.updateSettings(discoverable: discoverable, presenceVisible: presence, typingEnabled: typing); await refreshAll()
    }
    func stepUp(password: String) async {
        if let salt = try? await api.prelogin(handle: handle),
           let derived = try? vestenDeriveMaster(password: password, saltB64: salt),
           (try? await api.stepUp(authKey: derived.authKey)) != nil { stepUpActive = true }
    }
    func changePassword(newPassword: String) async {
        guard let currentRing = ring, newPassword.count >= 10 else { return }
        let salt = vestenNewSalt()
        if let d = try? vestenDeriveMaster(password: newPassword, saltB64: salt),
           let backup = try? vestenWrapKeyRing(ring: currentRing, wrappingKeyB64: d.wrapKey) {
            try? await api.changePassword(authKey: d.authKey, kdfSalt: salt, keyBackup: backup)
            await loadAccountSecurityData()
        }
    }
    func regenerateRecoveryCodes() async {
        guard let currentRing = ring, let kit = try? vestenGenerateRecoveryKit(ring: currentRing) else { return }
        if (try? await api.regenerateRecoveryCodes(kit.entries.map { ["hash": $0.hash, "wrappedBackup": $0.wrappedBackup] })) != nil {
            recoveryCodes = kit.codes
        }
    }
    func addEmail(_ address: String) async -> Bool {
        let trimmed = address.trimmingCharacters(in: .whitespacesAndNewlines)
        guard stepUpActive else {
            emailError = "Confirm your password in Security above before adding an email."
            emailNotice = nil
            return false
        }
        guard !trimmed.isEmpty, trimmed.contains("@"), trimmed.contains(".") else {
            emailError = "Enter a valid email address."
            emailNotice = nil
            return false
        }
        emailBusy = true
        emailError = nil
        emailNotice = nil
        defer { emailBusy = false }
        do {
            try await api.addEmail(address: trimmed)
            emailNotice = "Verification code sent. Check your inbox."
            banner = "Verification code sent."
            await loadAccountSecurityData()
            return true
        } catch {
            emailError = error.localizedDescription
            self.errorMessage = error.localizedDescription
            return false
        }
    }
    func verifyEmailCode(_ code: String) async -> Bool {
        let trimmed = code.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.count == 6, trimmed.allSatisfy(\.isNumber) else {
            emailError = "Enter the 6 digit code from your email."
            emailNotice = nil
            return false
        }
        emailBusy = true
        emailError = nil
        emailNotice = nil
        defer { emailBusy = false }
        do {
            try await api.verifyEmailCode(code: trimmed)
            emailNotice = "Email verified."
            banner = "Email verified."
            await loadAccountSecurityData()
            return true
        } catch {
            emailError = error.localizedDescription
            self.errorMessage = error.localizedDescription
            return false
        }
    }
    func removeEmail() async {
        guard stepUpActive else {
            emailError = "Confirm your password in Security above before removing your email."
            emailNotice = nil
            return
        }
        emailBusy = true
        emailError = nil
        emailNotice = nil
        defer { emailBusy = false }
        do {
            try await api.removeEmail()
            emailNotice = "Email removed."
            banner = "Email removed."
            await loadAccountSecurityData()
        } catch {
            emailError = error.localizedDescription
            self.errorMessage = error.localizedDescription
        }
    }
    func revokeSession(_ id: String) async { try? await api.revokeSession(id: id); await loadAccountSecurityData() }
    func revokeOtherSessions() async { try? await api.revokeOtherSessions(); await loadAccountSecurityData() }
    func exportAccountData() async -> String? { try? await api.exportData() }
    func deleteAccount(confirmHandle: String) async {
        if (try? await api.deleteAccount(confirmHandle: confirmHandle)) != nil { await signOut() }
    }
    func markNotificationsRead() async {
        unreadNotifications = 0
        UNUserNotificationCenter.current().removeAllDeliveredNotifications()
        try? await api.markNotificationsRead()
    }
    func reportUser(targetUserId: String, reason: String, details: String = "") async {
        do {
            try await api.reportUser(targetUserId: targetUserId, reason: reason, details: details)
            banner = "Report submitted."
        } catch {
            self.errorMessage = error.localizedDescription
        }
    }
    func updateDisappearTimer(conversationId: String, seconds: Int) async {
        do {
            try await api.updateConversationSettings(conversationId: conversationId, disappearSeconds: seconds)
            if let idx = conversations.firstIndex(where: { $0.id == conversationId }) {
                conversations[idx].disappearSeconds = seconds
            }
            banner = seconds == 0 ? "Disappearing messages turned off." : "Disappearing timer updated."
        } catch {
            self.errorMessage = error.localizedDescription
        }
    }
    func updateChatPrivacy(conversationId: String, readReceiptsEnabled: Bool? = nil, typingVisible: Bool? = nil) async {
        do {
            try await api.updateConversationPrivacy(conversationId: conversationId, readReceiptsEnabled: readReceiptsEnabled, typingVisible: typingVisible)
            if let idx = conversations.firstIndex(where: { $0.id == conversationId }) {
                if let rr = readReceiptsEnabled { conversations[idx].myReadReceiptsEnabled = rr }
                if let tv = typingVisible { conversations[idx].myTypingVisible = tv }
            }
        } catch {
            self.errorMessage = error.localizedDescription
        }
    }
    func pinMessage(conversationId: String, messageId: String?) async {
        do {
            try await api.pinMessage(conversationId: conversationId, messageId: messageId)
            if let idx = conversations.firstIndex(where: { $0.id == conversationId }) {
                conversations[idx].pinnedMessageId = messageId
            }
            banner = messageId == nil ? "Message unpinned." : "Message pinned."
        } catch {
            self.errorMessage = error.localizedDescription
        }
    }
    func approveQrCode(_ code: String) async {
        guard let currentRing = ring else { return }
        do {
            let lookup = try await api.lookupQr(code: code)
            let tempKey = vestenNewConversationKey()
            let dict: [String: String] = [
                "boxPublicKey": currentRing.boxPublicKey,
                "boxPrivateKey": currentRing.boxPrivateKey,
                "signPublicKey": currentRing.signPublicKey,
                "signPrivateKey": currentRing.signPrivateKey,
                "profileKey": currentRing.profileKey,
            ]
            let rawData = try JSONSerialization.data(withJSONObject: dict)
            let rawJson = String(data: rawData, encoding: .utf8) ?? "{}"
            let enc = try vestenEncryptText(keyB64: tempKey, plaintext: rawJson)
            let wrapped = try vestenWrapKeyFor(secretB64: tempKey, recipientPubB64: lookup.pubBox)
            let sealedObj: [String: String] = ["k": wrapped, "n": enc.nonce, "c": enc.ciphertext]
            let sealedData = try JSONSerialization.data(withJSONObject: sealedObj)
            let sealed = String(data: sealedData, encoding: .utf8) ?? ""
            try await api.approveQr(requestId: lookup.requestId, sealedKeyring: sealed)
            banner = "Linked \(lookup.deviceLabel)."
        } catch {
            self.errorMessage = error.localizedDescription
        }
    }
    func setAppPin(_ pin: String) {
        let clean = pin.trimmingCharacters(in: .whitespacesAndNewlines)
        guard (4...6).contains(clean.count), clean.allSatisfy(\.isNumber) else {
            errorMessage = "Enter a 4 to 6 digit PIN."
            return
        }
        let salt = vestenNewSalt()
        guard let derived = try? vestenDeriveMaster(password: clean, saltB64: salt) else {
            errorMessage = "Could not save PIN."
            return
        }
        KeychainStore.save(salt, key: "pin_salt")
        KeychainStore.save(derived.authKey, key: "pin_verifier")
        UserDefaults.standard.set(0, forKey: "vesten_pin_attempts")
        pinEnabled = true
        pinError = nil
        errorMessage = nil
    }

    func disableAppPin() {
        KeychainStore.delete(key: "pin_salt")
        KeychainStore.delete(key: "pin_verifier")
        UserDefaults.standard.set(0, forKey: "vesten_pin_attempts")
        pinEnabled = false
        pinLocked = false
        pinError = nil
        errorMessage = nil
    }

    func unlockWithPin(_ pin: String) {
        guard let salt = KeychainStore.load(key: "pin_salt"),
              let expected = KeychainStore.load(key: "pin_verifier") else {
            pinLocked = false
            return
        }
        let clean = pin.trimmingCharacters(in: .whitespacesAndNewlines)
        let ok = (try? vestenDeriveMaster(password: clean, saltB64: salt).authKey == expected) ?? false
        if ok {
            UserDefaults.standard.set(0, forKey: "vesten_pin_attempts")
            pinLocked = false
            pinError = nil
        } else {
            let tries = UserDefaults.standard.integer(forKey: "vesten_pin_attempts") + 1
            UserDefaults.standard.set(tries, forKey: "vesten_pin_attempts")
            if tries >= 5 {
                disableAppPin()
                Task { await signOut() }
            } else {
                pinError = "Incorrect PIN. Try again (\(5 - tries) left)."
            }
        }
    }

    func checkForUpdates() async {
        if let info = try? await api.latestUpdate(), let ver = info.version, vestenIsNewerVersion(candidate: ver, current: Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0.7.11") {
            updateAvailable = info
            let key = "vesten_last_notified_update"
            if UserDefaults.standard.string(forKey: key) != ver {
                UserDefaults.standard.set(ver, forKey: key)
                let center = UNUserNotificationCenter.current()
                let content = UNMutableNotificationContent()
                content.title = "Vesten update available"
                content.body = "Vesten v\(ver) is ready to download."
                content.sound = .default
                let req = UNNotificationRequest(identifier: "vesten-update-\(ver)", content: content, trigger: nil)
                try? await center.add(req)
            }
        }
    }

    private func persistSession(token: String, user: SessionUserDTO, ring: KeyRing) {
        api.token = token; self.ring = ring; userId = user.id; handle = user.handle
        KeychainStore.save(token, key: "token")
        KeychainStore.save(user.id, key: "user_id")
        KeychainStore.save(user.handle, key: "handle")
        KeychainStore.save("\(ring.boxPublicKey)|\(ring.boxPrivateKey)|\(ring.signPublicKey)|\(ring.signPrivateKey)|\(ring.profileKey)", key: "keyring")
    }

    private func handleRealtimeEvent(kind: String, payload: [String: Any]) async {
        switch kind {
        case "conversation:read":
            if let cid = payload["conversationId"] as? String,
               let uid = payload["userId"] as? String,
               let readAt = payload["readAt"] as? String {
                updateMemberReadAt(convId: cid, memberId: uid, readAt: readAt)
            }
        case "conversation:delivered":
            if let cid = payload["conversationId"] as? String,
               let uid = payload["userId"] as? String,
               let deliveredAt = payload["deliveredAt"] as? String {
                applyDeliveredReceipt(convId: cid, recipientId: uid, deliveredAt: deliveredAt)
            }
        case "typing":
            if let cid = payload["conversationId"] as? String {
                typingUsers[cid] = Date()
            }
        case "message:new":
            if let cid = payload["conversationId"] as? String,
               let msgObj = payload["message"],
               let rawData = try? JSONSerialization.data(withJSONObject: msgObj),
               let rawMsg = try? decoder.decode(RawMessageDTO.self, from: rawData),
               let conv = conversations.first(where: { $0.id == cid }) {
                let fmap = Dictionary(friends.map { ($0.id, $0.handle) }, uniquingKeysWith: { first, _ in first })
                let decoded = decodeSingleMessage(rawMsg, conv: conv, friendHandles: fmap)
                appendOrUpdateMessage(convId: cid, message: decoded)
                if let mid = decoded.mediaId, (decoded.mediaKind == "image" || decoded.mediaKind == "voice" || decoded.mediaKind == "audio" || decoded.mediaKind == "sticker") {
                    Task { await fetchMedia(id: mid, keyB64: conv.keyB64, isAvatar: false, ownerId: mid) }
                }
                let preview = decoded.deleted ? I18n.t("chat.messageRemoved") : (decoded.kind == "media" ? mediaPreviewLabel(decoded.mediaKind) : decoded.text)
                let fromOther = decoded.senderId != userId
                let inActive = activeConversationId == cid
                updateConversationSummary(convId: cid, preview: preview, moveToTop: true, incrementUnread: fromOther && !inActive)
                if fromOther {
                    _ = try? await api.markDelivered(conversationId: cid)
                    if inActive {
                        if let readAt = try? await api.markRead(conversationId: cid) {
                            updateMemberReadAt(convId: cid, memberId: userId, readAt: readAt)
                        }
                    } else {
                        let senderLabel = conv.type == "crew" ? "\(conv.title) (@\(decoded.senderHandle))" : "@\(decoded.senderHandle)"
                        postLocalNotification(title: senderLabel, body: preview)
                    }
                }
            } else {
                await refreshAll()
            }
        case "message:edited":
            if let cid = payload["conversationId"] as? String,
               let msgObj = payload["message"],
               let rawData = try? JSONSerialization.data(withJSONObject: msgObj),
               let rawMsg = try? decoder.decode(RawMessageDTO.self, from: rawData),
               let conv = conversations.first(where: { $0.id == cid }) {
                var list = messagesCache[cid] ?? []
                if let idx = list.firstIndex(where: { $0.id == rawMsg.id }),
                   let ct = rawMsg.ciphertext, let n = rawMsg.nonce,
                   let dec = try? vestenDecryptMessage(convKeyB64: conv.keyB64, envelope: CipherEnvelope(ciphertext: ct, nonce: n)) {
                    list[idx].text = dec.text
                    list[idx].editedAt = rawMsg.editedAt
                    setConversationMessages(cid, list)
                }
            }
        case "message:deleted":
            if let cid = payload["conversationId"] as? String,
               let messageId = payload["messageId"] as? String {
                var list = messagesCache[cid] ?? []
                if let idx = list.firstIndex(where: { $0.id == messageId }) {
                    list[idx].deleted = true
                    list[idx].text = I18n.t("chat.messageRemoved")
                    list[idx].mediaId = nil
                    list[idx].reactions = []
                    setConversationMessages(cid, list)
                }
            }
        case "message:reaction":
            if let cid = payload["conversationId"] as? String,
               let messageId = payload["messageId"] as? String,
               let rObj = payload["reaction"],
               let rData = try? JSONSerialization.data(withJSONObject: rObj),
               let rDto = try? decoder.decode(ReactionCipherDTO.self, from: rData),
               let conv = conversations.first(where: { $0.id == cid }),
               let emoji = try? vestenDecryptReaction(convKeyB64: conv.keyB64, envelope: CipherEnvelope(ciphertext: rDto.ciphertext, nonce: rDto.nonce)) {
                var list = messagesCache[cid] ?? []
                if let idx = list.firstIndex(where: { $0.id == messageId }) {
                    list[idx].reactions.removeAll(where: { $0.userId == rDto.userId })
                    list[idx].reactions.append(ReactionView(userId: rDto.userId, emoji: emoji))
                    setConversationMessages(cid, list)
                }
            }
        case "message:reaction:removed":
            if let cid = payload["conversationId"] as? String,
               let messageId = payload["messageId"] as? String,
               let uid = payload["userId"] as? String {
                var list = messagesCache[cid] ?? []
                if let idx = list.firstIndex(where: { $0.id == messageId }) {
                    list[idx].reactions.removeAll(where: { $0.userId == uid })
                    setConversationMessages(cid, list)
                }
            }
        default:
            if let uid = payload["userId"] as? String, let isOnline = payload["online"] as? Bool {
                let seenStamp = isOnline ? nil : DateFormatting.isoNow()
                if let fIdx = friends.firstIndex(where: { $0.id == uid }) {
                    friends[fIdx].online = isOnline
                    if let seenStamp { friends[fIdx].lastSeenAt = seenStamp }
                }
                for cIdx in conversations.indices {
                    if let mIdx = conversations[cIdx].members.firstIndex(where: { $0.id == uid }) {
                        conversations[cIdx].members[mIdx].online = isOnline
                        if let seenStamp { conversations[cIdx].members[mIdx].lastSeenAt = seenStamp }
                    }
                    if conversations[cIdx].type == "dm" && conversations[cIdx].otherUserId == uid {
                        conversations[cIdx].online = isOnline
                        if let seenStamp { conversations[cIdx].lastSeenAt = seenStamp }
                    }
                }
            } else {
                await refreshAll()
            }
        }
    }

    private func flushPendingMessages() async {
        for (cid, list) in messagesCache {
            for msg in list where msg.sendState == .failed && msg.kind == "text" && !msg.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                if let conv = conversations.first(where: { $0.id == cid }) {
                    await sendMessage(conv: conv, text: msg.text, replyToId: msg.replyToId, existingId: msg.id)
                }
            }
        }
    }

    private func startSyncLoop() {
        syncLoopTask?.cancel()
        syncLoopTask = Task { [weak self] in
            while let self, self.signedIn && !Task.isCancelled {
                let baseSec = UInt64(min(15, max(2, self.refreshRateSec)))
                let waitSec = self.wsConnected ? max(baseSec * 6, 18) : baseSec
                try? await Task.sleep(nanoseconds: waitSec * 1_000_000_000)
                if Task.isCancelled || !self.signedIn { break }
                await self.refreshAll()
            }
        }
    }

    private func startRealtime() {
        wsLoopTask?.cancel()
        wsLoopTask = Task { [weak self] in
            guard let self else { return }
            while self.signedIn && !Task.isCancelled {
                if let ticket = try? await self.api.wsTicket(),
                   let url = URL(string: "wss://vesten.tech/ws?ticket=\(ticket)") {
                    let socket = URLSession.shared.webSocketTask(with: url)
                    self.wsTask = socket
                    socket.resume()
                    self.wsConnected = true
                    self.isConnected = true
                    Task { await self.flushPendingMessages() }
                    let pingTask = Task {
                        while !Task.isCancelled {
                            try? await Task.sleep(nanoseconds: 15_000_000_000)
                            if Task.isCancelled { break }
                            do {
                                try await socket.send(.string("{\"type\":\"ping\"}"))
                            } catch {
                                break
                            }
                        }
                    }
                    while self.signedIn && !Task.isCancelled {
                        guard let msg = try? await socket.receive() else { break }
                        if case .string(let text) = msg,
                           let data = text.data(using: .utf8),
                           let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                           let kind = obj["type"] as? String, kind != "pong" {
                            await self.handleRealtimeEvent(kind: kind, payload: obj)
                        }
                    }
                    pingTask.cancel()
                    self.wsConnected = false
                    self.isConnected = false
                }
                try? await Task.sleep(nanoseconds: 2_000_000_000)
            }
        }
    }
}
