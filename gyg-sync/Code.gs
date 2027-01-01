// 유유히 — GetYourGuide 예약 메일 → 홈페이지 예약 (5분마다)
// uuheess@gmail.com 으로 로그인한 script.google.com 프로젝트에 붙여넣는다.
// 스크립트 속성: SYNC_URL (gyg-sync 함수 주소), SYNC_SECRET (Supabase 의 GYG_SYNC_SECRET 과 같은 값), DRY_RUN (처음엔 true)
// 메일은 읽기만 한다. 지우거나 답장하지 않는다.

// ▼ 유유히 값
var PRODUCT_KEYWORD = 'Korean Infused Liquor Making Class'; // GYG 상품명의 일부
var OPTION_RE = /\b(?:Hongdae|Seongsu)(?:\s+Studio\s+Class)?\b/i;           // 옵션: Hongdae Studio Class / Seongsu Studio Class
var EXTRA_RE = /(\d+)\s*\*?\s*[x×]\*?\s*Extra\s*300\s*ml/i;           // 추가 옵션: "1 x Extra 300 ml bottle …" (2027-01-01 실제 메일로 확인)
var PRICE_RE = /(?:₩|KRW)\s*([\d.,]*\d)/;                  // GYG 메일의 금액
// ▲

var MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july',
  'august', 'september', 'october', 'november', 'december'];
function pad2(n) { return ('0' + Number(n)).slice(-2); }

// 메일 본문 → 예약 정보. 예약·취소 메일이 아니면 null
function parseGygMail(text) {
  var t = String(text || '').replace(/\r/g, '').replace(/[ \t\u00a0]+/g, ' ');
  var ref = (t.match(/\bGYG[A-Z0-9]{8,12}\b/) || [])[0];
  if (!ref) return null;
  var out = { ref: ref };
  if (/was cancel+ed|has been cancel+ed|booking cancel+ed|cancel+ation of booking/i.test(t)) out.action = 'cancel';
  else if (/Number of participants/i.test(t)) out.action = 'book';
  else return null;
  if (out.action === 'cancel') return out;

  var d = t.match(/(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),\s*(\d{4}),?\s+(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (d) {
    out.date = d[3] + '-' + pad2(MONTHS.indexOf(d[1].toLowerCase()) + 1) + '-' + pad2(d[2]);
    out.time = pad2(Number(d[4]) % 12 + (/pm/i.test(d[6]) ? 12 : 0)) + ':' + d[5];
  }
  // "1 x Adult (Age 19 - 99)" 처럼 온다. 같은 칸에 "1 x Extra 300 ml bottle"(추가 옵션)도 오므로 사람 줄만 더한다.
  var m, re = /(\d+)\s*\*?\s*[x×]\*?\s*(?:Adults?|Child(?:ren)?|Youth|Seniors?|Students?|Participants?|Persons?|People)\b/gi;
  out.people = 0;
  while ((m = re.exec(t))) out.people += Number(m[1]);

  function pick(r) { return ((t.match(r) || [])[1] || '').trim(); }
  out.option = ((t.match(OPTION_RE) || [])[0] || '').trim();
  out.extra300 = Number(pick(EXTRA_RE)) || 0;
  // 한 줄로 올 때는 "이름 이메일 Phone: … Language: …" 이 이어 붙어 오므로 이메일·Phone 앞에서 자른다
  out.name = pick(/Main customer\s*:?\s*\n*\s*([^\n]+)/i).split(/\s+\S+@\S+|\s*Phone:|\s*\|/)[0].trim();
  out.option = out.option.replace(/[\s|*]+$/, '');
  out.phone = pick(/Phone:\s*(\+?\d[\d\s()-]{6,}\d)/i).replace(/\s+/g, '');
  out.language = pick(/\bLanguage:\s*([A-Za-z]+)/);
  var p = t.match(PRICE_RE);
  out.price = p ? '₩' + p[1] : '';
  return out;
}

function send(info) {
  var p = PropertiesService.getScriptProperties();
  var url = p.getProperty('SYNC_URL'), secret = p.getProperty('SYNC_SECRET');
  if (!url || !secret) throw new Error('스크립트 속성 SYNC_URL, SYNC_SECRET을 먼저 넣으세요.');
  var res = UrlFetchApp.fetch(url, {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { 'x-sync-secret': secret }, payload: JSON.stringify(info)
  });
  Logger.log(info.action + ' ' + info.ref + ' → ' + res.getResponseCode() + ' ' + res.getContentText());
  return res;
}

// 5분마다 실행되는 본체
function syncGygMails() {
  var props = PropertiesService.getScriptProperties();
  var dryRun = props.getProperty('DRY_RUN') !== 'false';
  var done = JSON.parse(props.getProperty('DONE_IDS') || '[]');
  var msgs = [];
  GmailApp.search('from:getyourguide.com newer_than:3d', 0, 50).forEach(function (th) {
    msgs = msgs.concat(th.getMessages());
  });
  msgs.sort(function (a, b) { return a.getDate() - b.getDate(); }); // 예약 → 취소 순서 유지

  msgs.forEach(function (m) {
    var id = m.getId();
    if (done.indexOf(id) >= 0) return;
    var body = m.getSubject() + '\n' + m.getPlainBody(), info = parseGygMail(body);
    var other = info && info.action === 'book' && PRODUCT_KEYWORD &&
      body.replace(/\s+/g, ' ').indexOf(PRODUCT_KEYWORD) < 0;
    if (!info || other) { if (!dryRun) done.push(id); return; }

    if (info.action === 'book' && (!info.date || !info.time || !info.people || !info.option)) {
      Logger.log('읽기 실패 ' + info.ref + ' ' + JSON.stringify(info));
      if (!dryRun) { alertMe(info.ref, '날짜, 시간, 인원 또는 지점(옵션)을 읽지 못했어요.', m); done.push(id); }
      return;
    }
    info.dryRun = dryRun;
    var res = send(info), code = res.getResponseCode();
    if (dryRun) return;
    if (code < 300) done.push(id);
    else if (code >= 400 && code < 500) { alertMe(info.ref, '서버가 거절했어요: ' + res.getContentText(), m); done.push(id); }
    // 500번대 오류는 다음 실행 때 다시 시도
  });
  if (!dryRun) props.setProperty('DONE_IDS', JSON.stringify(done.slice(-300)));
}

function alertMe(ref, why, m) {
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), '[홈페이지 연동] GYG 예약 확인 필요 - ' + ref,
    '예약번호: ' + ref + '\n내용: ' + why + '\n메일 제목: ' + m.getSubject() + '\n\n어드민 신청관리에 직접 등록해 주세요 (채널 GetYourGuide).');
}

// 서버 연결 시험, 또는 빠진 예약을 직접 넣을 때 사용 (dryRun: true 면 저장하지 않음)
function sendOne() {
  send({ action: 'book', ref: 'GYGTEST00001', date: '2030-01-01', time: '14:00', people: 2, extra300: 0,
    option: 'Hongdae Studio Class', name: 'TEST', phone: '', language: 'English', price: '₩70,000', dryRun: true });
}

// 메일 형식 확인: 최근 GYG 메일을 읽어 결과만 로그로 보여 준다(서버로 보내지 않음)
function previewParse() {
  GmailApp.search('from:getyourguide.com newer_than:30d', 0, 10).forEach(function (th) {
    th.getMessages().forEach(function (m) { Logger.log(m.getSubject() + ' → ' + JSON.stringify(parseGygMail(m.getSubject() + '\n' + m.getPlainBody()))); });
  });
}

// 가동할 때 한 번만 실행: 5분마다 자동 실행 등록
function installTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'syncGygMails') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('syncGygMails').timeBased().everyMinutes(5).create();
}
