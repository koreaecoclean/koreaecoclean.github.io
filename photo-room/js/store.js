/**
 * store.js — 사진방 기록 보관소
 *
 *  · 기기(localStorage)에 먼저 저장하고, 사진방 서버(Supabase 전용 RPC)와 맞춥니다.
 *  · 인터넷이 없거나 서버가 잠시 안 되면 '동기화 대기'로 쌓아 두었다가 다시 올립니다.
 *  · 기록은 id 로 구분해 서로 덮어쓰지 않습니다. (익일 일정은 날짜+담당자 한 칸)
 */
import { SUPABASE_URL, SUPABASE_KEY, BUCKET, PHOTO_PREFIX, RPC } from './config.js';

const LS = {
  token: 'pr.token',
  staff: 'pr.staff',
  cache: 'pr.cache',
  outbox: 'pr.outbox',
  auth: 'pr.auth',
};

const readJSON = (key, fallback) => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
};
const writeJSON = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* 저장 공간이 부족해도 화면은 계속 쓸 수 있게 둡니다 */
  }
};

export const state = {
  token: localStorage.getItem(LS.token) || '',
  records: [],
  schedules: [],
  // v2.32.0 — 현장 보고서에서 자동으로 올라온 «개별 사진» (1장 = 1건, 태그 포함)
  photos: [],
  outbox: readJSON(LS.outbox, []),
  status: 'idle', // idle | syncing | offline | locked
  lastSync: '',
  error: '',
};

export function cachedStaffId() {
  return localStorage.getItem(LS.staff) || '';
}
export function rememberStaffId(id) {
  localStorage.setItem(LS.staff, id || '');
}

export function loadCache() {
  const cache = readJSON(LS.cache, null);
  if (cache) {
    state.records = Array.isArray(cache.records) ? cache.records : [];
    state.schedules = Array.isArray(cache.schedules) ? cache.schedules : [];
    state.photos = Array.isArray(cache.photos) ? cache.photos : [];
    state.lastSync = cache.savedAt || '';
  }
}

function saveCache() {
  writeJSON(LS.cache, {
    records: state.records,
    schedules: state.schedules,
    photos: state.photos,
    savedAt: state.lastSync,
  });
}

function saveOutbox() {
  writeJSON(LS.outbox, state.outbox);
}

/* ------------------------------------------------------------------ */
/* 서버 통신                                                          */
/* ------------------------------------------------------------------ */

class RpcError extends Error {
  constructor(message, status, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

async function rpc(name, args) {
  let res;
  try {
    res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
    });
  } catch (err) {
    throw new RpcError('offline', 0, String(err));
  }
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!res.ok) throw new RpcError(String((body && body.message) || res.status), res.status, body);
  return body;
}

export async function enterRoom(code, label) {
  const token = await rpc(RPC.enter, { p_code: String(code || '').trim(), p_label: label || '' });
  if (!token) return false;
  state.token = token;
  localStorage.setItem(LS.token, token);
  return true;
}

export function forgetRoom() {
  state.token = '';
  localStorage.removeItem(LS.token);
}

/* 사진 업로드용 익명 로그인 (Storage 쓰기 권한) */
async function storageToken() {
  const saved = readJSON(LS.auth, null);
  const now = Date.now() / 1000;
  if (saved && saved.access_token && saved.expires_at && saved.expires_at - now > 120) {
    return saved.access_token;
  }
  if (saved && saved.refresh_token) {
    try {
      const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
        method: 'POST',
        headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: saved.refresh_token }),
      });
      if (res.ok) {
        const body = await res.json();
        writeJSON(LS.auth, body);
        return body.access_token;
      }
    } catch {
      /* 아래에서 새로 발급 시도 */
    }
  }
  const res = await fetch(`${SUPABASE_URL}/auth/v1/signup`, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: '{}',
  });
  if (!res.ok) throw new RpcError('사진 저장소 로그인 실패', res.status, await res.text());
  const body = await res.json();
  writeJSON(LS.auth, body);
  return body.access_token;
}

/* ------------------------------------------------------------------ */
/* 업로드 권한(사진방 코드 확인)                                        */
/* ------------------------------------------------------------------ */

let grantedFor = '';

/**
 * v2.31.0 — 익명(사진방) 기기에 Storage 업로드 권한을 받습니다.
 * 서버 함수 kec_grant_upload 는 **사진방 코드로 발급받은 세션 토큰**이 있어야만 통과합니다.
 * (아무 익명 세션이나 버킷에 올리던 구멍을 막은 뒤, 사진방은 이 길로 계속 올립니다.)
 */
async function ensureUploadGrant(authToken) {
  if (!state.token) throw new RpcError('사진방 코드를 먼저 입력해 주세요.', 401, null);
  if (grantedFor === authToken) return true;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${RPC.grantUpload}`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${authToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ p_token: state.token }),
  });
  const text = await res.text();
  if (!res.ok) throw new RpcError('사진 업로드 권한을 받지 못했습니다. 사진방 코드를 다시 확인해 주세요.', res.status, text);
  let ok = false;
  try {
    ok = text ? JSON.parse(text) === true : false;
  } catch {
    ok = false;
  }
  if (!ok) throw new RpcError('사진방 코드가 만료되었습니다. 코드를 다시 넣어 주세요.', 401, text);
  grantedFor = authToken;
  return true;
}

export const VIDEO_PREFIX = 'photo-room/videos';

/** 압축한 사진 1장을 사진 저장소에 올리고 공개 주소를 돌려줍니다. */
export async function uploadPhoto(blob, recordId, index) {
  const token = await storageToken();
  // v2.31.0 — 익명 세션은 이제 ‘사진방 코드를 확인한 기기’만 업로드할 수 있습니다.
  await ensureUploadGrant(token);
  const path = `${PHOTO_PREFIX}/${recordId}-${index}.${(blob.type || 'image/jpeg').includes('png') ? 'png' : 'jpg'}`;
  const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}/${path}`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${token}`,
      'Content-Type': blob.type || 'image/jpeg',
      'cache-control': 'max-age=31536000',
    },
    body: blob,
  });
  if (!res.ok) throw new RpcError('사진 업로드 실패', res.status, await res.text());
  return {
    path,
    url: `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${path}`,
  };
}

/* ------------------------------------------------------------------ */
/* 영상 올리기 (v2.33.0)                                                */
/* ------------------------------------------------------------------ */

function putObject(path, blob, type, onProgress) {
  return storageToken()
    .then(async (token) => {
      await ensureUploadGrant(token);
      return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', `${SUPABASE_URL}/storage/v1/object/${BUCKET}/${path}`, true);
        xhr.setRequestHeader('apikey', SUPABASE_KEY);
        xhr.setRequestHeader('Authorization', `Bearer ${token}`);
        xhr.setRequestHeader('Content-Type', type || 'application/octet-stream');
        xhr.setRequestHeader('cache-control', 'max-age=31536000');
        xhr.setRequestHeader('x-upsert', 'true');
        xhr.upload.onprogress = (e) => {
          if (onProgress && e.lengthComputable) onProgress(e.loaded / e.total);
        };
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) resolve(true);
          else reject(new RpcError(`영상 저장 실패 (${xhr.status})`, xhr.status, xhr.responseText));
        };
        xhr.onerror = () => reject(new RpcError('영상 저장 실패 — 연결을 확인해 주세요.', 0, null));
        xhr.send(blob);
      });
    });
}

/**
 * 영상 1개를 사진방 저장소에 올립니다.
 *  ① 영상 파일  ② 썸네일 사진  ③ 기록(사진방 서버) 순서.
 */
export async function uploadVideo({ file, poster, dur, id, siteName, staff, onProgress }) {
  const ext = (/\.[a-z0-9]{2,4}$/i.exec(file.name || '') || ['.mp4'])[0].toLowerCase();
  const okExt = ['.mp4', '.mov', '.m4v', '.webm', '.3gp'].includes(ext) ? ext : '.mp4';
  const path = `${PHOTO_PREFIX}/vid-${id}${okExt}`;
  const posterPath = `${PHOTO_PREFIX}/vid-${id}.jpg`;
  await putObject(path, file, file.type || 'video/mp4', (p) => onProgress && onProgress(p * 0.96));
  let posterUrl = '';
  if (poster) {
    try {
      await putObject(posterPath, poster, 'image/jpeg', (p) => onProgress && onProgress(0.96 + p * 0.04));
      posterUrl = `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${posterPath}`;
    } catch {
      posterUrl = '';
    }
  }
  return {
    path,
    url: `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${path}`,
    poster: posterUrl,
    posterPath: poster ? posterPath : '',
  };
}

/** 영상 기록 한 건 저장 — 사진방 서버의 기존 ‘사진’ 칸을 media:'video'로 구분해 씁니다. */
export function saveVideo({ id, up, dur, size, name, siteName, staff }) {
  return saveRow('photo', id, {
    media: 'video',
    url: up.url,
    path: up.path,
    poster: up.poster,
    posterPath: up.posterPath,
    dur: Math.round(Number(dur || 0) * 10) / 10,
    size: Number(size || 0),
    name: name || '현장 영상',
    siteName: siteName || '',
    staff: staff || '',
    createdAt: new Date().toISOString(),
  });
}

export async function deleteVideo(row) {
  const d = (row && row.data) || {};
  const token = state.token;
  try {
    const auth = await storageToken();
    await ensureUploadGrant(auth);
    for (const p of [d.path, d.posterPath].filter(Boolean)) {
      await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}/${p}`, {
        method: 'DELETE',
        headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${auth}` },
      });
    }
  } catch {
    /* 저장소에서 못 지워도 기록은 지웁니다 */
  }
  return deleteRow('photo', row.id);
}

/* ------------------------------------------------------------------ */
/* 병합 · 저장                                                        */
/* ------------------------------------------------------------------ */

function upsertInto(list, row) {
  const i = list.findIndex((x) => x.id === row.id);
  if (i === -1) {
    list.push(row);
  } else if (!list[i].updatedAt || !row.updatedAt || Date.parse(row.updatedAt) >= Date.parse(list[i].updatedAt)) {
    list[i] = row;
  }
}

function mergeRemote(remoteRows) {
  for (const row of remoteRows || []) {
    const target = row.kind === 'schedule' ? state.schedules : row.kind === 'photo' ? state.photos : state.records;
    upsertInto(target, { id: row.id, updatedAt: row.updatedAt, data: row.data });
  }
  // 대기열에 있던 것이 서버에 이미 있으면 대기열에서 뺍니다.
  state.outbox = state.outbox.filter(
    (item) => !remoteRows.some((row) => row.kind === item.kind && row.id === item.id)
  );
  saveOutbox();
  saveCache();
}

export async function readRemote() {
  const rows = await rpc(RPC.read, { p_token: state.token, p_days: 180 });
  mergeRemote(rows);
  state.lastSync = new Date().toISOString();
  saveCache();
  return rows.length;
}

export async function flush() {
  if (!state.outbox.length) return true;
  const queue = [...state.outbox];
  for (const item of queue) {
    try {
      await rpc(RPC.put, { p_token: state.token, p_kind: item.kind, p_id: item.id, p_data: item.data });
      state.outbox = state.outbox.filter((x) => !(x.kind === item.kind && x.id === item.id));
      saveOutbox();
    } catch (err) {
      if (err instanceof RpcError && err.status === 403) throw err;
      state.status = 'offline';
      return false;
    }
  }
  return true;
}

export async function sync({ quiet = false } = {}) {
  if (!state.token) {
    state.status = 'locked';
    return false;
  }
  if (!quiet) state.status = 'syncing';
  try {
    await flush();
    await readRemote();
    state.status = state.outbox.length ? 'offline' : 'ok';
    state.error = '';
    return true;
  } catch (err) {
    if (err instanceof RpcError && err.status === 403) {
      state.status = 'locked';
      state.error = '사진방 코드가 만료되었습니다.';
      forgetRoom();
      return false;
    }
    state.status = 'offline';
    state.error = '서버에 연결하지 못했습니다. 기기에 저장해 두었습니다.';
    return false;
  }
}

/**
 * 기록·일정 한 건 저장.
 * kind: 'record' | 'schedule'
 */
export function saveRow(kind, id, data) {
  const row = { id, updatedAt: new Date().toISOString(), data };
  upsertInto(kind === 'schedule' ? state.schedules : kind === 'photo' ? state.photos : state.records, row);
  state.outbox = state.outbox.filter((x) => !(x.kind === kind && x.id === id));
  state.outbox.push({ kind, id, data });
  saveOutbox();
  saveCache();
  flush()
    .then(() => {
      state.status = state.outbox.length ? 'offline' : 'ok';
    })
    .catch(() => {
      state.status = 'offline';
    });
  return row;
}

export async function deleteRow(kind, id) {
  const list = kind === 'schedule' ? state.schedules : kind === 'photo' ? state.photos : state.records;
  const i = list.findIndex((x) => x.id === id);
  if (i !== -1) list.splice(i, 1);
  saveCache();
  try {
    await rpc(RPC.remove, { p_token: state.token, p_kind: kind, p_id: id });
    return true;
  } catch {
    return false;
  }
}

/* 조회 도우미 */
/** v2.33.0 — 현장 영상(개별) — 최신 순. */
export const videosNewest = () =>
  photosNewest().filter((row) => (row.data || {}).media === 'video');

/** v2.32.0 — 보고서 사진(개별) — 최신 순. */
export const photosNewest = () =>
  [...state.photos].sort((a, b) => Date.parse(b.data?.createdAt || b.updatedAt) - Date.parse(a.data?.createdAt || a.updatedAt));

/** 사진 한 장의 «사용됨/미사용» 표시를 바꿉니다. */
export function markPhotoUsed(id, used) {
  const row = state.photos.find((x) => x.id === id);
  if (!row) return null;
  const data = { ...(row.data || {}), used: !!used, usedAt: used ? new Date().toISOString() : '' };
  return saveRow('photo', id, data);
}

export const recordsNewest = () =>
  [...state.records].sort((a, b) => Date.parse(b.data?.at || b.updatedAt) - Date.parse(a.data?.at || a.updatedAt));

export const scheduleOf = (dateKey, staffId) =>
  state.schedules.find((row) => row.id === `${dateKey}__${staffId}`) || null;

export const schedulesOfDate = (dateKey) =>
  state.schedules.filter((row) => row.id.startsWith(`${dateKey}__`));

export { LS };
