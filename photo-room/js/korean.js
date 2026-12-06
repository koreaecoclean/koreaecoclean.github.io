/**
 * korean.js — 업체명 오타 감지
 *
 *  입력한 이름이 등록 업체와 정확히 같지 않으면, 한글 자모 분해 · 레벤슈타인 거리 ·
 *  초성 · 부분 일치로 가장 가까운 업체 1~3곳을 찾아 줍니다.
 */

const CHO = ['ㄱ','ㄲ','ㄴ','ㄷ','ㄸ','ㄹ','ㅁ','ㅂ','ㅃ','ㅅ','ㅆ','ㅇ','ㅈ','ㅉ','ㅊ','ㅋ','ㅌ','ㅍ','ㅎ'];
const JUNG = ['ㅏ','ㅐ','ㅑ','ㅒ','ㅓ','ㅔ','ㅕ','ㅖ','ㅗ','ㅘ','ㅙ','ㅚ','ㅛ','ㅜ','ㅝ','ㅞ','ㅟ','ㅠ','ㅡ','ㅢ','ㅣ'];
const JONG = ['','ㄱ','ㄲ','ㄳ','ㄴ','ㄵ','ㄶ','ㄷ','ㄹ','ㄺ','ㄻ','ㄼ','ㄽ','ㄾ','ㄿ','ㅀ','ㅁ','ㅂ','ㅄ','ㅅ','ㅆ','ㅇ','ㅈ','ㅊ','ㅋ','ㅌ','ㅍ','ㅎ'];

/** 비교용 정규화 — (주)·주식회사·괄호 설명·공백·문장부호 제거, 소문자 */
export function normalizeName(raw) {
  let t = String(raw || '').normalize('NFKC').toLowerCase();
  t = t.replace(/\(주\)|㈜|주식회사|\(유\)|유한회사/g, '');
  t = t.replace(/\([^)]*\)/g, '');
  t = t.replace(/\[[^\]]*\]/g, '');
  t = t.replace(/[\s\u00a0]+/g, '');
  t = t.replace(/[.,·:;'"`~!@#$%^&*_\-+=/\\|{}<>?]/g, '');
  return t.trim();
}

/** 한글 음절 → 자모 문자열 (비한글은 그대로) */
export function toJamo(text) {
  let out = '';
  for (const ch of String(text)) {
    const code = ch.codePointAt(0);
    if (code >= 0xac00 && code <= 0xd7a3) {
      const i = code - 0xac00;
      out += CHO[Math.floor(i / 588)] + JUNG[Math.floor((i % 588) / 28)] + JONG[i % 28];
    } else {
      out += ch;
    }
  }
  return out;
}

/** 초성만 뽑기 (비한글은 그대로) */
export function toChosung(text) {
  let out = '';
  for (const ch of String(text)) {
    const code = ch.codePointAt(0);
    if (code >= 0xac00 && code <= 0xd7a3) out += CHO[Math.floor((code - 0xac00) / 588)];
    else out += ch;
  }
  return out;
}

export function levenshtein(a, b) {
  a = Array.from(a); b = Array.from(b);
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = cur;
  }
  return prev[b.length];
}

function ratio(a, b) {
  if (!a.length && !b.length) return 1;
  const d = levenshtein(a, b);
  return 1 - d / Math.max(a.length, b.length);
}

function tokenScore(q, target) {
  const qa = q.split(/[^0-9a-z가-힣]+/i).filter(Boolean);
  const ta = target.split(/[^0-9a-z가-힣]+/i).filter(Boolean);
  if (!qa.length || !ta.length) return 0;
  let hit = 0;
  for (const t of qa) {
    if (ta.some((x) => x === t || (x.length > 1 && t.length > 1 && (x.includes(t) || t.includes(x))))) hit += 1;
  }
  return (hit / Math.max(qa.length, ta.length)) * 0.95;
}

const HANGUL = /[가-힣]/;

export function siteScore(input, siteName) {
  const q = normalizeName(input);
  const n = normalizeName(siteName);
  if (!q || !n) return 0;
  if (q === n) return 1;

  const qj = toJamo(q);
  const nj = toJamo(n);
  let score = ratio(qj, nj);

  if (HANGUL.test(q) && HANGUL.test(n)) {
    score = Math.max(score, ratio(toChosung(q), toChosung(n)) * 0.88);
  }

  const shorter = q.length <= n.length ? q : n;
  const longer = q.length <= n.length ? n : q;
  if (shorter.length >= 2 && longer.includes(shorter)) {
    score = Math.max(score, 0.8 + 0.15 * (shorter.length / longer.length));
  }

  score = Math.max(score, tokenScore(q, n));
  return Math.min(1, score);
}

/**
 * 입력값과 가장 가까운 등록 업체 찾기.
 * @returns {{site: object, score: number}[]}
 */
export function suggestSites(input, sites, { limit = 3, minScore = 0.55, excludeExact = true } = {}) {
  const list = [];
  for (const site of sites || []) {
    const score = siteScore(input, site.name);
    if (excludeExact && score >= 0.999) continue;
    if (score >= minScore) list.push({ site, score });
  }
  list.sort((a, b) => b.score - a.score);
  return list.slice(0, limit);
}

/** 입력값이 등록 업체와 정확히 같은지 (괄호·공백 무시) */
export function findExactSite(input, sites) {
  const q = normalizeName(input);
  if (!q) return null;
  return (sites || []).find((s) => normalizeName(s.name) === q) || null;
}
