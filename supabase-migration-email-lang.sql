-- 신청한 언어(ko/en). 이메일 안내를 이 언어로 보낸다. (여러 번 실행해도 안전하다)
-- Supabase 대시보드 → SQL Editor → New query → 전체 붙여넣고 Run
alter table public.applications add column if not exists lang text;
notify pgrst, 'reload schema';
