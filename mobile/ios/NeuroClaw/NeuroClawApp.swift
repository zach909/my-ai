import SwiftUI

/// NeuroClaw for iPhone. iOS does not allow apps to draw over other apps, so
/// unlike Android there is no floating bubble: open the app (or add it to a
/// Shortcut / Back Tap) to talk.
///
/// Two tabs. "NeuroClaw" is the whole app, chat, Settings and every other page,
/// run by the computer's own engine and server inside this app (PhoneServer),
/// with no computer needed. "Phone" is what only a native screen can do here:
/// photos, voice, the permissions, and syncing with a PC.
@main
struct NeuroClawApp: App {
    @StateObject private var brain = Brain()
    @Environment(\.scenePhase) private var phase
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate
    var body: some Scene {
        WindowGroup {
            TabView {
                PhoneHomeView().tabItem { Label("NeuroClaw", systemImage: "bubble.left.and.bubble.right") }
                ContentView().environmentObject(brain).tabItem { Label("Phone", systemImage: "iphone") }
            }
            .tint(Color(white: 0.85))
            .preferredColorScheme(.dark) // the house look is dark on every device
        }
            // Keep what the phone's network learned for the next launch.
            .onChange(of: phase) { p in
                if p == .background { Task { await brain.phone.save() } }
                // The agent bridge only answers in the foreground, so it is
                // (re)started whenever the app comes back, if you turned it on.
                if p == .active {
                    AgentBridge.shared.startIfEnabled()
                    PhoneServer.shared.start()
                    PhoneServer.shared.checkListener()
                }
            }
    }
}
