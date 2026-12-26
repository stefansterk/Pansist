// Testomgeving: een echte Postgres in het geheugen (PGlite) met alle migraties, en de MCP-server ervoor.
// Raakt nooit de productiedatabase: er is geen netwerk bij nodig.
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

const root = new URL('../', import.meta.url);

/** Database zoals op Supabase: rollen, auth en opslag nagebootst, daarna elke migratie op volgorde. */
export async function database() {
	const db = new PGlite({ extensions: { pgcrypto } });
	await db.exec(`
		create schema extensions; create schema auth; create schema storage; create schema private;
		create role anon; create role authenticated;
		create table auth.users(id uuid primary key default gen_random_uuid(), email text, created_at timestamptz default now(), last_sign_in_at timestamptz, email_confirmed_at timestamptz);
		create table auth.sessions(id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, created_at timestamptz default now(), updated_at timestamptz default now(), refreshed_at timestamp, not_after timestamptz, user_agent text, ip inet);
		create table storage.objects(metadata jsonb);
		create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
		create publication supabase_realtime;
		grant usage on schema auth, private to authenticated;`);
	const dir = new URL('migrations/', root);
	for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
		const sql = fs.readFileSync(new URL(f, dir), 'utf8').replace(/create extension[^;]*;/g, 'create extension if not exists pgcrypto with schema extensions;');
		try {
			await db.exec(sql);
		} catch (e) {
			throw new Error(`${f}: ${e.message}`);
		}
	}
	return db;
}

/** Een huishouden met één lid en een AI-sleutel. */
export async function huishouden(db, n) {
	const user = `${String(n).repeat(8)}-0000-4000-8000-000000000000`;
	const key = `pansist_${String(n).repeat(48)}`;
	const one = async (sql, p) => (await db.query(sql, p)).rows[0].id;
	await db.query('insert into auth.users(id, email) values ($1, $2)', [user, `${n}@voorbeeld.nl`]);
	const hh = await one('insert into households(name) values ($1) returning id', [`Huis ${n}`]);
	const member = await one(`insert into members(household_id, user_id, name, role) values ($1, $2, $3, 'beheerder') returning id`, [hh, user, `Lid ${n}`]);
	await db.query(`insert into mcp_keys(household_id, member_id, label, hint, key_hash) values ($1, $2, 'test', 'test', encode(extensions.digest($3::text, 'sha256'), 'hex'))`, [hh, member, key]);
	return { hh, user, member, key };
}

/** Voert iets uit als ingelogde gebruiker, met alle toegangsregels (RLS) aan. huis = het gekozen huishouden dat de app meestuurt. */
export async function alsGebruiker(db, user, sql, params = [], huis = null) {
	const headers = huis === 'realtime' ? '' : JSON.stringify(huis ? { 'x-household': huis } : { host: 'test' });
	await db.exec(`select set_config('test.uid', '${user}', false), set_config('request.headers', '${headers}', false); set role authenticated;`);
	try {
		return await db.query(sql, params);
	} finally {
		await db.exec(`reset role; select set_config('request.headers', '', false)`);
	}
}

/** De echte code van de MCP-server; alleen het netwerk naar de database is vervangen. */
export async function server(db) {
	let handler;
	globalThis.Deno = { env: { get: (k) => (k === 'SUPABASE_URL' ? 'http://database' : undefined) }, serve: (h) => (handler = h) };
	globalThis.fetch = async (url, init) => {
		const b = JSON.parse(init.body);
		if (!String(url).endsWith('/rpc/mcp_call')) throw new Error(`Onverwacht adres ${url}`);
		await db.exec('set role anon');
		try {
			const { rows } = await db.query('select public.mcp_call($1, $2, $3) as r', [b.p_key, b.p_tool, JSON.stringify(b.p_args)]);
			return new Response(JSON.stringify(rows[0].r), { status: 200 });
		} catch (e) {
			return new Response(JSON.stringify({ message: e.message }), { status: 400 });
		} finally {
			await db.exec('reset role');
		}
	};
	const code = stripTypeScriptTypes(fs.readFileSync(new URL('functions/mcp/index.ts', root), 'utf8')).replace(/^import "jsr:.*$/m, '');
	await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

	const rpc = async (key, method, params) => {
		const res = await handler(new Request('http://mcp', { method: 'POST', headers: { authorization: `Bearer ${key}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }));
		return (await res.json()).result;
	};
	return {
		rpc,
		/** Tool aanroepen: { ok, data } of { ok: false, fout }. */
		tool: async (key, name, args = {}) => {
			const r = await rpc(key, 'tools/call', { name, arguments: args });
			const text = r.content[0].text;
			return r.isError ? { ok: false, fout: text } : { ok: true, data: JSON.parse(text) };
		}
	};
}
