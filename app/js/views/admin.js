/**
 * views/admin.js — 관리 (최고관리자(대표))
 *
 * - 현장별 1회용 청소코드 발급 / 상태(미사용·사용 완료) 확인 / 복사
 * - 팀장 고유코드 발급·재발급, 계정 사용 중지
 * - 고객 계정과 방 입장 상태 확인
 */

import { $, esc, icons, toast, confirmDialog, copyText, setBusy, fmtWon, fmtNumber, toISODate, fmtDateLong, fmtDateTimeLong, fmtTime, openLightbox, modeSwitchTemplate, localDateOf } from '../ui.js';
import { store, netProfit, MAX_BASELINE_PHOTOS, reportStatus, reportNoOf, countReportPhotos, reportStatusKey, monthGrid, entriesByDate, CALENDAR_WEEKDAYS, QUOTE_STATUS, AGREEMENT_STATUS, SURVEY_PHOTO_AREAS, QUOTE_TEAM_SIZES, QUOTE_DIFFICULTIES, parsePyeong, estimateQuote, handoverPhotoCatalog, HANDOVER_ACCESS_TYPES, HANDOVER_CHECK_KEYS, ASSIGN_STATUS, ASSIGN_REJECT_REASONS, SCHEDULE_DAYS, SCHEDULE_STATUS, SCHEDULE_OVERRIDE_TYPES, GPS_EXCEPTION_REASONS, DEFAULT_GPS_RADIUS_M, siteSchedule, scheduleDayText, scheduleTimeText, visitWorkOf, clockOfISO, clockLabel, ISSUE_STATUS, issueStatus, issueStatusKey, issueTitleOf, issueStats, isIssueOpen, isExtraQuote, INVOICE_STATUS, INVOICE_STATUS_ORDER, TAX_INVOICE_STATUS, PAYOUT_STATUS, billingMonthKey, billingMonthLabel, shiftBillingMonth, invoiceStatusKey, invoiceStats, payoutStats, payoutStatusKey, COMPLAINT_STATUS, COMPLAINT_TYPES, complaintStats, complaintStatus, complaintStatusKey, complaintTypeLabel, isComplaintOpen, EVAL_ITEMS, EVAL_TOTAL_MAX, evaluationGrade, evaluationMonthKey, isCeoActor, siteVisibleInApp } from '../store.js';
import { openReportSheet, reportSheetHtml } from './report-sheet.js';
// v2.32.0 — 보고함: 발송될 그대로의 미리보기 · 대표 서명 · PDF(한글 · 콜라주) 발송
import { reportDocModel, reportDocPreviewHtml, previewPhotoList, buildReportPdf } from '../report-pdf.js';
import { pickSignature } from './quote-contract.js';
import { pushReportToPhotoRoom } from '../photo-room-push.js';
import { CATEGORY_META, CUSTOM_CATEGORY_KEY, PHOTO_GROUPS, categoryMetaOf } from '../seed.js';
import { preparePhoto, downloadFiles } from '../photos.js';
import { getSession, loginAdmin, loginCeoOnly, logout, demoAccounts, getWorkMode, setWorkMode } from '../auth.js';
import {
  quotePanelTemplate,
  staffPanelTemplate,
  staffInviteMessage,
  roomCodeInviteMessage,
  defaultScope,
  managerDashboardTemplate,
  staffRoomTemplate,
  surveyPanelTemplate,
  quoteSettingsPanelTemplate,
  estimateBoxTemplate,
  staffAccountPanelTemplate,
  customerInvitePanelTemplate,
} from './admin-docs.js';
import { inviteUrl, quoteInviteMessage } from '../invite.js';
import { pushRoute } from '../history.js';
import { supplyNeedsBoardTemplate, handleSupplyNeedsClick, handleSupplyNeedsSubmit } from './supply-requests.js';
import { processPresetFieldHtml, handlePresetClick } from './presets.js';
import { openSiteEditor } from './site-editor.js';
import {
  DRIVE_FOLDER_ROOT,
  DRIVE_TARGET_ACCOUNT,
  MANUAL_FOLDER_OPTION,
  MANUAL_MAX_MB,
  appsScriptCode,
  cleanScriptUrl,
  dateLabel,
  isAppsScriptUrl,
  manualBatchSummary,
  manualFilePlan,
  manualProgressText,
  manualResultText,
  manualSiteFolder,
  formatBytes,
  normalizeDate,
  pingScript,
  resultText,
  summarizePhotos,
  todayKST,
  uploadDailyPhotos,
  uploadManualPhotos,
} from '../drive-backup.js';
import {
  driveAutoStatusTemplate,
  driveSettingsPanelTemplate,
  driveUploadPanelTemplate,
  manualFilesTemplate,
  manualSummaryText,
  manualTargetText,
} from './drive-panel.js';
// v2.22.0 — 구글 드라이브 자동 백업 · 부관리자 권한 관리(meta 'rolePermissions')
import {
  autoBackupReport,
  autoBackupLine,
  autoBackupStatus,
  autoBackupLog,
  backedUpPhotoCount,
  clearAutoBackupQueue,
  loadAutoBackupConfig,
  flushAutoBackupQueue,
  AUTO_SETTING_KEY,
  cacheAutoBackupConfig,
} from '../drive-auto.js';
import { PERMISSIONS, permissionGroups, normalizeRolePermissions, permissionCount } from '../role-permissions.js';
// v2.25.0 (#5517) — 업장 좌표: 주소로 찾기(무료 지오코딩) · 현재 위치 · 지도에서 지정
import { bestPosition, geocodeAddress, formatLatLng, accuracyText, geoErrorInfo, coordSourceText } from '../geo.js';
import { openCoordPicker } from './coord-picker.js';
// v2.27.0 — 3번 관리자 사이트: 신규 계약 접수 · 2번 어플 등록 · 청소 매뉴얼 수정
import {
  pipelinePanelTemplate,
  manualPanelTemplate,
  pendingSites,
  handlePipelineClick,
  handlePipelineInput,
  handleManualClick,
  handleManualChange,
} from './admin-pipeline.js';
import { SITE_MODE } from '../site-mode.js';
// v2.28.0 — 2번 관리자 폴더 직원관리 7종 (민원 · 스킬북 · 성격 · 연락처 · 차량 · 장비 · 매출현황)
import { staffProfilePanelTemplate, readStaffProfileForm, equipmentRowHtml } from './staff-profiles.js';
// v2.31.0 — 대표 전용 「직원 서류 · 계약」 (서류 3종 + 계약 상태 + 정산 D-day)
import { staffDocsAdminPanel, createStaffDocsAdmin } from './admin-staff-docs.js';
// v2.28.0 — 매출 장부: 2번 현장 매출현황 · 3번 실제 계약 리스트 · 회사 총매출 관리
import {
  siteRevenuePanelTemplate,
  contractLedgerTemplate,
  companyRevenuePanelTemplate,
  applyLedgerView,
} from './admin-ledger.js';
// v2.29.0 — 3번 경영 대시보드(KPI · 차트 · 업무 흐름) · 기기 잠금 관리
import { buildDashboardModel, dashboardPanelTemplate, monthKeyOf, monthTitleOf, shiftMonthKey } from './admin-dashboard.js';
import { devicePanelTemplate, loadDevicePanelState, handleDeviceClick, handleDeviceSubmit } from './admin-devices.js';

/**
 * 초대 링크를 보낸다는 것은 곧 발송이라는 뜻입니다.
 * 아직 작성 중(draft)인 견적·직원 계약은 링크·문구를 복사할 때 발송 상태로 바꿉니다.
 */
async function ensureQuoteSent(quote) {
  if (!quote || quote.status !== 'draft') return quote;
  try {
    return await store.sendQuote(quote.id);
  } catch (error) {
    return quote;
  }
}

async function ensureStaffSent(contract) {
  if (!contract || contract.status !== 'draft') return contract;
  try {
    return await store.sendStaffContract(contract.id);
  } catch (error) {
    return contract;
  }
}
import { openQuoteSheet, openAgreementSheet, openStaffContractSheet, openBlankSubcontractSheet, openDocumentSheet, closeSheet } from './quote-contract.js';
import {
  supplyAdminPanel,
  openSupplyReceipt,
  submitSupplyIssue,
  saveSupplyPrice,
  addSupplyItemFromForm,
  removeSupplyItem,
  refreshSupplyTotal,
} from './supply.js';

export function createAdminView(container) {  const state = {
    session: null,
    /** v2.16.2 — 관리 화면 묶음 탭: summary · sites · money · staff · customers · drive · perm · tools */
    adminGroup: SITE_MODE === 'admin' ? 'dashboard' : 'summary',
    /** v2.29.0 — 경영 대시보드 기준 월("" 이면 이번 달) · 저장된 월별 목표 매출 · 기기 관리 상태 */
    dashMonth: '',
    dashTargets: {},
    deviceCode: null,
    /** v2.27.0 — 신규 계약 접수 카드 열기 · 매뉴얼 편집기(업장 · 고친 내용) */
    pipelineOpen: '',
    manualSiteId: '',
    manualDraft: null,
    /** v2.22.0 — 1회용 청소코드를 업장별로 펼쳐 둔 상태 */
    codeOpen: {},
    isCeo: false,
    loginError: '',
    // v2.18.3 — 로그인에 실패해도 방금 넣은 전화번호·고유코드는 남겨 둡니다(비밀번호만 다시).
    loginPhone: '',
    loginCode: '',
    busy: false,
    newSiteOpen: false,
    newSiteError: '',
    newSite: { quote: [], deepClean: [] },
    newQuoteOpen: false,
    newQuoteError: '',
    newQuote: { photos: [] },
    newStaffOpen: false,
    newStaffError: '',
    staffDetail: '',
    openDetails: '',
    openHandover: '',
    survey: {
      open: false,
      photoOpen: false,
      error: '',
      editQuoteId: '',
      siteId: '',
      photoSiteId: '',
      photoArea: 'office',
      photoMemo: '',
      photoBy: '',
      photoDate: '',
      photoFirst: true,
      settingsOpen: false,
      form: null,
    },
    staffAccount: {
      open: false,
      editId: '',
      error: '',
      form: null,
    },
    supply: {
      open: false,
      catalogOpen: false,
      requestId: '',
      toAccountId: '',
      toName: '',
      date: '',
      note: '',
      quantities: {},
    },
    // 5단계 — 일정 · GPS (대표: 전체 업장/팀장별 필터 · 업장별 설정)
    schedule: { entries: [], days: [], summary: {}, today: '', leaders: [] },
    // v2.24.0 (#5425) — 담당팀 이름 → 직함(예: 이아름 → 팀장, 박희승 → 본부장)
    teamTitles: {},
    scheduleLeader: '',
    scheduleMonth: '',
    scheduleBusy: '',
    scheduleError: '',
    // 6단계 — 보고서 수정 요청 · 월간 격자 달력
    revisionOpen: '',
    revisionDraft: '',
    scheduleView: 'list',
    calendarDate: '',
    // 7단계 — 특이사항 · 추가 영업 (처리/보류 사유 입력 상자)
    issueClose: null,
    // 9단계 — 청구 · 입금 · 미수금 · 도급 정산
    billing: { month: '', filter: '', open: '', extraQuoteId: '' },
    // v2.39.0 — 일할 정산 · 최고관리자 수동 등록 (업장별 펼침 · 입력값)
    settlement: { open: '', date: '', leaderId: '', kind: 'regular', note: '', editing: '', busy: false },
    // 10단계 — 직원 100점 평가 · 고객 컴플레인 · 대표 대시보드 접기
    evaluation: { month: '', open: '', draft: null, memo: '' },
    complaints: { filter: '', open: '' },
    // v2.17.0 — 상단 빠른 실행 [− 업장 제거] · [− 팀장 · 직원 제거] 목록
    adminRemovePicker: '',
    folded: {},
    // v2.28.0 — 직원관리 7종에서 펼쳐 둔 사람 · 3번 계약 리스트의 검색 · 정렬 상태
    staffProfileOpen: '',
    ledger: { q: '', status: 'all', vat: 'all', sort: 'name', dir: 'asc' },
    // v2.16.5 — 오늘자 사진 구글 드라이브 업로드 (대표 전용)
    drive: {
      date: '',
      open: false,
      uploading: false,
      done: 0,
      total: 0,
      message: '',
      result: null,
      test: null,
      items: [],
      settings: null,
      sites: [],
      // v2.16.6 — 수동 대용량 사진 선택 업로드 (원본 그대로 · 대표 전용)
      manual: {
        siteId: '',
        folder: '',
        date: '',
        files: [],
        rows: [],
        overwrite: false,
        uploading: false,
        done: 0,
        total: 0,
        bytesDone: 0,
        message: '',
        result: null,
      },
    },
  };
  let mounted = false;
  let renderToken = 0;

  function formatStamp(iso) {
    if (!iso) return '';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}.${m}.${d}`;
  }

  /* ---------------- login ---------------- */

  function loginTemplate() {
    const admin = demoAccounts().find((row) => row.role === 'admin');
    // v2.27.0 — 3번 관리자 사이트(/admin/)는 최고관리자(대표)만 들어옵니다.
    if (SITE_MODE === 'admin') {
      return `
      <section class="panel auth-card">
        <span class="eyebrow">${icons.sparkle} 관리자 사이트</span>
        <h2>최고관리자(대표)${admin ? ` · ${esc(admin.name)}` : ''} 로그인</h2>
        <p class="tiny muted">
          이 사이트는 <strong>최고관리자(대표) 전용</strong>입니다 — 신규 계약 접수 · 도급가 · 매출 · 청소 매뉴얼을 관리합니다.
          부관리자 · 관리팀 · 고객사는 이 주소로 들어올 수 없습니다.
        </p>
        <p class="tiny muted">
          <strong>등록된 폰 · PC 에서만</strong> 들어올 수 있습니다. 처음 한 번은 이 기기가 대표 기기로 등록되고,
          새 기기는 등록된 기기에서 [기기 잠금] → 1회용 등록 코드를 받아 넣습니다.
        </p>
        <form class="form" id="admin-login" style="margin-top:14px" novalidate>
          <div class="field">
            <label for="a-phone">전화번호</label>
            <input class="input" id="a-phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="010-0000-0000" value="${esc(state.loginPhone || '')}">
          </div>
          <div class="field">
            <label for="a-password">비밀번호</label>
            <input class="input" id="a-password" type="password" autocomplete="current-password" placeholder="비밀번호">
            <div class="inline-actions"><button class="link-btn link-btn--dark" type="button" data-show-password="a-password" aria-label="비밀번호 보기">보기</button></div>
          </div>
          <div class="field">
            <label for="a-device-code">기기 등록 코드 <span class="tiny muted">(새 폰 · PC 만)</span></label>
            <input class="input" id="a-device-code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6"
                   placeholder="6자리" value="">
            <span class="field__hint">이미 등록된 기기는 비워 두세요. 새 기기는 등록된 기기에서 [기기 잠금] → 코드 발급(10분).</span>
          </div>
          ${state.loginError ? `<p class="field__error">${esc(state.loginError)}</p>` : ''}
          <button class="btn btn--primary btn--block" type="submit">관리자 로그인</button>
        </form>
      </section>`;
    }
    return `
      <section class="panel auth-card">
        <span class="eyebrow">${icons.sparkle} 관리자</span>
        <h2>최고관리자(대표)${admin ? ` · ${esc(admin.name)}` : ''} 로그인</h2>
        <p class="tiny muted">
          <strong>최고관리자(대표)</strong>는 전화번호와 비밀번호로,
          <strong>부관리자(본부장)</strong>은 팀장 고유코드까지 함께 입력해 입장합니다.
          부관리자(본부장)는 <strong>모든 현장</strong>의 청소공정 · 보고 · 일정 · 민원 · 비품 요청과
          <strong>직원 평가(100점 · 등급)</strong>를 봅니다.
          고객 계약금 · 수수료 · 청구 · 고객 개인정보 · 계약서 · 견적서는 대표만 봅니다.
          비밀번호가 기억나지 않으면 대표가 <strong>직원 계정 → 수정</strong>에서 새 비밀번호를 정해 줄 수 있습니다.
        </p>
        <form class="form" id="admin-login" style="margin-top:14px" novalidate>
          <div class="field">
            <label for="a-phone">전화번호</label>
            <input class="input" id="a-phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="010-0000-0000" value="${esc(state.loginPhone || '')}">
            <span class="field__hint">010-4994-1638 처럼 넣으시면 됩니다. (+82가 붙어도 같은 번호로 봅니다)</span>
          </div>
          <div class="field">
            <label for="a-password">비밀번호</label>
            <input class="input" id="a-password" type="password" autocomplete="current-password" placeholder="비밀번호">
            <div class="inline-actions"><button class="link-btn link-btn--dark" type="button" data-show-password="a-password" aria-label="비밀번호 보기">보기</button></div>
          </div>
          <div class="field">
            <label for="a-code">팀장 고유코드 <span class="tiny muted">(본부장만)</span></label>
            <input class="input" id="a-code" type="text" autocomplete="off" spellcheck="false" placeholder="예: TL-0000" maxlength="12" value="${esc(state.loginCode || '')}">
          </div>
          ${state.loginError ? `<p class="field__error">${esc(state.loginError)}</p>` : ''}
          <button class="btn btn--primary btn--block" type="submit">관리자 로그인</button>
        </form>
        ${
          admin
            ? `<details class="demo-panel">
                 <summary>데모 계정 (대표 · 본부장)</summary>
                 <div class="demo-panel__body">
                   <div class="demo-row">
                     <div><strong>대표 · ${esc(admin.name)}</strong><span>${esc(admin.phone)} / ${esc(admin.password)}</span></div>
                     <button class="link-btn" type="button" data-fill-admin="${esc(admin.phone)}|${esc(admin.password)}|">입력</button>
                   </div>
                   </div>
               </details>`
            : ''
        }
      </section>

      <section class="panel">
        <div class="section-head"><h2>관리자 화면에서 하는 일</h2></div>
        <div class="steps">
          <div class="step"><span class="step__num">1</span><div><strong>1회용 청소코드 발급</strong><span>고객사 현장별로 코드를 만들어 문자로 전달합니다.</span></div></div>
          <div class="step"><span class="step__num">2</span><div><strong>사용 여부 확인</strong><span>고객이 입장하며 쓴 코드는 ‘사용 완료’로 바뀝니다.</span></div></div>
          <div class="step"><span class="step__num">3</span><div><strong>팀장 고유코드 관리</strong><span>팀장별 코드를 재발급하거나 계정을 중지합니다.</span></div></div>
        </div>
      </section>
    `;
  }

  /** 업종 드롭다운 — 목록(4개 + 학원 · 건물관리 · 공유오피스 · 어린이집 · 기타)을 그대로 그립니다. */
  function categoryOptionList(selected = '') {
    return Object.entries(CATEGORY_META)
      .map(([key, meta]) => `<option value="${esc(key)}"${key === selected ? ' selected' : ''}>${esc(meta.label)}</option>`)
      .join('');
  }

  /** ‘기타 (직접 입력)’ 업종이면 같은 폼의 이름 입력칸을 엽니다(v2.16.3). */
  function syncCustomCategoryField(select, keepText = '') {
    if (!select) return;
    const form = select.closest('form') || container;
    const field = form ? form.querySelector('[data-custom-category]') : null;
    if (!field) return;
    const isCustom = select.value === CUSTOM_CATEGORY_KEY;
    field.hidden = !isCustom;
    const input = field.querySelector('[data-custom-category-input]');
    if (!input) return;
    if (!isCustom) {
      input.value = '';
      return;
    }
    if (keepText && !input.value) input.value = keepText;
  }

  function newSitePanelTemplate(leaders) {
    const newSite = state.newSite || { quote: [], deepClean: [] };
    const photoRow = (key, label, hint) => `
      <div class="field">
        <label>${label}</label>
        <div class="new-site-photos" data-new-photos="${key}">
          ${(newSite[key] || [])
            .map((photo) => `<img src="${esc(photo.thumb || photo.dataUrl || '')}" alt="${esc(label)}" decoding="async">`)
            .join('')}
          <label class="new-site-photos__add">
            <span>+</span>
            <input type="file" accept="image/*" multiple hidden data-new-baseline="${key}">
          </label>
        </div>
        <span class="field__hint">${hint}</span>
      </div>`;

    const categoryOptions = categoryOptionList();

    return `
      <details class="settings new-site" ${state.newSiteOpen ? 'open' : ''}>
        <summary>+ 새 현장 등록</summary>
        <div class="settings__body">
          <form class="form" id="new-site-form" novalidate>
            <div class="field">
              <label for="ns-name">현장명 · 상호 <span class="req">*</span></label>
              <input class="input" id="ns-name" type="text" placeholder="예: 한빛테크 목동사옥" maxlength="60">
            </div>
            <div class="field">
              <label for="ns-category">업종</label>
              <select class="select" id="ns-category" data-category-select>${categoryOptions}</select>
            </div>
            <div class="field" data-custom-category hidden>
              <label for="ns-category-custom">업종명 (직접 입력)</label>
              <input class="input" id="ns-category-custom" type="text" maxlength="40" placeholder="예: 유품정리 · 방역 · 특수청소" data-custom-category-input>
              <span class="field__hint">목록에 없는 업종은 여기에 적어 주세요. 적은 이름 그대로 저장됩니다.</span>
            </div>
            <div class="field">
              <label for="ns-address">주소</label>
              <input class="input" id="ns-address" type="text" placeholder="예: 서울시 양천구 목동서로 100, 6층" maxlength="120">
            </div>
            <div class="field coord-field" data-ns-coord-block>
              <label>업장 좌표 <span class="tiny muted">(현장도착 GPS 확인 기준 · 선택)</span></label>
              <p class="field__hint" data-ns-coord-status>주소로 찾거나 지도에서 지정해 두면, 팀장이 [현장도착(GPS)]를 누를 때 이 자리 기준으로 확인됩니다.</p>
              <div class="field-row">
                <div class="field">
                  <label for="ns-lat">위도</label>
                  <input class="input" id="ns-lat" inputmode="decimal" data-ns-lat placeholder="예: 37.514529">
                </div>
                <div class="field">
                  <label for="ns-lng">경도</label>
                  <input class="input" id="ns-lng" inputmode="decimal" data-ns-lng placeholder="예: 126.866817">
                </div>
              </div>
              <input type="hidden" data-ns-coord-source value="">
              <div class="btn-row btn-row--stack">
                <button class="btn btn--quiet btn--sm" type="button" data-ns-geocode>주소로 좌표 찾기</button>
                <button class="btn btn--quiet btn--sm" type="button" data-ns-here>현재 위치로 찾기</button>
                <button class="btn btn--ghost btn--sm" type="button" data-ns-map>지도에서 지정</button>
              </div>
            </div>
            <div class="field-row">
              <div class="field">
                <label for="ns-biz">사업자번호</label>
                <input class="input" id="ns-biz" type="text" inputmode="numeric" placeholder="000-00-00000" maxlength="20">
              </div>
              <div class="field">
                <label for="ns-ceo">대표자</label>
                <input class="input" id="ns-ceo" type="text" placeholder="예: 홍길동" maxlength="40">
              </div>
            </div>
            <div class="field">
              <label for="ns-tax">세금계산서 이메일</label>
              <input class="input" id="ns-tax" type="email" inputmode="email" placeholder="예: name@company.com" maxlength="60">
            </div>
            <div class="field">
              <label for="ns-contact">담당자명</label>
              <input class="input" id="ns-contact" type="text" placeholder="예: 홍길동 대표" maxlength="40">
            </div>

            <p class="details-head">계약 정보 (관리자 전용 · 선택)</p>
            <div class="field-row">
              <div class="field">
                <label for="ns-contract-amount">계약금(원)</label>
                <input class="input" id="ns-contract-amount" type="number" inputmode="numeric" min="0" step="1000" placeholder="예: 2200000">
              </div>
              <div class="field">
                <label for="ns-subcontract-amount">도급금액(원)</label>
                <input class="input" id="ns-subcontract-amount" type="number" inputmode="numeric" min="0" step="1000" placeholder="예: 1430000">
              </div>
            </div>
            <div class="field-row">
              <div class="field">
                <label for="ns-fee-amount">수수료(원)</label>
                <input class="input" id="ns-fee-amount" type="number" inputmode="numeric" min="0" step="1000" placeholder="예: 110000">
              </div>
              <div class="field">
                <label for="ns-contract-date">계약일</label>
                <input class="input" id="ns-contract-date" type="date">
              </div>
            </div>
            <div class="field-row">
              <div class="field">
                <label for="ns-start-date">업장 시작일(계약서)</label>
                <input class="input" id="ns-start-date" type="date">
              </div>
              <div class="field">
                <label for="ns-end-date">계약 종료일</label>
                <input class="input" id="ns-end-date" type="date">
              </div>
            </div>
            <div class="field">
              <label for="ns-billing-day">청구일</label>
              <input class="input" id="ns-billing-day" type="text" maxlength="20" placeholder="예: 매월 10일">
            </div>
            <div class="field">
              <label>정기 휴무 요일</label>
              <div class="chips">
                ${SCHEDULE_DAYS.filter((day) => day.key !== 'daily')
                  .map((day) => `<label class="chip chip--check"><input type="checkbox" data-ns-off-day="${esc(day.key)}"> ${esc(day.label)}</label>`)
                  .join('')}
              </div>
              <span class="field__hint">체크한 요일은 일정에서 빠집니다.</span>
            </div>
            <div class="field">
              <label for="ns-off-dates">특정 휴무일</label>
              <input class="input" id="ns-off-dates" type="text" maxlength="400" placeholder="예: 2026-12-25, 2027-01-01">
              <span class="field__hint">쉼표로 구분해 적으면 그 날은 일정에서 빠집니다.</span>
            </div>
            <div class="field">
              <label for="ns-contract-note">비고</label>
              <textarea class="textarea" id="ns-contract-note" rows="2" maxlength="300" placeholder="예: 월 단위 청구 · 부가세 별도"></textarea>
            </div>

            <p class="details-head">직원용 현장 정보 (팀장 화면에 표시)</p>
            <div class="field">
              <label for="ns-process">청소 공정</label>
              <textarea class="textarea" id="ns-process" rows="3" placeholder="예: 책상 먼지 → 회의실 → 탕비실 → 화장실 → 바닥 → 유리"></textarea>
            </div>
            <div class="field">
              <label for="ns-access-method">출입방법</label>
              <textarea class="textarea" id="ns-access-method" rows="2" placeholder="예: 출근 전 07:00~08:30 · 관리사무소에서 카드 수령"></textarea>
            </div>
            <div class="field-row">
              <div class="field">
                <label for="ns-trash-location">쓰레기 배출위치</label>
                <textarea class="textarea" id="ns-trash-location" rows="2" placeholder="예: 5층 화장실 옆 분리수거함"></textarea>
              </div>
              <div class="field">
                <label for="ns-parking-method">주차방법</label>
                <textarea class="textarea" id="ns-parking-method" rows="2" placeholder="예: 지하 1층 30분 무료"></textarea>
              </div>
            </div>
            <div class="field">
              <label>담당 팀장</label>
              <div class="check-list check-list--compact">
                ${
                  leaders.length
                    ? leaders
                        .map(
                          (leader) => `
                          <label class="check-item">
                            <input type="checkbox" data-new-leader="${esc(leader.id)}">
                            <span>${esc(leader.name)} ${esc(leader.title || '팀장')}</span>
                          </label>`,
                        )
                        .join('')
                    : '<p class="tiny muted">등록된 팀장이 없습니다.</p>'
                }
              </div>
            </div>
            ${photoRow('quote', '① 첫 견적 사진 (오염 상태)', `지금 상태 그대로를 남깁니다. 나중에 고객이 비교해 볼 수 있습니다. 단계당 최대 ${MAX_BASELINE_PHOTOS}장.`)}
            ${photoRow('deepClean', '② 첫 청소 사진 (대청소)', `첫 대청소 완료 후 사진입니다. 단계당 최대 ${MAX_BASELINE_PHOTOS}장.`)}
            ${state.newSiteError ? `<p class="field__error">${esc(state.newSiteError)}</p>` : ''}
            <button class="btn btn--primary btn--block" type="submit">현장 저장</button>
            <p class="hint">저장하면 현장 카드가 생기고 바로 1회용 청소코드를 발급할 수 있습니다.</p>
          </form>
        </div>
      </details>`;
  }

  /* ---------------- dashboard ---------------- */

  function baselineAdminTemplate(site) {
    const baseline = site.baseline || {};
    const stage = (key, label, record) => {
      const count = (record && record.photos ? record.photos.length : 0);
      const full = count >= MAX_BASELINE_PHOTOS;
      return `
      <div class="baseline-row">
        <div class="baseline-row__who">
          <strong>${label}</strong>
          <span>${record && record.date ? formatStamp(record.date) : '날짜 미등록'} · ${count}/${MAX_BASELINE_PHOTOS}장</span>
        </div>
        <div class="baseline-row__thumbs">
          ${((record && record.photos) || [])
            .slice(0, 3)
            .map((photo) => `<img src="${esc(store.photoThumbUrl(photo))}" alt="${esc(photo.caption || label)}" loading="lazy" decoding="async">`)
            .join('')}
          ${count > 3 ? `<span class="baseline-row__more">+${count - 3}</span>` : ''}
        </div>
        ${
          full
            ? `<span class="link-btn baseline-row__add is-full">${MAX_BASELINE_PHOTOS}장 모두 등록</span>`
            : `<label class="link-btn baseline-row__add">
                 사진 추가 (${MAX_BASELINE_PHOTOS - count}장 가능)
                 <input type="file" accept="image/*" multiple hidden data-baseline-input="${key}" data-site-id="${esc(site.id)}">
               </label>`
        }
      </div>`;
    };
    return `
      <div class="baseline-admin">
        ${stage('quote', '① 첫 견적 · 오염 상태', baseline.quote)}
        ${stage('deepClean', '② 첫 청소 · 대청소', baseline.deepClean)}
      </div>`;
  }

  /* ---------------- contract · field ops (admin only) ---------------- */

  function revenueSummaryTemplate(summary, billing = null) {
    const { rows, totals } = summary;
    const bill = billing || null;
    return `
      <section class="panel rev-panel" data-revenue-summary>
        <div class="section-head">
          <h2>전체 매출 정리</h2>
          <p>${totals.sites}개 현장 합계</p>
        </div>
        <div class="rev-totals">
          <div><span>계약금 합계</span><strong data-revenue-total="contractAmount">${esc(fmtWon(totals.contractAmount))}</strong></div>
          <div><span>도급액 합계</span><strong data-revenue-total="subcontractAmount">${esc(fmtWon(totals.subcontractAmount))}</strong></div>
          <div><span>수수료 합계</span><strong data-revenue-total="feeAmount">${esc(fmtWon(totals.feeAmount))}</strong></div>
          <div class="rev-totals__net"><span>순수 매출금 합계</span><strong data-revenue-total="netProfit">${esc(fmtWon(totals.netProfit))}</strong></div>
        </div>
        ${
          bill
            ? `<p class="details-head" style="margin:14px 0 6px">${esc(bill.monthLabel)} — 계약 매출 · 청구 · 입금 · 미수금</p>
               <div class="rev-totals rev-totals--billing" data-revenue-billing>
                 <div><span>계약 매출 (월)</span><strong data-revenue-billing="contract">${esc(fmtWon(bill.contractMonthly))}</strong></div>
                 <div><span>청구 합계</span><strong data-revenue-billing="invoiced">${esc(fmtWon(bill.invoicedTotal))}</strong></div>
                 <div><span>입금 완료</span><strong data-revenue-billing="paid">${esc(fmtWon(bill.paidTotal))}</strong></div>
                 <div class="rev-totals__unpaid"><span>미수금</span><strong data-revenue-billing="unpaid">${esc(fmtWon(bill.unpaidTotal))}</strong></div>
               </div>
               <p class="hint" style="margin-top:8px">
                 계약 매출은 월 계약금, 청구 합계는 이 달 청구서(예정 포함), 입금 완료는 실입금, 미수금은 납기 지난 금액과 아직 안 받은 금액입니다.
                 건별 처리는 아래 <strong>「청구 · 입금 · 미수금」</strong>에서 합니다.
               </p>`
            : ''
        }
        <div class="rev-table">
          <div class="rev-row rev-row--head" role="row">
            <span>고객사 · 현장</span><span>계약금</span><span>도급액</span><span>수수료</span><span>순수 매출</span>
          </div>
          ${rows
            .map(
              (row) => `
                <div class="rev-row" role="row" data-revenue-row="${esc(row.siteId)}">
                  <span class="rev-name"><strong>${esc(row.clientName)}</strong><em>${esc(row.name)} · ${esc(row.code)}</em></span>
                  <span data-rev-field="contractAmount">${esc(fmtNumber(row.contractAmount))}</span>
                  <span data-rev-field="subcontractAmount">${esc(fmtNumber(row.subcontractAmount))}</span>
                  <span data-rev-field="feeAmount">${esc(fmtNumber(row.feeAmount))}</span>
                  <span class="rev-net" data-rev-field="netProfit">${row.netProfit < 0 ? '-' : ''}${esc(fmtNumber(row.netProfit))}</span>
                </div>`,
            )
            .join('')}
        </div>
        <p class="hint">단위: 원. 순수 매출금 = 계약금 − 도급금액 − 수수료. 아래 현장 카드에서 금액을 바꾸면 이 합계도 함께 다시 계산됩니다.</p>
      </section>`;
  }

  function siteMoneyLine(site) {
    const contract = site.contract || {};
    const net = netProfit(contract);
    return `
      <div class="site-money" data-site-money="${esc(site.id)}">
        <span>계약금 <strong>${esc(fmtWon(contract.contractAmount))}</strong></span>
        <span>도급 <strong>${esc(fmtWon(contract.subcontractAmount))}</strong></span>
        <span>수수료 <strong>${esc(fmtWon(contract.feeAmount))}</strong></span>
        <span class="site-money__net">순수 매출 <strong>${esc(fmtWon(net))}</strong></span>
      </div>`;
  }

  /**
   * 업장 하나의 연결 줄 — 견적 · 고객 계약 · 팀장 계약 · 보고가 업장 id 하나로 이어져 있음을 보여 줍니다.
   * 값이 없는 칸은 '없음'으로 두고, 실제로 연결된 것만 링크처럼 보여 줍니다.
   */
  function siteLinksBlockTemplate(link) {
    if (!link) return '';
    const quote = link.quote;
    const contract = link.contract;
    const staff = link.staffContracts || [];
    const quoteStatus = quote ? (QUOTE_STATUS[quote.status] || {}).label || '' : '';
    const contractStatus = contract ? (AGREEMENT_STATUS[contract.status] || {}).label || '' : '';
    const room = (link.site && link.site.room) || {};
    const roomLabel = room.status === 'active' ? '운영 중' : room.status === 'ended' ? '종료' : '없음';
    const history = (link.history || []).slice(0, 4);
    // 이력 값 보기 — 숫자면 천 단위, 글이면 앞부분만(스크롤 길어짐 방지).
    const showValue = (value) => {
      const text = String(value ?? '');
      if (/^-?\d+$/.test(text)) return fmtNumber(text);
      return text.length > 30 ? `${text.slice(0, 30)}…` : text;
    };
    return `
      <div class="site-links" data-site-links="${esc(link.site ? link.site.id : '')}">
        <p class="details-head">연결 정보 (업장 기준)</p>
        <div class="site-links__grid">
          <span><em>견적</em><strong>${quote ? `${esc(quote.no)} · ${esc(quoteStatus)}` : '없음'}</strong></span>
          <span><em>고객 계약</em><strong>${contract ? `${esc(contract.no)} · ${esc(contractStatus)}` : '없음'}</strong></span>
          <span><em>업장 관리방</em><strong>${esc(roomLabel)}${room.createdAt ? ` · ${esc(String(room.createdAt).slice(0, 10))} 생성` : ''}</strong></span>
          <span><em>서명 증빙</em><strong>${contract && contract.signatureAudit && contract.signatureAudit.hash ? `${esc(contract.signatureAudit.name || '고객')} · ${esc(String(contract.signatureAudit.at || '').slice(0, 10))} · ${esc(contract.docHash ? contract.docHash.slice(0, 8) : '')}…` : contract ? '미서명' : '없음'}</strong></span>
          <span><em>팀장 계약</em><strong>${staff.length ? staff.map((row) => `${esc(row.name)} ${esc(row.no)}`).join(' / ') : '없음'}</strong></span>
          <span><em>보고</em><strong>${link.reportTotal}건${link.reportPending ? ` · 확인 대기 ${link.reportPending}` : ''}</strong></span>
        </div>
        ${contract ? `<div class="btn-row" style="margin-top:8px"><button class="btn btn--quiet btn--sm" type="button" data-open-agreement="${esc(contract.id)}">계약서 열기 · ${esc(contractStatus)}</button></div>` : ''}
        ${link.lastReport ? `<p class="tiny muted">최근 보고 ${esc(link.lastReport.date)} ${esc(link.lastReport.time || '')} · ${esc(link.lastReport.leader)}</p>` : ''}
        ${
          history.length
            ? `<details class="site-history">
                 <summary>최근 변경 이력 ${esc(String((link.history || []).length))}건</summary>
                 <ul class="site-history__list">
                   ${history
                     .map(
                       (row) => `<li>
                         <span class="site-history__when">${esc(String(row.at).slice(0, 16).replace('T', ' '))}</span>
                         <span class="site-history__what"><strong>${esc(row.sourceLabel || '')}</strong> ${esc(row.action)}</span>
                         ${row.note ? `<span class="site-history__note">${esc(row.note)}</span>` : ''}
                         ${(row.changes || [])
                           .slice(0, 4)
                           .map(
                             (change) => `<span class="site-history__note">· ${esc(change.field)}: ${esc(showValue(change.from))} → <strong>${esc(showValue(change.to))}</strong></span>`,
                           )
                           .join('')}
                       </li>`,
                     )
                     .join('')}
                 </ul>
               </details>`
            : '<p class="hint">아직 기록된 변경 이력이 없습니다.</p>'
        }
      </div>`;
  }

  function siteDetailsTemplate(site, link) {
    const id = esc(site.id);
    const contract = site.contract || {};
    const ops = site.ops || {};
    const net = netProfit(contract);
    const amountField = (key, label, value) => `
      <div class="field">
        <label for="sd-${key}-${id}">${label}</label>
        <input class="input" id="sd-${key}-${id}" type="number" inputmode="numeric" min="0" step="1000"
               value="${esc(value)}" data-contract-field="${key}">
      </div>`;
    const opsField = (key, label, value, rows) => `
      <div class="field">
        <label for="so-${key}-${id}">${label}</label>
        <textarea class="textarea" id="so-${key}-${id}" rows="${rows || 2}"
                  data-ops-field="${key}">${esc(value)}</textarea>
      </div>`;

    return `
      <details class="settings site-details" data-site-details="${id}" ${state.openDetails === site.id ? 'open' : ''}>
        <summary>계약 · 운영 정보 관리</summary>
        <div class="settings__body">
          <div class="rev-mini">
            <span>계약일 <strong>${contract.contractDate ? esc(contract.contractDate) : '미등록'}</strong></span>
            <span>청구 <strong>${esc(contract.billingDay || '미등록')}</strong></span>
            <span>순수 매출 <strong data-net-profit-view="${id}">${esc(fmtWon(net))}</strong></span>
          </div>
          <form class="form" data-site-details-form="${id}" novalidate>
            <p class="details-head">업종</p>
            <div class="field">
              <label for="sd-category-${id}">업종</label>
              <select class="select" id="sd-category-${id}" data-site-field="category" data-category-select>${categoryOptionList(site.category)}</select>
            </div>
            <div class="field" data-custom-category ${site.category === CUSTOM_CATEGORY_KEY ? '' : 'hidden'}>
              <label for="sd-category-custom-${id}">업종명 (직접 입력)</label>
              <input class="input" id="sd-category-custom-${id}" type="text" maxlength="40"
                     value="${esc(site.categoryLabel || '')}" placeholder="예: 유품정리 · 방역 · 특수청소"
                     data-site-field="categoryLabel" data-custom-category-input>
              <span class="field__hint">목록에 없는 업종은 여기에 적어 주세요. 적은 이름 그대로 저장됩니다.</span>
            </div>
            <p class="details-head">계약 정보 (관리자 전용)</p>
            <div class="field-row">
              ${amountField('contractAmount', '계약금(원)', contract.contractAmount)}
              ${amountField('subcontractAmount', '도급금액(원)', contract.subcontractAmount)}
            </div>
            <div class="field-row">
              ${amountField('feeAmount', '수수료(원)', contract.feeAmount)}
              <div class="field">
                <label for="sd-net-${id}">순수 매출금 (자동 계산)</label>
                <input class="input" id="sd-net-${id}" type="text" value="${esc(fmtWon(net))}"
                       data-net-profit readonly aria-readonly="true">
              </div>
            </div>
            <div class="field-row">
              <div class="field">
                <label for="sd-date-${id}">계약일</label>
                <input class="input" id="sd-date-${id}" type="date" value="${esc(contract.contractDate)}"
                       data-contract-field="contractDate">
              </div>
              <div class="field">
                <label for="sd-billing-${id}">청구일</label>
                <input class="input" id="sd-billing-${id}" type="text" maxlength="20" placeholder="예: 매월 10일"
                       value="${esc(contract.billingDay)}" data-contract-field="billingDay">
              </div>
            </div>
            <div class="field">
              <label for="sd-note-${id}">비고</label>
              <textarea class="textarea" id="sd-note-${id}" rows="2" maxlength="300"
                        data-contract-field="note">${esc(contract.note)}</textarea>
            </div>

            <p class="details-head">기간 · 휴무 (고객사 · 담당팀 화면에도 표시)</p>
            <div class="field-row">
              <div class="field">
                <label for="sd-start-${id}">업장 시작일(계약서)</label>
                <input class="input" id="sd-start-${id}" type="date" value="${esc(site.startDate || '')}"
                       data-site-field="startDate">
              </div>
              <div class="field">
                <label for="sd-end-${id}">계약 종료일</label>
                <input class="input" id="sd-end-${id}" type="date" value="${esc(contract.endDate || '')}"
                       data-contract-field="endDate">
              </div>
            </div>
            <div class="field-row">
              <div class="field">
                <label for="sd-manage-${id}">관리 시작일 (현재 담당팀)</label>
                <input class="input" id="sd-manage-${id}" type="date" value="${esc(site.manageStartDate || '')}"
                       data-site-field="manageStartDate">
                <span class="field__hint">담당팀이 바뀌면 새 시작일로 고쳐 주세요. 변경 이력에 남습니다.</span>
              </div>
              <div class="field">
                <label>담당 ${esc(site.managerRole || '팀장')}</label>
                <input class="input" type="text" value="${esc(site.manager || '미지정')}" readonly aria-readonly="true">
              </div>
            </div>
            <div class="field">
              <label>정기 휴무 요일</label>
              <div class="chips">
                ${SCHEDULE_DAYS.filter((day) => day.key !== 'daily')
                  .map((day) => `<label class="chip chip--check"><input type="checkbox" data-off-day="${esc(day.key)}"
                    ${(siteSchedule(site).offDays || []).includes(day.key) ? 'checked' : ''}> ${esc(day.label)}</label>`)
                  .join('')}
              </div>
              <span class="field__hint">체크한 요일에는 일정이 만들어지지 않습니다(보강 등 특정 날짜 일정은 그대로 등록 가능).</span>
            </div>
            <div class="field">
              <label for="sd-offdates-${id}">특정 휴무일</label>
              <input class="input" id="sd-offdates-${id}" type="text" maxlength="400"
                     placeholder="예: 2026-12-25, 2027-01-01"
                     value="${esc((siteSchedule(site).offDates || []).join(', '))}"
                     data-off-dates>
              <span class="field__hint">쉼표로 구분해 여러 날을 적을 수 있습니다. 그 날은 일정에서 빠집니다.</span>
            </div>

            <p class="details-head">직원용 현장 정보 (팀장 화면에 표시)</p>
            ${opsField('process', '청소 공정', ops.process, 3)}
            ${processPresetFieldHtml({ editable: true })}
            ${opsField('accessMethod', '출입방법', ops.accessMethod, 2)}
            <div class="field-row">
              ${opsField('trashLocation', '쓰레기 배출위치', ops.trashLocation, 2)}
              ${opsField('parkingMethod', '주차방법', ops.parkingMethod, 2)}
            </div>
            <button class="btn btn--primary btn--sm" type="submit">계약 · 운영 정보 저장</button>
            <p class="hint">도급금액은 팀장(현장) 화면에 표시됩니다. 계약금 · 수수료 · 순수 매출은 관리자만 볼 수 있습니다.</p>
          </form>
          ${siteLinksBlockTemplate(link)}
          ${siteSurveyBlockTemplate(site)}
        </div>
      </details>`;
  }

  /* ---------------- 4단계 — 업장 인수인계 · 팀장 배정 (기획서 10·11장) ---------------- */

  function handoverInput(id, key, label, value, options = {}) {
    const inputId = `${id}-${key.replace(/\./g, '-')}`;
    const rows = Number(options.rows) || 0;
    const max = Number(options.max) || (rows ? 300 : 120);
    if (rows > 0) {
      return `<div class="field">
        <label for="${esc(inputId)}">${esc(label)}</label>
        <textarea class="textarea" id="${esc(inputId)}" rows="${rows}" maxlength="${max}"
                  data-handover-field="${esc(key)}" placeholder="${esc(options.placeholder || '')}">${esc(value)}</textarea>
      </div>`;
    }
    return `<div class="field">
      <label for="${esc(inputId)}">${esc(label)}</label>
      <input class="input" id="${esc(inputId)}" type="${options.type || 'text'}"
             ${options.type === 'number' ? 'inputmode="numeric" min="0" step="1000"' : ''}
             value="${esc(value)}" maxlength="${max}"
             data-handover-field="${esc(key)}" placeholder="${esc(options.placeholder || '')}">
    </div>`;
  }

  function siteAssignmentsBlock(site) {
    const rows = site.assignments || [];
    if (!rows.length) return '<p class="tiny muted">아직 보낸 배정 요청이 없습니다.</p>';
    return `<ul class="assign-list" data-site-assignments="${esc(site.id)}">
      ${rows
        .map((row) => {
          const status = ASSIGN_STATUS[row.status] || ASSIGN_STATUS.pending;
          return `<li class="assign-row" data-site-assignment="${esc(row.id)}" data-assignment-status="${esc(row.status)}">
            <div class="assign-row__who">
              <strong>${esc(row.leaderName)} ${esc(row.leaderTitle || '')}</strong>
              <span>도급 ${esc(fmtWon(row.amount))} · ${esc(row.payDay || '15')}일 지급 · 인수인계 v${esc(String(row.handoverVersion || 0))}</span>
              <span class="tiny muted">보냄 ${esc(String(row.sentAt || '').slice(0, 16).replace('T', ' '))}${
                row.decisionAt ? ` · 응답 ${esc(String(row.decisionAt).slice(0, 16).replace('T', ' '))}` : ''
              }</span>
              ${row.rejectReason ? `<span class="tiny muted">거절 사유: ${esc(row.rejectReason)}</span>` : ''}
              ${row.contractId ? `<span class="tiny muted">도급계약서 ${esc(row.contractNo || '')}${row.confirmedAt ? ' · 서명 완료 — 담당 확정' : ' · 서명 대기'}</span>` : ''}
            </div>
            <div class="assign-row__right">
              <span class="badge ${status.badge}">${esc(status.label)}</span>
              ${row.contractId ? `<button class="link-btn" type="button" data-open-staff="${esc(row.contractId)}">계약서</button>` : ''}
              ${row.status === 'pending' ? `<button class="link-btn" type="button" data-assign-cancel="${esc(row.id)}" data-assign-site="${esc(site.id)}">철회</button>` : ''}
            </div>
          </li>`;
        })
        .join('')}
    </ul>`;
  }

  /**
   * 업장 카드 안의 인수인계 · 팀장 배정 상자.
   *  대표가 인수인계를 저장하고 → 도급조건을 담아 [팀장 배정 요청]을 보냅니다.
   */
  function siteHandoverPanelTemplate(site, leaders) {
    const id = `ho-${site.id}`;
    const h = site.handover || {};
    const secret = site.secret || {};
    const latest = (site.assignments || [])[0] || null;
    const latestStatus = latest ? ASSIGN_STATUS[latest.status] || ASSIGN_STATUS.pending : null;
    const catalog = handoverPhotoCatalog(site);
    const picked = new Set((h.photos || []).map((row) => `${row.group}:${row.index}`));
    const payAmount = (h.pay && h.pay.amount) || (site.contract && site.contract.subcontractAmount) || '';
    const paid = h.pay || {};
    const confirmed = h.confirmed || {};
    return `
      <details class="settings site-handover" data-site-handover="${esc(site.id)}" ${state.openHandover === site.id ? 'open' : ''}>
        <summary>인수인계 · 팀장 배정${h.version ? ` (v${esc(String(h.version))})` : ' (미등록)'}</summary>
        <div class="settings__body">
          <div class="rev-mini">
            <span>인수인계 <strong>${h.version ? `v${esc(String(h.version))}` : '미등록'}</strong></span>
            <span>저장 <strong>${h.updatedAt ? esc(String(h.updatedAt).slice(0, 16).replace('T', ' ')) : '-'}</strong></span>
            <span>팀장 배정 <strong>${latest ? `${esc(latestStatus.label)} · ${esc(latest.leaderName)}` : '요청 전'}</strong></span>
          </div>
          <form class="form" data-handover-form="${esc(site.id)}" novalidate>
            <p class="details-head">현장 · 출입</p>
            ${handoverInput(id, 'address', '현장 주소', h.address || site.address, { placeholder: '예: 서울 양천구 목동서로 100, 6층' })}
            <div class="field-row">
              <div class="field">
                <label for="${esc(id)}-accessType">출입 방식</label>
                <select class="input" id="${esc(id)}-accessType" data-handover-field="accessType">
                  <option value="">선택</option>
                  ${HANDOVER_ACCESS_TYPES.map(
                    (row) => `<option value="${esc(row.key)}"${h.accessType === row.key ? ' selected' : ''}>${esc(row.label)}</option>`,
                  ).join('')}
                </select>
              </div>
              ${handoverInput(id, 'accessHours', '출입 가능 시간', h.accessHours, { placeholder: '예: 평일 18:30 이후' })}
            </div>
            ${handoverInput(id, 'accessMethod', '출입 방법 · 시건장치', h.accessMethod, { rows: 2, placeholder: '예: 공동현관 #1234 → 6층 카드키' })}
            <div class="field-row">
              ${handoverInput(id, 'accessContact', '출입 담당자', h.accessContact)}
              ${handoverInput(id, 'accessNote', '출입 주의사항', h.accessNote)}
            </div>
            <p class="details-head">경비실 · 관리실</p>
            <div class="field-row">
              ${handoverInput(id, 'guardDesk', '경비실 · 관리실 안내', h.guardDesk, { placeholder: '예: 1층 경비실 24시간' })}
              ${handoverInput(id, 'guardContact', '관리실 연락처', h.guardContact)}
            </div>
            <p class="details-head">주차</p>
            <div class="field-row">
              ${handoverInput(id, 'parking', '주차 안내', h.parking, { placeholder: '예: 지하 2층 방문 주차 2대' })}
              ${handoverInput(id, 'parkingNote', '주차 위치 · 비용', h.parkingNote)}
            </div>
            <p class="details-head">쓰레기 · 분리수거</p>
            <div class="field-row">
              ${handoverInput(id, 'trashLocation', '배출 위치', h.trashLocation)}
              ${handoverInput(id, 'trashTime', '배출 시간', h.trashTime)}
            </div>
            <label class="check-item">
              <input type="checkbox" data-handover-field="trashSeparate"${h.trashSeparate !== false ? ' checked' : ''}>
              <span>분리수거 실시</span>
            </label>
            <div class="field-row">
              ${handoverInput(id, 'trashFood', '음식물 쓰레기', h.trashFood)}
              ${handoverInput(id, 'trashNote', '폐기물 관련 사항', h.trashNote)}
            </div>
            <p class="details-head">청소도구 · 비품 · 시설</p>
            <div class="field-row">
              ${handoverInput(id, 'storageTools', '청소도구 보관 위치', h.storageTools)}
              ${handoverInput(id, 'storageSupplies', '비품 보관 위치', h.storageSupplies)}
            </div>
            <div class="field-row">
              ${handoverInput(id, 'facilityWater', '물 사용', h.facilityWater)}
              ${handoverInput(id, 'facilityPower', '전기 사용', h.facilityPower)}
            </div>
            ${handoverInput(id, 'facilityContact', '시설 고장 연락처', h.facilityContact)}
            <p class="details-head">청소 조건 · 주의사항</p>
            <div class="field-row">
              ${handoverInput(id, 'workDays', '청소 요일', h.workDays, { placeholder: '예: 주 2회 (화 · 금)' })}
              ${handoverInput(id, 'workHours', '작업 시간', h.workHours, { placeholder: '예: 19:00 ~ 21:00' })}
            </div>
            ${handoverInput(id, 'workTarget', '완료 목표시간', h.workTarget)}
            ${handoverInput(id, 'workScope', '청소 범위', h.workScope, { rows: 2 })}
            ${handoverInput(id, 'cautions', '주의사항 · 특이사항', h.cautions, { rows: 2 })}
            <p class="details-head">현장 사진 연결 (첫 방문 · 구역 사진)</p>
            ${
              catalog.length
                ? `<div class="handover-photo-pick" data-handover-photo-pick="${esc(site.id)}">
                     ${catalog
                       .map(
                         (photo) => `<label class="handover-photo-item">
                           <input type="checkbox" value="${esc(photo.group)}:${esc(String(photo.index))}" data-handover-photo${picked.has(`${photo.group}:${photo.index}`) ? ' checked' : ''}>
                           <img src="${esc(photo.thumb)}" alt="${esc(photo.label)}" loading="lazy" decoding="async">
                           <span>${esc(photo.label)}${photo.caption ? ` · ${esc(photo.caption)}` : ''}</span>
                         </label>`,
                       )
                       .join('')}
                   </div>`
                : '<p class="tiny muted">연결할 현장 사진이 없습니다. 업장 카드의 「처음 상태 사진」이나 현장 방문 사진을 먼저 등록하세요.</p>'
            }
            <p class="details-head">도급 금액 · 지급일</p>
            <div class="field-row">
              ${handoverInput(id, 'pay.amount', '도급금액(원)', payAmount, { type: 'number', max: 12 })}
              ${handoverInput(id, 'pay.payDay', '지급일', paid.payDay || '15', { placeholder: '예: 15 (익월 15일)' })}
            </div>
            ${handoverInput(id, 'pay.terms', '지급 조건', paid.terms, { placeholder: '예: 익월 15일 계좌 입금' })}
            <p class="details-head">항목별 확인</p>
            <div class="check-list check-list--compact">
              ${HANDOVER_CHECK_KEYS.map(
                (row) => `<label class="check-item">
                  <input type="checkbox" data-handover-confirm="${esc(row.key)}"${confirmed[row.key] ? ' checked' : ''}>
                  <span>${esc(row.label)}</span>
                </label>`,
              ).join('')}
            </div>
            <button class="btn btn--primary btn--sm" type="submit">인수인계 저장</button>
            <p class="hint">저장한 내용은 팀장 배정 요청에 담겨 전달되고, 수락한 팀장 화면에 그대로 보입니다.</p>
          </form>

          <details class="settings site-secret" data-site-secret-box="${esc(site.id)}">
            <summary>출입 비밀번호 · 보안 메모</summary>
            <div class="settings__body">
              <p class="tiny muted">일반 업장 정보와 따로 저장합니다. 팀장은 배정이 확정된 뒤에만 열람할 수 있고, 열람한 기록이 남습니다.</p>
              <form class="form" data-site-secret-form="${esc(site.id)}" novalidate>
                <div class="field">
                  <label for="${esc(id)}-secret-code">출입 비밀번호 <span class="tiny muted">(바꿀 때만 입력)</span></label>
                  <input class="input" id="${esc(id)}-secret-code" type="text" autocomplete="off" spellcheck="false" maxlength="40"
                         data-secret-field="doorCode" placeholder="${secret.doorCode ? '저장됨 · 바꿀 때만 입력' : '예: #1234*5678'}">
                </div>
                <div class="field">
                  <label for="${esc(id)}-secret-note">보안 메모</label>
                  <textarea class="textarea" id="${esc(id)}-secret-note" rows="2" maxlength="200" data-secret-field="note">${esc(secret.note || '')}</textarea>
                </div>
                <div class="btn-row">
                  <button class="btn btn--quiet btn--sm" type="submit">보안정보 저장</button>
                  ${secret.doorCode ? `<button class="link-btn" type="button" data-reveal-secret-admin="${esc(site.id)}">현재 비밀번호 보기</button>` : ''}
                </div>
                <p class="hint" data-secret-admin-view>${secret.doorCode ? `저장됨 · 열람 기록 ${esc(String((secret.log || []).length))}건` : '아직 저장된 비밀번호가 없습니다.'}</p>
              </form>
            </div>
          </details>

          <div class="assign-box" data-assign-box="${esc(site.id)}">
            <p class="details-head">팀장 배정 요청</p>
            <form class="form" data-assign-form="${esc(site.id)}" novalidate>
              <div class="field-row">
                <div class="field">
                  <label for="${esc(id)}-assign-leader">관리팀장</label>
                  <select class="input" id="${esc(id)}-assign-leader" data-assign-leader>
                    <option value="">팀장 선택</option>
                    ${leaders
                      .map((account) => `<option value="${esc(account.id)}">${esc(account.name)} ${esc(account.title || '팀장')}</option>`)
                      .join('')}
                  </select>
                </div>
                <div class="field">
                  <label for="${esc(id)}-assign-amount">도급금액(원)</label>
                  <input class="input" id="${esc(id)}-assign-amount" type="number" inputmode="numeric" min="0" step="1000"
                         value="${esc(payAmount)}" data-assign-amount>
                </div>
              </div>
              <div class="field-row">
                <div class="field">
                  <label for="${esc(id)}-assign-payday">지급일</label>
                  <input class="input" id="${esc(id)}-assign-payday" type="text" maxlength="20" value="${esc(paid.payDay || '15')}" data-assign-payday>
                </div>
                <div class="field">
                  <label for="${esc(id)}-assign-terms">지급 조건</label>
                  <input class="input" id="${esc(id)}-assign-terms" type="text" maxlength="120" value="${esc(paid.terms || '')}" data-assign-terms>
                </div>
              </div>
              <div class="field">
                <label for="${esc(id)}-assign-note">메모 (선택)</label>
                <textarea class="textarea" id="${esc(id)}-assign-note" rows="2" maxlength="200" data-assign-note></textarea>
              </div>
              <button class="btn btn--primary btn--sm" type="submit">팀장 배정 요청 보내기</button>
              <p class="hint">팀장은 인수인계 내용과 도급금액만 보고 수락 또는 거절합니다. 고객 계약 금액 · 계약서 · 견적서는 보이지 않습니다.</p>
            </form>
            ${siteAssignmentsBlock(site)}
          </div>

          ${
            (site.handoverHistory || []).length
              ? `<details class="site-history" data-handover-history="${esc(site.id)}">
                   <summary>인수인계 이력 ${esc(String((site.handoverHistory || []).length))}건</summary>
                   <ul class="site-history__list">
                     ${(site.handoverHistory || [])
                       .slice(0, 6)
                       .map(
                         (row) => `<li>
                           <span class="site-history__when">${esc(String(row.at || '').slice(0, 16).replace('T', ' '))}</span>
                           <span class="site-history__what"><strong>v${esc(String(row.version))}</strong> ${esc(row.action)} · ${esc(row.by)}</span>
                           ${(row.changes || [])
                             .slice(0, 8)
                             .map(
                               (change) => `<span class="site-history__note">· ${esc(change.field)}: ${esc(String(change.from || '없음'))} → <strong>${esc(String(change.to || '없음'))}</strong></span>`,
                             )
                             .join('')}
                         </li>`,
                       )
                       .join('')}
                   </ul>
                 </details>`
              : ''
          }
        </div>
      </details>`;
  }

  /**
   * v2.22.0 — 1회용 청소코드 목록을 **업장별로 접어 둘다**(details).
   * 펼친 상태는 화면을 다시 그려도 그대로입니다(state.codeOpen).
   */
  function codeFoldTemplate(site, codes, link, leaders = []) {
    const unused = codes.filter((code) => !code.usedAt).length;
    const used = codes.length - unused;
    const open = !!(state.codeOpen && state.codeOpen[site.id]);
    return `
      <details class="code-fold" data-code-fold="${esc(site.id)}"${open ? ' open' : ''}>
        <summary>
          <span class="code-fold__name"><strong>${esc(site.name)}</strong> <span class="tiny muted">${esc(site.code)}</span></span>
          <span class="code-fold__stat">
            <span class="badge ${unused ? 'badge--wait' : 'badge--done'}">미사용 ${unused}</span>
            <span class="badge">사용 ${used}</span>
          </span>
        </summary>
        ${siteCodeCardTemplate(site, codes, link, leaders)}
      </details>`;
  }

  function siteCodeCardTemplate(site, codes, link, leaders = []) {
    const unused = codes.filter((code) => !code.usedAt);
    const used = codes.filter((code) => code.usedAt);
    const meta = categoryMetaOf(site);

    return `
      <section class="panel code-card" data-site-card="${esc(site.id)}">
        <div class="section-head">
          <div>
            <h2>${esc(site.name)}</h2>
            <p>${esc(meta.short || '')} · ${esc(site.code)}</p>
          </div>
          <div class="code-card__side">
            <span class="badge ${unused.length ? 'badge--done' : 'badge--wait'}">미사용 ${unused.length}</span>
            ${
              isCeoNow()
                ? `<button class="btn btn--edit btn--sm" type="button" data-open-site-editor="${esc(site.id)}">✏️ 업장 정보 수정</button>`
                : ''
            }
          </div>
        </div>

        ${
          site.bizNumber || site.ceoName || site.taxEmail
            ? `<p class="site-biz">사업자 ${esc(site.bizNumber || '-')} · 대표 ${esc(site.ceoName || '-')}${site.taxEmail ? ` · 세금계산서 ${esc(site.taxEmail)}` : ''}</p>`
            : ''
        }

        ${siteMoneyLine(site)}
        ${siteDetailsTemplate(site, link)}
        ${siteHandoverPanelTemplate(site, leaders)}

        ${
          link && link.quote && link.quote.status !== 'contracted'
            ? `<div class="site-invite" data-site-invite="${esc(site.id)}">
                 <span>고객사 초대 <code>${esc(link.quote.inviteCode)}</code></span>
                 <button class="link-btn" type="button" data-copy-quote-invite="${esc(link.quote.id)}">초대 문구</button>
                 <button class="link-btn" type="button" data-copy-quote-link="${esc(link.quote.id)}">초대 링크</button>
               </div>`
            : ''
        }

        ${baselineAdminTemplate(site)}

        <ul class="code-list">
          ${codes.length
            ? codes
                .map(
                  (code) => `
                    <li class="code-row ${code.usedAt ? 'is-used' : ''}">
                      <div>
                        <code>${esc(code.code)}</code>
                        <span>${code.usedAt ? `사용 완료 · ${formatStamp(code.usedAt)}` : `미사용 · ${formatStamp(code.issuedAt)} 발급`}</span>
                      </div>
                      <button class="link-btn" type="button" data-copy-code="${esc(code.code)}">복사</button>
                      <button class="link-btn" type="button" data-copy-code-link="${esc(code.code)}|${esc(site.name)}">초대 링크</button>
                    </li>`,
                )
                .join('')
            : '<li class="tiny muted">아직 발급된 코드가 없습니다.</li>'}
        </ul>

        <div class="btn-row btn-row--stack" style="margin-top:10px">
          <button class="btn btn--primary btn--sm" type="button" data-issue-site="${esc(site.id)}">
            + 새 1회용 청소코드 발급
          </button>
        </div>
        <p class="hint">미사용 ${unused.length}개 · 사용 완료 ${used.length}개 · 1회용 코드는 고객 1명이 한 번만 사용할 수 있습니다.</p>
        ${
          isCeoNow()
            ? `<div class="site-danger" data-site-danger="${esc(site.id)}">
                 <button class="btn btn--danger btn--sm" type="button" data-remove-site="${esc(site.id)}">업장 제거</button>
                 <span class="tiny muted">보고 · 1회용 코드도 함께 정리됩니다. (대표만)</span>
               </div>`
            : ''
        }
      </section>
    `;
  }

  function leaderCardTemplate(account, sites) {
    const assigned = sites.filter((item) => (account.assignedSiteIds || []).includes(item.id));
    const siteLabel = assigned.length
      ? ` · ${assigned.map((item) => item.name).join(' · ')}${assigned.length > 1 ? ` (${assigned.length}곳)` : ''}`
      : '';
    return `
      <div class="staff-row" data-leader-row="${esc(account.id)}">
        <div class="staff-row__who">
          <span class="avatar" aria-hidden="true">${esc(account.name.slice(0, 1))}</span>
          <div>
            <strong>${esc(account.name)} ${esc(account.title || '팀장')}${account.active === false ? ' · 중지됨' : ''}</strong>
            <span>${esc(account.phonePretty || account.phone)}${esc(siteLabel)}</span>
          </div>
        </div>
        <div class="staff-row__code">
          <code>${esc(account.leaderCode || '-')}</code>
          <div class="staff-row__actions">
            <button class="link-btn" type="button" data-copy-code="${esc(account.leaderCode || '')}">복사</button>
            <button class="link-btn" type="button" data-regen-leader="${esc(account.id)}">재발급</button>
            <button class="link-btn" type="button" data-toggle-account="${esc(account.id)}">${account.active === false ? '사용 재개' : '사용 중지'}</button>
            ${isCeoNow() ? `<button class="link-btn link-btn--danger" type="button" data-remove-account="${esc(account.id)}">팀장 제거</button>` : ''}
          </div>
        </div>
      </div>
    `;
  }

  /* ---------------- 보고 확인 · 고객사 제출 (대표) ---------------- */

  /* ---------------- 업장 제거 · 팀장 제거 (v2.16.4 · 최고관리자 전용) ---------------- */

  /**
   * v2.26.0 (#5736) — 제거 뒤 서버에 실제로 저장됐는지에 맞는 문구를 돌려줍니다.
   *  예전에는 무조건 “서버에 바로 저장되었습니다”라고 해서, 토큰이 끊긴 폰에서 지운 업장이
   *  서버에 남은 채로 나중에 다시 내려오는 일을 사용자가 알아챌 수 없었습니다.
   */
  function removalSaveNotice(remote) {
    const state = (remote && remote.mode) || 'local';
    const pending = (remote && remote.pending) || 0;
    const denied = (remote && remote.denied) || 0;
    if (state === 'synced') return { tone: 'default', text: '서버에 바로 저장되었습니다 — 저장 버튼을 따로 누를 필요 없습니다.' };
    if (state === 'local') return { tone: 'default', text: '이 기기 전용 모드라 기기에만 저장했습니다.' };
    if (state === 'login') {
      return {
        tone: 'error',
        text: `다만 로그인이 끊겨 서버에는 아직 반영되지 않았습니다${pending ? `(대기 ${pending}건)` : ''} — [로그아웃] 후 다시 로그인하면 서버에도 그대로 반영됩니다.`,
      };
    }
    if (state === 'offline') {
      return {
        tone: 'error',
        text: `다만 지금은 오프라인이라 서버 저장이 미뤄지지 않았습니다${pending ? `(대기 ${pending}건)` : ''} — 연결되면 자동으로 다시 보냅니다.`,
      };
    }
    if (state === 'denied') {
      return {
        tone: 'error',
        text: `다만 서버가 권한 때문에 거절했습니다${denied ? `(${denied}건)` : ''}. 대표 계정으로 다시 로그인해 확인해 주세요.`,
      };
    }
    return {
      tone: 'error',
      text: `다만 서버 저장이 지연되고 있습니다${pending ? `(대기 ${pending}건)` : ''} — 연결되면 자동으로 다시 보냅니다.`,
    };
  }

  async function removeSiteCard(siteId, button) {
    if (!isCeoNow()) {
      toast('업장 제거는 대표(최고관리자)만 할 수 있습니다.', { tone: 'error' });
      return;
    }
    let summary = null;
    try {
      summary = await store.siteRemovalSummary(siteId, { actor: state.session });
    } catch (error) {
      toast(error.message || '업장을 확인하지 못했습니다.', { tone: 'error' });
      return;
    }
    const { site } = summary;
    const ok = await confirmDialog({
      title: '업장을 제거할까요?',
      message:
        `${site.name} (${site.code}) — 청소 보고 ${summary.reports}건 · 1회용 코드 ${summary.codes}개` +
        `${summary.unusedCodes ? `(미사용 ${summary.unusedCodes}개)` : ''} · 담당 직원 ${summary.accounts}명 배정 · ` +
        `고객 계정 ${summary.customers}개${summary.customers ? '(로그인 중지)' : ''} · 계약 별첨 ${summary.staffContracts}건이 함께 정리됩니다. ` +
        '견적서·계약서는 문서로 남고 업장 연결만 해제됩니다. 되돌릴 수 없습니다.',
      confirmLabel: '업장 제거',
      cancelLabel: '취소',
      tone: 'danger',
    });
    if (!ok) return;
    if (button) setBusy(button, true, '제거 중…');
    try {
      const result = await store.deleteSite(siteId, { actor: state.session });
      await render();
      const saved = removalSaveNotice(result.remote);
      toast(
        `${result.site.name} 업장을 제거했습니다. ${saved.text} ` +
          `(보고 ${result.reports}건 · 코드 ${result.codes}개 정리)`,
        { duration: 9000, tone: saved.tone },
      );
    } catch (error) {
      toast(error.message || '업장을 제거하지 못했습니다.', { tone: 'error' });
    } finally {
      if (button) setBusy(button, false);
    }
  }

  async function removeStaffAccount(accountId, button) {
    if (!isCeoNow()) {
      toast('팀장 제거는 대표(최고관리자)만 할 수 있습니다.', { tone: 'error' });
      return;
    }
    let summary = null;
    try {
      summary = await store.accountRemovalSummary(accountId, { actor: state.session });
    } catch (error) {
      toast(error.message || '팀장 정보를 확인하지 못했습니다.', { tone: 'error' });
      return;
    }
    const account = summary.account;
    if (account.role === 'admin') {
      toast('대표(최고관리자) 계정은 제거할 수 없습니다.', { tone: 'error' });
      return;
    }
    const ok = await confirmDialog({
      title: '팀장을 제거할까요?',
      message:
        `${account.name} ${account.title || '팀장'} (${account.phonePretty || account.phone || ''}) — ` +
        `담당 현장 ${summary.sites}곳은 미배정이 되고, 팀장 고유코드(${account.leaderCode || '-'})와 계정이 지워져 다시 로그인할 수 없습니다. ` +
        `계약서 ${summary.contracts}건 · 근무태도 ${summary.checks}건 · 지난 보고는 기록으로 남습니다. 되돌릴 수 없습니다.`,
      confirmLabel: '팀장 제거',
      cancelLabel: '취소',
      tone: 'danger',
    });
    if (!ok) return;
    if (button) setBusy(button, true, '제거 중…');
    try {
      const result = await store.deleteAccount(accountId, { actor: state.session });
      await render();
      const saved = removalSaveNotice(result.remote);
      toast(
        `${result.account.name} ${result.account.title} 계정을 제거했습니다. ${saved.text} ` +
          `담당 ${result.sites}곳은 미배정이 되었습니다.`,
        { duration: 9000, tone: saved.tone },
      );
    } catch (error) {
      toast(error.message || '팀장을 제거하지 못했습니다.', { tone: 'error' });
    } finally {
      if (button) setBusy(button, false);
    }
  }

  /*
   * 사진 원본 내려받기 — **최고관리자(대표) · 관리자 모드에서만** (v2.16.4)
   * 부관리자(본부장) · 고객사 · 담당팀에게는 버튼도, 내려받기 항목도 만들지 않습니다.
   */
  function isCeoNow() {
    return isCeoActor(state.session);
  }

  /* ------------------------------------------------------------------ */
  /* v2.26.0 (#5736) — 관리자 상단 동기화 안내 배너                       */
  /*  토큰이 끊기면(‘로그인 필요’) 이 기기 자료만 보인다는 사실과         */
  /*  다시 로그인하면 서버와 맞춘다는 안내를 화면에 계속 남깁니다.         */
  /* ------------------------------------------------------------------ */

  function syncNoticeContent(remote) {
    if (!remote) return null;
    const denied = Array.isArray(remote.denied) ? remote.denied.length : 0;
    const pending = Array.isArray(remote.queue) ? remote.queue.length : 0;
    if (remote.status === 'login') {
      return {
        tone: 'warn',
        title: '로그인 필요 — 다시 로그인하면 서버와 맞춰집니다',
        text:
          '지금은 이 기기에 저장된 자료만 보입니다. 업장·팀장을 추가하거나 지우기 전에 [로그아웃] → 다시 로그인해 주세요. ' +
          '그래야 서버와 같은 내용이 됩니다.' +
          (pending ? ` (아직 서버에 못 보낸 변경 ${pending}건)` : ''),
      };
    }
    if (remote.status === 'offline') {
      return {
        tone: 'warn',
        title: '오프라인 — 기기 자료로 동작 중입니다',
        text:
          '연결되면 바뀐 내용을 서버에 자동으로 저장합니다.' +
          (pending ? ` 지금 서버에 못 보낸 변경이 ${pending}건 있습니다.` : ''),
      };
    }
    if (remote.status === 'error') {
      return {
        tone: 'error',
        title: denied ? '서버가 일부 변경을 거절했습니다' : '서버 저장이 지연되고 있습니다',
        text: denied
          ? `권한이 없는 변경 ${denied}건을 서버가 받지 않았습니다. 대표 계정으로 다시 로그인해 확인해 주세요.`
          : '연결되면 자동으로 다시 보냅니다. 지금 화면은 기기에 저장된 내용입니다.',
      };
    }
    return null;
  }

  function syncNoticeTemplate() {
    if (!store.remote) return '';
    const current = syncNoticeContent(store.remote);
    return `
      <div class="sync-notice" data-sync-notice data-tone="${esc(current ? current.tone : 'info')}" ${current ? '' : 'hidden'}>
        <strong data-sync-notice-title>${esc(current ? current.title : '')}</strong>
        <p data-sync-notice-text>${esc(current ? current.text : '')}</p>
      </div>`;
  }

  /** 배너를 다시 그리지 않고 상태만 바꿉니다(토스트 대신 화면에 남는 안내). */
  function paintSyncNotice() {
    const box = container.querySelector('[data-sync-notice]');
    if (!box) return;
    const current = syncNoticeContent(store.remote);
    const title = box.querySelector('[data-sync-notice-title]');
    const text = box.querySelector('[data-sync-notice-text]');
    if (!current) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    box.dataset.tone = current.tone;
    if (title) title.textContent = current.title;
    if (text) text.textContent = current.text;
  }

  function canDownloadOriginals() {
    return isCeoNow() && getWorkMode() === 'admin';
  }

  function downloadBaseFor(report, groupKey = '') {
    const code = String((report && report.siteCode) || '').replace(/[^0-9A-Za-z-]/g, '');
    const date = String((report && report.date) || '').replace(/-/g, '');
    return ['kec', code || 'site', date || 'report', groupKey].filter(Boolean).join('_');
  }

  /** 보고서 사진들 → 내려받기 목록(최고관리자만). groupKey 를 주면 그 묶음만. */
  function reportDownloadItems(report, groupKey = '') {
    if (!report || !canDownloadOriginals()) return [];
    const groups = groupKey ? PHOTO_GROUPS.filter((group) => group.key === groupKey) : PHOTO_GROUPS;
    const items = [];
    groups.forEach((group) => {
      const photos = (report.photos && report.photos[group.key]) || [];
      photos.forEach((photo, index) => {
        const item = store.photoItemFor(photo, {
          base: `${downloadBaseFor(report, group.key)}_${index + 1}`,
          actor: state.session,
        });
        if (item) items.push({ ...item, group: group.key });
      });
    });
    return items;
  }

  /** 라이트박스 항목에 원본 내려받기 정보를 붙입니다(최고관리자만). */
  function withDownload(item, ref, base) {
    const download = store.photoItemFor(ref, { base, actor: state.session });
    if (!download) return item;
    return { ...item, originalUrl: download.isOriginal ? download.url : '', downloadUrl: download.url, filename: download.filename };
  }

  async function downloadReportPhotos(reportId, groupKey, button) {
    if (!canDownloadOriginals()) {
      toast('사진 원본은 최고관리자(대표)만 내려받을 수 있습니다.', { tone: 'error' });
      return;
    }
    const report = await store.getReport(reportId);
    if (!report) {
      toast('보고를 찾지 못했습니다.', { tone: 'error' });
      return;
    }
    const items = reportDownloadItems(report, groupKey);
    if (!items.length) {
      toast('내려받을 사진이 없습니다.', { tone: 'error' });
      return;
    }
    if (button) setBusy(button, true, '내려받는 중…');
    try {
      const result = await downloadFiles(items, {
        onEach: (index, total) => toast(`사진 내려받는 중… (${index + 1}/${total})`, { duration: 1200 }),
      });
      const label = items.filter((item) => item.isOriginal).length;
      toast(
        result.failed
          ? `${result.downloaded + result.opened}/${result.total}장을 내려받았습니다. ${result.failed}장은 받지 못했습니다.`
          : `${result.total}장을 내려받았습니다.${label ? ` (원본 ${label}장)` : ' (화면용 사진)'}`,
        { tone: result.failed ? 'error' : 'default', duration: 7000 },
      );
    } finally {
      if (button) setBusy(button, false);
    }
  }

  /*
   * 오늘자 사진 → 구글 드라이브 업로드 (v2.16.5)
   * **최고관리자(대표) · 관리자 모드에서만** — 단추도 그리지 않고,
   * 사진 수집·설정 저장·업로드 모두 store 단계에서 한 번 더 막습니다.
   */
  function canUseDriveBackup() {
    return isCeoNow() && getWorkMode() === 'admin';
  }

  function driveUrlInputValue() {
    const input = container.querySelector('[data-drive-url]');
    if (input) return cleanScriptUrl(input.value);
    return cleanScriptUrl((state.drive.settings && state.drive.settings.url) || '');
  }

  function paintDriveProgress({ done = 0, total = 0, message = '' } = {}) {
    const percent = total ? Math.round((done / total) * 100) : 0;
    container.querySelectorAll('[data-drive-progress]').forEach((line) => {
      line.hidden = false;
      const text = line.querySelector('[data-drive-progress-text]');
      if (text) text.textContent = `업로드 진행률 (${done}/${total}장 완료…)`;
      const bar = line.querySelector('[data-drive-progress-bar]');
      if (bar) bar.style.width = `${percent}%`;
    });
    container.querySelectorAll('[data-drive-result]').forEach((node) => {
      node.dataset.tone = '';
      node.textContent = message || '';
    });
  }

  async function openDriveSettings({ focus = true } = {}) {
    state.drive.open = true;
    state.adminGroup = 'drive';
    await render();
    const box = container.querySelector('[data-drive-settings]');
    if (box) {
      box.open = true;
      box.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
    if (focus) {
      const input = container.querySelector('[data-drive-url]');
      if (input) input.focus({ preventScroll: true });
    }
  }

  async function saveDriveUrl(button) {
    if (!canUseDriveBackup()) {
      toast('구글 드라이브 설정은 최고관리자(대표)만 바꿀 수 있습니다.', { tone: 'error' });
      return;
    }
    const url = driveUrlInputValue();
    if (url && !isAppsScriptUrl(url)) {
      state.drive.test = {
        ok: false,
        message: '웹 앱 URL 모양이 아닙니다. https://script.google.com/macros/s/…/exec 주소를 붙여넣어 주세요.',
      };
      await render();
      toast('웹 앱 URL 모양을 확인해 주세요.', { tone: 'error' });
      return;
    }
    if (button) setBusy(button, true, '저장 중…');
    try {
      const overwriteInput = container.querySelector('[data-drive-overwrite]');
      const autoInput = container.querySelector('[data-drive-auto]');
      const overwrite = overwriteInput
        ? !!overwriteInput.checked
        : state.drive.settings
          ? state.drive.settings.overwrite !== false
          : true;
      const settings = await store.saveDriveBackupSettings({ url, overwrite }, { actor: state.session });
      state.drive.settings = settings;
      state.drive.test = null;
      // v2.22.0 — 자동 백업 설정(모든 역할이 읽는 meta)도 같은 주소로 맞춥니다.
      if (autoInput || (state.drive.auto && state.drive.auto.enabled)) {
        await syncAutoBackupConfig({
          enabled: autoInput ? !!autoInput.checked : !!(state.drive.auto && state.drive.auto.enabled),
          url,
          overwrite: !!settings.overwrite,
        });
      }
      await render();
      toast(url ? 'Apps Script URL 을 저장했습니다. [연결 테스트]로 확인해 보세요.' : '주소를 지웠습니다.', { duration: 7000 });
    } catch (error) {
      toast(error.message || '설정을 저장하지 못했습니다.', { tone: 'error' });
    } finally {
      if (button) setBusy(button, false);
    }
  }

  /**
   * v2.22.0 — 자동 백업 설정을 meta 'driveAutoBackup' 에 저장합니다.
   *  직원 기기에서도 자동 백업이 돌아야 해서, 주소를 앱 공용 설정(모든 역할 읽기)에 둡니다.
   *  이 주소로 할 수 있는 일은 사진 올리기뿐입니다(드라이브 읽기·삭제 불가).
   */
  async function syncAutoBackupConfig({ enabled = false, url = '', overwrite = true } = {}) {
    const value = {
      enabled: !!enabled && isAppsScriptUrl(url),
      url: url || '',
      overwrite: overwrite !== false,
      updatedAt: new Date().toISOString(),
      updatedBy: (state.session && state.session.name) || '대표',
    };
    try {
      await store.setSetting(AUTO_SETTING_KEY, value);
    } catch (error) {
      /* 서버에 못 올려도 이 기기에는 남깁니다 */
    }
    cacheAutoBackupConfig(value);
    state.drive.auto = await loadAutoBackupConfig().catch(() => value);
    return value;
  }

  /** 자동 백업 켜기/끄기 — 체크하는 즉시 저장합니다. */
  async function saveAutoBackupToggle(on) {
    if (!canUseDriveBackup()) {
      toast('자동 백업 설정은 최고관리자(대표)만 바꿀 수 있습니다.', { tone: 'error' });
      await render();
      return;
    }
    const typed = driveUrlInputValue();
    const url = typed || ((state.drive.settings && state.drive.settings.url) || '');
    if (on && !isAppsScriptUrl(url)) {
      toast('Apps Script 웹 앱 URL 을 먼저 붙여넣고 [저장] 을 눌러 주세요.', { tone: 'error', duration: 7000 });
      await render();
      setAdminGroup('drive');
      return;
    }
    const overwrite = state.drive.settings ? state.drive.settings.overwrite !== false : true;
    await syncAutoBackupConfig({ enabled: on, url, overwrite });
    await render();
    setAdminGroup('drive');
    toast(
      on
        ? '자동 백업을 켰습니다. 직원이 보고를 올리면 사진이 드라이브로 함께 올라갑니다.'
        : '자동 백업을 껐습니다. 보고 사진은 드라이브로 자동 업로드되지 않습니다.',
      { duration: 7000 },
    );
  }

  async function testDriveConnection(button) {
    if (!canUseDriveBackup()) {
      toast('구글 드라이브 연결 테스트는 최고관리자(대표)만 할 수 있습니다.', { tone: 'error' });
      return;
    }    const url = driveUrlInputValue();
    if (!url) {
      state.drive.test = { ok: false, message: 'Apps Script 웹 앱 URL 을 먼저 붙여넣고 [저장] 을 눌러 주세요.' };
      await render();
      return;
    }
    if (button) setBusy(button, true, '확인 중…');
    try {
      const result = await pingScript(url, { date: state.drive.date || todayKST() });
      state.drive.test = {
        ok: !!result.ok,
        message: result.ok
          ? `연결됨 · ${result.account || DRIVE_TARGET_ACCOUNT} · 드라이브 '${DRIVE_FOLDER_ROOT}' · ${result.date || ''} 저장 ${Number(result.files || 0)}장`
          : result.message || '연결하지 못했습니다.',
      };
    } catch (error) {
      state.drive.test = { ok: false, message: error.message || '연결 테스트에 실패했습니다.' };
    } finally {
      if (button) setBusy(button, false);
    }
    await render();
    toast(state.drive.test.message, { tone: state.drive.test.ok ? 'default' : 'error', duration: 9000 });
  }

  async function copyDriveCode(button) {
    if (!canUseDriveBackup()) {
      toast('Code.gs 는 최고관리자(대표)만 복사할 수 있습니다.', { tone: 'error' });
      return;
    }
    const copied = await copyText(appsScriptCode());
    if (copied) {
      toast(`Code.gs 를 복사했습니다. script.google.com 새 프로젝트에 그대로 붙여넣으세요. (${DRIVE_TARGET_ACCOUNT})`, {
        duration: 9000,
      });
      return;
    }
    state.drive.open = true;
    state.adminGroup = 'drive';
    await render();
    const box = container.querySelector('[data-drive-code]');
    const details = box ? box.closest('details') : null;
    if (details) details.open = true;
    if (box) {
      box.focus({ preventScroll: true });
      if (typeof box.select === 'function') box.select();
      box.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
    toast('브라우저가 복사를 막아 코드 칸을 열었습니다. 전체 선택된 내용을 복사해 주세요.', { tone: 'error', duration: 9000 });
  }

  /**
   * 오늘자 사진을 모아 드라이브로 올립니다 — 한 장씩, 진행률·성공/실패 장수를 화면에 그대로.
   */
  async function startDriveUpload(button, { date = '' } = {}) {
    if (!canUseDriveBackup()) {
      toast('오늘자 사진 구글 드라이브 업로드는 최고관리자(대표)만 할 수 있습니다.', { tone: 'error' });
      return;
    }
    if (state.drive.uploading) {
      toast('이미 업로드 중입니다. 끝날 때까지 기다려 주세요.', { duration: 4000 });
      return;
    }
    let settings = state.drive.settings;
    try {
      settings = await store.getDriveBackupSettings({ actor: state.session });
      state.drive.settings = settings;
    } catch (error) {
      settings = settings || null;
    }
    const targetDate = normalizeDate(date || state.drive.date || todayKST());
    state.drive.date = targetDate;

    if (!settings || !isAppsScriptUrl(settings.url)) {
      await openDriveSettings();
      toast('Apps Script 웹 앱 URL 을 먼저 저장해 주세요. 3단계 안내를 따라 한 번만 설정하면 됩니다.', {
        tone: 'error',
        duration: 9000,
      });
      return;
    }

    let items = [];
    try {
      items = await store.collectDrivePhotos({ date: targetDate }, { actor: state.session });
    } catch (error) {
      toast(error.message || '사진을 모으지 못했습니다.', { tone: 'error' });
      return;
    }
    const summary = summarizePhotos(items);
    state.drive.items = items;
    if (!summary.total) {
      toast(`${dateLabel(targetDate)} 에 올린 사진이 없습니다. 날짜를 바꿔 보세요.`, { tone: 'error', duration: 7000 });
      return;
    }

    const overwriteInput = container.querySelector('[data-drive-overwrite]');
    const overwrite = overwriteInput ? !!overwriteInput.checked : !!(settings && settings.overwrite);

    const ok = await confirmDialog({
      title: '오늘자 사진을 구글 드라이브로 올릴까요?',
      message:
        `${dateLabel(targetDate)} · 업장 ${summary.sites}곳 · 사진 ${summary.total}장` +
        `${summary.originals ? `(원본 ${summary.originals}장)` : ''}을 ` +
        `${settings.account || DRIVE_TARGET_ACCOUNT} 드라이브의 '${DRIVE_FOLDER_ROOT}' 폴더에 저장합니다. ` +
        (overwrite ? '같은 이름 파일은 덮어씁니다.' : '같은 이름 파일은 건너뜁니다.'),
      confirmLabel: '업로드',
      cancelLabel: '취소',
    });
    if (!ok) return;

    state.drive.uploading = true;
    state.drive.done = 0;
    state.drive.total = summary.total;
    state.drive.result = null;
    state.drive.message = '업로드 준비 중…';
    if (button) setBusy(button, true, '올리는 중…');
    paintDriveProgress({ done: 0, total: summary.total, message: '업로드 준비 중…' });

    try {
      const result = await uploadDailyPhotos({
        items,
        url: settings.url,
        date: targetDate,
        onExists: overwrite ? 'overwrite' : 'skip',
        onProgress: ({ done, total, stage, message }) => {
          state.drive.done = done;
          state.drive.total = total;
          paintDriveProgress({
            done,
            total,
            message: stage === 'done' ? `업로드 진행률 (${done}/${total}장 완료…)` : message,
          });
        },
      });
      state.drive.result = result;
      state.drive.done = Number(result.total || 0);
      state.drive.total = Number(result.total || 0);
      state.drive.message = resultText(result);
      try {
        await store.recordDriveBackupResult(result, { actor: state.session });
      } catch (error) {
        /* 기록을 남기지 못해도 업로드 결과는 그대로 보여 줍니다. */
      }
      toast(`구글 드라이브 업로드 — ${resultText(result)}`, {
        tone: result.failed ? 'error' : 'default',
        duration: 10000,
      });
    } catch (error) {
      state.drive.message = error.message || '업로드하지 못했습니다.';
      toast(state.drive.message, { tone: 'error', duration: 9000 });
    } finally {
      state.drive.uploading = false;
      if (button) setBusy(button, false);
      try {
        state.drive.settings = await store.getDriveBackupSettings({ actor: state.session });
      } catch (error) {
        /* ignore */
      }
      await render();
      const panel = container.querySelector('[data-drive-panel]');
      if (panel) panel.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
  }

  /* ---------------- v2.16.6 — 수동 대용량 사진 선택 업로드 (대표 전용)
     v2.16.7 — 업장·폴더명 없이도 사진만 고르면 바로 업로드 (빈 이름은 `기타 업장`) ---------------- */

  function manualFolderNow() {
    return manualSiteFolder({
      siteId: state.drive.manual.siteId,
      folderName: state.drive.manual.folder,
      sites: state.drive.sites || [],
    });
  }

  /** 파일을 고르거나 빼면 — 화면 전체를 다시 그리지 않고 목록·요약·단추만 갱신합니다. */
  function refreshManualControls() {
    const manual = state.drive.manual;
    manual.rows = manualFilePlan(manual.files);
    const summary = manualBatchSummary(manual.rows);
    const list = container.querySelector('[data-manual-list]');
    if (list) list.innerHTML = manualFilesTemplate(manual.rows);
    const summaryEl = container.querySelector('[data-manual-summary]');
    if (summaryEl) summaryEl.textContent = manualSummaryText(manual.rows);
    const targetEl = container.querySelector('[data-manual-target]');
    if (targetEl) {
      targetEl.textContent = `저장 위치 · ${manualTargetText({ date: normalizeDate(manual.date || todayKST()), folder: manualFolderNow() })}`;
    }
    const folderRow = container.querySelector('[data-manual-folder-row]');
    if (folderRow) folderRow.hidden = manual.siteId !== MANUAL_FOLDER_OPTION;
    const dateInput = container.querySelector('[data-manual-date]');
    if (dateInput && manual.date) dateInput.value = manual.date;
    const clear = container.querySelector('[data-manual-clear]');
    if (clear) clear.disabled = !summary.total;
    const button = container.querySelector('[data-manual-upload]');
    if (button) {
      // v2.16.7 — 사진만 한 장이라도 고르면 업장·폴더명 없이도 바로 올릴 수 있습니다.
      button.disabled = !!manual.uploading || summary.ready === 0;
      if (!manual.uploading) button.textContent = `📁 수동 업로드 시작${summary.ready ? ` (${summary.ready}장)` : ''}`;
    }
  }

  function paintManualProgress({ done = 0, total = 0, bytesDone = 0, message = '' } = {}) {
    const line = container.querySelector('[data-manual-progress]');
    if (line) line.hidden = false;
    const text = container.querySelector('[data-manual-progress-text]');
    if (text) text.textContent = message || manualProgressText({ done, total, bytesDone });
    const bar = container.querySelector('[data-manual-progress-bar]');
    if (bar) bar.style.width = total ? `${Math.round((done / total) * 100)}%` : '0%';
    const result = container.querySelector('[data-manual-result]');
    if (result && message) {
      result.dataset.tone = '';
      result.textContent = message;
    }
  }

  /**
   * 수동 대용량 사진 업로드 — 고른 파일을 리사이즈·압축 없이 원본 그대로 한 장씩.
   * 35MB 초과 파일은 보내지 않고 이유를 남기며, 나머지는 계속 올립니다.
   */
  async function startManualUpload(button) {
    if (!canUseDriveBackup()) {
      toast('수동 대용량 사진 업로드는 최고관리자(대표)만 할 수 있습니다.', { tone: 'error' });
      return;
    }
    const manual = state.drive.manual;
    if (manual.uploading) {
      toast('이미 업로드 중입니다. 끝날 때까지 기다려 주세요.', { duration: 4000 });
      return;
    }
    manual.rows = manualFilePlan(manual.files);
    const summary = manualBatchSummary(manual.rows);
    if (!summary.ready) {
      toast(`올릴 사진을 먼저 골라 주세요. (한 장 ${MANUAL_MAX_MB}MB 까지)`, { tone: 'error' });
      return;
    }
    let settings = state.drive.settings;
    try {
      settings = await store.getDriveBackupSettings({ actor: state.session });
      state.drive.settings = settings;
    } catch (error) {
      settings = settings || null;
    }
    if (!settings || !isAppsScriptUrl(settings.url)) {
      await openDriveSettings();
      toast('Apps Script 웹 앱 URL 을 먼저 저장해 주세요. 3단계 안내를 따라 한 번만 설정하면 됩니다.', {
        tone: 'error',
        duration: 9000,
      });
      return;
    }
    // 서버 단계에서도 대표인지 다시 확인하고, 실제 저장 폴더 이름을 받아 둘니다.
    let sites = state.drive.sites || [];
    try {
      sites = await store.listDriveUploadSites({ actor: state.session });
      state.drive.sites = sites;
    } catch (error) {
      toast(error.message || '수동 업로드 권한을 확인하지 못했습니다.', { tone: 'error' });
      return;
    }
    // 업장을 고르지 않았거나 폴더명이 비어 있으면 `기타 업장` 폴더로 갑니다 (v2.16.7).
    const folder = manualSiteFolder({ siteId: manual.siteId, folderName: manual.folder, sites });
    const date = normalizeDate(manual.date || todayKST());
    manual.date = date;
    const overwrite = !!manual.overwrite;
    const skipped = summary.oversized ? ` ${MANUAL_MAX_MB}MB 를 넘는 ${summary.oversized}장은 올리지 않습니다.` : '';
    const ok = await confirmDialog({
      title: '수동 대용량 사진을 구글 드라이브로 올릴까요?',
      message:
        `${folder} · ${dateLabel(date)} · 사진 ${summary.ready}장 (${summary.readyBytesText})을 ` +
        `리사이즈 없이 원본 그대로 ${settings.account || DRIVE_TARGET_ACCOUNT} 드라이브에 저장합니다.${skipped} ` +
        (overwrite ? '같은 이름 파일은 덮어씁니다.' : '같은 이름 파일은 건너뜁니다.'),
      confirmLabel: '업로드',
      cancelLabel: '취소',
    });
    if (!ok) return;

    manual.uploading = true;
    manual.done = 0;
    manual.total = manual.rows.length;
    manual.bytesDone = 0;
    manual.result = null;
    manual.message = '수동 업로드 준비 중…';
    if (button) setBusy(button, true, '올리는 중…');
    paintManualProgress({ done: 0, total: manual.rows.length, bytesDone: 0, message: '수동 업로드 준비 중…' });

    try {
      const result = await uploadManualPhotos({
        rows: manual.rows,
        url: settings.url,
        date,
        siteFolder: folder,
        onExists: overwrite ? 'overwrite' : 'skip',
        onProgress: ({ done, total, bytesDone, message }) => {
          manual.done = done;
          manual.total = total;
          manual.bytesDone = bytesDone;
          paintManualProgress({ done, total, bytesDone, message: done < total ? message : '' });
        },
      });
      manual.result = result;
      manual.done = Number(result.total || 0);
      manual.total = Number(result.total || 0);
      manual.bytesDone = Number(result.bytes || 0);
      manual.message = manualResultText(result);
      try {
        await store.recordDriveBackupResult({ ...result, date, site: folder, kind: 'manual' }, { actor: state.session });
      } catch (error) {
        /* 기록을 남기지 못해도 업로드 결과는 그대로 보여 줍니다. */
      }
      if (!result.failed) {
        manual.files = [];
        manual.rows = [];
      }
      toast(`수동 업로드 — ${manualResultText(result)}`, {
        tone: result.failed ? 'error' : 'default',
        duration: 10000,
      });
    } catch (error) {
      manual.message = error.message || '업로드하지 못했습니다.';
      toast(manual.message, { tone: 'error', duration: 9000 });
    } finally {
      manual.uploading = false;
      if (button) setBusy(button, false);
      try {
        state.drive.settings = await store.getDriveBackupSettings({ actor: state.session });
      } catch (error) {
        /* ignore */
      }
      await render();
      const box = container.querySelector('[data-drive-manual]');
      if (box) box.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
  }

  /**
   * v2.24.0 (#5425) — 완료 보고는 **한 줄 요약 카드**로 작게 보여 줍니다.
   *  업장명 · 담당팀 · 완료 시각 · 사진 수 만. 누르면 전체 보고서가 열립니다.
   */
  function approvalCardTemplate(report) {
    const status = reportStatus(report);
    const statusKey = reportStatusKey(report);
    const team = `${report.leader || '미지정'} ${report.leaderRole || '팀장'}`;
    // 한 줄 카드라 상태 이름은 짧게 — 자세한 설명은 위 안내와 상세 시트에 있습니다.
    const short =
      statusKey === 'pending'
        ? { label: '확인 대기', badge: status.badge }
        : statusKey === 'returned'
          ? { label: '수정 요청', badge: status.badge }
          : { label: '보냄', badge: 'badge--done' };
    const clock = report.workEndAt ? `완료 ${report.workEndAt}` : `보고 ${report.time || '—'}`;
    const photos = countReportPhotos(report);
    return `
      <button class="approval-slim" type="button" data-approval-open="${esc(report.id)}"
              data-report-status="${esc(statusKey)}" aria-label="${esc(`${report.siteName || ''} 보고서 상세 열기`)}">
        <span class="approval-slim__main">
          <strong data-slim-site>${esc(report.siteName || '')}</strong>
          <span class="approval-slim__meta">
            <span data-slim-team>${esc(team)}</span>
            <span data-slim-clock>${esc(clock)}</span>
            <span data-slim-photos>사진 ${photos}장</span>
          </span>
        </span>
        <span class="badge ${short.badge}">${esc(short.label)}</span>
        <span class="approval-slim__open" aria-hidden="true">›</span>
      </button>`;
  }

  function approvalSlimList(rows) {
    return `<div class="approval-slim-list">${rows.map(approvalCardTemplate).join('')}</div>`;
  }

  /**
   * v2.32.0 — 「보고함」 폴더 (대표 · 부관리자).
   *  제출된 현장 보고가 쌓이고, 확인 → 대표 서명 → PDF 발송까지 이 한 곳에서 합니다.
   *  금액 · 계약 · 고객 개인정보는 넣지 않습니다(부관리자 원칙 그대로).
   */
  function inboxPanelTemplate({ pending, returned = [], recent }) {
    const signedCount = (pending || []).filter((row) => row.signoff && row.signoff.ceoSignature).length;
    return `
      <section class="panel inbox-head">
        <div class="section-head">
          <h2>📥 보고함</h2>
          <p>대표 · 부관리자</p>
        </div>
        <div class="inbox-head__stats">
          <div><strong>${(pending || []).length}</strong><span>확인 대기</span></div>
          <div><strong>${signedCount}</strong><span>서명 완료 · 발송 전</span></div>
          <div><strong>${(recent || []).length}</strong><span>최근 발송</span></div>
        </div>
        <ol class="inbox-head__flow">
          <li>팀장이 [보고] 를 누르면 이곳에 쌓입니다.</li>
          <li>대표가 <strong>발송될 그대로의 미리보기</strong>로 확인합니다.</li>
          <li>[확인하고 서명] → [PDF 내려받기] → [고객사 방에 발송].</li>
        </ol>
      </section>
      ${reportApprovalPanelTemplate({ pending, returned, recent })}
    `;
  }

  function reportApprovalPanelTemplate({ pending, returned = [], recent, viewer = null, canSubmit = true }) {
    const isManagerView = !!(viewer && viewer.role === 'leader');
    return `
      <section class="panel approval-panel" data-approval-panel>
        <div class="section-head">
          <h2>완료 보고 · 고객사 보내기</h2>
          <p>${pending.length ? `${pending.length}건 확인 요청` : '확인 요청 없음'}${returned.length ? ` · 수정 요청 ${returned.length}건` : ''}</p>
        </div>
        <p class="tiny muted approval-panel__lead">
          요약 카드를 누르면 <strong>현장정보 · 청소공정 · 청소사진 · 특이사항 · GPS 판정</strong>이 열립니다.
          확인한 뒤 <strong>[고객사 보내기]</strong>를 누르면 그 업장의 <strong>고객사 소통방(고객사 방)</strong>으로 바로 발송됩니다.${
            isManagerView ? ' 부관리자(본부장)도 대표와 같이 확인하고 보냅니다.' : ''
          }
          고칠 것이 있으면 <strong>수정 요청</strong>으로 사유를 남깁니다.
        </p>
        ${
          canSubmit
            ? ''
            : '<p class="tiny muted" data-permission-off="submitReports">부관리자 「보고서 고객사 제출」 권한이 꺼져 있습니다 — 대표에게 켜 달라고 요청하세요.</p>'
        }
        ${pending.length ? approvalSlimList(pending) : '<p class="tiny muted">확인을 기다리는 보고가 없습니다.</p>'}
        ${
          returned.length
            ? `<div class="section-head" style="margin-top:10px"><h2 style="font-size:15px">수정 요청 · 팀장 보완 대기</h2><p>${returned.length}건</p></div>
               <div data-returned-reports>${approvalSlimList(returned)}</div>`
            : ''
        }
        ${
          recent.length
            ? `<details class="approval-recent">
                 <summary>최근 고객사 보내기 ${recent.length}건</summary>
                 <div style="margin-top:8px">${approvalSlimList(recent)}</div>
               </details>`
            : ''
        }
      </section>
    `;
  }

  /**
   * 요약 카드를 눌렀을 때 — 전체 보고서(현장정보 · 청소공정 · 청소사진 · 특이사항 · GPS 판정)를
   * 시트로 열고, 아래에 [고객사 보내기] · [수정 요청]을 답니다.
   */
  /**
   * v2.32.0 — 보고함에서 여는 «최종 발송 형식» 미리보기 + 확인 → 서명 → PDF 발송.
   *
   *  ① 현장 사진 · 오늘 요일 공정 전체 · 서명란까지 **발송될 그대로** 보여 줍니다.
   *  ② [확인하고 서명] — 대표 서명을 받아 서버에 저장합니다(대표만).
   *  ③ [PDF 내려받기] — 한글 · 콜라주가 들어간 A4 PDF 파일을 만듭니다.
   *  ④ [고객사 방에 발송] — 서명이 들어간 PDF 발송을 확정하고 고객사 방에 공개합니다(자동 발송 없음).
   */
  async function openApprovalDetail(reportId) {
    let report = null;
    try {
      report = await store.getReport(reportId, { actor: state.session });
    } catch (error) {
      report = null;
    }
    if (!report) {
      toast('보고를 찾지 못했습니다.', { tone: 'error' });
      return;
    }
    const site = report.siteId ? await store.getSite(siteIdOf(report)).catch(() => null) : null;
    const statusKey = reportStatusKey(report);
    const pending = statusKey === 'pending';
    const canSubmit = !state.session || state.session.role === 'admin' || store.permFor('manager', 'submitReports');
    const signed = !!(report.signoff && report.signoff.ceoSignature);
    const isCeo = !state.session || state.session.role === 'admin';
    const previewModel = reportDocModel(report, site, { managerName: managerNameNow() });
    const photos = previewPhotoList(report);
    const preview = reportDocPreviewHtml(previewModel, { photos, signed });

    const reviseBlock = pending
      ? `
        <details class="approval-detail__revise" data-revise-form="${esc(report.id)}">
          <summary>수정 요청 · 보완할 점이 있나요?</summary>
          <label class="tiny muted" for="rev-${esc(report.id)}">수정 요청 사유 · 팀장 화면에 그대로 표시됩니다</label>
          <textarea class="textarea" id="rev-${esc(report.id)}" data-revise-input="${esc(report.id)}" rows="3"
            placeholder="예: 시건장치 사진이 흔들렸습니다. 다시 촬영해 주세요."></textarea>
          <button class="btn btn--quiet btn--sm" type="button" data-doc-action="send-revision" data-revise-send="${esc(report.id)}">사유 보내기</button>
        </details>`
      : '';
    const sentLine =
      statusKey === 'submitted'
        ? `<p class="approval-detail__sent" data-approval-sent>${esc(
            report.approvedAt ? `${fmtDateLong(String(report.approvedAt).slice(0, 10))} 고객사 보내기 완료` : '고객사 보내기 완료',
          )}${report.approvedBy ? ` · ${esc(report.approvedBy)}` : ''}${report.pdf && report.pdf.pages ? ` · PDF ${report.pdf.pages}쪽` : ''}</p>`
        : '';
    const flowNote = `
      <p class="tiny muted approval-detail__flow" data-approval-flow="${signed ? 'signed' : 'draft'}">
        ${
          statusKey === 'submitted'
            ? '이미 고객사로 보낸 보고입니다. 아래 [PDF 내려받기] 로 발송본을 다시 받을 수 있습니다.'
            : signed
              ? '대표 서명이 들어간 발송본입니다. 내용을 확인하고 [고객사 방에 발송] 을 누르면 업체에 전달됩니다.'
              : isCeo
                ? '① 내용을 확인하고 [확인하고 서명] → ② [PDF 내려받기] → ③ [고객사 방에 발송] 순서입니다. 서명 전에는 발송되지 않습니다.'
                : '대표 서명이 아직 없습니다. 대표가 확인·서명한 뒤에 발송할 수 있습니다.'
        }
      </p>`;

    const actions =
      pending && isCeo && !signed && canSubmit
        ? `<button class="btn btn--primary" type="button" data-doc-action="confirm-sign" data-approve-report="${esc(report.id)}">확인하고 서명</button>
           <button class="btn btn--quiet" type="button" data-doc-action="download-pdf" data-pdf-report="${esc(report.id)}">PDF 미리 받기</button>`
        : pending && signed && canSubmit
          ? `<button class="btn btn--primary" type="button" data-doc-action="send-customer" data-approve-report="${esc(report.id)}">고객사 방에 발송</button>
             <button class="btn btn--quiet" type="button" data-doc-action="download-pdf" data-pdf-report="${esc(report.id)}">PDF 내려받기</button>`
          : statusKey === 'submitted'
            ? `<button class="btn btn--quiet" type="button" data-doc-action="download-pdf" data-pdf-report="${esc(report.id)}">PDF 내려받기</button>`
            : pending && !canSubmit
              ? '<p class="tiny muted">부관리자 「보고서 고객사 제출」 권한이 꺼져 있습니다 — 대표에게 켜 달라고 요청하세요.</p>'
              : '';

    openDocumentSheet({
      title: `보고함 · ${reportNoOf(report)} · ${report.siteName || ''}`,
      html: `${flowNote}${preview}
        <details class="approval-detail__internal">
          <summary>내부 확인용 · GPS · 수정 이력 · 원본</summary>
          ${reportSheetHtml(report, { site, internal: true, showGps: true })}
        </details>
        ${reviseBlock}${sentLine}`,
      actions,
      onAction: async (action, event) => {
        if (action === 'confirm-sign') {
          await confirmAndSignReport(reportId);
          return;
        }
        if (action === 'download-pdf') {
          await downloadReportPdf(reportId, event && event.target ? event.target.closest('[data-doc-action]') : null);
          return;
        }
        if (action === 'send-customer') {
          await approveReportToCustomer(reportId, event && event.target ? event.target.closest('[data-doc-action]') : null, {
            fromSheet: true,
          });
          return;
        }
        if (action === 'send-revision') {
          const body = event && event.target ? event.target.closest('.sheet-modal__body') : null;
          const input = body ? body.querySelector('[data-revise-input]') : null;
          state.revisionDraft = input ? input.value : '';
          await sendRevisionRequest(reportId, event && event.target ? event.target.closest('[data-doc-action]') : null, {
            fromSheet: true,
          });
        }
      },
    });
  }

  /** 부관리자(본부장) 이름 — 서명란에 적습니다(없으면 박희승 본부장). */
  function managerNameNow() {
    const found = (state.accounts || []).find((row) => row && row.title && String(row.title).includes('본부장'));
    return (found && found.name) || '박희승';
  }

  function siteIdOf(report) {
    return (report && (report.siteId || report.site)) || '';
  }

  /** ② 대표 서명 — 서명 창에서 받아 서버에 저장하고, 미리보기를 서명본으로 다시 엽니다. */
  async function confirmAndSignReport(reportId) {
    if (state.busy) return;
    const ok = await confirmDialog({
      title: '확인하고 서명할까요?',
      message: '이 내용으로 업체에 발송할 보고서에 대표 서명을 넣습니다. 서명 뒤에도 [고객사 방에 발송] 을 눌러야 실제로 전달됩니다.',
      confirmLabel: '서명하기',
      cancelLabel: '취소',
    });
    if (!ok) return;
    // 확인 창이 닫히며 남긴 뒤로가기 기록이 서명 창을 곧바로 닫지 않도록 한 박자 쉽니다.
    await new Promise((resolve) => setTimeout(resolve, 380));
    const signature = await pickSignature({ label: '대표 서명' });
    if (!signature) {
      toast('서명하지 않아 발송본을 만들지 않았습니다.', { duration: 4000 });
      return;
    }
    state.busy = true;
    try {
      const report = await store.getReport(reportId, { actor: state.session });
      const site = report && report.siteId ? await store.getSite(report.siteId).catch(() => null) : null;
      const ceoName = (state.session && state.session.name) || '채종병';
      await store.signReport(
        reportId,
        {
          ceoName,
          ceoSignature: signature,
          ceoAt: new Date().toISOString(),
          managerName: managerNameNow(),
        },
        { actor: state.session },
      );
      // v2.32.0 — 서명이 서버에 실제로 남았는지 다시 읽어 확인한 뒤에만 «서명 완료» 라고 말합니다.
      let confirmed = false;
      try {
        const again = await store.getReport(reportId, { actor: state.session });
        confirmed = !!(again && again.signoff && again.signoff.ceoSignature);
      } catch (error) {
        confirmed = false;
      }
      if (!confirmed) {
        toast('서명을 이 기기에 담았지만 서버에서 다시 확인하지 못했습니다. 잠시 뒤 새로고침해 확인해 주세요.', {
          tone: 'error',
          duration: 9000,
        });
      } else {
        toast('대표 서명을 저장했습니다. 이제 PDF 로 받거나 고객사 방에 발송할 수 있습니다.');
      }
      await openApprovalDetail(reportId);
      await render();
    } catch (error) {
      toast((error && error.message) || '서명을 저장하지 못했습니다.', { tone: 'error', duration: 7000 });
    } finally {
      state.busy = false;
    }
  }

  /** ③ PDF — 한글 · 사진 콜라주 · 오늘 요일 공정 전체 · 서명란을 담은 A4 파일 */
  async function downloadReportPdf(reportId, button) {
    if (state.busy) return;
    state.busy = true;
    if (button) setBusy(button, true, 'PDF 만드는 중…');
    try {
      const report = await store.getReport(reportId, { actor: state.session });
      if (!report) throw new Error('보고를 찾지 못했습니다.');
      const site = report.siteId ? await store.getSite(report.siteId).catch(() => null) : null;
      const contractNo = await contractNoOf(site).catch(() => '');
      const built = await buildReportPdf(report, site, {
        photos: await pdfPhotoList(report),
        contractNo,
        managerName: managerNameNow(),
      });
      const outcome = await savePdf(built);
      if (outcome === 'downloaded') toast(`PDF ${built.pageCount}쪽을 내려받았습니다. (${built.fileName})`, { duration: 6000 });
      else if (outcome === 'shared') toast(`PDF ${built.pageCount}쪽을 공유했습니다.`);
      else toast('PDF 를 만들었지만 저장하지 못했습니다. 다시 시도해 주세요.', { tone: 'error' });
      window.__kecLastPdf = { name: built.fileName, pages: built.pageCount, bytes: built.bytes, at: new Date().toISOString() };
    } catch (error) {
      toast((error && error.message) || 'PDF 를 만들지 못했습니다.', { tone: 'error', duration: 8000 });
    } finally {
      state.busy = false;
      if (button) setBusy(button, false);
    }
  }

  /** PDF 에 넣을 사진 — 저장된 썸네일(작은 그림)을 그대로 씁니다. */
  async function pdfPhotoList(report) {
    return previewPhotoList(report);
  }

  /** PDF 파일 저장 · 공유 (휴대폰은 공유 창, PC 는 내려받기) */
  async function savePdf({ blob, fileName }) {
    const file = new File([blob], fileName, { type: 'application/pdf' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: fileName });
        return 'shared';
      } catch (error) {
        if (error && error.name === 'AbortError') return 'cancelled';
      }
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return 'downloaded';
  }

  /** 업장에 연결된 계약서 번호 — 없으면 빈칸(계약서 미연결). */
  async function contractNoOf(site) {
    if (!site) return '';
    const id = site.contractId || '';
    if (!id) return '';
    try {
      const contract = await store.getContract(id);
      return (contract && (contract.no || '')) || '';
    } catch (error) {
      return '';
    }
  }

  /* ---------------- 고객 소통방 (v2.24.0 · #5425) ---------------- */

  /** 업장별 가장 최근 보고 한 건 — 소통방 목록에 마지막 발송일을 보여 줍니다. */
  function latestBySiteOf(reports) {
    const map = {};
    (reports || []).forEach((report) => {
      if (!report || !report.siteId) return;
      const current = map[report.siteId];
      const key = `${report.date || ''} ${report.time || ''}`;
      const currentKey = current ? `${current.date || ''} ${current.time || ''}` : '';
      if (!current || key > currentKey) map[report.siteId] = report;
    });
    return map;
  }

  /**
   * 고객 소통방(고객사 방) — 최고관리자 · 부관리자가 함께 봅니다.
   *  업장을 누르면 고객이 보는 방이 열립니다. 금액 · 계약서 · 고객 개인정보는 넣지 않습니다.
   */
  function customerRoomsPanelTemplate({ sites = [], accounts = null, complaints = [], lastBySite = {} }) {
    // accounts 를 넘기지 않으면(부관리자) 고객 계정 수는 그리지 않습니다 — 개인정보는 최고관리자만.
    const customers = Array.isArray(accounts) ? accounts.filter((row) => row.role === 'customer') : null;
    const openBy = (siteId) =>
      (complaints || []).filter((row) => (row.siteId || '') === siteId && isComplaintOpen(row)).length;
    return `
      <section class="panel customer-rooms" data-customer-rooms>
        <div class="section-head">
          <h2>고객 소통방</h2>
          <p>${sites.length}곳 · 최고관리자 · 부관리자</p>
        </div>
        <p class="tiny muted customer-rooms__lead">
          업장을 누르면 그 고객사가 보는 <strong>소통방(고객사 방)</strong>이 열립니다. 부관리자도 함께 확인합니다 —
          금액 · 계약서 · 고객 개인정보는 최고관리자만 봅니다.
        </p>
        <div class="customer-rooms__list">
          ${sites
            .map((site) => {
              const roomUsers = customers ? customers.filter((row) => row.siteId === site.id) : null;
              const last = lastBySite[site.id] || null;
              const open = openBy(site.id);
              return `
              <button class="customer-room" type="button" data-open-customer-room="${esc(site.code || site.id)}" data-room-site="${esc(site.id)}">
                <span class="customer-room__main">
                  <strong>${esc(site.name)}</strong>
                  <span>${last ? `최근 보고 ${esc(String(last.date || '').slice(5).replace('-', '.'))} ${esc(last.time || '')}` : '아직 보낸 보고 없음'}</span>
                </span>
                <span class="customer-room__meta">
                  ${open ? `<span class="badge badge--wait">민원 ${open}</span>` : ''}
                  ${
                    roomUsers
                      ? `<span class="badge ${roomUsers.length ? 'badge--done' : 'badge--wait'}">${roomUsers.length ? `고객 계정 ${roomUsers.length}` : '고객 계정 없음'}</span>`
                      : ''
                  }
                </span>
                <span class="customer-room__open" aria-hidden="true">›</span>
              </button>`;
            })
            .join('')}
        </div>
      </section>`;
  }

  /* ---------------- 7단계 — 특이사항 · 추가 영업 (기획서 21장) ---------------- */

  function issueThumbsTemplate(issue) {
    const photos = issue.photos || [];
    if (!photos.length) return '';
    return `<div class="issue-thumbs">${photos
      .map(
        (photo, index) => `
        <button class="photo-btn" type="button" data-issue-photo="${esc(issue.id)}" data-issue-site="${esc(issue.siteId)}"
                data-issue-photo-index="${index}" aria-label="특이사항 사진 크게 보기">
          <img src="${esc(store.photoThumbUrl(photo))}" alt="${esc(photo.caption || '특이사항 사진')}" loading="lazy" decoding="async">
        </button>`,
      )
      .join('')}</div>`;
  }

  /** 특이사항에 연결된 추가 견적 — 초안이면 금액 입력 + [고객에게 발송]. */
  function issueQuoteBlockTemplate(issue) {
    if (!issue.quoteId) return '';
    const amount = issue.quoteAmount ? fmtWon(issue.quoteAmount) : '금액 미정';
    if (issue.quoteStatus === 'draft') {
      return `
        <div class="issue-quote" data-issue-quote="${esc(issue.id)}">
          <div class="issue-quote__head">
            <strong>${esc(issue.quoteNo || '추가 견적')} · 초안</strong>
            <span class="badge badge--wait">고객 발송 전</span>
          </div>
          <div class="field-row issue-quote__amount">
            <div class="field">
              <label for="issue-amount-${esc(issue.id)}">추가 작업 금액(원)</label>
              <input class="input" id="issue-amount-${esc(issue.id)}" type="number" inputmode="numeric" min="0" step="1000"
                     data-issue-amount="${esc(issue.id)}" value="${esc(issue.quoteAmount || '')}" placeholder="예: 150000">
            </div>
            <button class="btn btn--quiet btn--sm" type="button" data-issue-amount-save="${esc(issue.id)}">금액 저장</button>
          </div>
          <p class="tiny muted">현재 ${esc(amount)} · 고객에게 보낼 항목은 <strong>${esc(issueTitleOf(issue))}</strong> 입니다. 업장 정보·연락처·사진은 견적서에 함께 들어가 있습니다.</p>
          <div class="btn-row btn-row--stack">
            <button class="btn btn--primary btn--sm" type="button" data-issue-quote-send="${esc(issue.id)}">고객에게 발송</button>
            <button class="btn btn--quiet btn--sm" type="button" data-open-quote="${esc(issue.quoteId)}">견적서 보기</button>
          </div>
        </div>`;
    }
    const decision = issue.customerDecision === 'approved'
      ? { label: '고객 승인', badge: 'badge--done' }
      : issue.customerDecision === 'declined'
        ? { label: '고객 보류', badge: 'badge--wait' }
        : { label: '고객 확인 대기', badge: 'badge--revise' };
    const sentDate = issue.quoteSentAt ? String(issue.quoteSentAt).slice(0, 10) : '';
    return `
      <div class="issue-quote" data-issue-quote="${esc(issue.id)}">
        <div class="issue-quote__head">
          <strong>${esc(issue.quoteNo || '추가 견적')} · ${esc(amount)}</strong>
          <span class="badge ${decision.badge}">${esc(decision.label)}</span>
        </div>
        <p class="tiny muted">${esc((QUOTE_STATUS[issue.quoteStatus] || {}).label || '발송 완료')}${sentDate ? ` · 발송 ${esc(fmtDateLong(sentDate))}` : ''}</p>
        <div class="btn-row">
          <button class="btn btn--quiet btn--sm" type="button" data-open-quote="${esc(issue.quoteId)}">견적서 보기</button>
        </div>
      </div>`;
  }

  function issueCardTemplate(issue) {
    const key = issueStatusKey(issue);
    const status = ISSUE_STATUS[key] || ISSUE_STATUS.discovered;
    const reporter = [issue.leader, issue.leaderRole].filter(Boolean).join(' ');
    const date = issue.date ? fmtDateLong(issue.date) : '';
    const finished = key === 'done' || key === 'closed';
    const closeDraft = state.issueClose && state.issueClose.id === issue.id ? state.issueClose : null;
    const buttons = [];
    if (!finished) {
      if (!issue.quoteId) {
        buttons.push(`<button class="btn btn--primary btn--sm" type="button" data-issue-draft="${esc(issue.id)}" data-issue-site="${esc(issue.siteId)}">추가 견적 초안 만들기</button>`);
      }
      buttons.push(`<button class="btn btn--quiet btn--sm" type="button" data-issue-complete="${esc(issue.id)}" data-issue-site="${esc(issue.siteId)}" data-issue-kind="done">${key === 'quoted' || key === 'scheduled' ? '작업 완료' : '현장 처리 완료'}</button>`);
      buttons.push(`<button class="btn btn--quiet btn--sm" type="button" data-issue-complete="${esc(issue.id)}" data-issue-site="${esc(issue.siteId)}" data-issue-kind="closed">보류 · 종결</button>`);
    }
    return `
      <article class="issue-card issue-card--${esc(key)}" data-issue-card="${esc(issue.id)}" data-issue-status="${esc(key)}" data-issue-site="${esc(issue.siteId)}">
        <div class="issue-card__head">
          <div>
            <strong>${esc(issue.siteName || '')}</strong>
            <span class="issue-card__meta">${esc([issue.reportNo, reporter, date].filter(Boolean).join(' · '))}</span>
          </div>
          <span class="badge ${status.badge}" data-issue-badge>${esc(status.label)}</span>
        </div>
        <p class="issue-card__note">${esc(issue.note || '사진으로 등록된 특이사항입니다.')}</p>
        ${issueThumbsTemplate(issue)}
        ${issueQuoteBlockTemplate(issue)}
        ${buttons.length ? `<div class="btn-row issue-card__actions">${buttons.join('')}</div>` : ''}
        ${finished && issue.resolution && issue.resolution.note ? `<p class="issue-card__result"><strong>${issue.resolution.kind === 'closed' ? '보류 사유' : '처리 내용'}</strong> ${esc(issue.resolution.note)}</p>` : ''}
        ${
          closeDraft
            ? `<div class="issue-close" data-issue-close-form="${esc(issue.id)}">
                 <label class="tiny muted" for="issue-close-${esc(issue.id)}">${closeDraft.kind === 'closed' ? '보류 · 종결 사유' : '현장 처리 내용'}</label>
                 <textarea class="textarea" id="issue-close-${esc(issue.id)}" rows="2" maxlength="300"
                   data-issue-close-note="${esc(issue.id)}" placeholder="${closeDraft.kind === 'closed' ? '예: 고객이 다음 분기로 미루기로 함' : '예: 현장에서 세척 · 보수 완료'}">${esc(closeDraft.note || '')}</textarea>
                 <div class="btn-row">
                   <button class="btn btn--primary btn--sm" type="button" data-issue-close-save="${esc(issue.id)}" data-issue-site="${esc(issue.siteId)}">${closeDraft.kind === 'closed' ? '보류로 기록' : '처리 완료로 기록'}</button>
                   <button class="btn btn--quiet btn--sm" type="button" data-issue-close-cancel="${esc(issue.id)}">취소</button>
                 </div>
               </div>`
            : ''
        }
        ${
          issue.history && issue.history.length
            ? `<details class="issue-history"><summary>이력 ${issue.history.length}건</summary><ul>${issue.history
                .slice(0, 6)
                .map((row) => `<li><strong>${esc(row.action)}</strong>${row.actor ? ` · ${esc(row.actor)}` : ''}${row.note ? ` · ${esc(row.note)}` : ''}</li>`)
                .join('')}</ul></details>`
            : ''
        }
      </article>`;
  }

  function issueSalesPanelTemplate({ issues }) {
    const rows = Array.isArray(issues) ? issues : [];
    const stats = issueStats(rows);
    const active = rows.filter((row) => issueStatusKey(row) !== 'done' && issueStatusKey(row) !== 'closed');
    const finished = rows.filter((row) => issueStatusKey(row) === 'done' || issueStatusKey(row) === 'closed');
    return `
      <section class="panel issue-panel" data-issue-panel>
        <div class="section-head">
          <h2>특이사항 · 추가 영업</h2>
          <p>${stats.open ? `미검토 ${stats.open}건` : '미검토 없음'}${stats.active ? ` · 진행 ${stats.active}건` : ''}</p>
        </div>
        <p class="tiny muted" style="margin:-4px 0 12px">
          보고서에 적힌 특이사항은 자동으로 모입니다. <strong>[추가 견적 초안 만들기]</strong>를 누르면 업장 정보 · 고객 연락처 · 특이사항 내용 · 사진이 연결된
          추가 작업 견적이 만들어지고, 금액을 넣어 <strong>고객에게 발송</strong>하면 고객 방 ① 견적에서 확인 · 승인합니다.
        </p>
        <div class="issue-summary">
          <span class="badge ${ISSUE_STATUS.discovered.badge}">발견 ${stats.discovered}</span>
          <span class="badge ${ISSUE_STATUS.reviewing.badge}">검토 ${stats.reviewing}</span>
          <span class="badge ${ISSUE_STATUS.quoted.badge}">추가 견적 ${stats.quoted + stats.scheduled}</span>
          <span class="badge ${ISSUE_STATUS.done.badge}">완료 ${stats.done}</span>
          <span class="badge ${ISSUE_STATUS.closed.badge}">보류 ${stats.closed}</span>
        </div>
        ${active.length ? `<div class="stack-10" data-issue-list="open">${active.map(issueCardTemplate).join('')}</div>` : '<p class="tiny muted">처리할 특이사항이 없습니다.</p>'}
        ${
          finished.length
            ? `<details class="issue-closed"><summary>완료 · 보류 ${finished.length}건</summary>
                 <div class="stack-10" style="margin-top:8px" data-issue-list="closed">${finished.map(issueCardTemplate).join('')}</div>
               </details>`
            : ''
        }
      </section>`;
  }

  /* ---------------- 9단계 — 청구 · 입금 · 미수금 · 도급 정산 (기획서 22·23장) ---------------- */

  function billingFilterRows(rows, filter) {
    const list = Array.isArray(rows) ? rows : [];
    if (filter === 'unpaid') return list.filter((row) => row.status === 'billed' || row.status === 'overdue');
    if (filter === 'overdue') return list.filter((row) => row.status === 'overdue');
    if (filter === 'scheduled') return list.filter((row) => row.status === 'scheduled');
    if (filter === 'paid') return list.filter((row) => row.status === 'paid');
    return list;
  }

  /** 청구 한 건 — 금액 · 납기 · 세금계산서 · 상태, 바로 처리 버튼. */
  function invoiceCardTemplate(invoice) {
    const key = invoice.status || invoiceStatusKey(invoice);
    const meta = INVOICE_STATUS[key] || INVOICE_STATUS.scheduled;
    const paidLine = key === 'paid' && invoice.paidAt
      ? ` · 입금 ${fmtDateLong(invoice.paidAt)}${invoice.paidAmount && invoice.paidAmount !== invoice.total ? ` (${fmtWon(invoice.paidAmount)})` : ''}`
      : '';
    const taxLine = invoice.taxInvoice === 'issued'
      ? ` · 세금계산서 발행${invoice.taxIssuedAt ? ` ${String(invoice.taxIssuedAt).slice(0, 10)}` : ''}`
      : ' · 세금계산서 미발행';
    const buttons = [];
    buttons.push(
      `<button class="btn btn--quiet btn--sm" type="button" data-billing-tax="${esc(invoice.id)}" data-billing-site="${esc(invoice.siteId)}">${invoice.taxInvoice === 'issued' ? '발행 취소' : '세금계산서 발행'}</button>`,
    );
    if (key === 'scheduled') {
      buttons.push(`<button class="btn btn--primary btn--sm" type="button" data-billing-billed="${esc(invoice.id)}" data-billing-site="${esc(invoice.siteId)}">청구 완료</button>`);
    }
    if (key === 'billed' || key === 'overdue') {
      buttons.push(`<button class="btn btn--primary btn--sm" type="button" data-billing-paid="${esc(invoice.id)}" data-billing-site="${esc(invoice.siteId)}">입금 완료</button>`);
    }
    const open = state.billing.open === invoice.id;
    return `
      <article class="billing-card billing-card--${esc(key)}" data-invoice-card="${esc(invoice.id)}" data-invoice-site="${esc(invoice.siteId)}" data-invoice-status="${esc(key)}">
        <div class="billing-card__head">
          <div>
            <strong>${esc(invoice.siteName || '')}</strong>
            <span>${esc(invoice.invoiceNo)} · ${esc(invoice.kindLabel || '')}${invoice.title ? ` · ${esc(invoice.title)}` : ''}</span>
          </div>
          <span class="badge ${meta.badge}" data-invoice-badge>${esc(invoice.statusLabel || meta.label)}</span>
        </div>
        <div class="billing-card__money">
          <span>공급가 <strong>${esc(fmtNumber(invoice.amount))}</strong></span>
          <span>부가세 <strong>${esc(fmtNumber(invoice.vat))}</strong></span>
          <span class="billing-card__total">합계 <strong>${esc(fmtWon(invoice.total))}</strong></span>
        </div>
        <p class="tiny muted">
          납기 ${invoice.dueDate ? esc(fmtDateLong(invoice.dueDate)) : '미정'}${esc(taxLine)}${esc(paidLine)}
          ${key === 'overdue' ? '<span class="billing-card__late"> · 납기 지남</span>' : ''}
        </p>
        <div class="btn-row">${buttons.join('')}</div>
        ${
          key === 'paid'
            ? ''
            : `<div class="billing-edit">
                 <button class="billing-edit__toggle" type="button" data-billing-open="${esc(invoice.id)}">${open ? '닫기' : '금액 · 납기 수정'}</button>
                 ${
                   open
                     ? `<div class="billing-edit__box" data-billing-edit="${esc(invoice.id)}">
                          <div class="field-row">
                            <div class="field"><label>공급가(원)</label><input class="input" type="number" inputmode="numeric" min="0" step="1000" data-billing-amount value="${esc(invoice.amount)}"></div>
                            <div class="field"><label>부가세(원)</label><input class="input" type="number" inputmode="numeric" min="0" step="1000" data-billing-vat value="${esc(invoice.vat)}"></div>
                          </div>
                          <div class="field"><label>납기일</label><input class="input" type="date" data-billing-due value="${esc(invoice.dueDate || '')}"></div>
                          <div class="btn-row">
                            <button class="btn btn--primary btn--sm" type="button" data-billing-save="${esc(invoice.id)}" data-billing-site="${esc(invoice.siteId)}">저장</button>
                            ${key === 'scheduled' ? `<button class="btn btn--quiet btn--sm" type="button" data-billing-cancel="${esc(invoice.id)}" data-billing-site="${esc(invoice.siteId)}">청구 취소</button>` : ''}
                          </div>
                        </div>`
                     : ''
                 }
               </div>`
        }
        ${
          invoice.history && invoice.history.length
            ? `<details class="billing-history"><summary>이력 ${invoice.history.length}건</summary><ul>${invoice.history
                .slice(0, 5)
                .map((row) => `<li><strong>${esc(row.action)}</strong>${row.actor ? ` · ${esc(row.actor)}` : ''}${row.note ? ` · ${esc(row.note)}` : ''}</li>`)
                .join('')}</ul></details>`
            : ''
        }
      </article>`;
  }

  /** 고객이 승인했지만 아직 청구하지 않은 추가 작업 — 그 달 추가 청구로 만듭니다. */
  function extraInvoicePickerTemplate({ quotes, invoices, month }) {
    const billed = new Set((invoices || []).map((row) => row.quoteId).filter(Boolean));
    const rows = (quotes || []).filter(
      (quote) => isExtraQuote(quote) && quote.customerDecision === 'approved' && !billed.has(quote.id),
    );
    if (!rows.length) return '';
    const picked = state.billing.extraQuoteId || (rows[0] && rows[0].id) || '';
    const target = rows.find((quote) => quote.id === picked) || rows[0];
    return `
      <div class="billing-extra" data-billing-extra>
        <p class="details-head">추가 작업 청구 만들기</p>
        <p class="tiny muted">고객이 승인한 추가 작업 견적을 그 달 청구로 올립니다. 금액은 견적 금액이며, 필요하면 고쳐서 저장할 수 있습니다.</p>
        <div class="field">
          <label for="billing-extra-quote">추가 작업 견적</label>
          <select class="input" id="billing-extra-quote" data-billing-extra-quote>
            ${rows
              .map(
                (quote) => `<option value="${esc(quote.id)}"${quote.id === picked ? ' selected' : ''}>${esc(
                  `${quote.no} · ${quote.clientCompany || ''} · ${fmtWon(quote.amount)}`,
                )}</option>`,
              )
              .join('')}
          </select>
        </div>
        <div class="field-row">
          <div class="field"><label for="billing-extra-amount">청구 금액(공급가)</label><input class="input" id="billing-extra-amount" type="number" inputmode="numeric" min="0" step="1000" data-billing-extra-amount value="${esc(target ? target.amount : '')}"></div>
        </div>
        <button class="btn btn--quiet btn--sm" type="button" data-billing-extra-create>${esc(billingMonthLabel(month))} 추가 청구 만들기</button>
      </div>`;
  }

  function billingPanelTemplate({ summary, invoices, payouts, quotes, sites }) {
    const month = summary.month;
    const rows = billingFilterRows(invoices, state.billing.filter);
    const stats = invoiceStats(invoices);
    const filters = [
      { key: '', label: `전체 ${invoices.length}` },
      { key: 'unpaid', label: `미수 · 연체 ${stats.billed + stats.overdue}` },
      { key: 'billed', label: `청구 ${stats.billed}` },
      { key: 'scheduled', label: `예정 ${stats.scheduled}` },
      { key: 'paid', label: `입금 ${stats.paid}` },
    ];
    const withAmount = (sites || []).filter((site) => site.contract && site.contract.contractAmount > 0).length;
    return `
      <section class="panel billing-panel" data-billing-panel>
        <div class="section-head">
          <h2>청구 · 입금 · 미수금</h2>
          <p>${esc(summary.monthLabel)}</p>
        </div>
        <div class="billing-month">
          <button class="billing-month__nav" type="button" data-billing-month="prev">‹ ${esc(billingMonthLabel(shiftBillingMonth(month, -1)))}</button>
          <strong>${esc(summary.monthLabel)}</strong>
          <button class="billing-month__nav" type="button" data-billing-month="next">${esc(billingMonthLabel(shiftBillingMonth(month, 1)))} ›</button>
        </div>
        <div class="billing-totals">
          <div><span>계약 매출 (월)</span><strong data-billing-total="contract">${esc(fmtWon(summary.contractMonthly))}</strong></div>
          <div><span>청구 합계</span><strong data-billing-total="invoiced">${esc(fmtWon(summary.invoicedTotal))}</strong></div>
          <div><span>입금 완료</span><strong data-billing-total="paid">${esc(fmtWon(summary.paidTotal))}</strong></div>
          <div class="billing-totals__unpaid"><span>미수금</span><strong data-billing-total="unpaid">${esc(fmtWon(summary.unpaidTotal))}</strong></div>
        </div>
        <p class="tiny muted" style="margin:-4px 0 10px">
          계약 매출은 이 달 월 계약금(${withAmount}곳), 청구 합계는 이 달 청구서 합계입니다.
          ${summary.scheduledTotal ? `그중 아직 청구 전인 예정 ${fmtWon(summary.scheduledTotal)}.` : ''}
          ${summary.overdueTotal ? `납기가 지난 연체 ${fmtWon(summary.overdueTotal)}은 바로 아래에서 처리하세요.` : ''}
          ${summary.taxPending ? `세금계산서 미발행 ${summary.taxPending}건.` : ''}
        </p>
        <div class="btn-row btn-row--stack billing-actions">
          <button class="btn btn--primary btn--sm" type="button" data-billing-generate-invoices>이 달 청구 일괄 생성</button>
          <button class="btn btn--quiet btn--sm" type="button" data-billing-generate-payouts>이 달 도급 정산 생성</button>
        </div>
        <p class="tiny muted billing-actions__hint">일괄 생성은 업장 계약의 월 계약금 · 청구일 · 도급금액을 그대로 씁니다. 이미 만든 달은 건너뜁니다.</p>
        <div class="chips billing-filters">
          ${filters
            .map(
              (filter) => `<button class="chip" type="button" data-billing-filter="${esc(filter.key)}" aria-pressed="${state.billing.filter === filter.key}">${esc(filter.label)}</button>`,
            )
            .join('')}
        </div>
        ${rows.length ? `<div class="stack-10" data-billing-list>${rows.map(invoiceCardTemplate).join('')}</div>` : '<p class="tiny muted">이 달 청구가 없습니다. [이 달 청구 일괄 생성]을 눌러 계약에서 만들어 보세요.</p>'}
        ${extraInvoicePickerTemplate({ quotes, invoices, month })}
      </section>`;
  }

  /** 팀장 도급 정산 — 업장별 한 줄, [지급 완료]로 실지급일 · 메모를 남깁니다. */
  function payoutCardTemplate(payout) {
    const key = payoutStatusKey(payout);
    const meta = PAYOUT_STATUS[key] || PAYOUT_STATUS.scheduled;
    return `
      <article class="billing-card payout-card" data-payout-card="${esc(payout.id)}" data-payout-site="${esc(payout.siteId)}" data-payout-status="${esc(key)}">
        <div class="billing-card__head">
          <div>
            <strong>${esc(payout.leaderName || '팀장 미정')}</strong>
            <span>${esc(payout.payoutNo)} · ${esc(payout.siteName || '')}</span>
          </div>
          <span class="badge ${meta.badge}" data-payout-badge>${esc(payout.statusLabel || meta.label)}</span>
        </div>
        <div class="billing-card__money">
          <span>도급액 <strong>${esc(fmtNumber(payout.amount))}</strong></span>
          <span>부가세 <strong>${esc(fmtNumber(payout.vat))}</strong></span>
          <span class="billing-card__total">지급액 <strong>${esc(fmtWon(payout.total))}</strong></span>
        </div>
        <p class="tiny muted">지급일 ${payout.dueDate ? esc(fmtDateLong(payout.dueDate)) : '미정'}${key === 'paid' && payout.paidAt ? ` · 지급 ${esc(fmtDateLong(payout.paidAt))}` : ''}${payout.note ? ` · ${esc(payout.note)}` : ''}</p>
        ${key === 'paid' ? '' : `<div class="btn-row"><button class="btn btn--primary btn--sm" type="button" data-payout-paid="${esc(payout.id)}" data-payout-site="${esc(payout.siteId)}">지급 완료</button></div>`}
      </article>`;
  }

  function payoutPanelTemplate({ payouts }) {
    const stats = payoutStats(payouts);
    const mine = sortByLeader(payouts);
    return `
      <section class="panel payout-panel" data-payout-panel>
        <div class="section-head">
          <h2>팀장 도급 정산</h2>
          <p>${stats.scheduledCount ? `정산 예정 ${stats.scheduledCount}건` : '정산 예정 없음'}${stats.paidCount ? ` · 지급 완료 ${stats.paidCount}건` : ''}</p>
        </div>
        <div class="billing-totals">
          <div><span>정산 예정</span><strong data-payout-total="scheduled">${esc(fmtWon(stats.scheduled))}</strong></div>
          <div><span>지급 완료</span><strong data-payout-total="paid">${esc(fmtWon(stats.paid))}</strong></div>
        </div>
        <p class="tiny muted" style="margin:-4px 0 10px">업장 도급금액과 팀장 도급계약서 지급일(익월 15일)로 만듭니다. 부가세는 도급액의 10%로 잡혀 있습니다.</p>
        ${mine.length ? `<div class="stack-10" data-payout-list>${mine.map(payoutCardTemplate).join('')}</div>` : '<p class="tiny muted">이 달 도급 정산이 없습니다. [이 달 도급 정산 생성]을 눌러 만들어 보세요.</p>'}
      </section>`;
  }

  /* ---------------- v2.39.0 — 주간·야간 일할 정산 · 수동 등록 · A/S ---------------- */

  /** 한 줄 요약 — 날짜 · 담당자 · 사진 수 · 메모 (A/S 배지 포함). */
  function workEntryLine(row, { removable = false } = {}) {
    const kindBadge = row.kind === 'as'
      ? '<span class="badge badge--revise" data-as-badge>A/S</span>'
      : '';
    const sourceTag = row.source === 'manual'
      ? `<span class="badge" data-manual-badge>수동 등록${row.createdBy ? ` · ${esc(row.createdBy)}` : ''}</span>`
      : '';
    return `
      <li class="settle-entry" data-settle-entry="${esc(row.id)}">
        <span class="settle-entry__date">${esc(fmtDateLong(row.workDate))}${row.time ? ` ${esc(row.time)}` : ''}</span>
        <span class="settle-entry__who">${esc(row.leaderName || '담당자 미정')}</span>
        ${kindBadge}${sourceTag}
        ${row.kind === 'as' ? '' : `<span class="tiny muted">${row.photos ? `사진 ${row.photos}장` : ''}${row.reportNo ? ` · ${esc(row.reportNo)}` : ''}</span>`}
        ${row.kind === 'as' && row.note ? `<span class="tiny muted">${esc(row.note)}</span>` : ''}
        ${removable
          ? `<span class="settle-entry__btns">
               <button class="link-btn" type="button" data-settle-edit="${esc(row.id)}">수정</button>
               <button class="link-btn" type="button" data-settle-remove="${esc(row.id)}">삭제</button>
             </span>`
          : ''}
      </li>`;
  }

  function settlementCardTemplate(row, accounts) {
    const open = state.settlement.open === row.siteId;
    const leaders = accounts.filter((account) => account.role === 'leader');
    const expectedSource = row.expected.source === 'manual'
      ? '직접 지정'
      : row.expected.source === 'schedule'
        ? '청소 요일 자동'
        : '요일 미설정';
    const formula = row.expected.count > 0
      ? `Math.round(${fmtNumber(row.price)} ÷ ${row.expected.count} × ${row.cap}) = ${fmtWon(row.amount)}`
      : '월 청소횟수가 0 — 청소 요일이나 월 예정 횟수를 정해 주세요.';
    const manualRows = row.entries.filter((entry) => entry.source === 'manual');
    const asRows = row.asEntries;
    const form = state.settlement;
    const editingId = form.editing || '';
    const editing = editingId ? manualRows.find((entry) => entry.id === editingId) || null : null;
    const formValue = (key, fallback = '') => esc(editing ? editing[key] ?? fallback : form[key] ?? fallback);
    return `
      <article class="settle-card${open ? ' is-open' : ''}" data-settle-site="${esc(row.siteId)}">
        <header class="settle-card__head">
          <div>
            <strong>${esc(row.siteName)}</strong>
            <span>${esc(row.siteCode || '')} · <span class="badge ${row.shiftType === 'night' ? 'badge--revise' : 'badge--wait'}" data-shift-badge>${esc(row.shiftLabel)}</span></span>
          </div>
          <div class="settle-card__amount">
            <span>일할 정산</span>
            <strong data-settle-amount="${esc(row.siteId)}">${esc(fmtWon(row.amount))}</strong>
          </div>
        </header>
        <div class="settle-card__math">
          <span>도급가 <strong>${esc(fmtNumber(row.price))}</strong></span>
          <span>월 청소횟수 <strong data-settle-expected>${row.expected.count}</strong> <em>${esc(expectedSource)}</em></span>
          <span>실제 청소횟수 <strong data-settle-actual>${row.actual}</strong></span>
          <span class="settle-card__formula" data-settle-formula>${esc(formula)}</span>
        </div>
        ${
          row.over > 0
            ? `<p class="tiny" data-settle-over>⚠ 예정보다 <strong>${row.over}회 초과</strong> — 정산은 예정 ${row.expected.count}회까지만 계산합니다(도급가를 넘지 않음).</p>`
            : ''
        }
        ${
          row.short > 0 && row.expected.count > 0
            ? `<p class="tiny muted" data-settle-short>예정보다 <strong>${row.short}회 부족</strong> — 그만큼 덜 계산됩니다.</p>`
            : ''
        }
        ${
          row.price > 0 && row.actual === 0
            ? `<p class="tiny muted" data-settle-empty>이 달 청소 기록이 없습니다 — 이대로 [이 달 도급 정산 생성]을 누르면 <strong>도급가 전액</strong>으로 만듭니다. 기록이 있다면 [수동 등록]으로 먼저 채워 주세요.</p>`
            : ''
        }
        ${
          row.byLeader.length > 1 || (row.byLeader[0] && row.byLeader[0].count !== row.actual)
            ? `<ul class="settle-leaders" data-settle-leaders>${row.byLeader
                .map(
                  (group) => `<li><span>${esc(group.leaderName)}</span><em>${group.count}회</em><strong>${esc(fmtWon(group.amount))}</strong></li>`,
                )
                .join('')}</ul>`
            : ''
        }
        <div class="btn-row">
          <button class="btn btn--quiet btn--sm" type="button" data-settle-open="${esc(row.siteId)}">${open ? '접기' : '수동 등록 · A/S 기록'}</button>
        </div>
        ${
          open
            ? `<div class="settle-detail" data-settle-detail>
                 <div class="settle-form">
                   <p class="details-head">청소 실적 수동 ${editing ? '수정' : '등록'} <span class="tiny muted">최고관리자(대표) 전용 — 앱 사용이 미숙한 인원의 청소를 대신 넣어 줍니다.</span></p>
                   <div class="field-row">
                     <div class="field"><label>청소 기준일</label><input class="input" type="date" data-settle-date value="${formValue('workDate')}"></div>
                     <div class="field"><label>담당자</label>
                       <select class="input" data-settle-leader>
                         <option value="">— 담당자 선택 —</option>
                         ${leaders.map((account) => `<option value="${esc(account.id)}"${(editing ? editing.leaderId : form.leaderId) === account.id ? ' selected' : ''}>${esc(account.name)} ${esc(account.title || '팀장')}</option>`).join('')}
                       </select>
                     </div>
                   </div>
                   <div class="field-row">
                     <div class="field"><label>구분</label>
                       <select class="input" data-settle-kind>
                         <option value="regular"${(editing ? editing.kind : form.kind) === 'as' ? '' : ' selected'}>정규 청소 (횟수 · 정산 포함)</option>
                         <option value="as"${(editing ? editing.kind : form.kind) === 'as' ? ' selected' : ''}>A/S 청소 (0원 · 횟수 제외)</option>
                       </select>
                     </div>
                     <div class="field"><label>메모</label><input class="input" type="text" maxlength="200" data-settle-note value="${formValue('note')}" placeholder="예: 앱 미숙 — 대표가 대신 등록"></div>
                   </div>
                   <p class="tiny muted">야간 업장은 <strong>청소 완료예정일</strong>을 골라 주세요(전날 저녁 청소 → 익일). 등록·수정·삭제는 업장 이력에 남습니다.</p>
                   <div class="btn-row">
                     <button class="btn btn--primary btn--sm" type="button" data-settle-add="${esc(row.siteId)}" ${state.settlement.busy ? 'disabled' : ''}>${editing ? '수정 저장' : '수동 등록 저장'}</button>
                     ${editing ? `<button class="btn btn--quiet btn--sm" type="button" data-settle-cancel-edit="${esc(row.siteId)}">수정 취소</button>` : ''}
                   </div>
                 </div>
                 <p class="details-head">수동 등록 내역 ${manualRows.length ? `(${manualRows.length}건)` : ''}</p>
                 ${manualRows.length
                   ? `<ul class="settle-entries" data-settle-manual-list>${manualRows.map((entry) => workEntryLine(entry, { removable: true })).join('')}</ul>`
                   : '<p class="tiny muted">수동 등록 내역이 없습니다.</p>'}
                 <p class="details-head">A/S 청소 기록 ${asRows.length ? `(${asRows.length}건)` : ''} <span class="tiny muted">— 도급 요금 · 횟수에 더해지지 않습니다(0원)</span></p>
                 ${asRows.length
                   ? `<ul class="settle-entries" data-settle-as-list>${asRows.map((entry) => workEntryLine(entry)).join('')}</ul>`
                   : '<p class="tiny muted">A/S 청소 기록이 없습니다.</p>'}
                 <p class="details-head">이 달 정규 청소 ${row.actual}건</p>
                 ${row.regularEntries.length
                   ? `<ul class="settle-entries" data-settle-regular-list>${row.regularEntries.map((entry) => workEntryLine(entry)).join('')}</ul>`
                   : '<p class="tiny muted">이 달 사진 보고가 없습니다.</p>'}
               </div>`
            : ''
        }
      </article>`;
  }

  function settlementPanelTemplate({ settlement, accounts }) {
    if (!settlement) return '';
    const { totals } = settlement;
    return `
      <section class="panel settlement-panel" data-settlement-panel>
        <div class="section-head">
          <h2>주간 · 야간 일할 정산</h2>
          <p>${esc(settlement.monthLabel)} · 업장 ${settlement.rows.length}곳</p>
        </div>
        <div class="billing-totals">
          <div><span>일할 정산 합계</span><strong data-settle-total="amount">${esc(fmtWon(totals.amount))}</strong></div>
          <div><span>예정 횟수</span><strong data-settle-total="expected">${totals.expected}회</strong></div>
          <div><span>실제 횟수</span><strong data-settle-total="actual">${totals.actual}회</strong></div>
          <div><span>A/S 청소</span><strong data-settle-total="as">${totals.asCount}건 · 0원</strong></div>
        </div>
        <p class="tiny muted" style="margin:-4px 0 10px">
          <strong>일할 금액 = Math.round(도급가 ÷ 월 청소횟수 × 실제 청소횟수)</strong> — 원 단위 반올림.
          실제 횟수는 사진 보고 + 대표 수동 등록(정규 청소)이며, A/S 청소는 횟수 · 금액에 더하지 않습니다.
        </p>
        ${settlement.rows.length
          ? `<div class="stack-10" data-settle-list>${settlement.rows.map((row) => settlementCardTemplate(row, accounts)).join('')}</div>`
          : '<p class="tiny muted">등록된 업장이 없습니다.</p>'}
      </section>`;
  }

  /** 정산 목록을 팀장별로 묶어 보여 줍니다(이름 → 지급일 순). */
  function sortByLeader(payouts) {
    const rows = Array.isArray(payouts) ? payouts.slice() : [];
    return rows.sort((a, b) => {
      const byName = String(a.leaderName || '').localeCompare(String(b.leaderName || ''), 'ko');
      if (byName) return byName;
      return String(a.dueDate || '').localeCompare(String(b.dueDate || ''));
    });
  }

  /* ---------------- 10단계 — 컴플레인 · 100점 평가 처리 ---------------- */

  async function submitEvaluation(form) {
    if (state.busy) return;
    const contractId = form.dataset.evalForm;
    const itemScores = {};
    form.querySelectorAll('[data-eval-item]').forEach((input) => {
      itemScores[input.dataset.evalItem] = Number(input.value) || 0;
    });
    const memo = form.querySelector('[data-eval-memo]')?.value || '';
    state.busy = true;
    try {
      const saved = await store.saveStaffEvaluation(
        {
          staffContractId: contractId,
          month: state.evaluation.month,
          itemScores,
          memo,
          evaluatorName: state.session ? state.session.name : '',
        },
        { actor: state.session },
      );
      state.evaluation.draft = saved.itemScores;
      state.evaluation.memo = saved.memo;
      await render();
      toast(`${saved.name} ${billingMonthLabel(saved.month)} 평가를 ${saved.total}점 ${saved.grade}로 저장했습니다. 감점 ${saved.penalty}점 반영.`, { duration: 8000 });
    } catch (error) {
      toast(error.message || '평가를 저장하지 못했습니다.', { tone: 'error' });
    } finally {
      state.busy = false;
    }
  }

  async function submitComplaintForm(form) {
    if (state.busy) return;
    state.busy = true;
    try {
      const saved = await store.addComplaint(
        {
          siteId: form.querySelector('[data-complaint-site]')?.value || '',
          type: form.querySelector('[data-complaint-type]')?.value || 'etc',
          title: form.querySelector('[data-complaint-title]')?.value || '',
          content: form.querySelector('[data-complaint-content]')?.value || '',
          reporterName: state.session ? state.session.name : '대표',
        },
        { actor: state.session },
      );
      await render();
      toast(`컴플레인 ${saved.no || ''}을 접수했습니다.`, { duration: 7000 });
    } catch (error) {
      toast(error.message || '컴플레인을 접수하지 못했습니다.', { tone: 'error' });
    } finally {
      state.busy = false;
    }
  }

  function complaintBoxOf(button) {
    const card = button.closest('[data-complaint-card]');
    return card ? card.querySelector('[data-complaint-handle-box]') : null;
  }

  /** v2.17.0 — 대표도 민원 · 문의에 바로 답변을 남깁니다(고객 화면에 「대표」로 표시). */
  async function submitComplaintReply(form) {
    const siteId = form.dataset.complaintSite;
    const complaintId = form.dataset.complaintReplyForm;
    const content = form.querySelector('[data-complaint-reply-content]')?.value || '';
    if (!content.trim()) {
      toast('답변 내용을 적어 주세요.', { tone: 'error' });
      return;
    }
    if (state.busy) return;
    state.busy = true;
    const button = form.querySelector('button[type=submit]');
    if (button) setBusy(button, true, '보내는 중…');
    try {
      await store.replyComplaint(siteId, complaintId, { content }, { actor: state.session });
      await render();
      toast('답변을 등록했습니다. 고객 화면에 대표 · 답변 시각과 함께 표시됩니다.', { duration: 8000 });
    } catch (error) {
      toast(error.message || '답변을 등록하지 못했습니다.', { tone: 'error' });
      if (button) setBusy(button, false);
    } finally {
      state.busy = false;
    }
  }

  /** 답변 없이 처리 상태만 「확인 중」으로. */
  async function setComplaintChecking(button) {
    try {
      await store.replyComplaint(
        button.dataset.complaintSite,
        button.dataset.complaintReplyCheck,
        { status: 'handling' },
        { actor: state.session },
      );
      await render();
      toast('확인 중으로 바꿨습니다. 고객 화면에도 표시됩니다.');
    } catch (error) {
      toast(error.message || '상태를 바꾸지 못했습니다.', { tone: 'error' });
    }
  }

  async function setComplaintStatus(button, status) {
    try {
      await store.updateComplaint(
        button.dataset.complaintSite,
        button.dataset.complaintHandle,
        { status, by: state.session ? state.session.name : '' },
        { actor: state.session },
      );
      await render();
      toast(status === 'resolved' ? '해결 완료로 저장했습니다.' : '조치 중으로 바꿨습니다.');
    } catch (error) {
      toast(error.message || '상태를 바꾸지 못했습니다.', { tone: 'error' });
    }
  }

  async function saveComplaintRequest(button) {
    const box = complaintBoxOf(button);
    const assigneeName = box ? box.querySelector('[data-complaint-assignee]')?.value || '' : '';
    const request = box ? box.querySelector('[data-complaint-request]')?.value || '' : '';
    try {
      await store.updateComplaint(
        button.dataset.complaintSite,
        button.dataset.complaintSave,
        { assigneeName, request, by: state.session ? state.session.name : '' },
        { actor: state.session },
      );
      await render();
      toast(request ? '담당 팀장에게 조치 요청을 전달했습니다. 팀장 화면에 요청 내용과 상태가 보입니다.' : '담당을 저장했습니다.', { duration: 8000 });
    } catch (error) {
      toast(error.message || '조치 요청을 저장하지 못했습니다.', { tone: 'error' });
    }
  }

  async function resolveComplaint(button) {
    const box = complaintBoxOf(button);
    const assigneeName = box ? box.querySelector('[data-complaint-assignee]')?.value || '' : '';
    const request = box ? box.querySelector('[data-complaint-request]')?.value || '' : '';
    const note = box ? box.querySelector('[data-complaint-note]')?.value || '' : '';
    const prevention = box ? box.querySelector('[data-complaint-prevention]')?.value || '' : '';
    try {
      await store.updateComplaint(
        button.dataset.complaintSite,
        button.dataset.complaintResolve,
        { assigneeName, request, resolutionNote: note, preventionNote: prevention, status: 'resolved', by: state.session ? state.session.name : '' },
        { actor: state.session },
      );
      state.complaints.open = '';
      await render();
      toast('해결 완료로 저장했습니다. 고객 화면에 조치 내용이 보입니다.', { duration: 8000 });
    } catch (error) {
      toast(error.message || '해결 완료로 저장하지 못했습니다.', { tone: 'error' });
    }
  }

  async function openComplaintPhoto(complaintId, siteId, startIndex) {
    const complaint = await store.getComplaint(siteId, complaintId, { actor: state.session });
    if (!complaint) return;
    const items = [];
    const base = downloadBaseFor({ siteCode: complaint.siteCode || '', date: String(complaint.createdAt || '').slice(0, 10) }, 'complaint');
    const photos = complaint.photos || [];
    for (let index = 0; index < photos.length; index += 1) {
      const photo = photos[index];
      const url = await store.photoFullUrl(photo);
      if (!url) continue;
      items.push(
        withDownload(
          {
            url,
            caption: [
              complaint.siteName,
              complaint.title,
              complaint.createdAt ? fmtDateLong(String(complaint.createdAt).slice(0, 10)) : '',
            ]
              .filter(Boolean)
              .join(' · '),
          },
          photo,
          `${base}_${index + 1}`,
        ),
      );
    }
    if (!items.length) {
      toast('사진을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.', { tone: 'error' });
      return;
    }
    openLightbox(items, Math.min(Number(startIndex) || 0, items.length - 1));
  }

  async function generateInvoicesForMonth(button) {
    if (state.busy) return;
    const month = billingMonthKey(state.billing.month || '');
    state.busy = true;
    setBusy(button, true, '만드는 중…');
    try {
      const result = await store.generateMonthlyInvoices({
        month,
        by: state.session ? state.session.name : '',
        actor: state.session,
      });
      await render();
      toast(
        result.created
          ? `${billingMonthLabel(month)} 청구 ${result.created}건을 만들었습니다.${result.missing ? ` 계약금 미등록 ${result.missing}곳은 건너뛰었습니다.` : ''}`
          : `새로 만들 청구가 없습니다.${result.skipped ? ` 이미 ${result.skipped}건이 있습니다.` : ''}${result.missing ? ` 계약금 미등록 ${result.missing}곳.` : ''}`,
        { duration: 8000 },
      );
    } catch (error) {
      toast(error.message || '청구를 만들지 못했습니다.', { tone: 'error' });
    } finally {
      state.busy = false;
      setBusy(button, false);
    }
  }

  async function generatePayoutsForMonth(button) {
    if (state.busy) return;
    const month = billingMonthKey(state.billing.month || '');
    // v2.39.0 — 일할 정산은 실제 청소 기록으로 계산합니다. 기록이 덜 잡힌 업장을 먼저 알려
    //  대표가 기록을 채운 뒤 만들지 고를 수 있게 합니다(도급가보다 적게 만들어지는 일 방지).
    const preview = await store.settlementBoard({ month }, { actor: state.session }).catch(() => null);
    if (preview) {
      const partial = preview.rows.filter(
        (row) => row.price > 0 && row.expected.count > 0 && row.actual > 0 && row.actual < row.expected.count,
      );
      const empty = preview.rows.filter((row) => row.price > 0 && row.actual === 0);
      if (partial.length || empty.length) {
        const lines = partial
          .slice(0, 6)
          .map(
            (row) => `· ${row.siteName} ${row.actual}/${row.expected.count}회 → ${fmtWon(row.amount)} (도급가 ${fmtWon(row.price)})`,
          );
        const ok = await confirmDialog({
          title: `${billingMonthLabel(month)} 도급 정산을 만들까요?`,
          message: [
            partial.length
              ? `실제 청소 기록이 예정보다 적은 업장 ${partial.length}곳은 그 횟수만큼만 계산됩니다.`
              : '',
            ...lines,
            partial.length > lines.length ? `· 그 밖 ${partial.length - lines.length}곳` : '',
            empty.length ? `기록이 하나도 없는 ${empty.length}곳은 도급가 전액으로 만듭니다.` : '',
            '기록이 빠졌다면 [수동 등록]으로 먼저 채워 주세요.',
          ]
            .filter(Boolean)
            .join('\n'),
          confirmLabel: '일할로 정산 만들기',
        });
        if (!ok) return;
      }
    }
    state.busy = true;
    setBusy(button, true, '만드는 중…');
    try {
      const result = await store.generateMonthlyPayouts({
        month,
        by: state.session ? state.session.name : '',
        actor: state.session,
      });
      await render();
      toast(
        result.created
          ? `${billingMonthLabel(month)} 팀장 도급 정산 ${result.created}건을 만들었습니다.${result.missing ? ` 담당 팀장 · 도급금액이 없는 ${result.missing}곳은 건너뛰었습니다.` : ''}`
          : `새로 만들 정산이 없습니다.${result.skipped ? ` 이미 ${result.skipped}건이 있습니다.` : ''}`,
        { duration: 8000 },
      );
    } catch (error) {
      toast(error.message || '도급 정산을 만들지 못했습니다.', { tone: 'error' });
    } finally {
      state.busy = false;
      setBusy(button, false);
    }
  }

  /* ---------------- v2.39.0 — 일할 정산 수동 등록 (대표 전용) ---------------- */

  /** 청소 실적 수동 등록 — 정규(횟수 · 정산 포함) 또는 A/S(0원 · 기록만). */
  async function addSettlementManual(button) {
    if (state.settlement.busy) return;
    const siteId = button.dataset.settleAdd;
    const card = button.closest('[data-settle-site]');
    if (!card) return;
    const value = (selector) => {
      const field = card.querySelector(selector);
      return field ? String(field.value || '').trim() : '';
    };
    const date = value('[data-settle-date]');
    const leaderId = value('[data-settle-leader]');
    const kind = value('[data-settle-kind]') === 'as' ? 'as' : 'regular';
    if (!date) {
      toast('청소 기준일을 골라 주세요.', { tone: 'error' });
      return;
    }
    if (!leaderId) {
      toast('담당자를 골라 주세요.', { tone: 'error' });
      return;
    }
    state.settlement.busy = true;
    const editingId = state.settlement.editing || '';
    setBusy(button, true, editingId ? '저장 중…' : '등록 중…');
    try {
      const input = { workDate: date, leaderId, kind, note: value('[data-settle-note]') };
      if (editingId) {
        await store.updateManualWork(siteId, editingId, input, { actor: state.session });
      } else {
        await store.addManualWork(siteId, input, { actor: state.session });
      }
      state.settlement.date = '';
      state.settlement.leaderId = '';
      state.settlement.note = '';
      state.settlement.kind = 'regular';
      state.settlement.editing = '';
      await render();
      toast(
        editingId
          ? '수동 등록을 수정했습니다. 금액이 바뀌면 새로 고친 값을 확인해 주세요.'
          : kind === 'as'
            ? 'A/S 청소를 기록했습니다(정산 횟수 · 금액 제외).'
            : '청소 실적을 수동 등록했습니다(실제 횟수에 포함).',
        { duration: 7000 },
      );
    } catch (error) {
      toast(error.message || '수동 등록하지 못했습니다.', { tone: 'error' });
    } finally {
      state.settlement.busy = false;
      setBusy(button, false);
    }
  }

  /** 수동 등록 수정 — 그 줄의 값(날짜 · 담당자 · 구분 · 메모)을 폼에 올립니다. */
  async function startSettlementEdit(button) {
    const id = button.dataset.settleEdit;
    const card = button.closest('[data-settle-site]');
    const siteId = card ? card.dataset.settleSite : '';
    if (!id || !siteId) return;
    try {
      const rows = await store.listManualWorks(siteId, {}, { actor: state.session });
      const row = rows.find((item) => item.id === id);
      if (!row) return;
      state.settlement.editing = id;
      state.settlement.open = siteId;
      state.settlement.date = row.workDate;
      state.settlement.leaderId = row.leaderId;
      state.settlement.kind = row.kind;
      state.settlement.note = row.note;
      await render();
    } catch (error) {
      toast(error.message || '수동 등록을 불러오지 못했습니다.', { tone: 'error' });
    }
  }

  /** 수동 등록 삭제 — 확인 뒤 지우고 업장 이력에 남깁니다. */
  async function removeSettlementManual(button) {
    if (state.settlement.busy) return;
    const id = button.dataset.settleRemove;
    const card = button.closest('[data-settle-site]');
    const siteId = card ? card.dataset.settleSite : '';
    if (!id || !siteId) return;
    const ok = await confirmDialog({
      title: '수동 등록을 지울까요?',
      message: '이 청소 실적을 삭제합니다. 삭제한 기록도 업장 이력에 남습니다.',
      confirmLabel: '삭제',
      tone: 'danger',
    });
    if (!ok) return;
    state.settlement.busy = true;
    try {
      await store.removeManualWork(siteId, id, { actor: state.session });
      await render();
      toast('수동 등록을 삭제했습니다.');
    } catch (error) {
      toast(error.message || '삭제하지 못했습니다.', { tone: 'error' });
    } finally {
      state.settlement.busy = false;
    }
  }

  async function toggleInvoiceTax(card, button) {
    const siteId = button.dataset.billingSite;
    const invoiceId = button.dataset.billingTax;
    const invoice = await store.getInvoice(siteId, invoiceId, { actor: state.session });
    if (!invoice) return;
    const issuing = invoice.taxInvoice !== 'issued';
    const ok = await confirmDialog({
      title: issuing ? '세금계산서를 발행했나요?' : '세금계산서 발행을 취소할까요?',
      message: `${invoice.invoiceNo} · ${invoice.siteName || ''} · ${fmtWon(invoice.total)}\n${issuing ? '발행일을 오늘로 기록합니다. 실제 발행(홈택스 등)은 직접 하셔야 합니다.' : '발행 기록을 미발행으로 되돌립니다.'}`,
      confirmLabel: issuing ? '발행 완료로 기록' : '취소로 기록',
      tone: issuing ? 'default' : 'danger',
    });
    if (!ok) return;
    setBusy(button, true, '기록 중…');
    try {
      await store.setInvoiceTaxInvoice(siteId, invoiceId, {
        issued: issuing,
        by: state.session ? state.session.name : '',
        actor: state.session,
      });
      await render();
      toast(issuing ? '세금계산서 발행으로 기록했습니다.' : '세금계산서 미발행으로 되돌렸습니다.');
    } catch (error) {
      toast(error.message || '세금계산서 상태를 바꾸지 못했습니다.', { tone: 'error' });
    } finally {
      setBusy(button, false);
    }
  }

  async function markInvoiceBilledFromCard(button) {
    const siteId = button.dataset.billingSite;
    const invoiceId = button.dataset.billingBilled;
    const invoice = await store.getInvoice(siteId, invoiceId, { actor: state.session });
    if (!invoice) return;
    const ok = await confirmDialog({
      title: '청구 완료로 바꿀까요?',
      message: `${invoice.invoiceNo} · ${invoice.siteName || ''} · ${fmtWon(invoice.total)}\n납기 ${invoice.dueDate || '미정'} · 납기가 지나면 자동으로 미수(연체)로 보입니다.`,
      confirmLabel: '청구 완료',
    });
    if (!ok) return;
    setBusy(button, true, '처리 중…');
    try {
      await store.markInvoiceBilled(siteId, invoiceId, { by: state.session ? state.session.name : '', actor: state.session });
      await render();
      toast('청구 완료로 기록했습니다. 입금되면 [입금 완료]를 눌러 주세요.');
    } catch (error) {
      toast(error.message || '청구 완료로 바꾸지 못했습니다.', { tone: 'error' });
    } finally {
      setBusy(button, false);
    }
  }

  async function markInvoicePaidFromCard(button) {
    const siteId = button.dataset.billingSite;
    const invoiceId = button.dataset.billingPaid;
    const invoice = await store.getInvoice(siteId, invoiceId, { actor: state.session });
    if (!invoice) return;
    const ok = await confirmDialog({
      title: '입금 완료로 처리할까요?',
      message: `${invoice.invoiceNo} · ${invoice.siteName || ''} · ${fmtWon(invoice.total)}\n오늘(${fmtDateLong(toISODate())}) 입금으로 기록합니다. 일부만 받았다면 [금액 · 납기 수정]에서 금액을 맞춘 뒤 처리해 주세요.`,
      confirmLabel: '입금 완료',
    });
    if (!ok) return;
    setBusy(button, true, '처리 중…');
    try {
      await store.markInvoicePaid(siteId, invoiceId, {
        paidAt: toISODate(),
        by: state.session ? state.session.name : '',
        actor: state.session,
      });
      await render();
      toast('입금 완료로 기록했습니다.');
    } catch (error) {
      toast(error.message || '입금 완료로 처리하지 못했습니다.', { tone: 'error' });
    } finally {
      setBusy(button, false);
    }
  }

  async function saveInvoiceFromCard(button) {
    const siteId = button.dataset.billingSite;
    const invoiceId = button.dataset.billingSave;
    const box = $(`[data-billing-edit="${invoiceId}"]`, container);
    if (!box) return;
    const amount = $('[data-billing-amount]', box);
    const vat = $('[data-billing-vat]', box);
    const due = $('[data-billing-due]', box);
    setBusy(button, true, '저장 중…');
    try {
      await store.updateInvoice(siteId, invoiceId, {
        amount: amount ? amount.value : null,
        vat: vat ? vat.value : null,
        dueDate: due ? due.value : null,
        by: state.session ? state.session.name : '',
        actor: state.session,
      });
      state.billing.open = '';
      await render();
      toast('청구 금액 · 납기를 저장했습니다.');
    } catch (error) {
      toast(error.message || '청구를 저장하지 못했습니다.', { tone: 'error' });
    } finally {
      setBusy(button, false);
    }
  }

  async function cancelInvoiceFromCard(button) {
    const siteId = button.dataset.billingSite;
    const invoiceId = button.dataset.billingCancel;
    const ok = await confirmDialog({
      title: '이 예정 청구를 취소할까요?',
      message: '아직 청구하지 않은 예정 청구만 취소할 수 있습니다. 취소 기록은 업장 이력에 남습니다.',
      confirmLabel: '청구 취소',
      tone: 'danger',
    });
    if (!ok) return;
    setBusy(button, true, '취소 중…');
    try {
      await store.cancelInvoice(siteId, invoiceId, { by: state.session ? state.session.name : '', actor: state.session });
      await render();
      toast('예정 청구를 취소했습니다.');
    } catch (error) {
      toast(error.message || '청구를 취소하지 못했습니다.', { tone: 'error' });
    } finally {
      setBusy(button, false);
    }
  }

  async function createExtraInvoiceFromForm(button) {
    const select = $('[data-billing-extra-quote]', container);
    const input = $('[data-billing-extra-amount]', container);
    const quoteId = select ? select.value : '';
    if (!quoteId) {
      toast('추가 작업 견적을 고르세요.', { tone: 'error' });
      return;
    }
    const quote = await store.getQuote(quoteId, { actor: state.session });
    if (!quote || !quote.siteId) {
      toast('견적에 연결된 업장을 찾을 수 없습니다.', { tone: 'error' });
      return;
    }
    setBusy(button, true, '만드는 중…');
    try {
      const invoice = await store.createExtraInvoice(quote.siteId, {
        quoteId,
        month: state.billing.month || billingMonthKey(''),
        amount: input ? input.value : null,
        by: state.session ? state.session.name : '',
        actor: state.session,
      });
      await render();
      toast(`${invoice.invoiceNo} 추가 작업 청구를 만들었습니다. 금액을 확인하고 [청구 완료]를 눌러 주세요.`, { duration: 8000 });
    } catch (error) {
      toast(error.message || '추가 작업 청구를 만들지 못했습니다.', { tone: 'error' });
    } finally {
      setBusy(button, false);
    }
  }

  async function markPayoutPaidFromCard(button) {
    const siteId = button.dataset.payoutSite;
    const payoutId = button.dataset.payoutPaid;
    const rows = await store.listPayouts({ siteId }, { actor: state.session });
    const payout = rows.find((row) => row.id === payoutId);
    if (!payout) return;
    const ok = await confirmDialog({
      title: '도급 지급 완료로 기록할까요?',
      message: `${payout.payoutNo} · ${payout.leaderName || ''} · ${payout.siteName || ''} · ${fmtWon(payout.total)}\n오늘(${fmtDateLong(toISODate())}) 지급으로 기록합니다. 실제 이체는 직접 하셔야 합니다.`,
      confirmLabel: '지급 완료',
    });
    if (!ok) return;
    setBusy(button, true, '기록 중…');
    try {
      await store.markPayoutPaid(siteId, payoutId, {
        paidAt: toISODate(),
        by: state.session ? state.session.name : '',
        actor: state.session,
      });
      await render();
      toast(`${payout.leaderName || '팀장'} 도급 지급 완료로 기록했습니다.`);
    } catch (error) {
      toast(error.message || '도급 지급 완료로 기록하지 못했습니다.', { tone: 'error' });
    } finally {
      setBusy(button, false);
    }
  }

  async function findIssue(siteId, issueId) {    const rows = await store.listIssues({ siteId }, { actor: state.session });
    return rows.find((row) => row.id === issueId) || null;
  }

  async function openIssuePhoto(issueId, siteId, startIndex) {
    const issue = await findIssue(siteId, issueId);
    if (!issue) return;
    const items = [];
    const base = downloadBaseFor({ siteCode: issue.siteCode || '', date: issue.date || '' }, 'issue');
    const photos = issue.photos || [];
    for (let index = 0; index < photos.length; index += 1) {
      const photo = photos[index];
      const url = await store.photoFullUrl(photo);
      if (!url) continue;
      items.push(
        withDownload(
          {
            url,
            caption: [issue.siteName, issueTitleOf(issue), issue.date ? fmtDateLong(issue.date) : '', issue.leader]
              .filter(Boolean)
              .join(' · '),
          },
          photo,
          `${base}_${index + 1}`,
        ),
      );
    }
    if (!items.length) {
      toast('사진을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.', { tone: 'error' });
      return;
    }
    openLightbox(items, Math.min(Number(startIndex) || 0, items.length - 1));
  }

  async function createIssueDraft(siteId, issueId, button) {
    if (state.busy) return;
    state.busy = true;
    setBusy(button, true, '만드는 중…');
    try {
      const result = await store.createIssueQuoteDraft(siteId, issueId, {
        by: state.session ? state.session.name : '',
        actor: state.session,
      });
      state.issueClose = null;
      await render();
      const box = $(`[data-issue-quote="${issueId}"]`, container);
      if (box) box.scrollIntoView({ block: 'center', behavior: 'smooth' });
      toast(
        result.created
          ? `${result.quote.no} 추가 작업 견적 초안을 만들었습니다. 금액을 넣고 [고객에게 발송]을 눌러 주세요.`
          : `${result.quote.no} 초안이 이미 있습니다. 금액을 확인해 주세요.`,
        { duration: 8000 },
      );
    } catch (error) {
      toast(error.message || '추가 견적 초안을 만들지 못했습니다.', { tone: 'error' });
    } finally {
      state.busy = false;
      setBusy(button, false);
    }
  }

  async function saveIssueAmount(siteId, issueId, button) {
    const input = $(`[data-issue-amount="${issueId}"]`, container);
    const amount = input ? input.value : '';
    if (!amount || Number(String(amount).replace(/[^0-9]/g, '')) <= 0) {
      toast('추가 작업 금액을 입력해 주세요.', { tone: 'error' });
      if (input) input.focus();
      return;
    }
    setBusy(button, true, '저장 중…');
    try {
      const saved = await store.updateIssueQuote(siteId, issueId, {
        amount,
        by: state.session ? state.session.name : '',
        actor: state.session,
      });
      await render();
      toast(`${saved.quote.no} · ${fmtWon(saved.quote.amount)} 저장했습니다. [고객에게 발송]을 누르면 고객이 볼 수 있습니다.`);
    } catch (error) {
      toast(error.message || '금액을 저장하지 못했습니다.', { tone: 'error' });
    } finally {
      setBusy(button, false);
    }
  }

  async function sendIssueQuoteToCustomer(siteId, issueId, button) {
    const issue = await findIssue(siteId, issueId);
    if (!issue) return;
    if (!issue.quoteAmount) {
      toast('추가 작업 견적 금액을 먼저 입력 · 저장해 주세요.', { tone: 'error' });
      return;
    }
    const ok = await confirmDialog({
      title: '추가 작업 견적을 고객에게 보낼까요?',
      message: `${issue.siteName || ''} · ${issue.quoteNo || '추가 견적'} · ${fmtWon(issue.quoteAmount)}\n고객 방 ① 견적에 바로 보이고, 고객이 승인하면 특이사항이 「작업 예정」으로 바뀝니다.`,
      confirmLabel: '고객에게 발송',
    });
    if (!ok) return;
    setBusy(button, true, '발송 중…');
    try {
      await store.sendIssueQuote(siteId, issueId, { by: state.session ? state.session.name : '', actor: state.session });
      await render();
      toast('추가 작업 견적을 고객에게 보냈습니다. 고객 확인을 기다립니다.', { duration: 7000 });
    } catch (error) {
      toast(error.message || '추가 견적을 발송하지 못했습니다.', { tone: 'error' });
    } finally {
      setBusy(button, false);
    }
  }

  async function completeIssueCard(siteId, issueId, button) {
    const draft = state.issueClose && state.issueClose.id === issueId ? state.issueClose : { kind: 'done', note: '' };
    const input = $(`[data-issue-close-note="${issueId}"]`, container);
    const note = input ? String(input.value || '').trim() : String(draft.note || '').trim();
    if (!note) {
      toast(draft.kind === 'closed' ? '보류 · 종결 사유를 적어 주세요.' : '처리 내용을 적어 주세요.', { tone: 'error' });
      if (input) input.focus();
      return;
    }
    setBusy(button, true, '기록 중…');
    try {
      await store.completeIssue(siteId, issueId, {
        status: draft.kind === 'closed' ? 'closed' : 'done',
        note,
        by: state.session ? state.session.name : '',
        actor: state.session,
      });
      state.issueClose = null;
      await render();
      toast(draft.kind === 'closed' ? '보류 · 종결로 기록했습니다.' : '현장 처리 완료로 기록했습니다.');
    } catch (error) {
      toast(error.message || '처리 내용을 저장하지 못했습니다.', { tone: 'error' });
    } finally {
      setBusy(button, false);
    }
  }

  async function openApprovalPhoto(reportId, groupKey, startIndex) {
    const report = await store.getReport(reportId);
    if (!report) return;
    const photos = (report.photos && report.photos[groupKey]) || [];
    if (!photos.length) return;
    const groupLabel = (PHOTO_GROUPS.find((group) => group.key === groupKey) || {}).label || '현장 사진';
    const items = [];
    const base = downloadBaseFor(report, groupKey);
    for (let index = 0; index < photos.length; index += 1) {
      const photo = photos[index];
      const url = await store.photoFullUrl(photo);
      if (!url) continue;
      items.push(
        withDownload(
          {
            url,
            caption: [groupLabel, photo.caption || '', `${fmtDateLong(report.date)} ${fmtTime(report.time)} · ${report.leader}`]
              .filter(Boolean)
              .join(' · '),
          },
          photo,
          `${base}_${index + 1}`,
        ),
      );
    }
    if (!items.length) {
      toast('사진을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.', { tone: 'error' });
      return;
    }
    openLightbox(items, Math.min(Number(startIndex) || 0, items.length - 1));
  }

  /**
   * v2.24.0 (#5425) — [고객사 보내기] — 확인한 보고를 그 업장의 고객사 소통방(고객사 방)으로 보냅니다.
   *  `fromSheet` 는 상세 시트에서 누른 경우 — 보낸 뒤 시트를 닫습니다.
   */
  async function approveReportToCustomer(reportId, button, { fromSheet = false } = {}) {
    if (state.busy) return;
    const report = await store.getReport(reportId, { actor: state.session });
    if (!report) {
      toast('보고를 찾지 못했습니다.', { tone: 'error' });
      return;
    }
    // v2.32.0 — 대표 서명이 없으면 발송하지 않습니다(자동 발송 금지).
    if (!(report.signoff && report.signoff.ceoSignature)) {
      toast('먼저 [확인하고 서명] 으로 대표 서명을 넣어 주세요. 서명 전에는 업체로 발송되지 않습니다.', {
        tone: 'error',
        duration: 7000,
      });
      return;
    }
    const ok = await confirmDialog({
      title: '고객사에 보낼까요?',
      message: `${report.siteName || ''} · ${fmtDateLong(report.date)} ${fmtTime(report.time)} 보고를 대표 서명이 들어간 PDF 로 그 업장의 고객사 소통방(고객사 방)으로 보냅니다. 보낸 뒤에는 고객이 바로 볼 수 있습니다.`,
      confirmLabel: '고객사 보내기',
      cancelLabel: '취소',
    });
    if (!ok) return;
    state.busy = true;
    setBusy(button, true, '보내는 중…');
    try {
      const next = await store.approveReport(reportId, {
        by: state.session ? state.session.name : '',
        actor: state.session,
        pdf: { at: new Date().toISOString(), sentBy: state.session ? state.session.name : '' },
      });
      if (fromSheet) closeSheet();
      toast(`${next.siteName || ''} 보고를 서명본으로 고객사 소통방에 보냈습니다.`);
      // v2.32.0 — 사진방 등록이 실패했던 보고는 발송할 때 한 번 더 시도합니다(중복 없음).
      if (next.photoRoom && next.photoRoom.error) {
        pushReportToPhotoRoom(next, null)
          .then((pushed) =>
            store.markReportPhotoRoom(next.id, {
              pushedAt: pushed.ok ? pushed.at : '',
              saved: pushed.saved || 0,
              total: pushed.total || 0,
              ids: pushed.ids || [],
              error: pushed.ok ? '' : pushed.message || '',
            }),
          )
          .catch(() => null);
      }
      // v2.22.0 — 고객사 제출 뒤 그 보고 사진을 구글 드라이브에 뒤에서 백업합니다.
      store
        .getSite(next.siteId, { raw: true })
        .then((site) => (site ? autoBackupReport({ report: next, site, actor: state.session, kind: 'approve' }) : null))
        .catch(() => null);
      await render();
    } catch (error) {
      toast(error && error.message ? error.message : '보고를 보내지 못했습니다. 잠시 후 다시 시도해 주세요.', { tone: 'error' });
    } finally {
      state.busy = false;
      setBusy(button, false);
    }
  }

  /** 6단계 — [수정 요청] 사유를 팀장에게 보냅니다(고객 방에는 계속 비노출). */
  async function sendRevisionRequest(reportId, button, { fromSheet = false } = {}) {
    if (state.busy) return;
    const reason = String(state.revisionDraft || '').trim();
    if (!reason) {
      toast('수정 요청 사유를 입력해 주세요.', { tone: 'error' });
      const input = $(`[data-revise-input="${reportId}"]`, fromSheet ? document : container);
      if (input && input.focus) input.focus();
      return;
    }
    const report = await store.getReport(reportId, { actor: state.session });
    if (!report) {
      toast('보고를 찾지 못했습니다.', { tone: 'error' });
      return;
    }
    const ok = await confirmDialog({
      title: '수정 요청을 보낼까요?',
      message: `${reportNoOf(report)} · ${report.siteName || ''} 보고를 팀장에게 되돌립니다.\n사유: ${reason}`,
      confirmLabel: '수정 요청',
    });
    if (!ok) return;
    state.busy = true;
    setBusy(button, true, '보내는 중…');
    try {
      await store.requestReportRevision(reportId, {
        reason,
        by: state.session ? state.session.name : '',
        actor: state.session,
      });
      if (fromSheet) closeSheet();
      state.revisionOpen = '';
      state.revisionDraft = '';
      toast(`${report.siteName || ''} 보고에 수정 요청을 보냈습니다. 팀장이 보완하면 다시 확인 대기로 옵니다.`);
      await render();
    } catch (error) {
      toast(error && error.message ? error.message : '수정 요청을 보내지 못했습니다.', { tone: 'error' });
    } finally {
      state.busy = false;
      setBusy(button, false);
    }
  }

  /* ---------------- 5단계 — 일정 · GPS 위치 인증 (기획서 14·15장) ---------------- */

  function scheduleStatusBadge(entry) {
    return `<span class="badge ${esc(entry.statusBadge)}">${esc(entry.statusLabel)}</span>`;
  }

  function scheduleGpsBadge(entry) {
    const gps = (entry && entry.gps) || { key: '', label: '' };
    const parts = [gps.arriveLabel, gps.doneLabel].filter(Boolean);
    if (!parts.length) return '<span class="badge" data-sched-gps="none">도착 전</span>';
    const badgeOf = (text) => {
      const cls = text.indexOf('위치 인증') === 0
        ? 'badge--done'
        : text.indexOf('위치 기록') === 0
          ? 'badge--wait'
          : 'badge--stop';
      return `<span class="badge ${cls}">${esc(text)}</span>`;
    };
    return `<span data-sched-gps="${esc(gps.key)}">${parts.map(badgeOf).join(' ')}</span>`;
  }

  function monthKeyOf(value) {
    const date = value ? new Date(`${value}-01T12:00:00`) : new Date();
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
  }

  function monthRangeOf(key) {
    const [year, month] = String(key || monthKeyOf()).split('-').map(Number);
    const first = `${year}-${String(month).padStart(2, '0')}-01`;
    const end = new Date(year, month, 0);
    const last = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`;
    return { from: first, to: last };
  }

  function shiftMonthKey(key, delta) {
    const [year, month] = String(key || monthKeyOf()).split('-').map(Number);
    const date = new Date(year, month - 1 + Number(delta || 0), 1);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
  }

  function monthLabelOf(key) {
    const [year, month] = String(key || monthKeyOf()).split('-').map(Number);
    return `${year}년 ${month}월`;
  }

  /** 팀 이름 — 담당자 이름 + 직함(계정 직함 우선: 예 `박희승 본부장`). */
  function teamNameOf(entry) {
    const name = entry.assigneeName || entry.manager || '미지정';
    const title = (state.teamTitles && state.teamTitles[name]) || entry.managerRole || '팀장';
    return `${name} ${title}`;
  }

  /** 오늘 남은 업장 수 — 팀별 (도착 전 예정 + 도착했지만 등록 전). */
  function remainingByTeam(rows) {
    const map = {};
    (rows || []).forEach((entry) => {
      if (entry.status !== 'planned' && entry.status !== 'active') return;
      const label = teamNameOf(entry);
      map[label] = (map[label] || 0) + 1;
    });
    return map;
  }

  /**
   * v2.24.0 (#5425) — 맨 위 「현장 도착 · 진행 중」.
   *  직원이 [현장도착(GPS)]를 눌러 아직 등록 완료 전인 현장을 현장명 · 담당팀 · 시작시간으로 세웁니다.
   */
  function activeVisitSectionTemplate(rows, today) {
    return `
      <section class="sched-now-panel" data-active-visits="${rows.length}">
        <div class="sched-now-panel__head">
          <h3>현장 도착 · 진행 중</h3>
          <span class="badge">${rows.length ? `${rows.length}곳` : '없음'}</span>
        </div>
        ${
          rows.length
            ? `<div class="sched-now-list">${rows
                .map(
                  (entry) => `
              <article class="sched-now" data-active-site="${esc(entry.siteId)}" data-schedule-site="${esc(entry.siteId)}">
                <span class="sched-now__dot" aria-hidden="true"></span>
                <div class="sched-now__main">
                  <strong>${esc(entry.siteName)}</strong>
                  <span>${esc(teamNameOf(entry))} · <strong>시작 ${esc(entry.actualStart || '—')}</strong>${
                    entry.date !== today ? ` · ${esc(fmtDateLong(entry.date))}` : ''
                  }</span>
                </div>
                <span class="badge badge--wait">진행 중</span>
              </article>`,
                )
                .join('')}</div>`
            : '<p class="tiny muted sched-now-empty">지금 현장에 도착한 팀이 없습니다. 직원이 [현장도착(GPS)]를 누르면 이 자리에 가장 먼저 표시됩니다.</p>'
        }
      </section>`;
  }

  /**
   * v2.24.0 (#5425) — 이번 달 · 다음 달 2개월 달력. 날짜를 누르면 그날 업장 목록이 바로 아래에 열립니다.
   */
  function scheduleMonthBlockTemplate(monthKey, { today, byDate, selected }) {
    const grid = monthGrid(monthKey, { today });
    const inMonth = (date) => String(date || '').startsWith(`${grid.key}-`);
    const sel = selected && inMonth(selected) ? selected : '';
    const dayRows = sel ? byDate[sel] || [] : [];
    const marks = (rows) =>
      rows
        .slice(0, 3)
        .map((entry) => `<i class="cal-mark cal-mark--${esc(entry.status)}" aria-hidden="true"></i>`)
        .join('') + (rows.length > 3 ? `<i class="cal-mark-more">+${rows.length - 3}</i>` : '');
    return `
      <div class="cal-month" data-schedule-month-panel="${esc(grid.key)}">
        <div class="cal-month__head">
          <strong>${esc(monthLabelOf(grid.key))}</strong>
          <span>${grid.key === monthKeyOf() ? '이번 달' : '다음 달'}</span>
        </div>
        <div class="cal-grid" data-schedule-calendar="${esc(grid.key)}">
          <div class="cal-weekdays" role="row">
            ${CALENDAR_WEEKDAYS.map((day) => `<span role="columnheader">${esc(day.label)}</span>`).join('')}
          </div>
          ${grid.weeks
            .map(
              (week) => `<div class="cal-week" role="row">
                ${week
                  .map((cell) => {
                    if (!cell.inMonth) return '<span class="cal-cell is-empty" aria-hidden="true"></span>';
                    const rows = byDate[cell.date] || [];
                    const classes = ['cal-cell'];
                    if (cell.isToday) classes.push('is-today');
                    if (cell.date === sel) classes.push('is-selected');
                    if (cell.weekday === 0) classes.push('is-sunday');
                    if (cell.weekday === 6) classes.push('is-saturday');
                    return `<button class="${classes.join(' ')}" type="button" data-cal-date="${esc(cell.date)}"
                      aria-pressed="${cell.date === sel}" aria-label="${esc(`${grid.month}월 ${cell.day}일 · 일정 ${rows.length}건`)}"
                      ${rows.length ? `data-cal-count="${rows.length}"` : ''} data-cal-statuses="${esc(rows.map((row) => row.status).join(','))}">
                      <span class="cal-cell__day">${cell.day}${cell.isToday ? '<span class="cal-cell__today">오늘</span>' : ''}</span>
                      <span class="cal-cell__marks">${marks(rows)}</span>
                      ${rows.length ? `<span class="cal-cell__count">${rows.length}건</span>` : ''}
                    </button>`;
                  })
                  .join('')}
              </div>`,
            )
            .join('')}
        </div>
        <div class="cal-detail" data-cal-detail="${esc(sel)}">
          <div class="cal-detail__head">
            <strong>${sel ? esc(fmtDateLong(sel)) : '날짜를 누르면 그날 업장이 보입니다'}</strong>
            <span class="tiny muted">${sel ? `${dayRows.length}곳` : ''}</span>
          </div>
          ${
            sel && dayRows.length
              ? dayRows
                  .map(
                    (entry) => `<div class="sched-row" data-schedule-site="${esc(entry.siteId)}" data-schedule-status="${esc(entry.status)}">
                      <span>${esc(entry.siteName)}</span>
                      <span class="tiny muted">${esc(entry.time || '시간 미설정')} · ${esc(teamNameOf(entry))}</span>
                      ${scheduleStatusBadge(entry)}
                    </div>`,
                  )
                  .join('')
              : sel
                ? '<p class="tiny muted cal-empty">이 날은 일정이 없습니다.</p>'
                : ''
          }
        </div>
      </div>`;
  }

  /**
   * v2.24.0 (#5425) — 관리자 「일정 · 현장 도착」
   *  ① 맨 위: 지금 현장에 도착한(진행 중) 현장 — 현장명 · 담당팀 · 시작시간
   *  ② 오늘 일정: 담당팀명 옆 「남은 N곳」
   *  ③ 이번 달 · 다음 달 2개월 달력 — 날짜를 누르면 그날 업장 목록
   *  (예전의 짧은 일정 목록 · 한 달 달력 섹션은 없앴습니다.)
   */
  function schedulePanelTemplate(schedule, monthSchedule) {
    const today = schedule.today || todayStamp();
    const entries = schedule.entries || [];
    const leaders = schedule.leaders || [];
    const active = state.scheduleLeader || '';
    const matches = (entry) => !active || entry.manager === active || entry.assigneeName === active;
    const todayAll = entries.filter((entry) => entry.date === today);
    const todayRows = todayAll.filter(matches);
    const remaining = remainingByTeam(todayAll);
    const activeRows = entries
      .filter((entry) => entry.status === 'active' && entry.arrive && matches(entry))
      .sort((a, b) => String(b.actualStart || '').localeCompare(String(a.actualStart || '')));
    // 상태 합계는 오늘 일정 기준(팀장 필터가 있으면 그 팀장 것만).
    const summary = { planned: 0, active: 0, done: 0, missed: 0, off: 0 };
    todayRows.forEach((entry) => {
      if (Object.prototype.hasOwnProperty.call(summary, entry.status)) summary[entry.status] += 1;
    });
    const cards = [
      ['planned', '예정'],
      ['active', '진행 중'],
      ['done', '완료'],
      ['missed', '미방문'],
    ]
      .map(
        ([key, label]) => `<div data-sched-count="${key}"><strong>${Number(summary[key]) || 0}</strong><span>${label}</span></div>`,
      )
      .join('');
    const twoMonthEntries = ((monthSchedule && monthSchedule.entries) || []).filter(
      (entry) => entry.date >= today || entry.arrive || entry.done || entry.reportId,
    );
    const byDate = entriesByDate(twoMonthEntries);
    const thisKey = String(today).slice(0, 7) || monthKeyOf();
    const selected = state.calendarDate || (byDate[today] ? today : '');
    return `
      <section class="panel schedule-admin" data-schedule-panel>
        <div class="section-head">
          <div>
            <h2>일정 · 현장 도착</h2>
            <p>${esc(fmtDateLong(today))} · 오늘 ${todayRows.length}곳</p>
          </div>
          <span class="badge">GPS 위치 인증</span>
        </div>
        ${activeVisitSectionTemplate(activeRows, today)}
        <div class="sched-stats">${cards}</div>
        <div class="chips sched-filter" role="group" aria-label="담당 팀장별 일정">
          <button class="chip" type="button" data-schedule-leader="" aria-pressed="${active === ''}">전체 업장</button>
          ${leaders
            .map((name) => {
              const roleOf = (entries.find((entry) => (entry.assigneeName || entry.manager) === name) || {}).managerRole;
              const label = `${name} ${(state.teamTitles && state.teamTitles[name]) || roleOf || '팀장'}`;
              const left = remaining[label] || 0;
              return `<button class="chip" type="button" data-schedule-leader="${esc(name)}" aria-pressed="${active === name}">${esc(
                label,
              )}${left ? ` · 남은 ${left}곳` : ''}</button>`;
            })
            .join('')}
        </div>
        <div class="section-head" style="margin-top:14px"><h2 style="font-size:15px">오늘 일정</h2><p>${todayRows.length}곳</p></div>
        <div class="sched-list" data-schedule-today>
          ${todayRows.length ? todayRows.map((entry) => scheduleAdminRowTemplate(entry, remaining)).join('') : '<p class="tiny muted">오늘 예정된 업장이 없습니다.</p>'}
        </div>
        <div class="section-head" style="margin-top:16px"><h2 style="font-size:15px">이번 달 · 다음 달</h2><p>날짜를 누르면 그날 업장</p></div>
        <div class="cal-months" data-two-month-calendar>
          ${scheduleMonthBlockTemplate(thisKey, { today, byDate, selected })}
          ${scheduleMonthBlockTemplate(shiftMonthKey(thisKey, 1), { today, byDate, selected })}
        </div>
        <p class="hint">팀장이 현장에서 [현장도착(GPS)]을 누르면 그 시각이 <strong>청소 시작 시간</strong>으로, [등록하기(GPS)]를 누르면 <strong>종료 시간과 소요 시간</strong>이 기록됩니다.</p>
      </section>`;
  }

  function scheduleAdminRowTemplate(entry, remaining = {}) {
    const team = teamNameOf(entry);
    const left = remaining[team] || 0;
    const overrideLabel = entry.changed && entry.override
      ? (SCHEDULE_OVERRIDE_TYPES[entry.override.type] || {}).label || ''
      : '';
    const startClock = entry.actualStart ? fmtTime(entry.actualStart) : '';
    const endClock = entry.actualEnd ? fmtTime(entry.actualEnd) : '';
    const duration = entry.workDurationText || '';
    return `
      <article class="sched-row sched-row--admin" data-schedule-site="${esc(entry.siteId)}" data-schedule-status="${esc(entry.status)}">
        <div class="sched-row__head">
          <strong>${esc(entry.siteName)}</strong>
          ${scheduleStatusBadge(entry)}
        </div>
        <span class="tiny muted" data-schedule-team>예정 ${esc(entry.time || '시간 미설정')} · ${esc(team)}${left ? ` · 남은 ${left}곳` : ''}</span>
        ${overrideLabel ? `<span class="tiny muted">일정 변경 · ${esc(overrideLabel)}${entry.override.note ? ` · ${esc(entry.override.note)}` : ''}</span>` : ''}
        <div class="sched-row__work" data-work-times="${esc(entry.siteId)}">
          ${startClock
            ? `<span data-work-start="${esc(entry.actualStart)}">실제 시작 <strong>${esc(startClock)}</strong></span>`
            : '<span class="tiny muted" data-work-start="">실제 시작 — 미등록</span>'}
          ${endClock
            ? `<span data-work-end="${esc(entry.actualEnd)}">${startClock ? '· ' : ''}종료 <strong>${esc(endClock)}</strong>${duration ? ` (소요 ${esc(duration)})` : ''}</span>`
            : '<span class="tiny muted" data-work-end="">종료 — 미등록</span>'}
        </div>
        <div class="sched-row__badges">
          ${scheduleGpsBadge(entry)}
          ${entry.reportId ? '<span class="badge badge--done">보고 연결</span>' : ''}
        </div>
      </article>`;
  }

  /** 업장별 일정 · 위치 설정 — 요일/시간/반경/좌표 + 날짜별 휴무·보강 + 기록 이력. */
  function scheduleSettingsTemplate(sites, schedule) {
    const today = (schedule && schedule.today) || todayStamp();
    return `
      <details class="settings schedule-settings" data-schedule-settings>
        <summary>일정 · 위치 설정 (업장별)</summary>
        <div class="settings__body stack-10">
          <p class="hint">저장한 적이 없으면 업장의 청소 주기 · 매뉴얼에서 계산한 값이 쓰입니다. 요일을 모두 비우고 저장하면 이 업장은 일정을 만들지 않습니다. 좌표는 현장에 서서 [현재 위치로 좌표 등록]을 누르면 채워집니다.</p>
          ${sites.map((site) => scheduleSiteFormTemplate(site, today)).join('')}
        </div>
      </details>`;
  }

  /**
   * v2.17.0 — 「현장 · 일정 · 보고」의 업장 카드.
   *  · 대표가 계약이 끝난 업장을 이 화면에서 바로 찾아 [업장 제거]할 수 있게 합니다.
   *  · 계약 · 운영 정보는 기존 편집기(코드 · 용품 · 설정)를 그대로 열어 줍니다(중복 입력칸 없음).
   */
  function siteOpsListTemplate(sites, leaders, complaints) {
    const rows = Array.isArray(sites) ? sites : [];
    const openBy = (siteId) =>
      (complaints || []).filter((row) => (row.siteId || '') === siteId && isComplaintOpen(row)).length;
    return `
      <section data-site-ops-list>
        <div class="section-head">
          <h2>현장</h2>
          <p>${rows.length}곳 · 계약이 끝난 업장은 여기서 바로 제거</p>
        </div>
        <div class="stack-10">
          ${rows
            .map((site) => {
              const team = leaders
                .filter((leader) => (leader.assignedSiteIds || []).includes(site.id))
                .map((leader) => `${leader.name} ${leader.title || '팀장'}`)
                .join(' · ');
              const open = openBy(site.id);
              const period = `${site.startDate ? esc(site.startDate) : '시작일 미정'} ~ ${site.contractEnd ? esc(site.contractEnd) : '종료일 미정'}`;
              return `
                <article class="panel site-ops-card" data-site-ops="${esc(site.id)}">
                  <div class="section-head">
                    <div>
                      <h3>${esc(site.name)}</h3>
                      <p>${esc(site.code)} · ${esc(site.frequency || '주기 미정')}</p>
                    </div>
                    <span class="badge ${open ? 'badge--wait' : 'badge--done'}">${open ? `민원 답변 전 ${open}` : '민원 없음'}</span>
                  </div>
                  <dl class="kv kv--left site-ops-card__meta">
                    <dt>계약 기간</dt><dd>${period}</dd>
                    <dt>담당팀</dt><dd>${esc(team || '미배정')}</dd>
                  </dl>
                  <div class="btn-row btn-row--stack">
                    ${
                      isCeoNow()
                        ? `<button class="btn btn--edit btn--sm" type="button" data-open-site-editor="${esc(site.id)}">✏️ 업장 정보 수정</button>`
                        : ''
                    }
                    <button class="btn btn--quiet btn--sm" type="button" data-open-site-tools="${esc(site.id)}">계약 · 운영 정보 관리</button>
                    ${
                      isCeoNow()
                        ? `<button class="btn btn--danger btn--sm" type="button" data-remove-site="${esc(site.id)}">업장 제거</button>`
                        : ''
                    }
                  </div>
                </article>`;
            })
            .join('')}
        </div>
      </section>`;
  }

  function scheduleSiteFormTemplate(site, today) {
    const config = siteSchedule(site);
    const overrides = site.scheduleOverrides || [];
    const visits = (site.visits || []).slice(0, 3);
    const dayKeys = config.days.includes('daily') ? ['daily'] : config.days;
    const visitsHtml = visits.length
      ? visits
          .map((visit) => {
            // 도착 = 청소 시작, 완료 = 종료 — 같은 날 기록과 짝을 지어 소요 시간까지 보여 줍니다.
            const work = visitWorkOf(site.visits, visit.date);
            const kindLabel = visit.kind === 'done' ? '종료' : '시작';
            const when = `${fmtDateLong(visit.date)} ${clockLabel(clockOfISO(visit.at))}`.trim();
            const duration = visit.kind === 'done' && work.workDurationText ? ` · 소요 ${work.workDurationText}` : '';
            const how = visit.mode === 'manual'
              ? `위치 미인증 · ${esc(visit.reasonLabel || '사유 기록')}${visit.note ? ` · ${esc(visit.note)}` : ''}`
              : visit.distanceM === null
                ? `위치 기록 · 거리 확인 불가${visit.accuracy ? ` (±${esc(String(visit.accuracy))}m)` : ''}${visit.place ? ` · ${esc(visit.place)}` : ''}`
                : `${visit.inRange ? '반경 안' : '반경 밖'} · ${visit.distanceM}m${visit.accuracy ? ` (±${esc(String(visit.accuracy))}m)` : ''}${visit.place ? ` · ${esc(visit.place)}` : ''}`;
            return `<li data-work-visit="${esc(visit.kind)}"><span>${esc(when)}</span><span>${kindLabel} · ${esc(visit.name || '')}${esc(duration)}</span><span class="tiny muted">${how}</span></li>`;
          })
          .join('')
      : '<li class="tiny muted">현장 기록이 없습니다.</li>';
    return `
      <section class="sched-site" data-schedule-site-box="${esc(site.id)}">
        <div class="sched-site__head">
          <div><strong>${esc(site.name)}</strong><span class="tiny muted">${esc(site.code)} · ${config.paused ? '일정 없음' : esc(scheduleDayText(config.days))} ${esc(scheduleTimeText(config))}</span></div>
          <span class="badge ${typeof config.lat === 'number' ? 'badge--done' : 'badge--wait'}" data-schedule-coord-badge="${esc(site.id)}">${typeof config.lat === 'number' ? `좌표 등록 · ${config.radiusM}m` : '좌표 미등록'}</span>
        </div>
        <form class="form" data-schedule-form="${esc(site.id)}" novalidate>
          <div class="field">
            <span class="field__label">청소 요일</span>
            <div class="chips sched-days">
              ${SCHEDULE_DAYS.map(
                (day) => `<label class="chip chip--check"><input type="checkbox" data-schedule-day="${esc(day.key)}" value="${esc(day.key)}"${dayKeys.includes(day.key) ? ' checked' : ''}><span>${esc(day.label)}</span></label>`,
              ).join('')}
              <label class="chip chip--check"><input type="checkbox" data-schedule-day="daily" value="daily"${dayKeys.includes('daily') ? ' checked' : ''}><span>매일</span></label>
            </div>
          </div>
          <div class="field-row">
            <div class="field">
              <label>시작 시간</label>
              <input class="input" type="time" data-schedule-start value="${esc(config.startTime)}">
            </div>
            <div class="field">
              <label>종료 시간</label>
              <input class="input" type="time" data-schedule-end value="${esc(config.endTime)}">
            </div>
            <div class="field">
              <label>허용 반경 (m)</label>
              <input class="input" type="number" min="50" max="3000" step="10" data-schedule-radius value="${esc(config.radiusM || DEFAULT_GPS_RADIUS_M)}">
            </div>
          </div>
          <div class="field-row">
            <div class="field">
              <label>위도 (lat)</label>
              <input class="input" inputmode="decimal" data-schedule-lat value="${typeof config.lat === 'number' ? config.lat : ''}" placeholder="예: 37.5145">
            </div>
            <div class="field">
              <label>경도 (lng)</label>
              <input class="input" inputmode="decimal" data-schedule-lng value="${typeof config.lng === 'number' ? config.lng : ''}" placeholder="예: 126.8665">
            </div>
          </div>
          <input type="hidden" data-schedule-source value="${esc(config.coordSource || '')}">
          <input type="hidden" data-schedule-accuracy value="${esc(config.coordAccuracyM === null || config.coordAccuracyM === undefined ? '' : String(config.coordAccuracyM))}">
          <input type="hidden" data-schedule-coord-label value="${esc(config.coordLabel || '')}">
          ${
            typeof config.lat === 'number'
              ? `<p class="tiny muted" data-schedule-coord-info="${esc(site.id)}">${esc(coordSourceText(config.coordSource) || '좌표 등록됨')}${config.coordAccuracyM ? ` · ${esc(accuracyText(config.coordAccuracyM))}` : ''}${config.coordUpdatedAt ? ` · ${esc(String(config.coordUpdatedAt).slice(0, 10))}` : ''}</p>`
              : `<p class="tiny muted" data-schedule-coord-info="${esc(site.id)}">주소로 찾기·지도에서 지정으로 이 업장 자리를 꼬옥 정해 주세요. 좌표가 없으면 팀장 위치가 기록만 되고 거리 확인은 안 됩니다.</p>`
          }
          <div class="field">
            <label>위치 메모 <span class="tiny muted">(선택)</span></label>
            <input class="input" type="text" maxlength="80" data-schedule-note value="${esc(config.addressNote || '')}" placeholder="예: 지하 1층 정문 기준">
          </div>
          <div class="btn-row btn-row--stack">
            <button class="btn btn--quiet btn--sm" type="button" data-schedule-geocode="${esc(site.id)}">주소로 좌표 찾기</button>
            <button class="btn btn--quiet btn--sm" type="button" data-schedule-here="${esc(site.id)}">현재 위치로 좌표 등록</button>
            <button class="btn btn--ghost btn--sm" type="button" data-schedule-pick="${esc(site.id)}">지도에서 지정</button>
            <button class="btn btn--primary btn--sm" type="submit">일정 · 위치 저장</button>
          </div>
          ${state.scheduleError && state.scheduleError.siteId === site.id ? `<p class="pin-error">${esc(state.scheduleError.message)}</p>` : ''}
        </form>
        <form class="form sched-override" data-schedule-override-form="${esc(site.id)}" novalidate>
          <span class="field__label">날짜별 일정 변경</span>
          <div class="field-row">
            <div class="field"><input class="input" type="date" data-override-date value="${esc(today)}" aria-label="변경 날짜"></div>
            <div class="field">
              <select class="input" data-override-type aria-label="변경 종류">
                ${Object.entries(SCHEDULE_OVERRIDE_TYPES).map(([key, row]) => `<option value="${esc(key)}">${esc(row.label)}</option>`).join('')}
              </select>
            </div>
            <div class="field"><input class="input" type="text" data-override-time placeholder="변경 시간 (예: 19:30 ~ 21:00)" aria-label="변경 시간"></div>
          </div>
          <div class="field-row">
            <div class="field"><input class="input" type="text" maxlength="80" data-override-note placeholder="사유 메모 (예: 건물 공사)" aria-label="변경 사유"></div>
            <div class="field"><button class="btn btn--quiet btn--sm" type="submit">일정 변경 추가</button></div>
          </div>
        </form>
        ${overrides.length
          ? `<ul class="sched-overrides" data-schedule-overrides="${esc(site.id)}">${overrides
              .map(
                (row) => `<li><span>${esc(row.date)}</span><span>${esc((SCHEDULE_OVERRIDE_TYPES[row.type] || {}).label || '')}${row.time ? ` ${esc(row.time)}` : ''}${row.note ? ` · ${esc(row.note)}` : ''}</span><button class="link-btn" type="button" data-schedule-override-remove="${esc(site.id)}" data-override-id="${esc(row.id)}">삭제</button></li>`,
              )
              .join('')}</ul>`
          : ''}
        <div class="sched-visits">
          <span class="field__label">최근 현장 기록</span>
          <ul data-schedule-visits="${esc(site.id)}">${visitsHtml}</ul>
        </div>
        ${
          isCeoNow()
            ? `<div class="site-danger site-danger--inline" data-site-danger="${esc(site.id)}">
                 <button class="btn btn--danger btn--sm" type="button" data-remove-site="${esc(site.id)}">업장 제거</button>
                 <span class="tiny muted">계약이 끝난 업장을 제거합니다. 보고 · 1회용 코드도 함께 정리됩니다. (대표만)</span>
               </div>`
            : ''
        }
      </section>`;
  }

  /* ---------------- 5단계 — 일정 · GPS 저장 ---------------- */

  function scheduleFormValues(form) {
    const days = Array.from(form.querySelectorAll('[data-schedule-day]:checked')).map((input) => input.value);
    const lat = (form.querySelector('[data-schedule-lat]') || {}).value || '';
    const lng = (form.querySelector('[data-schedule-lng]') || {}).value || '';
    const accuracy = (form.querySelector('[data-schedule-accuracy]') || {}).value || '';
    return {
      days: days.includes('daily') ? ['daily'] : days,
      startTime: (form.querySelector('[data-schedule-start]') || {}).value || '',
      endTime: (form.querySelector('[data-schedule-end]') || {}).value || '',
      radiusM: Number((form.querySelector('[data-schedule-radius]') || {}).value) || DEFAULT_GPS_RADIUS_M,
      lat: String(lat).trim() === '' ? null : lat,
      lng: String(lng).trim() === '' ? null : lng,
      // v2.25.0 (#5517) — 좌표를 어떻게 정했는지 함께 저장합니다.
      coordSource: (form.querySelector('[data-schedule-source]') || {}).value || '',
      coordAccuracyM: String(accuracy).trim() === '' ? null : Number(accuracy),
      coordLabel: (form.querySelector('[data-schedule-coord-label]') || {}).value || '',
      coordUpdatedAt: new Date().toISOString(),
      addressNote: (form.querySelector('[data-schedule-note]') || {}).value || '',
      actor: state.session ? state.session.name : '대표',
    };
  }

  /** 다시 그린 뒤에도 그 업장 설정 상자를 펼치고 그 자리로 돌아옵니다. */
  function focusScheduleSite(siteId) {
    try {
      const details = document.querySelector('[data-schedule-settings]');
      if (details) details.open = true;
      const box = document.querySelector(`[data-schedule-site-box="${siteId}"]`);
      if (box && typeof box.scrollIntoView === 'function') box.scrollIntoView({ block: 'start' });
    } catch (error) {
      /* 화면 위치 복원은 실패해도 저장 결과에는 영향이 없습니다. */
    }
  }

  async function submitScheduleConfig(form) {
    const siteId = form.dataset.scheduleForm;
    try {
      await store.saveSiteSchedule(siteId, scheduleFormValues(form), { actor: state.session });
      state.scheduleError = '';
      await render();
      focusScheduleSite(siteId);
      toast('일정 · 위치 설정을 저장했습니다.');
    } catch (error) {
      state.scheduleError = { siteId, message: error.message || '저장하지 못했습니다.' };
      await render();
      focusScheduleSite(siteId);
      toast(error.message || '일정 · 위치 설정을 저장하지 못했습니다.', { tone: 'error' });
    }
  }

  async function submitScheduleOverride(form) {
    const siteId = form.dataset.scheduleOverrideForm;
    const values = {
      date: (form.querySelector('[data-override-date]') || {}).value || '',
      type: (form.querySelector('[data-override-type]') || {}).value || 'off',
      time: (form.querySelector('[data-override-time]') || {}).value || '',
      note: (form.querySelector('[data-override-note]') || {}).value || '',
      actor: state.session ? state.session.name : '대표',
    };
    try {
      await store.addScheduleOverride(siteId, values, { actor: state.session });
      await render();
      focusScheduleSite(siteId);
      toast('일정 변경을 저장했습니다. 팀장 화면에 바로 반영됩니다.');
    } catch (error) {
      toast(error.message || '일정 변경을 저장하지 못했습니다.', { tone: 'error' });
    }
  }

  /**
   * v2.25.0 (#5517) — 일정 · 위치 설정의 좌표 칸을 채우는 세 가지 길.
   *  · 현재 위치: 정밀(GPS) → Wi-Fi·기지국 → 최근 위치로 다시 시도합니다.
   *  · 주소로 찾기: 무료 지오코딩(OpenStreetMap) — 주소를 그대로 넣고 찾습니다.
   *  · 지도에서 지정: 지도를 움직여 건물 위에 핀을 맞춥니다(가장 정확).
   */
  function scheduleCoordTargets(button) {
    const box = button.closest('[data-schedule-site-box]');
    const form = box ? box.querySelector('[data-schedule-form]') : null;
    return { box, form };
  }

  function writeScheduleCoordinates(form, { lat, lng, source = 'manual', accuracy = null, label = '' } = {}) {
    if (!form) return;
    const latInput = form.querySelector('[data-schedule-lat]');
    const lngInput = form.querySelector('[data-schedule-lng]');
    const sourceInput = form.querySelector('[data-schedule-source]');
    const accInput = form.querySelector('[data-schedule-accuracy]');
    const labelInput = form.querySelector('[data-schedule-coord-label]');
    if (latInput) latInput.value = Number(lat).toFixed(6);
    if (lngInput) lngInput.value = Number(lng).toFixed(6);
    if (sourceInput) sourceInput.value = source;
    if (accInput) accInput.value = accuracy ? String(Math.round(accuracy)) : '';
    if (labelInput) labelInput.value = label || '';
  }

  async function fillScheduleCoordinates(button) {
    const { form } = scheduleCoordTargets(button);
    if (!form) return;
    setBusy(button, true, '위치 확인 중…');
    try {
      const position = await bestPosition({
        onStage: (stage) => {
          if (stage && stage.label && !stage.done) toast(stage.label, { duration: 2400 });
        },
      });
      writeScheduleCoordinates(form, {
        lat: position.lat,
        lng: position.lng,
        source: position.mode === 'gps' ? 'gps' : 'network',
        accuracy: position.accuracy,
      });
      toast(`현재 위치를 좌표로 채웠습니다 · ${formatLatLng(position.lat, position.lng)}${position.accuracy ? ` · ${accuracyText(position.accuracy)}` : ''} — [일정 · 위치 저장]을 눌러 반영해 주세요.`, {
        duration: 6000,
      });
    } catch (error) {
      const info = (error && error.info) || geoErrorInfo(error);
      toast(`${info.title} — ${info.detail}`, { tone: 'error', duration: 8000 });
    } finally {
      setBusy(button, false);
    }
  }

  async function geocodeScheduleCoordinates(button) {
    const siteId = button.dataset.scheduleGeocode;
    const { form } = scheduleCoordTargets(button);
    if (!form) return;
    const site = await store.getSite(siteId).catch(() => null);
    const address = (site && (site.address || (site.survey && site.survey.address) || '')) || '';
    if (!address) {
      toast('이 업장에 주소가 없습니다. [업장 정보 수정]에서 주소를 먼저 넣거나 [지도에서 지정]으로 맞춰 주세요.', { tone: 'error', duration: 6000 });
      return;
    }
    setBusy(button, true, '주소 찾는 중…');
    try {
      const found = await geocodeAddress(address);
      if (!found) {
        toast('주소로 위치를 찾지 못했습니다. 도로명·번지를 확인하거나 [지도에서 지정]으로 맞춰 주세요.', { tone: 'error', duration: 6000 });
        return;
      }
      writeScheduleCoordinates(form, { lat: found.lat, lng: found.lng, source: 'geocode', label: found.label });
      toast(
        `${found.precision === 'building' ? '주소로 찾았습니다' : '도로까지 찾았습니다'} · ${found.label} — 저장 전에 [지도에서 지정]으로 건물 위치를 확인해 주세요.`,
        { duration: 7000 },
      );
    } finally {
      setBusy(button, false);
    }
  }

  async function pickScheduleCoordinates(button) {
    const siteId = button.dataset.schedulePick;
    const { form } = scheduleCoordTargets(button);
    if (!form) return;
    const site = await store.getSite(siteId).catch(() => null);
    const latInput = form.querySelector('[data-schedule-lat]');
    const lngInput = form.querySelector('[data-schedule-lng]');
    const startLat = Number(latInput && latInput.value);
    const startLng = Number(lngInput && lngInput.value);
    const picked = await openCoordPicker({
      siteName: (site && site.name) || '',
      address: (site && (site.address || (site.survey && site.survey.address) || '')) || '',
      lat: Number.isFinite(startLat) && startLat !== 0 ? startLat : null,
      lng: Number.isFinite(startLng) && startLng !== 0 ? startLng : null,
      title: '업장 자리 지정',
    });
    if (!picked) return;
    writeScheduleCoordinates(form, { lat: picked.lat, lng: picked.lng, source: picked.source || 'map', accuracy: picked.accuracy });
    toast(`지도에서 고른 좌표로 채웠습니다 · ${formatLatLng(picked.lat, picked.lng)} — [일정 · 위치 저장]을 눌러 반영해 주세요.`, { duration: 6000 });
  }

  /* ---------------- v2.25.0 새 현장 등록 — 좌표 칸 ---------------- */

  /** 고객사(업장) 관리 줄 — 지도에서 고른 좌표를 바로 저장합니다(대표 전용). */
  async function setSiteCoordinatesFromMap(siteId, button) {
    if (!isCeoNow()) {
      toast('업장 좌표는 대표(최고관리자)만 지정할 수 있습니다.', { tone: 'error' });
      return;
    }
    const site = await store.getSite(siteId).catch(() => null);
    if (!site) {
      toast('업장을 찾지 못했습니다. 화면을 새로 고쳐 다시 시도해 주세요.', { tone: 'error' });
      return;
    }
    const config = siteSchedule(site);
    const picked = await openCoordPicker({
      siteName: site.name,
      address: site.address || (site.survey && site.survey.address) || '',
      lat: typeof config.lat === 'number' ? config.lat : null,
      lng: typeof config.lng === 'number' ? config.lng : null,
      title: `${site.name} 위치 지정`,
    });
    if (!picked) return;
    setBusy(button, true, '저장 중…');
    try {
      await store.saveSiteCoordinates(
        siteId,
        { lat: picked.lat, lng: picked.lng, source: picked.source, accuracy: picked.accuracy, label: picked.label || '' },
        { actor: state.session },
      );
      await render();
      toast(`${site.name} 좌표를 저장했습니다 · ${formatLatLng(picked.lat, picked.lng)} — 팀장 [현장도착(GPS)]가 이 자리 기준으로 확인됩니다.`, {
        duration: 7000,
      });
    } catch (error) {
      toast(error.message || '좌표를 저장하지 못했습니다.', { tone: 'error' });
    } finally {
      setBusy(button, false);
    }
  }

  function newSiteCoordNodes() {
    return {
      lat: $('#ns-lat', container),
      lng: $('#ns-lng', container),
      status: container.querySelector('[data-ns-coord-status]'),
      source: container.querySelector('[data-ns-coord-source]'),
      address: $('#ns-address', container),
    };
  }

  function setNewSiteCoordStatus(text, tone = '') {
    const node = newSiteCoordNodes().status;
    if (!node) return;
    node.textContent = text;
    node.classList.toggle('is-error', tone === 'error');
    node.classList.toggle('is-ok', tone === 'ok');
  }

  function writeNewSiteCoordinates({ lat, lng, source = 'manual', accuracy = null, label = '' } = {}) {
    const nodes = newSiteCoordNodes();
    if (nodes.lat) nodes.lat.value = Number(lat).toFixed(6);
    if (nodes.lng) nodes.lng.value = Number(lng).toFixed(6);
    if (nodes.source) {
      nodes.source.value = source;
      nodes.source.dataset.accuracy = accuracy ? String(Math.round(accuracy)) : '';
      nodes.source.dataset.label = label || '';
    }
  }

  function readNewSiteCoordinates() {
    const nodes = newSiteCoordNodes();
    const lat = Number(nodes.lat && nodes.lat.value);
    const lng = Number(nodes.lng && nodes.lng.value);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return {};
    if (lat < 33 || lat > 39 || lng < 124 || lng > 132) return {};
    const accuracy = nodes.source && nodes.source.dataset.accuracy ? Number(nodes.source.dataset.accuracy) : null;
    return {
      lat,
      lng,
      coordSource: (nodes.source && nodes.source.value) || 'manual',
      coordAccuracyM: Number.isFinite(accuracy) ? accuracy : null,
      coordLabel: (nodes.source && nodes.source.dataset.label) || '',
      coordUpdatedAt: new Date().toISOString(),
      coordUpdatedBy: state.session ? state.session.name : '대표',
    };
  }

  async function runNewSiteCoord(kind, button) {
    const nodes = newSiteCoordNodes();
    const address = (nodes.address && nodes.address.value ? nodes.address.value : '').trim();
    if (kind === 'geocode') {
      if (!address) {
        setNewSiteCoordStatus('주소 칸에 도로명 주소를 먼저 적어 주세요. (예: 서울 양천구 목동동로 387)', 'error');
        if (nodes.address) nodes.address.focus();
        return;
      }
      setBusy(button, true, '주소 찾는 중…');
      setNewSiteCoordStatus('주소로 위치를 찾는 중…');
      try {
        const found = await geocodeAddress(address);
        if (!found) {
          setNewSiteCoordStatus('주소로 찾지 못했습니다. 도로명·번지를 확인하거나 [지도에서 지정]으로 맞춰 주세요.', 'error');
          return;
        }
        writeNewSiteCoordinates({ lat: found.lat, lng: found.lng, source: 'geocode', label: found.label });
        setNewSiteCoordStatus(
          `${found.precision === 'building' ? '주소로 찾았습니다' : '도로까지 찾았습니다'} · ${found.label}${found.precision === 'building' ? '' : ' — 건물 위치는 [지도에서 지정]으로 확인해 주세요.'}`,
          'ok',
        );
      } finally {
        setBusy(button, false);
      }
      return;
    }
    if (kind === 'here') {
      setBusy(button, true, '위치 확인 중…');
      setNewSiteCoordStatus('정밀 위치(GPS) 확인 중…');
      try {
        const position = await bestPosition({
          onStage: (stage) => {
            if (stage && stage.label && !stage.done) setNewSiteCoordStatus(stage.label);
          },
        });
        writeNewSiteCoordinates({ lat: position.lat, lng: position.lng, source: position.mode === 'gps' ? 'gps' : 'network', accuracy: position.accuracy });
        setNewSiteCoordStatus(`현재 위치로 채웠습니다 · ${formatLatLng(position.lat, position.lng)}${position.accuracy ? ` · ${accuracyText(position.accuracy)}` : ''}`, 'ok');
      } catch (error) {
        const info = (error && error.info) || geoErrorInfo(error);
        setNewSiteCoordStatus(`${info.title} — ${info.detail}`, 'error');
      } finally {
        setBusy(button, false);
      }
      return;
    }
    if (kind === 'map') {
      const lat = Number(nodes.lat && nodes.lat.value);
      const lng = Number(nodes.lng && nodes.lng.value);
      const picked = await openCoordPicker({
        siteName: ($('#ns-name', container) || {}).value || '',
        address,
        lat: Number.isFinite(lat) && lat !== 0 ? lat : null,
        lng: Number.isFinite(lng) && lng !== 0 ? lng : null,
        title: '업장 자리 지정',
      });
      if (!picked) return;
      writeNewSiteCoordinates({ lat: picked.lat, lng: picked.lng, source: picked.source || 'map', accuracy: picked.accuracy });
      setNewSiteCoordStatus(`지도에서 고른 자리 · ${formatLatLng(picked.lat, picked.lng)}`, 'ok');
    }
  }

  /* ---------------- 2단계 현장 방문 · 자동 견적 ---------------- */

  function todayStamp() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }

  function surveyFormDefault() {
    return {
      siteId: '',
      clientName: '',
      siteName: '',
      address: '',
      contactName: '',
      contactPhone: '',
      visitDate: todayStamp(),
      surveyor: state.session ? state.session.name : '',
      location: '',
      area: '',
      frequency: '주 1회 (일정 협의)',
      hours: '',
      difficulty: 'normal',
      teamSize: '1',
      note: '',
      zoneChecks: {},
      extras: [],
      extraAmount: '',
      hoursAmount: '',
      otherAmount: '',
      applyHours: false,
      applyOther: false,
      amount: '',
    };
  }

  function surveyFormFromSite(site) {
    const survey = site.survey || {};
    return {
      ...surveyFormDefault(),
      siteId: site.id,
      clientName: survey.clientName || site.clientName || site.name,
      siteName: survey.siteName || site.name,
      address: survey.address || site.address || '',
      contactName: survey.contactName || site.contactName || '',
      contactPhone: survey.contactPhone || '',
      visitDate: survey.visitDate || todayStamp(),
      surveyor: survey.surveyor || (state.session ? state.session.name : ''),
      location: survey.location || '',
      area: survey.area || site.area || '',
      frequency: survey.frequency || site.frequency || '주 1회 (일정 협의)',
      hours: survey.hours || '',
      difficulty: survey.difficulty || 'normal',
      teamSize: String(survey.teamSize || '1'),
      note: survey.note || '',
      zoneChecks: survey.zoneChecks || {},
      extras: survey.extras || [],
    };
  }

  function surveyFormFromQuote(quote) {
    const survey = quote.survey || {};
    return {
      ...surveyFormDefault(),
      siteId: quote.siteId || '',
      clientName: survey.clientName || quote.clientCompany || '',
      siteName: survey.siteName || '',
      address: survey.address || quote.clientAddress || '',
      contactName: survey.contactName || quote.clientContact || '',
      contactPhone: survey.contactPhone || quote.clientPhone || '',
      visitDate: survey.visitDate || todayStamp(),
      surveyor: survey.surveyor || '',
      location: survey.location || '',
      area: survey.area || quote.area || '',
      frequency: survey.frequency || quote.frequency || '주 1회 (일정 협의)',
      hours: survey.hours || '',
      difficulty: survey.difficulty || 'normal',
      teamSize: String(survey.teamSize || '1'),
      note: survey.note || '',
      zoneChecks: survey.zoneChecks || {},
      extras: survey.extras || [],
      // 자동 산출로 만든 견적은 금액을 비워 두어 지금 조건으로 다시 계산합니다.
      amount: quote.estimate ? '' : String(quote.amount || ''),
      currentAmount: quote.amount || '',
    };
  }

  function estimateInputOf(values) {
    const pyeong = Number(values.pyeong) > 0 ? Number(values.pyeong) : parsePyeong(values.area);
    return {
      pyeong: pyeong || '',
      area: values.area || '',
      frequency: values.frequency || '',
      teamSize: values.teamSize || '',
      difficulty: values.difficulty || '',
      extras: values.extras || [],
      hours: values.hours || '',
      extraAmount: values.extraAmount,
      hoursAmount: values.hoursAmount,
      otherAmount: values.otherAmount,
      applyHours: !!values.applyHours,
      applyOther: !!values.applyOther,
    };
  }

  function surveyValues() {
    return state.survey.form || surveyFormDefault();
  }

  /** 폼에 지금 적힌 값을 그대로 읽습니다(리렌더 전에 잃지 않도록). */
  function readSurveyForm(form) {
    const val = (selector) => {
      const element = $(selector, form);
      return element ? String(element.value || '').trim() : '';
    };
    const zoneChecks = {};
    form.querySelectorAll('[data-zone-check]').forEach((input) => {
      if (!input.checked) return;
      const key = input.dataset.zoneCheck;
      (zoneChecks[key] = zoneChecks[key] || []).push(input.value);
    });
    const pick = $('#sv-site-pick', form);
    return {
      ...surveyFormDefault(),
      siteId: pick ? pick.value : state.survey.siteId,
      clientName: val('#sv-client'),
      siteName: val('#sv-name'),
      address: val('#sv-address'),
      contactName: val('#sv-contact'),
      contactPhone: val('#sv-phone'),
      visitDate: val('#sv-date'),
      surveyor: val('#sv-surveyor'),
      location: val('#sv-location'),
      area: val('#sv-area'),
      frequency: val('#sv-frequency'),
      hours: val('#sv-hours'),
      difficulty: ($('#sv-difficulty', form) || {}).value || 'normal',
      teamSize: String(($('#sv-team', form) || {}).value || '1'),
      note: val('#sv-note'),
      zoneChecks,
      extras: (zoneChecks.extra || []).slice(),
      extraAmount: val('#sv-extra-amount'),
      hoursAmount: val('#sv-hours-amount'),
      otherAmount: val('#sv-other-amount'),
      applyHours: !!($('#sv-apply-hours', form) || {}).checked,
      applyOther: !!($('#sv-apply-other', form) || {}).checked,
      amount: val('#sv-amount'),
    };
  }

  function captureSurveyForm() {
    const form = $('[data-survey-form]', container);
    if (!form) return;
    state.survey.form = readSurveyForm(form);
    state.survey.siteId = state.survey.form.siteId || '';
  }

  /** 입력하는 동안 자동 산출 결과를 바로 갱신합니다(저장 전 미리보기). */
  function refreshEstimatePreview() {
    const form = $('[data-survey-form]', container);
    if (!form) return;
    const values = readSurveyForm(form);
    const estimate = estimateQuote(estimateInputOf(values), state.quoteSettings || null);
    const box = $('[data-estimate-box]', form);
    if (box && typeof box.replaceWith === 'function') {
      const wrapper = document.createElement('div');
      wrapper.innerHTML = estimateBoxTemplate(estimate, { amount: values.amount });
      const nextBox = wrapper.querySelector ? wrapper.querySelector('[data-estimate-box]') : null;
      if (nextBox) box.replaceWith(nextBox);
    }
    const amountInput = $('#sv-amount', form);
    if (amountInput) {
      amountInput.placeholder = estimate.final
        ? `${Number(estimate.final).toLocaleString('ko-KR')} (자동 산출)`
        : '기준표 없음 · 직접 입력';
    }
  }

  function siteSurveyBlockTemplate(site) {
    const survey = site.survey || {};
    const photos = site.surveyPhotos || [];
    if (!survey.visitDate && !survey.location && !photos.length) return '';
    const difficulty = (QUOTE_DIFFICULTIES.find((row) => row.key === survey.difficulty) || {}).label || '-';
    const team = (QUOTE_TEAM_SIZES.find((row) => row.key === String(survey.teamSize)) || {}).label || '-';
    const zones = state.quoteChecklist && state.quoteChecklist.zones ? state.quoteChecklist.zones : [];
    const zoneText = Object.entries(survey.zoneChecks || {})
      .filter(([, items]) => items && items.length)
      .map(([key, items]) => {
        const zone = zones.find((row) => row.key === key);
        return `${zone ? zone.label : key} ${items.length}개`;
      })
      .join(' · ');
    return `
      <div class="site-survey" data-site-survey="${esc(site.id)}">
        <p class="details-head">현장 방문 기록</p>
        <div class="site-links__grid">
          <span><em>방문일</em><strong>${esc(survey.visitDate || '미등록')}</strong></span>
          <span><em>견적 담당</em><strong>${esc(survey.surveyor || '-')}</strong></span>
          <span><em>면적</em><strong>${esc(survey.area || '-')}</strong></span>
          <span><em>청소 주기</em><strong>${esc(survey.frequency || '-')}</strong></span>
          <span><em>난이도</em><strong>${esc(difficulty)}</strong></span>
          <span><em>작업 인원</em><strong>${esc(team)}</strong></span>
        </div>
        ${survey.location ? `<p class="tiny muted">현장 위치: ${esc(survey.location)}</p>` : ''}
        ${zoneText ? `<p class="tiny muted">구역 체크: ${esc(zoneText)}</p>` : ''}
        ${survey.note ? `<p class="tiny muted">특이사항: ${esc(survey.note)}</p>` : ''}
        ${
          photos.length
            ? `<p class="details-head">현장 사진 이력 (${photos.length}장)</p>
               <div class="site-survey__photos">
                 ${SURVEY_PHOTO_AREAS.filter((area) => photos.some((photo) => photo.area === area.key))
                   .map(
                     (area) => `
                   <div class="site-survey__area">
                     <span>${esc(area.label)} ${photos.filter((photo) => photo.area === area.key).length}장</span>
                     <div class="site-survey__thumbs">
                       ${photos
                         .filter((photo) => photo.area === area.key)
                         .slice(-6)
                         .map(
                           (photo) => `<figure><img src="${esc(store.photoThumbUrl(photo.ref))}" alt="${esc(area.label)}" loading="lazy" decoding="async"><figcaption>${photo.firstQuote ? '최초 · ' : ''}${esc(String(photo.date || '').slice(5))}</figcaption></figure>`,
                         )
                         .join('')}
                     </div>
                   </div>`,
                   )
                   .join('')}
               </div>`
            : '<p class="tiny muted">아직 현장 사진이 없습니다.</p>'
        }
      </div>`;
  }

  /* ---------------- 2단계 동작 ---------------- */

  /* ---------------- 직원 계정 등록 · 코드 설정 ---------------- */

  function staffAccountValuesFromForm(form) {
    const val = (selector) => {
      const element = $(selector, form);
      return element ? String(element.value || '').trim() : '';
    };
    const assignedSiteIds = Array.from(form.querySelectorAll('[data-account-site]'))
      .filter((input) => input.checked)
      .map((input) => input.value);
    const activeInput = $('#sa-active', form);
    return {
      name: val('#sa-name'),
      title: val('#sa-title'),
      phone: val('#sa-phone'),
      password: val('#sa-password'),
      leaderCode: val('#sa-code'),
      staffRole: ($('#sa-role', form) || {}).value || 'leader',
      assignedSiteIds,
      active: activeInput ? !!activeInput.checked : true,
    };
  }

  /**
   * 직원에게 보낼 로그인 안내 문구.
   * v2.17.2 — 서버가 평문 비밀번호를 지우므로 이 기기에 값이 없을 수 있습니다.
   *  그때 `undefined` 를 그대로 보내면 직원이 그 값으로 로그인을 시도해 실패합니다.
   */
  function staffLoginGuide(account) {
    const password = String(account.password || '').trim();
    return [
      `[코리아 에코크린] ${account.name} ${account.title || '직원'} 계정 안내`,
      '코리아 에코크린 앱 → [관리자] 탭(부관리자·본부장) 또는 [담당팀] 탭에서 아래 값으로 입장합니다.',
      `전화번호: ${account.phonePretty || account.phone}`,
      password
        ? `비밀번호: ${password}`
        : '비밀번호: (이 기기에 저장되어 있지 않습니다. 대표가 [직원 계정 → 수정]에서 새 비밀번호를 정한 직후 [로그인 안내 복사]로 다시 받아 전달해 주세요.)',
      `팀장 고유코드: ${account.leaderCode}`,
      '문의: 0507-1317-8369',
    ].join('\n');
  }

  async function submitStaffAccount(form) {
    const editId = form.dataset.staffAccountForm || state.staffAccount.editId || '';
    const values = staffAccountValuesFromForm(form);
    state.staffAccount.error = '';
    state.staffAccount.open = true;
    const actor = state.session;
    try {
      let account;
      if (editId) {
        account = await store.updateStaffAccount(
          editId,
          {
            name: values.name,
            title: values.title,
            phone: values.phone,
            password: values.password || undefined,
            leaderCode: values.leaderCode || undefined,
            staffRole: values.staffRole,
            assignedSiteIds: values.assignedSiteIds,
            active: values.active,
            actor: actor ? actor.name : '',
          },
          { actor },
        );
      } else {
        account = await store.addStaffAccount({ ...values, actor: actor ? actor.name : '' }, { actor });
      }
      state.staffAccount = { open: false, editId: '', error: '', form: null };
      await render();
      toast(`${account.name} ${account.title || '직원'} 계정을 ${editId ? '수정' : '등록'}했습니다 · 코드 ${account.leaderCode}`, {
        actionLabel: '로그인 안내 복사',
        onAction: () => copyText(staffLoginGuide(account)),
        duration: 9000,
      });
    } catch (error) {
      state.staffAccount.error = error.message || '직원 계정을 저장하지 못했습니다.';
      await render();
    }
  }

  async function submitStaffProfile(form) {
    const id = form.dataset.staffProfileForm || '';
    const values = readStaffProfileForm(form);
    if (!id || !values) return;
    const actor = state.session;
    const who = actor ? actor.name : '대표';
    state.staffProfileOpen = id;
    try {
      const current = await store.getAccount(id);
      if (!current) throw new Error('계정을 찾을 수 없어요.');
      // ④ 연락처 — 전화번호가 바뀌었으면 로그인 번호도 함께 바꿉니다.
      const digits = (value) => String(value || '').replace(/\D/g, '');
      if (values.phone && digits(values.phone) !== digits(current.phone)) {
        await store.updateStaffAccount(id, { phone: values.phone, actor: who }, { actor });
      }
      // 메모는 새로 쓴 것만 앞에 붙입니다(기존 이력은 그대로).
      const before = current.staffProfile && Array.isArray(current.staffProfile.memos) ? current.staffProfile.memos : [];
      const fresh = (values.memos || []).map((memo) => ({ ...memo, at: new Date().toISOString(), by: who }));
      const patch = { ...values, memos: [...fresh, ...before] };
      delete patch.phone;
      await store.saveStaffProfile(id, patch, { actor });
      await render();
      toast(`${current.name} ${current.title || '직원'} 직원관리 7종을 저장했어요.`);
    } catch (error) {
      await render();
      toast(error.message || '직원관리를 저장하지 못했습니다.', { tone: 'error' });
    }
  }

  async function submitSurvey(form) {
    const editId = form.dataset.surveyForm || state.survey.editQuoteId || '';
    const values = readSurveyForm(form);
    state.survey.form = values;
    state.survey.error = '';
    state.survey.open = true;
    const actor = state.session ? state.session.name : '';
    try {
      if (editId) {
        const settings = state.quoteSettings || (await store.getQuoteSettings());
        const estimate = estimateQuote(estimateInputOf(values), settings);
        const amount = Number(values.amount) > 0 ? Number(values.amount) : estimate.final;
        if (!amount) throw new Error('기준표에 없는 평수입니다. 최종 견적 금액을 직접 입력해 주세요.');
        await store.updateQuote(editId, {
          amount,
          area: values.area,
          frequency: values.frequency,
          clientCompany: values.clientName,
          clientContact: values.contactName,
          clientPhone: values.contactPhone,
          clientAddress: values.address,
        });
        await store.saveQuoteSurvey(editId, {
          survey: { ...values, pyeong: Number(values.pyeong) || parsePyeong(values.area) || '' },
          estimate,
          actor,
        });
        // 이 업장의 대표 견적이면 업장의 방문 기록도 같은 내용으로 맞춥니다(업장 카드 ↔ 견적이 어긋나지 않게).
        const quote = await store.getQuote(editId);
        if (quote && quote.siteId) {
          const site = await store.getSite(quote.siteId);
          if (site && site.quoteId === editId) {
            await store.updateSiteSurvey(
              site.id,
              { ...values, pyeong: Number(values.pyeong) || parsePyeong(values.area) || '' },
              { actor },
            );
          }
        }
        state.survey.editQuoteId = '';
        state.survey.open = false;
        state.survey.form = null;
        await render();
        toast('견적 수정을 저장했습니다. 금액이 바뀌면 대표 승인을 다시 받아야 합니다.');
      } else {
        const result = await store.createSurveyQuote({ ...values, actor });
        state.survey.siteId = result.site.id;
        state.survey.photoSiteId = result.site.id;
        state.survey.open = false;
        state.survey.form = null;
        await render();
        toast(`${result.quote.clientCompany} 방문 기록 · 견적 ${result.quote.no} · 최종 ${fmtWon(result.quote.amount)}`, {
          duration: 8000,
        });
      }
    } catch (error) {
      state.survey.error = error.message || '방문 기록을 저장하지 못했습니다.';
      await render();
    }
  }

  async function submitQuoteSettings(form) {
    const priceTable = [];
    form.querySelectorAll('[data-price-min]').forEach((input) => {
      const pyeong = Number(input.dataset.priceMin);
      const max = form.querySelector(`[data-price-max="${pyeong}"]`);
      priceTable.push({ pyeong, min: input.value, max: max ? max.value : input.value });
    });
    const readAdjust = (group, key) => {
      const modeElement = form.querySelector(`[data-adjust-mode="${group}:${key}"]`);
      const valueElement = form.querySelector(`[data-adjust-value="${group}:${key}"]`);
      const labelElement = modeElement ? modeElement.closest('.adjust-row') : null;
      return {
        key,
        label: labelElement ? String(labelElement.querySelector('span')?.textContent || '').trim() : key,
        mode: modeElement ? modeElement.value : '',
        value: valueElement ? valueElement.value : '',
      };
    };
    const list = (group) => {
      const rows = [];
      form.querySelectorAll(`[data-adjust-mode^="${group}:"]`).forEach((element) => {
        const key = element.dataset.adjustMode.split(':')[1];
        rows.push(readAdjust(group, key));
      });
      return rows;
    };
    const patch = {
      priceTable,
      areaRule: {
        mode: (form.querySelector('[data-area-mode]') || {}).value || '',
        perPyeongMin: (form.querySelector('[data-area-per-min]') || {}).value || '',
        perPyeongMax: (form.querySelector('[data-area-per-max]') || {}).value || '',
        note: (form.querySelector('[data-area-note]') || {}).value || '',
      },
      recommend: (form.querySelector('[data-recommend]') || {}).value || 'mid',
      team: list('team'),
      frequency: list('frequency'),
      difficulty: list('difficulty'),
      extras: list('extras'),
      workHours: { ...readAdjust('workHours', 'workHours'), label: '작업시간' },
      other: { ...readAdjust('other', 'other'), label: '기타 조건' },
    };
    try {
      state.quoteSettings = await store.saveQuoteSettings(patch, { actor: state.session ? state.session.name : '대표' });
      state.survey.settingsOpen = true;
      await render();
      toast('견적 기준표 · 설정을 저장했습니다. 다음 산출부터 적용됩니다.');
    } catch (error) {
      toast(error.message || '설정을 저장하지 못했습니다.', { tone: 'error' });
    }
  }

  async function submitQuoteChecklist(form) {
    const boxes = Array.from(form.querySelectorAll('[data-checklist-zone]'));
    const zones = [];
    boxes.forEach((box, index) => {
      const labelEl = $('[data-zone-label]', box);
      const itemsEl = $('[data-zone-items]', box);
      const kindEl = $('[data-zone-kind]', box);
      const items = String((itemsEl && itemsEl.value) || '')
        .split('\n')
        .map((item) => item.trim())
        .filter(Boolean);
      if (!items.length) return;
      zones.push({
        key: box.dataset.checklistZone || `zone${index + 1}`,
        label: String((labelEl && labelEl.value) || '').trim() || `구역 ${index + 1}`,
        kind: kindEl && kindEl.value === 'extra' ? 'extra' : 'normal',
        items,
      });
    });
    try {
      state.quoteChecklist = await store.saveQuoteChecklist({ zones }, { actor: state.session ? state.session.name : '대표' });
      state.survey.settingsOpen = true;
      await render();
      toast(`체크리스트 ${state.quoteChecklist.zones.length}개 구역을 저장했습니다.`);
    } catch (error) {
      toast(error.message || '체크리스트를 저장하지 못했습니다.', { tone: 'error' });
    }
  }

  async function addSurveyPhotos(files) {
    const list = Array.from(files || []);
    if (!list.length) return;
    const siteId = state.survey.photoSiteId;
    if (!siteId) {
      toast('사진을 남길 업장을 먼저 고르세요.', { tone: 'error' });
      return;
    }
    const area = state.survey.photoArea || 'office';
    const areaLabel = (SURVEY_PHOTO_AREAS.find((row) => row.key === area) || {}).label || '기타';
    // 사진을 고르는 순간 화면에 적힌 값을 그대로 읽습니다(입력 중이어도 잃지 않음).
    const dateInput = $('[data-photo-date]', container);
    const byInput = $('[data-photo-by]', container);
    const memoInput = $('[data-photo-memo]', container);
    const firstInput = $('[data-photo-first]', container);
    const date = (dateInput && dateInput.value) || state.survey.photoDate || todayStamp();
    const by = (byInput && byInput.value.trim()) || state.survey.photoBy || (state.session ? state.session.name : '');
    const memo = (memoInput && memoInput.value.trim()) || state.survey.photoMemo || '';
    const firstQuote = firstInput ? !!firstInput.checked : state.survey.photoFirst !== false;
    state.survey.photoDate = date;
    state.survey.photoBy = by;
    state.survey.photoMemo = memo;
    state.survey.photoFirst = firstQuote;
    let added = 0;
    for (const file of list) {
      try {
        toast('사진 처리 중…', { duration: 1000 });
        const prepared = await preparePhoto(file);
        const ref = await store.savePhoto({
          dataUrl: prepared.dataUrl,
          thumb: prepared.thumb,
          width: prepared.width,
          height: prepared.height,
          caption: `${areaLabel} 현장 사진`,
        });
        await store.addSitePhoto(siteId, { area, date, by, memo, firstQuote, ref });
        added += 1;
      } catch (error) {
        console.warn('[admin] survey photo failed', error);
      }
    }
    if (!added) {
      toast('사진을 등록하지 못했습니다. 다른 사진으로 시도해 주세요.', { tone: 'error' });
      return;
    }
    state.survey.photoOpen = true;
    await render();
    toast(`현장 사진 ${added}장을 ${areaLabel} 구역에 등록했습니다. 기존 사진은 그대로 남습니다.`);
  }

  /* ---------------- 10단계 — 오늘 운영 종합 대시보드 ---------------- */

  /** 대표 「관리」 최상단 — 오늘 운영 현황을 카드 6개로 요약합니다. */
  function operationsDashboardTemplate({ schedule, pendingReports, returnedReports, issues, complaints, billing, payouts }) {
    const today = (schedule && schedule.today) || toISODate();
    const todayEntries = ((schedule && schedule.entries) || []).filter((entry) => entry.date === today);
    const done = todayEntries.filter((entry) => entry.status === 'done').length;
    const planned = todayEntries.filter((entry) => entry.status === 'planned' || entry.status === 'active').length;
    const missed = todayEntries.filter((entry) => entry.status === 'missed').length;
    const issue = issueStats(issues);
    const comp = complaintStats(complaints);
    const pay = payoutStats(payouts);
    const cards = [
      {
        key: 'schedule',
        label: '오늘 일정',
        value: `완료 ${done}`,
        unit: `예정 ${planned}`,
        note: `미방문 ${missed}곳 · 오늘 ${todayEntries.length}건`,
      },
      {
        key: 'approval',
        label: '보고서',
        value: `확인 대기 ${pendingReports.length}`,
        unit: `수정 요청 ${returnedReports.length}`,
        note: '누르면 확인 · 수정 요청 화면으로',
      },
      {
        key: 'issue',
        label: '특이사항',
        value: `미검토 ${issue.open}`,
        unit: `진행 ${issue.active}`,
        note: `전체 ${issue.total}건 · 발견 우선`,
      },
      {
        key: 'complaint',
        label: '컴플레인',
        value: `미해결 ${comp.unresolved}`,
        unit: `접수 ${comp.open} · 조치 중 ${comp.handling}`,
        note: `해결 ${comp.resolved}건 · 전체 ${comp.total}건`,
      },
      {
        key: 'billing',
        label: '이 달 청구 · 입금',
        value: `청구 ${fmtNumber(billing.invoicedTotal)}원`,
        unit: `입금 ${fmtNumber(billing.paidTotal)}원`,
        note: `미수 ${fmtNumber(billing.unpaidTotal)}원 · ${billing.monthLabel}`,
      },
      {
        key: 'payout',
        label: '도급 정산 대기',
        value: `대기 ${pay.scheduledCount}건`,
        unit: `지급 완료 ${pay.paidCount}건`,
        note: `대기 ${fmtNumber(pay.scheduled)}원 · ${billing.monthLabel}`,
      },
    ];
    return `
      <section class="panel ops-dash" data-ops-dashboard>
        <div class="section-head">
          <div>
            <h2>오늘 운영 종합 대시보드</h2>
            <p>${esc(`${today.slice(0, 4)}년 ${fmtDateLong(today)}`)} · 대표 전용</p>
          </div>
        </div>
        <div class="ops-dash__grid">
          ${cards
            .map(
              (card) => `
            <button class="ops-card" type="button" data-dash-card="${card.key}" data-dash-go="${card.key}" aria-label="${esc(`${card.label} 화면으로 이동`)}">
              <span class="ops-card__label">${esc(card.label)}</span>
              <strong class="ops-card__value">${esc(card.value)}${card.unit ? `<em> ${esc(card.unit)}</em>` : ''}</strong>
              <small class="ops-card__note">${esc(card.note)}</small>
            </button>`,
            )
            .join('')}
        </div>
        <p class="hint">카드를 누르면 해당 관리 화면으로 이동합니다. 패널 머리글의 <strong>[접기]</strong>로 화면을 줄일 수 있습니다.</p>
      </section>`;
  }

  /* ---------------- 10단계 — 고객 컴플레인 관리 ---------------- */

  const COMPLAINT_FILTERS = [
    { key: '', label: '전체' },
    { key: 'unresolved', label: '미해결' },
    { key: 'open', label: '접수' },
    { key: 'handling', label: '조치 중' },
    { key: 'resolved', label: '해결' },
  ];

  function complaintCardTemplate(complaint, { leaders, sites }) {
    const status = complaintStatus(complaint);
    const key = complaintStatusKey(complaint);
    const open = state.complaints.open === complaint.id;
    const photos = complaint.photos || [];
    const history = complaint.history || [];
    return `
      <article class="complaint-card" data-complaint-card="${esc(complaint.id)}" data-complaint-status="${esc(key)}">
        <div class="complaint-card__head">
          <div>
            <strong>${esc(complaint.title)}</strong>
            <span>${esc(complaint.siteName || '')} · ${esc(complaintTypeLabel(complaint.type))} · ${esc(complaint.no || '')}</span>
          </div>
          <span class="badge ${status.badge}">${esc(status.label)}</span>
        </div>
        <p class="complaint-card__content">${esc(complaint.content)}</p>
        ${
          photos.length
            ? `<div class="issue-thumbs">${photos
                .map(
                  (photo, index) => `
              <button class="photo-btn" type="button" data-complaint-photo="${esc(complaint.id)}" data-complaint-site="${esc(complaint.siteId)}"
                      data-complaint-photo-index="${index}" aria-label="컴플레인 사진 크게 보기">
                <img src="${esc(store.photoThumbUrl(photo))}" alt="컴플레인 사진" loading="lazy" decoding="async">
              </button>`,
                )
                .join('')}</div>`
            : ''
        }
        <p class="tiny muted complaint-card__meta">
          접수 ${complaint.createdAt ? esc(fmtDateLong(localDateOf(complaint.createdAt))) : '날짜 없음'}
          · ${esc(complaint.reporterName || (complaint.source === 'admin' ? '대표 직접 접수' : '고객'))}
          ${complaint.assigneeName ? ` · 담당 ${esc(complaint.assigneeName)}` : ' · 담당 미지정'}
        </p>
        ${
          complaint.request
            ? `<div class="complaint-request"><strong>팀장 전달 내용</strong><p>${esc(complaint.request)}</p><span>${complaint.requestedAt ? `${esc(fmtDateLong(localDateOf(complaint.requestedAt)))} 전달` : '전달'}</span></div>`
            : ''
        }
        ${
          (complaint.replies || []).length
            ? `<div class="complaint-replies" data-complaint-replies="${esc(complaint.id)}">${complaint.replies
                .map(
                  (reply) => `<div class="complaint-reply" data-complaint-reply="${esc(reply.id)}">
                    <div class="complaint-reply__head"><strong>${esc(reply.roleLabel || '답변')}</strong><span>${esc(reply.authorName || '')}${reply.authorTitle && reply.authorTitle !== reply.roleLabel ? ` ${esc(reply.authorTitle)}` : ''}${reply.createdAt ? ` · ${esc(fmtDateTimeLong(reply.createdAt))}` : ''}</span></div>
                    <p>${esc(reply.content)}</p>
                  </div>`,
                )
                .join('')}</div>`
            : ''
        }
        ${
          complaint.resolution && complaint.resolution.note
            ? `<div class="complaint-resolution"><strong>조치 내용</strong><p>${esc(complaint.resolution.note)}</p>${
                complaint.resolution.prevention
                  ? `<p class="tiny muted">재발 방지: ${esc(complaint.resolution.prevention)}</p>`
                  : ''
              }<span>${esc(complaint.resolution.by || '')}${complaint.resolvedAt ? ` · ${esc(fmtDateLong(localDateOf(complaint.resolvedAt)))}` : ''}</span></div>`
            : ''
        }
        <form class="form complaint-reply-form" data-complaint-reply-form="${esc(complaint.id)}" data-complaint-site="${esc(complaint.siteId)}" novalidate>
          <div class="field">
            <label for="cr-${esc(complaint.id)}">답변 <span class="tiny muted">(고객 화면에 표시)</span></label>
            <textarea class="textarea" id="cr-${esc(complaint.id)}" rows="2" maxlength="1000" data-complaint-reply-content placeholder="예: 배수구 트랩 세척 · 소독 완료했습니다."></textarea>
          </div>
          <div class="btn-row">
            <button class="btn btn--quiet btn--sm" type="button" data-complaint-reply-check="${esc(complaint.id)}" data-complaint-site="${esc(complaint.siteId)}">확인 중으로</button>
            <button class="btn btn--primary btn--sm" type="submit">답변 등록</button>
          </div>
        </form>
        ${
          key === 'resolved'
            ? ''
            : `<div class="btn-row">
                 ${
                   key === 'open'
                     ? `<button class="btn btn--quiet btn--sm" type="button" data-complaint-handle="${esc(complaint.id)}" data-complaint-site="${esc(complaint.siteId)}">조치 중으로</button>`
                     : ''
                 }
                 <button class="btn btn--primary btn--sm" type="button" data-complaint-open="${esc(complaint.id)}">${open ? '처리 상자 닫기' : '담당 연결 · 해결 처리'}</button>
               </div>`
        }
        ${
          open
            ? `<div class="complaint-handle" data-complaint-handle-box="${esc(complaint.id)}">
                 <div class="field">
                   <label>담당 팀장</label>
                   <select class="select" data-complaint-assignee>
                     <option value="">담당 미지정</option>
                     ${leaders
                       .map(
                         (leader) =>
                           `<option value="${esc(leader.name)}"${complaint.assigneeName === leader.name ? ' selected' : ''}>${esc(leader.name)} ${esc(leader.title || '팀장')}</option>`,
                       )
                       .join('')}
                   </select>
                 </div>
                 <div class="field">
                   <label>팀장에게 전달할 조치 요청</label>
                   <textarea class="textarea" rows="3" data-complaint-request placeholder="예: 화장실 배수구 냄새 원인 확인 후 조치 바랍니다.">${esc(complaint.request || '')}</textarea>
                 </div>
                 <div class="btn-row">
                   <button class="btn btn--quiet btn--sm" type="button" data-complaint-save="${esc(complaint.id)}" data-complaint-site="${esc(complaint.siteId)}">조치 요청 전달</button>
                 </div>
                 <div class="field">
                   <label>조치 내용 (고객에게 안내)</label>
                   <textarea class="textarea" rows="2" data-complaint-note placeholder="예: 배수구 트랩 세척 · 소독 완료">${esc(complaint.resolution && complaint.resolution.note ? complaint.resolution.note : '')}</textarea>
                 </div>
                 <div class="field">
                   <label>재발 방지 메모 <span class="tiny muted">(내부)</span></label>
                   <textarea class="textarea" rows="2" data-complaint-prevention placeholder="예: 월 1회 트랩 점검 추가">${esc(complaint.resolution && complaint.resolution.prevention ? complaint.resolution.prevention : '')}</textarea>
                 </div>
                 <button class="btn btn--primary btn--sm" type="button" data-complaint-resolve="${esc(complaint.id)}" data-complaint-site="${esc(complaint.siteId)}">해결 완료로 저장</button>
               </div>`
            : ''
        }
        ${
          history.length
            ? `<details class="complaint-history"><summary>처리 이력 ${history.length}건</summary><ul>${history
                .slice(0, 6)
                .map(
                  (row) =>
                    `<li><strong>${esc(row.action)}</strong>${row.actor ? ` · ${esc(row.actor)}` : ''}${row.at ? ` · ${esc(String(row.at).slice(0, 10))}` : ''}${row.note ? `<br>${esc(row.note)}` : ''}</li>`,
                )
                .join('')}</ul></details>`
            : ''
        }
      </article>`;
  }

  function complaintPanelTemplate({ complaints, sites, leaders }) {
    const stats = complaintStats(complaints);
    const filter = state.complaints.filter || '';
    const rows = complaints.filter((row) => {
      if (!filter) return true;
      if (filter === 'unresolved') return isComplaintOpen(row);
      return complaintStatusKey(row) === filter;
    });
    return `
      <section class="panel complaint-panel" data-complaint-panel>
        <div class="section-head">
          <div>
            <h2>💬 고객 민원 · 문의</h2>
            <p>미해결 ${stats.unresolved}건 · 접수 ${stats.open} · 조치 중 ${stats.handling} · 해결 ${stats.resolved}</p>
          </div>
        </div>
        <p class="tiny muted" style="margin:-6px 0 10px">
          고객이 ③ 관리에서 보낸 민원 · 문의와 대표가 직접 접수한 건입니다.
          <strong>담당팀(팀장 · 부관리자)은 본인 업장의 민원을 확인하고 답변</strong>하며, 그 답변은 고객 화면에 역할 · 이름 · 시각과 함께 보입니다.
          평가 점수 · 재발 방지 메모는 담당팀에게 보이지 않습니다.
        </p>
        <div class="chips billing-filters" data-complaint-filters>
          ${COMPLAINT_FILTERS.map(
            (row) =>
              `<button class="chip" type="button" data-complaint-filter="${esc(row.key)}" aria-pressed="${filter === row.key}">${esc(
                row.key === ''
                  ? `${row.label} ${stats.total}`
                  : row.key === 'unresolved'
                    ? `${row.label} ${stats.unresolved}`
                    : `${row.label} ${stats[row.key] || 0}`,
              )}</button>`,
          ).join('')}
        </div>
        ${
          rows.length
            ? `<div class="stack-10" data-complaint-list>${rows.map((row) => complaintCardTemplate(row, { leaders, sites })).join('')}</div>`
            : '<p class="tiny muted">해당하는 컴플레인이 없습니다.</p>'
        }
        <details class="complaint-new" data-complaint-new>
          <summary>대표가 직접 컴플레인 접수</summary>
          <form class="form" data-complaint-form="admin" novalidate>
            <div class="field">
              <label for="cmp-new-site">업장</label>
              <select class="select" id="cmp-new-site" data-complaint-site>
                ${sites.map((site) => `<option value="${esc(site.id)}">${esc(site.name)}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label for="cmp-new-type">유형</label>
              <select class="select" id="cmp-new-type" data-complaint-type>
                ${Object.entries(COMPLAINT_TYPES)
                  .map(([key, label]) => `<option value="${esc(key)}">${esc(label)}</option>`)
                  .join('')}
              </select>
            </div>
            <div class="field"><label for="cmp-new-title">제목</label><input class="input" id="cmp-new-title" type="text" maxlength="80" data-complaint-title placeholder="예: 5층 회의실 바닥 물때"></div>
            <div class="field"><label for="cmp-new-content">내용</label><textarea class="textarea" id="cmp-new-content" rows="3" maxlength="2000" data-complaint-content placeholder="고객이 전한 내용 그대로 적어 두세요."></textarea></div>
            <button class="btn btn--primary btn--sm" type="submit">컴플레인 접수</button>
          </form>
        </details>
      </section>`;
  }

  /* ---------------- 10단계 — 직원 100점 평가 (대표 전용) ---------------- */

  function rateText(value) {
    return value === null || value === undefined || !Number.isFinite(Number(value)) ? '자료 없음' : `${value}%`;
  }

  function evaluationFormTemplate({ contract, month, metrics, draft, memo, existing }) {
    const scores = draft || (existing ? existing.itemScores : metrics ? metrics.suggestedScores : {});
    const penalty = metrics ? metrics.penalty : existing ? existing.penalty : 0;
    const itemSum = EVAL_ITEMS.reduce((sum, item) => sum + (Number(scores[item.key]) || 0), 0);
    const total = Math.min(EVAL_TOTAL_MAX, Math.max(0, itemSum - penalty));
    const grade = evaluationGrade(total);
    return `
      <div class="eval-form" data-eval-form-wrap="${esc(contract.id)}">
        <div class="eval-metrics" data-eval-metrics>
          <div><span>일정 완료율</span><strong>${esc(rateText(metrics ? metrics.scheduleRate : null))}</strong><small>${metrics ? `예정 ${metrics.scheduleTotal} · 이행 ${metrics.scheduleDone}` : ''}</small></div>
          <div><span>GPS 준수</span><strong>${esc(rateText(metrics ? metrics.gpsRate : null))}</strong><small>${metrics ? `도착·완료 기록 ${metrics.gpsTotal}건` : ''}</small></div>
          <div><span>보고서 승인율</span><strong>${esc(rateText(metrics ? metrics.approvalRate : null))}</strong><small>${metrics ? `보고 ${metrics.reportsTotal} · 승인 ${metrics.reportsApproved}` : ''}</small></div>
          <div><span>수정 요청</span><strong>${metrics ? `${metrics.revisionReports}건` : '-'}</strong><small>보완 재제출 포함</small></div>
          <div><span>컴플레인</span><strong>${metrics ? `${metrics.complaintTotal}건` : '-'}</strong><small>${metrics ? `미해결 ${metrics.complaintOpen + metrics.complaintHandling} · 감점 ${metrics.penalty}점` : ''}</small></div>
          <div class="eval-metrics__suggest"><span>참고 점수</span><strong>${metrics ? `${metrics.suggestedTotal}점 ${metrics.suggestedGrade}` : '-'}</strong><small>현장 지표 기준</small></div>
        </div>
        <form class="form" data-eval-form="${esc(contract.id)}" novalidate>
          <div class="eval-items">
            ${EVAL_ITEMS.map(
              (item) => `
              <div class="field eval-item">
                <label for="eval-${esc(item.key)}-${esc(contract.id)}">${esc(item.label)} <span class="tiny muted">/ ${item.max}</span></label>
                <input class="input" id="eval-${esc(item.key)}-${esc(contract.id)}" type="number" inputmode="numeric"
                       min="0" max="${item.max}" step="1" value="${esc(scores[item.key] || 0)}" data-eval-item="${esc(item.key)}">
                <span class="tiny muted">${esc(item.hint)}</span>
              </div>`,
            ).join('')}
          </div>
          <div class="eval-total" data-eval-total-box data-eval-penalty="${penalty}">
            <span>총점</span>
            <strong data-eval-total>${total}</strong>
            <em data-eval-grade>${esc(grade)}</em>
            <small>항목 ${itemSum}점 − 컴플레인 감점 ${penalty}점</small>
          </div>
          <div class="field">
            <label for="eval-memo-${esc(contract.id)}">평가 메모</label>
            <textarea class="textarea" id="eval-memo-${esc(contract.id)}" rows="3" maxlength="1000" data-eval-memo placeholder="현장 태도 · 고객 반응 · 다음 달 목표">${esc(memo || '')}</textarea>
          </div>
          <div class="btn-row">
            <button class="btn btn--quiet btn--sm" type="button" data-eval-suggest="${esc(contract.id)}">현장 지표로 채우기</button>
            <button class="btn btn--primary btn--sm" type="submit">평가 저장</button>
          </div>
        </form>
      </div>`;
  }

  function evaluationPanelTemplate({ staffContracts, sites, month, monthEvaluations, allEvaluations, metrics }) {
    const rows = staffContracts
      .slice()
      .sort((a, b) => String(a.name).localeCompare(String(b.name), 'ko'));
    const totals = monthEvaluations.map((row) => Number(row.total)).filter((value) => Number.isFinite(value));
    const average = totals.length ? Math.round((totals.reduce((sum, value) => sum + value, 0) / totals.length) * 10) / 10 : null;
    const grades = { A: 0, B: 0, C: 0, D: 0, E: 0, F: 0 };
    monthEvaluations.forEach((row) => {
      grades[evaluationGrade(row.total)] += 1;
    });
    const openContract = state.evaluation.open
      ? staffContracts.find((contract) => contract.id === state.evaluation.open) || null
      : null;
    return `
      <section class="panel eval-panel" data-evaluation-panel>
        <div class="section-head">
          <div>
            <h2>직원 100점 평가</h2>
            <p>대표 · 부관리자(본부장) · ${esc(billingMonthLabel(month))}</p>
          </div>
        </div>
        <div class="billing-month">
          <button class="billing-month__nav" type="button" data-eval-month="prev">‹ ${esc(billingMonthLabel(shiftBillingMonth(month, -1)))}</button>
          <strong>${esc(billingMonthLabel(month))}</strong>
          <button class="billing-month__nav" type="button" data-eval-month="next">${esc(billingMonthLabel(shiftBillingMonth(month, 1)))} ›</button>
        </div>
        <div class="billing-totals">
          <div><span>이 달 평가</span><strong data-eval-stat="count">${monthEvaluations.length}명 / ${staffContracts.length}명</strong></div>
          <div><span>평균 점수</span><strong data-eval-stat="average">${average === null ? '평가 전' : `${average}점`}</strong></div>
          <div><span>A · B 등급</span><strong data-eval-stat="grades">${grades.A + grades.B}명</strong></div>
          <div><span>C 이하</span><strong data-eval-stat="low">${grades.C + grades.D + grades.E + grades.F}명</strong></div>
        </div>
        <p class="tiny muted" style="margin:-4px 0 10px">
          현장 지표(일정 완료율 · GPS · 보고 승인율 · 수정 요청 · 컴플레인)는 자동 계산한 <strong>참고 값</strong>이고,
          점수는 대표 · 부관리자(본부장)가 정합니다. 총점 0~100점에서 컴플레인 감점(최대 10점)을 빼고 등급(A~F)을 자동으로 매깁니다.
        </p>
        <div class="stack-10">
          ${rows
            .map((contract) => {
              const monthRecord = monthEvaluations.find((row) => row.staffContractId === contract.id) || null;
              const history = allEvaluations.filter((row) => row.staffContractId === contract.id);
              const latest = history[0] || null;
              const open = openContract && openContract.id === contract.id;
              const siteNames = (contract.siteIds || [])
                .map((id) => (sites.find((site) => site.id === id) || {}).name)
                .filter(Boolean);
              return `
                <article class="eval-row" data-eval-row="${esc(contract.id)}" data-eval-state="${monthRecord ? 'done' : 'none'}">
                  <div class="eval-row__head">
                    <div class="eval-row__who">
                      <strong>${esc(contract.name)} <span class="tiny muted">${esc(contract.roleTitle || '')}</span></strong>
                      <span>${esc(siteNames.join(', ') || '현장 미배정')}</span>
                    </div>
                    <div class="eval-row__score">
                      ${
                        monthRecord
                          ? `<span class="grade grade--${esc(monthRecord.grade)}">${esc(monthRecord.grade)}</span><strong data-eval-row-total>${monthRecord.total}점</strong>`
                          : '<span class="badge badge--wait">평가 전</span>'
                      }
                    </div>
                  </div>
                  <p class="tiny muted">
                    ${
                      latest
                        ? `최근 평가 ${esc(billingMonthLabel(latest.month))} ${latest.total}점 ${esc(latest.grade)} · 평가자 ${esc(latest.evaluatorName || '대표')}`
                        : '아직 100점 평가가 없습니다.'
                    }
                    ${monthRecord ? ` · 이 달 일정 ${esc(rateText(monthRecord.metrics.scheduleRate))} · 보고 ${esc(rateText(monthRecord.metrics.approvalRate))} · 컴플레인 ${monthRecord.metrics.complaintTotal}건` : ''}
                  </p>
                  <div class="btn-row">
                    <button class="btn ${open ? 'btn--quiet' : 'btn--primary'} btn--sm" type="button" data-eval-open="${esc(contract.id)}">${open ? '평가 닫기' : monthRecord ? '평가 수정' : '평가하기'}</button>
                  </div>
                  ${
                    open
                      ? evaluationFormTemplate({
                          contract,
                          month,
                          metrics,
                          draft: state.evaluation.draft,
                          memo: state.evaluation.memo,
                          existing: monthRecord,
                        })
                      : ''
                  }
                  ${
                    history.length
                      ? `<details class="eval-history"><summary>월별 평가 이력 ${history.length}건</summary><ul>${history
                          .slice(0, 12)
                          .map(
                            (row) =>
                              `<li><span class="grade grade--${esc(row.grade)}">${esc(row.grade)}</span><strong>${esc(billingMonthLabel(row.month))} ${row.total}점</strong><span>${esc(row.memo || '메모 없음')}</span></li>`,
                          )
                          .join('')}</ul></details>`
                      : ''
                  }
                </article>`;
            })
            .join('')}
        </div>
      </section>`;
  }

  /* ---------------- 대표 패널 접기 · 대시보드 이동 ---------------- */

  /** 관리 화면 묶음 — 긴 세로 스크롤 대신 관련 패널만 모아 봅니다(v2.16.2). */
  const ADMIN_GROUPS_APP = [
    { key: 'summary', label: '전체 · 요약', hint: '오늘 운영 대시보드' },
    // v2.32.0 — 대표 · 부관리자가 함께 보는 「보고함」 (확인 → 서명 → 업체 발송)
    { key: 'inbox', label: '보고함', hint: '확인 · 서명 · PDF 발송', badge: 'approvals' },
    // v2.28.0 — 2번 관리자 폴더: 현장 매출현황 · 직원관리(7종)
    { key: 'revenue', label: '현장 매출현황 관리', hint: '계약금 · 도급가 · 수수료 · 청구 · 입금' },
    { key: 'sites', label: '현장 · 일정 · 보고', hint: '보고 승인 · 일정 · 새 현장', badge: 'approvals' },
    { key: 'staff', label: '직원관리', hint: '민원 · 스킬북 · 성격 · 연락처 · 차량 · 장비 · 매출' },
    { key: 'customers', label: '고객 · 컴플레인 · 특이사항', hint: '견적 · 계약 · 불편 사항', badge: 'customers' },
    { key: 'drive', label: '구글 드라이브 백업', hint: '자동 백업 · 연결 테스트 · 덮어쓰기' },
    { key: 'perm', label: '권한 관리', hint: '최고관리자 · 부관리자' },
    { key: 'tools', label: '코드 · 용품 · 설정', hint: '1회용 코드 · 영수증 · 단가', badge: 'codes' },
  ];

  // 3번(/manage/) — 회사 계약 · 총매출 · 매뉴얼만. 직원관리는 두지 않습니다(2번 관리자 폴더).
  const ADMIN_GROUPS_ADMIN = [
    // v2.29.0 — 대표가 3번을 열면 가장 먼저 보는 경영 대시보드
    { key: 'dashboard', label: '경영 대시보드', hint: 'KPI · 매출 추이 · 업종·지역 비중' },
    { key: 'summary', label: '전체 · 요약', hint: '오늘 운영 대시보드' },
    // v2.32.0 — 대표 · 부관리자가 함께 보는 「보고함」 (확인 → 서명 → 업체 발송)
    { key: 'inbox', label: '보고함', hint: '확인 · 서명 · PDF 발송', badge: 'approvals' },
    { key: 'pipeline', label: '신규 계약 · 2번 등록', hint: '계약 접수 · 도급가 · 2번 어플 등록', badge: 'pending' },
    { key: 'manual', label: '청소 매뉴얼 수정', hint: '요일 · 구역 · 작업 항목 고치기' },
    { key: 'contracts', label: '실제 계약 및 매출 리스트', hint: '계약 전체 · 검색 · 정렬 · 필터' },
    { key: 'revenue', label: '회사 총매출 관리', hint: '총계약금 · 도급 · 청구 · 미수금' },
    { key: 'sites', label: '현장 · 일정 · 보고', hint: '보고 승인 · 일정 · 새 현장', badge: 'approvals' },
    { key: 'customers', label: '고객 · 컴플레인 · 특이사항', hint: '견적 · 계약 · 불편 사항', badge: 'customers' },
    // v2.29.0 — 등록된 폰·PC 만 접속 (기기 관리 · 승인 코드)
    { key: 'devices', label: '기기 잠금', hint: '등록된 폰·PC · 등록 코드 · 승인' },
    { key: 'drive', label: '구글 드라이브 백업', hint: '자동 백업 · 연결 테스트 · 덮어쓰기' },
    { key: 'perm', label: '권한 관리', hint: '최고관리자 · 부관리자' },
    { key: 'tools', label: '코드 · 용품 · 설정', hint: '1회용 코드 · 영수증 · 단가', badge: 'codes' },
  ];

  /** 지금 사이트의 묶음 목록 — 2번은 현장 운영 · 직원관리, 3번은 계약 · 총매출 · 매뉴얼. */
  function adminGroups() {
    return SITE_MODE === 'admin' ? ADMIN_GROUPS_ADMIN : ADMIN_GROUPS_APP;
  }

  /** 대표가 어느 묶음을 보든 한 번에 추가 · 제거하는 빠른 실행 (v2.16.2 · v2.17.0 제거 짝) */
  function adminQuickActionsTemplate({ driveCount = 0, driveReady = false, sites = [], accounts = [], unusedTotal = 0 } = {}) {
    const picker = state.adminRemovePicker || '';
    return `
      <div class="admin-quick" data-admin-quick>
        ${
          isCeoNow()
            ? `<span class="admin-quick__pair">
                 <button class="btn btn--primary btn--sm" type="button" data-quick-add="site">＋ 고객사(업장) 추가</button>
                 <button class="btn btn--danger btn--sm" type="button" data-quick-remove="site">− 고객사(업장) 제거</button>
               </span>`
            : ''
        }
        ${
          SITE_MODE === 'admin'
            ? ''
            : `<span class="admin-quick__pair">
          <button class="btn btn--ghost btn--sm" type="button" data-quick-add="staff">＋ 팀장 · 직원 추가</button>
          ${isCeoNow() ? `<button class="btn btn--danger btn--sm" type="button" data-quick-remove="staff">− 팀장 · 직원 제거</button>` : ''}
        </span>`
        }
        ${
          isCeoNow()
            ? `<button class="btn btn--edit btn--sm" type="button" data-open-invite-codes>
                 🔑 고객사 초대 · 코드 발급${unusedTotal ? ` (미사용 ${unusedTotal})` : ''}
               </button>`
            : ''
        }
        ${
          // v2.37.0 — 직원이 올린 신분증 · 사업자등록증 · 통장 사본은 최고관리자(대표)만 봅니다.
          //  대표 화면 어디서든 이 버튼 한 번으로 직원관리 > 직원 서류 · 계약으로 갑니다.
          isCeoNow() && SITE_MODE !== 'admin'
            ? `<button class="btn btn--ghost btn--sm" type="button" data-admin-group-tab="staff" data-staff-docs-jump>
                 🔐 직원 서류 · 계약 (대표만)
               </button>`
            : ''
        }
        ${
          isCeoNow()
            ? `<button class="btn btn--ghost btn--sm drive-quick" type="button" data-drive-quick>
                 📤 오늘자 사진 구글 드라이브 업로드${driveCount ? ` (${driveCount})` : ''}
               </button>
               <span class="tiny muted drive-quick__note">${
                 driveReady ? '오늘 사진을 대표 드라이브로 바로 올립니다.' : '먼저 설정에서 Apps Script URL 을 저장하세요.'
               }</span>`
            : ''
        }
        <span class="tiny muted">${SITE_MODE === 'admin' ? '직원 계정 · 평가는 2번 어플 관리자 폴더 [직원관리]에서 합니다.' : isCeoNow() ? '고객사(업장) · 팀장 추가와 제거를 어느 묶음에서든 바로 합니다.' : '고객사(업장) 추가·제거는 대표(최고관리자) 전용입니다. 부관리자는 현장 · 보고 · 일정을 맡습니다.'}</span>
      </div>
      ${isCeoNow() && SITE_MODE !== 'admin' ? siteAdminPanelTemplate(sites) : ''}
      ${picker ? adminRemovePickerTemplate(picker, { sites, accounts }) : ''}`;
  }

  /**
   * v2.25.0 (#5517) — 고객사(업장) 관리 — 관리자 폴더 맨 위에서 바로 보고 고칩니다.
   *  · 추가 · 제거는 대표만. 좌표(현장도착 GPS 기준)는 이 줄에서 바로 지정합니다.
   *  · 주소로 찾기 · 현재 위치 · 지도에서 지정 — 셋 다 됩니다.
   */
  function siteAdminPanelTemplate(sites = []) {
    const withCoord = sites.filter((site) => site.schedule && typeof site.schedule.lat === 'number').length;
    return `
      <section class="panel site-admin" data-site-admin-panel>
        <div class="section-head">
          <div>
            <h2>고객사(업장) 관리</h2>
            <p>${sites.length}곳 · 좌표 등록 ${withCoord}곳</p>
          </div>
          <button class="btn btn--primary btn--sm" type="button" data-quick-add="site">＋ 고객사(업장) 추가</button>
        </div>
        <p class="tiny muted">
          줄을 보면 그 업장의 <strong>기준 좌표</strong>가 등록됐는지 바로 보입니다. 좌표가 없으면 팀장 위치는 기록만 되고 거리 확인(반경 안/밖)은 안 됩니다.
        </p>
        <div class="staff-list site-admin__list">
          ${sites
            .map((site) => {
              const config = siteSchedule(site);
              const hasCoord = typeof config.lat === 'number' && typeof config.lng === 'number';
              return `<div class="staff-row site-admin__row" data-site-admin-row="${esc(site.id)}">
                <div class="staff-row__who">
                  <div>
                    <strong>${esc(site.name)}</strong>
                    <span>${esc(site.code)} · ${esc(site.address || '주소 없음')}</span>
                    <span class="badge ${hasCoord ? 'badge--done' : 'badge--wait'}" data-site-admin-coord="${esc(site.id)}">${
                      hasCoord
                        ? `좌표 ${esc(formatLatLng(config.lat, config.lng, 4))}${config.coordSource ? ` · ${esc(coordSourceText(config.coordSource))}` : ''}`
                        : '좌표 미등록'
                    }</span>
                  </div>
                </div>
                <div class="btn-row">
                  <button class="btn btn--quiet btn--sm" type="button" data-site-coord-pick="${esc(site.id)}">지도에서 좌표 지정</button>
                  <button class="btn btn--edit btn--sm" type="button" data-open-invite-codes="${esc(site.id)}">🔑 고객사 초대 · 코드 발급</button>
                  <button class="btn btn--danger btn--sm" type="button" data-remove-site="${esc(site.id)}">고객사(업장) 제거</button>
                </div>
              </div>`;
            })
            .join('') || '<p class="tiny muted">등록된 고객사(업장)가 없습니다. [+ 고객사(업장) 추가]로 시작하세요.</p>'}
        </div>
      </section>`;
  }

  /** v2.17.0 — 상단 [− 업장 제거] · [− 팀장 · 직원 제거] 로 고르는 목록 (확인창은 기존 그대로) */
  function adminRemovePickerTemplate(kind, { sites = [], accounts = [] } = {}) {
    const isSite = kind === 'site';
    const staff = accounts.filter((row) => row.role === 'leader');
    const rows = isSite
      ? sites
          .map(
            (site) => `<div class="staff-row" data-remove-pick="site:${esc(site.id)}">
              <div class="staff-row__who">
                <div>
                  <strong>${esc(site.name)}</strong>
                  <span>${esc(site.code)}${site.frequency ? ` · ${esc(site.frequency)}` : ''}${site.contractEnd ? ` · 계약 종료 ${esc(site.contractEnd)}` : ''}</span>
                </div>
              </div>
              <button class="btn btn--danger btn--sm" type="button" data-remove-site="${esc(site.id)}">업장 제거</button>
            </div>`,
          )
          .join('')
      : staff
          .map(
            (account) => `<div class="staff-row" data-remove-pick="staff:${esc(account.id)}">
              <div class="staff-row__who">
                <div>
                  <strong>${esc(account.name)} ${esc(account.title || '팀장')}</strong>
                  <span>${esc(account.phonePretty || account.phone || '')} · 담당 ${(account.assignedSiteIds || []).length}곳 · ${esc(account.leaderCode || '-')}</span>
                </div>
              </div>
              <button class="btn btn--danger btn--sm" type="button" data-remove-account="${esc(account.id)}">팀장 제거</button>
            </div>`,
          )
          .join('');
    return `
      <section class="panel admin-remove-picker" data-admin-remove-picker="${esc(kind)}">
        <div class="section-head">
          <div>
            <h2>${isSite ? '− 업장 제거' : '− 팀장 · 직원 제거'}</h2>
            <p>${isSite ? `${sites.length}곳` : `${staff.length}명`} · 대표 전용</p>
          </div>
          <button class="btn btn--quiet btn--sm" type="button" data-quick-remove-close>닫기</button>
        </div>
        <p class="hint">
          ${isSite
            ? '계약이 끝난 업장을 고르면 확인창 뒤 제거됩니다. 청소 보고 · 1회용 코드 · 담당 배정이 함께 정리되고, 견적서 · 계약서는 문서로 남습니다.'
            : '그만둔 팀장 · 직원을 고르면 확인창 뒤 제거됩니다. 담당 현장은 미배정이 되고, 팀장 고유코드로 다시 로그인할 수 없습니다.'}
        </p>
        <div class="staff-list">
          ${rows || `<p class="tiny muted">${isSite ? '등록된 업장이 없습니다.' : '등록된 팀장 · 직원이 없습니다.'}</p>`}
        </div>
      </section>`;
  }

  /**
   * v2.22.0 — 권한 관리 (최고관리자 · 부관리자)
   *  최고관리자(대표)는 모두 켜짐으로 잠겨 있고, 부관리자(본부장)는 항목별로 켜고 끕니다.
   *  저장은 체크하는 즉시 store.saveRolePermission 이 meta 'rolePermissions' 에 합니다.
   */
  function permissionPanelTemplate({ session, accounts = [], permissions = null }) {
    const normalized = normalizeRolePermissions(permissions);
    const managers = accounts.filter(
      (account) => account.role === 'leader' && (account.canManageStaff || /본부장/.test(String(account.title || ''))),
    );
    const managerNames = managers.length
      ? managers.map((account) => `${account.name} ${account.title || '본부장'}`).join(' · ')
      : '부관리자 계정 없음';
    const onCount = permissionCount(normalized);
    const updated = normalized.updatedAt
      ? `마지막 변경 ${String(normalized.updatedAt).replace('T', ' ').slice(0, 16)} · ${normalized.updatedBy || '대표'}`
      : '아직 바꾼 기록이 없습니다(기본값).';

    return `
      <section class="panel perm-panel" data-perm-panel>
        <div class="section-head">
          <h2>권한 관리 (최고관리자 · 부관리자)</h2>
          <p>부관리자 세부 권한을 항목별로 켜고 끕니다</p>
        </div>

        <div class="perm-owners">
          <div class="perm-owner is-ceo" data-perm-owner="admin">
            <span class="perm-owner__badge">최고관리자</span>
            <div>
              <strong>${esc(session ? session.name : '대표')} 대표</strong>
              <span class="tiny muted">${PERMISSIONS.length}개 항목 모두 사용 · 잠금(끌 수 없음)</span>
            </div>
            <span class="badge badge--done">전체 권한</span>
          </div>
          <div class="perm-owner is-manager" data-perm-owner="manager">
            <span class="perm-owner__badge">부관리자</span>
            <div>
              <strong>${esc(managerNames)}</strong>
              <span class="tiny muted">${onCount}/${PERMISSIONS.length} 항목 사용 중</span>
            </div>
            <span class="badge ${onCount ? 'badge--wait' : 'badge--stop'}">${onCount}개 켜짐</span>
          </div>
        </div>

        ${permissionGroups()
          .map((group) => {
            const used = group.rows.filter((row) => normalized.manager[row.key]).length;
            return `
          <details class="perm-group" data-perm-group="${esc(group.group)}" open>
            <summary><span>${esc(group.group)}</span><span class="tiny muted">${used}/${group.rows.length} 켜짐</span></summary>
            <ul class="perm-list">
              ${group.rows
                .map(
                  (row) => `
                <li class="perm-row${row.sensitive ? ' is-sensitive' : ''}" data-perm-row="${esc(row.key)}">
                  <label class="perm-row__label">
                    <input type="checkbox" data-perm-toggle="${esc(row.key)}" ${normalized.manager[row.key] ? 'checked' : ''}>
                    <span>${esc(row.label)}${row.sensitive ? ' <em class="perm-tag">민감</em>' : ''}</span>
                  </label>
                  <p class="tiny muted">${esc(row.hint)}</p>
                </li>`,
                )
                .join('')}
            </ul>
          </details>`;
          })
          .join('')}

        <p class="hint">체크하면 바로 저장됩니다 · <strong>최고관리자(대표)만</strong> 바꿀 수 있습니다 · 민감 항목은 켜기 전에 한 번 더 확인합니다.</p>
        <p class="tiny muted" data-perm-updated>${esc(updated)}</p>
      </section>`;
  }

  /** v2.22.0 — 권한이 꺼져 있어 그 판을 보여 주지 않을 때의 짧은 안내. */
  function permissionOffTemplate(label) {
    return `
      <section class="panel permission-off" data-permission-off-card>
        <div class="section-head"><h2>${esc(label)}</h2><p>권한 꺼짐</p></div>
        <p class="tiny muted">부관리자 「${esc(label)}」 권한이 꺼져 있습니다. 필요하면 대표가 관리자 → 권한 관리에서 켭니다.</p>
      </section>`;
  }

  function adminGroupsTemplate({ active, counts = {} }) {
    const current = adminGroups().some((group) => group.key === active) ? active : 'summary';
    return `
      <nav class="admin-groups" data-admin-groups role="tablist" aria-label="관리 화면 묶음">
        ${adminGroups().map((group) => {
          const count = group.badge ? Number(counts[group.badge] || 0) : 0;
          return `
          <button class="admin-group-tab" type="button" role="tab" id="admin-group-tab-${group.key}"
                  data-admin-group-tab="${group.key}" aria-controls="admin-group-${group.key}"
                  aria-selected="${group.key === current}" aria-pressed="${group.key === current}">
            <span class="admin-group-tab__label">${esc(group.label)}${count ? `<span class="admin-group-tab__badge">${count}</span>` : ''}</span>
            <small>${esc(group.hint)}</small>
          </button>`;
        }).join('')}
      </nav>`;
  }

  function setAdminGroup(key, { scroll = false } = {}) {
    const fallback = SITE_MODE === 'admin' ? 'dashboard' : 'summary';
    const valid = adminGroups().some((group) => group.key === key) ? key : fallback;
    state.adminGroup = valid;
    Array.from(container.querySelectorAll('[data-admin-group]')).forEach((node) => {
      node.hidden = node.dataset.adminGroup !== valid;
    });
    Array.from(container.querySelectorAll('[data-admin-group-tab]')).forEach((button) => {
      const on = button.dataset.adminGroupTab === valid;
      button.setAttribute('aria-selected', String(on));
      button.setAttribute('aria-pressed', String(on));
    });
    if (scroll) {
      const bar = container.querySelector('[data-admin-groups]');
      if (bar) bar.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
  }

  /**
   * v2.29.0 — 그 달의 월 목표 매출을 저장합니다(meta 'revenueTarget' · 월별 표).
   *  · 목표를 비우고 저장하면 그 달의 목표만 지웁니다.
   */
  async function submitDashTarget(form) {
    const key = state.dashMonth || monthKeyOf();
    const input = form.querySelector('[data-dash-target]');
    const digits = String(input ? input.value : '').replace(/[^0-9]/g, '');
    const amount = Math.max(0, Math.min(99999999999, Math.round(Number(digits) || 0)));
    const months = { ...(state.dashTargets || {}) };
    if (amount) months[key] = amount;
    else delete months[key];
    try {
      await store.setSetting('revenueTarget', {
        months,
        updatedBy: state.session ? state.session.name : '대표',
        updatedAt: new Date().toISOString(),
      });
      state.dashTargets = months;
      // 바로 서버로 보내 로그아웃·화면 닫기 전에 사라지지 않게 합니다.
      if (store.remote && typeof store.remote.flushNow === 'function') {
        await store.remote.flushNow().catch(() => null);
      }
      toast(
        amount
          ? `${monthTitleOf(key)} 목표 매출 ${fmtWon(amount)}(으)로 저장했습니다.`
          : `${monthTitleOf(key)} 목표 매출을 지웠습니다.`,
      );
      await render();
    } catch (error) {
      toast(error.message || '목표 매출을 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.', { tone: 'error' });
    }
  }

  const FOLDABLE_PANELS = [
    { key: 'approval', attr: 'data-approval-panel' },
    { key: 'issue', attr: 'data-issue-panel' },
    { key: 'complaint', attr: 'data-complaint-panel' },
    { key: 'schedule', attr: 'data-schedule-panel' },
    { key: 'revenue', attr: 'data-revenue-summary' },
    { key: 'billing', attr: 'data-billing-panel' },
    { key: 'payout', attr: 'data-payout-panel' },
    { key: 'staff', attr: 'data-staff-panel' },
    { key: 'evaluation', attr: 'data-evaluation-panel' },
  ];

  const DASH_TARGETS = {
    schedule: { attr: '[data-schedule-panel]', fold: 'schedule', group: 'sites' },
    approval: { attr: '[data-approval-panel]', fold: 'approval', group: 'sites' },
    issue: { attr: '[data-issue-panel]', fold: 'issue', group: 'customers' },
    complaint: { attr: '[data-complaint-panel]', fold: 'complaint', group: 'customers' },
    billing: { attr: '[data-billing-panel]', fold: 'billing', group: 'money' },
    payout: { attr: '[data-payout-panel]', fold: 'payout', group: 'money' },
  };

  /** 같은 태그의 닫는 위치 — section-head 안쪽에 단추를 넣을 때 씁니다. */
  function elementCloseAt(html, startAt, tagName) {
    const closeTag = `</${tagName}>`;
    let depth = 0;
    let cursor = startAt;
    while (cursor < html.length) {
      const nextOpen = html.indexOf(`<${tagName}`, cursor);
      const nextClose = html.indexOf(closeTag, cursor);
      if (nextClose < 0) return -1;
      if (nextOpen >= 0 && nextOpen < nextClose) {
        depth += 1;
        cursor = nextOpen + tagName.length + 1;
      } else {
        depth -= 1;
        if (depth <= 0) return nextClose;
        cursor = nextClose + closeTag.length;
      }
    }
    return -1;
  }

  /**
   * 주요 패널 머리글에 [접기] 단추를 붙이고, 접힌 패널은 머리글만 남깁니다.
   * (패널마다 표를 다시 쓰지 않고 한 곳에서 처리합니다.)
   */
  function withFolds(html) {
    let out = String(html || '');
    for (const panel of FOLDABLE_PANELS) {
      const attrAt = out.indexOf(panel.attr);
      if (attrAt < 0) continue;
      const folded = !!state.folded[panel.key];
      const sectionAt = out.lastIndexOf('<section', attrAt);
      const tagEnd = out.indexOf('>', attrAt);
      if (sectionAt < 0 || tagEnd < 0) continue;
      let tag = out.slice(sectionAt, tagEnd + 1);
      if (folded && tag.indexOf('is-folded') < 0) {
        tag = tag.replace('<section class="', '<section class="is-folded ');
      }
      out = out.slice(0, sectionAt) + tag + out.slice(tagEnd + 1);
      const headAt = out.indexOf('<div class="section-head', sectionAt);
      if (headAt < 0) continue;
      const headEnd = elementCloseAt(out, headAt, 'div');
      if (headEnd < 0) continue;
      const button = `<button class="fold-btn" type="button" data-fold-toggle="${panel.key}" aria-expanded="${folded ? 'false' : 'true'}">${folded ? '펼치기' : '접기'}</button>`;
      out = out.slice(0, headEnd) + button + out.slice(headEnd);
    }
    return out;
  }

  async function dashboardTemplate(session) {
    const actor = { actor: session };
    // v2.28.0 — 2번 관리자 폴더는 2번에 등록(active)된 업장만 다룹니다(등록 전은 3번에서).
    const allSites = await store.listSites();
    const sites = SITE_MODE === 'admin' ? allSites : allSites.filter((site) => siteVisibleInApp(site));
    const codes = await store.listRoomCodes({}, actor);
    const accounts = await store.listAccounts({}, actor);
    const leaders = accounts.filter((account) => account.role === 'leader');
    // v2.24.0 (#5425) — 일정의 담당팀 이름 옆에 직함을 붙입니다(예: 박희승 본부장).
    state.teamTitles = {};
    accounts.forEach((row) => {
      if (row.name) state.teamTitles[row.name] = row.title || (row.role === 'admin' ? '대표' : '팀장');
    });
    // v2.26.0 (#5736) — 지운 업장에 묶여 중지된 고객 계정은 목록과 섞이지 않게 따로 모읍니다.
    const siteIdSet = new Set(sites.map((site) => site.id));
    const isOrphanCustomer = (account) =>
      account.role === 'customer' &&
      account.active === false &&
      !!account.removedSiteId &&
      (!account.siteId || !siteIdSet.has(account.siteId));
    const customerRows = accounts.filter((account) => account.role === 'customer');
    const orphanCustomers = customerRows.filter(isOrphanCustomer);
    const customers = customerRows.filter((account) => !isOrphanCustomer(account));
    const grants = await store.listGrants({}, actor);
    const revenue = await store.revenueSummary(actor);
    // 9단계 — 이 달 청구 · 입금 · 미수금 · 도급 정산 (업장 안 invoices[] · payouts[])
    const billingMonth = billingMonthKey(state.billing.month || '');
    state.billing.month = billingMonth;
    const billing = await store.billingSummary({ month: billingMonth }, { actor: session });
    const invoices = await store.listInvoices({ month: billingMonth }, { actor: session });
    const payouts = await store.listPayouts({ month: billingMonth }, { actor: session });
    // v2.39.0 — 주간·야간 일할 정산 (대표 전용 · 업장별 도급가 ÷ 월 횟수 × 실제 횟수)
    const settlement = state.isCeo
      ? await store.settlementBoard({ month: billingMonth }, { actor: session }).catch(() => null)
      : null;
    const quotes = await store.listQuotes({}, actor);
    const agreements = await store.listAgreements({}, actor);
    const staffContracts = await store.listStaffContracts({}, actor);
    const staffChecks = await store.listStaffChecks({}, actor);
    const supplyCatalog = await store.listSupplyCatalog();
    const supplyOrders = await store.listSupplyOrders({}, actor);
    const pendingReports = await store.listReports({ status: 'pending' });
    const returnedReports = await store.listReports({ status: 'returned' });
    const recentSubmitted = await store.listReports({ status: 'submitted', limit: 3 });
    // v2.24.0 (#5425) — 고객 소통방 목록에 업장별 마지막 발송 보고를 붙입니다.
    const submittedAll = await store.listReports({ status: 'submitted' }, { actor: session });
    const roomLastBySite = latestBySiteOf(submittedAll);
    // 7단계 — 특이사항 · 추가 영업 (미검토 발견 건이 먼저 오도록 정렬되어 옵니다)
    const issues = await store.listIssues({}, { actor: session });
    // 10단계 — 고객 컴플레인 · 직원 100점 평가 (둘 다 대표 전용)
    const complaints = await store.listComplaints({}, { actor: session });
    const evalMonth = evaluationMonthKey(state.evaluation.month || billingMonth);
    state.evaluation.month = evalMonth;
    const monthEvaluations = await store.listStaffEvaluations({ month: evalMonth }, { actor: session });
    const allEvaluations = await store.listStaffEvaluations({}, { actor: session });
    const openEvalContract = state.evaluation.open
      ? staffContracts.find((contract) => contract.id === state.evaluation.open) || null
      : null;
    let evalMetrics = null;
    if (openEvalContract) {
      evalMetrics = await store.staffEvaluationMetrics(
        { staffContractId: openEvalContract.id, month: evalMonth },
        { actor: session },
      );
      if (!state.evaluation.draft) {
        const existing = monthEvaluations.find((row) => row.staffContractId === openEvalContract.id) || null;
        state.evaluation.draft = existing ? existing.itemScores : evalMetrics.suggestedScores;
        state.evaluation.memo = existing ? existing.memo : '';
      }
    }
    // 업장(siteId) 중심 연결 요약 — 견적 · 계약 · 팀장 계약 · 보고 · 이력을 한 번에 읽습니다.
    const links = await store.listSiteLinks().catch(() => ({}));
    // v2.27.0 — 1번에서 체결되어 2번 등록을 기다리는 신규 계약
    const waitingSites = pendingSites(sites);
    // 5단계 — 일정 · 현장 도착/완료 (대표는 전체 업장 · 팀장별 필터)
    const schedule = await store.listSchedule({ leader: state.scheduleLeader }, { actor: session });
    state.schedule = schedule;
    // v2.24.0 (#5425) — 달력은 이번 달 · 다음 달 딱 2개월. 달마다 따로 읽어 마지막 날까지 빠짐없이 받습니다.
    const todayForCalendar = schedule.today || todayStamp();
    const calendarMonthKey = String(todayForCalendar).slice(0, 7) || monthKeyOf();
    const thisRange = monthRangeOf(calendarMonthKey);
    const nextRange = monthRangeOf(shiftMonthKey(calendarMonthKey, 1));
    const thisMonthSchedule = await store.listSchedule(
      { leader: state.scheduleLeader, from: thisRange.from, to: thisRange.to },
      { actor: session },
    );
    const nextMonthSchedule = await store.listSchedule(
      { leader: state.scheduleLeader, from: nextRange.from, to: nextRange.to },
      { actor: session },
    );
    const monthSchedule = {
      today: thisMonthSchedule.today || todayForCalendar,
      entries: [...thisMonthSchedule.entries, ...nextMonthSchedule.entries],
      days: [...thisMonthSchedule.days, ...nextMonthSchedule.days],
    };
    // 2단계 — 기준표 · 체크리스트 설정과 방문 폼 미리보기
    const quoteSettings = await store.getQuoteSettings();
    const quoteChecklist = await store.getQuoteChecklist();
    state.quoteSettings = quoteSettings;
    state.quoteChecklist = quoteChecklist;
    const surveyFormValues = surveyValues();
    const surveyPreview = estimateQuote(estimateInputOf(surveyFormValues), quoteSettings);

    // v2.22.0 — 부관리자 권한 목록(권한 관리 판)
    const permissions = await store.loadRolePermissions().catch(() => null);

    const unusedTotal = codes.filter((code) => !code.usedAt).length;
    const usedTotal = codes.filter((code) => code.usedAt).length;

    // v2.16.5 — 오늘자 사진 구글 드라이브 업로드 (최고관리자 전용)
    const driveDate = normalizeDate(state.drive.date || todayKST());
    state.drive.date = driveDate;
    let driveSummary = { total: 0, sites: 0, originals: 0, byGroup: {} };
    if (isCeoNow()) {
      try {
        state.drive.settings = await store.getDriveBackupSettings({ actor: session });
      } catch (error) {
        state.drive.settings = state.drive.settings || null;
      }
      // v2.22.0 — 자동 백업 설정(모든 역할이 읽는 meta)과 권한 목록
      state.drive.auto = await loadAutoBackupConfig().catch(() => null);
      try {
        driveSummary = summarizePhotos(await store.collectDrivePhotos({ date: driveDate }, { actor: session }));
      } catch (error) {
        driveSummary = { total: 0, sites: 0, originals: 0, byGroup: {} };
      }
      // v2.16.6 — 수동 대용량 업로드: 업장 목록(서버 단계 권한 확인 포함) + 오늘 날짜 기본값
      try {
        state.drive.sites = await store.listDriveUploadSites({ actor: session });
      } catch (error) {
        state.drive.sites = state.drive.sites || [];
      }
      state.drive.manual.date = normalizeDate(state.drive.manual.date || driveDate);
      state.drive.manual.rows = manualFilePlan(state.drive.manual.files);
    }

    // v2.29.0 — 3번: 경영 대시보드(KPI · 차트 · 업무 흐름) · 기기 잠금
    let dashModel = null;
    let deviceState = null;
    if (SITE_MODE === 'admin' && isCeoNow()) {
      const savedTargets = await store.getSetting('revenueTarget', null).catch(() => null);
      state.dashTargets =
        savedTargets && savedTargets.months && typeof savedTargets.months === 'object' ? savedTargets.months : {};
      const dashMonth = state.dashMonth || monthKeyOf();
      state.dashMonth = dashMonth;
      const allReportRows = await store.listReports({}, { actor: session }).catch(() => []);
      dashModel = buildDashboardModel({
        sites: allSites,
        accounts,
        staffContracts,
        quotes,
        billing,
        invoices,
        payouts,
        reports: allReportRows,
        schedule: monthSchedule,
        targets: state.dashTargets,
        month: dashMonth,
      });
      deviceState = await loadDevicePanelState().catch(() => null);
    }

    return withFolds(`
      <div class="leader-bar">
        <div class="leader-bar__who">
          <span class="avatar" aria-hidden="true">${esc(session.name.slice(0, 1))}</span>
          <div>
            <strong>${esc(session.name)} 최고관리자(대표)</strong>
            <span>${esc(session.phone || '')} · ${SITE_MODE === 'admin' ? '계약 · 총매출 · 매뉴얼' : '현장 매출현황 · 직원관리 · 현장 운영'}</span>
          </div>
        </div>
        <button class="btn btn--sm btn--quiet" type="button" data-action="logout">로그아웃</button>
      </div>
      ${modeSwitchTemplate(getWorkMode())}

      ${syncNoticeTemplate()}

      ${SITE_MODE === 'admin' ? '' : adminQuickActionsTemplate({ driveCount: driveSummary.total, driveReady: isAppsScriptUrl((state.drive.settings && state.drive.settings.url) || ''), sites, accounts, unusedTotal })}

      ${adminGroupsTemplate({ active: state.adminGroup, counts: { approvals: pendingReports.length + returnedReports.length, unpaid: invoices.filter((row) => invoiceStatusKey(row) === 'unpaid').length, customers: complaintStats(complaints).unresolved + issueStats(issues).open, codes: unusedTotal, pending: waitingSites.length } })}

      <!-- v2.32.0 — 보고함: 제출된 현장 보고를 대표 · 부관리자가 확인하고 서명해 업체로 보냅니다 -->
      <div class="admin-group" id="admin-group-inbox" data-admin-group="inbox" ${state.adminGroup !== 'inbox' ? 'hidden' : ''}>
      ${inboxPanelTemplate({ pending: pendingReports, returned: returnedReports, recent: recentSubmitted })}
      </div>

      <div class="admin-group" id="admin-group-dashboard" data-admin-group="dashboard" ${state.adminGroup !== 'dashboard' ? 'hidden' : ''}>
      ${dashModel ? dashboardPanelTemplate(dashModel) : ''}
      </div>

      <div class="admin-group" id="admin-group-summary" data-admin-group="summary" ${state.adminGroup !== 'summary' ? 'hidden' : ''}>
      ${/* v2.29.0 — 3번에서는 빠른 실행 · 업장 목록을 첫 화면(대시보드) 뒤 [전체 · 요약]으로 옮겼습니다. */ ''}
      ${SITE_MODE === 'admin' ? adminQuickActionsTemplate({ driveCount: driveSummary.total, driveReady: isAppsScriptUrl((state.drive.settings && state.drive.settings.url) || ''), sites, accounts, unusedTotal }) : ''}
      ${SITE_MODE === 'admin' && isCeoNow() ? siteAdminPanelTemplate(sites) : ''}
      ${operationsDashboardTemplate({ schedule, pendingReports, returnedReports, issues, complaints, billing, payouts })}

      <section class="panel">
        <div class="admin-stats">
          <div><strong>${sites.length}</strong><span>관리 현장</span></div>
          <div><strong>${unusedTotal}</strong><span>미사용 코드</span></div>
          <div><strong>${usedTotal}</strong><span>사용 완료</span></div>
          <div><strong>${leaders.length}</strong><span>팀장</span></div>
        </div>
      </section>

      <section class="panel">
        <div class="section-head">
          <h2>묶음으로 보기</h2>
          <p>위 탭에서 골라 보세요</p>
        </div>
        <div class="steps">
          ${adminGroups().filter((group) => group.key !== 'summary').map((group, index) => `
            <div class="step">
              <span class="step__num">${index + 1}</span>
              <div><strong>${esc(group.label)}</strong><span>${esc(group.hint)}</span></div>
            </div>`).join('')}
        </div>
        <p class="hint" style="margin-top:10px">
          대시보드 카드를 눌러도 그 묶음이 바로 열립니다. 화면이 길어 스크롤이 부담될 때는 위 탭으로 묶음만 바꿔 보세요.
        </p>
      </section>

      </div>

      ${
        SITE_MODE === 'admin'
          ? `<div class="admin-group" id="admin-group-pipeline" data-admin-group="pipeline" ${state.adminGroup !== 'pipeline' ? 'hidden' : ''}>
      ${pipelinePanelTemplate({ sites, leaders, state })}
      </div>

      <div class="admin-group" id="admin-group-manual" data-admin-group="manual" ${state.adminGroup !== 'manual' ? 'hidden' : ''}>
      ${manualPanelTemplate({ sites, state })}
      </div>

      <div class="admin-group" id="admin-group-contracts" data-admin-group="contracts" ${state.adminGroup !== 'contracts' ? 'hidden' : ''}>
      ${contractLedgerTemplate({ sites, accounts, staffContracts, state })}
      </div>`
          : ''
      }

      <div class="admin-group" id="admin-group-sites" data-admin-group="sites" ${state.adminGroup !== 'sites' ? 'hidden' : ''}>
      <section class="panel inbox-pointer">
        <div class="section-head">
          <h2>보고함</h2>
          <p>${pendingReports.length ? `${pendingReports.length}건 확인 대기` : '확인 대기 없음'}</p>
        </div>
        <p class="tiny muted">제출된 현장 보고는 <strong>보고함</strong>에서 확인 · 서명 · PDF 발송까지 합니다.</p>
        <button class="btn btn--primary btn--sm" type="button" data-admin-group-tab="inbox">보고함 열기</button>
      </section>

      ${customerRoomsPanelTemplate({ sites, accounts, complaints, lastBySite: roomLastBySite })}

      ${schedulePanelTemplate(schedule, monthSchedule)}

      ${supplyNeedsBoardTemplate(sites, { viewer: { role: 'admin', name: session.name } })}

      ${siteOpsListTemplate(sites, leaders, complaints)}

      ${scheduleSettingsTemplate(sites, schedule)}

      <section>
        <div class="section-head">
          <h2>현장</h2>
          <p>${sites.length}곳</p>
        </div>
        ${newSitePanelTemplate(leaders)}
      </section>

      </div>

      <div class="admin-group" id="admin-group-revenue" data-admin-group="revenue" ${state.adminGroup !== 'revenue' ? 'hidden' : ''}>
      ${
        SITE_MODE === 'admin'
          ? companyRevenuePanelTemplate({ sites, billing, month: billingMonth, accounts, staffContracts })
          : siteRevenuePanelTemplate({ sites: sites.filter((site) => site.active !== false), accounts, staffContracts, invoices, month: billingMonth })
      }

      ${settlementPanelTemplate({ settlement, accounts })}

      ${billingPanelTemplate({ summary: billing, invoices, payouts, quotes, sites })}

      ${payoutPanelTemplate({ payouts })}

      </div>

      ${
        SITE_MODE === 'admin'
          ? ''
          : `<div class="admin-group" id="admin-group-staff" data-admin-group="staff" ${state.adminGroup !== 'staff' ? 'hidden' : ''}>
      ${staffProfilePanelTemplate({ accounts, sites, complaints, staffContracts, state })}

      ${isCeoNow() ? staffDocsAdminPanel({ accounts, contracts: staffContracts }) : ''}

      ${staffPanelTemplate({ staffContracts, staffChecks, sites, state })}

      ${evaluationPanelTemplate({ staffContracts, sites, month: evalMonth, monthEvaluations, allEvaluations, metrics: evalMetrics })}

      ${staffAccountPanelTemplate({ accounts, sites, state, canRemove: isCeoNow() })}

      <section class="panel">
        <div class="section-head">
          <h2>팀장 고유코드</h2>
          <p>${leaders.length}명</p>
        </div>
        <div class="staff-list">
          ${leaders.map((account) => leaderCardTemplate(account, sites)).join('')}
        </div>
        <p class="hint">코드를 재발급하면 이전 코드는 즉시 사용할 수 없습니다. 팀장에게 새 코드를 전달해 주세요.</p>
      </section>

      </div>`
      }

      <div class="admin-group" id="admin-group-customers" data-admin-group="customers" ${state.adminGroup !== 'customers' ? 'hidden' : ''}>
      ${customerInvitePanelTemplate({ quotes })}

      ${quotePanelTemplate({ quotes, agreements, state })}

      ${surveyPanelTemplate({
        sites,
        checklist: quoteChecklist,
        settings: quoteSettings,
        quotes,
        state,
        values: surveyFormValues,
        estimate: surveyPreview,
      })}

      ${complaintPanelTemplate({ complaints, sites, leaders })}

      ${issueSalesPanelTemplate({ issues })}

      <section class="panel">
        <div class="section-head">
          <h2>고객 계정</h2>
          <p>방 입장 상태</p>
        </div>
        <div class="staff-list">
          ${customers
            .map((account) => {
              const site = sites.find((item) => item.id === account.siteId);
              const quote = quotes.find((item) => item.inviteUsedBy === account.id && item.status !== 'contracted');
              const granted = grants.some((grant) => grant.accountId === account.id && grant.siteId === account.siteId);
              return `
                <div class="staff-row" data-customer-account="${esc(account.id)}">
                  <div class="staff-row__who">
                    <span class="avatar" aria-hidden="true">${esc(account.name.slice(0, 1))}</span>
                    <div>
                      <strong>${esc(account.name)} ${esc(account.title || '')}</strong>
                      <span>${esc(account.phonePretty || account.phone)}${account.email ? ` · ${esc(account.email)}` : ''}${site ? ` · ${esc(site.name)}` : quote ? ` · ${esc(quote.clientCompany)} (견적 진행)` : ''}</span>
                    </div>
                  </div>
                  <span class="badge ${granted ? 'badge--done' : account.contactConfirmedAt ? 'badge--done' : 'badge--wait'}">${granted ? '방 입장 완료' : account.contactConfirmedAt ? '담당자 확인' : '코드 대기'}</span>
                </div>`;
            })
            .join('') || '<p class="tiny muted">입장 중인 고객 계정이 없습니다.</p>'}
        </div>
        ${
          orphanCustomers.length
            ? `<details class="orphan-customers" data-orphan-customers>
                 <summary>지운 업장에 남은 고객 계정 ${orphanCustomers.length}개 — 목록에서 숨겠습니다</summary>
                 <p class="orphan-customers__note">
                   업장을 제거할 때 함께 <strong>중지</strong>된 계정입니다(로그인 불가). 고객 문의·보고 기록이 없어 그대로 두어도 되고,
                   같은 번호로 다시 초대하면 새 계정으로 입장합니다.
                 </p>
                 <div class="staff-list">
                   ${orphanCustomers
                     .map((account) => `
                       <div class="staff-row" data-customer-account="${esc(account.id)}" data-inactive="true">
                         <div class="staff-row__who">
                           <span class="avatar" aria-hidden="true">${esc(account.name.slice(0, 1))}</span>
                           <div>
                             <strong>${esc(account.name)} ${esc(account.title || '')}</strong>
                             <span>${esc(account.phonePretty || account.phone)} · 지운 업장 ${esc(account.removedSiteId || '')}</span>
                           </div>
                         </div>
                         <span class="badge badge--wait">중지</span>
                       </div>`)
                     .join('')}
                 </div>
               </details>`
            : ''
        }
      </section>

      </div>

      <!-- v2.22.0 — 관리자 폴더 · 구글 드라이브 백업 -->
      <div class="admin-group" id="admin-group-drive" data-admin-group="drive" ${state.adminGroup !== 'drive' ? 'hidden' : ''}>
      ${driveAutoStatusTemplate({ auto: state.drive.auto, status: autoBackupStatus(), log: autoBackupLog(), doneCount: backedUpPhotoCount() })}

      ${driveUploadPanelTemplate({ date: driveDate, summary: driveSummary, settings: state.drive.settings, state: state.drive })}

      ${driveSettingsPanelTemplate({ settings: state.drive.settings, state: state.drive, auto: state.drive.auto })}
      </div>

      <!-- v2.22.0 — 관리자 폴더 · 권한 관리 (최고관리자 · 부관리자) -->
      <div class="admin-group" id="admin-group-perm" data-admin-group="perm" ${state.adminGroup !== 'perm' ? 'hidden' : ''}>
      ${permissionPanelTemplate({ session, accounts, permissions })}
      </div>

      ${
        SITE_MODE === 'admin'
          ? `<div class="admin-group" id="admin-group-devices" data-admin-group="devices" ${state.adminGroup !== 'devices' ? 'hidden' : ''}>
      ${deviceState ? devicePanelTemplate({ ...deviceState, state }) : '<p class="tiny muted">기기 목록을 읽지 못했습니다. 인터넷 연결을 확인하고 다시 열어 주세요.</p>'}
      </div>`
          : ''
      }

      <div class="admin-group" id="admin-group-tools" data-admin-group="tools" ${state.adminGroup !== 'tools' ? 'hidden' : ''}>
      <section>
        <div class="section-head">
          <h2>1회용 청소코드</h2>
          <p>업장별로 접어서 봅니다</p>
        </div>
        <div class="code-folds" data-code-folds>
          ${sites
            .map((site) => codeFoldTemplate(site, codes.filter((code) => code.siteId === site.id), links[site.id] || null, leaders))
            .join('')}
        </div>
      </section>

      ${supplyAdminPanel({ catalog: supplyCatalog, orders: supplyOrders, accounts, state })}

      ${quoteSettingsPanelTemplate({ settings: quoteSettings, checklist: quoteChecklist, state })}

      <details class="settings">
        <summary>데모 설정</summary>
        <div class="settings__body">
          <p class="hint">
            초기화하면 이 기기의 계정·현장·보고·코드가 모두 샘플 상태로 돌아갑니다.
            실제 운영에서는 Supabase(무료 플랜)로 옮겨 기기 간 공유하세요.
          </p>
          <div class="btn-row btn-row--stack">
            <button class="btn btn--quiet btn--sm" type="button" data-action="reset-demo">데모 데이터 초기화</button>
            <button class="btn btn--quiet btn--sm" type="button" data-action="logout">로그아웃</button>
          </div>
        </div>
      </details>

      </div>

    `);
  }

  /* ---------------- render ---------------- */

  async function render(options = {}) {
    const token = (renderToken += 1);
    mount();
    if (options && options.staffDetail !== undefined) state.staffDetail = options.staffDetail;
    if (options && options.group) state.adminGroup = options.group;
    if (!adminGroups().some((group) => group.key === state.adminGroup)) state.adminGroup = SITE_MODE === 'admin' ? 'dashboard' : 'summary';
    const session = await getSession();
    if (token !== renderToken) return;

    const canManage =
      !!session && (session.role === 'admin' || (session.account && session.account.canManageStaff));
    if (!session || !canManage) {
      state.session = null;
      state.isCeo = false;
      container.innerHTML = loginTemplate();
      return;
    }

    state.session = session;
    state.isCeo = session.role === 'admin';
    // v2.18.1 — 정해진 청소공정 · 비품 버튼 목록.
    await store.loadPresets().catch(() => null);
    // 관리 화면은 관리자 모드입니다 — 직원 모드로 있다가 들어오면 관리자 모드로 돌아옵니다.
    if (state.isCeo && getWorkMode() !== 'admin') setWorkMode('admin');

    if (state.staffDetail) {
      // 직원방(계약서 · 관리업장 · 근무태도)은 대표만 — 부관리자도 들어가지 않습니다(v2.8.2).
      if (!state.isCeo) {
        state.staffDetail = '';
      } else {
        const sites = await store.listSites();
        const contract = await store.getStaffContract(state.staffDetail, { actor: session });
        if (contract) {
          const checks = await store.listStaffChecks({}, { actor: session });
          // v2.23.0 — 직원이 올린 사업자등록증을 직원방에서 확인합니다.
          const person = contract.accountId ? await store.getAccount(contract.accountId).catch(() => null) : null;
          const reportsBySite = {};
          for (const id of contract.siteIds) {
            const rows = await store.listReports({ siteId: id, limit: 1 });
            reportsBySite[id] = rows[0] || null;
          }
          if (token !== renderToken) return;
          container.innerHTML = staffRoomTemplate({
            contract,
            checks,
            sites,
            canSeeMoney: state.isCeo,
            canSeeEvaluation: state.isCeo,
            reportsBySite,
            account: person,
          });
          return;
        }
        state.staffDetail = '';
      }
    }

    if (!state.isCeo) {
      // 부관리자(본부장) — v2.18.0: 다른 팀장이 담당하는 **모든 업장**의 현장 · 보고 · 민원 · 비품요청을 보고
      //  직원 평가(100점/등급)도 확인 · 작성합니다. 금액 · 고객 개인정보 · 계약서 · 견적서는 0건입니다.
      const sites = await store.listSitesFor(session);
      const allowed = sites;
      const myContracts = await store.listStaffContracts(
        { accountId: session.accountId },
        { actor: session },
      );
      const lastBySite = {};
      for (const site of allowed) {
        const reports = await store.listReports({ siteId: site.id, limit: 1 }, { actor: session });
        lastBySite[site.id] = reports[0] || null;
      }
      // v2.17.0 — 부관리자도 본인 관할 업장의 고객 민원 · 문의를 보고 답변합니다(금액은 제외).
      const complaints = await store.listComplaints({}, { actor: session }).catch(() => []);
      // v2.18.0 — 직원 평가(100점 · 등급) 확인 · 작성. 계약 금액은 store 가 지우고 넘깁니다.
      const staffContracts = await store.listStaffContracts({}, { actor: session }).catch(() => []);
      // v2.24.0 (#5425) — 부관리자 화면의 일정에도 담당팀 직함을 붙입니다.
      state.teamTitles = {};
      staffContracts.forEach((row) => {
        if (row && row.name) state.teamTitles[row.name] = row.roleTitle || '팀장';
      });
      const evalMonth = evaluationMonthKey(state.evaluation.month || billingMonthKey(''));
      state.evaluation.month = evalMonth;
      const monthEvaluations = await store
        .listStaffEvaluations({ month: evalMonth }, { actor: session })
        .catch(() => []);
      const allEvaluations = await store.listStaffEvaluations({}, { actor: session }).catch(() => []);
      const openEvalContract = state.evaluation.open
        ? staffContracts.find((contract) => contract.id === state.evaluation.open) || null
        : null;
      let evalMetrics = null;
      if (openEvalContract) {
        evalMetrics = await store
          .staffEvaluationMetrics({ staffContractId: openEvalContract.id, month: evalMonth }, { actor: session })
          .catch(() => null);
      }
      // v2.21.0 — 부관리자(본부장)도 팀장 보고를 확인해 고객사에 제출 · 수정 요청합니다.
      const managerPending = await store.listReports({ status: 'pending' }, { actor: session });
      const managerReturned = await store.listReports({ status: 'returned' }, { actor: session });
      const managerRecent = await store.listReports({ status: 'submitted', limit: 3 }, { actor: session });
      // v2.24.0 (#5425) — 부관리자도 고객 소통방을 확인합니다(고객 계정 · 개인정보는 넘기지 않음).
      const managerSubmitted = await store.listReports({ status: 'submitted' }, { actor: session }).catch(() => []);
      const managerRoomLast = latestBySiteOf(managerSubmitted);
      // v2.24.0 (#5425) — 부관리자도 「일정 · 현장 도착」을 봅니다(권한 manageSchedule).
      let managerSchedule = { entries: [], days: [], summary: {}, today: todayStamp(), leaders: [] };
      let managerMonthSchedule = { today: todayStamp(), entries: [], days: [] };
      if (store.permFor('manager', 'manageSchedule')) {
        managerSchedule = await store.listSchedule({ leader: state.scheduleLeader }, { actor: session });
        state.schedule = managerSchedule;
        const managerToday = managerSchedule.today || todayStamp();
        const managerMonthKey = String(managerToday).slice(0, 7) || monthKeyOf();
        const managerThis = monthRangeOf(managerMonthKey);
        const managerNext = monthRangeOf(shiftMonthKey(managerMonthKey, 1));
        const managerThisRows = await store.listSchedule(
          { leader: state.scheduleLeader, from: managerThis.from, to: managerThis.to },
          { actor: session },
        );
        const managerNextRows = await store.listSchedule(
          { leader: state.scheduleLeader, from: managerNext.from, to: managerNext.to },
          { actor: session },
        );
        managerMonthSchedule = {
          today: managerThisRows.today || managerToday,
          entries: [...managerThisRows.entries, ...managerNextRows.entries],
          days: [...managerThisRows.days, ...managerNextRows.days],
        };
      }
      if (token !== renderToken) return;
      container.innerHTML =
        `
        <div class="leader-bar">
          <div class="leader-bar__who">
            <span class="avatar" aria-hidden="true">${esc(session.name.slice(0, 1))}</span>
            <div>
              <strong>${esc(session.name)} ${esc(session.title || '본부장')} · 부관리자</strong>
              <span>${esc(session.phone || '')} · ${getWorkMode() === 'staff' ? '직원 모드' : '관리자 모드'}</span>
            </div>
          </div>
          <button class="btn btn--sm btn--quiet" type="button" data-action="logout">로그아웃</button>
        </div>
        ${modeSwitchTemplate(getWorkMode())}
        ${syncNoticeTemplate()}
        ${
          getWorkMode() === 'staff'
            ? '<p class="hint" data-manager-staff-mode>직원 모드입니다 — 담당팀 화면에서 본인 관리업장의 보고서를 쓰고, 관리자 화면은 보지 않습니다.</p>'
            : ''
        }
        ` +
        (store.permFor('manager', 'reviewReports')
          ? reportApprovalPanelTemplate({
              pending: managerPending,
              returned: managerReturned,
              recent: managerRecent,
              viewer: session,
              canSubmit: store.permFor('manager', 'submitReports'),
            })
          : '') +
        customerRoomsPanelTemplate({
          sites: allowed,
          accounts: null,
          complaints,
          lastBySite: managerRoomLast,
        }) +
        (store.permFor('manager', 'manageSchedule') ? schedulePanelTemplate(managerSchedule, managerMonthSchedule) : '') +
        managerDashboardTemplate({
          session,
          sites: allowed,
          lastBySite,
          myContracts,
          complaints,
        }) +
        (store.permFor('manager', 'evaluateStaff')
          ? evaluationPanelTemplate({
              staffContracts,
              sites: allowed,
              month: evalMonth,
              monthEvaluations,
              allEvaluations,
              metrics: evalMetrics,
            })
          : permissionOffTemplate('직원 100점 평가')) +
        (store.permFor('manager', 'manageSupply')
          ? supplyNeedsBoardTemplate(allowed, { viewer: { role: 'leader', name: session.name } })
          : '');
      paintSyncNotice();
      return;
    }

    container.innerHTML = await dashboardTemplate(session);
    // v2.28.0 — 3번 계약 리스트는 처음 그릴 때도 저장된 정렬 · 필터를 적용합니다.
    applyLedgerView(container);
    paintSyncNotice();
  }

  /* ---------------- 4단계 — 인수인계 · 팀장 배정 저장 ---------------- */

  async function submitSiteHandover(form) {
    const siteId = form.dataset.handoverForm;
    const values = {};
    form.querySelectorAll('[data-handover-field]').forEach((input) => {
      const key = input.dataset.handoverField;
      const value = input.type === 'checkbox' ? !!input.checked : input.value;
      if (key.indexOf('pay.') === 0) {
        values.pay = values.pay || {};
        values.pay[key.slice(4)] = value;
      } else {
        values[key] = value;
      }
    });
    values.photos = Array.from(form.querySelectorAll('[data-handover-photo]:checked')).map((input) => {
      const [group, index] = String(input.value).split(':');
      return { group, index: Number(index) || 0 };
    });
    values.confirmed = {};
    form.querySelectorAll('[data-handover-confirm]').forEach((input) => {
      values.confirmed[input.dataset.handoverConfirm] = !!input.checked;
    });
    values.actor = state.session ? state.session.name : '';
    state.openHandover = siteId;
    try {
      const site = await store.saveSiteHandover(siteId, values, { actor: state.session });
      await render();
      toast(`${site.name} 인수인계를 저장했습니다 · v${site.handover.version}`);
    } catch (error) {
      toast(error.message || '인수인계를 저장하지 못했습니다.', { tone: 'error' });
    }
  }

  async function submitSiteSecret(form) {
    const siteId = form.dataset.siteSecretForm;
    const patch = {};
    const code = form.querySelector('[data-secret-field="doorCode"]');
    const note = form.querySelector('[data-secret-field="note"]');
    // 비밀번호를 새로 입력했을 때만 바꿉니다(빈 칸 = 기존 값 유지).
    if (code && code.value.trim()) patch.doorCode = code.value.trim();
    if (note) patch.note = note.value.trim();
    patch.actor = state.session ? state.session.name : '';
    state.openHandover = siteId;
    try {
      await store.saveSiteSecret(siteId, patch, { actor: state.session });
      await render();
      toast('출입 보안정보를 저장했습니다. 팀장은 배정 확정 뒤에 열람할 수 있습니다.');
    } catch (error) {
      toast(error.message || '보안정보를 저장하지 못했습니다.', { tone: 'error' });
    }
  }

  async function submitSiteAssignment(form) {
    const siteId = form.dataset.assignForm;
    const leader = form.querySelector('[data-assign-leader]');
    const amount = form.querySelector('[data-assign-amount]');
    const payDay = form.querySelector('[data-assign-payday]');
    const terms = form.querySelector('[data-assign-terms]');
    const note = form.querySelector('[data-assign-note]');
    state.openHandover = siteId;
    try {
      const assignment = await store.requestSiteAssignment(
        siteId,
        {
          leaderId: leader ? leader.value : '',
          amount: amount ? amount.value : 0,
          payDay: payDay ? payDay.value : '',
          terms: terms ? terms.value : '',
          note: note ? note.value : '',
          actor: state.session ? state.session.name : '',
        },
        { actor: state.session },
      );
      await render();
      toast(`${assignment.leaderName} 팀장에게 배정 요청을 보냈습니다 · 도급 ${fmtWon(assignment.amount)}`, {
        duration: 7000,
      });
    } catch (error) {
      toast(error.message || '배정 요청을 보내지 못했습니다.', { tone: 'error' });
    }
  }

  /* ---------------- events ---------------- */

  /* ---------------- new site ---------------- */

  async function appendBaselinePhotos(siteId, stage, files) {
    const site = await store.getSite(siteId);
    if (!site) return;
    const existing = (site.baseline && site.baseline[stage] && site.baseline[stage].photos) || [];
    const remaining = Math.max(0, MAX_BASELINE_PHOTOS - existing.length);
    if (!remaining) {
      toast(`처음 상태 사진은 최대 ${MAX_BASELINE_PHOTOS}장까지 등록할 수 있습니다.`, { tone: 'error' });
      return;
    }
    const list = Array.from(files || []).slice(0, remaining);
    if (list.length < (files || []).length) {
      toast(`최대 ${MAX_BASELINE_PHOTOS}장이라 ${list.length}장만 추가합니다.`, { tone: 'error' });
    }
    const added = [];
    for (const file of list) {
      try {
        toast('사진 처리 중…', { duration: 1200 });
        const prepared = await preparePhoto(file);
        const ref = await store.savePhoto({
          dataUrl: prepared.dataUrl,
          thumb: prepared.thumb,
          width: prepared.width,
          height: prepared.height,
          caption: stage === 'quote' ? '첫 견적 · 오염 상태' : '첫 청소 · 대청소',
        });
        added.push(ref);
      } catch (error) {
        console.warn('[admin] baseline photo failed', error);
      }
    }
    if (!added.length) {
      toast('사진을 추가하지 못했습니다. 다른 사진으로 시도해 주세요.', { tone: 'error' });
      return;
    }
    const today = new Date();
    const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    await store.saveSiteBaseline(siteId, stage, {
      photos: existing.concat(added),
      date: (site.baseline && site.baseline[stage] && site.baseline[stage].date) || date,
      note:
        (site.baseline && site.baseline[stage] && site.baseline[stage].note) ||
        (stage === 'quote' ? '첫 견적 방문 · 오염 상태 기록' : '첫 청소(대청소) 완료 기록'),
    });
    await render();
    toast(`${stage === 'quote' ? '첫 견적(오염)' : '첫 청소(대청소)'} 사진 ${added.length}장을 저장했습니다.`);
  }

  async function addNewSitePhotos(stage, files) {
    const list = Array.from(files || []);
    if (!list.length) return;
    const box = $(`[data-new-photos="${stage}"]`, container);
    const remaining = Math.max(0, MAX_BASELINE_PHOTOS - (state.newSite[stage] || []).length);
    if (!remaining) {
      toast(`처음 상태 사진은 최대 ${MAX_BASELINE_PHOTOS}장까지 등록할 수 있습니다.`, { tone: 'error' });
      return;
    }
    const accepted = list.slice(0, remaining);
    if (accepted.length < list.length) {
      toast(`최대 ${MAX_BASELINE_PHOTOS}장이라 ${accepted.length}장만 추가합니다.`, { tone: 'error' });
    }
    for (const file of accepted) {
      try {
        toast('사진 처리 중…', { duration: 1200 });
        const prepared = await preparePhoto(file);
        state.newSite[stage].push(prepared);
        state.newSiteOpen = true;
        if (box) {
          const img = document.createElement('img');
          img.src = prepared.thumb;
          img.alt = stage === 'quote' ? '첫 견적 사진' : '첫 청소 사진';
          img.decoding = 'async';
          const addButton = $('.new-site-photos__add', box);
          if (addButton) box.insertBefore(img, addButton);
          else box.appendChild(img);
        }
      } catch (error) {
        console.warn('[admin] new site photo failed', error);
      }
    }
    toast('사진을 추가했습니다. 현장 저장을 누르면 함께 저장됩니다.');
  }

  async function submitNewSite(event) {
    event.preventDefault();
    state.newSiteError = '';
    state.newSiteOpen = true;

    const name = $('#ns-name', container)?.value.trim() || '';
    if (!name) {
      state.newSiteError = '현장명(상호)을 입력해 주세요.';
      await render();
      return;
    }

    const leaderIds = Array.from(container.querySelectorAll('[data-new-leader]'))
      .filter((input) => input.checked)
      .map((input) => input.dataset.newLeader);

    // v2.16.3 — ‘기타 (직접 입력)’이면 업종명을 반드시 적게 합니다.
    const categoryValue = $('#ns-category', container)?.value || 'office';
    const categoryLabel = ($('#ns-category-custom', container)?.value || '').trim();
    if (categoryValue === CUSTOM_CATEGORY_KEY && !categoryLabel) {
      state.newSiteError = '업종을 직접 입력해 주세요. (예: 유품정리 · 방역)';
      await render();
      const select = $('#ns-category', container);
      if (select) select.value = categoryValue;
      syncCustomCategoryField(select);
      $('#ns-category-custom', container)?.focus();
      return;
    }

    const today = new Date();
    const todayISO = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

    try {
      const site = await store.addSite({
        name,
        category: categoryValue,
        categoryLabel,
        address: $('#ns-address', container)?.value || '',
        bizNumber: $('#ns-biz', container)?.value || '',
        ceoName: $('#ns-ceo', container)?.value || '',
        taxEmail: $('#ns-tax', container)?.value || '',
        contactName: $('#ns-contact', container)?.value || '',
        startDate: $('#ns-start-date', container)?.value || '',
        manageStartDate: $('#ns-start-date', container)?.value || '',
        schedule: {
          offDays: Array.from(container.querySelectorAll('[data-ns-off-day]'))
            .filter((input) => input.checked)
            .map((input) => input.dataset.nsOffDay),
          offDates: ($('#ns-off-dates', container)?.value || '').split(/[,\s]+/).filter(Boolean),
          // v2.25.0 (#5517) — 주소로 찾은 좌표 · 지도에서 지정한 좌표를 업장과 함께 저장합니다.
          ...readNewSiteCoordinates(),
        },
        contract: {
          contractAmount: $('#ns-contract-amount', container)?.value || 0,
          subcontractAmount: $('#ns-subcontract-amount', container)?.value || 0,
          feeAmount: $('#ns-fee-amount', container)?.value || 0,
          contractDate: $('#ns-contract-date', container)?.value || '',
          endDate: $('#ns-end-date', container)?.value || '',
          billingDay: $('#ns-billing-day', container)?.value || '',
          note: $('#ns-contract-note', container)?.value || '',
        },
        ops: {
          process: $('#ns-process', container)?.value || '',
          accessMethod: $('#ns-access-method', container)?.value || '',
          trashLocation: $('#ns-trash-location', container)?.value || '',
          parkingMethod: $('#ns-parking-method', container)?.value || '',
        },
        leaderIds,
      }, { actor: state.session });

      for (const stage of ['quote', 'deepClean']) {
        const prepared = state.newSite[stage] || [];
        if (!prepared.length) continue;
        const refs = [];
        for (const photo of prepared) {
          refs.push(
            await store.savePhoto({
              dataUrl: photo.dataUrl,
              thumb: photo.thumb,
              width: photo.width,
              height: photo.height,
              caption: stage === 'quote' ? '첫 견적 · 오염 상태' : '첫 청소 · 대청소',
            }),
          );
        }
        await store.saveSiteBaseline(site.id, stage, {
          photos: refs,
          date: todayISO,
          note: stage === 'quote' ? '첫 견적 방문 · 오염 상태 기록' : '첫 청소(대청소) 완료 기록',
        });
      }

      state.newSite = { quote: [], deepClean: [] };
      state.newSiteOpen = false;
      await render();
      toast(`${site.name} 현장을 등록했습니다. 아래에서 1회용 코드를 발급하세요.`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (error) {
      state.newSiteError = error.message || '현장을 등록하지 못했습니다.';
      await render();
    }
  }

  /* ---------------- 견적 · 계약 ---------------- */

  async function addNewQuotePhotos(files) {
    const list = Array.from(files || []);
    if (!list.length) return;
    const box = $('[data-new-quote-photos]', container);
    for (const file of list) {
      try {
        toast('사진 처리 중…', { duration: 1200 });
        const prepared = await preparePhoto(file);
        state.newQuote.photos.push(prepared);
        state.newQuoteOpen = true;
        if (box) {
          const img = document.createElement('img');
          img.src = prepared.thumb;
          img.alt = '현장 오염 사진';
          img.decoding = 'async';
          const addButton = $('.new-site-photos__add', box);
          if (addButton) box.insertBefore(img, addButton);
          else box.appendChild(img);
        }
      } catch (error) {
        console.warn('[admin] quote photo failed', error);
      }
    }
    toast('사진을 추가했습니다. 견적 저장 시 함께 저장됩니다.');
  }

  async function submitNewQuote(event) {
    event.preventDefault();
    state.newQuoteError = '';
    state.newQuoteOpen = true;
    // v2.16.3 — ‘기타 (직접 입력)’ 업종은 이름을 반드시 적게 합니다.
    const quoteCategory = $('#nq-category', container)?.value || 'office';
    const quoteCategoryLabel = ($('#nq-category-custom', container)?.value || '').trim();
    if (quoteCategory === CUSTOM_CATEGORY_KEY && !quoteCategoryLabel) {
      state.newQuoteError = '업종을 직접 입력해 주세요. (예: 유품정리 · 방역)';
      await render();
      const select = $('#nq-category', container);
      if (select) select.value = quoteCategory;
      syncCustomCategoryField(select);
      $('#nq-category-custom', container)?.focus();
      return;
    }
    try {
      const photos = [];
      for (const photo of state.newQuote.photos) {
        photos.push(
          await store.savePhoto({
            dataUrl: photo.dataUrl,
            thumb: photo.thumb,
            width: photo.width,
            height: photo.height,
            caption: '견적 방문 · 현장 오염 상태',
          }),
        );
      }
      const quote = await store.addQuote({
        clientCompany: $('#nq-company', container)?.value || '',
        clientCategory: quoteCategory,
        clientCategoryLabel: quoteCategoryLabel,
        clientAddress: $('#nq-address', container)?.value || '',
        clientContact: $('#nq-contact', container)?.value || '',
        clientPhone: $('#nq-phone', container)?.value || '',
        clientBizNumber: $('#nq-biz', container)?.value || '',
        clientCeo: $('#nq-ceo', container)?.value || '',
        clientEmail: $('#nq-email', container)?.value || '',
        clientTaxEmail: $('#nq-tax', container)?.value || '',
        frequency: $('#nq-frequency', container)?.value || '',
        scope: $('#nq-scope', container)?.value || '',
        extraScope: $('#nq-extra', container)?.value || '',
        area: $('#nq-area', container)?.value || '',
        amount: $('#nq-amount', container)?.value || 0,
        vatIncluded: $('#nq-vat', container)?.value === 'included',
        billingDay: $('#nq-billing', container)?.value || '1',
        periodMonths: $('#nq-months', container)?.value || 12,
        startDate: $('#nq-start', container)?.value || '',
        validUntil: $('#nq-valid', container)?.value || '',
        terms: $('#nq-terms', container)?.value || '',
        memo: $('#nq-memo', container)?.value || '',
        photos,
      }, { actor: state.session });
      state.newQuote = { photos: [] };
      state.newQuoteOpen = false;
      await store.sendQuote(quote.id, { actor: state.session });
      await render();
      toast(`${quote.clientCompany} 견적 · 초대코드 ${quote.inviteCode}`, {
        actionLabel: '초대 문구 복사',
        onAction: () => copyText(quoteInviteMessage(quote)),
        duration: 9000,
      });
    } catch (error) {
      state.newQuoteError = error.message || '견적을 저장하지 못했습니다.';
      await render();
    }
  }

  async function submitNewStaff(event) {
    event.preventDefault();
    state.newStaffError = '';
    state.newStaffOpen = true;
    const siteIds = Array.from(container.querySelectorAll('[data-staff-site]'))
      .filter((input) => input.checked)
      .map((input) => input.dataset.staffSite);
    try {
      const contract = await store.addStaffContract({
        employmentType: $('#st-type', container)?.value || 'freelancer',
        name: $('#st-name', container)?.value || '',
        roleTitle: $('#st-title', container)?.value || '',
        phone: $('#st-phone', container)?.value || '',
        birthDate: $('#st-birth', container)?.value || '',
        bizNumber: $('#st-biz', container)?.value || '',
        residentId: $('#st-resident', container)?.value || '',
        bankName: $('#st-bank', container)?.value || '',
        bankAccount: $('#st-account', container)?.value || '',
        accountHolder: $('#st-holder', container)?.value || '',
        settlementDay: $('#st-settle', container)?.value || '15',
        monthlyAmount: $('#st-monthly', container)?.value || 0,
        dailyAmount: $('#st-daily', container)?.value || 0,
        hourlyAmount: $('#st-hourly', container)?.value || 0,
        startDate: $('#st-start', container)?.value || '',
        endDate: $('#st-end', container)?.value || '',
        workDays: $('#st-days', container)?.value || '',
        workHours: $('#st-hours', container)?.value || '',
        siteIds,
        scope: $('#st-scope', container)?.value || '',
        process: $('#st-process', container)?.value || '',
        safety: $('#st-safety', container)?.value || '',
        specialTerms: $('#st-terms', container)?.value || '',
      }, { actor: state.session });
      state.newStaffOpen = false;
      await render();
      toast(`${contract.name} ${contract.no} · 초대코드 ${contract.inviteCode}`, {
        actionLabel: '초대 문구 복사',
        onAction: () => copyText(staffInviteMessage(contract)),
        duration: 9000,
      });
    } catch (error) {
      state.newStaffError = error.message || '직원 계약을 저장하지 못했습니다.';
      await render();
    }
  }

  async function onChange(event) {
    if (isCeoNow() && (await handleManualChange(event, { container, state, render }))) return;
    // v2.22.0 — 권한 관리: 부관리자 항목 켜기/끄기(민감 항목은 한 번 더 확인)
    if (event.target.matches('[data-perm-toggle]')) {
      const input = event.target;
      const key = input.dataset.permToggle;
      const row = PERMISSIONS.find((item) => item.key === key) || null;
      const on = !!input.checked;
      if (!state.isCeo) {
        toast('권한은 최고관리자(대표)만 바꿀 수 있습니다.', { tone: 'error' });
        input.checked = !on;
        return;
      }
      if (row && row.sensitive && on) {
        const ok = await confirmDialog({
          title: `${row.label} 권한을 열까요?`,
          message: `${row.hint}\n민감한 항목입니다. 부관리자(본부장)가 이 정보를 보게 됩니다.`,
          confirmLabel: '권한 열기',
        });
        if (!ok) {
          input.checked = false;
          return;
        }
      }
      try {
        const next = await store.saveRolePermission(key, on, { actor: state.session });
        toast(
          `${row ? row.label : key} 권한을 ${on ? '켰습니다' : '껐습니다'} · 부관리자 ${permissionCount(next)}/${PERMISSIONS.length} 항목`,
          { duration: 5000 },
        );
        await render();
        setAdminGroup('perm');
      } catch (error) {
        input.checked = !on;
        toast(error && error.message ? error.message : '권한을 저장하지 못했습니다.', { tone: 'error' });
      }
      return;
    }
    // v2.22.0 — 구글 드라이브 자동 백업 켜기/끄기 — 바로 저장합니다.
    if (event.target.matches('[data-drive-auto]')) {
      await saveAutoBackupToggle(!!event.target.checked);
      return;
    }
    // v2.16.5 — 오늘자 사진 드라이브 업로드: 날짜를 바꾸면 그 날짜 사진으로 다시 셉니다.
    if (event.target.matches('[data-drive-date]')) {
      state.drive.date = normalizeDate(event.target.value || todayKST());
      state.drive.result = null;
      state.drive.message = '';
      state.drive.test = null;
      await render();
      const panel = container.querySelector('[data-drive-panel]');
      if (panel) panel.scrollIntoView({ block: 'start', behavior: 'smooth' });
      return;
    }
    if (event.target.matches('[data-drive-overwrite]')) {
      // 체크만 바꾼 경우는 다음 업로드에 그대로 적용되고, 주소를 저장할 때 함께 남습니다.
      state.drive.overwrite = !!event.target.checked;
      return;
    }
    // v2.16.6 — 수동 대용량 사진: 파일 고르기 · 업장 · 날짜 · 덮어쓰기
    const manualFiles = event.target.closest('[data-manual-files]');
    if (manualFiles) {
      const picked = Array.from(manualFiles.files || []);
      manualFiles.value = '';
      if (picked.length) {
        state.drive.manual.files = state.drive.manual.files.concat(picked);
        state.drive.manual.result = null;
        state.drive.manual.message = '';
        refreshManualControls();
        const plan = manualFilePlan(state.drive.manual.files);
        const summary = manualBatchSummary(plan);
        toast(
          `${picked.length}장을 골랐습니다. (모두 ${summary.total}장 · ${summary.bytesText})` +
            (summary.oversized ? ` · ${MANUAL_MAX_MB}MB 초과 ${summary.oversized}장은 올리지 않습니다.` : ''),
          { tone: summary.oversized ? 'error' : 'default', duration: 6000 },
        );
      }
      return;
    }
    if (event.target.matches('[data-manual-site]')) {
      state.drive.manual.siteId = event.target.value;
      state.drive.manual.result = null;
      state.drive.manual.message = '';
      refreshManualControls();
      return;
    }
    if (event.target.matches('[data-manual-date]')) {
      state.drive.manual.date = normalizeDate(event.target.value || todayKST());
      state.drive.manual.result = null;
      refreshManualControls();
      return;
    }
    if (event.target.matches('[data-manual-overwrite]')) {
      state.drive.manual.overwrite = !!event.target.checked;
      return;
    }
    // v2.16.3 — 업종에서 ‘기타 (직접 입력)’을 고르면 이름 입력칸을 엽니다.
    if (event.target.matches('[data-category-select]')) {
      syncCustomCategoryField(event.target);
      if (event.target.id === 'nq-category') {
        const scope = $('#nq-scope', container);
        if (scope) scope.value = defaultScope(event.target.value);
      }
      return;
    }
    if (event.target.matches('[data-billing-extra-quote]')) {
      // 추가 작업 견적을 바꾸면 금액 칸을 그 견적 금액으로 채웁니다(저장 전 확인용).
      state.billing.extraQuoteId = event.target.value;
      const quote = await store.getQuote(event.target.value, { actor: state.session }).catch(() => null);
      const input = $('#billing-extra-amount', container);
      if (input && quote) input.value = quote.amount;
      return;
    }
    if (event.target.id === 'sa-role') {
      const title = $('#sa-title', container);
      if (title) {
        const manager = event.target.value === 'manager';
        if (manager && (!title.value.trim() || title.value.trim() === '팀장')) title.value = '본부장';
        if (!manager && title.value.trim() === '본부장') title.value = '팀장';
      }
      return;
    }
    const photoFile = event.target.closest('[data-photo-file]');
    if (photoFile) {
      const files = Array.from(photoFile.files || []);
      photoFile.value = '';
      await addSurveyPhotos(files);
      return;
    }
    if (event.target.matches('[data-photo-site]')) {
      captureSurveyForm();
      state.survey.photoSiteId = event.target.value;
      state.survey.photoOpen = true;
      await render();
      return;
    }
    if (event.target.matches('[data-photo-date]')) {
      state.survey.photoDate = event.target.value;
      return;
    }
    if (event.target.matches('[data-photo-by]')) {
      state.survey.photoBy = event.target.value;
      return;
    }
    if (event.target.matches('[data-photo-memo]')) {
      state.survey.photoMemo = event.target.value;
      return;
    }
    if (event.target.matches('[data-photo-first]')) {
      state.survey.photoFirst = !!event.target.checked;
      return;
    }
    if (event.target.id === 'sup-to') {
      const nameInput = $('#sup-to-name', container);
      const option = event.target.selectedOptions && event.target.selectedOptions[0];
      if (nameInput && event.target.value && option) nameInput.value = String(option.textContent || '').trim();
      return;
    }

    const quotePhoto = event.target.closest('[data-new-quote-photo]');
    if (quotePhoto) {
      const files = Array.from(quotePhoto.files || []);
      quotePhoto.value = '';
      await addNewQuotePhotos(files);
      return;
    }

    const newPhoto = event.target.closest('[data-new-baseline]');
    if (newPhoto) {
      const files = Array.from(newPhoto.files || []);
      newPhoto.value = '';
      await addNewSitePhotos(newPhoto.dataset.newBaseline, files);
      return;
    }

    const baselinePhoto = event.target.closest('[data-baseline-input]');
    if (baselinePhoto) {
      const files = Array.from(baselinePhoto.files || []);
      baselinePhoto.value = '';
      await appendBaselinePhotos(baselinePhoto.dataset.siteId, baselinePhoto.dataset.baselineInput, files);
    }
  }

  /* ---------------- contract · field ops save ---------------- */

  async function submitSiteDetails(form) {
    const siteId = form.dataset.siteDetailsForm;
    const contract = {};
    const ops = {};
    form.querySelectorAll('[data-contract-field]').forEach((input) => {
      contract[input.dataset.contractField] = input.value;
    });
    form.querySelectorAll('[data-ops-field]').forEach((input) => {
      ops[input.dataset.opsField] = input.value;
    });
    const sitePatch = {};
    form.querySelectorAll('[data-site-field]').forEach((input) => {
      sitePatch[input.dataset.siteField] = input.value;
    });
    const offDays = Array.from(form.querySelectorAll('[data-off-day]'))
      .filter((input) => input.checked)
      .map((input) => input.dataset.offDay);
    const offDatesText = $('[data-off-dates]', form)?.value || '';
    const offDates = offDatesText
      .split(/[,\s]+/)
      .map((value) => value.trim())
      .filter(Boolean);
    sitePatch.schedule = { offDays, offDates };
    state.openDetails = siteId;
    try {
      const site = await store.updateSiteDetails(
        siteId,
        {
          ...sitePatch,
          contract,
          ops,
          actor: state.session ? state.session.name : '',
        },
        { actor: state.session },
      );
      await render();
      toast(`${site.name} 계약 · 운영 정보를 저장했습니다.`);
    } catch (error) {
      toast(error.message || '계약 정보를 저장하지 못했습니다.', { tone: 'error' });
    }
  }

  function onInput(event) {
    if (isCeoNow() && handlePipelineInput(event)) return;
    // v2.28.0 — 3번 실제 계약 리스트 검색 (화면 안에서 바로 거릅니다).
    if (event.target.matches('[data-ledger-q]')) {
      state.ledger.q = event.target.value;
      applyLedgerView(container);
      return;
    }
    const evalInput = event.target.closest('[data-eval-item]');
    if (evalInput) {
      const form = evalInput.closest('[data-eval-form]');
      const box = form ? form.querySelector('[data-eval-total-box]') : null;
      if (form && box) {
        let sum = 0;
        form.querySelectorAll('[data-eval-item]').forEach((input) => {
          const value = Number(input.value) || 0;
          const max = Number(input.max) || 0;
          sum += Math.min(max, Math.max(0, value));
        });
        const penalty = Number(box.dataset.evalPenalty) || 0;
        const total = Math.min(100, Math.max(0, Math.round(sum - penalty)));
        const out = form.querySelector('[data-eval-total]');
        const gradeOut = form.querySelector('[data-eval-grade]');
        if (out) out.textContent = String(total);
        if (gradeOut) gradeOut.textContent = evaluationGrade(total);
      }
      return;
    }
    const issueNote = event.target.closest('[data-issue-close-note]');
    if (issueNote && state.issueClose) {
      state.issueClose.note = issueNote.value;
      return;
    }
    const reviseInput = event.target.closest('[data-revise-input]');
    if (reviseInput) {
      state.revisionDraft = reviseInput.value;
      return;
    }
    if (event.target.matches('[data-manual-folder]')) {
      state.drive.manual.folder = event.target.value;
      refreshManualControls();
      return;
    }
    if (event.target.matches('[data-photo-memo]')) {
      state.survey.photoMemo = event.target.value;
      return;
    }
    if (event.target.matches('[data-photo-by]')) {
      state.survey.photoBy = event.target.value;
      return;
    }
    if (event.target.matches('[data-photo-date]')) {
      state.survey.photoDate = event.target.value;
      return;
    }
    if (event.target.closest('[data-survey-form]')) {
      refreshEstimatePreview();
      return;
    }
    const supplyQty = event.target.closest('[data-supply-qty]');
    if (supplyQty) {
      refreshSupplyTotal(supplyQty.closest('form') || container);
      return;
    }
    const form = event.target.closest('[data-site-details-form]');
    if (!form) return;
    const amount = (key) => Number($(`[data-contract-field="${key}"]`, form)?.value) || 0;
    const net = amount('contractAmount') - amount('subcontractAmount') - amount('feeAmount');
    const output = $('[data-net-profit]', form);
    if (output) output.value = fmtWon(net);
    const view = $(`[data-net-profit-view="${form.dataset.siteDetailsForm}"]`, container);
    if (view) view.textContent = fmtWon(net);
  }

  /* ---------------- events ---------------- */

  async function onSubmit(event) {
    // v2.29.0 — 경영 대시보드 목표 매출 · 기기 별칭 저장
    if (event.target.matches('[data-dash-target-form]')) {
      event.preventDefault();
      await submitDashTarget(event.target);
      return;
    }
    if (await handleDeviceSubmit(event, { state, render })) return;
    // v2.28.0 — 직원관리 7종 저장은 가장 먼저 받습니다(다른 처리로 새기 전에).
    if (event.target.matches('[data-staff-profile-form]')) {
      event.preventDefault();
      await submitStaffProfile(event.target);
      return;
    }
    if (await handleSupplyNeedsSubmit(event, { actor: state.session, after: render })) return;
    if (event.target.matches('[data-schedule-form]')) {
      event.preventDefault();
      await submitScheduleConfig(event.target);
      return;
    }
    if (event.target.matches('[data-schedule-override-form]')) {
      event.preventDefault();
      await submitScheduleOverride(event.target);
      return;
    }
    if (event.target.matches('[data-handover-form]')) {
      event.preventDefault();
      await submitSiteHandover(event.target);
      return;
    }
    if (event.target.matches('[data-site-secret-form]')) {
      event.preventDefault();
      await submitSiteSecret(event.target);
      return;
    }
    if (event.target.matches('[data-assign-form]')) {
      event.preventDefault();
      await submitSiteAssignment(event.target);
      return;
    }
    if (event.target.matches('[data-staff-account-form]')) {
      event.preventDefault();
      await submitStaffAccount(event.target);
      return;
    }
    if (event.target.matches('[data-survey-form]')) {
      event.preventDefault();
      await submitSurvey(event.target);
      return;
    }
    if (event.target.matches('[data-quote-settings-form]')) {
      event.preventDefault();
      await submitQuoteSettings(event.target);
      return;
    }
    if (event.target.matches('[data-quote-checklist-form]')) {
      event.preventDefault();
      await submitQuoteChecklist(event.target);
      return;
    }
    if (event.target.id === 'supply-issue-form') {
      event.preventDefault();
      const order = await submitSupplyIssue(state.session, container, {
        onDone: async () => {
          state.supply = {
            ...state.supply,
            open: false,
            requestId: '',
            toAccountId: '',
            toName: '',
            date: '',
            note: '',
            quantities: {},
          };
          await render();
        },
      });
      if (order) await openSupplyReceipt(order.id);
      return;
    }
    if (event.target.id === 'supply-item-form') {
      event.preventDefault();
      const item = await addSupplyItemFromForm(state.session, event.target);
      if (item) {
        state.supply.catalogOpen = true;
        await render();
      }
      return;
    }
    if (event.target.matches('[data-site-details-form]')) {
      event.preventDefault();
      await submitSiteDetails(event.target);
      return;
    }
    if (event.target.matches('[data-eval-form]')) {
      event.preventDefault();
      await submitEvaluation(event.target);
      return;
    }
    if (event.target.matches('[data-complaint-form]')) {
      event.preventDefault();
      await submitComplaintForm(event.target);
      return;
    }
    if (event.target.matches('[data-complaint-reply-form]')) {
      event.preventDefault();
      await submitComplaintReply(event.target);
      return;
    }
    if (event.target.matches('[data-staff-check-form]')) {
      event.preventDefault();
      const form = event.target;
      try {
        await store.addStaffCheck(
          {
            staffContractId: form.dataset.staffCheckForm,
            grade: form.querySelector('[data-check-grade]')?.value || 'A',
            siteId: form.querySelector('[data-check-site]')?.value || '',
            date: form.querySelector('[data-check-date]')?.value || '',
            memo: form.querySelector('[data-check-memo]')?.value || '',
            reviewerId: state.session ? state.session.accountId : '',
            reviewerName: state.session ? state.session.name : '',
          },
          { actor: state.session },
        );
        await render();
        toast('근무태도 체크를 저장했습니다.');
      } catch (error) {
        toast(error.message || '근무태도를 저장하지 못했습니다.', { tone: 'error' });
      }
      return;
    }
    if (event.target.id === 'new-quote-form') {
      await submitNewQuote(event);
      return;
    }
    if (event.target.id === 'new-staff-form') {
      await submitNewStaff(event);
      return;
    }
    if (event.target.id === 'new-site-form') {
      await submitNewSite(event);
      return;
    }
    if (event.target.id !== 'admin-login') return;
    event.preventDefault();
    state.loginError = '';
    state.loginPhone = $('#a-phone', container)?.value || '';
    state.loginCode = $('#a-code', container)?.value || '';
    try {
      // v2.27.0 — 3번 관리자 사이트는 대표 계정만. 부관리자·관리팀은 서버 로그인 뒤 바로 되돌립니다.
      const session =
        SITE_MODE === 'admin'
          ? await loginCeoOnly({
              phone: $('#a-phone', container)?.value || '',
              password: $('#a-password', container)?.value || '',
              // v2.29.0 — 새 폰·PC 는 등록된 기기에서 받은 1회용 등록 코드로 넣습니다.
              deviceCode: $('#a-device-code', container)?.value || '',
            })
          : await loginAdmin({
              phone: $('#a-phone', container)?.value || '',
              password: $('#a-password', container)?.value || '',
              leaderCode: $('#a-code', container)?.value || '',
            });
      // v2.27.0 — 3번 관리자 사이트는 최고관리자(대표)만. 부관리자는 2번 어플 관리자 폴더를 씁니다.
      if (SITE_MODE === 'admin' && session.role !== 'admin') {
        await logout();
        state.loginError = '이 주소는 최고관리자(대표)만 사용할 수 있습니다. 부관리자는 고객사 · 관리팀 어플에서 관리자 폴더를 써 주세요.';
        await render();
        return;
      }
      toast(
        session.role === 'admin'
          ? `${session.name} 대표로 로그인했습니다.`
          : `${session.name} 본부장으로 로그인했습니다. 현장 · 직원 체크 화면입니다.`,
      );
      await render();
    } catch (error) {
      state.loginError = error.message || '로그인에 실패했습니다.';
      await render();
      const phoneInput = $('#a-phone', container);
      if (phoneInput) phoneInput.focus();
    }
  }

  // v2.31.0 — 직원 서류 · 계약 패널 상태(서류 보기 · 초안 만들기)
  const staffDocsAdmin = createStaffDocsAdmin({ onChange: () => render() });

  async function onClick(event) {
    // v2.31.0 — 직원 서류 · 계약 패널 (서류 보기 · 계약서 초안 만들기)
    const docsResult = await staffDocsAdmin.handleEvent(event, state.session);
    if (docsResult === true) return;
    if (docsResult && docsResult.openContract) {
      await openStaffContractSheet(docsResult.openContract, { role: 'admin', onChanged: render });
      return;
    }
    // v2.31.0 — 정산 방식 저장 (프리랜서 3.3% ↔ 사업자)
    const settleSave = event.target.closest('[data-settlement-save]');
    if (settleSave) {
      const form = settleSave.closest('[data-settlement-form]');
      const id = (form && form.dataset.settlementForm) || '';
      if (!form || !id) return;
      const val = (selector) => {
        const field = form.querySelector(selector);
        return field ? String(field.value || '').trim() : '';
      };
      setBusy(settleSave, true, '저장 중…');
      try {
        await store.saveSettlement(
          id,
          {
            settlementType: val('[data-settle-type]') || 'freelance',
            settlementStartDate: val('[data-settle-start]'),
            bizNumber: val('[data-settle-biznumber]'),
            companyName: val('[data-settle-company]'),
            ceoName: val('[data-settle-ceo]'),
            upjong: val('[data-settle-upjong]'),
            jongmok: val('[data-settle-jongmok]'),
          },
          { actor: state.session },
        );
        await render();
        toast('정산 방식을 저장했습니다.');
      } catch (error) {
        toast((error && error.message) || '정산 방식을 저장하지 못했습니다.', { tone: 'error' });
      } finally {
        setBusy(settleSave, false);
      }
      return;
    }
    const dashMonthButton = event.target.closest('[data-dash-month]');
    if (dashMonthButton) {
      const delta = Number(dashMonthButton.dataset.dashMonth) || 0;
      state.dashMonth = delta === 0 ? monthKeyOf() : shiftMonthKey(state.dashMonth || monthKeyOf(), delta);
      await render();
      return;
    }
    if (SITE_MODE === 'admin' && (await handleDeviceClick(event, { state, render }))) return;
    // v2.27.0 — 신규 계약 접수 카드 · 청소 매뉴얼 편집기(대표 전용)
    if (isCeoNow() && (await handlePipelineClick(event, { container, state, session: state.session, render, setGroup: setAdminGroup }))) return;
    if (isCeoNow() && (await handleManualClick(event, { container, state, session: state.session, render }))) return;
    if (await handlePresetClick(event, { actor: state.session })) return;
    if (await handleSupplyNeedsClick(event, { actor: state.session, after: render })) return;
    // v2.18.0 — 부관리자(본부장) 현장 카드 → 담당팀 화면에서 그 현장 열기
    const managerOpen = event.target.closest('[data-manager-open-site]');
    if (managerOpen) {
      document.dispatchEvent(
        new CustomEvent('kec:navigate', { detail: { tab: 'leader', siteCode: managerOpen.dataset.managerOpenSite } }),
      );
      return;
    }

    // v2.24.0 (#5425) — 고객 소통방 열기(최고관리자 · 부관리자). 그 업장의 고객사 방으로 갑니다.
    const customerRoom = event.target.closest('[data-open-customer-room]');
    if (customerRoom) {
      document.dispatchEvent(
        new CustomEvent('kec:navigate', {
          detail: { tab: 'customer', siteCode: customerRoom.dataset.openCustomerRoom },
        }),
      );
      return;
    }
    /* ---------------- 5단계 — 일정 · GPS ---------------- */
    const scheduleLeader = event.target.closest('[data-schedule-leader]');
    if (scheduleLeader) {
      state.scheduleLeader = scheduleLeader.dataset.scheduleLeader || '';
      await render();
      return;
    }
    const scheduleMonth = event.target.closest('[data-schedule-month]');
    if (scheduleMonth) {
      const delta = scheduleMonth.dataset.scheduleMonth === 'prev' ? -1 : 1;
      state.scheduleMonth = shiftMonthKey(state.scheduleMonth || monthKeyOf(), delta);
      state.calendarDate = '';
      await render();
      return;
    }
    const scheduleView = event.target.closest('[data-schedule-view]');
    if (scheduleView) {
      state.scheduleView = scheduleView.dataset.scheduleView === 'grid' ? 'grid' : 'list';
      await render();
      return;
    }
    const calDate = event.target.closest('[data-cal-date]');
    if (calDate) {
      state.calendarDate = calDate.dataset.calDate || '';
      await render();
      return;
    }
    const scheduleHere = event.target.closest('[data-schedule-here]');
    if (scheduleHere) {
      await fillScheduleCoordinates(scheduleHere);
      return;
    }
    // v2.25.0 (#5517) — 주소로 좌표 찾기 · 지도에서 지정
    const scheduleGeocode = event.target.closest('[data-schedule-geocode]');
    if (scheduleGeocode) {
      await geocodeScheduleCoordinates(scheduleGeocode);
      return;
    }
    const schedulePick = event.target.closest('[data-schedule-pick]');
    if (schedulePick) {
      await pickScheduleCoordinates(schedulePick);
      return;
    }
    // 새 현장 등록 — 좌표 칸
    const nsGeocode = event.target.closest('[data-ns-geocode]');
    if (nsGeocode) {
      await runNewSiteCoord('geocode', nsGeocode);
      return;
    }
    const nsHere = event.target.closest('[data-ns-here]');
    if (nsHere) {
      await runNewSiteCoord('here', nsHere);
      return;
    }
    const nsMap = event.target.closest('[data-ns-map]');
    if (nsMap) {
      await runNewSiteCoord('map', nsMap);
      return;
    }
    // 고객사(업장) 관리 줄 — 지도에서 바로 좌표 저장
    const siteCoordPick = event.target.closest('[data-site-coord-pick]');
    if (siteCoordPick) {
      await setSiteCoordinatesFromMap(siteCoordPick.dataset.siteCoordPick, siteCoordPick);
      return;
    }
    const overrideRemove = event.target.closest('[data-schedule-override-remove]');
    if (overrideRemove) {
      const ok = await confirmDialog({
        title: '일정 변경을 취소할까요?',
        message: '그 날짜는 원래 반복 일정으로 돌아갑니다.',
        confirmLabel: '취소',
        tone: 'danger',
      });
      if (!ok) return;
      try {
        await store.removeScheduleOverride(
          overrideRemove.dataset.scheduleOverrideRemove,
          overrideRemove.dataset.overrideId,
          { actor: state.session },
        );
        await render();
        focusScheduleSite(overrideRemove.dataset.scheduleOverrideRemove);
        toast('일정 변경을 취소했습니다.');
      } catch (error) {
        toast(error.message || '일정 변경을 취소하지 못했습니다.', { tone: 'error' });
      }
      return;
    }

    /* ---------------- 4단계 — 배정 철회 · 보안정보 보기 ---------------- */
    const cancelAssignment = event.target.closest('[data-assign-cancel]');
    if (cancelAssignment) {
      state.openHandover = cancelAssignment.dataset.assignSite || '';
      const ok = await confirmDialog({
        title: '배정 요청을 철회할까요?',
        message: '팀장 화면에서 이 요청이 사라집니다. 다른 팀장에게 새로 보낼 수 있습니다.',
        confirmLabel: '철회',
        tone: 'danger',
      });
      if (!ok) return;
      try {
        await store.cancelSiteAssignment(cancelAssignment.dataset.assignSite, cancelAssignment.dataset.assignCancel, {
          actor: state.session,
        });
        await render();
        toast('배정 요청을 철회했습니다.');
      } catch (error) {
        toast(error.message || '배정 요청을 철회하지 못했습니다.', { tone: 'error' });
      }
      return;
    }

    const adminReveal = event.target.closest('[data-reveal-secret-admin]');
    if (adminReveal) {
      try {
        const secret = await store.revealSiteSecret(adminReveal.dataset.revealSecretAdmin, { actor: state.session });
        const box = adminReveal.closest('[data-site-secret-box]');
        const view = box ? $('[data-secret-admin-view]', box) : null;
        if (view) view.textContent = secret.doorCode ? `현재 비밀번호: ${secret.doorCode}` : '저장된 비밀번호가 없습니다.';
      } catch (error) {
        toast(error.message || '비밀번호를 열 수 없습니다.', { tone: 'error' });
      }
      return;
    }

    /* ---------------- 직원 계정 등록 · 코드 설정 ---------------- */
    const genCode = event.target.closest('[data-gen-code]');
    if (genCode) {
      try {
        const code = await store.suggestLeaderCode();
        const input = $('#sa-code', container);
        if (input) input.value = code;
        toast(`새 고유코드 ${code} — 저장을 눌러야 반영됩니다.`, { duration: 4000 });
      } catch (error) {
        toast(error.message || '고유코드를 만들지 못했습니다.', { tone: 'error' });
      }
      return;
    }

    const genPassword = event.target.closest('[data-gen-password]');
    if (genPassword) {
      const input = $('#sa-password', container);
      const password = `clean${String(1000 + Math.floor(Math.random() * 9000))}`;
      if (input) input.value = password;
      // v2.17.2 — 저장하면 이 값을 다시 볼 수 없으므로, 바로 복사할 수 있게 둡니다.
      toast(`임시 비밀번호 ${password} — 저장을 누르면 바로 적용됩니다. 지금 복사해 두세요.`, {
        duration: 12000,
        actionLabel: '비밀번호 복사',
        onAction: () => copyText(password),
      });
      return;
    }

    const accountEdit = event.target.closest('[data-staff-account-edit]');
    if (accountEdit) {
      const account = await store.getAccount(accountEdit.dataset.staffAccountEdit);
      if (!account) {
        toast('계정을 찾을 수 없습니다.', { tone: 'error' });
        return;
      }
      state.staffAccount = { open: true, editId: account.id, error: '', form: null };
      await render();
      const box = $('[data-staff-account-box]', container);
      if (box) {
        box.open = true;
        box.scrollIntoView({ block: 'start', behavior: 'smooth' });
      }
      return;
    }

    const accountCancel = event.target.closest('[data-staff-account-cancel]');
    if (accountCancel) {
      state.staffAccount = { open: false, editId: '', error: '', form: null };
      await render();
      return;
    }

    const accountGuide = event.target.closest('[data-staff-account-guide]');
    if (accountGuide) {
      const account = await store.getAccount(accountGuide.dataset.staffAccountGuide);
      if (!account) return;
      const ok = await copyText(staffLoginGuide(account));
      toast(ok ? `${account.name} 로그인 안내를 복사했습니다.` : '복사가 차단되었습니다.', { tone: ok ? 'default' : 'error' });
      return;
    }

    /* ---------------- 2단계 현장 방문 · 사진 · 금액 승인 ---------------- */
    const surveyLoad = event.target.closest('[data-survey-load]');
    if (surveyLoad) {
      captureSurveyForm();
      const pick = $('#sv-site-pick', container);
      const siteId = pick ? pick.value : '';
      if (!siteId) {
        toast('불러올 업장을 먼저 고르세요.', { tone: 'error' });
        return;
      }
      const site = await store.getSite(siteId);
      if (!site) {
        toast('업장을 찾을 수 없습니다.', { tone: 'error' });
        return;
      }
      state.survey.form = surveyFormFromSite(site);
      state.survey.siteId = site.id;
      state.survey.photoSiteId = site.id;
      state.survey.open = true;
      await render();
      toast(`${site.name} 업장 정보를 채웠습니다. 사진·구역만 확인하고 저장하세요.`);
      return;
    }

    const editQuote = event.target.closest('[data-edit-quote]');
    if (editQuote) {
      const quote = await store.getQuote(editQuote.dataset.editQuote);
      if (!quote) return;
      state.survey.editQuoteId = quote.id;
      state.survey.form = surveyFormFromQuote(quote);
      state.survey.open = true;
      state.survey.error = '';
      await render();
      const box = $('[data-survey-form-box]', container);
      if (box) {
        box.open = true;
        box.scrollIntoView({ block: 'start', behavior: 'smooth' });
      }
      return;
    }

    const cancelEdit = event.target.closest('[data-survey-cancel]');
    if (cancelEdit) {
      state.survey.editQuoteId = '';
      state.survey.form = null;
      state.survey.error = '';
      state.survey.open = false;
      await render();
      return;
    }

    const approveQuote = event.target.closest('[data-approve-quote]');
    if (approveQuote) {
      captureSurveyForm();
      const quote = await store.getQuote(approveQuote.dataset.approveQuote);
      if (!quote) return;
      const ok = await confirmDialog({
        title: '최종 금액을 승인할까요?',
        message: `${quote.clientCompany} · ${quote.no} · 최종 ${fmtWon(quote.amount)}. 승인하면 같은 업장으로 계약서가 자동으로 만들어집니다.`,
        confirmLabel: '승인',
      });
      if (!ok) return;
      try {
        const result = await store.approveQuoteAmount(quote.id, {
          by: state.session ? state.session.name : '대표',
          role: 'admin',
        });
        await render();
        toast(`금액 승인 완료 · 계약서 ${result.agreement.no}가 만들어졌습니다.`, { duration: 8000 });
      } catch (error) {
        toast(error.message || '금액을 승인하지 못했습니다.', { tone: 'error' });
      }
      return;
    }

    const photoArea = event.target.closest('[data-photo-area]');
    if (photoArea) {
      captureSurveyForm();
      state.survey.photoArea = photoArea.dataset.photoArea;
      state.survey.photoOpen = true;
      await render();
      return;
    }

    const zoneAdd = event.target.closest('[data-zone-add]');
    if (zoneAdd) {
      const list = $('.checklist-editor-list', container);
      if (!list) return;
      const key = `zone${Date.now().toString(36)}`;
      const wrap = document.createElement('div');
      wrap.className = 'checklist-editor';
      wrap.dataset.checklistZone = key;
      wrap.innerHTML = '<div class="checklist-editor__head"><input class="input input--sm" data-zone-label placeholder="새 구역 이름" maxlength="30" aria-label="구역 이름"><span class="tag tag--sky">새 구역</span><button class="link-btn" type="button" data-zone-remove>구역 삭제</button></div><textarea class="textarea" rows="3" data-zone-items aria-label="새 구역 항목" placeholder="한 줄에 항목 하나씩"></textarea><input type="hidden" data-zone-kind value="normal">';
      list.appendChild(wrap);
      const first = wrap.querySelector ? wrap.querySelector('[data-zone-label]') : null;
      if (first && first.focus) first.focus();
      return;
    }

    const zoneRemove = event.target.closest('[data-zone-remove]');
    if (zoneRemove) {
      const box = zoneRemove.closest('.checklist-editor');
      if (box && box.remove) box.remove();
      return;
    }

    /* ---------------- 최고관리자 화면 모드 전환 ---------------- */
    const workMode = event.target.closest('[data-work-mode]');
    if (workMode) {
      const mode = workMode.dataset.workMode === 'staff' ? 'staff' : 'admin';
      if (mode === getWorkMode()) return;
      setWorkMode(mode);
      if (mode === 'staff') {
        toast('직원 모드로 전환했습니다. 팀장처럼 현장을 골라 보고서를 쓸 수 있습니다.');
        document.dispatchEvent(new CustomEvent('kec:navigate', { detail: { tab: 'leader' } }));
      } else {
        toast('관리자 모드로 전환했습니다.');
        await render();
      }
      return;
    }

    /* ---------------- 보고 확인 · 고객사 보내기 ---------------- */
    const downloadReportPhotosButton = event.target.closest('[data-download-report-photos]');
    if (downloadReportPhotosButton) {
      await downloadReportPhotos(
        downloadReportPhotosButton.dataset.downloadReportPhotos,
        downloadReportPhotosButton.dataset.photoGroup || '',
        downloadReportPhotosButton,
      );
      return;
    }

    const approvalPhoto = event.target.closest('[data-approval-photo]');
    if (approvalPhoto) {
      await openApprovalPhoto(
        approvalPhoto.dataset.approvalPhoto,
        approvalPhoto.dataset.photoGroup,
        approvalPhoto.dataset.photoIndex,
      );
      return;
    }

    const approveButton = event.target.closest('[data-approve-report]');
    if (approveButton) {
      await approveReportToCustomer(approveButton.dataset.approveReport, approveButton);
      return;
    }

    // v2.24.0 (#5425) — 한 줄 요약 카드를 누르면 전체 보고서(현장정보 · 청소공정 · 청소사진 · 특이사항 · GPS 판정)가 열립니다.
    const approvalOpen = event.target.closest('[data-approval-open]');
    if (approvalOpen) {
      await openApprovalDetail(approvalOpen.dataset.approvalOpen);
      return;
    }

    // 6단계 — 수정 요청 · 보고서 상세(인쇄 / PDF)
    const reviseOpen = event.target.closest('[data-revise-open]');
    if (reviseOpen) {
      state.revisionOpen = state.revisionOpen === reviseOpen.dataset.reviseOpen ? '' : reviseOpen.dataset.reviseOpen;
      state.revisionDraft = '';
      await render();
      const input = $(`[data-revise-input="${state.revisionOpen}"]`, container);
      if (input) input.focus();
      return;
    }
    const reviseCancel = event.target.closest('[data-revise-cancel]');
    if (reviseCancel) {
      state.revisionOpen = '';
      state.revisionDraft = '';
      await render();
      return;
    }
    const reviseSend = event.target.closest('[data-revise-send]');
    if (reviseSend) {
      await sendRevisionRequest(reviseSend.dataset.reviseSend, reviseSend);
      return;
    }
    const reportDetail = event.target.closest('[data-report-detail]');
    if (reportDetail) {
      await openReportSheet(reportDetail.dataset.reportDetail, { actor: state.session });
      return;
    }

    /* ---------------- 7단계 — 특이사항 · 추가 영업 ---------------- */
    const issuePhoto = event.target.closest('[data-issue-photo]');
    if (issuePhoto) {
      await openIssuePhoto(issuePhoto.dataset.issuePhoto, issuePhoto.dataset.issueSite, issuePhoto.dataset.issuePhotoIndex);
      return;
    }

    const issueDraft = event.target.closest('[data-issue-draft]');
    if (issueDraft) {
      await createIssueDraft(issueDraft.dataset.issueSite, issueDraft.dataset.issueDraft, issueDraft);
      return;
    }

    const issueAmountSave = event.target.closest('[data-issue-amount-save]');
    if (issueAmountSave) {
      const card = issueAmountSave.closest('[data-issue-card]');
      await saveIssueAmount(card ? card.dataset.issueSite : '', issueAmountSave.dataset.issueAmountSave, issueAmountSave);
      return;
    }

    const issueQuoteSend = event.target.closest('[data-issue-quote-send]');
    if (issueQuoteSend) {
      const card = issueQuoteSend.closest('[data-issue-card]');
      await sendIssueQuoteToCustomer(card ? card.dataset.issueSite : '', issueQuoteSend.dataset.issueQuoteSend, issueQuoteSend);
      return;
    }

    const issueComplete = event.target.closest('[data-issue-complete]');
    if (issueComplete) {
      state.issueClose = {
        id: issueComplete.dataset.issueComplete,
        siteId: issueComplete.dataset.issueSite,
        kind: issueComplete.dataset.issueKind === 'closed' ? 'closed' : 'done',
        note: '',
      };
      await render();
      const input = $(`[data-issue-close-note="${state.issueClose.id}"]`, container);
      if (input) input.focus();
      return;
    }

    const issueCloseCancel = event.target.closest('[data-issue-close-cancel]');
    if (issueCloseCancel) {
      state.issueClose = null;
      await render();
      return;
    }

    const issueCloseSave = event.target.closest('[data-issue-close-save]');
    if (issueCloseSave) {
      await completeIssueCard(issueCloseSave.dataset.issueSite, issueCloseSave.dataset.issueCloseSave, issueCloseSave);
      return;
    }

    /* ---------------- 10단계 — 대시보드 이동 · 접기 · 컴플레인 · 100점 평가 ---------------- */
    /* ---------------- v2.16.6 — 수동 대용량 사진 선택 업로드 (대표 전용) ---------------- */
    const manualRemove = event.target.closest('[data-manual-remove]');
    if (manualRemove) {
      const index = Number(manualRemove.dataset.manualRemove);
      if (Number.isInteger(index) && index >= 0) {
        state.drive.manual.files = state.drive.manual.files.filter((file, position) => position !== index);
        state.drive.manual.result = null;
        refreshManualControls();
      }
      return;
    }

    const manualClear = event.target.closest('[data-manual-clear]');
    if (manualClear) {
      state.drive.manual.files = [];
      state.drive.manual.result = null;
      state.drive.manual.message = '';
      refreshManualControls();
      return;
    }

    const manualToday = event.target.closest('[data-manual-today]');
    if (manualToday) {
      state.drive.manual.date = todayKST();
      refreshManualControls();
      return;
    }

    const manualUpload = event.target.closest('[data-manual-upload]');
    if (manualUpload) {
      await startManualUpload(manualUpload);
      return;
    }

    /* ---------------- v2.16.5 — 오늘자 사진 구글 드라이브 업로드 (대표 전용) ---------------- */
    const driveQuick = event.target.closest('[data-drive-quick]');
    if (driveQuick) {
      const ready = isAppsScriptUrl((state.drive.settings && state.drive.settings.url) || '');
      if (!ready) {
        await openDriveSettings();
        toast('Apps Script 웹 앱 URL 을 먼저 저장해 주세요. 3단계 안내를 따라 한 번만 설정하면 됩니다.', {
          tone: 'error',
          duration: 9000,
        });
        return;
      }
      setAdminGroup('drive');
      const quickPanel = container.querySelector('[data-drive-panel]');
      if (quickPanel) quickPanel.scrollIntoView({ block: 'start', behavior: 'smooth' });
      await startDriveUpload(driveQuick);
      return;
    }

    const driveUploadButton = event.target.closest('[data-drive-upload]');
    if (driveUploadButton) {
      await startDriveUpload(driveUploadButton);
      return;
    }

    // v2.22.0 — 자동 백업: 실패한 사진 다시 올리기 · 대기 목록 비우기
    const autoRetry = event.target.closest('[data-drive-auto-retry]');
    if (autoRetry) {
      if (!canUseDriveBackup()) {
        toast('자동 백업은 최고관리자(대표)만 돌릴 수 있습니다.', { tone: 'error' });
        return;
      }
      setBusy(autoRetry, true, '다시 올리는 중…');
      try {
        const result = await flushAutoBackupQueue({ force: true });
        toast(
          result
            ? `다시 올리기 결과 · ${resultText(result)}`
            : '다시 올릴 사진이 없습니다. 새 보고가 올라오면 그때 자동으로 백업됩니다.',
          { duration: 7000 },
        );
      } catch (error) {
        toast(error && error.message ? error.message : '다시 올리지 못했습니다.', { tone: 'error' });
      } finally {
        setBusy(autoRetry, false);
      }
      await render();
      setAdminGroup('drive');
      return;
    }

    const autoClear = event.target.closest('[data-drive-auto-clear]');
    if (autoClear) {
      const ok = await confirmDialog({
        title: '대기 목록을 비울까요?',
        message: '자동 백업이 실패해 쌓인 사진 목록을 지웁니다. 이미 드라이브에 있는 사진은 그대로 남습니다.',
        confirmLabel: '비우기',
      });
      if (!ok) return;
      clearAutoBackupQueue();
      await render();
      setAdminGroup('drive');
      toast('자동 백업 대기 목록을 비웠습니다.');
      return;
    }

    const driveTestButton = event.target.closest('[data-drive-test]');
    if (driveTestButton) {
      await testDriveConnection(driveTestButton);
      return;
    }

    const driveSaveButton = event.target.closest('[data-drive-save]');
    if (driveSaveButton) {
      await saveDriveUrl(driveSaveButton);
      return;
    }

    const driveCopyButton = event.target.closest('[data-drive-copy]');
    if (driveCopyButton) {
      await copyDriveCode(driveCopyButton);
      return;
    }

    const driveTodayButton = event.target.closest('[data-drive-today]');
    if (driveTodayButton) {
      state.drive.date = todayKST();
      state.drive.result = null;
      state.drive.message = '';
      await render();
      const panel = container.querySelector('[data-drive-panel]');
      if (panel) panel.scrollIntoView({ block: 'start', behavior: 'smooth' });
      return;
    }

    const driveSettingsLink = event.target.closest('[data-drive-settings-link]');
    if (driveSettingsLink) {
      await openDriveSettings();
      return;
    }

    const openSiteTools = event.target.closest('[data-open-site-tools]');
    if (openSiteTools) {
      state.adminGroup = 'tools';
      state.openDetails = openSiteTools.dataset.openSiteTools;
      await render();
      const card = container.querySelector(`[data-site-card="${state.openDetails}"]`);
      if (card) card.scrollIntoView({ block: 'start', behavior: 'smooth' });
      return;
    }

    // v2.18.5 — 업장 정보 통합 수정 창 (대표 전용). 저장하면 이 화면을 다시 그립니다.
    const editSite = event.target.closest('[data-open-site-editor]');
    if (editSite) {
      if (!isCeoNow()) {
        toast('업장 정보 수정은 대표(최고관리자)만 할 수 있습니다.', { tone: 'error' });
        return;
      }
      await openSiteEditor(editSite.dataset.openSiteEditor, { onSaved: () => render() });
      return;
    }

    // v2.25.0 (#5560) — [🔑 고객사 초대 · 코드 발급] 바로가기 → 코드·용품·설정의 1회용 코드 칸으로
    const openInvite = event.target.closest('[data-open-invite-codes]');
    if (openInvite) {
      if (!isCeoNow()) {
        toast('고객사 초대 · 1회용 코드 발급은 대표(최고관리자)만 할 수 있습니다.', { tone: 'error' });
        return;
      }
      const siteId = openInvite.dataset.openInviteCodes || '';
      state.adminGroup = 'tools';
      if (siteId) state.codeOpen = { ...(state.codeOpen || {}), [siteId]: true };
      await render();
      const fold = siteId
        ? container.querySelector(`[data-code-fold="${siteId}"]`)
        : container.querySelector('[data-code-folds]');
      if (fold) {
        if (fold.tagName === 'DETAILS') fold.open = true;
        fold.scrollIntoView({ block: 'start', behavior: 'smooth' });
      }
      toast('1회용 청소코드 · 고객사 초대 칸을 열었습니다. 업장을 펼쳐 [코드 발급]을 누르세요.', { duration: 5000 });
      return;
    }

    const quickRemove = event.target.closest('[data-quick-remove]');
    if (quickRemove) {
      if (!isCeoNow()) {
        toast('제거는 대표(최고관리자)만 할 수 있습니다.', { tone: 'error' });
        return;
      }
      const kind = quickRemove.dataset.quickRemove === 'staff' ? 'staff' : 'site';
      state.adminRemovePicker = state.adminRemovePicker === kind ? '' : kind;
      await render();
      const box = container.querySelector('[data-admin-remove-picker]');
      if (box) box.scrollIntoView({ block: 'start', behavior: 'smooth' });
      return;
    }

    const quickRemoveClose = event.target.closest('[data-quick-remove-close]');
    if (quickRemoveClose) {
      state.adminRemovePicker = '';
      await render();
      return;
    }

    const quickAdd = event.target.closest('[data-quick-add]');
    if (quickAdd) {
      const kind = quickAdd.dataset.quickAdd;
      if (kind === 'site') {
        state.adminGroup = 'sites';
        state.newSiteOpen = true;
        await render();
        const box = container.querySelector('details.new-site');
        if (box) {
          box.open = true;
          box.scrollIntoView({ block: 'start', behavior: 'smooth' });
        }
        const nameInput = $('#ns-name', container);
        if (nameInput) nameInput.focus({ preventScroll: true });
      } else if (kind === 'staff') {
        state.adminGroup = 'staff';
        state.staffAccount.open = true;
        state.staffAccount.editId = '';
        await render();
        const box = container.querySelector('[data-staff-account-box]');
        if (box) {
          box.open = true;
          box.scrollIntoView({ block: 'start', behavior: 'smooth' });
        }
        const first = $('[data-staff-account-form] input', container);
        if (first) first.focus({ preventScroll: true });
      }
      return;
    }

    const groupTab = event.target.closest('[data-admin-group-tab]');
    if (groupTab) {
      // v2.18.4 — 관리자 서브탭을 옮기면 기록을 한 칸 쌓습니다(뒤로가기로 직전 탭).
      pushRoute({ tab: 'admin', group: groupTab.dataset.adminGroupTab });
      // v2.29.0 — 기기 잠금은 서버의 대기 기기 목록을 다시 읽어 그리고 보여 줍니다.
      if (SITE_MODE === 'admin' && groupTab.dataset.adminGroupTab === 'devices') {
        state.adminGroup = 'devices';
        await render();
        setAdminGroup('devices', { scroll: true });
        return;
      }
      setAdminGroup(groupTab.dataset.adminGroupTab, { scroll: true });
      return;
    }

    /* ---------------- v2.28.0 — 계약 리스트 필터 · 정렬 / 직원관리 장비 ---------------- */
    const ledgerStatus = event.target.closest('[data-ledger-status]');
    if (ledgerStatus) {
      state.ledger.status = ledgerStatus.dataset.ledgerStatus || 'all';
      const table = container.querySelector('[data-ledger-table]');
      if (table) table.dataset.viewStatus = state.ledger.status;
      container.querySelectorAll('[data-ledger-status]').forEach((button) => {
        button.setAttribute('aria-pressed', String(button.dataset.ledgerStatus === state.ledger.status));
      });
      applyLedgerView(container);
      return;
    }

    const ledgerVat = event.target.closest('[data-ledger-vat]');
    if (ledgerVat) {
      state.ledger.vat = ledgerVat.dataset.ledgerVat || 'all';
      const table = container.querySelector('[data-ledger-table]');
      if (table) table.dataset.viewVat = state.ledger.vat;
      container.querySelectorAll('[data-ledger-vat]').forEach((button) => {
        button.setAttribute('aria-pressed', String(button.dataset.ledgerVat === state.ledger.vat));
      });
      applyLedgerView(container);
      return;
    }

    const ledgerSort = event.target.closest('[data-ledger-sort-key]');
    if (ledgerSort) {
      const key = ledgerSort.dataset.ledgerSortKey || 'name';
      const table = container.querySelector('[data-ledger-table]');
      const same = state.ledger.sort === key;
      state.ledger.dir = same && state.ledger.dir === 'asc' ? 'desc' : 'asc';
      state.ledger.sort = key;
      if (table) {
        table.dataset.viewSort = state.ledger.sort;
        table.dataset.viewDir = state.ledger.dir;
      }
      applyLedgerView(container);
      return;
    }

    const addEquipment = event.target.closest('[data-add-equipment]');
    if (addEquipment) {
      const form = addEquipment.closest('form');
      const list = form ? form.querySelector('[data-equipment-list]') : null;
      if (list) {
        list.insertAdjacentHTML('beforeend', equipmentRowHtml());
        const rows = list.querySelectorAll('[data-equipment-row]');
        const last = rows[rows.length - 1];
        const input = last ? last.querySelector('[data-equipment-name]') : null;
        if (input) input.focus({ preventScroll: true });
      }
      return;
    }

    const removeEquipment = event.target.closest('[data-remove-equipment]');
    if (removeEquipment) {
      const row = removeEquipment.closest('[data-equipment-row]');
      const list = row ? row.parentElement : null;
      if (row) row.remove();
      // 모두 지워도 빈 줄 하나는 남겨 둡니다(다시 적기 쉽게).
      if (list && !list.querySelector('[data-equipment-row]')) list.insertAdjacentHTML('beforeend', equipmentRowHtml());
      return;
    }

    const dashGo = event.target.closest('[data-dash-go]');
    if (dashGo) {
      const target = DASH_TARGETS[dashGo.dataset.dashGo];
      if (target) {
        const needsRender = !!state.folded[target.fold];
        if (needsRender) delete state.folded[target.fold];
        setAdminGroup(target.group || 'summary');
        if (needsRender) await render();
        const panel = $(target.attr, container);
        if (panel) panel.scrollIntoView({ block: 'start', behavior: 'smooth' });
      }
      return;
    }

    const foldToggle = event.target.closest('[data-fold-toggle]');
    if (foldToggle) {
      const key = foldToggle.dataset.foldToggle;
      state.folded[key] = !state.folded[key];
      await render();
      const toggle = container.querySelector(`[data-fold-toggle="${key}"]`);
      if (toggle) toggle.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }

    const evalMonthButton = event.target.closest('[data-eval-month]');
    if (evalMonthButton) {
      state.evaluation.month = shiftBillingMonth(
        state.evaluation.month || billingMonthKey(''),
        evalMonthButton.dataset.evalMonth === 'prev' ? -1 : 1,
      );
      state.evaluation.open = '';
      state.evaluation.draft = null;
      state.evaluation.memo = '';
      await render();
      const panel = $('[data-evaluation-panel]', container);
      if (panel) panel.scrollIntoView({ block: 'start', behavior: 'smooth' });
      return;
    }

    const evalOpenButton = event.target.closest('[data-eval-open]');
    if (evalOpenButton) {
      const id = evalOpenButton.dataset.evalOpen;
      state.evaluation.open = state.evaluation.open === id ? '' : id;
      state.evaluation.draft = null;
      state.evaluation.memo = '';
      await render();
      const row = container.querySelector(`[data-eval-row="${id}"]`);
      if (row) row.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }

    const evalSuggest = event.target.closest('[data-eval-suggest]');
    if (evalSuggest) {
      try {
        const metrics = await store.staffEvaluationMetrics(
          { staffContractId: evalSuggest.dataset.evalSuggest, month: state.evaluation.month },
          { actor: state.session },
        );
        state.evaluation.draft = metrics.suggestedScores;
        state.evaluation.open = evalSuggest.dataset.evalSuggest;
        await render();
        toast(`현장 지표 참고 점수 ${metrics.suggestedTotal}점으로 채웠습니다. 고친 뒤 저장하세요.`, { duration: 8000 });
      } catch (error) {
        toast(error.message || '참고 점수를 만들지 못했습니다.', { tone: 'error' });
      }
      return;
    }

    const complaintFilter = event.target.closest('[data-complaint-filter]');
    if (complaintFilter) {
      state.complaints.filter = complaintFilter.dataset.complaintFilter || '';
      state.complaints.open = '';
      await render();
      return;
    }

    const complaintOpenButton = event.target.closest('[data-complaint-open]');
    if (complaintOpenButton) {
      const id = complaintOpenButton.dataset.complaintOpen;
      state.complaints.open = state.complaints.open === id ? '' : id;
      await render();
      return;
    }

    const complaintHandleButton = event.target.closest('[data-complaint-handle]');
    if (complaintHandleButton) {
      await setComplaintStatus(complaintHandleButton, 'handling');
      return;
    }

    const complaintReplyCheck = event.target.closest('[data-complaint-reply-check]');
    if (complaintReplyCheck) {
      await setComplaintChecking(complaintReplyCheck);
      return;
    }

    const complaintSaveButton = event.target.closest('[data-complaint-save]');
    if (complaintSaveButton) {
      await saveComplaintRequest(complaintSaveButton);
      return;
    }

    const complaintResolveButton = event.target.closest('[data-complaint-resolve]');
    if (complaintResolveButton) {
      await resolveComplaint(complaintResolveButton);
      return;
    }

    const complaintPhotoButton = event.target.closest('[data-complaint-photo]');
    if (complaintPhotoButton) {
      await openComplaintPhoto(
        complaintPhotoButton.dataset.complaintPhoto,
        complaintPhotoButton.dataset.complaintSite,
        complaintPhotoButton.dataset.complaintPhotoIndex,
      );
      return;
    }

    /* ---------------- 9단계 — 청구 · 입금 · 미수금 · 도급 정산 ---------------- */
    const billMonth = event.target.closest('[data-billing-month]');
    if (billMonth) {
      state.billing.month = shiftBillingMonth(
        state.billing.month || billingMonthKey(''),
        billMonth.dataset.billingMonth === 'prev' ? -1 : 1,
      );
      state.billing.open = '';
      await render();
      const panel = $('[data-billing-panel]', container);
      if (panel) panel.scrollIntoView({ block: 'start', behavior: 'smooth' });
      return;
    }

    const billFilter = event.target.closest('[data-billing-filter]');
    if (billFilter) {
      state.billing.filter = billFilter.dataset.billingFilter || '';
      state.billing.open = '';
      await render();
      return;
    }

    const billOpen = event.target.closest('[data-billing-open]');
    if (billOpen) {
      state.billing.open = state.billing.open === billOpen.dataset.billingOpen ? '' : billOpen.dataset.billingOpen;
      await render();
      return;
    }

    const billGenerateInvoices = event.target.closest('[data-billing-generate-invoices]');
    if (billGenerateInvoices) {
      await generateInvoicesForMonth(billGenerateInvoices);
      return;
    }

    const billGeneratePayouts = event.target.closest('[data-billing-generate-payouts]');
    if (billGeneratePayouts) {
      await generatePayoutsForMonth(billGeneratePayouts);
      return;
    }

    /* -------- v2.39.0 — 일할 정산: 펼치기 · 수동 삭제·수정 -------- */
    const settleOpen = event.target.closest('[data-settle-open]');
    if (settleOpen) {
      const siteId = settleOpen.dataset.settleOpen;
      state.settlement.open = state.settlement.open === siteId ? '' : siteId;
      state.settlement.editing = '';
      state.settlement.date = '';
      state.settlement.leaderId = '';
      state.settlement.note = '';
      state.settlement.kind = 'regular';
      await render();
      return;
    }
    const settleAdd = event.target.closest('[data-settle-add]');
    if (settleAdd) {
      await addSettlementManual(settleAdd);
      return;
    }
    const settleRemove = event.target.closest('[data-settle-remove]');
    if (settleRemove) {
      await removeSettlementManual(settleRemove);
      return;
    }
    const settleEdit = event.target.closest('[data-settle-edit]');
    if (settleEdit) {
      await startSettlementEdit(settleEdit);
      return;
    }
    const settleCancelEdit = event.target.closest('[data-settle-cancel-edit]');
    if (settleCancelEdit) {
      state.settlement.editing = '';
      state.settlement.date = '';
      state.settlement.leaderId = '';
      state.settlement.note = '';
      state.settlement.kind = 'regular';
      await render();
      return;
    }

    const billTax = event.target.closest('[data-billing-tax]');
    if (billTax) {
      await toggleInvoiceTax(billTax.closest('[data-invoice-card]'), billTax);
      return;
    }

    const billBilled = event.target.closest('[data-billing-billed]');
    if (billBilled) {
      await markInvoiceBilledFromCard(billBilled);
      return;
    }

    const billPaid = event.target.closest('[data-billing-paid]');
    if (billPaid) {
      await markInvoicePaidFromCard(billPaid);
      return;
    }

    const billSave = event.target.closest('[data-billing-save]');
    if (billSave) {
      await saveInvoiceFromCard(billSave);
      return;
    }

    const billCancel = event.target.closest('[data-billing-cancel]');
    if (billCancel) {
      await cancelInvoiceFromCard(billCancel);
      return;
    }

    const billExtraCreate = event.target.closest('[data-billing-extra-create]');
    if (billExtraCreate) {
      await createExtraInvoiceFromForm(billExtraCreate);
      return;
    }

    const payoutPaid = event.target.closest('[data-payout-paid]');
    if (payoutPaid) {
      await markPayoutPaidFromCard(payoutPaid);
      return;
    }

    /* ---------------- 청소장비 · 봉투 영수증 (대표) ---------------- */
    const blankSubcontract = event.target.closest('[data-blank-subcontract]');
    if (blankSubcontract) {
      openBlankSubcontractSheet();
      return;
    }

    const issueFromRequest = event.target.closest('[data-supply-issue]');
    if (issueFromRequest) {
      const order = await store.getSupplyOrder(issueFromRequest.dataset.supplyIssue);
      if (!order) return;
      state.supply = {
        ...state.supply,
        open: true,
        requestId: order.id,
        toAccountId: order.toAccountId || '',
        toName: order.toName || order.requesterName || '',
        date: toISODate(),
        note: order.note || '',
        quantities: Object.fromEntries((order.items || []).map((line) => [line.catalogId, line.qty])),
      };
      await render();
      const panel = $('[data-supply-issue-panel]', container);
      if (panel) {
        panel.open = true;
        panel.scrollIntoView({ block: 'start', behavior: 'smooth' });
      }
      return;
    }

    const viewReceipt = event.target.closest('[data-supply-view]');
    if (viewReceipt) {
      await openSupplyReceipt(viewReceipt.dataset.supplyView);
      return;
    }

    const savePrice = event.target.closest('[data-supply-price-save]');
    if (savePrice) {
      const id = savePrice.dataset.supplyPriceSave;
      const input = $(`[data-supply-price-input="${id}"]`, container);
      const item = await saveSupplyPrice(state.session, id, input ? input.value : 0);
      if (item) await render();
      return;
    }

    const removeItem = event.target.closest('[data-supply-remove]');
    if (removeItem) {
      const item = await store.getSupplyItem(removeItem.dataset.supplyRemove);
      if (!item) return;
      if (await removeSupplyItem(state.session, item)) await render();
      return;
    }

    const openStaffRoom = event.target.closest('[data-open-staff-room]');
    if (openStaffRoom) {
      state.staffDetail = openStaffRoom.dataset.openStaffRoom;
      await render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const closeStaffRoom = event.target.closest('[data-close-staff-room]');
    if (closeStaffRoom) {
      state.staffDetail = '';
      await render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const openQuote = event.target.closest('[data-open-quote]');
    if (openQuote) {
      await openQuoteSheet(openQuote.dataset.openQuote, { role: 'admin', onChanged: render });
      return;
    }

    const sendQuote = event.target.closest('[data-send-quote]');
    if (sendQuote) {
      try {
        const quote = await store.sendQuote(sendQuote.dataset.sendQuote);
        await render();
        toast(`${quote.clientCompany} 견적서를 발송했습니다.`);
      } catch (error) {
        toast(error.message || '견적서를 발송하지 못했습니다.', { tone: 'error' });
      }
      return;
    }

    const contractFromQuote = event.target.closest('[data-contract-from-quote]');
    if (contractFromQuote) {
      try {
        const agreement = await store.createAgreementFromQuote(contractFromQuote.dataset.contractFromQuote);
        await render();
        await openAgreementSheet(agreement.id, { role: 'admin', onChanged: render });
      } catch (error) {
        toast(error.message || '계약서를 만들지 못했습니다.', { tone: 'error' });
      }
      return;
    }

    const openAgreement = event.target.closest('[data-open-agreement]');
    if (openAgreement) {
      await openAgreementSheet(openAgreement.dataset.openAgreement, { role: 'admin', onChanged: render });
      return;
    }

    const copyQuoteInvite = event.target.closest('[data-copy-quote-invite]');
    if (copyQuoteInvite) {
      const quote = await store.getQuote(copyQuoteInvite.dataset.copyQuoteInvite);
      if (quote) {
        const sent = await ensureQuoteSent(quote);
        const ok = await copyText(quoteInviteMessage(sent));
        toast(ok ? `${sent.clientCompany} 초대 문구를 복사했습니다.` : '복사가 차단되었습니다.', { tone: ok ? 'default' : 'error' });
        if (sent !== quote) await render();
      }
      return;
    }

    // 초대 링크만 복사 — 링크를 받은 사람이 열면 코드가 입력된 입장 화면이 뜨는습니다.
    const copyQuoteLink = event.target.closest('[data-copy-quote-link]');
    if (copyQuoteLink) {
      const quote = await store.getQuote(copyQuoteLink.dataset.copyQuoteLink);
      if (quote) {
        const sent = await ensureQuoteSent(quote);
        const ok = await copyText(inviteUrl(sent.inviteCode));
        toast(ok ? `초대 링크를 복사했습니다 · ${inviteUrl(sent.inviteCode)}` : inviteUrl(sent.inviteCode), {
          tone: ok ? 'default' : 'error',
          duration: 7000,
        });
        if (sent !== quote) await render();
      }
      return;
    }

    const regenQuoteInvite = event.target.closest('[data-regen-quote-invite]');
    if (regenQuoteInvite) {
      const ok = await confirmDialog({
        title: '초대코드를 재발급할까요?',
        message: '이전 초대코드는 즉시 사용할 수 없게 됩니다. 새 문구를 고객에게 다시 보내 주세요.',
        confirmLabel: '재발급',
      });
      if (!ok) return;
      try {
        const quote = await store.regenerateQuoteInvite(regenQuoteInvite.dataset.regenQuoteInvite);
        await render();
        toast(`새 초대코드 ${quote.inviteCode}`, {
          actionLabel: '초대 문구 복사',
          onAction: () => copyText(quoteInviteMessage(quote)),
          duration: 8000,
        });
      } catch (error) {
        toast(error.message || '초대코드를 재발급하지 못했습니다.', { tone: 'error' });
      }
      return;
    }

    const openStaff = event.target.closest('[data-open-staff]');
    if (openStaff) {
      await openStaffContractSheet(openStaff.dataset.openStaff, { role: 'admin', onChanged: render });
      return;
    }

    const sendStaff = event.target.closest('[data-send-staff]');
    if (sendStaff) {
      try {
        const contract = await store.sendStaffContract(sendStaff.dataset.sendStaff);
        await render();
        toast(`${contract.name}님에게 계약서를 보냈습니다.`);
      } catch (error) {
        toast(error.message || '계약서를 보내지 못했습니다.', { tone: 'error' });
      }
      return;
    }

    const copyStaffInvite = event.target.closest('[data-copy-staff-invite]');
    if (copyStaffInvite) {
      const found = await store.getStaffContract(copyStaffInvite.dataset.copyStaffInvite);
      if (found) {
        const contract = await ensureStaffSent(found);
        const ok = await copyText(staffInviteMessage(contract));
        toast(ok ? `${contract.name}님 직원 초대 문구를 복사했습니다.` : '복사가 차단되었습니다.', { tone: ok ? 'default' : 'error' });
        if (contract !== found) await render();
      }
      return;
    }

    // 직원 · 도급처 계약서 초대 링크만 복사.
    const copyStaffLink = event.target.closest('[data-copy-staff-link]');
    if (copyStaffLink) {
      const found = await store.getStaffContract(copyStaffLink.dataset.copyStaffLink);
      if (found) {
        const contract = await ensureStaffSent(found);
        const ok = await copyText(inviteUrl(contract.inviteCode));
        toast(ok ? `초대 링크를 복사했습니다 · ${inviteUrl(contract.inviteCode)}` : inviteUrl(contract.inviteCode), {
          tone: ok ? 'default' : 'error',
          duration: 7000,
        });
        if (contract !== found) await render();
      }
      return;
    }

    const regenStaffInvite = event.target.closest('[data-regen-staff-invite]');
    if (regenStaffInvite) {
      const ok = await confirmDialog({
        title: '직원 초대코드를 재발급할까요?',
        message: '이전 코드는 즉시 사용할 수 없게 됩니다.',
        confirmLabel: '재발급',
      });
      if (!ok) return;
      try {
        const contract = await store.regenerateStaffInvite(regenStaffInvite.dataset.regenStaffInvite, { actor: state.session });
        await render();
        toast(`새 직원 초대코드 ${contract.inviteCode}`, {
          actionLabel: '초대 문구 복사',
          onAction: () => copyText(staffInviteMessage(contract)),
          duration: 8000,
        });
      } catch (error) {
        toast(error.message || '초대코드를 재발급하지 못했습니다.', { tone: 'error' });
      }
      return;
    }

    const fill = event.target.closest('[data-fill-admin]');
    if (fill) {
      const [phone, password, code] = fill.dataset.fillAdmin.split('|');
      const phoneInput = $('#a-phone', container);
      const passwordInput = $('#a-password', container);
      const codeInput = $('#a-code', container);
      if (phoneInput) phoneInput.value = phone;
      if (passwordInput) passwordInput.value = password;
      if (codeInput) codeInput.value = code || '';
      return;
    }

    const copy = event.target.closest('[data-copy-code]');
    if (copy) {
      const ok = await copyText(copy.dataset.copyCode);
      toast(ok ? `${copy.dataset.copyCode} 코드를 복사했습니다.` : '복사가 차단되었습니다. 코드를 길게 눌러 복사해 주세요.');
      return;
    }

    // 정기청소 현장 1회용 코드(C-…) 초대 링크 · 문구.
    const copyCodeLink = event.target.closest('[data-copy-code-link]');
    if (copyCodeLink) {
      const [code, siteName] = String(copyCodeLink.dataset.copyCodeLink).split('|');
      const ok = await copyText(roomCodeInviteMessage(siteName, code));
      toast(ok ? `초대 문구를 복사했습니다 · ${inviteUrl(code)}` : '복사가 차단되었습니다.', {
        tone: ok ? 'default' : 'error',
        duration: 7000,
      });
      return;
    }

    const issue = event.target.closest('[data-issue-site]');
    if (issue) {
      if (state.busy) return;
      state.busy = true;
      setBusy(issue, true, '발급 중…');
      try {
        const record = await store.issueRoomCode(issue.dataset.issueSite, '', { actor: state.session });
        await render();
        toast(`새 1회용 코드 ${record.code}를 발급했습니다.`, {
          actionLabel: '복사',
          onAction: () => copyText(record.code),
          duration: 8000,
        });
      } catch (error) {
        toast(error.message || '코드를 발급하지 못했습니다.', { tone: 'error' });
      } finally {
        state.busy = false;
      }
      return;
    }

    const regen = event.target.closest('[data-regen-leader]');
    if (regen) {
      const ok = await confirmDialog({
        title: '팀장 고유코드를 재발급할까요?',
        message: '기존 코드는 즉시 사용할 수 없게 됩니다. 새 코드를 팀장에게 전달해 주세요.',
        confirmLabel: '재발급',
      });
      if (!ok) return;
      try {
        const account = await store.regenerateLeaderCode(regen.dataset.regenLeader, { actor: state.session });
        await render();
        toast(`${account.name} 팀장 새 코드 ${account.leaderCode}`, {
          actionLabel: '복사',
          onAction: () => copyText(account.leaderCode),
          duration: 8000,
        });
      } catch (error) {
        toast(error.message || '코드를 재발급하지 못했습니다.', { tone: 'error' });
      }
      return;
    }

    const removeAccountButton = event.target.closest('[data-remove-account]');
    if (removeAccountButton) {
      await removeStaffAccount(removeAccountButton.dataset.removeAccount, removeAccountButton);
      return;
    }

    const removeSiteButton = event.target.closest('[data-remove-site]');
    if (removeSiteButton) {
      await removeSiteCard(removeSiteButton.dataset.removeSite, removeSiteButton);
      return;
    }

    const toggle = event.target.closest('[data-toggle-account]');
    if (toggle) {
      const account = await store.getAccount(toggle.dataset.toggleAccount);
      if (!account) return;
      const nextActive = account.active === false;
      await store.updateAccount(account.id, { active: nextActive });
      await render();
      toast(`${account.name} ${account.title || '팀장'} 계정을 ${nextActive ? '다시 사용' : '중지'}했습니다.`);
      return;
    }

    const action = event.target.closest('[data-action]')?.dataset.action;
    if (!action) return;

    if (action === 'logout') {
      await logout();
      await render();
      toast('로그아웃했습니다.');
      return;
    }
    if (action === 'reset-demo') {
      const ok = await confirmDialog({
        title: '데모 데이터를 초기화할까요?',
        message: '이 기기의 모든 계정·현장·보고·코드가 샘플 상태로 돌아갑니다.',
        confirmLabel: '초기화',
        tone: 'danger',
      });
      if (!ok) return;
      await store.resetDemo();
      await logout();
      await render();
      toast('데모 데이터를 초기화했습니다.');
    }
  }

  function mount() {
    if (mounted) return;
    container.addEventListener('submit', onSubmit);
    container.addEventListener('click', onClick);
    container.addEventListener('change', onChange);
    container.addEventListener('input', onInput);
    // v2.26.0 — 로그인·연결 상태가 바뀌면 상단 동기화 안내 배너도 바로 따라갑니다.
    if (store.remote && typeof store.remote.onStatus === 'function') {
      store.remote.onStatus(() => paintSyncNotice());
    }
    // 단가 관리 상자를 열어 둔 채로 저장해도 그대로 열려 있게 합니다.
    container.addEventListener(
      'toggle',
      (event) => {
        if (event.target.matches && event.target.matches('[data-supply-catalog]')) {
          state.supply.catalogOpen = !!event.target.open;
        }
        // v2.22.0 — 1회용 청소코드를 업장별로 펼친 상태를 기억합니다.
        if (event.target.matches && event.target.matches('[data-code-fold]')) {
          state.codeOpen = state.codeOpen || {};
          state.codeOpen[event.target.dataset.codeFold] = !!event.target.open;
        }
        // v2.28.0 — 직원관리에서 펼쳐 둔 사람을 기억합니다(저장 뒤 다시 그려도 열려 있게).
        if (event.target.matches && event.target.matches('[data-staff-file]')) {
          const id = event.target.dataset.staffFile || '';
          if (event.target.open) state.staffProfileOpen = id;
          else if (state.staffProfileOpen === id) state.staffProfileOpen = '';
        }
      },
      true,
    );
    mounted = true;
  }

  /* ---------------- v2.18.4 — 뒤로가기 기록 ---------------- */

  function route() {
    return { group: state.adminGroup || 'summary' };
  }

  async function restore(saved = {}) {
    if (saved.group) state.adminGroup = saved.group;
    await render();
  }

  return { render, route, restore };
}
