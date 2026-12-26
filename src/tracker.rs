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
    pub stars: String,
    pub quality: String,
    pub awaken: String,
    pub tier: String,
}

#[derive(Clone)]
pub struct TroopView {
    pub tier: String,
    pub count: String,
    pub image: String,
}

#[derive(Clone)]
pub struct TopHeroView {
    pub hero: HeroView,
    pub detail: String,
}

#[derive(Clone)]
pub struct SquadView {
    pub number: String,
    pub label: String,
    pub power: String,
    pub troop_text: String,
    pub troop_pct: String,
    pub has_load: bool,
    pub troops: Vec<TroopView>,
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
    pub avatar: String,
    pub frame: String,
    pub initial: String,
    pub squads: Vec<SquadView>,
    pub has_top_hero: bool,
    pub top_hero: TopHeroView,
    pub search: String,
}

#[derive(Clone)]
pub struct GiftCodeView {
    pub code: String,
    pub note: String,
    pub is_new: bool,
}

#[derive(Clone)]
pub struct GiftList {
    pub live: bool,
    pub lede: String,
    pub codes: Vec<GiftCodeView>,
}

#[derive(Clone)]
pub struct FaceView {
    pub name: String,
    pub keys: Vec<String>,
    pub avatar: String,
    pub frame: String,
    pub initial: String,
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
    avatar_url: Option<String>,
    frame_url: Option<String>,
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
    soldier_load: Option<u64>,
    seen_at: Option<f64>,
    heroes: Option<Vec<HeroResponse>>,
    troops: Option<Vec<TroopResponse>>,
}

#[derive(Deserialize)]
struct TroopResponse {
    tier: Option<u64>,
    n: Option<u64>,
}

#[derive(Deserialize)]
struct HeroResponse {
    id: Option<u64>,
    name: Option<String>,
    lv: Option<u64>,
    star: Option<u64>,
    q: Option<u64>,
    awaken: Option<u64>,
    tier: Option<u64>,
}

struct Cache {
    stored_at: Instant,
    roster: Roster,
}

struct GiftCache {
    stored_at: Instant,
    list: GiftList,
}

struct FaceCache {
    stored_at: Instant,
    faces: Vec<FaceView>,
}

static CACHE: OnceLock<Mutex<Option<Cache>>> = OnceLock::new();
static GIFT_CACHE: OnceLock<Mutex<Option<GiftCache>>> = OnceLock::new();
static FACE_CACHE: OnceLock<Mutex<Option<FaceCache>>> = OnceLock::new();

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
        is_new: false,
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
        let is_new = block.contains("gc-new");
        codes.push(GiftCodeView {
            code: code.to_string(),
            note: "Listed as working by Last Asylum Tracker.".to_string(),
            is_new,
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

pub fn faces() -> Vec<FaceView> {
    let cache = FACE_CACHE.get_or_init(|| Mutex::new(None));
    if let Ok(guard) = cache.lock() {
        if let Some(hit) = guard.as_ref() {
            if hit.stored_at.elapsed() < CACHE_FOR {
                return hit.faces.clone();
            }
        }
    }

    let faces = load_faces().unwrap_or_else(|err| {
        tracing::warn!("tracker faces unavailable: {err}");
        Vec::new()
    });

    if let Ok(mut guard) = cache.lock() {
        *guard = Some(FaceCache {
            stored_at: Instant::now(),
            faces: faces.clone(),
        });
    }
    faces
}

fn load_faces() -> Result<Vec<FaceView>, String> {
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
    let mut faces = Vec::new();
    for member in alliance.members.unwrap_or_default() {
        let name = member
            .name
            .clone()
            .or(member.nick_name.clone())
            .unwrap_or_else(|| "Unknown".to_string());
        let mut keys = Vec::new();
        for value in [member.name, member.nick_name].into_iter().flatten() {
            let key = value.trim().to_lowercase();
            if !key.is_empty() && !keys.contains(&key) {
                keys.push(key);
            }
        }
        let initial = name
            .chars()
            .next()
            .map(|letter| letter.to_uppercase().to_string())
            .unwrap_or_else(|| "?".to_string());
        faces.push(FaceView {
            name,
            keys,
            avatar: tracker_image(member.avatar_url),
            frame: tracker_image(member.frame_url),
            initial,
        });
    }
    Ok(faces)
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
        let mut top_hero_view = empty_top_hero();

        if let Some(uid) = member.uid {
            match get_json::<PlayerResponse>(&client, &key, &format!("/v1/players/{uid}")) {
                Ok(player) => {
                    if player.kills.is_some() {
                        kills = player.kills;
                    }
                    let mut recorded = player.squads.unwrap_or_default();
                    recorded.sort_by_key(|squad| squad.squad.unwrap_or(0));
                    let top = top_hero(&recorded);
                    squads = recorded.into_iter().map(squad_view).collect();
                    top_hero_view = top;
                }
                Err(err) => tracing::warn!("tracker profile {uid} unavailable: {err}"),
            }
        }

        let search = format!("{name} {rank} {sanctuary}").to_lowercase();
        let initial = name
            .chars()
            .next()
            .map(|letter| letter.to_uppercase().to_string())
            .unwrap_or_else(|| "?".to_string());
        rows.push(MemberView {
            name,
            rank,
            sanctuary,
            power: format_number(power_value),
            kills: kills
                .map(format_number)
                .unwrap_or_else(|| "—".to_string()),
            avatar: tracker_image(member.avatar_url),
            frame: tracker_image(member.frame_url),
            initial,
            has_top_hero: top_hero_view.is_some(),
            top_hero: top_hero_view.unwrap_or_else(empty_top_hero_view),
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
    let soldiers = squad.soldiers.unwrap_or(0);
    let load = squad.soldier_load.unwrap_or(0);
    let troop_text = if load > 0 {
        format!("{} / {}", format_number(soldiers), format_number(load))
    } else if squad.soldiers.is_some() {
        format_number(soldiers)
    } else {
        "—".to_string()
    };
    let troop_pct = if load > 0 {
        let pct = ((soldiers as f64 / load as f64) * 100.0).round() as u64;
        pct.clamp(4, 100).to_string()
    } else {
        "0".to_string()
    };
    let mut troops = squad
        .troops
        .unwrap_or_default()
        .into_iter()
        .filter_map(troop_view)
        .collect::<Vec<_>>();
    troops.sort_by(|left, right| right.tier.cmp(&left.tier));
    let number = squad.squad.unwrap_or(0);
    SquadView {
        number: number.to_string(),
        label: format!("Squad {number}"),
        power: squad
            .power
            .map(compact_power)
            .unwrap_or_else(|| "—".to_string()),
        troop_text,
        troop_pct,
        has_load: load > 0,
        troops,
        heroes,
        seen: squad
            .seen_at
            .and_then(format_utc)
            .unwrap_or_else(|| "date unknown".to_string()),
    }
}

fn troop_view(troop: TroopResponse) -> Option<TroopView> {
    let tier = troop.tier.filter(|tier| (1..=10).contains(tier))?;
    let count = troop.n.filter(|count| *count > 0)?;
    Some(TroopView {
        tier: tier.to_string(),
        count: format_number(count),
        image: format!("/static/troops/t{tier}.png"),
    })
}

fn hero_view(hero: HeroResponse) -> HeroView {
    let name = hero.name.unwrap_or_else(|| "Hero".to_string());
    let initial = name
        .chars()
        .next()
        .map(|ch| ch.to_uppercase().to_string())
        .unwrap_or_else(|| "?".to_string());
    let stars = hero.star.unwrap_or(0) / 5;
    let quality = match hero.q.unwrap_or(0) {
        q if q >= 5 => "q5",
        4 => "q4",
        3 => "q3",
        _ => "",
    };
    HeroView {
        image: hero_image(hero.id),
        level: hero
            .lv
            .map(|level| level.to_string())
            .unwrap_or_else(|| "—".to_string()),
        stars: if stars > 0 {
            stars.to_string()
        } else {
            String::new()
        },
        quality: quality.to_string(),
        awaken: hero
            .awaken
            .filter(|value| *value > 0)
            .map(|value| value.to_string())
            .unwrap_or_default(),
        tier: hero
            .tier
            .filter(|value| *value > 0)
            .map(|value| value.to_string())
            .unwrap_or_default(),
        initial,
        name,
    }
}

fn top_hero(squads: &[SquadResponse]) -> Option<TopHeroView> {
    let mut best: Option<(&HeroResponse, u64, u64)> = None;
    for squad in squads {
        let number = squad.squad.unwrap_or(0);
        for hero in squad.heroes.as_deref().unwrap_or(&[]) {
            let rank = hero_rank(hero);
            if best.map(|(_, _, best_rank)| rank > best_rank).unwrap_or(true) {
                best = Some((hero, number, rank));
            }
        }
    }
    let (hero, squad, _) = best?;
    let view = hero_view(HeroResponse {
        id: hero.id,
        name: hero.name.clone(),
        lv: hero.lv,
        star: hero.star,
        q: hero.q,
        awaken: hero.awaken,
        tier: hero.tier,
    });
    let mut bits = vec![format!("Level {}", view.level)];
    if !view.stars.is_empty() {
        bits.push(format!("{} stars", view.stars));
    }
    if !view.awaken.is_empty() {
        bits.push(format!("Awakening {}", view.awaken));
    }
    if !view.tier.is_empty() {
        bits.push(format!("T{}", view.tier));
    }
    bits.push(format!("in Squad {squad}"));
    Some(TopHeroView {
        detail: bits.join(" · "),
        hero: view,
    })
}

fn hero_rank(hero: &HeroResponse) -> u64 {
    let quality = hero.q.unwrap_or(0);
    let stars = hero.star.unwrap_or(0) / 5;
    let level = hero.lv.unwrap_or(0);
    let awaken = hero.awaken.unwrap_or(0);
    quality * 100_000_000 + stars * 1_000_000 + level * 100 + awaken
}

fn empty_top_hero() -> Option<TopHeroView> {
    None
}

fn empty_top_hero_view() -> TopHeroView {
    TopHeroView {
        hero: HeroView {
            name: String::new(),
            level: String::new(),
            image: String::new(),
            initial: String::new(),
            stars: String::new(),
            quality: String::new(),
            awaken: String::new(),
            tier: String::new(),
        },
        detail: String::new(),
    }
}

fn compact_power(value: u64) -> String {
    let number = value as f64;
    if value >= 1_000_000_000 {
        format!("{:.2}B", number / 1_000_000_000.0)
    } else if value >= 1_000_000 {
        format!("{:.1}M", number / 1_000_000.0)
    } else if value >= 1_000 {
        format!("{:.1}K", number / 1_000.0)
    } else {
        value.to_string()
    }
}

fn tracker_image(url: Option<String>) -> String {
    let Some(url) = url.map(|value| value.trim().to_string()).filter(|value| !value.is_empty()) else {
        return String::new();
    };
    let absolute = if url.starts_with("https://") {
        url
    } else if url.starts_with('/') && !url.starts_with("//") {
        format!("https://lastasylumtracker.com{url}")
    } else {
        return String::new();
    };
    if !allowed_image(&absolute) {
        return String::new();
    }
    format!("/tracker-image?src={}", urlencoding(&absolute))
}

fn allowed_image(url: &str) -> bool {
    url.starts_with("https://lastasylumtracker.com/static/")
        || url.starts_with("https://phs-image.globallap.com/")
}

fn urlencoding(value: &str) -> String {
    let mut out = String::new();
    for byte in value.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(byte as char);
            }
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

pub fn fetch_image(url: &str) -> Result<(Vec<u8>, String), String> {
    if !allowed_image(url) {
        return Err("image host is not allowed".to_string());
    }
    let client = reqwest::blocking::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|err| err.to_string())?;
    let response = client
        .get(url)
        .send()
        .map_err(|err| err.to_string())?;
    if !response.status().is_success() {
        return Err(format!("image returned {}", response.status()));
    }
    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("application/octet-stream")
        .to_string();
    if !content_type.starts_with("image/") {
        return Err("response is not an image".to_string());
    }
    let bytes = response.bytes().map_err(|err| err.to_string())?;
    if bytes.len() > 2_000_000 {
        return Err("image is too large".to_string());
    }
    Ok((bytes.to_vec(), content_type))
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
