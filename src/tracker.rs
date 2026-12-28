use std::{
    collections::BTreeMap,
    fs,
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock},
    time::{Duration, Instant},
};

use chrono::{Duration as ChronoDuration, TimeZone, Utc};
use serde::{Deserialize, Serialize};

const API: &str = "https://api.lastasylumtracker.com";
/// Tried in this order. Logs and saved state use these names, never the values.
const KEY_NAMES: [&str; 5] = [
    "LAP_API_KEY",
    "LAP_API_KEY_2",
    "LAP_API_KEY_3",
    "LAP_API_KEY_4",
    "LAP_API_KEY_5",
];
const GIFT_PAGE: &str =
    "https://lastasylumtracker.com/blog/active-gift-codes-and-how-to-redeem-ios-android";
const USER_AGENT: &str = "Mozilla/5.0 (compatible; NED-Alliance-Guide/1.0)";
const CACHE_FOR: Duration = Duration::from_secs(60 * 60);
const GIFT_CACHE_FOR: Duration = Duration::from_secs(30 * 60);
const DEFAULT_ROSTER_CACHE: &str = "data/roster-cache.json";
const DEFAULT_ROSTER_PUBLIC: &str = "data/roster-public.json";
const DEFAULT_QUOTA_STATE: &str = "data/tracker-quota.json";

#[derive(Clone, Serialize, Deserialize)]
pub struct AllianceCard {
    pub leader: String,
    pub power: String,
    pub members: String,
    pub note: String,
}

#[derive(Clone, Serialize, Deserialize)]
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

#[derive(Clone, Serialize, Deserialize)]
pub struct TroopView {
    pub tier: String,
    pub count: String,
    pub image: String,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct TopHeroView {
    pub hero: HeroView,
    pub detail: String,
}

#[derive(Clone, Serialize, Deserialize)]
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

#[derive(Clone, Serialize, Deserialize)]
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
    #[serde(default)]
    pub profile_missing: bool,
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

#[derive(Clone, Serialize, Deserialize)]
pub struct FaceView {
    pub name: String,
    pub keys: Vec<String>,
    pub avatar: String,
    pub frame: String,
    pub initial: String,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Roster {
    pub live: bool,
    pub leader: String,
    pub power: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub card_power: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub missing_power: Vec<String>,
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
    avatar_url: Option<String>,
    frame_url: Option<String>,
}

#[derive(Deserialize)]
struct PlayerResponse {
    lv: Option<u64>,
    power: Option<u64>,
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

struct GiftCache {
    stored_at: Instant,
    list: GiftList,
}

#[derive(Clone, Serialize, Deserialize)]
struct SavedRoster {
    saved_at: i64,
    roster: Roster,
    faces: Vec<FaceView>,
}

#[derive(Clone, Default, Serialize, Deserialize)]
struct QuotaState {
    #[serde(default)]
    keys: BTreeMap<String, KeyQuota>,
}

#[derive(Clone, Serialize, Deserialize)]
struct KeyQuota {
    remaining: u64,
    resets_at: i64,
}

struct ApiKey {
    name: &'static str,
    value: String,
}

struct Memory {
    snapshot: Option<SavedRoster>,
    quota: QuotaState,
    loaded_disk: bool,
    refresh_after_unblock: bool,
}

static MEMORY: OnceLock<Mutex<Memory>> = OnceLock::new();
static REFRESH_LOCK: OnceLock<Mutex<()>> = OnceLock::new();
static GIFT_CACHE: OnceLock<Mutex<Option<GiftCache>>> = OnceLock::new();

fn memory() -> &'static Mutex<Memory> {
    MEMORY.get_or_init(|| {
        Mutex::new(Memory {
            snapshot: None,
            quota: QuotaState::default(),
            loaded_disk: false,
            refresh_after_unblock: false,
        })
    })
}

fn refresh_lock() -> &'static Mutex<()> {
    REFRESH_LOCK.get_or_init(|| Mutex::new(()))
}

pub fn start_refresh_loop() {
    std::thread::spawn(|| loop {
        let wait = refresh_wait();
        std::thread::sleep(wait);
        let _ = roster();
    });
}

fn refresh_wait() -> Duration {
    with_memory(|state| {
        load_disk_locked(state);
        if let Some(until) = all_keys_blocked_until(state) {
            let secs = (until - Utc::now().timestamp()).clamp(1, 60) as u64;
            return Duration::from_secs(secs);
        }
        Duration::from_secs(30)
    })
}

pub fn alliance_card() -> AllianceCard {
    let roster = roster();
    let note = alliance_note(&roster);
    AllianceCard {
        leader: roster.leader,
        power: roster.power,
        members: roster.members,
        note,
    }
}

fn alliance_note(roster: &Roster) -> String {
    if roster.live {
        String::new()
    } else {
        roster.note.clone()
    }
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
    let _ = roster();
    with_memory(|state| {
        load_disk_locked(state);
        state
            .snapshot
            .as_ref()
            .map(|saved| saved.faces.clone())
            .unwrap_or_default()
    })
}

pub fn roster() -> Roster {
    refresh_if_needed();
    with_memory(|state| {
        load_disk_locked(state);
        state
            .snapshot
            .as_ref()
            .map(|saved| apply_displayed_power(saved.roster.clone()))
            .unwrap_or_else(fallback_roster)
    })
}

fn refresh_if_needed() {
    let _guard = refresh_lock().lock().unwrap_or_else(|err| err.into_inner());
    let should_refresh = with_memory(|state| {
        load_disk_locked(state);
        if configured_keys().is_empty() || all_keys_blocked_until(state).is_some() {
            return false;
        }
        if state.snapshot.is_none() {
            return true;
        }
        if state.refresh_after_unblock {
            return true;
        }
        let Some(saved) = state.snapshot.as_ref() else {
            return true;
        };
        let age = Utc::now().timestamp().saturating_sub(saved.saved_at);
        if age < cache_for().as_secs() as i64 {
            return false;
        }
        if let Some(remaining) = known_remaining(state) {
            let needed = 1 + saved.roster.rows.len() as u64;
            if remaining < needed {
                tracing::info!(
                    "tracker refresh skipped: {remaining} requests left, {needed} needed"
                );
                return false;
            }
        }
        true
    });
    if !should_refresh {
        return;
    }

    let previous = with_memory(|state| state.snapshot.clone());
    match load_roster(previous.as_ref().map(|saved| &saved.roster)) {
        Ok((roster, faces)) => {
            let saved = SavedRoster {
                saved_at: Utc::now().timestamp(),
                roster,
                faces,
            };
            persist_snapshot(&saved);
            with_memory(|state| {
                state.snapshot = Some(saved);
                state.refresh_after_unblock = false;
            });
        }
        Err(err) => {
            tracing::warn!("tracker roster unavailable: {err}");
            with_memory(|state| {
                if all_keys_blocked_until(state).is_some() {
                    state.refresh_after_unblock = true;
                }
            });
        }
    }
}

fn fallback_roster() -> Roster {
    Roster {
        live: false,
        leader: "IKS-HdeN".to_string(),
        power: "3,911,802,018".to_string(),
        card_power: String::new(),
        missing_power: Vec::new(),
        members: "93 / 100".to_string(),
        note: "Power and members are the figures recorded on 24 December 2026. They are not a live reading.".to_string(),
        rows: Vec::new(),
    }
}

fn load_roster(previous: Option<&Roster>) -> Result<(Roster, Vec<FaceView>), String> {
    // Keys the tracker refused with 401. They are tried again on the next refresh.
    let mut rejected = Vec::new();
    let client = reqwest::blocking::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|err| err.to_string())?;

    let alliance: AllianceResponse = get_json(&client, &mut rejected, "/v1/alliances/315/NED")?;
    let mut rows = Vec::new();
    let mut faces = Vec::new();
    for member in alliance.members.unwrap_or_default() {
        let raw_name = member.name.clone();
        let nick_name = member.nick_name.clone();
        let name = raw_name
            .clone()
            .or(nick_name.clone())
            .unwrap_or_else(|| "Unknown".to_string());
        let rank = member
            .rank_label
            .filter(|value| !value.is_empty())
            .unwrap_or_else(|| "—".to_string());
        // Power, sanctuary, kills, and squads come only from the player profile.
        let mut sanctuary = "—".to_string();
        let mut power_value = None;
        let mut kills = None;
        let mut squads = Vec::new();
        let mut top_hero_view = empty_top_hero();
        let mut profile_missing = true;
        let previous_row = previous.and_then(|roster| {
            roster.rows.iter().find(|row| row.name.eq_ignore_ascii_case(&name))
        });

        if let Some(uid) = member.uid {
            match get_json::<PlayerResponse>(&client, &mut rejected, &format!("/v1/players/{uid}")) {
                Ok(player) => {
                    profile_missing = false;
                    if let Some(level) = player.lv {
                        sanctuary = level.to_string();
                    }
                    power_value = player.power;
                    kills = player.kills;
                    let mut recorded = player.squads.unwrap_or_default();
                    recorded.sort_by_key(|squad| squad.squad.unwrap_or(0));
                    let top = top_hero(&recorded);
                    squads = recorded.into_iter().map(squad_view).collect();
                    top_hero_view = top;
                }
                // Without a usable key the reading cannot be completed, so the last one stays.
                Err(err) if next_key(&rejected).is_none() => return Err(err),
                Err(err) => tracing::warn!("tracker profile {uid} unavailable: {err}"),
            }
        }

        let mut avatar = tracker_image(member.avatar_url);
        let mut frame = tracker_image(member.frame_url);
        if avatar.is_empty() {
            if let Some(previous_row) = previous_row {
                avatar = previous_row.avatar.clone();
            }
        }
        if frame.is_empty() {
            if let Some(previous_row) = previous_row {
                frame = previous_row.frame.clone();
            }
        }

        let search = format!("{name} {rank} {sanctuary}").to_lowercase();
        let initial = name
            .chars()
            .next()
            .map(|letter| letter.to_uppercase().to_string())
            .unwrap_or_else(|| "?".to_string());
        let mut keys = Vec::new();
        for value in [raw_name, nick_name].into_iter().flatten() {
            let key = value.trim().to_lowercase();
            if !key.is_empty() && !keys.contains(&key) {
                keys.push(key);
            }
        }
        faces.push(FaceView {
            name: name.clone(),
            keys,
            avatar: avatar.clone(),
            frame: frame.clone(),
            initial: initial.clone(),
        });
        rows.push(MemberView {
            name,
            rank,
            sanctuary,
            power: power_value
                .map(format_number)
                .unwrap_or_else(|| "—".to_string()),
            kills: kills
                .map(format_number)
                .unwrap_or_else(|| "—".to_string()),
            avatar,
            frame,
            initial,
            profile_missing,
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
    faces.sort_by(|left, right| left.name.to_lowercase().cmp(&right.name.to_lowercase()));

    let leader = alliance
        .leader_name
        .unwrap_or_else(|| "IKS-HdeN".to_string());
    let card_power = alliance
        .power
        .map(format_number)
        .unwrap_or_default();
    let members = format!(
        "{} / {}",
        alliance.member_count.unwrap_or(rows.len() as u64),
        alliance.capacity.unwrap_or(100)
    );
    let note = profile_note(alliance.updated_at.and_then(format_utc).as_deref());

    Ok((
        apply_displayed_power(Roster {
            live: true,
            leader,
            power: card_power.clone(),
            card_power,
            missing_power: Vec::new(),
            members,
            note,
            rows,
        }),
        faces,
    ))
}

fn profile_note(updated: Option<&str>) -> String {
    let when = updated
        .map(|value| format!(" The alliance card was updated {value}."))
        .unwrap_or_default();
    format!(
        "Member names and ranks come from the alliance card.{when} Power, sanctuary, kills, and squads come from each player profile. A free key still receives the tracker's stored copy. A Pro key is required for a live lookup. This page shows that saved copy, not a live lookup."
    )
}

fn member_power_value(value: &str) -> Option<u64> {
    let text = value.trim();
    if text.is_empty() || text == "—" || text == "-" {
        return None;
    }
    let digits: String = text.chars().filter(|ch| ch.is_ascii_digit()).collect();
    if digits.is_empty() {
        return None;
    }
    digits.parse().ok()
}

fn apply_displayed_power(mut roster: Roster) -> Roster {
    if roster.rows.is_empty() {
        return roster;
    }
    let mut total = 0_u64;
    let mut missing = Vec::new();
    for row in &roster.rows {
        match member_power_value(&row.power) {
            Some(value) => total = total.saturating_add(value),
            None => missing.push(row.name.clone()),
        }
    }
    if roster.card_power.is_empty() {
        roster.card_power = roster.power.clone();
    }
    roster.power = format_number(total);
    if !missing.is_empty() {
        let extra = format!(
            "Missing power for {} was left out of the alliance total.",
            missing.join(", ")
        );
        if !roster.note.contains("was left out of the alliance total") {
            if roster.note.is_empty() {
                roster.note = extra;
            } else {
                roster.note = format!("{} {extra}", roster.note);
            }
        }
    }
    roster.missing_power = missing;
    roster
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
    if url.starts_with("/static/faces/") {
        return url;
    }
    if let Some(src) = url.strip_prefix("/tracker-image?src=") {
        return tracker_image(Some(percent_decode(src)));
    }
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
    if let Some(local) = local_face(&absolute) {
        return local;
    }
    format!("/tracker-image?src={}", urlencoding(&absolute))
}

fn local_face(absolute: &str) -> Option<String> {
    let name = face_file_name(absolute)?;
    let roots = [Path::new("static/faces"), Path::new("public/static/faces")];
    if roots.iter().any(|root| root.join(&name).is_file()) {
        Some(format!("/static/faces/{name}"))
    } else {
        None
    }
}

fn face_file_name(absolute: &str) -> Option<String> {
    let raw = if let Some(rest) = absolute.strip_prefix("https://phs-image.globallap.com/") {
        format!("lap-{rest}")
    } else if let Some(rest) = absolute.strip_prefix("https://lastasylumtracker.com/static/") {
        format!("trk-{}", rest.replace('/', "-"))
    } else {
        return None;
    };
    if raw.is_empty()
        || !raw
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '.' | '_' | '-'))
    {
        return None;
    }
    Some(raw)
}

fn percent_decode(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            let hex = &value[index + 1..index + 3];
            if let Ok(byte) = u8::from_str_radix(hex, 16) {
                out.push(byte);
                index += 3;
                continue;
            }
        }
        out.push(bytes[index]);
        index += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn localize_roster(saved: &mut SavedRoster) {
    for row in &mut saved.roster.rows {
        row.avatar = tracker_image(Some(row.avatar.clone()));
        row.frame = tracker_image(Some(row.frame.clone()));
    }
    for face in &mut saved.faces {
        face.avatar = tracker_image(Some(face.avatar.clone()));
        face.frame = tracker_image(Some(face.frame.clone()));
    }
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
    rejected: &mut Vec<&'static str>,
    path: &str,
) -> Result<T, String> {
    loop {
        let Some(key) = next_key(rejected) else {
            return Err(format!("{path}: no tracker key can be used"));
        };
        let reset = next_quota_reset();
        let response = client
            .get(format!("{}{path}", api_base()))
            .header("Authorization", format!("Bearer {}", key.value))
            .header("Accept", "application/json")
            .send()
            .map_err(|err| err.to_string())?;
        let status = response.status();
        let remaining = if status.as_u16() == 429 {
            Some(0)
        } else {
            remaining_from(response.headers())
        };
        if let Some(remaining) = remaining {
            remember_quota(key.name, remaining, reset);
        }
        match status.as_u16() {
            429 => tracing::info!("{} has no tracker quota left", key.name),
            401 => {
                tracing::warn!("{} was refused by the tracker", key.name);
                rejected.push(key.name);
            }
            _ if status.is_success() => {
                return response.json::<T>().map_err(|err| err.to_string());
            }
            _ => return Err(format!("{path} returned {status}")),
        }
    }
}

fn configured_keys() -> Vec<ApiKey> {
    KEY_NAMES
        .into_iter()
        .filter_map(|name| {
            let value = std::env::var(name).ok()?.trim().to_string();
            (!value.is_empty()).then_some(ApiKey { name, value })
        })
        .collect()
}

fn next_key(rejected: &[&'static str]) -> Option<ApiKey> {
    with_memory(|state| {
        load_disk_locked(state);
        configured_keys()
            .into_iter()
            .find(|key| !rejected.contains(&key.name) && blocked_until(state, key.name).is_none())
    })
}

fn api_base() -> String {
    std::env::var("LAP_API_BASE")
        .ok()
        .map(|value| value.trim().trim_end_matches('/').to_string())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| API.to_string())
}

fn cache_for() -> Duration {
    std::env::var("LAP_CACHE_SECS")
        .ok()
        .and_then(|value| value.parse::<u64>().ok())
        .map(Duration::from_secs)
        .unwrap_or(CACHE_FOR)
}

fn roster_cache_path() -> PathBuf {
    std::env::var("LAP_ROSTER_CACHE")
        .ok()
        .filter(|value| !value.trim().is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(DEFAULT_ROSTER_CACHE))
}

fn roster_public_path() -> PathBuf {
    std::env::var("LAP_ROSTER_PUBLIC")
        .ok()
        .filter(|value| !value.trim().is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(DEFAULT_ROSTER_PUBLIC))
}

fn quota_state_path() -> PathBuf {
    std::env::var("LAP_QUOTA_STATE")
        .ok()
        .filter(|value| !value.trim().is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(DEFAULT_QUOTA_STATE))
}

fn with_memory<T>(f: impl FnOnce(&mut Memory) -> T) -> T {
    let mut guard = memory().lock().unwrap_or_else(|err| err.into_inner());
    f(&mut guard)
}

fn load_disk_locked(state: &mut Memory) {
    if state.loaded_disk {
        return;
    }
    state.loaded_disk = true;
    if let Some(mut saved) = read_json::<SavedRoster>(&roster_cache_path()) {
        if saved.roster.live && !saved.roster.rows.is_empty() {
            localize_roster(&mut saved);
            state.snapshot = Some(saved);
        }
    }
    if state.snapshot.is_none() {
        if let Some(mut saved) = read_json::<SavedRoster>(&roster_public_path()) {
            if saved.roster.live && !saved.roster.rows.is_empty() {
                localize_roster(&mut saved);
                state.snapshot = Some(saved);
            }
        }
    }
    if let Some(quota) = read_json::<QuotaState>(&quota_state_path()) {
        state.quota = quota;
    }
}

fn persist_snapshot(saved: &SavedRoster) {
    write_json(&roster_cache_path(), saved);
}

fn persist_quota(quota: &QuotaState) {
    write_json(&quota_state_path(), quota);
}

fn read_json<T: for<'de> Deserialize<'de>>(path: &Path) -> Option<T> {
    let text = fs::read_to_string(path).ok()?;
    serde_json::from_str(&text).ok()
}

fn write_json<T: Serialize>(path: &Path, value: &T) {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            let _ = fs::create_dir_all(parent);
        }
    }
    match serde_json::to_vec_pretty(value) {
        Ok(bytes) => {
            if let Err(err) = fs::write(path, bytes) {
                tracing::warn!("could not save {}: {err}", path.display());
            }
        }
        Err(err) => tracing::warn!("could not encode {}: {err}", path.display()),
    }
}

fn remaining_from(headers: &reqwest::header::HeaderMap) -> Option<u64> {
    headers
        .get("X-RateLimit-Remaining")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse::<u64>().ok())
}

fn remember_quota(name: &str, remaining: u64, resets_at: i64) {
    with_memory(|state| {
        load_disk_locked(state);
        state
            .quota
            .keys
            .insert(name.to_string(), KeyQuota { remaining, resets_at });
        persist_quota(&state.quota);
    });
}

/// The saved count for a key, until the reset that makes it out of date.
fn current_quota<'a>(state: &'a Memory, name: &str) -> Option<&'a KeyQuota> {
    state
        .quota
        .keys
        .get(name)
        .filter(|quota| quota.resets_at > Utc::now().timestamp())
}

fn blocked_until(state: &Memory, name: &str) -> Option<i64> {
    current_quota(state, name)
        .filter(|quota| quota.remaining == 0)
        .map(|quota| quota.resets_at)
}

/// The first reset, when every configured key is out of quota.
fn all_keys_blocked_until(state: &Memory) -> Option<i64> {
    configured_keys()
        .iter()
        .map(|key| blocked_until(state, key.name))
        .collect::<Option<Vec<_>>>()?
        .into_iter()
        .min()
}

/// Requests left across the configured keys, or `None` when any key has no known count.
fn known_remaining(state: &Memory) -> Option<u64> {
    configured_keys()
        .iter()
        .map(|key| current_quota(state, key.name).map(|quota| quota.remaining))
        .sum()
}

fn next_quota_reset() -> i64 {
    let now = Utc::now();
    let tomorrow = now.date_naive() + ChronoDuration::days(1);
    Utc.from_utc_datetime(&tomorrow.and_hms_opt(0, 0, 0).unwrap())
        .timestamp()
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

#[cfg(test)]
fn reset_for_tests() {
    with_memory(|state| {
        state.snapshot = None;
        state.quota = QuotaState::default();
        state.loaded_disk = false;
        state.refresh_after_unblock = false;
    });
}

#[cfg(test)]
mod roster_cache_tests {
    use super::*;
    use std::{
        io::{Read, Write},
        net::TcpListener,
        sync::{
            atomic::{AtomicUsize, Ordering},
            Arc,
        },
        thread,
    };

    struct MockTracker {
        base: String,
        calls: Arc<AtomicUsize>,
        mode: Arc<Mutex<MockMode>>,
        exhausted: Arc<Mutex<Vec<&'static str>>>,
        keys_seen: Arc<Mutex<Vec<String>>>,
    }

    // The tests share process environment variables and the global roster memory.
    static SERIAL: Mutex<()> = Mutex::new(());

    fn use_test_state(name: &str, mock: &MockTracker, keys: &[(&str, &str)]) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("ned-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("test dir");
        for name in KEY_NAMES {
            std::env::remove_var(name);
        }
        for (name, value) in keys {
            std::env::set_var(name, value);
        }
        std::env::set_var("LAP_API_BASE", &mock.base);
        std::env::set_var("LAP_CACHE_SECS", "0");
        std::env::set_var("LAP_ROSTER_CACHE", dir.join("roster-cache.json"));
        std::env::set_var("LAP_ROSTER_PUBLIC", dir.join("missing-public.json"));
        std::env::set_var("LAP_QUOTA_STATE", dir.join("tracker-quota.json"));
        reset_for_tests();
        dir
    }

    fn clear_test_state(dir: &Path) {
        let _ = fs::remove_dir_all(dir);
        for name in KEY_NAMES {
            std::env::remove_var(name);
        }
        for name in [
            "LAP_API_BASE",
            "LAP_CACHE_SECS",
            "LAP_ROSTER_CACHE",
            "LAP_ROSTER_PUBLIC",
            "LAP_QUOTA_STATE",
        ] {
            std::env::remove_var(name);
        }
        reset_for_tests();
    }

    #[derive(Clone)]
    enum MockMode {
        Roster { name: &'static str, power: u64 },
        Members {
            leader: &'static str,
            card_power: u64,
            members: Vec<(&'static str, Option<u64>)>,
        },
        QuotaExceeded,
        ProfileGap,
    }

    fn spawn_mock() -> MockTracker {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind mock");
        let addr = listener.local_addr().expect("mock addr");
        let calls = Arc::new(AtomicUsize::new(0));
        let mode = Arc::new(Mutex::new(MockMode::Roster {
            name: "Alpha",
            power: 1000,
        }));
        let calls_thread = calls.clone();
        let mode_thread = mode.clone();
        let exhausted = Arc::new(Mutex::new(Vec::new()));
        let exhausted_thread = exhausted.clone();
        let keys_seen = Arc::new(Mutex::new(Vec::new()));
        let keys_thread = keys_seen.clone();
        thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(mut stream) = stream else { continue };
                let mut buf = [0_u8; 2048];
                let _ = stream.read(&mut buf);
                let request = String::from_utf8_lossy(&buf);
                let path = request
                    .lines()
                    .next()
                    .and_then(|line| line.split_whitespace().nth(1))
                    .unwrap_or("/");
                calls_thread.fetch_add(1, Ordering::SeqCst);
                let key = request
                    .lines()
                    .find_map(|line| line.split_once("Bearer ").map(|(_, key)| key.trim().to_string()))
                    .unwrap_or_default();
                let mode = if exhausted_thread.lock().unwrap().contains(&key.as_str()) {
                    MockMode::QuotaExceeded
                } else {
                    mode_thread.lock().unwrap().clone()
                };
                keys_thread.lock().unwrap().push(key);
                let (status, body) = match mode {
                    MockMode::QuotaExceeded => (
                        "429 Too Many Requests",
                        "{\"quota\":{\"remaining\":0}}".to_string(),
                    ),
                    MockMode::Roster { name, power } if path.starts_with("/v1/alliances/") => (
                        "200 OK",
                        format!(
                            "{{\"leader_name\":\"{name}\",\"power\":{power},\"member_count\":1,\"capacity\":100,\"updated_at\":1798072350,\"members\":[{{\"uid\":11,\"name\":\"{name}\",\"rank_label\":\"R5\",\"lv\":27,\"power\":{power},\"kills\":9,\"avatar_url\":\"https://lastasylumtracker.com/static/a.png\",\"frame_url\":\"https://lastasylumtracker.com/static/f.png\"}}]}}"
                        ),
                    ),
                    MockMode::Members {
                        leader,
                        card_power,
                        members,
                    } if path.starts_with("/v1/alliances/") => {
                        let rows = members
                            .iter()
                            .enumerate()
                            .map(|(index, (name, power))| {
                                let power_json = match power {
                                    Some(value) => value.to_string(),
                                    None => "null".to_string(),
                                };
                                format!(
                                    "{{\"uid\":{},\"name\":\"{name}\",\"rank_label\":\"R4\",\"lv\":27,\"power\":{power_json},\"kills\":9,\"avatar_url\":\"https://lastasylumtracker.com/static/a.png\",\"frame_url\":\"https://lastasylumtracker.com/static/f.png\"}}",
                                    index + 1
                                )
                            })
                            .collect::<Vec<_>>()
                            .join(",");
                        (
                            "200 OK",
                            format!(
                                "{{\"leader_name\":\"{leader}\",\"power\":{card_power},\"member_count\":{},\"capacity\":100,\"updated_at\":1798072350,\"members\":[{rows}]}}",
                                members.len()
                            ),
                        )
                    }
                    MockMode::Roster { power, .. } => (
                        "200 OK",
                        format!(
                            "{{\"lv\":27,\"power\":{power},\"kills\":9,\"squads\":[{{\"squad\":1,\"power\":{power},\"soldiers\":10,\"soldier_load\":20,\"heroes\":[{{\"id\":10007,\"name\":\"Hero\",\"lv\":40,\"star\":5,\"q\":5}}]}}]}}"
                        ),
                    ),
                    MockMode::ProfileGap if path.starts_with("/v1/alliances/") => (
                        "200 OK",
                        "{\"leader_name\":\"Alpha\",\"power\":9999,\"member_count\":1,\"capacity\":100,\"updated_at\":1798072350,\"members\":[{\"uid\":11,\"name\":\"Alpha\",\"rank_label\":\"R5\",\"lv\":27,\"power\":1000,\"kills\":9,\"avatar_url\":\"https://lastasylumtracker.com/static/a.png\",\"frame_url\":\"https://lastasylumtracker.com/static/f.png\"}]}".to_string(),
                    ),
                    MockMode::ProfileGap => (
                        "200 OK",
                        "{\"lv\":30,\"power\":97800000,\"kills\":2276033,\"squads\":[{\"squad\":1,\"power\":16500000,\"soldiers\":10,\"soldier_load\":20,\"heroes\":[{\"id\":10007,\"name\":\"Hero\",\"lv\":40,\"star\":5,\"q\":5}]}]}".to_string(),
                    ),
                    MockMode::Members { members, .. } => {
                        let uid = path
                            .rsplit('/')
                            .next()
                            .and_then(|value| value.parse::<usize>().ok())
                            .unwrap_or(0);
                        let power = members.get(uid.saturating_sub(1)).and_then(|(_, power)| *power);
                        let power_json = match power {
                            Some(value) => value.to_string(),
                            None => "null".to_string(),
                        };
                        (
                            "200 OK",
                            format!(
                                "{{\"lv\":27,\"power\":{power_json},\"kills\":9,\"squads\":[{{\"squad\":1,\"power\":10,\"soldiers\":10,\"soldier_load\":20,\"heroes\":[{{\"id\":10007,\"name\":\"Hero\",\"lv\":40,\"star\":5,\"q\":5}}]}}]}}"
                            ),
                        )
                    }
                };
                let remaining = if status.starts_with("429") { 0 } else { 800 };
                let response = format!(
                    "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nX-RateLimit-Remaining: {remaining}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = stream.write_all(response.as_bytes());
            }
        });
        MockTracker {
            base: format!("http://{addr}"),
            calls,
            mode,
            exhausted,
            keys_seen,
        }
    }

    #[test]
    fn keeps_last_roster_when_refresh_fails_then_updates_after_success() {
        let _serial = SERIAL.lock().unwrap_or_else(|err| err.into_inner());
        let mock = spawn_mock();
        let dir = use_test_state("roster-cache", &mock, &[("LAP_API_KEY", "test-key")]);

        let first = roster();
        assert!(first.live);
        assert_eq!(first.rows.len(), 1);
        assert_eq!(first.rows[0].name, "Alpha");
        assert_eq!(first.power, "1,000");
        assert!(first.rows[0].avatar.contains("tracker-image"));
        assert_eq!(alliance_card().power, "1,000");
        assert!(alliance_card().note.is_empty());
        assert!(first.note.contains("A free key still receives the tracker's stored copy"));
        assert_eq!(faces().len(), 1);
        assert!(dir.join("roster-cache.json").is_file());
        let calls_after_success = mock.calls.load(Ordering::SeqCst);
        assert!(calls_after_success >= 2);

        *mock.mode.lock().unwrap() = MockMode::QuotaExceeded;
        reset_for_tests();
        let kept = roster();
        assert_eq!(kept.rows[0].name, "Alpha");
        assert_eq!(kept.power, "1,000");
        assert!(kept.rows[0].avatar.contains("tracker-image"));
        assert_eq!(alliance_card().members, "1 / 100");
        assert_eq!(faces()[0].name, "Alpha");
        let calls_after_quota = mock.calls.load(Ordering::SeqCst);
        assert_eq!(calls_after_quota, calls_after_success + 1);

        let still_kept = roster();
        assert_eq!(still_kept.rows[0].name, "Alpha");
        let _ = faces();
        let _ = alliance_card();
        assert_eq!(mock.calls.load(Ordering::SeqCst), calls_after_quota);

        *mock.mode.lock().unwrap() = MockMode::Roster {
            name: "Bravo",
            power: 2500,
        };
        with_memory(|state| {
            for quota in state.quota.keys.values_mut() {
                quota.resets_at = Utc::now().timestamp() - 1;
            }
            persist_quota(&state.quota);
        });
        let updated = roster();
        assert_eq!(updated.rows[0].name, "Bravo");
        assert_eq!(updated.power, "2,500");
        assert_eq!(alliance_card().leader, "Bravo");
        assert_eq!(faces()[0].name, "Bravo");

        clear_test_state(&dir);
    }

    #[test]
    fn switches_keys_on_quota_and_skips_empty_ones() {
        let _serial = SERIAL.lock().unwrap_or_else(|err| err.into_inner());
        let mock = spawn_mock();
        let dir = use_test_state(
            "key-switch",
            &mock,
            &[
                ("LAP_API_KEY", "one"),
                ("LAP_API_KEY_2", ""),
                ("LAP_API_KEY_3", "  "),
                ("LAP_API_KEY_4", "four"),
                ("LAP_API_KEY_5", "five"),
            ],
        );
        mock.exhausted.lock().unwrap().push("one");

        assert_eq!(roster().rows[0].name, "Alpha");
        assert_eq!(*mock.keys_seen.lock().unwrap(), ["one", "four", "four"]);

        // A restart reads the saved quota state and does not try the used-up key again.
        reset_for_tests();
        mock.keys_seen.lock().unwrap().clear();
        assert_eq!(roster().rows[0].name, "Alpha");
        assert_eq!(*mock.keys_seen.lock().unwrap(), ["four", "four"]);
        let saved = fs::read_to_string(dir.join("tracker-quota.json")).unwrap();
        assert!(saved.contains("LAP_API_KEY_4") && !saved.contains("four"));

        clear_test_state(&dir);
    }

    #[test]
    fn keeps_last_roster_without_calls_when_all_five_keys_are_exhausted() {
        let _serial = SERIAL.lock().unwrap_or_else(|err| err.into_inner());
        let mock = spawn_mock();
        let values = ["one", "two", "three", "four", "five"];
        let keys = KEY_NAMES.into_iter().zip(values).collect::<Vec<_>>();
        let dir = use_test_state("all-exhausted", &mock, &keys);
        assert_eq!(roster().power, "1,000");

        *mock.mode.lock().unwrap() = MockMode::Roster {
            name: "Bravo",
            power: 2500,
        };
        mock.exhausted.lock().unwrap().extend(values);
        mock.keys_seen.lock().unwrap().clear();
        assert_eq!(roster().power, "1,000");
        assert_eq!(*mock.keys_seen.lock().unwrap(), values);

        reset_for_tests();
        let kept = roster();
        assert!(kept.live);
        assert_eq!(kept.rows[0].name, "Alpha");
        assert_eq!(mock.keys_seen.lock().unwrap().len(), values.len());

        clear_test_state(&dir);
    }

    #[test]
    fn alliance_power_is_the_sum_of_member_powers_and_follows_a_roster_change() {
        let _serial = SERIAL.lock().unwrap_or_else(|err| err.into_inner());
        let mock = spawn_mock();
        let dir = use_test_state("member-power-sum", &mock, &[("LAP_API_KEY", "test-key")]);
        *mock.mode.lock().unwrap() = MockMode::Members {
            leader: "Alpha",
            card_power: 9999,
            members: vec![("Alpha", Some(1000)), ("Bravo", Some(2500))],
        };

        let first = roster();
        assert_eq!(first.power, "3,500");
        assert_eq!(first.card_power, "9,999");
        assert_eq!(alliance_card().power, "3,500");
        assert!(first.missing_power.is_empty());

        *mock.mode.lock().unwrap() = MockMode::Members {
            leader: "Charlie",
            card_power: 50,
            members: vec![("Alpha", Some(1000)), ("Charlie", Some(400))],
        };
        let updated = roster();
        assert_eq!(updated.leader, "Charlie");
        assert_eq!(updated.power, "1,400");
        assert_eq!(updated.card_power, "50");
        assert_eq!(updated.rows.len(), 2);

        *mock.mode.lock().unwrap() = MockMode::Members {
            leader: "Alpha",
            card_power: 9999,
            members: vec![("Alpha", Some(1000)), ("Bravo", None)],
        };
        let missing = roster();
        assert_eq!(missing.power, "1,000");
        assert_eq!(missing.missing_power, vec!["Bravo".to_string()]);
        assert_eq!(
            missing.rows.iter().find(|row| row.name == "Bravo").unwrap().power,
            "—"
        );
        assert!(missing.note.contains("Missing power for Bravo was left out of the alliance total"));

        clear_test_state(&dir);
    }

    #[test]
    fn profile_power_and_sanctuary_replace_alliance_card_values() {
        let _serial = SERIAL.lock().unwrap_or_else(|err| err.into_inner());
        let mock = spawn_mock();
        let dir = use_test_state("profile-gap", &mock, &[("LAP_API_KEY", "test-key")]);
        *mock.mode.lock().unwrap() = MockMode::ProfileGap;

        let roster = roster();
        assert_eq!(roster.rows[0].sanctuary, "30");
        assert_eq!(roster.rows[0].power, "97,800,000");
        assert_eq!(roster.rows[0].kills, "2,276,033");
        assert!(!roster.rows[0].profile_missing);
        assert_eq!(roster.power, "97,800,000");
        assert_eq!(roster.card_power, "9,999");
        assert!(roster.note.contains("free key still receives the tracker's stored copy"));
        assert!(roster.note.contains("Pro key is required for a live lookup"));

        clear_test_state(&dir);
    }
}
