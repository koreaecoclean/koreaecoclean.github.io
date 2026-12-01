/**
 * js/geo.js — 위치(GPS) · 주소→좌표 (v2.25.0 · #5517)
 *
 *  현장에서 「GPS를 못 잡는다」는 문제를 세 겹으로 막습니다.
 *   ① 정밀(GPS) 한 번만 시도하고 포기하던 것을, 실패하면 **Wi-Fi·기지국(저정밀)** 으로,
 *      그래도 안 되면 **최근에 확인된 위치(5분)** 로 차례로 다시 시도합니다.
 *   ② 왜 안 잡혔는지(권한 거부 · 위치 사용 불가 · 시간 초과)를 사람이 읽을 수 있는 말로 알려 줍니다.
 *   ③ 업장 주소를 좌표로 바꿔(무료 OpenStreetMap Nominatim) 기준 좌표를 만들 수 있게 합니다.
 */

const KOREA_BOUNDS = { latMin: 33.0, latMax: 39.0, lngMin: 124.0, lngMax: 132.0 };

/** 위치 오류(브라우저 GeolocationPositionError) → 사람이 읽는 안내. */
export function geoErrorInfo(error) {
  const code = Number(error && error.code) || 0;
  if (code === 1) {
    return {
      code,
      key: 'denied',
      title: '위치 권한이 꺼져 있습니다',
      detail:
        '이 브라우저에서 위치 사용을 허용하지 않았습니다. 주소창 옆 자물쇠(또는 ⋮ 메뉴) → 사이트 설정 → 위치 → 허용으로 바꾼 뒤 다시 눌러 주세요. 앱을 설치해 쓰신다면 휴대폰 설정 → 애플리케이션 → 에코크린 → 권한 → 위치에서도 허용해 주세요.',
      retry: false,
      reason: 'denied',
    };
  }
  if (code === 2) {
    return {
      code,
      key: 'unavailable',
      title: '위치를 확인할 수 없는 상태입니다',
      detail:
        '휴대폰의 위치(GPS) 서비스가 꺼져 있거나, 비행기 모드·전파가 아주 약한 곳일 수 있습니다. 위치 서비스를 켜고 창가나 건물 밖에서 다시 눌러 주세요.',
      retry: true,
      reason: 'indoor',
    };
  }
  if (code === 3) {
    return {
      code,
      key: 'timeout',
      title: '위치 확인 시간이 초과됐습니다',
      detail:
        '건물 안·지하처럼 GPS 전파가 닿지 않는 곳에서 자주 생깁니다. 다시 눌러 주세요 — 이번에는 정밀 위치가 안 되면 Wi-Fi·기지국 위치로 자동으로 다시 잡습니다. 창가로 조금만 이동하면 더 잘 잡힙니다.',
      retry: true,
      reason: 'indoor',
    };
  }
  if (error && error.code === 'unsupported') {
    return {
      code: 'unsupported',
      key: 'unsupported',
      title: '이 기기에서는 위치 기능을 쓸 수 없습니다',
      detail: '위치를 지원하지 않는 브라우저·기기입니다. 사유를 골라 예외로 기록해 주세요.',
      retry: false,
      reason: 'unsupported',
    };
  }
  return {
    code: code || 'unknown',
    key: 'unknown',
    title: '위치를 확인하지 못했습니다',
    detail: (error && error.message) || '잠시 뒤 다시 눌러 주세요. 계속 안 되면 사유를 골라 예외로 기록해 주세요.',
    retry: true,
    reason: 'etc',
  };
}

/** 한 번의 위치 요청 — 실패하면 브라우저 오류를 그대로 넘깁니다. */
export function getPosition({ enableHighAccuracy = true, timeout = 15000, maximumAge = 0 } = {}) {
  return new Promise((resolve, reject) => {
    const geo = typeof navigator !== 'undefined' ? navigator.geolocation : null;
    if (!geo || typeof geo.getCurrentPosition !== 'function') {
      const error = new Error('이 기기에서는 위치 기능을 쓸 수 없습니다.');
      error.code = 'unsupported';
      reject(error);
      return;
    }
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      const error = new Error('위치 확인 시간이 초과됐습니다.');
      error.code = 3;
      error.timeoutSelf = true;
      reject(error);
    }, Math.max(3000, Number(timeout) || 15000) + 2500);
    geo.getCurrentPosition(
      (position) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(position);
      },
      (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(error || new Error('위치를 확인하지 못했습니다.'));
      },
      { enableHighAccuracy: !!enableHighAccuracy, timeout: Math.max(3000, Number(timeout) || 15000), maximumAge: Math.max(0, Number(maximumAge) || 0) },
    );
  });
}

/** 시도 순서 — 정밀 → 저정밀 → 최근 위치. 실패한 단계는 다음 단계로 넘깁니다. */
export const POSITION_STEPS = [
  {
    key: 'gps',
    label: '정밀 위치(GPS) 확인 중…',
    options: { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
  },
  {
    key: 'network',
    label: '정밀 위치가 안 잡혀 Wi-Fi·기지국 위치로 다시 확인 중…',
    options: { enableHighAccuracy: false, timeout: 12000, maximumAge: 60000 },
  },
  {
    key: 'cached',
    label: '최근에 확인된 위치를 사용합니다…',
    options: { enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 },
  },
];

/**
 * 위치를 잡을 때까지 단계별로 다시 시도합니다.
 *  · 권한 거부(1) · 미지원은 더 시도해도 같으므로 바로 멈춥니다.
 *  · 성공하면 { lat, lng, accuracy, mode, attempts } 를 돌려줍니다.
 */
export async function bestPosition({ onStage = null, steps = POSITION_STEPS } = {}) {
  const attempts = [];
  let lastError = null;
  for (const step of steps) {
    if (typeof onStage === 'function') {
      try {
        onStage({ key: step.key, label: step.label });
      } catch (error) {
        /* 안내 문구를 못 띄워도 위치 확인은 계속합니다. */
      }
    }
    try {
      const position = await getPosition(step.options);
      const coords = (position && position.coords) || {};
      const lat = Number(coords.latitude);
      const lng = Number(coords.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw Object.assign(new Error('위치 값이 비어 있습니다.'), { code: 2 });
      attempts.push({ step: step.key, ok: true, accuracy: Number(coords.accuracy) || null });
      return {
        lat,
        lng,
        accuracy: Number.isFinite(Number(coords.accuracy)) ? Math.round(Number(coords.accuracy)) : null,
        mode: step.key === 'gps' ? 'gps' : step.key === 'network' ? 'network' : 'cached',
        attempts,
        at: new Date(position.timestamp || Date.now()).toISOString(),
      };
    } catch (error) {
      lastError = error;
      attempts.push({ step: step.key, ok: false, code: (error && error.code) || 'unknown' });
      const info = geoErrorInfo(error);
      // 권한 거부 · 미지원은 다른 단계로도 풀리지 않습니다.
      if (info.key === 'denied' || info.key === 'unsupported') break;
    } finally {
      if (typeof onStage === 'function') {
        try {
          onStage({ key: step.key, done: true, label: '' });
        } catch (error) {
          /* 같은 이유로 무시 */
        }
      }
    }
  }
  const error = lastError || new Error('위치를 확인하지 못했습니다.');
  const info = geoErrorInfo(error);
  const wrapped = Object.assign(new Error(info.title), { code: info.code, key: info.key, info, attempts });
  throw wrapped;
}

/** 좌표 표시 — 37.514529, 126.866817 */
export function formatLatLng(lat, lng, digits = 6) {
  const a = Number(lat);
  const b = Number(lng);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return '';
  return `${a.toFixed(digits)}, ${b.toFixed(digits)}`;
}

/** 정확도 표시 — 18m · 1.2km */
export function accuracyText(meters) {
  const value = Number(meters);
  if (!Number.isFinite(value) || value <= 0) return '';
  if (value < 1000) return `±${Math.round(value)}m`;
  return `±${(value / 1000).toFixed(1)}km`;
}

/** 정확도가 믿을 만한가 — 300m 넘으면 "대략 위치"로 표시합니다. */
export function accuracyTone(meters) {
  const value = Number(meters);
  if (!Number.isFinite(value) || value <= 0) return 'unknown';
  if (value <= 50) return 'good';
  if (value <= 300) return 'ok';
  return 'rough';
}

/** 주소에서 층·호수 같은 꼬리를 떼어 냅니다(지오코딩 적중률용). */
export function cleanAddressForGeocode(address) {
  let text = String(address || '').trim();
  if (!text) return '';
  text = text.replace(/\([^)]*\)/g, ' '); // 괄호 설명
  text = text.replace(/\b\d+(?:[·,~-]\d+)*\s*층/g, ' '); // 4·6·7층
  text = text.replace(/\b(?:지하\s*)?\d+\s*호/g, ' '); // 101호
  text = text.replace(/\s+/g, ' ').trim();
  return text;
}

/** 도로명 + 번호만 남긴 짧은 질의 — 첫 질의가 빗나갔을 때 다시 씁니다. */
function shortAddressQuery(address) {
  const text = cleanAddressForGeocode(address);
  const match = text.match(/([가-힣0-9]+(?:로|길)\s*\d+(?:-\d+)?)/);
  if (!match) return '';
  const district = (text.match(/([가-힣]+(?:시|구|군)\s*[가-힣]*(?:구|동)?)/) || [])[0] || '';
  return `${district} ${match[1]}`.trim();
}

function inKorea(lat, lng) {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= KOREA_BOUNDS.latMin &&
    lat <= KOREA_BOUNDS.latMax &&
    lng >= KOREA_BOUNDS.lngMin &&
    lng <= KOREA_BOUNDS.lngMax
  );
}

/**
 * 주소 → 좌표 (무료 OpenStreetMap Nominatim · 열쇠 필요 없음 · 한국 주소).
 *  · 건물 번지까지 찾으면 precision 'building', 도로까지만 찾으면 'road'.
 *  · 실패하면 null — 화면에서 [지도에서 지정]·[현재 위치]로 채우게 안내합니다.
 */
export async function geocodeAddress(address, { limit = 1 } = {}) {
  const raw = String(address || '').trim();
  if (!raw) return null;
  const queries = [cleanAddressForGeocode(raw), shortAddressQuery(raw)].filter(Boolean);
  const tried = new Set();
  for (const query of queries) {
    if (tried.has(query)) continue;
    tried.add(query);
    const url =
      'https://nominatim.openstreetmap.org/search?' +
      new URLSearchParams({
        format: 'jsonv2',
        limit: String(Math.max(1, Math.min(3, limit))),
        countrycodes: 'kr',
        'accept-language': 'ko',
        addressdetails: '1',
        q: query,
      }).toString();
    let rows = null;
    try {
      const response = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error(`주소 찾기 실패 (${response.status})`);
      rows = await response.json();
    } catch (error) {
      // 네트워크·CORS 문제 — 다음 질의로 넘어가고, 모두 실패하면 null.
      rows = null;
    }
    if (!Array.isArray(rows) || !rows.length) continue;
    for (const row of rows) {
      const lat = Number(row.lat);
      const lng = Number(row.lon);
      if (!inKorea(lat, lng)) continue;
      const type = String(row.addresstype || row.type || '');
      const display = String(row.display_name || '');
      const hasHouseNumber = /,\s*\d{1,5}(?:-\d{1,5})?\s*,/.test(display) || /house|building|address|place|shop|amenity|office/.test(type);
      const addr = (row.address && typeof row.address === 'object' ? row.address : {}) || {};
      const road = addr.road || addr.pedestrian || addr.residential || addr.neighbourhood || '';
      const number = addr.house_number || '';
      const district = [addr.city || addr.province || '', addr.borough || addr.city_district || addr.county || '', addr.suburb || addr.neighbourhood || ''].filter(Boolean).join(' ');
      const label = (road ? `${district} ${road}${number ? ` ${number}` : ''}` : display.replace(/,?\s*대한민국$/, '')).replace(/\s+/g, ' ').trim();
      return {
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        label: label.slice(0, 160),
        precision: hasHouseNumber ? 'building' : 'road',
        source: 'osm',
        query,
      };
    }
  }
  return null;
}

/**
 * 좌표 → 지명 (무료 OpenStreetMap Nominatim reverse · 열쇠 필요 없음).
 *  · 실패하면 빈 문자열 — 위치 기록 자체는 그대로 남깁니다. 오래 걸리면 기다리지 않습니다.
 */
export async function reverseGeocode(lat, lng, { timeoutMs = 4000 } = {}) {
  const a = Number(lat);
  const b = Number(lng);
  if (!inKorea(a, b)) return '';
  const url =
    'https://nominatim.openstreetmap.org/reverse?' +
    new URLSearchParams({ format: 'jsonv2', lat: String(a), lon: String(b), 'accept-language': 'ko', zoom: '18' }).toString();
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const response = await fetch(url, { headers: { Accept: 'application/json' }, signal: controller ? controller.signal : undefined });
    if (!response.ok) return '';
    const row = await response.json();
    const addr = (row && row.address) || {};
    const short =
      (addr.road || addr.pedestrian || addr.residential || addr.suburb || '') +
      (addr.house_number ? ` ${addr.house_number}` : '');
    const district = [addr.city || addr.province || '', addr.borough || addr.city_district || addr.county || '', addr.suburb || addr.neighbourhood || ''].filter(Boolean).join(' ');
    const name = String(row && row.name ? row.name : '').trim();
    const parts = [district, short].filter(Boolean).join(' ').trim();
    if (parts) return `${parts}${name && name !== parts ? ` (${name})` : ''} 부근`.slice(0, 120);
    return String((row && row.display_name) || '').replace(/,?\s*대한민국$/, '').slice(0, 120);
  } catch (error) {
    return '';
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** 위치 한 줄 요약 — "37.514529, 126.866817 · ±18m · 정밀" */
export function positionSummary(position) {
  if (!position) return '';
  const parts = [formatLatLng(position.lat, position.lng)];
  const acc = accuracyText(position.accuracy);
  if (acc) parts.push(acc);
  parts.push(position.mode === 'gps' ? 'GPS' : position.mode === 'network' ? 'Wi-Fi·기지국' : '최근 위치');
  return parts.join(' · ');
}

/** 좌표 등록 출처 이름. */
export const COORD_SOURCES = {
  gps: '현재 위치(GPS)',
  network: '현재 위치(Wi-Fi·기지국)',
  cached: '최근 위치',
  geocode: '주소로 찾음',
  map: '지도에서 지정',
  manual: '직접 입력',
};

export function coordSourceText(source) {
  return COORD_SOURCES[String(source || '')] || (source ? String(source) : '');
}
