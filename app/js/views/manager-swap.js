/**
 * views/manager-swap.js — v2.38.0
 *
 *  「최고관리자(대표)가 관리업장 상세에서 바로 [인원 교체] — 교체 일자를 골라 저장」
 *  · 교체 일자를 반드시 고릅니다(기본값 오늘).
 *  · 저장하면 이전 담당자의 관리 종료일(교체일 전일) · 새 담당자의 관리 시작일(교체일)이
 *    업장 담당자 이력(site.managerHistory)에 남습니다.
 *  · 업장 상세에 「담당자 이력」 타임라인을 바로 보여 줍니다(최초 배정일 포함).
 *
 *  화면 코드만 담당하고, 실제 저장·권한 확인은 store.changeSiteManager 가 합니다.
 */

import { esc, toast, parseISODate, weekdayShort, fmtDateLong } from '../ui.js';
import { pushOverlay, overlayClosed } from '../history.js';

export const MANAGER_ACTION_LABELS = {
  assign: '배정',
  replace: '교체',
  release: '해제',
};

const SWAP_OVERLAY_KEY = 'manager-swap';

/** 'YYYY-MM-DD' → '2026.12.11 (금)' — 값이 이상하면 그대로 보여 줍니다. */
export function dateText(iso) {
  const value = String(iso || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return '';
  try {
    const date = parseISODate(value);
    return `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getDate()).padStart(2, '0')} (${weekdayShort(value)})`;
  } catch (error) {
    return value;
  }
}

/** 담당자 이력 — 오래된 기록을 최신이 위로 오게 뒤집습니다. */
export function managerHistoryRows(site) {
  const source = site && typeof site === 'object' ? site : {};
  const rows = Array.isArray(source.managerHistory) ? source.managerHistory.slice() : [];
  return rows
    .map((row) => ({ ...row }))
    .filter((row) => row && (row.toName || row.fromName))
    .reverse();
}

/** 지금 담당자와 관리 시작일 — 이력이 있으면 마지막 기록에서, 없으면 업장 값에서. */
export function currentManagerOf(site) {
  const source = site && typeof site === 'object' ? site : {};
  const rows = Array.isArray(source.managerHistory) ? source.managerHistory : [];
  const last = rows.length ? rows[rows.length - 1] : null;
  const accountId = (source.assignee && source.assignee.accountId) || (last && last.toAccountId) || '';
  const name = (source.assignee && source.assignee.name) || source.manager || (last && last.toName) || '';
  const title = (last && last.toTitle) || source.managerRole || '팀장';
  const since =
    (source.assignee && source.assignee.since) ||
    (last && last.toStartDate) ||
    source.manageStartDate ||
    (last && last.date) ||
    '';
  return { accountId: String(accountId || ''), name: String(name || ''), title: String(title || '팀장'), since: String(since || '') };
}

function historyRowHtml(row) {
  const action = MANAGER_ACTION_LABELS[row.action] || '배정';
  const startDate = row.toStartDate || row.date;
  const replaced = row.action === 'replace' && row.fromName;
  const previous = replaced
    ? `이전 담당 ${row.fromName}${row.fromTitle ? ` ${row.fromTitle}` : ''} · ${
        row.fromStartDate ? `${dateText(row.fromStartDate)} ~ ` : ''
      }${row.fromEndDate ? dateText(row.fromEndDate) : '기록 없음'}`
    : `${startDate ? dateText(startDate) : ''}부터 관리 시작`;
  const extra = [row.reason, row.note].map((value) => String(value || '').trim()).filter(Boolean).join(' · ');
  return `
    <li class="mgr-row" data-mgr-entry="${esc(row.id || '')}" data-mgr-action="${esc(row.action || 'assign')}">
      <span class="mgr-row__date">${esc(dateText(row.date) || '기록 없음')}</span>
      <div class="mgr-row__body">
        <p class="mgr-row__who">
          <strong>${esc(row.toName || '-')}</strong>${row.toTitle ? ` ${esc(row.toTitle)}` : ''}
          <span class="badge ${row.action === 'replace' ? 'badge--revise' : 'badge--done'}">${esc(action)}</span>
        </p>
        <p class="tiny muted">${esc(previous)}${row.by ? ` · 처리 ${esc(row.by)}` : ''}</p>
        ${extra ? `<p class="tiny muted">${esc(extra)}</p>` : ''}
      </div>
    </li>`;
}

/** 업장 상세에 바로 보이는 「담당자 이력」 판 (최고관리자 화면). */
export function managerHistoryHtml(site) {
  if (!site) return '';
  const rows = managerHistoryRows(site);
  const now = currentManagerOf(site);
  const currentLine = now.name
    ? `현재 담당 <strong>${esc(now.name)}</strong>${now.title ? ` ${esc(now.title)}` : ''}${
        now.since ? ` · ${esc(dateText(now.since))}부터` : ''
      }`
    : '아직 담당자가 정해지지 않았습니다';
  return `
    <section class="panel manager-history" data-manager-history="${esc(site.id)}">
      <div class="section-head">
        <h2>🧑‍🔧 담당자 이력</h2>
        <p>${rows.length ? `${rows.length}건` : '기록 없음'}</p>
      </div>
      <p class="manager-history__now" data-manager-now>${currentLine}</p>
      ${
        rows.length
          ? `<ol class="manager-history__list">${rows.map((row) => historyRowHtml(row)).join('')}</ol>`
          : '<p class="tiny muted">아직 인원 교체 기록이 없습니다. 위 [인원 교체]로 담당을 바꾸면 이곳에 쌓입니다.</p>'
      }
      <p class="tiny muted manager-history__hint">교체 일자 전날까지가 이전 담당자의 관리 기간으로 남고, 교체 일자부터 새 담당자에게 현장 보고 · 권한이 넘어갑니다.</p>
    </section>`;
}

/* ------------------------------------------------------------------ */
/* 인원 교체 창                                                        */
/* ------------------------------------------------------------------ */

let swapModal = null;
let onCloseHook = null;

function staffOptionLabel(row) {
  const sites = Array.isArray(row.assignedSiteIds) ? row.assignedSiteIds.length : 0;
  const bits = [`${row.name} ${row.title || '팀장'}`];
  bits.push(sites ? `다른 업장 ${sites}곳` : '배정 없음');
  return bits.join(' · ');
}

/** 인원 교체 창 HTML — 새 담당 · 교체 일자(기본 오늘) · 사유. */
export function managerSwapHtml({ site, staff = [], today = '', current = null } = {}) {
  const now = current || currentManagerOf(site);
  const candidates = (Array.isArray(staff) ? staff : []).filter(
    (row) => row && row.id && row.id !== now.accountId && !(now.name && row.name === now.name),
  );
  const options = candidates
    .map((row) => `<option value="${esc(row.id)}">${esc(staffOptionLabel(row))}</option>`)
    .join('');
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(today || '')) ? String(today) : '';
  return `
    <div class="dialog__card manager-swap__card" data-manager-swap-card="${esc((site && site.id) || '')}">
      <h3 id="manager-swap-title">인원 교체</h3>
      <p class="tiny muted">
        ${esc((site && site.name) || '업장')} · ${
          now.name ? `현재 담당 ${esc(now.name)}${now.since ? ` (${esc(dateText(now.since))}부터)` : ''}` : '현재 담당 없음'
        }
      </p>
      <div class="field">
        <label for="manager-swap-staff">새 담당 <span class="req">*</span></label>
        ${
          options
            ? `<select class="input" id="manager-swap-staff" data-swap-field="staff">${options}</select>`
            : '<p class="pin-error">교체할 수 있는 다른 직원이 없습니다. 먼저 직원관리에서 직원을 등록해 주세요.</p>'
        }
      </div>
      <div class="field">
        <label for="manager-swap-date">교체 일자 <span class="req">*</span></label>
        <input class="input" id="manager-swap-date" type="date" value="${esc(day)}" data-swap-field="date">
        <p class="tiny muted">기본값은 오늘입니다. 이전 담당자는 <strong>교체일 전날</strong>까지로 기록됩니다.</p>
      </div>
      <div class="field">
        <label for="manager-swap-note">사유 · 메모 (선택)</label>
        <input class="input" id="manager-swap-note" type="text" maxlength="60" placeholder="예: 담당 구역 조정" data-swap-field="note">
      </div>
      <div class="dialog__actions">
        <button class="btn btn--quiet" type="button" data-swap="cancel">취소</button>
        <button class="btn btn--primary" type="button" data-swap="save" ${options ? '' : 'disabled'}>교체 저장</button>
      </div>
    </div>`;
}

function ensureSwapModal() {
  if (swapModal && swapModal.isConnected) return swapModal;
  swapModal = document.createElement('div');
  swapModal.className = 'dialog manager-swap';
  swapModal.id = 'manager-swap';
  swapModal.hidden = true;
  swapModal.setAttribute('role', 'dialog');
  swapModal.setAttribute('aria-modal', 'true');
  swapModal.setAttribute('aria-labelledby', 'manager-swap-title');
  swapModal.innerHTML = '<div class="dialog__card manager-swap__card"></div>';
  swapModal.addEventListener('click', async (event) => {
    const action = event.target.closest('[data-swap]')?.dataset.swap;
    if (action === 'cancel' || event.target === swapModal) {
      closeManagerSwap();
      return;
    }
    if (action !== 'save') return;
    const hook = onCloseHook;
    if (!hook || typeof hook.onSave !== 'function') return;
    const accountId = String(swapModal.querySelector('[data-swap-field="staff"]')?.value || '');
    const date = String(swapModal.querySelector('[data-swap-field="date"]')?.value || '');
    const note = String(swapModal.querySelector('[data-swap-field="note"]')?.value || '').trim();
    // 교체 일자는 반드시 고릅니다(기본값 오늘) — 비었으면 저장하지 않고 그 칸으로 안내합니다.
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      toast('교체 일자를 골라 주세요.', { tone: 'error' });
      swapModal.querySelector('[data-swap-field="date"]')?.focus?.();
      return;
    }
    if (!accountId) {
      toast('새 담당을 골라 주세요.', { tone: 'error' });
      return;
    }
    const button = swapModal.querySelector('[data-swap="save"]');
    if (button) button.disabled = true;
    try {
      await hook.onSave({ accountId, date, note });
      closeManagerSwap();
    } catch (error) {
      toast((error && error.message) || '인원 교체를 저장하지 못했습니다.', { tone: 'error', duration: 7000 });
      if (button) button.disabled = false;
    }
  });
  document.body.appendChild(swapModal);
  return swapModal;
}

/** 인원 교체 창 닫기. */
export function closeManagerSwap() {
  const hook = onCloseHook;
  onCloseHook = null;
  if (!swapModal || swapModal.hidden) {
    if (hook && typeof hook.onClose === 'function') hook.onClose();
    return;
  }
  swapModal.hidden = true;
  document.body.classList.remove('sheet-open');
  overlayClosed(SWAP_OVERLAY_KEY);
  if (hook && typeof hook.onClose === 'function') hook.onClose();
}

/** 인원 교체 창 열기 — onSave({accountId, date, note}) 에서 저장합니다. */
export function openManagerSwap({ site, staff = [], today = '', current = null, onSave = null, onClose = null } = {}) {
  if (!site) return null;
  const box = ensureSwapModal();
  box.innerHTML = managerSwapHtml({ site, staff, today, current });
  box.hidden = false;
  document.body.classList.add('sheet-open');
  onCloseHook = { onSave, onClose };
  pushOverlay(SWAP_OVERLAY_KEY, closeManagerSwap);
  const select = box.querySelector('[data-swap-field="staff"]');
  if (select && select.focus) select.focus({ preventScroll: true });
  return box;
}

/** 시험용 — 창이 열려 있는지. */
export function managerSwapOpen() {
  return !!(swapModal && !swapModal.hidden);
}
