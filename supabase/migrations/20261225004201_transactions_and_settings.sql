create table public.transactions (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 64),
  category text not null check (category in ('home', 'groceries', 'eating', 'transport', 'shopping', 'fun', 'health', 'other', 'income', 'transfer')),
  cents bigint not null check (cents > 0 and cents <= 99999999999),
  note text not null default '' check (char_length(note) <= 200),
  date date not null,
  deleted boolean not null default false, -- tombstone, so other devices learn about deletions
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);
create index transactions_sync_idx on public.transactions (user_id, updated_at);

create table public.settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  budgets jsonb not null default '{}' check (jsonb_typeof(budgets) = 'object' and pg_column_size(budgets) < 4000),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  reset_at timestamptz, -- set by "Delete everything"; devices drop local entries when it changes
  updated_at timestamptz not null default now()
);

create function public.touch_updated_at() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;
revoke execute on function public.touch_updated_at() from public, anon, authenticated;
create trigger touch before insert or update on public.transactions for each row execute function public.touch_updated_at();
create trigger touch before insert or update on public.settings for each row execute function public.touch_updated_at();

alter table public.transactions enable row level security;
alter table public.settings enable row level security;
create policy "Own transactions" on public.transactions for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Own settings" on public.settings for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

revoke all on public.transactions, public.settings from anon, authenticated;
grant select, insert, update, delete on public.transactions, public.settings to authenticated;
