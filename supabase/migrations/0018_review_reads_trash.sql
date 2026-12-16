-- 0018: Year in review counts deals that were moved to the trash. Run after 0012 (it refuses to run without it); safe
-- to run again. Nothing is moved, restored, written or removed by this file.
--
-- WHAT IT DOES
--   * Lets Corp Dev logins READ the deals in the trash (public.archived_deals): one row-level security policy, "corp dev
--     reads", that admits a login only while app_role() is 'corpdev', and the select grant to signed-in logins that the
--     policy needs. The page's Year in review and Year wrapped read them (with the trash entry's date and who moved it),
--     so a deal deleted from the tracker still counts in the year's analysis, marked "Deleted <date>".
--   * Nothing else. No login can write archived_deals (only 0012's functions and the service key, as before). The
--     notes and history of a trashed deal (archived_notes, archived_history) and trashed bankers stay unreadable by any
--     login. Deleting from the trash for good is still not built.
--   * The CEO, a login with no profile and anonymous callers read nothing: the CEO and a login with no profile get no
--     rows (the policy), anonymous callers have no grant at all. The CEO never sees the trash, as 0012 promised.
--
-- RUN IT: any time after 0012 (and after 0017 if it is in place; the order between them doesn't matter). Paste the whole
-- file into the SQL editor and run it, as for 0010 to 0017 (README section 5f). If 0012 is ever run again on its own,
-- run 0017 and then this file again after it: 0012 takes the read grant away again.
-- IF IT TIMES OUT: it waits at most two seconds for the table it changes (lock_timeout). If a page load holds it at that
-- moment, the editor shows "canceling statement due to lock timeout": nothing was changed; run the file again.
-- IF IT IS NOT RUN: everything works as after 0012 and 0017. Year in review and Year wrapped simply leave deleted deals
-- out, and Corp Dev's Year in review says so in one line ("Deleted deals aren't included yet: run
-- supabase/migrations/0018_review_reads_trash.sql").
--
-- HOW TO CHECK IT WORKED (SQL editor). For the owner: the README's go-live checklist (section 5f) has one query that
-- checks this file with the others (row 7). The query below is for this file alone:
--   select exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'archived_deals' and policyname = 'corp dev reads' and cmd = 'SELECT')
--      and coalesce(has_table_privilege('authenticated', to_regclass('public.archived_deals'), 'select'), false) as review_reads_trash;
--   Expect: true.
--
-- HOW TO ROLL IT BACK (SQL editor)
-- What it does: removes the policy and the read grant, leaving archived_deals exactly as 0012 made it. What is lost:
-- nothing; Year in review leaves deleted deals out again and says so.
-- How: copy the lines from ROLLBACK BEGIN to ROLLBACK END below (those two lines included or not, and nothing above
-- or below them: the short lines of symbols just outside turn the block into a note, and with them it runs without
-- an error and changes nothing), paste them into an empty query in the SQL editor and run it. It is wrapped in begin
-- and commit, so it applies whole or not at all. It worked when the editor shows no error; the check above then says
-- false. Running it twice is harmless. Roll it back before 0012 (newest first).
/*
-- ROLLBACK BEGIN
begin;
set local lock_timeout = '2s';
do $rb$ begin
  if to_regclass('public.archived_deals') is not null then
    drop policy if exists "corp dev reads" on public.archived_deals;
    revoke select on public.archived_deals from authenticated;
  end if;
end $rb$;
notify pgrst, 'reload schema';
commit;
-- ROLLBACK END
*/

-- One transaction: the whole file applies, or none of it does (with the commit at the end).
begin;
-- Give way to a request that holds the table, rather than wait in line with it: after two seconds the file stops,
-- changing nothing, and can simply be run again.
set local lock_timeout = '2s';

-- ---------- 0012 first ----------
do $req$ begin
  if to_regclass('public.archives') is null or to_regclass('public.archived_deals') is null then
    raise exception 'Run supabase/migrations/0012_archive.sql before 0018_review_reads_trash.sql.' using errcode = 'P0001';
  end if;
end $req$;

-- ---------- Corp Dev reads the deals in the trash (Year in review); nobody else, and nobody writes ----------
drop policy if exists "corp dev reads" on public.archived_deals;
create policy "corp dev reads" on public.archived_deals
  for select to authenticated using (public.app_role() = 'corpdev');
revoke all on public.archived_deals from anon;
grant select on public.archived_deals to authenticated;

notify pgrst, 'reload schema';

commit;
