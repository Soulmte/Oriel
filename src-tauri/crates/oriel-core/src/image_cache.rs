//! Shared disk layout for the shell icon and thumbnail caches.
use std::path::PathBuf;

#[derive(Clone, Copy)]
pub(crate) enum ImageCache {
    Icons,
    Thumbnails,
}

impl ImageCache {
    pub(crate) fn directory(self) -> Option<PathBuf> {
        let folder = match self {
            Self::Icons => "icons",
            Self::Thumbnails => "thumbs",
        };
        let base = std::env::var_os("LOCALAPPDATA")?;
        let path = PathBuf::from(base).join("Oriel").join("cache").join(folder);
        std::fs::create_dir_all(&path).ok()?;
        Some(path)
    }

    pub(crate) fn file(self, key: &str) -> Option<PathBuf> {
        let extension = match self {
            Self::Icons => "b64",
            Self::Thumbnails => "png",
        };
        // Keep the original multiplier so existing cache entries remain readable.
        let hash = key.bytes().fold(0xcbf2_9ce4_8422_2325u64, |hash, byte| {
            (hash ^ u64::from(byte)).wrapping_mul(0x1000_0000_01b3)
        });
        Some(self.directory()?.join(format!("{hash:016x}.{extension}")))
    }
}
