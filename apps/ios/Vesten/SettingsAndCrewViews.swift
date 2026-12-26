import SwiftUI

struct PinLockView: View {
    @ObservedObject var vm: VestenViewModel
    @State private var pin = ""

    var body: some View {
        ZStack {
            FrostAmbientBackground()
            VStack(spacing: 14) {
                Text("Enter your PIN").font(.title2.bold()).foregroundStyle(.white)
                Text("Your session stays signed in on this device.").font(.footnote).foregroundStyle(.secondary)
                SecureField("4 to 6 digits", text: $pin)
                    .keyboardType(.numberPad)
                    .padding(12)
                    .background(FrostTheme.elevated.opacity(0.9), in: RoundedRectangle(cornerRadius: 12))
                if let err = vm.pinError {
                    Text(err).font(.footnote).foregroundStyle(FrostTheme.crimson)
                }
                Button("Unlock") {
                    let entered = pin
                    pin = ""
                    vm.unlockWithPin(entered)
                }
                .buttonStyle(.borderedProminent)
                .tint(FrostTheme.sapphire)
                .frame(maxWidth: .infinity)
                Button("Sign in with password instead") {
                    Task { await vm.signOut() }
                }
                .font(.footnote)
                .foregroundStyle(FrostTheme.sapphireSoft)
            }
            .padding(24)
        }
    }
}

struct RecoverAccountView: View {
    @ObservedObject var vm: VestenViewModel
    @ObservedObject private var i18n = I18n.shared
    @Environment(\.dismiss) private var dismiss
    @State private var mode = 0
    @State private var handle = ""
    @State private var code = ""
    @State private var newPassword = ""
    @State private var email = ""

    var body: some View {
        NavigationStack {
            Form {
                Picker("Method", selection: $mode) {
                    Text("Recovery code").tag(0)
                    Text("Email reset").tag(1)
                }
                .pickerStyle(.segmented)
                if let err = vm.errorMessage {
                    Text(err).font(.footnote).foregroundStyle(FrostTheme.crimson)
                }
                if mode == 0 {
                    if vm.recoveryResetToken == nil {
                        TextField(i18n.string(for: "auth.handle"), text: $handle).textInputAutocapitalization(.never).autocorrectionDisabled()
                        TextField("Recovery code", text: $code).textInputAutocapitalization(.characters).autocorrectionDisabled()
                        Button("Verify code") { Task { await vm.startRecovery(handleInput: handle, code: code) } }
                    } else {
                        Text("Code verified for @\(vm.recoveryHandle). Set a new password.")
                        SecureField("New password (10+ chars)", text: $newPassword)
                        Button("Reset password") {
                            Task {
                                await vm.completeRecovery(code: code, newPassword: newPassword)
                                if vm.signedIn { dismiss() }
                            }
                        }
                    }
                } else {
                    TextField("Verified email", text: $email).textInputAutocapitalization(.never).keyboardType(.emailAddress)
                    Button("Send reset link") { Task { await vm.requestEmailReset(address: email) } }
                }
            }
            .navigationTitle(i18n.string(for: "recovery.title"))
            .toolbar { ToolbarItem(placement: .topBarLeading) { Button(i18n.string(for: "common.close")) { dismiss() } } }
        }
    }
}

struct SafetyNumberSheet: View {
    let handle: String
    let digits: [String]
    @ObservedObject private var i18n = I18n.shared
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            VStack(spacing: 16) {
                Text("Compare these 60 digits with @\(handle) over a trusted channel.")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                Text(stride(from: 0, to: digits.count, by: 4).map { digits[$0..<min($0 + 4, digits.count)].joined(separator: "  ") }.joined(separator: "\n"))
                    .font(.system(.title3, design: .monospaced).weight(.semibold))
                    .multilineTextAlignment(.center)
                Spacer()
            }
            .padding(24)
            .navigationTitle(i18n.string(for: "friends.safetyNumber"))
            .toolbar { Button(i18n.string(for: "common.done")) { dismiss() } }
        }
    }
}

struct ArchivedMomentsView: View {
    @ObservedObject var vm: VestenViewModel
    @ObservedObject private var i18n = I18n.shared

    var body: some View {
        List {
            if vm.archivedMoments.isEmpty {
                Text("No archived posts.").foregroundStyle(.secondary)
            } else {
                ForEach(vm.archivedMoments) { m in
                    VStack(alignment: .leading, spacing: 8) {
                        Text(m.text.isEmpty ? i18n.string(for: "profile.mediaPost") : m.text)
                        HStack {
                            Button(i18n.string(for: "common.restore")) { Task { await vm.archiveMoment(id: m.id, archived: false) } }.buttonStyle(.bordered)
                            Button(i18n.string(for: "common.delete"), role: .destructive) { Task { await vm.deleteMoment(id: m.id) } }
                        }
                    }
                }
            }
        }
        .navigationTitle(i18n.string(for: "profile.archived"))
        .toolbar(.hidden, for: .tabBar)
        .task { await vm.loadArchivedMoments() }
    }
}

struct AccountSettingsView: View {
    @ObservedObject var vm: VestenViewModel
    @ObservedObject private var i18n = I18n.shared
    @ObservedObject private var themes = ThemeManager.shared
    @State private var handleDraft = ""
    @State private var stepUpPass = ""
    @State private var newPass = ""
    @State private var emailDraft = ""
    @State private var emailCode = ""
    @State private var confirmDelete = ""
    @State private var pinDraft = ""
    @State private var exportedJson: String?

    var body: some View {
        Form {
            Section("Sync refresh rate") {
                Picker("Refresh rate", selection: Binding(get: { vm.refreshRateSec }, set: { vm.setRefreshRate($0) })) {
                    Text("Fast (2s)").tag(2)
                    Text("Balanced (4s)").tag(4)
                    Text("Saver (10s)").tag(10)
                }
                .pickerStyle(.segmented)
                Text("Controls how quickly Vesten refreshes while reconnecting.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            Section("App PIN lock") {
                Text(vm.pinEnabled ? "PIN lock is enabled on this device." : "Add a local 4 to 6 digit PIN so reopening Vesten unlocks quickly.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                SecureField("4 to 6 digits", text: $pinDraft)
                    .keyboardType(.numberPad)
                Button(vm.pinEnabled ? "Change PIN" : "Enable PIN") {
                    let p = pinDraft
                    pinDraft = ""
                    vm.setAppPin(p)
                }
                if vm.pinEnabled {
                    Button("Disable PIN", role: .destructive) { vm.disableAppPin() }
                }
            }
            Section(i18n.string(for: "theme.studio")) {
                NavigationLink {
                    ThemeStudioView()
                } label: {
                    HStack {
                        Text(i18n.string(for: "theme.studio"))
                        Spacer()
                        Circle()
                            .fill(Color(vestenHex: themes.activePalette.accent))
                            .frame(width: 12, height: 12)
                        Text(themes.selectedId == ThemeManager.systemId ? i18n.string(for: "theme.system") : themes.activePalette.name)
                            .foregroundStyle(.secondary)
                    }
                }
            }
            Section(i18n.string(for: "common.language")) {
                Picker(i18n.string(for: "common.language"), selection: $i18n.language) {
                    ForEach(AppLanguage.allCases) { lang in
                        Text(lang.nativeName).tag(lang)
                    }
                }
            }
            Section(i18n.string(for: "settings.privacy")) {
                Toggle(i18n.string(for: "settings.discoverable"), isOn: Binding(get: { vm.discoverable }, set: { v in Task { await vm.updateSettings(discoverable: v, presence: nil, typing: nil) } }))
                Toggle(i18n.string(for: "settings.showOnline"), isOn: Binding(get: { vm.presenceVisible }, set: { v in Task { await vm.updateSettings(discoverable: nil, presence: v, typing: nil) } }))
                Toggle(i18n.string(for: "settings.typing"), isOn: Binding(get: { vm.typingEnabled }, set: { v in Task { await vm.updateSettings(discoverable: nil, presence: nil, typing: v) } }))
            }
            Section(i18n.string(for: "settings.handle")) {
                TextField(i18n.string(for: "auth.handle"), text: $handleDraft).textInputAutocapitalization(.never).autocorrectionDisabled()
                Button(i18n.string(for: "settings.saveHandle")) { Task { await vm.changeHandle(handleDraft) } }
            }
            Section(i18n.string(for: "settings.securityConfirm")) {
                Text(vm.stepUpActive ? "Confirmed for sensitive changes." : "Confirm your password before changing email, password, codes, export, or delete.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                SecureField("Current password", text: $stepUpPass)
                Button("Confirm password") { let p = stepUpPass; stepUpPass = ""; Task { await vm.stepUp(password: p) } }
            }
            Section(i18n.string(for: "settings.passwordAndCodes")) {
                SecureField("New password (10+ chars)", text: $newPass)
                Button("Change password") { let p = newPass; newPass = ""; Task { await vm.changePassword(newPassword: p) } }
                Button("Regenerate recovery codes") { Task { await vm.regenerateRecoveryCodes() } }
            }
            Section(i18n.string(for: "settings.recoveryEmail")) {
                if let verified = vm.emailStatus?.verifiedEmail {
                    Text("Verified: \(verified)")
                    Button("Remove email", role: .destructive) { Task { await vm.removeEmail() } }
                        .disabled(vm.emailBusy)
                } else {
                    if !vm.stepUpActive {
                        Text("Confirm your password in Security above before sending a code.")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                    if let pending = vm.emailStatus?.pendingEmail {
                        Text("Pending: \(pending)").font(.caption)
                        TextField("6 digit code", text: $emailCode).keyboardType(.numberPad)
                        Button {
                            let c = emailCode
                            Task {
                                if await vm.verifyEmailCode(c) {
                                    emailCode = ""
                                }
                            }
                        } label: {
                            HStack(spacing: 8) {
                                if vm.emailBusy { ProgressView().scaleEffect(0.8) }
                                Text(vm.emailBusy ? "Verifying..." : "Verify code")
                            }
                        }
                        .disabled(vm.emailBusy)
                    }
                    TextField("Email address", text: $emailDraft)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .keyboardType(.emailAddress)
                        .onChange(of: emailDraft) { _ in vm.emailError = nil }
                    Button {
                        let a = emailDraft
                        Task {
                            if await vm.addEmail(a) {
                                emailDraft = ""
                            }
                        }
                    } label: {
                        HStack(spacing: 8) {
                            if vm.emailBusy { ProgressView().scaleEffect(0.8) }
                            Text(vm.emailBusy ? "Sending..." : "Send verification code")
                        }
                    }
                    .disabled(vm.emailBusy)
                }
                if let err = vm.emailError, !err.isEmpty {
                    Text(err).font(.caption).foregroundStyle(FrostTheme.crimson)
                }
                if let note = vm.emailNotice, !note.isEmpty {
                    Text(note).font(.caption).foregroundStyle(FrostTheme.sapphireSoft)
                }
            }
            Section(i18n.tf("settings.sessions", vm.sessions.count)) {
                ForEach(vm.sessions) { s in
                    HStack {
                        VStack(alignment: .leading) {
                            Text(s.current ? "This device" : String(s.userAgent.prefix(32))).font(.subheadline)
                            if let ip = s.ip, !ip.isEmpty {
                                Text(ip).font(.caption).foregroundStyle(.secondary)
                            }
                        }
                        Spacer()
                        if !s.current { Button("Revoke") { Task { await vm.revokeSession(s.id) } }.foregroundStyle(FrostTheme.crimson) }
                    }
                }
                Button("Sign out other devices") { Task { await vm.revokeOtherSessions() } }
            }
            if !vm.blocks.isEmpty {
                Section(i18n.string(for: "settings.blocked")) {
                    ForEach(vm.blocks) { b in
                        HStack {
                            Text("@\(b.handle)")
                            Spacer()
                            Button(i18n.string(for: "friends.unblock")) { Task { await vm.unblockUser(b.id) } }
                        }
                    }
                }
            }
            Section(i18n.string(for: "settings.events")) {
                ForEach(vm.securityEvents.prefix(10)) { ev in
                    Text(ev.ip.flatMap { $0.isEmpty ? nil : "\(ev.type) (\($0))" } ?? ev.type).font(.caption).foregroundStyle(.secondary)
                }
            }
            Section(i18n.string(for: "settings.data")) {
                Button("Export encrypted data") { Task { exportedJson = await vm.exportAccountData() } }
                if let json = exportedJson {
                    ShareLink("Share export JSON", item: json)
                }
                TextField("Type @\(vm.handle) to delete", text: $confirmDelete).textInputAutocapitalization(.never)
                Button("Delete account permanently", role: .destructive) { Task { await vm.deleteAccount(confirmHandle: confirmDelete) } }
            }
        }
        .navigationTitle(i18n.string(for: "settings.title"))
        .toolbar(.hidden, for: .tabBar)
        .task {
            handleDraft = vm.handle
            await vm.loadAccountSecurityData()
        }
    }
}

struct CreateCrewSheet: View {
    @ObservedObject var vm: VestenViewModel
    let onCreated: (ConversationView) -> Void
    @ObservedObject private var i18n = I18n.shared
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var note = ""
    @State private var selected = Set<String>()

    var body: some View {
        NavigationStack {
            Form {
                Section(i18n.string(for: "crew.details")) {
                    TextField("Crew name", text: $name)
                    TextField("Note (optional)", text: $note)
                }
                Section(i18n.string(for: "friends.title")) {
                    ForEach(vm.friends) { f in
                        Button {
                            if selected.contains(f.id) { selected.remove(f.id) } else { selected.insert(f.id) }
                        } label: {
                            HStack {
                                AvatarView(name: f.displayName, size: 32, online: f.online, avatarData: vm.avatarCache[f.id])
                                Text("\(f.displayName) (@\(f.handle))").foregroundStyle(.primary)
                                Spacer()
                                if selected.contains(f.id) { Image(systemName: "checkmark").foregroundStyle(FrostTheme.sapphireSoft) }
                            }
                        }
                    }
                }
            }
            .navigationTitle(i18n.string(for: "chat.newCrew"))
            .toolbar {
                ToolbarItem(placement: .topBarLeading) { Button(i18n.string(for: "common.cancel")) { dismiss() } }
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Create") {
                        Task {
                            if let conv = await vm.createCrew(name: name, note: note, memberIds: Array(selected)) {
                                dismiss()
                                onCreated(conv)
                            }
                        }
                    }
                    .disabled(name.trimmingCharacters(in: .whitespaces).isEmpty || selected.isEmpty)
                }
            }
        }
    }
}

struct JoinCrewSheet: View {
    @ObservedObject var vm: VestenViewModel
    let onJoined: (ConversationView) -> Void
    @ObservedObject private var i18n = I18n.shared
    @Environment(\.dismiss) private var dismiss
    @State private var link = ""

    var body: some View {
        NavigationStack {
            Form {
                TextField("Paste invite link", text: $link).textInputAutocapitalization(.never).autocorrectionDisabled()
                Button("Check invite") { Task { await vm.previewInvite(link) } }
                if let p = vm.invitePreview {
                    Section("Invite ready") {
                        Text(vm.invitePreviewName).font(.headline)
                        Text(i18n.tf("chat.membersCount", p.memberCount)).font(.caption).foregroundStyle(.secondary)
                        Button(i18n.string(for: "chat.joinCrew")) {
                            Task {
                                if let conv = await vm.joinPreviewedInvite() {
                                    dismiss()
                                    onJoined(conv)
                                }
                            }
                        }
                    }
                }
            }
            .navigationTitle(i18n.string(for: "chat.joinCrew"))
            .toolbar { Button(i18n.string(for: "common.close")) { dismiss() } }
        }
    }
}

struct CrewInfoView: View {
    @ObservedObject var vm: VestenViewModel
    let conversation: ConversationView
    @ObservedObject private var i18n = I18n.shared
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var note = ""
    @State private var profileTarget: UserTarget?

    private var liveConv: ConversationView {
        vm.conversations.first(where: { $0.id == conversation.id }) ?? conversation
    }

    var body: some View {
        let current = liveConv
        let memberIds = Set(current.members.map(\.id))
        let addable = vm.friends.filter { !memberIds.contains($0.id) }
        Form {
            Section(i18n.string(for: "crew.details")) {
                TextField("Crew name", text: $name)
                TextField("Note", text: $note)
                Button("Save details") { Task { await vm.updateCrewMeta(current, name: name, note: note) } }
            }
            Section(i18n.tf("crew.members", current.members.count)) {
                ForEach(current.members) { m in
                    HStack {
                        Button {
                            profileTarget = UserTarget(userId: m.id, handle: m.handle)
                        } label: {
                            HStack(spacing: 10) {
                                AvatarView(name: m.handle, size: 34, online: m.online, avatarData: vm.avatarCache[m.id])
                                VStack(alignment: .leading, spacing: 1) {
                                    Text("@\(m.handle) (\(m.role))")
                                        .font(.subheadline)
                                        .foregroundStyle(.white)
                                    Text(DateFormatting.presenceText(online: m.online, lastSeenAt: m.lastSeenAt))
                                        .font(.caption2)
                                        .foregroundStyle(m.online ? FrostTheme.emerald : .secondary)
                                }
                            }
                        }
                        .buttonStyle(.plain)
                        Spacer()
                        if current.role == "owner" && m.id != vm.userId {
                            Button("Make owner") { Task { await vm.transferCrewOwner(current.id, userId: m.id) } }.font(.caption)
                            Button(i18n.string(for: "common.remove"), role: .destructive) { Task { await vm.removeCrewMember(current.id, userId: m.id) } }.font(.caption)
                        }
                    }
                }
            }
            if !addable.isEmpty {
                Section(i18n.string(for: "crew.addFriends")) {
                    ForEach(addable) { f in
                        HStack {
                            Button {
                                profileTarget = UserTarget(userId: f.id, handle: f.handle)
                            } label: {
                                HStack(spacing: 10) {
                                    AvatarView(name: f.displayName, size: 32, online: f.online, avatarData: vm.avatarCache[f.id])
                                    Text("\(f.displayName) (@\(f.handle))")
                                        .font(.subheadline)
                                        .foregroundStyle(.white)
                                }
                            }
                            .buttonStyle(.plain)
                            Spacer()
                            Button(i18n.string(for: "common.add")) { Task { await vm.addCrewMember(current, friend: f) } }
                        }
                    }
                }
            }
            Section(i18n.string(for: "crew.invites")) {
                Button("Create invite link") { Task { await vm.createCrewInvite(current) } }
                if let link = vm.latestInviteLink {
                    ShareLink(link, item: link).font(.caption)
                }
                ForEach(vm.crewInvites) { inv in
                    HStack {
                        Text("Uses \(inv.uses)/\(inv.maxUses)")
                        Spacer()
                        Button("Revoke", role: .destructive) { Task { await vm.revokeCrewInvite(current.id, inviteId: inv.id) } }
                    }
                }
            }
            Section {
                Button(i18n.string(for: "crew.leave"), role: .destructive) {
                    Task {
                        await vm.leaveCrew(current.id)
                        dismiss()
                    }
                }
            }
        }
        .navigationTitle(i18n.string(for: "crew.info"))
        .toolbar(.hidden, for: .tabBar)
        .navigationDestination(isPresented: Binding(get: { profileTarget != nil }, set: { if !$0 { profileTarget = nil } })) {
            if let target = profileTarget { UserProfileView(vm: vm, target: target) }
        }
        .task {
            name = current.title
            note = current.note
            await vm.loadCrewInvites(current.id)
        }
    }
}

struct PlanEditorSheet: View {
    let sheetTitle: String
    @State var title: String
    @State var date: Date
    @State var location: String
    @State var notes: String
    let onSave: (String, String, String, String) -> Void
    @ObservedObject private var i18n = I18n.shared
    @Environment(\.dismiss) private var dismiss

    init(sheetTitle: String = "Make a Plan", title: String = "", date: Date = Date().addingTimeInterval(86400), location: String = "", notes: String = "", onSave: @escaping (String, String, String, String) -> Void) {
        self.sheetTitle = sheetTitle
        _title = State(initialValue: title)
        _date = State(initialValue: date)
        _location = State(initialValue: location)
        _notes = State(initialValue: notes)
        self.onSave = onSave
    }

    var body: some View {
        NavigationStack {
            Form {
                TextField("Title", text: $title)
                DatePicker("When", selection: $date)
                TextField("Location", text: $location)
                TextField("Notes", text: $notes, axis: .vertical)
            }
            .navigationTitle(sheetTitle)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) { Button(i18n.string(for: "common.cancel")) { dismiss() } }
                ToolbarItem(placement: .topBarTrailing) {
                    Button(i18n.string(for: "common.save")) {
                        let iso = ISO8601DateFormatter().string(from: date)
                        onSave(title, iso, location, notes)
                        dismiss()
                    }
                    .disabled(title.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
        }
    }
}
