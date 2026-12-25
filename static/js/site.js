const toggle = document.querySelector(".nav-toggle");
const nav = document.querySelector("#site-nav");
const header = document.querySelector(".site-header");

function setNavOpen(open) {
  if (!toggle || !nav) return;
  nav.classList.toggle("open", open);
  toggle.setAttribute("aria-expanded", String(open));
  toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  document.body.classList.toggle("nav-open", open);
}

if (toggle && nav) {
  toggle.addEventListener("click", () => {
    setNavOpen(!nav.classList.contains("open"));
  });

  nav.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => setNavOpen(false));
  });

  document.addEventListener("click", (event) => {
    if (!nav.classList.contains("open")) return;
    if (nav.contains(event.target) || toggle.contains(event.target)) return;
    setNavOpen(false);
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && nav.classList.contains("open")) {
      setNavOpen(false);
      toggle.focus();
    }
  });
}

if (header) {
  const syncHeader = () => header.classList.toggle("is-scrolled", window.scrollY > 8);
  window.addEventListener("scroll", syncHeader, { passive: true });
  syncHeader();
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

function utcDuelDay() {
  const weekday = new Date().getUTCDay();
  return weekday === 0 ? null : weekday;
}

const todayCard = document.querySelector("[data-today-card]");
if (todayCard) {
  const dayNumber = utcDuelDay();
  const kicker = todayCard.querySelector("[data-today-kicker]");
  const title = todayCard.querySelector("[data-today-title]");
  const detail = todayCard.querySelector("[data-today-detail]");
  const cta = todayCard.querySelector("[data-today-cta]");
  if (dayNumber === null) {
    if (kicker) kicker.textContent = "Sunday · UTC";
    if (title) title.textContent = "Rest day";
    if (detail) {
      detail.textContent = "The uploaded duel notes treat Sunday as rest: prepare for next week. Confirm the in-game timer, because the weekday mapping still needs checking.";
    }
    if (cta) {
      cta.textContent = "Open the duel guide →";
      cta.setAttribute("href", "/ava");
    }
  } else {
    const source = document.querySelector(`#today-data [data-day="${dayNumber}"]`);
    if (source) {
      if (kicker) kicker.textContent = "Provisional mapping · UTC";
      if (title) title.textContent = source.getAttribute("data-theme") || "";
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

const dayNumber = utcDuelDay();
document.querySelectorAll("[data-day]").forEach((node) => {
  if (!node.closest(".day-jump") && !node.classList.contains("day-block")) return;
  const isToday = dayNumber !== null && node.getAttribute("data-day") === String(dayNumber);
  node.classList.toggle("is-today", isToday);
  const label = node.querySelector("[data-day-label]");
  if (label) {
    const base = label.textContent.replace(" · provisional today", "");
    label.textContent = isToday ? `${base} · provisional today` : base;
  }
});

const sanctuarySelect = document.querySelector("#sanctuary-level");
if (sanctuarySelect) {
  const prompt = document.querySelector("#sanctuary-prompt");
  const result = document.querySelector("#sanctuary-result");
  const maxed = document.querySelector("#sanctuary-max");
  const targetLabel = result && result.querySelector("[data-sanctuary-target]");
  const buildingList = result && result.querySelector("[data-sanctuary-buildings]");
  const starsLabel = result && result.querySelector("[data-sanctuary-stars]");
  const noteLabel = result && result.querySelector("[data-sanctuary-note]");
  const currentLevel = maxed && maxed.querySelector("[data-current-level]");
  const rows = new Map();
  document.querySelectorAll("#sanctuary-data [data-target]").forEach((node) => {
    rows.set(node.getAttribute("data-target"), node);
  });

  const showNextBuildings = () => {
    const current = sanctuarySelect.value;
    if (prompt) prompt.hidden = current !== "";
    if (result) result.hidden = true;
    if (maxed) maxed.hidden = true;
    if (!current) return;

    const source = rows.get(String(Number(current) + 1));
    if (!source) {
      if (maxed) {
        if (currentLevel) currentLevel.textContent = current;
        maxed.hidden = false;
      }
      return;
    }

    const buildings = source.getAttribute("data-buildings") || "";
    const stars = source.getAttribute("data-stars") || "";
    const note = source.getAttribute("data-note") || "";
    if (targetLabel) targetLabel.textContent = `Sanctuary ${source.getAttribute("data-target")}`;
    if (buildingList) {
      buildingList.replaceChildren();
      const items = buildings.startsWith("None")
        ? [buildings]
        : buildings.split(", ").filter(Boolean);
      items.forEach((item) => {
        const li = document.createElement("li");
        li.textContent = item;
        buildingList.append(li);
      });
    }
    if (starsLabel) {
      starsLabel.textContent = stars === "—" || stars === ""
        ? "Clinic stars: none listed"
        : `Clinic stars: ${stars}`;
    }
    if (noteLabel) {
      noteLabel.textContent = note;
      noteLabel.hidden = note === "";
    }
    if (result) result.hidden = false;
  };

  sanctuarySelect.addEventListener("change", showNextBuildings);
  showNextBuildings();
}
