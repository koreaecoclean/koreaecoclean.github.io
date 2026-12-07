/**
 * js/photo-room-push.js — 보고서 사진을 전용 사진방에 **개별 사진 1장 = 항목 1건**으로 올립니다 (v2.32.0)
 *
 *  · 대표 지시(2026-12-08): 보고서 사진은 콜라주로 합치지 말고 **원본 한 장 한 장**을
 *    사진방(`/photo-room/`)에 따로 올려, 나중에 블로그·홈페이지 글에서 업체별 · 공정별로 골라 쓰게 합니다.
 *  · 사진 파일은 이미 `ecoclean-files` 공개 버킷에 있습니다(보고서 저장 때 업로드). 여기서는
 *    그 주소·메타데이터를 사진방 표(`photo_room_items`, kind='photo')에 등록만 합니다.
 *    → 익명 업로드 차단(`kec_grant_upload`) 정책과 충돌하지 않습니다.
 *  · 같은 보고서를 다시 올려도 `rp-<보고서id>-<사진id>` 로 같은 칸을 덮어써 **중복이 생기지 않습니다.**
 *  · 서버 함수 `kec_photo_room_push_report` 는 로그인한 관리 인원(kec_members)만 실행할 수 있습니다.
 */

import { store } from './store.js';

const GROUP_LABEL = { security: '시건장치 확인', cleaning: '맞춤청소', issue: '특이사항' };

function photoKeyOf(photo, index) {
  return String((photo && (photo.id || photo.path || photo.asset)) || `n${index}`)
    .replace(/[^0-9A-Za-z_-]/g, '')
    .slice(-40);
}

/**
 * 보고서 한 건의 사진을 사진방 항목으로 만듭니다.
 *  · 항목별 사진(체크리스트 줄에 붙은 사진)은 그 공정명을,
 *    분류 사진(시건장치 · 맞춤청소 · 특이사항)은 분류 이름을 공정명으로 적습니다.
 */
export function photoRoomRecordsFromReport(report, site = null) {
  if (!report) return [];
  const records = [];
  const meta = {
    siteId: report.siteId || (site && site.id) || '',
    siteName: report.siteName || (site && site.name) || '',
    code: report.siteCode || (site && site.code) || '',
    date: report.date || '',
    reportId: report.id || '',
    reportNo: report.reportNo || '',
    staff: report.leader || '',
    staffTitle: report.leaderRole || '',
    manualDay: report.manualDay || '',
  };
  const seen = new Set();
  const add = (photo, process, processKind, index) => {
    if (!photo) return;
    const url = photo.asset || photo.url || '';
    if (!url) return; // 파일 주소가 없는 사진은 사진방에 올릴 수 없습니다.
    const photoKey = photoKeyOf(photo, `${processKind}-${index}`);
    const id = `rp-${String(report.id || 'rep').replace(/[^0-9A-Za-z_-]/g, '')}-${photoKey}`.slice(0, 90);
    if (seen.has(id)) return;
    seen.add(id);
    const tags = [meta.siteName, meta.siteCode, meta.date, process, meta.leader].filter(Boolean);
    records.push({
      id,
      hash: `${meta.reportId}:${photoKey}`,
      data: {
        kind: 'photo',
        url,
        path: photo.path || '',
        w: Number(photo.width) || null,
        h: Number(photo.height) || null,
        caption: photo.caption || '',
        process,
        processKind,
        tags,
        siteId: meta.siteId,
        siteName: meta.siteName,
        code: meta.code,
        date: meta.date,
        reportId: meta.reportId,
        reportNo: meta.reportNo,
        staff: meta.staff,
        staffTitle: meta.staffTitle,
        manualDay: meta.manualDay,
        source: 'field-report',
        used: false,
        createdAt: new Date().toISOString(),
      },
    });
  };

  // ① 공정 줄에 붙은 항목 사진
  (Array.isArray(report.checklist) ? report.checklist : []).forEach((row) => {
    (Array.isArray(row && row.photos) ? row.photos : []).forEach((photo, index) => {
      add(photo, row.label || '', 'item', index);
    });
  });

  // ② 분류 사진 — 시건장치 · 맞춤청소 · 특이사항
  const groups = (report && report.photos) || {};
  Object.keys(GROUP_LABEL).forEach((key) => {
    (Array.isArray(groups[key]) ? groups[key] : []).forEach((photo, index) => {
      add(photo, GROUP_LABEL[key], key, index);
    });
  });

  return records;
}

/**
 * 사진방에 등록합니다. → { ok, saved, total, message }
 * 서버 함수가 없거나(아직 SQL 미적용) 실패하면 ok:false 와 사유를 돌려줍니다(보고 저장은 그대로 유지).
 */
export async function pushReportToPhotoRoom(report, site = null) {
  const records = photoRoomRecordsFromReport(report, site);
  if (!records.length) return { ok: true, saved: 0, total: 0, message: '사진방에 올릴 사진이 없습니다.' };
  if (!store.remote || !store.remote.client) {
    return { ok: false, saved: 0, total: records.length, message: '서버에 연결되어 있지 않아 사진방에 올리지 못했습니다.' };
  }
  try {
    const result = await store.remote.client.rpc('kec_photo_room_push_report', { p_records: records });
    const saved = Number(result && result.saved);
    return {
      ok: true,
      saved: Number.isFinite(saved) ? saved : records.length,
      total: records.length,
      ids: records.map((row) => row.id),
      at: new Date().toISOString(),
      message: `사진방에 사진 ${records.length}장을 올렸습니다.`,
    };
  } catch (error) {
    const status = error && error.status;
    return {
      ok: false,
      saved: 0,
      total: records.length,
      ids: records.map((row) => row.id),
      status,
      at: new Date().toISOString(),
      message:
        status === 404
          ? '사진방 등록 함수가 아직 서버에 없습니다(대표가 SQL 한 번 실행 필요).'
          : (error && error.message) || '사진방에 올리지 못했습니다.',
    };
  }
}
