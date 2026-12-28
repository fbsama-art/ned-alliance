const fs = require("node:fs");
const path = require("node:path");

const API = "https://api.lastasylumtracker.com";
const USER_AGENT = "Mozilla/5.0 (compatible; NED-Alliance-Guide/1.0)";
const PROFILE_CONCURRENCY = 6;
// Tried in this order. Reports and saved state use these names, never the values.
const KEY_NAMES = ["LAP_API_KEY", "LAP_API_KEY_2", "LAP_API_KEY_3", "LAP_API_KEY_4", "LAP_API_KEY_5"];

function apiBase() {
  const base = process.env.LAP_API_BASE;
  if (!base || !String(base).trim()) return API;
  return String(base).trim().replace(/\/$/, "");
}

class TrackerError extends Error {
  constructor(message, { status = 0, quotaExceeded = false } = {}) {
    super(message);
    this.status = status;
    this.quotaExceeded = quotaExceeded;
  }
}

function remainingFrom(headers) {
  const raw = headers.get("x-ratelimit-remaining");
  if (raw == null || raw === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

function configuredKeys() {
  return KEY_NAMES
    .map((name) => ({ name, value: String(process.env[name] || "").trim() }))
    .filter((key) => key.value !== "");
}

// The tracker counts requests per UTC day and resets them at 00:00 UTC.
function nextQuotaReset(from = new Date()) {
  return new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate() + 1));
}

function keyBlocked(keyBlocks, name) {
  const until = new Date(keyBlocks?.[name] ?? 0).getTime();
  return Number.isFinite(until) && until > Date.now();
}

function allKeysBlocked(keyBlocks) {
  const keys = configuredKeys();
  return keys.length > 0 && keys.every((key) => keyBlocked(keyBlocks, key.name));
}

class KeyRing {
  constructor({ keyBlocks = {}, onExhausted = async () => {} } = {}) {
    this.keys = configuredKeys();
    this.keyBlocks = { ...keyBlocks };
    this.onExhausted = onExhausted;
    this.rejected = new Set();
  }

  next() {
    return this.keys.find((key) => !this.rejected.has(key.name) && !keyBlocked(this.keyBlocks, key.name));
  }

  async exhaust(key, sentAt) {
    if (keyBlocked(this.keyBlocks, key.name)) return;
    const until = nextQuotaReset(sentAt).toISOString();
    this.keyBlocks[key.name] = until;
    await this.onExhausted(key.name, until);
  }

  // A revoked or mistyped key must not stop the keys after it. It is tried again on the next refresh.
  reject(key) {
    this.rejected.add(key.name);
  }

  noKeyError(route) {
    const quotaExceeded = this.keys.some((key) => keyBlocked(this.keyBlocks, key.name));
    return new TrackerError(
      quotaExceeded ? `${route}: no tracker key has quota left` : `${route}: every tracker key was refused`,
      { status: quotaExceeded ? 429 : 401, quotaExceeded },
    );
  }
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

// A missing power is null. It is not treated as zero.
function memberPowerValue(value) {
  if (value == null) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const text = String(value).trim();
  if (text === "" || text === "—" || text === "-") return null;
  const digits = text.replace(/[^0-9]/g, "");
  if (!digits) return null;
  const parsed = Number(digits);
  return Number.isFinite(parsed) ? parsed : null;
}

function sumMemberPowers(rows) {
  let total = 0;
  const missing = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    const value = memberPowerValue(row && row.power);
    if (value == null) {
      missing.push(row && row.name ? String(row.name) : "Unknown");
      continue;
    }
    total += value;
  }
  return { total, missing };
}

function missingPowerNote(missing) {
  if (!missing.length) return "";
  return `Missing power for ${missing.join(", ")} was left out of the alliance total.`;
}

// Displayed alliance power is the sum of the current roster. The tracker card
// figure stays on card_power. A saved snapshot that still holds the card figure
// is rewritten here, so /api/roster shows the sum before the next refresh.
function applyDisplayedPower(roster) {
  if (!roster || typeof roster !== "object") return roster;
  const rows = Array.isArray(roster.rows) ? roster.rows : [];
  if (rows.length === 0) return roster;
  const { total, missing } = sumMemberPowers(rows);
  const displayed = formatNumber(total);
  const cardPower = roster.card_power || roster.power || "";
  let note = roster.note || "";
  const extra = missingPowerNote(missing);
  if (extra && !note.includes("was left out of the alliance total")) {
    note = note ? `${note} ${extra}` : extra;
  }
  return {
    ...roster,
    power: displayed,
    card_power: cardPower,
    missing_power: missing,
    note,
  };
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

async function getJson(ring, route) {
  for (;;) {
    const key = ring.next();
    if (!key) throw ring.noKeyError(route);
    const sentAt = new Date();
    const response = await fetch(`${apiBase()}${route}`, {
      headers: {
        Authorization: `Bearer ${key.value}`,
        Accept: "application/json",
        "User-Agent": USER_AGENT,
      },
      signal: AbortSignal.timeout(20000),
    });
    if (response.status === 429 || remainingFrom(response.headers) === 0) {
      await ring.exhaust(key, sentAt);
    }
    if (response.ok) return response.json();
    await response.body?.cancel();
    if (response.status === 401) ring.reject(key);
    if (response.status !== 429 && response.status !== 401) {
      throw new TrackerError(`${route} returned ${response.status}`, { status: response.status });
    }
  }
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
  // Wait for requests already in flight, so a failed reading does not outlive the refresh.
  const failed = (await Promise.allSettled(runners)).find((runner) => runner.status === "rejected");
  if (failed) throw failed.reason;
  return results;
}

function profileNote(updated) {
  const when = updated ? ` The alliance card was updated ${updated}.` : "";
  return `Member names and ranks come from the alliance card.${when} Power, sanctuary, kills, and squads come from each player profile. A free key still receives the tracker's stored copy. A Pro key is required for a live lookup. This page shows that saved copy, not a live lookup.`;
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

// A reading is complete or it is an error. When the last key runs out part way
// through, the caller keeps the previous snapshot instead of saving rows without squads.
async function loadTrackerReading(options) {
  const ring = new KeyRing(options);
  if (ring.keys.length === 0) {
    const error = new TrackerError(`${KEY_NAMES[0]} is not set`);
    error.code = "missing_key";
    throw error;
  }

  const alliance = await getJson(ring, "/v1/alliances/315/NED");
  const members = Array.isArray(alliance.members) ? alliance.members : [];
  const rows = await mapPool(members, PROFILE_CONCURRENCY, async (member) => {
    const name = member.name || member.nick_name || "Unknown";
    const rank = member.rank_label ? String(member.rank_label) : "—";
    // Power, sanctuary, kills, and squads come only from the player profile.
    // The alliance card is used for membership, rank, and the portrait.
    let sanctuary = "—";
    let powerValue = null;
    let kills = null;
    let squads = [];
    let top = null;
    let profileMissing = true;

    if (member.uid != null) {
      try {
        const player = await getJson(ring, `/v1/players/${member.uid}`);
        profileMissing = false;
        sanctuary = player.lv != null ? String(player.lv) : "—";
        powerValue = memberPowerValue(player.power);
        kills = player.kills;
        const recorded = Array.isArray(player.squads) ? player.squads.slice() : [];
        recorded.sort((left, right) => Number(left.squad || 0) - Number(right.squad || 0));
        top = topHero(recorded);
        squads = recorded.map(squadView);
      } catch (err) {
        if (err && err.quotaExceeded) throw err;
        // Leave the row marked missing. Do not copy alliance-card power or sanctuary.
      }
    }

    return {
      name,
      rank,
      sanctuary,
      power: powerValue == null ? "—" : formatNumber(powerValue),
      kills: kills != null ? formatNumber(Number(kills)) : "—",
      avatar: trackerImage(member.avatar_url),
      frame: trackerImage(member.frame_url),
      initial: name.charAt(0).toUpperCase() || "?",
      profileMissing,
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
  const note = profileNote(updated);
  const cardPower = memberPowerValue(alliance.power);

  return {
    roster: applyDisplayedPower({
      live: true,
      leader: alliance.leader_name || "IKS-HdeN",
      power: cardPower == null ? "" : formatNumber(cardPower),
      card_power: cardPower == null ? "" : formatNumber(cardPower),
      members: `${alliance.member_count != null ? alliance.member_count : rows.length} / ${alliance.capacity != null ? alliance.capacity : 100}`,
      note,
      rows,
    }),
    members,
    keyBlocks: ring.keyBlocks,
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
  allKeysBlocked,
  nextQuotaReset,
  fetchImage,
  allowedImage,
  TrackerError,
  fallbackRoster,
  applyDisplayedPower,
  sumMemberPowers,
  memberPowerValue,
};
