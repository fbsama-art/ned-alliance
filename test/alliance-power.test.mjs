import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { after, before, beforeEach, test } from "node:test";

const require = createRequire(import.meta.url);
const { applyDisplayedPower, memberPowerValue, sumMemberPowers } = require("../lib/tracker-roster.js");

process.env.NODE_ENV = "production";
delete process.env.DATABASE_URL;
delete process.env.CURSOR_APP_ID;

let alliance = {
  leader_name: "Alpha",
  power: 9999,
  member_count: 2,
  capacity: 100,
  updated_at: 1798072350,
  members: [
    { uid: 1, name: "Alpha", rank_label: "R5", lv: 27, power: 1000, active: 700 },
    { uid: 2, name: "Bravo", rank_label: "R4", lv: 26, power: 2500, active: 700 },
  ],
};
let profiles = {
  1: { lv: 27, power: 1000, kills: 9, squads: [{ squad: 1, power: 10, heroes: [{ id: 1, name: "Hero" }] }] },
  2: { lv: 26, power: 2500, kills: 9, squads: [{ squad: 1, power: 10, heroes: [{ id: 1, name: "Hero" }] }] },
};
let server;
let sql;
let refreshTrackerSnapshot;
let rosterRoute;

before(async () => {
  server = createServer((request, response) => {
    if (!request.url.startsWith("/v1/")) return response.writeHead(404).end();
    const send = (status, body) => {
      response.writeHead(status, {
        "content-type": "application/json",
        "x-ratelimit-remaining": "900",
      });
      response.end(JSON.stringify(body));
    };
    if (request.url === "/v1/alliances/315/NED") return send(200, alliance);
    const uid = Number(String(request.url).slice("/v1/players/".length));
    if (profiles[uid] === "missing") return send(404, { detail: "not_found" });
    return send(200, profiles[uid] || { kills: 9, squads: [] });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  process.env.LAP_API_BASE = `http://127.0.0.1:${server.address().port}`;
  process.env.LAP_API_KEY = "value-one";
  ({ sql } = await import("../lib/db.js"));
  ({ refreshTrackerSnapshot } = await import("../lib/tracker-refresh.js"));
  ({ GET: rosterRoute } = await import("../api/roster.js"));
});

after(() => server.close());

beforeEach(async () => {
  alliance = {
    leader_name: "Alpha",
    power: 9999,
    member_count: 2,
    capacity: 100,
    updated_at: 1798072350,
    members: [
      { uid: 1, name: "Alpha", rank_label: "R5", lv: 27, power: 1000, active: 700 },
      { uid: 2, name: "Bravo", rank_label: "R4", lv: 26, power: 2500, active: 700 },
    ],
  };
  profiles = {
    1: { lv: 27, power: 1000, kills: 9, squads: [{ squad: 1, power: 10, heroes: [{ id: 1, name: "Hero" }] }] },
    2: { lv: 26, power: 2500, kills: 9, squads: [{ squad: 1, power: 10, heroes: [{ id: 1, name: "Hero" }] }] },
  };
  await sql("delete from tracker_snapshot");
});

const publicRoster = async () => (await rosterRoute()).json();

test("member power value treats a missing reading as absent, not zero", () => {
  assert.equal(memberPowerValue(null), null);
  assert.equal(memberPowerValue(undefined), null);
  assert.equal(memberPowerValue(""), null);
  assert.equal(memberPowerValue("—"), null);
  assert.equal(memberPowerValue(0), 0);
  assert.equal(memberPowerValue("1,000"), 1000);
});

test("the alliance total is the sum of member powers, not the card figure", async () => {
  assert.equal((await refreshTrackerSnapshot()).reason, "ok");
  const roster = await publicRoster();
  assert.equal(roster.power, "3,500");
  assert.equal(roster.card_power, "9,999");
  assert.deepEqual(roster.missing_power, []);
  assert.deepEqual(roster.rows.map((row) => row.power).sort(), ["1,000", "2,500"]);
});

test("a roster change updates the summed alliance power", async () => {
  assert.equal((await refreshTrackerSnapshot()).reason, "ok");
  assert.equal((await publicRoster()).power, "3,500");

  alliance = {
    leader_name: "Charlie",
    power: 50,
    member_count: 2,
    capacity: 100,
    updated_at: 1798072350,
    members: [
      { uid: 1, name: "Alpha", rank_label: "R5", lv: 27, power: 1000, active: 700 },
      { uid: 3, name: "Charlie", rank_label: "R1", lv: 20, power: 400, active: 100 },
    ],
  };
  profiles = {
    1: { lv: 27, power: 1000, kills: 9, squads: [{ squad: 1, power: 10, heroes: [{ id: 1, name: "Hero" }] }] },
    3: { lv: 20, power: 400, kills: 4, squads: [{ squad: 1, power: 10, heroes: [{ id: 1, name: "Hero" }] }] },
  };
  assert.equal((await refreshTrackerSnapshot({ force: true })).reason, "ok");
  const roster = await publicRoster();
  assert.equal(roster.leader, "Charlie");
  assert.equal(roster.power, "1,400");
  assert.equal(roster.card_power, "50");
  assert.deepEqual(roster.rows.map((row) => row.name).sort(), ["Alpha", "Charlie"]);
});

test("a missing member power is left out of the sum and named", async () => {
  alliance.members = [
    { uid: 1, name: "Alpha", rank_label: "R5", lv: 27, power: 1000, active: 700 },
    { uid: 2, name: "Bravo", rank_label: "R4", lv: 26, power: 2500, active: 700 },
  ];
  profiles[2] = { lv: 26, kills: 8, squads: [] };
  assert.equal((await refreshTrackerSnapshot()).reason, "ok");
  const roster = await publicRoster();
  assert.equal(roster.power, "1,000");
  assert.equal(roster.rows.find((row) => row.name === "Bravo").power, "—");
  assert.deepEqual(roster.missing_power, ["Bravo"]);
  assert.match(roster.note, /Missing power for Bravo was left out of the alliance total/);
});

test("an old saved snapshot still serves the member sum", async () => {
  await sql(
    `insert into tracker_snapshot (id, roster, saved_at, last_status)
     values (1, $1::jsonb, now(), 'ok')`,
    [JSON.stringify({
      live: true,
      leader: "IKS-HdeN",
      power: "3,912,088,517",
      members: "2 / 100",
      note: "Tracker copy of the alliance card.",
      rows: [
        { name: "Alpha", rank: "R5", sanctuary: "27", power: "1,000", kills: "9" },
        { name: "Bravo", rank: "R4", sanctuary: "26", power: "2,500", kills: "8" },
      ],
    })],
  );
  const roster = await publicRoster();
  assert.equal(roster.power, "3,500");
  assert.equal(roster.card_power, "3,912,088,517");
});

test("profile power and sanctuary replace the alliance-card values", async () => {
  profiles = {
    1: { lv: 30, power: 97800000, kills: 2276033, squads: [{ squad: 1, power: 16500000, heroes: [{ id: 1, name: "Hero" }] }] },
    2: { lv: 21, power: 4000, kills: 12, squads: [{ squad: 1, power: 10, heroes: [{ id: 1, name: "Hero" }] }] },
  };
  assert.equal((await refreshTrackerSnapshot()).reason, "ok");
  const roster = await publicRoster();
  const alpha = roster.rows.find((row) => row.name === "Alpha");
  const bravo = roster.rows.find((row) => row.name === "Bravo");
  assert.equal(alpha.sanctuary, "30");
  assert.equal(alpha.power, "97,800,000");
  assert.equal(alpha.kills, "2,276,033");
  assert.equal(alpha.profileMissing, false);
  assert.equal(bravo.sanctuary, "21");
  assert.equal(bravo.power, "4,000");
  assert.notEqual(alpha.power, "1,000");
  assert.notEqual(alpha.sanctuary, "27");
  assert.equal(roster.power, "97,804,000");
  assert.equal(roster.card_power, "9,999");
  assert.match(roster.note, /free key still receives the tracker's stored copy/);
  assert.match(roster.note, /Pro key is required for a live lookup/);
});

test("a missing player profile does not fall back to alliance-card power or sanctuary", async () => {
  profiles[2] = "missing";
  assert.equal((await refreshTrackerSnapshot()).reason, "ok");
  const roster = await publicRoster();
  const bravo = roster.rows.find((row) => row.name === "Bravo");
  assert.equal(bravo.profileMissing, true);
  assert.equal(bravo.power, "—");
  assert.equal(bravo.sanctuary, "—");
  assert.equal(bravo.kills, "—");
  assert.deepEqual(bravo.squads, []);
  assert.equal(roster.power, "1,000");
  assert.deepEqual(roster.missing_power, ["Bravo"]);
});

test("sumMemberPowers does not add a missing power as zero", () => {
  const summed = sumMemberPowers([
    { name: "Alpha", power: "1,000" },
    { name: "Bravo", power: "—" },
  ]);
  assert.equal(summed.total, 1000);
  assert.deepEqual(summed.missing, ["Bravo"]);
  const displayed = applyDisplayedPower({
    live: true,
    power: "9,999",
    rows: [
      { name: "Alpha", power: "1,000" },
      { name: "Bravo", power: "—" },
    ],
    note: "",
  });
  assert.equal(displayed.power, "1,000");
  assert.equal(displayed.card_power, "9,999");
});
