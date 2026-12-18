-- 설정이 없는 날짜·시간은 신청을 받지 않는다.
--
-- 이전 동작: 날짜별 운영(schedule)에 그 날이 없으면 기본 시간대(slots)로 떨어져서
--            어드민에 '시간대가 없습니다'로 보이는 날에도 신청이 들어왔다.
-- 바뀐 동작: schedule 에 그 지점·날짜·클래스·시간 행이 있어야만 신청을 받는다.
--            slots 는 어드민에서 날짜를 채울 때 쓰는 서식일 뿐, 신청 가능 여부를 정하지 않는다.
--
-- BEFORE INSERT 에만 걸려 있으므로 이미 들어온 신청을 어드민에서 수정하는 데는 영향이 없다.
-- 여러 번 실행해도 안전하다.

create or replace function public.uuhee_check_application_capacity()
returns trigger
language plpgsql
as $function$
declare
  cid bigint;
  eff_cap int;
  has_slot boolean := false;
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

  -- 그 날짜에 그 시간이 실제로 열려 있는지. 날짜별 운영 설정이 유일한 근거다.
  select true, s.cap into has_slot, eff_cap from schedule s
    where s.sdate = new.sdate and s.stime = new.stime and s.class_id = cid
      and ((new.branch_id is not null and s.branch_id = new.branch_id)
        or (new.branch_id is null and s.branch = new.branch))
    order by s.id limit 1;

  if not coalesce(has_slot, false) then
    raise exception '선택하신 날짜·시간은 운영하지 않습니다. 다른 날짜를 선택해 주세요.';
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
