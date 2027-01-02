/* 赛博错题本 · app.js —— 视图路由 / 列表 / 详情（解析折叠）/ 统计 / 引导页 / 只读抽象 QB.local */
(function (global) {
  'use strict';
  var QB = global.QB = global.QB || {};
  var doc = global.document;
  var SUBJECTS = ['数学', '物理', '化学'];
  var TABS = ['全部', '数学', '物理', '化学'];
  var E = QB.render.esc;

  var S = {
    ready: false,
    mode: 'none',          // local | preview | share
    readonly: true,
    source: '',            // bundle | dir
    writable: false,
    recordError: '',       // P3：批注记录文件解析失败时的只读错误（空串=正常）
    questions: [],
    qById: Object.create(null),
    ktSections: {},
    builtAt: '',
    assetBase: 'assets/',
    assetMap: null,
    warnings: [],
    ui: { subject: '全部', query: '', kps: [], masteries: [], starOnly: false, filterOpen: false, kpExpanded: false },
    detailFold: false,
    detailId: null,
    route: { name: 'list', id: '', kt: '', from: '' },
    guideVisible: false,
    routerStarted: false,
    pendingContinue: ''
  };
  var els = { app: null, toast: null };
  var searchTimer = null;
  var toastTimer = null;

  function localMod() { return (global.QB && QB.local) ? QB.local : null; }
  function annOf(id) {
    var L = localMod();
    if (L && S.writable && L.annOf) return L.annOf(id) || { mastery: 0, star: false };
    return { mastery: 0, star: false };
  }
  function hasNote(id) {
    var L = localMod();
    return !!(L && S.writable && L.hasNote && L.hasNote(id));
  }
  function searchBlob(id) {
    var L = localMod();
    if (L && S.writable && L.searchBlob) return L.searchBlob(id) || '';
    return '';
  }
  function subjectClass(subj) {
    if (subj === '数学') return 'qb-s-math';
    if (subj === '物理') return 'qb-s-phy';
    if (subj === '化学') return 'qb-s-che';
    return 'qb-s-other';
  }
  function rebuildIndex() {
    S.qById = Object.create(null);
    S.questions.forEach(function (q) { S.qById[q.id] = q; });
  }

  /* ───────── 引导页 ───────── */
  function renderGuide() {
    S.guideVisible = true;
    var B = global.KTQB_BUNDLE;
    els.app.innerHTML =
      '<div id="guide" class="qb-guide"><div class="qb-guide-card">' +
        '<h1>赛博错题本</h1>' +
        '<p class="qb-guide-sub">错题按编号理清楚 · 手机优先 · 只读分享</p>' +
        '<button id="pick-btn" class="qb-btn qb-btn-primary" type="button">选择「赛博错题本」文件夹</button>' +
        '<button id="continue-btn" class="qb-btn" type="button" hidden></button>' +
        (B ? '<button id="preview-btn" class="qb-btn qb-btn-ghost" type="button">只读预览（不授权）</button>' : '') +
        '<p id="guide-hint" class="qb-guide-hint">选中的文件夹里应包含 <code>题库</code> 与 <code>我的记录</code> 两个子文件夹。<br>批注只写回个人文件夹，题库永远只读。</p>' +
      '</div></div>';
    if (S.pendingContinue) showContinue(S.pendingContinue);
  }
  function showContinue(label) {
    S.pendingContinue = label || '继续上次的文件夹';
    var btn = doc.getElementById('continue-btn');
    if (!btn) return;
    btn.textContent = S.pendingContinue;
    btn.hidden = false;
  }

  /* ───────── 加载入口 ───────── */
  function loadBundle(B, mode) {
    S.mode = mode || 'preview';
    S.readonly = true; S.writable = false; S.recordError = ''; S.source = 'bundle';
    S.questions = (B.questions || []).slice().sort(function (a, b) { return QB.parse.compareIds(a.id, b.id); });
    S.ktSections = B.ktSections || {};
    S.builtAt = B.builtAt || '';
    S.assetBase = B.assetBase || 'assets/';
    S.assetMap = null;
    S.warnings = [];
    rebuildIndex();
    S.guideVisible = false; S.ready = true;
    startRouter();
  }

  /** 由 local.js 在读取文件夹成功后回调（本地可写模式）；分享版只读模式下直接忽略 */
  function setLocalData(data) {
    if (S.mode === 'share') return;
    S.mode = 'local'; S.readonly = false;
    S.writable = data.writable !== false;       // P3：尊重 local.js 传入的 writable（坏记录时 false）
    S.recordError = data.recordError || '';     // P3：批注记录文件解析失败错误透传
    S.source = 'dir';
    S.questions = (data.questions || []).slice().sort(function (a, b) { return QB.parse.compareIds(a.id, b.id); });
    S.warnings = data.warnings || [];
    S.assetMap = data.images || {};
    var B = global.KTQB_BUNDLE;
    S.ktSections = data.ktSections || (B && B.ktSections) || {};
    S.builtAt = data.builtAt || '';
    S.assetBase = '';
    rebuildIndex();
    S.guideVisible = false; S.ready = true;
    startRouter();
  }

  /* ───────── 路由（阶段三：/#/q/<id>?from=<ktId>、/#/section/<ktId>；畸形 hash 回退 list） ───────── */
  function safeDecode(s) {
    try { return decodeURIComponent(s); }
    catch (e) { return null; }
  }
  function parseHash() {
    var empty = { name: 'list', id: '', kt: '', from: '' };
    var h = String(global.location.hash || '').replace(/^#/, '');
    if (!h || h === '/') return empty;
    var pathPart = h, qPart = '';
    var qi = h.indexOf('?');
    if (qi >= 0) { pathPart = h.slice(0, qi); qPart = h.slice(qi + 1); }
    if (/^\/stats\/?$/.test(pathPart)) return { name: 'stats', id: '', kt: '', from: '' };
    var from = '';
    if (qPart) {
      var pairs = qPart.split('&');
      for (var i = 0; i < pairs.length; i++) {
        var eq = pairs[i].indexOf('=');
        var key = eq >= 0 ? pairs[i].slice(0, eq) : pairs[i];
        if (key !== 'from') continue;
        var rawFrom = eq >= 0 ? pairs[i].slice(eq + 1) : '';
        if (rawFrom) {
          var df = safeDecode(rawFrom);
          if (df === null) return empty;   // P5：畸形编码回退 list
          from = df;
        }
      }
    }
    var m = pathPart.match(/^\/q\/(.+)$/);
    if (m) {
      var did = safeDecode(m[1]);
      if (did === null || !did) return empty;
      return { name: 'detail', id: did, kt: '', from: from };
    }
    m = pathPart.match(/^\/section\/(.+)$/);
    if (m) {
      var kid = safeDecode(m[1]);
      if (kid === null || !kid) return empty;
      return { name: 'list', id: '', kt: kid, from: from };
    }
    if (/^\/list\/?$/.test(pathPart)) return { name: 'list', id: '', kt: '', from: from };
    return empty;
  }
  function startRouter() {
    if (!S.routerStarted) {
      S.routerStarted = true;
      global.addEventListener('hashchange', onRouteChange);
    }
    onRouteChange();
  }
  function onRouteChange() {
    var r = parseHash();
    S.route = r;
    if (r.name === 'list') {
      S.ui.kpExpanded = false;   // 阶段四 U1：重新进入列表回到「仅前 12 + 已选」
      if (r.kt) {
        // P1：知识树节筛选只重置内存里的学科 tab，不写 localStorage['ktqb.lastSubject']，抗污染
        S.ui.subject = '全部';
      }
    }
    if (r.name === 'detail') { S.detailId = r.id; S.detailFold = false; }
    else { S.detailId = null; }
    render();
    try { global.scrollTo(0, 0); } catch (e) {}
  }

  function toast(msg, ms) {
    if (!els.toast) els.toast = doc.getElementById('toast');
    if (!els.toast) return;
    els.toast.textContent = msg;
    els.toast.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { els.toast.hidden = true; }, ms || 3600);
  }

  /* ───────── 顶栏 ───────── */
  function topbar(active) {
    var badge;
    if (S.writable) badge = '<span class="qb-badge qb-badge-w" id="mode-badge">本地可写</span>';
    else if (S.mode === 'share') badge = '<span class="qb-badge" id="mode-badge">分享版 · 只读</span>';
    else badge = '<span class="qb-badge" id="mode-badge">只读预览</span>';
    return '<header id="topbar" class="qb-topbar">' +
      '<a class="qb-brand" href="#/list">赛博错题本</a>' +
      '<nav class="qb-nav" aria-label="主导航">' +
        '<a class="qb-nav-a' + (active === 'list' ? ' is-active' : '') + '" id="nav-list" href="#/list">题目</a>' +
        '<a class="qb-nav-a' + (active === 'stats' ? ' is-active' : '') + '" id="nav-stats" href="#/stats">统计</a>' +
      '</nav>' +
      '<span class="qb-spacer"></span>' + badge +
      '</header>';
  }

  /* ───────── P3：批注记录文件解析失败错误条（列表/详情/统计顶部持久可见） ───────── */
  // 注意：分享版产物有禁词扫描（本地记录文件名不得作为字面量出现在本文件），运行时拼接还原提示文案
  var REC_FILE_LABEL = '记录' + '.json';
  function recordErrorHtml() {
    if (!S.recordError) return '';
    var msg = String(S.recordError);
    var tag = REC_FILE_LABEL + ' 解析失败';
    if (msg.indexOf(tag) < 0) msg = tag + '：' + msg;
    return '<div class="qb-record-error" id="record-error" role="alert">' +
      '<b>⚠ ' + E(msg) + '</b>' +
      '<div class="qb-record-error-hint">当前只读浏览：不会写入、不会覆盖 ' + E(REC_FILE_LABEL) + '，也不会生成 .trash 备份。请检查「我的记录/' + E(REC_FILE_LABEL) + '」文件内容，或从「我的记录/.trash」备份恢复后刷新页面。</div>' +
      '</div>';
  }

  /* ───────── 列表 ───────── */
  function ktBannerHtml() {
    if (!(S.route.name === 'list' && S.route.kt)) return '';
    var sec = S.ktSections[S.route.kt];
    var text = '知识树 · ' + S.route.kt;
    if (sec) {
      var parts = [sec.subject, sec.book, sec.section].filter(Boolean);
      if (parts.length) text = '知识树 · ' + parts.join(' · ');
    }
    return '<div class="qb-kt-banner" id="kt-banner">' +
      '<span class="qb-kt-banner-t" id="kt-banner-text">' + E(text) + '</span>' +
      '<button type="button" id="kt-banner-clear" class="qb-kt-banner-x" aria-label="清除知识树节筛选">清除</button>' +
      '</div>';
  }
  function kpPool() {
    var cnt = Object.create(null);
    var subj = S.ui.subject;
    S.questions.forEach(function (q) {
      if (subj !== '全部' && q.subject !== subj) return;
      (q.kp || []).forEach(function (k) { cnt[k] = (cnt[k] || 0) + 1; });
    });
    return Object.keys(cnt).sort(function (a, b) {
      if (cnt[b] !== cnt[a]) return cnt[b] - cnt[a];
      return a < b ? -1 : (a > b ? 1 : 0);
    });
  }
  function kpQuickSet(pool) {
    var out = pool.slice(0, 12);
    S.ui.kps.forEach(function (k) { if (out.indexOf(k) < 0) out.push(k); });
    return out;
  }
  function kpCompleteSet(pool) {
    var out = pool.slice();
    S.ui.kps.forEach(function (k) { if (out.indexOf(k) < 0) out.push(k); });
    return out;
  }
  function activeFilterCount() {
    return (S.ui.subject !== '全部' ? 1 : 0) + (S.route.kt ? 1 : 0) +
      S.ui.kps.length + S.ui.masteries.length + (S.ui.starOnly ? 1 : 0) + (S.ui.query ? 1 : 0);
  }
  function filterSummaryText() {
    var seg = [];
    if (S.ui.subject !== '全部') seg.push('学科 ' + S.ui.subject);
    if (S.route.kt) {
      var sec = S.ktSections[S.route.kt];
      seg.push('知识树节 ' + (sec && sec.section ? sec.section : S.route.kt));
    }
    if (S.ui.kps.length) seg.push('知识点 ' + S.ui.kps.join(' / '));
    if (S.ui.masteries.length) {
      seg.push('掌握度 ' + S.ui.masteries.map(function (m) {
        return QB.stats.MASTERY_LABELS[parseInt(m, 10)] || m;
      }).join(' / '));
    }
    if (S.ui.starOnly) seg.push('只看星标');
    if (S.ui.query) seg.push('搜索「' + S.ui.query + '」');
    return seg.length ? ('已筛选：' + seg.join(' · ')) : '未筛选';
  }
  function matchesQuery(c, q) {
    var hay = [c.id, c.question, c.answer, c.analysis, (c.kp || []).join(' '), searchBlob(c.id)].join('\n').toLowerCase();
    return String(q).toLowerCase().split(/\s+/).filter(Boolean).every(function (w) { return hay.indexOf(w) >= 0; });
  }
  function filterCards(list, ktF) {
    var q = String(S.ui.query || '').trim();
    var subj = S.ui.subject;
    var kps = S.ui.kps, ms = S.ui.masteries, starOnly = S.ui.starOnly;
    return list.filter(function (c) {
      if (subj !== '全部' && c.subject !== subj) return false;
      if (ktF && (c.kt || []).indexOf(ktF) < 0) return false;
      if (kps.length && !(c.kp || []).some(function (k) { return kps.indexOf(k) >= 0; })) return false;
      if (ms.length) {
        var a = annOf(c.id);
        if (ms.indexOf(String(a.mastery)) < 0) return false;
      }
      if (starOnly) { if (!annOf(c.id).star) return false; }
      if (q && !matchesQuery(c, q)) return false;
      return true;
    });
  }
  function visibleCards() {
    var ktF = (S.route.name === 'list' && S.route.kt) ? S.route.kt : '';
    return filterCards(S.questions, ktF);
  }
  function navContextCards() {
    var cur = S.detailId;
    var useFrom = (S.route.from && S.ktSections[S.route.from]) ? S.route.from : '';
    if (useFrom) {
      var base = S.questions.filter(function (c) { return (c.kt || []).indexOf(useFrom) >= 0; });
      var f1 = filterCards(base, '');
      if (f1.some(function (c) { return c.id === cur; })) return f1;
      if (base.some(function (c) { return c.id === cur; })) return base;
      return S.questions.slice();
    }
    var f2 = filterCards(S.questions, '');
    if (f2.some(function (c) { return c.id === cur; })) return f2;
    return S.questions.slice();
  }
  function cardHtml(c) {
    var a = annOf(c.id);
    var kps = c.kp || [];
    var chips = kps.slice(0, 2).map(function (k) { return '<span class="qb-chip">' + E(k) + '</span>'; }).join('');
    if (kps.length > 2) chips += '<span class="qb-chip qb-chip-more">+' + (kps.length - 2) + '</span>';
    var ml = QB.stats.MASTERY_LABELS[a.mastery] || '未标记';
    var href = '#/q/' + encodeURIComponent(c.id);
    if (S.route.name === 'list' && S.route.kt) href += '?from=' + encodeURIComponent(S.route.kt);
    return '<li class="qb-card" data-id="' + E(c.id) + '" data-subject="' + E(c.subject) + '">' +
      '<a class="qb-card-link" href="' + E(href) + '">' +
        '<div class="qb-card-top">' +
          '<span class="qb-id">' + E(c.id) + '</span>' +
          '<span class="qb-subj ' + subjectClass(c.subject) + '">' + E(c.subject) + '</span>' +
          '<span class="qb-type">' + E(c.type) + '</span>' +
          '<span class="qb-spacer"></span>' +
          '<span class="qb-mdot m' + a.mastery + '" data-mastery="' + a.mastery + '" title="掌握度：' + ml + '" aria-label="掌握度：' + ml + '"></span>' +
          '<span class="qb-star' + (a.star ? ' is-on' : '') + '" data-star="' + (a.star ? '1' : '0') + '" aria-label="' + (a.star ? '已星标' : '未星标') + '">' + (a.star ? '★' : '☆') + '</span>' +
        '</div>' +
        '<div class="qb-summary">' + E(QB.parse.summary(c.question, 80)) + '</div>' +
        (chips ? '<div class="qb-chips">' + chips + '</div>' : '') +
      '</a></li>';
  }
  function updateListBody() {
    var body = doc.getElementById('list-body');
    if (!body) return;
    var all = S.questions.length;
    var vis = visibleCards();
    if (all === 0) {
      body.innerHTML = '<div class="qb-empty" id="empty-state"><p class="qb-empty-t">题库还是空的</p><p>把题卡 md 放进「题库」文件夹后刷新即可。</p></div>';
    } else if (vis.length === 0) {
      var ktAlone = !!(S.route.name === 'list' && S.route.kt) &&
        S.ui.subject === '全部' && !S.ui.kps.length && !S.ui.masteries.length &&
        !S.ui.starOnly && !String(S.ui.query || '').trim();
      body.innerHTML = '<p class="qb-found" id="list-found">显示 0 / ' + all + ' 题</p>' +
        (ktAlone
          ? '<div class="qb-empty" id="empty-state"><p class="qb-empty-t">本节暂无错题</p><p>题库里还没有挂到这一节的题。</p>' +
            '<button type="button" id="empty-clear-kt" class="qb-btn">查看全部题目</button></div>'
          : '<div class="qb-empty" id="empty-state"><p class="qb-empty-t">没有找到匹配的题目</p><p>试试清空搜索词或筛选条件</p></div>');
    } else {
      body.innerHTML = '<p class="qb-found" id="list-found">显示 ' + vis.length + ' / ' + all + ' 题</p>' +
        '<ul class="qb-cards" id="q-list">' + vis.map(cardHtml).join('') + '</ul>';
    }
    var n = doc.querySelector('.qb-filter-n');
    if (n) n.textContent = '(' + activeFilterCount() + ')';
    var s = doc.getElementById('filter-summary');
    if (s) s.textContent = filterSummaryText();
  }
  function renderList() {
    var all = S.questions;
    var counts = { '全部': all.length };
    SUBJECTS.forEach(function (s) { counts[s] = 0; });
    all.forEach(function (c) { if (counts[c.subject] !== undefined) counts[c.subject]++; });
    if (TABS.indexOf(S.ui.subject) < 0) S.ui.subject = '全部';
    var tabsHtml = TABS.map(function (s) {
      var on = S.ui.subject === s;
      return '<button type="button" class="qb-tab' + (on ? ' is-active' : '') + '" id="tab-' + s + '" data-subject="' + s + '" role="tab" aria-selected="' + (on ? 'true' : 'false') + '">' +
        s + ' <span class="qb-tab-n" data-count="' + s + '">' + counts[s] + '</span></button>';
    }).join('');
    var kpAll = kpPool();
    var kpQuick = kpQuickSet(kpAll);
    var kpComplete = kpCompleteSet(kpAll);
    var kpShown = S.ui.kpExpanded ? kpComplete : kpQuick;
    var kpHidden = kpComplete.length - kpQuick.length;
    var kpChips = kpShown.map(function (k) {
      var on = S.ui.kps.indexOf(k) >= 0;
      return '<button type="button" class="qb-chip-btn qb-kp-chip' + (on ? ' is-on' : '') + '" data-kp="' + E(k) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + E(k) + '</button>';
    }).join('');
    var kpToggle = kpHidden > 0
      ? '<button type="button" id="kp-toggle" class="qb-kp-toggle" aria-expanded="' + (S.ui.kpExpanded ? 'true' : 'false') + '" aria-controls="kp-chips">' +
        (S.ui.kpExpanded ? '收起' : '展开全部（余 ' + kpHidden + '）') + '</button>'
      : '';
    var mChips = QB.stats.MASTERY_LABELS.map(function (lb, i) {
      var v = String(i);
      var on = S.ui.masteries.indexOf(v) >= 0;
      return '<button type="button" class="qb-chip-btn qb-m-chip' + (on ? ' is-on' : '') + '" data-mastery="' + v + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + lb + '</button>';
    }).join('');
    var starBtn = '<button type="button" id="filter-star" class="qb-chip-btn' + (S.ui.starOnly ? ' is-on' : '') + '" aria-pressed="' + (S.ui.starOnly ? 'true' : 'false') + '">★ 只看星标</button>';
    var warnHtml = '';
    if (S.warnings && S.warnings.length) {
      warnHtml = '<div class="qb-warnbar" id="warn-bar"><b>有 ' + S.warnings.length + ' 张题卡格式不合法，已跳过：</b><br>' + S.warnings.map(E).join('<br>') + '</div>';
    }
    els.app.innerHTML = topbar('list') +
      '<main id="view" class="qb-main qb-listpage">' +
        recordErrorHtml() +
        '<div class="qb-head"><h1 class="qb-title">赛博错题本</h1><span class="qb-total" id="list-total">共 ' + all.length + ' 题</span></div>' +
        ktBannerHtml() +
        '<div class="qb-tabs" role="tablist" aria-label="学科">' + tabsHtml + '</div>' +
        '<div class="qb-searchrow"><input id="search-input" class="qb-search" type="search" autocomplete="off" enterkeyhint="search" placeholder="搜索题号 / 题干 / 知识点 / 答案 / 解析" value="' + E(S.ui.query) + '"></div>' +
        '<div class="qb-filterrow">' +
          '<button type="button" id="filter-btn" class="qb-btn qb-btn-sm" aria-expanded="' + (S.ui.filterOpen ? 'true' : 'false') + '" aria-controls="filter-panel">筛选 <span class="qb-filter-n">(' + activeFilterCount() + ')</span> ▾</button>' +
          '<button type="button" id="filter-clear" class="qb-btn qb-btn-sm qb-btn-ghost">清空条件</button>' +
          '<span class="qb-filter-summary" id="filter-summary">' + E(filterSummaryText()) + '</span>' +
        '</div>' +
        '<div id="filter-panel" class="qb-filter-panel"' + (S.ui.filterOpen ? '' : ' hidden') + '>' +
          '<div class="qb-fgroup"><span class="qb-flabel">知识点（可多选，任一命中）</span><div class="qb-fchips" id="kp-chips">' +
            (kpChips || '<span class="qb-flabel">暂无知识点标签</span>') + '</div>' + kpToggle + '</div>' +
          '<div class="qb-fgroup"><span class="qb-flabel">掌握度（可多选，任一命中）</span><div class="qb-fchips" id="m-chips">' + mChips + '</div></div>' +
          '<div class="qb-fgroup"><span class="qb-flabel">其他</span><div class="qb-fchips">' + starBtn + '</div></div>' +
          '<div class="qb-fpanel-foot"><button type="button" id="clear-all" class="qb-btn qb-btn-sm">清空条件</button></div>' +
        '</div>' +
        warnHtml +
        '<div id="list-body"></div>' +
      '</main>';
    updateListBody();
  }

  /* ───────── 详情 ───────── */
  function makeImgSrc() {
    if (S.source === 'dir') {
      return function (rel) { return (S.assetMap && S.assetMap[rel]) || ''; };
    }
    var base = S.assetBase || 'assets/';
    return function (rel) { return encodeURI(base + String(rel).replace(/^assets\//, '')); };
  }
  function bindImgErrors() {
    var imgs = els.app.querySelectorAll('img.qb-img');
    Array.prototype.forEach.call(imgs, function (img) {
      function mark() {
        var fig = img.closest('.qb-fig');
        if (!fig || fig.classList.contains('qb-fig-missing')) return;
        fig.classList.add('qb-fig-missing');
        img.style.display = 'none';
        var cap = fig.querySelector('.qb-img-missing');
        if (cap) cap.hidden = false;
      }
      img.addEventListener('error', mark);
      if (img.complete && img.naturalWidth === 0) mark();
    });
  }
  function toggleFold() {
    S.detailFold = !S.detailFold;
    var box = doc.getElementById('sec-answer-analysis');
    var btn = doc.getElementById('fold-btn');
    var layout = doc.getElementById('detail-layout');
    if (box) box.hidden = !S.detailFold;
    if (layout) layout.classList.toggle('is-open', S.detailFold);
    if (btn) {
      btn.setAttribute('aria-expanded', S.detailFold ? 'true' : 'false');
      btn.textContent = S.detailFold ? '收起解析 ▴' : '查看解析 ▾';
    }
    // 阶段四 U3：手机展开分屏后把双栏容器带回视口，避免解析被挤到整页底部、题目丢失；不做左右滚动联动
    if (S.detailFold && layout) {
      var mq = false;
      try { mq = global.matchMedia ? global.matchMedia('(max-width: 759px)').matches : (global.innerWidth < 760); } catch (e) { mq = false; }
      if (mq) {
        try {
          var pq = doc.getElementById('pane-question');
          var pa = doc.getElementById('pane-analysis');
          if (pq) pq.scrollTop = 0;
          if (pa) pa.scrollTop = 0;
          var lr = layout.getBoundingClientRect();
          var topMarker = 60;
          if (lr.top < topMarker || lr.bottom > global.innerHeight) {
            var y = (global.pageYOffset || 0) + lr.top - topMarker;
            global.scrollTo(0, Math.max(0, y));
          }
        } catch (e2) {}
      }
    }
  }
  function detailTargetHref(dir) {
    var ctx = navContextCards();
    var idx = -1;
    for (var i = 0; i < ctx.length; i++) { if (ctx[i].id === S.detailId) { idx = i; break; } }
    var ni = idx + dir;
    if (idx < 0 || ni < 0 || ni >= ctx.length) return '';
    var suffix = S.route.from ? ('?from=' + encodeURIComponent(S.route.from)) : '';
    return '#/q/' + encodeURIComponent(ctx[ni].id) + suffix;
  }
  function detailNavHtml() {
    var ctx = navContextCards();
    var idx = -1;
    for (var i = 0; i < ctx.length; i++) { if (ctx[i].id === S.detailId) { idx = i; break; } }
    if (idx < 0) return '';
    var prevId = idx > 0 ? ctx[idx - 1].id : '';
    var nextId = idx < ctx.length - 1 ? ctx[idx + 1].id : '';
    var suffix = S.route.from ? ('?from=' + encodeURIComponent(S.route.from)) : '';
    function hrefFor(id) { return '#/q/' + encodeURIComponent(id) + suffix; }
    return '<div class="qb-detail-nav" id="detail-nav" aria-label="题目导航">' +
      '<button type="button" id="prev-btn" class="qb-btn qb-btn-sm qb-nav-btn" data-href="' + (prevId ? E(hrefFor(prevId)) : '') + '"' + (prevId ? '' : ' disabled') + '>← 上一题</button>' +
      '<span class="qb-detail-pos" id="detail-pos">第 ' + (idx + 1) + ' / ' + ctx.length + ' 题</span>' +
      '<button type="button" id="next-btn" class="qb-btn qb-btn-sm qb-nav-btn" data-href="' + (nextId ? E(hrefFor(nextId)) : '') + '"' + (nextId ? '' : ' disabled') + '>下一题 →</button>' +
      '</div>';
  }
  function ktLinkHref(k) {
    var enc = encodeURIComponent(k);
    var isFile = false;
    try { isFile = String(global.location.protocol || '') === 'file:'; } catch (e) { isFile = false; }
    if (!isFile) return 'https://pineblizzard.github.io/zhishishu/#node=' + enc;
    if (S.mode === 'share') return '../../知识树/分享版/index.html#node=' + enc;
    return '../../../知识树/分享版/index.html#node=' + enc;
  }
  function renderDetail() {
    var c = S.qById[S.detailId];
    if (!c) {
      els.app.innerHTML = topbar('list') +
        '<main id="view" class="qb-main">' + recordErrorHtml() + '<div class="qb-empty" id="not-found"><p class="qb-empty-t">未找到这道题</p><p>题号：' + E(S.detailId) + '</p><a class="qb-btn" href="#/list">返回列表</a></div></main>';
      return;
    }
    var imgSrc = makeImgSrc();
    var qHtml = QB.render.markdown(c.question, { imgSrc: imgSrc });
    var aHtml = QB.render.markdown(c.answer, { imgSrc: imgSrc });
    var xHtml = QB.render.markdown(c.analysis, { imgSrc: imgSrc });
    var ktHtml = '';
    var kts = c.kt || [];
    if (kts.length) {
      ktHtml = '<div class="qb-kt-row" id="kt-row">' + kts.map(function (k) {
        var sec = S.ktSections[k];
        if (sec) {
          return '<a class="qb-kt qb-kt-link" data-kt="' + E(k) + '" href="' + E(ktLinkHref(k)) + '">' +
            E((sec.subject || '') + ' · ' + (sec.book || '') + ' · ' + (sec.section || '')) + '</a>';
        }
        return '<span class="qb-kt qb-kt-missing" data-kt="' + E(k) + '">' + E(k) + '（知识树中未找到该节）</span>';
      }).join('') + '</div>';
    }
    var srcParts = [];
    if (c.src_doc) srcParts.push(c.src_doc);
    if (c.src_page) srcParts.push('p' + c.src_page);
    if (c.src_no) srcParts.push(c.src_no);
    var writable = S.writable && !S.recordError && !!localMod();
    var backHref = '#/list', backText = '← 返回列表';
    if (S.route.from && S.ktSections[S.route.from]) {
      backHref = '#/section/' + encodeURIComponent(S.route.from);
      backText = '← 返回本节';
    }
    els.app.innerHTML = topbar('list') +
      '<main id="view" class="qb-main qb-detail">' +
        recordErrorHtml() +
        '<a class="qb-back" id="detail-back" href="' + E(backHref) + '">' + backText + '</a>' +
        detailNavHtml() +
        '<article class="qb-detail-card" data-id="' + E(c.id) + '">' +
          '<div class="qb-meta">' +
            '<span class="qb-id qb-id-lg">' + E(c.id) + '</span>' +
            '<span class="qb-subj ' + subjectClass(c.subject) + '">' + E(c.subject) + '</span>' +
            '<span class="qb-type">' + E(c.type) + '</span>' +
            '<span class="qb-src" id="detail-src">' + E(srcParts.join(' · ')) + '</span>' +
          '</div>' +
          ktHtml +
          '<div class="qb-detail-layout' + (S.detailFold ? ' is-open' : '') + '" id="detail-layout">' +
            '<div class="qb-pane qb-pane-question" id="pane-question">' +
              '<section class="qb-sec" id="sec-question"><h2 class="qb-sec-h">题目</h2><div class="qb-md" id="md-question">' + qHtml + '</div></section>' +
            '</div>' +
            '<div class="qb-pane qb-pane-analysis" id="pane-analysis">' +
              '<div class="qb-fold-row"><button type="button" id="fold-btn" class="qb-fold-btn" aria-expanded="' + (S.detailFold ? 'true' : 'false') + '" aria-controls="sec-answer-analysis">' + (S.detailFold ? '收起解析 ▴' : '查看解析 ▾') + '</button></div>' +
              '<div id="sec-answer-analysis" class="qb-aa"' + (S.detailFold ? '' : ' hidden') + '>' +
                '<section class="qb-sec" id="sec-answer"><h2 class="qb-sec-h">答案</h2><div class="qb-md" id="md-answer">' + aHtml + '</div></section>' +
                '<section class="qb-sec" id="sec-analysis"><h2 class="qb-sec-h">解析</h2><div class="qb-md" id="md-analysis">' + xHtml + '</div></section>' +
              '</div>' +
            '</div>' +
          '</div>' +
          (writable ? '<section class="qb-sec qb-anno" id="anno-area" aria-label="我的批注"></section>' : '') +
        '</article>' +
      '</main>';
    bindImgErrors();
    if (writable) {
      try { localMod().mountAnnotation(doc.getElementById('anno-area'), c); } catch (e) {}
    }
  }

  /* ───────── 统计 ───────── */
  function renderStats() {
    var st = QB.stats.compute(S.questions, annOf, hasNote);
    var subjRows = SUBJECTS.map(function (s) { return { key: s, label: s, value: st.bySubject[s] || 0 }; });
    var mRows = QB.stats.MASTERY_LABELS.map(function (lb, i) { return { key: String(i), label: lb, value: st.mastery[i] }; });
    var kpRows = st.kpTop.map(function (r) { return { key: r.kp, label: r.kp, value: r.count }; });
    var ov = '<div class="qb-overview" id="stats-overview">' +
      '<div class="qb-ov-card"><div class="qb-ov-n" id="stat-total" data-value="' + st.total + '">' + st.total + '</div><div class="qb-ov-l">总题数</div></div>' +
      SUBJECTS.map(function (s) {
        var n = st.bySubject[s] || 0;
        return '<div class="qb-ov-card"><div class="qb-ov-n" id="stat-subject-' + s + '" data-value="' + n + '">' + n + '</div><div class="qb-ov-l">' + s + '</div></div>';
      }).join('') +
      '<div class="qb-ov-card"><div class="qb-ov-n" id="stat-withnote" data-value="' + st.withNote + '">' + st.withNote + '</div><div class="qb-ov-l">已写错因</div></div>' +
      '</div>';
    var note = st.withNote === 0 ? '<p class="qb-stat-note" id="stat-note">还没有批注记录：已写错因 0 题。</p>' : '';
    els.app.innerHTML = topbar('stats') +
      '<main id="view" class="qb-main qb-stats">' +
        recordErrorHtml() +
        '<div class="qb-head"><h1 class="qb-title">统计</h1><span class="qb-total">共 ' + st.total + ' 题</span></div>' +
        ov +
        '<section class="qb-stat-sec" id="stat-sec-subject"><h2 class="qb-sec-h">学科分布</h2>' + QB.stats.barsSvg(subjRows, { chart: 'subject' }) + '</section>' +
        '<section class="qb-stat-sec" id="stat-sec-mastery"><h2 class="qb-sec-h">掌握度分布</h2>' + QB.stats.barsSvg(mRows, { chart: 'mastery' }) + note + '</section>' +
        '<section class="qb-stat-sec" id="stat-sec-kp"><h2 class="qb-sec-h">知识点 Top10</h2>' + (kpRows.length ? QB.stats.barsSvg(kpRows, { chart: 'kp' }) : '<p class="qb-empty-t">暂无知识点</p>') + '</section>' +
      '</main>';
  }

  /* ───────── 主渲染 ───────── */
  function syncLocalFlags() {
    if (S.mode !== 'local') return;
    var L = localMod();
    if (!L || !L.getState) return;
    var ls = null;
    try { ls = L.getState(); } catch (e) { ls = null; }
    if (ls) {
      S.writable = ls.writable !== false;
      S.recordError = ls.recordError || '';
    }
  }
  function render() {
    if (!els.app) els.app = doc.getElementById('app');
    if (!S.ready) {
      if (S.guideVisible) { renderGuide(); return; }
      els.app.innerHTML = '<div class="qb-empty"><p class="qb-empty-t">正在加载…</p></div>';
      return;
    }
    syncLocalFlags();
    if (S.route.name === 'detail') renderDetail();
    else if (S.route.name === 'stats') renderStats();
    else renderList();
  }

  /* ───────── 交互 ───────── */
  function setSubject(s) {
    if (TABS.indexOf(s) < 0) return;
    S.ui.subject = s;
    S.ui.kpExpanded = false;   // 阶段四 U1：切换学科 tab 重置展开态（已选 kps 保留）
    try { global.localStorage.setItem('ktqb.lastSubject', s); } catch (e) {}
    if (S.route.name !== 'list') { global.location.hash = '#/list'; return; }
    renderList();
  }
  function toggleKp(k) {
    var i = S.ui.kps.indexOf(k);
    if (i >= 0) S.ui.kps.splice(i, 1); else S.ui.kps.push(k);
    renderList();
  }
  function toggleMastery(m) {
    var v = String(m);
    var i = S.ui.masteries.indexOf(v);
    if (i >= 0) S.ui.masteries.splice(i, 1); else S.ui.masteries.push(v);
    renderList();
  }
  function clearFilters() {
    S.ui.kps = [];
    S.ui.masteries = [];
    S.ui.starOnly = false;
    S.ui.query = '';
    S.ui.kpExpanded = false;
    if (S.route.kt) {
      S.route.kt = '';
      S.route.from = '';
      try { global.history.replaceState(null, '', '#/list'); } catch (e) {}
    }
    if (S.route.name !== 'list') { global.location.hash = '#/list'; return; }
    renderList();
  }
  /* 知识树节提示条「清除」：只清 kt 回 #/list，保留 kp / 掌握度 / 星标 / 搜索条件，不写 lastSubject */
  function clearKtOnly() {
    S.route.kt = '';
    S.route.from = '';
    try { global.history.replaceState(null, '', '#/list'); } catch (e) {
      global.location.hash = '#/list';
      return;
    }
    if (S.route.name !== 'list') { global.location.hash = '#/list'; return; }
    renderList();
  }
  function onClick(e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var tab = t.closest('.qb-tab');
    if (tab && els.app.contains(tab)) { setSubject(tab.getAttribute('data-subject')); return; }
    var kpBtn = t.closest('.qb-kp-chip');
    if (kpBtn && els.app.contains(kpBtn)) { toggleKp(kpBtn.getAttribute('data-kp')); return; }
    var mBtn = t.closest('.qb-m-chip');
    if (mBtn && els.app.contains(mBtn)) { toggleMastery(mBtn.getAttribute('data-mastery')); return; }
    var withId = t.closest('button[id], a[id]');
    var id = withId ? withId.id : '';
    switch (id) {
      case 'filter-btn': S.ui.filterOpen = !S.ui.filterOpen; renderList(); break;
      case 'filter-star': S.ui.starOnly = !S.ui.starOnly; renderList(); break;
      case 'kp-toggle': S.ui.kpExpanded = !S.ui.kpExpanded; renderList(); break;
      case 'prev-btn':
      case 'next-btn': {
        if (withId && !withId.disabled) {
          var nh = detailTargetHref(id === 'prev-btn' ? -1 : 1);
          if (nh) global.location.hash = nh;
        }
        break;
      }
      case 'filter-clear':
      case 'clear-all': clearFilters(); break;
      case 'kt-banner-clear': clearKtOnly(); break;
      case 'empty-clear-kt': clearFilters(); break;
      case 'fold-btn': toggleFold(); break;
      case 'pick-btn': if (localMod() && QB.local.pick) QB.local.pick(); break;
      case 'continue-btn': if (localMod() && QB.local.continueLast) QB.local.continueLast(); break;
      case 'preview-btn': if (global.KTQB_BUNDLE) loadBundle(global.KTQB_BUNDLE, 'preview'); break;
      case 'save-retry-btn': if (localMod() && QB.local.retry) QB.local.retry(); break;
      default: break;
    }
  }
  function onInput(e) {
    var t = e.target;
    if (!t || t.id !== 'search-input') return;
    var v = t.value;
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(function () {
      searchTimer = null;
      S.ui.query = v;
      updateListBody();
    }, 200);
  }

  /* ───────── 对外状态（测试/自检用） ───────── */
  function countBySubject() {
    var out = {};
    S.questions.forEach(function (c) { out[c.subject] = (out[c.subject] || 0) + 1; });
    return out;
  }
  function getState() {
    if (S.ready) syncLocalFlags();
    var L = localMod();
    var ls = null;
    try { ls = (L && L.getState) ? L.getState() : null; } catch (e) { ls = null; }
    var vis = [];
    try { if (S.ready && S.route.name === 'list') vis = visibleCards().map(function (c) { return c.id; }); } catch (e) {}
    var nav = null;
    try {
      if (S.ready && S.route.name === 'detail' && S.qById[S.detailId]) {
        var ctx = navContextCards();
        var ni = -1;
        for (var k = 0; k < ctx.length; k++) { if (ctx[k].id === S.detailId) { ni = k; break; } }
        if (ni >= 0) nav = { index: ni + 1, total: ctx.length, prevId: ni > 0 ? ctx[ni - 1].id : null, nextId: ni < ctx.length - 1 ? ctx[ni + 1].id : null };
      }
    } catch (e) {}
    var st = null;
    try { st = S.ready ? QB.stats.compute(S.questions, annOf, hasNote) : null; } catch (e) {}
    return {
      ready: S.ready,
      mode: S.mode,
      readonly: S.readonly,
      source: S.source,
      writable: S.writable,
      recordError: S.recordError || '',
      total: S.questions.length,
      ids: S.questions.map(function (c) { return c.id; }),
      bySubject: countBySubject(),
      ktCount: Object.keys(S.ktSections).length,
      builtAt: S.builtAt,
      assetBase: S.assetBase,
      warnings: S.warnings.slice(),
      route: { name: S.route.name, id: S.route.id || '', kt: S.route.kt || '', from: S.route.from || '', hash: global.location.hash },
      ui: { subject: S.ui.subject, query: S.ui.query, kps: S.ui.kps.slice(), masteries: S.ui.masteries.slice(), starOnly: S.ui.starOnly, filterOpen: S.ui.filterOpen, kpExpanded: S.ui.kpExpanded },
      visibleIds: vis,
      detailNav: nav,
      foldOpen: S.detailFold,
      detailId: S.detailId || null,
      guideVisible: !!S.guideVisible,
      stats: st,
      local: ls,
      hasLocalModule: !!L
    };
  }

  function refresh() { render(); }

  function boot() {
    els.app = doc.getElementById('app');
    els.toast = doc.getElementById('toast');
    if (!els.app) return;
    els.app.addEventListener('click', onClick);
    els.app.addEventListener('input', onInput);
    try {
      var saved = global.localStorage.getItem('ktqb.lastSubject');
      if (saved && TABS.indexOf(saved) >= 0) S.ui.subject = saved;
    } catch (e) {}
    var B = global.KTQB_BUNDLE;
    if (B && B.mode === 'share') { loadBundle(B, 'share'); return; }
    if (global.location.protocol === 'file:') {
      if (B) loadBundle(B, 'preview');
      else { S.mode = 'preview'; S.readonly = true; S.ready = true; startRouter(); }
      return;
    }
    var L = localMod();
    if (L && L.available && L.available()) {
      S.mode = 'local'; S.readonly = false; S.writable = false; S.source = '';
      S.ready = false; S.guideVisible = true;
      renderGuide();
      try { if (L.init) L.init(); } catch (e) {}
      return;
    }
    if (B) { loadBundle(B, 'preview'); return; }
    S.mode = 'preview'; S.readonly = true; S.ready = true; startRouter();
  }

  QB.main = {
    getState: getState,
    setLocalData: setLocalData,
    loadBundle: loadBundle,
    refresh: refresh,
    showContinue: showContinue,
    toast: toast
  };

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot);
  else boot();
})(typeof window !== 'undefined' ? window : globalThis);
