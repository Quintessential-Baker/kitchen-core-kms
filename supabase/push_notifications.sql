-- supabase/push_notifications.sql — iPhone / iPad push alerts for Kitchen Core.
-- Run once in the Supabase SQL Editor (safe to run again).
-- Then deploy supabase/functions/core-daily-alerts and schedule it (see docs/IOS_APP_SETUP.md).

create table if not exists public.core_push_devices (
  token text primary key,                 -- APNs device token
  platform text not null default 'ios',
  device_name text default '',            -- "iPhone" or "iPad"
  updated_at timestamptz default now()
);

-- No direct client access: the app saves its token through the function below, and only the
-- core-daily-alerts Edge Function (service-role key) reads the list.
alter table public.core_push_devices enable row level security;
revoke all on public.core_push_devices from anon, authenticated;

create or replace function public.core_register_push_device(
  p_token text, p_platform text, p_device_name text default ''
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  -- APNs tokens are 64 hex characters today; allow some room for longer ones.
  if p_token is null or p_token !~ '^[0-9a-fA-F]{64,200}$' then
    return jsonb_build_object('ok', false, 'error', 'bad_token');
  end if;
  if p_platform not in ('ios') then
    return jsonb_build_object('ok', false, 'error', 'bad_platform');
  end if;
  insert into public.core_push_devices (token, platform, device_name, updated_at)
  values (lower(p_token), p_platform, left(coalesce(p_device_name, ''), 40), now())
  on conflict (token) do update
    set platform = excluded.platform, device_name = excluded.device_name, updated_at = now();
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.core_register_push_device(text, text, text) from public;
grant execute on function public.core_register_push_device(text, text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Schedule (optional step: do it after the Edge Function is deployed).
-- 1. Database → Extensions: turn on pg_cron and pg_net.
-- 2. Replace YOUR-PROJECT-REF and YOUR-CRON-SECRET below (the same value you saved as the
--    CRON_SECRET Edge Function secret), then run this block.
-- Times are UTC: 12:00 UTC is 7:00 AM in Butler in winter (8:00 AM in summer),
-- and 18:00 UTC is 1:00 PM in winter (2:00 PM in summer).
-- ---------------------------------------------------------------------------
-- select vault.create_secret('YOUR-CRON-SECRET', 'core_cron_secret');
--
-- select cron.schedule('core-alerts-morning', '0 12 * * *', $$
--   select net.http_post(
--     url := 'https://YOUR-PROJECT-REF.supabase.co/functions/v1/core-daily-alerts?run=morning',
--     headers := jsonb_build_object('Content-Type', 'application/json',
--       'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'core_cron_secret')),
--     body := '{}'::jsonb);
-- $$);
--
-- select cron.schedule('core-alerts-afternoon', '0 18 * * *', $$
--   select net.http_post(
--     url := 'https://YOUR-PROJECT-REF.supabase.co/functions/v1/core-daily-alerts?run=afternoon',
--     headers := jsonb_build_object('Content-Type', 'application/json',
--       'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'core_cron_secret')),
--     body := '{}'::jsonb);
-- $$);
