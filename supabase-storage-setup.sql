-- ============================================================
-- 유유히 — Supabase Storage(미디어 저장소) 설정
-- 이미지·동영상 파일을 'media' 버킷에 올리고 공개 URL로 사용합니다.
-- Supabase 대시보드 → SQL Editor → New query → 붙여넣고 Run
-- ============================================================

-- 1) 공개 버킷 'media' 생성
insert into storage.buckets (id, name, public)
values ('media', 'media', true)
on conflict (id) do update set public = true;

-- 2) 접근 정책 (anon 업로드/읽기 허용)  ※ 보안 주의: 누구나 업로드 가능
drop policy if exists "media_read"   on storage.objects;
drop policy if exists "media_insert" on storage.objects;
drop policy if exists "media_update" on storage.objects;
drop policy if exists "media_delete" on storage.objects;

create policy "media_read"   on storage.objects for select using (bucket_id = 'media');
create policy "media_insert" on storage.objects for insert with check (bucket_id = 'media');
create policy "media_update" on storage.objects for update using (bucket_id = 'media');
create policy "media_delete" on storage.objects for delete using (bucket_id = 'media');

-- ============================================================
-- 참고
--  • 어드민에서 이미지/영상을 업로드하면 자동으로 이 버킷에 저장되고,
--    DB에는 공개 URL(짧은 문자열)만 들어갑니다 → 용량 문제 해결.
--  • 영상 권장: mp4(H.264), 1080p 이하, 가능하면 30초 이내.
--  • 보안 주의: 위 정책은 anon 업로드를 허용합니다. 어드민을 외부에
--    공개하지 않거나, 추후 로그인(인증) 업로드로 제한하는 것을 권장합니다.
-- ============================================================
