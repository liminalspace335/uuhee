-- ============================================================
-- 유유히 — Supabase 정규화(컬럼) 스키마
-- ⚠ 이 파일은 예전 버전입니다(application_items 분리, class_branches, concept_media 등 최신
--   구조 반영 안 됨). 최신 스키마는 supabase-schema-columns.sql 을 사용하세요.
--   이 파일은 참고용으로만 남겨두고, 실행하지 않는 것을 권장합니다.
-- ============================================================

-- 단일 설정
create table if not exists site (
  id text primary key default 'uuhee',
  brand text, est text, copy_year text, hero_img text, concept_img text
);
create table if not exists legal (
  id text primary key default 'uuhee',
  company text, ceo text, bizno text, mailorder text, privacy text,
  addr text, tel text, email text, kakao text, hosting text,
  terms_url text, privacy_url text, refund_url text
);

-- 지점
create table if not exists branches (
  id bigint generated always as identity primary key,
  ord int, name text, phone text, addr text, map text, hours text, ig text, fb text, lt text
);

-- 클래스 (branches: 복수 지점 목록은 jsonb 배열)
create table if not exists classes (
  id bigint generated always as identity primary key,
  ord int, tag text, name text, descr text, active boolean, inquiry_only boolean, branches jsonb
);

-- 상세설정 (용량·가격·할인)
create table if not exists details (
  id bigint generated always as identity primary key,
  branch text, cls text, size text, price numeric, discount_type text, discount_val numeric, descr text
);

-- 신청관리 기본값 시간대
create table if not exists slots (
  id bigint generated always as identity primary key,
  branch text, cls text, stime text, cap int
);

-- 협업 로고
create table if not exists partners (
  id bigint generated always as identity primary key,
  ord int, name text, logo text, cover boolean, link text
);

-- 사진
create table if not exists photos (
  id bigint generated always as identity primary key,
  ord int, img text, category text, folder text, title text, descr text, cover boolean, link text
);

-- 사진 폴더
create table if not exists photo_folders (
  id bigint generated always as identity primary key,
  ord int, category text, name text
);

-- 클래스 설정(날짜별 운영)
create table if not exists schedule (
  id bigint generated always as identity primary key,
  branch text, sdate text, cls text, stime text, cap int
);

-- 휴무일
create table if not exists holidays (
  id bigint generated always as identity primary key,
  branch text, sdate text
);

-- 클래스 신청 (컬럼화) — drop cascade 제거함(재실행 시 데이터 유실 방지)
create table if not exists applications (
  id bigint generated always as identity primary key,
  branch text, cls text, size text, sdate text, stime text, people int,
  name text, phone text, email text, msg text, estimate numeric, qty jsonb,
  created_at timestamptz default now()
);
alter table applications add column if not exists status int default 1;
alter table applications add column if not exists pay_method text;
alter table applications add column if not exists memo text;

-- 단체·기업·출강·특강 문의 (컬럼화) — drop cascade 제거함(재실행 시 데이터 유실 방지)
create table if not exists inquiries (
  id bigint generated always as identity primary key,
  itype text, volume text, branch text, company text, name text, phone text,
  email text, isize text, msg text, created_at timestamptz default now()
);
alter table inquiries add column if not exists status int default 1;
alter table inquiries add column if not exists memo text;

-- ============================================================
-- RLS (접근 정책)  ※ 클라이언트 어드민이므로 anon에 CRUD 허용
--   보안 주의: 신청/문의 데이터도 누구나 읽을 수 있게 됩니다.
--   실제 운영에서는 applications/inquiries 의 SELECT 를 제한하세요.
-- ============================================================
do $$
declare t text;
begin
  foreach t in array array[
    'site','legal','branches','classes','details','slots','partners',
    'photos','photo_folders','schedule','holidays','applications','inquiries'
  ] loop
    execute format('alter table %I enable row level security;', t);
    execute format('drop policy if exists "all_%s" on %I;', t, t);
    execute format('create policy "all_%s" on %I for all using (true) with check (true);', t, t);
  end loop;
end $$;
