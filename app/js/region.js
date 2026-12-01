/**
 * js/region.js — 업장 주소에서 시/도 · 구 · 동(읍/면)을 뽑습니다.
 *
 * 담당팀 「일정」의 한 달 달력에서 날짜를 누르면
 *   ① 구 단위(예: 양천구 2곳)로 먼저 묶고
 *   ② 구를 누르면 동 단위 업체 목록(예: 목동 · 목동 PGA학원)이 펼쳐집니다.
 *
 * 주소가 비어 있는 업장은 「기타/미지정」으로 모읍니다 — 추측해서 다른 구에 넣지 않습니다.
 * 법정동이 없는 도로명 주소(예: … 양천구 목동동로 387)는 도로명으로 묶습니다.
 */

/** 주소가 없거나 읽지 못한 업장의 묶음 이름. */
export const REGION_UNKNOWN = '기타/미지정';

/** 도로명 주소에서 동 자리에 보여 줄 이름. */
export const DONG_UNKNOWN = '동 미지정';

const SIDO_SHORT = [
  '서울', '부산', '대구', '인천', '광주', '대전', '울산', '세종',
  '경기', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주',
];

const SIDO_LONG = /(특별시|광역시|특별자치시|특별자치도|도)$/;
/** 시/군/구 — 「구」가 있으면 구를, 없으면 시·군을 구 단위로 씁니다. */
const DISTRICT = /^[가-힣]+(구|군|시)$/;
/** 법정동 · 행정동 · 읍 · 면 (「목동동로」 같은 도로명은 「로」로 끝나 걸리지 않습니다). */
const DONG = /^[가-힣0-9]+(동|읍|면|가)$/;
/** 도로명 (테헤란로 · 범안로9길 · 목동동로). */
const ROAD = /^[가-힣A-Za-z0-9]+(로|길)([0-9]+(번)?(길)?)?$/;

function cleanText(value) {
  if (value === null || value === undefined) return '';
  return String(value);
}

/** 괄호 안(층 · 동 표시 등)과 중복 공백을 걷어 냅니다. */
function cleanAddress(address) {
  return cleanText(address)
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[,·]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isSido(token, index) {
  if (!token) return false;
  if (SIDO_SHORT.includes(token)) return true;
  // 「서울특별시」처럼 첫 토큰이 시/도로 끝나면 시/도입니다.
  return index === 0 && SIDO_LONG.test(token);
}

/**
 * 주소 한 줄을 시/도 · 구 · 동으로 나눕니다.
 * @param {string} address 업장 주소(site.address)
 * @returns {{siDo:string, district:string, dong:string, road:string, key:string, label:string, ok:boolean}}
 */
export function parseSiteAddress(address) {
  const text = cleanAddress(address);
  const empty = { siDo: '', district: '', dong: '', road: '', key: REGION_UNKNOWN, label: REGION_UNKNOWN, ok: false };
  if (!text) return empty;

  const tokens = text.split(' ').filter(Boolean);
  if (!tokens.length) return empty;

  let start = 0;
  let siDo = '';
  if (isSido(tokens[0], 0)) {
    siDo = tokens[0];
    start = 1;
  }

  // 구(군 · 시) — 시/도 다음부터 찾고, 여러 개면 마지막 것을 씁니다(성남시 분당구 → 분당구).
  let district = '';
  let districtAt = -1;
  for (let i = start; i < tokens.length; i += 1) {
    if (DISTRICT.test(tokens[i])) {
      district = tokens[i];
      districtAt = i;
    }
  }

  // 동(읍 · 면) — 구 다음부터. 없으면 도로명을 대신 적습니다.
  let dong = '';
  let road = '';
  const from = districtAt >= 0 ? districtAt + 1 : start;
  for (let i = from; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (!dong && DONG.test(token) && !/(로|길)$/.test(token)) {
      dong = token;
      continue;
    }
    if (!road && ROAD.test(token)) road = token;
  }

  if (!district) {
    // 구를 못 찾았으면 시/도만 있는 주소입니다 — 구 단위로 묶을 수 없습니다.
    return { ...empty, siDo, dong, road, ok: false };
  }
  return {
    siDo,
    district,
    dong,
    road,
    key: district,
    /** 화면에 보여 줄 구 이름 (예: 양천구). */
    label: district,
    ok: true,
  };
}

/** 날짜별 일정에서 구 단위 묶음 키 — 주소가 없으면 「기타/미지정」. */
export function districtOf(address) {
  const parsed = parseSiteAddress(address);
  return parsed.key;
}

/** 구를 눌렀을 때 업체 앞에 붙는 동 이름 — 동이 없으면 도로명, 그것도 없으면 「동 미지정」. */
export function dongLabelOf(address) {
  const parsed = parseSiteAddress(address);
  if (parsed.dong) return parsed.dong;
  if (parsed.road) return parsed.road;
  return DONG_UNKNOWN;
}

/** 그 묶음이 도로명으로 묶였는지(법정동이 없는 주소인지). */
export function isRoadGroup(address) {
  const parsed = parseSiteAddress(address);
  return !!(parsed.ok && !parsed.dong && parsed.road);
}

function byLabel(a, b) {
  return String(a.label).localeCompare(String(b.label), 'ko');
}

/**
 * 한 날짜의 일정을 구 → 동 순서로 묶습니다.
 *
 * @param {Array} entries 일정 항목 (siteName · date · time · status …)
 * @param {(entry:any)=>string} addressOf 항목에서 주소를 꺼내는 함수
 * @returns {Array<{key:string,label:string,count:number,road:boolean,dongs:Array<{key:string,label:string,count:number,road:boolean,entries:Array}>}>}
 */
export function groupScheduleByDistrict(entries, addressOf) {
  const list = Array.isArray(entries) ? entries : [];
  const districts = new Map();

  for (const entry of list) {
    const address = typeof addressOf === 'function' ? addressOf(entry) : '';
    const parsed = parseSiteAddress(address);
    const districtKey = parsed.key;
    const dongKey = parsed.dong || parsed.road || DONG_UNKNOWN;

    if (!districts.has(districtKey)) {
      districts.set(districtKey, {
        key: districtKey,
        label: parsed.label,
        count: 0,
        road: false,
        dongs: new Map(),
      });
    }
    const district = districts.get(districtKey);
    district.count += 1;

    if (!district.dongs.has(dongKey)) {
      district.dongs.set(dongKey, {
        key: dongKey,
        label: dongKey,
        count: 0,
        road: !parsed.dong && !!parsed.road,
        entries: [],
      });
    }
    const dong = district.dongs.get(dongKey);
    dong.count += 1;
    dong.entries.push(entry);
  }

  return [...districts.values()]
    .map((row) => ({
      ...row,
      dongs: [...row.dongs.values()].sort(byLabel),
    }))
    .sort((a, b) => b.count - a.count || byLabel(a, b));
}
