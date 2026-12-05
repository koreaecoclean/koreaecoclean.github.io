/**
 * views/admin-dashboard.js — 3번(경영 대시보드) 화면 (v2.29.0)
 *
 * 외부 유료 차트 라이브러리 없이 순수 HTML/CSS + 인라인 SVG 로 그립니다.
 *  · 위쪽 KPI 6개 — 월 총매출(계약금) · 월 총도급지출 · 월 순수 영업이익 · 이익률
 *    · 월 목표 매출 대비 달성률 · 가동 업장 수
 *  · 월별 매출·도급지출 막대 + 순이익률(%) 꺾은선 복합 차트 (최근 6개월 · 목표선)
 *  · 업종별 / 지역(구)별 매출 비중 도넛 (범례 · 비율)
 *  · 업장별 매출 · 이익률 순위표 (계약금 미입력 표시)
 *  · 회사 운영 현황판 — 1→3→2 업무 흐름, 거점·업종 현황, 미수금 · 도급 정산 · 만료 알림
 *
 * 계산 규칙(대표가 바로 믿을 수 있게 화면에도 적습니다)
 *  · 매출 · 이익은 **계약금이 입력된 업장**만 셉니다(도급만 있는 현장이 마이너스로 보이지 않게).
 *  · 도급지출은 계약이 살아 있는 모든 업장을 셉니다.
 *  · 그 달에 계약이 살아 있었는지 = 계약일(없으면 관리 시작일) ≤ 그 달 ≤ 계약 종료일.
 */

import { esc, fmtWon, fmtNumber } from '../ui.js';
import { normalizeContract, billingMonthKey, siteRegistrationStatus } from '../store.js';
import { categoryMetaOf } from '../seed.js';
import { districtOf, dongLabelOf } from '../region.js';

/* ------------------------------------------------------------------ */
/* 날짜 · 숫자 도우미                                                  */
/* ------------------------------------------------------------------ */

export function monthKeyOf(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function shiftMonthKey(key, delta) {
  const base = String(key || monthKeyOf());
  const [y, m] = base.split('-').map(Number);
  const date = new Date(y, (m || 1) - 1 + Number(delta || 0), 1);
  return monthKeyOf(date);
}

export function monthTitleOf(key) {
  const [y, m] = String(key || '').split('-');
  if (!y || !m) return '';
  return `${y}년 ${Number(m)}월`;
}

function shortMonthOf(key) {
  const [, m] = String(key || '').split('-');
  return m ? `${Number(m)}월` : '';
}

function safeAmount(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

/** 축 눈금에 쓰는 짧은 금액 — 1234만 · 1.2억 */
export function compactWon(value) {
  const number = Number(value) || 0;
  const abs = Math.abs(number);
  if (abs >= 100000000) return `${(number / 100000000).toFixed(abs >= 1000000000 ? 0 : 1)}억`;
  if (abs >= 10000) return `${Math.round(number / 10000).toLocaleString('ko-KR')}만`;
  return `${Math.round(number).toLocaleString('ko-KR')}`;
}

function niceStep(raw) {
  const value = Math.max(1, raw);
  const power = Math.pow(10, Math.floor(Math.log10(value)));
  const norm = value / power;
  const factor = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
  return factor * power;
}

function pctText(value, digits = 1) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '0%';
  return `${number.toFixed(digits).replace(/\.0$/, '')}%`;
}

/* ------------------------------------------------------------------ */
/* 업장 → 금액                                                         */
/* ------------------------------------------------------------------ */

function moneyOfSite(site) {
  const contract = normalizeContract(site && site.contract);
  const contractAmount = safeAmount(contract.contractAmount);
  const subcontractAmount = safeAmount(contract.subcontractAmount);
  const feeAmount = safeAmount(contract.feeAmount);
  const netProfit = contractAmount > 0 ? contractAmount - subcontractAmount - feeAmount : 0;
  const margin = contractAmount > 0 ? (netProfit / contractAmount) * 100 : null;
  return { contract, contractAmount, subcontractAmount, feeAmount, netProfit, margin };
}

/** 그 달에 계약이 살아 있던 업장인가 (견적 단계는 빼고). */
export function siteActiveInMonth(site, monthKey) {
  if (!site) return false;
  if (site.active === false) return false;
  if (siteRegistrationStatus(site) === 'draft') return false;
  const contract = normalizeContract(site.contract);
  const start = String(contract.contractDate || site.startDate || site.createdAt || '').slice(0, 7);
  const end = String(contract.endDate || '').slice(0, 7);
  if (start && monthKey < start) return false;
  if (end && monthKey > end) return false;
  return true;
}

/* ------------------------------------------------------------------ */
/* 모델                                                                */
/* ------------------------------------------------------------------ */

/**
 * @param {{sites:Array, accounts:Array, staffContracts:Array, quotes:Array,
 *          billing:object, invoices:Array, payouts:Array, reports:Array,
 *          schedule:object, targets:object, month:string}} input
 */
export function buildDashboardModel(input = {}) {
  const sites = Array.isArray(input.sites) ? input.sites : [];
  const month = billingMonthKey(input.month || monthKeyOf());
  const targets = input.targets && typeof input.targets === 'object' ? input.targets : {};
  const target = safeAmount(targets[month]);
  const contracted = sites.filter((site) => site.active !== false && siteRegistrationStatus(site) !== 'draft');
  const inMonth = contracted.filter((site) => siteActiveInMonth(site, month));
  const rows = inMonth.map((site) => {
    const money = moneyOfSite(site);
    const meta = categoryMetaOf(site);
    return {
      siteId: site.id,
      name: site.name || '이름 없음',
      code: site.code || '',
      category: meta.short || '미지정',
      district: districtOf(site.address),
      dong: dongLabelOf(site.address),
      billingDay: money.contract.billingDay || '—',
      endDate: money.contract.endDate || '',
      ...money,
    };
  });

  const revenue = rows.reduce((sum, row) => sum + row.contractAmount, 0);
  const subcontract = rows.reduce((sum, row) => sum + row.subcontractAmount, 0);
  const fee = rows.reduce((sum, row) => sum + row.feeAmount, 0);
  const net = rows.reduce((sum, row) => sum + row.netProfit, 0);
  const missing = rows.filter((row) => !row.contractAmount);
  const missingSubcontract = missing.reduce((sum, row) => sum + row.subcontractAmount, 0);
  const margin = revenue > 0 ? (net / revenue) * 100 : 0;
  const achievement = target > 0 ? (revenue / target) * 100 : null;

  /* 최근 6개월 */
  const months = [];
  for (let index = 5; index >= 0; index -= 1) {
    const key = shiftMonthKey(month, -index);
    const monthRows = contracted.filter((site) => siteActiveInMonth(site, key)).map(moneyOfSite);
    const monthRevenue = monthRows.reduce((sum, row) => sum + row.contractAmount, 0);
    const monthSub = monthRows.reduce((sum, row) => sum + row.subcontractAmount, 0);
    const monthNet = monthRows.reduce((sum, row) => sum + row.netProfit, 0);
    months.push({
      month: key,
      label: shortMonthOf(key),
      revenue: monthRevenue,
      subcontract: monthSub,
      net: monthNet,
      margin: monthRevenue > 0 ? (monthNet / monthRevenue) * 100 : 0,
      target: safeAmount(targets[key]),
      current: key === month,
    });
  }

  /* 업종 · 지역 비중 (계약금 기준) */
  const groupBy = (keyOf) => {
    const map = new Map();
    rows.forEach((row) => {
      const key = keyOf(row) || '미지정';
      const bucket = map.get(key) || { label: key, amount: 0, count: 0, netProfit: 0, subcontract: 0 };
      bucket.amount += row.contractAmount;
      bucket.subcontract += row.subcontractAmount;
      bucket.netProfit += row.netProfit;
      bucket.count += 1;
      map.set(key, bucket);
    });
    const list = [...map.values()].sort((a, b) => b.amount - a.amount || b.count - a.count || String(a.label).localeCompare(String(b.label), 'ko'));
    const total = list.reduce((sum, row) => sum + row.amount, 0);
    return list.map((row) => ({ ...row, pct: total > 0 ? (row.amount / total) * 100 : 0 }));
  };
  const categories = groupBy((row) => row.category);
  const districts = groupBy((row) => row.district);

  /* 거점별(구 · 동) 운영 현황 */
  const districtOps = districts.map((row) => {
    const dongs = new Map();
    rows
      .filter((item) => item.district === row.label)
      .forEach((item) => dongs.set(item.dong, (dongs.get(item.dong) || 0) + 1));
    return { ...row, dongs: [...dongs.entries()].map(([label, count]) => ({ label, count })) };
  });

  /* 업장별 순위 — 계약금 큰 순서, 계약금 미입력은 뒤로 */
  const ranking = [...rows].sort((a, b) => b.contractAmount - a.contractAmount || b.subcontractAmount - a.subcontractAmount);

  /* 업무 흐름 1 → 3 → 2 */
  const quotes = Array.isArray(input.quotes) ? input.quotes : [];
  const openQuotes = quotes.filter((row) => row && row.status !== 'contracted');
  const contractedThisMonth = quotes.filter((row) => row && row.status === 'contracted' && String(row.contractedAt || row.updatedAt || '').slice(0, 7) === month);
  const pending = contracted.filter((site) => siteRegistrationStatus(site) === 'pending');
  const activeSites = contracted.filter((site) => siteRegistrationStatus(site) === 'active');
  const manualMissing = activeSites.filter((site) => {
    const days = site.manual && Array.isArray(site.manual.days) ? site.manual.days : [];
    return !days.length;
  });
  const reports = Array.isArray(input.reports) ? input.reports : [];
  const monthReports = reports.filter((row) => String(row && row.date || '').slice(0, 7) === month);
  const schedule = input.schedule && typeof input.schedule === 'object' ? input.schedule : { entries: [] };
  const monthVisits = (Array.isArray(schedule.entries) ? schedule.entries : []).filter(
    (row) => String(row && row.date || '').slice(0, 7) === month,
  );
  const billing = input.billing || {};
  const invoice = billing.invoice || {};
  const invoiceSum = invoice.sum || {};

  const pipeline = [
    {
      key: 'quote',
      step: '1',
      title: '견적 · 계약',
      count: openQuotes.length,
      unit: '건 진행 중',
      sub: `이번 달 체결 ${contractedThisMonth.length}건`,
    },
    {
      key: 'register',
      step: '3',
      title: '3번 도급 · 매뉴얼 대기',
      count: pending.length,
      unit: '건 대기',
      sub: `매뉴얼 없는 가동 업장 ${manualMissing.length}곳`,
    },
    {
      key: 'operate',
      step: '2',
      title: '2번 현장 가동',
      count: activeSites.length,
      unit: '곳 가동',
      sub: `이번 달 현장 방문 ${monthVisits.length}건`,
    },
    {
      key: 'settle',
      step: '4',
      title: '보고 · 청구 · 도급 정산',
      count: monthReports.length,
      unit: '건 보고',
      sub: `청구 ${fmtWon(safeAmount(invoiceSum.total))} · 미수 ${fmtWon(safeAmount(invoiceSum.unpaid))}`,
    },
  ];

  /* 알림 — 미수금 · 도급 정산 · 계약 만료 · 계약금 미입력 */
  const alerts = [];
  const unpaid = safeAmount(invoiceSum.unpaid);
  if (unpaid > 0 || safeAmount(invoiceSum.overdue) > 0) {
    alerts.push({
      tone: 'danger',
      title: `미수금 ${fmtWon(unpaid)}`,
      detail: `이번 달 청구 ${fmtWon(safeAmount(invoiceSum.total))} 중 미입금 · 연체 ${fmtWon(safeAmount(invoiceSum.overdue))}`,
    });
  }
  const payoutScheduled = safeAmount(billing.payoutScheduled);
  const payoutPaid = safeAmount(billing.payoutPaid);
  if (payoutScheduled > 0 || payoutPaid > 0) {
    alerts.push({
      tone: 'info',
      title: `익월 15일 도급 정산 ${fmtWon(payoutScheduled)}`,
      detail: `이번 달 도급 지급 완료 ${fmtWon(payoutPaid)} · 청구일 기준 정리`,
    });
  }
  const soon = new Date();
  soon.setDate(soon.getDate() + 60);
  const soonKey = soon.toISOString().slice(0, 7);
  const expiring = contracted
    .filter((site) => {
      const end = String(normalizeContract(site.contract).endDate || '').slice(0, 7);
      return end && end >= month && end <= soonKey;
    })
    .map((site) => ({ name: site.name, end: normalizeContract(site.contract).endDate }));
  if (expiring.length) {
    alerts.push({
      tone: 'warn',
      title: `계약 만료 예정 ${expiring.length}곳`,
      detail: expiring.map((row) => `${row.name} (${String(row.end).slice(0, 10).replace(/-/g, '.')})`).join(' · '),
    });
  }
  if (missing.length) {
    alerts.push({
      tone: 'warn',
      title: `계약금 미입력 ${missing.length}곳`,
      detail: `매출 · 이익률 계산에서 빠져 있습니다. 도급 ${fmtWon(missingSubcontract)} 은(는) 도급지출에만 잡혀 있습니다.`,
    });
  }

  return {
    month,
    monthLabel: monthTitleOf(month),
    targets,
    target,
    achievement,
    kpi: {
      revenue,
      subcontract,
      fee,
      net,
      margin,
      achievement,
      activeCount: inMonth.length,
      missingCount: missing.length,
      missingSubcontract,
    },
    months,
    categories,
    districts,
    districtOps,
    ranking,
    pipeline,
    alerts,
    counts: {
      contracted: contracted.length,
      pending: pending.length,
      active: activeSites.length,
      quotes: openQuotes.length,
      reports: monthReports.length,
      visits: monthVisits.length,
    },
  };
}

/* ------------------------------------------------------------------ */
/* SVG — 막대 + 꺾은선 복합 차트                                       */
/* ------------------------------------------------------------------ */

const BAR_REVENUE = '#2f7d55';
const BAR_SUBCONTRACT = '#d9c6a3';
const LINE_COLOR = '#b3542e';

function comboChartSvg(model, { wide = false } = {}) {
  const months = model.months;
  const W = wide ? 760 : 370;
  const H = wide ? 258 : 232;
  const L = wide ? 56 : 46;
  const R = wide ? 52 : 42;
  const T = 24;
  const B = wide ? 42 : 40;
  const plotW = W - L - R;
  const plotH = H - T - B;
  const barMax = wide ? 26 : 15;
  const maxMoney = Math.max(
    1,
    ...months.map((row) => Math.max(row.revenue, row.subcontract)),
    ...months.map((row) => safeAmount(row.target)),
  );
  const step = niceStep(maxMoney / 3);
  const topMoney = step * 3;
  const maxMargin = Math.max(10, ...months.map((row) => Math.min(99, Math.max(0, row.margin))));
  // 선이 맨 위에 붙지 않게 위쪽 여유를 둡니다(라벨이 축 제목과 겹치지 않게).
  const marginTop = Math.ceil((maxMargin * 1.35) / 10) * 10;

  const yMoney = (value) => T + plotH - (Math.max(0, Math.min(topMoney, value)) / topMoney) * plotH;
  const yMargin = (value) => T + plotH - (Math.max(0, Math.min(marginTop, value)) / marginTop) * plotH;
  const groupW = plotW / months.length;
  const barW = Math.min(barMax, groupW * 0.26);
  const cx = (index) => L + groupW * index + groupW / 2;

  const grid = [0, 1, 2, 3]
    .map((index) => {
      const value = step * index;
      const y = yMoney(value);
      return `<line x1="${L}" y1="${y.toFixed(1)}" x2="${(L + plotW).toFixed(1)}" y2="${y.toFixed(1)}" class="dbx-grid" />
        <text x="${L - 6}" y="${(y + 3).toFixed(1)}" class="dbx-axis" text-anchor="end">${compactWon(value)}</text>`;
    })
    .join('');

  const rightAxis = [0, 1, 2]
    .map((index) => {
      const value = (marginTop / 2) * index;
      return `<text x="${L + plotW + 7}" y="${(yMargin(value) + 3).toFixed(1)}" class="dbx-axis dbx-axis--right">${Math.round(value)}%</text>`;
    })
    .join('');

  const bars = months
    .map((row, index) => {
      const base = T + plotH;
      const gap = 2;
      const xRevenue = cx(index) - barW - gap / 2;
      const xSub = cx(index) + gap / 2;
      const hRevenue = Math.max(0, base - yMoney(row.revenue));
      const hSub = Math.max(0, base - yMoney(row.subcontract));
      return `
        <rect x="${xRevenue.toFixed(1)}" y="${(base - hRevenue).toFixed(1)}" width="${barW.toFixed(1)}" height="${hRevenue.toFixed(1)}" rx="2.5" fill="${BAR_REVENUE}" />
        <rect x="${xSub.toFixed(1)}" y="${(base - hSub).toFixed(1)}" width="${barW.toFixed(1)}" height="${hSub.toFixed(1)}" rx="2.5" fill="${BAR_SUBCONTRACT}" />
        ${
          row.revenue > 0
            ? `<text x="${xRevenue.toFixed(1)}" y="${(base - hRevenue - 4).toFixed(1)}" class="dbx-bar-label" text-anchor="middle">${compactWon(row.revenue)}</text>`
            : ''
        }
        <text x="${cx(index).toFixed(1)}" y="${(base + 14).toFixed(1)}" class="dbx-axis dbx-axis--x${row.current ? ' is-on' : ''}" text-anchor="middle">${esc(row.label)}</text>`;
    })
    .join('');

  const points = months.map((row, index) => `${cx(index).toFixed(1)},${yMargin(Math.max(0, row.margin)).toFixed(1)}`).join(' ');
  const lineDots = months
    .map((row, index) => {
      const x = cx(index);
      const y = yMargin(Math.max(0, row.margin));
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3" fill="#fff" stroke="${LINE_COLOR}" stroke-width="1.8" />
        <text x="${x.toFixed(1)}" y="${(y - 8).toFixed(1)}" class="dbx-line-label" text-anchor="middle">${pctText(row.margin, 1)}</text>`;
    })
    .join('');

  const goalRow = months.find((row) => safeAmount(row.target) > 0);
  const goalLine = goalRow
    ? `<line x1="${L}" y1="${yMoney(safeAmount(goalRow.target)).toFixed(1)}" x2="${(L + plotW).toFixed(1)}" y2="${yMoney(safeAmount(goalRow.target)).toFixed(1)}" class="dbx-goal-line" />
       <text x="${L + 4}" y="${(yMoney(safeAmount(goalRow.target)) - 4).toFixed(1)}" class="dbx-goal-label">목표 ${compactWon(safeAmount(goalRow.target))}</text>`
    : '';

  return `
    <svg class="dbx-chart${wide ? ' dbx-chart--wide' : ''}" viewBox="0 0 ${W} ${H}" role="img"
         aria-label="최근 6개월 월별 매출 · 도급지출 막대와 순이익률 꺾은선 차트">
      ${grid}
      ${rightAxis}
      ${goalLine}
      <line x1="${L}" y1="${(T + plotH).toFixed(1)}" x2="${(L + plotW).toFixed(1)}" y2="${(T + plotH).toFixed(1)}" class="dbx-axis-line" />
      ${bars}
      ${months.length ? `<polyline points="${points}" fill="none" stroke="${LINE_COLOR}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />` : ''}
      ${lineDots}
    </svg>`;
}

/* ------------------------------------------------------------------ */
/* SVG — 도넛 차트                                                     */
/* ------------------------------------------------------------------ */

const DONUT_COLORS = ['#14532d', '#2f9154', '#7cb342', '#4aa3cc', '#c1912f', '#8a6fb0', '#b23c2f', '#6f7d74'];

function donutSvg(items, { total, centerTop = '', centerBottom = '' }) {
  const R = 42;
  const stroke = 17;
  const size = 124;
  const center = size / 2;
  const circumference = 2 * Math.PI * R;
  const visible = items.filter((row) => row.amount > 0);
  let offset = 0;
  const segments = visible
    .map((row, index) => {
      const ratio = total > 0 ? row.amount / total : 0;
      const length = ratio * circumference;
      const dash = `${length.toFixed(2)} ${(circumference - length).toFixed(2)}`;
      const circle = `<circle cx="${center}" cy="${center}" r="${R}" fill="none"
          stroke="${DONUT_COLORS[index % DONUT_COLORS.length]}" stroke-width="${stroke}"
          stroke-dasharray="${dash}" stroke-dashoffset="${(-offset).toFixed(2)}"
          transform="rotate(-90 ${center} ${center})" />`;
      offset += length;
      return circle;
    })
    .join('');
  return `
    <svg class="dbx-donut" viewBox="0 0 ${size} ${size}" role="img" aria-label="${esc(centerTop)} 비중 도넛 차트">
      <circle cx="${center}" cy="${center}" r="${R}" fill="none" stroke="#eef2ea" stroke-width="${stroke}" />
      ${segments}
      <text x="${center}" y="${center - 2}" class="dbx-donut-top" text-anchor="middle">${esc(centerTop)}</text>
      <text x="${center}" y="${center + 13}" class="dbx-donut-bottom" text-anchor="middle">${esc(centerBottom)}</text>
    </svg>`;
}

function donutCard({ title, note, items, total, emptyText, centerTop, centerBottom }) {
  const visible = items.filter((row) => row.amount > 0);
  return `
    <article class="dbx-card dbx-card--donut">
      <header class="dbx-card__head">
        <h3>${esc(title)}</h3>
        <p>${esc(note)}</p>
      </header>
      ${
        visible.length
          ? `<div class="dbx-donut-wrap">
               ${donutSvg(visible, { total, centerTop, centerBottom })}
               <ul class="dbx-legend-list">
                 ${items
                   .map(
                     (row, index) => `<li${row.amount > 0 ? '' : ' class="is-zero"'}>
                       <span class="dbx-dot" style="background:${row.amount > 0 ? DONUT_COLORS[index % DONUT_COLORS.length] : '#dfe6da'}"></span>
                       <span class="dbx-legend-list__label">${esc(row.label)}</span>
                       <span class="dbx-legend-list__pct">${pctText(row.pct, 1)}</span>
                       <span class="dbx-legend-list__amount">${fmtWon(row.amount)}</span>
                     </li>`,
                   )
                   .join('')}
               </ul>
             </div>`
          : `<p class="dbx-empty">${esc(emptyText)}</p>`
      }
    </article>`;
}

/* ------------------------------------------------------------------ */
/* 화면                                                                */
/* ------------------------------------------------------------------ */

function kpiCard({ label, value, sub, tone = '' }) {
  return `
    <div class="dbx-kpi${tone ? ` dbx-kpi--${tone}` : ''}">
      <span class="dbx-kpi__label">${esc(label)}</span>
      <strong class="dbx-kpi__value">${esc(value)}</strong>
      ${sub ? `<span class="dbx-kpi__sub">${esc(sub)}</span>` : ''}
    </div>`;
}

function marginBadge(margin, hasAmount) {
  if (!hasAmount) return '<span class="dbx-badge dbx-badge--missing">계약금 미입력</span>';
  if (margin === null) return '<span class="dbx-badge dbx-badge--missing">계산 불가</span>';
  const tone = margin >= 30 ? 'great' : margin >= 15 ? 'good' : margin >= 5 ? 'ok' : margin > 0 ? 'thin' : 'zero';
  return `<span class="dbx-badge dbx-badge--${tone}">${pctText(margin, 1)}</span>`;
}

function rankingTemplate(model) {
  const rows = model.ranking;
  return `
    <div class="table-scroll">
      <table class="ledger-table dbx-rank" data-dash-rank>
        <thead>
          <tr>
            <th>업장</th><th>업종</th><th>월 계약금</th><th>도급가</th><th>수수료</th><th>순수 이익</th><th>이익률</th><th>청구일</th>
          </tr>
        </thead>
        <tbody>
          ${
            rows
              .map(
                (row, index) => `<tr data-dash-rank-row="${esc(row.siteId)}">
                  <td><span class="dbx-rank__name"><span class="dbx-rank__no${index < 3 && row.contractAmount ? ' is-top' : ''}">${index + 1}</span><span class="dbx-rank__txt"><strong>${esc(row.name)}</strong><em>${esc(row.code)}</em></span></span></td>
                  <td>${esc(row.category)}</td>
                  <td>${row.contractAmount ? fmtWon(row.contractAmount) : '<span class="dbx-missing">미입력</span>'}</td>
                  <td>${row.subcontractAmount ? fmtWon(row.subcontractAmount) : '—'}</td>
                  <td>${row.feeAmount ? fmtWon(row.feeAmount) : '—'}</td>
                  <td>${row.contractAmount ? fmtWon(row.netProfit) : '—'}</td>
                  <td>${marginBadge(row.margin, row.contractAmount > 0)}</td>
                  <td>${esc(row.billingDay)}</td>
                </tr>`,
              )
              .join('') || '<tr><td colspan="8"><span class="tiny muted">이 달에 계약이 살아 있는 업장이 없습니다.</span></td></tr>'
          }
        </tbody>
        <tfoot>
          <tr>
            <td colspan="2">합계 ${rows.length}곳</td>
            <td>${fmtWon(model.kpi.revenue)}</td>
            <td>${fmtWon(model.kpi.subcontract)}</td>
            <td>${fmtWon(model.kpi.fee)}</td>
            <td>${fmtWon(model.kpi.net)}</td>
            <td>${pctText(model.kpi.margin, 1)}</td>
            <td></td>
          </tr>
        </tfoot>
      </table>
    </div>`;
}

function pipelineTemplate(model) {
  return `
    <div class="dbx-flow" role="list" aria-label="1번 견적 · 계약 → 3번 도급 · 매뉴얼 → 2번 현장 가동 → 보고 · 정산">
      ${model.pipeline
        .map(
          (stage, index) => `
        <div class="dbx-flow__stage" role="listitem" data-dash-stage="${esc(stage.key)}">
          <span class="dbx-flow__step">${esc(stage.step)}</span>
          <span class="dbx-flow__title">${esc(stage.title)}</span>
          <strong class="dbx-flow__count">${fmtNumber(stage.count)}<em>${esc(stage.unit)}</em></strong>
          <span class="dbx-flow__sub">${esc(stage.sub)}</span>
          ${index < model.pipeline.length - 1 ? '<span class="dbx-flow__arrow" aria-hidden="true">›</span>' : ''}
        </div>`,
        )
        .join('')}
    </div>`;
}

function opsCardsTemplate(model) {
  const card = (title, items, emptyText, unit) => `
    <div class="dbx-ops__block">
      <h4>${esc(title)}</h4>
      ${
        items.length
          ? `<ul class="dbx-ops__list">
               ${items
                 .map(
                   (row) => `<li>
                     <span class="dbx-ops__name">${esc(row.label)}${row.dongs ? `<em>${esc(row.dongs.map((dong) => `${dong.label} ${dong.count}`).join(' · '))}</em>` : ''}</span>
                     <span class="dbx-ops__value">${fmtNumber(row.count)}${esc(unit)}<em>${fmtWon(row.amount)}</em></span>
                   </li>`,
                 )
                 .join('')}
             </ul>`
          : `<p class="dbx-empty">${esc(emptyText)}</p>`
      }
    </div>`;

  return `
    <div class="dbx-ops__grid">
      ${card('거점별 (구 · 동)', model.districtOps, '주소가 등록된 업장이 없습니다.', '곳')}
      ${card('업종별', model.categories, '업종이 등록된 업장이 없습니다.', '곳')}
    </div>`;
}

function alertsTemplate(model) {
  return `
    <div class="dbx-alerts">
      <h4>지금 챙길 것</h4>
      ${
        model.alerts.length
          ? model.alerts
              .map(
                (row) => `<div class="dbx-alert dbx-alert--${esc(row.tone)}">
                  <span class="dbx-alert__dot" aria-hidden="true"></span>
                  <div><strong>${esc(row.title)}</strong><span>${esc(row.detail)}</span></div>
                </div>`,
              )
              .join('')
          : '<p class="dbx-empty">이번 달에 급히 챙길 알림이 없습니다.</p>'
      }
    </div>`;
}

export function dashboardPanelTemplate(model, { monthNav = true } = {}) {
  const kpi = model.kpi;
  const achievement = kpi.achievement;
  const targetText = model.target > 0 ? fmtWon(model.target) : '목표 미설정';
  const achieveText = achievement === null ? '—' : pctText(achievement, 1);
  const barPct = achievement === null ? 0 : Math.max(0, Math.min(100, achievement));
  return `
    <section class="panel dbx" id="kec-dashboard" data-kec-dashboard>
      <div class="dbx-head">
        <div class="dbx-head__title">
          <span class="dbx-eyebrow">경영 현황 · 매출</span>
          <h2>경영 대시보드</h2>
          <p>${esc(model.monthLabel)} 기준 · 계약 ${fmtNumber(model.counts.contracted)}건 · 가동 ${fmtNumber(model.counts.active)}곳</p>
        </div>
        ${
          monthNav
            ? `<div class="dbx-monthnav" role="group" aria-label="기준 월">
                 <button class="dbx-monthnav__btn" type="button" data-dash-month="-1" aria-label="이전 달">‹</button>
                 <strong>${esc(model.monthLabel)}</strong>
                 <button class="dbx-monthnav__btn" type="button" data-dash-month="1" aria-label="다음 달">›</button>
                 <button class="dbx-monthnav__today" type="button" data-dash-month="0">이번 달</button>
               </div>`
            : ''
        }
      </div>

      <div class="dbx-kpis">
        ${kpiCard({ label: '월 총매출 (계약금)', value: fmtWon(kpi.revenue), sub: `계약금 입력 ${fmtNumber(model.counts.contracted - kpi.missingCount)}곳`, tone: 'main' })}
        ${kpiCard({ label: '월 총도급지출', value: fmtWon(kpi.subcontract), sub: '계약 살아 있는 업장 전체' })}
        ${kpiCard({ label: '월 순수 영업이익', value: fmtWon(kpi.net), sub: '계약금 − 도급 − 수수료' })}
        ${kpiCard({ label: '이익률', value: pctText(kpi.margin, 1), sub: '계약금 입력 업장 기준', tone: kpi.margin >= 15 ? 'good' : kpi.margin > 0 ? '' : 'warn' })}
        ${kpiCard({ label: '목표 달성률', value: achieveText, sub: `목표 ${targetText}`, tone: achievement !== null && achievement >= 100 ? 'good' : '' })}
        ${kpiCard({ label: '가동 업장 수', value: `${fmtNumber(kpi.activeCount)}곳`, sub: `등록 대기 ${fmtNumber(model.counts.pending)}곳` })}
      </div>

      <form class="dbx-goal" data-dash-target-form>
        <div class="dbx-goal__head">
          <span>월 목표 매출</span>
          <strong>${targetText}</strong>
        </div>
        <div class="dbx-goal__bar" role="img" aria-label="목표 달성률 ${esc(achieveText)}">
          <i style="width:${barPct.toFixed(1)}%"></i>
          <span class="dbx-goal__mark" style="left:${barPct.toFixed(1)}%"></span>
        </div>
        <div class="dbx-goal__foot">
          <span>${esc(model.monthLabel)} 매출 ${fmtWon(kpi.revenue)} · 달성률 <strong>${esc(achieveText)}</strong></span>
          <div class="dbx-goal__input">
            <label class="sr-only" for="dash-target-amount">월 목표 매출(원)</label>
            <input class="input input--sm" id="dash-target-amount" type="number" inputmode="numeric" min="0" step="100000"
                   data-dash-target value="${model.target > 0 ? model.target : ''}" placeholder="예: 5000000">
            <button class="btn btn--quiet btn--sm" type="submit">목표 저장</button>
          </div>
        </div>
      </form>

      <article class="dbx-card dbx-card--chart dbx-card--full">
        <header class="dbx-card__head">
          <h3>월별 매출 · 도급지출 · 순이익률</h3>
          <p>최근 6개월 · 계약금 기준 · 목표선</p>
        </header>
        <div class="dbx-chart-mobile">${comboChartSvg(model)}</div>
        <div class="dbx-chart-wide">${comboChartSvg(model, { wide: true })}</div>
        <div class="dbx-legend">
          <span><i class="dbx-legend__bar" style="background:${BAR_REVENUE}"></i>매출(계약금)</span>
          <span><i class="dbx-legend__bar" style="background:${BAR_SUBCONTRACT}"></i>도급지출</span>
          <span><i class="dbx-legend__line" style="background:${LINE_COLOR}"></i>순이익률(%)</span>
          ${model.months.some((row) => row.target) ? '<span><i class="dbx-legend__goal"></i>목표선</span>' : ''}
        </div>
      </article>

      <div class="dbx-duo">
        ${donutCard({
          title: '업종별 매출 비중',
          note: `${esc(model.monthLabel)} · 계약금 기준`,
          items: model.categories,
          total: model.kpi.revenue,
          emptyText: '이 달에 계약금이 입력된 업장이 없습니다. [업장 정보 수정]에서 계약금을 넣으면 비중이 보입니다.',
          centerTop: '매출',
          centerBottom: compactWon(model.kpi.revenue),
        })}
        ${donutCard({
          title: '지역(구)별 매출 비중',
          note: '주소의 구 기준 · 주소 없으면 기타',
          items: model.districts,
          total: model.kpi.revenue,
          emptyText: '주소 · 계약금이 등록된 업장이 없습니다.',
          centerTop: '매출',
          centerBottom: compactWon(model.kpi.revenue),
        })}
      </div>

      <article class="dbx-card dbx-card--full">
        <header class="dbx-card__head">
          <h3>업장별 매출 · 이익률 순위</h3>
          <p>${fmtNumber(model.ranking.length)}곳 · 계약금 큰 순서 · 표는 좌우로 밀어 보세요</p>
        </header>
        ${rankingTemplate(model)}
        <p class="dbx-note">계약금이 비어 있는 업장은 순수 이익 · 이익률을 계산하지 않습니다(도급만 있는 현장이 마이너스로 보이지 않게).</p>
      </article>

      <article class="dbx-card dbx-card--ops dbx-card--full">
        <header class="dbx-card__head">
          <h3>회사 운영 현황판</h3>
          <p>1번 견적 · 계약 → 3번 도급 · 매뉴얼 → 2번 현장 가동 → 보고 · 청구 · 도급 정산</p>
        </header>
        ${pipelineTemplate(model)}
        ${opsCardsTemplate(model)}
        ${alertsTemplate(model)}
      </article>
    </section>`;
}
