# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project overview

"유유히" (UUHEE) — a marketing/booking site for a damgeumju (infused liquor) workshop, plus its admin console. There is no build system, no package manager, and no test suite: the entire site is two self-contained static HTML files with inline `<style>`/`<script>`, deployed as-is via GitHub Pages, backed by Supabase (Postgres + Auth + Storage + Edge Functions).

- `index.html` — the public site (all customer-facing sections + the class/inquiry application flow).
- `admin.html` — the admin console (content management, submissions, permissions, notifications).
- Deployed at `https://liminalspace335.github.io/uuhee/` (repo `liminalspace335/uuhee.git`, branch `main`, served from repo root — no build step, a `git push` to `main` is the deploy).

## Commands

There is no `package.json`/build tool. Common tasks:

**Local preview** (config already in `.claude/launch.json` as `static-site`, port 8890):
```bash
python3 -m http.server 8890
```

**Syntax-check inline JS before committing** (no linter is configured; this is the pattern used throughout the project's history — extract each `<script>` block and run Node's parser on it):
```bash
python3 -c "
import re
src = open('index.html', encoding='utf-8').read()  # or admin.html
for i, s in enumerate(re.findall(r'<script(?:(?!src)[^>])*>(.*?)</script>', src, re.S)):
    open(f'/tmp/_check_{i}.js', 'w', encoding='utf-8').write(s)
"
node --check /tmp/_check_0.js && node --check /tmp/_check_1.js
```

**Deploy Supabase Edge Functions** (project is already linked via `supabase/.temp/`):
```bash
supabase functions deploy send-kakao --use-api
supabase functions deploy admin-accounts --use-api
supabase functions deploy gyg-sync --use-api --no-verify-jwt
```
`gyg-sync` takes GetYourGuide booking/cancel mails from the Apps Script in `gyg-sync/Code.gs` (runs in uuheess@gmail.com, every 5 min) and inserts status-3 `GetYourGuide` rows with `source='gyg'`, `ext_ref`=GYG ref. It checks the `GYG_SYNC_SECRET` header instead of a JWT. `supabase-migration-gyg-sync.sql` adds the columns and exempts `source='gyg'` from the capacity trigger; re-running `supabase-migration-booking-guard.sql` drops that exemption, so re-run the gyg file after it.
`--use-api` bundles server-side without needing local Docker.

**Run a SQL migration**: there is no migration runner. Paste the relevant `supabase-migration-*.sql` file into the Supabase Dashboard → SQL Editor → Run. The user runs these themselves; never assume one has been applied without confirming.

**Editing text containing `₩` or other escaped/special characters**: the Edit tool's fuzzy matching can fail on these. Prefer a Python read/replace/write script with an exact `content.count(old) == 1` assertion before writing.

## Architecture

### Two independent HTML files, no shared code
`index.html` and `admin.html` each duplicate their own copies of helper functions (`esc`/`s`/`fmtPhone`/etc.) — there is no shared JS module. When fixing a bug in one (e.g. phone formatting, `white-space: pre-wrap` text rendering), check whether the same logic is duplicated in the other file and needs the same fix.

### Data flow: Supabase-as-backend with a localStorage cache-then-reload pattern
Both pages, on load, synchronously render from whatever is cached in localStorage (`uuhee_settings` for index.html, `uuhee_admin_settings` for admin.html — separate keys because the two pages cache different shapes), then asynchronously call `pullSettings()` (defined near the top of each file's main script) to fetch every config table fresh, and if the fresh JSON differs from the cache, update the cache and `location.reload()` — capped by a `sessionStorage['uuhee_rl']` counter (currently 4) to avoid infinite reload loops if data is somehow never stable. **This is a recurring source of "my change isn't showing" bug reports** — the underlying data is usually fine; the browser is showing a stale synchronous first paint that hasn't (yet) triggered its self-correcting reload. `admin.html`'s own edits update `S`/localStorage directly via `save(scope)`, so same-tab edits reflect immediately; the staleness shows up on a *different* browser/tab/session.

`pullSettings()` fetches every table in parallel and assembles a single in-memory `S` object (site, legal, branches, classes, class_branches, details, slots, partners, photos, photo_folders, schedule, holidays, concept_media). `admin.html`'s `save(scope)` / `pushSettings(S, scope)` push only the changed scope(s) back — never the whole object — specifically to avoid one stale browser tab clobbering another tab's more recent edits. Within a scope, only what *this tab* changed is sent: `snap(S)` records the values the tab first loaded (`BASE`), and `saveRows()`/`saveOne()` update only differing columns, insert rows without an `id`, and delete only rows the user removed here. Never go back to "write the whole list and delete whatever is missing" — that let a stale tab wipe other tabs' rows. `specs(S)` holds the one row→column mapping per table, shared by the snapshot and the save. Row `id`s stay stable (important because `details`/`slots`/`schedule` reference `classes.id`). The application editor (`saveSubEdit`) follows the same rule, because the deposit automation changes `status`/`pay_status`/`memo` behind an open tab.

### Schema
Canonical schema is **`supabase-schema-columns.sql`** — run it (idempotent — safe to re-run) to get/update the full table set. Other `supabase-*스키마*.sql`/`supabase-migration-json-to-columns.sql` files are explicitly marked deprecated in their own headers; don't use them as a reference. Individual `supabase-migration-*.sql` files layer on top of the base schema (payment links, per-branch payment toggles, notification columns, RPCs, etc.) and are additive/idempotent (`add column if not exists`, `create or replace function`).

Key tables: `site`/`legal` (singleton config rows, `id='uuhee'`), `branches`, `classes` + `class_branches` (many-to-many), `details` (price/size per class+branch), `slots`/`schedule`/`holidays` (booking capacity), `partners` (logo strip), `photos`/`photo_folders` (categories currently in use: `공간`, `갤러리`, `단체문의`), `applications` + `application_items`, `inquiries`, `admin_accounts`, `events` (진행중인 이벤트 팝업; `supabase-migration-events.sql`, and both `pullSettings()` treat the table as empty while it is missing).

### RLS pattern
- "Public content" tables (site, branches, classes, photos, etc.): SELECT open to everyone, write requires `authenticated`.
- "Transactional" tables (`applications`, `application_items`, `inquiries`): everything requires `authenticated`, except direct INSERT on `inquiries`. Customers submit without logging in through the RPCs below.
- Because anonymous customers can't SELECT their own just-inserted row, customer-side submission goes through **SECURITY DEFINER RPCs** (`uuhee_submit_application`, `uuhee_submit_inquiry` — see `supabase-migration-application-rpc.sql` / `supabase-migration-inquiry-rpc.sql`) instead of a direct `.insert()`, so the new row's `id` can be returned (needed to trigger the Kakao receipt notification right after).
- `applications.channel` / `inquiries.channel` record where a booking came from (홈페이지 / 직접입력 / 솜씨당 / 스마트스토어 / 주말토리 / 탈잉 / Klook / KKday / GetYourGuide / Viator / 리뷰노트 / 포포몬 / 체험뷰 / 인플; `CHANNELS` in admin.html, list shows `CH_SHORT`). The column default `'홈페이지'` covers the public RPCs; admin-added rows start as 직접입력, and the admin channel select has no blank option (a blank was saved as 홈페이지). Review/influencer channels (`FREE_CH`) fill 무료 defaults when picked: status 확정, `pay_method='free'`, `pay_status='free'`, 0원, 2인, 500ml 2병; the list shows 최초 무료 / 최종 0원 without ledger lines. See `supabase-migration-channel.sql`.
- Bookings from outside platforms (`PLATFORMS` in admin.html: 솜씨당, 주말토리, 탈잉, Klook, KKday, GetYourGuide, Viator) are prepaid: `pay_method='platform'` (플랫폼 선결제), `pay_status='card_done'` (카드완). The admin detail form fills both when such a channel is picked, and gyg-sync inserts them. `supabase-migration-platform-prepaid.sql` backfills older rows.
- Money actually received or paid back is recorded line by line in `application_payments` (결제 내역: 날짜, 방법 `purpose` 예약금/전액/잔액/추가, 상태 `kind` 결제/환불, 수단 `method` 계좌/카드/현금/스토어/플랫폼, 금액, 메모), edited in the admin detail modal (`payOps()` diff, same save-button rule). The list shows 최초결제 (first line) / 최종결제 (the rest) as methods only, with amounts in the cell tooltip, and 남은금액 = 결제금액 − (결제 − 환불). A trigger adds the first line when `pay_status` becomes a '완' value, so the deposit matcher and gyg-sync need no change. `balance_method` is legacy; it was moved into lines by `supabase-migration-payments.sql`.
- `applications.depositor` is the name the deposit will be sent from (the booking form asks for it; falls back to the applicant name). The deposit matcher accepts either name.
- Deposits go to the account in `site.pay_bank/pay_account/pay_holder` (admin → 결제수단), shown on the booking done screen and in the receipt email. It must be the 농협 account the deposit matcher watches, and match the account written in the Kakao receipt templates. `pay_method=transfer` is confirmed on the full amount, `onsite` on the deposit only (`deposit`, else `site.deposit_amount` capped at the total) — the same rule lives in `payNow()` (index.html), `depositOf()` (admin.html), send-kakao and `match.py` (private `uuhee-backup` repo).
- Deposits the matcher cannot place go into `deposit_checks` (uid+no = mail + line; `handled_at` set once staff link it or dismiss it). admin.html `showTodo()` pops up on load/refresh with those, plus status-8 applications, failed Kakao sends and new inquiries. The matcher skips rows staff already handled. There is no SMS: the owner does not want per-message cost.
- Status housekeeping is `uuhee_daily_close()`, run by `pg_cron` at 23:59 KST: 대기 without payment → 초과 at the end of the day after booking (or on the class day), 확정 → 완료 on the class day (switchable in admin 알림/자동화 관리 via `site.auto_complete_on`). See `supabase-migration-daily-close.sql`.
- Personal-data consent is a required checkbox on all three public forms; submitting without it asks via `agreed()` and proceeds only on OK. Its text, the privacy policy and the refund policy are in the `docModal` script in index.html (Korean and English, opened by `data-doc`). The refund rules are repeated in the Kakao templates and in `REFUND` in send-kakao. The privacy policy's section 4 (위탁·국외 이전) is required by 법 제30조①4 and 시행령 제31조①2 (it is what lets overseas storage go without separate consent under 제28조의8①3가) — keep its provider table in step with the services actually used.
- `uuhee_submit_application` recomputes the price from `details`, rejects a mismatch with the browser's amount, always starts at status 2, and rejects past dates / inactive classes. Keep its pricing rule in step with `priceFor()` in index.html. Anonymous direct INSERT on `applications`/`application_items` is not allowed — the RPC is the only public way in. A `BEFORE INSERT` trigger (`uuhee_check_application_capacity`) additionally rejects overbooked slots, holidays, and dates with no `schedule` row, for customers and admin alike. Both live in `supabase-migration-booking-guard.sql`.

### Auth & permissions (admin.html only)
Admin login is Supabase Auth (email/password). `admin_accounts` holds `is_master` (bool) and `perms` (JSON, per-menu `{view,create,update,delete}`). `admin.html` has a `can(menu, action)` gate used both to hide UI (menu visibility, `CRUD_MAP` capture-listener on buttons) and is **re-checked server-side** in Edge Functions for anything sensitive (account management, admin-triggered Kakao sends) — never trust the client-side gate alone when adding a new privileged action.

### Edge Functions (`supabase/functions/`)
- **`admin-accounts`**: create/update-permissions/delete admin login accounts. Requires `service_role` (Admin API for `auth.admin.*`), so it never runs in the browser. Every call re-derives the caller's identity from their JWT and re-checks `is_master` server-side before doing anything.
- **`send-kakao`**: sends KakaoTalk AlimTalk notifications via Solapi. `kind` routes behavior:
  - `app-receipt` / `inquiry-receipt` — public (no auth), triggered automatically by the customer's own browser right after a successful submission; idempotent (checks `kakao_notice` before sending so retries/duplicate calls don't double-send).
  - `app-confirm` / `inquiry-confirm` — admin-only (requires a logged-in session + `admin_accounts` permission check), triggered manually from admin.html; **not** idempotent, so admin.html shows a confirm dialog before re-sending an already-sent one.
  - `kakao_notice`: 1 receipt sent, 2 confirm sent, 3 receipt failed, 4 confirm failed, 5 staff told the customer directly. Solapi answers HTTP 200 even for messages it will not send, so `deliver()` checks `failedMessageList` and then polls the delivery status for up to 12 s.
  - Receipt and confirm emails go out through Gmail SMTP (`GMAIL_APP_PASSWORD` secret; skipped when missing) and are tracked in `applications.email_notice` so they are not sent twice. They are written in the language the customer booked in (`applications.lang`, sent by index.html with the receipt call); Kakao messages stay Korean (approved templates).
  - Template IDs and the PFID are hardcoded constants in the function (`TEMPLATES`, `PFID`) — updating them means editing and redeploying this function, not a DB row.
  - Solapi auth is custom HMAC-SHA256 (`solapiAuthHeader`) — the date format must match `date-fns`'s `formatISO()` (local-offset, no milliseconds), not `Date.toISOString()`, or Solapi rejects the signature.
  - Secrets (`SOLAPI_API_KEY`/`SOLAPI_API_SECRET`/`SOLAPI_SENDER_NUMBER`/`GMAIL_APP_PASSWORD`) are set via `supabase secrets set` by the project owner directly in their terminal — never paste or request these in chat.

### i18n
`index.html` has a single flat `I18N` object (Korean string → English string) and a `document.createTreeWalker` pass that swaps matching text nodes when the language toggle is clicked; `.trim()` is applied before lookup, so a key spanning a line break must contain a literal `\n` (matching the source text's embedded newline exactly) to match. There's no i18n library — adding a new translated string means adding one more entry to that object with the Korean text used in the HTML as the key.

### Known UI conventions worth preserving
- Text fields that should preserve the admin's line breaks rely on CSS `white-space: pre-wrap` on the rendering element/class (`.lead`, `.card .desc`, `.cat-card p`) rather than converting `\n` to `<br>`.
- In admin.html nothing is written to the server until the user presses a 저장 button: deletes (신청관리 rows, the detail modal, accounts) only mark rows, toggles (알림, 결제수단) and 휴무/개별설정 해제 wait for their save button. `unsavedList()` (settings diff against `SAVED`, plus pending deletes and the open schedule date) drives the leave-menu confirm and `beforeunload`; discarding reloads from the server. Keep new edit features on this rule.
- The 알림/자동화 관리 previews (`RECEIPT_TEMPLATE_*`, `CONFIRM_MSG`, `INQUIRY_TEMPLATE`) must match the approved Solapi templates word for word. The account number is in the templates but not in this public repo: the preview fills `#{계좌번호}` from 결제수단.
- `admin.html`'s generic table editor (`makeTable`) supports a `type: 'ta'` column for multi-line textarea cells (added for class descriptions) alongside the existing `select`/`toggle`/`check`/`image`/`num` types — reuse this instead of a one-off custom field when a table column needs multi-line input.
