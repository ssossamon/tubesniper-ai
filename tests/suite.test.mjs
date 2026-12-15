import test from 'node:test';
import assert from 'node:assert/strict';
import { setStoreFactory } from '../netlify/functions/lib/core.mjs';
import handler from '../netlify/functions/license.mjs';

// in-memory Netlify Blobs
const mem = {};
setStoreFactory(name => {
  const m = (mem[name] ||= new Map());
  return { get: async k => (m.has(k) ? JSON.parse(m.get(k)) : null), setJSON: async (k, v) => { m.set(k, JSON.stringify(v)); } };
});
const verify = async key => { const r = await handler(new Request('https://x/api/license/verify', { method: 'POST', body: JSON.stringify({ key }) }), { params: { action: 'verify' } }); return [r.status, await r.json()]; };

const realFetch = globalThis.fetch;
let calls = [], answer = null;
globalThis.fetch = async (url, opts) => { calls.push([url, JSON.parse(opts.body)]); if (answer instanceof Error) throw answer; return new Response(JSON.stringify(answer.body), { status: answer.status || 200 }); };
test.after(() => { globalThis.fetch = realFetch; });

test('Sniper Suite keys: suite -> elite, suite-agency -> agency, unknown rejected, cached, store down keeps last yes', async () => {
  answer = { body: { success: true, license: { status: 'active', plans: ['suite'] } } };
  assert.deepEqual(await verify(' suite-aaaa-bbbb-cccc-1111 '), [200, { ok: true, tier: 'elite', owner: false, source: 'sniper-suite' }]);
  assert.deepEqual(calls[0][1], { license_key: 'SUITE-AAAA-BBBB-CCCC-1111', product: 'sniper-suite' });
  assert.match(calls[0][0], /\/wp-json\/storesniper\/v1\/license\/validate$/);

  answer = { body: { success: true, license: { status: 'active', plans: ['suite-agency'] } } };
  assert.deepEqual(await verify('SUITE-AAAA-BBBB-CCCC-2222'), [200, { ok: true, tier: 'agency', owner: false, source: 'sniper-suite' }]);

  answer = { body: { success: false, code: 'not_found', message: 'nope' } };
  const [st] = await verify('SUITE-AAAA-BBBB-CCCC-3333');
  assert.equal(st, 404);

  calls = [];
  assert.equal((await verify('SUITE-AAAA-BBBB-CCCC-1111'))[1].tier, 'elite', 'cached yes');
  assert.equal(calls.length, 0);

  // cache expired + store unreachable -> last good answer
  for (const [k, v] of mem['tsn-storesniper']) { const o = JSON.parse(v); o.at -= 13 * 3600e3; mem['tsn-storesniper'].set(k, JSON.stringify(o)); }
  answer = new Error('down');
  assert.equal((await verify('SUITE-AAAA-BBBB-CCCC-2222'))[1].tier, 'agency');
  assert.equal(calls.length, 1);

  // normal TSN keys never hit the store
  calls = [];
  assert.equal((await verify('TSN-PRO-AAAA-BBBB'))[0], 404);
  assert.equal(calls.length, 0);
});
