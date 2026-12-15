// TubeSniper AI plans and license keys.
//   Free   : side-panel scoring, one dig of up to 5 videos
//   Pro    : + unlimited digs of up to 20 videos, the research library, CSV and Markdown export
//   Elite  : + digs of up to 50 videos, compare digs, PDF reports, send to LeadSniper, video outlines
//   Agency : + white-label reports (your client's name and logo), no "Made with TubeSniper"
// Keys are checked by /api/license/verify and remembered here, then re-checked about once a week.
var TSLicense = (function () {
  var API = '/api/license/verify';
  var SALES = 'sales.html';
  var RANK = { free: 0, pro: 1, elite: 2, agency: 3 };
  var NAMES = { free: 'Free', pro: 'Pro', elite: 'Elite', agency: 'Agency' };
  var NEEDS = { unlimited: 'pro', library: 'pro', export: 'pro', big: 'elite', compare: 'elite', pdf: 'elite', sendto: 'elite', outline: 'elite', whitelabel: 'agency' };
  var LIMITS = { free: 5, pro: 20, elite: 50, agency: 50 };
  var LABELS = { unlimited: 'Unlimited digs', library: 'The research library', export: 'CSV and Markdown export', big: 'Digs of up to 50 videos', compare: 'Comparing digs', pdf: 'PDF reports', sendto: 'Send to LeadSniper', outline: 'Video outlines', whitelabel: 'White-label reports' };
  // ==========================================================================
  // OWNER MASTER KEY — Scott's full-access override, checked offline by its SHA-256 hash only.
  // SECURITY: remove this hash (or move it to a build-time setting) before the files are
  // given to buyers; the license server already recognises the owner key on its own.
  // ==========================================================================
  var OWNER_SHA256 = 'f3ad4926daf470ad7683025458aad5096d4a3f174401f80b7d9aaaa378b544e4'; // universal Sniper owner key (SHA-256 only)
  var subs = [];

  function read() { try { return JSON.parse(localStorage.getItem('tsn_license') || 'null') || { tier: 'free' }; } catch (e) { return { tier: 'free' }; } }
  function write(o) {
    try { localStorage.setItem('tsn_license', JSON.stringify(o)); } catch (e) {}
    subs.forEach(function (f) { try { f(o); } catch (e) {} });
  }
  function tier() { return read().tier || 'free'; }
  function can(feature) { return RANK[tier()] >= RANK[NEEDS[feature] || 'free']; }
  async function sha(s) { var b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return Array.from(new Uint8Array(b)).map(function (x) { return x.toString(16).padStart(2, '0'); }).join(''); }

  async function activate(key) {
    key = String(key || '').trim().toUpperCase();
    if (!key) throw new Error('Paste your license key first.');
    if (OWNER_SHA256 && (await sha(key)) === OWNER_SHA256) { var own = { key: key, tier: 'agency', owner: true, checked: Date.now() }; write(own); return own; }
    var r, j;
    try { r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: key }) }); j = await r.json(); }
    catch (e) { throw new Error("Couldn't reach the license server. Check your internet connection and try again."); }
    if (!j || !j.ok) throw new Error((j && j.error) || "That key didn't work.");
    var o = { key: key, tier: RANK[j.tier] ? j.tier : 'pro', owner: !!j.owner, checked: Date.now() };
    write(o); return o;
  }
  function deactivate() { write({ tier: 'free' }); }
  // weekly re-check; a refunded key goes back to Free, a network problem changes nothing
  async function recheck() {
    var o = read(); if (!o.key || o.owner || Date.now() - (o.checked || 0) < 7 * 864e5) return;
    try {
      var r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: o.key }) });
      var j = await r.json();
      if (j && j.ok) { o.tier = j.tier; o.checked = Date.now(); write(o); }
      else if (r.status === 404 || r.status === 403) write({ tier: 'free', note: j && j.error });
    } catch (e) {}
  }
  setTimeout(recheck, 3000);
  return { tier: tier, can: can, activate: activate, deactivate: deactivate, info: read, onChange: function (f) { subs.push(f); },
    name: function (t) { return NAMES[t || tier()]; }, limit: function () { return LIMITS[tier()] || 5; }, key: function () { return read().key || ''; }, needs: function (f) { return NEEDS[f] || 'free'; }, label: function (f) { return LABELS[f] || f; }, sales: SALES };
})();
