// OptiBoussole — Jauge de complétude de l'écran « Programmes & moi ».
//
// Module d'enrichissement au runtime (même principe que a11y.js) : il n'altère pas
// app.js. Il observe le rendu de l'app et, quand l'écran « Programmes & moi » est
// affiché, insère sous le CTA une petite barre de progression indiquant combien de
// mesures sont déjà chiffrées pour le profil et quels champs renseigner pour en
// débloquer d'autres. S'il échoue, l'app continue de fonctionner normalement.
//
// Éthique « aucun montant inventé » : on ne compte que l'état renvoyé par le moteur
// (impact.js). Le qualitatif (jamais chiffrable) est exclu du dénominateur ; « hors
// cible » compte comme résolu (on connaît la réponse : la mesure ne te concerne pas).

import { impactMesure } from './impact.js';
import { loadData } from './data.js';

let dataCache = null;

// Types d'impact qui peuvent produire un montant en € (cf. impact.js). Le dénominateur
// de la jauge se base sur CES types uniquement, indépendamment des données du profil :
// ainsi le total « X/N » reste STABLE quand on complète le profil (les mesures seulement
// qualitatives — patrimoine, succession, âge de départ, gel d'aides — ne faussent pas le
// compte, même quand elles réclament une info).
const TYPES_CHIFFRABLES = new Set([
  'ir_bareme_indexation', 'tva_energie', 'pension_minimum',
  'abattement_pension_plafond', 'flat_tax_suppression',
]);
const LABEL_AVIS = 'ton avis d\'impôt';

function lireProfil() {
  try { return JSON.parse(localStorage.getItem('boussole.profile')) || {}; } catch (_) { return {}; }
}

function construireJauge(mesures, profile, params) {
  // Dénominateur FIXE : mesures dont le type peut donner un €, quel que soit le profil.
  const chiffrables = (mesures || []).filter((m) => m && m.impact && TYPES_CHIFFRABLES.has(m.impact.type));
  const total = chiffrables.length;
  if (!total) return null;

  let resolu = 0;
  const manquants = {}; // label -> nb de mesures qui l'attendent
  chiffrables.forEach((m) => {
    let r;
    try { r = impactMesure(m, profile, params); } catch (_) { return; }
    if (!r) return;
    if (r.etat === 'MANQUE') {
      (r.manque || []).forEach((x) => {
        if (!x) return;
        const label = x.label || (x.champ === '_avis' ? LABEL_AVIS : null);
        if (label) manquants[label] = (manquants[label] || 0) + 1;
      });
    } else {
      resolu++; // CHIFFRE / FOURCHETTE / HORS_CIBLE : on a une réponse pour toi
    }
  });
  const pending = total - resolu;
  const pct = Math.round((resolu / total) * 100);
  const tops = Object.entries(manquants).sort((a, b) => b[1] - a[1]).slice(0, 3).map((e) => e[0]);
  let phrase;
  if (pending === 0) {
    phrase = 'Toutes les mesures chiffrables le sont pour ton profil ✓';
  } else {
    const champs = tops.length ? ` Renseigne ${tops.join(', ')} pour en débloquer ${pending} de plus.` : '';
    phrase = `<strong>${resolu}/${total}</strong> mesure${total > 1 ? 's' : ''} chiffrée${resolu > 1 ? 's' : ''} pour ton profil.${champs}`;
  }
  const div = document.createElement('div');
  div.id = 'prog-jauge';
  div.style.margin = '0 0 12px';
  div.innerHTML = `
    <div style="height:7px;background:var(--surface-2);border:1px solid var(--border);border-radius:99px;overflow:hidden;margin-bottom:6px">
      <div style="height:100%;width:${pct}%;background:#1d9e75;border-radius:99px;transition:width .4s"></div>
    </div>
    <p style="font-size:12.5px;color:var(--ink-soft);margin:0">📊 ${phrase}</p>`;
  return div;
}

// Repère l'écran « Programmes & moi » et renvoie le bouton CTA « Compléter mon profil »
// (sous lequel insérer la jauge), ou null si on n'est pas sur cet écran.
function ctaProgrammes() {
  const app = document.getElementById('app');
  if (!app) return null;
  const fresh = [...app.querySelectorAll('.freshness')].find((n) => /Programmes\s*2027/.test(n.textContent || ''));
  if (!fresh) return null;
  const scroll = fresh.closest('.scroll') || app;
  return scroll.querySelector('button[data-go="profil-plus"]');
}

async function majJauge() {
  try {
    const cta = ctaProgrammes();
    if (!cta) return; // pas sur l'écran Programmes
    if (document.getElementById('prog-jauge')) return; // déjà posée pour ce rendu
    if (!dataCache) dataCache = await loadData();
    const d = dataCache;
    const mesures = (d && d.programmes && d.programmes.mesures) || [];
    if (!mesures.length) return;
    // Le rendu a pu changer pendant l'await : on revérifie.
    const cta2 = ctaProgrammes();
    if (!cta2 || document.getElementById('prog-jauge')) return;
    const jauge = construireJauge(mesures, lireProfil(), d.fiscalParams);
    if (jauge) cta2.insertAdjacentElement('afterend', jauge);
  } catch (_) { /* best-effort : silence */ }
}

function demarrer() {
  const app = document.getElementById('app');
  if (!app) return;
  const obs = new MutationObserver(() => { majJauge(); });
  obs.observe(app, { childList: true, subtree: true });
  majJauge(); // cas où l'écran est déjà rendu
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', demarrer);
} else {
  demarrer();
}
