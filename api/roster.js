import { requireIdentity } from "../cursor/identity.js";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { roster } = require("../lib/tracker-roster.js");

export async function GET(request) {
  const identity = await requireIdentity(request);
  if (identity instanceof Response) return identity;

  const body = await roster();
  return Response.json(body, {
    headers: {
      "cache-control": "private, no-store",
    },
  });
}
