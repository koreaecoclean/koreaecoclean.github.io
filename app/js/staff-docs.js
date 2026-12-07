/**
 * staff-docs.js — 직원 개인 서류 보관함 (v2.31.0)
 *
 *  · 사업자등록증 · 신분증 · 통장 사본을 **비공개 버킷**(ecoclean-docs)에 올립니다.
 *  · 파일 주소는 공개 URL 이 아니라 **짧은 만료의 서명 URL**로만 엽니다.
 *  · 서버(RLS)는 `{계정 id}/...` 폴더만 본인에게 열고, 대표(admin)만 전체를 봅니다.
 *  · 화면에서도 본인 것만 그리고, 다른 사람 것이 돌아오면 버립니다(이중 확인).
 *
 *  개인정보 최소 수집: 주민등록번호 같은 값은 받지 않고 이미지 파일만 보관합니다.
 */

import { store } from './store.js';

export const DOCS_BUCKET = 'ecoclean-docs';
export const DOCS_TABLE = 'staff_documents';
export const DOCS_MAX_BYTES = 10 * 1024 * 1024;
/** 서명 URL 만료 — 5분(화면을 열 때마다 새로 받습니다). */
export const DOCS_URL_TTL = 300;

/** 서류 3종 — 사업자등록증이 없는 사람은 신분증으로 대체합니다. */
export const DOC_TYPES = [
  {
    key: 'business_license',
    label: '사업자등록증',
    hint: '사업자등록증 사본 (사진 · PDF)',
    empty: '아직 올리지 않았습니다. 사업자등록증이 없으면 아래 신분증으로 대체할 수 있습니다.',
  },
  {
    key: 'id_card',
    label: '신분증',
    hint: '사업자등록증이 아직 없을 때 — 본인 신분증 캡처',
    empty: '사업자등록증이 없는 동안 본인 확인용으로 올려 주세요.',
  },
  {
    key: 'bankbook',
    label: '통장 사본',
    hint: '도급금액을 받는 계좌의 통장 사본',
    empty: '정산 계좌를 확인할 통장 사본을 올려 주세요.',
  },
];

export const DOC_LABEL = DOC_TYPES.reduce((map, row) => {
  map[row.key] = row.label;
  return map;
}, {});

export function docsClient() {
  const remote = store.remote;
  const client = remote && remote.client;
  if (!client || typeof client.listStaffDocuments !== 'function') return null;
  return client;
}

/** 이 기기에서 지금 로그인한 계정 id */
export function myAccountId() {
  const auth = store.auth;
  // eslint-disable-next-line no-underscore-dangle
  const account = auth && auth.account && auth.account();
  return (account && account.id) || '';
}

function shape(row) {
  return {
    id: String(row.id || ''),
    accountId: String(row.account_id || ''),
    docType: String(row.doc_type || ''),
    path: String(row.storage_path || ''),
    fileName: String(row.file_name || ''),
    mime: String(row.mime_type || ''),
    size: Number(row.size_bytes) || 0,
    uploadedAt: String(row.uploaded_at || ''),
    uploadedBy: String(row.uploaded_by || ''),
  };
}

/**
 * 서류 목록. accountId 를 주면 그 사람 것만 요청합니다(대표 화면).
 * 서버가 돌려준 것 중 요청한 계정 것이 아닌 줄은 화면에 쓰지 않습니다.
 */
export async function listDocs(accountId = '') {
  const client = docsClient();
  if (!client) return [];
  const rows = await client.listStaffDocuments(accountId);
  const list = (rows || []).map(shape);
  if (!accountId) return list;
  return list.filter((row) => row.accountId === accountId);
}

export function isImageMime(mime, fileName = '') {
  const type = String(mime || '').toLowerCase();
  if (type.startsWith('image/')) return true;
  return /\.(jpe?g|png|webp|heic)$/i.test(String(fileName || ''));
}

/**
 * 서류 올리기(등록 또는 교체).
 * · 이미지·PDF 만, 10MB 이하.
 * · 기존 줄이 있으면 Storage 파일을 새로 올리고 줄을 바꿉니다.
 */
export async function uploadDoc({ accountId, docType, blob, fileName = '', mime = '' }) {
  const client = docsClient();
  if (!client) throw new Error('지금은 서버에 연결되어 있지 않아 서류를 올릴 수 없습니다.');
  if (!accountId || !DOC_TYPES.some((row) => row.key === docType)) {
    throw new Error('서류 종류를 확인해 주세요.');
  }
  const type = String(mime || blob.type || '').toLowerCase();
  const isPdf = type.includes('pdf') || /\.pdf$/i.test(fileName);
  const isImage = type.startsWith('image/') || /\.(jpe?g|png|webp|heic)$/i.test(fileName);
  if (!isPdf && !isImage) throw new Error('이미지(JPG · PNG) 또는 PDF 만 올릴 수 있습니다.');
  if (!blob || !blob.size) throw new Error('파일을 읽지 못했습니다. 다시 선택해 주세요.');
  if (blob.size > DOCS_MAX_BYTES) throw new Error('서류는 한 개 10MB까지 올릴 수 있습니다.');

  const path = await client.uploadDocsBlob(blob, { accountId, docType, fileName });
  const saved = await client.putStaffDocument({
    account_id: accountId,
    doc_type: docType,
    storage_path: path,
    file_name: String(fileName || ''),
    mime_type: String(mime || blob.type || ''),
    size_bytes: Math.round(blob.size),
    uploaded_by: String((store.auth && store.auth.email && store.auth.email()) || ''),
  });
  return saved ? shape(saved) : null;
}

/** 짧은 만료의 서명 URL — 5분 뒤 만료됩니다. */
export async function docUrl(path, ttl = DOCS_URL_TTL) {
  const client = docsClient();
  if (!client || !path) return '';
  try {
    return await client.signDocsUrl(path, ttl);
  } catch (error) {
    return '';
  }
}

/** 서류 한 건 삭제 — 줄과 파일을 함께 지웁니다. */
export async function removeDoc(row) {
  const client = docsClient();
  if (!client || !row) throw new Error('지울 서류를 찾지 못했습니다.');
  if (row.path) {
    await client.removeDocsObject(row.path).catch(() => null);
  }
  if (row.id) await client.deleteStaffDocument(row.id);
  return true;
}

/** 서류 3종 상태 요약 — { registered, total, byType } */
export function docsSummary(rows = []) {
  const byType = {};
  for (const row of rows) byType[row.docType] = row;
  const registered = DOC_TYPES.filter((row) => byType[row.key]).length;
  return { registered, total: DOC_TYPES.length, byType };
}
