/**
 * views/admin-ledger.js — 매출 장부 화면 (v2.28.0)
 *
 *  2번(/app/) 관리자 폴더 · 최고관리자 전용
 *    · siteRevenuePanelTemplate — 「현장 매출현황 관리」
 *      2번에 등록(active)된 업장의 계약금 · 도급가 · 수수료 · 순수 매출 · 청구/입금 현황을
 *      한 표에서 보고, 업장 정보 · 청구 관리로 바로 들어갑니다.
 *
 *  3번(/manage/) 대표 전용
 *    · contractLedgerTemplate — 「실제 계약 및 매출 리스트」
 *      등록·체결된 계약 전체를 표로 정리하고 검색 · 정렬 · 필터합니다.
 *    · companyRevenuePanelTemplate — 「회사 총매출 관리」
 *      월 총계약금 · 총도급지출 · 총수수료(순수 매출) · 청구/입금/미수금 · 도급 정산(익월 15일)과
 *      월별 · 업장별 비교를 한 화면에 모읍니다.
 *
 *  화면 조각과 표 정렬 · 검색만 담당하고, 데이터는 admin.js 가 store 에서 읽어 넘깁니다.
 */

import { esc, fmtWon, fmtNumber } from '../ui.js';
import {
  normalizeContract,
  normalizeInvoice,
  normalizePayout,
  invoiceStatusKey,
  billingMonthKey,
  billingMonthLabel,
  siteRegistrationStatus,
  SITE_REGISTRATION_STATUS,
} from '../store.js';

function safeAmount(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

/** 업장 → 장부 한 줄 (계약 · 등록 상태 · 담당 팀장). */
export function ledgerRowOf(site, { accounts = [], staffContracts = [] } = {}) {
  const contract = normalizeContract(site.contract);
  const leaderNames = new Set();
  (accounts || []).forEach((account) => {
    if (account.role !== 'leader') return;
    if ((account.assignedSiteIds || []).includes(site.id)) leaderNames.add(`${account.name} ${account.title || '팀장'}`.trim());
  });
  (staffContracts || []).forEach((row) => {
    if (row.accountId && (row.siteIds || []).includes(site.id) && row.name) leaderNames.add(`${row.name} ${row.roleTitle || '팀장'}`.trim());
  });
  if (!leaderNames.size && site.manager) leaderNames.add(site.manager);
  const status = siteRegistrationStatus(site);
  return {
    siteId: site.id,
    code: site.code || '',
    name: site.name || '',
    clientName: site.clientName || site.bizInfo && site.bizInfo.companyName || site.name || '',
    category: site.categoryLabel || site.category || '',
    startDate: site.startDate || contract.contractDate || '',
    endDate: contract.endDate || '',
    vat: contract.vatIncluded ? '포함' : '별도',
    contractAmount: contract.contractAmount,
    subcontractAmount: contract.subcontractAmount,
    feeAmount: contract.feeAmount,
    // 계약금이 비어 있는 업장은 순수 매출을 0으로 둡니다(도급만 있어 마이너스로 보이는 것 방지).
    netProfit: contract.contractAmount > 0 ? contract.contractAmount - contract.subcontractAmount - contract.feeAmount : 0,
    billingDay: contract.billingDay || '15일',
    leaders: [...leaderNames].join(', ') || '미배정',
    status,
    statusLabel: (SITE_REGISTRATION_STATUS[status] || SITE_REGISTRATION_STATUS.active).label,
    active: site.active !== false,
  };
}

function periodText(row) {
  const from = String(row.startDate || '').slice(0, 10).replace(/-/g, '.');
  const to = String(row.endDate || '').slice(0, 10).replace(/-/g, '.');
  if (from && to) return `${from} ~ ${to}`;
  if (from) return `${from} ~`;
  return '미정';
}

/* ------------------------------------------------------------------ */
/* 2번 — 현장 매출현황 관리                                            */
/* ------------------------------------------------------------------ */

export function siteRevenuePanelTemplate({ sites = [], accounts = [], staffContracts = [], invoices = [], month = '' } = {}) {
  const rows = (sites || [])
    .filter((site) => site.active !== false && siteRegistrationStatus(site) === 'active')
    .map((site) => ledgerRowOf(site, { accounts, staffContracts }));
  const monthInvoices = (invoices || []).map(normalizeInvoice).filter((row) => !month || row.month === billingMonthKey(month));
  const bySite = new Map();
  monthInvoices.forEach((invoice) => {
    const bucket = bySite.get(invoice.siteId) || { total: 0, paid: 0, unpaid: 0, count: 0 };
    bucket.total += safeAmount(invoice.total);
    bucket.count += 1;
    if (invoiceStatusKey(invoice) === 'paid') bucket.paid += safeAmount(invoice.paidAmount) || safeAmount(invoice.total);
    if (invoiceStatusKey(invoice) === 'billed' || invoiceStatusKey(invoice) === 'overdue') bucket.unpaid += safeAmount(invoice.total);
    bySite.set(invoice.siteId, bucket);
  });
  const sum = (key) => rows.reduce((total, row) => total + safeAmount(row[key]), 0);
  const paid = [...bySite.values()].reduce((total, row) => total + row.paid, 0);
  const unpaid = [...bySite.values()].reduce((total, row) => total + row.unpaid, 0);
  const invoiced = [...bySite.values()].reduce((total, row) => total + row.total, 0);

  return `
    <section class="panel site-revenue" data-site-revenue>
      <div class="section-head">
        <div>
          <h2>현장 매출현황 관리</h2>
          <p>2번에 등록된 업장 ${rows.length}곳 · ${esc(month ? billingMonthLabel(month) : '이번 달')} 청구 기준</p>
        </div>
      </div>
      <div class="admin-stats admin-stats--money">
        <div><strong>${fmtWon(sum('contractAmount'))}</strong><span>월 계약금 합계</span></div>
        <div><strong>${fmtWon(sum('subcontractAmount'))}</strong><span>월 도급가 합계</span></div>
        <div><strong>${fmtWon(sum('feeAmount'))}</strong><span>월 수수료 합계</span></div>
        <div><strong>${fmtWon(sum('netProfit'))}</strong><span>순수 매출 합계</span></div>
      </div>
      <div class="admin-stats">
        <div><strong>${fmtWon(invoiced)}</strong><span>이번 달 청구</span></div>
        <div><strong>${fmtWon(paid)}</strong><span>입금</span></div>
        <div><strong>${fmtWon(unpaid)}</strong><span>미수금</span></div>
        <div><strong>${rows.filter((row) => !row.contractAmount).length}</strong><span>계약금 미입력</span></div>
      </div>
      <p class="hint">계약금 · 도급가 · 수수료는 [업장 정보 수정]에서 고칩니다. 청구 · 입금은 아래 「매출 · 청구 · 정산」에서 만듭니다. 표는 좌우로 밀어 보세요.</p>
      <div class="table-scroll">
        <table class="ledger-table" data-site-revenue-table>
          <thead>
            <tr>
              <th>업장</th><th>담당 팀장</th><th>월 계약금</th><th>월 도급가</th><th>월 수수료</th><th>순수 매출</th>
              <th>청구일</th><th>이번 달 청구</th><th>입금</th><th>미수</th><th>관리</th>
            </tr>
          </thead>
          <tbody>
            ${rows
              .map((row) => {
                const money = bySite.get(row.siteId) || { total: 0, paid: 0, unpaid: 0, count: 0 };
                return `<tr data-site-revenue-row="${esc(row.siteId)}">
                  <td><strong>${esc(row.name)}</strong><span class="tiny muted">${esc(row.code)} · ${esc(row.category || '')}</span></td>
                  <td>${esc(row.leaders)}</td>
                  <td>${row.contractAmount ? fmtWon(row.contractAmount) : '<span class="tiny muted">미입력</span>'}</td>
                  <td>${row.subcontractAmount ? fmtWon(row.subcontractAmount) : '—'}</td>
                  <td>${row.feeAmount ? fmtWon(row.feeAmount) : '—'}</td>
                  <td>${row.contractAmount ? fmtWon(row.netProfit) : '—'}</td>
                  <td>${esc(row.billingDay)}</td>
                  <td>${money.count ? fmtWon(money.total) : '—'}</td>
                  <td>${money.paid ? fmtWon(money.paid) : '—'}</td>
                  <td>${money.unpaid ? fmtWon(money.unpaid) : '—'}</td>
                  <td><button class="link-btn" type="button" data-open-site-editor="${esc(row.siteId)}">정보 수정</button></td>
                </tr>`;
              })
              .join('') ||
            '<tr><td colspan="11"><span class="tiny muted">2번에 등록된 업장이 없습니다. 3번 [신규 계약 · 2번 등록]에서 등록하세요.</span></td></tr>'}
          </tbody>
          <tfoot>
            <tr>
              <td colspan="2">합계 ${rows.length}곳</td>
              <td>${fmtWon(sum('contractAmount'))}</td>
              <td>${fmtWon(sum('subcontractAmount'))}</td>
              <td>${fmtWon(sum('feeAmount'))}</td>
              <td>${fmtWon(sum('netProfit'))}</td>
              <td></td>
              <td>${fmtWon(invoiced)}</td>
              <td>${fmtWon(paid)}</td>
              <td>${fmtWon(unpaid)}</td>
              <td></td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>`;
}

/* ------------------------------------------------------------------ */
/* 3번 — 실제 계약 및 매출 리스트                                      */
/* ------------------------------------------------------------------ */

export function contractLedgerTemplate({ sites = [], accounts = [], staffContracts = [], state = {} } = {}) {
  const rows = (sites || []).map((site) => ledgerRowOf(site, { accounts, staffContracts }));
  const sum = (key) => rows.reduce((total, row) => total + safeAmount(row[key]), 0);
  const filter = (state && state.ledger) || {};
  return `
    <section class="panel contract-ledger" data-contract-ledger>
      <div class="section-head">
        <div>
          <h2>실제 계약 및 매출 리스트</h2>
          <p>계약 ${rows.length}건 · 등록 완료 ${rows.filter((row) => row.status === 'active').length}건 · 등록 대기 ${rows.filter((row) => row.status === 'pending').length}건</p>
        </div>
      </div>

      <div class="ledger-controls">
        <div class="field ledger-search">
          <label for="ledger-q">검색</label>
          <input class="input" id="ledger-q" type="search" data-ledger-q value="${esc(filter.q || '')}" placeholder="업장명 · 고객사 · 담당 팀장">
        </div>
        <div class="chips" role="group" aria-label="등록 상태">
          ${[
            { key: 'all', label: '전체' },
            { key: 'active', label: '등록 완료' },
            { key: 'pending', label: '등록 대기' },
            { key: 'draft', label: '견적 단계' },
          ]
            .map((row) => `<button class="chip" type="button" data-ledger-status="${row.key}" aria-pressed="${(filter.status || 'all') === row.key}">${row.label}</button>`)
            .join('')}
        </div>
        <div class="chips" role="group" aria-label="부가세 구분">
          ${[
            { key: 'all', label: '부가세 전체' },
            { key: 'included', label: '부가세 포함' },
            { key: 'excluded', label: '부가세 별도' },
          ]
            .map((row) => `<button class="chip" type="button" data-ledger-vat="${row.key}" aria-pressed="${(filter.vat || 'all') === row.key}">${row.label}</button>`)
            .join('')}
        </div>
      </div>

      <div class="table-scroll">
        <table class="ledger-table" data-ledger-table data-view-status="${esc(filter.status || 'all')}" data-view-vat="${esc(filter.vat || 'all')}" data-view-sort="${esc(filter.sort || 'name')}" data-view-dir="${esc(filter.dir || 'asc')}">
          <thead>
            <tr>
              <th><button type="button" class="sort-btn" data-ledger-sort-key="name">업장명</button></th>
              <th><button type="button" class="sort-btn" data-ledger-sort-key="client">고객사</button></th>
              <th><button type="button" class="sort-btn" data-ledger-sort-key="start">계약기간</button></th>
              <th>부가세</th>
              <th><button type="button" class="sort-btn" data-ledger-sort-key="contract">월 계약금</button></th>
              <th><button type="button" class="sort-btn" data-ledger-sort-key="subcontract">월 도급가</button></th>
              <th><button type="button" class="sort-btn" data-ledger-sort-key="fee">월 수수료</button></th>
              <th><button type="button" class="sort-btn" data-ledger-sort-key="net">순수 매출</button></th>
              <th>청구일</th>
              <th><button type="button" class="sort-btn" data-ledger-sort-key="leaders">담당 팀장</button></th>
              <th><button type="button" class="sort-btn" data-ledger-sort-key="status">등록 상태</button></th>
              <th>관리</th>
            </tr>
          </thead>
          <tbody data-ledger-body>
            ${rows
              .map(
                (row) => `<tr data-ledger-row
                    data-name="${esc(row.name.toLowerCase())}"
                    data-client="${esc(row.clientName.toLowerCase())}"
                    data-leaders="${esc(row.leaders.toLowerCase())}"
                    data-vat="${row.vat === '포함' ? 'included' : 'excluded'}"
                    data-status="${esc(row.status)}"
                    data-sort-name="${esc(row.name)}"
                    data-sort-client="${esc(row.clientName)}"
                    data-sort-start="${esc(row.startDate || '')}"
                    data-sort-contract="${row.contractAmount}"
                    data-sort-subcontract="${row.subcontractAmount}"
                    data-sort-fee="${row.feeAmount}"
                    data-sort-net="${row.netProfit}"
                    data-sort-leaders="${esc(row.leaders)}"
                    data-sort-status="${esc(row.status)}">
                  <td><strong>${esc(row.name)}</strong><span class="tiny muted">${esc(row.code)}${row.category ? ` · ${esc(row.category)}` : ''}</span></td>
                  <td>${esc(row.clientName)}</td>
                  <td>${esc(periodText(row))}</td>
                  <td>${esc(row.vat)}</td>
                  <td data-total="contract">${row.contractAmount ? fmtWon(row.contractAmount) : '<span class="tiny muted">미입력</span>'}</td>
                  <td data-total="subcontract">${row.subcontractAmount ? fmtWon(row.subcontractAmount) : '—'}</td>
                  <td data-total="fee">${row.feeAmount ? fmtWon(row.feeAmount) : '—'}</td>
                  <td data-total="net">${row.contractAmount ? fmtWon(row.netProfit) : '—'}</td>
                  <td>${esc(row.billingDay)}</td>
                  <td>${esc(row.leaders)}</td>
                  <td><span class="badge ${row.status === 'active' ? 'badge--done' : row.status === 'pending' ? 'badge--wait' : 'badge--revise'}">${esc(row.statusLabel)}</span></td>
                  <td><button class="link-btn" type="button" data-open-site-editor="${esc(row.siteId)}">수정</button></td>
                </tr>`,
              )
              .join('') || '<tr><td colspan="12"><span class="tiny muted">계약이 없습니다.</span></td></tr>'}
          </tbody>
          <tfoot>
            <tr>
              <td colspan="4">보이는 계약 합계</td>
              <td data-ledger-total="contract">${fmtWon(sum('contractAmount'))}</td>
              <td data-ledger-total="subcontract">${fmtWon(sum('subcontractAmount'))}</td>
              <td data-ledger-total="fee">${fmtWon(sum('feeAmount'))}</td>
              <td data-ledger-total="net">${fmtWon(sum('netProfit'))}</td>
              <td colspan="4"></td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p class="tiny muted">표의 제목을 누르면 그 칸으로 정렬합니다. 검색 · 필터는 이 화면에서 바로 걸립니다. 표는 좌우로 밀어 보세요.</p>
    </section>`;
}

/** 표의 검색 · 정렬 · 필터를 화면에서 바로 적용합니다(다시 그리지 않음). */
export function applyLedgerView(root) {
  if (!root) return;
  const table = root.querySelector('[data-ledger-table]');
  if (!table) return;
  const q = String((root.querySelector('[data-ledger-q]') || {}).value || '').trim().toLowerCase();
  const status = table.dataset.viewStatus || 'all';
  const vat = table.dataset.viewVat || 'all';
  const sortKey = table.dataset.viewSort || 'name';
  const dir = table.dataset.viewDir === 'desc' ? -1 : 1;
  const body = table.querySelector('[data-ledger-body]');
  if (!body) return;
  const rows = Array.from(body.querySelectorAll('[data-ledger-row]'));
  const numericKeys = ['contract', 'subcontract', 'fee', 'net'];
  const dataKeyOf = (key) => `sort${key.charAt(0).toUpperCase()}${key.slice(1)}`;
  const valueOf = (node) => {
    const raw = node.dataset[dataKeyOf(sortKey)];
    if (raw === undefined) return '';
    return numericKeys.includes(sortKey) ? safeAmount(raw) : raw;
  };
  const numeric = numericKeys.includes(sortKey);
  rows.sort((a, b) => {
    const left = valueOf(a);
    const right = valueOf(b);
    if (numeric) return (Number(left) - Number(right)) * dir;
    return String(left).localeCompare(String(right), 'ko') * dir;
  });
  rows.forEach((node) => body.appendChild(node));
  let shown = 0;
  const totals = { contract: 0, subcontract: 0, fee: 0, net: 0 };
  rows.forEach((node) => {
    const haystack = `${node.dataset.name} ${node.dataset.client} ${node.dataset.leaders}`;
    const okSearch = !q || haystack.includes(q);
    const okStatus = status === 'all' || node.dataset.status === status;
    const okVat = vat === 'all' || node.dataset.vat === vat;
    const show = okSearch && okStatus && okVat;
    node.hidden = !show;
    if (show) {
      shown += 1;
      totals.contract += safeAmount(node.dataset.sortContract);
      totals.subcontract += safeAmount(node.dataset.sortSubcontract);
      totals.fee += safeAmount(node.dataset.sortFee);
      totals.net += safeAmount(node.dataset.sortNet);
    }
  });
  Object.entries(totals).forEach(([key, value]) => {
    const cell = table.querySelector(`[data-ledger-total="${key}"]`);
    if (cell) cell.textContent = fmtWon(value);
  });
  table.querySelectorAll('[data-ledger-sort-key]').forEach((button) => {
    const active = button.dataset.ledgerSortKey === sortKey;
    button.setAttribute('aria-sort', active ? (dir === 1 ? 'ascending' : 'descending') : 'none');
    button.classList.toggle('is-active', active);
  });
  const empty = table.querySelector('[data-ledger-empty]');
  if (empty) empty.hidden = shown > 0;
}

/* ------------------------------------------------------------------ */
/* 3번 — 회사 총매출 관리                                              */
/* ------------------------------------------------------------------ */

function collectMonthly(sites) {
  const months = new Map();
  const bucket = (key) => {
    const month = billingMonthKey(key);
    if (!months.has(month)) months.set(month, { month, invoiced: 0, paid: 0, unpaid: 0, payouts: 0, payoutPaid: 0 });
    return months.get(month);
  };
  (sites || []).forEach((site) => {
    (site.invoices || []).map(normalizeInvoice).forEach((invoice) => {
      const row = bucket(invoice.month);
      row.invoiced += safeAmount(invoice.total);
      if (invoiceStatusKey(invoice) === 'paid') row.paid += safeAmount(invoice.paidAmount) || safeAmount(invoice.total);
      if (invoiceStatusKey(invoice) === 'billed' || invoiceStatusKey(invoice) === 'overdue') row.unpaid += safeAmount(invoice.total);
    });
    (site.payouts || []).map(normalizePayout).forEach((payout) => {
      const row = bucket(payout.month);
      if (payout.status === 'paid') row.payoutPaid += safeAmount(payout.total);
      else row.payouts += safeAmount(payout.total);
    });
  });
  return [...months.values()].sort((a, b) => String(b.month).localeCompare(String(a.month)));
}

export function companyRevenuePanelTemplate({ sites = [], billing = null, month = '', accounts = [], staffContracts = [] } = {}) {
  const activeSites = (sites || []).filter((site) => site.active !== false && siteRegistrationStatus(site) === 'active');
  const total = activeSites.reduce(
    (acc, site) => {
      const contract = normalizeContract(site.contract);
      acc.contractAmount += contract.contractAmount;
      acc.subcontractAmount += contract.subcontractAmount;
      acc.feeAmount += contract.feeAmount;
      return acc;
    },
    { contractAmount: 0, subcontractAmount: 0, feeAmount: 0 },
  );
  // 계약금이 비어 있는 업장은 순수 매출에서 뺍니다(도급만 있어 마이너스로 보이지 않게).
  const netProfit = activeSites.reduce((sum, site) => {
    const contract = normalizeContract(site.contract);
    return sum + (contract.contractAmount > 0 ? contract.contractAmount - contract.subcontractAmount - contract.feeAmount : 0);
  }, 0);
  const monthly = collectMonthly(sites);
  const current = monthly.find((row) => row.month === billingMonthKey(month)) || { invoiced: 0, paid: 0, unpaid: 0, payouts: 0, payoutPaid: 0 };
  const recent = monthly.slice(0, 6);
  const maxInvoiced = Math.max(1, ...recent.map((row) => row.invoiced));
  const siteRows = activeSites
    .map((site) => ledgerRowOf(site, { accounts, staffContracts }))
    .sort((a, b) => b.contractAmount - a.contractAmount);
  const maxContract = Math.max(1, ...siteRows.map((row) => row.contractAmount));
  const pendingCount = (sites || []).filter((site) => siteRegistrationStatus(site) === 'pending').length;

  return `
    <section class="panel company-revenue" data-company-revenue>
      <div class="section-head">
        <div>
          <h2>회사 총매출 관리</h2>
          <p>등록 완료 ${activeSites.length}곳 · ${esc(month ? billingMonthLabel(month) : '이번 달')} 기준 · 등록 대기 ${pendingCount}곳은 합계에서 뺍니다</p>
        </div>
      </div>

      <div class="revenue-hero">
        <div class="revenue-hero__main">
          <span>월 총계약금</span>
          <strong>${fmtWon(total.contractAmount)}</strong>
          <span class="tiny muted">도급 지출 ${fmtWon(total.subcontractAmount)} · 수수료 ${fmtWon(total.feeAmount)}</span>
        </div>
        <div class="revenue-hero__net">
          <span>월 순수 매출</span>
          <strong>${fmtWon(netProfit)}</strong>
          <span class="tiny muted">계약금 − 도급가 − 수수료</span>
        </div>
      </div>

      <div class="admin-stats admin-stats--money">
        <div><strong>${fmtWon(total.subcontractAmount)}</strong><span>월 총도급지출</span></div>
        <div><strong>${fmtWon(total.feeAmount)}</strong><span>월 총수수료</span></div>
        <div><strong>${fmtWon(current.invoiced)}</strong><span>이번 달 청구</span></div>
        <div><strong>${fmtWon(current.paid)}</strong><span>입금</span></div>
        <div><strong>${fmtWon(current.unpaid)}</strong><span>미수금</span></div>
        <div><strong>${fmtWon(current.payouts)}</strong><span>도급 정산 예정</span></div>
        <div><strong>${fmtWon(current.payoutPaid)}</strong><span>도급 지급 완료</span></div>
        <div><strong>${fmtNumber(activeSites.filter((site) => !normalizeContract(site.contract).contractAmount).length)}</strong><span>계약금 미입력</span></div>
      </div>
      <p class="hint">도급 정산은 <strong>익월 15일</strong> 지급 기준입니다. 청구 · 입금 · 정산은 아래 「매출 · 청구 · 정산」에서 등록합니다. 계약금이 비어 있는 업장 ${fmtNumber(activeSites.filter((site) => !normalizeContract(site.contract).contractAmount).length)}곳은 순수 매출에서 뺐습니다.</p>

      <p class="details-head">월별 비교 <span class="tiny muted">최근 ${recent.length}개월 · 청구서 · 도급 정산 기록 기준</span></p>
      ${
        recent.length
          ? `<div class="month-bars">
               ${recent
                 .map(
                   (row) => `<div class="month-bar">
                     <span class="month-bar__label">${esc(billingMonthLabel(row.month))}</span>
                     <span class="month-bar__track"><span class="month-bar__fill" style="width:${Math.round((row.invoiced / maxInvoiced) * 100)}%"></span></span>
                     <span class="month-bar__value">청구 ${fmtWon(row.invoiced)} · 입금 ${fmtWon(row.paid)} · 미수 ${fmtWon(row.unpaid)}</span>
                   </div>`,
                 )
                 .join('')}
             </div>`
          : '<p class="tiny muted">아직 청구서 · 도급 정산 기록이 없습니다.</p>'
      }

      <p class="details-head">업장별 매출 비교 <span class="tiny muted">월 계약금이 큰 순서</span></p>
      <div class="site-bars">
        ${siteRows
          .map(
            (row) => `<div class="site-bar">
              <span class="site-bar__label"><strong>${esc(row.name)}</strong><span class="tiny muted">${esc(row.leaders)}</span></span>
              <span class="site-bar__track"><span class="site-bar__fill" style="width:${Math.round((row.contractAmount / maxContract) * 100)}%"></span></span>
              <span class="site-bar__value">${fmtWon(row.contractAmount)} <span class="tiny muted">/ 순수 ${fmtWon(row.netProfit)}</span></span>
            </div>`,
          )
          .join('') || '<p class="tiny muted">등록 완료 업장이 없습니다.</p>'}
      </div>

      <p class="details-head">이번 달 청구 · 정산 요약</p>
      <div class="table-scroll">
        <table class="ledger-table mini">
          <thead><tr><th>구분</th><th>금액</th></tr></thead>
          <tbody>
            <tr><td>청구 합계</td><td>${fmtWon(current.invoiced)}</td></tr>
            <tr><td>입금 합계</td><td>${fmtWon(current.paid)}</td></tr>
            <tr><td>미수금</td><td>${fmtWon(current.unpaid)}</td></tr>
            <tr><td>도급 정산 예정 (익월 15일)</td><td>${fmtWon(current.payouts)}</td></tr>
            <tr><td>도급 지급 완료</td><td>${fmtWon(current.payoutPaid)}</td></tr>
          </tbody>
        </table>
      </div>
    </section>`;
}
