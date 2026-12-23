// "photos" function: saves inspection photos to your SharePoint library and reads them back.
// It checks the signed-in person's permission first, then talks to Microsoft with the app's own access.
// Secrets needed: MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET, MS_DRIVE_ID, ALLOWED_ORIGIN
import { createClient } from "npm:@supabase/supabase-js@2";

const env = (k: string) => Deno.env.get(k) ?? "";
const key = (dict: string, legacy: string) => {
  try { const v = Object.values(JSON.parse(env(dict)))[0]; if (typeof v === "string") return v; } catch { /* older projects */ }
  return env(legacy);
};
const URL_ = env("SUPABASE_URL");
const PUBLIC = key("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY");
const SECRET = key("SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY");
const cors = {
  "Access-Control-Allow-Origin": env("ALLOWED_ORIGIN"), "Vary": "Origin",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

let token = { value: "", until: 0 };
async function graph(path: string, init: RequestInit = {}) {
  if (Date.now() > token.until) {
    const r = await fetch(`https://login.microsoftonline.com/${env("MS_TENANT_ID")}/oauth2/v2.0/token`, { method: "POST",
      body: new URLSearchParams({ grant_type: "client_credentials", client_id: env("MS_CLIENT_ID"), client_secret: env("MS_CLIENT_SECRET"), scope: "https://graph.microsoft.com/.default" }) });
    const j = await r.json();
    if (!r.ok) { console.error("Microsoft sign-in failed", j.error, j.error_description); throw new Error("Could not connect to SharePoint. The Microsoft client secret may have expired."); }
    token = { value: j.access_token, until: Date.now() + (j.expires_in - 300) * 1000 };
  }
  const r = await fetch("https://graph.microsoft.com/v1.0" + path, { ...init, headers: { ...init.headers, Authorization: "Bearer " + token.value } });
  if (!r.ok) { console.error("Graph error", r.status, await r.text()); throw new Error("SharePoint did not accept the request. Please try again."); }
  return r;
}
// SharePoint refuses these characters in names
const safe = (s: string) => s.replace(/["*:<>?\/\\|#%~&{}]/g, "-").replace(/\s+/g, " ").trim().replace(/[. ]+$/, "").slice(0, 80) || "Unnamed";
const isImage = (b: Uint8Array) => (b[0] === 0xff && b[1] === 0xd8) || (b[0] === 0x89 && b[1] === 0x50);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  try {
    const auth = req.headers.get("Authorization") ?? "";
    // This client acts as the signed-in person, so the database applies their permissions.
    const asUser = createClient(URL_, PUBLIC, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });

    if (req.method === "GET") {
      const { data } = await asUser.from("photos").select("storage_ref").eq("id", new URL(req.url).searchParams.get("id") ?? "").maybeSingle();
      if (!data) return reply(404, { error: "Photo not found." });
      const file = await graph(`/drives/${env("MS_DRIVE_ID")}/items/${encodeURIComponent(data.storage_ref)}/content`);
      return new Response(file.body, { headers: { ...cors, "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" } });
    }
    if (req.method !== "POST") return reply(405, { error: "Not supported." });

    const form = await req.formData();
    const file = form.get("file"), unit = String(form.get("unit") ?? ""), kind = String(form.get("kind") ?? "");
    const result = form.get("result") ? String(form.get("result")) : null;
    if (!(file instanceof File) || file.size > 10_000_000) return reply(400, { error: "Choose a photo under 10 MB." });
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!isImage(bytes)) return reply(400, { error: "Only JPEG or PNG photos can be added." });

    const { data: t, error } = await asUser.rpc("photo_target", { p_unit: unit, p_result: result, p_kind: kind });
    if (error) return reply(403, { error: error.message });

    const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
    const name = `${stamp} ${safe(t.label).slice(0, 50)} ${crypto.randomUUID().slice(0, 6)}.${bytes[0] === 0xff ? "jpg" : "png"}`;
    const path = [`Project ${safe(t.project)}`, `Unit ${safe(t.unit)}`, kind === "loaded" ? "Loaded" : "Inspection", name].map(encodeURIComponent).join("/");
    const item = await (await graph(`/drives/${env("MS_DRIVE_ID")}/root:/${path}:/content`, { method: "PUT", body: bytes, headers: { "Content-Type": "application/octet-stream" } })).json();

    const admin = createClient(URL_, SECRET, { auth: { persistSession: false } });
    const saved = await admin.rpc("record_photo", { p_unit: unit, p_result: result, p_kind: kind, p_file_name: name, p_ref: item.id, p_by: t.by_name });
    if (saved.error) return reply(409, { error: saved.error.message });
    return reply(200, { id: saved.data });
  } catch (e) {
    return reply(502, { error: e instanceof Error ? e.message : "Something went wrong." });
  }
});
