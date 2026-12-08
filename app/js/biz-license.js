/**
 * biz-license.js — 사업자등록증 사진에서 사업자정보 읽기 (v2.20.0)
 *
 * 무료 원칙에 따라 유료 OCR API 없이 브라우저 안에서만 처리합니다.
 *   · Tesseract.js (CDN · 한국어+영어) 로 글자를 읽고
 *   · 이미지를 흑백 · 대비 강조로 미리 다듬어 인식률을 올리고
 *   · 한국 사업자등록증 서식(등록번호 · 법인명 · 대표자 · 소재지 · 업태/종목)에 맞춘
 *     정규식 파서로 칸을 나눕니다.
 *
 * 인식이 안 되거나 인터넷이 없으면 호출한 화면이 직접 입력 칸을 그대로 씁니다.
 * 이 파일의 파서(parseBizLicenseText)는 DOM 없이도 돌아가도록 순수 함수로 두었습니다.
 */

const TESSERACT_CDN = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';

/** 사업자등록번호 10자리 체크섬 (국세청 규칙). */
export function isValidBizNumber(value) {
  const digits = String(value || '').replace(/[^0-9]/g, '');
  if (digits.length !== 10) return false;
  const weights = [1, 3, 7, 1, 3, 7, 1, 3, 5];
  let sum = 0;
  for (let index = 0; index < 9; index += 1) sum += Number(digits[index]) * weights[index];
  sum += Math.floor((Number(digits[8]) * 5) / 10);
  return (10 - (sum % 10)) % 10 === Number(digits[9]);
}

/** 1234567890 · 123-45-67890 · 123 45 67890 → 123-45-67890 */
export function formatBizNumber(value) {
  const digits = String(value || '').replace(/[^0-9]/g, '');
  if (digits.length !== 10) return String(value || '').trim();
  return `${digits.slice(0, 3)}-${digits.slice(3, 5)}-${digits.slice(5)}`;
}

/** 전각 문자 · 자주 섞이는 OCR 글자를 정리합니다. */
function normalizeText(raw) {
  return String(raw || '')
    .replace(/\u00a0/g, ' ')
    .replace(/[０-９]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
    .replace(/[：﹕]/g, ':')
    .replace(/[ㅡ—–]/g, '-')
    .replace(/[|｜]/g, ' ')
    .replace(/[ \t]+/g, ' ');
}

const LABELS = {
  companyName: [
    /^(?:법\s*인\s*명(?:\s*\(?\s*단\s*체\s*명\s*\)?)?|단\s*체\s*명|상\s*호|회\s*사\s*명)\s*[:：]?\s*/,
  ],
  ceoName: [/^(?:대\s*표\s*자\s*명|대\s*표\s*자|성\s*명)\s*[:：]?\s*/],
  address: [
    /^(?:사\s*업\s*장\s*소\s*재\s*지|사\s*업\s*장\s*주\s*소|본\s*점\s*소\s*재\s*지|소\s*재\s*지|주\s*소)\s*[:：]?\s*/,
  ],
};

/** 라벨에 붙은 값을 꺼냅니다. 값이 없으면 빈 문자열(다음 줄에서 찾습니다). */
function valueAfterLabel(line, patterns) {
  for (const pattern of patterns) {
    const match = line.match(pattern);
    if (match) return { matched: true, value: line.slice(match[0].length).trim() };
  }
  return { matched: false, value: '' };
}

/** 값 하나를 다듬습니다 — 앞뒤 기호 · 겹친 공백 · 라벨이 또 붙은 경우. */
function cleanValue(value) {
  return String(value || '')
    .replace(/^[\s:·•\-–—.]+/, '')
    .replace(/[\s:·•]+$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 120);
}

/**
 * 사업자등록증 글자 → 사업자정보.
 * 반환: { bizNumber, companyName, ceoName, address, upjong, jongmok, checksumOk, found: [] }
 */
export function parseBizLicenseText(rawText) {
  const text = normalizeText(rawText);
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const out = {
    bizNumber: '',
    companyName: '',
    ceoName: '',
    address: '',
    upjong: '',
    jongmok: '',
    checksumOk: false,
    found: [],
  };

  // ① 사업자등록번호 — 000-00-00000 (구분 기호가 흐려져도 10자리로 붙여 읽습니다)
  const labelled = text.match(/(?:등록\s*번\s*호|사업자\s*등록\s*번\s*호)[^\d]{0,12}(\d[\d\s-]{8,20}\d)/);
  const loose = text.match(/(\d{3})\s*[-–—:.]?\s*(\d{2})\s*[-–—:.]?\s*(\d{5})/);
  if (labelled) out.bizNumber = formatBizNumber(labelled[1]);
  if (!out.bizNumber && loose) out.bizNumber = `${loose[1]}-${loose[2]}-${loose[3]}`;
  if (out.bizNumber) {
    out.checksumOk = isValidBizNumber(out.bizNumber);
    out.found.push('bizNumber');
  }

  // ② 라벨이 붙은 칸 — 같은 줄 값이 비어 있으면 다음 줄을 씁니다.
  const take = (key) => {
    for (let index = 0; index < lines.length; index += 1) {
      const hit = valueAfterLabel(lines[index], LABELS[key]);
      if (!hit.matched) continue;
      if (hit.value) return cleanValue(hit.value);
      const next = lines[index + 1] || '';
      // 다음 줄이 또 다른 라벨이면 값이 없는 것으로 봅니다.
      const isLabelLine = Object.values(LABELS)
        .flat()
        .some((pattern) => pattern.test(next));
      return isLabelLine ? '' : cleanValue(next);
    }
    return '';
  };
  out.companyName = take('companyName');
  out.ceoName = take('ceoName');
  out.address = take('address');

  // ③ 업태 · 종목 — 보통 「업태 서비스업 종목 청소대행업」 한 줄에 함께 나옵니다.
  const typeLine = lines.find((line) => /업\s*태/.test(line) && /종\s*목/.test(line));
  const isOtherLabel = /^(?:업\s*태|종\s*목|법\s*인\s*명|대\s*표\s*자|사\s*업\s*장|등\s*록\s*번\s*호|개\s*업|본\s*점|사\s*업\s*의\s*종\s*류)/;
  const valueOnLineOrNext = (pattern) => {
    for (let index = 0; index < lines.length; index += 1) {
      const match = lines[index].match(pattern);
      if (!match) continue;
      const rest = lines[index].slice(match[0].length).trim();
      if (rest) return cleanValue(rest);
      const next = lines[index + 1] || '';
      return isOtherLabel.test(next) ? '' : cleanValue(next);
    }
    return '';
  };
  if (typeLine) {
    const upMatch = typeLine.match(/업\s*태\s*[:：]?\s*(.*?)(?=종\s*목|$)/);
    const joMatch = typeLine.match(/종\s*목\s*[:：]?\s*(.*)$/);
    out.upjong = cleanValue(upMatch ? upMatch[1] : '');
    out.jongmok = cleanValue(joMatch ? joMatch[1] : '');
  } else {
    out.upjong = valueOnLineOrNext(/^업\s*태\s*[:：]?\s*/);
    out.jongmok = valueOnLineOrNext(/^종\s*목\s*[:：]?\s*/);
  }

  // ④ 마지막 보정 — 「(주)」 로 시작하는 줄이 상호로 보이면 상호 칸이 빈 경우에만 채웁니다.
  if (!out.companyName) {
    const corp = lines.find((line) => /^(?:\(주\)|주식회사|㈜)\s*\S+/.test(line) && !/등록|번호|대표/.test(line));
    if (corp) out.companyName = cleanValue(corp);
  }
  if (!out.address) {
    const addressLine = lines.find((line) => /(?:서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주)[^\n]{4,}/.test(line));
    if (addressLine) out.address = cleanValue(addressLine.replace(/^[^\s]*\s*[:：]?\s*/, ''));
  }
  if (out.companyName && !out.found.includes('companyName')) out.found.push('companyName');
  if (out.ceoName) out.found.push('ceoName');
  if (out.address) out.found.push('address');
  if (out.upjong) out.found.push('upjong');
  if (out.jongmok) out.found.push('jongmok');
  return out;
}

/* ------------------------------------------------------------------ */
/* 이미지 다듬기 · OCR                                                  */
/* ------------------------------------------------------------------ */

let tesseractLoader = null;

/** Tesseract.js 를 CDN 에서 한 번만 불러옵니다(무료 · API 키 없음). */
export function loadTesseract() {
  if (typeof window !== 'undefined' && window.Tesseract) return Promise.resolve(window.Tesseract);
  if (tesseractLoader) return tesseractLoader;
  tesseractLoader = new Promise((resolve, reject) => {
    if (typeof document === 'undefined') {
      reject(new Error('이 화면에서는 사진을 읽을 수 없습니다. 아래 칸에 직접 입력해 주세요.'));
      return;
    }
    const script = document.createElement('script');
    script.src = TESSERACT_CDN;
    script.async = true;
    script.onload = () => {
      if (window.Tesseract) resolve(window.Tesseract);
      else reject(new Error('사진 인식 도구를 준비하지 못했습니다.'));
    };
    script.onerror = () => {
      tesseractLoader = null;
      reject(new Error('사진 인식 도구를 내려받지 못했습니다. 인터넷 연결을 확인하거나 아래 칸에 직접 입력해 주세요.'));
    };
    document.head.appendChild(script);
  });
  return tesseractLoader;
}

function readImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('사진을 열지 못했습니다. 다른 사진으로 다시 시도해 주세요.'));
    };
    image.src = url;
  });
}

/**
 * 글자가 잘 보이도록 미리 다듬습니다 — 긴 변 1800px 로 키우고, 흑백 · 대비 강조.
 * (사업자등록증은 가로로 긴 서식이라 작은 사진일수록 키우는 편이 잘 읽힙니다.)
 */
export async function preprocessBizLicense(file) {
  const image = await readImage(file);
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  const scale = Math.min(3, Math.max(1, 2000 / Math.max(width, height)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  try {
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const data = pixels.data;
    // 밝기 분포로 흑백 기준을 잡고, 대비를 넓게 펴 글자를 진하게 만듭니다.
    let min = 255;
    let max = 0;
    for (let index = 0; index < data.length; index += 4) {
      const gray = (data[index] * 0.299 + data[index + 1] * 0.587 + data[index + 2] * 0.114) | 0;
      if (gray < min) min = gray;
      if (gray > max) max = gray;
    }
    const span = Math.max(1, max - min);
    for (let index = 0; index < data.length; index += 4) {
      const gray = data[index] * 0.299 + data[index + 1] * 0.587 + data[index + 2] * 0.114;
      const stretched = Math.max(0, Math.min(255, ((gray - min) / span) * 255));
      data[index] = data[index + 1] = data[index + 2] = stretched;
    }
    ctx.putImageData(pixels, 0, 0);
  } catch (error) {
    /* 캔버스를 못 읽어도 원본 그대로 인식합니다. */
  }
  return canvas;
}

/**
 * 사업자등록증 사진 → 사업자정보.
 * onProgress(0~1, 상태글) 로 진행률을 알립니다.
 *
 * 서식이 표로 된 문서라 한 장 전체를 한 번에 읽으면 표 안쪽 줄(등록번호 · 대표자)을 놓치는 경우가 많습니다.
 * 그래서 표의 가로줄을 찾아 **한 줄씩** 잘라 읽고 결과를 합칩니다(줄마다 읽으면 정확도가 크게 오릅니다).
 * 표를 찾지 못하는 사진은 위·아래 토막으로 나눠 읽고, 마지막에는 한 장 전체로 한 번 더 확인합니다.
 */
export async function ocrBizLicense(file, { onProgress = null } = {}) {
  const report = typeof onProgress === 'function' ? onProgress : () => {};
  report(0.02, '사진 다듬는 중');
  const canvas = await preprocessBizLicense(file);
  report(0.08, '인식 도구 준비 중');
  const Tesseract = await loadTesseract();

  const box = contentBox(canvas);
  const rows = rowBands(canvas);
  const bands = rows.length
    ? rows.map((row) => ({ y0: (row[0] - box.y) / box.h, y1: (row[1] - box.y) / box.h }))
    : [
        { y0: 0.0, y1: 0.3 },
        { y0: 0.25, y1: 0.55 },
        { y0: 0.5, y1: 0.78 },
        { y0: 0.72, y1: 1.0 },
      ];
  const texts = [];
  let fields = parseBizLicenseText('');
  for (let index = 0; index < bands.length; index += 1) {
    const from = 0.1 + (index / bands.length) * 0.82;
    report(from, `글자 읽는 중 (${index + 1}/${bands.length}줄)`);
    const crop = cropCanvas(canvas, box, bands[index].y0, bands[index].y1, 2);
    const result = await Tesseract.recognize(crop, 'kor+eng', {
      logger: (message) => {
        if (!message || typeof message.progress !== 'number') return;
        const span = 0.8 / bands.length;
        report(Math.min(0.92, from + message.progress * span), '글자 읽는 중');
      },
    });
    const text = (result && result.data && result.data.text) || '';
    texts.push(text);
    fields = mergeFields(fields, parseBizLicenseText(text));
    // 계약서에 적을 칸(번호 · 상호 · 대표자 · 소재지 · 업태 · 종목)이 다 찾아지면 거기서 멈춥니다.
    if (fields.bizNumber && fields.companyName && fields.ceoName && fields.address && fields.upjong && fields.jongmok) break;
  }
  // 번호는 계약서의 핵심 — 아직 못 읽었으면 한 장 전체로 한 번 더 시도합니다.
  if (!fields.bizNumber) {
    report(0.94, '번호 다시 확인 중');
    const result = await Tesseract.recognize(canvas, 'kor+eng', {});
    const text = (result && result.data && result.data.text) || '';
    texts.push(text);
    fields = mergeFields(fields, parseBizLicenseText(text));
  }
  report(0.97, '칸 나누는 중');
  return { text: texts.join('\n'), fields, engine: 'tesseract.js', rows: bands.length };
}

/**
 * v2.34.0 — 서류 한 장을 여러 토막으로 나눠 읽는 **공통 OCR**.
 *
 *  사업자등록증 · 신분증 · 통장 사본은 모두 표/칸이 있는 서식이라
 *  한 장을 통째로 읽으면 작은 글씨(번호 · 이름)를 놓칩니다.
 *  그래서 표의 가로줄을 찾아 줄마다 잘라 읽고, 읽은 값을 parse 로 칸에 나눈 뒤
 *  merge 로 합칩니다. 줄을 못 찾으면 위·아래 네 토막으로 나눠 읽습니다.
 *
 * @param {File|Blob} file 사진
 * @param {{onProgress?:Function, parse:Function, merge?:Function, isDone?:Function}} options
 * @returns {Promise<{text:string, fields:object, rows:number}>}
 */
export async function ocrDocument(file, { onProgress = null, parse, merge = null, isDone = null } = {}) {
  const report = typeof onProgress === 'function' ? onProgress : () => {};
  const parseText = typeof parse === 'function' ? parse : (text) => ({ text });
  const mergeFields = typeof merge === 'function' ? merge : (base, next) => ({ ...base, ...next });
  const finished = typeof isDone === 'function' ? isDone : () => false;

  report(0.02, '사진 다듬는 중');
  const canvas = await preprocessBizLicense(file);
  report(0.08, '인식 도구 준비 중');
  const Tesseract = await loadTesseract();

  const box = contentBox(canvas);
  const rows = rowBands(canvas);
  const bands = rows.length
    ? rows.map((row) => ({ y0: (row[0] - box.y) / box.h, y1: (row[1] - box.y) / box.h }))
    : [
        { y0: 0.0, y1: 0.3 },
        { y0: 0.25, y1: 0.55 },
        { y0: 0.5, y1: 0.78 },
        { y0: 0.72, y1: 1.0 },
      ];
  const texts = [];
  let fields = parseText('');
  for (let index = 0; index < bands.length; index += 1) {
    const from = 0.1 + (index / bands.length) * 0.82;
    report(from, `글자 읽는 중 (${index + 1}/${bands.length}줄)`);
    const crop = cropCanvas(canvas, box, bands[index].y0, bands[index].y1, 2);
    const result = await Tesseract.recognize(crop, 'kor+eng', {
      logger: (message) => {
        if (!message || typeof message.progress !== 'number') return;
        const span = 0.8 / bands.length;
        report(Math.min(0.92, from + message.progress * span), '글자 읽는 중');
      },
    });
    const text = (result && result.data && result.data.text) || '';
    texts.push(text);
    fields = mergeFields(fields, parseText(text));
    if (finished(fields)) break;
  }
  // 핵심 값(번호)을 아직 못 읽었으면 한 장 전체로 한 번 더.
  if (!finished(fields)) {
    report(0.94, '한 번 더 확인 중');
    const result = await Tesseract.recognize(canvas, 'kor+eng', {});
    const text = (result && result.data && result.data.text) || '';
    texts.push(text);
    fields = mergeFields(fields, parseText(text));
  }
  report(0.97, '칸 나누는 중');
  return { text: texts.join('\n'), fields, rows: bands.length, engine: 'tesseract.js' };
}

/**
 * 표의 가로줄을 찾아 줄 사이 구간([y0, y1] 픽셀)을 돌려줍니다.
 * 줄이 없으면 빈 배열 — 호출한 쪽이 토막 읽기로 넘어갑니다.
 */
export function rowBands(canvas) {
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const stepX = Math.max(1, Math.round(canvas.width / 900));
    const widths = Math.floor(canvas.width / stepX);
    const lineRows = [];
    for (let y = 0; y < canvas.height; y += 1) {
      let dark = 0;
      for (let x = 0; x < canvas.width; x += stepX) {
        const index = (y * canvas.width + x) * 4;
        if (data[index] < 170 && data[index + 1] < 170 && data[index + 2] < 170) dark += 1;
      }
      if (dark / widths > 0.45) lineRows.push(y);
    }
    // 이어진 줄을 하나로 묶습니다(1~3픽셀 두께).
    const groups = [];
    for (const y of lineRows) {
      const last = groups[groups.length - 1];
      if (last && y - last[1] <= 3) last[1] = y;
      else groups.push([y, y]);
    }
    if (groups.length < 2) return [];
    const bounds = groups.map((group) => Math.round((group[0] + group[1]) / 2));
    const minHeight = canvas.height * 0.015;
    const out = [];
    for (let index = 0; index < bounds.length - 1; index += 1) {
      const y0 = bounds[index] + 2;
      const y1 = bounds[index + 1] - 2;
      if (y1 - y0 < minHeight) continue;
      out.push([y0, y1]);
    }
    return out.slice(0, 12);
  } catch (error) {
    return [];
  }
}

/** 두 번의 읽기 결과를 합칩니다 — 이미 읽은 칸은 그대로 두고 빈 칸만 채웁니다. */
function mergeFields(base, next) {
  const out = { ...base };
  for (const key of ['bizNumber', 'companyName', 'ceoName', 'address', 'upjong', 'jongmok']) {
    if (!out[key] && next[key]) out[key] = next[key];
  }
  out.checksumOk = out.bizNumber ? isValidBizNumber(out.bizNumber) : false;
  out.found = [...new Set([...(base.found || []), ...(next.found || [])])];
  return out;
}

/** 글자가 있는 범위(여백을 뺀 상자) — 사진에서 서식이 차지한 부분을 찾습니다. */
export function contentBox(canvas) {
  const fallback = { x: 0, y: 0, w: canvas.width, h: canvas.height };
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const step = Math.max(1, Math.round(Math.min(canvas.width, canvas.height) / 400));
    let minX = canvas.width;
    let minY = canvas.height;
    let maxX = 0;
    let maxY = 0;
    for (let y = 0; y < canvas.height; y += step) {
      for (let x = 0; x < canvas.width; x += step) {
        const index = (y * canvas.width + x) * 4;
        if (data[index] > 190 && data[index + 1] > 190 && data[index + 2] > 190) continue;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
    if (maxX <= minX || maxY <= minY) return fallback;
    // 위아래로 약간 여유를 둡니다.
    const padY = Math.round((maxY - minY) * 0.02);
    return {
      x: Math.max(0, minX - 4),
      y: Math.max(0, minY - padY),
      w: Math.min(canvas.width - minX, maxX - minX + 8),
      h: Math.min(canvas.height - minY, maxY - minY + padY * 2),
    };
  } catch (error) {
    return fallback;
  }
}

/** 상자(box) 안에서 위에서부터 y0~y1 구간만큼 떼어 scale 배로 키웁니다. */
export function cropCanvas(canvas, box, y0, y1, scale = 2) {
  const top = box.y + box.h * y0;
  const height = Math.max(24, box.h * (y1 - y0));
  const out = document.createElement('canvas');
  out.width = Math.round(box.w * scale);
  out.height = Math.round(height * scale);
  const ctx = out.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(canvas, box.x, top, box.w, height, 0, 0, out.width, out.height);
  return out;
}
