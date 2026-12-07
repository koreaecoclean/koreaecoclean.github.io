/**
 * supabase-client.js — 무료 Supabase 프로젝트와 앱 데이터를 잇는 계층 (v2.5.0)
 *
 *  · SupabaseClient : REST(ecoclean_items) + Storage(ecoclean-files) 호출
 *  · SupabaseSync   : 로컬(IndexedDB) 저장소와 서버를 잇는 다중 기기 동기화
 *
 * 동기화 방식
 *   1) 앱을 열 때 서버의 모든 레코드를 받아 옵니다(hydrate).
 *      - 서버가 비어 있으면 이 기기의 데이터를 그대로 올립니다(최초 1회 시드).
 *      - 서버에 데이터가 있으면 서버를 기준으로 기기 캐시를 맞춥니다.
 *   2) 모든 쓰기(저장·삭제)는 기기에 먼저 반영하고 곧바로 서버에 올립니다(upsert/delete).
 *   3) 5초마다 바뀐 레코드만 받아 옵니다(다른 기기의 서명·보고가 바로 반영).
 *      1분에 한 번은 전체를 비교해 다른 기기에서 지운 레코드도 정리합니다.
 *
 * collection 이름은 서버 테이블의 한 컬럼입니다(앱 안의 저장 이름 ↔ 서버 이름).
 *   sites · reports · inquiries · accounts · quotes · contracts · staffContracts
 *   · supplyCatalog · supplyOrders · meta
 *   roomCodes → inviteCodes, grants → leaderCodes, staffChecks → attitudeLogs
 *
 * 기기마다 달라야 하는 값(로그인 세션)은 서버로 올리지도 받지도 않습니다.
 * (그러지 않으면 한 폰에서 대표로 로그인한 세션이 모든 폰으로 복사됩니다.)
 *
 * ⚠️ 이 앱은 Supabase Auth 세션이 아니라 앱 자체 인증(전화번호 · 1회용 초대코드)을
 *    쓰므로 publishable(anon) 키로 통신합니다. 키는 공개되어도 되는 등급이지만,
 *    테이블 정책이 넓게 열려 있으니 운영 확장 시 Supabase Auth + 좁은 RLS 로
 *    옮기세요(supabase-schema.sql 주석 참고).
 */

/* ------------------------------------------------------------------ */
/* 설정                                                                */
/* ------------------------------------------------------------------ */

export const SUPABASE_URL = 'https://magwvjtnxlewumojlpwz.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_NlQSfz427AKLAqj67s6YVw_4u3FHa3H';

/** 공유 저장 테이블과 파일 버킷 이름. */
export const SUPABASE_TABLE = 'ecoclean_items';
/** 읽기 전용 마스킹 뷰 — 역할별로 금액·비밀번호가 지워진 데이터가 내려옵니다. */
export const SUPABASE_VIEW = 'ecoclean_items_read';
export const SUPABASE_BUCKET = 'ecoclean-files';
/** v2.31.0 — 직원 개인 서류 보관함. **비공개 버킷**이며 주소는 서명 URL(짧은 만료)로만 엽니다. */
export const SUPABASE_DOCS_BUCKET = 'ecoclean-docs';
export const SUPABASE_DOCS_TABLE = 'staff_documents';

/** Supabase Auth 세션(이 기기에만) · 로그인 이메일 규칙 (v2.16.0) */
export const AUTH_STORAGE_KEY = 'kec:auth';
export const MEMBER_EMAIL_DOMAIN = 'members.koreaecoclean.app';

/** 전화번호 → 로그인 이메일. (앱 화면은 그대로 전화번호만 받습니다.) */
export function emailForPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits ? `${digits}@${MEMBER_EMAIL_DOMAIN}` : '';
}

/** 앱 저장 이름 → 서버 collection 이름. */
export const COLLECTION_OF = Object.freeze({
  sites: 'sites',
  reports: 'reports',
  inquiries: 'inquiries',
  accounts: 'accounts',
  roomCodes: 'inviteCodes',
  grants: 'leaderCodes',
  quotes: 'quotes',
  contracts: 'contracts',
  staffContracts: 'staffContracts',
  staffChecks: 'attitudeLogs',
  supplyCatalog: 'supplyCatalog',
  supplyOrders: 'supplyOrders',
  meta: 'meta',
});

/** 서버와 맞추는 앱 컬렉션 목록. (사진 원본은 Storage 에 올리고 기기에 캐시합니다.) */
export const SYNC_TABLES = Object.keys(COLLECTION_OF);

/**
 * 기기마다 달라야 하는 값 — 서버로 올리지도, 받지도 않습니다.
 * 로그인 세션이 서버를 타면 다른 폰이 대표 계정으로 열리므로 반드시 막습니다.
 * v2.26.0 — 보내지 못한 쓰기 대기열(syncQueue) · 마지막 서버 기준(serverSnapshot)도 기기 값입니다.
 */
export const DEVICE_LOCAL_KEYS = Object.freeze({ meta: ['session', 'syncQueue', 'serverSnapshot', 'syncDenied'] });

/**
 * v2.26.0 — 동기화(전체 비교) 때 지우지 않고 남기는 meta 키.
 * 삭제 장부는 ‘이 기기에서 지운 기록’이므로, 서버에 아직 못 올렸더라도
 * 전체 동기화 한 번에 사라지면 안 됩니다(그러면 지운 업체가 다시 살아납니다).
 */
export const KEPT_LOCAL_META_KEYS = Object.freeze([
  'deletedSites',
  'deletedSiteCodes',
  'deletedAccounts',
  'deletedStaffContracts',
]);

/** 보내지 못한 쓰기 대기열을 담아 두는 meta 키(기기 전용). */
export const QUEUE_META_KEY = 'syncQueue';

export function isDeviceLocal(table, key) {
  const list = DEVICE_LOCAL_KEYS[table];
  if (!list) return false;
  return list.includes(String(key));
}

const TABLE_OF_COLLECTION = Object.freeze(
  Object.entries(COLLECTION_OF).reduce((map, [table, collection]) => {
    map[collection] = table;
    return map;
  }, {}),
);

export function remoteCollection(table) {
  return COLLECTION_OF[table] || '';
}

export function localTable(collection) {
  return TABLE_OF_COLLECTION[collection] || '';
}

export function isSupabaseConfigured() {
  return /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(SUPABASE_URL) && String(SUPABASE_KEY).length > 20;
}

/** 동기화를 끄는 스위치 — `?sync=off`, localStorage 'kec:sync' = 'off'. */
export function syncPreference() {
  try {
    if (typeof location !== 'undefined' && location.search) {
      const value = new URLSearchParams(location.search).get('sync');
      if (value === 'off' || value === 'on') return value;
    }
  } catch (error) {
    /* ignore */
  }
  try {
    const value = window.localStorage.getItem('kec:sync');
    if (value === 'off' || value === 'on') return value;
  } catch (error) {
    /* ignore */
  }
  return '';
}

/**
 * 이 화면에서 서버 동기화를 켤지 판단합니다.
 * 로컬 개발·자동 테스트(127.0.0.1 · localhost · file:)에서는 꺼 두어
 * 테스트가 운영 데이터베이스를 건드리지 않게 합니다.
 */
export function shouldSync() {
  if (!isSupabaseConfigured()) return false;
  const pref = syncPreference();
  if (pref === 'off') return false;
  if (pref === 'on') return true;
  if (typeof location === 'undefined') return false;
  if (location.protocol === 'file:') return false;
  const host = String(location.hostname || '');
  if (!host) return false;
  if (/^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|::1)$/i.test(host)) return false;
  return true;
}

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */

export class SupabaseError extends Error {
  constructor(message, status, detail) {
    super(message);
    this.name = 'SupabaseError';
    this.status = status;
    this.detail = detail || '';
  }
}

/* ------------------------------------------------------------------ */
/* Supabase Auth (v2.16.0)                                             */
/*   화면은 그대로 '전화번호 + 비밀번호'를 받고, 여기서 이메일 규칙으로     */
/*   바꿔 GoTrue 에 로그인합니다. 세션은 이 기기에만 저장합니다.           */
/* ------------------------------------------------------------------ */

export class SupabaseAuth {
  constructor({ url = SUPABASE_URL, key = SUPABASE_KEY } = {}) {
    this.url = String(url).replace(/\/+$/, '');
    this.key = key;
    this.session = null;
    this._signingIn = null;
    this._restore();
  }

  _restore() {
    try {
      const raw = window.localStorage.getItem(AUTH_STORAGE_KEY);
      const saved = raw ? JSON.parse(raw) : null;
      if (saved && saved.access_token) this.session = saved;
    } catch (error) {
      this.session = null;
    }
  }

  _save(session) {
    this.session = session;
    try {
      if (session) window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(session));
      else window.localStorage.removeItem(AUTH_STORAGE_KEY);
    } catch (error) {
      /* 저장할 수 없으면 이번 화면에서만 유지 */
    }
  }

  hasSession() {
    return !!(this.session && this.session.access_token);
  }

  isAnonymous() {
    return !!(this.session && this.session.is_anonymous);
  }

  email() {
    return (this.session && this.session.email) || '';
  }

  async _post(path, body, { token = '' } = {}) {
    const headers = { apikey: this.key, 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(`${this.url}${path}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body || {}),
    });
    const text = await response.text().catch(() => '');
    let payload = null;
    try {
      payload = text ? JSON.parse(text) : null;
    } catch (error) {
      payload = null;
    }
    if (!response.ok) {
      const message =
        (payload && (payload.msg || payload.error_description || payload.message || payload.error)) ||
        `로그인 실패 (${response.status})`;
      throw new SupabaseError(String(message), response.status, text.slice(0, 300));
    }
    return payload || {};
  }

  _adopt(payload) {
    const expiresIn = Number(payload.expires_in || 3600);
    const session = {
      access_token: payload.access_token,
      refresh_token: payload.refresh_token || '',
      expires_at: Date.now() + Math.max(60, expiresIn - 120) * 1000,
      email: (payload.user && payload.user.email) || '',
      user_id: (payload.user && payload.user.id) || '',
      is_anonymous: !!(payload.user && payload.user.is_anonymous),
    };
    this._save(session);
    return session;
  }

  /** 이메일 + 비밀번호 로그인 (직원 · 대표) */
  async signIn(email, password) {
    const payload = await this._post('/auth/v1/token?grant_type=password', { email, password });
    return this._adopt(payload);
  }

  /** 익명 세션 — 고객 방 · 초대 입장용(비밀번호 없이 1회용 코드로 입장) */
  async signInAnonymously() {
    if (this._signingIn) return this._signingIn;
    this._signingIn = this._post('/auth/v1/signup', { data: {}, gotrue_meta_security: {} })
      .then((payload) => this._adopt(payload))
      .finally(() => {
        this._signingIn = null;
      });
    return this._signingIn;
  }

  async refresh() {
    if (!this.session || !this.session.refresh_token) return false;
    // v2.25.0 (#5560) — 여러 요청이 동시에 갱신하면 Supabase 가 한쪽을 400 으로 돌려주고
    //  그 순간 세션이 지워져 자동 로그인이 끊겼습니다. 한 번만 갱신하고 나머지는 그 결과를 기다립니다.
    if (this._refreshing) return this._refreshing;
    this._refreshing = (async () => {
      const usedToken = this.session && this.session.refresh_token;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          const payload = await this._post('/auth/v1/token?grant_type=refresh_token', {
            refresh_token: usedToken,
          });
          this._adopt(payload);
          this.lastRefreshAt = Date.now();
          return true;
        } catch (error) {
          if (!error || error.status !== 400) return false;
          // 다른 탭·다른 화면이 먼저 갱신해 토큰이 바뀌었을 수 있습니다 — 저장소를 다시 읽어 봅니다.
          const before = this.session && this.session.refresh_token;
          this._restore();
          if (this.session && this.session.refresh_token && this.session.refresh_token !== before) return true;
          if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 1200));
        }
      }
      // 두 번 다 거절되면 그때만 이 기기 토큰을 지웁니다(앱 세션은 auth.js 가 지키고 있습니다).
      this._save(null);
      return false;
    })().finally(() => {
      this._refreshing = null;
    });
    return this._refreshing;
  }

  /** v2.25.0 (#5560) — 만료가 가까우면 미리 갱신합니다(앱을 켜 둔 동안 자동 갱신). */
  async ensureFresh({ marginMs = 120000 } = {}) {
    if (!this.session) return false;
    if (Date.now() < Number(this.session.expires_at || 0) - marginMs) return true;
    return this.refresh();
  }

  /** 지금 쓸 수 있는 access token (만료 임박이면 먼저 갱신) */
  async accessToken() {
    if (!this.session) return '';
    if (Date.now() > Number(this.session.expires_at || 0) - 60000) {
      const ok = await this.refresh();
      if (!ok) return '';
    }
    return this.session ? this.session.access_token : '';
  }

  async signOut() {
    const token = this.session && this.session.access_token;
    this._save(null);
    if (!token) return true;
    try {
      await this._post('/auth/v1/logout', {}, { token });
    } catch (error) {
      /* 서버 세션이 이미 끝났어도 이 기기 세션은 지웠습니다. */
    }
    return true;
  }
}

export function rowKey(value) {
  if (!value || typeof value !== 'object') return '';
  const key = value.id !== undefined && value.id !== null && value.id !== '' ? value.id : value.key;
  return key === undefined || key === null ? '' : String(key);
}

/** 'data:image/jpeg;base64,…' → Blob (실패하면 null). */
export function dataUrlToBlob(dataUrl) {
  const text = String(dataUrl || '');
  const match = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(text);
  if (!match) return null;
  const type = match[1] || 'application/octet-stream';
  try {
    if (match[2]) {
      const binary = atob(match[3]);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      return new Blob([bytes], { type });
    }
    return new Blob([decodeURIComponent(match[3])], { type });
  } catch (error) {
    return null;
  }
}

function extensionFor(type) {
  if (/png/i.test(type)) return 'png';
  if (/webp/i.test(type)) return 'webp';
  if (/pdf/i.test(type)) return 'pdf';
  if (/jpe?g/i.test(type)) return 'jpg';
  return 'bin';
}

function randomTag() {
  return Math.random().toString(36).slice(2, 8);
}

function maxUpdatedAt(rows, fallback = '') {
  let latest = fallback;
  for (const row of rows) {
    const value = row && row.updated_at ? String(row.updated_at) : '';
    if (value && value > latest) latest = value;
  }
  return latest;
}

function chunk(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/* ------------------------------------------------------------------ */
/* REST · Storage 클라이언트                                            */
/* ------------------------------------------------------------------ */

export class SupabaseClient {
  constructor({
    url = SUPABASE_URL,
    key = SUPABASE_KEY,
    table = SUPABASE_TABLE,
    view = SUPABASE_VIEW,
    bucket = SUPABASE_BUCKET,
    timeout = 12000,
    auth = null,
  } = {}) {
    this.url = String(url).replace(/\/+$/, '');
    this.key = key;
    this.table = table;
    this.view = view;
    this.bucket = bucket;
    this.timeout = timeout;
    this.auth = auth;
  }

  setAuth(auth) {
    this.auth = auth;
    return this;
  }

  setToken(token) {
    this.token = String(token || '');
    return this;
  }

  /**
   * 서버에 보낼 헤더 — 로그인했으면 그 사람의 JWT, 아니면 publishable 키(anon).
   * anon 으로는 테이블을 하나도 읽지 못합니다(v2.16.0 RLS).
   */
  async headers(extra = {}) {
    let token = this.token;
    if (!token && this.auth) token = await this.auth.accessToken();
    return {
      apikey: this.key,
      Authorization: `Bearer ${token || this.key}`,
      ...extra,
    };
  }

  async request(path, options = {}, { retry = true, timeout = this.timeout } = {}) {
    if (typeof fetch !== 'function') {
      throw new SupabaseError('이 브라우저에서는 서버 동기화를 쓸 수 없습니다.', 0);
    }
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeout) : null;
    try {
      const headers = await this.headers(options.headers || {});
      const response = await fetch(`${this.url}${path}`, {
        ...options,
        headers,
        signal: controller ? controller.signal : undefined,
      });
      // 세션이 만료되면 한 번만 갱신해 다시 보냅니다.
      if (response.status === 401 && retry && this.auth && this.auth.hasSession()) {
        const refreshed = await this.auth.refresh();
        if (refreshed) return this.request(path, options, { retry: false, timeout });
      }
      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        let message = `Supabase ${response.status}`;
        try {
          const parsed = JSON.parse(detail);
          if (parsed && parsed.message) message = String(parsed.message);
        } catch (error) {
          /* 본문이 JSON 이 아니면 기본 문구 */
        }
        throw new SupabaseError(message, response.status, detail.slice(0, 300));
      }
      return response;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /** security definer 함수 호출 (1회용 코드 검증 · 상담 접수) */
  async rpc(name, params = {}) {
    const response = await this.request(`/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params || {}),
    });
    const text = await response.text();
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch (error) {
      return null;
    }
  }

  /** 모든 레코드(또는 since 이후 바뀐 레코드)를 읽습니다. — 마스킹 뷰에서 읽습니다. */
  async listItems({ since = '' } = {}) {
    const params = new URLSearchParams({
      select: 'collection,id,data,updated_at',
      order: 'updated_at.asc',
    });
    if (since) params.set('updated_at', `gt.${since}`);
    const response = await this.request(`/rest/v1/${this.view}?${params.toString()}`);
    const rows = await response.json();
    return Array.isArray(rows) ? rows : [];
  }

  /**
   * v2.29.0 — 한 레코드만 읽습니다(기기 잠금 목록 meta 'trustedDevices' 확인용).
   *  · 전체 목록을 받지 않아 앱을 열 때마다 45행을 내려받지 않습니다.
   *  · 없으면 null.
   */
  async getItem(collection, id) {
    if (!collection || id === undefined || id === null || id === '') return null;
    const params = new URLSearchParams({
      select: 'collection,id,data,updated_at',
      collection: `eq.${collection}`,
      id: `eq.${id}`,
      limit: '1',
    });
    const response = await this.request(`/rest/v1/${this.view}?${params.toString()}`);
    const rows = await response.json();
    return Array.isArray(rows) && rows[0] ? rows[0] : null;
  }

  /** 여러 레코드를 한 번에 upsert 합니다. rows: [{collection, id, data}] */
  async upsertItems(rows) {
    const clean = (rows || []).filter((row) => row && row.collection && row.id !== undefined && row.id !== null);
    if (!clean.length) return 0;
    let saved = 0;
    for (const group of chunk(clean, 200)) {
      await this.request(`/rest/v1/${this.table}?on_conflict=collection,id`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=minimal',
        },
        body: JSON.stringify(group),
      });
      saved += group.length;
    }
    return saved;
  }

  async deleteItem(collection, id) {
    const params = new URLSearchParams({ collection: `eq.${collection}`, id: `eq.${id}` });
    await this.request(`/rest/v1/${this.table}?${params.toString()}`, { method: 'DELETE' });
  }

  async clearCollection(collection) {
    const params = new URLSearchParams({ collection: `eq.${collection}` });
    await this.request(`/rest/v1/${this.table}?${params.toString()}`, { method: 'DELETE' });
  }

  /**
   * Blob/File 을 Storage(ecoclean-files)에 그대로 올리고 공개 주소를 돌려줍니다.
   *  · 사진 원본(v2.16.4)은 base64 로 바꾸지 않고 파일 그대로 올립니다.
   *  · 큰 파일은 12초 기본 제한에 걸리므로 업로드용 제한 시간을 따로 줍니다.
   *  · limit 을 넘는 파일은 올리지 않고 빈 문자열을 돌려줍니다(무료 저장소 보호).
   */
  async uploadBlob(blob, { folder = 'files', name = '', limit = 25 * 1024 * 1024, timeout = 120000 } = {}) {
    if (!blob || typeof blob.size !== 'number' || !blob.size) return '';
    if (limit && blob.size > limit) return '';
    const type = blob.type || 'application/octet-stream';
    const path = `${folder}/${Date.now().toString(36)}-${randomTag()}-${name || `file.${extensionFor(type)}`}`;
    await this.request(
      `/storage/v1/object/${this.bucket}/${path}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': type,
          // 경로가 매번 고유하므로 upsert(x-upsert)는 쓰지 않습니다.
          // x-upsert 는 기존 객체 조회(SELECT 권한)를 요구해, 목록 조회를 막아 둔 버킷에서 403 이 납니다.
          'cache-control': '31536000',
        },
        body: blob,
      },
      { timeout },
    );
    return `${this.url}/storage/v1/object/public/${this.bucket}/${path}`;
  }

  /**
   * dataURL 을 Storage(ecoclean-files)에 올리고 공개 주소를 돌려줍니다.
   * 실패하면 빈 문자열 — 호출한 쪽이 기존 dataURL 을 그대로 쓰면 됩니다.
   */
  async uploadDataUrl(dataUrl, options = {}) {
    const blob = dataUrlToBlob(dataUrl);
    if (!blob) return '';
    return this.uploadBlob(blob, { ...options, limit: 6 * 1024 * 1024 });
  }

  /* ---------------- v2.31.0 — 직원 개인 서류 (비공개 버킷) ---------------- */

  /** 서류 목록 — RLS 가 본인 것(대표면 전체)만 돌려줍니다. */
  async listStaffDocuments(accountId = '') {
    const params = new URLSearchParams({ select: '*', order: 'uploaded_at.desc' });
    if (accountId) params.set('account_id', `eq.${accountId}`);
    const response = await this.request(`/rest/v1/${SUPABASE_DOCS_TABLE}?${params.toString()}`);
    const rows = await response.json();
    return Array.isArray(rows) ? rows : [];
  }

  /** 서류 한 건 등록·교체 — 같은 (계정, 종류)는 한 줄로 합칩니다. */
  async putStaffDocument(row) {
    const response = await this.request(`/rest/v1/${SUPABASE_DOCS_TABLE}?on_conflict=account_id,doc_type`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=representation',
      },
      body: JSON.stringify(row),
    });
    const rows = await response.json().catch(() => null);
    return Array.isArray(rows) && rows[0] ? rows[0] : null;
  }

  async deleteStaffDocument(id) {
    const params = new URLSearchParams({ id: `eq.${id}` });
    await this.request(`/rest/v1/${SUPABASE_DOCS_TABLE}?${params.toString()}`, { method: 'DELETE' });
  }

  /** 비공개 버킷 업로드 — 경로 첫 칸은 반드시 계정 id (정책이 그 폴더만 허용). */
  async uploadDocsBlob(blob, { accountId, docType, fileName = 'file' } = {}) {
    const type = blob.type || 'application/octet-stream';
    const ext = extensionFor(type);
    const path = `${accountId}/${docType}/${Date.now().toString(36)}-${randomTag()}.${ext}`;
    await this.request(
      `/storage/v1/object/${SUPABASE_DOCS_BUCKET}/${path}`,
      {
        method: 'POST',
        headers: { 'Content-Type': type, 'cache-control': '3600' },
        body: blob,
      },
      { timeout: 120000 },
    );
    return path;
  }

  /** 짧은 만료의 서명 URL — 공개 주소는 만들지 않습니다. */
  async signDocsUrl(path, expires = 300) {
    const response = await this.request(`/storage/v1/object/sign/${SUPABASE_DOCS_BUCKET}/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expiresIn: expires }),
    });
    const payload = await response.json().catch(() => null);
    const signed = payload && (payload.signedURL || payload.signedUrl);
    if (!signed) return '';
    return `${this.url}/storage/v1${signed.startsWith('/') ? '' : '/'}${signed}`;
  }

  async removeDocsObject(path) {
    await this.request(`/storage/v1/object/${SUPABASE_DOCS_BUCKET}/${path}`, { method: 'DELETE' });
  }

  /** 연결 확인 — 성공하면 true. */
  async ping() {
    const response = await this.request(`/rest/v1/${this.table}?select=collection&limit=1`);
    return response.ok;
  }
}

/* ------------------------------------------------------------------ */
/* 동기화 계층                                                          */
/* ------------------------------------------------------------------ */

export const SYNC_STATUS = {
  idle: { label: '대기', tone: 'wait' },
  syncing: { label: '동기화 중', tone: 'wait' },
  synced: { label: '서버 연결됨', tone: 'done' },
  offline: { label: '오프라인 · 기기 저장', tone: 'warn' },
  error: { label: '동기화 지연', tone: 'warn' },
  login: { label: '로그인 필요', tone: 'wait' },
  local: { label: '기기 저장', tone: 'wait' },
};

export class SupabaseSync {
  constructor({ client = new SupabaseClient(), interval = 5000, fullEvery = 12 } = {}) {
    this.client = client;
    this.auth = client.auth || null;
    this.interval = interval;
    this.fullEvery = fullEvery;
    this.local = null;
    this.store = null;
    this.queue = [];
    /** v2.26.0 — 서버가 거절(403)한 변경 기록. 조용히 버리지 않고 화면에 알립니다. */
    this.denied = [];
    this.lastDenied = 0;
    this._queueRestored = false;
    this._queueSaving = false;
    this._queueDirty = false;
    /** 업장 · 팀장 삭제를 기록하는 동안의 쓰기는 토큰이 없어도 대기열에 남깁니다. */
    this.durableWrites = false;
    this.remoteTs = '';
    this.status = 'idle';
    this.message = '';
    this.timer = null;
    this.ticks = 0;
    this.flushing = false;
    this.lastFlushAt = 0;
    this._listeners = new Set();
    this._writes = 0;
    this._handleVisibility = null;
    this._handleOnline = null;
  }

  /** 로그인(JWT)이 있어야 서버를 읽고 쓸 수 있습니다. */
  get authorized() {
    return !!(this.auth && this.auth.hasSession());
  }

  onStatus(listener) {
    this._listeners.add(listener);
    try {
      listener({ status: this.status, message: this.message });
    } catch (error) {
      console.warn('[sync] listener failed', error);
    }
    return () => this._listeners.delete(listener);
  }

  setStatus(status, message = '') {
    const changed = this.status !== status || this.message !== message;
    this.status = status;
    this.message = message;
    if (!changed) return;
    this._listeners.forEach((listener) => {
      try {
        listener({ status, message });
      } catch (error) {
        console.warn('[sync] listener failed', error);
      }
    });
  }

  /* ---------------- 시작 · hydrate ---------------- */

  /**
   * 서버를 기준으로 기기 캐시를 맞춥니다.
   *  · 서버가 비어 있으면 이 기기의 데이터를 올립니다(최초 1회).
   *  · 서버에 데이터가 있으면 서버 내용으로 기기 캐시를 갱신합니다.
   */
  async hydrate(adapter) {
    this.local = adapter;
    // v2.26.0 — 지난번에 못 보낸 변경(특히 삭제)을 기기에서 되살려 다시 시도합니다.
    await this._restoreQueue();
    // 로그인 전에는 서버를 손대지 않습니다(기기 데이터를 지우지 않음).
    if (!this.authorized) {
      this.setStatus('login', '로그인하면 서버와 맞춥니다');
      this.remoteTs = '';
      return { mode: 'unauthenticated', rows: 0 };
    }
    this.setStatus('syncing', '서버 확인 중');
    let rows;
    try {
      rows = await this.client.listItems();
    } catch (error) {
      console.warn('[sync] 서버에 연결하지 못했습니다', error);
      this.setStatus('offline', '서버 연결 실패 · 기기 저장소로 동작');
      this.remoteTs = '';
      return { mode: 'offline', rows: 0 };
    }

    if (!rows.length) {
      const localRows = await this._readLocalRows();
      if (localRows.length) {
        try {
          await this._pushRows(localRows);
        } catch (error) {
          console.warn('[sync] 최초 업로드 실패', error);
          this.setStatus('error', '최초 업로드 실패 · 다시 시도합니다');
          return { mode: 'push-failed', rows: 0 };
        }
      }
      this.remoteTs = maxUpdatedAt(rows);
      this.setStatus('synced', localRows.length ? '서버 연결됨 · 최초 업로드 완료' : '서버 연결됨');
      return { mode: localRows.length ? 'seed-uploaded' : 'empty', rows: localRows.length };
    }

    const applied = await this._applyRemote(rows, { replaceTables: true });
    this.remoteTs = maxUpdatedAt(rows);
    // v2.26.0 — 마지막으로 서버가 준 업장·계정 목록을 기기에 남겨 둡니다(토큰이 끊겨도 이 기준으로 정리).
    await this._saveSnapshot(rows);
    this.setStatus('synced', '서버 연결됨');
    return { mode: 'pulled', rows: applied };
  }

  /**
   * 로그인 직후 — 그 사람의 범위로 서버 내용을 다시 받아 옵니다.
   * 로그아웃 상태에서 쌓인 서버 쓰기 대기열은 버립니다(권한 밖 쓰기 방지).
   */
  async resume(adapter) {
    if (!this.authorized) return { mode: 'unauthenticated', rows: 0 };
    // 로그인 전에는 queuePut 자체를 막아 두었으므로 대기열은 비우지 않습니다
    // (방금 만든 계정처럼 아직 못 올린 변경을 잃지 않도록).
    const target = adapter || this.local;
    const result = await this.hydrate(target);
    if (this.flush && this.queue.length) await this.flush().catch(() => false);
    if (this.store) this.start(this.store);
    return result;
  }

  /** 로그아웃 — 서버 읽기/쓰기를 멈춥니다. 지우라고 남긴 삭제 대기열은 지키고, 나머지는 버립니다. */
  logout() {
    this.stop();
    this.queue = this.queue.filter((op) => op && op.durable);
    this._saveQueue();
    this.remoteTs = '';
    this.setStatus('login', '로그인하면 서버와 맞춥니다');
  }

  /* ---------------- v2.26.0 — 기기에 남기는 쓰기 대기열 ---------------- */

  /** 대기열을 저장할 기기 어댑터. (hydrate 전에는 아직 없습니다.) */
  _queueAdapter() {
    return this.local || null;
  }

  _serializeQueue() {
    const ops = [];
    for (const op of this.queue) {
      if (!op || !op.type) continue;
      if (op.type === 'put') {
        ops.push({ type: 'put', table: op.table, rows: [...op.rows.entries()], durable: !!op.durable });
      } else {
        ops.push({ type: op.type, table: op.table, key: op.key, durable: !!op.durable });
      }
    }
    return ops;
  }

  _deserializeQueue(list) {
    const ops = [];
    for (const item of list || []) {
      if (!item || !item.type) continue;
      if (item.type === 'put') {
        const rows = new Map(Array.isArray(item.rows) ? item.rows : []);
        if (rows.size) ops.push({ type: 'put', table: item.table, rows, durable: !!item.durable });
      } else if (item.type === 'delete' && item.key) {
        ops.push({ type: 'delete', table: item.table, key: String(item.key), durable: !!item.durable });
      } else if (item.type === 'clear') {
        ops.push({ type: 'clear', table: item.table, durable: !!item.durable });
      }
    }
    return ops;
  }

  /** 앱을 닫아도 대기열이 사라지지 않게 기기 저장소(meta)에 적어 둡니다. */
  async _saveQueue() {
    const adapter = this._queueAdapter();
    if (!adapter) return;
    this._queueDirty = true;
    if (this._queueSaving) return;
    this._queueSaving = true;
    try {
      while (this._queueDirty) {
        this._queueDirty = false;
        await adapter.put('meta', { key: QUEUE_META_KEY, value: this._serializeQueue() });
      }
    } catch (error) {
      console.warn('[sync] 대기열을 기기에 저장하지 못했습니다', error);
    } finally {
      this._queueSaving = false;
    }
  }

  /** 기기에 남아 있던 대기열을 다시 읽어 옵니다(앱을 다시 열었을 때). */
  async _restoreQueue() {
    if (this._queueRestored) return;
    this._queueRestored = true;
    const adapter = this._queueAdapter();
    if (!adapter) return;
    let row = null;
    try {
      row = await adapter.get('meta', QUEUE_META_KEY);
    } catch (error) {
      return;
    }
    const restored = this._deserializeQueue(row && row.value);
    if (!restored.length) return;
    const seen = this._pendingKeys();
    const fresh = restored.filter((op) => {
      if (op.type === 'put') return [...op.rows.keys()].some((key) => !seen.has(`${op.table}::${key}`));
      return !seen.has(`${op.table}::${op.key}`);
    });
    if (!fresh.length) return;
    this.queue = fresh.concat(this.queue);
    console.warn('[sync] 지난번에 못 보낸 변경을 다시 시도합니다', fresh.length);
  }

  /** 마지막으로 서버가 확정한 업장·계정 id — 토큰이 끊긴 기기를 이 기준으로 정리합니다. */
  async _saveSnapshot(rows) {
    const adapter = this._queueAdapter();
    if (!adapter || !Array.isArray(rows) || !rows.length) return;
    // 대표(최고관리자) 토큰으로 받은 전체 목록만 기준으로 삼습니다.
    //  (고객·팀장 토큰은 자기 업장만 보이므로, 그걸 기준으로 삼으면 다른 업장을 지워 버립니다.)
    const hasCeo = rows.some((row) => row && row.collection === 'accounts' && row.data && row.data.role === 'admin');
    if (!hasCeo) return;
    const sites = [];
    const accounts = [];
    for (const row of rows) {
      if (!row || !row.id) continue;
      if (row.collection === 'sites') sites.push(String(row.id));
      else if (row.collection === 'accounts') accounts.push(String(row.id));
    }
    try {
      await adapter.put('meta', {
        key: 'serverSnapshot',
        value: { sites, accounts, at: new Date().toISOString() },
      });
    } catch (error) {
      /* 기준을 못 남겨도 동기화는 그대로 */
    }
  }

  async _readLocalRows() {
    const rows = [];
    for (const table of SYNC_TABLES) {
      const list = await this.local.getAll(table);
      for (const value of list || []) {
        const key = rowKey(value);
        if (!key || isDeviceLocal(table, key)) continue;
        rows.push({ table, key, value });
      }
    }
    return rows;
  }

  async _pushRows(rows) {
    const byCollection = new Map();
    for (const item of rows) {
      const collection = remoteCollection(item.table);
      if (!collection) continue;
      if (!byCollection.has(collection)) byCollection.set(collection, []);
      byCollection.get(collection).push({
        collection,
        id: String(item.key),
        data: item.value,
      });
    }
    for (const [, list] of byCollection) await this.client.upsertItems(list);
  }

  /**
   * 서버 레코드를 기기 캐시에 반영합니다.
   * replaceTables=true 이면 서버에 없는 레코드를 기기에서 지웁니다(최초 hydrate · 전체 재동기화).
   */
  async _applyRemote(rows, { replaceTables = false } = {}) {
    const remoteKeys = new Map();
    const stale = [];
    let applied = 0;
    for (const row of rows || []) {
      const table = localTable(row.collection);
      if (!table) continue;
      const key = rowKey(row.data) || String(row.id || '');
      if (!key) continue;
      // 기기 전용 값(로그인 세션)은 들여오지 않고 서버에서도 지웁니다.
      if (isDeviceLocal(table, key)) {
        stale.push({ collection: row.collection, id: key });
        continue;
      }
      if (!remoteKeys.has(table)) remoteKeys.set(table, new Set());
      remoteKeys.get(table).add(key);
      // 계정 레코드에는 평문 비밀번호를 절대 남기지 않습니다(서버도 지우지만 한 번 더).
      if (table === 'accounts' && row.data && Object.prototype.hasOwnProperty.call(row.data, 'password')) {
        const clean = { ...row.data };
        delete clean.password;
        if (JSON.stringify(clean) === JSON.stringify(row.data)) {
          /* 이미 없음 */
        } else {
          await this.local.put(table, clean);
          applied += 1;
          continue;
        }
      }
      if (this._pendingKeys().has(`${table}::${key}`)) continue;
      const current = await this.local.get(table, key);
      if (current && JSON.stringify(current) === JSON.stringify(row.data)) continue;
      await this.local.put(table, row.data);
      applied += 1;
    }
    if (replaceTables) {
      for (const table of SYNC_TABLES) {
        const keep = remoteKeys.get(table) || new Set();
        for (const value of (await this.local.getAll(table)) || []) {
          const key = rowKey(value);
          if (!key || keep.has(key)) continue;
          if (isDeviceLocal(table, key)) continue;
          if (table === 'meta' && KEPT_LOCAL_META_KEYS.includes(String(key))) continue;
          if (this._pendingKeys().has(`${table}::${key}`)) continue;
          await this.local.remove(table, key);
        }
      }
    }
    for (const item of stale) {
      this.client.deleteItem(item.collection, item.id).catch(() => {});
    }
    return applied;
  }

  /* ---------------- 쓰기 미러링 ---------------- */

  /**
   * 로컬 어댑터를 감싸 모든 쓰기를 서버에도 반영하는 어댑터를 돌려줍니다.
   * Store 는 이 어댑터만 보므로 store.js 의 기존 코드는 그대로 동작합니다.
   */
  decorate(adapter) {
    this.local = adapter;
    const sync = this;
    return {
      name: adapter.name,
      init: () => adapter.init(),
      getAll: (table) => adapter.getAll(table),
      get: (table, key) => adapter.get(table, key),
      put: async (table, value) => {
        const out = await adapter.put(table, value);
        sync.queuePut(table, value);
        return out;
      },
      remove: async (table, key) => {
        const out = await adapter.remove(table, key);
        sync.queueDelete(table, key);
        return out;
      },
      clear: async (table) => {
        const out = await adapter.clear(table);
        sync.queueClear(table);
        return out;
      },
      close: () => adapter.close(),
    };
  }

  _lastOp() {
    return this.queue.length ? this.queue[this.queue.length - 1] : null;
  }

  queuePut(table, value) {
    if (!remoteCollection(table)) return;
    // 로그인 전에는 서버로 보내지 않습니다 — 단, 업장·팀장 삭제처럼 반드시 서버에 전해야 하는
    // 변경(durableWrites)은 대기열에 남겨 두었다가 다시 로그인하면 보냅니다(v2.26.0).
    if (!this.authorized && !this.durableWrites) return;
    const key = rowKey(value);
    if (!key) return;
    if (isDeviceLocal(table, key)) return; // 로그인 세션 등 기기 전용 값
    const last = this._lastOp();
    if (last && last.type === 'put' && last.table === table) {
      last.rows.set(key, value);
    } else {
      this.queue.push({ type: 'put', table, rows: new Map([[key, value]]), durable: !!this.durableWrites });
    }
    this._writes += 1;
    this._saveQueue();
    this._schedule();
  }

  queueDelete(table, key) {
    if (!remoteCollection(table) || !key) return;
    if (!this.authorized && !this.durableWrites) return;
    if (isDeviceLocal(table, key)) return;
    this.queue.push({ type: 'delete', table, key: String(key), durable: !!this.durableWrites });
    this._writes += 1;
    this._saveQueue();
    this._schedule();
  }

  /**
   * v2.26.0 — 업장 · 팀장 삭제를 시작합니다. 이 사이의 기기 쓰기(삭제 · 연결 정리)는
   * 로그인 토큰이 끊겨 있어도 기기(meta 'syncQueue')에 남겨 두었다가 다시 로그인하면 서버에 보냅니다.
   */
  beginDurable() {
    const previous = this.durableWrites;
    this.durableWrites = true;
    return previous;
  }

  /** beginDurable() 전 상태로 되돌립니다. */
  endDurable(previous) {
    this.durableWrites = !!previous;
  }

  /** 단일 행 삭제를 ‘반드시 전할 삭제’로 대기열에 넣습니다. */
  queueServerDelete(table, key) {
    if (!remoteCollection(table) || !key) return false;
    if (isDeviceLocal(table, key)) return false;
    const id = String(key);
    const same = this.queue.find((op) => op.type === 'delete' && op.table === table && String(op.key) === id);
    if (same) {
      same.durable = true;
      this._saveQueue();
      return true;
    }
    this.queue.push({ type: 'delete', table, key: id, durable: true });
    this._writes += 1;
    this._saveQueue();
    this._schedule();
    return true;
  }

  queueClear(table) {
    if (!remoteCollection(table)) return;
    if (!this.authorized) return;
    this.queue.push({ type: 'clear', table });
    this._saveQueue();
    this._schedule();
  }

  /** 아직 서버에 못 올린 레코드 키 집합('<table>::<key>'). */
  _pendingKeys() {
    const keys = new Set();
    for (const op of this.queue) {
      if (op.type === 'put') {
        for (const key of op.rows.keys()) keys.add(`${op.table}::${key}`);
      } else if (op.type === 'delete') {
        keys.add(`${op.table}::${op.key}`);
      }
    }
    return keys;
  }

  _schedule() {
    if (this.flushing) return;
    if (this._flushTimer) return;
    if (typeof setTimeout !== 'function') return; // 타이머가 없는 환경(단위 테스트)에서는 즉시 전송 생략
    const wait = Math.max(0, 80 - (Date.now() - this.lastFlushAt));
    this._flushTimer = setTimeout(() => {
      this._flushTimer = null;
      this.flush();
    }, wait);
  }

  /** 대기 중인 쓰기를 서버로 보냅니다. 실패하면 남은 작업을 되돌려 다시 시도합니다. */
  async flush() {
    if (this.flushing) return false;
    if (!this.authorized) return false;
    if (!this.queue.length) return true;
    this.flushing = true;
    this.setStatus('syncing', '변경 사항 저장 중');
    const ops = this.queue.slice();
    this.queue = [];
    let denied = 0;
    try {
      while (ops.length) {
        const op = ops.shift();
        const collection = remoteCollection(op.table);
        if (!collection) continue;
        try {
          if (op.type === 'put') {
            const rows = [...op.rows.entries()].map(([key, value]) => ({
              collection,
              id: String(key),
              data: value,
            }));
            await this.client.upsertItems(rows);
          } else if (op.type === 'delete') {
            await this.client.deleteItem(collection, op.key);
          } else if (op.type === 'clear') {
            await this.client.clearCollection(collection);
          }
        } catch (error) {
          // 403 = 서버(RLS)가 그 역할에 막은 쓰기 — 다시 보내도 같으므로 대기열에서 빼되,
          // v2.26.0 — 조용히 버리지 않고 사용자에게 알립니다.
          if (error && error.status === 403) {
            denied += 1;
            this.denied.push({
              table: op.table,
              key: op.type === 'put' ? [...op.rows.keys()].join(',') : op.key || '',
              at: new Date().toISOString(),
              detail: error.detail || '',
            });
            console.warn('[sync] 서버가 허용하지 않은 변경을 건너뜁니다', collection, error.detail || '');
            continue;
          }
          throw error;
        }
      }
      this.lastFlushAt = Date.now();
      this.lastDenied = denied;
      this._saveQueue();
      if (denied) {
        this.setStatus('error', `서버가 권한 밖 변경 ${denied}건을 거절했습니다 · 대표 권한을 확인해 주세요`);
        this._notifyDenied(denied);
      } else {
        this.setStatus('synced', '서버에 저장됨');
      }
      return true;
    } catch (error) {
      console.warn('[sync] 저장 실패', error);
      this.queue = ops.concat(this.queue);
      this._saveQueue();
      this.lastFlushAt = Date.now();
      const offline = error && error.status === 0;
      const expired = error && error.status === 401;
      this.setStatus(
        expired ? 'login' : offline ? 'offline' : 'error',
        expired ? '로그인이 필요합니다 · 다시 로그인해 주세요' : offline ? '오프라인 · 기기에 저장됨' : '서버 저장 지연 · 다시 시도합니다',
      );
      return false;
    } finally {
      this.flushing = false;
    }
  }

  /** 서버가 거절한 변경을 화면에 알립니다(앱이 켜져 있을 때 토스트로). */
  _notifyDenied(count) {
    try {
      if (typeof document !== 'undefined' && document.dispatchEvent && typeof CustomEvent === 'function') {
        document.dispatchEvent(new CustomEvent('kec:sync-denied', {
          detail: { count, items: this.denied.slice(-5) },
        }));
      }
    } catch (error) {
      /* 알림을 못 띄워도 저장 상태에는 영향 없음 */
    }
  }

  /**
   * v2.26.0 — ‘지금 바로’ 서버에 보내고 결과를 돌려줍니다.
   * 업장·팀장 제거 뒤 화면이 “서버에 저장되었습니다”를 확실할 때만 말하도록 쓰입니다.
   *  → { mode: 'synced'|'login'|'offline'|'error'|'denied'|'local', ok, pending, denied, message }
   */
  async flushNow() {
    const pendingBefore = this.queue.length;
    if (!this.authorized) {
      return {
        mode: 'login',
        ok: false,
        pending: pendingBefore,
        denied: 0,
        message: pendingBefore
          ? '기기에만 저장했습니다. 다시 로그인하면 서버에도 저장됩니다.'
          : '로그인이 끊겨 있어 서버에 저장하지 못했습니다. 다시 로그인하면 서버에 반영됩니다.',
      };
    }
    const started = Date.now();
    while (this.flushing && Date.now() - started < 6000) {
      if (typeof setTimeout !== 'function') break;
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    this.lastDenied = 0;
    const ok = await this.flush();
    const pending = this.queue.length;
    const denied = this.lastDenied || 0;
    if (ok && !pending && !denied) {
      return { mode: 'synced', ok: true, pending: 0, denied: 0, message: '서버에 바로 저장되었습니다.' };
    }
    if (denied && !pending) {
      return {
        mode: 'denied',
        ok: false,
        pending: 0,
        denied,
        message: `서버가 권한 때문에 ${denied}건을 거절했습니다. 대표 계정으로 다시 확인해 주세요.`,
      };
    }
    const mode = this.status === 'login' ? 'login' : this.status === 'offline' ? 'offline' : 'error';
    return {
      mode,
      ok: false,
      pending,
      denied,
      message: this.message || (mode === 'login'
        ? '로그인이 필요합니다. 다시 로그인하면 서버에 저장됩니다.'
        : '서버 저장이 지연되고 있습니다. 연결되면 다시 보냅니다.'),
    };
  }

  /* ---------------- 주기 동기화 ---------------- */

  start(store) {
    this.store = store;
    this.stop();
    if (typeof setInterval !== 'function') return;
    const tick = () => this.tick().catch((error) => console.warn('[sync] tick failed', error));
    this.timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      tick();
    }, this.interval);
    if (typeof window !== 'undefined') {
      this._handleOnline = () => tick();
      window.addEventListener('online', this._handleOnline);
      if (typeof document !== 'undefined') {
        this._handleVisibility = () => {
          if (document.visibilityState === 'visible') tick();
        };
        document.addEventListener('visibilitychange', this._handleVisibility);
      }
    }
    tick();
  }

  stop() {
    if (this.timer && typeof clearInterval === 'function') clearInterval(this.timer);
    this.timer = null;
    if (this._flushTimer && typeof clearTimeout === 'function') {
      clearTimeout(this._flushTimer);
      this._flushTimer = null;
    }
    if (this._handleOnline && typeof window !== 'undefined') {
      window.removeEventListener('online', this._handleOnline);
      this._handleOnline = null;
    }
    if (this._handleVisibility && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this._handleVisibility);
      this._handleVisibility = null;
    }
  }

  /** 한 번 동기화 — 내 변경을 올리고, 서버의 변경을 받아 옵니다. */
  async tick({ force = false } = {}) {
    if (this.flushing) return { pushed: 0, pulled: 0 };
    if (!this.authorized) {
      if (this.status !== 'login') this.setStatus('login', '로그인하면 서버와 맞춥니다');
      return { pushed: 0, pulled: 0 };
    }
    if (this.queue.length) await this.flush();
    this.ticks += 1;
    const full = force || this.ticks % Math.max(1, this.fullEvery) === 0;
    try {
      const rows = await this.client.listItems({ since: full ? '' : this.remoteTs });
      if (!rows.length) {
        if (this.status !== 'synced') this.setStatus('synced', '서버 연결됨');
        return { pushed: 0, pulled: 0 };
      }
      const pulled = await this._applyRemote(rows, { replaceTables: full });
      this.remoteTs = maxUpdatedAt(rows, full ? '' : this.remoteTs);
      if (full) await this._saveSnapshot(rows);
      this.setStatus('synced', pulled ? `다른 기기 변경 ${pulled}건 반영` : '서버 연결됨');
      if (pulled && this.store) {
        if (typeof this.store._notify === 'function') this.store._notify();
        if (typeof document !== 'undefined' && document.dispatchEvent) {
          document.dispatchEvent(new CustomEvent('kec:remote-change', { detail: { count: pulled } }));
        }
      }
      return { pushed: 0, pulled };
    } catch (error) {
      const offline = (error && error.status === 0) || (typeof navigator !== 'undefined' && navigator.onLine === false);
      const expired = error && error.status === 401;
      this.setStatus(
        expired ? 'login' : offline ? 'offline' : 'error',
        expired ? '로그인이 필요합니다 · 다시 로그인해 주세요' : offline ? '오프라인 · 기기 저장' : '서버 연결 지연 · 다시 시도합니다',
      );
      return { pushed: 0, pulled: 0, error };
    }
  }

  /** 앱에서 파일(사진 · 사업자등록증 · 서명)을 Storage 에 올립니다. 실패하면 ''. */
  async upload(dataUrl, options = {}) {
    try {
      return await this.client.uploadDataUrl(dataUrl, options);
    } catch (error) {
      console.warn('[sync] 파일 업로드 실패', error);
      return '';
    }
  }

  /** 원본 파일(Blob)을 Storage 에 그대로 올립니다. 실패하면 ''. — v2.16.4 */
  async uploadBlob(blob, options = {}) {
    try {
      return await this.client.uploadBlob(blob, options);
    } catch (error) {
      console.warn('[sync] 원본 업로드 실패', error);
      return '';
    }
  }
}

/* ------------------------------------------------------------------ */
/* Store 에 연결                                                        */
/* ------------------------------------------------------------------ */

/** Store 인스턴스에 서버 동기화를 붙입니다(켜져 있지 않으면 아무 것도 하지 않음). */
export function attachSupabaseSync(store) {
  if (!store || store.remote) return null;
  if (!shouldSync()) {
    store.syncStatus = 'local';
    return null;
  }
  const auth = new SupabaseAuth();
  const client = new SupabaseClient({ auth });
  const sync = new SupabaseSync({ client });
  store.remote = sync;
  store.auth = auth;
  store.syncStatus = auth.hasSession() ? 'idle' : 'login';
  sync.onStatus(({ status }) => {
    store.syncStatus = status;
  });
  return sync;
}
