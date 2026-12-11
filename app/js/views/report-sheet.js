/**
 * views/report-sheet.js — 청소 보고서 상세 시트 · 무료 PDF(브라우저 인쇄).
 *
 * 한 화면 오버레이에서 보고서를 A4 서식으로 보여 주고, 위쪽 [인쇄 / PDF] 단추로
 * 브라우저 인쇄 창을 열어 PDF 로 저장합니다(유료 서비스 없음).
 *
 *  v2.22.0 (#5306) — 일반 보고서 양식으로 정리
 *   ① 간단한 현장정보 (업체명 · 주소 · 방문일 · 시작/종료/소요 · 담당팀장 · 배출/관리 요약)
 *   ② 그날 청소공정 (완료 체크된 항목)
 *   ③ 청소사진 (시건장치 확인 · 업종별 맞춤 · 특이사항)
 *   ④ 특이사항 (비품요청 · 민원처리 · 특이사항 메모 · 전달메모/요청사항)
 *
 *  고객에게는 승인·제출된 최종 내용만 보입니다 — 내부 이력 · 반려 사유 · 원본 스냅샷은 비노출.
 *  v2.22.0 (#5325) — GPS 위치 판정(거리 · 반경 · 예외 사유)은 대표 · 부관리자만 봅니다.
 */

import { esc, fmtDateLong, fmtTime, fmtDateDot, toast } from '../ui.js';
import {
  store,
  reportStatus,
  reportNoOf,
  countReportPhotos,
  REPORT_REVISION_ACTIONS,
  isCustomerActor,
  isCeoActor,
  isManagerActor,
} from '../store.js';
import { downloadFiles, downloadFile } from '../photos.js';
import { SUPPLIER, PHOTO_GROUPS, CATEGORY_META, categoryMetaOf } from '../seed.js';
import { openDocumentSheet } from './quote-contract.js';

/* ------------------------------------------------------------------ */
/* markup                                                              */
/* ------------------------------------------------------------------ */

/** 시각 표시 — 저장은 UTC(ISO)지만 화면·인쇄는 기기 시간대(한국)로 보여 줍니다. */
function stampText(iso) {
  const text = String(iso || '');
  if (!text) return '';
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) return text.replace('T', ' ').slice(0, 16);
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function photoCardsTemplate(report, group, { download = false } = {}) {
  const photos = (report.photos && report.photos[group.key]) || [];
  if (!photos.length) return '';
  return `
    <section class="report-doc__group" data-report-group="${esc(group.key)}">
      <h3>${esc(group.label)} <span>${photos.length}장</span></h3>
      <div class="report-doc__photos">
        ${photos
          .map(
            (photo, index) => `
          <figure>
            <img src="${esc(store.photoThumbUrl(photo))}" alt="${esc(photo.caption || group.label + ' 사진')}" loading="lazy" decoding="async">
            ${download
              ? `<button class="report-doc__dl" type="button" data-doc-action="download-photo" data-photo-group="${esc(group.key)}" data-photo-index="${index}">${photo.originalAsset ? '원본 내려받기' : '사진 내려받기'}</button>`
              : ''}
            ${photo.caption ? `<figcaption>${esc(photo.caption)}</figcaption>` : ''}
          </figure>`,
          )
          .join('')}
      </div>
    </section>`;
}

/** 그날 완료한 청소공정 — 체크된 항목만 간단한 목록으로. */
function processTemplate(report) {
  const rows = Array.isArray(report.checklist) ? report.checklist : [];
  const done = rows.filter((row) => row.done);
  if (!rows.length) return '';
  // v2.32.0 — 오늘 예정 공정 전체를 결과(완료 · 진행 · 미실시) · 메모와 함께 보여 줍니다.
  if (rows.some((row) => row && row.status)) {
    const label = { done: '완료', progress: '진행', none: '미실시' };
    const mark = { done: '✓', progress: '◐', none: '—' };
    const count = rows.reduce((acc, row) => {
      const key = row.status || (row.done ? 'done' : 'none');
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {});
    return `
      <section class="report-doc__block" data-report-process>
        <h3>오늘의 청소공정 <span>완료 ${count.done || 0} · 진행 ${count.progress || 0} · 미실시 ${count.none || 0}</span></h3>
        <table class="doc-table doc-table--checks">
          <thead><tr><th>구역</th><th>공정 항목</th><th>결과</th><th>메모</th></tr></thead>
          <tbody>
            ${rows
              .map((row) => {
                const key = row.status || (row.done ? 'done' : 'none');
                return `<tr data-item-status="${esc(key)}">
                  <td>${esc(row.area || '-')}</td>
                  <td>${esc(row.label)}${Array.isArray(row.photos) && row.photos.length ? ` <span class="tiny muted">사진 ${row.photos.length}</span>` : ''}</td>
                  <td><strong>${mark[key]} ${label[key]}</strong></td>
                  <td>${esc(row.memo || '')}</td>
                </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </section>`;
  }
  return `
    <section class="report-doc__block" data-report-process>
      <h3>청소공정 <span>${done.length}/${rows.length} 완료</span></h3>
      ${
        done.length
          ? `<ul class="report-doc__checks">${done
              .map((row) => `<li class="is-done"><span aria-hidden="true">✓</span>${esc(row.label)}</li>`)
              .join('')}</ul>`
          : '<p class="report-doc__sub">완료로 체크된 공정이 없습니다.</p>'
      }
      ${
        rows.length > done.length
          ? `<details class="report-doc__rest"><summary>이번에 하지 않은 항목 ${rows.length - done.length}개</summary>
               <ul class="report-doc__checks">${rows
                 .filter((row) => !row.done)
                 .map((row) => `<li><span aria-hidden="true">—</span>${esc(row.label)}</li>`)
                 .join('')}</ul>
             </details>`
          : ''
      }
    </section>`;
}

function sumText(list, key, empty = '') {
  const values = (Array.isArray(list) ? list : []).map((row) => String(row[key] || '').trim()).filter(Boolean);
  return values.length ? values.join(' · ') : empty;
}

/** v2.22.0 (#5325) — GPS 판정은 대표 · 부관리자만 (고객 · 일반 팀장에게는 그리지 않습니다). */
function gpsRecordTemplate(report, site, { showGps = false } = {}) {
  if (!showGps || !site) return '';
  const visits = (site.visits || []).filter((visit) => visit && visit.date === report.date);
  const arrive = visits.find((visit) => visit.kind === 'arrive') || null;
  const done = visits.find((visit) => visit.kind === 'done') || null;
  if (!arrive && !done) return '';
  const line = (visit, label) => {
    if (!visit) return '';
    const at = fmtTime(new Date(visit.at).toTimeString().slice(0, 5));
    const where =
      visit.mode === 'manual'
        ? `위치 미인증 · ${visit.reasonLabel || '예외'}`
        : visit.distanceM === null || visit.distanceM === undefined
          ? '위치 기록 · 거리 확인 불가'
          : `위치 ${visit.inRange ? '인증' : '반경 밖'} · ${visit.distanceM}m`;
    return `<li><strong>${esc(label)}</strong> ${esc(visit.at ? stampText(visit.at).slice(11) : at)} · ${esc(where)}${visit.note ? ` · ${esc(visit.note)}` : ''}</li>`;
  };
  const rows = [line(arrive, '시작'), line(done, '종료')].filter(Boolean);
  if (!rows.length) return '';
  return `
    <section class="report-doc__block report-doc__internal" data-report-gps>
      <h3>현장 위치 기록 <span>대표 · 부관리자 확인용</span></h3>
      <ul class="report-doc__history">${rows.join('')}</ul>
      <p class="report-doc__sub">이 기록은 고객사 화면·고객용 보고서에는 나오지 않습니다.</p>
    </section>`;
}

/** ① 간단한 현장정보 — 업체명 · 주소 · 방문일 · 시작/종료/소요 · 담당 · 배출/관리 요약. */
function siteSummaryTemplate(report, site) {
  const status = reportStatus(report);
  const start = report.workStartAt ? fmtTime(report.workStartAt) : '';
  const end = report.workEndAt ? fmtTime(report.workEndAt) : '';
  const duration = report.workDurationText || (report.durationMin ? `${report.durationMin}분` : '');
  const category = categoryMetaOf(site || {}).label || '';
  const address = String((site && site.address) || '').trim();
  const ops = (site && site.ops) || {};
  const handover = (site && site.handover) || {};
  const trash = String(ops.trashLocation || '').trim() || sumText([handover], 'trashLocation');
  const trashTime = String(handover.trashTime || '').trim();
  return `
    <section class="report-doc__block report-doc__site" data-report-site>
      <h3>현장정보</h3>
      <table class="doc-table doc-table--kv report-doc__meta">
        <tr>
          <th>업체명</th><td data-report-site-name>${esc(report.siteName || (site && site.name) || '')}${category ? `<span class="report-doc__sub"> · ${esc(category)}</span>` : ''}</td>
          <th>보고서 번호</th><td data-report-no>${esc(reportNoOf(report))}</td>
        </tr>
        ${address ? `<tr><th>주소</th><td colspan="3" data-report-address>${esc(address)}</td></tr>` : ''}
        <tr>
          <th>방문일</th><td>${esc(fmtDateLong(report.date))}</td>
          <th>담당</th><td>${esc(report.leader || '-')} ${esc(report.leaderRole || '팀장')}</td>
        </tr>
        <tr>
          <th>시작</th><td data-report-start>${start ? esc(start) : '미등록'}</td>
          <th>종료</th><td data-report-end>${end ? esc(end) : '미등록'}</td>
        </tr>
        <tr>
          <th>소요 시간</th><td data-report-duration>${duration ? esc(duration) : '미등록'}</td>
          <th>상태</th><td data-report-status>${esc(status.short || status.label)}</td>
        </tr>
        ${
          trash || trashTime
            ? `<tr><th>배출</th><td colspan="3" data-report-trash>${esc([trash, trashTime].filter(Boolean).join(' · '))}${handover.trashSeparate ? ' · 분리수거' : ''}</td></tr>`
            : ''
        }
        ${
          ops.accessMethod || handover.guardDesk || handover.parking
            ? `<tr><th>관리</th><td colspan="3" data-report-manage>${esc(
                [ops.accessMethod, handover.guardDesk, handover.parking].filter(Boolean).join(' · '),
              )}</td></tr>`
            : ''
        }
      </table>
    </section>`;
}

/** ④ 특이사항 — 비품요청 · 민원 · 특이사항 메모 · 전달메모를 한 섹션에. */
function issueSectionTemplate(report, site, { internal = false } = {}) {
  const supplyRows = ((site && site.supplyRequests) || []).filter(
    (row) => row && String(row.date || row.createdAt || row.requestedAt || '').slice(0, 10) === report.date,
  );
  const complaintRows = ((site && site.complaints) || []).filter(
    (row) => row && String(row.date || row.createdAt || '').slice(0, 10) === report.date,
  );
  const blocks = [];
  if (report.issueNote) {
    blocks.push(`<div class="report-doc__issue-line" data-report-issue><strong>특이사항</strong><p class="preserve">${esc(report.issueNote)}</p></div>`);
  }
  const issuePhotos = ((report.photos && report.photos.issue) || []).filter((photo) => photo && photo.caption);
  if (issuePhotos.length) {
    blocks.push(
      `<div class="report-doc__issue-line" data-report-issue-photos><strong>특이사항 사진 메모</strong><p class="preserve">${issuePhotos
        .map((photo) => esc(photo.caption))
        .join('<br>')}</p></div>`,
    );
  }
  if (supplyRows.length) {
    blocks.push(
      `<div class="report-doc__issue-line" data-report-supply><strong>비품 요청</strong><ul>${supplyRows
        .map((row) => `<li>${esc(row.item)}${row.memo ? ` · ${esc(row.memo)}` : ''}${internal && row.requestedBy ? ` <span class="report-doc__sub">(${esc(row.requestedBy)})</span>` : ''}</li>`)
        .join('')}</ul></div>`,
    );
  }
  if (complaintRows.length) {
    blocks.push(
      `<div class="report-doc__issue-line" data-report-complaint><strong>민원 처리</strong><ul>${complaintRows
        .map((row) => `<li>${esc(row.title || row.content || '고객 요청')}${row.status ? ` <span class="report-doc__sub">${esc(row.status)}</span>` : ''}</li>`)
        .join('')}</ul></div>`,
    );
  }
  if (report.note) {
    blocks.push(`<div class="report-doc__issue-line" data-report-note><strong>전달메모 · 요청사항</strong><p class="preserve">${esc(report.note)}</p></div>`);
  }
  if (!blocks.length) return '';
  return `
    <section class="report-doc__block report-doc__issues" data-report-issues>
      <h3>특이사항</h3>
      ${blocks.join('')}
    </section>`;
}

function revisionHistoryTemplate(report) {
  const rows = Array.isArray(report.revisions) ? report.revisions : [];
  if (!rows.length) return '';
  return `
    <section class="report-doc__block report-doc__internal" data-report-revisions>
      <h3>수정 이력 <span>${rows.length}건</span></h3>
      <ol class="report-doc__history">
        ${rows
          .map(
            (row) => `
          <li data-revision="${esc(row.action)}">
            <strong>${esc(REPORT_REVISION_ACTIONS[row.action] || row.actionLabel || row.action)}</strong>
            <span>${esc(stampText(row.at))}${row.by ? ` · ${esc(row.by)}` : ''}</span>
            ${row.note ? `<p>${esc(row.note)}</p>` : ''}
            ${row.changes.length
              ? `<p class="report-doc__changes">${row.changes
                  .map((item) => `${esc(item.field)} ${esc(item.from)} → ${esc(item.to)}`)
                  .join(' · ')}</p>`
              : ''}
          </li>`,
          )
          .join('')}
      </ol>
    </section>`;
}

function originalTemplate(report) {
  const original = report.original || {};
  const rows = Array.isArray(original.checklist) ? original.checklist : [];
  if (!original.at || !rows.length) return '';
  const done = rows.filter((row) => row.done).length;
  return `
    <section class="report-doc__block report-doc__internal" data-report-original>
      <h3>처음 등록한 내용 <span>${esc(stampText(original.at))}</span></h3>
      <p class="report-doc__sub">점검 ${done}/${rows.length} · 사진 시건장치 ${Number(original.photos.security) || 0}장 ·
        맞춤청소 ${Number(original.photos.cleaning) || 0}장 · 특이사항 ${Number(original.photos.issue) || 0}장</p>
      ${original.note ? `<p><strong>전달 메모</strong> ${esc(original.note)}</p>` : ''}
      ${original.issueNote ? `<p><strong>특이사항</strong> ${esc(original.issueNote)}</p>` : ''}
    </section>`;
}

/**
 * A4 보고서 본문 — ① 현장정보 ② 청소공정 ③ 청소사진 ④ 특이사항.
 * `internal` 이 참일 때만 수정 이력 · 원본 · 반려 사유를 그립니다.
 * `showGps` 는 대표 · 부관리자만 참 (고객 · 일반 팀장 비노출).
 */
/** v2.32.0 — 확인 서명란 (대표 · 본부장). 서명이 있으면 그림으로 보여 줍니다. */
function signoffTemplate(report) {
  const signoff = (report && report.signoff) || {};
  if (!signoff.ceoSignature && !signoff.ceoName) return '';
  const box = (role, name, image, at) => `
    <div class="report-doc__sign-box" data-sign-role="${esc(role)}">
      <span class="report-doc__sign-role">${esc(role)}</span>
      <strong>${esc(name || '')}</strong>
      ${image ? `<img src="${esc(image)}" alt="${esc(role)} 서명">` : '<span class="report-doc__sign-empty">(서명)</span>'}
      ${at ? `<small>${esc(String(at).slice(0, 16).replace('T', ' '))}</small>` : ''}
    </div>`;
  return `
    <section class="report-doc__block report-doc__signoff" data-report-signoff>
      <h3>확인 서명</h3>
      <div class="report-doc__sign-grid">
        ${box('대표', signoff.ceoName || SUPPLIER.ceo, signoff.ceoSignature, signoff.ceoAt)}
        ${box('본부장', signoff.managerName || '', signoff.managerSignature, signoff.managerAt)}
      </div>
    </section>`;
}

export function reportSheetHtml(report, { site = null, internal = false, download = false, showGps = false } = {}) {
  if (!report) return '';
  const groups = PHOTO_GROUPS.map((group) => photoCardsTemplate(report, group, { download })).join('');
  const reason = internal && report.revisionReason
    ? `<p class="report-doc__reason" data-report-reason><strong>수정 요청 사유</strong> ${esc(report.revisionReason)}</p>`
    : '';
  return `
    <article class="sheet doc report-doc" data-report-sheet="${esc(report.id)}" data-report-no-full="${esc(reportNoOf(report))}">
      <header class="doc__head report-doc__head">
        <div>
          <h1>청소 완료 보고서${report.kind === 'as' ? ' <span class="badge badge--revise" data-as-badge>A/S 청소 · 무상</span>' : ''}</h1>
          <p class="doc__sub">${esc(reportNoOf(report))} · ${esc(SUPPLIER.nameKo)}${report.kind === 'as' ? ' · A/S 청소 (도급 요금 · 정산 횟수 제외)' : ''}</p>
        </div>
        <img class="report-doc__logo" src="/app/assets/logo.png" alt="" width="46" height="46" decoding="async">
      </header>

      ${siteSummaryTemplate(report, site)}
      ${reason}
      ${processTemplate(report)}

      <section class="report-doc__block" data-report-photos>
        <h3>청소사진</h3>
        ${groups || '<p class="report-doc__sub">등록된 사진이 없습니다.</p>'}
      </section>

      ${issueSectionTemplate(report, site, { internal })}
      ${gpsRecordTemplate(report, site, { showGps })}

      ${signoffTemplate(report)}

      ${internal ? revisionHistoryTemplate(report) : ''}
      ${internal ? originalTemplate(report) : ''}

      <footer class="doc__foot report-doc__foot">
        <p>${esc(SUPPLIER.nameKo)} · 대표 ${esc(SUPPLIER.ceo)} · ${esc(SUPPLIER.phone)} · ${esc(SUPPLIER.email)}</p>
        <p>발행일 ${esc(fmtDateDot(new Date().toISOString().slice(0, 10)))} · ${esc(reportNoOf(report))}</p>
      </footer>
    </article>`;
}

/* ------------------------------------------------------------------ */
/* open                                                                */
/* ------------------------------------------------------------------ */

/**
 * 보고서 상세를 시트로 엽니다. 시트 위 [인쇄 / PDF] 로 브라우저 인쇄(A4)를 열면
 * 인쇄 대화상자에서 ‘PDF로 저장’을 고를 수 있습니다.
 */
export async function openReportSheet(reportOrId, { actor = null } = {}) {
  const report =
    reportOrId && typeof reportOrId === 'object'
      ? reportOrId
      : await store.getReport(String(reportOrId || ''), { actor });
  if (!report) {
    return null;
  }
  const site = report.siteId ? await store.getSite(report.siteId).catch(() => null) : null;
  const internal = !isCustomerActor(actor);
  // v2.22.0 (#5325) — GPS 위치 판정은 최고관리자(대표) · 부관리자(본부장)만.
  const showGps = isCeoActor(actor) || isManagerActor(actor);
  // 사진 원본 내려받기는 최고관리자(대표)만 — v2.16.4
  const download = isCeoActor(actor);
  const photoCount = countReportPhotos(report);
  const base = `kec_${String(report.siteCode || 'site').replace(/[^0-9A-Za-z-]/g, '')}_${String(report.date || '').replace(/-/g, '')}`;

  const itemsOf = (groupKey = '') => {
    if (!download) return [];
    const groups = groupKey ? PHOTO_GROUPS.filter((group) => group.key === groupKey) : PHOTO_GROUPS;
    const items = [];
    groups.forEach((group) => {
      const photos = (report.photos && report.photos[group.key]) || [];
      photos.forEach((photo, index) => {
        const item = store.photoItemFor(photo, { base: `${base}_${group.key}_${index + 1}`, actor });
        if (item) items.push(item);
      });
    });
    return items;
  };

  openDocumentSheet({
    title: `보고서 ${reportNoOf(report)}`,
    html: reportSheetHtml(report, { site, internal, download, showGps }),
    actions: `
      ${download && photoCount ? `<button class="btn btn--primary" type="button" data-doc-action="download-photos">사진 ${photoCount}장 내려받기</button>` : ''}
      <p class="tiny muted report-doc__hint">[인쇄 / PDF] 를 누르면 A4 보고서로 인쇄하거나 PDF로 저장할 수 있습니다.${showGps ? ' · 현장 위치 기록은 대표 · 부관리자만 볼 수 있습니다.' : ''}</p>`,
    onAction: async (action, event) => {
      if (action === 'download-photos') {
        const items = itemsOf();
        if (!items.length) {
          toast('내려받을 사진이 없습니다.', { tone: 'error' });
          return;
        }
        const button = event.target.closest('[data-doc-action="download-photos"]');
        if (button) button.disabled = true;
        try {
          const result = await downloadFiles(items, {
            onEach: (index, total) => toast(`사진 내려받는 중… (${index + 1}/${total})`, { duration: 1200 }),
          });
          const original = items.filter((item) => item.isOriginal).length;
          toast(
            result.failed
              ? `${result.downloaded + result.opened}/${result.total}장을 내려받았습니다. ${result.failed}장은 받지 못했습니다.`
              : `${result.total}장을 내려받았습니다.${original ? ` (원본 ${original}장)` : ' (화면용 사진)'}`,
            { tone: result.failed ? 'error' : 'default', duration: 7000 },
          );
        } finally {
          if (button) button.disabled = false;
        }
        return;
      }
      if (action === 'download-photo') {
        const button = event.target.closest('[data-photo-group]');
        const groupKey = button ? button.dataset.photoGroup : '';
        const index = Number(button ? button.dataset.photoIndex : -1);
        const photos = (report.photos && report.photos[groupKey]) || [];
        const photo = photos[index];
        const item = photo ? store.photoItemFor(photo, { base: `${base}_${groupKey}_${index + 1}`, actor }) : null;
        if (!item) {
          toast('사진을 찾지 못했습니다.', { tone: 'error' });
          return;
        }
        const outcome = await downloadFile(item.url, { filename: item.filename });
        if (outcome === 'downloaded') toast(item.isOriginal ? '원본 사진을 내려받았습니다.' : '사진을 내려받았습니다.');
        else if (outcome === 'opened') toast('새 창에서 사진을 열었습니다. 길게 눌러 저장해 주세요.');
        else toast('사진을 내려받지 못했습니다. 잠시 후 다시 시도해 주세요.', { tone: 'error' });
      }
    },
  });
  return report;
}
