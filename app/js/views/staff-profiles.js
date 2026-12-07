/**
 * views/staff-profiles.js — 2번 관리자 폴더 「직원관리」 7종 (v2.28.0)
 *
 *  대표(최고관리자)가 팀장 · 직원 한 사람마다 아래 7가지를 한 화면에서 보고 고칩니다.
 *
 *    ① 민원리스트 : 그 사람이 맡은 업장에 접수된 민원 · 문의를 자동으로 모아 보여 주고,
 *                   사람에 대한 메모 · 이력을 함께 남깁니다.
 *    ② 스킬북     : 가능 공정 · 특기 · 자격 · 숙련도 (빠른 선택 + 직접 입력)
 *    ③ 성격       : 성향 · 근무 스타일 · 고객 응대 메모
 *    ④ 연락처     : 기본 전화번호(로그인 ID) + 비상연락처
 *    ⑤ 차량번호   : 차량번호 · 차종 · 적재 메모
 *    ⑥ 장비목록   : 보유 · 지급 청소 장비 (추가 · 삭제)
 *    ⑦ 매출현황   : 맡은 업장 수 · 월 도급액 합계 · 계약금 · 수수료 · 순수 매출 자동 집계
 *
 *  저장은 `accounts` 행의 `staffProfile` 한 칸에만 합니다(store.saveStaffProfile).
 *  이름 · 비밀번호 · 고유코드 같은 기존 칸은 건드리지 않습니다.
 */

import { esc, fmtWon, fmtNumber } from '../ui.js';
import {
  STAFF_SKILL_OPTIONS,
  STAFF_PROFILE_LIMITS,
  STAFF_STATUS,
  SETTLEMENT_TYPES,
  settlementOf,
  normalizeStaffProfile,
  normalizeContract,
} from '../store.js';
import { STAFF_TYPES } from '../seed.js';

/**
 * v2.31.0 — 정산 방식 카드 (프리랜서 3.3% ↔ 사업자) + 사업자 전환 D-day.
 *  대표만 저장합니다. 금액·계약서 서식은 건드리지 않고 정산 방식만 바꿉니다.
 */
export function staffSettlementTemplate(account, contract = null) {
  const info = settlementOf(account);
  const isBusiness = info.type === 'business';
  const status = contract ? STAFF_STATUS[contract.status] || STAFF_STATUS.draft : null;
  const meta = contract ? STAFF_TYPES[contract.employmentType] || STAFF_TYPES.freelancer : null;
  const dday = info.type === 'business' ? '' : info.daysLeft === null ? '' : info.overdue ? `기한 ${Math.abs(info.daysLeft)}일 지남` : `D-${info.daysLeft}`;
  return `
    <div class="staff-settle" data-settlement-form="${esc(account.id)}">
      <p class="details-head">⑧ 정산 방식 · 계약 상태</p>
      <div class="staff-settle__chips">
        <span class="badge ${isBusiness ? 'badge--done' : 'badge--wait'}">${esc(SETTLEMENT_TYPES[info.type].label)}</span>
        ${dday ? `<span class="mini-chip ${info.overdue ? 'mini-chip--warn' : ''}">${esc(dday)}</span>` : ''}
        ${contract ? `<span class="mini-chip">${esc(contract.no)} · ${esc(status.label)}</span>` : '<span class="mini-chip mini-chip--warn">계약서 없음</span>'}
        ${contract && meta ? `<span class="mini-chip">${esc(meta.short)}</span>` : ''}
      </div>
      <div class="staff-settle__grid">
        <label>정산 방식
          <select class="input input--sm" data-settle-type>
            <option value="freelance"${isBusiness ? '' : ' selected'}>프리랜서 3.3% 원천징수</option>
            <option value="business"${isBusiness ? ' selected' : ''}>사업자 계약 (부가세 별도)</option>
          </select>
        </label>
        <label>시작일
          <input class="input input--sm" type="date" data-settle-start value="${esc(info.startDate || '')}">
        </label>
        <label>사업자등록번호
          <input class="input input--sm" type="text" inputmode="numeric" data-settle-biznumber value="${esc(info.business.bizNumber || '')}" placeholder="000-00-00000">
        </label>
        <label>상호
          <input class="input input--sm" type="text" data-settle-company value="${esc(info.business.companyName || '')}">
        </label>
        <label>대표자
          <input class="input input--sm" type="text" data-settle-ceo value="${esc(info.business.ceoName || '')}">
        </label>
        <label>업태
          <input class="input input--sm" type="text" data-settle-upjong value="${esc(info.business.upjong || '')}">
        </label>
        <label>종목
          <input class="input input--sm" type="text" data-settle-jongmok value="${esc(info.business.jongmok || '')}">
        </label>
      </div>
      <div class="btn-row">
        <button class="btn btn--sm btn--primary" type="button" data-settlement-save>정산 방식 저장</button>
        ${contract ? `<button class="btn btn--sm btn--quiet" type="button" data-staff-docs-contract="${esc(contract.id)}">계약서 열기</button>` : '<span class="tiny muted">계약서는 위 [직원 서류 · 계약]에서 초안을 만들 수 있습니다.</span>'}
      </div>
      <p class="hint">${esc(info.note)} ${info.type === 'freelance' && info.dueDate ? `사업자 전환 기한 ${esc(info.dueDate)}.` : ''} 사업자로 바꿔도 계약서 금액·문구는 그대로이고, 정산 표기만 바뀝니다.</p>
    </div>`;
}

/** 이 사람이 맡은 업장 id — 계정 배정 + 직원 계약서 별첨을 합칩니다. */
export function staffSiteIdsOf(account, staffContracts = []) {
  const ids = new Set((account && account.assignedSiteIds) || []);
  (staffContracts || []).forEach((contract) => {
    if (!contract || contract.accountId !== account.id) return;
    (contract.siteIds || []).forEach((siteId) => ids.add(siteId));
  });
  return [...ids];
}

/** 그 사람이 맡은 업장의 매출 자동 집계 — 저장하지 않고 계약에서 그때그때 계산합니다. */
export function staffRevenueOf(account, sites = [], staffContracts = []) {
  const ids = new Set(staffSiteIdsOf(account, staffContracts));
  const rows = (sites || [])
    .filter((site) => ids.has(site.id) && site.active !== false)
    .map((site) => {
      const contract = normalizeContract(site.contract);
      const net = contract.contractAmount - contract.subcontractAmount - contract.feeAmount;
      return {
        siteId: site.id,
        code: site.code,
        name: site.name,
        clientName: site.clientName || site.name,
        contractAmount: contract.contractAmount,
        subcontractAmount: contract.subcontractAmount,
        feeAmount: contract.feeAmount,
        netProfit: net,
      };
    });
  const sum = (key) => rows.reduce((total, row) => total + row[key], 0);
  return {
    siteCount: rows.length,
    contractAmount: sum('contractAmount'),
    subcontractAmount: sum('subcontractAmount'),
    feeAmount: sum('feeAmount'),
    netProfit: sum('netProfit'),
    rows,
  };
}

function monthDay(stamp) {
  const text = String(stamp || '');
  if (!text) return '';
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) return text.slice(0, 10);
  return `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getDate()).padStart(2, '0')}`;
}

function equipmentRowTemplate(row = {}) {
  return `
    <div class="equip-row" data-equipment-row>
      <input class="input input--sm" type="text" data-equipment-name maxlength="${STAFF_PROFILE_LIMITS.short}" value="${esc(row.name || '')}" placeholder="장비 이름 (예: 스팀청소기)" aria-label="장비 이름">
      <input class="input input--sm" type="text" data-equipment-note maxlength="${STAFF_PROFILE_LIMITS.short}" value="${esc(row.note || '')}" placeholder="수량 · 상태 메모" aria-label="장비 메모">
      <button class="link-btn link-btn--danger" type="button" data-remove-equipment aria-label="이 장비 지우기">삭제</button>
    </div>`;
}

function staffFileTemplate({ account, sites, complaints, staffContracts, open }) {
  const profile = normalizeStaffProfile(account.staffProfile);
  const revenue = staffRevenueOf(account, sites, staffContracts);
  const siteIds = new Set(revenue.rows.map((row) => row.siteId));
  const mine = (complaints || [])
    .filter((row) => siteIds.has(row.siteId) || (row.assigneeName && row.assigneeName === account.name))
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  const openComplaints = mine.filter((row) => row.status === 'open' || row.status === 'handling');
  const skills = new Set(profile.skills);
  const extraSkills = profile.skills.filter((skill) => !STAFF_SKILL_OPTIONS.includes(skill));
  const equipmentRows = profile.equipment.length ? profile.equipment : [];

  return `
    <details class="staff-file" data-staff-file="${esc(account.id)}" ${open ? 'open' : ''}>
      <summary>
        <span class="avatar" aria-hidden="true">${esc(String(account.name || '?').slice(0, 1))}</span>
        <span class="staff-file__who">
          <strong>${esc(account.name)} ${esc(account.title || '팀장')}
            <span class="tag ${account.canManageStaff ? 'tag--sky' : 'tag--leaf'}">${esc(account.canManageStaff ? '부관리자' : '관리팀장')}</span>
            ${account.active === false ? '<span class="tag">중지</span>' : ''}
          </strong>
          <span>${esc(account.phonePretty || account.phone)} · 코드 <code>${esc(account.leaderCode || '-')}</code></span>
        </span>
        <span class="staff-file__chips">
          <span class="mini-chip">담당 ${revenue.siteCount}곳</span>
          <span class="mini-chip">월 도급 ${revenue.subcontractAmount ? fmtWon(revenue.subcontractAmount) : '—'}</span>
          <span class="mini-chip ${openComplaints.length ? 'mini-chip--warn' : ''}">민원 ${openComplaints.length}건</span>
        </span>
      </summary>

      <div class="staff-file__body">
        <div class="staff-file__stats">
          <div><span>맡은 업장</span><strong>${revenue.siteCount}곳</strong></div>
          <div><span>월 계약금</span><strong>${revenue.contractAmount ? fmtWon(revenue.contractAmount) : '—'}</strong></div>
          <div><span>월 도급가</span><strong>${revenue.subcontractAmount ? fmtWon(revenue.subcontractAmount) : '—'}</strong></div>
          <div><span>월 수수료</span><strong>${revenue.feeAmount ? fmtWon(revenue.feeAmount) : '—'}</strong></div>
          <div><span>순수 매출</span><strong>${revenue.contractAmount ? fmtWon(revenue.netProfit) : '—'}</strong></div>
          <div><span>미해결 민원</span><strong>${openComplaints.length}건</strong></div>
        </div>

        <p class="tiny muted">⑦ 매출현황 <span class="tiny muted">맡은 업장 계약에서 자동 집계 · 저장하지 않습니다</span></p>
        ${
          revenue.rows.length
            ? `<div class="table-scroll"><table class="ledger-table mini">
                 <thead><tr><th>업장</th><th>계약금</th><th>도급가</th><th>수수료</th><th>순수 매출</th></tr></thead>
                 <tbody>
                   ${revenue.rows
                     .map(
                       (row) => `<tr>
                         <td><strong>${esc(row.name)}</strong><span class="tiny muted">${esc(row.code || '')}</span></td>
                         <td>${row.contractAmount ? fmtWon(row.contractAmount) : '—'}</td>
                         <td>${row.subcontractAmount ? fmtWon(row.subcontractAmount) : '—'}</td>
                         <td>${row.feeAmount ? fmtWon(row.feeAmount) : '—'}</td>
                         <td>${row.contractAmount ? fmtWon(row.netProfit) : '—'}</td>
                       </tr>`,
                     )
                     .join('')}
                 </tbody>
               </table></div>`
            : '<p class="tiny muted">아직 맡은 업장이 없습니다. [직원 등록 · 코드 설정]에서 담당 현장을 고르면 여기에 자동으로 모입니다.</p>'
        }

        ${staffSettlementTemplate(account, (staffContracts || []).find((row) => row.accountId === account.id && !row.accountRemovedAt) || null)}

        <p class="details-head">① 민원리스트 <span class="tiny muted">담당 업장에 접수된 민원 · 문의 자동 연동</span></p>
        ${
          mine.length
            ? `<div class="staff-complaints">
                 ${mine
                   .slice(0, 12)
                   .map(
                     (row) => `<div class="staff-complaint">
                       <span class="badge ${row.status === 'resolved' ? 'badge--done' : row.status === 'handling' ? 'badge--revise' : 'badge--wait'}">${esc(row.statusLabel || row.status || '접수')}</span>
                       <div>
                         <strong>${esc(row.title || '고객 요청')}</strong>
                         <span class="tiny muted">${esc(row.siteName || '')} · ${esc(monthDay(row.createdAt))} · ${esc(row.typeLabel || '')}</span>
                       </div>
                     </div>`,
                   )
                   .join('')}
                 ${mine.length > 12 ? `<p class="tiny muted">최근 12건만 보입니다 · 모두 ${mine.length}건</p>` : ''}
               </div>`
            : '<p class="tiny muted">담당 업장에 접수된 민원이 없습니다.</p>'
        }
        ${
          profile.memos.length
            ? `<div class="staff-memos"><p class="tiny muted">직원 관련 메모 · 이력 ${profile.memos.length}건</p>
                 ${profile.memos
                   .slice(0, 8)
                   .map((memo) => `<p class="staff-memo"><span>${esc(monthDay(memo.at))} · ${esc(memo.by || '대표')}</span>${esc(memo.text)}</p>`)
                   .join('')}
               </div>`
            : ''
        }

        <form class="form staff-profile-form" data-staff-profile-form="${esc(account.id)}" novalidate>
          <p class="details-head">② 스킬북 <span class="tiny muted">가능 공정 · 특기 · 자격 · 숙련도</span></p>
          <div class="skill-chips">
            ${STAFF_SKILL_OPTIONS.map(
              (skill) => `<label class="check-item check-item--chip">
                <input type="checkbox" data-profile-skill value="${esc(skill)}" ${skills.has(skill) ? 'checked' : ''}>
                <span>${esc(skill)}</span>
              </label>`,
            ).join('')}
          </div>
          <div class="field">
            <label for="sp-skill-extra-${esc(account.id)}">직접 입력 <span class="tiny muted">쉼표로 구분</span></label>
            <input class="input" id="sp-skill-extra-${esc(account.id)}" type="text" data-profile-skill-extra maxlength="160" value="${esc(extraSkills.join(', '))}" placeholder="예: 대리석 광택, 방역">
          </div>
          <div class="field">
            <label for="sp-skill-note-${esc(account.id)}">자격 · 숙련도 메모</label>
            <textarea class="textarea" id="sp-skill-note-${esc(account.id)}" rows="2" data-profile-skill-note maxlength="${STAFF_PROFILE_LIMITS.text}" placeholder="예: 유리창 5년 · 고압세척 장비 운용 가능">${esc(profile.skillNote)}</textarea>
          </div>

          <p class="details-head">③ 성격 <span class="tiny muted">성향 · 근무 스타일 · 고객 응대</span></p>
          <div class="field">
            <label for="sp-personality-${esc(account.id)}">성향</label>
            <textarea class="textarea" id="sp-personality-${esc(account.id)}" rows="2" data-profile-personality maxlength="${STAFF_PROFILE_LIMITS.text}" placeholder="예: 꼼꼼하고 조용함 · 손이 빠름">${esc(profile.personality)}</textarea>
          </div>
          <div class="field">
            <label for="sp-workstyle-${esc(account.id)}">근무 스타일</label>
            <textarea class="textarea" id="sp-workstyle-${esc(account.id)}" rows="2" data-profile-workstyle maxlength="${STAFF_PROFILE_LIMITS.text}" placeholder="예: 오전 일찍 시작 · 혼자 진행 선호">${esc(profile.workStyle)}</textarea>
          </div>
          <div class="field">
            <label for="sp-customer-${esc(account.id)}">고객 응대 메모</label>
            <textarea class="textarea" id="sp-customer-${esc(account.id)}" rows="2" data-profile-customer maxlength="${STAFF_PROFILE_LIMITS.text}" placeholder="예: 고객사 총무와 연락 잘 됨 · 보고 사진 꼼꼼">${esc(profile.customerNote)}</textarea>
          </div>

          <p class="details-head">④ 연락처</p>
          <div class="field-row">
            <div class="field">
              <label for="sp-phone-${esc(account.id)}">기본 전화번호 (로그인 ID)</label>
              <input class="input" id="sp-phone-${esc(account.id)}" type="tel" inputmode="tel" data-profile-phone maxlength="20" value="${esc(account.phonePretty || account.phone || '')}">
              <span class="field__hint">바꾸면 로그인 번호도 함께 바뀝니다. 비밀번호 · 고유코드는 [직원 등록 · 코드 설정]에서 관리합니다.</span>
            </div>
            <div class="field">
              <label for="sp-emergency-name-${esc(account.id)}">비상연락처 이름</label>
              <input class="input" id="sp-emergency-name-${esc(account.id)}" type="text" data-profile-emergency-name maxlength="${STAFF_PROFILE_LIMITS.short}" value="${esc(profile.emergencyName)}" placeholder="예: 배우자 · 형제">
            </div>
          </div>
          <div class="field">
            <label for="sp-emergency-phone-${esc(account.id)}">비상연락처 전화번호</label>
            <input class="input" id="sp-emergency-phone-${esc(account.id)}" type="tel" inputmode="tel" data-profile-emergency-phone maxlength="30" value="${esc(profile.emergencyPhone)}" placeholder="010-0000-0000">
          </div>

          <p class="details-head">⑤ 차량번호</p>
          <div class="field-row">
            <div class="field">
              <label for="sp-vehicle-${esc(account.id)}">차량번호</label>
              <input class="input" id="sp-vehicle-${esc(account.id)}" type="text" data-profile-vehicle maxlength="30" value="${esc(profile.vehicleNumber)}" placeholder="예: 12가3456">
            </div>
            <div class="field">
              <label for="sp-vehicle-note-${esc(account.id)}">차종 · 적재 메모</label>
              <input class="input" id="sp-vehicle-note-${esc(account.id)}" type="text" data-profile-vehicle-note maxlength="${STAFF_PROFILE_LIMITS.short}" value="${esc(profile.vehicleNote)}" placeholder="예: 다마스 · 장비 적재">
            </div>
          </div>

          <p class="details-head">⑥ 장비목록 <span class="tiny muted">보유 · 지급 청소 장비</span></p>
          <div class="equip-list" data-equipment-list>
            ${equipmentRows.length ? equipmentRows.map(equipmentRowTemplate).join('') : equipmentRowTemplate()}
          </div>
          <button class="btn btn--ghost btn--sm" type="button" data-add-equipment>＋ 장비 추가</button>

          <p class="details-head">직원 관련 메모 남기기</p>
          <div class="field">
            <label for="sp-memo-${esc(account.id)}">메모 · 이력 <span class="tiny muted">저장하면 이력에 날짜와 함께 남습니다</span></label>
            <textarea class="textarea" id="sp-memo-${esc(account.id)}" rows="2" data-profile-memo maxlength="${STAFF_PROFILE_LIMITS.text}" placeholder="예: 12월부터 목동 PGA 담당 · 유리창 요청 고객 만족"></textarea>
          </div>

          <button class="btn btn--primary btn--block" type="submit">직원관리 7종 저장</button>
          <p class="tiny muted">${profile.updatedAt ? `마지막 저장 ${esc(monthDay(profile.updatedAt))} · ${esc(profile.updatedBy || '대표')}` : '아직 저장한 기록이 없습니다.'}</p>
        </form>
      </div>
    </details>`;
}

export function staffProfilePanelTemplate({ accounts = [], sites = [], complaints = [], staffContracts = [], state = {} }) {
  const leaders = (accounts || []).filter((account) => account.role === 'leader');
  const openId = (state && state.staffProfileOpen) || '';
  const filled = leaders.filter((account) => {
    const profile = normalizeStaffProfile(account.staffProfile);
    return profile.skills.length || profile.personality || profile.vehicleNumber || profile.equipment.length || profile.memos.length;
  }).length;
  return `
    <section class="panel staff-profiles" data-staff-profiles>
      <div class="section-head">
        <div>
          <h2>직원관리 · 7종</h2>
          <p>최고관리자(대표) 전용 · 민원 · 스킬북 · 성격 · 연락처 · 차량 · 장비 · 매출현황</p>
        </div>
      </div>
      <div class="admin-stats">
        <div><strong>${leaders.length}</strong><span>팀장 · 직원</span></div>
        <div><strong>${filled}</strong><span>기록 있음</span></div>
        <div><strong>${leaders.filter((account) => account.active === false).length}</strong><span>사용 중지</span></div>
        <div><strong>${fmtNumber((complaints || []).filter((row) => row.status === 'open' || row.status === 'handling').length)}</strong><span>미해결 민원</span></div>
      </div>
      <p class="hint">한 사람씩 펼쳐 7가지를 보고 고칩니다. 매출현황 · 민원리스트는 담당 업장에서 자동으로 모으고, 나머지는 사람별로 저장합니다.</p>
      <div class="staff-file-list">
        ${
          leaders.length
            ? leaders.map((account) => staffFileTemplate({ account, sites, complaints, staffContracts, open: account.id === openId })).join('')
            : '<p class="tiny muted">아직 등록된 팀장 · 직원이 없습니다. [직원 등록 · 코드 설정]에서 첫 직원을 등록하세요.</p>'
        }
      </div>
    </section>`;
}

/** 장비 한 줄 — 화면에서 [＋ 장비 추가]로 바로 늘립니다. */
export function equipmentRowHtml(row = {}) {
  return equipmentRowTemplate(row);
}

/** 저장 폼에서 7종 값을 읽습니다 — 화면 조각이므로 store 를 부르지 않습니다. */
export function readStaffProfileForm(form) {
  if (!form) return null;
  const value = (selector) => {
    const field = form.querySelector(selector);
    return field ? String(field.value || '') : '';
  };
  const skills = [];
  form.querySelectorAll('[data-profile-skill]:checked').forEach((input) => skills.push(input.value));
  value('[data-profile-skill-extra]')
    .split(/[,，·]/)
    .map((row) => row.trim())
    .filter(Boolean)
    .forEach((row) => {
      if (!skills.includes(row)) skills.push(row);
    });
  const equipment = [];
  form.querySelectorAll('[data-equipment-row]').forEach((row) => {
    const name = row.querySelector('[data-equipment-name]');
    const note = row.querySelector('[data-equipment-note]');
    const label = name ? String(name.value || '').trim() : '';
    if (!label) return;
    equipment.push({ id: row.dataset.equipmentId || '', name: label, note: note ? String(note.value || '').trim() : '' });
  });
  const memos = [];
  const memo = value('[data-profile-memo]').trim();
  if (memo) memos.push({ text: memo });
  return {
    skills,
    skillNote: value('[data-profile-skill-note]'),
    personality: value('[data-profile-personality]'),
    workStyle: value('[data-profile-workstyle]'),
    customerNote: value('[data-profile-customer]'),
    emergencyName: value('[data-profile-emergency-name]'),
    emergencyPhone: value('[data-profile-emergency-phone]'),
    vehicleNumber: value('[data-profile-vehicle]'),
    vehicleNote: value('[data-profile-vehicle-note]'),
    equipment,
    memos,
    phone: value('[data-profile-phone]').trim(),
  };
}
