/**
 * app.js — app shell: boot, tab navigation (role aware), PWA lifecycle.
 */

import { $, toast, confirmDialog, initLightbox, initPasswordToggles } from './ui.js';
import { store } from './store.js';
import { startHistory, pushRoute, setRouteProvider, isRestoring, syncRoute, historyDepth, historyKinds } from './history.js';
import { getSession, prepareAuth, logout } from './auth.js';
// v2.38.0 — 로그인 · 새 버전에서 손으로 새로고침하지 않아도 최신 화면으로 맞춥니다.
import { loginToken, autoReload, rememberBootTab, takeBootTab } from './auto-refresh.js';
// v2.38.0 — 대표가 보낸 계약서(sent)가 있으면 직원에게 작성 안내 창을 띄웁니다.
import { checkStaffContractNotice } from './staff-contract-notice.js';
import { consumeInviteHash, inviteTab } from './invite.js';
import { createHomeView } from './views/home.js';
import { createCustomerView } from './views/customer.js';
import { createLeaderView } from './views/leader.js';
import { createAdminView } from './views/admin.js';
// v2.24.0 (#5425) — 폴더별 접근 분리: 하단 탭 · 주소 해시 · 홈 바로가기 · 뒤로가기가 모두 이 한 곳을 봅니다.
import { visibleFolders, folderAllowed, denyText, FOLDER_LABELS } from './access.js';
// v2.27.0 — 같은 코드로 세 사이트(/quote/ · /app/ · /admin/)를 엽니다.
import { SITE_MODE } from './site-mode.js';
// v2.29.0 — 3번(/manage/)은 등록된 폰·PC 에서만 열립니다.
import { enforceDeviceLock } from './device-lock.js';

const TAB_NAMES = ['home', 'customer', 'leader', 'admin'];
const TAB_TITLES = {
  home: '코리아 에코크린 · 현장 청소 기록',
  customer: '고객사 · 코리아 에코크린',
  leader: '담당팀 · 코리아 에코크린',
  admin: '관리자 · 코리아 에코크린',
};

const views = {
  home: createHomeView($('#view-home')),
  customer: createCustomerView($('#view-customer')),
  leader: createLeaderView($('#view-leader')),
  admin: createAdminView($('#view-admin')),
};

let activeTab = null;

/* ------------------------------------------------------------------ */
/* navigation                                                          */
/* ------------------------------------------------------------------ */

function paintTab(tab) {
  TAB_NAMES.forEach((name) => {
    const section = $(`#view-${name}`);
    if (section) section.hidden = name !== tab;
    const button = $(`.tab[data-tab="${name}"]`);
    if (button) button.setAttribute('aria-selected', String(name === tab));
  });
  document.title = TAB_TITLES[tab] || TAB_TITLES.home;
}

/**
 * v2.27.0 — 사이트별 탭
 *  · /app/  : 고객사 · 담당팀 (+ 부관리자에게만 관리자 폴더)
 *  · /admin/: 관리자(대표) — 고객사·담당팀 화면도 함께 열립니다
 */
function tabNamesForMode() {
  if (SITE_MODE === 'admin') return ['home', 'customer', 'leader', 'admin'];
  if (SITE_MODE === 'quote') return ['home'];
  return ['home', 'customer', 'leader', 'admin'];
}

/**
 * v2.24.0 (#5425) — 역할에 열린 폴더만 탭에 남깁니다.
 *  · 고객사 폴더: 고객사 · 최고관리자 · 부관리자
 *  · 담당팀 폴더: 팀장 · 직원 · 최고관리자 · 부관리자
 *  · 관리자 폴더: 최고관리자 · 부관리자
 */
async function updateNav(preset = undefined) {
  const session = preset === undefined ? await getSession().catch(() => null) : preset;
  const allowed = new Set(visibleFolders(session, SITE_MODE));
  TAB_NAMES.forEach((name) => {
    const button = $(`.tab[data-tab="${name}"]`);
    if (!button) return;
    // 지금 열려 있는 화면은 그대로 두고(그릴 수 있게), 나머지는 역할대로 감춥니다.
    button.hidden = !allowed.has(name) && activeTab !== name;
  });
  const leaderTab = $('.tab[data-tab="leader"]');
  if (leaderTab) leaderTab.dataset.role = session ? session.role : '';
}

export async function switchTab(tab, options = {}) {
  let name = tabNamesForMode().includes(tab) ? tab : 'home';
  const session = await getSession().catch(() => null);
  // v2.24.0 — 주소 해시(#customer) · 홈 바로가기 · 알림 등 어떤 길로 와도 폴더 권한을 먼저 봅니다.
  if (!folderAllowed(session, name, SITE_MODE)) {
    if (options.push || options.warn) {
      toast(denyText(name, session, SITE_MODE), { tone: 'error', duration: 5000 });
    }
    name = 'home';
  }
  // v2.18.4 — 사용자가 직접 옮긴 화면은 기록에 한 칸 쌓아, 뒤로가기로 되돌아옵니다.
  //  (부팅 · 뒤로가기 복원은 push 없이 그립니다.)
  if (options.push) pushRoute({ tab: name, ...(options.route || {}) });
  activeTab = name;
  paintTab(name);

  await updateNav(session);

  // 화면을 옮길 때 서버에 한 번 물어봅니다(다른 기기의 최신 내용을 곧 반영).
  if (store.remote) {
    Promise.resolve()
      .then(() => store.remote.tick())
      .catch(() => {});
  }

  try {
    await views[name].render({ siteCode: options.siteCode || '', siteId: options.siteId || '' });
  } catch (error) {
    console.error('[app] render failed', error);
    toast('화면을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.', { tone: 'error' });
  }

  window.scrollTo({ top: 0, behavior: 'instant' });
  // 화면이 다 그려진 뒤의 상태(방 안 탭 · 열어 둔 업장 …)를 기록 칸에 다시 적습니다.
  syncRoute();
}

/* ------------------------------------------------------------------ */
/* v2.27.0 — 3번 관리자 사이트는 대표만                                    */
/* ------------------------------------------------------------------ */

/** 로그인한 계정이 대표가 아니면 관리자 화면 대신 이 안내만 그립니다(로그아웃은 건드리지 않음). */
function renderAdminSiteDenied(session) {
  const section = $('#view-admin');
  if (!section) return;
  section.hidden = false;
  section.innerHTML = `
    <section class="panel folder-denied" data-admin-site-denied>
      <span class="folder-denied__badge">접근 제한</span>
      <h2>이 주소는 최고관리자(대표)만 쓸 수 있습니다</h2>
      <p>${session ? `${session.name} ${session.title || ''} 계정으로 로그인되어 있습니다.` : ''}
        관리자 사이트는 신규 계약 접수 · 도급가 · 매출 · 청소 매뉴얼을 다룹니다.
        부관리자 · 관리팀은 <strong>고객사 · 관리팀 어플</strong>에서 관리자 폴더를 써 주세요.</p>
      <button class="btn btn--quiet btn--sm" type="button" data-admin-site-logout>로그아웃</button>
    </section>`;
  const tabbar = document.querySelector('.tabbar');
  if (tabbar) tabbar.hidden = true;
  section.querySelector('[data-admin-site-logout]')?.addEventListener('click', async () => {
    await logout();
    window.location.reload();
  });
  document.body.dataset.appReady = 'true';
}

/* ------------------------------------------------------------------ */
/* v2.29.0 — 등록된 폰·PC 가 아닐 때 보여 주는 화면                     */
/* ------------------------------------------------------------------ */

function renderDeviceBlocked(gate = {}) {
  const section = $('#view-admin');
  if (!section) return;
  const tabbar = document.querySelector('.tabbar');
  if (tabbar) tabbar.hidden = true;
  // 다른 화면(홈 등)이 남아 빈 판처럼 보이지 않게 이 안내만 보여 줍니다.
  document.querySelectorAll('.view').forEach((node) => {
    if (node.id !== 'view-admin') node.hidden = true;
  });
  section.hidden = false;
  section.innerHTML = `
    <section class="panel folder-denied" data-device-blocked>
      <span class="folder-denied__badge">기기 잠금</span>
      <h2>이 기기에서는 접속할 수 없습니다</h2>
      <p>${escapeText(gate.message || '미등록 기기입니다. 등록된 대표 폰·PC에서만 접속할 수 있습니다.')}</p>
      <p class="tiny muted">
        새 폰·PC는 <strong>등록된 기기</strong>에서 [기기 잠금] → 1회용 등록 코드를 받거나,
        대기 기기로 올린 뒤 승인하면 들어올 수 있습니다.
      </p>
      <button class="btn btn--quiet btn--sm" type="button" data-device-blocked-reload>로그인 화면으로</button>
    </section>`;
  section.querySelector('[data-device-blocked-reload]')?.addEventListener('click', () => {
    logout()
      .catch(() => null)
      .then(() => window.location.reload());
  });
  document.body.dataset.appReady = 'true';
}

function escapeText(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** 지금 로그인한 대표의 기기가 아직 허용 목록에 있는지 다시 봅니다. */
async function recheckDeviceLock() {
  if (SITE_MODE !== 'admin') return true;
  const who = await getSession().catch(() => null);
  if (!who || who.role !== 'admin') return true;
  const gate = await enforceDeviceLock().catch(() => ({ ok: true }));
  if (gate.ok) return true;
  await logout().catch(() => null);
  renderDeviceBlocked(gate);
  return false;
}

/* ------------------------------------------------------------------ */
/* v2.18.4 — 뒤로가기 기록 복원                                       */
/* ------------------------------------------------------------------ */

/** 지금 보이는 화면을 기록 한 칸에 적을 모양으로 만듭니다. */
function currentRoute() {
  const name = TAB_NAMES.includes(activeTab) ? activeTab : 'home';
  const view = views[name];
  let extra = null;
  try {
    extra = view && typeof view.route === 'function' ? view.route() : null;
  } catch (error) {
    console.warn('[app] 화면 기록을 읽지 못했습니다', error);
  }
  return { tab: name, ...(extra || {}) };
}

/** 뒤로가기로 돌아온 화면을 다시 그립니다(기록을 새로 쌓지 않습니다). */
async function restoreRoute(route) {
  const saved = route || {};
  let name = tabNamesForMode().includes(saved.tab) ? saved.tab : 'home';
  // v2.24.0 — 기록에 남은 옛 화면이라도 지금 계정에 없는 폴더면 홈으로 돌립니다.
  const session = await getSession().catch(() => null);
  if (!folderAllowed(session, name, SITE_MODE)) name = 'home';
  activeTab = name;
  paintTab(name);
  updateNav(session).catch(() => {});

  const view = views[name];
  try {
    if (view && typeof view.restore === 'function') await view.restore(saved);
    else await view.render({});
  } catch (error) {
    console.error('[app] 화면을 되돌리지 못했습니다', error);
  }
  window.scrollTo({ top: 0, behavior: 'instant' });
  syncRoute();
}

function bindNavigation() {
  document.addEventListener('click', (event) => {
    const tabButton = event.target.closest('[data-tab]');
    if (tabButton) {
      event.preventDefault();
      switchTab(tabButton.dataset.tab, { push: true });
    }
  });

  document.addEventListener('kec:navigate', (event) => {
    const detail = event.detail || {};
    const nextTab = detail.tab || 'home';
    switchTab(nextTab, {
      push: true,
      route: {
        ...(nextTab === 'customer' && detail.siteCode ? { siteCode: detail.siteCode } : {}),
        ...(nextTab === 'leader' && detail.siteId ? { siteId: detail.siteId } : {}),
      },
      siteCode: detail.siteCode,
      siteId: detail.siteId,
    });
  });

  document.addEventListener('kec:session-changed', () => {
    getSession()
      .then((session) => {
        updateNav(session);
        // 로그아웃 · 역할 변경으로 지금 폴더가 닫혔으면 홈으로 나갑니다.
        if (activeTab && activeTab !== 'home' && !folderAllowed(session, activeTab, SITE_MODE)) {
          switchTab('home');
          return;
        }
        if (activeTab === 'admin') views.admin.render();
        if (activeTab === 'leader') views.leader.render();
        if (activeTab === 'customer') views.customer.render();
      })
      .catch(() => null);
  });

  window.addEventListener('hashchange', () => {
    // 앱이 이미 열려 있는 상태에서 초대 링크를 눌러도 그 화면으로 이동합니다.
    const invite = consumeInviteHash(window.location.hash);
    if (invite) {
      switchTab(inviteTab(invite), { push: true });
      return;
    }
    // v2.18.4 — 뒤로가기로 주소(#탭)가 바뀐 것은 이미 화면을 되돌렸으므로 다시 그리지 않습니다.
    if (isRestoring()) return;
    const name = window.location.hash.replace('#', '');
    if (TAB_NAMES.includes(name) && name !== activeTab) switchTab(name, { push: true, warn: true });
  });

  // Arrow keys move between the visible tabs (role="tablist").
  document.addEventListener('keydown', (event) => {
    if (!event.target.closest('.tabbar')) return;
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const visible = Array.from(document.querySelectorAll('.tab')).filter((tab) => !tab.hidden);
    const names = visible.map((tab) => tab.dataset.tab);
    const index = Math.max(0, names.indexOf(activeTab));
    const next = event.key === 'ArrowRight' ? (index + 1) % names.length : (index - 1 + names.length) % names.length;
    switchTab(names[next], { push: true });
    $(`#tab-${names[next]}`)?.focus({ preventScroll: true });
  });

  window.addEventListener('online', () => setNetworkPill(true));
  window.addEventListener('offline', () => setNetworkPill(false));
  setNetworkPill(navigator.onLine);
}

function setNetworkPill(online) {
  const pill = $('#net-pill');
  if (!pill) return;
  pill.hidden = !!online;
}

/* ------------------------------------------------------------------ */
/* 서버 동기화 상태 표시 (무료 Supabase)                                */
/* ------------------------------------------------------------------ */

const SYNC_LABELS = {
  synced: '서버 연결됨',
  syncing: '동기화 중…',
  offline: '오프라인 저장',
  error: '동기화 지연',
  login: '로그인 필요',
  local: '기기 저장',
};

function bindSyncStatus() {
  const pill = $('#sync-pill');
  const remote = store.remote;
  document.documentElement.dataset.sync = remote ? remote.status : 'local';
  // v2.26.0 (#5736) — 서버가 권한 때문에 거절한 변경(403)을 조용히 버리지 않고 알립니다.
  document.addEventListener('kec:sync-denied', (event) => {
    const count = (event.detail && event.detail.count) || 0;
    if (!count) return;
    toast(`서버가 권한 밖 변경 ${count}건을 거절했습니다 — 대표 계정으로 다시 로그인해 확인해 주세요.`, {
      tone: 'error',
      duration: 10000,
    });
  });
  if (!pill) return;
  if (!remote) {
    pill.hidden = true;
    return;
  }
  pill.hidden = false;
  const paint = ({ status }) => {
    pill.dataset.status = status;
    pill.textContent = SYNC_LABELS[status] || '동기화';
    pill.title = remote.message || '다른 기기와 자동으로 맞춥니다.';
    document.documentElement.dataset.sync = status;
  };
  remote.onStatus(paint);
  paint({ status: remote.status });

  // 다른 기기의 변경이 들어오면 지금 화면을 다시 그릴 수 있게 알려 줍니다.
  document.addEventListener('kec:remote-change', (event) => {
    const count = (event.detail && event.detail.count) || 0;
    if (!count || activeTab === 'customer') return; // 고객 방은 store 알림으로 이미 갱신됩니다
    toast(`다른 기기에서 ${count}건이 반영되었습니다.`, {
      actionLabel: '새로고침',
      duration: 7000,
      onAction: () => {
        if (activeTab && views[activeTab]) views[activeTab].render();
      },
    });
  });
}

/* ------------------------------------------------------------------ */
/* PWA: install prompt + service worker                                */
/* ------------------------------------------------------------------ */

let deferredInstall = null;

function bindInstallPrompt() {
  const button = $('#install-btn');
  if (!button) return;

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredInstall = event;
    button.hidden = false;
  });

  button.addEventListener('click', async () => {
    if (!deferredInstall) return;
    button.disabled = true;
    try {
      deferredInstall.prompt();
      const choice = await deferredInstall.userChoice;
      if (choice && choice.outcome === 'accepted') {
        toast('홈 화면에 앱을 추가했습니다.');
        button.hidden = true;
      }
    } finally {
      deferredInstall = null;
      button.disabled = false;
    }
  });

  window.addEventListener('appinstalled', () => {
    deferredInstall = null;
    button.hidden = true;
    toast('코리아 에코크린 앱이 설치되었습니다.');
  });

  if (window.matchMedia('(display-mode: standalone)').matches) button.hidden = true;
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol === 'file:') return;

  // v2.38.0 — 처음 방문(아직 컨트롤러 없음)에는 첫 설치·claim 으로 화면을 새로고침하지 않습니다.
  const controllerAtBoot = !!navigator.serviceWorker.controller;
  const shellReloadAllowedAt = controllerAtBoot ? 0 : Date.now() + 10000;
  const reloadForNewShell = (token) => {
    if (Date.now() < shellReloadAllowedAt) return false;
    return autoReload(token, { reason: 'shell' });
  };

  // 새 워커가 활성화되면(=새 앱 셸) 손으로 [새로고침]을 누르지 않아도 최신 화면으로 넘어갑니다.
  navigator.serviceWorker.addEventListener('message', (event) => {
    const data = (event && event.data) || {};
    if (data.type !== 'KEC_SHELL' || !data.version) return;
    reloadForNewShell(`sw:${data.version}`);
  });

  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // 한 화면에서 두 번 넘어가지 않게 합니다(무한 새로고침 방지).
    if (reloading) return;
    reloading = true;
    reloadForNewShell('sw:controller');
  });

  window.addEventListener('load', async () => {
    try {
      const registration = await navigator.serviceWorker.register('sw.js', { scope: './', updateViaCache: 'none' });

      // 이미 대기 중인 새 버전이 있으면 누르지 않아도 바로 넘어가게 합니다.
      if (registration.waiting) registration.waiting.postMessage({ type: 'SKIP_WAITING' });

      registration.addEventListener('updatefound', () => {
        const worker = registration.installing;
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          // 설치가 끝나면 대기시키지 않고 바로 활성화 → controllerchange → 자동 새로고침
          if (worker.state === 'installed') worker.postMessage({ type: 'SKIP_WAITING' });
        });
      });

      // 앱을 켜 둔 채로도 새 배포를 찾아냅니다(예전에는 앱을 꿐다 켜야 알았습니다).
      const checkUpdate = () => registration.update().catch(() => null);
      window.setTimeout(checkUpdate, 4000);
      window.setInterval(checkUpdate, 10 * 60 * 1000);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') checkUpdate();
      });
    } catch (error) {
      console.warn('[app] service worker registration failed', error);
    }
  });
}

/* ------------------------------------------------------------------ */
/* v2.38.0 — 로그인하면 새로고침 자동으로                               */
/* ------------------------------------------------------------------ */

/** 지금 화면을 다시 그립니다(새로고침 없이 서버 최신 자료만 반영). */
function refreshActiveView() {
  if (!activeTab || !views[activeTab]) return;
  try {
    Promise.resolve(views[activeTab].render()).catch(() => null);
  } catch (error) {
    console.warn('[app] 화면을 다시 그리지 못했습니다', error);
  }
}

/**
 * 로그인(수동 · 자동 로그인 포함) → 최신 앱 셸로 **한 번** 자동 새로고침.
 *  · 같은 로그인으로는 두 번 새로고침하지 않습니다(sessionStorage 1회 가드).
 *  · 이미 새로고침한 경우(가드)에는 서버 최신 자료만 받아 지금 화면에 바로 반영합니다.
 */
function bindLoginRefresh() {
  document.addEventListener('kec:login', (event) => {
    const detail = (event && event.detail) || {};
    const token = loginToken(detail);
    if (!token) return;
    // 로그인한 탭을 기억해 두고, 새로고침한 뒤 그 화면으로 돌아옵니다.
    rememberBootTab(activeTab || 'home');
    if (autoReload(token, { reason: 'login' })) return;
    store
      .refreshFromServer({ force: true })
      .then(() => refreshActiveView())
      .catch(() => null);
  });

  // 계약서 저장 · 서명 뒤처럼 화면을 다시 그려야 할 때(창 안에서 바뀐 내용 반영).
  document.addEventListener('kec:refresh-view', () => refreshActiveView());
}

/* ------------------------------------------------------------------ */
/* boot                                                                */
/* ------------------------------------------------------------------ */

async function boot() {
  initLightbox();
  initPasswordToggles();
  bindNavigation();
  bindInstallPrompt();
  bindSyncStatus();
  // v2.38.0 — 로그인하면 손으로 새로고침하지 않아도 최신 화면·자료로 맞춥니다.
  bindLoginRefresh();
  registerServiceWorker();

  // 모두싸인형 초대 링크(#invite=S-…)로 들어오면 그 코드의 입장 화면을 먼저 엽니다.
  const inviteCode = consumeInviteHash(window.location.hash);

  // 2번(/app/)에서는 등록 전 업장을 목록에서 감춥니다. 3번(/admin/)은 접수 대기까지 모두 봅니다.
  store.siteMode = SITE_MODE === 'admin' ? 'admin' : 'app';

  try {
    await store.init();
  } catch (error) {
    console.error('[app] store init failed', error);
    toast('저장소를 열지 못했습니다. 시크릿 모드에서는 일부 기능이 제한됩니다.', { tone: 'error', duration: 6000 });
  }

  // v2.22.0 — 부관리자(본부장) 권한 목록을 먼저 읽어 둡니다(화면은 동기 값으로 그립니다).
  try {
    await store.loadRolePermissions();
  } catch (error) {
    console.warn('[app] 권한 목록을 읽지 못했습니다', error);
  }

  // v2.22.0 — 실패한 구글 드라이브 자동 백업이 남아 있으면 조용히 다시 올립니다.
  try {
    const { flushAutoBackupQueue } = await import('./drive-auto.js');
    flushAutoBackupQueue().catch(() => null);
  } catch (error) {
    /* 자동 백업은 보고 저장을 막지 않습니다 */
  }

  // v2.16.0 — 기기에 남은 로그인을 서버 세션과 맞춥니다(없으면 로그인 화면).
  try {
    await prepareAuth();
  } catch (error) {
    console.warn('[app] 세션 준비 실패', error);
  }
  // v2.25.0 (#5560) — 서버 토큰만 사라졌을 때: 화면은 그대로 쓰되, 다시 로그인하면 서버와 맞춘다고 한 번 알립니다.
  if (store.reauthRequired) {
    toast('로그인은 그대로 유지됩니다. 서버 동기화만 잠시 멈춰 있어요 — [로그아웃] 후 다시 로그인하면 서버와 바로 맞춰집니다.', {
      duration: 8000,
    });
  }

  // v2.25.0 (#5560) — 사용자가 [로그아웃]을 누를 때까지 자동 로그인 유지:
  //  앱을 오래 켜 두어도 토큰을 미리 갱신하고, 화면으로 돌아올 때도 한 번 더 맞춥니다.
  const keepSessionFresh = () => {
    try {
      const auth = store.auth;
      if (!auth || typeof auth.ensureFresh !== 'function') return;
      if (!auth.hasSession || !auth.hasSession()) return;
      Promise.resolve(auth.ensureFresh()).catch(() => null);
    } catch (error) {
      /* 토큰 갱신 실패는 화면을 막지 않습니다. */
    }
  };
  setInterval(keepSessionFresh, 20 * 60 * 1000);
  setInterval(() => {
    recheckDeviceLock().catch(() => null);
  }, 20 * 60 * 1000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      keepSessionFresh();
      recheckDeviceLock().catch(() => null);
    }
  });

  // v2.27.0 — 3번 관리자 사이트: 대표가 아닌 계정이 열면 안내만 보여 줍니다.
  if (SITE_MODE === 'admin') {
    const who = await getSession().catch(() => null);
    if (who && who.role !== 'admin') {
      renderAdminSiteDenied(who);
      return;
    }
    // v2.29.0 — 등록된 폰·PC 가 아니면 세션을 끝내고 안내만 보여 줍니다.
    if (who && who.role === 'admin') {
      const gate = await enforceDeviceLock().catch(() => ({ ok: true }));
      if (!gate.ok) {
        await logout().catch(() => null);
        renderDeviceBlocked(gate);
        return;
      }
    }
  }

  const fromHash = window.location.hash.replace('#', '');
  // v2.27.0 — 3번 관리자 사이트는 관리자 화면에서 시작합니다.
  const defaultTab = SITE_MODE === 'admin' ? 'admin' : 'home';
  let initial = inviteCode ? inviteTab(inviteCode) : tabNamesForMode().includes(fromHash) ? fromHash : defaultTab;
  // v2.38.0 — 로그인 자동 새로고침으로 다시 열렸을 때는 로그인하던 탭으로 돌아옵니다.
  const rememberedTab = takeBootTab();
  if (!inviteCode && !tabNamesForMode().includes(fromHash) && tabNamesForMode().includes(rememberedTab)) {
    initial = rememberedTab;
  }
  // v2.24.0 — 처음 열 때도 폴더 권한을 먼저 봅니다(#customer · #leader 직접 입력 포함).
  const bootSession = await getSession().catch(() => null);
  if (!folderAllowed(bootSession, initial, SITE_MODE)) {
    if (tabNamesForMode().includes(fromHash) && fromHash !== 'home') toast(denyText(fromHash, bootSession, SITE_MODE), { tone: 'error', duration: 5000 });
    initial = defaultTab;
  }
  await switchTab(initial);

  // v2.18.4 — 첫 화면을 기록에 적고, 뒤로가기 감시를 시작합니다.
  setRouteProvider(currentRoute);
  startHistory({
    applyRoute: restoreRoute,
    onExitToast: (message) => toast(message, { duration: 2000 }),
    // v2.32.0 — 첫 화면에서 뒤로가기: 바로 닫지 않고 나갈지 물어봅니다(안드로이드 하드웨어 뒤로가기 포함).
    onExitConfirm: () =>
      confirmDialog({
        title: '앱에서 나가시겠습니까?',
        message: '지금 나가면 작성 중인 화면은 그대로 남습니다. 계속 쓰시려면 [남기기] 를 눌러 주세요.',
        confirmLabel: '나가기',
        cancelLabel: '남기기',
      }),
  });

  document.body.dataset.appReady = 'true';
  document.documentElement.dataset.store = store.adapterName;
  document.documentElement.dataset.sync = store.remote ? store.remote.status : 'local';

  // v2.38.0 — 대표가 계약서를 보내(서명 대기 sent) 두었다면 직원에게 작성 안내 창을 띄웁니다.
  //  · 체결(signed) · 무효(void) 계약서에는 뜨지 않습니다(store.listStaffContracts + pickPendingContract).
  //  · [확인]을 누르면 그 계약서가 바로 열립니다.
  checkStaffContractNotice({ session: bootSession }).catch(() => null);

  // Keep the customer room fresh when a report is added elsewhere in the app.
  store.subscribe(() => {
    if (activeTab === 'customer') views.customer.render();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (activeTab === 'customer' || activeTab === 'leader') views[activeTab].render();
    // 앱으로 돌아올 때도 매출 자료를 한 번 더 맞춥니다(3분에 한 번).
    import('./revenue-sync.js').then((mod) => mod.syncRevenue()).catch(() => null);
  });

  // v2.36.0 — 대표가 앱을 열면 등록된 업장·계약 금액을 홈페이지 관리자 통계로 보냅니다.
  //  (앱 화면과 관계없이 조용히 돌고, 실패해도 앱 사용에 지장이 없습니다.)
  import('./revenue-sync.js')
    .then((mod) => mod.syncRevenueOnBoot())
    .catch(() => null);
}

boot();

/* Tiny debug handle for local testing in the console. */
window.__kec = {
  store,
  views,
  switchTab,
  history: { depth: historyDepth, kinds: historyKinds },
};
