/**
 * views/admin-staff-docs.js — 대표 화면 「직원 서류 · 계약」 (v2.31.0)
 *
 *  관리자 폴더 [직원관리] 안에 붙는 한 패널입니다.
 *   · 직원마다 — 서류 3종 등록 여부 · 계약서 상태 · 정산 방식 · 사업자 전환 D-day
 *   · [서류 보기]를 누르면 그 사람의 서류를 5분 서명 URL 로 열어 봅니다(대표만).
 *   · 계약서가 없는 직원이 있으면 [초안 만들기]로 그 자리에서 채웁니다.
 *
 *  직원 화면(내 서류함)과 같은 서버 테이블·버킷을 씁니다. RLS 가 대표에게만 전체를 엽니다.
 */

import { esc, toast, fmtDateLong, setBusy } from '../ui.js';
import { store, STAFF_STATUS, settlementOf } from '../store.js';
import { STAFF_TYPES } from '../seed.js';
import { DOC_TYPES, DOC_LABEL, listDocs, docUrl, isImageMime } from '../staff-docs.js';

function ddayText(info) {
  if (info.type === 'business') return '사업자';
  if (info.daysLeft === null) return '기한 미정';
  if (info.overdue) return `기한 ${Math.abs(info.daysLeft)}일 지남`;
  return `D-${info.daysLeft}`;
}

function contractOf(account, contracts) {
  return (
    (contracts || []).find((row) => row.accountId === account.id && !row.accountRemovedAt) || null
  );
}

/** 서류 등록 여부 칩 — [서류 보기] 뒤에 채워집니다. */
function chipsOf(docs = []) {
  return DOC_TYPES.map((doc) => {
    const hit = docs.find((row) => row.docType === doc.key);
    return `<span class="mini-chip ${hit ? 'mini-chip--ok' : 'mini-chip--off'}">${esc(doc.label.replace('사업자등록증', '사업자'))} ${hit ? '✓' : '—'}</span>`;
  }).join(' ');
}

/** 패널 — 처음 그릴 때는 서류 목록을 읽지 않습니다(직원 수만큼 요청하지 않도록). */
export function staffDocsAdminPanel({ accounts = [], contracts = [] } = {}) {
  const leaders = (accounts || []).filter((row) => row.role === 'leader');
  const missing = leaders.filter((account) => !contractOf(account, contracts));
  return `
    <section class="panel staff-docs-admin" data-staff-docs-admin>
      <div class="section-head">
        <h2>🔐 직원 서류 · 계약</h2>
        <p>${leaders.length}명${missing.length ? ` · 계약서 없음 ${missing.length}명` : ' · 계약서 없는 직원 0명'}</p>
      </div>
      <div class="staff-docs-admin__toolbar">
        <button class="btn btn--primary btn--sm" type="button" data-staff-docs-backfill ${missing.length ? '' : 'disabled'}>
          계약서 없는 직원 초안 만들기${missing.length ? ` (${missing.length}명)` : ''}
        </button>
        <span class="tiny muted">초대와 동시에 초안이 만들어집니다. 서명 요청·발송은 대표가 확인한 뒤 [계약서] 탭에서 합니다.</span>
      </div>
      <p class="hint">서류는 본인과 <strong>최고관리자(대표)</strong>만 열 수 있습니다. 부관리자 · 다른 직원에게는 목록에도 나오지 않고, 서명 주소(5분)도 발급되지 않습니다. 이 판은 대표 화면에서만 그려집니다.</p>
      <div class="staff-docs-admin__list">
        ${leaders
          .map((account) => {
            const info = settlementOf(account);
            const contract = contractOf(account, contracts);
            const status = contract ? STAFF_STATUS[contract.status] || STAFF_STATUS.draft : null;
            const meta = contract ? STAFF_TYPES[contract.employmentType] || STAFF_TYPES.freelancer : null;
            return `
          <div class="staff-docs-admin__row" data-staff-docs-row="${esc(account.id)}">
            <div class="staff-docs-admin__who">
              <strong>${esc(account.name)} ${esc(account.title || '팀장')}</strong>
              <span class="tiny muted">${esc(account.phonePretty || account.phone)} · ${esc(info.type === 'business' ? '사업자 계약' : '프리랜서 3.3%')}
                <span class="mini-chip ${info.overdue ? 'mini-chip--warn' : ''}">${esc(ddayText(info))}</span>
              </span>
            </div>
            <div class="staff-docs-admin__docs" data-staff-docs-chips="${esc(account.id)}"><span class="tiny muted">서류 확인 전</span></div>
            <div class="staff-docs-admin__contract">
              ${
                contract
                  ? `<span class="badge ${status.badge}">${esc(status.label)}</span><span class="tiny muted">${esc(contract.no)} · ${esc(meta ? meta.short : '')} · ${contract.monthlyAmount ? `${Number(contract.monthlyAmount).toLocaleString('ko-KR')}원` : '금액 미정'}</span>`
                  : '<span class="badge badge--wait">계약서 없음</span>'
              }
            </div>
            <div class="staff-docs-admin__actions">
              <button class="btn btn--sm btn--ghost" type="button" data-staff-docs-view="${esc(account.id)}">서류 보기</button>
              ${
                contract
                  ? `<button class="btn btn--sm btn--quiet" type="button" data-staff-docs-contract="${esc(contract.id)}">계약서</button>`
                  : `<button class="btn btn--sm btn--primary" type="button" data-staff-docs-backfill-one="${esc(account.id)}">초안 만들기</button>`
              }
            </div>
            <div class="staff-docs-admin__detail" data-staff-docs-detail="${esc(account.id)}" hidden></div>
          </div>`;
          })
          .join('')}
      </div>
      ${
        leaders.length
          ? ''
          : '<div class="empty"><strong>등록된 직원이 없습니다</strong><span>직원을 등록하면 서류·계약 상태가 여기 모입니다.</span></div>'
      }
    </section>`;
}

/** 서류 상세 — 그 사람 것만 서명 URL 로 엽니다. */
async function detailHtml(accountId) {
  const docs = accountId ? await listDocs(accountId) : [];
  if (!docs.length) {
    return '<p class="tiny muted">아직 등록한 서류가 없습니다. 직원이 「홈 → 내 서류함」에서 직접 올립니다.</p>';
  }
  const rows = [];
  for (const doc of docs) {
    const url = await docUrl(doc.path, 300);
    const label = DOC_LABEL[doc.docType] || '서류';
    const image = isImageMime(doc.mime, doc.fileName);
    const when = doc.uploadedAt ? fmtDateLong(String(doc.uploadedAt).slice(0, 10)) : '';
    rows.push(`
      <div class="staff-docs-admin__doc">
        <div class="staff-docs-admin__doc-head">
          <strong>${esc(label)}</strong>
          <span class="tiny muted">${esc(doc.fileName || '')}${when ? ` · ${esc(when)}` : ''}</span>
        </div>
        ${
          url
            ? image
              ? `<a href="${esc(url)}" target="_blank" rel="noopener"><img src="${esc(url)}" alt="${esc(label)}" loading="lazy" decoding="async"></a>`
              : `<a class="link-btn" href="${esc(url)}" target="_blank" rel="noopener">📄 PDF 열기</a>`
            : '<span class="tiny muted">주소를 열지 못했습니다. 새로고침 후 다시 시도해 주세요.</span>'
        }
      </div>`);
  }
  return rows.join('');
}

export function createStaffDocsAdmin({ onChange = () => {} } = {}) {
  const state = { openId: '', loaded: {} };

  async function showDocs(accountId, root) {
    if (!root) return;
    const rows = Array.from(root.querySelectorAll('[data-staff-docs-row]'));
    for (const row of rows) {
      const detail = row.querySelector('[data-staff-docs-detail]');
      if (!detail) continue;
      if (row.dataset.staffDocsRow !== accountId) {
        detail.hidden = true;
        continue;
      }
      detail.hidden = false;
      if (!state.loaded[accountId]) {
        detail.innerHTML = '<p class="tiny muted">서류를 불러오는 중…</p>';
        try {
          const docs = await listDocs(accountId);
          state.loaded[accountId] = docs;
          const chips = row.querySelector('[data-staff-docs-chips]');
          if (chips) chips.innerHTML = docs.length ? chipsOf(docs) : '<span class="tiny muted">미등록</span>';
          detail.innerHTML = await detailHtml(accountId);
        } catch (error) {
          detail.innerHTML = `<p class="pin-error">${esc((error && error.message) || '서류를 불러오지 못했습니다.')}</p>`;
        }
      } else {
        detail.innerHTML = await detailHtml(accountId);
      }
    }
    state.openId = accountId;
  }

  function chipsOf(docs = []) {
    return DOC_TYPES.map((doc) => {
      const hit = docs.find((row) => row.docType === doc.key);
      return `<span class="mini-chip ${hit ? 'mini-chip--ok' : 'mini-chip--off'}">${esc(doc.label.replace('사업자등록증', '사업자'))} ${hit ? '✓' : '—'}</span>`;
    }).join(' ');
  }

  async function handleEvent(event, session) {
    // 이 패널의 버튼이 아니면 다른 화면의 클릭입니다 — 아무 것도 하지 않습니다.
    const target = event.target.closest(
      '[data-staff-docs-view], [data-staff-docs-backfill], [data-staff-docs-backfill-one], [data-staff-docs-contract]',
    );
    if (!target) return false;
    // v2.37.0 — 직원 첨부서류 열람은 최고관리자(대표)만. 화면을 우회해도 여기서 막습니다.
    if (!session || session.role !== 'admin') {
      toast('직원 서류는 최고관리자(대표)만 열람할 수 있습니다.', { tone: 'error' });
      return false;
    }
    const view = event.target.closest('[data-staff-docs-view]');
    if (view) {
      const root = event.target.closest('[data-staff-docs-admin]');
      await showDocs(view.dataset.staffDocsView, root);
      return true;
    }
    const one = event.target.closest('[data-staff-docs-backfill-one]');
    if (one) {
      setBusy(one, true, '만드는 중…');
      try {
        const created = await store.ensureStaffContractDrafts({ actor: session });
        toast(created.length ? `계약서 초안 ${created.length}건을 만들었습니다. 대표 확인 후 보내 주세요.` : '이미 모든 직원에게 계약서가 있습니다.');
        onChange();
      } catch (error) {
        toast((error && error.message) || '초안을 만들지 못했습니다.', { tone: 'error' });
      } finally {
        setBusy(one, false);
      }
      return true;
    }
    const all = event.target.closest('[data-staff-docs-backfill]');
    if (all) {
      setBusy(all, true, '만드는 중…');
      try {
        const created = await store.ensureStaffContractDrafts({ actor: session });
        toast(created.length ? `계약서 초안 ${created.length}건을 만들었습니다.` : '이미 모든 직원에게 계약서가 있습니다.');
        onChange();
      } catch (error) {
        toast((error && error.message) || '초안을 만들지 못했습니다.', { tone: 'error' });
      } finally {
        setBusy(all, false);
      }
      return true;
    }
    const contract = event.target.closest('[data-staff-docs-contract]');
    if (contract) {
      return { openContract: contract.dataset.staffDocsContract };
    }
    return false;
  }

  return { state, handleEvent, chipsOf, showDocs };
}
