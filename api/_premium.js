// Helpers partagés pour le paiement Premium (fichier _préfixé = NON routé par Vercel).
// Aucune dépendance npm : Stripe est appelé en REST, le stockage via Vercel KV REST
// (compatible Upstash), l'email via Resend REST. Tout est optionnel : si les variables
// d'environnement ne sont pas définies, les fonctions se comportent comme « non configuré ».
import crypto from 'crypto';

export function stripeEnabled() {
  return !!(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_PRICE_ID);
}

export function kvEnabled() {
  return !!((process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL)
    && (process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN));
}

// Exécute une commande Redis via l'API REST (Vercel KV / Upstash). cmd = tableau, ex.
// ['SET','lic:XXXX','{...}'] ou ['GET','lic:XXXX']. Retourne result, ou null si non configuré.
export async function kvCmd(cmd) {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const tok = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !tok) return null;
  const r = await fetch(url.replace(/\/$/, ''), {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok}`, 'content-type': 'application/json' },
    body: JSON.stringify(cmd),
  });
  if (!r.ok) throw new Error('kv ' + r.status);
  const j = await r.json();
  return j.result;
}

// Clé d'activation lisible, format OB-XXXX-XXXX-XXXX-XXXX (aléatoire cryptographique).
export function genKey() {
  const b = crypto.randomBytes(8).toString('hex').toUpperCase(); // 16 caractères
  return 'OB-' + b.slice(0, 4) + '-' + b.slice(4, 8) + '-' + b.slice(8, 12) + '-' + b.slice(12, 16);
}

// Vérifie la signature d'un webhook Stripe (schéma t=…,v1=… ; HMAC-SHA256 de `${t}.${payload}`).
export function verifyStripeSig(payload, sigHeader, secret) {
  if (!sigHeader || !secret) return false;
  const parts = {};
  String(sigHeader).split(',').forEach((kv) => {
    const i = kv.indexOf('=');
    if (i > 0) parts[kv.slice(0, i)] = kv.slice(i + 1);
  });
  const t = parts.t;
  const v1 = parts.v1;
  if (!t || !v1) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${t}.${payload}`, 'utf8').digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(v1);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Envoi (optionnel) de la clé par email via Resend. Silencieux si non configuré.
export async function sendKeyEmail(to, key) {
  const api = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM;
  if (!api || !from || !to) return;
  try {
    await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${api}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from,
        to,
        subject: 'Ta clé OptiBoussole Premium',
        html: `<p>Merci pour ton achat 🙏</p>
<p>Ta clé d'activation Premium :</p>
<p style="font-size:20px"><strong>${key}</strong></p>
<p>Saisis-la dans l'application (Réglages → « Passer à Premium / activer une clé »), sur chacun de tes appareils — web comme mobile.</p>
<p>— OptiBoussole</p>`,
      }),
    });
  } catch (_) { /* best-effort : l'échec d'email ne bloque pas l'achat (clé affichée aussi à l'écran) */ }
}

// Corps brut d'une requête (nécessaire pour la vérif de signature du webhook).
export function readRawBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => { data += c; });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}
