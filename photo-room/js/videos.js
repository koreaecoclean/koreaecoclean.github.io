/**
 * videos.js — 현장 영상 고르기 · 길이/썸네일 뽑기
 *
 *  · 폰에서 찍은 영상(mp4·mov)을 사진방에 올리기 전에
 *    길이와 첫 화면(썸네일)을 뽑아 둡니다.
 *  · 영상 한 개는 45MB까지 올립니다(저장소·요금 한도).
 *    그보다 크면 폰에서 30초 안쪽으로 잘라 다시 올리도록 안내합니다.
 */
export const MAX_MB = 45;
export const MAX_BYTES = MAX_MB * 1024 * 1024;

export const isVideoFile = (file) =>
  !!file && (/^video\//.test(file.type || '') || /\.(mp4|mov|m4v|webm|3gp)$/i.test(file.name || ''));

export const sizeLabel = (bytes) => {
  const b = Number(bytes) || 0;
  if (b >= 1024 * 1024 * 1024) return `${(b / 1024 / 1024 / 1024).toFixed(1)}GB`;
  if (b >= 1024 * 1024) return `${(b / 1024 / 1024).toFixed(1)}MB`;
  return `${Math.max(1, Math.round(b / 1024))}KB`;
};

export const durLabel = (sec) => {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
};

/** 영상 파일 → { dur, poster(Blob|없음), width, height } */
export async function probeVideo(file, onStep) {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.preload = 'metadata';
  video.muted = true;
  video.playsInline = true;
  video.src = url;
  try {
    await new Promise((resolve, reject) => {
      const fail = () => reject(new Error('video-load'));
      video.onloadedmetadata = () => resolve();
      video.onerror = fail;
      setTimeout(fail, 12000);
    });
    const dur = Number(video.duration) || 0;
    const width = video.videoWidth || 0;
    const height = video.videoHeight || 0;
    if (onStep) onStep('썸네일을 만드는 중…');
    // 0.3초(또는 영상 1/8 지점)의 첫 화면을 그림으로 뽑습니다.
    const at = Math.min(Math.max(0.2, dur / 8), Math.max(0.2, dur - 0.2));
    try {
      video.currentTime = at;
      await new Promise((resolve) => {
        video.onseeked = () => resolve();
        setTimeout(resolve, 4000);
      });
    } catch {
      /* 첫 프레임 그대로 사용 */
    }
    const maxW = 720;
    const scale = width ? Math.min(1, maxW / width) : 1;
    const cw = Math.max(2, Math.round((width || 540) * scale));
    const ch = Math.max(2, Math.round((height || 960) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    canvas.getContext('2d').drawImage(video, 0, 0, cw, ch);
    const poster = await new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.82));
    return { dur, poster, width: cw, height: ch };
  } finally {
    try {
      video.removeAttribute('src');
      video.load();
    } catch {}
    URL.revokeObjectURL(url);
  }
}
