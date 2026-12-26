import { requireIdentity } from "../cursor/identity.js";
import { createRequire } from "node:module";
import { join } from "node:path";

function currentModulePath() {
  // Published Node functions compile these ESM .js files to CommonJS with Babel.
  // Babel leaves import.meta in the output, and CommonJS cannot parse it.
  if (typeof __filename === "string" && __filename) return __filename;
  return join(process.cwd(), "api", "roster.js");
}

const require = createRequire(currentModulePath());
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
