// Gestion des clés d'activation Premium.
//  - GET  ?session_id=…  : après paiement, récupère la clé générée pour cette session
//    (utilisé par la page /merci). Renvoie {pending:true} si le webhook n'a pas encore écrit.
//  - POST {key}          : valide une clé sur n'importe quel appareil → {valid:true/false}.
// Stockage : Vercel KV. Si non configuré → {configured:false}.
import { kvEnabled, kvCmd } from './_premium.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'GET') {
    const sid = (req.query && (req.query.session_id || req.query.session)) || '';
    if (!sid) { res.status(400).json({ error: 'session_id requis' }); return; }
    if (!kvEnabled()) { res.status(200).json({ valid: false, configured: false }); return; }
    try {
      const key = await kvCmd(['GET', 'sess:' + sid]);
      if (!key) { res.status(200).json({ pending: true }); return; }
      res.status(200).json({ valid: true, key });
    } catch (_) { res.status(200).json({ valid: false }); }
    return;
  }

  if (req.method === 'POST') {
    let body = {};
    try { body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {}); } catch (_) {}
    const key = String(body.key || '').trim().toUpperCase();
    if (!key) { res.status(400).json({ error: 'cle requise' }); return; }
    if (!kvEnabled()) { res.status(200).json({ valid: false, configured: false }); return; }
    try {
      const raw = await kvCmd(['GET', 'lic:' + key]);
      if (!raw) { res.status(200).json({ valid: false }); return; }
      const lic = JSON.parse(raw);
      res.status(200).json({ valid: lic.active === true, mode: lic.mode || null });
    } catch (_) { res.status(200).json({ valid: false }); }
    return;
  }

  res.status(405).json({ error: 'method' });
}
