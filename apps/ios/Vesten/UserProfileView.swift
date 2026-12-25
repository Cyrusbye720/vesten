import SwiftUI

struct UserProfileView: View {
    @ObservedObject var vm: VestenViewModel
    let target: UserTarget
    var presentedAsSheet: Bool = false

    @ObservedObject private var i18n = I18n.shared
    @ObservedObject private var themes = ThemeManager.shared
    @Environment(\.dismiss) private var dismiss

    @State private var lookupInfo: LookupUserDTO?
    @State private var openedConv: ConversationView?
    @State private var viewingEmber: MomentView?
    @State private var showSafety = false
    @State private var confirmUnfriend = false
    @State private var confirmBlock = false

    private var cleanHandle: String {
        target.handle.replacingOccurrences(of: "@", with: "").lowercased()
    }

    private var friendRecord: FriendView? {
        vm.friends.first {
            (!target.userId.isEmpty && $0.id == target.userId) ||
            (!cleanHandle.isEmpty && $0.handle.lowercased() == cleanHandle)
        }
    }

    private var memberFallback: ConversationMemberView? {
        for conv in vm.conversations {
            if let match = conv.members.first(where: {
                (!target.userId.isEmpty && $0.id == target.userId) ||
                (!cleanHandle.isEmpty && $0.handle.lowercased() == cleanHandle)
            }) {
                return match
            }
        }
        return nil
    }

    private var resolvedUserId: String {
        if !target.userId.isEmpty { return target.userId }
        if let f = friendRecord { return f.id }
        if let m = memberFallback { return m.id }
        if let l = lookupInfo { return l.id }
        return ""
    }

    private var resolvedHandle: String {
        if !cleanHandle.isEmpty { return target.handle.replacingOccurrences(of: "@", with: "") }
        if let f = friendRecord { return f.handle }
        if let m = memberFallback { return m.handle }
        if let l = lookupInfo { return l.handle }
        return ""
    }

    private var isSelf: Bool {
        (!resolvedUserId.isEmpty && resolvedUserId == vm.userId) ||
        (!resolvedHandle.isEmpty && resolvedHandle.lowercased() == vm.handle.lowercased())
    }

    private var displayTitle: String {
        if isSelf { return vm.displayName.isEmpty ? vm.handle : vm.displayName }
        if let f = friendRecord { return f.displayName }
        return resolvedHandle.isEmpty ? "User" : "@\(resolvedHandle)"
    }

    private var bioText: String {
        if isSelf { return vm.bio }
        return friendRecord?.bio ?? ""
    }

    private var statusText: String {
        if isSelf { return vm.statusText }
        return friendRecord?.status ?? ""
    }

    private var isOnline: Bool {
        if isSelf { return true }
        return friendRecord?.online ?? memberFallback?.online ?? false
    }

    private var lastSeenAt: String? {
        if isSelf { return nil }
        return friendRecord?.lastSeenAt ?? memberFallback?.lastSeenAt
    }

    private var activeEmber: MomentView? {
        vm.moments.first {
            $0.kind == "ember" && (
                (!resolvedUserId.isEmpty && $0.authorId == resolvedUserId) ||
                (!resolvedHandle.isEmpty && $0.authorHandle.lowercased() == resolvedHandle.lowercased())
            )
        }
    }

    private var visiblePosts: [MomentView] {
        vm.moments.filter {
            $0.kind == "moment" && (
                (!resolvedUserId.isEmpty && $0.authorId == resolvedUserId) ||
                (!resolvedHandle.isEmpty && $0.authorHandle.lowercased() == resolvedHandle.lowercased())
            )
        }
    }

    private var hasOutgoingRequest: Bool {
        vm.outgoing.contains { $0.handle.lowercased() == resolvedHandle.lowercased() } ||
        lookupInfo?.outgoingRequestId != nil
    }

    var body: some View {
        Group {
            if presentedAsSheet {
                NavigationStack {
                    profileContent
                        .toolbar {
                            ToolbarItem(placement: .topBarTrailing) {
                                Button(i18n.string(for: "common.close")) { dismiss() }
                            }
                        }
                }
            } else {
                profileContent
            }
        }
        .preferredColorScheme(themes.preferredColorScheme)
    }

    private var profileContent: some View {
        let palette = themes.activePalette
        let ink = Color(vestenHex: palette.ink)
        let muted = Color(vestenHex: palette.inkMuted)
        let accent = Color(vestenHex: palette.accent)
        let elevated = Color(vestenHex: palette.elevated)
        let border = Color(vestenHex: palette.border)

        return ZStack {
            FrostAmbientBackground(opacity: 0.9)
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    VStack(spacing: 12) {
                        Button {
                            if let ember = activeEmber {
                                viewingEmber = ember
                            }
                        } label: {
                            AvatarView(
                                name: displayTitle,
                                size: 88,
                                ringActive: activeEmber != nil,
                                online: !isSelf && isOnline,
                                avatarData: vm.avatarCache[resolvedUserId]
                            )
                        }
                        .buttonStyle(.plain)

                        VStack(spacing: 4) {
                            Text(displayTitle)
                                .font(.title2.bold())
                                .foregroundStyle(ink)
                            if !resolvedHandle.isEmpty {
                                Text("@\(resolvedHandle)")
                                    .font(.subheadline)
                                    .foregroundStyle(muted)
                            }
                            if !isSelf {
                                HStack(spacing: 6) {
                                    Circle()
                                        .fill(isOnline ? FrostTheme.emerald : muted.opacity(0.6))
                                        .frame(width: 8, height: 8)
                                    Text(DateFormatting.presenceText(online: isOnline, lastSeenAt: lastSeenAt))
                                        .font(.caption.weight(.medium))
                                        .foregroundStyle(isOnline ? FrostTheme.emerald : muted)
                                }
                                .padding(.top, 2)
                            }
                        }

                        if !statusText.isEmpty {
                            Text(statusText)
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(accent)
                                .padding(.horizontal, 12)
                                .padding(.vertical, 5)
                                .background(elevated, in: Capsule())
                        }

                        if !bioText.isEmpty {
                            Text(bioText)
                                .font(.subheadline)
                                .foregroundStyle(ink.opacity(0.9))
                                .multilineTextAlignment(.center)
                                .padding(.horizontal, 16)
                        }
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.top, 10)

                    if !isSelf {
                        actionSection
                    }

                    Divider().background(border)

                    VStack(alignment: .leading, spacing: 10) {
                        HStack {
                            Text(i18n.string(for: "profile.visiblePosts"))
                                .font(.headline)
                                .foregroundStyle(ink)
                            Spacer()
                            Text("\(visiblePosts.count)")
                                .font(.caption.bold())
                                .foregroundStyle(accent)
                        }

                        if visiblePosts.isEmpty {
                            Text(i18n.string(for: "profile.noVisiblePosts"))
                                .font(.footnote)
                                .foregroundStyle(muted)
                                .padding(.vertical, 16)
                        } else {
                            ForEach(visiblePosts) { post in
                                VStack(alignment: .leading, spacing: 8) {
                                    HStack {
                                        Text(i18n.string(for: "post.moment"))
                                            .font(.caption2.bold())
                                            .foregroundStyle(accent)
                                        Spacer()
                                        if post.editedAt != nil {
                                            Text(i18n.string(for: "home.edited"))
                                                .font(.caption2)
                                                .foregroundStyle(muted)
                                        }
                                    }
                                    ForEach(post.attachments) { att in
                                        if att.kind == "image", let data = vm.mediaCache[att.id], let img = UIImage(data: data) {
                                            Image(uiImage: img)
                                                .resizable()
                                                .scaledToFill()
                                                .frame(maxWidth: .infinity, maxHeight: 220)
                                                .clipped()
                                                .clipShape(RoundedRectangle(cornerRadius: 12))
                                        }
                                    }
                                    if !post.text.isEmpty {
                                        Text(post.text)
                                            .font(.subheadline)
                                            .foregroundStyle(ink)
                                    }
                                    HStack(spacing: 14) {
                                        Label("\(post.warmedByMe ? 1 : 0)", systemImage: post.warmedByMe ? "heart.fill" : "heart")
                                            .font(.caption)
                                            .foregroundStyle(post.warmedByMe ? accent : muted)
                                        Label("\(post.comments.count)", systemImage: "bubble.right")
                                            .font(.caption)
                                            .foregroundStyle(muted)
                                    }
                                }
                                .padding(14)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(elevated.opacity(0.92), in: RoundedRectangle(cornerRadius: 14))
                            }
                        }
                    }
                }
                .padding(16)
            }
        }
        .navigationTitle(resolvedHandle.isEmpty ? i18n.string(for: "profile.title") : "@\(resolvedHandle)")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.hidden, for: .tabBar)
        .navigationDestination(isPresented: Binding(get: { openedConv != nil }, set: { if !$0 { openedConv = nil } })) {
            if let conv = openedConv {
                ChatThreadView(vm: vm, conversation: conv)
            }
        }
        .fullScreenCover(item: $viewingEmber) { ember in
            EmberViewerSheet(vm: vm, ember: ember, filterAuthorId: resolvedUserId.isEmpty ? nil : resolvedUserId)
        }
        .sheet(isPresented: $showSafety) {
            SafetyNumberSheet(handle: vm.safetyPeerHandle, digits: vm.safetyNumbers)
        }
        .alert(i18n.tf("profile.confirmUnfriend", resolvedHandle), isPresented: $confirmUnfriend) {
            Button(i18n.string(for: "friends.unfriend"), role: .destructive) {
                if let f = friendRecord {
                    Task { await vm.removeFriend(f.id) }
                }
            }
            Button(i18n.string(for: "common.cancel"), role: .cancel) {}
        }
        .alert(i18n.tf("profile.confirmBlock", resolvedHandle), isPresented: $confirmBlock) {
            Button(i18n.string(for: "friends.block"), role: .destructive) {
                if !resolvedUserId.isEmpty {
                    Task {
                        await vm.blockUser(resolvedUserId)
                        dismiss()
                    }
                }
            }
            Button(i18n.string(for: "common.cancel"), role: .cancel) {}
        }
        .task {
            if !isSelf && friendRecord == nil && !resolvedHandle.isEmpty {
                lookupInfo = await vm.fetchLookupUser(resolvedHandle)
            }
        }
    }

    @ViewBuilder
    private var actionSection: some View {
        if let f = friendRecord {
            VStack(spacing: 10) {
                Button {
                    Task {
                        if let conv = await vm.startDm(friend: f) {
                            openedConv = conv
                        }
                    }
                } label: {
                    Label(i18n.string(for: "common.message"), systemImage: "paperplane.fill")
                        .font(.subheadline.weight(.semibold))
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 10)
                }
                .buttonStyle(.borderedProminent)
                .tint(FrostTheme.sapphire)

                HStack(spacing: 10) {
                    Button {
                        Task { await vm.setInnerCircle(f.id, inner: !f.innerCircle) }
                    } label: {
                        Label(
                            f.innerCircle ? i18n.string(for: "friends.removeInner") : i18n.string(for: "friends.innerCircle"),
                            systemImage: f.innerCircle ? "star.fill" : "star"
                        )
                        .font(.caption.weight(.semibold))
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 8)
                    }
                    .buttonStyle(.bordered)
                    .tint(f.innerCircle ? FrostTheme.sapphireSoft : .primary)

                    Button {
                        vm.showSafetyNumber(f)
                        showSafety = true
                    } label: {
                        Label(i18n.string(for: "friends.safetyNumber"), systemImage: "checkmark.shield")
                            .font(.caption.weight(.semibold))
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 8)
                    }
                    .buttonStyle(.bordered)
                }

                HStack(spacing: 10) {
                    Button {
                        confirmUnfriend = true
                    } label: {
                        Label(i18n.string(for: "friends.unfriend"), systemImage: "person.badge.minus")
                            .font(.caption.weight(.semibold))
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 8)
                    }
                    .buttonStyle(.bordered)

                    Button(role: .destructive) {
                        confirmBlock = true
                    } label: {
                        Label(i18n.string(for: "friends.block"), systemImage: "hand.raised")
                            .font(.caption.weight(.semibold))
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 8)
                    }
                    .buttonStyle(.bordered)
                }
            }
        } else {
            HStack(spacing: 10) {
                if let reqId = lookupInfo?.incomingRequestId ?? vm.incoming.first(where: { $0.handle.lowercased() == resolvedHandle.lowercased() })?.requestId {
                    Button {
                        Task { await vm.acceptRequest(reqId) }
                    } label: {
                        Label(i18n.string(for: "friends.accept"), systemImage: "person.badge.plus")
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(FrostTheme.sapphire)
                } else if hasOutgoingRequest {
                    Text(i18n.string(for: "friends.requestSent"))
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 10)
                        .background(FrostTheme.elevated, in: RoundedRectangle(cornerRadius: 10))
                } else if !resolvedHandle.isEmpty {
                    Button {
                        Task {
                            await vm.sendFriendRequest(resolvedHandle)
                            lookupInfo = await vm.fetchLookupUser(resolvedHandle)
                        }
                    } label: {
                        Label(i18n.string(for: "friends.addFriend"), systemImage: "person.badge.plus")
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(FrostTheme.sapphire)
                }

                if !resolvedUserId.isEmpty {
                    Button(role: .destructive) {
                        confirmBlock = true
                    } label: {
                        Label(i18n.string(for: "friends.block"), systemImage: "hand.raised")
                    }
                    .buttonStyle(.bordered)
                }
            }
        }
    }
}

struct WarmersSheet: View {
    @ObservedObject var vm: VestenViewModel
    let warmers: [MomentWarmView]
    @ObservedObject private var i18n = I18n.shared
    @Environment(\.dismiss) private var dismiss
    @State private var profileTarget: UserTarget?

    var body: some View {
        NavigationStack {
            List {
                if warmers.isEmpty {
                    Text(i18n.string(for: "ember.noWarmers")).foregroundStyle(.secondary)
                } else {
                    ForEach(warmers) { warmer in
                        Button {
                            profileTarget = UserTarget(userId: warmer.userId, handle: warmer.handle)
                        } label: {
                            HStack(spacing: 12) {
                                AvatarView(name: warmer.handle, size: 38, avatarData: vm.avatarCache[warmer.userId])
                                Text("@\(warmer.handle)")
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(.white)
                                Spacer()
                                Text(warmer.emoji)
                            }
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            .navigationTitle(i18n.string(for: "ember.warmers"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button(i18n.string(for: "common.done")) { dismiss() }
                }
            }
            .sheet(item: $profileTarget) { target in
                UserProfileView(vm: vm, target: target, presentedAsSheet: true)
            }
        }
        .preferredColorScheme(ThemeManager.shared.preferredColorScheme)
    }
}
