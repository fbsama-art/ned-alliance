const memberSearch = document.querySelector("[data-member-search]");
if (memberSearch) {
  const cards = [...document.querySelectorAll("[data-member-card]")];
  const empty = document.querySelector("[data-member-empty]");
  const apply = () => {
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

function parisParts(date) {
  const bag = {};
  for (const part of new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris",
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date)) {
    bag[part.type] = part.value;
  }
  const weekdays = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    year: Number(bag.year),
    month: Number(bag.month),
    day: Number(bag.day),
    hour: Number(bag.hour),
    minute: Number(bag.minute),
    weekday: weekdays[bag.weekday],
  };
}

function parisLocalToUtc(year, month, day, hour, minute) {
  let utc = Date.UTC(year, month - 1, day, hour, minute);
  for (let i = 0; i < 4; i += 1) {
    const parts = parisParts(new Date(utc));
    const seen = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
    const wanted = Date.UTC(year, month - 1, day, hour, minute);
    const delta = wanted - seen;
    if (delta === 0) break;
    utc += delta;
  }
  return new Date(utc);
}

function duelWeekday(date = new Date()) {
  const parts = parisParts(date);
  return parts.hour < 3 ? (parts.weekday + 6) % 7 : parts.weekday;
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
  if (clock === "paris") {
    const parts = parisParts(new Date());
    const dayShift = daily || weekday === null ? 0 : (weekday - parts.weekday + 7) % 7;
    const civil = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + dayShift));
    return parisLocalToUtc(civil.getUTCFullYear(), civil.getUTCMonth() + 1, civil.getUTCDate(), hour, minute);
  }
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
  const today = duelWeekday();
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
    const parts = parisParts(now);
    let next = parisLocalToUtc(parts.year, parts.month, parts.day, 3, 0).getTime();
    if (now.getTime() >= next) {
      const tomorrow = parisParts(new Date(next + 26 * 3600000));
      next = parisLocalToUtc(tomorrow.year, tomorrow.month, tomorrow.day, 3, 0).getTime();
    }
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

