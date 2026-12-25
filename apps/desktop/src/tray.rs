use std::cell::RefCell;
use std::sync::atomic::{AtomicBool, Ordering};
use tray_icon::menu::{Menu, MenuEvent, MenuId, MenuItem, PredefinedMenuItem};
use tray_icon::{Icon, MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};

static TRAY_ACTIVE: AtomicBool = AtomicBool::new(false);

pub enum TrayAction {
    Show,
    Quit,
}

struct TrayState {
    _tray: TrayIcon,
    open_id: MenuId,
    quit_id: MenuId,
}

thread_local! {
    static TRAY_STATE: RefCell<Option<TrayState>> = const { RefCell::new(None) };
}

pub fn init(icon_png: &[u8]) {
    let icon = match image::load_from_memory(icon_png) {
        Ok(img) => {
            let rgba = img.to_rgba8();
            let (w, h) = rgba.dimensions();
            match Icon::from_rgba(rgba.into_raw(), w, h) {
                Ok(ic) => ic,
                Err(_) => return,
            }
        }
        Err(_) => return,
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
                    _tray: tray,
                    open_id,
                    quit_id,
                });
            });
            TRAY_ACTIVE.store(true, Ordering::Relaxed);
        }
        Err(_) => {
            TRAY_ACTIVE.store(false, Ordering::Relaxed);
        }
    }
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
