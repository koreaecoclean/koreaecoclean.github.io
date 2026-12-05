/**
 * js/site-mode.js — 지금 열려 있는 사이트 (v2.27.0)
 *
 * 코리아 에코크린은 같은 코드·같은 서버(Supabase)를 쓰는 세 사이트로 나뉩니다.
 *
 *   quote : 1번 견적서 · 계약서      /quote/    대표(최고관리자) + 고객사 미팅용
 *   app   : 2번 고객사 · 관리팀 어플  /app/      대표 · 부관리자 · 관리팀 · 고객사
 *   admin : 3번 관리자 · 매출 · 매뉴얼 /manage/   최고관리자(대표) 전용
 *
 * 각 사이트의 index.html 이 <html data-site-mode="…"> 로 알려 줍니다.
 * 주소로도 한 번 더 판단합니다(파일을 직접 열거나 data 속성이 빠졌을 때).
 */

const PATH_MODES = [
  { mode: 'admin', test: /\/(?:manage|admin-app)(\/|$)/ },
  { mode: 'quote', test: /\/quote(\/|$)/ },
  { mode: 'app', test: /\/app(\/|$)/ },
];

/** 지금 사이트 — 'app' · 'admin' · 'quote' */
export function detectSiteMode() {
  try {
    const attr = document.documentElement.dataset.siteMode;
    if (attr === 'app' || attr === 'admin' || attr === 'quote') return attr;
    const path = window.location.pathname;
    const hit = PATH_MODES.find((row) => row.test.test(path));
    if (hit) return hit.mode;
  } catch (error) {
    /* 파일로 열었거나 아주 오래된 브라우저 */ 
  }
  return 'app';
}

export const SITE_MODE = detectSiteMode();

export const SITE_LABELS = {
  quote: '견적서 · 계약서',
  app: '고객사 · 관리팀 어플',
  admin: '관리자 · 매출 · 매뉴얼',
};

/** 사이트 사이의 주소. 3번(admin)은 대표만 주소를 알고, 1·2번 화면에는 링크를 두지 않습니다. */
export const SITE_URLS = {
  quote: '../quote/',
  app: '../app/',
  admin: '../manage/',
  homepage: 'https://koreaecoclean.github.io/',
};

/** 이 사이트가 그 폴더(탭)를 쓰는가 — 모드별 기본 폴더. */
export function modeUsesFolder(mode, folder) {
  if (mode === 'admin') return folder === 'admin';
  if (mode === 'quote') return false;
  return folder === 'home' || folder === 'customer' || folder === 'leader' || folder === 'admin';
}
