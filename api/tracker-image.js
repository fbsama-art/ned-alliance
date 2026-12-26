import { requireIdentity } from "../cursor/identity.js";
import { createRequire } from "node:module";
import { join } from "node:path";

function currentModulePath() {
  // Published Node functions compile these ESM .js files to CommonJS with Babel.
  // Babel leaves import.meta in the output, and CommonJS cannot parse it.
  if (typeof __filename === "string" && __filename) return __filename;
  return join(process.cwd(), "api", "tracker-image.js");
}

const require = createRequire(currentModulePath());
const { fetchImage } = require("../lib/tracker-roster.js");

export async function GET(request) {
  const identity = await requireIdentity(request);
  if (identity instanceof Response) return identity;

  const url = new URL(request.url);
  const src = url.searchParams.get("src") || "";
  try {
    const image = await fetchImage(src);
    return new Response(image.bytes, {
      headers: {
        "content-type": image.contentType,
        "cache-control": "private, max-age=3600",
      },
    });
  } catch (_err) {
    return new Response(null, { status: 404 });
  }
}
