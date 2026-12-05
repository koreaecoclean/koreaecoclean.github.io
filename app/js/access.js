/**
 * js/access.js — 폴더(방)별 접근 분리 (v2.24.0 · #5425)
 *
 *  · 고객사 폴더  — 고객사 계정 + 관리자(최고관리자 · 부관리자)
 *  · 담당팀 폴더  — 담당팀(팀장 · 직원) + 관리자(최고관리자 · 부관리자)
 *  · 관리자 폴더  — 최고관리자 · 부관리자
 *
 *  화면(하단 탭 · 홈 바로가기 · 주소 해시 · 뒤로가기 기록)이 모두 이 한 곳을 보고
 *  판단합니다. 한 곳만 막으면 다른 길로 열리기 때문입니다.
 *
 *  로그인 전(세션 없음)에는 세 폴더의 **입구(로그인 화면)** 만 열립니다 —
 *  자료는 로그인해야 열리므로 세션 없음은 허용으로 둡니다.
 */

export const FOLDER_LABELS = {
  home: '홈',
  customer: '고객사',
  leader: '담당팀',
  admin: '관리자',
};

/** 최고관리자(대표)입니까? */
export function isCeoSession(session) {
  return !!session && session.role === 'admin';
}

/** 관리자(최고관리자 · 부관리자)입니까? 부관리자는 leader 계정 + canManageStaff 입니다. */
export function isOfficeSession(session) {
  return !!session && (session.role === 'admin' || (session.role === 'leader' && !!session.canManageStaff));
}

/** 고객사 폴더 — 고객사 계정 · 최고관리자 · 부관리자만. 일반 팀장·직원은 어떤 경로로도 못 봅니다. */
export function canSeeCustomerFolder(session) {
  if (!session) return true;
  return session.role === 'customer' || isOfficeSession(session);
}

/** 담당팀 폴더 — 팀장 · 직원 · 최고관리자 · 부관리자만. 고객사 계정은 못 봅니다. */
export function canSeeStaffFolder(session) {
  if (!session) return true;
  return session.role === 'leader' || session.role === 'admin';
}

/** 관리자 폴더 — 최고관리자 · 부관리자만. 로그인 전에는 입구(로그인 화면)만 열립니다. */
export function canSeeAdminFolder(session) {
  if (!session) return true;
  return isOfficeSession(session);
}

/**
 * v2.27.0 — 사이트별 폴더
 *  · app  : 2번 고객사·관리팀 어플. v2.28.0부터 대표도 관리자 폴더(4번째 탭)를 씁니다
 *           — 현장 매출현황 관리 · 직원관리 · 현장 운영. 부관리자(본부장) 권한은 그대로입니다.
 *           (신규 계약 접수 · 매뉴얼 수정은 3번 관리자 사이트 전용)
 *  · admin: 3번 관리자 사이트 — 최고관리자(대표)만. 대표는 고객사·담당팀 화면도 함께 봅니다.
 *  · quote: 견적서·계약서 사이트는 이 폴더들을 쓰지 않습니다.
 */
export function visibleFolders(session, mode = 'app') {
  if (mode === 'admin') {
    if (isCeoSession(session)) return ['home', 'customer', 'leader', 'admin'];
    // 로그인 전에는 입구(대표 로그인 화면) 하나만 — 다른 계정이 들어오면 화면이 바뀝니다.
    return session ? [] : ['admin'];
  }
  const folders = ['home'];
  if (canSeeCustomerFolder(session)) folders.push('customer');
  if (canSeeStaffFolder(session)) folders.push('leader');
  // v2.28.0 — 관리자 하단 탭은 로그인한 관리자(대표 · 부관리자)에게 엽니다.
  //  대표는 2번에서 현장 매출현황 · 직원관리를 보고, 계약 접수·매뉴얼은 3번에서 합니다.
  //  로그인 전에는 입구(로그인 화면)만 열어 둡니다(예전과 같이).
  if (canSeeAdminFolder(session)) folders.push('admin');
  return folders;
}

/** 그 폴더가 이 계정에 열려 있습니까? */
export function folderAllowed(session, folder, mode = 'app') {
  if (!visibleFolders(session, mode).includes(folder)) return false;
  if (folder === 'home') return true;
  if (folder === 'customer') return canSeeCustomerFolder(session);
  if (folder === 'leader') return canSeeStaffFolder(session);
  if (folder === 'admin') return mode === 'admin' ? (isCeoSession(session) || !session) : canSeeAdminFolder(session);
  return false;
}

/** 막힌 폴더를 열려 할 때 보여 줄 한 줄. */
export function denyText(folder, session, mode = 'app') {
  if (folder === 'customer') {
    return '고객사 폴더는 고객사와 관리자(최고관리자 · 부관리자)만 볼 수 있습니다.';
  }
  if (folder === 'leader') {
    return '담당팀 폴더는 담당팀(팀장 · 직원)과 관리자만 볼 수 있습니다.';
  }
  if (folder === 'admin') {
    if (mode === 'admin') return '관리자 사이트는 최고관리자(대표)만 사용할 수 있습니다.';
    return '매출 · 도급가 · 청소 매뉴얼은 최고관리자(대표) 관리자 사이트에서 확인합니다.';
  }
  return '이 화면을 볼 수 있는 권한이 없습니다.';
}

/** 막힌 폴더 화면 — 다른 폴더로 돌아가는 단추 하나만 남깁니다. */
export function folderDeniedTemplate(folder, options = {}) {
  const label = FOLDER_LABELS[folder] || '이';
  const backTab = options.backTab || 'home';
  const backLabel = options.backLabel || '홈으로';
  return `
    <section class="panel folder-denied" data-folder-denied="${folder}">
      <span class="folder-denied__badge">접근 제한</span>
      <h2>${escText(label)} 폴더는 열 수 없습니다</h2>
      <p>${escText(denyText(folder, options.session || null))}</p>
      <button class="btn btn--primary btn--sm" type="button" data-tab="${backTab}">${escText(backLabel)}</button>
    </section>`;
}

function escText(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
