/**
 * contract-fill.js — 계약서 서류(신분증 · 사업자등록증 · 통장 사본)에서 칸 값 읽기 (v2.34.0)
 *
 *  대표 지시(2026-12-09): 직원과 고객사가 계약서 화면에서 자기 서류 사진을 올리면
 *  성명 · 주민등록번호(또는 상호 · 사업자등록번호 · 대표자 · 사업장 주소) · 은행 · 계좌번호 ·
 *  예금주를 읽어 계약서 칸을 자동으로 채우고, **한 번 더 확인하는 팝업**에서
 *  “내용이 맞습니까?”를 확인한 뒤에 등록합니다.
 *
 *  · 무료 원칙 — 유료 OCR API 없이 브라우저 안에서 Tesseract.js(CDN)로만 읽습니다.
 *    (사업자등록증은 biz-license.js 의 기존 파서를 그대로 씁니다.)
 *  · 이 파일의 파서(parseIdCardText · parseBankbookText)는 DOM 없이 돌아가는 순수 함수라
 *    tests/run_tests.py 같은 V8 테스트에서 그대로 검사합니다.
 *  · 읽지 못한 칸은 비워 두고, 확인 팝업에서 직접 고칠 수 있습니다.
 */

import { esc, toast } from './ui.js';
import { ocrDocument, parseBizLicenseText, isValidBizNumber, formatBizNumber } from './biz-license.js';

/* ------------------------------------------------------------------ */
/* 공통                                                                */
/* ------------------------------------------------------------------ */

export const DOC_KINDS = {
  id_card: {
    key: 'id_card',
    label: '신분증',
    short: '신분증',
    hint: '주민등록증 · 운전면허증 · 여권 사진',
    fields: ['name', 'residentId', 'address'],
  },
  business_license: {
    key: 'business_license',
    label: '사업자등록증',
    short: '사업자등록증',
    hint: '사업자등록증 사진 (상호 · 사업자등록번호 · 대표자 · 주소)',
    fields: ['companyName', 'bizNumber', 'ceoName', 'address'],
  },
  bankbook: {
    key: 'bankbook',
    label: '통장 사본',
    short: '통장',
    hint: '입금받을 계좌의 통장 사본 (은행 · 계좌번호 · 예금주)',
    fields: ['bankName', 'bankAccount', 'accountHolder'],
  },
};

/** 국내 주요 은행 — 통장 사본에서 은행 이름을 찾고, 확인 팝업의 선택지로도 씁니다. */
export const BANKS = [
  '카카오뱅크',
  '케이뱅크',
  '토스뱅크',
  '국민은행',
  '신한은행',
  '우리은행',
  '하나은행',
  '농협은행',
  'NH농협',
  '기업은행',
  'IBK기업은행',
  'SC제일은행',
  '한국씨티은행',
  '부산은행',
  '대구은행',
  'iM뱅크',
  '경남은행',
  '광주은행',
  '전북은행',
  '제주은행',
  '수협은행',
  '우체국',
  '새마을금고',
  '신협',
  '산업은행',
  '한국은행',
];

/** 은행 이름 표기 흔들림(짧은 이름 → 정식 이름). */
const BANK_ALIASES = [
  [/카카오\s*뱅크|카뱅/, '카카오뱅크'],
  [/케이\s*뱅크|K\s*뱅크/i, '케이뱅크'],
  [/토스\s*뱅크/, '토스뱅크'],
  [/KB\s*국민|국민\s*은행|^국민$/, '국민은행'],
  [/신한\s*은행|^신한$/, '신한은행'],
  [/우리\s*은행|^우리$/, '우리은행'],
  [/하나\s*은행|^하나$/, '하나은행'],
  [/NH\s*농협|농협\s*은행|^농협$/, '농협은행'],
  [/IBK|기업\s*은행/, 'IBK기업은행'],
  [/SC\s*제일|제일\s*은행/, 'SC제일은행'],
  [/씨티|Citi/i, '한국씨티은행'],
  [/부산\s*은행/, '부산은행'],
  [/대구\s*은행|iM\s*뱅크|아이엠뱅크/i, '대구은행'],
  [/경남\s*은행/, '경남은행'],
  [/광주\s*은행/, '광주은행'],
  [/전북\s*은행/, '전북은행'],
  [/제주\s*은행/, '제주은행'],
  [/수협/, '수협은행'],
  [/우체국|우정사업/, '우체국'],
  [/새마을\s*금고/, '새마을금고'],
  [/신협/, '신협'],
  [/산업\s*은행/, '산업은행'],
];

/** 전각 · OCR 오독을 정리합니다. */
export function normalizeOcrText(raw) {
  return String(raw || '')
    .replace(/\u00a0/g, ' ')
    .replace(/[０-９]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
    .replace(/[：﹕]/g, ':')
    .replace(/[ㅡ—–]/g, '-')
    .replace(/[|｜]/g, ' ')
    .replace(/[·ㆍ]/g, ' ')
    .replace(/[ \t]+/g, ' ');
}

export function digitsOf(value) {
  return String(value == null ? '' : value).replace(/[^0-9]/g, '');
}

/* ------------------------------------------------------------------ */
/* 주민등록번호                                                        */
/* ------------------------------------------------------------------ */

/** 9001011234567 · 900101-1234567 → 900101-1234567 */
export function formatResidentId(value) {
  const digits = digitsOf(value);
  if (digits.length !== 13) return String(value || '').trim();
  return `${digits.slice(0, 6)}-${digits.slice(6)}`;
}

/** 13자리 + 생년월일 · 성별자리(1~8) 확인. */
export function isValidResidentId(value) {
  const digits = digitsOf(value);
  if (digits.length !== 13) return false;
  const month = Number(digits.slice(2, 4));
  const day = Number(digits.slice(4, 6));
  const gender = Number(digits[6]);
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > 31) return false;
  if (!(gender >= 1 && gender <= 8)) return false;
  return true;
}

/** 주민등록번호 → 생년월일 YYYY-MM-DD (못 만들면 빈 값). */
export function birthDateFromResidentId(value) {
  const digits = digitsOf(value);
  if (digits.length !== 13) return '';
  const gender = Number(digits[6]);
  if (!(gender >= 1 && gender <= 8)) return '';
  const yy = Number(digits.slice(0, 2));
  const century = gender === 1 || gender === 2 || gender === 5 || gender === 6 ? 1900 : 2000;
  const year = century + yy;
  return `${year}-${digits.slice(2, 4)}-${digits.slice(4, 6)}`;
}

/* ------------------------------------------------------------------ */
/* 신분증 파서                                                         */
/* ------------------------------------------------------------------ */

const ID_LABELS = /^(?:성\s*명|이\s*름|주\s*민\s*등\s*록\s*번\s*호|주\s*소|본\s*적|발\s*급\s*일|발\s*행\s*일|면\s*허\s*번\s*호|운전면허|주민등록증|여권|성별|생년월일)/;
const ADDRESS_HINT = /(?:서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주)[^\n]{2,}/;

function cleanLine(value) {
  return String(value || '')
    .replace(/^[\s:·•\-–—.]+/, '')
    .replace(/[\s:·•]+$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * 신분증 글자 → { name, residentId, birthDate, address, found }
 *  · 주민등록번호는 13자리(생년월일 6 + 성별·뒷자리 7)만 인정합니다.
 *  · 주소는 다음 줄까지 이어 붙입니다(주소가 두 줄로 나뉘는 서식이 많습니다).
 */
export function parseIdCardText(rawText) {
  const text = normalizeOcrText(rawText);
  const lines = text
    .split(/\r?\n/)
    .map((line) => cleanLine(line))
    .filter(Boolean);
  const out = { name: '', residentId: '', birthDate: '', address: '', found: [] };

  // ① 주민등록번호 — 구분 기호가 흐려지거나 띄어 읽혀도 13자리로 붙입니다.
  const joined = text.replace(/\n/g, ' ');
  const candidates = joined.match(/\d{6}\s*-\s*\d{7}(?!\d)|\d{13}(?!\d)/g) || [];
  for (const candidate of candidates) {
    const formatted = formatResidentId(candidate);
    if (isValidResidentId(formatted)) {
      out.residentId = formatted;
      out.birthDate = birthDateFromResidentId(formatted);
      out.found.push('residentId');
      break;
    }
  }
  // 띄어 읽힌 경우: 6자리 + 7자리 사이에 한 칸만 있는 경우
  if (!out.residentId) {
    const spaced = joined.match(/\b(\d{6})\s+(\d{7})\b/);
    if (spaced) {
      const formatted = formatResidentId(`${spaced[1]}${spaced[2]}`);
      if (isValidResidentId(formatted)) {
        out.residentId = formatted;
        out.birthDate = birthDateFromResidentId(formatted);
        out.found.push('residentId');
      }
    }
  }

  // ② 성명 — 「성명」 라벨 뒤 값, 없으면 라벨 다음 줄.
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const labelled = line.match(/^(?:성\s*명|이\s*름)\s*[:：]?\s*(.*)$/);
    if (labelled) {
      const inline = cleanLine(labelled[1]);
      if (inline && !ID_LABELS.test(inline) && /[가-힣]{2,4}/.test(inline)) {
        out.name = inline.split(/\s+/)[0].slice(0, 10);
      } else {
        const next = cleanLine(lines[index + 1] || '');
        if (next && !ID_LABELS.test(next) && !/\d{6}/.test(next) && /^[가-힣]{2,4}$/.test(next)) out.name = next;
      }
      if (out.name) break;
    }
  }
  if (!out.name) {
    // 라벨을 못 읽은 사진 — 주민등록번호 바로 위/아래의 짧은 한글 이름.
    const idx = lines.findIndex((line) => /\d{6}\s*-?\s*\d{7}/.test(line));
    const around = [lines[idx - 1], lines[idx - 2], lines[idx + 1]].filter(Boolean);
    for (const line of around) {
      if (ID_LABELS.test(line)) continue;
      if (/^[가-힣]{2,4}$/.test(line)) {
        out.name = line;
        break;
      }
    }
  }
  if (out.name) out.found.push('name');

  // ③ 주소 — 「주소」 라벨 뒤, 다음 줄이 이어지는 주소면 합칩니다.
  for (let index = 0; index < lines.length; index += 1) {
    const labelled = lines[index].match(/^(?:주\s*소|본\s*적)\s*[:：]?\s*(.*)$/);
    if (!labelled) continue;
    const parts = [];
    const inline = cleanLine(labelled[1]);
    if (inline && inline.length >= 3) parts.push(inline);
    for (let next = index + 1; next < Math.min(lines.length, index + 4); next += 1) {
      const line = lines[next];
      if (!line || ID_LABELS.test(line)) break;
      if (!parts.length) {
        parts.push(line);
        continue;
      }
      // 이미 시·도로 시작한 주소 뒤에는 상세 주소(동 · 호수)만 잇습니다.
      if (/(?:동|가|로|길|번지|호)/.test(line) && line.length <= 40 && !/^\d{6}/.test(line)) parts.push(line);
      else break;
    }
    const address = cleanLine(parts.join(' '));
    if (address) {
      out.address = address.slice(0, 120);
      break;
    }
  }
  if (!out.address) {
    const found = lines.find((line) => ADDRESS_HINT.test(line) && !/등\s*록/.test(line));
    if (found) out.address = cleanLine(found).slice(0, 120);
  }
  if (out.address) out.found.push('address');

  return out;
}

/* ------------------------------------------------------------------ */
/* 통장 사본 파서                                                      */
/* ------------------------------------------------------------------ */

/** 계좌번호 후보 — 10~16자리, 구분 기호( - )가 있는 모양을 더 높게 봅니다. */
export function parseBankbookText(rawText) {
  const text = normalizeOcrText(rawText);
  const lines = text
    .split(/\r?\n/)
    .map((line) => cleanLine(line))
    .filter(Boolean);
  const out = { bankName: '', bankAccount: '', accountHolder: '', found: [] };

  // ① 은행 이름
  for (const [pattern, canonical] of BANK_ALIASES) {
    if (pattern.test(text)) {
      out.bankName = canonical;
      break;
    }
  }
  if (!out.bankName) {
    const hit = BANKS.find((bank) => text.includes(bank));
    if (hit) out.bankName = hit;
  }
  if (out.bankName) out.found.push('bankName');

  // ② 계좌번호 — 가장 그럴듯한 숫자 덩어리 하나.
  const candidates = [];
  const matcher = /(\d[\d\s-]{8,24}\d)/g;
  let match = null;
  while ((match = matcher.exec(text))) {
    const raw = match[1].trim();
    const digits = digitsOf(raw);
    if (digits.length < 10 || digits.length > 16) continue;
    if (/^0\d{1,2}[- ]?\d{3,4}[- ]?\d{4}$/.test(raw) && digits.length <= 11) continue; // 전화번호
    if (/^(19|20)\d{2}[-.]?\d{2}[-.]?\d{2}$/.test(digits)) continue; // 날짜
    const groups = raw.split(/[-\s]+/).filter(Boolean).length;
    let score = groups >= 3 ? 3 : groups === 2 ? 2 : 1;
    if (/[-\s]/.test(raw)) score += 1;
    if (digits.length >= 11 && digits.length <= 14) score += 1;
    // 계좌번호 앞뒤에 글자가 붙어 있으면(예: 1234-56-789012 예금주) 조금 낮춥니다.
    candidates.push({ raw: raw.replace(/\s+/g, ''), digits, score });
  }
  candidates.sort((a, b) => b.score - a.score || b.digits.length - a.digits.length);
  if (candidates.length) {
    out.bankAccount = candidates[0].raw;
    out.found.push('bankAccount');
  }

  // ③ 예금주 — 「예금주」 라벨 뒤 값, 없으면 라벨 다음 줄.
  for (let index = 0; index < lines.length; index += 1) {
    const labelled = lines[index].match(/^(?:예\s*금\s*주(?:\s*명)?|통\s*장\s*명\s*의|명\s*의)\s*[:：]?\s*(.*)$/);
    if (!labelled) continue;
    const inline = cleanLine(labelled[1]).replace(/\s*\(.*$/, '');
    if (inline && /[가-힣]{2,}/.test(inline)) {
      out.accountHolder = inline.slice(0, 20);
    } else {
      const next = cleanLine(lines[index + 1] || '').replace(/\s*\(.*$/, '');
      if (next && /[가-힣]{2,}/.test(next)) out.accountHolder = next.slice(0, 20);
    }
    if (out.accountHolder) break;
  }
  if (out.accountHolder) out.found.push('accountHolder');
  return out;
}

/* ------------------------------------------------------------------ */
/* OCR 실행                                                            */
/* ------------------------------------------------------------------ */

/** 두 번의 읽기 결과를 합칩니다 — 먼저 읽은 값을 남기고 빈 칸만 채웁니다. */
export function mergeExtracted(base, next) {
  const out = { ...(base || {}) };
  for (const key of ['name', 'residentId', 'birthDate', 'companyName', 'bizNumber', 'ceoName', 'upjong', 'jongmok', 'address', 'bankName', 'bankAccount', 'accountHolder']) {
    if (!out[key] && next && next[key]) out[key] = next[key];
  }
  out.found = [...new Set([...((base && base.found) || []), ...((next && next.found) || [])])];
  if (!out.birthDate && out.residentId) out.birthDate = birthDateFromResidentId(out.residentId);
  if (out.bizNumber) out.checksumOk = isValidBizNumber(out.bizNumber);
  return out;
}

function bizMerge(base, next) {
  const out = mergeExtracted(base, next);
  out.checksumOk = out.bizNumber ? isValidBizNumber(out.bizNumber) : false;
  return out;
}

/** 서류 종류별 파서를 고릅니다. */
export function parserFor(kind) {
  if (kind === 'bankbook') return parseBankbookText;
  if (kind === 'business_license') return parseBizLicenseText;
  return parseIdCardText;
}

/** 서류 사진 → 칸 값. onProgress(0~1, 상태글). */
export async function readContractDoc(file, kind, { onProgress = null } = {}) {
  const parse = parserFor(kind);
  const merge = kind === 'business_license' ? bizMerge : mergeExtracted;
  const isDone = (fields) => {
    if (kind === 'id_card') return !!(fields.residentId && fields.name);
    if (kind === 'bankbook') return !!(fields.bankAccount && fields.bankName);
    return !!(fields.bizNumber && fields.companyName && fields.ceoName);
  };
  const result = await ocrDocument(file, { onProgress, parse, merge, isDone });
  const fields = result.fields || {};
  if (fields.bizNumber) fields.bizNumber = formatBizNumber(fields.bizNumber);
  return { ...fields, text: result.text || '' };
}

/* ------------------------------------------------------------------ */
/* 확인 팝업                                                            */
/* ------------------------------------------------------------------ */

/** 이메일 형식 확인 — @ 앞뒤 · 점이 있는 도메인. */
export function isEmailValid(value) {
  const text = String(value || '').trim();
  if (!text || text.length > 120) return false;
  return /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(text);
}

export function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

/**
 * 확인 팝업 — 자동으로 읽은 값을 한 줄씩 보여 주고, 틀린 칸은 그 자리에서 고칩니다.
 * “내용이 맞습니까?” → [맞습니다 · 등록] / [취소].
 *
 * @param {{title:string, subtitle?:string, note?:string, rows:Array, confirmLabel?:string}} input
 *        rows: [{ key, label, value, type?, editable?, options?, placeholder?, format? }]
 * @returns {Promise<object|null>} 맞다고 하면 { key: value } — 취소는 null
 */
export function openExtractConfirm({ title = '내용이 맞습니까?', subtitle = '', note = '', rows = [], confirmLabel = '맞습니다 · 등록' } = {}) {
  return new Promise((resolve) => {
    if (typeof document === 'undefined' || !document.body) {
      resolve(null);
      return;
    }
    const overlay = document.createElement('div');
    overlay.className = 'extract-pop';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.innerHTML = `
      <div class="extract-pop__card">
        <h2 class="extract-pop__title">${esc(title)}</h2>
        ${subtitle ? `<p class="extract-pop__sub">${esc(subtitle)}</p>` : ''}
        <div class="extract-pop__rows">
          ${rows
            .map((row) => {
              const value = row.value == null ? '' : String(row.value);
              const control =
                row.options && row.options.length
                  ? `<select class="input" data-extract-key="${esc(row.key)}">
                       ${row.options
                         .map((option) => `<option value="${esc(option)}"${option === value ? ' selected' : ''}>${esc(option)}</option>`)
                         .join('')}
                     </select>`
                  : `<input class="input" data-extract-key="${esc(row.key)}" type="${esc(row.type || 'text')}"
                       value="${esc(value)}" placeholder="${esc(row.placeholder || '')}" autocomplete="off">`;
              return `
                <label class="extract-pop__row${value ? '' : ' is-empty'}">
                  <span class="extract-pop__label">${esc(row.label)}</span>
                  ${control}
                </label>`;
            })
            .join('')}
        </div>
        ${note ? `<p class="extract-pop__note">${esc(note)}</p>` : ''}
        <p class="extract-pop__ask">위 내용이 본인의 서류와 같습니까?</p>
        <div class="extract-pop__actions">
          <button class="btn btn--primary" type="button" data-extract="ok">${esc(confirmLabel)}</button>
          <button class="btn btn--quiet" type="button" data-extract="cancel">취소</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);

    const finish = (result) => {
      overlay.remove();
      document.removeEventListener('keydown', onKey);
      resolve(result);
    };
    const read = () => {
      const out = {};
      overlay.querySelectorAll('[data-extract-key]').forEach((input) => {
        out[input.dataset.extractKey] = String(input.value || '').trim();
      });
      return out;
    };
    const onKey = (event) => {
      if (event.key === 'Escape') finish(null);
    };
    overlay.addEventListener('click', (event) => {
      const action = event.target.closest('[data-extract]')?.dataset.extract;
      if (action === 'cancel') finish(null);
      if (action === 'ok') finish(read());
      if (event.target === overlay) finish(null);
    });
    document.addEventListener('keydown', onKey);
    const first = overlay.querySelector('input, select');
    if (first) {
      try {
        first.focus({ preventScroll: true });
      } catch (error) {
        /* 무시 */
      }
    }
  });
}

/**
 * 자동 채움 → 확인 팝업 → 값 확정의 공통 흐름.
 * @returns {Promise<object|null>} 확정된 값(취소하면 null)
 */
export async function confirmExtractedValues({ kind, values, extraRows = [], title, subtitle, note }) {
  const rows = [];
  if (kind === 'id_card') {
    rows.push({ key: 'name', label: '성명', value: values.name, placeholder: '예: 홍길동' });
    rows.push({ key: 'residentId', label: '주민등록번호', value: values.residentId, placeholder: '000000-0000000' });
    rows.push({ key: 'address', label: '주소', value: values.address, placeholder: '주소(사업장이 없으면 자택)' });
  } else if (kind === 'business_license') {
    rows.push({ key: 'companyName', label: '상호(사업자명)', value: values.companyName, placeholder: '예: ○○청소' });
    rows.push({ key: 'bizNumber', label: '사업자등록번호', value: values.bizNumber, placeholder: '000-00-00000' });
    rows.push({ key: 'ceoName', label: '대표자', value: values.ceoName, placeholder: '성명' });
    rows.push({ key: 'address', label: '사업장 주소', value: values.address, placeholder: '사업장 주소' });
  } else {
    rows.push({ key: 'bankName', label: '은행', value: values.bankName, options: ['', ...BANKS] });
    rows.push({ key: 'bankAccount', label: '계좌번호', value: values.bankAccount, placeholder: '000-000-000000' });
    rows.push({ key: 'accountHolder', label: '예금주', value: values.accountHolder, placeholder: '예금주 성명' });
  }
  for (const row of extraRows) rows.push(row);
  const picked = await openExtractConfirm({ title, subtitle, note, rows });
  if (!picked) return null;
  // 형식이 어긋나면 등록하지 않고 그 자리에서 알립니다.
  if (kind === 'id_card' && !isValidResidentId(picked.residentId)) {
    toast('주민등록번호 13자리를 확인해 주세요. (앞 6자리 생년월일 · 뒤 7자리)', { tone: 'error', duration: 7000 });
    return null;
  }
  if (kind === 'business_license' && digitsOf(picked.bizNumber).length !== 10) {
    toast('사업자등록번호 10자리를 확인해 주세요.', { tone: 'error', duration: 7000 });
    return null;
  }
  if (kind === 'bankbook' && digitsOf(picked.bankAccount).length < 8) {
    toast('계좌번호를 확인해 주세요.', { tone: 'error', duration: 7000 });
    return null;
  }
  return picked;
}
