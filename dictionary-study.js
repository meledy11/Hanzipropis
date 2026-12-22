/* ============================================================
   dictionary-study.js — учебные инструменты словаря
   ------------------------------------------------------------
   • категории (порядок слов по темам)
   • избранное (⭐ на карточке)
   • интервальное повторение избранного (SRS)
   • тесты слов (4 варианта ответа)
   • диктант (аудирование + ввод иероглифов)
   • режим размытия и режим «вспомнить слово»

   Зависимости: dictionary-data.js (window.HSK_DICT),
                dictionary-categories.js (window.DICT_CATEGORIES),
                API страницы — window.DICT_CORE
   ============================================================ */
(function () {
  'use strict';

  const CORE = window.DICT_CORE || {};
  const CATS = window.DICT_CATEGORIES || { list: [{ id: 'other', emoji: '📌', title: 'Разное' }], of: {} };

  const FAV_KEY = 'hanzi_dict_favs_v1';
  const SRS_KEY = 'hanzi_dict_srs_v1';
  const VIEW_KEY = 'hanzi_dict_view_v1';
  const MODE_KEY = 'hanzi_dict_mode_v1';
  const OPEN_KEY = 'hanzi_dict_cats_open_v1';
  const CATLEVEL_KEY = 'hanzi_dict_cat_level_v1';

  // ============================================================
  // УТИЛИТЫ
  // ============================================================
  const $ = (id) => document.getElementById(id);
  const qsa = (sel, root) => Array.prototype.slice.call((root || document).querySelectorAll(sel));

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const val = JSON.parse(raw);
      return val == null ? fallback : val;
    } catch (e) { return fallback; }
  }
  function saveJSON(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  const DAY = 86400000;
  const MIN = 60000;

  function plural(n, one, few, many) {
    const n10 = n % 10, n100 = n % 100;
    if (n10 === 1 && n100 !== 11) return one;
    if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return few;
    return many;
  }

  function fmtInterval(days) {
    if (days < 1) return 'сейчас';
    if (days === 1) return '1 день';
    if (days < 30) return days + ' дн.';
    if (days < 365) return Math.round(days / 30) + ' мес.';
    return Math.round(days / 365) + ' г.';
  }

  function speak(text) {
    if (CORE.speakChinese) { try { CORE.speakChinese(text); } catch (e) {} }
  }

  // ============================================================
  // ДАННЫЕ
  // ============================================================
  const WORDS = [];
  const byWord = Object.create(null);

  function buildWords() {
    const dict = CORE.DICT || window.HSK_DICT || {};
    for (let lvl = 1; lvl <= 6; lvl++) {
      const d = dict['hsk' + lvl];
      if (!d || !d.words) continue;
      for (const w of d.words) {
        if (byWord[w]) { byWord[w].levels.push(lvl); continue; }
        const item = {
          word: w,
          level: lvl,
          levels: [lvl],
          py: (d.pinyin || {})[w] || '',
          ru: (d.ru || {})[w] || '',
          emoji: (d.emoji || {})[w] || '📌',
          ex: (d.example || {})[w] || '',
          cat: (CATS.of && CATS.of[w]) || 'other'
        };
        byWord[w] = item;
        WORDS.push(item);
      }
    }
  }
  buildWords();

  function splitExample(ex) {
    if (!ex) return { zh: '', ru: '' };
    const parts = String(ex).split(' — ');
    return { zh: parts[0] || '', ru: parts.slice(1).join(' — ') || '' };
  }

  // ============================================================
  // ИЗБРАННОЕ
  // ============================================================
  const Favorites = {
    data: loadJSON(FAV_KEY, {}),
    save() { saveJSON(FAV_KEY, this.data); updateBadges(); },
    has(w) { return !!this.data[w]; },
    count() { return Object.keys(this.data).length; },
    add(w) {
      if (!this.data[w]) { this.data[w] = { added: Date.now() }; this.save(); }
    },
    remove(w) {
      if (this.data[w]) { delete this.data[w]; this.save(); }
    },
    toggle(w) {
      if (this.data[w]) this.remove(w); else this.add(w);
      return this.has(w);
    },
    words() {
      return Object.keys(this.data).map(w => byWord[w]).filter(Boolean);
    }
  };

  // ============================================================
  // ИНТЕРВАЛЬНОЕ ПОВТОРЕНИЕ (SRS)
  // ============================================================
  const SRS = {
    data: loadJSON(SRS_KEY, {}),
    save() { saveJSON(SRS_KEY, this.data); updateBadges(); },
    empty() { return { i: 0, e: 2.5, due: 0, reps: 0, lapses: 0, last: 0 }; },
    get(w) {
      const s = this.data[w];
      if (!s) return this.empty();
      return Object.assign(this.empty(), s);
    },
    isDue(w) {
      const s = this.get(w);
      return s.due <= Date.now();
    },
    // q: 0 — не помню, 1 — трудно, 2 — хорошо, 3 — легко
    grade(w, q) {
      const s = this.get(w);
      if (q === 0) {
        s.reps = 0;
        s.lapses += 1;
        s.e = Math.max(1.3, s.e - 0.2);
        s.i = 0;
        s.due = Date.now() + 10 * MIN;
      } else {
        s.reps += 1;
        if (q === 1) s.e = Math.max(1.3, s.e - 0.15);
        if (q === 3) s.e = Math.min(3.2, s.e + 0.15);
        let days;
        if (s.reps === 1) days = q === 3 ? 3 : (q === 1 ? 1 : 2);
        else if (s.reps === 2) days = q === 3 ? 8 : (q === 1 ? 2 : 5);
        else days = Math.round(Math.max(1, (s.i || 1) * s.e * (q === 1 ? 0.6 : q === 3 ? 1.35 : 1)));
        s.i = Math.min(days, 365);
        s.due = Date.now() + s.i * DAY;
      }
      s.last = Date.now();
      this.data[w] = s;
      this.save();
      return s;
    },
    preview(w) {
      const raw = this.get(w);
      const out = [];
      [0, 1, 2, 3].forEach(q => {
        const s = Object.assign({}, raw);
        if (q === 0) { out.push('10 мин'); return; }
        let days;
        const reps = s.reps + 1;
        if (reps === 1) days = q === 3 ? 3 : (q === 1 ? 1 : 2);
        else if (reps === 2) days = q === 3 ? 8 : (q === 1 ? 2 : 5);
        else days = Math.round(Math.max(1, (s.i || 1) * Math.max(1.3, s.e + (q === 1 ? -0.15 : q === 3 ? 0.15 : 0)) * (q === 1 ? 0.6 : q === 3 ? 1.35 : 1)));
        out.push(fmtInterval(Math.min(days, 365)));
      });
      return out;
    },
    dueFavorites() {
      const now = Date.now();
      return Favorites.words()
        .filter(it => SRS.get(it.word).due <= now)
        .sort((a, b) => {
          const sa = SRS.get(a.word), sb = SRS.get(b.word);
          if (sa.reps !== sb.reps) return sa.reps - sb.reps;
          return sa.due - sb.due;
        });
    },
    statistics() {
      const favs = Favorites.words();
      let due = 0, learning = 0, mastered = 0;
      favs.forEach(it => {
        const s = SRS.get(it.word);
        if (s.due <= Date.now()) due++;
        if (s.i >= 60) mastered++;
        else if (s.reps > 0) learning++;
      });
      return { total: favs.length, due: due, learning: learning, mastered: mastered };
    }
  };

  // ============================================================
  // ОТРИСОВКА КАРТОЧКИ (та же разметка, что на странице)
  // ============================================================
  function cardHtml(it) {
    const ex = splitExample(it.ex);
    return '<div class="card" data-word="' + esc(it.word) + '" data-level="' + it.level + '">' +
      '<button class="fav-btn" type="button" data-fav="' + esc(it.word) + '" title="В избранное">☆</button>' +
      '<div class="row1">' +
        '<span class="emoji">' + esc(it.emoji || '📌') + '</span>' +
        '<span class="chinese" data-say="' + esc(it.word) + '">' + esc(it.word) + '</span>' +
        '<span class="pinyin">' + esc(it.py) + '</span>' +
        '<button class="speaker-btn" data-say="' + esc(it.word) + '" title="Озвучить">🔊</button>' +
        '<a class="train-btn" href="trainer.html?word=' + encodeURIComponent(it.word) + '&from=dictionary.html" title="Тренировать написание">✍️</a>' +
      '</div>' +
      '<div class="russian">' + esc(it.ru) + '</div>' +
      (ex.zh
        ? '<div class="example" data-say="' + esc(ex.zh) + '">' +
            '<span class="zh">' + esc(ex.zh) + '</span>' +
            '<button class="speaker-btn" data-say="' + esc(ex.zh) + '" title="Озвучить предложение">🔊</button>' +
            '<span class="ru-ex">' + esc(ex.ru) + '</span>' +
          '</div>'
        : '') +
      '</div>';
  }

  function refreshFavMarks() {
    qsa('[data-fav]').forEach(btn => {
      const w = btn.getAttribute('data-fav');
      const on = Favorites.has(w);
      btn.textContent = on ? '⭐' : '☆';
      btn.classList.toggle('active', on);
      btn.title = on ? 'Убрать из избранного' : 'В избранное';
      const card = btn.closest('.card');
      if (card) card.classList.toggle('favorite', on);
    });
  }

  // ============================================================
  // РЕЖИМЫ ПРОСМОТРА: размытие / вспомнить
  // ============================================================
  const MODES = [
    { id: '', label: '👁 Обычный вид' },
    { id: 'recall', label: '🙈 Вспомнить слово' }
  ];
  let studyMode = localStorage.getItem(MODE_KEY) || '';
  if (!MODES.some(m => m.id === studyMode)) studyMode = '';

  function applyStudyMode() {
    document.body.classList.toggle('study-recall', studyMode === 'recall');
    const btn = $('modeBtn');
    if (btn) {
      const cur = MODES.find(m => m.id === studyMode) || MODES[0];
      btn.textContent = cur.label;
      btn.classList.toggle('accent', studyMode !== '');
    }
    // при переключении режима все карточки снова «закрыты»
    if (studyMode) {
      qsa('.card.revealed').forEach(c => c.classList.remove('revealed'));
    }
  }

  function cycleMode() {
    const idx = MODES.findIndex(m => m.id === studyMode);
    studyMode = MODES[(idx + 1) % MODES.length].id;
    localStorage.setItem(MODE_KEY, studyMode);
    applyStudyMode();
  }

  // ============================================================
  // БЕЙДЖИ И КНОПКИ
  // ============================================================
  function updateBadges() {
    const st = SRS.statistics();
    const favBadge = $('favCount');
    const dueBadge = $('dueCount');
    if (favBadge) favBadge.textContent = st.total;
    if (dueBadge) {
      dueBadge.textContent = st.due;
      dueBadge.classList.toggle('hot', st.due > 0);
    }
    const viewFavBtn = document.querySelector('.view-btn[data-view="favorites"]');
    if (viewFavBtn) {
      viewFavBtn.textContent = '⭐ Избранное' + (st.total ? ' · ' + st.total : '');
    }
  }

  // ============================================================
  // ВИДЫ: уровни / категории / избранное
  // ============================================================
  let view = localStorage.getItem(VIEW_KEY) || 'levels';
  let currentLevel = 'hsk1';

  function setView(next) {
    view = next;
    localStorage.setItem(VIEW_KEY, view);
    qsa('.view-btn').forEach(b => b.classList.toggle('active', b.getAttribute('data-view') === view));
    applyView();
  }

  function applyView() {
    const dyn = $('dynView');
    const levelContents = qsa('.tab-content').filter(el => el.id && /^tab-hsk\d$/.test(el.id));
    const tabBtns = qsa('.tab-btn');

    levelContents.forEach(el => el.classList.remove('active'));
    if (dyn) dyn.classList.remove('active');
    tabBtns.forEach(b => b.classList.remove('active'));

    if (view === 'levels') {
      const target = $('tab-' + currentLevel);
      if (target) target.classList.add('active');
      const btn = document.querySelector('.tab-btn[data-tab="' + currentLevel + '"]');
      if (btn) btn.classList.add('active');
    } else if (view === 'categories') {
      if (dyn) dyn.classList.add('active');
      renderCategories();
      refreshFavMarks();
    } else if (view === 'favorites') {
      if (dyn) dyn.classList.add('active');
      renderFavorites();
      refreshFavMarks();
    }
  }

  let catLevel = parseInt(localStorage.getItem(CATLEVEL_KEY) || '0', 10) || 0;

  function categoryWords(catId) {
    return WORDS
      .filter(w => w.cat === catId && (!catLevel || w.levels.indexOf(catLevel) !== -1))
      .sort((a, b) => a.level - b.level);
  }

  function wordCountForLevel(lvl) {
    return WORDS.filter(w => w.levels.indexOf(lvl) !== -1).length;
  }

  function catLevelChips() {
    const counts = { 0: 0 };
    for (let l = 1; l <= 6; l++) counts[l] = 0;
    WORDS.forEach(w => {
      counts[0]++;
      w.levels.forEach(l => { counts[l] = (counts[l] || 0) + 1; });
    });
    let html = '<div class="chips" id="catLevelChips" style="margin:0 4px 14px;">';
    html += '<button class="chip' + (catLevel === 0 ? ' active' : '') + '" data-cat-level="0" type="button">Все · ' + counts[0] + '</button>';
    for (let l = 1; l <= 6; l++) {
      html += '<button class="chip' + (catLevel === l ? ' active' : '') + '" data-cat-level="' + l + '" type="button">HSK ' + l + ' · ' + counts[l] + '</button>';
    }
    return html + '</div>';
  }

  function renderCategories() {
    const dyn = $('dynView');
    if (!dyn) return;
    const open = loadJSON(OPEN_KEY, {});
    const frag = document.createDocumentFragment();

    const head = document.createElement('div');
    head.style.cssText = 'display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;margin:0 4px 12px;';
    head.innerHTML = '<div style="font-size:20px;font-weight:800;color:#1a2d44;">🗂 Слова по категориям</div>' +
      '<div style="font-size:13px;color:#6b8299;font-weight:600;">' +
      (catLevel ? 'HSK ' + catLevel + ' · ' + wordCountForLevel(catLevel) : WORDS.length) +
      ' ' + plural(catLevel ? wordCountForLevel(catLevel) : WORDS.length, 'слово', 'слова', 'слов') +
      ' · ' + CATS.list.length + ' тем</div>';
    frag.appendChild(head);

    const chipsWrap = document.createElement('div');
    chipsWrap.innerHTML = catLevelChips();
    frag.appendChild(chipsWrap);

    CATS.list.forEach(cat => {
      const items = categoryWords(cat.id);
      if (!items.length) return;
      const isOpen = !!open[cat.id];

      const section = document.createElement('div');
      section.className = 'cat-section' + (isOpen ? '' : ' collapsed');
      section.dataset.cat = cat.id;

      const headEl = document.createElement('div');
      headEl.className = 'cat-head';
      headEl.innerHTML =
        '<span class="cat-arrow">▼</span>' +
        '<span class="cat-emoji">' + cat.emoji + '</span>' +
        '<span class="cat-title">' + esc(cat.title) + '</span>' +
        '<span class="cat-count">' + items.length + (catLevel ? ' · HSK ' + catLevel : '') + '</span>';
      section.appendChild(headEl);

      const tools = document.createElement('div');
      tools.className = 'cat-tools';
      tools.style.cssText = 'margin:-4px 0 12px;' + (isOpen ? '' : 'display:none;');
      tools.innerHTML =
        '<button class="cat-tool" data-cat-quiz="' + cat.id + '">🧪 Тест по теме</button>' +
        '<button class="cat-tool" data-cat-dict="' + cat.id + '">🎧 Диктант</button>' +
        '<button class="cat-tool" data-cat-fav="' + cat.id + '">⭐ В избранное всё</button>';
      section.appendChild(tools);

      const body = document.createElement('div');
      body.className = 'cat-body';
      body.innerHTML = '<div class="vocab-grid"></div>';
      section.appendChild(body);
      section._words = items;
      section._filled = false;

      if (isOpen) fillSection(section);

      frag.appendChild(section);
    });

    dyn.innerHTML = '';
    dyn.appendChild(frag);
  }

  function fillSection(section) {
    if (section._filled) return;
    const grid = section.querySelector('.cat-body .vocab-grid');
    if (!grid) return;
    grid.innerHTML = section._words.map(cardHtml).join('');
    section._filled = true;
    refreshFavMarks();
  }

  function toggleSection(section) {
    const catId = section.dataset.cat;
    const open = loadJSON(OPEN_KEY, {});
    const willOpen = section.classList.contains('collapsed');
    section.classList.toggle('collapsed', !willOpen);
    const tools = section.querySelector('.cat-tools');
    if (tools) tools.style.display = willOpen ? '' : 'none';
    if (willOpen) fillSection(section);
    open[catId] = willOpen;
    saveJSON(OPEN_KEY, open);
  }

  function renderFavorites() {
    const dyn = $('dynView');
    if (!dyn) return;
    const st = SRS.statistics();
    const favs = Favorites.words().sort((a, b) => {
      const sa = SRS.get(a.word), sb = SRS.get(b.word);
      return (sa.due || 0) - (sb.due || 0) || a.level - b.level;
    });

    dyn.innerHTML = '';
    const wrap = document.createElement('div');
    wrap.innerHTML =
      '<div style="display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;margin:0 4px 14px;">' +
        '<div style="font-size:20px;font-weight:800;color:#1a2d44;">⭐ Избранное</div>' +
        '<div style="font-size:13px;color:#6b8299;font-weight:600;">слова, которые вы сохранили</div>' +
      '</div>' +
      '<div class="fav-stats">' +
        '<div class="fav-stat"><div class="num">' + st.total + '</div><div class="lbl">ВСЕГО СЛОВ</div></div>' +
        '<div class="fav-stat"><div class="num" style="color:#c0392b">' + st.due + '</div><div class="lbl">К ПОВТОРЕНИЮ</div></div>' +
        '<div class="fav-stat"><div class="num" style="color:#e8a33d">' + st.learning + '</div><div class="lbl">В ПРОЦЕССЕ</div></div>' +
        '<div class="fav-stat"><div class="num" style="color:#16835f">' + st.mastered + '</div><div class="lbl">ВЫУЧЕНО</div></div>' +
      '</div>' +
      (st.total
        ? '<div class="fav-actions">' +
            '<button class="tool-btn accent" data-act="review">🔄 Повторять' + (st.due ? ' (' + st.due + ')' : '') + '</button>' +
            '<button class="tool-btn" data-act="quiz-fav">🧪 Тест по избранному</button>' +
            '<button class="tool-btn" data-act="dict-fav">🎧 Диктант по избранному</button>' +
            '<button class="tool-btn" data-act="fav-clear">🗑 Очистить</button>' +
          '</div>'
        : '');
    dyn.appendChild(wrap);

    if (!favs.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.innerHTML = '<span class="big">⭐</span>Пока пусто. Нажмите звёздочку на любой карточке слова — оно появится здесь, а программа будет предлагать его для повторения в нужный день.';
      dyn.appendChild(empty);
      return;
    }

    const section = document.createElement('div');
    section.className = 'cat-section';
    section.innerHTML = '<div class="vocab-grid">' + favs.map(cardHtml).join('') + '</div>';
    dyn.appendChild(section);
    refreshFavMarks();
  }

  // ============================================================
  // ОВЕРЛЕЙ
  // ============================================================
  const overlay = $('studyOverlay');
  const sheet = $('studySheet');
  let session = null;   // текущая сессия

  function openSheet(html) {
    if (!overlay || !sheet) return;
    sheet.innerHTML = html;
    overlay.classList.add('show');
    document.body.style.overflow = 'hidden';
  }
  function closeSheet() {
    if (!overlay) return;
    overlay.classList.remove('show');
    document.body.style.overflow = '';
    session = null;
  }
  function sheetHead(title) {
    return '<div class="sheet-head"><h2>' + title + '</h2>' +
      '<button class="sheet-close" data-close="1" type="button" aria-label="Закрыть">×</button></div>';
  }

  if (overlay) {
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeSheet();
      if (e.target.closest('[data-close]')) closeSheet();
    });
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && overlay && overlay.classList.contains('show')) closeSheet();
  });

  // ============================================================
  // ОБЩИЕ СПИСКИ ДЛЯ ТЕСТА / ДИКТАНТА
  // ============================================================
  function poolBySource(source) {
    if (source === 'all') return WORDS.slice();
    if (source === 'favorites') return Favorites.words();
    if (source.indexOf('cat:') === 0) return categoryWords(source.slice(4));
    const lvl = parseInt(source.replace('hsk', ''), 10);
    if (lvl >= 1 && lvl <= 6) {
      return WORDS.filter(w => w.levels.indexOf(lvl) !== -1);
    }
    return WORDS.slice();
  }

  function sourceLabel(source) {
    if (source === 'all') return 'все слова';
    if (source === 'favorites') return 'избранное';
    if (source.indexOf('cat:') === 0) {
      const cat = CATS.list.find(c => c.id === source.slice(4));
      return cat ? cat.title.toLowerCase() : 'тема';
    }
    return 'HSK ' + source.replace('hsk', '');
  }

  function sourceOptions(selected) {
    const favCount = Favorites.count();
    let html = '<option value="all"' + (selected === 'all' ? ' selected' : '') + '>Все слова · ' + WORDS.length + '</option>';
    for (let l = 1; l <= 6; l++) {
      html += '<option value="hsk' + l + '"' + (selected === 'hsk' + l ? ' selected' : '') + '>HSK ' + l + '</option>';
    }
    html += '<option value="favorites"' + (selected === 'favorites' ? ' selected' : '') + '>⭐ Избранное · ' + favCount + '</option>';
    CATS.list.forEach(c => {
      const n = categoryWords(c.id).length;
      if (!n) return;
      html += '<option value="cat:' + c.id + '"' + (selected === 'cat:' + c.id ? ' selected' : '') + '>' + c.emoji + ' ' + esc(c.title) + ' · ' + n + '</option>';
    });
    return html;
  }

  // ============================================================
  // ТЕСТ
  // ============================================================
  const QUIZ_TYPES = [
    { id: 'zh-ru', label: '中文 → перевод' },
    { id: 'ru-zh', label: 'перевод → 中文' },
    { id: 'audio-ru', label: '🔊 на слух → перевод' },
    { id: 'py-zh', label: 'пиньинь → 中文' },
    { id: 'mix', label: '🎲 смешанный' }
  ];

  function openQuizSetup(preset) {
    preset = preset || {};
    const source = preset.source || 'hsk1';
    const type = preset.type || 'zh-ru';
    openSheet(
      sheetHead('🧪 Тест слов') +
      '<div class="field"><label>Откуда слова</label>' +
        '<div class="select-row"><select class="dict-select" id="quizSource">' + sourceOptions(source) + '</select></div>' +
      '</div>' +
      '<div class="field"><label>Тип вопроса</label><div class="chips" id="quizType">' +
        QUIZ_TYPES.map(t => '<button class="chip' + (t.id === type ? ' active' : '') + '" data-type="' + t.id + '" type="button">' + t.label + '</button>').join('') +
      '</div></div>' +
      '<div class="field"><label>Сколько вопросов</label><div class="chips" id="quizCount">' +
        [10, 20, 30, 50].map(n => '<button class="chip' + (n === 20 ? ' active' : '') + '" data-count="' + n + '" type="button">' + n + '</button>').join('') +
      '</div></div>' +
      '<button class="start-btn" id="quizStart" type="button">Начать тест</button>'
    );

    let state = { source: source, type: type, count: 20 };
    $('quizSource').addEventListener('change', (e) => { state.source = e.target.value; });
    $('quizType').addEventListener('click', (e) => {
      const b = e.target.closest('.chip'); if (!b) return;
      qsa('.chip', $('quizType')).forEach(x => x.classList.remove('active'));
      b.classList.add('active');
      state.type = b.getAttribute('data-type');
    });
    $('quizCount').addEventListener('click', (e) => {
      const b = e.target.closest('.chip'); if (!b) return;
      qsa('.chip', $('quizCount')).forEach(x => x.classList.remove('active'));
      b.classList.add('active');
      state.count = parseInt(b.getAttribute('data-count'), 10);
    });
    $('quizStart').addEventListener('click', () => startQuiz(state));
  }

  function startQuiz(cfg) {
    const pool = poolBySource(cfg.source);
    if (pool.length < 4) {
      openSheet(sheetHead('🧪 Тест слов') +
        '<div class="session-done"><div class="sd-emoji">🤏</div>' +
        '<div class="sd-title">Мало слов</div>' +
        '<div class="sd-text">Для теста нужно минимум 4 слова в выбранном наборе. Сейчас там ' + pool.length + '.</div>' +
        '<div class="sheet-actions"><button class="tool-btn accent" data-act="quiz-again" type="button">Настроить заново</button></div></div>');
      return;
    }
    const items = shuffle(pool).slice(0, Math.min(cfg.count, pool.length));
    session = {
      kind: 'quiz',
      items: items,
      pool: pool,
      type: cfg.type,
      source: cfg.source,
      idx: 0,
      score: 0,
      mistakes: [],
      answered: false,
      startedAt: Date.now()
    };
    renderQuizQuestion();
  }

  function pickType(type) {
    if (type !== 'mix') return type;
    const list = ['zh-ru', 'ru-zh', 'audio-ru', 'py-zh'];
    return list[Math.floor(Math.random() * list.length)];
  }

  function renderQuizQuestion() {
    const s = session;
    if (!s) return;
    if (s.idx >= s.items.length) return renderQuizResult();

    const it = s.items[s.idx];
    const type = pickType(s.type);
    s.currentType = type;
    s.answered = false;

    // варианты ответа
    const useRu = (type === 'zh-ru' || type === 'audio-ru');
    const correctText = useRu ? it.ru : it.word;
    const distractors = [];
    const seen = Object.create(null);
    seen[correctText] = true;
    const shuffledPool = shuffle(s.pool);
    for (const cand of shuffledPool) {
      if (distractors.length >= 3) break;
      if (cand.word === it.word) continue;
      const text = useRu ? cand.ru : cand.word;
      if (!text || seen[text]) continue;
      seen[text] = true;
      distractors.push({ text: text, item: cand });
    }
    const options = shuffle([{ text: correctText, correct: true, item: it }].concat(distractors));
    s.options = options;

    let prompt = '';
    if (type === 'zh-ru') {
      prompt = '<div class="q-word">' + esc(it.word) + '</div>' +
        '<button class="q-speak" data-say="' + esc(it.word) + '" type="button">🔊</button>' +
        '<div class="q-hint">Что это значит?</div>';
    } else if (type === 'ru-zh') {
      prompt = '<div class="q-ru">' + esc(it.ru) + '</div><div class="q-hint">Выберите иероглифы</div>';
    } else if (type === 'py-zh') {
      prompt = '<div class="q-pinyin">' + esc(it.py) + '</div><div class="q-hint">Как это пишется?</div>';
    } else {
      prompt = '<button class="q-speak" style="font-size:34px;padding:16px 26px" data-say="' + esc(it.word) + '" type="button">🔊</button>' +
        '<div class="q-hint">Послушайте и выберите перевод</div>';
    }

    openSheet(
      '<div class="sess-bar"><i style="width:' + Math.round(s.idx / s.items.length * 100) + '%"></i></div>' +
      '<div class="sess-meta"><span>Вопрос ' + (s.idx + 1) + ' из ' + s.items.length + '</span><span>Верно: ' + s.score + '</span></div>' +
      '<div class="q-card">' + prompt + '</div>' +
      '<div class="options" id="quizOptions">' +
        options.map((o, i) =>
          '<button class="option" data-opt="' + i + '" type="button">' +
            (useRu ? esc(o.text) : '<span class="opt-char">' + esc(o.text) + '</span>') +
          '</button>').join('') +
      '</div>' +
      '<div class="fb" id="quizFb"></div>'
    );

    if (type === 'audio-ru') speak(it.word);

    const optsEl = $('quizOptions');
    optsEl.addEventListener('click', (e) => {
      const b = e.target.closest('.option');
      if (!b || s.answered) return;
      answerQuiz(parseInt(b.getAttribute('data-opt'), 10));
    });
  }

  function answerQuiz(choice) {
    const s = session;
    if (!s || s.answered) return;
    s.answered = true;
    const it = s.items[s.idx];
    const chosen = s.options[choice];
    const ok = !!(chosen && chosen.correct);

    qsa('#quizOptions .option').forEach((btn, i) => {
      btn.disabled = true;
      if (s.options[i].correct) btn.classList.add('correct');
      else if (i === choice) btn.classList.add('wrong');
    });
    const fb = $('quizFb');
    if (ok) {
      s.score++;
      if (fb) { fb.className = 'fb ok'; fb.textContent = '✅ Верно! ' + it.word + ' · ' + it.py; }
    } else {
      s.mistakes.push(it);
      if (fb) { fb.className = 'fb no'; fb.textContent = '❌ Правильно: ' + it.word + ' · ' + it.py + ' — ' + it.ru; }
      // ошибочное слово SRS-понижаем, если оно в избранном
      if (Favorites.has(it.word)) SRS.grade(it.word, 0);
    }
    if (!ok && s.currentType === 'audio-ru') speak(it.word);

    setTimeout(() => {
      s.idx++;
      renderQuizQuestion();
    }, ok ? 700 : 1700);
  }

  function renderQuizResult() {
    const s = session;
    if (!s) return;
    const total = s.items.length;
    const pct = Math.round(s.score / total * 100);
    const emoji = pct >= 90 ? '🏆' : pct >= 70 ? '🎉' : pct >= 50 ? '👍' : '💪';
    const title = pct >= 90 ? 'Отлично!' : pct >= 70 ? 'Хорошо!' : pct >= 50 ? 'Неплохо' : 'Нужно повторить';

    openSheet(
      sheetHead('🧪 Результат теста') +
      '<div class="session-done">' +
        '<div class="sd-emoji">' + emoji + '</div>' +
        '<div class="sd-title">' + title + '</div>' +
        '<div class="sd-text">Правильно ' + s.score + ' из ' + total + ' · ' + pct + '%<br>' +
        'набор: ' + esc(sourceLabel(s.source)) + '</div>' +
      '</div>' +
      (s.mistakes.length
        ? '<div style="font-size:12px;font-weight:800;color:#6b8299;text-transform:uppercase;margin-bottom:6px;">Ошибки (' + s.mistakes.length + ')</div>' +
          '<div class="mistake-list">' + s.mistakes.map(it =>
            '<div class="mistake-item" data-say="' + esc(it.word) + '">' +
              '<div class="mi-char">' + esc(it.word) + '</div>' +
              '<div class="mi-info"><div class="mi-py">' + esc(it.py) + '</div>' +
              '<div class="mi-ru">' + esc(it.ru) + '</div></div>' +
              '<button class="fav-btn' + (Favorites.has(it.word) ? ' active' : '') + '" style="position:static" data-fav="' + esc(it.word) + '" type="button">' +
                (Favorites.has(it.word) ? '⭐' : '☆') + '</button>' +
            '</div>').join('') + '</div>'
        : '') +
      '<div class="sheet-actions">' +
        (s.mistakes.length ? '<button class="tool-btn" data-act="quiz-mistakes" type="button">🔁 Тест по ошибкам</button>' : '') +
        (s.mistakes.length ? '<button class="tool-btn" data-act="fav-mistakes" type="button">⭐ Ошибки в избранное</button>' : '') +
        '<button class="tool-btn accent" data-act="quiz-new" type="button">🧪 Новый тест</button>' +
      '</div>'
    );
  }

  // ============================================================
  // ДИКТАНТ
  // ============================================================
  function openDictationSetup(preset) {
    preset = preset || {};
    const source = preset.source || 'hsk1';
    openSheet(
      sheetHead('🎧 Диктант') +
      '<div class="field"><label>Откуда слова</label>' +
        '<div class="select-row"><select class="dict-select" id="dictSource">' + sourceOptions(source) + '</select></div></div>' +
      '<div class="field"><label>Подсказка</label><div class="chips" id="dictHint">' +
        '<button class="chip active" data-hint="none" type="button">Без подсказки</button>' +
        '<button class="chip" data-hint="pinyin" type="button">Пиньинь</button>' +
        '<button class="chip" data-hint="first" type="button">Первый иероглиф</button>' +
      '</div></div>' +
      '<div class="field"><label>Сколько слов</label><div class="chips" id="dictCount">' +
        [10, 20, 30, 50].map(n => '<button class="chip' + (n === 20 ? ' active' : '') + '" data-count="' + n + '" type="button">' + n + '</button>').join('') +
      '</div></div>' +
      '<button class="start-btn" id="dictStart" type="button">Начать диктант</button>'
    );

    const state = { source: source, hint: 'none', count: 20 };
    $('dictSource').addEventListener('change', e => { state.source = e.target.value; });
    $('dictHint').addEventListener('click', e => {
      const b = e.target.closest('.chip'); if (!b) return;
      qsa('.chip', $('dictHint')).forEach(x => x.classList.remove('active'));
      b.classList.add('active');
      state.hint = b.getAttribute('data-hint');
    });
    $('dictCount').addEventListener('click', e => {
      const b = e.target.closest('.chip'); if (!b) return;
      qsa('.chip', $('dictCount')).forEach(x => x.classList.remove('active'));
      b.classList.add('active');
      state.count = parseInt(b.getAttribute('data-count'), 10);
    });
    $('dictStart').addEventListener('click', () => startDictation(state));
  }

  function startDictation(cfg) {
    const pool = poolBySource(cfg.source);
    if (!pool.length) {
      openSheet(sheetHead('🎧 Диктант') +
        '<div class="session-done"><div class="sd-emoji">📭</div><div class="sd-title">Пусто</div>' +
        '<div class="sd-text">В выбранном наборе нет слов.</div>' +
        '<div class="sheet-actions"><button class="tool-btn accent" data-act="dict-new" type="button">Настроить заново</button></div></div>');
      return;
    }
    session = {
      kind: 'dictation',
      items: shuffle(pool).slice(0, Math.min(cfg.count, pool.length)),
      hint: cfg.hint,
      source: cfg.source,
      idx: 0,
      score: 0,
      mistakes: [],
      answered: false
    };
    renderDictation();
  }

  function normalizeAnswer(s) {
    return String(s || '')
      .replace(/\s+/g, '')
      .replace(/[，。；、！？：:,.!?;'"'""''()（）\[\]【】…·\-–—]/g, '')
      .toLowerCase();
  }

  function renderDictation() {
    const s = session;
    if (!s) return;
    if (s.idx >= s.items.length) return renderDictationResult();
    const it = s.items[s.idx];
    s.answered = false;

    let hintHtml = '';
    if (s.hint === 'pinyin') hintHtml = '<div class="q-hint" style="font-size:18px;color:#7d5d3a;font-weight:700">' + esc(it.py) + '</div>';
    else if (s.hint === 'first') hintHtml = '<div class="q-hint" style="font-size:22px;color:#7d5d3a;font-weight:700">' + esc(it.word.charAt(0)) + '…</div>';

    openSheet(
      '<div class="sess-bar"><i style="width:' + Math.round(s.idx / s.items.length * 100) + '%"></i></div>' +
      '<div class="sess-meta"><span>Слово ' + (s.idx + 1) + ' из ' + s.items.length + '</span><span>Верно: ' + s.score + '</span></div>' +
      '<div class="q-card">' +
        '<button class="q-speak" style="font-size:34px;padding:16px 26px" id="dictPlay" type="button">🔊 Слушать</button>' +
        hintHtml +
        '<div class="q-hint">Напишите слово иероглифами</div>' +
      '</div>' +
      '<input class="dict-input" id="dictInput" type="text" autocomplete="off" autocorrect="off" ' +
        'autocapitalize="off" spellcheck="false" placeholder="汉字…" lang="zh-CN" inputmode="text">' +
      '<div class="fb" id="dictFb"></div>' +
      '<div style="display:flex;gap:8px;margin-top:12px">' +
        '<button class="tool-btn" id="dictSkip" type="button" style="flex:1;justify-content:center">Пропустить</button>' +
        '<button class="tool-btn accent" id="dictCheck" type="button" style="flex:2;justify-content:center">Проверить</button>' +
      '</div>'
    );

    speak(it.word);
    const input = $('dictInput');
    if (input) { setTimeout(() => input.focus(), 120); }
    $('dictPlay').addEventListener('click', () => speak(it.word));
    $('dictCheck').addEventListener('click', () => checkDictation(false));
    $('dictSkip').addEventListener('click', () => checkDictation(true));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); checkDictation(false); }
    });
  }

  function checkDictation(skip) {
    const s = session;
    if (!s || s.answered) return;
    const it = s.items[s.idx];
    const input = $('dictInput');
    const typed = input ? input.value : '';
    const ok = !skip && normalizeAnswer(typed) === normalizeAnswer(it.word);
    s.answered = true;

    if (input) {
      input.classList.add(ok ? 'ok' : 'no');
      input.disabled = true;
    }
    const fb = $('dictFb');
    if (!ok && fb) {
      const box = document.createElement('div');
      box.className = 'answer-box';
      box.style.marginTop = '12px';
      box.innerHTML = '<div class="a-word">' + esc(it.word) + '</div>' +
        '<div class="a-py">' + esc(it.py) + '</div>' +
        '<div class="a-ru">' + esc(it.ru) + '</div>';
      fb.parentNode.insertBefore(box, fb);
    }
    if (ok) {
      s.score++;
      if (fb) { fb.className = 'fb ok'; fb.textContent = '✅ Верно! ' + it.word + ' · ' + it.py; }
    } else {
      s.mistakes.push(it);
      if (fb) {
        fb.className = 'fb no';
        fb.textContent = skip ? '⏭ Пропущено' : '❌ Неверно';
      }
      if (Favorites.has(it.word)) SRS.grade(it.word, 0);
    }
    speak(it.word);

    const checkBtn = $('dictCheck');
    if (checkBtn) {
      checkBtn.textContent = s.idx + 1 >= s.items.length ? 'Итоги' : 'Дальше →';
      checkBtn.onclick = () => { s.idx++; renderDictation(); };
      checkBtn.disabled = false;
    }
    const skipBtn = $('dictSkip');
    if (skipBtn) skipBtn.style.display = 'none';
    document.addEventListener('keydown', dictEnterOnce);
    function dictEnterOnce(e) {
      if (e.key === 'Enter') {
        document.removeEventListener('keydown', dictEnterOnce);
        s.idx++; renderDictation();
      }
    }
  }

  function renderDictationResult() {
    const s = session;
    if (!s) return;
    const total = s.items.length;
    const pct = Math.round(s.score / total * 100);
    const emoji = pct >= 90 ? '🏆' : pct >= 70 ? '🎉' : pct >= 50 ? '👍' : '💪';
    openSheet(
      sheetHead('🎧 Результат диктанта') +
      '<div class="session-done">' +
        '<div class="sd-emoji">' + emoji + '</div>' +
        '<div class="sd-title">' + s.score + ' из ' + total + ' верно</div>' +
        '<div class="sd-text">' + pct + '% · набор: ' + esc(sourceLabel(s.source)) + '</div>' +
      '</div>' +
      (s.mistakes.length
        ? '<div style="font-size:12px;font-weight:800;color:#6b8299;text-transform:uppercase;margin-bottom:6px;">Слова с ошибками</div>' +
          '<div class="mistake-list">' + s.mistakes.map(it =>
            '<div class="mistake-item" data-say="' + esc(it.word) + '">' +
              '<div class="mi-char">' + esc(it.word) + '</div>' +
              '<div class="mi-info"><div class="mi-py">' + esc(it.py) + '</div><div class="mi-ru">' + esc(it.ru) + '</div></div>' +
              '<button class="fav-btn' + (Favorites.has(it.word) ? ' active' : '') + '" style="position:static" data-fav="' + esc(it.word) + '" type="button">' +
                (Favorites.has(it.word) ? '⭐' : '☆') + '</button>' +
            '</div>').join('') + '</div>'
        : '') +
      '<div class="sheet-actions">' +
        (s.mistakes.length ? '<button class="tool-btn" data-act="fav-mistakes" type="button">⭐ Ошибки в избранное</button>' : '') +
        '<button class="tool-btn accent" data-act="dict-new" type="button">🎧 Новый диктант</button>' +
      '</div>'
    );
  }

  // ============================================================
  // ИНТЕРВАЛЬНОЕ ПОВТОРЕНИЕ ИЗБРАННОГО
  // ============================================================
  function openReview() {
    const due = SRS.dueFavorites();
    if (!Favorites.count()) {
      openSheet(sheetHead('🔄 Повторение') +
        '<div class="session-done"><div class="sd-emoji">⭐</div>' +
        '<div class="sd-title">Избранное пустое</div>' +
        '<div class="sd-text">Добавьте слова звёздочкой — и они начнут повторяться по расписанию.</div>' +
        '<div class="sheet-actions"><button class="tool-btn accent" data-act="quiz-open" type="button">🧪 Потренироваться в тесте</button></div></div>');
      return;
    }
    if (!due.length) {
      const st = SRS.statistics();
      const next = Favorites.words().map(w => SRS.get(w.word).due).sort((a, b) => a - b)[0];
      openSheet(sheetHead('🔄 Повторение') +
        '<div class="session-done"><div class="sd-emoji">🎉</div>' +
        '<div class="sd-title">Всё повторено!</div>' +
        '<div class="sd-text">Слов в избранном: ' + st.total + '. Выучено: ' + st.mastered + '.<br>' +
        (next ? 'Следующее повторение: ' + new Date(next).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '') +
        '</div></div>');
      return;
    }
    session = {
      kind: 'review',
      items: due.slice(0, 40),
      idx: 0,
      revealed: false,
      grades: [0, 0, 0, 0],
      startedAt: Date.now()
    };
    renderReviewCard();
  }

  function renderReviewCard() {
    const s = session;
    if (!s) return;
    if (s.idx >= s.items.length) return renderReviewSummary();
    const it = s.items[s.idx];
    const ex = splitExample(it.ex);
    const pv = SRS.preview(it.word);

    openSheet(
      '<div class="sess-bar"><i style="width:' + Math.round(s.idx / s.items.length * 100) + '%"></i></div>' +
      '<div class="sess-meta"><span>Повторение ' + (s.idx + 1) + ' из ' + s.items.length + '</span><span>' + esc(it.py || '') + '</span></div>' +
      '<div class="srs-card">' +
        '<div class="s-word">' + esc(it.word) + '</div>' +
        (s.revealed
          ? '<div class="s-py">' + esc(it.py) + '</div>' +
            '<div class="s-ru">' + esc(it.ru) + '</div>' +
            (ex.zh ? '<div class="s-ex">' + esc(ex.zh) + '<br><i>' + esc(ex.ru) + '</i></div>' : '')
          : '<div class="hidden-ans">Вспомните перевод и произношение</div>') +
        '<button class="q-speak" data-say="' + esc(it.word) + '" type="button" style="font-size:18px;margin-top:12px">🔊 Озвучить</button>' +
      '</div>' +
      (s.revealed
        ? '<div class="grade-row">' +
            '<button class="grade g0" data-grade="0" type="button">Не помню<small>' + pv[0] + '</small></button>' +
            '<button class="grade g1" data-grade="1" type="button">Трудно<small>' + pv[1] + '</small></button>' +
            '<button class="grade g2" data-grade="2" type="button">Хорошо<small>' + pv[2] + '</small></button>' +
            '<button class="grade g3" data-grade="3" type="button">Легко<small>' + pv[3] + '</small></button>' +
          '</div>'
        : '<button class="show-btn" id="srsShow" type="button">Показать ответ</button>')
    );

    if (!s.revealed) {
      $('srsShow').addEventListener('click', () => { s.revealed = true; renderReviewCard(); });
    } else {
      qsa('.grade').forEach(btn => {
        btn.addEventListener('click', () => {
          const q = parseInt(btn.getAttribute('data-grade'), 10);
          SRS.grade(it.word, q);
          s.grades[q]++;
          s.idx++;
          s.revealed = false;
          renderReviewCard();
        });
      });
    }
  }

  function renderReviewSummary() {
    const s = session;
    if (!s) return;
    const total = s.items.length;
    const known = s.grades[1] + s.grades[2] + s.grades[3];
    const pct = Math.round(known / total * 100);
    openSheet(
      sheetHead('🔄 Повторение завершено') +
      '<div class="session-done">' +
        '<div class="sd-emoji">' + (pct >= 80 ? '🎉' : '💪') + '</div>' +
        '<div class="sd-title">Повторено ' + total + ' ' + plural(total, 'слово', 'слова', 'слов') + '</div>' +
        '<div class="sd-text">' +
          'Вспомнили: ' + known + ' · Не помню: ' + s.grades[0] + ' · Трудно: ' + s.grades[1] + '<br>' +
          'Хорошо: ' + s.grades[2] + ' · Легко: ' + s.grades[3] +
        '</div>' +
      '</div>' +
      '<div class="sheet-actions">' +
        '<button class="tool-btn accent" data-act="review-more" type="button">🔄 Повторить ещё</button>' +
        '<button class="tool-btn" data-act="close" type="button">Закрыть</button>' +
      '</div>'
    );
  }

  // ============================================================
  // ДЕЙСТВИЯ В ОВЕРЛЕЕ (делегирование)
  // ============================================================
  if (sheet) {
    sheet.addEventListener('click', (e) => {
      const mi = e.target.closest('.mistake-item');
      if (mi && !e.target.closest('[data-fav]')) { speak(mi.getAttribute('data-say')); return; }
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const act = btn.getAttribute('data-act');

      if (act === 'quiz-again') openQuizSetup({ source: session ? session.source : 'all' });
      else if (act === 'quiz-new') openQuizSetup({ source: session ? session.source : 'all' });
      else if (act === 'dict-new') openDictationSetup({ source: session ? session.source : 'all' });
      else if (act === 'fav-mistakes') {
        if (session && session.mistakes) {
          session.mistakes.forEach(it => Favorites.add(it.word));
          refreshFavMarks();
          btn.textContent = '⭐ Добавлено';
          btn.disabled = true;
        }
      } else if (act === 'quiz-mistakes') {
        if (session && session.mistakes.length >= 4) {
          session = {
            kind: 'quiz',
            items: shuffle(session.mistakes.slice()),
            pool: session.pool,
            type: 'mix',
            source: session.source,
            idx: 0, score: 0, mistakes: [], answered: false
          };
          renderQuizQuestion();
        } else if (session && session.mistakes.length) {
          btn.textContent = 'Нужно минимум 4 слова';
        }
      } else if (act === 'review-more') {
        openReview();
      } else if (act === 'quiz-open') {
        openQuizSetup({ source: 'favorites' });
      } else if (act === 'close') {
        closeSheet();
      }
      updateBadges();
    });
  }

  // ============================================================
  // КЛИКИ ПО КАРТОЧКАМ: избранное и раскрытие в режимах
  // ============================================================
  document.addEventListener('click', (e) => {
    const favBtn = e.target.closest('[data-fav]');
    if (favBtn) {
      e.preventDefault();
      e.stopPropagation();
      const w = favBtn.getAttribute('data-fav');
      const nowFav = Favorites.toggle(w);
      // звёздочку обновляем во всех карточках этого слова
      qsa('[data-fav="' + (window.CSS && CSS.escape ? CSS.escape(w) : w) + '"]').forEach(b => {
        b.textContent = nowFav ? '⭐' : '☆';
        b.classList.toggle('active', nowFav);
        const card = b.closest('.card');
        if (card) card.classList.toggle('favorite', nowFav);
      });
      if (view === 'favorites') renderFavorites();
      updateBadges();
      return;
    }

    // в режимах «размытие» / «вспомнить» тап по карточке раскрывает её
    if (studyMode) {
      const card = e.target.closest('.card');
      if (card && !e.target.closest('button, a')) {
        card.classList.toggle('revealed');
      }
    }
  }, true);

  // ============================================================
  // ТУЛБАР
  // ============================================================
  function initToolbar() {
    const switchEl = $('viewSwitch');
    if (switchEl) {
      switchEl.addEventListener('click', (e) => {
        const b = e.target.closest('.view-btn');
        if (!b) return;
        setView(b.getAttribute('data-view'));
      });
    }

    const reviewBtn = $('reviewBtn');
    if (reviewBtn) reviewBtn.addEventListener('click', openReview);

    const quizBtn = $('quizBtn');
    if (quizBtn) quizBtn.addEventListener('click', () => openQuizSetup({ source: view === 'favorites' ? 'favorites' : 'hsk1' }));

    const dictationBtn = $('dictationBtn');
    if (dictationBtn) dictationBtn.addEventListener('click', () => openDictationSetup({ source: view === 'favorites' ? 'favorites' : 'hsk1' }));

    const modeBtn = $('modeBtn');
    if (modeBtn) modeBtn.addEventListener('click', cycleMode);
  }

  // кнопки внутри категорий
  document.addEventListener('click', (e) => {
    const lvlBtn = e.target.closest('[data-cat-level]');
    if (lvlBtn) {
      catLevel = parseInt(lvlBtn.getAttribute('data-cat-level'), 10) || 0;
      localStorage.setItem(CATLEVEL_KEY, String(catLevel));
      renderCategories();
      refreshFavMarks();
      return;
    }
    const head = e.target.closest('.cat-head');
    if (head) {
      const section = head.closest('.cat-section');
      if (section) { toggleSection(section); return; }
    }
    const q = e.target.closest('[data-cat-quiz]');
    if (q) { openQuizSetup({ source: 'cat:' + q.getAttribute('data-cat-quiz') }); return; }
    const d = e.target.closest('[data-cat-dict]');
    if (d) { openDictationSetup({ source: 'cat:' + d.getAttribute('data-cat-dict') }); return; }
    const f = e.target.closest('[data-cat-fav]');
    if (f) {
      const catId = f.getAttribute('data-cat-fav');
      const words = categoryWords(catId);
      const allIn = words.every(w => Favorites.has(w.word));
      words.forEach(w => allIn ? Favorites.remove(w.word) : Favorites.add(w.word));
      refreshFavMarks();
      f.textContent = allIn ? '⭐ В избранное всё' : '✅ Убрать из избранного';
      updateBadges();
      return;
    }
    // кнопки в виде «Избранное»
    const act = e.target.closest('[data-act]');
    if (act && !act.closest('#studySheet')) {
      const a = act.getAttribute('data-act');
      if (a === 'review') openReview();
      else if (a === 'quiz-fav') openQuizSetup({ source: 'favorites' });
      else if (a === 'dict-fav') openDictationSetup({ source: 'favorites' });
      else if (a === 'fav-clear') {
        if (confirm('Убрать все слова из избранного?')) {
          Favorites.data = {};
          Favorites.save();
          SRS.data = {};
          SRS.save();
          renderFavorites();
          updateBadges();
        }
      }
    }
  });

  // таб «уровни» выключает динамические виды
  document.addEventListener('click', (e) => {
    const tab = e.target.closest('.tab-btn');
    if (tab) {
      currentLevel = tab.getAttribute('data-tab') || currentLevel;
      if (view !== 'levels') {
        view = 'levels';
        localStorage.setItem(VIEW_KEY, view);
        qsa('.view-btn').forEach(b => b.classList.toggle('active', b.getAttribute('data-view') === 'levels'));
        const dyn = $('dynView');
        if (dyn) dyn.classList.remove('active');
      }
    }
  });

  // ============================================================
  // СТАРТ
  // ============================================================
  function init() {
    initToolbar();
    applyStudyMode();
    updateBadges();

    qsa('.view-btn').forEach(b => b.classList.toggle('active', b.getAttribute('data-view') === view));
    if (view !== 'levels') applyView();

    document.addEventListener('dict:rendered', () => {
      refreshFavMarks();
    });
    refreshFavMarks();

    setInterval(updateBadges, 60000);

    // пересчёт при возврате к вкладке
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) updateBadges();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // наружу — на случай отладки
  window.DICT_STUDY = {
    favorites: Favorites,
    srs: SRS,
    words: WORDS,
    categories: CATS,
    setView: setView,
    openQuizSetup: openQuizSetup,
    openDictationSetup: openDictationSetup,
    openReview: openReview
  };
})();
