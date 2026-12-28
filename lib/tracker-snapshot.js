import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { sql } from "./db.js";

function currentModulePath() {
  // Published Node functions compile these ESM .js files to CommonJS with Babel.
  if (typeof __filename === "string" && __filename) return __filename;
  return join(process.cwd(), "lib", "tracker-snapshot.js");
}

const require = createRequire(currentModulePath());
const { applyDisplayedPower } = require("./tracker-roster.js");

export const HOUR_MS = 60 * 60 * 1000;

function parseJson(value) {
  if (value == null) return null;
  if (typeof value === "string") {
    try {
      return JSON.parse(value);
    } catch (_err) {
      return null;
    }
  }
  return value;
}

export function hourPassed(when) {
  if (!when) return true;
  const timestamp = when instanceof Date ? when.getTime() : new Date(when).getTime();
  if (!Number.isFinite(timestamp)) return true;
  return Date.now() - timestamp >= HOUR_MS;
}

export function scoresMissing(participation) {
  const rows = participation?.rows;
  if (!Array.isArray(rows) || rows.length === 0) return true;
  return rows.some((row) => row == null || row.score == null);
}

export async function ensureSnapshotRow() {
  await sql(
    `insert into tracker_snapshot (id)
     values (1)
     on conflict (id) do nothing`,
  );
}

export async function loadTrackerSnapshot() {
  await ensureSnapshotRow();
  const rows = await sql(
    `select roster, participation, saved_at, attempted_at, quota_blocked_until, key_blocks, last_status
     from tracker_snapshot
     where id = 1`,
  );
  const row = rows[0];
  if (!row) return null;
  return {
    roster: parseJson(row.roster),
    participation: parseJson(row.participation),
    savedAt: row.saved_at,
    attemptedAt: row.attempted_at,
    quotaBlockedUntil: row.quota_blocked_until,
    keyBlocks: parseJson(row.key_blocks) ?? {},
    lastStatus: row.last_status,
  };
}

// One refresh may start per clock hour (UTC). Measuring an hour from the previous run
// would skip every second cron call, because each run finishes seconds after the hour.
// attempted_at is the start time, so only this claim sets it. The five minutes keep a
// run that crosses the hour from overlapping the next, and let a cut-off run expire.
export async function claimRefresh({ force = false } = {}) {
  await ensureSnapshotRow();
  const rows = await sql(
    `update tracker_snapshot
     set attempted_at = now(), last_status = 'refreshing'
     where id = 1
       and (
         $1::boolean
         or (
           attempted_at is null
           or (
             date_trunc('hour', attempted_at, 'UTC') < date_trunc('hour', now(), 'UTC')
             and (last_status is distinct from 'refreshing' or attempted_at <= now() - interval '5 minutes')
           )
         )
       )
     returning id`,
    [force],
  );
  return rows.length > 0;
}

export async function saveSuccessfulSnapshot({ roster, participation }) {
  await sql(
    `insert into tracker_snapshot (id, roster, participation, saved_at, attempted_at, quota_blocked_until, last_status)
     values (1, $1::jsonb, $2::jsonb, now(), now(), null, 'ok')
     on conflict (id) do update set
       roster = excluded.roster,
       participation = excluded.participation,
       saved_at = now(),
       quota_blocked_until = null,
       last_status = 'ok'`,
    [JSON.stringify(roster), JSON.stringify(participation)],
  );
  await sql(
    `insert into participation_snapshot (id, payload, saved_at)
     values (1, $1::jsonb, now())
     on conflict (id) do update set payload = excluded.payload, saved_at = now()`,
    [JSON.stringify(participation)],
  );
}

export async function saveFailedAttempt({ quotaBlockedUntil = null, status }) {
  await ensureSnapshotRow();
  await sql(
    `update tracker_snapshot
     set quota_blocked_until = coalesce($1::timestamptz, quota_blocked_until),
         last_status = $2
     where id = 1`,
    [quotaBlockedUntil, status],
  );
}

// Saved as soon as a key runs out, so the block survives a refresh that is cut off.
export async function saveKeyBlock(name, until) {
  await ensureSnapshotRow();
  await sql(
    `update tracker_snapshot
     set key_blocks = key_blocks || $1::jsonb
     where id = 1`,
    [JSON.stringify({ [name]: until })],
  );
}

export async function loadPublicRosterFile() {
  try {
    const saved = JSON.parse(await readFile("data/roster-public.json", "utf8"));
    if (saved?.roster?.live && Array.isArray(saved.roster.rows) && saved.roster.rows.length) {
      return saved.roster;
    }
  } catch (_err) {
    // Keep the last saved roster for admin scores and ranking portraits when the file is missing.
  }
  return null;
}

export function fallbackRoster() {
  return {
    live: false,
    leader: "IKS-HdeN",
    power: "3,911,802,018",
    members: "93 / 100",
    note: "Power and members are the figures recorded on 24 December 2026. They are not a live reading.",
    rows: [],
  };
}

export async function savedRoster() {
  const snapshot = await loadTrackerSnapshot();
  if (snapshot?.roster?.live && Array.isArray(snapshot.roster.rows) && snapshot.roster.rows.length) {
    return applyDisplayedPower(snapshot.roster);
  }
  const fromFile = await loadPublicRosterFile();
  if (fromFile) return applyDisplayedPower(fromFile);
  return fallbackRoster();
}

export async function loadLegacyParticipation() {
  const rows = await sql("select payload, saved_at from participation_snapshot where id = 1");
  if (!rows[0]?.payload) return null;
  const payload = parseJson(rows[0].payload);
  if (!payload) return null;
  return {
    live: false,
    note: payload.note || "Saved participation scores from the last tracker reading.",
    rows: Array.isArray(payload.rows) ? payload.rows : [],
    savedAt: rows[0].saved_at,
  };
}
