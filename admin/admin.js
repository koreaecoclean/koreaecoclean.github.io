/* ============================================================
   코리아 에코크린 — 홈페이지 관리자 (admin.js)
   · 로그인 잠금 / 매출·유입 통계 / 홈페이지 전체 편집 / 구글 시트 연결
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
    loading: false,
    /* 매출 */
    revenueRows: [],
    revenueSyncedAt: '',
    revenueAt: startOfDay(new Date()),
    revenueLoaded: false,
    /* 편집 */
    site: { texts: {}, media: {} },
    group: 'basic',
    uploading: 0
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

  /* 12,345,678 원 표기 */
  function won(value) {
    var n = Math.round(num(value));
    return n.toLocaleString('ko-KR');
  }

  function wonMark(value) {
    return won(value) + '원';
  }

  function toast(message, kind) {
    var el = $('toast');
    if (!el) return;
    el.textContent = message;
    el.className = 'toast show' + (kind ? ' ' + kind : '');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { el.className = 'toast' + (kind ? ' ' + kind : ''); }, 3400);
  }

  function debounce(fn, wait) {
    var timer = 0;
    return function () {
      var args = arguments;
      clearTimeout(timer);
      timer = setTimeout(function () { fn.apply(null, args); }, wait);
    };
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
      if (!session || Date.now() - session.at >= SESSION_HOURS * 3600 * 1000) return null;
      return session;
    } catch (error) {
      return null;
    }
  }

  /* 탭을 열어 둔 동안만 비밀번호를 들고 있습니다(탭을 닫으면 사라집니다).
     — 새로 고쳐도 시트 저장·조회를 다시 열쇠 없이 할 수 있게. */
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
    if (name === 'stats') { reload(); loadRevenue(); }
    if (name === 'edit') { pushPreview(); }
    if (name === 'settings') renderSettings();
  }

  /* ---------------------------------------------------------- */
  /* 기간 계산 (유입 통계)                                        */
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
  /* 유입 지표 정의                                              */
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
  /* 유입 통계 불러오기                                          */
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
  /* 유입 통계 화면                                              */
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
  /* 매출 · 팀장 지급 · 회사 수익                                  */
  /* ---------------------------------------------------------- */

  function monthKey(date) {
    return date.getFullYear() + '-' + pad2(date.getMonth() + 1);
  }

  function dateOf(value) {
    var text = String(value || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
    var date = new Date(text + 'T00:00:00+09:00');
    return isNaN(date.getTime()) ? null : date;
  }

  /* 그 달에 이 계약이 살아 있었는지 — 시작일·종료일로 판단합니다. */
  function rowActiveIn(row, monthStart) {
    var monthEnd = addMonths(monthStart, 1);
    var start = dateOf(row.start) || dateOf(row.date);
    var end = dateOf(row.end);
    if (start && start.getTime() >= monthEnd.getTime()) return false;
    if (end && end.getTime() < monthStart.getTime()) return false;
    return true;
  }

  function sumMonth(rows, monthStart) {
    var total = { amount: 0, leaderPay: 0, otherCost: 0, net: 0, sites: 0 };
    rows.forEach(function (row) {
      if (!rowActiveIn(row, monthStart)) return;
      total.amount += num(row.amount);
      total.leaderPay += num(row.leaderPay);
      total.otherCost += num(row.otherCost);
      total.net += num(row.net);
      total.sites += 1;
    });
    return total;
  }

  /* 팀장 이름이 여럿이면 지급액을 똑같이 나눠 셉니다(합계가 두 번 더해지지 않게). */
  function leadersOf(row) {
    return String(row.leader || '')
      .split(/[,，/·]+/)
      .map(function (name) { return name.trim(); })
      .filter(Boolean);
  }

  function leaderTotals(rows, monthStart) {
    var map = new Map();
    rows.forEach(function (row) {
      if (!rowActiveIn(row, monthStart)) return;
      var names = leadersOf(row);
      if (!names.length) names = ['담당 미지정'];
      var pay = num(row.leaderPay) / names.length;
      names.forEach(function (name) {
        var item = map.get(name) || { name: name, pay: 0, sites: 0 };
        item.pay += pay;
        item.sites += 1;
        map.set(name, item);
      });
    });
    return Array.from(map.values()).sort(function (a, b) { return b.pay - a.pay; });
  }

  function loadRevenue(force) {
    if (state.revenueLoaded && !force) return Promise.resolve();
    var text = $('revenueSyncText');

    if (!KEC.endpoint) {
      state.revenueLoaded = true;
      if (text) text.textContent = '구글 시트를 연결하면 현장 앱에서 등록한 계약 금액이 여기에 모입니다.';
      renderRevenue();
      return Promise.resolve();
    }

    if (text) text.textContent = '현장 앱에서 등록한 계약 금액을 불러오는 중…';

    return KEC.remoteRevenue(state.pin).then(function (result) {
      state.revenueLoaded = true;
      state.revenueRows = (result && result.rows) || [];
      state.revenueSyncedAt = (result && result.syncedAt) || '';
      renderRevenue();
    }).catch(function (error) {
      state.revenueLoaded = true;
      state.revenueError = (error && error.message) || '연결 오류';
      if (text) text.textContent = '매출 자료를 받지 못했습니다. (' + state.revenueError + ')';
      renderRevenue();
    });
  }

  function renderRevenue() {
    var monthStart = new Date(state.revenueAt.getFullYear(), state.revenueAt.getMonth(), 1);
    var prevStart = addMonths(monthStart, -1);
    var thisMonth = sumMonth(state.revenueRows, monthStart);
    var lastMonth = sumMonth(state.revenueRows, prevStart);

    $('revMonth').textContent = monthStart.getFullYear() + '년 ' + (monthStart.getMonth() + 1) + '월';

    var yearTotal = 0;
    for (var m = 0; m <= monthStart.getMonth(); m += 1) {
      yearTotal += sumMonth(state.revenueRows, new Date(monthStart.getFullYear(), m, 1)).amount;
    }

    var dayDiff = lastMonth.amount ? Math.round(((thisMonth.amount - lastMonth.amount) / lastMonth.amount) * 100) : null;

    $('moneyKpis').innerHTML =
      kpiCard('이번 달 총 수입(매출)', wonMark(thisMonth.amount), dayDiff === null
          ? (thisMonth.amount ? '지난달 기록 없음' : '아직 등록 없음')
          : (dayDiff > 0 ? '+' : '') + dayDiff + '% · 지난달 ' + wonMark(lastMonth.amount),
        dayDiff === null ? 'same' : (dayDiff > 0 ? 'up' : (dayDiff < 0 ? 'down' : 'same')), '#38bdf8', true) +
      kpiCard('올해 누계 매출', wonMark(yearTotal), monthStart.getFullYear() + '년 1월 ~ ' + (monthStart.getMonth() + 1) + '월', 'same', '#60a5fa', false) +
      kpiCard('팀장 지급 (이번 달)', wonMark(thisMonth.leaderPay), leaderTotals(state.revenueRows, monthStart).filter(function (row) { return row.pay > 0; }).length + '명 · 계약 기준', 'same', '#f2c96b', false) +
      kpiCard('회사 수익 (이번 달)', wonMark(thisMonth.net), '매출 − 팀장 지급 − 기타 비용', thisMonth.net > 0 ? 'up' : 'same', '#34d399', true);

    /* 월별 추이 — 최근 12개월 */
    var months = [];
    for (var i = 11; i >= 0; i -= 1) months.push(addMonths(monthStart, -i));
    var totals = months.map(function (month) { return sumMonth(state.revenueRows, month); });
    var max = totals.reduce(function (top, row) { return Math.max(top, row.amount); }, 0);

    $('moneyLegend').innerHTML =
      '<span><i style="background:#f2c96b"></i>팀장 지급</span><span><i style="background:#34d399"></i>회사 수익</span>';

    if (!max) {
      $('moneyChart').innerHTML = '<p class="chart-empty">아직 등록된 현장 계약이 없습니다.<br>현장 앱에서 현장을 등록하면 그 금액이 여기에 자동으로 잡힙니다.</p>';
    } else {
      $('moneyChart').innerHTML = months.map(function (month, index) {
        var row = totals[index];
        var height = Math.round((row.amount / max) * 88);
        var payShare = row.amount ? Math.round((row.leaderPay / row.amount) * height) : 0;
        var netShare = Math.max(0, height - payShare);
        return '<div class="bar-col money-col">' +
          (row.amount ? '<b style="bottom:calc(' + Math.max(height, 2) + '% + 3px)">' + Math.round(row.amount / 10000) + '만</b>' : '') +
          '<div class="bar-stack" style="height:' + Math.max(height, row.amount ? 2 : 0) + '%">' +
            (payShare ? '<span class="bar-seg" style="height:' + payShare + '%;background:#f2c96b" title="팀장 지급 ' + wonMark(row.leaderPay) + '"></span>' : '') +
            (netShare ? '<span class="bar-seg" style="height:' + netShare + '%;background:#34d399" title="회사 수익 ' + wonMark(row.net) + '"></span>' : '') +
          '</div>' +
          '<em>' + (month.getMonth() + 1) + '월</em>' +
        '</div>';
      }).join('');
    }

    /* 팀장별 */
    var leaders = leaderTotals(state.revenueRows, monthStart);
    var leaderSum = leaders.reduce(function (total, row) { return total + row.pay; }, 0);
    $('leaderTotal').textContent = leaders.filter(function (row) { return row.pay > 0; }).length + '명';
    $('leaderList').innerHTML = leaders.length
      ? leaders.map(function (row) {
          var pct = leaderSum ? Math.round((row.pay / leaderSum) * 100) : 0;
          return '<div class="channel-row">' +
            '<span>' + escapeHtml(row.name) + '<em class="tiny">' + row.sites + '곳</em></span>' +
            '<div class="channel-track"><div class="channel-fill" style="--accent:#f2c96b;width:' + pct + '%"></div></div>' +
            '<b>' + won(row.pay) + '<em>' + pct + '%</em></b>' +
          '</div>';
        }).join('')
      : '<p class="chart-empty">이 달에 팀장에게 나간 금액이 없습니다.<br>앱의 업장 정보에 도급가를 넣으면 여기에 잡힙니다.</p>';

    /* 현장별 내역 */
    var rows = state.revenueRows.filter(function (row) { return rowActiveIn(row, monthStart); })
      .sort(function (a, b) { return num(b.amount) - num(a.amount); });
    $('siteCount').textContent = rows.length ? rows.length + '곳' : '';
    $('moneyRows').innerHTML = rows.length
      ? rows.map(function (row) {
          return '<tr>' +
            '<td class="detail"><strong>' + escapeHtml(row.client || row.site || '(이름 없음)') + '</strong>' +
              (row.site && row.site !== row.client ? '<small>' + escapeHtml(row.site) + (row.code ? ' · ' + escapeHtml(row.code) : '') + '</small>' : '<small>' + escapeHtml(row.code || '') + '</small>') + '</td>' +
            '<td>' + escapeHtml(row.leader || '미지정') + '</td>' +
            '<td class="money">' + won(row.amount) + '</td>' +
            '<td class="money">' + won(row.leaderPay) + '</td>' +
            '<td class="money ' + (num(row.net) < 0 ? 'is-neg' : '') + '">' + won(row.net) + '</td>' +
          '</tr>';
        }).join('')
      : '<tr class="empty-row"><td colspan="5">이 달에 잡힌 현장이 없습니다.<br>현장 앱에서 현장(계약)을 등록하면 자동으로 채워집니다.</td></tr>';

    /* 안내줄 */
    var note = $('revenueNote');
    var text = $('revenueSyncText');
    var messages = [];
    if (!KEC.endpoint) {
      messages.push('<b>구글 시트가 연결되어 있지 않습니다.</b> [설정]에서 웹 앱 주소를 넣으면 앱에서 등록한 금액이 자동으로 모입니다.');
    } else {
      messages.push('현장 앱에서 등록·수정한 계약 금액이 자동으로 잡힙니다. 앱을 열 때마다 최신으로 맞춰집니다.');
      if (state.revenueSyncedAtWrong) { /* noop */ }
      if (!state.revenueRows.length) {
        messages.push('아직 올라온 현장이 없습니다. 앱에서 현장을 등록하고 앱을 한 번 열어 주세요.');
      }
    }
    if (note) {
      note.hidden = false;
      note.innerHTML = messages.join('<br>');
    }
    if (text) {
      text.textContent = state.revenueSyncedAt
        ? '현장 앱 마지막 동기화 ' + state.revenueSyncedAt.replace('T', ' ').slice(0, 16)
        : (KEC.endpoint ? '앱에서 아직 동기화한 기록이 없습니다.' : '현장 앱 등록 금액이 자동으로 잡힙니다');
    }
  }

  function kpiCard(label, value, foot, deltaClass, accent, main) {
    return '<div class="kpi' + (main ? ' is-main' : '') + '" style="--accent:' + accent + '">' +
      '<div class="kpi-top"><span class="kpi-dot"></span>' + label + '</div>' +
      '<div class="kpi-value">' + value + '</div>' +
      '<div class="kpi-foot"><span class="kpi-delta ' + deltaClass + '">' + foot + '</span></div>' +
    '</div>';
  }

  /* ---------------------------------------------------------- */
  /* 편집 — 섹션 목록과 칸 정의                                    */
  /* ---------------------------------------------------------- */

  function repeat(count, make) {
    var out = [];
    for (var i = 0; i < count; i += 1) out.push(make(i));
    return out;
  }

  var SCHEMA = [
    { id: 'basic', name: '상단 이벤트 띠', kind: 'custom', anchor: '.event-bar' },
    { id: 'heroTitle', name: '첫 화면 제목', kind: 'custom', anchor: '.hero-title' },
    { id: 'heroLead', name: '첫 화면 소개', kind: 'custom', anchor: '.hero-intro' },
    { id: 'contact', name: '연락처 · 카톡', kind: 'custom', anchor: '.site-footer' },
    {
      id: 'hero', name: '첫 화면 영상', anchor: '.hero-video-panel',
      fields: [
        { k: 'hero.video', label: '배경 영상', type: 'video' },
        { k: 'hero.poster', label: '영상이 안 뜰 때 보이는 사진', type: 'image' }
      ]
    },
    {
      id: 'about', name: '회사 소개', anchor: '#about',
      fields: [
        { k: 'about.eyebrow', label: '작은 제목 (About us)' },
        { k: 'about.title', label: '제목', type: 'html' },
        { k: 'about.body', label: '본문 (빈 줄로 문단 구분)', type: 'area' },
        { k: 'about.quote', label: '대표 인용문', type: 'html' },
        { k: 'about.quoteWho', label: '인용문 서명', type: 'html' },
        { k: 'about.ceoPhoto', label: '대표 사진', type: 'image' },
        { k: 'about.ceoRole', label: '대표 직함' },
        { k: 'about.ceoName', label: '대표 성함' },
        { k: 'about.ceoMeta', label: '대표 경력 한 줄' },
        { k: 'about.ceoCerts', label: '보유 자격 (줄바꿈 가능)', type: 'html' },
        { k: 'about.bizTitle', label: '사업장 안내 제목' },
        { k: 'about.biz.company', label: '상호' },
        { k: 'about.biz.ceo', label: '대표자' },
        { k: 'about.biz.bizNumber', label: '사업자등록번호' },
        { k: 'about.biz.openDate', label: '개업일' },
        { k: 'about.biz.address', label: '주소' },
        { k: 'about.biz.phone', label: '전화' },
        { k: 'about.biz.fax', label: '팩스' },
        { k: 'about.biz.email', label: '이메일' }
      ]
    },
    {
      id: 'history', name: '연혁', anchor: '#history',
      fields: [
        { k: 'history.eyebrow', label: '작은 제목 (History)' },
        { k: 'history.title', label: '제목' },
        { k: 'history.desc', label: '설명' }
      ].concat(repeat(5, function (i) {
        return [
          { k: 'history.' + i + '.year', label: (i + 1) + '번째 · 연도' },
          { k: 'history.' + i + '.title', label: (i + 1) + '번째 · 제목' },
          { k: 'history.' + i + '.desc', label: (i + 1) + '번째 · 설명' }
        ];
      }).reduce(function (a, b) { return a.concat(b); }, []))
    },
    {
      id: 'credentials', name: '자격 · 인증', anchor: '#credentials',
      fields: [
        { k: 'credentials.eyebrow', label: '작은 제목 (Credentials)' },
        { k: 'credentials.title', label: '제목' },
        { k: 'credentials.desc', label: '설명 (두 문장)', type: 'html' },
        { k: 'credentials.note', label: '아래 안내문' }
      ].concat(repeat(5, function (i) {   /* 5번째 = 방화관리사 2급(등록번호 나오면 여기에 입력) */
        return [
          { k: 'credentials.' + i + '.name', label: '자격증 ' + (i + 1) + ' · 이름' },
          { k: 'credentials.' + i + '.number', label: '자격증 ' + (i + 1) + ' · 등록번호' },
          { k: 'credentials.' + i + '.org', label: '자격증 ' + (i + 1) + ' · 발급기관' }
        ];
      }).reduce(function (a, b) { return a.concat(b); }, []))
    },
    {
      id: 'services', name: '업종 12가지', anchor: '#services',
      fields: [
        { k: 'services.eyebrow', label: '작은 제목 (Services)' },
        { k: 'services.title', label: '제목' },
        { k: 'services.desc', label: '설명', type: 'html' }
      ].concat(repeat(12, function (i) {
        return [
          { k: 'services.' + i + '.title', label: '카드 ' + pad2(i + 1) + ' · 제목' },
          { k: 'services.' + i + '.lead', label: '카드 ' + pad2(i + 1) + ' · 설명', type: 'area' }
        ];
      }).reduce(function (a, b) { return a.concat(b); }, []))
    },
    {
      id: 'videos', name: '현장 영상 3편', anchor: '#videos',
      fields: [
        { k: 'videos.eyebrow', label: '작은 제목 (Field video)' },
        { k: 'videos.title', label: '제목' },
        { k: 'videos.desc', label: '설명' }
      ].concat(repeat(3, function (i) {
        return [
          { k: 'videos.' + i + '.video', label: '영상 ' + (i + 1) + ' · 파일', type: 'video' },
          { k: 'videos.' + i + '.title', label: '영상 ' + (i + 1) + ' · 제목' },
          { k: 'videos.' + i + '.desc', label: '영상 ' + (i + 1) + ' · 설명' }
        ];
      }).reduce(function (a, b) { return a.concat(b); }, []))
    },
    {
      id: 'gallery', name: '갤러리 (현장 사진 12장)', anchor: '#gallery',
      fields: [
        { k: 'gallery.eyebrow', label: '작은 제목 (Work)' },
        { k: 'gallery.title', label: '제목' },
        { k: 'gallery.desc', label: '설명', type: 'html' },
        { k: 'gallery.note', label: '아래 안내문' }
      ].concat(repeat(12, function (i) {
        return [{ k: 'gallery.' + i + '.image', label: '사진 ' + pad2(i + 1), type: 'image' }];
      }).reduce(function (a, b) { return a.concat(b); }, []))
    },
    {
      id: 'contents', name: '현장 소식', anchor: '#contents',
      fields: [
        { k: 'contents.eyebrow', label: '작은 제목 (Field report)' },
        { k: 'contents.title', label: '제목' },
        { k: 'contents.desc', label: '설명', type: 'html' }
      ]
    },
    {
      id: 'monitoring', name: '고객 만족 모니터링', anchor: '#monitoring',
      fields: [
        { k: 'monitoring.eyebrow', label: '작은 제목' },
        { k: 'monitoring.title', label: '제목' },
        { k: 'monitoring.desc', label: '설명', type: 'area' }
      ]
    },
    {
      id: 'booking', name: '예약 · 이벤트', anchor: '#booking',
      fields: [
        { k: 'booking.eyebrow', label: '작은 제목 (Booking)' },
        { k: 'booking.title', label: '제목' },
        { k: 'booking.desc', label: '설명', type: 'area' },
        { k: 'booking.eventTag', label: '이벤트 띠 이름' },
        { k: 'booking.eventDesc', label: '이벤트 설명', type: 'area' },
        { k: 'booking.eventNote', label: '이벤트 작은 안내' }
      ]
    },
    {
      id: 'live', name: '실시간 문의', anchor: '#live-inquiries',
      fields: [
        { k: 'live.title', label: '제목' },
        { k: 'live.desc', label: '설명', type: 'html' },
        { k: 'live.note', label: '아래 안내문', type: 'area' }
      ]
    },
    {
      id: 'cta', name: '하단 상담 띠', anchor: '.cta-band',
      fields: [
        { k: 'cta.title', label: '제목', type: 'html' },
        { k: 'cta.desc', label: '설명', type: 'area' }
      ]
    },
    {
      id: 'clients', name: '주요 고객사', anchor: '#clients',
      fields: [
        { k: 'clients.eyebrow', label: '작은 제목 (Partners & Clients)' },
        { k: 'clients.title', label: '제목' },
        { k: 'clients.desc', label: '설명', type: 'area' }
      ]
    },
    {
      id: 'area', name: '서비스 지역', anchor: '#area',
      fields: [
        { k: 'area.eyebrow', label: '작은 제목 (Service Area)' },
        { k: 'area.title', label: '제목' },
        { k: 'area.desc', label: '설명', type: 'area' },
        { k: 'area.mapTitle', label: '지도 카드 · 회사명' },
        { k: 'area.mapAddress', label: '지도 카드 · 주소' },
        { k: 'area.mapImage', label: '지도 사진', type: 'image' }
      ]
    },
    {
      id: 'faq', name: '자주 묻는 질문', anchor: '#faq',
      fields: [
        { k: 'faq.eyebrow', label: '작은 제목 (FAQ)' },
        { k: 'faq.title', label: '제목' }
      ].concat(repeat(6, function (i) {
        return [
          { k: 'faq.' + i + '.q', label: '질문 ' + (i + 1) },
          { k: 'faq.' + i + '.a', label: '답변 ' + (i + 1), type: 'area' }
        ];
      }).reduce(function (a, b) { return a.concat(b); }, []))
    },
    {
      id: 'footer', name: '사업장 정보 (푸터)', anchor: '.site-footer',
      fields: [
        { k: 'footer.tagline', label: '회사 한 줄 소개', type: 'html' },
        { k: 'footer.infoTitle', label: '표 제목' },
        { k: 'footer.company', label: '상호' },
        { k: 'footer.ceo', label: '대표자' },
        { k: 'footer.bizNumber', label: '사업자등록번호' },
        { k: 'footer.openDate', label: '개업일' },
        { k: 'footer.address', label: '주소' },
        { k: 'footer.phone', label: '전화' },
        { k: 'footer.fax', label: '팩스' },
        { k: 'footer.email', label: '이메일' },
        { k: 'footer.bottom', label: '맨 아래 한 줄' }
      ]
    }
  ];

  /* 지금 값 — 관리자가 저장한 값이 있으면 그것, 없으면 홈페이지에 적힌 그대로 */
  function textValue(key) {
    var stored = state.saved && state.saved.text ? state.saved.text[key] : undefined;
    if (stored !== undefined && stored !== null && stored !== '') return stored;
    return state.site.texts[key] !== undefined ? state.site.texts[key] : '';
  }

  function mediaValue(key) {
    var stored = state.saved && state.saved.media ? state.saved.media[key] : null;
    if (stored && stored.src) return stored;
    var base = state.site.media[key];
    return base ? { src: base.src, poster: base.poster || '', kind: base.kind || 'image' } : { src: '', poster: '', kind: 'image' };
  }

  function setTextValue(key, value) {
    if (!state.saved) return;
    if (!state.saved.text) state.saved.text = {};
    state.saved.text[key] = value;
  }

  function setMediaValue(key, value) {
    if (!state.saved) return;
    if (!state.saved.media) state.saved.media = {};
    if (value && value.src) state.saved.media[key] = value;
    else delete state.saved.media[key];
  }

  /* ---------------------------------------------------------- */
  /* 편집 화면 그리기                                             */
  /* ---------------------------------------------------------- */

  function groupOf(id) {
    for (var i = 0; i < SCHEMA.length; i += 1) if (SCHEMA[i].id === id) return SCHEMA[i];
    return SCHEMA[0];
  }

  function renderNav() {
    $('secNav').innerHTML = SCHEMA.map(function (group, index) {
      return '<button type="button" class="sec-item' + (group.id === state.group ? ' is-active' : '') + '" data-group="' + group.id + '">' +
        '<span class="sec-num">' + (index + 1) + '</span>' + escapeHtml(group.name) +
      '</button>';
    }).join('');
  }

  function renderFields() {
    var host = $('dynGroups');
    host.innerHTML = SCHEMA.filter(function (group) { return group.kind !== 'custom'; }).map(function (group) {
      var body = (group.fields || []).map(function (field) {
        return field.type === 'image' || field.type === 'video' ? mediaFieldHtml(field) : textFieldHtml(field);
      }).join('');
      return '<section class="card form-card sec-group" data-group="' + group.id + '" hidden>' +
        '<h3>' + escapeHtml(group.name) + '</h3>' +
        '<p class="group-note">바꾸지 않은 칸은 지금 홈페이지 그대로 남습니다.</p>' +
        body +
      '</section>';
    }).join('');
  }

  function textFieldHtml(field) {
    var value = toEditable(textValue(field.k));
    var id = 'f-' + field.k.replace(/\./g, '-');
    if (field.type === 'area' || field.type === 'html' || String(value).indexOf('\n') > -1) {
      return '<label class="field field-wide"><span>' + escapeHtml(field.label) + '</span>' +
        '<textarea id="' + id + '" rows="' + (field.type === 'area' ? 4 : 3) + '" data-text-key="' + field.k + '">' + escapeHtml(value) + '</textarea>' +
        (field.type === 'html' ? '<em class="hint">줄바꿈은 &lt;br&gt; 대신 그냥 엔터로 넣으셔도 됩니다.</em>' : '') +
      '</label>';
    }
    return '<label class="field field-wide"><span>' + escapeHtml(field.label) + '</span>' +
      '<input type="text" id="' + id + '" data-text-key="' + field.k + '" value="' + escapeHtml(value) + '"></label>';
  }

  function mediaFieldHtml(field) {
    var value = mediaValue(field.k);
    var isVideo = field.type === 'video';
    var preview = '';
    if (value.src) {
      preview = isVideo
        ? '<video class="media-thumb" src="' + escapeHtml(value.src) + '"' + (value.poster ? ' poster="' + escapeHtml(value.poster) + '"' : '') + ' muted playsinline preload="metadata"></video>'
        : '<img class="media-thumb" src="' + escapeHtml(value.src) + '" alt="">';
    } else {
      preview = '<span class="media-empty">아직 없음</span>';
    }
    return '<div class="field field-wide media-field" data-media-field="' + field.k + '" data-media-type="' + (isVideo ? 'video' : 'image') + '">' +
      '<span>' + escapeHtml(field.label) + '</span>' +
      '<div class="media-box">' +
        '<div class="media-preview">' + preview + '</div>' +
        '<div class="media-body">' +
          '<p class="media-name" data-media-name>' + escapeHtml(shortSrc(value.src)) + '</p>' +
          '<div class="media-actions">' +
            '<label class="btn btn-ghost btn-sm">' + (isVideo ? '영상 올리기' : '사진 올리기') +
              '<input type="file" hidden data-media-file="' + field.k + '" accept="' + (isVideo ? 'video/mp4,video/quicktime' : 'image/jpeg,image/png,image/webp') + '">' +
            '</label>' +
            '<button type="button" class="btn btn-ghost btn-sm" data-media-reset="' + field.k + '">원래대로</button>' +
          '</div>' +
          '<input type="text" class="media-url" data-media-src="' + field.k + '" value="' + escapeHtml(value.src) + '" placeholder="또는 주소 직접 입력 (assets/… , https://…)">' +
          '<em class="hint">' + (isVideo
            ? 'mp4 · mov / 40MB까지 — 올리면 드라이브에 저장되고 홈페이지에 바로 붙습니다.'
            : 'jpg · png · webp / 10MB까지 — 올리면 드라이브에 저장되고 홈페이지에 바로 붙습니다.') + '</em>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  /* textarea 에 보여 줄 값 — 문단(<p>·<br>)만 있는 글은 읽기 좋게 풀어서 보여 줍니다. */
  function toEditable(value) {
    var raw = String(value == null ? '' : value);
    if (!/<[a-z][^>]*>/i.test(raw)) return raw;
    if (/<(?!\/?(?:p|br)\b)[a-z]/i.test(raw)) return raw;
    var text = raw
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n\n')
      .replace(/<p[^>]*>/gi, '')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'");
    return text.replace(/\n{3,}/g, '\n\n').trim();
  }

  function shortSrc(src) {
    var text = String(src || '');
    if (!text) return '아직 사진이 없습니다.';
    if (text.indexOf('lh3.googleusercontent.com') > -1 || text.indexOf('drive.google.com') > -1) return '드라이브에 올린 파일';
    return text.split('?')[0].split('/').slice(-2).join('/');
  }

  function showGroup(id, options) {
    state.group = id;
    var group = groupOf(id);
    Array.prototype.forEach.call(doc.querySelectorAll('.sec-item'), function (item) {
      item.classList.toggle('is-active', item.getAttribute('data-group') === id);
    });
    Array.prototype.forEach.call(doc.querySelectorAll('.sec-group'), function (node) {
      node.hidden = node.getAttribute('data-group') !== id;
    });
    var body = $('secBody');
    if (body) body.scrollTop = 0;
    if (group.anchor) focusPreview(group.anchor);
    if (options && options.scroll) {
      var active = doc.querySelector('.sec-item.is-active');
      if (active && active.scrollIntoView) active.scrollIntoView({ block: 'nearest', inline: 'center' });
    }
  }

  /* 미리보기 창을 그 섹션으로 이동 */
  function focusPreview(anchor) {
    var frame = $('previewFrame');
    if (!frame || !frame.contentWindow) return;
    try {
      frame.contentWindow.postMessage({ type: 'kec:focus', selector: anchor }, location.origin);
    } catch (error) { /* 무시 */ }
    var previewNote = $('previewNote');
    if (previewNote) previewNote.textContent = '미리보기가 고른 부분으로 이동했습니다. 저장하면 모든 방문자에게 반영됩니다.';
  }

  /* ---------------------------------------------------------- */
  /* 편집 — 저장 · 미리보기 · 되돌리기                             */
  /* ---------------------------------------------------------- */

  function collectForm() {
    var base = state.saved ? JSON.parse(JSON.stringify(state.saved)) : KEC.normalize(KEC.DEFAULTS);
    base.version = 2;
    base.updatedBy = 'admin';
    base.eventBar = {
      enabled: $('evEnabled').checked,
      tag: $('evTag').value,
      text: $('evText').value,
      more: $('evMore').value,
      href: $('evHref').value
    };
    base.heroTitle = {
      line1: $('ttLine1').value,
      line2: $('ttLine2').value,
      line2Suffix: $('ttSuffix').value,
      bottom: num($('ttBottom').value),
      align: $('ttAlign').value,
      scale: num($('ttScale').value)
    };
    base.heroLead = $('heroLead').value;
    base.contact = {
      phoneDisplay: $('cPhoneDisplay').value,
      phoneTel: $('cPhoneTel').value,
      smsNumber: $('cSms').value,
      kakaoUrl: $('cKakao').value
    };
    base.sync = {
      endpoint: state.endpoint || (base.sync && base.sync.endpoint) || '',
      type: 'gas'
    };
    return KEC.normalize(base);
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
    var text = dirty ? '아직 저장하지 않은 수정이 있습니다.' : '저장된 내용과 같습니다.';
    [$('saveState'), $('saveState2')].forEach(function (el) {
      if (!el) return;
      el.classList.toggle('is-dirty', dirty);
      el.textContent = text;
    });
  }

  var previewTimer = 0;

  function pushPreview() {
    var frame = $('previewFrame');
    if (!frame || !frame.contentWindow) return;
    try {
      frame.contentWindow.postMessage({ type: 'kec:config', config: collectForm() }, location.origin);
    } catch (error) { /* 미리보기 창이 없으면 무시 */ }
  }

  var schedulePreview = debounce(pushPreview, 160);

  function saveConfig() {
    var cfg = collectForm();
    var buttons = [$('saveBtn'), $('saveBtn2')];
    buttons.forEach(function (button) { if (button) button.disabled = true; });

    KEC.save(cfg, { pin: state.pin, by: 'admin', endpoint: state.endpoint || KEC.endpoint || '', type: 'gas' }).then(function (result) {
      buttons.forEach(function (button) { if (button) button.disabled = false; });
      state.saved = result.config;
      setDirty(false);
      updateSyncBadge();
      pushPreview();
      renderSavedAt();
      toast(result.message, result.remote ? 'ok' : (result.ok ? '' : 'err'));
      if (result.remote) loadRevenue(true);
    }).catch(function (error) {
      buttons.forEach(function (button) { if (button) button.disabled = false; });
      toast('저장하지 못했습니다. (' + (error && error.message ? error.message : '오류') + ')', 'err');
    });
  }

  function renderSavedAt() {
    var el = $('savedAtText');
    if (!el) return;
    var at = state.saved && state.saved.savedAt ? new Date(state.saved.savedAt) : null;
    el.textContent = at
      ? '마지막 저장 ' + at.getFullYear() + '.' + pad2(at.getMonth() + 1) + '.' + pad2(at.getDate()) + ' ' + pad2(at.getHours()) + ':' + pad2(at.getMinutes()) + ' · 모든 방문자에게 반영됨'
      : '아직 저장한 적이 없습니다.';
  }

  function undoLastSave() {
    if (!KEC.endpoint) {
      toast('구글 시트를 연결하면 직전 저장으로 되돌릴 수 있습니다.', 'err');
      return;
    }
    var button = $('undoBtn');
    if (button) button.disabled = true;
    KEC.remoteVersions(state.pin).then(function (versions) {
      if (!versions.length) {
        toast('되돌릴 저장 기록이 아직 없습니다.');
        return null;
      }
      return KEC.remoteVersion(versions[0].at, state.pin).then(function (cfg) {
        fillForm(cfg, { keepTexts: false });
        pushPreview();
        setDirty(true);
        toast('직전 저장 상태(' + versions[0].at.replace('T', ' ').slice(5, 16) + ')를 불러왔습니다. [저장]을 누르면 적용됩니다.');
        return null;
      });
    }).catch(function (error) {
      toast('되돌리지 못했습니다. (' + (error && error.message ? error.message : '오류') + ')', 'err');
    }).then(function () {
      if (button) button.disabled = false;
    });
  }

  function fillForm(cfg, options) {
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
    renderNav();
    renderFields();
    bindFields();
    showGroup(state.group);
    renderSavedAt();
    setDirty(false);
  }

  function loadDefaults() {
    if (!confirm('기본값으로 되돌릴까요? 지금 적은 내용은 사라집니다. (저장 전에는 홈페이지에 적용되지 않습니다)')) return;
    var defaults = KEC.normalize(KEC.DEFAULTS);
    defaults.sync = { endpoint: state.endpoint, type: 'gas' };
    fillForm(defaults);
    pushPreview();
    setDirty(true);
    toast('기본값을 불러왔습니다. [저장]을 누르면 적용됩니다.');
  }

  /* ---------------------------------------------------------- */
  /* 편집 — 칸 조작                                               */
  /* ---------------------------------------------------------- */

  function bindFields() {
    Array.prototype.forEach.call(doc.querySelectorAll('[data-text-key]'), function (input) {
      input.addEventListener('input', function () {
        setTextValue(input.getAttribute('data-text-key'), input.value);
        setDirty(true);
        schedulePreview();
      });
    });

    Array.prototype.forEach.call(doc.querySelectorAll('[data-media-file]'), function (input) {
      input.addEventListener('change', function () {
        var file = input.files && input.files[0];
        input.value = '';
        if (file) uploadField(input.getAttribute('data-media-file'), file);
      });
    });

    Array.prototype.forEach.call(doc.querySelectorAll('[data-media-src]'), function (input) {
      input.addEventListener('change', function () {
        var key = input.getAttribute('data-media-src');
        var value = input.value.trim();
        var current = mediaValue(key);
        setMediaValue(key, value ? { src: value, poster: current.poster, kind: current.kind } : null);
        refreshMediaBox(key);
        setDirty(true);
        schedulePreview();
      });
    });

    Array.prototype.forEach.call(doc.querySelectorAll('[data-media-reset]'), function (button) {
      button.addEventListener('click', function () {
        var key = button.getAttribute('data-media-reset');
        setMediaValue(key, null);
        refreshMediaBox(key);
        setDirty(true);
        schedulePreview();
      });
    });
  }

  function uploadField(key, file) {
    var isVideo = /^video\//.test(file.type) || /\.(mp4|mov)$/i.test(file.name);
    var limit = isVideo ? 40 * 1024 * 1024 : 10 * 1024 * 1024;
    var allowed = isVideo
      ? /^(video\/mp4|video\/quicktime)$/.test(file.type) || /\.(mp4|mov)$/i.test(file.name)
      : /^(image\/jpeg|image\/png|image\/webp)$/.test(file.type) || /\.(jpg|jpeg|png|webp)$/i.test(file.name);

    if (!allowed) {
      toast(isVideo ? '영상은 mp4 · mov 만 올릴 수 있습니다.' : '사진은 jpg · png · webp 만 올릴 수 있습니다.', 'err');
      return;
    }
    if (file.size > limit) {
      toast('파일이 너무 큽니다. ' + (isVideo ? '영상은 40MB' : '사진은 10MB') + '까지 올릴 수 있습니다.', 'err');
      return;
    }

    var box = doc.querySelector('[data-media-field="' + key + '"]');
    if (box) box.classList.add('is-uploading');
    state.uploading += 1;
    var nameEl = box ? box.querySelector('[data-media-name]') : null;
    if (nameEl) nameEl.textContent = '올리는 중… ' + file.name;

    KEC.uploadMedia(file, state.pin).then(function (result) {
      setMediaValue(key, {
        src: result.url,
        poster: result.poster || '',
        kind: result.kind || (isVideo ? 'video' : 'image')
      });
      refreshMediaBox(key);
      setDirty(true);
      schedulePreview();
      toast('올렸습니다. [저장]을 눌러야 홈페이지에 적용됩니다.', 'ok');
    }).catch(function (error) {
      toast('올리지 못했습니다. (' + (error && error.message ? error.message : '오류') + ')', 'err');
      if (nameEl) nameEl.textContent = shortSrc(mediaValue(key).src);
    }).then(function () {
      state.uploading -= 1;
      if (box) box.classList.remove('is-uploading');
    });
  }

  function refreshMediaBox(key) {
    var box = doc.querySelector('[data-media-field="' + key + '"]');
    if (!box) return;
    var value = mediaValue(key);
    var isVideo = box.getAttribute('data-media-type') === 'video';
    var preview = box.querySelector('.media-preview');
    var nameEl = box.querySelector('[data-media-name]');
    var urlEl = box.querySelector('[data-media-src]');
    if (preview) {
      preview.innerHTML = value.src
        ? (isVideo
            ? '<video class="media-thumb" src="' + escapeHtml(value.src) + '"' + (value.poster ? ' poster="' + escapeHtml(value.poster) + '"' : '') + ' muted playsinline preload="metadata"></video>'
            : '<img class="media-thumb" src="' + escapeHtml(value.src) + '" alt="">')
        : '<span class="media-empty">아직 없음</span>';
    }
    if (nameEl) nameEl.textContent = shortSrc(value.src);
    if (urlEl) urlEl.value = value.src || '';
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
      ? '연결되어 있습니다. 모든 방문자의 기록과 편집 내용이 구글 시트에 쌓입니다.'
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
      loadRevenue(true);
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
          (typeof data.revenueRows === 'number' ? ' · 매출 ' + data.revenueRows + '건' : '') +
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

  function shiftRevenueMonth(direction) {
    state.revenueAt = addMonths(state.revenueAt, direction);
    renderRevenue();
  }

  /* ---------------------------------------------------------- */
  /* 처음 열기                                                   */
  /* ---------------------------------------------------------- */

  function start() {
    updateSyncBadge();
    KEC.load().then(function (cfg) {
      state.endpoint = cfg.sync.endpoint || KEC.endpoint || '';
      KEC.setPin(state.pin);
      state.saved = cfg;
      renderSettings();
      renderSavedAt();
      reload(true);
      loadRevenue();
      /* 편집 칸에 쓸 '지금 홈페이지 글자'를 읽어 옵니다. */
      return KEC.readSiteContent().then(function (content) {
        state.site = content;
        fillForm(state.saved);
        pushPreview();
      }).catch(function () {
        state.site = { texts: {}, media: {} };
        fillForm(state.saved);
      });
    }).catch(function () {
      fillForm(KEC.DEFAULTS);
      reload(true);
    });

    setTimeout(pushPreview, 800);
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

    $('revPrev').addEventListener('click', function () { shiftRevenueMonth(-1); });
    $('revNext').addEventListener('click', function () { shiftRevenueMonth(1); });
    $('revenueRefresh').addEventListener('click', function () {
      loadRevenue(true).then(function () { toast('새로고침했습니다.'); });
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
    $('undoBtn').addEventListener('click', undoLastSave);
    $('defaultBtn').addEventListener('click', loadDefaults);

    $('secNav').addEventListener('click', function (event) {
      var button = event.target.closest('[data-group]');
      if (button) showGroup(button.getAttribute('data-group'), { scroll: true });
    });

    $('previewReload').addEventListener('click', function () {
      var frame = $('previewFrame');
      frame.src = '../index.html?kec_preview=1&t=' + Date.now();
    });
    $('previewFrame').addEventListener('load', function () { setTimeout(pushPreview, 160); });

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

    try {
      if (localStorage.getItem(PIN_KEY)) {
        $('gateHint').innerHTML = '비밀번호를 잊으셨다면 이아름에게 알려 주세요. 저장된 설정은 그대로 지켜집니다.';
      }
    } catch (error) { /* 무시 */ }

    if (sessionValid()) {
      var session = sessionValid();
      state.pin = (session && session.pin) || '';
      KEC.setPin(state.pin);
      if (!state.pin) {
        /* 비밀번호를 들고 있지 않은 옛 세션은 다시 열어야 합니다(시트 저장에 필요). */
        lockApp();
        return;
      }
      unlockApp();
      start();
    } else {
      $('gatePin').focus();
    }
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init);
  else init();
})();
