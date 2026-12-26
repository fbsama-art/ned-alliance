function bindMemberSearch() {
  const memberSearch = document.querySelector("[data-member-search]");
  if (!memberSearch || memberSearch.dataset.bound === "1") return;
  memberSearch.dataset.bound = "1";
  const empty = document.querySelector("[data-member-empty]");
  const apply = () => {
    const cards = [...document.querySelectorAll("[data-member-card]")];
    const query = memberSearch.value.trim().toLowerCase();
    let shown = 0;
    cards.forEach((card) => {
      const haystack = card.getAttribute("data-search") || "";
      const match = !query || haystack.includes(query);
      card.hidden = !match;
      if (match) shown += 1;
    });
    if (empty) empty.hidden = shown !== 0;
  };
  memberSearch.addEventListener("input", apply);
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function faceFileName(absolute) {
  let raw = "";
  if (absolute.startsWith("https://phs-image.globallap.com/")) {
    raw = "lap-" + absolute.slice("https://phs-image.globallap.com/".length);
  } else if (absolute.startsWith("https://lastasylumtracker.com/static/")) {
    raw = "trk-" + absolute.slice("https://lastasylumtracker.com/static/".length).replaceAll("/", "-");
  }
  return /^[A-Za-z0-9._-]+$/.test(raw) ? raw : "";
}

function faceSrc(src) {
  if (!src) return "";
  if (src.startsWith("/static/faces/")) return src;
  const marker = "/tracker-image?src=";
  if (!src.startsWith(marker)) return src;
  try {
    const name = faceFileName(decodeURIComponent(src.slice(marker.length)));
    return name ? "/static/faces/" + name : src;
  } catch (_err) {
    return src;
  }
}

function setFaceImage(image, src) {
  const local = faceSrc(src);
  image.src = local;
  image.addEventListener("error", () => {
    if (image.dataset.fallback === "1" || local === src) return;
    image.dataset.fallback = "1";
    image.src = src;
  });
}

function renderMemberCard(member) {
  const card = document.createElement("details");
  card.className = "member-card";
  card.setAttribute("data-member-card", "");
  card.setAttribute("data-search", member.search || "");

  const summary = document.createElement("summary");
  const face = el("span", "member-face");
  if (member.avatar) {
    const avatar = document.createElement("img");
    avatar.className = "member-avatar";
    setFaceImage(avatar, member.avatar);
    avatar.alt = "";
    avatar.width = 40;
    avatar.height = 40;
    avatar.loading = "lazy";
    face.append(avatar);
  } else {
    face.append(el("span", "member-avatar is-letter", member.initial || "?"));
  }
  if (member.frame) {
    const frame = document.createElement("img");
    frame.className = "member-frame";
    setFaceImage(frame, member.frame);
    frame.alt = "";
    frame.width = 48;
    frame.height = 48;
    frame.loading = "lazy";
    face.append(frame);
  }
  summary.append(
    face,
    el("span", "member-rank", member.rank || "—"),
    el("span", "member-name", member.name || "Unknown"),
    el("span", "member-meta", `Sanctuary ${member.sanctuary || "—"}`),
    el("span", "member-power", member.power || "—"),
    el("span", "member-kills", `${member.kills || "—"} kills`),
  );
  card.append(summary);

  const squads = Array.isArray(member.squads) ? member.squads : [];
  if (!squads.length) {
    card.append(el("p", "member-nosquad", "No squad recording is stored for this player."));
    return card;
  }

  if (member.hasTopHero && member.topHero && member.topHero.hero) {
    const top = member.topHero;
    const wrap = el("div", "top-hero");
    const heroFace = el("span", `hero-face is-big ${top.hero.quality || ""}`.trim());
    if (top.hero.image) {
      const image = document.createElement("img");
      image.src = top.hero.image;
      image.alt = "";
      image.width = 64;
      image.height = 64;
      image.loading = "lazy";
      heroFace.append(image);
    } else {
      heroFace.append(el("span", "hero-letter", top.hero.initial || "?"));
    }
    heroFace.append(el("span", "hero-lv", top.hero.level || "—"));
    const copy = el("span", "top-hero-copy");
    copy.append(
      el("small", "", "Top hero"),
      el("strong", "", top.hero.name || "Hero"),
      el("span", "", top.detail || ""),
    );
    wrap.append(heroFace, copy);
    card.append(wrap);
  }

  const list = el("ul", "squad-list");
  squads.forEach((squad) => {
    const item = el("li", "squad-card");
    const head = el("header", "squad-top");
    const power = el("span", "squad-power");
    power.append(el("small", "", "Power"), el("b", "", squad.power || "—"));
    head.append(
      el("span", "squad-no", squad.number || ""),
      el("span", "squad-title", squad.label || ""),
      power,
    );
    item.append(head);

    const heroes = Array.isArray(squad.heroes) ? squad.heroes : [];
    if (!heroes.length) {
      item.append(el("p", "", "No heroes recorded"));
    } else {
      const heroList = el("ul", "squad-heroes");
      heroes.forEach((hero) => {
        const row = document.createElement("li");
        const heroFaceNode = el("span", `hero-face ${hero.quality || ""}`.trim());
        if (hero.image) {
          const image = document.createElement("img");
          image.src = hero.image;
          image.alt = "";
          image.width = 52;
          image.height = 52;
          image.loading = "lazy";
          heroFaceNode.append(image);
        } else {
          heroFaceNode.append(el("span", "hero-letter", hero.initial || "?"));
        }
        heroFaceNode.append(el("span", "hero-lv", hero.level || "—"));
        if (hero.awaken) heroFaceNode.append(el("span", "hero-awaken", hero.awaken));
        row.append(heroFaceNode, el("span", "hero-name", hero.name || "Hero"));
        row.append(hero.stars ? el("span", "hero-stars", `★${hero.stars}`) : el("span", "hero-stars is-none", "·"));
        heroList.append(row);
      });
      item.append(heroList);
    }

    const troops = el("div", "squad-troops");
    troops.append(el("span", "squad-troops-label", "Troops"));
    if (squad.hasLoad) {
      const bar = el("span", "squad-bar");
      bar.setAttribute("aria-hidden", "true");
      const fill = document.createElement("i");
      fill.style.width = `${squad.troopPct || 0}%`;
      bar.append(fill);
      troops.append(bar);
    }
    troops.append(el("span", "squad-troops-value", squad.troopText || "—"));
    item.append(troops);

    const troopRows = Array.isArray(squad.troops) ? squad.troops : [];
    if (troopRows.length) {
      const troopList = el("ul", "troop-list");
      troopRows.forEach((troop) => {
        const chip = document.createElement("li");
        chip.className = "troop-chip";
        const troopFace = el("span", "troop-face");
        const image = document.createElement("img");
        image.src = troop.image;
        image.alt = "";
        image.width = 36;
        image.height = 36;
        image.loading = "lazy";
        troopFace.append(image, el("span", "troop-tier", `T${troop.tier}`));
        chip.append(troopFace, el("span", "", troop.count || ""));
        troopList.append(chip);
      });
      item.append(troopList);
    }

    item.append(el("p", "squad-seen", `Seen ${squad.seen || "date unknown"}`));
    list.append(item);
  });
  card.append(list);
  return card;
}

function renderRoster(roster) {
  const slot = document.querySelector("[data-members-roster]");
  if (!slot) return;
  const section = document.createElement("section");
  section.className = "member-roster";
  section.setAttribute("aria-labelledby", "roster-heading");

  const heading = el("h2", "visually-hidden", "Roster");
  heading.id = "roster-heading";

  const label = el("label", "member-search");
  label.append(el("span", "", "Find a member"));
  const input = document.createElement("input");
  input.type = "search";
  input.setAttribute("data-member-search", "");
  input.placeholder = "Name, rank, or Sanctuary";
  input.autocomplete = "off";
  label.append(input);

  const empty = el("p", "member-empty", "No member matches that search.");
  empty.setAttribute("data-member-empty", "");
  empty.hidden = true;

  const list = el("div", "member-list");
  (roster.rows || []).forEach((member) => list.append(renderMemberCard(member)));

  section.append(heading, label, empty, list);
  slot.replaceChildren(section);
  bindMemberSearch();
}

async function loadSavedRoster() {
  const page = document.querySelector("[data-members-page]");
  const homeLeader = document.querySelector("[data-home-leader]");
  const homePower = document.querySelector("[data-home-power]");
  const homeMembers = document.querySelector("[data-home-members]");
  if (!page && !homeLeader && !homePower && !homeMembers) return;
  try {
    const response = await fetch("/api/roster", { credentials: "same-origin" });
    if (!response.ok) return;
    const roster = await response.json();
    if (!roster || !roster.live) return;
    if (homeLeader) homeLeader.textContent = roster.leader || homeLeader.textContent;
    if (homePower) homePower.textContent = roster.power || homePower.textContent;
    if (homeMembers) homeMembers.textContent = roster.members || homeMembers.textContent;
    if (!page || !Array.isArray(roster.rows) || !roster.rows.length) return;
    const lede = document.querySelector("[data-members-lede]");
    const leader = document.querySelector("[data-members-leader]");
    const power = document.querySelector("[data-members-power]");
    const count = document.querySelector("[data-members-count]");
    const note = document.querySelector("[data-members-note]");
    if (lede) {
      lede.textContent = `${roster.members || ""} · Leader ${roster.leader || ""} · Server 315. Open a name for the squads the tracker last recorded.`;
    }
    if (leader) leader.textContent = roster.leader || "";
    if (power) power.textContent = roster.power || "";
    if (count) count.textContent = roster.members || "";
    if (note) note.textContent = roster.note || "";
    page.setAttribute("data-roster-live", "1");
    renderRoster(roster);
  } catch (_err) {
    // Keep the page already rendered when the saved roster route is unavailable.
  }
}

bindMemberSearch();
loadSavedRoster();

const toggles = [...document.querySelectorAll(".nav-toggle")];
const nav = document.querySelector("#site-nav");
const header = document.querySelector(".site-header");

function setNavOpen(open) {
  if (!nav) return;
  nav.classList.toggle("open", open);
  toggles.forEach((toggle) => {
    toggle.setAttribute("aria-expanded", String(open));
    if (!toggle.classList.contains("bottom-more")) {
      toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    }
  });
  document.body.classList.toggle("nav-open", open);
}

if (toggles.length && nav) {
  toggles.forEach((toggle) => {
    toggle.addEventListener("click", () => {
      setNavOpen(!nav.classList.contains("open"));
    });
  });

  nav.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => setNavOpen(false));
  });

  document.addEventListener("click", (event) => {
    if (!nav.classList.contains("open")) return;
    if (nav.contains(event.target) || toggles.some((toggle) => toggle.contains(event.target))) return;
    setNavOpen(false);
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && nav.classList.contains("open")) {
      setNavOpen(false);
      toggles[0].focus();
    }
  });
}

const bottomNav = document.querySelector(".bottom-nav");
if (bottomNav) {
  const path = location.pathname.replace(/\/$/, "") || "/";
  bottomNav.querySelectorAll("a").forEach((link) => {
    const href = link.getAttribute("href");
    if (href === path) link.setAttribute("aria-current", "page");
  });
}

if (header) {
  const brand = header.querySelector(".brand");
  const inner = header.querySelector(".header-inner");
  let brandHeight = 0;
  let fullHeader = 0;
  let compactHeader = 68;
  let fullPadTop = 22;
  let fullPadBottom = 18;
  let ticking = false;

  const readSizes = () => {
    if (!brand || !inner) return;
    const previousMax = brand.style.maxHeight;
    const previousOpacity = brand.style.opacity;
    brand.style.maxHeight = "none";
    brand.style.opacity = "1";
    brandHeight = brand.scrollHeight;
    brand.style.maxHeight = previousMax;
    brand.style.opacity = previousOpacity;
    const styles = getComputedStyle(inner);
    fullPadTop = parseFloat(styles.paddingTop) || 0;
    fullPadBottom = parseFloat(styles.paddingBottom) || 0;
    compactHeader = window.matchMedia("(max-width: 1100px)").matches ? 60 : 68;
    fullHeader = Math.max(header.offsetHeight, brandHeight + compactHeader);
    document.documentElement.style.setProperty("--header-space", `${fullHeader}px`);
  };

  const applyHeader = () => {
    ticking = false;
    if (!brandHeight) readSizes();
    const range = Math.max(brandHeight, 1);
    const progress = Math.min(1, Math.max(0, window.scrollY / range));
    const hidden = progress >= 0.999;
    const headerHeight = fullHeader - (fullHeader - compactHeader) * progress;
    const padTop = fullPadTop - (fullPadTop - 10) * progress;
    const padBottom = fullPadBottom - (fullPadBottom - 10) * progress;
    header.classList.toggle("is-scrolled", window.scrollY > 8);
    header.classList.toggle("is-compact", hidden);
    document.documentElement.classList.toggle("is-compact-header", hidden);
    document.documentElement.style.setProperty("--header", `${headerHeight}px`);
    header.style.setProperty("--logo-progress", progress.toFixed(4));
    if (inner) {
      inner.style.minHeight = `${headerHeight}px`;
      inner.style.paddingTop = `${padTop}px`;
      inner.style.paddingBottom = `${padBottom}px`;
    }
    if (brand) {
      if (hidden) {
        brand.style.maxHeight = "";
        brand.style.opacity = "1";
        brand.style.marginBottom = "0px";
        brand.setAttribute("aria-hidden", "false");
        brand.removeAttribute("tabindex");
      } else {
        brand.style.maxHeight = `${brandHeight * (1 - progress)}px`;
        brand.style.opacity = String(1 - progress);
        brand.style.marginBottom = progress > 0 ? "0px" : "";
        brand.setAttribute("aria-hidden", "false");
        brand.removeAttribute("tabindex");
      }
    }
  };

  const syncHeader = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(applyHeader);
  };

  readSizes();
  applyHeader();
  window.addEventListener("scroll", syncHeader, { passive: true });
  window.addEventListener("resize", () => {
    readSizes();
    applyHeader();
  });
}

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
if (!reduceMotion && "IntersectionObserver" in window) {
  document.documentElement.classList.add("motion");
  const nodes = document.querySelectorAll(
    ".hero, .page-hero, .home-duel, .home-sanctuary, .day-jump, .day-block, .era-list, .faq-group, .page > section, .note-panel, .caveat-stack, .calendar-day, .code-card, .site-footer"
  );
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add("is-in");
      observer.unobserve(entry.target);
    });
  }, { threshold: 0, rootMargin: "0px 0px -24px 0px" });

  const watch = (node, index) => {
    if (node.classList.contains("reveal") || node.getClientRects().length === 0) return;
    node.classList.add("reveal");
    node.style.setProperty("--reveal-delay", `${Math.min(index, 6) * 40}ms`);
    observer.observe(node);
  };

  nodes.forEach(watch);

  const watchVisible = () => nodes.forEach(watch);
  window.addEventListener("hashchange", watchVisible);
  window.addEventListener("load", watchVisible);
}

document.querySelectorAll(".table-wrap").forEach((wrap) => {
  const hint = document.createElement("p");
  hint.className = "scroll-hint";
  hint.textContent = "Swipe sideways to see every column.";
  hint.hidden = true;
  wrap.insertAdjacentElement("beforebegin", hint);

  const update = () => {
    const scrollable = wrap.scrollWidth > wrap.clientWidth + 2;
    wrap.classList.toggle("is-scrollable", scrollable);
    hint.hidden = !scrollable;
  };

  wrap.addEventListener("scroll", update, { passive: true });
  window.addEventListener("resize", update);
  wrap._updateScrollHint = update;
  update();
});

const SERVER_UTC_OFFSET_HOURS = -2;

function serverNow(date = new Date()) {
  return new Date(date.getTime() + SERVER_UTC_OFFSET_HOURS * 3600000);
}

function duelWeekday(date = new Date()) {
  return serverNow(date).getUTCDay();
}

function utcDuelDay() {
  const weekday = duelWeekday();
  return weekday === 0 ? null : weekday;
}

const todayCard = document.querySelector("[data-today-card]");
if (todayCard) {
  const dayNumber = utcDuelDay();
  const title = todayCard.querySelector("[data-today-title]");
  const detail = todayCard.querySelector("[data-today-detail]");
  const cta = todayCard.querySelector("[data-today-cta]");
  if (dayNumber === null) {
    if (title) title.textContent = "Rest day";
    if (detail) {
      detail.textContent = "There is no Alliance Duel task list. The notes say to prepare for next week.";
    }
    if (cta) {
      cta.textContent = "Open today’s tasks →";
      cta.setAttribute("href", "#today-duel");
    }
  } else {
    const source = document.querySelector(`#today-data [data-day="${dayNumber}"]`);
    if (source) {
      if (title) title.textContent = source.getAttribute("data-title") || source.getAttribute("data-theme") || "";
      if (detail) detail.textContent = source.getAttribute("data-blurb") || "";
      if (cta) {
        cta.textContent = "See today’s point table →";
        cta.setAttribute("href", "#today-duel");
      }
    }
  }
}

const homeDuel = document.querySelector("[data-home-duel]");
function showHomeDuelDay() {
  if (!homeDuel) return;
  const current = utcDuelDay();
  homeDuel.querySelectorAll("[data-home-day]").forEach((block) => {
    const isToday = current !== null && block.getAttribute("data-home-day") === String(current);
    block.hidden = !isToday;
    block.classList.toggle("is-today", isToday);
  });
  const rest = homeDuel.querySelector("[data-home-rest]");
  if (rest) rest.hidden = current !== null;
  homeDuel.querySelectorAll(".table-wrap").forEach((wrap) => {
    if (typeof wrap._updateScrollHint === "function") wrap._updateScrollHint();
  });
}
showHomeDuelDay();

function rankPlaceMarkup(place) {
  if (place === "1" || place === "2" || place === "3") {
    return `<img class="rank-medal" src="/static/ranks/rank-${place}.png?v=badge2" alt="Rank ${place}" width="40" height="34">`;
  }
  return place;
}

function safeFacePath(src) {
  const mapped = faceSrc(src);
  if (typeof mapped !== "string") return "";
  if (mapped.startsWith("/static/faces/")) return mapped;
  if (mapped.startsWith("/tracker-image?src=") || mapped.startsWith("/api/tracker-image?src=")) return mapped;
  return "";
}

function rankFaceMarkup(row) {
  const avatarSrc = safeFacePath(row.avatar);
  const frameSrc = safeFacePath(row.frame);
  const letter = String(row.initial || "?").slice(0, 1);
  const avatar = avatarSrc
    ? `<img class="member-avatar" src="${avatarSrc}" alt="" width="40" height="40" loading="lazy">`
    : `<span class="member-avatar is-letter">${letter}</span>`;
  const frame = frameSrc
    ? `<img class="member-frame" src="${frameSrc}" alt="" width="48" height="48" loading="lazy">`
    : "";
  return `<span class="member-face">${avatar}${frame}</span>`;
}

function rankListMarkup(rows, emptyText) {
  if (!rows.length) return `<p class="rank-empty">${emptyText}</p>`;
  const items = rows.map((row) => `<li>
            <span class="rank-place">${rankPlaceMarkup(row.place)}</span>
            ${rankFaceMarkup(row)}
            <span class="rank-name"></span>
            <span class="rank-score"></span>
          </li>`).join("");
  const list = document.createElement("ol");
  list.className = "rank-list";
  list.innerHTML = items;
  [...list.querySelectorAll("li")].forEach((item, index) => {
    const row = rows[index];
    item.querySelector(".rank-name").textContent = row.name || "";
    item.querySelector(".rank-score").textContent = row.score || "—";
    const avatar = item.querySelector("img.member-avatar");
    if (avatar) setFaceImage(avatar, row.avatar);
    const frame = item.querySelector("img.member-frame");
    if (frame) setFaceImage(frame, row.frame);
  });
  return list;
}

async function loadLiveRankings() {
  const board = document.querySelector("[data-rank-board]");
  if (!board) return;
  try {
    const response = await fetch("/api/rankings", { credentials: "same-origin" });
    if (!response.ok) return;
    const rankings = await response.json();
    if (!rankings || !Array.isArray(rankings.days)) return;
    rankings.days.forEach((day) => {
      const slot = board.querySelector(`[data-rank-list="${day.number}"]`);
      if (!slot) return;
      const note = slot.querySelector(".rank-note");
      const noteText = note ? note.textContent : `${day.weekday} · Day ${day.number}`;
      slot.replaceChildren();
      const heading = document.createElement("p");
      heading.className = "rank-note";
      heading.textContent = noteText;
      slot.append(heading);
      const list = rankListMarkup(day.rows || [], "No ranking entered for this day yet.");
      if (typeof list === "string") slot.insertAdjacentHTML("beforeend", list);
      else slot.append(list);
    });
    const weekPanel = board.querySelector('[data-rank-panel="week"]');
    if (weekPanel && Array.isArray(rankings.week)) {
      [...weekPanel.querySelectorAll(".rank-empty, .rank-list")].forEach((node) => node.remove());
      const list = rankListMarkup(rankings.week, "No weekly ranking entered yet.");
      if (typeof list === "string") weekPanel.insertAdjacentHTML("beforeend", list);
      else weekPanel.append(list);
    }
  } catch (_err) {
    // Keep the ranking already on the page when the live list cannot be read.
  }
}

const rankBoard = document.querySelector("[data-rank-board]");
if (rankBoard) {
  const showRankDay = (day) => {
    rankBoard.querySelectorAll("[data-rank-day]").forEach((button) => {
      const on = button.getAttribute("data-rank-day") === String(day);
      button.setAttribute("aria-pressed", on ? "true" : "false");
    });
    rankBoard.querySelectorAll("[data-rank-list]").forEach((list) => {
      list.hidden = list.getAttribute("data-rank-list") !== String(day);
    });
  };
  const today = utcDuelDay();
  showRankDay(today === null ? 6 : today);
  rankBoard.querySelectorAll("[data-rank-day]").forEach((button) => {
    button.addEventListener("click", () => {
      showRankDay(button.getAttribute("data-rank-day"));
    });
  });
  const showRankView = (view) => {
    rankBoard.querySelectorAll("[data-rank-view]").forEach((button) => {
      const on = button.getAttribute("data-rank-view") === view;
      button.setAttribute("aria-pressed", on ? "true" : "false");
    });
    rankBoard.querySelectorAll("[data-rank-panel]").forEach((panel) => {
      panel.hidden = panel.getAttribute("data-rank-panel") !== view;
    });
  };
  showRankView("day");
  rankBoard.querySelectorAll("[data-rank-view]").forEach((button) => {
    button.addEventListener("click", () => {
      showRankView(button.getAttribute("data-rank-view"));
    });
  });
  loadLiveRankings();
}

const rankEntry = document.querySelector("[data-rank-entry]");
if (rankEntry) {
  const players = [...document.querySelectorAll("[data-rank-player]")].map((node) => ({
    name: node.getAttribute("data-name") || "",
    search: (node.getAttribute("data-search") || "").toLowerCase(),
    avatar: node.getAttribute("data-avatar") || "",
    frame: node.getAttribute("data-frame") || "",
    initial: node.getAttribute("data-initial") || "?",
  }));
  let openList = null;
  const closeList = () => {
    if (openList) openList.remove();
    openList = null;
  };
  const showMatches = (input) => {
    closeList();
    const query = input.value.trim().toLowerCase();
    if (!query) return;
    const matches = players.filter((player) => player.search.includes(query)).slice(0, 8);
    if (!matches.length) return;
    const list = document.createElement("div");
    list.className = "rank-suggest";
    list.setAttribute("role", "listbox");
    matches.forEach((player) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "rank-suggest-item";
      button.setAttribute("role", "option");
      const face = document.createElement("span");
      face.className = "member-face";
      if (player.avatar) {
        const image = document.createElement("img");
        image.className = "member-avatar";
        setFaceImage(image, player.avatar);
        image.alt = "";
        image.width = 40;
        image.height = 40;
        face.append(image);
      } else {
        const letter = document.createElement("span");
        letter.className = "member-avatar is-letter";
        letter.textContent = player.initial;
        face.append(letter);
      }
      if (player.frame) {
        const frame = document.createElement("img");
        frame.className = "member-frame";
        setFaceImage(frame, player.frame);
        frame.alt = "";
        frame.width = 48;
        frame.height = 48;
        face.append(frame);
      }
      const name = document.createElement("span");
      name.textContent = player.name;
      button.append(face, name);
      button.addEventListener("mousedown", (event) => {
        event.preventDefault();
        input.value = player.name;
        closeList();
        input.focus();
      });
      list.append(button);
    });
    input.parentElement.append(list);
    openList = list;
  };
  rankEntry.querySelectorAll('input[name*="-name-"]').forEach((input) => {
    input.setAttribute("autocomplete", "off");
    input.addEventListener("input", () => showMatches(input));
    input.addEventListener("focus", () => showMatches(input));
    input.addEventListener("keydown", (event) => {
      if (event.key === "Escape") closeList();
      if (event.key === "Enter" && openList) {
        const first = openList.querySelector("button");
        if (first) {
          event.preventDefault();
          input.value = first.querySelector("span:last-child").textContent;
          closeList();
        }
      }
    });
    input.addEventListener("blur", () => {
      window.setTimeout(closeList, 120);
    });
  });
}

function pad(value) {
  return String(value).padStart(2, "0");
}

const calendarNow = document.querySelector("[data-calendar-now]");
if (calendarNow) {
  const server = serverNow();
  const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  calendarNow.textContent = `Server time is ${weekdays[server.getUTCDay()]} ${pad(server.getUTCHours())}:${pad(server.getUTCMinutes())}.`;
}

const calendarWeek = document.querySelector("[data-calendar-week]");
if (calendarWeek) {
  const today = duelWeekday();
  calendarWeek.querySelectorAll("[data-weekday]").forEach((day) => {
    day.classList.toggle("is-today", Number(day.getAttribute("data-weekday")) === today);
  });
  const now = Date.now();
  calendarWeek.querySelectorAll("[data-era-event]").forEach((item) => {
    const start = Date.parse(item.getAttribute("data-era-start") || "");
    const endAttr = item.getAttribute("data-era-end");
    const end = endAttr ? Date.parse(endAttr) : NaN;
    const started = Number.isFinite(start) && now >= start;
    const finished = Number.isFinite(end) && now >= end;
    item.hidden = !started || finished;
  });
}

function copyCode(code) {
  if (navigator.clipboard && window.isSecureContext) {
    return navigator.clipboard.writeText(code).then(() => true).catch(() => fallbackCopy(code));
  }
  return Promise.resolve(fallbackCopy(code));
}

function fallbackCopy(code) {
  const field = document.createElement("textarea");
  field.value = code;
  field.setAttribute("readonly", "");
  field.style.position = "fixed";
  field.style.left = "-9999px";
  document.body.appendChild(field);
  field.select();
  let copied = false;
  try {
    copied = document.execCommand("copy");
  } catch (error) {
    copied = false;
  }
  field.remove();
  return copied;
}

document.querySelectorAll("[data-copy]").forEach((button) => {
  button.addEventListener("click", async () => {
    const code = button.getAttribute("data-copy") || "";
    const copied = await copyCode(code);
    button.textContent = copied ? "Copied" : "Select the code";
    window.setTimeout(() => {
      button.textContent = "Copy";
    }, 1600);
  });
});

const eraCards = document.querySelectorAll("[data-card-countdown]");
if (eraCards.length) {
  const formatRemaining = (remaining) => {
    const days = Math.floor(remaining / 86400000);
    const hours = Math.floor((remaining % 86400000) / 3600000);
    const minutes = Math.floor((remaining % 3600000) / 60000);
    const seconds = Math.floor((remaining % 60000) / 1000);
    const clock = `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
    return days > 0 ? `${days}d ${clock}` : clock;
  };
  const tickCards = () => {
    const now = Date.now();
    eraCards.forEach((card) => {
      const start = Date.parse(card.getAttribute("data-era-start") || "");
      const end = Date.parse(card.getAttribute("data-era-end") || "");
      const kicker = card.querySelector("[data-card-countdown-kicker]");
      const label = card.querySelector("[data-card-countdown-label]");
      if (!Number.isFinite(start) || !Number.isFinite(end) || !kicker || !label) return;
      const kind = card.getAttribute("data-card-countdown");
      if (kind === "revival") {
        if (now < start) {
          kicker.textContent = "Starts in";
          label.textContent = formatRemaining(start - now);
        } else if (now < end) {
          kicker.textContent = "Ends in";
          label.textContent = formatRemaining(end - now);
        } else {
          kicker.textContent = "Finished";
          label.textContent = "Season 2 started";
        }
        return;
      }
      if (now < end) {
        kicker.textContent = "Season 2 starts in";
        label.textContent = formatRemaining(end - now);
      } else {
        kicker.textContent = "Season 2";
        label.textContent = "Started";
      }
    });
  };
  tickCards();
  window.setInterval(tickCards, 1000);
}

const countdown = document.querySelector("[data-countdown]");
if (countdown) {
  const label = countdown.querySelector("[data-countdown-label]");
  const ring = countdown.querySelector("[data-countdown-ring]");
  const circumference = 326.73;
  const tick = () => {
    const now = new Date();
    let next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 2);
    if (now.getTime() >= next) next += 86400000;
    const remaining = Math.max(0, next - now.getTime());
    const hours = Math.floor(remaining / 3600000);
    const minutes = Math.floor((remaining % 3600000) / 60000);
    const seconds = Math.floor((remaining % 60000) / 1000);
    if (label) {
      label.textContent = `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
    }
    if (ring) {
      const elapsed = 1 - remaining / 86400000;
      ring.style.strokeDashoffset = String(circumference * elapsed);
    }
  };
  tick();
  window.setInterval(tick, 1000);
}

function parsePoints(text) {
  const cleaned = text.replace(/,/g, "").trim();
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  return Number(cleaned);
}

function formatPoints(value, decimals) {
  return value.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function countUp(node) {
  const original = node.textContent.trim();
  const target = parsePoints(original);
  if (target === null || reduceMotion) return;
  const decimals = original.includes(".") ? (original.split(".")[1] || "").length : 0;
  const start = performance.now();
  const duration = 800;
  const step = (now) => {
    const progress = Math.min(1, (now - start) / duration);
    const value = target * progress;
    node.textContent = formatPoints(value, decimals);
    if (progress < 1) requestAnimationFrame(step);
    else node.textContent = original;
  };
  node.textContent = formatPoints(0, decimals);
  requestAnimationFrame(step);
}

const pointNodes = document.querySelectorAll(".duel-score span, .duel-level-grid strong, .combat-table td.num");
if (pointNodes.length && "IntersectionObserver" in window) {
  const pointObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      countUp(entry.target);
      pointObserver.unobserve(entry.target);
    });
  }, { threshold: 0.4 });
  pointNodes.forEach((node) => {
    if (node.closest("[hidden]")) return;
    pointObserver.observe(node);
  });
}

const sanctuarySelect = document.querySelector("#sanctuary-level");
if (sanctuarySelect) {
  const storageKey = "ned-sanctuary-level";
  const saved = localStorage.getItem(storageKey);
  if (saved && [...sanctuarySelect.options].some((option) => option.value === saved)) {
    sanctuarySelect.value = saved;
  }
  const remember = () => {
    if (sanctuarySelect.value) localStorage.setItem(storageKey, sanctuarySelect.value);
    else localStorage.removeItem(storageKey);
  };
  sanctuarySelect.addEventListener("change", remember);
  document.querySelectorAll("[data-sanctuary-step]").forEach((button) => {
    button.addEventListener("click", () => {
      const delta = Number(button.getAttribute("data-sanctuary-step"));
      const current = Number(sanctuarySelect.value);
      const next = current ? current + delta : delta > 0 ? 1 : 0;
      if (next < 1 || next > 30) return;
      sanctuarySelect.value = String(next);
      remember();
    });
  });
}

const dayNumber = utcDuelDay();
document.querySelectorAll("[data-day]").forEach((node) => {
  if (!node.closest(".day-jump") && !node.classList.contains("day-block")) return;
  const isToday = dayNumber !== null && node.getAttribute("data-day") === String(dayNumber);
  node.classList.toggle("is-today", isToday);
  const label = node.querySelector("[data-day-label]");
  if (label) {
    const base = label.textContent.replace(" · today", "");
    label.textContent = isToday ? `${base} · today` : base;
  }
});

