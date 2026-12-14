-- 0017: fixes to the trash (0012) found by randomised and rehearsal tests after 0010 to 0012 went live. Run after 0012
-- (it refuses to run without it); safe to run again. Nothing changes on screen, except one wording for the CEO below.
--
-- WHAT IT FIXES (each was a test that failed before; tests/db/<name>.test.mjs)
--   * trash_recreate_race: a deal, banker or note written again under its own id (an upsert: "Recreate it", the
--     restore script) while that id was being moved to the trash ended up in the tracker and in the trash at once. A
--     write that names an id now waits for a move or restore of that id under way (a lock on the id itself, which
--     works for an id that doesn't exist yet), then finds it in the trash and is refused (DD006).
--   * trash_phantom_parent: a note written for a deal or banker that didn't exist yet, while that record was created and
--     moved to the trash, stayed in the tracker pointing into the trash. The same lock on the parent's id.
--   * trash_restore_race: two restores at the same moment could leave a note on both a deal and a banker under an
--     entry that was already restored (lost from view), or an entry's counts one short. A restore now locks the
--     entries it may hand notes to, in id order, before handing anything over.
--   * trash_reply_race: a reply could go to the trash with a deal when the note it replies to left the deal at that
--     moment. A move now takes the deal's own notes first, then only replies to notes it actually took.
--   * trash_restore_history: 0010's restore_history() (service key only) wrote history into the tracker for a record in
--     the trash, and could bring the same source row back twice. A trigger on the history now sends such a row to the
--     trash with its record (marked, so it comes back with it), and skips a row already brought back. restore_history()
--     itself is unchanged, so running 0010 again can't undo this.
--   * trash_ceo_dd006: the CEO, or a login with no profile, writing under an id in the trash was told so ("This record
--     is in the trash"), so the trash could be probed id by id. Only Corp Dev, the service key and the owner are told
--     now; for anyone else a deal or banker is refused as any other id is, and a note "can't be saved".
--   * trash_unlinked_flag: restoring a banker now also reports a deal whose bankerIds field was removed altogether.
--   Functions replaced (from 0012's text, with the changes marked "0017" in them): trash_archive(), trash_restore(),
--   trash_ids(). Added: history_restore_trash() and its trigger. Nothing else, and no data, is changed.
--
-- RUN IT: after the page is published (any time after 0012; it doesn't need a quiet moment, see below). Paste the
-- whole file into the SQL editor and run it, as for 0010 to 0013 (README section 5f). Run 0017 again after running
-- 0012 again on its own: 0012 puts back its own versions of the three functions.
-- IF IT TIMES OUT: it waits at most two seconds for each table it changes (lock_timeout). If a save or page load holds
-- one at that moment, the editor shows "canceling statement due to lock timeout": nothing was changed, and running the
-- file again a few seconds later is all there is to do. Nobody's save or page load fails because of it.
-- IF IT IS NOT RUN: everything works as after 0012; the rare races above stay possible.
--
-- HOW TO CHECK IT WORKED (SQL editor). For the owner: the README's go-live checklist (section 5f) has one query that
-- checks 0010 to 0013 and this file together (row 5). The query below is for this file alone:
--   select coalesce((select prosrc like '%pg_advisory_xact_lock%' from pg_proc where oid = to_regprocedure('public.trash_archive(text,text,timestamptz,uuid,text)')), false)
--      and exists (select 1 from pg_trigger where tgname = 'history_restore_trash') as trash_fixes;
--   Expect: true.
--
-- HOW TO ROLL IT BACK (SQL editor)
-- What it does: puts trash_archive(), trash_restore() and trash_ids() back exactly as 0012 made them and removes the
-- history trigger. What is lost: nothing; the races above become possible again.
-- How: copy the lines from ROLLBACK BEGIN to ROLLBACK END below (those two lines included or not, and nothing above
-- or below them: the short lines of symbols just outside turn the block into a note, and with them it runs without
-- an error and changes nothing), paste them into an empty query in the SQL editor and run it. It is wrapped in begin
-- and commit, so it applies whole or not at all. It worked when the editor shows no error; the check above then says
-- false.
/*
-- ROLLBACK BEGIN
begin;
set local lock_timeout = '2s';
drop trigger if exists history_restore_trash on public.history;
drop function if exists public.history_restore_trash();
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
  insert into public.archived_history (id, tbl, record_id, op, changes, changed_at, changed_by, archive_id, restored_from, restored_source, restored_id)
  select m.id, m.tbl, m.record_id, m.op, m.changes, m.changed_at, m.changed_by, aid, m.restored_from, m.restored_source, m.restored_id from moved m;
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
create or replace function public.trash_restore(p_entry text, p_actor uuid)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  e record; clash text[]; v_at timestamptz := now(); flags jsonb := '{}'::jsonb; bids jsonb; kept jsonb;
begin
  select * into e from public.archives a where a.id = p_entry for update;
  if not found then raise exception using errcode = 'DD003', message = 'That trash entry doesn''t exist.'; end if;
  if e.restored_at is not null then
    return jsonb_build_object('status', 'already_restored', 'archive_id', e.id, 'kind', e.kind, 'record_id', e.record_id, 'name', e.name,
      'restored_at', e.restored_at, 'restored_by', e.restored_by, 'counts', e.counts, 'flags', coalesce(e.restore_note, '{}'::jsonb));
  end if;

  -- A note whose other parent (the deal of a banker's note, the banker of a deal's note) is in the trash stays in the
  -- trash: it is handed to that record's trash entry and comes back when that one is restored. First a key share lock
  -- on each such parent that is still in the tracker: a move to the trash under way (trash_archive() holds the row for
  -- update and deletes it) makes this wait until it commits, so the check below sees its trash entry; and a move that
  -- starts after this waits for this restore to commit, and then finds these notes in the tracker and takes them with it.
  perform 1 from public.deals d where d.id in (select n.doc->>'dealId' from public.archived_notes n where n.archive_id = e.id) order by d.id for key share;
  perform 1 from public.bankers b where b.id in (select n.doc->>'bankerId' from public.archived_notes n where n.archive_id = e.id) order by b.id for key share;
  with handed as (
    update public.archived_notes n set archive_id = o.id
      from public.archives o
     where n.archive_id = e.id and o.restored_at is null and o.id <> e.id
       and ((o.kind = 'deal' and o.record_id = n.doc->>'dealId') or (o.kind = 'banker' and o.record_id = n.doc->>'bankerId'))
    returning o.id, o.kind, o.record_id)
  select coalesce(jsonb_agg(jsonb_build_object('archiveId', h.id, 'kind', h.kind, 'recordId', h.record_id, 'count', h.c) order by h.id), '[]'::jsonb) into kept
    from (select id, kind, record_id, count(*)::int as c from handed group by 1, 2, 3) h;
  -- the receiving entries now hold more notes: their counts say so
  update public.archives o set counts = o.counts || (
      select jsonb_build_object(
        'notes',     count(*) filter (where coalesce(n.doc->>'kind', '') not in ('Question', 'Answer', 'Alert')),
        'questions', count(*) filter (where n.doc->>'kind' = 'Question' and not (n.doc ? 'replyTo')),
        'qa',        count(*) filter (where n.doc->>'kind' in ('Question', 'Answer')),
        'alerts',    count(*) filter (where n.doc->>'kind' = 'Alert'),
        'allNotes',  count(*))
      from public.archived_notes n where n.archive_id = o.id)
   where o.id in (select x->>'archiveId' from jsonb_array_elements(kept) x);

  -- Refuse, changing nothing, if any id that would come back is already in use in the tracker.
  select array_agg(x) into clash from (
    select 'deal ' || a.id as x from public.archived_deals a join public.deals l using (id) where a.archive_id = e.id
    union all select 'banker ' || a.id from public.archived_bankers a join public.bankers l using (id) where a.archive_id = e.id
    union all select 'note ' || a.id from public.archived_notes a join public.notes l using (id) where a.archive_id = e.id
    union all select 'history ' || a.id from public.archived_history a join public.history l using (id) where a.archive_id = e.id
    union all select 'history ' || a.restored_source || ' ' || a.restored_id from public.archived_history a join public.history l
      on l.restored_source = a.restored_source and l.restored_id = a.restored_id where a.archive_id = e.id) c;
  if clash is not null then
    raise exception using errcode = 'DD004',
      message = format('%s can''t be restored: %s already in the tracker with the same id. Nothing was changed.', e.name,
        case when cardinality(clash) = 1 then 'a record is' else cardinality(clash) || ' records are' end),
      detail = array_to_string(clash[1:20], ', ');
  end if;

  insert into deal_desk_private.trash_restoring (txid, archive_id) values (txid_current(), e.id)
    on conflict (txid) do update set archive_id = excluded.archive_id;
  -- history first (its own ids and 0010's marks), then the records: each record's insert adds the "restored" line
  insert into public.history (id, tbl, record_id, op, changes, changed_at, changed_by, restored_from, restored_source, restored_id) overriding system value
  select h.id, h.tbl, h.record_id, h.op, h.changes, h.changed_at, h.changed_by, h.restored_from, h.restored_source, h.restored_id
    from public.archived_history h where h.archive_id = e.id order by h.id;
  insert into public.bankers (id, doc, created_at, updated_at, updated_by)
  select a.id, a.doc, a.created_at, a.updated_at, a.updated_by from public.archived_bankers a where a.archive_id = e.id;
  insert into public.deals (id, doc, created_at, updated_at, updated_by)
  select a.id, a.doc, a.created_at, a.updated_at, a.updated_by from public.archived_deals a where a.archive_id = e.id;
  insert into public.notes (id, doc, created_at, updated_at, updated_by)
  select a.id, a.doc, a.created_at, a.updated_at, a.updated_by from public.archived_notes a where a.archive_id = e.id;
  delete from deal_desk_private.trash_restoring where txid = txid_current();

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
  flags := flags || jsonb_build_object('notesKeptInTrash', kept);
  update public.archives set restored_at = v_at, restored_by = p_actor, restore_note = flags where id = e.id;
  return jsonb_build_object('status', 'restored', 'archive_id', e.id, 'kind', e.kind, 'record_id', e.record_id, 'name', e.name,
    'restored_at', v_at, 'restored_by', p_actor, 'counts', e.counts, 'flags', flags);
end $$;
create or replace function public.trash_ids()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare parent text; check_deal boolean := tg_op = 'INSERT'; check_banker boolean := tg_op = 'INSERT';
  outcome text := case tg_op when 'INSERT' then 'nothing was added' else 'nothing was saved' end;
begin
  if exists (select 1 from deal_desk_private.trash_restoring t where t.txid = txid_current()) then return new; end if;   -- restore_archive() itself
  if tg_op = 'INSERT' and ((tg_table_name = 'deals' and exists (select 1 from public.archived_deals a where a.id = new.id))
     or (tg_table_name = 'bankers' and exists (select 1 from public.archived_bankers a where a.id = new.id))
     or (tg_table_name = 'notes' and exists (select 1 from public.archived_notes a where a.id = new.id))) then
    raise exception using errcode = 'DD006', message = 'This record is in the trash. Restore it from the trash instead.';
  end if;
  if tg_table_name = 'notes' then
    -- A note added, or one moved to another deal or banker (an update that changes dealId or bankerId).
    if tg_op = 'UPDATE' then
      check_deal := (new.doc->>'dealId') is distinct from (old.doc->>'dealId');
      check_banker := (new.doc->>'bankerId') is distinct from (old.doc->>'bankerId');
    end if;
    -- Wait for a move to the trash already under way (key share on the deal or banker row), then check again.
    parent := new.doc->>'dealId';
    if check_deal and parent is not null then
      perform 1 from public.deals d where d.id = parent for key share;
      if not found and exists (select 1 from public.archived_deals a where a.id = parent) then
        raise exception using errcode = 'DD005', message = format('This deal is no longer in the tracker, so %s.', outcome);
      end if;
    end if;
    parent := new.doc->>'bankerId';
    if check_banker and parent is not null then
      perform 1 from public.bankers b where b.id = parent for key share;
      if not found and exists (select 1 from public.archived_bankers a where a.id = parent) then
        raise exception using errcode = 'DD005', message = format('This banker is no longer in the tracker, so %s.', outcome);
      end if;
    end if;
  end if;
  return new;
end $$;
commit;
-- ROLLBACK END
*/

-- One transaction: the whole file applies, or none of it does (with the commit at the end).
begin;
-- Give way to a request that holds a table this file changes, rather than wait in line with it: after two seconds the
-- file stops, changing nothing, and can simply be run again.
set local lock_timeout = '2s';

-- ---------- 0012 first ----------
do $req$ begin
  if to_regclass('public.archives') is null or to_regprocedure('public.trash_restore(text,uuid)') is null then
    raise exception 'Run supabase/migrations/0012_archive.sql before 0017_trash_fixes.sql.' using errcode = 'P0001';
  end if;
end $req$;

-- ---------- moving to the trash ----------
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
  -- 0017: the record's own id first (an insert naming this id, or a note naming it as its deal or banker, waits for
  -- this move, or this move waits for it), then the row
  perform pg_advisory_xact_lock(17017, hashtext(v_tbl || ':' || p_id));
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
    -- 0017: every note on the deal first (each note's own id locked, in id order, so a write of that note waits for
    -- this move), then the replies to the notes actually moved (a note that left the deal meanwhile keeps its replies;
    -- a note that replies to itself is moved only as a note on the deal)
    perform pg_advisory_xact_lock(17017, hashtext('notes:' || q.id)) from (select n.id from public.notes n where n.doc->>'dealId' = p_id order by n.id) q;
    with moved as (delete from public.notes n where n.doc->>'dealId' = p_id returning n.*)
    insert into public.archived_notes (id, doc, created_at, updated_at, updated_by, archive_id)
    select m.id, m.doc, m.created_at, m.updated_at, m.updated_by, aid from moved m;
    perform pg_advisory_xact_lock(17017, hashtext('notes:' || q.id)) from (select n.id from public.notes n
      where n.doc->>'replyTo' in (select a.id from public.archived_notes a where a.archive_id = aid) order by n.id) q;
    with moved as (delete from public.notes n where n.doc->>'replyTo' in (select a.id from public.archived_notes a where a.archive_id = aid) returning n.*)
    insert into public.archived_notes (id, doc, created_at, updated_at, updated_by, archive_id)
    select m.id, m.doc, m.created_at, m.updated_at, m.updated_by, aid from moved m;
  else
    insert into public.archived_bankers (id, doc, created_at, updated_at, updated_by, archive_id) values (r.id, r.doc, r.created_at, r.updated_at, r.updated_by, aid);
    perform pg_advisory_xact_lock(17017, hashtext('notes:' || q.id)) from (select n.id from public.notes n where n.doc->>'bankerId' = p_id order by n.id) q;   -- 0017
    with moved as (delete from public.notes n where n.doc->>'bankerId' = p_id returning n.*)
    insert into public.archived_notes (id, doc, created_at, updated_at, updated_by, archive_id)
    select m.id, m.doc, m.created_at, m.updated_at, m.updated_by, aid from moved m;
  end if;

  -- the record's change history goes with it, ids and all, plus one line for this move
  with moved as (delete from public.history h where h.tbl = v_tbl and h.record_id = p_id returning h.*)
  insert into public.archived_history (id, tbl, record_id, op, changes, changed_at, changed_by, archive_id, restored_from, restored_source, restored_id)
  select m.id, m.tbl, m.record_id, m.op, m.changes, m.changed_at, m.changed_by, aid, m.restored_from, m.restored_source, m.restored_id from moved m;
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

-- ---------- restoring ----------
create or replace function public.trash_restore(p_entry text, p_actor uuid)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  e record; clash text[]; v_at timestamptz := now(); flags jsonb := '{}'::jsonb; bids jsonb; kept jsonb;
begin
  select * into e from public.archives a where a.id = p_entry for update;
  if not found then raise exception using errcode = 'DD003', message = 'That trash entry doesn''t exist.'; end if;
  if e.restored_at is not null then
    return jsonb_build_object('status', 'already_restored', 'archive_id', e.id, 'kind', e.kind, 'record_id', e.record_id, 'name', e.name,
      'restored_at', e.restored_at, 'restored_by', e.restored_by, 'counts', e.counts, 'flags', coalesce(e.restore_note, '{}'::jsonb));
  end if;

  -- 0017: the record's own id (as trash_archive() locks it), then each other parent's id shared, in order (a parent
  -- that doesn't exist yet can't be row-locked: its id can), then the entries that may receive notes, in id order: a
  -- restore of one of them under way is waited for, and the statements below then see it restored (nothing is handed
  -- to it) or open; two restores handing notes to one entry count one after the other. (Two restores that each hold a
  -- note for the other can deadlock; the database then ends one with an error, and that one changes nothing.)
  perform pg_advisory_xact_lock(17017, hashtext(e.kind || 's:' || e.record_id));
  perform pg_advisory_xact_lock_shared(17017, hashtext(q.k)) from (select distinct u.k from (
      select 'deals:' || (n.doc->>'dealId') as k from public.archived_notes n where n.archive_id = e.id and n.doc->>'dealId' is not null
      union select 'bankers:' || (n.doc->>'bankerId') from public.archived_notes n where n.archive_id = e.id and n.doc->>'bankerId' is not null) u order by u.k) q;
  perform 1 from public.archives o
   where o.restored_at is null and o.id <> e.id
     and exists (select 1 from public.archived_notes n where n.archive_id = e.id
                 and ((o.kind = 'deal' and o.record_id = n.doc->>'dealId') or (o.kind = 'banker' and o.record_id = n.doc->>'bankerId')))
   order by o.id for update;

  -- A note whose other parent (the deal of a banker's note, the banker of a deal's note) is in the trash stays in the
  -- trash: it is handed to that record's trash entry and comes back when that one is restored. First a key share lock
  -- on each such parent that is still in the tracker: a move to the trash under way (trash_archive() holds the row for
  -- update and deletes it) makes this wait until it commits, so the check below sees its trash entry; and a move that
  -- starts after this waits for this restore to commit, and then finds these notes in the tracker and takes them with it.
  perform 1 from public.deals d where d.id in (select n.doc->>'dealId' from public.archived_notes n where n.archive_id = e.id) order by d.id for key share;
  perform 1 from public.bankers b where b.id in (select n.doc->>'bankerId' from public.archived_notes n where n.archive_id = e.id) order by b.id for key share;
  with handed as (
    update public.archived_notes n set archive_id = o.id
      from public.archives o
     where n.archive_id = e.id and o.restored_at is null and o.id <> e.id
       and ((o.kind = 'deal' and o.record_id = n.doc->>'dealId') or (o.kind = 'banker' and o.record_id = n.doc->>'bankerId'))
    returning o.id, o.kind, o.record_id)
  select coalesce(jsonb_agg(jsonb_build_object('archiveId', h.id, 'kind', h.kind, 'recordId', h.record_id, 'count', h.c) order by h.id), '[]'::jsonb) into kept
    from (select id, kind, record_id, count(*)::int as c from handed group by 1, 2, 3) h;
  -- the receiving entries now hold more notes: their counts say so
  update public.archives o set counts = o.counts || (
      select jsonb_build_object(
        'notes',     count(*) filter (where coalesce(n.doc->>'kind', '') not in ('Question', 'Answer', 'Alert')),
        'questions', count(*) filter (where n.doc->>'kind' = 'Question' and not (n.doc ? 'replyTo')),
        'qa',        count(*) filter (where n.doc->>'kind' in ('Question', 'Answer')),
        'alerts',    count(*) filter (where n.doc->>'kind' = 'Alert'),
        'allNotes',  count(*))
      from public.archived_notes n where n.archive_id = o.id)
   where o.id in (select x->>'archiveId' from jsonb_array_elements(kept) x);

  -- Refuse, changing nothing, if any id that would come back is already in use in the tracker.
  select array_agg(x) into clash from (
    select 'deal ' || a.id as x from public.archived_deals a join public.deals l using (id) where a.archive_id = e.id
    union all select 'banker ' || a.id from public.archived_bankers a join public.bankers l using (id) where a.archive_id = e.id
    union all select 'note ' || a.id from public.archived_notes a join public.notes l using (id) where a.archive_id = e.id
    union all select 'history ' || a.id from public.archived_history a join public.history l using (id) where a.archive_id = e.id
    union all select 'history ' || a.restored_source || ' ' || a.restored_id from public.archived_history a join public.history l
      on l.restored_source = a.restored_source and l.restored_id = a.restored_id where a.archive_id = e.id) c;
  if clash is not null then
    raise exception using errcode = 'DD004',
      message = format('%s can''t be restored: %s already in the tracker with the same id. Nothing was changed.', e.name,
        case when cardinality(clash) = 1 then 'a record is' else cardinality(clash) || ' records are' end),
      detail = array_to_string(clash[1:20], ', ');
  end if;

  insert into deal_desk_private.trash_restoring (txid, archive_id) values (txid_current(), e.id)
    on conflict (txid) do update set archive_id = excluded.archive_id;
  -- history first (its own ids and 0010's marks), then the records: each record's insert adds the "restored" line
  insert into public.history (id, tbl, record_id, op, changes, changed_at, changed_by, restored_from, restored_source, restored_id) overriding system value
  select h.id, h.tbl, h.record_id, h.op, h.changes, h.changed_at, h.changed_by, h.restored_from, h.restored_source, h.restored_id
    from public.archived_history h where h.archive_id = e.id order by h.id;
  insert into public.bankers (id, doc, created_at, updated_at, updated_by)
  select a.id, a.doc, a.created_at, a.updated_at, a.updated_by from public.archived_bankers a where a.archive_id = e.id;
  insert into public.deals (id, doc, created_at, updated_at, updated_by)
  select a.id, a.doc, a.created_at, a.updated_at, a.updated_by from public.archived_deals a where a.archive_id = e.id;
  insert into public.notes (id, doc, created_at, updated_at, updated_by)
  select a.id, a.doc, a.created_at, a.updated_at, a.updated_by from public.archived_notes a where a.archive_id = e.id;
  delete from deal_desk_private.trash_restoring where txid = txid_current();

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
        'dealsUnlinked', coalesce(jsonb_agg(l.v) filter (where a.id is null and d.id is not null and (jsonb_typeof(d.doc->'bankerIds') = 'array' and d.doc->'bankerIds' ? e.record_id) is not true), '[]'::jsonb))   -- 0017: is not true (no bankerIds at all counts)
      into flags
      from jsonb_array_elements_text(coalesce(e.links->'deals', '[]'::jsonb)) l(v)
      left join public.deals d on d.id = l.v
      left join public.archives a on a.kind = 'deal' and a.record_id = l.v and a.restored_at is null;
    flags := coalesce(flags, '{}'::jsonb);
  end if;
  flags := flags || jsonb_build_object('notesKeptInTrash', kept);
  update public.archives set restored_at = v_at, restored_by = p_actor, restore_note = flags where id = e.id;
  return jsonb_build_object('status', 'restored', 'archive_id', e.id, 'kind', e.kind, 'record_id', e.record_id, 'name', e.name,
    'restored_at', v_at, 'restored_by', p_actor, 'counts', e.counts, 'flags', flags);
end $$;

-- ---------- nothing new may point into the trash, or reuse a trashed id ----------
create or replace function public.trash_ids()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare parent text; check_deal boolean := tg_op = 'INSERT'; check_banker boolean := tg_op = 'INSERT';
  outcome text := case tg_op when 'INSERT' then 'nothing was added' else 'nothing was saved' end;
begin
  if exists (select 1 from deal_desk_private.trash_restoring t where t.txid = txid_current()) then return new; end if;   -- restore_archive() itself
  if tg_table_name = 'notes' then
    -- A note added, or one moved to another deal or banker (an update that changes dealId or bankerId).
    if tg_op = 'UPDATE' then
      check_deal := (new.doc->>'dealId') is distinct from (old.doc->>'dealId');
      check_banker := (new.doc->>'bankerId') is distinct from (old.doc->>'bankerId');
    end if;
    -- 0017: the ids this note names, locked shared as trash_archive() locks them (a deal or banker that doesn't exist
    -- yet can't be row-locked; its id can): a move of that record under way is waited for, and one that starts later
    -- waits for this write and then takes the note with it. The parents first, the note's own id after, as a move does.
    if check_deal and new.doc->>'dealId' is not null then perform pg_advisory_xact_lock_shared(17017, hashtext('deals:' || (new.doc->>'dealId'))); end if;
    if check_banker and new.doc->>'bankerId' is not null then perform pg_advisory_xact_lock_shared(17017, hashtext('bankers:' || (new.doc->>'bankerId'))); end if;
  end if;
  if tg_op = 'INSERT' then
    -- 0017: a write that names this record's id waits for a move or restore of that id under way, then looks
    perform pg_advisory_xact_lock_shared(17017, hashtext(tg_table_name || ':' || new.id));
    if (tg_table_name = 'deals' and exists (select 1 from public.archived_deals a where a.id = new.id))
       or (tg_table_name = 'bankers' and exists (select 1 from public.archived_bankers a where a.id = new.id))
       or (tg_table_name = 'notes' and exists (select 1 from public.archived_notes a where a.id = new.id)) then
      -- 0017: only a caller that can act on it is told it is in the trash (Corp Dev; the service key and the owner,
      -- who have no login). Anyone else gets what they would for any other id: a deal or banker goes on to row-level
      -- security, which refuses it as always; a note (the CEO may add questions) is refused in plain words.
      if auth.uid() is null or public.app_role() = 'corpdev' then
        raise exception using errcode = 'DD006', message = 'This record is in the trash. Restore it from the trash instead.';
      elsif tg_table_name = 'notes' then
        raise exception using errcode = '42501', message = 'This note can''t be saved, so nothing was added.';
      else
        return new;
      end if;
    end if;
  end if;
  if tg_table_name = 'notes' then
    -- Wait for a move to the trash already under way (key share on the deal or banker row), then check again.
    parent := new.doc->>'dealId';
    if check_deal and parent is not null then
      perform 1 from public.deals d where d.id = parent for key share;
      if not found and exists (select 1 from public.archived_deals a where a.id = parent) then
        raise exception using errcode = 'DD005', message = format('This deal is no longer in the tracker, so %s.', outcome);
      end if;
    end if;
    parent := new.doc->>'bankerId';
    if check_banker and parent is not null then
      perform 1 from public.bankers b where b.id = parent for key share;
      if not found and exists (select 1 from public.archived_bankers a where a.id = parent) then
        raise exception using errcode = 'DD005', message = format('This banker is no longer in the tracker, so %s.', outcome);
      end if;
    end if;
  end if;
  return new;
end $$;

-- ---------- a backup's history (0010's restore_history) for a record in the trash ----------
create or replace function public.history_restore_trash()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare aid text;
begin
  -- Only a history row that restore_history() (0010) brings back from a backup: marked, inside its own transaction.
  -- (Checked by name first: if 0012 or 0010 is rolled back while this file stays in place, every other history line
  -- still goes through untouched.)
  if new.restored_from is null or to_regclass('deal_desk_private.restoring') is null or to_regclass('public.archives') is null then
    return new;
  end if;
  if not exists (select 1 from deal_desk_private.restoring r where r.txid = txid_current()) then
    return new;
  end if;
  -- Brought back once already, and that copy went to the trash with its record: not a second time.
  if exists (select 1 from public.archived_history h where h.restored_source = new.restored_source and h.restored_id = new.restored_id) then
    return null;
  end if;
  -- A record in the trash gets no history in the tracker (every login reads the history): the row goes to the trash
  -- with the record's entry, marked as restored, and comes back with it.
  select a.id into aid from public.archives a
   where a.restored_at is null and a.kind || 's' = new.tbl and a.record_id = new.record_id;
  if found then
    insert into public.archived_history (id, tbl, record_id, op, changes, changed_at, changed_by, archive_id, restored_from, restored_source, restored_id)
    values (new.id, new.tbl, new.record_id, new.op, new.changes, new.changed_at, new.changed_by, aid, new.restored_from, new.restored_source, new.restored_id);
    update public.archives set counts = counts || jsonb_build_object('history', coalesce((counts->>'history')::int, 0) + 1) where id = aid;
    return null;
  end if;
  return new;
end $$;
revoke all on function public.history_restore_trash() from public, anon, authenticated, service_role;
drop trigger if exists history_restore_trash on public.history;
create trigger history_restore_trash before insert on public.history for each row execute function public.history_restore_trash();

notify pgrst, 'reload schema';

commit;
