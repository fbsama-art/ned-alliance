const fs = require("node:fs");
const path = require("node:path");

const API = "https://api.lastasylumtracker.com";
const USER_AGENT = "Mozilla/5.0 (compatible; NED-Alliance-Guide/1.0)";
const PROFILE_CONCURRENCY = 6;

function apiBase() {
  const base = process.env.LAP_API_BASE;
  if (!base || !String(base).trim()) return API;
  return String(base).trim().replace(/\/$/, "");
}

class TrackerError extends Error {
  constructor(message, { status = 0, remaining = null, quotaExceeded = false } = {}) {
    super(message);
    this.status = status;
    this.remaining = remaining;
    this.quotaExceeded = quotaExceeded;
  }
}

function remainingFrom(headers) {
  const raw = headers.get("x-ratelimit-remaining");
  if (raw == null || raw === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

function apiKey() {
  const key = process.env.LAP_API_KEY;
  if (!key || !String(key).trim()) return "";
  return String(key).trim();
}

function formatNumber(value) {
  const digits = String(value);
  let out = "";
  for (let index = 0; index < digits.length; index += 1) {
    if (index > 0 && (digits.length - index) % 3 === 0) out += ",";
    out += digits[index];
  }
  return out;
}

function parseNumber(value) {
  const digits = String(value || "").replace(/[^0-9]/g, "");
  return digits ? Number(digits) : 0;
}

function formatUtc(timestamp) {
  const seconds = Math.trunc(Number(timestamp));
  if (!Number.isFinite(seconds)) return "";
  const when = new Date(seconds * 1000);
  if (Number.isNaN(when.getTime())) return "";
  const months = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
  ];
  const day = String(when.getUTCDate()).padStart(2, "0");
  const hour = String(when.getUTCHours()).padStart(2, "0");
  const minute = String(when.getUTCMinutes()).padStart(2, "0");
  return `${day} ${months[when.getUTCMonth()]} ${when.getUTCFullYear()}, ${hour}:${minute} UTC`;
}

function compactPower(value) {
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return String(value);
}

function rankOrder(rank) {
  if (rank === "R5") return 0;
  if (rank === "R4") return 1;
  if (rank === "R3") return 2;
  if (rank === "R2") return 3;
  if (rank === "R1") return 4;
  return 5;
}

function allowedImage(url) {
  return url.startsWith("https://lastasylumtracker.com/static/")
    || url.startsWith("https://phs-image.globallap.com/");
}

function faceFileName(absolute) {
  let raw = "";
  if (absolute.startsWith("https://phs-image.globallap.com/")) {
    raw = `lap-${absolute.slice("https://phs-image.globallap.com/".length)}`;
  } else if (absolute.startsWith("https://lastasylumtracker.com/static/")) {
    raw = `trk-${absolute.slice("https://lastasylumtracker.com/static/".length).replaceAll("/", "-")}`;
  } else {
    return "";
  }
  return /^[A-Za-z0-9._-]+$/.test(raw) ? raw : "";
}

function localFace(absolute) {
  const name = faceFileName(absolute);
  if (!name) return "";
  const candidates = [
    path.join(process.cwd(), "static", "faces", name),
    path.join(process.cwd(), "public", "static", "faces", name),
  ];
  return candidates.some((file) => fs.existsSync(file)) ? `/static/faces/${name}` : "";
}

function trackerImage(url) {
  if (!url || !String(url).trim()) return "";
  const raw = String(url).trim();
  if (raw.startsWith("/static/faces/")) return raw;
  if (raw.startsWith("/tracker-image?src=")) {
    return trackerImage(decodeURIComponent(raw.slice("/tracker-image?src=".length)));
  }
  let absolute = "";
  if (raw.startsWith("https://")) absolute = raw;
  else if (raw.startsWith("/") && !raw.startsWith("//")) absolute = `https://lastasylumtracker.com${raw}`;
  else return "";
  if (!allowedImage(absolute)) return "";
  return localFace(absolute) || `/tracker-image?src=${encodeURIComponent(absolute)}`;
}

function heroImage(id) {
  if (!id) return "";
  const relative = path.join("static", "heroes", `${id}.png`);
  const candidates = [
    path.join(process.cwd(), relative),
    path.join(process.cwd(), "public", relative),
  ];
  return candidates.some((file) => fs.existsSync(file)) ? `/static/heroes/${id}.png` : "";
}

function heroView(hero) {
  const name = hero && hero.name ? String(hero.name) : "Hero";
  const stars = Math.floor(Number(hero && hero.star ? hero.star : 0) / 5);
  const qualityValue = Number(hero && hero.q ? hero.q : 0);
  let quality = "";
  if (qualityValue >= 5) quality = "q5";
  else if (qualityValue === 4) quality = "q4";
  else if (qualityValue === 3) quality = "q3";
  return {
    image: heroImage(hero && hero.id),
    level: hero && hero.lv != null ? String(hero.lv) : "—",
    stars: stars > 0 ? String(stars) : "",
    quality,
    awaken: hero && hero.awaken > 0 ? String(hero.awaken) : "",
    tier: hero && hero.tier > 0 ? String(hero.tier) : "",
    initial: name.charAt(0).toUpperCase() || "?",
    name,
  };
}

function heroRank(hero) {
  const quality = Number(hero && hero.q ? hero.q : 0);
  const stars = Math.floor(Number(hero && hero.star ? hero.star : 0) / 5);
  const level = Number(hero && hero.lv ? hero.lv : 0);
  const awaken = Number(hero && hero.awaken ? hero.awaken : 0);
  return quality * 100_000_000 + stars * 1_000_000 + level * 100 + awaken;
}

function topHero(squads) {
  let best = null;
  for (const squad of squads) {
    const number = Number(squad && squad.squad ? squad.squad : 0);
    for (const hero of (squad && squad.heroes) || []) {
      const rank = heroRank(hero);
      if (!best || rank > best.rank) best = { hero, squad: number, rank };
    }
  }
  if (!best) return null;
  const view = heroView(best.hero);
  const bits = [`Level ${view.level}`];
  if (view.stars) bits.push(`${view.stars} stars`);
  if (view.awaken) bits.push(`Awakening ${view.awaken}`);
  if (view.tier) bits.push(`T${view.tier}`);
  bits.push(`in Squad ${best.squad}`);
  return { hero: view, detail: bits.join(" · ") };
}

function troopView(troop) {
  const tier = Number(troop && troop.tier);
  const count = Number(troop && troop.n);
  if (!Number.isInteger(tier) || tier < 1 || tier > 10 || !Number.isFinite(count) || count <= 0) {
    return null;
  }
  return {
    tier: String(tier),
    count: formatNumber(count),
    image: `/static/troops/t${tier}.png`,
  };
}

function squadView(squad) {
  const heroes = ((squad && squad.heroes) || []).map(heroView);
  const soldiers = Number(squad && squad.soldiers ? squad.soldiers : 0);
  const load = Number(squad && squad.soldier_load ? squad.soldier_load : 0);
  let troopText = "—";
  if (load > 0) troopText = `${formatNumber(soldiers)} / ${formatNumber(load)}`;
  else if (squad && squad.soldiers != null) troopText = formatNumber(soldiers);
  let troopPct = "0";
  if (load > 0) {
    troopPct = String(Math.min(100, Math.max(4, Math.round((soldiers / load) * 100))));
  }
  const troops = ((squad && squad.troops) || [])
    .map(troopView)
    .filter(Boolean)
    .sort((left, right) => Number(right.tier) - Number(left.tier));
  const number = Number(squad && squad.squad ? squad.squad : 0);
  return {
    number: String(number),
    label: `Squad ${number}`,
    power: squad && squad.power != null ? compactPower(Number(squad.power)) : "—",
    troopText,
    troopPct,
    hasLoad: load > 0,
    troops,
    heroes,
    seen: squad && squad.seen_at != null && formatUtc(squad.seen_at)
      ? formatUtc(squad.seen_at)
      : "date unknown",
  };
}

async function getJson(key, route) {
  const response = await fetch(`${apiBase()}${route}`, {
    headers: {
      Authorization: `Bearer ${key}`,
      Accept: "application/json",
      "User-Agent": USER_AGENT,
    },
    signal: AbortSignal.timeout(20000),
  });
  const remaining = remainingFrom(response.headers);
  if (response.status === 429) {
    throw new TrackerError(`${route} returned ${response.status}`, {
      status: response.status,
      remaining,
      quotaExceeded: true,
    });
  }
  if (!response.ok) {
    throw new TrackerError(`${route} returned ${response.status}`, {
      status: response.status,
      remaining,
    });
  }
  return { body: await response.json(), remaining };
}

async function mapPool(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  async function run() {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await worker(items[index], index);
    }
  }
  const runners = Array.from({ length: Math.min(limit, items.length) }, () => run());
  await Promise.all(runners);
  return results;
}

function fallbackRoster() {
  return {
    live: false,
    leader: "IKS-HdeN",
    power: "3,911,802,018",
    members: "93 / 100",
    note: "Power and members are the figures recorded on 24 December 2026. They are not a live reading.",
    rows: [],
  };
}

async function loadTrackerReading() {
  const key = apiKey();
  if (!key) {
    const error = new TrackerError("LAP_API_KEY is not set");
    error.code = "missing_key";
    throw error;
  }

  const allianceResult = await getJson(key, "/v1/alliances/315/NED");
  const alliance = allianceResult.body;
  const members = Array.isArray(alliance.members) ? alliance.members : [];
  let remaining = allianceResult.remaining;
  let stopProfiles = remaining === 0;
  const rows = await mapPool(members, PROFILE_CONCURRENCY, async (member) => {
    const name = member.name || member.nick_name || "Unknown";
    const rank = member.rank_label ? String(member.rank_label) : "—";
    const sanctuary = member.lv != null ? String(member.lv) : "—";
    const powerValue = Number(member.power || 0);
    let kills = member.kills;
    let squads = [];
    let top = null;

    if (member.uid != null && !stopProfiles) {
      try {
        const playerResult = await getJson(key, `/v1/players/${member.uid}`);
        const player = playerResult.body;
        if (playerResult.remaining != null) remaining = playerResult.remaining;
        if (remaining === 0) stopProfiles = true;
        if (player.kills != null) kills = player.kills;
        const recorded = Array.isArray(player.squads) ? player.squads.slice() : [];
        recorded.sort((left, right) => Number(left.squad || 0) - Number(right.squad || 0));
        top = topHero(recorded);
        squads = recorded.map(squadView);
      } catch (err) {
        if (err && err.quotaExceeded) stopProfiles = true;
        // Keep the alliance-card row when one profile cannot be read.
      }
    }

    return {
      name,
      rank,
      sanctuary,
      power: formatNumber(powerValue),
      kills: kills != null ? formatNumber(Number(kills)) : "—",
      avatar: trackerImage(member.avatar_url),
      frame: trackerImage(member.frame_url),
      initial: name.charAt(0).toUpperCase() || "?",
      hasTopHero: Boolean(top),
      topHero: top || { hero: heroView({}), detail: "" },
      squads,
      search: `${name} ${rank} ${sanctuary}`.toLowerCase(),
    };
  });

  rows.sort((left, right) => {
    const rank = rankOrder(left.rank) - rankOrder(right.rank);
    if (rank !== 0) return rank;
    return parseNumber(right.power) - parseNumber(left.power);
  });

  const updated = alliance.updated_at != null ? formatUtc(alliance.updated_at) : "";
  const note = updated
    ? `Tracker copy of the alliance card, updated ${updated}. This is the stored reading, not a live lookup. Squad lines come from each player profile and can be older.`
    : "Tracker copy of the alliance card. This is the stored reading, not a live lookup.";

  return {
    roster: {
      live: true,
      leader: alliance.leader_name || "IKS-HdeN",
      power: formatNumber(Number(alliance.power || 0)),
      members: `${alliance.member_count != null ? alliance.member_count : rows.length} / ${alliance.capacity != null ? alliance.capacity : 100}`,
      note,
      rows,
    },
    members,
    remaining,
  };
}

async function fetchImage(url) {
  if (!allowedImage(url)) {
    const error = new Error("image host is not allowed");
    error.status = 404;
    throw error;
  }
  const response = await fetch(url, {
    headers: { "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) {
    const error = new Error("image lookup failed");
    error.status = 404;
    throw error;
  }
  const contentType = response.headers.get("content-type") || "application/octet-stream";
  if (!contentType.startsWith("image/")) {
    const error = new Error("response is not an image");
    error.status = 404;
    throw error;
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > 2_000_000) {
    const error = new Error("image is too large");
    error.status = 404;
    throw error;
  }
  return { bytes, contentType };
}

module.exports = {
  loadTrackerReading,
  fetchImage,
  allowedImage,
  TrackerError,
  fallbackRoster,
};
