/**
 * 코리아 에코크린 — 현장 사진 구글 드라이브 백업 (Code.gs)
 *
 *  앱(코리아 에코크린 PWA) 관리자 → 현장·일정·보고 의
 *  [📤 오늘자 사진 구글 드라이브 업로드] 와 [📁 수동 대용량 사진 선택 업로드] 가
 *  이 웹 앱으로 사진을 보내면, 아래 구조로 드라이브에 저장합니다.
 *
 *    코리아에코크린 현장사진 / 2026-11-29 / 업장명 (EC-1042) / kec_EC-1042_20261129_security_1.jpg
 *    코리아에코크린 현장사진 / 2026-11-29 / 업장명 (EC-1042) / IMG_2043.JPG   ← 수동 업로드(원본 이름 그대로)
 *
 *  설치 (3단계)
 *   1. chaejb86@gmail.com 으로 https://script.google.com 접속 → 새 프로젝트 → 이 코드 전체를 붙여넣기
 *   2. 저장 → [배포] → [새 배포] → 유형 '웹 앱'
 *        실행 주체: 나 / 액세스: 모든 사용자
 *   3. 배포 후 나오는 웹 앱 URL(https://script.google.com/macros/s/…/exec)을 앱의 설정 칸에 붙여넣기
 *
 *  앱은 CORS 사전 요청을 피하려고 Content-Type: text/plain 으로 보냅니다(가장 안정적인 방식).
 *  요청 예) { action:'upload', image:'<base64>', mimeType:'image/jpeg', fileName:'…',
 *             site:'업장명 (EC-1042)', date:'2026-11-29', onExists:'skip', manual:true }
 *  응답 예) { ok:true, saved:true, skipped:false, fileId:'…', url:'…', path:'…', bytes, maxBytes }
 *
 *  용량
 *   · 한 장 35MB(원본 바이트)까지 받습니다 — base64 로 약 46.7MB, 웹 앱 POST 본문 50MB 한도 안.
 *   · 35MB 를 넘으면 리사이즈하지 않고 { ok:false, error:'too-large', message, maxBytes } 로 돌려줍니다.
 *   · 본문이 48MB 를 넘으면 읽기 전에 { ok:false, error:'request-too-large' } 로 돌려줍니다.
 *
 *  v2.16.6 · 2026-11-29
 */

var ROOT_FOLDER = '코리아에코크린 현장사진';
var SERVICE = 'korea-ecoclean-drive-backup';
var MAX_UPLOAD_BYTES = 35 * 1024 * 1024;
var MAX_REQUEST_CHARS = 48 * 1024 * 1024; // base64 문자열 길이 기준(50MB 본문 한도보다 안전하게)

function doGet(e) {
  return jsonOut({
    ok: true,
    service: SERVICE,
    root: ROOT_FOLDER,
    account: safeAccount(),
    date: todayText(),
    maxBytes: MAX_UPLOAD_BYTES,
    time: new Date().toISOString()
  });
}

function doPost(e) {
  try {
    if (requestTooLarge(e)) {
      return jsonOut({
        ok: false,
        error: 'request-too-large',
        maxBytes: MAX_UPLOAD_BYTES,
        message: '한 번에 보낸 사진이 너무 큽니다(약 48MB 초과). 35MB 이하 사진만 원본 그대로 올릴 수 있습니다.'
      });
    }
    var body = parseBody(e);
    var action = String(body.action || 'ping');
    if (action === 'ping') return jsonOut(pingResult(body));
    if (action === 'upload') return jsonOut(uploadPhoto(body));
    return jsonOut({ ok: false, error: 'unknown-action', action: action });
  } catch (error) {
    return jsonOut({
      ok: false,
      error: 'server-error',
      message: String((error && error.message) || error)
    });
  }
}

function requestTooLarge(e) {
  var text = (e && e.postData && e.postData.contents) || '';
  return String(text).length > MAX_REQUEST_CHARS;
}

function parseBody(e) {
  var text = (e && e.postData && e.postData.contents) || '{}';
  try {
    return JSON.parse(text) || {};
  } catch (error) {
    return {};
  }
}

function jsonOut(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(ContentService.MimeType.JSON);
}

function safeAccount() {
  try {
    return Session.getEffectiveUser().getEmail() || '';
  } catch (error) {
    return '';
  }
}

/** 스크립트 시간대와 상관없이 한국 시간(KST) 날짜를 씁니다. */
function todayText() {
  return Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd');
}

function validDate(value) {
  var text = String(value || '').trim();
  if (text.length !== 10) return '';
  if (text.charAt(4) !== '-' || text.charAt(7) !== '-') return '';
  var digits = text.replace(/-/g, '');
  for (var i = 0; i < digits.length; i += 1) {
    if (digits.charAt(i) < '0' || digits.charAt(i) > '9') return '';
  }
  var month = Number(text.slice(5, 7));
  var day = Number(text.slice(8, 10));
  if (month < 1 || month > 12 || day < 1 || day > 31) return '';
  return text;
}

/** base64 문자열의 실제 바이트 수 (끝의 '=' 패딩 제외). */
function base64Bytes(base64) {
  var text = String(base64 || '');
  var pad = 0;
  if (text.charAt(text.length - 1) === '=') pad += 1;
  if (text.charAt(text.length - 2) === '=') pad += 1;
  return Math.max(0, Math.floor((text.length * 3) / 4) - pad);
}

function safeName(value, fallback) {
  var text = String(value || '')
    .replace(/[\/\\:*?"<>|]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length > 180) text = text.slice(0, 180);
  return text || fallback;
}

function findFolder(parent, name) {
  var folders = parent.getFoldersByName(name);
  return folders.hasNext() ? folders.next() : null;
}

function ensureFolder(parent, name) {
  return findFolder(parent, name) || parent.createFolder(name);
}

function firstFile(folder, name) {
  var files = folder.getFilesByName(name);
  return files.hasNext() ? files.next() : null;
}

function pathOf(date, siteFolder, fileName) {
  return ROOT_FOLDER + ' / ' + date + ' / ' + siteFolder + ' / ' + fileName;
}

/** 연결 테스트 — 이 계정·폴더·오늘 날짜의 저장된 장수를 돌려줍니다. */
function pingResult(body) {
  var date = validDate(body.date) || todayText();
  var result = {
    ok: true,
    service: SERVICE,
    root: ROOT_FOLDER,
    account: safeAccount(),
    date: date,
    files: 0,
    maxBytes: MAX_UPLOAD_BYTES,
    time: new Date().toISOString()
  };
  var root = findFolder(DriveApp.getRootFolder(), ROOT_FOLDER);
  if (root) {
    var day = findFolder(root, date);
    if (day) {
      var count = 0;
      var sites = day.getFolders();
      while (sites.hasNext()) {
        var files = sites.next().getFiles();
        while (files.hasNext()) {
          files.next();
          count += 1;
        }
      }
      result.files = count;
    }
  }
  return result;
}

/** 사진 한 장 저장 — 같은 이름이 있으면 건너뛰거나(onExists:'skip') 덮어씁니다('overwrite'). */
function uploadPhoto(body) {
  var base64 = String(body.image || '').replace(/^data:[^,]*,/, '').replace(/\s+/g, '');
  if (!base64) {
    return { ok: false, error: 'no-image', message: '사진 데이터(image)가 없습니다.' };
  }
  var approxBytes = base64Bytes(base64);
  if (approxBytes > MAX_UPLOAD_BYTES) {
    return {
      ok: false,
      error: 'too-large',
      bytes: approxBytes,
      maxBytes: MAX_UPLOAD_BYTES,
      message: '원본이 35MB 를 넘습니다(' + Math.round(approxBytes / (1024 * 1024)) +
        'MB). 이 사진은 원본 그대로 올릴 수 없습니다 — 35MB 이하 사진만 올려 주세요.'
    };
  }
  var date = validDate(body.date) || todayText();
  var siteFolder = safeName(body.site, '기타 업장');
  var fileName = safeName(body.fileName, 'photo.jpg');
  var mimeType = String(body.mimeType || 'image/jpeg');
  var onExists = body.onExists === 'overwrite' ? 'overwrite' : 'skip';

  var root = ensureFolder(DriveApp.getRootFolder(), ROOT_FOLDER);
  var day = ensureFolder(root, date);
  var site = ensureFolder(day, siteFolder);

  var existing = firstFile(site, fileName);
  if (existing && onExists === 'skip') {
    return {
      ok: true,
      saved: false,
      skipped: true,
      fileName: fileName,
      date: date,
      site: siteFolder,
      path: pathOf(date, siteFolder, fileName),
      fileId: existing.getId(),
      url: existing.getUrl(),
      message: '같은 이름의 파일이 이미 있어 건너뜁니다.'
    };
  }
  if (existing) {
    existing.setTrashed(true);
  }

  var bytes = Utilities.base64Decode(base64);
  var blob = Utilities.newBlob(bytes, mimeType, fileName);
  var file = site.createFile(blob);
  var note = String(body.note || '').slice(0, 900);
  if (note) {
    try {
      file.setDescription(note);
    } catch (error) {
      /* 설명은 참고 정보 — 실패해도 저장은 그대로 */
    }
  }

  return {
    ok: true,
    saved: true,
    skipped: false,
    overwritten: !!existing,
    manual: !!body.manual,
    fileName: fileName,
    mimeType: mimeType,
    bytes: bytes.length,
    maxBytes: MAX_UPLOAD_BYTES,
    date: date,
    site: siteFolder,
    path: pathOf(date, siteFolder, fileName),
    fileId: file.getId(),
    url: file.getUrl()
  };
}
