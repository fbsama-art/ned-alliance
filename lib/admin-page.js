import { editorSlots, WEEKDAYS } from "./rankings-store.js";

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function layout(title, body) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <script>
  (function () {
    var key = "ned-site-mode";
    var mode = "beginner";
    try {
      if (localStorage.getItem(key) === "advanced") mode = "advanced";
    } catch (err) {}
    document.documentElement.setAttribute("data-site-mode", mode);
    if (mode !== "advanced") location.replace("/");
  })();
  </script>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>${escapeHtml(title)}</title>
  <link rel="icon" href="/static/favicon.png?v=ring3" type="image/png">
  <link rel="stylesheet" href="/static/css/site.css?v=scroll2">
  <link rel="stylesheet" href="/static/css/joey.css?v=scroll2">
  <link rel="stylesheet" href="/static/css/planta.css?v=scroll2">
</head>
<body>
  <a class="skip" href="#content">Skip to content</a>
  <header class="site-header">
    <div class="wrap header-inner">
      <a class="brand" href="/" aria-label="Noble Elite Destroyers">
        <img class="brand-mark" src="/static/ned-logo.png?v=ring6" alt="" width="156" height="156">
      </a>
    </div>
  </header>
  <main id="content" class="wrap">
    ${body}
  </main>
  <footer class="site-footer">
    <div class="wrap footer-inner">
      <p class="footer-brand"><strong>NED</strong> · Noble Elite Destroyers · Server 315</p>
      <p>Guide pages for alliance players. <a href="/">Home</a></p>
    </div>
  </footer>
</body>
</html>
`;
}

export function loginPage({ failed = false, missing = false } = {}) {
  const message = missing
    ? `<p class="rank-saved" role="alert">The admin password is not set on this server.</p>`
    : failed
      ? `<p class="rank-saved" role="alert">That password is not correct.</p>`
      : "";
  return layout(
    "Admin · NED",
    `<article class="page admin-page">
  <header class="page-hero">
    <p class="eyebrow">Alliance officers</p>
    <h1>Admin</h1>
    <p class="lede">Enter the admin password to see participation scores and manage the Alliance Duel top 20.</p>
  </header>
  ${message}
  <form method="post" action="/admin" class="admin-login">
    <input type="hidden" name="action" value="login">
    <label>
      <span>Password</span>
      <input type="password" name="password" autocomplete="current-password" required>
    </label>
    <p class="rank-entry-actions">
      <button class="btn primary" type="submit">Open admin</button>
      <a class="text-link" href="/">Back to the home page</a>
    </p>
  </form>
</article>`,
  );
}

function scoreRows(entries, prefix, label) {
  const slots = editorSlots(entries);
  return slots
    .map(
      (slot) => `<label class="rank-entry-row">
        <span>${escapeHtml(slot.place)}</span>
        <input name="${prefix}-name-${slot.place}" value="${escapeHtml(slot.name)}" maxlength="40" autocomplete="off" placeholder="Player" aria-label="${escapeHtml(label)} place ${slot.place} player">
        <input name="${prefix}-score-${slot.place}" value="${escapeHtml(slot.score)}" maxlength="24" inputmode="numeric" autocomplete="off" placeholder="Score" aria-label="${escapeHtml(label)} place ${slot.place} score">
      </label>`,
    )
    .join("\n");
}

function participationTable(participation) {
  if (!participation.rows.length) {
    return `<p class="rank-empty">${escapeHtml(participation.note)}</p>`;
  }
  const rows = participation.rows
    .map((row) => {
      const score = row.score == null ? "—" : String(row.score);
      const status = row.score == null ? "Unknown" : row.regular ? "Regular" : "Below 700";
      return `<tr>
        <td>${escapeHtml(row.name)}</td>
        <td>${escapeHtml(row.rank)}</td>
        <td class="num">${escapeHtml(score)}</td>
        <td>${escapeHtml(status)}</td>
      </tr>`;
    })
    .join("\n");
  return `<p class="rank-note">${escapeHtml(participation.note)}</p>
    <div class="table-wrap">
      <table class="participation-table">
        <thead>
          <tr><th>Player</th><th>Rank</th><th>Activity</th><th>Status</th></tr>
        </thead>
        <tbody>
          ${rows}
        </tbody>
      </table>
    </div>`;
}

const BOARD_KEYS = [...WEEKDAYS.map((_, index) => `day-${index + 1}`), "week"];

export function selectedBoard(value) {
  const board = String(value || "");
  return BOARD_KEYS.includes(board) ? board : "day-1";
}

function boardLabel(key) {
  if (key === "week") return "Week";
  const number = Number(key.slice(4));
  return `Day ${number} · ${WEEKDAYS[number - 1]}`;
}

function rankPanel(key, entries, selected) {
  const label = boardLabel(key);
  const hidden = key === selected ? "" : " hidden";
  return `<section class="rank-card" data-rank-panel="${escapeHtml(key)}"${hidden}>
      <h2>${escapeHtml(label)}</h2>
      <div class="rank-entry-head" aria-hidden="true">
        <span>Place</span>
        <span>Player</span>
        <span>Score</span>
      </div>
      ${scoreRows(entries, key, label)}
    </section>`;
}

export function adminPage({ board, participation, saved = false, failed = false, selected = "day-1" }) {
  const current = selectedBoard(selected);
  const options = BOARD_KEYS.map((key) => {
    const chosen = key === current ? " selected" : "";
    return `<option value="${escapeHtml(key)}"${chosen}>${escapeHtml(boardLabel(key))}</option>`;
  }).join("\n");
  const days = WEEKDAYS.map((_, index) => {
    const number = index + 1;
    const key = `day-${number}`;
    return rankPanel(key, board.days[String(number)] ?? [], current);
  }).join("\n");

  const status = saved
    ? `<p class="rank-saved" role="status">The rankings are saved. <a href="/#duel-ranks">Open the home page lists</a>.</p>`
    : failed
      ? `<p class="rank-saved" role="alert">The rankings could not be saved. Try again.</p>`
      : "";

  return layout(
    "Admin · NED",
    `<article class="page rank-entry admin-page">
  <header class="page-hero">
    <p class="eyebrow">Alliance officers</p>
    <h1>Admin</h1>
    <p class="lede">Participation scores stay on this page. Save the daily and weekly Alliance Duel top 20 from the in-game boards.</p>
  </header>
  ${status}
  <form method="post" action="/admin" class="admin-logout">
    <input type="hidden" name="action" value="logout">
    <button class="btn" type="submit">Sign out</button>
  </form>

  <details class="rank-card participation-fold" id="participation">
    <summary><h2>Participation scores</h2></summary>
    ${participationTable(participation)}
  </details>

  <form method="post" action="/admin" class="rank-entry-form" data-rank-form>
    <input type="hidden" name="action" value="save">
    <input type="hidden" name="board" value="${escapeHtml(current)}" data-board-field>
    <label class="admin-board-picker">
      <span>Duel list</span>
      <select data-board-select aria-label="Duel list">
        ${options}
      </select>
    </label>
    <label class="admin-rank-paste">
      <span>Paste ranked list</span>
      <textarea data-rank-paste rows="6" spellcheck="false" placeholder="Player : 32 240 623"></textarea>
    </label>
    <p class="rank-note" data-paste-status role="status"></p>
    ${days}
    ${rankPanel("week", board.week ?? [], current)}
    <p class="rank-entry-actions">
      <button class="btn primary" type="submit">Save rankings</button>
      <a class="text-link" href="/#duel-ranks">Back to the home page lists</a>
    </p>
  </form>
  <noscript>
    <style>
      [data-rank-panel][hidden] { display: block !important; }
    </style>
  </noscript>
  <script>
    (function () {
      var select = document.querySelector("[data-board-select]");
      var field = document.querySelector("[data-board-field]");
      if (!select) return;
      function show(value) {
        document.querySelectorAll("[data-rank-panel]").forEach(function (panel) {
          panel.hidden = panel.getAttribute("data-rank-panel") !== value;
        });
        if (field) field.value = value;
        var url = new URL(window.location.href);
        url.searchParams.set("board", value);
        history.replaceState(null, "", url);
      }
      select.addEventListener("change", function () {
        show(select.value);
      });
    })();
  </script>
  <script src="/static/js/admin-rank-paste.js?v=admin-paste3" defer></script>
</article>`,
  );
}
