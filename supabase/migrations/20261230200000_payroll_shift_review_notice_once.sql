-- One "clock-out time needed" notice per shift, even if two jobs run at the same time.
create unique index if not exists payroll_reminders_shift_review_once_idx
  on public.payroll_reminders (tenant_id, (metadata ->> 'timeEntryId'))
  where reminder_type = 'missing_hours' and (metadata ->> 'timeEntryId') is not null;
