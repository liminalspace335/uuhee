-- ============================================================
-- 유유히 — application_items 의 신청건 참조 복구
-- Supabase 대시보드 → SQL Editor → New query → 전체 붙여넣고 Run
-- (여러 번 실행해도 안전합니다)
--
-- 배경: supabase-schema-columns.sql 은 application_items 를
--   create table if not exists ... application_id bigint references applications(id) on delete cascade
-- 로 선언한다. 그런데 `if not exists` 는 테이블이 이미 있으면 통째로 건너뛴다.
-- 이 테이블은 그 줄이 추가되기 전에 이미 만들어져 있었고, 그래서 제약이 한 번도 걸리지 않았다.
-- 실제 DB 에는 PK 만 있었다.
--
-- 결과: 어드민에서 신청을 지워도 그 신청의 용량별 수량(application_items)이 안 지워지고
-- 고아 행으로 남았다. 2026-12-16 기준 이미 없는 신청(2·3·7번 등)의 행까지 쌓여 있었다.
--
-- 이 파일은 고아 행을 먼저 지우고(제약이 걸리려면 필수) 제약을 추가한다.
-- ============================================================

-- 1) 고아 행 정리 — 참조하는 신청건이 없는 항목
delete from application_items ai
where ai.application_id is null
   or not exists (select 1 from applications a where a.id = ai.application_id);

-- 2) 제약 추가 (이름을 고정해 두 번 실행해도 중복되지 않게 한다)
alter table application_items
  drop constraint if exists application_items_application_id_fkey;

alter table application_items
  add constraint application_items_application_id_fkey
  foreign key (application_id) references applications(id) on delete cascade;

notify pgrst, 'reload schema';
