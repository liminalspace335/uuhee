/**
 * 농협 입금메일이 도착하면 GitHub 의 입금처리 워크플로를 깨운다.
 *
 * 왜 여기서 다 안 하고 GitHub 를 부르는가:
 *   농협 메일은 첨부 HTML 이 암호로 잠겨 있고, 그 안에 든 농협 스크립트가
 *   브라우저에서 실행돼야 풀린다. Apps Script 에는 브라우저가 없다.
 *   그래서 메일 감시(구글이 잘하는 일)만 여기서 하고, 복호화는 GitHub 가 한다.
 *
 * 설치:
 *   1) 프로젝트 설정 → 스크립트 속성에 GH_TOKEN 추가 (GitHub 세분화 토큰)
 *   2) setup() 을 한 번 실행 → 5분마다 도는 트리거가 걸린다
 */
const REPO  = 'liminalspace335/uuhee-backup';
const QUERY = 'from:ums-oto.nonghyup.com newer_than:2d';
const LABEL = 'nh-sent';          // 이미 GitHub 에 알린 메일 표시

function checkDeposits() {
  const label = GmailApp.getUserLabelByName(LABEL) || GmailApp.createLabel(LABEL);
  const threads = GmailApp.search(QUERY + ' -label:' + LABEL, 0, 20);
  if (!threads.length) return;    // 평소엔 여기서 끝. GitHub 를 부르지 않는다.
  dispatch(threads.length);
  // 알린 뒤에 라벨을 단다. 호출이 실패하면 라벨이 안 붙으므로 다음 번에 다시 시도한다.
  threads.forEach(function (t) { t.addLabel(label); });
}

function dispatch(n) {
  const token = PropertiesService.getScriptProperties().getProperty('GH_TOKEN');
  if (!token) throw new Error('스크립트 속성에 GH_TOKEN 이 없습니다');
  const res = UrlFetchApp.fetch('https://api.github.com/repos/' + REPO + '/dispatches', {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' },
    payload: JSON.stringify({ event_type: 'nh-mail', client_payload: { count: n } }),
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() !== 204) {
    throw new Error('GitHub 호출 실패 ' + res.getResponseCode() + ': ' + res.getContentText());
  }
  console.log('GitHub 깨움 — 새 농협 메일 ' + n + '통');
}

/** 한 번만 실행. 5분마다 checkDeposits 가 돌도록 트리거를 건다. */
function setup() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('checkDeposits').timeBased().everyMinutes(5).create();
  console.log('5분 트리거 등록 완료');
}

/** 연동 확인용. 메일 유무와 상관없이 GitHub 를 한 번 깨운다. */
function testDispatch() { dispatch(0); }
