/**
 * staff-contract-notice.js — v2.38.0
 *
 *  「대표가 계약서 요청을 누르면 직원 로그인 시 계약서 작성 안내 새 창 + 확인 시 계약서 자동 연결」
 *  (대표 지시)
 *
 *  · 대표가 [직원에게 계약서 발송] 을 눌러 **서명 대기(sent)** 가 된 계약서가 있으면,
 *    직원이 앱에 들어올 때(로그인 · 자동 로그인 · 다시 열기) 계약서 작성 안내 창을 띄웁니다.
 *  · [확인] 을 누르면 창이 닫히고 그 계약서가 바로 열립니다(openStaffContractSheet).
 *  · 이미 체결(signed) · 무효(void) · 작성 중(draft) 인 계약서에는 뜨지 않습니다.
 *  · 같은 앱 실행에서 같은 계약서로 두 번 띄우지 않습니다(무한 재팝업 방지).
 *    창을 닫고 앱을 나갔다가 다시 들어오면 서명 전 계약서가 남아 있으므로 다시 안내합니다.
 */

import { esc, toast, fmtDateTimeLong } from './ui.js';
import { store, STAFF_STATUS } from './store.js';
import { STAFF_TYPES } from './seed.js';
import { pushOverlay, overlayClosed } from './history.js';
import { peekPendingInvite, inviteKind } from './invite.js';

export const NOTICE_ELEMENT_ID = 'staff-contract-notice';
const NOTICE_OVERLAY_KEY = 'staff-contract-notice';

/** 이번 앱 실행에서 이미 안내한 계약서 — 두 번 띄우지 않습니다. */
const noticeShownSet = new Set();

let noticeModal = null;
let noticeActive = null;

/** 시험 · 로그아웃 때 초기화. */
export function resetStaffContractNotice() {
  noticeShownSet.clear();
  closeStaffContractNotice();
}

/**
 * 서명해야 할 계약서 고르기 — 로그인한 직원 계정 것 중
 * `sent` 이고 아직 서명하지 않은 계약서 가운데 가장 최근에 보낸 것.
 */
export function pickPendingContract(rows, accountId) {
  if (!Array.isArray(rows) || !accountId) return null;
  const mine = rows.filter((row) => row && String(row.accountId || '') === String(accountId));
  const pending = mine.filter((row) => row.status === 'sent' && !row.signature && !row.signedAt);
  if (!pending.length) return null;
  const when = (row) => String(row.sentAt || row.updatedAt || row.createdAt || '');
  pending.sort((a, b) => when(b).localeCompare(when(a)));
  return pending[0];
}

/** 안내 창을 띄울 계정인가 — 직원(담당팀) 계정만. */
export function noticeAccountOk(session) {
  return !!session && session.role === 'leader' && !!session.accountId;
}

/** 이 계약서로 안내를 띄운 적이 있는가(이번 앱 실행). */
export function noticeShown(session, contract) {
  return noticeShownSet.has(noticeSeenKey(session, contract));
}

export function noticeSeenKey(session, contract) {
  if (!session || !contract) return '';
  return `${session.accountId}:${contract.id}:${contract.updatedAt || contract.sentAt || ''}`;
}

/** 계약서 번호 · 보낸 시각 등 안내 창에 들어가는 한 줄 정보. */
export function contractSummaryLine(contract) {
  if (!contract) return '';
  const meta = STAFF_TYPES[contract.employmentType] || STAFF_TYPES.freelancer;
  const status = STAFF_STATUS[contract.status] || STAFF_STATUS.sent;
  const sent = contract.sentAt || contract.updatedAt;
  const parts = [meta.label, contract.no, status.label];
  if (sent) parts.push(`${fmtDateTimeLong(sent)} 발송`);
  return parts.filter(Boolean).join(' · ');
}

/** 안내 창 본문(HTML) — 계약번호 · 요청 안내 · [확인]. */
export function noticeHtml(contract) {
  if (!contract) return '';
  const meta = STAFF_TYPES[contract.employmentType] || STAFF_TYPES.freelancer;
  const sent = contract.sentAt || contract.updatedAt;
  return `
    <div class="dialog__card staff-notice__card">
      <span class="badge badge--wait" data-staff-notice-badge>계약서 작성 요청</span>
      <h3 id="staff-notice-title">도급계약서 작성 안내</h3>
      <p>대표가 계약서를 보냈습니다. 내용을 확인하고 <strong>서류 · 동의 · 서명</strong>을 마쳐 주세요.</p>
      <dl class="kv kv--left staff-notice__kv">
        <dt>계약번호</dt><dd data-staff-notice-no>${esc(contract.no || '-')}</dd>
        <dt>계약 형태</dt><dd>${esc(meta.label || '도급')}</dd>
        <dt>보낸 시각</dt><dd>${esc(sent ? fmtDateTimeLong(sent) : '방금 전')}</dd>
      </dl>
      <p class="tiny muted staff-notice__hint">[확인]을 누르면 계약서가 바로 열립니다. 창을 닫아도 다음에 앱을 열 때 다시 안내합니다.</p>
      <div class="dialog__actions">
        <button class="btn btn--quiet" type="button" data-staff-notice="later">나중에</button>
        <button class="btn btn--primary" type="button" data-staff-notice="confirm">확인</button>
      </div>
    </div>`;
}

function ensureNoticeModal() {
  if (noticeModal && noticeModal.isConnected) return noticeModal;
  noticeModal = document.createElement('div');
  noticeModal.className = 'dialog staff-notice';
  noticeModal.id = NOTICE_ELEMENT_ID;
  noticeModal.hidden = true;
  noticeModal.setAttribute('role', 'dialog');
  noticeModal.setAttribute('aria-modal', 'true');
  noticeModal.setAttribute('aria-labelledby', 'staff-notice-title');
  noticeModal.innerHTML = '<div class="dialog__card staff-notice__card"></div>';
  noticeModal.addEventListener('click', (event) => {
    const action = event.target.closest('[data-staff-notice]')?.dataset.staffNotice;
    if (action === 'confirm') {
      if (noticeActive && typeof noticeActive.onConfirm === 'function') Promise.resolve(noticeActive.onConfirm()).catch(() => null);
      return;
    }
    if (action === 'later' || event.target === noticeModal) closeStaffContractNotice();
  });
  document.body.appendChild(noticeModal);
  return noticeModal;
}

/** 안내 창 닫기(뒤로가기로 닫히는 경우와 같은 마무리). */
export function closeStaffContractNotice() {
  if (!noticeModal || noticeModal.hidden) {
    noticeActive = null;
    return;
  }
  noticeModal.hidden = true;
  document.body.classList.remove('sheet-open');
  noticeActive = null;
  overlayClosed(NOTICE_OVERLAY_KEY);
}

/** 안내 창 띄우기 — [확인]을 누르면 onConfirm 을 부릅니다. */
export function showStaffContractNotice({ contract, onConfirm = null } = {}) {
  if (!contract) return null;
  const box = ensureNoticeModal();
  box.innerHTML = noticeHtml(contract);
  box.hidden = false;
  document.body.classList.add('sheet-open');
  noticeActive = { contract, onConfirm };
  pushOverlay(NOTICE_OVERLAY_KEY, closeStaffContractNotice);
  const confirmButton = box.querySelector('[data-staff-notice="confirm"]');
  if (confirmButton && confirmButton.focus) confirmButton.focus({ preventScroll: true });
  return box;
}

/**
 * [확인] 처리 — 안내 창을 닫고 그 계약서를 바로 엽니다.
 * 시험에서는 openSheet 를 넘겨 화면 없이 확인할 수 있습니다.
 */
export async function confirmStaffContractNotice({ contract, openSheet = null, onChanged = null } = {}) {
  closeStaffContractNotice();
  if (!contract) return false;
  let open = openSheet;
  if (typeof open !== 'function') {
    const sheet = await import('./views/quote-contract.js');
    open = sheet.openStaffContractSheet;
  }
  await open(contract.id, {
    role: 'staff',
    onChanged: () => {
      if (typeof onChanged === 'function') onChanged();
      if (typeof document !== 'undefined' && document.dispatchEvent) {
        document.dispatchEvent(new CustomEvent('kec:refresh-view'));
      }
    },
  });
  return true;
}

/**
 * 앱에 들어왔을 때 확인 — 서버 최신 계약서를 먼저 받아 오고, 서명할 계약서가 있으면 안내 창을 띄웁니다.
 * @returns {Promise<object|null>} 띄운 계약서(없으면 null)
 */
export async function checkStaffContractNotice({ session = null, openSheet = null } = {}) {
  if (!noticeAccountOk(session)) return null;
  // 초대 링크(#invite=S-…)로 들어온 사람은 그 흐름에서 계약서가 바로 열리므로 안내 창을 겹치지 않습니다.
  let invite = '';
  try {
    invite = peekPendingInvite() || '';
  } catch (error) {
    invite = '';
  }
  if (invite && inviteKind(invite) === 'staff') return null;

  await store.refreshFromServer({ force: true }).catch(() => null);
  let rows = [];
  try {
    rows = await store.listStaffContracts({ accountId: session.accountId }, { actor: session });
  } catch (error) {
    console.warn('[staff-contract-notice] 계약서를 읽지 못했습니다', error);
    return null;
  }
  const contract = pickPendingContract(rows, session.accountId);
  if (!contract) return null;
  const key = noticeSeenKey(session, contract);
  if (noticeShownSet.has(key)) return null;
  noticeShownSet.add(key);
  showStaffContractNotice({
    contract,
    onConfirm: () => confirmStaffContractNotice({ contract, openSheet }),
  });
  return contract;
}

/** 시험용 — 안내 창이 열려 있는지. */
export function staffContractNoticeOpen() {
  return !!(noticeModal && !noticeModal.hidden);
}
