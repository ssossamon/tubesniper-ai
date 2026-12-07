/* TubeSniper AI: finds and scores YouTube videos with the buyer's own YouTube Data API key (kept in this browser). */
var TSYT = (function () {
  'use strict';
  var API = 'https://www.googleapis.com/youtube/v3/';
  function key() { try { return (JSON.parse(localStorage.getItem('tsn_yt') || '{}').key) || ''; } catch (e) { return ''; } }
  function setKey(k) { localStorage.setItem('tsn_yt', JSON.stringify({ key: String(k || '').trim() })); }
  async function get(path, params) {
    var k = key(); if (!k) throw new Error('Add your free YouTube API key under Settings first.');
    var u = API + path + '?' + new URLSearchParams(Object.assign({ key: k }, params));
    var r = await fetch(u), j = await r.json().catch(function () { return {}; });
    if (!r.ok) {
      var m = (j.error && j.error.message) || ('YouTube said ' + r.status);
      if (/quota/i.test(m)) m = "Your YouTube key has used today's free allowance. It resets at midnight Pacific time.";
      if (/API key not valid|keyInvalid/i.test(m)) m = "YouTube didn't accept that key. Check it under Settings.";
      throw new Error(m);
    }
    return j;
  }
  // ISO 8601 duration (PT1H2M3S) -> seconds
  function secs(d) { var m = /P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(d || ''); return m ? (+(m[1] || 0)) * 86400 + (+(m[2] || 0)) * 3600 + (+(m[3] || 0)) * 60 + (+(m[4] || 0)) : 0; }
  function chunks(a, n) { var o = []; for (var i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; }

  // details for a list of video ids
  async function details(ids) {
    var vids = [];
    for (var c of chunks(ids, 50)) {
      var j = await get('videos', { part: 'snippet,statistics,contentDetails', id: c.join(','), maxResults: 50 });
      vids = vids.concat(j.items || []);
    }
    var chIds = Array.from(new Set(vids.map(function (v) { return v.snippet.channelId; }))), subs = {};
    for (var cc of chunks(chIds, 50)) {
      var cj = await get('channels', { part: 'statistics', id: cc.join(','), maxResults: 50 });
      (cj.items || []).forEach(function (ch) { subs[ch.id] = +(ch.statistics.subscriberCount || 0); });
    }
    var now = Date.now();
    return vids.map(function (v) {
      var st = v.statistics || {}, views = +(st.viewCount || 0), likes = +(st.likeCount || 0), comments = +(st.commentCount || 0);
      var days = Math.max(1, (now - Date.parse(v.snippet.publishedAt)) / 864e5);
      return { id: v.id, title: v.snippet.title, channel: v.snippet.channelTitle, channelId: v.snippet.channelId, published: v.snippet.publishedAt,
        thumb: (v.snippet.thumbnails && (v.snippet.thumbnails.medium || v.snippet.thumbnails.default) || {}).url || '',
        seconds: secs(v.contentDetails && v.contentDetails.duration), views: views, likes: likes, comments: comments,
        subs: subs[v.snippet.channelId] || 0, perDay: views / days, engagement: views ? (likes + comments * 2) / views : 0, lang: v.snippet.defaultAudioLanguage || v.snippet.defaultLanguage || '' };
    });
  }

  // percentile rank of each value within the list (0..1)
  function pct(list, f) {
    var sorted = list.map(f).slice().sort(function (a, b) { return a - b; });
    return function (v) { var x = f(v), i = 0; while (i < sorted.length && sorted[i] < x) i++; return sorted.length > 1 ? i / (sorted.length - 1) : 1; };
  }
  function score(list) {
    var a = pct(list, function (v) { return v.perDay; }), b = pct(list, function (v) { return v.engagement; }), c = pct(list, function (v) { return v.subs; });
    list.forEach(function (v) { v.score = Math.round(100 * (0.6 * a(v) + 0.25 * b(v) + 0.15 * c(v))); v.why = reason(v); });
    return list.sort(function (x, y) { return y.score - x.score; });
  }
  function short(n) { return n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + 'k' : String(Math.round(n)); }
  function reason(v) { return short(v.perDay) + ' views/day · ' + (v.engagement * 100).toFixed(1) + '% engagement · ' + short(v.subs) + ' subscribers'; }

  // search each keyword, merge, drop Shorts and very long streams, score
  async function search(keywords, opts) {
    var after = new Date(Date.now() - (opts.days || 90) * 864e5).toISOString(), ids = [], hits = {};
    for (var kw of keywords) {
      var j = await get('search', { part: 'snippet', type: 'video', q: kw, maxResults: 25, order: 'relevance', publishedAfter: after, relevanceLanguage: 'en', safeSearch: 'moderate' });
      (j.items || []).forEach(function (it) { var id = it.id.videoId; if (!id) return; (hits[id] = hits[id] || []).push(kw); if (ids.indexOf(id) < 0) ids.push(id); });
    }
    var list = (await details(ids)).filter(function (v) { return v.seconds >= 120 && v.seconds <= 4 * 3600; });
    list.forEach(function (v) { v.keywords = hits[v.id] || []; });
    return score(list);
  }
  async function check(k) {
    var r = await fetch(API + 'videos?' + new URLSearchParams({ part: 'id', id: 'dQw4w9WgXcQ', key: k }));
    var j = await r.json().catch(function () { return {}; });
    if (!r.ok) throw new Error((j.error && j.error.message) || 'Key not accepted');
    return true;
  }
  return { key: key, setKey: setKey, search: search, details: details, score: score, check: check, short: short };
})();
