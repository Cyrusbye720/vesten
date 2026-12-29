import Foundation

enum ApiError: LocalizedError {
    case http(Int, String)
    case invalid

    var errorDescription: String? {
        switch self {
        case .http(_, let message): return message
        case .invalid: return "Unexpected server response."
        }
    }
}

final class VestenApi {
    private let origin = "https://vesten.tech"
    private let decoder = JSONDecoder()
    var token: String?
    var onUnauthorized: (() -> Void)?

    private func makeRequest(method: String, path: String, body: [String: Any]? = nil) throws -> URLRequest {
        guard let url = URL(string: "\(origin)/api\(path)") else { throw ApiError.invalid }
        var req = URLRequest(url: url)
        req.httpMethod = method
        req.setValue("native", forHTTPHeaderField: "X-Vesten-Client")
        req.setValue("tauri://localhost", forHTTPHeaderField: "Origin")
        req.setValue("Vesten-iOS/0.7.11", forHTTPHeaderField: "User-Agent")
        if let token { req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        if let body {
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        return req
    }

    private func sanitizeMessage(status: Int, raw: String?) -> String {
        if status >= 500 {
            return "Something went wrong on our side. Please try again."
        }
        let trimmed = (raw ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let lower = trimmed.lowercased()
        let unsafe = trimmed.isEmpty
            || trimmed.count > 180
            || trimmed.contains("\n")
            || trimmed.contains("{")
            || lower.contains("http://")
            || lower.contains("https://")
            || lower.contains("/api/")
            || lower.contains("sqlstate")
            || lower.contains("postgres")
        if !unsafe {
            return trimmed
        }
        switch status {
        case 400: return "Please check your details and try again."
        case 401: return "Please sign in again to continue."
        case 403: return "You do not have permission to do that."
        case 404: return "We could not find what you asked for."
        case 429: return "Too many attempts. Please wait a moment and try again."
        default: return "The request could not be completed. Please try again."
        }
    }

    private func fetchData(method: String, path: String, body: [String: Any]? = nil) async throws -> Data {
        let req = try makeRequest(method: method, path: path, body: body)
        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await URLSession.shared.data(for: req)
        } catch let urlError as URLError {
            if urlError.code == .timedOut {
                throw ApiError.http(0, "The request timed out. Please try again.")
            }
            throw ApiError.http(0, "Could not reach Vesten. Check your internet connection and try again.")
        } catch {
            throw ApiError.http(0, "Could not connect right now. Check your connection and try again.")
        }
        guard let http = response as? HTTPURLResponse else { throw ApiError.invalid }
        guard (200...299).contains(http.statusCode) else {
            if http.statusCode == 401 && token != nil && !path.hasPrefix("/auth/") {
                onUnauthorized?()
            }
            let rawMsg = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])
                .flatMap { $0["error"] as? [String: Any] }
                .flatMap { $0["message"] as? String }
            throw ApiError.http(http.statusCode, sanitizeMessage(status: http.statusCode, raw: rawMsg))
        }
        return data
    }

    func handleAvailable(handle: String) async throws -> HandleAvailabilityDTO {
        let enc = handle.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? handle
        return try decoder.decode(HandleAvailabilityDTO.self, from: try await fetchData(method: "GET", path: "/auth/handle-available?handle=\(enc)"))
    }

    func prelogin(handle: String) async throws -> String {
        let enc = handle.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? handle
        let data = try await fetchData(method: "GET", path: "/auth/prelogin?handle=\(enc)")
        guard let obj = try JSONSerialization.jsonObject(with: data) as? [String: Any], let salt = obj["salt"] as? String else { throw ApiError.invalid }
        return salt
    }

    func login(handle: String, authKey: String, previousIp: String? = nil) async throws -> AuthResponseDTO {
        var body: [String: Any] = ["handle": handle, "authKey": authKey]
        if let previousIp, !previousIp.isEmpty {
            body["previousIp"] = previousIp
        }
        return try decoder.decode(AuthResponseDTO.self, from: try await fetchData(method: "POST", path: "/auth/login", body: body))
    }

    func register(handle: String, authKey: String, kdfSalt: String, pubBox: String, pubSign: String, keyBackup: String, profileCt: String, profileNonce: String, selfWrappedKey: String, recoveryCodes: [[String: String]]) async throws -> AuthResponseDTO {
        let data = try await fetchData(method: "POST", path: "/auth/register", body: [
            "handle": handle, "authKey": authKey, "kdfSalt": kdfSalt, "pubBox": pubBox, "pubSign": pubSign,
            "keyBackup": keyBackup, "profile": ["ciphertext": profileCt, "nonce": profileNonce],
            "selfWrappedKey": selfWrappedKey, "recoveryCodes": recoveryCodes,
        ])
        return try decoder.decode(AuthResponseDTO.self, from: data)
    }

    func logout() async { _ = try? await fetchData(method: "POST", path: "/auth/logout", body: [:]) }
    func stepUp(authKey: String) async throws { _ = try await fetchData(method: "POST", path: "/auth/step-up", body: ["authKey": authKey]) }
    func changePassword(authKey: String, kdfSalt: String, keyBackup: String) async throws {
        _ = try await fetchData(method: "PUT", path: "/auth/password", body: ["authKey": authKey, "kdfSalt": kdfSalt, "keyBackup": keyBackup])
    }
    func regenerateRecoveryCodes(_ codes: [[String: String]]) async throws {
        _ = try await fetchData(method: "PUT", path: "/auth/recovery-codes", body: ["codes": codes])
    }
    func recoveryStart(handle: String, codeHash: String) async throws -> RecoveryStartDTO {
        try decoder.decode(RecoveryStartDTO.self, from: try await fetchData(method: "POST", path: "/auth/recovery/start", body: ["handle": handle, "codeHash": codeHash]))
    }
    func recoveryComplete(resetToken: String, authKey: String, kdfSalt: String, keyBackup: String, codes: [[String: String]]) async throws -> AuthResponseDTO {
        try decoder.decode(AuthResponseDTO.self, from: try await fetchData(method: "POST", path: "/auth/recovery/complete", body: [
            "resetToken": resetToken, "authKey": authKey, "kdfSalt": kdfSalt, "keyBackup": keyBackup, "recoveryCodes": codes,
        ]))
    }
    func sessions() async throws -> [SessionItemDTO] {
        struct Resp: Codable { let sessions: [SessionItemDTO] }
        return try decoder.decode(Resp.self, from: try await fetchData(method: "GET", path: "/auth/sessions")).sessions
    }
    func revokeSession(id: String) async throws { _ = try await fetchData(method: "DELETE", path: "/auth/sessions/\(id)") }
    func revokeOtherSessions() async throws { _ = try await fetchData(method: "DELETE", path: "/auth/sessions") }
    func securityEvents() async throws -> [SecurityEventDTO] {
        struct Resp: Codable { let events: [SecurityEventDTO] }
        return try decoder.decode(Resp.self, from: try await fetchData(method: "GET", path: "/auth/events")).events
    }
    func emailStatus() async throws -> EmailStatusDTO {
        try decoder.decode(EmailStatusDTO.self, from: try await fetchData(method: "GET", path: "/email/me"))
    }
    func addEmail(address: String) async throws { _ = try await fetchData(method: "POST", path: "/email/me", body: ["address": address]) }
    func verifyEmailCode(code: String) async throws { _ = try await fetchData(method: "POST", path: "/email/me/verify", body: ["code": code]) }
    func removeEmail() async throws { _ = try await fetchData(method: "DELETE", path: "/email/me") }
    func requestEmailReset(address: String) async throws { _ = try await fetchData(method: "POST", path: "/email/reset/request", body: ["address": address]) }

    func me() async throws -> MeUserDTO {
        struct Resp: Codable { let user: MeUserDTO }
        return try decoder.decode(Resp.self, from: try await fetchData(method: "GET", path: "/me")).user
    }
    func updateProfile(ciphertext: String, nonce: String) async throws {
        _ = try await fetchData(method: "PUT", path: "/me/profile", body: ["ciphertext": ciphertext, "nonce": nonce])
    }
    func updateSettings(discoverable: Bool?, presenceVisible: Bool?, typingEnabled: Bool?) async throws {
        var body: [String: Any] = [:]
        if let discoverable { body["discoverable"] = discoverable }
        if let presenceVisible { body["presenceVisible"] = presenceVisible }
        if let typingEnabled { body["typingEnabled"] = typingEnabled }
        _ = try await fetchData(method: "PUT", path: "/me/settings", body: body)
    }
    func changeHandle(handle: String) async throws -> String {
        let data = try await fetchData(method: "PUT", path: "/me/handle", body: ["handle": handle])
        return (try JSONSerialization.jsonObject(with: data) as? [String: Any])?["handle"] as? String ?? handle
    }
    func setAvatar(mediaId: String) async throws { _ = try await fetchData(method: "PUT", path: "/me/avatar", body: ["mediaId": mediaId]) }
    func removeAvatar() async throws { _ = try await fetchData(method: "DELETE", path: "/me/avatar") }
    func exportData() async throws -> String {
        String(data: try await fetchData(method: "GET", path: "/me/export"), encoding: .utf8) ?? "{}"
    }
    func deleteAccount(confirmHandle: String) async throws {
        _ = try await fetchData(method: "DELETE", path: "/me", body: ["confirmHandle": confirmHandle])
    }

    func lookupUser(handle: String) async throws -> LookupResponseDTO {
        let enc = handle.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? handle
        return try decoder.decode(LookupResponseDTO.self, from: try await fetchData(method: "GET", path: "/users/lookup?handle=\(enc)"))
    }
    func friends() async throws -> FriendsResponseDTO {
        try decoder.decode(FriendsResponseDTO.self, from: try await fetchData(method: "GET", path: "/friends"))
    }
    func sendFriendRequest(handle: String) async throws { _ = try await fetchData(method: "POST", path: "/friends/requests", body: ["handle": handle, "note": ""]) }
    func acceptRequest(id: String) async throws { _ = try await fetchData(method: "POST", path: "/friends/requests/\(id)/accept", body: [:]) }
    func declineRequest(id: String) async throws { _ = try await fetchData(method: "POST", path: "/friends/requests/\(id)/decline", body: [:]) }
    func removeFriend(id: String) async throws { _ = try await fetchData(method: "DELETE", path: "/friends/\(id)") }
    func setInnerCircle(id: String, inner: Bool) async throws { _ = try await fetchData(method: "PUT", path: "/friends/\(id)/inner", body: ["inner": inner]) }
    func shareProfileKey(friendId: String, wrappedKey: String) async throws { _ = try await fetchData(method: "PUT", path: "/friends/\(friendId)/profile-key", body: ["wrappedKey": wrappedKey]) }
    func blocks() async throws -> [BlockedUserDTO] {
        struct Resp: Codable { let blocks: [BlockedUserDTO] }
        return try decoder.decode(Resp.self, from: try await fetchData(method: "GET", path: "/blocks")).blocks
    }
    func blockUser(id: String) async throws { _ = try await fetchData(method: "POST", path: "/blocks/\(id)", body: [:]) }
    func unblockUser(id: String) async throws { _ = try await fetchData(method: "DELETE", path: "/blocks/\(id)") }

    func conversations() async throws -> [RawConversationDTO] {
        struct Resp: Codable { let conversations: [RawConversationDTO] }
        return try decoder.decode(Resp.self, from: try await fetchData(method: "GET", path: "/conversations")).conversations
    }
    func openDm(userId: String, wrappedSelf: String, wrappedOther: String, forceNew: Bool = false) async throws -> String {
        var body: [String: Any] = ["userId": userId, "wrappedSelf": wrappedSelf, "wrappedOther": wrappedOther]
        if forceNew { body["forceNew"] = true }
        let data = try await fetchData(method: "POST", path: "/conversations/dm", body: body)
        guard let id = (try JSONSerialization.jsonObject(with: data) as? [String: Any])?["id"] as? String else { throw ApiError.invalid }
        return id
    }
    func createCrew(metaCt: String, metaNonce: String, members: [[String: String]]) async throws -> String {
        let data = try await fetchData(method: "POST", path: "/crews", body: ["metaCiphertext": metaCt, "metaNonce": metaNonce, "members": members])
        guard let id = (try JSONSerialization.jsonObject(with: data) as? [String: Any])?["id"] as? String else { throw ApiError.invalid }
        return id
    }
    func updateCrewMeta(convId: String, metaCt: String, metaNonce: String) async throws {
        _ = try await fetchData(method: "PUT", path: "/crews/\(convId)/meta", body: ["metaCiphertext": metaCt, "metaNonce": metaNonce])
    }
    func addCrewMember(convId: String, userId: String, wrappedKey: String) async throws {
        _ = try await fetchData(method: "POST", path: "/crews/\(convId)/members", body: ["userId": userId, "wrappedKey": wrappedKey])
    }
    func removeCrewMember(convId: String, userId: String) async throws { _ = try await fetchData(method: "DELETE", path: "/crews/\(convId)/members/\(userId)") }
    func transferCrewOwner(convId: String, userId: String) async throws { _ = try await fetchData(method: "PUT", path: "/crews/\(convId)/members/\(userId)/role", body: [:]) }
    func leaveCrew(convId: String) async throws { _ = try await fetchData(method: "DELETE", path: "/crews/\(convId)/members/me") }
    func createCrewInvite(convId: String, wrappedKeyBlob: String) async throws -> CrewInviteCreatedDTO {
        try decoder.decode(CrewInviteCreatedDTO.self, from: try await fetchData(method: "POST", path: "/crews/\(convId)/invites", body: ["wrappedKeyBlob": wrappedKeyBlob, "maxUses": 10, "expiresHours": 168]))
    }
    func listCrewInvites(convId: String) async throws -> [CrewInviteItemDTO] {
        struct Resp: Codable { let invites: [CrewInviteItemDTO] }
        return try decoder.decode(Resp.self, from: try await fetchData(method: "GET", path: "/crews/\(convId)/invites")).invites
    }
    func revokeCrewInvite(convId: String, inviteId: String) async throws { _ = try await fetchData(method: "DELETE", path: "/crews/\(convId)/invites/\(inviteId)") }
    func previewInvite(token: String) async throws -> CrewInvitePreviewDTO {
        struct Resp: Codable { let invite: CrewInvitePreviewDTO }
        let enc = token.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? token
        return try decoder.decode(Resp.self, from: try await fetchData(method: "GET", path: "/invites/\(enc)")).invite
    }
    func joinInvite(token: String, wrappedKey: String) async throws -> String {
        let enc = token.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? token
        let data = try await fetchData(method: "POST", path: "/invites/\(enc)/join", body: ["wrappedKey": wrappedKey])
        guard let cid = (try JSONSerialization.jsonObject(with: data) as? [String: Any])?["conversationId"] as? String else { throw ApiError.invalid }
        return cid
    }

    func messages(conversationId: String, pageToken: String? = nil) async throws -> MessagesPageDTO {
        let extra = pageToken.map { "&pageToken=\($0.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? $0)" } ?? ""
        return try decoder.decode(MessagesPageDTO.self, from: try await fetchData(method: "GET", path: "/conversations/\(conversationId)/messages?limit=50\(extra)"))
    }

    @discardableResult
    func sendMessage(conversationId: String, id: String, ciphertext: String, nonce: String, replyToId: String? = nil) async throws -> RawMessageDTO? {
        var body: [String: Any] = ["id": id, "ciphertext": ciphertext, "nonce": nonce]
        if let replyToId { body["replyToId"] = replyToId }
        let data = try await fetchData(method: "POST", path: "/conversations/\(conversationId)/messages", body: body)
        struct Resp: Codable { let message: RawMessageDTO? }
        return (try? decoder.decode(Resp.self, from: data))?.message
    }

    @discardableResult
    func editMessage(id: String, ciphertext: String, nonce: String) async throws -> RawMessageDTO? {
        let data = try await fetchData(method: "PUT", path: "/messages/\(id)", body: ["ciphertext": ciphertext, "nonce": nonce])
        struct Resp: Codable { let message: RawMessageDTO? }
        return (try? decoder.decode(Resp.self, from: data))?.message
    }

    func deleteMessage(id: String) async throws { _ = try await fetchData(method: "DELETE", path: "/messages/\(id)") }
    func reactMessage(id: String, ciphertext: String, nonce: String) async throws {
        _ = try await fetchData(method: "PUT", path: "/messages/\(id)/reactions", body: ["ciphertext": ciphertext, "nonce": nonce])
    }
    func removeReaction(id: String) async throws { _ = try await fetchData(method: "DELETE", path: "/messages/\(id)/reactions") }

    @discardableResult
    func markRead(conversationId: String) async throws -> String? {
        let data = try await fetchData(method: "PUT", path: "/conversations/\(conversationId)/read", body: [:])
        struct Resp: Codable { let ok: Bool?; let readAt: String? }
        return (try? decoder.decode(Resp.self, from: data))?.readAt
    }

    @discardableResult
    func markDelivered(conversationId: String) async throws -> String? {
        let data = try await fetchData(method: "PUT", path: "/conversations/\(conversationId)/delivered", body: [:])
        struct Resp: Codable { let ok: Bool?; let deliveredAt: String? }
        return (try? decoder.decode(Resp.self, from: data))?.deliveredAt
    }

    func moments(archived: Bool = false, pageToken: String? = nil) async throws -> MomentsPageDTO {
        let arch = archived ? "&archived=1" : ""
        let extra = pageToken.map { "&pageToken=\($0.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? $0)" } ?? ""
        return try decoder.decode(MomentsPageDTO.self, from: try await fetchData(method: "GET", path: "/moments?limit=30\(arch)\(extra)"))
    }
    func createMoment(id: String, kind: String, ciphertext: String, nonce: String, audience: String, crewId: String?, ttlHours: Int?, keys: [[String: String]], mediaIds: [String]) async throws {
        var body: [String: Any] = ["id": id, "kind": kind, "ciphertext": ciphertext, "nonce": nonce, "audience": audience, "keys": keys, "mediaIds": mediaIds]
        if let crewId { body["crewId"] = crewId }
        if let ttlHours { body["ttlHours"] = ttlHours }
        _ = try await fetchData(method: "POST", path: "/moments", body: body)
    }
    func editMoment(id: String, ciphertext: String, nonce: String) async throws { _ = try await fetchData(method: "PUT", path: "/moments/\(id)", body: ["ciphertext": ciphertext, "nonce": nonce]) }
    func archiveMoment(id: String, archived: Bool) async throws { _ = try await fetchData(method: "PUT", path: "/moments/\(id)/archive", body: ["archived": archived]) }
    func deleteMoment(id: String) async throws { _ = try await fetchData(method: "DELETE", path: "/moments/\(id)") }
    func addComment(momentId: String, id: String, ciphertext: String, nonce: String) async throws {
        _ = try await fetchData(method: "POST", path: "/moments/\(momentId)/comments", body: ["id": id, "ciphertext": ciphertext, "nonce": nonce])
    }
    func deleteComment(momentId: String, commentId: String) async throws { _ = try await fetchData(method: "DELETE", path: "/moments/\(momentId)/comments/\(commentId)") }
    func warmMoment(momentId: String, ciphertext: String, nonce: String) async throws { _ = try await fetchData(method: "PUT", path: "/moments/\(momentId)/warm", body: ["ciphertext": ciphertext, "nonce": nonce]) }
    func unwarmMoment(momentId: String) async throws { _ = try await fetchData(method: "DELETE", path: "/moments/\(momentId)/warm") }

    func plans() async throws -> [RawPlanDTO] {
        struct Resp: Codable { let plans: [RawPlanDTO] }
        return try decoder.decode(Resp.self, from: try await fetchData(method: "GET", path: "/plans")).plans
    }
    func createPlan(convId: String, planId: String, msgId: String, planCt: String, planNonce: String, msgCt: String, msgNonce: String) async throws {
        _ = try await fetchData(method: "POST", path: "/conversations/\(convId)/plans", body: [
            "planId": planId, "messageId": msgId, "planCiphertext": planCt, "planNonce": planNonce, "messageCiphertext": msgCt, "messageNonce": msgNonce,
        ])
    }
    func updatePlan(id: String, ciphertext: String, nonce: String) async throws {
        _ = try await fetchData(method: "PUT", path: "/plans/\(id)", body: ["ciphertext": ciphertext, "nonce": nonce])
    }
    func rsvpPlan(planId: String, ciphertext: String, nonce: String) async throws {
        _ = try await fetchData(method: "PUT", path: "/plans/\(planId)/rsvp", body: ["ciphertext": ciphertext, "nonce": nonce])
    }

    func uploadMedia(bytes: Data, conversationId: String? = nil) async throws -> String {
        let extra = conversationId.map { "?conversationId=\($0)" } ?? ""
        guard let url = URL(string: "\(origin)/api/media\(extra)") else { throw ApiError.invalid }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("native", forHTTPHeaderField: "X-Vesten-Client")
        req.setValue("tauri://localhost", forHTTPHeaderField: "Origin")
        req.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type")
        if let token { req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        req.httpBody = bytes
        let (data, resp) = try await URLSession.shared.data(for: req)
        guard let http = resp as? HTTPURLResponse, (200...299).contains(http.statusCode),
              let id = (try JSONSerialization.jsonObject(with: data) as? [String: Any])?["id"] as? String else { throw ApiError.invalid }
        return id
    }

    func downloadMedia(mediaId: String) async throws -> Data {
        guard let url = URL(string: "\(origin)/api/media/\(mediaId)") else { throw ApiError.invalid }
        var req = URLRequest(url: url)
        req.setValue("native", forHTTPHeaderField: "X-Vesten-Client")
        if let token { req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        let (data, resp) = try await URLSession.shared.data(for: req)
        guard let http = resp as? HTTPURLResponse, http.statusCode == 200 else { throw ApiError.invalid }
        return data
    }

    func notifications() async throws -> ([NotificationDTO], Int) {
        struct Resp: Codable { let notifications: [NotificationDTO]; let unread: Int }
        let r = try decoder.decode(Resp.self, from: try await fetchData(method: "GET", path: "/notifications"))
        return (r.notifications, r.unread)
    }
    func markNotificationsRead() async throws { _ = try await fetchData(method: "POST", path: "/notifications/read", body: [:]) }
    func reportUser(targetUserId: String, reason: String, details: String = "") async throws {
        _ = try await fetchData(method: "POST", path: "/reports", body: ["targetUserId": targetUserId, "reason": reason, "details": details])
    }
    func updateConversationSettings(conversationId: String, disappearSeconds: Int) async throws {
        _ = try await fetchData(method: "PUT", path: "/conversations/\(conversationId)/settings", body: ["disappearSeconds": disappearSeconds])
    }
    func pinMessage(conversationId: String, messageId: String?) async throws {
        let payload: [String: Any] = messageId.map { ["messageId": $0] } ?? ["messageId": NSNull()]
        _ = try await fetchData(method: "PUT", path: "/conversations/\(conversationId)/pin", body: payload)
    }
    func sendTyping(conversationId: String) async throws {
        _ = try await fetchData(method: "POST", path: "/conversations/\(conversationId)/typing", body: [String: Any]())
    }
    func updateConversationPrivacy(conversationId: String, readReceiptsEnabled: Bool? = nil, typingVisible: Bool? = nil) async throws {
        var payload: [String: Any] = [:]
        if let rr = readReceiptsEnabled { payload["readReceiptsEnabled"] = rr }
        if let tv = typingVisible { payload["typingVisible"] = tv }
        _ = try await fetchData(method: "PUT", path: "/conversations/\(conversationId)/privacy", body: payload)
    }
    func listStickers() async throws -> [StickerItemDTO] {
        struct Resp: Codable { let stickers: [StickerItemDTO] }
        return try decoder.decode(Resp.self, from: try await fetchData(method: "GET", path: "/stickers")).stickers
    }
    func createSticker(mediaId: String, label: String, pack: String = "Personal") async throws -> StickerItemDTO {
        struct Resp: Codable { let sticker: StickerItemDTO }
        return try decoder.decode(Resp.self, from: try await fetchData(method: "POST", path: "/stickers", body: ["mediaId": mediaId, "label": label, "pack": pack])).sticker
    }
    func deleteSticker(id: String) async throws {
        _ = try await fetchData(method: "DELETE", path: "/stickers/\(id)")
    }
    func lookupQr(code: String) async throws -> QrLookupDTO {
        let clean = code.trimmingCharacters(in: .whitespacesAndNewlines)
        return try decoder.decode(QrLookupDTO.self, from: try await fetchData(method: "GET", path: "/auth/qr/lookup?code=\(clean)"))
    }
    func approveQr(requestId: String, sealedKeyring: String) async throws {
        _ = try await fetchData(method: "POST", path: "/auth/qr/approve", body: ["requestId": requestId, "sealedKeyring": sealedKeyring])
    }
    func latestUpdate() async throws -> UpdateInfoDTO { try decoder.decode(UpdateInfoDTO.self, from: try await fetchData(method: "GET", path: "/updates/latest")) }
    func wsTicket() async throws -> String {
        let data = try await fetchData(method: "POST", path: "/ws/ticket", body: [:])
        guard let ticket = (try JSONSerialization.jsonObject(with: data) as? [String: Any])?["ticket"] as? String else { throw ApiError.invalid }
        return ticket
    }
}
