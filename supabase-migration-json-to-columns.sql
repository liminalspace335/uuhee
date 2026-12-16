-- ============================================================
-- 유유히 — JSON(jsonb) → 컬럼/별도 테이블 마이그레이션
-- Supabase 대시보드 → SQL Editor → New query → 전체 붙여넣고 Run
-- (기존 데이터를 보존하면서 아래 4곳을 컬럼 방식으로 변경합니다)
--   1) site.pay (jsonb)        → site.pay_bank / pay_account / pay_holder / pay_portone_store / pay_portone_channel
--   2) site.concept_media (jsonb 배열) → concept_media 테이블 (ord, url)
--   3) classes.branches (jsonb 배열)   → class_branches 테이블 (class_id, branch_name)
--   4) applications.qty (jsonb 객체)   → application_items 테이블 (application_id, size, qty)
-- 이 스크립트는 한 번만 실행하면 됩니다. (재실행해도 안전하도록 if not exists / if exists 사용)
-- ============================================================

-- 1) site.pay → 컬럼
alter table site add column if not exists pay_bank text;
alter table site add column if not exists pay_account text;
alter table site add column if not exists pay_holder text;
alter table site add column if not exists pay_portone_store text;
alter table site add column if not exists pay_portone_channel text;

do $$
begin
  if exists (select 1 from information_schema.columns where table_name='site' and column_name='pay') then
    update site set
      pay_bank = coalesce(nullif(pay_bank,''), pay->>'bank'),
      pay_account = coalesce(nullif(pay_account,''), pay->>'account'),
      pay_holder = coalesce(nullif(pay_holder,''), pay->>'holder'),
      pay_portone_store = coalesce(nullif(pay_portone_store,''), pay->>'portoneStore'),
      pay_portone_channel = coalesce(nullif(pay_portone_channel,''), pay->>'portoneChannel')
    where pay is not null;
  end if;
end $$;

alter table site drop column if exists pay;

-- 2) site.concept_media → concept_media 테이블
create table if not exists concept_media (
  id bigint generated always as identity primary key,
  ord int, url text
);

do $$
begin
  if exists (select 1 from information_schema.columns where table_name='site' and column_name='concept_media')
     and not exists (select 1 from concept_media) then
    insert into concept_media (ord, url)
    select (t.ord_idx - 1)::int, t.elem
    from site, jsonb_array_elements_text(coalesce(site.concept_media, '[]'::jsonb)) with ordinality as t(elem, ord_idx)
    where jsonb_typeof(coalesce(site.concept_media, '[]'::jsonb)) = 'array';
  end if;
end $$;

alter table site drop column if exists concept_media;

-- 3) classes.branches → class_branches 테이블
create table if not exists class_branches (
  id bigint generated always as identity primary key,
  class_id bigint references classes(id) on delete cascade,
  branch_name text
);

do $$
begin
  if exists (select 1 from information_schema.columns where table_name='classes' and column_name='branches')
     and not exists (select 1 from class_branches) then
    insert into class_branches (class_id, branch_name)
    select c.id, b.elem
    from classes c, jsonb_array_elements_text(coalesce(c.branches, '[]'::jsonb)) as b(elem)
    where jsonb_typeof(coalesce(c.branches, '[]'::jsonb)) = 'array';
  end if;
end $$;

alter table classes drop column if exists branches;

-- 4) applications.qty → application_items 테이블
create table if not exists application_items (
  id bigint generated always as identity primary key,
  application_id bigint references applications(id) on delete cascade,
  size text, qty int
);

do $$
begin
  if exists (select 1 from information_schema.columns where table_name='applications' and column_name='qty')
     and not exists (select 1 from application_items) then
    insert into application_items (application_id, size, qty)
    select a.id, kv.key, nullif(kv.value,'')::int
    from applications a, jsonb_each_text(coalesce(a.qty, '{}'::jsonb)) as kv(key, value)
    where jsonb_typeof(coalesce(a.qty, '{}'::jsonb)) = 'object';
  end if;
end $$;

alter table applications drop column if exists qty;

-- ============================================================
-- RLS (새 테이블 3개에도 동일한 정책 적용)
-- ============================================================
do $$
declare t text;
begin
  foreach t in array array['concept_media','class_branches','application_items'] loop
    execute format('alter table %I enable row level security;', t);
    execute format('drop policy if exists "all_%s" on %I;', t, t);
    execute format('create policy "all_%s" on %I for all using (true) with check (true);', t, t);
  end loop;
end $$;
