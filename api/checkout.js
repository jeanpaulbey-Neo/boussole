// Crée une session Stripe Checkout et renvoie son URL. Le produit, le prix et la
// récurrence (abonnement ou paiement unique) sont définis CÔTÉ STRIPE via STRIPE_PRICE_ID
// et STRIPE_MODE — rien n'est codé en dur ici. Appel Stripe en REST (aucune dépendance npm).
import { stripeEnabled } from './_premium.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.status(405).json({ error: 'method' }); return; }
  if (!stripeEnabled()) { res.status(503).json({ configured: false }); return; }

  const sk = process.env.STRIPE_SECRET_KEY;
  const price = process.env.STRIPE_PRICE_ID;
  const mode = process.env.STRIPE_MODE || 'subscription'; // 'subscription' ou 'payment'
  const site = (process.env.SITE_URL || 'https://optiboussole.fr').replace(/\/$/, '');

  const params = new URLSearchParams();
  params.append('mode', mode);
  params.append('line_items[0][price]', price);
  params.append('line_items[0][quantity]', '1');
  params.append('success_url', `${site}/merci?session_id={CHECKOUT_SESSION_ID}`);
  params.append('cancel_url', `${site}/?paiement=annule`);
  params.append('allow_promotion_codes', 'true');
  params.append('billing_address_collection', 'auto');
  // Collecte l'email pour pouvoir envoyer la clé d'activation.
  params.append('customer_creation', mode === 'payment' ? 'always' : 'if_required');

  try {
    const r = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${sk}`, 'content-type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
    });
    const data = await r.json();
    if (!r.ok) {
      res.status(502).json({ error: 'stripe', detail: (data.error && data.error.message) || '' });
      return;
    }
    res.status(200).json({ url: data.url });
  } catch (e) {
    res.status(502).json({ error: 'stripe_indisponible', detail: String(e).slice(0, 200) });
  }
}
