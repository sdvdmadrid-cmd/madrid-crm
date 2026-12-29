-- Dedicated GPS + geofence result columns for payroll punches (query + maps).
alter table public.payroll_time_entries
  add column if not exists clock_in_latitude numeric(10, 7),
  add column if not exists clock_in_longitude numeric(10, 7),
  add column if not exists clock_in_gps_accuracy numeric(10, 2),
  add column if not exists clock_out_latitude numeric(10, 7),
  add column if not exists clock_out_longitude numeric(10, 7),
  add column if not exists clock_out_gps_accuracy numeric(10, 2),
  add column if not exists clock_in_geofence_status text not null default 'not_checked'
    check (clock_in_geofence_status in (
      'not_checked', 'ok', 'outside', 'missing_gps', 'disabled', 'not_configured'
    )),
  add column if not exists clock_out_geofence_status text not null default 'not_checked'
    check (clock_out_geofence_status in (
      'not_checked', 'ok', 'outside', 'missing_gps', 'disabled', 'not_configured'
    ));

create index if not exists payroll_time_entries_tenant_clock_in_geo_idx
  on public.payroll_time_entries (tenant_id, clock_in_latitude, clock_in_longitude)
  where clock_in_latitude is not null and clock_in_longitude is not null;