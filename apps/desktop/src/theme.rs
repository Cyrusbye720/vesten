use iced::border::Radius;
use iced::overlay::menu;
use iced::widget::{button, container, pick_list, text_input};
use iced::{Background, Border, Color, Theme};
use serde::{Deserialize, Serialize};
use std::sync::{OnceLock, RwLock};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ThemeSpec {
    pub id: String,
    pub name: String,
    #[serde(rename = "isDark")]
    pub is_dark: bool,
    pub bg: String,
    pub surface: String,
    pub elevated: String,
    pub border: String,
    pub ink: String,
    #[serde(rename = "inkMuted")]
    pub ink_muted: String,
    pub accent: String,
}

#[derive(Debug, Clone, Copy)]
pub struct Palette {
    pub is_dark: bool,
    pub bg: Color,
    pub surface: Color,
    pub elevated: Color,
    pub border: Color,
    pub ink: Color,
    pub ink_muted: Color,
    pub accent: Color,
    pub accent_soft: Color,
    pub on_accent: Color,
    pub success: Color,
    pub danger: Color,
    pub backdrop: Color,
}

#[derive(Debug, Clone, PartialEq)]
pub struct BubblePrefs {
    pub outgoing: Option<String>,
    pub incoming: Option<String>,
    pub radius: f32,
    pub font_size: u32,
}

impl Default for BubblePrefs {
    fn default() -> Self {
        Self {
            outgoing: None,
            incoming: None,
            radius: 16.0,
            font_size: 14,
        }
    }
}

static ACTIVE_SPEC: OnceLock<RwLock<ThemeSpec>> = OnceLock::new();
static ACTIVE_BUBBLES: OnceLock<RwLock<BubblePrefs>> = OnceLock::new();

fn active_slot() -> &'static RwLock<ThemeSpec> {
    ACTIVE_SPEC.get_or_init(|| RwLock::new(preset_rosegold()))
}

fn bubble_slot() -> &'static RwLock<BubblePrefs> {
    ACTIVE_BUBBLES.get_or_init(|| RwLock::new(BubblePrefs::default()))
}

pub fn set_bubble_prefs(prefs: &BubblePrefs) {
    if let Ok(mut guard) = bubble_slot().write() {
        *guard = prefs.clone();
    }
}

pub fn active_bubble_prefs() -> BubblePrefs {
    bubble_slot()
        .read()
        .map(|g| g.clone())
        .unwrap_or_default()
}

pub fn set_active_spec(spec: &ThemeSpec) {
    if let Ok(mut guard) = active_slot().write() {
        *guard = spec.clone();
    }
}

pub fn active_spec() -> ThemeSpec {
    active_slot()
        .read()
        .map(|g| g.clone())
        .unwrap_or_else(|_| preset_rosegold())
}

pub fn active_palette() -> Palette {
    Palette::from_spec(&active_spec())
}

pub fn ink() -> Color {
    active_palette().ink
}

pub fn muted() -> Color {
    active_palette().ink_muted
}

pub fn accent() -> Color {
    active_palette().accent
}

pub fn accent_soft() -> Color {
    active_palette().accent_soft
}

pub fn on_accent() -> Color {
    active_palette().on_accent
}

pub fn success() -> Color {
    active_palette().success
}

pub fn danger() -> Color {
    active_palette().danger
}

pub fn preset_rosegold() -> ThemeSpec {
    ThemeSpec {
        id: "rosegold".to_string(),
        name: "Rose Gold".to_string(),
        is_dark: true,
        bg: "#120E0F".to_string(),
        surface: "#1A1416".to_string(),
        elevated: "#241B1E".to_string(),
        border: "#36282C".to_string(),
        ink: "#F4ECEB".to_string(),
        ink_muted: "#A99699".to_string(),
        accent: "#D89A8E".to_string(),
    }
}

pub fn preset_blush_chalk() -> ThemeSpec {
    ThemeSpec {
        id: "rosegold-light".to_string(),
        name: "Blush Chalk".to_string(),
        is_dark: false,
        bg: "#FAF5F3".to_string(),
        surface: "#FFFFFF".to_string(),
        elevated: "#F2E9E6".to_string(),
        border: "#E0D1CC".to_string(),
        ink: "#23191B".to_string(),
        ink_muted: "#735F62".to_string(),
        accent: "#B86F66".to_string(),
    }
}

pub fn preset_graphite() -> ThemeSpec {
    ThemeSpec {
        id: "graphite".to_string(),
        name: "Graphite".to_string(),
        is_dark: true,
        bg: "#0F1115".to_string(),
        surface: "#161920".to_string(),
        elevated: "#1E222B".to_string(),
        border: "#282D38".to_string(),
        ink: "#EEF0F4".to_string(),
        ink_muted: "#9199A8".to_string(),
        accent: "#5C7CFA".to_string(),
    }
}

pub fn preset_chalk() -> ThemeSpec {
    ThemeSpec {
        id: "chalk".to_string(),
        name: "Chalk".to_string(),
        is_dark: false,
        bg: "#F5F4F0".to_string(),
        surface: "#FFFFFF".to_string(),
        elevated: "#ECEAE4".to_string(),
        border: "#D8D4CA".to_string(),
        ink: "#17191F".to_string(),
        ink_muted: "#5C6370".to_string(),
        accent: "#3B5BDB".to_string(),
    }
}

pub fn preset_pine() -> ThemeSpec {
    ThemeSpec {
        id: "pine".to_string(),
        name: "Pine".to_string(),
        is_dark: true,
        bg: "#0E1412".to_string(),
        surface: "#151E1B".to_string(),
        elevated: "#1D2824".to_string(),
        border: "#293832".to_string(),
        ink: "#EDF2F0".to_string(),
        ink_muted: "#8DA39B".to_string(),
        accent: "#4FA88B".to_string(),
    }
}

pub fn preset_dusk() -> ThemeSpec {
    ThemeSpec {
        id: "dusk".to_string(),
        name: "Dusk".to_string(),
        is_dark: true,
        bg: "#141118".to_string(),
        surface: "#1D1823".to_string(),
        elevated: "#26202E".to_string(),
        border: "#342C3F".to_string(),
        ink: "#F0EDF4".to_string(),
        ink_muted: "#9D93AA".to_string(),
        accent: "#C08497".to_string(),
    }
}

pub fn presets() -> Vec<ThemeSpec> {
    vec![
        preset_rosegold(),
        preset_blush_chalk(),
        preset_graphite(),
        preset_chalk(),
        preset_pine(),
        preset_dusk(),
    ]
}

pub fn is_preset_id(id: &str) -> bool {
    matches!(id, "rosegold" | "rosegold-light" | "graphite" | "chalk" | "pine" | "dusk")
}

pub fn resolve_theme(active_id: &str, custom: &[ThemeSpec]) -> ThemeSpec {
    for p in presets() {
        if p.id == active_id {
            return p;
        }
    }
    if let Some(c) = custom.iter().find(|t| t.id == active_id) {
        return c.clone();
    }
    preset_rosegold()
}

pub fn hsv_to_rgb(h: f32, s: f32, v: f32) -> Color {
    let h = h.rem_euclid(360.0);
    let s = s.clamp(0.0, 1.0);
    let v = v.clamp(0.0, 1.0);
    let c = v * s;
    let x = c * (1.0 - ((h / 60.0) % 2.0 - 1.0).abs());
    let m = v - c;
    let (r1, g1, b1) = match h {
        h if h < 60.0 => (c, x, 0.0),
        h if h < 120.0 => (x, c, 0.0),
        h if h < 180.0 => (0.0, c, x),
        h if h < 240.0 => (0.0, x, c),
        h if h < 300.0 => (x, 0.0, c),
        _ => (c, 0.0, x),
    };
    Color::from_rgb(r1 + m, g1 + m, b1 + m)
}

pub fn rgb_to_hsv(c: Color) -> (f32, f32, f32) {
    let max = c.r.max(c.g).max(c.b);
    let min = c.r.min(c.g).min(c.b);
    let delta = max - min;
    let h = if delta <= 0.0001 {
        0.0
    } else if (max - c.r).abs() <= 0.0001 {
        60.0 * (((c.g - c.b) / delta).rem_euclid(6.0))
    } else if (max - c.g).abs() <= 0.0001 {
        60.0 * ((c.b - c.r) / delta + 2.0)
    } else {
        60.0 * ((c.r - c.g) / delta + 4.0)
    };
    let s = if max <= 0.0001 { 0.0 } else { delta / max };
    (h, s, max)
}

pub fn color_to_hex(c: Color) -> String {
    let r = (c.r.clamp(0.0, 1.0) * 255.0).round() as u8;
    let g = (c.g.clamp(0.0, 1.0) * 255.0).round() as u8;
    let b = (c.b.clamp(0.0, 1.0) * 255.0).round() as u8;
    format!("#{r:02X}{g:02X}{b:02X}")
}

pub fn parse_hex_color(raw: &str) -> Option<Color> {
    let hex = raw.trim().trim_start_matches('#');
    if hex.len() != 6 {
        return None;
    }
    let r = u8::from_str_radix(&hex[0..2], 16).ok()?;
    let g = u8::from_str_radix(&hex[2..4], 16).ok()?;
    let b = u8::from_str_radix(&hex[4..6], 16).ok()?;
    Some(Color::from_rgb8(r, g, b))
}

pub fn normalize_hex(raw: &str) -> Option<String> {
    let hex = raw.trim().trim_start_matches('#');
    if hex.len() != 6 || !hex.chars().all(|c| c.is_ascii_hexdigit()) {
        return None;
    }
    Some(format!("#{}", hex.to_ascii_uppercase()))
}

pub fn sanitize_spec(spec: &ThemeSpec) -> ThemeSpec {
    let fallback = if spec.is_dark {
        preset_rosegold()
    } else {
        preset_blush_chalk()
    };
    let name = if spec.name.trim().is_empty() {
        "Custom".to_string()
    } else {
        spec.name.trim().chars().take(36).collect()
    };
    let id = if spec.id.trim().is_empty() {
        format!("custom-{}", crate::time_util::now_unix_secs())
    } else {
        spec.id.trim().to_string()
    };
    ThemeSpec {
        id,
        name,
        is_dark: spec.is_dark,
        bg: normalize_hex(&spec.bg).unwrap_or(fallback.bg),
        surface: normalize_hex(&spec.surface).unwrap_or(fallback.surface),
        elevated: normalize_hex(&spec.elevated).unwrap_or(fallback.elevated),
        border: normalize_hex(&spec.border).unwrap_or(fallback.border),
        ink: normalize_hex(&spec.ink).unwrap_or(fallback.ink),
        ink_muted: normalize_hex(&spec.ink_muted).unwrap_or(fallback.ink_muted),
        accent: normalize_hex(&spec.accent).unwrap_or(fallback.accent),
    }
}

fn with_alpha(c: Color, a: f32) -> Color {
    Color { a, ..c }
}

fn mix_color(a: Color, b: Color, t: f32) -> Color {
    let t = t.clamp(0.0, 1.0);
    Color::from_rgba(
        a.r + (b.r - a.r) * t,
        a.g + (b.g - a.g) * t,
        a.b + (b.b - a.b) * t,
        1.0,
    )
}

fn relative_luminance(c: Color) -> f32 {
    0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b
}

impl Palette {
    pub fn from_spec(spec: &ThemeSpec) -> Self {
        let fb = if spec.is_dark {
            preset_graphite()
        } else {
            preset_chalk()
        };
        let bg = parse_hex_color(&spec.bg).or_else(|| parse_hex_color(&fb.bg)).unwrap();
        let surface = parse_hex_color(&spec.surface).or_else(|| parse_hex_color(&fb.surface)).unwrap();
        let elevated = parse_hex_color(&spec.elevated).or_else(|| parse_hex_color(&fb.elevated)).unwrap();
        let border = parse_hex_color(&spec.border).or_else(|| parse_hex_color(&fb.border)).unwrap();
        let ink = parse_hex_color(&spec.ink).or_else(|| parse_hex_color(&fb.ink)).unwrap();
        let ink_muted = parse_hex_color(&spec.ink_muted).or_else(|| parse_hex_color(&fb.ink_muted)).unwrap();
        let accent = parse_hex_color(&spec.accent).or_else(|| parse_hex_color(&fb.accent)).unwrap();
        let accent_soft = if spec.is_dark {
            mix_color(accent, Color::WHITE, 0.22)
        } else {
            mix_color(accent, Color::BLACK, 0.14)
        };
        let on_accent = if relative_luminance(accent) > 0.56 {
            Color::from_rgb8(0x11, 0x13, 0x18)
        } else {
            Color::WHITE
        };
        let success = if spec.is_dark {
            Color::from_rgb8(0x3D, 0xB8, 0x8A)
        } else {
            Color::from_rgb8(0x1F, 0x7A, 0x5A)
        };
        let danger = if spec.is_dark {
            Color::from_rgb8(0xE0, 0x5B, 0x62)
        } else {
            Color::from_rgb8(0xC2, 0x35, 0x3D)
        };
        let backdrop = if spec.is_dark {
            Color::from_rgba(0.03, 0.035, 0.05, 0.78)
        } else {
            Color::from_rgba(0.09, 0.10, 0.12, 0.50)
        };
        Self {
            is_dark: spec.is_dark,
            bg,
            surface,
            elevated,
            border,
            ink,
            ink_muted,
            accent,
            accent_soft,
            on_accent,
            success,
            danger,
            backdrop,
        }
    }
}

pub fn build_iced_theme(spec: &ThemeSpec) -> Theme {
    let p = Palette::from_spec(spec);
    Theme::custom(
        spec.name.clone(),
        iced::theme::Palette {
            background: p.bg,
            text: p.ink,
            primary: p.accent,
            success: p.success,
            warning: p.accent_soft,
            danger: p.danger,
        },
    )
}

pub fn curated_swatches(field: &str, is_dark: bool) -> &'static [&'static str] {
    match (field, is_dark) {
        ("bg", true) => &["#0F1115", "#0E1412", "#141118", "#121316", "#101418", "#161412"],
        ("bg", false) => &["#F5F4F0", "#F7F6F2", "#F2F4F7", "#F4F5F2", "#F8F3F4", "#FAF9F6"],
        ("surface", true) => &["#161920", "#151E1B", "#1D1823", "#1A1B20", "#161C22", "#1F1C19"],
        ("surface", false) => &["#FFFFFF", "#FCFBF8", "#F9FAFC", "#F8FAF7", "#FDFBFC", "#FFFFFF"],
        ("elevated", true) => &["#1E222B", "#1D2824", "#26202E", "#24262D", "#1E2630", "#2A2622"],
        ("elevated", false) => &["#ECEAE4", "#E9E7E0", "#E7EBF0", "#E6EBE5", "#EFE8EA", "#EDEDEA"],
        ("border", true) => &["#282D38", "#293832", "#342C3F", "#32353E", "#2B3644", "#3B3530"],
        ("border", false) => &["#D8D4CA", "#D2CFC4", "#CDD4DF", "#CCD4CB", "#DECED2", "#D9D6CE"],
        ("ink", true) => &["#EEF0F4", "#EDF2F0", "#F0EDF4", "#F4F2ED", "#E6ECF2", "#F2EFEA"],
        ("ink", false) => &["#17191F", "#1B2420", "#261E2A", "#1C1917", "#14202C", "#111318"],
        ("inkMuted", true) => &["#9199A8", "#8DA39B", "#9D93AA", "#9C9890", "#8B9AAB", "#A39B93"],
        ("inkMuted", false) => &["#5C6370", "#556861", "#6C5D72", "#66615B", "#526375", "#60646E"],
        ("accent", _) => &["#D89A8E", "#B86F66", "#C08497", "#4FA88B", "#5C7CFA", "#8E7CC3", "#4F9DA6"],
        _ => &["#D89A8E", "#B86F66", "#C08497", "#4FA88B"],
    }
}

pub fn surface_card(_theme: &Theme) -> container::Style {
    let p = active_palette();
    container::Style {
        background: Some(Background::Color(p.surface)),
        border: Border {
            color: p.border,
            width: 1.0,
            radius: Radius::from(14.0),
        },
        ..Default::default()
    }
}

pub fn post_card(_theme: &Theme) -> container::Style {
    let p = active_palette();
    container::Style {
        background: Some(Background::Color(p.surface)),
        border: Border {
            color: p.border,
            width: 1.0,
            radius: Radius::from(14.0),
        },
        ..Default::default()
    }
}

pub fn elevated_card(_theme: &Theme) -> container::Style {
    let p = active_palette();
    container::Style {
        background: Some(Background::Color(p.elevated)),
        border: Border {
            color: p.border,
            width: 1.0,
            radius: Radius::from(12.0),
        },
        ..Default::default()
    }
}

pub fn modal_overlay(_theme: &Theme) -> container::Style {
    let p = active_palette();
    container::Style {
        background: Some(Background::Color(p.backdrop)),
        ..Default::default()
    }
}

pub fn modal_card(_theme: &Theme) -> container::Style {
    let p = active_palette();
    container::Style {
        background: Some(Background::Color(p.surface)),
        border: Border {
            color: p.border,
            width: 1.0,
            radius: Radius::from(16.0),
        },
        ..Default::default()
    }
}

pub fn rail_style(_theme: &Theme) -> container::Style {
    let p = active_palette();
    container::Style {
        background: Some(Background::Color(p.surface)),
        border: Border {
            color: p.border,
            width: 1.0,
            radius: Radius::from(0.0),
        },
        ..Default::default()
    }
}

pub fn inbox_pane_style(_theme: &Theme) -> container::Style {
    let p = active_palette();
    container::Style {
        background: Some(Background::Color(mix_color(p.bg, p.surface, 0.55))),
        border: Border {
            color: p.border,
            width: 1.0,
            radius: Radius::from(0.0),
        },
        ..Default::default()
    }
}

pub fn drawer_style(_theme: &Theme) -> container::Style {
    rail_style(_theme)
}

pub fn header_style(_theme: &Theme) -> container::Style {
    let p = active_palette();
    container::Style {
        background: Some(Background::Color(p.surface)),
        border: Border {
            color: p.border,
            width: 1.0,
            radius: Radius::from(0.0),
        },
        ..Default::default()
    }
}

pub fn transparent_box(_theme: &Theme) -> container::Style {
    container::Style::default()
}

pub fn pill_badge(_theme: &Theme) -> container::Style {
    let p = active_palette();
    container::Style {
        background: Some(Background::Color(p.accent)),
        text_color: Some(p.on_accent),
        border: Border {
            color: p.accent,
            width: 0.0,
            radius: Radius::from(999.0),
        },
        ..Default::default()
    }
}

pub fn soft_pill(_theme: &Theme) -> container::Style {
    let p = active_palette();
    container::Style {
        background: Some(Background::Color(p.elevated)),
        text_color: Some(p.ink),
        border: Border {
            color: p.border,
            width: 1.0,
            radius: Radius::from(999.0),
        },
        ..Default::default()
    }
}

pub fn online_dot(_theme: &Theme) -> container::Style {
    let p = active_palette();
    container::Style {
        background: Some(Background::Color(p.success)),
        border: Border {
            color: p.surface,
            width: 1.5,
            radius: Radius::from(999.0),
        },
        ..Default::default()
    }
}

pub fn offline_dot(_theme: &Theme) -> container::Style {
    let p = active_palette();
    container::Style {
        background: Some(Background::Color(p.ink_muted)),
        border: Border {
            color: p.surface,
            width: 1.5,
            radius: Radius::from(999.0),
        },
        ..Default::default()
    }
}

pub fn bubble_mine(_theme: &Theme) -> container::Style {
    let p = active_palette();
    let bp = active_bubble_prefs();
    let bg = bp
        .outgoing
        .as_deref()
        .and_then(parse_hex_color)
        .unwrap_or(p.accent);
    let fg = if relative_luminance(bg) > 0.56 {
        Color::from_rgb8(0x16, 0x11, 0x12)
    } else {
        Color::WHITE
    };
    container::Style {
        background: Some(Background::Color(bg)),
        text_color: Some(fg),
        border: Border {
            color: bg,
            width: 0.0,
            radius: Radius::from(bp.radius.clamp(6.0, 24.0)),
        },
        ..Default::default()
    }
}

pub fn bubble_mine_failed(_theme: &Theme) -> container::Style {
    let p = active_palette();
    let bp = active_bubble_prefs();
    container::Style {
        background: Some(Background::Color(with_alpha(p.danger, 0.16))),
        text_color: Some(p.ink),
        border: Border {
            color: p.danger,
            width: 1.0,
            radius: Radius::from(bp.radius.clamp(6.0, 24.0)),
        },
        ..Default::default()
    }
}

pub fn bubble_other(_theme: &Theme) -> container::Style {
    let p = active_palette();
    let bp = active_bubble_prefs();
    let bg = bp
        .incoming
        .as_deref()
        .and_then(parse_hex_color)
        .unwrap_or(p.elevated);
    let fg = if relative_luminance(bg) > 0.56 {
        Color::from_rgb8(0x1B, 0x15, 0x16)
    } else {
        Color::from_rgb8(0xF4, 0xEC, 0xEB)
    };
    container::Style {
        background: Some(Background::Color(bg)),
        text_color: Some(fg),
        border: Border {
            color: if bp.incoming.is_some() {
                mix_color(bg, p.border, 0.4)
            } else {
                p.border
            },
            width: 1.0,
            radius: Radius::from(bp.radius.clamp(6.0, 24.0)),
        },
        ..Default::default()
    }
}

pub fn reaction_pill(_theme: &Theme) -> container::Style {
    let p = active_palette();
    container::Style {
        background: Some(Background::Color(p.surface)),
        text_color: Some(p.ink),
        border: Border {
            color: p.border,
            width: 1.0,
            radius: Radius::from(999.0),
        },
        ..Default::default()
    }
}

pub fn avatar_badge(_theme: &Theme) -> container::Style {
    let p = active_palette();
    container::Style {
        background: Some(Background::Color(p.elevated)),
        border: Border {
            color: p.border,
            width: 1.5,
            radius: Radius::from(999.0),
        },
        ..Default::default()
    }
}

pub fn ember_ring_active(_theme: &Theme) -> container::Style {
    let p = active_palette();
    container::Style {
        background: Some(Background::Color(with_alpha(p.accent, 0.12))),
        border: Border {
            color: p.accent,
            width: 2.0,
            radius: Radius::from(999.0),
        },
        ..Default::default()
    }
}

pub fn ember_ring_add(_theme: &Theme) -> container::Style {
    let p = active_palette();
    container::Style {
        background: Some(Background::Color(p.elevated)),
        border: Border {
            color: p.border,
            width: 1.5,
            radius: Radius::from(999.0),
        },
        ..Default::default()
    }
}

pub fn grid_tile(_theme: &Theme) -> container::Style {
    let p = active_palette();
    container::Style {
        background: Some(Background::Color(p.elevated)),
        border: Border {
            color: p.border,
            width: 1.0,
            radius: Radius::from(10.0),
        },
        ..Default::default()
    }
}

pub fn toast_error(_theme: &Theme) -> container::Style {
    let p = active_palette();
    container::Style {
        background: Some(Background::Color(with_alpha(p.danger, 0.12))),
        border: Border {
            color: p.danger,
            width: 1.0,
            radius: Radius::from(10.0),
        },
        ..Default::default()
    }
}

pub fn toast_notice(_theme: &Theme) -> container::Style {
    let p = active_palette();
    container::Style {
        background: Some(Background::Color(with_alpha(p.success, 0.12))),
        border: Border {
            color: p.success,
            width: 1.0,
            radius: Radius::from(10.0),
        },
        ..Default::default()
    }
}

pub fn swatch_box(color: Color, selected: bool) -> impl Fn(&Theme) -> container::Style {
    move |_theme| {
        let p = active_palette();
        container::Style {
            background: Some(Background::Color(color)),
            border: Border {
                color: if selected { p.ink } else { p.border },
                width: if selected { 2.0 } else { 1.0 },
                radius: Radius::from(6.0),
            },
            ..Default::default()
        }
    }
}

pub fn preview_shell(spec: ThemeSpec) -> impl Fn(&Theme) -> container::Style {
    move |_theme| {
        let pp = Palette::from_spec(&spec);
        container::Style {
            background: Some(Background::Color(pp.bg)),
            border: Border {
                color: pp.border,
                width: 1.0,
                radius: Radius::from(12.0),
            },
            ..Default::default()
        }
    }
}

pub fn preview_surface(spec: ThemeSpec) -> impl Fn(&Theme) -> container::Style {
    move |_theme| {
        let pp = Palette::from_spec(&spec);
        container::Style {
            background: Some(Background::Color(pp.surface)),
            border: Border {
                color: pp.border,
                width: 1.0,
                radius: Radius::from(10.0),
            },
            ..Default::default()
        }
    }
}

pub fn preview_chip(spec: ThemeSpec) -> impl Fn(&Theme) -> container::Style {
    move |_theme| {
        let pp = Palette::from_spec(&spec);
        container::Style {
            background: Some(Background::Color(pp.accent)),
            border: Border {
                color: pp.accent,
                width: 0.0,
                radius: Radius::from(8.0),
            },
            ..Default::default()
        }
    }
}

pub fn primary_button(_theme: &Theme, status: button::Status) -> button::Style {
    let p = active_palette();
    let bg = match status {
        button::Status::Hovered => p.accent_soft,
        button::Status::Pressed => mix_color(p.accent, Color::BLACK, 0.16),
        button::Status::Disabled => p.elevated,
        button::Status::Active => p.accent,
    };
    button::Style {
        background: Some(Background::Color(bg)),
        text_color: if matches!(status, button::Status::Disabled) {
            p.ink_muted
        } else {
            p.on_accent
        },
        border: Border {
            color: bg,
            width: 0.0,
            radius: Radius::from(10.0),
        },
        ..Default::default()
    }
}

pub fn nav_button(active: bool) -> impl Fn(&Theme, button::Status) -> button::Style {
    move |_theme, status| {
        let p = active_palette();
        let bg = if active {
            p.elevated
        } else if matches!(status, button::Status::Hovered) {
            with_alpha(p.ink, 0.06)
        } else {
            Color::TRANSPARENT
        };
        button::Style {
            background: Some(Background::Color(bg)),
            text_color: if active { p.ink } else { p.ink_muted },
            border: Border {
                color: if active { p.border } else { Color::TRANSPARENT },
                width: if active { 1.0 } else { 0.0 },
                radius: Radius::from(10.0),
            },
            ..Default::default()
        }
    }
}

pub fn conv_row_button(active: bool) -> impl Fn(&Theme, button::Status) -> button::Style {
    move |_theme, status| {
        let p = active_palette();
        let bg = if active {
            p.elevated
        } else if matches!(status, button::Status::Hovered) {
            with_alpha(p.ink, 0.05)
        } else {
            Color::TRANSPARENT
        };
        button::Style {
            background: Some(Background::Color(bg)),
            text_color: p.ink,
            border: Border {
                color: if active { p.border } else { Color::TRANSPARENT },
                width: if active { 1.0 } else { 0.0 },
                radius: Radius::from(10.0),
            },
            ..Default::default()
        }
    }
}

pub fn tab_button(active: bool) -> impl Fn(&Theme, button::Status) -> button::Style {
    move |_theme, status| {
        let p = active_palette();
        let bg = if matches!(status, button::Status::Hovered) {
            with_alpha(p.ink, 0.05)
        } else {
            Color::TRANSPARENT
        };
        button::Style {
            background: Some(Background::Color(bg)),
            text_color: if active { p.accent } else { p.ink_muted },
            border: Border {
                color: if active { p.accent } else { p.border },
                width: if active { 1.5 } else { 0.0 },
                radius: Radius::from(10.0),
            },
            ..Default::default()
        }
    }
}

pub fn ghost_button(_theme: &Theme, status: button::Status) -> button::Style {
    let p = active_palette();
    let bg = if matches!(status, button::Status::Hovered) {
        with_alpha(p.ink, 0.06)
    } else {
        Color::TRANSPARENT
    };
    button::Style {
        background: Some(Background::Color(bg)),
        text_color: p.ink,
        border: Border {
            color: Color::TRANSPARENT,
            width: 0.0,
            radius: Radius::from(10.0),
        },
        ..Default::default()
    }
}

pub fn soft_button(_theme: &Theme, status: button::Status) -> button::Style {
    let p = active_palette();
    let bg = if matches!(status, button::Status::Hovered) {
        mix_color(p.elevated, p.ink, 0.07)
    } else {
        p.elevated
    };
    button::Style {
        background: Some(Background::Color(bg)),
        text_color: p.ink,
        border: Border {
            color: p.border,
            width: 1.0,
            radius: Radius::from(10.0),
        },
        ..Default::default()
    }
}

pub fn danger_button(_theme: &Theme, status: button::Status) -> button::Style {
    let p = active_palette();
    let alpha = if matches!(status, button::Status::Hovered) {
        0.22
    } else {
        0.12
    };
    button::Style {
        background: Some(Background::Color(with_alpha(p.danger, alpha))),
        text_color: p.danger,
        border: Border {
            color: p.danger,
            width: 1.0,
            radius: Radius::from(10.0),
        },
        ..Default::default()
    }
}

pub fn frost_input(_theme: &Theme, status: text_input::Status) -> text_input::Style {
    let p = active_palette();
    let border_color = match status {
        text_input::Status::Focused { .. } => p.accent,
        text_input::Status::Hovered => mix_color(p.border, p.ink, 0.25),
        _ => p.border,
    };
    text_input::Style {
        background: Background::Color(p.elevated),
        border: Border {
            color: border_color,
            width: 1.0,
            radius: Radius::from(10.0),
        },
        icon: p.ink_muted,
        placeholder: p.ink_muted,
        value: p.ink,
        selection: with_alpha(p.accent, 0.30),
    }
}

pub fn frost_pick_list(_theme: &Theme, status: pick_list::Status) -> pick_list::Style {
    let p = active_palette();
    let border_color = match status {
        pick_list::Status::Opened { .. } => p.accent,
        pick_list::Status::Hovered => mix_color(p.border, p.ink, 0.25),
        _ => p.border,
    };
    pick_list::Style {
        text_color: p.ink,
        placeholder_color: p.ink_muted,
        handle_color: p.ink_muted,
        background: Background::Color(p.elevated),
        border: Border {
            color: border_color,
            width: 1.0,
            radius: Radius::from(10.0),
        },
    }
}

pub fn frost_menu(_theme: &Theme) -> menu::Style {
    let p = active_palette();
    menu::Style {
        background: Background::Color(p.surface),
        border: Border {
            color: p.border,
            width: 1.0,
            radius: Radius::from(10.0),
        },
        text_color: p.ink,
        selected_text_color: p.on_accent,
        selected_background: Background::Color(p.accent),
        shadow: Default::default(),
    }
}
