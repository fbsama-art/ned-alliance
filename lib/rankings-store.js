import { readFile } from "node:fs/promises";
import { sql } from "./db.js";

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

async function faceMap() {
  const faces = new Map();
  try {
    const saved = JSON.parse(await readFile("data/roster-public.json", "utf8"));
    for (const row of saved?.roster?.rows ?? []) {
      const name = String(row?.name ?? "").trim();
      if (!name) continue;
      faces.set(name.toLowerCase(), {
        avatar: String(row.avatar ?? ""),
        frame: String(row.frame ?? ""),
        initial: String(row.initial ?? name.charAt(0).toUpperCase() ?? "?"),
      });
    }
  } catch (_err) {
    // The public ranking still works with letter avatars when the roster file is missing.
  }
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
