/* TubeSniper AI app */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var store = { get: function (k, d) { try { var v = localStorage.getItem('tsn_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set: function (k, v) { try { localStorage.setItem('tsn_' + k, JSON.stringify(v)); return true; } catch (e) { return false; } } };
  function status(el, t, err) { el.textContent = t || ''; el.classList.toggle('err', !!err); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  var mmss = TSPrompts.mmss, short = TSYT.short;
  function ytLink(id, sec) { return 'https://www.youtube.com/watch?v=' + encodeURIComponent(id) + (sec ? '&t=' + Math.floor(sec) + 's' : ''); }

  /* ---------- views ---------- */
  function show(v) {
    document.querySelectorAll('.view').forEach(function (x) { x.classList.toggle('on', x.id === 'v-' + v); });
    document.querySelectorAll('.nav button').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-view') === v); });
    if (v === 'digs') renderDigs(); if (v === 'compare') renderCompare(); if (v === 'settings') renderSettings(); if (v === 'plans') renderPlans(); if (v === 'companion') compState();
    window.scrollTo(0, 0);
  }
  document.querySelectorAll('.nav button').forEach(function (b) { b.onclick = function () { var v = b.getAttribute('data-view'); if (v === 'dig' && b.classList.contains('active')) newDig(); show(v); }; });

  /* ---------- the dig ---------- */
  var D;
  function blank() { return { id: uid(), keywords: [], days: 90, n: 10, goal: '', candidates: [], picked: [], videos: {}, tips: [], groups: [], singles: [], outline: null, step: 1, created: Date.now() }; }
  function digs() { return store.get('digs', []); }
  // saved without transcripts (too big for browser storage); tips keep their times
  function save() {
    D.updated = Date.now();
    var slim = JSON.parse(JSON.stringify(D)); Object.keys(slim.videos).forEach(function (k) { delete slim.videos[k].segments; });
    var all = digs().filter(function (x) { return x.id !== D.id; }); all.unshift(slim);
    while (!store.set('digs', all.slice(0, 60)) && all.length > 1) all.pop();
    store.set('current', D.id); sync();
  }
  function newDig() { D = blank(); loadForm(); step(1); $('outlineBox').innerHTML = ''; }
  function step(n) {
    D.step = n;
    document.querySelectorAll('.pane').forEach(function (p) { p.classList.toggle('on', p.id === 'p' + n); });
    document.querySelectorAll('#steps button').forEach(function (b) { var s = +b.getAttribute('data-step'); b.classList.toggle('on', s === n); b.classList.toggle('done', s < n && s < maxStep()); });
    if (n === 2) renderPick(); if (n === 5) renderResults();
  }
  function maxStep() { return D.groups.length ? 5 : D.tips.length ? 4 : Object.keys(D.videos).some(function (k) { return D.videos[k].segments || D.videos[k].read; }) ? 3 : D.candidates.length ? 2 : 1; }
  document.querySelectorAll('#steps button').forEach(function (b) { b.onclick = function () { var s = +b.getAttribute('data-step'); if (s <= maxStep()) step(s); }; });
  document.querySelectorAll('[data-go]').forEach(function (b) { b.onclick = function () { step(+b.getAttribute('data-go')); }; });

  function chips(id, attr, cb) {
    $(id).querySelectorAll('button').forEach(function (b) { b.onclick = function () { $(id).querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === b); }); cb(+b.getAttribute(attr)); }; });
  }
  chips('recent', 'data-days', function (v) { D.days = v; });
  chips('howmany', 'data-n', function (v) { D.n = v; limitHint(); });
  function setChip(id, attr, v) { $(id).querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', +b.getAttribute(attr) === v); }); }
  function loadForm() { $('kws').value = D.keywords.join('\n'); $('goal').value = D.goal; setChip('recent', 'data-days', D.days); setChip('howmany', 'data-n', D.n); limitHint(); }
  function readForm() { D.keywords = $('kws').value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean).slice(0, 10); D.goal = $('goal').value.trim(); }
  function limit() { return TSLicense.limit(); }
  function freeUsed() { return TSLicense.tier() === 'free' && store.get('free_used', false); }
  function limitHint() {
    var l = limit(), t = TSLicense.tier();
    $('limitHint').textContent = t === 'free' ? (freeUsed() ? 'Your free dig is used. Pro gives you unlimited digs.' : 'Free plan: one dig of up to 5 videos.') : 'Your plan reads up to ' + l + ' videos a dig.';
  }

  $('searchBtn').onclick = async function () {
    readForm();
    if (!D.keywords.length) { status($('s1'), 'Type at least one search term.', true); return; }
    if (!TSYT.key()) { status($('s1'), 'Add your free YouTube API key under Settings first.', true); return; }
    if (freeUsed()) { status($('s1'), 'Your free dig is used. Pro ($47) gives you unlimited digs of up to 20 videos.', true); return; }
    var b = this; b.disabled = true; status($('s1'), 'Searching YouTube for ' + D.keywords.length + ' term' + (D.keywords.length > 1 ? 's' : '') + '…');
    try {
      D.candidates = await TSYT.search(D.keywords, { days: D.days });
      if (!D.candidates.length) throw new Error('No videos found. Try broader search terms or a longer time range.');
      var n = Math.min(D.n, limit());
      D.picked = D.candidates.slice(0, n).map(function (v) { return v.id; });
      D.videos = {}; D.tips = []; D.groups = []; D.singles = []; D.outline = null;
      status($('s1'), ''); save(); step(2);
      if (D.n > limit()) status($('s2'), 'Your plan reads up to ' + limit() + ' videos, so the top ' + limit() + ' are ticked.');
    } catch (e) { status($('s1'), e.message, true); }
    b.disabled = false;
  };

  function renderPick() {
    var l = limit();
    $('pickCount').textContent = '(' + D.picked.length + ' of ' + D.candidates.length + ' ticked, your plan reads up to ' + l + ')';
    $('vlist').innerHTML = D.candidates.map(function (v) {
      var on = D.picked.indexOf(v.id) >= 0;
      return '<div class="vrow' + (on ? '' : ' off') + '"><input type="checkbox" data-id="' + esc(v.id) + '"' + (on ? ' checked' : '') + ' aria-label="Read this video">' +
        '<a href="' + ytLink(v.id) + '" target="_blank" rel="noopener"><img src="' + esc(v.thumb) + '" alt="" loading="lazy"></a>' +
        '<div><b>' + esc(v.title) + '</b><small>' + esc(v.channel) + ' · ' + new Date(v.published).toLocaleDateString() + ' · ' + mmss(v.seconds) + '</small><small>' + esc(v.why) + (v.keywords.length ? ' · found by "' + esc(v.keywords[0]) + '"' : '') + '</small></div>' +
        '<div class="score">' + v.score + '<br><small>SCORE</small></div></div>';
    }).join('');
    $('vlist').querySelectorAll('input').forEach(function (c) {
      c.onchange = function () {
        var id = c.getAttribute('data-id');
        if (c.checked) { if (D.picked.length >= l) { c.checked = false; status($('s2'), 'Your plan reads up to ' + l + ' videos a dig. Untick one first.', true); return; } D.picked.push(id); }
        else D.picked = D.picked.filter(function (x) { return x !== id; });
        c.closest('.vrow').classList.toggle('off', !c.checked); status($('s2'), ''); renderPickCount(); save();
      };
    });
  }
  function renderPickCount() { $('pickCount').textContent = '(' + D.picked.length + ' of ' + D.candidates.length + ' ticked, your plan reads up to ' + limit() + ')'; }

  /* ---------- the companion ---------- */
  var comp = { on: false, version: '' }, pending = {};
  function companionOn() { return document.documentElement.getAttribute('data-tsn-companion'); }
  window.addEventListener('message', function (e) {
    if (e.source !== window || !e.data || e.data.source !== 'tsn-companion') return;
    var m = e.data;
    if (m.type === 'hello') { comp.on = true; comp.version = m.version; connBox(); compState(); }
    if (m.type === 'transcript' && pending[m.req]) pending[m.req].one(m);
    if (m.type === 'done' && pending[m.req]) { pending[m.req].done(); delete pending[m.req]; }
    if (m.type === 'dig' && Array.isArray(m.ids)) startFromIds(m.ids, m.title || '');
  });
  function connBox() {
    var on = comp.on || companionOn();
    $('connBox').innerHTML = on ? '' : '<div class="conn no">🧩 Install the free Chrome companion to read transcripts. <a href="#" id="goComp">How to install</a></div>';
    var g = $('goComp'); if (g) g.onclick = function (e) { e.preventDefault(); show('companion'); };
  }
  function compState() { var on = comp.on || companionOn(); $('compState').textContent = on ? '✓ The companion is installed and connected.' : 'Not connected in this browser yet. After installing, reload this page.'; }

  function readTranscripts(ids, onOne) {
    return new Promise(function (resolve, reject) {
      if (!(comp.on || companionOn())) { reject(new Error('Install the Chrome companion first (menu: Chrome companion), then reload this page.')); return; }
      var req = uid(), t = setTimeout(function () { delete pending[req]; reject(new Error('The companion stopped answering. Reload this page and try again.')); }, Math.max(60000, ids.length * 45000));
      pending[req] = { one: onOne, done: function () { clearTimeout(t); resolve(); } };
      window.postMessage({ source: 'tsn-app', type: 'transcripts', req: req, ids: ids }, location.origin);
    });
  }

  $('readBtn').onclick = function () {
    if (!D.picked.length) { status($('s2'), 'Tick at least one video.', true); return; }
    step(3); runRead();
  };
  async function runRead() {
    var ids = D.picked.filter(function (id) { return !(D.videos[id] && D.videos[id].segments); }), done = D.picked.length - ids.length, total = D.picked.length;
    $('tipsBtn').disabled = true; $('readLog').textContent = '';
    var log = function (t) { $('readLog').textContent += t + '\n'; $('readLog').scrollTop = 1e9; };
    var prog = function () { $('readProg').style.width = Math.round(100 * done / total) + '%'; };
    prog(); if (!ids.length) { log('All transcripts are already read.'); finish(); return; }
    status($('s3'), 'Reading ' + ids.length + ' video' + (ids.length > 1 ? 's' : '') + '. Keep this tab open; it takes about 5 seconds a video.');
    try {
      await readTranscripts(ids, function (m) {
        var v = D.candidates.find(function (x) { return x.id === m.id; }) || { id: m.id, title: m.title || m.id, channel: m.channel || '' };
        D.videos[m.id] = Object.assign({}, v, { read: true, segments: m.ok ? m.segments : null, error: m.ok ? null : m.error });
        done++; prog();
        log((m.ok ? '✓ ' : '– ') + (v.title || m.id).slice(0, 70) + (m.ok ? '  (' + m.segments.length + ' lines)' : '  ' + m.error));
      });
      finish();
    } catch (e) { status($('s3'), e.message, true); }
    function finish() {
      var ok = D.picked.filter(function (id) { return D.videos[id] && D.videos[id].segments; }).length;
      status($('s3'), ok + ' of ' + total + ' videos have transcripts.' + (ok ? '' : ' None could be read; try other videos.'));
      $('tipsBtn').disabled = !ok; save();
    }
  }

  $('tipsBtn').onclick = function () { step(4); runTips(); };
  async function runTips() {
    if (!TSAI.ready()) { status($('s4'), 'Add your Claude or OpenAI key under Settings first.', true); return; }
    var vids = D.picked.map(function (id) { return D.videos[id]; }).filter(function (v) { return v && v.segments; });
    var log = function (t) { $('tipLog').textContent += t + '\n'; $('tipLog').scrollTop = 1e9; };
    $('tipLog').textContent = ''; D.tips = []; var n = 0, steps = vids.length + 1;
    var prog = function () { $('tipProg').style.width = Math.round(100 * n / steps) + '%'; };
    try {
      // four at a time, so a 20-video dig takes a couple of minutes
      var queue = vids.slice(), vi = 0;
      async function worker() {
        while (queue.length) {
          var v = queue.shift(), tag = 'V' + (D.picked.indexOf(v.id) + 1);
          try {
            var r = await TSAI.json(TSPrompts.extract(v, D.goal), 4000);
            (r.tips || []).slice(0, 12).forEach(function (t) { if (t && t.tip) D.tips.push({ id: 'T' + (++vi), v: v.id, tag: tag, tip: String(t.tip).slice(0, 200), detail: String(t.detail || '').slice(0, 400), sec: Math.max(0, +t.sec || 0) }); });
            log('✓ ' + v.title.slice(0, 60) + '  (' + (r.tips || []).length + ' tips)');
          } catch (e) { log('– ' + v.title.slice(0, 60) + '  ' + e.message); }
          n++; prog();
        }
      }
      await Promise.all([worker(), worker(), worker(), worker()]);
      if (!D.tips.length) throw new Error('No tips were found in these videos.');
      log('Grouping ' + D.tips.length + ' tips across ' + vids.length + ' videos…');
      var m = await TSAI.json(TSPrompts.merge(D.tips.map(function (t) { return { id: t.id, v: t.tag, tip: t.tip, detail: t.detail }; }), D.keywords.join(', '), D.goal), 16000);
      var byId = {}; D.tips.forEach(function (t) { byId[t.id] = t; });
      var seen = {}, groups = (m.groups || []).map(function (g) {
        var tips = (g.ids || []).map(function (i) { return byId[i]; }).filter(function (t) { if (!t || seen[t.id]) return false; seen[t.id] = 1; return true; });
        var vidset = {}; tips.forEach(function (t) { vidset[t.v] = vidset[t.v] || t; });
        var sources = Object.keys(vidset).map(function (k) { return { v: k, sec: vidset[k].sec }; });
        return { tip: String(g.tip || (tips[0] && tips[0].tip) || ''), detail: String(g.detail || ''), count: sources.length, sources: sources };
      }).filter(function (g) { return g.count; });
      // tips the AI left out become their own single-source entries
      D.tips.forEach(function (t) { if (!seen[t.id]) groups.push({ tip: t.tip, detail: t.detail, count: 1, sources: [{ v: t.v, sec: t.sec }] }); });
      groups.sort(function (a, b) { return b.count - a.count; });
      D.groups = groups.filter(function (g) { return g.count > 1; });
      D.singles = groups.filter(function (g) { return g.count === 1; });
      if (!D.groups.length) { D.groups = D.singles.slice(0, 10); D.singles = D.singles.slice(10); }
      n = steps; prog(); log('✓ Done: ' + D.groups.length + ' agreed tips, ' + D.singles.length + ' worth testing.');
      if (TSLicense.tier() === 'free') store.set('free_used', true);
      save(); step(5);
    } catch (e) { status($('s4'), e.message, true); save(); }
  }

  /* ---------- results ---------- */
  function vid(id) { return D.videos[id] || D.candidates.find(function (x) { return x.id === id; }) || { id: id, title: id, channel: '' }; }
  function readCount() { return D.picked.filter(function (id) { return D.videos[id] && (D.videos[id].segments || D.videos[id].read && !D.videos[id].error); }).length || Object.keys(D.videos).filter(function (k) { return !D.videos[k].error; }).length; }
  function tipHtml(g, i) {
    return '<div class="tipcard"><h3><span class="n">' + (i + 1) + '.</span><span>' + esc(g.tip) + '</span>' + (g.count > 1 ? '<span class="agree">' + g.count + ' of ' + readCount() + ' creators</span>' : '') + '</h3>' +
      (g.detail ? '<p>' + esc(g.detail) + '</p>' : '') +
      g.sources.map(function (s) { var v = vid(s.v); return '<a class="src" href="' + ytLink(s.v, s.sec) + '" target="_blank" rel="noopener">▸ ' + esc((v.channel || v.title).slice(0, 40)) + ' · ' + mmss(s.sec) + '</a>'; }).join('') + '</div>';
  }
  function brand() { var w = store.get('wl', {}); return TSLicense.can('whitelabel') && w.name ? w : null; }
  function renderResults() {
    var w = brand();
    $('resTitle').innerHTML = (w && w.logo ? '<img src="' + esc(w.logo) + '" alt="" style="height:34px;vertical-align:middle;margin-right:10px">' : '') + esc(D.keywords.join(' · '));
    $('resMeta').textContent = (w ? 'Prepared by ' + w.name + ' · ' : '') + readCount() + ' videos read · ' + D.groups.length + ' agreed tips · ' + new Date(D.updated || D.created).toLocaleDateString() + (D.goal ? ' · Goal: ' + D.goal : '');
    $('groups').innerHTML = D.groups.map(tipHtml).join('') || '<p class="hint">No tips yet.</p>';
    $('singles').innerHTML = D.singles.map(function (g, i) { return tipHtml(g, i); }).join('') || '<p class="hint">None.</p>';
    var rows = D.picked.map(vid);
    $('vtable').innerHTML = '<table><tr><th>Video</th><th>Channel</th><th>Views/day</th><th>Score</th><th></th></tr>' + rows.map(function (v) {
      return '<tr><td><a href="' + ytLink(v.id) + '" target="_blank" rel="noopener">' + esc(v.title) + '</a></td><td>' + esc(v.channel) + '</td><td>' + (v.perDay ? short(v.perDay) : '') + '</td><td>' + (v.score || '') + '</td><td>' + (v.error ? '<span class="hint">' + esc(v.error) + '</span>' : '') + '</td></tr>';
    }).join('') + '</table>';
    $('madeWith').style.display = w ? 'none' : '';
    renderOutline();
  }
  function gate(feature) { if (TSLicense.can(feature)) return true; status($('s5'), TSLicense.label(feature) + ' is part of ' + TSLicense.name(TSLicense.needs(feature)) + '. See Plans & license.', true); return false; }
  function download(name, text, type) { var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: type })); a.download = name; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000); }
  function slug() { return (D.keywords[0] || 'dig').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'dig'; }
  function markdown() {
    var w = brand(), L = ['# ' + D.keywords.join(' · '), '', (w ? 'Prepared by ' + w.name + '. ' : '') + readCount() + ' YouTube videos read, ' + new Date(D.updated || D.created).toLocaleDateString() + '.' + (D.goal ? ' Goal: ' + D.goal : ''), '', '## What most creators agree on', ''];
    var item = function (g, i) { L.push((i + 1) + '. **' + g.tip + '**' + (g.count > 1 ? ' (' + g.count + ' creators)' : '')); if (g.detail) L.push('   ' + g.detail); L.push('   Sources: ' + g.sources.map(function (s) { var v = vid(s.v); return '[' + (v.channel || v.title) + ' ' + mmss(s.sec) + '](' + ytLink(s.v, s.sec) + ')'; }).join(', ')); L.push(''); };
    D.groups.forEach(item); L.push('## Worth testing', ''); D.singles.forEach(item);
    L.push('## Videos read', ''); D.picked.map(vid).forEach(function (v) { L.push('- [' + v.title + '](' + ytLink(v.id) + ') by ' + v.channel); });
    if (!w) L.push('', '_Made with TubeSniper AI_');
    return L.join('\n');
  }
  $('exMd').onclick = function () { if (gate('export')) download('tubesniper-' + slug() + '.md', markdown(), 'text/markdown'); };
  $('exCsv').onclick = function () {
    if (!gate('export')) return;
    var cell = function (v) { v = String(v == null ? '' : v); if (/^[=+\-@]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
    var rows = [['rank', 'tip', 'detail', 'creators', 'video', 'channel', 'time', 'link']];
    D.groups.concat(D.singles).forEach(function (g, i) { g.sources.forEach(function (s) { var v = vid(s.v); rows.push([i + 1, g.tip, g.detail, g.count, v.title, v.channel, mmss(s.sec), ytLink(s.v, s.sec)]); }); });
    download('tubesniper-' + slug() + '.csv', rows.map(function (r) { return r.map(cell).join(','); }).join('\n'), 'text/csv');
  };
  $('exPdf').onclick = function () { if (gate('pdf')) window.print(); };
  $('exLs').onclick = function () {
    if (!gate('sendto')) return;
    var material = 'Research: ' + D.keywords.join(', ') + (D.goal ? '\nGoal: ' + D.goal : '') + '\n\nThe tips most creators agree on (from ' + readCount() + ' YouTube videos):\n\n' +
      D.groups.map(function (g, i) { return (i + 1) + '. ' + g.tip + (g.detail ? ' ' + g.detail : '') + ' (' + g.count + ' creators)'; }).join('\n');
    var payload = { v: 1, title: D.keywords[0] || 'Research', kind: 'checklist', material: material.slice(0, 60000) };
    var b64 = btoa(unescape(encodeURIComponent(JSON.stringify(payload)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    window.open('https://leadsniper-ai.netlify.app/#tsn=' + b64, '_blank', 'noopener');
    status($('s5'), 'Opened LeadSniper with these tips in step 1.');
  };
  $('exOutline').onclick = async function () {
    if (!gate('outline')) return;
    if (!TSAI.ready()) { status($('s5'), 'Add your AI key under Settings first.', true); return; }
    status($('s5'), 'Writing a video outline from the agreed tips…');
    try { D.outline = await TSAI.json(TSPrompts.outline({ topic: D.keywords.join(', '), groups: D.groups }), 4000); save(); renderOutline(); status($('s5'), ''); }
    catch (e) { status($('s5'), e.message, true); }
  };
  function renderOutline() {
    var o = D.outline; if (!o) { $('outlineBox').innerHTML = ''; return; }
    $('outlineBox').innerHTML = '<div class="card"><h2>Video outline</h2><p><b>Title ideas:</b> ' + (o.titles || []).map(esc).join(' · ') + '</p><p><b>Hook:</b> ' + esc(o.hook) + '</p>' +
      (o.sections || []).map(function (s) { return '<p style="margin:10px 0 4px"><b>' + esc(s.heading) + '</b></p><ul style="margin:0">' + (s.points || []).map(function (p) { return '<li>' + esc(p) + '</li>'; }).join('') + '</ul>'; }).join('') +
      '<p><b>Close:</b> ' + esc(o.close) + '</p></div>';
  }

  /* ---------- start from the companion (search page or basket) ---------- */
  async function startFromIds(ids, title) {
    if (!TSYT.key()) { show('settings'); status($('sYt'), 'Add your YouTube API key so TubeSniper can score those videos.', true); return; }
    D = blank(); D.keywords = [title || 'From YouTube']; show('dig'); loadForm(); step(1); status($('s1'), 'Scoring ' + ids.length + ' videos from the companion…');
    try {
      D.candidates = TSYT.score(await TSYT.details(ids.slice(0, 50))); D.candidates.forEach(function (v) { v.keywords = []; });
      D.picked = D.candidates.slice(0, limit()).map(function (v) { return v.id; }); status($('s1'), ''); save(); step(2);
    } catch (e) { status($('s1'), e.message, true); }
  }

  /* ---------- my digs ---------- */
  function renderDigs() {
    var all = digs();
    if (!TSLicense.can('library') && all.length) $('digList').innerHTML = '<p class="hint">The research library is part of Pro. Your most recent dig is still open under New dig.</p>';
    else $('digList').innerHTML = all.length ? all.map(function (d) {
      return '<div class="dig"><div><b>' + esc(d.keywords.join(' · ') || 'Untitled') + '</b><small>' + new Date(d.updated || d.created).toLocaleString() + ' · ' + (d.groups ? d.groups.length : 0) + ' agreed tips · ' + d.picked.length + ' videos</small></div>' +
        '<div class="row" style="flex:0 0 auto;gap:6px"><button class="btn btn-sm" data-open="' + esc(d.id) + '">Open</button><button class="btn btn-sm" data-del="' + esc(d.id) + '">Delete</button></div></div>';
    }).join('') : '<p class="hint">No digs yet. Start one under New dig.</p>';
    $('digList').querySelectorAll('[data-open]').forEach(function (b) { b.onclick = function () { D = digs().find(function (x) { return x.id === b.getAttribute('data-open'); }); store.set('current', D.id); show('dig'); loadForm(); step(Math.min(maxStep(), 5)); }; });
    $('digList').querySelectorAll('[data-del]').forEach(function (b) { b.onclick = function () { if (b.textContent !== 'Sure?') { b.textContent = 'Sure?'; return; } store.set('digs', digs().filter(function (x) { return x.id !== b.getAttribute('data-del'); })); sync(); renderDigs(); }; });
  }
  $('exportAll').onclick = function () { download('tubesniper-digs.json', JSON.stringify(digs(), null, 1), 'application/json'); };
  $('importAll').onchange = function () {
    var f = this.files[0]; if (!f) return;
    f.text().then(function (t) { var list = JSON.parse(t); if (!Array.isArray(list)) throw 0; var ids = {}; store.set('digs', list.concat(digs()).filter(function (x) { if (!x || !x.id || ids[x.id]) return false; ids[x.id] = 1; return true; }).slice(0, 60)); renderDigs(); sync(); })
      .catch(function () { $('digList').insertAdjacentHTML('afterbegin', '<p class="status err">That file is not a TubeSniper backup.</p>'); });
    this.value = '';
  };

  /* ---------- compare ---------- */
  function renderCompare() {
    var opts = digs().filter(function (d) { return d.groups && d.groups.length; }).map(function (d) { return '<option value="' + esc(d.id) + '">' + esc(d.keywords.join(' · ')) + ' (' + new Date(d.updated || d.created).toLocaleDateString() + ')</option>'; }).join('');
    $('cmpA').innerHTML = $('cmpB').innerHTML = opts || '<option value="">Finish two digs first</option>';
    if ($('cmpB').options.length > 1) $('cmpB').selectedIndex = 1;
  }
  $('cmpBtn').onclick = async function () {
    if (!TSLicense.can('compare')) { status($('sCmp'), 'Comparing digs is part of Elite.', true); return; }
    var a = digs().find(function (d) { return d.id === $('cmpA').value; }), b = digs().find(function (d) { return d.id === $('cmpB').value; });
    if (!a || !b || a === b) { status($('sCmp'), 'Pick two different digs.', true); return; }
    if (!TSAI.ready()) { status($('sCmp'), 'Add your AI key under Settings first.', true); return; }
    status($('sCmp'), 'Comparing…');
    try {
      var r = await TSAI.json({ system: 'Compare two lists of tips from YouTube research. Match tips that give the same advice. Use only the tips given. Reply with JSON only: {"both":[{"tip":"","a":1,"b":3}],"onlyA":[""],"onlyB":[""],"summary":""} where a and b are the tip numbers in each list.',
        user: 'List A (' + a.keywords.join(', ') + '):\n' + a.groups.map(function (g, i) { return (i + 1) + '. ' + g.tip; }).join('\n') + '\n\nList B (' + b.keywords.join(', ') + '):\n' + b.groups.map(function (g, i) { return (i + 1) + '. ' + g.tip; }).join('\n') }, 4000);
      var li = function (x) { return '<li>' + esc(x) + '</li>'; };
      $('cmpOut').innerHTML = '<div class="card"><p>' + esc(r.summary || '') + '</p><h3>In both</h3><ul>' + (r.both || []).map(function (x) { return li(x.tip); }).join('') + '</ul></div>' +
        '<div class="grid2"><div class="card"><h3>Only in A</h3><ul>' + (r.onlyA || []).map(li).join('') + '</ul></div><div class="card"><h3>Only in B</h3><ul>' + (r.onlyB || []).map(li).join('') + '</ul></div></div>';
      status($('sCmp'), '');
    } catch (e) { status($('sCmp'), e.message, true); }
  };

  /* ---------- settings ---------- */
  function renderSettings() {
    $('ytKey').value = TSYT.key();
    var c = TSAI.cfg(); document.querySelectorAll('input[name=prov]').forEach(function (r) { r.checked = r.value === c.provider; }); provUI();
    var w = store.get('wl', {}); $('wlName').value = w.name || ''; $('wlHint').textContent = TSLicense.can('whitelabel') ? (w.logo ? 'Logo saved.' : '') : 'Agency plan only.';
  }
  $('saveYt').onclick = async function () {
    var k = $('ytKey').value.trim(); if (!k) { status($('sYt'), 'Paste your key first.', true); return; }
    status($('sYt'), 'Checking…');
    try { await TSYT.check(k); TSYT.setKey(k); status($('sYt'), 'Key works and is saved.'); connBox(); } catch (e) { status($('sYt'), "That key didn't work: " + e.message, true); }
  };
  function provUI() {
    var c = TSAI.cfg(), p = (document.querySelector('input[name=prov]:checked') || {}).value || c.provider;
    $('aiKey').value = p === 'openai' ? c.openaiKey : c.anthropicKey;
    $('keyHelp').innerHTML = p === 'openai' ? 'Get it at <a href="https://platform.openai.com/api-keys" target="_blank" rel="noopener">platform.openai.com/api-keys</a>.' : 'Get it at <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener">console.anthropic.com</a>.';
    var m = p === 'openai' ? c.openaiModel : c.anthropicModel;
    $('aiModel').innerHTML = m ? '<option>' + esc(m) + '</option>' : '<option value="">Press "Check key and load my models"</option>';
    $('wsWrap').style.display = p === 'anthropic' ? '' : 'none'; $('aiWs').value = c.workspace || '';
  }
  document.querySelectorAll('input[name=prov]').forEach(function (r) { r.onchange = provUI; });
  $('loadModels').onclick = async function () {
    var p = document.querySelector('input[name=prov]:checked').value, key = $('aiKey').value.trim();
    if (!key) { status($('sAi'), 'Paste your key first.', true); return; }
    status($('sAi'), 'Checking your key…');
    try {
      var list = await TSAI.models(p, key);
      var prefer = p === 'openai' ? list.find(function (x) { return /^gpt-5/.test(x) && !/nano|pro|chat/.test(x); }) || list.find(function (x) { return /^gpt-4\.1/.test(x); }) || list[0] : list.find(function (x) { return /sonnet/.test(x); }) || list[0];
      $('aiModel').innerHTML = list.map(function (m) { return '<option' + (m === prefer ? ' selected' : '') + '>' + esc(m) + '</option>'; }).join('');
      status($('sAi'), 'Key works. ' + list.length + ' models found. Pick one and press Save.');
    } catch (e) { status($('sAi'), "That key didn't work: " + e.message, true); }
  };
  $('saveAi').onclick = function () {
    var p = document.querySelector('input[name=prov]:checked').value, o = { provider: p, workspace: $('aiWs').value.trim() };
    o[p === 'openai' ? 'openaiKey' : 'anthropicKey'] = $('aiKey').value.trim();
    if ($('aiModel').value) o[p === 'openai' ? 'openaiModel' : 'anthropicModel'] = $('aiModel').value;
    TSAI.setCfg(o); status($('sAi'), TSAI.ready() ? 'Saved.' : 'Saved. Load your models and pick one.');
  };
  $('saveWl').onclick = function () {
    if (!TSLicense.can('whitelabel')) { status($('sWl'), 'White-label reports are part of Agency.', true); return; }
    var w = store.get('wl', {}); w.name = $('wlName').value.trim(); var f = $('wlLogo').files[0];
    var done = function () { store.set('wl', w); status($('sWl'), 'Saved. Reports now show ' + (w.name || 'your name') + '.'); };
    if (f) { if (f.size > 300000) { status($('sWl'), 'Use a logo under 300 KB.', true); return; } var rd = new FileReader(); rd.onload = function () { w.logo = rd.result; done(); }; rd.readAsDataURL(f); } else done();
  };

  /* ---------- plans ---------- */
  var PLANS = [
    { t: 'free', price: 'Free', items: ['Score videos in the side panel', 'One dig of up to 5 videos'] },
    { t: 'pro', price: '$47', items: ['Unlimited digs of up to 20 videos', 'The research library', 'CSV and Markdown export', 'The Chrome companion'] },
    { t: 'elite', price: '$97', items: ['Everything in Pro', 'Digs of up to 50 videos', 'Compare two digs', 'PDF reports', 'Send to LeadSniper', 'Video outlines from the tips'] },
    { t: 'agency', price: '$197', items: ['Everything in Elite', 'White-label reports with your client\'s name and logo', 'No "Made with TubeSniper"'] }
  ];
  function renderPlans() {
    var me = TSLicense.tier(), B = window.LSN_BUY || {}, R = { free: 0, pro: 1, elite: 2, agency: 3 };
    $('plans').innerHTML = PLANS.map(function (p) {
      var buy = p.t !== 'free' && R[p.t] > R[me] ? '<a class="btn btn-primary btn-sm" target="_blank" rel="noopener" href="' + esc(/^https:\/\//.test(B[p.t] || '') ? B[p.t] : 'sales.html#plans') + '">Get ' + TSLicense.name(p.t) + '</a>' : '';
      return '<div class="plan' + (p.t === me ? ' me' : '') + '"><h3>' + TSLicense.name(p.t) + '</h3><div class="price">' + p.price + '</div><ul>' + p.items.map(function (i) { return '<li>' + esc(i) + '</li>'; }).join('') + '</ul>' + (p.t === me ? '<b>Your plan</b>' : buy) + '</div>';
    }).join('');
  }
  $('licBtn').onclick = async function () {
    status($('sLic'), 'Checking…');
    try { var o = await TSLicense.activate($('licKey').value); status($('sLic'), 'Activated: ' + TSLicense.name(o.tier) + (o.owner ? ' (owner key)' : '') + '.'); renderPlans(); tierBox(); limitHint(); }
    catch (e) { status($('sLic'), e.message, true); }
  };
  $('licOff').onclick = function () { TSLicense.deactivate(); $('licKey').value = ''; status($('sLic'), 'Key removed. You are on Free.'); renderPlans(); tierBox(); limitHint(); };
  function tierBox() { var i = TSLicense.info(); $('tierBox').innerHTML = 'Plan: <b>' + TSLicense.name() + '</b>' + (i.owner ? ' · owner' : '') + '<br><a href="#" id="tierLink">' + (TSLicense.tier() === 'agency' ? 'Manage key' : 'Upgrade') + '</a>'; $('tierLink').onclick = function (e) { e.preventDefault(); show('plans'); }; }
  TSLicense.onChange(function () { tierBox(); sync(); });

  // tell the companion what changed, so its full page can list digs and pick up the key
  function sync() { window.postMessage({ source: 'tsn-app', type: 'changed' }, location.origin); }

  /* ---------- start ---------- */
  var cur = store.get('current', null);
  D = digs().find(function (x) { return x.id === cur; }) || blank();
  D.videos = D.videos || {};
  loadForm(); step(Math.min(D.step || 1, maxStep())); tierBox(); connBox();
  setTimeout(function () { connBox(); compState(); }, 900);
  window.postMessage({ source: 'tsn-app', type: 'ready' }, location.origin);
  if (!TSYT.key() || !TSAI.ready()) status($('s1'), 'New here? Add your free YouTube key and your Claude or OpenAI key under Settings, and install the Chrome companion.');
})();
