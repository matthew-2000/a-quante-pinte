-- Segnalazioni dei visitatori. Regole e motivi: docs/segnalazioni.md

create extension if not exists postgis with schema extensions;

-- Schema non esposto dall'API: qui stanno le tabelle e le funzioni che le toccano.
create schema private;
revoke all on schema private from public;
alter default privileges in schema public revoke execute on functions from anon, authenticated, service_role;
alter default privileges revoke execute on functions from public;

/* ---------- regole ---------- */

-- Da quante segnalazioni positive un locale è confermato. L'unico punto in cui è scritto.
create function private.confirm_at() returns int language sql immutable set search_path = '' as 'select 2';

-- Quanto a lungo una segnalazione conta per "Non c'è più" e per "Da riverificare".
create function private.fresh() returns interval language sql immutable set search_path = '' as $$ select interval '12 months' $$;

create function private.has_link(name text) returns boolean language sql immutable set search_path = '' as $$
  select name ~* '(://|www\.|@|[a-z0-9-]+\.[a-z]{2,}/|[a-z0-9-]{2,}\.(com|it|net|org|eu|info|biz|io|co|me|shop|store|online|site|xyz|app|link|ru|de|fr|uk|ly|gl|cc|tv)\M)'
$$;

-- "Caffè  Roma!" e "caffe roma" sono lo stesso nome.
create function private.plain(name text) returns text language sql immutable set search_path = '' as $$
  select regexp_replace(translate(lower(name), 'àáâäèéêëìíîïòóôöùúûü', 'aaaaeeeeiiiioooouuuu'), '[^a-z0-9]+', '', 'g')
$$;

/* ---------- tabelle ---------- */

create table private.places (
  id bigint generated always as identity primary key,
  osm text unique check (osm ~ '^(node|way|relation)/[1-9][0-9]{0,18}$'),
  name text not null default '' check (char_length(name) <= 80 and not private.has_link(name)),
  location extensions.geography(point, 4326) not null,
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  constraint named_or_osm check (osm is not null or char_length(name) >= 2)
);
comment on column private.places.hidden is 'In caso di abusi: true nasconde le segnalazioni di questo locale e ne blocca di nuove.';
create index places_location on private.places using gist (location);

create table private.reports (
  place_id bigint not null references private.places on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  gone boolean not null,
  draft boolean not null,
  can boolean not null,
  bottle boolean not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (place_id, user_id),
  constraint gone_or_served check (gone <> (draft or can or bottle))
);
create index reports_user on private.reports (user_id);

-- Un rigo per invio, modifiche comprese: serve solo al limite giornaliero.
create table private.submissions (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now()
);
create index submissions_user on private.submissions (user_id, created_at);

-- Nessun accesso diretto, scritto in modo esplicito: si passa solo dalle funzioni.
alter table private.places enable row level security;
alter table private.reports enable row level security;
alter table private.submissions enable row level security;
create policy no_direct_access on private.places for all to anon, authenticated using (false) with check (false);
create policy no_direct_access on private.reports for all to anon, authenticated using (false) with check (false);
create policy no_direct_access on private.submissions for all to anon, authenticated using (false) with check (false);
revoke all on all tables in schema private from anon, authenticated;

/* ---------- lettura ---------- */

-- Solo dati aggregati. Un valore unico in JSON, così non vale il limite di 1000 righe dell'API.
create function private.summary(only_ids bigint[] default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  with counted as (
    select p.id, p.osm, p.name,
      extensions.st_x(p.location::extensions.geometry) as lng,
      extensions.st_y(p.location::extensions.geometry) as lat,
      count(*) filter (where not r.gone) as n,
      count(*) filter (where r.draft) as draft,
      count(*) filter (where r.can) as can,
      count(*) filter (where r.bottle) as bottle,
      count(*) filter (where not r.gone and r.updated_at > now() - private.fresh()) as recent,
      count(*) filter (where r.gone and r.updated_at > now() - private.fresh()) as gone,
      max(r.updated_at) filter (where not r.gone) as last
    from private.places p join private.reports r on r.place_id = p.id
    where not p.hidden and (only_ids is null or p.id = any (only_ids))
    group by p.id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'osm', osm, 'name', name, 'lng', lng, 'lat', lat,
    'n', n, 'draft', draft, 'can', can, 'bottle', bottle, 'gone', gone,
    'status', case
      when gone >= 2 and gone > recent then 'gone'
      when n >= private.confirm_at() then 'confirmed'
      when n > 0 then 'unverified'
      else 'none' end,
    'last', (last at time zone 'Europe/Rome')::date,
    'stale', coalesce(last <= now() - private.fresh(), false)
  ) order by id), '[]'::jsonb)
  from counted
$$;

create function private.public_summary() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('updated', now(), 'places', private.summary())
$$;

/* ---------- scrittura ---------- */

create function private.report_place(
  p_place bigint, p_osm text, p_name text, p_lng double precision, p_lat double precision,
  p_gone boolean, p_draft boolean, p_can boolean, p_bottle boolean, p_distinct boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_id bigint;
  v_hidden boolean;
  v_name text;
  v_at extensions.geography;
  v_twins bigint[];
begin
  if v_user is null or not coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if (coalesce(p_gone, false)) = (coalesce(p_draft, false) or coalesce(p_can, false) or coalesce(p_bottle, false)) then
    raise exception 'invalid_report';
  end if;

  -- Due invii contemporanei dello stesso dispositivo non aggirano il limite.
  perform pg_advisory_xact_lock(hashtextextended(v_user::text, 0));
  if (select count(*) from private.submissions s where s.user_id = v_user and s.created_at > now() - interval '24 hours') >= 10 then
    raise exception 'daily_limit';
  end if;

  if p_place is not null then
    select id, hidden into v_id, v_hidden from private.places where id = p_place;
    if v_id is null then raise exception 'unknown_place'; end if;
  elsif p_osm is not null then
    select id, hidden into v_id, v_hidden from private.places where osm = p_osm;
  end if;
  if v_hidden then raise exception 'place_hidden'; end if;

  if v_id is null then
    -- Via i caratteri di controllo e quelli invisibili, che servono solo a camuffare i nomi.
    v_name := btrim(regexp_replace(regexp_replace(coalesce(p_name, ''), '[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]', '', 'g'), '[[:cntrl:][:space:]]+', ' ', 'g'));
    if char_length(v_name) > 80 or private.has_link(v_name) then raise exception 'invalid_name'; end if;
    if p_lng is null or p_lat is null or not (p_lng between 6 and 19 and p_lat between 35 and 47.5) then
      raise exception 'invalid_position';
    end if;
    v_at := extensions.st_setsrid(extensions.st_makepoint(round(p_lng::numeric, 6)::double precision, round(p_lat::numeric, 6)::double precision), 4326)::extensions.geography;

    if p_osm is null then
      if coalesce(p_gone, false) then raise exception 'unknown_place'; end if;
      if char_length(private.plain(v_name)) < 2 then raise exception 'invalid_name'; end if;
      perform pg_advisory_xact_lock(hashtextextended('new place', 0));
      if exists (select 1 from private.places p where p.hidden and extensions.st_dwithin(p.location, v_at, 100) and private.plain(p.name) = private.plain(v_name)) then
        raise exception 'place_hidden';
      end if;
      select array_agg(p.id) into v_twins from private.places p
      where not p.hidden and extensions.st_dwithin(p.location, v_at, 100)
        and exists (select 1 from private.reports r where r.place_id = p.id)
        and (not coalesce(p_distinct, false) or private.plain(p.name) = private.plain(v_name));
      if v_twins is not null then
        return jsonb_build_object('twins', private.summary(v_twins));
      end if;
    elsif p_osm !~ '^(node|way|relation)/[1-9][0-9]{0,18}$' then
      raise exception 'invalid_osm';
    end if;

    insert into private.places (osm, name, location) values (p_osm, v_name, v_at)
    on conflict (osm) do nothing returning id into v_id;
    if v_id is null then -- creato nello stesso istante da un altro dispositivo
      select id into v_id from private.places where osm = p_osm;
    end if;
  end if;

  insert into private.reports (place_id, user_id, gone, draft, can, bottle)
  values (v_id, v_user, coalesce(p_gone, false), coalesce(p_draft, false), coalesce(p_can, false), coalesce(p_bottle, false))
  on conflict (place_id, user_id) do update
    set gone = excluded.gone, draft = excluded.draft, can = excluded.can, bottle = excluded.bottle, updated_at = now();
  insert into private.submissions (user_id) values (v_user);
  -- Supabase Auth salva IP e browser nella sessione: qui non servono.
  update auth.sessions set ip = null, user_agent = null where user_id = v_user;

  return jsonb_build_object('place', private.summary(array[v_id]) -> 0);
end
$$;

/* ---------- API pubblica: due passaggi, senza privilegi propri ---------- */

create function public.places_summary() returns jsonb
language sql stable security invoker set search_path = '' as 'select private.public_summary()';

create function public.report_place(
  p_place bigint default null, p_osm text default null, p_name text default null,
  p_lng double precision default null, p_lat double precision default null,
  p_gone boolean default false, p_draft boolean default false, p_can boolean default false, p_bottle boolean default false,
  p_distinct boolean default false
) returns jsonb language sql volatile security invoker set search_path = '' as $$
  select private.report_place(p_place, p_osm, p_name, p_lng, p_lat, p_gone, p_draft, p_can, p_bottle, p_distinct)
$$;

revoke execute on all functions in schema private from public, anon, authenticated;
revoke execute on function public.places_summary(), public.report_place from public, anon, authenticated;
grant usage on schema private to anon, authenticated;
grant execute on function private.public_summary(), public.places_summary() to anon, authenticated;
grant execute on function private.report_place, public.report_place to authenticated;
