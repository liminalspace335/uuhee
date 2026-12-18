-- 신청 접수를 서버에서 검사한다. (여러 번 실행해도 안전하다)
-- supabase-migration-strict-schedule.sql 을 대신한다. 이 파일 하나만 실행하면 된다.
--
-- 1) 날짜별 운영(schedule)에 없는 날짜·시간은 신청을 받지 않는다. slots 는 날짜를 채울 때 쓰는 서식일 뿐이다.
-- 2) 금액은 서버가 가격표(details)로 다시 계산한다. 브라우저가 보낸 금액과 다르면 거절한다.
-- 3) 상태는 언제나 '대기(2)'로 시작한다. 브라우저가 보낸 p_status 는 무시한다.
-- 4) 지난 날짜·시간, 중지된 클래스, 잘못된 연락처·수량을 거절한다.
-- 5) 로그인하지 않은 사람이 신청 표에 직접 쓰는 길을 막는다. 홈페이지는 아래 함수로만 접수한다.

begin;

-- 예약금을 보내는 사람 이름. 신청자와 다를 수 있어 입금 자동매칭이 이 이름으로도 찾는다.
alter table public.applications add column if not exists depositor text;

-- ---------- 정원·운영일 (고객 신청과 어드민 직접 추가 모두에 적용) ----------
create or replace function public.uuhee_check_application_capacity()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
declare
  eff_cap int;
  has_slot boolean := false;
  booked int;
begin
  if new.class_id is null then
    select id into new.class_id from classes where name = new.cls limit 1;
  end if;
  if new.branch_id is null then
    select id into new.branch_id from branches where name = new.branch limit 1;
  end if;

  -- 같은 시간에 두 사람이 동시에 신청하면 둘 다 '자리 있음'으로 볼 수 있다. 한 명씩 차례로 검사한다.
  perform pg_advisory_xact_lock(hashtext(concat_ws('|', new.branch_id, new.class_id, new.sdate, new.stime)));

  if exists(select 1 from holidays h where h.sdate = new.sdate and h.branch_id = new.branch_id) then
    raise exception '선택하신 날짜는 휴무일로 지정되어 신청할 수 없습니다.';
  end if;

  select true, s.cap into has_slot, eff_cap from schedule s
    where s.sdate = new.sdate and s.stime = new.stime
      and s.class_id = new.class_id and s.branch_id = new.branch_id
    order by s.id limit 1;
  if not coalesce(has_slot, false) then
    raise exception '선택하신 날짜·시간은 운영하지 않습니다. 다른 날짜를 선택해 주세요.';
  end if;

  if eff_cap is null or eff_cap <= 0 then
    return new; -- 정원 설정 없음(협의/무제한)
  end if;

  select coalesce(sum(people), 0) into booked
    from applications
    where branch_id = new.branch_id and class_id = new.class_id
      and sdate = new.sdate and stime = new.stime
      and coalesce(status, 1) not in (5, 7, 9); -- 취소·환불완료·초과는 정원에서 제외
  if booked + coalesce(new.people, 0) > eff_cap then
    raise exception '선택하신 시간은 방금 정원이 마감되었습니다(잔여 %석). 다른 시간을 선택해 주세요.', greatest(eff_cap - booked, 0);
  end if;

  return new;
end;
$function$;

drop trigger if exists trg_uuhee_check_application_capacity on public.applications;
create trigger trg_uuhee_check_application_capacity before insert on public.applications
  for each row execute function public.uuhee_check_application_capacity();

-- ---------- 고객 신청 접수 ----------
-- 인자가 늘면 예전 함수가 따로 남아 어느 쪽을 부를지 모호해진다 — 먼저 지운다.
drop function if exists public.uuhee_submit_application(text,text,text,text,text,integer,text,text,text,text,numeric,text,integer,jsonb,bigint,bigint);
create or replace function public.uuhee_submit_application(
  p_branch text, p_cls text, p_size text, p_sdate text, p_stime text, p_people integer,
  p_name text, p_phone text, p_email text, p_msg text, p_estimate numeric, p_pay_method text,
  p_status integer default 1, p_items jsonb default '[]'::jsonb,
  p_class_id bigint default null, p_branch_id bigint default null, p_depositor text default null)
returns bigint
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  new_id bigint;
  v_branch_id bigint := coalesce(p_branch_id, (select id from branches where name = p_branch limit 1));
  v_class_id bigint := coalesce(p_class_id, (select id from classes where name = p_cls limit 1));
  v_branch text;
  v_cls text;
  v_items jsonb := case when jsonb_typeof(p_items) = 'array' then p_items else '[]'::jsonb end;
  v_total numeric := 0;
  v_price numeric;
  v_size text := '';
  v_qty500 int := 0;
  it record;
begin
  if coalesce(trim(p_name), '') = '' or regexp_replace(coalesce(p_phone, ''), '\D', '', 'g') !~ '^01[0-9]{8,9}$' then
    raise exception '이름과 연락처를 확인해 주세요.';
  end if;
  if p_people is null or p_people < 1 then
    raise exception '인원을 확인해 주세요.';
  end if;
  if coalesce(p_pay_method, '') not in ('transfer', 'smartstore', 'onsite') then
    raise exception '결제 방법을 선택해 주세요.';
  end if;

  select name into v_branch from branches where id = v_branch_id;
  select c.name into v_cls from classes c
    where c.id = v_class_id and c.active and not coalesce(c.inquiry_only, false)
      and exists(select 1 from class_branches cb where cb.class_id = c.id and cb.branch_id = v_branch_id);
  if v_branch is null or v_cls is null then
    raise exception '지금은 신청을 받지 않는 클래스입니다. 새로고침한 뒤 다시 선택해 주세요.';
  end if;

  if coalesce(p_sdate, '') !~ '^\d{4}-\d{2}-\d{2}$' or coalesce(p_stime, '') !~ '^\d{2}:\d{2}$'
     or p_sdate || ' ' || p_stime <= to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI') then
    raise exception '이미 지난 날짜·시간입니다. 다른 시간을 선택해 주세요.';
  end if;

  if exists(select 1 from details where class_id = v_class_id and (branch_id is null or branch_id = v_branch_id) and coalesce(size, '') <> '') then
    for it in select e->>'size' as size, coalesce(nullif(e->>'qty', '')::int, 0) as qty
              from jsonb_array_elements(v_items) with ordinality as x(e, n) order by n loop
      continue when it.qty = 0;
      if it.qty < 0 or it.qty > 999 then
        raise exception '수량을 확인해 주세요.';
      end if;
      -- 홈페이지 priceFor() 와 같은 규칙: 이 지점(또는 지점 공통)의 첫 번째 가격
      select coalesce(d.price, 0) into v_price from details d
        where d.class_id = v_class_id and d.size = it.size and (d.branch_id is null or d.branch_id = v_branch_id)
        order by d.id limit 1;
      if not found then
        raise exception '이 지점에서 선택할 수 없는 용량입니다. 새로고침한 뒤 다시 선택해 주세요.';
      end if;
      v_total := v_total + v_price * it.qty;
      v_size := v_size || case when v_size = '' then '' else ', ' end || it.size || ' ' || it.qty || '병';
      if it.size like '%500%' then v_qty500 := v_qty500 + it.qty; end if;
    end loop;
    if v_qty500 < p_people then
      raise exception '500ml는 인원 수 이상 선택해 주세요.';
    end if;
    if coalesce(p_estimate, 0) <> v_total then
      raise exception '가격이 변경되었습니다. 새로고침한 뒤 다시 신청해 주세요.';
    end if;
  else
    -- 가격표가 없는 클래스(가격 협의): 금액·수량을 받지 않는다.
    v_total := null; v_items := '[]'::jsonb;
  end if;

  insert into applications(branch, cls, size, sdate, stime, people, name, phone, email, msg,
                           estimate, pay_method, status, class_id, branch_id, depositor)
  values (v_branch, v_cls, v_size, p_sdate, p_stime, p_people, left(trim(p_name), 100), p_phone,
          left(p_email, 200), left(p_msg, 2000), v_total, p_pay_method, 2, v_class_id, v_branch_id,
          left(coalesce(nullif(trim(p_depositor), ''), trim(p_name)), 100))
  returning id into new_id;

  insert into application_items(application_id, size, qty)
  select new_id, e->>'size', (e->>'qty')::int
  from jsonb_array_elements(v_items) as e
  where coalesce(nullif(e->>'qty', '')::int, 0) > 0;

  return new_id;
end;
$function$;
grant execute on function public.uuhee_submit_application(text,text,text,text,text,integer,text,text,text,text,numeric,text,integer,jsonb,bigint,bigint,text) to anon, authenticated;

-- ---------- 함수를 거치지 않는 직접 쓰기 차단 ----------
-- 로그인한 어드민은 applications_admin / application_items_admin 정책으로 그대로 쓸 수 있다.
drop policy if exists applications_insert on public.applications;
drop policy if exists application_items_insert on public.application_items;

notify pgrst, 'reload schema';

commit;
