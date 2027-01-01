// Testopzet voor de stores (kitchen, pantry, shopping). Die gebruiken runes, dus elk bestand uit src/lib gaat eerst door de
// Svelte-compiler. ./supabase is vervangen door een nepversie: de echte supabase-js, maar met een netwerk dat uitkomt bij een
// Postgres in het geheugen (PGlite, met alle migraties en toegangsregels). Dat netwerk kapt net als Supabase af op 1000 regels
// en kan storingen geven. Er is geen verbinding met internet en de productiedatabase blijft buiten beeld.
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { compileModule } from 'svelte/compiler';
import { database } from '../supabase/tests/omgeving.mjs';

export const MAX = 1000;
const LIB = new URL('../src/lib/', import.meta.url).href;
const telefoons = (globalThis.__telefoons = new Map());

// ---------- modules laden ----------

registerHooks({
	resolve(naam, context, volgende) {
		const van = context.parentURL ?? '';
		if (!van.startsWith(LIB) || !/^(\.|#lib\/)/.test(naam)) return volgende(naam, context);
		// Elke telefoon heeft zijn eigen stores: het nummer gaat mee in het adres van elke module.
		const telefoon = new URL(van).search;
		const doel = naam.startsWith('#lib/') ? new URL(naam.slice(5), LIB) : new URL(naam, van);
		const kaal = doel.href.replace(/\?.*$/, '').replace(/\.(js|ts)$/, '');
		const pad = [`${kaal}.ts`, `${kaal}.svelte.ts`].find((x) => fs.existsSync(fileURLToPath(x)));
		if (!pad) throw new Error(`Niet gevonden: ${naam} vanuit ${van}`);
		return { url: pad + telefoon, shortCircuit: true };
	},
	load(url, context, volgende) {
		if (!url.startsWith(LIB)) return volgende(url, context);
		const u = new URL(url);
		const nr = u.searchParams.get('telefoon');
		// Wat de browser per telefoon anders heeft.
		const eigen = `const { localStorage, navigator, window, document } = globalThis.__telefoons.get(${JSON.stringify(nr)}).browser;\n`;
		if (u.pathname.endsWith('/supabase.ts')) return { format: 'module', shortCircuit: true, source: `export const { supabase, settled, household, isConfigured, functionsUrl, keptSession } = globalThis.__telefoons.get(${JSON.stringify(nr)}).module;` };
		let bron = stripTypeScriptTypes(fs.readFileSync(fileURLToPath(u.origin === 'null' ? u.href.replace(/\?.*$/, '') : u), 'utf8'));
		if (u.pathname.endsWith('.svelte.ts')) bron = compileModule(bron, { filename: fileURLToPath(url.replace(/\?.*$/, '')), generate: 'client', dev: false }).js.code;
		return { format: 'module', shortCircuit: true, source: eigen + bron };
	}
});

// ---------- netwerk: een adres van PostgREST naar SQL ----------

const lit = (v) => (v === null || v === undefined ? 'null' : `'${String(v).replaceAll("'", "''")}'`);
const col = (c) => {
	if (!/^[a-z_][a-z0-9_]*$/.test(c)) throw new Error(`Onbekende kolom ${c}`);
	return `"${c}"`;
};
const OPS = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' };
function voorwaarde(c, uitdrukking) {
	const niet = uitdrukking.startsWith('not.');
	const rest = niet ? uitdrukking.slice(4) : uitdrukking;
	const i = rest.indexOf('.');
	const [op, w] = [rest.slice(0, i), rest.slice(i + 1)];
	let sql;
	if (op === 'is') sql = `${col(c)} is ${{ null: 'null', true: 'true', false: 'false' }[w]}`;
	else if (op === 'in') {
		const lijst = [...w.slice(1, -1).matchAll(/"((?:[^"\\]|\\.)*)"|([^,]+)/g)].map((m) => lit(m[1] ?? m[2]));
		sql = lijst.length ? `${col(c)} in (${lijst.join(', ')})` : 'false';
	} else if (OPS[op]) sql = `${col(c)} ${OPS[op]} ${lit(w)}`;
	else throw new Error(`Filter ${op} kent de testopzet niet`);
	return niet ? `not (${sql})` : sql;
}
const GEEN_FILTER = new Set(['select', 'order', 'offset', 'limit', 'on_conflict', 'columns']);
function waar(q) {
	const uit = [];
	for (const [k, v] of q) {
		if (GEEN_FILTER.has(k)) continue;
		if (k === 'or') uit.push(`(${v.slice(1, -1).split(/,(?![^(]*\))/).map((x) => voorwaarde(x.slice(0, x.indexOf('.')), x.slice(x.indexOf('.') + 1))).join(' or ')})`);
		else uit.push(voorwaarde(k, v));
	}
	return uit.length ? ` where ${uit.join(' and ')}` : '';
}
const kolommen = (q) => { const s = q.get('select'); return !s || s === '*' ? '*' : s.split(',').map((x) => col(x.trim())).join(', '); };
const antwoord = (status, body) => new Response(body === null ? null : typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

async function verwerk(db, methode, url, koppen, body) {
	const q = url.searchParams;
	const een = (koppen.get('accept') ?? '').includes('pgrst.object');
	const terug = methode === 'GET' || (koppen.get('prefer') ?? '').includes('return=representation');
	const pad = url.pathname.split('/rest/v1/')[1];
	const lees = async (sql) => (await db.query(`with t as (${sql}) select coalesce(json_agg(t), '[]')::text as j from t`)).rows[0].j;
	if (pad.startsWith('rpc/')) {
		const naam = col(pad.slice(4));
		const { rows: [f] } = await db.query(`select p.proretset as meer, t.typtype = 'c' as rij, p.proargnames as namen, array(select format_type(x, null) from unnest(p.proargtypes) with ordinality u(x, n) order by n) as soorten from pg_proc p join pg_type t on t.oid = p.prorettype join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = ${lit(pad.slice(4))}`);
		if (!f) return antwoord(404, { code: 'PGRST202', message: `Could not find the function public.${pad.slice(4)}`, details: null, hint: null });
		// Net als PostgREST: een lijst wordt een array als de functie daarom vraagt, en anders json.
		const waarde = (k, v) => (Array.isArray(v) && f.soorten[f.namen.indexOf(k)]?.endsWith('[]') ? `{${v.map((x) => JSON.stringify(x)).join(',')}}` : v !== null && typeof v === 'object' ? JSON.stringify(v) : v);
		const args = Object.entries(body ?? {}).map(([k, v]) => `${col(k)} => ${lit(waarde(k, v))}`).join(', ');
		if (f.meer || f.rij) {
			const j = await lees(`select * from public.${naam}(${args})`);
			return antwoord(200, f.meer && !een ? j : JSON.stringify(JSON.parse(j)[0] ?? null));
		}
		const { rows } = await db.query(`select to_json(public.${naam}(${args}))::text as j`);
		return antwoord(200, rows[0].j ?? 'null');
	}
	const tabel = `public.${col(pad)}`;
	let j;
	if (methode === 'GET') {
		const volgorde = (q.get('order') ?? '').split(',').filter(Boolean).map((o) => { const [c, ...r] = o.split('.'); return `${col(c)}${r.includes('desc') ? ' desc' : ''}${r.includes('nullsfirst') ? ' nulls first' : r.includes('nullslast') ? ' nulls last' : ''}`; });
		const limiet = Math.min(MAX, Number(q.get('limit') ?? MAX));
		j = await lees(`select ${kolommen(q)} from ${tabel}${waar(q)}${volgorde.length ? ` order by ${volgorde.join(', ')}` : ''} limit ${limiet} offset ${Number(q.get('offset') ?? 0)}`);
	} else if (methode === 'POST') {
		const rijen = Array.isArray(body) ? body : [body];
		const namen = [...new Set(rijen.flatMap(Object.keys))];
		const ks = namen.map(col).join(', ');
		const botsing = (koppen.get('prefer') ?? '').includes('merge-duplicates') ? ` on conflict (${(q.get('on_conflict') ?? (pad === 'household_settings' ? 'household_id' : 'id')).split(',').map(col).join(', ')}) do update set ${namen.map((n) => `${col(n)} = excluded.${col(n)}`).join(', ')}` : (koppen.get('prefer') ?? '').includes('ignore-duplicates') ? ' on conflict do nothing' : '';
		j = await lees2(db, `insert into ${tabel} (${ks}) select ${ks} from json_populate_recordset(null::${tabel}, ${lit(JSON.stringify(rijen))})${botsing} returning ${kolommen(q)}`);
	} else if (methode === 'PATCH') {
		const namen = Object.keys(body);
		j = await lees2(db, `update ${tabel} set ${namen.map((n) => `${col(n)} = (select x.${col(n)} from json_populate_record(null::${tabel}, ${lit(JSON.stringify(body))}) x)`).join(', ')}${waar(q)} returning ${kolommen(q)}`);
	} else j = await lees2(db, `delete from ${tabel}${waar(q)} returning ${kolommen(q)}`);
	if (!terug) return antwoord(204, null);
	if (!een) return antwoord(200, j);
	const l = JSON.parse(j);
	return l.length === 1 ? antwoord(200, l[0]) : antwoord(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: `The result contains ${l.length} rows`, hint: null });
}
const lees2 = async (db, sql) => (await db.query(`with t as (${sql}) select coalesce(json_agg(t), '[]')::text as j from t`)).rows[0].j;

// ---------- wereld en telefoons ----------

/** Eén database met een huishouden: een beheerder, en als je wilt een huisgenoot en iemand met de rol 'lijst'. */
export async function wereld() {
	const db = await database();
	let rij = Promise.resolve();
	/** PGlite heeft één verbinding: verzoeken gaan om de beurt, elk als de juiste gebruiker. */
	const omDeBeurt = (fn) => (rij = rij.then(fn, fn));
	const id = async (sql, p) => (await db.query(sql, p)).rows[0].id;
	const hh = await id(`insert into households(name) values ('Test') returning id`);
	await db.query('insert into household_settings(household_id) values ($1) on conflict do nothing', [hh]);
	const lid = async (naam, role = 'lid') => {
		const user = await id('insert into auth.users(email) values ($1) returning id', [`${naam}@voorbeeld.nl`]);
		return { user, member: await id('insert into members(household_id, user_id, name, role) values ($1, $2, $3, $4) returning id', [hh, user, naam, role]), role };
	};
	const winkel = await id(`insert into stores(household_id, name) values ($1, 'Albert Heijn') returning id`, [hh]);
	const w = {
		db, hh, winkel, lid,
		ik: await lid('Ik', 'beheerder'),
		sql: (sql, p) => omDeBeurt(async () => (await db.query(sql, p)).rows),
		product: async (name, velden = {}) => {
			const v = { household_id: hh, name, unit: 'g', pack: 500, category: 'droog', store_id: winkel, ...velden };
			const ks = Object.keys(v);
			return (await w.sql(`insert into products(${ks.join(', ')}) values (${ks.map((_, i) => `$${i + 1}`).join(', ')}) returning id`, Object.values(v)))[0].id;
		},
		voorraad: (product, qty, tot = null) => w.sql('insert into pantry_batches(household_id, product_id, qty, expires_on) values ($1, $2, $3, $4)', [hh, product, qty, tot]),
		/** Wat er echt in de database staat. */
		totaal: async (product) => Number((await w.sql('select coalesce(sum(qty), 0) as n from pantry_batches where product_id = $1', [product]))[0].n),
		partijen: async (product) => (await w.sql('select qty, expires_on::text as tot from pantry_batches where product_id = $1 order by expires_on nulls last, qty', [product])).map((x) => ({ qty: Number(x.qty), tot: x.tot })),
		telefoon: (wie = w.ik, opslag) => telefoon(w, omDeBeurt, wie, opslag)
	};
	return w;
}

let teller = 0;
function opslagMap(begin = {}) {
	const m = new Map(Object.entries(begin));
	// Object.keys(localStorage) geeft in de browser de sleutels; dat doet deze ook.
	return new Proxy({ getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => void m.set(k, String(v)), removeItem: (k) => void m.delete(k), clear: () => m.clear() }, {
		ownKeys: () => [...m.keys()],
		getOwnPropertyDescriptor: (_, k) => (m.has(k) ? { enumerable: true, configurable: true, value: m.get(k) } : undefined)
	});
}

/**
 * Een telefoon met eigen stores. storing(fn): fn krijgt elk verzoek ({ methode, pad, url, body }) en zegt wat er misgaat:
 *   'weg'    komt niet aan
 *   'kwijt'  de database verwerkt het, maar het antwoord komt niet terug
 *   'hangt'  er komt nooit antwoord
 *   500      de server geeft een fout
 */
async function telefoon(w, omDeBeurt, wie, opslag) {
	const nr = String(++teller);
	const luisteraars = {};
	const doel = () => ({
		addEventListener: (t, f) => (luisteraars[t] ??= new Set()).add(f),
		removeEventListener: (t, f) => luisteraars[t]?.delete(f)
	});
	const localStorage = opslag ?? opslagMap();
	const browser = { localStorage, navigator: { onLine: true }, window: doel(), document: { ...doel(), visibilityState: 'visible' } };
	const verzoeken = [];
	let storing = () => undefined;
	const net = async (input, init = {}) => {
		const url = new URL(typeof input === 'string' ? input : (input.url ?? input.href));
		const methode = init.method ?? 'GET';
		const pad = url.pathname.split('/rest/v1/')[1] ?? url.pathname;
		const body = init.body ? JSON.parse(init.body) : null;
		const v = { methode, pad, url, body };
		verzoeken.push(v);
		const mis = browser.navigator.onLine ? storing(v) : 'weg';
		if (mis === 'weg') throw new TypeError('Failed to fetch');
		if (mis === 'hangt') return new Promise((_, nee) => {
			const stop = () => nee(init.signal.reason ?? new DOMException('Aborted', 'AbortError'));
			if (init.signal?.aborted) stop();
			else init.signal?.addEventListener('abort', stop);
		});
		if (typeof mis === 'number') return antwoord(mis, { code: 'XX000', message: 'Storing op de server', details: null, hint: null });
		const res = await omDeBeurt(async () => {
			await w.db.exec(`select set_config('test.uid', '${wie.user}', false), set_config('request.headers', '${JSON.stringify({ 'x-household': w.hh })}', false); set role authenticated;`);
			try {
				return await verwerk(w.db, methode, url, new Headers(init.headers), body);
			} catch (e) {
				if (!e.code) throw e;
				return antwoord(e.code === '42501' ? 403 : 400, { code: e.code, message: e.message, details: e.detail ?? null, hint: e.hint ?? null });
			} finally {
				await w.db.exec(`reset role; select set_config('request.headers', '', false)`);
			}
		});
		if (mis === 'kwijt') throw new TypeError('Failed to fetch');
		return res;
	};
	const client = createClient('http://nep.test', 'sleutel', { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: net } });
	const kanaal = { on: () => kanaal, subscribe: () => kanaal, unsubscribe: () => {} };
	Object.defineProperty(client, 'channel', { value: () => kanaal });
	telefoons.set(nr, {
		browser,
		module: { supabase: client, isConfigured: true, functionsUrl: null, keptSession: () => null, settled: (vraag) => vraag(), household: { id: w.hh } }
	});
	const haal = (naam) => import(`${LIB}${naam}?telefoon=${nr}`);
	const { auth } = await haal('auth.svelte.ts');
	auth.session = { user: { id: wie.user } };
	auth.member = { id: wie.member, household_id: w.hh, name: 'Test', role: wie.role };
	const { pantry } = await haal('pantry.svelte.ts');
	const { kitchen } = await haal('kitchen.svelte.ts');
	const { shopping } = await haal('shopping.svelte.ts');
	const t = {
		auth, pantry, kitchen, shopping, localStorage, browser, verzoeken, haal,
		storing: (fn) => (storing = fn ?? (() => undefined)),
		/** De eerste n keer dat het klopt gaat het mis, daarna weer goed. */
		storingEven: (n, soort, past = () => true) => { storing = (v) => (n > 0 && past(v) ? (n--, soort) : undefined); },
		laden: async (opnieuw = false) => { await pantry.load(opnieuw); await kitchen.load(opnieuw); await shopping.load(opnieuw); await stil(); },
		/** Wat de browser meldt, zoals 'online' of 'visibilitychange'. */
		gebeurt: async (naam) => { for (const f of luisteraars[naam] ?? []) f(); await stil(); }
	};
	const stil = async () => { for (let i = 0; i < 3; i++) { await new Promise((r) => setTimeout(r, 0)); await omDeBeurt(() => {}); } };
	t.stil = stil;
	return t;
}
