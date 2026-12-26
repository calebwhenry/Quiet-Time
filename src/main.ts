import "@fontsource/instrument-serif/400.css";
import "@fontsource/instrument-serif/400-italic.css";
import "@fontsource-variable/inter";
import "@fontsource-variable/source-serif-4/opsz.css";
import "@fontsource-variable/source-serif-4/opsz-italic.css";
import "./style.css";
import "./mobile.css";
import { tendVersions } from "./versions";
import { sb, configured } from "./supabase";
import { initStore, loadPlan, pullDocs, versionOf, type Plan } from "./store";
import { welcomePage, openFor, lastEmail } from "./auth";
import { challengePage } from "./challenge";
import { challengesPage, pausedPage } from "./challenges";
import { renderWorkspace } from "./workspace";
import { journeyPage, openDay, closeDay, settleMotion } from "./journey";
import { studyPage } from "./study";
import { notesPage, planPage, settingsPage } from "./pages";
import { moveSermonsToNotebook } from "./lessons";
import "./layout.css";
import { dashboard, topbar } from "./home";
import { mountAssistant, setAssistantContext } from "./assistant";
import { mountRecordingIndicator } from "./recordingUi";
import { initRecordings } from "./recorder";
import { h } from "./ui";
import { isDesktop, initDesktop } from "./desktop";
import { startActivity } from "./activity";
import { isPhone, mountMobileNav } from "./mobile";

const root = document.getElementById("app")!;
document.documentElement.dataset.theme = localStorage.getItem("qt-theme") ??
  (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");

let plan: Plan | null = null;
let started = false;
let emailBefore: string | null = null; // who last used this device, before anyone logs in now
let lastDay = 0; // the day whose writing is on screen, if any

async function route() {
  const [path, query] = location.hash.replace(/^#/, "").split("?");
  const params = new URLSearchParams(query ?? "");
  const parts = (path || "/").split("/").filter(Boolean);
  settleMotion();
  window.scrollTo(0, 0);
  const leaving = lastDay; lastDay = 0;
  if (!(leaving && parts[0] === "write")) root.classList.remove("fill-root");
  if (parts[0] !== "day") setAssistantContext({ page: parts[0] || "home" });
  // Phones are for reading: a day's typing opens its passage in the Bible instead.
  if (parts[0] === "day" && plan && isPhone()) {
    const d = plan.days[Math.min(Math.max(Number(parts[1]) || 1, 1), plan.days.length) - 1];
    location.replace(`#/study?p=bible${d?.[0] ? `&r=${d[0].start_id}` : ""}`);
    return;
  }
  if (!plan && ["day", "write", "plan"].includes(parts[0])) { location.replace("#/challenge/transcribe"); return; }
  try {
    if (plan?.paused_on && ["day", "write"].includes(parts[0])) { root.classList.remove("fill-root"); pausedPage(root, topbar(), plan); }
    else if (parts[0] === "day" && plan) {
      const p = plan, d = Number(parts[1]);
      lastDay = d;
      await openDay(root, d, () => renderWorkspace(root, p, d, params.get("v") ? Number(params.get("v")) : undefined));
    }
    else if (parts[0] === "write" && plan) {
      const p = plan;
      if (leaving) await closeDay(root, leaving, () => journeyPage(root, p, topbar(), leaving));
      else await journeyPage(root, p, topbar());
    }
    else if (parts[0] === "challenge" && parts[1] === "memorize") {
      const { memorizePage } = await import("./memorize/page");
      if (location.hash.startsWith("#/challenge/memorize")) await memorizePage(root, topbar(), parts[2] === "choose");
    }
    else if (parts[0] === "challenge" && parts[1] !== "transcribe") await challengesPage(root, topbar(), plan);
    else if (parts[0] === "challenge") await challengePage(root, topbar(), plan && { start_date: plan.start_date, end_date: plan.end_date, translation: plan.translation, plan: plan.plan, paused_on: plan.paused_on }, async () => {
      plan = await loadPlan(); location.hash = "#/write"; });
    else if (parts[0] === "notes") await notesPage(root, params);
    else if (parts[0] === "study") await studyPage(root, params, plan);
    else if (parts[0] === "sermons") { location.replace("#/study?p=notebook"); return; }
    else if (parts[0] === "plan") planPage(root, plan);
    else if (parts[0] === "settings") settingsPage(root, plan);
    else if (parts[0] === "people") {
      const { recordPage } = await import("./record");
      if (location.hash.split("?")[0] === "#/people") recordPage(root, params, topbar());
    }
    else if (parts[0] === "map") { const { mapPage } = await import("./mapView"); await mapPage(root, params, topbar()); }
    else await dashboard(root, plan);
  } catch (e: any) {
    root.replaceChildren(h("main", { class: "page" }, h("h1", {}, "Something went wrong"), h("pre", {}, String(e?.message ?? e)), h("a", { href: "#/" }, "Home")));
  }
}

/** `returning`: the session was already on this device when the app opened. */
async function start(returning: boolean) {
  if (started) return;
  const { data } = await sb.auth.getSession();
  if (!data.session || started) return;
  started = true;
  openFor(data.session.user, returning, emailBefore);
  await initStore();
  startActivity();
  mountAssistant();
  mountRecordingIndicator();
  mountMobileNav();
  initRecordings();
  plan = await loadPlan();
  // The words being written are always on the device they're written on; other downloads are finished and refreshed.
  const tendAll = () => tendVersions(plan && !isPhone() ? versionOf(plan) : null).catch(() => {});
  setTimeout(tendAll, 4000); window.addEventListener("online", tendAll); window.addEventListener("qt-challenge", () => setTimeout(tendAll, 1500));
  pullDocs("notes").catch(() => {});
  // Drafts from the old Sermons section become "My lesson" pages in the notebook.
  Promise.all([pullDocs("sermons"), pullDocs("notebook")]).then(moveSermonsToNotebook).catch(() => {});
  window.addEventListener("hashchange", route);
  // Taken, changed or left, here or on another device. A page being written on is left alone until he moves on.
  window.addEventListener("qt-challenge", async () => {
    plan = await loadPlan();
    if (["", "#/", "#/write", "#/challenge", "#/settings", "#/plan"].includes(location.hash.split("?")[0])) route();
  });
  route();
}

async function boot() {
  if (!configured) {
    root.replaceChildren(h("main", { class: "login" }, h("h1", {}, "Quiet Time"), h("p", {}, "Supabase is not configured. Copy .env.example to .env.local and fill in the project URL and publishable key.")));
    return;
  }
  sb.auth.onAuthStateChange((event) => {
    // Signed out in another tab, or the session was ended: never leave someone's pages on screen.
    if (event === "SIGNED_OUT" && started) location.reload();
  });
  const { data } = await sb.auth.getSession();
  // Offline with a stored session still works: the app runs from IndexedDB.
  emailBefore = lastEmail();
  if (data.session) start(true);
  else welcomePage(root, () => start(false));
}

boot();

initDesktop();
// The website caches itself for offline use; the Mac app already carries everything inside it.
if ("serviceWorker" in navigator && import.meta.env.PROD && !isDesktop) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}
