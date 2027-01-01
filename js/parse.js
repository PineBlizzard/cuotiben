/* 赛博错题本 · parse.js —— 题卡 md 解析 + 摘要纯文本工具（经典脚本，file:// 可开；无模块/无依赖） */
(function (global) {
  'use strict';
  var QB = global.QB = global.QB || {};
  var SUBJECTS = ['数学', '物理', '化学'];
  var FRONT_KEYS = ['id', 'subject', 'src_doc', 'src_page', 'src_no', 'type', 'kt', 'kp'];
  var ID_RE = /^(数学|物理|化学)-(\d{3})$/;
  var SEC_TITLES = ['题目', '答案', '解析'];

  function splitList(v) {
    var s = String(v == null ? '' : v).trim();
    if (!s) return [];
    return s.split(/[,，]/).map(function (x) { return x.trim(); }).filter(function (x) { return !!x; });
  }

  function trimBlankLines(s) {
    return String(s == null ? '' : s).replace(/^\n+/, '').replace(/\s+$/, '');
  }

  /** 解析一篇题卡 md → { ok, errors:[], card:{...} }。格式不符时 ok=false，但仍尽量返回已解析字段。 */
  function parseCard(text, fileName) {
    var errors = [];
    var raw = String(text == null ? '' : text);
    if (raw.charCodeAt(0) === 0xFEFF) raw = raw.slice(1);
    raw = raw.replace(/\r\n?/g, '\n');
    var lines = raw.split('\n');
    var fm = {};
    var bodyStart = 0;
    if (lines[0] !== '---') {
      errors.push('frontmatter 缺失（首行不是 ---）');
    } else {
      var end = -1;
      for (var i = 1; i < lines.length; i++) { if (lines[i] === '---') { end = i; break; } }
      if (end < 0) {
        errors.push('frontmatter 没有闭合 ---');
      } else {
        for (var k = 1; k < end; k++) {
          var ln = lines[k];
          if (!ln || ln.charAt(0) === ' ' || ln.indexOf(':') < 0) continue;
          var p = ln.indexOf(':');
          var key = ln.slice(0, p);
          var val = ln.slice(p + 1);
          if (val.charAt(0) === ' ') val = val.slice(1);
          fm[key] = val.replace(/\s+$/, '');
        }
        bodyStart = end + 1;
      }
    }
    // 跳过 frontmatter 后的空行，找 H1
    var idx = bodyStart;
    while (idx < lines.length && lines[idx].trim() === '') idx++;
    var h1 = null;
    if (idx < lines.length && /^#\s+/.test(lines[idx])) {
      h1 = lines[idx].replace(/^#\s+/, '').trim();
      idx++;
    }
    // 切三段
    var sec = { '题目': [], '答案': [], '解析': [] };
    var cur = null;
    var order = [];
    for (; idx < lines.length; idx++) {
      var m = lines[idx].match(/^##\s+(.+?)\s*$/);
      if (m) {
        cur = m[1];
        order.push(cur);
        if (!sec[cur]) sec[cur] = [];
        continue;
      }
      if (cur) sec[cur].push(lines[idx]);
    }
    var id = fm.id || '';
    if (!id) errors.push('frontmatter 缺 id');
    if (h1 === null) errors.push('缺 H1（# <id>）');
    else if (h1 !== id) errors.push('H1 != id（' + h1 + '）');
    if (order.join('|') !== SEC_TITLES.join('|')) errors.push('二级标题不是 题目/答案/解析（实际 ' + order.join('/') + '）');
    SEC_TITLES.forEach(function (t) {
      if (!sec[t] || trimBlankLines(sec[t].join('\n')) === '') errors.push('## ' + t + ' 段为空');
    });
    var question = trimBlankLines((sec['题目'] || []).join('\n'));
    var answer = trimBlankLines((sec['答案'] || []).join('\n'));
    var analysis = trimBlankLines((sec['解析'] || []).join('\n'));
    var all = [question, answer, analysis].join('\n');
    var images = [];
    var re = /!\[([^\]]*)\]\(([^)\s]+)\)/g, mm;
    while ((mm = re.exec(all))) images.push(mm[2]);
    var page = parseInt(fm.src_page, 10);
    var card = {
      id: id,
      subject: fm.subject || '',
      src_doc: fm.src_doc || '',
      src_page: isNaN(page) ? 0 : page,
      src_no: fm.src_no || '',
      type: fm.type || '',
      kt: splitList(fm.kt),
      kp: splitList(fm.kp),
      question: question,
      answer: answer,
      analysis: analysis,
      images: images,
      fileName: fileName || (id ? id + '.md' : '')
    };
    return { ok: errors.length === 0, errors: errors, card: card };
  }

  function idSortKey(id) {
    var m = String(id || '').match(ID_RE);
    if (m) {
      var si = SUBJECTS.indexOf(m[1]);
      return [si < 0 ? 9 : si, parseInt(m[2], 10), String(id)];
    }
    return [9, 9999, String(id || '')];
  }
  function compareIds(a, b) {
    var ka = idSortKey(a), kb = idSortKey(b);
    if (ka[0] !== kb[0]) return ka[0] - kb[0];
    if (ka[1] !== kb[1]) return ka[1] - kb[1];
    return ka[2] < kb[2] ? -1 : (ka[2] > kb[2] ? 1 : 0);
  }

  /** LaTeX 片段 → 可读纯文本（只用于列表卡片摘要，不进任何真源）。 */
  function latexToPlain(t) {
    var s = String(t == null ? '' : t);
    s = s.replace(/\\(?:mathrm|text|mathbf|mathit|operatorname|boldsymbol|mbox)\s*\{([^{}]*)\}/g, '$1');
    for (var i = 0; i < 3; i++) {
      s = s.replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '$1/$2');
      s = s.replace(/\\dfrac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '$1/$2');
      s = s.replace(/\\sqrt\s*\{([^{}]*)\}/g, '√($1)');
    }
    s = s.replace(/\\xlongequal(?:\s*\{[^{}]*\})?/g, '=');
    s = s.replace(/\\left|\\right/g, '');
    var map = {
      Delta: 'Δ', theta: 'θ', mu: 'μ', pi: 'π', alpha: 'α', beta: 'β', gamma: 'γ', lambda: 'λ', omega: 'ω', rho: 'ρ', phi: 'φ', varphi: 'φ',
      uparrow: '↑', downarrow: '↓', rightarrow: '→', Rightarrow: '⇒', leftarrow: '←', Leftrightarrow: '⇔',
      times: '×', cdot: '·', div: '÷', pm: '±', le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠',
      in: '∈', notin: '∉', subseteq: '⊆', subset: '⊂', cup: '∪', cap: '∩', infty: '∞', sim: '~', approx: '≈',
      quad: ' ', qquad: ' ', ',': ' ', ';': ' ', ':': ' ', '!': ''
    };
    s = s.replace(/\\([A-Za-z]+|[,;:!])/g, function (m, name) {
      return Object.prototype.hasOwnProperty.call(map, name) ? map[name] : '';
    });
    s = s.replace(/[{}$\\^_]/g, '');
    s = s.replace(/~/g, ' ');
    return s;
  }

  /** 任意 md 片段 → 一行纯文本（去图片/markdown/公式符号）。 */
  function plainText(md) {
    var s = String(md == null ? '' : md);
    s = s.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ');
    s = s.replace(/\$([^$\n]+)\$/g, function (m, tex) { return ' ' + latexToPlain(tex) + ' '; });
    s = s.replace(/\*\*/g, '');
    s = s.replace(/〔待核[^〕]*〕/g, '');
    s = s.replace(/[ \t\u00a0]+/g, ' ');
    return s.replace(/\s*\n\s*/g, ' ').replace(/ {2,}/g, ' ').trim();
  }

  /** 题干 → 列表摘要（≤ maxLen 字纯文本，去选项行）。 */
  function summary(questionMd, maxLen) {
    var limit = maxLen || 80;
    var lines = String(questionMd == null ? '' : questionMd).replace(/\r\n?/g, '\n').split('\n');
    var kept = [];
    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i].trim();
      if (/^[A-D][.．、]\s*/.test(ln)) break;         // 到选项行即止
      if (/^[(（]\s*\d+\s*[)）]/.test(ln)) break;      // 到小问即止
      if (ln) kept.push(ln);
    }
    var plain = plainText(kept.join(' '));
    // 阶段三 P6/收口：题干首行即小问/选项（如 数学-013）时 kept 为空 → 回退取题干第一条非空原始行
    if (!plain) {
      for (var j = 0; j < lines.length; j++) {
        var firstLn = lines[j].trim();
        if (firstLn) { plain = plainText(firstLn); break; }
      }
    }
    if (plain.length > limit) plain = plain.slice(0, limit) + '…';
    return plain;
  }

  QB.parse = {
    SUBJECTS: SUBJECTS,
    FRONT_KEYS: FRONT_KEYS,
    SEC_TITLES: SEC_TITLES,
    splitList: splitList,
    parseCard: parseCard,
    idSortKey: idSortKey,
    compareIds: compareIds,
    latexToPlain: latexToPlain,
    plainText: plainText,
    summary: summary
  };
})(typeof window !== 'undefined' ? window : globalThis);
