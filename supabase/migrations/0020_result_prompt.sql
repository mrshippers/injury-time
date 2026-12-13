-- 0020: the score prompt. After a game with no score, the manager and coaches
-- are asked for it once an evening (api/cron/result-prompt). On by default;
-- each person can turn it off in their notification settings.
alter table public.notification_prefs
  add column if not exists result_prompt boolean not null default true;
