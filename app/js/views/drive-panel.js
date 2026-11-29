/**
 * views/drive-panel.js — '오늘자 사진 구글 드라이브 업로드' 화면 조각 (v2.16.5 · 최고관리자 전용)
 *
 *  admin.js 가 상태(state.drive)를 들고 있고, 이 파일은 HTML 만 만듭니다.
 *  · driveUploadPanelTemplate — 현장·일정·보고 맨 위의 [📤 오늘자 사진 구글 드라이브 업로드]
 *  · driveSettingsPanelTemplate — 코드·용품·설정 안의 Apps Script URL · 3단계 안내 · Code.gs 복사
 */

import { esc } from '../ui.js';
import {
  DRIVE_FOLDER_ROOT,
  DRIVE_PHOTO_GROUPS,
  DRIVE_SETUP_STEPS,
  DRIVE_TARGET_ACCOUNT,
  appsScriptCode,
  dateLabel,
  isAppsScriptUrl,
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
  return `<p class="tiny muted" data-drive-last>마지막 업로드 ${esc(when)} · ${esc(dateLabel(last.date))} · ${esc(resultText(last))}</p>`;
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
    </section>`;
}

/** 설정 카드 — 코드·용품·설정 안. Apps Script URL 저장 · 연결 테스트 · 코드 복사 · 3단계 안내. */
export function driveSettingsPanelTemplate({ settings = null, state = {} } = {}) {
  const driveState = state || {};
  const url = (settings && settings.url) || '';
  const code = appsScriptCode();
  const testInfo = driveState.test || null;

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
