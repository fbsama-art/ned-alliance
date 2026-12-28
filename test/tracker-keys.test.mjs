import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, beforeEach, test } from "node:test";

const NAMES = ["LAP_API_KEY", "LAP_API_KEY_2", "LAP_API_KEY_3", "LAP_API_KEY_4", "LAP_API_KEY_5"];
const VALUES = ["value-one", "value-two", "value-three", "value-four", "value-five"];
const MEMBERS = 8;

// Production mode with no DATABASE_URL gives lib/db.js an in-memory database.
process.env.NODE_ENV = "production";
delete process.env.DATABASE_URL;
delete process.env.CURSOR_APP_ID;

const quota = new Map();
const refused = new Set();
let calls = [];
let leader = "Alpha";
let duringRefresh = async () => {};
let server;
let sql;
let refreshTrackerSnapshot;
let refreshRoute;
let rosterRoute;

before(async () => {
  server = createServer(async (request, response) => {
    // Port scanners on a dev machine also reach this server.
    if (!request.url.startsWith("/v1/")) return response.writeHead(404).end();
    const key = (request.headers.authorization || "").replace("Bearer ", "");
    calls.push(key);
    const send = (status, body, headers = {}) => {
      response.writeHead(status, { "content-type": "application/json", ...headers });
      response.end(JSON.stringify(body));
    };
    if (refused.has(key)) return send(401, { detail: "invalid_api_key" });
    const left = quota.get(key) ?? 1000;
    if (left === 0) return send(429, { quota: { remaining: 0 } }, { "x-ratelimit-remaining": "0" });
    quota.set(key, left - 1);
    const headers = { "x-ratelimit-remaining": String(left - 1) };
    if (request.url === "/v1/alliances/315/NED") {
      await duringRefresh();
      const members = Array.from({ length: MEMBERS }, (_, index) => ({
        uid: index + 1, name: `Member ${index + 1}`, rank_label: "R1", lv: 27, power: 100, active: 700,
      }));
      return send(200, { leader_name: leader, power: 1000, member_count: MEMBERS, members }, headers);
    }
    return send(200, { lv: 27, power: 100, kills: 9, squads: [{ squad: 1, power: 10, heroes: [{ id: 1, name: "Hero" }] }] }, headers);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  process.env.LAP_API_BASE = `http://127.0.0.1:${server.address().port}`;
  process.env.CRON_SECRET = "test-cron-secret";
  ({ sql } = await import("../lib/db.js"));
  // Shadows now() so a test can set the database time. A null time is the real clock.
  await sql("create table public.test_clock as select null::timestamptz as at");
  await sql(`create function public.now() returns timestamptz language sql as
    'select coalesce((select at from public.test_clock), pg_catalog.now())'`);
  await sql("set search_path = public, pg_catalog");
  ({ refreshTrackerSnapshot } = await import("../lib/tracker-refresh.js"));
  ({ GET: refreshRoute } = await import("../api/tracker-refresh.js"));
  ({ GET: rosterRoute } = await import("../api/roster.js"));
});

after(() => server.close());

beforeEach(async () => {
  quota.clear();
  refused.clear();
  calls = [];
  leader = "Alpha";
  duringRefresh = async () => {};
  setKeys(VALUES);
  await setClock(null);
  await sql("delete from tracker_snapshot");
});

function setKeys(values) {
  NAMES.forEach((name, index) => {
    process.env[name] = values[index] ?? "";
  });
}

const setClock = (at) => sql("update public.test_clock set at = $1::timestamptz", [at]);

// Runs the refresh route the way the hourly cron calls it.
async function cronAt(startedAt, finishedAt) {
  await setClock(startedAt);
  duringRefresh = () => setClock(finishedAt);
  const response = await refreshRoute(
    new Request("http://site.test/api/tracker-refresh", { headers: { authorization: "Bearer test-cron-secret" } }),
  );
  return (await response.json()).reason;
}

const keysUsed = () => [...new Set(calls)];
const publicRoster = async () => (await rosterRoute()).json();
const savedRow = async () => (await sql("select * from tracker_snapshot where id = 1"))[0];

test("a key that hits its quota mid-refresh hands over to the next one", async () => {
  quota.set("value-one", 0);
  quota.set("value-two", 4);

  assert.equal((await refreshTrackerSnapshot()).reason, "ok");
  assert.deepEqual(keysUsed(), ["value-one", "value-two", "value-three"]);
  const roster = await publicRoster();
  assert.equal(roster.rows.length, MEMBERS);
  assert.ok(roster.rows.every((row) => row.squads.length === 1));

  const row = await savedRow();
  assert.deepEqual(Object.keys(row.key_blocks).sort(), ["LAP_API_KEY", "LAP_API_KEY_2"]);
  const now = new Date();
  const midnight = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  assert.equal(row.key_blocks.LAP_API_KEY, midnight.toISOString());
  assert.ok(!VALUES.some((value) => JSON.stringify(row).includes(value)));

  calls = [];
  assert.equal((await refreshTrackerSnapshot({ force: true })).reason, "ok");
  assert.deepEqual(keysUsed(), ["value-three"]);
});

test("empty keys are skipped", async () => {
  setKeys(["", "value-two", "   ", "", "value-five"]);
  quota.set("value-two", 0);
  assert.equal((await refreshTrackerSnapshot()).reason, "ok");
  assert.deepEqual(keysUsed(), ["value-two", "value-five"]);
});

test("no keys at all reports a missing key without a call", async () => {
  setKeys([]);
  assert.equal((await refreshTrackerSnapshot()).reason, "missing_key");
  assert.equal(calls.length, 0);
});

test("a refused key is skipped without being marked as exhausted", async () => {
  refused.add("value-one");
  assert.equal((await refreshTrackerSnapshot()).reason, "ok");
  assert.deepEqual(keysUsed(), ["value-one", "value-two"]);
  assert.deepEqual((await savedRow()).key_blocks, {});
});

test("all keys exhausted keeps the last snapshot and stops calling until the reset", async () => {
  await refreshTrackerSnapshot();
  const before = await publicRoster();
  assert.equal(before.leader, "Alpha");

  // The alliance card and a few profiles still work, then the last key runs out.
  leader = "Bravo";
  VALUES.forEach((value) => quota.set(value, 0));
  quota.set("value-five", 4);
  assert.equal((await refreshTrackerSnapshot({ force: true })).reason, "quota");
  assert.deepEqual(keysUsed(), VALUES);
  assert.deepEqual(await publicRoster(), before);
  assert.equal(Object.keys((await savedRow()).key_blocks).length, 5);

  calls = [];
  await sql("update tracker_snapshot set saved_at = now() - interval '2 hours', attempted_at = now() - interval '2 hours'");
  const cron = await refreshRoute(
    new Request("http://site.test/api/tracker-refresh", { headers: { authorization: "Bearer test-cron-secret" } }),
  );
  assert.deepEqual(await cron.json(), { refreshed: false, reason: "quota" });
  assert.equal((await refreshTrackerSnapshot({ force: true })).reason, "quota");
  assert.equal(calls.length, 0);
  assert.deepEqual(await publicRoster(), before);

  const past = new Date(Date.now() - 1000).toISOString();
  await sql("update tracker_snapshot set key_blocks = $1::jsonb", [
    JSON.stringify(Object.fromEntries(NAMES.map((name) => [name, past]))),
  ]);
  quota.clear();
  assert.equal((await refreshTrackerSnapshot()).reason, "ok");
  assert.deepEqual(keysUsed(), ["value-one"]);
  assert.equal((await publicRoster()).leader, "Bravo");
});

test("adding a key lifts the stop left by the previous keys", async () => {
  setKeys(["value-one"]);
  quota.set("value-one", 0);
  assert.equal((await refreshTrackerSnapshot()).reason, "quota");
  setKeys(["value-one", "value-two"]);
  calls = [];
  assert.equal((await refreshTrackerSnapshot({ force: true })).reason, "ok");
  assert.deepEqual(keysUsed(), ["value-two"]);
});

test("each hourly run refreshes when it starts less than an hour after the last one finished", async () => {
  assert.equal(await cronAt("2026-12-28T14:00:05Z", "2026-12-28T14:00:40Z"), "ok");
  assert.equal(await cronAt("2026-12-28T15:00:02Z", "2026-12-28T15:00:45Z"), "ok");
  assert.equal(await cronAt("2026-12-28T16:00:20Z", "2026-12-28T16:00:50Z"), "ok");
  assert.equal(calls.length, 3 * (1 + MEMBERS));
});

test("a failed run does not delay the next hourly run", async () => {
  VALUES.forEach((value) => refused.add(value));
  assert.equal(await cronAt("2026-12-28T14:00:05Z"), "error");
  assert.equal(await cronAt("2026-12-28T14:30:00Z"), "not_due");
  refused.clear();
  assert.equal(await cronAt("2026-12-28T15:00:02Z", "2026-12-28T15:00:40Z"), "ok");
});

test("repeated and overlapping calls refresh once in the same hour", async () => {
  await setClock("2026-12-28T14:00:05Z");
  const results = await Promise.all(Array.from({ length: 4 }, () => refreshTrackerSnapshot()));
  assert.deepEqual(results.map((result) => result.reason).sort(), ["not_due", "not_due", "not_due", "ok"]);
  assert.equal(await cronAt("2026-12-28T14:00:50Z"), "not_due");
  assert.equal(await cronAt("2026-12-28T14:59:59Z"), "not_due");
  assert.equal(calls.length, 1 + MEMBERS);
});

test("a run still going when the hour changes is not joined by a second one", async () => {
  await setClock("2026-12-28T14:59:50Z");
  let overlapping;
  duringRefresh = async () => {
    await setClock("2026-12-28T15:00:05Z");
    overlapping = await refreshTrackerSnapshot();
  };
  assert.equal((await refreshTrackerSnapshot()).reason, "ok");
  assert.equal(overlapping.reason, "not_due");
  assert.equal(calls.length, 1 + MEMBERS);
  assert.equal(await cronAt("2026-12-28T16:00:02Z", "2026-12-28T16:00:40Z"), "ok");
});

test("a run that was cut off does not block the next hour", async () => {
  await sql("insert into tracker_snapshot (id, attempted_at, last_status) values (1, '2026-12-28T14:00:05Z', 'refreshing')");
  assert.equal(await cronAt("2026-12-28T15:00:02Z", "2026-12-28T15:00:40Z"), "ok");
});
