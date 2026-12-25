use std::cell::RefCell;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use tray_icon::menu::{Menu, MenuEvent, MenuId, MenuItem, PredefinedMenuItem};
use tray_icon::{Icon, MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};

static TRAY_ACTIVE: AtomicBool = AtomicBool::new(false);
static LAST_UNREAD: AtomicU32 = AtomicU32::new(u32::MAX);

pub enum TrayAction {
    Show,
    Quit,
}

struct TrayState {
    tray: TrayIcon,
    open_id: MenuId,
    quit_id: MenuId,
    base_rgba: Vec<u8>,
    width: u32,
    height: u32,
}

thread_local! {
    static TRAY_STATE: RefCell<Option<TrayState>> = const { RefCell::new(None) };
}

fn render_badge_icon(base: &[u8], width: u32, height: u32, unread: u32) -> Option<Icon> {
    let mut rgba = base.to_vec();
    if unread > 0 && width >= 16 && height >= 16 {
        let r = (width as f32 * 0.24).max(4.0);
        let cx = width as f32 - r - 1.0;
        let cy = r + 1.0;
        for y in 0..height {
            for x in 0..width {
                let dx = x as f32 - cx;
                let dy = y as f32 - cy;
                let d = (dx * dx + dy * dy).sqrt();
                let idx = ((y * width + x) * 4) as usize;
                if d <= r {
                    rgba[idx] = 0xD8;
                    rgba[idx + 1] = 0x5A;
                    rgba[idx + 2] = 0x54;
                    rgba[idx + 3] = 0xFF;
                } else if d <= r + 1.2 {
                    rgba[idx] = 0x12;
                    rgba[idx + 1] = 0x0E;
                    rgba[idx + 2] = 0x0F;
                    rgba[idx + 3] = 0xFF;
                }
            }
        }
    }
    Icon::from_rgba(rgba, width, height).ok()
}

pub fn init(icon_png: &[u8]) {
    let (base_rgba, width, height) = match image::load_from_memory(icon_png) {
        Ok(img) => {
            let rgba = img.to_rgba8();
            let (w, h) = rgba.dimensions();
            (rgba.into_raw(), w, h)
        }
        Err(_) => return,
    };
    let Some(icon) = render_badge_icon(&base_rgba, width, height, 0) else {
        return;
    };

    let menu = Menu::new();
    let open_item = MenuItem::new("Open Vesten", true, None);
    let quit_item = MenuItem::new("Quit Vesten", true, None);
    let open_id = open_item.id().clone();
    let quit_id = quit_item.id().clone();
    let _ = menu.append(&open_item);
    let _ = menu.append(&PredefinedMenuItem::separator());
    let _ = menu.append(&quit_item);

    let builder = TrayIconBuilder::new()
        .with_menu(Box::new(menu))
        .with_tooltip("Vesten")
        .with_icon(icon);

    #[cfg(target_os = "windows")]
    let builder = builder.with_menu_on_left_click(false);

    match builder.build() {
        Ok(tray) => {
            TRAY_STATE.with(|slot| {
                *slot.borrow_mut() = Some(TrayState {
                    tray,
                    open_id,
                    quit_id,
                    base_rgba,
                    width,
                    height,
                });
            });
            LAST_UNREAD.store(0, Ordering::Relaxed);
            TRAY_ACTIVE.store(true, Ordering::Relaxed);
        }
        Err(_) => {
            TRAY_ACTIVE.store(false, Ordering::Relaxed);
        }
    }
}

pub fn set_unread(count: u32) {
    if !is_active() {
        return;
    }
    let prev = LAST_UNREAD.swap(count, Ordering::Relaxed);
    if prev == count {
        return;
    }
    TRAY_STATE.with(|slot| {
        if let Some(state) = slot.borrow().as_ref() {
            let tooltip = if count == 0 {
                "Vesten".to_string()
            } else if count == 1 {
                "Vesten (1 unread)".to_string()
            } else {
                format!("Vesten ({count} unread)")
            };
            let _ = state.tray.set_tooltip(Some(tooltip));
            if let Some(icon) = render_badge_icon(&state.base_rgba, state.width, state.height, count) {
                let _ = state.tray.set_icon(Some(icon));
            }
        }
    });
}

pub fn is_active() -> bool {
    TRAY_ACTIVE.load(Ordering::Relaxed)
}

pub fn poll() -> Option<TrayAction> {
    if !is_active() {
        return None;
    }
    let mut action = None;
    if let Ok(event) = MenuEvent::receiver().try_recv() {
        TRAY_STATE.with(|slot| {
            if let Some(state) = slot.borrow().as_ref() {
                if event.id() == &state.open_id {
                    action = Some(TrayAction::Show);
                } else if event.id() == &state.quit_id {
                    action = Some(TrayAction::Quit);
                }
            }
        });
    }
    if action.is_some() {
        return action;
    }
    if let Ok(TrayIconEvent::Click {
        button: MouseButton::Left,
        button_state: MouseButtonState::Up,
        ..
    }) = TrayIconEvent::receiver().try_recv()
    {
        return Some(TrayAction::Show);
    }
    None
}
