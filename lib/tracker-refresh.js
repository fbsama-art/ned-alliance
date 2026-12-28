import { createRequire } from "node:module";
import { join } from "node:path";
import {
  claimRefresh,
  loadTrackerSnapshot,
  saveFailedAttempt,
  saveKeyBlock,
  saveSuccessfulSnapshot,
} from "./tracker-snapshot.js";

function currentModulePath() {
  // Published Node functions compile these ESM .js files to CommonJS with Babel.
  // Babel leaves import.meta in the output, and CommonJS cannot parse it.
  if (typeof __filename === "string" && __filename) return __filename;
  return join(process.cwd(), "lib", "tracker-refresh.js");
}

const require = createRequire(currentModulePath());
const { allKeysBlocked, loadTrackerReading, nextQuotaReset } = require("./tracker-roster.js");

function rankOrder(rank) {
  if (rank === "R5") return 0;
  if (rank === "R4") return 1;
  if (rank === "R3") return 2;
  if (rank === "R2") return 3;
  if (rank === "R1") return 4;
  return 5;
}

export function participationFromMembers(members, note) {
  const rows = (Array.isArray(members) ? members : [])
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
  return {
    live: true,
    note:
      note ||
      "Weekly activity from the Last Asylum Tracker. The score resets Monday at 00:00 UTC. 700 or more means regular.",
    rows,
  };
}

export async function refreshTrackerSnapshot({ force = false } = {}) {
  const snapshot = await loadTrackerSnapshot();
  const keyBlocks = snapshot?.keyBlocks ?? {};
  if (allKeysBlocked(keyBlocks)) return { refreshed: false, reason: "quota", snapshot };

  const claimed = await claimRefresh({ force });
  if (!claimed) return { refreshed: false, reason: "not_due", snapshot };

  try {
    const reading = await loadTrackerReading({ keyBlocks, onExhausted: saveKeyBlock });
    const participation = participationFromMembers(reading.members);
    await saveSuccessfulSnapshot({
      roster: reading.roster,
      participation,
    });
    if (allKeysBlocked(reading.keyBlocks)) {
      await saveFailedAttempt({
        quotaBlockedUntil: nextQuotaReset().toISOString(),
        status: "quota",
      });
    }
    return {
      refreshed: true,
      reason: "ok",
      rosterRows: reading.roster.rows.length,
      participationRows: participation.rows.length,
    };
  } catch (error) {
    const quota = Boolean(error && error.quotaExceeded);
    const missingKey = error && error.code === "missing_key";
    await saveFailedAttempt({
      quotaBlockedUntil: quota ? nextQuotaReset().toISOString() : null,
      status: missingKey ? "missing_key" : quota ? "quota" : "error",
    });
    return {
      refreshed: false,
      reason: missingKey ? "missing_key" : quota ? "quota" : "error",
    };
  }
}
