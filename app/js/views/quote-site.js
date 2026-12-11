/**
 * views/quote-site.js — 1번 사이트: 견적서 · 계약서 (/quote/) — v2.27.0
 *
 * 고객사와 견적 미팅을 할 때 쓰는 사이트입니다. 대표(최고관리자)가 계정으로 들어와
 *   ① 고객사 정보(사업자등록증 첨부 · OCR 확인)
 *   ② 청소공정 · 주 · 평수로 견적가 계산(하도급비용할인 5% · 10%)
 *   ③ 표준 도급 계약서 확인 → 그 자리에서 고객 전자서명
 * 을 한 화면에서 끝냅니다. 계약이 체결되면 업장이 3번 관리자 사이트의 「신규 계약 접수」로
 * 들어가고, 대표가 도급가 · 매뉴얼을 정하고 [2번 어플에 등록]해야 2번 어플에 보입니다.
 *
 * 부관리자 · 일반 관리팀장 계정은 이 사이트를 쓸 수 없습니다(대표와 고객사 미팅 전용).
 * 3번 관리자 사이트(/admin/)로 가는 링크는 이 화면 어디에도 두지 않습니다.
 */

import { $, esc, toast, initLightbox, fmtWon } from '../ui.js';
import {
  store,
  QUOTE_FREQUENCIES,
  QUOTE_DISCOUNT_RATES,
  SHIFT_TYPES,
} from '../store.js';

const SHIFT_OPTIONS = [SHIFT_TYPES.day, SHIFT_TYPES.night];
import { getSession, loginAdmin, logout, prepareAuth } from '../auth.js';
import { preparePhoto } from '../photos.js';
import { ocrBizLicense, isValidBizNumber, formatBizNumber } from '../biz-license.js';
import { CATEGORY_META } from '../seed.js';
import { quoteDraftPricing, frequencyTextOf, processOptionsOf } from './quote-form.js';
import { openAgreementSheet, openQuoteSheet } from './quote-contract.js';

const BRAND = {
  name: '코리아 에코크린',
  homepage: 'https://koreaecoclean.github.io/',
  appUrl: '../app/',
};

const APP_BANNER = `
  <div class="quote-banners" data-quote-banners>
    <a class="quote-banner quote-banner--app" href="${esc(BRAND.appUrl)}">
      <span class="quote-banner__tag">2번</span>
      <span class="quote-banner__text">
        <strong>고객사 · 관리팀 어플</strong>
        <span>청소 보고서 · 사진 · 일정 · 비품 요청</span>
      </span>
      <span class="quote-banner__arrow" aria-hidden="true">→</span>
    </a>
    <a class="quote-banner quote-banner--home" href="${esc(BRAND.homepage)}" target="_blank" rel="noopener noreferrer">
      <span class="quote-banner__tag">홈</span>
      <span class="quote-banner__text">
        <strong>코리아 에코크린 홈페이지</strong>
        <span>회사 소개 · 서비스 안내 · 상담</span>
      </span>
      <span class="quote-banner__arrow" aria-hidden="true">→</span>
    </a>
  </div>`;

function blankForm() {
  return {
    company: '',
    siteName: '',
    bizNumber: '',
    ceoName: '',
    address: '',
    upjong: '',
    jongmok: '',
    contactName: '',
    contactPhone: '',
    taxEmail: '',
    category: 'office',
    pyeong: '',
    area: '',
    perWeek: 1,
    weekdays: '',
    workHours: '',
    // v2.39.0 — 근무 기준(주간 · 야간). 야간은 전날 저녁에 해도 완료예정일로 셉니다.
    shiftType: 'day',
    nightFrom: '18:00',
    startDate: todayISO(),
    months: 12,
    processes: [],
    customProcess: '',
    discountRate: 0,
    adjust: '',
    memo: '',
  };
}

function todayISO() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function createQuoteSiteView(container) {
  const state = {
    session: null,
    booted: false,
    busy: false,
    error: '',
    login: { phone: '', password: '' },
    form: blankForm(),
    biz: { ref: null, info: {}, busy: false, progress: 0, status: '', error: '', open: false },
    settings: null,
    presets: [],
    saved: null, // { siteId, siteName, quoteId, quoteNo, amount }
    result: null, // { siteName, agreementNo, signedAt }
    recent: [],
    mounted: false,
  };

  /* ---------------- 화면 ---------------- */

  function headerTemplate() {
    return `
      <header class="quote-header">
        <a class="quote-header__brand" href="./" aria-label="견적서 · 계약서 처음으로">
          <img src="../app/assets/logo.png" alt="" width="38" height="38" decoding="async">
          <span>
            <strong>${esc(BRAND.name)}</strong>
            <em>견적서 · 계약서</em>
          </span>
        </a>
        <div class="quote-header__right">
          ${
            state.session
              ? `<span class="quote-header__who">${esc(state.session.name)} 대표</span>
                 <button class="btn btn--quiet btn--sm" type="button" data-quote-action="logout">로그아웃</button>`
              : '<a class="btn btn--ghost btn--sm" href="#login">대표 로그인</a>'
          }
        </div>
      </header>`;
  }

  function landingTemplate() {
    return `
      <section class="quote-hero">
        <div class="quote-hero__text">
          <span class="eyebrow">견적 미팅 전용</span>
          <h1>견적서 · 계약서</h1>
          <p>현장 조건을 그 자리에서 견적서로 만들고, 사업자등록증을 확인한 뒤 표준 도급 계약서에 전자서명까지 한 화면에서 끝냅니다. 계약이 체결되면 담당 팀장 배정과 청소 매뉴얼을 거쳐 고객사 · 관리팀 어플에 등록됩니다.</p>
          <div class="quote-hero__steps">
            <div><span>1</span><strong>고객사 정보</strong><em>사업자등록증 첨부 · OCR 확인</em></div>
            <div><span>2</span><strong>견적서</strong><em>청소공정 · 주 1~7회 · 할인 5% / 10%</em></div>
            <div><span>3</span><strong>계약서 · 서명</strong><em>갑 직인 · 고객 전자서명</em></div>
          </div>
          <div class="btn-row">
            <a class="btn btn--primary" href="#login">대표 로그인 후 견적 시작</a>
            <a class="btn btn--quiet" href="${esc(BRAND.homepage)}" target="_blank" rel="noopener noreferrer">홈페이지 보기</a>
          </div>
          <p class="tiny muted">이 사이트는 대표(최고관리자)와 고객사 견적 미팅용입니다. 부관리자 · 관리팀 계정은 들어올 수 없습니다.</p>
        </div>
        <div class="quote-hero__art" aria-hidden="true">
          <img src="../app/assets/logo.png" alt="" width="180" height="180" decoding="async">
        </div>
      </section>
      ${APP_BANNER}
      ${loginTemplate()}`;
  }

  function loginTemplate() {
    return `
      <section class="panel auth-card" id="login">
        <span class="eyebrow">대표 로그인</span>
        <h2>최고관리자(대표)</h2>
        <p class="tiny muted">전화번호와 비밀번호로 들어옵니다. 견적 · 계약서는 대표만 만들 수 있습니다.</p>
        <form class="form" id="quote-login" novalidate>
          <div class="field">
            <label for="q-phone">전화번호</label>
            <input class="input" id="q-phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="010-0000-0000" value="${esc(state.login.phone)}">
          </div>
          <div class="field">
            <label for="q-password">비밀번호</label>
            <input class="input" id="q-password" type="password" autocomplete="current-password" placeholder="비밀번호">
          </div>
          ${state.error ? `<p class="field__error">${esc(state.error)}</p>` : ''}
          <button class="btn btn--primary btn--block" type="submit" ${state.busy ? 'disabled' : ''}>${state.busy ? '로그인 중…' : '로그인'}</button>
        </form>
      </section>`;
  }

  function categoryOptions() {
    return Object.entries(CATEGORY_META)
      .map(([key, meta]) => `<option value="${esc(key)}"${key === state.form.category ? ' selected' : ''}>${esc(meta.label)}</option>`)
      .join('');
  }

  function bizCardTemplate() {
    const biz = state.biz;
    const ref = biz.ref;
    const info = biz.info || {};
    const confirmed = Object.keys(info).some((key) => String(info[key] || '').trim());
    return `
      <section class="panel quote-card" data-quote-card="biz">
        <div class="section-head">
          <div><h2>① 고객사 정보</h2><p>사업자등록증을 첨부하면 사업자번호 · 상호 · 대표자 · 주소를 읽어 채웁니다</p></div>
          <span class="badge ${confirmed ? 'badge--done' : 'badge--wait'}">${confirmed ? '확인됨' : '입력 필요'}</span>
        </div>
        <div class="biz-license" data-biz-license>
          ${
            ref
              ? `<div class="biz-license__preview"><img src="${esc(store.photoThumbUrl(ref) || '')}" alt="사업자등록증" decoding="async"></div>`
              : ''
          }
          <div class="biz-license__actions">
            <label class="btn btn--primary btn--sm biz-license__btn">
              ${ref ? '사업자등록증 다시 올리기' : '📎 사업자등록증 첨부 · 읽기'}
              <input type="file" accept="image/*" hidden data-biz-file ${biz.busy ? 'disabled' : ''}>
            </label>
            <button class="btn btn--quiet btn--sm" type="button" data-biz-manual="1">직접 입력</button>
          </div>
          ${
            biz.busy
              ? `<div class="biz-license__progress"><div class="biz-license__bar"><span style="width:${Math.max(4, Math.round((biz.progress || 0) * 100))}%"></span></div>
                   <p class="tiny muted">${esc(biz.status || '사진 읽는 중')} · ${Math.round((biz.progress || 0) * 100)}%</p></div>`
              : ''
          }
          ${biz.error ? `<p class="biz-license__error">${esc(biz.error)}</p>` : ''}
        </div>

        <div class="field-row">
          <div class="field">
            <label for="q-company">고객사명(상호) *</label>
            <input class="input" id="q-company" type="text" maxlength="80" value="${esc(state.form.company)}" placeholder="예: 목동 PGA학원" data-quote-field="company">
          </div>
          <div class="field">
            <label for="q-biznum">사업자등록번호</label>
            <input class="input" id="q-biznum" type="text" inputmode="numeric" maxlength="12" value="${esc(state.form.bizNumber)}" placeholder="000-00-00000" data-quote-field="bizNumber">
            ${state.form.bizNumber ? `<span class="field__hint">${isValidBizNumber(state.form.bizNumber) ? '확인값 일치' : '확인값이 맞지 않습니다 — 한 번 봐 주세요'}</span>` : ''}
          </div>
        </div>
        <div class="field-row">
          <div class="field">
            <label for="q-ceo">대표자</label>
            <input class="input" id="q-ceo" type="text" maxlength="40" value="${esc(state.form.ceoName)}" data-quote-field="ceoName">
          </div>
          <div class="field">
            <label for="q-contact">담당자 이름</label>
            <input class="input" id="q-contact" type="text" maxlength="40" value="${esc(state.form.contactName)}" data-quote-field="contactName">
          </div>
        </div>
        <div class="field">
          <label for="q-address">주소</label>
          <input class="input" id="q-address" type="text" maxlength="160" value="${esc(state.form.address)}" placeholder="예: 서울 양천구 목동 …" data-quote-field="address">
        </div>
        <div class="field-row">
          <div class="field">
            <label for="q-contact-phone">담당자 연락처</label>
            <input class="input" id="q-contact-phone" type="tel" inputmode="tel" maxlength="20" value="${esc(state.form.contactPhone)}" data-quote-field="contactPhone">
          </div>
          <div class="field">
            <label for="q-tax-email">세금계산서 메일</label>
            <input class="input" id="q-tax-email" type="email" maxlength="80" value="${esc(state.form.taxEmail)}" data-quote-field="taxEmail">
          </div>
        </div>
        <div class="field-row">
          <div class="field">
            <label for="q-upjong">업태</label>
            <input class="input" id="q-upjong" type="text" maxlength="40" value="${esc(state.form.upjong)}" data-quote-field="upjong">
          </div>
          <div class="field">
            <label for="q-jongmok">종목</label>
            <input class="input" id="q-jongmok" type="text" maxlength="40" value="${esc(state.form.jongmok)}" data-quote-field="jongmok">
          </div>
          <div class="field">
            <label for="q-category">업종</label>
            <select class="input" id="q-category" data-quote-field="category">${categoryOptions()}</select>
          </div>
        </div>
        ${info.companyName || info.bizNumber ? `<p class="tiny muted">사업자등록증에서 읽은 값: ${esc(info.companyName || '')} ${esc(info.bizNumber || '')} ${esc(info.ceoName || '')}</p>` : ''}
      </section>`;
  }

  function processChipsTemplate() {
    const options = processOptionsOf({ ops: { process: '' } }, [...state.presets, '계단 청소', '화장실 세정·소독', '카펫 청소', '왁스 작업']);
    const selected = state.form.processes || [];
    return options
      .map((name) => {
        const on = selected.some((row) => String(row).toLowerCase() === name.toLowerCase());
        return `<button class="chip${on ? ' is-on' : ''}" type="button" data-quote-process="${esc(name)}" aria-pressed="${on}">${esc(name)}</button>`;
      })
      .join('');
  }

  function pricing() {
    return quoteDraftPricing(
      {
        pyeong: state.form.pyeong,
        area: state.form.area,
        perWeek: state.form.perWeek,
        processes: state.form.processes,
        adjust: state.form.adjust,
        discountRate: state.form.discountRate,
      },
      state.settings,
    );
  }

  function calcTemplate() {
    const p = pricing();
    const row = (label, value, cls = '', minus = false) =>
      `<div class="quote-calc__row ${cls}"><span>${esc(label)}</span><strong>${minus ? '−' : ''}${esc(fmtWon(value))}</strong></div>`;
    return `
      <div class="quote-calc" data-quote-calc>
        ${row(`${p.frequencyLabel} 기준가`, p.baseAmount, '', false)}
        ${(p.lines || [])
          .filter((line) => line.key === 'visits' || line.key === 'processes' || line.key === 'adjust')
          .map((line) => `<div class="quote-calc__sub"><span>${esc(line.key === 'visits' ? line.detail || line.label : line.label)}</span><strong>${line.amount < 0 ? '−' : ''}${esc(fmtWon(Math.abs(line.amount)))}</strong></div>`)
          .join('')}
        ${row(`할인 (${p.discountRate}%)`, p.discountAmount, '', true)}
        ${row('공급가액 (월 · 부가세 별도)', p.supplyAmount, 'is-total')}
        ${row('부가세 (10%)', p.vatAmount)}
        ${row('합계', p.totalAmount, 'is-total')}
        ${p.warnings && p.warnings.length ? `<ul class="quote-calc__warn">${p.warnings.map((text) => `<li>${esc(text)}</li>`).join('')}</ul>` : ''}
      </div>`;
  }

  function formTemplate() {
    const f = state.form;
    return `
      <div class="quote-grid">
        ${bizCardTemplate()}
        <section class="panel quote-card" data-quote-card="price">
          <div class="section-head">
            <div><h2>② 견적서</h2><p>청소공정 · 방문 횟수 · 평수로 견적가를 계산합니다</p></div>
            <span class="badge badge--done">대표 전용</span>
          </div>
          <div class="field-row">
            <div class="field">
              <label for="q-pyeong">평수 *</label>
              <input class="input" id="q-pyeong" type="number" inputmode="decimal" min="1" step="1" value="${esc(f.pyeong)}" placeholder="예: 30" data-quote-field="pyeong">
            </div>
            <div class="field">
              <label for="q-area">면적 · 범위</label>
              <input class="input" id="q-area" type="text" maxlength="60" value="${esc(f.area)}" placeholder="예: 2~5층 300㎡" data-quote-field="area">
            </div>
          </div>
          <div class="field">
            <label>청소공정 <span class="tiny muted">(누를 때마다 다시 계산)</span></label>
            <div class="chips quote-form__chips" data-quote-processes>${processChipsTemplate()}</div>
            <div class="preset-add">
              <input class="input preset-add__input" type="text" maxlength="40" value="${esc(f.customProcess)}" placeholder="없는 공정은 직접 추가" data-quote-custom>
              <button class="btn btn--quiet btn--sm" type="button" data-quote-custom-add="1">+ 공정 추가</button>
            </div>
          </div>
          <div class="field">
            <label>방문 횟수</label>
            <div class="quote-form__freq" data-quote-freqs>
              ${QUOTE_FREQUENCIES.map(
                (row) => `<button class="quote-form__freq-btn${Number(f.perWeek) === row.perWeek ? ' is-on' : ''}" type="button" data-quote-freq="${row.perWeek}" aria-pressed="${Number(f.perWeek) === row.perWeek}">
                  <strong>주 ${row.perWeek}회</strong><span>×${row.perWeek}배</span></button>`,
              ).join('')}
            </div>
          </div>
          <div class="field">
            <label>근무 기준 <span class="tiny muted">— 도급 일할 정산의 기준일</span></label>
            <div class="quote-form__freq" data-quote-shifts>
              ${SHIFT_OPTIONS.map(
                (row) => `<button class="quote-form__freq-btn${f.shiftType === row.key ? ' is-on' : ''}" type="button" data-quote-shift="${row.key}" aria-pressed="${f.shiftType === row.key}">
                  <strong>${esc(row.label)}</strong><span>${esc(row.short)}</span></button>`,
              ).join('')}
            </div>
            <span class="field__hint">${esc((SHIFT_OPTIONS.find((row) => row.key === f.shiftType) || SHIFT_OPTIONS[0]).hint)}</span>
          </div>
          ${
            f.shiftType === 'night'
              ? `<div class="field">
                   <label for="q-night-from">야간 인정 시각 <span class="tiny muted">— 이 시각 이후 시작은 익일(완료예정일)로 집계</span></label>
                   <input class="input" id="q-night-from" type="time" value="${esc(f.nightFrom || '18:00')}" data-quote-field="nightFrom">
                 </div>`
              : ''
          }
          <div class="field-row">
            <div class="field">
              <label for="q-weekdays">청소 요일</label>
              <input class="input" id="q-weekdays" type="text" maxlength="30" value="${esc(f.weekdays)}" placeholder="예: 월·수·금" data-quote-field="weekdays">
            </div>
            <div class="field">
              <label for="q-hours">작업시간</label>
              <input class="input" id="q-hours" type="text" maxlength="30" value="${esc(f.workHours)}" placeholder="예: 2시간 (20:00~22:00)" data-quote-field="workHours">
            </div>
          </div>
          <div class="field">
            <label>하도급비용할인</label>
            <div class="quote-form__discount" data-quote-discounts>
              ${QUOTE_DISCOUNT_RATES.map(
                (rate) => `<button class="quote-form__discount-btn${Number(f.discountRate) === rate ? ' is-on' : ''}" type="button" data-quote-discount="${rate}" aria-pressed="${Number(f.discountRate) === rate}">
                  ${rate ? `${rate}% 할인` : '할인 없음'}</button>`,
              ).join('')}
            </div>
          </div>
          <div class="field">
            <label for="q-adjust">직접 조정 <span class="tiny muted">(원 · −도 됩니다)</span></label>
            <input class="input" id="q-adjust" type="text" inputmode="numeric" value="${esc(f.adjust)}" placeholder="예: -50000" data-quote-field="adjust">
          </div>
          ${calcTemplate()}
          <div class="field">
            <label for="q-memo">특약 · 비고</label>
            <textarea class="textarea" id="q-memo" rows="2" maxlength="400" value="" data-quote-field="memo" placeholder="예: 주차 1시간 지원, 엘리베이터 사용 시간 협의">${esc(f.memo)}</textarea>
          </div>
        </section>

        <section class="panel quote-card" data-quote-card="contract">
          <div class="section-head">
            <div><h2>③ 계약서 · 전자서명</h2><p>표준 도급 계약서를 확인하고 그 자리에서 고객 서명을 받습니다</p></div>
          </div>
          <div class="field-row">
            <div class="field">
              <label for="q-start">계약 시작일</label>
              <input class="input" id="q-start" type="date" value="${esc(f.startDate)}" data-quote-field="startDate">
            </div>
            <div class="field">
              <label for="q-months">계약 기간(개월)</label>
              <input class="input" id="q-months" type="number" inputmode="numeric" min="1" max="60" step="1" value="${esc(f.months)}" data-quote-field="months">
            </div>
          </div>
          <div class="quote-contract-note">
            <strong>갑</strong> 주식회사 코리아에코크린 (대표이사 직인) · <strong>을</strong> ${esc(state.form.company || '고객사')}
            <br>지급일 익월 15일 · 부가세 별도 · 갑 직인은 계약서에 자동으로 찍힙니다.
          </div>
          <div class="btn-row btn-row--stack">
            <button class="btn btn--primary" type="button" data-quote-action="contract" ${state.busy ? 'disabled' : ''}>
              ${state.busy ? '계약서 준비 중…' : '이 견적으로 계약서 작성 · 고객 서명'}
            </button>
            <button class="btn btn--quiet" type="button" data-quote-action="save-quote" ${state.busy ? 'disabled' : ''}>견적서만 저장</button>
            <button class="btn btn--ghost btn--sm" type="button" data-quote-action="reset">새로 쓰기</button>
          </div>
          <p class="tiny muted">
            계약을 체결하면 이 업장은 관리자 접수로 넘어갑니다. 담당 팀장 배정과 도급가 확정 뒤 고객사 · 관리팀 어플에 등록됩니다.
          </p>
        </section>
      </div>
      ${state.saved ? savedNoteTemplate() : ''}
      ${recentTemplate()}
      ${APP_BANNER}`;
  }

  function savedNoteTemplate() {
    const saved = state.saved;
    if (!saved) return '';
    return `
      <section class="panel quote-saved" data-quote-saved>
        <div><strong>${esc(saved.quoteNo || '견적서')}</strong> 를 저장했습니다 · 월 ${esc(fmtWon(saved.amount))} (부가세 별도)</div>
        <button class="btn btn--quiet btn--sm" type="button" data-quote-open="${esc(saved.quoteId)}">견적서 보기</button>
      </section>`;
  }

  function recentTemplate() {
    if (!state.recent.length) return '';
    return `
      <section class="panel quote-recent" data-quote-recent>
        <div class="section-head"><h2>최근 견적 · 계약</h2><p>${state.recent.length}건</p></div>
        <div class="quote-recent__list">
          ${state.recent
            .map(
              (quote) => `
            <div class="quote-recent__row">
              <div>
                <strong>${esc(quote.clientCompany || '')}</strong>
                <span>${esc(quote.no || '')} · ${esc(fmtWon(quote.amount))} · ${esc(quoteStatusLabel(quote.status))}</span>
              </div>
              <div class="quote-recent__btns">
                <button class="btn btn--quiet btn--sm" type="button" data-quote-open="${esc(quote.id)}">견적서</button>
                ${quote.contractId ? `<button class="btn btn--quiet btn--sm" type="button" data-quote-open-contract="${esc(quote.contractId)}">계약서</button>` : ''}
              </div>
            </div>`,
            )
            .join('')}
        </div>
      </section>`;
  }

  function successTemplate() {
    const result = state.result || {};
    return `
      <section class="quote-success" data-quote-success>
        <div class="quote-success__mark" aria-hidden="true">✓</div>
        <h1>계약이 체결되었습니다</h1>
        <p><strong>${esc(result.siteName || '')}</strong> · ${esc(result.agreementNo || '')} · ${esc(String(result.signedAt || '').slice(0, 10))}</p>
        <div class="quote-success__box">
          <strong>다음 단계 — 관리자 접수</strong>
          <p>담당 팀장 배정과 도급가 확정, 청소 매뉴얼 입력을 마치면 <b>고객사 · 관리팀 어플</b>에 이 업장이 등록됩니다. 등록 전에는 어플에 보이지 않습니다.</p>
        </div>
        <div class="btn-row btn--stack">
          <button class="btn btn--primary" type="button" data-quote-action="new">새 견적 쓰기</button>
          <button class="btn btn--quiet" type="button" data-quote-action="open-contract">계약서 보기</button>
        </div>
      </section>
      ${APP_BANNER}`;
  }

  function bodyTemplate() {
    if (!state.session) return landingTemplate();
    if (state.result) return successTemplate();
    return `
      <section class="quote-intro">
        <h1>견적서 · 계약서</h1>
        <p>${esc(state.session.name)} 대표 — 고객사와 이 화면에서 견적을 만들고 계약서에 서명받습니다.</p>
      </section>
      ${formTemplate()}`;
  }

  function render() {
    mount();
    const scrollY = window.scrollY || 0;
    container.innerHTML = `
      ${headerTemplate()}
      <main class="quote-main" id="quote-main">${bodyTemplate()}</main>
      <footer class="quote-footer">
        <span>${esc(BRAND.name)} · 정기청소 견적 · 계약</span>
        <span>상담 0507-1317-8369 · koreaecoclean@naver.com</span>
      </footer>`;
    // 칩·버튼을 눌러 다시 그릴 때 화면 위치가 튀지 않게 그 자리를 이어 줍니다.
    if (scrollY) window.scrollTo({ top: scrollY, behavior: 'instant' });
    if (window.location.hash === '#login' && !state.session) {
      const input = $('#q-phone', container);
      if (input) input.focus({ preventScroll: true });
    }
  }

  /* ---------------- 값 읽기 ---------------- */

  function captureForm() {
    container.querySelectorAll('[data-quote-field]').forEach((input) => {
      const key = input.dataset.quoteField;
      state.form[key] = input.value;
    });
    const custom = container.querySelector('[data-quote-custom]');
    if (custom) state.form.customProcess = custom.value;
  }

  function bizInfoFromForm() {
    return {
      companyName: state.form.company,
      bizNumber: formatBizNumber(state.form.bizNumber),
      ceoName: state.form.ceoName,
      address: state.form.address,
      upjong: state.form.upjong,
      jongmok: state.form.jongmok,
      source: state.biz.ref ? 'ocr' : 'manual',
      edited: true,
    };
  }

  function validateForm({ needAmount = true } = {}) {
    if (!String(state.form.company || '').trim()) {
      toast('고객사명(상호)을 입력해 주세요.', { tone: 'error' });
      return false;
    }
    if (state.form.bizNumber && !isValidBizNumber(state.form.bizNumber)) {
      toast('사업자등록번호 확인값이 맞지 않습니다. 사업자등록증과 한 번 맞춰 주세요. (그대로 진행해도 됩니다)', { duration: 5000 });
    }
    if (needAmount && !pricing().supplyAmount) {
      toast('평수를 넣어 견적가를 만들어 주세요.', { tone: 'error' });
      return false;
    }
    return true;
  }

  /* ---------------- 저장 · 계약 ---------------- */

  async function ensureSite() {
    if (state.saved && state.saved.siteId) return state.saved.siteId;
    const f = state.form;
    const company = String(f.company).trim();
    // 같은 상호의 업장이 이미 있으면 그 업장을 이어 씁니다.
    //  (견적만 저장한 뒤 화면을 다시 열어도 업장이 두 개로 늘지 않게)
    let existing = null;
    try {
      const rows = await store.listSites();
      existing =
        rows.find((row) => {
          const reg = row.registration || {};
          const sameName =
            String(row.clientName || '').trim() === company || String(row.name || '').trim() === company;
          return sameName && (reg.status === 'draft' || !row.contractId);
        }) || null;
    } catch (error) {
      existing = null;
    }
    if (existing) {
      state.saved = { siteId: existing.id, siteName: existing.name, quoteId: existing.quoteId || '', quoteNo: '', amount: 0 };
      if (state.biz.ref || f.bizNumber || company) {
        await store
          .saveSiteBizLicense(existing.id, { bizLicense: state.biz.ref || undefined, bizInfo: bizInfoFromForm() }, { actor: state.session })
          .catch(() => null);
      }
      return existing.id;
    }
    const site = await store.addSite(
      {
        name: String(f.siteName || f.company).trim(),
        clientName: String(f.company).trim(),
        category: f.category,
        address: f.address,
        area: f.area || (f.pyeong ? `${f.pyeong}평` : ''),
        frequency: frequencyTextOf({ perWeek: f.perWeek, weekdays: f.weekdays }),
        // v2.39.0 — 견적 단계에서 고른 근무 기준을 업장에 그대로 저장합니다.
        shiftType: f.shiftType === 'night' ? 'night' : 'day',
        nightFrom: f.nightFrom || '18:00',
        startDate: f.startDate,
        contactName: f.contactName,
        contactPhone: f.contactPhone,
        bizNumber: formatBizNumber(f.bizNumber),
        ceoName: f.ceoName,
        taxEmail: f.taxEmail,
        // v2.27.0 — 1번에서 만든 업장은 견적 단계(draft). 2번 어플에는 보이지 않습니다.
        registration: { status: 'draft', source: 'quote', at: new Date().toISOString() },
        actor: state.session ? state.session.name : '대표',
      },
      { actor: state.session },
    );
    state.saved = { siteId: site.id, siteName: site.name, quoteId: '', quoteNo: '', amount: 0 };
    // 사업자등록증 · 사업자정보는 업장에 붙여 둡니다.
    if (state.biz.ref || f.bizNumber || f.company) {
      await store
        .saveSiteBizLicense(site.id, { bizLicense: state.biz.ref || undefined, bizInfo: bizInfoFromForm() }, { actor: state.session })
        .catch(() => null);
    }
    return site.id;
  }

  async function saveQuote() {
    captureForm();
    if (!validateForm()) return null;
    const siteId = await ensureSite();
    const p = pricing();
    const scopeText = (state.form.processes || []).join(' → ');
    const payload = {
      clientCompany: String(state.form.company).trim(),
      clientContact: state.form.contactName,
      clientPhone: state.form.contactPhone,
      clientAddress: state.form.address,
      clientBizNumber: formatBizNumber(state.form.bizNumber),
      clientCeo: state.form.ceoName,
      clientTaxEmail: state.form.taxEmail,
      clientCategory: state.form.category,
      area: state.form.area || (state.form.pyeong ? `${state.form.pyeong}평` : ''),
      frequency: frequencyTextOf({ perWeek: state.form.perWeek, weekdays: state.form.weekdays }),
      shiftType: state.form.shiftType === 'night' ? 'night' : 'day',
      nightFrom: state.form.nightFrom || '18:00',
      scope: scopeText,
      extraScope: scopeText,
      processes: (state.form.processes || []).slice(),
      startDate: state.form.startDate,
      periodMonths: Number(state.form.months) || 12,
      billingDay: 15,
      amount: p.supplyAmount,
      vatIncluded: false,
      supplyAmount: p.supplyAmount,
      vatAmount: p.vatAmount,
      totalAmount: p.totalAmount,
      baseAmount: p.baseAmount,
      discount: {
        rate: p.discountRate,
        baseAmount: p.baseAmount,
        amount: p.discountAmount,
        supplyAmount: p.supplyAmount,
        vatAmount: p.vatAmount,
        totalAmount: p.totalAmount,
        note: p.discountRate ? `할인 ${p.discountRate}%` : '',
      },
      estimate: p,
      memo: state.form.memo,
      survey: {
        pyeong: Number(state.form.pyeong) || undefined,
        area: state.form.area,
        hours: state.form.workHours,
        frequency: frequencyTextOf({ perWeek: state.form.perWeek, weekdays: state.form.weekdays }),
      },
      actor: state.session ? state.session.name : '대표',
    };
    let quote;
    if (state.saved && state.saved.quoteId) {
      quote = await store.updateQuote(state.saved.quoteId, payload, { actor: state.session });
    } else {
      quote = await store.createQuoteForSite(siteId, payload, { actor: state.session });
      await store.sendQuote(quote.id, { actor: state.session }).catch(() => null);
    }
    state.saved = { ...state.saved, quoteId: quote.id, quoteNo: quote.no, amount: quote.amount };
    if (state.form.workHours) {
      await store.updateSiteSurvey(siteId, { hours: state.form.workHours }, { actor: state.session }).catch(() => null);
    }
    await loadRecent();
    return quote;
  }

  async function startContract() {
    captureForm();
    if (!validateForm()) return;
    if (state.busy) return;
    state.busy = true;
    render();
    try {
      const quote = await saveQuote();
      if (!quote) return;
      let agreement = await store.createAgreementFromQuote(quote.id, { actor: state.session });
      const f = state.form;
      const months = Number(f.months) || 12;
      const startDate = f.startDate || todayISO();
      const end = new Date(`${startDate}T00:00:00`);
      end.setMonth(end.getMonth() + months);
      const endDate = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`;
      agreement = await store.updateAgreement(
        agreement.id,
        {
          clientBusinessName: String(f.company).trim(),
          clientBizNumber: formatBizNumber(f.bizNumber),
          clientCeo: f.ceoName,
          clientAddress: f.address,
          clientUpjong: f.upjong,
          clientJongmok: f.jongmok,
          contactName: f.contactName,
          contactPhone: f.contactPhone,
          startDate,
          endDate,
          months,
          amount: quote.amount,
          vatIncluded: false,
          billingDay: 15,
          frequency: quote.frequency,
          shiftType: quote.shiftType || (f.shiftType === 'night' ? 'night' : 'day'),
          nightFrom: quote.nightFrom || f.nightFrom || '18:00',
          scope: quote.scope,
          extraScope: quote.extraScope,
          workHours: f.workHours,
          specialTerms: [f.memo].filter(Boolean).join('\n'),
          managerName: state.session.name,
          managerTitle: '대표',
        },
        { actor: state.session },
      );
      await store.sendAgreement(agreement.id, { actor: state.session });
      state.busy = false;
      render();
      // 고객 서명은 이 기기에서 그대로 받습니다(계약서 시트 → 전자서명 → 체결).
      await openAgreementSheet(agreement.id, {
        role: 'customer',
        onChanged: async () => {
          const after = await store.getAgreement(agreement.id).catch(() => null);
          if (after && after.status === 'signed') {
            state.result = {
              siteName: after.clientBusinessName || state.form.company,
              agreementNo: after.no,
              signedAt: after.signedAt || new Date().toISOString(),
              agreementId: after.id,
            };
            state.saved = null;
            state.form = blankForm();
            state.biz = { ref: null, info: {}, busy: false, progress: 0, status: '', error: '', open: false };
            await loadRecent();
            render();
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }
        },
      });
    } catch (error) {
      state.busy = false;
      render();
      toast(error.message || '계약서를 만들지 못했습니다.', { tone: 'error', duration: 6000 });
    }
  }

  async function loadRecent() {
    try {
      const quotes = await store.listQuotes({}, { actor: state.session });
      state.recent = quotes
        .filter((quote) => quote.kind !== 'extra')
        .sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)))
        .slice(0, 6);
    } catch (error) {
      state.recent = [];
    }
  }

  function quoteStatusLabel(status) {
    const map = { draft: '작성 중', sent: '발송', accepted: '승인', contracted: '계약 완료' };
    return map[status] || status || '';
  }

  /* ---------------- 사업자등록증 ---------------- */

  async function readBizLicense(file) {
    if (!file) return;
    state.biz = { ...state.biz, busy: true, progress: 0.02, status: '사진 다듬는 중', error: '' };
    render();
    try {
      const prepared = await preparePhoto(file, { keepOriginal: false });
      const ref = await store.savePhoto({
        dataUrl: prepared.dataUrl,
        thumb: prepared.thumb,
        width: prepared.width,
        height: prepared.height,
        caption: '고객사 사업자등록증',
      });
      state.biz.ref = ref;
      const result = await ocrBizLicense(file, {
        onProgress: (progress, status) => {
          state.biz.busy = true;
          const bar = container.querySelector('.biz-license__bar span');
          const text = container.querySelector('.biz-license__progress p');
          if (bar) bar.style.width = `${Math.max(4, Math.round(progress * 100))}%`;
          if (text) text.textContent = `${status} · ${Math.round(progress * 100)}%`;
        },
      });
      const fields = result.fields || {};
      state.form.company = fields.companyName || state.form.company;
      state.form.bizNumber = formatBizNumber(fields.bizNumber || state.form.bizNumber);
      state.form.ceoName = fields.ceoName || state.form.ceoName;
      state.form.address = fields.address || state.form.address;
      state.form.upjong = fields.upjong || state.form.upjong;
      state.form.jongmok = fields.jongmok || state.form.jongmok;
      state.biz.info = { ...fields };
      state.biz.busy = false;
      state.biz.progress = 1;
      state.biz.status = '인식 완료';
      render();
      toast(
        fields.bizNumber || fields.companyName
          ? '사업자등록증에서 읽었습니다. 틀린 칸은 직접 고쳐 주세요.'
          : '사진에서 값을 읽지 못했습니다. 아래 칸에 직접 적어 주세요.',
        { duration: 6000 },
      );
    } catch (error) {
      state.biz.busy = false;
      state.biz.error = error.message || '사진을 읽지 못했습니다. 직접 입력해 주세요.';
      render();
    }
  }

  /* ---------------- 사건 ---------------- */

  function mount() {
    if (state.mounted) return;
    state.mounted = true;
    container.addEventListener('click', onClick);
    container.addEventListener('input', onInput);
    container.addEventListener('change', onChange);
    container.addEventListener('submit', onSubmit);
  }

  async function onSubmit(event) {
    if (event.target.id !== 'quote-login') return;
    event.preventDefault();
    state.login.phone = $('#q-phone', container)?.value || '';
    state.login.password = $('#q-password', container)?.value || '';
    state.busy = true;
    state.error = '';
    render();
    try {
      const session = await loginAdmin({ phone: state.login.phone, password: state.login.password });
      if (!session || session.role !== 'admin') {
        await logout();
        state.error = '이 사이트는 대표(최고관리자)와 고객사 견적 미팅용입니다. 부관리자 · 관리팀은 고객사 · 관리팀 어플을 이용해 주세요.';
        state.busy = false;
        render();
        return;
      }
      state.session = session;
      state.busy = false;
      await loadRecent();
      render();
      toast(`${session.name} 대표로 로그인했습니다.`);
    } catch (error) {
      state.busy = false;
      state.error = error.message || '로그인하지 못했습니다.';
      render();
    }
  }

  async function onClick(event) {
    const action = event.target.closest('[data-quote-action]');
    if (action) {
      const kind = action.dataset.quoteAction;
      if (kind === 'logout') {
        await logout();
        state.session = null;
        state.result = null;
        state.saved = null;
        render();
        return;
      }
      if (kind === 'contract') {
        await startContract();
        return;
      }
      if (kind === 'save-quote') {
        captureForm();
        if (!validateForm()) return;
        state.busy = true;
        render();
        try {
          const quote = await saveQuote();
          state.busy = false;
          render();
          if (quote) toast(`${quote.no} 견적서를 저장했습니다 · 월 ${fmtWon(quote.amount)} (부가세 별도)`);
        } catch (error) {
          state.busy = false;
          render();
          toast(error.message || '견적서를 저장하지 못했습니다.', { tone: 'error' });
        }
        return;
      }
      if (kind === 'reset') {
        state.form = blankForm();
        state.saved = null;
        state.biz = { ref: null, info: {}, busy: false, progress: 0, status: '', error: '', open: false };
        render();
        return;
      }
      if (kind === 'new') {
        state.result = null;
        state.form = blankForm();
        render();
        window.scrollTo({ top: 0, behavior: 'instant' });
        return;
      }
      if (kind === 'open-contract') {
        const id = state.result && state.result.agreementId;
        if (id) await openAgreementSheet(id, { role: 'admin' });
        return;
      }
    }

    const process = event.target.closest('[data-quote-process]');
    if (process) {
      captureForm();
      const name = process.dataset.quoteProcess;
      const list = state.form.processes || [];
      const exists = list.some((row) => String(row).toLowerCase() === name.toLowerCase());
      state.form.processes = exists ? list.filter((row) => String(row).toLowerCase() !== name.toLowerCase()) : [...list, name];
      render();
      return;
    }
    const customAdd = event.target.closest('[data-quote-custom-add]');
    if (customAdd) {
      captureForm();
      const name = String(state.form.customProcess || '').trim();
      if (!name) return;
      if (!(state.form.processes || []).some((row) => row.toLowerCase() === name.toLowerCase())) {
        state.form.processes = [...(state.form.processes || []), name];
      }
      state.form.customProcess = '';
      render();
      return;
    }
    const freq = event.target.closest('[data-quote-freq]');
    if (freq) {
      captureForm();
      state.form.perWeek = Number(freq.dataset.quoteFreq) || 1;
      render();
      return;
    }
    // v2.39.0 — 근무 기준(주간 · 야간)을 견적 때부터 고릅니다.
    const shift = event.target.closest('[data-quote-shift]');
    if (shift) {
      captureForm();
      state.form.shiftType = shift.dataset.quoteShift === 'night' ? 'night' : 'day';
      render();
      return;
    }
    const discount = event.target.closest('[data-quote-discount]');
    if (discount) {
      captureForm();
      state.form.discountRate = Number(discount.dataset.quoteDiscount) || 0;
      render();
      return;
    }
    const manual = event.target.closest('[data-biz-manual]');
    if (manual) {
      state.biz.open = true;
      render();
      const first = $('#q-company', container);
      if (first) first.focus({ preventScroll: true });
      return;
    }
    const openQuote = event.target.closest('[data-quote-open]');
    if (openQuote) {
      await openQuoteSheet(openQuote.dataset.quoteOpen, { role: 'admin', onChanged: render });
      return;
    }
    const openContract = event.target.closest('[data-quote-open-contract]');
    if (openContract) {
      await openAgreementSheet(openContract.dataset.quoteOpenContract, { role: 'admin', onChanged: render });
    }
  }

  function onInput(event) {
    const field = event.target.closest('[data-quote-field]');
    if (!field) return;
    const key = field.dataset.quoteField;
    state.form[key] = field.value;
    // 견적가가 바로 바뀌는 칸만 다시 그립니다(글자를 치는 동안 화면이 튀지 않게).
    if (['pyeong', 'adjust', 'discountRate'].includes(key)) {
      const holder = container.querySelector('[data-quote-calc]');
      if (holder) holder.outerHTML = calcTemplate();
    }
  }

  async function onChange(event) {
    const file = event.target.closest('[data-biz-file]');
    if (file && file.files && file.files[0]) {
      await readBizLicense(file.files[0]);
      return;
    }
    const field = event.target.closest('[data-quote-field]');
    if (field) {
      state.form[field.dataset.quoteField] = field.value;
      // 사업자번호는 화면을 다시 그리지 않고 그 칸의 안내만 바꿉니다
      //  (다시 그리면 옆 칸으로 넘어가는 도중 입력이 끊깁니다).
      if (field.dataset.quoteField === 'bizNumber') {
        const hint = field.parentElement && field.parentElement.querySelector('.field__hint');
        if (hint) {
          hint.textContent = field.value
            ? isValidBizNumber(field.value)
              ? '확인값 일치'
              : '확인값이 맞지 않습니다 — 한 번 봐 주세요'
            : '';
        }
      }
    }
  }

  /* ---------------- 시작 ---------------- */

  async function boot() {
    initLightbox();
    render();
    store.siteMode = 'app';
    try {
      await store.init();
      await store.loadPresets().catch(() => null);
      state.presets = store.presetsFor('process');
      state.settings = await store.getQuoteSettings();
      await prepareAuth();
      state.session = await getSession();
      if (state.session && state.session.role !== 'admin') {
        await logout();
        state.session = null;
      }
    } catch (error) {
      console.warn('[quote] 시작 준비 실패', error);
    }
    state.booted = true;
    if (state.session) await loadRecent();
    render();
  }

  return { render, boot };
}
