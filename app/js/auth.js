/**
 * auth.js — demo-level accounts, sessions and room access.
 *
 * Roles
 *  - customer : 전화번호 + 비밀번호 → 1회용 청소코드 인증 → 자기 현장 방 입장
 *  - leader   : 전화번호 + 비밀번호 + 팀장 고유코드 → 담당 현장 보고
 *  - admin    : 전화번호 + 비밀번호 (대표/최고관리자) → 코드 발급·관리
 *
 * ⚠️ 이 파일은 데모용입니다. 비밀번호는 기기 안에만 저장되고 서버로 나가지
 * 않습니다. 실제 운영에서는 Supabase Auth(이메일/카카오/전화 OTP)로 바꾸고
 * 역할(role)을 서버에서 검증하세요. README 7장 참고.
 */

import { store, normalizeCode, normalizePhone, prettyPhone } from './store.js';
import { DEMO_ACCOUNTS } from './seed.js';
import { emailForPhone } from './supabase-client.js';

export const SESSION_KEY = 'session';

/** 서버 로그인(Supabase Auth)이 켜져 있으면 그 세션을 돌려줍니다. */
function syncAuth() {
  return store.remote && store.auth ? store.auth : null;
}

/**
 * 전화번호 + 비밀번호로 서버 세션(JWT)을 받습니다. (v2.16.0)
 * 화면은 그대로 전화번호를 받고, 서버에는 이메일 규칙으로 바꿔 보냅니다.
 */
async function signInWithPasswordServer(phone, password) {
  const auth = syncAuth();
  if (!auth) return null;
  const email = emailForPhone(phone);
  const known = await store.findAccountByPhone(phone, null, { unscoped: true }).catch(() => null);
  try {
    return await auth.signIn(email, password);
  } catch (error) {
    if (error && error.status === 400) {
      // v2.18.2 — 어느 값이 틀렸는지 화면에서 바로 알 수 있게, 시도한 번호를 같이 보여 줍니다.
      const shown = prettyPhone(phone) || '입력한 번호';
      if (known) {
        throw new AuthError(
          'bad-password',
          `${shown} 계정의 비밀번호가 맞지 않습니다. 대표가 알려 준 비밀번호를 띄어쓰기·한글 자판 없이 그대로 입력해 주세요.`,
        );
      }
      throw new AuthError(
        'no-account',
        `${shown} 번호로 등록된 계정을 찾지 못했습니다. 전화번호를 다시 확인해 주세요.`,
      );
    }
    throw new AuthError('auth-failed', '서버 로그인에 실패했습니다. 잠시 후 다시 시도해 주세요.');
  }
}

/** 고객 방 · 초대 입장용 익명 세션 (비밀번호 없이 1회용 코드로만). */
async function ensureAnonymousSession() {
  const auth = syncAuth();
  if (!auth) return null;
  if (auth.hasSession() && auth.isAnonymous()) return auth;
  if (auth.hasSession()) await auth.signOut();
  await auth.signInAnonymously();
  return auth;
}

/** 서버 RPC 입장 — 검증된 1건만 돌려받아 기기에 적고 세션을 시작합니다. */
async function enterRoomThroughServer({ phone, code = '', name = '', title = '', email = '' }) {
  const auth = await ensureAnonymousSession();
  if (!auth) return null;
  let result = null;
  try {
    result = await store.remote.client.rpc('kec_room_entry', {
      p_phone: phone,
      p_code: code || '',
      p_name: name || '',
      p_title: title || '',
      p_email: email || '',
    });
  } catch (error) {
    throw new AuthError('room-entry', (error && error.message) || '입장에 실패했습니다.');
  }
  if (!result || !result.account) {
    throw new AuthError('room-entry', '입장 정보를 받지 못했습니다. 잠시 후 다시 시도해 주세요.');
  }
  await store.applyServerEntry(result);
  await store.syncAfterLogin();
  const account = (await store.getAccount(result.account.id)) || result.account;
  return startSession(account);
}

export class AuthError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'AuthError';
    this.code = code;
  }
}

/**
 * 화면 모드 — 최고관리자(대표)만 씁니다.
 *  · 'admin' : 관리자 모드 (관리 화면 · 팀장별 관리업장)
 *  · 'staff' : 직원 모드 (팀장처럼 현장을 골라 보고서를 씀)
 * 이 기기에만 저장하고 서버로는 올리지 않습니다.
 */
export const WORK_MODE_KEY = 'kec.workMode';

export function getWorkMode() {
  try {
    return window.localStorage.getItem(WORK_MODE_KEY) === 'staff' ? 'staff' : 'admin';
  } catch (error) {
    return 'admin';
  }
}

export function setWorkMode(mode) {
  const value = mode === 'staff' ? 'staff' : 'admin';
  try {
    window.localStorage.setItem(WORK_MODE_KEY, value);
  } catch (error) {
    /* 저장할 수 없으면 이번 화면에서만 바뀝니다. */
  }
  if (typeof document !== 'undefined' && document.dispatchEvent) {
    document.dispatchEvent(new CustomEvent('kec:work-mode-changed', { detail: { mode: value } }));
  }
  return value;
}

function emitSessionChanged() {
  if (typeof document !== 'undefined' && document.dispatchEvent) {
    document.dispatchEvent(new CustomEvent('kec:session-changed'));
  }
}

/**
 * v2.38.0 — 로그인한 순간을 앱에 알립니다.
 *  · app.js 가 이 신호로 «최신 앱 셸로 한 번 자동 새로고침»(+ 서버 최신 자료 반영)을 합니다.
 *  · 자동 로그인(앱을 다시 열어 세션을 이어 가는 경우)은 페이지를 새로 열기 때문에 이 신호 없이도
 *    앱 셸 · 서버 자료가 최신으로 맞춰집니다.
 */
function emitLogin(session) {
  if (typeof document === 'undefined' || !document.dispatchEvent) return;
  document.dispatchEvent(
    new CustomEvent('kec:login', {
      detail: {
        accountId: session.accountId,
        role: session.role,
        name: session.name,
        at: session.loggedInAt,
      },
    }),
  );
}

/** Demo-only password comparison — replace with Supabase Auth in production. */
function verifyPassword(account, password) {
  return !!account && String(account.password || '') === String(password || '');
}

function publicSession(account) {
  return {
    accountId: account.id,
    role: account.role,
    name: account.name,
    title: account.title || '',
    phone: account.phonePretty || account.phone,
    email: account.email || '',
    siteId: account.siteId || null,
    quoteId: account.quoteId || '',
    assignedSiteIds: (account.assignedSiteIds || []).slice(),
    staffAccess: !!account.staffAccess,
    canManageStaff: !!account.canManageStaff,
    staffRole: account.staffRole || (account.canManageStaff ? 'manager' : 'leader'),
    loggedInAt: new Date().toISOString(),
  };
}

async function requireActive(account, role) {
  if (!account) throw new AuthError('no-account', '등록된 계정을 찾지 못했습니다.');
  if (role && account.role !== role) {
    throw new AuthError('wrong-role', '이 화면에서 사용할 수 없는 계정입니다.');
  }
  if (account.active === false) {
    throw new AuthError('inactive', '사용이 중지된 계정입니다. 관리자에게 문의해 주세요.');
  }
  return account;
}

/* ------------------------------------------------------------------ */
/* session                                                             */
/* ------------------------------------------------------------------ */

export async function getSession() {
  const stored = await store.getSetting(SESSION_KEY, null);
  if (!stored || !stored.accountId) {
    await applyScope(null);
    return null;
  }
  // 세션에 적힌 본인 계정은 열람 범위와 상관없이 읽습니다(역할이 바뀌는 순간에도).
  const account = await store.getAccount(stored.accountId, { raw: true });
  if (!account || account.active === false) {
    await applyScope(null);
    return null;
  }
  const session = {
    ...stored,
    role: account.role,
    name: account.name,
    title: account.title || '',
    phone: account.phonePretty || account.phone,
    email: account.email || stored.email || '',
    siteId: account.siteId || stored.siteId || null,
    quoteId: account.quoteId || '',
    assignedSiteIds: (account.assignedSiteIds || []).slice(),
    staffAccess: !!account.staffAccess,
    canManageStaff: !!account.canManageStaff,
    staffRole: account.staffRole || (account.canManageStaff ? 'manager' : 'leader'),
    account,
  };
  await applyScope(session);
  return session;
}

/**
 * v2.16.2 — 로그인한 역할의 열람 범위를 저장소에 알립니다.
 * 고객 · 관리팀장은 지정 업장 밖 자료가 기기에서도 지워집니다.
 */
async function applyScope(session) {
  if (!store || typeof store.setSessionScope !== 'function') return;
  try {
    await store.setSessionScope(session);
  } catch (error) {
    console.warn('[auth] 열람 범위를 적용하지 못했습니다', error);
  }
}

async function startSession(account) {
  const session = publicSession(account);
  await store.setSetting(SESSION_KEY, session);
  await applyScope(session);
  emitSessionChanged();
  emitLogin(session);
  return session;
}

export async function logout() {
  await store.removeSetting(SESSION_KEY);
  store.reauthRequired = false;
  await applyScope(null);
  setWorkMode('admin');
  const auth = syncAuth();
  if (auth && auth.hasSession()) {
    try {
      await auth.signOut();
    } catch (error) {
      /* 서버 세션이 이미 끝났어도 기기 세션은 지웠습니다. */
    }
  }
  if (store.remote) store.remote.logout();
  store.syncStatus = store.remote ? 'login' : 'local';
  emitSessionChanged();
}

/**
 * 앱을 열 때 — 기기에 남은 로그인을 서버 세션과 맞춥니다. (v2.16.0)
 *  v2.25.0 (#5560) — 사용자가 [로그아웃]을 누르지 않는 한 자동 로그인을 유지합니다.
 *  · 서버 토큰이 남아 있으면(만료됐어도) 미리 갱신하고 그대로 이어 갑니다.
 *  · 서버 토큰만 사라졌어도(기기 저장소 정리·오래된 갱신 토큰) 앱 세션은 지우지 않고,
 *    “다시 로그인하면 서버와 맞춰집니다” 상태로 화면을 그대로 씁니다.
 *  · 자동 logout() 은 없습니다 — 계정이 없거나 사용이 중지된 경우만 예외입니다.
 */
export async function prepareAuth() {
  const auth = syncAuth();
  if (!auth) return getSession();
  if (auth.hasSession()) {
    try {
      if (typeof auth.ensureFresh === 'function') await auth.ensureFresh();
    } catch (error) {
      /* 갱신 실패는 네트워크 문제일 수 있습니다 — 기기 세션으로 계속 씁니다. */
    }
    await store.syncAfterLogin();
    return getSession();
  }
  const stored = await store.getSetting(SESSION_KEY, null);
  if (!stored || !stored.accountId) return null;
  const account = await store.getAccount(stored.accountId).catch(() => null);
  const password = account && String(account.password || '').trim();
  const phone = account && normalizePhone(account.phone);
  if (password && phone) {
    try {
      await auth.signIn(emailForPhone(phone), password);
      await store.syncAfterLogin();
      // 기기에 남아 있던 평문 비밀번호는 지웁니다(서버가 이미 지운 값입니다).
      const clean = { ...account };
      delete clean.password;
      await (store.rawAdapter || store.adapter).put('accounts', clean);
      return getSession();
    } catch (error) {
      console.warn('[auth] 기존 로그인을 서버 세션으로 옮기지 못했습니다', error);
    }
  }
  // v2.25.0 — 서버 토큰을 되살리지 못해도 로그인 화면으로 되돌리지 않습니다.
  //  화면 · 기기 자료는 그대로 쓰고, 서버 동기화만 [다시 로그인] 전까지 멈춥니다.
  store.reauthRequired = true;
  if (store.remote) {
    try {
      store.remote.setStatus('login', '다시 로그인하면 서버와 맞춥니다');
    } catch (error) {
      /* 상태 표시를 못 바꿔도 화면은 그대로 */
    }
  }
  return getSession();
}

/* ------------------------------------------------------------------ */
/* logins                                                              */
/* ------------------------------------------------------------------ */

export async function loginCustomer({ phone, code = '', name = '', title = '', email = '' }) {
  const digits = normalizePhone(phone);
  if (!digits) throw new AuthError('phone-empty', '전화번호를 입력해 주세요.');

  // v2.16.0 — 서버 모드에서는 테이블 대신 서버 함수가 코드를 검증해 1건만 돌려줍니다.
  if (syncAuth()) {
    return enterRoomThroughServer({ phone: digits, code: String(code || '').trim(), name, title, email });
  }

  const account = await store.findAccountByPhone(digits, null, { unscoped: true });
  if (account && account.role !== 'customer') {
    throw new AuthError('staff-phone', '팀장·대표 번호로는 고객 방에 입장할 수 없습니다. 담당자에게 문의해 주세요.');
  }
  if (account) {
    await requireActive(account, 'customer');
    // Already registered with room access → the phone number alone opens the room.
    if (account.siteId && (await store.getGrant(account.id, account.siteId))) {
      return startSession(account);
    }
    // Invited to a quote room → the phone number alone opens the quote room.
    if (account.quoteId && (await store.getQuote(account.quoteId))) {
      return startSession(account);
    }
    if (!normalizeCode(code)) {
      throw new AuthError(
        'code-required',
        '아직 방 입장 전인 번호입니다. 대표가 보낸 1회용 코드를 함께 입력해 주세요.',
      );
    }
    if (await store.findQuoteByInviteCode(code)) {
      const entered = await store.enterQuoteRoomWithCode({ phone: digits, code, name, title, email });
      return startSession(entered.account);
    }
    const entered = await store.enterCustomerRoomWithCode({ phone: digits, code, name, title, email });
    return startSession(entered.account);
  }

  if (!normalizeCode(code)) {
    throw new AuthError(
      'code-required',
      '처음 이용하시는 번호입니다. 대표가 보낸 1회용 코드를 함께 입력해 주세요.',
    );
  }
  if (await store.findQuoteByInviteCode(code)) {
    const entered = await store.enterQuoteRoomWithCode({ phone: digits, code, name, title, email });
    return startSession(entered.account);
  }
  const entered = await store.enterCustomerRoomWithCode({ phone: digits, code, name, title, email });
  return startSession(entered.account);
}

export async function loginStaff({ phone, password, leaderCode }) {
  const digits = normalizePhone(phone);
  if (!digits) throw new AuthError('phone-empty', '전화번호를 입력해 주세요.');
  if (!String(password || '').trim()) throw new AuthError('password-empty', '비밀번호를 입력해 주세요.');
  if (!normalizeCode(leaderCode)) throw new AuthError('code-empty', '팀장 고유코드를 입력해 주세요.');

  // v2.16.0 — 전화번호 + 비밀번호 그대로 서버(Supabase Auth) 로그인
  if (syncAuth()) {
    await signInWithPasswordServer(digits, String(password).trim());
    await store.syncAfterLogin();
    const account = await store.findAccountByPhone(digits, null, { unscoped: true });
    if (!account || account.role === 'customer') {
      await syncAuth().signOut();
      throw new AuthError('no-account', '등록된 팀장 계정이 아닙니다.');
    }
    await requireActive(account);
    if (!account.leaderCode || normalizeCode(account.leaderCode) !== normalizeCode(leaderCode)) {
      throw new AuthError('bad-leader-code', '팀장 고유코드가 일치하지 않습니다. 대표에게 재발급을 요청해 주세요.');
    }
    return startSession(account);
  }

  const account = await store.findAccountByPhone(digits, null, { unscoped: true });
  if (!account || account.role === 'customer') {
    throw new AuthError('no-account', '등록된 팀장 계정이 아닙니다.');
  }
  await requireActive(account);
  if (!verifyPassword(account, String(password).trim())) {
    throw new AuthError(
      'bad-password',
      `${prettyPhone(digits)} 계정의 비밀번호가 맞지 않습니다. 대표가 알려 준 비밀번호를 띄어쓰기·한글 자판 없이 그대로 입력해 주세요.`,
    );
  }
  if (!account.leaderCode || normalizeCode(account.leaderCode) !== normalizeCode(leaderCode)) {
    throw new AuthError('bad-leader-code', '팀장 고유코드가 일치하지 않습니다. 대표에게 재발급을 요청해 주세요.');
  }
  return startSession(account);
}

/**
 * v2.27.0 — 3번 관리자 사이트(/manage/) 로그인.
 *  · 최고관리자(대표) 계정만 통과합니다. 부관리자 · 관리팀 · 고객사는 서버 로그인까지 갔다가
 *    바로 로그아웃시키고 안내합니다(그 사이트는 대표만 쓰는 곳이라).
 *  · 로그인 전 기기에는 계정 표가 없으므로, 비밀번호 확인은 서버(Supabase Auth)에 맡깁니다.
 *
 * v2.29.0 — 기기 잠금: 비밀번호가 맞아도 **등록된 폰·PC** 가 아니면 세션을 끝냅니다.
 *  · 목록에 없으면 로그아웃 + ‘미등록 기기’ 안내 (device-lock.js)
 *  · 처음(등록 0대)이면 이 기기가 첫 기기로 등록됩니다.
 *  · 새 기기는 등록된 기기에서 받은 1회용 기기 등록 코드(deviceCode)로 통과합니다.
 */
export async function loginCeoOnly({ phone, password, deviceCode = '' }) {
  const digits = normalizePhone(phone);
  if (!digits) throw new AuthError('phone-empty', '전화번호를 입력해 주세요.');
  const secret = String(password || '').trim();
  if (!secret) throw new AuthError('password-empty', '비밀번호를 입력해 주세요.');
  const onlyCeo = '이 주소는 최고관리자(대표)만 사용할 수 있습니다. 부관리자 · 관리팀은 고객사 · 관리팀 어플에서 관리자 폴더를 써 주세요.';

  if (syncAuth()) {
    await signInWithPasswordServer(digits, secret);
    await store.syncAfterLogin();
    const account = await store.findAccountByPhone(digits, null, { unscoped: true });
    if (!account || account.role !== 'admin') {
      try {
        await syncAuth().signOut();
      } catch (error) {
        /* 로그아웃 실패해도 아래에서 세션을 만들지 않습니다. */
      }
      throw new AuthError('ceo-only', onlyCeo);
    }
    await requireActive(account);

    // v2.29.0 — 등록된 폰·PC 인지 확인(비밀번호가 맞아도 여기서 막힙니다).
    const gate = await checkDeviceGate(deviceCode);
    if (!gate.ok) {
      try {
        await syncAuth().signOut();
      } catch (error) {
        /* 서버 세션이 이미 끝났어도 아래에서 앱 세션을 만들지 않습니다. */
      }
      if (store.remote) store.remote.logout();
      throw new AuthError('device-locked', gate.message || '미등록 기기입니다. 등록된 대표 폰·PC에서만 접속할 수 있습니다.');
    }
    return startSession(account);
  }

  const account = await store.findAccountByPhone(digits, null, { unscoped: true });
  if (!account || account.role !== 'admin') throw new AuthError('ceo-only', onlyCeo);
  await requireActive(account);
  if (!verifyPassword(account, secret)) {
    throw new AuthError('bad-password', `${prettyPhone(digits)} 계정의 비밀번호가 맞지 않습니다.`);
  }
  // 서버가 없는(기기 저장) 모드에서도 같은 규칙으로 확인합니다.
  const localGate = await checkDeviceGate(deviceCode);
  if (!localGate.ok) {
    throw new AuthError('device-locked', localGate.message || '미등록 기기입니다. 등록된 대표 폰·PC에서만 접속할 수 있습니다.');
  }
  return startSession(account);
}

/**
 * v2.29.0 — 기기 잠금 검사. 서버 목록을 못 읽으면(연결 실패) 기기 사본으로 한 번 더 봅니다.
 * 두 곳 모두 판단할 수 없을 때만 통과시키지 않고, 화면에는 다시 시도하라고 알립니다.
 */
async function checkDeviceGate(deviceCode) {
  const lock = await import('./device-lock.js');
  try {
    return await lock.verifyDeviceForCeo({ deviceCode });
  } catch (error) {
    console.warn('[auth] 기기 확인 실패 — 기기 사본으로 다시 봅니다', error);
    try {
      const again = await lock.enforceDeviceLock();
      if (again.ok) return again;
      return { ok: false, message: lock.DEVICE_BLOCK_MESSAGE };
    } catch (inner) {
      return {
        ok: false,
        message: '기기 확인이 지금 되지 않습니다. 인터넷 연결을 확인하고 다시 로그인해 주세요.',
      };
    }
  }
}

export async function loginAdmin({ phone, password, leaderCode = '' }) {
  const digits = normalizePhone(phone);
  if (!digits) throw new AuthError('phone-empty', '전화번호를 입력해 주세요.');

  // v2.16.0 — 전화번호 + 비밀번호 그대로 서버(Supabase Auth) 로그인
  if (syncAuth()) {
    await signInWithPasswordServer(digits, String(password || '').trim());
    await store.syncAfterLogin();
    const account = await store.findAccountByPhone(digits, null, { unscoped: true });
    const isCeo = account && account.role === 'admin';
    const isManager = account && account.role === 'leader' && account.canManageStaff;
    if (!isCeo && !isManager) {
      await syncAuth().signOut();
      throw new AuthError('no-account', '대표(최고관리자) 또는 본부장(관리자) 계정이 아닙니다.');
    }
    await requireActive(account);
    if (isManager) {
      if (!normalizeCode(leaderCode)) {
        throw new AuthError('code-empty', '본부장은 팀장 고유코드도 함께 입력해야 합니다.');
      }
      if (!account.leaderCode || normalizeCode(account.leaderCode) !== normalizeCode(leaderCode)) {
        throw new AuthError('bad-leader-code', '팀장 고유코드가 일치하지 않습니다. 대표에게 재발급을 요청해 주세요.');
      }
    }
    return startSession(account);
  }

  const account = await store.findAccountByPhone(digits, null, { unscoped: true });
  const isCeo = account && account.role === 'admin';
  const isManager = account && account.role === 'leader' && account.canManageStaff;
  if (!isCeo && !isManager) {
    throw new AuthError('no-account', '대표(최고관리자) 또는 본부장(관리자) 계정이 아닙니다.');
  }
  await requireActive(account);
  if (!verifyPassword(account, String(password || '').trim())) {
    throw new AuthError(
      'bad-password',
      `${prettyPhone(digits)} 계정의 비밀번호가 맞지 않습니다. 대표가 알려 준 비밀번호를 띄어쓰기·한글 자판 없이 그대로 입력해 주세요.`,
    );
  }
  if (isManager) {
    if (!normalizeCode(leaderCode)) {
      throw new AuthError('code-empty', '본부장은 팀장 고유코드도 함께 입력해야 합니다.');
    }
    if (!account.leaderCode || normalizeCode(account.leaderCode) !== normalizeCode(leaderCode)) {
      throw new AuthError('bad-leader-code', '팀장 고유코드가 일치하지 않습니다.');
    }
  }
  return startSession(account);
}

/**
 * 직원관리방 입장 — 처음에는 1회용 직원 초대코드와 함께, 코드를 쓴 뒤에는
 * 등록된 전화번호만으로 들어옵니다(고객 방과 같은 방식).
 */
export async function loginStaffInvite({ phone, code = '' }) {
  const digits = normalizePhone(phone);
  if (!digits) throw new AuthError('phone-empty', '전화번호를 입력해 주세요.');

  // v2.16.0 — 1회용 직원 초대코드도 서버 함수가 검증합니다.
  if (syncAuth()) {
    return enterRoomThroughServer({ phone: digits, code: String(code || '').trim() });
  }

  if (!normalizeCode(code)) {
    const account = await store.findAccountByPhone(digits, null, { unscoped: true });
    if (account && account.role !== 'customer' && account.staffAccess) {
      await requireActive(account);
      return startSession(account);
    }
    throw new AuthError('staff-code-required', '처음 입장은 대표가 보낸 1회용 직원 초대코드가 필요합니다.');
  }

  const entered = await store.enterStaffRoomWithCode({ phone: digits, code });
  return startSession(entered.account);
}

/* ------------------------------------------------------------------ */
/* customer room access                                                */
/* ------------------------------------------------------------------ */

export async function hasRoomAccess(session) {
  if (!session || session.role !== 'customer' || !session.siteId) return false;
  const grant = await store.getGrant(session.accountId, session.siteId);
  return !!grant;
}

/** Redeem the one-time cleaning code issued by the admin for this room. */
export async function redeemRoomCode(session, code) {
  if (!session || session.role !== 'customer') {
    throw new AuthError('no-session', '고객 로그인이 필요합니다.');
  }
  const account = await store.getAccount(session.accountId);
  return store.redeemRoomCode(code, account);
}

/* ------------------------------------------------------------------ */
/* demo helpers                                                        */
/* ------------------------------------------------------------------ */

/** Demo credentials shown in the app's "데모 계정" panel. */
export function demoAccounts() {
  return DEMO_ACCOUNTS.filter((account) => !account.demoHidden).map((account) => ({
    role: account.role,
    roleLabel: account.role === 'customer' ? '고객' : account.role === 'leader' ? '팀장' : '대표(관리자)',
    name: account.name,
    title: account.title,
    phone: account.phonePretty,
    password: account.password,
    leaderCode: account.leaderCode || '',
    siteId: account.siteId || '',
  }));
}

/*
 * v2.8.2 — 다른 직원의 이름·전화번호·초대코드를 나열하는 데모 목록은 없앴습니다.
 *  초대코드는 대표가 직원에게 직접 전달합니다.
 */

