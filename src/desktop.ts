// When Quiet Time runs as the Mac app (Tauri), a few things a browser normally does go through the app instead:
// saving exports, opening links to other sites, and keeping the Mac awake while recording.
type Invoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
const tauri = (globalThis as unknown as { __TAURI_INTERNALS__?: { invoke: Invoke } }).__TAURI_INTERNALS__;

export const isDesktop = !!tauri;
/** The website, for pages that open in a browser from any of the apps. */
export const SITE = "https://calebwhenry.github.io/Quiet-Time/";
export const invoke: Invoke = (cmd, args) => (tauri ? tauri.invoke(cmd, args) : Promise.reject(new Error("Not the desktop app")));

/** Save text through the Mac's Save dialog. Resolves false if the user cancels. */
export const saveText = (name: string, text: string) => invoke<boolean>("save_text", { name, text });
/** Hold off sleep while recording (no-op on the web). */
export function keepAwake(on: boolean) { if (isDesktop) invoke("keep_awake", { on }).catch(() => {}); }

export function initDesktop() {
  if (!isDesktop) return;
  document.documentElement.classList.add("is-desktop");
  // Links to other websites open in the default browser, not inside the app.
  document.addEventListener("click", (e) => {
    const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
    if (!a || !/^(https?:|mailto:)/i.test(a.getAttribute("href") ?? "")) return;
    e.preventDefault();
    invoke("open_external", { url: a.href }).catch(() => {});
  }, true);
}
