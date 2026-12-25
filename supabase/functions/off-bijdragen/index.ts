// Stuurt een product dat Open Food Facts nog niet kent naar Open Food Facts, onder het account van Pansist.
// Bestaande producten worden nooit overschreven. Geen persoonsgegevens.
// Secrets: OFF_USER, OFF_PASSWORD, en optioneel OFF_ENV=test (testserver van Open Food Facts).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const ALLOWED_ORIGINS = ["https://stefansterk.github.io", "http://localhost:5173", "http://localhost:4173"];
const DAILY_LIMIT = 30;
const UA = "Pansist/1.0 (pansist.app@gmail.com)";
const CATEGORIES = new Set(["en:fruits-and-vegetables-based-foods", "en:breads", "en:meats", "en:seafood", "en:dairies", "en:cereals-and-potatoes",
  "en:canned-foods", "en:frozen-foods", "en:beverages", "en:snacks", "en:sauces", "en:groceries"]);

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

function validBarcode(code: string) {
  if (!/^\d{8}$|^\d{12,14}$/.test(code)) return false;
  const d = code.split("").map(Number);
  const check = d.pop()!;
  const sum = d.reverse().reduce((s, n, i) => s + n * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

const clean = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors(req) });
  if (req.method !== "POST") return json(req, { error: "method" }, 405);

  const offUser = Deno.env.get("OFF_USER");
  const offPass = Deno.env.get("OFF_PASSWORD");
  if (!offUser || !offPass) return json(req, { error: "not_configured" }, 503);
  const test = Deno.env.get("OFF_ENV") === "test";
  const host = test ? "https://world.openfoodfacts.net" : "https://world.openfoodfacts.org";
  const testAuth: Record<string, string> = test ? { Authorization: "Basic " + btoa("off:off") } : {};

  // Wie vraagt dit? Alles via het token van de gebruiker, dus de gewone beveiligingsregels gelden.
  const auth = req.headers.get("authorization") ?? "";
  const apikey = req.headers.get("apikey") ?? Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const base = Deno.env.get("SUPABASE_URL");
  const sb = (path: string, init: RequestInit = {}) =>
    fetch(`${base}${path}`, { ...init, headers: { Authorization: auth, apikey, "Content-Type": "application/json", ...(init.headers ?? {}) } });

  const userRes = await sb("/auth/v1/user");
  if (!userRes.ok) return json(req, { error: "unauthorized" }, 401);
  const user = await userRes.json();
  const memRes = await sb(`/rest/v1/members?select=household_id&user_id=eq.${user.id}`);
  const household = (await memRes.json())?.[0]?.household_id;
  if (!household) return json(req, { error: "not_a_member" }, 403);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json(req, { error: "bad_request" }, 400); }
  const code = clean(body.code, 14);
  const name = clean(body.name, 80);
  if (!validBarcode(code) || name.length < 2) return json(req, { error: "bad_request" }, 400);

  // Maximaal aantal bijdragen per huishouden per dag
  const since = new Date(Date.now() - 86400000).toISOString();
  const countRes = await sb(`/rest/v1/off_contributions?select=id&household_id=eq.${household}&created_at=gte.${since}&status=in.(toegevoegd,bestond_al,mislukt)`, { headers: { Prefer: "count=exact", Range: "0-0" } });
  const total = Number(countRes.headers.get("content-range")?.split("/")[1] ?? 0);
  if (total >= DAILY_LIMIT) return json(req, { error: "limit" }, 429);

  const log = (status: string) =>
    sb("/rest/v1/off_contributions", { method: "POST", body: JSON.stringify({ household_id: household, barcode: code, status, created_by: user.id }) });

  // Nooit een bestaand product overschrijven
  const existing = await fetch(`${host}/api/v2/product/${code}.json?fields=code`, { headers: { "User-Agent": UA, ...testAuth } });
  if (existing.ok && (await existing.json())?.status === 1) {
    await log("bestond_al");
    return json(req, { result: "exists" });
  }

  const form = new URLSearchParams({
    code,
    user_id: offUser,
    password: offPass,
    lang: "nl",
    product_name_nl: name,
    countries: "en:netherlands",
    app_name: "Pansist",
    app_version: "1.0",
    comment: "Toegevoegd via de app Pansist",
  });
  const brand = clean(body.brand, 60);
  if (brand) form.set("brands", brand);
  const quantity = clean(body.quantity, 20);
  if (/^\d+([.,]\d+)?\s?(g|kg|ml|cl|l|stuks?)$/i.test(quantity)) form.set("quantity", quantity);
  const store = clean(body.store, 40);
  if (/^[\p{L}0-9 '&.-]{2,40}$/u.test(store)) form.set("stores", store);
  const category = clean(body.category, 60);
  if (CATEGORIES.has(category)) form.set("categories", category);

  const res = await fetch(`${host}/cgi/product_jqm2.pl`, {
    method: "POST",
    headers: { "User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded", ...testAuth },
    body: form,
  });
  let ok = false;
  try { ok = res.ok && (await res.json())?.status === 1; } catch { ok = false; }
  await log(ok ? "toegevoegd" : "mislukt");
  return ok ? json(req, { result: "added", test }) : json(req, { error: "off_failed" }, 502);
});
