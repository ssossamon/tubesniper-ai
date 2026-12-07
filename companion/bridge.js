// Connects the TubeSniper web app to the companion. Runs only on tubesniper-ai.netlify.app.
(function () {
  var V = chrome.runtime.getManifest().version;
  if (document.documentElement) document.documentElement.setAttribute('data-tsn-companion', V);
  function post(m) { m.source = 'tsn-companion'; window.postMessage(m, location.origin); }
  function hello() { post({ type: 'hello', version: V }); }
  function pendingDig() {
    chrome.storage.local.get('pendingDig', function (o) {
      if (o.pendingDig && Date.now() - o.pendingDig.at < 10 * 60e3) { post({ type: 'dig', ids: o.pendingDig.ids, title: o.pendingDig.title }); }
      chrome.storage.local.remove('pendingDig');
    });
  }
  window.addEventListener('message', function (e) {
    if (e.source !== window || !e.data || e.data.source !== 'tsn-app') return;
    var m = e.data;
    if (m.type === 'ready') { hello(); pendingDig(); }
    if (m.type === 'transcripts' && Array.isArray(m.ids)) {
      var port = chrome.runtime.connect({ name: 'transcripts' });
      port.onMessage.addListener(function (r) { r.req = m.req; post(r); if (r.type === 'done') port.disconnect(); });
      port.postMessage({ ids: m.ids.slice(0, 60) });
    }
  });
  document.addEventListener('DOMContentLoaded', function () { document.documentElement.setAttribute('data-tsn-companion', V); hello(); });
})();
