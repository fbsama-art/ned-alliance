use std::{
    sync::{Mutex, OnceLock},
    time::{Duration, Instant},
};

use chrono::{TimeZone, Utc};
use serde::Deserialize;

const API: &str = "https://api.lastasylumtracker.com";
const GIFT_PAGE: &str =
    "https://lastasylumtracker.com/blog/active-gift-codes-and-how-to-redeem-ios-android";
const USER_AGENT: &str = "Mozilla/5.0 (compatible; NED-Alliance-Guide/1.0)";
const CACHE_FOR: Duration = Duration::from_secs(10 * 60);
const GIFT_CACHE_FOR: Duration = Duration::from_secs(30 * 60);

#[derive(Clone)]
pub struct AllianceCard {
    pub leader: String,
    pub power: String,
    pub members: String,
    pub note: String,
}

#[derive(Clone)]
pub struct HeroView {
    pub name: String,
    pub level: String,
    pub image: String,
    pub initial: String,
}

#[derive(Clone)]
pub struct SquadView {
    pub label: String,
    pub power: String,
    pub soldiers: String,
    pub heroes: Vec<HeroView>,
    pub seen: String,
}

#[derive(Clone)]
pub struct MemberView {
    pub name: String,
    pub rank: String,
    pub sanctuary: String,
    pub power: String,
    pub kills: String,
    pub squads: Vec<SquadView>,
    pub search: String,
}

#[derive(Clone)]
pub struct GiftCodeView {
    pub code: String,
    pub note: String,
}

#[derive(Clone)]
pub struct GiftList {
    pub live: bool,
    pub lede: String,
    pub codes: Vec<GiftCodeView>,
}

#[derive(Clone)]
pub struct Roster {
    pub live: bool,
    pub leader: String,
    pub power: String,
    pub members: String,
    pub note: String,
    pub rows: Vec<MemberView>,
}

#[derive(Deserialize)]
struct AllianceResponse {
    leader_name: Option<String>,
    power: Option<u64>,
    member_count: Option<u64>,
    capacity: Option<u64>,
    updated_at: Option<f64>,
    members: Option<Vec<MemberResponse>>,
}

#[derive(Deserialize)]
struct MemberResponse {
    uid: Option<u64>,
    name: Option<String>,
    nick_name: Option<String>,
    rank_label: Option<String>,
    lv: Option<u64>,
    power: Option<u64>,
    kills: Option<u64>,
}

#[derive(Deserialize)]
struct PlayerResponse {
    kills: Option<u64>,
    squads: Option<Vec<SquadResponse>>,
}

#[derive(Deserialize)]
struct SquadResponse {
    squad: Option<u64>,
    power: Option<u64>,
    soldiers: Option<u64>,
    seen_at: Option<f64>,
    heroes: Option<Vec<HeroResponse>>,
}

#[derive(Deserialize)]
struct HeroResponse {
    id: Option<u64>,
    name: Option<String>,
    lv: Option<u64>,
}

struct Cache {
    stored_at: Instant,
    roster: Roster,
}

struct GiftCache {
    stored_at: Instant,
    list: GiftList,
}

static CACHE: OnceLock<Mutex<Option<Cache>>> = OnceLock::new();
static GIFT_CACHE: OnceLock<Mutex<Option<GiftCache>>> = OnceLock::new();

pub fn alliance_card() -> AllianceCard {
    let cache = CACHE.get_or_init(|| Mutex::new(None));
    if let Ok(guard) = cache.lock() {
        if let Some(hit) = guard.as_ref() {
            if hit.stored_at.elapsed() < CACHE_FOR {
                return AllianceCard {
                    leader: hit.roster.leader.clone(),
                    power: hit.roster.power.clone(),
                    members: hit.roster.members.clone(),
                    note: alliance_note(&hit.roster),
                };
            }
        }
    }

    match load_alliance_card() {
        Ok(card) => card,
        Err(err) => {
            tracing::warn!("tracker alliance unavailable: {err}");
            let fallback = fallback_roster();
            AllianceCard {
                leader: fallback.leader,
                power: fallback.power,
                members: fallback.members,
                note: fallback.note,
            }
        }
    }
}

fn alliance_note(roster: &Roster) -> String {
    if roster.live {
        roster
            .note
            .replace(" Squad lines come from each player profile and can be older.", "")
    } else {
        roster.note.clone()
    }
}

fn load_alliance_card() -> Result<AllianceCard, String> {
    let key = std::env::var("LAP_API_KEY").map_err(|_| "LAP_API_KEY is not set".to_string())?;
    if key.trim().is_empty() {
        return Err("LAP_API_KEY is empty".to_string());
    }
    let client = reqwest::blocking::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|err| err.to_string())?;
    let alliance: AllianceResponse = get_json(&client, &key, "/v1/alliances/315/NED")?;
    let note = match alliance.updated_at.and_then(format_utc) {
        Some(when) => format!(
            "Tracker copy of the alliance card, updated {when}. This is the stored reading, not a live lookup."
        ),
        None => "Tracker copy of the alliance card. This is the stored reading, not a live lookup.".to_string(),
    };
    Ok(AllianceCard {
        leader: alliance
            .leader_name
            .unwrap_or_else(|| "IKS-HdeN".to_string()),
        power: format_number(alliance.power.unwrap_or(0)),
        members: format!(
            "{} / {}",
            alliance.member_count.unwrap_or(0),
            alliance.capacity.unwrap_or(100)
        ),
        note,
    })
}

pub fn gift_codes() -> GiftList {
    let cache = GIFT_CACHE.get_or_init(|| Mutex::new(None));
    if let Ok(guard) = cache.lock() {
        if let Some(hit) = guard.as_ref() {
            if hit.stored_at.elapsed() < GIFT_CACHE_FOR {
                return hit.list.clone();
            }
        }
    }

    let list = load_gift_codes().unwrap_or_else(|err| {
        tracing::warn!("gift code page unavailable: {err}");
        fallback_gift_codes()
    });

    if list.live {
        if let Ok(mut guard) = cache.lock() {
            *guard = Some(GiftCache {
                stored_at: Instant::now(),
                list: list.clone(),
            });
        }
    }
    list
}

fn fallback_gift_codes() -> GiftList {
    GiftList {
        live: false,
        lede: "The tracker gift-code page could not be read. These are the codes collected on 24 December 2026. Validity is not guaranteed. Test each code in game.".to_string(),
        codes: vec![
            gift("2026LAPGP", "500 Diamonds, reported valid until 31 December 2026"),
            gift("LAPSRDEC12", "Listed as new on 14 December"),
            gift("LAPGSTAR26", "300 Diamonds"),
            gift("K7N6X9Q2", "200 Diamonds"),
            gift("GSTAR777", "Reward listings vary"),
            gift("LAKIND26", "200 Diamonds"),
            gift("LAW2CAFE", "200 Diamonds"),
            gift("LADCEX1223", "100 Diamonds"),
        ],
    }
}

fn gift(code: &str, note: &str) -> GiftCodeView {
    GiftCodeView {
        code: code.to_string(),
        note: note.to_string(),
    }
}

fn load_gift_codes() -> Result<GiftList, String> {
    let client = reqwest::blocking::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|err| err.to_string())?;
    let response = client
        .get(GIFT_PAGE)
        .header("Accept", "text/html")
        .send()
        .map_err(|err| err.to_string())?;
    if !response.status().is_success() {
        return Err(format!("gift page returned {}", response.status()));
    }
    let html = response.text().map_err(|err| err.to_string())?;
    parse_gift_page(&html)
}

fn parse_gift_page(html: &str) -> Result<GiftList, String> {
    let checked = html
        .split("datetime=\"")
        .nth(1)
        .and_then(|rest| rest.split('"').next())
        .and_then(format_checked)
        .unwrap_or_else(|| "an unknown time".to_string());

    let mut codes = Vec::new();
    for item in html.split("class=\"gc-item\"").skip(1) {
        let block = item.split("</li>").next().unwrap_or(item);
        let Some(code) = block
            .split("class=\"gc-code\"")
            .nth(1)
            .and_then(|rest| rest.split('>').nth(1))
            .and_then(|rest| rest.split('<').next())
            .map(str::trim)
            .filter(|code| !code.is_empty())
        else {
            continue;
        };
        let note = if block.contains("gc-new") {
            "Marked new on the tracker list. The tracker lists it as working."
        } else {
            "Listed as working by Last Asylum Tracker."
        };
        codes.push(GiftCodeView {
            code: code.to_string(),
            note: note.to_string(),
        });
    }

    if codes.is_empty() {
        return Err("gift page had no working codes".to_string());
    }

    Ok(GiftList {
        live: true,
        lede: format!(
            "Working codes from the Last Asylum Tracker, checked {checked}. The tracker rechecks codes in game about every 6 hours. Rewards are not listed on that page. Test each code in game."
        ),
        codes,
    })
}

fn format_checked(value: &str) -> Option<String> {
    chrono::DateTime::parse_from_rfc3339(value)
        .ok()
        .map(|when| when.with_timezone(&Utc).format("%d %B %Y, %H:%M UTC").to_string())
}

pub fn roster() -> Roster {
    let cache = CACHE.get_or_init(|| Mutex::new(None));
    if let Ok(guard) = cache.lock() {
        if let Some(hit) = guard.as_ref() {
            if hit.stored_at.elapsed() < CACHE_FOR {
                return hit.roster.clone();
            }
        }
    }

    let roster = load_roster().unwrap_or_else(|err| {
        tracing::warn!("tracker roster unavailable: {err}");
        fallback_roster()
    });

    if let Ok(mut guard) = cache.lock() {
        *guard = Some(Cache {
            stored_at: Instant::now(),
            roster: roster.clone(),
        });
    }
    roster
}

fn fallback_roster() -> Roster {
    Roster {
        live: false,
        leader: "IKS-HdeN".to_string(),
        power: "3,911,802,018".to_string(),
        members: "93 / 100".to_string(),
        note: "Power and members are the figures recorded on 24 December 2026. They are not a live reading.".to_string(),
        rows: Vec::new(),
    }
}

fn load_roster() -> Result<Roster, String> {
    let key = std::env::var("LAP_API_KEY").map_err(|_| "LAP_API_KEY is not set".to_string())?;
    if key.trim().is_empty() {
        return Err("LAP_API_KEY is empty".to_string());
    }

    let client = reqwest::blocking::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|err| err.to_string())?;

    let alliance: AllianceResponse = get_json(&client, &key, "/v1/alliances/315/NED")?;
    let mut rows = Vec::new();
    for member in alliance.members.unwrap_or_default() {
        let name = member
            .name
            .or(member.nick_name)
            .unwrap_or_else(|| "Unknown".to_string());
        let rank = member
            .rank_label
            .filter(|value| !value.is_empty())
            .unwrap_or_else(|| "—".to_string());
        let sanctuary = member
            .lv
            .map(|value| value.to_string())
            .unwrap_or_else(|| "—".to_string());
        let power_value = member.power.unwrap_or(0);
        let mut kills = member.kills;
        let mut squads = Vec::new();

        if let Some(uid) = member.uid {
            match get_json::<PlayerResponse>(&client, &key, &format!("/v1/players/{uid}")) {
                Ok(player) => {
                    if player.kills.is_some() {
                        kills = player.kills;
                    }
                    squads = player
                        .squads
                        .unwrap_or_default()
                        .into_iter()
                        .map(squad_view)
                        .collect();
                }
                Err(err) => tracing::warn!("tracker profile {uid} unavailable: {err}"),
            }
        }

        let search = format!("{name} {rank} {sanctuary}").to_lowercase();
        rows.push(MemberView {
            name,
            rank,
            sanctuary,
            power: format_number(power_value),
            kills: kills
                .map(format_number)
                .unwrap_or_else(|| "—".to_string()),
            squads,
            search,
        });
    }

    rows.sort_by(|left, right| {
        rank_order(&left.rank)
            .cmp(&rank_order(&right.rank))
            .then_with(|| parse_number(&right.power).cmp(&parse_number(&left.power)))
    });

    let leader = alliance
        .leader_name
        .unwrap_or_else(|| "IKS-HdeN".to_string());
    let power = format_number(alliance.power.unwrap_or(0));
    let members = format!(
        "{} / {}",
        alliance.member_count.unwrap_or(rows.len() as u64),
        alliance.capacity.unwrap_or(100)
    );
    let note = match alliance.updated_at.and_then(format_utc) {
        Some(when) => format!(
            "Tracker copy of the alliance card, updated {when}. This is the stored reading, not a live lookup. Squad lines come from each player profile and can be older."
        ),
        None => "Tracker copy of the alliance card. This is the stored reading, not a live lookup.".to_string(),
    };

    Ok(Roster {
        live: true,
        leader,
        power,
        members,
        note,
        rows,
    })
}

fn squad_view(squad: SquadResponse) -> SquadView {
    let heroes = squad
        .heroes
        .unwrap_or_default()
        .into_iter()
        .map(hero_view)
        .collect::<Vec<_>>();
    SquadView {
        label: format!("Squad {}", squad.squad.unwrap_or(0)),
        power: squad
            .power
            .map(format_number)
            .unwrap_or_else(|| "—".to_string()),
        soldiers: squad
            .soldiers
            .map(format_number)
            .unwrap_or_else(|| "—".to_string()),
        heroes,
        seen: squad
            .seen_at
            .and_then(format_utc)
            .unwrap_or_else(|| "date unknown".to_string()),
    }
}

fn hero_view(hero: HeroResponse) -> HeroView {
    let name = hero.name.unwrap_or_else(|| "Hero".to_string());
    let initial = name
        .chars()
        .next()
        .map(|ch| ch.to_uppercase().to_string())
        .unwrap_or_else(|| "?".to_string());
    HeroView {
        image: hero_image(hero.id),
        level: hero
            .lv
            .map(|level| level.to_string())
            .unwrap_or_else(|| "—".to_string()),
        initial,
        name,
    }
}

fn hero_image(id: Option<u64>) -> String {
    let Some(id) = id else {
        return String::new();
    };
    let path = format!("static/heroes/{id}.png");
    if std::path::Path::new(&path).is_file() {
        format!("/static/heroes/{id}.png")
    } else {
        String::new()
    }
}

fn get_json<T: for<'de> Deserialize<'de>>(
    client: &reqwest::blocking::Client,
    key: &str,
    path: &str,
) -> Result<T, String> {
    let response = client
        .get(format!("{API}{path}"))
        .header("Authorization", format!("Bearer {key}"))
        .header("Accept", "application/json")
        .send()
        .map_err(|err| err.to_string())?;
    let status = response.status();
    if !status.is_success() {
        return Err(format!("{path} returned {status}"));
    }
    response.json::<T>().map_err(|err| err.to_string())
}

fn rank_order(rank: &str) -> u8 {
    match rank {
        "R5" => 0,
        "R4" => 1,
        "R3" => 2,
        "R2" => 3,
        "R1" => 4,
        _ => 5,
    }
}

fn format_number(value: u64) -> String {
    let digits = value.to_string();
    let mut out = String::new();
    for (index, ch) in digits.chars().enumerate() {
        if index > 0 && (digits.len() - index) % 3 == 0 {
            out.push(',');
        }
        out.push(ch);
    }
    out
}

fn parse_number(value: &str) -> u64 {
    value.chars().filter(|ch| ch.is_ascii_digit()).collect::<String>().parse().unwrap_or(0)
}

fn format_utc(timestamp: f64) -> Option<String> {
    let seconds = timestamp.trunc() as i64;
    Utc.timestamp_opt(seconds, 0)
        .single()
        .map(|when| when.format("%d %B %Y, %H:%M UTC").to_string())
}
