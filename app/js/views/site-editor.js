/**
 * views/site-editor.js — 업장 정보 통합 수정 (v2.18.5)
 *
 * 대표 요청: "업장 자체에 내용 수정하는게 있으면 좋겠어"
 *  업장 카드 / 업체방 미리보기 위의 [업장 정보 수정] 을 누르면 한 장의 창이 열리고,
 *  기본 정보 · 일정·계약 기간 · 금액·정산 · 담당 및 운영을 한 번에 고쳐 저장합니다.
 *
 *  · 최고관리자(대표)만 엽니다. (본부장 · 팀장 · 고객사는 단추가 보이지 않고,
 *    store.updateSiteDetails · syncSiteLeaders 가 서버/store 에서도 거절합니다.)
 *  · 저장하면 store.updateSiteDetails 로 업장 레코드를 고쳐 서버(ecoclean_items)에
 *    바로 반영하고, 바뀐 칸은 업장 변경 이력에 남기고 토스트로 알립니다.
 *  · phone 뒤로가기(js/history.js)와 이어 두어, 창이 열린 채로 뒤로가기를 누르면
 *    앱이 아니라 이 창만 닫힙니다.
 */

import { $, esc, toast, fmtWon, setBusy } from '../ui.js';
import {
  store,
  SCHEDULE_DAYS,
  normalizeContract,
} from '../store.js';
import { CATEGORY_META, CUSTOM_CATEGORY_KEY, categoryMetaOf } from '../seed.js';
import { getSession } from '../auth.js';
import { pushOverlay, overlayClosed } from '../history.js';
import { processPresetFieldHtml, handlePresetClick } from './presets.js';

const OVERLAY_KEY = 'site-editor';

let box = null;
let editing = null; // { site, leaders }
let savedCallback = null;
let saving = false;

/* ------------------------------------------------------------------ */
/* 작은 조각                                                            */
/* ------------------------------------------------------------------ */

/** 날짜 입력칸은 YYYY-MM-DD 만 받습니다. */
function datePart(value) {
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(String(value || '').trim());
  return match ? match[1] : '';
}

function won(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? String(Math.round(number)) : '';
}

function textField(key, label, value, options = {}) {
  const attrs = [
    `type="${options.type || 'text'}"`,
    `data-se-field="${key}"`,
    `value="${esc(value || '')}"`,
    options.placeholder ? `placeholder="${esc(options.placeholder)}"` : '',
    options.maxlength ? `maxlength="${Number(options.maxlength)}"` : '',
    options.readonly ? 'readonly aria-readonly="true"' : '',
    options.autocomplete ? `autocomplete="${esc(options.autocomplete)}"` : '',
  ]
    .filter(Boolean)
    .join(' ');
  return `<div class="field">
      <label for="se-${key}">${esc(label)}${options.required ? ' <span class="se-req">*</span>' : ''}</label>
      <input class="input" id="se-${key}" ${attrs}>
      ${options.hint ? `<span class="field__hint">${options.hint}</span>` : ''}
    </div>`;
}

function moneyField(key, label, value, hint = '') {
  return `<div class="field">
      <label for="se-${key}">${esc(label)}</label>
      <input class="input" id="se-${key}" type="number" inputmode="numeric" min="0" step="1000"
             value="${esc(won(value))}" data-se-field="${key}" data-se-money>
      ${hint ? `<span class="field__hint">${hint}</span>` : ''}
    </div>`;
}

function textAreaField(key, label, value, rows = 2, hint = '', extra = '') {
  return `<div class="field">
      <label for="se-${key}">${esc(label)}</label>
      <textarea class="textarea" id="se-${key}" rows="${Number(rows) || 2}" data-se-field="${key}" ${extra}>${esc(value || '')}</textarea>
      ${hint ? `<span class="field__hint">${hint}</span>` : ''}
    </div>`;
}

function dayChips(attr, selected, { daily = false } = {}) {
  const keys = Array.isArray(selected) ? selected : [];
  const chips = SCHEDULE_DAYS.map(
    (day) => `<label class="chip chip--check"><input type="checkbox" ${attr}="${day.key}"
      ${keys.includes(day.key) ? 'checked' : ''}><span>${esc(day.label)}</span></label>`,
  ).join('');
  const dailyChip = daily
    ? `<label class="chip chip--check"><input type="checkbox" ${attr}="daily"
        ${keys.includes('daily') ? 'checked' : ''}><span>매일</span></label>`
    : '';
  return `<div class="chips se-days">${chips}${dailyChip}</div>`;
}

/* ------------------------------------------------------------------ */
/* 창                                                                  */
/* ------------------------------------------------------------------ */

function ensureModal() {
  if (box) return box;
  box = document.createElement('div');
  box.className = 'site-editor';
  box.id = 'site-editor';
  box.hidden = true;
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', '업장 정보 수정');
  box.innerHTML = `
    <div class="site-editor__bar">
      <button class="btn btn--sm btn--quiet" type="button" data-se="close">닫기</button>
      <strong data-se-title>업장 정보 수정</strong>
      <span class="badge badge--done">대표 전용</span>
    </div>
    <form class="site-editor__form" data-se-form novalidate>
      <div class="site-editor__body" data-se-body></div>
      <div class="site-editor__foot">
        <p class="site-editor__note" data-se-note>저장하면 고객사 · 담당팀 화면에 바로 반영됩니다.</p>
        <div class="btn-row btn-row--stack">
          <button class="btn btn--quiet" type="button" data-se="close">취소</button>
          <button class="btn btn--primary" type="submit" data-se-save>저장</button>
        </div>
      </div>
    </form>`;
  box.addEventListener('click', onClick);
  box.addEventListener('change', onChange);
  box.addEventListener('input', onInput);
  box.addEventListener('submit', onSubmit);
  document.body.appendChild(box);
  return box;
}

/**
 * 통합 업장 정보 수정 창을 엽니다.
 * @param {string} siteId 업장 id
 * @param {{ onSaved?: (site: object) => void }} options 저장 뒤 화면을 다시 그릴 때 부를 함수
 */
export async function openSiteEditor(siteId, { onSaved = null } = {}) {
  const session = await getSession().catch(() => null);
  if (!session || session.role !== 'admin') {
    toast('업장 정보 수정은 대표(최고관리자)만 할 수 있습니다.', { tone: 'error' });
    return false;
  }
  const site = await store.getSite(siteId, { raw: true }).catch(() => null);
  if (!site) {
    toast('업장을 찾을 수 없습니다. 화면을 새로 고친 뒤 다시 시도해 주세요.', { tone: 'error' });
    return false;
  }
  const leaders = (await store.listAccounts({ role: 'leader' }, { actor: session }).catch(() => [])) || [];
  await store.loadPresets().catch(() => null);

  const node = ensureModal();
  editing = { site, leaders, session };
  savedCallback = typeof onSaved === 'function' ? onSaved : null;
  $('[data-se-title]', node).textContent = `${site.name} · 업장 정보 수정`;
  $('[data-se-body]', node).innerHTML = bodyTemplate(site, leaders);
  $('[data-se-body]', node).scrollTop = 0;
  refreshNetProfit();

  const wasOpen = !node.hidden;
  node.hidden = false;
  document.body.classList.add('site-editor-open');
  if (!wasOpen) pushOverlay(OVERLAY_KEY, closeSiteEditor);
  const first = $('[data-se-field="name"]', node);
  if (first && typeof first.focus === 'function') first.focus({ preventScroll: true });
  return true;
}

/** 창을 닫습니다(단추 · 취소 · 저장 뒤 자동 닫힘 · 뒤로가기 모두 이 함수로). */
export function closeSiteEditor() {
  if (!box) return;
  const wasOpen = !box.hidden;
  box.hidden = true;
  document.body.classList.remove('site-editor-open');
  // 저장 중에 닫혀도 버튼이 잠긴 채 남지 않게 합니다.
  const button = $('[data-se-save]', box);
  if (button) setBusy(button, false);
  editing = null;
  savedCallback = null;
  saving = false;
  if (wasOpen) overlayClosed(OVERLAY_KEY);
}

export function isSiteEditorOpen() {
  return !!(box && !box.hidden);
}

/* ------------------------------------------------------------------ */
/* 창 내용                                                             */
/* ------------------------------------------------------------------ */

function bodyTemplate(site, leaders) {
  const contract = normalizeContract(site.contract);
  const ops = (site.ops && typeof site.ops === 'object' && site.ops) || {};
  const schedule = (site.schedule && typeof site.schedule === 'object' && site.schedule) || {};
  const storedDays = Array.isArray(schedule.days) ? schedule.days : [];
  const offDays = Array.isArray(schedule.offDays) ? schedule.offDays : [];
  const offDates = Array.isArray(schedule.offDates) ? schedule.offDates : [];
  const meta = categoryMetaOf(site);
  const chosen = leaders
    .filter((leader) => (leader.assignedSiteIds || []).includes(site.id) || (site.manager && leader.name === site.manager))
    .map((leader) => leader.id);
  const isCustom = site.category === CUSTOM_CATEGORY_KEY;
  const net = contract.contractAmount - contract.subcontractAmount - contract.feeAmount;

  return `
    <section class="se-head">
      <div>
        <strong>${esc(site.name)}</strong>
        <span>${esc(site.code)} · ${esc(meta.short || '')} · ${esc(site.frequency || '주기 미정')}</span>
      </div>
      <span class="badge">업장 전체</span>
    </section>

    <section class="se-section" data-se-section="basic">
      <h3>1. 기본 정보</h3>
      <div class="field-row">
        ${textField('name', '업장명', site.name, { required: true, maxlength: 60, placeholder: '예: (주)영일' })}
        ${textField('area', '면적 (평수)', site.area, { maxlength: 40, placeholder: '예: 약 95㎡ (29평)' })}
      </div>
      <div class="field-row">
        <div class="field">
          <label for="se-category">업종</label>
          <select class="select" id="se-category" data-se-field="category">
            ${Object.entries(CATEGORY_META)
              .map(
                ([key, item]) =>
                  `<option value="${esc(key)}"${key === site.category ? ' selected' : ''}>${esc(item.label)}</option>`,
              )
              .join('')}
          </select>
        </div>
        <div class="field" data-se-custom ${isCustom ? '' : 'hidden'}>
          <label for="se-category-label">업종명 (직접 입력)</label>
          <input class="input" id="se-category-label" type="text" maxlength="40"
                 value="${esc(site.categoryLabel || '')}" data-se-field="categoryLabel"
                 placeholder="예: 유품정리 · 방역 · 특수청소">
          <span class="field__hint">목록에 없는 업종은 여기에 적어 주세요. 적은 이름 그대로 저장됩니다.</span>
        </div>
      </div>
      ${textField('address', '주소', site.address, { maxlength: 120, placeholder: '예: 서울 양천구 남부순환로 00, 0층' })}

      <p class="details-head">고객사 · 담당자</p>
      <div class="field-row">
        ${textField('clientName', '고객사명', site.clientName, { maxlength: 60 })}
        ${textField('ceoName', '대표자', site.ceoName, { maxlength: 30 })}
      </div>
      <div class="field-row">
        ${textField('bizNumber', '사업자번호', site.bizNumber, { maxlength: 20, placeholder: '예: 123-45-67890' })}
        ${textField('contactName', '담당자 성함', site.contactName, { maxlength: 30, placeholder: '예: 홍길동 과장' })}
      </div>
      <div class="field-row">
        ${textField('contactPhone', '담당자 연락처', site.contactPhone, { type: 'tel', maxlength: 20, placeholder: '예: 010-0000-0000' })}
        ${textField('taxEmail', '세금계산서 이메일', site.taxEmail, { type: 'email', maxlength: 80, placeholder: '예: tax@company.co.kr' })}
      </div>
    </section>

    <section class="se-section" data-se-section="period">
      <h3>2. 일정 · 계약 기간</h3>
      <div class="field-row">
        <div class="field">
          <label for="se-startDate">계약 시작일</label>
          <input class="input" id="se-startDate" type="date" value="${esc(datePart(site.startDate))}" data-se-field="startDate">
        </div>
        <div class="field">
          <label for="se-endDate">계약 종료일</label>
          <input class="input" id="se-endDate" type="date" value="${esc(datePart(contract.endDate))}" data-se-field="endDate">
        </div>
      </div>
      <div class="field-row">
        <div class="field">
          <label for="se-manageStartDate">관리 시작일 (현재 담당팀)</label>
          <input class="input" id="se-manageStartDate" type="date" value="${esc(datePart(site.manageStartDate))}" data-se-field="manageStartDate">
          <span class="field__hint">담당팀이 바뀌면 새 시작일로 고쳐 주세요. 변경 이력에 남습니다.</span>
        </div>
        <div class="field">
          <label for="se-contractDate">계약일 (체결일)</label>
          <input class="input" id="se-contractDate" type="date" value="${esc(datePart(contract.contractDate))}" data-se-field="contractDate">
        </div>
      </div>

      <p class="details-head">방문 · 청소 시간</p>
      <div class="field">
        <label for="se-frequency">방문 주기 (문구)</label>
        <input class="input" id="se-frequency" type="text" maxlength="60" value="${esc(site.frequency || '')}"
               data-se-field="frequency" placeholder="예: 주 3회 (월 · 수 · 금)">
        <span class="field__hint">
          고객사 · 견적서에 그대로 보이는 문구입니다.
          <button class="link-btn" type="button" data-se="fill-frequency">아래 요일로 문구 채우기</button>
        </span>
      </div>
      <div class="field-row">
        <div class="field">
          <label for="se-shiftType">근무 기준 <span class="tiny muted">— 도급 일할 정산 기준일</span></label>
          <select class="select" id="se-shiftType" data-se-field="shiftType">
            <option value="day"${site.shiftType === 'night' ? '' : ' selected'}>주간 기준 — 그 날짜로 집계</option>
            <option value="night"${site.shiftType === 'night' ? ' selected' : ''}>야간 기준 — 완료예정일(익일)로 집계</option>
          </select>
          <span class="field__hint">야간은 전날 저녁에 청소해도 고객사 출근 전까지면 다음 날(완료예정일) 한 번으로 셉니다.</span>
        </div>
        <div class="field">
          <label for="se-nightFrom">야간 인정 시각</label>
          <input class="input" id="se-nightFrom" type="time" value="${esc(site.nightFrom || '18:00')}" data-se-field="nightFrom">
          <span class="field__hint">이 시각 이후 시작한 청소는 익일 기준일로 집계합니다(업장 출입 시간에 맞춰 조정).</span>
        </div>
      </div>
      <div class="field">
        <label for="se-monthlyCount">월 예정 청소횟수 <span class="tiny muted">— 비우면 청소 요일에서 자동 계산</span></label>
        <input class="input" id="se-monthlyCount" type="number" inputmode="numeric" min="0" max="93" step="1" value="${Number(site.monthlyCount) || ''}" data-se-field="monthlyCount" placeholder="예: 22">
        <span class="field__hint">도급가 일할 계산의 나누는 값입니다. 직접 넣은 값이 있으면 요일 계산 대신 이 값을 씁니다.</span>
      </div>
      <div class="field">
        <label>청소 요일 <span class="tiny muted">— 일정을 만드는 요일</span></label>
        ${dayChips('data-se-day', storedDays, { daily: true })}
        <span class="field__hint">모두 비우면 위 방문 주기 문구에서 요일을 읽어 일정을 만듭니다.</span>
      </div>
      <div class="field-row">
        <div class="field">
          <label for="se-startTime">청소 시작 시간</label>
          <input class="input" id="se-startTime" type="time" value="${esc(schedule.startTime || '')}" data-se-field="startTime">
        </div>
        <div class="field">
          <label for="se-endTime">청소 종료 시간</label>
          <input class="input" id="se-endTime" type="time" value="${esc(schedule.endTime || '')}" data-se-field="endTime">
        </div>
      </div>

      <p class="details-head">휴무</p>
      <div class="field">
        <label>정기 휴무 요일</label>
        ${dayChips('data-se-off-day', offDays)}
        <span class="field__hint">체크한 요일에는 일정이 만들어지지 않습니다.</span>
      </div>
      <div class="field">
        <label for="se-offDates">특정 휴무일</label>
        <input class="input" id="se-offDates" type="text" maxlength="400"
               value="${esc(offDates.join(', '))}" data-se-field="offDates"
               placeholder="예: 2026-12-25, 2027-01-01">
        <span class="field__hint">쉼표로 구분해 여러 날을 적을 수 있습니다. 그 날은 일정에서 빠집니다.</span>
      </div>
    </section>

    <section class="se-section" data-se-section="money">
      <h3>3. 금액 · 정산 <span class="tiny muted">대표 전용</span></h3>
      <div class="field-row">
        ${moneyField('contractAmount', '월 계약금 (원)', contract.contractAmount, '고객사에서 받는 금액')}
        ${moneyField('subcontractAmount', '월 도급가 (원)', contract.subcontractAmount, '담당팀장에게 지급하는 금액 · 팀장 화면에 표시')}
      </div>
      <div class="field-row">
        ${moneyField('feeAmount', '수수료 (원)', contract.feeAmount, '건물 관리비 등 따로 나가는 금액 · 없으면 비워 두세요')}
        <div class="field">
          <label for="se-net">순수 매출 (자동 계산)</label>
          <input class="input" id="se-net" type="text" value="${esc(fmtWon(net))}" data-se-net readonly aria-readonly="true">
          <span class="field__hint">계약금 − 도급가 − 수수료</span>
        </div>
      </div>
      <div class="field-row">
        <div class="field">
          <label for="se-billingDay">청구일</label>
          <input class="input" id="se-billingDay" type="text" maxlength="20" value="${esc(contract.billingDay || '')}"
                 data-se-field="billingDay" placeholder="예: 익월 15일">
          <span class="field__hint">청구서 납기일을 계산할 때 씁니다.</span>
        </div>
        <div class="field">
          <label for="se-vatIncluded">부가세 구분</label>
          <select class="select" id="se-vatIncluded" data-se-field="vatIncluded">
            <option value="false"${contract.vatIncluded ? '' : ' selected'}>부가세 별도</option>
            <option value="true"${contract.vatIncluded ? ' selected' : ''}>부가세 포함</option>
          </select>
          <span class="field__hint">‘별도’이면 월 청구에 부가세 10%를 더합니다.</span>
        </div>
      </div>
    </section>

    <section class="se-section" data-se-section="ops">
      <h3>4. 담당 및 운영</h3>
      <div class="field">
        <label>담당 팀장 <span class="tiny muted">— 여러 명을 함께 배정할 수 있습니다</span></label>
        ${
          leaders.length
            ? `<div class="chips se-leaders">
                 ${leaders
                   .map(
                     (leader) => `<label class="chip chip--check"><input type="checkbox" data-se-leader="${esc(leader.id)}"
                       ${chosen.includes(leader.id) ? 'checked' : ''}><span>${esc(leader.name)} ${esc(leader.title || '팀장')}</span></label>`,
                   )
                   .join('')}
               </div>
               <span class="field__hint">체크를 풀면 그 팀장 화면에서 이 업장이 사라집니다(지난 기록은 남습니다). 저장하면 담당 팀장 계약서 별첨도 함께 맞춰집니다.</span>`
            : '<span class="tiny muted">등록된 팀장 계정이 없습니다. [직원] 묶음에서 먼저 직원을 등록해 주세요.</span>'
        }
      </div>
      ${textField('managerRole', '담당 직함', site.managerRole || '팀장', { maxlength: 20, placeholder: '예: 팀장 · 부장 · 본부장' })}

      <p class="details-head">현장 운영 정보 (담당팀 화면에 표시)</p>
      ${textAreaField('accessMethod', '출입방법', ops.accessMethod, 2, '예: 공동현관 #1234 · 관리사무소에서 출입카드 수령')}
      <div class="field-row">
        ${textAreaField('trashLocation', '쓰레기 배출 위치', ops.trashLocation, 2, '예: 5층 화장실 옆 분리수거함')}
        ${textAreaField('parkingMethod', '주차 방법', ops.parkingMethod, 2, '예: 지하 1층 30분 무료 · 차량 번호 등록')}
      </div>
      ${textAreaField('process', '청소 공정', ops.process, 5, '줄바꿈으로 단계를 나눠도 됩니다. 정해진 공정을 누르면 아래에 순서대로 붙습니다.', 'data-ops-field="process"')}
      ${processPresetFieldHtml({ editable: true })}
      ${textAreaField('note', '비고 / 메모', contract.note, 2, '업장 전체에 남길 메모입니다(청구서 · 계약서 내부 참고).', 'maxlength="300"')}
    </section>

    <p class="tiny muted se-foot-hint">
      저장하면 서버(ecoclean_items)에 바로 반영되고, 바뀐 칸은 업장 변경 이력에 남습니다.
      고객사 · 담당팀 화면에는 금액을 빼고 나머지가 그대로 보입니다.
    </p>`;
}

/* ------------------------------------------------------------------ */
/* 화면 처리                                                           */
/* ------------------------------------------------------------------ */

function onInput(event) {
  if (event.target.closest('[data-se-money]')) refreshNetProfit();
}

function onChange(event) {
  const category = event.target.closest('[data-se-field="category"]');
  if (category) {
    const custom = $('[data-se-custom]', box);
    if (custom) {
      custom.hidden = category.value !== CUSTOM_CATEGORY_KEY;
      if (custom.hidden) {
        const input = $('[data-se-field="categoryLabel"]', box);
        if (input) input.value = '';
      } else {
        const input = $('[data-se-field="categoryLabel"]', box);
        if (input && typeof input.focus === 'function') input.focus({ preventScroll: true });
      }
    }
  }
}

async function onClick(event) {
  // 정해진 청소공정 · 비품 이름 추가/삭제 · 공정에 붙이기 (presets.js 공용 처리)
  if (await handlePresetClick(event, { actor: editing ? editing.session : null })) return;

  const action = event.target.closest('[data-se]');
  if (!action) return;
  const kind = action.dataset.se;
  if (kind === 'close') {
    closeSiteEditor();
    return;
  }
  if (kind === 'fill-frequency') {
    const input = $('[data-se-field="frequency"]', box);
    if (!input) return;
    const days = checkedValues('[data-se-day]');
    input.value = frequencyText(days);
    input.focus({ preventScroll: true });
  }
}

function checkedValues(selector) {
  if (!box) return [];
  return Array.from(box.querySelectorAll(selector))
    .filter((input) => input.checked)
    .map((input) => input.dataset.seDay || input.dataset.seOffDay || input.dataset.seLeader || '')
    .filter(Boolean);
}

function frequencyText(days) {
  const list = Array.isArray(days) ? days : [];
  if (!list.length) return '주 1회 (일정 협의)';
  if (list.includes('daily')) return '주 7회 (매일)';
  const labels = SCHEDULE_DAYS.filter((day) => list.includes(day.key)).map((day) => day.label);
  return `주 ${labels.length}회 (${labels.join(' · ')})`;
}

function refreshNetProfit() {
  if (!box) return;
  const amount = (key) => Number($(`[data-se-field="${key}"]`, box)?.value) || 0;
  const out = $('[data-se-net]', box);
  if (out) out.value = fmtWon(amount('contractAmount') - amount('subcontractAmount') - amount('feeAmount'));
}

/* ------------------------------------------------------------------ */
/* 저장                                                                */
/* ------------------------------------------------------------------ */

function valueOf(key) {
  const input = box ? $(`[data-se-field="${key}"]`, box) : null;
  return input ? String(input.value || '').trim() : '';
}

/** 쉼표·줄바꿈으로 적은 날짜를 YYYY-MM-DD 만 남겨 정리합니다. */
function parseDates(text) {
  return String(text || '')
    .split(/[,\s·]+/)
    .map((value) => datePart(value))
    .filter(Boolean);
}

/** 적었는데 날짜로 읽지 못한 토막 — 조용히 사라지지 않게 알려 줌니다. */
function unreadableDates(text) {
  return String(text || '')
    .split(/[,\s·]+/)
    .map((value) => value.trim())
    .filter((value) => value && !datePart(value));
}

/**
 * 비고에 적힌 부가세 문구를 고른 값과 맞춥니다.
 *  · 「부가세 별도」만 적혀 있는데 ‘포함’을 고르면 그 글만 바꿔 두고,
 *  · 부가세 이야기가 없는 비고는 건드리지 않습니다.
 */
function syncVatNote(note, vatIncluded) {
  const text = String(note || '');
  const want = vatIncluded ? '부가세 포함' : '부가세 별도';
  const other = vatIncluded ? '부가세 별도' : '부가세 포함';
  if (text.includes(want)) return text;
  if (text.includes(other)) return text.replace(other, want);
  return text;
}

async function onSubmit(event) {
  event.preventDefault();
  if (!box || saving) return;
  const current = editing;
  if (!current) return;

  const name = valueOf('name');
  if (!name) {
    toast('업장명을 입력해 주세요.', { tone: 'error' });
    const input = $('[data-se-field="name"]', box);
    if (input) input.focus({ preventScroll: true });
    return;
  }
  const category = valueOf('category');
  const categoryLabel = valueOf('categoryLabel');
  if (category === CUSTOM_CATEGORY_KEY && !categoryLabel) {
    toast('업종을 직접 입력해 주세요. (예: 유품정리 · 방역)', { tone: 'error' });
    const input = $('[data-se-field="categoryLabel"]', box);
    if (input) input.focus({ preventScroll: true });
    return;
  }

  const leaderIds = checkedValues('[data-se-leader]');
  const selectedLeaders = current.leaders.filter((leader) => leaderIds.includes(leader.id));
  const kept = selectedLeaders.find((leader) => current.site.manager && leader.name === current.site.manager);
  const primary = kept || selectedLeaders[0] || null;
  // 계정이 없는 이름으로만 적혀 있던 담당(예전 자료)은, 팀장을 새로 고르지 않았다면 지우지 않습니다.
  const legacyManager = current.site.manager || '';
  const legacyHasAccount = current.leaders.some((leader) => leader.name === legacyManager);
  const managerName = selectedLeaders.length
    ? primary
      ? primary.name
      : ''
    : legacyHasAccount
      ? ''
      : legacyManager;

  const offDatesRaw = valueOf('offDates');
  const offDatesBad = unreadableDates(offDatesRaw);
  if (offDatesBad.length) {
    toast(`특정 휴무일은 2026-12-25 처럼 날짜로 적어 주세요. (읽지 못한 값: ${offDatesBad.slice(0, 3).join(', ')})`, {
      tone: 'error',
      duration: 6000,
    });
    const input = $('[data-se-field="offDates"]', box);
    if (input) input.focus({ preventScroll: true });
    return;
  }

  const patch = {
    name,
    category,
    categoryLabel,
    address: valueOf('address'),
    area: valueOf('area'),
    clientName: valueOf('clientName'),
    ceoName: valueOf('ceoName'),
    bizNumber: valueOf('bizNumber'),
    contactName: valueOf('contactName'),
    contactPhone: valueOf('contactPhone'),
    taxEmail: valueOf('taxEmail'),
    frequency: valueOf('frequency'),
    shiftType: valueOf('shiftType') === 'night' ? 'night' : 'day',
    nightFrom: valueOf('nightFrom') || '18:00',
    monthlyCount: valueOf('monthlyCount'),
    startDate: valueOf('startDate'),
    endDate: valueOf('endDate'),
    manageStartDate: valueOf('manageStartDate'),
    manager: managerName,
    managerRole: valueOf('managerRole') || (primary ? primary.title || '팀장' : '팀장'),
    leaderIds,
    contract: {
      contractAmount: valueOf('contractAmount'),
      subcontractAmount: valueOf('subcontractAmount'),
      feeAmount: valueOf('feeAmount'),
      contractDate: valueOf('contractDate'),
      billingDay: valueOf('billingDay'),
      vatIncluded: valueOf('vatIncluded') === 'true',
      note: syncVatNote(valueOf('note'), valueOf('vatIncluded') === 'true'),
    },
    ops: {
      process: valueOf('process'),
      accessMethod: valueOf('accessMethod'),
      trashLocation: valueOf('trashLocation'),
      parkingMethod: valueOf('parkingMethod'),
    },
    schedule: {
      days: checkedValues('[data-se-day]'),
      startTime: valueOf('startTime'),
      endTime: valueOf('endTime'),
      offDays: checkedValues('[data-se-off-day]'),
      offDates: parseDates(offDatesRaw),
    },
    actor: current.session.name,
  };

  const button = $('[data-se-save]', box);
  saving = true;
  setBusy(button, true, '저장 중…');
  try {
    const saved = await store.updateSiteDetails(current.site.id, patch, { actor: current.session });
    toast(`${saved.name} 업장 정보를 저장했습니다.`);
    const after = savedCallback;
    saving = false;
    // 다음에 다시 열었을 때 저장 단추가 잠겨 있지 않게 바로 풀어 둡니다.
    setBusy(button, false);
    closeSiteEditor();
    if (after) {
      try {
        await after(saved);
      } catch (error) {
        console.warn('[site-editor] 화면을 다시 그리지 못했습니다', error);
      }
    }
  } catch (error) {
    saving = false;
    setBusy(button, false);
    toast(error.message || '업장 정보를 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.', { tone: 'error', duration: 6000 });
  }
}
