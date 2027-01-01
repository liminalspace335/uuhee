// GetYourGuide 예약·취소 메일 → applications. Gmail 스크립트(gyg-sync/Code.gs)가 5분마다 부른다.
// 비밀키(GYG_SYNC_SECRET)로만 확인하므로 --no-verify-jwt 로 배포한다:
//   supabase functions deploy gyg-sync --use-api --no-verify-jwt
// 고객에게 알림톡·메일을 보내지 않는다(send-kakao 를 부르지 않음). 연락처는 메모에만 적는다 —
// 직원이 한국어 카톡 확정 안내를 외국인 손님에게 잘못 보내지 않게.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const CLASS_ID = 511; // 유유히 시그니처 클래스
const BRANCH_BY_OPTION: Record<string, number> = { hongdae: 207, seongsu: 208 }; // GYG 옵션명 → branches.id
const BOOKED = 3, CANCELLED = 5; // 확정, 취소

const SECRET = Deno.env.get("GYG_SYNC_SECRET") || "";
const db = createClient(Deno.env.get("SUPABASE_URL") || "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "");
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (!SECRET || req.headers.get("x-sync-secret") !== SECRET) return json({ error: "forbidden" }, 403);
  // deno-lint-ignore no-explicit-any
  let b: any;
  try { b = await req.json(); } catch { return json({ error: "bad json" }, 400); }
  const ref = String(b?.ref || "");
  if (!/^GYG[A-Z0-9]{8,12}$/.test(ref)) return json({ error: "bad ref" }, 400);

  const { data, error: readError } = await db.from("applications").select("id,status")
    .eq("source", "gyg").eq("ext_ref", ref).limit(1);
  if (readError) return json({ error: readError.message }, 500);
  const found = data[0];

  if (b.action === "cancel") {
    if (!found) return json({ result: "not_found", ref });
    if (b.dryRun) return json({ result: "would_cancel", ref });
    const { error } = await db.from("applications").update({ status: CANCELLED }).eq("id", found.id);
    return error ? json({ error: error.message }, 500) : json({ result: "cancelled", ref });
  }

  if (b.action !== "book") return json({ error: "bad action" }, 400);
  if (found) return json({ result: "exists", ref });
  const people = Number(b.people), extra = Math.max(0, Number(b.extra300) || 0);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date) || !/^\d{2}:\d{2}$/.test(b.time) || !(Number.isInteger(people) && people > 0))
    return json({ error: "bad date, time or people" }, 400);
  const key = Object.keys(BRANCH_BY_OPTION).find((k) => String(b.option || "").toLowerCase().includes(k));
  if (!key) return json({ error: "unknown option (branch): " + String(b.option || "") }, 400);
  const branchId = BRANCH_BY_OPTION[key];

  const [{ data: br }, { data: cl }] = await Promise.all([
    db.from("branches").select("name").eq("id", branchId).maybeSingle(),
    db.from("classes").select("name").eq("id", CLASS_ID).maybeSingle(),
  ]);
  const price = Number(String(b.price || "").replace(/[^\d]/g, "")) || null;
  const row = {
    source: "gyg", ext_ref: ref, channel: "GetYourGuide", status: BOOKED, lang: "en",
    pay_method: "platform", pay_status: "card_done", // 플랫폼 선결제 · 카드완 (admin.html PAYM_LAB / PAY_ST)
    branch_id: branchId, branch: br?.name || "", class_id: CLASS_ID, cls: cl?.name || "",
    sdate: b.date, stime: b.time, people, name: String(b.name || "GYG").slice(0, 100),
    size: "500ml " + people + "병" + (extra ? ", 300ml " + extra + "병" : ""),
    estimate: price,
    memo: [`[GYG] 예약번호 ${ref} · GYG 즉시확정 (결제는 GYG가 받음, 미결제 시 GYG가 취소 메일 발송)`, b.option, b.phone && `연락처 ${b.phone}`,
      b.language && `언어 ${b.language}`, b.price && `GYG 금액 ${b.price}`].filter(Boolean).join(" · "),
  };
  if (b.dryRun) return json({ result: "would_insert", row });
  const { data: ins, error } = await db.from("applications").insert(row).select("id").single();
  if (error?.code === "23505") return json({ result: "exists", ref });
  if (error) return json({ error: error.message }, 500);
  const items = [{ application_id: ins.id, size: "500ml", qty: people }];
  if (extra) items.push({ application_id: ins.id, size: "300ml", qty: extra });
  const { error: itErr } = await db.from("application_items").insert(items);
  // 수량만 못 넣은 것은 예약을 되돌릴 일이 아니다 — size 칸에 같은 내용이 있다.
  return json({ result: "inserted", ref, ...(itErr ? { itemsError: itErr.message } : {}) });
});
