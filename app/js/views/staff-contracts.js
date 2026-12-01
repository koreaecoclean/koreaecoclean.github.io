/**
 * views/staff-contracts.js — 담당팀 「계약서」 탭의 관리 부분 (v2.19.0)
 *
 * 최고관리자(대표)만 씁니다.
 *  · 관리 인원(본부장 · 부장 · 실장 · 팀장) 전원의 계약서를 한 화면에 모읍니다.
 *  · 아직 계약서가 없는 사람은 그 자리에서 [계약서 작성]으로 도급/프리랜서 계약서를 만듭니다.
 *  · 임의로 만든/테스트용 계약서는 [삭제]로 지웁니다(서버 DELETE + 시드 재주입 방지).
 *
 * 금액이 나오는 화면이라 **대표 전용**입니다. 팀장 · 본부장 화면에서는 이 파일의
 * 그리기가 불리지 않고(session.role !== 'admin'), store 쪽에서도 권한을 다시 검사합니다.
 */

import { esc, toast, confirmDialog, setBusy, toISODate } from '../ui.js';
import { store, STAFF_STATUS } from '../store.js';
import { STAFF_TYPES } from '../seed.js';

/** 계약 형태 — 도급이 1순위, 프리랜서·일용·단시간도 함께 씁니다. */
const CONTRACT_TYPES = ['contract', 'freelancer', 'daily', 'parttime'];

/** 관리 인원 — 업장(sites)까지 붙은 목록을 씁니다. */
function leadsOf(state) {
  const leads = (state && state.teamLeads) || [];
  return leads.length ? leads : (state && state.teamAccounts) || [];
}

function emptyForm() {
  return {
    open: false,
    accountId: '',
    employmentType: 'contract',
    monthly: '',
    daily: '',
    hourly: '',
    startDate: '',
    siteIds: [],
    error: '',
  };
}

/** 관리 인원의 계약서 한 줄 — 대표는 열기 · 삭제까지 합니다. */
function contractRow(contract) {
  const meta = STAFF_TYPES[contract.employmentType] || STAFF_TYPES.freelancer;
  const status = STAFF_STATUS[contract.status] || STAFF_STATUS.draft;
  return `
    <div class="my-doc-row" data-team-contract-row="${esc(contract.id)}">
      <div class="my-doc-row__who">
        <strong>${esc(contract.name)} ${esc(contract.roleTitle || '')}</strong>
        <span>${esc(meta.short)} · ${esc(contract.no)} · 업장 ${contract.siteIds.length}곳</span>
      </div>
      <div class="my-doc-row__right">
        <span class="badge ${status.badge}">${esc(status.label)}</span>
        <button class="btn btn--sm btn--ghost" type="button" data-team-contract="${esc(contract.id)}">계약서 열기</button>
        <button class="btn btn--sm btn--danger" type="button" data-staff-contract-delete="${esc(contract.id)}"
          data-staff-contract-name="${esc(`${contract.name} ${contract.roleTitle || ''}`)}"
          data-staff-contract-no="${esc(contract.no)}">삭제</button>
      </div>
    </div>`;
}

/** 계약서가 아직 없는 관리 인원 — 그 자리에서 바로 씁니다. */
function missingRow(lead) {
  return `
    <div class="my-doc-row my-doc-row--missing" data-team-contract-missing="${esc(lead.id)}">
      <div class="my-doc-row__who">
        <strong>${esc(lead.name)} ${esc(lead.title || '팀장')}</strong>
        <span>${esc(lead.phone || '연락처 없음')} · 업장 ${lead.sites.length}곳 · 계약서 없음</span>
      </div>
      <div class="my-doc-row__right">
        <span class="badge">미작성</span>
        <button class="btn btn--sm btn--ghost" type="button" data-staff-contract-new="${esc(lead.id)}">계약서 작성</button>
      </div>
    </div>`;
}

function formTemplate({ accounts, form }) {
  const picked = accounts.find((lead) => lead.id === form.accountId) || null;
  const type = STAFF_TYPES[form.employmentType] ? form.employmentType : 'contract';
  const amountField =
    type === 'daily'
      ? { key: 'daily', label: '일당 (원)', value: form.daily, hint: '하루 기준 금액' }
      : type === 'parttime'
        ? { key: 'hourly', label: '시급 (원)', value: form.hourly, hint: '한 시간 기준 금액' }
        : { key: 'monthly', label: '월 도급금액 (원)', value: form.monthly, hint: '부가세 별도 · 익월 15일 지급' };
  const siteOptions = picked ? picked.sites : [];
  return `
    <section class="panel staff-contract-form" data-staff-contract-form>
      <div class="section-head">
        <h2>계약서 작성</h2>
        <p>${esc((STAFF_TYPES[type] || {}).label || '도급')}</p>
      </div>
      <div class="field">
        <label for="nsc-person">대상 인원</label>
        <select class="input" id="nsc-person" data-nsc-person>
          <option value="">— 관리 인원에서 고르기 —</option>
          ${accounts
            .map(
              (lead) => `<option value="${esc(lead.id)}"${lead.id === form.accountId ? ' selected' : ''}>${esc(lead.name)} ${esc(lead.title || '')}</option>`,
            )
            .join('')}
        </select>
      </div>
      ${
        picked
          ? `<p class="tiny muted" data-nsc-picked>${esc(picked.name)} · ${esc(picked.phone || '연락처 없음')} · 담당 업장 ${picked.sites.length}곳${picked.leaderCode ? ` · 고유코드 ${esc(picked.leaderCode)}` : ''}</p>`
          : '<p class="tiny muted">인원을 고르면 이름 · 연락처 · 담당 업장이 그대로 채워집니다.</p>'
      }
      <div class="field">
        <label for="nsc-type">계약 형태</label>
        <select class="input" id="nsc-type" data-nsc-type>
          ${CONTRACT_TYPES.map(
            (key) => `<option value="${esc(key)}"${key === type ? ' selected' : ''}>${esc((STAFF_TYPES[key] || {}).label || key)}</option>`,
          ).join('')}
        </select>
      </div>
      <div class="field">
        <label for="nsc-amount">${esc(amountField.label)}</label>
        <input class="input" id="nsc-amount" type="number" inputmode="numeric" min="0" step="10000"
               data-nsc-amount="${esc(amountField.key)}" value="${esc(amountField.value || '')}" placeholder="예: 1430000">
        <span class="tiny muted">${esc(amountField.hint)}</span>
      </div>
      <div class="field">
        <label for="nsc-start">계약 시작일</label>
        <input class="input" id="nsc-start" type="date" data-nsc-start value="${esc(form.startDate || toISODate())}">
      </div>
      ${
        siteOptions.length
          ? `<div class="field">
               <label>별첨 업장 <span class="tiny muted">(담당 업장 · 체크를 풀면 빠집니다)</span></label>
               <div class="nsc-sites">
                 ${siteOptions
                   .map(
                     (site) => `<label class="nsc-site"><input type="checkbox" data-nsc-site="${esc(site.id)}"
                       ${form.siteIds.includes(site.id) ? 'checked' : ''}> ${esc(site.name)}</label>`,
                   )
                   .join('')}
               </div>
             </div>`
          : ''
      }
      ${form.error ? `<p class="pin-error">${esc(form.error)}</p>` : ''}
      <div class="btn-row">
        <button class="btn btn--primary" type="button" data-nsc-submit>계약서 만들기</button>
        <button class="btn btn--quiet" type="button" data-nsc-cancel>취소</button>
      </div>
      <p class="hint">계약서를 만들면 바로 서명 화면이 열리고 초대코드가 함께 발급됩니다.</p>
    </section>`;
}

/**
 * 계약서 탭 본문.
 * @param {{session:object, accounts:Array, contracts:Array, form:object}} input
 */
export function staffContractsPanel({ session, accounts = [], contracts = [], form = emptyForm() }) {
  if (!session || session.role !== 'admin') return '';
  const byLead = new Map();
  const orphans = [];
  for (const contract of contracts) {
    const lead =
      accounts.find((row) => contract.accountId && row.id === contract.accountId) ||
      accounts.find((row) => row.name === contract.name) ||
      null;
    if (!lead) {
      orphans.push(contract);
      continue;
    }
    if (!byLead.has(lead.id)) byLead.set(lead.id, []);
    byLead.get(lead.id).push(contract);
  }
  const signed = contracts.filter((row) => row.status === 'signed').length;
  const rows = accounts
    .map((lead) => {
      const mine = byLead.get(lead.id) || [];
      return mine.length ? mine.map(contractRow).join('') : missingRow(lead);
    })
    .join('');
  return `
    <section data-team-docs>
      <div class="section-head">
        <h2>계약서</h2>
        <p>${contracts.length}건${signed ? ` · 체결 ${signed}건` : ''}</p>
      </div>
      <div class="staff-contract-actions">
        <button class="btn btn--primary btn--sm" type="button" data-staff-contract-new="">+ 계약서 작성</button>
        <span class="tiny muted">관리 인원을 골라 도급 · 프리랜서 계약서를 바로 만듭니다.</span>
      </div>
      ${form.open ? formTemplate({ accounts, form }) : ''}
      <div class="panel">
        <div class="section-head"><h2 style="font-size:14px">관리 인원</h2><p>${accounts.length}명</p></div>
        ${rows || '<p class="tiny muted">관리 인원이 아직 없습니다. 관리 → 직원 · 계정에서 등록합니다.</p>'}
      </div>
      ${
        orphans.length
          ? `<div class="panel" data-team-docs-orphans>
               <div class="section-head"><h2 style="font-size:14px">계정 없이 만든 계약서</h2><p>${orphans.length}건</p></div>
               <p class="tiny muted">관리 인원 계정과 연결되지 않은 계약서입니다. 테스트로 만든 계약서는 [삭제]로 지웁니다.</p>
               ${orphans.map(contractRow).join('')}
             </div>`
          : ''
      }
      <p class="hint">계약서의 별첨(업장 표)은 그 사람이 맡은 업장과 함께 맞춰집니다. 삭제한 계약서는 다시 살아나지 않습니다.</p>
    </section>`;
}

/** 계약서를 만듭니다 — 인원 · 형태 · 금액을 확인하고 저장한 뒤 서명 화면을 엽니다. */
async function submitContract({ session, state, render, openSheet, container }) {
  const form = state.staffContractForm || emptyForm();
  const accounts = leadsOf(state);
  // 화면에 적힌 값을 그대로 읽습니다(입력 중 다시 그려져도 값이 남도록).
  const find = (selector) => (container ? container.querySelector(selector) : null);
  const personInput = find('#nsc-person');
  const startInput = find('[data-nsc-start]');
  const amountInput = find('[data-nsc-amount]');
  const accountId = (personInput && personInput.value) || form.accountId;
  const lead = accounts.find((row) => row.id === accountId) || null;
  if (!lead) {
    state.staffContractForm = { ...form, open: true, error: '계약서를 만들 인원을 골라 주세요.' };
    await render();
    return;
  }
  const type = STAFF_TYPES[form.employmentType] ? form.employmentType : 'contract';
  const amountKey = (amountInput && amountInput.dataset.nscAmount) || (type === 'daily' ? 'daily' : type === 'parttime' ? 'hourly' : 'monthly');
  const amount = Number(String((amountInput ? amountInput.value : form[amountKey]) || '').replace(/[^0-9]/g, '')) || 0;
  const startDate = (startInput && startInput.value) || form.startDate || toISODate();
  if (!amount) {
    state.staffContractForm = {
      ...form,
      open: true,
      error:
        type === 'daily' ? '일당을 입력해 주세요.' : type === 'parttime' ? '시급을 입력해 주세요.' : '월 도급금액을 입력해 주세요.',
    };
    await render();
    return;
  }
  try {
    const contract = await store.addStaffContract(
      {
        accountId: lead.id,
        name: lead.name,
        phone: lead.phoneDigits || lead.phone,
        roleTitle: lead.title,
        employmentType: type,
        monthlyAmount: amountKey === 'monthly' ? amount : 0,
        dailyAmount: amountKey === 'daily' ? amount : 0,
        hourlyAmount: amountKey === 'hourly' ? amount : 0,
        startDate,
        settlementDay: '15',
        siteIds: form.siteIds || [],
      },
      { actor: session },
    );
    state.staffContractForm = emptyForm();
    state.teamContracts = await store.listStaffContracts({}, { actor: session });
    await render();
    toast(`${contract.name} ${contract.no} 계약서를 만들었습니다. 초대코드 ${contract.inviteCode}`, { duration: 8000 });
    if (openSheet) await openSheet(contract.id);
  } catch (error) {
    state.staffContractForm = { ...form, open: true, error: error.message || '계약서를 만들지 못했습니다.' };
    await render();
    toast(error.message || '계약서를 만들지 못했습니다.', { tone: 'error' });
  }
}

/**
 * 클릭 처리 — 처리했으면 true.
 * @returns {Promise<boolean>}
 */
export async function handleStaffContractClick(event, { session, state, render, container, openSheet }) {
  if (!session || session.role !== 'admin') return false;

  const openNew = event.target.closest('[data-staff-contract-new]');
  if (openNew) {
    const accountId = openNew.dataset.staffContractNew || '';
    const lead = leadsOf(state).find((row) => row.id === accountId) || null;
    state.staffContractForm = {
      ...emptyForm(),
      open: true,
      accountId: lead ? lead.id : '',
      startDate: toISODate(),
      siteIds: lead ? lead.sites.map((site) => site.id) : [],
    };
    await render();
    const form = container ? container.querySelector('[data-staff-contract-form]') : null;
    if (form && form.scrollIntoView) form.scrollIntoView({ block: 'center', behavior: 'smooth' });
    return true;
  }
  if (event.target.closest('[data-nsc-cancel]')) {
    state.staffContractForm = { ...(state.staffContractForm || emptyForm()), open: false, error: '' };
    await render();
    return true;
  }
  const amountInput = event.target.closest('[data-nsc-amount]');
  if (amountInput) {
    state.staffContractForm = {
      ...(state.staffContractForm || emptyForm()),
      [amountInput.dataset.nscAmount]: amountInput.value,
    };
    return true;
  }
  const siteBox = event.target.closest('[data-nsc-site]');
  if (siteBox) {
    const id = siteBox.dataset.nscSite;
    const list = new Set((state.staffContractForm || {}).siteIds || []);
    if (siteBox.checked) list.add(id);
    else list.delete(id);
    state.staffContractForm = { ...(state.staffContractForm || emptyForm()), siteIds: [...list] };
    return true;
  }
  const submit = event.target.closest('[data-nsc-submit]');
  if (submit) {
    setBusy(submit, true, '만드는 중…');
    try {
      await submitContract({ session, state, render, openSheet, container });
    } finally {
      setBusy(submit, false);
    }
    return true;
  }
  const remove = event.target.closest('[data-staff-contract-delete]');
  if (remove) {
    const id = remove.dataset.staffContractDelete;
    const contract = (state.teamContracts || []).find((row) => row.id === id) || null;
    const who =
      remove.dataset.staffContractName || (contract ? `${contract.name} ${contract.roleTitle || ''}` : '직원');
    const no = remove.dataset.staffContractNo || (contract ? contract.no : '');
    const signed = contract && contract.status === 'signed';
    const ok = await confirmDialog({
      title: `${who} 계약서를 삭제할까요?`,
      message: `${no ? `${no} · ` : ''}${signed ? '서명이 끝난 계약서입니다. ' : ''}삭제하면 목록에서 사라지고 서버에서도 지워집니다.\n지운 계약서는 다시 살아나지 않습니다.`,
      confirmLabel: '삭제',
      tone: 'danger',
    });
    if (!ok) return true;
    setBusy(remove, true, '삭제 중…');
    try {
      await store.removeStaffContract(id, { actor: session });
      state.teamContracts = (state.teamContracts || []).filter((row) => row.id !== id);
      await render();
      toast(`${who} 계약서${no ? ` ${no}` : ''}를 삭제했습니다.`);
    } catch (error) {
      toast(error.message || '계약서를 삭제하지 못했습니다.', { tone: 'error' });
    } finally {
      setBusy(remove, false);
    }
    return true;
  }
  return false;
}

/** 값이 바뀌었을 때 — 인원 · 계약 형태에 맞춰 화면을 다시 그립니다. */
export async function handleStaffContractChange(event, { state, render }) {
  const person = event.target.closest('[data-nsc-person]');
  if (person) {
    const accountId = person.value || '';
    const lead = leadsOf(state).find((row) => row.id === accountId) || null;
    state.staffContractForm = {
      ...(state.staffContractForm || emptyForm()),
      open: true,
      accountId,
      siteIds: lead ? lead.sites.map((site) => site.id) : [],
      error: '',
    };
    await render();
    return true;
  }
  const type = event.target.closest('[data-nsc-type]');
  if (type) {
    state.staffContractForm = {
      ...(state.staffContractForm || emptyForm()),
      open: true,
      employmentType: type.value || 'contract',
      error: '',
    };
    await render();
    return true;
  }
  const start = event.target.closest('[data-nsc-start]');
  if (start) {
    state.staffContractForm = { ...(state.staffContractForm || emptyForm()), open: true, startDate: start.value || '' };
    return true;
  }
  return false;
}
