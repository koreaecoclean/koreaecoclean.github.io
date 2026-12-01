/**
 * views/drive-panel.js — 구글 드라이브 업로드 화면 조각 (v2.16.7 · 최고관리자 전용)
 *
 *  admin.js 가 상태(state.drive)를 들고 있고, 이 파일은 HTML 만 만듭니다.
 *  · driveUploadPanelTemplate — 현장·일정·보고 맨 위의 [📤 오늘자 사진 구글 드라이브 업로드]
 *    (+ 그 아래 [📁 수동 대용량 사진 선택 업로드], v2.16.6 · v2.16.7 업장 없이 바로 업로드)
 *  · manualUploadPanelTemplate — 수동 업로드 영역 (업장·직접 폴더명·날짜·파일 여러 장)
 *  · driveSettingsPanelTemplate — 코드·용품·설정 안의 Apps Script URL · 3단계 안내 · Code.gs 복사
 */

import { esc } from '../ui.js';
import {
  DRIVE_FOLDER_ROOT,
  DRIVE_PHOTO_GROUPS,
  DRIVE_SETUP_STEPS,
  DRIVE_TARGET_ACCOUNT,
  MANUAL_FALLBACK_FOLDER,
  MANUAL_FOLDER_OPTION,
  MANUAL_MAX_MB,
  appsScriptCode,
  dateLabel,
  formatBytes,
  isAppsScriptUrl,
  manualBatchSummary,
  manualResultText,
  resultText,
} from '../drive-backup.js';

function groupChips(byGroup = {}) {
  return DRIVE_PHOTO_GROUPS.map((group) => {
    const count = Number(byGroup[group.key] || 0);
    return `<span class="drive-chip${count ? '' : ' is-empty'}">${esc(group.label)} <strong>${count}</strong></span>`;
  }).join('');
}

function lastUploadLine(settings) {
  const last = (settings && settings.lastUpload) || null;
  if (!last || !last.at) {
    return '<p class="tiny muted" data-drive-last>아직 이 앱에서 올린 기록이 없습니다.</p>';
  }
  const when = String(last.at).replace('T', ' ').slice(0, 16);
  const what = last.kind === 'manual' ? '수동' : '오늘자';
  const site = last.site ? ` · ${esc(last.site)}` : '';
  return `<p class="tiny muted" data-drive-last>마지막 업로드 ${esc(when)} · ${esc(dateLabel(last.date))} · ${what}${site} · ${esc(resultText(last))}${
    Number(last.bytes || 0) ? ` · ${esc(formatBytes(last.bytes))}` : ''
  }</p>`;
}

/** 고른 파일 목록 한 줄씩 — 이름 · 용량 · 상태 · 빼기. */
export function manualFilesTemplate(rows = []) {
  return (Array.isArray(rows) ? rows : [])
    .map((row) => {
      const stateLabel = row.status === 'ready' ? '원본 그대로' : row.status === 'too-large' ? `${MANUAL_MAX_MB}MB 초과` : '사진 아님';
      return `
        <li class="drive-file${row.status === 'ready' ? '' : ' is-warn'}" data-manual-row="${Number(row.index)}">
          <span class="drive-file__name">${esc(row.fileName)}</span>
          <span class="drive-file__size">${esc(row.sizeText)}</span>
          <span class="drive-file__state">${esc(stateLabel)}</span>
          <button class="drive-file__remove" type="button" data-manual-remove="${Number(row.index)}"
                  aria-label="${esc(row.fileName)} 목록에서 빼기">✕</button>
        </li>`;
    })
    .join('');
}

/** 고른 파일 요약 문구 — `선택한 사진 3장 · 총 24.8MB`. */
export function manualSummaryText(rows = []) {
  const summary = manualBatchSummary(rows);
  if (!summary.total) return '선택한 사진 없음 — [📁 사진 선택]으로 여러 장을 한꺼번에 고르세요.';
  let text = `선택한 사진 ${summary.total}장 · 총 ${summary.bytesText}`;
  if (summary.oversized) text += ` · ${MANUAL_MAX_MB}MB 초과 ${summary.oversized}장(올리지 않음)`;
  if (summary.notImage) text += ` · 사진 아님 ${summary.notImage}장`;
  return text;
}

/** 저장될 위치 미리보기 — `코리아에코크린 현장사진 / 2026-11-29 / 업장명 (EC-1042)`.
 *  업장·폴더명이 비어 있으면 `기타 업장` 으로 보여 줍니다 (v2.16.7). */
export function manualTargetText({ date = '', folder = '' } = {}) {
  const site = String(folder || '').trim() || MANUAL_FALLBACK_FOLDER;
  return `${DRIVE_FOLDER_ROOT} / ${date || ''} / ${site}`;
}

/**
 * 수동 대용량 사진 업로드 — 오늘자 업로드 바로 아래.
 * 고른 파일은 리사이즈·압축 없이 원본 그대로(한 장 35MB 까지) 보냅니다.
 *
 * @param {object} input
 *   sites [{id,name,code}], date, settings, state{siteId,folder,date,files,overwrite,uploading,message,result}
 */
export function manualUploadPanelTemplate({ sites = [], date = '', settings = null, state = {} } = {}) {
  const m = state || {};
  const siteId = String(m.siteId || '');
  const custom = siteId === MANUAL_FOLDER_OPTION;
  const rows = (m.rows) || [];
  const summary = manualBatchSummary(rows);
  const uploading = !!m.uploading;
  const result = m.result || null;
  // v2.16.7 — 업장·폴더명 없이도 사진만 고르면 바로 업로드할 수 있습니다.
  const canStart = summary.ready > 0 && !uploading;
  const siteLabel = custom
    ? String(m.folder || '').trim()
    : (sites.find((site) => site.id === siteId) ? `${sites.find((site) => site.id === siteId).name} (${sites.find((site) => site.id === siteId).code})` : '');
  const progressText = result
    ? `수동 업로드 완료 (${Number(m.done || 0)}/${Number(m.total || 0)}장${m.bytesDone ? ` · ${formatBytes(m.bytesDone)}` : ''})`
    : uploading || (m.message && Number(m.total || 0))
      ? `수동 업로드 진행 중 (${Number(m.done || 0)}/${Number(m.total || 0)}장${m.bytesDone ? ` · ${formatBytes(m.bytesDone)}` : ''})`
      : '';
  const percent = Number(m.total || 0) ? Math.round((Number(m.done || 0) / Number(m.total || 0)) * 100) : 0;

  return `
    <section class="drive-manual" data-drive-manual>
      <div class="section-head">
        <h3>📁 수동 대용량 사진 선택 업로드</h3>
        <p>원본 그대로 · 한 장 ${MANUAL_MAX_MB}MB 까지</p>
      </div>
      <p class="tiny muted">
        휴대폰·카메라에서 고른 사진을 <strong>리사이즈·압축 없이 원본 그대로</strong> 올립니다.
        오늘자 업로드와 달리 <strong>날짜와 파일을 직접</strong> 고르며, 여러 장을 한꺼번에 올릴 수 있습니다.
        <strong>업장은 고르지 않아도 됩니다</strong> — 비워 두면 <strong>${esc(MANUAL_FALLBACK_FOLDER)}</strong> 폴더로 저장됩니다.
        한 장 ${MANUAL_MAX_MB}MB 를 넘는 파일은 줄이지 않고 <strong>올리지 않은 채 이유를 알려</strong> 줍니다.
      </p>

      <div class="drive-controls drive-controls--manual">
        <label class="drive-field" for="drive-manual-site">업장
          <select class="input input--sm" id="drive-manual-site" data-manual-site>
            <option value="" ${siteId ? '' : 'selected'}>폴더 지정 안 함 (${esc(MANUAL_FALLBACK_FOLDER)})</option>
            ${(Array.isArray(sites) ? sites : [])
              .map((site) => `<option value="${esc(site.id)}" ${site.id === siteId ? 'selected' : ''}>${esc(site.name)} (${esc(site.code)})</option>`)
              .join('')}
            <option value="${esc(MANUAL_FOLDER_OPTION)}" ${custom ? 'selected' : ''}>직접 폴더명 입력 (미등록 현장)</option>
          </select>
        </label>
        <label class="drive-field drive-field--folder" for="drive-manual-folder" data-manual-folder-row ${custom ? '' : 'hidden'}>폴더명
          <input class="input input--sm" id="drive-manual-folder" data-manual-folder value="${esc(m.folder || '')}"
                 placeholder="비워 두면 ${esc(MANUAL_FALLBACK_FOLDER)}" maxlength="80" autocomplete="off">
        </label>
        <label class="drive-date" for="drive-manual-date">날짜
          <input class="input input--sm" id="drive-manual-date" type="date" data-manual-date value="${esc(m.date || date)}" aria-label="수동 업로드 날짜">
        </label>
        <button class="btn btn--quiet btn--sm" type="button" data-manual-today>오늘로</button>
        <label class="chip chip--check drive-overwrite">
          <input type="checkbox" data-manual-overwrite ${m.overwrite ? 'checked' : ''}>
          같은 이름 덮어쓰기
        </label>
      </div>

      <p class="tiny drive-manual__target" data-manual-target>저장 위치 · ${esc(manualTargetText({ date: m.date || date, folder: siteLabel }))}</p>

      <input type="file" accept="image/*" multiple hidden id="drive-manual-files" data-manual-files>
      <div class="btn-row drive-manual__pick">
        <label class="btn btn--quiet btn--sm" for="drive-manual-files" data-manual-pick>📁 사진 선택 (여러 장)</label>
        <button class="btn btn--quiet btn--sm" type="button" data-manual-clear ${rows.length ? '' : 'disabled'}>전체 비우기</button>
        <span class="tiny muted">JPG · PNG · HEIC · RAW 등</span>
      </div>

      <p class="drive-manual__summary" data-manual-summary>${esc(manualSummaryText(rows))}</p>
      <ul class="drive-filelist" data-manual-list>${manualFilesTemplate(rows)}</ul>

      <div class="btn-row btn-row--stack">
        <button class="btn btn--primary" type="button" data-manual-upload ${canStart ? '' : 'disabled'}>
          ${uploading ? '올리는 중…' : `📁 수동 업로드 시작${summary.ready ? ` (${summary.ready}장)` : ''}`}
        </button>
      </div>

      <div class="progress-line" data-manual-progress ${progressText ? '' : 'hidden'}>
        <span data-manual-progress-text>${esc(progressText || '0/0장')}</span>
        <div class="progress-line__bar"><i data-manual-progress-bar style="width:${percent}%"></i></div>
      </div>

      <p class="drive-result" data-manual-result data-tone="${result && result.failed ? 'warn' : result ? 'ok' : ''}">
        ${result ? `${esc(manualResultText(result))}${result.failed ? '' : ' — 모두 원본 그대로 올렸습니다.'}` : esc(m.message || '')}
      </p>
      ${result ? errorsList(result.errors) : ''}
    </section>`;
}

function errorsList(errors = []) {
  const rows = (Array.isArray(errors) ? errors : []).filter((row) => row && row.message).slice(0, 4);
  if (!rows.length) return '';
  return `<ul class="drive-errors">${rows
    .map((row) => `<li>${row.fileName ? `<strong>${esc(row.fileName)}</strong> ` : ''}${esc(row.message)}</li>`)
    .join('')}</ul>`;
}

/**
 * 오늘자 사진 업로드 패널 — 현장·일정·보고 맨 위.
 * @param {object} input
 *   date, summary{total,sites,originals,byGroup}, settings, state{result,status,test,uploading,done,total,message}
 */
export function driveUploadPanelTemplate({ date = '', summary = {}, settings = null, state = {} } = {}) {
  const driveState = state || {};
  const url = (settings && settings.url) || '';
  const ready = isAppsScriptUrl(url);
  const total = Number(summary.total || 0);
  const sites = Number(summary.sites || 0);
  const result = driveState.result || null;
  const uploading = !!driveState.uploading;
  const done = Number(driveState.done || 0);
  const totalRun = Number(driveState.total || 0);
  const percent = totalRun ? Math.round((done / totalRun) * 100) : 0;
  const progress = uploading || (driveState.message && totalRun)
    ? `업로드 진행률 (${done}/${totalRun}장 완료${uploading ? '…' : ''})`
    : '';
  const testInfo = driveState.test || null;

  return `
    <section class="panel drive-panel" data-drive-panel>
      <div class="section-head">
        <h2>📤 오늘자 사진 구글 드라이브 업로드</h2>
        <p>${total ? `사진 ${total}장 · 업장 ${sites}곳` : '오늘 사진 없음'}</p>
      </div>

      <p class="tiny muted">
        ${esc(dateLabel(date))} 기준 <strong>모든 업장</strong>의 청소 사진(시건장치 · 맞춤 청소 · 특이사항 · 방문)을
        구글 드라이브 <strong>${esc(DRIVE_FOLDER_ROOT)}</strong> 폴더에 날짜 · 업장별로 저장합니다.
        ${summary.originals ? `이 중 <strong>원본 ${summary.originals}장</strong>은 원본 화질로 올립니다.` : '원본이 없는 사진은 화면용(1600px) 사진으로 올립니다.'}
      </p>

      <div class="drive-status" data-drive-status="${ready ? 'ready' : 'setup'}">
        ${
          ready
            ? `<span class="badge badge--done">연결 준비됨</span><span class="drive-status__text">${esc(DRIVE_TARGET_ACCOUNT)} → ${esc(DRIVE_FOLDER_ROOT)}</span>`
            : `<span class="badge badge--wait">설정 필요</span><span class="drive-status__text">Apps Script 웹 앱 URL 을 먼저 저장해 주세요(아래 [설정]).</span>`
        }
      </div>

      <div class="drive-controls">
        <label class="drive-date" for="drive-date">날짜
          <input class="input input--sm" id="drive-date" type="date" data-drive-date value="${esc(date)}" aria-label="올릴 날짜 (기본 오늘)">
        </label>
        <button class="btn btn--quiet btn--sm" type="button" data-drive-today>오늘로</button>
        <label class="chip chip--check drive-overwrite">
          <input type="checkbox" data-drive-overwrite ${settings && settings.overwrite ? 'checked' : ''}>
          같은 이름 덮어쓰기
        </label>
      </div>

      <div class="drive-groups">${groupChips(summary.byGroup || {})}</div>

      <div class="btn-row btn-row--stack">
        <button class="btn btn--primary" type="button" data-drive-upload ${uploading || !total ? 'disabled' : ''}>
          ${uploading ? '올리는 중…' : '📤 오늘자 사진 구글 드라이브 업로드'}
        </button>
        <div class="btn-row">
          <button class="btn btn--quiet btn--sm" type="button" data-drive-test ${uploading ? 'disabled' : ''}>연결 테스트</button>
          <button class="btn btn--quiet btn--sm" type="button" data-drive-settings-link>설정</button>
        </div>
      </div>

      ${
        total
          ? ''
          : '<p class="tiny muted" data-drive-empty>이 날짜에 올린 사진이 없습니다. 다른 날짜를 골라 보세요.</p>'
      }

      <div class="progress-line" data-drive-progress ${progress ? '' : 'hidden'}>
        <span data-drive-progress-text>${esc(progress || `0/${totalRun}장`)}</span>
        <div class="progress-line__bar"><i data-drive-progress-bar style="width:${percent}%"></i></div>
      </div>

      <p class="drive-result" data-drive-result data-tone="${result && result.failed ? 'warn' : result ? 'ok' : ''}">
        ${
          result
            ? `${esc(resultText(result))}${result.failed ? '' : ' — 모두 올렸습니다.'}${
                result.skipped ? ' (같은 이름 파일은 건너뜀)' : ''
              }`
            : esc(driveState.message || '')
        }
      </p>
      ${result ? errorsList(result.errors) : ''}
      ${testInfo && testInfo.message ? `<p class="tiny ${testInfo.ok ? 'drive-ok' : 'drive-fail'}" data-drive-test-result>${esc(testInfo.message)}</p>` : ''}
      ${lastUploadLine(settings)}

      <hr class="drive-sep">

      ${manualUploadPanelTemplate({ sites: driveState.sites || [], date, settings, state: driveState.manual || {} })}
    </section>`;
}

/** 설정 카드 — 코드·용품·설정 안. Apps Script URL 저장 · 연결 테스트 · 코드 복사 · 3단계 안내. */
export function driveSettingsPanelTemplate({ settings = null, state = {}, auto = null } = {}) {
  const driveState = state || {};
  const url = (settings && settings.url) || '';
  const code = appsScriptCode();
  const testInfo = driveState.test || null;
  const autoConfig = auto || driveState.auto || null;
  // 저장된 적이 없으면(주소만 새로 넣는 경우) 자동 백업을 켜는 쪽을 기본으로 보여 줍니다.
  const autoOn = autoConfig && autoConfig.source ? autoConfig.enabled !== false : true;

  return `
    <details class="settings drive-settings" data-drive-settings ${driveState.open ? 'open' : ''}>
      <summary>☁️ 구글 드라이브 백업 설정 (Apps Script · 대표)</summary>
      <div class="settings__body">
        <p class="hint">
          목표 계정 <strong>${esc(DRIVE_TARGET_ACCOUNT)}</strong> 의 드라이브
          <strong>${esc(DRIVE_FOLDER_ROOT)}</strong> 폴더로 사진을 보냅니다.
          주소는 <strong>대표 계정에만</strong> 저장되어(부관리자·담당팀·고객에게는 보이지 않음) 다른 기기에서도 그대로 쓰입니다.
        </p>

        <div class="field">
          <label for="drive-script-url">Apps Script 웹 앱 URL</label>
          <input class="input" id="drive-script-url" type="url" inputmode="url" autocomplete="off" spellcheck="false"
                 data-drive-url value="${esc(url)}"
                 placeholder="https://script.google.com/macros/s/…/exec">
        </div>
        <p class="tiny ${url && !isAppsScriptUrl(url) ? 'drive-fail' : 'muted'}">
          ${url && !isAppsScriptUrl(url)
            ? '주소 모양이 아닙니다. 배포 후 나온 …/exec 주소를 그대로 붙여넣어 주세요.'
            : '주소는 [배포 관리]에서 언제든 다시 볼 수 있습니다.'}
        </p>

        <label class="chip chip--check drive-auto" data-drive-auto-row>
          <input type="checkbox" data-drive-auto ${autoOn ? 'checked' : ''}>
          직원이 보고·사진을 올릴 때 자동 백업
        </label>
        <p class="tiny muted">
          자동 백업은 <strong>직원 기기에서도</strong> 돌아야 해서, 켜면 이 주소가 앱 공용 설정에도 함께 저장됩니다.
          주소를 아는 사람은 이 드라이브 폴더에 사진을 <strong>올리기만</strong> 할 수 있고, 들어 있는 사진을 읽거나 지울 수는 없습니다.
        </p>

        <div class="btn-row btn-row--stack">
          <button class="btn btn--primary btn--sm" type="button" data-drive-save>저장</button>
          <div class="btn-row">
            <button class="btn btn--quiet btn--sm" type="button" data-drive-test>연결 테스트</button>
            <button class="btn btn--quiet btn--sm" type="button" data-drive-copy>코드 복사</button>
          </div>
        </div>
        ${
          testInfo && testInfo.message
            ? `<p class="tiny ${testInfo.ok ? 'drive-ok' : 'drive-fail'}" data-drive-test-result>${esc(testInfo.message)}</p>`
            : '<p class="tiny muted" data-drive-test-result>연결 테스트를 누르면 그 계정·폴더·오늘 저장된 장수를 확인합니다.</p>'
        }
        ${lastUploadLine(settings)}

        <details class="settings drive-guide">
          <summary>3단계 설정 안내 (처음 한 번만)</summary>
          <div class="settings__body">
            <ol class="drive-steps">
              ${DRIVE_SETUP_STEPS.map(
                (step) => `
                <li>
                  <strong>${esc(step.title)}</strong>
                  <ul>${step.lines.map((line) => `<li>${esc(line)}</li>`).join('')}</ul>
                </li>`,
              ).join('')}
            </ol>
            <p class="tiny muted">복사한 코드는 <code>docs/google-drive-backup.gs</code> 와 같은 내용입니다.</p>
          </div>
        </details>

        <details class="settings drive-code">
          <summary>복사할 Code.gs 전체 보기</summary>
          <div class="settings__body">
            <textarea class="textarea drive-code__text" rows="10" readonly data-drive-code aria-label="Google Apps Script 코드">${esc(code)}</textarea>
            <p class="tiny muted">칸을 눌러 전체 선택한 뒤 복사해도 됩니다.</p>
          </div>
        </details>
      </div>
    </details>`;
}

/**
 * 자동 백업 상태 카드 (v2.22.0) — 대기 · 실패 장수, 최근 결과, 다시 올리기.
 *
 * @param {object} input auto(설정) · status(autoBackupStatus()) · log(autoBackupLog()) · done(이 기기에서 올린 사진 수)
 */
export function driveAutoStatusTemplate({ auto = null, status = {}, log = [], doneCount = 0 } = {}) {
  const config = auto || {};
  const enabled = !!config.enabled;
  const rows = Array.isArray(log) ? log : [];
  const pending = Number(status.pending || 0);
  const failed = Number(status.failed || 0);
  return `
    <section class="panel drive-auto-card" data-drive-auto-card data-drive-auto-state="${enabled ? 'on' : 'off'}">
      <div class="section-head">
        <h2>🔄 자동 백업</h2>
        <p>${enabled ? '켜짐 · 보고하면 뒤에서 올립니다' : '꺼짐'}</p>
      </div>
      <div class="drive-auto-card__row">
        <span class="badge ${enabled ? 'badge--done' : 'badge--stop'}">${enabled ? '자동 백업 켜짐' : '자동 백업 꺼짐'}</span>
        <span class="tiny muted" data-drive-auto-line>${esc(
          enabled
            ? '직원이 보고를 등록하거나 대표가 고객사에 제출하면 그 사진을 뒤에서 올립니다 · 실패해도 보고는 그대로 저장됩니다.'
            : '아래 [설정]에서 주소를 저장하고 [자동 백업]을 켜면 직원이 보고할 때마다 자동으로 올라갑니다.',
        )}</span>
      </div>
      <div class="drive-auto-card__stats">
        <div><strong data-drive-auto-pending>${pending}</strong><span>대기</span></div>
        <div><strong data-drive-auto-failed>${failed}</strong><span>실패</span></div>
        <div><strong data-drive-auto-done>${Number(doneCount || 0)}</strong><span>이 기기에서 올린 사진</span></div>
      </div>
      <div class="btn-row btn-row--stack">
        <button class="btn btn--quiet btn--sm" type="button" data-drive-auto-retry ${enabled ? '' : 'disabled'}>실패한 사진 다시 올리기</button>
        <button class="btn btn--quiet btn--sm" type="button" data-drive-auto-clear ${pending ? '' : 'disabled'}>대기 목록 비우기</button>
      </div>
      ${
        rows.length
          ? `<ul class="drive-auto-log" data-drive-auto-log>${rows
              .slice(0, 6)
              .map(
                (row) => `<li>
                  <span>${esc(String(row.at || '').replace('T', ' ').slice(5, 16))}</span>
                  <strong>${esc(resultText(row))}</strong>
                  <span class="tiny muted">${esc(row.kind === 'approve' ? '고객사 제출' : row.kind === 'retry' ? '다시 올리기' : '보고 등록')}${row.by ? ` · ${esc(row.by)}` : ''}${row.sites ? ` · ${esc(row.sites)}` : ''}</span>
                </li>`,
              )
              .join('')}</ul>`
          : '<p class="tiny muted" data-drive-auto-log>아직 자동 백업 기록이 없습니다.</p>'
      }
      <p class="tiny muted">
        같은 사진(같은 파일명 · 같은 사진 자리 · 같은 등록 시각)은 다시 올리지 않고,
        <strong>같은 이름의 다른 사진</strong>이면 드라이브의 기존 파일을 <strong>덮어씁니다</strong>.
      </p>
    </section>`;
}
