// Permanently delete the signed-in person's account and everything they made. Asks for the password again.
// Database rows go with the auth user (every table references auth.users on delete cascade); recordings live in
// storage, which doesn't cascade, so they go first. If anything fails the account stays and it can be tried again.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const BUCKET = "recordings", PAGE = 100;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const url = Deno.env.get("SUPABASE_URL")!;
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: who } = await admin.auth.getUser(token);
  const user = who?.user;
  if (!user?.email) return json({ error: "Sign in again, then try once more." }, 401);

  let password = "";
  try { password = String((await req.json()).password ?? ""); } catch { /* handled below */ }
  if (!password) return json({ error: "Enter your password to delete your account." }, 400);
  const check = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: again, error: wrong } = await check.auth.signInWithPassword({ email: user.email, password });
  if (wrong?.status === 429) return json({ error: "Too many attempts. Wait a few minutes and try again." }, 429);
  if (wrong || again.user?.id !== user.id) return json({ error: "That password isn’t right." }, 403);

  // The person who runs the app can't remove themselves by accident: members' access depends on that account.
  const { data: owners, error: e0 } = await admin.from("app_allowlist").select("email");
  if (e0) return json({ error: "Your account couldn’t be deleted just now. Try again in a moment." }, 500);
  if (owners.some((o) => o.email.toLowerCase() === user.email!.toLowerCase())) {
    return json({ error: "This account runs Quiet Time, so it can’t be deleted from the app." }, 409);
  }

  try {
    const files = admin.storage.from(BUCKET);
    const clear = async (prefix: string): Promise<void> => {
      for (;;) {
        const { data, error } = await files.list(prefix, { limit: PAGE });
        if (error) throw error;
        if (!data.length) return;
        const objects = data.filter((x) => x.id).map((x) => `${prefix}/${x.name}`);
        for (const folder of data.filter((x) => !x.id)) await clear(`${prefix}/${folder.name}`);
        if (objects.length) {
          const { data: gone, error: e } = await files.remove(objects);
          if (e) throw e;
          if (!gone?.length) throw new Error("recordings were not removed");
        }
      }
    };
    await clear(user.id);
    const { error } = await admin.auth.admin.deleteUser(user.id);
    if (error) throw error;
  } catch (e) {
    console.error("delete-account", (e as Error)?.message);
    return json({ error: "Your account couldn’t be deleted just now. Try again in a moment." }, 500);
  }
  return json({ ok: true });
});
