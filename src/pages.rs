use std::{
    fs,
    path::{Path, PathBuf},
};

use askama::Template;
use axum::{
    extract::Query,
    http::{header, StatusCode},
    response::{Html, IntoResponse, Redirect, Response},
    Form,
};
use serde::Deserialize;
use chrono::{DateTime, Datelike, Duration, Utc, Weekday};

#[derive(Clone, Copy)]
pub struct NavItem {
    pub href: &'static str,
    pub label: &'static str,
    pub current: bool,
}

fn nav(current: &str) -> Vec<NavItem> {
    [
        ("/", "Home"),
        ("/calendar", "Calendar"),
        ("/ava", "Duel"),
        ("/events", "Events"),
        ("/eras", "All Era"),
        ("/codes", "Gift Codes"),
        ("/members", "Members"),
        ("/faq", "FAQ"),
    ]
    .into_iter()
    .map(|(href, label)| NavItem {
        href,
        label,
        current: href == current,
    })
    .collect()
}

fn render<T: Template>(template: T) -> Response {
    match render_html(template) {
        Ok(html) => Html(html).into_response(),
        Err(err) => {
            tracing::error!("template render failed: {err}");
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                "The page could not be rendered.",
            )
                .into_response()
        }
    }
}

fn render_html<T: Template>(template: T) -> Result<String, askama::Error> {
    template.render()
}

fn home_template() -> HomeTemplate {
    home_template_with(crate::tracker::faces(), crate::tracker::gift_codes())
}

fn home_template_with(
    faces: Vec<crate::tracker::FaceView>,
    gifts: crate::tracker::GiftList,
) -> HomeTemplate {
    let today_number = today_duel_number().unwrap_or(0);
    HomeTemplate {
        title: "NED · Noble Elite Destroyers",
        nav: nav("/"),
        today: today_brief(),
        today_number,
        days: DUEL_DAYS,
        train: TRAIN_SOLDIER,
        combat: COMBAT_SOLDIER,
        chests: RAVEN_CHESTS,
        sanctuary: sanctuary_choices(),
        ranks: crate::rankings::board(today_number, &faces),
        gifts,
    }
}

pub async fn home() -> Response {
    let faces = tokio::task::spawn_blocking(crate::tracker::faces)
        .await
        .unwrap_or_else(|_| Vec::new());
    let gifts = tokio::task::spawn_blocking(crate::tracker::gift_codes)
        .await
        .unwrap_or_else(|_| crate::tracker::gift_codes());
    render(home_template_with(faces, gifts))
}

pub async fn today() -> Response {
    Redirect::temporary("/#today-duel").into_response()
}

pub async fn ava() -> Response {
    render(AvaTemplate {
        title: "Alliance Duel · NED",
        nav: nav("/ava"),
        days: duel_day_views(),
        train: TRAIN_SOLDIER,
        combat: COMBAT_SOLDIER,
        chests: RAVEN_CHESTS,
    })
}

pub async fn eras() -> Response {
    render(eras_template())
}

fn eras_template() -> ErasTemplate {
    ErasTemplate {
        title: "Era · NED",
        nav: nav("/eras"),
    }
}

pub async fn revival() -> Redirect {
    Redirect::permanent("/eras#revival")
}

pub async fn frozen() -> Redirect {
    Redirect::permanent("/eras#frozen")
}

pub async fn elixir() -> Response {
    render(SimpleTemplate {
        title: "Elixir Scramble · NED",
        nav: nav("/events"),
        page: "elixir",
    })
}

pub async fn events() -> Response {
    render(EventsTemplate {
        title: "Events · NED",
        nav: nav("/events"),
    })
}

pub async fn calendar() -> Response {
    render(CalendarTemplate {
        title: "Weekly calendar · NED",
        nav: nav("/calendar"),
    })
}

pub async fn codes() -> Response {
    let gifts = tokio::task::spawn_blocking(crate::tracker::gift_codes)
        .await
        .unwrap_or_else(|_| crate::tracker::gift_codes());
    render(codes_template(gifts))
}

#[derive(Deserialize)]
pub struct ImageQuery {
    src: String,
}

pub async fn tracker_image(Query(query): Query<ImageQuery>) -> Response {
    let fetched = tokio::task::spawn_blocking(move || crate::tracker::fetch_image(&query.src))
        .await
        .unwrap_or_else(|_| Err("image lookup failed".to_string()));
    match fetched {
        Ok((bytes, content_type)) => (
            [
                (header::CONTENT_TYPE, content_type),
                (header::CACHE_CONTROL, "public, max-age=3600".to_string()),
            ],
            bytes,
        )
            .into_response(),
        Err(_) => StatusCode::NOT_FOUND.into_response(),
    }
}

pub async fn members() -> Response {
    let roster = tokio::task::spawn_blocking(crate::tracker::roster)
        .await
        .unwrap_or_else(|_| crate::tracker::Roster {
            live: false,
            leader: String::new(),
            power: String::new(),
            card_power: String::new(),
            missing_power: Vec::new(),
            members: String::new(),
            note: String::new(),
            rows: Vec::new(),
        });
    render(members_template_with(roster))
}

fn members_template() -> MembersTemplate {
    members_template_with(crate::tracker::roster())
}

fn members_template_with(roster: crate::tracker::Roster) -> MembersTemplate {
    MembersTemplate {
        title: "Members · NED",
        nav: nav("/members"),
        roster,
    }
}

fn codes_template(gifts: crate::tracker::GiftList) -> CodesTemplate {
    CodesTemplate {
        title: "Gift codes · NED",
        nav: nav("/codes"),
        gifts,
    }
}

pub async fn sanctuary() -> Redirect {
    Redirect::permanent("/#sanctuary")
}

#[derive(Template)]
#[template(path = "rank_entry.html")]
struct RankEntryTemplate {
    title: &'static str,
    nav: Vec<NavItem>,
    editor: crate::rankings::RankEditor,
    players: Vec<crate::tracker::FaceView>,
    saved: bool,
    failed: bool,
}

#[derive(Deserialize)]
pub struct RankEntryQuery {
    saved: Option<String>,
    failed: Option<String>,
}

pub async fn rank_entry(Query(query): Query<RankEntryQuery>) -> Response {
    let mut players = tokio::task::spawn_blocking(crate::tracker::faces)
        .await
        .unwrap_or_default();
    players.sort_by(|left, right| left.name.to_lowercase().cmp(&right.name.to_lowercase()));
    render(RankEntryTemplate {
        title: "Fill the top 20 · NED",
        nav: nav(""),
        editor: crate::rankings::editor(),
        players,
        saved: query.saved.as_deref() == Some("1"),
        failed: query.failed.as_deref() == Some("1"),
    })
}

pub async fn save_rank_entry(Form(form): Form<std::collections::HashMap<String, String>>) -> Response {
    let saved = tokio::task::spawn_blocking(move || crate::rankings::save_from_form(&form))
        .await
        .unwrap_or_else(|_| Err("save failed".to_string()));
    match saved {
        Ok(()) => Redirect::to("/rank-entry?saved=1").into_response(),
        Err(err) => {
            tracing::warn!("duel rankings could not be saved: {err}");
            Redirect::to("/rank-entry?failed=1").into_response()
        }
    }
}

pub async fn faq() -> Response {
    render(FaqTemplate {
        title: "FAQ · NED",
        nav: nav("/faq"),
        groups: FAQ,
    })
}

pub async fn not_found() -> Response {
    let body = render(SimpleTemplate {
        title: "Page not found · NED",
        nav: nav(""),
        page: "missing",
    });
    (StatusCode::NOT_FOUND, body).into_response()
}

fn today_brief() -> TodayBrief {
    match today_duel_number() {
        None => TodayBrief {
            title: "Rest day",
            detail: "There is no Alliance Duel task list. The notes say to prepare for next week.",
            href: "#today-duel",
            cta: "Open today’s tasks",
        },
        Some(number) => {
            let day = &DUEL_DAYS[(number - 1) as usize];
            TodayBrief {
                title: day.card_title,
                detail: day.today_blurb,
                href: "#today-duel",
                cta: "See today’s point table",
            }
        }
    }
}

fn duel_number_at(utc: DateTime<Utc>) -> Option<u8> {
    match (utc - Duration::hours(2)).weekday() {
        Weekday::Mon => Some(1),
        Weekday::Tue => Some(2),
        Weekday::Wed => Some(3),
        Weekday::Thu => Some(4),
        Weekday::Fri => Some(5),
        Weekday::Sat => Some(6),
        Weekday::Sun => None,
    }
}

fn today_duel_number() -> Option<u8> {
    duel_number_at(Utc::now())
}

#[derive(Template)]
#[template(path = "home.html")]
struct HomeTemplate {
    title: &'static str,
    nav: Vec<NavItem>,
    today: TodayBrief,
    /// Monday = 1 through Saturday = 6. Sunday is 0, the rest day.
    today_number: u8,
    days: &'static [DuelDay],
    train: &'static [TrainRow],
    combat: &'static [CombatRow],
    chests: &'static [TrainRow],
    sanctuary: Vec<SanctuaryChoice>,
    ranks: crate::rankings::RankBoard,
    gifts: crate::tracker::GiftList,
}

#[derive(Template)]
#[template(path = "ava.html")]
struct AvaTemplate {
    title: &'static str,
    nav: Vec<NavItem>,
    days: Vec<DuelDayView>,
    train: &'static [TrainRow],
    combat: &'static [CombatRow],
    chests: &'static [TrainRow],
}

#[derive(Template)]
#[template(path = "eras.html")]
struct ErasTemplate {
    title: &'static str,
    nav: Vec<NavItem>,
}

#[derive(Template)]
#[template(path = "page.html")]
struct SimpleTemplate {
    title: &'static str,
    nav: Vec<NavItem>,
    page: &'static str,
}

#[derive(Template)]
#[template(path = "faq.html")]
struct FaqTemplate {
    title: &'static str,
    nav: Vec<NavItem>,
    groups: &'static [FaqGroup],
}

#[derive(Template)]
#[template(path = "events.html")]
struct EventsTemplate {
    title: &'static str,
    nav: Vec<NavItem>,
}

#[derive(Template)]
#[template(path = "calendar.html")]
struct CalendarTemplate {
    title: &'static str,
    nav: Vec<NavItem>,
}

#[derive(Template)]
#[template(path = "codes.html")]
struct CodesTemplate {
    title: &'static str,
    nav: Vec<NavItem>,
    gifts: crate::tracker::GiftList,
}

#[derive(Template)]
#[template(path = "members.html")]
struct MembersTemplate {
    title: &'static str,
    nav: Vec<NavItem>,
    roster: crate::tracker::Roster,
}

pub struct TodayBrief {
    pub title: &'static str,
    pub detail: &'static str,
    pub href: &'static str,
    pub cta: &'static str,
}

pub struct TaskRow {
    pub task: &'static str,
    pub points: &'static str,
}

pub struct TaskShot {
    pub src: &'static str,
    pub alt: &'static str,
    pub width: u16,
    pub height: u16,
}

impl TaskRow {
    pub fn is_raven_chest(&self) -> bool {
        self.task.starts_with("Open 1 Raven Gear Chest")
    }

    pub fn beginner_shot(&self) -> Option<TaskShot> {
        match self.task {
            "Complete the Falcon Quest once" => Some(TaskShot {
                src: "/static/duel/falcon-tower.jpg",
                alt: "Falcon Tower quest board with quest pins on the map and a Claim All button.",
                width: 540,
                height: 1200,
            }),
            "Harvest 100 Grain" | "Harvest 100 Wood" | "Harvest 60 Herbs" => Some(TaskShot {
                src: "/static/duel/gather.jpg",
                alt: "World map Gather panel showing Farm, Lumberyard, and Herb Garden.",
                width: 540,
                height: 1200,
            }),
            "Deploy a UR Caravan" => Some(TaskShot {
                src: "/static/duel/ur-caravan.jpg",
                alt: "UR trade caravan screen with a horse-drawn wagon, Depart button, and escort lineup.",
                width: 540,
                height: 1200,
            }),
            "Recruit a survivor once" => Some(TaskShot {
                src: "/static/duel/survivor-recruit.jpg",
                alt: "Tavern Survivor Recruitment screen with Recruit and Recruit 10x buttons.",
                width: 540,
                height: 1200,
            }),
            "Recruit heroes once" => Some(TaskShot {
                src: "/static/duel/hero-recruit.jpg",
                alt: "Tavern Hero Recruitment screen with Recruit and Recruit 10x buttons.",
                width: 460,
                height: 1024,
            }),
            "Use 1 min of training speedup" => Some(TaskShot {
                src: "/static/duel/training-grounds.jpg",
                alt: "Training Grounds screen with troop training in progress and a Speedup button.",
                width: 540,
                height: 1200,
            }),
            _ => None,
        }
    }
}

pub struct DuelDay {
    pub id: &'static str,
    pub number: u8,
    pub weekday: &'static str,
    pub theme: &'static str,
    pub card_title: &'static str,
    pub today_blurb: &'static str,
    pub tasks: &'static [TaskRow],
}

pub struct DuelDayView {
    pub id: &'static str,
    pub number: u8,
    pub weekday: &'static str,
    pub theme: &'static str,
    pub tasks: &'static [TaskRow],
    pub is_today: bool,
    pub is_training: bool,
    pub is_combat: bool,
}

fn duel_day_views() -> Vec<DuelDayView> {
    let today = today_duel_number();
    DUEL_DAYS
        .iter()
        .map(|day| DuelDayView {
            id: day.id,
            number: day.number,
            weekday: day.weekday,
            theme: day.theme,
            tasks: day.tasks,
            is_today: today == Some(day.number),
            is_training: day.number == 5,
            is_combat: day.number == 6,
        })
        .collect()
}

pub struct TrainRow {
    pub level: u8,
    pub points: &'static str,
}

pub struct CombatRow {
    pub level: u8,
    pub matched: &'static str,
    pub other: &'static str,
    pub lost: &'static str,
}

pub struct SanctuaryRow {
    pub level: u8,
    pub buildings: &'static str,
    pub stars: &'static str,
    pub note: &'static str,
}

pub struct SanctuaryStep {
    pub level: u8,
    pub buildings: Vec<&'static str>,
    pub stars_label: String,
    pub note: &'static str,
    pub is_next: bool,
}

pub struct SanctuaryChoice {
    pub current: u8,
    pub later: Vec<SanctuaryStep>,
    pub later_count: usize,
    pub has_next: bool,
}

fn sanctuary_buildings(buildings: &'static str) -> Vec<&'static str> {
    if buildings.starts_with("None") {
        vec![buildings]
    } else {
        buildings.split(", ").collect()
    }
}

fn sanctuary_stars_label(stars: &str) -> String {
    if stars.is_empty() || stars == "—" {
        "No clinic stars listed".to_string()
    } else {
        format!("{stars} clinic stars")
    }
}

fn sanctuary_choices() -> Vec<SanctuaryChoice> {
    SANCTUARY
        .iter()
        .enumerate()
        .map(|(index, row)| {
            let later = SANCTUARY
                .iter()
                .skip(index + 1)
                .enumerate()
                .map(|(later_index, item)| SanctuaryStep {
                    level: item.level,
                    buildings: sanctuary_buildings(item.buildings),
                    stars_label: sanctuary_stars_label(item.stars),
                    note: item.note,
                    is_next: later_index == 0,
                })
                .collect::<Vec<_>>();
            SanctuaryChoice {
                current: row.level,
                later_count: later.len(),
                has_next: !later.is_empty(),
                later,
            }
        })
        .collect()
}

pub struct FaqItem {
    pub question: &'static str,
    pub answer: &'static str,
    pub unfinished: bool,
}

pub struct FaqGroup {
    pub id: &'static str,
    pub title: &'static str,
    pub items: &'static [FaqItem],
}

const DUEL_DAYS: &[DuelDay] = &[
    DuelDay {
        id: "day-1",
        number: 1,
        weekday: "Monday",
        theme: "Raven and resources",
        card_title: "Day 1 · Raven and resources",
        today_blurb: "Main actions: Falcon Quest, Raven Essence, stamina, and gathering. Points can vary with research.",
        tasks: &[
            TaskRow { task: "Complete the Falcon Quest once", points: "25,000" },
            TaskRow { task: "Consume 1 Raven Essence", points: "5,000" },
            TaskRow { task: "Open 1 Epigraph Chest (1 UR Epigraph Fragment received)", points: "2,250" },
            TaskRow { task: "Consume 1 Stamina", points: "300" },
            TaskRow { task: "Buy a pack containing diamonds (per diamond)", points: "30" },
            TaskRow { task: "Harvest 100 Grain", points: "10" },
            TaskRow { task: "Harvest 100 Wood", points: "10" },
            TaskRow { task: "Harvest 60 Herbs", points: "10" },
            TaskRow { task: "Consume 1 Raven Fruit", points: "6" },
            TaskRow { task: "Use 660 Antitoxin", points: "2" },
        ],
    },
    DuelDay {
        id: "day-2",
        number: 2,
        weekday: "Tuesday",
        theme: "Construction and operations",
        card_title: "Day 2 · Construction and operations",
        today_blurb: "Main actions: UR Caravans, UR Covert Operations, construction speedups, and building power.",
        tasks: &[
            TaskRow { task: "Deploy a UR Caravan", points: "215,000" },
            TaskRow { task: "Run 1 UR Covert Operation", points: "161,250" },
            TaskRow { task: "Recruit a survivor once", points: "3,225" },
            TaskRow { task: "Use 1 min of construction speedup", points: "125" },
            TaskRow { task: "Buy a pack containing diamonds (per diamond)", points: "30" },
            TaskRow { task: "Increase building power by 1", points: "23" },
        ],
    },
    DuelDay {
        id: "day-3",
        number: 3,
        weekday: "Wednesday",
        theme: "Research and equipment",
        card_title: "Day 3 · Research and equipment",
        today_blurb: "Main actions: Raven gear chests, Falcon Quest, Study Scrolls, and research speedups.",
        tasks: &[
            TaskRow { task: "Open 1 Raven Gear Chest Lv. 7", points: "1,620,000" },
            TaskRow { task: "Open 1 Raven Gear Chest Lv. 6", points: "540,000" },
            TaskRow { task: "Open 1 Raven Gear Chest Lv. 5", points: "180,000" },
            TaskRow { task: "Open 1 Raven Gear Chest Lv. 4", points: "60,000" },
            TaskRow { task: "Complete the Falcon Quest once", points: "25,000" },
            TaskRow { task: "Open 1 Raven Gear Chest Lv. 3", points: "20,000" },
            TaskRow { task: "Open 1 Raven Gear Chest Lv. 2", points: "6,600" },
            TaskRow { task: "Open 1 Raven Gear Chest Lv. 1", points: "2,200" },
            TaskRow { task: "Use 1 Study Scroll", points: "600" },
            TaskRow { task: "Use 1 min of research speedup", points: "125" },
            TaskRow { task: "Buy a pack containing diamonds (per diamond)", points: "30" },
            TaskRow { task: "Increase tech power by 1", points: "23" },
        ],
    },
    DuelDay {
        id: "day-4",
        number: 4,
        weekday: "Thursday",
        theme: "Heroes",
        card_title: "Day 4 · Heroes",
        today_blurb: "Main actions: hero fragments, recruitment, and skill badges.",
        tasks: &[
            TaskRow { task: "Use 1 UR Hero Fragment", points: "20,000" },
            TaskRow { task: "Use 1 SSR Hero Fragment", points: "7,000" },
            TaskRow { task: "Recruit heroes once", points: "3,675" },
            TaskRow { task: "Consume 1 SR Hero Fragment", points: "2,000" },
            TaskRow { task: "Buy a pack containing diamonds (per diamond)", points: "30" },
            TaskRow { task: "Use 1 Skill Badge", points: "20" },
            TaskRow { task: "Use 660 Antitoxin", points: "2" },
        ],
    },
    DuelDay {
        id: "day-5",
        number: 5,
        weekday: "Friday",
        theme: "Training",
        card_title: "Day 5 · Training",
        today_blurb: "Main actions: training, plus research and construction speedups, and soldier training by level.",
        tasks: &[
            TaskRow { task: "Complete the Falcon Quest once", points: "25,000" },
            TaskRow { task: "Use 1 min of training speedup", points: "125" },
            TaskRow { task: "Use 1 min of research speedup", points: "125" },
            TaskRow { task: "Use 1 min of construction speedup", points: "125" },
            TaskRow { task: "Buy a pack containing diamonds (per diamond)", points: "30" },
            TaskRow { task: "Increase building power by 1", points: "23" },
            TaskRow { task: "Increase tech power by 1", points: "23" },
        ],
    },
    DuelDay {
        id: "day-6",
        number: 6,
        weekday: "Saturday",
        theme: "Combat",
        card_title: "Day 6 · Combat",
        today_blurb: "Main actions: UR Caravans, UR Covert Operations, speedups, and soldier combat points.",
        tasks: &[
            TaskRow { task: "Deploy a UR Caravan", points: "215,000" },
            TaskRow { task: "Run 1 UR Covert Operation", points: "161,250" },
            TaskRow { task: "Use 1 min of construction speedup", points: "125" },
            TaskRow { task: "Use 1 min of research speedup", points: "125" },
            TaskRow { task: "Use 1 min of training speedup", points: "125" },
            TaskRow { task: "Use 1 min of healing speedup", points: "125" },
            TaskRow { task: "Buy a pack containing diamonds (per diamond)", points: "30" },
        ],
    },
];

const RAVEN_CHESTS: &[TrainRow] = &[
    TrainRow {
        level: 7,
        points: "1,620,000",
    },
    TrainRow {
        level: 6,
        points: "540,000",
    },
    TrainRow {
        level: 5,
        points: "180,000",
    },
    TrainRow {
        level: 4,
        points: "60,000",
    },
    TrainRow {
        level: 3,
        points: "20,000",
    },
    TrainRow {
        level: 2,
        points: "6,600",
    },
    TrainRow {
        level: 1,
        points: "2,200",
    },
];

const TRAIN_SOLDIER: &[TrainRow] = &[
    TrainRow {
        level: 1,
        points: "46",
    },
    TrainRow {
        level: 2,
        points: "69",
    },
    TrainRow {
        level: 3,
        points: "92",
    },
    TrainRow {
        level: 4,
        points: "115",
    },
    TrainRow {
        level: 5,
        points: "138",
    },
    TrainRow {
        level: 6,
        points: "161",
    },
    TrainRow {
        level: 7,
        points: "184",
    },
    TrainRow {
        level: 8,
        points: "207",
    },
    TrainRow {
        level: 9,
        points: "230",
    },
    TrainRow {
        level: 10,
        points: "253",
    },
];

const COMBAT_SOLDIER: &[CombatRow] = &[
    CombatRow {
        level: 1,
        matched: "23",
        other: "4.6",
        lost: "4",
    },
    CombatRow {
        level: 2,
        matched: "34.5",
        other: "6.9",
        lost: "6",
    },
    CombatRow {
        level: 3,
        matched: "46",
        other: "9.2",
        lost: "8",
    },
    CombatRow {
        level: 4,
        matched: "57.5",
        other: "11.5",
        lost: "10",
    },
    CombatRow {
        level: 5,
        matched: "69",
        other: "13.8",
        lost: "12",
    },
    CombatRow {
        level: 6,
        matched: "80.5",
        other: "16.1",
        lost: "14",
    },
    CombatRow {
        level: 7,
        matched: "92",
        other: "18.4",
        lost: "16",
    },
    CombatRow {
        level: 8,
        matched: "103.5",
        other: "20.7",
        lost: "18",
    },
    CombatRow {
        level: 9,
        matched: "115",
        other: "23",
        lost: "20",
    },
    CombatRow {
        level: 10,
        matched: "126.5",
        other: "25.3",
        lost: "22",
    },
];

const SANCTUARY: &[SanctuaryRow] = &[
    SanctuaryRow {
        level: 1,
        buildings: "None (already built)",
        stars: "—",
        note: "",
    },
    SanctuaryRow {
        level: 2,
        buildings: "None",
        stars: "—",
        note: "",
    },
    SanctuaryRow {
        level: 3,
        buildings: "None",
        stars: "17",
        note: "",
    },
    SanctuaryRow {
        level: 4,
        buildings: "Timber Depot 1, Granary 1, Herb Warehouse 1",
        stars: "19",
        note: "",
    },
    SanctuaryRow {
        level: 5,
        buildings: "Walls 3",
        stars: "28",
        note: "",
    },
    SanctuaryRow {
        level: 6,
        buildings: "Walls 5",
        stars: "47",
        note: "",
    },
    SanctuaryRow {
        level: 7,
        buildings: "Training Grounds 4, Alliance Hall 3",
        stars: "61",
        note: "",
    },
    SanctuaryRow {
        level: 8,
        buildings: "Training Grounds 6, Alliance Hall 5",
        stars: "80",
        note: "",
    },
    SanctuaryRow {
        level: 9,
        buildings: "Walls 8, Alliance Hall 7",
        stars: "96",
        note: "",
    },
    SanctuaryRow {
        level: 10,
        buildings: "Walls 9, Infirmary 7",
        stars: "112",
        note: "",
    },
    SanctuaryRow {
        level: 11,
        buildings: "Training Grounds 10, Research Lab 7",
        stars: "142",
        note: "",
    },
    SanctuaryRow {
        level: 12,
        buildings: "Research Lab 11, Walls 10, Antitoxin Workshop 7",
        stars: "155",
        note: "Lab rule starts",
    },
    SanctuaryRow {
        level: 13,
        buildings: "Research Lab 12, Alliance Hall 11, Farm 7",
        stars: "173",
        note: "",
    },
    SanctuaryRow {
        level: 14,
        buildings: "Research Lab 13, Warrior Statue 12, Sawmill 7",
        stars: "193",
        note: "Lord Statue · Era of Revival",
    },
    SanctuaryRow {
        level: 15,
        buildings: "Research Lab 14, Training Grounds 14, Herb Garden 7",
        stars: "201",
        note: "Elixir Scramble",
    },
    SanctuaryRow {
        level: 16,
        buildings: "Research Lab 15, Warrior Statue 14, Granary 7",
        stars: "215",
        note: "",
    },
    SanctuaryRow {
        level: 17,
        buildings: "Research Lab 16, Barracks 15, Timber Depot 7",
        stars: "225",
        note: "",
    },
    SanctuaryRow {
        level: 18,
        buildings: "Research Lab 17, Training Grounds 17, Herb Warehouse 7",
        stars: "231",
        note: "",
    },
    SanctuaryRow {
        level: 19,
        buildings: "Research Lab 18, Warrior Statue 17, Antitoxin Workshop 10",
        stars: "237",
        note: "",
    },
    SanctuaryRow {
        level: 20,
        buildings: "Research Lab 19, Alliance Hall 18, Farm 10",
        stars: "247",
        note: "",
    },
    SanctuaryRow {
        level: 21,
        buildings: "Research Lab 20, Training Grounds 20, Sawmill 10",
        stars: "254",
        note: "",
    },
    SanctuaryRow {
        level: 22,
        buildings: "Research Lab 21, Warrior Statue 21, Herb Garden 10",
        stars: "260",
        note: "",
    },
    SanctuaryRow {
        level: 23,
        buildings: "Research Lab 22, Infirmary 22, Granary 10",
        stars: "270",
        note: "",
    },
    SanctuaryRow {
        level: 24,
        buildings: "Research Lab 23, Walls 23, Timber Depot 10",
        stars: "282",
        note: "",
    },
    SanctuaryRow {
        level: 25,
        buildings: "Research Lab 24, Training Grounds 24, Herb Warehouse 10",
        stars: "292",
        note: "",
    },
    SanctuaryRow {
        level: 26,
        buildings: "Research Lab 25, Warrior Statue 25, Antitoxin Workshop 13",
        stars: "304",
        note: "",
    },
    SanctuaryRow {
        level: 27,
        buildings: "Research Lab 26, Training Grounds 26, Farm 13",
        stars: "314",
        note: "",
    },
    SanctuaryRow {
        level: 28,
        buildings: "Research Lab 27, Barracks 27, Sawmill 13",
        stars: "326",
        note: "Stars stay 326",
    },
    SanctuaryRow {
        level: 29,
        buildings: "Research Lab 28, Alliance Hall 28, Herb Garden 13",
        stars: "326",
        note: "Stars stay 326",
    },
    SanctuaryRow {
        level: 30,
        buildings: "Research Lab 29, Training Grounds 29, Antitoxin Workshop 15",
        stars: "326",
        note: "Stars stay 326",
    },
];

const FAQ: &[FaqGroup] = &[
    FaqGroup {
        id: "identity",
        title: "Alliance",
        items: &[FaqItem {
            question: "Which alliance and server?",
            answer: "[NED] Noble Elite Destroyers, server 315.",
            unfinished: false,
        }],
    },
    FaqGroup {
        id: "beginners",
        title: "Beginners · Sanctuary 1–14",
        items: &[
            FaqItem {
                question: "What should I do first every day?",
                answer: "Check today’s Alliance Duel theme and keep your Sanctuary and Research Lab upgrading.",
                unfinished: false,
            },
            FaqItem {
                question: "Which buildings do I need for the next Sanctuary level?",
                answer: "See the NED Sanctuary requirements list.",
                unfinished: false,
            },
            FaqItem {
                question: "How do I earn clinic stars?",
                answer: "To be completed. The Sanctuary table lists the star totals required for each level, but the notes do not yet explain how to earn those stars.",
                unfinished: true,
            },
            FaqItem {
                question: "Which heroes should I invest in first?",
                answer: "In Era of Revival, Marlena comes first. For the early game: to be completed. Frozen Era notes list a different hero set, so do not treat one era’s list as the rule for every season.",
                unfinished: true,
            },
            FaqItem {
                question: "How do I avoid wasting speedups?",
                answer: "Construction: Days 2, 5 and 6. Research: Days 3, 5 and 6. Training: Days 5 and 6. Healing: Day 6.",
                unfinished: false,
            },
        ],
    },
    FaqGroup {
        id: "intermediate",
        title: "Intermediate · Sanctuary 15–24",
        items: &[
            FaqItem {
                question: "Why is the Research Lab blocking me?",
                answer: "From Sanctuary 12, the Lab must be one level below your target Sanctuary level.",
                unfinished: false,
            },
            FaqItem {
                question: "How do I prepare for Elixir Scramble?",
                answer: "Set your best squad first, join the preparation phase and follow the shot-caller. See the NED battle plan.",
                unfinished: false,
            },
            FaqItem {
                question: "What should I save for each duel day?",
                answer: "Stamina and Raven Essence: Day 1. UR Caravans and Covert Operations: Days 2 and 6. Raven gear chests: Day 3. Hero shards: Day 4. Training speedups: Days 5 and 6.",
                unfinished: false,
            },
            FaqItem {
                question: "Handyman or Legion Commander?",
                answer: "Handyman for about 90% of players, especially F2P and mid-spenders.",
                unfinished: false,
            },
            FaqItem {
                question: "How do I raise my Resistance?",
                answer: "Level it every day. The Weekly Pass gives +250 in Era of Revival. In Frozen Era, upgrade the Blazing Furnace.",
                unfinished: false,
            },
        ],
    },
    FaqGroup {
        id: "advanced",
        title: "Advanced · Sanctuary 25+",
        items: &[
            FaqItem {
                question: "When should I choose Legion Commander?",
                answer: "Only when very advanced (close to T10 / Sanctuary 30+) and focused purely on PvP.",
                unfinished: false,
            },
            FaqItem {
                question: "Which Awakening and weapon come first?",
                answer: "Marlena’s full Awakening, then her Exclusive Weapon, then Resistance and Specialty, then other heroes. That order is the Era of Revival note. Frozen Era names other heroes for Awakening, Exclusive Weapons, and promotion.",
                unfinished: false,
            },
            FaqItem {
                question: "How should I build my three squads?",
                answer: "To be completed. In Elixir Scramble, put your best squad first and keep weak squads light. NED notes also disagree on how many squads to talk about: this FAQ asks about three squads, the Elixir plan covers squads 1–3, and other notes mention squads 1–4. Check the slots the game shows you.",
                unfinished: true,
            },
        ],
    },
    FaqGroup {
        id: "duel",
        title: "Alliance Duel",
        items: &[
            FaqItem {
                question: "What time does the day change?",
                answer: "00:00 server time. The weekday mapping is still to be confirmed.",
                unfinished: false,
            },
            FaqItem {
                question: "Which tasks give the most points?",
                answer: "Raven gear chest Lv. 7 (1,620,000), UR Caravan (215,000), UR Covert Operation (161,250). Falcon Quests give 25,000 on Days 1, 3 and 5. Those figures match the screenshot tables. The AvA notes say points can vary with each player’s research, so treat them as a guide and confirm in game.",
                unfinished: false,
            },
            FaqItem {
                question: "What if I don’t have many resources?",
                answer: "Do the actions that match today’s theme, even small ones, and save the rest for their day.",
                unfinished: false,
            },
            FaqItem {
                question: "When should I send UR Caravans and run UR Covert Operations?",
                answer: "Days 2 and 6.",
                unfinished: false,
            },
        ],
    },
    FaqGroup {
        id: "eras",
        title: "Era of Revival and Frozen Era",
        items: &[
            FaqItem {
                question: "When does the next era start on our server?",
                answer: "Check the Era countdown in game.",
                unfinished: false,
            },
            FaqItem {
                question: "My Shelter is frozen. What do I do?",
                answer: "Ask allies to break the ice (4,000 durability), then restore warmth with Heat Up.",
                unfinished: false,
            },
            FaqItem {
                question: "How do I get Coal and Iron Ore?",
                answer: "Coal: Survival Battle, Alliance Duel, monster first kills, rescued survivors, Strongholds. Iron Ore: Iron Mines, Great Shovel Blight first kills, season rewards.",
                unfinished: false,
            },
            FaqItem {
                question: "What disappears at the end of the era?",
                answer: "In Frozen Era, seasonal buildings and resources are cleared, and seasonal skill tree resources are refunded. The notes do not say what is cleared at the end of Era of Revival.",
                unfinished: false,
            },
        ],
    },
    FaqGroup {
        id: "events",
        title: "Events and NED",
        items: &[
            FaqItem {
                question: "How do I join Elixir Scramble?",
                answer: "Sanctuary 15 is required. Tell R4/R5, who pick the players and the time.",
                unfinished: false,
            },
            FaqItem {
                question: "Which days are war days in Frozen Era?",
                answer: "Declaration on Tuesday and Friday, battle on Wednesday and Saturday (server time).",
                unfinished: false,
            },
            FaqItem {
                question: "What are NED’s rules?",
                answer: "To be completed.",
                unfinished: true,
            },
            FaqItem {
                question: "What minimum activity is expected?",
                answer: "To be completed.",
                unfinished: true,
            },
            FaqItem {
                question: "Who can I ask for help?",
                answer: "R4 and R5 officers.",
                unfinished: false,
            },
        ],
    },
];

pub fn export_site(out_dir: &Path) -> Result<(), Box<dyn std::error::Error>> {
    if out_dir.exists() {
        for entry in fs::read_dir(out_dir)? {
            let path = entry?.path();
            if path.file_name().and_then(|name| name.to_str()) == Some("og.jpg") {
                continue;
            }
            if path.is_dir() {
                fs::remove_dir_all(&path)?;
            } else {
                fs::remove_file(&path)?;
            }
        }
    }
    fs::create_dir_all(out_dir)?;

    write_page(out_dir.join("index.html"), render_html(home_template())?)?;
    write_page(out_dir.join("today/index.html"), today_redirect_page())?;
    write_page(
        out_dir.join("ava/index.html"),
        render_html(AvaTemplate {
            title: "Alliance Duel · NED",
            nav: nav("/ava"),
            days: duel_day_views(),
            train: TRAIN_SOLDIER,
            combat: COMBAT_SOLDIER,
            chests: RAVEN_CHESTS,
        })?,
    )?;
    write_page(
        out_dir.join("eras/index.html"),
        render_html(eras_template())?,
    )?;
    write_page(
        out_dir.join("revival/index.html"),
        era_redirect_page("Era of Revival", "/eras#revival"),
    )?;
    write_page(
        out_dir.join("frozen/index.html"),
        era_redirect_page("Frozen Era", "/eras#frozen"),
    )?;
    write_page(
        out_dir.join("elixir/index.html"),
        render_html(SimpleTemplate {
            title: "Elixir Scramble · NED",
            nav: nav("/events"),
            page: "elixir",
        })?,
    )?;
    write_page(
        out_dir.join("events/index.html"),
        render_html(EventsTemplate {
            title: "Events · NED",
            nav: nav("/events"),
        })?,
    )?;
    write_page(
        out_dir.join("calendar/index.html"),
        render_html(CalendarTemplate {
            title: "Weekly calendar · NED",
            nav: nav("/calendar"),
        })?,
    )?;
    write_page(
        out_dir.join("codes/index.html"),
        render_html(codes_template(crate::tracker::gift_codes()))?,
    )?;
    write_page(
        out_dir.join("members/index.html"),
        render_html(members_template())?,
    )?;
    write_page(
        out_dir.join("sanctuary/index.html"),
        sanctuary_redirect_page(),
    )?;
    write_page(
        out_dir.join("faq/index.html"),
        render_html(FaqTemplate {
            title: "FAQ · NED",
            nav: nav("/faq"),
            groups: FAQ,
        })?,
    )?;
    write_page(
        out_dir.join("404.html"),
        render_html(SimpleTemplate {
            title: "Page not found · NED",
            nav: nav(""),
            page: "missing",
        })?,
    )?;

    copy_dir(Path::new("static"), &out_dir.join("static"))?;
    Ok(())
}

fn today_redirect_page() -> String {
    let target = "/#today-duel";
    format!(
        "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n  <meta charset=\"utf-8\">\n  <meta http-equiv=\"refresh\" content=\"0; url={target}\">\n  <link rel=\"canonical\" href=\"{target}\">\n  <title>Today’s Alliance Duel · NED</title>\n  <script>location.replace({target:?});</script>\n</head>\n<body>\n  <p><a href=\"{target}\">Open today’s Alliance Duel on the home page</a></p>\n</body>\n</html>\n"
    )
}

fn sanctuary_redirect_page() -> String {
    let target = "/#sanctuary";
    format!(
        "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n  <meta charset=\"utf-8\">\n  <meta http-equiv=\"refresh\" content=\"0; url={target}\">\n  <link rel=\"canonical\" href=\"{target}\">\n  <title>Sanctuary · NED</title>\n  <script>location.replace({target:?});</script>\n</head>\n<body>\n  <p><a href=\"{target}\">Open the Sanctuary level picker on the home page</a></p>\n</body>\n</html>\n"
    )
}

fn era_redirect_page(name: &str, target: &str) -> String {
    format!(
        "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n  <meta charset=\"utf-8\">\n  <meta http-equiv=\"refresh\" content=\"0; url={target}\">\n  <link rel=\"canonical\" href=\"{target}\">\n  <title>{name} · NED</title>\n  <script>location.replace({target:?});</script>\n</head>\n<body>\n  <p><a href=\"{target}\">Open {name} on the Era page</a></p>\n</body>\n</html>\n"
    )
}

fn write_page(path: PathBuf, html: String) -> Result<(), Box<dyn std::error::Error>> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(path, html)?;
    Ok(())
}

fn copy_dir(from: &Path, to: &Path) -> Result<(), Box<dyn std::error::Error>> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let dest = to.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            copy_dir(&entry.path(), &dest)?;
        } else {
            fs::copy(entry.path(), dest)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod members_page_tests {
    use askama::Template;

    fn sample_roster() -> crate::tracker::Roster {
        crate::tracker::Roster {
            live: true,
            leader: "Leader".to_string(),
            power: "1,000".to_string(),
            card_power: String::new(),
            missing_power: Vec::new(),
            members: "2 / 100".to_string(),
            note: "Tracker copy of the alliance card.".to_string(),
            rows: vec![
                crate::tracker::MemberView {
                    name: "Alpha".to_string(),
                    rank: "R5".to_string(),
                    sanctuary: "27".to_string(),
                    power: "1,000".to_string(),
                    kills: "42".to_string(),
                    avatar: "/static/faces/alpha.png".to_string(),
                    frame: String::new(),
                    initial: "A".to_string(),
                    profile_missing: false,
                    squads: vec![crate::tracker::SquadView {
                        number: "1".to_string(),
                        label: "Squad 1".to_string(),
                        power: "1.0M".to_string(),
                        troop_text: "10 / 20".to_string(),
                        troop_pct: "50".to_string(),
                        has_load: true,
                        troops: Vec::new(),
                        heroes: vec![crate::tracker::HeroView {
                            name: "Hero".to_string(),
                            level: "40".to_string(),
                            image: String::new(),
                            initial: "H".to_string(),
                            stars: String::new(),
                            quality: String::new(),
                            awaken: String::new(),
                            tier: String::new(),
                        }],
                        seen: "date unknown".to_string(),
                    }],
                    has_top_hero: false,
                    top_hero: crate::tracker::TopHeroView {
                        hero: crate::tracker::HeroView {
                            name: String::new(),
                            level: String::new(),
                            image: String::new(),
                            initial: "?".to_string(),
                            stars: String::new(),
                            quality: String::new(),
                            awaken: String::new(),
                            tier: String::new(),
                        },
                        detail: String::new(),
                    },
                    search: "alpha r5 27".to_string(),
                },
                crate::tracker::MemberView {
                    name: "Bravo".to_string(),
                    rank: "R4".to_string(),
                    sanctuary: "20".to_string(),
                    power: "800".to_string(),
                    kills: "—".to_string(),
                    avatar: String::new(),
                    frame: String::new(),
                    initial: "B".to_string(),
                    squads: Vec::new(),
                    profile_missing: true,
                    has_top_hero: false,
                    top_hero: crate::tracker::TopHeroView {
                        hero: crate::tracker::HeroView {
                            name: String::new(),
                            level: String::new(),
                            image: String::new(),
                            initial: "?".to_string(),
                            stars: String::new(),
                            quality: String::new(),
                            awaken: String::new(),
                            tier: String::new(),
                        },
                        detail: String::new(),
                    },
                    search: "bravo r4 20".to_string(),
                },
            ],
        }
    }

    #[test]
    fn members_page_lists_power_kills_squads_and_images() {
        let html = super::members_template_with(sample_roster())
            .render()
            .expect("members template");
        assert!(html.contains(">Members<"));
        assert!(html.contains("href=\"/members\""));
        assert!(html.contains("aria-current=\"page\""));
        assert!(html.contains("data-members-page"));
        assert!(html.contains("Alpha"));
        assert!(html.contains("1,000"));
        assert!(html.contains("42"));
        assert!(html.contains("Squad 1"));
        assert!(html.contains("member-squad-panel"));
        assert!(html.contains("Last seen"));
        assert!(html.contains("/static/faces/alpha.png"));
        assert!(html.contains("member-avatar is-letter"));
        assert!(html.contains(">B</span>"));
        assert!(html.contains("Player profile is missing. Power, sanctuary, kills, and squads are not shown from the alliance card."));
        assert!(!html.contains("Find a member"));
    }

    #[test]
    fn home_page_omits_alliance_snapshot() {
        let html = super::home_template().render().expect("home template");
        assert!(!html.contains("hero-stats"));
        assert!(!html.contains("data-home-leader"));
        assert!(!html.contains("data-home-power"));
        assert!(!html.contains("data-home-members"));
        assert!(!html.contains("Alliance snapshot"));
        assert!(!html.contains("Leader, power, and member count"));
    }

    #[test]
    fn home_page_includes_beginner_landing_and_mode_toggles() {
        let html = super::home_template().render().expect("home template");
        assert!(html.contains("data-mode-toggle"));
        assert!(html.contains("mode-switch-logo"));
        assert!(html.contains("mode-switch-menu"));
        assert!(html.contains("beginner-home"));
        assert!(html.contains("Today’s Alliance Duel Tasks"));
        assert!(html.contains("Era basics"));
        assert!(html.contains("Gift codes"));
        assert!(html.contains("Welcome to NED"));
        assert!(html.contains(">Home<"));
        assert!(html.contains(">Calendar<"));
        assert!(html.contains(">Duel<"));
        assert!(html.contains(">Events<"));
        assert!(html.contains(">All Era<"));
        assert!(html.contains(">Gift Codes<"));
        assert!(html.contains(">Members<"));
        assert!(html.contains(">FAQ<"));
        assert!(html.contains("ned-site-mode"));
    }

    #[test]
    fn beginner_duel_tables_show_task_screenshots_and_advanced_tables_do_not() {
        let html = super::home_template().render().expect("home template");
        let beginner = html
            .split("beginner-home")
            .nth(1)
            .and_then(|rest| rest.split("advanced-home").next())
            .expect("beginner landing");
        let advanced = html
            .split("advanced-home")
            .nth(1)
            .expect("advanced landing");

        assert!(beginner.contains("/static/duel/falcon-tower.jpg"));
        assert!(beginner.contains("/static/duel/gather.jpg"));
        assert!(beginner.contains("/static/duel/ur-caravan.jpg"));
        assert!(beginner.contains("/static/duel/survivor-recruit.jpg"));
        assert!(beginner.contains("/static/duel/hero-recruit.jpg"));
        assert!(beginner.contains("/static/duel/training-grounds.jpg"));
        assert!(beginner.contains("/static/duel/oaths-eye.jpg"));
        assert!(beginner.contains("Complete the Falcon Quest once"));
        assert!(beginner.contains("Harvest 100 Grain"));
        assert!(beginner.contains("Deploy a UR Caravan"));
        assert!(beginner.contains("Recruit a survivor once"));
        assert!(beginner.contains("Recruit heroes once"));
        assert!(beginner.contains("Use 1 min of training speedup"));
        assert!(beginner.contains("Oath's Eye raven screen"));
        assert!(!beginner.contains("joker-stats"));
        assert!(!beginner.contains("annie-stats"));

        assert!(!advanced.contains("/static/duel/"));
        assert!(!advanced.contains("duel-task-shot"));
        assert!(advanced.contains("Complete the Falcon Quest once"));
        assert!(advanced.contains("25,000"));
    }
}

#[cfg(test)]
mod duel_day_tests {
    use super::duel_number_at;
    use chrono::{TimeZone, Utc};

    #[test]
    fn duel_day_changes_at_server_midnight() {
        let before = Utc.with_ymd_and_hms(2026, 12, 26, 1, 59, 0).single().unwrap();
        let after = Utc.with_ymd_and_hms(2026, 12, 26, 2, 0, 0).single().unwrap();
        assert_eq!(duel_number_at(before), Some(5));
        assert_eq!(duel_number_at(after), Some(6));

        let monday_before = Utc.with_ymd_and_hms(2026, 12, 28, 1, 59, 0).single().unwrap();
        let monday_after = Utc.with_ymd_and_hms(2026, 12, 28, 2, 0, 0).single().unwrap();
        assert_eq!(duel_number_at(monday_before), None);
        assert_eq!(duel_number_at(monday_after), Some(1));
    }
}
