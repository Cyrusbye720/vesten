import SwiftUI

struct ChatInfoView: View {
    @ObservedObject var vm: VestenViewModel
    let conversation: ConversationView

    @ObservedObject private var themes = ThemeManager.shared
    @Environment(\.dismiss) private var dismiss

    @State private var wheelTarget = "outgoing"
    @State private var profileTarget: UserTarget?
    @State private var confirmUnfriend = false
    @State private var confirmBlock = false
    @State private var reportOpen = false
    @State private var reportReason = "Harassment"
    @State private var reportDetails = ""

    private var otherMember: ConversationMemberView? {
        conversation.members.first(where: { $0.id != vm.userId })
    }

    private var friendRecord: FriendView? {
        guard let oid = otherMember?.id else { return nil }
        return vm.friends.first(where: { $0.id == oid })
    }

    private var currentOverride: ChatThemeOverride {
        themes.chatThemes[conversation.id] ?? ChatThemeOverride()
    }

    private let presets: [(String, ChatThemeOverride?)] = [
        ("Default", nil),
        ("Rose Gold", ChatThemeOverride(outgoingHex: "#D89A8E", incomingHex: "#241B1E", bgHex: "#120E0F")),
        ("Blush", ChatThemeOverride(outgoingHex: "#B86F66", incomingHex: "#F2E9E6", bgHex: "#FAF5F3")),
        ("Ocean", ChatThemeOverride(outgoingHex: "#4B86B4", incomingHex: "#1B2838", bgHex: "#0E1621")),
        ("Pine", ChatThemeOverride(outgoingHex: "#4FA88B", incomingHex: "#1D2824", bgHex: "#0E1412")),
        ("Dusk", ChatThemeOverride(outgoingHex: "#C08497", incomingHex: "#26202E", bgHex: "#141118")),
        ("Graphite", ChatThemeOverride(outgoingHex: "#5C7CFA", incomingHex: "#1E222B", bgHex: "#0F1115")),
    ]

    var body: some View {
        let active = themes.activePalette
        let override = currentOverride
        let outColor = Color(vestenHex: override.outgoingHex ?? themes.bubbleStyle.outgoingHex ?? active.accent)
        let inColor = Color(vestenHex: override.incomingHex ?? themes.bubbleStyle.incomingHex ?? active.elevated)
        let bgColor = Color(vestenHex: override.bgHex ?? active.bg)
        let radius = override.radius ?? themes.bubbleStyle.radius
        let fontSize = override.fontSize ?? themes.bubbleStyle.fontSize

        ZStack {
            FrostAmbientBackground(opacity: 0.65)
            ScrollView {
                VStack(spacing: 18) {
                    VStack(spacing: 8) {
                        AvatarView(
                            name: conversation.title,
                            size: 80,
                            online: conversation.online,
                            avatarData: otherMember.flatMap { vm.avatarCache[$0.id] }
                        )
                        Text(conversation.title)
                            .font(.title3.bold())
                            .foregroundStyle(Color(vestenHex: active.ink))
                        Text(DateFormatting.presenceText(online: conversation.online, lastSeenAt: otherMember?.lastSeenAt))
                            .font(.caption)
                            .foregroundStyle(conversation.online ? FrostTheme.emerald : Color(vestenHex: active.inkMuted))

                        if let other = otherMember {
                            HStack(spacing: 16) {
                                actionButton(icon: "person", label: "Profile", danger: false) {
                                    profileTarget = UserTarget(userId: other.id, handle: other.handle)
                                }
                                if friendRecord != nil {
                                    actionButton(icon: "person.badge.minus", label: "Unfriend", danger: false) {
                                        confirmUnfriend = true
                                    }
                                }
                                actionButton(icon: "hand.raised", label: "Block", danger: true) {
                                    confirmBlock = true
                                }
                                actionButton(icon: "flag", label: "Report", danger: true) {
                                    reportOpen = true
                                }
                            }
                            .padding(.top, 8)
                        }
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.top, 10)

                    VStack(alignment: .leading, spacing: 12) {
                        HStack {
                            Text("Chat theme")
                                .font(.headline)
                                .foregroundStyle(Color(vestenHex: active.ink))
                            Spacer()
                            Button("Reset") {
                                themes.setChatTheme(nil, for: conversation.id)
                            }
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(Color(vestenHex: active.accent))
                        }

                        VStack(alignment: .leading, spacing: 6) {
                            HStack {
                                Text("Custom look for this chat")
                                    .font(.system(size: fontSize))
                                    .foregroundStyle(Color(vestenHex: active.ink))
                                    .padding(.horizontal, 12)
                                    .padding(.vertical, 8)
                                    .background(inColor, in: RoundedRectangle(cornerRadius: radius))
                                Spacer()
                            }
                            HStack {
                                Spacer()
                                Text("Looks clean")
                                    .font(.system(size: fontSize))
                                    .foregroundStyle(.white)
                                    .padding(.horizontal, 12)
                                    .padding(.vertical, 8)
                                    .background(outColor, in: RoundedRectangle(cornerRadius: radius))
                            }
                        }
                        .padding(12)
                        .background(bgColor, in: RoundedRectangle(cornerRadius: 12))
                        .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Color(vestenHex: active.border), lineWidth: 1))

                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 8) {
                                ForEach(presets, id: \.0) { name, spec in
                                    Button {
                                        themes.setChatTheme(spec, for: conversation.id)
                                    } label: {
                                        HStack(spacing: 6) {
                                            if let hx = spec?.outgoingHex {
                                                Circle().fill(Color(vestenHex: hx)).frame(width: 10, height: 10)
                                            }
                                            Text(name).font(.caption.weight(.semibold))
                                        }
                                        .foregroundStyle(Color(vestenHex: active.ink))
                                        .padding(.horizontal, 12)
                                        .padding(.vertical, 7)
                                        .background(Color(vestenHex: active.elevated), in: Capsule())
                                    }
                                    .buttonStyle(.plain)
                                }
                            }
                        }

                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 8) {
                                ForEach([("outgoing", "My bubble"), ("incoming", "Their bubble"), ("bg", "Background")], id: \.0) { key, label in
                                    Button(label) { wheelTarget = key }
                                        .font(.caption.weight(.semibold))
                                        .foregroundStyle(wheelTarget == key ? .white : Color(vestenHex: active.ink))
                                        .padding(.horizontal, 12)
                                        .padding(.vertical, 6)
                                        .background(
                                            wheelTarget == key ? Color(vestenHex: active.accent) : Color(vestenHex: active.elevated),
                                            in: Capsule()
                                        )
                                }
                            }
                        }

                        let wheelHex: String = {
                            switch wheelTarget {
                            case "incoming": return override.incomingHex ?? active.elevated
                            case "bg": return override.bgHex ?? active.bg
                            default: return override.outgoingHex ?? active.accent
                            }
                        }()

                        VestenColorWheel(selectedHex: wheelHex) { hex in
                            var next = currentOverride
                            switch wheelTarget {
                            case "incoming": next.incomingHex = hex
                            case "bg": next.bgHex = hex
                            default: next.outgoingHex = hex
                            }
                            themes.setChatTheme(next, for: conversation.id)
                        }

                        HStack(spacing: 8) {
                            Text("Corners").font(.caption).foregroundStyle(Color(vestenHex: active.inkMuted)).frame(width: 58, alignment: .leading)
                            ForEach([(CGFloat(8), "Sharp"), (CGFloat(16), "Rounded"), (CGFloat(22), "Pill")], id: \.0) { r, label in
                                Button(label) {
                                    var next = currentOverride
                                    next.radius = r
                                    themes.setChatTheme(next, for: conversation.id)
                                }
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(abs(radius - r) < 1 ? .white : Color(vestenHex: active.ink))
                                .padding(.horizontal, 10)
                                .padding(.vertical, 6)
                                .background(abs(radius - r) < 1 ? Color(vestenHex: active.accent) : Color(vestenHex: active.elevated), in: Capsule())
                            }
                        }

                        HStack(spacing: 8) {
                            Text("Text size").font(.caption).foregroundStyle(Color(vestenHex: active.inkMuted)).frame(width: 58, alignment: .leading)
                            ForEach([(CGFloat(13), "Small"), (CGFloat(15), "Default"), (CGFloat(17), "Large")], id: \.0) { sz, label in
                                Button(label) {
                                    var next = currentOverride
                                    next.fontSize = sz
                                    themes.setChatTheme(next, for: conversation.id)
                                }
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(abs(fontSize - sz) < 0.5 ? .white : Color(vestenHex: active.ink))
                                .padding(.horizontal, 10)
                                .padding(.vertical, 6)
                                .background(abs(fontSize - sz) < 0.5 ? Color(vestenHex: active.accent) : Color(vestenHex: active.elevated), in: Capsule())
                            }
                        }
                    }
                    .padding(14)
                    .background(Color(vestenHex: active.surface), in: RoundedRectangle(cornerRadius: 16))
                    .overlay(RoundedRectangle(cornerRadius: 16).strokeBorder(Color(vestenHex: active.border), lineWidth: 1))

                    VStack(alignment: .leading, spacing: 10) {
                        Text("Privacy & disappearing messages")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(Color(vestenHex: active.ink))
                        HStack(spacing: 8) {
                            ForEach([(0, "Off"), (86400, "24h"), (604800, "7d")], id: \.0) { secs, label in
                                Button(label) {
                                    Task { await vm.updateDisappearTimer(conversationId: conversation.id, seconds: secs) }
                                }
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(conversation.disappearSeconds == secs ? .white : Color(vestenHex: active.ink))
                                .padding(.horizontal, 12)
                                .padding(.vertical, 6)
                                .background(conversation.disappearSeconds == secs ? Color(vestenHex: active.accent) : Color(vestenHex: active.elevated), in: Capsule())
                            }
                        }
                        Toggle("Send read receipts", isOn: Binding(
                            get: { conversation.myReadReceiptsEnabled },
                            set: { val in Task { await vm.updateChatPrivacy(conversationId: conversation.id, readReceiptsEnabled: val) } }
                        ))
                        .font(.caption)
                        .foregroundStyle(Color(vestenHex: active.ink))
                        Toggle("Show typing indicator", isOn: Binding(
                            get: { conversation.myTypingVisible },
                            set: { val in Task { await vm.updateChatPrivacy(conversationId: conversation.id, typingVisible: val) } }
                        ))
                        .font(.caption)
                        .foregroundStyle(Color(vestenHex: active.ink))
                    }
                    .padding(14)
                    .background(Color(vestenHex: active.surface), in: RoundedRectangle(cornerRadius: 16))
                    .overlay(RoundedRectangle(cornerRadius: 16).strokeBorder(Color(vestenHex: active.border), lineWidth: 1))
                }
                .padding(16)
            }
        }
        .navigationTitle("Chat details")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.hidden, for: .tabBar)
        .navigationDestination(isPresented: Binding(get: { profileTarget != nil }, set: { if !$0 { profileTarget = nil } })) {
            if let target = profileTarget {
                UserProfileView(vm: vm, target: target)
            }
        }
        .alert("Unfriend \(conversation.title)?", isPresented: $confirmUnfriend) {
            Button("Unfriend", role: .destructive) {
                if let oid = otherMember?.id {
                    Task {
                        await vm.removeFriend(oid)
                        dismiss()
                    }
                }
            }
            Button("Cancel", role: .cancel) {}
        }
        .alert("Block \(conversation.title)?", isPresented: $confirmBlock) {
            Button("Block", role: .destructive) {
                if let oid = otherMember?.id {
                    Task {
                        await vm.blockUser(oid)
                        dismiss()
                    }
                }
            }
            Button("Cancel", role: .cancel) {}
        }
        .sheet(isPresented: $reportOpen) {
            NavigationStack {
                Form {
                    Picker("Reason", selection: $reportReason) {
                        Text("Harassment").tag("Harassment")
                        Text("Spam").tag("Spam")
                        Text("Impersonation").tag("Impersonation")
                        Text("Other").tag("Other")
                    }
                    TextField("Optional details", text: $reportDetails, axis: .vertical)
                        .lineLimit(2...4)
                }
                .navigationTitle("Report user")
                .toolbar {
                    ToolbarItem(placement: .topBarLeading) { Button("Cancel") { reportOpen = false } }
                    ToolbarItem(placement: .topBarTrailing) {
                        Button("Submit") {
                            if let oid = otherMember?.id {
                                let r = reportReason
                                let d = reportDetails
                                Task { await vm.reportUser(targetUserId: oid, reason: r, details: d) }
                            }
                            reportDetails = ""
                            reportOpen = false
                        }
                    }
                }
            }
        }
    }

    private func actionButton(icon: String, label: String, danger: Bool, action: @escaping () -> Void) -> some View {
        let active = themes.activePalette
        return Button(action: action) {
            VStack(spacing: 4) {
                Image(systemName: icon)
                    .font(.body)
                    .foregroundStyle(danger ? FrostTheme.crimson : Color(vestenHex: active.ink))
                    .frame(width: 44, height: 44)
                    .background(danger ? FrostTheme.crimson.opacity(0.14) : Color(vestenHex: active.elevated), in: Circle())
                Text(label)
                    .font(.caption2)
                    .foregroundStyle(danger ? FrostTheme.crimson : Color(vestenHex: active.inkMuted))
            }
        }
        .buttonStyle(.plain)
    }
}
