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

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LrclibResponse {
    track_name: Option<String>,
    artist_name: Option<String>,
    duration: Option<f64>,
    instrumental: Option<bool>,
    plain_lyrics: Option<String>,
    synced_lyrics: Option<String>,
}

/// Removes trailing/parenthetical metadata clutter such as `(feat. ...)`, `(30s Preview)`,
/// `[Official Video]`, `(Radio Edit)`, and inline `feat.` / `ft.` credits so LRCLIB matches accurately.
pub fn clean_lyrics_title(raw: &str) -> String {
    let mut s = raw.trim().to_string();

    // Remove parenthetical or bracketed segments containing noise keywords
    for (open, close) in [('(', ')'), ('[', ']')] {
        loop {
            let mut removed = false;
            let lower = s.to_lowercase();
            let mut search_from = 0usize;
            while let Some(rel_start) = lower[search_from..].find(open) {
                let start = search_from + rel_start;
                if let Some(rel_end) = lower[start..].find(close) {
                    let end = start + rel_end;
                    let inner = &lower[start + 1..end];
                    let is_noise = inner.contains("feat")
                        || inner.contains("ft.")
                        || inner.contains("ft ")
                        || inner.contains("30s preview")
                        || inner.contains("preview")
                        || inner.contains("official")
                        || inner.contains("lyric")
                        || inner.contains("audio")
                        || inner.contains("video")
                        || inner.contains("remaster")
                        || inner.contains("explicit")
                        || inner.contains("clean")
                        || inner.contains("hd")
                        || inner.contains("4k");
                    if is_noise {
                        s = format!("{}{}", s[..start].trim_end(), &s[end + 1..]);
                        removed = true;
                        break;
                    }
                    search_from = end + 1;
                } else {
                    break;
                }
            }
            if !removed {
                break;
            }
        }
    }

    // Strip unparenthesized "feat." / "ft." / "featuring" / "30s preview"
    let lower = s.to_lowercase();
    for marker in [" feat. ", " feat ", " ft. ", " ft ", " featuring ", " 30s preview"] {
        if let Some(pos) = lower.find(marker) {
            s.truncate(pos);
            break;
        }
    }

    // Collapse extra whitespace and trailing hyphens
    s.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .trim_matches(|c| c == '-' || c == '|' || c == ' ')
        .to_string()
}

pub fn clean_lyrics_artist(raw: &str) -> String {
    let mut s = raw.trim().to_string();
    for suffix in [" - Topic", " VEVO", "VEVO"] {
        if s.ends_with(suffix) {
            let new_len = s.len() - suffix.len();
            s.truncate(new_len);
        }
    }
    let lower = s.to_lowercase();
    let earliest = [" feat. ", " feat ", " ft. ", " ft ", " featuring ", " x ", " & ", ", "]
        .iter()
        .filter_map(|sep| lower.find(sep).filter(|&pos| pos >= 2))
        .min();
    if let Some(pos) = earliest {
        s.truncate(pos);
    }
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn clean_lyrics_album(raw: &str) -> String {
    let cleaned = clean_lyrics_title(raw);
    let lower = cleaned.to_lowercase();
    if lower.starts_with("audius")
        || lower.starts_with("youtube")
        || lower.starts_with("jamendo")
        || lower == "single"
        || lower == "unknown album"
    {
        String::new()
    } else {
        cleaned
    }
}

fn has_usable_lyrics(item: &LrclibResponse) -> bool {
    item.synced_lyrics.as_deref().is_some_and(|s| !s.trim().is_empty())
        || item.plain_lyrics.as_deref().is_some_and(|s| !s.trim().is_empty())
        || item.instrumental.unwrap_or(false)
}

fn score_lrclib_candidate(
    cand: &LrclibResponse,
    clean_title: &str,
    clean_artist: &str,
    duration_secs: u64,
) -> i64 {
    if !has_usable_lyrics(cand) {
        return i64::MIN / 2;
    }
    let mut score: i64 = 0;
    if cand.synced_lyrics.as_deref().is_some_and(|s| !s.trim().is_empty()) {
        score += 45;
    } else if cand.plain_lyrics.as_deref().is_some_and(|s| !s.trim().is_empty()) {
        score += 20;
    }

    let t_target = clean_title.to_lowercase();
    let a_target = clean_artist.to_lowercase();
    let cand_t = cand.track_name.as_deref().unwrap_or("").to_lowercase();
    let cand_a = cand.artist_name.as_deref().unwrap_or("").to_lowercase();

    if !t_target.is_empty() {
        if cand_t == t_target {
            score += 40;
        } else if cand_t.contains(&t_target) || t_target.contains(&cand_t) {
            score += 22;
        }
    }
    if !a_target.is_empty() {
        if cand_a == a_target {
            score += 35;
        } else if cand_a.contains(&a_target) || a_target.contains(&cand_a) {
            score += 20;
        }
    }
    if duration_secs >= 45 {
        if let Some(d) = cand.duration {
            let diff = (d.round() as i64 - duration_secs as i64).abs();
            score -= diff.min(45);
        }
    }
    score
}

fn lrclib_to_record(track_id: &str, payload: LrclibResponse) -> LyricsRecord {
    LyricsRecord {
        track_id: track_id.into(),
        source: "lrclib".into(),
        is_synced: payload
            .synced_lyrics
            .as_deref()
            .is_some_and(|s| !s.trim().is_empty()),
        is_instrumental: payload.instrumental.unwrap_or(false),
        plain_lyrics: payload.plain_lyrics,
        synced_lrc: payload.synced_lyrics,
        language: None,
    }
}

/// Queries authorized public LRCLIB API with cleaned title/artist and full track duration.
/// Falls back automatically to LRCLIB's `/api/search` endpoint and picks the closest match.
pub async fn fetch_lyrics_lrclib(
    db: &Database,
    track_id: &str,
    title: &str,
    artist: &str,
    album: &str,
    duration_secs: u64,
) -> SonoraResult<Option<LyricsRecord>> {
    let cleaned_title = clean_lyrics_title(title);
    let cleaned_artist = clean_lyrics_artist(artist);
    let cleaned_album = clean_lyrics_album(album);
    if cleaned_title.is_empty() {
        return Ok(None);
    }

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(9))
        .build()
        .map_err(|e| SonoraError::Internal(e.to_string()))?;

    // 1) Try exact match on /api/get when full track duration is known (>= 45s)
    let mut get_params: Vec<(&str, String)> = vec![
        ("track_name", cleaned_title.clone()),
        ("artist_name", cleaned_artist.clone()),
    ];
    if !cleaned_album.is_empty() {
        get_params.push(("album_name", cleaned_album.clone()));
    }
    if duration_secs >= 45 {
        get_params.push(("duration", duration_secs.to_string()));
    }

    if let Ok(resp) = client
        .get("https://lrclib.net/api/get")
        .header("User-Agent", "SONORA/0.2.0 (https://sonora.app)")
        .query(&get_params)
        .send()
        .await
    {
        if resp.status().is_success() {
            if let Ok(payload) = resp.json::<LrclibResponse>().await {
                if has_usable_lyrics(&payload) {
                    let rec = lrclib_to_record(track_id, payload);
                    let _ = db.save_lyrics(&rec);
                    return Ok(Some(rec));
                }
            }
        }
    }

    // 2) Fallback: LRCLIB /api/search with cleaned title + artist, then general query `q`
    let search_queries: Vec<Vec<(&str, String)>> = vec![
        vec![
            ("track_name", cleaned_title.clone()),
            ("artist_name", cleaned_artist.clone()),
        ],
        vec![("q", format!("{} {}", cleaned_title, cleaned_artist).trim().to_string())],
    ];

    for query_params in search_queries {
        let resp = match client
            .get("https://lrclib.net/api/search")
            .header("User-Agent", "SONORA/0.2.0 (https://sonora.app)")
            .query(&query_params)
            .send()
            .await
        {
            Ok(r) if r.status().is_success() => r,
            _ => continue,
        };

        let candidates = resp.json::<Vec<LrclibResponse>>().await.unwrap_or_default();
        if let Some(best) = candidates
            .into_iter()
            .filter(has_usable_lyrics)
            .max_by_key(|c| score_lrclib_candidate(c, &cleaned_title, &cleaned_artist, duration_secs))
        {
            let rec = lrclib_to_record(track_id, best);
            let _ = db.save_lyrics(&rec);
            return Ok(Some(rec));
        }
    }

    Ok(None)
}

/// Saves user-pasted lyrics or imported `.lrc` text to SQLite (auto-detecting LRC timestamps).
pub fn save_custom_lyrics(
    db: &Database,
    track_id: &str,
    raw_text: &str,
    source: &str,
) -> SonoraResult<LyricsRecord> {
    let trimmed = raw_text.trim();
    if trimmed.is_empty() {
        return Err(SonoraError::Validation("Lyrics text cannot be empty".into()));
    }
    let parsed_lines = parse_lrc_lines(trimmed);
    let is_synced = !parsed_lines.is_empty();
    let rec = LyricsRecord {
        track_id: track_id.into(),
        source: if source.trim().is_empty() {
            "custom".into()
        } else {
            source.trim().into()
        },
        is_synced,
        is_instrumental: false,
        plain_lyrics: if is_synced {
            Some(
                parsed_lines
                    .iter()
                    .map(|l| l.text.as_str())
                    .filter(|s| !s.is_empty())
                    .collect::<Vec<_>>()
                    .join("\n"),
            )
        } else {
            Some(trimmed.to_string())
        },
        synced_lrc: if is_synced { Some(trimmed.to_string()) } else { None },
        language: None,
    };
    db.save_lyrics(&rec)?;
    Ok(rec)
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
// AUTHORIZED GLOBAL FULL-SONG STREAMING (YOUTUBE IFRAME + AUDIUS + JAMENDO + CATALOG FALLBACK)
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
    pub full_duration_ms: i64,
    pub artwork_url: Option<String>,
    pub stream_url: String,
    pub preview_url: Option<String>,
    pub youtube_video_id: Option<String>,
    pub youtube_candidates: Vec<String>,
    pub genre: Option<String>,
    pub is_preview: bool,
    pub downloadable: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct YouTubeVideoMatch {
    pub video_id: String,
    pub candidates: Vec<String>,
    pub title: String,
    pub channel_title: String,
    pub thumbnail_url: String,
}

fn is_valid_youtube_id(id: &str) -> bool {
    id.len() == 11
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// Extracts unique 11-character YouTube videoIds in ranked order from YouTube search HTML/JSON.
pub fn extract_youtube_video_ids(raw: &str, max_ids: usize) -> Vec<String> {
    let needle = "\"videoId\":\"";
    let mut seen = Vec::new();
    let mut cursor = raw;
    while let Some(pos) = cursor.find(needle) {
        let after = &cursor[pos + needle.len()..];
        if after.len() >= 12 {
            let candidate = &after[..11];
            let closing = after.as_bytes()[11];
            if closing == b'"' && is_valid_youtube_id(candidate) && !seen.iter().any(|x| x == candidate) {
                seen.push(candidate.to_string());
                if seen.len() >= max_ids {
                    break;
                }
            }
        }
        cursor = &after[after.len().min(11)..];
    }
    seen
}

async fn verify_youtube_oembed(
    client: &reqwest::Client,
    video_id: &str,
) -> Option<(String, String, String)> {
    let watch_url = format!("https://www.youtube.com/watch?v={video_id}");
    let resp = client
        .get("https://www.youtube.com/oembed")
        .header("User-Agent", "SONORA/0.2.0")
        .query(&[("url", watch_url.as_str()), ("format", "json")])
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let json: serde_json::Value = resp.json().await.ok()?;
    let title = json
        .get("title")
        .and_then(|v| v.as_str())
        .unwrap_or("Official Video")
        .trim()
        .to_string();
    let author = json
        .get("author_name")
        .and_then(|v| v.as_str())
        .unwrap_or("YouTube")
        .trim()
        .trim_end_matches(" - Topic")
        .to_string();
    let thumb = json
        .get("thumbnail_url")
        .and_then(|v| v.as_str())
        .map(str::to_string)
        .unwrap_or_else(|| format!("https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"));
    Some((title, author, thumb))
}

/// Resolves embed-permitted official YouTube video IDs for playback inside the visible YouTube IFrame Player.
/// Uses the official YouTube Data API v3 (`videoEmbeddable=true`) when `api_key` is provided,
/// or public YouTube search verified against YouTube's official `/oembed` endpoint.
pub async fn resolve_youtube_video_candidates(
    query: &str,
    api_key: Option<&str>,
    max_candidates: usize,
) -> SonoraResult<Option<YouTubeVideoMatch>> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    let cap = max_candidates.clamp(1, 5);
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(8))
        .build()
        .map_err(|e| SonoraError::Internal(e.to_string()))?;

    // Path A: Official YouTube Data API v3 when user configures an API key
    if let Some(key) = api_key.map(str::trim).filter(|k| !k.is_empty()) {
        if let Ok(resp) = client
            .get("https://www.googleapis.com/youtube/v3/search")
            .query(&[
                ("part", "snippet"),
                ("type", "video"),
                ("videoEmbeddable", "true"),
                ("videoCategoryId", "10"),
                ("maxResults", &cap.to_string()),
                ("q", trimmed),
                ("key", key),
            ])
            .send()
            .await
        {
            if resp.status().is_success() {
                if let Ok(json) = resp.json::<serde_json::Value>().await {
                    let items = json
                        .get("items")
                        .and_then(|v| v.as_array())
                        .cloned()
                        .unwrap_or_default();
                    let mut candidates = Vec::new();
                    let mut first_meta: Option<(String, String, String)> = None;
                    for item in items {
                        let Some(vid) = item
                            .get("id")
                            .and_then(|id| id.get("videoId"))
                            .and_then(|v| v.as_str())
                            .filter(|s| is_valid_youtube_id(s))
                        else {
                            continue;
                        };
                        if first_meta.is_none() {
                            let snip = item.get("snippet");
                            let t = snip
                                .and_then(|s| s.get("title"))
                                .and_then(|v| v.as_str())
                                .unwrap_or(trimmed)
                                .to_string();
                            let ch = snip
                                .and_then(|s| s.get("channelTitle"))
                                .and_then(|v| v.as_str())
                                .unwrap_or("YouTube")
                                .trim_end_matches(" - Topic")
                                .to_string();
                            let th = format!("https://i.ytimg.com/vi/{vid}/hqdefault.jpg");
                            first_meta = Some((t, ch, th));
                        }
                        candidates.push(vid.to_string());
                    }
                    if let (Some(primary), Some((title, channel_title, thumbnail_url))) =
                        (candidates.first().cloned(), first_meta)
                    {
                        return Ok(Some(YouTubeVideoMatch {
                            video_id: primary,
                            candidates,
                            title,
                            channel_title,
                            thumbnail_url,
                        }));
                    }
                }
            }
        }
    }

    // Path B: Public YouTube video search + official YouTube oEmbed embeddability check
    let html = client
        .get("https://www.youtube.com/results")
        .header(
            "User-Agent",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        )
        .header("Accept-Language", "en-US,en;q=0.9")
        .query(&[("search_query", trimmed), ("sp", "EgIQAQ==")])
        .send()
        .await
        .map_err(|e| SonoraError::ProviderUnavailable(format!("YouTube lookup unreachable: {e}")))?
        .text()
        .await
        .map_err(|e| SonoraError::ProviderUnavailable(format!("YouTube response error: {e}")))?;

    let raw_ids = extract_youtube_video_ids(&html, cap + 3);
    if raw_ids.is_empty() {
        return Ok(None);
    }

    let mut verified_ids = Vec::new();
    let mut primary_meta: Option<(String, String, String)> = None;

    for vid in raw_ids.into_iter().take(cap + 2) {
        if let Some(meta) = verify_youtube_oembed(&client, &vid).await {
            if primary_meta.is_none() {
                primary_meta = Some(meta);
            }
            verified_ids.push(vid);
            if verified_ids.len() >= cap {
                break;
            }
        }
    }

    let Some(primary) = verified_ids.first().cloned() else {
        return Ok(None);
    };
    let (title, channel_title, thumbnail_url) = primary_meta.unwrap_or_else(|| {
        (
            trimmed.to_string(),
            "YouTube".to_string(),
            format!("https://i.ytimg.com/vi/{primary}/hqdefault.jpg"),
        )
    });

    Ok(Some(YouTubeVideoMatch {
        video_id: primary,
        candidates: verified_ids,
        title,
        channel_title,
        thumbnail_url,
    }))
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
        let duration_ms = item.get("duration").and_then(|v| v.as_i64()).unwrap_or(0).max(0) * 1000;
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
            duration_ms,
            full_duration_ms: duration_ms,
            artwork_url,
            stream_url: format!("https://api.audius.co/v1/tracks/{id}/stream?app_name=SONORA"),
            preview_url: None,
            youtube_video_id: None,
            youtube_candidates: Vec::new(),
            genre,
            is_preview: false,
            downloadable,
        });
    }
    out
}

pub fn parse_jamendo_tracks_json(json: &serde_json::Value) -> Vec<OnlineTrackRecord> {
    let items = json
        .get("results")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();

    let mut out = Vec::with_capacity(items.len());
    for item in items {
        let Some(audio_url) = item
            .get("audio")
            .and_then(|v| v.as_str())
            .filter(|u| u.starts_with("https://") || u.starts_with("http://"))
        else {
            continue;
        };
        let id = item
            .get("id")
            .and_then(|v| v.as_str().map(str::to_string).or_else(|| v.as_i64().map(|n| n.to_string())))
            .unwrap_or_else(|| Uuid::new_v4().to_string());
        let title = item
            .get("name")
            .and_then(|v| v.as_str())
            .unwrap_or("Untitled Track")
            .trim()
            .to_string();
        let artist_name = item
            .get("artist_name")
            .and_then(|v| v.as_str())
            .unwrap_or("Jamendo Artist")
            .trim()
            .to_string();
        let album_title = item
            .get("album_name")
            .and_then(|v| v.as_str())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or("Jamendo CC")
            .trim()
            .to_string();
        let duration_ms = item.get("duration").and_then(|v| v.as_i64()).unwrap_or(0).max(0) * 1000;
        let artwork_url = item
            .get("image")
            .or_else(|| item.get("album_image"))
            .and_then(|v| v.as_str())
            .filter(|u| u.starts_with("http"))
            .map(str::to_string);
        let downloadable = item
            .get("audiodownload_allowed")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);

        out.push(OnlineTrackRecord {
            id: format!("jamendo:{id}"),
            provider_id: "jamendo".into(),
            provider_name: "Jamendo".into(),
            title,
            artist_name,
            album_title,
            duration_ms,
            full_duration_ms: duration_ms,
            artwork_url,
            stream_url: audio_url.to_string(),
            preview_url: None,
            youtube_video_id: None,
            youtube_candidates: Vec::new(),
            genre: None,
            is_preview: false,
            downloadable,
        });
    }
    out
}

/// Searches Jamendo Creative Commons full-length tracks using a user-supplied Jamendo `client_id`.
pub async fn search_jamendo_tracks(
    client_id: &str,
    query: &str,
    limit: usize,
) -> SonoraResult<Vec<OnlineTrackRecord>> {
    let cid = client_id.trim();
    if cid.is_empty() {
        return Err(SonoraError::Validation(
            "Jamendo Client ID is required to query the Jamendo API.".into(),
        ));
    }
    let clamped = limit.clamp(1, 40);
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| SonoraError::Internal(e.to_string()))?;

    let mut params_vec: Vec<(&str, String)> = vec![
        ("client_id", cid.to_string()),
        ("format", "json".into()),
        ("limit", clamped.to_string()),
        ("audioformat", "mp32".into()),
        ("order", "popularity_total".into()),
    ];
    if !query.trim().is_empty() {
        params_vec.push(("namesearch", query.trim().to_string()));
    }

    let resp = client
        .get("https://api.jamendo.com/v3.0/tracks/")
        .header("User-Agent", "SONORA/0.2.0")
        .query(&params_vec)
        .send()
        .await
        .map_err(|e| SonoraError::ProviderUnavailable(format!("Jamendo API unreachable: {e}")))?;

    if !resp.status().is_success() {
        return Err(SonoraError::ProviderUnavailable(format!(
            "Jamendo returned HTTP {}",
            resp.status()
        )));
    }

    let json: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| SonoraError::ProviderUnavailable(format!("Invalid Jamendo response: {e}")))?;

    if json
        .get("headers")
        .and_then(|h| h.get("status"))
        .and_then(|s| s.as_str())
        == Some("failed")
    {
        let msg = json
            .get("headers")
            .and_then(|h| h.get("error_message"))
            .and_then(|m| m.as_str())
            .unwrap_or("Jamendo rejected client_id");
        return Err(SonoraError::Security(msg.into()));
    }

    Ok(parse_jamendo_tracks_json(&json))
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
        let full_duration_ms = item
            .get("trackTimeMillis")
            .and_then(|v| v.as_i64())
            .filter(|&ms| ms > 0)
            .unwrap_or(30_000);
        let artwork_url = item
            .get("artworkUrl100")
            .and_then(|v| v.as_str())
            .map(|u| u.replace("100x100bb", "600x600bb"));
        let genre = item
            .get("primaryGenreName")
            .and_then(|v| v.as_str())
            .map(str::to_string);

        out.push(OnlineTrackRecord {
            id: format!("catalog:{track_id}"),
            provider_id: "itunes_preview".into(),
            provider_name: "30s Preview Only".into(),
            title,
            artist_name,
            album_title,
            duration_ms: 30_000,
            full_duration_ms,
            artwork_url,
            stream_url: preview_url.to_string(),
            preview_url: Some(preview_url.to_string()),
            youtube_video_id: None,
            youtube_candidates: Vec::new(),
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
        .header("User-Agent", "SONORA/0.2.0")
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

/// Searches full-length Audius tracks, official YouTube IFrame full-song videos, and mainstream catalog metadata.
/// Top mainstream catalog hits are automatically upgraded from 30s previews to full-length YouTube IFrame playback
/// whenever an embed-permitted official video exists, preserving `preview_url` as a clearly labeled fallback.
pub async fn search_global_music(query: &str, limit: usize) -> SonoraResult<Vec<OnlineTrackRecord>> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return fetch_global_trending_tracks(None, limit).await;
    }

    let per_source = limit.clamp(4, 24);
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| SonoraError::Internal(e.to_string()))?;

    let audius_fut = async {
        let resp = client
            .get("https://api.audius.co/v1/tracks/search")
            .header("User-Agent", "SONORA/0.2.0")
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
            .header("User-Agent", "SONORA/0.2.0")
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

    let yt_direct_fut = async {
        resolve_youtube_video_candidates(&format!("{trimmed} official audio"), None, 4)
            .await
            .ok()
            .flatten()
    };

    let (audius_res, itunes_res, yt_direct) = tokio::join!(audius_fut, itunes_fut, yt_direct_fut);
    if audius_res.is_none() && itunes_res.is_none() && yt_direct.is_none() {
        return Err(SonoraError::ProviderUnavailable(
            "Global music providers are unreachable. Check your internet connection.".into(),
        ));
    }

    let mut combined = Vec::new();

    // Upgrade the top mainstream catalog matches with embed-verified YouTube full playback
    if let Some(mut catalog_tracks) = itunes_res {
        // Resolve official YouTube video IDs concurrently for the top 3 mainstream catalog tracks
        let top_count = catalog_tracks.len().min(3);
        let mut resolve_futs = Vec::with_capacity(top_count);
        for item in catalog_tracks.iter().take(top_count) {
            let lookup_q = format!("{} {} official audio", item.title, item.artist_name);
            resolve_futs.push(async move {
                resolve_youtube_video_candidates(&lookup_q, None, 3)
                    .await
                    .ok()
                    .flatten()
            });
        }
        let resolved_matches = futures_util::future::join_all(resolve_futs).await;
        for (idx, maybe_yt) in resolved_matches.into_iter().enumerate() {
            if let (Some(track), Some(yt)) = (catalog_tracks.get_mut(idx), maybe_yt) {
                track.provider_id = "youtube".into();
                track.provider_name = "YouTube Official".into();
                track.duration_ms = track.full_duration_ms;
                track.stream_url = format!("youtube://{}", yt.video_id);
                track.youtube_video_id = Some(yt.video_id);
                track.youtube_candidates = yt.candidates;
                track.is_preview = false;
            }
        }

        // Put upgraded full-song mainstream hits first, followed by Audius free full tracks,
        // and any remaining catalog tracks (which resolve YouTube on-demand when clicked or label clearly if preview-only).
        let (upgraded, remaining): (Vec<_>, Vec<_>) =
            catalog_tracks.into_iter().partition(|t| !t.is_preview);
        combined.extend(upgraded);
        if let Some(full_audius) = audius_res {
            combined.extend(full_audius);
        }
        combined.extend(remaining);
    } else {
        if let Some(yt) = yt_direct {
            combined.push(OnlineTrackRecord {
                id: format!("youtube:{}", yt.video_id),
                provider_id: "youtube".into(),
                provider_name: "YouTube Official".into(),
                title: yt.title,
                artist_name: yt.channel_title,
                album_title: "YouTube Official Video".into(),
                duration_ms: 0,
                full_duration_ms: 0,
                artwork_url: Some(yt.thumbnail_url),
                stream_url: format!("youtube://{}", yt.video_id),
                preview_url: None,
                youtube_video_id: Some(yt.video_id),
                youtube_candidates: yt.candidates,
                genre: None,
                is_preview: false,
                downloadable: false,
            });
        }
        if let Some(full_audius) = audius_res {
            combined.extend(full_audius);
        }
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
    fn parses_audius_jamendo_itunes_and_youtube_ids() {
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
        assert_eq!(audius[0].full_duration_ms, 164_000);

        let jamendo_json = serde_json::json!({
            "results": [{
                "id": "1884921",
                "name": "Neon Horizon",
                "artist_name": "Synthwave Collective",
                "album_name": "Night Drive",
                "duration": 218,
                "audio": "https://prod-1.storage.jamendo.com/track.mp3",
                "image": "https://usercontent.jamendo.com/cover.jpg",
                "audiodownload_allowed": true
            }]
        });
        let jamendo = parse_jamendo_tracks_json(&jamendo_json);
        assert_eq!(jamendo.len(), 1);
        assert_eq!(jamendo[0].provider_id, "jamendo");
        assert!(!jamendo[0].is_preview);
        assert_eq!(jamendo[0].full_duration_ms, 218_000);

        let itunes_json = serde_json::json!({
            "results": [{
                "trackId": 617154366,
                "trackName": "Get Lucky",
                "artistName": "Daft Punk",
                "collectionName": "Random Access Memories",
                "trackTimeMillis": 369629,
                "artworkUrl100": "https://is1-ssl.mzstatic.com/100x100bb.jpg",
                "previewUrl": "https://audio-ssl.itunes.apple.com/preview.m4a",
                "primaryGenreName": "Pop"
            }]
        });
        let itunes = parse_itunes_tracks_json(&itunes_json);
        assert_eq!(itunes.len(), 1);
        assert!(itunes[0].is_preview);
        assert_eq!(itunes[0].full_duration_ms, 369_629);
        assert_eq!(itunes[0].preview_url.as_deref(), Some("https://audio-ssl.itunes.apple.com/preview.m4a"));

        let sample_yt = r#"{"videoRenderer":{"videoId":"5NV6Rdv1a3I"}} {"videoId":"5NV6Rdv1a3I"} {"videoId":"h5EofwRzit0"}"#;
        let ids = extract_youtube_video_ids(sample_yt, 5);
        assert_eq!(ids, vec!["5NV6Rdv1a3I".to_string(), "h5EofwRzit0".to_string()]);
    }

    #[test]
    fn cleans_lyrics_metadata_scores_candidates_and_persists_external_lrc() {
        assert_eq!(
            clean_lyrics_title("Get Lucky (feat. Pharrell Williams) (30s Preview)"),
            "Get Lucky"
        );
        assert_eq!(
            clean_lyrics_title("Blinding Lights [Official Audio] feat. Someone"),
            "Blinding Lights"
        );
        assert_eq!(
            clean_lyrics_artist("Daft Punk, Pharrell Williams & Nile Rodgers"),
            "Daft Punk"
        );
        assert_eq!(clean_lyrics_artist("The Weeknd - Topic"), "The Weeknd");

        let exact_synced = LrclibResponse {
            track_name: Some("Get Lucky".into()),
            artist_name: Some("Daft Punk".into()),
            duration: Some(369.0),
            instrumental: Some(false),
            plain_lyrics: Some("Like the legend of the phoenix".into()),
            synced_lyrics: Some("[00:10.00]Like the legend of the phoenix".into()),
        };
        let wrong_plain = LrclibResponse {
            track_name: Some("Get Lucky Remix".into()),
            artist_name: Some("Cover Band".into()),
            duration: Some(180.0),
            instrumental: Some(false),
            plain_lyrics: Some("Cover".into()),
            synced_lyrics: None,
        };
        assert!(
            score_lrclib_candidate(&exact_synced, "Get Lucky", "Daft Punk", 370)
                > score_lrclib_candidate(&wrong_plain, "Get Lucky", "Daft Punk", 370)
        );

        let db = Database::open_in_memory().unwrap();
        let saved = save_custom_lyrics(
            &db,
            "youtube:5NV6Rdv1a3I",
            "[00:05.00]Like the legend of the phoenix\n[00:10.50]All ends with beginnings",
            "lrc_import",
        )
        .unwrap();
        assert!(saved.is_synced);
        let loaded = db.get_lyrics("youtube:5NV6Rdv1a3I").unwrap().unwrap();
        assert_eq!(loaded.source, "lrc_import");
        assert!(loaded.synced_lrc.unwrap().contains("phoenix"));
    }
}
