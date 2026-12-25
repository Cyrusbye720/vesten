use image::{ImageFormat, Rgba, RgbaImage};
use std::io::Cursor;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[allow(dead_code)]
pub enum StickerShape {
    Circle,
    Rounded,
    Square,
}

pub fn build_sticker_png(
    src_bytes: &[u8],
    shape: StickerShape,
    cutout_bg: bool,
    border: bool,
) -> Result<Vec<u8>, String> {
    let img = image::load_from_memory(src_bytes).map_err(|e| e.to_string())?;
    let size: u32 = 512;
    let pad: u32 = if border { 24 } else { 8 };
    let inner = size - pad * 2;
    let mut canvas = RgbaImage::from_pixel(size, size, Rgba([0, 0, 0, 0]));

    let cropped = img
        .resize_to_fill(inner, inner, image::imageops::FilterType::Lanczos3)
        .to_rgba8();

    let (bg_r, bg_g, bg_b) = sample_corners(&cropped);

    let center = size as f32 / 2.0;
    let outer_r = size as f32 / 2.0 - 4.0;
    let inner_r = inner as f32 / 2.0;
    let outer_round = 84.0_f32;
    let inner_round = 68.0_f32;

    for y in 0..size {
        for x in 0..size {
            let fx = x as f32 + 0.5;
            let fy = y as f32 + 0.5;
            let inside_outer = shape_contains(shape, fx, fy, 4.0, 4.0, size as f32 - 8.0, outer_r, outer_round, center);
            let inside_inner = shape_contains(
                shape,
                fx,
                fy,
                pad as f32,
                pad as f32,
                inner as f32,
                inner_r,
                inner_round,
                center,
            );
            if inside_inner {
                let mut px = *cropped.get_pixel(x - pad, y - pad);
                if cutout_bg {
                    let dr = px[0] as f32 - bg_r;
                    let dg = px[1] as f32 - bg_g;
                    let db = px[2] as f32 - bg_b;
                    let dist = (dr * dr + dg * dg + db * db).sqrt();
                    if dist < 44.0 {
                        px = if border {
                            Rgba([0xF6, 0xEC, 0xE9, 0xFF])
                        } else {
                            Rgba([0, 0, 0, 0])
                        };
                    }
                }
                canvas.put_pixel(x, y, px);
            } else if border && inside_outer {
                canvas.put_pixel(x, y, Rgba([0xF6, 0xEC, 0xE9, 0xFF]));
            }
        }
    }

    let mut out = Cursor::new(Vec::new());
    canvas
        .write_to(&mut out, ImageFormat::Png)
        .map_err(|e| e.to_string())?;
    Ok(out.into_inner())
}

fn sample_corners(img: &RgbaImage) -> (f32, f32, f32) {
    let w = img.width().saturating_sub(1);
    let h = img.height().saturating_sub(1);
    let pts = [(0, 0), (w, 0), (0, h), (w, h)];
    let mut r = 0.0;
    let mut g = 0.0;
    let mut b = 0.0;
    for (x, y) in pts {
        let p = img.get_pixel(x, y);
        r += p[0] as f32;
        g += p[1] as f32;
        b += p[2] as f32;
    }
    (r / 4.0, g / 4.0, b / 4.0)
}

#[allow(clippy::too_many_arguments)]
fn shape_contains(
    shape: StickerShape,
    x: f32,
    y: f32,
    ox: f32,
    oy: f32,
    side: f32,
    circle_r: f32,
    round_r: f32,
    center: f32,
) -> bool {
    match shape {
        StickerShape::Square => x >= ox && x <= ox + side && y >= oy && y <= oy + side,
        StickerShape::Circle => {
            let dx = x - center;
            let dy = y - center;
            dx * dx + dy * dy <= circle_r * circle_r
        }
        StickerShape::Rounded => {
            if x < ox || x > ox + side || y < oy || y > oy + side {
                return false;
            }
            let r = round_r.min(side / 2.0);
            let lx = if x < ox + r {
                ox + r - x
            } else if x > ox + side - r {
                x - (ox + side - r)
            } else {
                0.0
            };
            let ly = if y < oy + r {
                oy + r - y
            } else if y > oy + side - r {
                y - (oy + side - r)
            } else {
                0.0
            };
            lx * lx + ly * ly <= r * r
        }
    }
}
