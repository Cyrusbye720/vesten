import SwiftUI

struct ChatsTabView: View {
    @ObservedObject var vm: VestenViewModel
    @State private var pushConv: ConversationView?
    @State private var profileTarget: UserTarget?

    var body: some View {
        NavigationStack {
            ChatsInboxView(
                vm: vm,
                onOpenConversation: { conv in pushConv = conv },
                onOpenUser: { target in profileTarget = target }
            )
            .navigationDestination(isPresented: Binding(get: { pushConv != nil }, set: { if !$0 { pushConv = nil } })) {
                if let conv = pushConv {
                    ChatThreadView(vm: vm, conversation: conv)
                }
            }
            .navigationDestination(isPresented: Binding(get: { profileTarget != nil }, set: { if !$0 { profileTarget = nil } })) {
                if let target = profileTarget {
                    UserProfileView(vm: vm, target: target)
                }
            }
        }
    }
}
