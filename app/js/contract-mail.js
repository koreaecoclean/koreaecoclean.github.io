/**
 * contract-mail.js — 계약서 PDF 이메일 발송 (v2.35.0)
 *
 *  대표 지시(2026-12-09)
 *   · 직원·고객사가 계약서 화면에서 **본인 이메일을 직접 적고**, 작성이 끝나면
 *     그 이메일로 계약서 PDF 가 첨부되어 자동 발송된다.
 *   · 발송에 실패하면 조용히 넘어가지 않고 화면에 실패를 알리고 [다시 보내기]를 둔다.
 *
 *  발송은 Supabase Edge Function `contract-mail` 이 맡습니다(v2.35.0).
 *   · 기본 주소: <SUPABASE_URL>/functions/v1/contract-mail
 *   · 서버에 로그인한 앱에서만 그 주소로 보냅니다(기기 단독·시험 모드에서는 예전처럼 '연결 없음').
 *   · meta 설정 `contractMailEndpoint` 가 있으면 그 주소를 먼저 씁니다.
 *   · 메일 서비스(Gmail SMTP 1순위 · Brevo API 2순위)는 함수 안에서만 다룹니다 —
 *     앱·깃허브·브라우저에는 어떤 키도 두지 않습니다.
 */

import { store } from './store.js';

/** 설정 키 — 다른 발송 서버로 바꿀 때 쓰는 meta 키(없으면 아래 기본 주소). */
export const MAIL_ENDPOINT_KEY = 'contractMailEndpoint';

/** v2.35.0 — Supabase Edge Function 주소(기본값). supabase-client.js 와 같은 프로젝트입니다. */
const SUPABASE_FUNCTIONS_URL = 'https://magwvjtnxlewumojlpwz.supabase.co';
export const DEFAULT_MAIL_ENDPOINT = `${SUPABASE_FUNCTIONS_URL}/functions/v1/contract-mail`;

/** 발송 서버 응답을 기다리는 시간 */
const MAIL_TIMEOUT_MS = 60000;

export const MAIL_STATUS = {
  none: { label: '발송 전', tone: 'wait' },
  sending: { label: '발송 중', tone: 'wait' },
  sent: { label: '발송 완료', tone: 'done' },
  failed: { label: '발송 실패', tone: 'warn' },
  'no-endpoint': { label: '발송 경로 없음', tone: 'warn' },
};

/** 메일 제목 · 본문 — 계약번호 · 기간 · 상대 · 발송일 · 본인 보관용 안내. */
export function contractMailMessage({ no, name, startDate, endDate, counterpart = '코리아 에코크린', sentDate, roleLabel = '계약서' }) {
  const subject = `[코리아 에코크린] ${roleLabel} ${no || ''}${name ? ` · ${name}` : ''}`.trim();
  const lines = [
    `${name || ''} 님, 안녕하세요. 코리아 에코크린입니다.`,
    '',
    `보내 드리는 ${roleLabel}는 본인 보관용입니다. 첨부된 PDF 파일을 확인해 주세요.`,
    '',
    `· 계약번호 : ${no || '-'}`,
    `· 계약기간 : ${startDate || '-'} ~ ${endDate || '-'}`,
    `· 상대(계약 상대) : ${counterpart}`,
    `· 보낸 날짜 : ${sentDate || '-'}`,
    '',
    '이 메일은 앱에서 자동으로 보낸 것입니다. 문의는 코리아 에코크린(0507-1317-8369)으로 주세요.',
    '코리아 에코크린 — 고객의 시간에 맞추어 365일 24시간 청소 서비스',
  ];
  return { subject, text: lines.join('\n') };
}

async function endpointOf() {
  try {
    const value = await store.getSetting(MAIL_ENDPOINT_KEY, '');
    const saved = String(value || '').trim();
    if (saved) return saved;
  } catch (error) {
    /* 설정을 못 읽으면 기본 주소로 */
  }
  // 서버에 로그인한 앱에서만 기본 발송 서버를 씁니다.
  // (기기 저장소만 쓰는 시험 모드에서는 '연결 없음'으로 남겨 예전 동작 그대로)
  if (store.remote && store.remote.authorized) return DEFAULT_MAIL_ENDPOINT;
  return '';
}

/** 로그인 세션(JWT)을 발송 요청에 붙입니다 — 함수가 이 사람이 누구인지 확인합니다. */
async function authHeaders() {
  const headers = { Accept: 'application/json' };
  const auth = store.auth;
  if (auth && typeof auth.accessToken === 'function') {
    try {
      const token = await auth.accessToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    } catch (error) {
      /* 토큰을 못 얻으면 함수가 401 로 알려 줍니다. */
    }
  }
  return headers;
}

/** 메일 발송 서버가 연결되어 있는지 — 연결 전에는 PDF 생성만 하고 실패를 정직하게 알립니다. */
export async function mailEndpointConfigured() {
  return !!(await endpointOf());
}

/**
 * 계약서 PDF 발송.
 * @param {{to:string, pdf:Blob, fileName:string, subject:string, text:string}} input
 * @returns {Promise<{ok:boolean, code:string, message:string}>}
 */
export async function sendContractPdfEmail({
  to,
  pdf,
  fileName = 'contract.pdf',
  subject = '',
  text = '',
  contractId = '',
  collection = 'staffContracts',
  // v2.37.0 — 직원 체결 알림: 대표에게 같은 PDF + 작성 증적을 함께 보냅니다.
  ownerNotice = false,
  auditText = '',
  contractNo = '',
  signerName = '',
} = {}) {
  const address = String(to || '').trim();
  if (!address) return { ok: false, code: 'no-address', message: '보낼 이메일 주소가 없습니다.' };
  if (!pdf || !pdf.size) return { ok: false, code: 'no-pdf', message: '계약서 PDF를 만들지 못했습니다.' };
  const endpoint = await endpointOf();
  if (!endpoint) {
    return {
      ok: false,
      code: 'no-endpoint',
      message: '앱에 메일 발송 서버가 아직 연결되어 있지 않아 자동 발송을 할 수 없습니다. PDF는 휴대폰에 저장되었습니다.',
    };
  }
  const form = new FormData();
  form.append('to', address);
  form.append('subject', subject);
  form.append('text', text);
  form.append('contractFileName', fileName);
  form.append('contractId', String(contractId || ''));
  form.append('collection', String(collection || 'staffContracts'));
  // v2.37.0 — 체결 알림(대표) · 작성 증적(위치·시간·기기·폰번호)을 서버에 넘깁니다.
  if (ownerNotice) form.append('ownerNotice', '1');
  if (auditText) form.append('auditText', String(auditText).slice(0, 4000));
  if (contractNo) form.append('contractNo', String(contractNo).slice(0, 60));
  if (signerName) form.append('signerName', String(signerName).slice(0, 80));
  form.append('file', pdf, fileName);
  const headers = await authHeaders();
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), MAIL_TIMEOUT_MS) : null;
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: form,
      ...(controller ? { signal: controller.signal } : {}),
    });
    const payload = await response.json().catch(() => null);
    if (response.ok && (!payload || payload.ok !== false)) {
      return {
        ok: true,
        code: 'sent',
        message: `${address} 로 보냈습니다.`,
        id: (payload && payload.id) || '',
        provider: (payload && payload.provider) || '',
        owner: (payload && payload.owner) || null,
      };
    }
    if (payload && (payload.message || payload.error)) {
      return {
        ok: false,
        code: payload.code || 'rejected',
        message: payload.message || payload.error,
        status: response.status,
        owner: (payload && payload.owner) || null,
      };
    }
    if (response.status === 404) {
      return {
        ok: false,
        code: 'not-deployed',
        message: '메일 발송 함수가 서버에 아직 배포되지 않았습니다. 대표가 배포하면 바로 동작합니다.',
        status: 404,
      };
    }
    if (response.status === 401) {
      return { ok: false, code: 'unauthorized', message: '로그인이 만료되었습니다. [로그아웃] 후 다시 로그인한 뒤 보내 주세요.', status: 401 };
    }
    return {
      ok: false,
      code: 'rejected',
      message: `메일 서버가 거절했습니다 (${response.status}).`,
      status: response.status,
    };
  } catch (error) {
    const aborted = error && (error.name === 'AbortError' || error.code === 'ABORT_ERR');
    return {
      ok: false,
      code: aborted ? 'timeout' : 'network',
      message: aborted
        ? '메일 서버 응답이 너무 늦습니다. 잠시 뒤 [다시 보내기]를 눌러 주세요.'
        : `메일 서버에 닿지 못했습니다. (${(error && error.message) || '연결 오류'})`,
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** 계약서 데이터에 남길 발송 결과 — 계약 이력 · 대표 화면에서 그대로 보입니다. */
export function mailResultPatch(result, at = new Date().toISOString()) {
  return {
    emailStatus: result && result.ok ? 'sent' : (result && result.code) || 'failed',
    emailSentAt: result && result.ok ? at : '',
    emailTriedAt: at,
    emailError: result && result.ok ? '' : (result && result.message) || '',
  };
}

/** 화면에 보여 줄 한 줄. */
export function mailStatusText(contract) {
  const status = (contract && contract.emailStatus) || '';
  if (status === 'sent') {
    const when = String((contract && contract.emailSentAt) || '').slice(0, 16).replace('T', ' ');
    return `${(contract && contract.email) || ''} 로 보냈습니다${when ? ` (${when})` : ''}`;
  }
  if (status === 'no-endpoint') return '메일 발송 서버가 연결되지 않아 자동 발송하지 못했습니다. PDF는 저장했습니다.';
  if (status) {
    return `메일을 보내지 못했습니다${contract && contract.emailError ? ` — ${contract.emailError}` : ''}. 잠시 뒤 [다시 보내기]를 눌러 주세요.`;
  }
  return contract && contract.email ? `${contract.email} 로 보낼 예정입니다.` : '이메일 주소가 없습니다.';
}
