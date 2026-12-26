import Foundation

struct ChatDiskSnapshot: Codable {
    var displayName: String?
    var bio: String?
    var statusText: String?
    var friends: [FriendView]?
    let conversations: [ConversationView]
    let messagesByConversation: [String: [MessageView]]
}

enum ChatCacheStore {
    private static let maxMessagesPerConversation = 150

    private static func cacheDirectory(for userId: String) -> URL? {
        guard !userId.isEmpty,
              let root = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first else {
            return nil
        }
        let safeId = userId.replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "..", with: "_")
        return root.appendingPathComponent("vesten-chat-cache", isDirectory: true)
            .appendingPathComponent(safeId, isDirectory: true)
    }

    private static func snapshotURL(for userId: String) -> URL? {
        cacheDirectory(for: userId)?.appendingPathComponent("snapshot.json")
    }

    static func load(userId: String) -> ChatDiskSnapshot? {
        guard let url = snapshotURL(for: userId),
              let data = try? Data(contentsOf: url) else {
            return nil
        }
        return try? JSONDecoder().decode(ChatDiskSnapshot.self, from: data)
    }

    static func save(
        userId: String,
        displayName: String = "",
        bio: String = "",
        statusText: String = "",
        friends: [FriendView] = [],
        conversations: [ConversationView],
        messagesCache: [String: [MessageView]]
    ) {
        guard let dir = cacheDirectory(for: userId),
              let url = snapshotURL(for: userId) else {
            return
        }
        var trimmed: [String: [MessageView]] = [:]
        for (convId, list) in messagesCache {
            if list.count > maxMessagesPerConversation {
                trimmed[convId] = Array(list.suffix(maxMessagesPerConversation))
            } else {
                trimmed[convId] = list
            }
        }
        let snapshot = ChatDiskSnapshot(
            displayName: displayName,
            bio: bio,
            statusText: statusText,
            friends: friends,
            conversations: conversations,
            messagesByConversation: trimmed
        )
        guard let data = try? JSONEncoder().encode(snapshot) else { return }
        let fm = FileManager.default
        if !fm.fileExists(atPath: dir.path) {
            try? fm.createDirectory(at: dir, withIntermediateDirectories: true, attributes: [
                .protectionKey: FileProtectionType.complete
            ])
        }
        try? data.write(to: url, options: [.atomic, .completeFileProtection])
    }

    static func clear(userId: String) {
        guard let dir = cacheDirectory(for: userId) else { return }
        try? FileManager.default.removeItem(at: dir)
    }

    static func clearAll() {
        guard let root = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first else {
            return
        }
        let base = root.appendingPathComponent("vesten-chat-cache", isDirectory: true)
        try? FileManager.default.removeItem(at: base)
    }
}
