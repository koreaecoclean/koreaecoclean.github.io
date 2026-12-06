/**
 * share.js — 카톡 1탭 공유
 *  · 휴대폰(안드로이드·아이폰): navigator.share 로 카카오톡 선택창을 바로 띄웁니다.
 *  · PC 등 지원하지 않는 곳: 문구를 클립보드에 복사하고 안내를 띄웁니다.
 */

export function canShareText() {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}

export function canShareFiles(files) {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return false;
  if (typeof navigator.canShare !== 'function') return false;
  try {
    return navigator.canShare({ files });
  } catch {
    return false;
  }
}

/** 문구 공유 → 'shared' | 'copied' | 'canceled' */
export async function shareText(text) {
  if (canShareText()) {
    try {
      await navigator.share({ text });
      return 'shared';
    } catch (err) {
      if (err && err.name === 'AbortError') return 'canceled';
    }
  }
  const ok = await copyText(text);
  return ok ? 'copied' : 'failed';
}

/** 사진+문구 공유 → 'shared' | 'unsupported' | 'canceled' */
export async function shareFiles(files, text) {
  if (canShareFiles(files)) {
    try {
      await navigator.share({ files, text });
      return 'shared';
    } catch (err) {
      if (err && err.name === 'AbortError') return 'canceled';
      return 'failed';
    }
  }
  return 'unsupported';
}

export async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* 아래 예비 방법 */
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

let toastTimer = 0;
export function toast(message, ms = 2600) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = message;
  el.hidden = false;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove('show');
    setTimeout(() => {
      el.hidden = true;
    }, 220);
  }, ms);
}

/** 공유 결과에 맞는 안내 문구 */
export function shareToast(result, { text = '', files = 0 } = {}) {
  if (result === 'shared') return toast('카카오톡 등 보낼 앱을 골라 주세요.');
  if (result === 'copied') {
    return toast(files ? '문구를 복사했습니다. 사진은 [사진 저장]으로 저장해 카톡에 붙여넣으세요.' : '문구를 복사했습니다. 카톡에 붙여넣기 하세요.', 3600);
  }
  if (result === 'unsupported') {
    return toast('이 브라우저는 사진 공유를 지원하지 않습니다. 문구를 복사하고 사진은 저장해 주세요.', 4000);
  }
  if (result === 'canceled') return;
  return toast('공유하지 못했습니다. 문구를 복사해 주세요.');
}
