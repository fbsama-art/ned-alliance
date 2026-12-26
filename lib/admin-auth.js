import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { sql } from "./db.js";

const COOKIE = "ned_admin";
const SESSION_MS = 12 * 60 * 60 * 1000;

function passwordConfigured() {
  return Boolean(process.env.ADMIN_PASSWORD && String(process.env.ADMIN_PASSWORD).trim());
}

function digest(value) {
  return createHash("sha256").update(String(value)).digest();
}

function passwordsMatch(given, expected) {
  const left = digest(given);
  const right = digest(expected);
  return timingSafeEqual(left, right);
}

function readCookie(request, name) {
  const header = request.headers.get("cookie") || "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return "";
}

function cookieHeader(token, request, maxAge) {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export function adminPasswordReady() {
  return passwordConfigured();
}

export function checkAdminPassword(given) {
  if (!passwordConfigured()) return false;
  return passwordsMatch(String(given ?? ""), String(process.env.ADMIN_PASSWORD).trim());
}

export async function createSession(request) {
  const token = randomBytes(32).toString("hex");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const expires = new Date(Date.now() + SESSION_MS).toISOString();
  await sql("delete from admin_sessions where expires_at <= now()");
  await sql("insert into admin_sessions (token_hash, expires_at) values ($1, $2)", [tokenHash, expires]);
  return cookieHeader(token, request, Math.floor(SESSION_MS / 1000));
}

export async function clearSession(request) {
  const token = readCookie(request, COOKIE);
  if (token) {
    const tokenHash = createHash("sha256").update(token).digest("hex");
    await sql("delete from admin_sessions where token_hash = $1", [tokenHash]);
  }
  return cookieHeader("", request, 0);
}

export async function hasAdminSession(request) {
  const token = readCookie(request, COOKIE);
  if (!token) return false;
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const rows = await sql(
    "select token_hash from admin_sessions where token_hash = $1 and expires_at > now()",
    [tokenHash],
  );
  return rows.length > 0;
}
