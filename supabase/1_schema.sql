-- Shipping and pre-dispatch inspection app: database
-- Run once in Supabase: SQL Editor > New query > paste > Run. Then run 2_starter_data.sql.
--
-- How it is protected:
--   * Only people listed in app_users (and active) can read anything.
--   * Nobody can write to a table directly. Every change goes through a function
--     below, which checks the person's role and the shipping rules, then logs it.

create schema if not exists app;

-- ---------- Tables ----------
create table public.app_users (
  id uuid primary key default gen_random_uuid(),
  email text not null, full_name text not null,
  role text not null check (role in ('viewer','shipper','manager','admin')),
  active boolean not null default true, created_at timestamptz not null default now());
create unique index app_users_email on public.app_users (lower(email));

create table public.settings (
  id int primary key default 1 check (id = 1),
  lead_days int not null default 1 check (lead_days between 0 and 30),
  soon_days int not null default 5 check (soon_days between 1 and 60),
  idle_minutes int not null default 10 check (idle_minutes between 1 and 240),
  checklist_version int not null default 1);

create table public.unit_types (
  id uuid primary key default gen_random_uuid(), name text not null unique,
  sort int not null default 0, active boolean not null default true);

create table public.checklist_items (
  id uuid primary key default gen_random_uuid(),
  unit_type_id uuid references public.unit_types,          -- null = every unit
  group_name text not null, label text not null,
  required boolean not null default true, sort int not null default 0,
  active boolean not null default true);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  number text not null unique, name text not null, customer text not null,
  external_ref text,                                        -- ID in the main system
  archived boolean not null default false,
  created_at timestamptz not null default now(), created_by text);

create table public.units (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects,
  unit_number text not null, type_ids uuid[] not null default '{}',
  serial text, destination text not null,
  ship_date date not null,
  date_status text not null default 'tentative' check (date_status in ('tentative','confirmed')),
  notes text, external_ref text, archived boolean not null default false,
  created_at timestamptz not null default now(), created_by text,
  unique (project_id, unit_number));

create table public.date_history (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units,
  action text not null check (action in ('created','confirmed','changed')),
  old_date date, new_date date not null, new_status text not null, reason text,
  by_id uuid not null references public.app_users, by_name text not null,
  at timestamptz not null default now());

create table public.inspections (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null unique references public.units,
  checklist_version int not null,
  status text not null default 'open' check (status in ('open','signed')),
  started_at timestamptz not null default now(), started_by text not null);

-- Items are copied here when an inspection starts, so later checklist edits
-- never change a past inspection.
create table public.inspection_results (
  id uuid primary key default gen_random_uuid(),
  inspection_id uuid not null references public.inspections,
  unit_id uuid not null references public.units,
  item_id uuid not null references public.checklist_items,
  group_name text not null, label text not null, required boolean not null, sort int not null,
  result text check (result in ('complete','na','attention')), note text,
  had_issue boolean not null default false,                 -- was ever "needs attention"
  updated_at timestamptz, updated_by text,
  unique (inspection_id, item_id));

create table public.photos (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units,
  result_id uuid references public.inspection_results,
  kind text not null check (kind in ('item','loaded')),
  file_name text not null, storage_ref text not null,       -- SharePoint file ID
  at timestamptz not null default now(), by_name text not null,
  removed_at timestamptz, removed_by text);

create table public.signoffs (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units,
  signer_id uuid not null references public.app_users,
  signer_name text not null, signer_email text not null,
  signature text not null, signed_at timestamptz not null default now(),
  voided_at timestamptz, voided_by text, void_reason text);
create unique index one_signoff on public.signoffs (unit_id) where voided_at is null;

create table public.exceptions (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units,
  keys text[] not null, labels text[] not null, reason text not null,
  approved_id uuid not null references public.app_users, approved_by text not null,
  at timestamptz not null default now(), active boolean not null default true);

create table public.shipments (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units,
  shipped_at timestamptz not null, carrier text not null,
  truck text, trailer text, bol text, notes text,
  recorded_at timestamptz not null default now(), recorded_by text not null,
  voided_at timestamptz, voided_by text, void_reason text);
create unique index one_shipment on public.shipments (unit_id) where voided_at is null;

create table public.activity (
  id bigint generated always as identity primary key,
  unit_id uuid references public.units, project_id uuid references public.projects,
  at timestamptz not null default now(), by_id uuid, by_name text not null,
  action text not null, detail text);

create index on public.units (project_id);
create index on public.units (ship_date);
create index on public.date_history (unit_id);
create index on public.inspection_results (unit_id);
create index on public.photos (unit_id);
create index on public.exceptions (unit_id);
create index on public.activity (unit_id);

-- ---------- Who is asking ----------
create function app.me() returns public.app_users
language sql stable security definer set search_path = '' as $$
  select u from public.app_users u
  where lower(u.email) = lower(auth.jwt() ->> 'email') and u.active
    and (auth.jwt() -> 'app_metadata' -> 'providers') ? 'azure'   -- Microsoft login only
$$;
create function app.is_member() returns boolean
language sql stable security definer set search_path = '' as $$ select (app.me()).id is not null $$;

create function app.need(p_min text) returns public.app_users
language plpgsql stable security definer set search_path = '' as $$
declare u public.app_users := app.me(); ranks text[] := array['viewer','shipper','manager','admin'];
begin
  if u.id is null then raise exception 'You are not on the user list for this app.'; end if;
  if array_position(ranks, u.role) < array_position(ranks, p_min) then
    raise exception 'Your role (%) cannot do this. It needs: %.', u.role, p_min; end if;
  return u;
end $$;

create function app.log(u public.app_users, p_unit uuid, p_project uuid, p_action text, p_detail text)
returns void language sql security definer set search_path = '' as $$
  insert into public.activity(unit_id, project_id, by_id, by_name, action, detail)
  values (p_unit, p_project, u.id, u.full_name, p_action, p_detail) $$;

create function app.txt(p jsonb, k text) returns text language sql immutable set search_path = '' as $$
  select nullif(btrim(p ->> k), '') $$;

create function app.must(v text, p_label text) returns text language plpgsql immutable set search_path = '' as $$
begin
  if nullif(btrim(v), '') is null then raise exception '% is required.', p_label; end if;
  return btrim(v);
end $$;

-- Locks the unit so two tablets cannot race each other.
create function app.live_unit(p_unit uuid) returns public.units
language plpgsql security definer set search_path = '' as $$
declare r public.units;
begin
  select * into r from public.units where id = p_unit for update;
  if r.id is null then raise exception 'Unit not found.'; end if;
  if r.archived then raise exception 'This unit is archived. Restore it first.'; end if;
  if exists (select 1 from public.shipments where unit_id = p_unit and voided_at is null) then
    raise exception 'This unit is already dispatched, so its record is locked.'; end if;
  return r;
end $$;

-- ---------- What still stands between a unit and dispatch ----------
create function app.blockers(p_unit uuid)
returns table (key text, label text, covered boolean, sort int)
language sql stable security definer set search_path = '' as $$
  with raw as (
    select 'insp:none' as key, 'Inspection not started' as label, 0 as sort
      where not exists (select 1 from public.inspections where unit_id = p_unit)
    union all
    select 'item:' || id || ':missing', 'Not checked: ' || label, 100 + sort
      from public.inspection_results where unit_id = p_unit and result is null and required
    union all
    select 'item:' || id || ':attention', 'Needs attention: ' || label, 100 + sort
      from public.inspection_results where unit_id = p_unit and result = 'attention'
    union all
    select 'photo:' || r.id, 'Photo missing for problem: ' || r.label, 100 + r.sort
      from public.inspection_results r where r.unit_id = p_unit and r.had_issue
        and not exists (select 1 from public.photos f where f.result_id = r.id and f.removed_at is null)
    union all
    select 'signoff', 'Inspection not signed off', 10000
      where not exists (select 1 from public.signoffs where unit_id = p_unit and voided_at is null)
    union all
    select 'loaded', 'Photo of the loaded unit missing', 10001
      where not exists (select 1 from public.photos where unit_id = p_unit and kind = 'loaded' and removed_at is null))
  select r.key, r.label,
    exists (select 1 from public.exceptions e where e.unit_id = p_unit and e.active and r.key = any (e.keys)), r.sort
  from raw r $$;

create function public.unit_blockers(p_unit uuid) returns table (key text, label text, covered boolean)
language sql stable security definer set search_path = '' as $$
  select b.key, b.label, b.covered from app.blockers(p_unit) b where app.is_member() order by b.sort, b.key $$;

-- One row per unit. The dashboard uses this; the main system can use it later.
create view public.unit_overview with (security_invoker = true) as
select u.id as unit_id, u.unit_number, u.serial, u.destination, u.type_ids, u.notes,
  u.ship_date, u.date_status, u.archived or p.archived as archived, u.external_ref as unit_external_ref,
  p.id as project_id, p.number as project_number, p.name as project_name, p.customer,
  p.external_ref as project_external_ref,
  case when s.id is not null then 'Dispatched' when i.status = 'signed' then 'Inspection complete'
       when i.id is not null then 'In progress' else 'Awaiting inspection' end as status,
  coalesce(r.total, 0)::int as items_total, coalesce(r.done, 0)::int as items_done,
  coalesce(r.attention, 0)::int as items_attention,
  exists (select 1 from public.exceptions e where e.unit_id = u.id and e.active) as has_exception,
  g.signer_name, g.signed_at,
  s.shipped_at, s.carrier, s.truck, s.trailer, s.bol, s.notes as shipment_notes
from public.units u
join public.projects p on p.id = u.project_id
left join public.inspections i on i.unit_id = u.id
left join public.signoffs g on g.unit_id = u.id and g.voided_at is null
left join public.shipments s on s.unit_id = u.id and s.voided_at is null
left join lateral (select count(*) total, count(*) filter (where result in ('complete','na')) done,
    count(*) filter (where result = 'attention') attention
  from public.inspection_results where unit_id = u.id) r on true;

-- ---------- Projects and units ----------
create function public.save_project(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare u public.app_users := app.need('shipper'); v_id uuid := app.txt(p,'id')::uuid;
  v_number text := app.must(p->>'number','Project number'); v_name text := app.must(p->>'name','Project name');
  v_customer text := app.must(p->>'customer','Customer name');
begin
  if exists (select 1 from public.projects where lower(number) = lower(v_number) and id is distinct from v_id) then
    raise exception 'Project number % already exists.', v_number; end if;
  if v_id is null then
    insert into public.projects(number,name,customer,external_ref,created_by)
    values (v_number, v_name, v_customer, app.txt(p,'external_ref'), u.full_name) returning id into v_id;
    perform app.log(u, null, v_id, 'Project created', v_number);
  else
    update public.projects set number=v_number, name=v_name, customer=v_customer, external_ref=app.txt(p,'external_ref')
    where id = v_id;
    if not found then raise exception 'Project not found.'; end if;
    perform app.log(u, null, v_id, 'Project edited', v_number);
  end if;
  return v_id;
end $$;

create function app.sync_items(p_unit uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_insp uuid; v_types uuid[];
begin
  select id into v_insp from public.inspections where unit_id = p_unit;
  select type_ids into v_types from public.units where id = p_unit;
  delete from public.inspection_results r using public.checklist_items c
    where r.inspection_id = v_insp and c.id = r.item_id and r.result is null and not r.had_issue
      and c.unit_type_id is not null and not (c.unit_type_id = any (v_types))
      and not exists (select 1 from public.photos f where f.result_id = r.id);
  insert into public.inspection_results(inspection_id,unit_id,item_id,group_name,label,required,sort)
  select v_insp, p_unit, c.id, c.group_name, c.label, c.required, c.sort from public.checklist_items c
  where c.active and (c.unit_type_id is null or c.unit_type_id = any (v_types))
  on conflict (inspection_id, item_id) do nothing;
end $$;

create function public.save_unit(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare u public.app_users := app.need('shipper'); v_id uuid := app.txt(p,'id')::uuid; v_old public.units;
  v_number text := app.must(p->>'unit_number','Unit name or number'); v_dest text := app.must(p->>'destination','Destination');
  v_types uuid[] := array(select t::uuid from jsonb_array_elements_text(coalesce(p->'type_ids','[]')) t order by 1);
  v_project uuid; v_date date;
begin
  if cardinality(v_types) = 0 then raise exception 'Choose at least one unit type.'; end if;
  if v_id is null then v_project := app.must(p->>'project_id','Project')::uuid;
  else v_old := app.live_unit(v_id); v_project := v_old.project_id; end if;
  if exists (select 1 from public.units where project_id = v_project and lower(unit_number) = lower(v_number)
      and id is distinct from v_id) then
    raise exception 'Unit % already exists in this project.', v_number; end if;
  if v_id is null then
    v_date := app.must(p->>'ship_date','Tentative shipping date')::date;
    insert into public.units(project_id,unit_number,type_ids,serial,destination,ship_date,notes,external_ref,created_by)
    values (v_project,v_number,v_types,app.txt(p,'serial'),v_dest,v_date,app.txt(p,'notes'),app.txt(p,'external_ref'),u.full_name)
    returning id into v_id;
    insert into public.date_history(unit_id,action,new_date,new_status,by_id,by_name)
    values (v_id,'created',v_date,'tentative',u.id,u.full_name);
    perform app.log(u, v_id, v_project, 'Unit created', v_number);
  else
    if array(select unnest(v_old.type_ids) order by 1) <> v_types
       and exists (select 1 from public.inspections where unit_id = v_id and status = 'signed') then
      raise exception 'The inspection is signed. A manager must reopen it before the unit type can change.'; end if;
    update public.units set unit_number=v_number, type_ids=v_types, serial=app.txt(p,'serial'), destination=v_dest,
      notes=app.txt(p,'notes'), external_ref=app.txt(p,'external_ref') where id = v_id;
    if array(select unnest(v_old.type_ids) order by 1) <> v_types
       and exists (select 1 from public.inspections where unit_id = v_id) then perform app.sync_items(v_id); end if;
    perform app.log(u, v_id, v_project, 'Unit details edited', null);
  end if;
  return v_id;
end $$;

create function public.archive_record(p_kind text, p_id uuid, p_archived boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare u public.app_users := app.need('manager'); v_word text := case when p_archived then 'archived' else 'restored' end;
begin
  if p_kind = 'project' then
    update public.projects set archived = p_archived where id = p_id;
    perform app.log(u, null, p_id, 'Project ' || v_word, null);
  elsif p_kind = 'unit' then
    update public.units set archived = p_archived where id = p_id;
    perform app.log(u, p_id, null, 'Unit ' || v_word, null);
  else raise exception 'Unknown record type.'; end if;
end $$;

-- ---------- Shipping dates ----------
create function public.confirm_date(p_unit uuid, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare u public.app_users := app.need('shipper'); r public.units := app.live_unit(p_unit);
begin
  if r.date_status = 'confirmed' then raise exception 'This date is already confirmed.'; end if;
  update public.units set date_status = 'confirmed' where id = p_unit;
  insert into public.date_history(unit_id,action,old_date,new_date,new_status,reason,by_id,by_name)
  values (p_unit,'confirmed',r.ship_date,r.ship_date,'confirmed',nullif(btrim(p_note),''),u.id,u.full_name);
  perform app.log(u, p_unit, null, 'Shipping date confirmed', r.ship_date::text);
end $$;

create function public.change_date(p_unit uuid, p_date date, p_reason text, p_confirmed boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare u public.app_users := app.need('shipper'); r public.units := app.live_unit(p_unit);
  v_reason text := app.must(p_reason,'A reason for the date change');
  v_status text := case when p_confirmed then 'confirmed' else 'tentative' end;
begin
  if p_date is null then raise exception 'New date is required.'; end if;
  if p_date = r.ship_date then raise exception 'Choose a different date from the current one.'; end if;
  update public.units set ship_date = p_date, date_status = v_status where id = p_unit;
  insert into public.date_history(unit_id,action,old_date,new_date,new_status,reason,by_id,by_name)
  values (p_unit,'changed',r.ship_date,p_date,v_status,v_reason,u.id,u.full_name);
  perform app.log(u, p_unit, null, 'Shipping date changed', r.ship_date || ' to ' || p_date || ': ' || v_reason);
end $$;

-- ---------- Inspection ----------
create function public.start_inspection(p_unit uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare u public.app_users := app.need('shipper'); r public.units := app.live_unit(p_unit); v_id uuid;
begin
  select id into v_id from public.inspections where unit_id = p_unit;
  if v_id is not null then return v_id; end if;
  insert into public.inspections(unit_id,checklist_version,started_by)
  values (p_unit,(select checklist_version from public.settings),u.full_name) returning id into v_id;
  perform app.sync_items(p_unit);
  if not exists (select 1 from public.inspection_results where unit_id = p_unit) then
    raise exception 'The checklist is empty. An administrator must add items first.'; end if;
  perform app.log(u, p_unit, null, 'Inspection started', null);
  return v_id;
end $$;

create function app.open_inspection(p_unit uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.inspections where unit_id = p_unit) then
    raise exception 'The inspection has not been started.'; end if;
  if exists (select 1 from public.inspections where unit_id = p_unit and status = 'signed') then
    raise exception 'The inspection is signed and locked. A manager can reopen it.'; end if;
end $$;

create function public.set_result(p_result uuid, p_value text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare u public.app_users := app.need('shipper'); r public.inspection_results; v_note text := nullif(btrim(p_note),'');
begin
  select * into r from public.inspection_results where id = p_result;
  if r.id is null then raise exception 'Checklist item not found.'; end if;
  perform app.live_unit(r.unit_id); perform app.open_inspection(r.unit_id);
  if p_value is not null and p_value not in ('complete','na','attention') then raise exception 'Unknown result.'; end if;
  if p_value = 'na' and v_note is null then raise exception 'A reason is required for Not applicable.'; end if;
  if p_value = 'attention' and v_note is null then raise exception 'A note is required for Needs attention.'; end if;
  update public.inspection_results set result = p_value, note = v_note, had_issue = had_issue or coalesce(p_value = 'attention', false),
    updated_at = now(), updated_by = u.full_name where id = p_result;
  perform app.log(u, r.unit_id, null, 'Checklist: ' || r.label,
    coalesce(case p_value when 'complete' then 'Complete' when 'na' then 'Not applicable' when 'attention' then 'Needs attention' end, 'Cleared')
    || coalesce(': ' || v_note, ''));
end $$;

create function public.sign_inspection(p_unit uuid, p_signature text) returns void
language plpgsql security definer set search_path = '' as $$
declare u public.app_users := app.need('shipper'); r public.units := app.live_unit(p_unit); v_first text;
begin
  perform app.open_inspection(p_unit);
  if p_signature is null or p_signature not like 'data:image/png;base64,%' or length(p_signature) > 400000 then
    raise exception 'A drawn signature is required.'; end if;
  select b.label into v_first from app.blockers(p_unit) b
    where not b.covered and (b.key like 'item:%' or b.key like 'photo:%') order by b.sort, b.key limit 1;
  if v_first is not null then raise exception 'Cannot sign off yet. %.', v_first; end if;
  insert into public.signoffs(unit_id,signer_id,signer_name,signer_email,signature)
  values (p_unit,u.id,u.full_name,u.email,p_signature);
  update public.inspections set status = 'signed' where unit_id = p_unit;
  perform app.log(u, p_unit, null, 'Inspection signed off', null);
end $$;

create function public.reopen_inspection(p_unit uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare u public.app_users := app.need('manager'); r public.units := app.live_unit(p_unit);
  v_reason text := app.must(p_reason,'A reason');
begin
  if not exists (select 1 from public.inspections where unit_id = p_unit and status = 'signed') then
    raise exception 'This inspection is not signed.'; end if;
  update public.signoffs set voided_at = now(), voided_by = u.full_name, void_reason = v_reason
    where unit_id = p_unit and voided_at is null;
  update public.inspections set status = 'open' where unit_id = p_unit;
  update public.exceptions set active = false where unit_id = p_unit;
  perform app.log(u, p_unit, null, 'Inspection reopened', v_reason);
end $$;

-- ---------- Exceptions and dispatch ----------
create function public.approve_exception(p_unit uuid, p_keys text[], p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare u public.app_users := app.need('manager'); r public.units := app.live_unit(p_unit);
  v_reason text := app.must(p_reason,'A reason'); v_keys text[]; v_labels text[];
begin
  select array_agg(b.key order by b.sort, b.key), array_agg(b.label order by b.sort, b.key) into v_keys, v_labels
    from app.blockers(p_unit) b where b.key = any (p_keys) and not b.covered;
  if v_keys is null then raise exception 'Choose at least one outstanding item to approve.'; end if;
  insert into public.exceptions(unit_id,keys,labels,reason,approved_id,approved_by)
  values (p_unit,v_keys,v_labels,v_reason,u.id,u.full_name);
  perform app.log(u, p_unit, null, 'Exception approved', v_reason || ' (' || array_to_string(v_labels,'; ') || ')');
end $$;

create function public.dispatch_unit(p_unit uuid, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare u public.app_users := app.need('shipper'); r public.units := app.live_unit(p_unit); v_first text;
  v_carrier text := app.must(p->>'carrier','Carrier'); v_at timestamptz := app.must(p->>'shipped_at','Shipping date and time')::timestamptz;
begin
  if v_at > now() + interval '10 minutes' then raise exception 'The actual shipping time cannot be in the future.'; end if;
  if app.txt(p,'truck') is null and app.txt(p,'trailer') is null and app.txt(p,'bol') is null then
    raise exception 'Enter a truck number, a trailer number, or a bill of lading or tracking number.'; end if;
  select b.label into v_first from app.blockers(p_unit) b where not b.covered order by b.sort, b.key limit 1;
  if v_first is not null then raise exception 'Dispatch is blocked. %.', v_first; end if;
  insert into public.shipments(unit_id,shipped_at,carrier,truck,trailer,bol,notes,recorded_by)
  values (p_unit,v_at,v_carrier,app.txt(p,'truck'),app.txt(p,'trailer'),app.txt(p,'bol'),app.txt(p,'notes'),u.full_name);
  perform app.log(u, p_unit, null, 'Dispatched', v_carrier);
end $$;

create function public.undo_dispatch(p_unit uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare u public.app_users := app.need('manager'); v_reason text := app.must(p_reason,'A reason');
begin
  update public.shipments set voided_at = now(), voided_by = u.full_name, void_reason = v_reason
    where unit_id = p_unit and voided_at is null;
  if not found then raise exception 'This unit is not dispatched.'; end if;
  perform app.log(u, p_unit, null, 'Dispatch undone', v_reason);
end $$;

-- ---------- Photos (files live in SharePoint; the "photos" function uploads them) ----------
create function public.photo_target(p_unit uuid, p_result uuid, p_kind text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u public.app_users := app.need('shipper'); r public.units := app.live_unit(p_unit); v_project text; v_label text;
begin
  if p_kind = 'item' then
    perform app.open_inspection(p_unit);
    select label into v_label from public.inspection_results where id = p_result and unit_id = p_unit;
    if v_label is null then raise exception 'Checklist item not found.'; end if;
  elsif p_kind is distinct from 'loaded' or p_result is not null then raise exception 'Unknown photo type.'; end if;
  select number into v_project from public.projects where id = r.project_id;
  return jsonb_build_object('project', v_project, 'unit', r.unit_number, 'label', coalesce(v_label,'Loaded unit'), 'by_name', u.full_name);
end $$;

create function public.record_photo(p_unit uuid, p_result uuid, p_kind text, p_file_name text, p_ref text, p_by text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform app.live_unit(p_unit);
  if p_kind = 'item' then perform app.open_inspection(p_unit); end if;
  insert into public.photos(unit_id,result_id,kind,file_name,storage_ref,by_name)
  values (p_unit,p_result,p_kind,p_file_name,p_ref,p_by) returning id into v_id;
  insert into public.activity(unit_id,by_name,action,detail) values (p_unit,p_by,'Photo added',p_file_name);
  return v_id;
end $$;

create function public.remove_photo(p_photo uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare u public.app_users := app.need('shipper'); f public.photos;
begin
  select * into f from public.photos where id = p_photo and removed_at is null;
  if f.id is null then raise exception 'Photo not found.'; end if;
  perform app.live_unit(f.unit_id);
  if f.kind = 'item' then perform app.open_inspection(f.unit_id); end if;
  update public.photos set removed_at = now(), removed_by = u.full_name where id = p_photo;
  perform app.log(u, f.unit_id, null, 'Photo removed', f.file_name);
end $$;

-- ---------- Administration ----------
create function public.save_item(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare u public.app_users := app.need('admin'); v_id uuid := app.txt(p,'id')::uuid;
  v_label text := app.must(p->>'label','Check'); v_group text := app.must(p->>'group_name','Group');
begin
  if v_id is null then
    insert into public.checklist_items(unit_type_id,group_name,label,required,sort)
    values (app.txt(p,'unit_type_id')::uuid,v_group,v_label,coalesce((p->>'required')::boolean,true),
      coalesce((select max(sort) from public.checklist_items where group_name = v_group),
               (select max(sort) from public.checklist_items), 0) + 1) returning id into v_id;
  else
    update public.checklist_items set unit_type_id=app.txt(p,'unit_type_id')::uuid, group_name=v_group, label=v_label,
      required=coalesce((p->>'required')::boolean,true), active=coalesce((p->>'active')::boolean,true) where id = v_id;
    if not found then raise exception 'Checklist item not found.'; end if;
  end if;
  update public.settings set checklist_version = checklist_version + 1 where id = 1;
  perform app.log(u, null, null, 'Checklist item saved', v_label);
  return v_id;
end $$;

create function public.save_type(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare u public.app_users := app.need('admin'); v_id uuid := app.txt(p,'id')::uuid; v_name text := app.must(p->>'name','Unit type');
begin
  if exists (select 1 from public.unit_types where lower(name)=lower(v_name) and id is distinct from v_id) then
    raise exception 'Unit type % already exists.', v_name; end if;
  if v_id is null then
    insert into public.unit_types(name,sort) values (v_name,coalesce((select max(sort) from public.unit_types),0)+1) returning id into v_id;
  else
    update public.unit_types set name=v_name, active=coalesce((p->>'active')::boolean,true) where id=v_id;
    if not found then raise exception 'Unit type not found.'; end if;
  end if;
  perform app.log(u, null, null, 'Unit type saved', v_name);
  return v_id;
end $$;

create function public.save_user(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare u public.app_users := app.need('admin'); v_id uuid := app.txt(p,'id')::uuid;
  v_email text := lower(app.must(p->>'email','Email')); v_name text := app.must(p->>'full_name','Name'); v_role text := app.must(p->>'role','Role');
begin
  if v_role not in ('viewer','shipper','manager','admin') then raise exception 'Unknown role.'; end if;
  if exists (select 1 from public.app_users where lower(email)=v_email and id is distinct from v_id) then
    raise exception '% is already on the list.', v_email; end if;
  if v_id is null then
    insert into public.app_users(email,full_name,role) values (v_email,v_name,v_role) returning id into v_id;
  else
    update public.app_users set email=v_email, full_name=v_name, role=v_role, active=coalesce((p->>'active')::boolean,true) where id=v_id;
    if not found then raise exception 'User not found.'; end if;
  end if;
  if not exists (select 1 from public.app_users where role='admin' and active) then
    raise exception 'At least one active administrator is needed.'; end if;
  perform app.log(u, null, null, 'User saved', v_email || ' (' || v_role || ')');
  return v_id;
end $$;

create function public.save_settings(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare u public.app_users := app.need('admin');
begin
  update public.settings set lead_days=(p->>'lead_days')::int, soon_days=(p->>'soon_days')::int,
    idle_minutes=(p->>'idle_minutes')::int where id = 1;
  perform app.log(u, null, null, 'Settings saved', p::text);
end $$;

create function public.whoami() returns public.app_users
language sql stable security definer set search_path = '' as $$ select app.me() $$;

-- ---------- Lock everything down ----------
do $$ declare t text; begin
  foreach t in array array['app_users','settings','unit_types','checklist_items','projects','units','date_history',
    'inspections','inspection_results','photos','signoffs','exceptions','shipments','activity'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy members_read on public.%I for select to authenticated using ((select app.is_member()))', t);
  end loop;
end $$;
revoke all on public.unit_overview from public, anon, authenticated;
grant select on public.unit_overview to authenticated;

revoke all on all functions in schema app from public, anon, authenticated;
grant usage on schema app to authenticated;
grant execute on function app.is_member() to authenticated;

do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname = any (array['unit_blockers','save_project','save_unit','archive_record','confirm_date','change_date',
      'start_inspection','set_result','sign_inspection','reopen_inspection','approve_exception','dispatch_unit','undo_dispatch',
      'photo_target','record_photo','remove_photo','save_item','save_type','save_user','save_settings','whoami']) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to %s', f.sig,
      case when f.proname = 'record_photo' then 'service_role' else 'authenticated' end);
  end loop;
end $$;
