import { refreshTrackerSnapshot } from "../lib/tracker-refresh.js";

const databaseUrl = process.env.DATABASE_URL?.trim() ?? "";
if (databaseUrl === "") {
  console.log("tracker refresh: skipped, DATABASE_URL is not set");
  process.exit(0);
}

const result = await refreshTrackerSnapshot();
console.log(`tracker refresh: ${result.reason}`);
