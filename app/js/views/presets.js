/**
 * views/presets.js — 정해진 청소공정 · 정해진 비품 (v2.18.1)
 *
 *  · 최고관리자(대표): 이름을 넣어 목록에 추가하고, 각 이름 옆 `×` 로 뺍니다.
 *  · 고객 · 담당팀: 목록을 눌러 씁니다(공정은 업체방 공정에 이어 붙이기 /
 *    비품은 품목 칸 채우기). 목록 수정 버튼은 보이지 않습니다.
 *
 * 저장은 store(meta 'presets') — 대표만 쓰고, 모든 기기가 같은 목록을 읽습니다.
 * 이 파일은 화면 조각(HTML)과 클릭 처리를 함께 들고 있어
 * 고객사 방 · 담당팀 방 · 관리자 화면이 같은 부품을 씁니다.
 */

import { esc, toast, confirmDialog } from '../ui.js';
import { store, PRESET_KINDS, PRESET_NAME_MAX } from '../store.js';

/**
 * 이름 하나 — 클릭 버튼 + (대표면) × 삭제 버튼.
 *  clickable=false 는 '관리 칸'에서 씁니다(누르면 동작하는 버튼이 아니라 이름표).
 */
export function presetChipHtml(kind, name, { removable = false, clickable = true } = {}) {
  const attr = kind === 'process' ? 'data-process-preset' : 'data-supply-preset';
  const title = kind === 'process' ? '청소공정에 이어 붙이기' : '품목명에 넣기';
  const label = clickable
    ? `<button class="chip chip--preset" type="button" ${attr}="${esc(name)}"
              title="${esc(name)} · ${esc(title)}">${esc(name)}</button>`
    : `<span class="chip chip--preset chip--static">${esc(name)}</span>`;
  return `
    <span class="preset-chip" data-preset-chip="${esc(name)}">
      ${label}
      ${
        removable
          ? `<button class="chip-x" type="button" data-preset-remove="${esc(kind)}" data-preset-name="${esc(name)}"
                     title="${esc(name)} 목록에서 빼기" aria-label="${esc(name)} 목록에서 빼기">×</button>`
          : ''
      }
    </span>`;
}

/** 목록 버튼들 — 어느 화면이든 이 상자 하나만 다시 그리면 됩니다. */
export function presetChipsHtml(kind, { removable = false, clickable = true } = {}) {
  const list = store.presetsFor(kind);
  if (!list.length) {
    const label = kind === 'process' ? '공정' : '비품';
    return `<span class="tiny muted preset-empty">정해진 ${esc(label)}이 아직 없습니다. 아래에서 이름을 추가해 주세요.</span>`;
  }
  return list.map((name) => presetChipHtml(kind, name, { removable, clickable })).join('');
}

/** 이름 추가 줄 — form 이 아니라 div 입니다(청소공정 form 안에도 들어가므로). */
export function presetAddHtml(kind, { placeholder = '' } = {}) {
  const label = PRESET_KINDS[kind] ? PRESET_KINDS[kind].label : '이름';
  return `
    <div class="preset-add" data-preset-add="${esc(kind)}">
      <input class="input preset-add__input" type="text" maxlength="${PRESET_NAME_MAX}"
             data-preset-new aria-label="새 ${esc(label)} 이름"
             placeholder="${esc(placeholder || `예: ${kind === 'process' ? '에어컨 필터 청소' : '핸드타월'}`)}">
      <button class="btn btn--quiet btn--sm" type="button" data-preset-add-button="${esc(kind)}">+ 목록에 추가</button>
    </div>`;
}

/**
 * 업체방(대표 미리보기) · 관리자 현장 정보의 「청소 공정」 위에 붙이는 칸.
 *  · 누르면 아래 textarea 끝에 ` → 이름`(여러 줄이면 새 줄)으로 이어 붙습니다.
 */
export function processPresetFieldHtml({ editable = true } = {}) {
  return `
    <div class="field preset-field" data-preset-block="process" data-preset-editable="${editable ? '1' : '0'}">
      <label>정해진 청소공정 <span class="tiny muted">— 누르면 아래 공정에 순서대로 붙습니다</span></label>
      <div class="chips preset-chips" data-preset-chips="process" data-preset-removable="${editable ? '1' : '0'}">
        ${presetChipsHtml('process', { removable: editable })}
      </div>
      ${editable ? presetAddHtml('process') : ''}
    </div>`;
}

/**
 * 비품 요청 위의 「정해진 비품」 관리 칸 — 대표에게만 보입니다.
 *  · 고객 · 담당팀이 쓰는 버튼 목록은 요청 form 안에 따로(presetChipsHtml) 있습니다.
 */
export function supplyPresetManageHtml({ editable = true } = {}) {
  if (!editable) return '';
  return `
    <div class="preset-manage" data-preset-block="supply">
      <div class="preset-manage__head">
        <strong>정해진 비품</strong>
        <span class="tiny muted">× 를 누르면 목록에서 빠집니다 · 이미 올린 요청은 그대로 남습니다</span>
      </div>
      <div class="chips preset-chips" data-preset-chips="supply" data-preset-removable="1" data-preset-clickable="0">
        ${presetChipsHtml('supply', { removable: true, clickable: false })}
      </div>
      ${presetAddHtml('supply', { placeholder: '예: 핸드타월 · 락스 · 고무장갑' })}
    </div>`;
}

/** 목록이 바뀌면 화면의 모든 버튼 상자를 다시 그립니다(입력 중인 글은 건드리지 않습니다). */
export function refreshPresetChips(kind) {
  if (typeof document === 'undefined' || !document.querySelectorAll) return;
  document.querySelectorAll(`[data-preset-chips="${kind}"]`).forEach((box) => {
    const removable = box.dataset && box.dataset.presetRemovable === '1';
    const clickable = !box.dataset || box.dataset.presetClickable !== '0';
    box.innerHTML = presetChipsHtml(kind, { removable, clickable });
  });
}

/** 청소공정 textarea — 업체방 · 관리자 현장 정보 두 곳을 모두 찾습니다. */
function processTextareaOf(node) {
  const form = node.closest ? node.closest('form') : null;
  const scope = form || (node.closest ? node.closest('[data-customer-process], [data-site-details]') : null);
  if (!scope || !scope.querySelector) return null;
  return (
    scope.querySelector('[data-customer-process-input]') ||
    scope.querySelector('[data-ops-field="process"]') ||
    null
  );
}

/** 클릭 처리 — 처리했으면 true. 고객사 · 담당팀 · 관리자 화면이 모두 이 함수를 부릅니다. */
export async function handlePresetClick(event, { actor = null } = {}) {
  /* 1) 목록에 추가 */
  const addButton = event.target.closest('[data-preset-add-button]');
  if (addButton) {
    const kind = addButton.dataset.presetAddButton || '';
    const box = addButton.closest('[data-preset-add]');
    const input = box ? box.querySelector('[data-preset-new]') : null;
    const name = input ? input.value : '';
    const info = PRESET_KINDS[kind];
    if (!info) return true;
    if (!String(name || '').trim()) {
      toast('추가할 이름을 입력해 주세요.', { tone: 'error' });
      if (input) input.focus({ preventScroll: true });
      return true;
    }
    addButton.disabled = true;
    try {
      const saved = await store.addPreset(kind, name, { actor });
      if (input) input.value = '';
      refreshPresetChips(kind);
      toast(`정해진 ${info.label}에 「${saved.name}」을(를) 넣었습니다. 다른 기기에도 그대로 보입니다.`);
    } catch (error) {
      addButton.disabled = false;
      toast(error.message || '목록에 넣지 못했습니다. 잠시 후 다시 시도해 주세요.', { tone: 'error' });
    }
    return true;
  }

  /* 2) 목록에서 빼기 */
  const remove = event.target.closest('[data-preset-remove]');
  if (remove) {
    const kind = remove.dataset.presetRemove || '';
    const name = remove.dataset.presetName || '';
    const info = PRESET_KINDS[kind];
    if (!info) return true;
    const ok = await confirmDialog({
      title: `정해진 ${info.label}에서 뺄까요?`,
      message: `「${name}」을(를) 목록에서 지웁니다. 이미 저장한 ${kind === 'process' ? '청소공정 글' : '비품 요청'}은 그대로 남습니다.`,
      confirmLabel: '목록에서 빼기',
    });
    if (!ok) return true;
    remove.disabled = true;
    try {
      await store.removePreset(kind, name, { actor });
      refreshPresetChips(kind);
      toast(`정해진 ${info.label}에서 「${name}」을(를) 뺐습니다.`);
    } catch (error) {
      remove.disabled = false;
      toast(error.message || '목록에서 빼지 못했습니다. 잠시 후 다시 시도해 주세요.', { tone: 'error' });
    }
    return true;
  }

  /* 3) 청소공정에 이어 붙이기 */
  const processChip = event.target.closest('[data-process-preset]');
  if (processChip) {
    const name = processChip.dataset.processPreset || '';
    const area = processTextareaOf(processChip);
    if (!area) {
      toast('청소공정 입력칸을 찾지 못했습니다. 화면을 새로 고쳐 주세요.', { tone: 'error' });
      return true;
    }
    const before = String(area.value || '');
    // store 의 규칙과 같은 결과 — 빈 칸은 이름만, 한 줄은 ` → `, 여러 줄은 새 줄.
    const next = appendToText(before, name);
    area.value = next;
    area.focus({ preventScroll: true });
    try {
      const end = area.value.length;
      if (typeof area.setSelectionRange === 'function') area.setSelectionRange(end, end);
    } catch (error) {
      /* 기기에 따라 선택 위치를 못 옮겨도 값은 들어갑니다. */
    }
    processChip.classList.add('is-on');
    if (typeof setTimeout === 'function') setTimeout(() => processChip.classList.remove('is-on'), 700);
    return true;
  }

  /* 4) 비품 품목 칸 채우기 */
  const supplyChip = event.target.closest('[data-supply-preset]');
  if (supplyChip) {
    const name = supplyChip.dataset.supplyPreset || '';
    const form = supplyChip.closest('form');
    const input = form ? form.querySelector('[data-need-item]') : null;
    if (!input) {
      toast('비품 요청 칸을 찾지 못했습니다. 화면을 새로 고쳐 주세요.', { tone: 'error' });
      return true;
    }
    input.value = name;
    input.focus({ preventScroll: true });
    const spec = form.querySelector('[data-need-spec]');
    if (spec && !spec.value) spec.focus({ preventScroll: true });
    form.querySelectorAll('[data-supply-preset]').forEach((chip) => {
      chip.setAttribute('aria-pressed', String(chip === supplyChip));
    });
    return true;
  }

  return false;
}

/** store.appendProcessPreset 과 같은 규칙(화면 쪽 사본). */
function appendToText(text, name) {
  const preset = String(name || '').trim();
  const current = String(text || '').replace(/\s+$/, '');
  if (!preset) return current;
  if (!current) return preset;
  if (/[→>]$/.test(current)) return `${current} ${preset}`;
  return `${current}${current.includes('\n') ? '\n' : ' → '}${preset}`;
}
