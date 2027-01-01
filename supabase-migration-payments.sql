-- 결제 내역: 한 예약에서 받은 돈·돌려준 돈을 한 줄씩 적는다(분할 결제, 예약금 환급, 환불 후 재결제).
-- 어드민 목록의 최초결제 = 첫 줄, 최종결제 = 나머지 줄, 남은 금액 = 결제금액 - (결제 합 - 환불 합).
-- 결제상태가 '완'(계좌완·예약금 완·카드완 등)이 되면 첫 줄이 자동으로 생긴다 — 입금 자동매칭·GYG 연동도 그대로 된다.
-- (여러 번 실행해도 안전하다)  Supabase 대시보드 → SQL Editor → New query → 전체 붙여넣고 Run

create table if not exists public.application_payments (
  id bigint generated always as identity primary key,
  application_id bigint not null references public.applications(id) on delete cascade,
  kind text not null default 'pay' check (kind in ('pay', 'refund')),           -- 결제 / 환불
  method text not null check (method in ('transfer', 'card', 'cash', 'store', 'platform')), -- 계좌 / 카드 / 현금 / 스토어 / 플랫폼
  amount numeric not null check (amount > 0),
  paid_on date not null default ((now() at time zone 'Asia/Seoul')::date),
  memo text,
  src text,                                  -- auto: 결제상태에서 자동, balance: 옛 잔액결제에서 옮김, 비어 있으면 직원 입력
  created_at timestamptz not null default now()
);
-- 방법: 예약금 / 전액 / 잔액 / 추가(추가 구매 등)
alter table public.application_payments add column if not exists purpose text
  check (purpose in ('deposit', 'full', 'balance', 'extra'));
create index if not exists application_payments_app on public.application_payments (application_id);
alter table public.application_payments enable row level security;
revoke all on public.application_payments from anon;
grant select, insert, update, delete on public.application_payments to authenticated;
grant all on public.application_payments to service_role;
drop policy if exists application_payments_staff on public.application_payments;
create policy application_payments_staff on public.application_payments for all to authenticated using (true) with check (true);

-- 결제상태 → 첫 결제 줄(방법, 금액). 해당 없으면 null.
create or replace function public.uuhee_first_payment(p_status text, p_method text, p_deposit numeric, p_estimate numeric,
  out method text, out amount numeric)
language sql stable set search_path = public as $$
  select case p_status
           when 'transfer_done' then 'transfer' when 'deposit_done' then 'transfer'
           when 'card_done' then case when p_method = 'platform' then 'platform' else 'card' end
           when 'card' then 'card' when 'store' then 'store'
           when 'somssidang' then 'platform' when 'jumaltori' then 'platform' when 'taling' then 'platform'
         end,
         case when p_status = 'deposit_done'
              then coalesce(p_deposit, (select case when s.deposit_amount > 0 then least(s.deposit_amount, coalesce(p_estimate, s.deposit_amount)) end
                                          from site s where s.id = 'uuhee'))
              else p_estimate end
$$;

create or replace function public.uuhee_auto_first_payment() returns trigger
language plpgsql security definer set search_path = public as $$
declare f record;
begin
  if tg_op = 'UPDATE' and new.pay_status is not distinct from old.pay_status then return new; end if;
  select * into f from uuhee_first_payment(new.pay_status, new.pay_method, new.deposit, new.estimate);
  if f.method is null or coalesce(f.amount, 0) <= 0 then return new; end if;
  if exists (select 1 from application_payments where application_id = new.id) then return new; end if;  -- 이미 적힌 게 있으면 손대지 않는다
  insert into application_payments (application_id, kind, purpose, method, amount, src)
  values (new.id, 'pay', case when new.pay_status = 'deposit_done' then 'deposit' else 'full' end, f.method, f.amount, 'auto');
  return new;
end $$;
revoke execute on function public.uuhee_auto_first_payment() from public, anon, authenticated;
drop trigger if exists uuhee_auto_first_payment on public.applications;
create trigger uuhee_auto_first_payment after insert or update of pay_status on public.applications
  for each row execute function public.uuhee_auto_first_payment();

-- ── 기존 건 옮기기 ───────────────────────────────────────────────
-- 1) 이미 '완'인 건의 첫 줄
insert into public.application_payments (application_id, kind, purpose, method, amount, paid_on, src)
select a.id, 'pay', case when a.pay_status = 'deposit_done' then 'deposit' else 'full' end, f.method, f.amount, (a.created_at at time zone 'Asia/Seoul')::date, 'auto'
  from public.applications a
  cross join lateral public.uuhee_first_payment(a.pay_status, a.pay_method, a.deposit, a.estimate) f
 where f.method is not null and f.amount > 0
   and not exists (select 1 from public.application_payments p where p.application_id = a.id);
-- 2) 잔액결제방법에 적혀 있던 것 → 남은 금액만큼 한 줄 (날짜는 수업일)
insert into public.application_payments (application_id, kind, purpose, method, amount, paid_on, src)
select a.id, 'pay', 'balance',
       case a.balance_method when 'transfer_done' then 'transfer' when 'card' then 'card' when 'cash' then 'cash' when 'store' then 'store' end,
       a.estimate - coalesce((select sum(p.amount) from public.application_payments p where p.application_id = a.id and p.kind = 'pay'), 0),
       case when a.sdate ~ '^\d{4}-\d{2}-\d{2}$' then a.sdate::date else (now() at time zone 'Asia/Seoul')::date end,
       'balance'
  from public.applications a
 where a.balance_method in ('transfer_done', 'card', 'cash', 'store')
   and a.estimate - coalesce((select sum(p.amount) from public.application_payments p where p.application_id = a.id and p.kind = 'pay'), 0) > 0
   and not exists (select 1 from public.application_payments p where p.application_id = a.id and p.src = 'balance');

-- 3) 방법 칸이 생기기 전에 만들어진 줄
update public.application_payments p
   set purpose = case when p.src = 'balance' then 'balance' when a.pay_status = 'deposit_done' then 'deposit' else 'full' end
  from public.applications a
 where a.id = p.application_id and p.purpose is null and p.src in ('auto', 'balance');

notify pgrst, 'reload schema';
select count(*) as 결제_내역_줄_수 from public.application_payments;
