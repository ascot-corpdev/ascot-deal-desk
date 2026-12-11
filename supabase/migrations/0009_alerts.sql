-- Opportunity alerts (Deals): keeps the alert recipient list and the record of sent alerts away from the CEO login.
-- The recipient list is settings row "alerts" (doc {recipients: [{name, email}]}, table from 0004); each sent alert is
-- a note of kind "Alert" on the deal (written by the deal-alert function with the service role, holding the
-- addresses it went to). Until now every login could read every settings row and every note. After this:
--   - settings row "alerts": Corp Dev logins only (read and write); other rows unchanged (every login reads);
--   - notes of kind "Alert": Corp Dev logins only; every other note unchanged.
-- The function and the weekly digest use the service role, so they're unaffected. Run once after 0004 and 0005;
-- safe to rerun. Without it the site still works, but the CEO login could read the list through the database API.

drop policy if exists "read: any login" on public.settings;
create policy "read: any login" on public.settings
  for select to authenticated
  using (public.app_role() is not null and (id <> 'alerts' or public.app_role() = 'corpdev'));

drop policy if exists "read: any login" on public.notes;
create policy "read: any login" on public.notes
  for select to authenticated
  using (public.app_role() is not null and (coalesce(notes.doc->>'kind', '') <> 'Alert' or public.app_role() = 'corpdev'));

revoke all on public.settings, public.notes from anon;
