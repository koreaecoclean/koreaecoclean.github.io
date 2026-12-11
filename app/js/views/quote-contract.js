/**
 * views/quote-contract.js — 견적서 · 표준 도급 계약서 · 직원 계약서 시트.
 *
 * 대표(관리)와 고객 · 직원이 같은 서식을 봅니다. 한 화면 오버레이에서 열리고,
 * @media print 로 서식 본문만 A4로 인쇄/PDF 저장됩니다.
 */

import {
  $,
  esc,
  toast,
  fmtDateDot,
  fmtKoreanAmount,
  fmtNumber,
  fmtWon,
  copyText,
  confirmDialog,
} from '../ui.js';
import { store, QUOTE_STATUS, AGREEMENT_STATUS, isAgreementClosed, verifyAgreementHash } from '../store.js';
import { getSession } from '../auth.js';
import { pushOverlay, overlayClosed } from '../history.js';
import { CATEGORY_META, STAFF_TYPES, SUPPLIER, PAYMENT_ACCOUNT, categoryMetaOf } from '../seed.js';
import { companySealImg } from '../seal.js';
import { inviteUrl, quoteInviteMessage } from '../invite.js';
import {
  CONTRACT_TITLE,
  CONTRACT_SUBTITLE,
  CONTRACT_INTRO,
  CONTRACT_FOOTER,
  CONTRACT_CLAUSES,
} from '../contract-text.js';
import { DOC_KINDS, BANKS, readContractDoc, confirmExtractedValues, isEmailValid, digitsOf } from '../contract-fill.js';
import { buildContractPdf, contractPdfName, openOrDownloadPdf, downloadPdf } from '../contract-pdf.js';
import { sendContractPdfEmail, contractMailMessage, mailResultPatch, mailStatusText, mailEndpointConfigured } from '../contract-mail.js';
import { uploadDoc } from '../staff-docs.js';

/* ------------------------------------------------------------------ */
/* modal shell                                                         */
/* ------------------------------------------------------------------ */

let modal = null;
let active = null;

function ensureModal() {
  if (modal) return modal;
  modal = document.createElement('div');
  modal.className = 'sheet-modal';
  modal.id = 'sheet-modal';
  modal.hidden = true;
  modal.innerHTML = `
    <div class="sheet-modal__bar">
      <button class="btn btn--sm btn--quiet" type="button" data-sheet="close">닫기</button>
      <strong data-sheet-title>서식</strong>
      <button class="btn btn--sm btn--ghost" type="button" data-sheet="print">인쇄 / PDF</button>
    </div>
    <div class="sheet-modal__body" data-sheet-body></div>
  `;
  modal.addEventListener('click', (event) => {
    const action = event.target.closest('[data-sheet]')?.dataset.sheet;
    if (action === 'close') closeSheet();
    if (action === 'print') printCurrentDoc();
    // v2.34.0 — 서류 사진 고르기 버튼 → 숨은 파일 선택창 열기
    const pick = event.target.closest('[data-doc-pick]');
    if (pick) {
      const input = modal.querySelector(`[data-doc-file="${pick.dataset.docPick}"]`);
      if (input) input.click();
      return;
    }
    const docAction = event.target.closest('[data-doc-action]')?.dataset.docAction;
    if (docAction && active && typeof active.onAction === 'function') {
      // v2.30.3 — 저장이 실패하거나 예외가 나도 버튼이 죽은 것처럼 보이지 않게 알립니다.
      //  (예전에는 sign-staff 안에서 던진 오류가 화면에 아무 표시도 남기지 않았습니다.)
      const report = (error) => {
        console.warn('[contract] 처리 실패', docAction, error);
        toast((error && error.message) || '처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요.', { tone: 'error', duration: 6000 });
      };
      try {
        const out = active.onAction(docAction, event);
        if (out && typeof out.catch === 'function') out.catch(report);
      } catch (error) {
        report(error);
      }
    }
  });
  document.body.appendChild(modal);
  // v2.34.0 — 서류 사진을 고르면 그 종류로 읽습니다.
  modal.addEventListener('change', (event) => {
    const input = event.target.closest('[data-doc-file]');
    if (!input || !input.files || !input.files[0]) return;
    const kind = input.dataset.docFile;
    const file = input.files[0];
    input.value = '';
    if (active && typeof active.onFile === 'function') {
      Promise.resolve(active.onFile(file, kind)).catch((error) => {
        toast((error && error.message) || '서류를 읽지 못했습니다.', { tone: 'error', duration: 7000 });
      });
    }
  });
  return modal;
}

export function closeSheet() {
  if (!modal) return;
  const wasOpen = !modal.hidden;
  modal.hidden = true;
  document.body.classList.remove('sheet-open');
  active = null;
  // v2.18.4 — 서식 시트가 열린 채로 뒤로가기를 누르면 앱이 아니라 시트만 닫힙니다.
  if (wasOpen) overlayClosed('sheet');
}

/**
 * 다른 화면이 같은 서식 시트를 열 수 있는 통로 (청소장비 · 봉투 영수증 등).
 * `actions` 는 시트 아래에 붙고, data-sheet="print"/"close" 는 이 모달이 직접 처리합니다.
 */
export function openDocumentSheet({ title, html, actions = '', onAction = null }) {
  active = { onAction };
  renderSheet({ title, html, actions });
}

/**
 * v2.34.0 — “인쇄 / PDF”는 계약서일 때 간인이 찍힌 PDF로 만듭니다.
 *  · 장과 장 사이에 회사 직인 · 서명이 반씩 걸쳐 찍힙니다.
 *  · PDF 도구를 불러오지 못하면 브라우저 인쇄로 넘어갑니다.
 */
async function printCurrentDoc() {
  const doc = modal && modal.querySelector('article.doc');
  if (!doc) {
    window.print();
    return;
  }
  const signatureImg = doc.querySelector('img.sign-pad__image');
  const signature = (signatureImg && signatureImg.src) || '';
  const title = (modal.querySelector('[data-sheet-title]') || {}).textContent || '계약서';
  try {
    toast('계약서 PDF를 만드는 중입니다…', { duration: 3000 });
    const pdf = await buildContractPdf({ element: doc, title, signature });
    openOrDownloadPdf(pdf.blob, `${String(title).replace(/[\\/:*?"<>|]/g, '-')}.pdf`);
    toast(`PDF ${pdf.pageCount}장을 만들었습니다. 장 경계마다 직인 · 서명 간인이 찍혔습니다.`, { duration: 7000 });
  } catch (error) {
    window.print();
  }
}

function renderSheet({ title, html, actions = '', afterMount = null }) {
  const box = ensureModal();
  const wasOpen = !box.hidden;
  box.hidden = false;
  document.body.classList.add('sheet-open');
  if (!wasOpen) pushOverlay('sheet', closeSheet);
  $('[data-sheet-title]', box).textContent = title;
  $('[data-sheet-body]', box).innerHTML = `${html}${
    actions ? `<div class="sheet-actions">${actions}</div>` : ''
  }`;
  $('[data-sheet-body]', box).scrollTop = 0;
  if (typeof afterMount === 'function') afterMount($('[data-sheet-body]', box));
}

function actionButton(label, action, { tone = 'primary', extra = '' } = {}) {
  return `<button class="btn btn--${tone}" type="button" data-doc-action="${esc(action)}" ${extra}>${esc(label)}</button>`;
}

async function photoUrls(photos) {
  const out = [];
  for (const photo of photos || []) {
    const url = await store.photoFullUrl(photo);
    if (url) out.push({ url, caption: photo.caption || '' });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* signature pad — 전용 서명 창 (S펜 · 스타일러스 · 손가락 · 마우스)     */
/* ------------------------------------------------------------------ */

let signModal = null;
let signSession = null;

/**
 * 캔버스 필기판 (v2.30.2).
 *
 * - PointerEvent(setPointerCapture)로 S펜 · 손가락 · 마우스를 모두 받고, PointerEvent 가 없는
 *   브라우저는 터치 이벤트로 대신 그립니다.
 * - 서명하는 동안 화면이 밀리지 않도록 touchstart · touchmove 를 passive:false 로 막고,
 *   CSS 에도 touch-action:none · overscroll-behavior:contain 을 함께 걸었습니다.
 * - 획을 점 목록으로 남겨 두기 때문에 주소창이 접히거나 키보드가 닫혀 캔버스 높이가 바뀌어도
 *   서명이 지워지지 않고 새 크기에 맞춰 다시 그려집니다(예전에는 resize 때마다 지워졌습니다).
 * - 캔버스 좌표는 획을 시작할 때 잰 getBoundingClientRect() 기준이라 스크롤·확대와 무관합니다.
 */
function createSignaturePad(canvas) {
  const ctx = canvas.getContext('2d');
  const MAX_DPR = 3;
  const INK = '#111c15';
  const strokes = []; // 마친 획 — { w · h(그릴 때 캔버스 크기), points: [{ x, y, width }] }
  let current = null; // 긋고 있는 획
  let cssW = 300;
  let cssH = 200;
  let dpr = 1;
  let box = null; // 이번 획의 기준 사각형(획 시작 때 한 번만 잽니다)
  let drawing = false;
  let frame = 0;

  const penWidth = (pressure, pointerType) => {
    if (pointerType === 'pen') {
      const value = Number(pressure) > 0 ? Number(pressure) : 0.5;
      return 1.7 + value * 2.6;
    }
    return 2.8;
  };

  const pointAt = (clientX, clientY) => {
    const rect = box || canvas.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  };

  const paintDot = (point) => {
    ctx.lineWidth = point.width;
    ctx.beginPath();
    ctx.moveTo(point.x, point.y);
    ctx.lineTo(point.x + 0.1, point.y + 0.1);
    ctx.stroke();
  };

  const paintSegment = (from, to) => {
    ctx.lineWidth = to.width;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
  };

  const paintStroke = (stroke) => {
    const points = stroke.points;
    if (!points.length) return;
    const scale = Math.min(cssW / (stroke.w || cssW), cssH / (stroke.h || cssH)) || 1;
    if (points.length === 1) {
      paintDot({ x: points[0].x * scale, y: points[0].y * scale, width: Math.max(1, points[0].width * scale) });
      return;
    }
    for (let index = 1; index < points.length; index += 1) {
      const from = points[index - 1];
      const to = points[index];
      paintSegment(
        { x: from.x * scale, y: from.y * scale },
        { x: to.x * scale, y: to.y * scale, width: Math.max(1, to.width * scale) },
      );
    }
  };

  const redraw = () => {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = INK;
    strokes.forEach(paintStroke);
    if (current) paintStroke(current);
  };

  /** 지금 화면 크기 × devicePixelRatio 로 비트맵을 다시 맞춥니다 — 그린 획은 그대로 살립니다. */
  const fit = () => {
    if (drawing) finishStroke();
    const rect = canvas.getBoundingClientRect();
    const width = Math.round(rect.width || 0);
    const height = Math.round(rect.height || 0);
    if (!width || !height) return; // 아직 화면에 없는 상태
    cssW = width;
    cssH = height;
    dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    redraw();
  };

  /** resize · 키보드 · 주소창 변화가 잇따라 와도 한 프레임에 한 번만 맞춥니다. */
  const scheduleFit = () => {
    if (frame) return;
    const run = () => {
      frame = 0;
      fit();
    };
    frame = window.requestAnimationFrame ? window.requestAnimationFrame(run) : window.setTimeout(run, 16);
  };

  function beginStroke(clientX, clientY, pressure, pointerType) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    // 화면 크기가 바뀐 직후(resize 이벤트가 아직 오지 않은 순간)여도 좌표·비트맵이 어긋나지 않게 맞춥니다.
    if (Math.round(rect.width) !== cssW || Math.round(rect.height) !== cssH) {
      fit();
      return beginStroke(clientX, clientY, pressure, pointerType);
    }
    box = rect;
    drawing = true;
    current = { w: cssW, h: cssH, points: [] };
    const point = { ...pointAt(clientX, clientY), width: penWidth(pressure, pointerType) };
    current.points.push(point);
    paintDot(point);
    return true;
  }

  function extendStroke(clientX, clientY, pressure, pointerType) {
    if (!drawing || !current) return;
    const point = { ...pointAt(clientX, clientY), width: penWidth(pressure, pointerType) };
    const last = current.points[current.points.length - 1];
    if (last && Math.abs(point.x - last.x) < 0.4 && Math.abs(point.y - last.y) < 0.4) return;
    if (last) paintSegment(last, point);
    current.points.push(point);
  }

  function finishStroke() {
    if (!drawing) return;
    drawing = false;
    box = null;
    if (current && current.points.length) strokes.push(current);
    current = null;
  }

  if (window.PointerEvent) {
    canvas.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.preventDefault();
      try {
        canvas.setPointerCapture?.(event.pointerId);
      } catch (error) {
        /* 캡처를 못 해도 그리기는 계속합니다. */
      }
      beginStroke(event.clientX, event.clientY, event.pressure, event.pointerType);
    });

    canvas.addEventListener('pointermove', (event) => {
      if (!drawing) return;
      event.preventDefault();
      extendStroke(event.clientX, event.clientY, event.pressure, event.pointerType);
    });

    /* pointerleave 로는 획을 끝내지 않습니다 — 손가락이 가장자리를 조금 벗어나도 이어서 그립니다. */
    const stop = (event) => {
      if (!drawing) return;
      finishStroke();
      try {
        if (event && event.pointerId !== undefined && canvas.hasPointerCapture?.(event.pointerId)) {
          canvas.releasePointerCapture(event.pointerId);
        }
      } catch (error) {
        /* 무시 */
      }
    };
    canvas.addEventListener('pointerup', stop);
    canvas.addEventListener('pointercancel', stop);
    canvas.addEventListener('lostpointercapture', stop);
  } else {
    /* PointerEvent 가 없는 브라우저 — 터치로 그립니다. */
    const firstTouch = (event) => event.touches[0] || event.changedTouches[0];
    canvas.addEventListener(
      'touchstart',
      (event) => {
        event.preventDefault();
        const touch = firstTouch(event);
        if (touch) beginStroke(touch.clientX, touch.clientY, 0, 'touch');
      },
      { passive: false },
    );
    canvas.addEventListener(
      'touchmove',
      (event) => {
        event.preventDefault();
        const touch = firstTouch(event);
        if (touch) extendStroke(touch.clientX, touch.clientY, 0, 'touch');
      },
      { passive: false },
    );
    const end = (event) => {
      event.preventDefault();
      finishStroke();
    };
    canvas.addEventListener('touchend', end, { passive: false });
    canvas.addEventListener('touchcancel', end, { passive: false });
  }

  /* 스크롤 · 당겨서 새로고침 · 두 손가락 확대를 막습니다(PointerEvent 유무와 상관없이). */
  const blockTouch = (event) => {
    if (event.cancelable) event.preventDefault();
  };
  canvas.addEventListener('touchstart', blockTouch, { passive: false });
  canvas.addEventListener('touchmove', blockTouch, { passive: false });

  window.addEventListener('resize', scheduleFit);
  window.addEventListener('orientationchange', scheduleFit);
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', scheduleFit);
    window.visualViewport.addEventListener('scroll', scheduleFit);
  }

  return {
    fit,
    scheduleFit,
    clear() {
      strokes.length = 0;
      current = null;
      drawing = false;
      box = null;
      redraw();
    },
    isEmpty() {
      return strokes.length === 0 && !current;
    },
    toDataURL() {
      return strokes.length ? canvas.toDataURL('image/png') : '';
    },
  };
}

function ensureSignModal() {
  if (signModal) return signModal;
  signModal = document.createElement('div');
  signModal.className = 'sign-modal';
  signModal.id = 'sign-modal';
  signModal.hidden = true;
  signModal.innerHTML = `
    <div class="sign-modal__bar">
      <button class="btn btn--sm btn--quiet" type="button" data-sign="cancel">취소</button>
      <strong>전자서명</strong>
      <button class="btn btn--sm btn--ghost" type="button" data-sign="apply">서명 적용</button>
    </div>
    <div class="sign-modal__body">
      <p class="sign-modal__hint"><span data-sign-label>전자서명</span> — S펜·스타일러스, 손가락, 마우스로 서명해 주세요.</p>
      <div class="sign-modal__field">
        <span class="sign-modal__guide" aria-hidden="true">서 명</span>
        <canvas id="sign-modal-canvas" aria-label="전자서명 패드"></canvas>
        <span class="sign-modal__line" aria-hidden="true"></span>
      </div>
      <div class="sign-modal__actions">
        <button class="btn btn--quiet" type="button" data-sign="clear">지우기</button>
        <button class="btn btn--primary" type="button" data-sign="apply">서명 적용</button>
      </div>
    </div>`;
  signModal.addEventListener('click', (event) => {
    const action = event.target.closest('[data-sign]')?.dataset.sign;
    if (action) onSignAction(action);
  });
  document.body.appendChild(signModal);
  return signModal;
}

function openSignModal(holder) {
  const box = ensureSignModal();
  // v2.30.2 — 이름·상호를 입력하다 연 서명 창이 키보드에 가리지 않도록 키보드부터 닫습니다.
  if (document.activeElement && typeof document.activeElement.blur === 'function') {
    document.activeElement.blur();
  }
  box.hidden = false;
  document.body.classList.add('sign-open');
  // v2.30.2 — 서명하는 동안 문서가 스크롤 · 당겨서 새로고침 되지 않게 한 겹 더 막습니다.
  document.addEventListener('touchmove', blockSignTouch, { passive: false });
  // v2.18.4 — 서명 창이 열린 채로 뒤로가기를 누르면 서명만 취소됩니다.
  pushOverlay('sign', closeSignModal);
  const canvas = $('#sign-modal-canvas', box);
  // 서명 창은 앱에 하나뿐이라 필기판도 한 번만 만들어 재사용합니다(열 때마다 이벤트가 쌓이지 않게).
  if (!canvas.__signPad) canvas.__signPad = createSignaturePad(canvas);
  const pad = canvas.__signPad;
  pad.clear();
  pad.fit();
  pad.scheduleFit(); // 화면이 자리를 잡은 다음 한 번 더 맞춥니다.
  signSession = { holder, pad };
  const label = $('[data-sign-label]', box);
  if (label) label.textContent = holder.dataset.signLabel || '전자서명';
  canvas.focus?.();
}

/* 서명 창이 열려 있는 동안의 문서 터치 이동 — 스크롤 · 당겨서 새로고침 · 확대를 막습니다. */
function blockSignTouch(event) {
  if (!signModal || signModal.hidden) return;
  if (event.cancelable) event.preventDefault();
}

function closeSignModal() {
  if (!signModal) return;
  if (signPickerResolve) {
    // 뒤로가기 · 바깥 닫기로 창이 닫히면 취소로 봅니다.
    const done = signPickerResolve;
    signPickerResolve = null;
    done('');
  }
  const wasOpen = !signModal.hidden;
  signModal.hidden = true;
  document.body.classList.remove('sign-open');
  document.removeEventListener('touchmove', blockSignTouch, { passive: false });
  signSession = null;
  if (wasOpen) overlayClosed('sign');
}

function updateSignaturePreview(holder) {
  const field = holder.pad;
  const image = $('[data-sign-preview]', holder);
  const empty = $('[data-sign-empty]', holder);
  const state = $('[data-sign-state]', holder);
  const value = field ? field.toDataURL() : '';
  if (image) {
    image.hidden = !value;
    if (value) image.src = value;
    else image.removeAttribute('src');
  }
  if (empty) empty.hidden = !!value;
  if (state) state.textContent = value ? '서명 완료' : '미서명';
  holder.dataset.signed = value ? 'true' : 'false';
}

/** v2.30.3 — 방금 체결한 계약이 서버에도 남았는지 화면에 적어 두기 위한 기억. */
let lastSignSave = null;

/**
 * v2.30.3 — 체결을 “완료”라고 적기 전에 서버에 실제로 남았는지 확인합니다.
 *
 * 앱은 저장을 기기에 먼저 하고 서버로는 대기열로 따라 보냅니다(5초 주기). 그래서 확인 없이
 * 완료라고 말하면, 서버가 권한(403)으로 거절했거나 로그인이 끊겨 아무것도 저장되지 않았어도
 * 화면은 “서명이 완료되었습니다”라고 말하게 됩니다. 사용자가 겪은 ‘됐다고 하는데 확인해 보면
 * 안 돼 있다’가 이 자리입니다. 이제는 ① 대기열을 바로 서버로 보내고 ② 그 계약서를 서버에서
 * 다시 읽어 status 가 signed 인지 확인한 뒤에만 완료라고 말합니다.
 *  → { ok: 서버가 받았는가, confirmed: 다시 읽어 확인했는가, message }
 */
async function confirmServerSaved(collection, id, field, expected) {
  let settled = null;
  try {
    settled = typeof store._settleServerWrite === 'function' ? await store._settleServerWrite() : null;
  } catch (error) {
    settled = null;
  }
  if (!settled) return { ok: false, confirmed: false, message: '서버 저장 결과를 알 수 없습니다.', mode: 'unknown' };
  if (settled.mode === 'local') {
    return { ok: true, confirmed: false, message: '이 기기에만 저장하는 모드입니다(서버 미연결).', mode: 'local' };
  }
  if (!settled.ok) {
    return { ok: false, confirmed: false, message: settled.message || '서버에 아직 저장되지 않았습니다.', mode: settled.mode || 'error' };
  }
  let row = null;
  try {
    const remote = store.remote;
    const client = remote && remote.client;
    row = client && typeof client.getItem === 'function' ? await client.getItem(collection, id) : null;
  } catch (error) {
    row = null;
  }
  if (!row) return { ok: true, confirmed: false, message: '서버로 보냈지만 다시 읽어 확인하지는 못했습니다.', mode: 'sent' };
  const value = (row.data || {})[field];
  return value === expected
    ? { ok: true, confirmed: true, message: '서버에 저장된 것을 확인했습니다.', mode: 'confirmed' }
    : { ok: false, confirmed: false, message: '서버에는 아직 예전 값이 남아 있습니다.', mode: 'stale' };
}

/** 방금 체결한 계약서에 붙일 서버 저장 결과 한 줄. */
function saveNoteText(id) {
  if (!lastSignSave || lastSignSave.id !== id) return '';
  const at = String(lastSignSave.at || '').slice(11, 16);
  if (lastSignSave.mode === 'local') return ' · 기기 저장(서버 미연결)';
  if (lastSignSave.confirmed) return ` · 서버 저장 확인${at ? ` ${at}` : ''}`;
  if (lastSignSave.ok) return ' · 서버 저장 확인 못 함(보냄)';
  return ' · 서버 미반영 — 잠시 뒤 다시 로그인하고 새로고침해 주세요';
}

/** v2.32.0 — 다른 화면(청소 보고서 대표 서명)이 같은 서명 창을 쓰도록 열어 둡니다. */
let signPickerResolve = null;

/**
 * 서명 창을 열고 서명 그림(data URL)을 돌려줍니다. 취소하면 ''.
 *  · 화면에 서명 박스가 없어도 됩니다(보고서 발송 단계에서 바로 서명).
 */
export function pickSignature({ label = '전자서명' } = {}) {
  return new Promise((resolve) => {
    const holder = { dataset: { signLabel: label } };
    const field = {
      signature: '',
      isEmpty() {
        return !field.signature;
      },
      toDataURL() {
        return field.signature;
      },
      clear() {
        field.signature = '';
      },
    };
    holder.pad = field;
    if (signPickerResolve) {
      const previous = signPickerResolve;
      signPickerResolve = null;
      previous('');
    }
    signPickerResolve = (value) => resolve(value || '');
    openSignModal(holder);
  });
}

function onSignAction(action) {
  if (!signSession) return;
  const { holder, pad } = signSession;
  if (signPickerResolve) {
    if (action === 'cancel') {
      const done = signPickerResolve;
      signPickerResolve = null;
      closeSignModal();
      done('');
      return;
    }
    if (action === 'clear') {
      pad.clear();
      return;
    }
    if (action === 'apply') {
      if (pad.isEmpty()) {
        toast('먼저 서명을 해 주세요.', { tone: 'error' });
        return;
      }
      const image = pad.toDataURL();
      const done = signPickerResolve;
      signPickerResolve = null;
      closeSignModal();
      done(image);
      return;
    }
    return;
  }
  if (action === 'cancel') {
    closeSignModal();
    return;
  }
  if (action === 'clear') {
    pad.clear();
    return;
  }
  if (action === 'apply') {
    if (pad.isEmpty()) {
      toast('먼저 서명을 해 주세요.', { tone: 'error' });
      return;
    }
    if (holder.pad) holder.pad.signature = pad.toDataURL();
    updateSignaturePreview(holder);
    closeSignModal();
    toast('서명을 넣었습니다. 아래 체결 버튼을 눌러 주세요.');
  }
}

/** 서명 박스(미리보기) — 누르면 전용 서명 창이 열립니다. */
function createSignatureField(holder) {
  const field = {
    signature: '',
    isEmpty() {
      return !field.signature;
    },
    toDataURL() {
      return field.signature;
    },
    clear() {
      field.signature = '';
      updateSignaturePreview(holder);
    },
    open() {
      openSignModal(holder);
    },
  };
  holder.pad = field;
  const box = $('[data-open-signature]', holder);
  if (box) {
    box.addEventListener('click', (event) => {
      event.preventDefault();
      field.open();
    });
  }
  updateSignaturePreview(holder);
  return field;
}

function signatureFieldTemplate(label, hint) {
  return `
    <div class="sign-pad" data-signature-pad data-sign-label="${esc(label)}">
      <div class="sign-pad__head">
        <span>${esc(label)}</span>
        <span class="sign-pad__state" data-sign-state>미서명</span>
      </div>
      <button class="sign-box" type="button" data-open-signature aria-label="${esc(label)} — 서명 창 열기">
        <span class="sign-box__empty" data-sign-empty>✍ 눌러서 서명 — S펜 · 손가락 · 마우스</span>
        <img class="sign-box__image" data-sign-preview alt="${esc(label)} 미리보기" hidden>
      </button>
      <p class="sign-pad__hint">${esc(hint || '서명 박스를 누르면 넓은 서명 창이 열립니다.')}</p>
    </div>`;
}

/**
 * 서명 창 크기가 바뀌면(회전·창 크기 변경) 캔버스를 다시 맞칩니다.
 * 그린 내용은 사라지므로 안내합니다.
 */
if (typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('resize', () => {
    if (!signSession || !signModal || signModal.hidden) return;
    signSession.pad.fit();
  });
}

/* ------------------------------------------------------------------ */
/* 견적서                                                              */
/* ------------------------------------------------------------------ */

function amountLine(amount, vatIncluded) {
  const suffix = vatIncluded ? '부가세 포함' : '부가세 별도';
  return `일금 ${fmtKoreanAmount(amount)}원정 (₩${fmtNumber(amount)}) ${suffix}`;
}

export function quoteSheetHtml(quote, photos = []) {
  const meta = categoryMetaOf(quote, 'clientCategory', 'clientCategoryLabel');
  const status = QUOTE_STATUS[quote.status] || QUOTE_STATUS.draft;
  const period =
    quote.startDate && quote.endDate
      ? `${fmtDateDot(quote.startDate)} ~ ${fmtDateDot(quote.endDate)} (${quote.periodMonths}개월)`
      : `${quote.periodMonths}개월`;
  return `
    <article class="sheet doc" data-doc="quote">
      <header class="doc__head">
        <h1>견 적 서</h1>
        <p class="doc__sub">QUOTATION · ${esc(quote.no || '')}</p>
        <span class="doc__state">${esc(status.label)}</span>
      </header>

      <table class="doc-table doc-table--kv">
        <tr><th>견적번호</th><td>${esc(quote.no || '-')}</td><th>작성일</th><td>${esc(fmtDateDot(String(quote.createdAt || '').slice(0, 10)))}</td></tr>
        <tr><th>유효기간</th><td>${esc(quote.validUntil ? `${fmtDateDot(quote.validUntil)}까지` : '협의')}</td><th>담당</th><td>${esc(SUPPLIER.ceo)}</td></tr>
      </table>

      <div class="doc__parties">
        <section>
          <h2>공급자</h2>
          <dl>
            <dt>상호</dt><dd>${esc(SUPPLIER.nameKo)}</dd>
            <dt>사업자등록번호</dt><dd>${esc(SUPPLIER.bizNumber)}</dd>
            <dt>대표</dt><dd>${esc(SUPPLIER.ceo)}</dd>
            <dt>연락처</dt><dd>${esc(SUPPLIER.phone)}</dd>
            <dt>이메일</dt><dd>${esc(SUPPLIER.email)}</dd>
            <dt>주소</dt><dd>${esc(SUPPLIER.address)}</dd>
          </dl>
        </section>
        <section>
          <h2>고객사</h2>
          <dl>
            <dt>상호</dt><dd><strong>${esc(quote.clientCompany)}</strong></dd>
            <dt>업종</dt><dd>${esc(meta.label || '')}</dd>
            <dt>담당자</dt><dd>${esc(quote.clientContact || '-')}</dd>
            <dt>연락처</dt><dd>${esc(quote.clientPhone || '-')}</dd>
            <dt>대표자</dt><dd>${esc(quote.clientCeo || '-')}</dd>
            <dt>소재지</dt><dd>${esc(quote.clientAddress || '-')}</dd>
            <dt>사업자등록번호</dt><dd>${esc(quote.clientBizNumber || '-')}</dd>
          </dl>
        </section>
      </div>

      <h2 class="doc__h2">청소 범위 · 조건</h2>
      <table class="doc-table">
        <tr><th>청소 주기</th><td>${esc(quote.frequency)}</td></tr>
        <tr><th>기본 청소 범위</th><td class="preserve">${esc(quote.scope || '-')}</td></tr>
        <tr><th>추가 업무 · 공정</th><td class="preserve">${esc(quote.extraScope || '-')}</td></tr>
        <tr><th>면적</th><td>${esc(quote.area || '현장 확인 후 협의')}</td></tr>
        <tr><th>계약기간</th><td>${esc(period)}</td></tr>
      </table>

      <div class="doc__amount">
        <p>월 계약금액</p>
        <strong>${esc(fmtWon(quote.amount))}</strong>
        <em>${quote.vatIncluded ? '부가세 포함' : '부가세 별도'}</em>
        <p class="doc__words">${esc(amountLine(quote.amount, quote.vatIncluded))}</p>
        <p>결제일: 매월 ${esc(quote.billingDay)}일 · 계좌: ${esc(PAYMENT_ACCOUNT.bankName)} ${esc(PAYMENT_ACCOUNT.accountNumber)} (예금주: ${esc(PAYMENT_ACCOUNT.holder)})</p>
      </div>

      ${quotePriceTable(quote)}

      ${
        photos.length
          ? `<h2 class="doc__h2">현장 상태 사진</h2>
             <div class="doc__photos">
               ${photos
                 .map(
                   (photo) => `<figure><img src="${esc(photo.url)}" alt="${esc(photo.caption || '현장 사진')}"><figcaption>${esc(photo.caption || '')}</figcaption></figure>`,
                 )
                 .join('')}
             </div>`
          : ''
      }

      ${
        quote.terms || quote.memo
          ? `<h2 class="doc__h2">특약 · 비고</h2>
             <div class="doc__notes">
               ${quote.terms ? `<p class="preserve">${esc(quote.terms)}</p>` : ''}
               ${quote.memo ? `<p class="preserve muted">${esc(quote.memo)}</p>` : ''}
             </div>`
          : ''
      }

      <footer class="doc__foot">
        <p>${esc(CONTRACT_FOOTER)}</p>
        <p class="doc__sign-line">코리아 에코크린 · 대표 ${esc(SUPPLIER.ceo)} ${companySealImg({ className: 'doc__seal-img doc__seal-img--inline' })}</p>
      </footer>
    </article>`;
}

/**
 * v2.20.0 — 기준가 · 하도급비용할인 · 공급가액 · 부가세 · 합계.
 * 「견적하기」 폼에서 만든 견적(할인 내역이 있는 견적)에만 붙습니다.
 */
function quotePriceTable(quote) {
  const discount = quote.discount || {};
  const hasBreakdown = quote.baseAmount || (discount.amount && discount.amount > 0);
  if (!hasBreakdown) return '';
  const baseAmount = Number(quote.baseAmount || discount.baseAmount) || 0;
  const discountAmount = Number(discount.amount) || 0;
  const supply = Number(quote.supplyAmount || quote.amount) || 0;
  const vat = Number(quote.vatAmount) || Math.round(supply * 0.1);
  const total = Number(quote.totalAmount) || supply + vat;
  return `
    <h2 class="doc__h2">금액 산출 내역</h2>
    <table class="doc-table doc-table--price">
      <tr><th>기준가 (${esc(quote.frequency || '주 1회')} 기준)</th><td class="num">${esc(fmtNumber(baseAmount))}원</td></tr>
      ${
        discount.rate
          ? `<tr><th>하도급비용할인 ${esc(String(discount.rate))}%</th><td class="num">− ${esc(fmtNumber(discountAmount))}원</td></tr>`
          : `<tr><th>할인</th><td class="num">없음</td></tr>`
      }
      <tr><th>공급가액</th><td class="num"><strong>${esc(fmtNumber(supply))}원</strong></td></tr>
      <tr><th>부가세 (10%)</th><td class="num">${esc(fmtNumber(vat))}원</td></tr>
      <tr class="is-total"><th>합계</th><td class="num"><strong>${esc(fmtNumber(total))}원</strong></td></tr>
    </table>`;
}

export async function openQuoteSheet(quoteId, options = {}) {
  // v2.8.2 — 견적서는 대표(최고관리자)와 그 견적의 고객만 열람합니다.
  const viewer = await getSession().catch(() => null);
  if (viewer && viewer.role === 'leader') {
    toast('견적서는 대표(최고관리자)만 볼 수 있습니다.', { tone: 'error' });
    return;
  }
  const quoteActor = viewer && viewer.role === 'customer' ? viewer : null;
  const quote = await store.getQuote(quoteId, { actor: quoteActor }).catch(() => null);
  if (!quote) {
    toast('견적을 찾을 수 없습니다.', { tone: 'error' });
    return;
  }
  const photos = await photoUrls(quote.photos);
  const role = options.role || 'admin';
  const reload = options.onChanged || (() => {});
  const actor = viewer && viewer.role !== 'leader' ? viewer : null;

  active = {
    async onAction(action) {
      if (action === 'send-quote') {
        const ok = await confirmDialog({
          title: '견적서를 발송할까요?',
          message: '고객 방에 ‘도착한 견적서’가 표시되고, 보낸 초대코드로 열람할 수 있습니다.',
          confirmLabel: '발송',
        });
        if (!ok) return;
        await store.sendQuote(quote.id, { actor });
        toast('견적서를 발송했습니다.');
        await reload();
        closeSheet();
        return;
      }
      if (action === 'to-contract') {
        const agreement = await store.createAgreementFromQuote(quote.id, { actor });
        await reload();
        closeSheet();
        await openAgreementSheet(agreement.id, { role: 'admin', onChanged: reload });
        return;
      }
      if (action === 'copy-invite') {
        // 링크·문구를 보낸다는 것은 발송이라는 뜻 — 작성 중이면 발송 상태로 바꿉니다.
        if (quote.status === 'draft') {
          const sent = await store.sendQuote(quote.id, { actor });
          await reload();
          await copyInviteText(sent);
          closeSheet();
          return;
        }
        await copyInviteText(quote);
        return;
      }
      if (action === 'start-contract') {
        const agreement = await store.createAgreementFromQuote(quote.id, { actor: viewer });
        await reload();
        closeSheet();
        await openAgreementSheet(agreement.id, { role: 'customer', onChanged: reload });
      }
    },
  };

  const actions =
    role === 'admin'
      ? [
          quote.status !== 'sent' && quote.status !== 'contracted'
            ? actionButton('견적서 발송', 'send-quote')
            : '',
          quote.status === 'contracted'
            ? ''
            : actionButton('계약서로 전환', 'to-contract', { tone: 'ghost' }),
          actionButton('초대 문구 복사', 'copy-invite', { tone: 'quiet' }),
        ]
          .filter(Boolean)
          .join('')
      : quote.status === 'sent' || quote.status === 'accepted'
        ? actionButton('이 견적으로 계약 진행', 'start-contract')
        : '';

  renderSheet({ title: `견적서 · ${quote.clientCompany}`, html: quoteSheetHtml(quote, photos), actions });
}

export async function copyInviteText(quote) {
  const message = quoteInviteMessage(quote);
  const ok = await copyText(message);
  toast(
    ok ? `${quote.clientCompany} 초대 문구를 복사했습니다. 문자·카톡에 붙여넣으세요.` : '복사가 차단되었습니다. 코드를 길게 눌러 복사해 주세요.',
    { tone: ok ? 'default' : 'error', duration: 5000 },
  );
}

/* ------------------------------------------------------------------ */
/* 표준 도급 계약서                                                     */
/* ------------------------------------------------------------------ */

function clauseHtml(clause, agreement) {
  const title = clause.title ? `제${clause.no}조 (${esc(clause.title)})` : `제${clause.no}조`;
  let body = '';

  if (clause.render === 'scope') {
    const scope = (agreement.scope || '').split(/[,·\n]/).map((item) => item.trim()).filter(Boolean);
    body = `
      <p>이 계약을 따르는 청소업무의 내용은 다음과 같다.</p>
      <p class="doc__indent">(1) 정기관리 청소 업무</p>
      <p class="doc__indent2">- 기본 청소</p>
      <p class="doc__indent3">${scope.length ? scope.map((item) => esc(item)).join(', ') : '현장 확인 후 협의'}</p>
      <p class="doc__indent">(2) 정기관리 추가 업무</p>
      <p class="doc__indent2">${esc(agreement.extraScope || '현장 협의에 따라 정한다.')}</p>
      <p>업무의 범위 및 업무처리의 기준은 위 기본청소와 같이 정한다.</p>
      <p>기본청소에서 정하지 아니한 업무에 대해서는 필요에 따라 '갑'과 '을'이 협의하여 결정한다.</p>`;
  } else if (clause.render === 'period') {
    body = `
      <p>본 계약의 계약기간은</p>
      <p class="doc__indent">${esc(fmtDateDot(agreement.startDate) || '20   년    월    일')}로부터</p>
      <p class="doc__indent">${esc(fmtDateDot(agreement.endDate) || '20   년    월    일')}까지 &nbsp; ${esc(String(agreement.months))} 개월로 한다.</p>
      <p>단, 기간만료 1개월 전까지 '갑'과 '을'의 어느 일방으로부터 서면에 의한 의사표시가 없는 경우에는 이 계약은 종료조건으로서 1년간 연장되며 그 이후도 같다.</p>`;
  } else if (clause.render === 'amount') {
    body = `
      <p>본 계약에 따라서 '갑'이 '을'에게 지불하는 계약 금액은 아래와 같이 정한다.</p>
      <p>단, 청소업무 기간이 1개월 미만 일때는 일할 계산한다.</p>
      <p>'을'은 매월 1일부터 매월 말일을 기준으로 한 도급단가에 대한 청구서를 당월 말일 이내 '갑'에게 청구하며 '갑'은 청구서를 수령한 후 아래 결제일에 '을'의 예금계좌에 현금으로 지급한다.</p>
      <table class="doc-table doc-table--amount">
        <tr><th>계 약 금 액</th><td>${esc(amountLine(agreement.amount, agreement.vatIncluded))}</td></tr>
        <tr><th>결 제 일</th><td>매월 ${esc(agreement.billingDay)}일</td></tr>
        <tr><th>결제계좌번호</th><td>${esc(agreement.bankName)} ${esc(agreement.bankAccount)} &nbsp; 예금주 : ${esc(agreement.accountHolder)}</td></tr>
      </table>`;
  } else if (clause.render === 'special') {
    body = agreement.specialTerms
      ? `<p class="preserve">${esc(agreement.specialTerms)}</p>`
      : '<p class="doc__blank-line"> </p>';
  } else {
    body = (clause.paras || []).map((para) => `<p>${esc(para)}</p>`).join('');
  }

  return `<section class="doc__clause"><h3>${title}</h3>${body}</section>`;
}

function partyRows(agreement, editable) {
  const field = (id, label, value, placeholder) =>
    editable
      ? `<tr><th>${label}</th><td><input class="doc-input" id="${id}" type="text" value="${esc(value)}" placeholder="${esc(placeholder || '')}"></td></tr>`
      : `<tr><th>${label}</th><td>${esc(value || '-')}</td></tr>`;
  return `
    <tr><th rowspan="6" class="doc-table__side">갑</th><th>주&nbsp;&nbsp;소</th><td>${editable ? `<input class="doc-input" id="ct-address" type="text" value="${esc(agreement.clientAddress)}" placeholder="사업장 주소">` : esc(agreement.clientAddress || '-')}</td></tr>
    <tr><th>사 업 자 명</th><td>${editable ? `<input class="doc-input" id="ct-business" type="text" value="${esc(agreement.clientBusinessName)}" placeholder="사업자명(상호)">` : esc(agreement.clientBusinessName || '-')}</td></tr>
    <tr><th>사업자등록번호</th><td>${editable ? `<input class="doc-input" id="ct-biz" type="text" value="${esc(agreement.clientBizNumber)}" placeholder="000-00-00000">` : esc(agreement.clientBizNumber || '-')}</td></tr>
    <tr><th>대&nbsp;&nbsp;표&nbsp;&nbsp;자</th><td>${editable ? `<input class="doc-input" id="ct-ceo" type="text" value="${esc(agreement.clientCeo)}" placeholder="대표자 성명">` : esc(agreement.clientCeo || '-')}</td></tr>
    <tr><th>이&nbsp;&nbsp;메&nbsp;&nbsp;일</th><td>${esc(agreement.clientEmail || '미정')}</td></tr>
    <tr><th>업&nbsp;&nbsp;태 / 종목</th><td>${editable ? `<input class="doc-input" id="ct-upjong" type="text" value="${esc(agreement.clientUpjong)}" placeholder="업태"> / <input class="doc-input" id="ct-jongmok" type="text" value="${esc(agreement.clientJongmok)}" placeholder="종목">` : esc([agreement.clientUpjong, agreement.clientJongmok].filter(Boolean).join(' / ') || '-')}</td></tr>
    <tr><th rowspan="5" class="doc-table__side">을</th><th>주&nbsp;&nbsp;소</th><td>${esc(agreement.supplierAddress)}</td></tr>
    <tr><th>사 업 자 명</th><td>${esc(agreement.supplierBusinessName)}</td></tr>
    <tr><th>사업자등록번호</th><td>${esc(agreement.supplierBizNumber)}</td></tr>
    <tr><th>대&nbsp;&nbsp;표&nbsp;&nbsp;자</th><td>${esc(agreement.supplierCeo)} ${companySealImg({ className: 'doc__seal-img doc__seal-img--inline' })}</td></tr>
    <tr><th>업&nbsp;&nbsp;태 / 종목</th><td>${esc(agreement.supplierUpjong)} / ${esc(agreement.supplierJongmok)}</td></tr>
  `;
}

function signatureBlock(agreement, role, editable) {
  if (agreement.signature) {
    const audit = agreement.signatureAudit || {};
    return `
      <div class="sign-pad sign-pad--done" data-sign-done="${esc(agreement.id)}">
        <div class="sign-pad__head"><span>갑(고객) 전자서명</span><span>${esc(agreement.signedByName || '')} · ${esc(fmtDateDot(agreement.signedDate))}</span></div>
        <img class="sign-pad__image" src="${esc(agreement.signature)}" alt="고객 전자서명">
        ${
          audit.hash
            ? `<dl class="sign-audit">
                 <dt>서명자</dt><dd>${esc(audit.name || agreement.signedByName || '갑(고객)')} ${esc(audit.role || '')}${audit.phone ? ` · ${esc(audit.phone)}` : ''}</dd>
                 <dt>서명 일시</dt><dd>${esc(String(audit.at || agreement.signedAt || '').slice(0, 19).replace('T', ' '))}</dd>
                 <dt>서명 방식</dt><dd>${esc(audit.method || '전자서명')}</dd>
                 <dt>문서 확인값</dt><dd><code>${esc(String(agreement.docHash || audit.hash).slice(0, 24))}…</code> <span class="tiny muted">${esc(agreement.docAlgo || audit.algo || '')}</span></dd>
               </dl>`
            : ''
        }
      </div>`;
  }
  if (!editable || role !== 'customer') {
    return `<div class="sign-pad sign-pad--empty"><span>갑(고객) 서명란 — 고객이 서명하면 이 자리에 서명 이미지가 표시됩니다.</span></div>`;
  }
  return signatureFieldTemplate('갑(고객) 전자서명');
}

/** 계약서 상단의 자동 연동 정보 (기획서 8장 13가지). */
function autoLinkTable(agreement) {
  const row = (label, value) => `<tr><th>${label}</th><td class="preserve">${esc(value || '-')}</td></tr>`;
  return `
    <table class="doc-table doc-table--auto" data-auto-link-table>
      ${row('고객사명', agreement.clientBusinessName)}
      ${row('사업자등록번호', agreement.clientBizNumber)}
      ${row('대표자', agreement.clientCeo)}
      ${row('주소', agreement.clientAddress)}
      ${row('담당자', agreement.contactName)}
      ${row('연락처', agreement.contactPhone)}
      ${row('월 계약금액', `${fmtWon(agreement.amount)} ${agreement.vatIncluded ? '부가세 포함' : '부가세 별도'}`)}
      ${row('청소 주기', agreement.frequency)}
      ${row('청소 범위', agreement.scope)}
      ${row('추가 업무', agreement.extraScope)}
      ${row('계약 기간', `${agreement.startDate || '-'} ~ ${agreement.endDate || '-'} (${agreement.months}개월)`)}
      ${row('작업시간', agreement.workHours || '현장 협의')}
      ${row('특약사항', agreement.specialTerms)}
      ${row('계약 담당자', `${agreement.managerName || ''} ${agreement.managerTitle || ''}`.trim())}
    </table>`;
}

/** 관리자 전용 계약 관리(수정 · 갱신 · 종료 · 이력) — 인쇄에는 들어가지 않습니다. */
function manageBlock(agreement) {
  const status = AGREEMENT_STATUS[agreement.status] || AGREEMENT_STATUS.draft;
  const closed = isAgreementClosed(agreement.status);
  const history = (agreement.history || []).slice(0, 6);
  const editFields = `
    <div class="field-row">
      <div class="field"><label for="ct-edit-amount">월 계약금액(원)</label>
        <input class="input" id="ct-edit-amount" type="number" data-agree-field="amount" value="${esc(agreement.amount)}"></div>
      <div class="field"><label for="ct-edit-hours">작업시간</label>
        <input class="input" id="ct-edit-hours" type="text" data-agree-field="workHours" value="${esc(agreement.workHours)}" placeholder="예: 2시간 30분"></div>
    </div>
    <div class="field-row">
      <div class="field"><label for="ct-edit-start">계약 시작일</label>
        <input class="input" id="ct-edit-start" type="date" data-agree-field="startDate" value="${esc(agreement.startDate)}"></div>
      <div class="field"><label for="ct-edit-end">계약 종료일</label>
        <input class="input" id="ct-edit-end" type="date" data-agree-field="endDate" value="${esc(agreement.endDate)}"></div>
    </div>
    <div class="field"><label for="ct-edit-freq">청소 주기</label>
      <input class="input" id="ct-edit-freq" type="text" data-agree-field="frequency" value="${esc(agreement.frequency)}"></div>
    <div class="field"><label for="ct-edit-terms">특약사항</label>
      <textarea class="textarea" id="ct-edit-terms" rows="3" data-agree-field="specialTerms">${esc(agreement.specialTerms)}</textarea></div>
    <div class="field"><label for="ct-edit-manager">계약 담당자</label>
      <input class="input" id="ct-edit-manager" type="text" data-agree-field="managerName" value="${esc(agreement.managerName)}"></div>
    <button class="btn btn--primary btn--sm" type="button" data-doc-action="save-agreement">계약 내용 저장</button>
  `;
  return `
    <section class="doc__manage" data-agreement-manage="${esc(agreement.id)}">
      <div class="doc__manage-head">
        <h3>계약 관리 (대표)</h3>
        <span class="badge ${status.badge}">${esc(status.label)}</span>
      </div>
      ${!closed
        ? `<details class="settings" open><summary>계약 내용 수정 (서명 전)</summary><div class="settings__body">${editFields}</div></details>`
        : agreement.status === 'void'
          ? `<div class="stack-10">
               <dl class="kv kv--left">
                 <dt>무효 사유</dt><dd>${esc(agreement.voidReason || '-')}</dd>
                 <dt>처리</dt><dd>${esc(agreement.voidedByName || '대표')} · ${esc(kstStamp(agreement.voidedAt))}</dd>
                 <dt>기존 서명</dt><dd>${esc(fmtDateDot(agreement.signedDate) || '기록 없음')} — 서명 · 문서 확인값은 증빙으로 보존</dd>
                 <dt>새 계약서</dt><dd>${esc(agreement.replacedByNo || '없음')}</dd>
               </dl>
               ${agreement.replacedById ? `<button class="btn btn--primary btn--sm" type="button" data-doc-action="open-replacement-agreement">새 초안 ${esc(agreement.replacedByNo || '')} 열기</button>` : ''}
             </div>`
          : `<div class="btn-row btn-row--stack">
             <button class="btn btn--ghost btn--sm" type="button" data-doc-action="verify-hash">문서 확인값 검증</button>
           </div>
           <details class="settings"><summary>계약서 무효 처리 (잘못 체결 → 새 계약서)</summary>
             <div class="settings__body">
               <p class="tiny muted">필수 항목이 빈 채로 체결됐다면 이 체결본을 <strong>무효</strong>로 보관하고 같은 조건의 새 계약서로 다시 서명받습니다. 서명 · 기록은 지우지 않습니다.</p>
               <div class="field"><label for="ct-void-reason">무효 사유 <span class="req">*</span></label>
                 <input class="input" id="ct-void-reason" type="text" data-void-reason="agreement" placeholder="예: 사업자등록번호 · 주소 없이 체결되어 다시 작성"></div>
               <button class="btn btn--danger btn--sm" type="button" data-doc-action="void-agreement">무효 처리하고 새 계약서 만들기</button>
             </div>
           </details>
           <details class="settings"><summary>계약 갱신 (새 기간 · 새 계약서)</summary>
             <div class="settings__body">
               <div class="field-row">
                 <div class="field"><label for="ct-renew-months">기간(개월)</label>
                   <input class="input" id="ct-renew-months" type="number" min="1" max="120" data-renew-field="months" value="${esc(String(agreement.months))}"></div>
                 <div class="field"><label for="ct-renew-start">새 시작일</label>
                   <input class="input" id="ct-renew-start" type="date" data-renew-field="startDate" value="${esc(agreement.endDate || '')}"></div>
               </div>
               <div class="field"><label for="ct-renew-amount">갱신 금액(원)</label>
                 <input class="input" id="ct-renew-amount" type="number" data-renew-field="amount" value="${esc(agreement.amount)}"></div>
               <button class="btn btn--primary btn--sm" type="button" data-doc-action="renew-agreement">계약 갱신서 만들기</button>
             </div>
           </details>
           <details class="settings"><summary>계약 종료</summary>
             <div class="settings__body">
               <div class="field"><label for="ct-terminate-date">종료일</label>
                 <input class="input" id="ct-terminate-date" type="date" data-terminate-field="date" value="${esc(agreement.endDate || '')}"></div>
               <div class="field"><label for="ct-terminate-reason">사유</label>
                 <input class="input" id="ct-terminate-reason" type="text" data-terminate-field="reason" placeholder="예: 고객사 이전 · 계약 만료"></div>
               <button class="btn btn--danger btn--sm" type="button" data-doc-action="terminate-agreement">계약 종료 처리</button>
             </div>
           </details>`
      }
      ${
        history.length
          ? `<details class="settings"><summary>계약 변경 이력 ${esc(String((agreement.history || []).length))}건</summary>
               <ul class="site-history__list">
                 ${history
                   .map(
                     (row) => `<li><span class="site-history__when">${esc(kstStamp(row.at))}</span>
                       <span class="site-history__what"><strong>${esc(row.actor || '')}</strong> ${esc(row.action)}</span>
                       ${row.note ? `<span class="site-history__note">${esc(row.note)}</span>` : ''}
                       ${(row.changes || []).slice(0, 4).map((change) => `<span class="site-history__note">· ${esc(change.field)}: ${esc(change.from)} → <strong>${esc(change.to)}</strong></span>`).join('')}</li>`,
                   )
                   .join('')}
               </ul>
             </details>`
          : ''
      }
    </section>`;
}

export function agreementSheetHtml(agreement, { role = 'admin', quote = null } = {}) {
  const editable = role === 'customer' && agreement.status === 'sent';
  const clauses = CONTRACT_CLAUSES.map((clause) => clauseHtml(clause, agreement)).join('');
  return `
    <article class="sheet doc doc--contract" data-doc="agreement">
      <header class="doc__head">
        <h1>${esc(CONTRACT_TITLE)}</h1>
        <p class="doc__sub">${esc(CONTRACT_SUBTITLE)}</p>
      </header>

      <p class="doc__intro">${esc(CONTRACT_INTRO)}</p>

      <ul class="doc__parties-list">
        <li><span>소재지</span><strong>${esc(agreement.clientAddress || '-')}</strong></li>
        <li><span>회사명</span><strong>${esc(agreement.clientBusinessName || '-')}</strong></li>
        <li><span>담당자</span><strong>${esc(agreement.contactName || '-')}</strong></li>
        <li><span>연락처</span><strong>${esc(agreement.contactPhone || '-')}</strong></li>
      </ul>

      <h2 class="doc__h2">계약 정보 (견적에서 자동 연동)</h2>
      ${autoLinkTable(agreement)}

      ${clauses}

      ${quoteAnnexHtml(quote, agreement)}

      <section class="doc__clause doc__clause--sign">
        <p class="doc__sign-date">${editable ? `<input class="doc-input doc-input--date" id="ct-signed-date" type="date" value="${esc(agreement.signedDate || new Date().toISOString().slice(0, 10))}">` : esc(fmtDateDot(agreement.signedDate))} 체결</p>
        <table class="doc-table doc-table--party">${partyRows(agreement, editable)}</table>
        ${signatureBlock(agreement, role, editable)}
      </section>

      ${role === 'admin' ? manageBlock(agreement) : ''}

      <footer class="doc__foot">
        <p>${esc(CONTRACT_FOOTER)}</p>
      </footer>
    </article>`;
}

/**
 * 별첨 — 견적서. 대표 지시: “견적서 첨부하고 동의하시냐”
 *  계약서 PDF에도 같은 표가 함께 나가므로, 고객은 견적 내용을 보고 동의할 수 있습니다.
 *  (견적서 원본 파일을 그대로 붙일지는 대표가 아직 정하지 않았습니다 — 보고에 적었습니다.)
 */
function quoteAnnexHtml(quote, agreement) {
  if (!quote) return '';
  const row = (label, value) => `<tr><th>${esc(label)}</th><td>${esc(value || '-')}</td></tr>`;
  return `
    <section class="doc__clause doc-annex" data-quote-annex>
      <h3>별첨 1. 견적서 (${esc(quote.no || '')})</h3>
      <p>아래 견적 내용을 계약 조건으로 합니다. 갑은 이 견적을 확인하고 계약에 동의합니다.</p>
      <table class="doc-table doc-table--amount">
        ${row('견적번호', quote.no)}
        ${row('월 계약금액', `${fmtWon(quote.amount)} ${quote.vatIncluded ? '부가세 포함' : '부가세 별도'}`)}
        ${row('청소 주기', quote.frequency || agreement.frequency)}
        ${row('청소 범위', quote.scope || agreement.scope)}
        ${row('추가 업무', quote.extraScope || agreement.extraScope || '현장 협의')}
        ${row('작업시간', agreement.workHours || '현장 협의')}
        ${row('계약기간', `${agreement.startDate || '-'} ~ ${agreement.endDate || '-'} (${agreement.months}개월)`)}
        ${row('지급일', `매월 ${agreement.billingDay || '1'}일 · ${agreement.bankName || ''} ${agreement.bankAccount || ''}`)}
      </table>
    </section>`;
}

/** 고객(갑) 서명 전 확인 — 사업자 정보 · 이메일 · “위 내용에 모두 동의합니다(견적 포함)” */
function agreementGateHtml(agreement, { editable = false } = {}) {
  const checks = agreementGateChecks(agreement);
  const rows = checks
    .map(
      (row) => `
      <li class="doc-gate__item${row.ok ? '' : ' is-empty'}" data-agree-gate="${esc(row.id)}">
        <span class="doc-gate__mark" aria-hidden="true">${row.ok ? '☑' : '□'}</span>
        <span class="doc-gate__label">${esc(row.label)}</span>
        <span class="doc-gate__value">${row.ok ? esc(row.value || '확인') : '미입력'}</span>
      </li>`,
    )
    .join('');
  return `
    <section class="doc-gate" data-agree-doc-gate>
      <h2 class="doc-gate__title">서명 전 확인 — 갑(고객) ${checks.length}항목</h2>
      <p class="doc-gate__note">사업자등록증을 올리면 상호 · 사업자등록번호 · 대표자 · 주소가 자동으로 채워집니다. 확인 팝업에서 “맞습니다”를 누르면 등록됩니다.</p>
      <ul class="doc-gate__list">${rows}</ul>
      ${
        editable
          ? `<label class="doc-gate__email" for="ct-email">
               <span class="doc-gate__email-label">계약서 받을 이메일 <span class="req">*</span></span>
               <input class="input" id="ct-email" type="email" inputmode="email" autocomplete="email"
                 value="${esc(agreement.clientEmail || '')}" placeholder="name@example.com">
               <span class="tiny muted">작성 완료되면 이 주소로 계약서 PDF를 보내 드립니다.</span>
             </label>
             <label class="doc-gate__consent" for="ct-consent">
               <input type="checkbox" id="ct-consent" data-agree-consent>
               <span class="doc-gate__consent-text">
                 <strong>위 내용과 첨부된 견적서를 모두 확인하였으며 이에 동의합니다.</strong>
                 <em>이 칸을 체크해야 서명 · 체결할 수 있습니다.</em>
               </span>
             </label>`
          : ''
      }
      <p class="doc-gate__alert" data-agree-gate-alert hidden></p>
    </section>`;
}

/** 갑 칸 채움 상태 — 화면 입력값이 있으면 그것으로, 없으면 계약서 저장값으로. */
function agreementGateChecks(agreement, read = null) {
  const value = (id, key) => {
    const live = read ? read(id) : '';
    return String(live || agreement[key] || '').trim();
  };
  const list = [
    { id: 'ct-business', key: 'clientBusinessName', label: '사업자명(상호)', ok: (v) => !!v, value: '' },
    { id: 'ct-biz', key: 'clientBizNumber', label: '사업자등록번호', ok: (v) => onlyDigits(v).length === 10, value: '' },
    { id: 'ct-ceo', key: 'clientCeo', label: '대표자', ok: (v) => !!v, value: '' },
    { id: 'ct-address', key: 'clientAddress', label: '사업장 주소', ok: (v) => v.length >= 5, value: '' },
    { id: 'ct-email', key: 'clientEmail', label: '계약서 받을 이메일', ok: (v) => isEmailValid(v), value: '' },
  ];
  return list.map((row) => {
    const v = value(row.id, row.key);
    return { ...row, value: v, ok: row.ok(v) };
  });
}

export async function openAgreementSheet(agreementId, options = {}) {
  // v2.8.2 — 고객 계약서는 대표와 그 고객만. 직원 화면에서는 열리지 않습니다.
  const viewer = await getSession().catch(() => null);
  if (viewer && viewer.role === 'leader') {
    toast('고객 계약서는 대표(최고관리자)만 볼 수 있습니다.', { tone: 'error' });
    return;
  }
  const role = options.role || 'admin';
  const reload = options.onChanged || (() => {});
  const agreementActor = viewer && viewer.role === 'customer' ? viewer : null;
  let agreement = await store.getAgreement(agreementId, { actor: agreementActor }).catch(() => null);
  if (!agreement) {
    toast('계약서를 찾을 수 없습니다.', { tone: 'error' });
    return;
  }
  // v2.34.0 — 별첨 견적서(갑이 보고 동의하는 내용)
  let quote = agreement.quoteId ? await store.getQuote(agreement.quoteId).catch(() => null) : null;

  /** 서명 전 확인 — 갑 정보 · 이메일 · “위 내용에 모두 동의합니다(견적 포함)” */
  function checkAgreementGate() {
    const read = (id) => ($(`#${id}`, modal)?.value || '');
    const checks = agreementGateChecks(agreement, read);
    const missing = checks.filter((row) => !row.ok);
    checks.forEach((row) => {
      const item = $(`[data-agree-gate="${row.id}"]`, modal);
      if (!item) return;
      item.classList.toggle('is-empty', !row.ok);
      const mark = item.querySelector('.doc-gate__mark');
      if (mark) mark.textContent = row.ok ? '☑' : '□';
      const out = item.querySelector('.doc-gate__value');
      if (out) out.textContent = row.ok ? row.value : '미입력';
    });
    const alertBox = $('[data-agree-gate-alert]', modal);
    if (missing.length) {
      const labels = missing.map((row) => row.label);
      if (alertBox) {
        alertBox.hidden = false;
        alertBox.textContent = `입력이 필요한 항목 ${missing.length}개 — ${labels.join(', ')}.`;
      }
      toast(`${missing[0].label}을(를) 확인해 주세요. (${labels.join(', ')})`, { tone: 'error', duration: 8000 });
      const input = $(`#${missing[0].id}`, modal);
      if (input) pointAtField(input);
      return false;
    }
    const consent = $('#ct-consent', modal);
    if (!consent || !consent.checked) {
      if (alertBox) {
        alertBox.hidden = false;
        alertBox.textContent = '위 내용과 첨부된 견적서를 확인하신 뒤 동의에 체크해 주세요.';
      }
      toast('위 내용과 견적서를 확인하신 뒤 동의에 체크해 주세요.', { tone: 'error', duration: 8000 });
      pointAtField($('.doc-gate__consent', modal));
      return false;
    }
    if (alertBox) alertBox.hidden = true;
    return true;
  }

  active = {
    async onFile(file, kind) {
      if (role !== 'customer' || agreement.status !== 'sent') return;
      await fillFromDocFile({
        file,
        kind,
        contract: agreement,
        collection: 'contracts',
        actor: viewer,
        viewer,
        redraw: async () => {
          agreement = await store.getAgreement(agreement.id, { actor: agreementActor }).catch(() => agreement);
          draw();
        },
      });
    },
    async onAction(action) {
      if (action === 'save-contract-pdf') {
        await saveContractPdfNow({ contract: agreement, role });
        return;
      }
      if (action === 'send-contract-mail') {
        if (agreement.status !== 'signed') {
          toast('서명이 끝난 계약서만 보낼 수 있습니다.', { tone: 'error' });
          return;
        }
        toast('계약서 PDF를 만들어 보내는 중입니다…', { duration: 4000 });
        try {
          const out = await sendSignedContract({ contract: agreement, collection: 'contracts', actor: viewer, role });
          toast(out.ok ? `계약서를 ${agreement.clientEmail} 로 보냈습니다.` : `메일을 보내지 못했습니다 — ${out.message}`, {
            tone: out.ok ? 'default' : 'error',
            duration: 9000,
          });
          agreement = await store.getAgreement(agreement.id, { actor: agreementActor }).catch(() => agreement);
          draw();
        } catch (error) {
          toast((error && error.message) || '메일을 보내지 못했습니다.', { tone: 'error', duration: 8000 });
        }
        return;
      }
      if (action === 'clear-sign') {
        const pad = $('[data-signature-pad]', modal);
        if (pad && pad.pad) pad.pad.clear();
        return;
      }
      if (action === 'save-agreement') {
        const patch = {};
        for (const input of Array.from(modal.querySelectorAll('[data-agree-field]'))) {
          const key = input.dataset.agreeField;
          patch[key] = key === 'amount' ? Number(input.value) || 0 : input.value;
        }
        try {
          agreement = await store.updateAgreement(agreement.id, patch, { actor: viewer });
          toast('계약 내용을 저장했습니다. 바뀐 항목은 이력에 남습니다.');
          await reload();
          draw();
        } catch (error) {
          toast(error.message || '계약 내용을 저장하지 못했습니다.', { tone: 'error' });
        }
        return;
      }
      if (action === 'renew-agreement') {
        const months = Number(modal.querySelector('[data-renew-field="months"]')?.value) || agreement.months;
        const startDate = modal.querySelector('[data-renew-field="startDate"]')?.value || '';
        const amount = Number(modal.querySelector('[data-renew-field="amount"]')?.value) || agreement.amount;
        const ok = await confirmDialog({
          title: '계약을 갱신할까요?',
          message: `${months}개월 새 계약서(초안)를 만듭니다. 지금 계약서는 ‘갱신 완료’로 보관되고 새 계약서에 서명하면 이어집니다.`,
          confirmLabel: '갱신서 만들기',
        });
        if (!ok) return;
        try {
          const result = await store.renewAgreement(agreement.id, { months, startDate, amount, actor: viewer });
          toast(`새 계약서 ${result.agreement.no} 를 만들었습니다. 고객에게 발송해 서명받으세요.`);
          agreement = result.agreement;
          await reload();
          draw();
        } catch (error) {
          toast(error.message || '계약을 갱신하지 못했습니다.', { tone: 'error' });
        }
        return;
      }
      if (action === 'terminate-agreement') {
        const reason = modal.querySelector('[data-terminate-field="reason"]')?.value || '';
        const date = modal.querySelector('[data-terminate-field="date"]')?.value || '';
        const ok = await confirmDialog({
          title: '계약을 종료할까요?',
          message: '종료 처리하면 업장 관리방이 닫히고 계약 상태가 ‘계약 종료’로 남습니다. 지난 기록은 보관됩니다.',
          confirmLabel: '계약 종료',
          tone: 'danger',
        });
        if (!ok) return;
        try {
          const result = await store.terminateAgreement(agreement.id, { reason, date, actor: viewer });
          agreement = result.agreement;
          toast('계약을 종료 처리했습니다.');
          await reload();
          draw();
        } catch (error) {
          toast(error.message || '계약을 종료하지 못했습니다.', { tone: 'error' });
        }
        return;
      }
      if (action === 'verify-hash') {
        const result = await verifyAgreementHash(agreement);
        toast(
          result.ok
            ? `문서 확인값이 일치합니다 · ${String(result.saved || '').slice(0, 16)}… (${result.algo || '해시'})`
            : '문서 확인값이 일치하지 않습니다. 계약서 내용이 서명 뒤에 바뀌었는지 확인해 주세요.',
          { tone: result.ok ? 'default' : 'error', duration: 6000 },
        );
        return;
      }
      if (action === 'void-agreement') {
        const reasonInput = modal ? modal.querySelector('[data-void-reason="agreement"]') : null;
        const reason = reasonInput ? String(reasonInput.value || '').trim() : '';
        if (!reason) {
          toast('무효 처리 사유를 적어 주세요.', { tone: 'error', duration: 7000 });
          if (reasonInput) pointAtField(reasonInput);
          return;
        }
        const ok = await confirmDialog({
          title: '이 계약서를 무효 처리할까요?',
          message: `${agreement.no} 체결본은 ‘무효’로 보관되고(서명 · 문서 확인값 보존) 같은 조건의 새 초안이 만들어집니다.\n고객에게는 아직 보내지 않습니다.`,
          confirmLabel: '무효 처리 · 새 초안',
          tone: 'danger',
        });
        if (!ok) return;
        try {
          const result = await store.voidAgreement(agreement.id, { reason, actor: viewer });
          const draftNo = result.draft ? result.draft.no : '';
          toast(`${agreement.no} 무효 처리 완료 · 새 초안 ${draftNo} 를 만들었습니다.`, { duration: 9000 });
          agreement = result.draft || result.agreement;
          await reload();
          draw();
        } catch (error) {
          toast((error && error.message) || '무효 처리하지 못했습니다.', { tone: 'error', duration: 8000 });
        }
        return;
      }
      if (action === 'open-replacement-agreement') {
        if (!agreement.replacedById) return;
        await openAgreementSheet(agreement.replacedById, { role, onChanged: reload });
        return;
      }
      if (action === 'send-agreement') {
        agreement = await store.sendAgreement(agreement.id, { actor: viewer });
        toast('계약서를 고객에게 보냈습니다. 고객 방에서 서명할 수 있습니다.');
        await reload();
        draw();
        return;
      }
      if (action === 'sign-agreement') {
        // v2.34.0 — 사업자 정보 · 이메일 · 동의 체크가 모두 있어야 서명으로 넘어갑니다.
        if (!checkAgreementGate()) return;
        const pad = $('[data-signature-pad]', modal);
        if (!pad || !pad.pad) return;
        if (pad.pad.isEmpty()) {
          toast('서명란에 서명해 주세요.', { tone: 'error' });
          return;
        }
        const address = $('#ct-address', modal)?.value || '';
        const businessName = $('#ct-business', modal)?.value.trim() || '';
        const bizNumber = $('#ct-biz', modal)?.value || '';
        const ceo = $('#ct-ceo', modal)?.value || '';
        const upjong = $('#ct-upjong', modal)?.value.trim() || '';
        const jongmok = $('#ct-jongmok', modal)?.value.trim() || '';
        const signedDate = $('#ct-signed-date', modal)?.value || '';
        const email = $('#ct-email', modal)?.value.trim() || '';
        if (!businessName) {
          toast('사업자명(상호)을 확인해 주세요.', { tone: 'error' });
          return;
        }
        const ok = await confirmDialog({
          title: '계약을 체결할까요?',
          message: `계약서를 ${email} 로 보내 드립니다. 서명한 계약서는 수정할 수 없고, 체결과 동시에 정기청소 현장이 등록됩니다.`,
          confirmLabel: '계약 체결',
        });
        if (!ok) return;
        try {
          const result = await store.signAgreement(agreement.id, {
            signature: pad.pad.toDataURL(),
            address,
            businessName,
            bizNumber,
            ceo,
            upjong,
            jongmok,
            signedDate,
            email,
            consentAt: new Date().toISOString(),
          }, { actor: viewer });
          // v2.30.3 — 현장 등록까지 마쳤다고 말하기 전에 서버에 남았는지 확인합니다.
          const saved = await confirmServerSaved('contracts', result.agreement.id, 'status', 'signed');
          if (saved.confirmed) {
            toast(`${result.site.name} 정기청소 현장이 등록되었습니다. (서버 저장 확인)`, { duration: 6000 });
          } else if (saved.ok) {
            toast(`${result.site.name} 정기청소 현장이 등록되었습니다. ${saved.message}`, { duration: 7000 });
          } else {
            toast(`계약 체결은 이 기기에 저장했습니다. 서버 반영 실패 — ${saved.message}`, { tone: 'error', duration: 9000 });
          }
          agreement = result.agreement;
          await reload();
          draw();
          await autoMailAfterSign({
            collection: 'contracts',
            contract: agreement,
            actor: viewer,
            role: 'customer',
            redraw: async () => {
              agreement = await store.getAgreement(agreement.id, { actor: agreementActor }).catch(() => agreement);
              draw();
            },
          });
        } catch (error) {
          toast(error.message || '계약을 체결하지 못했습니다.', { tone: 'error' });
        }
      }
    },
  };

  function draw() {
    const closed = isAgreementClosed(agreement.status);
    const actions =
      role === 'admin'
        ? [
            agreement.status === 'draft' ? actionButton('고객에게 계약서 발송', 'send-agreement') : '',
            agreement.status === 'sent'
              ? `<p class="sheet-actions__note">고객 확인 · 서명을 기다리는 중입니다.</p>`
              : '',
            closed ? `<p class="sheet-actions__note">${esc((AGREEMENT_STATUS[agreement.status] || {}).label || '')} · 인쇄하거나 PDF로 저장할 수 있습니다.</p>` : '',
          ]
            .filter(Boolean)
            .join('')
        : closed
          ? `<p class="sheet-actions__note">체결 완료된 계약서입니다. 인쇄하거나 PDF로 저장할 수 있습니다.</p>`
          : agreement.status === 'sent'
            ? actionButton('계약 체결 완료', 'sign-agreement')
            : `<p class="sheet-actions__note">대표가 계약서를 발송하면 이 자리에서 전자서명할 수 있습니다.</p>`;

    renderSheet({
      title: `도급 계약서 · ${agreement.clientBusinessName || '고객사'}`,
      html:
        (role === 'customer' && agreement.status === 'signed' ? contractCompletionHtml({ contract: agreement, role: 'customer' }) : '') +
        (role === 'customer' && agreement.status === 'sent'
          ? selfFillPanelHtml({
              kinds: ['business_license'],
              email: agreement.clientEmail,
              docKind: agreement.bizInfo && agreement.bizInfo.companyName ? 'business_license' : '',
              filled: { business_license: !!(agreement.bizInfo && agreement.bizInfo.companyName) },
              note: '고객사(갑)의 사업자등록증입니다. 올리면 상호 · 사업자등록번호 · 대표자 · 사업장 주소를 읽어 채웁니다.',
            })
          : '') +
        agreementSheetHtml(agreement, { role, quote }) +
        (role === 'customer' && (agreement.status === 'sent' || agreement.status === 'signed')
          ? agreementGateHtml(agreement, { editable: agreement.status === 'sent' })
          : '') +
        (role === 'customer' && agreement.status === 'sent'
          ? `<div class="sheet-actions__pad">${signatureFieldTemplate('갑(고객) 전자서명', '서명 박스를 누르면 넓은 서명 창이 열립니다.')}</div>`
          : ''),
      actions,
      afterMount: (box) => {
        const holder = $('[data-signature-pad]', box);
        if (holder) createSignatureField(holder);
        // 입력하는 대로 확인 카드(□ → ☑)를 바로 바꿉니다.
        if (box.__agGateInput) {
          box.removeEventListener('input', box.__agGateInput);
          box.removeEventListener('change', box.__agGateInput);
        }
        box.__agGateInput = () => {
          const read = (id) => ($(`#${id}`, box)?.value || '');
          agreementGateChecks(agreement, read).forEach((row) => {
            const item = $(`[data-agree-gate="${row.id}"]`, box);
            if (!item) return;
            item.classList.toggle('is-empty', !row.ok);
            const mark = item.querySelector('.doc-gate__mark');
            if (mark) mark.textContent = row.ok ? '☑' : '□';
            const out = item.querySelector('.doc-gate__value');
            if (out) out.textContent = row.ok ? row.value : '미입력';
          });
        };
        box.addEventListener('input', box.__agGateInput);
        box.addEventListener('change', box.__agGateInput);
      },
    });
  }

  draw();
}

/* ------------------------------------------------------------------ */
/* 직원 계약서 (프리랜서 · 도급 · 일용직)                               */
/* ------------------------------------------------------------------ */

function staffTerms(contract, siteNames) {
  const type = contract.employmentType;
  const sites = siteNames.length ? siteNames.join(', ') : '배정 현장 없음';
  const period = `${fmtDateDot(contract.startDate)} ~ ${fmtDateDot(contract.endDate)}`;
  const amountText =
    !Number(contract.monthlyAmount || contract.dailyAmount || contract.hourlyAmount)
      ? '금액 미정 (대표 확인 후 확정)'
      : type === 'daily'
        ? `일금 ${fmtKoreanAmount(contract.dailyAmount)}원정 (₩${fmtNumber(contract.dailyAmount)})`
        : type === 'parttime'
          ? `시간급 일금 ${fmtKoreanAmount(contract.hourlyAmount)}원정 (₩${fmtNumber(contract.hourlyAmount)})`
          : `일금 ${fmtKoreanAmount(contract.monthlyAmount)}원정 (₩${fmtNumber(contract.monthlyAmount)})`;
  // v2.31.0 — 정산 방식(프리랜서 3.3% / 사업자 부가세 별도)을 계약서에 한 줄로 적습니다.
  const settleLine =
    contract.settlementType === 'business'
      ? '정산 방식: 사업자 계약 — 부가세 별도(세금계산서 발행)'
      : contract.settlementType === 'freelance'
        ? '정산 방식: 프리랜서 — 사업소득세 3.3% 원천징수 후 지급'
        : '';

  const common = (no, title, paras) => ({ no, title, paras });

  if (type === 'freelancer') {
    const net = Math.round(contract.monthlyAmount * (1 - contract.feeRate / 100));
    return [
      common(1, '목적', ["본 계약은 '갑'(코리아 에코크린)이 '을'(프리랜서)에게 정기청소 업무를 위탁하고, '을'이 이를 수탁함에 있어 필요한 사항을 정함을 목적으로 한다."]),
      common(2, '업무의 범위', [`'을'은 다음 현장의 정기청소 업무를 수행한다: ${sites}`, `업무 내용: ${contract.scope || '현장 정기청소 일체'}`, `작업 순서: ${contract.process || '현장 안내에 따른다.'}`, "'을'은 위 범위를 벗어난 업무에 대해서는 '갑'과 별도로 협의한다."]),
      common(3, '계약기간', [`${period} (${contract.workDays || '일정 협의'})`, "계약 만료 1개월 전까지 서면 의사표시가 없으면 동일 조건으로 갱신한다."]),
      common(4, '수당 및 정산', [
        `월 정산금액은 ${amountText}으로 한다.`,
        `'갑'은 매월 ${contract.settlementDay}일에 '을'이 지정한 계좌(${contract.bankName} ${contract.bankAccount}, 예금주 ${contract.accountHolder})로 입금한다.`,
        ...(Number(contract.monthlyAmount) ? [`'을'은 프리랜서로서 사업소득세 ${contract.feeRate}%를 원천징수하며, 실수령액은 ₩${fmtNumber(net)}이다.`] : []),
        ...(settleLine ? [settleLine] : []),
      ]),
      common(5, '지위', ["'을'은 근로기준법상 근로자가 아닌 프리랜서로서, 업무 시간과 방법은 현장 일정에 맞추어 '을'이 정한다. '갑'은 '을'에게 4대보험을 적용하지 않는다."]),
      common(6, '비밀유지', ["'을'은 업무 중 알게 된 고객사 정보, 현장 출입 정보, 계약 조건을 제3자에게 누설하여서는 안 된다."]),
      common(7, '손해배상', ["'을'의 고의 또는 중대한 과실로 '갑' 또는 고객사에 손해가 발생한 경우 '을'은 그 손해를 배상한다."]),
      common(8, '해지', ["어느 일방이 계약을 해지하려면 1개월 전 서면으로 통지한다. 중대한 계약 위반이 있는 경우에는 즉시 해지할 수 있다."]),
      common(9, '기타', ['본 계약에 정하지 않은 사항은 관계 법령과 상호 협의에 따른다.']),
    ];
  }

  if (type === 'daily') {
    return [
      common(1, '목적', ["'갑'(코리아 에코크린)과 '을'(일용근로자)은 아래와 같이 근로계약을 체결한다."]),
      common(2, '근무 장소 및 업무', [`근무 장소: ${sites}`, `업무 내용: ${contract.scope || '청소 업무'}`, `작업 순서: ${contract.process || '현장 안내에 따른다.'}`]),
      common(3, '근무일 및 근무시간', [`근무일: ${contract.workDays || fmtDateDot(contract.startDate)}`, `근무시간: ${contract.workHours || '현장 협의'}`]),
      common(4, '임금', [
        `일당은 ${amountText}으로 한다.`,
        `'갑'은 작업 완료 후 ${contract.settlementDay}에 '을'의 계좌(${contract.bankName} ${contract.bankAccount}, 예금주 ${contract.accountHolder})로 입금한다.`,
        '세금 및 4대보험은 관계 법령에 따라 처리한다.',
      ]),
      common(5, '안전수칙', [`'을'은 다음 안전수칙을 준수한다: ${contract.safety || '작업 전 안전 안내에 따른다.'}`, "'갑'은 작업에 필요한 안전 장비와 약품 사용법을 안내한다."]),
      common(6, '비밀유지', ["'을'은 업무 중 알게 된 고객사 정보와 현장 정보를 제3자에게 누설하여서는 안 된다."]),
      common(7, '계약 해지', ["근무 중 중대한 위반 또는 안전사고 위험이 있는 경우 '갑'은 즉시 계약을 해지할 수 있다."]),
      common(8, '기타', ['본 계약에 정하지 않은 사항은 근로기준법 등 관계 법령에 따른다.']),
    ];
  }

  if (type === 'parttime') {
    return [
      common(1, '목적', ["'갑'(코리아 에코크린)과 '을'(아르바이트 근로자)은 아래와 같이 근로계약을 체결한다."]),
      common(2, '근무 장소 및 업무', [`근무 장소: ${sites}`, `업무 내용: ${contract.scope || '청소 업무 보조'}`, `작업 순서: ${contract.process || '현장 안내에 따른다.'}`]),
      common(3, '근무일 및 근무시간', [`근무일: ${contract.workDays || '현장 협의'}`, `근무시간: ${contract.workHours || '현장 협의'}`]),
      common(4, '임금', [
        `시간급은 ${amountText}으로 한다.`,
        `'갑'은 매월 ${contract.settlementDay}일에 '을'의 계좌(${contract.bankName} ${contract.bankAccount}, 예금주 ${contract.accountHolder})로 입금한다.`,
        '주휴수당은 근로기준법이 정한 요건을 충족하는 경우 지급한다.',
      ]),
      common(5, '안전수칙', [`'을'은 다음 안전수칙을 준수한다: ${contract.safety || '작업 전 안전 안내에 따른다.'}`]),
      common(6, '비밀유지', ["'을'은 업무 중 알게 된 고객사 정보와 현장 정보를 제3자에게 누설하여서는 안 된다."]),
      common(7, '계약 해지', ["근무 중 중대한 위반 또는 안전사고 위험이 있는 경우 '갑'은 즉시 계약을 해지할 수 있다."]),
      common(8, '기타', ['본 계약에 정하지 않은 사항은 근로기준법 등 관계 법령에 따른다.']),
    ];
  }

  return [
    common(1, '목적', ["본 계약은 '갑'(코리아 에코크린)이 '을'(수급자)에게 정기청소 업무를 도급하고, '을'이 이를 완성하여 '갑'에게 인도함에 있어 필요한 사항을 정함을 목적으로 한다."]),
    common(2, '도급 업무', [`담당 현장: ${sites}`, `업무 범위: ${contract.scope || '현장 정기청소 일체'}`, `청소 공정: ${contract.process || '현장 안내에 따른다.'}`, `근무 일정: ${contract.workDays || '현장 협의'}`]),
    common(3, '계약기간', [`${period}`, "계약 만료 1개월 전까지 서면 의사표시가 없으면 동일 조건으로 갱신한다."]),
    common(4, '도급금액 및 지급', [
      `월 도급금액은 ${amountText}으로 한다. (부가세 별도)`,
      `'갑'은 매월 ${contract.settlementDay}일에 '을'의 계좌(${contract.bankName} ${contract.bankAccount}, 예금주 ${contract.accountHolder})로 입금한다.`,
      ...(settleLine ? [settleLine] : []),
    ]),
    common(5, '자재 및 장비', ["청소에 필요한 기구와 자재는 원칙적으로 '을'이 부담한다. 다만 '갑'이 제공하는 약품·소모품은 별도로 정한다."]),
    common(6, '안전 및 위생', [`'을'은 다음 안전수칙을 준수한다: ${contract.safety || '작업 전 안전 안내에 따른다.'}`, "'을'은 소속 작업자의 안전 교육과 위생 관리를 책임진다."]),
    common(7, '규율 및 복장', ["'을'과 소속 작업자는 제복과 명찰을 착용하고, 고객사 규율을 준수한다."]),
    common(8, '비밀유지', ["'을'은 업무 중 알게 된 고객사 정보, 출입 정보, 계약 조건을 제3자에게 누설하여서는 안 된다."]),
    common(9, '손해배상', ["'을'의 귀책 사유로 '갑' 또는 고객사에 손해가 발생한 경우 '을'이 배상한다. 배상 범위는 상호 협의한다."]),
    common(10, '해지', ["1개월 전 서면 통지로 해지할 수 있다. 중대한 계약 위반 시 즉시 해지할 수 있다."]),
    common(11, '기타', ['본 계약에 정하지 않은 사항은 상호 협의하여 정한다.']),
  ];
}

export function staffSheetHtml(contract, siteNames = [], { editable = false } = {}) {
  const meta = STAFF_TYPES[contract.employmentType] || STAFF_TYPES.freelancer;
  const signed = contract.status === 'signed';
  // v2.32.0 — 정산 방식에 따라 받아야 하는 번호가 다릅니다.
  //  사업자(부가세 별도)면 사업자등록번호, 그 외(프리랜서 3.3% · 도급)면 주민등록번호.
  const business = contract.settlementType === 'business';
  // 예전 계약서는 한 칸(bizNumber)에 두 번호를 함께 받았습니다 — 그 값을 그대로 보여 줍니다.
  const numberValue = business
    ? contract.bizNumber || contract.residentId || ''
    : contract.residentId || contract.bizNumber || '';
  const total =
    contract.employmentType === 'daily'
      ? contract.dailyAmount
      : contract.employmentType === 'parttime'
        ? contract.hourlyAmount
        : contract.monthlyAmount;
  return `
    <article class="sheet doc doc--contract" data-doc="staff">
      <header class="doc__head">
        <h1>${esc(meta.label)}</h1>
        <p class="doc__sub">${esc(contract.no || '')}${esc(
          contract.status === 'signed'
            ? ' · 체결 완료'
            : contract.status === 'void'
              ? ` · 무효 처리${contract.voidedAt ? ` (${fmtDateDot(String(contract.voidedAt).slice(0, 10))})` : ''}`
              : contract.status === 'draft'
                ? ' · 작성 중'
                : contract.status === 'sent'
                  ? ' · 서명 대기'
                  : '',
        )}</p>
      </header>

      <table class="doc-table doc-table--kv">
        <tr><th>계약번호</th><td>${esc(contract.no || '-')}</td><th>체결일</th><td>${esc(fmtDateDot(contract.signedDate) || '미체결')}</td></tr>
      </table>

      <div class="doc__parties">
        <section>
          <h2>사업주 (갑)</h2>
          <dl>
            <dt>상호</dt><dd>${esc(SUPPLIER.nameKo)}</dd>
            <dt>대표</dt><dd>${esc(SUPPLIER.ceo)}</dd>
            <dt>사업자등록번호</dt><dd>${esc(SUPPLIER.bizNumber)}</dd>
            <dt>주소</dt><dd>${esc(SUPPLIER.address)}</dd>
            <dt>연락처</dt><dd>${esc(SUPPLIER.phone)}</dd>
          </dl>
        </section>
        <section>
          <h2>직원 (을)</h2>
          <dl>
            <dt>성명</dt>${subcontractField('sub-name', '성명', contract.name, editable, { placeholder: '성명', required: true })}
            <dt>직함</dt><dd>${esc(contract.roleTitle || '-')}</dd>
            <dt>연락처</dt>${subcontractField('sub-phone', '연락처', contract.phone, editable, { placeholder: '010-0000-0000', required: true })}
            <dt>주소</dt>${subcontractField('sub-address', '주소', contract.address, editable, {
              placeholder: business ? '사업장 주소' : '주소 (사업장이 없으면 자택 주소)',
              required: true,
            })}
            <dt>생년월일</dt><dd>${esc(contract.birthDate || '-')}</dd>
            ${business
              ? `<dt>상호</dt>${subcontractField('sub-company', '상호', contract.companyName, editable, { placeholder: '상호(사업자명)', required: true })}
                 <dt>사업자등록번호</dt>${subcontractField('sub-biz', '사업자등록번호', numberValue, editable, { placeholder: '000-00-00000', required: true, inputmode: 'numeric' })}`
              : `<dt>주민등록번호</dt>${subcontractField('sub-res', '주민등록번호', numberValue, editable, { placeholder: '000000-0000000', required: true, inputmode: 'numeric' })}`}
            <dt>계좌</dt>${subcontractField(
              'sub-account',
              '계좌',
              paymentAccountText(contract),
              editable,
              { placeholder: '은행명 계좌번호 / 예금주' },
            )}
            <dt>이메일</dt><dd>${contract.email ? esc(contract.email) : '미정'}${contract.emailStatus === 'sent' ? ' · 계약서 발송 완료' : ''}</dd>
          </dl>
        </section>
      </div>

      <div class="doc__amount doc__amount--compact">
        <p>${esc(meta.amountLabel)}</p>
        <strong>​${Number(total) ? esc(fmtWon(total)) : '금액 미정'}</strong>
        <em>${contract.settlementType === 'business' ? '사업자 · 부가세 별도' : contract.employmentType === 'freelancer' ? '3.3% 원천징수' : contract.employmentType === 'daily' ? '일당' : contract.employmentType === 'parttime' ? '주휴수당 별도' : '부가세 별도'}</em>
      </div>

      ${staffTerms(contract, siteNames)
        .map(
          (clause) =>
            `<section class="doc__clause"><h3>제${clause.no}조 (${esc(clause.title)})</h3>${clause.paras
              .map((para) => `<p class="preserve">${esc(para)}</p>`)
              .join('')}</section>`,
        )
        .join('')}

      <section class="doc__clause doc__clause--sign">
        <p class="doc__sign-date">${esc(fmtDateDot(contract.signedDate) || fmtDateDot(contract.startDate))}</p>
        <div class="doc__sign-pair">
          <div><span>사업주 (갑)</span><strong>코리아 에코크린 대표 ${esc(SUPPLIER.ceo)}</strong>${companySealImg({ className: 'doc__seal-img' })}</div>
          <div><span>직원 (을)</span><strong>${esc(contract.name)}</strong>${signed ? '<span class="doc__signed">서명 완료</span>' : ''}</div>
        </div>
        ${
          contract.signature
            ? `<div class="sign-pad sign-pad--done"><div class="sign-pad__head"><span>을 전자서명</span><span>${esc(fmtDateDot(contract.signedDate))}</span></div><img class="sign-pad__image" src="${esc(contract.signature)}" alt="직원 전자서명"></div>`
            : ''
        }
      </section>

      <footer class="doc__foot"><p>${esc(CONTRACT_FOOTER)}</p></footer>
    </article>`;
}

/* ------------------------------------------------------------------ */
/* 정기청소 도급계약서 (도급 유형 전용 · 실제 양식)                       */
/* ------------------------------------------------------------------ */

const SUBCONTRACT_ISSUER = {
  company: '코리아 에코크린',
  ceo: '채종병',
  bizNumber: '281-46-00169',
  address: '서울시 양천구 남부순환로36길 30, 1층 B01호 상가(신월동)',
  phone: '010-9900-8369',
};

function vatOf(amount) {
  return Math.round((Number(amount) || 0) * 0.1);
}

/** 제1조 ~ 제11조 — 도급인 양식 PDF 원문 그대로. */
function subcontractClauses(contract) {
  const start = fmtDateDot(contract.startDate) || '____.__.__.';
  const end = fmtDateDot(contract.endDate) || '____.__.__.';
  const day = String(contract.settlementDay || '15').replace(/[^0-9]/g, '') || '15';
  const amount = Number(contract.monthlyAmount) || 0;
  const vat = vatOf(amount);
  const amountLine = amount
    ? `최초 금 [일금 ${fmtKoreanAmount(amount)}원정] (₩${fmtNumber(amount)} / 부가세 별도 · 세액 ₩${fmtNumber(vat)})`
    : '최초 금 [____________] (₩____________ / 부가세 [별도])';
  const accountLine =
    contract.bankAccount || contract.accountHolder
      ? `* 계좌번호: [${contract.bankName || '은행명'} ${contract.bankAccount || '계좌번호'} / 예금주 ${contract.accountHolder || '예금주'}]`
      : '* 계좌번호: [은행명 계좌번호 / 예금주]';
  return [
    {
      no: 1,
      title: '목적',
      paras: [
        '본 계약은 "갑"이 지정한 대상물의 청소 업무를 "을"에게 위탁하고, "을"은 이를 자신의 책임하에 완성하여 "갑"에게 쾌적하고 위생적인 환경을 제공하는 것을 목적으로 한다.',
      ],
    },
    {
      no: 2,
      title: '청소 대상물 및 범위 : 별첨',
      paras: [
        '1. 대상물 소재지: 별첨',
        '2. 대상 범위: [예: 사무실 내부, 화장실, 탕비실, 복도 등 구체적으로 기재] 별첨',
        '3. 청소 주기 및 작업시간: [예: 주 3회(월, 수, 금)] 별첨',
        '4. 도급대상의 도급 금액: (별첨)',
      ],
    },
    {
      no: 3,
      title: '계약 기간',
      paras: [
        `1. 본 계약의 기간은 ${start}부터 ${end}까지로 한다.`,
        '2. 계약 만료 1개월 전까지 쌍방의 서면 거부가 없을 경우, 본 계약은 동일한 조건으로 1년간 자동 연장되는 것으로 본다.',
      ],
    },
    {
      no: 4,
      title: '도급 대금 및 지급 방법',
      paras: [
        `1. 월 도급 금액은 ${amountLine}으로 하며 도급대상 도급 금액 변동시 제2조 별첨본을 최우선으로 한다.`,
        `2. "을"은 매월 말일까지의 해당 월의 용역에 대한 현금영수증 또는 세금계산서를 발행하고, "갑"은 익월 [${day}]일까지 "을"이 지정한 금융 계좌로 대금을 현금 지급한다.`,
        accountLine,
      ],
    },
    {
      no: 5,
      title: '업무의 수행 및 지휘감독',
      paras: [
        '1. "을"은 독립된 자격으로서 자신의 책임과 지휘하에 인력을 배치하여 청소 업무를 완성해야 한다.',
        '2. "갑"은 "을"의 근로자에게 직접적인 업무 지시나 근무 시간 관리를 할 수 없으며, 요구사항이 있을 경우 "을"의 관리자 또는 대표자를 통하여 협의하여야 한다.',
        '3. "갑"과 "을"은 상호 원활한 소통을 위한 협의된 사안에 대해서는 신의 성실하게 협력한다.',
      ],
    },
    {
      no: 6,
      title: '장비 및 자재',
      paras: [
        '청소 업무 수행에 필요한 장비 및 세제 등의 소모품은 소요 비용이 큰 특수 장비를 제외하고는 원칙적으로 ["을"]의 부담으로 준비한다.',
      ],
    },
    {
      no: 7,
      title: '비밀유지 및 손해배상',
      paras: [
        '1. "을"과 "을"의 근로자는 업무 중 알게 된 "갑"의 업무상 비밀을 제3자에게 누설해서는 안 된다.',
        '2. "을"의 근로자가 청소 업무 중 과실로 인하여 "갑"의 시설물을 파손하거나 손해를 입힌 경우, "을"은 이를 원상복구 하거나 배상하여야 한다.',
      ],
    },
    {
      no: 8,
      title: '계약의 해지 및 무단 중단 금지',
      paras: [
        '1. "갑" 또는 "을"이 본 계약을 해지하고자 할 때는 최소 1개월 전에 상대방에게 서면으로 통보하여야 한다.',
        '2. "을"은 "갑"의 사전 서면 동의 없이 일방적으로 청소 업무를 중단하거나 계약을 파기할 수 없다.',
        '3. "을"이 전항을 위반하여 일방적으로 업무를 중단하는 경우, "갑"은 최고(독촉) 없이 즉시 계약을 해지할 수 있다.',
      ],
    },
    {
      no: 9,
      title: '을의 무단 이행거부에 따른 위약벌 및 상계 처리',
      paras: [
        '1. "을"이 제8조 제2항을 위반하여 일방적으로 업무를 수행하지 않거나 계약을 파기한 경우, "을"은 "갑"에게 위약벌로 [당해 월 도급대금의 2배]에 해당하는 금액을 즉시 지급하여야 한다.',
        '2. "을"의 일방적인 업무 중단으로 인해 "갑"이 임시 대체 인력을 고용하거나 타 업체와 긴급 계약을 체결하면서 발생한 추가 비용(대체 비용 일체)은 전액 "을"이 부담한다.',
        '3. "갑"은 "을"에게 지급해야 할 미지급 도급 대금이 있는 경우, 본 조에 따른 위약벌 및 손해배상액을 우선적으로 공제(상계)한 후 남은 금액만 지급할 수 있다. 만약 공제 후에도 부족한 금액이 있을 경우 "갑"은 "을"에게 추가로 청구할 수 있다.',
      ],
    },
    {
      no: 10,
      title: '기타 사항',
      paras: [
        '본 계약서에 명시되지 않은 사항은 관계 법령 및 일반적인 상관례에 따르며, 쌍방이 합의하여 별도의 특약 사항을 서면으로 작성할 수 있도록 한다. 본 계약의 성립을 증명하기 위하여 계약서 2부를 작성하고, "갑"과 "을"이 상호 서명 또는 날인한 후 각 1부씩 보관한다.',
      ],
    },
    {
      no: 11,
      title: '소송관할',
      paras: [
        '본 계약내용의 해석에 관한 이견이 발생한 경우에는 관계법령 및 관행에 따라 "갑"과 "을"이 협의하여 정하며 분쟁발생시의 소송 관할은 "갑"의 본사 소재지 관할법원으로 한다.',
      ],
    },
  ];
}

function subcontractField(id, label, value, editable, { placeholder = '', type = 'text', required = false, inputmode = '' } = {}) {
  if (!editable) return `<dd><strong>${esc(String(value || '').trim() || '미정')}</strong></dd>`;
  return `<dd><input class="doc-input" id="${id}" type="${type}" value="${esc(value || '')}" placeholder="${esc(placeholder)}"${
    required ? ' data-req="1"' : ''
  }${inputmode ? ` inputmode="${esc(inputmode)}" autocomplete="off"` : ''} aria-label="${esc(label)}"></dd>`;
}

/** 입금 계좌 한 줄 — 은행명 · 예금주가 이미 계좌 문자열에 들어 있으면 두 번 찍지 않습니다. */
function paymentAccountText(contract) {
  const bank = String(contract.bankName || '').trim();
  const account = String(contract.bankAccount || '').trim();
  const holder = String(contract.accountHolder || '').trim();
  const parts = [];
  if (account) {
    if (bank && !account.includes(bank)) parts.push(bank);
    parts.push(account);
  } else {
    if (bank) parts.push(bank);
    if (holder) parts.push(`(${holder})`);
  }
  if (account && holder && !account.includes(holder)) parts.push(`(${holder})`);
  return parts.join(' ').trim();
}

function subcontractPartiesHtml(contract, editable) {
  // v2.32.0 — 정산 방식에 따라 "을"에게 받는 번호가 다릅니다(사업자등록번호 / 주민등록번호).
  const business = contract.settlementType === 'business';
  const numberValue = business
    ? contract.bizNumber || contract.residentId || ''
    : contract.residentId || contract.bizNumber || '';
  return `
    <div class="sub-parties">
      <section class="sub-party">
        <h2>도급인 (이하 "갑"이라 한다)</h2>
        <dl>
          <dt>성명(법인명)</dt><dd><strong>${esc(SUBCONTRACT_ISSUER.company)}</strong></dd>
          <dt>대표자</dt><dd><strong>${esc(SUBCONTRACT_ISSUER.ceo)}</strong></dd>
          <dt>사업자등록번호</dt><dd><strong>${esc(SUBCONTRACT_ISSUER.bizNumber)}</strong></dd>
          <dt>주소</dt><dd><strong>${esc(SUBCONTRACT_ISSUER.address)}</strong></dd>
          <dt>연락처</dt><dd><strong>${esc(SUBCONTRACT_ISSUER.phone)}</strong></dd>
        </dl>
      </section>

      <section class="sub-party sub-party--me">
        <h2>수급인 (이하 "을"이라 한다)</h2>
        <dl>
          ${
            /* v2.32.0 — 사업자 정산일 때만 상호·사업자등록번호를 받습니다.
               사업자등록증이 없는 분은 주민등록번호와 주소(사업장이 없으면 자택)를 적습니다. */
            business
              ? `<dt>회사명(상호)</dt>${subcontractField('sub-company', '회사명(상호)', contract.companyName, editable, { placeholder: '예: 블링블링크린 / ○○청소 (법인)', required: true })}
                 <dt>대표자</dt>${subcontractField('sub-name', '대표자', contract.name, editable, { placeholder: '성명', required: true })}
                 <dt>사업자등록번호</dt>${subcontractField('sub-biz', '사업자등록번호', numberValue, editable, { placeholder: '000-00-00000', required: true, inputmode: 'numeric' })}`
              : `<dt>대표자</dt>${subcontractField('sub-name', '대표자', contract.name, editable, { placeholder: '성명', required: true })}
                 <dt>주민등록번호</dt>${subcontractField('sub-res', '주민등록번호', numberValue, editable, { placeholder: '000000-0000000', required: true, inputmode: 'numeric' })}`
          }
          <dt>주소</dt>${subcontractField('sub-address', '주소', contract.address, editable, {
            placeholder: business ? '사업장 주소' : '주소 (사업장이 없으면 자택 주소)',
            required: true,
          })}
          <dt>연락처</dt>${subcontractField('sub-phone', '연락처', contract.phone, editable, { placeholder: '010-0000-0000', required: true })}
          <dt>입금 계좌</dt>${subcontractField(
            'sub-account',
            '입금 계좌',
            paymentAccountText(contract),
            editable,
            { placeholder: '은행명 계좌번호 / 예금주' },
          )}
        </dl>
      </section>
    </div>`;
}

/** 별첨본 표의 행 — 배정된 현장에서 만들고, 모자라면 빈 행을 넣습니다. */
function annexRows(contract, sites, blank) {
  const rows = (sites || []).slice(0, 8).map((site) => ({
    name: site.name || '',
    address: site.address || '',
    cycle: site.frequency || '',
    // 현장마다 작업시간이 다르면 현장에 적어 둔 값을 씁니다(site.annexHours).
    hours: site.annexHours || contract.workHours || '협의',
    scope: site.annexScope || contract.scope || categoryMetaOf(site).label || '정기청소 일체',
    // 현장 계약 정보의 도급금액이 있으면 그 금액을 그대로 씁니다.
    supply: Number((site.contract || {}).subcontractAmount) || 0,
  }));
  const total = Number(contract.monthlyAmount) || 0;
  const fixed = rows.filter((row) => row.supply > 0);
  const rest = rows.filter((row) => !row.supply);
  if (fixed.length && rest.length) {
    // 도급액이 적힌 현장은 그대로 두고, 남은 금액을 나머지 현장에 나눕니다.
    const remainder = Math.max(0, total - fixed.reduce((sum, row) => sum + row.supply, 0));
    const base = Math.floor(remainder / rest.length / 1000) * 1000;
    rest.forEach((row, index) => {
      row.supply = base;
      if (index === rest.length - 1) row.supply += remainder - base * rest.length;
    });
  } else if (!fixed.length && total && rows.length && contract.status !== 'signed') {
    // 현장별 도급액이 없으면 월 도급액을 현장 수로 나눕니다(기존 방식).
    // 체결된 계약서는 서명 당시 금액을 지키기 위해 나누지 않습니다(새 업장은 금액 공란).
    const base = Math.floor(total / rows.length / 1000) * 1000;
    rows.forEach((row, index) => {
      row.supply = base;
      if (index === rows.length - 1) row.supply += total - base * rows.length;
    });
  }
  rows.forEach((row) => {
    if (!row.supply) return;
    row.vat = vatOf(row.supply);
    row.sum = row.supply + row.vat;
  });
  const want = blank ? 6 : Math.max(3, rows.length);
  while (rows.length < want) rows.push({ name: '', address: '', cycle: '', hours: '', scope: '' });
  return rows;
}

/**
 * 별첨본 확인 질문의 선택 칸 — 누르면 체크(☑)가 되고 계약서 데이터에 저장됩니다.
 * 체결 전에는 대표·을 모두 누를 수 있고, 체결된 계약서는 저장된 표시만 보여 줍니다.
 */
function annexAckBox(contract, value, label) {
  const ack = contract.annexAck || (contract.signature ? 'yes' : '');
  const on = ack === value;
  const text = `${on ? '☑' : '□'} ${label}`;
  if (!contract.id || contract.signature) {
    return `<span class="annex-ask__box${on ? ' is-checked' : ''}">${esc(text)}</span>`;
  }
  return `<button class="annex-ask__box${on ? ' is-checked' : ''}" type="button" data-doc-action="annex-ack-${value}" data-annex-ack="${value}" data-annex-label="${esc(label)}" aria-pressed="${on}">${esc(text)}</button>`;
}

function subcontractAnnexHtml(contract, sites, { blank = false } = {}) {
  const rows = annexRows(contract, sites, blank);
  const totalSupply = rows.reduce((sum, row) => sum + (row.supply || 0), 0);
  const totalVat = rows.reduce((sum, row) => sum + (row.vat || 0), 0);
  const totalSum = totalSupply + totalVat;
  return `
    <article class="sheet doc doc--contract doc--sub-annex" data-doc="subcontract-annex">
      <header class="doc__head">
        <h1>정기청소 도급 계약서 (별첨본)</h1>
        <p class="doc__sub">${esc(contract.no || '')}${contract.name ? ` · ${esc(contract.name)}` : ''}</p>
      </header>

      <p class="doc__h2">1. 청소 대상 및 범위</p>
      <table class="annex-table">
        <thead>
          <tr>
            <th rowspan="2">대상물명</th>
            <th rowspan="2">소재지</th>
            <th rowspan="2">주기</th>
            <th rowspan="2">시간</th>
            <th rowspan="2">청소 범위</th>
            <th colspan="3">도급액 (VAT 별도)</th>
          </tr>
          <tr>
            <th class="annex-table__num">공급가</th>
            <th class="annex-table__num">세액</th>
            <th class="annex-table__num">합계</th>
          </tr>
        </thead>
        <tbody>
          ${rows
            .map(
              (row) => `
            <tr>
              <td>${esc(row.name || '')}</td>
              <td>${esc(row.address || '')}</td>
              <td>${esc(row.cycle || '')}</td>
              <td>${esc(row.hours || '')}</td>
              <td>${esc(row.scope || '')}</td>
              <td class="annex-table__num">${row.supply ? fmtNumber(row.supply) : ''}</td>
              <td class="annex-table__num">${row.vat ? fmtNumber(row.vat) : ''}</td>
              <td class="annex-table__num">${row.sum ? fmtNumber(row.sum) : ''}</td>
            </tr>`,
            )
            .join('')}
        </tbody>
        <tfoot>
          <tr>
            <td colspan="5" class="annex-table__total-label">총괄금액</td>
            <td class="annex-table__num">${totalSupply ? fmtNumber(totalSupply) : ''}</td>
            <td class="annex-table__num">${totalVat ? fmtNumber(totalVat) : ''}</td>
            <td class="annex-table__num">${totalSum ? fmtNumber(totalSum) : ''}</td>
          </tr>
        </tfoot>
      </table>

      <div class="annex-notes">
        <p>위 정기청소 도급계약서 별첨본은 정기청소 도급계약서 제2조와 제4조의 세부 내역이며 갑과 을이 상호 협의시 변경 될 수 있으며</p>
        <p>청소 지점일 외에 작업 수행을 못하거나 추가 작업,그래처 변동이 있을 경우 별도 협의를 통해 도급 대금 정산이 적용하도록 하며</p>
        <p>중도 투입 작업 또는 종료시, 법정휴무나 그래처 사정으로 인한 미작업시 도급액÷월 평균 작업일×총 작업일로 정산하여 지급한다.</p>
        <p>대상물의 주기,종료시에는 쌍방 협의 하여 별첨본 수정하여 작성 날인한다.</p>
      </div>

      <p class="annex-ask">
        "을"은 정기청소 수행업무에 대한 모든 내용을 확인하였습니까?
        ${annexAckBox(contract, 'no', '아니오 (서명)')}
        ${annexAckBox(contract, 'yes', '네 (서명)')}
      </p>

      <div class="annex-sign">
        <p class="annex-sign__date">${esc(contract.signedDate || contract.startDate ? `${contract.signedDate || contract.startDate}`.slice(0, 4) : '')}년 ${esc((contract.signedDate || contract.startDate || '').slice(5, 7) || '')}월 ${esc((contract.signedDate || contract.startDate || '').slice(8, 10) || '')}일</p>
        <div class="annex-sign__pair">
          <div class="annex-sign__party">
            <span>갑 (도급인)</span>
            <p>성명: ${esc(SUBCONTRACT_ISSUER.company)}</p>
            <p>서명: ${companySealImg({ className: 'doc__seal-img annex-sign__seal' })}</p>
          </div>
          <div class="annex-sign__party">
            <span>을 (수급인)</span>
            <p>성명: ${esc(contract.name || '')}</p>
            <p>서명: ${contract.signature ? '서명 완료' : ''}</p>
          </div>
        </div>
        ${contract.signature ? `<img class="sign-pad__image annex-sign__image" src="${esc(contract.signature)}" alt="을 전자서명">` : ''}
      </div>
    </article>`;
}

export function subcontractSheetHtml(contract, { sites = [], editable = false, blank = false } = {}) {
  const clauses = subcontractClauses(contract)
    .map(
      (clause) =>
        `<section class="doc__clause"><h3>제${clause.no}조 (${esc(clause.title)})</h3>${clause.paras
          .map((para) => `<p class="preserve">${esc(para)}</p>`)
          .join('')}</section>`,
    )
    .join('');
  const signedDate = contract.signedDate || contract.startDate || '';
  // v2.33.0 — 무효 처리된 서명본도 서명·일자를 지우지 않고 그대로 보여 줍니다(증빙).
  const statusNote =
    contract.status === 'signed'
      ? ' · 체결 완료'
      : contract.status === 'void'
        ? ` · 무효 처리${contract.voidedAt ? ` (${fmtDateDot(String(contract.voidedAt).slice(0, 10))})` : ''}`
        : contract.status === 'draft'
          ? ' · 작성 중 (대표 확인)'
          : contract.status === 'sent'
            ? ' · 서명 대기'
            : '';
  return `
    <article class="sheet doc doc--contract doc--subcontract" data-doc="subcontract">
      <header class="doc__head">
        <h1>정기청소 도급계약서</h1>
        <p class="doc__sub">${esc(contract.no || (blank ? '을 미정 (공란)' : ''))}${esc(statusNote)}</p>
      </header>

      ${subcontractPartiesHtml(contract, editable)}

      <p class="sub-intro">"갑"과 "을"은 아래 건물(또는 시설)의 정기청소 업무에 관하여 다음과 같이 도급계약을 체결한다.</p>

      ${clauses}

      <section class="doc__clause doc__clause--sign">
        <p class="doc__sign-date">${signedDate ? `${esc(signedDate.slice(0, 4))}년 ${esc(signedDate.slice(5, 7))}월 ${esc(signedDate.slice(8, 10))}일` : '____년 ____월 ____일'}</p>
        <div class="sub-sign">
          <div class="sub-sign__party">
            <strong>갑 (도급인)</strong>
            <span>회사명: ${esc(SUBCONTRACT_ISSUER.company)}</span>
            <span>대표자: ${esc(SUBCONTRACT_ISSUER.ceo)} ${companySealImg({ className: 'doc__seal-img doc__seal-img--inline' })}</span>
            <span>사업자등록번호: ${esc(SUBCONTRACT_ISSUER.bizNumber)}</span>
          </div>
          <div class="sub-sign__party">
            <strong>을 (수급인)</strong>
            <span>회사명: ${esc(contract.companyName || contract.name || '')}</span>
            <span>대표자: ${esc(contract.name || '')} ${contract.signature ? '<span class="doc__signed">서명 완료</span>' : '<span class="doc__seal-slot">(인)</span>'}</span>
            <span>${contract.settlementType === 'business' ? '사업자등록번호' : '주민등록번호'}: ${esc(
              contract.settlementType === 'business'
                ? contract.bizNumber || contract.residentId || ''
                : contract.residentId || contract.bizNumber || '',
            )}</span>
          </div>
        </div>
        ${contract.signature ? `<div class="sign-pad sign-pad--done"><div class="sign-pad__head"><span>을 전자서명</span><span>${esc(fmtDateDot(contract.signedDate))}</span></div><img class="sign-pad__image" src="${esc(contract.signature)}" alt="직원 전자서명"></div>` : ''}
      </section>
    </article>
    ${subcontractAnnexHtml(contract, sites, { blank })}`;
}

/** 대표: 을 미정(공란) 도급계약서 — 바로 인쇄/PDF 저장. */
export function openBlankSubcontractSheet() {
  const today = new Date();
  const iso = today.toISOString().slice(0, 10);
  const end = new Date(today);
  end.setFullYear(end.getFullYear() + 1);
  end.setDate(end.getDate() - 1);
  const contract = {
    id: '',
    no: '',
    name: '',
    companyName: '',
    phone: '',
    address: '',
    bizNumber: '',
    bankName: '',
    bankAccount: '',
    accountHolder: '',
    employmentType: 'contract',
    status: 'draft',
    startDate: iso,
    endDate: end.toISOString().slice(0, 10),
    monthlyAmount: 0,
    settlementDay: '15',
    siteIds: [],
    signature: '',
  };
  openDocumentSheet({
    title: '을 미정 도급계약서 (공란)',
    html: subcontractSheetHtml(contract, { sites: [], blank: true }),
    actions: `
      <p class="sheet-actions__note">을(수급인) 칸을 비워 둔 공란 계약서입니다. 인쇄해 수기로 작성하거나 PDF로 저장해 보내세요.</p>
      <button class="btn btn--primary" type="button" data-sheet="print">인쇄 / PDF 저장</button>
      <button class="btn btn--quiet" type="button" data-sheet="close">닫기</button>`,
  });
}

/** 별첨본 확인 칸을 시트를 다시 그리지 않고 그 자리에서 체크 표시만 바꿉니다(읽던 위치 유지). */
function paintAnnexAck(value) {
  const box = modal ? modal.querySelector('[data-sheet-body]') : null;
  if (!box) return;
  box.querySelectorAll('[data-annex-ack]').forEach((btn) => {
    const on = btn.dataset.annexAck === value;
    btn.classList.toggle('is-checked', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.textContent = `${on ? '☑' : '□'} ${btn.dataset.annexLabel || ''}`.trim();
  });
}

/**
 * v2.32.0 — 직원 계약서 서명 전 확인(필수 항목 · 동의).
 *
 * 왜 필요한가: 예전에는 [직원 서명 완료]를 누를 때 **성명 하나만** 검사했고,
 *  사업자등록번호/주민등록번호 칸은 안내문이 “없으면 비워 두세요”였습니다.
 *  그 결과 주소·번호가 빈 채로 체결된 계약서가 생겼습니다(2026-12-08 S-2026-006 이아름).
 *  이제는 정산 방식에 맞는 번호와 주소를 받고, 동의에 체크해야 서명·체결로 넘어갑니다.
 */

/** 숫자만 남깁니다(사업자등록번호 · 주민등록번호 · 연락처 확인용). */
function onlyDigits(value) {
  return String(value == null ? '' : value).replace(/[^0-9]/g, '');
}

/* ------------------------------------------------------------------ */
/* v2.34.0 — 서류로 자동 채우기 · 작성 완료 · 메일 발송                    */
/* ------------------------------------------------------------------ */

/**
 * 서류 업로드 판 — 직원(신분증 또는 사업자등록증 + 통장 사본)과
 * 고객사(사업자등록증)가 같은 판을 씁니다.
 */
function selfFillPanelHtml({ kinds = ['id_card', 'business_license', 'bankbook'], email = '', docKind = '', filled = {}, note = '' } = {}) {
  const card = (kind) => {
    const meta = DOC_KINDS[kind];
    const done = !!filled[kind];
    return `
      <div class="self-fill__card${done ? ' is-done' : ''}" data-self-fill-card="${esc(kind)}">
        <div class="self-fill__head">
          <strong>${esc(meta.label)}</strong>
          <span class="badge ${done ? 'badge--done' : 'badge--wait'}">${done ? '등록됨' : '미등록'}</span>
        </div>
        <p class="tiny muted">${esc(meta.hint)}</p>
        <button class="btn btn--primary btn--sm" type="button" data-doc-pick="${esc(kind)}">${done ? '다시 올리기' : '사진 올리기'}</button>
        <input type="file" accept="image/*" capture="environment" hidden data-doc-file="${esc(kind)}">
      </div>`;
  };
  const hasId = kinds.includes('id_card');
  const hasBiz = kinds.includes('business_license');
  return `
    <section class="self-fill" data-self-fill>
      <div class="section-head">
        <h2>📷 서류로 자동 채우기</h2>
        <p>${docKind ? `${esc(docKind === 'business_license' ? '사업자등록증' : '신분증')}으로 채움` : '사진에서 칸을 읽어 채웁니다'}</p>
      </div>
      <p class="tiny muted">사진을 올리면 성명 · 주민등록번호 · 주소(또는 상호 · 사업자등록번호 · 대표자) · 은행 · 계좌번호 · 예금주를 읽어 채우고, <strong>맞는지 한 번 더 확인하는 팝업</strong>이 뜽니다. 읽지 못한 칸은 직접 고칠 수 있습니다.</p>
      <div class="self-fill__grid">
        ${hasId && hasBiz ? `<div class="self-fill__pick"><span class="tiny muted">둘 중 하나만 올리면 됩니다 — 4대보험 근로자는 신분증, 3.3% 프리랜서·개인사업자는 사업자등록증</span></div>` : ''}
        ${kinds.filter((kind) => kind !== 'bankbook').map(card).join('')}
        ${kinds.includes('bankbook') ? card('bankbook') : ''}
      </div>
      ${note ? `<p class="tiny muted">${esc(note)}</p>` : ''}
      <p class="tiny muted">🔒 서류는 비공개 보관함에 저장되고 대표와 본인만 볼 수 있습니다. 파일 주소는 열 때마다 5분만 유효합니다.</p>
    </section>`;
}

/** 서류 읽기 → 확인 팝업 → 계약서 칸 저장 (직원 · 고객 공통) */
async function fillFromDocFile({ file, kind, contract, collection, actor, viewer, redraw }) {
  if (!file) return;
  const item = DOC_KINDS[kind] || DOC_KINDS.id_card;
  toast(`${item.label} 사진을 읽고 있습니다… 조금 걸릴 수 있습니다.`, { duration: 4000 });
  let values = {};
  try {
    values = await readContractDoc(file, kind, {});
  } catch (error) {
    toast((error && error.message) || '사진을 읽지 못했습니다. 직접 입력해 주세요.', { tone: 'error', duration: 7000 });
    return;
  }
  const readFound = (values.found || []).length > 0;
  const emailNow = String((modal && $('#staff-email', modal)?.value) || '').trim();
  const confirmed = await confirmExtractedValues({
    kind,
    values,
    title: '내용이 맞습니까?',
    subtitle: readFound
      ? `${item.label} 사진에서 읽은 값입니다. 틀린 칸은 그 자리에서 고쳐 주세요.`
      : `${item.label} 사진에서 값을 읽지 못했습니다. 아래 칸에 직접 입력해 주세요.`,
    note: '맞다고 하면 이 값으로 계약서가 채워지고, 서명하면 그대로 체결됩니다.',
    extraRows: emailNow !== undefined ? [{ key: 'email', label: '계약서를 받을 이메일', value: emailNow, placeholder: 'name@example.com' }] : [],
  });
  if (!confirmed) return;
  const email = String(confirmed.email || '').trim();
  if (email && !isEmailValid(email)) {
    toast('이메일 주소 형식이 맞지 않습니다. 다시 확인해 주세요.', { tone: 'error', duration: 7000 });
    return;
  }
  // 서류 원본은 비공개 보관함에 남깁니다(실패해도 칸 채우기는 계속).
  const accountId = String(contract.accountId || (viewer && viewer.accountId) || '');
  let stored = '';
  if (accountId) {
    try {
      await uploadDoc({ accountId, docType: kind, blob: file, fileName: file.name || `${kind}.jpg`, mime: file.type || '' });
      stored = 'saved';
    } catch (error) {
      stored = 'local';
    }
  } else {
    stored = 'nofolder';
  }
  const patch = {};
  if (kind === 'id_card') {
    patch.name = confirmed.name || '';
    patch.residentId = confirmed.residentId || '';
    patch.address = confirmed.address || '';
    patch.docKind = 'id_card';
  } else if (kind === 'business_license') {
    patch.companyName = confirmed.companyName || '';
    patch.bizNumber = confirmed.bizNumber || '';
    patch.ceoName = confirmed.ceoName || '';
    patch.address = confirmed.address || '';
    patch.docKind = 'business_license';
  } else {
    patch.bankName = confirmed.bankName || '';
    patch.bankAccount = confirmed.bankAccount || '';
    patch.accountHolder = confirmed.accountHolder || '';
  }
  if (email) patch.email = email;
  patch.docFilledAt = new Date().toISOString();
  try {
    if (collection === 'contracts') {
      await store.saveAgreementClientProfile(contract.id, {
        clientBusinessName: patch.companyName,
        clientBizNumber: patch.bizNumber,
        clientCeo: patch.ceoName,
        clientAddress: patch.address,
        clientEmail: email || undefined,
        bizInfo: { companyName: patch.companyName, bizNumber: patch.bizNumber, ceoName: patch.ceoName, address: patch.address, source: 'ocr', edited: true },
      }, { actor });
    } else {
      await store.saveStaffSelfProfile(contract.id, patch, { actor });
    }
    toast(
      stored === 'saved'
        ? '서류에서 읽은 값으로 계약서를 채우고 보관했습니다. 내용을 확인하고 서명해 주세요.'
        : stored === 'local'
          ? '계약서는 채웠습니다. 서류 사진은 보관함에 올리지 못했습니다(서버 연결 확인).'
          : '계약서는 채웠습니다. 서류 사진은 계약서에 붙일 계정을 찾지 못해 보관하지 않았습니다.',
      { duration: 8000 },
    );
    if (typeof redraw === 'function') await redraw();
  } catch (error) {
    toast((error && error.message) || '계약서 칸을 저장하지 못했습니다.', { tone: 'error', duration: 7000 });
  }
}

/** 계약서 JSON → 발송용 PDF 한 장 묶음 */
async function contractPdfOf({ contract, role }) {
  const doc = modal && modal.querySelector('article.doc');
  if (!doc) throw new Error('계약서 서식을 찾지 못했습니다.');
  const name = role === 'staff' ? contract.name : contract.clientBusinessName;
  return buildContractPdf({
    element: doc,
    title: contractPdfName(contract.no, name),
    signature: contract.signature || '',
  });
}

/** 체결된 계약서 → 그 이메일로 PDF 발송 · 결과를 계약서에 기록 */
async function sendSignedContract({ contract, collection, actor, role }) {
  const to = String(contract.email || contract.clientEmail || '').trim();
  if (!isEmailValid(to)) {
    toast('계약서를 받을 이메일 주소를 확인해 주세요.', { tone: 'error', duration: 7000 });
    return { ok: false, code: 'no-address' };
  }
  const pdf = await contractPdfOf({ contract, role });
  const fileName = contractPdfName(contract.no, role === 'staff' ? contract.name : contract.clientBusinessName);
  const sentDate = String(contract.signedDate || new Date().toISOString().slice(0, 10));
  const { subject, text } = contractMailMessage({
    no: contract.no,
    name: role === 'staff' ? contract.name : contract.clientBusinessName,
    startDate: contract.startDate,
    endDate: contract.endDate,
    counterpart: role === 'staff' ? '코리아 에코크린' : '코리아 에코크린',
    sentDate,
    roleLabel: role === 'staff' ? '직원 도급계약서' : '도급계약서',
  });
  // v2.37.0 — 직원이 체결하면 ① 직원에게 계약서 PDF ② 대표에게 체결 알림 + PDF + 작성 증적.
  const auditLines = role === 'staff' ? signAuditLines(contract.signAudit) : [];
  const staffText = auditLines.length ? `${text}\n\n[계약서 작성 기록]\n${auditLines.join('\n')}` : text;
  const result = await sendContractPdfEmail({
    to,
    pdf: pdf.blob,
    fileName,
    subject,
    text: staffText,
    contractId: contract.id,
    collection,
    ownerNotice: role === 'staff',
    auditText: auditLines.join('\n'),
    contractNo: contract.no,
    signerName: contract.name || '',
  });
  const owner = result.owner || null;
  await store
    .markContractEmail(
      collection,
      contract.id,
      {
        ...mailResultPatch(result),
        email: to,
        ...(role === 'staff'
          ? {
              emailOwnerStatus: owner ? (owner.ok ? 'sent' : owner.code || 'failed') : '',
              emailOwnerAt: owner && owner.ok ? new Date().toISOString() : '',
            }
          : {}),
      },
      { actor },
    )
    .catch(() => null);
  return { ...result, blob: pdf.blob, fileName, pageCount: pdf.pageCount };
}

/** 체결 직후 자동 발송 — 연결된 발송 서버가 없으면 그 사실을 화면에 남기고 PDF 저장을 권합니다. */
async function autoMailAfterSign({ collection, contract, actor, role, redraw }) {
  const email = String(contract.email || contract.clientEmail || '').trim();
  const configured = await mailEndpointConfigured();
  if (!configured) {
    await store
      .markContractEmail(collection, contract.id, {
        email: email || undefined,
        emailStatus: 'no-endpoint',
        emailTriedAt: new Date().toISOString(),
        emailError: '앱에 메일 발송 서버가 연결되어 있지 않습니다.',
      }, { actor })
      .catch(() => null);
    toast('계약서는 체결되었습니다. 다만 앱에 메일 발송 서버가 아직 연결되지 않아 메일은 보내지 못했습니다. [계약서 PDF 저장]으로 보관해 주세요.', {
      tone: 'error',
      duration: 11000,
    });
    if (redraw) await redraw();
    return;
  }
  try {
    const out = await sendSignedContract({ contract, collection, actor, role });
    const ownerNote =
      role === 'staff' && out.owner
        ? out.owner.ok
          ? ' 대표님께도 체결 알림을 보냈습니다.'
          : ` 대표님 알림은 보내지 못했습니다 — ${out.owner.message || out.owner.code}`
        : '';
    toast(out.ok ? `계약서 PDF를 ${email} 로 보냈습니다.${ownerNote}` : `메일을 보내지 못했습니다 — ${out.message}${ownerNote}`, {
      tone: out.ok && (!out.owner || out.owner.ok || role !== 'staff') ? 'default' : 'error',
      duration: 11000,
    });
  } catch (error) {
    toast(`메일을 보내지 못했습니다 — ${(error && error.message) || 'PDF 생성 오류'}`, { tone: 'error', duration: 9000 });
  }
  if (redraw) await redraw();
}

/** 작성 완료 판 — 계약번호 · 기간 · 상대 · 발송일 · 이메일 · 발송 결과 · PDF 저장/다시 보내기 */
function contractCompletionHtml({ contract, role }) {
  const email = String(contract.email || contract.clientEmail || '');
  const counterpart = role === 'staff' ? '코리아 에코크린' : '코리아 에코크린';
  const sentDate = String(contract.signedDate || '');
  const sent = contract.emailStatus === 'sent';
  return `
    <section class="done-card${sent ? ' is-sent' : ''}" data-contract-done>
      <div class="done-card__head">
        <span class="done-card__mark" aria-hidden="true">${sent ? '✓' : '✓'}</span>
        <div>
          <h2>작성 완료</h2>
          <p>${esc(role === 'staff' ? '내 계약서가 체결되었습니다.' : '계약이 체결되었습니다.')} 본인 보관용 계약서입니다.</p>
        </div>
      </div>
      <dl class="kv kv--left">
        <dt>계약번호</dt><dd>${esc(contract.no || '-')}</dd>
        <dt>계약기간</dt><dd>${esc(contract.startDate || '-')} ~ ${esc(contract.endDate || '-')}</dd>
        <dt>상대</dt><dd>${esc(counterpart)}</dd>
        <dt>발송일</dt><dd>${esc(sentDate || '-')}</dd>
        <dt>이메일</dt><dd>${esc(email || '없음')}</dd>
        <dt>발송</dt><dd data-mail-status>${esc(mailStatusText(contract))}</dd>
        ${role === 'staff' ? `<dt>대표 알림</dt><dd data-owner-status>${esc(ownerNoticeText(contract))}</dd>` : ''}
      </dl>
      <div class="btn-row">
        <button class="btn btn--primary btn--sm" type="button" data-doc-action="save-contract-pdf">계약서 PDF 저장</button>
        <button class="btn btn--${sent ? 'quiet' : 'ghost'} btn--sm" type="button" data-doc-action="send-contract-mail">${sent ? '이메일로 다시 보내기' : '이메일로 보내기 (다시 시도)'}</button>
      </div>
      <p class="hint">PDF는 편지 봉투 크기(A4)로, 장과 장 사이에 회사 직인과 본인 서명이 간인으로 찍혀 나갑니다.</p>
    </section>`;
}

/**
 * v2.37.0 — 대표에게 보낸 체결 알림 상태 한 줄.
 *  · emailOwnerStatus 'sent' → 보냈습니다
 *  · 발송 경로가 없거나 아직 → 서버가 연결되면 보낸다고 정직하게 안내
 */
function ownerNoticeText(contract) {
  const status = String((contract && contract.emailOwnerStatus) || '');
  if (status === 'sent') return '대표님께 체결 알림(작성 위치 · 시간 · 기기 · 폰 번호 포함)을 보냈습니다.';
  if (status) return `대표님 알림을 보내지 못했습니다 — ${(contract && contract.emailOwnerStatus) || ''}. 서버 연결을 확인해 주세요.`;
  if (contract && contract.emailStatus === 'sent') return '대표님께 체결 알림을 보내는 중입니다.';
  return '메일 발송 서버가 연결되면 대표님께도 체결 알림이 발송됩니다.';
}

async function saveContractPdfNow({ contract, role }) {
  try {
    toast('계약서 PDF를 만드는 중입니다…', { duration: 3000 });
    const pdf = await contractPdfOf({ contract, role });
    downloadPdf(pdf.blob, contractPdfName(contract.no, role === 'staff' ? contract.name : contract.clientBusinessName));
    toast(`계약서 PDF를 저장했습니다 (${pdf.pageCount}장).`, { duration: 6000 });
  } catch (error) {
    toast((error && error.message) || 'PDF를 만들지 못했습니다.', { tone: 'error', duration: 7000 });
  }
}

/**
 * “을”(직원)에게 반드시 받아야 하는 칸 — 정산 방식에 따라 달라집니다.
 *  · 사업자(business)      — 상호 · 사업자등록번호(10자리) · 사업장 주소
 *  · 그 외(프리랜서 3.3%)  — 주민등록번호(13자리) · 주소(사업장이 없으면 자택)
 *  · 공통                — 성명 · 연락처
 */
function staffRequiredSpecs(contract) {
  const business = contract.settlementType === 'business';
  const specs = [];
  if (business) specs.push({ id: 'sub-company', key: 'companyName', label: '상호(사업자명)', ask: '상호를' });
  specs.push({ id: 'sub-name', key: 'name', label: '성명', ask: '성명을', minLength: 2 });
  if (business) {
    specs.push({ id: 'sub-biz', key: 'bizNumber', label: '사업자등록번호', ask: '사업자등록번호 10자리를', digits: 10 });
  } else {
    specs.push({ id: 'sub-res', key: 'residentId', label: '주민등록번호', ask: '주민등록번호 13자리를', digits: 13 });
  }
  specs.push({
    id: 'sub-address',
    key: 'address',
    label: business ? '사업장 주소' : '주소(사업장이 없으면 자택)',
    ask: business ? '사업장 주소를' : '주소(사업장이 없으면 자택 주소)를',
    minLength: 5,
  });
  specs.push({ id: 'sub-phone', key: 'phone', label: '연락처', ask: '연락처를', minDigits: 9 });
  // v2.34.0 — 완료된 계약서 PDF를 받을 본인 이메일(직접 입력)
  specs.push({ id: 'staff-email', key: 'email', label: '계약서 받을 이메일', ask: '계약서를 받을 이메일을', email: true });
  return specs;
}

/** 그 칸이 제대로 채워졌는가. */
function specFilled(spec, value) {
  const text = String(value == null ? '' : value).trim();
  if (!text) return false;
  if (spec.email) return /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(text);
  if (spec.digits) return onlyDigits(text).length === spec.digits;
  if (spec.minDigits) return onlyDigits(text).length >= spec.minDigits;
  if (spec.minLength) return text.length >= spec.minLength;
  return true;
}

/** 비어 있는(또는 형식이 모자란) 필수 칸 목록 — 정해진 순서대로. */
function missingStaffSpecs(contract, read) {
  return staffRequiredSpecs(contract)
    .map((spec) => ({ spec, value: read(spec) }))
    .filter((row) => !specFilled(row.spec, row.value));
}

/** 저장된 계약서 값 기준으로 빈 필수 칸. */
function missingFromContract(contract) {
  return missingStaffSpecs(contract, (spec) => contract[spec.key]);
}

/** 지금 화면에 입력된 값 기준으로 빈 필수 칸(입력칸이 없으면 저장된 값). */
function missingFromForm(contract) {
  return missingStaffSpecs(contract, (spec) => {
    const input = modal ? $(`#${spec.id}`, modal) : null;
    return input ? input.value : contract[spec.key];
  });
}

/** 화면에 보여 줄 짧은 값 — 주민번호·사업자번호는 그대로(계약서이므로 마스킹하지 않음). */
function gateValueText(contract, spec) {
  const value = String(contract[spec.key] || '').trim();
  return value;
}

/**
 * 서명 전 확인 카드 — 빈 필수 항목 목록 + (직원 화면에서는) 동의 체크.
 *  대표 화면에서는 빈 항목을 목록으로만 보여 줍니다.
 */
function staffGateHtml(contract, { editable }) {
  const specs = staffRequiredSpecs(contract);
  const missing = new Set(missingFromContract(contract).map((row) => row.spec.id));
  const business = contract.settlementType === 'business';
  const signed = contract.status === 'signed';
  const rows = specs
    .map((spec) => {
      const empty = missing.has(spec.id);
      return `
        <li class="doc-gate__item${empty ? ' is-empty' : ''}" data-gate-item="${esc(spec.id)}">
          <span class="doc-gate__mark" aria-hidden="true">${empty ? '□' : '☑'}</span>
          <span class="doc-gate__label">${esc(spec.label)}</span>
          <span class="doc-gate__value">${empty ? '미입력' : esc(gateValueText(contract, spec))}</span>
        </li>`;
    })
    .join('');
  const head = editable ? '계약서 확인 — ① 동의 · ② 개인정보 동의 · ③ 서명' : `필수 항목 ${missing.size}개가 비어 있습니다`;
  const note = editable
    ? business
      ? '사업자 정산입니다. 상호 · 사업자등록번호 · 사업장 주소를 대표가 확인해 채웁니다. 비어 있으면 본인 서류(사업자등록증)를 올려 채우거나 대표에게 알려 주세요.'
      : '사업자등록증이 없으면 주민등록번호와 주소(사업장이 없으면 자택 주소)가 필요합니다. 비어 있으면 본인 서류(신분증)를 올려 채우거나 대표에게 알려 주세요.'
    : contract.status === 'void'
      ? '무효 처리된 계약서입니다. 이 문서는 보관용이고, 새 초안에서 서명합니다.'
      : signed
        ? '이미 체결된 계약서인데 아래 항목이 비어 있습니다. 대표가 [계약서 무효 처리] 후 새 계약서로 다시 서명받아야 합니다.'
        : '이 칸들은 대표(최고관리자)가 채웁니다. 직원 화면에서는 고칠 수 없고, 서류를 올리면 그 값으로 채워집니다.';
  return `
    <section class="doc-gate${missing.size ? ' has-missing' : ''}" data-doc-gate>
      <h2 class="doc-gate__title">${esc(head)}</h2>
      <p class="doc-gate__note">${esc(note)}</p>
      ${
        editable
          ? `<ol class="doc-gate__steps">
               <li data-gate-step="consent"><span class="doc-gate__step-no">①</span> 계약서 내용 동의 <em class="doc-gate__step-state" data-gate-step-state>미완료</em></li>
               <li data-gate-step="privacy"><span class="doc-gate__step-no">②</span> 개인정보 활용 동의 <em class="doc-gate__step-state" data-gate-step-state>미완료</em></li>
               <li data-gate-step="sign"><span class="doc-gate__step-no">③</span> 전자서명(손글씨) <em class="doc-gate__step-state" data-gate-step-state>미완료</em></li>
             </ol>`
          : `<ul class="doc-gate__list">
               ${rows}
             </ul>`
      }
      ${
        editable
          ? `<label class="doc-gate__email" for="staff-email">
               <span class="doc-gate__email-label">계약서 받을 이메일 <span class="req">*</span></span>
               <input class="input" id="staff-email" type="email" inputmode="email" autocomplete="email"
                 value="${esc(contract.email || '')}" placeholder="name@example.com">
               <span class="tiny muted">작성 완료되면 이 주소로 계약서 PDF를 보내 드립니다. 본인이 직접 적어 주세요.</span>
             </label>`
          : ''
      }
      ${
        editable
          ? `<label class="doc-gate__consent" for="staff-consent">
               <input type="checkbox" id="staff-consent" data-staff-consent>
               <span class="doc-gate__consent-text">
                 <strong>위 계약 내용을 모두 확인하였으며 이에 동의합니다. (필수 ①)</strong>
                 <em>이 칸을 체크해야 확인을 보낼 수 있습니다.</em>
               </span>
             </label>
             <label class="doc-gate__consent" for="staff-privacy">
               <input type="checkbox" id="staff-privacy" data-staff-privacy>
               <span class="doc-gate__consent-text">
                 <strong>개인정보 활용에 동의합니다. (필수 ②)</strong>
                 <em>계약 체결 · 정산 · 본인 확인을 위해 성명 · 연락처 · 주소 · 계좌 · 계약 내용을 보관 · 이용하는 데 동의합니다.</em>
               </span>
             </label>
             <p class="tiny muted doc-gate__order">① 계약서 내용 동의 · ② 개인정보 활용 동의 · ③ 전자서명 — 세 가지를 모두 마쳐야 [확인 보내기]가 전송됩니다. 확인을 보내면 대표에게 체결 알림(작성 위치 · 시간 · 기기 · 폰 번호)이 함께 발송됩니다.</p>
             <details class="settings"${missing.size ? ' open' : ''}>
               <summary>계약서에 꼭 들어가야 하는 항목 (${specs.length}개${missing.size ? ` · 비어 있음 ${missing.size}개` : ' · 모두 채워짐'})</summary>
               <ul class="doc-gate__list">${rows}</ul>
             </details>`
          : ''
      }
      <p class="doc-gate__alert" data-doc-gate-alert hidden></p>
    </section>`;
}

/** 계약서 시트 안에서 빈 칸 표시를 지금 입력값에 맞춰 다시 칠합니다. */
function paintGate(contract) {
  const specs = staffRequiredSpecs(contract);
  const missing = new Set();
  specs.forEach((spec) => {
    const input = modal ? $(`#${spec.id}`, modal) : null;
    const value = input ? input.value : contract[spec.key];
    const empty = !specFilled(spec, value);
    if (empty) missing.add(spec.id);
    const item = modal ? $(`[data-gate-item="${spec.id}"]`, modal) : null;
    if (!item) return;
    item.classList.toggle('is-empty', empty);
    const mark = item.querySelector('.doc-gate__mark');
    if (mark) mark.textContent = empty ? '□' : '☑';
    const out = item.querySelector('.doc-gate__value');
    if (out) out.textContent = empty ? '미입력' : String(value || '').trim();
  });
  const gate = modal ? $('[data-doc-gate]', modal) : null;
  if (gate) gate.classList.toggle('has-missing', missing.size > 0);
  paintSteps();
  // 모두 채웠으면 지난번 안내 문구는 지웁니다.
  if (!missing.size) setGateAlert('');
  return missing;
}

/** v2.37.0 — 동의 2종 · 서명의 완료 여부를 ① ② ③ 옆에 바로 보여 줍니다. */
function paintSteps() {
  if (!modal) return;
  const consent = $('#staff-consent', modal);
  const privacy = $('#staff-privacy', modal);
  const pad = $('[data-signature-pad]', modal);
  const mark = (step, done) => {
    const item = modal.querySelector(`[data-gate-step="${step}"]`);
    if (!item) return;
    item.classList.toggle('is-done', !!done);
    const state = item.querySelector('[data-gate-step-state]');
    if (state) state.textContent = done ? '완료' : '미완료';
  };
  mark('consent', consent && consent.checked);
  mark('privacy', privacy && privacy.checked);
  mark('sign', pad && pad.dataset.signed === 'true');
}

/** 안내할 칸을 화면 가운데로 올리고 빨간 테두리 · 포커스를 줍니다. */
function pointAtField(target) {
  if (!target || !modal) return;
  modal.querySelectorAll('.is-need-input').forEach((el) => el.classList.remove('is-need-input'));
  const field = target.closest('.doc-input') || target;
  field.classList.add('is-need-input');
  try {
    field.scrollIntoView({ block: 'center', behavior: 'smooth' });
  } catch (error) {
    try {
      field.scrollIntoView();
    } catch (ignored) {
      /* 무시 */
    }
  }
  // 서명 창·키보드가 앞을 막아도 위치를 잃지 않게 포커스는 잠시 뒤에 줍니다.
  setTimeout(() => {
    try {
      if (typeof field.focus === 'function') field.focus({ preventScroll: true });
    } catch (error) {
      /* 무시 */
    }
  }, 260);
}

/** 카드 안의 안내줄(토스트가 사라진 뒤에도 남는 문구). */
function setGateAlert(text) {
  const box = modal ? $('[data-doc-gate-alert]', modal) : null;
  if (!box) return;
  box.hidden = !text;
  box.textContent = text || '';
}

/** UTC ISO 시각을 한국 시간(YYYY-MM-DD HH:MM)으로 — 이력 · 처리 시각 표시용. */
function kstStamp(value) {
  const raw = String(value || '');
  const time = new Date(raw).getTime();
  if (!Number.isFinite(time)) return raw.slice(0, 16).replace('T', ' ');
  return new Date(time + 9 * 60 * 60 * 1000).toISOString().slice(0, 16).replace('T', ' ');
}

/** v2.37.0 — 별첨 업장 = 계약서 siteIds + 직원 계정에 배정된 업장(중복 제거). */
export function mergeAnnexSiteIds(contractSiteIds = [], assignedSiteIds = []) {
  const out = [];
  for (const id of [...(contractSiteIds || []), ...(assignedSiteIds || [])]) {
    const value = String(id == null ? '' : id).trim();
    if (value && !out.includes(value)) out.push(value);
  }
  return out;
}

/** 계약서 작성 시각 — 한국 시간(YYYY-MM-DD HH:mm:ss KST). */
export function kstAuditStamp(date = new Date()) {
  const when = date instanceof Date ? date : new Date(date);
  const time = when.getTime();
  if (!Number.isFinite(time)) return '';
  const kst = new Date(time + 9 * 60 * 60 * 1000);
  const pad = (value) => String(value).padStart(2, '0');
  return `${kst.getUTCFullYear()}-${pad(kst.getUTCMonth() + 1)}-${pad(kst.getUTCDate())} ${pad(kst.getUTCHours())}:${pad(
    kst.getUTCMinutes(),
  )}:${pad(kst.getUTCSeconds())} KST`;
}

/**
 * v2.37.0 — 폰 기종 · OS · 브라우저를 userAgent( · userAgentData) 에서 읽습니다.
 *  예) "Mozilla/5.0 (Linux; Android 14; SM-S918N Build/...) ... Chrome/131"
 *      → { deviceModel: 'SM-S918N(Samsung)', os: 'Android 14', browser: 'Chrome 131' }
 */
export function describeDevice(userAgent = '', uaData = null) {
  const ua = String(userAgent || '');
  const brandOfModel = (model) => {
    if (/^(SM|GT|SCH|SHV|SAMSUNG)/i.test(model)) return 'Samsung';
    if (/^(Pixel)/i.test(model)) return 'Google';
    if (/^(LM-|LGE)/i.test(model)) return 'LG';
    if (/^(XT|moto)/i.test(model)) return 'Motorola';
    if (/^(CPH|PCE|LE2|RMX)/i.test(model)) return 'OPPO/Realme';
    if (/^(M20|221|22|23|24)\d{2}/.test(model)) return 'Xiaomi';
    return '';
  };
  let os = '';
  let deviceModel = '';
  let device = '';
  if (/Android/i.test(ua)) {
    const version = /Android\s+([\d.]+)/i.exec(ua);
    os = `Android${version ? ` ${version[1]}` : ''}`;
    const parts = /Android\s+[\d.]+;\s*([^;)]+)/i.exec(ua);
    if (parts && parts[1]) {
      // 언어 토큰(ko-kr) · wv 를 걸러 내고, 기종명만 남깁니다.
      const tokens = parts[1]
        .split(';')
        .map((token) => token.trim())
        .filter((token) => token && !/^[a-z]{2}-[a-z]{2}$/i.test(token) && !/^wv$/i.test(token));
      const raw = (tokens.pop() || '').replace(/\s+Build\/.*$/i, '').trim();
      if (raw) deviceModel = raw;
    }
    device = deviceModel ? `${deviceModel}${brandOfModel(deviceModel) ? `(${brandOfModel(deviceModel)})` : ''}` : 'Android 폰';
  } else if (/iPhone/i.test(ua)) {
    const version = /OS\s+(\d+[_.\d]*)\s+like\s+Mac/i.exec(ua);
    os = `iOS${version ? ` ${version[1].replace(/_/g, '.')}` : ''}`;
    deviceModel = 'iPhone';
    device = 'Apple iPhone';
  } else if (/iPad/i.test(ua)) {
    const version = /OS\s+(\d+[_.\d]*)\s+like\s+Mac/i.exec(ua);
    os = `iPadOS${version ? ` ${version[1].replace(/_/g, '.')}` : ''}`;
    deviceModel = 'iPad';
    device = 'Apple iPad';
  } else if (/Windows NT 10\.0/i.test(ua)) {
    os = 'Windows 10/11';
    device = 'Windows PC';
  } else if (/Windows/i.test(ua)) {
    os = 'Windows';
    device = 'Windows PC';
  } else if (/Macintosh|Mac OS X/i.test(ua)) {
    const version = /Mac OS X\s+(\d+[_.\d]*)/i.exec(ua);
    os = `macOS${version ? ` ${version[1].replace(/_/g, '.')}` : ''}`;
    device = 'Mac';
  } else if (/Linux/i.test(ua)) {
    os = 'Linux';
    device = 'Linux PC';
  } else {
    device = '알 수 없는 기기';
  }
  const browser = /SamsungBrowser\/([\d.]+)/.test(ua)
    ? `Samsung Internet ${/SamsungBrowser\/([\d.]+)/.exec(ua)[1]}`
    : /Edg\/([\d.]+)/.test(ua)
      ? `Edge ${/Edg\/([\d.]+)/.exec(ua)[1]}`
      : /Chrome\/([\d.]+)/.test(ua)
        ? `Chrome ${/Chrome\/([\d.]+)/.exec(ua)[1]}`
        : /Firefox\/([\d.]+)/.test(ua)
          ? `Firefox ${/Firefox\/([\d.]+)/.exec(ua)[1]}`
          : /Version\/([\d.]+).*Safari/.test(ua)
            ? `Safari ${/Version\/([\d.]+)/.exec(ua)[1]}`
            : '';
  // Chrome 계열은 userAgentData 의 모델명이 더 정확합니다(예: 'SM-S918N').
  const dataModel = uaData && typeof uaData === 'object' ? String(uaData.model || '').trim() : '';
  if (dataModel && dataModel !== '') {
    deviceModel = dataModel;
    device = `${dataModel}${brandOfModel(dataModel) ? `(${brandOfModel(dataModel)})` : ''}`;
  }
  return { device, deviceModel, os, browser };
}

const GEO_REASON = {
  '1': '위치 권한이 거부되었습니다',
  '2': '위치를 확인할 수 없습니다(GPS 신호 없음)',
  '3': '위치 확인 시간이 초과되었습니다',
};

/** 위치 한 번 — 권한 거부 · 미지원도 사유를 남기고 서명은 계속합니다. */
async function collectLocation(maxMs = 8000) {
  const nav = typeof navigator !== 'undefined' ? navigator : null;
  const geo = nav && nav.geolocation;
  if (!geo || typeof geo.getCurrentPosition !== 'function') {
    return { status: 'unsupported', error: '이 기기·브라우저에서는 위치를 받을 수 없습니다.' };
  }
  return await new Promise((resolve) => {
    let settled = false;
    const done = (value) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(value);
    };
    const timer =
      typeof setTimeout === 'function'
        ? setTimeout(() => done({ status: 'timeout', error: '위치 확인 시간이 초과되었습니다.' }), maxMs)
        : null;
    try {
      geo.getCurrentPosition(
        (position) => {
          const coords = (position && position.coords) || {};
          done({
            status: 'ok',
            lat: Number(coords.latitude),
            lng: Number(coords.longitude),
            accuracy: Number(coords.accuracy) || null,
          });
        },
        (error) => {
          const code = String((error && error.code) || '');
          done({ status: 'denied', error: GEO_REASON[code] || (error && error.message) || '위치를 받지 못했습니다.' });
        },
        { enableHighAccuracy: true, timeout: Math.max(3000, maxMs - 500), maximumAge: 60000 },
      );
    } catch (error) {
      done({ status: 'error', error: (error && error.message) || '위치를 받지 못했습니다.' });
    }
  });
}

/**
 * v2.37.0 — 직원이 [확인 보내기]를 누를 때 자동으로 모으는 작성 증적.
 *  · 위치: 위도 · 경도 · 정확도(권한 거부·미지원이면 사유)
 *  · 시간: 한국 시간(YYYY-MM-DD HH:mm:ss KST)
 *  · 기기: userAgent / userAgentData 에서 기종 · OS
 *  · 폰 번호: 로그인한 직원 계정의 전화번호
 *  위치는 기기 안에서만 읽고 외부 지도 서비스로 보내지 않습니다(지도는 좌표 링크로만).
 */
async function collectSignAudit({ contract, session } = {}) {
  const at = new Date();
  const nav = typeof navigator !== 'undefined' ? navigator : {};
  const device = describeDevice(nav.userAgent || '', nav.userAgentData || null);
  const geo = await collectLocation(8000);
  const account = (session && session.account) || {};
  const phone =
    contract.phone || account.phonePretty || account.phone || (session && (session.phonePretty || session.phone)) || '';
  return {
    at: at.toISOString(),
    kst: kstAuditStamp(at),
    lat: Number.isFinite(geo.lat) ? geo.lat : null,
    lng: Number.isFinite(geo.lng) ? geo.lng : null,
    accuracy: Number.isFinite(geo.accuracy) ? geo.accuracy : null,
    geoStatus: geo.status,
    geoError: geo.error || '',
    device: device.device || '',
    deviceModel: device.deviceModel || '',
    os: device.os || '',
    browser: device.browser || '',
    phone,
    name: contract.name || (session && session.name) || '',
    accountId: (session && session.accountId) || contract.accountId || '',
    ua: nav.userAgent || '',
  };
}

/** 증적 한 줄 요약 — 화면 · 메일에 같은 문구를 씁니다. */
export function auditWhereText(audit) {
  const row = audit || {};
  if (Number.isFinite(row.lat) && Number.isFinite(row.lng)) {
    const acc = Number.isFinite(row.accuracy) ? ` (정확도 ±${Math.round(row.accuracy)}m)` : '';
    return `위도 ${row.lat.toFixed(6)}, 경도 ${row.lng.toFixed(6)}${acc}`;
  }
  if (row.geoStatus === 'denied') return `위치 권한 거부 — ${row.geoError || '사용자가 허용하지 않았습니다'}`;
  if (row.geoStatus === 'unsupported') return '위치 미지원 기기 — 좌표 기록 없음';
  if (row.geoStatus === 'timeout') return `위치 확인 실패(시간 초과)${row.geoError ? ` — ${row.geoError}` : ''}`;
  return row.geoError ? `위치 확인 실패 — ${row.geoError}` : '위치 기록 없음';
}

export function auditMapUrl(audit) {
  if (!audit || !Number.isFinite(audit.lat) || !Number.isFinite(audit.lng)) return '';
  return `https://map.naver.com/p?c=${audit.lng},${audit.lat},16`;
}

/** 메일 본문에 넣을 증적 줄 — 대표가 한 줄씩 바로 읽습니다. */
export function signAuditLines(audit) {
  if (!audit) return [];
  const lines = [
    `· 작성 시간(KST) : ${audit.kst || '-'}`,
    `· 작성 위치 : ${auditWhereText(audit)}`,
    `· 휴대폰 기종 : ${[audit.deviceModel || audit.device, audit.os, audit.browser].filter(Boolean).join(' · ') || '-'}`,
    `· 폰 번호 : ${audit.phone || '-'}`,
  ];
  const map = auditMapUrl(audit);
  if (map) lines.push(`· 지도 : ${map}`);
  return lines;
}

/** 대표 화면 — 계약서에 남은 작성 증적. */
function signAuditHtml(contract) {
  const audit = contract && contract.signAudit;
  if (!audit) return '';
  const map = auditMapUrl(audit);
  return `
    <section class="doc__manage" data-sign-audit="${esc(contract.id || '')}">
      <div class="doc__manage-head">
        <h3>계약서 작성 증적</h3>
        <span class="badge badge--done">자동 기록</span>
      </div>
      <dl class="kv kv--left">
        <dt>작성 시간</dt><dd>${esc(audit.kst || '-')}</dd>
        <dt>작성 위치</dt><dd>${esc(auditWhereText(audit))}${map ? ` · <a class="link-btn" href="${esc(map)}" target="_blank" rel="noopener">지도 열기</a>` : ''}</dd>
        <dt>폰 기종</dt><dd>${esc([audit.deviceModel || audit.device, audit.os, audit.browser].filter(Boolean).join(' · ') || '-')}</dd>
        <dt>폰 번호</dt><dd>${esc(audit.phone || '-')}</dd>
        <dt>동의</dt><dd>계약 내용 ${contract.consentAt ? '동의' : '기록 없음'} · 개인정보 ${contract.privacyConsentAt ? '동의' : '기록 없음'}</dd>
      </dl>
    </section>`;
}

/** 대표 수정 판 — 금액 · 기간 · 계좌 · 별첨은 최고관리자만 고칩니다(v2.37.0). */
function staffAdminEditHtml(contract, sites = []) {
  if (!contract || contract.status === 'signed' || contract.status === 'void') return '';
  const picked = new Set(contract.siteIds || []);
  return `
    <section class="doc__manage" data-staff-admin-edit="${esc(contract.id || '')}">
      <div class="doc__manage-head">
        <h3>대표 수정 — 금액 · 기간 · 계좌 · 별첨</h3>
        <span class="badge badge--done">최고관리자 전용</span>
      </div>
      <p class="hint">직원 화면은 읽기 전용입니다. 계약 금액 · 기간 · 계좌 · 별첨 업장은 여기서 대표가 정합니다.</p>
      <div class="field-grid">
        <div class="field"><label for="adm-amount">월 도급금액 (원)</label>
          <input class="input" id="adm-amount" type="number" inputmode="numeric" min="0" step="10000" value="${esc(
            contract.monthlyAmount ? String(contract.monthlyAmount) : '',
          )}" placeholder="예: 1430000"></div>
        <div class="field"><label for="adm-start">계약 시작일</label>
          <input class="input" id="adm-start" type="date" value="${esc(contract.startDate || '')}"></div>
        <div class="field"><label for="adm-end">계약 종료일</label>
          <input class="input" id="adm-end" type="date" value="${esc(contract.endDate || '')}"></div>
        <div class="field"><label for="adm-bank">은행</label>
          <input class="input" id="adm-bank" type="text" value="${esc(contract.bankName || '')}" placeholder="예: 카카오뱅크"></div>
        <div class="field"><label for="adm-account">계좌번호</label>
          <input class="input" id="adm-account" type="text" inputmode="numeric" value="${esc(contract.bankAccount || '')}" placeholder="예: 3333-15-4406523"></div>
        <div class="field"><label for="adm-holder">예금주</label>
          <input class="input" id="adm-holder" type="text" value="${esc(contract.accountHolder || '')}" placeholder="예금주"></div>
        <div class="field"><label for="adm-hours">작업시간</label>
          <input class="input" id="adm-hours" type="text" value="${esc(contract.workHours || '')}" placeholder="예: 2시간 30분"></div>
        <div class="field"><label for="adm-scope">업무 범위</label>
          <input class="input" id="adm-scope" type="text" value="${esc(contract.scope || '')}" placeholder="예: 사무실 · 화장실 · 탕비실"></div>
      </div>
      <details class="settings"><summary>별첨 업장 ${picked.size}곳 바꾸기</summary>
        <div class="nsc-sites">
          ${(sites || [])
            .map(
              (site) => `<label class="nsc-site"><input type="checkbox" data-adm-site="${esc(site.id)}" ${
                picked.has(site.id) ? 'checked' : ''
              }> ${esc(site.name)}</label>`,
            )
            .join('') || '<span class="tiny muted">업장을 불러오지 못했습니다.</span>'}
        </div>
      </details>
      <button class="btn btn--primary btn--sm" type="button" data-doc-action="save-staff-fields">저장 (계약 내용 · 금액 · 기간 · 별첨)</button>
      <p class="hint">저장하면 바뀐 항목이 계약 이력에 남고, 직원 화면에도 그대로 보입니다.</p>
    </section>`;
}

/** v2.33.0 — 체결본 무효 처리 패널 (대표 화면). 서명본은 지우지 않고 증빙으로 남깁니다. */
function staffVoidPanelHtml(contract) {
  if (contract.status === 'signed') {
    return `
      <section class="doc__manage" data-staff-void="${esc(contract.id)}">
        <div class="doc__manage-head">
          <h3>계약서 무효 처리 (대표)</h3>
          <span class="badge badge--done">체결 완료</span>
        </div>
        <p class="hint">주민등록번호 · 자택주소처럼 <strong>필수 항목이 빈 채로 체결</strong>됐다면, 이 체결본을 <strong>무효</strong>로 보관하고 같은 조건의 <strong>새 계약서</strong>로 다시 서명받습니다. 기존 서명 · 기록은 지우지 않고 증빙으로 보존합니다.</p>
        <div class="field">
          <label for="staff-void-reason">무효 사유 <span class="req">*</span></label>
          <input class="input" id="staff-void-reason" data-void-reason="staff" placeholder="예: 주민등록번호 · 자택주소 없이 체결되어 다시 작성">
        </div>
        <button class="btn btn--danger btn--sm" type="button" data-doc-action="void-staff">무효 처리하고 새 계약서 만들기</button>
        <p class="hint">새 초안은 직원에게 자동으로 보내지 않습니다. 대표가 확인한 뒤 [직원에게 계약서 발송]을 눌러 주세요.</p>
      </section>`;
  }
  if (contract.status === 'void') {
    return `
      <section class="doc__manage" data-staff-void="${esc(contract.id)}">
        <div class="doc__manage-head">
          <h3>무효 처리된 계약서</h3>
          <span class="badge badge--wait">무효</span>
        </div>
        <dl class="kv kv--left">
          <dt>무효 사유</dt><dd>${esc(contract.voidReason || '-')}</dd>
          <dt>처리</dt><dd>${esc(contract.voidedByName || '대표')} · ${esc(kstStamp(contract.voidedAt))}</dd>
          <dt>기존 서명</dt><dd>${esc(fmtDateDot(contract.signedDate) || '기록 없음')} — 서명 이미지 · 이력은 증빙으로 보존</dd>
          <dt>새 계약서</dt><dd>${esc(contract.replacedByNo || '없음')}</dd>
        </dl>
        ${contract.replacedById ? `<button class="btn btn--primary btn--sm" type="button" data-doc-action="open-replacement">새 초안 ${esc(contract.replacedByNo || '')} 열기</button>` : ''}
      </section>`;
  }
  return '';
}

export async function openStaffContractSheet(staffId, options = {}) {
  const role = options.role || 'admin';
  const reload = options.onChanged || (() => {});
  const viewer = await getSession().catch(() => null);
  // v2.37.0 — 대표와 직원이 서로 다른 캐시를 보지 않도록 서버 최신본을 먼저 받아 옵니다.
  //  (계약서 본문 · 금액 · 별첨 업장의 도급금액까지 서버 값으로 맞춘 뒤에 그립니다.)
  await store.refreshFromServer({ force: true }).catch(() => null);
  let contract = null;
  try {
    // 직원은 본인 계약서만 — 다른 직원의 계약서(급여·주민번호)는 열리지 않습니다.
    contract = await store.getStaffContract(staffId, { actor: viewer && viewer.role === 'leader' ? viewer : null });
  } catch (error) {
    toast(error && error.message ? error.message : '내 계약서만 열 수 있습니다.', { tone: 'error' });
    return;
  }
  if (!contract) {
    toast('직원 계약서를 찾을 수 없습니다.', { tone: 'error' });
    return;
  }
  // 별첨은 계약서의 siteIds + 직원 계정에 배정된 업장을 합쳐 그립니다(v2.37.0 — 실제로 그 합친 목록을 불러옵니다).
  let annexSiteIds = mergeAnnexSiteIds(contract.siteIds || []);
  if (contract.accountId) {
    const account = await store.getAccount(contract.accountId).catch(() => null);
    annexSiteIds = mergeAnnexSiteIds(contract.siteIds || [], (account && account.assignedSiteIds) || []);
  }
  // 업장은 원본(raw)으로 읽어 최신 도급금액(subcontractAmount)을 그대로 씁니다.
  const sites = (
    await Promise.all(annexSiteIds.map((id) => store.getSite(id, { raw: true }).catch(() => null)))
  ).filter(Boolean);
  const siteNames = annexSiteIds
    .map((id) => (sites.find((site) => site.id === id) || {}).name)
    .filter(Boolean);
  const meta = STAFF_TYPES[contract.employmentType] || STAFF_TYPES.freelancer;

  /**
   * v2.32.0 — 서명·체결 직전 검사.
   *  ① 비어 있는 필수 칸(정해진 순서) → 그 칸으로 스크롤·포커스 + “OO을 입력해 주세요”
   *  ② “위 계약 내용에 동의합니다” 체크 → 안 했으면 동의 칸으로 안내
   *  둘 다 통과해야만 서명·체결로 넘어갑니다.
   */
  function checkStaffGate() {
    const missing = missingFromForm(contract);
    paintGate(contract);
    if (missing.length) {
      const first = missing[0].spec;
      const labels = missing.map((row) => row.spec.label);
      const hasValue = String(missing[0].value == null ? '' : missing[0].value).trim() !== '';
      const head = hasValue ? `${first.ask} 정확히 입력해 주세요.` : `${first.ask} 입력해 주세요.`;
      setGateAlert(
        `입력이 필요한 항목 ${missing.length}개 — ${labels.join(', ')}. ${first.ask} 먼저 입력해 주세요.${
          role === 'staff' ? ' 본인 서류(신분증 · 사업자등록증 · 통장 사본)를 올리면 그 값으로 채워집니다.' : ''
        }`,
      );
      toast(
        missing.length > 1 ? `${head} (비어 있는 항목 ${missing.length}개: ${labels.join(', ')})` : head,
        { tone: 'error', duration: 8000 },
      );
      const input = modal ? $(`#${first.id}`, modal) : null;
      // 직원 화면은 입력칸이 없으므로 서류 올리는 판으로 안내합니다.
      if (input) pointAtField(input);
      else if (role === 'staff') pointAtField(modal ? $('[data-self-fill]', modal) : null);
      return false;
    }
    // v2.34.0 — 통장 사본 계좌가 없으면 체결하지 않습니다(대표 지시: “그리고 통장 사본”).
    const accountTyped = String((modal && $('#sub-account', modal)?.value) || contract.bankAccount || '');
    if (onlyDigits(accountTyped).length < 8) {
      setGateAlert('통장 사본을 올려 계좌번호를 채워 주세요. 계좌가 없으면 대표에게 알려 주세요.');
      toast('통장 사본의 계좌번호가 필요합니다. [서류로 자동 채우기]에서 통장 사진을 올려 주세요.', { tone: 'error', duration: 9000 });
      pointAtField(modal ? $('[data-self-fill]', modal) : null);
      return false;
    }
    const consent = modal ? $('#staff-consent', modal) : null;
    if (!consent || !consent.checked) {
      setGateAlert('① 계약서 내용 동의에 체크해 주세요. 계약서를 읽고 맨 위/아래의 동의 칸을 누르면 됩니다.');
      toast('① 계약서 내용 동의에 체크해 주세요.', { tone: 'error', duration: 8000 });
      pointAtField(modal ? $('#staff-consent', modal) : consent);
      return false;
    }
    // v2.37.0 — 개인정보 활용 동의도 필수입니다(대표 지시).
    const privacy = modal ? $('#staff-privacy', modal) : null;
    if (!privacy || !privacy.checked) {
      setGateAlert('② 개인정보 활용 동의에 체크해 주세요. 계약 내용 동의 · 개인정보 동의 · 전자서명 세 가지가 모두 필요합니다.');
      toast('② 개인정보 활용 동의에 체크해 주세요.', { tone: 'error', duration: 8000 });
      if (privacy) pointAtField(privacy);
      return false;
    }
    setGateAlert('');
    return true;
  }

  active = {
    async onFile(file, kind) {
      if (contract.status === 'signed' || contract.status === 'void') return;
      if (role !== 'staff' && role !== 'admin') return;
      await fillFromDocFile({
        file,
        kind,
        contract,
        collection: 'staffContracts',
        actor: viewer && viewer.role === 'leader' ? viewer : viewer,
        viewer,
        redraw: async () => {
          contract = await store.getStaffContract(contract.id, { actor: viewer && viewer.role === 'leader' ? viewer : null }).catch(() => contract);
          draw();
        },
      });
    },
    async onAction(action) {
      if (action === 'save-contract-pdf') {
        await saveContractPdfNow({ contract, role });
        return;
      }
      if (action === 'send-contract-mail') {
        if (contract.status !== 'signed') {
          toast('서명이 끝난 계약서만 보낼 수 있습니다.', { tone: 'error' });
          return;
        }
        toast('계약서 PDF를 만들어 보내는 중입니다…', { duration: 4000 });
        try {
          const out = await sendSignedContract({ contract, collection: 'staffContracts', actor: viewer, role });
          toast(out.ok ? `계약서를 ${contract.email} 로 보냈습니다.` : `메일을 보내지 못했습니다 — ${out.message}`, {
            tone: out.ok ? 'default' : 'error',
            duration: 9000,
          });
          contract = await store.getStaffContract(contract.id, { actor: viewer && viewer.role === 'leader' ? viewer : null }).catch(() => contract);
          draw();
        } catch (error) {
          toast((error && error.message) || '메일을 보내지 못했습니다.', { tone: 'error', duration: 8000 });
        }
        return;
      }
      if (action === 'clear-sign') {
        const pad = $('[data-signature-pad]', modal);
        if (pad && pad.pad) pad.pad.clear();
        return;
      }
      if (action === 'save-staff-fields') {
        // v2.37.0 — 직원 화면은 읽기 전용 · 수정·저장은 최고관리자(대표)만.
        if (role !== 'admin' || contract.status === 'signed' || contract.status === 'void') {
          toast('계약서 수정은 대표(최고관리자)만 할 수 있습니다.', { tone: 'error' });
          return;
        }
        const readField = (id) => {
          const el = $(`#${id}`, modal);
          return el ? String(el.value || '').trim() : '';
        };
        const patch = {
          name: readField('sub-name') || contract.name,
          phone: readField('sub-phone') || contract.phone,
          address: readField('sub-address') || contract.address,
        };
        if (contract.settlementType === 'business') {
          patch.companyName = readField('sub-company') || contract.companyName;
          patch.bizNumber = readField('sub-biz') || contract.bizNumber;
        } else {
          patch.residentId = readField('sub-res') || contract.residentId;
        }
        // 금액 · 기간 · 계좌 · 작업시간 · 업무 범위 — 대표 수정 판에서 읽습니다.
        const amountText = readField('adm-amount');
        if (amountText !== '') {
          const amount = Number(amountText.replace(/[^0-9]/g, '')) || 0;
          const key =
            contract.employmentType === 'daily' ? 'dailyAmount' : contract.employmentType === 'parttime' ? 'hourlyAmount' : 'monthlyAmount';
          patch[key] = amount;
        }
        const startText = readField('adm-start');
        if (startText) patch.startDate = startText;
        const endText = readField('adm-end');
        if (endText) patch.endDate = endText;
        const bankName = readField('adm-bank');
        if (bankName) patch.bankName = bankName;
        const bankAccount = readField('adm-account');
        if (bankAccount) patch.bankAccount = bankAccount;
        const holder = readField('adm-holder');
        if (holder) patch.accountHolder = holder;
        const hours = readField('adm-hours');
        if (hours) patch.workHours = hours;
        const scope = readField('adm-scope');
        if (scope) patch.scope = scope;
        if (modal) {
          const boxes = Array.from(modal.querySelectorAll('[data-adm-site]'));
          if (boxes.length) {
            patch.siteIds = boxes.filter((box) => box.checked).map((box) => box.dataset.admSite).filter(Boolean);
          }
        }
        try {
          contract = await store.updateStaffContract(contract.id, patch, { actor: viewer });
          toast('계약서 내용을 저장했습니다. 바뀐 항목은 계약 이력에 남습니다.');
          await reload();
          draw();
        } catch (error) {
          toast((error && error.message) || '저장하지 못했습니다.', { tone: 'error', duration: 7000 });
        }
        return;
      }
      if (action === 'void-staff') {
        if (role !== 'admin') {
          toast('계약서 무효 처리는 대표만 할 수 있습니다.', { tone: 'error' });
          return;
        }
        const reasonInput = modal ? modal.querySelector('[data-void-reason="staff"]') : null;
        const reason = reasonInput ? String(reasonInput.value || '').trim() : '';
        if (!reason) {
          toast('무효 처리 사유를 적어 주세요.', { tone: 'error', duration: 7000 });
          if (reasonInput) pointAtField(reasonInput);
          return;
        }
        const ok = await confirmDialog({
          title: '이 계약서를 무효 처리할까요?',
          message: `${contract.no} 체결본은 ‘무효’로 보관되고(서명 · 기록 보존) 같은 조건의 새 초안이 만들어집니다.\n새 초안은 직원에게 아직 보내지 않습니다.`,
          confirmLabel: '무효 처리 · 새 초안',
          tone: 'danger',
        });
        if (!ok) return;
        try {
          const result = await store.voidStaffContract(contract.id, { reason, actor: viewer });
          const draftNo = result.draft ? result.draft.no : '';
          toast(`${contract.no} 무효 처리 완료 · 새 초안 ${draftNo} 를 만들었습니다.`, { duration: 9000 });
          contract = result.draft || result.contract;
          await reload();
          draw();
        } catch (error) {
          toast((error && error.message) || '무효 처리하지 못했습니다.', { tone: 'error', duration: 8000 });
        }
        return;
      }
      if (action === 'open-replacement') {
        if (!contract.replacedById) return;
        await openStaffContractSheet(contract.replacedById, { role, onChanged: reload });
        return;
      }
      if (action === 'annex-ack-yes' || action === 'annex-ack-no') {
        if (contract.status === 'signed' || contract.status === 'void') {
          toast('체결 · 무효 처리된 계약서는 확인 표시를 바꿀 수 없습니다.', { tone: 'error' });
          return;
        }
        const value = action === 'annex-ack-yes' ? 'yes' : 'no';
        // 같은 칸을 다시 누르면 체크를 취소합니다.
        const nextValue = contract.annexAck === value ? '' : value;
        try {
          contract = await store.updateStaffContract(
            contract.id,
            { annexAck: nextValue },
            { actor: viewer && viewer.role === 'leader' ? viewer : null },
          );
        } catch (error) {
          toast(error && error.message ? error.message : '확인 표시를 저장하지 못했습니다.', { tone: 'error' });
          return;
        }
        paintAnnexAck(nextValue);
        return;
      }
      if (action === 'send-staff') {
        contract = await store.sendStaffContract(contract.id, { actor: viewer });
        toast('직원에게 계약서를 보냈습니다. 직원관리방에서 서명할 수 있습니다.');
        await reload();
        draw();
        return;
      }
      if (action === 'sign-staff') {
        // v2.32.0 — 필수 항목 · 동의 확인 없이는 서명·체결로 넘어가지 않습니다.
        if (!checkStaffGate()) return;
        const pad = $('[data-signature-pad]', modal);
        if (!pad || !pad.pad || pad.pad.isEmpty()) {
          setGateAlert('③ 전자서명 — 서명 칸을 눌러 서명한 뒤 [확인 보내기]를 눌러 주세요.');
          toast('③ 전자서명 — 서명 칸을 눌러 서명해 주세요.', { tone: 'error', duration: 6000 });
          pointAtField(pad || $('[data-signature-pad]', modal));
          return;
        }
        const readField = (id) => {
          const el = $(`#${id}`, modal);
          return el ? String(el.value || '').trim() : '';
        };
        const profile = {
          name: readField('sub-name') || contract.name,
          phone: readField('sub-phone') || contract.phone,
          address: readField('sub-address') || contract.address,
        };
        if (contract.settlementType === 'business') {
          profile.companyName = readField('sub-company') || contract.companyName;
          profile.bizNumber = readField('sub-biz') || contract.bizNumber;
        } else {
          profile.residentId = readField('sub-res') || contract.residentId;
          if (contract.employmentType === 'contract') {
            profile.companyName = readField('sub-company') || contract.companyName;
          }
        }
        const account = readField('sub-account');
        if (account) {
          profile.bankAccount = account;
          profile.accountHolder = profile.name || contract.accountHolder;
        }
        // 동의 체크 시각 — 계약 이력에 함께 남깁니다.
        profile.consentAt = new Date().toISOString();
        // v2.37.0 — 개인정보 활용 동의 시각도 따로 남깁니다.
        profile.privacyConsentAt = new Date().toISOString();
        // v2.37.0 — 작성 위치 · 시간 · 폰 기종 · 폰 번호를 자동으로 모읍니다.
        toast('작성 위치 · 시간 · 기기를 확인하는 중입니다…', { duration: 3000 });
        const audit = await collectSignAudit({ contract, session: viewer });
        // v2.34.0 — 본인이 직접 적은 이메일 · 어떤 서류로 채웠는지
        profile.email = readField('staff-email') || contract.email;
        profile.docKind = contract.docKind;
        // 두 번 눌러 두 번 저장되지 않게 잠급니다.
        const button = modal.querySelector('[data-doc-action="sign-staff"]');
        if (button && button.dataset.busy === '1') return;
        if (button) {
          button.dataset.busy = '1';
          button.disabled = true;
          button.textContent = '보내는 중…';
        }
        let saved = null;
        try {
          contract = await store.signStaffContract(
            contract.id,
            {
              signature: pad.pad.toDataURL(),
              signAudit: audit,
              ...profile,
            },
            { actor: viewer && viewer.role === 'leader' ? viewer : null },
          );
          // v2.30.3 — 서버에 실제로 남았는지 확인한 뒤에 “완료”라고 말합니다.
          saved = await confirmServerSaved('staffContracts', contract.id, 'status', 'signed');
        } catch (error) {
          if (button) {
            button.dataset.busy = '';
            button.disabled = false;
            button.textContent = '확인 보내기';
          }
          toast((error && error.message) || '서명을 저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요.', { tone: 'error', duration: 7000 });
          return;
        }
        lastSignSave = { id: contract.id, ok: saved.ok, confirmed: saved.confirmed, mode: saved.mode, at: new Date().toISOString() };
        if (saved.confirmed) {
          toast(`서명 완료 — ${saved.message}`, { duration: 6000 });
        } else if (saved.ok) {
          toast(`서명을 저장했습니다. ${saved.message}`, { duration: 7000 });
        } else {
          toast(`이 기기에만 저장했습니다. 서버 반영 실패 — ${saved.message}`, { tone: 'error', duration: 9000 });
        }
        await reload();
        draw();
        // v2.34.0 — 체결 직후 그 이메일로 계약서 PDF를 보냅니다(발송 결과를 화면에 남깁니다).
        await autoMailAfterSign({
          collection: 'staffContracts',
          contract,
          actor: viewer || null,
          role: 'staff',
          redraw: async () => {
            contract = await store.getStaffContract(contract.id, { actor: viewer && viewer.role === 'leader' ? viewer : null }).catch(() => contract);
            draw();
          },
        });
      }
    },
  };

  function draw() {
    // v2.37.0 — 체결 · 무효 처리된 계약서는 잠금. 초안은 대표만 필수 정보 · 금액을 고칩니다.
    //  직원 화면은 읽기 전용입니다(동의 체크 · 서명만 가능).
    const preSign = contract.status !== 'signed' && contract.status !== 'void';
    const staffSign = role === 'staff' && contract.status === 'sent';
    const adminEdit = role === 'admin' && preSign;
    const editable = adminEdit;
    const actions =
      role === 'admin'
        ? [
            contract.status === 'draft' ? actionButton('직원에게 계약서 발송', 'send-staff') : '',
            contract.status === 'sent' ? '<p class="sheet-actions__note">직원 서명을 기다리는 중입니다.</p>' : '',
            adminEdit ? actionButton('필수 정보 저장', 'save-staff-fields', { tone: 'ghost' }) : '',
            contract.status === 'signed'
              ? '<p class="sheet-actions__note">체결 완료 — 빈 항목이 있으면 아래 [계약서 무효 처리]로 새 계약서를 만들어 다시 서명받습니다.</p>'
              : '',
            contract.status === 'void'
              ? '<p class="sheet-actions__note">무효 처리된 계약서입니다. 새 초안에서 다시 서명받아 주세요.</p>'
              : '',
          ]
            .filter(Boolean)
            .join('')
        : staffSign
          ? actionButton('확인 보내기', 'sign-staff')
          : contract.status === 'signed'
            ? `<p class="sheet-actions__note">체결 완료된 내 계약서입니다.${esc(saveNoteText(contract.id))}</p>`
            : contract.status === 'void'
              ? '<p class="sheet-actions__note">무효 처리된 계약서입니다. 대표가 새 계약서를 보내면 다시 서명할 수 있습니다.</p>'
              : contract.status === 'draft'
                ? '<p class="sheet-actions__note">대표가 계약서를 보내면 이 자리에서 서명할 수 있습니다.</p>'
                : '';

    renderSheet({
      title: `${meta.short} 계약서 · ${contract.name}${contract.status === 'void' ? ' (무효)' : ''}`,
      html:
        // v2.34.0 — 체결된 계약서는 맨 위에 작성 완료 판(계약번호 · 메일 · PDF).
        (role === 'staff' && contract.status === 'signed' ? contractCompletionHtml({ contract, role: 'staff' }) : '') +
        // v2.34.0 — 직원이 서류 사진으로 본인 칸을 직접 채우는 판.
        (staffSign
          ? selfFillPanelHtml({
              kinds: ['id_card', 'business_license', 'bankbook'],
              email: contract.email,
              docKind: contract.docKind,
              filled: {
                id_card: contract.docKind === 'id_card',
                business_license: contract.docKind === 'business_license',
                bankbook: !!contract.bankAccount,
              },
            })
          : '') +
        // v2.37.0 — 직원 화면은 세 가지(계약 내용 동의 · 개인정보 동의 · 서명)를 맨 위에서 바로 보게 합니다.
        (staffSign ? staffGateHtml(contract, { editable: true }) : '') +
        (staffSign
          ? `<div class="sheet-actions__pad">${signatureFieldTemplate(
              '내 전자서명 (을)',
              '서명 박스를 누르면 넓은 서명 창이 열립니다. 서명까지 마쳐야 [확인 보내기]가 전송됩니다.',
            )}</div>`
          : '') +
        // v2.33.0 — 대표가 긴 계약서를 끝까지 내리지 않아도 되게 무효 처리 패널을 맨 위에 둡니다.
        (role === 'admin' ? staffVoidPanelHtml(contract) : '') +
        // v2.37.0 — 금액 · 기간 · 계좌 · 별첨은 대표만 고칩니다(직원 화면은 읽기 전용).
        (role === 'admin' ? staffAdminEditHtml(contract, sites) : '') +
        // v2.37.0 — 체결 증적(작성 위치 · 시간 · 폰 기종 · 폰 번호).
        (role === 'admin' || (role === 'staff' && contract.status === 'signed') ? signAuditHtml(contract) : '') +
        (contract.employmentType === 'contract'
          ? subcontractSheetHtml(contract, {
              sites,
              editable,
            })
          : staffSheetHtml(contract, siteNames, { editable })) +
        // 서명 전 확인 카드(빈 항목). 직원 화면은 위에서 이미 그렸고,
        //  대표 화면에서는 비어 있는 항목이 있을 때만 보여 줍니다.
        (!staffSign && (adminEdit || missingFromContract(contract).length)
          ? staffGateHtml(contract, { editable: false })
          : ''),
      actions,
      afterMount: (box) => {
        const holder = $('[data-signature-pad]', box);
        if (holder) createSignatureField(holder);
        // 입력하는 대로 체크 표시(□ → ☑)를 바로 바꿉니다.
        //  (계약서 안의 입력칸은 확인 카드 바깥에 있어서, 시트 전체에서 input 을 받습니다.)
        if (box.__cvGateInput) {
          box.removeEventListener('input', box.__cvGateInput);
          box.removeEventListener('change', box.__cvGateInput);
        }
        box.__cvGateInput = () => paintGate(contract);
        box.addEventListener('input', box.__cvGateInput);
        box.addEventListener('change', box.__cvGateInput);
        // 서명이 들어가면 ③ 전자서명 옆의 '미완료'도 바로 '완료'로 바꿉니다.
        if (box.__cvStepObserver) box.__cvStepObserver.disconnect();
        if (holder && typeof MutationObserver === 'function') {
          box.__cvStepObserver = new MutationObserver(() => paintSteps());
          box.__cvStepObserver.observe(holder, { attributes: true, attributeFilter: ['data-signed'] });
        }
        paintSteps();
      },
    });
  }

  draw();
}

/* 키보드로 닫기 — 서명 창이 열려 있으면 서명 창만 닫습니다. */
if (typeof document !== 'undefined') {
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (signModal && !signModal.hidden) {
      closeSignModal();
      return;
    }
    if (modal && !modal.hidden) closeSheet();
  });
}
