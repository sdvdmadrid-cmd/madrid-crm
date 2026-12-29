-- Stop a signed-in admin from moving a profile to another company or changing its role.
-- The service role used by the Next.js app can still update profiles.

begin;

create or replace function public.protect_profile_identity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_role text;
begin
  if coalesce(auth.role(), '') = 'service_role' then
    return new;
  end if;

  caller_role := lower(coalesce(auth.jwt() -> 'app_metadata' ->> 'role', ''));
  if caller_role = 'super_admin' then
    return new;
  end if;

  if new.tenant_id is distinct from old.tenant_id then
    raise exception 'tenant_id cannot be changed';
  end if;

  if new.role is distinct from old.role then
    raise exception 'role cannot be changed';
  end if;

  return new;
end;
$$;

drop trigger if exists profiles_protect_identity on public.profiles;
create trigger profiles_protect_identity
  before update on public.profiles
  for each row
  execute function public.protect_profile_identity();

notify pgrst, 'reload schema';

commit;
