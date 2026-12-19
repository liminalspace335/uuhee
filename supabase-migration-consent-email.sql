-- 개인정보 동의 시각과 이메일 발송 상태를 남길 칸. (여러 번 실행해도 안전하다)
-- Supabase 대시보드 → SQL Editor → New query → 전체 붙여넣고 Run

-- 홈페이지는 동의를 체크해야만 접수된다. 고객이 홈페이지로 넣은 건에만 접수 시각이 동의 시각으로 남고,
-- 어드민에서 직원이 직접 추가한 건은 비어 있다.
alter table public.applications add column if not exists privacy_agreed_at timestamptz
  default (case when auth.role() = 'anon' then now() end);
alter table public.inquiries add column if not exists privacy_agreed_at timestamptz
  default (case when auth.role() = 'anon' then now() end);

-- 고객 이메일 발송 상태: 1 접수 안내, 2 확정 안내. 비어 있으면 아직 안 보낸 것.
alter table public.applications add column if not exists email_notice smallint;

notify pgrst, 'reload schema';
