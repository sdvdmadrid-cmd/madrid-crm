begin;

-- CAD 2D satellite module. Geometry lives here only — never in estimates.items.

create table if not exists public.cad_drawings (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  title text not null default 'Untitled plan',
  unit_system text not null default 'imperial'
    check (unit_system in ('imperial', 'metric')),
  template_key text not null default '',
  status text not null default 'active'
    check (status in ('active', 'archived')),
  current_revision_id uuid,
  client_id uuid,
  job_id uuid,
  estimate_id uuid,
  created_by uuid,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists cad_drawings_tenant_updated_idx
  on public.cad_drawings (tenant_id, updated_at desc);

create index if not exists cad_drawings_tenant_status_idx
  on public.cad_drawings (tenant_id, status);

create table if not exists public.cad_revisions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  drawing_id uuid not null references public.cad_drawings(id) on delete cascade,
  revision_no integer not null default 1,
  geometry jsonb not null default '{}'::jsonb,
  created_by uuid,
  created_at timestamptz not null default timezone('utc', now()),
  unique (drawing_id, revision_no)
);

create index if not exists cad_revisions_drawing_idx
  on public.cad_revisions (tenant_id, drawing_id, revision_no desc);

create table if not exists public.cad_takeoffs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  drawing_id uuid not null references public.cad_drawings(id) on delete cascade,
  revision_id uuid not null references public.cad_revisions(id) on delete cascade,
  label text not null default '',
  qty numeric(14,4) not null default 0,
  unit text not null default 'sq_ft',
  waste_pct numeric(6,2) not null default 0,
  source_shape_ids jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists cad_takeoffs_revision_idx
  on public.cad_takeoffs (tenant_id, revision_id);

alter table public.cad_drawings enable row level security;
alter table public.cad_drawings force row level security;
alter table public.cad_revisions enable row level security;
alter table public.cad_revisions force row level security;
alter table public.cad_takeoffs enable row level security;
alter table public.cad_takeoffs force row level security;

drop policy if exists cad_drawings_tenant on public.cad_drawings;
create policy cad_drawings_tenant on public.cad_drawings
  for all using (public.safe_can_access_tenant(tenant_id))
  with check (public.safe_can_access_tenant(tenant_id));

drop policy if exists cad_revisions_tenant on public.cad_revisions;
create policy cad_revisions_tenant on public.cad_revisions
  for all using (public.safe_can_access_tenant(tenant_id))
  with check (public.safe_can_access_tenant(tenant_id));

drop policy if exists cad_takeoffs_tenant on public.cad_takeoffs;
create policy cad_takeoffs_tenant on public.cad_takeoffs
  for all using (public.safe_can_access_tenant(tenant_id))
  with check (public.safe_can_access_tenant(tenant_id));

insert into public.platform_feature_flags (key, enabled, description)
values (
  'feature_cad_2d',
  true,
  'Enable CAD 2D drawing pages and APIs.'
)
on conflict (key) do nothing;

notify pgrst, 'reload schema';

commit;
