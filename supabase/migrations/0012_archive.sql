-- The trash: deals and bankers are moved to the trash instead of being deleted, in one transaction each, and can be
-- put back exactly as they were. Run once after 0001 to 0009 (and 0010 / 0011 if you have them); safe to run again.
--
-- WHAT IT DOES
--   * "Move to trash" on a deal moves, in one transaction: the deal, EVERY note attached to it (found here in the
--     database, never from a list the browser sends: questions and answers, alert records, ordinary notes) and its
--     change history. "Move to trash" on a banker moves the banker, the banker's notes and history. Linked deals are
--     not touched: they keep the banker's id in bankerIds, so a restore puts the link back exactly and nothing has to
--     be merged. Each move writes one trash entry (public.archives): who, when, what kind, the record's name at the
--     time, and counts of what went with it.
--   * Restore puts the record and everything that went with it back, byte for byte (the documents, created_at,
--     updated_at, updated_by and the history rows with their own ids), and adds two history lines: "moved to the trash"
--     (op 'archive', by who moved it, when) and "restored" (op 'restore'). Restoring twice changes nothing the second
--     time and says so.
--   * Nothing is ever removed from the database by this feature. Deleting from the trash for good is NOT built: it
--     waits for a retention decision by the owner.
--
-- WHERE THE TRASH LIVES, AND WHY: separate tables (public.archived_deals, archived_bankers, archived_notes,
--   archived_history), not a marker column on the live rows. The page, an old cached copy of the page, the Cloudflare
--   Worker before it is redeployed, and the weekly digest function (which reads with the service role, so row-level
--   security does not apply to it) all read public.deals, bankers, notes and history directly and in many places. A
--   row that has left those tables is absent for every one of them with no change on their side and no policy to get
--   right in every read; a marker column would need every reader, old and new, to filter on it, and the digest's
--   service role would still see marked rows. So the owner can run this migration first and redeploy later.
--
-- WHO CAN DO WHAT
--   * archive_deal(deal_id, expected_updated_at), archive_banker(banker_id, expected_updated_at), restore_archive(entry_id)
--     are the only ways in or out (security definer, callable through Supabase RPC). Each checks app_role() is
--     'corpdev'. The CEO, a login with no profile and anonymous callers are refused (42501).
--   * The trash entries (public.archives) are readable by Corp Dev only. The archived rows themselves are readable by
--     no login at all (only these functions and the service role, as used by the backup script). The CEO never sees
--     the trash or anything in it, through any route.
--   * Refusals come back with their own codes, so the page can say what happened:
--       DD001  someone saved the record after the caller opened it (expected_updated_at differs): nothing moved
--       DD002  the record is already in the trash
--       DD003  no such record (or no such trash entry)
--       DD004  restore refused: a record with one of the same ids is in the tracker; nothing changed
--       DD005  a note added to a deal or banker that is in the trash
--       DD006  a record written with an id that is in the trash (restore it instead)
--   * A delete of a deal or banker by a Corp Dev login (an old copy of the page that still deletes) now moves it to the
--     trash instead, with everything attached (the trash entry says it came from a delete). Deletes by the service role
--     (the restore script's --remove-extra) are real deletes, as before. Notes deleted one at a time are unchanged.
--   * updated_at on restore: kept as it was when the record was moved. updated_at is the record's version for the
--     page's compare-and-set saves; nobody can change a record while it is in the trash, so the restored row is exactly
--     the version anyone saw before, and a save or a trash confirmation made against that version is still correct.
--
-- BEFORE YOU RUN IT: take a backup (README section 10: npm run backup).
--
-- HOW TO CHECK IT WORKED (SQL editor):
--   select to_regclass('public.archives') is not null as trash_table,
--          to_regprocedure('public.archive_deal(text,timestamptz)') is not null as archive_fn,
--          to_regprocedure('public.restore_archive(text)') is not null as restore_fn,
--          (select count(*) from public.archives where restored_at is null) as in_trash;
--   Expect: true, true, true, 0 (until someone moves something to the trash).
--
-- HOW TO ROLL IT BACK (SQL editor, as one script). Records in the trash at that moment are put back into the tracker
-- first (there would be nowhere else for them); if one can't be put back cleanly, the whole rollback stops and changes
-- nothing, with the reason. History lines "moved to the trash" / "restored" stay, as ordinary 'update' lines
-- ("In the trash: no -> yes"). Then everything this file added is removed and the 0001 / 0003 functions put back.
/*
do $rb$ declare e record; begin
  for e in select id from public.archives where restored_at is null order by archived_at loop
    perform public.trash_restore(e.id, null);
  end loop;
end $rb$;
drop trigger if exists trash_deals on public.deals;
drop trigger if exists trash_bankers on public.bankers;
drop trigger if exists trash_ids_deals on public.deals;
drop trigger if exists trash_ids_bankers on public.bankers;
drop trigger if exists trash_ids_notes on public.notes;
drop function if exists public.archive_deal(text, timestamptz);
drop function if exists public.archive_banker(text, timestamptz);
drop function if exists public.restore_archive(text);
drop function if exists public.trash_archive(text, text, timestamptz, uuid, text);
drop function if exists public.trash_restore(text, uuid);
drop function if exists public.trash_on_delete();
drop function if exists public.trash_ids();
do $rb$ begin execute 'alter publication supabase_realtime drop table public.archives'; exception when others then null; end $rb$;
drop table if exists public.archived_history, public.archived_notes, public.archived_deals, public.archived_bankers, public.archives;
drop index if exists public.notes_deal_id;
drop index if exists public.notes_banker_id;
update public.history set op = 'update' where op in ('archive', 'restore');
alter table public.history drop constraint if exists history_op_check;
alter table public.history add constraint history_op_check check (op in ('insert', 'update', 'delete'));
-- the two functions exactly as 0001 and 0003 wrote them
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
revoke all on function public.log_change() from public;
*/
-- WHAT THE PAGE DOES BEFORE THIS IS RUN: it notices the functions are missing and keeps "Delete" (permanent), with its
-- confirmation saying it can't be undone until this file is run; it deletes the notes first and the record last, finds
-- the notes in the database, and checks nobody saved the record since it was opened.

-- ---------- where trashed records live ----------
create table if not exists public.archives (
  id          text primary key check (length(id) between 1 and 64),
  kind        text not null check (kind in ('deal', 'banker')),
  record_id   text not null,
  name        text not null default '',          -- the codename or banker's name at the time
  subtitle    text not null default '',          -- the deal's target, the banker's firm (for searching the trash)
  archived_at timestamptz not null default now(),
  archived_by uuid,
  via         text not null default 'trash' check (via in ('trash', 'delete')),
  counts      jsonb not null default '{}'::jsonb, -- what went with it
  links       jsonb not null default '{}'::jsonb, -- banker: {"deals": [ids of deals that linked to it]}
  restored_at timestamptz,
  restored_by uuid,
  restore_note jsonb
);
create index if not exists archives_record on public.archives (record_id);
create index if not exists archives_time on public.archives (archived_at desc);
create unique index if not exists archives_one_open on public.archives (kind, record_id) where restored_at is null;

do $$
declare t text;
begin
  foreach t in array array['archived_deals', 'archived_bankers', 'archived_notes'] loop
    execute format($f$
      create table if not exists public.%1$I (
        id         text primary key,
        doc        jsonb not null,
        created_at timestamptz not null,
        updated_at timestamptz not null,
        updated_by uuid,
        archive_id text not null references public.archives (id)
      );
      create index if not exists %2$I on public.%1$I (archive_id);
      alter table public.%1$I enable row level security;
      revoke all on public.%1$I from anon, authenticated;
    $f$, t, t || '_archive');
  end loop;
end $$;
-- No policies on the archived rows: no login reads or writes them. Only the functions below (and the service role).

create table if not exists public.archived_history (
  id          bigint primary key,                 -- the history row's own id, put back as it was
  tbl         text not null,
  record_id   text not null,
  op          text not null,
  changes     jsonb not null,
  changed_at  timestamptz not null,
  changed_by  uuid,
  archive_id  text not null references public.archives (id)
);
create index if not exists archived_history_archive on public.archived_history (archive_id);
alter table public.archived_history enable row level security;
revoke all on public.archived_history from anon, authenticated;

alter table public.archives enable row level security;
drop policy if exists "archives: corp dev reads" on public.archives;
create policy "archives: corp dev reads" on public.archives
  for select to authenticated using (public.app_role() = 'corpdev');
revoke all on public.archives from anon, authenticated;
grant select on public.archives to authenticated;

-- Finding a deal's or banker's notes in the database (also quicker for the page's own reads).
create index if not exists notes_deal_id on public.notes ((doc->>'dealId'));
create index if not exists notes_banker_id on public.notes ((doc->>'bankerId'));

-- ---------- history: archive and restore are recorded as what they are ----------
alter table public.history drop constraint if exists history_op_check;
alter table public.history add constraint history_op_check check (op in ('insert', 'update', 'delete', 'archive', 'restore'));

-- Stamps as before, except while restore_archive() puts rows back exactly as they were.
create or replace function public.stamp_update()
returns trigger
language plpgsql
as $$
begin
  if coalesce(current_setting('dealdesk.trash', true), '') = 'restore' then return new; end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;

-- As in 0003, plus: a row moved to the trash is not logged as a delete (the move wrote its own "archive" line), and a
-- row put back by restore_archive() is logged as "restore", not as a new insert.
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
    if coalesce(current_setting('dealdesk.trash', true), '') = 'restore' then
      insert into public.history (tbl, record_id, op, changes, changed_by)
      values (tg_table_name, new.id, 'restore', jsonb_build_object('In the trash', jsonb_build_object('from', 'yes', 'to', 'no')), auth.uid());
    else
      insert into public.history (tbl, record_id, op, changes, changed_by)
      values (tg_table_name, new.id, 'insert', jsonb_build_object('doc', new.doc), auth.uid());
    end if;
  elsif tg_op = 'DELETE' then
    if (tg_table_name = 'deals' and exists (select 1 from public.archived_deals a where a.id = old.id))
       or (tg_table_name = 'bankers' and exists (select 1 from public.archived_bankers a where a.id = old.id)) then
      return null;   -- moved to the trash: trash_archive() recorded it
    end if;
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
revoke all on function public.log_change() from public;

-- ---------- moving to the trash (one transaction: the caller's) ----------
-- kind 'deal' | 'banker'. expected: the updated_at the caller saw, or null (a delete from an old page). Returns the
-- trash entry. Not callable by logins: archive_deal() / archive_banker() and the delete trigger call it.
create or replace function public.trash_archive(p_kind text, p_id text, p_expected timestamptz, p_actor uuid, p_via text)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  r record;
  aid text := 'a' || replace(gen_random_uuid()::text, '-', '');
  nm text; sub text; cnt jsonb; lnk jsonb := '{}'::jsonb; nh int; v_at timestamptz := now();
  v_tbl text := case p_kind when 'deal' then 'deals' when 'banker' then 'bankers' end;
  noun text := case p_kind when 'deal' then 'deal' else 'banker' end;
begin
  if v_tbl is null then raise exception 'unknown kind %', p_kind; end if;
  if p_kind = 'deal' then select * into r from public.deals d where d.id = p_id for update;
  else select * into r from public.bankers b where b.id = p_id for update; end if;
  if not found then
    if exists (select 1 from public.archives a where a.kind = p_kind and a.record_id = p_id and a.restored_at is null) then
      raise exception using errcode = 'DD002', message = format('This %s is already in the trash.', noun);
    end if;
    raise exception using errcode = 'DD003', message = format('This %s is no longer in the tracker.', noun);
  end if;
  if p_via = 'trash' and (p_expected is null or r.updated_at is distinct from p_expected) then
    raise exception using errcode = 'DD001', message = format('Someone saved this %s after you opened it, so nothing was moved.', noun),
      detail = json_build_object('updated_at', r.updated_at, 'updated_by', r.updated_by)::text;
  end if;

  if p_kind = 'deal' then
    nm := coalesce(nullif(btrim(r.doc->>'codename'), ''), 'Untitled deal'); sub := coalesce(r.doc->>'target', '');
  else
    nm := coalesce(nullif(btrim(r.doc->>'name'), ''), 'Unnamed banker'); sub := coalesce(r.doc->>'firm', '');
    select jsonb_build_object('deals', coalesce(jsonb_agg(d.id order by d.id), '[]'::jsonb)) into lnk
      from public.deals d where jsonb_typeof(d.doc->'bankerIds') = 'array' and d.doc->'bankerIds' ? p_id;
  end if;
  insert into public.archives (id, kind, record_id, name, subtitle, archived_at, archived_by, via, links)
  values (aid, p_kind, p_id, left(nm, 200), left(sub, 200), v_at, p_actor, p_via, lnk);

  if p_kind = 'deal' then
    insert into public.archived_deals (id, doc, created_at, updated_at, updated_by, archive_id) values (r.id, r.doc, r.created_at, r.updated_at, r.updated_by, aid);
    -- every note on the deal, and any reply to one of them
    with moved as (
      delete from public.notes n
      where n.doc->>'dealId' = p_id
         or n.doc->>'replyTo' in (select q.id from public.notes q where q.doc->>'dealId' = p_id)
      returning n.*)
    insert into public.archived_notes (id, doc, created_at, updated_at, updated_by, archive_id)
    select m.id, m.doc, m.created_at, m.updated_at, m.updated_by, aid from moved m;
  else
    insert into public.archived_bankers (id, doc, created_at, updated_at, updated_by, archive_id) values (r.id, r.doc, r.created_at, r.updated_at, r.updated_by, aid);
    with moved as (delete from public.notes n where n.doc->>'bankerId' = p_id returning n.*)
    insert into public.archived_notes (id, doc, created_at, updated_at, updated_by, archive_id)
    select m.id, m.doc, m.created_at, m.updated_at, m.updated_by, aid from moved m;
  end if;

  -- the record's change history goes with it, ids and all, plus one line for this move
  with moved as (delete from public.history h where h.tbl = v_tbl and h.record_id = p_id returning h.*)
  insert into public.archived_history (id, tbl, record_id, op, changes, changed_at, changed_by, archive_id)
  select m.id, m.tbl, m.record_id, m.op, m.changes, m.changed_at, m.changed_by, aid from moved m;
  get diagnostics nh = row_count;
  insert into public.archived_history (id, tbl, record_id, op, changes, changed_at, changed_by, archive_id)
  values (nextval(pg_get_serial_sequence('public.history', 'id')), v_tbl, p_id, 'archive',
          jsonb_build_object('In the trash', jsonb_build_object('from', 'no', 'to', 'yes')), v_at, p_actor, aid);

  select jsonb_build_object(
      p_kind || 's', 1,
      'notes',     count(*) filter (where coalesce(n.doc->>'kind', '') not in ('Question', 'Answer', 'Alert')),
      'questions', count(*) filter (where n.doc->>'kind' = 'Question' and not (n.doc ? 'replyTo')),
      'qa',        count(*) filter (where n.doc->>'kind' in ('Question', 'Answer')),
      'alerts',    count(*) filter (where n.doc->>'kind' = 'Alert'),
      'allNotes',  count(*),
      'history',   nh,
      'linkedDeals', coalesce(jsonb_array_length(lnk->'deals'), 0))
    into cnt from public.archived_notes n where n.archive_id = aid;
  update public.archives set counts = cnt where id = aid;

  -- the live row last (its delete trigger sees it is in the trash and lets it go)
  if p_via = 'trash' then
    if p_kind = 'deal' then delete from public.deals d where d.id = p_id; else delete from public.bankers b where b.id = p_id; end if;
  end if;
  return jsonb_build_object('archive_id', aid, 'kind', p_kind, 'record_id', p_id, 'name', nm, 'archived_at', v_at, 'counts', cnt, 'links', lnk);
end $$;
revoke all on function public.trash_archive(text, text, timestamptz, uuid, text) from public, anon, authenticated;

create or replace function public.archive_deal(deal_id text, expected_updated_at timestamptz)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
begin
  if public.app_role() is distinct from 'corpdev' then
    raise exception using errcode = '42501', message = 'Only Corp Dev logins can move records to the trash.';
  end if;
  return public.trash_archive('deal', deal_id, expected_updated_at, auth.uid(), 'trash');
end $$;
revoke all on function public.archive_deal(text, timestamptz) from public, anon;
grant execute on function public.archive_deal(text, timestamptz) to authenticated;

create or replace function public.archive_banker(banker_id text, expected_updated_at timestamptz)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
begin
  if public.app_role() is distinct from 'corpdev' then
    raise exception using errcode = '42501', message = 'Only Corp Dev logins can move records to the trash.';
  end if;
  return public.trash_archive('banker', banker_id, expected_updated_at, auth.uid(), 'trash');
end $$;
revoke all on function public.archive_banker(text, timestamptz) from public, anon;
grant execute on function public.archive_banker(text, timestamptz) to authenticated;

-- ---------- restoring (one transaction: the caller's) ----------
create or replace function public.trash_restore(p_entry text, p_actor uuid)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  e record; clash text[]; v_at timestamptz := now(); flags jsonb := '{}'::jsonb; bids jsonb;
begin
  select * into e from public.archives a where a.id = p_entry for update;
  if not found then raise exception using errcode = 'DD003', message = 'That trash entry doesn''t exist.'; end if;
  if e.restored_at is not null then
    return jsonb_build_object('status', 'already_restored', 'archive_id', e.id, 'kind', e.kind, 'record_id', e.record_id, 'name', e.name,
      'restored_at', e.restored_at, 'restored_by', e.restored_by, 'counts', e.counts, 'flags', coalesce(e.restore_note, '{}'::jsonb));
  end if;

  -- Refuse, changing nothing, if any id that would come back is already in use in the tracker.
  select array_agg(x) into clash from (
    select 'deal ' || a.id as x from public.archived_deals a join public.deals l using (id) where a.archive_id = e.id
    union all select 'banker ' || a.id from public.archived_bankers a join public.bankers l using (id) where a.archive_id = e.id
    union all select 'note ' || a.id from public.archived_notes a join public.notes l using (id) where a.archive_id = e.id
    union all select 'history ' || a.id from public.archived_history a join public.history l using (id) where a.archive_id = e.id) c;
  if clash is not null then
    raise exception using errcode = 'DD004',
      message = format('%s can''t be restored: %s already in the tracker with the same id. Nothing was changed.', e.name,
        case when cardinality(clash) = 1 then 'a record is' else cardinality(clash) || ' records are' end),
      detail = array_to_string(clash[1:20], ', ');
  end if;

  perform set_config('dealdesk.trash', 'restore', true);
  -- history first (its own ids), then the records: each record's insert adds the "restored" line after it
  insert into public.history (id, tbl, record_id, op, changes, changed_at, changed_by) overriding system value
  select h.id, h.tbl, h.record_id, h.op, h.changes, h.changed_at, h.changed_by from public.archived_history h where h.archive_id = e.id order by h.id;
  insert into public.bankers (id, doc, created_at, updated_at, updated_by)
  select a.id, a.doc, a.created_at, a.updated_at, a.updated_by from public.archived_bankers a where a.archive_id = e.id;
  insert into public.deals (id, doc, created_at, updated_at, updated_by)
  select a.id, a.doc, a.created_at, a.updated_at, a.updated_by from public.archived_deals a where a.archive_id = e.id;
  insert into public.notes (id, doc, created_at, updated_at, updated_by)
  select a.id, a.doc, a.created_at, a.updated_at, a.updated_by from public.archived_notes a where a.archive_id = e.id;
  perform set_config('dealdesk.trash', '', true);

  delete from public.archived_notes a where a.archive_id = e.id;
  delete from public.archived_deals a where a.archive_id = e.id;
  delete from public.archived_bankers a where a.archive_id = e.id;
  delete from public.archived_history a where a.archive_id = e.id;

  -- Things worth saying that never block a restore.
  if e.kind = 'deal' then
    select coalesce(jsonb_agg(jsonb_build_object('bankerId', a.record_id, 'archiveId', a.id, 'name', a.name) order by a.name), '[]'::jsonb) into bids
      from public.archives a, public.deals d
     where d.id = e.record_id and a.kind = 'banker' and a.restored_at is null
       and jsonb_typeof(d.doc->'bankerIds') = 'array' and d.doc->'bankerIds' ? a.record_id;
    flags := jsonb_build_object('bankersInTrash', bids);
  else
    select jsonb_build_object(
        'dealsInTrash', coalesce(jsonb_agg(jsonb_build_object('dealId', a.record_id, 'archiveId', a.id, 'name', a.name)) filter (where a.id is not null), '[]'::jsonb),
        'dealsUnlinked', coalesce(jsonb_agg(l.v) filter (where a.id is null and d.id is not null and not (jsonb_typeof(d.doc->'bankerIds') = 'array' and d.doc->'bankerIds' ? e.record_id)), '[]'::jsonb))
      into flags
      from jsonb_array_elements_text(coalesce(e.links->'deals', '[]'::jsonb)) l(v)
      left join public.deals d on d.id = l.v
      left join public.archives a on a.kind = 'deal' and a.record_id = l.v and a.restored_at is null;
    flags := coalesce(flags, '{}'::jsonb);
  end if;
  update public.archives set restored_at = v_at, restored_by = p_actor, restore_note = flags where id = e.id;
  return jsonb_build_object('status', 'restored', 'archive_id', e.id, 'kind', e.kind, 'record_id', e.record_id, 'name', e.name,
    'restored_at', v_at, 'restored_by', p_actor, 'counts', e.counts, 'flags', flags);
end $$;
revoke all on function public.trash_restore(text, uuid) from public, anon, authenticated;

create or replace function public.restore_archive(entry_id text)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
begin
  if public.app_role() is distinct from 'corpdev' then
    raise exception using errcode = '42501', message = 'Only Corp Dev logins can restore records from the trash.';
  end if;
  return public.trash_restore(entry_id, auth.uid());
end $$;
revoke all on function public.restore_archive(text) from public, anon;
grant execute on function public.restore_archive(text) to authenticated;

-- ---------- an old copy of the page that still deletes: to the trash instead ----------
create or replace function public.trash_on_delete()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  -- already moved by trash_archive(), or not a Corp Dev login (the service role's deletes stay real deletes)
  if (tg_table_name = 'deals' and exists (select 1 from public.archived_deals a where a.id = old.id))
     or (tg_table_name = 'bankers' and exists (select 1 from public.archived_bankers a where a.id = old.id))
     or public.app_role() is distinct from 'corpdev' then
    return old;
  end if;
  perform public.trash_archive(case tg_table_name when 'deals' then 'deal' else 'banker' end, old.id, null, auth.uid(), 'delete');
  return old;
end $$;
revoke all on function public.trash_on_delete() from public, anon, authenticated;
drop trigger if exists trash_deals on public.deals;
create trigger trash_deals before delete on public.deals for each row execute function public.trash_on_delete();
drop trigger if exists trash_bankers on public.bankers;
create trigger trash_bankers before delete on public.bankers for each row execute function public.trash_on_delete();

-- ---------- nothing new may point into the trash, or reuse a trashed id ----------
create or replace function public.trash_ids()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare parent text;
begin
  if coalesce(current_setting('dealdesk.trash', true), '') = 'restore' then return new; end if;
  if (tg_table_name = 'deals' and exists (select 1 from public.archived_deals a where a.id = new.id))
     or (tg_table_name = 'bankers' and exists (select 1 from public.archived_bankers a where a.id = new.id))
     or (tg_table_name = 'notes' and exists (select 1 from public.archived_notes a where a.id = new.id)) then
    raise exception using errcode = 'DD006', message = 'This record is in the trash. Restore it from the trash instead.';
  end if;
  if tg_table_name = 'notes' then
    -- Wait for a move to the trash already under way (key share on the deal or banker row), then check again.
    parent := new.doc->>'dealId';
    if parent is not null then
      perform 1 from public.deals d where d.id = parent for key share;
      if not found and exists (select 1 from public.archived_deals a where a.id = parent) then
        raise exception using errcode = 'DD005', message = 'This deal is no longer in the tracker, so the note wasn''t added.';
      end if;
    end if;
    parent := new.doc->>'bankerId';
    if parent is not null then
      perform 1 from public.bankers b where b.id = parent for key share;
      if not found and exists (select 1 from public.archived_bankers a where a.id = parent) then
        raise exception using errcode = 'DD005', message = 'This banker is no longer in the tracker, so the note wasn''t added.';
      end if;
    end if;
  end if;
  return new;
end $$;
revoke all on function public.trash_ids() from public, anon, authenticated;
drop trigger if exists trash_ids_deals on public.deals;
create trigger trash_ids_deals before insert on public.deals for each row execute function public.trash_ids();
drop trigger if exists trash_ids_bankers on public.bankers;
create trigger trash_ids_bankers before insert on public.bankers for each row execute function public.trash_ids();
drop trigger if exists trash_ids_notes on public.notes;
create trigger trash_ids_notes before insert on public.notes for each row execute function public.trash_ids();

-- Corp Dev's open pages hear about trash entries as they happen (Realtime respects the policy above).
do $$
begin
  begin execute 'alter publication supabase_realtime add table public.archives'; exception when duplicate_object then null; end;
end $$;
