import { createServer } from "node:http";
import { createReadStream, existsSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { GET as adminGet, POST as adminPost } from "../api/admin.js";
import { GET as rankingsGet } from "../api/rankings.js";
import { GET as rosterGet } from "../api/roster.js";
import { GET as imageGet } from "../api/tracker-image.js";
import { GET as refreshGet } from "../api/tracker-refresh.js";
import { refreshTrackerSnapshot } from "../lib/tracker-refresh.js";

const root = join(process.cwd(), "public");
const port = Number(process.env.PORT || 4173);
const HOUR_MS = 60 * 60 * 1000;

const types = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};

function sendFile(response, file) {
  const type = types[extname(file)] || "application/octet-stream";
  response.writeHead(200, { "content-type": type });
  createReadStream(file).pipe(response);
}

function safeFile(urlPath) {
  const decoded = decodeURIComponent(urlPath.split("?")[0]);
  const relative = decoded === "/" ? "/index.html" : decoded;
  const cleaned = normalize(relative).replace(/^(\.\.[/\\])+/, "");
  const candidates = [
    join(root, cleaned),
    join(root, cleaned, "index.html"),
    join(root, `${cleaned}.html`),
  ];
  for (const candidate of candidates) {
    if (candidate.startsWith(root) && existsSync(candidate) && statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return join(root, "404.html");
}

async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks);
}

async function toWebRequest(request) {
  const host = request.headers.host || `127.0.0.1:${port}`;
  const url = `http://${host}${request.url}`;
  const method = request.method || "GET";
  const headers = new Headers();
  for (const [key, value] of Object.entries(request.headers)) {
    if (value == null) continue;
    headers.set(key, Array.isArray(value) ? value.join(", ") : value);
  }
  if (method === "GET" || method === "HEAD") {
    return new Request(url, { method, headers });
  }
  const body = await readBody(request);
  return new Request(url, { method, headers, body });
}

async function writeWebResponse(response, web) {
  const headers = {};
  web.headers.forEach((value, key) => {
    headers[key] = value;
  });
  const body = Buffer.from(await web.arrayBuffer());
  response.writeHead(web.status, headers);
  response.end(body);
}

async function runRefresh(label) {
  try {
    const result = await refreshTrackerSnapshot();
    console.log(`tracker refresh (${label}): ${result.reason}`);
  } catch (error) {
    console.error(`tracker refresh (${label}) failed`);
    console.error(error);
  }
}

const server = createServer(async (request, response) => {
  try {
    const path = (request.url || "/").split("?")[0];
    if (path === "/admin" || path === "/api/admin") {
      const webRequest = await toWebRequest(request);
      const web = request.method === "POST" ? await adminPost(webRequest) : await adminGet(webRequest);
      await writeWebResponse(response, web);
      return;
    }
    if (path === "/api/rankings") {
      await writeWebResponse(response, await rankingsGet());
      return;
    }
    if (path === "/api/roster") {
      await writeWebResponse(response, await rosterGet(await toWebRequest(request)));
      return;
    }
    if (path === "/api/tracker-refresh") {
      await writeWebResponse(response, await refreshGet(await toWebRequest(request)));
      return;
    }
    if (path === "/tracker-image" || path === "/api/tracker-image") {
      await writeWebResponse(response, await imageGet(await toWebRequest(request)));
      return;
    }
    sendFile(response, safeFile(request.url || "/"));
  } catch (error) {
    response.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
    response.end("The page could not be rendered.");
    console.error(error);
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`NED site listening on http://127.0.0.1:${port}`);
  void runRefresh("startup");
  setInterval(() => {
    void runRefresh("hourly");
  }, HOUR_MS);
});
