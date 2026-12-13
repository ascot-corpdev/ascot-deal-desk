-- ============================================================================================================
-- TEST ONLY. Stand-ins for what a Supabase project already has before any deal desk migration runs.
--
-- tests/db/harness.mjs applies this file, as the cluster's bootstrap superuser (named supabase_admin, as on
-- Supabase), to a throwaway Postgres it has just created on this machine. NEVER run it against a real project:
-- a real Supabase project already has every one of these, done properly, and this file would damage it.
--
-- What is here, and how close it is to Supabase (see also tests/README.md, "Database tests"):
--   roles        anon, authenticated, service_role (nologin, noinherit; service_role bypasses row-level security),
--                authenticator (the login PostgREST uses, which switches to one of the three), and postgres (the
--                role the SQL editor and `supabase db push` run as: not a superuser, owns the database).
--   grants       Supabase's default privileges: everything postgres creates in schema public is granted in full to
--                anon, authenticated and service_role (tables, functions, sequences). This is why the migrations
--                revoke from anon, and why row-level security, not grants, is what keeps logins out.
--   auth         schema auth with a minimal auth.users (the columns the tests use, not GoTrue's full table) and
--                auth.uid(), auth.role(), auth.jwt() written as Supabase writes them: they read the request settings
--                PostgREST sets for each request ("request.jwt.claims", and the older "request.jwt.claim.sub").
--   realtime     the supabase_realtime publication, empty and owned by postgres. Nothing streams from it here.
--   cron, net,   only for supabase/digest_schedule.sql (no migration uses them): cron.schedule / cron.unschedule /
--   vault        cron.job / cron.job_run_details (pg_cron), net.http_post (pg_net) and vault.create_secret /
--                vault.update_secret / vault.decrypted_secrets (Supabase Vault). Each stub records what it was asked to do and does
--                nothing else: no job ever runs on a timer, no request ever leaves the machine, nothing is
--                encrypted (Vault keeps the secret as plain text here).
--
-- Not stood in for, because nothing in supabase/ uses them: storage, realtime's own schema and its authorisation,
-- GoTrue's other tables (sessions, identities, ...), graphql, the extensions schema, statement timeouts per role.
-- Where this file is not sure what Supabase does, the comment says so.
-- ============================================================================================================

-- ---------- roles ----------
-- On Supabase, postgres has been a non-superuser since the Postgres 15 images, with createrole, createdb,
-- replication and bypassrls (unsure whether every project has exactly these attributes).
create role postgres login createrole createdb replication bypassrls;
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;
create role authenticator login noinherit;
grant anon, authenticated, service_role to authenticator;
grant anon, authenticated, service_role to postgres;

-- postgres owns the database, so it owns schema public (owned by pg_database_owner) and can create the publication.
alter database postgres owner to postgres;

-- ---------- default privileges in schema public ----------
grant usage on schema public to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on tables    to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on sequences to anon, authenticated, service_role;

-- ---------- auth ----------
create schema auth;
grant usage on schema auth to anon, authenticated, service_role, postgres;

-- A minimal auth.users: GoTrue's real table has many more columns. The migrations only reference auth.users (id).
create table auth.users (
  instance_id        uuid,
  id                 uuid primary key,
  aud                varchar(255) default 'authenticated',
  role               varchar(255) default 'authenticated',
  email              varchar(255),
  encrypted_password varchar(255),
  email_confirmed_at timestamptz,
  raw_app_meta_data  jsonb default '{}'::jsonb,
  raw_user_meta_data jsonb default '{}'::jsonb,
  banned_until       timestamptz,
  is_anonymous       boolean not null default false,
  created_at         timestamptz default now(),
  updated_at         timestamptz default now()
);
-- On Supabase, postgres can read auth.users and reference it (the SQL editor can); logins and the API cannot.
grant all on auth.users to postgres;

-- As Supabase defines them: the claims come from the request settings PostgREST sets ("request.jwt.claims", a JSON
-- object; older PostgREST versions also set "request.jwt.claim.sub" and friends, which Supabase still reads first).
create or replace function auth.uid() returns uuid
language sql stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;

create or replace function auth.role() returns text
language sql stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role')
  )::text
$$;

create or replace function auth.jwt() returns jsonb
language sql stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')
  )::jsonb
$$;
grant execute on function auth.uid(), auth.role(), auth.jwt() to anon, authenticated, service_role, postgres;

-- ---------- realtime ----------
-- Supabase creates the publication empty; tables join it with "alter publication supabase_realtime add table".
set role postgres;
create publication supabase_realtime;
reset role;

-- ---------- pg_cron stand-in (supabase/digest_schedule.sql only) ----------
-- The real extension is created with "create extension pg_cron"; the harness leaves that line out of the script
-- (there is no extension to create here) and these take its place. Jobs are recorded, never run on a timer: a test
-- runs a job's command itself when it wants to see what it does.
create schema cron;
grant usage on schema cron to postgres;
create table cron.job (
  jobid    bigint generated always as identity primary key,
  schedule text not null,
  command  text not null,
  nodename text not null default 'localhost',
  nodeport int not null default 5432,
  database text not null default current_database(),
  username text not null default current_user,
  active   boolean not null default true,
  jobname  text
);
create unique index job_jobname_username_idx on cron.job (jobname, username);
create table cron.job_run_details (
  jobid          bigint,
  runid          bigint generated always as identity primary key,
  job_pid        int,
  database       text,
  username       text,
  command        text,
  status         text,
  return_message text,
  start_time     timestamptz,
  end_time       timestamptz
);
grant select on cron.job, cron.job_run_details to postgres;

-- pg_cron 1.3 and later: scheduling a job under a name that exists replaces that job's schedule and command.
-- Only the shape of the schedule is checked here (five fields), not every rule pg_cron applies.
create or replace function cron.schedule(job_name text, schedule text, command text) returns bigint
language plpgsql security definer set search_path = cron
as $$
declare id bigint;
begin
  if array_length(regexp_split_to_array(btrim(schedule), '\s+'), 1) <> 5 then
    raise exception 'invalid schedule: %', schedule;
  end if;
  insert into cron.job (schedule, command, jobname, username)
  values (schedule, command, job_name, session_user)
  on conflict (jobname, username) do update set schedule = excluded.schedule, command = excluded.command
  returning jobid into id;
  return id;
end $$;

create or replace function cron.unschedule(job_name text) returns boolean
language plpgsql security definer set search_path = cron
as $$
begin
  delete from cron.job where jobname = job_name and username = session_user;
  if not found then raise exception 'could not find valid entry for job ''%''', job_name; end if;
  return true;
end $$;
revoke all on function cron.schedule(text, text, text), cron.unschedule(text) from public;
grant execute on function cron.schedule(text, text, text), cron.unschedule(text) to postgres;

-- ---------- pg_net stand-in ----------
-- net.http_post queues a request and returns its id, as pg_net does; here the queue is the whole story: nothing is
-- ever sent. The signature and defaults follow pg_net 0.x (unsure whether every version's defaults are these).
create schema net;
grant usage on schema net to postgres;
create table net.http_request_queue (
  id                   bigint generated always as identity primary key,
  method               text not null,
  url                  text not null,
  headers              jsonb not null,
  body                 bytea,
  timeout_milliseconds int not null
);
grant select on net.http_request_queue to postgres;

create or replace function net.http_post(
  url text,
  body jsonb default '{}'::jsonb,
  params jsonb default '{}'::jsonb,
  headers jsonb default '{"Content-Type": "application/json"}'::jsonb,
  timeout_milliseconds int default 5000
) returns bigint
language plpgsql security definer set search_path = net
as $$
declare id bigint;
begin
  insert into net.http_request_queue (method, url, headers, body, timeout_milliseconds)
  values ('POST', url, headers, convert_to(body::text, 'UTF8'), timeout_milliseconds)
  returning http_request_queue.id into id;
  return id;
end $$;
revoke all on function net.http_post(text, jsonb, jsonb, jsonb, int) from public;
grant execute on function net.http_post(text, jsonb, jsonb, jsonb, int) to postgres;

-- ---------- Supabase Vault stand-in ----------
-- Real Vault encrypts the secret; this keeps it as plain text in a throwaway database. Real Vault also refuses a
-- second secret with the same name (a unique index on name); this stand-in does the same (fairly sure, not certain).
create schema vault;
grant usage on schema vault to postgres;
create table vault.secrets (
  id          uuid primary key default gen_random_uuid(),
  name        text,
  description text not null default '',
  secret      text not null,
  key_id      uuid,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index secrets_name_idx on vault.secrets (name) where name is not null;

create or replace view vault.decrypted_secrets as
  select id, name, description, secret, secret as decrypted_secret, key_id, created_at, updated_at from vault.secrets;
grant select on vault.decrypted_secrets to postgres;

create or replace function vault.create_secret(new_secret text, new_name text default null, new_description text default '', new_key_id uuid default null)
returns uuid
language plpgsql security definer set search_path = vault
as $$
declare id uuid;
begin
  insert into vault.secrets (secret, name, description, key_id)
  values (new_secret, new_name, coalesce(new_description, ''), new_key_id)
  returning secrets.id into id;
  return id;
end $$;
revoke all on function vault.create_secret(text, text, text, uuid) from public;
grant execute on function vault.create_secret(text, text, text, uuid) to postgres;

-- Supabase Vault's vault.update_secret(secret_id, new_secret, new_name, new_description, new_key_id): changes what is
-- given, leaves the rest (fairly sure of the signature and defaults, as Supabase's documentation shows them).
create or replace function vault.update_secret(secret_id uuid, new_secret text default null, new_name text default null, new_description text default null, new_key_id uuid default null)
returns void
language plpgsql security definer set search_path = vault
as $$
begin
  update vault.secrets set secret = coalesce(new_secret, secret), name = coalesce(new_name, name), description = coalesce(new_description, description),
    key_id = coalesce(new_key_id, key_id), updated_at = now()
  where id = secret_id;
end $$;
revoke all on function vault.update_secret(uuid, text, text, text, uuid) from public;
grant execute on function vault.update_secret(uuid, text, text, text, uuid) to postgres;
