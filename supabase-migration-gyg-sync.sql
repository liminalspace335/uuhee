-- GetYourGuide 예약 메일 자동 등록 (supabase/functions/gyg-sync + gyg-sync/Code.gs). 여러 번 실행해도 된다.
-- 1) 어디서 들어온 예약인지(source)와 GYG 예약번호(ext_ref). 같은 번호는 한 번만 저장된다.
alter table public.applications add column if not exists source text default 'home';
alter table public.applications add column if not exists ext_ref text;
create unique index if not exists applications_source_ext_ref_uq
  on public.applications (source, ext_ref) where ext_ref is not null;

-- 2) GYG 예약은 GYG에서 이미 확정된 예약이라 휴무일·운영시간·정원 검사로 막지 않는다.
--    (supabase-migration-booking-guard.sql 을 다시 실행하면 이 조건이 빠지니, 그 뒤에 이 파일도 다시 실행한다.)
drop trigger if exists trg_uuhee_check_application_capacity on public.applications;
create trigger trg_uuhee_check_application_capacity before insert on public.applications
  for each row when (new.source is distinct from 'gyg')
  execute function public.uuhee_check_application_capacity();
