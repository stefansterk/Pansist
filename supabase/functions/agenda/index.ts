// Persoonlijke agenda-feed (ICS) met het avondeten waar dit lid bij is. Agenda-apps kunnen niet inloggen,
// dus de feed werkt met een geheim token in de link. De app leest zelf geen agenda's uit.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const PUBLIC_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "sb_publishable_EefIj3f3dFBjmR3P8vlHwA_XWbZgy0j";

type Row = { id: string; date: string; kind: string; recipe: string | null; note: string | null; cooks: string | null; guests: number; dinner_time: string; household: string; updated_at: string; minutes?: number | null };

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const fold = (line: string) => {
  const out: string[] = [];
  let l = line;
  while (new TextEncoder().encode(l).length > 74) {
    let cut = 74;
    while (new TextEncoder().encode(l.slice(0, cut)).length > 74) cut--;
    out.push(l.slice(0, cut));
    l = " " + l.slice(cut);
  }
  out.push(l);
  return out.join("\r\n");
};
const stamp = (iso: string) => iso.replace(/[-:]/g, "").replace(/\.\d+/, "").replace(/\+00Z?$/, "Z").slice(0, 15) + "Z";

const VTIMEZONE = [
  "BEGIN:VTIMEZONE", "TZID:Europe/Amsterdam",
  "BEGIN:DAYLIGHT", "TZOFFSETFROM:+0100", "TZOFFSETTO:+0200", "TZNAME:CEST", "DTSTART:19700329T020000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU", "END:DAYLIGHT",
  "BEGIN:STANDARD", "TZOFFSETFROM:+0200", "TZOFFSETTO:+0100", "TZNAME:CET", "DTSTART:19701025T030000", "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU", "END:STANDARD",
  "END:VTIMEZONE",
];

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const token = url.searchParams.get("t") ?? "";
  if (!/^[0-9a-f]{48}$/.test(token)) return new Response("Ongeldige link", { status: 404 });
  const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/rpc/calendar_feed`, {
    method: "POST",
    headers: { apikey: PUBLIC_KEY, Authorization: `Bearer ${PUBLIC_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_token: token }),
  });
  if (!res.ok) return new Response("Agenda tijdelijk niet beschikbaar", { status: 503 });
  const rows = (await res.json()) as Row[];
  const household = rows[0]?.household ?? "Pansist";
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Pansist//Avondeten//NL", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    `X-WR-CALNAME:${esc(`Avondeten ${household}`)}`, "X-WR-TIMEZONE:Europe/Amsterdam", "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H",
    ...VTIMEZONE,
  ];
  for (const r of rows) {
    const title = r.kind === "recept" ? (r.recipe ?? "Avondeten") : r.kind === "restjes" ? "Restjes" : "Uit eten of bestellen";
    const [hh, mm] = r.dinner_time.split(":");
    const d = r.date.replace(/-/g, "");
    const at = (min: number) => { const m = Math.min(Math.max(min, 0), 1439); return `${String(Math.floor(m / 60)).padStart(2, "0")}${String(m % 60).padStart(2, "0")}00`; };
    const dinner = Number(hh) * 60 + Number(mm);
    // Kookblok voor de kok: eindigt als het eten op tafel staat.
    const cooking = r.kind === "koken";
    const from = cooking ? dinner - (r.minutes ?? 30) : dinner;
    const to = cooking ? dinner : dinner + (r.minutes ?? 60);
    const desc = [r.cooks ? `Kookt: ${r.cooks}` : "", r.guests ? `Gasten: ${r.guests}` : "", r.note ?? "", "Gepland in Pansist"].filter(Boolean).join("\n");
    lines.push(
      "BEGIN:VEVENT",
      `UID:${r.id}${cooking ? "-koken" : ""}@pansist`,
      `DTSTAMP:${stamp(new Date().toISOString())}`,
      `LAST-MODIFIED:${stamp(new Date(r.updated_at).toISOString())}`,
      `DTSTART;TZID=Europe/Amsterdam:${d}T${at(from)}`,
      `DTEND;TZID=Europe/Amsterdam:${d}T${at(to)}`,
      `SUMMARY:${esc(cooking ? `👩‍🍳 Koken: ${r.recipe}` : `🍽 ${title}`)}`,
      `DESCRIPTION:${esc(desc)}`,
      "TRANSP:TRANSPARENT",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return new Response(lines.map(fold).join("\r\n") + "\r\n", {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'inline; filename="pansist-avondeten.ics"', "Cache-Control": "max-age=900" },
  });
});
