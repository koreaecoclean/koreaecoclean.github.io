/**
 * js/drive-auto.js — 구글 드라이브 자동 백업 (v2.22.0)
 *
 *  직원이 현장 사진을 등록하거나 보고를 올리면, **화면을 막지 않고 뒤에서** 사진을
 *  구글 드라이브(chaejb86@gmail.com)로 올립니다.
 *
 *  · 보고 저장은 언제나 먼저 끝납니다 — 드라이브 업로드가 실패해도 보고는 그대로 남습니다.
 *  · 실패한 사진은 이 기기에 쌓아 두었다가(최대 3번) 앱을 다시 열 때 · 다음 업로드 때 다시 보냅니다.
 *  · 같은 사진(같은 파일명 · 같은 사진 자리 · 같은 촬영/등록 시각)은 두 번 올리지 않고,
 *    같은 이름의 다른 사진이면 드라이브의 기존 파일을 **덮어씁니다(onExists: 'overwrite')**.
 *
 *  설정을 읽는 곳
 *   · meta 'driveAutoBackup' — 모든 역할이 읽습니다(직원 기기에서도 자동 백업을 돌려야 하므로).
 *     값: { enabled, url, overwrite, updatedAt, updatedBy }
 *   · 대표 계정 행의 driveBackup — 대표 설정 화면의 원본(대표만 읽습니다).
 */

import {
  DRIVE_PHOTO_GROUPS,
  drivePathOf,
  isAppsScriptUrl,
  photoFileName,
  photoSourceUrl,
  resultText,
  siteCodeOf,
  siteFolderName,
  uploadDailyPhotos,
} from './drive-backup.js';
import { store } from './store.js';

export const AUTO_SETTING_KEY = 'driveAutoBackup';
export const AUTO_QUEUE_KEY = 'kec.driveAutoQueue';
export const AUTO_LOG_KEY = 'kec.driveAutoLog';
export const AUTO_DONE_KEY = 'kec.driveAutoDone';
/** 한 번 실패한 사진을 다시 보내는 최대 횟수. */
export const AUTO_MAX_TRIES = 3;
/** 이 기기에 남기는 최근 결과 수. */
const AUTO_LOG_LIMIT = 20;
/** 같은 사진으로 보는 기준값을 남겨 두는 수. */
const AUTO_DONE_LIMIT = 800;

function storage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch (error) {
    /* 사생활 보호 모드 등 — 기억하지 않고 그때그때 보냅니다 */
  }
  return null;
}

function readJson(key, fallback) {
  const box = storage();
  if (!box) return fallback;
  try {
    const raw = box.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed === null || parsed === undefined ? fallback : parsed;
  } catch (error) {
    return fallback;
  }
}

function writeJson(key, value) {
  const box = storage();
  if (!box) return;
  try {
    box.setItem(key, JSON.stringify(value));
  } catch (error) {
    /* 저장 공간이 꽉 차도 업로드 자체는 계속합니다 */
  }
}

/* ---------------- 설정 ---------------- */

/**
 * 자동 백업 설정 — meta 값을 우선하고, 없으면 기기 사본을 씁니다.
 * @returns {Promise<{enabled:boolean,url:string,overwrite:boolean,source:string}>}
 */
export async function loadAutoBackupConfig() {
  let saved = null;
  try {
    saved = await store.getSetting(AUTO_SETTING_KEY, null);
  } catch (error) {
    saved = null;
  }
  const local = readJson(AUTO_SETTING_KEY, null);
  const value = saved && typeof saved === 'object' ? saved : local && typeof local === 'object' ? local : null;
  const url = String((value && value.url) || '').trim();
  const enabled = value ? value.enabled !== false : false;
  return {
    enabled: !!value && enabled && isAppsScriptUrl(url),
    url,
    overwrite: !value || value.overwrite !== false,
    source: saved ? 'meta' : local ? 'local' : '',
  };
}

/** 이 기기에 설정 사본을 남깁니다(서버에 못 올렸을 때 다음 실행에서 씁니다). */
export function cacheAutoBackupConfig(value) {
  writeJson(AUTO_SETTING_KEY, value || {});
}

/* ---------------- 같은 사진 가리기 ---------------- */

/**
 * 사진 한 장의 지문 — 파일명 · 사진 자리(asset 키) · 촬영/등록 시각 · 크기.
 * 값이 같으면 같은 사진으로 보고 다시 올리지 않습니다.
 */
export function photoFingerprint(item) {
  const ref = (item && item.ref) || {};
  const meta = ref.original || {};
  const parts = [
    String((item && item.fileName) || ''),
    String(ref.asset || ref.id || ref.originalAsset || ''),
    String(meta.size || ref.size || ''),
    String((item && (item.takenAt || item.date)) || ''),
  ];
  return parts.join('|');
}

function readDone() {
  const value = readJson(AUTO_DONE_KEY, {});
  return value && typeof value === 'object' ? value : {};
}

function markDone(fingerprints) {
  const done = readDone();
  const at = new Date().toISOString();
  for (const key of fingerprints) if (key) done[key] = at;
  const keys = Object.keys(done);
  if (keys.length > AUTO_DONE_LIMIT) {
    keys
      .sort((a, b) => String(done[a]).localeCompare(String(done[b])))
      .slice(0, keys.length - AUTO_DONE_LIMIT)
      .forEach((key) => delete done[key]);
  }
  writeJson(AUTO_DONE_KEY, done);
}

/** 이미 올린 사진인지 — 대표 화면에 `이미 백업됨 N장` 으로도 보여 줍니다. */
export function isPhotoBackedUp(item) {
  const done = readDone();
  return !!done[photoFingerprint(item)];
}

/** 올릴 것만 고르기 — 이미 올린 사진은 뺍니다. */
export function freshItems(items = []) {
  const list = Array.isArray(items) ? items : [];
  return list.filter((item) => item && item.fileName && !isPhotoBackedUp(item));
}

/* ---------------- 결과 기록 ---------------- */

/** 이미 백업한 사진 수(이 기기 기준) — 자동 백업 카드에 보여 줍니다. */
export function backedUpPhotoCount() {
  return Object.keys(readDone()).length;
}

/** 최근 자동 백업 결과 목록(이 기기). */
export function autoBackupLog() {
  const list = readJson(AUTO_LOG_KEY, []);
  return Array.isArray(list) ? list : [];
}

function pushLog(entry) {
  const log = autoBackupLog();
  log.unshift(entry);
  writeJson(AUTO_LOG_KEY, log.slice(0, AUTO_LOG_LIMIT));
}

/** 대기 · 실패 장수와 마지막 결과 — 화면 한 줄 표시용. */
export function autoBackupStatus() {
  const queue = readJson(AUTO_QUEUE_KEY, []);
  const list = Array.isArray(queue) ? queue : [];
  const log = autoBackupLog();
  return {
    pending: list.length,
    failed: list.filter((row) => Number(row.tries || 0) >= AUTO_MAX_TRIES).length,
    last: log[0] || null,
    nextAt: list.length ? String(list[0].nextAt || '') : '',
  };
}

/** 화면 한 줄 — `자동 백업 · 마지막 12-01 15:20 · 성공 3장 · 대기 0장`. */
export function autoBackupLine() {
  const status = autoBackupStatus();
  const last = status.last;
  if (!last) {
    return status.pending ? `자동 백업 대기 ${status.pending}장` : '자동 백업 기록 없음';
  }
  const when = String(last.at || '').replace('T', ' ').slice(5, 16);
  const parts = [`자동 백업 ${when}`, resultText(last)];
  if (status.pending) parts.push(`대기 ${status.pending}장`);
  return parts.join(' · ');
}

/* ---------------- 대기 줄 ---------------- */

function readQueue() {
  const list = readJson(AUTO_QUEUE_KEY, []);
  return Array.isArray(list) ? list : [];
}

function writeQueue(list) {
  writeJson(AUTO_QUEUE_KEY, Array.isArray(list) ? list.slice(0, 60) : []);
}

/**
 * 사진 한 장을 대기 줄에 넣습니다.
 * base64(data URL)는 기기에 남기지 않습니다 — 그때 바로 보내고 실패하면 기록만 남깁니다.
 */
function enqueue(item, info = {}) {
  if (!item || !item.fileName) return;
  const stored = {
    id: `${item.siteId || ''}:${item.reportId || ''}:${item.fileName}`,
    siteId: item.siteId || '',
    siteName: item.siteName || '',
    siteCode: item.siteCode || '',
    reportId: item.reportId || '',
    reportNo: item.reportNo || '',
    group: item.group || '',
    groupLabel: item.groupLabel || '',
    date: item.date || '',
    fileName: item.fileName,
    tries: 0,
    addedAt: new Date().toISOString(),
    nextAt: new Date().toISOString(),
    kind: info.kind || 'auto',
    by: info.by || '',
    lastError: '',
  };
  const queue = readQueue().filter((row) => row.id !== stored.id);
  queue.push(stored);
  writeQueue(queue);
}

/** 대기 줄 비우기(대표가 화면에서 지울 때). */
export function clearAutoBackupQueue() {
  writeQueue([]);
}

/* ---------------- 실제 업로드 ---------------- */

/**
 * 사진들을 뒤에서 올립니다 — 화면은 기다리지 않습니다(보고 저장은 이미 끝난 뒤).
 *
 * @param {object} input
 *   items: collectTodayPhotos() 결과 · kind: 'report' | 'approve' | 'manual' · actor · reason
 * @returns {Promise<object|null>} 업로드 결과(설정이 없으면 null)
 */
export async function runAutoBackup({ items = [], kind = 'report', actor = null, reason = '' } = {}) {
  const config = await loadAutoBackupConfig();
  const list = Array.isArray(items) ? items : [];
  if (!list.length) return null;
  if (!config.enabled) {
    // 설정이 없으면 아무 것도 하지 않습니다(보고 저장은 이미 끝났습니다).
    return null;
  }

  // 이 기기에서 이미 올린 사진은 빼고, 남은 사진만 대기 줄에 넣습니다.
  const todo = freshItems(list);
  for (const item of todo) enqueue(item, { kind, by: (actor && actor.name) || '' });
  if (!todo.length) {
    pushLog({
      at: new Date().toISOString(),
      total: list.length,
      succeeded: 0,
      skipped: list.length,
      failed: 0,
      bytes: 0,
      kind,
      by: (actor && actor.name) || '',
      message: '이미 백업된 사진입니다.',
    });
    return { total: list.length, succeeded: 0, skipped: list.length, failed: 0, bytes: 0, duplicateOnly: true };
  }

  return uploadTodo(todo, { config, kind, actor, reason });
}

async function uploadTodo(items, { config, kind, actor, reason }) {
  let result = null;
  try {
    result = await uploadDailyPhotos({
      items,
      url: config.url,
      date: items[0].date || undefined,
      onExists: config.overwrite === false ? 'skip' : 'overwrite',
    });
  } catch (error) {
    result = {
      total: items.length,
      succeeded: 0,
      skipped: 0,
      failed: items.length,
      bytes: 0,
      photos: [],
      errors: [{ fileName: '', message: (error && error.message) || '자동 백업에 실패했습니다.' }],
    };
  }

  const okNames = (result.photos || []).filter((row) => row.saved || row.skipped).map((row) => row.fileName);
  markDone(items.filter((item) => okNames.includes(item.fileName)).map(photoFingerprint));
  if (result.succeeded || result.skipped) {
    const doneIds = new Set(items.filter((item) => okNames.includes(item.fileName)).map((item) => `${item.siteId || ''}:${item.reportId || ''}:${item.fileName}`));
    writeQueue(readQueue().filter((row) => !doneIds.has(row.id)));
  }
  // 실패한 사진은 다시 보낼 수 있게 남깁니다.
  const failedNames = items
    .filter((item) => !okNames.includes(item.fileName) && !(result.photos || []).some((row) => row.fileName === item.fileName && row.saved))
    .map((item) => item.fileName);
  for (const row of readQueue()) {
    if (!failedNames.includes(row.fileName)) continue;
    row.tries = Number(row.tries || 0) + 1;
    row.lastError = ((result.errors || [])[0] || {}).message || '업로드하지 못했습니다.';
    const waitMin = Math.min(60, 2 ** row.tries);
    row.nextAt = new Date(Date.now() + waitMin * 60000).toISOString();
  }
  writeQueue(readQueue());

  const entry = {
    at: new Date().toISOString(),
    total: Number(result.total || items.length),
    succeeded: Number(result.succeeded || 0),
    skipped: Number(result.skipped || 0),
    failed: Number(result.failed || 0),
    bytes: Number(result.bytes || 0),
    kind,
    by: (actor && actor.name) || '',
    reason,
    sites: [...new Set(items.map((item) => item.siteName))].join(' · '),
  };
  pushLog(entry);

  // 대표 기기면 설정에도 남겨 관리자 폴더에서 바로 보이게 합니다.
  if (actor && actor.role === 'admin') {
    try {
      await store.recordDriveBackupResult(
        {
          date: items[0].date,
          finishedAt: entry.at,
          total: entry.total,
          succeeded: entry.succeeded,
          skipped: entry.skipped,
          failed: entry.failed,
          bytes: entry.bytes,
          kind: 'manual',
          site: entry.sites,
        },
        { actor },
      );
    } catch (error) {
      /* 기록 실패가 업로드를 되돌리지 않습니다 */
    }
  }
  return entry;
}

/** 실패해 남아 있는 사진을 다시 보냅니다 — 사진 자체가 아니라 「다시 올릴 목록」만 남아 있으므로, */
export async function flushAutoBackupQueue({ force = false } = {}) {
  const config = await loadAutoBackupConfig();
  if (!config.enabled) return null;
  const now = Date.now();
  const queue = readQueue().filter((row) => {
    if (force) return true;
    if (Number(row.tries || 0) >= AUTO_MAX_TRIES) return false;
    const next = Date.parse(row.nextAt || '') || 0;
    return !next || next <= now;
  });
  if (!queue.length) return null;

  // 대기 줄에는 사진 원본이 없습니다 — 그 업장 · 그 보고의 사진을 다시 모아 보냅니다.
  const items = await collectQueuedItems(queue);
  if (!items.length) {
    writeQueue(readQueue().filter((row) => !queue.some((picked) => picked.id === row.id)));
    return null;
  }
  const result = await uploadTodo(items, { config, kind: 'retry', actor: null, reason: '재시도' });
  return result;
}

/** 대기 줄의 업장 · 보고로 지금 사진을 다시 모읍니다. */
async function collectQueuedItems(queue) {
  const { collectTodayPhotos } = await import('./drive-backup.js');
  const wanted = new Set(queue.map((row) => `${row.siteId}|${row.date}`));
  const sites = [];
  const reports = [];
  for (const row of queue) {
    if (!row.siteId) continue;
    try {
      const site = await store.getSite(row.siteId, { raw: true });
      if (site && !sites.some((item) => item.id === site.id)) sites.push(site);
      if (row.reportId) {
        const report = await store.getReport(row.reportId).catch(() => null);
        if (report) reports.push(report);
      }
    } catch (error) {
      /* 지워진 업장 · 보고는 건너뜁니다 */
    }
  }
  const items = [];
  for (const site of sites) {
    const siteReports = reports.filter((report) => report.siteId === site.id);
    for (const date of new Set(queue.filter((row) => row.siteId === site.id).map((row) => row.date))) {
      const rows = collectTodayPhotos({ reports: siteReports, sites: [site], date });
      for (const item of rows) {
        if (wanted.has(`${item.siteId}|${item.date}`) && queue.some((row) => row.fileName === item.fileName)) items.push(item);
      }
    }
  }
  return items;
}

/**
 * 사진 주소가 비어 있는 항목을 채웁니다 — Storage 주소가 없는(예전 · 기기 저장) 사진도
 * 기기에 있는 원본/화면용 사진으로 올릴 수 있게 합니다.
 */
export async function hydrateItems(items = []) {
  const list = Array.isArray(items) ? items : [];
  const out = [];
  for (const item of list) {
    if (!item) continue;
    if (item.url) {
      out.push(item);
      continue;
    }
    let url = '';
    try {
      url = await store.photoFullUrl(item.ref);
    } catch (error) {
      url = '';
    }
    if (!url) continue;
    out.push({ ...item, url, isOriginal: !!((item.ref && item.ref.originalAsset) || ''), });
  }
  return out;
}

/**
 * 보고 한 건의 사진을 업로드 항목으로 만듭니다.
 *  (collectTodayPhotos 는 주소가 이미 있는 사진만 고르므로, Storage 주소가 없는
 *   기기 저장 사진도 담으려고 여기서 직접 만든 뒤 hydrateItems 로 주소를 채웁니다.)
 */
export function reportPhotoItems(report, site, date = '') {
  if (!report) return [];
  const target = String(date || report.date || '').trim();
  const source = site || { id: report.siteId, code: report.siteCode, name: report.siteName };
  const items = [];
  for (const group of DRIVE_PHOTO_GROUPS) {
    if (group.key === 'visit') continue;
    const list = (report.photos && report.photos[group.key]) || [];
    list.forEach((ref, index) => {
      if (!ref) return;
      const fileName = photoFileName({ site: source, date: target, group: group.key, index: index + 1, ref });
      items.push({
        key: `${report.id || report.siteId}:${group.key}:${index + 1}`,
        siteId: report.siteId || source.id,
        siteName: source.name || report.siteName || '',
        siteCode: siteCodeOf(source),
        systemFolder: siteFolderName(source),
        reportId: report.id || '',
        reportNo: report.reportNo || '',
        group: group.key,
        groupLabel: group.label,
        index: index + 1,
        ref,
        url: photoSourceUrl(ref),
        date: target,
        isOriginal: !!photoSourceUrl({ originalAsset: ref.originalAsset }),
        fileName,
        path: drivePathOf({ date: target, site: source, fileName }),
      });
    });
  }
  return items;
}

/** 보고 한 건이 저장된 직후 — 그 보고의 사진만 모아 자동 백업합니다. */
export async function autoBackupReport({ report, site, actor = null, kind = 'report' } = {}) {
  if (!report || !site) return null;
  const { collectTodayPhotos } = await import('./drive-backup.js');
  const items = await hydrateItems(reportPhotoItems(report, site, report.date));
  if (!items.length) return null;
  return runAutoBackup({ items, kind, actor, reason: report.no || report.id || '' });
}
