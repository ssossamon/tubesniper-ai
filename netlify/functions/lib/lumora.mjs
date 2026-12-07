// Sends contacts to Scott's Lumora Mail (scottsossamon.me), when its keys are set in Netlify:
//   LUMORA_URL             default https://scottsossamon.me
//   LUMORA_PURCHASE_KEY    Lumora → Sales → purchase webhook key   (buyers, via /lumora/v1/purchases)
//   LUMORA_COMPANION_KEY   Lumora → Social Media Groups → Companion connection key (leads, via /lumora/v1/companion/contacts)
//   LUMORA_BUYERS_SUBSCRIBE  "1" = buyers join the list (subscribed) so onboarding emails can start
// Never throws: a Lumora problem must not break a sale or a sign-up.
const base = () => (process.env.LUMORA_URL || 'https://scottsossamon.me').replace(/\/$/, '');
async function post(path, headers, body) {
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 6000);
    const r = await fetch(base() + '/wp-json/lumora/v1' + path, { method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
    clearTimeout(t);
    if (!r.ok) console.error('lumora', path, r.status, (await r.text()).slice(0, 200));
    return r.ok;
  } catch (e) { console.error('lumora', path, e.message); return false; }
}
export async function lumoraBuyer({ app, email, name, tier, product, amount, platform, sale }) {
  if (!process.env.LUMORA_PURCHASE_KEY) return false;
  return post('/purchases', { 'x-lumora-purchase-key': process.env.LUMORA_PURCHASE_KEY }, {
    email, first_name: String(name || '').split(' ')[0], product: product || app, amount: parseFloat(amount) || 0, platform, order_id: sale,
    has_consent: process.env.LUMORA_BUYERS_SUBSCRIBE === '1', tags: `${app}-buyer,${app}-${tier}`
  });
}
export async function lumoraLead({ email, tags }) {
  if (!process.env.LUMORA_COMPANION_KEY) return false;
  return post('/companion/contacts', { 'x-lumora-key': process.env.LUMORA_COMPANION_KEY }, { email, tags, has_consent: true });
}
