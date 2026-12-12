pub mod analysis;
pub mod platform;
#[cfg(feature = "native")]
mod engines;
#[cfg(feature = "native")]
mod package_probe;
pub mod grid;
pub mod project;
pub mod song;
pub mod transport;

#[cfg(feature = "native")]
mod alignment;
#[cfg(feature = "native")]
mod bridge;
pub mod decode;
pub mod ncm;
pub mod drafts;
pub mod preferences;
#[cfg(feature = "native")]
mod output;
#[cfg(feature = "native")]
mod song_bridge;
#[cfg(feature = "native")]
mod separation;

#[cfg(feature = "native")]
use nsh_core::prelude::*;
#[cfg(feature = "native")]
#[native_module("rap-audio")]
fn native(registry: &mut Registry) {
    registry.module::<bridge::RapAudio>();
}
