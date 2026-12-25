use iced::widget::canvas::{self, Canvas, Frame, Geometry, Path, Stroke};
use iced::{mouse, Color, Element, Length, Point, Rectangle, Renderer, Size, Theme};

use crate::theme;

pub struct AmbientScene;

impl AmbientScene {
    pub fn view<'a, M: 'a>() -> Element<'a, M> {
        Canvas::new(Self)
            .width(Length::Fill)
            .height(Length::Fill)
            .into()
    }
}

impl<M> canvas::Program<M> for AmbientScene {
    type State = ();

    fn draw(
        &self,
        _state: &Self::State,
        renderer: &Renderer,
        _theme: &Theme,
        bounds: Rectangle,
        _cursor: mouse::Cursor,
    ) -> Vec<Geometry> {
        let p = theme::active_palette();
        let mut frame = Frame::new(renderer, bounds.size());
        let w = bounds.width;
        let h = bounds.height;

        frame.fill_rectangle(Point::ORIGIN, bounds.size(), p.bg);

        let wash_a = if p.is_dark { 0.042 } else { 0.036 };
        let top_band = Path::new(|b| {
            b.move_to(Point::new(0.0, 0.0));
            b.line_to(Point::new(w * 0.72, 0.0));
            b.line_to(Point::new(w * 0.34, h));
            b.line_to(Point::new(0.0, h));
            b.close();
        });
        frame.fill(
            &top_band,
            Color {
                a: wash_a,
                ..if p.is_dark { p.surface } else { Color::WHITE }
            },
        );

        let upper_corner = Path::new(|b| {
            b.move_to(Point::new(0.0, 0.0));
            b.line_to(Point::new(w * 0.42, 0.0));
            b.line_to(Point::new(0.0, h * 0.56));
            b.close();
        });
        frame.fill(
            &upper_corner,
            Color {
                a: if p.is_dark { 0.030 } else { 0.025 },
                ..p.accent
            },
        );

        let rule = Path::line(Point::new(w * 0.72, 0.0), Point::new(w * 0.34, h));
        frame.stroke(
            &rule,
            Stroke::default().with_width(1.0).with_color(Color {
                a: if p.is_dark { 0.16 } else { 0.22 },
                ..p.border
            }),
        );

        let grain_color = if p.is_dark {
            Color::WHITE
        } else {
            Color::from_rgb8(0x17, 0x19, 0x1F)
        };
        let step_x = 34.0_f32;
        let step_y = 34.0_f32;
        let cols = (w / step_x).ceil() as u32;
        let rows = (h / step_y).ceil() as u32;
        let max_cols = cols.min(64);
        let max_rows = rows.min(48);
        for ry in 0..max_rows {
            for rx in 0..max_cols {
                let mut hash = rx.wrapping_mul(374761393).wrapping_add(ry.wrapping_mul(668265263));
                hash = (hash ^ (hash >> 13)).wrapping_mul(1274126177);
                hash ^= hash >> 16;
                if (hash & 7) != 0 {
                    continue;
                }
                let ox = ((hash >> 3) & 31) as f32;
                let oy = ((hash >> 8) & 31) as f32;
                let alpha = if p.is_dark {
                    0.014 + ((hash >> 14) & 7) as f32 * 0.0025
                } else {
                    0.012 + ((hash >> 14) & 7) as f32 * 0.002
                };
                frame.fill_rectangle(
                    Point::new(rx as f32 * step_x + ox, ry as f32 * step_y + oy),
                    Size::new(1.5, 1.5),
                    Color {
                        a: alpha,
                        ..grain_color
                    },
                );
            }
        }

        vec![frame.into_geometry()]
    }
}
