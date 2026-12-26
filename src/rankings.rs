use serde::Deserialize;

use crate::tracker::FaceView;

#[derive(Clone)]
pub struct RankRow {
    pub place: String,
    pub name: String,
    pub score: String,
    pub avatar: String,
    pub frame: String,
    pub initial: String,
}

#[derive(Clone)]
pub struct RankDay {
    pub number: u8,
    pub weekday: &'static str,
    pub rows: Vec<RankRow>,
}

#[derive(Clone)]
pub struct RankBoard {
    pub days: Vec<RankDay>,
    pub week: Vec<RankRow>,
    pub shown_day: u8,
}

#[derive(Deserialize)]
struct RankFile {
    days: Option<std::collections::BTreeMap<String, Vec<RankEntry>>>,
    week: Option<Vec<RankEntry>>,
}

#[derive(Deserialize)]
struct RankEntry {
    name: Option<String>,
    score: Option<String>,
}

const WEEKDAYS: [&str; 6] = [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
];

pub fn board(today_number: u8, faces: &[FaceView]) -> RankBoard {
    let file = load_file();
    let days = (1..=6)
        .map(|number| {
            let entries = file
                .days
                .as_ref()
                .and_then(|days| days.get(&number.to_string()))
                .map(Vec::as_slice)
                .unwrap_or(&[]);
            RankDay {
                number,
                weekday: WEEKDAYS[(number - 1) as usize],
                rows: rows(entries, faces),
            }
        })
        .collect();
    RankBoard {
        days,
        week: rows(file.week.as_deref().unwrap_or(&[]), faces),
        shown_day: if (1..=6).contains(&today_number) {
            today_number
        } else {
            6
        },
    }
}

fn load_file() -> RankFile {
    let path = std::path::Path::new("data/duel-rankings.json");
    let Ok(text) = std::fs::read_to_string(path) else {
        tracing::warn!("duel rankings file is missing");
        return RankFile {
            days: None,
            week: None,
        };
    };
    serde_json::from_str(&text).unwrap_or_else(|err| {
        tracing::warn!("duel rankings file could not be read: {err}");
        RankFile {
            days: None,
            week: None,
        }
    })
}

fn rows(entries: &[RankEntry], faces: &[FaceView]) -> Vec<RankRow> {
    entries
        .iter()
        .filter_map(|entry| {
            let name = entry.name.as_deref().unwrap_or("").trim();
            if name.is_empty() {
                return None;
            }
            let score = entry.score.as_deref().unwrap_or("").trim();
            let face = face_for(name, faces);
            Some((name.to_string(), score.to_string(), face))
        })
        .take(20)
        .enumerate()
        .map(|(index, (name, score, face))| RankRow {
            place: (index + 1).to_string(),
            initial: face
                .as_ref()
                .map(|face| face.initial.clone())
                .unwrap_or_else(|| {
                    name.chars()
                        .next()
                        .map(|letter| letter.to_uppercase().to_string())
                        .unwrap_or_else(|| "?".to_string())
                }),
            avatar: face
                .as_ref()
                .map(|face| face.avatar.clone())
                .unwrap_or_default(),
            frame: face
                .as_ref()
                .map(|face| face.frame.clone())
                .unwrap_or_default(),
            name,
            score: if score.is_empty() {
                "—".to_string()
            } else {
                score.to_string()
            },
        })
        .collect()
}

fn face_for(name: &str, faces: &[FaceView]) -> Option<FaceView> {
    let key = name.trim().to_lowercase();
    faces
        .iter()
        .find(|face| face.keys.iter().any(|candidate| candidate == &key))
        .cloned()
}
