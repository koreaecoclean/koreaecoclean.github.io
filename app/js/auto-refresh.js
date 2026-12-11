/**
 * auto-refresh.js — v2.38.0
 *
 *  「어플 로그인하면 새로고침 자동으로 되게」 (대표 지시)
 *
 *  ① 새 버전(서비스 워커)이 준비되면 → 손으로 [새로고침]을 누르지 않아도
 *     곧바로 새 버전으로 넘기고 화면을 한 번 새로 고칩니다.
 *  ② 로그인(수동 · 자동)하면 → 한 번 새로고침해 최신 앱 셸 + 서버 자료로 시작합니다.
 *  ③ 무한 새로고침을 막기 위해 sessionStorage 에 «마지막 새로고침» 을 적어 두고,
 *     같은 이유(token)로는 다시 새로고침하지 않습니다. (4초 안의 연속 새로고침도 막습니다.)
 *
 *  시험(V8)에서는 sessionStorage 가 없을 수 있어 localStorage 로 대신합니다.
 */

/** 마지막 자동 새로고침 기록 — { token, at, reason } */
export const GUARD_KEY = 'kec.autoRefresh';
/** 새로고침한 뒤 돌아올 탭 — 로그인하던 화면 그대로 돌아오게 합니다. */
export const BOOT_TAB_KEY = 'kec.bootTab';
/** 같은 이유가 아니어도 이 시간 안에 두 번 새로고침하지 않습니다(루프 방지). */
export const MIN_GAP_MS = 4000;

function memoryStore() {
  if (!memoryStore.bag) memoryStore.bag = {};
  const bag = memoryStore.bag;
  return {
    getItem: (key) => (Object.prototype.hasOwnProperty.call(bag, key) ? bag[key] : null),
    setItem: (key, value) => {
      bag[key] = String(value);
    },
    removeItem: (key) => {
      delete bag[key];
    },
  };
}

/** sessionStorage → localStorage → 메모리 순서로 고릅니다. */
function pickStorage() {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) return window.sessionStorage;
  } catch (error) {
    /* 사생활 보호 모드 등 — 다음 저장소로 */
  }
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch (error) {
    /* 다음 저장소로 */
  }
  return memoryStore();
}

function readRaw(key) {
  try {
    return pickStorage().getItem(key);
  } catch (error) {
    return null;
  }
}

function writeRaw(key, value) {
  try {
    pickStorage().setItem(key, value);
    return true;
  } catch (error) {
    return false;
  }
}

function removeRaw(key) {
  try {
    pickStorage().removeItem(key);
    return true;
  } catch (error) {
    return false;
  }
}

/** 마지막 자동 새로고침 기록(없으면 null). */
export function readGuard() {
  const raw = readRaw(GUARD_KEY);
  if (!raw) return null;
  try {
    const state = JSON.parse(raw);
    return state && typeof state === 'object' ? state : null;
  } catch (error) {
    return null;
  }
}

/** 자동 새로고침 기록을 적습니다(시험에서도 씁니다). */
export function writeGuard(state) {
  return writeRaw(GUARD_KEY, JSON.stringify(state || {}));
}

export function clearGuard() {
  return removeRaw(GUARD_KEY);
}

/** 로그인 기록으로 새로고침 이유(token)를 만듭니다 — 로그인할 때마다 새 이유가 됩니다. */
export function loginToken(detail) {
  const id = String((detail && detail.accountId) || '');
  const at = String((detail && detail.at) || '');
  if (!id && !at) return '';
  return `login:${id}:${at}`;
}

/**
 * 이 이유로 자동 새로고침해도 되는가.
 *  · 같은 이유로 이미 새로고침했으면 하지 않습니다(무한 루프 방지).
 *  · 바로 직전(기본 4초)에 새로고침했으면 이유가 달라도 하지 않습니다.
 */
export function canAutoReload(token, { now = Date.now(), minGapMs = MIN_GAP_MS } = {}) {
  if (!token) return false;
  const state = readGuard();
  if (!state || !state.token) return true;
  if (String(state.token) === String(token)) return false;
  const at = Number(state.at || 0);
  if (at && now - at < minGapMs) return false;
  return true;
}

/**
 * 자동 새로고침 — 1회 가드를 통과했을 때만 실제로 새로 고칩니다.
 * @returns {boolean} 새로고침을 시작했으면 true
 */
export function autoReload(token, { reason = '', reload = null, now = Date.now(), minGapMs = MIN_GAP_MS } = {}) {
  if (!canAutoReload(token, { now, minGapMs })) return false;
  // 기록을 먼저 적습니다 — 새로고침 직후 같은 이유로 또 부르면 여기서 막힙니다.
  writeGuard({ token: String(token), at: now, reason: String(reason || '') });
  try {
    if (typeof reload === 'function') reload();
    else window.location.reload();
    return true;
  } catch (error) {
    console.warn('[auto-refresh] 새로고침하지 못했습니다', error);
    return false;
  }
}

/** 새로고침한 뒤 돌아올 탭을 기억합니다. */
export function rememberBootTab(tab) {
  const value = String(tab || '');
  if (!value) return false;
  return writeRaw(BOOT_TAB_KEY, value);
}

/** 기억해 둔 탭을 꺼내고 지웁니다(한 번만 씁니다). */
export function takeBootTab() {
  const value = readRaw(BOOT_TAB_KEY) || '';
  if (value) removeRaw(BOOT_TAB_KEY);
  return value;
}
