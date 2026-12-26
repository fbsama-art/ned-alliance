import { savedRoster } from "../lib/tracker-snapshot.js";

export async function GET() {
  const body = await savedRoster();
  return Response.json(body, {
    headers: {
      "cache-control": "private, no-store",
    },
  });
}
