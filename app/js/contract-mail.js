/**
 * contract-mail.js — 계약서 PDF 이메일 발송 (v2.34.0)
 *
 *  대표 지시(2026-12-09)
 *   · 직원·고객사가 계약서 화면에서 **본인 이메일을 직접 적고**, 작성이 끝나면
 *     그 이메일로 계약서 PDF 가 첨부되어 자동 발송된다.
 *   · 발송에 실패하면 조용히 넘어가지 않고 화면에 실패를 알리고 [다시 보내기]를 둔다.
 *
 *  ⚠ 지금 이 앱에는 서버에서 메일을 보내는 경로가 없습니다.
 *    (2026-11-26 Brevo 가입 단계에서 멈춰 실제 발송 연동이 없고, 앱에는 mailto: 링크만 있습니다.)
 *    그래서 이 모듈은 **연결 지점만** 준비해 두고, 연결이 없으면
 *    { ok:false, code:'no-endpoint' } 로 정직하게 돌려줍니다.
 *    연결 주소는 대표가 정한 뒤 meta 설정 `contractMailEndpoint` 에 넣으면 바로 동작합니다.
 *    (Edge Function 이든 외부 메일 API 든, POST 한 번으로 PDF 를 보내는 주소)
 */

import { store } from './store.js';

/** 설정 키 — 대표가 메일 발송 서버를 연결할 때 쓰는 meta 키. */
export const MAIL_ENDPOINT_KEY = 'contractMailEndpoint';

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
    return String(value || '').trim();
  } catch (error) {
    return '';
  }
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
export async function sendContractPdfEmail({ to, pdf, fileName = 'contract.pdf', subject = '', text = '' } = {}) {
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
  form.append('file', pdf, fileName);
  try {
    const response = await fetch(endpoint, { method: 'POST', body: form });
    const payload = await response.json().catch(() => null);
    if (response.ok && (!payload || payload.ok !== false)) {
      return { ok: true, code: 'sent', message: `${address} 로 보냈습니다.`, id: (payload && payload.id) || '' };
    }
    return {
      ok: false,
      code: 'rejected',
      message: (payload && (payload.message || payload.error)) || `메일 서버가 거절했습니다 (${response.status}).`,
    };
  } catch (error) {
    return { ok: false, code: 'network', message: `메일 서버에 닿지 못했습니다. (${(error && error.message) || '연결 오류'})` };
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
  if (status === 'failed' || status === 'network' || status === 'rejected') {
    return `메일을 보내지 못했습니다${contract && contract.emailError ? ` — ${contract.emailError}` : ''}. 잠시 뒤 [다시 보내기]를 눌러 주세요.`;
  }
  return contract && contract.email ? `${contract.email} 로 보낼 예정입니다.` : '이메일 주소가 없습니다.';
}
