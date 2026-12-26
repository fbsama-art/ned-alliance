import { requireIdentity } from "../cursor/identity.js";
import { refreshTrackerSnapshot } from "../lib/tracker-refresh.js";

function cronRequest(request) {
  const agent = request.headers.get("user-agent") || "";
  return Boolean(request.headers.get("x-vercel-cron-schedule")) || agent.startsWith("vercel-cron/");
}

export async function GET(request) {
  if (!cronRequest(request)) {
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
