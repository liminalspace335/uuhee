-- 진행중인 이벤트 (어드민 → 사이트 설정 → 이벤트). 홈페이지 히어로의 '진행중인 이벤트' 버튼과
-- 오른쪽 아래 이벤트 버튼을 누르면 팝업으로 보인다. 여러 번 실행해도 된다.
create table if not exists events (
  id bigint generated always as identity primary key,
  ord int, title text, title_en text, body text, body_en text, img text,
  active boolean default true
);
alter table events enable row level security;
drop policy if exists "events_select" on events;
drop policy if exists "events_write" on events;
create policy "events_select" on events for select to public using (true);
create policy "events_write" on events for all to authenticated using (true) with check (true);
