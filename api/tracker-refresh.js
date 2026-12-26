import { timingSafeEqual } from "node:crypto";
import { requireIdentity } from "../cursor/identity.js";
import { refreshTrackerSnapshot } from "../lib/tracker-refresh.js";

function sameSecret(given, expected) {
  const left = Buffer.from(given);
  const right = Buffer.from(expected);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

function cronAuthorized(request) {
  // Only the host can know CRON_SECRET. Browser-supplied cron headers are not enough.
  const secret = process.env.CRON_SECRET?.trim() ?? "";
  if (secret === "") return false;
  const header = request.headers.get("authorization") || "";
  return sameSecret(header, `Bearer ${secret}`);
}

async function handleRefresh(request) {
  if (!cronAuthorized(request)) {
    const identity = await requireIdentity(request);
    if (identity instanceof Response) return identity;
  }

  const result = await refreshTrackerSnapshot();
  return Response.json(
    {
      refreshed: result.refreshed,
      reason: result.reason,
    },
    {
      headers: {
        "cache-control": "private, no-store",
      },
    },
  );
}

export async function GET(request) {
  return handleRefresh(request);
}

export async function POST(request) {
  return handleRefresh(request);
}
