/**
 * photos.js — turns a camera/gallery file into two compressed JPEG data URLs:
 * a full-size copy (max 1600px, quality .78) and a 480px thumbnail for grids.
 *
 * Everything happens on the device, before anything is stored, so a 4MB phone
 * photo becomes ~180KB and the app stays inside the browser storage quota.
 *
 * v2.16.4 — 원본 그대로 내려받기
 *  · 화면·보고서에 쓰는 압축 사진(dataUrl)은 그대로 두고, 직원이 고른 **원본 파일**을
 *    함께 넘겨 Storage(ecoclean-files)에 따로 보관합니다. 사진 참조에는 `originalAsset`
 *    주소만 남으므로 기기 저장 공간(IndexedDB)은 늘지 않습니다.
 *  · [원본 내려받기]는 Storage 공개 주소를 fetch → Blob → <a download> 로 저장합니다.
 *    (새 탭으로 열기만 하던 예전 방식 대신 실제 파일이 내려옵니다.)
 */

export const MAX_EDGE = 1600;
export const THUMB_EDGE = 480;
export const FULL_QUALITY = 0.78;
export const THUMB_QUALITY = 0.62;

/**
 * 원본 파일 업로드 상한. Supabase 무료 저장소는 1GB 이므로, 한 장에 15MB 를 넘는
 * 파일(대개 20MP 이상 원본)은 올리지 않고 화면용 사진만 남깁니다.
 */
export const ORIGINAL_MAX_BYTES = 15 * 1024 * 1024;

function loadImageElement(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('사진을 읽지 못했습니다. 다른 사진으로 시도해 주세요.'));
    image.src = url;
  });
}

/** Decode a File/Blob into something drawable, honouring EXIF rotation. */
async function decode(source) {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(source, { imageOrientation: 'from-image' });
    } catch (error) {
      /* fall through to <img> */
    }
    try {
      return await createImageBitmap(source);
    } catch (error) {
      /* fall through to <img> */
    }
  }
  const url = URL.createObjectURL(source);
  try {
    return await loadImageElement(url);
  } finally {
    // The bitmap has copied the pixels by now.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

function drawScaled(source, maxEdge) {
  const sourceWidth = source.width || source.naturalWidth || 0;
  const sourceHeight = source.height || source.naturalHeight || 0;
  if (!sourceWidth || !sourceHeight) throw new Error('사진 크기를 확인할 수 없습니다.');

  const scale = Math.min(1, maxEdge / Math.max(sourceWidth, sourceHeight));
  const width = Math.max(1, Math.round(sourceWidth * scale));
  const height = Math.max(1, Math.round(sourceHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, width, height);

  return { canvas, width, height };
}

/**
 * 원본 파일을 사진 참조와 함께 넘길 수 있는 모양으로 정리합니다.
 * @returns {{blob: Blob, name: string, type: string, size: number, skipped: string}|null}
 */
export function originalRecord(file) {
  if (!file || typeof file !== 'object') return null;
  const blob = file.blob || file;
  const size = Number(blob.size || file.size || 0);
  if (!size || typeof blob.slice !== 'function') return null;
  const type = String(blob.type || file.type || '').toLowerCase();
  const name = String(file.name || blob.name || '');
  return {
    blob,
    name,
    type,
    size,
    skipped: size > ORIGINAL_MAX_BYTES ? 'too-large' : '',
  };
}

/** 파일 이름에 쓸 확장자 — MIME 보다 실제 파일 이름을 먼저 믿습니다. */
export function extensionOf(type = '', name = '') {
  const named = /\.([a-z0-9]{2,5})$/i.exec(String(name || ''));
  if (named) return named[1].toLowerCase().replace('jpeg', 'jpg');
  const value = String(type || '').toLowerCase();
  if (value.includes('png')) return 'png';
  if (value.includes('webp')) return 'webp';
  if (value.includes('heic') || value.includes('heif')) return 'heic';
  if (value.includes('gif')) return 'gif';
  if (value.includes('pdf')) return 'pdf';
  return 'jpg';
}

/** 내려받기 파일 이름 — 한글 이름이 깨지지 않도록 영문·숫자·하이픈만 남깁니다. */
export function safeBaseName(base, fallback = 'kec-photo') {
  const cleaned = String(base || '')
    .normalize('NFKC')
    .replace(/[^0-9A-Za-z._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '');
  return cleaned || fallback;
}

function triggerDownload(href, filename = '', { newTab = false } = {}) {
  if (!href || typeof document === 'undefined' || !document.body) return false;
  const link = document.createElement('a');
  link.href = href;
  if (filename) link.download = filename;
  if (newTab) {
    link.target = '_blank';
    link.rel = 'noopener';
  }
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    try { link.remove(); } catch (error) { /* already gone */ }
  }, 1000);
  return true;
}

/**
 * 사진 한 장을 실제 파일로 내려받습니다.
 * @returns {Promise<'downloaded'|'opened'|'failed'>}
 *   downloaded — Blob 으로 받아 저장(원본 화질 그대로, data: 주소 포함)
 *   opened — 브라우저가 막아 새 탭/저장 주소로 넘김(길게 눌러 저장)
 *   failed — 주소가 없거나 받지 못함
 */
export async function downloadFile(url, { filename = '', fallbackName = '' } = {}) {
  const href = String(url || '').trim();
  if (!href) return 'failed';
  const name = filename || fallbackName || 'kec-photo.jpg';

  // 기기에 이미 있는 사진(data:)은 그대로 저장합니다.
  if (/^data:/i.test(href)) {
    return triggerDownload(href, name) ? 'downloaded' : 'failed';
  }

  if (typeof fetch === 'function') {
    try {
      const response = await fetch(href, { cache: 'no-store', credentials: 'omit', mode: 'cors' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const blob = await response.blob();
      if (!blob || !blob.size) throw new Error('empty file');
      const objectUrl = URL.createObjectURL(blob);
      triggerDownload(objectUrl, name);
      setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
      return 'downloaded';
    } catch (error) {
      console.warn('[photos] 파일을 직접 받지 못해 저장 주소로 넘깁니다', error);
    }
  }

  // Storage 공개 주소는 ?download=이름 으로 파일 저장을 지원합니다(교차 출처).
  if (/^https?:/i.test(href)) {
    const forced = `${href}${href.includes('?') ? '&' : '?'}download=${encodeURIComponent(name)}`;
    return triggerDownload(forced, '', { newTab: true }) ? 'opened' : 'failed';
  }
  return 'failed';
}

/** 사진 여러 장을 차례로 내려받습니다(휴대폰이 여러 파일 저장을 물어볼 수 있음). */
export async function downloadFiles(items, { delay = 400, onEach = null } = {}) {
  const list = (items || []).filter((item) => item && item.url);
  const result = { total: list.length, downloaded: 0, opened: 0, failed: 0 };
  for (let index = 0; index < list.length; index += 1) {
    const item = list[index];
    if (typeof onEach === 'function') {
      try { onEach(index, list.length); } catch (error) { /* ignore */ }
    }
    const outcome = await downloadFile(item.url, { filename: item.filename });
    if (outcome === 'downloaded') result.downloaded += 1;
    else if (outcome === 'opened') result.opened += 1;
    else result.failed += 1;
    if (index < list.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  return result;
}

export function dataUrlBytes(dataUrl) {
  if (!dataUrl) return 0;
  const base64 = String(dataUrl).split(',')[1] || '';
  return Math.round((base64.length * 3) / 4);
}

/**
 * @param {File|Blob} file
 * @param {{keepOriginal?: boolean}} options keepOriginal=false 면 원본을 함께 넘기지 않습니다(샘플 사진).
 * @returns {Promise<{dataUrl: string, thumb: string, width: number, height: number, bytes: number,
 *   original: object|null, originalBytes: number, originalName: string, originalSkipped: string}>}
 */
export async function preparePhoto(file, { keepOriginal = true } = {}) {
  if (!file) throw new Error('사진 파일이 없습니다.');
  if (file.type && !/^image\//.test(file.type)) {
    throw new Error('이미지 파일만 올릴 수 있습니다.');
  }
  if (file.size && file.size > 40 * 1024 * 1024) {
    throw new Error('40MB 이하 사진만 올릴 수 있습니다.');
  }

  const original = keepOriginal ? originalRecord(file) : null;
  const source = await decode(file);
  try {
    const full = drawScaled(source, MAX_EDGE);
    const thumb = drawScaled(source, THUMB_EDGE);
    const dataUrl = full.canvas.toDataURL('image/jpeg', FULL_QUALITY);
    const thumbUrl = thumb.canvas.toDataURL('image/jpeg', THUMB_QUALITY);
    return {
      dataUrl,
      thumb: thumbUrl,
      width: full.width,
      height: full.height,
      bytes: dataUrlBytes(dataUrl),
      original,
      originalBytes: original ? original.size : 0,
      originalName: original ? original.name : '',
      originalSkipped: original ? original.skipped : '',
    };
  } finally {
    if (source && typeof source.close === 'function') source.close();
  }
}

/**
 * Fetch one of the bundled sample photos and run it through the real pipeline —
 * this is how the demo fills a report without a camera.
 */
export async function prepareSamplePhoto(url) {
  const response = await fetch(url, { cache: 'force-cache' });
  if (!response.ok) throw new Error('샘플 사진을 불러오지 못했습니다.');
  const blob = await response.blob();
  // 번들 샘플은 이미 압축된 그림이라 원본을 따로 올리지 않습니다.
  return preparePhoto(blob, { keepOriginal: false });
}

/**
 * Canvas-only placeholder used when no network/camera is available and the
 * sample photo cannot be fetched — keeps the demo free of broken images.
 */
export function makePlaceholderPhoto({ title = '현장 사진', subtitle = '' } = {}) {
  const width = 1200;
  const height = 900;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, '#14532d');
  gradient.addColorStop(0.62, '#0d3a22');
  gradient.addColorStop(1, '#082615');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = 'rgba(140, 191, 79, .28)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 6; i += 1) {
    ctx.beginPath();
    ctx.arc(width * 0.82, height * 0.16, 120 + i * 62, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.fillStyle = 'rgba(140, 191, 79, .92)';
  ctx.fillRect(90, 92, 46, 6);

  ctx.fillStyle = '#ffffff';
  ctx.font = '700 62px -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
  ctx.fillText(title, 90, 200, width - 180);

  if (subtitle) {
    ctx.fillStyle = 'rgba(255,255,255,.72)';
    ctx.font = '400 34px -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
    ctx.fillText(subtitle, 90, 258, width - 180);
  }

  ctx.fillStyle = 'rgba(255,255,255,.5)';
  ctx.font = '400 28px -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
  ctx.fillText('코리아 에코크린 데모 이미지', 90, height - 90);

  const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
  return {
    dataUrl,
    thumb: dataUrl,
    width,
    height,
    bytes: dataUrlBytes(dataUrl),
  };
}
