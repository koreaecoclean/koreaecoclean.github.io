/**
 * js/report-pdf.js — 현장 청소 보고서 PDF (v2.32.0)
 *
 *  · 업체에 보내는 A4 보고서를 **브라우저 안에서** 그림판(canvas)에 그려 PDF 파일로 묶습니다.
 *    (서버 · 유료 API 없음. 한글은 기기 글꼴로 그려지므로 폰트 임베딩 문제가 없습니다.)
 *  · 보고서 내용:
 *      ① 현장정보  — 업장명 · 업장 코드 · 계약번호 · 작업일 · 작업 시간 · 담당 팀장 · 발행일
 *      ② 오늘의 청소공정 — 그 업장 견적서/매뉴얼의 **오늘 요일 공정 전체**를 항목으로 나열하고
 *         항목마다 결과(완료 · 진행 · 미실시) · 담당 · 메모 · 첨부 사진 수를 적습니다.
 *         (예정 공정 데이터가 없으면 «예정 공정 데이터 없음» 을 숨기지 않고 적습니다.)
 *      ③ 현장 사진 — 여러 장은 **한 장 콜라주**(3열 격자)로 모아 넣고, 캡션에 업체명 · 작업일 · 공정명.
 *      ④ 특이사항 · 전달메모
 *      ⑤ 확인 서명 — 대표(채종병) 서명 · 본부장(박희승) 서명란
 *  · PDF 는 JPEG 페이지를 담은 표준 PDF 1.4 로 직접 씁니다(외부 라이브러리 없음).
 */

export const REPORT_PAGE = { width: 1240, height: 1754, margin: 78 };
const FONT_STACK = '"Noto Sans KR","Malgun Gothic","Apple SD Gothic Neo","Nanum Gothic",system-ui,sans-serif';
const INK = '#17251c';
const MUTED = '#5c6b61';
const LINE = '#d7e2da';
const GREEN = '#14532d';
const GREEN_SOFT = '#eef5f0';
const AMBER = '#8a5a00';
const RED = '#a3301d';

/* ------------------------------------------------------------------ */
/* 작은 도구                                                           */
/* ------------------------------------------------------------------ */

export function escText(value) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const WEEK_NAMES = { sun: '일', mon: '월', tue: '화', wed: '수', thu: '목', fri: '금', sat: '토' };

export function weekdayLabelOf(dateText) {
  const text = String(dateText || '').trim();
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return '';
  const day = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (Number.isNaN(day.getTime())) return '';
  return WEEK_NAMES[['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][day.getDay()]] || '';
}

export function clockText(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  const match = text.match(/^(\d{1,2}):(\d{2})/);
  return match ? `${match[1].padStart(2, '0')}:${match[2]}` : text;
}

/** ISO 시각 → 기기 시간대(한국) «YYYY-MM-DD HH:MM». */
export function localStamp(iso) {
  const text = String(iso || '');
  if (!text) return '';
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) return text.slice(0, 16).replace('T', ' ');
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function durationTextOf(report) {
  if (report && report.workDurationText) return String(report.workDurationText);
  const min = Number(report && report.workDurationMin);
  if (Number.isFinite(min) && min > 0) {
    const hours = Math.floor(min / 60);
    const rest = Math.round(min % 60);
    return hours ? `${hours}시간${rest ? ` ${rest}분` : ''}` : `${rest}분`;
  }
  return '';
}

/* ------------------------------------------------------------------ */
/* 문서 모형 — 화면 미리보기와 PDF 가 같은 값을 씁니다                    */
/* ------------------------------------------------------------------ */

/** 체크 한 줄의 결과 — 완료(done) · 진행(progress) · 미실시(none). */
export function itemStatus(row) {
  const status = String((row && row.status) || '').trim();
  if (status === 'done' || status === 'progress' || status === 'none') return status;
  return row && row.done ? 'done' : 'none';
}

export const STATUS_LABEL = {
  done: { text: '완료', mark: '✓', color: GREEN },
  progress: { text: '진행', mark: '◐', color: AMBER },
  none: { text: '미실시', mark: '—', color: MUTED },
};

function photoCountOf(row) {
  return Array.isArray(row && row.photos) ? row.photos.length : 0;
}

/**
 * 보고서 한 건을 문서 모형으로 — 값이 비면 빈칸으로 두고 숨기지 않습니다.
 *  signoff: { ceoName, ceoSignature, ceoAt, managerName, managerSignature, managerAt }
 */
export function reportDocModel(report, site = null, { contractNo = '', ceoName = '채종병', managerName = '박희승' } = {}) {
  const rows = (Array.isArray(report && report.checklist) ? report.checklist : []).map((row) => ({
    area: String((row && row.area) || '').trim(),
    label: String((row && row.label) || '').trim(),
    status: itemStatus(row),
    memo: String((row && row.memo) || '').trim(),
    photoCount: photoCountOf(row),
  }));
  const counts = { done: 0, progress: 0, none: 0 };
  rows.forEach((row) => {
    counts[row.status] += 1;
  });
  const signoff = (report && report.signoff) || {};
  return {
    reportNo: String((report && report.reportNo) || ''),
    siteName: String((report && report.siteName) || (site && site.name) || ''),
    siteCode: String((report && report.siteCode) || (site && site.code) || ''),
    contractNo: String(contractNo || '').trim(),
    address: String((site && site.address) || '').trim(),
    category: String((site && site.categoryLabel) || (site && site.category) || '').trim(),
    date: String((report && report.date) || ''),
    weekday: weekdayLabelOf(report && report.date),
    startAt: clockText(report && report.workStartAt),
    endAt: clockText(report && report.workEndAt),
    duration: durationTextOf(report || {}),
    leader: String((report && report.leader) || ''),
    leaderRole: String((report && report.leaderRole) || '팀장'),
    manualDay: String((report && report.manualDay) || '').trim(),
    note: String((report && report.note) || '').trim(),
    issueNote: String((report && report.issueNote) || '').trim(),
    rows,
    counts,
    total: rows.length,
    hasSchedule: rows.length > 0,
    ceoName: String(signoff.ceoName || ceoName || '').trim(),
    managerName: String(signoff.managerName || managerName || '').trim(),
    ceoSignature: String(signoff.ceoSignature || ''),
    managerSignature: String(signoff.managerSignature || ''),
    ceoAt: String(signoff.ceoAt || ''),
    managerAt: String(signoff.managerAt || ''),
    issuedAt: String((report && report.approvedAt) || new Date().toISOString()),
  };
}

/* ------------------------------------------------------------------ */
/* 화면 미리보기 (시트) — 발송될 그대로                                  */
/* ------------------------------------------------------------------ */

/**
 * 발송 전 대표가 보는 «최종 발송 형식» 미리보기.
 * 표 · 사진 · 서명란이 PDF 와 같은 순서로 나옵니다.
 */
export function reportDocPreviewHtml(model, { photos = [], signed = false } = {}) {
  const statusOf = (key) => STATUS_LABEL[key] || STATUS_LABEL.none;
  const infoRow = (label, value) => `<tr><th>${escText(label)}</th><td>${escText(value || '-')}</td></tr>`;
  return `
    <article class="sheet doc report-doc rdoc" data-report-doc>
      <header class="doc__head report-doc__head">
        <div>
          <h1>정기청소 현장 보고서</h1>
          <p class="doc__sub">${escText(model.reportNo)} · 코리아 에코크린</p>
        </div>
      </header>

      <section class="report-doc__block">
        <h3>현장정보</h3>
        <table class="doc-table doc-table--kv report-doc__meta">
          ${infoRow('업장명', model.siteName ? `${model.siteName}${model.category ? ` (${model.category})` : ''}` : '')}
          ${infoRow('업장 코드', model.siteCode)}
          ${infoRow('계약번호', model.contractNo || '계약서 미연결')}
          ${infoRow('작업일', `${model.date}${model.weekday ? ` (${model.weekday})` : ''}`)}
          ${infoRow('작업 시간', [model.startAt || '시작 미기록', model.endAt || '종료 미기록'].join(' ~ ') + (model.duration ? ` · ${model.duration}` : ''))}
          ${infoRow('담당', `${model.leader || '-'} ${model.leaderRole || ''}`.trim())}
          ${model.address ? infoRow('주소', model.address) : ''}
        </table>
      </section>

      <section class="report-doc__block" data-report-process>
        <h3>오늘의 청소공정 ${model.weekday ? `<span>${escText(model.weekday)}요일</span>` : ''}</h3>
        ${
          model.hasSchedule
            ? `<p class="report-doc__sub">예정 공정 ${model.total}개 · 완료 ${model.counts.done} · 진행 ${model.counts.progress} · 미실시 ${model.counts.none}</p>
               <table class="doc-table rdoc-schedule">
                 <thead><tr><th>구역</th><th>공정 항목</th><th>결과</th><th>메모</th></tr></thead>
                 <tbody>
                   ${model.rows
                     .map((row) => {
                       const st = statusOf(row.status);
                       return `<tr data-item-status="${escText(row.status)}">
                         <td>${escText(row.area || '-')}</td>
                         <td>${escText(row.label)}${row.photoCount ? ` <span class="rdoc-photo-tag">사진 ${row.photoCount}</span>` : ''}</td>
                         <td><strong style="color:${st.color}">${st.mark} ${st.text}</strong></td>
                         <td>${escText(row.memo || '')}</td>
                       </tr>`;
                     })
                     .join('')}
                 </tbody>
               </table>`
            : `<p class="report-doc__warn" data-no-schedule>⚠ 이 업장은 견적서·매뉴얼에 등록된 예정 공정 데이터가 없습니다. 아래 사진과 메모로만 보고합니다.</p>`
        }
      </section>

      <section class="report-doc__block" data-report-photo-collage>
        <h3>현장 사진 <span>${photos.length}장</span></h3>
        ${
          photos.length
            ? `<div class="rdoc-collage">
                 ${photos
                   .slice(0, 9)
                   .map(
                     (photo) => `<figure>
                       <img src="${escText(photo.src || '')}" alt="${escText(photo.caption || '현장 사진')}" loading="lazy" decoding="async">
                       <figcaption>${escText(photo.caption || '')}</figcaption>
                     </figure>`,
                   )
                   .join('')}
               </div>
               ${photos.length > 9 ? `<p class="report-doc__sub">사진 ${photos.length}장 중 앞 9장을 실었습니다. 나머지는 고객사 방에서 볼 수 있습니다.</p>` : ''}`
            : '<p class="report-doc__sub">등록된 사진이 없습니다.</p>'
        }
      </section>

      ${model.issueNote || model.note
        ? `<section class="report-doc__block">
             <h3>특이사항 · 전달메모</h3>
             ${model.issueNote ? `<p class="preserve"><strong>특이사항</strong> ${escText(model.issueNote)}</p>` : ''}
             ${model.note ? `<p class="preserve"><strong>전달메모</strong> ${escText(model.note)}</p>` : ''}
           </section>`
        : ''}

      <section class="report-doc__block rdoc-sign" data-report-signoff>
        <h3>확인 서명</h3>
        <div class="rdoc-sign__grid">
          <div class="rdoc-sign__box" data-sign-ceo>
            <span class="rdoc-sign__role">대표</span>
            <strong>${escText(model.ceoName)}</strong>
            ${model.ceoSignature
              ? `<img class="rdoc-sign__img" src="${escText(model.ceoSignature)}" alt="대표 서명">`
              : '<span class="rdoc-sign__empty">(서명)</span>'}
            ${model.ceoAt ? `<small>${escText(localStamp(model.ceoAt))}</small>` : ''}
          </div>
          <div class="rdoc-sign__box" data-sign-manager>
            <span class="rdoc-sign__role">본부장</span>
            <strong>${escText(model.managerName)}</strong>
            ${model.managerSignature
              ? `<img class="rdoc-sign__img" src="${escText(model.managerSignature)}" alt="본부장 서명">`
              : '<span class="rdoc-sign__empty">(서명)</span>'}
            ${model.managerAt ? `<small>${escText(localStamp(model.managerAt))}</small>` : ''}
          </div>
        </div>
        <p class="report-doc__sub">${signed ? '서명이 반영된 최종 발송본입니다.' : '대표 서명을 하면 이 서명란이 채워진 PDF 로 업체에 발송됩니다.'}</p>
      </section>

      <footer class="doc__foot report-doc__foot">
        <p>코리아 에코크린 · 대표 ${escText(model.ceoName)} · 0507-1317-8369 · koreaecoclean@naver.com</p>
        <p>${escText(String(model.issuedAt).slice(0, 10))} 발행 · ${escText(model.reportNo)}</p>
      </footer>
    </article>`;
}

/* ------------------------------------------------------------------ */
/* 그림판 그리기 도구                                                   */
/* ------------------------------------------------------------------ */

function canvasOf(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function setFont(ctx, size, weight = '400') {
  ctx.font = `${weight} ${size}px ${FONT_STACK}`;
}

/** 글자를 폭에 맞춰 줄바꿈합니다(한글은 글자 단위, 영문은 단어 단위). */
export function wrapText(ctx, text, maxWidth) {
  const value = String(text === undefined || text === null ? '' : text).replace(/\s+/g, ' ').trim();
  if (!value) return [];
  const lines = [];
  let line = '';
  for (const char of value) {
    const next = line + char;
    if (ctx.measureText(next).width > maxWidth && line) {
      lines.push(line);
      line = char === ' ' ? '' : char;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawLines(ctx, lines, x, y, { size = 22, weight = '400', color = INK, lineHeight = 1.45 } = {}) {
  ctx.fillStyle = color;
  setFont(ctx, size, weight);
  let cursor = y;
  lines.forEach((line) => {
    ctx.fillText(line, x, cursor);
    cursor += Math.round(size * lineHeight);
  });
  return cursor;
}

function drawRoundRect(ctx, x, y, width, height, radius, { fill = '', stroke = '', lineWidth = 1 } = {}) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

function loadImage(src) {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

/** 사진을 칸에 꽉 차게(가운데 자르기) 그립니다. */
function drawCover(ctx, image, x, y, width, height) {
  const ratio = Math.max(width / image.width, height / image.height);
  const drawW = image.width * ratio;
  const drawH = image.height * ratio;
  ctx.drawImage(image, x - (drawW - width) / 2, y - (drawH - height) / 2, drawW, drawH);
}

/* ------------------------------------------------------------------ */
/* 사진 콜라주 — 여러 장을 한 장의 그림으로                              */
/* ------------------------------------------------------------------ */

const COLLAGE = { cols: 3, rows: 3, cellW: 360, cellH: 270, gap: 14, caption: 34, pad: 12 };

/** 콜라주 한 장에 담을 사진 최대 수(3 × 3). */
export const COLLAGE_MAX = COLLAGE.cols * COLLAGE.rows;

/**
 * 사진 여러 장을 3열 격자 한 장으로 합칩니다.
 *  caption 은 사진마다 «업체명 · 작업일 · 공정명» 순서로 적습니다.
 */
export async function composeCollage(photos, { title = '', subtitle = '' } = {}) {
  const list = (Array.isArray(photos) ? photos : []).slice(0, COLLAGE_MAX);
  const { cols, rows, cellW, cellH, gap, caption, pad } = COLLAGE;
  const headH = title || subtitle ? 62 : 0;
  const width = pad * 2 + cols * cellW + (cols - 1) * gap;
  const height = headH + pad * 2 + rows * (cellH + caption) + (rows - 1) * gap;
  const canvas = canvasOf(width, height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  if (headH) {
    ctx.fillStyle = INK;
    setFont(ctx, 26, '700');
    ctx.fillText(title || '', pad, 38);
    if (subtitle) {
      ctx.fillStyle = MUTED;
      setFont(ctx, 19, '400');
      ctx.fillText(subtitle, pad, 64);
    }
  }

  for (let index = 0; index < list.length; index += 1) {
    const photo = list[index];
    const col = index % cols;
    const row = Math.floor(index / cols);
    const x = pad + col * (cellW + gap);
    const y = headH + pad + row * (cellH + caption + gap);
    const image = await loadImage(photo.src);
    ctx.save();
    drawRoundRect(ctx, x, y, cellW, cellH, 10, { fill: '#f2f5f3', stroke: LINE });
    ctx.beginPath();
    ctx.rect(x, y, cellW, cellH);
    ctx.clip();
    if (image) drawCover(ctx, image, x, y, cellW, cellH);
    else {
      ctx.fillStyle = MUTED;
      setFont(ctx, 18, '400');
      ctx.fillText('사진을 불러오지 못했습니다', x + 16, y + cellH / 2);
    }
    ctx.restore();
    drawRoundRect(ctx, x, y, cellW, cellH, 10, { stroke: LINE });
    // 캡션 — 업체명 · 작업일 · 공정명
    const captionText = String(photo.caption || '').trim();
    if (captionText) {
      ctx.fillStyle = INK;
      setFont(ctx, 17, '400');
      const lines = wrapText(ctx, captionText, cellW - 8).slice(0, 2);
      lines.forEach((line, lineIndex) => {
        ctx.fillText(line, x + 2, y + cellH + 22 + lineIndex * 17);
      });
    }
  }
  return canvas;
}

/* ------------------------------------------------------------------ */
/* PDF 쓰기 — JPEG 페이지만 담는 표준 PDF 1.4                            */
/* ------------------------------------------------------------------ */

function toBytes(input) {
  if (input instanceof Uint8Array) return input;
  return new TextEncoder().encode(String(input));
}

/**
 * JPEG 페이지들을 하나의 PDF 로 묶습니다.
 *  pages: [{ jpeg: Uint8Array, width: number, height: number }]
 */
export function buildPdfFromJpegPages(pages, { title = 'report' } = {}) {
  const list = Array.isArray(pages) ? pages : [];
  if (!list.length) throw new Error('PDF로 만들 페이지가 없습니다.');
  const chunks = [];
  let length = 0;
  const push = (data) => {
    const bytes = toBytes(data);
    chunks.push(bytes);
    length += bytes.length;
  };
  const offsets = [];
  const obj = (number, body) => {
    offsets[number] = length;
    push(`${number} 0 obj\n`);
    if (typeof body === 'string') push(body);
    else body.forEach(push);
    push('\nendobj\n');
  };

  const pageCount = list.length;
  const pagesObj = 2;
  const firstPage = 3;
  const totalObjects = 2 + pageCount * 3;
  const pdfTitle = String(title || 'report').replace(/[()\\]/g, ' ');

  push('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n');
  obj(1, `<</Type/Catalog/Pages ${pagesObj} 0 R>>`);
  obj(pagesObj, `<</Type/Pages/Count ${pageCount}/Kids[${list
    .map((_, index) => `${firstPage + index * 3} 0 R`)
    .join(' ')}]>>`);

  const pageWidth = 595.28;
  const pageHeight = 841.89;
  list.forEach((page, index) => {
    const pageObj = firstPage + index * 3;
    const contentObj = pageObj + 1;
    const imageObj = pageObj + 2;
    obj(
      pageObj,
      `<</Type/Page/Parent ${pagesObj} 0 R/MediaBox[0 0 ${pageWidth} ${pageHeight}]/Resources<</XObject<</Im0 ${imageObj} 0 R>>>>/Contents ${contentObj} 0 R>>`,
    );
    const content = `q ${pageWidth} 0 0 ${pageHeight} 0 0 cm /Im0 Do Q`;
    obj(contentObj, [`<</Length ${content.length}>>\nstream\n`, content, '\nendstream']);
    obj(imageObj, [
      `<</Type/XObject/Subtype/Image/Width ${page.width}/Height ${page.height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${page.jpeg.length}>>\nstream\n`,
      page.jpeg,
      '\nendstream',
    ]);
  });

  const xrefOffset = length;
  const lines = [`xref\n0 ${totalObjects + 1}\n`, '0000000000 65535 f \n'];
  for (let number = 1; number <= totalObjects; number += 1) {
    lines.push(`${String(offsets[number] || 0).padStart(10, '0')} 00000 n \n`);
  }
  push(lines.join(''));
  push(
    `trailer\n<</Size ${totalObjects + 1}/Root 1 0 R/Info<</Title(${pdfTitle})/Producer(KOREA ECO CLEAN app)>>>>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  );

  const blob = new Blob(chunks, { type: 'application/pdf' });
  return { blob, pageCount, bytes: length };
}

/* ------------------------------------------------------------------ */
/* A4 페이지 그리기                                                     */
/* ------------------------------------------------------------------ */

function newPage() {
  const canvas = canvasOf(REPORT_PAGE.width, REPORT_PAGE.height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, REPORT_PAGE.width, REPORT_PAGE.height);
  ctx.textBaseline = 'alphabetic';
  return { canvas, ctx, y: 0 };
}

function drawPageHeader(ctx, model, { continued = false } = {}) {
  const { width, margin } = REPORT_PAGE;
  ctx.fillStyle = GREEN;
  ctx.fillRect(0, 0, width, 12);
  ctx.fillStyle = INK;
  setFont(ctx, 30, '700');
  ctx.fillText(continued ? '정기청소 현장 보고서 (계속)' : '정기청소 현장 보고서', margin, 92);
  ctx.fillStyle = MUTED;
  setFont(ctx, 19, '400');
  ctx.fillText(`코리아 에코크린 · ${model.reportNo}`, margin, 122);
  ctx.fillStyle = INK;
  setFont(ctx, 21, '700');
  const siteText = `${model.siteName}${model.date ? ` · ${model.date}${model.weekday ? `(${model.weekday})` : ''}` : ''}`;
  const right = wrapText(ctx, siteText, 470)[0] || '';
  ctx.textAlign = 'right';
  ctx.fillText(right, width - margin, 100);
  ctx.textAlign = 'left';
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(margin, 140);
  ctx.lineTo(width - margin, 140);
  ctx.stroke();
  return 178;
}

function drawSectionTitle(ctx, y, title, note = '') {
  const { margin } = REPORT_PAGE;
  ctx.fillStyle = GREEN;
  setFont(ctx, 23, '700');
  ctx.fillText(title, margin, y);
  if (note) {
    ctx.fillStyle = MUTED;
    setFont(ctx, 18, '400');
    const titleWidth = (setFont(ctx, 23, '700'), ctx.measureText(title).width);
    ctx.fillText(note, margin + titleWidth + 12, y);
  }
  return y + 30;
}

function drawInfoTable(ctx, y, model) {
  const { margin, width } = REPORT_PAGE;
  const colW = (width - margin * 2) / 2;
  const rows = [
    ['업장명', `${model.siteName}${model.category ? ` (${model.category})` : ''}`],
    ['업장 코드', model.siteCode || '-'],
    ['계약번호', model.contractNo || '계약서 미연결'],
    ['작업일', `${model.date}${model.weekday ? ` (${model.weekday})` : ''}`],
    ['작업 시간', `${model.startAt || '시작 미기록'} ~ ${model.endAt || '종료 미기록'}${model.duration ? ` · ${model.duration}` : ''}`],
    ['담당', `${model.leader || '-'} ${model.leaderRole || ''}`.trim()],
  ];
  if (model.address) rows.push(['주소', model.address]);
  setFont(ctx, 19, '400');
  let cursor = y;
  for (let index = 0; index < rows.length; index += 2) {
    const pair = [rows[index], rows[index + 1]].filter(Boolean);
    const linesPerCell = pair.map(([, value]) => wrapText(ctx, value, colW - 150));
    const rowH = Math.max(46, ...linesPerCell.map((lines) => lines.length * 27 + 20));
    pair.forEach(([label, value], cellIndex) => {
      const x = margin + cellIndex * colW;
      ctx.fillStyle = GREEN_SOFT;
      ctx.fillRect(x, cursor, 132, rowH);
      ctx.fillStyle = MUTED;
      setFont(ctx, 18, '700');
      ctx.fillText(label, x + 14, cursor + 30);
      ctx.fillStyle = INK;
      setFont(ctx, 19, '400');
      drawLines(ctx, linesPerCell[cellIndex], x + 146, cursor + 30, { size: 19, lineHeight: 1.4 });
      ctx.strokeStyle = LINE;
      ctx.lineWidth = 1;
      ctx.strokeRect(x, cursor, colW, rowH);
    });
    cursor += rowH;
  }
  return cursor + 26;
}

const COL = { area: 150, item: 470, status: 100, memo: 236 };

function drawScheduleTable(ctx, y, model, pageHeight) {
  const { margin, width } = REPORT_PAGE;
  const tableWidth = width - margin * 2;
  let cursor = y;
  const drawHead = () => {
    ctx.fillStyle = '#e8efe9';
    ctx.fillRect(margin, cursor, tableWidth, 42);
    ctx.fillStyle = INK;
    setFont(ctx, 18, '700');
    ctx.fillText('구역', margin + 12, cursor + 27);
    ctx.fillText('공정 항목', margin + COL.area + 12, cursor + 27);
    ctx.fillText('결과', margin + COL.area + COL.item + 10, cursor + 27);
    ctx.fillText('메모', margin + COL.area + COL.item + COL.status + 10, cursor + 27);
    cursor += 42;
  };
  drawHead();
  let pageFull = false;
  for (const row of model.rows) {
    setFont(ctx, 18, '400');
    const itemLines = wrapText(ctx, row.label, COL.item - 24);
    const memoLines = wrapText(ctx, row.memo, COL.memo - 20);
    const rowH = Math.max(46, Math.max(itemLines.length, memoLines.length, 1) * 26 + 18);
    if (cursor + rowH > pageHeight) {
      pageFull = true;
      break;
    }
    const x = margin;
    if (row.status === 'done') {
      ctx.fillStyle = '#f7fbf8';
      ctx.fillRect(x, cursor, tableWidth, rowH);
    }
    ctx.fillStyle = INK;
    setFont(ctx, 17, '400');
    drawLines(ctx, wrapText(ctx, row.area || '-', COL.area - 20).slice(0, 2), x + 12, cursor + 28, { size: 17, lineHeight: 1.35 });
    setFont(ctx, 18, '400');
    drawLines(ctx, itemLines, x + COL.area + 12, cursor + 28, { size: 18, lineHeight: 1.4 });
    const status = STATUS_LABEL[row.status] || STATUS_LABEL.none;
    ctx.fillStyle = status.color;
    setFont(ctx, 18, '700');
    ctx.fillText(`${status.mark} ${status.text}`, x + COL.area + COL.item + 10, cursor + 28);
    ctx.fillStyle = MUTED;
    setFont(ctx, 16, '400');
    drawLines(ctx, memoLines, x + COL.area + COL.item + COL.status + 10, cursor + 27, { size: 16, color: MUTED, lineHeight: 1.35 });
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, cursor + rowH);
    ctx.lineTo(x + tableWidth, cursor + rowH);
    ctx.stroke();
    cursor += rowH;
  }
  // 세로 구분선
  ctx.strokeStyle = LINE;
  [0, COL.area, COL.area + COL.item, COL.area + COL.item + COL.status, tableWidth].forEach((offset) => {
    ctx.beginPath();
    ctx.moveTo(margin + offset, y);
    ctx.lineTo(margin + offset, cursor);
    ctx.stroke();
  });
  ctx.beginPath();
  ctx.moveTo(margin, y);
  ctx.lineTo(margin + tableWidth, y);
  ctx.stroke();
  return { y: cursor + 24, pageFull };
}

function drawSummaryChips(ctx, y, model) {
  const { margin } = REPORT_PAGE;
  const items = [
    ['완료', model.counts.done, GREEN],
    ['진행', model.counts.progress, AMBER],
    ['미실시', model.counts.none, MUTED],
  ];
  let x = margin;
  items.forEach(([label, value, color]) => {
    const text = `${label} ${value}`;
    setFont(ctx, 18, '700');
    const w = ctx.measureText(text).width + 34;
    drawRoundRect(ctx, x, y, w, 38, 19, { fill: '#f3f7f4', stroke: LINE });
    ctx.fillStyle = color;
    ctx.fillText(text, x + 17, y + 26);
    x += w + 10;
  });
  return y + 58;
}

function drawSignoff(ctx, y, model) {
  const { margin, width } = REPORT_PAGE;
  const boxW = (width - margin * 2 - 24) / 2;
  const boxH = 168;
  const drawBox = async (x, { role, name, signature, at }) => {
    drawRoundRect(ctx, x, y, boxW, boxH, 12, { fill: '#ffffff', stroke: LINE, lineWidth: 1.5 });
    ctx.fillStyle = MUTED;
    setFont(ctx, 18, '400');
    ctx.fillText(role, x + 18, y + 32);
    ctx.fillStyle = INK;
    setFont(ctx, 22, '700');
    ctx.fillText(name || '', x + 18, y + 64);
    if (signature) {
      const image = await loadImage(signature);
      if (image) {
        const maxW = boxW - 60;
        const maxH = 66;
        const ratio = Math.min(maxW / image.width, maxH / image.height);
        ctx.drawImage(image, x + 30, y + 80, image.width * ratio, image.height * ratio);
      }
    } else {
      ctx.fillStyle = MUTED;
      setFont(ctx, 18, '400');
      ctx.fillText('(서명)', x + 30, y + 122);
    }
    ctx.strokeStyle = '#9fb3a6';
    ctx.beginPath();
    ctx.moveTo(x + 24, y + 148);
    ctx.lineTo(x + boxW - 24, y + 148);
    ctx.stroke();
    if (at) {
      ctx.fillStyle = MUTED;
      setFont(ctx, 15, '400');
      ctx.textAlign = 'right';
      ctx.fillText(String(at).slice(0, 16).replace('T', ' '), x + boxW - 18, y + 44);
      ctx.textAlign = 'left';
    }
  };
  const jobs = [
    { role: '대표', name: model.ceoName, signature: model.ceoSignature, at: model.ceoAt },
    { role: '본부장', name: model.managerName, signature: model.managerSignature, at: model.managerAt },
  ];
  return (async () => {
    await drawBox(margin, jobs[0]);
    await drawBox(margin + boxW + 24, jobs[1]);
    return y + boxH + 40;
  })();
}

function drawFooter(ctx, pageIndex, pageTotal, model) {
  const { width, height, margin } = REPORT_PAGE;
  ctx.strokeStyle = LINE;
  ctx.beginPath();
  ctx.moveTo(margin, height - 80);
  ctx.lineTo(width - margin, height - 80);
  ctx.stroke();
  ctx.fillStyle = MUTED;
  setFont(ctx, 15, '400');
  ctx.fillText(`코리아 에코크린 · 대표 ${model.ceoName} · 0507-1317-8369 · koreaecoclean@naver.com`, margin, height - 52);
  ctx.textAlign = 'right';
  ctx.fillText(`${pageIndex} / ${pageTotal}`, width - margin, height - 52);
  ctx.textAlign = 'left';
}

/* ------------------------------------------------------------------ */
/* PDF 만들기                                                           */
/* ------------------------------------------------------------------ */

function canvasToJpeg(canvas) {
  return new Promise((resolve, reject) => {
    if (canvas.toBlob) {
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error('페이지를 그림으로 만들지 못했습니다.'));
            return;
          }
          blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer))).catch(reject);
        },
        'image/jpeg',
        0.9,
      );
      return;
    }
    try {
      const data = canvas.toDataURL('image/jpeg', 0.9);
      const base64 = data.split(',')[1] || '';
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
      resolve(bytes);
    } catch (error) {
      reject(error);
    }
  });
}

/**
 * 보고서 PDF — { blob, fileName, pageCount, photoPages }
 *  photos: [{ src, caption }] — 이미 축소/썸네일 주소로 넘깁니다.
 */
export async function buildReportPdf(report, site, { photos = [], contractNo = '', ceoName = '채종병', managerName = '박희승' } = {}) {
  const model = reportDocModel(report, site, { contractNo, ceoName, managerName });
  const pageHeight = REPORT_PAGE.height - 120;
  const pages = [];

  let page = newPage();
  page.y = drawPageHeader(page.ctx, model);
  page.y = drawInfoTable(page.ctx, page.y, model);
  page.y = drawSectionTitle(page.ctx, page.y, '오늘의 청소공정', model.weekday ? `${model.weekday}요일 예정 공정` : '');
  if (!model.hasSchedule) {
    page.ctx.fillStyle = AMBER;
    setFont(page.ctx, 18, '400');
    drawLines(
      page.ctx,
      wrapText(page.ctx, '이 업장은 견적서·매뉴얼에 등록된 예정 공정 데이터가 없습니다. 아래 사진과 메모로만 보고합니다.', REPORT_PAGE.width - REPORT_PAGE.margin * 2),
      REPORT_PAGE.margin,
      page.y + 22,
      { size: 18, color: AMBER, lineHeight: 1.4 },
    );
    page.y += 70;
  } else {
    page.y = drawSummaryChips(page.ctx, page.y, model);
    const table = drawScheduleTable(page.ctx, page.y, model, pageHeight);
    page.y = table.y;
  }

  if (model.issueNote || model.note) {
    if (page.y > pageHeight - 180) {
      pages.push(page);
      page = newPage();
      page.y = drawPageHeader(page.ctx, model, { continued: true });
    }
    page.y = drawSectionTitle(page.ctx, page.y, '특이사항 · 전달메모');
    page.ctx.fillStyle = INK;
    if (model.issueNote) {
      drawLines(page.ctx, wrapText(page.ctx, `특이사항 · ${model.issueNote}`, REPORT_PAGE.width - REPORT_PAGE.margin * 2), REPORT_PAGE.margin, page.y + 20, { size: 18, lineHeight: 1.45 });
      page.y += 22 * 1.45 * wrapText(page.ctx, `특이사항 · ${model.issueNote}`, REPORT_PAGE.width - REPORT_PAGE.margin * 2).length + 12;
    }
    if (model.note) {
      drawLines(page.ctx, wrapText(page.ctx, `전달메모 · ${model.note}`, REPORT_PAGE.width - REPORT_PAGE.margin * 2), REPORT_PAGE.margin, page.y + 20, { size: 18, lineHeight: 1.45 });
      page.y += 22 * 1.45 * wrapText(page.ctx, `전달메모 · ${model.note}`, REPORT_PAGE.width - REPORT_PAGE.margin * 2).length + 12;
    }
  }

  pages.push(page);

  // 현장 사진 콜라주 — 9장씩 한 페이지
  const list = (Array.isArray(photos) ? photos : []).filter((photo) => photo && photo.src);
  let photoPages = 0;
  for (let index = 0; index < list.length; index += COLLAGE_MAX) {
    const chunk = list.slice(index, index + COLLAGE_MAX);
    const collage = await composeCollage(chunk, {
      title: '',
      subtitle: `${model.siteName} · ${model.date}${model.weekday ? `(${model.weekday})` : ''} · ${index + 1}~${index + chunk.length}/${list.length}장`,
    });
    const photoPage = newPage();
    const { ctx } = photoPage;
    photoPage.y = drawPageHeader(ctx, model, { continued: true });
    photoPage.y = drawSectionTitle(ctx, photoPage.y, '현장 사진', '여러 장을 한 장으로 모아 실었습니다');
    const maxWidth = REPORT_PAGE.width - REPORT_PAGE.margin * 2;
    const ratio = Math.min(1, maxWidth / collage.width);
    ctx.drawImage(collage, REPORT_PAGE.margin, photoPage.y, collage.width * ratio, collage.height * ratio);
    photoPage.y += collage.height * ratio + 30;
    pages.push(photoPage);
    photoPages += 1;
  }

  // 확인 서명 — 마지막 페이지에 자리가 있으면 그 아래, 없으면 새 페이지
  let signPage = pages[pages.length - 1];
  if (signPage.y > pageHeight - 250) {
    signPage = newPage();
    signPage.y = drawPageHeader(signPage.ctx, model, { continued: true });
    pages.push(signPage);
  }
  signPage.y = drawSectionTitle(signPage.ctx, signPage.y, '확인 서명');
  signPage.y = await drawSignoff(signPage.ctx, signPage.y, model);

  const total = pages.length;
  pages.forEach((item, index) => drawFooter(item.ctx, index + 1, total, model));

  const jpegPages = [];
  for (const item of pages) {
    jpegPages.push({ jpeg: await canvasToJpeg(item.canvas), width: item.canvas.width, height: item.canvas.height });
  }
  const fileName = `보고서_${model.siteName || '현장'}_${String(model.date || '').replace(/-/g, '') || 'today'}_${model.reportNo || ''}.pdf`.replace(/[\\/:*?"<>|]/g, '_');
  const built = buildPdfFromJpegPages(jpegPages, { title: `${model.siteName} ${model.reportNo}` });
  return { blob: built.blob, fileName, pageCount: built.pageCount, photoPages, model, bytes: built.bytes };
}

/** 미리보기용 사진 목록 — 썸네일(작은 그림)을 먼저 씁니다. */
export function previewPhotoList(report) {
  const groups = (report && report.photos) || {};
  const out = [];
  ['security', 'cleaning', 'issue'].forEach((key) => {
    (Array.isArray(groups[key]) ? groups[key] : []).forEach((photo) => {
      const src = photo.thumb || photo.asset || '';
      if (!src) return;
      out.push({
        src,
        caption: [report.siteName, report.date, photo.caption || (key === 'security' ? '시건장치' : key === 'cleaning' ? '맞춤청소' : '특이사항')]
          .filter(Boolean)
          .join(' · '),
      });
    });
  });
  return out;
}
