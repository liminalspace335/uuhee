-- ============================================================
-- 유유히 — 옛 설정표(app_config) 잠그기
-- Supabase 대시보드 → SQL Editor → New query → 전체 붙여넣고 Run
--
-- 지금은 쓰지 않는 표인데 누구나 읽고 고칠 수 있게 열려 있었다.
-- 접근 규칙만 지운다(RLS 가 켜져 있어 규칙이 없으면 아무도 못 연다). 데이터는 그대로 둔다.
-- 여러 번 실행해도 괜찮다.
-- ============================================================
alter table public.app_config enable row level security;
drop policy if exists config_read   on public.app_config;
drop policy if exists config_insert on public.app_config;
drop policy if exists config_update on public.app_config;

-- 결과에 "0" 이 나오면 잠긴 것이다.
select count(*) as "남은 접근 규칙" from pg_policies
 where schemaname = 'public' and tablename = 'app_config';
