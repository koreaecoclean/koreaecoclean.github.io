/**
 * views/region-picker.js — 고객사 「대표 미리보기」 업장 고르기 (v2.22.0)
 *
 *  시·도 (서울시 · 경기도 · 인천광역시 …) → 구(시·군) → 동 → 업장(가나다순)
 *  순서로 한 단계씩 좁혀 들어가 업장을 고릅니다. 업장을 누르면 그 고객사 방이 열립니다.
 *
 *  · 분류는 js/region.js 의 regionTree() 가 주소를 읽어 만듭니다.
 *  · 주소가 없는 업장은 「기타」에 모입니다(추측해서 다른 지역에 넣지 않습니다).
 *  · 지금 고른 자리는 state.regionPath = { siDo, district, dong } 로만 들고 있습니다.
 */

import { esc } from '../ui.js';
import { findRegion, regionTree, REGION_OTHER, SIDO_PRIMARY } from '../region.js';

/** 빈 자리 표시 — `시·도를 고르세요`. */
export const REGION_HINTS = {
  sido: '시·도를 고르면 구가 나옵니다.',
  district: '구를 고르면 동이 나옵니다.',
  dong: '동을 고르면 업장이 가나다순으로 나옵니다.',
};

/**
 * 지금 자리(path)에서 보여 줄 단계 · 목록을 계산합니다.
 *
 * @param {Array} tree regionTree() 결과
 * @param {{siDo?:string,district?:string,dong?:string}} path
 * @returns {{level:number, siDo:string, district:string, dong:string,
 *   options:Array<{kind:string,label:string,count:number,go:object}>, sites:Array}}
 */
export function regionPickerModel(tree, path = {}) {
  const rows = Array.isArray(tree) ? tree : [];
  const siDo = String((path && path.siDo) || '');
  const district = String((path && path.district) || '');
  const dong = String((path && path.dong) || '');

  const sidoRow = siDo ? rows.find((row) => row.key === siDo) || null : null;
  const districtRow = sidoRow && district ? (sidoRow.districts || []).find((row) => row.key === district) || null : null;
  const dongRow = districtRow && dong ? (districtRow.dongs || []).find((row) => row.key === dong) || null : null;

  if (dongRow) {
    return {
      level: 4,
      siDo: sidoRow.key,
      district: districtRow.key,
      dong: dongRow.key,
      options: [],
      sites: dongRow.sites || [],
    };
  }
  if (districtRow) {
    return {
      level: 3,
      siDo: sidoRow.key,
      district: districtRow.key,
      dong: '',
      options: (districtRow.dongs || []).map((row) => ({
        kind: 'dong',
        label: row.label,
        count: row.count,
        go: { siDo: sidoRow.key, district: districtRow.key, dong: row.key },
      })),
      sites: [],
    };
  }
  if (sidoRow) {
    return {
      level: 2,
      siDo: sidoRow.key,
      district: '',
      dong: '',
      options: (sidoRow.districts || []).map((row) => ({
        kind: 'district',
        label: row.label,
        count: row.count,
        go: { siDo: sidoRow.key, district: row.key, dong: '' },
      })),
      sites: [],
    };
  }
  return {
    level: 1,
    siDo: '',
    district: '',
    dong: '',
    options: rows.map((row) => ({
      kind: 'sido',
      label: row.label,
      count: row.count,
      go: { siDo: row.key, district: '', dong: '' },
    })),
    sites: [],
  };
}

/** 자리(path)를 `data-region-go` 값 한 줄로 — `서울시|양천구|신월동`. */
export function regionGoValue(go = {}) {
  return [go.siDo || '', go.district || '', go.dong || ''].join('|');
}

/** `data-region-go` 값을 다시 자리로 — 빈 칸은 빈 문자열. */
export function parseRegionGo(value) {
  const parts = String(value || '').split('|');
  return { siDo: (parts[0] || '').trim(), district: (parts[1] || '').trim(), dong: (parts[2] || '').trim() };
}

/** 지금까지 지나온 길 — `[{label:'서울시 (2)',go:{...}}, ...]`. */
export function regionCrumbs(tree, path = {}) {
  const rows = Array.isArray(tree) ? tree : [];
  const model = regionPickerModel(rows, path);
  const crumbs = [{ label: `전체`, go: { siDo: '', district: '', dong: '' } }];
  if (!model.siDo) return crumbs;
  const sidoRow = findRegion(rows, { siDo: model.siDo });
  crumbs.push({ label: `${sidoRow.label} (${sidoRow.count})`, go: { siDo: sidoRow.key, district: '', dong: '' } });
  if (!model.district) return crumbs;
  const districtRow = findRegion(rows, { siDo: model.siDo, district: model.district });
  crumbs.push({
    label: `${districtRow.label} (${districtRow.count})`,
    go: { siDo: model.siDo, district: districtRow.key, dong: '' },
  });
  if (!model.dong) return crumbs;
  const dongRow = findRegion(rows, { siDo: model.siDo, district: model.district, dong: model.dong });
  crumbs.push({
    label: `${dongRow.label} (${dongRow.count})`,
    go: { siDo: model.siDo, district: model.district, dong: dongRow.key },
  });
  return crumbs;
}

function optionButton(option, path) {
  const active =
    (option.kind === 'sido' && option.go.siDo === path.siDo) ||
    (option.kind === 'district' && option.go.district === path.district && !!path.siDo) ||
    (option.kind === 'dong' && option.go.dong === path.dong && !!path.district);
  const empty = !option.count;
  return `<button class="region-chip${empty ? ' is-empty' : ''}" type="button"
            data-region-go="${esc(regionGoValue(option.go))}"
            aria-pressed="${active}"${empty ? ' disabled' : ''}>
            ${esc(option.label)} <strong>${option.count}</strong>
          </button>`;
}

/**
 * 업장 고르기 한 판 — 대표 미리보기 상단에 붙습니다.
 *
 * @param {object} input
 *   sites: 업장 목록, path: {siDo,district,dong}, currentSiteId, tree(넘기면 그대로 사용)
 */
export function regionPickerTemplate({ sites: siteList = [], path = {}, currentSiteId = '', tree = null } = {}) {
  const rows = Array.isArray(tree) ? tree : regionTree(siteList);
  const model = regionPickerModel(rows, path);
  const crumbs = regionCrumbs(rows, path);
  const total = rows.reduce((sum, row) => sum + Number(row.count || 0), 0);
  const levelClass = `region-picker--l${model.level}`;
  const sites = model.sites || [];

  return `
    <section class="region-picker ${levelClass}" data-region-picker data-region-level="${model.level}">
      <div class="region-picker__head">
        <strong>업장 고르기</strong>
        <span class="tiny muted" data-region-total>${total}곳 · 시·도 → 구 → 동 → 가나다순</span>
      </div>
      <div class="region-crumbs" data-region-crumbs>
        ${crumbs
          .map(
            (crumb, index) => `
          <button class="region-crumb${index === crumbs.length - 1 ? ' is-now' : ''}" type="button"
                  data-region-go="${esc(regionGoValue(crumb.go))}"
                  aria-current="${index === crumbs.length - 1 ? 'true' : 'false'}">${esc(crumb.label)}</button>
          ${index === crumbs.length - 1 ? '' : '<span class="region-crumb__sep" aria-hidden="true">›</span>'}`,
          )
          .join('')}
      </div>
      ${
        model.level < 4
          ? `<div class="region-options" data-region-options role="list">
               ${model.options.map((option) => optionButton(option, model)).join('')}
             </div>
             ${
               model.options.some((option) => option.count)
                 ? ''
                 : `<p class="region-hint tiny muted">${
                     model.level === 1 && !model.options.some((row) => SIDO_PRIMARY.includes(row.label) && row.count)
                       ? '주소가 등록된 업장이 없습니다. 업장 정보 수정에서 주소를 넣어 주세요.'
                       : REGION_HINTS[['', 'sido', 'district', 'dong'][model.level] || 'sido']
                   }</p>`
             }`
          : `<div class="region-sites" data-region-sites role="list">
               ${sites
                 .map(
                   (site) => `<button class="region-site${site.id === currentSiteId ? ' is-now' : ''}" type="button"
                       role="listitem" data-preview-site="${esc(site.code)}"
                       aria-pressed="${site.id === currentSiteId}">
                       <span class="region-site__name">${esc(site.name)}</span>
                       <span class="region-site__meta">${esc(site.code)}${site.frequency ? ` · ${esc(site.frequency)}` : ''}</span>
                     </button>`,
                 )
                 .join('') || '<p class="region-hint tiny muted">이 동에 업장이 없습니다.</p>'}
             </div>`
      }
      ${total === 0 ? `<p class="region-hint tiny muted">${esc(REGION_OTHER)}에 주소 없는 업장이 모입니다.</p>` : ''}
    </section>
  `;
}
