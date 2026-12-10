/* ============================================================
   코리아 에코크린 — 홈페이지 관리자 (admin.js)
   · 로그인 잠금 / 통계 대시보드 / 위치·내용 편집 / 구글 시트 연결
   ============================================================ */
(function () {
  'use strict';

  var KEC = window.KEC;
  var doc = document;
  var $ = function (id) { return doc.getElementById(id); };

  var SESSION_KEY = 'kecAdminSession.v1';
  var PIN_KEY = 'kecAdminPin.v1';
  var SESSION_HOURS = 12;

  var state = {
    tab: 'stats',
    period: 'day',
    anchor: startOfDay(new Date()),
    filter: 'all',
    events: [],
    prevEvents: [],
    localCount: 0,
    remoteCount: 0,
    remoteError: '',
    pin: '',
    saved: null,
    dirty: false,
    endpoint: '',
    loading: false
  };

  /* ---------------------------------------------------------- */
  /* 공통 도구                                                   */
  /* ---------------------------------------------------------- */

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function startOfDay(date) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate());
  }

  function addDays(date, days) {
    var next = new Date(date.getTime());
    next.setDate(next.getDate() + days);
    return startOfDay(next);
  }

  function addMonths(date, months) {
    return new Date(date.getFullYear(), date.getMonth() + months, 1);
  }

  function startOfWeek(date) {
    var day = startOfDay(date);
    var shift = (day.getDay() + 6) % 7; // 월요일 시작
    return addDays(day, -shift);
  }

  function ymd(date) {
    return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate());
  }

  function parseYmd(value) {
    var parts = String(value || '').split('-');
    if (parts.length !== 3) return null;
    var date = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    return isNaN(date.getTime()) ? null : startOfDay(date);
  }

  function fmtDate(date) {
    return date.getFullYear() + '.' + pad2(date.getMonth() + 1) + '.' + pad2(date.getDate());
  }

  function fmtTime(ms) {
    var date = new Date(ms);
    return pad2(date.getMonth() + 1) + '.' + pad2(date.getDate()) + ' ' + pad2(date.getHours()) + ':' + pad2(date.getMinutes());
  }

  function weekdayKor(date) {
    return '일월화수목금토'.charAt(date.getDay());
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function num(value) {
    var n = Number(value);
    return isFinite(n) ? n : 0;
  }

  function toast(message, kind) {
    var el = $('toast');
    if (!el) return;
    el.textContent = message;
    el.className = 'toast show' + (kind ? ' ' + kind : '');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { el.className = 'toast' + (kind ? ' ' + kind : ''); }, 3200);
  }

  /* ---------------------------------------------------------- */
  /* 로그인 잠금                                                 */
  /* ---------------------------------------------------------- */

  function bytesToHex(buffer) {
    return Array.prototype.map.call(new Uint8Array(buffer), function (b) {
      return (b < 16 ? '0' : '') + b.toString(16);
    }).join('');
  }

  function randomSalt() {
    var bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return bytesToHex(bytes.buffer);
  }

  function sha256(text) {
    if (!(crypto && crypto.subtle)) return Promise.resolve(plainHash(text));
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then(bytesToHex);
  }

  function plainHash(text) {
    var hash = 5381;
    for (var i = 0; i < text.length; i += 1) hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0;
    return 'x' + Math.abs(hash).toString(16);
  }

  function pinRecord() {
    try {
      return JSON.parse(localStorage.getItem(PIN_KEY) || 'null');
    } catch (error) {
      return null;
    }
  }

  function verifyPin(value) {
    var record = pinRecord();
    if (!record) return Promise.resolve(value === '8369');
    return sha256(record.salt + ':' + value).then(function (hash) { return hash === record.hash; });
  }

  function storePin(value) {
    var salt = randomSalt();
    return sha256(salt + ':' + value).then(function (hash) {
      localStorage.setItem(PIN_KEY, JSON.stringify({ salt: salt, hash: hash, at: Date.now() }));
    });
  }

  function sessionValid() {
    try {
      var session = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null');
      return !!session && Date.now() - session.at < SESSION_HOURS * 3600 * 1000;
    } catch (error) {
      return false;
    }
  }

  /* 이 탭에서 이미 비밀번호를 넣었으면 그 값을 함께 기억합니다(시트 저장·조회에 필요). */
  function sessionPin() {
    try {
      var session = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null');
      return session && session.pin ? String(session.pin) : '';
    } catch (error) {
      return '';
    }
  }

  function startSession(pin) {
    try { sessionStorage.setItem(SESSION_KEY, JSON.stringify({ at: Date.now(), pin: String(pin || '') })); } catch (error) { /* 무시 */ }
  }

  function lockApp() {
    try { sessionStorage.removeItem(SESSION_KEY); } catch (error) { /* 무시 */ }
    doc.body.classList.add('locked');
    $('app').hidden = true;
    $('gate').hidden = false;
    $('gatePin').value = '';
    $('gatePin').focus();
  }

  function unlockApp() {
    doc.body.classList.remove('locked');
    $('gate').hidden = true;
    $('app').hidden = false;
    startSession(state.pin);
  }

  var attempts = { count: 0, blockedUntil: 0 };

  function handleLogin(event) {
    event.preventDefault();
    var value = $('gatePin').value.trim();
    var error = $('gateError');
    var button = $('gateBtn');

    if (Date.now() < attempts.blockedUntil) {
      var wait = Math.ceil((attempts.blockedUntil - Date.now()) / 1000);
      error.textContent = '잠시 잠갔습니다. ' + wait + '초 뒤 다시 넣어 주세요.';
      error.hidden = false;
      return;
    }
    if (!value) return;

    button.disabled = true;
    verifyPin(value).then(function (ok) {
      button.disabled = false;
      if (!ok) {
        attempts.count += 1;
        error.textContent = '비밀번호가 맞지 않습니다. 다시 확인해 주세요.';
        error.hidden = false;
        $('gatePin').select();
        if (attempts.count >= 5) {
          attempts.blockedUntil = Date.now() + 30000;
          attempts.count = 0;
        }
        return;
      }
      error.hidden = true;
      state.pin = value;
      KEC.setPin(value);
      unlockApp();
      start();
    }).catch(function () {
      button.disabled = false;
      error.textContent = '확인 중 문제가 생겼습니다. 다시 시도해 주세요.';
      error.hidden = false;
    });
  }

  /* ---------------------------------------------------------- */
  /* 탭                                                          */
  /* ---------------------------------------------------------- */

  function showTab(name) {
    state.tab = name;
    Array.prototype.forEach.call(doc.querySelectorAll('.tab'), function (tab) {
      var on = tab.getAttribute('data-tab') === name;
      tab.classList.toggle('is-active', on);
      tab.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    Array.prototype.forEach.call(doc.querySelectorAll('.panel'), function (panel) {
      var on = panel.id === 'panel-' + name;
      panel.classList.toggle('is-active', on);
      panel.hidden = !on;
    });
    if (name === 'stats') reload();
    if (name === 'edit') pushPreview();
    if (name === 'settings') renderSettings();
  }

  /* ---------------------------------------------------------- */
  /* 기간 계산                                                   */
  /* ---------------------------------------------------------- */

  function currentRange() {
    if (state.period === 'day') {
      var start = state.anchor;
      return { start: start, end: addDays(start, 1), unit: 'hour' };
    }
    if (state.period === 'week') {
      var weekStart = startOfWeek(state.anchor);
      return { start: weekStart, end: addDays(weekStart, 7), unit: 'day' };
    }
    var monthStart = new Date(state.anchor.getFullYear(), state.anchor.getMonth(), 1);
    return { start: monthStart, end: addMonths(monthStart, 1), unit: 'day' };
  }

  function previousRange(range) {
    if (state.period === 'day') return { start: addDays(range.start, -1), end: range.start };
    if (state.period === 'week') return { start: addDays(range.start, -7), end: range.start };
    return { start: new Date(range.start.getFullYear(), range.start.getMonth() - 1, 1), end: range.start };
  }

  function rangeTitle(range) {
    if (state.period === 'day') {
      return fmtDate(range.start) + ' (' + weekdayKor(range.start) + ')';
    }
    if (state.period === 'week') {
      var last = addDays(range.end, -1);
      return fmtDate(range.start) + ' ~ ' + fmtDate(last) + ' (월~일)';
    }
    return range.start.getFullYear() + '년 ' + (range.start.getMonth() + 1) + '월';
  }

  function bucketCount(range) {
    if (range.unit === 'hour') return 24;
    return Math.round((range.end.getTime() - range.start.getTime()) / 86400000);
  }

  function bucketIndex(ms, range) {
    if (range.unit === 'hour') return new Date(ms).getHours();
    var index = Math.floor((startOfDay(new Date(ms)).getTime() - range.start.getTime()) / 86400000);
    return Math.max(0, Math.min(bucketCount(range) - 1, index));
  }

  function bucketLabel(index, range) {
    if (range.unit === 'hour') return index + '시';
    var date = addDays(range.start, index);
    if (state.period === 'week') return '월화수목금토일'.charAt(index);
    return (date.getMonth() + 1) + '.' + pad2(date.getDate());
  }

  function showBucketLabel(index, range) {
    if (range.unit === 'hour') return index % 3 === 0;
    if (state.period === 'week') return true;
    return index === 0 || (index + 1) % 5 === 0;
  }

  /* ---------------------------------------------------------- */
  /* 지표 정의                                                   */
  /* ---------------------------------------------------------- */

  var METRICS = [
    { type: 'kakao_click', label: '카톡 인입', short: '카톡', color: '#f2c96b', soft: '#fdf3d7', ink: '#7a5a0b', main: true },
    { type: 'call_click', label: '전화 연결', short: '전화', color: '#38bdf8', soft: '#e0f4ff', ink: '#0b5f86', main: true },
    { type: 'sms_click', label: '문자 문의', short: '문자', color: '#a78bfa', soft: '#efe9ff', ink: '#5b3fbf', main: true },
    { type: 'booking_submit', label: '견적문의 접수', short: '견적', color: '#34d399', soft: '#e2fbf1', ink: '#0b7a55', main: true },
    { type: 'video_play', label: '영상 재생', short: '영상', color: '#60a5fa', soft: '#e8f1ff', ink: '#1d4fa8' },
    { type: 'video_sound', label: '소리 켜기', short: '소리', color: '#f472b6', soft: '#ffe9f4', ink: '#a1246a' },
    { type: 'page_view', label: '페이지 방문', short: '방문', color: '#94a3b8', soft: '#eef2f8', ink: '#4b5b70' }
  ];

  var TYPE_META = {};
  METRICS.forEach(function (metric) {
    TYPE_META[metric.type] = metric;
  });

  var INQUIRY_TYPES = ['kakao_click', 'call_click', 'sms_click', 'booking_submit'];

  /* ---------------------------------------------------------- */
  /* 통계 불러오기                                               */
  /* ---------------------------------------------------------- */

  function countByType(events, type) {
    var total = 0;
    for (var i = 0; i < events.length; i += 1) if (events[i].type === type) total += 1;
    return total;
  }

  function inRange(event, range) {
    return event.t >= range.start.getTime() && event.t < range.end.getTime();
  }

  function localEventsIn(range) {
    return KEC.localEvents().filter(function (event) { return inRange(event, range); });
  }

  function mergeEvents(local, remote) {
    var map = new Map();
    local.concat(remote).forEach(function (event) {
      if (!event || !event.t) return;
      if (!map.has(event.id)) map.set(event.id, event);
    });
    return Array.from(map.values()).sort(function (a, b) { return b.t - a.t; });
  }

  function reload(silent) {
    var range = currentRange();
    var previous = previousRange(range);
    var local = localEventsIn(range);
    var localPrev = localEventsIn(previous);

    state.localCount = local.length;
    state.events = local.slice().sort(function (a, b) { return b.t - a.t; });
    state.prevEvents = localPrev;
    state.remoteCount = 0;
    state.remoteError = '';
    render();

    if (!KEC.endpoint) return Promise.resolve();

    state.loading = true;
    return Promise.all([
      KEC.remoteEvents(range.start.getTime(), range.end.getTime(), state.pin),
      KEC.remoteEvents(previous.start.getTime(), previous.end.getTime(), state.pin)
    ]).then(function (results) {
      state.loading = false;
      state.remoteCount = results[0].length;
      state.remoteError = KEC.state.remoteError || '';
      state.events = mergeEvents(local, results[0]);
      state.prevEvents = mergeEvents(localPrev, results[1]);
      render();
      if (!silent && state.remoteError) toast('구글 시트에서 기록을 받지 못했습니다. 연결 상태를 확인해 주세요.', 'err');
    }).catch(function () {
      state.loading = false;
      render();
    });
  }

  /* ---------------------------------------------------------- */
  /* 통계 화면                                                   */
  /* ---------------------------------------------------------- */

  function render() {
    var range = currentRange();
    var events = state.events;

    $('statsRangeText').textContent = rangeTitle(range) +
      (state.loading ? ' · 불러오는 중…' : '');

    $('dateInput').value = ymd(state.anchor);
    $('dateInput').max = ymd(startOfDay(new Date()));

    renderKpis(events, state.prevEvents);
    renderChart(events, range);
    renderChannels(events);
    renderTable(events);
    renderDataNote();
  }

  function renderKpis(events, prevEvents) {
    var grid = $('kpiGrid');
    var html = '';

    METRICS.forEach(function (metric) {
      var current = countByType(events, metric.type);
      var before = countByType(prevEvents, metric.type);
      var deltaClass = 'same';
      var deltaText = '';

      if (before > 0) {
        var delta = Math.round(((current - before) / before) * 100);
        deltaClass = delta > 0 ? 'up' : (delta < 0 ? 'down' : 'same');
        deltaText = (delta > 0 ? '+' : '') + delta + '% · 이전 ' + before + '건';
      } else if (current > 0) {
        deltaClass = 'same';
        deltaText = '이전 기록 없음';
      }

      html +=
        '<div class="kpi' + (metric.main ? ' is-main' : '') + '" style="--accent:' + metric.color + '">' +
          '<div class="kpi-top"><span class="kpi-dot"></span>' + metric.label + '</div>' +
          '<div class="kpi-value">' + current + '<small>건</small></div>' +
          '<div class="kpi-foot"><span class="kpi-delta ' + deltaClass + '">' + deltaText + '</span></div>' +
        '</div>';
    });

    grid.innerHTML = html;
  }

  function renderChart(events, range) {
    var box = $('chartBars');
    var legend = $('chartLegend');
    var count = bucketCount(range);
    var buckets = [];
    var max = 0;

    for (var i = 0; i < count; i += 1) {
      buckets.push({ index: i, total: 0, parts: {} });
    }

    events.forEach(function (event) {
      if (INQUIRY_TYPES.indexOf(event.type) === -1) return;
      var index = bucketIndex(event.t, range);
      var bucket = buckets[index];
      bucket.total += 1;
      bucket.parts[event.type] = (bucket.parts[event.type] || 0) + 1;
      if (bucket.total > max) max = bucket.total;
    });

    legend.innerHTML = INQUIRY_TYPES.map(function (type) {
      var metric = TYPE_META[type];
      return '<span><i style="background:' + metric.color + '"></i>' + metric.short + '</span>';
    }).join('');

    if (!max) {
      box.innerHTML = '<p class="chart-empty">이 기간에는 아직 기록이 없습니다. 홈페이지에서 카톡·전화·문자를 누르면 바로 쌓입니다.</p>';
      return;
    }

    var html = '';
    buckets.forEach(function (bucket) {
      var height = Math.round((bucket.total / max) * 100);
      var segments = '';
      INQUIRY_TYPES.forEach(function (type) {
        var value = bucket.parts[type] || 0;
        if (!value) return;
        var share = Math.round((value / bucket.total) * height);
        segments += '<span class="bar-seg" style="height:' + Math.max(share, 2) + '%;background:' + TYPE_META[type].color + '" title="' +
          TYPE_META[type].short + ' ' + value + '건"></span>';
      });
      html +=
        '<div class="bar-col">' +
          (bucket.total ? '<b style="bottom:calc(' + Math.max(height, 2) + '% + 3px)">' + bucket.total + '</b>' : '') +
          '<div class="bar-stack" style="height:' + Math.max(height, 2) + '%">' + segments + '</div>' +
          (showBucketLabel(bucket.index, range) ? '<em>' + bucketLabel(bucket.index, range) + '</em>' : '') +
        '</div>';
    });
    box.innerHTML = html;
  }

  function renderChannels(events) {
    var total = 0;
    var counts = INQUIRY_TYPES.map(function (type) {
      var value = countByType(events, type);
      total += value;
      return value;
    });
    $('channelTotal').textContent = total + '건';

    var html = '';
    INQUIRY_TYPES.forEach(function (type, i) {
      var metric = TYPE_META[type];
      var value = counts[i];
      var pct = total ? Math.round((value / total) * 100) : 0;
      html +=
        '<div class="channel-row">' +
          '<span>' + metric.label + '</span>' +
          '<div class="channel-track"><div class="channel-fill" style="--accent:' + metric.color + ';width:' + pct + '%"></div></div>' +
          '<b>' + value + '<em>' + pct + '%</em></b>' +
        '</div>';
    });
    $('channelList').innerHTML = html;
  }

  function matchFilter(event) {
    var filter = state.filter;
    if (filter === 'all') return true;
    if (filter === 'video') return event.type === 'video_play' || event.type === 'video_sound';
    return event.type === filter;
  }

  function detailOf(event) {
    var detail = event.detail || {};
    if (event.type === 'booking_submit') {
      var parts = [detail.space, detail.area, detail.cycle].filter(Boolean);
      return {
        main: parts.join(' · ') || '견적문의 접수',
        sub: detail.contact ? '연락처 ' + detail.contact : ''
      };
    }
    if (event.type === 'page_view') {
      var referrer = detail.referrer || '';
      var host = '';
      try { host = referrer ? new URL(referrer).hostname : ''; } catch (error) { host = ''; }
      return { main: host ? '유입 ' + host : '직접 방문', sub: '' };
    }
    return { main: event.label || '기록', sub: '' };
  }

  function renderTable(events) {
    var rows = events.filter(matchFilter).slice(0, 300);
    var body = $('logBody');
    $('logCount').textContent = rows.length ? rows.length + '건 표시' : '';

    if (!rows.length) {
      body.innerHTML = '<tr class="empty-row"><td colspan="5">이 기간에는 아직 기록이 없습니다.<br>홈페이지에서 카톡·전화·문자 버튼을 누르면 여기에 바로 쌓입니다.</td></tr>';
      return;
    }

    body.innerHTML = rows.map(function (event) {
      var metric = TYPE_META[event.type] || { label: '기타', soft: '#eef2f8', ink: '#4b5b70' };
      var detail = detailOf(event);
      var place = event.placement || '-';
      if (event.type === 'page_view') place = '홈페이지';
      var device = event.device === 'mobile' ? '모바일' : (event.device === 'pc' ? 'PC' : '-');
      return '<tr>' +
        '<td class="time">' + fmtTime(event.t) + '</td>' +
        '<td><span class="badge" style="--soft:' + metric.soft + ';--ink:' + metric.ink + '"><i></i>' + metric.label + '</span></td>' +
        '<td class="place">' + escapeHtml(place) + '</td>' +
        '<td class="detail">' + escapeHtml(detail.main) + (detail.sub ? '<small>' + escapeHtml(detail.sub) + '</small>' : '') + '</td>' +
        '<td class="device ' + (event.device === 'mobile' ? 'mobile' : 'pc') + '">' + device + '</td>' +
      '</tr>';
    }).join('');
  }

  function renderDataNote() {
    var note = $('dataNote');
    var messages = [];

    if (!KEC.endpoint) {
      messages.push('지금은 <b>이 브라우저에 쌓인 기록</b>만 보입니다. 구글 시트를 연결하면 모든 방문자의 카톡·전화·문자·견적 기록이 함께 모입니다. <a href="#" id="goSettings">설정에서 연결하기</a>');
    } else {
      messages.push('구글 시트와 연결되어 있습니다. 이 브라우저 ' + state.localCount + '건 · 시트 ' + state.remoteCount + '건을 함께 보여드립니다.');
      if (state.remoteError) messages.push('시트 조회에 실패했습니다: ' + escapeHtml(state.remoteError));
    }

    note.hidden = false;
    note.innerHTML = messages.join('<br>');

    var go = $('goSettings');
    if (go) {
      go.addEventListener('click', function (event) {
        event.preventDefault();
        showTab('settings');
      });
    }
  }

  /* ---------------------------------------------------------- */
  /* 편집 폼                                                     */
  /* ---------------------------------------------------------- */

  function fillForm(cfg) {
    state.saved = KEC.normalize(cfg);
    var bar = state.saved.eventBar;
    var title = state.saved.heroTitle;
    var contact = state.saved.contact;

    $('evEnabled').checked = bar.enabled !== false;
    $('evTag').value = bar.tag;
    $('evText').value = bar.text;
    $('evMore').value = bar.more;
    $('evHref').value = bar.href;

    $('ttLine1').value = title.line1;
    $('ttLine2').value = title.line2;
    $('ttSuffix').value = title.line2Suffix;
    $('ttBottom').value = title.bottom;
    $('ttScale').value = title.scale;
    $('ttAlign').value = title.align;

    $('heroLead').value = state.saved.heroLead;

    $('cPhoneDisplay').value = contact.phoneDisplay;
    $('cPhoneTel').value = contact.phoneTel;
    $('cSms').value = contact.smsNumber;
    $('cKakao').value = contact.kakaoUrl;

    updateSliderLabels();
    updateMini();
    setDirty(false);
  }

  function collectForm() {
    return KEC.normalize({
      version: 1,
      savedAt: state.saved ? state.saved.savedAt : 0,
      updatedBy: 'admin',
      eventBar: {
        enabled: $('evEnabled').checked,
        tag: $('evTag').value,
        text: $('evText').value,
        more: $('evMore').value,
        href: $('evHref').value
      },
      heroTitle: {
        line1: $('ttLine1').value,
        line2: $('ttLine2').value,
        line2Suffix: $('ttSuffix').value,
        bottom: num($('ttBottom').value),
        align: $('ttAlign').value,
        scale: num($('ttScale').value)
      },
      heroLead: $('heroLead').value,
      contact: {
        phoneDisplay: $('cPhoneDisplay').value,
        phoneTel: $('cPhoneTel').value,
        smsNumber: $('cSms').value,
        kakaoUrl: $('cKakao').value
      },
      sync: {
        endpoint: state.endpoint || (state.saved && state.saved.sync.endpoint) || '',
        type: 'gas'
      }
    });
  }

  function updateSliderLabels() {
    $('ttBottomValue').textContent = $('ttBottom').value + 'px';
    $('ttScaleValue').textContent = Math.round(num($('ttScale').value) * 100) + '%';
    $('leadCount').textContent = $('heroLead').value.length;
  }

  function updateMini() {
    var line1 = $('ttLine1').value;
    var line2 = $('ttLine2').value;
    var suffix = $('ttSuffix').value;
    $('miniLine1').textContent = line1;
    $('miniLine2').textContent = line2;
    $('miniSuffix').textContent = suffix;
    $('miniLine1').style.display = line1 ? '' : 'none';
    $('miniHero').setAttribute('data-align', $('ttAlign').value);
    $('miniHero').style.fontSize = (15 * num($('ttScale').value)) + 'px';
  }

  function setDirty(dirty) {
    state.dirty = dirty;
    var el = $('saveState');
    el.classList.toggle('is-dirty', dirty);
    el.textContent = dirty ? '아직 저장하지 않은 수정이 있습니다.' : '저장된 내용과 같습니다.';
  }

  var previewTimer = 0;

  function pushPreview() {
    var frame = $('previewFrame');
    if (!frame || !frame.contentWindow) return;
    try {
      frame.contentWindow.postMessage({ type: 'kec:config', config: collectForm() }, location.origin);
    } catch (error) { /* 미리보기 창이 없으면 무시 */ }
  }

  function schedulePreview() {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(pushPreview, 140);
  }

  function saveConfig() {
    if (!state.pin) {
      toast('관리자 비밀번호를 다시 넣어야 구글 시트에 저장됩니다. 페이지를 새로 열어 비밀번호를 넣어 주세요.', 'err');
      return;
    }
    var cfg = collectForm();
    var buttons = [$('saveBtn'), $('saveBtn2')];
    buttons.forEach(function (button) { if (button) button.disabled = true; });

    KEC.save(cfg, { pin: state.pin, by: 'admin', endpoint: state.endpoint || KEC.endpoint || '', type: 'gas' }).then(function (result) {
      buttons.forEach(function (button) { if (button) button.disabled = false; });
      state.saved = result.config;
      setDirty(false);
      updateSyncBadge();
      pushPreview();
      toast(result.message, result.remote ? 'ok' : (result.ok ? '' : 'err'));
      if (result.remote) render();
    }).catch(function (error) {
      buttons.forEach(function (button) { if (button) button.disabled = false; });
      toast('저장하지 못했습니다. (' + (error && error.message ? error.message : '오류') + ')', 'err');
    });
  }

  function exportJson() {
    var cfg = collectForm();
    cfg.savedAt = Date.now();
    var blob = new Blob([JSON.stringify(cfg, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var link = doc.createElement('a');
    link.href = url;
    link.download = 'site-config-' + ymd(new Date()) + '.json';
    doc.body.appendChild(link);
    link.click();
    doc.body.removeChild(link);
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    toast('설정 파일을 내려받았습니다. data/site-config.json 으로 올리면 기본값이 됩니다.');
  }

  function importJson(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var raw = JSON.parse(String(reader.result));
        fillForm(raw);
        pushPreview();
        setDirty(true);
        toast('설정을 불러왔습니다. [저장]을 누르면 적용됩니다.');
      } catch (error) {
        toast('JSON 파일을 읽지 못했습니다.', 'err');
      }
    };
    reader.readAsText(file);
  }

  function loadDefaults() {
    if (!confirm('기본값으로 되돌릴까요? 지금 적은 내용은 사라집니다. (저장 전에는 사이트에 적용되지 않습니다)')) return;
    var defaults = KEC.normalize(KEC.DEFAULTS);
    defaults.sync = { endpoint: state.endpoint, type: 'gas' };
    fillForm(defaults);
    pushPreview();
    setDirty(true);
    toast('기본값을 불러왔습니다. [저장]을 누르면 적용됩니다.');
  }

  /* ---------------------------------------------------------- */
  /* 설정 화면                                                   */
  /* ---------------------------------------------------------- */

  function updateSyncBadge() {
    var badge = $('syncBadge');
    if (KEC.endpoint) {
      badge.textContent = '구글 시트 연결';
      badge.classList.add('is-live');
    } else {
      badge.textContent = '이 브라우저';
      badge.classList.remove('is-live');
    }
  }

  function renderSettings() {
    $('endpointInput').value = KEC.endpoint || '';
    $('endpointStatus').className = 'connect-status';
    $('endpointStatus').textContent = KEC.endpoint
      ? '연결되어 있습니다. 모든 방문자의 기록이 구글 시트에 쌓입니다.'
      : '아직 연결하지 않았습니다.';

    var localCount = KEC.localEvents().length;
    $('localStatus').textContent = '이 브라우저에 ' + localCount + '건의 기록이 있습니다.';
    updateSyncBadge();
  }

  function saveEndpoint() {
    var url = $('endpointInput').value.trim();
    var status = $('endpointStatus');

    if (url && !/^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec/.test(url)) {
      status.className = 'connect-status err';
      status.textContent = '웹 앱 URL 형식이 아닙니다. https://script.google.com/macros/s/…/exec 주소를 넣어 주세요.';
      return;
    }

    state.endpoint = url;
    KEC.setEndpoint(url, 'gas');
    var cfg = collectForm();
    cfg.sync = { endpoint: url, type: 'gas' };

    KEC.save(cfg, { pin: state.pin, by: 'admin', endpoint: url, type: 'gas' }).then(function (result) {
      state.saved = result.config;
      updateSyncBadge();
      if (!url) {
        status.className = 'connect-status';
        status.textContent = '연결을 해제했습니다. 기록은 이 브라우저에만 쌓입니다.';
        toast('연결을 해제했습니다.');
        return;
      }
      if (result.remote) {
        status.className = 'connect-status ok';
        status.textContent = '연결되었습니다. 설정을 구글 시트에 저장했습니다.';
        toast('구글 시트에 연결했습니다.', 'ok');
      } else {
        status.className = 'connect-status err';
        status.textContent = 'URL은 저장했지만 시트와 통신하지 못했습니다. 배포 상태와 PIN을 확인해 주세요.';
        toast('시트에 연결하지 못했습니다.', 'err');
      }
      reload();
    });
  }

  function testEndpoint() {
    var url = $('endpointInput').value.trim() || KEC.endpoint;
    var status = $('endpointStatus');
    if (!url) {
      status.className = 'connect-status err';
      status.textContent = '먼저 웹 앱 URL을 넣어 주세요.';
      return;
    }
    status.className = 'connect-status';
    status.textContent = '연결을 확인하는 중…';

    KEC.ping(url, 'gas').then(function (data) {
      if (data && data.ok) {
        status.className = 'connect-status ok';
        status.textContent = '연결 성공 · 버전 ' + (data.version || '-') +
          (typeof data.rows === 'number' ? ' · 쌓인 기록 ' + data.rows + '건' : '') +
          (data.configSavedAt ? ' · 저장된 설정 ' + data.configSavedAt : '');
      } else {
        status.className = 'connect-status err';
        status.textContent = '시트가 응답했지만 형식이 다릅니다. 스크립트 배포를 확인해 주세요.';
      }
    }).catch(function (error) {
      status.className = 'connect-status err';
      status.textContent = '연결하지 못했습니다. (' + (error && error.message ? error.message : '오류') + ') 배포 액세스가 ‘모든 사용자’인지 확인해 주세요.';
    });
  }

  function changePin() {
    var current = $('pinCurrent').value.trim();
    var next = $('pinNew').value.trim();
    var confirmValue = $('pinConfirm').value.trim();
    var status = $('pinStatus');

    if (!current || !next) {
      status.className = 'connect-status err';
      status.textContent = '지금 비밀번호와 새 비밀번호를 모두 넣어 주세요.';
      return;
    }
    if (next.length < 4) {
      status.className = 'connect-status err';
      status.textContent = '새 비밀번호는 4자리 이상으로 정해 주세요.';
      return;
    }
    if (next !== confirmValue) {
      status.className = 'connect-status err';
      status.textContent = '새 비밀번호 확인이 맞지 않습니다.';
      return;
    }

    verifyPin(current).then(function (ok) {
      if (!ok) {
        status.className = 'connect-status err';
        status.textContent = '지금 비밀번호가 맞지 않습니다.';
        return;
      }
      return storePin(next).then(function () {
        state.pin = next;
        KEC.setPin(next);
        $('pinCurrent').value = '';
        $('pinNew').value = '';
        $('pinConfirm').value = '';
        status.className = 'connect-status ok';
        status.textContent = '비밀번호를 바꿨습니다. 다음부터 새 비밀번호로 여세요.';
        toast('비밀번호를 바꿨습니다.', 'ok');
      });
    });
  }

  function clearEvents() {
    if (!confirm('이 브라우저에 쌓인 기록을 모두 지울까요? 구글 시트에 저장된 기록은 지워지지 않습니다.')) return;
    KEC.clearLocalEvents();
    $('localStatus').textContent = '이 브라우저 기록을 비웠습니다.';
    reload(true);
    toast('이 브라우저 기록을 비웠습니다.');
  }

  function clearConfig() {
    if (!confirm('이 브라우저에 저장한 설정을 지우고 기본값으로 돌릴까요?')) return;
    KEC.clearLocalConfig();
    var cfg = KEC.normalize(KEC.DEFAULTS);
    fillForm(cfg);
    pushPreview();
    toast('설정을 기본값으로 되돌렸습니다.');
  }

  /* ---------------------------------------------------------- */
  /* 기간 이동                                                   */
  /* ---------------------------------------------------------- */

  function shiftPeriod(direction) {
    if (state.period === 'day') state.anchor = addDays(state.anchor, direction);
    else if (state.period === 'week') state.anchor = addDays(state.anchor, direction * 7);
    else state.anchor = addMonths(state.anchor, direction);
    reload();
  }

  function setPeriod(period) {
    state.period = period;
    Array.prototype.forEach.call(doc.querySelectorAll('.seg'), function (seg) {
      seg.classList.toggle('is-active', seg.getAttribute('data-period') === period);
    });
    reload();
  }

  /* ---------------------------------------------------------- */
  /* 처음 열기                                                   */
  /* ---------------------------------------------------------- */

  function start() {
    updateSyncBadge();
    KEC.load().then(function (cfg) {
      /* 홈페이지 기본 설정(data/site-config.json)에만 들어 있는 웹 앱 주소도 함께 씁니다. */
      state.endpoint = cfg.sync.endpoint || KEC.endpoint || '';
      KEC.setPin(state.pin);
      fillForm(cfg);
      pushPreview();
      renderSettings();
      reload(true);
    }).catch(function () {
      fillForm(KEC.DEFAULTS);
      reload(true);
    });

    setTimeout(pushPreview, 600);
  }

  function bind() {
    $('gateForm').addEventListener('submit', handleLogin);

    Array.prototype.forEach.call(doc.querySelectorAll('.tab'), function (tab) {
      tab.addEventListener('click', function () { showTab(tab.getAttribute('data-tab')); });
    });

    Array.prototype.forEach.call(doc.querySelectorAll('.seg'), function (seg) {
      seg.addEventListener('click', function () { setPeriod(seg.getAttribute('data-period')); });
    });

    $('prevBtn').addEventListener('click', function () { shiftPeriod(-1); });
    $('nextBtn').addEventListener('click', function () { shiftPeriod(1); });
    $('dateInput').addEventListener('change', function () {
      var value = parseYmd($('dateInput').value);
      if (value) { state.anchor = value; reload(); }
    });
    $('refreshBtn').addEventListener('click', function () {
      reload().then(function () { toast('새로고침했습니다.'); });
    });

    Array.prototype.forEach.call(doc.querySelectorAll('.chip'), function (chip) {
      chip.addEventListener('click', function () {
        state.filter = chip.getAttribute('data-filter');
        Array.prototype.forEach.call(doc.querySelectorAll('.chip'), function (item) {
          item.classList.toggle('is-active', item === chip);
        });
        renderTable(state.events);
      });
    });

    ['evEnabled', 'evTag', 'evText', 'evMore', 'evHref',
      'ttLine1', 'ttLine2', 'ttSuffix', 'ttBottom', 'ttScale', 'ttAlign',
      'heroLead', 'cPhoneDisplay', 'cPhoneTel', 'cSms', 'cKakao'].forEach(function (id) {
      var el = $(id);
      var eventName = (el.tagName === 'SELECT' || el.type === 'checkbox') ? 'change' : 'input';
      el.addEventListener(eventName, function () {
        updateSliderLabels();
        updateMini();
        setDirty(true);
        schedulePreview();
      });
    });

    $('saveBtn').addEventListener('click', saveConfig);
    $('saveBtn2').addEventListener('click', saveConfig);
    $('exportBtn').addEventListener('click', exportJson);
    $('importBtn').addEventListener('click', function () { $('importFile').click(); });
    $('importFile').addEventListener('change', function (event) {
      importJson(event.target.files && event.target.files[0]);
      event.target.value = '';
    });
    $('defaultBtn').addEventListener('click', loadDefaults);

    $('previewReload').addEventListener('click', function () {
      var frame = $('previewFrame');
      frame.src = '../index.html?kec_preview=1&t=' + Date.now();
    });
    $('previewFrame').addEventListener('load', function () { setTimeout(pushPreview, 120); });

    $('endpointSave').addEventListener('click', saveEndpoint);
    $('endpointTest').addEventListener('click', testEndpoint);
    $('endpointClear').addEventListener('click', function () {
      $('endpointInput').value = '';
      saveEndpoint();
    });
    $('pinSave').addEventListener('click', changePin);
    $('clearEventsBtn').addEventListener('click', clearEvents);
    $('clearConfigBtn').addEventListener('click', clearConfig);

    $('logoutBtn').addEventListener('click', function () {
      lockApp();
      toast('로그아웃했습니다.');
    });

    window.addEventListener('message', function (event) {
      if (event.origin !== location.origin) return;
      if (event.data && event.data.type === 'kec:preview-ready') pushPreview();
    });

    window.addEventListener('beforeunload', function (event) {
      if (!state.dirty) return;
      event.preventDefault();
      event.returnValue = '';
    });
  }

  function init() {
    bind();

    /* 이미 비밀번호를 바꿨으면 초기 비밀번호 안내를 지웁니다. */
    try {
      if (localStorage.getItem(PIN_KEY)) {
        $('gateHint').innerHTML = '비밀번호를 잊으셨다면 이아름에게 알려 주세요. 저장된 설정은 그대로 지켜집니다.';
      }
    } catch (error) { /* 무시 */ }

    if (sessionValid()) {
      var savedPin = sessionPin();
      if (savedPin) { state.pin = savedPin; KEC.setPin(savedPin); }
      unlockApp();
      start();
    } else {
      $('gatePin').focus();
    }
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init);
  else init();
})();
