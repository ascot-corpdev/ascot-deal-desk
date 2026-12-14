-- The CEO decision queue: decisions Corp Dev needs from the CEO, one request at a time, each with a timeline that is
-- only ever added to. Run once after 0001 (it needs 0001 only; with 0012's trash in place it also carries decisions
-- to the trash and back with their deal); safe to run again. It does not depend on 0013.
--
-- WHAT IT DOES
--   * public.decisions: one row per request, holding its current state: the deal, the decision asked for, Corp Dev's
--     recommendation, the owner (a name), the deadline, supporting material (text and links), the status (open,
--     decided, reopened, superseded, withdrawn), the outcome while decided, and pointers to the request it replaced or
--     was replaced by (doc.supersedes, doc.supersededBy).
--   * public.decision_events: the timeline, append-only: requested, edited, decided (outcome approve, decline or
--     discuss; the named decision maker, the day decided, rationale, next action), reopened, superseded, withdrawn,
--     and response (the CEO's own response, only if the owner switches it on, below). Each row's time and author are
--     stamped here in the database (created_at, created_by; the author's display name in doc.byName), never taken from
--     the page. Nobody can change or delete an event, Corp Dev, the service key and the owner included (DD015); a
--     reopen or supersede adds events and leaves every earlier outcome where it was.
--   * People: the owner and the decision maker are stored as names, typed by Corp Dev (a decision maker need not have a
--     login: the board, a committee, an executive). Who did something in the tracker is the login's id (created_by,
--     updated_by), stamped by the database, plus its display name at the time.
--   * Every change goes through one of these functions (security definer, callable through Supabase RPC), each taking
--     the updated_at the caller saw, so two people acting at once can't both win: the second gets DD010 with what the
--     first one did, and nothing changes:
--       decision_request(p_deal, p_fields)                      Corp Dev: a new request on a deal in the tracker
--       decision_edit(p_id, p_expected, p_fields)               Corp Dev: change an open or reopened request
--       decision_record(p_id, p_expected, p_outcome)            Corp Dev: minute the decision (who made it, when, why, next)
--       decision_reopen(p_id, p_expected, p_reason)             Corp Dev: a decided or withdrawn request back in the queue
--       decision_supersede(p_id, p_expected, p_fields, p_reason) Corp Dev: replace a request with a new one
--       decision_withdraw(p_id, p_expected, p_reason)           Corp Dev: take an open request out of the queue
--       decision_respond(p_id, p_expected, p_outcome, p_comment) the CEO: refused unless the owner switches it on
--   * A decision never changes a deal, a note, a banker, a setting or the history, never sends anything and never
--     calls a function: these functions write only the two tables above.
--
-- WHO CAN DO WHAT
--   * Corp Dev: reads every request and event on deals in the tracker; makes every change above.
--   * The CEO: reads the same (decisions on deals the CEO can read); writes nothing. decision_respond() is refused
--     (42501) while deal_desk_private.decision_switches.ceo_may_respond is false, which is how this file leaves it.
--   * A login with no profile and anonymous callers: nothing (no rows, every function refused).
--   * The service key (backups, functions): reads both tables; can't write them directly. A restore writes a backup's
--     decisions through restore_decisions(), which adds missing rows only and never changes or removes one.
--   * Refusals come back with their own codes, so the page can say what happened:
--       DD010  someone changed the request after the caller opened it (the detail says who and what): nothing saved
--       DD011  the request's status doesn't allow it (e.g. recording an outcome on a withdrawn request)
--       DD012  no such request, or its deal is no longer in the tracker (in the trash)
--       DD015  a change to the timeline, a delete or a truncate (never allowed)
--       22023  a field that isn't valid (the message says which)
--       42501  not allowed for this login (or the CEO's response is switched off)
--
-- THE OWNER'S SWITCHES (deal_desk_private.decision_switches; only the owner can change them, in the SQL editor).
--   Both are off. DO NOT RUN either statement until the owner has decided who may approve and whether a response
--   recorded in the tracker is advisory or binding (README section 5e):
--     update deal_desk_private.decision_switches set ceo_may_respond = true, changed_at = now();       -- the CEO may respond
--     update deal_desk_private.decision_switches set ceo_response_binding = true, changed_at = now();  -- a response decides it
--   With the first on and the second off, a CEO response is recorded as "CEO response: approve" on the timeline and
--   the request stays in the queue until Corp Dev records the decision. With both on, the response also records the
--   decision, with the CEO as the decision maker. The page has its own switch too (CEO_DECISIONS in web/index.html).
--
-- THE TRASH (0012). With 0012 in place, a deal moved to the trash takes its decisions and their events with it
-- (public.archived_decisions, archived_decision_events, readable by no login), and Restore puts them back exactly
-- (ids, times, authors). This hooks onto the trash's own deal rows (triggers on public.archived_deals): 0012's functions
-- are not changed. Run 0012 first, or run this file again after 0012. 0012's own rollback still works (it restores
-- everything first, which brings decisions back too).
--
-- BEFORE YOU RUN IT: take a backup (README section 10: npm run backup).
--
-- HOW TO CHECK IT WORKED (SQL editor):
--   select to_regclass('public.decisions') is not null as decisions,
--          to_regclass('public.decision_events') is not null as timeline,
--          to_regprocedure('public.decision_request(text,jsonb)') is not null as request_fn,
--          (select ceo_may_respond or ceo_response_binding from deal_desk_private.decision_switches) as ceo_switch_on,
--          (to_regclass('public.archived_deals') is null or exists (select 1 from pg_trigger where tgname = 'decisions_to_trash')) as trash_ready;
--   Expect: true, true, true, false, true.
--
-- WHAT HAPPENS IF IT IS NOT RUN: nothing changes. The page shows Corp Dev one line saying decisions aren't set up yet
-- and the CEO nothing; everything else works as before.
--
-- HOW TO ROLL IT BACK (SQL editor, as one paste: wrapped in begin and commit, so it applies whole or not at all).
-- WARNING: this removes every decision request and its timeline, those in the trash included. Take a backup first
-- (npm run backup keeps them). It leaves 0012 exactly as it was.
/*
begin;
do $rb$ begin
  if to_regclass('public.archived_deals') is not null then
    drop trigger if exists decisions_to_trash on public.archived_deals;
    drop trigger if exists decisions_from_trash on public.archived_deals;
  end if;
end $rb$;
drop function if exists public.decision_request(text, jsonb);
drop function if exists public.decision_edit(text, timestamptz, jsonb);
drop function if exists public.decision_record(text, timestamptz, jsonb);
drop function if exists public.decision_reopen(text, timestamptz, text);
drop function if exists public.decision_supersede(text, timestamptz, jsonb, text);
drop function if exists public.decision_withdraw(text, timestamptz, text);
drop function if exists public.decision_respond(text, timestamptz, text, text);
drop function if exists public.restore_decisions(text, jsonb);
drop function if exists public.decisions_trash_in();
drop function if exists public.decisions_trash_out();
drop function if exists public.decision_answer(text[]);
drop function if exists public.decision_event(text, text, jsonb, timestamptz);
drop function if exists public.decision_lock(text, timestamptz);
drop function if exists public.decision_state(text, text);
drop function if exists public.decision_who(text);
drop function if exists public.decision_fields(jsonb, boolean);
drop function if exists public.decision_str(jsonb, text, integer, text);
drop function if exists public.decision_day(text, text);
drop table if exists public.archived_decision_events, public.archived_decisions, public.decision_events, public.decisions;
drop function if exists public.decisions_keep();
drop table if exists deal_desk_private.decision_switches, deal_desk_private.decision_moving;
notify pgrst, 'reload schema';
commit;
*/

-- One transaction: the whole file applies, or none of it does (with the commit at the end).
begin;

-- ---------- 0001 first ----------
do $req$ begin
  if to_regclass('public.deals') is null or to_regclass('public.profiles') is null or to_regprocedure('public.app_role()') is null then
    raise exception 'Run supabase/migrations/0001_deal_desk.sql before 0014_decisions.sql.' using errcode = 'P0001';
  end if;
end $req$;

-- The schema 0010 made for marks no login, anon or the service key can use (made here too if 0010 isn't run; the same
-- two statements as 0010's, so either order ends the same).
create schema if not exists deal_desk_private;
revoke all on schema deal_desk_private from public, anon, authenticated, service_role;

-- ---------- the owner's switches: both off (see the header; only the owner changes them) ----------
create table if not exists deal_desk_private.decision_switches (
  id                   boolean primary key default true check (id),
  ceo_may_respond      boolean not null default false,
  ceo_response_binding boolean not null default false,
  changed_at           timestamptz
);
alter table deal_desk_private.decision_switches enable row level security;
revoke all on deal_desk_private.decision_switches from public, anon, authenticated, service_role;
insert into deal_desk_private.decision_switches (id) values (true) on conflict (id) do nothing;

-- The mark a move to (or out of) the trash carries while it moves a deal's decisions (only inside that transaction).
create table if not exists deal_desk_private.decision_moving (
  txid bigint primary key
);
alter table deal_desk_private.decision_moving enable row level security;
revoke all on deal_desk_private.decision_moving from public, anon, authenticated, service_role;

-- ---------- the requests and their timeline ----------
create table if not exists public.decisions (
  id         text primary key check (length(id) between 1 and 64),
  deal_id    text not null check (length(deal_id) between 1 and 64),
  status     text not null default 'open' check (status in ('open', 'decided', 'reopened', 'superseded', 'withdrawn')),
  doc        jsonb not null default '{}'::jsonb check (jsonb_typeof(doc) = 'object' and octet_length(doc::text) <= 65536),
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
create index if not exists decisions_deal on public.decisions (deal_id);
create index if not exists decisions_waiting on public.decisions (status) where status in ('open', 'reopened');

create table if not exists public.decision_events (
  id          text primary key check (length(id) between 1 and 64),
  decision_id text not null references public.decisions (id),
  kind        text not null check (kind in ('requested', 'edited', 'decided', 'reopened', 'superseded', 'withdrawn', 'response')),
  doc         jsonb not null default '{}'::jsonb check (jsonb_typeof(doc) = 'object' and octet_length(doc::text) <= 65536),
  created_at  timestamptz not null default clock_timestamp(),
  created_by  uuid
);
create index if not exists decision_events_decision on public.decision_events (decision_id, created_at);

-- Read: any login with a profile, for deals it can read (the deals policy applies inside); the timeline with its
-- request. No insert, update or delete policy and no write grant: only the functions below write.
alter table public.decisions enable row level security;
alter table public.decision_events enable row level security;
drop policy if exists "decisions: read with the deal" on public.decisions;
create policy "decisions: read with the deal" on public.decisions
  for select to authenticated using (public.app_role() is not null and exists (select 1 from public.deals d where d.id = decisions.deal_id));
drop policy if exists "decision events: read with the request" on public.decision_events;
create policy "decision events: read with the request" on public.decision_events
  for select to authenticated using (exists (select 1 from public.decisions x where x.id = decision_events.decision_id));
revoke all on public.decisions, public.decision_events from public, anon, authenticated, service_role;
grant select on public.decisions, public.decision_events to authenticated, service_role;

-- ---------- the trash's copies (0012): readable by no login; the service key reads them for backups ----------
create table if not exists public.archived_decisions (
  id         text primary key,
  deal_id    text not null,
  status     text not null,
  doc        jsonb not null,
  created_at timestamptz not null,
  created_by uuid,
  updated_at timestamptz not null,
  updated_by uuid,
  archive_id text not null        -- the trash entry (public.archives.id); no foreign key, so 0012's rollback can drop its tables
);
create index if not exists archived_decisions_archive on public.archived_decisions (archive_id);
create table if not exists public.archived_decision_events (
  id          text primary key,
  decision_id text not null,
  kind        text not null,
  doc         jsonb not null,
  created_at  timestamptz not null,
  created_by  uuid,
  archive_id  text not null
);
create index if not exists archived_decision_events_archive on public.archived_decision_events (archive_id);
alter table public.archived_decisions enable row level security;
alter table public.archived_decision_events enable row level security;
revoke all on public.archived_decisions, public.archived_decision_events from public, anon, authenticated, service_role;
grant select on public.archived_decisions, public.archived_decision_events to service_role;

-- ---------- the timeline is append-only; a request is never deleted ----------
create or replace function public.decisions_keep()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if tg_op = 'TRUNCATE' then
    raise exception using errcode = 'DD015', message = 'Decision requests and their timeline can''t be emptied.';
  end if;
  -- a deal's decisions moving to the trash or back (decisions_trash_in / decisions_trash_out), in that transaction only
  if exists (select 1 from deal_desk_private.decision_moving m where m.txid = txid_current()) then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_table_name = 'decision_events' then
    raise exception using errcode = 'DD015', message = 'A decision''s timeline can''t be changed: later events are added to it instead.';
  end if;
  if tg_op = 'DELETE' then
    raise exception using errcode = 'DD015', message = 'A decision request is never deleted: withdraw it instead.';
  end if;
  if (new.id, new.deal_id, new.created_at, new.created_by) is distinct from (old.id, old.deal_id, old.created_at, old.created_by) then
    raise exception using errcode = 'DD015', message = 'A decision request''s id, deal and creation can''t be changed.';
  end if;
  return new;
end $$;
revoke all on function public.decisions_keep() from public, anon, authenticated, service_role;
drop trigger if exists decisions_keep on public.decisions;
create trigger decisions_keep before update or delete on public.decisions for each row execute function public.decisions_keep();
drop trigger if exists decisions_keep_all on public.decisions;
create trigger decisions_keep_all before truncate on public.decisions for each statement execute function public.decisions_keep();
drop trigger if exists decision_events_keep on public.decision_events;
create trigger decision_events_keep before update or delete on public.decision_events for each row execute function public.decisions_keep();
drop trigger if exists decision_events_keep_all on public.decision_events;
create trigger decision_events_keep_all before truncate on public.decision_events for each statement execute function public.decisions_keep();

-- ---------- checking what the page sends ----------
-- A text field of p: null when absent, '' for null or blank, else trimmed; refused if not text or too long.
create or replace function public.decision_str(p jsonb, k text, maxlen integer, label text)
returns text
language plpgsql immutable
set search_path = public
as $$
declare v jsonb := p -> k; t text;
begin
  if v is null then return null; end if;
  if jsonb_typeof(v) = 'null' then return ''; end if;
  if jsonb_typeof(v) <> 'string' then
    raise exception using errcode = '22023', message = format('%s must be text.', label);
  end if;
  t := btrim(v #>> '{}');
  if length(t) > maxlen then
    raise exception using errcode = '22023', message = format('%s is %s characters; keep it to %s.', label, length(t), maxlen);
  end if;
  return t;
end $$;
revoke all on function public.decision_str(jsonb, text, integer, text) from public, anon, authenticated, service_role;

-- A day written YYYY-MM-DD that exists (2026-02-30 doesn't); '' and null pass through.
create or replace function public.decision_day(v text, label text)
returns text
language plpgsql stable
set search_path = public
as $$
begin
  if v is null or v = '' then return v; end if;
  begin
    if v !~ '^\d{4}-\d{2}-\d{2}$' or to_char(v::date, 'YYYY-MM-DD') <> v then raise exception 'not a day'; end if;
  exception when others then
    raise exception using errcode = '22023', message = format('%s must be a real date (YYYY-MM-DD).', label);
  end;
  return v;
end $$;
revoke all on function public.decision_day(text, text) from public, anon, authenticated, service_role;

-- The request's own fields: ask, recommendation, owner, deadline, material {text, links: [{label, url}]}. p_full: a
-- new request (ask needed; every field filled, '' when not given); otherwise only the fields given (an edit).
create or replace function public.decision_fields(p jsonb, p_full boolean)
returns jsonb
language plpgsql stable
set search_path = public
as $$
declare o jsonb := '{}'::jsonb; k text; t text; m jsonb; l jsonb; links jsonb := '[]'::jsonb; lab text; u text;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception using errcode = '22023', message = 'Nothing was sent to save.';
  end if;
  for k in select jsonb_object_keys(p) loop
    if k not in ('ask', 'recommendation', 'owner', 'deadline', 'material') then
      raise exception using errcode = '22023', message = format('A decision request has no field "%s".', left(k, 40));
    end if;
  end loop;
  t := public.decision_str(p, 'ask', 500, 'The decision needed');
  if (p_full and coalesce(t, '') = '') or (not p_full and t = '') then
    raise exception using errcode = '22023', message = 'Say what decision is needed.';
  end if;
  if t is not null then o := o || jsonb_build_object('ask', t); end if;
  t := public.decision_str(p, 'recommendation', 2000, 'The recommendation');
  if t is not null then o := o || jsonb_build_object('recommendation', t); end if;
  t := public.decision_str(p, 'owner', 120, 'The owner');
  if t is not null then o := o || jsonb_build_object('owner', t); end if;
  t := public.decision_day(public.decision_str(p, 'deadline', 10, 'The deadline'), 'The deadline');
  if t is not null then o := o || jsonb_build_object('deadline', t); end if;
  m := p -> 'material';
  if m is not null then
    if jsonb_typeof(m) = 'null' then m := '{}'::jsonb; end if;
    if jsonb_typeof(m) <> 'object' then
      raise exception using errcode = '22023', message = 'Supporting material must be text and links.';
    end if;
    for k in select jsonb_object_keys(m) loop
      if k not in ('text', 'links') then
        raise exception using errcode = '22023', message = format('Supporting material has no field "%s".', left(k, 40));
      end if;
    end loop;
    t := coalesce(public.decision_str(m, 'text', 2000, 'The supporting material'), '');
    if m ? 'links' and jsonb_typeof(m -> 'links') not in ('array', 'null') then
      raise exception using errcode = '22023', message = 'Supporting links must be a list.';
    end if;
    if jsonb_typeof(m -> 'links') = 'array' then
      if jsonb_array_length(m -> 'links') > 10 then
        raise exception using errcode = '22023', message = 'Add at most 10 supporting links.';
      end if;
      for l in select x from jsonb_array_elements(m -> 'links') x loop
        if jsonb_typeof(l) <> 'object' then
          raise exception using errcode = '22023', message = 'Each supporting link needs an address.';
        end if;
        for k in select jsonb_object_keys(l) loop
          if k not in ('label', 'url') then
            raise exception using errcode = '22023', message = format('A supporting link has no field "%s".', left(k, 40));
          end if;
        end loop;
        lab := coalesce(public.decision_str(l, 'label', 120, 'A link''s label'), '');
        u := coalesce(public.decision_str(l, 'url', 500, 'A link'), '');
        if u !~* '^https?://[^\s<>"'']+$' then
          raise exception using errcode = '22023', message = 'A supporting link must be a web address starting https://.';
        end if;
        links := links || jsonb_build_array(jsonb_build_object('label', lab, 'url', u));
      end loop;
    end if;
    o := o || jsonb_build_object('material', jsonb_build_object('text', t, 'links', links));
  end if;
  if p_full then
    o := jsonb_build_object('ask', '', 'recommendation', '', 'owner', '', 'deadline', '', 'material', jsonb_build_object('text', '', 'links', '[]'::jsonb)) || o;
  end if;
  return o;
end $$;
revoke all on function public.decision_fields(jsonb, boolean) from public, anon, authenticated, service_role;

-- The caller's role, checked: 'corpdev' or 'ceo' as asked, else refused. Returns the caller's display name.
create or replace function public.decision_who(p_role text)
returns text
language plpgsql stable security definer
set search_path = public
as $$
declare n text;
begin
  if public.app_role() is distinct from p_role then
    raise exception using errcode = '42501', message = case p_role when 'corpdev'
      then 'Only Corp Dev logins can make or record decision requests.'
      else 'Only the CEO login can respond to a decision request here; Corp Dev records the decision.' end;
  end if;
  select coalesce(nullif(btrim(p.display_name), ''), p.username) into n from public.profiles p where p.id = auth.uid();
  return coalesce(n, '');
end $$;
revoke all on function public.decision_who(text) from public, anon, authenticated, service_role;

-- Why a request in this status can't have this done to it.
create or replace function public.decision_state(p_status text, p_what text)
returns text
language sql immutable
set search_path = public
as $$
  select case p_status
    when 'decided' then format('This request has been decided, so it can''t be %s. Reopen it first.', p_what)
    when 'withdrawn' then format('This request was withdrawn, so it can''t be %s. Reopen it first.', p_what)
    when 'superseded' then format('This request was replaced by a newer one, so it can''t be %s. Use the newer one.', p_what)
    else format('This request is still waiting for a decision, so it can''t be %s.', p_what) end
$$;
revoke all on function public.decision_state(text, text) from public, anon, authenticated, service_role;

-- Finds a request, waits for any move of its deal to the trash, locks it, and checks it is the version the caller saw.
-- The lock order (deal, then request) is the trash's, so the two never wait on each other.
create or replace function public.decision_lock(p_id text, p_expected timestamptz)
returns public.decisions
language plpgsql security definer
set search_path = public
as $$
declare r public.decisions; e public.decision_events; what text;
begin
  select * into r from public.decisions x where x.id = p_id;
  if not found then
    raise exception using errcode = 'DD012', message = 'That decision request isn''t in the tracker (its deal may be in the trash), so nothing was saved.';
  end if;
  perform 1 from public.deals d where d.id = r.deal_id for key share;
  if not found then
    raise exception using errcode = 'DD012', message = 'This deal is no longer in the tracker, so nothing was saved.';
  end if;
  select * into r from public.decisions x where x.id = p_id for update;
  if not found then
    raise exception using errcode = 'DD012', message = 'That decision request isn''t in the tracker (its deal may be in the trash), so nothing was saved.';
  end if;
  if p_expected is null or r.updated_at is distinct from p_expected then
    select * into e from public.decision_events x where x.decision_id = r.id order by x.created_at desc, x.id desc limit 1;
    what := case e.kind
      when 'decided' then format('recorded the decision (%s)', initcap(coalesce(e.doc->>'outcome', '')))
      when 'response' then format('responded (%s)', initcap(coalesce(e.doc->>'outcome', '')))
      when 'reopened' then 'reopened this request'
      when 'superseded' then 'replaced this request with a new one'
      when 'withdrawn' then 'withdrew this request'
      when 'requested' then 'made this request'
      else 'changed this request' end;
    raise exception using errcode = 'DD010',
      message = format('%s %s after you opened it, so nothing was saved.', coalesce(nullif(e.doc->>'byName', ''), 'Someone'), what),
      detail = jsonb_build_object('updated_at', r.updated_at, 'status', r.status, 'kind', e.kind, 'byName', e.doc->>'byName',
                                  'outcome', e.doc->>'outcome', 'at', e.created_at)::text;
  end if;
  return r;
end $$;
revoke all on function public.decision_lock(text, timestamptz) from public, anon, authenticated, service_role;

create or replace function public.decision_event(p_decision text, p_kind text, p_doc jsonb, p_at timestamptz)
returns void
language sql security definer
set search_path = public
as $$
  insert into public.decision_events (id, decision_id, kind, doc, created_at, created_by)
  values ('de' || replace(gen_random_uuid()::text, '-', ''), p_decision, p_kind, p_doc, p_at, auth.uid())
$$;
revoke all on function public.decision_event(text, text, jsonb, timestamptz) from public, anon, authenticated, service_role;

-- What every function answers: the requests it touched and their whole timelines, rows as a read returns them.
create or replace function public.decision_answer(p_ids text[])
returns jsonb
language sql stable security definer
set search_path = public
as $$
  select jsonb_build_object(
    'decisions', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at, x.id) from public.decisions x where x.id = any (p_ids)), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(to_jsonb(e) order by e.created_at, e.id) from public.decision_events e where e.decision_id = any (p_ids)), '[]'::jsonb))
$$;
revoke all on function public.decision_answer(text[]) from public, anon, authenticated, service_role;

-- ---------- Corp Dev: the requests ----------
create or replace function public.decision_request(p_deal text, p_fields jsonb)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare who text := public.decision_who('corpdev'); f jsonb; v_id text := 'dc' || replace(gen_random_uuid()::text, '-', ''); v_at timestamptz;
begin
  f := public.decision_fields(p_fields, true);
  perform 1 from public.deals d where d.id = p_deal for key share;
  if not found then
    raise exception using errcode = 'DD012', message = 'This deal is no longer in the tracker, so nothing was added.';
  end if;
  v_at := clock_timestamp();
  insert into public.decisions (id, deal_id, status, doc, created_at, created_by, updated_at, updated_by)
  values (v_id, p_deal, 'open', f || jsonb_build_object('createdByName', who), v_at, auth.uid(), v_at, auth.uid());
  perform public.decision_event(v_id, 'requested', f || jsonb_build_object('byName', who), v_at);
  return public.decision_answer(array[v_id]);
end $$;

create or replace function public.decision_edit(p_id text, p_expected timestamptz, p_fields jsonb)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare who text := public.decision_who('corpdev'); f jsonb; r public.decisions; ch jsonb := '{}'::jsonb; k text; v_at timestamptz;
begin
  f := public.decision_fields(p_fields, false);
  r := public.decision_lock(p_id, p_expected);
  if r.status not in ('open', 'reopened') then
    raise exception using errcode = 'DD011', message = public.decision_state(r.status, 'changed');
  end if;
  for k in select jsonb_object_keys(f) loop
    if (r.doc -> k) is distinct from (f -> k) then
      ch := ch || jsonb_build_object(k, jsonb_build_object('from', coalesce(r.doc -> k, 'null'::jsonb), 'to', f -> k));
    end if;
  end loop;
  if ch = '{}'::jsonb then return public.decision_answer(array[r.id]); end if;   -- nothing changed: nothing written
  v_at := clock_timestamp();
  update public.decisions set doc = doc || f, updated_at = v_at, updated_by = auth.uid() where id = r.id;
  perform public.decision_event(r.id, 'edited', jsonb_build_object('changes', ch, 'byName', who), v_at);
  return public.decision_answer(array[r.id]);
end $$;

create or replace function public.decision_record(p_id text, p_expected timestamptz, p_outcome jsonb)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare who text := public.decision_who('corpdev'); r public.decisions; k text; oc text; mk text; dn text; ra text; na text; o jsonb; v_at timestamptz;
begin
  if p_outcome is null or jsonb_typeof(p_outcome) <> 'object' then
    raise exception using errcode = '22023', message = 'Choose Approve, Decline or Discuss.';
  end if;
  for k in select jsonb_object_keys(p_outcome) loop
    if k not in ('outcome', 'decisionMaker', 'decidedOn', 'rationale', 'nextAction') then
      raise exception using errcode = '22023', message = format('A decision has no field "%s".', left(k, 40));
    end if;
  end loop;
  oc := lower(coalesce(public.decision_str(p_outcome, 'outcome', 10, 'The outcome'), ''));
  if oc not in ('approve', 'decline', 'discuss') then
    raise exception using errcode = '22023', message = 'Choose Approve, Decline or Discuss.';
  end if;
  mk := coalesce(public.decision_str(p_outcome, 'decisionMaker', 120, 'Who decided'), '');
  if mk = '' then raise exception using errcode = '22023', message = 'Say who made the decision.'; end if;
  dn := coalesce(public.decision_day(public.decision_str(p_outcome, 'decidedOn', 10, 'The day decided'), 'The day decided'), '');
  if dn = '' then dn := to_char(current_date, 'YYYY-MM-DD'); end if;
  if dn::date > current_date + 1 then
    raise exception using errcode = '22023', message = 'The day decided can''t be in the future.';
  end if;
  ra := coalesce(public.decision_str(p_outcome, 'rationale', 2000, 'The rationale'), '');
  na := coalesce(public.decision_str(p_outcome, 'nextAction', 500, 'The next action'), '');
  r := public.decision_lock(p_id, p_expected);
  if r.status not in ('open', 'reopened') then
    raise exception using errcode = 'DD011', message = public.decision_state(r.status, 'decided again');
  end if;
  o := jsonb_build_object('outcome', oc, 'decisionMaker', mk, 'decidedOn', dn, 'rationale', ra, 'nextAction', na);
  v_at := clock_timestamp();
  update public.decisions set status = 'decided', doc = doc || jsonb_build_object('outcome', o || jsonb_build_object('at', v_at, 'byName', who)),
         updated_at = v_at, updated_by = auth.uid() where id = r.id;
  perform public.decision_event(r.id, 'decided', o || jsonb_build_object('byName', who), v_at);
  return public.decision_answer(array[r.id]);
end $$;

create or replace function public.decision_reopen(p_id text, p_expected timestamptz, p_reason text)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare who text := public.decision_who('corpdev'); r public.decisions; why text := btrim(coalesce(p_reason, '')); v_at timestamptz;
begin
  if why = '' then raise exception using errcode = '22023', message = 'Say why it is being reopened.'; end if;
  if length(why) > 500 then raise exception using errcode = '22023', message = format('The reason is %s characters; keep it to 500.', length(why)); end if;
  r := public.decision_lock(p_id, p_expected);
  if r.status not in ('decided', 'withdrawn') then
    raise exception using errcode = 'DD011', message = public.decision_state(r.status, 'reopened');
  end if;
  v_at := clock_timestamp();
  update public.decisions set status = 'reopened', doc = doc - 'outcome' - 'lastResponse', updated_at = v_at, updated_by = auth.uid() where id = r.id;
  perform public.decision_event(r.id, 'reopened', jsonb_build_object('reason', why, 'previousStatus', r.status,
    'previousOutcome', coalesce(r.doc -> 'outcome', 'null'::jsonb), 'byName', who), v_at);
  return public.decision_answer(array[r.id]);
end $$;

create or replace function public.decision_supersede(p_id text, p_expected timestamptz, p_fields jsonb, p_reason text)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare who text := public.decision_who('corpdev'); f jsonb; r public.decisions; why text := btrim(coalesce(p_reason, ''));
  v_id text := 'dc' || replace(gen_random_uuid()::text, '-', ''); v_at timestamptz;
begin
  f := public.decision_fields(p_fields, true);
  if length(why) > 500 then raise exception using errcode = '22023', message = format('The reason is %s characters; keep it to 500.', length(why)); end if;
  r := public.decision_lock(p_id, p_expected);
  if r.status not in ('open', 'reopened', 'decided') then
    raise exception using errcode = 'DD011', message = public.decision_state(r.status, 'replaced');
  end if;
  v_at := clock_timestamp();
  update public.decisions set status = 'superseded', doc = doc || jsonb_build_object('supersededBy', v_id), updated_at = v_at, updated_by = auth.uid() where id = r.id;
  perform public.decision_event(r.id, 'superseded', jsonb_build_object('by', v_id, 'reason', why, 'byName', who), v_at);
  insert into public.decisions (id, deal_id, status, doc, created_at, created_by, updated_at, updated_by)
  values (v_id, r.deal_id, 'open', f || jsonb_build_object('supersedes', r.id, 'createdByName', who), v_at, auth.uid(), v_at, auth.uid());
  perform public.decision_event(v_id, 'requested', f || jsonb_build_object('supersedes', r.id, 'reason', why, 'byName', who), v_at);
  return public.decision_answer(array[r.id, v_id]);
end $$;

create or replace function public.decision_withdraw(p_id text, p_expected timestamptz, p_reason text)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare who text := public.decision_who('corpdev'); r public.decisions; why text := btrim(coalesce(p_reason, '')); v_at timestamptz;
begin
  if why = '' then raise exception using errcode = '22023', message = 'Say why it is being withdrawn.'; end if;
  if length(why) > 500 then raise exception using errcode = '22023', message = format('The reason is %s characters; keep it to 500.', length(why)); end if;
  r := public.decision_lock(p_id, p_expected);
  if r.status not in ('open', 'reopened') then
    raise exception using errcode = 'DD011', message = public.decision_state(r.status, 'withdrawn');
  end if;
  v_at := clock_timestamp();
  update public.decisions set status = 'withdrawn', updated_at = v_at, updated_by = auth.uid() where id = r.id;
  perform public.decision_event(r.id, 'withdrawn', jsonb_build_object('reason', why, 'byName', who), v_at);
  return public.decision_answer(array[r.id]);
end $$;

-- ---------- the CEO's own response: refused until the owner switches it on ----------
create or replace function public.decision_respond(p_id text, p_expected timestamptz, p_outcome text, p_comment text)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare who text := public.decision_who('ceo'); sw deal_desk_private.decision_switches; r public.decisions;
  oc text := lower(btrim(coalesce(p_outcome, ''))); cm text := btrim(coalesce(p_comment, '')); resp jsonb; o jsonb; v_at timestamptz;
begin
  select * into sw from deal_desk_private.decision_switches s where s.id;
  if not coalesce(sw.ceo_may_respond, false) then
    raise exception using errcode = '42501', message = 'Responding in the tracker is switched off until the owner decides who may approve and whether a response is binding. Nothing was saved.';
  end if;
  if oc not in ('approve', 'decline', 'discuss') then
    raise exception using errcode = '22023', message = 'Choose Approve, Decline or Discuss.';
  end if;
  if length(cm) > 2000 then raise exception using errcode = '22023', message = format('The comment is %s characters; keep it to 2000.', length(cm)); end if;
  r := public.decision_lock(p_id, p_expected);
  if r.status not in ('open', 'reopened') then
    raise exception using errcode = 'DD011', message = public.decision_state(r.status, 'responded to');
  end if;
  v_at := clock_timestamp();
  resp := jsonb_build_object('outcome', oc, 'comment', cm, 'byName', who);
  if coalesce(sw.ceo_response_binding, false) then
    o := jsonb_build_object('outcome', oc, 'decisionMaker', who, 'decidedOn', to_char(current_date, 'YYYY-MM-DD'), 'rationale', cm, 'nextAction', '', 'via', 'ceo-response');
    update public.decisions set status = 'decided',
           doc = doc || jsonb_build_object('lastResponse', resp || jsonb_build_object('at', v_at), 'outcome', o || jsonb_build_object('at', v_at, 'byName', who)),
           updated_at = v_at, updated_by = auth.uid() where id = r.id;
    perform public.decision_event(r.id, 'response', resp, v_at);
    perform public.decision_event(r.id, 'decided', o || jsonb_build_object('byName', who), v_at + interval '1 microsecond');
  else
    update public.decisions set doc = doc || jsonb_build_object('lastResponse', resp || jsonb_build_object('at', v_at)),
           updated_at = v_at, updated_by = auth.uid() where id = r.id;
    perform public.decision_event(r.id, 'response', resp, v_at);
  end if;
  return public.decision_answer(array[r.id]);
end $$;

-- Logins call these (each checks the role itself); anon and the service key don't.
do $grants$ declare f text; begin
  foreach f in array array['public.decision_request(text, jsonb)', 'public.decision_edit(text, timestamptz, jsonb)',
    'public.decision_record(text, timestamptz, jsonb)', 'public.decision_reopen(text, timestamptz, text)',
    'public.decision_supersede(text, timestamptz, jsonb, text)', 'public.decision_withdraw(text, timestamptz, text)',
    'public.decision_respond(text, timestamptz, text, text)'] loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $grants$;

-- ---------- a backup's decisions, restored (service key only) ----------
-- Adds the rows given that aren't here, with their own ids, times and people; never changes or removes a row. p_table:
-- 'decisions' (each deal in the tracker, no id in the trash), 'decision_events' (each request here),
-- 'archived_decisions' (each named trash entry open here, for that deal; needs 0012), 'archived_decision_events'.
-- Every created_by / updated_by must be a login in this project, or empty. Returns how many rows were added.
create or replace function public.restore_decisions(p_table text, p_rows jsonb)
returns integer
language plpgsql security definer
set search_path = public
as $$
declare n integer;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'restore_decisions: the rows must be a list' using errcode = '22023'; end if;
  if exists (select 1 from jsonb_to_recordset(p_rows) as r(created_by uuid, updated_by uuid)
             where (r.created_by is not null and not exists (select 1 from auth.users u where u.id = r.created_by))
                or (r.updated_by is not null and not exists (select 1 from auth.users u where u.id = r.updated_by))) then
    raise exception 'restore_decisions: created_by and updated_by must be logins in this project, or empty' using errcode = '23503';
  end if;
  if p_table = 'decisions' then
    if exists (select 1 from jsonb_to_recordset(p_rows) as r(deal_id text) where not exists (select 1 from public.deals d where d.id = r.deal_id)) then
      raise exception 'restore_decisions: every decision''s deal must be in the tracker' using errcode = '23503';
    end if;
    if exists (select 1 from jsonb_to_recordset(p_rows) as r(id text) where exists (select 1 from public.archived_decisions a where a.id = r.id)) then
      raise exception 'restore_decisions: a decision with that id is in the trash' using errcode = 'DD006';
    end if;
    insert into public.decisions (id, deal_id, status, doc, created_at, created_by, updated_at, updated_by)
      select r.id, r.deal_id, r.status, r.doc, r.created_at, r.created_by, r.updated_at, r.updated_by
      from jsonb_to_recordset(p_rows) as r(id text, deal_id text, status text, doc jsonb, created_at timestamptz, created_by uuid, updated_at timestamptz, updated_by uuid)
      on conflict (id) do nothing;
  elsif p_table = 'decision_events' then
    if exists (select 1 from jsonb_to_recordset(p_rows) as r(decision_id text) where not exists (select 1 from public.decisions x where x.id = r.decision_id)) then
      raise exception 'restore_decisions: every event''s request must be here' using errcode = '23503';
    end if;
    insert into public.decision_events (id, decision_id, kind, doc, created_at, created_by)
      select r.id, r.decision_id, r.kind, r.doc, r.created_at, r.created_by
      from jsonb_to_recordset(p_rows) as r(id text, decision_id text, kind text, doc jsonb, created_at timestamptz, created_by uuid)
      on conflict (id) do nothing;
  elsif p_table = 'archived_decisions' then
    if exists (select 1 from jsonb_to_recordset(p_rows) as r(deal_id text, archive_id text)
               where not exists (select 1 from public.archives a where a.id = r.archive_id and a.kind = 'deal' and a.record_id = r.deal_id and a.restored_at is null)) then
      raise exception 'restore_decisions: every row must name the open trash entry of its deal' using errcode = '23503';
    end if;
    if exists (select 1 from jsonb_to_recordset(p_rows) as r(id text) where exists (select 1 from public.decisions x where x.id = r.id)) then
      raise exception 'restore_decisions: a decision with that id is in the tracker' using errcode = 'DD004';
    end if;
    insert into public.archived_decisions (id, deal_id, status, doc, created_at, created_by, updated_at, updated_by, archive_id)
      select r.id, r.deal_id, r.status, r.doc, r.created_at, r.created_by, r.updated_at, r.updated_by, r.archive_id
      from jsonb_to_recordset(p_rows) as r(id text, deal_id text, status text, doc jsonb, created_at timestamptz, created_by uuid, updated_at timestamptz, updated_by uuid, archive_id text)
      on conflict (id) do nothing;
  elsif p_table = 'archived_decision_events' then
    if exists (select 1 from jsonb_to_recordset(p_rows) as r(decision_id text, archive_id text)
               where not exists (select 1 from public.archived_decisions a where a.id = r.decision_id and a.archive_id = r.archive_id)) then
      raise exception 'restore_decisions: every event''s request must be in the same trash entry' using errcode = '23503';
    end if;
    insert into public.archived_decision_events (id, decision_id, kind, doc, created_at, created_by, archive_id)
      select r.id, r.decision_id, r.kind, r.doc, r.created_at, r.created_by, r.archive_id
      from jsonb_to_recordset(p_rows) as r(id text, decision_id text, kind text, doc jsonb, created_at timestamptz, created_by uuid, archive_id text)
      on conflict (id) do nothing;
  else
    raise exception 'restore_decisions: unknown table %', p_table using errcode = '22023';
  end if;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.restore_decisions(text, jsonb) from public, anon, authenticated;
grant execute on function public.restore_decisions(text, jsonb) to service_role;

-- ---------- the trash (0012): a deal's decisions go with it and come back with it ----------
-- 0012 moves a deal by writing it to public.archived_deals (and back by deleting it from there, after the deal is in
-- the tracker again). These two triggers follow those rows, so 0012's functions are untouched. A deal written there by
-- a backup's restore (the deal isn't in the tracker) takes any request still pointing at it into the trash too.
create or replace function public.decisions_trash_in()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  -- wait for a decision being recorded on this deal right now (then this sees its event), and lock the requests
  perform 1 from public.decisions x where x.deal_id = new.id order by x.id for update;
  if not found then return null; end if;
  insert into deal_desk_private.decision_moving (txid) values (txid_current()) on conflict (txid) do nothing;
  with moved as (delete from public.decision_events e where e.decision_id in (select x.id from public.decisions x where x.deal_id = new.id) returning e.*)
  insert into public.archived_decision_events (id, decision_id, kind, doc, created_at, created_by, archive_id)
  select m.id, m.decision_id, m.kind, m.doc, m.created_at, m.created_by, new.archive_id from moved m;
  with moved as (delete from public.decisions x where x.deal_id = new.id returning x.*)
  insert into public.archived_decisions (id, deal_id, status, doc, created_at, created_by, updated_at, updated_by, archive_id)
  select m.id, m.deal_id, m.status, m.doc, m.created_at, m.created_by, m.updated_at, m.updated_by, new.archive_id from moved m;
  delete from deal_desk_private.decision_moving where txid = txid_current();
  return null;
end $$;
revoke all on function public.decisions_trash_in() from public, anon, authenticated, service_role;

create or replace function public.decisions_trash_out()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare clash text[];
begin
  if not exists (select 1 from public.archived_decisions a where a.archive_id = old.archive_id and a.deal_id = old.id) then return null; end if;
  select array_agg(x) into clash from (
    select 'decision ' || a.id as x from public.archived_decisions a join public.decisions l using (id) where a.archive_id = old.archive_id and a.deal_id = old.id
    union all select 'decision event ' || a.id from public.archived_decision_events a join public.decision_events l using (id)
      where a.archive_id = old.archive_id and a.decision_id in (select d.id from public.archived_decisions d where d.archive_id = old.archive_id and d.deal_id = old.id)) c;
  if clash is not null then
    raise exception using errcode = 'DD004',
      message = 'This deal can''t be restored: a decision request with one of the same ids is already in the tracker. Nothing was changed.',
      detail = array_to_string(clash[1:20], ', ');
  end if;
  insert into public.decisions (id, deal_id, status, doc, created_at, created_by, updated_at, updated_by)
  select a.id, a.deal_id, a.status, a.doc, a.created_at, a.created_by, a.updated_at, a.updated_by
    from public.archived_decisions a where a.archive_id = old.archive_id and a.deal_id = old.id;
  insert into public.decision_events (id, decision_id, kind, doc, created_at, created_by)
  select a.id, a.decision_id, a.kind, a.doc, a.created_at, a.created_by
    from public.archived_decision_events a
   where a.archive_id = old.archive_id and a.decision_id in (select d.id from public.archived_decisions d where d.archive_id = old.archive_id and d.deal_id = old.id);
  delete from public.archived_decision_events a
   where a.archive_id = old.archive_id and a.decision_id in (select d.id from public.archived_decisions d where d.archive_id = old.archive_id and d.deal_id = old.id);
  delete from public.archived_decisions a where a.archive_id = old.archive_id and a.deal_id = old.id;
  return null;
end $$;
revoke all on function public.decisions_trash_out() from public, anon, authenticated, service_role;

do $trash$ begin
  if to_regclass('public.archived_deals') is not null then
    drop trigger if exists decisions_to_trash on public.archived_deals;
    create trigger decisions_to_trash after insert on public.archived_deals for each row execute function public.decisions_trash_in();
    drop trigger if exists decisions_from_trash on public.archived_deals;
    create trigger decisions_from_trash after delete on public.archived_deals for each row execute function public.decisions_trash_out();
  end if;
end $trash$;

-- Ask the API to read the new functions and tables now (it keeps a list, refreshed on this signal as the commit lands),
-- so a page open at this moment doesn't find them missing for a few seconds. Harmless where nothing is listening.
notify pgrst, 'reload schema';

commit;
