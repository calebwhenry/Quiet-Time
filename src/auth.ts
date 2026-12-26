// Arriving: the first screen anyone sees, creating a profile, logging in, and getting back in with a recovery code.
// Supabase keeps the session on the device, so someone who has logged in stays logged in until they sign out.
import { sb } from "./supabase";
import { destroy, useDatabase } from "./idb";
import { h, ask } from "./ui";
import { SITE } from "./desktop";
import { dawnStage, wordmark } from "./hero";
import "./auth.css";

const EMAIL_KEY = "qt-email", LEGACY_KEY = "qt-db-owner", LAST_KEY = "qt-user";
const PERSONAL = ["qt-bible-pos", "qt-nb-mode", "qt-study-tab"]; // plus the assistant's thread, below

/**
 * Give each person their own storage on a shared device. The app once had a single user, whose writing sits in the
 * database called "quiet-time": it stays with whoever was logged in when this version arrived (or logs back in with
 * the same email), so nothing waiting to sync is ever left behind.
 */
export function openFor(user: { id: string; email?: string }, wasLoggedIn: boolean, lastEmail: string | null) {
  const key = `qt-db:${user.id}`;
  let name = localStorage.getItem(key);
  if (!name) {
    const mine = wasLoggedIn || (!!lastEmail && lastEmail.toLowerCase() === user.email?.toLowerCase());
    if (mine && !localStorage.getItem(LEGACY_KEY)) { name = "quiet-time"; localStorage.setItem(LEGACY_KEY, user.id); }
    else name = `quiet-time-${user.id}`;
    localStorage.setItem(key, name);
  }
  const last = localStorage.getItem(LAST_KEY);
  if (last && last !== user.id) { // someone else's place in the Bible and conversation aren't this person's
    for (const k of Object.keys(localStorage)) if (PERSONAL.includes(k) || k.startsWith("qt-ai")) localStorage.removeItem(k);
  }
  localStorage.setItem(LAST_KEY, user.id);
  if (user.email) localStorage.setItem(EMAIL_KEY, user.email);
  useDatabase(name);
}
export const lastEmail = () => localStorage.getItem(EMAIL_KEY);

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const MIN_AGE = 13;
/** YYYY-MM-DD, or null when it isn't a real date in the past. */
export function birthdayOf(y: string, m: string, d: string, now = new Date()): string | null {
  const Y = Number(y), M = Number(m), D = Number(d), t = new Date(Y, M - 1, D);
  if (!/^\d{4}$/.test(y.trim()) || Y < 1900 || !M || !D || t.getMonth() !== M - 1 || t.getDate() !== D || t > now) return null;
  return `${Y}-${String(M).padStart(2, "0")}-${String(D).padStart(2, "0")}`;
}
export function ageOn(birthday: string, now = new Date()): number {
  const [y, m, d] = birthday.split("-").map(Number);
  return now.getFullYear() - y - (now.getMonth() + 1 > m || (now.getMonth() + 1 === m && now.getDate() >= d) ? 0 : 1);
}
/** Month, day and year, side by side; `value` reads them as one date. */
export function birthdayField(initial?: string | null) {
  const [y = "", m = "", d = ""] = (initial ?? "").split("-");
  const month = h("select", { "aria-label": "Birth month", autocomplete: "bday-month", required: true },
    h("option", { value: "", disabled: true, selected: !m }, "Month"), ...MONTHS.map((n, i) => h("option", { value: String(i + 1), selected: Number(m) === i + 1 }, n))) as HTMLSelectElement;
  const num = (label: string, ph: string, max: number, auto: string, v: string) => h("input", { type: "text", inputmode: "numeric", pattern: "[0-9]*", maxlength: String(max), "aria-label": label, placeholder: ph, autocomplete: auto, required: true, value: v }) as HTMLInputElement;
  const day = num("Birth day", "Day", 2, "bday-day", d && String(Number(d))), year = num("Birth year", "Year", 4, "bday-year", y);
  month.addEventListener("change", () => { if (!day.value) day.focus(); });
  day.addEventListener("input", () => { if (day.value.length === 2 && !year.value) year.focus(); });
  const el = h("div", { class: "bday", role: "group", "aria-label": "Birthday" }, month, day, year);
  return { el, value: () => birthdayOf(year.value, month.value, day.value), focus: () => (!month.value ? month : !day.value ? day : year).focus() };
}

const newPassword = () => h("input", { type: "password", autocomplete: "new-password", required: true, minlength: "8", maxlength: "72" }) as HTMLInputElement;
function peek(pw: HTMLInputElement) {
  const show = h("button", { type: "button", class: "peek", onclick: () => { pw.type = pw.type === "password" ? "text" : "password"; show.textContent = pw.type === "password" ? "Show" : "Hide"; pw.focus(); } }, "Show");
  return h("div", { class: "pw-wrap" }, pw, show);
}

/** `onDone` runs once someone is logged in and ready to enter. */
export function welcomePage(root: HTMLElement, onDone: () => void) {
  const { stage, content } = dawnStage("stage-login");
  const remembered = lastEmail() ?? "";
  const panel = h("div", { class: "glass login-card" });
  const msg = () => h("p", { class: "form-msg", role: "alert" });
  const field = (label: string, input: HTMLElement) => h("label", { class: "field-l" }, h("span", {}, label), input);
  const busy = (btn: HTMLButtonElement, on: boolean, label: string) => { btn.disabled = on; btn.textContent = on ? "One moment…" : label; };
  const emailInput = (v: string) => h("input", { type: "email", autocomplete: "username", required: true, value: v, inputmode: "email", autocapitalize: "off", spellcheck: false }) as HTMLInputElement;
  const offline = (m?: string) => (!navigator.onLine || /fetch|network|load failed/i.test(m ?? "") ? "You seem to be offline. Connect and try again." : null);

  /** Swap what's in the card, letting it grow or shrink to fit. */
  function show(view: string, form: HTMLElement, focus?: HTMLElement) {
    const from = stage.classList.contains("has-card") ? panel.offsetHeight : 0;
    panel.replaceChildren(form);
    panel.setAttribute("aria-label", view);
    stage.classList.add("has-card");
    const to = panel.offsetHeight;
    if (from && from !== to && !matchMedia("(prefers-reduced-motion: reduce)").matches)
      panel.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: 380, easing: "cubic-bezier(.22,.8,.2,1)" });
    form.classList.add("card-in");
    if (matchMedia("(hover: hover)").matches) setTimeout(() => focus?.focus({ preventScroll: true }), 60); // no keyboard jumping up on a phone
    content.scrollIntoView({ block: "start" });
  }
  const switcher = (on: "create" | "login") => h("div", { class: "auth-tabs", role: "tablist", "data-on": on },
    h("button", { type: "button", role: "tab", "aria-selected": String(on === "create"), onclick: () => on !== "create" && create() }, "Create a profile"),
    h("button", { type: "button", role: "tab", "aria-selected": String(on === "login"), onclick: () => on !== "login" && login() }, "Log in"));

  // ---------- log in ----------
  function login(prefill = remembered) {
    const email = emailInput(prefill), m = msg();
    const pw = h("input", { type: "password", autocomplete: "current-password", required: true }) as HTMLInputElement;
    const btn = h("button", { type: "submit", class: "btn-light wide" }, "Log in") as HTMLButtonElement;
    show("Log in", h("form", { onsubmit: async (e: Event) => {
      e.preventDefault(); m.textContent = ""; busy(btn, true, "Log in");
      const { error } = await sb.auth.signInWithPassword({ email: email.value.trim(), password: pw.value });
      if (error) {
        busy(btn, false, "Log in");
        m.textContent = offline(error.message) ?? (/invalid/i.test(error.message) ? "That email and password don’t match. Try again, or reset your password." : error.message);
        pw.select(); return;
      }
      onDone();
    } },
      switcher("login"),
      h("p", { class: "card-title" }, prefill ? "Welcome back" : "Good to see you"),
      field("Email", email), field("Password", peek(pw)), btn, m,
      h("button", { type: "button", class: "link-btn", onclick: () => recover(email.value) }, "Forgot your password?")), prefill ? pw : email);
  }

  // ---------- create a profile ----------
  function create() {
    const name = h("input", { type: "text", autocomplete: "name", required: true, maxlength: "80", autocapitalize: "words", spellcheck: false }) as HTMLInputElement;
    const bday = birthdayField(), email = emailInput(""), pw = newPassword(), m = msg();
    const label = "Create my profile";
    const btn = h("button", { type: "submit", class: "btn-light wide" }, label) as HTMLButtonElement;
    const fail = (text: string, at?: { focus(): void }) => { m.textContent = text; at?.focus(); };
    show("Create a profile", h("form", { onsubmit: async (e: Event) => {
      e.preventDefault(); m.textContent = "";
      const birthday = bday.value();
      if (!name.value.trim()) return fail("Please enter your name.", name);
      if (!birthday) return fail("That birthday doesn’t look right.", bday);
      if (ageOn(birthday) < MIN_AGE) return fail(`You need to be at least ${MIN_AGE} to create a profile.`);
      busy(btn, true, label);
      const { data, error } = await sb.functions.invoke("create-account", { body: { name: name.value, birthday, email: email.value, password: pw.value } });
      if (error || !data?.ok) {
        let r: { error?: string; field?: string } = {};
        try { r = await (error as any).context.json(); } catch { /* no answer from the server */ }
        busy(btn, false, label);
        return fail(r.error ?? offline(error?.message) ?? "Your profile couldn’t be created just now. Try again in a moment.", ({ name, birthday: bday, email, password: pw } as any)[r.field ?? ""]);
      }
      const { error: e2 } = await sb.auth.signInWithPassword({ email: email.value.trim(), password: pw.value });
      if (e2) { login(email.value.trim()); return; }
      const { data: code } = await sb.rpc("new_recovery_code");
      if (code) keepCode(name.value.trim().split(/\s+/)[0], String(code)); else onDone();
    } },
      switcher("create"),
      field("Name", name), h("div", { class: "field-l" }, h("span", {}, "Birthday"), bday.el),
      field("Email", email), field("Password · 8 or more characters", peek(pw)), btn, m,
      h("a", { class: "auth-policy", href: SITE + "privacy.html", target: "_blank", rel: "noopener" }, "How we handle what you write: privacy policy")), name);
  }

  /** The app sends no email, so this code is the only way back in after a forgotten password. */
  function keepCode(first: string, code: string) {
    const copy = h("button", { type: "button", class: "btn-glass glass wide", onclick: async () => {
      try { await navigator.clipboard.writeText(code); copy.textContent = "Copied"; } catch { getSelection()?.selectAllChildren(box); copy.textContent = "Selected: copy it now"; }
    } }, "Copy the code");
    const box = h("code", { class: "keep-code" }, code);
    const go = h("button", { type: "button", class: "btn-light wide", onclick: onDone }, "I’ve saved it");
    show("Your recovery code", h("div", { class: "card-stack" }, h("p", { class: "card-title" }, `Welcome, ${first}`),
      h("p", { class: "card-sub" }, "Keep this recovery code somewhere safe. If you ever forget your password, it’s how you get back in."),
      box, copy, go), copy);
  }

  // ---------- forgotten password ----------
  function recover(prefill: string) {
    const email = emailInput(prefill || remembered), pw = newPassword(), m = msg();
    const code = h("input", { required: true, autocomplete: "one-time-code", autocapitalize: "characters", spellcheck: false, placeholder: "XXXX-XXXX-XXXX-XXXX-XXXX" }) as HTMLInputElement;
    const label = "Set password and log in";
    const btn = h("button", { type: "submit", class: "btn-light wide" }, label) as HTMLButtonElement;
    show("Reset your password", h("form", { onsubmit: async (e: Event) => {
      e.preventDefault(); m.textContent = ""; busy(btn, true, label);
      const { data, error } = await sb.functions.invoke("recover-password", { body: { email: email.value.trim(), code: code.value, password: pw.value } });
      if (error || !data?.ok) {
        let text = "Couldn’t reset the password. Check your connection.";
        try { text = (await (error as any)?.context?.json())?.error ?? text; } catch { /* keep default */ }
        busy(btn, false, label); m.textContent = text; return;
      }
      const r = await sb.auth.signInWithPassword({ email: email.value.trim(), password: pw.value });
      busy(btn, false, label);
      if (r.error) { m.textContent = r.error.message; return; }
      onDone();
    } },
      h("p", { class: "card-title" }, "Reset your password"),
      h("p", { class: "card-sub" }, "Use the recovery code you saved when you created your profile, or a newer one from Settings."),
      field("Email", email), field("Recovery code", code), field("New password · 8 or more characters", peek(pw)),
      btn, m, h("button", { type: "button", class: "link-btn", onclick: () => login(email.value) }, "Back to log in")), prefill ? code : email);
  }

  const words = (line: string, from: number) => line.split(" ").map((w, i) => h("span", { class: "w", style: `--i:${from + i}` }, `${w} `));
  content.append(
    h("header", { class: "stage-nav" }, wordmark("#/")),
    h("div", { class: "stage-spacer" }),
    h("div", { class: "stage-bottom login-bottom" },
      h("div", { class: "stage-copy" },
        h("h1", { class: "display", "aria-label": "Open the Word. Stay a while." },
          h("span", { class: "line", "aria-hidden": "true" }, ...words("Open the Word.", 0)), h("span", { class: "line soft", "aria-hidden": "true" }, ...words("Stay a while.", 3))),
        h("p", { class: "lede late" }, "Read, study and take notes in one quiet place. And when you’re ready, write out the whole Bible with your own hands."),
        h("div", { class: "cta-row late" },
          h("button", { type: "button", class: "btn-light", onclick: () => create() }, "Create a profile"),
          h("button", { type: "button", class: "btn-glass glass", onclick: () => login() }, "Log in"))),
      panel));
  root.replaceChildren(stage);
  if (remembered) login(); // they've been here before
}

/** Delete the account for good: the password again, then one last question. */
export function deleteAccountCard() {
  const out = h("p", { class: "small", role: "alert" });
  const pw = h("input", { type: "password", autocomplete: "current-password", placeholder: "Your password", "aria-label": "Your password", required: true }) as HTMLInputElement;
  const go = h("button", { type: "submit", class: "primary danger-fill" }, "Delete my account");
  return h("details", { class: "card" }, h("summary", {}, "Delete account"),
    h("p", { class: "small" }, "This permanently deletes your profile, notes, notebook, recordings, transcription and challenges, on every device. It can’t be undone. To keep a copy of your writing, export a backup first."),
    h("form", { class: "row", onsubmit: async (e: Event) => {
      e.preventDefault();
      if (!pw.value || !(await ask("Delete your account for good? Everything you’ve written in Quiet Time will be gone.", { ok: "Delete", danger: true }))) return;
      go.setAttribute("disabled", ""); out.textContent = "Deleting…";
      const { error } = await sb.functions.invoke("delete-account", { body: { password: pw.value } });
      pw.value = "";
      if (error) {
        const said = await (error as { context?: Response }).context?.json?.().catch(() => null);
        out.textContent = said?.error ?? "Connect to the internet to delete your account.";
        go.removeAttribute("disabled"); return;
      }
      await destroy();
      await sb.auth.signOut({ scope: "local" });
      location.hash = "#/"; location.reload();
    } }, pw, go), out);
}

/** Settings: password and recovery code. */
export function securityCard() {
  const out = h("p", { class: "small", role: "status" });
  const pw = h("input", { type: "password", autocomplete: "new-password", placeholder: "New password (8+ characters)", minlength: "8", maxlength: "72", required: true }) as HTMLInputElement;
  return h("section", { class: "card" }, h("h3", {}, "Password & recovery"),
    h("p", { class: "small" }, "A recovery code resets your password from the log-in screen without any email. Making a new code replaces the old one, so keep the newest in your password manager."),
    h("div", { class: "row" }, h("button", { onclick: async () => {
      if (!(await ask("Create a new recovery code? The previous one stops working.", { ok: "Create code" }))) return;
      const { data, error } = await sb.rpc("new_recovery_code");
      out.replaceChildren(error ? document.createTextNode(error.message) : h("span", {}, "New recovery code: ", h("code", { class: "code" }, String(data)), " Save it now; it won’t be shown again."));
    } }, "New recovery code")),
    h("form", { class: "row", onsubmit: async (e: Event) => {
      e.preventDefault();
      const { error } = await sb.auth.updateUser({ password: pw.value });
      out.textContent = error ? error.message : "Password changed.";
      pw.value = "";
    } }, pw, h("button", { type: "submit" }, "Change password")),
    out);
}
