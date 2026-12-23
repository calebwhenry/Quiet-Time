// The phone layout: a tab bar along the bottom (Today, Bible, Notebook, Notes, More) and a "More" sheet for
// the rest. Phones are for reading, listening and notes; typing out Scripture stays on the iPad and Mac.
import { hasChallenge } from "./store";
import { h, syncBadge } from "./ui";

/** Phones, upright or on their side (a phone held sideways is short rather than narrow). */
export const PHONE_MQ = "(max-width: 640px), (max-height: 500px) and (pointer: coarse)";
export const isPhone = () => matchMedia(PHONE_MQ).matches;

const svg = (d: string) => `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">${d}</svg>`;
const S = `fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"`;
const ICON = {
  today: svg(`<path d="M4 17.5h16M7 17.5a5 5 0 0 1 10 0" ${S}/><path d="M12 6v2.5M5.6 9.1l1.7 1.7M18.4 9.1l-1.7 1.7M3 13.5h2M19 13.5h2" ${S}/>`),
  bible: svg(`<path d="M5.5 4.5h11a2 2 0 0 1 2 2v13h-11a2 2 0 0 1-2-2z" ${S}/><path d="M5.5 17.5a2 2 0 0 1 2-2h11M12 7.5v5M9.8 9.6h4.4" ${S}/>`),
  notebook: svg(`<rect x="5.5" y="3.5" width="13" height="17" rx="2" ${S}/><path d="M9 8h6M9 11.5h6M9 15h3.5" ${S}/><path d="M3.8 7.5h2.4M3.8 12h2.4M3.8 16.5h2.4" ${S}/>`),
  notes: svg(`<path d="M5 4.5h14v9.5l-5.5 5.5H5z" ${S}/><path d="M13.5 19.5V14H19" ${S}/>`),
  more: svg(`<circle cx="6" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="18" cy="12" r="1.4" fill="currentColor"/>`),
  people: svg(`<path d="M12 8v4M5 16v-4h14v4" ${S}/><circle cx="12" cy="6" r="2.5" ${S}/><circle cx="5" cy="18" r="2.5" ${S}/><circle cx="19" cy="18" r="2.5" ${S}/>`),
  map: svg(`<path d="M9 5 4 7v12l5-2 6 2 5-2V5l-5 2z" ${S}/><path d="M9 5v12M15 7v12" ${S}/>`),
  days: svg([6, 12, 18].flatMap((y) => [6, 12, 18].map((x) => `<circle cx="${x}" cy="${y}" r="1.7" ${S}/>`)).join("")),
  plan: svg(`<rect x="4" y="5" width="16" height="15" rx="2" ${S}/><path d="M4 9.5h16M8.5 3v4M15.5 3v4M8 13h2M12 13h2M16 13h.5M8 16.5h2M12 16.5h2" ${S}/>`),
  settings: svg(`<circle cx="12" cy="12" r="2.8" ${S}/><path d="M12 3.5v2.2M12 18.3v2.2M20.5 12h-2.2M5.7 12H3.5M18 6l-1.6 1.6M7.6 16.4 6 18M18 18l-1.6-1.6M7.6 7.6 6 6" ${S}/>`),
  sun: svg(`<circle cx="12" cy="12" r="3.6" ${S}/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4" ${S}/>`),
  moon: svg(`<path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z" ${S}/>`),
};

type Tab = "today" | "bible" | "notebook" | "notes" | "more";
function currentTab(): Tab {
  const [path, qs] = location.hash.replace(/^#/, "").split("?");
  const p = path || "/";
  if (p === "/") return "today";
  if (p === "/study") return (new URLSearchParams(qs).get("p") ?? "bible").split(",")[0] === "notebook" ? "notebook" : "bible";
  if (p === "/notes") return "notes";
  return "more";
}

export function mountMobileNav() {
  const link = (tab: Tab, href: string, label: string) =>
    h("a", { class: "tab", href, "data-tab": tab }, h("span", { class: "tab-ic", html: ICON[tab as keyof typeof ICON] }), h("span", { class: "tab-l" }, label));
  const moreBtn = h("button", { class: "tab", type: "button", "data-tab": "more", "aria-haspopup": "dialog", "aria-expanded": "false", onclick: () => openSheet() },
    h("span", { class: "tab-ic", html: ICON.more }), h("span", { class: "tab-l" }, "More"));
  const bar = h("nav", { class: "tabbar", "aria-label": "Sections" },
    link("today", "#/", "Today"), link("bible", "#/study?p=bible", "Bible"), link("notebook", "#/study?p=notebook", "Notebook"),
    link("notes", "#/notes", "Notes"), moreBtn);

  // ---- the More sheet
  const item = (href: string, icon: keyof typeof ICON, label: string, sub: string) =>
    h("a", { class: "sheet-item", href, onclick: () => closeSheet() }, h("span", { class: "sheet-ic", html: ICON[icon] }),
      h("span", { class: "sheet-tx" }, h("span", { class: "sheet-l" }, label), h("span", { class: "sheet-s" }, sub)));
  const themeBtn = (mode: "light" | "dark") => h("button", { type: "button", class: "sheet-theme", "data-mode": mode, onclick: () => setTheme(mode) },
    h("span", { html: ICON[mode === "light" ? "sun" : "moon"] }), mode === "light" ? "Light" : "Dark");
  const themes = h("div", { class: "sheet-themes", role: "group", "aria-label": "Appearance" }, themeBtn("light"), themeBtn("dark"));
  const syncSlot = h("div", { class: "sheet-sync" });
  const sheet = h("div", { class: "sheet", role: "dialog", "aria-modal": "true", "aria-label": "More" },
    h("div", { class: "sheet-grab", "aria-hidden": "true" }),
    h("div", { class: "sheet-items" },
      item("#/write", "days", "Your challenge", "Your progress and projected finish"),
      item("#/challenge", "days", "The Challenge", "Write out the whole Bible"),
      item("#/map", "map", "Map", "Places and journeys of the Bible"),
      item("#/people", "people", "Genealogical Record", "Explore people and their families"),
      item("#/plan", "plan", "Reading plan", "Every day of your challenge"),
      item("#/settings", "settings", "Settings", "Profile, backups and security")),
    h("div", { class: "sheet-foot" }, themes, syncSlot));
  const scrim = h("div", { class: "sheet-scrim", onclick: () => closeSheet() });
  const layer = h("div", { class: "sheet-layer", hidden: true }, scrim, sheet);

  function paintTheme() {
    const t = document.documentElement.dataset.theme;
    themes.querySelectorAll<HTMLElement>(".sheet-theme").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === t)));
  }
  function setTheme(mode: "light" | "dark") {
    document.documentElement.dataset.theme = mode;
    localStorage.setItem("qt-theme", mode);
    paintTheme();
    window.dispatchEvent(new Event("qt-theme"));
  }
  let closeT = 0;
  function openSheet() {
    clearTimeout(closeT);
    for (const [href, on] of [["#/write", true], ["#/plan", true], ["#/challenge", false]] as const) sheet.querySelector<HTMLElement>(`[href="${href}"]`)!.hidden = hasChallenge() !== on;
    syncSlot.replaceChildren(syncBadge());
    paintTheme();
    layer.hidden = false;
    moreBtn.setAttribute("aria-expanded", "true");
    requestAnimationFrame(() => requestAnimationFrame(() => layer.classList.add("in")));
  }
  function closeSheet() {
    if (layer.hidden) return;
    layer.classList.remove("in");
    moreBtn.setAttribute("aria-expanded", "false");
    sheet.style.transform = "";
    closeT = window.setTimeout(() => { layer.hidden = true; }, 320);
  }
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeSheet(); });
  // Pull the sheet down to close it.
  let y0 = 0, dy = 0, dragging = false;
  sheet.addEventListener("touchstart", (e) => { if ((e.target as HTMLElement).closest(".sheet-items") && sheet.scrollTop > 0) return; y0 = e.touches[0].clientY; dy = 0; dragging = true; sheet.style.transition = "none"; }, { passive: true });
  sheet.addEventListener("touchmove", (e) => { if (!dragging) return; dy = Math.max(0, e.touches[0].clientY - y0); sheet.style.transform = `translateY(${dy}px)`; }, { passive: true });
  sheet.addEventListener("touchend", () => {
    if (!dragging) return; dragging = false; sheet.style.transition = "";
    if (dy > 70) closeSheet(); else sheet.style.transform = "";
  });

  const paint = () => {
    const t = currentTab();
    bar.querySelectorAll<HTMLElement>(".tab").forEach((a) => {
      if (a.dataset.tab === t) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
  };
  window.addEventListener("hashchange", () => { closeSheet(); paint(); });
  paint();
  document.body.append(bar, layer);
}
