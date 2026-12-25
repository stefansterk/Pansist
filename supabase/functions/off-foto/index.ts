// Uploadt een foto (voorkant, ingrediënten of voedingswaarden) naar Open Food Facts, voor een product dat
// dit huishouden zelf heeft toegevoegd. Foto's worden daar gepubliceerd onder CC-BY-SA.
// Secrets: OFF_USER, OFF_PASSWORD, optioneel OFF_ENV=test.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const ALLOWED_ORIGINS = ["https://stefansterk.github.io", "http://localhost:5173", "http://localhost:4173"];
const UA = "Pansist/1.0 (pansist.app@gmail.com)";
const FIELDS = new Set(["front", "ingredients", "nutrition"]);
const MAX_BYTES = 4_000_000;
const DAILY_LIMIT = 100;

function cors(req: Request) {
  const origin = req.headers.get("origin") ?? "";
  return {
    "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}
const json = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors(req) });
  if (req.method !== "POST") return json(req, { error: "method" }, 405);
  const offUser = Deno.env.get("OFF_USER");
  const offPass = Deno.env.get("OFF_PASSWORD");
  if (!offUser || !offPass) return json(req, { error: "not_configured" }, 503);
  const test = Deno.env.get("OFF_ENV") === "test";
  const host = test ? "https://world.openfoodfacts.net" : "https://world.openfoodfacts.org";
  const testAuth: Record<string, string> = test ? { Authorization: "Basic " + btoa("off:off") } : {};

  const auth = req.headers.get("authorization") ?? "";
  const apikey = req.headers.get("apikey") ?? Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const base = Deno.env.get("SUPABASE_URL");
  const sb = (path: string, init: RequestInit = {}) =>
    fetch(`${base}${path}`, { ...init, headers: { Authorization: auth, apikey, "Content-Type": "application/json", ...(init.headers ?? {}) } });

  const userRes = await sb("/auth/v1/user");
  if (!userRes.ok) return json(req, { error: "unauthorized" }, 401);
  const user = await userRes.json();
  const household = (await (await sb(`/rest/v1/members?select=household_id&user_id=eq.${user.id}`)).json())?.[0]?.household_id;
  if (!household) return json(req, { error: "not_a_member" }, 403);

  let form: FormData;
  try { form = await req.formData(); } catch { return json(req, { error: "bad_request" }, 400); }
  const code = String(form.get("code") ?? "");
  const field = String(form.get("field") ?? "");
  const file = form.get("image");
  if (!/^\d{8,14}$/.test(code) || !FIELDS.has(field) || !(file instanceof File)) return json(req, { error: "bad_request" }, 400);
  if (!["image/jpeg", "image/png"].includes(file.type) || file.size > MAX_BYTES || file.size < 5000) return json(req, { error: "bad_image" }, 400);

  // Alleen voor producten die dit huishouden zelf aan Open Food Facts heeft toegevoegd
  const own = await (await sb(`/rest/v1/off_contributions?select=id&household_id=eq.${household}&barcode=eq.${code}&status=eq.toegevoegd&limit=1`)).json();
  if (!Array.isArray(own) || own.length === 0) return json(req, { error: "not_own_product" }, 403);
  const since = new Date(Date.now() - 86400000).toISOString();
  const countRes = await sb(`/rest/v1/off_contributions?select=id&household_id=eq.${household}&created_at=gte.${since}`, { headers: { Prefer: "count=exact", Range: "0-0" } });
  if (Number(countRes.headers.get("content-range")?.split("/")[1] ?? 0) >= DAILY_LIMIT) return json(req, { error: "limit" }, 429);

  const up = new FormData();
  up.set("code", code);
  up.set("user_id", offUser);
  up.set("password", offPass);
  up.set("imagefield", `${field}_nl`);
  up.set(`imgupload_${field}_nl`, file, `${code}_${field}.jpg`);
  const res = await fetch(`${host}/cgi/product_image_upload.pl`, { method: "POST", headers: { "User-Agent": UA, ...testAuth }, body: up });
  let ok = false;
  try { const j = await res.json(); ok = res.ok && (j?.status === "status ok" || j?.status === 1 || !!j?.image); } catch { ok = false; }
  await sb("/rest/v1/off_contributions", { method: "POST", body: JSON.stringify({ household_id: household, barcode: code, status: ok ? "foto" : "foto_mislukt", created_by: user.id }) });
  return ok ? json(req, { result: "uploaded" }) : json(req, { error: "off_failed" }, 502);
});
