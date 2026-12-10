/* ============================================================
   코리아 에코크린 — 홈페이지 설정 · 유입 통계 어댑터 (site-sync.js)
   ------------------------------------------------------------
   · 홈페이지(index.html)와 관리자 페이지(admin/)가 함께 씁니다.
   · 설정 읽기 순서:  구글 시트(Apps Script) → 이 브라우저 저장 → data/site-config.json → 기본값
   · 저장 위치:       웹앱 URL이 연결되어 있으면 구글 시트, 없으면 이 브라우저에 저장
   · 통계 기록:       브라우저에 남기고, 웹앱이 연결되어 있으면 구글 시트에 함께 보냅니다.

   [Google Apps Script 웹앱 표준 프로토콜]
   · POST { action:'logEvent', timestamp, eventType, label, device, page, metaJson }
   · POST { action:'saveConfig', pin, config }
   · GET  ?action=getConfig
   · GET  ?action=getStats&pin=...&from=...&to=...
   · GET  ?action=ping

   eventType: video_play · video_sound · kakao_click · call_click · sms_click · booking_submit · page_view
   ============================================================ */
(function (global) {
  'use strict';

  var CONFIG_KEY = 'kecSiteConfig.v1';
  var EVENTS_KEY = 'kecAdminEvents.v1';
  var EVENT_LIMIT = 3000;
  var SCRIPT_BASE = (function () {
    var script = document.currentScript;
    if (script && script.src) return script.src.replace(/[^/]*$/, '');
    return location.origin + '/';
  })();
  var CONFIG_FILE = SCRIPT_BASE + 'data/site-config.json';

  var DEFAULT_PHONE = '0507-1317-8369';

  var DEFAULTS = {
    version: 1,
    savedAt: 0,
    updatedBy: 'default',
    eventBar: {
      enabled: true,
      tag: 'SPECIAL EVENT',
      text: '무료 상담 후 <b>1년 정기청소 계약</b> 체결 시 <strong>대청소 무료 진행</strong>',
      more: '예약 상담하기',
      href: '#booking'
    },
    heroTitle: {
      line1: '고객님의 공간을,',
      line2: "17년의 '노하우'로",
      line2Suffix: ' 완벽하게 케어합니다.',
      bottom: 0,
      align: 'left',
      scale: 1
    },
    heroLead:
      '사무실, 병원, 상가, 식당, 헬스장, 사우나 등등 사람이 하루의 대부분을 보내는 ' +
      '공간을 정기적으로 케어합니다. 현장을 먼저 살피고, 그 공간에 맞는 청소공정으로 ' +
      '쾌적한 공간을 선사합니다.',
    contact: {
      phoneDisplay: '0507-1317-8369',
      phoneTel: '0507-1317-8369',
      smsNumber: '050713178369',
      kakaoUrl: 'https://pf.kakao.com/_lzxoKb/chat'
    },
    /* 섹션별 글자 — 키 하나가 홈페이지의 한 자리(data-kec-text)와 짝을 이룹니다. */
    text: {},
    /* 섹션별 사진·영상 — { src, poster } (data-kec-media) */
    media: {},
    sync: { endpoint: '', type: 'gas' }
  };

  var state = {
    config: clone(DEFAULTS),
    source: 'default',
    preview: false,
    overridden: false,
    tracking: false,
    ready: false,
    appliedPhone: DEFAULT_PHONE,
    endpoint: '',
    pin: '',
    remoteError: '',
    queue: []
  };

  /* ---------------------------------------------------------- */
  /* 작은 도구                                                   */
  /* ---------------------------------------------------------- */

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function isObject(value) {
    return value && typeof value === 'object' && !Array.isArray(value);
  }

  function merge(base, patch) {
    var out = clone(base);
    if (!isObject(patch)) return out;
    Object.keys(patch).forEach(function (key) {
      if (isObject(out[key]) && isObject(patch[key])) out[key] = merge(out[key], patch[key]);
      else if (patch[key] !== undefined && patch[key] !== null) out[key] = patch[key];
    });
    return out;
  }

  /* 제목 둘째 줄 뒤에 붙는 말 — 앞 한 칸 띄어쓰기는 살리고 나머지만 정리합니다. */
  function suffixText(value, max) {
    var out = String(value == null ? '' : value).replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ');
    out = out.replace(/\s+$/, '');
    if (!out.trim()) return '';
    if (max && out.length > max) out = out.slice(0, max).replace(/\s+$/, '');
    return out;
  }

  function text(value, max) {
    var out = String(value == null ? '' : value).replace(/\r\n/g, '\n').trim();
    if (max && out.length > max) out = out.slice(0, max);
    return out;
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* 이벤트 띠 문구에는 <b> <strong> <em> <br> 만 허용합니다. */
  function sanitizeInline(html) {
    return String(html == null ? '' : html)
      .replace(/<\s*(\/?)\s*(b|strong|em|br)\b[^>]*>/gi, '<$1' + '$2>')
      .replace(/<(?!\/?(?:b|strong|em|br)\s*>)[^>]*>/gi, '');
  }

  /*
   * 섹션 글자는 <p> <br> <b> <strong> <em> <i> <ul> <li> <span> 까지만 허용합니다.
   * (관리자 화면에서 직접 쓴 글이라도 홈페이지에 넣기 전에 한 번 걸러 둡니다.)
   */
  var RICH_TAGS = ['p', 'br', 'b', 'strong', 'em', 'i', 'ul', 'li', 'span'];

  function sanitizeRich(html) {
    return String(html == null ? '' : html)
      .replace(/<\s*(\/?)\s*(p|br|b|strong|em|i|ul|li|span)\b[^>]*>/gi, '<$1' + '$2>')
      .replace(/<(?!\/?(?:p|br|b|strong|em|i|ul|li|span)\s*>)[^>]*>/gi, '');
  }

  /* 새로 쓴 글(태그 없이 줄바꿈만 있는 글)을 홈페이지 모양으로 바꿉니다. */
  function toRichHtml(key, value) {
    var raw = String(value == null ? '' : value);
    if (/<[a-z][^>]*>/i.test(raw)) return sanitizeRich(raw);
    var escaped = escapeHtml(raw).replace(/\r\n/g, '\n');
    if (/\.body$/.test(key) || /\.a$/.test(key) || /\.desc$/.test(key)) {
      var blocks = escaped.split(/\n{2,}/).filter(function (block) { return block.trim(); });
      if (blocks.length > 1) return blocks.map(function (block) { return '<p>' + block.replace(/\n/g, '<br>') + '</p>'; }).join('');
    }
    return escaped.replace(/\n/g, '<br>');
  }

  function normalizeTextMap(map) {
    var out = {};
    if (!isObject(map)) return out;
    Object.keys(map).forEach(function (key) {
      if (!/^[a-z0-9]+(?:\.[a-z0-9]+)+$/i.test(key)) return;
      var value = map[key];
      if (typeof value !== 'string') return;
      if (value.length > 4000) value = value.slice(0, 4000);
      out[key] = value;
    });
    return out;
  }

  function normalizeMediaMap(map) {
    var out = {};
    if (!isObject(map)) return out;
    Object.keys(map).forEach(function (key) {
      if (!/^[a-z0-9]+(?:\.[a-z0-9]+)+$/i.test(key)) return;
      var item = map[key];
      if (!item) return;
      if (typeof item === 'string') item = { src: item };
      if (!isObject(item)) return;
      var src = text(item.src, 800);
      if (!src) return;
      out[key] = {
        src: src,
        poster: text(item.poster, 800),
        kind: item.kind === 'video' ? 'video' : 'image'
      };
    });
    return out;
  }

  function digits(value) {
    return String(value == null ? '' : value).replace(/[^0-9]/g, '');
  }

  function clamp(number, min, max) {
    number = Number(number);
    if (!isFinite(number)) number = min;
    return Math.min(max, Math.max(min, number));
  }

  function normalize(raw) {
    var cfg = merge(DEFAULTS, raw || {});

    cfg.version = Number(cfg.version) || 1;
    cfg.savedAt = Number(cfg.savedAt) || 0;
    cfg.updatedBy = text(cfg.updatedBy, 60) || 'default';

    var bar = cfg.eventBar || {};
    cfg.eventBar = {
      enabled: bar.enabled !== false,
      tag: text(bar.tag, 24) || DEFAULTS.eventBar.tag,
      text: sanitizeInline(text(bar.text, 160)) || DEFAULTS.eventBar.text,
      more: text(bar.more, 24) || DEFAULTS.eventBar.more,
      href: text(bar.href, 120) || DEFAULTS.eventBar.href
    };

    var title = cfg.heroTitle || {};
    cfg.heroTitle = {
      line1: text(title.line1, 40),
      line2: text(title.line2, 40),
      line2Suffix: suffixText(title.line2Suffix, 17),
      bottom: Math.round(clamp(title.bottom, 0, 240)),
      align: title.align === 'center' ? 'center' : 'left',
      scale: Math.round(clamp(title.scale, 0.6, 1.6) * 100) / 100
    };

    cfg.heroLead = text(cfg.heroLead, 400) || DEFAULTS.heroLead;

    var contact = cfg.contact || {};
    var phoneDisplay = text(contact.phoneDisplay, 24) || DEFAULTS.contact.phoneDisplay;
    var phoneTel = text(contact.phoneTel, 24) || phoneDisplay;
    cfg.contact = {
      phoneDisplay: phoneDisplay,
      phoneTel: phoneTel,
      smsNumber: digits(contact.smsNumber) || digits(phoneDisplay) || DEFAULTS.contact.smsNumber,
      kakaoUrl: text(contact.kakaoUrl, 300) || DEFAULTS.contact.kakaoUrl
    };
    if (!/^https?:\/\//i.test(cfg.contact.kakaoUrl)) cfg.contact.kakaoUrl = DEFAULTS.contact.kakaoUrl;

    var sync = cfg.sync || {};
    cfg.sync = {
      endpoint: text(sync.endpoint, 500),
      type: sync.type === 'firebase' ? 'firebase' : 'gas'
    };

    cfg.text = normalizeTextMap(cfg.text);
    cfg.media = normalizeMediaMap(cfg.media);

    return cfg;
  }

  /* ---------------------------------------------------------- */
  /* 섹션별 글자 · 사진 · 영상                                    */
  /* ---------------------------------------------------------- */

  function nodesFor(attr, key) {
    try {
      return document.querySelectorAll('[' + attr + '="' + key + '"]');
    } catch (error) {
      return [];
    }
  }

  /* 처음 화면 그대로의 값을 한 번 기억해 둡니다 — 나중에 설정이 비워지면 이 값으로 되돌립니다. */
  var originals = { text: {}, media: {}, captured: false };

  function captureOriginals() {
    if (originals.captured) return;
    Array.prototype.forEach.call(document.querySelectorAll('[data-kec-text]'), function (node) {
      var key = node.getAttribute('data-kec-text');
      if (key && originals.text[key] === undefined) originals.text[key] = node.innerHTML;
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-kec-media]'), function (node) {
      var key = node.getAttribute('data-kec-media');
      if (key && originals.media[key] === undefined) {
        originals.media[key] = { src: node.getAttribute('src') || '', poster: node.getAttribute('poster') || '' };
      }
    });
    originals.captured = true;
  }

  function applyText(map) {
    captureOriginals();
    map = isObject(map) ? map : {};

    /* 설정에서 빠진 자리는 홈페이지 원래 글자로 되돌립니다. */
    Object.keys(originals.text).forEach(function (key) {
      if (map[key] !== undefined) return;
      Array.prototype.forEach.call(nodesFor('data-kec-text', key), function (node) {
        if (node.innerHTML !== originals.text[key]) node.innerHTML = originals.text[key];
      });
    });

    Object.keys(map).forEach(function (key) {
      var list = nodesFor('data-kec-text', key);
      if (!list.length) return;
      var html = toRichHtml(key, map[key]);
      Array.prototype.forEach.call(list, function (node) {
        if (node.innerHTML !== html) node.innerHTML = html;
      });
    });
  }

  function applyMedia(map) {
    captureOriginals();
    map = isObject(map) ? map : {};

    /* 설정에서 빠진 자리는 원래 사진·영상으로 되돌립니다. */
    Object.keys(originals.media).forEach(function (key) {
      if (map[key] && map[key].src) return;
      var base = originals.media[key];
      Array.prototype.forEach.call(nodesFor('data-kec-media', key), function (node) {
        var tag = node.tagName ? node.tagName.toLowerCase() : '';
        if (base.src && node.getAttribute('src') !== base.src) {
          node.setAttribute('src', base.src);
          if (tag === 'video') {
            if (base.poster) node.setAttribute('poster', base.poster);
            try { node.load(); } catch (error) { /* 무시 */ }
          }
        } else if (tag === 'video' && base.poster && node.getAttribute('poster') !== base.poster) {
          node.setAttribute('poster', base.poster);
        }
      });
    });

    Object.keys(map).forEach(function (key) {
      var item = map[key];
      if (!item || !item.src) return;
      Array.prototype.forEach.call(nodesFor('data-kec-media', key), function (node) {
        var tag = node.tagName ? node.tagName.toLowerCase() : '';
        if (tag === 'video') {
          if (node.getAttribute('src') !== item.src) {
            node.setAttribute('src', item.src);
            if (item.poster) node.setAttribute('poster', item.poster);
            try { node.load(); } catch (error) { /* 무시 */ }
          } else if (item.poster && node.getAttribute('poster') !== item.poster) {
            node.setAttribute('poster', item.poster);
          }
        } else if (tag === 'img' || tag === 'source') {
          if (node.getAttribute('src') !== item.src) node.setAttribute('src', item.src);
        }
      });
    });
  }

  /* 관리자 화면에서 지금 홈페이지에 적힌 글자·사진을 그대로 읽어 옵니다.
     — 편집 칸을 열었을 때 비어 있지 않고 '지금 홈페이지 모습'에서 시작하게. */
  function readSiteContent() {
    return withTimeout(fetch(CONFIG_FILE.replace('data/site-config.json', 'index.html') + '?t=' + Date.now(), { cache: 'no-store' })
      .then(function (response) {
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return response.text();
      })
      .then(function (html) {
        var parsed = new DOMParser().parseFromString(html, 'text/html');
        var texts = {};
        var media = {};
        Array.prototype.forEach.call(parsed.querySelectorAll('[data-kec-text]'), function (node) {
          var key = node.getAttribute('data-kec-text');
          if (key) texts[key] = node.innerHTML;
        });
        Array.prototype.forEach.call(parsed.querySelectorAll('[data-kec-media]'), function (node) {
          var key = node.getAttribute('data-kec-media');
          if (!key) return;
          media[key] = {
            src: node.getAttribute('src') || '',
            poster: node.getAttribute('poster') || '',
            kind: node.tagName.toLowerCase() === 'video' ? 'video' : 'image'
          };
        });
        return { texts: texts, media: media };
      }), 12000);
  }

  /* 사진 · 영상 올리기 — 연결된 구글 시트(Apps Script)가 드라이브에 저장합니다. */
  function uploadMedia(file, pin) {
    var endpoint = state.endpoint || (state.config.sync && state.config.sync.endpoint) || '';
    if (!endpoint) return Promise.reject(new Error('구글 시트 연결이 없어 사진을 올릴 수 없습니다.'));
    if (!file) return Promise.reject(new Error('올릴 파일이 없습니다.'));

    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error('파일을 읽지 못했습니다.')); };
      reader.onload = function () {
        var result = String(reader.result || '');
        var comma = result.indexOf(',');
        var payload = {
          action: 'uploadMedia',
          pin: String(pin || state.pin || ''),
          name: file.name || ('media-' + Date.now()),
          mime: file.type || '',
          data: comma > -1 ? result.slice(comma + 1) : result
        };
        withTimeout(fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(payload)
        }).then(function (response) {
          if (!response.ok) throw new Error('HTTP ' + response.status);
          return response.json();
        }).then(function (data) {
          if (!data || data.ok === false) throw new Error((data && data.message) || '올리지 못했습니다.');
          resolve(data);
        }).catch(function (error) { reject(error); }), 120000);
      };
      reader.readAsDataURL(file);
    });
  }

  /* 매출 — 현장 앱이 시트에 올려 둔 계약 금액을 읽어 옵니다(관리자 전용). */
  function remoteRevenue(pin) {
    var endpoint = state.endpoint || (state.config.sync && state.config.sync.endpoint) || '';
    if (!endpoint) return Promise.resolve({ rows: [], syncedAt: '' });
    return withTimeout(fetch(gasUrl(endpoint, { action: 'getRevenue', pin: pin || state.pin || '', t: Date.now() }), { cache: 'no-store', credentials: 'omit' })
      .then(readJson), 25000)
      .then(function (data) {
        if (data && data.ok === false) throw new Error(data.message || '매출 자료를 읽지 못했습니다.');
        return {
          rows: (data && data.rows) || [],
          syncedAt: (data && data.syncedAt) || ''
        };
      });
  }

  /* 되돌리기 — 저장 이력(버전) 목록과 그때의 설정 */
  function remoteVersions(pin) {
    var endpoint = state.endpoint || (state.config.sync && state.config.sync.endpoint) || '';
    if (!endpoint) return Promise.resolve([]);
    return withTimeout(fetch(gasUrl(endpoint, { action: 'getVersions', pin: pin || state.pin || '', t: Date.now() }), { cache: 'no-store', credentials: 'omit' })
      .then(readJson), 20000)
      .then(function (data) {
        if (data && data.ok === false) throw new Error(data.message || '이력을 읽지 못했습니다.');
        return (data && data.versions) || [];
      });
  }

  function remoteVersion(at, pin) {
    var endpoint = state.endpoint || (state.config.sync && state.config.sync.endpoint) || '';
    if (!endpoint) return Promise.reject(new Error('no-endpoint'));
    return withTimeout(fetch(gasUrl(endpoint, { action: 'getVersion', pin: pin || state.pin || '', at: at, t: Date.now() }), { cache: 'no-store', credentials: 'omit' })
      .then(readJson), 20000)
      .then(function (data) {
        if (!data || data.ok === false) throw new Error((data && data.message) || '그 저장 기록을 찾지 못했습니다.');
        return normalize(data.config);
      });
  }

  /* ---------------------------------------------------------- */
  /* 홈페이지에 설정 반영                                         */
  /* ---------------------------------------------------------- */

  function setTextNumber(oldText, newText) {
    if (!oldText || oldText === newText) return;
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null, false);
    var nodes = [];
    var node;
    while ((node = walker.nextNode())) {
      if (node.nodeValue && node.nodeValue.indexOf(oldText) !== -1) nodes.push(node);
    }
    nodes.forEach(function (item) {
      item.nodeValue = item.nodeValue.split(oldText).join(newText);
    });
  }

  function apply(cfg) {
    cfg = normalize(cfg);
    state.config = cfg;

    /* 섹션별 글자·사진·영상 — 전화번호 치환보다 먼저 넣습니다 */
    applyText(cfg.text);
    applyMedia(cfg.media);

    var root = document.documentElement;
    root.style.setProperty('--hero-title-bottom', cfg.heroTitle.bottom + 'px');
    root.style.setProperty('--hero-title-align', cfg.heroTitle.align);
    root.style.setProperty('--hero-title-scale', String(cfg.heroTitle.scale));

    /* 상단 이벤트 띠 */
    var bar = document.querySelector('.event-bar');
    if (bar) {
      var barLink = bar.querySelector('a');
      var tag = bar.querySelector('.event-bar-tag');
      var barText = bar.querySelector('.event-bar-text');
      var more = bar.querySelector('.event-bar-more');

      bar.hidden = cfg.eventBar.enabled === false;
      bar.style.display = cfg.eventBar.enabled === false ? 'none' : '';
      if (tag) tag.textContent = cfg.eventBar.tag;
      if (barText) barText.innerHTML = sanitizeInline(cfg.eventBar.text);
      if (more) {
        var labelNode = null;
        for (var i = 0; i < more.childNodes.length; i += 1) {
          if (more.childNodes[i].nodeType === 3 && more.childNodes[i].nodeValue.trim()) {
            labelNode = more.childNodes[i];
            break;
          }
        }
        if (labelNode) labelNode.nodeValue = '\n      ' + cfg.eventBar.more + '\n      ';
      }
      if (barLink) barLink.setAttribute('href', cfg.eventBar.href);
    }

    /* 첫 화면 제목 */
    var h1 = document.querySelector('.hero-video .hero-title h1') || document.querySelector('.hero-title h1');
    if (h1) {
      var html = '';
      if (cfg.heroTitle.line1) html += escapeHtml(cfg.heroTitle.line1);
      if (cfg.heroTitle.line2) {
        if (html) html += '<br>';
        html += '<em>' + escapeHtml(cfg.heroTitle.line2) + '</em>';
      }
      if (cfg.heroTitle.line2Suffix && cfg.heroTitle.line2) html += escapeHtml(cfg.heroTitle.line2Suffix);
      if (html) h1.innerHTML = html;
    }

    /* 첫 화면 소개 문구 */
    var lead = document.querySelector('.hero-intro .hero-copy p.lead');
    if (lead) lead.textContent = cfg.heroLead;

    /* 연락처 · 카카오 링크 */
    var contact = cfg.contact;
    var previousPhone = state.appliedPhone || DEFAULT_PHONE;
    var telLinks = document.querySelectorAll('a[href^="tel:"]');
    Array.prototype.forEach.call(telLinks, function (link) {
      link.setAttribute('href', 'tel:' + contact.phoneTel);
      var aria = link.getAttribute('aria-label');
      if (aria) link.setAttribute('aria-label', aria.split(DEFAULT_PHONE).join(contact.phoneDisplay).split(previousPhone).join(contact.phoneDisplay));
    });

    var smsLinks = document.querySelectorAll('a[href^="sms:"]');
    Array.prototype.forEach.call(smsLinks, function (link) {
      var href = link.getAttribute('href') || '';
      var bodyIndex = href.indexOf('body=');
      var next = 'sms:' + contact.smsNumber;
      if (bodyIndex > -1) {
        var sep = href.indexOf('?') > -1 || href.indexOf('&') > -1 ? '&' : '?';
        next += sep + href.slice(bodyIndex);
      }
      link.setAttribute('href', next);
    });

    var kakaoLinks = document.querySelectorAll('a[href*="pf.kakao.com"], a[data-kec-kakao]');
    Array.prototype.forEach.call(kakaoLinks, function (link) {
      link.setAttribute('href', contact.kakaoUrl);
    });

    /* 화면에 보이는 전화번호 글자도 함께 바꿉니다 */
    setTextNumber(DEFAULT_PHONE, contact.phoneDisplay);
    setTextNumber(previousPhone, contact.phoneDisplay);
    state.appliedPhone = contact.phoneDisplay;

    document.documentElement.setAttribute('data-kec-config', 'ready');
    return cfg;
  }

  /* ---------------------------------------------------------- */
  /* 설정 읽기 · 저장                                            */
  /* ---------------------------------------------------------- */

  function readLocalConfig() {
    try {
      var raw = localStorage.getItem(CONFIG_KEY);
      return raw ? normalize(JSON.parse(raw)) : null;
    } catch (error) {
      return null;
    }
  }

  function writeLocalConfig(cfg) {
    try {
      localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg));
      return true;
    } catch (error) {
      return false;
    }
  }

  function resolveType(endpoint, type) {
    if (type === 'firebase') return 'firebase';
    var url = String(endpoint || '').toLowerCase();
    if (url.indexOf('firebaseio.com') > -1 || url.indexOf('firebasedatabase.app') > -1) return 'firebase';
    return 'gas';
  }

  function firebaseBase(url) {
    return String(url || '').replace(/\/+$/, '');
  }

  function withTimeout(promise, ms) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var timer = setTimeout(function () {
        if (!done) { done = true; reject(new Error('timeout')); }
      }, ms);
      promise.then(function (value) {
        if (!done) { done = true; clearTimeout(timer); resolve(value); }
      }, function (error) {
        if (!done) { done = true; clearTimeout(timer); reject(error); }
      });
    });
  }

  function readJson(response) {
    if (!response.ok) throw new Error('HTTP ' + response.status);
    return response.json();
  }

  function gasUrl(endpoint, params) {
    var url = String(endpoint || '');
    var query = Object.keys(params).map(function (key) {
      return encodeURIComponent(key) + '=' + encodeURIComponent(params[key]);
    }).join('&');
    if (!query) return url;
    return url + (url.indexOf('?') > -1 ? '&' : '?') + query;
  }

  function remoteLoadConfig(endpoint, type) {
    if (!endpoint) return Promise.reject(new Error('no-endpoint'));
    var kind = resolveType(endpoint, type);
    var url = kind === 'firebase'
      ? firebaseBase(endpoint) + '/config.json?t=' + Date.now()
      : gasUrl(endpoint, { action: 'getConfig', t: Date.now() });

    return withTimeout(fetch(url, { cache: 'no-store', credentials: 'omit' }).then(readJson), 15000)
      .then(function (data) {
        if (!data) return null;
        if (data.ok === false) throw new Error(data.message || 'server-error');
        var cfg = data.config || data;
        if (!isObject(cfg) || !isObject(cfg.heroTitle)) return null;
        return normalize(cfg);
      });
  }

  function remoteSaveConfig(endpoint, type, cfg, pin) {
    if (!endpoint) return Promise.reject(new Error('no-endpoint'));
    var kind = resolveType(endpoint, type);
    var options;
    var url;

    if (kind === 'firebase') {
      url = firebaseBase(endpoint) + '/config.json';
      options = {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cfg)
      };
    } else {
      url = endpoint;
      options = {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'saveConfig', pin: String(pin || ''), config: cfg })
      };
    }

    return withTimeout(fetch(url, options).then(function (response) {
      if (!response.ok) throw new Error('HTTP ' + response.status);
      return response.text();
    }).then(function (body) {
      var data = null;
      try {
        data = JSON.parse(body);
      } catch (error) {
        return true;
      }
      if (data && data.ok === false) throw new Error(data.message || '원격 저장이 거부되었습니다.');
      return true;
    }), 20000);
  }

  /* 구글 시트 → 이 브라우저 → JSON 파일 → 기본값 순서로 읽습니다. */
  function load() {
    var local = readLocalConfig();
    var base = local ? local : clone(DEFAULTS);
    if (local) state.source = 'local';

    var jsonRequest = withTimeout(
      fetch(CONFIG_FILE + '?v=' + Math.floor(Date.now() / 300000), { cache: 'no-store' })
        .then(readJson)
        .catch(function () { return null; }),
      8000
    );

    return jsonRequest.then(function (fileConfig) {
      var fileSync = (fileConfig && fileConfig.sync) || {};
      if (!local && fileConfig && isObject(fileConfig)) {
        base = normalize(fileConfig);
        state.source = 'file';
      }
      var baseSync = base.sync || {};
      var endpoint = state.endpoint || baseSync.endpoint || fileSync.endpoint || '';
      var type = baseSync.type || fileSync.type || 'gas';
      state.endpoint = endpoint;
      if (!endpoint) return base;

      return remoteLoadConfig(endpoint, type).then(function (remote) {
        if (remote) {
          state.source = 'remote';
          return remote;
        }
        return base;
      }).catch(function () { return base; });
    }).then(function (cfg) {
      cfg = normalize(cfg);
      state.endpoint = state.endpoint || cfg.sync.endpoint || '';
      if (state.source !== 'default') writeLocalConfig(cfg);
      return cfg;
    });
  }

  /* 관리자 화면에서 저장 — 구글 시트가 연결돼 있으면 시트에 먼저 씁니다. */
  function save(cfg, options) {
    options = options || {};
    var next = normalize(cfg);
    next.savedAt = Date.now();
    next.updatedBy = options.by || 'admin';
    if (options.endpoint !== undefined) next.sync.endpoint = String(options.endpoint || '').trim();
    if (options.type) next.sync.type = options.type;

    var stored = writeLocalConfig(next);
    state.config = next;
    var endpoint = next.sync.endpoint;

    if (!endpoint) {
      return Promise.resolve({
        ok: stored,
        remote: false,
        config: next,
        message: '이 브라우저에 저장했습니다. 모든 기기에 적용하려면 구글 시트를 연결해 주세요.'
      });
    }

    return remoteSaveConfig(endpoint, next.sync.type, next, options.pin || state.pin).then(function () {
      return { ok: true, remote: true, config: next, message: '구글 시트에 저장했습니다. 모든 기기에 바로 반영됩니다.' };
    }).catch(function (error) {
      return {
        ok: stored,
        remote: false,
        config: next,
        error: error,
        message: '이 브라우저에는 저장했지만 구글 시트 저장에 실패했습니다. (' +
          (error && error.message ? error.message : '연결 오류') + ')'
      };
    });
  }

  function reset() {
    try {
      localStorage.removeItem(CONFIG_KEY);
    } catch (error) { /* 무시 */ }
    state.source = 'default';
    return apply(DEFAULTS);
  }

  /* ---------------------------------------------------------- */
  /* 유입 · 문의 기록                                            */
  /* ---------------------------------------------------------- */

  function uid() {
    return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }

  function device() {
    var ua = navigator.userAgent || '';
    return /Android|iPhone|iPad|iPod|Mobile|Mobi/i.test(ua) ? 'mobile' : 'pc';
  }

  function readLocalEvents() {
    try {
      var raw = localStorage.getItem(EVENTS_KEY);
      var list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch (error) {
      return [];
    }
  }

  function writeLocalEvents(list) {
    try {
      localStorage.setItem(EVENTS_KEY, JSON.stringify(list.slice(-EVENT_LIMIT)));
    } catch (error) {
      try {
        localStorage.setItem(EVENTS_KEY, JSON.stringify(list.slice(-Math.floor(EVENT_LIMIT / 2))));
      } catch (ignore) { /* 무시 */ }
    }
  }

  function maskPhone(value) {
    var d = digits(value);
    if (d.length < 7) return d ? '***' : '';
    return d.slice(0, 3) + '-****-' + d.slice(-4);
  }

  function isoKst(ms) {
    var date = new Date(ms || Date.now());
    var kst = new Date(date.getTime() + 9 * 3600 * 1000);
    return kst.toISOString().replace('Z', '+09:00');
  }

  function toRemoteEvent(event) {
    var meta = {
      id: event.id,
      placement: event.placement || '',
      space: (event.detail && event.detail.space) || '',
      area: (event.detail && event.detail.area) || '',
      cycle: (event.detail && event.detail.cycle) || '',
      memo: (event.detail && event.detail.memo) || '',
      contact: (event.detail && event.detail.contact) || '',
      referrer: (event.detail && event.detail.referrer) || ''
    };
    return {
      action: 'logEvent',
      timestamp: isoKst(event.t),
      eventType: event.type,
      label: event.label || '',
      device: event.device || '',
      page: event.page || (location.pathname + location.search),
      metaJson: JSON.stringify(meta)
    };
  }

  function sendRemote(events) {
    var endpoint = state.endpoint || (state.config.sync && state.config.sync.endpoint) || '';
    if (!endpoint) return Promise.reject(new Error('no-endpoint'));
    var kind = resolveType(endpoint, state.config.sync && state.config.sync.type);

    if (kind === 'firebase') {
      return fetch(firebaseBase(endpoint) + '/events.json', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(events),
        keepalive: true
      });
    }

    var payload = JSON.stringify(toRemoteEvent(events[0]));

    if (navigator.sendBeacon) {
      try {
        var blob = new Blob([payload], { type: 'text/plain;charset=utf-8' });
        if (navigator.sendBeacon(endpoint, blob)) return Promise.resolve(true);
      } catch (error) { /* fetch 로 다시 시도 */ }
    }
    return fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: payload,
      keepalive: true
    });
  }

  function track(type, extra) {
    if (!state.tracking || state.preview) return null;
    var event = {
      id: uid(),
      t: Date.now(),
      type: String(type || 'event'),
      page: location.pathname + location.search,
      device: device(),
      source: state.source,
      placement: '',
      label: '',
      detail: {}
    };
    if (isObject(extra)) {
      Object.keys(extra).forEach(function (key) {
        if (key === 'detail') event.detail = extra.detail || {};
        else event[key] = extra[key];
      });
    }

    var list = readLocalEvents();
    list.push(event);
    writeLocalEvents(list);

    var endpoint = state.endpoint || (state.config.sync && state.config.sync.endpoint) || '';
    if (endpoint) sendRemote([event]).catch(function () { /* 다음 기회에 다시 */ });
    else if (!state.ready) state.queue.push(event);
    return event;
  }

  function flushQueue() {
    var queued = state.queue;
    state.queue = [];
    var endpoint = state.endpoint || (state.config.sync && state.config.sync.endpoint) || '';
    if (!endpoint || !queued.length) return;
    queued.forEach(function (event) {
      sendRemote([event]).catch(function () { /* 무시 */ });
    });
  }

  function localEvents() {
    return readLocalEvents();
  }

  function clearLocalEvents() {
    try {
      localStorage.removeItem(EVENTS_KEY);
    } catch (error) { /* 무시 */ }
  }

  /* 구글 시트의 기간별 기록 — 관리자 화면에서만 씁니다. */
  function remoteEvents(fromMs, toMs, pin) {
    var endpoint = state.endpoint || (state.config.sync && state.config.sync.endpoint) || '';
    state.remoteError = '';
    if (!endpoint) return Promise.resolve([]);
    var kind = resolveType(endpoint, state.config.sync && state.config.sync.type);
    var url;

    if (kind === 'firebase') {
      url = firebaseBase(endpoint) + '/events.json?orderBy=' + encodeURIComponent('"t"') +
        '&startAt=' + (fromMs || 0) + '&endAt=' + (toMs || Date.now());
    } else {
      url = gasUrl(endpoint, {
        action: 'getStats',
        pin: pin || state.pin || '',
        from: isoKst(fromMs || Date.now() - 31 * 86400000),
        to: isoKst(toMs || Date.now()),
        t: Date.now()
      });
    }

    return withTimeout(fetch(url, { cache: 'no-store', credentials: 'omit' }).then(readJson), 20000)
      .then(function (data) {
        if (data && data.ok === false) throw new Error(data.message || '조회 거부');
        var list = Array.isArray(data) ? data : (data && (data.events || data.result)) || [];
        if (isObject(list)) list = Object.keys(list).map(function (key) { return list[key]; });
        return Array.isArray(list) ? list.map(fromRemoteEvent).filter(Boolean) : [];
      })
      .catch(function (error) {
        state.remoteError = String((error && error.message) || error || '연결 오류');
        return [];
      });
  }

  function fromRemoteEvent(row) {
    if (!row) return null;
    if (row.t && row.type && !row.eventType) return row; // 이미 화면용 형식
    var meta = {};
    try {
      meta = typeof row.metaJson === 'string' ? JSON.parse(row.metaJson) : (row.meta || {});
    } catch (error) { meta = {}; }
    var ms = row.timestamp ? Date.parse(row.timestamp) : Number(row.t || 0);
    if (!isFinite(ms)) ms = Date.now();
    return {
      id: meta.id || (row.id || String(ms)),
      t: ms,
      type: row.eventType || row.type || 'event',
      label: row.label || '',
      device: row.device || '',
      page: row.page || '',
      placement: meta.placement || '',
      remote: true,
      detail: {
        space: meta.space || '',
        area: meta.area || '',
        cycle: meta.cycle || '',
        memo: meta.memo || '',
        contact: meta.contact || '',
        referrer: meta.referrer || ''
      }
    };
  }

  function ping(endpoint, type) {
    if (!endpoint) return Promise.reject(new Error('no-endpoint'));
    var kind = resolveType(endpoint, type);
    var url = kind === 'firebase'
      ? firebaseBase(endpoint) + '/config.json?t=' + Date.now()
      : gasUrl(endpoint, { action: 'ping', t: Date.now() });

    return withTimeout(fetch(url, { cache: 'no-store', credentials: 'omit' }).then(readJson), 15000);
  }

  /* ---------------------------------------------------------- */
  /* 홈페이지 자동 연결 (관리자 화면은 data-kec-context="admin")  */
  /* ---------------------------------------------------------- */

  function isAdminPage() {
    return document.documentElement.getAttribute('data-kec-context') === 'admin';
  }

  function isPreview() {
    return /(?:\?|&)kec_preview=1(?:&|$)/.test(location.search);
  }

  function placementOf(el) {
    var map = [
      ['.kakao-float', '플로팅 카톡 버튼'],
      ['.mobile-bar', '모바일 하단 고정 바'],
      ['.quick-bar', 'PC 우측 퀵 버튼'],
      ['.header-call', '상단 헤더 전화 버튼'],
      ['.header-cta', '상단 헤더 예약 버튼'],
      ['#mobileNav', '모바일 메뉴'],
      ['.event-bar', '상단 이벤트 띠'],
      ['.hero-intro', '첫 화면 소개'],
      ['.hero', '첫 화면'],
      ['#booking', '예약·견적 문의'],
      ['.booking-result', '견적 결과 패널'],
      ['.cta-band', '하단 상담 CTA'],
      ['.site-footer', '푸터'],
      ['#area', '서비스 지역·지도'],
      ['#live-inquiries', '실시간 문의 현황'],
      ['#monitoring', '고객 만족 모니터링'],
      ['#special', '차별성 섹션'],
      ['#services', '서비스 섹션'],
      ['#about', '회사 소개'],
      ['.cert-modal', '자격증 보기']
    ];
    var node = el;
    while (node && node !== document.body) {
      for (var i = 0; i < map.length; i += 1) {
        if (node.matches && node.matches(map[i][0])) return map[i][1];
      }
      node = node.parentElement;
    }
    return '기타';
  }

  function bindTracking() {
    if (state.tracking) return;
    state.tracking = true;

    document.addEventListener('click', function (e) {
      var link = e.target && e.target.closest ? e.target.closest('a') : null;
      if (!link) return;
      var href = link.getAttribute('href') || '';
      var placement = placementOf(link);

      if (/^tel:/i.test(href)) {
        track('call_click', { placement: placement, label: '전화 상담' });
        return;
      }
      if (/^sms:/i.test(href)) {
        track('sms_click', { placement: placement, label: '문자 문의' });
        return;
      }
      if (href.indexOf('pf.kakao.com') > -1 || link.classList.contains('kakao-float') || link.hasAttribute('data-kec-kakao')) {
        track('kakao_click', { placement: placement, label: '카톡 실시간 상담' });
      }
    }, true);

    /* 첫 화면 영상 — 재생 시작과 소리 켜기를 한 번씩 기록합니다. */
    var heroVideo = document.getElementById('heroVideo');
    var played = false;
    var soundOn = false;
    if (heroVideo) {
      heroVideo.addEventListener('playing', function () {
        if (played) return;
        played = true;
        track('video_play', { placement: '첫 화면 영상', label: '영상 재생' });
      });
      heroVideo.addEventListener('volumechange', function () {
        if (soundOn || heroVideo.muted) return;
        soundOn = true;
        track('video_sound', { placement: '첫 화면 영상', label: '소리 켜기' });
      });
    }

    /* 견적문의 폼 접수 */
    document.addEventListener('kec:booking-submit', function (e) {
      var data = (e && e.detail) || {};
      track('booking_submit', {
        placement: '견적 문의 폼',
        label: '견적문의 접수',
        detail: {
          space: data.space || '',
          area: data.area || '',
          cycle: data.cycle || '',
          memo: String(data.memo || '').slice(0, 200),
          contact: maskPhone(data.tel)
        }
      });
    });

    /* 방문(페이지 열림) */
    track('page_view', {
      placement: '페이지 방문',
      label: '방문',
      detail: { referrer: document.referrer ? document.referrer.slice(0, 200) : '' }
    });
  }

  function bootPage() {
    if (isAdminPage()) return;
    state.preview = isPreview();

    var cached = readLocalConfig();
    if (cached) apply(cached);

    if (!state.preview) bindTracking();

    load().then(function (cfg) {
      state.ready = true;
      if (!state.overridden) apply(cfg);
      flushQueue();
    }).catch(function () {
      state.ready = true;
    });

    /* 관리자 미리보기(iframe)에서 보낸 설정을 즉시 반영 */
    window.addEventListener('message', function (e) {
      if (e.origin !== location.origin) return;
      var data = e.data;
      if (!data || (data.type !== 'kec:config' && data.type !== 'kec:focus')) return;
      if (data.type === 'kec:focus') {
        try {
          var target = data.selector ? document.querySelector(data.selector) : null;
          if (target && target.scrollIntoView) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } catch (error) { /* 무시 */ }
        return;
      }
      state.preview = true;
      state.overridden = true;
      state.tracking = false;
      apply(data.config);      try { e.source.postMessage({ type: 'kec:config-applied' }, location.origin); } catch (error) { /* 무시 */ }
    });

    if (state.preview) {
      try { window.parent.postMessage({ type: 'kec:preview-ready' }, location.origin); } catch (error) { /* 무시 */ }
    }
  }

  /* ---------------------------------------------------------- */
  /* 공개 API                                                    */
  /* ---------------------------------------------------------- */

  global.KEC = {
    DEFAULTS: clone(DEFAULTS),
    DEFAULT_PHONE: DEFAULT_PHONE,
    configKey: CONFIG_KEY,
    eventsKey: EVENTS_KEY,
    state: state,
    normalize: normalize,
    apply: apply,
    load: load,
    save: save,
    reset: reset,
    readLocalConfig: readLocalConfig,
    track: track,
    localEvents: localEvents,
    clearLocalEvents: clearLocalEvents,
    clearLocalConfig: function () {
      try { localStorage.removeItem(CONFIG_KEY); } catch (error) { /* 무시 */ }
      state.source = 'default';
      state.config = clone(DEFAULTS);
    },
    remoteEvents: remoteEvents,
    remoteRevenue: remoteRevenue,
    remoteVersions: remoteVersions,
    remoteVersion: remoteVersion,
    readSiteContent: readSiteContent,
    uploadMedia: uploadMedia,
    applyText: applyText,
    applyMedia: applyMedia,
    toRichHtml: toRichHtml,
    ping: ping,
    maskPhone: maskPhone,
    device: device,
    resolveType: resolveType,
    get config() { return state.config; },
    get endpoint() { return state.endpoint || (state.config.sync && state.config.sync.endpoint) || ''; },
    setPin: function (pin) { state.pin = String(pin || ''); },
    setEndpoint: function (endpoint, type) {
      state.endpoint = String(endpoint || '').trim();
      state.config.sync = { endpoint: state.endpoint, type: type || 'gas' };
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootPage);
  } else {
    bootPage();
  }
})(window);
