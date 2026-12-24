pub mod adapters;

pub use adapters::*;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ProviderAvailability {
    Ready,
    Unconfigured,
    Offline,
    Scheduled,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderDescriptor {
    pub id: String,
    pub name: String,
    pub category: String,
    pub requires_auth: bool,
    pub supports_offline_download: bool,
    pub availability: ProviderAvailability,
    pub description: String,
}

/// Returns the honest, non-fabricated registry of SONORA provider adapters.
pub fn default_provider_registry() -> Vec<ProviderDescriptor> {
    vec![
        ProviderDescriptor {
            id: "local".into(),
            name: "Local Music Library".into(),
            category: "music".into(),
            requires_auth: false,
            supports_offline_download: false,
            availability: ProviderAvailability::Ready,
            description: "Native folder scanning & Notify watcher for MP3, FLAC, WAV, OGG, and M4A with Lofty tag/artwork extraction.".into(),
        },
        ProviderDescriptor {
            id: "podcast_rss".into(),
            name: "Podcast RSS Feeds".into(),
            category: "podcasts".into(),
            requires_auth: false,
            supports_offline_download: true,
            availability: ProviderAvailability::Ready,
            description: "Direct RSS 2.0 / iTunes podcast subscriptions, progress resume, and permitted episode downloads.".into(),
        },
        ProviderDescriptor {
            id: "audiobooks_open".into(),
            name: "Local & Open Audiobooks".into(),
            category: "audiobooks".into(),
            requires_auth: false,
            supports_offline_download: true,
            availability: ProviderAvailability::Ready,
            description: "Chaptered local M4B/MP3 audiobooks and bookmarks with sleep timer support.".into(),
        },
        ProviderDescriptor {
            id: "lrclib".into(),
            name: "Embedded, Sidecar .LRC & LRCLIB Lyrics".into(),
            category: "lyrics".into(),
            requires_auth: false,
            supports_offline_download: false,
            availability: ProviderAvailability::Ready,
            description: "Reads embedded tags and sidecar .lrc files first, with opt-in LRCLIB synced lyrics lookup.".into(),
        },
        ProviderDescriptor {
            id: "audius".into(),
            name: "Audius Global Streaming".into(),
            category: "streaming".into(),
            requires_auth: false,
            supports_offline_download: true,
            availability: ProviderAvailability::Ready,
            description: "Full-length global streaming and trending charts from independent and electronic artists worldwide via the open Audius API.".into(),
        },
        ProviderDescriptor {
            id: "itunes_preview".into(),
            name: "Global Catalog Search (30s Previews)".into(),
            category: "catalog".into(),
            requires_auth: false,
            supports_offline_download: false,
            availability: ProviderAvailability::Ready,
            description: "Official 30-second AAC previews and high-resolution artwork for mainstream global songs via the Apple iTunes Search API.".into(),
        },
        ProviderDescriptor {
            id: "internet_radio".into(),
            name: "Global Internet Radio (Radio Browser)".into(),
            category: "radio".into(),
            requires_auth: false,
            supports_offline_download: false,
            availability: ProviderAvailability::Ready,
            description: "Live worldwide music radio streaming across genres and countries via the open Radio Browser directory.".into(),
        },
        ProviderDescriptor {
            id: "opensubsonic".into(),
            name: "OpenSubsonic / Navidrome / Jellyfin".into(),
            category: "streaming".into(),
            requires_auth: true,
            supports_offline_download: true,
            availability: ProviderAvailability::Unconfigured,
            description: "Connect your own OpenSubsonic-compatible streaming server using user-provided credentials.".into(),
        },
        ProviderDescriptor {
            id: "sonora_sync".into(),
            name: "SONORA Cloud Sync & Social".into(),
            category: "sync".into(),
            requires_auth: true,
            supports_offline_download: false,
            availability: ProviderAvailability::Unconfigured,
            description: "Optional self-hosted sync server URL for multi-device playlists and live friend activity.".into(),
        },
    ]
}
