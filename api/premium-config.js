// Indique au client si le paiement en ligne est opérationnel (clés Stripe + stockage).
// Tant que ce n'est pas le cas, l'app reste en mode « offres à venir ».
import { stripeEnabled, kvEnabled } from './_premium.js';

export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    enabled: stripeEnabled() && kvEnabled(),
    mode: process.env.STRIPE_MODE || 'subscription',
  });
}
