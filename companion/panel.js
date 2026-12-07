// TubeSniper side panel (and full page with ?full=1)
var $ = function (id) { return document.getElementById(id); };
var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
var full = /full=1/.test(location.search); if (full) document.body.classList.add('full');
$('full').onclick = function (e) { e.preventDefault(); chrome.tabs.create({ url: chrome.runtime.getURL('panel.html?full=1') }); };
$('openApp').onclick = function () { chrome.runtime.sendMessage({ type: 'openApp' }); };
function short(n) { n = +n || 0; return n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K' : String(Math.round(n)); }

function basket(cb) { chrome.storage.local.get('basket', function (o) { cb(o.basket || []); }); }
function setBasket(b) { chrome.storage.local.set({ basket: b.slice(0, 50) }, render); }
function render() {
  basket(function (b) {
    $('bcount').textContent = b.length ? '(' + b.length + ')' : '';
    $('basket').innerHTML = b.length ? b.map(function (v, i) { return '<div class="item"><a href="https://www.youtube.com/watch?v=' + esc(v.id) + '" target="_blank">' + esc(v.title) + '</a><button data-i="' + i + '" title="Remove">×</button></div>'; }).join('') : '<p class="hint">Add videos while you watch, then dig them all at once.</p>';
    $('basket').querySelectorAll('button').forEach(function (x) { x.onclick = function () { b.splice(+x.getAttribute('data-i'), 1); setBasket(b); }; });
    $('digBasket').disabled = !b.length;
  });
}
function sendDig(ids, title) { chrome.storage.local.set({ pendingDig: { ids: ids, title: title, at: Date.now() } }, function () { chrome.runtime.sendMessage({ type: 'openApp' }); }); }
$('digBasket').onclick = function () { basket(function (b) { if (b.length) sendDig(b.map(function (v) { return v.id; }), 'My basket'); }); };
$('clear').onclick = function () { setBasket([]); };

// runs in the YouTube page (main world) to read what's on screen
function inspect() {
  var u = new URL(location.href);
  if (u.pathname === '/watch') {
    var p = window.ytInitialPlayerResponse || {}, d = p.videoDetails || {}, mf = (p.microformat || {}).playerMicroformatRenderer || {};
    var id = u.searchParams.get('v');
    if (d.videoId !== id) d = { videoId: id, title: document.title.replace(/ - YouTube$/, '') };
    return { kind: 'watch', id: id, title: d.title, channel: d.author, views: +d.viewCount || 0, seconds: +d.lengthSeconds || 0, published: mf.publishDate || mf.uploadDate || '' };
  }
  if (u.pathname === '/results') {
    var ids = [], seen = {};
    document.querySelectorAll('ytd-video-renderer a#video-title, a#video-title[href*="/watch"]').forEach(function (a) {
      var m = /[?&]v=([\w-]{11})/.exec(a.getAttribute('href') || ''); if (m && !seen[m[1]]) { seen[m[1]] = 1; ids.push(m[1]); }
    });
    return { kind: 'results', q: u.searchParams.get('search_query') || '', ids: ids.slice(0, 50) };
  }
  return { kind: 'other' };
}
async function look() {
  var tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true }), t = tabs[0];
  if (full || !t || !/^https:\/\/www\.youtube\.com\//.test(t.url || '')) { $('here').innerHTML = '<p class="hint">' + (full ? 'This is the full page. Open the side panel on YouTube to score videos and add them to your basket.' : 'Open a YouTube video or search page.') + '</p>'; return; }
  var r; try { r = (await chrome.scripting.executeScript({ target: { tabId: t.id }, world: 'MAIN', func: inspect }))[0].result; } catch (e) { r = { kind: 'other' }; }
  if (r.kind === 'watch') {
    var days = r.published ? Math.max(1, (Date.now() - Date.parse(r.published)) / 864e5) : 0;
    $('here').innerHTML = '<h2>' + esc(r.title) + '</h2><p class="hint">' + esc(r.channel || '') + '</p>' +
      '<div class="stat"><div><b>' + (days ? short(r.views / days) : '–') + '</b><span class="hint">views a day</span></div><div><b>' + (days ? (days < 60 ? Math.round(days) + ' days' : Math.round(days / 30) + ' months') : '–') + '</b><span class="hint">old</span></div>' +
      '<div><b>' + short(r.views) + '</b><span class="hint">views</span></div><div><b>' + Math.floor(r.seconds / 60) + ' min</b><span class="hint">long</span></div></div>' +
      '<button class="btn primary" id="add" style="width:100%">Add to my basket</button>';
    $('add').onclick = function () { basket(function (b) { if (!b.some(function (v) { return v.id === r.id; })) b.unshift({ id: r.id, title: r.title }); setBasket(b); $('add').textContent = 'In your basket ✓'; $('add').disabled = true; }); };
    basket(function (b) { if (b.some(function (v) { return v.id === r.id; })) { $('add').textContent = 'In your basket ✓'; $('add').disabled = true; } });
  } else if (r.kind === 'results') {
    $('here').innerHTML = '<h2>Search: ' + esc(r.q) + '</h2><p class="hint">' + r.ids.length + ' videos on this page. Scroll down to load more first.</p><button class="btn primary" id="dig" style="width:100%"' + (r.ids.length ? '' : ' disabled') + '>Dig these results</button>';
    $('dig').onclick = function () { sendDig(r.ids, r.q); };
  } else $('here').innerHTML = '<p class="hint">Open a YouTube video or search page.</p>';
}
chrome.tabs.onActivated.addListener(look);
chrome.tabs.onUpdated.addListener(function (id, info) { if (info.status === 'complete' || info.url) setTimeout(look, 600); });
chrome.storage.onChanged.addListener(function (c) { if (c.basket) render(); });
render(); look();
