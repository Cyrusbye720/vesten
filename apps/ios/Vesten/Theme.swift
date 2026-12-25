import SwiftUI
import UIKit

struct VestenThemePalette: Codable, Identifiable, Equatable {
    var id: String
    var name: String
    var isDark: Bool
    var bg: String
    var surface: String
    var elevated: String
    var border: String
    var ink: String
    var inkMuted: String
    var accent: String

    static let roseGold = VestenThemePalette(
        id: "rosegold",
        name: "Rose Gold",
        isDark: true,
        bg: "#120E0F",
        surface: "#1A1416",
        elevated: "#241B1E",
        border: "#36282C",
        ink: "#F4ECEB",
        inkMuted: "#A99699",
        accent: "#D89A8E"
    )

    static let blushChalk = VestenThemePalette(
        id: "rosegold-light",
        name: "Blush Chalk",
        isDark: false,
        bg: "#FAF5F3",
        surface: "#FFFFFF",
        elevated: "#F2E9E6",
        border: "#E0D1CC",
        ink: "#23191B",
        inkMuted: "#735F62",
        accent: "#B86F66"
    )

    static let graphite = VestenThemePalette(
        id: "graphite",
        name: "Graphite",
        isDark: true,
        bg: "#0F1115",
        surface: "#161920",
        elevated: "#1E222B",
        border: "#282D38",
        ink: "#EEF0F4",
        inkMuted: "#9199A8",
        accent: "#5C7CFA"
    )

    static let chalk = VestenThemePalette(
        id: "chalk",
        name: "Chalk",
        isDark: false,
        bg: "#F5F4F0",
        surface: "#FFFFFF",
        elevated: "#ECEAE4",
        border: "#D8D4CA",
        ink: "#17191F",
        inkMuted: "#5C6370",
        accent: "#3B5BDB"
    )

    static let pine = VestenThemePalette(
        id: "pine",
        name: "Pine",
        isDark: true,
        bg: "#0E1412",
        surface: "#151E1B",
        elevated: "#1D2824",
        border: "#293832",
        ink: "#EDF2F0",
        inkMuted: "#8DA39B",
        accent: "#4FA88B"
    )

    static let dusk = VestenThemePalette(
        id: "dusk",
        name: "Dusk",
        isDark: true,
        bg: "#141118",
        surface: "#1D1823",
        elevated: "#26202E",
        border: "#342C3F",
        ink: "#F0EDF4",
        inkMuted: "#9D93AA",
        accent: "#C08497"
    )

    static let builtInPresets: [VestenThemePalette] = [.roseGold, .blushChalk, .graphite, .chalk, .pine, .dusk]

    static func normalizedHex(_ raw: String, fallback: String) -> String {
        let cleaned = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: "#", with: "")
            .uppercased()
        guard cleaned.count == 6,
              cleaned.allSatisfy({ ("0"..."9").contains($0) || ("A"..."F").contains($0) }) else {
            return fallback
        }
        return "#\(cleaned)"
    }

    func sanitized() -> VestenThemePalette {
        let fallback: VestenThemePalette = isDark ? .roseGold : .blushChalk
        return VestenThemePalette(
            id: id.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? UUID().uuidString.lowercased() : id,
            name: name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "Custom" : String(name.trimmingCharacters(in: .whitespacesAndNewlines).prefix(32)),
            isDark: isDark,
            bg: Self.normalizedHex(bg, fallback: fallback.bg),
            surface: Self.normalizedHex(surface, fallback: fallback.surface),
            elevated: Self.normalizedHex(elevated, fallback: fallback.elevated),
            border: Self.normalizedHex(border, fallback: fallback.border),
            ink: Self.normalizedHex(ink, fallback: fallback.ink),
            inkMuted: Self.normalizedHex(inkMuted, fallback: fallback.inkMuted),
            accent: Self.normalizedHex(accent, fallback: fallback.accent)
        )
    }
}

extension Color {
    init(vestenHex: String) {
        let cleaned = vestenHex.trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: "#", with: "")
        var value: UInt64 = 0
        Scanner(string: cleaned).scanHexInt64(&value)
        if cleaned.count == 6 {
            let r = Double((value >> 16) & 0xFF) / 255.0
            let g = Double((value >> 8) & 0xFF) / 255.0
            let b = Double(value & 0xFF) / 255.0
            self.init(red: r, green: g, blue: b)
        } else {
            self.init(red: 0.059, green: 0.067, blue: 0.082)
        }
    }

    func vestenHexString() -> String {
        let ui = UIColor(self)
        var r: CGFloat = 0
        var g: CGFloat = 0
        var b: CGFloat = 0
        var a: CGFloat = 0
        if ui.getRed(&r, green: &g, blue: &b, alpha: &a) {
            return String(
                format: "#%02X%02X%02X",
                Int(max(0, min(1, r)) * 255),
                Int(max(0, min(1, g)) * 255),
                Int(max(0, min(1, b)) * 255)
            )
        }
        return "#D89A8E"
    }
}

struct MessageStylePrefs: Codable, Equatable {
    var outgoingHex: String?
    var incomingHex: String?
    var radius: CGFloat = 16
    var fontSize: CGFloat = 15
}

struct ChatThemeOverride: Codable, Equatable {
    var outgoingHex: String?
    var incomingHex: String?
    var bgHex: String?
    var radius: CGFloat?
    var fontSize: CGFloat?
}

final class ThemeManager: ObservableObject {
    static let shared = ThemeManager()
    static let systemId = "system"

    private static let selectedKey = "vesten_theme_selected_id"
    private static let customKey = "vesten_theme_custom_list"
    private static let bubbleKey = "vesten_message_style_prefs"
    private static let chatThemesKey = "vesten_chat_theme_overrides"

    @Published var selectedId: String {
        didSet {
            UserDefaults.standard.set(selectedId, forKey: Self.selectedKey)
        }
    }

    @Published var customThemes: [VestenThemePalette] {
        didSet {
            saveCustomThemes()
        }
    }

    @Published var bubbleStyle: MessageStylePrefs {
        didSet {
            if let data = try? JSONEncoder().encode(bubbleStyle) {
                UserDefaults.standard.set(data, forKey: Self.bubbleKey)
            }
        }
    }

    @Published var chatThemes: [String: ChatThemeOverride] {
        didSet {
            if let data = try? JSONEncoder().encode(chatThemes) {
                UserDefaults.standard.set(data, forKey: Self.chatThemesKey)
            }
        }
    }

    @Published var systemIsDark: Bool = UITraitCollection.current.userInterfaceStyle != .light

    private init() {
        selectedId = UserDefaults.standard.string(forKey: Self.selectedKey) ?? VestenThemePalette.roseGold.id
        if let data = UserDefaults.standard.data(forKey: Self.customKey),
           let decoded = try? JSONDecoder().decode([VestenThemePalette].self, from: data) {
            customThemes = decoded.map { $0.sanitized() }
        } else {
            customThemes = []
        }
        if let data = UserDefaults.standard.data(forKey: Self.bubbleKey),
           let decoded = try? JSONDecoder().decode(MessageStylePrefs.self, from: data) {
            bubbleStyle = decoded
        } else {
            bubbleStyle = MessageStylePrefs()
        }
        if let data = UserDefaults.standard.data(forKey: Self.chatThemesKey),
           let decoded = try? JSONDecoder().decode([String: ChatThemeOverride].self, from: data) {
            chatThemes = decoded
        } else {
            chatThemes = [:]
        }
    }

    func setChatTheme(_ spec: ChatThemeOverride?, for conversationId: String) {
        if let spec {
            chatThemes[conversationId] = spec
        } else {
            chatThemes.removeValue(forKey: conversationId)
        }
    }

    var allThemes: [VestenThemePalette] {
        VestenThemePalette.builtInPresets + customThemes
    }

    var activePalette: VestenThemePalette {
        if selectedId == Self.systemId {
            return systemIsDark ? .roseGold : .blushChalk
        }
        return allThemes.first(where: { $0.id == selectedId }) ?? .roseGold
    }

    var preferredColorScheme: ColorScheme? {
        if selectedId == Self.systemId {
            return nil
        }
        return activePalette.isDark ? .dark : .light
    }

    func updateSystemScheme(_ scheme: ColorScheme) {
        let dark = scheme == .dark
        if systemIsDark != dark {
            systemIsDark = dark
        }
    }

    func select(_ id: String) {
        selectedId = id
    }

    func upsertCustom(_ theme: VestenThemePalette) {
        let clean = theme.sanitized()
        if let idx = customThemes.firstIndex(where: { $0.id == clean.id }) {
            customThemes[idx] = clean
        } else {
            customThemes.append(clean)
        }
        selectedId = clean.id
    }

    func duplicate(_ theme: VestenThemePalette) -> VestenThemePalette {
        let copy = VestenThemePalette(
            id: "custom-\(UUID().uuidString.prefix(8).lowercased())",
            name: String("\(theme.name) Copy".prefix(32)),
            isDark: theme.isDark,
            bg: theme.bg,
            surface: theme.surface,
            elevated: theme.elevated,
            border: theme.border,
            ink: theme.ink,
            inkMuted: theme.inkMuted,
            accent: theme.accent
        ).sanitized()
        customThemes.append(copy)
        selectedId = copy.id
        return copy
    }

    func deleteCustom(id: String) {
        customThemes.removeAll(where: { $0.id == id })
        if selectedId == id {
            selectedId = VestenThemePalette.roseGold.id
        }
    }

    func exportJSON(theme: VestenThemePalette) -> String? {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        guard let data = try? encoder.encode(theme.sanitized()) else { return nil }
        return String(data: data, encoding: .utf8)
    }

    func importJSON(_ raw: String) -> VestenThemePalette? {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let data = trimmed.data(using: .utf8),
              var decoded = try? JSONDecoder().decode(VestenThemePalette.self, from: data) else {
            return nil
        }
        if VestenThemePalette.builtInPresets.contains(where: { $0.id == decoded.id }) || decoded.id.isEmpty {
            decoded.id = "custom-\(UUID().uuidString.prefix(8).lowercased())"
        }
        let clean = decoded.sanitized()
        upsertCustom(clean)
        return clean
    }

    private func saveCustomThemes() {
        if let data = try? JSONEncoder().encode(customThemes) {
            UserDefaults.standard.set(data, forKey: Self.customKey)
        }
    }
}

enum FrostTheme {
    private static var palette: VestenThemePalette {
        ThemeManager.shared.activePalette
    }

    static var void: Color { Color(vestenHex: palette.bg) }
    static var surface: Color { Color(vestenHex: palette.surface) }
    static var elevated: Color { Color(vestenHex: palette.elevated) }
    static var border: Color { Color(vestenHex: palette.border) }
    static var ink: Color { Color(vestenHex: palette.ink) }
    static var inkMuted: Color { Color(vestenHex: palette.inkMuted) }
    static var sapphire: Color { Color(vestenHex: palette.accent) }
    static var sapphireSoft: Color { Color(vestenHex: palette.accent) }
    static var glacier: Color { Color(vestenHex: palette.accent).opacity(0.86) }
    static let emerald = Color(red: 0.184, green: 0.620, blue: 0.478)
    static let crimson = Color(red: 0.835, green: 0.302, blue: 0.357)
    static var storyGradient: LinearGradient {
        LinearGradient(
            colors: [
                Color(vestenHex: palette.accent),
                Color(vestenHex: palette.accent).opacity(0.72),
                Color(vestenHex: palette.ink).opacity(0.45)
            ],
            startPoint: .topLeading,
            endPoint: .bottomTrailing
        )
    }
}

struct FrostAmbientBackground: View {
    @ObservedObject private var themes = ThemeManager.shared
    var opacity: Double = 1.0

    var body: some View {
        let palette = themes.activePalette
        let bg = Color(vestenHex: palette.bg)
        let surface = Color(vestenHex: palette.surface)
        let border = Color(vestenHex: palette.border)
        let accent = Color(vestenHex: palette.accent)

        ZStack {
            bg
            LinearGradient(
                colors: [
                    surface.opacity(palette.isDark ? 0.58 : 0.72),
                    bg,
                    surface.opacity(palette.isDark ? 0.34 : 0.42)
                ],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            )
            LinearGradient(
                colors: [
                    accent.opacity(palette.isDark ? 0.06 : 0.045),
                    Color.clear,
                    border.opacity(palette.isDark ? 0.10 : 0.08)
                ],
                startPoint: .topTrailing,
                endPoint: .bottomLeading
            )
        }
        .opacity(opacity)
        .ignoresSafeArea()
        .allowsHitTesting(false)
    }
}
