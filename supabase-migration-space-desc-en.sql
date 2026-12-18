-- ============================================================
-- 유유히 — 지점 공간 설명의 영어 칸 추가
-- Supabase 대시보드 → SQL Editor → New query → 전체 붙여넣고 Run
-- 칸만 더한다. 기존 데이터는 그대로다. 여러 번 실행해도 괜찮다.
-- ============================================================
alter table public.branches add column if not exists space_desc_en text;
notify pgrst, 'reload schema';

-- 결과에 "space_desc_en" 이 나오면 끝난 것이다.
select column_name as "추가된 칸" from information_schema.columns
 where table_schema = 'public' and table_name = 'branches' and column_name = 'space_desc_en';
