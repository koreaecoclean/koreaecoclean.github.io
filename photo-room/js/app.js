/**
 * app.js — 코리아 에코크린 사진방
 *
 *  ① 업체명 + 시작  → "업체명 시작" 기록 + 카톡 1탭 공유
 *  ② 업체명 + 종료 + 사진 → "업체명 종료" + 사진 피드 + 카톡 1탭 공유
 *  ③ 오전 8시 기준 익일 일정 미등록 담당자 표시 + 내용 체크(카톡 재촉)
 *  ④ 업체명 오타 감지 → 등록 업체 추천 → 한 번에 교정
 */
import { CATEGORY_LABEL } from './config.js';
import { findExactSite, suggestSites, normalizeName, toChosung } from './korean.js';
import * as store from './store.js';
import { compressAll, kb, downloadBlob } from './photos.js';
import { probeVideo, durLabel, sizeLabel, isVideoFile, MAX_BYTES, MAX_MB } from './videos.js';
import { shareText, shareFiles, shareToast, toast, copyText } from './share.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const WD = ['일', '월', '화', '수', '목', '금', '토'];
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const tomorrow = () => {
  const n = new Date();
  return new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1);
};
const dateLabel = (key) => {
  const [y, m, d] = String(key).split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return `${m}/${d}(${WD[dt.getDay()]})`;
};
const timeLabel = (hhmm) => {
  const [h, m] = String(hhmm || '').split(':').map(Number);
  if (Number.isNaN(h)) return '';
  const ampm = h < 12 ? '오전' : '오후';
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${ampm} ${hh}:${pad(m || 0)}`;
};
const esc = (s) =>
  String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const app = {
  catalog: { version: 1, sites: [], staff: [] },
  me: store.cachedStaffId(),
  filter: 'all',
  photoFilter: 'all',
  photoSite: '',
  photoDate: '',
  photos: [], // { blob, name, size, width, height, previewUrl, source }
  video: null, // 올리기 전 고른 영상 { file, dur, poster, posterUrl, size, name }
  videoBusy: false,
  lastFiles: [], // 방금 만든 기록의 사진 File (공유용)
  uploading: false,
};

/* ------------------------------------------------------------------ */
/* 준비                                                               */
/* ------------------------------------------------------------------ */
async function loadCatalog() {
  try {
    const res = await fetch('./data/catalog.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error('catalog ' + res.status);
    const data = await res.json();
    if (data && Array.isArray(data.sites)) {
      app.catalog = data;
      try {
        localStorage.setItem('pr.catalog', JSON.stringify(data));
      } catch {}
      return;
    }
  } catch {
    /* 아래 캐시로 */
  }
  try {
    const cached = JSON.parse(localStorage.getItem('pr.catalog') || 'null');
    if (cached && Array.isArray(cached.sites)) app.catalog = cached;
  } catch {}
}

const staffById = (id) => app.catalog.staff.find((s) => s.id === id) || null;
const siteById = (id) => app.catalog.sites.find((s) => s.id === id) || null;
const meStaff = () =>
  staffById(app.me) ||
  app.catalog.staff[0] || { id: '', name: '담당자', title: '' };

function buildStaffSelects() {
  const options = app.catalog.staff
    .map((s) => `<option value="${esc(s.id)}">${esc(s.name)}${s.title ? ' ' + esc(s.title) : ''}</option>`)
    .join('');
  for (const id of ['#start-staff', '#end-staff', '#plan-staff', '#video-staff']) {
    const el = $(id);
    if (!el) continue;
    el.innerHTML = options || '<option value="">담당자를 불러오는 중…</option>';
    if (app.me && staffById(app.me)) el.value = app.me;
  }

  const dl = $('#site-names');
  dl.innerHTML = app.catalog.sites
    .map((s) => `<option value="${esc(s.name)}">${esc(s.code || '')}</option>`)
    .join('');
}

/* ------------------------------------------------------------------ */
/* 시각 · 상태 표시                                                    */
/* ------------------------------------------------------------------ */
function updateMeChip() {
  const me = meStaff();
  $('#me-chip').textContent = app.me ? `${me.name} ${me.title || ''}`.trim() : '담당자';
}

function updateSyncChip() {
  const chip = $('#sync-chip');
  const pending = store.state.outbox.length;
  chip.classList.remove('is-ok', 'is-off', 'is-sync');
  if (!store.state.token) {
    chip.textContent = '코드 필요';
    chip.classList.add('is-off');
    return;
  }
  if (store.state.status === 'syncing') {
    chip.textContent = '동기화 중';
    chip.classList.add('is-sync');
  } else if (store.state.status === 'offline' || pending) {
    chip.textContent = pending ? `기기 저장 ${pending}` : '기기 저장';
    chip.classList.add('is-off');
  } else {
    chip.textContent = '서버 연결됨';
    chip.classList.add('is-ok');
  }
}

/* ------------------------------------------------------------------ */
/* ③ 오전 8시 기준 익일 일정                                            */
/* ------------------------------------------------------------------ */
const SNAP_KEY = 'pr.deadline';

function readSnap() {
  try {
    return JSON.parse(localStorage.getItem(SNAP_KEY) || 'null');
  } catch {
    return null;
  }
}

function deadlineInfo() {
  const now = new Date();
  const dateKey = ymd(tomorrow());
  const after8 = now.getHours() >= 8;
  // 현장 일정을 올리는 담당자 = 관리팀(팀장·부장·실장·본부장). 대표는 제외합니다.
  const staff = app.catalog.staff.filter((s) => s.role !== 'admin');
  const missingNow = staff.filter((s) => !store.scheduleOf(dateKey, s.id));
  let snap = readSnap();
  const todayKey = ymd(now);
  if (after8 && (!snap || snap.date !== todayKey)) {
    snap = {
      date: todayKey,
      takenAt: now.toISOString(),
      ids: missingNow.map((s) => s.id),
    };
    try {
      localStorage.setItem(SNAP_KEY, JSON.stringify(snap));
    } catch {}
  }
  return { now, dateKey, after8, staff, missingNow, snap, todayKey };
}

function nudgeText(name) {
  return `${name}님, 오전 8시 기준 익일 일정이 아직 미등록입니다. 확인 부탁드립니다.`;
}

async function sendNudge(name) {
  const result = await shareText(nudgeText(name));
  shareToast(result, { text: nudgeText(name) });
}

function renderDeadline() {
  const el = $('#deadline');
  const info = deadlineInfo();
  if (!info.staff.length) {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  const names = (list) => list.map((s) => `${s.name}님`).join(', ');

  if (info.after8 && info.snap) {
    const snapStaff = info.snap.ids.map(staffById).filter(Boolean);
    const still = snapStaff.filter((s) => !store.scheduleOf(info.dateKey, s.id));
    const done = snapStaff.length - still.length;
    if (!still.length) {
      el.className = 'deadline ok';
      el.innerHTML = `<h3>✅ 오전 8시 기준 익일(${dateLabel(info.dateKey)}) 일정 미등록 없음</h3>
        <p>오전 8시 기준 확인 · 담당자 ${snapStaff.length}명 모두 등록했습니다.</p>`;
      return;
    }
    el.className = 'deadline';
    el.innerHTML = `<h3>⚠️ 오전 8시 기준 익일 일정 미등록: ${esc(names(still))}</h3>
      <p>${dateLabel(info.dateKey)} 일정 · 오전 8시 기준 확인${done ? ` · 이후 ${done}명 등록` : ''}</p>
      <ul>${still
        .map(
          (s) => `<li><span class="who">${esc(s.name)}<small>${esc(s.title || '')}</small></span>
            <button type="button" data-nudge="${esc(s.name)}">내용 체크(카톡 재촉) 보내기</button></li>`
        )
        .join('')}</ul>`;
    return;
  }

  // 오전 8시 전 — 미리 알려 주는 안내
  el.className = 'deadline pre';
  if (!info.missingNow.length) {
    el.innerHTML = `<h3>🕗 오전 8시까지 익일(${dateLabel(info.dateKey)}) 일정 등록</h3>
      <p>지금은 모두 등록했습니다. 오전 8시 기준으로 다시 확인합니다.</p>`;
    return;
  }
  el.innerHTML = `<h3>🕗 오늘 오전 8시까지 익일(${dateLabel(info.dateKey)}) 일정을 등록해야 합니다</h3>
    <p>미등록 ${info.missingNow.length}명 · ${esc(names(info.missingNow))}</p>
    <ul>${info.missingNow
      .map(
        (s) => `<li><span class="who">${esc(s.name)}<small>${esc(s.title || '')}</small></span>
          <button type="button" data-nudge="${esc(s.name)}">내용 체크(카톡 재촉) 보내기</button></li>`
      )
      .join('')}</ul>`;
}

/* ------------------------------------------------------------------ */
/* 피드                                                               */
/* ------------------------------------------------------------------ */
function renderFeed() {
  const all = store.recordsNewest();
  const todayKey = ymd(new Date());
  const list = all.filter((r) => {
    const d = r.data || {};
    if (app.filter === 'start') return d.kind === 'start';
    if (app.filter === 'end') return d.kind === 'end';
    if (app.filter === 'today') return d.date === todayKey;
    return true;
  });
  const feed = $('#feed');
  if (!list.length) {
    feed.innerHTML = `<div class="feed-empty">아직 사진방 기록이 없습니다.<br />아래 <b>시작</b>에서 첫 기록을 남겨 보세요.</div>`;
    return;
  }
  feed.innerHTML = list
    .map((r) => {
      const d = r.data || {};
      const isEnd = d.kind === 'end';
      const photos = Array.isArray(d.photos) ? d.photos : [];
      const dateTxt = d.date === todayKey ? '오늘' : dateLabel(d.date);
      return `<article class="feed-card" data-record="${esc(r.id)}">
        <div class="feed-head">
          <span class="badge ${isEnd ? 'end' : 'start'}">${isEnd ? '종료' : '시작'}</span>
          <div>
            <div class="feed-site">${esc(d.siteName || '')}</div>
            <p class="feed-meta">${esc(d.staff || '')}${d.staffTitle ? ' ' + esc(d.staffTitle) : ''} · ${dateTxt} ${esc(timeLabel(d.time))}${d.code ? ' · ' + esc(d.code) : ''}</p>
          </div>
          <button class="share-btn" type="button" data-share="${esc(r.id)}">카톡</button>
        </div>
        ${photos.length ? `<div class="thumbs">${photos.map((p) => `<img src="${esc(p.url)}" alt="현장 사진" loading="lazy" />`).join('')}</div>` : ''}
        ${d.memo ? `<p class="feed-note">${esc(d.memo)}</p>` : ''}
        ${!isEnd && photos.length === 0 ? '<p class="feed-meta">사진은 종료 기록에서 남깁니다.</p>' : ''}
      </article>`;
    })
    .join('');
}

function renderRecent() {
  const list = store.recordsNewest().filter((r) => r.data?.kind === 'start').slice(0, 3);
  const el = $('#start-recent');
  if (!list.length) {
    el.innerHTML = '';
    return;
  }
  el.innerHTML = `<p class="card-sub" style="margin:8px 2px 0">최근 시작 기록</p>` +
    list
      .map(
        (r) =>
          `<div class="mini"><span>▶</span><div><b>${esc(r.data.siteName)}</b><div class="feed-meta">${esc(r.data.staff || '')} · ${dateLabel(r.data.date)} ${esc(timeLabel(r.data.time))}</div></div></div>`
      )
      .join('');
}

/* ------------------------------------------------------------------ */
/* 익일 일정 화면                                                      */
/* ------------------------------------------------------------------ */
function renderPlan() {
  const info = deadlineInfo();
  $('#plan-sub').textContent = `${dateLabel(info.dateKey)} 방문할 업체와 시간을 올려 주세요.`;
  $('#plan-list-title').textContent = `익일 ${dateLabel(info.dateKey)} 일정`;
  const ul = $('#plan-list');
  // 관리팀 전원 + (관리팀이 아닌 사람이 올린 일정도 빠짐없이)
  const extra = store.schedulesOfDate(info.dateKey)
    .map((row) => staffById(row.data?.staffId))
    .filter((s) => s && !info.staff.some((x) => x.id === s.id));
  const rows = [...info.staff, ...extra].map((s) => {
    const row = store.scheduleOf(info.dateKey, s.id);
    const d = row?.data;
    return `<li class="${d ? 'ok' : 'missing'}">
      <span class="who">${esc(s.name)}<br /><small style="color:var(--muted);font-weight:500">${esc(s.title || '')}</small></span>
      <span class="what">${d ? `${esc(d.siteName)}<small>${esc(timeLabel(d.time) || '시간 미정')}</small>` : '아직 등록하지 않았습니다'}</span>
      ${d ? '<span class="state">등록</span>' : `<button type="button" data-nudge="${esc(s.name)}">재촉 보내기</button>`}
    </li>`;
  });
  ul.innerHTML = rows.join('') || '';
}

function prefillPlan() {
  const staffId = $('#plan-staff').value;
  const dateKey = ymd(tomorrow());
  const row = store.scheduleOf(dateKey, staffId);
  if (row && row.data) {
    $('#plan-site').value = row.data.siteName || '';
    $('#plan-time').value = row.data.time || '';
  }
}

/* ------------------------------------------------------------------ */
/* 화면 전환                                                           */
/* ------------------------------------------------------------------ */
function setView(name) {
  for (const btn of $$('.tab')) btn.classList.toggle('is-on', btn.dataset.view === name);
  for (const view of $$('.view')) {
    const on = view.id === `view-${name}`;
    view.classList.toggle('is-active', on);
    view.hidden = !on;
  }
  if (name === 'plan') prefillPlan();
  if (name === 'photos') renderPhotos();
  if (name === 'videos') renderVideos();
  window.scrollTo({ top: 0 });
}

function renderAll() {
  renderDeadline();
  renderFeed();
  renderRecent();
  renderPlan();
  renderPhotos();
  renderVideos();
  updateMeChip();
  updateSyncChip();
}

/* ------------------------------------------------------------------ */
/* 보고서 사진 (v2.32.0) — 보고서에서 자동 등록된 개별 사진                 */
/* ------------------------------------------------------------------ */
function photoRowsFiltered() {
  const all = store.photosNewest().filter((row) => (row.data || {}).media !== 'video');
  return all.filter((row) => {
    const d = row.data || {};
    if (app.photoFilter === 'unused' && d.used) return false;
    if (app.photoFilter === 'used' && !d.used) return false;
    if (app.photoSite && (d.siteName || '') !== app.photoSite) return false;
    if (app.photoDate && (d.date || '') !== app.photoDate) return false;
    return true;
  });
}

function renderPhotoSiteOptions() {
  const sel = $('#photo-site');
  if (!sel) return;
  const names = Array.from(new Set(store.photosNewest().filter((row) => (row.data || {}).media !== 'video').map((row) => (row.data || {}).siteName).filter(Boolean))).sort((a, b) =>
    String(a).localeCompare(String(b), 'ko')
  );
  const current = app.photoSite || '';
  sel.innerHTML = `<option value="">전체 업체</option>${names
    .map((name) => `<option value="${esc(name)}"${name === current ? ' selected' : ''}>${esc(name)}</option>`)
    .join('')}`;
}

function renderPhotos() {
  const grid = $('#photo-grid');
  if (!grid) return;
  renderPhotoSiteOptions();
  const rows = photoRowsFiltered();
  const all = store.photosNewest().filter((row) => (row.data || {}).media !== 'video');
  const used = all.filter((row) => (row.data || {}).used).length;
  const summary = $('#photo-summary');
  if (summary) {
    summary.textContent = `전체 ${all.length}장 · 미사용 ${all.length - used}장 · 사용됨 ${used}장${
      rows.length !== all.length ? ` · 지금 보기 ${rows.length}장` : ''
    }`;
  }
  if (!rows.length) {
    grid.innerHTML = `<div class="feed-empty">아직 보고서 사진이 없습니다.<br />현장에서 [보고] 를 누르면 사진이 한 장씩 이곳에 쌓입니다.</div>`;
    return;
  }
  grid.innerHTML = rows
    .map((row) => {
      const d = row.data || {};
      const isUsed = !!d.used;
      return `<article class="photo-card${isUsed ? ' is-used' : ''}" data-photo-row="${esc(row.id)}">
        <a class="photo-card__img" href="${esc(d.url || '')}" target="_blank" rel="noopener">
          <img src="${esc(d.url || '')}" alt="${esc(d.siteName || '현장 사진')}" loading="lazy" />
        </a>
        <div class="photo-card__body">
          <strong>${esc(d.siteName || '')}${d.code ? ` · ${esc(d.code)}` : ''}</strong>
          <span class="photo-card__meta">${esc(d.date || '')} · ${esc(d.process || '')}${d.staff ? ` · ${esc(d.staff)}` : ''}</span>
          ${Array.isArray(d.tags) && d.tags.length ? `<span class="photo-card__tags">${d.tags.slice(0, 5).map((tag) => `<em>#${esc(tag)}</em>`).join(' ')}</span>` : ''}
          <div class="photo-card__actions">
            <button class="btn btn-sm ${isUsed ? 'btn-quiet' : 'btn-primary'}" type="button" data-photo-used="${esc(row.id)}" data-used="${isUsed ? '0' : '1'}">
              ${isUsed ? '사용 취소' : '사용 표시'}
            </button>
            <button class="btn btn-sm btn-quiet" type="button" data-photo-delete="${esc(row.id)}" data-name="${esc(d.siteName || '')}">삭제</button>
          </div>
        </div>
      </article>`;
    })
    .join('');
}

/* ------------------------------------------------------------------ */
/* 현장 영상 (v2.33.0)                                                  */
/* ------------------------------------------------------------------ */
function renderVideos() {
  const box = $('#video-list');
  if (!box) return;
  const rows = store.videosNewest();
  if (!rows.length) {
    box.innerHTML = '<div class="empty-line">아직 올린 영상이 없습니다. 위에서 첫 영상을 올려 보세요.</div>';
    return;
  }
  box.innerHTML = rows
    .map((row) => {
      const d = row.data || {};
      const poster = d.poster || '';
      return `<article class="video-item" data-video-row="${esc(row.id)}">
        <div class="vi-thumb">
          ${poster ? `<img src="${esc(poster)}" alt="" loading="lazy" />` : '<div style="width:100%;height:100%"></div>'}
          <span class="dur">${esc(durLabel(d.dur))}</span>
        </div>
        <div class="vi-body">
          <b>${esc(d.siteName || d.name || '현장 영상')}</b>
          <small>${esc(String(d.createdAt || '').slice(0, 10))}${d.staff ? ' · ' + esc(d.staff) : ''} · ${esc(sizeLabel(d.size))}</small>
          <small>스튜디오에서 장면으로 꺼내 쓸 수 있습니다</small>
        </div>
        <div class="vi-acts">
          <button type="button" data-video-play="${esc(row.id)}">▶ 보기</button>
          <button type="button" class="del" data-video-delete="${esc(row.id)}">삭제</button>
        </div>
      </article>`;
    })
    .join('');
}

function drawVideoPreview() {
  const box = $('#video-preview');
  const btn = $('#video-submit');
  if (!box) return;
  if (!app.video) {
    box.hidden = true;
    box.innerHTML = '';
    if (btn) btn.hidden = true;
    return;
  }
  const v = app.video;
  box.hidden = false;
  box.innerHTML = `
    ${v.posterUrl ? `<img src="${esc(v.posterUrl)}" alt="" />` : '<div style="width:74px;height:110px;border-radius:8px;background:#000"></div>'}
    <div class="vp-body">
      <b>${esc(v.name)}</b>
      <small>${esc(durLabel(v.dur))} · ${esc(sizeLabel(v.size))}</small>
      ${v.tooBig ? `<span class="warn">${MAX_MB}MB가 넘어 올릴 수 없습니다. 폰에서 짧게 잘라 다시 골라 주세요.</span>` : '<small>올릴 준비가 되었습니다.</small>'}
    </div>`;
  if (btn) {
    btn.hidden = !!v.tooBig;
    btn.disabled = false;
    btn.textContent = '이 영상 올리기';
  }
}

async function pickVideoFile(file) {
  if (!file) return;
  if (!isVideoFile(file)) {
    toast('영상 파일(mp4·mov)을 골라 주세요.');
    return;
  }
  app.video = { file, name: file.name || '현장 영상', size: file.size, dur: 0, poster: null, posterUrl: '', tooBig: file.size > MAX_BYTES };
  drawVideoPreview();
  const box = $('#video-preview');
  if (box && !app.video.tooBig) box.querySelector('.vp-body small:last-child').textContent = '영상을 읽는 중…';
  try {
    const info = await probeVideo(file, (msg) => {
      const el2 = $('#video-preview .vp-body small:last-child');
      if (el2) el2.textContent = msg;
    });
    app.video.dur = info.dur;
    app.video.poster = info.poster;
    if (info.poster) app.video.posterUrl = URL.createObjectURL(info.poster);
  } catch {
    /* 길이를 못 재도 올릴 수 있습니다 */
  }
  drawVideoPreview();
}

async function submitVideo() {
  const v = app.video;
  const btn = $('#video-submit');
  if (!v || !v.file || app.videoBusy) return;
  if (!store.state.token) {
    toast('사진방 코드가 필요합니다. 위의 [기기 저장]을 눌러 코드를 넣어 주세요.');
    return;
  }
  const site = ($('#video-site').value || '').trim();
  const staffId = $('#video-staff').value;
  const staff = staffById(staffId);
  app.videoBusy = true;
  btn.disabled = true;
  btn.textContent = '올리는 중 0%';
  const id = 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  try {
    const up = await store.uploadVideo({
      file: v.file,
      poster: v.poster,
      dur: v.dur,
      id,
      onProgress: (p) => { btn.textContent = `올리는 중 ${Math.round(p * 100)}%`; },
    });
    store.saveVideo({
      id, up, dur: v.dur, size: v.size, name: v.name, siteName: site,
      staff: staff ? staff.name : '',
    });
    toast('영상을 올렸습니다. 스튜디오의 [사진방 영상]에서 꺼내 쓸 수 있습니다.', 3600);
    app.video = null;
    $('#video-file').value = '';
    drawVideoPreview();
    renderVideos();
    renderAll();
  } catch (err) {
    const msg = String(err && err.message ? err.message : '');
    if (/too large|exceeded|413|maximum/i.test(msg)) {
      toast(`영상이 너무 큽니다. ${MAX_MB}MB까지 올릴 수 있으니 짧게 잘라 다시 올려 주세요.`, 4200);
    } else if (/타입|mime|content/i.test(msg)) {
      toast('이 영상 형식은 올릴 수 없습니다. mp4로 저장해 다시 올려 주세요.', 4000);
    } else {
      toast('영상을 올리지 못했습니다. 연결을 확인하고 다시 시도해 주세요.', 4000);
    }
    btn.disabled = false;
    btn.textContent = '이 영상 올리기';
  } finally {
    app.videoBusy = false;
  }
}

function openVideoPlayer(rowId) {
  const row = store.state.photos.find((x) => x.id === rowId);
  const d = (row && row.data) || {};
  $('#video-modal-title').textContent = d.siteName || d.name || '현장 영상';
  const player = $('#video-player');
  player.src = d.url || '';
  showModal('#video-modal');
}

/* ------------------------------------------------------------------ */
/* 입력 도우미 (오타 감지)                                             */
/* ------------------------------------------------------------------ */
function liveHint(inputId, hintId) {
  const input = $(inputId);
  const hint = $(hintId);
  const value = input.value.trim();
  if (!value) {
    hint.hidden = true;
    return;
  }
  const exact = findExactSite(value, app.catalog.sites);
  if (exact) {
    hint.hidden = true;
    return;
  }
  const sugg = suggestSites(value, app.catalog.sites);
  if (!sugg.length) {
    hint.hidden = false;
    hint.innerHTML = `등록된 업체 목록에 없는 이름입니다. 그대로 두면 <b>신규 업체</b>로 기록합니다.`;
    return;
  }
  hint.hidden = false;
  hint.innerHTML = `혹시 <b>${esc(sugg[0].site.name)}</b>인가요? 다르면 그대로 두고 신규로 기록할 수 있습니다.`;
}

/** 입력값 확정 → 필요하면 오타 확인 팝업 */
function resolveSite(input, onResolved) {
  const value = String(input || '').trim();
  if (!value) {
    toast('업체명을 입력해 주세요.');
    return;
  }
  const exact = findExactSite(value, app.catalog.sites);
  if (exact) {
    onResolved(exact);
    return;
  }
  const sugg = suggestSites(value, app.catalog.sites);
  if (!sugg.length) {
    onResolved(null, value);
    return;
  }
  openTypo(value, sugg, onResolved);
}

let typoState = { value: '', sugg: [], picked: 0, onResolved: null };

function openTypo(value, sugg, onResolved) {
  typoState = { value, sugg, picked: 0, onResolved };
  drawTypo();
  showModal('#typo-modal');
}

function drawTypo() {
  const { value, sugg, picked } = typoState;
  const top = sugg[picked]?.site;
  const others = sugg
    .map(
      (s, i) =>
        `<button type="button" class="candidate ${i === picked ? 'is-on' : ''}" data-pick="${i}">
          ${esc(s.site.name)}<small>${esc(CATEGORY_LABEL[s.site.category] || s.site.category || '')}${s.site.code ? ' · ' + esc(s.site.code) : ''} · 일치 ${Math.round(s.score * 100)}%</small>
        </button>`
    )
    .join('');
  $('#typo-card').innerHTML = `
    <h3>등록된 업체가 아닙니다</h3>
    <p class="modal-sub"><b>${esc(value)}</b>은(는) 등록된 업체가 아닙니다. 혹시 <b>${esc(top ? top.name : '')}</b> 맞나요?</p>
    ${others}
    <button type="button" class="btn btn-primary" id="typo-yes">네, 이 업체로 선택</button>
    <button type="button" class="btn btn-ghost" id="typo-no">아니요, 신규/직접 입력</button>
  `;
  $('#typo-yes').onclick = () => {
    hideModal('#typo-modal');
    typoState.onResolved(typoState.sugg[typoState.picked].site);
  };
  $('#typo-no').onclick = () => {
    hideModal('#typo-modal');
    typoState.onResolved(null, value);
  };
  for (const btn of $$('#typo-card [data-pick]')) {
    btn.onclick = () => {
      typoState.picked = Number(btn.dataset.pick);
      drawTypo();
    };
  }
}

/* ------------------------------------------------------------------ */
/* ① 시작                                                             */
/* ------------------------------------------------------------------ */
/** 입력칸 아래에 등록 업체를 눌러 넣는 칩 목록 (datalist 를 지원하지 않는 폰에서도 동작) */
function attachSuggest(inputId, boxId, hintId) {
  const input = $(inputId);
  const box = $(boxId);
  if (!input || !box) return;
  const draw = () => {
    const raw = input.value.trim();
    const q = normalizeName(raw);
    const qc = toChosung(q);
    const list = app.catalog.sites
      .filter((s) => {
        if (!q) return true;
        const n = normalizeName(s.name);
        return n.includes(q) || q.includes(n) || (qc && toChosung(n).replace(/\s/g, '').includes(qc));
      })
      .slice(0, 8);
    box.innerHTML = list
      .map((s) => `<button type="button" data-site="${esc(s.id)}">${esc(s.name)}</button>`)
      .join('');
    box.hidden = !list.length;
    for (const btn of $$('[data-site]', box)) {
      btn.onmousedown = (e) => e.preventDefault();
      btn.onclick = () => {
        input.value = btn.textContent;
        box.hidden = true;
        liveHint(inputId, hintId);
      };
    }
  };
  input.addEventListener('focus', draw);
  input.addEventListener('input', draw);
  input.addEventListener('blur', () => setTimeout(() => { box.hidden = true; }, 180));
}

let saving = false;

function submitStart() {
  if (saving) return;
  const staff = staffById($('#start-staff').value) || meStaff();
  const input = $('#start-site').value.trim();
  resolveSite(input, (site, manualName) => {
    saving = true;
    const now = new Date();
    const record = {
      id: `r_${now.getTime().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      kind: 'start',
      siteId: site?.id || '',
      siteName: site?.name || manualName,
      code: site?.code || '',
      category: site?.category || '',
      staffId: staff.id,
      staff: staff.name,
      staffTitle: staff.title || '',
      at: now.toISOString(),
      date: ymd(now),
      time: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
      photos: [],
      memo: '',
      unregistered: !site,
    };
    app.lastFiles = [];
    store.saveRow('record', record.id, record);
    $('#start-site').value = '';
    $('#start-sugg').hidden = true;
    $('#start-hint').hidden = true;
    renderAll();
    openShare(record);
    saving = false;
  });
}

/* ------------------------------------------------------------------ */
/* ② 종료 + 사진                                                      */
/* ------------------------------------------------------------------ */
async function pickPhotos(files) {
  if (!files || !files.length) return;
  const prepared = await compressAll(Array.from(files));
  for (const p of prepared) {
    app.photos.push({
      blob: p.blob,
      name: p.name,
      size: p.blob.size,
      width: p.width,
      height: p.height,
      previewUrl: URL.createObjectURL(p.blob),
      source: p.source,
    });
  }
  drawPreviews();
}

function drawPreviews() {
  const wrap = $('#end-previews');
  $('#end-photo-count').textContent = `${app.photos.length}장`;
  wrap.innerHTML = app.photos
    .map(
      (p, i) => `<figure><img src="${p.previewUrl}" alt="" /><button type="button" data-remove="${i}" aria-label="사진 빼기">✕</button></figure>`
    )
    .join('');
}

async function submitEnd() {
  if (app.uploading) return;
  const staff = staffById($('#end-staff').value) || meStaff();
  const input = $('#end-site').value.trim();
  if (!app.photos.length) {
    toast('사진을 1장 이상 골라 주세요.');
    return;
  }
  resolveSite(input, async (site, manualName) => {
    app.uploading = true;
    const btn = $('#end-submit');
    const label = btn.textContent;
    const now = new Date();
    const record = {
      id: `r_${now.getTime().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      kind: 'end',
      siteId: site?.id || '',
      siteName: site?.name || manualName,
      code: site?.code || '',
      category: site?.category || '',
      staffId: staff.id,
      staff: staff.name,
      staffTitle: staff.title || '',
      at: now.toISOString(),
      date: ymd(now),
      time: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
      photos: [],
      memo: $('#end-memo').value.trim(),
      unregistered: !site,
    };
    try {
      for (let i = 0; i < app.photos.length; i += 1) {
        btn.textContent = `사진 올리는 중 ${i + 1}/${app.photos.length}…`;
        btn.disabled = true;
        const photo = app.photos[i];
        const up = await store.uploadPhoto(photo.blob, record.id, i + 1);
        record.photos.push({ url: up.url, path: up.path, w: photo.width, h: photo.height });
      }
      app.lastFiles = app.photos.map(
        (p, i) => new File([p.blob], `${record.siteName}-${i + 1}.jpg`, { type: 'image/jpeg' })
      );
      store.saveRow('record', record.id, record);

      for (const p of app.photos) URL.revokeObjectURL(p.previewUrl);
      app.photos = [];
      drawPreviews();
      $('#end-site').value = '';
      $('#end-memo').value = '';
      $('#end-hint').hidden = true;
      renderAll();
      openShare(record);
    } catch (err) {
      console.error(err);
      toast('사진을 올리지 못했습니다. 인터넷 연결을 확인하고 [종료]를 다시 눌러 주세요.', 4200);
    } finally {
      app.uploading = false;
      btn.disabled = false;
      btn.textContent = label;
    }
  });
}

/* ------------------------------------------------------------------ */
/* ③ 익일 일정 등록                                                    */
/* ------------------------------------------------------------------ */
function submitPlan() {
  if (saving) return;
  const staff = staffById($('#plan-staff').value) || meStaff();
  const input = $('#plan-site').value.trim();
  const time = $('#plan-time').value;
  resolveSite(input, (site, manualName) => {
    saving = true;
    const dateKey = ymd(tomorrow());
    const id = `${dateKey}__${staff.id}`;
    const data = {
      date: dateKey,
      staffId: staff.id,
      staff: staff.name,
      staffTitle: staff.title || '',
      siteId: site?.id || '',
      siteName: site?.name || manualName,
      time: time || '',
      at: new Date().toISOString(),
    };
    store.saveRow('schedule', id, data);
    if (staff.id === app.me) app.me = staff.id;
    $('#plan-sugg').hidden = true;
    renderAll();
    toast(`${dateLabel(dateKey)} ${data.siteName} 일정을 등록했습니다.`);
    saving = false;
  });
}

/* ------------------------------------------------------------------ */
/* 공유 카드                                                           */
/* ------------------------------------------------------------------ */
async function fetchRecordFiles(record) {
  const photos = Array.isArray(record.photos) ? record.photos : [];
  const files = [];
  for (let i = 0; i < photos.length; i += 1) {
    try {
      const res = await fetch(photos[i].url);
      if (!res.ok) continue;
      const blob = await res.blob();
      files.push(new File([blob], `${record.siteName}-${i + 1}.jpg`, { type: blob.type || 'image/jpeg' }));
    } catch {}
  }
  return files;
}

function openShare(record) {
  const isEnd = record.kind === 'end';
  const text = `${record.siteName} ${isEnd ? '종료' : '시작'}`;
  const photos = Array.isArray(record.photos) ? record.photos : [];
  $('#share-card').innerHTML = `
    <h3>${isEnd ? '종료' : '시작'} 등록 완료</h3>
    <p class="modal-sub">${record.staff || ''}${record.staffTitle ? ' ' + record.staffTitle : ''} · ${dateLabel(record.date)} ${timeLabel(record.time)}</p>
    <div class="quote">${esc(text)}</div>
    ${photos.length ? `<div class="share-photos">${photos.map((p) => `<img src="${esc(p.url)}" alt="" />`).join('')}</div>` : ''}
    <button type="button" class="btn btn-primary" id="share-now">${isEnd ? '카톡에 사진+문구 올리기' : '카톡에 바로 올리기'}</button>
    <div class="row-btns">
      <button type="button" class="btn btn-ghost" id="share-copy">문구 복사</button>
      ${isEnd ? '<button type="button" class="btn btn-ghost" id="share-save">사진 저장</button>' : '<button type="button" class="btn btn-ghost" id="share-close">닫기</button>'}
    </div>
    <button type="button" class="btn btn-ghost" id="share-close2">닫기</button>
  `;
  const filesForShare = async () => {
    if (app.lastFiles.length) return app.lastFiles;
    return fetchRecordFiles(record);
  };
  $('#share-now').onclick = async () => {
    if (!isEnd) {
      const result = await shareText(text);
      shareToast(result, { text });
      return;
    }
    const files = await filesForShare();
    if (!files.length) {
      const result = await shareText(text);
      shareToast(result, { text });
      return;
    }
    const result = await shareFiles(files, text);
    if (result === 'unsupported' || result === 'failed') {
      await copyText(text);
      toast('이 브라우저는 사진 공유를 지원하지 않습니다. 문구를 복사했습니다. 사진은 [사진 저장]으로 저장해 카톡에 붙여넣으세요.', 4200);
    } else {
      shareToast(result, { text, files: files.length });
    }
  };
  $('#share-copy').onclick = async () => {
    const ok = await copyText(text);
    shareToast(ok ? 'copied' : 'failed', { text });
  };
  if ($('#share-save')) {
    $('#share-save').onclick = async () => {
      const files = await filesForShare();
      files.forEach((f, i) => downloadBlob(f, `${record.siteName}-${i + 1}.jpg`));
      if (!files.length) toast('저장할 사진이 없습니다.');
      else toast('사진 저장을 시작했습니다. 갤러리에 저장해 카톡에 붙여넣으세요.', 3400);
    };
  }
  for (const sel of ['#share-close', '#share-close2']) {
    const el = $(sel);
    if (el) el.onclick = () => hideModal('#share-modal');
  }
  showModal('#share-modal');
}

/* ------------------------------------------------------------------ */
/* 모달                                                                */
/* ------------------------------------------------------------------ */
function showModal(sel) {
  const el = $(sel);
  el.hidden = false;
  document.body.style.overflow = 'hidden';
}
function hideModal(sel) {
  $(sel).hidden = true;
  if ($$('.modal:not([hidden])').length === 0) document.body.style.overflow = '';
}

function showStaffPicker() {
  const list = $('#staff-list');
  list.innerHTML = app.catalog.staff
    .map(
      (s) => `<button type="button" data-staff="${esc(s.id)}" class="${s.id === app.me ? 'is-on' : ''}">
        <span>${esc(s.name)}</span><small>${esc(s.title || '')}</small></button>`
    )
    .join('');
  for (const btn of $$('#staff-list [data-staff]')) {
    btn.onclick = () => {
      app.me = btn.dataset.staff;
      store.rememberStaffId(app.me);
      for (const id of ['#start-staff', '#end-staff', '#plan-staff', '#video-staff']) {
        if ($(id)) $(id).value = app.me;
      }
      hideModal('#staff-modal');
      updateMeChip();
      prefillPlan();
    };
  }
  showModal('#staff-modal');
}

function showGate() {
  showModal('#gate');
  setTimeout(() => $('#gate-code').focus(), 250);
}

async function submitGate() {
  const code = $('#gate-code').value.trim();
  if (!code) return;
  const btn = $('#gate-submit');
  btn.disabled = true;
  btn.textContent = '확인 중…';
  try {
    const ok = await store.enterRoom(code, `${navigator.platform || ''}`);
    if (!ok) {
      $('#gate-error').hidden = false;
      return;
    }
    $('#gate-error').hidden = true;
    $('#gate-code').value = '';
    hideModal('#gate');
    await store.sync({ quiet: true });
    renderAll();
    if (!store.cachedStaffId()) showStaffPicker();
  } catch (err) {
    console.error(err);
    $('#gate-error').hidden = false;
    $('#gate-error').textContent = '코드를 확인하지 못했습니다. 잠시 뒤 다시 시도해 주세요.';
  } finally {
    btn.disabled = false;
    btn.textContent = '들어가기';
  }
}

/* ------------------------------------------------------------------ */
/* 이벤트 연결                                                         */
/* ------------------------------------------------------------------ */
let previewTimer = 0;

function bind() {
  for (const btn of $$('.tab')) btn.onclick = () => setView(btn.dataset.view);

  for (const btn of $$('.seg-btn')) {
    btn.onclick = () => {
      app.filter = btn.dataset.filter;
      for (const b of $$('.seg-btn')) b.classList.toggle('is-on', b === btn);
      renderFeed();
    };
  }

  for (const btn of $$('.ph-filter')) {
    btn.onclick = () => {
      app.photoFilter = btn.dataset.photoFilter;
      for (const b of $$('.ph-filter')) b.classList.toggle('is-on', b === btn);
      renderPhotos();
    };
  }
  const photoSite = $('#photo-site');
  if (photoSite) photoSite.onchange = () => {
    app.photoSite = photoSite.value;
    renderPhotos();
  };
  const photoDate = $('#photo-date');
  if (photoDate) photoDate.onchange = () => {
    app.photoDate = photoDate.value;
    renderPhotos();
  };
  const photoGrid = $('#photo-grid');
  if (photoGrid) {
    photoGrid.onclick = async (event) => {
      const usedBtn = event.target.closest('[data-photo-used]');
      if (usedBtn) {
        const nextUsed = usedBtn.dataset.used === '1';
        store.markPhotoUsed(usedBtn.dataset.photoUsed, nextUsed);
        toast(nextUsed ? '사용한 사진으로 표시했습니다.' : '사용 표시를 풀었습니다.');
        renderPhotos();
        return;
      }
      const delBtn = event.target.closest('[data-photo-delete]');
      if (delBtn) {
        const ok = window.confirm(`${delBtn.dataset.name || ''} 사진을 사진방에서 지울까요?\n지우면 되돌릴 수 없습니다.`);
        if (!ok) return;
        const done = await store.deleteRow('photo', delBtn.dataset.photoDelete);
        toast(done ? '사진을 지웠습니다.' : '지우지 못했습니다. 사진방 코드를 확인해 주세요.');
        renderPhotos();
      }
    };
  }

  $('#start-submit').onclick = submitStart;
  $('#end-submit').onclick = submitEnd;
  $('#plan-submit').onclick = submitPlan;

  /* 영상 (v2.33.0) */
  const vfile = $('#video-file');
  if (vfile) {
    vfile.addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0];
      await pickVideoFile(f);
      e.target.value = '';
    });
  }
  if ($('#video-submit')) $('#video-submit').onclick = submitVideo;
  if ($('#video-list')) {
    $('#video-list').onclick = async (event) => {
      const play = event.target.closest('[data-video-play]');
      if (play) { openVideoPlayer(play.dataset.videoPlay); return; }
      const del = event.target.closest('[data-video-delete]');
      if (del) {
        const row = store.state.photos.find((x) => x.id === del.dataset.videoDelete);
        const name = (row && row.data && (row.data.siteName || row.data.name)) || '영상';
        const ok = window.confirm(`${name} 영상을 사진방에서 지울까요?\n지우면 되돌릴 수 없습니다.`);
        if (!ok) return;
        const done = await store.deleteVideo(row);
        toast(done ? '영상을 지웠습니다.' : '지우지 못했습니다. 사진방 코드를 확인해 주세요.');
        renderVideos();
        renderAll();
      }
    };
  }
  if ($('#video-close')) {
    $('#video-close').onclick = () => {
      const p = $('#video-player');
      if (p) { try { p.pause(); } catch {} p.removeAttribute('src'); }
      hideModal('#video-modal');
    };
  }

  $('#start-site').addEventListener('input', () => liveHint('#start-site', '#start-hint'));
  $('#end-site').addEventListener('input', () => liveHint('#end-site', '#end-hint'));
  $('#plan-site').addEventListener('input', () => liveHint('#plan-site', '#plan-hint'));
  attachSuggest('#start-site', '#start-sugg', '#start-hint');
  attachSuggest('#end-site', '#end-sugg', '#end-hint');
  attachSuggest('#plan-site', '#plan-sugg', '#plan-hint');
  $('#plan-staff').addEventListener('change', prefillPlan);

  $('#end-photos').addEventListener('change', async (e) => {
    await pickPhotos(e.target.files);
    e.target.value = '';
  });
  $('#end-previews').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-remove]');
    if (!btn) return;
    const i = Number(btn.dataset.remove);
    URL.revokeObjectURL(app.photos[i].previewUrl);
    app.photos.splice(i, 1);
    drawPreviews();
  });

  $('#me-chip').onclick = showStaffPicker;
  $('#sync-chip').onclick = async () => {
    if (!store.state.token) return showGate();
    toast('서버와 맞추는 중…', 1200);
    await store.sync();
    renderAll();
  };
  $('#gate-submit').onclick = submitGate;
  $('#gate-code').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') submitGate();
  });

  // 재촉 · 공유 버튼 (목록마다 새로 그려지므로 위임)
  document.addEventListener('click', (e) => {
    const nudge = e.target.closest('[data-nudge]');
    if (nudge) {
      sendNudge(nudge.dataset.nudge);
      return;
    }
    const share = e.target.closest('[data-share]');
    if (share) {
      const rec = store.state.records.find((r) => r.id === share.dataset.share);
      if (rec) {
        app.lastFiles = [];
        openShare({ ...rec.data, id: rec.id });
      }
    }
  });

  // 모달 바깥을 누르면 닫기 (코드 입력창은 제외)
  for (const modal of $$('.modal')) {
    modal.addEventListener('click', (e) => {
      if (e.target === modal && modal.id !== 'gate') hideModal('#' + modal.id);
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && store.state.token) {
      store.sync({ quiet: true }).then(() => {
        renderAll();
      });
    }
  });
}

/* ------------------------------------------------------------------ */
/* 시작                                                                */
/* ------------------------------------------------------------------ */
async function boot() {
  store.loadCache();
  await loadCatalog();
  buildStaffSelects();
  bind();
  renderAll();

  if (!app.me && app.catalog.staff.length) {
    app.me = app.catalog.staff[0].id;
  }

  if (!store.state.token) {
    showGate();
  } else {
    const ok = await store.sync({ quiet: true });
    renderAll();
    if (!ok && store.state.status === 'locked') showGate();
    else if (!store.cachedStaffId()) showStaffPicker();
  }

  setInterval(() => {
    if (document.visibilityState === 'visible' && store.state.token) {
      store.sync({ quiet: true }).then(() => {
        renderDeadline();
        renderFeed();
        renderPlan();
        updateSyncChip();
      });
    }
  }, 30000);

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

boot();
