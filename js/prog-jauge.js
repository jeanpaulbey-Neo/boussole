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

async function chargerDonnees() {
  if (!dataCache) { try { dataCache = await loadData(); } catch (_) { dataCache = null; } }
  return dataCache;
}

const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();

// Tags de ciblage dérivés du profil (vocabulaire partagé avec le champ `concerne` des
// données). Sert à personnaliser l'écran « Ce qui change » : une mesure dont le ciblage
// ne recoupe pas le profil est reléguée et grisée (ex. mesure retraités pour un salarié).
function tagsProfil(p) {
  const t = new Set(['tous']);
  if (!p) return t;
  if (p.estImposable === 'OUI' || p.estImposable === 'INCONNU') t.add('imposable');
  if (p.statut === 'RETRAITE') t.add('retraite');
  if (p.statut === 'SANS_EMPLOI' || p.estImposable === 'NON'
      || p.revenuMensuelFoyer === '<1500' || p.revenuMensuelFoyer === '1500-2500') t.add('aides');
  if (p.emploiDomicile === 'OUI' || p.emploiDomicile === 'POSSIBLE') t.add('emploi_domicile');
  if (p.logement === 'PROPRIO_BAILLEUR') t.add('immobilier_locatif');
  if (p.revenuMensuelFoyer === '>6000') t.add('hauts_revenus');
  return t;
}

function ajouteChip(card, texte, couleur) {
  if (card.dataset.persoChip === '1') return;
  const chip = document.createElement('div');
  chip.style.cssText = `font-size:11.5px;font-weight:600;color:${couleur};margin-bottom:6px`;
  chip.textContent = texte;
  card.insertBefore(chip, card.firstChild);
  card.dataset.persoChip = '1';
}

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const euroSigne = (n) => (n >= 0 ? '+' : '−') + Math.abs(Math.round(n)).toLocaleString('fr-FR') + ' €';
const tronque = (s, n) => { s = String(s || ''); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };

// Carte « verdict » : met en avant, de façon ÉQUILIBRÉE et NEUTRE, la mesure chiffrée la
// plus favorable ET la plus coûteuse pour l'utilisateur (avec source + provenance). On ne
// classe pas les forces entre elles et on ne recommande rien : on éclaire les deux extrêmes
// du chiffre héro. N'affiche que ce qui est réellement chiffré (jamais de montant inventé).
function construireVerdict(mesures, profile, params, echelle) {
  const provEmoji = (code) => {
    const e = (echelle || []).find((x) => x.code === code);
    return e ? e.emoji : '•';
  };
  const chiffrees = [];
  (mesures || []).forEach((m) => {
    let r;
    try { r = impactMesure(m, profile, params); } catch (_) { return; }
    if (!r || (r.etat !== 'CHIFFRE' && r.etat !== 'FOURCHETTE')) return;
    const mid = ((r.min || 0) + (r.max || 0)) / 2;
    if (!isFinite(mid) || Math.round(mid) === 0) return;
    chiffrees.push({ mid, m });
  });
  if (!chiffrees.length) return null;

  const gains = chiffrees.filter((x) => x.mid > 0).sort((a, b) => b.mid - a.mid);
  const couts = chiffrees.filter((x) => x.mid < 0).sort((a, b) => a.mid - b.mid);
  const best = gains[0] || null;
  const worst = couts[0] || null;
  if (!best && !worst) return null;

  const ligne = (x, couleur, picto) => {
    if (!x) return '';
    const m = x.m;
    return `<div style="display:flex;gap:10px;align-items:baseline;margin-top:6px">
      <span style="flex:0 0 auto;font-weight:700;color:${couleur};white-space:nowrap">${picto} ${euroSigne(x.mid)}<span style="font-weight:400;font-size:11px"> /an</span></span>
      <span style="min-width:0;font-size:12.5px;color:var(--ink-soft)">${provEmoji(m.provenance)} <strong>${esc(m.source)}</strong> — ${esc(tronque(m.mesure, 90))}</span>
    </div>`;
  };

  const div = document.createElement('div');
  div.id = 'prog-verdict';
  div.style.margin = '0 0 12px';
  div.innerHTML = `<div style="background:var(--surface-2);border:1px solid var(--border);border-radius:12px;padding:12px 14px">
    <div style="font-size:12px;font-weight:600;color:var(--ink);letter-spacing:.02em">Ce qui pèse le plus pour toi (parmi les mesures chiffrées)</div>
    ${ligne(best, '#0f6e56', '✅')}
    ${ligne(worst, '#a32d2d', '⚠️')}
    <p style="font-size:11px;color:var(--ink-mute);margin:8px 0 0">Les deux extrêmes de ton impact chiffré — ni classement des forces, ni recommandation de vote.</p>
  </div>`;
  return div;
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
    const d = await chargerDonnees();
    if (!d) return;
    const mesures = (d && d.programmes && d.programmes.mesures) || [];
    if (!mesures.length) return;
    // Le rendu a pu changer pendant l'await : on revérifie.
    const cta2 = ctaProgrammes();
    if (!cta2 || document.getElementById('prog-jauge')) return;
    const profil = lireProfil();
    const echelle = (d.programmes && d.programmes.echelle_provenance) || [];
    // Carte « verdict » (au-dessus du CTA) + jauge de complétude (sous le CTA).
    if (!document.getElementById('prog-verdict')) {
      const verdict = construireVerdict(mesures, profil, d.fiscalParams, echelle);
      if (verdict) cta2.insertAdjacentElement('beforebegin', verdict);
    }
    const jauge = construireJauge(mesures, profil, d.fiscalParams);
    if (jauge) cta2.insertAdjacentElement('afterend', jauge);
  } catch (_) { /* best-effort : silence */ }
}

// Repère la liste de cartes de l'écran « Ce qui change » (prospective), ou null.
function prospListe() {
  const app = document.getElementById('app');
  if (!app) return null;
  const fresh = [...app.querySelectorAll('.freshness')].find((n) => /Prospective/.test(n.textContent || ''));
  if (!fresh) return null;
  const scroll = fresh.closest('.scroll') || app;
  return scroll.querySelector('.niche-list');
}

// Personnalise « Ce qui change » : marque « Concerne ton profil » les mesures pertinentes,
// grise et relègue en bas celles dont le ciblage ne recoupe pas le profil (ex. mesure
// retraités pour un salarié). N'enlève rien : tout reste lisible, par souci de transparence.
async function majProspective() {
  try {
    const liste = prospListe();
    if (!liste || liste.dataset.perso === '1') return;
    const d = await chargerDonnees();
    if (!d) return;
    const liste2 = prospListe();
    if (!liste2 || liste2.dataset.perso === '1') return;
    const items = (d.prospective && d.prospective.items) || [];
    if (!items.length) return;
    const parTitre = {};
    items.forEach((it) => { parTitre[norm(it.titre)] = it; });
    const tags = tagsProfil(lireProfil());
    const nonConcerne = [];
    [...liste2.querySelectorAll('.niche-card')].forEach((card) => {
      const h = card.querySelector('h3');
      if (!h) return;
      const it = parTitre[norm(h.textContent)];
      if (!it || !Array.isArray(it.concerne)) return;
      const concerne = it.concerne.includes('tous') || it.concerne.some((c) => tags.has(c));
      if (concerne) {
        if (it.concerne.some((c) => c !== 'tous' && tags.has(c))) ajouteChip(card, '⬤ Concerne ton profil', '#0f6e56');
      } else {
        card.style.opacity = '.6';
        ajouteChip(card, 'Ne te concerne probablement pas', 'var(--ink-mute)');
        nonConcerne.push(card);
      }
    });
    nonConcerne.forEach((c) => liste2.appendChild(c)); // reléguer en bas, ordre conservé
    liste2.dataset.perso = '1';
  } catch (_) { /* best-effort : silence */ }
}

function demarrer() {
  const app = document.getElementById('app');
  if (!app) return;
  const obs = new MutationObserver(() => { majJauge(); majProspective(); });
  obs.observe(app, { childList: true, subtree: true });
  majJauge(); majProspective(); // cas où un écran est déjà rendu
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', demarrer);
} else {
  demarrer();
}
