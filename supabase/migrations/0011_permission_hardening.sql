-- Permission hardening: five gaps the database tests and reviews found, closed. Nothing changes on screen for anyone.
--   1. Profiles: only a login that has a profile may read the list of people and roles. Until now any signed-in
--      login could, including one whose access had just been removed (until its token ran out, up to an hour).
--   2. CEO questions (where 0005 has been run): a question or follow-up from a login that is not Corp Dev may hold
--      exactly the fields the page sends (kind, text, dealId, createdAt, authorId, authorName, replyTo) and nothing
--      else, so it can't arrive already "marked answered" (closedAt), backdated, or under someone else's name.
--      createdAt must be within a day of the database's clock (a phone whose clock is a few hours out still works),
--      and authorName the login's own display name or username. Corp Dev answering and marking answered: unchanged.
--   3. Signed-in logins lose TRUNCATE on the tables (row-level security doesn't cover TRUNCATE; the page and the
--      database API never use it).
--   4. Anonymous visitors can no longer call app_role() (it only ever told them "no role").
--   5. The trigger functions stamp_update() and log_change() (they stamp a save and write the change history) can't be
--      called by anyone but the owner and the service key. They only run as triggers, and triggers run whatever the
--      caller's privileges, so saves are stamped and logged exactly as before. Re-applied by each run of this file, so
--      running an old copy of 0001 or 0003 and then this file again ends the same way.
-- Run once: after 0010 and before 0012 when following the README's go-live checklist (section 5e). It needs only 0001,
-- so any place in the order ends the same way. Safe to run again. The functions and scripts use the service
-- role and are unaffected. Both sign-in routes read the signed-in login's own profile, which it can still do.
--
-- How to check it worked. For the owner: the README's go-live checklist (section 5e) has one query that checks 0010 to
-- 0013 together and can be pasted as it is. The query below is the same test for this file alone, for someone reading
-- the file: remove the two dashes and the spaces at the start of each line, then run it. Before this file is run every
-- column says false (it never stops with an error). On a project where 0005 was never run, questions_exact_fields is
-- empty instead of true.
-- Verify (SQL editor). Expect one row, every column true:
--   select
--     (select qual from pg_policies where schemaname = 'public' and tablename = 'profiles'
--        and policyname = 'profiles: signed-in read') in ('(app_role() IS NOT NULL)', '(public.app_role() IS NOT NULL)') as profiles_need_a_profile,
--     (select with_check like '%jsonb_object_keys%createdAt%' from pg_policies
--        where schemaname = 'public' and tablename = 'notes' and policyname = 'insert: questions from any login') as questions_exact_fields,
--     not has_function_privilege('anon', 'public.app_role()', 'execute') as anon_cannot_call_app_role,
--     not exists (select 1 from pg_tables where schemaname = 'public'
--        and tablename in ('deals', 'bankers', 'notes', 'profiles', 'history', 'settings')
--        and has_table_privilege('authenticated', format('public.%I', tablename), 'truncate')) as no_truncate_for_logins,
--     not exists (select 1 from pg_proc where oid in (to_regprocedure('public.stamp_update()'), to_regprocedure('public.log_change()'))
--        and (has_function_privilege('authenticated', oid, 'execute') or has_function_privilege('anon', oid, 'execute'))) as trigger_functions_for_triggers_only;
--
-- Roll back (SQL editor). Puts back exactly what 0001, 0003, 0005 and Supabase's defaults had. Nothing is lost: the
-- rules only become as loose as they were before this file. 0010, 0012 and 0013 keep working without it.
-- How: copy the lines from ROLLBACK BEGIN to ROLLBACK END below (those two lines included or not, and nothing above
-- or below them: the short lines of symbols just outside turn the block into a note, and with them it runs without
-- an error and changes nothing), paste them into an empty query in the SQL editor and run it. It is wrapped in begin
-- and commit, so it applies whole or not at all. It worked when the editor shows no error and the Verify query above
-- says false in every column.
/*
-- ROLLBACK BEGIN
begin;
drop policy if exists "profiles: signed-in read" on public.profiles;
create policy "profiles: signed-in read" on public.profiles for select to authenticated using (true);
do $$ begin
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'notes' and policyname = 'insert: questions from any login') then
    drop policy "insert: questions from any login" on public.notes;
    create policy "insert: questions from any login" on public.notes for insert to authenticated with check (
      public.app_role() is not null and notes.doc->>'kind' = 'Question' and notes.doc->>'authorId' = auth.uid()::text
      and length(coalesce(notes.doc->>'text', '')) between 1 and 4000 and not (notes.doc ? 'bankerId')
      and exists (select 1 from public.deals d where d.id = notes.doc->>'dealId')
      and (not (notes.doc ? 'replyTo') or exists (select 1 from public.notes q where q.id = notes.doc->>'replyTo'
           and q.doc->>'kind' = 'Question' and q.doc->>'dealId' = notes.doc->>'dealId')));
  end if;
end $$;
do $$ declare t text; begin
  foreach t in array array['deals', 'bankers', 'notes', 'profiles', 'history', 'settings'] loop
    if to_regclass('public.' || t) is not null then execute format('grant truncate on public.%I to authenticated', t); end if;
  end loop;
end $$;
grant execute on function public.app_role() to anon;
do $$ begin
  if to_regprocedure('public.stamp_update()') is not null then grant execute on function public.stamp_update() to public, anon, authenticated; end if;
  if to_regprocedure('public.log_change()') is not null then grant execute on function public.log_change() to anon, authenticated; end if;
end $$;
commit;
-- ROLLBACK END
*/
--
-- The policies keep the names 0001 and 0005 gave them, as 0009 did: 0001 and 0005 create those names only when they
-- are missing, so running either again on its own leaves these narrower versions in place.

-- One transaction: the whole file applies, or none of it does (with the commit at the end).
begin;

-- ---------- 1. profiles: readable only by a login that has one ----------
-- app_role() reads profiles as its owner (security definer; the owner isn't subject to row-level security), so this
-- policy does not call itself. A login with no profile now reads no profile at all, its own included (it has none).
drop policy if exists "profiles: signed-in read" on public.profiles;
create policy "profiles: signed-in read" on public.profiles
  for select to authenticated using (public.app_role() is not null);

-- ---------- 2. questions: exactly what the page sends ----------
-- The page (postQuestion in web/index.html) inserts {id, doc} with doc =
--   {kind: "Question", text, dealId, createdAt: Date.now(), authorId, authorName, replyTo (follow-ups only)}.
-- Each value is checked for its type; anything else in doc is refused. What stays the asker's choice by design: the
-- text, and which deal. Columns: updated_at and updated_by are stamped by the database; created_at must be the
-- database's own time (its default; within a minute).
-- Replaced only where 0005 has been run: whether the CEO may ask questions at all is 0005's switch, not this file's.
-- (If you run 0005 after this, run this file again.)
do $$
begin
if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'notes'
           and policyname = 'insert: questions from any login') then
drop policy "insert: questions from any login" on public.notes;
create policy "insert: questions from any login" on public.notes
  for insert to authenticated
  with check (
    public.app_role() is not null
    and notes.doc->>'kind' = 'Question'
    and not exists (select 1 from jsonb_object_keys(notes.doc) k                       -- no other field (closedAt included)
                    where k not in ('kind', 'text', 'dealId', 'createdAt', 'authorId', 'authorName', 'replyTo'))
    and jsonb_typeof(notes.doc->'authorId') = 'string'
    and notes.doc->>'authorId' = auth.uid()::text                                      -- only in your own name
    and (not (notes.doc ? 'authorName')                                                -- ...and under your own name
         or (jsonb_typeof(notes.doc->'authorName') = 'string'
             and (notes.doc->>'authorName' = ''
                  or exists (select 1 from public.profiles p where p.id = auth.uid()
                             and notes.doc->>'authorName' in (p.display_name, btrim(p.display_name), p.username)))))
    and jsonb_typeof(notes.doc->'text') = 'string'
    and length(notes.doc->>'text') between 1 and 4000
    and case when jsonb_typeof(notes.doc->'createdAt') = 'number'                     -- milliseconds, within a day of now
             then abs((notes.doc->>'createdAt')::numeric - extract(epoch from now()) * 1000) <= 86400000
             else false end
    and notes.created_at between now() - interval '1 minute' and now() + interval '1 minute'
    and jsonb_typeof(notes.doc->'dealId') = 'string'
    and exists (select 1 from public.deals d where d.id = notes.doc->>'dealId')        -- deals only, one that exists
    and (not (notes.doc ? 'replyTo')                                                   -- a follow-up belongs to a question on the same deal
         or (jsonb_typeof(notes.doc->'replyTo') = 'string'
             and exists (select 1 from public.notes q where q.id = notes.doc->>'replyTo'
                         and q.doc->>'kind' = 'Question' and q.doc->>'dealId' = notes.doc->>'dealId')))
  );
end if;
end $$;

-- ---------- 3. no TRUNCATE for signed-in logins ----------
-- The tables 0001, 0003 and 0004 made (kensho_store never had it). A table that isn't there (0003 not run) is skipped.
do $$
declare t text;
begin
  foreach t in array array['deals', 'bankers', 'notes', 'profiles', 'history', 'settings'] loop
    if to_regclass('public.' || t) is not null then
      execute format('revoke truncate on public.%I from authenticated', t);
    end if;
  end loop;
end $$;

-- ---------- 4. app_role() is for signed-in logins only ----------
revoke execute on function public.app_role() from anon;

-- ---------- 5. the trigger functions run as triggers only ----------
-- Checked by name each run (0003 may not have been run), and run again after any file that replaces them: create or
-- replace keeps a function's grants, so this is the state whichever copy of 0001, 0003, 0010 or 0012 ran last.
do $$
begin
  if to_regprocedure('public.stamp_update()') is not null then
    revoke execute on function public.stamp_update() from public, anon, authenticated;
  end if;
  if to_regprocedure('public.log_change()') is not null then
    revoke execute on function public.log_change() from public, anon, authenticated;
  end if;
end $$;

commit;
