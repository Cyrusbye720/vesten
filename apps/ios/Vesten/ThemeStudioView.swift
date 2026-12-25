import SwiftUI
import UIKit

struct ThemeStudioView: View {
    @ObservedObject private var themes = ThemeManager.shared
    @ObservedObject private var i18n = I18n.shared

    @State private var editingTheme: VestenThemePalette?
    @State private var showEditor = false
    @State private var showImport = false
    @State private var importText = ""
    @State private var feedbackMessage: String?
    @State private var wheelTarget = "accent"

    var body: some View {
        let active = themes.activePalette
        ZStack {
            FrostAmbientBackground(opacity: 0.75)
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    previewCard(palette: active)
                    colorWheelSection(active: active)
                    messageCustomizationSection(active: active)

                    if let feedbackMessage {
                        Text(feedbackMessage)
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(Color(vestenHex: active.accent))
                            .padding(.horizontal, 12)
                            .padding(.vertical, 8)
                            .background(Color(vestenHex: active.surface), in: RoundedRectangle(cornerRadius: 10))
                    }

                    VStack(alignment: .leading, spacing: 10) {
                        Text(i18n.string(for: "theme.presets"))
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(Color(vestenHex: active.inkMuted))

                        Button {
                            themes.select(ThemeManager.systemId)
                        } label: {
                            HStack {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(i18n.string(for: "theme.system"))
                                        .font(.subheadline.weight(.semibold))
                                        .foregroundStyle(Color(vestenHex: active.ink))
                                    Text(i18n.string(for: "theme.systemHint"))
                                        .font(.caption)
                                        .foregroundStyle(Color(vestenHex: active.inkMuted))
                                }
                                Spacer()
                                if themes.selectedId == ThemeManager.systemId {
                                    Image(systemName: "checkmark.circle.fill")
                                        .foregroundStyle(Color(vestenHex: active.accent))
                                }
                            }
                            .padding(14)
                            .background(Color(vestenHex: active.surface), in: RoundedRectangle(cornerRadius: 14))
                            .overlay(
                                RoundedRectangle(cornerRadius: 14)
                                    .strokeBorder(
                                        themes.selectedId == ThemeManager.systemId ? Color(vestenHex: active.accent) : Color(vestenHex: active.border),
                                        lineWidth: themes.selectedId == ThemeManager.systemId ? 1.5 : 1
                                    )
                            )
                        }
                        .buttonStyle(.plain)

                        LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 12) {
                            ForEach(VestenThemePalette.builtInPresets) { preset in
                                presetCard(preset: preset, isCustom: false)
                            }
                        }
                    }

                    VStack(alignment: .leading, spacing: 10) {
                        HStack {
                            Text(i18n.string(for: "theme.custom"))
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(Color(vestenHex: active.inkMuted))
                            Spacer()
                            Button {
                                let base = themes.activePalette
                                editingTheme = VestenThemePalette(
                                    id: "custom-\(UUID().uuidString.prefix(8).lowercased())",
                                    name: i18n.string(for: "theme.newName"),
                                    isDark: base.isDark,
                                    bg: base.bg,
                                    surface: base.surface,
                                    elevated: base.elevated,
                                    border: base.border,
                                    ink: base.ink,
                                    inkMuted: base.inkMuted,
                                    accent: base.accent
                                )
                                showEditor = true
                            } label: {
                                Label(i18n.string(for: "theme.new"), systemImage: "plus")
                                    .font(.caption.weight(.semibold))
                            }
                            .buttonStyle(.borderedProminent)
                            .tint(Color(vestenHex: active.accent))
                        }

                        if themes.customThemes.isEmpty {
                            Text(i18n.string(for: "theme.customEmpty"))
                                .font(.footnote)
                                .foregroundStyle(Color(vestenHex: active.inkMuted))
                                .padding(.vertical, 8)
                        } else {
                            LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 12) {
                                ForEach(themes.customThemes) { custom in
                                    presetCard(preset: custom, isCustom: true)
                                }
                            }
                        }
                    }

                    HStack(spacing: 10) {
                        Button {
                            if let json = themes.exportJSON(theme: active) {
                                UIPasteboard.general.string = json
                                feedbackMessage = i18n.string(for: "theme.exported")
                            }
                        } label: {
                            Label(i18n.string(for: "theme.export"), systemImage: "doc.on.doc")
                                .font(.subheadline.weight(.semibold))
                                .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.bordered)
                        .tint(Color(vestenHex: active.accent))

                        Button {
                            importText = UIPasteboard.general.string ?? ""
                            showImport = true
                        } label: {
                            Label(i18n.string(for: "theme.import"), systemImage: "square.and.arrow.down")
                                .font(.subheadline.weight(.semibold))
                                .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.bordered)
                        .tint(Color(vestenHex: active.accent))
                    }
                }
                .padding(16)
            }
        }
        .navigationTitle(i18n.string(for: "theme.studio"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.hidden, for: .tabBar)
        .sheet(isPresented: $showEditor) {
            if let editingTheme {
                ThemeEditorSheet(initial: editingTheme) { saved in
                    themes.upsertCustom(saved)
                    feedbackMessage = i18n.string(for: "theme.saved")
                }
            }
        }
        .sheet(isPresented: $showImport) {
            NavigationStack {
                Form {
                    Section(i18n.string(for: "theme.importJson")) {
                        TextEditor(text: $importText)
                            .font(.system(.footnote, design: .monospaced))
                            .frame(minHeight: 180)
                    }
                }
                .navigationTitle(i18n.string(for: "theme.import"))
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .topBarLeading) {
                        Button(i18n.string(for: "common.cancel")) { showImport = false }
                    }
                    ToolbarItem(placement: .topBarTrailing) {
                        Button(i18n.string(for: "theme.import")) {
                            if themes.importJSON(importText) != nil {
                                feedbackMessage = i18n.string(for: "theme.imported")
                                showImport = false
                            } else {
                                feedbackMessage = i18n.string(for: "theme.importInvalid")
                                showImport = false
                            }
                        }
                    }
                }
            }
        }
    }

    private func colorWheelSection(active: VestenThemePalette) -> some View {
        let targetHex: String = {
            switch wheelTarget {
            case "bg": return active.bg
            case "surface": return active.surface
            case "bubbleOut": return themes.bubbleStyle.outgoingHex ?? active.accent
            case "bubbleIn": return themes.bubbleStyle.incomingHex ?? active.elevated
            default: return active.accent
            }
        }()
        let targets: [(String, String)] = [
            ("accent", "Accent"),
            ("bg", "Background"),
            ("surface", "Surface"),
            ("bubbleOut", "My bubble"),
            ("bubbleIn", "Their bubble"),
        ]

        return VStack(alignment: .leading, spacing: 10) {
            Text("Color Wheel")
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(Color(vestenHex: active.ink))
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(targets, id: \.0) { key, label in
                        Button {
                            wheelTarget = key
                        } label: {
                            Text(label)
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(wheelTarget == key ? .white : Color(vestenHex: active.ink))
                                .padding(.horizontal, 12)
                                .padding(.vertical, 6)
                                .background(
                                    wheelTarget == key ? Color(vestenHex: active.accent) : Color(vestenHex: active.elevated),
                                    in: Capsule()
                                )
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            VestenColorWheel(selectedHex: targetHex) { hex in
                switch wheelTarget {
                case "bubbleOut":
                    themes.bubbleStyle.outgoingHex = hex
                case "bubbleIn":
                    themes.bubbleStyle.incomingHex = hex
                default:
                    var live = active
                    if VestenThemePalette.builtInPresets.contains(where: { $0.id == live.id }) {
                        live.id = "custom-live"
                        live.name = "Custom"
                    }
                    switch wheelTarget {
                    case "bg": live.bg = hex
                    case "surface": live.surface = hex
                    default: live.accent = hex
                    }
                    themes.upsertCustom(live)
                }
            }
        }
        .padding(14)
        .background(Color(vestenHex: active.surface), in: RoundedRectangle(cornerRadius: 16))
        .overlay(RoundedRectangle(cornerRadius: 16).strokeBorder(Color(vestenHex: active.border), lineWidth: 1))
    }

    private func messageCustomizationSection(active: VestenThemePalette) -> some View {
        let style = themes.bubbleStyle
        let outColor = Color(vestenHex: style.outgoingHex ?? active.accent)
        let inColor = Color(vestenHex: style.incomingHex ?? active.elevated)

        return VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("Message customization")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(Color(vestenHex: active.ink))
                Spacer()
                Button("Reset") {
                    themes.bubbleStyle = MessageStylePrefs()
                }
                .font(.caption.weight(.semibold))
                .foregroundStyle(Color(vestenHex: active.accent))
            }
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    Text("Loving the new Rose Gold look")
                        .font(.system(size: style.fontSize))
                        .foregroundStyle(Color(vestenHex: active.ink))
                        .padding(.horizontal, 12)
                        .padding(.vertical, 8)
                        .background(inColor, in: RoundedRectangle(cornerRadius: style.radius))
                    Spacer()
                }
                HStack {
                    Spacer()
                    Text("Matches the color wheel live")
                        .font(.system(size: style.fontSize))
                        .foregroundStyle(.white)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 8)
                        .background(outColor, in: RoundedRectangle(cornerRadius: style.radius))
                }
            }
            HStack(spacing: 8) {
                Text("Corners")
                    .font(.caption)
                    .foregroundStyle(Color(vestenHex: active.inkMuted))
                    .frame(width: 60, alignment: .leading)
                ForEach([(CGFloat(8), "Sharp"), (CGFloat(16), "Rounded"), (CGFloat(22), "Pill")], id: \.0) { r, label in
                    Button(label) {
                        themes.bubbleStyle.radius = r
                    }
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(abs(style.radius - r) < 1 ? .white : Color(vestenHex: active.ink))
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .background(
                        abs(style.radius - r) < 1 ? Color(vestenHex: active.accent) : Color(vestenHex: active.elevated),
                        in: Capsule()
                    )
                }
            }
            HStack(spacing: 8) {
                Text("Text size")
                    .font(.caption)
                    .foregroundStyle(Color(vestenHex: active.inkMuted))
                    .frame(width: 60, alignment: .leading)
                ForEach([(CGFloat(13), "Small"), (CGFloat(15), "Default"), (CGFloat(17), "Large")], id: \.0) { sz, label in
                    Button(label) {
                        themes.bubbleStyle.fontSize = sz
                    }
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(abs(style.fontSize - sz) < 0.5 ? .white : Color(vestenHex: active.ink))
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .background(
                        abs(style.fontSize - sz) < 0.5 ? Color(vestenHex: active.accent) : Color(vestenHex: active.elevated),
                        in: Capsule()
                    )
                }
            }
        }
        .padding(14)
        .background(Color(vestenHex: active.surface), in: RoundedRectangle(cornerRadius: 16))
        .overlay(RoundedRectangle(cornerRadius: 16).strokeBorder(Color(vestenHex: active.border), lineWidth: 1))
    }

    private func previewCard(palette: VestenThemePalette) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text(i18n.string(for: "theme.preview"))
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(Color(vestenHex: palette.inkMuted))
                Spacer()
                Text(palette.name)
                    .font(.caption.weight(.bold))
                    .foregroundStyle(Color(vestenHex: palette.accent))
            }
            HStack(spacing: 10) {
                Circle()
                    .fill(Color(vestenHex: palette.accent))
                    .frame(width: 34, height: 34)
                    .overlay(Text("V").font(.subheadline.bold()).foregroundStyle(.white))
                VStack(alignment: .leading, spacing: 2) {
                    Text("Vesten")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Color(vestenHex: palette.ink))
                    Text(i18n.string(for: "app.tagline"))
                        .font(.caption)
                        .foregroundStyle(Color(vestenHex: palette.inkMuted))
                        .lineLimit(1)
                }
                Spacer()
            }
            HStack(spacing: 8) {
                Text(i18n.string(for: "common.message"))
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.white)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 6)
                    .background(Color(vestenHex: palette.accent), in: Capsule())
                Text(palette.isDark ? i18n.string(for: "theme.dark") : i18n.string(for: "theme.light"))
                    .font(.caption)
                    .foregroundStyle(Color(vestenHex: palette.inkMuted))
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .background(Color(vestenHex: palette.elevated), in: Capsule())
            }
        }
        .padding(16)
        .background(Color(vestenHex: palette.surface), in: RoundedRectangle(cornerRadius: 16))
        .overlay(
            RoundedRectangle(cornerRadius: 16)
                .strokeBorder(Color(vestenHex: palette.border), lineWidth: 1)
        )
    }

    private func presetCard(preset: VestenThemePalette, isCustom: Bool) -> some View {
        let selected = themes.selectedId == preset.id
        return VStack(alignment: .leading, spacing: 8) {
            Button {
                themes.select(preset.id)
            } label: {
                VStack(alignment: .leading, spacing: 8) {
                    HStack(spacing: 4) {
                        Circle().fill(Color(vestenHex: preset.bg)).frame(width: 14, height: 14)
                        Circle().fill(Color(vestenHex: preset.surface)).frame(width: 14, height: 14)
                        Circle().fill(Color(vestenHex: preset.elevated)).frame(width: 14, height: 14)
                        Circle().fill(Color(vestenHex: preset.accent)).frame(width: 14, height: 14)
                        Spacer()
                        if selected {
                            Image(systemName: "checkmark.circle.fill")
                                .font(.caption)
                                .foregroundStyle(Color(vestenHex: preset.accent))
                        }
                    }
                    Text(preset.name)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Color(vestenHex: preset.ink))
                        .lineLimit(1)
                    Text(preset.isDark ? i18n.string(for: "theme.dark") : i18n.string(for: "theme.light"))
                        .font(.caption2)
                        .foregroundStyle(Color(vestenHex: preset.inkMuted))
                }
                .padding(12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color(vestenHex: preset.surface), in: RoundedRectangle(cornerRadius: 14))
                .overlay(
                    RoundedRectangle(cornerRadius: 14)
                        .strokeBorder(
                            selected ? Color(vestenHex: preset.accent) : Color(vestenHex: preset.border),
                            lineWidth: selected ? 2 : 1
                        )
                )
            }
            .buttonStyle(.plain)

            HStack(spacing: 10) {
                Button {
                    _ = themes.duplicate(preset)
                    feedbackMessage = i18n.string(for: "theme.duplicated")
                } label: {
                    Image(systemName: "plus.square.on.square").font(.caption)
                }
                if isCustom {
                    Button {
                        editingTheme = preset
                        showEditor = true
                    } label: {
                        Image(systemName: "pencil").font(.caption)
                    }
                    Button(role: .destructive) {
                        themes.deleteCustom(id: preset.id)
                    } label: {
                        Image(systemName: "trash").font(.caption)
                    }
                }
                Spacer()
            }
            .foregroundStyle(Color(vestenHex: themes.activePalette.inkMuted))
            .padding(.horizontal, 4)
        }
    }
}

struct VestenColorWheel: View {
    let selectedHex: String
    let onPick: (String) -> Void

    @State private var hue: Double = 0.03
    @State private var saturation: Double = 0.34
    @State private var brightness: Double = 0.85

    var body: some View {
        let picked = Color(hue: hue, saturation: saturation, brightness: brightness)
        VStack(spacing: 10) {
            GeometryReader { geo in
                let side = min(geo.size.width, geo.size.height)
                let radius = side / 2
                let center = CGPoint(x: side / 2, y: side / 2)
                ZStack {
                    Circle()
                        .fill(
                            AngularGradient(
                                gradient: Gradient(colors: [.red, .yellow, .green, .cyan, .blue, .purple, .red]),
                                center: .center
                            )
                        )
                    Circle()
                        .fill(
                            RadialGradient(
                                colors: [.white, .clear],
                                center: .center,
                                startRadius: 0,
                                endRadius: radius
                            )
                        )
                    if brightness < 0.99 {
                        Circle().fill(Color.black.opacity(1.0 - brightness))
                    }
                    Circle()
                        .fill(picked)
                        .frame(width: 18, height: 18)
                        .overlay(Circle().strokeBorder(Color.white, lineWidth: 2.5))
                        .position(
                            x: center.x + CGFloat(cos(hue * 2 * .pi) * saturation) * radius,
                            y: center.y + CGFloat(sin(hue * 2 * .pi) * saturation) * radius
                        )
                }
                .contentShape(Circle())
                .gesture(
                    DragGesture(minimumDistance: 0)
                        .onChanged { value in
                            let dx = value.location.x - center.x
                            let dy = value.location.y - center.y
                            let dist = min(hypot(dx, dy), radius)
                            var ang = atan2(dy, dx) / (2 * .pi)
                            if ang < 0 { ang += 1 }
                            hue = ang
                            saturation = Double(dist / max(radius, 1))
                            onPick(Color(hue: hue, saturation: saturation, brightness: brightness).vestenHexString())
                        }
                )
            }
            .frame(width: 190, height: 190)

            HStack(spacing: 10) {
                Circle()
                    .fill(picked)
                    .frame(width: 24, height: 24)
                    .overlay(Circle().strokeBorder(Color.white.opacity(0.4), lineWidth: 1))
                Text(picked.vestenHexString())
                    .font(.system(.caption, design: .monospaced).weight(.semibold))
                Slider(value: $brightness, in: 0.1...1.0) { _ in
                    onPick(Color(hue: hue, saturation: saturation, brightness: brightness).vestenHexString())
                }
            }
        }
        .onAppear { syncFromHex(selectedHex) }
        .onChange(of: selectedHex) { next in syncFromHex(next) }
    }

    private func syncFromHex(_ hex: String) {
        let ui = UIColor(Color(vestenHex: hex))
        var h: CGFloat = 0
        var s: CGFloat = 0
        var b: CGFloat = 0
        var a: CGFloat = 0
        if ui.getHue(&h, saturation: &s, brightness: &b, alpha: &a) {
            hue = Double(h)
            saturation = Double(s)
            brightness = max(Double(b), 0.12)
        }
    }
}

struct ThemeEditorSheet: View {
    @ObservedObject private var i18n = I18n.shared
    @Environment(\.dismiss) private var dismiss

    let onSave: (VestenThemePalette) -> Void

    @State private var themeId: String
    @State private var name: String
    @State private var isDark: Bool
    @State private var bgHex: String
    @State private var surfaceHex: String
    @State private var elevatedHex: String
    @State private var borderHex: String
    @State private var inkHex: String
    @State private var inkMutedHex: String
    @State private var accentHex: String

    init(initial: VestenThemePalette, onSave: @escaping (VestenThemePalette) -> Void) {
        self.onSave = onSave
        _themeId = State(initialValue: initial.id)
        _name = State(initialValue: initial.name)
        _isDark = State(initialValue: initial.isDark)
        _bgHex = State(initialValue: initial.bg)
        _surfaceHex = State(initialValue: initial.surface)
        _elevatedHex = State(initialValue: initial.elevated)
        _borderHex = State(initialValue: initial.border)
        _inkHex = State(initialValue: initial.ink)
        _inkMutedHex = State(initialValue: initial.inkMuted)
        _accentHex = State(initialValue: initial.accent)
    }

    private var draftPalette: VestenThemePalette {
        VestenThemePalette(
            id: themeId,
            name: name,
            isDark: isDark,
            bg: bgHex,
            surface: surfaceHex,
            elevated: elevatedHex,
            border: borderHex,
            ink: inkHex,
            inkMuted: inkMutedHex,
            accent: accentHex
        ).sanitized()
    }

    var body: some View {
        let preview = draftPalette
        NavigationStack {
            Form {
                Section(i18n.string(for: "theme.preview")) {
                    VStack(alignment: .leading, spacing: 8) {
                        Text(preview.name)
                            .font(.headline)
                            .foregroundStyle(Color(vestenHex: preview.ink))
                        Text(i18n.string(for: "app.tagline"))
                            .font(.caption)
                            .foregroundStyle(Color(vestenHex: preview.inkMuted))
                        Text(i18n.string(for: "common.message"))
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(.white)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 6)
                            .background(Color(vestenHex: preview.accent), in: Capsule())
                    }
                    .padding(12)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Color(vestenHex: preview.surface), in: RoundedRectangle(cornerRadius: 12))
                    .overlay(
                        RoundedRectangle(cornerRadius: 12)
                            .strokeBorder(Color(vestenHex: preview.border), lineWidth: 1)
                    )
                    .listRowBackground(Color(vestenHex: preview.bg))
                }

                Section(i18n.string(for: "crew.details")) {
                    TextField(i18n.string(for: "theme.name"), text: $name)
                    Toggle(i18n.string(for: "theme.dark"), isOn: $isDark)
                }

                Section(i18n.string(for: "theme.colors")) {
                    colorRow(label: i18n.string(for: "theme.bg"), hex: $bgHex)
                    colorRow(label: i18n.string(for: "theme.surface"), hex: $surfaceHex)
                    colorRow(label: i18n.string(for: "theme.elevated"), hex: $elevatedHex)
                    colorRow(label: i18n.string(for: "theme.border"), hex: $borderHex)
                    colorRow(label: i18n.string(for: "theme.ink"), hex: $inkHex)
                    colorRow(label: i18n.string(for: "theme.inkMuted"), hex: $inkMutedHex)
                    colorRow(label: i18n.string(for: "theme.accent"), hex: $accentHex)
                }
            }
            .navigationTitle(i18n.string(for: "theme.edit"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button(i18n.string(for: "common.cancel")) { dismiss() }
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Button(i18n.string(for: "common.save")) {
                        onSave(draftPalette)
                        dismiss()
                    }
                }
            }
        }
    }

    private func colorRow(label: String, hex: Binding<String>) -> some View {
        let colorBinding = Binding<Color>(
            get: { Color(vestenHex: hex.wrappedValue) },
            set: { hex.wrappedValue = $0.vestenHexString() }
        )
        return HStack(spacing: 12) {
            ColorPicker(label, selection: colorBinding, supportsOpacity: false)
            TextField("#000000", text: hex)
                .font(.system(.caption, design: .monospaced))
                .textInputAutocapitalization(.characters)
                .autocorrectionDisabled()
                .multilineTextAlignment(.trailing)
                .frame(width: 82)
        }
    }
}
