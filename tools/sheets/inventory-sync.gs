/**
 * POSTIC 실시간 재고 → 구글시트 (1분마다 갱신, 보기 전용)
 *
 * 원본은 POSTIC ERP다. 이 탭에서 고친 값은 POSTIC으로 돌아가지 않고, 1분 뒤 다시 덮어써진다.
 *
 * 설치 (한 번만)
 * 1. 구글시트 → 확장 프로그램 → Apps Script → 이 파일 내용을 통째로 붙여 넣고 저장
 * 2. 왼쪽 톱니바퀴(프로젝트 설정) → 맨 아래 "스크립트 속성 추가"
 *      POSTIC_FEED_URL  https://hnnsiqgiibqgiyskdxyj.supabase.co/functions/v1/inventory-feed
 *      POSTIC_FEED_KEY  팀에서 따로 받은 값 (채팅·시트 셀·저장소에 적지 않기)
 * 3. 위쪽 함수 목록에서 setup 선택 → 실행 → 구글 권한 허용
 *    → "실시간 재고" 탭이 생기고, 그다음부터 1분마다 저절로 갱신된다
 * 끄기: stop 실행
 */

const SHEET_NAME = '실시간 재고';
const HEADER = ['No.', '상품코드', '상품명', '브랜드', '위치', '가격', '재고', '상태', '매장', '마지막 감지', '알림'];
const ALERT_BG = '#FDECEA';

function setup() {
  stop();
  ScriptApp.newTrigger('syncInventory').timeBased().everyMinutes(1).create();
  syncInventory();
}

function stop() {
  ScriptApp.getProjectTriggers()
    .filter((t) => t.getHandlerFunction() === 'syncInventory')
    .forEach((t) => ScriptApp.deleteTrigger(t));
}

function syncInventory() {
  const sheet = getSheet_();
  const stamp = Utilities.formatDate(new Date(), 'Asia/Seoul', 'M/d HH:mm:ss');
  const props = PropertiesService.getScriptProperties();
  const url = props.getProperty('POSTIC_FEED_URL');
  const key = props.getProperty('POSTIC_FEED_KEY');
  if (!url || !key) {
    setStatus_(sheet, '스크립트 속성에 POSTIC_FEED_URL, POSTIC_FEED_KEY를 넣어 주세요', true);
    return;
  }

  // 실패하면 표는 그대로 두고 맨 윗줄에만 알린다
  let res;
  try {
    res = UrlFetchApp.fetch(url, { headers: { 'x-feed-key': key }, muteHttpExceptions: true });
  } catch (e) {
    setStatus_(sheet, `연결 실패 (${stamp}) · 아래 표는 이전 값`, true);
    return;
  }
  if (res.getResponseCode() !== 200) {
    setStatus_(sheet, `연결 실패 ${res.getResponseCode()} (${stamp}) · 아래 표는 이전 값`, true);
    return;
  }

  const feed = JSON.parse(res.getContentText());
  const rows = feed.rows.map((r, i) => [
    i + 1,
    r.id,
    r.name,
    r.brand || '',
    r.location,
    r.price,
    r.on_hand === null ? '' : r.on_hand,
    r.status,
    r.presence,
    r.seen_text,
    r.alert,
  ]);

  sheet.getRange(2, 1, 1, HEADER.length).setValues([HEADER]).setFontWeight('bold');
  const last = sheet.getLastRow();
  if (last > 2) sheet.getRange(3, 1, last - 2, HEADER.length).clearContent().setBackground(null);
  if (rows.length) {
    const range = sheet.getRange(3, 1, rows.length, HEADER.length);
    range.setValues(rows);
    range.setBackgrounds(rows.map((r) => HEADER.map(() => (r[10] ? ALERT_BG : null))));
    sheet.getRange(3, 6, rows.length, 1).setNumberFormat('#,##0');
  }

  const onSale = feed.rows.filter((r) => r.status === '판매중').length;
  const inStore = feed.rows.filter((r) => r.presence === '●').length;
  const alerts = feed.rows.filter((r) => r.alert).length;
  setStatus_(
    sheet,
    `마지막 갱신 ${stamp} · ${feed.gateway.text} · 판매중 ${onSale}벌 · 매장 감지 ${inStore}벌` +
      (alerts ? ` · 확인 필요 ${alerts}건` : ''),
    !feed.gateway.alive || alerts > 0,
  );
}

function getSheet_() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = book.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = book.insertSheet(SHEET_NAME);
    sheet.setFrozenRows(2);
  }
  return sheet;
}

function setStatus_(sheet, text, warn) {
  sheet.getRange(1, 1).setValue(text).setFontColor(warn ? '#B3261E' : '#5F6368');
}
