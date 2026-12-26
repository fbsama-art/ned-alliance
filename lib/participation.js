import {
  hourPassed,
  loadLegacyParticipation,
  loadTrackerSnapshot,
  scoresMissing,
} from "./tracker-snapshot.js";
import { refreshTrackerSnapshot } from "./tracker-refresh.js";

function savedView(participation, savedAt, note) {
  return {
    live: false,
    note: note || participation.note || "Saved participation scores from the last tracker reading.",
    rows: Array.isArray(participation.rows) ? participation.rows : [],
    savedAt,
  };
}

export async function participationScores() {
  const snapshot = await loadTrackerSnapshot();
  const current = snapshot?.participation;
  if (current && !scoresMissing(current)) {
    return savedView(current, snapshot.savedAt);
  }

  const legacy = current ? null : await loadLegacyParticipation();
  const shown = current
    ? savedView(
        current,
        snapshot.savedAt,
        "Saved participation scores from the last tracker reading.",
      )
    : legacy;

  const windowPassed = hourPassed(snapshot?.savedAt || snapshot?.attemptedAt || shown?.savedAt);
  if (scoresMissing(shown) && windowPassed) {
    await refreshTrackerSnapshot();
    const refreshed = await loadTrackerSnapshot();
    if (refreshed?.participation) {
      return savedView(refreshed.participation, refreshed.savedAt);
    }
  }

  if (shown) return shown;
  return {
    live: false,
    note: "Participation scores are not in the saved tracker snapshot yet.",
    rows: [],
  };
}
