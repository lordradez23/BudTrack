-- Set when someone budgets from money as it arrives instead of a monthly amount.
alter table public.settings add column cash jsonb
  check (cash is null or (jsonb_typeof(cash) = 'object' and pg_column_size(cash) < 500));
