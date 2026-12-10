/**
 * revenue-sync.js — 앱에 등록된 현장·계약 금액을 홈페이지 관리자 통계로 넘깁니다.
 *
 *  · 대표(최고관리자)가 앱을 열 때마다, 지금 등록된 업장의 계약 금액을 모아
 *    홈페이지 관리자와 같은 구글 시트(`매출` 탭)에 그대로 적습니다.
 *  · 값을 새로 계산하지 않습니다 — 업장 정보에 이미 적힌
 *    월 계약금 · 도급가 · 수수료만 읽어서 보냅니다.
 *  · 앱이 오프라인이거나 시트 주소를 못 읽으면 조용히 넘어갑니다(앱 사용에는 지장 없음).
 *  · 전송 주소는 홈페이지의 `data/site-config.json` 에 있는 웹 앱 주소를 그대로 씁니다.
 */

import { store } from './store.js';
import { getSession } from './auth.js';

const CONFIG_URL = '../data/site-config.json';
const LAST_SENT_KEY = 'kec.revenueSync.at';
const MIN_GAP_MS = 3 * 60 * 1000; /* 앱을 자주 열어도 3분에 한 번만 보냅니다 */

let sending = false;

function readLastSent() {
  try {
    return Number(localStorage.getItem(LAST_SENT_KEY) || 0);
  } catch (error) {
    return 0;
  }
}

function writeLastSent(ms) {
  try {
    localStorage.setItem(LAST_SENT_KEY, String(ms));
  } catch (error) { /* 무시 */ }
}

async function loadEndpoint() {
  try {
    const response = await fetch(`${CONFIG_URL}?t=${Math.floor(Date.now() / 300000)}`, { cache: 'no-store' });
    if (!response.ok) return '';
    const data = await response.json();
    const endpoint = (data && data.sync && data.sync.endpoint) || '';
    return String(endpoint).trim();
  } catch (error) {
    return '';
  }
}

function wonNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.round(number) : 0;
}

function isoDay(value) {
  const text = String(value || '').trim();
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(text);
  return match ? match[1] : '';
}

/** 업장 하나 → 매출 한 줄 */
function rowOf(site, leaderNames) {
  const contract = (site && site.contract) || {};
  const amount = wonNumber(contract.contractAmount);
  const leaderPay = wonNumber(contract.subcontractAmount);
  const otherCost = wonNumber(contract.feeAmount);
  const names = leaderNames.length ? leaderNames : [String(site.manager || '').trim()].filter(Boolean);

  return {
    id: String(site.id || ''),
    date: isoDay(contract.contractDate) || isoDay(site.startDate),
    client: String(site.clientName || site.name || ''),
    site: String(site.name || ''),
    code: String(site.code || ''),
    amount,
    leader: names.join(', '),
    leaderPay,
    otherCost,
    net: amount - leaderPay - otherCost,
    start: isoDay(site.startDate) || isoDay(contract.contractDate),
    end: isoDay(contract.endDate),
    status: site.active === false ? '중지' : '운영',
  };
}

/**
 * 지금 기기에 있는 업장·계약 금액을 모아 시트로 보냅니다.
 * @returns {Promise<{ok:boolean, count?:number, reason?:string}>}
 */
export async function syncRevenue({ force = false } = {}) {
  if (sending) return { ok: false, reason: 'busy' };

  const session = await getSession().catch(() => null);
  /* 대표 화면에서만 — 팀장 기기에서는 금액이 가려져 있어 계산하지 않습니다. */
  if (!session || session.role !== 'admin') return { ok: false, reason: 'not-admin' };

  const last = readLastSent();
  if (!force && last && Date.now() - last < MIN_GAP_MS) return { ok: false, reason: 'recent' };

  const endpoint = await loadEndpoint();
  if (!endpoint) return { ok: false, reason: 'no-endpoint' };

  sending = true;
  try {
    const [sites, accounts] = await Promise.all([
      store.listSites().catch(() => []),
      store.listAccounts({ role: 'leader' }, { actor: session }).catch(() => []),
    ]);

    const leaderIdsBySite = new Map();
    (accounts || []).forEach((account) => {
      (account.assignedSiteIds || []).forEach((siteId) => {
        const list = leaderIdsBySite.get(siteId) || [];
        list.push(account.name || '');
        leaderIdsBySite.set(siteId, list);
      });
    });

    const rows = (sites || [])
      .filter((site) => site && site.id)
      .map((site) => rowOf(site, (leaderIdsBySite.get(site.id) || []).filter(Boolean)))
      .filter((row) => row.amount > 0 || row.leaderPay > 0 || row.status === '운영');

    const syncedAt = new Date().toISOString();
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'saveRevenue', rows, syncedAt }),
    });
    const text = await response.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch (error) {
      data = null;
    }
    if (!data || data.ok === false) return { ok: false, reason: (data && data.message) || 'send-failed' };

    writeLastSent(Date.now());
    return { ok: true, count: rows.length };
  } catch (error) {
    return { ok: false, reason: String((error && error.message) || error) };
  } finally {
    sending = false;
  }
}

/** 앱을 열었을 때 — 3분 안에 이미 보냈으면 건너뜁니다. */
export function syncRevenueOnBoot() {
  return syncRevenue().catch(() => ({ ok: false }));
}
