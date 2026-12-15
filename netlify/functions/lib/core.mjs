// TubeSniper AI shared server code: license keys, storage, email, small helpers.
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { getStore } from '@netlify/blobs';

export const TIERS = ['pro', 'elite', 'agency'];
export const RANK = { free: 0, pro: 1, elite: 2, agency: 3 };
// Scott's universal Sniper owner key: only its SHA-256 (of the trimmed, uppercased key) is kept, in the
// team-wide Netlify setting SNIPER_OWNER_KEY_SHA256, so one key unlocks every Sniper app.
export const OWNER_SHA256 = String(process.env.SNIPER_OWNER_KEY_SHA256 || '').trim().toLowerCase();

export const normKey = k => String(k || '').trim().toUpperCase();
export const sha256 = s => createHash('sha256').update(String(s), 'utf8').digest('hex');
export const isOwnerKey = k => !!k && /^[0-9a-f]{64}$/.test(OWNER_SHA256) && sha256(normKey(k)) === OWNER_SHA256;
export const token = () => randomBytes(16).toString('hex');
let storeFactory = name => getStore({ name, consistency: 'strong' });
export const store = name => storeFactory(name);
export const setStoreFactory = f => { storeFactory = f; };   // tests only

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const block = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
export function newKey(tier) { if (!TIERS.includes(tier)) throw new Error('Unknown plan'); return `TSN-${tier.toUpperCase()}-${block()}-${block()}`; }

// -> { tier, owner } for a key, or null
export async function licenseOf(key) {
  const k = normKey(key);
  if (!k) return null;
  if (isOwnerKey(k)) return { tier: 'agency', owner: true };
  if (k.startsWith('SUITE-')) { const tier = await suiteSniper(k); return tier ? { tier, owner: false, source: 'sniper-suite' } : null; }
  if (!/^[A-Z0-9-]{6,64}$/.test(k)) return null;
  const rec = await store('tsn-licenses').get(k, { type: 'json' }).catch(() => null);
  if (!rec || /revok|refund/i.test(rec.status || '')) return null;
  return { tier: TIERS.includes(rec.tier) ? rec.tier : 'pro', owner: false };
}

// Sniper Suite keys (SUITE-...) sold in the Sniper Apps Store (StoreSniper on scottsossamon.me). The store says
// whether the key is active and which plans it holds: "suite-agency" -> agency, "suite" -> elite. Answers are cached
// for 12 hours (a "no" for 10 minutes); if the store can't be reached, the last good answer keeps working.
export const SUITE_PRODUCT = 'sniper-suite';
export async function suiteSniper(key) {
  const k = normKey(key);
  if (process.env.STORESNIPER_OFF === '1' || !k.startsWith('SUITE-')) return '';
  const base = String(process.env.STORESNIPER_URL || 'https://scottsossamon.me').replace(/\/+$/, '');
  const cache = store('tsn-storesniper'), cacheKey = sha256(k).slice(0, 40);
  const cached = await cache.get(cacheKey, { type: 'json' }).catch(() => null);
  const good = c => (c && TIERS.includes(c.tier) ? c.tier : '');
  if (cached && Date.now() - cached.at < (cached.tier ? 12 * 3600e3 : 10 * 60e3)) return good(cached);
  let j = null, status = 0;
  try {
    const r = await fetch(base + '/wp-json/storesniper/v1/license/validate', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ license_key: k, product: SUITE_PRODUCT }), signal: AbortSignal.timeout(8000),
    });
    status = r.status; j = await r.json().catch(() => null);
  } catch {}
  if (!j || typeof j.success !== 'boolean' || status === 429 || status >= 500 || j.code === 'rate_limited') return good(cached);
  let tier = '';
  if (j.success && (!j.license || !j.license.status || j.license.status === 'active')) {
    const plans = Array.isArray(j.license && j.license.plans) ? j.license.plans : [];
    tier = plans.includes('suite-agency') ? 'agency' : 'elite';
  }
  await cache.setJSON(cacheKey, { tier, at: Date.now() }).catch(() => {});
  return tier;
}

export const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' };
export const json = (body, status = 200, cors = false) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...(cors ? CORS : {}) }
});
export const validEmail = e => /^[^\s@<>"',;]{1,64}@[^\s@<>"',;]{1,190}\.[a-z]{2,24}$/i.test(e);
export const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const SITE = () => (process.env.URL || 'https://tubesniper-ai.netlify.app').replace(/\/$/, '');

// public https addresses only (no local or private networks)
export function safeUrl(u) {
  let x; try { x = new URL(u); } catch (e) { return null; }
  if (x.protocol !== 'https:' && x.protocol !== 'http:') return null;
  const h = x.hostname.toLowerCase();
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || /^(127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h) || h.includes(':') || h === 'metadata.google.internal') return null;
  if (x.port && !['80', '443'].includes(x.port)) return null;
  return x;
}

// hourly limit per key (IP, extension...)
export async function limited(bucket, id, max) {
  if (!id) return false;
  const s = store('tsn-ratelimit'), k = bucket + '-' + sha256(id).slice(0, 24), now = Date.now();
  const r = (await s.get(k, { type: 'json' }).catch(() => null)) || { n: 0, t: now };
  if (now - r.t > 3600e3) { r.n = 0; r.t = now; }
  r.n++; await s.setJSON(k, r).catch(() => {});
  return r.n > max;
}

export const canEmail = () => !!process.env.RESEND_API_KEY;
export async function sendEmail(msg) {
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(msg)
  });
  if (!r.ok) throw new Error('Resend ' + r.status + ' ' + (await r.text()).slice(0, 200));
}
