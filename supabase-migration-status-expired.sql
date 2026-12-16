-- 유유히 — 상태 '초과'(9)를 정원에서 제외
--
-- 상태 9(초과)는 "입금 기한이 지나 자동 취소된 건"이다. 취소(5)·환불완료(7)와 같이
-- 자리를 돌려줘야 다른 고객이 그 시간을 예약할 수 있다.
-- (상태 8(오류)은 제외하지 않는다 — 금액이나 이름이 어긋났을 뿐 사람은 오고 있다.)
--
-- 여러 번 실행해도 안전하다.

create or replace function public.uuhee_booked(p_branch_id bigint, p_class_id bigint, p_sdate text)
returns table(stime text, booked integer)
language sql
security definer
set search_path to 'public'
as $function$
  select stime, coalesce(sum(people), 0)::int as booked
  from applications
  where branch_id = p_branch_id
    and class_id = p_class_id
    and sdate = p_sdate
    and coalesce(status, 1) not in (5, 7, 9)
  group by stime;
$function$;

create or replace function public.uuhee_check_application_capacity()
returns trigger
language plpgsql
as $function$
declare
  cid bigint;
  eff_cap int;
  is_holiday boolean;
  booked int;
begin
  cid := new.class_id;
  if cid is null then
    select id into cid from classes where name = new.cls limit 1;
    new.class_id := cid;
  end if;
  if new.branch_id is null then
    select id into new.branch_id from branches where name = new.branch limit 1;
  end if;

  select exists(
    select 1 from holidays h
    where h.sdate = new.sdate
      and ((new.branch_id is not null and h.branch_id = new.branch_id)
        or (new.branch_id is null and h.branch = new.branch))
  ) into is_holiday;
  if is_holiday then
    raise exception '선택하신 날짜는 휴무일로 지정되어 신청할 수 없습니다.';
  end if;

  select s.cap into eff_cap from schedule s
    where s.sdate = new.sdate and s.stime = new.stime and s.class_id = cid
      and ((new.branch_id is not null and s.branch_id = new.branch_id)
        or (new.branch_id is null and s.branch = new.branch))
    order by s.id limit 1;

  if eff_cap is null then
    select sl.cap into eff_cap from slots sl
      where sl.stime = new.stime and sl.class_id = cid
        and ((new.branch_id is not null and sl.branch_id = new.branch_id)
          or (new.branch_id is null and sl.branch = new.branch))
      order by sl.id limit 1;
  end if;

  if eff_cap is null or eff_cap <= 0 then
    return new; -- 정원 설정 없음(협의/무제한) — 통과
  end if;

  select coalesce(sum(people), 0) into booked
    from applications
    where branch_id = new.branch_id and class_id = cid
      and sdate = new.sdate and stime = new.stime
      and coalesce(status, 1) not in (5, 7, 9); -- 취소·환불완료·초과는 정원에서 제외

  if booked + coalesce(new.people, 0) > eff_cap then
    raise exception '선택하신 시간은 방금 정원이 마감되었습니다(잔여 %석). 다른 시간을 선택해 주세요.', greatest(eff_cap - booked, 0);
  end if;

  return new;
end;
$function$;

notify pgrst, 'reload schema';
