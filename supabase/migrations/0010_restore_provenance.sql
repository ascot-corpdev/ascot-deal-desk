-- ============================================================================================================
-- 0010: restores keep where things came from. Run after 0001 to 0008 (and 0009, if you use it); it needs the change
-- history (0003). 0012 (the trash) needs this file and refuses to run without it. Safe to run again.
--
-- WHAT IT DOES
-- Lets `npm run restore`, recovering a backup into a REPLACEMENT project, bring back two things it can't today:
--   1. each record's original "last saved" time and person (updated_at / updated_by), with the person mapped to
--      this project's login (someone with no login here becomes empty; the name stored in the record stays);
--   2. the change history from the backup file, each row with its original time and (mapped) person, marked as
--      restored: history.restored_from (which restore), restored_source (the project it was first recorded in) and
--      restored_id (its row number there). A row written by the database's own trigger has all three empty, so the
--      two can always be told apart, and the same history row can never be brought back twice.
-- Each restore is recorded once in a new table, restore_runs (who ran it, when, which backup, which mode, what it
-- wrote, whether it finished). Every login can read it; nobody can change it, the service key included.
--
-- HOW (the exception, and why it is this narrow)
-- Four functions, callable by the service key only (service_role): restore_begin, restore_rows, restore_history,
-- restore_finish. restore_rows and restore_history mark their own transaction as a restore by writing its id in
-- deal_desk_private.restoring, a table in a schema no login, anon or the service key can use, and delete the mark
-- before they return. stamp_update() and log_change() keep the original stamps and log nothing only when the
-- current transaction has that mark, and only for an INSERT (a record that wasn't there): a record that already
-- exists is stamped "now" and logged exactly as before, so updated_at never moves backwards on an existing row.
-- There is no setting anyone can set, no flag in a request, and no column a crafted insert can fill to get the
-- same effect: another transaction can't see the mark (it exists only inside the restore's own transaction), and
-- history rows marked as restored are refused unless written by restore_history.
-- In-place restores (the same project) don't use this: they stamp and log as before (see README, section 10).
--
-- HOW TO CHECK IT WORKED (SQL editor)
-- For the owner: the README's go-live checklist (section 5f) has one query that checks 0010 to 0013 together and can
-- be pasted as it is. The query below is the same test for this file alone, for someone reading the file: remove the
-- two dashes and the spaces at the start of each line, then run it. Expect one row, every column true. Before this
-- file is run every column says false (it never stops with an error); after 0012 it still says true.
--   select to_regclass('public.restore_runs') is not null as restore_runs_table,
--          to_regclass('deal_desk_private.restoring') is not null as restore_mark_table,
--          exists (select 1 from pg_attribute where attrelid = to_regclass('public.history')
--                  and attname = 'restored_from' and not attisdropped) as history_marks,
--          (select count(*) from pg_proc where prosecdef and oid in (
--             to_regprocedure('public.restore_begin(uuid,jsonb)'), to_regprocedure('public.restore_rows(uuid,text,jsonb)'),
--             to_regprocedure('public.restore_history(uuid,text,jsonb)'), to_regprocedure('public.restore_finish(uuid,jsonb)'))) = 4 as four_restore_functions,
--          coalesce(has_function_privilege('service_role', to_regprocedure('public.restore_rows(uuid,text,jsonb)'), 'execute'), false) as service_key_can_restore,
--          not coalesce(has_function_privilege('authenticated', to_regprocedure('public.restore_rows(uuid,text,jsonb)'), 'execute'), true)
--            and not coalesce(has_function_privilege('anon', to_regprocedure('public.restore_rows(uuid,text,jsonb)'), 'execute'), true) as logins_cannot_restore;
-- Safe to run twice. Keeps every existing row; adds three empty columns to history.
--
-- HOW TO ROLL IT BACK (SQL editor)
-- Only before 0012, or after rolling 0012 back first: the first check below refuses while 0012's trash is there,
-- since 0012 builds on these functions. It returns the functions and triggers to exactly what 0001 and 0003 made
-- (tests/db/restore_provenance.test.mjs runs it and compares). Nothing is lost: restored records and restored history
-- rows stay as they are, and so do their marks (the three history columns and restore_runs), so you can still tell
-- which rows came from a file; with the guard gone, the service key could then write such marks directly, so keep the
-- key safe.
-- AFTER THIS ROLLBACK `npm run restore` still works: it finds this file's functions gone (the restore_runs table stays)
-- and records each restore in settings row restore_log, as before this file; a restore into a replacement project then
-- doesn't keep the history or the original stamps until this file is run again. (A restore script from before
-- December 2026 stopped at its first step here: use the current one.)
-- How: copy the lines from ROLLBACK BEGIN to ROLLBACK END below (those two lines included or not, and nothing above
-- or below them: the short lines of symbols just outside turn the block into a note, and with them it runs without
-- an error and changes nothing), paste them into an empty query in the SQL editor and run it. It is wrapped in begin
-- and commit, so it applies whole or not at all.
-- It worked when the editor shows no error and the check above says false for restore_mark_table and
-- four_restore_functions (restore_runs_table and history_marks stay true: those are the marks).
/*
-- ROLLBACK BEGIN
begin;
do $guard$ begin if to_regclass('public.archives') is not null then
  raise exception 'Roll back 0012_archive.sql first: it builds on the functions this would replace.'; end if; end $guard$;
drop function if exists public.restore_begin(uuid, jsonb), public.restore_finish(uuid, jsonb),
  public.restore_rows(uuid, text, jsonb), public.restore_history(uuid, text, jsonb);
drop trigger if exists history_restored_guard on public.history;
drop function if exists public.history_restored_guard();
create or replace function public.stamp_update()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;
create or replace function public.log_change()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  d jsonb := '{}'::jsonb;
  k text;
begin
  if tg_op = 'INSERT' then
    insert into public.history (tbl, record_id, op, changes, changed_by)
    values (tg_table_name, new.id, 'insert', jsonb_build_object('doc', new.doc), auth.uid());
  elsif tg_op = 'DELETE' then
    insert into public.history (tbl, record_id, op, changes, changed_by)
    values (tg_table_name, old.id, 'delete', jsonb_build_object('doc', old.doc), auth.uid());
  else
    for k in select jsonb_object_keys(coalesce(old.doc, '{}'::jsonb) || coalesce(new.doc, '{}'::jsonb)) loop
      -- bookkeeping fields, not edits
      continue when k in ('updatedAt', 'updatedBy', 'updatedByName', 'stageSince');
      if (old.doc -> k) is distinct from (new.doc -> k) then
        d := d || jsonb_build_object(k, jsonb_build_object('from', old.doc -> k, 'to', new.doc -> k));
      end if;
    end loop;
    if d <> '{}'::jsonb then
      insert into public.history (tbl, record_id, op, changes, changed_by)
      values (tg_table_name, new.id, 'update', d, auth.uid());
    end if;
  end if;
  return null;
end $$;
drop schema if exists deal_desk_private cascade;
commit;
-- ROLLBACK END
*/
-- Not recommended (after the block above; removes the marks as well, so restored history rows look like ones the
-- trigger wrote, and `npm run restore` works again as it did before this file): the two statements between NOT
-- RECOMMENDED BEGIN and NOT RECOMMENDED END, copied and run the same way.
/*
-- NOT RECOMMENDED BEGIN
alter table public.history drop constraint history_restored_check,
  drop column restored_from, drop column restored_source, drop column restored_id;
drop table public.restore_runs;
-- NOT RECOMMENDED END
*/
-- ============================================================================================================

-- One transaction: the whole file applies, or none of it does (with the commit at the end).
begin;

-- ---------- the record of each restore ----------
create table if not exists public.restore_runs (
  id              uuid primary key,
  started_at      timestamptz not null default now(),
  finished_at     timestamptz,
  status          text not null default 'started' check (status in ('started', 'finished')),
  mode            text not null check (mode in ('replacement', 'in-place', 'mixed')),
  operator        text not null default '' check (length(operator) <= 80),
  backup_file     text not null default '' check (length(backup_file) <= 200),
  backup_taken_at timestamptz,
  source          text not null default '' check (length(source) <= 200),
  result          jsonb not null default '{}'::jsonb check (jsonb_typeof(result) = 'object' and pg_column_size(result) < 16384)
);
alter table public.restore_runs enable row level security;
drop policy if exists "read: any login" on public.restore_runs;
create policy "read: any login" on public.restore_runs
  for select to authenticated using (public.app_role() is not null);
-- Read only for everyone: written by the functions below (as their owner), never directly, the service key included.
revoke all on public.restore_runs from anon, authenticated, service_role;
grant select on public.restore_runs to authenticated, service_role;

-- ---------- restored history rows are marked ----------
alter table public.history add column if not exists restored_from   uuid references public.restore_runs (id);
alter table public.history add column if not exists restored_source text;
alter table public.history add column if not exists restored_id     bigint;
alter table public.history drop constraint if exists history_restored_check;
alter table public.history add constraint history_restored_check
  check ((restored_from is null and restored_source is null and restored_id is null)
      or (restored_from is not null and restored_source is not null and restored_id is not null));
create unique index if not exists history_restored_once on public.history (restored_source, restored_id) where restored_source is not null;

-- ---------- the mark a restore's transaction carries (no login, anon or service key can see or write it) ----------
create schema if not exists deal_desk_private;
revoke all on schema deal_desk_private from public, anon, authenticated, service_role;
create table if not exists deal_desk_private.restoring (
  txid bigint primary key,
  run  uuid not null
);
revoke all on deal_desk_private.restoring from public, anon, authenticated, service_role;

-- ---------- the two triggers honour the mark, for inserts only ----------
-- security definer so they can read the mark (as their owner); auth.uid() still reads the request's own login.
-- Each replaces only a version from before this file (one that doesn't read the mark), so running this file again on
-- its own after a later migration that builds on these functions (0012) leaves that later version in place.
do $do$ begin
if coalesce((select position('deal_desk_private.restoring' in prosrc) from pg_proc where oid = to_regprocedure('public.stamp_update()')), 0) = 0 then
create or replace function public.stamp_update()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' and exists (select 1 from deal_desk_private.restoring r where r.txid = txid_current()) then
    new.updated_at := coalesce(new.updated_at, now());   -- a restore into a replacement project: the original stamps
    return new;
  end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;
end if;
if coalesce((select position('deal_desk_private.restoring' in prosrc) from pg_proc where oid = to_regprocedure('public.log_change()')), 0) = 0 then

create or replace function public.log_change()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  d jsonb := '{}'::jsonb;
  k text;
begin
  -- A record a restore brings back is described by the history restored with it (restore_history), not logged
  -- again as created now.
  if tg_op = 'INSERT' and exists (select 1 from deal_desk_private.restoring r where r.txid = txid_current()) then
    return null;
  end if;
  if tg_op = 'INSERT' then
    insert into public.history (tbl, record_id, op, changes, changed_by)
    values (tg_table_name, new.id, 'insert', jsonb_build_object('doc', new.doc), auth.uid());
  elsif tg_op = 'DELETE' then
    insert into public.history (tbl, record_id, op, changes, changed_by)
    values (tg_table_name, old.id, 'delete', jsonb_build_object('doc', old.doc), auth.uid());
  else
    for k in select jsonb_object_keys(coalesce(old.doc, '{}'::jsonb) || coalesce(new.doc, '{}'::jsonb)) loop
      continue when k in ('updatedAt', 'updatedBy', 'updatedByName', 'stageSince');
      if (old.doc -> k) is distinct from (new.doc -> k) then
        d := d || jsonb_build_object(k, jsonb_build_object('from', old.doc -> k, 'to', new.doc -> k));
      end if;
    end loop;
    if d <> '{}'::jsonb then
      insert into public.history (tbl, record_id, op, changes, changed_by)
      values (tg_table_name, new.id, 'update', d, auth.uid());
    end if;
  end if;
  return null;
end $$;
end if;
end $do$;

-- History rows marked as restored come only from restore_history, and a mark is never changed afterwards.
do $do$ begin
if to_regprocedure('public.history_restored_guard()') is null then   -- created once; a later migration replaces it
create or replace function public.history_restored_guard()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and (new.restored_from, new.restored_source, new.restored_id) is distinct from (old.restored_from, old.restored_source, old.restored_id) then
    raise exception 'a history row''s restore marks can''t be changed' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' and new.restored_from is not null
     and not exists (select 1 from deal_desk_private.restoring r where r.txid = txid_current() and r.run = new.restored_from) then
    raise exception 'restored history rows are written by restore_history only' using errcode = '42501';
  end if;
  return new;
end $$;
end if;
end $do$;
revoke all on function public.history_restored_guard() from public, anon, authenticated, service_role;
drop trigger if exists history_restored_guard on public.history;
create trigger history_restored_guard before insert or update on public.history
  for each row execute function public.history_restored_guard();

-- ---------- the four functions (service key only) ----------
create or replace function public.restore_begin(p_run uuid, p_info jsonb)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  insert into public.restore_runs (id, mode, operator, backup_file, backup_taken_at, source)
  values (p_run, p_info->>'mode', left(coalesce(p_info->>'operator', ''), 80), left(coalesce(p_info->>'file', ''), 200),
          nullif(p_info->>'backupTakenAt', '')::timestamptz, left(coalesce(p_info->>'from', ''), 200))
  on conflict (id) do nothing;
end $$;

create or replace function public.restore_finish(p_run uuid, p_result jsonb)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  update public.restore_runs set status = 'finished', finished_at = now(), result = coalesce(p_result, '{}'::jsonb)
  where id = p_run and status = 'started';
  if not found then raise exception 'no started restore %', p_run using errcode = 'P0002'; end if;
end $$;

-- Writes records that are NOT already here with their original stamps; records already here are updated and
-- stamped now, as any other write. p_rows: [{id, doc, created_at, updated_at, updated_by}], updated_by a login here
-- or null. One table per call, all rows or none.
create or replace function public.restore_rows(p_run uuid, p_table text, p_rows jsonb)
returns integer
language plpgsql security definer
set search_path = public
as $$
declare n integer;
begin
  if p_table not in ('deals', 'bankers', 'notes', 'settings') then
    raise exception 'restore_rows: % is not a table a restore writes', p_table using errcode = '22023';
  end if;
  if not exists (select 1 from public.restore_runs where id = p_run and status = 'started' and mode = 'replacement') then
    raise exception 'restore_rows: no started replacement restore %', p_run using errcode = 'P0002';
  end if;
  if exists (select 1 from jsonb_to_recordset(p_rows) as r(updated_by uuid)
             where r.updated_by is not null and not exists (select 1 from auth.users u where u.id = r.updated_by)) then
    raise exception 'restore_rows: updated_by must be a login in this project, or empty' using errcode = '23503';
  end if;
  insert into deal_desk_private.restoring (txid, run) values (txid_current(), p_run) on conflict (txid) do update set run = excluded.run;
  execute format(
    'insert into public.%I (id, doc, created_at, updated_at, updated_by)
       select r.id, r.doc, coalesce(r.created_at, now()), r.updated_at, r.updated_by
       from jsonb_to_recordset($1) as r(id text, doc jsonb, created_at timestamptz, updated_at timestamptz, updated_by uuid)
     on conflict (id) do update set doc = excluded.doc, created_at = excluded.created_at', p_table)
  using p_rows;
  get diagnostics n = row_count;
  delete from deal_desk_private.restoring where txid = txid_current();
  return n;
end $$;

-- Brings back history rows from a backup, once each: [{tbl, record_id, op, changes, changed_at, changed_by,
-- source_id}], marked as restored by p_run, first recorded in project p_source (or, for a row that was itself
-- restored before, in its own restored_source). Returns how many were added (rows already here are skipped).
create or replace function public.restore_history(p_run uuid, p_source text, p_rows jsonb)
returns integer
language plpgsql security definer
set search_path = public
as $$
declare n integer;
begin
  if coalesce(p_source, '') = '' then raise exception 'restore_history: the source project is needed' using errcode = '22023'; end if;
  if not exists (select 1 from public.restore_runs where id = p_run and status = 'started' and mode = 'replacement') then
    raise exception 'restore_history: no started replacement restore %', p_run using errcode = 'P0002';
  end if;
  if exists (select 1 from jsonb_to_recordset(p_rows) as r(changed_by uuid)
             where r.changed_by is not null and not exists (select 1 from auth.users u where u.id = r.changed_by)) then
    raise exception 'restore_history: changed_by must be a login in this project, or empty' using errcode = '23503';
  end if;
  insert into deal_desk_private.restoring (txid, run) values (txid_current(), p_run) on conflict (txid) do update set run = excluded.run;
  insert into public.history (tbl, record_id, op, changes, changed_at, changed_by, restored_from, restored_source, restored_id)
    select r.tbl, r.record_id, r.op, coalesce(r.changes, '{}'::jsonb), r.changed_at, r.changed_by, p_run, coalesce(nullif(r.restored_source, ''), p_source), r.source_id
    from jsonb_to_recordset(p_rows) as r(tbl text, record_id text, op text, changes jsonb, changed_at timestamptz, changed_by uuid, restored_source text, source_id bigint)
  on conflict (restored_source, restored_id) where restored_source is not null do nothing;
  get diagnostics n = row_count;
  delete from deal_desk_private.restoring where txid = txid_current();
  return n;
end $$;

-- Supabase grants every new function in public to anon and authenticated: take that back, for each one.
revoke all on function public.restore_begin(uuid, jsonb), public.restore_finish(uuid, jsonb),
  public.restore_rows(uuid, text, jsonb), public.restore_history(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.restore_begin(uuid, jsonb), public.restore_finish(uuid, jsonb),
  public.restore_rows(uuid, text, jsonb), public.restore_history(uuid, text, jsonb) to service_role;

-- Ask the API to read the new functions and tables now (it keeps a list, refreshed on this signal as the commit lands),
-- so a page open at this moment doesn't find them missing for a few seconds. Harmless where nothing is listening.
notify pgrst, 'reload schema';

commit;
