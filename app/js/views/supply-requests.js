/**
 * views/supply-requests.js — 비품 요청 (종량제봉투 · 휴지 · 물티슈 …)
 *
 * 고객사 방 · 담당팀 방 · 관리자 화면이 같은 부품을 씁니다.
 *  · 고객: 자기 업장에 필요한 비품을 고르거나 직접 입력해 요청 · 수정(요청됨 상태까지) · 삭제
 *  · 담당팀(팀장 · 부관리자): 본인 배정 업장의 요청을 확인하고 품목 · 수량 · 진행 상태를 고침
 *  · 최고관리자(대표): 모든 업장의 요청을 확인 · 수정
 *
 * 저장은 업장 레코드(sites.data) 안 `supplyRequests[]` — 기존 complaints[] 와 같은 자리입니다.
 * (collection check 제약 · RLS · 마스킹 뷰를 그대로 쓰기 위해서입니다.)
 */

import { esc, fmtDateLong, localDateOf, toast, confirmDialog } from '../ui.js';
import {
  store,
  SUPPLY_REQUEST_STATUS,
  SUPPLY_REQUEST_PRESETS,
  supplyRequestStatus,
  supplyRequestSummary,
  normalizeSupplyRequests,
} from '../store.js';

/** 날짜 표시 — '2026-11-30' 또는 ISO 타임스탬프 모두. */
function dayText(value) {
  const iso = localDateOf(value) || String(value || '').slice(0, 10);
  return iso ? fmtDateLong(iso) : '';
}

function statusOptions(selected) {
  return Object.values(SUPPLY_REQUEST_STATUS)
    .map(
      (status) =>
        `<option value="${esc(status.key)}"${status.key === selected ? ' selected' : ''}>${esc(status.label)}</option>`,
    )
    .join('');
}

/** 한 건 — 보기 + 고치기(접힌 편집칸). */
function requestRowHtml(site, row, viewer) {
  const status = supplyRequestStatus(row);
  const canEditStatus = viewer.role !== 'customer';
  const customerLocked = viewer.role === 'customer' && row.status !== 'requested';
  const when = row.requestedAt || row.createdAt;
  return `
    <article class="need-row" data-need-row="${esc(row.id)}" data-need-status="${esc(row.status)}">
      <div class="need-row__head">
        <strong class="need-row__item">${esc(row.item)}</strong>
        ${row.spec ? `<span class="need-row__spec">${esc(row.spec)}</span>` : ''}
        <span class="badge ${status.badge}">${esc(status.label)}</span>
      </div>
      ${row.memo ? `<p class="need-row__memo">${esc(row.memo)}</p>` : ''}
      <p class="tiny muted need-row__meta">
        ${row.requestedBy ? `${esc(row.requestedBy)} 님 요청` : '요청'}
        ${when ? ` · ${esc(dayText(when))}` : ''}
        ${row.deliveredAt ? ` · 전달 ${esc(dayText(row.deliveredAt))}` : ''}
        ${row.updatedBy && row.updatedBy !== row.requestedBy ? ` · ${esc(row.updatedBy)} 확인` : ''}
      </p>
      ${
        customerLocked
          ? '<p class="tiny muted need-row__locked">담당팀이 확인한 요청입니다. 바꾸실 내용이 있으면 새로 요청해 주세요.</p>'
          : `<details class="need-row__edit">
               <summary>${canEditStatus ? '품목 · 수량 · 상태 수정' : '요청 내용 수정'}</summary>
               <form class="form need-form" data-need-form="${esc(row.id)}" data-need-site="${esc(site.id)}" novalidate>
                 <div class="field">
                   <label>품목명</label>
                   <input class="input" type="text" maxlength="40" data-need-item value="${esc(row.item)}" placeholder="예: 종량제봉투">
                 </div>
                 <div class="field">
                   <label>수량 · 규격</label>
                   <input class="input" type="text" maxlength="60" data-need-spec value="${esc(row.spec)}" placeholder="예: 50L 2묶음 · 휴지 2박스">
                 </div>
                 <div class="field">
                   <label>비고 · 메모</label>
                   <textarea class="textarea" rows="2" maxlength="300" data-need-memo placeholder="예: 현관 옆 창고에 놓아 주세요">${esc(row.memo)}</textarea>
                 </div>
                 ${
                   canEditStatus
                     ? `<div class="field">
                          <label>진행 상태</label>
                          <select class="select" data-need-status-select>${statusOptions(row.status)}</select>
                        </div>`
                     : ''
                 }
                 <div class="btn-row">
                   <button class="btn btn--primary btn--sm" type="submit">저장</button>
                   <button class="btn btn--quiet btn--sm" type="button" data-need-remove="${esc(row.id)}" data-need-site="${esc(site.id)}">삭제</button>
                 </div>
               </form>
             </details>`
      }
    </article>`;
}

/** 한 업장의 요청 목록 + 추가 칸. */
function siteBlockHtml(site, viewer, { heading = '' } = {}) {
  const rows = normalizeSupplyRequests(site.supplyRequests);
  const summary = supplyRequestSummary(rows);
  return `
    <div class="need-site" data-need-site-block="${esc(site.id)}">
      ${
        heading
          ? `<div class="need-site__head">
               <strong>${esc(heading)}</strong>
               <span class="tiny muted">${esc(site.code || '')}${site.frequency ? ` · ${esc(site.frequency)}` : ''}</span>
             </div>`
          : ''
      }
      <div class="need-summary">
        <span class="badge ${summary.requested ? 'badge--wait' : 'badge--done'}">요청됨 ${summary.requested}</span>
        <span class="badge ${summary.preparing ? 'badge--revise' : 'badge--done'}">준비중 ${summary.preparing}</span>
        <span class="badge badge--done">전달완료 ${summary.delivered}</span>
      </div>
      <div class="need-list">
        ${
          rows.length
            ? rows.map((row) => requestRowHtml(site, row, viewer)).join('')
            : '<p class="tiny muted need-empty">아직 올린 비품 요청이 없습니다. 아래에서 필요한 비품을 골라 주세요.</p>'
        }
      </div>
      <details class="need-new" ${rows.length ? '' : 'open'}>
        <summary>비품 요청 추가</summary>
        <form class="form need-form" data-need-add data-need-site="${esc(site.id)}" novalidate>
          <div class="field">
            <label>자주 쓰는 품목 (누르면 품목명에 들어갑니다)</label>
            <div class="chips need-presets">
              ${SUPPLY_REQUEST_PRESETS.map(
                (label) => `<button class="chip chip--preset" type="button" data-need-preset="${esc(label)}">${esc(label)}</button>`,
              ).join('')}
            </div>
          </div>
          <div class="field">
            <label>품목명</label>
            <input class="input" type="text" maxlength="40" data-need-item placeholder="예: 종량제봉투 · 직접 입력">
          </div>
          <div class="field">
            <label>수량 · 규격</label>
            <input class="input" type="text" maxlength="60" data-need-spec placeholder="예: 50L 2묶음 · 휴지 2박스 · 거름망 4개">
          </div>
          <div class="field">
            <label>비고 · 메모 <span class="tiny muted">(선택)</span></label>
            <textarea class="textarea" rows="2" maxlength="300" data-need-memo placeholder="예: 다음 방문 때 주시면 됩니다 · 현관 옆 창고"></textarea>
          </div>
          <button class="btn btn--primary btn--sm" type="submit">비품 요청 추가</button>
        </form>
      </details>
    </div>`;
}

/**
 * 고객사 방 · 담당팀 방 — 한 업장의 비품 요청 패널.
 * viewer: { role: 'customer' | 'leader' | 'admin', name }
 */
export function supplyNeedsPanelTemplate(site, { viewer = { role: 'customer' }, hint = '' } = {}) {
  if (!site) return '';
  const summary = supplyRequestSummary(site.supplyRequests);
  return `
    <section class="panel need-panel" data-supply-needs="${esc(site.id)}">
      <div class="section-head">
        <div>
          <h2>🧴 비품 요청</h2>
          <p>${summary.total ? `진행 ${summary.open}건 · 전체 ${summary.total}건` : '등록된 요청 없음'}</p>
        </div>
        ${summary.open ? `<span class="badge badge--wait">${summary.open}건 진행중</span>` : '<span class="badge badge--done">요청 없음</span>'}
      </div>
      <p class="tiny muted need-panel__hint">
        ${
          hint ||
          (viewer.role === 'customer'
            ? '종량제봉투 · 분리수거 봉투 · 휴지 · 손티슈 · 거름망 · 물티슈 · 손세정제 등 필요한 비품을 올려 주세요. 담당팀이 준비해서 전달하면 <strong>진행 상태</strong>가 이 화면에 바뀝니다.'
            : '담당 업장의 비품 요청입니다. 품목 · 수량을 확인하고 준비중 · 전달완료로 상태를 바꿔 주세요. 다른 업장의 요청은 보이지 않습니다.')
        }
      </p>
      ${siteBlockHtml(site, viewer)}
    </section>`;
}

/**
 * 관리자 화면 — 여러 업장의 비품 요청을 한 번에.
 * sites: 대표는 전체, 부관리자는 본인 담당 업장만 넘어옵니다.
 */
export function supplyNeedsBoardTemplate(sites, { viewer = { role: 'admin' }, emptyHint = '' } = {}) {
  const rows = (Array.isArray(sites) ? sites : []).filter((site) => site && site.active !== false);
  const summary = rows.reduce((acc, site) => {
    const one = supplyRequestSummary(site.supplyRequests);
    acc.total += one.total;
    acc.open += one.open;
    acc.delivered += one.delivered;
    return acc;
  }, { total: 0, open: 0, delivered: 0 });
  return `
    <section class="panel need-panel need-board" data-supply-needs-board>
      <div class="section-head">
        <div>
          <h2>🧴 비품 요청</h2>
          <p>${rows.length}개 업장 · 진행 ${summary.open}건 · 전체 ${summary.total}건</p>
        </div>
        ${summary.open ? `<span class="badge badge--wait">확인할 요청 ${summary.open}</span>` : '<span class="badge badge--done">확인할 요청 없음</span>'}
      </div>
      <p class="tiny muted need-panel__hint">
        고객사가 올린 비품 요청입니다. 품목 · 수량을 확인하고 <strong>준비중 → 전달완료</strong>로 상태를 바꿔 주세요.
        타 업체 요청은 이 화면에 나오지 않습니다.${emptyHint ? ` ${emptyHint}` : ''}
      </p>
      ${
        rows.length
          ? `<div class="stack-10">${rows
              .map((site) => siteBlockHtml(site, viewer, { heading: site.name }))
              .join('')}</div>`
          : '<p class="tiny muted">등록된 업장이 없습니다.</p>'
      }
    </section>`;
}

/* ------------------------------------------------------------------ */
/* 이벤트 — 각 화면의 클릭 · submit 처리에서 호출합니다.               */
/* ------------------------------------------------------------------ */

/** 처리했으면 true — 호출한 화면은 그대로 return 합니다. */
export async function handleSupplyNeedsClick(event, { actor = null, after = null } = {}) {
  const preset = event.target.closest('[data-need-preset]');
  if (preset) {
    const form = preset.closest('form');
    const input = form ? form.querySelector('[data-need-item]') : null;
    if (input) {
      input.value = preset.dataset.needPreset || '';
      input.focus({ preventScroll: true });
      Array.from(preset.closest('.need-presets')?.querySelectorAll('[data-need-preset]') || []).forEach((chip) => {
        chip.setAttribute('aria-pressed', String(chip === preset));
      });
    }
    return true;
  }

  const remove = event.target.closest('[data-need-remove]');
  if (remove) {
    const siteId = remove.dataset.needSite || '';
    const requestId = remove.dataset.needRemove || '';
    const row = remove.closest('[data-need-row]');
    const item = row ? (row.querySelector('.need-row__item')?.textContent || '').trim() : '';
    const ok = await confirmDialog({
      title: '비품 요청을 삭제할까요?',
      message: `${item || '이 요청'}을(를) 목록에서 지웁니다. 되돌릴 수 없습니다.`,
      confirmLabel: '삭제',
    });
    if (!ok) return true;
    remove.disabled = true;
    try {
      await store.removeSupplyRequest(siteId, requestId, { actor });
      toast('비품 요청을 삭제했습니다.');
      if (after) await after();
    } catch (error) {
      remove.disabled = false;
      toast(error.message || '삭제하지 못했습니다. 잠시 후 다시 시도해 주세요.', { tone: 'error' });
    }
    return true;
  }

  return false;
}

/** 폼 submit — 추가 · 수정. 처리했으면 true. */
export async function handleSupplyNeedsSubmit(event, { actor = null, after = null } = {}) {
  const addForm = event.target.closest('[data-need-add]');
  const editForm = event.target.closest('[data-need-form]');
  if (!addForm && !editForm) return false;
  const form = addForm || editForm;
  event.preventDefault();
  const siteId = form.dataset.needSite || '';
  const item = (form.querySelector('[data-need-item]')?.value || '').trim();
  const spec = (form.querySelector('[data-need-spec]')?.value || '').trim();
  const memo = (form.querySelector('[data-need-memo]')?.value || '').trim();
  if (!item) {
    toast('품목명을 선택하거나 입력해 주세요.', { tone: 'error' });
    return true;
  }
  const button = form.querySelector('button[type=submit]');
  if (button) button.disabled = true;
  try {
    if (addForm) {
      await store.addSupplyRequest({ siteId, item, spec, memo }, { actor });
      toast(`${item} 비품 요청을 올렸습니다. 담당팀이 확인하면 진행 상태가 바뀝니다.`, { duration: 8000 });
    } else {
      const statusSelect = form.querySelector('[data-need-status-select]');
      const patch = { item, spec, memo };
      if (statusSelect) patch.status = statusSelect.value;
      await store.updateSupplyRequest(siteId, editForm.dataset.needForm, patch, { actor });
      toast(
        patch.status && patch.status !== 'requested'
          ? `비품 요청을 「${SUPPLY_REQUEST_STATUS[patch.status].label}」으로 저장했습니다.`
          : '비품 요청을 저장했습니다.',
      );
    }
    if (after) await after();
  } catch (error) {
    if (button) button.disabled = false;
    toast(error.message || '저장하지 못했습니다. 잠시 후 다시 시도해 주세요.', { tone: 'error' });
  }
  return true;
}
