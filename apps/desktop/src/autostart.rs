use std::path::PathBuf;

pub fn is_enabled() -> bool {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        use std::process::Command;
        let out = Command::new("reg")
            .args([
                "query",
                r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
                "/v",
                "Vesten",
            ])
            .creation_flags(0x08000000)
            .output();
        return matches!(out, Ok(o) if o.status.success());
    }
    #[cfg(target_os = "linux")]
    {
        return linux_desktop_file().map(|p| p.exists()).unwrap_or(false);
    }
    #[cfg(target_os = "macos")]
    {
        return macos_plist_file().map(|p| p.exists()).unwrap_or(false);
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux", target_os = "macos")))]
    {
        false
    }
}

pub fn set_enabled(enable: bool) -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let exe_str = exe.to_string_lossy().to_string();

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        use std::process::Command;
        if enable {
            let status = Command::new("reg")
                .args([
                    "add",
                    r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
                    "/v",
                    "Vesten",
                    "/t",
                    "REG_SZ",
                    "/d",
                    &format!("\"{exe_str}\""),
                    "/f",
                ])
                .creation_flags(0x08000000)
                .status()
                .map_err(|e| e.to_string())?;
            if !status.success() {
                return Err("Could not register launch at login.".to_string());
            }
        } else {
            let _ = Command::new("reg")
                .args([
                    "delete",
                    r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
                    "/v",
                    "Vesten",
                    "/f",
                ])
                .creation_flags(0x08000000)
                .status();
        }
        return Ok(());
    }
    #[cfg(target_os = "linux")]
    {
        let path = linux_desktop_file().ok_or_else(|| "Config directory unavailable.".to_string())?;
        if enable {
            if let Some(parent) = path.parent() {
                std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            let content = format!(
                "[Desktop Entry]\nType=Application\nName=Vesten\nExec=\"{exe_str}\"\nTerminal=false\nX-GNOME-Autostart-enabled=true\n"
            );
            std::fs::write(path, content).map_err(|e| e.to_string())?;
        } else if path.exists() {
            let _ = std::fs::remove_file(path);
        }
        return Ok(());
    }
    #[cfg(target_os = "macos")]
    {
        let path = macos_plist_file().ok_or_else(|| "Home directory unavailable.".to_string())?;
        if enable {
            if let Some(parent) = path.parent() {
                std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            let content = format!(
                "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n<plist version=\"1.0\"><dict><key>Label</key><string>tech.vesten.app</string><key>ProgramArguments</key><array><string>{exe_str}</string></array><key>RunAtLoad</key><true/></dict></plist>\n"
            );
            std::fs::write(path, content).map_err(|e| e.to_string())?;
        } else if path.exists() {
            let _ = std::fs::remove_file(path);
        }
        return Ok(());
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux", target_os = "macos")))]
    {
        let _ = (enable, exe_str);
        Ok(())
    }
}

#[cfg(target_os = "linux")]
fn linux_desktop_file() -> Option<PathBuf> {
    dirs::config_dir().map(|d| d.join("autostart").join("vesten.desktop"))
}

#[cfg(target_os = "macos")]
fn macos_plist_file() -> Option<PathBuf> {
    dirs::home_dir().map(|d| d.join("Library").join("LaunchAgents").join("tech.vesten.app.plist"))
}

#[cfg(not(any(target_os = "linux", target_os = "macos")))]
#[allow(dead_code)]
fn unused_path() -> Option<PathBuf> {
    None
}
