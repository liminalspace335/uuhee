# 유유히 사이트 — Supabase + GitHub Pages 연동 가이드

> ⛔ **옛 문서입니다. 아래 SQL 을 실행하지 마세요.** 고객 신청·문의를 누구나 볼 수 있게 열어버립니다.
> 지금 쓰는 구조는 `supabase-schema-columns.sql` 입니다.

현재 사이트는 데이터(어드민 설정·신청·문의)를 **브라우저 localStorage**에만 저장합니다.
그래서 다른 PC·다른 사람에게는 보이지 않습니다.

이 가이드대로 하면:
- **Supabase**: 어드민에서 저장한 설정·신청·문의가 클라우드 DB에 저장되어 어디서든 동일하게 보입니다.
- **GitHub Pages**: 인터넷 주소(`https://계정명.github.io/...`)로 누구나 접속할 수 있습니다.

> 제가 대신 못 하는 것: 계정 가입·로그인·비밀번호 입력. (이 부분만 직접 해주세요)
> 나머지 코드 연동은 제가 전부 처리합니다.

---

## 1단계. Supabase 프로젝트 만들기

1. https://supabase.com 접속 → **Start your project** → GitHub 또는 이메일로 가입/로그인.
2. **New project** 클릭.
   - Name: `uuhee` (자유)
   - Database Password: 강한 비밀번호 입력 후 **꼭 따로 저장** (나중에 거의 안 쓰지만 분실 주의)
   - Region: `Northeast Asia (Seoul)` 권장
3. 생성까지 1~2분 기다립니다.

## 2단계. 테이블 만들기 (SQL 한 번 실행)

왼쪽 메뉴 **SQL Editor** → **New query** → 아래 내용을 붙여넣고 **Run**.

```sql
-- 1) 어드민 설정(단일 JSON)
create table if not exists app_config (
  id text primary key,
  data jsonb,
  updated_at timestamptz default now()
);

-- 2) 클래스 신청
create table if not exists applications (
  id bigint generated always as identity primary key,
  payload jsonb,
  created_at timestamptz default now()
);

-- 3) 단체·기업·출강·특강 문의
create table if not exists inquiries (
  id bigint generated always as identity primary key,
  payload jsonb,
  created_at timestamptz default now()
);

-- RLS(접근 정책) 켜기
alter table app_config   enable row level security;
alter table applications enable row level security;
alter table inquiries    enable row level security;

-- 설정: 누구나 읽기 / 저장(upsert)  ※ 소규모 운영용. 보안 주의(아래 설명)
create policy "config_read"   on app_config   for select using (true);
create policy "config_insert" on app_config   for insert with check (true);
create policy "config_update" on app_config   for update using (true);

-- 신청·문의: 누구나 "등록"만 가능
create policy "apps_insert" on applications for insert with check (true);
create policy "inq_insert"  on inquiries    for insert with check (true);

-- 신청·문의 "읽기"(어드민에서 목록 보기)
-- ⚠️ 아래 두 줄은 고객 연락처가 공개로 읽힐 수 있어 보안상 위험합니다.
--    데모/테스트 동안만 켜고, 실제 운영에서는 지우는 것을 권장합니다.(아래 '보안' 참고)
create policy "apps_read" on applications for select using (true);
create policy "inq_read"  on inquiries    for select using (true);
```

## 3단계. 연동에 필요한 값 2개 복사

왼쪽 메뉴 **Project Settings(톱니) → API**:
- **Project URL** (예: `https://abcxyz.supabase.co`)
- **anon public** key (길게 시작하는 키. `service_role`가 아니라 **anon**입니다)

이 두 값을 저에게 알려주세요. → 코드에 넣어 연동을 마무리합니다.
(anon key는 원래 웹페이지에 넣는 공개용 키라 코드에 들어가도 됩니다. service_role 키는 절대 넣지 않습니다.)

---

## 4단계. GitHub Pages 배포

1. https://github.com 가입/로그인 (본인 계정).
2. 오른쪽 위 **+ → New repository**.
   - Repository name: `uuhee` (자유)
   - **Public** 선택 → **Create repository**.
3. **uploading an existing file** 클릭 → 아래 2개 파일을 드래그해서 올립니다.
   - `index.html`
   - `admin.html`
   - (이미지 등은 어드민에서 업로드하므로 보통 불필요. 필요한 파일이 있으면 함께 업로드)
   - **Commit changes** 클릭.
4. **Settings → Pages**:
   - Source: **Deploy from a branch**
   - Branch: **main** / **/(root)** → **Save**
5. 1~3분 뒤 주소가 나옵니다:
   - 사이트: `https://계정명.github.io/uuhee/`
   - 어드민: `https://계정명.github.io/uuhee/admin.html`

> 파일을 수정할 때마다 GitHub에서 같은 파일을 다시 업로드(덮어쓰기)하면 자동 반영됩니다.

---

## 보안 안내 (꼭 읽어주세요)

- `anon` key는 공개되어도 되는 키입니다. 하지만 위 정책 중 **신청·문의 "읽기"를 누구나 허용**하면,
  주소만 알면 고객 연락처를 조회할 수 있어 위험합니다.
- 권장 운영 방식 (둘 중 하나):
  1. **신청·문의 읽기 정책 삭제** → 목록은 Supabase 대시보드(Table editor)에서 로그인해 확인.
  2. 어드민에 **Supabase 로그인**을 붙여 인증된 사용자만 읽도록 정책 변경. (원하시면 이 방식으로 구현해 드립니다)
- 설정(app_config) 쓰기도 현재는 누구나 가능합니다. 어드민을 외부에 노출하지 않거나,
  추후 인증을 붙이는 것을 권장합니다.

---

## 다음 단계 (제가 할 일)

`Project URL` + `anon key`를 주시면:
1. `index.html`·`admin.html`에 Supabase 클라이언트와 동기화 코드를 넣습니다.
   - 어드민 저장 → 클라우드 저장(자동)
   - 사이트 로드 → 클라우드에서 설정 불러오기
   - 신청·문의 접수 → 클라우드 저장
2. localStorage는 오프라인 캐시로 함께 유지합니다.
3. GitHub 업로드 시 주의할 점을 안내합니다.
