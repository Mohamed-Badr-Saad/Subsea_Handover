-- =============================================================================
-- Subsea Control Handover (PWA) - database schema, security rules and functions.
-- Run once on the NEW Supabase project (SQL Editor -> paste -> Run, or
-- `supabase db push`). Safe to run more than once.
--
-- Every rule about who may see or change what lives here (Row Level Security),
-- so the database is protected by the database, not only by the app.
--
-- Ownership rule (what the Subsea team asked for):
--   * Any signed-in person may ADD handovers and register rows.
--   * A person may EDIT / DELETE only the rows they added.
--   * An administrator may edit / delete ANY row, and may amend the history.
-- =============================================================================

create extension if not exists pgcrypto with schema extensions;

-- ----------------------------------------------------------------------------- tables

create table if not exists public.staff (
  id              uuid primary key default gen_random_uuid(),
  employee_id     text unique,
  name            text not null,
  job_title       text not null default '',
  department      text not null default 'Subsea Control',
  role            text not null default 'engineer'
                  check (role in ('engineer','manager','supervisor','technician','administrator')),
  active          boolean not null default true,
  is_admin        boolean not null default false,
  hidden          boolean not null default false,
  auth_user_id    uuid unique references auth.users(id) on delete set null,
  password_set_at timestamptz,
  read_all_at     timestamptz,
  created_at      timestamptz not null default now()
);

-- Daily / weekly handover sheet. The activities and notes travel with the row
-- as JSON, exactly as they appear on the Excel sheet, so import/export is loss-free.
--   activities : [{ "date":"YYYY-MM-DD", "summary":"..." }, ...]
--   notes      : ["note 1 text", "note 2 text", ...]
create table if not exists public.handovers (
  id              uuid primary key default gen_random_uuid(),
  legacy_id       text unique,                 -- the source sheet name, for idempotent re-import
  hdate           date,                        -- the handover date (from the sheet title)
  prepared_by     text not null default '',
  title           text not null default '',
  activities      jsonb not null default '[]',
  notes           jsonb not null default '[]',
  created_by      uuid references public.staff(id) on delete set null,
  created_by_name text not null default '',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  changed_at      timestamptz not null default now(),
  version         int not null default 1,
  history         jsonb not null default '[]',
  imported_from   text,
  imported_at     timestamptz,
  imported_by     uuid references public.staff(id) on delete set null,
  deleted_at      timestamptz,
  deleted_by      uuid references public.staff(id) on delete set null,
  deleted_by_name text
);
create index if not exists handovers_date_idx    on public.handovers (hdate desc);
create index if not exists handovers_changed_idx on public.handovers (changed_at, id);
create index if not exists handovers_creator_idx on public.handovers (created_by);

-- One row of any of the six status registers. The columns of each register are
-- defined in the app (js/registers.js); here the values travel as JSON so a
-- register can gain or lose a column without a schema change - and nothing is lost.
--   register : 'scm_op' | 'scm_spare' | 'edu_op' | 'edu_spare' | 'edu_sda'
create table if not exists public.register_items (
  id              uuid primary key default gen_random_uuid(),
  register        text not null
                  check (register in ('scm_op','scm_spare','edu_op','edu_spare','edu_sda')),
  data            jsonb not null default '{}',
  is_total        boolean not null default false,  -- a computed TOTAL row from the sheet (not an item)
  sort            int not null default 0,
  created_by      uuid references public.staff(id) on delete set null,
  created_by_name text not null default '',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  changed_at      timestamptz not null default now(),
  version         int not null default 1,
  history         jsonb not null default '[]',
  imported_from   text,
  imported_at     timestamptz,
  imported_by     uuid references public.staff(id) on delete set null
);
create index if not exists reg_items_register_idx on public.register_items (register, sort);
create index if not exists reg_items_creator_idx  on public.register_items (created_by);

create table if not exists public.notifications (
  id          uuid primary key default gen_random_uuid(),
  type        text not null,
  actor_id    uuid references public.staff(id) on delete set null,
  actor_name  text not null default '',
  entity      text,                              -- 'handover' | 'register'
  entity_id   text,                              -- handover uuid, or register key
  register    text,
  title       text not null default '',
  text        text,
  count       int,
  at          timestamptz not null default now()
);
create index if not exists notifications_at_idx on public.notifications (at desc);

create table if not exists public.notification_reads (
  staff_id        uuid not null references public.staff(id) on delete cascade,
  notification_id uuid not null references public.notifications(id) on delete cascade,
  primary key (staff_id, notification_id)
);

create table if not exists public.settings (
  key   text primary key,
  value jsonb not null default '{}'
);

-- ----------------------------------------------------------------------------- who am I

create or replace function public.my_staff_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.staff where auth_user_id = auth.uid() and active limit 1
$$;

create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.staff where auth_user_id = auth.uid() and active)
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.staff where auth_user_id = auth.uid() and active and is_admin)
$$;

create or replace function public.safe_uuid(p text) returns uuid
language plpgsql immutable as $$
begin
  return p::uuid;
exception when others then
  return null;
end $$;

-- ----------------------------------------------------------------------------- triggers

create or replace function public.touch_changed() returns trigger
language plpgsql as $$
begin
  new.changed_at := clock_timestamp();
  return new;
end $$;
drop trigger if exists handovers_touch on public.handovers;
create trigger handovers_touch before insert or update on public.handovers
  for each row execute function public.touch_changed();
drop trigger if exists reg_items_touch on public.register_items;
create trigger reg_items_touch before insert or update on public.register_items
  for each row execute function public.touch_changed();

-- ----------------------------------------------------------------------------- row level security

alter table public.staff              enable row level security;
alter table public.handovers          enable row level security;
alter table public.register_items     enable row level security;
alter table public.notifications      enable row level security;
alter table public.notification_reads enable row level security;
alter table public.settings           enable row level security;

-- staff: everyone signed in reads the roster; administrators change it.
drop policy if exists staff_read on public.staff;
create policy staff_read on public.staff for select to authenticated using (public.is_member());
drop policy if exists staff_admin on public.staff;
create policy staff_admin on public.staff for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- handovers: anyone signed in reads; add your own; edit/delete your own; admin anything.
drop policy if exists handovers_read on public.handovers;
create policy handovers_read on public.handovers for select to authenticated
  using ((select public.is_member()));
drop policy if exists handovers_insert on public.handovers;
create policy handovers_insert on public.handovers for insert to authenticated
  with check (public.is_member() and (created_by = public.my_staff_id() or public.is_admin()));
drop policy if exists handovers_update on public.handovers;
create policy handovers_update on public.handovers for update to authenticated
  using ((select public.is_member()) and (created_by = (select public.my_staff_id()) or (select public.is_admin())))
  with check ((select public.is_member()) and (created_by = (select public.my_staff_id()) or (select public.is_admin())));
drop policy if exists handovers_delete on public.handovers;
create policy handovers_delete on public.handovers for delete to authenticated
  using ((select public.is_member()) and (created_by = (select public.my_staff_id()) or (select public.is_admin())));

-- register items: same ownership rule.
drop policy if exists reg_read on public.register_items;
create policy reg_read on public.register_items for select to authenticated
  using ((select public.is_member()));
drop policy if exists reg_insert on public.register_items;
create policy reg_insert on public.register_items for insert to authenticated
  with check (public.is_member() and (created_by = public.my_staff_id() or public.is_admin()));
drop policy if exists reg_update on public.register_items;
create policy reg_update on public.register_items for update to authenticated
  using ((select public.is_member()) and (created_by = (select public.my_staff_id()) or (select public.is_admin())))
  with check ((select public.is_member()) and (created_by = (select public.my_staff_id()) or (select public.is_admin())));
drop policy if exists reg_delete on public.register_items;
create policy reg_delete on public.register_items for delete to authenticated
  using ((select public.is_member()) and (created_by = (select public.my_staff_id()) or (select public.is_admin())));

drop policy if exists notifications_read on public.notifications;
create policy notifications_read on public.notifications for select to authenticated using (public.is_member());
drop policy if exists notifications_add on public.notifications;
create policy notifications_add on public.notifications for insert to authenticated
  with check (public.is_member() and (actor_id = public.my_staff_id() or public.is_admin()));

drop policy if exists reads_own on public.notification_reads;
create policy reads_own on public.notification_reads for all to authenticated
  using (staff_id = public.my_staff_id()) with check (staff_id = public.my_staff_id());

drop policy if exists settings_read on public.settings;
create policy settings_read on public.settings for select to authenticated using (public.is_member());
drop policy if exists settings_admin on public.settings;
create policy settings_admin on public.settings for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke all on all tables in schema public from anon;

-- ----------------------------------------------------------------------------- sign-in functions

-- Names on the sign-in screen (before signing in): only people who may sign in,
-- and never the hidden service accounts.
create or replace function public.sign_in_roster()
returns table (id uuid, name text, job_title text, role text, has_account boolean)
language sql stable security definer set search_path = public as $$
  select s.id, s.name, s.job_title, s.role, s.auth_user_id is not null
  from public.staff s
  where s.active and not s.hidden
    and (s.role in ('engineer','manager','supervisor','technician','administrator') or s.is_admin)
  order by s.name
$$;

-- First sign-in: the new login (address "staff-<staff id>@...") claims its roster
-- entry. The very first account to be created becomes administrator.
create or replace function public.claim_account(p_staff uuid)
returns public.staff
language plpgsql security definer set search_path = public as $$
declare
  me_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  rec public.staff;
  no_admin boolean;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if split_part(me_email, '@', 1) <> 'staff-' || p_staff::text then
    raise exception 'this login does not belong to that person';
  end if;
  select not exists (select 1 from public.staff where is_admin and auth_user_id is not null) into no_admin;
  update public.staff s set auth_user_id = auth.uid(), password_set_at = now(),
         is_admin = s.is_admin or no_admin
   where s.id = p_staff and s.active and s.auth_user_id is null
  returning * into rec;
  if rec.id is null then
    select * into rec from public.staff where id = p_staff and auth_user_id = auth.uid();
    if rec.id is null then raise exception 'this person already has an account or cannot sign in'; end if;
  end if;
  return rec;
end $$;

create or replace function public.me() returns public.staff
language sql stable security definer set search_path = public as $$
  select * from public.staff where auth_user_id = auth.uid() and active limit 1
$$;

-- Administrator: clear someone's login so they choose a new password next time.
create or replace function public.admin_reset_login(p_staff uuid) returns void
language plpgsql security definer set search_path = public, auth as $$
declare uid uuid;
begin
  if not public.is_admin() then raise exception 'administrators only'; end if;
  select auth_user_id into uid from public.staff where id = p_staff;
  update public.staff set auth_user_id = null, password_set_at = null where id = p_staff;
  if uid is not null then delete from auth.users where id = uid; end if;
end $$;

-- Hidden service accounts sign in by name (used by an automated backup, if any).
create or replace function public.sign_in_hidden_id(p_name text)
returns uuid
language sql stable security definer set search_path = public as $$
  select s.id from public.staff s
  where s.hidden and s.active and s.auth_user_id is not null
    and lower(regexp_replace(btrim(s.name), '\s+', ' ', 'g')) =
        lower(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'))
  limit 1
$$;

create or replace function public.mark_all_read() returns void
language sql security definer set search_path = public as $$
  update public.staff set read_all_at = now() where id = public.my_staff_id();
  delete from public.notification_reads where staff_id = public.my_staff_id();
$$;

-- ----------------------------------------------------------------------------- import (admin)

-- Import a batch of handover sheets. Matched on legacy_id (the sheet name), so
-- importing the same workbook again updates those rows instead of doubling them.
create or replace function public.import_handovers(p_records jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare r jsonb; n int := 0; mid uuid := public.my_staff_id(); mname text;
begin
  if not public.is_member() then raise exception 'not allowed'; end if;
  select name into mname from public.staff where id = mid;
  for r in select * from jsonb_array_elements(p_records) loop
    insert into public.handovers as h
      (legacy_id, hdate, prepared_by, title, activities, notes,
       created_by, created_by_name, created_at, updated_at,
       imported_from, imported_at, imported_by)
    values
      (nullif(r->>'legacyId',''), (r->>'date')::date, coalesce(r->>'preparedBy',''),
       coalesce(r->>'title',''), coalesce(r->'activities','[]'), coalesce(r->'notes','[]'),
       mid, coalesce(mname,''), coalesce((r->>'date')::date, now()), now(),
       'excel', now(), mid)
    on conflict (legacy_id) do update set
       hdate = excluded.hdate, prepared_by = excluded.prepared_by, title = excluded.title,
       activities = excluded.activities, notes = excluded.notes,
       updated_at = now(), imported_from = 'excel', imported_at = now(), imported_by = mid
    where h.legacy_id is not null;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Import rows into a register. When p_replace is true the register's previously
-- imported rows (imported_from = 'excel') are cleared first, so re-importing an
-- updated sheet refreshes the data while keeping rows people added by hand.
create or replace function public.import_register(p_register text, p_items jsonb, p_replace boolean default true)
returns int
language plpgsql security definer set search_path = public as $$
declare it jsonb; n int := 0; mid uuid := public.my_staff_id(); mname text; i int := 0;
begin
  if not public.is_member() then raise exception 'not allowed'; end if;
  if p_register not in ('scm_op','scm_spare','edu_op','edu_spare','edu_sda') then
    raise exception 'unknown register %', p_register;
  end if;
  select name into mname from public.staff where id = mid;
  if p_replace then
    delete from public.register_items where register = p_register and imported_from = 'excel';
  end if;
  for it in select * from jsonb_array_elements(p_items) loop
    i := i + 1;
    insert into public.register_items
      (register, data, is_total, sort, created_by, created_by_name, created_at, updated_at,
       imported_from, imported_at, imported_by)
    values
      (p_register, coalesce(it->'data', it), coalesce((it->>'isTotal')::boolean, false),
       coalesce((it->>'sort')::int, i), mid, coalesce(mname,''), now(), now(),
       'excel', now(), mid);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Administrator: amend the change history of one row (handover or register item).
create or replace function public.admin_set_history(p_entity text, p_id uuid, p_history jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'administrators only'; end if;
  if p_entity = 'handover' then
    update public.handovers set history = coalesce(p_history,'[]') where id = p_id;
  elsif p_entity = 'register' then
    update public.register_items set history = coalesce(p_history,'[]') where id = p_id;
  else
    raise exception 'unknown entity %', p_entity;
  end if;
end $$;

grant execute on function public.sign_in_roster() to anon, authenticated;
grant execute on function public.sign_in_hidden_id(text) to anon, authenticated;
grant execute on all functions in schema public to authenticated;

-- ----------------------------------------------------------------------------- keepalive
-- A daily read + tiny write so the free Supabase project is never paused for
-- inactivity. Called once a day by a GitHub Actions workflow (see .github).
create or replace function public.keepalive() returns jsonb
language plpgsql security definer set search_path = public as $$
declare n bigint; tnow timestamptz := now();
begin
  select count(*) into n from public.staff;
  insert into public.settings (key, value) values ('keepalive', jsonb_build_object('at', tnow, 'staff', n))
  on conflict (key) do update set value = excluded.value;
  return jsonb_build_object('ok', true, 'at', tnow);
end $$;
revoke all on function public.keepalive() from public;
grant execute on function public.keepalive() to anon, authenticated;
