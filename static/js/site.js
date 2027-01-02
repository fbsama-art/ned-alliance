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

const MODE_KEY = "ned-site-mode";

function currentMode() {
  return document.documentElement.getAttribute("data-site-mode") === "advanced" ? "advanced" : "beginner";
}

function syncModeToggles(mode) {
  document.querySelectorAll("[data-mode-toggle]").forEach((toggle) => {
    toggle.setAttribute("aria-checked", mode === "advanced" ? "true" : "false");
  });
}

function setSiteMode(mode) {
  const next = mode === "advanced" ? "advanced" : "beginner";
  try {
    localStorage.setItem(MODE_KEY, next);
  } catch (_err) {}
  document.documentElement.setAttribute("data-site-mode", next);
  syncModeToggles(next);
  const path = (location.pathname || "/").replace(/\/+$/, "") || "/";
  if (next === "beginner" && path !== "/" && path !== "/index.html") {
    location.replace("/");
    return;
  }
  window.dispatchEvent(new Event("resize"));
  window.dispatchEvent(new Event("ned-mode-change"));
}

syncModeToggles(currentMode());
document.querySelectorAll("[data-mode-toggle]").forEach((toggle) => {
  toggle.addEventListener("click", () => {
    setSiteMode(currentMode() === "advanced" ? "beginner" : "advanced");
  });
});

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
  const mark = header.querySelector(".brand-mark");
  const inner = header.querySelector(".header-inner");
  const navBar = header.querySelector(".site-nav");
  const logoSwitch = header.querySelector(".mode-switch-logo");
  const menuSwitch = header.querySelector(".mode-switch-menu");
  const navToggle = header.querySelector(".nav-toggle");
  let brandHeight = 0;
  let fullHeader = 0;
  let compactHeader = 68;
  let fullPadTop = 22;
  let fullPadBottom = 18;
  let fullMark = 156;
  let compactMark = 44;
  let ticking = false;
  const start = { logo: null, nav: null, logoSwitch: null, menuSwitch: null, toggle: null };
  const compact = { logo: null, nav: null, logoSwitch: null, menuSwitch: null, toggle: null, header: 68 };

  const narrowHeader = () => window.matchMedia("(max-width: 1100px)").matches;
  const advancedMode = () => document.documentElement.getAttribute("data-site-mode") === "advanced";

  const clearMotion = (node) => {
    if (!node) return;
    node.style.transform = "";
    node.style.opacity = "";
    node.style.pointerEvents = "";
    node.style.left = "";
    node.style.top = "";
    node.style.right = "";
    node.style.bottom = "";
  };

  const boxOf = (node) => {
    if (!node || getComputedStyle(node).display === "none") return null;
    const rect = node.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
      width: rect.width,
      height: rect.height,
    };
  };

  const lerpBox = (from, to, progress) => {
    if (!from && !to) return null;
    if (!from) return to;
    if (!to) return from;
    return {
      x: from.x + (to.x - from.x) * progress,
      y: from.y + (to.y - from.y) * progress,
    };
  };

  const placeAt = (node, target) => {
    const layout = boxOf(node);
    if (!node || !layout || !target) return;
    node.style.transform = `translate(${target.x - layout.x}px, ${target.y - layout.y}px)`;
  };

  const resetInlineHeader = () => {
    header.classList.remove("is-compact", "is-morphing");
    document.documentElement.classList.remove("is-compact-header");
    header.style.height = "";
    clearMotion(brand);
    clearMotion(navBar);
    clearMotion(logoSwitch);
    clearMotion(menuSwitch);
    clearMotion(navToggle);
    if (mark) {
      mark.style.width = "";
      mark.style.height = "";
    }
    if (brand) {
      brand.style.maxHeight = "none";
      brand.style.opacity = "1";
      brand.style.overflow = "visible";
    }
    if (inner) {
      inner.style.minHeight = "";
      inner.style.height = "";
      inner.style.paddingTop = "";
      inner.style.paddingBottom = "";
    }
  };

  const settleHeaderAnimation = () => {
    if (!header.getAnimations) return;
    header.getAnimations().forEach((animation) => {
      try { animation.finish(); } catch (_err) {}
    });
  };

  const readSizes = () => {
    if (!brand || !inner || !mark) return;
    settleHeaderAnimation();
    resetInlineHeader();
    brandHeight = brand.scrollHeight;
    fullMark = mark.getBoundingClientRect().width || (narrowHeader() ? 112 : 156);
    compactMark = narrowHeader() ? 40 : 44;
    const styles = getComputedStyle(inner);
    fullPadTop = parseFloat(styles.paddingTop) || 0;
    fullPadBottom = parseFloat(styles.paddingBottom) || 0;
    const compactGuess = narrowHeader() ? 60 : 68;
    fullHeader = Math.max(header.offsetHeight, brandHeight + compactGuess);
    document.documentElement.style.setProperty("--header", `${fullHeader}px`);
    document.documentElement.style.setProperty("--header-space", `${fullHeader}px`);
    inner.style.minHeight = `${fullHeader}px`;
    start.logo = boxOf(mark);
    start.nav = boxOf(navBar);
    start.logoSwitch = boxOf(logoSwitch);
    start.menuSwitch = boxOf(menuSwitch);
    start.toggle = boxOf(navToggle);

    document.documentElement.style.setProperty("--header", `${compactGuess}px`);
    inner.style.minHeight = `${compactGuess}px`;
    header.style.height = `${compactGuess}px`;
    header.classList.add("is-compact");
    compact.logo = boxOf(mark);
    compact.nav = boxOf(navBar);
    compact.logoSwitch = boxOf(logoSwitch);
    compact.menuSwitch = boxOf(menuSwitch);
    compact.toggle = boxOf(navToggle);
    compact.header = header.getBoundingClientRect().height || compactGuess;
    compactHeader = compact.header;
    header.classList.remove("is-compact");
    header.style.height = "";
    inner.style.minHeight = "";
    document.documentElement.style.setProperty("--header", `${fullHeader}px`);
  };

  const applyHeader = () => {
    ticking = false;
    if (!brandHeight) readSizes();
    const range = Math.max(brandHeight, 1);
    const progress = Math.min(1, Math.max(0, window.scrollY / range));
    const settled = progress <= 0 || progress >= 0.999;
    const headerHeight = fullHeader - (fullHeader - compactHeader) * progress;
    const padTop = fullPadTop - (fullPadTop - 10) * progress;
    const padBottom = fullPadBottom - (fullPadBottom - 10) * progress;
    const markSize = fullMark + (compactMark - fullMark) * progress;
    header.classList.toggle("is-scrolled", window.scrollY > 8);
    header.classList.toggle("is-compact", progress >= 0.999);
    header.classList.toggle("is-morphing", !settled);
    document.documentElement.classList.toggle("is-compact-header", progress >= 0.999);
    document.documentElement.style.setProperty("--header", `${progress >= 0.999 ? compactHeader : headerHeight}px`);
    header.style.setProperty("--logo-progress", progress.toFixed(4));

    if (settled) {
      header.style.height = progress >= 0.999 ? `${compactHeader}px` : "";
      if (progress <= 0) {
        document.documentElement.style.setProperty("--header", `${fullHeader}px`);
      }
      if (inner) {
        inner.style.minHeight = progress >= 0.999 ? `${compactHeader}px` : `${fullHeader}px`;
        inner.style.height = "";
        inner.style.paddingTop = "";
        inner.style.paddingBottom = "";
      }
      clearMotion(brand);
      clearMotion(navBar);
      clearMotion(logoSwitch);
      clearMotion(menuSwitch);
      clearMotion(navToggle);
      if (mark) {
        mark.style.width = "";
        mark.style.height = "";
      }
      if (brand) {
        brand.style.maxHeight = "none";
        brand.style.opacity = "1";
        brand.style.overflow = "visible";
        brand.style.marginBottom = "";
        brand.setAttribute("aria-hidden", "false");
        brand.removeAttribute("tabindex");
      }
      return;
    }

    header.style.height = `${headerHeight}px`;
    if (inner) {
      inner.style.minHeight = `${headerHeight}px`;
      inner.style.height = `${headerHeight}px`;
      inner.style.paddingTop = `${padTop}px`;
      inner.style.paddingBottom = `${padBottom}px`;
    }
    if (brand && mark) {
      brand.style.maxHeight = "none";
      brand.style.opacity = "1";
      brand.style.overflow = "visible";
      brand.style.marginBottom = "0px";
      mark.style.width = `${markSize}px`;
      mark.style.height = `${markSize}px`;
      brand.setAttribute("aria-hidden", "false");
      brand.removeAttribute("tabindex");
    }

    clearMotion(brand);
    clearMotion(navBar);
    clearMotion(logoSwitch);
    clearMotion(menuSwitch);
    clearMotion(navToggle);

    const logoTarget = lerpBox(start.logo, compact.logo, progress);
    if (logoTarget && start.logo && compact.logo && advancedMode() && !narrowHeader()) {
      const travel = Math.min(1, progress / 0.42);
      const startLeft = start.logo.x - start.logo.width / 2;
      const endLeft = compact.logo.x - compact.logo.width / 2;
      logoTarget.x = startLeft + (endLeft - startLeft) * travel + markSize / 2;
    }
    if (logoTarget) {
      const half = markSize / 2;
      logoTarget.x = Math.min(Math.max(logoTarget.x, half + 4), window.innerWidth - half - 4);
      if (advancedMode() && !narrowHeader() && start.nav && compact.nav) {
        const navTarget = lerpBox(start.nav, compact.nav, progress);
        const navHeight = start.nav.height + (compact.nav.height - start.nav.height) * progress;
        const navWidth = start.nav.width + (compact.nav.width - start.nav.width) * progress;
        const navTop = navTarget.y - navHeight / 2;
        const navLeft = navTarget.x - navWidth / 2;
        const overlapsNav = logoTarget.x + half > navLeft - 10;
        const clearCenter = navTop - 12 - half;
        if (overlapsNav && logoTarget.y > clearCenter) logoTarget.y = clearCenter;
      }
      logoTarget.y = Math.max(logoTarget.y, half + 2);
    }
    if (advancedMode() && !narrowHeader()) {
      placeAt(navBar, lerpBox(start.nav, compact.nav, progress));
      placeAt(menuSwitch, lerpBox(start.menuSwitch, compact.menuSwitch, progress));
      if (logoSwitch) {
        logoSwitch.style.opacity = String(Math.max(0, 1 - progress));
        logoSwitch.style.pointerEvents = progress > 0.2 ? "none" : "";
        placeAt(logoSwitch, start.logoSwitch);
      }
    }

    placeAt(brand, logoTarget);

    if (!(advancedMode() && !narrowHeader())) {
      if (!narrowHeader()) {
        const switchEnd = compact.menuSwitch || compact.logoSwitch;
        placeAt(logoSwitch, lerpBox(start.logoSwitch, switchEnd, progress));
      } else {
        placeAt(logoSwitch, lerpBox(start.logoSwitch, compact.logoSwitch, progress));
        if (advancedMode()) placeAt(navToggle, lerpBox(start.toggle, compact.toggle, progress));
      }
    }
  };

  const syncHeader = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(applyHeader);
  };

  const bootHeader = () => {
    readSizes();
    applyHeader();
  };
  const bootHeaderWhenSettled = () => {
    const animations = header.getAnimations ? header.getAnimations() : [];
    const pending = animations.filter((animation) => animation.playState === "running" || animation.playState === "pending");
    if (!pending.length) {
      bootHeader();
      return;
    }
    Promise.all(pending.map((animation) => animation.finished.catch(() => {}))).then(bootHeader);
  };
  bootHeader();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(bootHeaderWhenSettled);
  else bootHeaderWhenSettled();
  window.addEventListener("load", bootHeader);
  window.addEventListener("scroll", syncHeader, { passive: true });
  window.addEventListener("resize", () => {
    readSizes();
    applyHeader();
  });
  window.addEventListener("ned-mode-change", () => {
    readSizes();
    applyHeader();
  });
}

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
if (!reduceMotion && "IntersectionObserver" in window) {
  document.documentElement.classList.add("motion");
  const nodes = document.querySelectorAll(
    ".hero, .page-hero, .home-duel, .home-sanctuary, .day-jump, .day-block, .era-list, .faq-group, .page > section, .note-panel, .caveat-stack, .calendar-day, .code-card, .site-footer, .beginner-start, .beginner-era, .beginner-codes"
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

  const watchVisible = () => {
    nodes.forEach(watch);
    nodes.forEach((node) => {
      if (!node.classList.contains("reveal") || node.classList.contains("is-in")) return;
      if (node.getClientRects().length === 0) return;
      const box = node.getBoundingClientRect();
      if (box.bottom > 0 && box.top < window.innerHeight) node.classList.add("is-in");
    });
  };
  window.addEventListener("hashchange", watchVisible);
  window.addEventListener("load", watchVisible);
  window.addEventListener("ned-duel-day-change", () => {
    watchVisible();
    requestAnimationFrame(watchVisible);
  });
  window.addEventListener("ned-mode-change", () => {
    watchVisible();
    requestAnimationFrame(watchVisible);
  });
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

document.querySelectorAll("[data-today-card]").forEach((todayCard) => {
  const dayNumber = utcDuelDay();
  const title = todayCard.querySelector("[data-today-title]");
  const detail = todayCard.querySelector("[data-today-detail]");
  const cta = todayCard.querySelector("[data-today-cta]");
  const duelHref = todayCard.closest(".beginner-home") ? "#beginner-duel" : "#today-duel";
  if (dayNumber === null) {
    if (title) title.textContent = "Rest day";
    if (detail) {
      detail.textContent = "There is no Alliance Duel task list. The notes say to prepare for next week.";
    }
    if (cta) {
      cta.textContent = "Open today’s tasks →";
      cta.setAttribute("href", duelHref);
    }
  } else {
    const source = document.querySelector(`#today-data [data-day="${dayNumber}"]`);
    if (source) {
      if (title) title.textContent = source.getAttribute("data-title") || source.getAttribute("data-theme") || "";
      if (detail) detail.textContent = source.getAttribute("data-blurb") || "";
      if (cta) {
        cta.textContent = "See today’s point table →";
        cta.setAttribute("href", duelHref);
      }
    }
  }
});

const HOME_DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
let selectedHomeDay = null;

function todayHomeDay() {
  const today = utcDuelDay();
  return today === null ? 0 : today;
}

function parseHomeDayHash(hash = location.hash) {
  const id = String(hash || "").replace(/^#/, "");
  const match = /^day-([1-6])$/.exec(id);
  if (match) return Number(match[1]);
  if (id === "sunday" || id === "day-rest") return 0;
  return null;
}

function homeDayHash(day) {
  return day === 0 ? "#sunday" : `#day-${day}`;
}

function visibleHomeDuel() {
  const modeRoot = currentMode() === "advanced" ? ".advanced-home" : ".beginner-home";
  return document.querySelector(`${modeRoot} [data-home-duel]`);
}

function revealHomeDayOption(button) {
  const scroller = button.closest(".day-switch-scroller");
  if (!scroller) return;
  const buttonRect = button.getBoundingClientRect();
  const scrollerRect = scroller.getBoundingClientRect();
  if (buttonRect.left < scrollerRect.left) {
    scroller.scrollLeft -= scrollerRect.left - buttonRect.left;
  } else if (buttonRect.right > scrollerRect.right) {
    scroller.scrollLeft += buttonRect.right - scrollerRect.right;
  }
}

function showHomeDuelDay(day = selectedHomeDay ?? todayHomeDay()) {
  selectedHomeDay = day;
  const today = utcDuelDay();
  document.querySelectorAll("[data-home-duel]").forEach((homeDuel) => {
    homeDuel.querySelectorAll("[data-home-day]").forEach((block) => {
      const number = Number(block.getAttribute("data-home-day"));
      const isToday = today !== null && number === today;
      block.hidden = number !== day;
      block.classList.toggle("is-today", isToday);
      const label = block.querySelector("[data-home-day-label]");
      if (label) {
        const weekday = label.getAttribute("data-home-weekday") || label.textContent.replace(" · today", "");
        label.textContent = isToday ? `${weekday} · today` : weekday;
      }
    });
    const rest = homeDuel.querySelector("[data-home-rest]");
    if (rest) {
      rest.hidden = day !== 0;
      rest.classList.toggle("is-today", today === null);
    }
    homeDuel.querySelectorAll("[data-home-day-pick]").forEach((button) => {
      const number = Number(button.getAttribute("data-home-day-pick"));
      const on = number === day;
      const isToday = (number === 0 && today === null) || number === today;
      button.setAttribute("aria-pressed", on ? "true" : "false");
      button.setAttribute("aria-selected", on ? "true" : "false");
      button.classList.toggle("is-today", isToday);
      if (isToday) button.setAttribute("aria-current", "date");
      else button.removeAttribute("aria-current");
      const todayMark = button.querySelector(".day-switch-today");
      if (todayMark) todayMark.hidden = !isToday;
      if (on) revealHomeDayOption(button);
    });
    homeDuel.querySelectorAll(".table-wrap").forEach((wrap) => {
      if (typeof wrap._updateScrollHint === "function") wrap._updateScrollHint();
    });
  });
  window.dispatchEvent(new Event("ned-duel-day-change"));
}

function selectHomeDay(day, updateHash) {
  showHomeDuelDay(day);
  if (updateHash) {
    const nextHash = homeDayHash(day);
    if (location.hash !== nextHash) history.replaceState(null, "", `${location.pathname}${location.search}${nextHash}`);
  }
  const homeDuel = visibleHomeDuel();
  const panel = homeDuel && (day === 0
    ? homeDuel.querySelector("[data-home-rest]")
    : homeDuel.querySelector(`[data-home-day="${day}"]`));
  if (panel) panel.scrollIntoView({ block: "start" });
}

function applyHomeDayFromLocation(scroll) {
  const hash = location.hash;
  if (hash === "#beginner-duel" || hash === "#today-duel") {
    showHomeDuelDay(todayHomeDay());
    return;
  }
  const fromHash = parseHomeDayHash(hash);
  showHomeDuelDay(fromHash === null ? todayHomeDay() : fromHash);
  if (scroll && fromHash !== null) {
    const target = visibleHomeDuel();
    if (target) target.scrollIntoView({ block: "start" });
  }
}

document.querySelectorAll("[data-home-day-nav]").forEach((nav) => {
  nav.querySelectorAll("[data-home-day-pick]").forEach((button) => {
    button.addEventListener("click", () => {
      selectHomeDay(Number(button.getAttribute("data-home-day-pick")), true);
    });
  });
  const track = nav.querySelector(".day-switch-track");
  if (track) {
    track.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowRight" && event.key !== "ArrowLeft" && event.key !== "Home" && event.key !== "End") return;
      event.preventDefault();
      const current = selectedHomeDay ?? todayHomeDay();
      const index = HOME_DAY_ORDER.indexOf(current);
      let next = current;
      if (event.key === "ArrowRight") next = HOME_DAY_ORDER[(index + 1) % HOME_DAY_ORDER.length];
      if (event.key === "ArrowLeft") next = HOME_DAY_ORDER[(index - 1 + HOME_DAY_ORDER.length) % HOME_DAY_ORDER.length];
      if (event.key === "Home") next = HOME_DAY_ORDER[0];
      if (event.key === "End") next = HOME_DAY_ORDER[HOME_DAY_ORDER.length - 1];
      selectHomeDay(next, true);
      const selected = nav.querySelector(`[data-home-day-pick="${next}"]`);
      if (selected) selected.focus();
    });
  }
});

applyHomeDayFromLocation(true);
window.addEventListener("hashchange", () => applyHomeDayFromLocation(true));
window.addEventListener("ned-mode-change", () => {
  showHomeDuelDay(selectedHomeDay ?? todayHomeDay());
});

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

const countdowns = [...document.querySelectorAll("[data-countdown]")];
if (countdowns.length) {
  const circumference = 326.73;
  const tick = () => {
    const now = new Date();
    let next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 2);
    if (now.getTime() >= next) next += 86400000;
    const remaining = Math.max(0, next - now.getTime());
    const hours = Math.floor(remaining / 3600000);
    const minutes = Math.floor((remaining % 3600000) / 60000);
    const seconds = Math.floor((remaining % 60000) / 1000);
    const text = `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
    countdowns.forEach((countdown) => {
      const label = countdown.querySelector("[data-countdown-label]");
      const ring = countdown.querySelector("[data-countdown-ring]");
      if (label) label.textContent = text;
      if (ring) {
        const elapsed = 1 - remaining / 86400000;
        ring.style.strokeDashoffset = String(circumference * elapsed);
      }
    });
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
  const watchPoints = () => {
    pointNodes.forEach((node) => {
      if (node.closest("[hidden]") || node.getClientRects().length === 0) return;
      pointObserver.observe(node);
    });
  };
  watchPoints();
  window.addEventListener("ned-mode-change", watchPoints);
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

function memberFaceMarkup(row) {
  const avatarSrc = safeFacePath(row.avatar);
  const frameSrc = safeFacePath(row.frame);
  const letter = String(row.initial || "?").slice(0, 1);
  const avatar = avatarSrc
    ? `<img class="member-avatar" src="${avatarSrc}" alt="" width="40" height="40" loading="lazy">`
    : `<span class="member-avatar is-letter"></span>`;
  const frame = frameSrc
    ? `<img class="member-frame" src="${frameSrc}" alt="" width="48" height="48" loading="lazy">`
    : "";
  const face = document.createElement("span");
  face.className = "member-face";
  face.innerHTML = avatar + frame;
  const letterNode = face.querySelector(".member-avatar.is-letter");
  if (letterNode) letterNode.textContent = letter;
  const image = face.querySelector("img.member-avatar");
  if (image) image.setAttribute("data-initial", letter);
  return face.outerHTML;
}

function heroFaceMarkup(hero, size) {
  const quality = hero && (hero.quality === "q5" || hero.quality === "q4" || hero.quality === "q3") ? hero.quality : "";
  const image = hero && typeof hero.image === "string" && hero.image.startsWith("/static/heroes/")
    ? `<img src="${hero.image}" alt="" width="${size}" height="${size}" loading="lazy">`
    : `<span class="hero-letter"></span>`;
  return `<span class="member-hero-face ${quality}">${image}<span class="member-hero-level"></span></span>`;
}

function memberSquadMarkup(row) {
  if (row && row.profileMissing) {
    return `<p class="member-missing">Player profile is missing. Power, sanctuary, kills, and squads are not shown from the alliance card.</p>`;
  }
  const squads = row && row.squads;
  if (!Array.isArray(squads) || !squads.length) {
    return `<p class="member-nosquad">No squad recording is stored for this player.</p>`;
  }
  const top = row.topHero || row.top_hero;
  const best = row.hasTopHero || row.has_top_hero
    ? `<div class="member-best">${heroFaceMarkup(top && top.hero, 52).replace("member-hero-face", "member-best-face")}<span class="member-best-copy"><small>Best hero</small><strong></strong><span></span></span></div>`
    : "";
  const items = squads.map((squad) => {
    const heroes = Array.isArray(squad.heroes) ? squad.heroes : [];
    const heroList = heroes.length
      ? `<ul class="member-squad-heroes">${heroes.map((hero) => `<li>${heroFaceMarkup(hero, 56)}<span class="member-hero-name"></span><span class="member-hero-stars"></span></li>`).join("")}</ul>`
      : `<p class="member-squad-empty">No heroes recorded</p>`;
    const troops = Array.isArray(squad.troops) ? squad.troops : [];
    const troopList = troops.length
      ? `<ul class="member-troop-list">${troops.map((troop) => {
          const image = typeof troop.image === "string" && troop.image.startsWith("/static/troops/")
            ? `<img src="${troop.image}" alt="" width="28" height="28" loading="lazy">`
            : "";
          return `<li>${image}<span></span><b></b></li>`;
        }).join("")}</ul>`
      : "";
    const bar = squad.hasLoad || squad.has_load
      ? `<span class="member-troop-bar" aria-hidden="true"><span></span></span>`
      : "";
    return `<li class="member-squad"><header class="member-squad-top"><span class="member-squad-num"></span><strong></strong><span class="member-squad-power"><small>Power</small><b></b></span></header>${heroList}<p class="member-squad-troops"><span>Troops</span>${bar}<b></b></p>${troopList}<p class="member-squad-seen"></p></li>`;
  }).join("");
  return `<section class="member-squad-panel"><header class="member-squad-panel-head"><h2>Squads</h2></header>${best}<ul class="member-squads">${items}</ul></section>`;
}

function bindMemberImages(root) {
  root.querySelectorAll("img.member-avatar").forEach((image) => {
    const letter = image.getAttribute("data-initial") || "?";
    const useLetter = () => {
      const span = document.createElement("span");
      span.className = "member-avatar is-letter";
      span.textContent = letter;
      image.replaceWith(span);
    };
    image.addEventListener("error", useLetter);
    if (image.complete && image.naturalWidth === 0) useLetter();
  });
}

function renderMembers(page, roster) {
  const list = page.querySelector("[data-members-list]");
  const lede = page.querySelector("[data-members-lede]");
  const note = page.querySelector("[data-members-note]");
  if (!list) return;
  if (lede) {
    lede.textContent = `${roster.rows.length} players from the saved tracker copy. Each row shows the in-game image, and power, sanctuary, kills, and squads from the player profile.`;
  }
  if (note && roster.note) note.textContent = roster.note;
  list.replaceChildren();
  roster.rows.forEach((row) => {
    const article = document.createElement("article");
    article.className = "member-row";
    article.innerHTML = `<header class="member-head">${memberFaceMarkup(row)}<span class="member-id"><strong class="member-name"></strong><span class="member-meta"></span></span><span class="member-stat"><small>Power</small><b></b></span><span class="member-stat"><small>Kills</small><b></b></span></header>${memberSquadMarkup(row)}`;
    article.querySelector(".member-name").textContent = row.name || "";
    article.querySelector(".member-meta").textContent = row.profileMissing
      ? `${row.rank || "—"} · Profile missing`
      : `${row.rank || "—"} · Sanctuary ${row.sanctuary || "—"}`;
    const stats = article.querySelectorAll(".member-stat b");
    if (stats[0]) stats[0].textContent = row.power || "—";
    if (stats[1]) stats[1].textContent = row.kills || "—";
    const best = article.querySelector(".member-best");
    const topHero = (row.topHero || row.top_hero || {}).hero || {};
    if (best) {
      const letter = best.querySelector(".hero-letter");
      if (letter) letter.textContent = String(topHero.initial || "?").slice(0, 1);
      const level = best.querySelector(".member-hero-level");
      if (level) level.textContent = topHero.level || "—";
      const name = best.querySelector("strong");
      if (name) name.textContent = topHero.name || "Hero";
      const detail = best.querySelector(".member-best-copy span:last-child");
      if (detail) detail.textContent = (row.topHero || row.top_hero || {}).detail || "";
    }
    const squadNodes = [...article.querySelectorAll(".member-squad")];
    (row.squads || []).forEach((squad, index) => {
      const node = squadNodes[index];
      if (!node) return;
      const number = node.querySelector(".member-squad-num");
      if (number) number.textContent = squad.number || "";
      const label = node.querySelector(".member-squad-top strong");
      if (label) label.textContent = squad.label || `Squad ${squad.number || ""}`;
      const power = node.querySelector(".member-squad-power b");
      if (power) power.textContent = squad.power || "—";
      const heroes = Array.isArray(squad.heroes) ? squad.heroes : [];
      [...node.querySelectorAll(".member-squad-heroes li")].forEach((heroNode, heroIndex) => {
        const hero = heroes[heroIndex] || {};
        const letter = heroNode.querySelector(".hero-letter");
        if (letter) letter.textContent = String(hero.initial || "?").slice(0, 1);
        const level = heroNode.querySelector(".member-hero-level");
        if (level) level.textContent = hero.level || "—";
        const name = heroNode.querySelector(".member-hero-name");
        if (name) name.textContent = hero.name || "Hero";
        const stars = heroNode.querySelector(".member-hero-stars");
        if (stars) stars.textContent = hero.stars ? `★${hero.stars}` : "";
      });
      const troopText = node.querySelector(".member-squad-troops b");
      if (troopText) troopText.textContent = squad.troopText || squad.troop_text || "—";
      const bar = node.querySelector(".member-troop-bar span");
      if (bar) {
        const pct = Number(squad.troopPct || squad.troop_pct || 0);
        bar.style.width = `${Math.min(100, Math.max(0, pct))}%`;
      }
      const troops = Array.isArray(squad.troops) ? squad.troops : [];
      [...node.querySelectorAll(".member-troop-list li")].forEach((troopNode, troopIndex) => {
        const troop = troops[troopIndex] || {};
        const tier = troopNode.querySelector("span");
        const count = troopNode.querySelector("b");
        if (tier) tier.textContent = troop.tier ? `T${troop.tier}` : "";
        if (count) count.textContent = troop.count || "";
      });
      const seen = node.querySelector(".member-squad-seen");
      if (seen) seen.textContent = `Last seen ${squad.seen || "date unknown"}`;
    });
    list.append(article);
  });
  bindMemberImages(list);
}

async function loadMembersPage() {
  const page = document.querySelector("[data-members-page]");
  if (!page) return;
  bindMemberImages(page);
  try {
    const response = await fetch("/api/roster", { credentials: "same-origin" });
    if (!response.ok) return;
    const roster = await response.json();
    if (!roster || !roster.live || !Array.isArray(roster.rows) || !roster.rows.length) return;
    renderMembers(page, roster);
  } catch (_err) {
    // The rendered list stays when the saved roster endpoint is unavailable.
  }
}

loadMembersPage();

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

