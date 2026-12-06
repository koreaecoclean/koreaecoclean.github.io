/**
 * photos.js — 사진 고르기 · 압축
 *  휴대폰 원본(수 MB)을 그대로 올리면 느리고 저장 공간도 금방 찹니다.
 *  긴 변 1600px · JPEG 품질 0.82 로 줄여 올립니다(기존 앱과 같은 기준).
 */
const MAX_EDGE = 1600;
const QUALITY = 0.82;

async function decode(file) {
  if (window.createImageBitmap) {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      /* 아래 Image 방식으로 다시 시도 */
    }
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('decode failed'));
    };
    img.src = url;
  });
}

export async function compressImage(file) {
  if (!file.type || !file.type.startsWith('image/')) {
    return { blob: file, width: 0, height: 0, name: file.name, originalSize: file.size, passthrough: true };
  }
  let bitmap;
  try {
    bitmap = await decode(file);
  } catch {
    // HEIC 처럼 브라우저가 못 여는 사진은 원본 그대로 올립니다.
    return { blob: file, width: 0, height: 0, name: file.name, originalSize: file.size, passthrough: true };
  }
  const w = bitmap.width || bitmap.naturalWidth;
  const h = bitmap.height || bitmap.naturalHeight;
  const scale = Math.min(1, MAX_EDGE / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * scale));
  const ch = Math.max(1, Math.round(h * scale));
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0, cw, ch);
  if (bitmap.close) bitmap.close();

  const blob = await new Promise((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/jpeg', QUALITY)
  );
  return {
    blob: blob || file,
    width: cw,
    height: ch,
    name: (file.name || 'photo').replace(/\.[^.]+$/, '') + '.jpg',
    originalSize: file.size,
  };
}

export async function compressAll(files) {
  const out = [];
  for (const file of files) {
    out.push({ ...(await compressImage(file)), source: file });
  }
  return out;
}

export const kb = (bytes) => `${Math.max(1, Math.round((bytes || 0) / 1024))}KB`;

export function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name || 'photo.jpg';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
