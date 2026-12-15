// /api/license/:action
//   POST verify {key}                                   -> {ok, tier, owner}  (404 unknown key, 403 refunded)
//   POST issue  {owner_key, tier, count, email?, note?} -> {ok, keys[]}       owner only (manual sales, review copies)
//   POST revoke {owner_key, key}                        -> {ok}               owner only (refunds)
//   POST list   {owner_key}                             -> {ok, keys[]}       owner only
import { TIERS, normKey, isOwnerKey, newKey, licenseOf, json, store, limited } from './lib/core.mjs';

export default async (req, context) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204 });
  if (req.method !== 'POST') return json({ ok: false, error: 'Use POST.' }, 405);
  const action = String(context.params?.action || '').toLowerCase();
  let b; try { b = await req.json(); } catch (e) { return json({ ok: false, error: 'Send JSON.' }, 400); }
  const keys = store('tsn-licenses');

  if (action === 'verify') {
    if (await limited('verify', context.ip, 60)) return json({ ok: false, error: 'Too many tries. Wait an hour.' }, 429);
    const k = normKey(b.key);
    if (!k) return json({ ok: false, error: 'Paste your license key first.' }, 400);
    const raw = isOwnerKey(k) ? null : await keys.get(k, { type: 'json' }).catch(() => null);
    if (raw && /revok|refund/i.test(raw.status || '')) return json({ ok: false, error: 'This key was refunded or turned off.' }, 403);
    const lic = await licenseOf(k);
    if (!lic) return json({ ok: false, error: "That key wasn't found. Check it matches your purchase email." }, 404);
    return json({ ok: true, tier: lic.tier, owner: lic.owner, ...(lic.source ? { source: lic.source } : {}) });
  }

  if (!isOwnerKey(b.owner_key)) return json({ ok: false, error: 'Owner key required.' }, 403);
  if (action === 'issue') {
    const tier = String(b.tier || '').toLowerCase(), count = Math.min(50, Math.max(1, parseInt(b.count, 10) || 1));
    if (!TIERS.includes(tier)) return json({ ok: false, error: 'tier must be pro, elite or agency.' }, 400);
    const out = [];
    for (let i = 0; i < count; i++) {
      const k = newKey(tier);
      await keys.setJSON(k, { key: k, tier, status: 'active', email: b.email ? String(b.email).slice(0, 200) : null, note: b.note ? String(b.note).slice(0, 300) : null, created: new Date().toISOString() });
      out.push(k);
    }
    return json({ ok: true, tier, keys: out });
  }
  if (action === 'revoke') {
    const k = normKey(b.key), rec = await keys.get(k, { type: 'json' }).catch(() => null);
    if (!rec) return json({ ok: false, error: 'Key not found.' }, 404);
    rec.status = 'revoked'; rec.revoked = new Date().toISOString(); await keys.setJSON(k, rec);
    return json({ ok: true });
  }
  if (action === 'list') {
    const { blobs } = await keys.list(), out = [];
    for (const x of blobs.slice(0, 500)) { const r = await keys.get(x.key, { type: 'json' }).catch(() => null); if (r) out.push(r); }
    return json({ ok: true, keys: out.sort((a, c) => String(c.created).localeCompare(String(a.created))) });
  }
  return json({ ok: false, error: 'Unknown action.' }, 404);
};

export const config = { path: '/api/license/:action' };
