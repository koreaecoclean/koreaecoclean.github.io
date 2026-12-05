/**
 * js/views/coord-picker.js — 지도에서 업장 좌표 지정 (v2.25.0 · #5517)
 *
 *  주소만으로는 건물 위치가 어긋날 수 있어, 대표가 지도를 보며 핀을 정확히 놓습니다.
 *  · 지도(OpenStreetMap 타일) · 핀은 항상 화면 가운데 — 지도를 움직여 맞춥니다.
 *  · [현재 위치] 정밀 → 저정밀 자동 재시도(geo.js)
 *  · [주소로 찾기] 무료 지오코딩(geo.js) — 주소를 넣고 누르면 그 자리로 이동
 *  · [이 위치로 저장] 좌표를 돌려줍니다.
 *
 *  Leaflet 은 assets/vendor/leaflet 에 함께 넣어 두어 인터넷이 느려도 열립니다(타일만 온라인 필요).
 */

import { bestPosition, geocodeAddress, formatLatLng, accuracyText, geoErrorInfo, positionSummary } from '../geo.js';
import { toast } from '../ui.js';

const LEAFLET_JS = '/app/assets/vendor/leaflet/leaflet.js';
const LEAFLET_CSS = '/app/assets/vendor/leaflet/leaflet.css';
const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_ATTR = '지도 © OpenStreetMap 기여자';

let leafletPromise = null;
let picker = null;

function loadLeaflet() {
  if (window.L && window.L.map) return Promise.resolve(window.L);
  if (leafletPromise) return leafletPromise;
  leafletPromise = new Promise((resolve, reject) => {
    if (!document.querySelector('link[data-leaflet]')) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = LEAFLET_CSS;
      link.dataset.leaflet = '1';
      document.head.appendChild(link);
    }
    if (window.L && window.L.map) {
      resolve(window.L);
      return;
    }
    const script = document.createElement('script');
    script.src = LEAFLET_JS;
    script.async = true;
    script.onload = () => (window.L ? resolve(window.L) : reject(new Error('지도를 불러오지 못했습니다.')));
    script.onerror = () => reject(new Error('지도를 불러오지 못했습니다.'));
    document.head.appendChild(script);
  }).catch((error) => {
    leafletPromise = null;
    throw error;
  });
  return leafletPromise;
}

function els(root) {
  return {
    map: root.querySelector('[data-cp-map]'),
    status: root.querySelector('[data-cp-status]'),
    lat: root.querySelector('[data-cp-lat]'),
    lng: root.querySelector('[data-cp-lng]'),
    address: root.querySelector('[data-cp-address]'),
  };
}

function setStatus(root, text, tone = '') {
  const node = els(root).status;
  if (!node) return;
  node.textContent = text || '';
  node.className = `coord-picker__status${tone ? ` is-${tone}` : ''}`;
}

function paintCoords(root) {
  const { lat, lng } = els(root);
  if (!picker) return;
  if (lat) lat.value = formatLatLng(picker.lat, picker.lng).split(',')[0] || '';
  if (lng) lng.value = formatLatLng(picker.lat, picker.lng).split(',')[1]?.trim() || '';
  const out = root.querySelector('[data-cp-readout]');
  if (out) {
    out.textContent = picker.lat === null || picker.lng === null ? '아직 위치를 정하지 않았습니다.' : `${formatLatLng(picker.lat, picker.lng)}${picker.accuracy ? ` · ${accuracyText(picker.accuracy)}` : ''}`;
  }
}

function moveTo(root, lat, lng, { zoom = 17, accuracy = null, source = '' } = {}) {
  if (!picker || !picker.map) return;
  picker.lat = Number(lat);
  picker.lng = Number(lng);
  picker.accuracy = accuracy;
  picker.source = source || picker.source || 'map';
  picker.map.setView([picker.lat, picker.lng], zoom);
  paintCoords(root);
}

export function isCoordPickerOpen() {
  return !!picker;
}

export function closeCoordPicker(result = null) {
  if (!picker) return;
  const { root, resolve } = picker;
  if (picker.map) {
    try {
      picker.map.remove();
    } catch (error) {
      /* 지도 정리 실패는 무시 */
    }
  }
  root.remove();
  document.body.classList.remove('coord-picker-open');
  picker = null;
  if (resolve) resolve(result);
}

/**
 * 지도 좌표 지정 창을 엽니다.
 *  openCoordPicker({ siteName, lat, lng, address }) → Promise<{lat,lng,source}|null>
 */
export async function openCoordPicker({ siteName = '', lat = null, lng = null, address = '', title = '' } = {}) {
  if (picker) closeCoordPicker(null);

  const root = document.createElement('div');
  root.className = 'coord-picker';
  root.dataset.coordPicker = '1';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', '지도에서 업장 위치 지정');
  root.innerHTML = `
    <div class="coord-picker__card">
      <div class="coord-picker__head">
        <div>
          <strong>${title || '지도에서 위치 지정'}</strong>
          <span class="tiny muted">${siteName ? `${escapeText(siteName)} · ` : ''}지도를 움직여 건물 위에 핀을 맞추세요</span>
        </div>
        <button class="icon-btn" type="button" data-cp-close aria-label="닫기">×</button>
      </div>
      <div class="coord-picker__search">
        <input class="input" type="text" data-cp-address inputmode="search" maxlength="120"
               placeholder="주소로 찾기 (예: 서울 양천구 목동동로 387)" value="${escapeAttr(address)}">
        <button class="btn btn--quiet btn--sm" type="button" data-cp-find>주소로 찾기</button>
      </div>
      <div class="coord-picker__map-wrap">
        <div class="coord-picker__map" data-cp-map></div>
        <span class="coord-picker__pin" aria-hidden="true">📍</span>
      </div>
      <p class="coord-picker__readout" data-cp-readout>아직 위치를 정하지 않았습니다.</p>
      <p class="coord-picker__status" data-cp-status></p>
      <div class="coord-picker__coords">
        <label class="field"><span class="field__label">위도</span>
          <input class="input" inputmode="decimal" data-cp-lat value="${lat === null || lat === undefined ? '' : formatLatLng(lat, lng).split(',')[0]}"></label>
        <label class="field"><span class="field__label">경도</span>
          <input class="input" inputmode="decimal" data-cp-lng value="${lat === null || lat === undefined ? '' : (formatLatLng(lat, lng).split(',')[1] || '').trim()}"></label>
      </div>
      <div class="coord-picker__actions">
        <button class="btn btn--quiet btn--sm" type="button" data-cp-here>현재 위치</button>
        <button class="btn btn--ghost btn--sm" type="button" data-cp-cancel>취소</button>
        <button class="btn btn--primary btn--sm" type="button" data-cp-save>이 위치로 저장</button>
      </div>
    </div>`;
  document.body.appendChild(root);
  document.body.classList.add('coord-picker-open');

  const done = new Promise((resolve) => {
    picker = { root, resolve, map: null, marker: null, lat: Number.isFinite(Number(lat)) ? Number(lat) : null, lng: Number.isFinite(Number(lng)) ? Number(lng) : null, accuracy: null, source: lat !== null && lat !== undefined ? 'existing' : '' };
  });

  root.addEventListener('click', (event) => {
    if (event.target.closest('[data-cp-close]') || event.target.closest('[data-cp-cancel]')) {
      closeCoordPicker(null);
      return;
    }
    if (event.target.closest('[data-cp-here]')) {
      useCurrentPosition(root);
      return;
    }
    if (event.target.closest('[data-cp-find]')) {
      findAddress(root);
      return;
    }
    if (event.target.closest('[data-cp-save]')) {
      save(root);
    }
  });
  const latInput = root.querySelector('[data-cp-lat]');
  const lngInput = root.querySelector('[data-cp-lng]');
  const readManual = () => {
    const a = Number(latInput.value);
    const b = Number(lngInput.value);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return;
    if (picker && picker.map) moveTo(root, a, b, { zoom: 17, source: 'manual' });
  };
  if (latInput) latInput.addEventListener('change', readManual);
  if (lngInput) lngInput.addEventListener('change', readManual);

  try {
    const L = await loadLeaflet();
    if (!picker) return done;
    const startLat = picker.lat;
    const startLng = picker.lng;
    const map = L.map(els(root).map, {
      center: Number.isFinite(startLat) && Number.isFinite(startLng) ? [startLat, startLng] : [37.5271, 126.9666],
      zoom: Number.isFinite(startLat) ? 17 : 13,
      zoomControl: true,
      attributionControl: true,
    });
    L.tileLayer(TILE_URL, { maxZoom: 19, attribution: TILE_ATTR }).addTo(map);
    picker.map = map;
    map.on('moveend', () => {
      const center = map.getCenter();
      if (!picker) return;
      picker.lat = Number(center.lat.toFixed(6));
      picker.lng = Number(center.lng.toFixed(6));
      picker.source = picker.source || 'map';
      paintCoords(root);
    });
    paintCoords(root);
    setTimeout(() => map.invalidateSize(), 120);
    if (!Number.isFinite(startLat) && address) findAddress(root, { quiet: true });
  } catch (error) {
    setStatus(root, '지도를 불러오지 못했습니다. 주소로 찾기·현재 위치로 좌표를 채울 수 있습니다.', 'error');
  }

  return done;
}

function escapeText(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeAttr(value) {
  return escapeText(value).replace(/"/g, '&quot;');
}

async function useCurrentPosition(root) {
  const button = root.querySelector('[data-cp-here]');
  if (button) {
    button.disabled = true;
    button.textContent = '위치 확인 중…';
  }
  setStatus(root, '정밀 위치(GPS) 확인 중…');
  try {
    const position = await bestPosition({
      onStage: (stage) => {
        if (stage && stage.label && !stage.done) setStatus(root, stage.label);
      },
    });
    setStatus(root, `현재 위치를 찾았습니다 · ${positionSummary(position)}`, 'ok');
    moveTo(root, position.lat, position.lng, { zoom: 18, accuracy: position.accuracy, source: position.mode === 'gps' ? 'gps' : 'network' });
  } catch (error) {
    const info = (error && error.info) || geoErrorInfo(error);
    setStatus(root, `${info.title} — ${info.detail}`, 'error');
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = '현재 위치';
    }
  }
}

async function findAddress(root, { quiet = false } = {}) {
  const input = els(root).address;
  const address = (input && input.value ? input.value : '').trim();
  if (!address) {
    setStatus(root, '주소를 입력해 주세요. (예: 서울 양천구 목동동로 387)', 'error');
    return;
  }
  const button = root.querySelector('[data-cp-find]');
  if (button) {
    button.disabled = true;
    button.textContent = '찾는 중…';
  }
  if (!quiet) setStatus(root, '주소로 위치를 찾는 중…');
  try {
    const found = await geocodeAddress(address);
    if (!found) {
      setStatus(root, '주소로 찾지 못했습니다. 도로명과 번지를 다시 확인하거나 지도를 직접 움직여 맞춰 주세요.', 'error');
      return;
    }
    moveTo(root, found.lat, found.lng, { zoom: found.precision === 'building' ? 18 : 16, source: 'geocode' });
    setStatus(
      root,
      found.precision === 'building'
        ? `주소로 찾았습니다 · ${found.label}`
        : `도로까지 찾았습니다 · ${found.label} — 건물 위치는 지도를 움직여 맞춰 주세요.`,
      found.precision === 'building' ? 'ok' : '',
    );
  } catch (error) {
    setStatus(root, '주소 찾기가 응답하지 않습니다. 잠시 뒤 다시 시도하거나 [현재 위치]로 채워 주세요.', 'error');
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = '주소로 찾기';
    }
  }
}

function save(root) {
  if (!picker) return;
  const latInput = root.querySelector('[data-cp-lat]');
  const lngInput = root.querySelector('[data-cp-lng]');
  const lat = Number(latInput && latInput.value ? latInput.value : picker.lat);
  const lng = Number(lngInput && lngInput.value ? lngInput.value : picker.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    setStatus(root, '먼저 지도를 움직이거나 [현재 위치]·[주소로 찾기]로 위치를 정해 주세요.', 'error');
    return;
  }
  if (lat < 33 || lat > 39 || lng < 124 || lng > 132) {
    setStatus(root, '대한민국 좌표가 아닙니다. 위치를 다시 확인해 주세요.', 'error');
    return;
  }
  const source = picker.source && picker.source !== 'existing' ? picker.source : 'map';
  closeCoordPicker({ lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)), source, accuracy: picker.accuracy || null });
}
