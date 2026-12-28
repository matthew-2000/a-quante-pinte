import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { postgis } from '@electric-sql/pglite-postgis';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hasLink } from '../src/reports';

// Le migrazioni vere, su un Postgres in memoria con la parte di Supabase che serve.
const SUPABASE = `
  create role anon; create role authenticated; create role service_role;
  create schema extensions; grant usage on schema extensions to anon, authenticated;
  grant usage on schema public to anon, authenticated;
  create schema auth; grant usage on schema auth to anon, authenticated;
  create table auth.users (id uuid primary key, is_anonymous boolean default true, created_at timestamptz default now());
  create table auth.sessions (user_id uuid references auth.users on delete cascade, ip inet, user_agent text);
  create table auth.audit_log_entries (ip_address text not null default '');
  create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
  create schema cron; create table cron.job_run_details (end_time timestamptz);
  create function cron.schedule(text, text, text) returns bigint language sql as 'select 1::bigint';
  -- Come nei progetti Supabase: le funzioni nuove in public nascono aperte a tutti.
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
`;
const dir = new URL('../supabase/migrations/', import.meta.url);
let db: PGlite;

beforeAll(async () => {
  db = await PGlite.create({ extensions: { postgis } });
  await db.exec(SUPABASE);
  for (const file of readdirSync(dir).sort()) {
    await db.exec(readFileSync(new URL(file, dir), 'utf8').replace(/create extension if not exists pg_cron.*;/, ''));
  }
}, 60_000);
beforeEach(() => db.exec('reset role; truncate private.places, private.reports, private.submissions, auth.users cascade;'));

type Args = Partial<{ place: number; osm: string; name: string; lng: number; lat: number; gone: boolean; draft: boolean; can: boolean; bottle: boolean; distinct: boolean }>;
type Row = { id: number; osm: string | null; name: string; n: number; draft: number; can: number; bottle: number; gone: number; status: string; last: string | null; stale: boolean };
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** Esegue come farebbe l'API: ruolo e token del chiamante, dentro una transazione. */
async function as<T>(role: 'anon' | 'authenticated', claims: object | null, sql: string, params: unknown[] = []): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [claims ? JSON.stringify(claims) : '']);
    await tx.exec(`set local role ${role}`);
    return Object.values((await tx.query<Record<string, T>>(sql, params)).rows[0] ?? {})[0] as T;
  });
}
async function report(device: number, a: Args) {
  await db.query('insert into auth.users (id) values ($1) on conflict do nothing', [uuid(device)]);
  const keys = Object.keys(a);
  return as<{ place?: Row; twins?: Row[] }>('authenticated', { sub: uuid(device), is_anonymous: true },
    `select public.report_place(${keys.map((k, i) => `p_${k} => $${i + 1}`).join(', ')})`, Object.values(a));
}
const summary = async () => (await as<{ places: Row[] }>('anon', null, 'select public.places_summary()')).places;
const BAR = { osm: 'node/1', name: 'Bar Sport', lng: 14.79, lat: 40.91 };
const FREE = { name: 'Bar Nuovo', lng: 14.79, lat: 40.91 };
const age = (device: number, months: number) => db.query(`update private.reports set updated_at = now() - make_interval(months => $2) where user_id = $1`, [uuid(device), months]);

describe('accesso', () => {
  it.each(['places', 'reports', 'submissions'])('nessuno legge o scrive direttamente %s', async (table) => {
    await report(1, { ...BAR, can: true });
    for (const role of ['anon', 'authenticated'] as const) {
      const me = { sub: uuid(1), is_anonymous: true };
      await expect(as(role, me, `select * from private.${table}`)).rejects.toThrow(/permission denied/);
      await expect(as(role, me, `delete from private.${table}`)).rejects.toThrow(/permission denied/);
    }
  });
  it('RLS attiva su ogni tabella, e regge anche se qualcuno concede i permessi per errore', async () => {
    const { rows } = await db.query(`select relname from pg_class where relnamespace = 'private'::regnamespace and relkind = 'r' and not relrowsecurity`);
    expect(rows).toEqual([]);
    await report(1, { ...BAR, can: true });
    await db.exec('grant select on private.reports to anon');
    expect(await as('anon', null, 'select count(*)::int from private.reports')).toBe(0);
    await db.exec('revoke select on private.reports from anon');
  });
  it('chi non ha fatto l’accesso anonimo non segnala', async () => {
    await expect(as('anon', null, `select public.report_place(p_osm => 'node/1')`)).rejects.toThrow(/permission denied/);
    await expect(as('authenticated', null, `select public.report_place(p_osm => 'node/1', p_can => true)`)).rejects.toThrow(/not_allowed/);
    await expect(as('authenticated', { sub: uuid(1), is_anonymous: false }, `select public.report_place(p_osm => 'node/1', p_can => true)`)).rejects.toThrow(/not_allowed/);
  });
  it('le funzioni interne restano chiuse', async () => {
    for (const call of ['private.summary()', 'private.cleanup()', 'private.confirm_at()']) {
      await expect(as('authenticated', { sub: uuid(1), is_anonymous: true }, `select ${call}`)).rejects.toThrow(/permission denied/);
    }
  });
  it('il riepilogo non contiene utenti né orari', async () => {
    await report(1, { ...BAR, can: true });
    const [row] = await summary();
    expect(Object.keys(row).sort()).toEqual(['bottle', 'can', 'draft', 'gone', 'id', 'last', 'lat', 'lng', 'n', 'name', 'osm', 'stale', 'status']);
    expect(row.last).toMatch(/^\d{4}-\d\d-\d\d$/);
    expect(JSON.stringify(row)).not.toContain(uuid(1));
  });
});

describe('soglia', () => {
  it('una è non verificata, due sono una conferma', async () => {
    expect((await report(1, { ...BAR, can: true })).place).toMatchObject({ n: 1, status: 'unverified', can: 1, draft: 0 });
    expect((await report(2, { ...BAR, can: true, draft: true })).place).toMatchObject({ n: 2, status: 'confirmed', can: 2, draft: 1 });
    expect(await summary()).toHaveLength(1);
  });
  it('lo stesso dispositivo modifica la sua, non ne aggiunge', async () => {
    await report(1, { ...BAR, can: true });
    expect((await report(1, { ...BAR, bottle: true })).place).toMatchObject({ n: 1, can: 0, bottle: 1 });
  });
  it('dopo 12 mesi è da riverificare, e una nuova conferma basta', async () => {
    await report(1, { ...BAR, can: true }); await report(2, { ...BAR, can: true });
    await age(1, 14); await age(2, 13);
    expect((await summary())[0]).toMatchObject({ status: 'confirmed', stale: true });
    expect((await report(1, { ...BAR, can: true })).place).toMatchObject({ n: 2, stale: false });
  });
});

describe('non c’è più', () => {
  it('servono due segnalazioni e più delle positive', async () => {
    await report(1, { ...BAR, can: true });
    expect((await report(2, { ...BAR, gone: true })).place!.status).toBe('unverified');
    expect((await report(3, { ...BAR, gone: true })).place).toMatchObject({ status: 'gone', n: 1, gone: 2 });
    expect((await report(4, { ...BAR, can: true })).place).toMatchObject({ status: 'confirmed', n: 2, gone: 2 });
  });
  it('contano solo gli ultimi 12 mesi, da entrambe le parti', async () => {
    for (const d of [1, 2, 3]) { await report(d, { ...BAR, can: true }); await age(d, 13); }
    await report(4, { ...BAR, gone: true });
    expect((await report(5, { ...BAR, gone: true })).place!.status).toBe('gone');
    await age(4, 13);
    expect((await summary())[0]).toMatchObject({ status: 'confirmed', gone: 1 });
  });
  it('non cancella nulla', async () => {
    await report(1, { ...BAR, can: true });
    await report(2, { ...BAR, gone: true }); await report(3, { ...BAR, gone: true });
    expect((await db.query('select * from private.reports')).rows).toHaveLength(3);
  });
  it('si può dire di un locale OSM mai segnalato, non di uno inventato', async () => {
    expect((await report(1, { ...BAR, gone: true })).place).toMatchObject({ n: 0, status: 'none', last: null });
    await expect(report(1, { ...FREE, gone: true })).rejects.toThrow(/unknown_place/);
  });
});

describe('limiti', () => {
  it('dieci al giorno per dispositivo, modifiche comprese', async () => {
    for (let i = 1; i <= 9; i++) await report(1, { ...BAR, osm: `node/${i}`, can: true });
    await report(1, { ...BAR, bottle: true });
    await expect(report(1, { ...BAR, osm: 'node/99', can: true })).rejects.toThrow(/daily_limit/);
    await report(2, { ...BAR, osm: 'node/99', can: true });
    await db.exec(`update private.submissions set created_at = now() - interval '25 hours'`);
    await report(1, { ...BAR, osm: 'node/100', can: true });
  });
  it('rifiuta segnalazioni vuote o contraddittorie', async () => {
    await expect(report(1, BAR)).rejects.toThrow(/invalid_report/);
    await expect(report(1, { ...BAR, gone: true, can: true })).rejects.toThrow(/invalid_report/);
  });
  it.each(['www.esempio.it', 'Bar https://x.y', 'bit.ly/abc', 'scrivi a@b', 'x'.repeat(81), '', ' . ', 'Vinci su casino.com'])('nome non valido: %s', async (name) => {
    await expect(report(1, { ...FREE, name, can: true })).rejects.toThrow(/invalid_name/);
  });
  it.each(['Bar S.Anna', 'Dr. Jekyll', 'Caffè 21.30', 'L’Arco & C.', 'x'.repeat(80)])('nome valido: %s', async (name) => {
    expect((await report(1, { ...FREE, name, can: true })).place!.name).toBe(name);
  });
  it('toglie i caratteri invisibili dai nomi', async () => {
    expect((await report(1, { ...FREE, name: '  Bar\u200b\n  Nuovo\u202e ', can: true })).place!.name).toBe('Bar Nuovo');
  });
  it('rifiuta ID OSM e posizioni senza senso', async () => {
    await expect(report(1, { ...BAR, osm: 'node/0', can: true })).rejects.toThrow(/invalid_osm/);
    await expect(report(1, { ...BAR, osm: 'nodo/1', can: true })).rejects.toThrow(/invalid_osm/);
    await expect(report(1, { ...BAR, lng: -73, can: true })).rejects.toThrow(/invalid_position/);
    await expect(report(1, { osm: 'node/1', name: 'x', can: true })).rejects.toThrow(/invalid_position/);
    await expect(report(1, { ...BAR, lng: NaN, can: true })).rejects.toThrow(/invalid_position/);
  });
  it('sito e database concordano su cosa è un link', async () => {
    for (const s of ['bar.it', 'S.Anna', 'http://a', 'WWW.x', 'a@b', 't.me/x', 'Dr.Jekyll', 'Bar.Itaca', 'q.b. it']) {
      expect([s, (await db.query<{ r: boolean }>('select private.has_link($1) r', [s])).rows[0].r]).toEqual([s, hasLink(s)]);
    }
  });
});

describe('doppioni', () => {
  it('un locale vicino va confermato come diverso', async () => {
    const first = (await report(1, { ...FREE, can: true })).place!;
    const again = await report(2, { ...FREE, name: 'Birreria Centrale', lat: FREE.lat + 0.0005, can: true });
    expect(again.place).toBeUndefined();
    expect(again.twins!.map((p) => p.id)).toEqual([first.id]);
    expect((await report(2, { ...FREE, name: 'Birreria Centrale', lat: FREE.lat + 0.0005, can: true, distinct: true })).place!.n).toBe(1);
  });
  it('con lo stesso nome non si crea mai un doppione', async () => {
    await report(1, { ...FREE, name: 'Caffè Roma', can: true });
    expect((await report(2, { ...FREE, name: 'CAFFE  ROMA', can: true, distinct: true })).twins).toHaveLength(1);
    expect(await summary()).toHaveLength(1);
  });
  it('lontano è un altro locale', async () => {
    await report(1, { ...FREE, can: true });
    expect((await report(2, { ...FREE, lat: FREE.lat + 0.01, can: true })).place).toBeDefined();
  });
  it('un avviso di doppione non consuma il limite', async () => {
    await report(1, { ...FREE, can: true }); await report(2, { ...FREE, can: true });
    expect((await db.query('select * from private.submissions')).rows).toHaveLength(1);
  });
  it('si segnala per ID anche un locale senza OSM', async () => {
    const { id } = (await report(1, { ...FREE, can: true })).place!;
    expect((await report(2, { place: id, draft: true })).place).toMatchObject({ id, n: 2, status: 'confirmed' });
    await expect(report(2, { place: id + 1000, draft: true })).rejects.toThrow(/unknown_place/);
  });
});

describe('abusi e privacy', () => {
  it('un locale nascosto sparisce e non si può ricreare', async () => {
    const { id } = (await report(1, { ...FREE, can: true })).place!;
    await db.query('update private.places set hidden = true where id = $1', [id]);
    expect(await summary()).toEqual([]);
    await expect(report(2, { place: id, can: true })).rejects.toThrow(/place_hidden/);
    await expect(report(2, { ...FREE, can: true, distinct: true })).rejects.toThrow(/place_hidden/);
  });
  it('eliminando un utente spariscono le sue segnalazioni', async () => {
    await report(1, { ...BAR, can: true }); await report(2, { ...BAR, can: true });
    await db.query('delete from auth.users where id = $1', [uuid(1)]);
    expect((await summary())[0].n).toBe(1);
  });
  it('l’invio cancella IP e browser dalla sessione', async () => {
    await db.query('insert into auth.users (id) values ($1)', [uuid(1)]);
    await db.query(`insert into auth.sessions values ($1, '1.2.3.4', 'Firefox')`, [uuid(1)]);
    await report(1, { ...BAR, can: true });
    expect((await db.query('select ip, user_agent from auth.sessions')).rows).toEqual([{ ip: null, user_agent: null }]);
  });
  it('la pulizia oraria tiene solo ciò che serve', async () => {
    await report(1, { ...BAR, can: true }); await report(2, { ...BAR, osm: 'node/2', can: true });
    await db.query('insert into auth.users (id) values ($1)', [uuid(3)]);
    await db.exec(`delete from private.reports where user_id = '${uuid(2)}'; update auth.users set created_at = now() - interval '31 days' where id <> '${uuid(3)}';
      update private.submissions set created_at = now() - interval '3 days'; insert into auth.sessions values ('${uuid(3)}', '1.2.3.4', 'x'); insert into auth.audit_log_entries values ('1.2.3.4');`);
    await db.exec('select private.cleanup()');
    expect((await db.query('select id from auth.users order by id')).rows).toEqual([{ id: uuid(1) }, { id: uuid(3) }]);
    expect((await db.query('select * from private.submissions')).rows).toEqual([]);
    expect((await db.query('select ip from auth.sessions')).rows).toEqual([{ ip: null }]);
    expect((await db.query('select ip_address a from auth.audit_log_entries')).rows).toEqual([{ a: '' }]);
  });
});
