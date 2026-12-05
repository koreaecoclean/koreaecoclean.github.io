/**
 * ============================================================
 *  코리아 에코크린 — 홈페이지 관리자 저장소 (Google Apps Script)
 * ============================================================
 *
 *  쓰는 법 (3분)
 *   1. 구글 시트(‘코리아 에코크린 홈페이지 관리자’)를 엽니다.
 *   2. 확장 프로그램 → Apps Script 를 누릅니다.
 *   3. 이 파일 내용 전체를 Code.gs 에 붙여넣고 저장(Ctrl+S)합니다.
 *   4. 오른쪽 위 [배포] → [새 배포] → 유형 ‘웹 앱’
 *        · 다음 사용자로 실행 : 나
 *        · 액세스 권한         : 모든 사용자
 *      → [배포] → 나오는 ‘웹 앱 URL(…/exec)’을 복사합니다.
 *   5. 홈페이지 관리자 페이지(…/admin/) → [설정] 탭 → 웹 앱 URL 붙여넣기 → [저장] → [연결 테스트]
 *
 *  시트 구성 (처음 호출할 때 자동으로 만듭니다)
 *   · 설정      : B1 = 홈페이지 설정 JSON, B2 = 마지막 저장 시각
 *   · 통계로그  : 시각 · 이벤트 · 라벨 · 기기 · 페이지 · metaJson · 접수시각
 *   · 견적문의  : 접수시각 · 공간유형 · 지역 · 희망주기 · 연락처 · 메모 · 페이지 · 기기
 *
 *  관리자 PIN
 *   · 아래 ADMIN_PIN 을 바꾸거나, Apps Script [프로젝트 설정] → [스크립트 속성]에
 *     ADMIN_PIN 이라는 이름으로 값을 넣으면 그 값이 우선합니다.
 *   · 홈페이지 관리자 페이지의 로그인 PIN 과 같은 값으로 맞춰 주세요.
 *
 *  v1.0.0 · 2026-12-05
 * ============================================================
 */

var ADMIN_PIN = '8369';
var SERVICE = 'kec-site-admin';
var VERSION = '1.0.0';
var TIMEZONE = 'Asia/Seoul';

var SHEET_CONFIG = '설정';
var SHEET_LOG = '통계로그';
var SHEET_QUOTE = '견적문의';

var LOG_HEADERS = ['시각', '이벤트', '라벨', '기기', '페이지', 'metaJson', '접수시각'];
var QUOTE_HEADERS = ['접수시각', '공간유형', '지역', '희망주기', '연락처', '메모', '페이지', '기기'];

/* ------------------------------------------------------------ */
/*  요청 처리                                                    */
/* ------------------------------------------------------------ */

function doGet(e) {
  try {
    var params = (e && e.parameter) || {};
    var action = String(params.action || 'ping');

    if (action === 'getConfig') {
      ensureSheets_();
      return jsonOut({
        ok: true,
        version: VERSION,
        config: readConfig_(),
        updatedAt: readConfigMeta_()
      });
    }

    if (action === 'getStats') {
      if (!checkPin_(params.pin)) return jsonOut({ ok: false, error: 'bad-pin', message: '관리자 PIN이 올바르지 않습니다.' });
      var from = parseDate_(params.from);
      var to = parseDate_(params.to);
      var events = readStats_(from, to);
      return jsonOut({ ok: true, version: VERSION, count: events.length, events: events });
    }

    if (action === 'ping') {
      ensureSheets_();
      var sheet = getSpreadsheet_();
      return jsonOut({
        ok: true,
        service: SERVICE,
        version: VERSION,
        sheet: sheet.getUrl(),
        configSavedAt: readConfigMeta_(),
        rows: Math.max(0, sheet.getSheetByName(SHEET_LOG).getLastRow() - 1),
        time: nowIso_()
      });
    }

    return jsonOut({ ok: true, service: SERVICE, version: VERSION, time: nowIso_() });
  } catch (error) {
    return jsonOut({ ok: false, error: 'server-error', message: String((error && error.message) || error) });
  }
}

function doPost(e) {
  try {
    var body = parseBody_(e);
    var action = String(body.action || '');

    if (action === 'logEvent') {
      var list = Array.isArray(body.events) ? body.events : [body];
      ensureSheets_();
      var saved = 0;
      for (var i = 0; i < list.length; i += 1) {
        if (logEvent_(list[i] || {})) saved += 1;
      }
      return jsonOut({ ok: true, saved: saved });
    }

    if (action === 'saveConfig') {
      if (!checkPin_(body.pin)) return jsonOut({ ok: false, error: 'bad-pin', message: '관리자 PIN이 올바르지 않습니다.' });
      var config = body.config;
      if (!config || typeof config !== 'object' || !config.heroTitle) {
        return jsonOut({ ok: false, error: 'bad-config', message: '설정 내용이 비어 있습니다.' });
      }
      ensureSheets_();
      saveConfig_(config);
      return jsonOut({ ok: true, savedAt: nowIso_() });
    }

    if (action === 'ping') {
      ensureSheets_();
      return jsonOut({ ok: true, service: SERVICE, version: VERSION, time: nowIso_() });
    }

    return jsonOut({ ok: false, error: 'unknown-action', message: '알 수 없는 요청입니다: ' + action });
  } catch (error) {
    return jsonOut({ ok: false, error: 'server-error', message: String((error && error.message) || error) });
  }
}

/* ------------------------------------------------------------ */
/*  시트 준비                                                    */
/* ------------------------------------------------------------ */

function getSpreadsheet_() {
  var active = null;
  try {
    active = SpreadsheetApp.getActiveSpreadsheet();
  } catch (error) {
    active = null;
  }
  if (active) return active;

  var properties = PropertiesService.getScriptProperties();
  var id = properties.getProperty('SPREADSHEET_ID');
  if (id) {
    try {
      return SpreadsheetApp.openById(id);
    } catch (error) { /* 아래에서 새로 만듭니다 */ }
  }
  var created = SpreadsheetApp.create('코리아 에코크린 홈페이지 관리자');
  properties.setProperty('SPREADSHEET_ID', created.getId());
  return created;
}

function ensureSheets_() {
  var ss = getSpreadsheet_();
  ensureSheet_(ss, SHEET_CONFIG, null);
  ensureSheet_(ss, SHEET_LOG, LOG_HEADERS);
  ensureSheet_(ss, SHEET_QUOTE, QUOTE_HEADERS);
  return ss;
}

function ensureSheet_(ss, name, headers) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    if (headers) writeHeaders_(sheet, headers);
  } else if (headers && sheet.getLastRow() === 0) {
    writeHeaders_(sheet, headers);
  }
  return sheet;
}

function writeHeaders_(sheet, headers) {
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, 1, headers.length).setBackground('#0b2545').setFontColor('#ffffff');
}

/* ------------------------------------------------------------ */
/*  설정 읽기 · 쓰기                                             */
/* ------------------------------------------------------------ */

function readConfig_() {
  var sheet = getSpreadsheet_().getSheetByName(SHEET_CONFIG);
  if (!sheet) return null;
  var raw = sheet.getRange('B1').getValue();
  if (!raw) return null;
  try {
    return JSON.parse(String(raw));
  } catch (error) {
    return null;
  }
}

function readConfigMeta_() {
  var sheet = getSpreadsheet_().getSheetByName(SHEET_CONFIG);
  if (!sheet) return '';
  var value = sheet.getRange('B2').getValue();
  if (value instanceof Date) return Utilities.formatDate(value, TIMEZONE, "yyyy-MM-dd'T'HH:mm:ss");
  return value ? String(value) : '';
}

function saveConfig_(config) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var sheet = getSpreadsheet_().getSheetByName(SHEET_CONFIG);
    config.savedAt = config.savedAt || Date.now();
    config.updatedBy = config.updatedBy || 'admin';
    sheet.getRange('A1:B3').setValues([
      ['config', JSON.stringify(config)],
      ['updatedAt', nowIso_()],
      ['updatedBy', String(config.updatedBy || 'admin')]
    ]);
    sheet.getRange('B1').setFontFamily('Roboto Mono').setFontSize(9);
    sheet.getRange('A1:A3').setFontWeight('bold').setBackground('#eef4ff');
  } finally {
    lock.releaseLock();
  }
}

/* ------------------------------------------------------------ */
/*  기록                                                         */
/* ------------------------------------------------------------ */

function logEvent_(event) {
  var sheet = getSpreadsheet_().getSheetByName(SHEET_LOG);
  if (!sheet) return false;
  if (!event || !event.timestamp) return false;

  var metaJson = typeof event.metaJson === 'string' ? event.metaJson : JSON.stringify(event.metaJson || {});
  var meta = {};
  try { meta = JSON.parse(metaJson) || {}; } catch (error) { meta = {}; }

  var received = nowIso_();
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    sheet.appendRow([
      String(event.timestamp),
      String(event.eventType || 'event'),
      String(event.label || ''),
      String(event.device || ''),
      String(event.page || ''),
      metaJson,
      received
    ]);

    if (event.eventType === 'booking_submit') {
      var quote = getSpreadsheet_().getSheetByName(SHEET_QUOTE);
      if (quote) {
        quote.appendRow([
          String(event.timestamp),
          String(meta.space || ''),
          String(meta.area || ''),
          String(meta.cycle || ''),
          String(meta.contact || ''),
          String(meta.memo || ''),
          String(event.page || ''),
          String(event.device || '')
        ]);
      }
    }
  } finally {
    lock.releaseLock();
  }
  return true;
}

function readStats_(from, to) {
  var sheet = getSpreadsheet_().getSheetByName(SHEET_LOG);
  if (!sheet || sheet.getLastRow() < 2) return [];

  var lastRow = sheet.getLastRow();
  var firstRow = Math.max(2, lastRow - 5000);
  var rows = sheet.getRange(firstRow, 1, lastRow - firstRow + 1, LOG_HEADERS.length).getValues();
  var fromMs = from ? from.getTime() : 0;
  var toMs = to ? to.getTime() : Date.now() + 86400000;
  var out = [];

  for (var i = 0; i < rows.length; i += 1) {
    var stamp = rows[i][0];
    var ms = 0;
    if (stamp instanceof Date) ms = stamp.getTime();
    else if (stamp) ms = Date.parse(String(stamp));
    if (!ms) continue;
    if (ms < fromMs || ms > toMs) continue;

    var metaJson = String(rows[i][5] || '{}');
    var meta = {};
    try { meta = JSON.parse(metaJson) || {}; } catch (error) { meta = {}; }
    out.push({
      timestamp: String(rows[i][0]),
      eventType: String(rows[i][1] || 'event'),
      label: String(rows[i][2] || ''),
      device: String(rows[i][3] || ''),
      page: String(rows[i][4] || ''),
      metaJson: metaJson,
      meta: meta
    });
  }
  return out;
}

/* ------------------------------------------------------------ */
/*  도구                                                         */
/* ------------------------------------------------------------ */

function checkPin_(value) {
  var expected = ADMIN_PIN;
  try {
    var stored = PropertiesService.getScriptProperties().getProperty('ADMIN_PIN');
    if (stored) expected = stored;
  } catch (error) { /* 기본값 사용 */ }
  return String(value || '') === String(expected || '');
}

function parseBody_(e) {
  var text = (e && e.postData && e.postData.contents) || '';
  if (text) {
    try {
      return JSON.parse(text) || {};
    } catch (error) { /* form 형식으로 다시 시도 */ }
  }
  return (e && e.parameter) || {};
}

function parseDate_(value) {
  if (!value) return null;
  var date = new Date(String(value));
  return isNaN(date.getTime()) ? null : date;
}

function nowIso_() {
  /* 한국은 서머타임이 없어 +09:00 고정으로 적습니다(구형 실행환경에서도 안전). */
  return Utilities.formatDate(new Date(), TIMEZONE, "yyyy-MM-dd'T'HH:mm:ss") + '+09:00';
}

function jsonOut(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(ContentService.MimeType.JSON);
}

/* ------------------------------------------------------------ */
/*  편집기에서 한 번 실행해 두면 시트·머리글이 바로 만들어집니다.  */
/* ------------------------------------------------------------ */

function setup() {
  var ss = ensureSheets_();
  var sheet = ss.getSheetByName(SHEET_CONFIG);
  if (!sheet.getRange('B1').getValue()) {
    sheet.getRange('A1:B4').setValues([
      ['config', ''],
      ['updatedAt', ''],
      ['updatedBy', 'default'],
      ['안내', '이 시트의 B1은 관리자 페이지에서 [저장]할 때 자동으로 채워집니다. 직접 고치지 마세요.']
    ]);
  }
  return ss.getUrl();
}

function testPing() {
  return doGet({ parameter: { action: 'ping' } }).getContent();
}
