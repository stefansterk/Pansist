// Haalt een receptpagina op en leest het recept uit de schema.org-gegevens (JSON-LD) die
// vrijwel alle receptsites meesturen. Alleen voor ingelogde gebruikers: het token wordt
// gecontroleerd bij Supabase Auth (werkt ook met de nieuwe asymmetrische JWT-sleutels).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const ALLOWED_ORIGINS = ["https://stefansterk.github.io", "http://localhost:5173", "http://localhost:4173"];
const MAX_BYTES = 3_000_000;

function cors(req: Request) {
  const origin = req.headers.get("origin") ?? "";
  return {
    "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function json(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors(req), "Content-Type": "application/json" } });
}

// Geen verzoeken naar interne adressen (SSRF-bescherming).
function isPrivateIp(ip: string): boolean {
  if (ip.includes(":")) {
    const v = ip.toLowerCase();
    return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80") || v.startsWith("::ffff:");
  }
  const p = ip.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => isNaN(n))) return true;
  const [a, b] = p;
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

async function assertPublic(url: URL) {
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("bad_url");
  if (url.port && !["80", "443"].includes(url.port)) throw new Error("bad_url");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal") || !host.includes(".")) throw new Error("bad_url");
  if (/^[\d.]+$/.test(host) || host.includes(":")) {
    if (isPrivateIp(host)) throw new Error("bad_url");
    return;
  }
  const ips: string[] = [];
  for (const type of ["A", "AAAA"] as const) {
    try { ips.push(...(await Deno.resolveDns(host, type))); } catch { /* geen records van dit type */ }
  }
  if (ips.length === 0) throw new Error("not_found");
  if (ips.some(isPrivateIp)) throw new Error("bad_url");
}

async function fetchPage(start: string): Promise<string> {
  let url = new URL(start);
  for (let hop = 0; hop < 4; hop++) {
    await assertPublic(url);
    const res = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(9000),
      headers: { "User-Agent": "Pansist/1.0 (receptimport; pansist.app@gmail.com)", "Accept": "text/html,application/xhtml+xml", "Accept-Language": "nl,en;q=0.8" },
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      url = new URL(res.headers.get("location")!, url);
      continue;
    }
    if (!res.ok) throw new Error(`http_${res.status}`);
    const reader = res.body?.getReader();
    if (!reader) throw new Error("empty");
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_BYTES) { await reader.cancel(); break; }
      chunks.push(value);
    }
    const buf = new Uint8Array(size > MAX_BYTES ? MAX_BYTES : size);
    let off = 0;
    for (const c of chunks) { const take = Math.min(c.length, buf.length - off); buf.set(c.subarray(0, take), off); off += take; }
    return new TextDecoder().decode(buf);
  }
  throw new Error("too_many_redirects");
}

type Any = Record<string, unknown>;

function findRecipe(node: unknown): Any | null {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const n of node) { const r = findRecipe(n); if (r) return r; }
    return null;
  }
  const o = node as Any;
  const t = o["@type"];
  if (t === "Recipe" || (Array.isArray(t) && t.includes("Recipe"))) return o;
  if (o["@graph"]) return findRecipe(o["@graph"]);
  if (o.mainEntity) return findRecipe(o.mainEntity);
  return null;
}

const decode = (s: string) =>
  s.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/\s+/g, " ").trim();

function minutes(iso: unknown): number | null {
  if (typeof iso !== "string") return null;
  const m = iso.match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/);
  if (!m) return null;
  const total = (Number(m[1] ?? 0) * 1440) + (Number(m[2] ?? 0) * 60) + Number(m[3] ?? 0);
  return total > 0 && total <= 1440 ? total : null;
}

function steps(instr: unknown): string[] {
  if (!instr) return [];
  if (typeof instr === "string") return decode(instr).split(/(?<=\.)\s+(?=[A-Z])/).filter(Boolean);
  if (Array.isArray(instr)) return instr.flatMap((i) => {
    if (typeof i === "string") return [decode(i)];
    const o = i as Any;
    if (o["@type"] === "HowToSection") return steps(o.itemListElement);
    return [decode(String(o.text ?? o.name ?? ""))];
  }).filter(Boolean);
  return [];
}

function image(img: unknown): string | null {
  const v = Array.isArray(img) ? img[0] : img;
  const s = typeof v === "string" ? v : (v as Any)?.url;
  return typeof s === "string" && s.startsWith("https://") ? s : null;
}

async function isLoggedIn(req: Request): Promise<boolean> {
  const auth = req.headers.get("authorization") ?? "";
  const apikey = req.headers.get("apikey") ?? Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  if (!auth.startsWith("Bearer ") || !apikey) return false;
  const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/auth/v1/user`, { headers: { Authorization: auth, apikey } });
  return res.ok;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors(req) });
  if (req.method !== "POST") return json(req, { error: "method" }, 405);
  if (!(await isLoggedIn(req))) return json(req, { error: "unauthorized" }, 401);
  let url: string;
  try {
    ({ url } = await req.json());
    new URL(url);
  } catch {
    return json(req, { error: "bad_url" }, 400);
  }
  try {
    const html = await fetchPage(url);
    const blocks = [...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
    let recipe: Any | null = null;
    for (const b of blocks) {
      try { recipe = findRecipe(JSON.parse(b.trim())); } catch { /* ongeldige JSON overslaan */ }
      if (recipe) break;
    }
    if (!recipe) return json(req, { error: "no_recipe" }, 422);
    const yieldRaw = Array.isArray(recipe.recipeYield) ? recipe.recipeYield[0] : recipe.recipeYield;
    const servings = Number(String(yieldRaw ?? "").match(/\d+/)?.[0]) || null;
    const ingredients = ((recipe.recipeIngredient ?? recipe.ingredients ?? []) as unknown[]).map((x) => decode(String(x))).filter(Boolean).slice(0, 60);
    return json(req, {
      name: decode(String(recipe.name ?? "")).slice(0, 100),
      servings: servings && servings <= 50 ? servings : null,
      prep_minutes: minutes(recipe.totalTime) ?? minutes(recipe.cookTime) ?? minutes(recipe.prepTime),
      ingredients,
      steps: steps(recipe.recipeInstructions).slice(0, 60),
      image: image(recipe.image),
      source_url: url,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "error";
    return json(req, { error: ["bad_url", "not_found"].includes(msg) ? msg : msg.startsWith("http_") ? "unreachable" : "failed" }, 422);
  }
});
