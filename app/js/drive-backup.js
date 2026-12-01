/**
 * drive-backup.js — 오늘자 현장 사진을 구글 드라이브로 백업 (v2.16.5 · 최고관리자 전용)
 *
 *  · 오늘(KST YYYY-MM-DD) 등록·수정된 **모든 업장**의 보고 사진(시건장치·맞춤 청소·특이사항)과
 *    오늘 방문 사진을 모아, 사진마다 원본(`originalAsset`)이 있으면 원본을, 없으면 화면용(1600px,
 *    `asset`)을 받아 base64 로 만들어 Apps Script 웹 앱에 한 장씩 보냅니다.
 *  · 저장 위치: `코리아에코크린 현장사진 / {YYYY-MM-DD} / {업장명} ({업장코드}) / {파일명}`
 *  · 브라우저 → Apps Script 는 `Content-Type: text/plain;charset=utf-8` POST 로 보내
 *    CORS 사전 요청(preflight)을 피합니다 — Apps Script 웹 앱이 가장 안정적으로 받는 방식입니다.
 *  · 화면에는 `업로드 진행률 (3/15장 완료…)` 과 `성공 N장 · 실패 M장` 을 그대로 보여 줍니다.
 */

import { extensionOf, safeBaseName } from './photos.js';
import { DRIVE_APPS_SCRIPT_CODE } from './drive-code.js';

export const DRIVE_FOLDER_ROOT = '코리아에코크린 현장사진';
export const DRIVE_TARGET_ACCOUNT = 'chaejb86@gmail.com';
export const DRIVE_LOCAL_KEY = 'kec.driveBackup';
export const DRIVE_CODE_VERSION = 'v2.22.0';
export const DRIVE_SERVICE = 'korea-ecoclean-drive-backup';

/**
 * 수동 대용량 업로드 — 한 장당 상한 (바이너리 기준).
 *
 * Apps Script 웹 앱은 POST 본문 50MB 까지 받습니다. base64 는 원본의 약 133% 이므로
 * 35MB 원본 ≈ 46.7MB 본문 — JSON 머리말까지 넣어도 50MB 안에 들어가는 안전선입니다.
 * (스마트폰 원본·DSLR 고화질 JPEG/HEIC 대부분이 5~30MB 이므로 거의 모두 한 번에 올라갑니다.)
 * 35MB 를 넘는 파일은 리사이즈하지 않고 **올리지 않은 채로 이유를 알려 줍니다.**
 */
export const MANUAL_MAX_BYTES = 35 * 1024 * 1024;
export const MANUAL_MAX_MB = Math.round(MANUAL_MAX_BYTES / (1024 * 1024));

/** 수동 업로드의 '직접 폴더명 입력' 선택 값. */
export const MANUAL_FOLDER_OPTION = '__custom__';

/**
 * 업장을 고르지 않았거나 폴더명을 비워 두었을 때 저장될 폴더 이름 (v2.16.7).
 * 업장·폴더명을 몰라도 사진만 고르면 바로 올릴 수 있게, 빈 이름은 모두 이 폴더로 모읍니다.
 */
export const MANUAL_FALLBACK_FOLDER = '기타 업장';

/** 사진으로 인정하는 확장자 — 휴대폰·카메라 원본(HEIC · RAW 포함). */
export const MANUAL_IMAGE_EXTENSIONS = [
  'jpg', 'jpeg', 'png', 'webp', 'heic', 'heif', 'gif', 'bmp', 'tif', 'tiff',
  'dng', 'arw', 'cr2', 'cr3', 'nef', 'raf', 'orf', 'rw2',
];

/** 사진 묶음 — 보고서의 photos 그룹 + 오늘 방문 사진(업장 surveyPhotos). */
export const DRIVE_PHOTO_GROUPS = [
  { key: 'security', label: '시건장치', short: 'security' },
  { key: 'cleaning', label: '맞춤 청소', short: 'cleaning' },
  { key: 'issue', label: '특이사항', short: 'issue' },
  { key: 'visit', label: '방문 사진', short: 'visit' },
];

export const DRIVE_CODE = DRIVE_APPS_SCRIPT_CODE;

export function appsScriptCode() {
  return DRIVE_APPS_SCRIPT_CODE;
}

const drivePad2 = (value) => String(value).padStart(2, '0');

/** 기기 시간대와 상관없이 한국 시간(KST) 날짜 — `2026-11-29`. */
export function kstDateOf(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const shifted = new Date(date.getTime() + 9 * 60 * 60 * 1000);
  return `${shifted.getUTCFullYear()}-${drivePad2(shifted.getUTCMonth() + 1)}-${drivePad2(shifted.getUTCDate())}`;
}

export function todayKST(value = new Date()) {
  return kstDateOf(value);
}

/** `YYYY-MM-DD` 인지 확인하고, 아니면 오늘(KST)로 돌려줍니다. */
export function normalizeDate(value, fallback = todayKST()) {
  const text = String(value || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const date = new Date(`${text}T00:00:00+09:00`);
    if (!Number.isNaN(date.getTime())) return text;
  }
  return fallback;
}

/** 요일 이름 — `2026-11-29` → `(일)`. (기기 시간대와 무관하게 KST 기준) */
export function driveWeekdayLabel(value) {
  const text = normalizeDate(value);
  const date = new Date(`${text}T12:00:00+09:00`);
  if (Number.isNaN(date.getTime())) return '';
  return ['일', '월', '화', '수', '목', '금', '토'][date.getUTCDay()] || '';
}

/** 날짜를 `2026년 11월 29일 (일)` 처럼 — 화면 안내용. */
export function dateLabel(value) {
  const text = normalizeDate(value);
  const parts = text.split('-');
  if (parts.length !== 3) return text;
  return `${Number(parts[0])}년 ${Number(parts[1])}월 ${Number(parts[2])}일 (${driveWeekdayLabel(text)})`;
}

/** Apps Script 웹 앱 주소인지 — `https://script.google.com/macros/s/…/exec`. */
export function isAppsScriptUrl(value) {
  const text = String(value || '').trim();
  if (!text) return false;
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/(exec|dev)\b/.test(text)) return false;
  return true;
}

/** 붙여넣은 주소에서 앞뒤 공백·따옴표를 걷어냅니다. */
export function cleanScriptUrl(value) {
  return String(value || '')
    .trim()
    .replace(/^["'<]+|["'>]+$/g, '')
    .trim();
}

/** `EC-1042` 처럼 안전한 업장 코드 — 없으면 `SITE`. */
export function siteCodeOf(site = {}) {
  const raw = String(site.code || '').trim();
  const cleaned = raw.replace(/[^0-9A-Za-z-]/g, '');
  return cleaned || 'SITE';
}

/** 드라이브 폴더 이름 — `업장명 (EC-1042)`. */
export function siteFolderName(site = {}) {
  const name = String(site.name || '').trim() || '이름 없는 업장';
  return `${name} (${siteCodeOf(site)})`;
}

/**
 * 저장 파일 이름 — `kec_EC-1042_20261129_security_1.jpg`
 * (업장 코드 · 날짜 · 사진 묶음 · 번호 + 원본 확장자)
 */
export function photoFileName({ site = {}, date = '', group = 'photo', index = 1, ref = {} } = {}) {
  const code = siteCodeOf(site);
  const day = String(normalizeDate(date)).replace(/-/g, '');
  const groupKey = DRIVE_PHOTO_GROUPS.some((row) => row.key === group) ? group : 'photo';
  const meta = (ref && ref.original) || {};
  const extension = extensionOf(meta.type || '', meta.name || (ref && ref.originalAsset) || (ref && ref.asset) || '');
  const base = safeBaseName(`kec_${code}_${day}_${groupKey}_${index}`);
  return `${base}.${extension}`;
}

/** 드라이브 안 경로 — `코리아에코크린 현장사진 / 2026-11-29 / 업장명 (EC-1042) / 파일`. */
export function drivePathOf({ date = '', site = {}, fileName = '' } = {}) {
  return `${DRIVE_FOLDER_ROOT} / ${normalizeDate(date)} / ${siteFolderName(site)} / ${fileName}`;
}

/**
 * 사진 참조에서 실제로 받을 주소 — **원본 우선, 없으면 화면용(1600px) 사진**.
 * (v2.16.4 이전에 올린 사진은 원본이 없으므로 화면용 사진을 올립니다.)
 */
export function photoSourceUrl(ref) {
  if (!ref) return '';
  return String(ref.originalAsset || ref.asset || ref.dataUrl || '').trim();
}

function isDataUrl(url) {
  return /^data:/i.test(String(url || ''));
}

function reportDateKeys(report) {
  const keys = [];
  const push = (value) => {
    const text = String(value || '').trim();
    if (!text) return;
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) keys.push(text);
    else if (text.length > 10) keys.push(kstDateOf(text));
  };
  push(report.date);
  push(report.createdAt);
  push(report.updatedAt);
  push(report.approvedAt);
  push(report.resubmittedAt);
  return keys.filter(Boolean);
}

export function reportTouchesDate(report, date) {
  const target = normalizeDate(date);
  return reportDateKeys(report || {}).indexOf(target) >= 0;
}

/**
 * 오늘(KST) 사진 모으기 — 모든 업장의 보고 사진 + 오늘 방문 사진.
 *
 * @param {object} input
 *   reports: store.listReports() 결과
 *   sites:   store.listSites() 결과
 *   date:    'YYYY-MM-DD' (기본 오늘 KST)
 * @returns {Array<{key,siteId,siteName,siteCode,reportId,reportNo,group,groupLabel,index,ref,fileName,url,path}>}
 */
export function collectTodayPhotos({ reports = [], sites = [], date = todayKST() } = {}) {
  const target = normalizeDate(date);
  const siteById = {};
  (Array.isArray(sites) ? sites : []).forEach((site) => {
    if (site && site.id) siteById[site.id] = site;
  });

  const items = [];
  const seen = {};

  const add = (item) => {
    const dedupeKey = item.ref && item.ref.id ? `id:${item.ref.id}` : `url:${item.url}`;
    if (!item.url || seen[dedupeKey]) return;
    seen[dedupeKey] = true;
    items.push(item);
  };

  const rows = (Array.isArray(reports) ? reports : []).filter((report) => reportTouchesDate(report, target));
  rows.forEach((report) => {
    const site = siteById[report.siteId] || {
      id: report.siteId,
      code: report.siteCode,
      name: report.siteName,
    };
    const photos = report.photos || {};
    DRIVE_PHOTO_GROUPS.filter((group) => group.key !== 'visit').forEach((group) => {
      const list = Array.isArray(photos[group.key]) ? photos[group.key] : [];
      list.forEach((ref, index) => {
        const url = photoSourceUrl(ref);
        if (!url) return;
        const fileName = photoFileName({ site, date: target, group: group.key, index: index + 1, ref });
        add({
          key: `${report.id || report.siteId}:${group.key}:${index + 1}`,
          siteId: report.siteId || site.id,
          siteName: site.name || report.siteName || '',
          siteCode: siteCodeOf(site),
          systemFolder: siteFolderName(site),
          reportId: report.id || '',
          reportNo: report.reportNo || '',
          group: group.key,
          groupLabel: group.label,
          index: index + 1,
          ref,
          url,
          isOriginal: !!photoSourceUrl({ originalAsset: ref.originalAsset }),
          fileName,
          path: drivePathOf({ date: target, site, fileName }),
        });
      });
    });
  });

  // 오늘 방문(견적·현장 방문) 사진 — 업장에 쌓이는 surveyPhotos 중 오늘 날짜.
  (Array.isArray(sites) ? sites : []).forEach((site) => {
    const list = Array.isArray(site.surveyPhotos) ? site.surveyPhotos : [];
    list
      .filter((row) => normalizeDate(row && row.date) === target)
      .forEach((row, index) => {
        const ref = row.ref || {};
        const url = photoSourceUrl(ref);
        if (!url) return;
        const fileName = photoFileName({ site, date: target, group: 'visit', index: index + 1, ref });
        add({
          key: `${site.id}:visit:${row.id || index + 1}`,
          siteId: site.id,
          siteName: site.name || '',
          siteCode: siteCodeOf(site),
          systemFolder: siteFolderName(site),
          reportId: '',
          reportNo: '',
          group: 'visit',
          groupLabel: '방문 사진',
          index: index + 1,
          ref,
          url,
          isOriginal: !!photoSourceUrl({ originalAsset: ref.originalAsset }),
          fileName,
          path: drivePathOf({ date: target, site, fileName }),
        });
      });
  });

  return items;
}

/** 모은 사진 요약 — 화면 머리에 `사진 15장 · 업장 4곳` 으로 표시합니다. */
export function summarizePhotos(items = []) {
  const list = Array.isArray(items) ? items : [];
  const siteIds = {};
  const byGroup = {};
  list.forEach((item) => {
    siteIds[item.siteId] = true;
    byGroup[item.group] = (byGroup[item.group] || 0) + 1;
  });
  return {
    total: list.length,
    sites: Object.keys(siteIds).length,
    originals: list.filter((item) => item.isOriginal).length,
    byGroup,
  };
}

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** ArrayBuffer → base64 (큰 사진도 한 번에 문자열을 만들지 않게 나눠 붙입니다). */
export function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunk = 0x8000;
  let binary = '';
  for (let start = 0; start < bytes.length; start += chunk) {
    const slice = bytes.subarray(start, Math.min(bytes.length, start + chunk));
    binary += String.fromCharCode.apply(null, slice);
  }
  if (typeof btoa === 'function') return btoa(binary);
  let out = '';
  for (let index = 0; index < binary.length; index += 3) {
    const a = binary.charCodeAt(index);
    const b = index + 1 < binary.length ? binary.charCodeAt(index + 1) : NaN;
    const c = index + 2 < binary.length ? binary.charCodeAt(index + 2) : NaN;
    out += BASE64_CHARS.charAt(a >> 2);
    out += BASE64_CHARS.charAt(((a & 3) << 4) | (Number.isNaN(b) ? 0 : b >> 4));
    out += Number.isNaN(b) ? '=' : BASE64_CHARS.charAt(((b & 15) << 2) | (Number.isNaN(c) ? 0 : c >> 6));
    out += Number.isNaN(c) ? '=' : BASE64_CHARS.charAt(c & 63);
  }
  return out;
}

/** Blob → base64 (접두사 `data:…,` 없이). */
export async function blobToBase64(blob) {
  if (!blob) return '';
  if (typeof blob.arrayBuffer === 'function') {
    return arrayBufferToBase64(await blob.arrayBuffer());
  }
  if (typeof blob === 'string') {
    const text = blob.replace(/^data:[^,]*,/, '');
    return text;
  }
  return '';
}

/** MIME 추정 — 사진 참조의 원본 정보 → 주소 확장자 → image/jpeg. */
export function mimeTypeOf(ref = {}, url = '') {
  const meta = (ref && ref.original) || {};
  if (meta.type) return String(meta.type);
  const extension = extensionOf('', meta.name || url);
  if (extension === 'png') return 'image/png';
  if (extension === 'webp') return 'image/webp';
  if (extension === 'heic') return 'image/heic';
  if (extension === 'gif') return 'image/gif';
  return 'image/jpeg';
}

/**
 * 사진 한 장을 base64 로 — 원본이 있으면 원본, 없으면 화면용 사진.
 * 네트워크·CORS 실패는 그대로 던져 호출 쪽이 `실패`로 셉니다.
 */
export async function fetchPhotoBase64(ref, { fetchImpl = null, sourceUrl = '' } = {}) {
  const url = sourceUrl || photoSourceUrl(ref);
  if (!url) throw new Error('사진 주소가 없습니다.');
  if (isDataUrl(url)) {
    const comma = url.indexOf(',');
    if (comma < 0) throw new Error('사진 데이터를 읽지 못했습니다.');
    return {
      base64: url.slice(comma + 1),
      mimeType: (url.slice(5, comma).split(';')[0] || mimeTypeOf(ref, url)),
      source: ref && ref.originalAsset ? 'original' : 'dataUrl',
      url,
      bytes: 0,
    };
  }
  const doFetch = typeof fetchImpl === 'function' ? fetchImpl : typeof fetch === 'function' ? fetch : null;
  if (!doFetch) throw new Error('사진을 받을 수 없습니다(네트워크 없음).');
  const response = await withTimeout(
    (signal) => doFetch(url, { cache: 'no-store', credentials: 'omit', mode: 'cors', ...(signal ? { signal } : {}) }),
    PHOTO_TIMEOUT_MS,
  );
  if (!response || !response.ok) {
    throw new Error(`사진을 받지 못했습니다 (HTTP ${response ? response.status : '-'})`);
  }
  const blob = await response.blob();
  const base64 = await blobToBase64(blob);
  if (!base64) throw new Error('사진이 비어 있습니다.');
  const type = (blob && blob.type) || '';
  return {
    base64,
    mimeType: /^image\//i.test(type) ? type : mimeTypeOf(ref, url),
    source: ref && ref.originalAsset ? 'original' : 'asset',
    url,
    bytes: Number((blob && blob.size) || 0),
  };
}

/** 사진 한 장 · 응답 한 번의 기다림 — 멈춘 요청이 화면을 붙잡지 않게. */
const PHOTO_TIMEOUT_MS = 60000;
const SCRIPT_TIMEOUT_MS = 90000;

/** AbortController 가 있는 브라우저에서만 시간 제한을 겁니다(없으면 그대로). */
function withTimeout(run, ms) {
  if (!ms || typeof AbortController !== 'function' || typeof setTimeout !== 'function') {
    return run(null);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => {
    try {
      controller.abort();
    } catch (error) {
      /* 이미 끝난 요청 */
    }
  }, ms);
  const done = () => {
    try {
      clearTimeout(timer);
    } catch (error) {
      /* ignore */
    }
  };
  let promise;
  try {
    promise = run(controller.signal);
  } catch (error) {
    done();
    throw error;
  }
  return Promise.resolve(promise).then(
    (value) => {
      done();
      return value;
    },
    (error) => {
      done();
      throw error;
    },
  );
}

/** Apps Script 응답 → 객체 (JSON 이 아니면 배포 설정 안내). */
export function parseScriptResponse(text) {
  const raw = String(text || '').trim();
  if (!raw) return { ok: false, error: 'empty', message: 'Apps Script 가 빈 응답을 보냈습니다.' };
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') return parsed;
  } catch (error) {
    /* 아래 안내로 */
  }
  return {
    ok: false,
    error: 'not-json',
    message:
      'Apps Script 가 JSON 을 돌려주지 않았습니다. 배포 설정의 [액세스: 모든 사용자] 와 ' +
      '[실행 주체: 나] 를 확인한 뒤, 웹 앱 URL(.../exec)을 다시 붙여넣어 주세요.',
  };
}

async function postToScript(url, payload, { fetchImpl = null } = {}) {
  const doFetch = typeof fetchImpl === 'function' ? fetchImpl : typeof fetch === 'function' ? fetch : null;
  if (!doFetch) throw new Error('네트워크를 쓸 수 없습니다.');
  const response = await withTimeout(
    (signal) =>
      doFetch(url, {
        method: 'POST',
        // CORS 사전 요청(preflight)을 피하려고 text/plain 으로 보냅니다 — Apps Script 표준 방식.
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
        redirect: 'follow',
        cache: 'no-store',
        ...(signal ? { signal } : {}),
      }),
    SCRIPT_TIMEOUT_MS,
  );
  if (!response) throw new Error('Apps Script 에 닿지 못했습니다.');
  if (response.ok === false) throw new Error(`Apps Script 응답 오류 (HTTP ${response.status})`);
  const text = typeof response.text === 'function' ? await response.text() : '';
  return parseScriptResponse(text);
}

/** 연결 테스트 — `ping`. */
export async function pingScript(url, { fetchImpl = null, date = todayKST() } = {}) {
  const target = cleanScriptUrl(url);
  if (!isAppsScriptUrl(target)) {
    return {
      ok: false,
      error: 'bad-url',
      message: '웹 앱 URL 이 아닙니다. https://script.google.com/macros/s/…/exec 주소를 붙여넣어 주세요.',
    };
  }
  try {
    const result = await postToScript(target, { action: 'ping', date: normalizeDate(date), service: DRIVE_SERVICE }, { fetchImpl });
    if (result && result.ok && result.service && result.service !== DRIVE_SERVICE) {
      return { ok: false, error: 'other-service', message: '다른 Apps Script 주소입니다. Code.gs 를 그대로 붙여넣었는지 확인해 주세요.', raw: result };
    }
    // v2.22.0 — 주소는 살았는데 구글 드라이브 권한이 없는 경우(배포 설정)를 따로 알려 줍니다.
    if (result && result.ok === false) {
      const text = String(result.message || '').toLowerCase();
      if (text.indexOf('permission') >= 0 || text.indexOf('driveapp') >= 0) {
        return {
          ok: false,
          error: 'drive-permission',
          message:
            '웹 앱은 응답했지만 구글 드라이브 권한이 없습니다 · Apps Script 에서 [배포] → [배포 관리] → 편집 → 실행 주체를 「나」로 바꿔 다시 배포하고, 편집기에서 한 번 실행해 드라이브 권한을 허용해 주세요.',
          raw: result,
        };
      }
    }
    return { ...result, account: (result && result.account) || '', files: Number((result && result.files) || 0) };
  } catch (error) {
    return { ok: false, error: 'network', message: error.message || '연결 테스트에 실패했습니다.' };
  }
}

/**
 * v2.22.0 — 사진 한 장의 지문: 파일명 · 사진 자리 · 등록/촬영 시각 · 크기.
 * 앱(중복 걸러내기)과 Apps Script(파일 설명)가 같은 값을 씁니다.
 */
export function drivePhotoFingerprint(item = {}) {
  const ref = (item && item.ref) || {};
  const meta = ref.original || {};
  return [
    String((item && item.fileName) || ''),
    String(ref.asset || ref.id || ref.originalAsset || ''),
    String(meta.size || ref.size || ''),
    String((item && (item.takenAt || item.date)) || ''),
  ].join('|');
}

/** 사진 한 장 업로드 — `action: 'upload'`. */
export async function uploadOne(url, { item, base64, mimeType, date, onExists = 'skip', note = '', fetchImpl = null } = {}) {
  const target = cleanScriptUrl(url);
  const payload = {
    action: 'upload',
    service: DRIVE_SERVICE,
    // v2.22.0 — 같은 사진인지 Apps Script 가 바이트(MD5)로도 확인할 수 있게 지문을 함께 보냅니다.
    fingerprint: drivePhotoFingerprint(item),
    image: base64,
    mimeType: mimeType || 'image/jpeg',
    fileName: item.fileName,
    site: item.systemFolder || siteFolderName({ name: item.siteName, code: item.siteCode }),
    date: normalizeDate(date),
    group: item.group,
    reportNo: item.reportNo || '',
    note: note || [item.siteName, item.groupLabel, item.reportNo].filter(Boolean).join(' · '),
    onExists: onExists === 'overwrite' ? 'overwrite' : 'skip',
  };
  const result = await postToScript(target, payload, { fetchImpl });
  return result || { ok: false, error: 'empty' };
}

/**
 * 오늘자 사진 전부 업로드 — 한 장씩 차례로(진행률을 정확히 보여 주고, 한 장 실패가 전체를 멈추지 않게).
 *
 * @param {object} options
 *   items, url, date, onExists('skip'|'overwrite'), fetchImpl,
 *   onProgress({done,total,item,stage,ok,message}) — stage: 'fetch'|'upload'|'done'
 * @returns {{total,succeeded,skipped,failed,photos,errors,startedAt,finishedAt}}
 */
export async function uploadDailyPhotos({
  items = [],
  url = '',
  date = todayKST(),
  onExists = 'skip',
  fetchImpl = null,
  onProgress = null,
  pause = 0,
} = {}) {
  const target = cleanScriptUrl(url);
  const list = Array.isArray(items) ? items : [];
  const startedAt = new Date().toISOString();
  const result = {
    total: list.length,
    succeeded: 0,
    skipped: 0,
    failed: 0,
    photos: [],
    errors: [],
    startedAt,
    finishedAt: '',
    url: target,
    date: normalizeDate(date),
  };
  const emit = (payload) => {
    if (typeof onProgress === 'function') {
      try {
        onProgress(payload);
      } catch (error) {
        /* 화면 갱신 실패가 업로드를 멈추지 않게 */
      }
    }
  };

  if (!isAppsScriptUrl(target)) {
    result.finishedAt = new Date().toISOString();
    result.errors.push({ fileName: '', message: '웹 앱 URL 이 없습니다. 설정에서 Apps Script URL 을 먼저 저장해 주세요.' });
    result.failed = list.length;
    return result;
  }

  for (let index = 0; index < list.length; index += 1) {
    const item = list[index];
    const done = index;
    emit({ done, total: list.length, item, stage: 'fetch', message: `${item.siteName} ${item.groupLabel} 사진 받는 중…` });
    try {
      const photo = await fetchPhotoBase64(item.ref, { fetchImpl, sourceUrl: item.url });
      emit({ done, total: list.length, item, stage: 'upload', message: `${item.fileName} 올리는 중…` });
      const response = await uploadOne(target, {
        item,
        base64: photo.base64,
        mimeType: photo.mimeType,
        date,
        onExists,
        note: `${item.siteName} · ${item.groupLabel}${item.reportNo ? ` · ${item.reportNo}` : ''} · ${photo.source === 'original' ? '원본' : '화면용'}`,
        fetchImpl,
      });
      if (response && response.ok && response.saved) {
        result.succeeded += 1;
        result.photos.push({ fileName: item.fileName, saved: true, skipped: false, path: response.path || item.path, url: response.url || '', fileId: response.fileId || '', source: photo.source });
      } else if (response && response.ok && response.skipped) {
        result.skipped += 1;
        result.photos.push({ fileName: item.fileName, saved: false, skipped: true, path: response.path || item.path, url: response.url || '', source: photo.source });
      } else {
        result.failed += 1;
        const message = (response && (response.message || response.error)) || '저장하지 못했습니다.';
        result.errors.push({ fileName: item.fileName, message });
        result.photos.push({ fileName: item.fileName, saved: false, skipped: false, failed: true, message, path: item.path, source: photo.source });
      }
    } catch (error) {
      result.failed += 1;
      const message = (error && error.message) || '업로드하지 못했습니다.';
      result.errors.push({ fileName: item.fileName, message });
      result.photos.push({ fileName: item.fileName, saved: false, skipped: false, failed: true, message, path: item.path, source: '' });
    }
    emit({ done: index + 1, total: list.length, item, stage: 'done', message: `${index + 1}/${list.length}장 완료` });
    if (pause > 0 && index < list.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, pause));
    }
  }

  result.finishedAt = new Date().toISOString();
  return result;
}

/** 결과 한 줄 — `성공 12장 · 건너뜀 2장 · 실패 1장`. */
export function resultText(result = {}) {
  const parts = [`성공 ${Number(result.succeeded || 0)}장`];
  if (Number(result.skipped || 0)) parts.push(`건너뜀 ${Number(result.skipped || 0)}장`);
  parts.push(`실패 ${Number(result.failed || 0)}장`);
  return parts.join(' · ');
}

/* ============================================================
   수동 대용량 사진 업로드 (v2.16.6 · 최고관리자 전용)

   · 휴대폰·카메라에서 고른 파일을 **리사이즈·압축 없이 원본 그대로** 보냅니다.
   · 한 장당 35MB 까지 단일 `upload` 요청(Base64)으로 전송 — Apps Script 50MB 본문 한도 안.
   · 35MB 를 넘는 파일은 올리지 않고, 화면에 이유와 함께 '실패'로 남깁니다.
   ============================================================ */

/** `24.8MB` · `512KB` · `1.2GB` — 화면 표시용. 소수 한 자리, `.0` 은 지웁니다. */
export function formatBytes(value = 0) {
  const bytes = Math.max(0, Number(value) || 0);
  const trim = (text) => String(text).replace(/\.0$/, '');
  if (bytes < 1024) return `${Math.round(bytes)}B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${trim(kb < 100 ? kb.toFixed(1) : Math.round(kb))}KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${trim(mb.toFixed(1))}MB`;
  return `${trim((mb / 1024).toFixed(1))}GB`;
}

/** 파일 이름에서 확장자만 (없으면 ''). */
function fileExtensionOf(name = '') {
  const found = /\.([a-z0-9]{1,5})$/i.exec(String(name || '').trim());
  return found ? found[1].toLowerCase() : '';
}

/** base64 문자열의 실제 바이트 수 (끝의 '=' 패딩 제외). */
export function base64Bytes(base64 = '') {
  const text = String(base64 || '');
  let pad = 0;
  if (text.charAt(text.length - 1) === '=') pad += 1;
  if (text.charAt(text.length - 2) === '=') pad += 1;
  return Math.max(0, Math.floor((text.length * 3) / 4) - pad);
}

/** 사진 파일인지 — MIME 이 비어 있는 휴대폰 사진도 확장자로 판단합니다. */
export function isImageFile(type = '', name = '') {
  if (/^image\//i.test(String(type || ''))) return true;
  return MANUAL_IMAGE_EXTENSIONS.indexOf(fileExtensionOf(name)) >= 0;
}

/** 파일의 MIME — 브라우저가 비워 두면 확장자로 추정합니다. */
export function mimeTypeForFile(type = '', name = '') {
  if (/^[a-z]+\/[a-z0-9.+-]+$/i.test(String(type || ''))) return String(type);
  const extension = fileExtensionOf(name);
  const map = {
    png: 'image/png',
    webp: 'image/webp',
    heic: 'image/heic',
    heif: 'image/heic',
    gif: 'image/gif',
    bmp: 'image/bmp',
    tif: 'image/tiff',
    tiff: 'image/tiff',
    dng: 'image/x-adobe-dng',
    arw: 'image/x-sony-arw',
    cr2: 'image/x-canon-cr2',
    cr3: 'image/x-canon-cr3',
    nef: 'image/x-nikon-nef',
    raf: 'image/x-fuji-raf',
    orf: 'image/x-olympus-orf',
    rw2: 'image/x-panasonic-rw2',
  };
  return map[extension] || 'image/jpeg';
}

/** 업장 폴더 이름 정리 — 드라이브에 쓸 수 없는 문자만 걷어냅니다(한글 유지). */
export function sanitizeFolderName(value = '', fallback = MANUAL_FALLBACK_FOLDER) {
  const text = String(value || '')
    .normalize('NFKC')
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s-]+|[.\s-]+$/g, '')
    .trim();
  return text.slice(0, 80) || fallback;
}

/** 파일 이름 정리 — 한글·원본 이름은 그대로 두고 쓸 수 없는 문자만 바꿉니다. */
export function sanitizeFileName(value = '') {
  const text = String(value || '')
    .normalize('NFKC')
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .trim();
  return text.slice(0, 120);
}

/** 같은 이름이 두 번 오면 `사진 (2).jpg` 처럼 번호를 붙입니다. */
function uniqueFileName(name, used = {}) {
  const clean = sanitizeFileName(name) || 'photo.jpg';
  const dot = clean.lastIndexOf('.');
  const base = dot > 0 ? clean.slice(0, dot) : clean;
  const extension = dot > 0 ? clean.slice(dot) : '';
  let candidate = clean;
  let number = 1;
  while (used[candidate.toLowerCase()]) {
    number += 1;
    candidate = `${base} (${number})${extension}`;
  }
  used[candidate.toLowerCase()] = true;
  return candidate;
}

/**
 * 고른 파일들을 올릴 차례대로 정리합니다 — 이름 중복 번호, 사진 여부, 35MB 상한.
 *
 * @returns {Array<{index,name,fileName,size,sizeText,type,mimeType,status,message,file}>}
 *   status: 'ready' | 'too-large' | 'not-image'
 */
export function manualFilePlan(files = [], { maxBytes = MANUAL_MAX_BYTES } = {}) {
  const list = Array.from(files || []);
  const used = {};
  return list.map((file, index) => {
    const name = String((file && file.name) || '').trim();
    const fileName = uniqueFileName(name || `사진_${index + 1}.jpg`, used);
    const size = Number((file && file.size) || 0);
    const type = String((file && file.type) || '');
    const mimeType = mimeTypeForFile(type, fileName);
    let status = 'ready';
    let message = '';
    if (!isImageFile(type, fileName)) {
      status = 'not-image';
      message = '사진 파일이 아닙니다(이미지 아님).';
    } else if (size > maxBytes) {
      status = 'too-large';
      message = `${formatBytes(size)} — 한 장 ${MANUAL_MAX_MB}MB 를 넘어 원본 그대로 올릴 수 없습니다.`;
    }
    return { index, name: name || fileName, fileName, size, sizeText: formatBytes(size), type, mimeType, status, message, file };
  });
}

/** 고른 파일 요약 — `선택한 사진 3장 · 총 24.8MB` 에 쓸 값. */
export function manualBatchSummary(rows = []) {
  const list = Array.isArray(rows) ? rows : [];
  const bytes = list.reduce((sum, row) => sum + Number(row.size || 0), 0);
  const readyBytes = list.filter((row) => row.status === 'ready').reduce((sum, row) => sum + Number(row.size || 0), 0);
  return {
    total: list.length,
    bytes,
    bytesText: formatBytes(bytes),
    readyBytes,
    readyBytesText: formatBytes(readyBytes),
    ready: list.filter((row) => row.status === 'ready').length,
    oversized: list.filter((row) => row.status === 'too-large').length,
    notImage: list.filter((row) => row.status === 'not-image').length,
  };
}

/**
 * 업장 선택 → 드라이브 폴더 이름.
 *  · 등록 업장 → `업장명 (코드)`
 *  · 직접 폴더명 입력 → 정리한 이름 (비워 두면 `기타 업장`)
 *  · 업장을 고르지 않음 → `기타 업장` (v2.16.7 — 폴더명 없이도 바로 업로드)
 */
export function manualSiteFolder({ siteId = '', folderName = '', sites = [] } = {}) {
  if (siteId === MANUAL_FOLDER_OPTION) return sanitizeFolderName(folderName);
  const site = (Array.isArray(sites) ? sites : []).find((row) => row && row.id === siteId);
  if (site) return siteFolderName(site);
  return MANUAL_FALLBACK_FOLDER;
}

/** File → base64 (접두사 없음). */
async function fileToBase64(file) {
  if (!file) return '';
  if (typeof file === 'string') return file.replace(/^data:[^,]*,/, '');
  if (typeof file.arrayBuffer === 'function') return arrayBufferToBase64(await file.arrayBuffer());
  return '';
}

/**
 * 수동 대용량 사진을 한 장씩 원본 그대로 올립니다.
 *
 * @param {object} options
 *   rows(manualFilePlan 결과), url, date, siteFolder, onExists('skip'|'overwrite'),
 *   maxBytes, fetchImpl, pause, onProgress({done,total,item,stage,bytesDone,message})
 * @returns {{kind,total,succeeded,skipped,failed,oversized,bytes,files,errors,url,date,site,startedAt,finishedAt}}
 */
export async function uploadManualPhotos({
  rows = [],
  url = '',
  date = todayKST(),
  siteFolder = '',
  onExists = 'skip',
  maxBytes = MANUAL_MAX_BYTES,
  fetchImpl = null,
  onProgress = null,
  pause = 0,
} = {}) {
  const target = cleanScriptUrl(url);
  const list = Array.isArray(rows) ? rows : [];
  const startedAt = new Date().toISOString();
  const folder = sanitizeFolderName(siteFolder);
  const result = {
    kind: 'manual',
    total: list.length,
    succeeded: 0,
    skipped: 0,
    failed: 0,
    oversized: 0,
    bytes: 0,
    files: [],
    errors: [],
    url: target,
    date: normalizeDate(date),
    site: folder,
    startedAt,
    finishedAt: '',
  };
  const emit = (payload) => {
    if (typeof onProgress === 'function') {
      try {
        onProgress(payload);
      } catch (error) {
        /* 화면 갱신 실패가 업로드를 멈추지 않게 */
      }
    }
  };
  const fail = (row, message) => {
    result.failed += 1;
    result.errors.push({ fileName: row.fileName, message });
    result.files.push({
      fileName: row.fileName,
      size: Number(row.size || 0),
      saved: false,
      skipped: false,
      failed: true,
      message,
    });
  };

  if (!isAppsScriptUrl(target)) {
    result.finishedAt = new Date().toISOString();
    result.errors.push({ fileName: '', message: '웹 앱 URL 이 없습니다. 설정에서 Apps Script URL 을 먼저 저장해 주세요.' });
    result.failed = list.length;
    return result;
  }

  let bytesDone = 0;
  for (let index = 0; index < list.length; index += 1) {
    const row = list[index];
    const label = row.fileName || row.name || `사진_${index + 1}`;

    if (row.status === 'too-large') {
      result.oversized += 1;
      fail(row, row.message || `${MANUAL_MAX_MB}MB 를 넘어 올리지 않았습니다.`);
      bytesDone += Number(row.size || 0);
      emit({ done: index + 1, total: list.length, item: row, stage: 'done', bytesDone, message: `${index + 1}/${list.length}장 — ${label} 용량 초과` });
      continue;
    }
    if (row.status === 'not-image') {
      fail(row, row.message || '사진 파일이 아닙니다.');
      bytesDone += Number(row.size || 0);
      emit({ done: index + 1, total: list.length, item: row, stage: 'done', bytesDone, message: `${index + 1}/${list.length}장 — ${label} 사진 아님` });
      continue;
    }

    emit({
      done: index,
      total: list.length,
      item: row,
      stage: 'read',
      bytesDone,
      message: `${label} 읽는 중…`,
    });
    try {
      const base64 = await fileToBase64(row.file);
      if (!base64) throw new Error('파일을 읽지 못했습니다.');
      const bytes = Number(row.size || 0) || base64Bytes(base64);
      if (bytes > maxBytes) {
        result.oversized += 1;
        fail(row, `${formatBytes(bytes)} — 한 장 ${MANUAL_MAX_MB}MB 를 넘어 올리지 않았습니다.`);
        bytesDone += bytes;
        emit({ done: index + 1, total: list.length, item: row, stage: 'done', bytesDone, message: `${index + 1}/${list.length}장 — 용량 초과` });
        continue;
      }
      emit({
        done: index,
        total: list.length,
        item: row,
        stage: 'upload',
        bytesDone,
        message: manualProgressText({ done: index + 1, total: list.length, bytesDone: bytesDone + bytes }),
      });
      const response = await postToScript(
        target,
        {
          action: 'upload',
          service: DRIVE_SERVICE,
          image: base64,
          mimeType: row.mimeType || 'image/jpeg',
          fileName: label,
          site: folder,
          date: normalizeDate(date),
          note: `수동 업로드 · 원본 그대로 · ${formatBytes(bytes)}`,
          onExists: onExists === 'overwrite' ? 'overwrite' : 'skip',
          manual: true,
          size: bytes,
        },
        { fetchImpl },
      );
      if (response && response.ok && response.saved) {
        result.succeeded += 1;
        result.bytes += bytes;
        result.files.push({
          fileName: label,
          size: bytes,
          saved: true,
          skipped: false,
          path: response.path || `${DRIVE_FOLDER_ROOT} / ${normalizeDate(date)} / ${folder} / ${label}`,
          url: response.url || '',
          fileId: response.fileId || '',
        });
      } else if (response && response.ok && response.skipped) {
        result.skipped += 1;
        result.files.push({ fileName: label, size: bytes, saved: false, skipped: true, path: response.path || '', url: response.url || '' });
      } else {
        const message = (response && (response.message || response.error)) || '저장하지 못했습니다.';
        fail(row, message);
        result.files[result.files.length - 1].size = bytes;
      }
      bytesDone += bytes;
    } catch (error) {
      fail(row, (error && error.message) || '업로드하지 못했습니다.');
      bytesDone += Number(row.size || 0);
    }
    emit({
      done: index + 1,
      total: list.length,
      item: row,
      stage: 'done',
      bytesDone,
      message: manualProgressText({ done: index + 1, total: list.length, bytesDone }),
    });
    if (pause > 0 && index < list.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, pause));
    }
  }

  result.finishedAt = new Date().toISOString();
  return result;
}

/** 진행 문구 — `수동 업로드 진행 중 (2/5장 · 24.8MB)`. */
export function manualProgressText({ done = 0, total = 0, bytesDone = 0 } = {}) {
  return `수동 업로드 진행 중 (${Number(done || 0)}/${Number(total || 0)}장 · ${formatBytes(bytesDone)})`;
}

/** 결과 한 줄 — `성공 3장 · 건너뜀 1장 · 실패 1장 · 총 84.2MB · 용량 초과 1장`. */
export function manualResultText(result = {}) {
  const parts = [`성공 ${Number(result.succeeded || 0)}장`];
  if (Number(result.skipped || 0)) parts.push(`건너뜀 ${Number(result.skipped || 0)}장`);
  parts.push(`실패 ${Number(result.failed || 0)}장`);
  if (Number(result.bytes || 0)) parts.push(`총 ${formatBytes(result.bytes)}`);
  if (Number(result.oversized || 0)) parts.push(`용량 초과 ${Number(result.oversized)}장`);
  return parts.join(' · ');
}

/** 저장된 설정 모양 — 값이 없으면 빈 설정입니다. */
export function normalizeDriveSettings(input) {
  const source = input && typeof input === 'object' ? input : {};
  const last = source.lastUpload && typeof source.lastUpload === 'object' ? source.lastUpload : null;
  return {
    url: cleanScriptUrl(source.url || ''),
    account: String(source.account || DRIVE_TARGET_ACCOUNT).trim() || DRIVE_TARGET_ACCOUNT,
    autoToday: source.autoToday === false ? false : true,
    // v2.22.0 — 같은 사진이면 기존 파일을 덮어쓰는 쪽을 기본값으로 둡니다(대표 지시).
    overwrite: source.overwrite === false ? false : true,
    updatedAt: String(source.updatedAt || ''),
    by: String(source.by || ''),
    lastUpload: last
      ? {
          date: normalizeDate(last.date || ''),
          at: String(last.at || ''),
          total: Number(last.total || 0),
          succeeded: Number(last.succeeded || 0),
          skipped: Number(last.skipped || 0),
          failed: Number(last.failed || 0),
          bytes: Number(last.bytes || 0),
          kind: last.kind === 'manual' ? 'manual' : '',
          site: String(last.site || ''),
          errors: (Array.isArray(last.errors) ? last.errors : []).slice(0, 5).map((row) => ({
            fileName: String((row && row.fileName) || ''),
            message: String((row && row.message) || ''),
          })),
        }
      : null,
  };
}

/** localStorage — 브라우저 · 일부 웹뷰(window.localStorage 만 있는 경우) 모두 대응. */
function localStore() {
  try {
    if (typeof localStorage !== 'undefined' && localStorage) return localStorage;
    if (typeof window !== 'undefined' && window && window.localStorage) return window.localStorage;
  } catch (error) {
    /* 저장소를 막아 둔 브라우저 */
  }
  return null;
}

/** localStorage 사본 — 서버(meta)를 읽기 전에도 마지막 URL 을 바로 보여 줍니다. */
export function readLocalDriveSettings() {
  try {
    const store = localStore();
    if (!store) return null;
    const raw = store.getItem(DRIVE_LOCAL_KEY);
    if (!raw) return null;
    return normalizeDriveSettings(JSON.parse(raw));
  } catch (error) {
    return null;
  }
}

export function writeLocalDriveSettings(settings) {
  try {
    const store = localStore();
    if (!store) return false;
    store.setItem(DRIVE_LOCAL_KEY, JSON.stringify(normalizeDriveSettings(settings)));
    return true;
  } catch (error) {
    return false;
  }
}

/** 화면 안내용 3단계 (설정 카드 접기/펼치기 안). */
export const DRIVE_SETUP_STEPS = [
  {
    title: '1. 스크립트 열기',
    lines: [
      `휴대폰·PC 브라우저에서 script.google.com 을 열고 ${DRIVE_TARGET_ACCOUNT} 로 로그인합니다.`,
      '왼쪽 위 [새 프로젝트] → 이름을 ‘코리아 에코크린 사진 백업’ 으로 바꿉니다.',
      '편집기의 기존 코드를 모두 지우고, 앱의 [코드 복사] 로 복사한 내용을 그대로 붙여넣습니다.',
    ],
  },
  {
    title: '2. 웹 앱으로 배포',
    lines: [
      '오른쪽 위 [저장] → [배포] → [새 배포] → 톱니 모양에서 유형 `웹 앱` 을 고릅니다.',
      '실행 주체: ‘나’ / 액세스: ‘모든 사용자’ 로 두고 [배포] 를 누릅니다.',
      '(액세스가 ‘모든 사용자’ 가 아니면 앱에서 연결이 되지 않습니다.)',
    ],
  },
  {
    title: '3. 주소 붙여넣기',
    lines: [
      '배포 후 나오는 웹 앱 URL(https://script.google.com/macros/s/…/exec)을 복사합니다.',
      '앱의 아래 입력칸에 붙여넣고 [저장] → [연결 테스트] 를 눌러 ‘연결됨’ 이 나오면 끝입니다.',
      `사진은 드라이브의 ‘${DRIVE_FOLDER_ROOT}’ 폴더에 날짜·업장별로 쌓입니다.`,
    ],
  },
];
