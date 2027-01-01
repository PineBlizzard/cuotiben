/* 赛博错题本 · render.js —— 轻量 md 渲染：段落 / 换行 / 粗体 / $…$ KaTeX / 图片 / 〔待核〕高亮 */
(function (global) {
  'use strict';
  var QB = global.QB = global.QB || {};

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : '&quot;';
    });
  }

  /** 未转义的 $ 个数是否为偶数（奇数时整段回退纯文本，避免公式残缺）。 */
  function balanced(s) {
    var n = 0;
    var str = String(s == null ? '' : s);
    for (var i = 0; i < str.length; i++) {
      if (str.charAt(i) === '$' && (i === 0 || str.charAt(i - 1) !== '\\')) n++;
    }
    return n % 2 === 0;
  }

  function katexHtml(tex) {
    if (global.katex && typeof global.katex.renderToString === 'function') {
      try {
        return global.katex.renderToString(tex, { displayMode: false, throwOnError: false, strict: 'ignore', trust: false });
      } catch (e) {
        return '<span class="qb-katex-err">' + esc(tex) + '</span>';
      }
    }
    return '<span class="qb-katex-raw">' + esc(tex) + '</span>';
  }

  /** 普通文本片段：转义 → **粗体** → 〔待核…〕高亮 */
  function textPart(s) {
    if (!s) return '';
    var h = esc(s);
    h = h.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    h = h.replace(/〔待核[^〕\n]*〕/g, function (m) { return '<span class="qb-daihe">' + m + '</span>'; });
    return h;
  }

  /** 行内渲染：按未转义 $ 切分，$…$ 走 KaTeX，其余走 textPart。 */
  function inline(raw) {
    var str = String(raw == null ? '' : raw);
    var out = '', buf = '', i = 0;
    while (i < str.length) {
      var ch = str.charAt(i);
      if (ch === '$' && (i === 0 || str.charAt(i - 1) !== '\\')) {
        var j = i + 1, found = -1;
        while (j < str.length) {
          if (str.charAt(j) === '$' && str.charAt(j - 1) !== '\\') { found = j; break; }
          j++;
        }
        if (found < 0) { buf += ch; i++; continue; }
        out += textPart(buf); buf = '';
        out += katexHtml(str.slice(i + 1, found));
        i = found + 1;
        continue;
      }
      buf += ch; i++;
    }
    out += textPart(buf);
    return out;
  }

  /**
   * 渲染一段 md：
   *  - 单独成行的 ![alt](rel) → <figure> 图片块（src 由 opts.imgSrc(rel) 映射；返回空串则直接渲染"缺图占位"）
   *  - 空行分段，段内单换行 → <br>
   *  - 不解析标题/列表（题卡正文没有这两种结构）；$ 个数为奇数时整段回退纯文本
   */
  function markdown(md, opts) {
    opts = opts || {};
    var text = String(md == null ? '' : md).replace(/\r\n?/g, '\n');
    if (!balanced(text)) {
      return '<p class="qb-plain-fallback">' + text.split('\n').map(esc).join('<br>') + '</p>';
    }
    var lines = text.split('\n');
    var html = [];
    var para = [];
    function flushPara() {
      if (para.length) {
        html.push('<p>' + para.map(inline).join('<br>') + '</p>');
        para = [];
      }
    }
    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i];
      var m = ln.match(/^\s*!\[([^\]]*)\]\(([^)\s]+)\)\s*$/);
      if (m) {
        flushPara();
        var rel = m[2];
        var alt = m[1] || '';
        var src = opts.imgSrc ? opts.imgSrc(rel) : rel;
        if (src) {
          html.push('<figure class="qb-fig"><img class="qb-img" src="' + esc(src) + '" alt="' + esc(alt) +
            '" loading="lazy" data-rel="' + esc(rel) + '"><figcaption class="qb-img-missing" hidden>图片未能加载：' + esc(rel) + '</figcaption></figure>');
        } else {
          html.push('<figure class="qb-fig qb-fig-missing"><figcaption class="qb-img-missing">图片未能加载：' + esc(rel) + '</figcaption></figure>');
        }
        continue;
      }
      if (ln.trim() === '') { flushPara(); continue; }
      para.push(ln);
    }
    flushPara();
    return html.join('\n');
  }

  QB.render = { esc: esc, balanced: balanced, katexHtml: katexHtml, inline: inline, markdown: markdown };
})(typeof window !== 'undefined' ? window : globalThis);
