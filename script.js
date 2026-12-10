/* ============================================================
   코리아 에코크린 — 인터랙션 스크립트
   ============================================================ */
(function () {
  'use strict';

  var doc = document;
  var root = doc.documentElement;
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* 스크롤 등장 애니메이션은 스크립트가 정상 동작할 때만 켭니다(자바스크립트 오류 시 내용이 숨지 않도록) */
  if (!reduceMotion) root.classList.add('reveal-ready');

  /* ---------- 연도 ---------- */
  var yearEl = doc.getElementById('year');
  if (yearEl) yearEl.textContent = new Date().getFullYear();

  /* ---------- 스크롤 진행 바 / 헤더 / 퀵바 ---------- */
  var header = doc.getElementById('siteHeader');
  var progressBar = doc.getElementById('progressBar');
  var quickBar = doc.getElementById('quickBar');
  var ticking = false;

  function onScroll() {
    var y = window.scrollY || window.pageYOffset;

    if (header) header.classList.toggle('scrolled', y > 12);

    if (progressBar) {
      var max = doc.documentElement.scrollHeight - window.innerHeight;
      var pct = max > 0 ? Math.min(100, (y / max) * 100) : 0;
      progressBar.style.width = pct + '%';
    }

    if (quickBar) {
      quickBar.classList.toggle('is-visible', y > 260);
      var nearBottom = y + window.innerHeight > doc.documentElement.scrollHeight - 520;
      quickBar.classList.toggle('at-bottom', nearBottom);
    }

    ticking = false;
  }

  window.addEventListener('scroll', function () {
    if (!ticking) {
      ticking = true;
      window.requestAnimationFrame(onScroll);
    }
  }, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
  onScroll();

  /* ---------- 모바일 메뉴 ---------- */
  var navToggle = doc.getElementById('navToggle');
  var mobileNav = doc.getElementById('mobileNav');

  function closeNav() {
    if (!navToggle || !mobileNav) return;
    navToggle.setAttribute('aria-expanded', 'false');
    navToggle.setAttribute('aria-label', '메뉴 열기');
    header.classList.remove('nav-open');
    mobileNav.hidden = true;
  }

  if (navToggle && mobileNav) {
    navToggle.addEventListener('click', function () {
      var open = navToggle.getAttribute('aria-expanded') === 'true';
      if (open) {
        closeNav();
      } else {
        navToggle.setAttribute('aria-expanded', 'true');
        navToggle.setAttribute('aria-label', '메뉴 닫기');
        header.classList.add('nav-open');
        mobileNav.hidden = false;
      }
    });

    mobileNav.addEventListener('click', function (e) {
      if (e.target.closest('a')) closeNav();
    });

    doc.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeNav();
    });

    doc.addEventListener('click', function (e) {
      if (mobileNav.hidden) return;
      if (!e.target.closest('.header-shell')) closeNav();
    });
  }

  /* ---------- 스크롤 등장 애니메이션 (위·아래 어느 방향으로 스크롤해도 매번 재생) ---------- */
  var revealEls = Array.prototype.slice.call(doc.querySelectorAll('[data-reveal]'));

  function revealAll() {
    revealEls.forEach(function (el) { el.classList.add('is-in'); });
  }

  if (!('IntersectionObserver' in window) || reduceMotion) {
    revealAll();
  } else {
    /* 화면에 들어오면 나타나고, 화면에서 완전히 벗어나면 다시 숨김 상태로 되돌립니다.
       threshold 를 0 으로 두어 화면보다 큰 섹션도 조금이라도 걸치면 보이게 하고,
       판정 영역은 위 2%·아래 10%를 뺀 만큼만 써서 경계에서 깜빡이지 않게 합니다.
       (한 번 보이면 끝나던 unobserve 를 없애 스크롤 방향과 상관없이 반복됩니다) */
    var revealIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        var el = entry.target;
        if (entry.isIntersecting) {
          el.classList.add('is-in');
        } else {
          el.classList.remove('is-in');
        }
      });
    }, { threshold: 0, rootMargin: '-2% 0px -10% 0px' });

    revealEls.forEach(function (el) { revealIO.observe(el); });

    /* 안전장치: 3초 뒤에도 화면 안에 남은 요소는 확실히 보이게 */
    window.setTimeout(function () {
      revealEls.forEach(function (el) {
        var r = el.getBoundingClientRect();
        if (r.top < window.innerHeight && r.bottom > 0) el.classList.add('is-in');
      });
    }, 2600);
  }

  /* ---------- 숫자 카운트업 ---------- */
  var counters = Array.prototype.slice.call(doc.querySelectorAll('.count'));

  function runCount(el) {
    var target = parseFloat(el.getAttribute('data-count'));
    var suffix = el.getAttribute('data-suffix') || '';
    if (isNaN(target)) return;

    if (reduceMotion) {
      el.textContent = target + suffix;
      return;
    }

    if (el._countRaf) window.cancelAnimationFrame(el._countRaf);

    var duration = 1500;
    var startTime = null;

    function step(now) {
      if (startTime === null) startTime = now;
      var p = Math.min(1, (now - startTime) / duration);
      var eased = 1 - Math.pow(1 - p, 3);
      el.textContent = Math.round(target * eased) + suffix;
      if (p < 1) el._countRaf = window.requestAnimationFrame(step);
      else { el._countRaf = null; el.textContent = target + suffix; }
    }
    el._countRaf = window.requestAnimationFrame(step);
  }

  if (counters.length) {
    if (!('IntersectionObserver' in window)) {
      counters.forEach(function (el) {
        el.textContent = el.getAttribute('data-count') + (el.getAttribute('data-suffix') || '');
      });
    } else {
      /* 숫자도 화면에 다시 들어올 때마다 새로 세어 올라갑니다(화면 아래 12% 지점에서 시작) */
      var countIO = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) runCount(entry.target);
        });
      }, { threshold: 0, rootMargin: '0px 0px -12% 0px' });
      counters.forEach(function (el) { countIO.observe(el); });
    }
  }

  /* ---------- 서비스 카드 상세 펼치기 ---------- */
  Array.prototype.forEach.call(doc.querySelectorAll('.service-toggle'), function (btn) {
    btn.addEventListener('click', function () {
      var card = btn.closest('.service-card');
      var open = btn.getAttribute('aria-expanded') === 'true';
      btn.setAttribute('aria-expanded', open ? 'false' : 'true');
      card.classList.toggle('open', !open);
      btn.querySelector('span').textContent = open ? '상세 보기' : '접기';
    });
  });

  /* ---------- 업종 카드 더보기(내용 펼침) ---------- */
  Array.prototype.forEach.call(doc.querySelectorAll('.service-more'), function (btn) {
    btn.addEventListener('click', function () {
      var target = doc.getElementById(btn.getAttribute('data-target'));
      if (!target) return;
      var open = btn.getAttribute('aria-expanded') === 'true';
      btn.setAttribute('aria-expanded', open ? 'false' : 'true');
      target.classList.toggle('is-expanded', !open);
      var label = btn.querySelector('span');
      if (label) label.textContent = open ? '더보기..' : '접기';
    });
  });

  /* ---------- 현장 사진 커버플로우 (사진만 · 가운데 확대) ---------- */
  (function () {
    var wrap = doc.getElementById('coverflow');
    if (!wrap) return;
    var viewport = doc.getElementById('cfViewport');
    var track = doc.getElementById('cfTrack');
    if (!viewport || !track) return;

    var items = Array.prototype.slice.call(track.children);
    if (!items.length) return;

    items.forEach(function (el) {
      var img = el.querySelector('img');
      if (img) img.setAttribute('draggable', 'false');
      /* 앵커는 기본적으로 드래그가 가능해 마우스로 끌면 pointercancel이 나므로 막는다 */
      el.setAttribute('draggable', 'false');
    });

    var index = 0;
    var dragging = false;
    var startX = 0;
    var dragX = 0;
    var moved = false;
    var activePointer = null;

    function cardWidth() {
      return items[0].getBoundingClientRect().width || 300;
    }

    function layout() {
      var n = items.length;
      var w = cardWidth();
      var s = w * 0.62;
      var maxSide = 2;
      items.forEach(function (el, i) {
        var off = i - index;
        if (off > n / 2) off -= n;
        if (off < -n / 2) off += n;
        var abs = Math.abs(off);
        var visible = abs <= maxSide;
        var scale = abs === 0 ? 1 : Math.max(0.56, 1 - abs * 0.2);
        var x = off * s;
        var rot = off * -9;
        var z = -abs * 70;
        el.style.transform =
          'translate(-50%, -50%) translateX(' + x + 'px) translateZ(' + z + 'px) rotateY(' + rot + 'deg) scale(' + scale + ')';
        el.style.opacity = visible ? String(abs === 0 ? 1 : (abs === 1 ? 0.9 : 0.55)) : '0';
        el.style.zIndex = String(30 - abs);
        el.classList.toggle('is-active', abs === 0);
        el.classList.toggle('is-far', !visible);
        el.setAttribute('aria-hidden', abs === 0 ? 'false' : 'true');
        el.tabIndex = abs === 0 ? 0 : -1;
      });
    }

    function go(delta) {
      var n = items.length;
      index = (index + delta + n) % n;
      layout();
    }

    Array.prototype.forEach.call(wrap.querySelectorAll('.cf-nav'), function (btn) {
      btn.addEventListener('click', function () {
        go(btn.getAttribute('data-cf') === 'prev' ? -1 : 1);
      });
    });

    viewport.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
    });

    viewport.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      dragging = true;
      moved = false;
      startX = e.clientX;
      dragX = 0;
      activePointer = e.pointerId;
      viewport.classList.add('is-dragging');
      track.classList.add('is-dragging');
      track.style.transform = 'translateX(0px)';
    });

    viewport.addEventListener('pointermove', function (e) {
      if (!dragging || e.pointerId !== activePointer) return;
      dragX = e.clientX - startX;
      if (Math.abs(dragX) > 6) moved = true;
      track.style.transform = 'translateX(' + dragX + 'px)';
    });

    function endDrag() {
      if (!dragging) return;
      dragging = false;
      activePointer = null;
      viewport.classList.remove('is-dragging');
      track.classList.remove('is-dragging');
      track.style.transform = '';
      if (dragX <= -38) go(1);
      else if (dragX >= 38) go(-1);
      /* 끌기 직후 클릭 1회를 막은 뒤 플래그를 스스로 풀어 둔다 */
      window.setTimeout(function () { moved = false; }, 320);
    }

    viewport.addEventListener('pointerup', endDrag);
    viewport.addEventListener('pointercancel', endDrag);
    doc.addEventListener('pointerup', function () { if (dragging) endDrag(); });

    /* 끌어서 넘긴 직후의 클릭은 링크 이동으로 처리하지 않는다 */
    viewport.addEventListener('click', function (e) {
      if (!moved) return;
      e.preventDefault();
      e.stopPropagation();
    }, true);

    var resizeTimer = null;
    window.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(layout, 120);
    });

    layout();
    window.addEventListener('load', layout);
  })();

  /* ---------- 주요 고객사 — 2줄 반대방향 롤링 속도 맞춤 ---------- */
  (function () {
    var rows = doc.querySelectorAll('.clients-row');
    if (!rows.length) return;

    var reduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

    /* 두 줄이 같은 속도로 흐르도록 세트(한 바퀴) 폭에 맞춰 시간을 계산한다 */
    function tune() {
      if (reduce && reduce.matches) return;
      var speed = window.innerWidth <= 640 ? 34 : 46; /* px per second */
      Array.prototype.forEach.call(rows, function (row) {
        var set = row.querySelector('.clients-set');
        if (!set) return;
        var w = set.offsetWidth;
        if (!w) return;
        row.style.setProperty('--marquee-dur', (w / speed).toFixed(2) + 's');
      });
    }

    var tuneTimer = null;
    function retune() {
      clearTimeout(tuneTimer);
      tuneTimer = setTimeout(tune, 150);
    }

    tune();
    window.addEventListener('load', tune);
    window.addEventListener('resize', retune);
    window.addEventListener('orientationchange', retune);
    if (reduce) {
      if (reduce.addEventListener) reduce.addEventListener('change', tune);
      else if (reduce.addListener) reduce.addListener(tune);
    }
  })();

  /* ---------- 예약 상담 폼 ---------- */
  var form = doc.getElementById('bookingForm');
  if (form) {
    var areaInput = doc.getElementById('areaInput');
    var telInput = doc.getElementById('telInput');
    var cycleInput = doc.getElementById('cycleInput');
    var memoInput = doc.getElementById('memoInput');
    var resultText = doc.getElementById('resultText');
    var resultTitle = doc.getElementById('resultTitle');
    var resultBadge = doc.getElementById('resultBadge');
    var resultEmpty = doc.getElementById('resultEmpty');
    var resultHelp = doc.getElementById('resultHelp');
    var resultPanel = doc.querySelector('.booking-result');
    var smsBtn = doc.getElementById('smsBtn');
    var copyBtn = doc.getElementById('copyBtn');
    var submitBtn = doc.getElementById('submitBtn');
    var currentText = '';
    var submitted = false;

    function currentSpace() {
      var checked = form.querySelector('input[name="space"]:checked');
      return checked ? checked.value : '';
    }

    var isIOSDevice = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

    /* iOS는 ?body, 그 외는 ?body — 하이픈 없는 번호를 사용합니다 */
    function smsHref(text) {
      var sep = isIOSDevice ? '&' : '?';
      var number = (window.KEC && KEC.config && KEC.config.contact && KEC.config.contact.smsNumber) || '050713178369';
      return 'sms:' + number + sep + 'body=' + encodeURIComponent(text);
    }

    function copyText(text, done) {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text, done); });
      } else {
        fallbackCopy(text, done);
      }
    }

    function buildMessage() {
      var area = areaInput.value.trim();
      var tel = telInput.value.trim();
      var memo = memoInput.value.trim();
      currentText =
        '[코리아 에코크린 방문견적 · 예약 상담]\n' +
        '· 공간 유형: ' + (currentSpace() || '-') + '\n' +
        '· 지역: ' + (area || '-') + '\n' +
        '· 희망 주기: ' + cycleInput.value + '\n' +
        '· 연락처: ' + (tel || '-') + '\n' +
        '· 메모: ' + (memo || '-');
      return currentText;
    }

    function renderPreview() {
      buildMessage();
      if (!submitted) resultText.textContent = currentText;
    }

    function setActive(on) {
      [smsBtn, copyBtn].forEach(function (el) {
        if (!el) return;
        el.classList.toggle('is-disabled', !on);
        el.setAttribute('aria-disabled', on ? 'false' : 'true');
        if (el.tagName === 'BUTTON') el.disabled = !on;
      });
    }

    function resetSubmitted() {
      if (!submitted) return;
      submitted = false;
      resultPanel.classList.remove('is-done');
      resultBadge.textContent = '신청 내용';
      resultTitle.textContent = '적으신 내용이 여기에 정리됩니다';
      resultEmpty.hidden = false;
      resultHelp.textContent = '‘상담 신청하기’를 누르면 문자 앱이 열리고 신청 내용이 자동으로 복사됩니다.';
      setActive(false);
      renderPreview();
    }

    function clearError(input) {
      input.closest('.field').classList.remove('has-error');
      var err = doc.querySelector('[data-error-for="' + input.id + '"]');
      if (err) err.hidden = true;
    }

    function showError(input) {
      input.closest('.field').classList.add('has-error');
      var err = doc.querySelector('[data-error-for="' + input.id + '"]');
      if (err) err.hidden = false;
    }

    function validate() {
      var ok = true;
      if (!areaInput.value.trim()) { showError(areaInput); ok = false; }
      else clearError(areaInput);

      var digits = telInput.value.replace(/[^0-9]/g, '');
      if (digits.length < 8) { showError(telInput); ok = false; }
      else clearError(telInput);

      return ok;
    }

    ['input', 'change'].forEach(function (evt) {
      form.addEventListener(evt, function (e) {
        if (e.target === areaInput) clearError(areaInput);
        if (e.target === telInput) clearError(telInput);
        resetSubmitted();
        renderPreview();
      });
    });

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!validate()) {
        var firstError = form.querySelector('.has-error input');
        if (firstError) firstError.focus();
        return;
      }

      buildMessage();
      submitted = true;

      /* 실시간 문의 현황 목록 맨 위에 방금 접수된 문의로 올립니다. */
      try {
        doc.dispatchEvent(new CustomEvent('kec:booking-submit', {
          detail: {
            area: areaInput.value.trim(),
            space: currentSpace(),
            cycle: cycleInput ? cycleInput.value : '',
            memo: memoInput ? memoInput.value.trim() : '',
            tel: telInput.value.replace(/[^0-9]/g, '')
          }
        }));
      } catch (err) {}

      resultPanel.classList.add('is-done');
      resultBadge.textContent = '상담 신청';
      resultTitle.textContent = '신청 내용을 문자 앱으로 보냅니다';
      resultText.textContent = currentText;
      resultEmpty.hidden = true;
      resultHelp.textContent = '문자 앱이 열리면 전송 버튼을 눌러주세요. PC이거나 문자 앱이 열리지 않으면 아래 ‘내용 복사’ 후 0507-1317-8369로 보내주시거나 바로 전화 주세요.';
      setActive(true);

      if (smsBtn) smsBtn.href = smsHref(currentText);

      /* 내용은 미리 복사해 두고, 곧바로 문자 앱을 엽니다 */
      copyText(currentText, function () {});

      if (window.innerWidth < 980) {
        resultPanel.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
      }

      openSmsApp();
    });

    function openSmsApp() {
      var text = currentText || buildMessage();
      if (smsBtn) smsBtn.href = smsHref(text);
      try { window.location.href = smsHref(text); } catch (err) { /* 무시 */ }
    }

    if (smsBtn) {
      smsBtn.addEventListener('click', function (e) {
        if (smsBtn.getAttribute('aria-disabled') === 'true') {
          e.preventDefault();
          return;
        }
        e.preventDefault();
        openSmsApp();
      });
    }

    if (copyBtn) {
      copyBtn.addEventListener('click', function () {
        var text = currentText || buildMessage();
        var done = function () {
          var span = copyBtn.querySelector('span');
          var original = '내용 복사';
          if (span) {
            span.textContent = '복사되었습니다';
            window.setTimeout(function () { span.textContent = original; }, 1800);
          }
        };

        copyText(text, done);
      });
    }

    function fallbackCopy(text, done) {
      var ta = doc.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      doc.body.appendChild(ta);
      ta.select();
      try { doc.execCommand('copy'); done(); } catch (err) { /* 무시 */ }
      doc.body.removeChild(ta);
    }

    setActive(false);
    renderPreview();
  }

  /* ---------- 히어로 브랜드 영상 ---------- */
  var heroVideo = doc.getElementById('heroVideo');
  var heroMedia = doc.getElementById('heroMedia');
  var heroPlay = doc.getElementById('heroPlay');
  var heroFull = doc.getElementById('heroFull');
  var heroSection = doc.getElementById('top');

  /* 히어로 높이 = 첫 화면(상단 이벤트 띠·헤더 아래)부터 화면 맨 아래까지.
     띠·헤더 높이가 기기·글자 크기마다 달라 실측해 --hero-chrome 에 넣습니다. */
  if (heroSection) {
    var syncHeroChrome = function () {
      var top = heroSection.getBoundingClientRect().top + (window.pageYOffset || 0);
      if (top > 0 && top < window.innerHeight) {
        heroSection.style.setProperty('--hero-chrome', Math.round(top) + 'px');
      }
      /* 제목이 겹치는 아래쪽 영역 높이 — 영상 카드가 그 위에만 놓이도록 */
      var heroTitleEl = heroSection.querySelector('.hero-title');
      if (heroTitleEl) {
        heroSection.style.setProperty('--hero-title-h', Math.round(heroTitleEl.getBoundingClientRect().height) + 'px');
      }
    };
    syncHeroChrome();
    window.addEventListener('resize', syncHeroChrome);
    window.addEventListener('orientationchange', syncHeroChrome);
    window.addEventListener('load', syncHeroChrome);
    if (doc.fonts && doc.fonts.ready) {
      doc.fonts.ready.then(syncHeroChrome).catch(function () {});
    }
  }

  function syncHeroState() {
    if (!heroVideo || !heroMedia) return;
    var paused = heroVideo.paused;
    heroMedia.classList.toggle('is-paused', paused);
    if (heroPlay) {
      heroPlay.setAttribute('aria-pressed', paused ? 'true' : 'false');
      heroPlay.setAttribute('aria-label', paused ? '브랜드 영상 재생' : '브랜드 영상 일시정지');
    }
  }

  if (heroVideo) {
    ['play', 'pause', 'loadeddata'].forEach(function (ev) {
      heroVideo.addEventListener(ev, syncHeroState);
    });

    if (reduceMotion) {
      heroVideo.pause();
      heroVideo.removeAttribute('autoplay');
      syncHeroState();
    }

    if (heroPlay) {
      heroPlay.addEventListener('click', function () {
        if (heroVideo.paused) heroVideo.play().catch(function () {});
        else heroVideo.pause();
      });
    }

    if (heroFull) {
      heroFull.addEventListener('click', function () {
        if (heroVideo.requestFullscreen) heroVideo.requestFullscreen().catch(function () {});
        else if (heroVideo.webkitEnterFullscreen) heroVideo.webkitEnterFullscreen();
      });
    }

    /* 소리 켜기 / 끄기 (자동재생은 무음으로 시작) */
    var heroSound = doc.getElementById('heroSound');
    var soundHandledByUser = false;   /* 사용자가 소리 버튼을 직접 조작했는지 */
    var firstGestureDone = false;     /* 첫 터치로 소리를 켰는지 */

    function syncHeroSound() {
      if (!heroSound) return;
      var on = !heroVideo.muted;
      heroMedia.classList.toggle('is-sound', on);
      heroSound.setAttribute('aria-pressed', on ? 'true' : 'false');
      heroSound.setAttribute('aria-label', on ? '브랜드 영상 소리 끄기' : '브랜드 영상 소리 켜기');
      var label = heroSound.querySelector('.hero-sound-label');
      if (label) label.textContent = on ? '소리 끄기' : '소리 켜기';
    }

    if (heroSound) {
      heroSound.addEventListener('click', function () {
        soundHandledByUser = true;
        heroVideo.muted = !heroVideo.muted;
        if (!heroVideo.muted) {
          heroVideo.volume = 1;
          if (heroVideo.paused) heroVideo.play().catch(function () {});
        }
        syncHeroSound();
      });
      heroVideo.addEventListener('volumechange', syncHeroSound);
      syncHeroSound();
    }

    /* 영상 영역(#heroMedia) 안을 처음 한 번 터치·클릭하면 바로 소리를 켬니다.
       (브라우저 정책상 첫 상호작용 전에는 무음 자동재생만 가능)
       영상 아래 본문·버튼처럼 영상 영역 밖을 누를 때는 소리가 켜지지 않습니다.
       겹쳐 있는 제목도 #heroMedia 안이라 자연스럽게 함께 동작합니다.
       한 번만 동작하고, 사용자가 소리 버튼으로 직접 끈 상태는 건드리지 않습니다.
       이벤트는 click 하나만 씁니다. 터치로 스크롤할 때는 click이 발생하지 않으므로
       스크롤만 하다 소리가 켜지지 않고, 한 번의 탭·클릭에 정확히 한 번만 실행됩니다. */
    var heroUserPaused = reduceMotion;   /* 사용자가 직접 멈춘 상태 */

    function applyFirstGestureSound() {
      if (firstGestureDone || soundHandledByUser) return;
      firstGestureDone = true;
      if (!heroVideo.muted) { syncHeroSound(); return; }
      heroVideo.muted = false;
      heroVideo.volume = 1;
      if (heroVideo.paused && !heroUserPaused && !reduceMotion) heroVideo.play().catch(function () {});
      syncHeroSound();
    }

    function onFirstGesture(ev) {
      var target = ev.target;
      if (target && target.closest && target.closest('#heroSound, #heroPlay, #heroFull')) return;
      heroMedia.removeEventListener('click', onFirstGesture, true);
      applyFirstGestureSound();
    }

    if (!reduceMotion && heroMedia) {
      heroMedia.addEventListener('click', onFirstGesture, true);
    }

    if (heroPlay) {
      heroPlay.addEventListener('click', function () {
        heroUserPaused = !heroVideo.paused;
      });
    }

    /* 화면 밖으로 나가면 잠시 멈춰 데이터·배터리를 아낍니다 */
    if ('IntersectionObserver' in window && !reduceMotion) {
      var heroIO = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            if (!heroUserPaused) heroVideo.play().catch(function () {});
          } else {
            if (!heroVideo.paused) heroVideo.pause();
          }
        });
      }, { threshold: 0.12 });
      heroIO.observe(heroVideo);
    }
  }

  /* ---------- 현장 소식 탭 (블로그 · 인스타그램) ---------- */
  var contentsTabs = [doc.getElementById('tabReport'), doc.getElementById('tabInsta')];
  var contentsPanels = [doc.getElementById('panelReport'), doc.getElementById('panelInsta')];

  function selectContentsTab(index) {
    contentsTabs.forEach(function (tab, i) {
      if (!tab) return;
      var on = i === index;
      tab.classList.toggle('is-active', on);
      tab.setAttribute('aria-selected', on ? 'true' : 'false');
      tab.tabIndex = on ? 0 : -1;
      if (contentsPanels[i]) contentsPanels[i].hidden = !on;
    });
  }

  if (contentsTabs[0] && contentsTabs[1]) {
    contentsTabs.forEach(function (tab, i) {
      tab.addEventListener('click', function () { selectContentsTab(i); });
      tab.addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        e.preventDefault();
        var next = (i + (e.key === 'ArrowRight' ? 1 : -1) + contentsTabs.length) % contentsTabs.length;
        selectContentsTab(next);
        contentsTabs[next].focus();
      });
    });
  }

  /* ---------- 인스타그램 카드뉴스 목록 · 모달 ---------- */
  var instaDataEl = doc.getElementById('instaData');
  var instaGrid = doc.getElementById('instaGrid');
  var instaItems = [];

  if (instaDataEl) {
    try { instaItems = JSON.parse(instaDataEl.textContent) || []; } catch (err) { instaItems = []; }
  }

  if (instaGrid && instaItems.length) {
    instaItems.forEach(function (item, i) {
      var li = doc.createElement('li');
      li.className = 'insta-card';

      var btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'insta-open';
      btn.setAttribute('aria-label', item.label + ' ' + item.title + ' 카드뉴스 5장 보기');

      var img = doc.createElement('img');
      img.src = item.images[0];
      img.alt = item.label + ' ' + item.title + ' 카드뉴스 표지';
      img.width = 720;
      img.height = 720;
      img.loading = 'lazy';
      img.decoding = 'async';

      var count = doc.createElement('span');
      count.className = 'insta-count';
      count.textContent = item.images.length + '장';

      var date = doc.createElement('span');
      date.className = 'insta-datepill';
      date.textContent = item.label;

      var hint = doc.createElement('span');
      hint.className = 'insta-hint';
      hint.textContent = '전체 보기 →';

      btn.appendChild(img);
      btn.appendChild(count);
      btn.appendChild(date);
      btn.appendChild(hint);
      btn.addEventListener('click', function () { openInsta(i); });

      li.appendChild(btn);
      instaGrid.appendChild(li);
    });
  }

  var instaModal = doc.getElementById('instaModal');
  var instaImage = doc.getElementById('instaImage');
  var instaDate = doc.getElementById('instaDate');
  var instaTag = doc.getElementById('instaTag');
  var instaTitleEl = doc.getElementById('instaTitle');
  var instaBody = doc.getElementById('instaBody');
  var instaOrigin = doc.getElementById('instaOrigin');
  var instaCounter = doc.getElementById('instaCounter');
  var instaPrev = doc.getElementById('instaPrev');
  var instaNext = doc.getElementById('instaNext');
  var instaClose = doc.getElementById('instaClose');
  var instaIndex = 0;
  var instaSlide = 0;
  var instaFocus = null;

  function renderInsta() {
    var item = instaItems[instaIndex];
    if (!item || !instaModal) return;
    var total = item.images.length;
    instaImage.src = item.images[instaSlide];
    instaImage.alt = item.label + ' ' + item.title + ' 카드뉴스 ' + (instaSlide + 1) + '번째 장';
    instaCounter.textContent = (instaSlide + 1) + ' / ' + total;
    instaDate.textContent = item.label;
    instaTag.textContent = item.tag;
    instaTitleEl.textContent = item.title;
    instaBody.textContent = '';
    item.body.forEach(function (line) {
      var p = doc.createElement('p');
      p.textContent = line;
      instaBody.appendChild(p);
    });
    instaOrigin.href = item.url;
    instaPrev.disabled = false;
    instaNext.disabled = false;
  }

  function openInsta(i) {
    if (!instaModal || !instaItems[i]) return;
    instaIndex = i;
    instaSlide = 0;
    instaFocus = doc.activeElement;
    renderInsta();
    instaModal.hidden = false;
    doc.body.style.overflow = 'hidden';
    instaClose.focus();
  }

  function closeInsta() {
    if (!instaModal) return;
    instaModal.hidden = true;
    doc.body.style.overflow = '';
    if (instaFocus && instaFocus.focus) instaFocus.focus();
  }

  function stepInsta(delta) {
    var item = instaItems[instaIndex];
    if (!item) return;
    var total = item.images.length;
    instaSlide = (instaSlide + delta + total) % total;
    renderInsta();
  }

  if (instaModal) {
    instaClose.addEventListener('click', closeInsta);
    instaPrev.addEventListener('click', function () { stepInsta(-1); });
    instaNext.addEventListener('click', function () { stepInsta(1); });

    instaModal.addEventListener('click', function (e) {
      if (e.target === instaModal) closeInsta();
    });

    doc.addEventListener('keydown', function (e) {
      if (instaModal.hidden) return;
      if (e.key === 'Escape') { closeInsta(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); stepInsta(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); stepInsta(1); }
      else if (e.key === 'Tab') {
        var focusables = [instaClose, instaPrev, instaNext, instaOrigin];
        var idx = focusables.indexOf(doc.activeElement);
        e.preventDefault();
        var next = (idx + (e.shiftKey ? -1 : 1) + focusables.length) % focusables.length;
        focusables[next].focus();
      }
    });

    /* 모바일 스와이프 */
    var touchX = null;
    var stage = instaModal.querySelector('.insta-stage');
    if (stage) {
      stage.addEventListener('touchstart', function (e) {
        touchX = e.changedTouches[0].clientX;
      }, { passive: true });
      stage.addEventListener('touchend', function (e) {
        if (touchX === null) return;
        var dx = e.changedTouches[0].clientX - touchX;
        if (Math.abs(dx) > 44) stepInsta(dx < 0 ? 1 : -1);
        touchX = null;
      }, { passive: true });
    }
  }

  /* ---------- 현장 영상 카드 ---------- */
  var videoCards = Array.prototype.slice.call(doc.querySelectorAll('.video-card'));

  videoCards.forEach(function (card) {
    var video = card.querySelector('video');
    var playBtn = card.querySelector('.video-play');
    var frame = card.querySelector('.video-frame');
    if (!video || !playBtn || !frame) return;

    playBtn.addEventListener('click', function () {
      videoCards.forEach(function (other) {
        var v = other.querySelector('video');
        if (v && v !== video) {
          v.pause();
          var of = other.querySelector('.video-frame');
          if (of) of.classList.remove('is-playing');
        }
      });
      frame.classList.add('is-playing');
      video.controls = true;
      /* 사용자가 직접 누른 재생이므로 소리를 켜고 재생합니다 */
      video.muted = false;
      video.volume = 1;
      video.play().catch(function () {});
    });
  });

  /* ---------- 자격증 확대 보기 ---------- */
  var certModal = doc.getElementById('certModal');
  var certImage = doc.getElementById('certImage');
  var certTitle = doc.getElementById('certTitle');
  var certClose = doc.getElementById('certClose');
  var certFocus = null;

  function openCert(btn) {
    if (!certModal || !certImage) return;
    certFocus = btn;
    var src = btn.getAttribute('data-cert');
    var title = btn.getAttribute('data-cert-title') || '';
    certImage.src = src;
    certImage.alt = title + ' 자격증 원본';
    certTitle.textContent = title;
    certModal.hidden = false;
    doc.body.style.overflow = 'hidden';
    certClose.focus();
  }

  function closeCert() {
    if (!certModal) return;
    certModal.hidden = true;
    doc.body.style.overflow = '';
    if (certFocus && certFocus.focus) certFocus.focus();
  }

  Array.prototype.forEach.call(doc.querySelectorAll('.cred-view'), function (btn) {
    btn.addEventListener('click', function () { openCert(btn); });
  });

  if (certModal) {
    certClose.addEventListener('click', closeCert);
    certModal.addEventListener('click', function (e) {
      if (e.target === certModal) closeCert();
    });
    doc.addEventListener('keydown', function (e) {
      if (!certModal.hidden && e.key === 'Escape') closeCert();
    });
  }

  /* ---------- 고객 만족 모니터링: 실시간 카톡 대화 재생 ---------- */
  (function () {
    var section = doc.getElementById('monitoring');
    var phone = doc.getElementById('kakaoPhone');
    var chat = doc.getElementById('kakaoChat');
    if (!section || !phone || !chat) return;

    var tabsWrap = section.querySelector('.monitor-tabs');
    var tabs = Array.prototype.slice.call(section.querySelectorAll('.monitor-tab'));
    var threads = Array.prototype.slice.call(section.querySelectorAll('.kchat-thread'));
    if (!tabs.length || tabs.length !== threads.length) return;

    var current = 0;
    var timers = [];
    var running = false;
    var autoCycle = true;
    var threadDone = false;
    var resumeTimer = 0;

    function clearTimers() {
      timers.forEach(function (t) { window.clearTimeout(t); });
      timers = [];
    }

    function later(fn, ms) {
      timers.push(window.setTimeout(fn, ms));
    }

    function scrollBottom() {
      chat.scrollTop = chat.scrollHeight;
    }

    function selectTab(i) {
      tabs.forEach(function (tab, k) {
        var on = k === i;
        tab.classList.toggle('is-active', on);
        tab.setAttribute('aria-selected', on ? 'true' : 'false');
        tab.tabIndex = on ? 0 : -1;
      });
      threads.forEach(function (thread, k) {
        var on = k === i;
        thread.classList.toggle('is-active', on);
        if (on) thread.removeAttribute('hidden');
        else thread.setAttribute('hidden', '');
      });
      keepTabVisible(tabs[i]);
    }

    function keepTabVisible(tab) {
      if (!tabsWrap || !tab) return;
      if (tabsWrap.scrollWidth <= tabsWrap.clientWidth + 2) return;
      var left = Math.max(0, tabsWrap.scrollLeft + tab.getBoundingClientRect().left - tabsWrap.getBoundingClientRect().left - 12);
      if (tabsWrap.scrollTo) tabsWrap.scrollTo({ left: left, behavior: reduceMotion ? 'auto' : 'smooth' });
      else tabsWrap.scrollLeft = left;
    }

    function next() {
      play((current + 1) % tabs.length);
    }

    function play(i) {
      clearTimers();
      current = i;
      threadDone = false;
      selectTab(i);

      var thread = threads[i];
      var msgs = Array.prototype.slice.call(thread.querySelectorAll('.kmsg'));
      var typing = thread.querySelector('.ktyping');

      msgs.forEach(function (m) { m.classList.remove('is-in'); });
      if (typing) typing.classList.remove('is-in');

      /* 움직임 최소화 설정이면 대화를 한 번에 보여 줍니다 */
      if (reduceMotion) {
        phone.classList.remove('is-live');
        chat.scrollTop = 0;
        return;
      }

      phone.classList.add('is-live');
      chat.scrollTop = 0;

      var t = 0;
      msgs.forEach(function (m) {
        var wait = 1250;
        if (m.classList.contains('from-customer') && typing) {
          t += 650;
          later(function () { typing.classList.add('is-in'); scrollBottom(); }, t);
          t += 1250;
          later(function () { typing.classList.remove('is-in'); }, t);
          wait = 130;
        }
        t += wait;
        later(function () {
          m.classList.add('is-in');
          scrollBottom();
        }, t);
      });

      t += 4200;
      later(function () {
        threadDone = true;
        if (autoCycle) next();
      }, t);
    }

    tabs.forEach(function (tab, i) {
      tab.addEventListener('click', function () {
        autoCycle = false;
        if (resumeTimer) window.clearTimeout(resumeTimer);
        resumeTimer = window.setTimeout(function () {
          autoCycle = true;
          if (threadDone && running) next();
        }, 20000);
        play(i);
      });
      tab.addEventListener('keydown', function (e) {
        var k = e.key;
        if (k !== 'ArrowDown' && k !== 'ArrowRight' && k !== 'ArrowUp' && k !== 'ArrowLeft') return;
        e.preventDefault();
        var dir = (k === 'ArrowDown' || k === 'ArrowRight') ? 1 : -1;
        var ni = (i + dir + tabs.length) % tabs.length;
        tabs[ni].focus();
        tabs[ni].click();
      });
    });

    if (!('IntersectionObserver' in window)) {
      play(0);
      return;
    }

    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          if (!running) {
            running = true;
            play(current);
          }
        } else {
          running = false;
          clearTimers();
        }
      });
    }, { threshold: 0.2 });
    io.observe(section);
  })();

  /* ---------- 실시간 견적 문의 현황 ---------- */
  (function () {
    var listEl = doc.getElementById('inquiryList');
    if (!listEl) return;

    var REPLY = '견적서 보내드렸습니다. 확인 후 회신 부탁드립니다.';
    var PENDING_TEXT = '문의 내용 확인 후 10~40분 내에 답변드리겠습니다.';
    var STORE_KEY = 'kecLiveInquiries.v1';

    var TITLES = [
      '목동 45평 사무실 정기청소 문의',
      '강남구 역삼동 병원 청소 문의',
      '일산 백석동 60평 학원 정기청소 문의',
      '인천 송도 식당·주방 정기청소 문의',
      '여의도 와인바·라운지 청소 문의',
      '부천 상동 헬스장·샤워실 청소 문의',
      '마포구 공덕동 건물 공용부·계단 청소 문의',
      '김포 구래동 80평 수영장 워터존 문의',
      '홍대 테라스 Bar 야간 마감청소 문의',
      '영등포구 당산동 계단·화장실 주3회 문의',
      '양천구 신월동 30평 사무실 정기청소 문의',
      '파주 운정 40평 오피스 사무실 청소 문의',
      '서초구 서초동 법무법인 사무실 청소 문의',
      '인천 부평 50평 피트니스 주 2회 문의',
      '강서구 화곡동 25평 치과 청소 문의',
      '일산 장항동 사우나·찜질방 청소 문의',
      '송파구 문정동 70평 IT사무실 정기청소 문의',
      '부천 중동 학원 강의실·화장실 문의',
      '김포 사우동 호텔 객실·공용부 청소 문의',
      '구로구 디지털로 오피스 3개층 견적 문의',
      '노원구 상계동 20평 요양원 청소 문의',
      '양천구 목동 55평 어학원 정기청소 문의',
      '인천 남동구 공장 사무동·탈의실 문의',
      '마포구 합정동 카페 주방 마감청소 문의',
      '영등포구 여의도 90평 사무실 대청소 문의',
      '파주 금촌동 병원 로비·진료실 문의'
    ];

    var SURNAMES = ['김', '이', '박', '최', '정', '한', '오', '윤', '장', '서', '강', '조', '임', '노', '황', '문', '신', '권', '유', '홍', '송', '전', '고', '손'];
    var ENDINGS = ['수', '영', '준', '진', '호', '미', '석', '아', '우', '연', '민', '희', '택', '은', '현', '재', '혁', '경', '숙', '형', '빈', '결', '솔', '주', '람'];

    var STATUS = {
      pending: { label: '답변 대기중', cls: 'is-pending' },
      quote: { label: '견적 안내중', cls: 'is-quote' },
      booked: { label: '방문 예약', cls: 'is-booked' }
    };

    function pad2(n) { return n < 10 ? '0' + n : '' + n; }

    function hash(str) {
      var h = 2166136261;
      for (var i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      return h >>> 0;
    }

    function makeRandom(seed) {
      var s = seed >>> 0;
      return function () {
        s = (s + 0x6D2B79F5) >>> 0;
        var t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }

    function pick(rnd, arr) { return arr[Math.floor(rnd() * arr.length) % arr.length]; }

    function hhmm(date) { return pad2(date.getHours()) + ':' + pad2(date.getMinutes()); }

    function sameDay(a, b) {
      return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
    }

    /* ---------- 내가 보낸 문의 저장(localStorage) ---------- */
    function loadStore() {
      try {
        var raw = window.localStorage.getItem(STORE_KEY);
        var arr = raw ? JSON.parse(raw) : [];
        if (!Array.isArray(arr)) return [];
        var cutoff = Date.now() - 14 * 86400000;
        return arr.filter(function (it) {
          return it && typeof it.t === 'number' && it.t > cutoff;
        });
      } catch (e) {
        return [];
      }
    }

    var saved = loadStore();

    function saveStore() {
      try { window.localStorage.setItem(STORE_KEY, JSON.stringify(saved)); } catch (e) {}
    }

    function maskTel(raw) {
      var digits = String(raw || '').replace(/[^0-9]/g, '');
      if (digits.length < 7) return '010-**\u002a\u002a-**';
      var head = digits.slice(0, 3);
      var mid = digits.slice(3, 5);
      var tail = digits.slice(-2);
      return head + '-' + mid + '**-**' + tail;
    }

    function makeRow(ts, title, name, tel, delay, base) {
      return { ts: ts, delay: delay, title: title, name: name, tel: tel, base: base };
    }

    function pendingOf(row, now) {
      return row.ts.getTime() + row.delay * 60000 > now.getTime();
    }

    function replyTimeOf(row) {
      return new Date(row.ts.getTime() + row.delay * 60000);
    }

    /* 접속할 때마다 이름·연락처·문의 조합이 달라지도록 실행 시점의 무작위 값을 씨앗에 섞습니다. */
    var visitSalt = (Math.floor(Math.random() * 4294967296) ^ (Date.now() & 0x7fffffff)) >>> 0;
    var cache = {};

    function buildDay(dayOffset) {
      var now = new Date();
      var day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dayOffset);
      var dateKey = day.getFullYear() + '-' + (day.getMonth() + 1) + '-' + day.getDate();
      var rnd = makeRandom(hash(dateKey + '#' + dayOffset + '#' + visitSalt));

      /* 날짜마다 하루 3~10건 사이로 달라집니다. */
      var dayCount = 3 + (hash(dateKey + '#count') % 8);
      var nowMin = now.getHours() * 60 + now.getMinutes();
      var startMin, endMin;
      var count = dayCount;

      if (dayOffset === 0) {
        endMin = Math.max(12, nowMin - 3 - Math.floor(rnd() * 8));
        startMin = Math.max(5, Math.min(8 * 60 + 10, endMin - 7 * 60));
        /* 이른 시간에는 그때까지 들어온 만큼만 보이도록 합니다. */
        count = Math.min(dayCount, Math.max(1, Math.round((nowMin - 5) / 105)));
      } else {
        startMin = 8 * 60 + 12;
        endMin = 19 * 60 + 48;
      }
      if (endMin - startMin < 8) startMin = Math.max(1, endMin - 8);

      var span = endMin - startMin + 1;
      var step = span / count;
      var mins = [];
      for (var b = 0; b < count; b++) {
        var lo = startMin + Math.floor(b * step);
        var hi = Math.min(endMin, startMin + Math.floor((b + 1) * step) - 1);
        if (hi < lo) hi = lo;
        mins.push(lo + Math.floor(rnd() * (hi - lo + 1)));
      }
      for (var q = 1; q < mins.length; q++) {
        if (mins[q] <= mins[q - 1]) mins[q] = Math.min(endMin, mins[q - 1] + 1);
      }
      /* 가장 최근 접수는 몇 분 전에 들어온 것으로 맞춥니다(확인 중 상태). */
      if (count > 1) {
        var latest = Math.max(mins[count - 2] + 2, endMin - Math.floor(rnd() * 9));
        mins[count - 1] = Math.min(endMin, latest);
      }

      var pool = TITLES.slice();
      for (var i = pool.length - 1; i > 0; i--) {
        var j = Math.floor(rnd() * (i + 1));
        var tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
      }

      var rows = [];
      var usedNames = {};
      var usedTels = {};
      for (var d = count - 1; d >= 0; d--) {
        var name = '';
        var guard = 0;
        do {
          name = pick(rnd, SURNAMES) + '*' + pick(rnd, ENDINGS) + '님';
          guard++;
        } while (usedNames[name] && guard < 80);
        usedNames[name] = true;

        var tel = '';
        guard = 0;
        do {
          tel = '010-' + pad2(10 + Math.floor(rnd() * 90)) + '**-**' + pad2(10 + Math.floor(rnd() * 90));
          guard++;
        } while (usedTels[tel] && guard < 80);
        usedTels[tel] = true;

        var m = mins[d];
        var stamp = new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(m / 60), m % 60);

        /* 접수 후 10~40분 사이에 답변이 달립니다. 가장 최근 1건은 항상 확인 중으로 남깁니다. */
        var elapsed = dayOffset === 0 ? nowMin - m : 9999;
        var delay = 10 + Math.floor(rnd() * 31);
        if (d === count - 1) delay = Math.max(delay, Math.min(40, elapsed + 2 + Math.floor(rnd() * 8)));

        rows.push(makeRow(stamp, pool[d % pool.length], name, tel, delay, rnd() < 0.4 ? 'quote' : 'booked'));
      }

      /* 이 브라우저에서 실제로 보낸 문의를 같은 날짜 목록에 합칩니다. */
      var mine = saved.filter(function (it) {
        return it && typeof it.t === 'number' && sameDay(new Date(it.t), day);
      }).map(function (it) {
        return makeRow(new Date(it.t), it.title, it.name, it.tel, it.delay || 20, 'quote');
      });

      return mine.concat(rows).sort(function (a, b) { return b.ts - a.ts; });
    }

    function setTabCount(dayOffset, n) {
      var btn = doc.getElementById(dayOffset === 0 ? 'tabToday' : 'tabYesterday');
      if (!btn) return;
      var em = btn.querySelector('em');
      if (em) em.textContent = n;
    }

    function renderDay(dayOffset) {
      var rows = cache[dayOffset] || (cache[dayOffset] = buildDay(dayOffset));
      var now = new Date();
      listEl.textContent = '';

      rows.forEach(function (row, i) {
        var isPending = pendingOf(row, now);
        var status = isPending ? STATUS.pending : (row.base === 'booked' ? STATUS.booked : STATUS.quote);
        var replyLabel = hhmm(replyTimeOf(row));

        var li = doc.createElement('li');
        li.className = 'inquiry-row' + (i === 0 ? ' is-newest' : '');
        li.style.setProperty('--i', i);

        var when = doc.createElement('span');
        when.className = 'iq-when';
        var dateEl = doc.createElement('span');
        dateEl.className = 'iq-date';
        dateEl.textContent = pad2(row.ts.getMonth() + 1) + '.' + pad2(row.ts.getDate());
        var timeEl = doc.createElement('time');
        timeEl.dateTime = row.ts.getFullYear() + '-' + pad2(row.ts.getMonth() + 1) + '-' + pad2(row.ts.getDate()) + 'T' + hhmm(row.ts);
        timeEl.textContent = hhmm(row.ts);
        when.appendChild(dateEl);
        when.appendChild(timeEl);

        var titleCell = doc.createElement('span');
        titleCell.className = 'iq-main';
        var titleEl = doc.createElement('span');
        titleEl.className = 'iq-title';
        titleEl.textContent = row.title;
        var replyEl = doc.createElement('span');
        replyEl.className = 'iq-reply';
        var replyBadge = doc.createElement('em');
        replyBadge.textContent = isPending ? '접수 확인중' : '답변 ' + replyLabel;
        if (isPending) replyBadge.className = 'is-pending';
        var replyText = doc.createElement('span');
        replyText.textContent = isPending ? PENDING_TEXT : REPLY;
        replyEl.appendChild(replyBadge);
        replyEl.appendChild(replyText);
        titleCell.appendChild(titleEl);
        titleCell.appendChild(replyEl);

        var nameEl = doc.createElement('span');
        nameEl.className = 'iq-name';
        nameEl.textContent = row.name;

        var telEl = doc.createElement('span');
        telEl.className = 'iq-tel';
        telEl.textContent = row.tel;

        var statusEl = doc.createElement('span');
        statusEl.className = 'iq-status ' + status.cls;
        statusEl.textContent = status.label;

        li.appendChild(when);
        li.appendChild(titleCell);
        li.appendChild(nameEl);
        li.appendChild(telEl);
        li.appendChild(statusEl);
        listEl.appendChild(li);
      });

      lastPending = 0;
      for (var p = 0; p < rows.length; p++) if (pendingOf(rows[p], now)) lastPending++;

      setTabCount(dayOffset, rows.length);

      var sumEl = doc.getElementById('inquirySummary');
      if (sumEl) sumEl.textContent = (dayOffset === 0 ? '오늘' : '어제') + ' 접수 ' + rows.length + '건 · 최신 접수 순';

      var panel = doc.getElementById('inquiryPanel');
      if (panel) panel.setAttribute('aria-labelledby', dayOffset === 0 ? 'tabToday' : 'tabYesterday');
    }

    var tabs = Array.prototype.slice.call(doc.querySelectorAll('.inquiry-tab'));
    var activeDay = 0;
    var lastPending = -1;

    function setActiveTab(dayOffset) {
      activeDay = dayOffset;
      tabs.forEach(function (b) {
        var isOn = parseInt(b.getAttribute('data-day'), 10) === dayOffset;
        b.classList.toggle('is-active', isOn);
        b.setAttribute('aria-selected', isOn ? 'true' : 'false');
        b.tabIndex = isOn ? 0 : -1;
      });
    }

    tabs.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var day = parseInt(btn.getAttribute('data-day'), 10) === 1 ? 1 : 0;
        if (day === activeDay && btn.classList.contains('is-active')) return;
        setActiveTab(day);
        renderDay(day);
      });
    });

    /* 예약 상담 폼에서 실제로 문의를 보내면 목록 맨 위에 바로 추가합니다. */
    doc.addEventListener('kec:booking-submit', function (e) {
      var data = (e && e.detail) || {};
      var area = String(data.area || '').trim().slice(0, 24) || '서울';
      var space = String(data.space || '').trim() || '사무실';
      var delay = 10 + Math.floor(Math.random() * 31);

      saved.unshift({
        t: Date.now(),
        title: area + ' ' + space + ' 문의',
        name: '방문자님',
        tel: maskTel(data.tel),
        delay: delay
      });
      if (saved.length > 60) saved = saved.slice(0, 60);
      saveStore();

      delete cache[0];
      setActiveTab(0);
      renderDay(0);
    });

    /* 답변 시간이 지나면 확인 중 → 답변완료로 조용히 바뀝니다. */
    window.setInterval(function () {
      var rows = cache[activeDay];
      if (!rows || !rows.length) return;
      var now = new Date();
      var pendingNow = 0;
      for (var i = 0; i < rows.length; i++) if (pendingOf(rows[i], now)) pendingNow++;
      if (pendingNow !== lastPending) renderDay(activeDay);
    }, 60000);

    var today = new Date();
    var yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
    var todayDateEl = doc.getElementById('tabTodayDate');
    var yesterdayDateEl = doc.getElementById('tabYesterdayDate');
    if (todayDateEl) todayDateEl.textContent = pad2(today.getMonth() + 1) + '.' + pad2(today.getDate());
    if (yesterdayDateEl) yesterdayDateEl.textContent = pad2(yesterday.getMonth() + 1) + '.' + pad2(yesterday.getDate());

    renderDay(0);
    cache[1] = cache[1] || buildDay(1);
    setTabCount(1, cache[1].length);
  })();

  /* ---------- 부드러운 앵커 이동(헤더 높이 보정은 CSS scroll-padding 사용) ---------- */
  doc.addEventListener('click', function (e) {
    var link = e.target.closest('a[href^="#"]');
    if (!link) return;
    var id = link.getAttribute('href');
    if (!id || id === '#') return;
    var target = doc.querySelector(id);
    if (!target) return;
    /* 메뉴가 열려 있으면 닫기 */
    closeNav();
  });

  /* ---------- 맨 위로 ---------- */
  var topBtn = doc.getElementById('topBtn');
  if (topBtn) {
    topBtn.addEventListener('click', function () {
      window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
    });
  }
})();
