-- Weekly pipeline snapshots: dated copies of the pipeline that the Insights tab compares week on week, and meeting
-- baselines Corp Dev captures by hand. Needs only 0001 (app_role()); it doesn't use the settings table (0004). Run once
-- after 0001; safe to run again.
--
-- WHAT IT DOES
--   * public.snapshots {id, doc, summary, created_at, created_by}: one row per snapshot. doc holds everything needed
--     to reproduce a report later without reading the deals again (reporting date, time zone, cutoff, currency and
--     unit, the inclusion rules in force, each deal's values at that moment, the totals worked out then). summary is a
--     small header the database writes itself (kind, label, week, cutoff, the database's own capture time, whether it
--     was captured late, the totals), so a page can list snapshots without downloading every doc.
--   * public.snapshot_withdrawals {id, snapshot_id, reason, withdrawn_at, withdrawn_by}: a wrong snapshot is withdrawn,
--     never erased. The page then leaves it out of every report and shows it as withdrawn, with the reason; a withdrawn
--     weekly snapshot can be replaced by a new capture for the same week (id wk-YYYY-MM-DD-r2, -r3, ...), labelled
--     captured late as of when it really was. A withdrawal can't be undone or edited.
--   * public.snapshot_schedules {id, weekday, at_time, tz, effective_from, set_at, set_by, set_by_name}: the weekly
--     cutoff (day, time and time zone), confirmed by a Corp Dev login. Each change is a new row; it applies from the
--     week after the current one (effective_from is the current schedule's next cutoff), so a week is never cut short.
--     Nothing is captured automatically until a schedule is confirmed.
--   * NOTHING IS EVER DELETED OR CHANGED in these three tables: no login, not the service key, not the tables' owner
--     (a trigger refuses update, delete and truncate for everyone; ids therefore never change either).
--   * The only ways in for a login, each a security definer function, Corp Dev only:
--       snapshot_schedule_set(p_weekday, p_time, p_tz)  the time zone must be one the database knows (pg_timezone_names);
--                                                        a browser's legacy name the database doesn't know is refused
--                                                        here, with a plain message, not at every later capture.
--       snapshot_due(p_week)                             which weekly snapshot is due now (null) or which replacement
--                                                        is due for a withdrawn week ('YYYY-MM-DD'), worked out from the
--                                                        database's own clock and the confirmed schedule.
--       snapshot_save(snapshot_id, snapshot_doc)         inserts only when the id is new: a repeat run returns the
--                                                        existing row with status "exists", unchanged. A weekly id must
--                                                        be exactly the one snapshot_due gives, with its cutoff and zone
--                                                        (so no future week, no zone trick, no 'infinity'); the capture
--                                                        time must be within 5 minutes of the database's clock; "late"
--                                                        is decided from the database's created_at (more than 15 minutes
--                                                        after the cutoff). Every level of the document is checked: the
--                                                        keys the page writes and no others, each value's type, numbers
--                                                        finite and in range, strings within their lengths, no deal id
--                                                        twice; the totals are checked for type, not recomputed (the
--                                                        page recomputes them and flags a mismatch). At most 1,000,000
--                                                        bytes (the doc as jsonb text), 5,000 deals and 20 baselines per
--                                                        login in 24 hours.
--       snapshot_withdraw(snapshot_id, reason)           records a withdrawal (once; a second call says so).
--     Refusals: 42501 (not Corp Dev), DD003 (no such snapshot), DD010 (shape, a time that isn't an ISO instant, or a
--     document's zone the database doesn't list), DD011 (size), DD012 (not due: wrong week, not yet the cutoff by the
--     database's clock, or no schedule), DD013 (too many baselines today), DD014 (snapshot_schedule_set only: a zone
--     the database doesn't know, or a schedule that isn't a day and time).
--   * Who reads: Corp Dev logins only, for now. A stored snapshot keeps the names, stages, EVs and drop reasons of
--     deals later moved to the trash, which 0012 keeps from the CEO; whether the CEO should see the weekly report is the
--     owner's decision (README section 5d has the statement that would open it, not to be run until decided). The CEO,
--     a login with no profile and anonymous visitors read nothing. The service key reads and inserts (backups and
--     restores) and nothing else.
--
-- For the owner: the README's go-live checklist (section 5f) has one query that checks 0010 to 0014 and 0017 together
-- and can be pasted as it is. The query below is for this file alone, for someone reading the file: remove the two
-- dashes and the spaces at the start of each line, then run it. If it stops with the message relation
-- "public.snapshots" does not exist, this file has not been run (or it stopped with an error, which changes nothing).
-- HOW TO CHECK IT WORKED (SQL editor). Expect one row, every column true:
--   select to_regclass('public.snapshots') is not null and to_regclass('public.snapshot_withdrawals') is not null
--            and to_regclass('public.snapshot_schedules') is not null as tables,
--          to_regprocedure('public.snapshot_save(text,jsonb)') is not null and to_regprocedure('public.snapshot_due(text)') is not null
--            and to_regprocedure('public.snapshot_withdraw(text,text)') is not null
--            and to_regprocedure('public.snapshot_schedule_set(integer,text,text)') is not null as functions,
--          not has_table_privilege('authenticated', 'public.snapshots', 'insert,update,delete,truncate')
--            and not has_table_privilege('authenticated', 'public.snapshot_withdrawals', 'insert,update,delete,truncate')
--            and not has_table_privilege('authenticated', 'public.snapshot_schedules', 'insert,update,delete,truncate') as logins_read_only,
--          not has_table_privilege('anon', 'public.snapshots', 'select') as anon_nothing,
--          (select bool_and(relrowsecurity) from pg_class where oid in ('public.snapshots'::regclass, 'public.snapshot_withdrawals'::regclass, 'public.snapshot_schedules'::regclass)) as rls_on;
--
-- HOW TO ROLL IT BACK (SQL editor)
-- What is lost: THIS REMOVES EVERY SNAPSHOT, WITHDRAWAL AND SCHEDULE, and the reports built from them. Take a backup
-- first (README section 10, npm run backup): the backup holds them, and a restore puts them back once this file has
-- been run again. Nothing else changes.
-- How: copy the lines from ROLLBACK BEGIN to ROLLBACK END below (those two lines included or not, and nothing above
-- or below them: the short lines of symbols just outside turn the block into a note, and with them it runs without
-- an error and changes nothing), paste them into an empty query in the SQL editor and run it. It is wrapped in begin
-- and commit, so it applies whole or not at all. It worked when the editor shows no error; the check above then stops
-- with the message relation "public.snapshots" does not exist.
/*
-- ROLLBACK BEGIN
begin;
drop function if exists public.snapshot_save(text, jsonb);
drop function if exists public.snapshot_due(text);
drop function if exists public.snapshot_withdraw(text, text);
drop function if exists public.snapshot_schedule_set(integer, text, text);
drop function if exists public.snapshot_due_for(text, timestamptz);
drop function if exists public.snapshot_latest(timestamptz);
drop function if exists public.snapshot_cutoff_at_or_before(integer, text, text, timestamptz);
drop function if exists public.snapshot_check(text, jsonb);
drop function if exists public.snapshot_isnum(jsonb, numeric, numeric, boolean);
drop table if exists public.snapshot_withdrawals;
drop table if exists public.snapshot_schedules;
drop table if exists public.snapshots;
drop function if exists public.snapshots_immutable();
notify pgrst, 'reload schema';
commit;
-- ROLLBACK END
*/
--
-- WHAT HAPPENS IF IT IS NOT RUN: nothing else changes. The Insights tab tells Corp Dev that weekly snapshots need
-- this migration, the CEO sees nothing of it, and nothing is captured.

-- One transaction: the whole file applies, or none of it does (with the commit at the end).
begin;
-- If a page's request holds one of these tables at the moment the file is pasted, this makes the paste fail after 2
-- seconds with "canceling statement due to lock timeout" instead of waiting (or deadlocking) behind it; nothing is
-- changed, and running the file again a moment later is all that's needed.
set local lock_timeout = '2s';

-- ---------- tables ----------
create table if not exists public.snapshots (
  id         text primary key check (id ~ '^(wk-[0-9]{4}-[0-9]{2}-[0-9]{2}(-r([2-9]|[1-9][0-9]))?|bl-[a-z0-9]{8,40})$'),
  doc        jsonb not null check (jsonb_typeof(doc) = 'object'),
  summary    jsonb not null check (jsonb_typeof(summary) = 'object'),
  created_at timestamptz not null default now(),
  created_by uuid
);
create table if not exists public.snapshot_withdrawals (
  id           uuid primary key default gen_random_uuid(),
  snapshot_id  text not null unique references public.snapshots (id),
  reason       text not null check (length(btrim(reason)) between 1 and 200),
  withdrawn_at timestamptz not null default now(),
  withdrawn_by uuid
);
create table if not exists public.snapshot_schedules (
  id             uuid primary key default gen_random_uuid(),
  weekday        integer not null check (weekday between 0 and 6),
  at_time        text not null check (at_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  tz             text not null check (length(tz) between 1 and 64),
  effective_from timestamptz not null,
  set_at         timestamptz not null default clock_timestamp(),
  set_by         uuid,
  set_by_name    text not null default '' check (length(set_by_name) <= 80)
);
alter table public.snapshots enable row level security;
alter table public.snapshot_withdrawals enable row level security;
alter table public.snapshot_schedules enable row level security;

-- Corp Dev reads; nobody else (see "Who reads" above). The policies keep these names if the owner decides to widen them.
drop policy if exists "read: corp dev" on public.snapshots;
create policy "read: corp dev" on public.snapshots for select to authenticated using (public.app_role() = 'corpdev');
drop policy if exists "read: corp dev" on public.snapshot_withdrawals;
create policy "read: corp dev" on public.snapshot_withdrawals for select to authenticated using (public.app_role() = 'corpdev');
drop policy if exists "read: corp dev" on public.snapshot_schedules;
create policy "read: corp dev" on public.snapshot_schedules for select to authenticated using (public.app_role() = 'corpdev');
-- No insert, update or delete policies: logins write only through the functions below.

-- Supabase grants everything on a new table to anon, authenticated and service_role: take it all back, then give logins
-- reading (row-level security above decides which), and the service key reading (backups) and inserting (a restore
-- adds what a project lacks). Nothing else.
revoke all on public.snapshots, public.snapshot_withdrawals, public.snapshot_schedules from public, anon, authenticated, service_role;
grant select on public.snapshots, public.snapshot_withdrawals, public.snapshot_schedules to authenticated;
grant select, insert on public.snapshots, public.snapshot_withdrawals, public.snapshot_schedules to service_role;

-- Immutable for everyone, the tables' owner included (grants don't bind the owner; this does). Ids never change either.
create or replace function public.snapshots_immutable()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  raise exception using errcode = '42501', message = 'Snapshots, their withdrawals and the weekly schedule can''t be changed or removed.';
end $$;
revoke all on function public.snapshots_immutable() from public, anon, authenticated, service_role;
drop trigger if exists snapshots_no_change on public.snapshots;
create trigger snapshots_no_change before update or delete on public.snapshots for each row execute function public.snapshots_immutable();
drop trigger if exists snapshots_no_truncate on public.snapshots;
create trigger snapshots_no_truncate before truncate on public.snapshots for each statement execute function public.snapshots_immutable();
drop trigger if exists withdrawals_no_change on public.snapshot_withdrawals;
create trigger withdrawals_no_change before update or delete on public.snapshot_withdrawals for each row execute function public.snapshots_immutable();
drop trigger if exists withdrawals_no_truncate on public.snapshot_withdrawals;
create trigger withdrawals_no_truncate before truncate on public.snapshot_withdrawals for each statement execute function public.snapshots_immutable();
drop trigger if exists schedules_no_change on public.snapshot_schedules;
create trigger schedules_no_change before update or delete on public.snapshot_schedules for each row execute function public.snapshots_immutable();
drop trigger if exists schedules_no_truncate on public.snapshot_schedules;
create trigger schedules_no_truncate before truncate on public.snapshot_schedules for each statement execute function public.snapshots_immutable();

-- ---------- cutoffs (inner functions: nobody may call them directly) ----------
-- The latest cutoff of one weekly schedule at or before p_t.
create or replace function public.snapshot_cutoff_at_or_before(p_weekday integer, p_time text, p_tz text, p_t timestamptz)
returns timestamptz
language plpgsql stable
set search_path = public
as $$
declare
  loc timestamp := p_t at time zone p_tz;
  d date := (p_t at time zone p_tz)::date - ((extract(dow from (p_t at time zone p_tz))::int - p_weekday + 7) % 7);
  c timestamptz;
begin
  c := (d + p_time::time) at time zone p_tz;
  if c > p_t then c := ((d - 7) + p_time::time) at time zone p_tz; end if;
  return c;
end $$;

-- The latest cutoff of the confirmed schedules at or before p_now, and its zone. Each schedule row covers its own
-- cutoffs after its effective_from (from it, for the first) up to the next row's effective_from.
create or replace function public.snapshot_latest(p_now timestamptz, out cutoff timestamptz, out tz text)
language plpgsql stable
set search_path = public
as $$
declare
  r record;
  c timestamptz;
  first boolean := true;
begin
  for r in select s.*, lead(s.effective_from) over (order by s.set_at, s.id) as until from public.snapshot_schedules s order by s.set_at, s.id loop
    c := public.snapshot_cutoff_at_or_before(r.weekday, r.at_time, r.tz, least(p_now, coalesce(r.until, p_now)));
    if (c > r.effective_from or (first and c >= r.effective_from)) and (cutoff is null or c >= cutoff) then
      cutoff := c; tz := r.tz;
    end if;
    first := false;
  end loop;
end $$;

-- What is due for a week: p_week null means the latest cutoff by the database's clock; 'YYYY-MM-DD' a replacement for a
-- withdrawn week. status: due (id, cutoff, tz, week, replaces, late), taken (a live snapshot has it: id), not_yet,
-- no_schedule, not_withdrawn (a replacement asked for a week whose snapshot stands), unknown_week.
create or replace function public.snapshot_due_for(p_week text, p_now timestamptz)
returns jsonb
language plpgsql stable
set search_path = public
as $$
declare
  c timestamptz; z text; wk text; base public.snapshots; prev text := null; cand text; n integer := 1;
begin
  if p_week is null then
    if not exists (select 1 from public.snapshot_schedules) then return jsonb_build_object('status', 'no_schedule'); end if;
    select l.cutoff, l.tz into c, z from public.snapshot_latest(p_now) l;
    if c is null then return jsonb_build_object('status', 'not_yet'); end if;
    wk := to_char(c at time zone z, 'YYYY-MM-DD');
    select * into base from public.snapshots where id = 'wk-' || wk;
  else
    if p_week !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return jsonb_build_object('status', 'unknown_week'); end if;
    wk := p_week;
    select * into base from public.snapshots where id = 'wk-' || wk;
    if base.id is null then return jsonb_build_object('status', 'unknown_week'); end if;
    c := (base.summary->>'cutoff')::timestamptz; z := base.summary->>'tz';
  end if;
  -- the chain wk-D, wk-D-r2, wk-D-r3, ...: the next id, once every earlier one is withdrawn
  cand := 'wk-' || wk;
  loop
    if not exists (select 1 from public.snapshots where id = cand) then exit; end if;
    if not exists (select 1 from public.snapshot_withdrawals where snapshot_id = cand) then
      return jsonb_build_object('status', case when p_week is null then 'taken' else 'not_withdrawn' end, 'id', cand, 'week', wk);
    end if;
    prev := cand; n := n + 1;
    if n > 99 then return jsonb_build_object('status', 'taken', 'id', cand, 'week', wk); end if;
    cand := 'wk-' || wk || '-r' || n;
  end loop;
  return jsonb_build_object('status', 'due', 'id', cand, 'week', wk, 'cutoff', c, 'tz', z, 'replaces', prev,
    'late', p_now > c + interval '15 minutes');
end $$;

-- A JSON number within [lo, hi] (and whole, when asked); false for anything else, never an error.
create or replace function public.snapshot_isnum(j jsonb, lo numeric, hi numeric, whole boolean)
returns boolean
language sql immutable
set search_path = public
as $$
  select case when jsonb_typeof(j) = 'number'
              then (j #>> '{}')::numeric between lo and hi and (not whole or (j #>> '{}')::numeric = trunc((j #>> '{}')::numeric))
              else false end
$$;

-- The document's shape, at every level (raises DD010 / DD011 with a plain message).
create or replace function public.snapshot_check(p_id text, d jsonb)
returns void
language plpgsql stable
set search_path = public
as $$
declare
  bad text;
  iso constant text := '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$';
  dt constant text := '^[0-9]{4}-[0-9]{2}-[0-9]{2}$';
begin
  if d is null or jsonb_typeof(d) <> 'object' then
    raise exception using errcode = 'DD010', message = 'A snapshot must be a JSON object.';
  end if;
  if octet_length(d::text) > 1000000 then
    raise exception using errcode = 'DD011', message = 'This snapshot is too big to save (over 1,000,000 bytes).';
  end if;
  -- top level: exactly these keys
  select string_agg(k, ', ' order by k) into bad from jsonb_object_keys(d) k
   where k not in ('v', 'kind', 'label', 'reportDate', 'tz', 'cutoff', 'capturedAt', 'capturedByName', 'currency', 'unit', 'rules', 'deals', 'totals');
  if bad is not null then raise exception using errcode = 'DD010', message = 'A snapshot can''t hold ' || bad || '.'; end if;
  if (select count(*) from jsonb_object_keys(d)) <> 13 then
    raise exception using errcode = 'DD010', message = 'This snapshot is missing something it needs (version, kind, label, dates, time zone, currency, rules, deals or totals).';
  end if;
  if d->'v' is distinct from '1'::jsonb or jsonb_typeof(d->'kind') <> 'string' or d->>'kind' not in ('weekly', 'manual')
     or (d->>'kind' = 'weekly') <> (p_id like 'wk-%')
     or jsonb_typeof(d->'label') <> 'string' or length(d->>'label') > 80
     or jsonb_typeof(d->'reportDate') <> 'string' or d->>'reportDate' !~ dt
     or jsonb_typeof(d->'tz') <> 'string' or length(d->>'tz') not between 1 and 64
     or jsonb_typeof(d->'cutoff') <> 'string' or d->>'cutoff' !~ iso
     or jsonb_typeof(d->'capturedAt') <> 'string' or d->>'capturedAt' !~ iso
     or jsonb_typeof(d->'capturedByName') <> 'string' or length(d->>'capturedByName') > 80
     or d->'currency' is distinct from '"USD"'::jsonb or d->'unit' is distinct from '"$M"'::jsonb
     or jsonb_typeof(d->'rules') <> 'object' or jsonb_typeof(d->'totals') <> 'object' or jsonb_typeof(d->'deals') <> 'array' then
    raise exception using errcode = 'DD010', message = 'This snapshot''s version, kind, label, dates, time zone, currency, rules, deals or totals aren''t in the form the page writes.';
  end if;
  begin
    perform (d->>'reportDate')::date, (d->>'cutoff')::timestamptz, (d->>'capturedAt')::timestamptz;
  exception when others then
    raise exception using errcode = 'DD010', message = 'This snapshot''s dates can''t be read.';
  end;
  -- an IANA zone the database lists (not a POSIX form such as "FOO-167", which PostgreSQL would read but nobody lives in)
  if d->>'tz' !~ '^[A-Za-z][A-Za-z0-9_+-]*(/[A-Za-z0-9_+-]+){0,2}$' or d->>'tz' ~* '^(posix|right)/' or not exists (select 1 from pg_timezone_names z where z.name = d->>'tz') then
    raise exception using errcode = 'DD010', message = 'The database doesn''t know the time zone "' || left(d->>'tz', 64) || '".';
  end if;
  -- rules: exactly these keys and types
  if (select count(*) from jsonb_object_keys(d->'rules')) <> 7
     or exists (select 1 from jsonb_object_keys(d->'rules') k where k not in ('pipelineStages', 'stageOrder', 'missingEv', 'stallDays', 'stallRule', 'exits', 'lateAfterMinutes'))
     or jsonb_typeof(d#>'{rules,pipelineStages}') <> 'array' or jsonb_array_length(d#>'{rules,pipelineStages}') > 20
     or exists (select 1 from jsonb_array_elements(d#>'{rules,pipelineStages}') e where jsonb_typeof(e) <> 'string' or length(e #>> '{}') > 40)
     or jsonb_typeof(d#>'{rules,stageOrder}') <> 'array' or jsonb_array_length(d#>'{rules,stageOrder}') > 20
     or exists (select 1 from jsonb_array_elements(d#>'{rules,stageOrder}') e where jsonb_typeof(e) <> 'string' or length(e #>> '{}') > 40)
     or jsonb_typeof(d#>'{rules,missingEv}') <> 'string' or length(d#>>'{rules,missingEv}') > 300
     or jsonb_typeof(d#>'{rules,stallRule}') <> 'string' or length(d#>>'{rules,stallRule}') > 300
     or jsonb_typeof(d#>'{rules,exits}') <> 'string' or length(d#>>'{rules,exits}') > 300
     or not public.snapshot_isnum(d#>'{rules,stallDays}', 1, 365, true)
     or not public.snapshot_isnum(d#>'{rules,lateAfterMinutes}', 0, 1440, true) then
    raise exception using errcode = 'DD010', message = 'This snapshot''s inclusion rules aren''t in the form the page writes.';
  end if;
  -- totals: exactly these keys, whole numbers (EV a finite number, decisions may be null)
  if (select count(*) from jsonb_object_keys(d->'totals')) <> 7
     or exists (select 1 from jsonb_each(d->'totals') t where t.key not in ('deals', 'pipelineDeals', 'pipelineEv', 'pipelineEvKnown', 'pipelineEvMissing', 'stalled', 'decisionsOutstanding')
        or (t.key = 'pipelineEv' and not public.snapshot_isnum(t.value, -1e16, 1e16, false))
        or (t.key = 'decisionsOutstanding' and not (jsonb_typeof(t.value) = 'null' or public.snapshot_isnum(t.value, 0, 1e9, true)))
        or (t.key not in ('pipelineEv', 'decisionsOutstanding') and not public.snapshot_isnum(t.value, 0, 5000, true))) then
    raise exception using errcode = 'DD010', message = 'This snapshot''s totals aren''t in the form the page writes.';
  end if;
  -- deals
  if jsonb_array_length(d->'deals') > 5000 then
    raise exception using errcode = 'DD011', message = 'This snapshot has more than 5,000 deals.';
  end if;
  if exists (select 1 from jsonb_array_elements(d->'deals') e
      where jsonb_typeof(e) <> 'object'
         or not (e ?& array['id', 'name', 'stage', 'track', 'ev', 'stageSince', 'createdAt', 'lastActivityAt', 'decisions'])
         or exists (select 1 from jsonb_each(e) f where f.key not in ('id', 'name', 'stage', 'track', 'ev', 'deadReason', 'outcomeDate', 'stageSince', 'createdAt', 'lastActivityAt', 'decisions')
            or (f.key in ('id') and not (jsonb_typeof(f.value) = 'string' and length(f.value #>> '{}') between 1 and 64))
            or (f.key in ('name', 'deadReason') and not (jsonb_typeof(f.value) = 'string' and length(f.value #>> '{}') <= 120))
            or (f.key = 'stage' and not (jsonb_typeof(f.value) = 'string' and length(f.value #>> '{}') <= 40))
            or (f.key = 'track' and not (jsonb_typeof(f.value) = 'string' and f.value #>> '{}' in ('Acquire', 'Add')))
            or (f.key = 'outcomeDate' and not (jsonb_typeof(f.value) = 'string' and f.value #>> '{}' ~ dt))
            or (f.key = 'ev' and not (jsonb_typeof(f.value) = 'null' or public.snapshot_isnum(f.value, -1e12, 1e12, false)))
            or (f.key in ('stageSince', 'createdAt', 'lastActivityAt') and not (jsonb_typeof(f.value) = 'null' or public.snapshot_isnum(f.value, 0, 1e14, true)))
            or (f.key = 'decisions' and not (jsonb_typeof(f.value) = 'null' or public.snapshot_isnum(f.value, 0, 1e6, true))))) then
    raise exception using errcode = 'DD010', message = 'A deal in this snapshot isn''t in the form the page writes.';
  end if;
  if (select count(distinct e->>'id') <> count(*) from jsonb_array_elements(d->'deals') e) then
    raise exception using errcode = 'DD010', message = 'A deal appears twice in this snapshot.';
  end if;
end $$;

revoke all on function public.snapshot_cutoff_at_or_before(integer, text, text, timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.snapshot_latest(timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.snapshot_due_for(text, timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.snapshot_check(text, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.snapshot_isnum(jsonb, numeric, numeric, boolean) from public, anon, authenticated, service_role;

-- ---------- what a login calls ----------
create or replace function public.snapshot_schedule_set(p_weekday integer, p_time text, p_tz text)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  cur public.snapshot_schedules; eff timestamptz; c timestamptz; r public.snapshot_schedules; nm text;
begin
  if public.app_role() is distinct from 'corpdev' then
    raise exception using errcode = '42501', message = 'Only Corp Dev logins can set the weekly cutoff.';
  end if;
  if p_weekday is null or p_weekday not between 0 and 6 or p_time is null or p_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
    raise exception using errcode = 'DD014', message = 'Choose a day of the week and a time such as 17:00.';
  end if;
  if p_tz is null or p_tz !~ '^[A-Za-z][A-Za-z0-9_+-]*(/[A-Za-z0-9_+-]+){0,2}$' or p_tz ~* '^(posix|right)/'
     or not exists (select 1 from pg_timezone_names where name = p_tz) then
    raise exception using errcode = 'DD014', message = 'The database doesn''t know the time zone "' || coalesce(left(p_tz, 64), '') || '". Choose another, such as America/New_York or Europe/London.';
  end if;
  select * into cur from public.snapshot_schedules where effective_from <= now() order by set_at desc, id desc limit 1;
  if cur.id is null then
    eff := now();
  else
    if (select (weekday, at_time, tz) = (p_weekday, p_time, p_tz) from public.snapshot_schedules order by set_at desc, id desc limit 1) then
      return jsonb_build_object('status', 'unchanged');
    end if;
    -- from the week after this one: the current schedule's next cutoff
    c := public.snapshot_cutoff_at_or_before(cur.weekday, cur.at_time, cur.tz, now() + interval '7 days');
    if c <= now() then c := c + interval '7 days'; end if;
    eff := c;
  end if;
  select coalesce(display_name, username, '') into nm from public.profiles where id = auth.uid();
  insert into public.snapshot_schedules (weekday, at_time, tz, effective_from, set_by, set_by_name)
  values (p_weekday, p_time, p_tz, eff, auth.uid(), left(coalesce(nm, ''), 80)) returning * into r;
  return jsonb_build_object('status', 'set', 'id', r.id, 'weekday', r.weekday, 'at_time', r.at_time, 'tz', r.tz, 'effective_from', r.effective_from, 'set_at', r.set_at);
end $$;

create or replace function public.snapshot_due(p_week text default null)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
begin
  if public.app_role() is distinct from 'corpdev' then
    raise exception using errcode = '42501', message = 'Only Corp Dev logins can save snapshots.';
  end if;
  return public.snapshot_due_for(p_week, now());
end $$;

create or replace function public.snapshot_save(snapshot_id text, snapshot_doc jsonb)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  r public.snapshots; d jsonb := snapshot_doc; kind text; due jsonb; wk text; cut timestamptz; captured timestamptz; summ jsonb;
begin
  if public.app_role() is distinct from 'corpdev' then
    raise exception using errcode = '42501', message = 'Only Corp Dev logins can save snapshots.';
  end if;
  if snapshot_id is null or snapshot_id !~ '^(wk-[0-9]{4}-[0-9]{2}-[0-9]{2}(-r([2-9]|[1-9][0-9]))?|bl-[a-z0-9]{8,40})$' then
    raise exception using errcode = 'DD010', message = 'That snapshot id isn''t one the page makes.';
  end if;
  -- A repeat run (the same week, two pages at once, a retry after a lost answer): unchanged, and said.
  select * into r from public.snapshots where id = snapshot_id;
  if r.id is not null then
    return jsonb_build_object('status', 'exists', 'id', r.id, 'doc', r.doc, 'summary', r.summary, 'created_at', r.created_at, 'created_by', r.created_by);
  end if;
  perform public.snapshot_check(snapshot_id, d);
  kind := d->>'kind';
  captured := (d->>'capturedAt')::timestamptz;
  if abs(extract(epoch from captured - now())) > 300 then
    raise exception using errcode = 'DD010', message = 'This computer''s clock is more than 5 minutes from the database''s, so nothing was saved. Check the computer''s clock.';
  end if;
  if kind = 'weekly' then
    wk := substring(snapshot_id from 4 for 10);
    due := public.snapshot_due_for(case when snapshot_id ~ '-r[0-9]+$' then wk else null end, now());
    if due->>'status' is distinct from 'due' or due->>'id' is distinct from snapshot_id then
      -- another page saved this very id a moment ago (it committed after the first look above): that is a repeat run
      select * into r from public.snapshots where id = snapshot_id;
      if r.id is not null then
        return jsonb_build_object('status', 'exists', 'id', r.id, 'doc', r.doc, 'summary', r.summary, 'created_at', r.created_at, 'created_by', r.created_by);
      end if;
      raise exception using errcode = 'DD012', message = case due->>'status'
        when 'no_schedule' then 'No weekly cutoff has been confirmed yet, so no weekly snapshot is due.'
        when 'not_yet' then 'The first weekly cutoff hasn''t come yet.'
        else 'That week''s snapshot isn''t the one due now by the database''s clock, so nothing was saved.' end;
    end if;
    cut := (due->>'cutoff')::timestamptz;
    if (d->>'cutoff')::timestamptz <> cut or d->>'tz' <> due->>'tz' or d->>'reportDate' <> wk or d->>'label' <> '' then
      raise exception using errcode = 'DD010', message = 'This weekly snapshot''s cutoff, time zone or date isn''t the week''s.';
    end if;
    summ := jsonb_build_object('kind', 'weekly', 'label', '', 'week', wk, 'reportDate', wk, 'cutoff', cut, 'tz', due->>'tz',
      'capturedAt', now(), 'late', now() > cut + interval '15 minutes', 'lateMinutes', greatest(0, floor(extract(epoch from now() - cut) / 60))::int,
      'replaces', due->'replaces', 'totals', d->'totals', 'deals', jsonb_array_length(d->'deals'));
  else
    if length(btrim(d->>'label')) not between 1 and 80 then
      raise exception using errcode = 'DD010', message = 'A baseline needs a label of 1 to 80 characters.';
    end if;
    if (select count(*) from public.snapshots s where s.created_by = auth.uid() and s.summary->>'kind' = 'manual' and s.created_at > now() - interval '24 hours') >= 20 then
      raise exception using errcode = 'DD013', message = 'You''ve saved 20 baselines in the last 24 hours, the most allowed. Try again tomorrow.';
    end if;
    summ := jsonb_build_object('kind', 'manual', 'label', btrim(d->>'label'), 'week', null, 'reportDate', d->>'reportDate', 'cutoff', now(), 'tz', d->>'tz',
      'capturedAt', now(), 'late', false, 'lateMinutes', 0, 'replaces', null, 'totals', d->'totals', 'deals', jsonb_array_length(d->'deals'));
  end if;

  insert into public.snapshots (id, doc, summary, created_at, created_by)
  values (snapshot_id, d, summ, now(), auth.uid())
  on conflict (id) do nothing
  returning * into r;
  if found then
    return jsonb_build_object('status', 'saved', 'id', r.id, 'summary', r.summary, 'created_at', r.created_at, 'created_by', r.created_by);
  end if;
  select * into r from public.snapshots where id = snapshot_id;   -- another page got there first, a moment ago
  return jsonb_build_object('status', 'exists', 'id', r.id, 'doc', r.doc, 'summary', r.summary, 'created_at', r.created_at, 'created_by', r.created_by);
end $$;

create or replace function public.snapshot_withdraw(snapshot_id text, reason text)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare w public.snapshot_withdrawals; why text := btrim(coalesce(reason, ''));
begin
  if public.app_role() is distinct from 'corpdev' then
    raise exception using errcode = '42501', message = 'Only Corp Dev logins can withdraw snapshots.';
  end if;
  if not exists (select 1 from public.snapshots s where s.id = snapshot_withdraw.snapshot_id) then
    raise exception using errcode = 'DD003', message = 'That snapshot doesn''t exist.';
  end if;
  if length(why) not between 1 and 200 then
    raise exception using errcode = 'DD010', message = 'Say why the snapshot is withdrawn, in 1 to 200 characters.';
  end if;
  insert into public.snapshot_withdrawals (snapshot_id, reason, withdrawn_at, withdrawn_by)
  values (snapshot_withdraw.snapshot_id, why, now(), auth.uid())
  on conflict on constraint snapshot_withdrawals_snapshot_id_key do nothing
  returning * into w;
  if found then
    return jsonb_build_object('status', 'withdrawn', 'id', w.id, 'snapshot_id', w.snapshot_id, 'reason', w.reason, 'withdrawn_at', w.withdrawn_at, 'withdrawn_by', w.withdrawn_by);
  end if;
  select * into w from public.snapshot_withdrawals x where x.snapshot_id = snapshot_withdraw.snapshot_id;
  return jsonb_build_object('status', 'already', 'id', w.id, 'snapshot_id', w.snapshot_id, 'reason', w.reason, 'withdrawn_at', w.withdrawn_at, 'withdrawn_by', w.withdrawn_by);
end $$;

revoke all on function public.snapshot_schedule_set(integer, text, text) from public, anon, service_role;
grant execute on function public.snapshot_schedule_set(integer, text, text) to authenticated;
revoke all on function public.snapshot_due(text) from public, anon, service_role;
grant execute on function public.snapshot_due(text) to authenticated;
revoke all on function public.snapshot_save(text, jsonb) from public, anon, service_role;
grant execute on function public.snapshot_save(text, jsonb) to authenticated;
revoke all on function public.snapshot_withdraw(text, text) from public, anon, service_role;
grant execute on function public.snapshot_withdraw(text, text) to authenticated;

-- Ask the API to read the new functions and tables now (it keeps a list, refreshed on this signal as the commit lands),
-- so a page open at this moment doesn't find them missing for a few seconds. Harmless where nothing is listening.
notify pgrst, 'reload schema';

commit;
