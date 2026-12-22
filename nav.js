/* nav.js — единая навигация «назад / на главную» для всех страниц.
   ------------------------------------------------------------
   • Кнопка «← Назад» возвращает туда, откуда пришёл пользователь
     (параметр ?from=… или document.referrer), а если истории нет —
     на главную (index.html).
   • Кнопка «🏠 Главная» всегда ведёт на index.html.
   • При возврате восстанавливается позиция прокрутки страницы.

   Использование на странице:
     <script src="nav.js" defer></script>
   Если на странице уже есть свои кнопки — пометьте их:
     data-nav-back   — сюда повесится «назад»
     data-nav-home   — сюда повесится «на главную»
   Если таких кнопок нет, nav.js создаст плавающую панель сам.
   ------------------------------------------------------------ */
(function () {
  'use strict';

  var HOME_URL = 'index.html';
  var RETURN_FLAG = 'nav:returning';
  var LABELS = {
    'index.html': 'Прописи',
    'dictionary.html': 'Словарь',
    'trainer.html': 'Тренажёр',
    'grammar.html': 'Грамматика',
    'mahjong.html': 'Маджонг',
    'dialogues.html': 'Диалоги',
    'backup.html': 'Прогресс'
  };

  function fileName(path) {
    var parts = String(path || '').split('/');
    return parts[parts.length - 1] || 'index.html';
  }

  function labelFor(path) {
    return LABELS[fileName(path)] || 'Назад';
  }

  function isSameOrigin(url) {
    try { return new URL(url, location.href).origin === location.origin; } catch (e) { return false; }
  }

  // ---------- куда возвращаемся ----------
  function computeBackTarget() {
    var params = new URLSearchParams(location.search);
    var from = params.get('from');
    if (from) {
      var clean = from.split('#')[0];
      return { url: clean, label: params.get('fromLabel') || labelFor(clean), fromUrl: true };
    }
    var ref = document.referrer;
    if (ref && isSameOrigin(ref)) {
      var path = fileName(new URL(ref).pathname);
      if (fileName(location.pathname) !== path) {
        return { url: new URL(ref).pathname + new URL(ref).search, label: labelFor(path), fromUrl: false };
      }
    }
    return { url: HOME_URL, label: 'Прописи', fromUrl: true, isHome: true };
  }

  var target = computeBackTarget();

  function goBack(e) {
    if (e) e.preventDefault();
    try { sessionStorage.setItem(RETURN_FLAG, '1'); } catch (err) {}
    // если пришли по ссылке с ?from= — это прямой переход
    if (target.fromUrl) { location.href = target.url; return; }
    if (history.length > 1) history.back();
    else location.href = target.url;
  }

  function goHome(e) {
    if (e) e.preventDefault();
    try { sessionStorage.setItem(RETURN_FLAG, '1'); } catch (err) {}
    location.href = HOME_URL;
  }

  // ---------- сохранение и восстановление прокрутки ----------
  window.addEventListener('pagehide', function () {
    try {
      sessionStorage.setItem('nav:scroll:' + location.pathname, String(window.scrollY || 0));
    } catch (err) {}
  });

  function restoreScroll() {
    var returning = null;
    try {
      returning = sessionStorage.getItem(RETURN_FLAG);
      if (returning) sessionStorage.removeItem(RETURN_FLAG);
    } catch (err) {}
    if (!returning) return;
    var saved = null;
    try { saved = sessionStorage.getItem('nav:scroll:' + location.pathname); } catch (err) {}
    if (saved === null) return;
    var y = parseInt(saved, 10) || 0;
    if (!y) return;
    setTimeout(function () { window.scrollTo(0, y); }, 80);
    setTimeout(function () { window.scrollTo(0, y); }, 350);
  }

  // ---------- плавающая панель ----------
  function createPill() {
    var wrap = document.createElement('div');
    wrap.className = 'nav-pill';

    var back = document.createElement('a');
    back.className = 'nav-pill-btn';
    back.href = target.url;
    back.innerHTML = '← ' + target.label;
    back.title = 'Вернуться: ' + target.label;
    back.addEventListener('click', goBack);

    var home = document.createElement('a');
    home.className = 'nav-pill-btn home';
    home.href = HOME_URL;
    home.innerHTML = '🏠';
    home.title = 'На главную (прописи)';
    home.setAttribute('aria-label', 'На главную');
    home.addEventListener('click', goHome);

    wrap.appendChild(back);
    wrap.appendChild(home);

    var style = document.createElement('style');
    style.textContent = [
      '.nav-pill{position:fixed;top:calc(10px + env(safe-area-inset-top));left:12px;z-index:120;',
      'display:inline-flex;align-items:center;gap:6px;}',
      '.nav-pill-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;',
      'min-height:38px;padding:8px 14px;border-radius:999px;background:rgba(26,60,94,0.96);',
      'color:#fff;font:700 13px/1 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;',
      'text-decoration:none;box-shadow:0 8px 20px rgba(26,60,94,0.35);',
      'backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);cursor:pointer;}',
      '.nav-pill-btn:hover{background:#0f2740;}',
      '.nav-pill-btn.home{padding:8px 12px;font-size:15px;}',
      '@media (max-width:480px){.nav-pill-btn{min-height:34px;padding:6px 11px;font-size:12px;}',
      '.nav-pill-btn.home{padding:6px 10px;font-size:14px;}}'
    ].join('');

    document.head.appendChild(style);
    document.body.appendChild(wrap);
  }

  function wireExisting() {
    var backBtn = document.querySelector('[data-nav-back]');
    var homeBtn = document.querySelector('[data-nav-home]');

    if (backBtn) {
      backBtn.setAttribute('href', target.url);
      var label = backBtn.getAttribute('data-nav-label');
      if (label !== 'keep') {
        var icon = backBtn.getAttribute('data-nav-icon') || '←';
        var lblSpan = backBtn.querySelector('[data-nav-lbl]');
        if (lblSpan) {
          lblSpan.textContent = target.label;
          var iconSpan = backBtn.querySelector('[data-nav-icon]');
          if (iconSpan) iconSpan.textContent = icon;
          else if (!backBtn.textContent.trim().replace(target.label, '').trim()) {
            backBtn.insertAdjacentText('afterbegin', icon + ' ');
          }
        } else {
          backBtn.textContent = icon + ' ' + target.label;
        }
      }
      backBtn.setAttribute('title', 'Вернуться: ' + target.label);
      backBtn.addEventListener('click', goBack);
    }
    if (homeBtn) {
      homeBtn.setAttribute('href', HOME_URL);
      homeBtn.addEventListener('click', goHome);
    }
    if (!backBtn) createPill();
    else if (!homeBtn) {
      // добавляем кнопку «домой» рядом с существующей «назад»
      var home = document.createElement('a');
      home.className = backBtn.className + ' nav-home-extra';
      home.href = HOME_URL;
      home.title = 'На главную (прописи)';
      home.setAttribute('aria-label', 'На главную');
      home.textContent = '🏠';
      home.addEventListener('click', goHome);
      backBtn.parentNode.insertBefore(home, backBtn.nextSibling);
    }
  }

  function init() {
    wireExisting();
    restoreScroll();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  window.NAV = { backTarget: target, goBack: goBack, goHome: goHome };
})();
