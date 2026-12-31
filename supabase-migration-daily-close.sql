-- 1) 매일 밤 23:59(한국시간) 상태 일괄 정리   2) 확인되지 않은 입금 목록
-- (여러 번 실행해도 안전하다)  Supabase 대시보드 → SQL Editor → New query → 전체 붙여넣고 Run

-- ── 확인되지 않은 입금 ─────────────────────────────────────────────
-- 입금 자동매칭이 신청건을 찾지 못한 입금을 여기에 넣고, 어드민을 열 때 팝업으로 보여준다.
-- handled_at 이 차면 처리된 것: 신청에 연결했거나(application_id), 예약과 관계없는 입금이다.
create table if not exists public.deposit_checks (
  uid bigint not null,                 -- 농협 메일 번호
  no int not null,                     -- 그 메일 안의 줄 번호
  at timestamptz not null,
  bank text, name text, amount numeric not null,
  application_id bigint references public.applications(id) on delete set null,
  handled_at timestamptz,
  primary key (uid, no)
);
alter table public.deposit_checks enable row level security;
revoke all on public.deposit_checks from anon, authenticated;
grant select, update on public.deposit_checks to authenticated;
grant all on public.deposit_checks to service_role;
drop policy if exists deposit_checks_read on public.deposit_checks;
drop policy if exists deposit_checks_update on public.deposit_checks;
create policy deposit_checks_read on public.deposit_checks for select to authenticated using (true);
create policy deposit_checks_update on public.deposit_checks for update to authenticated using (true) with check (true);

-- ── 매일 밤 정리 ──────────────────────────────────────────────────
--   대기 + 입금 없음 → 초과 : 신청한 날의 다음 날 23:59 까지 입금이 없거나, 수업일이 지난 건
--   확정 → 완료            : 수업일이 된 건(그날 밤 23:59 에 바뀐다). 어드민 알림/자동화 관리에서 끌 수 있다(site.auto_complete_on)
-- 취소·환불·오류 건은 건드리지 않는다.
alter table public.site add column if not exists auto_complete_on boolean not null default true;
create or replace function public.uuhee_daily_close() returns void
language sql set search_path = public as $$
  update applications set status = 9
   where status = 2
     and coalesce(pay_status, '') in ('', 'transfer_wait', 'deposit_wait', 'store_wait')
     and ((created_at at time zone 'Asia/Seoul')::date < (now() at time zone 'Asia/Seoul')::date
          or (sdate ~ '^\d{4}-\d{2}-\d{2}$' and sdate <= to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM-DD')));
  update applications set status = 4
   where status = 3
     and coalesce((select auto_complete_on from site where id = 'uuhee'), true)
     and sdate ~ '^\d{4}-\d{2}-\d{2}$' and sdate <= to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM-DD');
$$;
revoke execute on function public.uuhee_daily_close() from public, anon, authenticated;

create extension if not exists pg_cron;
select cron.schedule('uuhee-daily-close', '59 14 * * *', 'select public.uuhee_daily_close()');  -- 14:59 UTC = 한국 23:59

notify pgrst, 'reload schema';
