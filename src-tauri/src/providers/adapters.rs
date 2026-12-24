use quick_xml::events::Event;
use quick_xml::Reader;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::database::{Database, LyricsRecord};
use crate::utils::{SonoraError, SonoraResult};

// ============================================================================
// SYNCED LRC LYRICS PARSER + AUTHORIZED LRCLIB CLIENT
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricLine {
    pub time_ms: u64,
    pub text: String,
}

/// Parses standard `[mm:ss.xx]` or `[mm:ss.xxx]` LRC timestamps into sorted playback cues.
pub fn parse_lrc_lines(lrc: &str) -> Vec<LyricLine> {
    let mut lines = Vec::new();
    for raw_line in lrc.lines() {
        let mut rest = raw_line.trim();
        let mut timestamps = Vec::new();
        while rest.starts_with('[') {
            if let Some(end) = rest.find(']') {
                let tag = &rest[1..end];
                if let Some(ms) = parse_lrc_timestamp(tag) {
                    timestamps.push(ms);
                }
                rest = rest[end + 1..].trim_start();
            } else {
                break;
            }
        }
        for ts in timestamps {
            lines.push(LyricLine {
                time_ms: ts,
                text: rest.to_string(),
            });
        }
    }
    lines.sort_by_key(|l| l.time_ms);
    lines
}

fn parse_lrc_timestamp(tag: &str) -> Option<u64> {
    let (min_str, sec_part) = tag.split_once(':')?;
    let mins: u64 = min_str.parse().ok()?;
    let (sec_str, frac_str) = match sec_part.split_once('.') {
        Some((s, f)) => (s, f),
        None => (sec_part, "0"),
    };
    let secs: u64 = sec_str.parse().ok()?;
    let ms: u64 = match frac_str.len() {
        0 => 0,
        1 => frac_str.parse::<u64>().ok()? * 100,
        2 => frac_str.parse::<u64>().ok()? * 10,
        _ => frac_str[..3].parse::<u64>().ok()?,
    };
    Some(mins * 60_000 + secs * 1000 + ms)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LrclibResponse {
    instrumental: Option<bool>,
    plain_lyrics: Option<String>,
    synced_lyrics: Option<String>,
}

/// Queries authorized public LRCLIB API (only when explicitly invoked with user opt-in)
/// and caches the result in SQLite `lyrics_metadata`.
pub async fn fetch_lyrics_lrclib(
    db: &Database,
    track_id: &str,
    title: &str,
    artist: &str,
    album: &str,
    duration_secs: u64,
) -> SonoraResult<Option<LyricsRecord>> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(8))
        .build()
        .map_err(|e| SonoraError::Internal(e.to_string()))?;

    let resp = client
        .get("https://lrclib.net/api/get")
        .header("User-Agent", "SONORA/0.1.0 (https://sonora.app)")
        .query(&[
            ("track_name", title),
            ("artist_name", artist),
            ("album_name", album),
            ("duration", &duration_secs.to_string()),
        ])
        .send()
        .await
        .map_err(|e| SonoraError::ProviderUnavailable(format!("LRCLIB unreachable: {e}")))?;

    if resp.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(None);
    }
    if !resp.status().is_success() {
        return Err(SonoraError::ProviderUnavailable(format!(
            "LRCLIB returned HTTP {}",
            resp.status()
        )));
    }

    let payload: LrclibResponse = resp
        .json()
        .await
        .map_err(|e| SonoraError::ProviderUnavailable(format!("Invalid LRCLIB response: {e}")))?;

    let rec = LyricsRecord {
        track_id: track_id.into(),
        source: "lrclib".into(),
        is_synced: payload.synced_lyrics.as_deref().is_some_and(|s| !s.trim().is_empty()),
        is_instrumental: payload.instrumental.unwrap_or(false),
        plain_lyrics: payload.plain_lyrics,
        synced_lrc: payload.synced_lyrics,
        language: None,
    };
    db.save_lyrics(&rec)?;
    Ok(Some(rec))
}

// ============================================================================
// PODCASTS RSS 2.0 PARSER & SUBSCRIPTION STORAGE
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PodcastSubscriptionRecord {
    pub id: String,
    pub feed_url: String,
    pub title: String,
    pub author: String,
    pub description: String,
    pub artwork_url: Option<String>,
    pub episode_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PodcastEpisodeRecord {
    pub id: String,
    pub podcast_id: String,
    pub title: String,
    pub description: String,
    pub audio_url: String,
    pub duration_ms: i64,
    pub published_at: Option<String>,
    pub position_ms: i64,
    pub completed: bool,
    pub local_path: Option<String>,
}

#[derive(Debug, Clone)]
pub struct ParsedRssFeed {
    pub title: String,
    pub author: String,
    pub description: String,
    pub artwork_url: Option<String>,
    pub episodes: Vec<ParsedRssEpisode>,
}

#[derive(Debug, Clone)]
pub struct ParsedRssEpisode {
    pub guid: String,
    pub title: String,
    pub description: String,
    pub audio_url: String,
    pub duration_ms: i64,
    pub published_at: Option<String>,
}

pub fn parse_rss_podcast_xml(xml: &str) -> SonoraResult<ParsedRssFeed> {
    let mut reader = Reader::from_str(xml);
    reader.config_mut().trim_text(true);

    let mut feed = ParsedRssFeed {
        title: "Untitled Podcast".into(),
        author: String::new(),
        description: String::new(),
        artwork_url: None,
        episodes: Vec::new(),
    };

    let mut in_item = false;
    let mut current_tag = String::new();
    let mut cur_ep: Option<ParsedRssEpisode> = None;

    loop {
        match reader.read_event() {
            Ok(Event::Start(ref e)) => {
                let name = String::from_utf8_lossy(e.name().as_ref()).to_lowercase();
                if name == "item" {
                    in_item = true;
                    cur_ep = Some(ParsedRssEpisode {
                        guid: Uuid::new_v4().to_string(),
                        title: "Untitled Episode".into(),
                        description: String::new(),
                        audio_url: String::new(),
                        duration_ms: 0,
                        published_at: None,
                    });
                } else if in_item && name == "enclosure" {
                    if let Some(ep) = cur_ep.as_mut() {
                        for attr in e.attributes().flatten() {
                            if attr.key.as_ref().eq_ignore_ascii_case(b"url") {
                                ep.audio_url = String::from_utf8_lossy(&attr.value).to_string();
                            }
                        }
                    }
                } else if !in_item && name == "itunes:image" {
                    for attr in e.attributes().flatten() {
                        if attr.key.as_ref().eq_ignore_ascii_case(b"href") {
                            feed.artwork_url = Some(String::from_utf8_lossy(&attr.value).to_string());
                        }
                    }
                }
                current_tag = name;
            }
            Ok(Event::Empty(ref e)) => {
                let name = String::from_utf8_lossy(e.name().as_ref()).to_lowercase();
                if in_item && name == "enclosure" {
                    if let Some(ep) = cur_ep.as_mut() {
                        for attr in e.attributes().flatten() {
                            if attr.key.as_ref().eq_ignore_ascii_case(b"url") {
                                ep.audio_url = String::from_utf8_lossy(&attr.value).to_string();
                            }
                        }
                    }
                } else if !in_item && name == "itunes:image" {
                    for attr in e.attributes().flatten() {
                        if attr.key.as_ref().eq_ignore_ascii_case(b"href") {
                            feed.artwork_url = Some(String::from_utf8_lossy(&attr.value).to_string());
                        }
                    }
                }
            }
            Ok(Event::Text(e)) => {
                let text = e.unescape().unwrap_or_default().to_string();
                if text.is_empty() {
                    continue;
                }
                if in_item {
                    if let Some(ep) = cur_ep.as_mut() {
                        match current_tag.as_str() {
                            "title" => ep.title = text,
                            "description" | "itunes:summary" => ep.description = text,
                            "guid" => ep.guid = text,
                            "pubdate" => ep.published_at = Some(text),
                            "itunes:duration" => ep.duration_ms = parse_itunes_duration_ms(&text),
                            _ => {}
                        }
                    }
                } else {
                    match current_tag.as_str() {
                        "title" if feed.title == "Untitled Podcast" => feed.title = text,
                        "itunes:author" | "author" => feed.author = text,
                        "description" if feed.description.is_empty() => feed.description = text,
                        _ => {}
                    }
                }
            }
            Ok(Event::End(ref e)) => {
                let name = String::from_utf8_lossy(e.name().as_ref()).to_lowercase();
                if name == "item" {
                    in_item = false;
                    if let Some(ep) = cur_ep.take() {
                        if !ep.audio_url.is_empty() {
                            feed.episodes.push(ep);
                        }
                    }
                }
                current_tag.clear();
            }
            Ok(Event::Eof) => break,
            Err(err) => return Err(SonoraError::Validation(format!("Invalid RSS XML: {err}"))),
            _ => {}
        }
    }

    Ok(feed)
}

fn parse_itunes_duration_ms(raw: &str) -> i64 {
    let parts: Vec<&str> = raw.trim().split(':').collect();
    match parts.len() {
        1 => parts[0].parse::<i64>().unwrap_or(0) * 1000,
        2 => {
            let m = parts[0].parse::<i64>().unwrap_or(0);
            let s = parts[1].parse::<i64>().unwrap_or(0);
            (m * 60 + s) * 1000
        }
        3 => {
            let h = parts[0].parse::<i64>().unwrap_or(0);
            let m = parts[1].parse::<i64>().unwrap_or(0);
            let s = parts[2].parse::<i64>().unwrap_or(0);
            (h * 3600 + m * 60 + s) * 1000
        }
        _ => 0,
    }
}

pub fn save_parsed_podcast(
    db: &Database,
    user_id: &str,
    feed_url: &str,
    parsed: &ParsedRssFeed,
) -> SonoraResult<PodcastSubscriptionRecord> {
    let mut conn = db.conn()?;
    let tx = conn.transaction().map_err(|e| SonoraError::Database(e.to_string()))?;
    let existing_id: Option<String> = tx
        .query_row(
            "SELECT id FROM podcast_subscriptions WHERE user_id = ?1 AND feed_url = ?2",
            params![user_id, feed_url],
            |r| r.get(0),
        )
        .ok();
    let podcast_id = existing_id.unwrap_or_else(|| Uuid::new_v4().to_string());

    tx.execute(
        "INSERT INTO podcast_subscriptions (id, user_id, feed_url, title, author, description, artwork_url, last_refreshed_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
         ON CONFLICT(user_id, feed_url) DO UPDATE SET
            title = excluded.title,
            author = excluded.author,
            description = excluded.description,
            artwork_url = COALESCE(excluded.artwork_url, podcast_subscriptions.artwork_url),
            last_refreshed_at = excluded.last_refreshed_at",
        params![
            podcast_id,
            user_id,
            feed_url,
            parsed.title,
            parsed.author,
            parsed.description,
            parsed.artwork_url
        ],
    )
    .map_err(|e| SonoraError::Database(e.to_string()))?;

    for ep in &parsed.episodes {
        tx.execute(
            "INSERT INTO podcast_episodes (id, podcast_id, guid, title, description, audio_url, duration_ms, published_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT(podcast_id, guid) DO UPDATE SET
                title = excluded.title,
                description = excluded.description,
                audio_url = excluded.audio_url,
                duration_ms = excluded.duration_ms",
            params![
                Uuid::new_v4().to_string(),
                podcast_id,
                ep.guid,
                ep.title,
                ep.description,
                ep.audio_url,
                ep.duration_ms,
                ep.published_at
            ],
        )
        .map_err(|e| SonoraError::Database(e.to_string()))?;
    }

    tx.commit().map_err(|e| SonoraError::Database(e.to_string()))?;

    Ok(PodcastSubscriptionRecord {
        id: podcast_id,
        feed_url: feed_url.into(),
        title: parsed.title.clone(),
        author: parsed.author.clone(),
        description: parsed.description.clone(),
        artwork_url: parsed.artwork_url.clone(),
        episode_count: parsed.episodes.len() as i64,
    })
}

pub async fn subscribe_podcast_rss(
    db: &Database,
    user_id: &str,
    feed_url: &str,
) -> SonoraResult<PodcastSubscriptionRecord> {
    if !feed_url.starts_with("https://") && !feed_url.starts_with("http://") {
        return Err(SonoraError::Validation("Podcast feed URL must use http:// or https://".into()));
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .build()
        .map_err(|e| SonoraError::Internal(e.to_string()))?;
    let xml = client
        .get(feed_url)
        .header("User-Agent", "SONORA/0.1.0")
        .send()
        .await
        .map_err(|e| SonoraError::ProviderUnavailable(format!("Failed to fetch RSS feed: {e}")))?
        .text()
        .await
        .map_err(|e| SonoraError::ProviderUnavailable(format!("Failed to read RSS feed: {e}")))?;

    let parsed = parse_rss_podcast_xml(&xml)?;
    save_parsed_podcast(db, user_id, feed_url, &parsed)
}

pub fn list_podcasts(db: &Database, user_id: &str) -> SonoraResult<Vec<PodcastSubscriptionRecord>> {
    let conn = db.conn()?;
    let mut stmt = conn
        .prepare(
            "SELECT p.id, p.feed_url, p.title, p.author, p.description, p.artwork_url,
                    (SELECT COUNT(*) FROM podcast_episodes e WHERE e.podcast_id = p.id) AS ep_count
             FROM podcast_subscriptions p WHERE p.user_id = ?1 ORDER BY p.subscribed_at DESC",
        )
        .map_err(|e| SonoraError::Database(e.to_string()))?;
    let rows = stmt
        .query_map(params![user_id], |r| {
            Ok(PodcastSubscriptionRecord {
                id: r.get(0)?,
                feed_url: r.get(1)?,
                title: r.get(2)?,
                author: r.get(3)?,
                description: r.get(4)?,
                artwork_url: r.get(5)?,
                episode_count: r.get(6)?,
            })
        })
        .map_err(|e| SonoraError::Database(e.to_string()))?;
    Ok(rows.filter_map(Result::ok).collect())
}

pub fn list_podcast_episodes(db: &Database, podcast_id: &str) -> SonoraResult<Vec<PodcastEpisodeRecord>> {
    let conn = db.conn()?;
    let mut stmt = conn
        .prepare(
            "SELECT id, podcast_id, title, description, audio_url, duration_ms, published_at, position_ms, completed, local_path
             FROM podcast_episodes WHERE podcast_id = ?1 ORDER BY published_at DESC",
        )
        .map_err(|e| SonoraError::Database(e.to_string()))?;
    let rows = stmt
        .query_map(params![podcast_id], |r| {
            Ok(PodcastEpisodeRecord {
                id: r.get(0)?,
                podcast_id: r.get(1)?,
                title: r.get(2)?,
                description: r.get(3)?,
                audio_url: r.get(4)?,
                duration_ms: r.get(5)?,
                published_at: r.get(6)?,
                position_ms: r.get(7)?,
                completed: r.get::<_, i64>(8)? != 0,
                local_path: r.get(9)?,
            })
        })
        .map_err(|e| SonoraError::Database(e.to_string()))?;
    Ok(rows.filter_map(Result::ok).collect())
}

pub fn update_episode_progress(
    db: &Database,
    episode_id: &str,
    position_ms: i64,
    completed: bool,
) -> SonoraResult<()> {
    let conn = db.conn()?;
    conn.execute(
        "UPDATE podcast_episodes SET position_ms = ?1, completed = ?2 WHERE id = ?3",
        params![position_ms, if completed { 1 } else { 0 }, episode_id],
    )
    .map_err(|e| SonoraError::Database(e.to_string()))?;
    Ok(())
}

// ============================================================================
// AUDIOBOOKS & BOOKMARKS
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudiobookRecord {
    pub id: String,
    pub provider_id: String,
    pub title: String,
    pub author: String,
    pub narrator: String,
    pub description: String,
    pub artwork_path: Option<String>,
    pub total_duration_ms: i64,
    pub current_chapter_index: i64,
    pub position_ms: i64,
    pub completed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BookmarkRecord {
    pub id: String,
    pub entity_type: String,
    pub entity_id: String,
    pub position_ms: i64,
    pub note: String,
    pub created_at: String,
}

pub fn add_bookmark(
    db: &Database,
    user_id: &str,
    entity_type: &str,
    entity_id: &str,
    position_ms: i64,
    note: &str,
) -> SonoraResult<BookmarkRecord> {
    if !matches!(entity_type, "audiobook" | "podcast_episode" | "track") {
        return Err(SonoraError::Validation("Invalid bookmark entity type".into()));
    }
    let id = Uuid::new_v4().to_string();
    let conn = db.conn()?;
    conn.execute(
        "INSERT INTO bookmarks (id, user_id, entity_type, entity_id, position_ms, note)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![id, user_id, entity_type, entity_id, position_ms, note],
    )
    .map_err(|e| SonoraError::Database(e.to_string()))?;

    conn.query_row(
        "SELECT id, entity_type, entity_id, position_ms, note, created_at FROM bookmarks WHERE id = ?1",
        params![id],
        |r| {
            Ok(BookmarkRecord {
                id: r.get(0)?,
                entity_type: r.get(1)?,
                entity_id: r.get(2)?,
                position_ms: r.get(3)?,
                note: r.get(4)?,
                created_at: r.get(5)?,
            })
        },
    )
    .map_err(|e| SonoraError::Database(e.to_string()))
}

pub fn list_bookmarks(
    db: &Database,
    user_id: &str,
    entity_type: &str,
    entity_id: &str,
) -> SonoraResult<Vec<BookmarkRecord>> {
    let conn = db.conn()?;
    let mut stmt = conn
        .prepare(
            "SELECT id, entity_type, entity_id, position_ms, note, created_at
             FROM bookmarks WHERE user_id = ?1 AND entity_type = ?2 AND entity_id = ?3
             ORDER BY position_ms ASC",
        )
        .map_err(|e| SonoraError::Database(e.to_string()))?;
    let rows = stmt
        .query_map(params![user_id, entity_type, entity_id], |r| {
            Ok(BookmarkRecord {
                id: r.get(0)?,
                entity_type: r.get(1)?,
                entity_id: r.get(2)?,
                position_ms: r.get(3)?,
                note: r.get(4)?,
                created_at: r.get(5)?,
            })
        })
        .map_err(|e| SonoraError::Database(e.to_string()))?;
    Ok(rows.filter_map(Result::ok).collect())
}

pub fn list_audiobooks(db: &Database) -> SonoraResult<Vec<AudiobookRecord>> {
    let conn = db.conn()?;
    let mut stmt = conn
        .prepare(
            "SELECT id, provider_id, title, author, narrator, description, artwork_path,
                    total_duration_ms, current_chapter_index, position_ms, completed
             FROM audiobooks ORDER BY created_at DESC",
        )
        .map_err(|e| SonoraError::Database(e.to_string()))?;
    let rows = stmt
        .query_map([], |r| {
            Ok(AudiobookRecord {
                id: r.get(0)?,
                provider_id: r.get(1)?,
                title: r.get(2)?,
                author: r.get(3)?,
                narrator: r.get(4)?,
                description: r.get(5)?,
                artwork_path: r.get(6)?,
                total_duration_ms: r.get(7)?,
                current_chapter_index: r.get(8)?,
                position_ms: r.get(9)?,
                completed: r.get::<_, i64>(10)? != 0,
            })
        })
        .map_err(|e| SonoraError::Database(e.to_string()))?;
    Ok(rows.filter_map(Result::ok).collect())
}

// ============================================================================
// GLOBAL INTERNET RADIO (AUTHORIZED PUBLIC RADIO BROWSER DIRECTORY)
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RadioStationRecord {
    pub id: String,
    pub name: String,
    pub stream_url: String,
    pub homepage: String,
    pub favicon: Option<String>,
    pub country: String,
    pub tags: String,
    pub codec: String,
    pub bitrate: i64,
    pub votes: i64,
}

#[derive(Debug, Deserialize)]
struct RadioBrowserApiStation {
    stationuuid: String,
    name: String,
    url_resolved: Option<String>,
    url: String,
    homepage: Option<String>,
    favicon: Option<String>,
    country: Option<String>,
    tags: Option<String>,
    codec: Option<String>,
    bitrate: Option<i64>,
    votes: Option<i64>,
}

pub async fn fetch_radio_stations(
    query: Option<&str>,
    tag: Option<&str>,
    limit: usize,
) -> SonoraResult<Vec<RadioStationRecord>> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(8))
        .build()
        .map_err(|e| SonoraError::Internal(e.to_string()))?;

    let capped = limit.clamp(1, 60).to_string();
    let mut params: Vec<(&str, String)> = vec![
        ("hidebroken", "true".into()),
        ("order", "votes".into()),
        ("reverse", "true".into()),
        ("limit", capped),
    ];
    if let Some(q) = query.map(str::trim).filter(|s| !s.is_empty()) {
        params.push(("name", q.to_string()));
    }
    if let Some(t) = tag.map(str::trim).filter(|s| !s.is_empty()) {
        params.push(("tag", t.to_string()));
    }

    let resp = client
        .get("https://de1.api.radio-browser.info/json/stations/search")
        .header("User-Agent", "SONORA/0.1.0 (Created by Banana Prince)")
        .query(&params)
        .send()
        .await
        .map_err(|e| SonoraError::ProviderUnavailable(format!("Radio Browser unreachable: {e}")))?;

    if !resp.status().is_success() {
        return Err(SonoraError::ProviderUnavailable(format!(
            "Radio Browser returned HTTP {}",
            resp.status()
        )));
    }

    let items: Vec<RadioBrowserApiStation> = resp
        .json()
        .await
        .map_err(|e| SonoraError::ProviderUnavailable(format!("Invalid Radio Browser JSON: {e}")))?;

    let out = items
        .into_iter()
        .filter_map(|s| {
            let stream = s
                .url_resolved
                .filter(|u| u.starts_with("https://") || u.starts_with("http://"))
                .unwrap_or(s.url);
            if stream.trim().is_empty() {
                return None;
            }
            let name = s.name.trim().to_string();
            if name.is_empty() {
                return None;
            }
            Some(RadioStationRecord {
                id: s.stationuuid,
                name,
                stream_url: stream,
                homepage: s.homepage.unwrap_or_default(),
                favicon: s.favicon.map(|f| f.trim().to_string()).filter(|f| f.starts_with("http")),
                country: s.country.unwrap_or_default(),
                tags: s.tags.unwrap_or_default(),
                codec: s.codec.unwrap_or_else(|| "MP3".into()),
                bitrate: s.bitrate.unwrap_or(128),
                votes: s.votes.unwrap_or(0),
            })
        })
        .collect();

    Ok(out)
}

// ============================================================================
// OPENSUBSONIC / NAVIDROME / JELLYFIN AUTHORIZED STREAMING ADAPTER
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubsonicTrackRecord {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub duration_ms: i64,
    pub stream_url: String,
    pub cover_art_url: Option<String>,
    pub suffix: Option<String>,
    pub bit_rate: Option<i64>,
}

pub async fn search_opensubsonic_tracks(
    server_url: &str,
    username: &str,
    password: &str,
    query: &str,
) -> SonoraResult<Vec<SubsonicTrackRecord>> {
    let base = server_url.trim().trim_end_matches('/');
    if !base.starts_with("https://") && !base.starts_with("http://") {
        return Err(SonoraError::Validation(
            "OpenSubsonic server URL must start with https:// or http://".into(),
        ));
    }
    if username.trim().is_empty() || password.is_empty() {
        return Err(SonoraError::Validation(
            "Username and password/token are required for OpenSubsonic".into(),
        ));
    }

    // Standard Subsonic MD5(password + salt) token authentication (`t` + `s`) or hex-encoded password
    let salt: String = Uuid::new_v4().simple().to_string()[..12].to_string();
    let hex_pass = format!("enc:{}", hex::encode(password.as_bytes()));

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| SonoraError::Internal(e.to_string()))?;

    let search_endpoint = format!("{base}/rest/search3.view");
    let resp = client
        .get(&search_endpoint)
        .query(&[
            ("u", username.trim()),
            ("p", hex_pass.as_str()),
            ("s", salt.as_str()),
            ("v", "1.16.1"),
            ("c", "SONORA"),
            ("f", "json"),
            ("query", query.trim()),
            ("songCount", "40"),
        ])
        .send()
        .await
        .map_err(|e| SonoraError::ProviderUnavailable(format!("OpenSubsonic server unreachable: {e}")))?;

    if !resp.status().is_success() {
        return Err(SonoraError::ProviderUnavailable(format!(
            "OpenSubsonic returned HTTP {}",
            resp.status()
        )));
    }

    let json: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| SonoraError::ProviderUnavailable(format!("Invalid OpenSubsonic JSON: {e}")))?;

    let root = json
        .get("subsonic-response")
        .ok_or_else(|| SonoraError::ProviderUnavailable("Malformed OpenSubsonic response".into()))?;

    if root.get("status").and_then(|v| v.as_str()) != Some("ok") {
        let msg = root
            .get("error")
            .and_then(|e| e.get("message"))
            .and_then(|m| m.as_str())
            .unwrap_or("Authentication or query rejected by OpenSubsonic server");
        return Err(SonoraError::Security(msg.into()));
    }

    let songs = root
        .get("searchResult3")
        .and_then(|sr| sr.get("song"))
        .and_then(|s| s.as_array())
        .cloned()
        .unwrap_or_default();

    let mut results = Vec::with_capacity(songs.len());
    for song in songs {
        let Some(id) = song.get("id").and_then(|v| v.as_str()) else {
            continue;
        };
        let title = song
            .get("title")
            .and_then(|v| v.as_str())
            .unwrap_or("Untitled")
            .to_string();
        let artist = song
            .get("artist")
            .and_then(|v| v.as_str())
            .unwrap_or("Unknown Artist")
            .to_string();
        let album = song
            .get("album")
            .and_then(|v| v.as_str())
            .unwrap_or("Unknown Album")
            .to_string();
        let duration_ms = song.get("duration").and_then(|v| v.as_i64()).unwrap_or(0) * 1000;
        let stream_url = format!(
            "{base}/rest/stream.view?u={}&p={}&v=1.16.1&c=SONORA&id={}",
            username.trim(),
            hex_pass,
            id
        );
        let cover_art_url = song
            .get("coverArt")
            .and_then(|v| v.as_str())
            .map(|cid| format!("{base}/rest/getCoverArt.view?u={}&p={}&v=1.16.1&c=SONORA&size=300&id={cid}", username.trim(), hex_pass));

        results.push(SubsonicTrackRecord {
            id: format!("subsonic:{id}"),
            title,
            artist,
            album,
            duration_ms,
            stream_url,
            cover_art_url,
            suffix: song.get("suffix").and_then(|v| v.as_str()).map(str::to_string),
            bit_rate: song.get("bitRate").and_then(|v| v.as_i64()),
        });
    }

    Ok(results)
}

// ============================================================================
// AUTHORIZED GLOBAL MUSIC STREAMING (AUDIUS FULL TRACKS + ITUNES PREVIEWS)
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OnlineTrackRecord {
    pub id: String,
    pub provider_id: String,
    pub provider_name: String,
    pub title: String,
    pub artist_name: String,
    pub album_title: String,
    pub duration_ms: i64,
    pub artwork_url: Option<String>,
    pub stream_url: String,
    pub genre: Option<String>,
    pub is_preview: bool,
    pub downloadable: bool,
}

fn parse_audius_tracks_json(json: &serde_json::Value) -> Vec<OnlineTrackRecord> {
    let items = json
        .get("data")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();

    let mut out = Vec::with_capacity(items.len());
    for item in items {
        if item.get("is_streamable").and_then(|v| v.as_bool()) == Some(false) {
            continue;
        }
        let Some(id) = item.get("id").and_then(|v| v.as_str()).filter(|s| !s.is_empty()) else {
            continue;
        };
        let title = item
            .get("title")
            .and_then(|v| v.as_str())
            .unwrap_or("Untitled Track")
            .trim()
            .to_string();
        let artist_name = item
            .get("user")
            .and_then(|u| u.get("name"))
            .and_then(|v| v.as_str())
            .unwrap_or("Independent Artist")
            .trim()
            .to_string();
        let genre = item
            .get("genre")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let duration_secs = item.get("duration").and_then(|v| v.as_i64()).unwrap_or(0);
        let artwork_url = item
            .get("artwork")
            .and_then(|a| {
                a.get("480x480")
                    .or_else(|| a.get("1000x1000"))
                    .or_else(|| a.get("150x150"))
            })
            .and_then(|v| v.as_str())
            .filter(|u| u.starts_with("https://") || u.starts_with("http://"))
            .map(str::to_string);
        let downloadable = item
            .get("is_downloadable")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        let album_title = genre
            .clone()
            .map(|g| format!("Audius · {g}"))
            .unwrap_or_else(|| "Audius Global".into());

        out.push(OnlineTrackRecord {
            id: format!("audius:{id}"),
            provider_id: "audius".into(),
            provider_name: "Audius".into(),
            title,
            artist_name,
            album_title,
            duration_ms: duration_secs.max(0) * 1000,
            artwork_url,
            stream_url: format!("https://api.audius.co/v1/tracks/{id}/stream?app_name=SONORA"),
            genre,
            is_preview: false,
            downloadable,
        });
    }
    out
}

fn parse_itunes_tracks_json(json: &serde_json::Value) -> Vec<OnlineTrackRecord> {
    let items = json
        .get("results")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();

    let mut out = Vec::with_capacity(items.len());
    for item in items {
        let Some(preview_url) = item
            .get("previewUrl")
            .and_then(|v| v.as_str())
            .filter(|u| u.starts_with("https://"))
        else {
            continue;
        };
        let track_id = item
            .get("trackId")
            .and_then(|v| v.as_i64())
            .map(|n| n.to_string())
            .unwrap_or_else(|| Uuid::new_v4().to_string());
        let title = item
            .get("trackName")
            .and_then(|v| v.as_str())
            .unwrap_or("Untitled Track")
            .trim()
            .to_string();
        let artist_name = item
            .get("artistName")
            .and_then(|v| v.as_str())
            .unwrap_or("Unknown Artist")
            .trim()
            .to_string();
        let album_title = item
            .get("collectionName")
            .and_then(|v| v.as_str())
            .unwrap_or("Single")
            .trim()
            .to_string();
        let artwork_url = item
            .get("artworkUrl100")
            .and_then(|v| v.as_str())
            .map(|u| u.replace("100x100bb", "600x600bb"));
        let genre = item
            .get("primaryGenreName")
            .and_then(|v| v.as_str())
            .map(str::to_string);

        out.push(OnlineTrackRecord {
            id: format!("itunes:{track_id}"),
            provider_id: "itunes_preview".into(),
            provider_name: "Catalog Preview (30s)".into(),
            title,
            artist_name,
            album_title,
            duration_ms: 30_000,
            artwork_url,
            stream_url: preview_url.to_string(),
            genre,
            is_preview: true,
            downloadable: false,
        });
    }
    out
}

/// Fetches full-length global trending tracks from the public Audius streaming API (zero auth required).
pub async fn fetch_global_trending_tracks(
    genre: Option<&str>,
    limit: usize,
) -> SonoraResult<Vec<OnlineTrackRecord>> {
    let clamped = limit.clamp(1, 50);
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| SonoraError::Internal(e.to_string()))?;

    let mut params_vec: Vec<(&str, String)> = vec![
        ("app_name", "SONORA".into()),
        ("limit", clamped.to_string()),
    ];
    if let Some(g) = genre.map(str::trim).filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("all")) {
        params_vec.push(("genre", g.to_string()));
    }

    let resp = client
        .get("https://api.audius.co/v1/tracks/trending")
        .header("User-Agent", "SONORA/0.1.0")
        .query(&params_vec)
        .send()
        .await
        .map_err(|e| SonoraError::ProviderUnavailable(format!("Audius API unreachable: {e}")))?;

    if !resp.status().is_success() {
        return Err(SonoraError::ProviderUnavailable(format!(
            "Audius returned HTTP {}",
            resp.status()
        )));
    }

    let json: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| SonoraError::ProviderUnavailable(format!("Invalid Audius response: {e}")))?;

    Ok(parse_audius_tracks_json(&json))
}

/// Searches both full-length global Audius catalog and mainstream iTunes official 30s previews concurrently.
pub async fn search_global_music(query: &str, limit: usize) -> SonoraResult<Vec<OnlineTrackRecord>> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return fetch_global_trending_tracks(None, limit).await;
    }

    let per_source = limit.clamp(4, 30);
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| SonoraError::Internal(e.to_string()))?;

    let audius_fut = async {
        let resp = client
            .get("https://api.audius.co/v1/tracks/search")
            .header("User-Agent", "SONORA/0.1.0")
            .query(&[
                ("query", trimmed),
                ("app_name", "SONORA"),
                ("limit", &per_source.to_string()),
            ])
            .send()
            .await
            .ok()?;
        if !resp.status().is_success() {
            return None;
        }
        let json: serde_json::Value = resp.json().await.ok()?;
        Some(parse_audius_tracks_json(&json))
    };

    let itunes_fut = async {
        let resp = client
            .get("https://itunes.apple.com/search")
            .header("User-Agent", "SONORA/0.1.0")
            .query(&[
                ("term", trimmed),
                ("media", "music"),
                ("entity", "song"),
                ("limit", &per_source.to_string()),
            ])
            .send()
            .await
            .ok()?;
        if !resp.status().is_success() {
            return None;
        }
        let json: serde_json::Value = resp.json().await.ok()?;
        Some(parse_itunes_tracks_json(&json))
    };

    let (audius_res, itunes_res) = tokio::join!(audius_fut, itunes_fut);
    if audius_res.is_none() && itunes_res.is_none() {
        return Err(SonoraError::ProviderUnavailable(
            "Global music providers are unreachable. Check your internet connection.".into(),
        ));
    }

    let mut combined = Vec::new();
    if let Some(full_tracks) = audius_res {
        combined.extend(full_tracks);
    }
    if let Some(previews) = itunes_res {
        combined.extend(previews);
    }
    Ok(combined)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::GUEST_USER_ID;

    #[test]
    fn parses_synced_lrc_timestamps_accurately() {
        let lrc = "[00:12.50]Hello resonance\n[01:05.250]Second line\n[00:05.00]Intro\n";
        let lines = parse_lrc_lines(lrc);
        assert_eq!(lines.len(), 3);
        assert_eq!(lines[0].time_ms, 5_000);
        assert_eq!(lines[0].text, "Intro");
        assert_eq!(lines[1].time_ms, 12_500);
        assert_eq!(lines[2].time_ms, 65_250);
    }

    #[test]
    fn parses_and_persists_rss_podcast_feed_and_bookmarks() {
        let xml = r#"<?xml version="1.0" encoding="UTF-8"?>
        <rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
          <channel>
            <title>Sound Engineering Weekly</title>
            <itunes:author>Studio Lab</itunes:author>
            <description>Deep dives into mastering.</description>
            <item>
              <guid>ep-001</guid>
              <title>Biquad Filters Explained</title>
              <description>Cookbook DSP math</description>
              <itunes:duration>42:15</itunes:duration>
              <enclosure url="https://cdn.example.org/ep1.mp3" type="audio/mpeg" />
            </item>
          </channel>
        </rss>"#;

        let parsed = parse_rss_podcast_xml(xml).unwrap();
        assert_eq!(parsed.title, "Sound Engineering Weekly");
        assert_eq!(parsed.episodes.len(), 1);
        assert_eq!(parsed.episodes[0].duration_ms, (42 * 60 + 15) * 1000);

        let db = Database::open_in_memory().unwrap();
        let sub = save_parsed_podcast(&db, GUEST_USER_ID, "https://example.org/rss.xml", &parsed).unwrap();
        let eps = list_podcast_episodes(&db, &sub.id).unwrap();
        assert_eq!(eps.len(), 1);

        update_episode_progress(&db, &eps[0].id, 120_000, false).unwrap();
        let bm = add_bookmark(&db, GUEST_USER_ID, "podcast_episode", &eps[0].id, 120_000, "Great EQ tip").unwrap();
        assert_eq!(bm.note, "Great EQ tip");
        assert_eq!(list_bookmarks(&db, GUEST_USER_ID, "podcast_episode", &eps[0].id).unwrap().len(), 1);
    }

    #[test]
    fn parses_audius_and_itunes_online_tracks() {
        let audius_json = serde_json::json!({
            "data": [{
                "id": "ZOWv4G4",
                "title": "Trap Jumpin",
                "duration": 164,
                "genre": "Hip-Hop/Rap",
                "is_streamable": true,
                "is_downloadable": true,
                "artwork": { "480x480": "https://cdn.example.org/cover.jpg" },
                "user": { "name": "RXPHY" }
            }]
        });
        let audius = parse_audius_tracks_json(&audius_json);
        assert_eq!(audius.len(), 1);
        assert_eq!(audius[0].id, "audius:ZOWv4G4");
        assert!(!audius[0].is_preview);
        assert!(audius[0].downloadable);
        assert_eq!(audius[0].duration_ms, 164_000);
        assert!(audius[0].stream_url.contains("/v1/tracks/ZOWv4G4/stream"));

        let itunes_json = serde_json::json!({
            "results": [{
                "trackId": 617154366,
                "trackName": "Get Lucky",
                "artistName": "Daft Punk",
                "collectionName": "Random Access Memories",
                "artworkUrl100": "https://is1-ssl.mzstatic.com/100x100bb.jpg",
                "previewUrl": "https://audio-ssl.itunes.apple.com/preview.m4a",
                "primaryGenreName": "Pop"
            }]
        });
        let itunes = parse_itunes_tracks_json(&itunes_json);
        assert_eq!(itunes.len(), 1);
        assert!(itunes[0].is_preview);
        assert!(!itunes[0].downloadable);
        assert_eq!(itunes[0].artwork_url.as_deref(), Some("https://is1-ssl.mzstatic.com/600x600bb.jpg"));
    }
}
