import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { setStoreFactory } from '../netlify/functions/lib/core.mjs';
import handler, { tierFor, jvzV1, jvzV2, parse } from '../netlify/functions/sale.mjs';

// in-memory Netlify Blobs
const mem = {};
setStoreFactory(name => {
  const m = (mem[name] ||= new Map());
  return { get: async k => (m.has(k) ? JSON.parse(m.get(k)) : null), setJSON: async (k, v) => { m.set(k, JSON.stringify(v)); },
    list: async ({ prefix = '' } = {}) => ({ blobs: [...m.keys()].filter(k => k.startsWith(prefix)).map(key => ({ key })) }) };
});
process.env.WPLUS_SECURITY_KEY = 'wp-secret'; process.env.JVZOO_SECRET_KEY = 'jvz-secret'; delete process.env.RESEND_API_KEY;
const post = (platform, fields) => handler(new Request('https://x/api/sale/' + platform, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) }), { params: { platform }, ip: '1.2.3.4' });
const wp = (o) => ({ WP_SECURITYKEY: 'wp-secret', WP_ACTION: 'sale', WP_BUYER_EMAIL: 'Buyer@Example.com', WP_BUYER_NAME: 'Bo Buyer', ...o });
const lic = k => JSON.parse(mem['tsn-licenses'].get(k));

test('plan from product name, mapping or price', () => {
  assert.equal(tierFor('x', 'TubeSniper AI'), 'pro');
  assert.equal(tierFor('x', 'TubeSniper AI Elite Upgrade'), 'elite');
  assert.equal(tierFor('x', 'TubeSniper Agency (White Label)'), 'agency');
  assert.equal(tierFor('x', 'Something', '197'), 'agency');
  process.env.TSN_PRODUCTS = '{"wso_1":"elite"}'; assert.equal(tierFor('wso_1', 'TubeSniper AI'), 'elite'); delete process.env.TSN_PRODUCTS;
});

test('WarriorPlus: wrong security key is refused, nothing issued', async () => {
  const r = await post('warriorplus', wp({ WP_SECURITYKEY: 'nope', WP_SALEID: 's0', WP_ITEM_NAME: 'TubeSniper AI' }));
  assert.equal(r.status, 403); assert.equal(mem['tsn-licenses'], undefined);
});

test('WarriorPlus: sale issues a key, repeat returns the same key, upgrade raises the plan, refund lowers it', async () => {
  const r1 = await post('warriorplus', wp({ WP_SALEID: 's1', WP_ITEM_NAME: 'TubeSniper AI', WP_SALE_AMOUNT: '47' }));
  const key = await r1.text();
  assert.equal(r1.status, 200); assert.match(key, /^TSN-PRO-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.equal(lic(key).tier, 'pro'); assert.equal(lic(key).email, 'buyer@example.com');
  assert.equal(await (await post('warriorplus', wp({ WP_SALEID: 's1', WP_ITEM_NAME: 'TubeSniper AI' }))).text(), key, 'IPN + keygen twice = one key');
  assert.equal(await (await post('warriorplus', wp({ WP_SALEID: 's2', WP_ITEM_NAME: 'TubeSniper AI Elite' }))).text(), key, 'upgrade keeps the key');
  assert.equal(lic(key).tier, 'elite');
  await post('warriorplus', wp({ WP_ACTION: 'refund', WP_SALEID: 's2' }));
  assert.equal(lic(key).tier, 'pro'); assert.equal(lic(key).status, 'active');
  await post('warriorplus', wp({ WP_ACTION: 'refund', WP_SALEID: 's1' }));
  assert.equal(lic(key).status, 'refunded');
});

test('JVZoo v2 and v1 signatures', async () => {
  const f = { paykey: 'PK1', customer_email: 'j@example.com', product_name: 'TubeSniper AI Agency', transaction_type: 'SALE', date: '2026-12-07', transaction_id: 'T1', product_id: '999', total: '197' };
  const r = await post('jvzoo', { ...f, cverify: jvzV2(f, 'jvz-secret') });
  const key = await r.text(); assert.match(key, /^TSN-AGENCY-/); assert.equal(lic(key).tier, 'agency');
  assert.equal((await post('jvzoo', { ...f, transaction_id: 'T2', cverify: 'DEADBEEF' })).status, 403);
  const v1 = { ccustemail: 'v1@example.com', ccustname: 'Vee One', cprodtitle: 'TubeSniper AI', cproditem: '111', ctransaction: 'SALE', ctransreceipt: 'R1', ctransamount: '47' };
  const k1 = await (await post('jvzoo', { ...v1, cverify: jvzV1(v1, 'jvz-secret') })).text();
  assert.match(k1, /^TSN-PRO-/);
  // the v1 hash is sha1 of sorted values + secret, first 8, upper case
  const want = createHash('sha1').update(Object.keys(v1).sort().map(k => v1[k]).join('|') + '|jvz-secret').digest('hex').slice(0, 8).toUpperCase();
  assert.equal(jvzV1(v1, 'jvz-secret'), want);
  assert.equal(parse('jvzoo', { ...f, transaction_type: 'RFND' }).kind, 'refund');
});

test('switched off until the secret is set', async () => {
  delete process.env.WPLUS_SECURITY_KEY;
  assert.equal((await post('warriorplus', wp({ WP_SALEID: 's9' }))).status, 503);
  process.env.WPLUS_SECURITY_KEY = 'wp-secret';
});

test('a sale is sent to Lumora with buyer tags when the key is set', async () => {
  process.env.LUMORA_PURCHASE_KEY = 'pk'; process.env.LUMORA_BUYERS_SUBSCRIBE = '1';
  const real = globalThis.fetch, calls = [];
  globalThis.fetch = async (u, o) => { calls.push({ u: String(u), o }); return new Response('{"id":1}', { status: 200 }); };
  try {
    await post('warriorplus', wp({ WP_SALEID: 'lum1', WP_BUYER_EMAIL: 'lumora@example.com', WP_ITEM_NAME: 'TubeSniper AI Elite', WP_SALE_AMOUNT: '97' }));
  } finally { globalThis.fetch = real; delete process.env.LUMORA_PURCHASE_KEY; delete process.env.LUMORA_BUYERS_SUBSCRIBE; }
  const c = calls.find(x => x.u.endsWith('/wp-json/lumora/v1/purchases'));
  assert.ok(c, 'posted to Lumora');
  assert.equal(c.o.headers['x-lumora-purchase-key'], 'pk');
  const b = JSON.parse(c.o.body);
  assert.equal(b.tags, 'tubesniper-buyer,tubesniper-elite'); assert.equal(b.has_consent, true); assert.equal(b.email, 'lumora@example.com');
});
