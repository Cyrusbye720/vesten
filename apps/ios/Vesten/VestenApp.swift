import SwiftUI

@main
struct VestenApp: App {
    @StateObject private var vm = VestenViewModel()
    @ObservedObject private var i18n = I18n.shared
    @ObservedObject private var themes = ThemeManager.shared
    @Environment(\.colorScheme) private var systemColorScheme
    @State private var tab = 0

    var body: some Scene {
        WindowGroup {
            Group {
                if !vm.signedIn {
                    AuthView(vm: vm)
                } else if vm.pinLocked {
                    PinLockView(vm: vm)
                } else if !vm.recoveryCodes.isEmpty {
                    RecoveryCodesView(codes: vm.recoveryCodes) { vm.recoveryCodes = [] }
                } else {
                    TabView(selection: $tab) {
                        HomeFeedView(vm: vm, tab: $tab)
                            .tabItem { Label(i18n.string(for: "tab.home"), systemImage: "house") }
                            .tag(0)
                        ChatsTabView(vm: vm)
                            .tabItem { Label("Chats", systemImage: "paperplane") }
                            .badge(vm.unreadChats)
                            .tag(1)
                        CreatePostView(vm: vm, tab: $tab)
                            .tabItem { Label(i18n.string(for: "tab.post"), systemImage: "plus.app") }
                            .tag(2)
                        FriendsView(vm: vm)
                            .tabItem { Label(i18n.string(for: "tab.friends"), systemImage: "magnifyingglass") }
                            .tag(3)
                        ProfileView(vm: vm)
                            .tabItem { Label(i18n.string(for: "tab.profile"), systemImage: "person") }
                            .tag(4)
                    }
                    .tint(Color(vestenHex: themes.activePalette.accent))
                }
            }
            .preferredColorScheme(themes.preferredColorScheme)
            .id("\(themes.selectedId)-\(themes.activePalette.accent)-\(themes.activePalette.bg)-\(themes.activePalette.surface)")
            .onChange(of: systemColorScheme) { scheme in
                themes.updateSystemScheme(scheme)
            }
            .alert(
                "You have been signed out",
                isPresented: Binding(
                    get: { vm.signedOutNotice != nil },
                    set: { if !$0 { vm.signedOutNotice = nil } }
                )
            ) {
                Button("Sign in again") { vm.signedOutNotice = nil }
            } message: {
                Text(vm.signedOutNotice ?? "")
            }
        }
    }
}
