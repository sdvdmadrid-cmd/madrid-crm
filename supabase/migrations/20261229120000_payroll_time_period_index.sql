-- Support pay-period scans by clock_in (tenant isolated).
create index if not exists payroll_time_entries_tenant_clock_in_idx
  on public.payroll_time_entries (tenant_id, clock_in desc)
  where clock_in is not null;

create index if not exists payroll_time_entries_tenant_unlinked_period_idx
  on public.payroll_time_entries (tenant_id, employee_id, clock_in)
  where pay_run_item_id is null and status in ('submitted', 'approved');