import { requireIdentity } from "../cursor/identity.js";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

function currentModuleUrl() {
  // Published Node functions compile these ESM .js files to CommonJS, where
  // import.meta.url is empty. __filename is present after that compile.
  if (typeof __filename === "string" && __filename) return pathToFileURL(__filename).href;
  return import.meta.url;
}

const require = createRequire(currentModuleUrl());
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
