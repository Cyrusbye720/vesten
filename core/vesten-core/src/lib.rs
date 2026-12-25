pub mod api;
pub mod crypto;
pub mod error;
pub mod helpers;
pub mod types;
pub mod updater;
pub mod ws;

#[cfg(feature = "ffi")]
pub mod ffi;

#[cfg(feature = "ffi")]
uniffi::setup_scaffolding!();
