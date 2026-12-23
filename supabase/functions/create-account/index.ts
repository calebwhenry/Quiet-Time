// Create a profile: name, birthday, email and password. Deployed with verify_jwt = false (nobody is signed in yet).
// The account is ready at once: the app sends no email, so there is nothing to confirm.
import { createClient } from "npm:@supabase/supabase-js@2";

const MIN_AGE = 13, PER_HOUR = 40; // a whole house or campus group can join from one connection
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const bad = (error: string, field?: string, status = 400) => json({ error, field }, status);

/** Whole years since a YYYY-MM-DD date, or null if it isn't a real date in the past. */
function age(day: string): number | null {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(day);
  if (!m) return null;
  const [y, mo, d] = m.slice(1).map(Number), t = new Date(Date.UTC(y, mo - 1, d)), now = new Date();
  if (t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d || y < 1900 || t > now) return null;
  const had = now.getUTCMonth() > mo - 1 || (now.getUTCMonth() === mo - 1 && now.getUTCDate() >= d);
  return now.getUTCFullYear() - y - (had ? 0 : 1);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return bad("Method not allowed", undefined, 405);
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return bad("Bad request"); }
  const name = String(b.name ?? "").replace(/\s+/g, " ").trim(), birthday = String(b.birthday ?? "");
  const email = String(b.email ?? "").trim().toLowerCase(), password = String(b.password ?? "");
  if (!name || name.length > 80) return bad("Please enter your name.", "name");
  const years = age(birthday);
  if (years === null) return bad("That birthday doesn’t look right.", "birthday");
  if (years < MIN_AGE) return bad(`You need to be at least ${MIN_AGE} to create a profile.`, "birthday", 403);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return bad("That email doesn’t look right.", "email");
  if (password.length < 8 || password.length > 72) return bad("Choose a password of 8 to 72 characters.", "password");

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`quiet-time:${ip}`));
  const ip_hash = [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, "0")).join("");
  const { count } = await admin.from("signup_log").select("*", { count: "exact", head: true })
    .eq("ip_hash", ip_hash).gte("created_at", new Date(Date.now() - 3600_000).toISOString());
  if ((count ?? 0) >= PER_HOUR) return bad("Too many new profiles from this connection. Try again in an hour.", undefined, 429);

  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { name } });
  if (error || !data.user) {
    if (error?.code === "email_exists" || /already/i.test(error?.message ?? "")) return bad("There’s already a profile with that email. Log in instead.", "email", 409);
    if (error?.code === "weak_password") return bad("That password is too easy to guess. Try a longer one.", "password");
    console.error("createUser", error?.code, error?.message);
    return bad("Your profile couldn’t be created just now. Try again in a moment.", undefined, 500);
  }
  const { error: e2 } = await admin.from("profiles").insert({ user_id: data.user.id, name, birthday });
  if (e2) {
    console.error("profile", e2.message);
    await admin.auth.admin.deleteUser(data.user.id); // never leave half an account behind
    return bad("Your profile couldn’t be created just now. Try again in a moment.", undefined, 500);
  }
  await admin.from("signup_log").insert({ ip_hash });
  await admin.from("signup_log").delete().lt("created_at", new Date(Date.now() - 86_400_000).toISOString());
  return json({ ok: true });
});
