-- Persist the roles the app already distinguishes.
-- Unknown roles are rejected in application code and are not stored as worker.
-- Existing admin/worker rows stay valid.

alter table public.profiles drop constraint if exists profiles_role_check;

alter table public.profiles
  add constraint profiles_role_check
  check (role in ('admin', 'worker', 'owner', 'viewer'));
