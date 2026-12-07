/**
 * history.js — 휴대폰 「뒤로가기」 처리 (v2.18.4)
 *
 * 왜 필요한가
 *  - 이 앱은 한 장짜리 페이지(PWA)입니다. 그래서 뒤로가기를 누르면 앱 안에서
 *    돌아가는 대신 브라우저가 앱을 닫거나 이전 사이트로 나가 버렸습니다.
 *    (대표 요청: "어플에서 뒤로가기하면 화면이 꺼지는데 / 꺼지지않고 이전화면으로")
 *
 * 무엇을 하는가
 *  1) 창(사진 크게 보기 · 서식 시트 · 서명창 · 확인창 · 처음 상태 사진 시트)이 열려 있으면
 *     뒤로가기는 그 창만 닫습니다.
 *  2) 화면(탭 · 하위 화면)을 옮길 때마다 기록을 한 칸씩 쌓아 두고, 뒤로가기가 오면
 *     직전 화면으로 되돌립니다.
 *  3) 더 돌아갈 곳이 없는 첫 화면에서는 "한 번 더 누르면 앱이 종료됩니다"를 띄우고,
 *     2초 안에 다시 누를 때만 실제로 앱을 나갑니다.
 *
 * 기록 한 칸의 종류
 *  - base   : 앱을 처음 연 화면. 여기까지 물러나면 종료 방지 안내가 나옵니다.
 *  - guard  : base 바로 위에 두는 빈 칸. 뒤로가기를 한 번 받아 주는 역할입니다.
 *  - screen : 탭 · 하위 화면으로 옮긴 기록(그때 보던 화면의 route 를 담습니다).
 *  - overlay: 열린 창. 닫히면 그 칸도 함께 없어집니다.
 */

const EXIT_MESSAGE = '한 번 더 누르면 앱이 종료됩니다.';
const EXIT_WINDOW_MS = 2000;

/** history 에 쌓인 기록(화면 순서대로). */
let stack = [];
let seq = 0;
let started = false;
/** 뒤로가기로 화면을 되돌리는 중인지(그 사이 hashchange 는 무시합니다). */
let restoring = false;
/** 종료 방지 안내를 띄운 시각. */
let lastExitAt = 0;
/** 우리가 스스로 부른 history.back() 의 수(뒤로가기와 구분하기 위해). */
let pendingBacks = 0;
let routeProvider = () => ({ tab: 'home' });
let routeApplier = async () => {};
let exitToast = () => {};
/** v2.32.0 — 첫 화면에서 뒤로가기: «앱에서 나가시겠습니까?» 확인 창 */
let exitConfirm = null;

function nextId() {
  seq += 1;
  return `kec-${seq}`;
}

function stateOf(entry) {
  return { kec: true, id: entry.id, kind: entry.kind, route: entry.route || null };
}

function urlFor(route) {
  const base = `${window.location.pathname}${window.location.search}`;
  const tab = route && route.tab ? String(route.tab) : '';
  return tab ? `${base}#${tab}` : base;
}

function sameRoute(a, b) {
  if (!a || !b) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    if (String(a[key] ?? '') !== String(b[key] ?? '')) return false;
  }
  return true;
}

/* ------------------------------------------------------------------ */
/* 시작                                                                */
/* ------------------------------------------------------------------ */

export function setRouteProvider(provider) {
  if (typeof provider === 'function') routeProvider = provider;
}

/**
 * 앱 첫 화면이 그려진 뒤에 한 번 부릅니다.
 * @param {{ applyRoute?: (route:object)=>any, onExitToast?: (message:string)=>void }} options
 */
export function startHistory(options = {}) {
  if (started) return false;
  started = true;
  if (typeof options.applyRoute === 'function') routeApplier = options.applyRoute;
  if (typeof options.onExitToast === 'function') exitToast = options.onExitToast;
  if (typeof options.onExitConfirm === 'function') exitConfirm = options.onExitConfirm;
  try {
    if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';
  } catch (error) {
    /* 오래된 브라우저 — 무시 */
  }

  const base = { id: nextId(), kind: 'base', route: routeProvider() };
  window.history.replaceState(stateOf(base), '', urlFor(base.route));
  stack = [base];
  armGuard();
  window.addEventListener('popstate', onPopState);
  return true;
}

/** base 바로 위에 빈 칸(guard)을 다시 둡니다. */
function armGuard() {
  const base = stack[stack.length - 1];
  if (base && base.kind === 'base') {
    base.route = routeProvider();
    try {
      window.history.replaceState(stateOf(base), '', urlFor(base.route));
    } catch (error) {
      /* 무시 */
    }
  }
  const guard = { id: nextId(), kind: 'guard', route: routeProvider() };
  window.history.pushState(stateOf(guard), '', urlFor(guard.route));
  stack.push(guard);
}

/* ------------------------------------------------------------------ */
/* 쌓기                                                                */
/* ------------------------------------------------------------------ */

/**
 * 화면(탭 · 하위 화면)을 옮길 때 부릅니다. ** state 를 바꾸기 전에 ** 부르세요.
 * (지금 화면은 지금 기록 칸에 적어 두고, 새 화면을 새 칸으로 쌓습니다.)
 * @returns {boolean} 새 칸을 쌓았으면 true
 */
export function pushRoute(nextRoute) {
  if (!started || !nextRoute) return false;
  let top = stack[stack.length - 1];
  if (!top) return false;
  if (top.kind === 'overlay') return false; // 창이 열려 있으면 화면 기록은 그대로 둡니다.
  if (top.kind === 'base') {
    armGuard();
    top = stack[stack.length - 1];
  }
  const current = routeProvider();
  if (sameRoute(current, nextRoute)) return false;
  top.route = current;
  try {
    window.history.replaceState(stateOf(top), '', urlFor(current));
  } catch (error) {
    /* 무시 */
  }
  const entry = { id: nextId(), kind: 'screen', route: { ...nextRoute } };
  window.history.pushState(stateOf(entry), '', urlFor(entry.route));
  stack.push(entry);
  return true;
}

/**
 * 창(라이트박스 · 시트 · 서명창 · 확인창 · 사진 시트)을 열 때 부릅니다.
 * @param {string} key 같은 창을 두 번 쌓지 않기 위한 이름
 * @param {() => void} close 뒤로가기로 닫을 때 부를 함수(화면에서 직접 닫는 것과 같아야 합니다)
 */
export function pushOverlay(key, close) {
  if (!started || !key) return false;
  let top = stack[stack.length - 1];
  if (top && top.kind === 'overlay' && top.key === key && !top.spent) {
    if (typeof close === 'function') top.close = close;
    return false;
  }
  if (top && top.kind === 'base') {
    armGuard();
    top = stack[stack.length - 1];
  }
  const entry = {
    id: nextId(),
    kind: 'overlay',
    key,
    close: typeof close === 'function' ? close : null,
    route: null,
    spent: false,
  };
  window.history.pushState(stateOf(entry), '');
  stack.push(entry);
  return true;
}

/**
 * 창을 화면에서 닫았을 때(닫기 단추 · 저장 후 자동 닫힘) 그 기록 칸을 없앱니다.
 * 뒤로가기로 닫히는 중이면 아무것도 하지 않습니다.
 */
export function overlayClosed(key) {
  if (!started || restoring) return;
  for (let index = stack.length - 1; index >= 0; index -= 1) {
    const entry = stack[index];
    if (entry.kind !== 'overlay' || entry.key !== key || entry.spent) continue;
    entry.spent = true;
    if (index === stack.length - 1) {
      stack.pop();
      scheduleBack();
    }
    return;
  }
}

function scheduleBack() {
  pendingBacks += 1;
  window.setTimeout(() => {
    try {
      window.history.back();
    } catch (error) {
      pendingBacks = Math.max(0, pendingBacks - 1);
    }
  }, 0);
}

/* ------------------------------------------------------------------ */
/* 뒤로가기                                                            */
/* ------------------------------------------------------------------ */

function onPopState(event) {
  const cleanup = pendingBacks > 0;
  if (cleanup) pendingBacks -= 1;

  const state = (event && event.state) || {};
  let index = state && state.id ? stack.findIndex((entry) => entry.id === state.id) : -1;
  if (index < 0) index = 0;

  const removed = stack.slice(index + 1);
  stack = stack.slice(0, index + 1);
  const target = stack[index];

  restoring = true;
  try {
    // 위에 열려 있던 창부터 닫습니다(맨 위 → 아래).
    for (let i = removed.length - 1; i >= 0; i -= 1) {
      const entry = removed[i];
      if (entry.kind === 'overlay' && !entry.spent && typeof entry.close === 'function') {
        try {
          entry.close();
        } catch (error) {
          console.warn('[history] 창을 닫지 못했습니다', error);
        }
      }
    }

    if (!target) return;

    // 이미 닫힌 창의 흔적이면 한 칸 더 물러납니다(보이는 변화는 없습니다).
    if (target.spent) {
      scheduleBack();
      return;
    }

    if (cleanup) {
      // 우리가 창을 닫으면서 되돌린 이동 — 화면은 그대로 둡니다.
      if (target.kind === 'base') armGuard();
      return;
    }

    // 같은 화면이면 다시 그리지 않습니다(창만 닫힌 경우 — 화면이 깜빡이지 않게).
    if (target.route && !sameRoute(target.route, safeRoute())) applyRoute(target.route);

    if (target.kind === 'base') handleExit();
  } finally {
    // hashchange 는 popstate 뒤에 옵니다. 그때 탭을 다시 그리지 않도록 잠깐 잠급니다.
    window.setTimeout(() => {
      restoring = false;
    }, 120);
  }
}

function applyRoute(route) {
  try {
    const outcome = routeApplier(route);
    if (outcome && typeof outcome.catch === 'function') {
      outcome.catch((error) => console.warn('[history] 화면을 되돌리지 못했습니다', error));
    }
  } catch (error) {
    console.warn('[history] 화면을 되돌리지 못했습니다', error);
  }
}

function safeRoute() {
  try {
    return routeProvider();
  } catch (error) {
    return null;
  }
}

/**
 * 지금 화면을 기록 칸에 다시 적어 둡니다.
 * (화면을 그린 뒤 상태가 정해졌을 때 — 예: 고객사 방에서 어느 업장을 보는지)
 */
export function syncRoute() {
  if (!started) return false;
  const top = stack[stack.length - 1];
  if (!top || top.kind === 'overlay') return false;
  const route = safeRoute();
  if (!route || sameRoute(top.route, route)) return false;
  top.route = route;
  try {
    window.history.replaceState(stateOf(top), '', urlFor(route));
  } catch (error) {
    return false;
  }
  return true;
}

/**
 * 첫 화면에서 뒤로가기 — v2.32.0 부터는 곧바로 앱을 닫지 않고
 * «앱에서 나가시겠습니까?» 확인 창을 띄워 나갈지 / 남을지 고르게 합니다.
 * (확인 창이 없으면 예전처럼 2초 안에 다시 눌러야 나갑니다.)
 */
async function handleExit() {
  if (exitConfirm) {
    armGuard();
    let leave = false;
    try {
      leave = !!(await exitConfirm());
    } catch (error) {
      leave = false;
    }
    if (!leave) return;
    // 나가기 — 설치형 앱(PWA)에서는 창이 닫히고, 브라우저에서는 이전 화면으로 물러납니다.
    try {
      window.close();
    } catch (error) {
      /* 무시 */
    }
    window.setTimeout(() => {
      if (!document.hidden) {
        try {
          window.history.go(-2);
        } catch (error) {
          /* 무시 */
        }
      }
    }, 260);
    window.setTimeout(() => {
      if (!document.hidden) {
        try {
          exitToast('앱을 닫으려면 폰의 홈 버튼을 눌러 주세요.');
        } catch (error) {
          /* 무시 */
        }
      }
    }, 700);
    return;
  }
  const now = Date.now();
  if (now - lastExitAt <= EXIT_WINDOW_MS) {
    lastExitAt = 0;
    window.history.back();
    return;
  }
  lastExitAt = now;
  try {
    exitToast(EXIT_MESSAGE);
  } catch (error) {
    console.warn('[history] 안내를 띄우지 못했습니다', error);
  }
  armGuard();
}

/* ------------------------------------------------------------------ */
/* 조회                                                                */
/* ------------------------------------------------------------------ */

/** 앱 안에서 돌아갈 곳이 있으면 뒤로갑니다(없으면 false). */
export function goBack() {
  if (!canGoBack()) return false;
  window.history.back();
  return true;
}

export function canGoBack() {
  if (!started) return false;
  const top = stack[stack.length - 1];
  if (!top) return false;
  if (top.kind === 'overlay' || top.kind === 'screen') return true;
  return stack.length > 2;
}

/** 뒤로가기로 화면을 되돌리는 중인지 — 그 사이 hashchange 는 무시합니다. */
export function isRestoring() {
  return restoring || pendingBacks > 0;
}

/** 시험용 — 지금 쌓인 기록 수. */
export function historyDepth() {
  return stack.length;
}

/** 시험용 — 기록 칸의 종류 목록. */
export function historyKinds() {
  return stack.map((entry) => entry.kind + (entry.key ? `:${entry.key}` : ''));
}
