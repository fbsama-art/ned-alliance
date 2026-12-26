import { requireIdentity } from "../cursor/identity.js";
import { savedRoster } from "../lib/tracker-snapshot.js";

export async function GET(request) {
  const identity = await requireIdentity(request);
  if (identity instanceof Response) return identity;

  const body = await savedRoster();
  return Response.json(body, {
    headers: {
      "cache-control": "private, no-store",
    },
  });
}
