/**
 * js/week-wheel.js — 담당팀 「관리 업장」 주간(7일) 회전 휠 계산 (v2.22.0)
 *
 *  화면(views/leader.js)에서 쓰는 순수 함수만 모았습니다 — 단위 테스트가 그대로 부릅니다.
 *
 *  · 오늘이 가운데: 오늘이 토요일이면 `수 목 금 [토] 일 월 화`
 *  · 하루 목록은 **보고를 마친 현장이 아래로**, 나머지는 저장한 순서(▲▼) → 시간 → 이름 순
 */

/** 요일 이름 (일요일부터). */
export const WEEK_LABELS = ['일', '월', '화', '수', '목', '금', '토'];

/** 요일 키 (store 의 schedule 요일 키와 같습니다). */
export const WEEK_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

/** 'YYYY-MM-DD' 에 일수를 더한 날짜. */
export function addDaysTo(iso, days) {
  const base = new Date(`${iso}T00:00:00`);
  base.setDate(base.getDate() + Number(days || 0));
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, '0');
  const d = String(base.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** 'YYYY-MM-DD' 의 요일 이름 — `토`. */
export function weekdayLabelOfDate(iso) {
  const date = new Date(`${iso}T00:00:00`);
  return WEEK_LABELS[date.getDay()] || '';
}

/** 'YYYY-MM-DD' 의 요일 키 — `sat`. */
export function weekdayKeyOfDate(iso) {
  const date = new Date(`${iso}T00:00:00`);
  return WEEK_KEYS[date.getDay()] || 'mon';
}

/** `12.1` 처럼 월.일만. */
export function monthDayText(iso) {
  const parts = String(iso || '').split('-');
  return parts.length === 3 ? `${Number(parts[1])}.${Number(parts[2])}` : String(iso || '');
}

/**
 * 휠에 놓을 7일 — 가운데 날짜(center) 앞뒤 3일.
 *
 * @param {string} center 'YYYY-MM-DD'
 * @param {object} entriesByDate { 'YYYY-MM-DD': [ {done} … ] }
 * @param {string} today 기준이 되는 오늘 (테스트에서 고정)
 */
export function weekWheelDays(center, entriesByDate = {}, today = '') {
  const maps = entriesByDate && typeof entriesByDate === 'object' ? entriesByDate : {};
  const days = [];
  for (let offset = -3; offset <= 3; offset += 1) {
    const date = addDaysTo(center, offset);
    const rows = Array.isArray(maps[date]) ? maps[date] : [];
    days.push({
      date,
      offset,
      label: weekdayLabelOfDate(date),
      shortDate: monthDayText(date),
      isCenter: offset === 0,
      isToday: !!today && date === today,
      count: rows.length,
      done: rows.filter((row) => row && row.done).length,
    });
  }
  return days;
}

/**
 * 그 요일의 업장 목록 — 보고 완료는 아래로, 다음 예정 현장이 위로.
 *
 * @param {string} date 'YYYY-MM-DD'
 * @param {Array} entries 일정 항목 (status · reportId · time · siteId · siteName)
 * @param {object} order { siteId: 순번 }
 */
export function weekDayRows(date, entries = [], order = {}) {
  const ranks = order && typeof order === 'object' ? order : {};
  return (Array.isArray(entries) ? entries : [])
    .filter((entry) => entry && entry.date === date)
    .map((entry) => ({
      ...entry,
      done: entry.status === 'done' || !!entry.reportId,
      rank: Number(ranks[entry.siteId] || 0) || 999,
    }))
    .sort(
      (a, b) =>
        Number(a.done) - Number(b.done) ||
        a.rank - b.rank ||
        String(a.time || '99:99').localeCompare(String(b.time || '99:99')) ||
        String(a.siteName || '').localeCompare(String(b.siteName || ''), 'ko'),
    );
}

/** ▲▼ 로 순서를 바꾼 새 목록 — 보고 완료 칸끼리만 자리를 바꿉니다(안 되면 null). */
export function moveRow(ids = [], rows = [], siteId = '', direction = 0) {
  const list = Array.isArray(ids) ? ids.slice() : [];
  const from = list.indexOf(siteId);
  const to = from + Number(direction || 0);
  if (from < 0 || to < 0 || to >= list.length) return null;
  const a = rows[from] || {};
  const b = rows[to] || {};
  const aDone = !!(a.done || a.status === 'done' || a.reportId);
  const bDone = !!(b.done || b.status === 'done' || b.reportId);
  if (aDone !== bDone) return null;
  [list[from], list[to]] = [list[to], list[from]];
  return list;
}
