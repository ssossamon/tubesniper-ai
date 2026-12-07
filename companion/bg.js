// TubeSniper companion background: opens videos in quiet background tabs and reads YouTube's transcript panel.
var APP = 'https://tubesniper-ai.netlify.app/';
chrome.runtime.onInstalled.addListener(function () {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(function () {});
  chrome.contextMenus.create({ id: 'full', title: 'Open the full page', contexts: ['action'] });
  chrome.contextMenus.create({ id: 'app', title: 'Open TubeSniper AI', contexts: ['action'] });
});
chrome.contextMenus.onClicked.addListener(function (i) {
  if (i.menuItemId === 'full') chrome.tabs.create({ url: chrome.runtime.getURL('panel.html?full=1') });
  if (i.menuItemId === 'app') chrome.tabs.create({ url: APP });
});
chrome.runtime.onMessage.addListener(function (m, s, reply) {
  if (m && m.type === 'openApp') { chrome.tabs.create({ url: APP }); reply({ ok: true }); }
});

function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
function loaded(tabId) {
  return new Promise(function (resolve) {
    var done = false, t = setTimeout(fin, 25000);
    function fin() { if (done) return; done = true; clearTimeout(t); chrome.tabs.onUpdated.removeListener(on); resolve(); }
    function on(id, info) { if (id === tabId && info.status === 'complete') fin(); }
    chrome.tabs.onUpdated.addListener(on);
  });
}
// runs inside the YouTube page
async function readTranscript() {
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var v = document.querySelector('video'); if (v) { try { v.pause(); v.muted = true; } catch (e) {} }
  var meta = { title: (document.querySelector('h1 yt-formatted-string') || {}).textContent || document.title.replace(/ - YouTube$/, ''), channel: ((document.querySelector('ytd-channel-name a') || {}).textContent || '').trim() };
  var btn = null;
  for (var i = 0; i < 30 && !btn; i++) {
    btn = document.querySelector('ytd-video-description-transcript-section-renderer button');
    if (!btn) { var more = document.querySelector('#description-inline-expander #expand, tp-yt-paper-button#expand'); if (more && i === 6) more.click(); await sleep(500); }
  }
  if (!btn) return Object.assign(meta, { ok: false, error: 'no transcript on this video' });
  btn.click();
  var segs = [];
  for (var j = 0; j < 30; j++) {
    await sleep(500);
    var nodes = document.querySelectorAll('transcript-segment-view-model');
    if (nodes.length) {
      segs = Array.from(nodes).map(function (n) {
        var ts = (n.querySelector('.ytwTranscriptSegmentViewModelTimestamp') || {}).textContent || '0:00';
        var tx = (n.querySelector('span.ytAttributedStringHost') || n.querySelector('span') || {}).textContent || '';
        return [ts.trim(), tx.trim()];
      });
    } else {
      nodes = document.querySelectorAll('ytd-transcript-segment-renderer');
      if (nodes.length) segs = Array.from(nodes).map(function (n) { return [((n.querySelector('.segment-timestamp') || {}).textContent || '0:00').trim(), ((n.querySelector('.segment-text') || {}).textContent || '').trim()]; });
    }
    if (segs.length) { await sleep(800); var again = document.querySelectorAll('transcript-segment-view-model, ytd-transcript-segment-renderer').length; if (again === segs.length) break; }
  }
  if (!segs.length) return Object.assign(meta, { ok: false, error: 'transcript did not load' });
  var toSec = function (s) { return s.split(':').reduce(function (a, b) { return a * 60 + (+b || 0); }, 0); };
  return Object.assign(meta, { ok: true, segments: segs.filter(function (x) { return x[1]; }).map(function (x) { return { s: toSec(x[0]), text: x[1] }; }) });
}

chrome.runtime.onConnect.addListener(function (port) {
  if (port.name !== 'transcripts') return;
  var gone = false; port.onDisconnect.addListener(function () { gone = true; });
  port.onMessage.addListener(async function (m) {
    var ids = (m.ids || []).filter(function (x) { return /^[\w-]{6,20}$/.test(x); });
    var queue = ids.slice(), tabs = [];
    async function worker() {
      var tab = await chrome.tabs.create({ url: 'about:blank', active: false });
      tabs.push(tab.id); chrome.tabs.update(tab.id, { muted: true }).catch(function () {});
      while (queue.length && !gone) {
        var id = queue.shift(), res;
        try {
          await chrome.tabs.update(tab.id, { url: 'https://www.youtube.com/watch?v=' + id });
          await loaded(tab.id); await wait(1500);
          var out = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: readTranscript });
          res = (out && out[0] && out[0].result) || { ok: false, error: 'could not read the page' };
        } catch (e) { res = { ok: false, error: String(e && e.message || e).slice(0, 80) }; }
        res.type = 'transcript'; res.id = id;
        try { port.postMessage(res); } catch (e) { gone = true; }
      }
    }
    try { await Promise.all([worker(), worker()]); }
    finally {
      tabs.forEach(function (t) { chrome.tabs.remove(t).catch(function () {}); });
      try { port.postMessage({ type: 'done' }); } catch (e) {}
    }
  });
});
