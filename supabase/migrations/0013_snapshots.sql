-- Weekly pipeline snapshots: dated copies of the pipeline that the Insights tab compares week on week, and meeting
-- baselines Corp Dev captures by hand. Run once after 0001 (it needs only app_role()); safe to run again.
--
-- WHAT IT DOES
--   * A new table, public.snapshots: {id, doc, created_at, created_by}. One row per snapshot. doc holds everything
--     needed to reproduce the report later without reading the deals again: the reporting date, time zone, cutoff,
--     capture time, currency and unit, the inclusion rules in force, each deal's values at that moment (name at the
--     time, stage, EV or null, the dates the stalled rule needs) and the totals worked out at capture.
--   * Snapshots never change. No login (Corp Dev included) and not even the service key can update or delete one
--     (no grant, and a trigger refuses it for anyone, the table's owner included). TRUNCATE is refused the same way.
--   * The only way in for a login: public.snapshot_save(snapshot_id, snapshot_doc), Corp Dev only (security
--     definer). It stamps created_at (the database's clock) and created_by (the caller) itself, checks the document's
--     shape and size (at most 1,000,000 bytes as text; only the keys the page writes; a weekly id that matches its
--     cutoff in its time zone), and inserts only when the id is new. Called again with an id that exists (a repeat
--     run for the same week, two pages at once, a retry after a lost answer), it changes nothing and returns the
--     existing row with status "exists". Refusals: 42501 (not Corp Dev), DD010 (shape), DD011 (too big).
--   * Who reads: every login with a profile (the CEO already reads every deal; a snapshot holds only deal fields the
--     CEO can read and nothing from Alert notes or the alert list). A login with no profile reads none; anonymous
--     visitors get nothing.
--
-- For the owner: the README's go-live checklist (section 5e) has one query that checks 0010 to 0013 together and can
-- be pasted as it is. The query below is for this file alone, for someone reading the file: remove the two dashes and
-- the spaces at the start of each line, then run it. If it stops with the message relation "public.snapshots" does
-- not exist, this file has not been run (or it stopped with an error, which changes nothing).
-- HOW TO CHECK IT WORKED (SQL editor). Expect one row, every column true:
--   select to_regclass('public.snapshots') is not null as snapshots_table,
--          to_regprocedure('public.snapshot_save(text,jsonb)') is not null as save_fn,
--          not has_table_privilege('authenticated', 'public.snapshots', 'insert,update,delete,truncate') as logins_read_only,
--          not has_table_privilege('anon', 'public.snapshots', 'select') as anon_nothing,
--          (select relrowsecurity from pg_class where oid = 'public.snapshots'::regclass) as rls_on;
--
-- HOW TO ROLL IT BACK (SQL editor)
-- What is lost: THIS REMOVES EVERY SNAPSHOT (each week's saved pipeline and every meeting baseline), and the reports
-- built from them. Take a backup first (README section 10, npm run backup): the backup holds them, and a restore puts
-- them back once this file has been run again. The settings row "snapshots" (the weekly cutoff) is left; it is
-- harmless without the table. Nothing else changes.
-- How: copy the lines from ROLLBACK BEGIN to ROLLBACK END below (those two lines included or not, and nothing above
-- or below them: the short lines of symbols just outside turn the block into a note, and with them it runs without
-- an error and changes nothing), paste them into an empty query in the SQL editor and run it. It is wrapped in begin
-- and commit, so it applies whole or not at all. It worked when the editor shows no error; the check above then stops
-- with the message relation "public.snapshots" does not exist.
/*
-- ROLLBACK BEGIN
begin;
drop function if exists public.snapshot_save(text, jsonb);
drop table if exists public.snapshots;
drop function if exists public.snapshots_immutable();
notify pgrst, 'reload schema';
commit;
-- ROLLBACK END
*/
--
-- WHAT HAPPENS IF IT IS NOT RUN: nothing else changes. The Insights tab tells Corp Dev that weekly snapshots need
-- this migration, the CEO sees no trace of the feature, and nothing is captured.

-- One transaction: the whole file applies, or none of it does (with the commit at the end).
begin;

create table if not exists public.snapshots (
  id         text primary key check (id ~ '^(wk-[0-9]{4}-[0-9]{2}-[0-9]{2}|bl-[a-z0-9]{8,40})$'),
  doc        jsonb not null check (jsonb_typeof(doc) = 'object'),
  created_at timestamptz not null default now(),
  created_by uuid
);
alter table public.snapshots enable row level security;

drop policy if exists "read: any login" on public.snapshots;
create policy "read: any login" on public.snapshots
  for select to authenticated using (public.app_role() is not null);
-- No insert, update or delete policies: logins write only through snapshot_save().

-- Supabase grants everything on a new table to anon, authenticated and service_role: take it all back, then give
-- logins reading and the service key reading (backups) and inserting (a restore puts missing snapshots back).
revoke all on public.snapshots from public, anon, authenticated, service_role;
grant select on public.snapshots to authenticated;
grant select, insert on public.snapshots to service_role;

-- Immutable for everyone, the table's owner included (grants don't bind the owner; this does).
create or replace function public.snapshots_immutable()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  raise exception using errcode = '42501', message = 'Snapshots can''t be changed or removed.';
end $$;
revoke all on function public.snapshots_immutable() from public, anon, authenticated;
drop trigger if exists snapshots_no_change on public.snapshots;
create trigger snapshots_no_change before update or delete on public.snapshots
  for each row execute function public.snapshots_immutable();
drop trigger if exists snapshots_no_truncate on public.snapshots;
create trigger snapshots_no_truncate before truncate on public.snapshots
  for each statement execute function public.snapshots_immutable();

create or replace function public.snapshot_save(snapshot_id text, snapshot_doc jsonb)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  r public.snapshots;
  d jsonb := snapshot_doc;
  kind text;
  cutoff timestamptz;
  captured timestamptz;
  bad text;
begin
  if public.app_role() is distinct from 'corpdev' then
    raise exception using errcode = '42501', message = 'Only Corp Dev logins can save snapshots.';
  end if;
  if snapshot_id is null or snapshot_id !~ '^(wk-[0-9]{4}-[0-9]{2}-[0-9]{2}|bl-[a-z0-9]{8,40})$' then
    raise exception using errcode = 'DD010', message = 'That snapshot id isn''t one the page makes.';
  end if;
  if d is null or jsonb_typeof(d) <> 'object' then
    raise exception using errcode = 'DD010', message = 'A snapshot must be a JSON object.';
  end if;
  if octet_length(d::text) > 1000000 then
    raise exception using errcode = 'DD011', message = 'This snapshot is too big to save (over 1,000,000 bytes).';
  end if;
  -- Only the keys the page writes: nothing else can ride along in a row every login reads.
  select string_agg(k, ', ') into bad from jsonb_object_keys(d) k
   where k not in ('v', 'kind', 'label', 'reportDate', 'tz', 'cutoff', 'capturedAt', 'capturedByName', 'currency', 'unit', 'rules', 'deals', 'totals');
  if bad is not null then
    raise exception using errcode = 'DD010', message = 'A snapshot can''t hold ' || bad || '.';
  end if;
  kind := d->>'kind';
  if d->'v' is distinct from '1'::jsonb or kind is null or kind not in ('weekly', 'manual')
     or (kind = 'weekly') <> (snapshot_id like 'wk-%')
     or jsonb_typeof(d->'tz') is distinct from 'string' or jsonb_typeof(d->'capturedAt') is distinct from 'string'
     or jsonb_typeof(d->'reportDate') is distinct from 'string'
     or d->'currency' is distinct from '"USD"'::jsonb or d->'unit' is distinct from '"$M"'::jsonb
     or jsonb_typeof(d->'rules') is distinct from 'object' or jsonb_typeof(d->'totals') is distinct from 'object'
     or jsonb_typeof(d->'deals') is distinct from 'array' then
    raise exception using errcode = 'DD010', message = 'This snapshot is missing something it needs (version, kind, time zone, dates, currency, rules, deals or totals).';
  end if;
  if jsonb_array_length(d->'deals') > 5000 then
    raise exception using errcode = 'DD011', message = 'This snapshot has more than 5,000 deals.';
  end if;
  if exists (select 1 from jsonb_array_elements(d->'deals') e
              where jsonb_typeof(e) <> 'object' or jsonb_typeof(e->'id') is distinct from 'string'
                 or (e ? 'ev' and jsonb_typeof(e->'ev') not in ('number', 'null'))
                 or exists (select 1 from jsonb_object_keys(e) k where k not in ('id', 'name', 'stage', 'track', 'ev', 'deadReason',
                            'outcomeDate', 'stageSince', 'createdAt', 'lastActivityAt', 'decisions'))) then
    raise exception using errcode = 'DD010', message = 'A deal in this snapshot isn''t in the shape the page writes.';
  end if;
  begin
    perform now() at time zone (d->>'tz');
    captured := (d->>'capturedAt')::timestamptz;
    cutoff := case when kind = 'weekly' then (d->>'cutoff')::timestamptz end;
  exception when others then
    raise exception using errcode = 'DD010', message = 'This snapshot''s time zone or times can''t be read.';
  end;
  if captured is null or abs(extract(epoch from captured - now())) > 86400 then
    raise exception using errcode = 'DD010', message = 'This snapshot''s capture time is more than a day from the database''s clock. Check the computer''s clock.';
  end if;
  if kind = 'weekly' then
    if cutoff is null or cutoff > now() + interval '1 minute' or captured < cutoff - interval '1 minute'
       or snapshot_id <> 'wk-' || to_char(cutoff at time zone (d->>'tz'), 'YYYY-MM-DD') then
      raise exception using errcode = 'DD010', message = 'A weekly snapshot''s id must be its cutoff''s date, for a cutoff that has passed.';
    end if;
  elsif jsonb_typeof(d->'label') is distinct from 'string' or length(btrim(d->>'label')) not between 1 and 80 then
    raise exception using errcode = 'DD010', message = 'A baseline needs a label of 1 to 80 characters.';
  end if;

  insert into public.snapshots (id, doc, created_at, created_by)
  values (snapshot_id, d, now(), auth.uid())
  on conflict (id) do nothing
  returning * into r;
  if found then
    return jsonb_build_object('status', 'saved', 'id', r.id, 'created_at', r.created_at, 'created_by', r.created_by);
  end if;
  -- Already there (a repeat run for the same week, or another page got there first): unchanged, and said.
  select * into r from public.snapshots where id = snapshot_id;
  return jsonb_build_object('status', 'exists', 'id', r.id, 'doc', r.doc, 'created_at', r.created_at, 'created_by', r.created_by);
end $$;
revoke all on function public.snapshot_save(text, jsonb) from public, anon;
grant execute on function public.snapshot_save(text, jsonb) to authenticated;

-- Ask the API to read the new function and table now (it keeps a list, refreshed on this signal as the commit lands),
-- so a page open at this moment doesn't find them missing for a few seconds. Harmless where nothing is listening.
notify pgrst, 'reload schema';

commit;
