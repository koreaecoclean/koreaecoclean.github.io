/**
 * views/quote-form.js — 고객사 방 ① 견적 「견적하기」 작성 폼 (v2.20.0)
 *
 * 대표(최고관리자)가 업체방 ① 견적 탭에서 그 자리에서 견적서를 만듭니다.
 *   · 업장의 고객사명 · 업종 · 면적 · 등록된 청소공정을 그대로 불러오고
 *   · 청소공정 칩과 「주 1회 ~ 주 7회」 버튼 · 「할인 없음/5%/10%」 버튼을 누를 때마다
 *     store.priceQuote 가 기준가 · 할인액 · 공급가액 · 부가세 · 합계를 다시 계산합니다.
 *
 * 화면 조각(HTML)만 만듭니다 — 클릭 처리는 customer.js 가 합니다.
 */

import { esc, fmtWon } from '../ui.js';
import { priceQuote, QUOTE_FREQUENCIES, QUOTE_DISCOUNT_RATES, BIZ_INFO_FIELDS, store } from '../store.js';

/** 이 업장에서 쓸 수 있는 청소공정 이름 — 정해진 공정 + 업장에 적힌 공정. */
export function processOptionsOf(site, presets = []) {
  const out = [];
  const push = (name) => {
    const value = String(name || '').trim();
    if (!value) return;
    if (out.some((row) => row.toLowerCase() === value.toLowerCase())) return;
    out.push(value);
  };
  (presets || []).forEach(push);
  const siteProcess = String((site && site.ops && site.ops.process) || '');
  siteProcess
    .split(/[\n→>·,]+/)
    .map((row) => row.replace(/^[\s①-⑳\d.)-]+/, '').trim())
    .forEach(push);
  return out.slice(0, 40);
}

/** 견적 폼의 처음 값 — 업장 정보에서 그대로 채웁니다. */
export function emptyQuoteDraft(site, quote = null) {
  if (quote) {
    const discount = (quote.discount || {}).rate || 0;
    return {
      editingId: quote.id,
      pyeong: quote.survey && quote.survey.pyeong ? String(quote.survey.pyeong) : '',
      area: quote.area || (site && site.area) || '',
      perWeek: frequencyPerWeekOf(quote.frequency),
      processes: Array.isArray(quote.processes) && quote.processes.length
        ? quote.processes.slice()
        : processOptionsOf(site, []).slice(0, 0),
      custom: '',
      discountRate: discount,
      adjust: '',
      weekdays: weekdayPartOf(quote.frequency),
      workHours: (quote.survey && quote.survey.hours) || '',
      memo: quote.memo || '',
    };
  }
  return {
    editingId: '',
    pyeong: pyeongOfArea(site && site.area),
    area: (site && site.area) || '',
    perWeek: frequencyPerWeekOf(site && site.frequency),
    processes: [],
    custom: '',
    discountRate: 0,
    adjust: '',
    weekdays: '',
    workHours: '',
    memo: '',
  };
}

/** 「주 7일 (4·6·7층)」·「주 3회 (월 · 수 · 금)」 → 7 · 3 */
export function frequencyPerWeekOf(text) {
  const value = String(text || '');
  if (/매일/.test(value)) return 7;
  const match = value.match(/주\s*([1-7])\s*(?:회|일)/);
  return match ? Number(match[1]) : 1;
}

function weekdayPartOf(text) {
  const match = String(text || '').match(/\(([^)]*)\)/);
  return match ? match[1].trim() : '';
}

function pyeongOfArea(area) {
  const match = String(area || '').match(/([0-9]+(?:\.[0-9]+)?)\s*평/);
  if (match) return match[1];
  const sqm = String(area || '').match(/([0-9]+(?:\.[0-9]+)?)\s*(?:㎡|m2|m²|제곱미터)/i);
  if (sqm) return String(Math.round((Number(sqm[1]) / 3.305785) * 10) / 10);
  return '';
}

/** 견적 주기 글자 — 「주 3회 (월 · 수 · 금)」 */
export function frequencyTextOf(draft) {
  const perWeek = Math.min(7, Math.max(1, Math.round(Number(draft.perWeek) || 1)));
  const days = String(draft.weekdays || '').trim();
  return days ? `주 ${perWeek}회 (${days})` : `주 ${perWeek}회`;
}

/** 폼 값 → 견적가 (store.priceQuote). */
export function quoteDraftPricing(draft, settings) {
  return priceQuote({
    pyeong: draft.pyeong,
    area: draft.area,
    perWeek: draft.perWeek,
    processes: draft.processes,
    adjustAmount: draft.adjust,
    discountRate: draft.discountRate,
    settings,
  });
}

/* ------------------------------------------------------------------ */
/* 화면 조각                                                            */
/* ------------------------------------------------------------------ */

export function quoteCalcHtml(pricing) {
  const row = (label, value, { strong = false, detail = '', minus = false } = {}) => `
    <div class="quote-calc__row${strong ? ' is-total' : ''}">
      <span>${esc(label)}${detail ? `<em>${esc(detail)}</em>` : ''}</span>
      <strong>${minus ? '−' : ''}${esc(fmtWon(value))}</strong>
    </div>`;
  return `
    <div class="quote-calc" data-quote-calc>
      ${row(`${pricing.frequencyLabel} 기준가`, pricing.baseAmount, {
        detail: pricing.weeklyBase === '' ? '기준표에 없는 평수 — 직접 조정으로 채워 주세요' : pricing.rangeText,
      })}
      ${(pricing.lines || [])
        .filter((line) => line.key === 'visits' || line.key === 'processes' || line.key === 'adjust')
        .map(
          (line) => `
        <div class="quote-calc__sub">
          <span>${esc(line.key === 'visits' ? line.detail || line.label : `${line.label}${line.detail ? ` · ${line.detail}` : ''}`)}</span>
          <strong>${line.amount < 0 ? '−' : ''}${esc(fmtWon(Math.abs(line.amount)))}</strong>
        </div>`,
        )
        .join('')}
      ${(pricing.processLines || [])
        .filter((line) => line.status === 'unset')
        .map(
          (line) => `<div class="quote-calc__sub is-warn"><span>${esc(line.label)}</span><strong>단가 미설정</strong></div>`,
        )
        .join('')}
      ${row(`할인 (${pricing.discountRate}%)`, pricing.discountAmount, { minus: true, detail: pricing.discountRate ? '하도급비용할인' : '할인 없음' })}
      ${row('공급가액', pricing.supplyAmount, { strong: true })}
      ${row('부가세 (10%)', pricing.vatAmount)}
      ${row('합계', pricing.totalAmount, { strong: true })}
      <p class="quote-calc__words">일금 ${esc(fmtWon(pricing.supplyAmount))} (부가세 별도) · 합계 ${esc(fmtWon(pricing.totalAmount))}</p>
      ${
        pricing.warnings && pricing.warnings.length
          ? `<ul class="quote-calc__warn">${pricing.warnings.map((text) => `<li>${esc(text)}</li>`).join('')}</ul>`
          : ''
      }
    </div>`;
}

/**
 * 견적 작성 폼.
 *  · site: 업장 / quote: 고칠 견적(있으면) / draft: 폼 값 / settings: quoteSettings
 */
export function quoteFormTemplate({ site, quote = null, draft, settings, presets = [] }) {
  const pricing = quoteDraftPricing(draft, settings);
  const options = processOptionsOf(site, presets);
  const selected = draft.processes || [];
  const extraOptions = selected.filter((name) => !options.some((row) => row.toLowerCase() === String(name).toLowerCase()));
  const allOptions = [...options, ...extraOptions];
  const meta = [site && site.clientName, site && (site.categoryLabel || '')].filter(Boolean).join(' · ');
  return `
    <section class="panel quote-form" data-quote-form="${esc(site.id)}">
      <div class="section-head">
        <div>
          <h2>${quote ? '견적 수정' : '견적하기'}</h2>
          <p>${esc(site.name)} · ${esc(meta || '업장 정보 자동 불러옴')}</p>
        </div>
        <span class="badge badge--done">대표 전용</span>
      </div>

      <div class="quote-form__auto">
        <span><em>고객사</em><strong>${esc(site.clientName || site.name)}</strong></span>
        <span><em>업종</em><strong>${esc(site.categoryLabel || '업종 미등록')}</strong></span>
        <span><em>면적</em><strong>${esc(site.area || '미등록')}</strong></span>
      </div>

      <div class="field">
        <label for="qf-pyeong">평수 <span class="tiny muted">(기준표에서 견적가를 찾습니다)</span></label>
        <input class="input" id="qf-pyeong" type="number" inputmode="decimal" min="1" step="1"
               value="${esc(draft.pyeong || '')}" placeholder="예: 30" data-quote-field="pyeong">
      </div>

      <div class="field">
        <label>청소공정 <span class="tiny muted">— 누를 때마다 견적가가 다시 계산됩니다</span></label>
        <div class="chips quote-form__chips" data-quote-processes>
          ${allOptions
            .map((name) => {
              const on = selected.some((row) => String(row).toLowerCase() === name.toLowerCase());
              return `<button class="chip${on ? ' is-on' : ''}" type="button" data-quote-process="${esc(name)}"
                        aria-pressed="${on}">${esc(name)}</button>`;
            })
            .join('')}
        </div>
        <div class="preset-add">
          <input class="input preset-add__input" type="text" maxlength="40" data-quote-custom
                 aria-label="공정 직접 추가" placeholder="예: 계단 청소 (없는 공정은 직접 추가)">
          <button class="btn btn--quiet btn--sm" type="button" data-quote-custom-add="1">+ 공정 추가</button>
        </div>
        <span class="field__hint">고른 공정은 견적서 「기본 청소 범위」에 그대로 적힙니다. 관리자 설정에 단가가 있는 공정(카펫 · 왁스 등)은 금액에 더해집니다.</span>
      </div>

      <div class="field">
        <label>방문 횟수</label>
        <div class="quote-form__freq" data-quote-freqs>
          ${QUOTE_FREQUENCIES.map(
            (row) => `<button class="quote-form__freq-btn${Number(draft.perWeek) === row.perWeek ? ' is-on' : ''}"
                        type="button" data-quote-freq="${row.perWeek}" aria-pressed="${Number(draft.perWeek) === row.perWeek}">
                        <strong>주 ${row.perWeek}회</strong><span>×${row.perWeek}배</span>
                      </button>`,
          ).join('')}
        </div>
      </div>

      <div class="field-row">
        <div class="field">
          <label for="qf-weekdays">청소 요일 <span class="tiny muted">(선택)</span></label>
          <input class="input" id="qf-weekdays" type="text" maxlength="30" value="${esc(draft.weekdays || '')}"
                 placeholder="예: 월·수·금" data-quote-field="weekdays">
        </div>
        <div class="field">
          <label for="qf-hours">작업시간 <span class="tiny muted">(선택)</span></label>
          <input class="input" id="qf-hours" type="text" maxlength="30" value="${esc(draft.workHours || '')}"
                 placeholder="예: 2시간" data-quote-field="workHours">
        </div>
      </div>

      <div class="field">
        <label>하도급비용할인</label>
        <div class="quote-form__discount" data-quote-discounts>
          ${QUOTE_DISCOUNT_RATES.map(
            (rate) => `<button class="quote-form__discount-btn${Number(draft.discountRate) === rate ? ' is-on' : ''}"
                        type="button" data-quote-discount="${rate}" aria-pressed="${Number(draft.discountRate) === rate}">
                        ${rate ? `${rate}% 할인` : '할인 없음'}
                      </button>`,
          ).join('')}
        </div>
      </div>

      <div class="field">
        <label for="qf-adjust">직접 조정 <span class="tiny muted">(원 · 필요할 때만, −도 됩니다)</span></label>
        <input class="input" id="qf-adjust" type="text" inputmode="numeric" value="${esc(draft.adjust || '')}"
               placeholder="예: -50000" data-quote-field="adjust">
        <span class="field__hint">기준가에 더합니다. 할인은 조정 뒤 금액에 적용됩니다.</span>
      </div>

      ${quoteCalcHtml(pricing)}

      <div class="field">
        <label for="qf-memo">특약 · 비고 <span class="tiny muted">(선택)</span></label>
        <textarea class="textarea" id="qf-memo" rows="2" maxlength="400" data-quote-field="memo"
          placeholder="예: 주차 1시간 지원, 엘리베이터 사용 시간 협의">${esc(draft.memo || '')}</textarea>
      </div>

      <div class="btn-row btn-row--stack">
        <button class="btn btn--primary" type="button" data-quote-save="send" ${pricing.supplyAmount ? '' : 'disabled'}>
          견적서 저장 · 고객 방에 공개
        </button>
        <button class="btn btn--quiet" type="button" data-quote-save="draft" ${pricing.supplyAmount ? '' : 'disabled'}>초안으로 저장</button>
        <button class="btn btn--ghost" type="button" data-quote-cancel="1">닫기</button>
      </div>
      <p class="tiny muted">저장하면 이 업장의 견적서로 연결되어 고객사 방 ① 견적에서 바로 확인하고 「이 견적으로 계약 진행」할 수 있습니다.</p>
    </section>`;
}

/* ------------------------------------------------------------------ */
/* ② 계약 — 사업자등록증 첨부 · 확인 · 계약서 자동 생성                    */
/* ------------------------------------------------------------------ */

export function bizLicenseCardTemplate({ site, agreement, viewer, biz }) {
  const ref = (biz && biz.ref) || (site && site.bizLicense) || (agreement && agreement.bizLicense) || null;
  const info = (biz && biz.info) || (site && site.bizInfo) || {};
  const confirmed = BIZ_INFO_FIELDS.some((field) => String(info[field.key] || '').trim());
  const isAdmin = !!(viewer && viewer.role === 'admin');
  const busy = !!(biz && biz.busy);
  const progress = Math.round(((biz && biz.progress) || 0) * 100);
  return `
    <div class="biz-license" data-biz-license>
      <div class="section-head">
        <h3>고객사 사업자등록증</h3>
        <p>${ref ? '등록됨' : '미등록'}</p>
      </div>
      ${
        ref
          ? `<div class="biz-license__preview"><img src="${esc(storePhotoUrl(ref))}" alt="사업자등록증" loading="lazy" decoding="async"></div>`
          : '<p class="tiny muted">사업자등록증 사진을 올리면 사업자번호 · 상호 · 대표자 · 소재지 · 업태/종목을 읽어 계약서에 채웁니다.</p>'
      }
      <div class="biz-license__actions">
        <label class="btn btn--primary btn--sm biz-license__btn">
          ${ref ? '사진 다시 올리기' : '📎 첨부하기 — 사업자등록증'}
          <input type="file" accept="image/*" hidden data-biz-license-input="${esc(site.id)}"
                 ${busy ? 'disabled' : ''}>
        </label>
        <button class="btn btn--quiet btn--sm" type="button" data-biz-manual="1" ${busy ? 'disabled' : ''}>직접 입력</button>
      </div>
      ${
        busy
          ? `<div class="biz-license__progress" data-biz-progress>
               <div class="biz-license__bar"><span style="width:${Math.max(4, progress)}%"></span></div>
               <p class="tiny muted">${esc((biz && biz.status) || '사진 읽는 중')} · ${progress}%</p>
             </div>`
          : ''
      }
      ${
        (biz && biz.error)
          ? `<p class="biz-license__error" data-biz-error>${esc(biz.error)}</p>`
          : ''
      }
      ${
        confirmed && !(biz && biz.open)
          ? `<dl class="kv kv--left biz-license__read" data-biz-read>
               ${BIZ_INFO_FIELDS.filter((field) => String(info[field.key] || '').trim())
                 .map((field) => `<dt>${esc(field.short)}</dt><dd>${esc(info[field.key])}</dd>`)
                 .join('')}
             </dl>
             <button class="btn btn--quiet btn--sm" type="button" data-biz-manual="1">정보 고치기</button>
             ${
               isAdmin
                 ? `<button class="btn btn--primary btn--block" type="button" data-biz-contract="1">
                      ${agreement ? '이 정보로 계약서 다시 채우기' : '계약서 자동 생성'}
                    </button>`
                 : `<p class="tiny muted">대표가 확인하고 계약서를 만들어 보내드립니다.</p>`
             }`
          : ''
      }
      ${
        biz && biz.open
          ? `<form class="form biz-license__form" data-biz-form="${esc(site.id)}" novalidate>
               <p class="tiny muted">${esc((biz && biz.note) || '사업자등록증에서 읽은 값입니다. 다른 칸은 직접 고쳐 주세요.')}</p>
               ${BIZ_INFO_FIELDS.map(
                 (field) => `
                 <div class="field">
                   <label for="bz-${field.key}">${esc(field.label)}</label>
                   <input class="input" id="bz-${field.key}" type="text" maxlength="120"
                          value="${esc(info[field.key] || '')}" data-biz-field="${field.key}"
                          placeholder="${esc(field.key === 'bizNumber' ? '000-00-00000' : '')}">
                 </div>`,
               ).join('')}
               <div class="btn-row btn-row--stack">
                 <button class="btn btn--primary btn--sm" type="submit">사업자정보 저장</button>
                 <button class="btn btn--ghost btn--sm" type="button" data-biz-cancel="1">닫기</button>
               </div>
             </form>`
          : ''
      }
      ${
        isAdmin && !confirmed
          ? `<button class="btn btn--quiet btn--block btn--sm" type="button" data-biz-contract="1">
               계약서 자동 생성 (사업자등록증 없이 업장 정보만으로)
             </button>`
          : ''
      }
    </div>`;
}

/** 사진 ref → 화면 주소 (store.photoThumbUrl — 썸네일 · 원본 · dataUrl 순서). */
function storePhotoUrl(ref) {
  if (!ref) return '';
  return store.photoThumbUrl(ref) || '';
}
