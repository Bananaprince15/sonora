use std::collections::{HashMap, HashSet};

use rusqlite::params;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::database::{Database, TrackRecord};
use crate::utils::{SonoraError, SonoraResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecommendationMix {
    pub id: String,
    pub title: String,
    pub subtitle: String,
    pub bucket: String,
    pub tracks: Vec<TrackRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HomeRecommendations {
    pub daily_mixes: Vec<RecommendationMix>,
    pub discover_tracks: Vec<TrackRecord>,
    pub frequently_played: Vec<TrackRecord>,
    pub recently_added: Vec<TrackRecord>,
    pub mood_mixes: Vec<RecommendationMix>,
}

/// Generates deterministic, history-driven recommendations from real SQLite listening signals:
/// play counts, skip penalties, likes, genre/artist affinity, and user exclusions.
pub fn generate_recommendations(db: &Database, user_id: &str) -> SonoraResult<HomeRecommendations> {
    let all_tracks = db.list_tracks(user_id, "date_added", false, false, 1500, 0)?;

    // Fetch explicit user exclusions
    let (excluded_tracks, excluded_artists, excluded_genres) = {
        let conn = db.conn()?;
        let mut stmt = conn
            .prepare("SELECT entity_type, entity_id FROM recommendation_exclusions WHERE user_id = ?1")
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        let mut t_set = HashSet::new();
        let mut a_set = HashSet::new();
        let mut g_set = HashSet::new();
        let rows = stmt
            .query_map(params![user_id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            .map_err(|e| SonoraError::Database(e.to_string()))?;
        for pair in rows.flatten() {
            match pair.0.as_str() {
                "track" => { t_set.insert(pair.1); }
                "artist" => { a_set.insert(pair.1); }
                "genre" => { g_set.insert(pair.1.to_lowercase()); }
                _ => {}
            }
        }
        (t_set, a_set, g_set)
    };

    let eligible: Vec<TrackRecord> = all_tracks
        .iter()
        .filter(|t| {
            !t.is_missing
                && !excluded_tracks.contains(&t.id)
                && !t.artist_id.as_ref().is_some_and(|a| excluded_artists.contains(a))
                && !t.genre.as_ref().is_some_and(|g| excluded_genres.contains(&g.to_lowercase()))
        })
        .cloned()
        .collect();

    // Compute affinity weights per genre and per artist
    let mut genre_affinity: HashMap<String, f64> = HashMap::new();
    let mut artist_affinity: HashMap<String, f64> = HashMap::new();

    for t in &eligible {
        let signal = (t.play_count as f64) * 2.0
            + if t.liked { 5.0 } else { 0.0 }
            + (t.rating as f64) * 1.2
            - (t.skip_count as f64) * 1.5;

        if signal > 0.0 {
            if let Some(ref g) = t.genre {
                *genre_affinity.entry(g.clone()).or_default() += signal;
            }
            *artist_affinity.entry(t.artist_name.clone()).or_default() += signal;
        }
    }

    // 1. Frequently Played
    let mut frequently_played = eligible.clone();
    frequently_played.sort_by(|a, b| b.play_count.cmp(&a.play_count).then(b.liked.cmp(&a.liked)));
    frequently_played.retain(|t| t.play_count > 0 || t.liked);
    frequently_played.truncate(12);

    // 2. Recently Added
    let recently_added: Vec<TrackRecord> = eligible.iter().take(12).cloned().collect();

    // 3. Daily Mixes by Top Genres (up to 3 mixes)
    let mut sorted_genres: Vec<(String, f64)> = genre_affinity.iter().map(|(k, v)| (k.clone(), *v)).collect();
    sorted_genres.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));

    let mut daily_mixes = Vec::new();
    for (idx, (genre, _score)) in sorted_genres.iter().take(3).enumerate() {
        let mut tracks: Vec<TrackRecord> = eligible
            .iter()
            .filter(|t| t.genre.as_deref().map(|g| g.eq_ignore_ascii_case(genre)).unwrap_or(false))
            .cloned()
            .collect();
        tracks.sort_by(|a, b| {
            let sa = (a.play_count as f64) + if a.liked { 4.0 } else { 0.0 } - (a.skip_count as f64);
            let sb = (b.play_count as f64) + if b.liked { 4.0 } else { 0.0 } - (b.skip_count as f64);
            sb.partial_cmp(&sa).unwrap_or(std::cmp::Ordering::Equal)
        });
        tracks.truncate(20);
        if !tracks.is_empty() {
            daily_mixes.push(RecommendationMix {
                id: format!("daily-mix-{}", idx + 1),
                title: format!("Daily Mix {}", idx + 1),
                subtitle: format!("Curated around {genre} from your listening history"),
                bucket: format!("daily_mix_{}", idx + 1),
                tracks,
            });
        }
    }

    // 4. Discover / Hidden Gems (unplayed or low-play tracks in preferred genres/artists)
    let mut scored_discover: Vec<(f64, TrackRecord)> = eligible
        .iter()
        .filter(|t| t.play_count <= 1)
        .map(|t| {
            let g_score = t.genre.as_ref().and_then(|g| genre_affinity.get(g)).copied().unwrap_or(0.5);
            let a_score = artist_affinity.get(&t.artist_name).copied().unwrap_or(0.2);
            let penalty = (t.skip_count as f64) * 2.0;
            (g_score * 0.6 + a_score * 0.8 - penalty, t.clone())
        })
        .collect();
    scored_discover.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));
    let discover_tracks: Vec<TrackRecord> = scored_discover.into_iter().take(12).map(|(_, t)| t).collect();

    // Persist top discover recommendations in SQLite
    {
        let conn = db.conn()?;
        let _ = conn.execute(
            "DELETE FROM recommendations WHERE user_id = ?1 AND bucket = 'discover_weekly'",
            params![user_id],
        );
        for (rank, t) in discover_tracks.iter().enumerate() {
            let _ = conn.execute(
                "INSERT INTO recommendations (id, user_id, bucket, entity_type, entity_id, score, reason)
                 VALUES (?1, ?2, 'discover_weekly', 'track', ?3, ?4, ?5)",
                params![
                    Uuid::new_v4().to_string(),
                    user_id,
                    t.id,
                    100.0 - (rank as f64 * 5.0),
                    format!("Matches your affinity for {}", t.genre.as_deref().unwrap_or(&t.artist_name))
                ],
            );
        }
    }

    // 5. Mood Mixes (derived from track mood tags or genre heuristics)
    let mut mood_map: HashMap<String, Vec<TrackRecord>> = HashMap::new();
    for t in &eligible {
        let mood = t.mood.clone().unwrap_or_else(|| {
            let g = t.genre.as_deref().unwrap_or("").to_lowercase();
            if g.contains("jazz") || g.contains("ambient") || g.contains("classical") || g.contains("acoustic") {
                "Focus & Chill".into()
            } else if g.contains("rock") || g.contains("electronic") || g.contains("dance") || g.contains("hip") {
                "High Energy".into()
            } else {
                "Everyday Rotation".into()
            }
        });
        mood_map.entry(mood).or_default().push(t.clone());
    }
    let mood_mixes: Vec<RecommendationMix> = mood_map
        .into_iter()
        .filter(|(_, list)| !list.is_empty())
        .map(|(mood, mut list)| {
            list.truncate(15);
            RecommendationMix {
                id: format!("mood-{}", mood.to_lowercase().replace(' ', "-")),
                title: mood.clone(),
                subtitle: format!("{} tracks from your catalog", list.len()),
                bucket: "mood".into(),
                tracks: list,
            }
        })
        .collect();

    Ok(HomeRecommendations {
        daily_mixes,
        discover_tracks,
        frequently_played,
        recently_added,
        mood_mixes,
    })
}

pub fn add_recommendation_exclusion(
    db: &Database,
    user_id: &str,
    entity_type: &str,
    entity_id: &str,
) -> SonoraResult<()> {
    if !matches!(entity_type, "track" | "artist" | "genre") {
        return Err(SonoraError::Validation("Invalid exclusion type".into()));
    }
    let conn = db.conn()?;
    conn.execute(
        "INSERT OR IGNORE INTO recommendation_exclusions (user_id, entity_type, entity_id)
         VALUES (?1, ?2, ?3)",
        params![user_id, entity_type, entity_id],
    )
    .map_err(|e| SonoraError::Database(e.to_string()))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::{UpsertLocalTrackInput, GUEST_USER_ID};

    #[test]
    fn generates_history_driven_daily_mix_and_respects_exclusions() {
        let db = Database::open_in_memory().unwrap();
        let t1 = db
            .upsert_local_track(&UpsertLocalTrackInput {
                folder_id: None,
                file_path: "/m/1.flac".into(),
                file_size_bytes: 1000,
                file_hash: "h1".into(),
                modified_at: None,
                title: "Blue in Green".into(),
                artist_name: "Bill Evans".into(),
                album_title: "Portrait in Jazz".into(),
                track_number: Some(1),
                disc_number: 1,
                duration_ms: 300_000,
                release_year: Some(1960),
                genre: Some("Jazz".into()),
                sample_rate: Some(44100),
                bit_depth: Some(16),
                bitrate_kbps: None,
                codec: Some("flac".into()),
                replaygain_track_db: None,
                artwork_path: None,
                embedded_lyrics: None,
                synced_lrc: None,
            })
            .unwrap();
        let t2 = db
            .upsert_local_track(&UpsertLocalTrackInput {
                folder_id: None,
                file_path: "/m/2.flac".into(),
                file_size_bytes: 1000,
                file_hash: "h2".into(),
                modified_at: None,
                title: "Waltz for Debby".into(),
                artist_name: "Bill Evans".into(),
                album_title: "Waltz for Debby".into(),
                track_number: Some(2),
                disc_number: 1,
                duration_ms: 280_000,
                release_year: Some(1961),
                genre: Some("Jazz".into()),
                sample_rate: Some(44100),
                bit_depth: Some(16),
                bitrate_kbps: None,
                codec: Some("flac".into()),
                replaygain_track_db: None,
                artwork_path: None,
                embedded_lyrics: None,
                synced_lrc: None,
            })
            .unwrap();

        db.record_play_event(GUEST_USER_ID, &t1, 300_000, true, false).unwrap();
        db.record_play_event(GUEST_USER_ID, &t1, 300_000, true, false).unwrap();

        let recs = generate_recommendations(&db, GUEST_USER_ID).unwrap();
        assert_eq!(recs.daily_mixes.len(), 1);
        assert_eq!(recs.frequently_played[0].id, t1);
        assert!(recs.discover_tracks.iter().any(|t| t.id == t2));

        add_recommendation_exclusion(&db, GUEST_USER_ID, "track", &t2).unwrap();
        let after = generate_recommendations(&db, GUEST_USER_ID).unwrap();
        assert!(!after.discover_tracks.iter().any(|t| t.id == t2));
    }
}
