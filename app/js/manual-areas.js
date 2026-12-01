/**
 * js/manual-areas.js — 청소공정 매뉴얼의 요일 · 구역(섹션) 나누기 (v2.23.0)
 *
 * 담당팀 현장 보고의 「청소공정 매뉴얼」은 요일마다 구역(사무실 · 화장실 · 계단 …)이
 * 나뉘고, 구역마다 작업 항목이 여러 개 있습니다.
 *  · v2.21.0 까지는 맨 위 버튼 하나로 **모든 구역**을 한 번에 선택했습니다.
 *  · v2.23.0 부터는 **구역마다 [전체 선택]** 을 따로 누릅니다.
 *
 * 이 파일은 화면 없이 계산만 합니다(단위 테스트 대상).
 *  · manualDays(site)            — 업장에 적힌 요일별 매뉴얼
 *  · manualItems(site, dayKey)   — 그 요일의 작업 항목(평평한 목록 · 보고서 체크에 씀)
 *  · manualAreas(site, dayKey)   — 그 요일의 구역 목록(화면의 구역 머리글 + [전체 선택])
 *  · defaultManualDay(site)      — 오늘 요일(작업일이 아니면 첫 요일)
 *  · areaSelectionState(area, checked)  — 구역의 선택 상태(all · partial · none)
 *  · applyAreaSelection(area, checked, on) — 구역 전체를 켜거나 끈 새 체크 표
 */

export const WEEKDAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
export const WEEKDAY_NAMES = { sun: '일', mon: '월', tue: '화', wed: '수', thu: '목', fri: '금', sat: '토' };

/** 현장의 요일별 매뉴얼 (없으면 빈 배열). */
export function manualDays(site) {
  const days = site && site.manual && Array.isArray(site.manual.days) ? site.manual.days : [];
  return days.filter((day) => day && Array.isArray(day.areas));
}

/**
 * 그 요일의 작업 항목을 구역 순서대로 펼칩니다.
 *  id 는 `요일:구역번호:항목번호` — 구역 번호가 들어가서, 이름이 같은 구역이 둘 있어도
 *  (예: 「바닥 청소」가 두 줄) 항목이 서로 섞이지 않습니다.
 */
export function manualItems(site, dayKey) {
  const days = manualDays(site);
  const day = days.find((row) => row.key === dayKey) || days[0];
  if (!day) return { day: null, items: [] };
  const items = [];
  day.areas.forEach((area, areaIndex) => {
    (area.items || []).forEach((label, itemIndex) => {
      items.push({
        id: `${day.key}:${areaIndex}:${itemIndex}`,
        area: area.label || '',
        floors: area.floors || '',
        label,
      });
    });
  });
  return { day, items };
}

/**
 * 그 요일의 구역 목록 — 화면은 이 목록으로 구역 머리글 + [전체 선택] 을 그립니다.
 *  areaId 는 `요일:구역번호` 로, 항목 id 의 앞 두 칸과 같습니다.
 */
export function manualAreas(site, dayKey) {
  const days = manualDays(site);
  const day = days.find((row) => row.key === dayKey) || days[0];
  if (!day) return { day: null, areas: [] };
  const areas = day.areas.map((area, areaIndex) => ({
    id: `${day.key}:${areaIndex}`,
    areaIndex,
    label: area.label || '',
    floors: area.floors || '',
    items: (area.items || []).map((label, itemIndex) => ({
      id: `${day.key}:${areaIndex}:${itemIndex}`,
      label,
      index: itemIndex,
    })),
  }));
  return { day, areas };
}

/** 오늘 요일이 작업일이면 그 요일, 아니면 첫 요일. */
export function defaultManualDay(site) {
  const days = manualDays(site);
  if (!days.length) return '';
  const todayKey = WEEKDAY_KEYS[new Date().getDay()];
  return (days.find((day) => day.key === todayKey) || days[0]).key;
}

/** 구역 하나의 선택 상태 — 모두 켜짐(all) · 일부(partial) · 모두 꺼짐(none). */
export function areaSelectionState(area, checked = {}) {
  const rows = (area && Array.isArray(area.items) ? area.items : []).map((item) => !!(checked && checked[item.id]));
  if (!rows.length) return 'none';
  if (rows.every(Boolean)) return 'all';
  if (rows.some(Boolean)) return 'partial';
  return 'none';
}

/** 구역 전체를 켜거나 끕니다 — 바뀐 체크 표를 새로 돌려줍니다(원본은 그대로). */
export function applyAreaSelection(area, checked = {}, on = true) {
  const next = { ...(checked || {}) };
  (area && Array.isArray(area.items) ? area.items : []).forEach((item) => {
    next[item.id] = !!on;
  });
  return next;
}

/** [전체 선택] 단추에 쓸 이름 — 구역이 모두 켜져 있으면 「전체 해제」. */
export function areaToggleLabel(state) {
  return state === 'all' ? '전체 해제' : '전체 선택';
}
