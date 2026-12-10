/**
 * ============================================================
 *  코리아 에코크린 — 홈페이지 관리자 저장소 (Google Apps Script)
 * ============================================================
 *
 *  이 파일 하나가 세 가지를 맡습니다.
 *   ① 홈페이지 관리자(/admin/)의 설정 저장  —  설정 · 설정이력 탭
 *   ② 방문자 클릭·문의 통계 기록            —  통계로그 · 견적문의 탭
 *   ③ 앱에서 등록한 현장·계약 금액(매출)     —  매출 탭
 *
 *  쓰는 법
 *   1. 구글 시트(‘코리아 에코크린 홈페이지 관리자’)를 엽니다.
 *   2. 확장 프로그램 → Apps Script → 이 파일 내용 전체를 붙여넣고 저장합니다.
 *   3. [배포] → [배포 관리] → 연필(수정) → 버전 ‘새 버전’ → [배포]
 *      (주소 …/exec 는 그대로 유지됩니다. 새 배포로 만들면 주소가 바뀝니다.)
 *
 *  시트 구성 (처음 호출할 때 자동으로 만듭니다)
 *   · 설정       : B1 = 홈페이지 설정 JSON, B2 = 마지막 저장 시각
 *   · 설정이력   : 저장할 때마다 한 줄 — 되돌리기(직전 저장)에 씁니다
 *   · 통계로그   : 시각 · 이벤트 · 라벨 · 기기 · 페이지 · metaJson · 접수시각
 *   · 견적문의   : 접수시각 · 공간유형 · 지역 · 희망주기 · 연락처 · 메모 · 페이지 · 기기
 *   · 매출       : 앱이 등록한 현장 계약 금액 (앱이 열릴 때 다시 맞춥니다)
 *
 *  v1.2.0 · 2026-12-10
 * ============================================================
 */

var ADMIN_PIN = '8369';
var SERVICE = 'kec-site-admin';
var VERSION = '1.2.0';
var TIMEZONE = 'Asia/Seoul';

var SHEET_CONFIG = '설정';
var SHEET_HISTORY = '설정이력';
var SHEET_LOG = '통계로그';
var SHEET_QUOTE = '견적문의';
var SHEET_REVENUE = '매출';

var LOG_HEADERS = ['시각', '이벤트', '라벨', '기기', '페이지', 'metaJson', '접수시각'];
var QUOTE_HEADERS = ['접수시각', '공간유형', '지역', '희망주기', '연락처', '메모', '페이지', '기기'];
var HISTORY_HEADERS = ['저장시각', '저장자', '설정JSON1', '설정JSON2', '설정JSON3'];
var REVENUE_HEADERS = [
  '현장ID', '계약일', '고객사', '현장명', '현장코드',
  '매출액(월)', '담당팀장', '팀장지급액(월)', '기타비용(월)', '순수매출(월)',
  '계약시작일', '계약종료일', '상태', '동기화시각'
];

var HISTORY_KEEP = 20;
var HISTORY_CHUNK = 45000;
var MEDIA_FOLDER = '코리아 에코크린 홈페이지 미디어';
var MEDIA_MAX_BYTES = 60 * 1024 * 1024; /* base64 본문 기준 */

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

    /* 매출 — 앱이 등록한 현장 계약 금액 */
    if (action === 'getRevenue') {
      if (!checkPin_(params.pin)) return jsonOut({ ok: false, error: 'bad-pin', message: '관리자 PIN이 올바르지 않습니다.' });
      ensureSheets_();
      return jsonOut({ ok: true, version: VERSION, syncedAt: readRevenueMeta_(), rows: readRevenue_() });
    }

    /* 되돌리기 목록 · 특정 버전 설정 */
    if (action === 'getVersions') {
      if (!checkPin_(params.pin)) return jsonOut({ ok: false, error: 'bad-pin', message: '관리자 PIN이 올바르지 않습니다.' });
      ensureSheets_();
      return jsonOut({ ok: true, version: VERSION, versions: listVersions_() });
    }

    if (action === 'getVersion') {
      if (!checkPin_(params.pin)) return jsonOut({ ok: false, error: 'bad-pin', message: '관리자 PIN이 올바르지 않습니다.' });
      ensureSheets_();
      var found = readVersion_(String(params.at || ''));
      if (!found) return jsonOut({ ok: false, error: 'no-version', message: '그 저장 기록을 찾지 못했습니다.' });
      return jsonOut({ ok: true, version: VERSION, at: found.at, config: found.config });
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
        revenueSyncedAt: readRevenueMeta_(),
        rows: Math.max(0, sheet.getSheetByName(SHEET_LOG).getLastRow() - 1),
        revenueRows: Math.max(0, sheet.getSheetByName(SHEET_REVENUE).getLastRow() - 1),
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
      var before = readConfig_();
      saveConfig_(config);
      if (before) pushHistory_(before);
      return jsonOut({ ok: true, savedAt: nowIso_(), versions: listVersions_().length });
    }

    /* 앱 → 매출 탭. 앱이 열릴 때마다 그 시점의 계약 금액으로 다시 씁니다. */
    if (action === 'saveRevenue') {
      if (body.pin && !checkPin_(body.pin)) {
        return jsonOut({ ok: false, error: 'bad-pin', message: '관리자 PIN이 올바르지 않습니다.' });
      }
      var rows = Array.isArray(body.rows) ? body.rows : [];
      ensureSheets_();
      var written = writeRevenue_(rows, body.syncedAt || nowIso_());
      return jsonOut({ ok: true, saved: written, syncedAt: readRevenueMeta_() });
    }

    /* 사진 · 영상 올리기 — 드라이브에 저장하고 바로 볼 수 있는 주소를 돌려줍니다. */
    if (action === 'uploadMedia') {
      if (!checkPin_(body.pin)) return jsonOut({ ok: false, error: 'bad-pin', message: '관리자 PIN이 올바르지 않습니다.' });
      return jsonOut(uploadMedia_(body));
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
  ensureSheet_(ss, SHEET_HISTORY, HISTORY_HEADERS);
  ensureSheet_(ss, SHEET_LOG, LOG_HEADERS);
  ensureSheet_(ss, SHEET_QUOTE, QUOTE_HEADERS);
  ensureSheet_(ss, SHEET_REVENUE, REVENUE_HEADERS);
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
/*  설정 이력 (되돌리기)                                          */
/* ------------------------------------------------------------ */

function pushHistory_(config) {
  try {
    var sheet = getSpreadsheet_().getSheetByName(SHEET_HISTORY);
    if (!sheet) return;
    var json = JSON.stringify(config);
    var chunks = [];
    for (var i = 0; i < json.length && chunks.length < 3; i += HISTORY_CHUNK) {
      chunks.push(json.slice(i, i + HISTORY_CHUNK));
    }
    var row = [nowIso_(), String(config.updatedBy || 'admin')].concat(chunks);
    while (row.length < HISTORY_HEADERS.length) row.push('');
    sheet.appendRow(row);

    /* 너무 길어지지 않게 오래된 줄은 지웁니다. */
    var last = sheet.getLastRow();
    if (last > HISTORY_KEEP + 1) {
      sheet.deleteRows(2, last - HISTORY_KEEP - 1);
    }
  } catch (error) { /* 이력은 보조 기록 — 실패해도 저장은 계속합니다 */ }
}

function listVersions_() {
  var sheet = getSpreadsheet_().getSheetByName(SHEET_HISTORY);
  if (!sheet || sheet.getLastRow() < 2) return [];
  var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, HISTORY_HEADERS.length).getValues();
  var out = [];
  for (var i = rows.length - 1; i >= 0; i -= 1) {
    var stamp = rows[i][0];
    var at = stamp instanceof Date ? Utilities.formatDate(stamp, TIMEZONE, "yyyy-MM-dd'T'HH:mm:ss") : String(stamp || '');
    if (!at) continue;
    var json = String(rows[i][2] || '') + String(rows[i][3] || '') + String(rows[i][4] || '');
    var size = 0;
    try { size = json ? Object.keys(JSON.parse(json)).length : 0; } catch (error) { size = 0; }
    out.push({ at: at, by: String(rows[i][1] || ''), keys: size });
  }
  return out;
}

function readVersion_(at) {
  var sheet = getSpreadsheet_().getSheetByName(SHEET_HISTORY);
  if (!sheet || sheet.getLastRow() < 2) return null;
  var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, HISTORY_HEADERS.length).getValues();
  for (var i = rows.length - 1; i >= 0; i -= 1) {
    var stamp = rows[i][0];
    var value = stamp instanceof Date ? Utilities.formatDate(stamp, TIMEZONE, "yyyy-MM-dd'T'HH:mm:ss") : String(stamp || '');
    if (value !== at) continue;
    var json = String(rows[i][2] || '') + String(rows[i][3] || '') + String(rows[i][4] || '');
    try {
      return { at: value, config: JSON.parse(json) };
    } catch (error) {
      return null;
    }
  }
  return null;
}

/* ------------------------------------------------------------ */
/*  매출 (앱 → 시트)                                             */
/* ------------------------------------------------------------ */

function writeRevenue_(rows, syncedAt) {
  var sheet = getSpreadsheet_().getSheetByName(SHEET_REVENUE);
  if (!sheet) return 0;
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var last = sheet.getLastRow();
    if (last > 1) sheet.getRange(2, 1, last - 1, REVENUE_HEADERS.length).clearContent();

    var values = [];
    for (var i = 0; i < rows.length; i += 1) {
      var row = rows[i] || {};
      values.push([
        String(row.id || ''),
        toDateText_(row.date),
        String(row.client || ''),
        String(row.site || ''),
        String(row.code || ''),
        toNumber_(row.amount),
        String(row.leader || ''),
        toNumber_(row.leaderPay),
        toNumber_(row.otherCost),
        toNumber_(row.net),
        toDateText_(row.start),
        toDateText_(row.end),
        String(row.status || ''),
        String(syncedAt)
      ]);
    }
    if (values.length) {
      sheet.getRange(2, 1, values.length, REVENUE_HEADERS.length).setValues(values);
    }
    sheet.getRange('A1').setNote('마지막 동기화: ' + syncedAt);
    return values.length;
  } finally {
    lock.releaseLock();
  }
}

function readRevenue_() {
  var sheet = getSpreadsheet_().getSheetByName(SHEET_REVENUE);
  if (!sheet || sheet.getLastRow() < 2) return [];
  var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, REVENUE_HEADERS.length).getValues();
  var out = [];
  for (var i = 0; i < rows.length; i += 1) {
    var row = rows[i];
    if (!String(row[0] || '') && !String(row[3] || '')) continue;
    out.push({
      id: String(row[0] || ''),
      date: toDateText_(row[1]),
      client: String(row[2] || ''),
      site: String(row[3] || ''),
      code: String(row[4] || ''),
      amount: toNumber_(row[5]),
      leader: String(row[6] || ''),
      leaderPay: toNumber_(row[7]),
      otherCost: toNumber_(row[8]),
      net: toNumber_(row[9]),
      start: toDateText_(row[10]),
      end: toDateText_(row[11]),
      status: String(row[12] || ''),
      syncedAt: String(row[13] || '')
    });
  }
  return out;
}

function readRevenueMeta_() {
  var sheet = getSpreadsheet_().getSheetByName(SHEET_REVENUE);
  if (!sheet || sheet.getLastRow() < 2) return '';
  return String(sheet.getRange(2, REVENUE_HEADERS.length).getValue() || '');
}

function toNumber_(value) {
  var n = Number(String(value == null ? 0 : value).replace(/[^0-9.-]/g, ''));
  return isFinite(n) ? Math.round(n) : 0;
}

/* 날짜 칸 — 시트가 날짜로 바꿔 놓았으면 yyyy-MM-dd 글자로 돌려줍니다. */
function toDateText_(value) {
  if (value instanceof Date) return Utilities.formatDate(value, TIMEZONE, 'yyyy-MM-dd');
  var text = String(value == null ? '' : value).trim();
  var found = /^(\d{4}-\d{2}-\d{2})/.exec(text);
  return found ? found[1] : text;
}

/* ------------------------------------------------------------ */
/*  사진 · 영상 올리기                                            */
/* ------------------------------------------------------------ */

function uploadMedia_(body) {
  var name = String(body.name || '').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 120) || ('media-' + Date.now());
  var mime = String(body.mime || '').toLowerCase();
  var data = String(body.data || '');
  if (!data) return { ok: false, error: 'empty', message: '올린 파일 내용이 비어 있습니다.' };
  if (data.length > MEDIA_MAX_BYTES) {
    return { ok: false, error: 'too-big', message: '파일이 너무 큽니다(60MB 본문 기준). 더 작은 파일로 올려 주세요.' };
  }
  var isVideo = /^video\//.test(mime);
  var isImage = /^image\//.test(mime);
  if (!isVideo && !isImage) {
    return { ok: false, error: 'bad-type', message: '사진(jpg·png·webp)과 영상(mp4·mov)만 올릴 수 있습니다.' };
  }

  var folder = mediaFolder_();
  var bytes = Utilities.base64Decode(data);
  var blob = Utilities.newBlob(bytes, mime, name);
  var file = folder.createFile(blob);
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (error) { /* 공유가 막혀 있어도 주소는 돌려 줍니다 */ }

  var id = file.getId();
  return {
    ok: true,
    id: id,
    name: file.getName(),
    kind: isVideo ? 'video' : 'image',
    size: bytes.length,
    /* 사진: 홈페이지 <img> 에 바로 쓰는 주소 · 영상: <video> 에 쓰는 주소 */
    url: isVideo
      ? 'https://drive.google.com/uc?export=download&id=' + id
      : 'https://lh3.googleusercontent.com/d/' + id,
    poster: 'https://lh3.googleusercontent.com/d/' + id,
    previewUrl: 'https://drive.google.com/file/d/' + id + '/preview',
    viewUrl: 'https://drive.google.com/file/d/' + id + '/view'
  };
}

function mediaFolder_() {
  var it = DriveApp.getFoldersByName(MEDIA_FOLDER);
  if (it.hasNext()) return it.next();
  return DriveApp.createFolder(MEDIA_FOLDER);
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

/* 드라이브 권한을 한 번 허용받기 위한 함수 — 편집기에서 한 번 실행합니다.
   (사진·영상 올리기를 처음 쓸 때 이 함수를 실행해 권한을 허용해야 합니다.) */
function authorizeDrive() {
  var folder = mediaFolder_();
  return folder.getName();
}
