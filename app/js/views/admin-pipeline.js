/**
 * views/admin-pipeline.js — 3번 관리자 사이트: 신규 계약 접수 · 청소 매뉴얼 수정 (v2.27.0)
 *
 * 1번(견적서·계약서)에서 계약이 체결되면 업장이 `registration.status = 'pending'` 으로
 * 이곳에 들어옵니다. 대표가
 *   ① 계약금 기준 도급가 · 수수료 · 순수 매출을 계산하고
 *   ② 담당 팀장을 배정하고
 *   ③ 청소 매뉴얼(요일 · 구역 · 작업 항목)을 넣은 뒤
 *   ④ [2번 어플에 등록] 을 누르면 `active` 가 되어 2번 고객사·관리팀 어플에 보입니다.
 *
 * 매뉴얼은 업장마다 언제든 고칠 수 있고, 저장하면 담당팀·고객사 화면에 바로 반영됩니다.
 * 화면 조각과 클릭/제출 처리만 담당하고, 저장은 store.js 가 합니다.
 */

import { esc, fmtWon, fmtNumber, toast, confirmDialog } from '../ui.js';
import {
  store,
  normalizeContract,
  normalizeSiteRegistration,
  siteRegistrationStatus,
  SITE_REGISTRATION_STATUS,
} from '../store.js';

const DAY_OPTIONS = [
  { key: 'daily', label: '매일' },
  { key: 'mon', label: '월' },
  { key: 'tue', label: '화' },
  { key: 'wed', label: '수' },
  { key: 'thu', label: '목' },
  { key: 'fri', label: '금' },
  { key: 'sat', label: '토' },
  { key: 'sun', label: '일' },
];

const WEEK_LABELS = DAY_OPTIONS.filter((row) => row.key !== 'daily').map((row) => row.label);

/** 이 업장이 3번 「신규 계약 접수」에 있습니까? */
export function isPendingSite(site) {
  return siteRegistrationStatus(site) === 'pending';
}

/** 접수 대기 업장 목록 — 계약 접수 시각이 오래된 것부터. */
export function pendingSites(sites) {
  return (sites || [])
    .filter(isPendingSite)
    .sort((a, b) => String(a.registration && a.registration.submittedAt || '').localeCompare(String(b.registration && b.registration.submittedAt || '')));
}

/** 최근에 [2번 어플에 등록] 한 업장 — 최근 10곳. */
export function recentlyRegisteredSites(sites) {
  return (sites || [])
    .filter((site) => {
      const reg = normalizeSiteRegistration(site.registration);
      return reg.status === 'active' && !!reg.registeredAt;
    })
    .sort((a, b) => String(b.registration.registeredAt).localeCompare(String(a.registration.registeredAt)))
    .slice(0, 10);
}

function dayLabelOf(site, key) {
  return site && site.label ? site.label : (DAY_OPTIONS.find((row) => row.key === key) || {}).label || '';
}

function dateText(value) {
  const text = String(value || '');
  if (!text) return '';
  return text.slice(0, 10).replace(/-/g, '.');
}

function manualSummary(site) {
  const manual = site && site.manual && Array.isArray(site.manual.days) ? site.manual.days : [];
  const areas = manual.reduce((sum, day) => sum + (Array.isArray(day.areas) ? day.areas.length : 0), 0);
  const items = manual.reduce(
    (sum, day) => sum + (Array.isArray(day.areas) ? day.areas.reduce((n, area) => n + (Array.isArray(area.items) ? area.items.length : 0), 0) : 0),
    0,
  );
  if (!manual.length) return { days: 0, areas, items, text: '매뉴얼 없음' };
  return { days: manual.length, areas, items, text: `${manual.length}일 · 구역 ${areas}개 · 작업 ${items}개` };
}

/* ------------------------------------------------------------------ */
/* 신규 계약 접수                                                      */
/* ------------------------------------------------------------------ */

export function pipelinePanelTemplate({ sites = [], leaders = [], state = {} } = {}) {
  const pending = pendingSites(sites);
  const recent = recentlyRegisteredSites(sites);
  const openId = state.pipelineOpen || (pending[0] && pending[0].id) || '';
  return `
    <section class="panel pipeline" id="admin-pipeline" data-admin-pipeline>
      <div class="section-head">
        <div>
          <h2>신규 계약 접수 → 2번 어플 등록</h2>
          <p>1번 견적서 · 계약서에서 체결된 계약이 이곳에 들어옵니다</p>
        </div>
        <span class="badge ${pending.length ? 'badge--wait' : 'badge--done'}">${pending.length}건 대기</span>
      </div>
      <p class="hint">
        계약금을 기준으로 <strong>도급가 · 수수료 · 순수 매출</strong>을 계산하고, 담당 팀장과 청소 매뉴얼을 정한 뒤
        <strong>[2번 어플에 등록]</strong>을 누르면 고객사 · 관리팀 어플에 보입니다.
        등록 전에는 2번 어플에 나타나지 않습니다.
      </p>
      ${
        pending.length
          ? pending
              .map((site) => pipelineCardTemplate(site, leaders, openId === site.id))
              .join('')
          : `<div class="pipeline-empty"><strong>대기 중인 신규 계약이 없습니다.</strong><span>1번 견적서 · 계약서 사이트에서 계약을 체결하면 자동으로 접수됩니다.</span></div>`
      }
      ${
        recent.length
          ? `<details class="pipeline-recent">
               <summary>최근 2번 어플에 등록한 업장 ${recent.length}곳</summary>
               <div class="pipeline-recent__list">
                 ${recent
                   .map(
                     (site) => `
                   <div class="pipeline-recent__row">
                     <strong>${esc(site.name)}</strong>
                     <span>${esc(site.code || '')} · ${esc(dateText(site.registration.registeredAt))} · ${esc(site.registration.registeredBy || '대표')}</span>
                     <span class="tiny muted">${esc(manualSummary(site).text)}</span>
                   </div>`,
                   )
                   .join('')}
               </div>
             </details>`
          : ''
      }
    </section>`;
}

function pipelineCardTemplate(site, leaders, open) {
  const reg = normalizeSiteRegistration(site.registration);
  const contract = normalizeContract(site.contract);
  const feeRate = Number(contract.feeRate) > 0 ? Number(contract.feeRate) : 3.3;
  const profit = Math.max(0, contract.contractAmount - contract.subcontractAmount - contract.feeAmount);
  const summary = manualSummary(site);
  const leaderRow = (account) => {
    const on = Array.isArray(account.assignedSiteIds) && account.assignedSiteIds.includes(site.id);
    return `
      <label class="pipeline-leader">
        <input type="checkbox" data-pipeline-leader="${esc(account.id)}"${on ? ' checked' : ''}>
        <span>${esc(account.name)} <em>${esc(account.title || (account.canManageStaff ? '본부장' : '팀장'))}</em></span>
      </label>`;
  };
  return `
    <article class="pipeline-card${open ? ' is-open' : ''}" data-pipeline-site="${esc(site.id)}">
      <header class="pipeline-card__head">
        <div>
          <span class="badge badge--wait">${esc((SITE_REGISTRATION_STATUS.pending || {}).label || '등록 대기')}</span>
          <h3>${esc(site.name)}</h3>
          <p>${esc(site.code || '')} · 계약 접수 ${esc(dateText(reg.submittedAt || reg.at))}</p>
        </div>
        <div class="pipeline-card__contract">
          <span>월 계약금</span>
          <strong>${esc(fmtWon(contract.contractAmount))}</strong>
        </div>
      </header>
      <dl class="kv kv--left pipeline-card__info">
        <dt>고객사</dt><dd>${esc(site.clientName || site.name)}</dd>
        <dt>사업자번호</dt><dd>${esc(site.bizNumber || '미등록')}</dd>
        <dt>대표자</dt><dd>${esc(site.ceoName || '미등록')}</dd>
        <dt>주소</dt><dd>${esc(site.address || '미등록')}</dd>
        <dt>담당자</dt><dd>${esc(site.contactName || '')} ${esc(site.contactPhone || '')}</dd>
        <dt>청소 조건</dt><dd>${esc(site.frequency || '')} ${site.area ? `· ${esc(site.area)}` : ''}</dd>
        <dt>근무 기준</dt><dd>${esc(site.shiftType === 'night' ? '야간 기준 (완료예정일 집계)' : '주간 기준 (당일 집계)')}</dd>
        <dt>계약 기간</dt><dd>${esc(site.startDate || '')} ${site.contract && site.contract.endDate ? `~ ${esc(site.contract.endDate)}` : ''}</dd>
      </dl>

      <div class="pipeline-calc" data-pipeline-calc>
        <div class="field">
          <label for="pl-amount-${esc(site.id)}">계약금 (월 · 부가세 별도)</label>
          <input class="input" id="pl-amount-${esc(site.id)}" type="number" inputmode="numeric" min="0" step="1000"
                 data-pipeline-field="contractAmount" value="${contract.contractAmount || 0}">
        </div>
        <div class="field">
          <label for="pl-sub-${esc(site.id)}">도급금액 (팀장 지급)</label>
          <input class="input" id="pl-sub-${esc(site.id)}" type="number" inputmode="numeric" min="0" step="1000"
                 data-pipeline-field="subcontractAmount" value="${contract.subcontractAmount || 0}">
        </div>
        <div class="field">
          <label for="pl-shift-${esc(site.id)}">근무 기준</label>
          <select class="input" id="pl-shift-${esc(site.id)}" data-pipeline-field="shiftType">
            <option value="day"${site.shiftType === 'night' ? '' : ' selected'}>주간 기준 — 해당일 집계</option>
            <option value="night"${site.shiftType === 'night' ? ' selected' : ''}>야간 기준 — 완료예정일(익일) 집계</option>
          </select>
        </div>
        <div class="field">
          <label for="pl-rate-${esc(site.id)}">수수료율 (%)</label>
          <input class="input" id="pl-rate-${esc(site.id)}" type="number" inputmode="decimal" min="0" max="30" step="0.1"
                 data-pipeline-field="feeRate" value="${feeRate}">
        </div>
        <div class="field">
          <label for="pl-fee-${esc(site.id)}">수수료 (원)</label>
          <input class="input" id="pl-fee-${esc(site.id)}" type="number" inputmode="numeric" min="0" step="1"
                 data-pipeline-field="feeAmount" value="${contract.feeAmount || 0}">
          <span class="field__hint"><button class="link-btn" type="button" data-pipeline-recalc>수수료율로 다시 계산</button></span>
        </div>
        <div class="pipeline-calc__result" data-pipeline-result>
          <div><span>순수 매출</span><strong data-pipeline-profit>${esc(fmtWon(profit))}</strong></div>
          <p data-pipeline-result-text>계약금 − 도급금액 − 수수료</p>
        </div>
      </div>

      <div class="field">
        <label>담당 팀장 배정</label>
        <div class="pipeline-leaders" data-pipeline-leaders>
          ${leaders
            .filter((account) => account.role === 'leader')
            .map(leaderRow)
            .join('') || '<p class="tiny muted">등록된 팀장이 없습니다. [직원 · 계약]에서 먼저 추가해 주세요.</p>'}
        </div>
      </div>

      <div class="pipeline-manual">
        <div>
          <strong>청소 매뉴얼</strong>
          <span>${summary.days ? esc(summary.text) : '아직 없음 — 등록 전에 넣어 두면 담당팀이 바로 씁니다'}</span>
        </div>
        <button class="btn btn--quiet btn--sm" type="button" data-pipeline-manual="${esc(site.id)}">매뉴얼 편집</button>
      </div>

      <div class="btn-row btn-row--stack">
        <button class="btn btn--primary" type="button" data-pipeline-register="${esc(site.id)}">2번 어플에 등록</button>
        <button class="btn btn--quiet btn--sm" type="button" data-pipeline-save="${esc(site.id)}">도급가 · 담당 팀장만 저장</button>
      </div>
      <p class="tiny muted">등록하면 이 업장이 2번 고객사 · 관리팀 어플에 보이고, 담당 팀장 도급 정산에도 잡힙니다.</p>
    </article>`;
}

/* ------------------------------------------------------------------ */
/* 청소 매뉴얼 편집                                                     */
/* ------------------------------------------------------------------ */

export function manualPanelTemplate({ sites = [], state = {} } = {}) {
  const active = sites.filter((site) => siteRegistrationStatus(site) === 'active');
  const selectedId = state.manualSiteId || (active[0] && active[0].id) || '';
  const site = active.find((row) => row.id === selectedId) || active[0] || null;
  const draft = site && state.manualDraft && state.manualDraft.siteId === site.id ? state.manualDraft.value : null;
  return `
    <section class="panel manual-admin" id="admin-manual" data-admin-manual>
      <div class="section-head">
        <div>
          <h2>청소 매뉴얼 관리</h2>
          <p>업장별 · 요일별 · 구역별 청소공정을 고칩니다</p>
        </div>
        <span class="badge badge--done">저장 즉시 2번 어플 반영</span>
      </div>
      ${
        !active.length
          ? '<p class="hint">등록된 업장이 없습니다. [신규 계약]에서 [2번 어플에 등록]을 먼저 해 주세요.</p>'
          : `
        <div class="field">
          <label for="manual-site-select">업장</label>
          <select class="input" id="manual-site-select" data-manual-site-select>
            ${active
              .map((row) => `<option value="${esc(row.id)}"${row.id === (site && site.id) ? ' selected' : ''}>${esc(row.name)} · ${esc(row.code || '')}</option>`)
              .join('')}
          </select>
        </div>
        ${site ? manualEditorTemplate(site, draft) : ''}
      `
      }
    </section>`;
}

function manualEditorTemplate(site, draft) {
  const manual = draft || site.manual || {};
  const days = Array.isArray(manual.days) ? manual.days : [];
  return `
    <div class="manual-editor" data-manual-editor="${esc(site.id)}">
      <div class="field-row">
        <div class="field">
          <label for="manual-time">청소 가능 시간</label>
          <input class="input" id="manual-time" type="text" maxlength="40" value="${esc(manual.time || '')}" placeholder="예: 20:00 ~ 07:00" data-manual-head="time">
        </div>
        <div class="field">
          <label for="manual-time-note">시간 안내 문구</label>
          <input class="input" id="manual-time-note" type="text" maxlength="80" value="${esc(manual.timeNote || '')}" placeholder="예: 오후 8시 이후 ~ 익일 오전 7시 이전" data-manual-head="timeNote">
        </div>
      </div>

      ${
        days.length
          ? days.map((day, index) => manualDayTemplate(day, index)).join('')
          : '<p class="hint">요일별 작업표가 없습니다. 아래 [+ 요일 추가]로 첫 요일을 만들어 주세요.</p>'
      }

      <div class="btn-row btn-row--stack manual-editor__add">
        <button class="btn btn--quiet btn--sm" type="button" data-manual-add-day="1">+ 요일 추가</button>
      </div>

      <div class="manual-editor__preset">
        <span>공정 프리셋</span>
        <div class="chips" data-manual-presets>
          ${(store.presetsFor ? store.presetsFor('process') : [])
            .slice(0, 12)
            .map((name) => `<button class="chip" type="button" data-manual-preset="${esc(name)}">${esc(name)}</button>`)
            .join('')}
        </div>
        <p class="tiny muted">프리셋을 누르면 첫 요일 첫 구역의 작업 항목 끝에 붙습니다.</p>
      </div>

      <div class="btn-row btn-row--stack manual-editor__save">
        <button class="btn btn--primary" type="button" data-manual-save="${esc(site.id)}">매뉴얼 저장</button>
        <button class="btn btn--quiet btn--sm" type="button" data-manual-reset="${esc(site.id)}">저장 전으로 되돌리기</button>
      </div>
      <p class="tiny muted">저장하면 담당팀 현장 보고의 청소공정 체크와 고객사 방의 청소 범위에 바로 반영됩니다.</p>
    </div>`;
}

function manualDayTemplate(day, index) {
  const key = day.key || 'mon';
  const areas = Array.isArray(day.areas) ? day.areas : [];
  return `
    <fieldset class="manual-day" data-manual-day="${index}">
      <legend>
        <select class="input input--sm" data-manual-day-key aria-label="요일">
          ${DAY_OPTIONS.map((row) => `<option value="${row.key}"${row.key === key ? ' selected' : ''}>${esc(row.label)}</option>`).join('')}
        </select>
        <input class="input input--sm" type="text" maxlength="12" value="${esc(day.label || '')}" placeholder="표시 이름 (예: 월)" data-manual-day-label aria-label="요일 표시 이름">
        <button class="btn btn--danger btn--sm" type="button" data-manual-remove-day="${index}">요일 삭제</button>
      </legend>
      ${areas.map((area, areaIndex) => manualAreaTemplate(area, index, areaIndex)).join('')}
      <button class="btn btn--quiet btn--sm" type="button" data-manual-add-area="${index}">+ 구역 추가</button>
    </fieldset>`;
}

function manualAreaTemplate(area, dayIndex, areaIndex) {
  const items = Array.isArray(area.items) ? area.items : [];
  return `
    <div class="manual-area-edit" data-manual-area="${dayIndex}:${areaIndex}">
      <div class="field-row">
        <div class="field">
          <label>구역 이름</label>
          <input class="input" type="text" maxlength="40" value="${esc(area.label || '')}" placeholder="예: 사무실 청소" data-manual-area-label>
        </div>
        <div class="field">
          <label>층 · 범위</label>
          <input class="input" type="text" maxlength="40" value="${esc(area.floors || '')}" placeholder="예: 2~5층" data-manual-area-floors>
        </div>
      </div>
      <div class="field">
        <label>작업 항목 <span class="tiny muted">(한 줄에 하나)</span></label>
        <textarea class="textarea" rows="${Math.max(3, Math.min(8, items.length + 1))}" data-manual-area-items placeholder="쓰레기 비우기&#10;바닥 청소">${esc(items.join('\n'))}</textarea>
      </div>
      <button class="btn btn--danger btn--sm" type="button" data-manual-remove-area="${dayIndex}:${areaIndex}">구역 삭제</button>
    </div>`;
}

/* ------------------------------------------------------------------ */
/* 화면 값 읽기 · 쓰기                                                  */
/* ------------------------------------------------------------------ */

/** 편집 중인 매뉴얼을 화면에서 읽습니다(저장 · 요일/구역 추가 전에 부릅니다). */
export function readManualFromDom(container, site) {
  const editor = container.querySelector('[data-manual-editor]');
  if (!editor) return { time: '', timeNote: '', days: [] };
  const head = (key) => {
    const input = editor.querySelector(`[data-manual-head="${key}"]`);
    return input ? input.value : '';
  };
  const days = Array.from(editor.querySelectorAll('[data-manual-day]')).map((dayEl) => {
    const key = dayEl.querySelector('[data-manual-day-key]')?.value || 'mon';
    const label = dayEl.querySelector('[data-manual-day-label]')?.value || '';
    const areas = Array.from(dayEl.querySelectorAll('[data-manual-area]')).map((areaEl) => ({
      label: areaEl.querySelector('[data-manual-area-label]')?.value || '',
      floors: areaEl.querySelector('[data-manual-area-floors]')?.value || '',
      items: String(areaEl.querySelector('[data-manual-area-items]')?.value || '')
        .split('\n')
        .map((row) => row.trim())
        .filter(Boolean),
    }));
    return { key, label, areas };
  });
  return {
    time: head('time'),
    timeNote: head('timeNote'),
    days,
    // 시드 구조 표시는 그대로 이어받습니다(자동 갱신이 고친 매뉴얼을 덮지 않게).
    revision: site && site.manual ? site.manual.revision : undefined,
    fridgeWeek: site && site.manual ? site.manual.fridgeWeek : undefined,
  };
}

function pipelineFormValues(card) {
  const value = (key) => {
    const input = card.querySelector(`[data-pipeline-field="${key}"]`);
    return input ? input.value : '';
  };
  const number = (key) => Math.max(0, Math.round(Number(String(value(key)).replace(/[^0-9.-]/g, '')) || 0));
  const feeRate = Math.max(0, Number(String(value('feeRate')).replace(/[^0-9.]/g, '')) || 0);
  const leaderIds = Array.from(card.querySelectorAll('[data-pipeline-leader]'))
    .filter((box) => box.checked)
    .map((box) => box.dataset.pipelineLeader);
  return {
    contractAmount: number('contractAmount'),
    subcontractAmount: number('subcontractAmount'),
    feeAmount: number('feeAmount'),
    feeRate,
    shiftType: value('shiftType') === 'night' ? 'night' : 'day',
    leaderIds,
  };
}

function paintPipelineResult(card) {
  const values = pipelineFormValues(card);
  const profit = Math.max(0, values.contractAmount - values.subcontractAmount - values.feeAmount);
  const profitEl = card.querySelector('[data-pipeline-profit]');
  if (profitEl) profitEl.textContent = fmtWon(profit);
  const textEl = card.querySelector('[data-pipeline-result-text]');
  if (textEl) {
    textEl.textContent = `${fmtNumber(values.contractAmount)} − ${fmtNumber(values.subcontractAmount)} − ${fmtNumber(values.feeAmount)} = ${fmtNumber(profit)}원`;
  }
}

/* ------------------------------------------------------------------ */
/* 클릭 · 입력 · 제출                                                  */
/* ------------------------------------------------------------------ */

/**
 * @param {Event} event
 * @param {{container: HTMLElement, state: object, session: object, render: Function, setGroup: Function}} ctx
 * @returns {Promise<boolean>} 처리했으면 true
 */
export async function handlePipelineClick(event, ctx) {
  const target = event.target;
  const { container, state, session, render, setGroup } = ctx;

  const openCard = target.closest('[data-pipeline-site]');
  const register = target.closest('[data-pipeline-register]');
  const save = target.closest('[data-pipeline-save]');
  const manual = target.closest('[data-pipeline-manual]');
  const recalc = target.closest('[data-pipeline-recalc]');

  if (recalc) {
    const card = recalc.closest('[data-pipeline-site]');
    if (card) {
      const values = pipelineFormValues(card);
      const fee = Math.round((values.contractAmount * values.feeRate) / 100);
      const feeInput = card.querySelector('[data-pipeline-field="feeAmount"]');
      if (feeInput) feeInput.value = String(fee);
      paintPipelineResult(card);
    }
    return true;
  }

  if (manual) {
    const id = manual.dataset.pipelineManual;
    const site = (await store.listSites()).find((row) => row.id === id);
    state.manualSiteId = id;
    state.manualDraft = site ? { siteId: id, value: readSiteManual(site) } : null;
    setGroup('manual', { scroll: true });
    await render();
    return true;
  }

  if (save) {
    const card = save.closest('[data-pipeline-site]');
    if (!card) return true;
    try {
      const values = pipelineFormValues(card);
      await store.updateSiteDetails(
        save.dataset.pipelineSave,
        {
          contract: {
            contractAmount: values.contractAmount,
            subcontractAmount: values.subcontractAmount,
            feeAmount: values.feeAmount,
            feeRate: values.feeRate,
          },
          shiftType: values.shiftType,
          leaderIds: values.leaderIds,
          actor: session ? session.name : '대표',
        },
        { actor: session },
      );
      toast('도급가 · 근무 기준 · 담당 팀장을 저장했습니다. 아직 2번 어플에는 보이지 않습니다.');
      await render();
    } catch (error) {
      toast(error.message || '저장하지 못했습니다.', { tone: 'error' });
    }
    return true;
  }

  if (register) {
    const card = register.closest('[data-pipeline-site]');
    if (!card) return true;
    const id = register.dataset.pipelineRegister;
    try {
      const values = pipelineFormValues(card);
      const site = (await store.listSites()).find((row) => row.id === id);
      if (!site) {
        toast('업장을 찾을 수 없습니다.', { tone: 'error' });
        return true;
      }
      if (!values.contractAmount) {
        toast('계약금을 확인해 주세요. 0원이면 매출 · 도급가를 계산할 수 없습니다.', { tone: 'error' });
        return true;
      }
      const zeroPay = !values.subcontractAmount && !values.feeAmount;
      const profit = Math.max(0, values.contractAmount - values.subcontractAmount - values.feeAmount);
      const ok = await confirmDialog({
        title: `${site.name} — 2번 어플에 등록할까요?`,
        message: [
          zeroPay ? '⚠ 도급금액과 수수료가 모두 0원입니다(팀장 도급 정산에 잡히지 않음).' : '',
          `월 계약금 ${fmtWon(values.contractAmount)}`,
          `도급금액 ${fmtWon(values.subcontractAmount)}`,
          `수수료 ${fmtWon(values.feeAmount)} (${values.feeRate}%)`,
          `순수 매출 ${fmtWon(profit)}`,
          `담당 팀장 ${values.leaderIds.length}명`,
          '등록하면 고객사 · 관리팀 어플에 바로 보입니다.',
        ]
          .filter(Boolean)
          .join(' · '),
        confirmLabel: '2번 어플에 등록',
      });
      if (!ok) return true;
      await store.updateSiteDetails(
        id,
        {
          contract: {
            contractAmount: values.contractAmount,
            subcontractAmount: values.subcontractAmount,
            feeAmount: values.feeAmount,
            feeRate: values.feeRate,
            contractDate: site.contract && site.contract.contractDate ? site.contract.contractDate : site.startDate || '',
            billingDay: site.contract && site.contract.billingDay ? site.contract.billingDay : '매월 15일',
          },
          shiftType: values.shiftType,
          leaderIds: values.leaderIds,
          actor: session ? session.name : '대표',
        },
        { actor: session },
      );
      await store.registerSiteToApp(id, { actor: session, note: '3번 관리자 사이트에서 등록' });
      toast(`${site.name} — 2번 고객사 · 관리팀 어플에 등록했습니다.`);
      await render();
    } catch (error) {
      toast(error.message || '2번 어플에 등록하지 못했습니다.', { tone: 'error' });
    }
    return true;
  }

  if (openCard && target.closest('.pipeline-card__head')) {
    state.pipelineOpen = state.pipelineOpen === openCard.dataset.pipelineSite ? '' : openCard.dataset.pipelineSite;
    await render();
    return true;
  }
  return false;
}

/** 접수 카드의 숫자를 칠 때마다 순수 매출을 다시 그립니다. */
export function handlePipelineInput(event) {
  const field = event.target.closest('[data-pipeline-field]');
  if (!field) return false;
  const card = field.closest('[data-pipeline-site]');
  if (!card) return false;
  // 수수료율을 고치면 수수료 금액을 바로 계산해 줍니다(대표가 다시 계산을 누르지 않아도).
  if (field.dataset.pipelineField === 'feeRate') {
    const values = pipelineFormValues(card);
    const feeInput = card.querySelector('[data-pipeline-field="feeAmount"]');
    if (feeInput) feeInput.value = String(Math.round((values.contractAmount * values.feeRate) / 100));
  }
  paintPipelineResult(card);
  return true;
}

/* ---------------- 매뉴얼 편집 ---------------- */

export async function handleManualClick(event, ctx) {
  const target = event.target;
  const { container, state, session, render } = ctx;
  const editor = target.closest('[data-manual-editor]');
  if (!editor) return false;

  const siteId = editor.dataset.manualEditor;
  const sites = await store.listSites();
  const site = sites.find((row) => row.id === siteId);
  if (!site) return false;

  const draftOf = () => {
    if (state.manualDraft && state.manualDraft.siteId === siteId) return state.manualDraft.value;
    return readSiteManual(site);
  };
  const setDraft = (value) => {
    state.manualDraft = { siteId, value };
  };

  const dayKey = target.closest('[data-manual-add-day]');
  if (dayKey) {
    const value = readManualFromDom(container, site);
    const used = new Set(value.days.map((day) => day.key));
    const next = DAY_OPTIONS.find((row) => !used.has(row.key)) || DAY_OPTIONS[1];
    value.days.push({ key: next.key, label: next.label, areas: [{ label: '기본 구역', floors: '', items: [] }] });
    setDraft(value);
    await render();
    return true;
  }

  const removeDay = target.closest('[data-manual-remove-day]');
  if (removeDay) {
    const value = readManualFromDom(container, site);
    value.days.splice(Number(removeDay.dataset.manualRemoveDay), 1);
    setDraft(value);
    await render();
    return true;
  }

  const addArea = target.closest('[data-manual-add-area]');
  if (addArea) {
    const value = readManualFromDom(container, site);
    const day = value.days[Number(addArea.dataset.manualAddArea)];
    if (day) day.areas.push({ label: '', floors: '', items: [] });
    setDraft(value);
    await render();
    return true;
  }

  const removeArea = target.closest('[data-manual-remove-area]');
  if (removeArea) {
    const [dayIndex, areaIndex] = String(removeArea.dataset.manualRemoveArea).split(':').map(Number);
    const value = readManualFromDom(container, site);
    if (value.days[dayIndex]) value.days[dayIndex].areas.splice(areaIndex, 1);
    setDraft(value);
    await render();
    return true;
  }

  const preset = target.closest('[data-manual-preset]');
  if (preset) {
    const name = preset.dataset.manualPreset;
    const value = readManualFromDom(container, site);
    if (!value.days.length) value.days.push({ key: 'mon', label: '월', areas: [{ label: '기본 구역', floors: '', items: [] }] });
    if (!value.days[0].areas.length) value.days[0].areas.push({ label: '기본 구역', floors: '', items: [] });
    const items = value.days[0].areas[0].items;
    if (!items.includes(name)) items.push(name);
    setDraft(value);
    await render();
    toast(`‘${name}’ 항목을 첫 구역에 붙였습니다. [매뉴얼 저장]을 눌러 반영해 주세요.`);
    return true;
  }

  const save = target.closest('[data-manual-save]');
  if (save) {
    try {
      const value = readManualFromDom(container, site);
      await store.saveSiteManual(save.dataset.manualSave, value, { actor: session });
      state.manualDraft = null;
      toast(`${site.name} 청소 매뉴얼을 저장했습니다. 담당팀 · 고객사 화면에 바로 반영됩니다.`);
      await render();
    } catch (error) {
      toast(error.message || '매뉴얼을 저장하지 못했습니다.', { tone: 'error' });
    }
    return true;
  }

  const reset = target.closest('[data-manual-reset]');
  if (reset) {
    state.manualDraft = null;
    await render();
    toast('저장된 매뉴얼로 되돌렸습니다.');
    return true;
  }

  return false;
}

export async function handleManualChange(event, ctx) {
  const { container, state, render } = ctx;
  const select = event.target.closest('[data-manual-site-select]');
  if (!select) return false;
  state.manualSiteId = select.value;
  state.manualDraft = null;
  await render();
  return true;
}

/** 업장의 매뉴얼을 편집용 사본으로 — 없으면 빈 요일 하나로 시작합니다. */
export function readSiteManual(site) {
  const manual = site && site.manual && typeof site.manual === 'object' ? site.manual : {};
  return {
    time: manual.time || '',
    timeNote: manual.timeNote || '',
    days: (Array.isArray(manual.days) ? manual.days : []).map((day) => ({
      key: day.key || 'mon',
      label: day.label || dayLabelOf(day, day.key),
      areas: (Array.isArray(day.areas) ? day.areas : []).map((area) => ({
        label: area.label || '',
        floors: area.floors || '',
        items: Array.isArray(area.items) ? area.items.slice() : [],
      })),
    })),
    revision: manual.revision,
    fridgeWeek: manual.fridgeWeek,
    editedAt: manual.editedAt,
  };
}
