/* TubeSniper AI: talks to the creator's own AI account (OpenAI or Anthropic Claude). Keys stay in this browser. */
var TSAI = (function () {
  'use strict';
  var KEY = 'tsn_ai';
  var DEF = { provider: 'anthropic', openaiKey: '', anthropicKey: '', openaiModel: '', anthropicModel: 'claude-sonnet-5-5', workspace: '' };
  function cfg() { try { return Object.assign({}, DEF, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { return Object.assign({}, DEF); } }
  function keyOf(c) { return c.provider === 'openai' ? c.openaiKey : c.anthropicKey; }
  function setCfg(o) { localStorage.setItem(KEY, JSON.stringify(Object.assign(cfg(), o))); }
  function ready() { var c = cfg(); return !!(keyOf(c) && (c.provider === 'openai' ? c.openaiModel : c.anthropicModel)); }

  async function call(system, user, maxTokens) {
    var c = cfg();
    var key = keyOf(c);
    if (!key) throw new Error('Add your AI key under Settings first.');
    var r, j;
    if (c.provider === 'openai') {
      r = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: c.openaiModel, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] })
      });
      j = await r.json().catch(function () { return {}; });
      if (!r.ok) throw new Error('OpenAI: ' + ((j.error && j.error.message) || r.status));
      return j.choices[0].message.content;
    }
    var headers = { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json', 'anthropic-dangerous-direct-browser-access': 'true' };
    if (c.workspace) headers['anthropic-workspace-id'] = c.workspace;
    r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', headers: headers,
      body: JSON.stringify({ model: c.anthropicModel, max_tokens: maxTokens || 12000, system: system, messages: [{ role: 'user', content: user }] })
    });
    j = await r.json().catch(function () { return {}; });
    if (!r.ok) throw new Error('Claude: ' + ((j.error && j.error.message) || r.status));
    var block = (j.content || []).find(function (b) { return b.type === 'text'; });   // skip thinking blocks
    if (!block) throw new Error('Claude returned no text.');
    return block.text;
  }
  function parseJSON(text) {
    var t = String(text).trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
    try { return JSON.parse(t); } catch (e) {}
    var a = t.indexOf('{'), b = t.lastIndexOf('}');
    if (a >= 0 && b > a) return JSON.parse(t.slice(a, b + 1));
    throw new Error('The AI did not return valid data. Try again.');
  }
  async function json(p, maxTokens) { return parseJSON(await call(p.system, p.user, maxTokens)); }

  // the models this key can use, newest first
  async function models(provider, key) {
    if (provider === 'openai') {
      var r = await fetch('https://api.openai.com/v1/models', { headers: { Authorization: 'Bearer ' + key } });
      var j = await r.json(); if (!r.ok) throw new Error((j.error && j.error.message) || 'Key not accepted');
      return j.data.map(function (m) { return m.id; }).filter(function (id) { return /^(gpt-|o\d|chatgpt)/.test(id) && !/audio|realtime|tts|transcribe|search|image|embedding|instruct/.test(id); }).sort().reverse();
    }
    var r2 = await fetch('https://api.anthropic.com/v1/models?limit=100', { headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' } });
    var j2 = await r2.json(); if (!r2.ok) throw new Error((j2.error && j2.error.message) || 'Key not accepted');
    return j2.data.map(function (m) { return m.id; });
  }
  return { cfg: cfg, setCfg: setCfg, ready: ready, call: call, json: json, parseJSON: parseJSON, models: models };
})();
