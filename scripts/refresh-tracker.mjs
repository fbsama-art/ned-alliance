import { refreshTrackerSnapshot } from "../lib/tracker-refresh.js";

const databaseUrl = process.env.DATABASE_URL?.trim() ?? "";
if (databaseUrl === "") {
  // A host build can briefly run before DATABASE_URL is set, and the platform
  // builds again. Local builds also have no production database.
  console.log("tracker refresh: skipped, DATABASE_URL is not set");
  process.exit(0);
}

// A publish must replace the saved snapshot even when the hourly window has
// not passed. Page opens still read the saved snapshot and do not call this.
const result = await refreshTrackerSnapshot({ force: true });
console.log(`tracker refresh: ${result.reason}`);
if (result.reason === "quota") {
  // The saved snapshot stays in place, so a used-up quota does not stop a publish.
  console.log("tracker refresh: every key is out of quota, keeping the saved snapshot");
} else if (!result.refreshed) {
  console.error(`tracker refresh failed: ${result.reason}`);
  process.exit(1);
}
