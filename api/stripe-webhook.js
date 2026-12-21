// Webhook Stripe : à l'achat réussi, génère une clé d'activation, la stocke (KV), l'associe
// à la session (pour /merci) et à l'abonnement (pour le cycle de vie), puis l'envoie par email
// (si Resend configuré). À la résiliation/suspension d'un abonnement, désactive la clé.
// La signature est vérifiée (corps BRUT requis → bodyParser désactivé).
import { verifyStripeSig, kvCmd, kvEnabled, genKey, sendKeyEmail, readRawBody } from './_premium.js';

export const config = { api: { bodyParser: false } };

export default async function handler(req, res) {
  if (req.method !== 'POST') { res.status(405).json({ error: 'method' }); return; }
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  const raw = await readRawBody(req);
  const sig = req.headers['stripe-signature'];
  if (!verifyStripeSig(raw, sig, secret)) { res.status(400).json({ error: 'signature' }); return; }

  let event;
  try { event = JSON.parse(raw); } catch (_) { res.status(400).json({ error: 'payload' }); return; }

  // Si le stockage n'est pas configuré, on accuse réception sans rien faire.
  if (!kvEnabled()) { res.status(200).json({ received: true, stored: false }); return; }

  try {
    if (event.type === 'checkout.session.completed') {
      const s = event.data.object;
      const key = genKey();
      const lic = {
        active: true,
        email: (s.customer_details && s.customer_details.email) || s.customer_email || null,
        mode: s.mode || null,
        customer: s.customer || null,
        subscription: s.subscription || null,
        created: Date.now(),
      };
      await kvCmd(['SET', 'lic:' + key, JSON.stringify(lic)]);
      // Association session → clé (30 jours suffisent pour la page de remerciement).
      await kvCmd(['SET', 'sess:' + s.id, key, 'EX', 2592000]);
      if (s.subscription) await kvCmd(['SET', 'sub:' + s.subscription, key]);
      await sendKeyEmail(lic.email, key);
    } else if (event.type === 'customer.subscription.deleted' || event.type === 'customer.subscription.updated') {
      const sub = event.data.object;
      const key = await kvCmd(['GET', 'sub:' + sub.id]);
      if (key) {
        const raw2 = await kvCmd(['GET', 'lic:' + key]);
        if (raw2) {
          const lic = JSON.parse(raw2);
          lic.active = (sub.status === 'active' || sub.status === 'trialing');
          await kvCmd(['SET', 'lic:' + key, JSON.stringify(lic)]);
        }
      }
    }
    res.status(200).json({ received: true });
  } catch (e) {
    // 500 → Stripe réessaiera (utile si le stockage est momentanément indisponible).
    res.status(500).json({ error: 'traitement', detail: String(e).slice(0, 200) });
  }
}
