import { sql } from "./db.js";

const API = (process.env.LAP_API_BASE || "https://api.lastasylumtracker.com").replace(/\/$/, "");
const USER_AGENT = "Mozilla/5.0 (compatible; NED-Alliance-Guide/1.0)";

function apiKey() {
  const key = process.env.LAP_API_KEY;
  if (!key || !String(key).trim()) return "";
  return String(key).trim();
}

function rankOrder(rank) {
  if (rank === "R5") return 0;
  if (rank === "R4") return 1;
  if (rank === "R3") return 2;
  if (rank === "R2") return 3;
  if (rank === "R1") return 4;
  return 5;
}

function viewFromMembers(members, note) {
  const rows = members
    .map((member) => {
      const name = String(member.name || member.nick_name || "Unknown");
      const rank = member.rank_label ? String(member.rank_label) : "—";
      const active = Number(member.active);
      const score = Number.isFinite(active) ? active : null;
      return {
        name,
        rank,
        score,
        regular: score != null && score >= 700,
      };
    })
    .sort((left, right) => {
      const rank = rankOrder(left.rank) - rankOrder(right.rank);
      if (rank !== 0) return rank;
      return (right.score ?? -1) - (left.score ?? -1);
    });
  return { live: true, note, rows };
}

async function saveSnapshot(snapshot) {
  await sql(
    `insert into participation_snapshot (id, payload, saved_at)
     values (1, $1::jsonb, now())
     on conflict (id) do update set payload = excluded.payload, saved_at = now()`,
    [JSON.stringify(snapshot)],
  );
}

async function loadSnapshot() {
  const rows = await sql("select payload, saved_at from participation_snapshot where id = 1");
  if (!rows[0]?.payload) return null;
  const payload = rows[0].payload;
  return {
    live: false,
    note: payload.note || "Saved participation scores from the last tracker reading.",
    rows: Array.isArray(payload.rows) ? payload.rows : [],
    savedAt: rows[0].saved_at,
  };
}

export async function participationScores() {
  const key = apiKey();
  if (!key) {
    const saved = await loadSnapshot();
    if (saved) return saved;
    return {
      live: false,
      note: "The tracker key is not set on this server, so participation scores cannot be loaded.",
      rows: [],
    };
  }

  try {
    const response = await fetch(`${API}/v1/alliances/315/NED`, {
      headers: {
        Authorization: `Bearer ${key}`,
        Accept: "application/json",
        "User-Agent": USER_AGENT,
      },
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw new Error("tracker unavailable");
    const alliance = await response.json();
    const members = Array.isArray(alliance.members) ? alliance.members : [];
    const snapshot = viewFromMembers(
      members,
      "Weekly activity from the Last Asylum Tracker. The score resets Monday at 00:00 UTC. 700 or more means regular.",
    );
    await saveSnapshot(snapshot);
    return snapshot;
  } catch (_err) {
    const saved = await loadSnapshot();
    if (saved) {
      return {
        ...saved,
        note: "The tracker could not be read just now. These are the last saved participation scores.",
      };
    }
    return {
      live: false,
      note: "Participation scores could not be loaded from the tracker.",
      rows: [],
    };
  }
}
