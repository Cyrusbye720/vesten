import AVFoundation
import PhotosUI
import SwiftUI
import UIKit

struct AvatarView: View {
    let name: String
    var size: CGFloat = 42
    var ringActive = false
    var online = false
    var avatarData: Data?

    private var initials: String {
        let clean = name.replacingOccurrences(of: "@", with: "").trimmingCharacters(in: .whitespaces)
        return String(clean.prefix(2)).uppercased().isEmpty ? "V" : String(clean.prefix(2)).uppercased()
    }

    var body: some View {
        ZStack(alignment: .bottomTrailing) {
            ZStack {
                Circle().fill(
                    LinearGradient(
                        colors: [FrostTheme.elevated, FrostTheme.sapphire.opacity(0.42)],
                        startPoint: .topLeading,
                        endPoint: .bottomTrailing
                    )
                )
                if let data = avatarData, let uiImage = UIImage(data: data) {
                    Image(uiImage: uiImage).resizable().scaledToFill().clipShape(Circle())
                } else {
                    Text(initials)
                        .font(.system(size: size * 0.34, weight: .semibold))
                        .foregroundStyle(.white)
                }
            }
            .frame(width: size, height: size)
            .padding(ringActive ? 3 : 0)
            .overlay {
                if ringActive { Circle().strokeBorder(FrostTheme.storyGradient, lineWidth: 2.5) }
            }
            if online {
                Circle()
                    .fill(FrostTheme.emerald)
                    .frame(width: max(9, size * 0.24), height: max(9, size * 0.24))
                    .overlay(Circle().stroke(FrostTheme.void, lineWidth: 2))
            }
        }
    }
}

struct AuthView: View {
    @ObservedObject var vm: VestenViewModel
    @ObservedObject private var i18n = I18n.shared
    @ObservedObject private var themes = ThemeManager.shared
    @State private var mode = 0
    @State private var handle = ""
    @State private var displayName = ""
    @State private var password = ""
    @State private var showRecover = false

    var body: some View {
        let palette = themes.activePalette
        let accent = Color(vestenHex: palette.accent)
        let surface = Color(vestenHex: palette.surface)
        let elevated = Color(vestenHex: palette.elevated)
        let border = Color(vestenHex: palette.border)
        let ink = Color(vestenHex: palette.ink)
        let muted = Color(vestenHex: palette.inkMuted)

        ZStack {
            FrostAmbientBackground()
            GeometryReader { geo in
                ScrollView {
                    VStack(spacing: 14) {
                        ZStack {
                            RoundedRectangle(cornerRadius: 20)
                                .fill(surface)
                                .frame(width: 78, height: 78)
                                .overlay(
                                    RoundedRectangle(cornerRadius: 20)
                                        .strokeBorder(border, lineWidth: 1)
                                )
                            Image("VestenMark")
                                .resizable()
                                .scaledToFit()
                                .frame(width: 56, height: 56)
                        }
                        Text(i18n.string(for: "app.name"))
                            .font(.largeTitle.bold())
                            .foregroundStyle(ink)
                        Text(i18n.string(for: "app.tagline"))
                            .font(.subheadline)
                            .foregroundStyle(muted)
                            .multilineTextAlignment(.center)
                        Picker("Mode", selection: $mode) {
                            Text(i18n.string(for: "auth.signIn")).tag(0)
                            Text(i18n.string(for: "auth.createAccount")).tag(1)
                        }
                        .pickerStyle(.segmented)
                        if let err = vm.errorMessage {
                            Text(err)
                                .font(.footnote)
                                .foregroundStyle(FrostTheme.crimson)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .padding(10)
                                .background(FrostTheme.crimson.opacity(0.14), in: RoundedRectangle(cornerRadius: 10))
                        }
                        TextField(i18n.string(for: "auth.handle"), text: $handle)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .onChange(of: handle) { val in
                                if mode == 1 { Task { await vm.checkHandleAvailable(val) } }
                            }
                            .padding(12)
                            .background(elevated, in: RoundedRectangle(cornerRadius: 12))
                        if mode == 1, let avail = vm.handleAvailable {
                            Text(avail ? i18n.string(for: "auth.available") : (vm.handleReason ?? i18n.string(for: "auth.taken")))
                                .font(.caption)
                                .foregroundStyle(avail ? FrostTheme.emerald : FrostTheme.crimson)
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                        if mode == 1 {
                            TextField(i18n.string(for: "auth.displayName"), text: $displayName)
                                .padding(12)
                                .background(elevated, in: RoundedRectangle(cornerRadius: 12))
                        }
                        SecureField(i18n.string(for: "auth.password"), text: $password)
                            .padding(12)
                            .background(elevated, in: RoundedRectangle(cornerRadius: 12))
                        Button {
                            Task {
                                if mode == 0 { await vm.signIn(handleInput: handle, password: password) }
                                else { await vm.register(handleInput: handle, displayNameInput: displayName, password: password) }
                            }
                        } label: {
                            if vm.busy {
                                ProgressView().tint(.white).frame(maxWidth: .infinity).frame(height: 24)
                            } else {
                                Text(mode == 0 ? i18n.string(for: "auth.signIn") : i18n.string(for: "auth.createAccount"))
                                    .fontWeight(.semibold)
                                    .frame(maxWidth: .infinity)
                                    .frame(height: 24)
                            }
                        }
                        .buttonStyle(.borderedProminent)
                        .tint(accent)
                        .controlSize(.large)
                        .disabled(vm.busy)
                        if mode == 0 {
                            Button(i18n.string(for: "auth.forgot")) { showRecover = true }
                                .font(.footnote)
                                .foregroundStyle(accent)
                        }
                    }
                    .padding(24)
                    .frame(minHeight: geo.size.height, alignment: .center)
                }
                .scrollDismissesKeyboard(.interactively)
            }
        }
        .sheet(isPresented: $showRecover) { RecoverAccountView(vm: vm) }
    }
}

struct RecoveryCodesView: View {
    let codes: [String]
    let onDone: () -> Void
    @ObservedObject private var i18n = I18n.shared

    var body: some View {
        NavigationStack {
            List {
                Section(i18n.string(for: "recovery.offline")) {
                    ForEach(codes, id: \.self) { Text($0).font(.system(.body, design: .monospaced)) }
                }
            }
            .navigationTitle("Recovery Codes")
            .safeAreaInset(edge: .bottom) {
                Button(i18n.string(for: "recovery.saved"), action: onDone)
                    .buttonStyle(.borderedProminent)
                    .tint(FrostTheme.sapphire)
                    .frame(maxWidth: .infinity)
                    .padding()
            }
        }
    }
}

struct HomeFeedView: View {
    @ObservedObject var vm: VestenViewModel
    @Binding var tab: Int
    @ObservedObject private var i18n = I18n.shared

    @State private var homePage = 0
    @State private var commentTarget: MomentView?
    @State private var commentText = ""
    @State private var editTarget: MomentView?
    @State private var editText = ""
    @State private var showEmberCapture = false
    @State private var viewingEmber: MomentView?
    @State private var viewingPhoto: IdentifiableImageData?
    @State private var profileTarget: UserTarget?
    @State private var warmersTarget: [MomentWarmView]?
    @State private var showWarmersSheet = false
    @State private var showCreateCrew = false
    @State private var showJoinCrew = false
    @State private var pushConv: ConversationView?

    private var embers: [MomentView] { vm.moments.filter { $0.kind == "ember" } }
    private var feed: [MomentView] { vm.moments.filter { $0.kind == "moment" } }

    var body: some View {
        NavigationStack {
            ZStack {
                FrostAmbientBackground(opacity: homePage == 0 ? 0.72 : 0.48)
                TabView(selection: $homePage) {
                    feedScrollContent
                        .tag(0)
                    ChatsInboxView(
                        vm: vm,
                        onOpenConversation: { conv in pushConv = conv },
                        onOpenUser: { target in profileTarget = target }
                    )
                    .tag(1)
                }
                .tabViewStyle(.page(indexDisplayMode: .never))
            }
            .navigationBarTitleDisplayMode(.inline)
            .toolbar(homePage == 1 ? .hidden : .visible, for: .tabBar)
            .toolbar {
                if homePage == 0 {
                    ToolbarItem(placement: .topBarLeading) {
                        HStack(spacing: 8) {
                            Image("VestenMark")
                                .resizable()
                                .scaledToFit()
                                .frame(width: 26, height: 26)
                            Text(i18n.string(for: "app.name"))
                                .font(.headline.bold())
                                .foregroundStyle(.white)
                        }
                    }
                    ToolbarItemGroup(placement: .topBarTrailing) {
                        if vm.isSyncing {
                            ProgressView()
                                .scaleEffect(0.75)
                        } else {
                            Button {
                                Task { await vm.refreshAll() }
                            } label: {
                                Image(systemName: "arrow.clockwise")
                                    .foregroundStyle(.white)
                            }
                        }
                        NavigationLink(destination: NotificationsView(vm: vm)) {
                            ZStack(alignment: .topTrailing) {
                                Image(systemName: vm.unreadNotifications > 0 ? "bell.badge.fill" : "bell")
                                    .foregroundStyle(.white)
                                if vm.unreadNotifications > 0 {
                                    Text("\(min(vm.unreadNotifications, 99))")
                                        .font(.system(size: 9, weight: .bold))
                                        .foregroundStyle(.white)
                                        .padding(.horizontal, 4)
                                        .padding(.vertical, 1)
                                        .background(FrostTheme.sapphire, in: Capsule())
                                        .offset(x: 7, y: -5)
                                }
                            }
                        }
                        NavigationLink(destination: PlansView(vm: vm)) {
                            Image(systemName: "calendar")
                                .foregroundStyle(.white)
                        }
                    }
                } else {
                    ToolbarItem(placement: .topBarLeading) {
                        Button {
                            withAnimation(.easeInOut(duration: 0.25)) {
                                homePage = 0
                            }
                        } label: {
                            HStack(spacing: 4) {
                                Image(systemName: "chevron.left")
                                    .font(.subheadline.weight(.semibold))
                                Text(i18n.string(for: "chat.messages"))
                                    .font(.headline)
                            }
                            .foregroundStyle(.white)
                        }
                    }
                    ToolbarItemGroup(placement: .topBarTrailing) {
                        Button { showJoinCrew = true } label: { Image(systemName: "link") }
                        Button { showCreateCrew = true } label: { Image(systemName: "person.2.badge.gearshape") }
                    }
                }
            }
            .navigationDestination(isPresented: Binding(get: { profileTarget != nil }, set: { if !$0 { profileTarget = nil } })) {
                if let target = profileTarget {
                    UserProfileView(vm: vm, target: target)
                }
            }
            .navigationDestination(isPresented: Binding(get: { pushConv != nil }, set: { if !$0 { pushConv = nil } })) {
                if let conv = pushConv {
                    ChatThreadView(vm: vm, conversation: conv)
                }
            }
            .fullScreenCover(isPresented: $showEmberCapture) {
                EmberCaptureView(vm: vm)
            }
            .fullScreenCover(item: $viewingEmber) { ember in
                EmberViewerSheet(vm: vm, ember: ember)
            }
            .fullScreenCover(item: $viewingPhoto) { item in
                FullScreenImageViewer(imageData: item.data)
            }
            .sheet(isPresented: $showWarmersSheet) {
                WarmersSheet(vm: vm, warmers: warmersTarget ?? [])
            }
            .sheet(isPresented: $showCreateCrew) {
                CreateCrewSheet(vm: vm) { conv in pushConv = conv }
            }
            .sheet(isPresented: $showJoinCrew) {
                JoinCrewSheet(vm: vm) { conv in pushConv = conv }
            }
            .alert(i18n.string(for: "home.editMoment"), isPresented: Binding(get: { editTarget != nil }, set: { if !$0 { editTarget = nil } })) {
                TextField("Text", text: $editText)
                Button(i18n.string(for: "common.save")) {
                    if let target = editTarget { Task { await vm.editMoment(target, newText: editText) } }
                    editTarget = nil
                }
                Button(i18n.string(for: "common.cancel"), role: .cancel) { editTarget = nil }
            }
        }
    }

    private var feedScrollContent: some View {
        ScrollView {
            LazyVStack(spacing: 0) {
                if let update = vm.updateAvailable {
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            Image(systemName: "arrow.down.circle.fill").foregroundStyle(FrostTheme.sapphireSoft)
                            Text(i18n.tf("home.updateAvailable", update.version ?? ""))
                                .font(.subheadline.weight(.semibold))
                            Spacer()
                            if let link = update.url, let url = URL(string: link) {
                                Link(i18n.string(for: "home.update"), destination: url)
                                    .font(.subheadline.weight(.bold))
                                    .foregroundStyle(FrostTheme.glacier)
                            }
                        }
                        if let notes = update.notes {
                            let lines = notes
                                .components(separatedBy: .newlines)
                                .map { $0.trimmingCharacters(in: .whitespaces) }
                                .map { $0.trimmingCharacters(in: CharacterSet(charactersIn: "#-* ")) }
                                .filter { $0.count > 3 }
                                .prefix(3)
                            if !lines.isEmpty {
                                Text(lines.joined(separator: "\n"))
                                    .font(.footnote)
                                    .foregroundStyle(FrostTheme.muted)
                            }
                        }
                    }
                    .padding(12)
                    .background(FrostTheme.elevated.opacity(0.88), in: RoundedRectangle(cornerRadius: 12))
                    .padding(.horizontal)
                    .padding(.top, 8)
                }

                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 14) {
                        Button {
                            showEmberCapture = true
                        } label: {
                            VStack(spacing: 4) {
                                ZStack {
                                    Circle()
                                        .fill(FrostTheme.elevated.opacity(0.9))
                                        .frame(width: 62, height: 62)
                                        .overlay(
                                            Circle()
                                                .strokeBorder(FrostTheme.sapphireSoft.opacity(0.55), lineWidth: 1.5)
                                        )
                                    Image(systemName: "plus")
                                        .font(.title3.weight(.semibold))
                                        .foregroundStyle(FrostTheme.glacier)
                                }
                                Text(i18n.string(for: "home.yourEmber"))
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                            }
                        }
                        .buttonStyle(.plain)

                        ForEach(embers) { ember in
                            VStack(spacing: 4) {
                                Button {
                                    viewingEmber = ember
                                } label: {
                                    AvatarView(
                                        name: ember.authorHandle,
                                        size: 58,
                                        ringActive: true,
                                        avatarData: vm.avatarCache[ember.authorId]
                                    )
                                }
                                .buttonStyle(.plain)
                                Button {
                                    profileTarget = UserTarget(userId: ember.authorId, handle: ember.authorHandle)
                                } label: {
                                    Text(ember.authorHandle)
                                        .font(.caption2)
                                        .foregroundStyle(.white)
                                        .lineLimit(1)
                                        .frame(width: 64)
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }
                    .padding(.horizontal, 14)
                    .padding(.vertical, 12)
                }

                Divider().background(FrostTheme.border.opacity(0.5))

                if feed.isEmpty {
                    if vm.isSyncing {
                        ProgressView()
                            .padding(48)
                    } else {
                        VStack(spacing: 10) {
                            Text(i18n.string(for: "home.noMoments")).font(.headline).foregroundStyle(.white)
                            Text(i18n.string(for: "home.noMomentsHint")).font(.footnote).foregroundStyle(.secondary)
                            Button(i18n.string(for: "home.newPost")) { tab = 2 }
                                .buttonStyle(.borderedProminent)
                                .tint(FrostTheme.sapphire)
                        }
                        .padding(40)
                    }
                }

                ForEach(feed) { moment in
                    momentCard(moment)
                }

                if vm.momentsNextToken != nil {
                    Button(i18n.string(for: "home.loadMore")) {
                        Task { await vm.loadMoreMoments() }
                    }
                    .buttonStyle(.bordered)
                    .padding()
                }
            }
        }
        .refreshable { await vm.refreshAll() }
    }

    private func momentCard(_ moment: MomentView) -> some View {
        let isMine = moment.authorId == vm.userId
        let friendOnline = vm.friends.first(where: { $0.id == moment.authorId })?.online ?? false
        return VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 10) {
                Button {
                    profileTarget = UserTarget(userId: moment.authorId, handle: moment.authorHandle)
                } label: {
                    HStack(spacing: 10) {
                        AvatarView(
                            name: moment.authorHandle,
                            size: 36,
                            online: friendOnline,
                            avatarData: vm.avatarCache[moment.authorId]
                        )
                        VStack(alignment: .leading, spacing: 1) {
                            Text("@\(moment.authorHandle)")
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(.white)
                            let editedSuffix = moment.editedAt != nil ? " (\(i18n.string(for: "home.edited")))" : ""
                            Text("\(moment.audience.capitalized)\(editedSuffix)")
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                        }
                    }
                }
                .buttonStyle(.plain)
                Spacer()
                if isMine {
                    Menu {
                        Button(i18n.string(for: "common.edit")) { editText = moment.text; editTarget = moment }
                        Button(i18n.string(for: "common.archive")) { Task { await vm.archiveMoment(id: moment.id, archived: true) } }
                        Button(i18n.string(for: "common.delete"), role: .destructive) { Task { await vm.deleteMoment(id: moment.id) } }
                    } label: {
                        Image(systemName: "ellipsis").foregroundStyle(.secondary)
                    }
                }
            }
            .padding(.horizontal, 14)

            if !moment.text.isEmpty {
                Text(moment.text)
                    .font(.body)
                    .foregroundStyle(.white)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(16)
                    .background(FrostTheme.elevated.opacity(0.68), in: RoundedRectangle(cornerRadius: 14))
                    .padding(.horizontal, 14)
            }

            ForEach(moment.attachments) { att in
                if att.kind == "image", let data = vm.mediaCache[att.id], let img = UIImage(data: data) {
                    Button {
                        viewingPhoto = IdentifiableImageData(id: att.id, data: data)
                    } label: {
                        Image(uiImage: img)
                            .resizable()
                            .scaledToFill()
                            .frame(maxWidth: .infinity, maxHeight: 280)
                            .clipped()
                            .clipShape(RoundedRectangle(cornerRadius: 14))
                            .padding(.horizontal, 14)
                    }
                    .buttonStyle(.plain)
                }
            }

            HStack(spacing: 14) {
                Button { Task { await vm.toggleWarm(moment) } } label: {
                    Image(systemName: moment.warmedByMe ? "heart.fill" : "heart")
                        .foregroundStyle(moment.warmedByMe ? FrostTheme.sapphireSoft : .white)
                }
                Button { commentTarget = moment; commentText = "" } label: {
                    Image(systemName: "bubble.right").foregroundStyle(.white)
                }
                Text(i18n.tf("home.replies", moment.comments.count))
                    .font(.caption)
                    .foregroundStyle(.secondary)
                Spacer()
                if isMine && !moment.warms.isEmpty {
                    HStack(spacing: 4) {
                        Text(i18n.string(for: "home.warmedBy"))
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                        ForEach(moment.warms.prefix(2)) { warmer in
                            Button {
                                profileTarget = UserTarget(userId: warmer.userId, handle: warmer.handle)
                            } label: {
                                Text("@\(warmer.handle)")
                                    .font(.caption2.weight(.semibold))
                                    .foregroundStyle(FrostTheme.sapphireSoft)
                            }
                            .buttonStyle(.plain)
                        }
                        if moment.warms.count > 2 {
                            Button {
                                warmersTarget = moment.warms
                                showWarmersSheet = true
                            } label: {
                                Text("+\(moment.warms.count - 2)")
                                    .font(.caption2.bold())
                                    .foregroundStyle(FrostTheme.glacier)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .onTapGesture {
                        warmersTarget = moment.warms
                        showWarmersSheet = true
                    }
                }
            }
            .padding(.horizontal, 16)

            ForEach(moment.comments) { cm in
                HStack(alignment: .top, spacing: 6) {
                    Button {
                        profileTarget = UserTarget(userId: cm.authorId, handle: cm.authorHandle)
                    } label: {
                        Text("@\(cm.authorHandle)")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(FrostTheme.sapphireSoft)
                    }
                    .buttonStyle(.plain)
                    Text(cm.text)
                        .font(.caption)
                        .foregroundStyle(.white)
                    Spacer()
                    if isMine || cm.authorId == vm.userId {
                        Button { Task { await vm.deleteComment(momentId: moment.id, commentId: cm.id) } } label: {
                            Image(systemName: "xmark").font(.caption2).foregroundStyle(.secondary)
                        }
                    }
                }
                .padding(.horizontal, 16)
            }

            if commentTarget?.id == moment.id {
                HStack {
                    TextField(i18n.string(for: "home.addReply"), text: $commentText)
                        .padding(8)
                        .background(FrostTheme.elevated, in: Capsule())
                    Button(i18n.string(for: "home.post")) {
                        let body = commentText; commentTarget = nil; commentText = ""
                        Task { await vm.addComment(moment, text: body) }
                    }
                }
                .padding(.horizontal, 14)
            }

            Divider().background(FrostTheme.border.opacity(0.45)).padding(.top, 6)
        }
        .padding(.top, 10)
    }
}

struct FriendsView: View {
    @ObservedObject var vm: VestenViewModel
    @ObservedObject private var i18n = I18n.shared
    @State private var query = ""
    @State private var openedConv: ConversationView?
    @State private var profileTarget: UserTarget?
    @State private var showSafety = false

    var body: some View {
        NavigationStack {
            ZStack {
                FrostAmbientBackground(opacity: 0.45)
                List {
                    Section {
                        HStack {
                            TextField(i18n.string(for: "friends.addByHandle"), text: $query)
                                .textInputAutocapitalization(.never)
                                .autocorrectionDisabled()
                                .onChange(of: query) { v in Task { await vm.lookupUser(v) } }
                            Button(i18n.string(for: "common.add")) {
                                let target = query; query = ""
                                Task { await vm.sendFriendRequest(target) }
                            }
                            .buttonStyle(.borderedProminent)
                            .tint(FrostTheme.sapphire)
                        }
                        if let found = vm.lookupResult, !found.isSelf {
                            Button {
                                profileTarget = UserTarget(userId: found.id, handle: found.handle)
                            } label: {
                                let status = found.isFriend
                                    ? i18n.string(for: "friends.already")
                                    : (found.outgoingRequestId != nil ? i18n.string(for: "friends.requestSent") : i18n.string(for: "friends.readyToAdd"))
                                Text("@\(found.handle): \(status)")
                                    .font(.caption)
                                    .foregroundStyle(FrostTheme.sapphireSoft)
                            }
                            .buttonStyle(.plain)
                        }
                    }

                    if !vm.incoming.isEmpty {
                        Section(i18n.string(for: "friends.incoming")) {
                            ForEach(vm.incoming) { req in
                                HStack {
                                    Button {
                                        profileTarget = UserTarget(userId: req.id, handle: req.handle)
                                    } label: {
                                        HStack {
                                            AvatarView(name: req.handle, size: 38)
                                            Text("@\(req.handle)").font(.subheadline.weight(.semibold)).foregroundStyle(.white)
                                        }
                                    }
                                    .buttonStyle(.plain)
                                    Spacer()
                                    Button(i18n.string(for: "friends.accept")) { Task { await vm.acceptRequest(req.requestId) } }
                                        .buttonStyle(.bordered)
                                    Button(i18n.string(for: "friends.decline")) { Task { await vm.declineRequest(req.requestId) } }
                                        .foregroundStyle(FrostTheme.crimson)
                                }
                            }
                        }
                    }

                    if !vm.outgoing.isEmpty {
                        Section(i18n.string(for: "friends.outgoing")) {
                            ForEach(vm.outgoing) { req in
                                Button {
                                    profileTarget = UserTarget(userId: req.id, handle: req.handle)
                                } label: {
                                    Text(i18n.tf("friends.pending", req.handle))
                                        .font(.caption)
                                        .foregroundStyle(.secondary)
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }

                    Section(i18n.tf("friends.circle", vm.friends.count)) {
                        ForEach(vm.friends) { f in
                            VStack(alignment: .leading, spacing: 8) {
                                HStack {
                                    Button {
                                        profileTarget = UserTarget(userId: f.id, handle: f.handle)
                                    } label: {
                                        HStack {
                                            AvatarView(name: f.displayName, size: 40, online: f.online, avatarData: vm.avatarCache[f.id])
                                            VStack(alignment: .leading, spacing: 1) {
                                                Text(f.displayName).font(.subheadline.weight(.semibold)).foregroundStyle(.white)
                                                Text("@\(f.handle)").font(.caption).foregroundStyle(.secondary)
                                                Text(DateFormatting.presenceText(online: f.online, lastSeenAt: f.lastSeenAt))
                                                    .font(.caption2)
                                                    .foregroundStyle(f.online ? FrostTheme.emerald : .secondary)
                                            }
                                        }
                                    }
                                    .buttonStyle(.plain)
                                    Spacer()
                                    Button(i18n.string(for: "common.message")) {
                                        Task { if let conv = await vm.startDm(friend: f) { openedConv = conv } }
                                    }
                                    .buttonStyle(.bordered)
                                }
                                HStack(spacing: 14) {
                                    Button { Task { await vm.setInnerCircle(f.id, inner: !f.innerCircle) } } label: {
                                        Image(systemName: f.innerCircle ? "star.fill" : "star")
                                            .foregroundStyle(f.innerCircle ? FrostTheme.sapphireSoft : .secondary)
                                    }
                                    Button { vm.showSafetyNumber(f); showSafety = true } label: { Image(systemName: "checkmark.shield") }
                                    Button { Task { await vm.removeFriend(f.id) } } label: { Image(systemName: "person.badge.minus") }
                                    Button { Task { await vm.blockUser(f.id) } } label: { Image(systemName: "hand.raised").foregroundStyle(FrostTheme.crimson) }
                                }
                                .font(.subheadline)
                            }
                            .padding(.vertical, 4)
                        }
                    }
                }
                .scrollContentBackground(.hidden)
            }
            .navigationTitle(i18n.string(for: "friends.title"))
            .navigationDestination(isPresented: Binding(get: { openedConv != nil }, set: { if !$0 { openedConv = nil } })) {
                if let conv = openedConv { ChatThreadView(vm: vm, conversation: conv) }
            }
            .navigationDestination(isPresented: Binding(get: { profileTarget != nil }, set: { if !$0 { profileTarget = nil } })) {
                if let target = profileTarget { UserProfileView(vm: vm, target: target) }
            }
            .sheet(isPresented: $showSafety) {
                SafetyNumberSheet(handle: vm.safetyPeerHandle, digits: vm.safetyNumbers)
            }
        }
    }
}

struct CreatePostView: View {
    @ObservedObject var vm: VestenViewModel
    @Binding var tab: Int
    @ObservedObject private var i18n = I18n.shared
    @State private var kind = "moment"
    @State private var audience = "friends"
    @State private var selectedCrewId: String?
    @State private var text = ""
    @State private var ttl = 24
    @State private var pickedItems: [PhotosPickerItem] = []
    @State private var photoData: [Data] = []
    @State private var showCamera = false

    private var cameraAvailable: Bool {
        AVCaptureDevice.default(for: .video) != nil
    }

    var body: some View {
        let crews = vm.conversations.filter { $0.type == "crew" }
        NavigationStack {
            ZStack {
                FrostAmbientBackground(opacity: 0.4)
                Form {
                    Picker(i18n.string(for: "post.kind"), selection: $kind) {
                        Text(i18n.string(for: "post.moment")).tag("moment")
                        Text(i18n.string(for: "post.ember")).tag("ember")
                    }
                    .pickerStyle(.segmented)
                    if kind == "ember" {
                        Picker(i18n.string(for: "common.duration"), selection: $ttl) {
                            Text("1h").tag(1); Text("6h").tag(6); Text("24h").tag(24); Text("72h").tag(72)
                        }
                        .pickerStyle(.segmented)
                    }
                    Picker(i18n.string(for: "common.audience"), selection: $audience) {
                        Text(i18n.string(for: "audience.friends")).tag("friends")
                        Text(i18n.string(for: "audience.inner")).tag("inner")
                        if !crews.isEmpty { Text(i18n.string(for: "audience.crew")).tag("crew") }
                        Text(i18n.string(for: "audience.onlyMe")).tag("only_me")
                    }
                    if audience == "crew" && !crews.isEmpty {
                        Picker(i18n.string(for: "audience.crew"), selection: $selectedCrewId) {
                            ForEach(crews) { c in Text(c.title).tag(Optional(c.id)) }
                        }
                    }
                    TextEditor(text: $text).frame(height: 150)
                    if cameraAvailable && photoData.count < 4 {
                        Button {
                            showCamera = true
                        } label: {
                            Label(i18n.string(for: "post.takePhoto"), systemImage: "camera")
                        }
                    }
                    PhotosPicker(selection: $pickedItems, maxSelectionCount: 4, matching: .images) {
                        Label(i18n.tf("post.addPhotos", photoData.count), systemImage: "photo.on.rectangle")
                    }
                    .onChange(of: pickedItems) { items in
                        Task {
                            var loaded: [Data] = []
                            for item in items {
                                if let d = try? await item.loadTransferable(type: Data.self) {
                                    loaded.append(vm.normalizedJpegData(d))
                                }
                            }
                            photoData = loaded
                        }
                    }
                    if !photoData.isEmpty {
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 8) {
                                ForEach(Array(photoData.enumerated()), id: \.offset) { idx, data in
                                    if let img = UIImage(data: data) {
                                        ZStack(alignment: .topTrailing) {
                                            Image(uiImage: img)
                                                .resizable()
                                                .scaledToFill()
                                                .frame(width: 72, height: 72)
                                                .clipped()
                                                .clipShape(RoundedRectangle(cornerRadius: 10))
                                            Button {
                                                photoData.remove(at: idx)
                                            } label: {
                                                Image(systemName: "xmark.circle.fill")
                                                    .foregroundStyle(.white, FrostTheme.void)
                                            }
                                            .offset(x: 4, y: -4)
                                        }
                                    }
                                }
                            }
                            .padding(.vertical, 4)
                        }
                    }
                    Button(kind == "ember" ? i18n.string(for: "ember.share") : i18n.string(for: "post.shareMoment")) {
                        let body = text; let photos = photoData
                        text = ""; pickedItems = []; photoData = []
                        Task {
                            await vm.createPost(kind: kind, text: body, audience: audience, crewId: audience == "crew" ? (selectedCrewId ?? crews.first?.id) : nil, ttlHours: kind == "ember" ? ttl : nil, photos: photos)
                            tab = 0
                        }
                    }
                    .disabled(text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && photoData.isEmpty)
                }
                .scrollContentBackground(.hidden)
            }
            .navigationTitle(i18n.string(for: "post.newTitle"))
            .sheet(isPresented: $showCamera) {
                InAppCameraSheet { data in
                    if photoData.count < 4 {
                        photoData.append(vm.normalizedJpegData(data))
                    }
                }
                .ignoresSafeArea()
            }
        }
    }
}

struct PlansView: View {
    @ObservedObject var vm: VestenViewModel
    @ObservedObject private var i18n = I18n.shared
    @State private var editing: PlanView?

    var body: some View {
        NavigationStack {
            ZStack {
                FrostAmbientBackground(opacity: 0.4)
                List {
                    if vm.plans.isEmpty {
                        Text(i18n.string(for: "plans.empty")).foregroundStyle(.secondary)
                    } else {
                        ForEach(vm.plans) { plan in
                            VStack(alignment: .leading, spacing: 6) {
                                HStack {
                                    Text(plan.title).font(.headline)
                                    Spacer()
                                    Button { editing = plan } label: { Image(systemName: "pencil") }
                                }
                                Text(i18n.tf("plans.counts", plan.conversationTitle, plan.goingCount, plan.maybeCount))
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                                if !plan.location.isEmpty { Text(plan.location).font(.subheadline).foregroundStyle(.secondary) }
                                if !plan.notes.isEmpty { Text(plan.notes).font(.footnote) }
                                HStack {
                                    Button(i18n.string(for: "plans.going")) { Task { await vm.rsvpPlan(plan, status: "going") } }.buttonStyle(.bordered)
                                    Button(i18n.string(for: "plans.maybe")) { Task { await vm.rsvpPlan(plan, status: "maybe") } }.buttonStyle(.bordered)
                                    Button(i18n.string(for: "plans.cant")) { Task { await vm.rsvpPlan(plan, status: "cant") } }.buttonStyle(.bordered)
                                }
                                ShareLink(i18n.string(for: "plans.addCalendar"), item: vm.planIcs(plan)).font(.caption)
                            }
                            .padding(.vertical, 4)
                        }
                    }
                }
                .scrollContentBackground(.hidden)
            }
            .navigationTitle(i18n.string(for: "plans.title"))
            .sheet(isPresented: Binding(get: { editing != nil }, set: { if !$0 { editing = nil } })) {
                if let p = editing {
                    PlanEditorSheet(sheetTitle: "Edit Plan", title: p.title, location: p.location, notes: p.notes) { t, iso, l, n in
                        Task { await vm.updatePlan(p, title: t, startsAtIso: iso, location: l, notes: n) }
                    }
                }
            }
        }
    }
}

struct ProfileView: View {
    @ObservedObject var vm: VestenViewModel
    @ObservedObject private var i18n = I18n.shared
    @State private var editing = false
    @State private var name = ""
    @State private var bio = ""
    @State private var status = ""
    @State private var avatarItem: PhotosPickerItem?

    private var myPosts: [MomentView] { vm.moments.filter { $0.authorId == vm.userId && $0.kind == "moment" } }

    var body: some View {
        NavigationStack {
            ZStack {
                FrostAmbientBackground(opacity: 0.5)
                ScrollView {
                    VStack(alignment: .leading, spacing: 14) {
                        HStack(spacing: 16) {
                            AvatarView(name: vm.displayName.isEmpty ? vm.handle : vm.displayName, size: 74, avatarData: vm.avatarCache[vm.userId])
                            HStack(spacing: 22) {
                                VStack { Text("\(myPosts.count)").font(.headline); Text(i18n.string(for: "profile.posts")).font(.caption).foregroundStyle(.secondary) }
                                VStack { Text("\(vm.friends.count)").font(.headline); Text(i18n.string(for: "profile.friends")).font(.caption).foregroundStyle(.secondary) }
                                VStack { Text("\(vm.plans.count)").font(.headline); Text(i18n.string(for: "profile.plans")).font(.caption).foregroundStyle(.secondary) }
                            }
                            Spacer()
                        }
                        VStack(alignment: .leading, spacing: 2) {
                            Text(vm.displayName).font(.headline)
                            Text("@\(vm.handle)").font(.subheadline).foregroundStyle(.secondary)
                            if !vm.bio.isEmpty { Text(vm.bio).font(.subheadline).padding(.top, 2) }
                            if !vm.statusText.isEmpty { Text(vm.statusText).font(.caption).foregroundStyle(FrostTheme.sapphireSoft) }
                        }
                        HStack {
                            Button(editing ? i18n.string(for: "common.close") : i18n.string(for: "profile.edit")) {
                                name = vm.displayName; bio = vm.bio; status = vm.statusText; editing.toggle()
                            }
                            .buttonStyle(.bordered)
                            NavigationLink(i18n.string(for: "common.settings")) { AccountSettingsView(vm: vm) }
                                .buttonStyle(.bordered)
                        }
                        HStack {
                            NavigationLink(i18n.string(for: "profile.archived")) { ArchivedMomentsView(vm: vm) }
                                .buttonStyle(.bordered)
                            Button(i18n.string(for: "profile.checkUpdates")) { Task { await vm.checkForUpdates() } }
                                .buttonStyle(.bordered)
                        }
                        if editing {
                            VStack(spacing: 10) {
                                HStack {
                                    PhotosPicker(selection: $avatarItem, matching: .images) {
                                        Text(i18n.string(for: "profile.uploadPhoto"))
                                    }
                                    .buttonStyle(.bordered)
                                    if vm.avatarMediaId != nil {
                                        Button(i18n.string(for: "profile.removePhoto"), role: .destructive) {
                                            Task { await vm.removeAvatar() }
                                        }
                                    }
                                }
                                .onChange(of: avatarItem) { item in
                                    Task {
                                        if let d = try? await item?.loadTransferable(type: Data.self) { await vm.uploadAvatar(d) }
                                    }
                                }
                                TextField(i18n.string(for: "auth.displayName"), text: $name)
                                    .padding(10)
                                    .background(FrostTheme.elevated, in: RoundedRectangle(cornerRadius: 10))
                                TextField(i18n.string(for: "profile.status"), text: $status)
                                    .padding(10)
                                    .background(FrostTheme.elevated, in: RoundedRectangle(cornerRadius: 10))
                                TextField(i18n.string(for: "profile.bio"), text: $bio)
                                    .padding(10)
                                    .background(FrostTheme.elevated, in: RoundedRectangle(cornerRadius: 10))
                                Button(i18n.string(for: "common.save")) {
                                    editing = false
                                    Task { await vm.saveProfile(name: name, bio: bio, status: status) }
                                }
                                .buttonStyle(.borderedProminent)
                                .tint(FrostTheme.sapphire)
                            }
                        }
                        Divider().background(FrostTheme.border.opacity(0.5))
                        Text(i18n.string(for: "profile.yourPosts")).font(.subheadline.weight(.semibold))
                        ForEach(myPosts) { p in
                            Text(p.text.isEmpty ? i18n.string(for: "profile.mediaPost") : p.text)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .padding(14)
                                .background(FrostTheme.elevated.opacity(0.82), in: RoundedRectangle(cornerRadius: 12))
                        }
                        Button(i18n.string(for: "profile.signOut"), role: .destructive) {
                            Task { await vm.signOut() }
                        }
                        .padding(.top, 12)
                    }
                    .padding()
                }
            }
            .navigationTitle(i18n.string(for: "profile.title"))
        }
    }
}
