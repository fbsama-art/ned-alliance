import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { sql } from "./db.js";

function currentModulePath() {
  // Published Node functions compile these ESM .js files to CommonJS with Babel.
  // Babel leaves import.meta in the output, and CommonJS cannot parse it, so the
  // function crashes before any handler runs. __filename exists after that compile.
  if (typeof __filename === "string" && __filename) return __filename;
  return join(process.cwd(), "lib", "rankings-store.js");
}

const modulePath = currentModulePath();
const require = createRequire(modulePath);
const moduleDir = dirname(modulePath);

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function emptyBoard() {
  const days = {};
  for (let number = 1; number <= 6; number += 1) days[String(number)] = [];
  return { days, week: [] };
}

function cleanText(value, max) {
  return String(value ?? "")
    .trim()
    .slice(0, max);
}

function cleanEntries(entries) {
  if (!Array.isArray(entries)) return [];
  const rows = [];
  for (const entry of entries) {
    const name = cleanText(entry?.name, 40);
    const score = cleanText(entry?.score, 24);
    if (!name) continue;
    rows.push({ name, score });
    if (rows.length === 20) break;
  }
  return rows;
}

export function normalizeBoard(input) {
  const board = emptyBoard();
  const days = input?.days && typeof input.days === "object" ? input.days : {};
  for (let number = 1; number <= 6; number += 1) {
    board.days[String(number)] = cleanEntries(days[String(number)]);
  }
  board.week = cleanEntries(input?.week);
  return board;
}

export function boardFromForm(form) {
  const board = emptyBoard();
  for (let number = 1; number <= 6; number += 1) {
    board.days[String(number)] = entriesFromForm(form, `day-${number}`);
  }
  board.week = entriesFromForm(form, "week");
  return board;
}

function entriesFromForm(form, prefix) {
  const entries = [];
  for (let place = 1; place <= 20; place += 1) {
    const name = cleanText(form.get(`${prefix}-name-${place}`), 40);
    const score = cleanText(form.get(`${prefix}-score-${place}`), 24);
    if (!name) continue;
    entries.push({ name, score });
  }
  return entries;
}

async function seedBoard() {
  try {
    const text = await readFile("data/duel-rankings.json", "utf8");
    return normalizeBoard(JSON.parse(text));
  } catch (_err) {
    return emptyBoard();
  }
}

export async function loadBoard() {
  const rows = await sql("select payload from duel_rankings where id = 1");
  if (rows[0]?.payload) return normalizeBoard(rows[0].payload);
  const seeded = await seedBoard();
  await sql(
    "insert into duel_rankings (id, payload, updated_at) values (1, $1::jsonb, now()) on conflict (id) do nothing",
    [JSON.stringify(seeded)],
  );
  const again = await sql("select payload from duel_rankings where id = 1");
  return normalizeBoard(again[0]?.payload ?? seeded);
}

export async function saveBoard(board) {
  const payload = normalizeBoard(board);
  await sql(
    `insert into duel_rankings (id, payload, updated_at)
     values (1, $1::jsonb, now())
     on conflict (id) do update set payload = excluded.payload, updated_at = now()`,
    [JSON.stringify(payload)],
  );
  return payload;
}

function faceRecord(row) {
  const name = String(row?.name ?? "").trim();
  if (!name) return null;
  return {
    name,
    keys: Array.isArray(row?.keys) ? row.keys : [],
    avatar: String(row?.avatar ?? ""),
    frame: String(row?.frame ?? ""),
    initial: String(row?.initial ?? name.charAt(0).toUpperCase() ?? "?"),
  };
}

function rememberFace(faces, row) {
  const face = faceRecord(row);
  if (!face) return;
  const keys = new Set([face.name, ...face.keys].map((value) => String(value).trim().toLowerCase()).filter(Boolean));
  for (const key of keys) {
    const previous = faces.get(key);
    faces.set(key, {
      avatar: face.avatar || previous?.avatar || "",
      frame: face.frame || previous?.frame || "",
      initial: face.initial || previous?.initial || "?",
    });
  }
}

function loadSavedRoster() {
  const faces = [];
  try {
    const bundled = require("./rank-faces.json");
    if (Array.isArray(bundled)) faces.push(...bundled);
  } catch (_err) {
    // The compact face map is optional when the roster snapshot is present.
  }
  try {
    const saved = require("../data/roster-public.json");
    return {
      roster: saved?.roster,
      faces: [...faces, ...(saved?.faces ?? []), ...(saved?.roster?.rows ?? [])],
    };
  } catch (_err) {
    return faces.length ? { faces } : null;
  }
}

async function readSavedRosterFile() {
  const candidates = [
    join(moduleDir, "rank-faces.json"),
    join(moduleDir, "..", "data", "roster-public.json"),
    join(process.cwd(), "data", "roster-public.json"),
  ];
  for (const path of candidates) {
    try {
      const parsed = JSON.parse(await readFile(path, "utf8"));
      return Array.isArray(parsed) ? { faces: parsed } : parsed;
    } catch (_err) {
      // Try the next location. Published functions may not share the process cwd.
    }
  }
  return null;
}

async function liveRosterRows() {
  try {
    const { savedRoster } = await import("./tracker-snapshot.js");
    const loaded = await savedRoster();
    return Array.isArray(loaded?.rows) ? loaded.rows : [];
  } catch (_err) {
    return [];
  }
}

async function faceMap() {
  const faces = new Map();
  const saved = loadSavedRoster() ?? (await readSavedRosterFile());
  for (const row of saved?.roster?.rows ?? []) rememberFace(faces, row);
  for (const row of saved?.faces ?? []) rememberFace(faces, row);
  for (const row of await liveRosterRows()) rememberFace(faces, row);
  return faces;
}

function decorate(entries, faces) {
  return entries.map((entry, index) => {
    const face = faces.get(entry.name.toLowerCase());
    const initial = face?.initial || entry.name.charAt(0).toUpperCase() || "?";
    return {
      place: String(index + 1),
      name: entry.name,
      score: entry.score || "—",
      avatar: face?.avatar || "",
      frame: face?.frame || "",
      initial,
    };
  });
}

export async function publicBoard() {
  const board = await loadBoard();
  const faces = await faceMap();
  return {
    days: WEEKDAYS.map((weekday, index) => {
      const number = index + 1;
      return {
        number,
        weekday,
        rows: decorate(board.days[String(number)] ?? [], faces),
      };
    }),
    week: decorate(board.week, faces),
  };
}

export function editorSlots(entries) {
  return Array.from({ length: 20 }, (_, index) => {
    const entry = entries[index];
    return {
      place: String(index + 1),
      name: entry?.name ?? "",
      score: entry?.score ?? "",
    };
  });
}

export { WEEKDAYS };
