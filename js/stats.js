/* 赛博错题本 · stats.js —— 统计口径（学科 / 掌握度 / 已写错因 / 知识点 Top10）+ 无依赖横向条形 SVG */
(function (global) {
  'use strict';
  var QB = global.QB = global.QB || {};
  var MASTERY_LABELS = ['未标记', '没懂', '模糊', '已掌握'];

  /**
   * @param cards   题目数组
   * @param annOf   (id) => { mastery:0..3, star:bool }
   * @param hasNote (id) => bool   是否已写错因（批注里的错因字段非空）
   */
  function compute(cards, annOf, hasNote) {
    var list = cards || [];
    var bySubject = { '数学': 0, '物理': 0, '化学': 0 };
    var mastery = [0, 0, 0, 0];
    var kpCount = Object.create(null);
    var withNote = 0;
    var total = list.length;
    list.forEach(function (c) {
      if (Object.prototype.hasOwnProperty.call(bySubject, c.subject)) bySubject[c.subject]++;
      else bySubject[c.subject] = (bySubject[c.subject] || 0) + 1;
      var a = annOf ? (annOf(c.id) || {}) : {};
      var m = a.mastery;
      var mi = (m === 1 || m === 2 || m === 3) ? m : 0;
      mastery[mi]++;
      (c.kp || []).forEach(function (k) { kpCount[k] = (kpCount[k] || 0) + 1; });
      if (hasNote && hasNote(c.id)) withNote++;
    });
    var kpTop = Object.keys(kpCount).map(function (k) { return { kp: k, count: kpCount[k] }; }).sort(function (x, y) {
      if (y.count !== x.count) return y.count - x.count;
      return x.kp < y.kp ? -1 : (x.kp > y.kp ? 1 : 0);
    }).slice(0, 10);
    return { total: total, bySubject: bySubject, mastery: mastery, withNote: withNote, kpTop: kpTop, kpDistinct: Object.keys(kpCount).length };
  }

  /**
   * 横向条形 SVG。rows: [{key,label,value}]
   * opts: { chart:'subject'|'mastery'|'kp' }
   */
  function barsSvg(rows, opts) {
    opts = opts || {};
    var W = 340, rowH = 30, top = 6, labelW = 84, barX = 88, barMaxW = 190, valX = 328;
    var data = rows || [];
    var H = top * 2 + Math.max(1, data.length) * rowH;
    var max = 1;
    data.forEach(function (r) { if (r.value > max) max = r.value; });
    var parts = [];
    parts.push('<svg class="qb-svg" data-chart="' + (opts.chart || 'chart') + '" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="' + (opts.chart || 'chart') + ' 条形图">');
    data.forEach(function (r, i) {
      var y = top + i * rowH;
      var w = r.value > 0 ? Math.max(2, Math.round(r.value / max * barMaxW * 10) / 10) : 0;
      var label = String(r.label == null ? '' : r.label);
      if (label.length > 7) label = label.slice(0, 7) + '…';
      parts.push('<text class="qb-svg-label" x="0" y="' + (y + 18) + '">' + esc(label) + '</text>');
      parts.push('<rect class="qb-svg-bar" data-key="' + esc(r.key) + '" data-value="' + r.value + '" x="' + barX + '" y="' + (y + 5) + '" width="' + w + '" height="16" rx="3"></rect>');
      parts.push('<text class="qb-svg-val" data-key="' + esc(r.key) + '" x="' + valX + '" y="' + (y + 18) + '" text-anchor="end">' + r.value + '</text>');
    });
    parts.push('</svg>');
    return parts.join('');
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : '&quot;';
    });
  }

  QB.stats = { MASTERY_LABELS: MASTERY_LABELS, compute: compute, barsSvg: barsSvg };
})(typeof window !== 'undefined' ? window : globalThis);
