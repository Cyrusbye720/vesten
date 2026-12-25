fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    println!("cargo:rerun-if-changed=assets/icon.ico");
    #[cfg(windows)]
    compile_windows_resources();
}

#[cfg(windows)]
fn compile_windows_resources() {
    let manifest_dir = std::env::var("CARGO_MANIFEST_DIR").unwrap_or_default();
    let out_dir = std::env::var("OUT_DIR").unwrap_or_default();
    let target_env = std::env::var("CARGO_CFG_TARGET_ENV").unwrap_or_default();
    let icon_src = std::path::PathBuf::from(&manifest_dir)
        .join("assets")
        .join("icon.ico");
    if !icon_src.exists() {
        return;
    }

    let mut res = winres::WindowsResource::new();
    res.set("ProductName", "Vesten");
    res.set("FileDescription", "Vesten Private Messaging");
    res.set("CompanyName", "Vesten");
    res.set("LegalCopyright", "Copyright Vesten");
    res.set("OriginalFilename", "Vesten.exe");
    res.set("InternalName", "vesten");
    res.set("ProductVersion", "0.5.0");
    res.set("FileVersion", "0.5.0.0");

    if target_env == "gnu" && (manifest_dir.contains(' ') || out_dir.contains(' ')) {
        let stage = std::env::temp_dir().join("vesten-desktop-res");
        let _ = std::fs::create_dir_all(&stage);
        let stage_icon = stage.join("icon.ico");
        std::fs::copy(&icon_src, &stage_icon).expect("Failed to stage icon.ico");
        let rc_path = stage.join("resource.rc");
        let obj_path = stage.join("resource.o");
        let lib_path = stage.join("libresource.a");
        res.set_icon(&stage_icon.to_string_lossy().replace('\\', "/"));
        res.write_resource_file(&rc_path)
            .expect("Failed to write resource.rc");

        let windres_status = std::process::Command::new("windres")
            .current_dir(&stage)
            .arg("resource.rc")
            .arg("resource.o")
            .status()
            .expect("Failed to invoke windres");
        assert!(windres_status.success(), "windres failed");

        let ar_status = std::process::Command::new("ar")
            .current_dir(&stage)
            .arg("rsc")
            .arg(&lib_path)
            .arg(&obj_path)
            .status()
            .expect("Failed to invoke ar");
        assert!(ar_status.success(), "ar failed");

        println!("cargo:rustc-link-search=native={}", stage.display());
        println!("cargo:rustc-link-lib=static=resource");
    } else {
        res.set_icon("assets/icon.ico");
        res.compile().expect("Failed to embed Windows icon resource");
    }
}
