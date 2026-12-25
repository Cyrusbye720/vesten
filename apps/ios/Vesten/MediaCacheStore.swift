import Foundation

enum MediaCacheStore {
    private static let ttl: TimeInterval = 24 * 60 * 60
    private static let maxBytes: Int64 = 64 * 1024 * 1024
    private static let maxItemBytes = 12 * 1024 * 1024

    private static var cacheDir: URL? {
        guard let base = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first else { return nil }
        let dir = base.appendingPathComponent("vesten-media-tmp", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }

    private static func fileURL(for mediaId: String) -> URL? {
        guard !mediaId.isEmpty, !mediaId.contains("/"), !mediaId.contains("..") else { return nil }
        return cacheDir?.appendingPathComponent(mediaId)
    }

    static func read(_ mediaId: String) -> Data? {
        guard let url = fileURL(for: mediaId),
              let attrs = try? FileManager.default.attributesOfItem(atPath: url.path),
              let modified = attrs[.modificationDate] as? Date else { return nil }
        if Date().timeIntervalSince(modified) > ttl {
            try? FileManager.default.removeItem(at: url)
            return nil
        }
        return try? Data(contentsOf: url)
    }

    static func write(_ mediaId: String, data: Data) {
        guard !data.isEmpty, data.count <= maxItemBytes, let url = fileURL(for: mediaId) else { return }
        try? data.write(to: url, options: .atomic)
        prune()
    }

    static func clear() {
        guard let dir = cacheDir else { return }
        try? FileManager.default.removeItem(at: dir)
    }

    private static func prune() {
        guard let dir = cacheDir,
              let files = try? FileManager.default.contentsOfDirectory(
                at: dir,
                includingPropertiesForKeys: [.contentModificationDateKey, .fileSizeKey],
                options: [.skipsHiddenFiles]
              ) else { return }
        let now = Date()
        var live: [(URL, Int64, Date)] = []
        var total: Int64 = 0
        for url in files {
            guard let values = try? url.resourceValues(forKeys: [.contentModificationDateKey, .fileSizeKey]),
                  let mod = values.contentModificationDate else { continue }
            if now.timeIntervalSince(mod) > ttl {
                try? FileManager.default.removeItem(at: url)
                continue
            }
            let size = Int64(values.fileSize ?? 0)
            total += size
            live.append((url, size, mod))
        }
        if total <= maxBytes { return }
        for item in live.sorted(by: { $0.2 < $1.2 }) {
            if total <= maxBytes { break }
            try? FileManager.default.removeItem(at: item.0)
            total -= item.1
        }
    }
}
