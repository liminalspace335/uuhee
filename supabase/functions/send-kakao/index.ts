// 유유히 — 카카오 알림톡(솔라피) 발송 전용 Edge Function
//
// 솔라피 API Key/Secret은 절대 브라우저 코드에 넣지 않는다. 이 함수 안에서만
// 환경변수(Supabase 비밀값)로 읽어 서버 쪽에서 솔라피로 발송한다.
//
// kind:
//  - 'app-receipt'     : 클래스 신청 접수 안내(결제수단별 템플릿 자동 선택) — 고객이 결제수단
//                        선택 후 신청을 마치면 index.html에서 인증 없이 호출한다(공개 흐름).
//                        이미 카톡알림이 기록된 건은 중복 발송하지 않고 그대로 성공 처리한다.
//  - 'app-confirm'     : 예약 확정 안내 — 관리자만 호출 가능(로그인 세션 필요).
//  - 'inquiry-receipt' : 단체·기업 문의 접수 안내 — 고객이 문의를 접수하면 index.html에서
//                        인증 없이 호출한다(공개 흐름). app-receipt와 마찬가지로 이미 카톡알림이
//                        기록된 건은 중복 발송하지 않는다.
//  - 'inquiry-confirm' : 문의 확정 안내 — 관리자만 호출 가능(로그인 세션 필요).
//
// kakao_notice: 1 접수 발송, 2 확정 발송, 3 접수 실패, 4 확정 실패, 5 실패 후 직원이 직접 안내
// 신청 접수·확정은 이메일을 적은 고객에게 메일도 보낸다(email_notice: 1 접수, 2 확정).
// 발송 실패·입금 오류·새 문의는 어드민을 열 때 "확인할 일" 팝업으로 보여준다(admin.html showTodo).
//
// 배포: supabase functions deploy send-kakao --project-ref <project-ref>
// 사전 준비(비밀값 등록, 터미널에서 직접 실행):
//   supabase secrets set SOLAPI_API_KEY=... SOLAPI_API_SECRET=... SOLAPI_SENDER_NUMBER=01000000000
//   supabase secrets set GMAIL_APP_PASSWORD=...   (없으면 메일만 건너뛴다)

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6.9.16";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SOLAPI_API_KEY = Deno.env.get("SOLAPI_API_KEY");
const SOLAPI_API_SECRET = Deno.env.get("SOLAPI_API_SECRET");
const SOLAPI_SENDER_NUMBER = Deno.env.get("SOLAPI_SENDER_NUMBER");
const GMAIL_USER = "uuheess@gmail.com";
const GMAIL_APP_PASSWORD = Deno.env.get("GMAIL_APP_PASSWORD");

const PFID = "KA01PF260721081535097q1VDJEItaUC";
const TEMPLATES: Record<string, string> = {
  "app-receipt-transfer": "KA01TP261218121935260eHKlGTaTLG3",
  "app-receipt-onsite": "KA01TP261218123653475I6IgyNEk7MV",
  "app-receipt-smartstore": "KA01TP261222150613483kV3kiH279cT",
  "app-confirm": "KA01TP26121812450394284fIMt5bVVy",
  "inquiry-receipt": "KA01TP260721095352213nbtPJ5jNnXG",
};

function fmtPhone(v: string | null | undefined): string {
  const d = String(v || "").replace(/\D/g, "");
  if (!d) return "-";
  if (/^02/.test(d)) {
    if (d.length === 9) return d.slice(0, 2) + "-" + d.slice(2, 5) + "-" + d.slice(5);
    if (d.length === 10) return d.slice(0, 2) + "-" + d.slice(2, 6) + "-" + d.slice(6);
    return d;
  }
  if (d.length === 10) return d.slice(0, 3) + "-" + d.slice(3, 6) + "-" + d.slice(6);
  if (d.length === 11) return d.slice(0, 3) + "-" + d.slice(3, 7) + "-" + d.slice(7);
  return d;
}

function qtyText(qty: Record<string, unknown> | null | undefined, en = false) {
  if (!qty) return "-";
  const parts: string[] = [];
  Object.keys(qty).forEach((k) => {
    const v = qty[k];
    if (v) parts.push(`${k} × ${v}${en ? "" : "병"}`);
  });
  return parts.length ? parts.join(", ") : "-";
}

// 솔라피 공식 Node SDK(src/lib/authenticator.ts)의 서명 방식을 그대로 재현한다.
// date는 date-fns formatISO 기본 포맷(밀리초 없음, Z 대신 오프셋 표기)과 동일하게 맞춘다.
function solapiFormatISO(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const offsetMin = -d.getTimezoneOffset();
  const sign = offsetMin >= 0 ? "+" : "-";
  const absMin = Math.abs(offsetMin);
  const offH = pad(Math.floor(absMin / 60));
  const offM = pad(absMin % 60);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${sign}${offH}:${offM}`;
}
function solapiSalt(len = 32): string {
  const alphabet = "1234567890abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  let out = "";
  for (let i = 0; i < len; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}
async function solapiAuthHeader(apiKey: string, apiSecret: string) {
  const date = solapiFormatISO(new Date());
  const salt = solapiSalt(32);
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(apiSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sigBuf = await crypto.subtle.sign("HMAC", key, enc.encode(date + salt));
  const signature = Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `HMAC-SHA256 apiKey=${apiKey}, date=${date}, salt=${salt}, signature=${signature}`;
}

async function solapi(path: string, init: RequestInit = {}) {
  const res = await fetch("https://api.solapi.com/messages/v4/" + path, {
    ...init,
    headers: {
      Authorization: await solapiAuthHeader(SOLAPI_API_KEY!, SOLAPI_API_SECRET!),
      "Content-Type": "application/json",
    },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.errorMessage || body?.message || `솔라피 응답 오류(${res.status})`);
  return body;
}

// 접수된 묶음 번호를 돌려준다. 솔라피는 보낼 수 없는 메시지도 HTTP 200 으로 답하고
// failedMessageList 에만 적어 두므로, 응답 코드만 보면 실패가 성공으로 기록된다.
async function sendMessage(message: Record<string, unknown>): Promise<string> {
  const body = await solapi("send-many/detail", {
    method: "POST",
    body: JSON.stringify({ messages: [{ from: SOLAPI_SENDER_NUMBER, ...message }] }),
  });
  const bad = body?.failedMessageList?.[0];
  if (bad) throw new Error(bad.statusMessage || `솔라피 접수 거절(${bad.statusCode})`);
  return String(body?.groupInfo?.groupId || body?.groupInfo?._id || "");
}

// 접수된 뒤 카카오가 거절하는 경우(미승인 템플릿, 카카오톡 미사용 번호 등)를 잡는다.
// 2000·3000 은 처리 중, 4000 은 수신 완료, 나머지는 실패다.
// ponytail: 12초까지만 기다린다. 그 뒤에 실패하는 건은 못 잡는다 — 문제가 되면 솔라피 웹훅으로 바꾼다.
async function assertDelivered(groupId: string) {
  if (!groupId) return;
  for (let i = 0; i < 6; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    const body = await solapi("list?limit=1&groupId=" + encodeURIComponent(groupId)).catch(() => null);
    const m = Object.values(body?.messageList || {})[0] as
      | { statusCode?: string; reason?: string }
      | undefined;
    const code = String(m?.statusCode || "");
    if (code === "4000") return;
    if (code && code !== "2000" && code !== "3000") throw new Error(m?.reason || `카카오톡 발송 실패(${code})`);
  }
}

type Row = Record<string, any>;
// deno-lint-ignore no-explicit-any
type Db = any;

// 보내고 결과를 kakao_notice 에 남긴다. 성공 1·2, 실패 3·4.
async function deliver(
  db: Db, table: string, id: unknown, ok: 1 | 2, to: string,
  templateId: string, variables: Record<string, string>, extra: Row = {},
) {
  const save = (patch: Row) => db.from(table).update(patch).eq("id", id);
  try {
    const gid = await sendMessage({ to, kakaoOptions: { pfId: PFID, templateId, variables } });
    const { error } = await save({ kakao_notice: ok, ...extra });
    if (error) throw new Error("발송은 성공했지만 기록 저장에 실패했습니다: " + error.message);
    await assertDelivered(gid);
  } catch (e) {
    await save({ kakao_notice: ok + 2 });
    throw e;
  }
}

const esc = (v: unknown) =>
  String(v ?? "").replace(/[<>&"]/g, (ch) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[ch]!));
const REFUND = [
  "4일 전까지 취소: 100% 환불", "3일 전 취소: 70% 환불", "2일 전 취소: 50% 환불", "1일 전 및 당일: 변경 및 취소 불가",
];
const REFUND_EN = [
  "4 or more days before: 100% refund", "3 days before: 70% refund", "2 days before: 50% refund",
  "1 day before or same day: no changes or cancellations",
];
// 메일은 손님이 신청한 언어로 쓴다(applications.lang). 카카오 알림톡은 승인된 한국어 템플릿 그대로다.
function mailHtml(lead: string, blocks: [string, [string, string][]][], notes: string[], en = false) {
  const li = (a: string[]) => `<ul style="margin:0;padding-left:18px">${a.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
  const h = (t: string) => `<h3 style="margin:26px 0 8px;font-size:16px">${esc(t)}</h3>`;
  return `<div style="max-width:560px;margin:0 auto;padding:28px 20px;color:#292825;font-size:15px;line-height:1.7;font-family:sans-serif">` +
    `<h2 style="margin:0 0 14px;font-size:22px;font-weight:600">${en ? "UUHEE" : "유유히"}</h2><p style="margin:0">${esc(lead)}</p>` +
    blocks.map(([t, rows]) =>
      h(t) + `<table style="width:100%;border-collapse:collapse;font-size:15px">` + rows.map(([k, v]) =>
        `<tr><td style="padding:7px 12px 7px 0;width:110px;color:#6F6D67;border-bottom:1px solid #E6E5E0">${esc(k)}</td>` +
        `<td style="padding:7px 0;border-bottom:1px solid #E6E5E0">${esc(v)}</td></tr>`).join("") + `</table>`
    ).join("") + h(en ? "Good to know" : "안내") + li(notes) + h(en ? "Cancellations and refunds" : "취소와 환불") + li(en ? REFUND_EN : REFUND) + `</div>`;
}

// 같은 메일을 두 번 보내지 않게 먼저 email_notice 를 잡고 보낸다. force 는 직원이 다시 보낼 때.
async function mailOnce(db: Db, a: Row, n: 1 | 2, subject: string, html: string, force = false) {
  const to = String(a.email || "").trim();
  if (!GMAIL_APP_PASSWORD || !/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(to)) return "skip";
  let q = db.from("applications").update({ email_notice: n }).eq("id", a.id);
  if (!force) q = q.or(`email_notice.is.null,email_notice.lt.${n}`);
  const { data, error } = await q.select("id");
  if (error) { console.error("email_notice 저장 실패", error.message); return "skip"; }
  if (!data?.length) return "already";
  try {
    await nodemailer.createTransport({
      host: "smtp.gmail.com", port: 465, secure: true,
      auth: { user: GMAIL_USER, pass: GMAIL_APP_PASSWORD.replace(/\s/g, "") },
    }).sendMail({ from: { name: "유유히", address: GMAIL_USER }, to, subject, html });
    return "sent";
  } catch (e) {
    console.error("메일 발송 실패", e);
    await db.from("applications").update({ email_notice: a.email_notice ?? null }).eq("id", a.id);
    return "failed";
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST만 허용됩니다." }, 405);

  try {
    if (!SOLAPI_API_KEY || !SOLAPI_API_SECRET || !SOLAPI_SENDER_NUMBER) {
      return json({ error: "솔라피 발신 정보(API Key/Secret/발신번호)가 서버에 설정되지 않았습니다." }, 500);
    }

    const body = await req.json().catch(() => ({}));
    const kind = body?.kind as string;
    const id = body?.id;
    if (!kind || id == null) return json({ error: "kind, id가 필요합니다." }, 400);

    const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    // 부른 쪽: service(입금 자동매칭) / staff(신청관리 수정 권한이 있는 관리자) / 그 외(고객 브라우저)
    const authHeader = req.headers.get("Authorization") || "";
    const bearer = authHeader.replace(/^Bearer\s+/i, "").trim();
    let role: "service" | "staff" | "" = "";
    if (SUPABASE_SERVICE_ROLE_KEY && bearer === SUPABASE_SERVICE_ROLE_KEY) role = "service";
    else if (bearer && bearer !== SUPABASE_ANON_KEY) {
      const caller = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        global: { headers: { Authorization: authHeader } },
      });
      const { data: userData } = await caller.auth.getUser();
      if (userData?.user?.email) {
        const { data: acct } = await admin
          .from("admin_accounts")
          .select("perms,is_master")
          .eq("email", userData.user.email)
          .maybeSingle();
        if (acct?.is_master || acct?.perms?.list?.update) role = "staff";
      }
    }
    if ((kind === "app-confirm" || kind === "inquiry-confirm") && !role) {
      return json({ error: "이 작업을 수행할 권한이 없습니다." }, 403);
    }

    if (kind === "app-receipt" || kind === "app-confirm") {
      const { data: a, error: aerr } = await admin
        .from("applications")
        .select("*")
        .eq("id", id)
        .maybeSingle();
      if (aerr || !a) return json({ error: "신청 건을 찾을 수 없습니다." }, 404);
      const to = String(a.phone || "").replace(/[^0-9]/g, "");
      if (!to) return json({ error: "수신자 연락처가 없습니다." }, 400);
      const failed = (e: unknown) => json({ error: String((e as Error)?.message || e) }, 500);
      // 언어는 첫 접수 안내 때 손님 브라우저가 알려 주고(lang), 확정 메일도 그 언어로 보낸다.
      const en = (a.lang ?? (kind === "app-receipt" && body?.lang === "en" ? "en" : "ko")) === "en";
      if (en && a.lang == null) await admin.from("applications").update({ lang: "en" }).eq("id", id).is("lang", null);
      const t = (ko: string, e: string) => (en ? e : ko);
      let branchName = a.branch || "-", className = a.cls || "-";
      if (en) {
        const [{ data: b }, { data: cl }] = await Promise.all([
          admin.from("branches").select("name_en").eq("id", a.branch_id).maybeSingle(),
          admin.from("classes").select("name_en").eq("id", a.class_id).maybeSingle(),
        ]);
        branchName = b?.name_en || branchName;
        className = cl?.name_en || className;
      }
      const won = (n: number) => (en ? "₩" + n.toLocaleString() : n.toLocaleString() + "원");
      const booking: [string, string][] = [
        [t("이름", "Name"), a.name || "-"], [t("지점", "Branch"), branchName],
        [t("일시", "Date and time"), `${a.sdate || "-"} ${a.stime || ""}`],
        [t("클래스", "Class"), className], [t("인원", "Guests"), `${a.people ?? "-"}${t("명", "")}`],
      ];

      if (kind === "app-receipt") {
        if (a.kakao_notice === 1 || a.kakao_notice === 2) return json({ ok: true, alreadySent: true });
        // 실패한 건을 다시 보내는 것은 직원만 할 수 있다(누구나 부를 수 있는 주소라서).
        if (a.kakao_notice && !role) return json({ error: "이미 처리된 건입니다." }, 409);
        // pay_method는 코드(transfer/smartstore/onsite)로 저장된다.
        // 코드화 이전에 저장된 한글 라벨도 그대로 받아준다.
        const pm = String(a.pay_method || "");
        const variant = (pm === "smartstore" || /스토어/.test(pm))
          ? "smartstore"
          : (pm === "onsite" || /현장/.test(pm))
          ? "onsite"
          : "transfer";
        const { data: items } = await admin
          .from("application_items")
          .select("size,qty")
          .eq("application_id", id);
        const qty: Record<string, unknown> = {};
        (items || []).forEach((it: { size: string; qty: unknown }) => {
          qty[it.size] = it.qty;
        });
        const amt = a.estimate == null ? 0 : Math.round(Number(a.estimate));
        // 입금액: 현장결제는 예약금(어드민이 정한 값 우선, 총액을 넘지 않게), 그 외는 전액 — admin.html depositOf() 와 같은 규칙.
        const { data: site } = await admin.from("site").select("deposit_amount,pay_bank,pay_account,pay_holder").eq("id", "uuhee").maybeSingle();
        const { data: br } = await admin.from("branches").select("phone").eq("id", a.branch_id).maybeSingle();
        const dep = Math.round(Number(site?.deposit_amount) || 0);
        const payNow = a.deposit != null
          ? Math.round(Number(a.deposit))
          : variant === "onsite"
          ? (amt > 0 ? Math.min(dep, amt) : dep)
          : amt;
        const variables = {
          "#{입금자명}": a.depositor || a.name || "-",
          "#{입금액}": payNow.toLocaleString(),
          "#{매장연락처}": fmtPhone(br?.phone),
          "#{이름}": a.name || "-",
          "#{연락처}": fmtPhone(a.phone),
          // 문구가 "유유히 #{지점명}점" 이라 지점 이름 앞의 "유유히"는 뗀다.
          "#{지점명}": String(a.branch || "-").replace(/^유유히\s*/, ""),
          "#{일자}": a.sdate || "-",
          "#{시간}": a.stime || "-",
          "#{클래스명}": a.cls || "-",
          "#{인원}": String(a.people ?? "-"),
          "#{신청내용}": qtyText(qty),
          "#{결제금액}": amt.toLocaleString(),
        };
        const phone = fmtPhone(br?.phone);
        const pay: [string, string][] = variant === "smartstore"
          ? [[t("결제 방법", "Payment"), t("스마트스토어 카드 결제", "Card payment on Naver Smart Store")], [t("결제 금액", "Amount"), won(amt)]]
          : [
            ...(site?.pay_account
              ? [[t("은행", "Bank"), site.pay_bank || "-"], [t("계좌번호", "Account number"), site.pay_account],
                [t("예금주", "Account holder"), site.pay_holder || "-"]] as [string, string][]
              : []),
            [t("입금자명", "Payer name"), a.depositor || a.name || "-"],
            [variant === "onsite" ? t("예약금", "Deposit") : t("입금액", "Amount"), won(payNow)],
            ...(variant === "onsite" ? [[t("총 결제 금액", "Total"), won(amt)]] as [string, string][] : []),
          ];
        const [k, m] = await Promise.allSettled([
          deliver(admin, "applications", id, 1, to, TEMPLATES["app-receipt-" + variant], variables),
          mailOnce(admin, a, 1, t("[유유히] 클래스 신청이 접수되었습니다", "[UUHEE] We have received your booking"), mailHtml(
            variant === "smartstore"
              ? t("신청해 주셔서 감사합니다. 스마트스토어 결제가 확인되면 예약이 확정됩니다.",
                "Thank you for booking. Your booking is confirmed once your Smart Store payment goes through.")
              : t("신청해 주셔서 감사합니다. 아래 금액이 입금되면 예약이 확정됩니다.",
                "Thank you for booking. Your booking is confirmed once we receive the amount below."),
            [[t("접수 내역", "Your booking"), [...booking, [t("신청 내용", "Bottles"), qtyText(qty, en)]]],
              [variant === "smartstore" ? t("결제", "Payment") : t("입금 안내", "How to pay"), pay]],
            variant === "smartstore"
              ? [t(`문의: ${phone}`, `Questions: ${phone}`)]
              : [
                t("24시간 안에 입금되지 않으면 신청이 자동으로 취소됩니다.",
                  "If we do not receive your payment within 24 hours, the booking is cancelled automatically."),
                t(`한 번에 입금해 주세요. 나눠서 입금하시거나 입금자명·금액이 다르면 자동으로 확인되지 않습니다. 이 경우 매장(${phone})으로 연락해 주세요.`,
                  `Please pay in one transfer. Split payments, or a different payer name or amount, cannot be checked automatically. If that happens, please contact the branch (${phone}).`),
              ],
            en,
          )),
        ]);
        if (k.status === "rejected") return failed(k.reason);
        return json({ ok: true, mail: m.status === "fulfilled" ? m.value : "failed" });
      }

      // app-confirm — once:true 면 이미 보낸 건은 건너뛴다(자동 발송용).
      // 어드민에서 사람이 누르는 재발송은 once 없이 오므로 그대로 다시 보낸다.
      if (body?.once && a.kakao_notice === 2) return json({ ok: true, alreadySent: true });
      const [k, m] = await Promise.allSettled([
        deliver(admin, "applications", id, 2, to, TEMPLATES["app-confirm"], {}, { status: 3 }),
        mailOnce(admin, a, 2, t("[유유히] 예약이 확정되었습니다", "[UUHEE] Your booking is confirmed"), mailHtml(
          t("예약이 확정되었습니다. 매장에서 뵙겠습니다.", "Your booking is confirmed. We look forward to seeing you."),
          [[t("예약 내역", "Your booking"), booking]], en
            ? [
              "Please bring your ID.",
              "Classes start on time. If you arrive more than 20 minutes late, we may not be able to run your class.",
              "The class includes a tasting, so we recommend public transport.",
              "Outside food and drinks are not allowed.",
            ]
            : [
              "방문하실 때 신분증을 꼭 가져와 주세요.",
              "정각에 시작합니다. 예약 시간에서 20분 넘게 늦으시면 수업을 진행하기 어렵습니다.",
              "담금주 시음이 있어 대중교통 이용을 권해 드립니다.",
              "음식물과 음료는 반입하실 수 없습니다.",
            ],
          en,
        ), !body?.once),
      ]);
      if (k.status === "rejected") return failed(k.reason);
      return json({ ok: true, mail: m.status === "fulfilled" ? m.value : "failed" });
    }

    if (kind === "inquiry-receipt" || kind === "inquiry-confirm") {
      const { data: g, error: gerr } = await admin.from("inquiries").select("*").eq("id", id).maybeSingle();
      if (gerr || !g) return json({ error: "문의 건을 찾을 수 없습니다." }, 404);
      const to = String(g.phone || "").replace(/[^0-9]/g, "");
      if (!to) return json({ error: "수신자 연락처가 없습니다." }, 400);

      if (kind === "inquiry-receipt") {
        if (g.kakao_notice === 1 || g.kakao_notice === 2) return json({ ok: true, alreadySent: true });
        if (g.kakao_notice && !role) return json({ error: "이미 처리된 건입니다." }, 409);
        const variables = {
          "#{회사단체명}": g.company || "-",
          "#{담당자명}": g.name || "-",
          "#{연락처}": fmtPhone(g.phone),
          "#{지점명}": g.branch || "-",
          "#{인원}": g.isize || "-",
          "#{문의내용}": g.msg || "-",
        };
        await deliver(admin, "inquiries", id, 1, to, TEMPLATES["inquiry-receipt"], variables);
        return json({ ok: true });
      }

      // inquiry-confirm
      await deliver(admin, "inquiries", id, 2, to, TEMPLATES["app-confirm"], {}, { status: 3 });
      return json({ ok: true });
    }

    return json({ error: "알 수 없는 kind입니다." }, 400);
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});
