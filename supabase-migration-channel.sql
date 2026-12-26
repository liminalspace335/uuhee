-- 신청·문의가 어디서 들어왔는지 (홈페이지 / 직접입력 / 솜씨당 / 스마트스토어 / 주말토리 / 탈잉)
-- 홈페이지 신청(RPC)은 이 칸을 넣지 않으므로 기본값 '홈페이지'가 들어간다. 어드민에서 추가한 건은 '직접입력'.
-- 이미 있는 건은 '홈페이지'로 채워진다 — 다르면 어드민 상세에서 바꾼다. 다시 실행해도 된다.
alter table applications add column if not exists channel text not null default '홈페이지';
alter table inquiries    add column if not exists channel text not null default '홈페이지';
