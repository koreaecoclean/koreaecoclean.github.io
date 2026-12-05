/**
 * device-lock.js — 3번(/manage/) 관리자 사이트 기기 잠금 (v2.29.0)
 *
 * 대표(최고관리자) 계정은 **등록된 폰·PC 에서만** 3번에 들어옵니다.
 *  · 아이디 · 비밀번호가 맞아도 등록된 기기가 아니면 로그인 직후 세션을 끝냅니다.
 *  · 처음(등록된 기기 0개)에는 대표 인증에 성공한 그 기기가 첫 기기로 등록됩니다.
 *  · 새 폰·PC 는 등록된 기기에서 발급한 **1회용 기기 등록 코드**(10분)로 넣거나,
 *    등록된 기기에서 **[대기 기기 승인]** 으로 넣습니다.
 *
 * 저장 위치 — 서버 meta 한 줄 `trustedDevices` (새 collection 을 만들지 않습니다)
 *   { version, devices:[{id,name,os,browser,alias,addedAt,addedBy,lastSeenAt}],
 *     pending:[{id,name,os,browser,requestedAt,attempts}],
 *     codes:[{code,expiresAt,createdBy,usedAt}],
 *     updatedAt, updatedBy }
 *  · 읽기: 로그인한 사람(모든 역할) · 쓰기: 대표만 (서버 RLS 그대로)
 *  · 기기 id 는 이 브라우저의 localStorage 에만 남습니다(kec.deviceId).
 *
 *  ⚠️ 기기 id 는 ‘두 번째 열쇠’입니다. 아이디·비밀번호를 아는 사람이라도
 *     등록된 기기가 아니면 들어올 수 없게 하는 것이 목적이고,
 *     비밀번호를 대신하는 인증은 아닙니다.
 */

import { store } from './store.js';

/** 서버 meta 키 — 허용 기기 목록 */
export const DEVICE_META_KEY = 'trustedDevices';
/** 이 브라우저에 남는 기기 id */
export const DEVICE_ID_KEY = 'kec.deviceId';
/** 1회용 기기 등록 코드 유효 시간 (분) */
export const DEVICE_CODE_MINUTES = 10;

let cache = null;

/* ------------------------------------------------------------------ */
/* 기기 id · 기기 이름                                                 */
/* ------------------------------------------------------------------ */

function randomId() {
  try {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  } catch (error) {
    /* 아래로 */
  }
  return `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** 이 브라우저의 영속 기기 id — 없으면 만들어 localStorage 에 남깁니다. */
export function currentDeviceId() {
  try {
    const saved = window.localStorage.getItem(DEVICE_ID_KEY);
    if (saved && /^[A-Za-z0-9._:-]{8,80}$/.test(saved)) return saved;
    const made = randomId();
    window.localStorage.setItem(DEVICE_ID_KEY, made);
    return made;
  } catch (error) {
    // 시크릿 모드 등 저장할 수 없을 때 — 이번 화면에서만 쓰는 임시 id
    if (!currentDeviceId._temp) currentDeviceId._temp = randomId();
    return currentDeviceId._temp;
  }
}

/** 사용자 에이전트 → { os, browser, name } (예: iPhone · Safari) */
export function describeDevice(ua = '') {
  const text = String(ua || (typeof navigator !== 'undefined' ? navigator.userAgent : '') || '');
  let os = '기기';
  if (/iPhone/i.test(text)) os = 'iPhone';
  else if (/iPad/i.test(text)) os = 'iPad';
  else if (/Android/i.test(text)) os = 'Android';
  else if (/Windows/i.test(text)) os = 'Windows PC';
  else if (/Macintosh|Mac OS X/i.test(text)) os = 'Mac';
  else if (/CrOS/i.test(text)) os = 'Chromebook';
  else if (/Linux/i.test(text)) os = 'Linux PC';

  let browser = '브라우저';
  if (/SamsungBrowser/i.test(text)) browser = '삼성 인터넷';
  else if (/Edg\//i.test(text)) browser = 'Edge';
  else if (/OPR\//i.test(text)) browser = 'Opera';
  else if (/Whale/i.test(text)) browser = '웨일';
  else if (/FxiOS|Firefox/i.test(text)) browser = 'Firefox';
  else if (/CriOS|Chrome/i.test(text)) browser = 'Chrome';
  else if (/Safari/i.test(text)) browser = 'Safari';

  return { os, browser, name: `${os} · ${browser}` };
}

/* ------------------------------------------------------------------ */
/* 읽기 · 쓰기                                                         */
/* ------------------------------------------------------------------ */

function blankDevices() {
  return { version: 1, devices: [], pending: [], codes: [], updatedAt: '', updatedBy: '' };
}

function cleanText(value, max = 60) {
  return String(value == null ? '' : value).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max);
}

/** 저장된 값을 화면이 믿을 수 있는 모양으로 정리합니다. */
export function normalizeTrustedDevices(input) {
  const source = input && typeof input === 'object' ? input : {};
  const devices = (Array.isArray(source.devices) ? source.devices : [])
    .map((row) => ({
      id: cleanText(row && row.id, 80),
      name: cleanText(row && row.name, 60) || '기기',
      os: cleanText(row && row.os, 24),
      browser: cleanText(row && row.browser, 24),
      alias: cleanText(row && row.alias, 30),
      addedAt: cleanText(row && row.addedAt, 40),
      addedBy: cleanText(row && row.addedBy, 30),
      lastSeenAt: cleanText(row && row.lastSeenAt, 40),
    }))
    .filter((row) => row.id);
  const pending = (Array.isArray(source.pending) ? source.pending : [])
    .map((row) => ({
      id: cleanText(row && row.id, 80),
      name: cleanText(row && row.name, 60) || '기기',
      os: cleanText(row && row.os, 24),
      browser: cleanText(row && row.browser, 24),
      requestedAt: cleanText(row && row.requestedAt, 40),
      attempts: Math.max(1, Math.round(Number(row && row.attempts) || 1)),
    }))
    .filter((row) => row.id && !devices.some((device) => device.id === row.id))
    .slice(-6);
  const now = Date.now();
  const codes = (Array.isArray(source.codes) ? source.codes : [])
    .map((row) => ({
      code: cleanText(row && row.code, 12),
      expiresAt: cleanText(row && row.expiresAt, 40),
      createdBy: cleanText(row && row.createdBy, 30),
      usedAt: cleanText(row && row.usedAt, 40),
    }))
    .filter((row) => /^\d{6}$/.test(row.code) && Date.parse(row.expiresAt || '') > now - 60 * 1000)
    .slice(-10);
  return {
    version: 1,
    devices,
    pending,
    codes,
    updatedAt: cleanText(source.updatedAt, 40),
    updatedBy: cleanText(source.updatedBy, 30),
  };
}

function serverClient() {
  const remote = store && store.remote;
  if (!remote || !remote.client) return null;
  const auth = store.auth;
  if (auth && typeof auth.hasSession === 'function' && !auth.hasSession()) return null;
  return remote.client;
}

/** 서버의 허용 기기 목록 — 로그인(JWT)이 없거나 연결 실패면 null. */
export async function fetchTrustedDevicesFromServer() {
  const client = serverClient();
  if (!client) return null;
  try {
    const row = typeof client.getItem === 'function'
      ? await client.getItem('meta', DEVICE_META_KEY)
      : null;
    if (!row) return null;
    return normalizeTrustedDevices(row.data && row.data.value);
  } catch (error) {
    console.warn('[device-lock] 서버 기기 목록을 읽지 못했습니다', error);
    return null;
  }
}

/** 기기에 남은 사본 (서버에 닿지 않을 때 씁니다) */
export async function readTrustedDevicesLocal() {
  try {
    const value = await store.getSetting(DEVICE_META_KEY, null);
    return value ? normalizeTrustedDevices(value) : null;
  } catch (error) {
    return null;
  }
}

/**
 * 지금 목록 — 서버가 우선, 닿지 않으면 기기 사본.
 * 없으면 null (아직 한 번도 등록 전).
 */
export async function loadTrustedDevices({ refresh = false } = {}) {
  if (cache && !refresh) return cache;
  const saved = await readTrustedDevicesLocal();
  const remote = await fetchTrustedDevicesFromServer();
  if (remote) {
    cache = remote;
    await writeLocal(remote);
    return cache;
  }
  cache = saved || null;
  return cache;
}

export function cachedTrustedDevices() {
  return cache;
}

async function writeLocal(value) {
  try {
    const adapter = store.rawAdapter || store.adapter;
    if (adapter && typeof adapter.put === 'function') {
      await adapter.put('meta', { key: DEVICE_META_KEY, value });
    }
  } catch (error) {
    /* 기기 사본을 못 남겨도 서버값으로 계속 씁니다 */
  }
}

/**
 * 목록 저장 — 서버(meta)에 먼저 쓰고, 기기 사본도 맞춥니다.
 * 실패하면 false (화면이 “서버에 저장하지 못했습니다”로 안내합니다).
 */
export async function saveTrustedDevices(value, { updatedBy = '대표' } = {}) {
  const next = normalizeTrustedDevices({
    ...value,
    updatedAt: new Date().toISOString(),
    updatedBy,
  });
  const client = serverClient();
  if (client) {
    await client.upsertItems([
      { collection: 'meta', id: DEVICE_META_KEY, data: { key: DEVICE_META_KEY, value: next } },
    ]);
  }
  cache = next;
  await writeLocal(next);
  return next;
}

/* ------------------------------------------------------------------ */
/* 인증 직후 검사                                                      */
/* ------------------------------------------------------------------ */

function codeStillValid(row) {
  if (!row || !row.code || row.usedAt) return false;
  return Date.parse(row.expiresAt || '') > Date.now();
}

function addDevice(list, info, { id, addedBy, alias = '' }) {
  if (list.devices.some((device) => device.id === id)) return list;
  list.devices.push({
    id,
    name: info.name,
    os: info.os,
    browser: info.browser,
    alias,
    addedAt: new Date().toISOString(),
    addedBy,
    lastSeenAt: new Date().toISOString(),
  });
  return list;
}

/** 같은 기기가 대기 목록에 있으면 새로 넣지 않고 시도 횟수만 올립니다. */
function addPending(list, info, id) {
  const found = list.pending.find((row) => row.id === id);
  if (found) {
    found.attempts = Math.min(99, (Number(found.attempts) || 1) + 1);
    found.requestedAt = new Date().toISOString();
  } else {
    list.pending.push({
      id,
      name: info.name,
      os: info.os,
      browser: info.browser,
      requestedAt: new Date().toISOString(),
      attempts: 1,
    });
  }
  list.pending = list.pending.slice(-6);
  return list;
}

export const DEVICE_BLOCK_MESSAGE =
  '미등록 기기입니다. 등록된 대표 폰·PC에서만 접속할 수 있습니다.';

/**
 * 대표 로그인 직후 — 이 기기가 허용 목록에 있는지 봅니다.
 *  · 목록이 없거나 0개 → 이 기기를 첫 기기로 등록
 *  · 목록에 있음 → 통과 (마지막 접속 시각 갱신)
 *  · 1회용 코드가 맞으면 → 이 기기를 등록하고 통과
 *  · 그 밖 → 대기 기기로 올리고 차단 (호출한 쪽이 세션을 끝냅니다)
 *
 * @returns {Promise<{ok:boolean, first?:boolean, viaCode?:boolean, pending?:boolean, message?:string}>}
 */
export async function verifyDeviceForCeo({ deviceCode = '' } = {}) {
  const id = currentDeviceId();
  const info = describeDevice();
  let list = await fetchTrustedDevicesFromServer();
  const fromServer = !!list;
  if (!list) list = (await readTrustedDevicesLocal()) || blankDevices();

  // 서버에도 기기에도 목록이 없으면 — 첫 기기 등록
  if (!list.devices.length) {
    const next = addDevice(normalizeTrustedDevices(list), info, { id, addedBy: '첫 기기 (대표 인증)' });
    const saved = await saveTrustedDevices(next, { updatedBy: '대표 로그인' });
    return { ok: true, first: true, devices: saved.devices.length };
  }

  const mine = list.devices.find((device) => device.id === id);
  if (mine) {
    mine.lastSeenAt = new Date().toISOString();
    // 통과 표시 갱신은 조용히 — 실패해도 로그인을 막지 않습니다.
    saveTrustedDevices(list, { updatedBy: '대표 로그인' }).catch(() => null);
    return { ok: true, devices: list.devices.length };
  }

  // 1회용 기기 등록 코드
  const typed = String(deviceCode || '').replace(/\D/g, '').slice(0, 6);
  if (typed) {
    const code = list.codes.find((row) => row.code === typed && codeStillValid(row));
    if (code) {
      code.usedAt = new Date().toISOString();
      const next = addDevice(normalizeTrustedDevices(list), info, { id, addedBy: `등록 코드 (${code.createdBy || '대표'})` });
      next.codes = next.codes.map((row) => (row.code === typed ? { ...row, usedAt: code.usedAt } : row));
      await saveTrustedDevices(next, { updatedBy: '기기 등록 코드' });
      return { ok: true, viaCode: true, devices: next.devices.length };
    }
    // 코드가 틀렸어도 대기 목록에는 올려 둡니다(등록된 기기에서 승인 가능).
    if (fromServer || list.devices.length) {
      const next = addPending(normalizeTrustedDevices(list), info, id);
      await saveTrustedDevices(next, { updatedBy: '미등록 기기 시도' }).catch(() => null);
    }
    return {
      ok: false,
      pending: true,
      message: `${DEVICE_BLOCK_MESSAGE} 기기 등록 코드가 맞지 않거나 시간이 지났습니다. 등록된 기기에서 새 코드를 받아 주세요.`,
    };
  }

  if (fromServer || list.devices.length) {
    const next = addPending(normalizeTrustedDevices(list), info, id);
    await saveTrustedDevices(next, { updatedBy: '미등록 기기 시도' }).catch(() => null);
  }
  return {
    ok: false,
    pending: true,
    message: `${DEVICE_BLOCK_MESSAGE} 등록된 기기에서 [기기 잠금] → 승인하거나 1회용 등록 코드를 받아 다시 시도해 주세요.`,
  };
}

/**
 * 앱을 다시 열었을 때 — 이미 로그인된 대표 세션이라도
 * 그 기기가 목록에서 빠졌으면 세션을 끝냅니다.
 */
export async function enforceDeviceLock() {
  const id = currentDeviceId();
  const info = describeDevice();
  let list = await fetchTrustedDevicesFromServer();
  if (!list) list = await readTrustedDevicesLocal();
  // 목록을 전혀 읽지 못하면(오프라인 첫 실행 등) 화면을 막지 않습니다 — 다음 확인에서 다시 봅니다.
  if (!list) return { ok: true, unknown: true };
  if (!list.devices.length) {
    // 아직 등록 전 — 지금 로그인된 이 기기를 첫 기기로 남깁니다.
    const next = addDevice(normalizeTrustedDevices(list), info, { id, addedBy: '첫 기기 (대표 인증)' });
    await saveTrustedDevices(next, { updatedBy: '대표 로그인' }).catch(() => null);
    return { ok: true, first: true };
  }
  const mine = list.devices.find((device) => device.id === id);
  if (!mine) return { ok: false, message: DEVICE_BLOCK_MESSAGE };
  mine.lastSeenAt = new Date().toISOString();
  cache = list;
  writeLocal(list).catch(() => null);
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* 등록된 기기에서 하는 일                                             */
/* ------------------------------------------------------------------ */

/** 1회용 기기 등록 코드 발급 — 6자리, 10분. */
export async function issueDeviceCode({ actor = '대표' } = {}) {
  const list = normalizeTrustedDevices((await loadTrustedDevices({ refresh: true })) || blankDevices());
  const code = String(Math.floor(100000 + Math.random() * 900000));
  list.codes = [
    ...list.codes.filter((row) => !row.usedAt),
    { code, expiresAt: new Date(Date.now() + DEVICE_CODE_MINUTES * 60 * 1000).toISOString(), createdBy: actor, usedAt: '' },
  ].slice(-10);
  const saved = await saveTrustedDevices(list, { updatedBy: actor });
  return { code, expiresAt: saved.codes[saved.codes.length - 1].expiresAt };
}

/** 대기 기기 승인 → 등록 목록에 넣습니다. */
export async function approvePendingDevice(pendingId, { actor = '대표', alias = '' } = {}) {
  const list = normalizeTrustedDevices((await loadTrustedDevices({ refresh: true })) || blankDevices());
  const row = list.pending.find((item) => item.id === pendingId);
  if (!row) throw new Error('대기 목록에 없는 기기입니다. 새로고침 후 다시 시도해 주세요.');
  list.pending = list.pending.filter((item) => item.id !== pendingId);
  addDevice(list, { name: row.name, os: row.os, browser: row.browser }, { id: row.id, addedBy: `${actor} 승인`, alias });
  return saveTrustedDevices(list, { updatedBy: actor });
}

export async function rejectPendingDevice(pendingId, { actor = '대표' } = {}) {
  const list = normalizeTrustedDevices((await loadTrustedDevices({ refresh: true })) || blankDevices());
  list.pending = list.pending.filter((item) => item.id !== pendingId);
  return saveTrustedDevices(list, { updatedBy: actor });
}

/** 별칭 고치기 (예: ‘내 폰’, ‘사무실 PC’) */
export async function renameDevice(deviceId, alias, { actor = '대표' } = {}) {
  const list = normalizeTrustedDevices((await loadTrustedDevices({ refresh: true })) || blankDevices());
  const row = list.devices.find((item) => item.id === deviceId);
  if (!row) throw new Error('등록된 기기를 찾지 못했습니다.');
  row.alias = cleanText(alias, 30);
  return saveTrustedDevices(list, { updatedBy: actor });
}

/** 기기 해제 — 마지막 한 대는 해제할 수 없습니다(다음 로그인에서 아무 기기나 첫 기기가 되지 않게). */
export async function removeTrustedDevice(deviceId, { actor = '대표' } = {}) {
  const list = normalizeTrustedDevices((await loadTrustedDevices({ refresh: true })) || blankDevices());
  if (list.devices.length <= 1) {
    throw new Error('마지막 남은 기기는 해제할 수 없습니다. 새 기기를 먼저 등록한 뒤 해제해 주세요.');
  }
  list.devices = list.devices.filter((item) => item.id !== deviceId);
  return saveTrustedDevices(list, { updatedBy: actor });
}

/** 화면 표시 이름 — 별칭이 있으면 별칭(기기명) */
export function deviceLabel(row) {
  if (!row) return '';
  const alias = String(row.alias || '').trim();
  const name = String(row.name || '기기');
  return alias ? `${alias} (${name})` : name;
}

/** 남은 시간을 '9분' 처럼 */
export function minutesLeft(iso) {
  const left = Date.parse(iso || '') - Date.now();
  if (!Number.isFinite(left) || left <= 0) return 0;
  return Math.ceil(left / 60000);
}
