/**
 * views/my-docs.js — 직원 「내 서류함」 (v2.31.0)
 *
 *  홈 화면의 [내 서류함] 카드 하나에서 직원이 자기 것을 모두 확인합니다.
 *   ① 사업자등록증 · 신분증 · 통장 사본 — 등록/미등록, 등록일, 등록·교체·보기·삭제 (본인만)
 *   ② 내 도급계약서 — 계약 상태(작성 중 · 서명 대기 · 체결 완료)와 내용 바로 열기
 *   ③ 정산 방식 — 프리랜서 3.3% / 사업자, 사업자 전환 기한(D-day)
 *
 *  · 서버(RLS)가 본인 것만 돌려주고, 파일은 5분 만료 서명 URL 로만 엽니다.
 *  · 대표(대표 계정)는 이 화면을 쓰지 않고 관리자 폴더의 [직원 서류]에서 전체를 봅니다.
 */

import { esc, toast, confirmDialog, setBusy, fmtDateLong, openLightbox } from '../ui.js';
import { store, STAFF_STATUS, SETTLEMENT_TYPES, settlementOf } from '../store.js';
import { STAFF_TYPES } from '../seed.js';
import {
  DOC_TYPES,
  DOC_LABEL,
  DOCS_MAX_BYTES,
  docsSummary,
  listDocs,
  uploadDoc,
  docUrl,
  removeDoc,
  isImageMime,
} from '../staff-docs.js';
import { openStaffContractSheet } from './quote-contract.js';

const MAX = Math.round(DOCS_MAX_BYTES / 1024 / 1024);

function yesNo(ok, yes, no) {
  return ok ? yes : no;
}

function wonText(value) {
  const amount = Number(value) || 0;
  return amount ? `${amount.toLocaleString('ko-KR')}원` : '미정';
}

function contractAmountText(contract) {
  if (!contract) return '';
  const type = contract.employmentType;
  const amount =
    type === 'daily' ? contract.dailyAmount : type === 'parttime' ? contract.hourlyAmount : contract.monthlyAmount;
  if (!Number(amount)) return '금액 미정';
  const tail = type === 'daily' ? ' /일' : type === 'parttime' ? ' /시간' : ' /월';
  return `${wonText(amount)}${tail}`;
}

function settlementLine(account) {
  const info = settlementOf(account);
  if (info.type === 'business') {
    return `<span class="badge badge--done">사업자 · 부가세 별도</span>`;
  }
  const left = info.daysLeft;
  const dday =
    left === null ? '' : left >= 0 ? `D-${left}` : `기한 ${Math.abs(left)}일 지남`;
  return `<span class="badge badge--wait">프리랜서 3.3%</span>${
    dday ? ` <span class="mini-chip ${info.overdue ? 'mini-chip--warn' : ''}">사업자 전환 ${esc(dday)}</span>` : ''
  }`;
}

/** 홈 카드 — 로그인한 직원에게만 보입니다. */
export function myDocsCardTemplate({ session, docs = [], contracts = [], loading = false }) {
  if (!session || session.role !== 'leader') return '';
  const summary = docsSummary(docs);
  const contract = (contracts || [])[0] || null;
  const status = contract ? STAFF_STATUS[contract.status] || STAFF_STATUS.draft : null;
  const account = session.account || {};
  const info = settlementOf(account);
  return `
    <section class="panel my-docs-home" data-my-docs-card>
      <div class="section-head">
        <h2>🗂 내 서류함</h2>
        <p>${loading ? '불러오는 중…' : `${summary.registered}/${summary.total} 등록`}</p>
      </div>
      <div class="my-docs-home__rows">
        <div class="my-docs-home__row">
          <strong>서류 3종</strong>
          <span>${DOC_TYPES.map((row) => {
            const hit = summary.byType[row.key];
            return `<span class="mini-chip ${hit ? 'mini-chip--ok' : ''}">${esc(row.label)} ${hit ? '✓' : '—'}</span>`;
          }).join(' ')}</span>
        </div>
        <div class="my-docs-home__row">
          <strong>내 계약서</strong>
          <span>${contract ? `${esc(contract.no)} · <span class="badge ${status.badge}">${esc(status.label)}</span> · ${esc(contractAmountText(contract))}` : '아직 없습니다'}</span>
        </div>
        <div class="my-docs-home__row">
          <strong>정산 방식</strong>
          <span>${settlementLine(account)}</span>
        </div>
      </div>
      ${info.needsConversion ? `<p class="hint my-docs-home__warn">사업자 전환 기한이 ${info.overdue ? '지났습니다' : '가까워졌습니다'} (${esc(info.dueDate)}까지). 사업자등록증을 올리면 대표가 확인 후 사업자 계약으로 바꿉니다.</p>` : ''}
      <div class="btn-row">
        <button class="btn btn--primary btn--sm" type="button" data-my-docs-open>내 서류함 열기</button>
      </div>
      <p class="hint">본인 확인·계약 서류 보관용이며, <strong>대표 외에는 열람할 수 없습니다</strong>. 파일은 비공개 저장소에 보관되고 주소는 5분만 열립니다.</p>
    </section>`;
}

function docRowTemplate(input, doc) {
  const row = input || null;
  const isImage = row ? isImageMime(row.mime, row.fileName) : false;
  const when = row && row.uploadedAt ? fmtDateLong(String(row.uploadedAt).slice(0, 10)) : '';
  return `
    <div class="my-doc-file" data-doc-row="${esc(doc.key)}">
      <div class="my-doc-file__head">
        <strong>${esc(doc.label)}</strong>
        <span class="badge ${row ? 'badge--done' : 'badge--wait'}">${row ? '등록됨' : '미등록'}</span>
      </div>
      <p class="tiny muted">${esc(doc.hint)}</p>
      ${row
        ? `<div class="my-doc-file__meta">
             <span>${esc(row.fileName || (isImage ? '이미지' : 'PDF'))}${row.size ? ` · ${Math.max(1, Math.round(row.size / 1024))}KB` : ''}</span>
             <span>${when ? `${esc(when)} 등록` : '등록됨'}</span>
           </div>`
        : `<p class="tiny muted">${esc(doc.empty)}</p>`}
      <div class="my-doc-file__actions">
        <button class="btn ${row ? 'btn--quiet' : 'btn--primary'} btn--sm" type="button" data-doc-pick="${esc(doc.key)}">
          ${row ? '교체' : '등록'}
        </button>
        <input type="file" accept="image/*,application/pdf" hidden data-doc-input="${esc(doc.key)}">
        ${row ? `<button class="btn btn--sm btn--ghost" type="button" data-doc-view="${esc(doc.key)}">보기</button>` : ''}
        ${row ? `<button class="btn btn--sm btn--danger" type="button" data-doc-remove="${esc(doc.key)}">삭제</button>` : ''}
      </div>
    </div>`;
}

function ownContractSection(contracts = []) {
  const rows = contracts || [];
  return `
    <section class="panel my-docs-contract" data-my-docs-contract>
      <div class="section-head">
        <h2>내 도급계약서</h2>
        <p>${rows.length ? `${rows.length}건` : '아직 없음'}</p>
      </div>
      ${
        rows.length
          ? rows
              .map((contract) => {
                const meta = STAFF_TYPES[contract.employmentType] || STAFF_TYPES.freelancer;
                const status = STAFF_STATUS[contract.status] || STAFF_STATUS.draft;
                const settle = SETTLEMENT_TYPES[contract.settlementType] || null;
                return `
            <div class="my-doc-row" data-my-contract="${esc(contract.id)}">
              <div class="my-doc-row__who">
                <strong>${esc(meta.label)}</strong>
                <span>${esc(contract.no)} · ${esc(contract.startDate || '시작일 미정')} ~ ${esc(contract.endDate || '기간 미정')}</span>
                <span class="tiny muted">${esc(contractAmountText(contract))}${settle ? ` · ${esc(settle.label)}` : ''}${contract.settlementDay ? ` · 매월 ${esc(contract.settlementDay)}일 지급` : ''}</span>
              </div>
              <div class="my-doc-row__right">
                <span class="badge ${status.badge}">${esc(status.label)}</span>
                <button class="btn btn--sm btn--ghost" type="button" data-my-contract-open="${esc(contract.id)}">계약 내용 보기</button>
              </div>
            </div>`;
              })
              .join('')
          : '<div class="empty"><strong>아직 계약서가 없습니다</strong><span>대표가 계약서를 보내면 이곳에서 바로 확인하고 서명할 수 있습니다.</span></div>'
      }
      <p class="hint">계약 내용은 이 화면에서 바로 열립니다. 서명 전이면 [계약 내용 보기]에서 확인·서명합니다.</p>
    </section>`;
}

/** 서류함 전체 화면 — 홈 안에서 그립니다. */
export function myDocsScreenTemplate({ session, docs = [], contracts = [], state = {}, loading = false }) {
  const account = (session && session.account) || {};
  const info = settlementOf(account);
  const summary = docsSummary(docs);
  const busy = state.busy || '';
  const error = state.error || '';
  return `
    <section class="panel my-docs-screen" data-my-docs-screen>
      <div class="my-docs-screen__head">
        <button class="btn btn--quiet btn--sm" type="button" data-my-docs-close>← 홈</button>
        <div>
          <h2>내 서류함</h2>
          <p class="tiny muted">${esc(session.name)} ${esc(session.title || '')} · ${summary.registered}/${summary.total} 등록</p>
        </div>
      </div>
      <p class="my-docs-notice">
        🔒 본인 확인·계약 서류 보관용이며 <strong>대표 외에는 열람할 수 없습니다</strong>.
        주민등록번호 같은 값은 받지 않고, 이미지 파일만 비공개 저장소에 보관합니다.
        파일 주소는 열 때마다 5분만 유효합니다.
      </p>
      ${error ? `<p class="pin-error">${esc(error)}</p>` : ''}
      ${loading ? '<p class="tiny muted">불러오는 중…</p>' : ''}
      <div class="my-doc-files">
        ${DOC_TYPES.map((doc) => docRowTemplate(state.byType ? state.byType[doc.key] : summary.byType[doc.key], doc)).join('')}
      </div>
      ${busy ? `<p class="tiny muted">${esc(busy)}</p>` : ''}
      <p class="hint">이미지(JPG · PNG) 또는 PDF 한 개 ${MAX}MB까지 올릴 수 있습니다. 교체하면 이전 파일은 지워집니다.</p>
    </section>

    <section class="panel my-docs-settle" data-my-docs-settle>
      <div class="section-head">
        <h2>정산 방식</h2>
        <p>${info.type === 'business' ? '사업자 계약' : '프리랜서 3.3%'}</p>
      </div>
      <dl class="kv kv--left">
        <dt>현재</dt><dd>${settlementLine(account)}</dd>
        <dt>시작일</dt><dd>${esc(info.startDate || '미정')}</dd>
        ${info.type === 'freelance' ? `<dt>사업자 전환 기한</dt><dd>${esc(info.dueDate || '미정')}${info.daysLeft !== null ? ` · ${info.overdue ? `${Math.abs(info.daysLeft)}일 지남` : `${info.daysLeft}일 남음`}` : ''}</dd>` : `<dt>사업자등록</dt><dd>${esc(info.business.companyName || '')} ${esc(info.business.bizNumber ? `(${info.business.bizNumber})` : '')}</dd>`}
      </dl>
      <p class="hint">${esc(info.note)} ${info.type === 'freelance' ? '3개월 안에 사업자등록증을 올리고 대표에게 알려 주세요.' : '부가세 별도로 정산됩니다.'}</p>
    </section>

    ${ownContractSection(contracts)}
  `;
}

/**
 * 서류함 상태·동작 묶음. home.js 가 render 마다 load() 로 채우고 클릭을 넘깁니다.
 */
export function createMyDocs({ onChange = () => {} } = {}) {
  const state = { open: false, loading: false, busy: '', error: '', docs: [], contracts: [], byType: {}, accountId: '' };

  /** 다른 계정으로 바뀌면 서류함을 닫고 이전 사람의 자료를 지웁니다. */
  function syncSession(session) {
    const id = (session && session.accountId) || '';
    if (state.accountId === id) return;
    state.accountId = id;
    state.open = false;
    state.docs = [];
    state.contracts = [];
    state.byType = {};
    state.busy = '';
    state.error = '';
  }

  async function load(session) {
    if (!session || session.role !== 'leader') return;
    state.loading = true;
    try {
      const [docs, contracts] = await Promise.all([
        listDocs(session.accountId).catch(() => []),
        store.listStaffContracts({ accountId: session.accountId }, { actor: session }).catch(() => []),
      ]);
      state.docs = docs;
      state.contracts = contracts;
      state.byType = docsSummary(docs).byType;
      state.error = '';
    } catch (error) {
      state.error = error && error.message ? error.message : '서류함을 불러오지 못했습니다.';
    } finally {
      state.loading = false;
    }
  }

  function byType(key) {
    return state.docs.find((row) => row.docType === key) || null;
  }

  async function preview(key) {
    const row = byType(key);
    if (!row) return;
    const url = await docUrl(row.path, 300);
    if (!url) {
      toast('파일 주소를 열지 못했습니다. 잠시 뒤 다시 시도해 주세요.', { tone: 'error' });
      return;
    }
    if (isImageMime(row.mime, row.fileName)) {
      openLightbox([{ url, caption: `${DOC_LABEL[key] || '서류'} · ${row.fileName || ''}` }], 0);
    } else {
      window.open(url, '_blank', 'noopener');
      toast('PDF 는 새 창에서 열립니다(5분 유효).');
    }
  }

  async function upload(key, files, session) {
    const file = Array.from(files || [])[0];
    if (!file || !session) return;
    state.busy = `${DOC_LABEL[key] || '서류'} 올리는 중…`;
    state.error = '';
    onChange();
    try {
      // 이미지가 크면 Storage 업로드 전에 한 번 줄입니다(가로 2000px · JPEG).
      let blob = file;
      const isPdf = String(file.type || '').includes('pdf') || /\.pdf$/i.test(file.name || '');
      if (!isPdf && file.size > 1.2 * 1024 * 1024) {
        try {
          blob = await shrinkImage(file);
        } catch (error) {
          blob = file;
        }
      }
      const saved = await uploadDoc({
        accountId: session.accountId,
        docType: key,
        blob,
        fileName: file.name || `${key}.jpg`,
        mime: blob.type || file.type,
      });
      if (!saved) throw new Error('서버에 저장하지 못했습니다. 다시 시도해 주세요.');
      // 저장 직후 서버에서 다시 읽어 실제로 남았는지 확인합니다.
      const again = await listDocs(session.accountId);
      const hit = again.find((row) => row.docType === key);
      if (!hit) throw new Error('서버에서 서류를 확인하지 못했습니다. 다시 시도해 주세요.');
      state.docs = again;
      state.byType = docsSummary(again).byType;
      toast(`${DOC_LABEL[key]}을(를) 등록했습니다. 대표만 확인할 수 있습니다.`, { duration: 6000 });
    } catch (error) {
      state.error = (error && error.message) || '서류를 올리지 못했습니다.';
      toast(state.error, { tone: 'error', duration: 7000 });
    } finally {
      state.busy = '';
      onChange();
    }
  }

  async function remove(key, session) {
    const row = byType(key);
    if (!row) return;
    const ok = await confirmDialog({
      title: `${DOC_LABEL[key]}을(를) 삭제할까요?`,
      message: '이 서류 보관함에서 지웁니다. 대표 화면에서도 보이지 않습니다.\n다시 올리면 새 파일로 등록됩니다.',
      confirmLabel: '삭제',
      tone: 'danger',
    });
    if (!ok) return;
    state.busy = '지우는 중…';
    onChange();
    try {
      await removeDoc(row);
      const again = await listDocs(session.accountId);
      state.docs = again;
      state.byType = docsSummary(again).byType;
      toast(`${DOC_LABEL[key]}을(를) 삭제했습니다.`);
    } catch (error) {
      state.error = (error && error.message) || '서류를 삭제하지 못했습니다.';
      toast(state.error, { tone: 'error' });
    } finally {
      state.busy = '';
      onChange();
    }
  }

  /** 클릭·파일선택 — 처리했으면 true. */
  async function handleEvent(event, session) {
    const open = event.target.closest('[data-my-docs-open]');
    if (open) {
      state.open = true;
      await load(session);
      onChange();
      return true;
    }
    if (event.target.closest('[data-my-docs-close]')) {
      state.open = false;
      onChange();
      return true;
    }
    const pick = event.target.closest('[data-doc-pick]');
    if (pick) {
      const key = pick.dataset.docPick;
      const input = document.querySelector(`[data-doc-input="${key}"]`);
      if (input) input.click();
      return true;
    }
    const view = event.target.closest('[data-doc-view]');
    if (view) {
      await preview(view.dataset.docView);
      return true;
    }
    const del = event.target.closest('[data-doc-remove]');
    if (del) {
      await remove(del.dataset.docRemove, session);
      return true;
    }
    const contractOpen = event.target.closest('[data-my-contract-open]');
    if (contractOpen) {
      await openStaffContractSheet(contractOpen.dataset.myContractOpen, { role: 'staff', onChanged: () => load(session).then(onChange) });
      return true;
    }
    return false;
  }

  /** 파일 선택(input change) — 처리했으면 true. */
  async function handleChange(event, session) {
    const input = event.target.closest('[data-doc-input]');
    if (!input) return false;
    // 파일 객체를 먼저 잡아 둡니다(입력 값을 비우면 FileList 가 비어 버립니다).
    const file = input.files && input.files[0] ? input.files[0] : null;
    const key = input.dataset.docInput;
    input.value = '';
    if (file) await upload(key, [file], session);
    return true;
  }

  return { state, load, byType, handleEvent, handleChange, preview, syncSession };
}

/** 큰 사진을 올리기 전에 한 번 줄입니다 — 실패하면 원본을 씁니다. */
async function shrinkImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('사진을 열지 못했습니다.'));
      img.src = url;
    });
    const scale = Math.min(1, 2000 / Math.max(image.naturalWidth || 1, image.naturalHeight || 1));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round((image.naturalWidth || 1) * scale);
    canvas.height = Math.round((image.naturalHeight || 1) * scale);
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob((out) => resolve(out), 'image/jpeg', 0.86));
    return blob && blob.size && blob.size < file.size ? blob : file;
  } finally {
    URL.revokeObjectURL(url);
  }
}
