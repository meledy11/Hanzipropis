/* progress.js — общий прогресс между страницами
   ------------------------------------------------------------
   • знает, какие иероглифы уже написаны в прописях;
   • умеет «зачесть» слово в повтор словаря (SRS), когда его полностью
     написали в тренажёре;
   • используется словарём, тренажёром и страницей бэкапа.
   ------------------------------------------------------------ */
(function () {
  'use strict';

  var TRAINER_KEY = 'hanzi_trainer_progress_v1';
  var SRS_KEY = 'hanzi_dict_srs_v1';
  var FAV_KEY = 'hanzi_dict_favs_v1';
  var MIN = 60 * 1000, DAY = 24 * 60 * MIN;

  function readJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }
  function writeJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
  }

  function hanOnly(word) {
    return String(word || '').split('').filter(function (c) { return /\p{Script=Han}/u.test(c); });
  }

  // ---------- прогресс прописей ----------
  function trainerData() { return readJSON(TRAINER_KEY, {}) || {}; }

  function writtenChars() {
    var d = trainerData(), set = new Set();
    Object.keys(d).forEach(function (ch) {
      if (d[ch] && d[ch].mastered) set.add(ch);
    });
    return set;
  }

  function writtenWord(word) {
    var chars = hanOnly(word);
    if (!chars.length) return false;
    var set = writtenChars();
    return chars.every(function (c) { return set.has(c); });
  }

  function trainerStats() {
    var d = trainerData(), chars = Object.keys(d);
    var mastered = chars.filter(function (c) { return d[c] && d[c].mastered; }).length;
    return { chars: chars.length, mastered: mastered };
  }

  // ---------- SRS словаря (та же математика, что в dictionary-study.js) ----------
  function srsEmpty() { return { i: 0, e: 2.5, due: 0, reps: 0, lapses: 0, last: 0 }; }

  function gradeSrs(word, q) {
    if (!word) return null;
    var data = readJSON(SRS_KEY, {}) || {};
    var s = Object.assign(srsEmpty(), data[word] || {});
    if (q === 0) {
      s.reps = 0; s.lapses += 1;
      s.e = Math.max(1.3, s.e - 0.2);
      s.i = 0;
      s.due = Date.now() + 10 * MIN;
    } else {
      s.reps += 1;
      if (q === 1) s.e = Math.max(1.3, s.e - 0.15);
      if (q === 3) s.e = Math.min(3.2, s.e + 0.15);
      var days;
      if (s.reps === 1) days = q === 3 ? 3 : (q === 1 ? 1 : 2);
      else if (s.reps === 2) days = q === 3 ? 8 : (q === 1 ? 2 : 5);
      else days = Math.round(Math.max(1, (s.i || 1) * s.e * (q === 1 ? 0.6 : q === 3 ? 1.35 : 1)));
      s.i = Math.min(days, 365);
      s.due = Date.now() + s.i * DAY;
    }
    s.last = Date.now();
    s.src = 'trainer';
    data[word] = s;
    writeJSON(SRS_KEY, data);
    return s;
  }

  function srsStats() {
    var data = readJSON(SRS_KEY, {}) || {};
    var words = Object.keys(data);
    var now = Date.now();
    var due = words.filter(function (w) { return (data[w].due || 0) <= now; }).length;
    var learned = words.filter(function (w) { return (data[w].reps || 0) >= 2; }).length;
    return { words: words.length, due: due, learned: learned };
  }

  function favStats() {
    var list = readJSON(FAV_KEY, []) || [];
    return { words: Array.isArray(list) ? list.length : 0 };
  }

  // Зачесть слово в повтор словаря: вызывается из прописи, когда слово
  // целиком написано без ошибок (q = 3) или с ошибками (q = 1).
  function creditWord(word, quality) {
    var chars = hanOnly(word);
    if (!chars.length) return null;
    var q = typeof quality === 'number' ? quality : 2;
    return gradeSrs(word, Math.max(0, Math.min(3, q)));
  }

  window.HANZI_PROGRESS = {
    writtenChars: writtenChars,
    writtenWord: writtenWord,
    trainerStats: trainerStats,
    creditWord: creditWord,
    srsStats: srsStats,
    favStats: favStats,
    hanOnly: hanOnly
  };
})();
