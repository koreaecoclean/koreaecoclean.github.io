/**
 * views/admin-devices.js — 3번(대표 전용) 기기 잠금 관리 카드 (v2.29.0)
 *
 *  · 지금 이 기기 / 등록된 폰·PC 목록 — 별칭 수정 · 해제
 *  · 새 폰·PC — 1회용 기기 등록 코드(6자리 · 10분) 발급
 *  · 로그인을 시도한 미등록 기기 — [승인] · [거절]
 *
 * 실제 저장은 device-lock.js 가 서버 meta 'trustedDevices' 한 줄에 합니다.
 */

import { esc, fmtDateTimeLong, toast, confirmDialog, copyText } from '../ui.js';
import { logout } from '../auth.js';
import {
  DEVICE_CODE_MINUTES,
  approvePendingDevice,
  currentDeviceId,
  describeDevice,
  deviceLabel,
  issueDeviceCode,
  loadTrustedDevices,
  minutesLeft,
  rejectPendingDevice,
  removeTrustedDevice,
  renameDevice,
} from '../device-lock.js';

function stamp(value) {
  if (!value) return '';
  try {
    return fmtDateTimeLong(value) || String(value).slice(0, 16).replace('T', ' ');
  } catch (error) {
    return String(value).slice(0, 16).replace('T', ' ');
  }
}

function dateOnly(value) {
  const text = String(value || '').slice(0, 10);
  return text ? text.replace(/-/g, '.') : '';
}

/** 화면이 그리기 전에 읽는 값 — 서버 우선, 없으면 기기 사본. */
export async function loadDevicePanelState() {
  const list = await loadTrustedDevices({ refresh: true }).catch(() => null);
  return {
    list: list || { devices: [], pending: [], codes: [] },
    currentId: currentDeviceId(),
    info: describeDevice(),
  };
}

export function devicePanelTemplate({ list, currentId, info, state = {} }) {
  const devices = Array.isArray(list.devices) ? list.devices : [];
  const pending = Array.isArray(list.pending) ? list.pending : [];
  const issued = state.deviceCode || null;
  const left = issued ? minutesLeft(issued.expiresAt) : 0;
  const mine = devices.find((row) => row.id === currentId) || null;

  return `
    <section class="panel device-panel" id="kec-devices" data-device-panel>
      <div class="section-head">
        <div>
          <h2>기기 잠금 — 등록된 폰 · PC</h2>
          <p>아이디 · 비밀번호가 맞아도 <strong>등록된 기기</strong>에서만 3번에 들어옵니다</p>
        </div>
        <span class="badge ${devices.length ? 'badge--done' : 'badge--wait'}">${devices.length}대 등록</span>
      </div>
      <div class="device-refresh-row">
        <button class="btn btn--quiet btn--sm" type="button" data-device-refresh>↻ 대기 기기 새로고침</button>
      </div>

      <div class="device-current">
        <span class="device-current__badge">지금 이 기기</span>
        <strong>${esc(mine ? deviceLabel(mine) : info.name)}</strong>
        <span class="tiny muted">${mine ? '등록됨' : '아직 등록되지 않음'} · ${esc(info.os)} · ${esc(info.browser)}</span>
      </div>

      <div class="device-issue">
        <div class="device-issue__head">
          <strong>새 폰 · PC 추가 — 1회용 등록 코드</strong>
          <span class="tiny muted">${DEVICE_CODE_MINUTES}분 안에 한 번만 쓸 수 있습니다</span>
        </div>
        ${
          issued && left > 0
            ? `<div class="device-code">
                 <strong data-device-code-value>${esc(issued.code)}</strong>
                 <span>${left}분 남음 · 새 기기 로그인 화면의 [기기 등록 코드]에 입력</span>
                 <div class="btn-row">
                   <button class="btn btn--quiet btn--sm" type="button" data-device-code-copy="${esc(issued.code)}">코드 복사</button>
                   <button class="btn btn--quiet btn--sm" type="button" data-device-issue>새 코드 다시 발급</button>
                 </div>
               </div>`
            : `<button class="btn btn--edit btn--sm" type="button" data-device-issue>1회용 기기 등록 코드 발급</button>`
        }
      </div>

      ${
        pending.length
          ? `<div class="device-pending">
               <h3>승인 대기 ${pending.length}대 <span class="tiny muted">— 아이디 · 비밀번호로 접속을 시도한 기기</span></h3>
               <ul>
                 ${pending
                   .map(
                     (row) => `<li data-device-pending="${esc(row.id)}">
                       <div class="device-pending__who">
                         <strong>${esc(row.name)}</strong>
                         <span class="tiny muted">${esc(stamp(row.requestedAt))} · 시도 ${fmtTimes(row.attempts)}회</span>
                       </div>
                       <div class="btn-row">
                         <button class="btn btn--primary btn--sm" type="button" data-device-approve="${esc(row.id)}">승인</button>
                         <button class="btn btn--quiet btn--sm" type="button" data-device-reject="${esc(row.id)}">거절</button>
                       </div>
                     </li>`,
                   )
                   .join('')}
               </ul>
             </div>`
          : ''
      }

      <h3 class="device-list__title">등록된 기기 ${devices.length}대</h3>
      <ul class="device-list">
        ${
          devices
            .map(
              (row) => `<li class="device-row${row.id === currentId ? ' is-current' : ''}" data-device-row="${esc(row.id)}">
                <div class="device-row__head">
                  <strong>${esc(deviceLabel(row))}</strong>
                  ${row.id === currentId ? '<span class="device-row__now">이 기기</span>' : ''}
                </div>
                <span class="tiny muted">
                  등록 ${esc(dateOnly(row.addedAt))}${row.addedBy ? ` · ${esc(row.addedBy)}` : ''}
                  ${row.lastSeenAt ? ` · 마지막 접속 ${esc(dateOnly(row.lastSeenAt))}` : ''}
                </span>
                <form class="device-row__form" data-device-alias-form="${esc(row.id)}">
                  <label class="sr-only" for="alias-${esc(row.id)}">별칭</label>
                  <input class="input input--sm" id="alias-${esc(row.id)}" type="text" maxlength="20"
                         data-device-alias value="${esc(row.alias || '')}" placeholder="별칭 (예: 내 폰)">
                  <button class="btn btn--quiet btn--sm" type="submit">별칭 저장</button>
                </form>
                <button class="link-btn link-btn--danger" type="button" data-device-remove="${esc(row.id)}">이 기기 해제</button>
              </li>`,
            )
            .join('') || '<li class="tiny muted">등록된 기기가 없습니다. 다음 대표 로그인 때 그 기기가 첫 기기로 등록됩니다.</li>'
        }
      </ul>
      <p class="dbx-note">
        기기를 해제하면 그 폰·PC 에서는 다음 접속부터 로그인할 수 없습니다. 등록된 기기를 모두 잃어버리면
        3번에 들어올 수 없으니, 새 기기를 먼저 코드로 등록한 뒤 예전 기기를 해제해 주세요.
      </p>
    </section>`;
}

function fmtTimes(count) {
  const number = Number(count) || 1;
  return String(number);
}

/** 클릭 처리 — 처리했으면 true */
export async function handleDeviceClick(event, ctx = {}) {
  const { render, state } = ctx;
  const target = event.target;

  const refresh = target.closest('[data-device-refresh]');
  if (refresh) {
    await render();
    toast('대기 기기 목록을 새로 읽었습니다.');
    return true;
  }

  const issue = target.closest('[data-device-issue]');
  if (issue) {
    try {
      const issued = await issueDeviceCode({ actor: '대표' });
      state.deviceCode = issued;
      toast(`기기 등록 코드 ${issued.code} — ${DEVICE_CODE_MINUTES}분 안에 새 기기에서 입력해 주세요.`, { duration: 9000 });
      await render();
    } catch (error) {
      toast(error.message || '기기 등록 코드를 발급하지 못했습니다. 인터넷 연결을 확인해 주세요.', { tone: 'error' });
    }
    return true;
  }

  const copy = target.closest('[data-device-code-copy]');
  if (copy) {
    const ok = await copyText(copy.dataset.deviceCodeCopy).catch(() => false);
    toast(ok ? '기기 등록 코드를 복사했습니다.' : '복사하지 못했습니다. 코드를 직접 적어 주세요.', { tone: ok ? 'default' : 'error' });
    return true;
  }

  const approve = target.closest('[data-device-approve]');
  if (approve) {
    try {
      await approvePendingDevice(approve.dataset.deviceApprove, { actor: '대표' });
      toast('기기를 등록했습니다. 그 기기에서 다시 로그인하면 들어옵니다.');
      await render();
    } catch (error) {
      toast(error.message || '기기를 승인하지 못했습니다.', { tone: 'error' });
    }
    return true;
  }

  const reject = target.closest('[data-device-reject]');
  if (reject) {
    try {
      await rejectPendingDevice(reject.dataset.deviceReject, { actor: '대표' });
      toast('대기 목록에서 지웠습니다.');
      await render();
    } catch (error) {
      toast(error.message || '대기 기기를 지우지 못했습니다.', { tone: 'error' });
    }
    return true;
  }

  const remove = target.closest('[data-device-remove]');
  if (remove) {
    const id = remove.dataset.deviceRemove;
    const isCurrent = id === currentDeviceId();
    const ok = await confirmDialog({
      title: isCurrent ? '지금 쓰는 기기를 해제할까요?' : '이 기기를 해제할까요?',
      message: isCurrent
        ? '해제하면 이 기기에서는 곧바로 로그아웃되고, 다시 로그인해도 들어올 수 없습니다. 다른 등록 기기에서 새 코드를 받아 다시 등록해야 합니다.'
        : '해제한 기기에서는 다음 접속부터 3번에 로그인할 수 없습니다.',
      confirmLabel: '해제',
    });
    if (!ok) return true;
    try {
      await removeTrustedDevice(id, { actor: '대표' });
      toast('기기를 해제했습니다.');
      if (isCurrent) {
        await logout().catch(() => null);
        window.location.reload();
        return true;
      }
      await render();
    } catch (error) {
      toast(error.message || '기기를 해제하지 못했습니다.', { tone: 'error' });
    }
    return true;
  }
  return false;
}

/** 별칭 저장 — 처리했으면 true */
export async function handleDeviceSubmit(event, ctx = {}) {
  const form = event.target.closest('[data-device-alias-form]');
  if (!form) return false;
  event.preventDefault();
  const id = form.dataset.deviceAliasForm;
  const alias = form.querySelector('[data-device-alias]')?.value || '';
  try {
    await renameDevice(id, alias, { actor: '대표' });
    toast(alias ? `별칭을 ‘${alias}’(으)로 저장했습니다.` : '별칭을 지웠습니다.');
    await ctx.render();
  } catch (error) {
    toast(error.message || '별칭을 저장하지 못했습니다.', { tone: 'error' });
  }
  return true;
}
