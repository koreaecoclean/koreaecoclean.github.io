/**
 * js/role-permissions.js — 최고관리자 · 부관리자 권한 목록 (v2.22.0)
 *
 *  관리자 폴더 → 「권한 관리」에서 부관리자(본부장)가 무엇을 할 수 있는지 항목별로 켜고 끕니다.
 *  저장 위치는 meta 'rolePermissions' 한 줄입니다(대표만 쓰고, 모든 역할이 읽습니다).
 *
 *  · 최고관리자(대표)는 항상 모두 켜져 있습니다(끄지 않습니다 — 잠금).
 *  · 고객 계약금 · 개인정보 · 1회용 코드 발급처럼 민감한 항목은 기본값이 꺼짐이고,
 *    켤 때는 화면에서 한 번 더 확인을 받습니다(sensitive).
 */

/** meta 에 저장하는 키. */
export const ROLE_PERMISSION_KEY = 'rolePermissions';

/**
 * 권한 항목 — 화면은 이 목록 순서로 그립니다.
 *  managerDefault: 부관리자(본부장)의 기본값 · sensitive: 민감 항목(기본 꺼짐 · 켤 때 확인)
 */
export const PERMISSIONS = [
  // ---- 현장 운영 ----
  { key: 'viewAllSites', group: '현장 운영', label: '타 팀장 업장 조회', hint: '모든 업장을 봅니다. 끄면 본인 담당 업장만 보입니다.', managerDefault: true },
  { key: 'reviewReports', group: '현장 운영', label: '보고서 확인', hint: '팀장이 올린 현장 보고를 확인합니다.', managerDefault: true },
  { key: 'submitReports', group: '현장 운영', label: '보고서 고객사 제출', hint: '확인한 보고를 고객사 방에 제출합니다.', managerDefault: true },
  { key: 'manageSchedule', group: '현장 운영', label: '일정 · 현장 도착 확인', hint: '일정과 도착/완료 기록을 봅니다.', managerDefault: true },
  { key: 'manageComplaints', group: '현장 운영', label: '고객 민원 · 문의 답변', hint: '접수된 민원에 답변합니다.', managerDefault: true },
  // ---- 직원 ----
  { key: 'evaluateStaff', group: '직원', label: '직원 100점 평가', hint: '팀장 근무태도 평가를 보고 씁니다.', managerDefault: true },
  { key: 'manageSupply', group: '직원', label: '비품 요청 관리', hint: '청소장비 · 봉투 요청을 확인합니다.', managerDefault: true },
  { key: 'staffMode', group: '직원', label: '직원 모드 전환', hint: '관리자 모드 ↔ 직원 모드를 바꿉니다.', managerDefault: true },
  // ---- 금액 · 개인정보 (민감) ----
  { key: 'viewSubcontractAmount', group: '금액 · 개인정보', label: '도급 금액 확인', hint: '업장 도급가 · 지급 조건을 봅니다.', managerDefault: true },
  {
    key: 'viewCustomerMoney',
    group: '금액 · 개인정보',
    label: '고객 계약금 · 청구 · 정산',
    hint: '고객과의 계약 금액 · 청구 · 입금 · 정산을 봅니다.',
    managerDefault: false,
    sensitive: true,
  },
  {
    key: 'viewCustomerPersonal',
    group: '금액 · 개인정보',
    label: '고객 개인정보',
    hint: '고객 담당자 연락처 · 사업자번호 · 세금계산서 메일을 봅니다.',
    managerDefault: false,
    sensitive: true,
  },
  {
    key: 'issueInviteCodes',
    group: '금액 · 개인정보',
    label: '1회용 청소코드 발급',
    hint: '고객 초대코드를 새로 발급합니다.',
    managerDefault: false,
    sensitive: true,
  },
  {
    key: 'manageStaffContracts',
    group: '금액 · 개인정보',
    label: '직원 도급계약서 작성',
    hint: '직원 계약서를 쓰고 금액을 봅니다.',
    managerDefault: false,
    sensitive: true,
  },
];

/** 항목 목록을 묶음 순서대로 — 화면 그리기용. */
export function permissionGroups() {
  const groups = [];
  for (const row of PERMISSIONS) {
    let group = groups.find((item) => item.group === row.group);
    if (!group) {
      group = { group: row.group, rows: [] };
      groups.push(group);
    }
    group.rows.push(row);
  }
  return groups;
}

/** 부관리자의 기본 권한 — 민감 항목은 꺼짐. */
export function defaultRolePermissions() {
  const manager = {};
  for (const row of PERMISSIONS) manager[row.key] = !!row.managerDefault;
  return { manager };
}

/** 저장된 값을 읽을 수 있는 모양으로 — 빠진 항목은 기본값으로 채웁니다. */
export function normalizeRolePermissions(value) {
  const base = defaultRolePermissions();
  const raw = value && typeof value === 'object' ? value : {};
  const savedManager = raw.manager && typeof raw.manager === 'object' ? raw.manager : {};
  const manager = {};
  for (const row of PERMISSIONS) {
    manager[row.key] = Object.prototype.hasOwnProperty.call(savedManager, row.key)
      ? !!savedManager[row.key]
      : base.manager[row.key];
  }
  return {
    manager,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
    updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : '',
  };
}

/** 최고관리자는 언제나 모두 가능 — 부관리자만 저장값을 따릅니다. */
export function permissionOf(permissions, role, key) {
  if (role === 'admin') return true;
  const normalized = normalizeRolePermissions(permissions);
  if (role === 'manager') return !!normalized.manager[key];
  // 담당팀 · 고객은 이 목록의 대상이 아닙니다(각자 기존 권한 그대로).
  return false;
}

/** 한 항목만 켜고 끈 새 값 — 저장은 store.saveRolePermissions 가 합니다. */
export function withPermission(permissions, role, key, on) {
  const normalized = normalizeRolePermissions(permissions);
  if (role !== 'manager') return normalized;
  if (!PERMISSIONS.some((row) => row.key === key)) return normalized;
  return { ...normalized, manager: { ...normalized.manager, [key]: !!on } };
}

/** 켜져 있는 항목 수 — `8/13 사용 중` 표시용. */
export function permissionCount(permissions, role = 'manager') {
  const normalized = normalizeRolePermissions(permissions);
  if (role === 'admin') return PERMISSIONS.length;
  return PERMISSIONS.filter((row) => normalized.manager[row.key]).length;
}

/** 항목 정의 한 개 — 없으면 null. */
export function permissionRow(key) {
  return PERMISSIONS.find((row) => row.key === key) || null;
}
