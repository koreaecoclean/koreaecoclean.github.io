/**
 * contract-pdf.js — 계약서 PDF (간인 포함) · v2.34.0
 *
 *  대표 지시(2026-12-09)
 *   · “계약서 사이사이마다 회사 도장이 간인으로 들어가게, 고객사나 팀장이 서명한 서명도
 *     계약서 사이사이마다 간인으로 찍힐 수 있게”
 *   · 완료된 계약서를 그 이메일로 PDF 첨부로 받아 본다.
 *
 *  만드는 방법(무료 · 서버 없음)
 *   ① 화면에 그려진 계약서 서식(article.doc)을 html2canvas 로 한 장의 긴 그림으로 굽습니다.
 *   ② A4 한 장 높이로 자르되, 글자가 걸리지 않도록 **가장 흰 줄**에서 자릅니다.
 *   ③ 장과 장이 이어지는 경계에 회사 직인과 서명을 **반씩** 걸쳐 찍습니다(진짜 간인처럼
 *      앞장 아래쪽에 위쪽 반, 뒷장 위쪽에 아래쪽 반).
 *   ④ 페이지 그림들을 report-pdf.js 의 PDF 조립기로 묶습니다.
 *
 *  html2canvas 는 무료(MIT) 라이브러리이며 CDN 에서 한 번만 불러옵니다.
 *  불러오지 못하면 호출한 화면이 브라우저 인쇄(window.print)로 넘어갑니다.
 */

import { buildPdfFromJpegPages } from './report-pdf.js';
import { COMPANY_SEAL_SRC } from './seal.js';

const HTML2CANVAS_CDN = 'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js';

/** A4 (96dpi) — 794 × 1123 px */
export const PAGE = {
  width: 794,
  height: 1123,
  marginX: 40,
  marginTop: 34,
  marginBottom: 34,
};

/** 한 장에 담기는 내용 높이 */
export const CONTENT_HEIGHT = PAGE.height - PAGE.marginTop - PAGE.marginBottom;

/**
 * 간인 자리 — 장 경계 위아래로 비워 두는 띠(px).
 *  도장 · 서명이 본문 글자를 가리지 않도록, 경계 쪽에 이만큼 여백을 두고 그 한가운데에 찍습니다.
 *  (아래 띠 중심과 위 띠 중심이 종이 끝에서 같은 거리라, 두 장을 맞대면 한 도장이 됩니다.)
 */
export const STAMP_BAND = 46;

let html2canvasLoader = null;

export function loadHtml2Canvas() {
  if (typeof window !== 'undefined' && window.html2canvas) return Promise.resolve(window.html2canvas);
  if (html2canvasLoader) return html2canvasLoader;
  html2canvasLoader = new Promise((resolve, reject) => {
    if (typeof document === 'undefined') {
      reject(new Error('이 화면에서는 PDF를 만들 수 없습니다.'));
      return;
    }
    const script = document.createElement('script');
    script.src = HTML2CANVAS_CDN;
    script.async = true;
    script.onload = () => {
      if (window.html2canvas) resolve(window.html2canvas);
      else reject(new Error('PDF 도구를 준비하지 못했습니다.'));
    };
    script.onerror = () => {
      html2canvasLoader = null;
      reject(new Error('PDF 도구를 내려받지 못했습니다. 인터넷 연결을 확인해 주세요.'));
    };
    document.head.appendChild(script);
  });
  return html2canvasLoader;
}

/**
 * 자를 위치 고르기 — 목표 지점 근처에서 **글자가 가장 적은 줄**(흰 줄)을 찾습니다.
 * 순수 함수라 테스트에서 그대로 검사합니다.
 *
 * @param {number[]} inkCounts 줄마다 잉크(어두운 픽셀) 수
 * @param {{start?:number,totalHeight:number,pageContentHeight:number}} options
 * @returns {number[]} [시작, 경계1, 경계2, …, 끝]
 */
export function planSliceBoundaries(inkCounts, { start = 0, totalHeight, pageContentHeight } = {}) {
  const height = Math.max(0, Number(totalHeight) || 0);
  const page = Math.max(120, Number(pageContentHeight) || CONTENT_HEIGHT);
  const bounds = [start];
  let cursor = start;
  let guard = 0;
  while (height - cursor > page && guard < 200) {
    guard += 1;
    const target = cursor + page;
    const lo = Math.max(cursor + Math.floor(page * 0.55), target - 90);
    const hi = Math.min(height - 1, target + 24);
    let best = target;
    let bestInk = Infinity;
    for (let y = lo; y <= hi; y += 1) {
      const ink = Number(inkCounts[y]) || 0;
      if (ink < bestInk || (ink === bestInk && y > best)) {
        bestInk = ink;
        best = y;
      }
    }
    if (best <= cursor) best = target;
    bounds.push(best);
    cursor = best;
  }
  bounds.push(height);
  return bounds;
}

/**
 * 띠(간인 자리)를 비워 두는 장 나누기.
 *  첫 장은 아래쪽에만 띠가 있고, 가운데 장은 위아래 모두, 마지막 장은 위쪽에만 띠가 있습니다.
 *  그래서 첫 장은 firstHeight, 그다음 장들은 middleHeight 만큼 담습니다.
 */
export function planBandedSlices(inkCounts, { start = 0, totalHeight, firstHeight, middleHeight } = {}) {
  const height = Math.max(0, Number(totalHeight) || 0);
  const first = Math.max(120, Number(firstHeight) || CONTENT_HEIGHT);
  const middle = Math.max(120, Number(middleHeight) || CONTENT_HEIGHT);
  const bounds = [start];
  let cursor = start;
  let index = 0;
  let guard = 0;
  while (guard < 300) {
    guard += 1;
    const pageHeight = index === 0 ? first : middle;
    if (height - cursor <= pageHeight) break;
    const target = cursor + pageHeight;
    const lo = Math.max(cursor + Math.floor(pageHeight * 0.6), target - 80);
    const hi = Math.min(height - 1, target);
    let best = target;
    let bestInk = Infinity;
    for (let y = lo; y <= hi; y += 1) {
      const ink = Number(inkCounts[y]) || 0;
      if (ink < bestInk || (ink === bestInk && y > best)) {
        bestInk = ink;
        best = y;
      }
    }
    if (best <= cursor) best = target;
    bounds.push(best);
    cursor = best;
    index += 1;
  }
  bounds.push(height);
  return bounds;
}


/**
 * 서명처럼 **다른 주소(Supabase Storage)** 에 있는 그림을 PDF 용지에 그대로 넣기 위해
 * 미리 data URL 로 바꿔 둡니다. (그림을 그대로 두면 캔버스가 오염되어 PDF 로 저장할 수 없습니다.)
 */
async function inlineAllImages(root) {
  const images = Array.from(root.querySelectorAll('img'));
  await Promise.all(
    images.map(async (img) => {
      const src = img.getAttribute('src') || '';
      if (!src || src.startsWith('data:')) return;
      let absolute = '';
      try {
        absolute = new URL(src, window.location.href);
      } catch (error) {
        return;
      }
      // 같은 주소의 그림(회사 직인 등)도 data URL 로 바꿔 두면 html2canvas 가 확실히 그립니다.
      try {
        const response = await fetch(absolute.href, { mode: 'cors', credentials: 'omit' });
        if (!response.ok) throw new Error('not ok');
        const blob = await response.blob();
        const dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('read fail'));
          reader.readAsDataURL(blob);
        });
        img.setAttribute('src', dataUrl);
        img.removeAttribute('crossorigin');
      } catch (error) {
        // 가져오지 못한 그림은 지웁니다 — 그림 하나 때문에 PDF 전체를 잃지 않게.
        img.removeAttribute('src');
        img.style.visibility = 'hidden';
      }
    }),
  );
}

function canvasFactory(width, height) {
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(width));
  out.height = Math.max(1, Math.round(height));
  return out;
}

function inkRowCounts(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const counts = new Array(canvas.height).fill(0);
  const stepX = Math.max(1, Math.floor(canvas.width / 500));
  for (let y = 0; y < canvas.height; y += 1) {
    let ink = 0;
    const row = y * canvas.width * 4;
    for (let x = 0; x < canvas.width; x += stepX) {
      const index = row + x * 4;
      if (data[index] < 210 || data[index + 1] < 210 || data[index + 2] < 210) ink += 1;
    }
    counts[y] = ink;
  }
  return counts;
}

/**
 * 그림 주소를 data URL 로 바꿉니다 — 다른 주소(서명 이미지)를 그대로 <img> 로 읽으면
 * 캔버스가 오염되어 PDF 로 저장할 수 없습니다.
 */
async function toDataUrlSafe(src) {
  const value = String(src || '');
  if (!value || value.startsWith('data:')) return value;
  try {
    const response = await fetch(value, { mode: 'cors', credentials: 'omit' });
    if (!response.ok) return '';
    const blob = await response.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => resolve('');
      reader.readAsDataURL(blob);
    });
  } catch (error) {
    return '';
  }
}

function loadImageSafely(src) {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

function canvasToJpeg(canvas, quality = 0.9) {
  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  const base64 = String(dataUrl).split(',')[1] || '';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

/**
 * 경계에 도장 · 서명을 반씩 찍습니다.
 *  pageCanvas 의 edgeY 를 기준으로 top=false 면 위쪽 반, top=true 면 아래쪽 반을 그립니다.
 */
export function stampBoundary(ctx, { centerY, side, width, seal, signature, sealSize = 92, signWidth = 84 }) {
  if (!seal && !signature) return;
  ctx.save();
  ctx.beginPath();
  if (side === 'top') ctx.rect(0, 0, width, centerY);
  else ctx.rect(0, centerY, width, PAGE.height - centerY);
  ctx.clip();
  const baseX = width - PAGE.marginX - sealSize / 2 + 22;
  if (seal) {
    ctx.globalAlpha = 0.9;
    ctx.drawImage(seal, baseX - sealSize / 2, centerY - sealSize / 2, sealSize, sealSize);
  }
  if (signature) {
    ctx.globalAlpha = 1;
    const ratio = signature.height && signature.width ? signature.height / signature.width : 0.45;
    const height = signWidth * ratio;
    ctx.drawImage(signature, baseX - sealSize / 2 - signWidth - 14, centerY - height / 2, signWidth, height);
  }
  ctx.restore();
}

/**
 * 계약서 서식 → PDF.
 * @param {object} input
 *   element      화면에 그려진 계약서 article.doc
 *   title        파일 · PDF 제목
 *   signature    서명 이미지(data URL) — 없으면 도장만
 *   seal         직인 이미지 주소 (기본: 앱의 회사 직인)
 *   onProgress   0~1 진행률
 * @returns {Promise<{blob:Blob,pageCount:number,bytes:number}>}
 */
export async function buildContractPdf({ element, title = 'contract', signature = '', seal = COMPANY_SEAL_SRC, onProgress = null } = {}) {
  if (!element) throw new Error('PDF로 만들 계약서를 찾지 못했습니다.');
  const report = typeof onProgress === 'function' ? onProgress : () => {};
  report(0.05, '계약서 그리는 중');
  const html2canvas = await loadHtml2Canvas();
  const contentWidth = PAGE.width - PAGE.marginX * 2;
  // 화면 밖에 A4 폭으로 복제해 그립니다 — 시트 스크롤에 잘리지 않게.
  const stage = document.createElement('div');
  stage.className = 'pdf-stage';
  stage.style.width = `${contentWidth}px`;
  const clone = element.cloneNode(true);
  clone.querySelectorAll('[data-no-print], .doc__manage, .no-pdf').forEach((node) => node.remove());
  await inlineAllImages(clone);
  stage.appendChild(clone);
  document.body.appendChild(stage);
  let rendered = null;
  try {
    rendered = await html2canvas(clone, {
      scale: 2,
      backgroundColor: '#ffffff',
      useCORS: true,
      logging: false,
      width: contentWidth,
      windowWidth: contentWidth + PAGE.marginX * 2,
    });
  } finally {
    stage.remove();
  }
  report(0.45, '장 나누는 중');
  const ink = inkRowCounts(rendered);
  const scaleX = contentWidth / rendered.width;
  const total = rendered.height;
  // 띠(간인 자리)를 뺀 만큼만 한 장에 담습니다.
  const firstHeightPx = Math.round((CONTENT_HEIGHT - STAMP_BAND) / scaleX);
  const middleHeightPx = Math.round((CONTENT_HEIGHT - STAMP_BAND * 2) / scaleX);
  const bounds = planBandedSlices(ink, { totalHeight: total, firstHeight: firstHeightPx, middleHeight: middleHeightPx });
  const [sealSafe, signatureSafe] = await Promise.all([toDataUrlSafe(seal), toDataUrlSafe(signature)]);
  const [sealImage, signatureImage] = await Promise.all([
    loadImageSafely(sealSafe),
    loadImageSafely(signatureSafe),
  ]);
  const pages = [];
  const pageCount = bounds.length - 1;
  for (let index = 0; index < pageCount; index += 1) {
    report(0.5 + (index / pageCount) * 0.4, `PDF ${index + 1}/${pageCount}장`);
    const from = bounds[index];
    const to = bounds[index + 1];
    const heightPx = Math.max(1, to - from);
    const sliceHeight = Math.round(heightPx * scaleX);
    const pageCanvas = canvasFactory(PAGE.width, PAGE.height);
    const ctx = pageCanvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, PAGE.width, PAGE.height);
    const top = PAGE.marginTop + (index > 0 ? STAMP_BAND : 0);
    ctx.drawImage(rendered, 0, from, rendered.width, heightPx, PAGE.marginX, top, contentWidth, sliceHeight);
    if (index > 0) {
      // 앞장에서 잘린 도장 · 서명의 아래쪽 반 — 위 띠 한가운데
      stampBoundary(ctx, {
        centerY: PAGE.marginTop,
        side: 'bottom',
        width: PAGE.width,
        seal: sealImage,
        signature: signatureImage,
      });
    }
    if (index < pageCount - 1) {
      // 이 장 아래쪽에 걸치는 위쪽 반 — 아래 띠 한가운데
      stampBoundary(ctx, {
        centerY: PAGE.height - PAGE.marginBottom,
        side: 'top',
        width: PAGE.width,
        seal: sealImage,
        signature: signatureImage,
      });
    }
    // 쪽 번호
    ctx.fillStyle = '#7a8a80';
    ctx.font = '16px "Malgun Gothic","Apple SD Gothic Neo",system-ui,sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${index + 1} / ${pageCount}`, PAGE.width / 2, PAGE.height - 12);
    pages.push({ jpeg: canvasToJpeg(pageCanvas), width: pageCanvas.width, height: pageCanvas.height });
  }
  report(0.95, 'PDF 묶는 중');
  const pdf = buildPdfFromJpegPages(pages, { title });
  report(1, 'PDF 완성');
  return { ...pdf, pages: pageCount };
}

/** PDF 파일 이름 — 계약번호 · 상대 이름. */
export function contractPdfName(no, name) {
  const parts = ['계약서', String(no || '').trim(), String(name || '').trim()].filter(Boolean);
  return `${parts.join('_').replace(/[\\/:*?"<>|]/g, '-')}.pdf`.replace(/_+/g, '_');
}

/** PDF 를 새 탭에서 열고, 막히면 파일로 내려받습니다. */
export function openOrDownloadPdf(blob, fileName = 'contract.pdf') {
  const url = URL.createObjectURL(blob);
  let opened = null;
  try {
    opened = window.open(url, '_blank');
  } catch (error) {
    opened = null;
  }
  if (!opened) {
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }
  setTimeout(() => URL.revokeObjectURL(url), 120000);
  return !!opened;
}

/** PDF 파일을 기기에 내려받습니다(이메일 발송 실패 시 본인 보관용). */
export function downloadPdf(blob, fileName = 'contract.pdf') {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
