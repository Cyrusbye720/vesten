import CoreTransferable
import PhotosUI
import SwiftUI
import UIKit
import UniformTypeIdentifiers

private struct IdentifiableURL: Identifiable {
    let id: String
    let url: URL
}

private struct PickedVideoFile: Transferable {
    let url: URL
    static var transferRepresentation: some TransferRepresentation {
        FileRepresentation(contentType: .movie) { movie in
            SentTransferredFile(movie.url)
        } importing: { received in
            let dst = FileManager.default.temporaryDirectory.appendingPathComponent("vesten_pick_\(UUID().uuidString).mp4")
            try? FileManager.default.removeItem(at: dst)
            try FileManager.default.copyItem(at: received.file, to: dst)
            return Self(url: dst)
        }
    }
}

private func writeTempMediaFile(mediaId: String, data: Data, mediaName: String?, fallbackExt: String) -> URL? {
    let safeId = mediaId.replacingOccurrences(of: ":", with: "_").replacingOccurrences(of: "/", with: "_")
    let rawExt = (mediaName as NSString?)?.pathExtension.lowercased() ?? ""
    let ext = rawExt.isEmpty ? fallbackExt : rawExt
    let url = FileManager.default.temporaryDirectory.appendingPathComponent("vesten_\(safeId).\(ext)")
    if !FileManager.default.fileExists(atPath: url.path) {
        try? data.write(to: url, options: .atomic)
    }
    return url
}

private func writeNamedTempFile(data: Data, mediaName: String?, fallbackName: String) -> URL? {
    let rawName = ((mediaName ?? fallbackName) as NSString).lastPathComponent
    let cleaned = rawName.trimmingCharacters(in: .whitespacesAndNewlines)
    let fileName = cleaned.isEmpty ? fallbackName : cleaned
    let dir = FileManager.default.temporaryDirectory.appendingPathComponent("vesten_dl_\(UUID().uuidString)", isDirectory: true)
    do {
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let url = dir.appendingPathComponent(fileName)
        try data.write(to: url, options: .atomic)
        return url
    } catch {
        return nil
    }
}

private func formatByteCount(_ bytes: Int64?) -> String {
    guard let bytes, bytes > 0 else { return "Encrypted file" }
    if bytes < 1024 { return "\(bytes) B" }
    if bytes < 1024 * 1024 { return String(format: "%.1f KB", Double(bytes) / 1024.0) }
    return String(format: "%.1f MB", Double(bytes) / (1024.0 * 1024.0))
}

private func replyPreviewText(for msg: MessageView) -> String {
    let trimmed = msg.text.trimmingCharacters(in: .whitespacesAndNewlines)
    if !trimmed.isEmpty { return String(trimmed.prefix(40)) }
    if msg.mediaId != nil {
        switch msg.mediaKind {
        case "image": return "Photo"
        case "video": return "Video"
        case "voice", "audio": return "Voice note"
        case "sticker": return "Sticker"
        default: return msg.mediaName ?? "File"
        }
    }
    return "Message"
}

private func extractMessageLinks(from text: String) -> [(url: URL, host: String)] {
    guard !text.isEmpty,
          let detector = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue) else {
        return []
    }
    let nsText = text as NSString
    let matches = detector.matches(in: text, options: [], range: NSRange(location: 0, length: nsText.length))
    var seen = Set<String>()
    var results: [(url: URL, host: String)] = []
    for match in matches {
        guard let url = match.url,
              let scheme = url.scheme?.lowercased(),
              scheme == "http" || scheme == "https" else { continue }
        let abs = url.absoluteString
        if seen.contains(abs) { continue }
        seen.insert(abs)
        let host = (url.host ?? abs).replacingOccurrences(of: "www.", with: "")
        results.append((url: url, host: host))
        if results.count >= 3 { break }
    }
    return results
}

private struct ActivityShareSheet: UIViewControllerRepresentable {
    let url: URL
    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: [url], applicationActivities: nil)
    }
    func updateUIViewController(_ uiViewController: UIActivityViewController, context: Context) {}
}

struct StarReceiptView: View {
    let sendState: MessageSendState
    let delivered: Bool
    let seen: Bool

    private static let seenBlue = Color(red: 0.36, green: 0.84, blue: 1.0)

    var body: some View {
        switch sendState {
        case .failed:
            Image(systemName: "exclamationmark.circle.fill")
                .font(.system(size: 11))
                .foregroundStyle(FrostTheme.crimson)
        case .sending:
            Image(systemName: "star")
                .font(.system(size: 9))
                .foregroundStyle(.secondary.opacity(0.7))
        case .sent:
            if seen {
                HStack(spacing: -3) {
                    Image(systemName: "star.fill").font(.system(size: 9))
                    Image(systemName: "star.fill").font(.system(size: 9))
                }
                .foregroundStyle(Self.seenBlue)
            } else if delivered {
                HStack(spacing: -3) {
                    Image(systemName: "star.fill").font(.system(size: 9))
                    Image(systemName: "star.fill").font(.system(size: 9))
                }
                .foregroundStyle(.secondary)
            } else {
                Image(systemName: "star.fill")
                    .font(.system(size: 9))
                    .foregroundStyle(.secondary.opacity(0.85))
            }
        }
    }
}

struct ChatsInboxView: View {
    @ObservedObject var vm: VestenViewModel
    let onOpenConversation: (ConversationView) -> Void
    let onOpenUser: (UserTarget) -> Void
    @ObservedObject private var i18n = I18n.shared

    var body: some View {
        List {
            if vm.conversations.isEmpty {
                if vm.isSyncing {
                    HStack {
                        Spacer()
                        ProgressView()
                        Spacer()
                    }
                } else {
                    Text(i18n.string(for: "chat.empty")).foregroundStyle(.secondary)
                }
            } else {
                ForEach(vm.conversations) { conv in
                    HStack(spacing: 12) {
                        Button {
                            if conv.type == "dm", let otherId = conv.otherUserId {
                                let peerHandle = conv.peerMember?.handle ?? ""
                                onOpenUser(UserTarget(userId: otherId, handle: peerHandle))
                            } else {
                                onOpenConversation(conv)
                            }
                        } label: {
                            AvatarView(
                                name: conv.title,
                                size: 48,
                                online: conv.online,
                                avatarData: conv.otherUserId.flatMap { vm.avatarCache[$0] }
                            )
                        }
                        .buttonStyle(.plain)

                        Button {
                            onOpenConversation(conv)
                        } label: {
                            HStack(spacing: 8) {
                                VStack(alignment: .leading, spacing: 2) {
                                    HStack(spacing: 6) {
                                        Text(conv.title)
                                            .font(.subheadline.weight(conv.unread > 0 ? .bold : .semibold))
                                            .foregroundStyle(.white)
                                        if conv.type == "dm" {
                                            Text(DateFormatting.presenceText(online: conv.online, lastSeenAt: conv.lastSeenAt))
                                                .font(.caption2)
                                                .foregroundStyle(conv.online ? FrostTheme.emerald : .secondary)
                                                .lineLimit(1)
                                        } else {
                                            Text(conv.subtitle)
                                                .font(.caption2)
                                                .foregroundStyle(.secondary)
                                                .lineLimit(1)
                                        }
                                    }
                                    Text(conv.preview)
                                        .font(.caption)
                                        .foregroundStyle(conv.unread > 0 ? .white.opacity(0.9) : .secondary)
                                        .lineLimit(1)
                                }
                                Spacer()
                                if conv.unread > 0 {
                                    Text("\(conv.unread)")
                                        .font(.caption2.bold())
                                        .foregroundStyle(.white)
                                        .padding(.horizontal, 7)
                                        .padding(.vertical, 3)
                                        .background(FrostTheme.sapphire, in: Capsule())
                                }
                            }
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                    .padding(.vertical, 2)
                }
            }
        }
        .scrollContentBackground(.hidden)
        .refreshable { await vm.refreshAll() }
    }
}

private struct SwipeToReplyRow<Content: View>: View {
    let onReply: () -> Void
    @ViewBuilder let content: () -> Content

    @State private var dragOffset: CGFloat = 0
    @State private var hapticFired = false

    private let triggerThreshold: CGFloat = 52
    private let maxOffset: CGFloat = 68

    var body: some View {
        let progress = min(1, max(0, dragOffset / triggerThreshold))
        ZStack(alignment: .leading) {
            if dragOffset > 4 {
                ZStack {
                    Circle()
                        .fill(progress >= 1 ? FrostTheme.sapphire : FrostTheme.elevated)
                        .frame(width: 30, height: 30)
                    Image(systemName: "arrowshape.turn.up.left.fill")
                        .font(.caption.bold())
                        .foregroundStyle(progress >= 1 ? .white : FrostTheme.sapphireSoft)
                }
                .scaleEffect(0.75 + 0.25 * progress)
                .opacity(Double(progress))
                .padding(.leading, 4)
            }

            content()
                .offset(x: dragOffset)
        }
        .simultaneousGesture(
            DragGesture(minimumDistance: 20, coordinateSpace: .local)
                .onChanged { value in
                    let dx = value.translation.width
                    let dy = value.translation.height
                    guard dx > 0 && dx > abs(dy) * 1.35 else { return }
                    let clamped = min(maxOffset, dx * 0.85)
                    dragOffset = clamped
                    if clamped >= triggerThreshold && !hapticFired {
                        hapticFired = true
                        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                    }
                }
                .onEnded { _ in
                    let shouldReply = dragOffset >= triggerThreshold
                    withAnimation(.spring(response: 0.28, dampingFraction: 0.78)) {
                        dragOffset = 0
                    }
                    hapticFired = false
                    if shouldReply {
                        onReply()
                    }
                }
        )
    }
}

struct ChatThreadView: View {
    @ObservedObject var vm: VestenViewModel
    let conversation: ConversationView
    @ObservedObject private var i18n = I18n.shared
    @ObservedObject private var themes = ThemeManager.shared

    @State private var draft = ""
    @State private var replyTarget: MessageView?
    @State private var editTarget: MessageView?
    @State private var editText = ""
    @State private var searchQuery = ""
    @State private var searchOpen = false
    @State private var planOpen = false
    @State private var photoItem: PhotosPickerItem?
    @State private var profileTarget: UserTarget?
    @State private var showCrewInfo = false
    @State private var showChatInfo = false
    @State private var showCamera = false
    @State private var viewingPhoto: IdentifiableImageData?
    @State private var viewingVideo: IdentifiableURL?
    @State private var loadingVideoId: String?
    @State private var sharingFile: IdentifiableURL?
    @State private var loadingFileId: String?
    @StateObject private var voiceRecorder = VoiceNoteRecorder()

    private var liveConv: ConversationView {
        vm.conversations.first(where: { $0.id == conversation.id }) ?? conversation
    }

    var body: some View {
        let current = liveConv
        let chatTheme = themes.chatThemes[current.id]
        let bubbleRadius = chatTheme?.radius ?? themes.bubbleStyle.radius
        let bubbleFontSize = chatTheme?.fontSize ?? themes.bubbleStyle.fontSize
        let outBubble = Color(vestenHex: chatTheme?.outgoingHex ?? themes.bubbleStyle.outgoingHex ?? themes.activePalette.accent)
        let inBubble = Color(vestenHex: chatTheme?.incomingHex ?? themes.bubbleStyle.incomingHex ?? themes.activePalette.elevated)
        let visible = searchQuery.isEmpty ? vm.messages : vm.messages.filter { $0.text.localizedCaseInsensitiveContains(searchQuery) }
        let lastSentOutgoingId = vm.messages.last(where: { $0.mine && !$0.deleted && $0.sendState == .sent })?.id

        ZStack {
            if let bgHex = chatTheme?.bgHex {
                Color(vestenHex: bgHex).ignoresSafeArea()
            } else {
                FrostAmbientBackground(opacity: 0.42)
            }
            VStack(spacing: 0) {
                if searchOpen {
                    TextField(i18n.string(for: "chat.search"), text: $searchQuery)
                        .padding(8)
                        .background(FrostTheme.elevated, in: RoundedRectangle(cornerRadius: 10))
                        .padding(.horizontal, 12)
                        .padding(.vertical, 6)
                }

                ScrollViewReader { proxy in
                    ScrollView {
                        LazyVStack(spacing: 6) {
                            if vm.messagesNextToken != nil && searchQuery.isEmpty {
                                Button(i18n.string(for: "chat.loadOlder")) {
                                    Task { await vm.loadOlderMessages(current) }
                                }
                                .font(.caption)
                            }
                            ForEach(visible) { msg in
                                let replied = msg.replyToId.flatMap { rid in vm.messages.first { $0.id == rid } }
                                let seenText = (msg.id == lastSentOutgoingId)
                                    ? DateFormatting.seenLabel(for: msg, in: current, myUserId: vm.userId)
                                    : nil
                                SwipeToReplyRow(onReply: { replyTarget = msg }) {
                                    VStack(alignment: msg.mine ? .trailing : .leading, spacing: 2) {
                                        HStack {
                                            if msg.mine { Spacer(minLength: 48) }
                                            VStack(alignment: .leading, spacing: 4) {
                                                if !msg.mine && current.type == "crew" {
                                                    Button {
                                                        profileTarget = UserTarget(userId: msg.senderId ?? "", handle: msg.senderHandle)
                                                    } label: {
                                                        Text("@\(msg.senderHandle)")
                                                            .font(.caption2.bold())
                                                            .foregroundStyle(FrostTheme.sapphireSoft)
                                                    }
                                                    .buttonStyle(.plain)
                                                }
                                                if let replied {
                                                    Text(i18n.tf("chat.replyPrefix", replyPreviewText(for: replied)))
                                                        .font(.caption2)
                                                        .foregroundStyle(msg.mine ? .white.opacity(0.75) : .secondary)
                                                }
                                                if let mid = msg.mediaId, (msg.mediaKind == "image" || msg.mediaKind == "sticker"), let data = vm.mediaCache[mid], let img = UIImage(data: data) {
                                                    Button {
                                                        viewingPhoto = IdentifiableImageData(id: mid, data: data)
                                                    } label: {
                                                        ZStack {
                                                            Image(uiImage: img)
                                                                .resizable()
                                                                .scaledToFill()
                                                                .frame(maxWidth: 220, maxHeight: 200)
                                                                .clipped()
                                                                .clipShape(RoundedRectangle(cornerRadius: 12))
                                                            if msg.sendState == .sending {
                                                                RoundedRectangle(cornerRadius: 12)
                                                                    .fill(Color.black.opacity(0.45))
                                                                VStack(spacing: 6) {
                                                                    ProgressView().tint(.white)
                                                                    Text("Uploading...")
                                                                        .font(.caption2.weight(.semibold))
                                                                        .foregroundStyle(.white)
                                                                }
                                                            }
                                                        }
                                                    }
                                                    .buttonStyle(.plain)
                                                } else if msg.mediaId != nil && (msg.mediaKind == "image" || msg.mediaKind == "sticker") {
                                                    HStack(spacing: 8) {
                                                        ProgressView().scaleEffect(0.8)
                                                        Text(msg.sendState == .sending ? "Uploading..." : "Loading photo...")
                                                            .font(.caption)
                                                            .foregroundStyle(.secondary)
                                                    }
                                                    .padding(.vertical, 10)
                                                } else if let mid = msg.mediaId, (msg.mediaKind == "voice" || msg.mediaKind == "audio") {
                                                    if let data = vm.mediaCache[mid],
                                                       msg.sendState != .sending,
                                                       let fileURL = writeTempMediaFile(mediaId: mid, data: data, mediaName: msg.mediaName, fallbackExt: "m4a") {
                                                        VoiceNoteWaveformView(
                                                            audioURL: fileURL,
                                                            seed: msg.id,
                                                            durationSec: 0,
                                                            accent: msg.mine ? .white : FrostTheme.sapphireSoft
                                                        )
                                                    } else {
                                                        HStack(spacing: 8) {
                                                            ProgressView().scaleEffect(0.8)
                                                            Text(msg.sendState == .sending ? "Sending voice note..." : "Loading voice note...")
                                                                .font(.caption)
                                                                .foregroundStyle(msg.mine ? .white.opacity(0.85) : .secondary)
                                                        }
                                                        .padding(.vertical, 8)
                                                        .task(id: mid) {
                                                            if msg.sendState != .sending && !mid.hasPrefix("local-") {
                                                                await vm.ensureMediaLoaded(conv: current, mediaId: mid)
                                                            }
                                                        }
                                                    }
                                                } else if let mid = msg.mediaId, msg.mediaKind == "video" {
                                                    Button {
                                                        guard msg.sendState != .sending else { return }
                                                        if let data = vm.mediaCache[mid],
                                                           let fileURL = writeTempMediaFile(mediaId: mid, data: data, mediaName: msg.mediaName, fallbackExt: "mp4") {
                                                            viewingVideo = IdentifiableURL(id: mid, url: fileURL)
                                                        } else {
                                                            loadingVideoId = mid
                                                            Task {
                                                                await vm.ensureMediaLoaded(conv: current, mediaId: mid)
                                                                if let data = vm.mediaCache[mid],
                                                                   let fileURL = writeTempMediaFile(mediaId: mid, data: data, mediaName: msg.mediaName, fallbackExt: "mp4") {
                                                                    viewingVideo = IdentifiableURL(id: mid, url: fileURL)
                                                                }
                                                                loadingVideoId = nil
                                                            }
                                                        }
                                                    } label: {
                                                        HStack(spacing: 10) {
                                                            if msg.sendState == .sending || loadingVideoId == mid {
                                                                ProgressView().tint(msg.mine ? .white : FrostTheme.sapphireSoft)
                                                            } else {
                                                                Image(systemName: "play.circle.fill")
                                                                    .font(.title2)
                                                                    .foregroundStyle(msg.mine ? .white : FrostTheme.sapphireSoft)
                                                            }
                                                            VStack(alignment: .leading, spacing: 2) {
                                                                Text(msg.sendState == .sending ? "Uploading video..." : (msg.mediaName ?? "Video"))
                                                                    .font(.subheadline.weight(.medium))
                                                                    .foregroundStyle(msg.mine ? .white : .primary)
                                                                    .lineLimit(1)
                                                                Text(loadingVideoId == mid ? "Loading video..." : "Tap to play")
                                                                    .font(.caption2)
                                                                    .foregroundStyle(msg.mine ? .white.opacity(0.75) : .secondary)
                                                            }
                                                        }
                                                        .padding(.vertical, 6)
                                                        .padding(.horizontal, 4)
                                                    }
                                                    .buttonStyle(.plain)
                                                } else if let mid = msg.mediaId, msg.mediaKind != "sticker" {
                                                    let fileName = msg.mediaName ?? "attachment"
                                                    Button {
                                                        guard msg.sendState != .sending else { return }
                                                        if let data = vm.mediaCache[mid],
                                                           let fileURL = writeNamedTempFile(data: data, mediaName: fileName, fallbackName: "attachment") {
                                                            sharingFile = IdentifiableURL(id: mid, url: fileURL)
                                                        } else {
                                                            loadingFileId = mid
                                                            Task {
                                                                await vm.ensureMediaLoaded(conv: current, mediaId: mid)
                                                                if let data = vm.mediaCache[mid],
                                                                   let fileURL = writeNamedTempFile(data: data, mediaName: fileName, fallbackName: "attachment") {
                                                                    sharingFile = IdentifiableURL(id: mid, url: fileURL)
                                                                } else {
                                                                    vm.errorMessage = "Could not download file right now."
                                                                }
                                                                loadingFileId = nil
                                                            }
                                                        }
                                                    } label: {
                                                        HStack(spacing: 10) {
                                                            if msg.sendState == .sending || loadingFileId == mid {
                                                                ProgressView().tint(msg.mine ? .white : FrostTheme.sapphireSoft)
                                                            } else {
                                                                Image(systemName: "arrow.down.doc.fill")
                                                                    .font(.title3)
                                                                    .foregroundStyle(msg.mine ? .white : FrostTheme.sapphireSoft)
                                                            }
                                                            VStack(alignment: .leading, spacing: 2) {
                                                                Text(fileName)
                                                                    .font(.subheadline.weight(.medium))
                                                                    .foregroundStyle(msg.mine ? .white : .primary)
                                                                    .lineLimit(1)
                                                                Text(loadingFileId == mid ? "Downloading..." : "\(formatByteCount(msg.mediaSize)) | Tap to save")
                                                                    .font(.caption2)
                                                                    .foregroundStyle(msg.mine ? .white.opacity(0.75) : .secondary)
                                                            }
                                                        }
                                                        .padding(.vertical, 6)
                                                        .padding(.horizontal, 4)
                                                    }
                                                    .buttonStyle(.plain)
                                                }
                                                if !msg.text.isEmpty {
                                                    let suffix = msg.editedAt != nil ? " (\(i18n.string(for: "home.edited")))" : ""
                                                    Text("\(msg.text)\(suffix)")
                                                        .font(.system(size: bubbleFontSize))
                                                        .foregroundStyle(msg.mine ? .white : .primary)
                                                    let links = extractMessageLinks(from: msg.text)
                                                    if !links.isEmpty {
                                                        VStack(alignment: .leading, spacing: 4) {
                                                            ForEach(links, id: \.url.absoluteString) { link in
                                                                HStack(spacing: 6) {
                                                                    Button {
                                                                        UIApplication.shared.open(link.url)
                                                                    } label: {
                                                                        HStack(spacing: 4) {
                                                                            Image(systemName: "link")
                                                                            Text("Open \(link.host)")
                                                                        }
                                                                        .font(.caption2.weight(.medium))
                                                                        .foregroundStyle(msg.mine ? .white : FrostTheme.sapphireSoft)
                                                                        .padding(.horizontal, 8)
                                                                        .padding(.vertical, 4)
                                                                        .background(Color.black.opacity(0.22), in: Capsule())
                                                                    }
                                                                    .buttonStyle(.plain)
                                                                    Button {
                                                                        UIPasteboard.general.string = link.url.absoluteString
                                                                        vm.banner = "Link copied."
                                                                    } label: {
                                                                        Text("Copy link")
                                                                            .font(.caption2)
                                                                            .foregroundStyle(msg.mine ? .white.opacity(0.85) : .secondary)
                                                                            .padding(.horizontal, 7)
                                                                            .padding(.vertical, 4)
                                                                            .background(Color.black.opacity(0.16), in: Capsule())
                                                                    }
                                                                    .buttonStyle(.plain)
                                                                }
                                                            }
                                                        }
                                                    }
                                                }
                                            }
                                            .padding(.horizontal, 12)
                                            .padding(.vertical, 9)
                                            .background(
                                                (msg.mine ? outBubble : inBubble)
                                                    .opacity(msg.sendState == .sending ? 0.72 : 1.0),
                                                in: RoundedRectangle(cornerRadius: bubbleRadius)
                                            )
                                            .contextMenu {
                                                ForEach(["❤️", "😂", "👍", "🔥", "💙", "😮"], id: \.self) { emoji in
                                                    Button(emoji) { Task { await vm.toggleReaction(conv: current, message: msg, emoji: emoji) } }
                                                }
                                                Button(i18n.string(for: "chat.reply")) { replyTarget = msg }
                                                let copyValue = msg.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                                                    ? (msg.mediaName ?? "")
                                                    : msg.text
                                                if !copyValue.isEmpty {
                                                    Button("Copy") {
                                                        UIPasteboard.general.string = copyValue
                                                        vm.banner = "Copied."
                                                    }
                                                }
                                                if let firstLink = extractMessageLinks(from: msg.text).first {
                                                    Button("Open \(firstLink.host)") {
                                                        UIApplication.shared.open(firstLink.url)
                                                    }
                                                    Button("Copy link") {
                                                        UIPasteboard.general.string = firstLink.url.absoluteString
                                                        vm.banner = "Link copied."
                                                    }
                                                }
                                                if msg.mine && msg.kind == "text" && msg.sendState == .sent {
                                                    Button(i18n.string(for: "common.edit")) { editText = msg.text; editTarget = msg }
                                                }
                                                if msg.mine && msg.sendState == .sent {
                                                    Button(i18n.string(for: "common.delete"), role: .destructive) {
                                                        Task { await vm.deleteMessage(conv: current, messageId: msg.id) }
                                                    }
                                                }
                                            }
                                            .id(msg.id)
                                            if !msg.mine { Spacer(minLength: 48) }
                                        }
                                        if !msg.reactions.isEmpty {
                                            Text(msg.reactions.map(\.emoji).joined(separator: " "))
                                                .font(.caption)
                                                .padding(.horizontal, 8)
                                        }
                                        if msg.mine && !msg.deleted {
                                            let isDelivered = DateFormatting.isDelivered(for: msg)
                                            let isSeen = (DateFormatting.seenLabel(for: msg, in: current, myUserId: vm.userId) != nil)
                                            HStack(spacing: 4) {
                                                StarReceiptView(
                                                    sendState: msg.sendState,
                                                    delivered: isDelivered,
                                                    seen: isSeen
                                                )
                                                if msg.sendState == .sending {
                                                    Text(i18n.string(for: "chat.sending"))
                                                        .font(.caption2)
                                                        .foregroundStyle(.secondary)
                                                } else if msg.sendState == .failed {
                                                    Button {
                                                        Task { await vm.retryFailedMessage(conv: current, message: msg) }
                                                    } label: {
                                                        Text(i18n.string(for: "chat.failedTapRetry"))
                                                            .font(.caption2.weight(.semibold))
                                                            .foregroundStyle(FrostTheme.crimson)
                                                    }
                                                } else if let seenText {
                                                    Text(seenText)
                                                        .font(.caption2)
                                                        .foregroundStyle(Color(red: 0.36, green: 0.84, blue: 1.0))
                                                } else if msg.id == lastSentOutgoingId {
                                                    Text(isDelivered ? i18n.string(for: "chat.delivered") : i18n.string(for: "chat.sent"))
                                                        .font(.caption2)
                                                        .foregroundStyle(.secondary)
                                                }
                                            }
                                            .padding(.horizontal, 8)
                                        }
                                    }
                                }
                            }
                        }
                        .padding(12)
                    }
                    .onAppear {
                        if let last = vm.messages.last?.id, searchQuery.isEmpty {
                            proxy.scrollTo(last, anchor: .bottom)
                        }
                    }
                    .onChange(of: vm.messages.last?.id) { last in
                        if let last, searchQuery.isEmpty {
                            proxy.scrollTo(last, anchor: .bottom)
                        }
                    }
                }

                if let r = replyTarget {
                    HStack {
                        Text(i18n.tf("chat.replyingTo", replyPreviewText(for: r)))
                            .font(.caption)
                            .lineLimit(1)
                        Spacer()
                        Button { replyTarget = nil } label: { Image(systemName: "xmark").font(.caption) }
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 6)
                    .background(FrostTheme.elevated)
                }

                if !vm.isConnected {
                    HStack(spacing: 8) {
                        ProgressView().scaleEffect(0.75)
                        Text("Reconnecting. Queued messages will send when back online.")
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                        Spacer()
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 6)
                    .background(FrostTheme.elevated.opacity(0.9))
                }

                Divider().background(FrostTheme.border.opacity(0.5))

                if voiceRecorder.isRecording {
                    let mins = voiceRecorder.seconds / 60
                    let secs = voiceRecorder.seconds % 60
                    let recLabel = String(format: "%02d:%02d", mins, secs)
                    HStack(spacing: 10) {
                        Button {
                            voiceRecorder.cancel()
                        } label: {
                            Image(systemName: "xmark.circle.fill")
                                .font(.title2)
                                .foregroundStyle(FrostTheme.crimson)
                        }
                        HStack(spacing: 8) {
                            Circle().fill(FrostTheme.crimson).frame(width: 9, height: 9)
                            Text("Recording voice note")
                                .font(.subheadline)
                                .foregroundStyle(.primary)
                            Spacer()
                            Text(recLabel)
                                .font(.subheadline.monospacedDigit().weight(.semibold))
                                .foregroundStyle(FrostTheme.sapphireSoft)
                        }
                        .padding(.horizontal, 14)
                        .padding(.vertical, 9)
                        .background(FrostTheme.elevated, in: RoundedRectangle(cornerRadius: 20))
                        Button {
                            if let data = voiceRecorder.finish(), data.count > 512 {
                                let rid = replyTarget?.id
                                replyTarget = nil
                                Task {
                                    await vm.sendMediaMessage(
                                        conv: current,
                                        data: data,
                                        name: "voice_\(Int(Date().timeIntervalSince1970)).m4a",
                                        mime: "audio/mp4",
                                        kind: "voice",
                                        replyToId: rid
                                    )
                                }
                            } else {
                                vm.errorMessage = "Voice note was too short."
                            }
                        } label: {
                            Image(systemName: "arrow.up.circle.fill")
                                .font(.title2)
                                .foregroundStyle(FrostTheme.sapphire)
                        }
                    }
                    .padding(.horizontal, 10)
                    .padding(.vertical, 8)
                    .background(FrostTheme.surface.opacity(0.95))
                } else {
                    HStack(spacing: 8) {
                        Button {
                            showCamera = true
                        } label: {
                            Image(systemName: "camera").foregroundStyle(FrostTheme.sapphireSoft)
                        }
                        PhotosPicker(selection: $photoItem, matching: .any(of: [.images, .videos])) {
                            Image(systemName: "photo.on.rectangle").foregroundStyle(FrostTheme.sapphireSoft)
                        }
                        .onChange(of: photoItem) { item in
                            guard let item else { return }
                            Task {
                                let isVideo = item.supportedContentTypes.contains { $0.conforms(to: .movie) || $0.conforms(to: .video) }
                                let rid = replyTarget?.id
                                replyTarget = nil
                                if isVideo {
                                    if let picked = try? await item.loadTransferable(type: PickedVideoFile.self),
                                       let videoData = try? Data(contentsOf: picked.url) {
                                        try? FileManager.default.removeItem(at: picked.url)
                                        await vm.sendMediaMessage(
                                            conv: current,
                                            data: videoData,
                                            name: "video_\(Int(Date().timeIntervalSince1970)).mp4",
                                            mime: "video/mp4",
                                            kind: "video",
                                            replyToId: rid
                                        )
                                    }
                                } else if let d = try? await item.loadTransferable(type: Data.self) {
                                    await vm.sendPhotoMessage(conv: current, data: d, replyToId: rid)
                                }
                                photoItem = nil
                            }
                        }
                        TextField(i18n.string(for: "chat.placeholder"), text: $draft, axis: .vertical)
                            .onChange(of: draft) { newValue in
                                if !newValue.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                                    vm.sendTyping(conversationId: conversation.id)
                                }
                            }
                            .lineLimit(1...4)
                            .padding(.horizontal, 14)
                            .padding(.vertical, 9)
                            .background(FrostTheme.elevated, in: RoundedRectangle(cornerRadius: 20))
                        if draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                            Button {
                                voiceRecorder.start { msg in
                                    vm.errorMessage = msg
                                }
                            } label: {
                                Image(systemName: "mic.circle.fill")
                                    .font(.title2)
                                    .foregroundStyle(FrostTheme.sapphire)
                            }
                        } else {
                            Button {
                                let body = draft; let rid = replyTarget?.id; draft = ""; replyTarget = nil
                                Task { await vm.sendMessage(conv: current, text: body, replyToId: rid) }
                            } label: {
                                Image(systemName: "arrow.up.circle.fill")
                                    .font(.title2)
                                    .foregroundStyle(FrostTheme.sapphire)
                            }
                        }
                    }
                    .padding(.horizontal, 10)
                    .padding(.vertical, 8)
                    .background(FrostTheme.surface.opacity(0.95))
                }
            }
        }
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.hidden, for: .tabBar)
        .toolbar {
            ToolbarItem(placement: .principal) {
                Button {
                    if current.type == "dm" {
                        showChatInfo = true
                    } else {
                        showCrewInfo = true
                    }
                } label: {
                    HStack(spacing: 8) {
                        AvatarView(
                            name: current.title,
                            size: 30,
                            online: current.type == "dm" && current.online,
                            avatarData: current.otherUserId.flatMap { vm.avatarCache[$0] }
                        )
                        VStack(alignment: .leading, spacing: 0) {
                            Text(current.title)
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(.white)
                                .lineLimit(1)
                            if current.type == "dm" {
                                if let typedAt = vm.typingUsers[current.id], Date().timeIntervalSince(typedAt) < 4 {
                                    Text("typing…")
                                        .font(.caption2)
                                        .foregroundStyle(FrostTheme.emerald)
                                        .lineLimit(1)
                                } else {
                                    Text(DateFormatting.presenceText(online: current.online, lastSeenAt: current.lastSeenAt))
                                        .font(.caption2)
                                        .foregroundStyle(current.online ? FrostTheme.emerald : .secondary)
                                        .lineLimit(1)
                                }
                            } else {
                                Text(i18n.tf("chat.membersCount", current.members.count))
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                            }
                        }
                    }
                }
                .buttonStyle(.plain)
            }
            ToolbarItemGroup(placement: .topBarTrailing) {
                if vm.isSyncing {
                    ProgressView()
                        .scaleEffect(0.75)
                }
                Button { searchOpen.toggle(); if !searchOpen { searchQuery = "" } } label: {
                    Image(systemName: "magnifyingglass")
                }
                Button { planOpen = true } label: {
                    Image(systemName: "calendar.badge.plus")
                }
                if current.type == "crew" {
                    Button { showCrewInfo = true } label: {
                        Image(systemName: "info.circle")
                    }
                } else {
                    Button { showChatInfo = true } label: {
                        Image(systemName: "info.circle")
                    }
                }
            }
        }
        .navigationDestination(isPresented: Binding(get: { profileTarget != nil }, set: { if !$0 { profileTarget = nil } })) {
            if let target = profileTarget { UserProfileView(vm: vm, target: target) }
        }
        .navigationDestination(isPresented: $showCrewInfo) {
            CrewInfoView(vm: vm, conversation: current)
        }
        .sheet(isPresented: $planOpen) {
            PlanEditorSheet { title, iso, loc, notes in
                Task { await vm.createPlan(current, title: title, startsAtIso: iso, location: loc, notes: notes) }
            }
        }
        .alert(i18n.string(for: "chat.editMessage"), isPresented: Binding(get: { editTarget != nil }, set: { if !$0 { editTarget = nil } })) {
            TextField(i18n.string(for: "common.message"), text: $editText)
            Button(i18n.string(for: "common.save")) {
                if let target = editTarget { Task { await vm.editMessage(conv: current, messageId: target.id, newText: editText) } }
                editTarget = nil
            }
            Button(i18n.string(for: "common.cancel"), role: .cancel) { editTarget = nil }
        }
        .task { await vm.openConversation(conversation) }
        .onDisappear {
            voiceRecorder.cancel()
            vm.leaveActiveConversation(conversation.id)
        }
        .fullScreenCover(isPresented: $showCamera) {
            InAppCameraSheet { data in
                let rid = replyTarget?.id
                replyTarget = nil
                Task { await vm.sendPhotoMessage(conv: current, data: data, replyToId: rid) }
            }
        }
        .navigationDestination(isPresented: $showChatInfo) {
            ChatInfoView(vm: vm, conversation: current)
        }
        .fullScreenCover(item: $viewingPhoto) { item in
            FullScreenImageViewer(imageData: item.data)
        }
        .fullScreenCover(item: $viewingVideo) { item in
            VestenVideoPlayerSheet(url: item.url)
        }
        .sheet(item: $sharingFile) { item in
            ActivityShareSheet(url: item.url)
        }
    }
}

struct NotificationsView: View {
    @ObservedObject var vm: VestenViewModel
    @ObservedObject private var i18n = I18n.shared
    @State private var profileTarget: UserTarget?

    var body: some View {
        ZStack {
            FrostAmbientBackground(opacity: 0.4)
            List {
                if vm.notifications.isEmpty {
                    Text(i18n.string(for: "activity.empty")).foregroundStyle(.secondary)
                } else {
                    ForEach(vm.notifications) { item in
                        HStack(spacing: 12) {
                            if let actorHandle = item.actorHandle, !actorHandle.isEmpty {
                                Button {
                                    profileTarget = UserTarget(userId: item.actorId ?? "", handle: actorHandle)
                                } label: {
                                    AvatarView(
                                        name: actorHandle,
                                        size: 36,
                                        avatarData: item.actorId.flatMap { vm.avatarCache[$0] }
                                    )
                                }
                                .buttonStyle(.plain)
                                Button {
                                    profileTarget = UserTarget(userId: item.actorId ?? "", handle: actorHandle)
                                } label: {
                                    Text(vm.notificationLabel(for: item))
                                        .font(.subheadline)
                                        .foregroundStyle(.white)
                                        .frame(maxWidth: .infinity, alignment: .leading)
                                }
                                .buttonStyle(.plain)
                            } else {
                                Text(vm.notificationLabel(for: item))
                                    .font(.subheadline)
                            }
                        }
                    }
                }
            }
            .scrollContentBackground(.hidden)
        }
        .navigationTitle(i18n.string(for: "activity.title"))
        .task {
            if vm.unreadNotifications > 0 {
                await vm.markNotificationsRead()
            }
        }
        .toolbar {
            Button(i18n.string(for: "activity.markRead")) {
                Task { await vm.markNotificationsRead() }
            }
        }
        .toolbar(.hidden, for: .tabBar)
        .navigationDestination(isPresented: Binding(get: { profileTarget != nil }, set: { if !$0 { profileTarget = nil } })) {
            if let target = profileTarget { UserProfileView(vm: vm, target: target) }
        }
    }
}
