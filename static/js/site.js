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

const SERVER_UTC_OFFSET_HOURS = -2;

function pad(value) {
  return String(value).padStart(2, "0");
}

function formatLocal(date) {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function clockParts(date, offsetHours) {
  const shifted = new Date(date.getTime() + offsetHours * 3600000);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth(),
    day: shifted.getUTCDate(),
    weekday: shifted.getUTCDay(),
  };
}

function utcFromClock(clock, weekday, hour, minute, daily) {
  const offset = clock === "server" ? SERVER_UTC_OFFSET_HOURS : 0;
  const parts = clockParts(new Date(), offset);
  const dayShift = daily || weekday === null ? 0 : (weekday - parts.weekday + 7) % 7;
  const civil = Date.UTC(parts.year, parts.month, parts.day + dayShift, hour, minute);
  return new Date(civil - offset * 3600000);
}

const calendarNow = document.querySelector("[data-calendar-now]");
if (calendarNow) {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "your local time";
  calendarNow.textContent = `Times below are shown in ${zone}.`;
}

document.querySelectorAll("[data-clock]").forEach((node) => {
  const clock = node.getAttribute("data-clock");
  const weekdayAttr = node.getAttribute("data-weekday");
  const weekday = weekdayAttr === null ? null : Number(weekdayAttr);
  const daily = node.getAttribute("data-daily") === "true";
  const hour = Number(node.getAttribute("data-hour"));
  const minute = Number(node.getAttribute("data-minute") || "0");
  const start = utcFromClock(clock, weekday, hour, minute, daily);
  const source = node.textContent.trim();
  let local = `${formatLocal(start)} your time`;
  const endHour = node.getAttribute("data-end-hour");
  if (endHour !== null) {
    const endMinute = Number(node.getAttribute("data-end-minute") || "0");
    const end = utcFromClock(clock, weekday, Number(endHour), endMinute, daily);
    local = `${formatLocal(start)}–${formatLocal(end)} your time`;
  }
  node.textContent = "";
  node.append(source, document.createElement("br"), local);
});

const calendarWeek = document.querySelector("[data-calendar-week]");
if (calendarWeek) {
  const serverNow = new Date(Date.now() + SERVER_UTC_OFFSET_HOURS * 3600000);
  const today = serverNow.getUTCDay();
  calendarWeek.querySelectorAll("[data-weekday]").forEach((day) => {
    day.classList.toggle("is-today", Number(day.getAttribute("data-weekday")) === today);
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

document.querySelectorAll('.duel-info[href="#duel-caveats"]').forEach((link) => {
  link.addEventListener("click", () => {
    const notes = document.querySelector("#duel-caveats");
    if (notes && notes.tagName === "DETAILS") notes.open = true;
  });
});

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

