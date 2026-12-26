create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

alter table public.settings add column plans jsonb not null default '[]'
  check (jsonb_typeof(plans) = 'array' and pg_column_size(plans) < 4000);

-- One row per device that asked for reminders. Only real push services are allowed, because the server calls these addresses.
create table public.push_subscriptions (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  endpoint text not null check (char_length(endpoint) <= 1000 and endpoint ~ '^https://(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/'),
  p256dh text not null check (char_length(p256dh) <= 200),
  auth text not null check (char_length(auth) <= 100),
  time_zone text not null check (char_length(time_zone) <= 64),
  primary key (user_id, endpoint)
);
alter table public.push_subscriptions enable row level security;
create policy "Own devices" on public.push_subscriptions for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.push_subscriptions from anon, authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;

create schema private;
revoke all on schema private from public, anon, authenticated;

-- What was already sent, so nobody is reminded twice in a month.
create table private.reminders_sent (
  user_id uuid not null,
  endpoint text not null,
  plan_id text not null,
  month text not null,
  primary key (user_id, endpoint, plan_id, month),
  foreign key (user_id, endpoint) references public.push_subscriptions (user_id, endpoint) on delete cascade
);

-- Generated here so the secrets never appear in the code. The function fills in its key pair on first use.
create table private.push_config (
  only_row boolean primary key default true check (only_row),
  public_key text,
  private_key text,
  cron_secret text not null default gen_random_uuid()::text || gen_random_uuid()::text
);
insert into private.push_config default values;

select cron.schedule('investment-reminders', '5 * * * *', $$
  select net.http_post(
    url := 'https://zoylzivsfdszwweospjz.supabase.co/functions/v1/remind',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select cron_secret from private.push_config)),
    timeout_milliseconds := 60000
  )
$$);
