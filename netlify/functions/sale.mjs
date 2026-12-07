// /api/sale/:platform  — automatic key delivery for WarriorPlus and JVZoo
//
// Point BOTH the "Notification URL (IPN)" and the "Key Generation URL" of each TubeSniper offer at:
//   WarriorPlus: https://tubesniper-ai.netlify.app/api/sale/warriorplus
//   JVZoo:       https://tubesniper-ai.netlify.app/api/sale/jvzoo      (JVZIPN v1 or v2; "use output as key")
//
// Netlify settings this needs:
//   WPLUS_SECURITY_KEY  the Security Key from WarriorPlus account settings (sent as WP_SECURITYKEY)
//   JVZOO_SECRET_KEY    the Secret Key from JVZoo My Account -> Seller Settings
//   TSN_PRODUCTS        optional JSON mapping a product/item number to a plan, e.g. {"wso_abc123":"pro","412345":"elite"}
//                       (without it the plan is read from the product name: "Agency", "Elite", otherwise Pro)
//   RESEND_API_KEY      optional: emails the key to the buyer
//
// One key per buyer: a later purchase (an upgrade) raises the same key to the higher plan.
// A refund or chargeback removes only that purchase; the key drops to the best plan still paid for,
// or is turned off when nothing paid is left. The reply body is the key in plain text, which both
// platforms show to the buyer when the address is used as the key generation URL.
import { createHash, timingSafeEqual } from 'node:crypto';
import { TIERS, RANK, newKey, store, validEmail, esc, SITE, canEmail, sendEmail, normKey, limited } from './lib/core.mjs';
import { lumoraBuyer } from './lib/lumora.mjs';

const text = (body, status = 200) => new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
const sha1_8 = s => createHash('sha1').update(s, 'utf8').digest('hex').slice(0, 8).toUpperCase();
const same = (a, b) => { a = Buffer.from(String(a)); b = Buffer.from(String(b)); return a.length === b.length && timingSafeEqual(a, b); };
const PRICE = { pro: '$47', elite: '$97', agency: '$197' };

export function tierFor(productId, productName, amount) {
  try {
    const map = JSON.parse(process.env.TSN_PRODUCTS || '{}');
    const t = map[String(productId)];
    if (TIERS.includes(t)) return t;
  } catch (e) { /* bad JSON: fall through to the name */ }
  const n = String(productName || '').toLowerCase();
  if (/agency|white.?label|reseller/.test(n)) return 'agency';
  if (/elite|oto\s*1/.test(n)) return 'elite';
  if (/\bpro\b|front|fe\b|tubesniper/.test(n)) return 'pro';
  const a = parseFloat(amount) || 0;
  return a >= 150 ? 'agency' : a >= 80 ? 'elite' : 'pro';
}

// JVZoo v1: every posted field except cverify, sorted by name, joined with "|", then the secret
export function jvzV1(fields, secret) {
  const pop = Object.keys(fields).filter(k => k !== 'cverify').sort().map(k => fields[k]).join('|') + '|' + secret;
  return sha1_8(pop);
}
// JVZoo v2: paykey|customer_email|product_name|transaction_type|date| then the secret
export function jvzV2(f, secret) {
  return sha1_8([f.paykey, f.customer_email, f.product_name, f.transaction_type, f.date].map(x => x ?? '').join('|') + '|' + secret);
}

// -> {kind:'sale'|'refund'|'ignore', platform, sale, email, name, product, productName, amount}
export function parse(platform, f) {
  if (platform === 'warriorplus') {
    const a = String(f.WP_ACTION || '').toLowerCase();
    const kind = a === 'sale' || a === 'subscr_created' || a === 'subscr_completed' ? 'sale' : /refund|dispute|reversal|chargeback/.test(a) ? 'refund' : 'ignore';
    return { kind, platform, sale: String(f.WP_SALEID || f.WP_SALE || f.WP_TXNID || ''), email: String(f.WP_BUYER_EMAIL || ''), name: String(f.WP_BUYER_NAME || ''),
      product: String(f.WP_ITEM_NUMBER || ''), productName: String(f.WP_ITEM_NAME || ''), amount: f.WP_SALE_AMOUNT };
  }
  if ('transaction_type' in f) {                       // JVZIPN v2
    const t = String(f.transaction_type).toUpperCase();
    return { kind: t === 'SALE' ? 'sale' : t === 'RFND' ? 'refund' : 'ignore', platform, sale: String(f.transaction_id || '').replace(/-B\d+$/, ''), email: String(f.customer_email || ''),
      name: [f.customer_first_name, f.customer_last_name].filter(Boolean).join(' '), product: String(f.product_id || ''), productName: String(f.product_name || ''), amount: f.total };
  }
  const t = String(f.ctransaction || '').toUpperCase();   // JVZIPN v1
  return { kind: t === 'SALE' ? 'sale' : t === 'RFND' || t === 'CGBK' || t === 'INSF' ? 'refund' : 'ignore', platform, sale: String(f.ctransreceipt || ''), email: String(f.ccustemail || ''),
    name: String(f.ccustname || ''), product: String(f.cproditem || ''), productName: String(f.cprodtitle || ''), amount: f.ctransamount };
}

export function verify(platform, f) {
  if (platform === 'warriorplus') {
    const s = process.env.WPLUS_SECURITY_KEY;
    if (!s) return 'not-set';
    return f.WP_SECURITYKEY && same(f.WP_SECURITYKEY, s) ? 'ok' : 'bad';
  }
  const s = process.env.JVZOO_SECRET_KEY;
  if (!s) return 'not-set';
  if (!f.cverify) return 'bad';
  const want = 'transaction_type' in f ? jvzV2(f, s) : jvzV1(f, s);
  return same(String(f.cverify).toUpperCase(), want) ? 'ok' : 'bad';
}

const best = list => list.filter(p => p.status === 'paid').reduce((t, p) => (RANK[p.tier] > RANK[t] ? p.tier : t), 'free');

async function welcome(email, name, key, tier) {
  const app = SITE(), first = (name || '').split(' ')[0];
  await sendEmail({
    from: `TubeSniper AI <${process.env.KEYS_FROM_ADDRESS || 'keys@agentforge.scottsossamon.me'}>`, to: [email],
    subject: `Your TubeSniper AI ${tier[0].toUpperCase() + tier.slice(1)} key`,
    html: `<div style="font:16px/1.6 Arial,sans-serif;color:#0f172a;max-width:560px">
<p>${first ? 'Hi ' + esc(first) + ',' : 'Hi,'}</p><p>Thanks for getting <b>TubeSniper AI</b>. Your plan is <b>${esc(tier[0].toUpperCase() + tier.slice(1))}</b> and this is your license key:</p>
<p style="font:700 20px/1.4 monospace;background:#fff4ec;border:1px solid #ffd9c2;border-radius:10px;padding:12px 16px;letter-spacing:1px">${esc(key)}</p>
<ol><li>Open <a href="${app}" style="color:#f05a0a">${app.replace(/^https?:\/\//, '')}</a></li><li>Go to <b>Plans &amp; license</b>, paste the key and press <b>Activate</b>.</li><li>Install the free Chrome companion from <b>Chrome companion</b> in the menu. It reads the transcripts.</li></ol>
<p>If you buy an upgrade later, this same key moves up to the new plan.</p>
<p style="font-size:13px;color:#64748b">Keep this email. Questions? Reply to your WarriorPlus or JVZoo receipt.<br>TubeSniper AI · 3214 Grand Teton, Middleburg, FL 32068</p></div>`,
    text: `Thanks for getting TubeSniper AI. Your plan: ${tier}. Your license key: ${key}\n\nOpen ${app}, go to Plans & license, paste the key and press Activate.\nIf you buy an upgrade later, this same key moves up to the new plan.`
  });
}

// "Lost your key?" — emails the key to a buyer's purchase address. The reply never says whether the address bought.
async function resend(req, context) {
  const cors = { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  if (req.method !== 'POST') return new Response('{"ok":false}', { status: 405, headers: cors });
  let b = {}; try { b = await req.json(); } catch (e) {}
  const email = String(b.email || '').trim().toLowerCase();
  if (!validEmail(email)) return new Response(JSON.stringify({ ok: false, error: 'Enter the email you bought with.' }), { status: 400, headers: cors });
  if (!canEmail()) return new Response(JSON.stringify({ ok: false, error: 'Key emails are not switched on yet. Your key is on your WarriorPlus or JVZoo purchase page and receipt.' }), { status: 503, headers: cors });
  if (await limited('resend', email + '|' + (context.ip || ''), 3)) return new Response(JSON.stringify({ ok: false, error: 'Too many tries. Wait an hour.' }), { status: 429, headers: cors });
  const buyer = await store('tsn-buyers').get(createHash('sha256').update(email).digest('hex').slice(0, 32), { type: 'json' }).catch(() => null);
  const rec = buyer ? await store('tsn-licenses').get(buyer.key, { type: 'json' }).catch(() => null) : null;
  if (rec && rec.status === 'active') { try { await welcome(email, '', rec.key, rec.tier); } catch (e) { console.error('resend failed', e.message); } }
  return new Response(JSON.stringify({ ok: true, message: 'If that email bought TubeSniper AI, the key is on its way. Check spam too.' }), { headers: cors });
}

export default async (req, context) => {
  const platform = String(context.params?.platform || '').toLowerCase();
  if (platform === 'resend') return resend(req, context);
  if (!['warriorplus', 'jvzoo'].includes(platform)) return text('Unknown platform.', 404);
  if (req.method === 'GET') return text('TubeSniper AI key delivery for ' + platform + ' is ready. ' + (platform === 'warriorplus' ? (process.env.WPLUS_SECURITY_KEY ? 'Security key: set.' : 'Security key: NOT set yet.') : (process.env.JVZOO_SECRET_KEY ? 'Secret key: set.' : 'Secret key: NOT set yet.')));
  if (req.method !== 'POST') return text('Use POST.', 405);

  let f = {};
  const ct = req.headers.get('content-type') || '';
  try {
    if (ct.includes('application/json')) f = await req.json();
    else for (const [k, v] of new URLSearchParams(await req.text())) f[k] = v;
  } catch (e) { return text('Bad request.', 400); }

  const v = verify(platform, f);
  if (v === 'not-set') return text('Key delivery is not switched on yet.', 503);
  if (v !== 'ok') return text('Not verified.', 403);

  const s = parse(platform, f);
  if (s.kind === 'ignore') return text('OK');
  const email = s.email.trim().toLowerCase();
  if (!s.sale) return text('Missing sale id.', 400);
  const sales = store('tsn-sales'), keys = store('tsn-licenses'), buyers = store('tsn-buyers');
  const saleKey = platform + '/' + s.sale.replace(/[^\w.-]/g, '').slice(0, 80);
  const prior = await sales.get(saleKey, { type: 'json' }).catch(() => null);

  if (s.kind === 'refund') {
    if (!prior) return text('OK');
    const rec = await keys.get(prior.key, { type: 'json' }).catch(() => null);
    if (rec) {
      (rec.purchases || []).forEach(p => { if (p.sale === saleKey) { p.status = 'refunded'; p.refunded = new Date().toISOString(); } });
      const t = best(rec.purchases || []);
      if (t === 'free') { rec.status = 'refunded'; rec.revoked = new Date().toISOString(); } else rec.tier = t;
      await keys.setJSON(prior.key, rec);
    }
    prior.status = 'refunded'; await sales.setJSON(saleKey, prior);
    return text('OK');
  }

  // a sale; the same notification can arrive more than once (IPN + key generation, retries)
  if (prior) return text(prior.key);
  if (!validEmail(email)) return text('Missing buyer email.', 400);
  const tier = tierFor(s.product, s.productName, s.amount);
  const buyerId = createHash('sha256').update(email).digest('hex').slice(0, 32);
  const buyer = await buyers.get(buyerId, { type: 'json' }).catch(() => null);
  let key = buyer && buyer.key, rec = key ? await keys.get(key, { type: 'json' }).catch(() => null) : null;
  if (!rec) { key = newKey(tier); rec = { key, tier, status: 'active', email, note: platform + ' sale', created: new Date().toISOString(), purchases: [] }; }
  const purchase = { sale: saleKey, platform, product: s.product.slice(0, 60), productName: s.productName.slice(0, 120), tier, amount: String(s.amount || ''), status: 'paid', date: new Date().toISOString() };
  rec.purchases = (rec.purchases || []).concat(purchase);
  rec.tier = best(rec.purchases); rec.status = 'active'; delete rec.revoked;
  await keys.setJSON(key, rec);
  await sales.setJSON(saleKey, { key, email, tier, status: 'paid', date: purchase.date });
  await buyers.setJSON(buyerId, { key, email, updated: purchase.date });
  if (canEmail()) { try { await welcome(email, s.name, key, rec.tier); } catch (e) { console.error('welcome email failed', e.message); } }
  await lumoraBuyer({ app: 'tubesniper', email, name: s.name, tier, product: s.productName || 'TubeSniper AI', amount: s.amount, platform, sale: s.sale });
  return text(normKey(key));
};

export const config = { path: '/api/sale/:platform' };
