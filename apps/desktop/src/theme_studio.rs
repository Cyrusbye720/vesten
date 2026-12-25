use iced::widget::canvas::{self, Canvas, Event, Frame, Geometry, Path, Stroke};
use iced::widget::{button, column, container, row, slider, text, text_input, toggler, Space};
use iced::{mouse, Alignment, Color, Element, Length, Point, Rectangle, Renderer, Theme};

use crate::theme::{self, BubblePrefs, Palette, ThemeSpec};

#[derive(Debug, Clone)]
pub enum StudioMsg {
    SelectTheme(String),
    NewTheme,
    EditTheme(String),
    DuplicateTheme(String),
    DeleteTheme(String),
    CloseEditor,
    DraftName(String),
    DraftIsDark(bool),
    DraftField(&'static str, String),
    WheelTarget(&'static str),
    WheelPick(f32, f32),
    WheelBrightness(f32),
    BubbleRadius(f32),
    BubbleFontSize(u32),
    ResetBubbles,
    SaveDraft,
    JsonBuffer(String),
    ExportJson,
    CopyJson,
    ImportJson,
}

#[derive(Debug, Clone)]
pub struct StudioState {
    pub editor_open: bool,
    pub editing_id: Option<String>,
    pub draft: ThemeSpec,
    pub json_buffer: String,
    pub wheel_target: &'static str,
    pub wheel_hue: f32,
    pub wheel_sat: f32,
    pub wheel_val: f32,
}

impl Default for StudioState {
    fn default() -> Self {
        let base = theme::preset_rosegold();
        let (h, s, v) = theme::parse_hex_color(&base.accent)
            .map(theme::rgb_to_hsv)
            .unwrap_or((10.0, 0.34, 0.85));
        Self {
            editor_open: false,
            editing_id: None,
            draft: base,
            json_buffer: String::new(),
            wheel_target: "accent",
            wheel_hue: h,
            wheel_sat: s,
            wheel_val: v,
        }
    }
}

impl StudioState {
    pub fn open_new(&mut self, base: &ThemeSpec) {
        self.editing_id = None;
        self.draft = ThemeSpec {
            id: format!("custom-{}", crate::time_util::now_unix_secs()),
            name: format!("{} Copy", base.name),
            ..base.clone()
        };
        self.sync_wheel_from_hex(&self.draft.accent.clone());
        self.editor_open = true;
    }

    pub fn open_edit(&mut self, spec: &ThemeSpec) {
        self.editing_id = Some(spec.id.clone());
        self.draft = spec.clone();
        self.sync_wheel_from_hex(&self.draft.accent.clone());
        self.editor_open = true;
    }

    pub fn sync_wheel_from_hex(&mut self, hex: &str) {
        if let Some(c) = theme::parse_hex_color(hex) {
            let (h, s, v) = theme::rgb_to_hsv(c);
            self.wheel_hue = h;
            self.wheel_sat = s;
            self.wheel_val = v.max(0.12);
        }
    }

    pub fn set_field(&mut self, field: &str, value: String) {
        match field {
            "bg" => self.draft.bg = value,
            "surface" => self.draft.surface = value,
            "elevated" => self.draft.elevated = value,
            "border" => self.draft.border = value,
            "ink" => self.draft.ink = value,
            "inkMuted" => self.draft.ink_muted = value,
            "accent" => self.draft.accent = value,
            _ => {}
        }
    }

    pub fn field_value<'a>(&'a self, field: &str) -> &'a str {
        match field {
            "bg" => &self.draft.bg,
            "surface" => &self.draft.surface,
            "elevated" => &self.draft.elevated,
            "border" => &self.draft.border,
            "ink" => &self.draft.ink,
            "inkMuted" => &self.draft.ink_muted,
            "accent" => &self.draft.accent,
            _ => "",
        }
    }
}

pub fn parse_import_json(raw: &str) -> Result<Vec<ThemeSpec>, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Paste a theme JSON object or array first.".to_string());
    }
    if trimmed.starts_with('[') {
        let list: Vec<ThemeSpec> =
            serde_json::from_str(trimmed).map_err(|e| format!("Invalid theme JSON: {e}"))?;
        if list.is_empty() {
            return Err("Theme JSON array is empty.".to_string());
        }
        return Ok(list.iter().map(theme::sanitize_spec).collect());
    }
    let single: ThemeSpec =
        serde_json::from_str(trimmed).map_err(|e| format!("Invalid theme JSON: {e}"))?;
    Ok(vec![theme::sanitize_spec(&single)])
}

struct WheelProgram {
    hue: f32,
    sat: f32,
    val: f32,
}

impl canvas::Program<StudioMsg> for WheelProgram {
    type State = bool;

    fn update(
        &self,
        dragging: &mut Self::State,
        event: &Event,
        bounds: Rectangle,
        cursor: mouse::Cursor,
    ) -> Option<canvas::Action<StudioMsg>> {
        let pick_at = |pt: Point| -> Option<(f32, f32)> {
            let cx = bounds.x + bounds.width * 0.5;
            let cy = bounds.y + bounds.height * 0.5;
            let radius = bounds.width.min(bounds.height) * 0.5 - 4.0;
            if radius <= 4.0 {
                return None;
            }
            let dx = pt.x - cx;
            let dy = pt.y - cy;
            let dist = (dx * dx + dy * dy).sqrt();
            let sat = (dist / radius).clamp(0.0, 1.0);
            let hue = dy.atan2(dx).to_degrees().rem_euclid(360.0);
            Some((hue, sat))
        };

        match event {
            Event::Mouse(mouse::Event::ButtonPressed(mouse::Button::Left)) => {
                if let Some(pt) = cursor.position_in(bounds) {
                    let abs = Point::new(bounds.x + pt.x, bounds.y + pt.y);
                    let cx = bounds.x + bounds.width * 0.5;
                    let cy = bounds.y + bounds.height * 0.5;
                    let r = bounds.width.min(bounds.height) * 0.5;
                    if (abs.x - cx).hypot(abs.y - cy) <= r {
                        *dragging = true;
                        if let Some((h, s)) = pick_at(abs) {
                            return Some(canvas::Action::publish(StudioMsg::WheelPick(h, s)).and_capture());
                        }
                    }
                }
            }
            Event::Mouse(mouse::Event::CursorMoved { .. }) => {
                if *dragging {
                    if let Some(abs) = cursor.position() {
                        if let Some((h, s)) = pick_at(abs) {
                            return Some(canvas::Action::publish(StudioMsg::WheelPick(h, s)).and_capture());
                        }
                    }
                }
            }
            Event::Mouse(mouse::Event::ButtonReleased(mouse::Button::Left)) => {
                if *dragging {
                    *dragging = false;
                    return Some(canvas::Action::capture());
                }
            }
            _ => {}
        }
        None
    }

    fn draw(
        &self,
        _state: &Self::State,
        renderer: &Renderer,
        _theme: &Theme,
        bounds: Rectangle,
        _cursor: mouse::Cursor,
    ) -> Vec<Geometry> {
        let mut frame = Frame::new(renderer, bounds.size());
        let cx = bounds.width * 0.5;
        let cy = bounds.height * 0.5;
        let radius = cx.min(cy) - 4.0;
        let sectors = 72;
        let rings = 8;
        let step_deg = 360.0 / sectors as f32;

        for r_idx in 0..rings {
            let r_in = radius * (r_idx as f32 / rings as f32);
            let r_out = radius * ((r_idx + 1) as f32 / rings as f32) + 0.6;
            let sat = (r_idx as f32 + 0.5) / rings as f32;
            for s_idx in 0..sectors {
                let a0 = (s_idx as f32 * step_deg).to_radians();
                let a1 = ((s_idx + 1) as f32 * step_deg + 0.8).to_radians();
                let col = theme::hsv_to_rgb(s_idx as f32 * step_deg, sat, self.val);
                let wedge = Path::new(|b| {
                    b.move_to(Point::new(cx + a0.cos() * r_in, cy + a0.sin() * r_in));
                    b.line_to(Point::new(cx + a0.cos() * r_out, cy + a0.sin() * r_out));
                    b.line_to(Point::new(cx + a1.cos() * r_out, cy + a1.sin() * r_out));
                    b.line_to(Point::new(cx + a1.cos() * r_in, cy + a1.sin() * r_in));
                    b.close();
                });
                frame.fill(&wedge, col);
            }
        }

        let border = Path::circle(Point::new(cx, cy), radius);
        frame.stroke(
            &border,
            Stroke::default()
                .with_width(1.5)
                .with_color(Color::from_rgba(1.0, 1.0, 1.0, 0.25)),
        );

        let ang = self.hue.to_radians();
        let px = cx + ang.cos() * self.sat * radius;
        let py = cy + ang.sin() * self.sat * radius;
        let current = theme::hsv_to_rgb(self.hue, self.sat, self.val);
        let dot = Path::circle(Point::new(px, py), 8.0);
        frame.fill(&dot, current);
        frame.stroke(
            &dot,
            Stroke::default().with_width(2.5).with_color(Color::WHITE),
        );

        vec![frame.into_geometry()]
    }
}

pub fn view<'a, M: 'a + Clone>(
    active_id: &'a str,
    custom_themes: &'a [ThemeSpec],
    studio: &'a StudioState,
    bubbles: &'a BubblePrefs,
    map_msg: fn(StudioMsg) -> M,
) -> Element<'a, M> {
    let p = theme::active_palette();
    let presets = theme::presets();

    let mut row_top = row![].spacing(8);
    let mut row_bottom = row![].spacing(8);
    for (idx, spec) in presets.into_iter().enumerate() {
        let selected = active_id == spec.id;
        let pp = Palette::from_spec(&spec);
        let id = spec.id.clone();
        let chips = row![
            swatch_dot(pp.bg, false),
            swatch_dot(pp.surface, false),
            swatch_dot(pp.accent, false),
            swatch_dot(pp.ink, false),
        ]
        .spacing(4);
        let card = button(
            column![
                chips,
                text(spec.name).size(12).color(p.ink),
                text(if spec.is_dark { "Dark" } else { "Light" })
                    .size(10)
                    .color(if selected { p.accent } else { p.ink_muted }),
            ]
            .spacing(5),
        )
        .on_press(map_msg(StudioMsg::SelectTheme(id)))
        .padding([10, 12])
        .width(Length::Fill)
        .style(theme::nav_button(selected));
        if idx < 3 {
            row_top = row_top.push(card);
        } else {
            row_bottom = row_bottom.push(card);
        }
    }

    let targets: [(&'static str, &'static str); 5] = [
        ("accent", "Accent"),
        ("bg", "Background"),
        ("surface", "Surface"),
        ("bubbleOut", "My bubble"),
        ("bubbleIn", "Their bubble"),
    ];
    let mut target_row = row![].spacing(6);
    for (key, label) in targets {
        let active = studio.wheel_target == key;
        target_row = target_row.push(
            button(text(label).size(11))
                .on_press(map_msg(StudioMsg::WheelTarget(key)))
                .style(if active {
                    theme::primary_button
                } else {
                    theme::soft_button
                })
                .padding([5, 10]),
        );
    }

    let picked_color = theme::hsv_to_rgb(studio.wheel_hue, studio.wheel_sat, studio.wheel_val);
    let picked_hex = theme::color_to_hex(picked_color);
    let wheel_canvas: Element<'a, StudioMsg> = Canvas::new(WheelProgram {
        hue: studio.wheel_hue,
        sat: studio.wheel_sat,
        val: studio.wheel_val,
    })
    .width(Length::Fixed(180.0))
    .height(Length::Fixed(180.0))
    .into();
    let wheel_el: Element<'a, M> = wheel_canvas.map(map_msg);

    let wheel_section = container(
        column![
            text("Color Wheel").size(13).color(p.ink),
            target_row,
            row![
                wheel_el,
                column![
                    row![
                        container(Space::new())
                            .width(Length::Fixed(28.0))
                            .height(Length::Fixed(28.0))
                            .style(theme::swatch_box(picked_color, true)),
                        text(picked_hex).size(13).color(p.ink),
                    ]
                    .spacing(8)
                    .align_y(Alignment::Center),
                    text("Brightness").size(11).color(p.ink_muted),
                    slider(0.08..=1.0, studio.wheel_val, move |v| {
                        map_msg(StudioMsg::WheelBrightness(v))
                    })
                    .step(0.01_f32)
                    .width(Length::Fixed(200.0)),
                    text("Click or drag on the wheel to recolor the app live.")
                        .size(11)
                        .color(p.ink_muted),
                ]
                .spacing(10)
                .width(Length::Fill),
            ]
            .spacing(16)
            .align_y(Alignment::Center),
        ]
        .spacing(10),
    )
    .padding(14)
    .width(Length::Fill)
    .style(theme::elevated_card);

    let radius_options: [(f32, &'static str); 3] = [
        (8.0, "Sharp"),
        (16.0, "Rounded"),
        (22.0, "Pill"),
    ];
    let mut radius_row = row![].spacing(6).align_y(Alignment::Center);
    for (r, label) in radius_options {
        let sel = (bubbles.radius - r).abs() < 1.0;
        radius_row = radius_row.push(
            button(text(label).size(11))
                .on_press(map_msg(StudioMsg::BubbleRadius(r)))
                .style(if sel {
                    theme::primary_button
                } else {
                    theme::soft_button
                })
                .padding([5, 10]),
        );
    }

    let size_options: [(u32, &'static str); 3] = [
        (13, "Compact"),
        (14, "Default"),
        (17, "Large"),
    ];
    let mut size_row = row![].spacing(6).align_y(Alignment::Center);
    for (sz, label) in size_options {
        let sel = bubbles.font_size == sz;
        size_row = size_row.push(
            button(text(label).size(11))
                .on_press(map_msg(StudioMsg::BubbleFontSize(sz)))
                .style(if sel {
                    theme::primary_button
                } else {
                    theme::soft_button
                })
                .padding([5, 10]),
        );
    }

    let msg_preview = container(
        column![
            container(text("Hey, loving the new Rose Gold look").size(bubbles.font_size))
                .padding([8, 12])
                .style(theme::bubble_other),
            row![
                Space::new().width(Length::Fill),
                container(text("Looks clean and matches the wheel").size(bubbles.font_size))
                    .padding([8, 12])
                    .style(theme::bubble_mine),
            ],
        ]
        .spacing(6),
    )
    .padding(12)
    .width(Length::Fill)
    .style(theme::surface_card);

    let bubble_section = container(
        column![
            row![
                text("Message customization")
                    .size(13)
                    .color(p.ink)
                    .width(Length::Fill),
                button(text("Reset bubbles").size(11))
                    .on_press(map_msg(StudioMsg::ResetBubbles))
                    .style(theme::soft_button)
                    .padding([4, 10]),
            ]
            .align_y(Alignment::Center),
            msg_preview,
            row![
                text("Corners").size(11).color(p.ink_muted).width(Length::Fixed(68.0)),
                radius_row,
            ]
            .spacing(8)
            .align_y(Alignment::Center),
            row![
                text("Text size").size(11).color(p.ink_muted).width(Length::Fixed(68.0)),
                size_row,
            ]
            .spacing(8)
            .align_y(Alignment::Center),
            text("Use My bubble / Their bubble in the Color Wheel above to tint chat bubbles.")
                .size(11)
                .color(p.ink_muted),
        ]
        .spacing(8),
    )
    .padding(14)
    .width(Length::Fill)
    .style(theme::elevated_card);

    let mut root = column![
        row![
            text("Theme Studio").size(15).color(p.ink).width(Length::Fill),
            button(text("New theme").size(11))
                .on_press(map_msg(StudioMsg::NewTheme))
                .style(theme::primary_button)
                .padding([6, 12]),
        ]
        .spacing(8)
        .align_y(Alignment::Center),
        text("Pick a preset, spin the color wheel, or customize your chat bubbles.")
            .size(12)
            .color(p.ink_muted),
        row_top,
        row_bottom,
        wheel_section,
        bubble_section,
    ]
    .spacing(10);

    if !custom_themes.is_empty() {
        let mut custom_col = column![text("Custom themes").size(12).color(p.ink_muted)].spacing(6);
        for spec in custom_themes {
            let selected = active_id == spec.id;
            let pp = Palette::from_spec(spec);
            let row_item = container(
                row![
                    swatch_dot(pp.bg, false),
                    swatch_dot(pp.surface, false),
                    swatch_dot(pp.accent, false),
                    text(spec.name.clone())
                        .size(13)
                        .color(p.ink)
                        .width(Length::Fill),
                    button(text(if selected { "Active" } else { "Use" }).size(11))
                        .on_press(map_msg(StudioMsg::SelectTheme(spec.id.clone())))
                        .style(if selected {
                            theme::primary_button
                        } else {
                            theme::soft_button
                        })
                        .padding([4, 9]),
                    button(text("Edit").size(11))
                        .on_press(map_msg(StudioMsg::EditTheme(spec.id.clone())))
                        .style(theme::soft_button)
                        .padding([4, 9]),
                    button(text("Copy").size(11))
                        .on_press(map_msg(StudioMsg::DuplicateTheme(spec.id.clone())))
                        .style(theme::soft_button)
                        .padding([4, 9]),
                    button(text("Delete").size(11))
                        .on_press(map_msg(StudioMsg::DeleteTheme(spec.id.clone())))
                        .style(theme::danger_button)
                        .padding([4, 9]),
                ]
                .spacing(6)
                .align_y(Alignment::Center),
            )
            .padding([8, 10])
            .width(Length::Fill)
            .style(theme::elevated_card);
            custom_col = custom_col.push(row_item);
        }
        root = root.push(custom_col);
    }

    if studio.editor_open {
        root = root.push(view_editor(studio, map_msg));
    }

    let json_row = column![
        text("Export / Import JSON").size(12).color(p.ink_muted),
        text_input("Paste theme JSON here", &studio.json_buffer)
            .on_input(move |v| map_msg(StudioMsg::JsonBuffer(v)))
            .style(theme::frost_input)
            .padding(8),
        row![
            button(text("Export active").size(11))
                .on_press(map_msg(StudioMsg::ExportJson))
                .style(theme::soft_button)
                .padding([6, 10]),
            button(text("Copy JSON").size(11))
                .on_press(map_msg(StudioMsg::CopyJson))
                .style(theme::soft_button)
                .padding([6, 10]),
            button(text("Import JSON").size(11))
                .on_press(map_msg(StudioMsg::ImportJson))
                .style(theme::primary_button)
                .padding([6, 10]),
        ]
        .spacing(8),
    ]
    .spacing(6);

    root = root.push(json_row);

    container(root)
        .padding(16)
        .width(Length::Fill)
        .style(theme::surface_card)
        .into()
}

fn view_editor<'a, M: 'a + Clone>(
    studio: &'a StudioState,
    map_msg: fn(StudioMsg) -> M,
) -> Element<'a, M> {
    let p = theme::active_palette();
    let preview_spec = theme::sanitize_spec(&studio.draft);
    let preview_p = Palette::from_spec(&preview_spec);

    let preview_card = container(
        container(
            row![
                column![
                    text(preview_spec.name.clone())
                        .size(14)
                        .color(preview_p.ink),
                    text("Live preview card surface and accent")
                        .size(11)
                        .color(preview_p.ink_muted),
                ]
                .spacing(2)
                .width(Length::Fill),
                container(text("Button").size(11).color(preview_p.on_accent))
                    .padding([6, 12])
                    .style(theme::preview_chip(preview_spec.clone())),
            ]
            .spacing(10)
            .align_y(Alignment::Center),
        )
        .padding(12)
        .width(Length::Fill)
        .style(theme::preview_surface(preview_spec.clone())),
    )
    .padding(12)
    .width(Length::Fill)
    .style(theme::preview_shell(preview_spec));

    let mut form = column![
        row![
            text_input("Theme name", &studio.draft.name)
                .on_input(move |v| map_msg(StudioMsg::DraftName(v)))
                .style(theme::frost_input)
                .padding(8)
                .width(Length::Fill),
            toggler(studio.draft.is_dark)
                .label("Dark")
                .on_toggle(move |v| map_msg(StudioMsg::DraftIsDark(v))),
        ]
        .spacing(10)
        .align_y(Alignment::Center),
        preview_card,
    ]
    .spacing(8);

    let fields: [(&'static str, &'static str); 7] = [
        ("bg", "Background"),
        ("surface", "Surface"),
        ("elevated", "Elevated"),
        ("border", "Border"),
        ("ink", "Ink"),
        ("inkMuted", "Muted Ink"),
        ("accent", "Accent"),
    ];

    for (key, label) in fields {
        let current = studio.field_value(key);
        let mut swatches = row![].spacing(4).align_y(Alignment::Center);
        for hex in theme::curated_swatches(key, studio.draft.is_dark) {
            let color = theme::parse_hex_color(hex).unwrap_or(p.accent);
            let is_sel = current.trim().eq_ignore_ascii_case(hex);
            let hex_val = (*hex).to_string();
            swatches = swatches.push(
                button(swatch_dot(color, is_sel))
                    .on_press(map_msg(StudioMsg::DraftField(key, hex_val)))
                    .padding(0)
                    .style(theme::ghost_button),
            );
        }
        form = form.push(
            row![
                text(label).size(11).color(p.ink_muted).width(Length::Fixed(78.0)),
                text_input("#000000", current)
                    .on_input(move |v| map_msg(StudioMsg::DraftField(key, v)))
                    .style(theme::frost_input)
                    .padding([6, 8])
                    .width(Length::Fixed(96.0)),
                swatches,
            ]
            .spacing(8)
            .align_y(Alignment::Center),
        );
    }

    form = form.push(
        row![
            Space::new().width(Length::Fill),
            button(text("Cancel").size(12))
                .on_press(map_msg(StudioMsg::CloseEditor))
                .style(theme::soft_button)
                .padding([6, 12]),
            button(text("Save theme").size(12))
                .on_press(map_msg(StudioMsg::SaveDraft))
                .style(theme::primary_button)
                .padding([6, 14]),
        ]
        .spacing(8),
    );

    container(form)
        .padding(14)
        .width(Length::Fill)
        .style(theme::elevated_card)
        .into()
}

fn swatch_dot<'a, M: 'a>(color: Color, selected: bool) -> Element<'a, M> {
    container(Space::new())
        .width(Length::Fixed(18.0))
        .height(Length::Fixed(18.0))
        .style(theme::swatch_box(color, selected))
        .into()
}
