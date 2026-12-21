// Moteur d'impact « programmes sur moi » — approche MIXTE et HONNÊTE.
// Pour chaque mesure (programmes-2027.json → champ `impact`), on renvoie :
//   etat : 'CHIFFRE' (€ net/an, min=max) | 'FOURCHETTE' (min≠max) | 'MANQUE' (il faut une
//          info du profil) | 'HORS_CIBLE' (ne te concerne pas) | 'QUALITATIF' (effet réel
//          mais non chiffrable proprement).
//   min, max : € par an, SIGNÉS (+ = tu gagnes / paies moins, − = ça te coûte).
//   manque : [{champ,label,hint}] — infos à renseigner pour chiffrer CETTE mesure.
//   note : phrase d'explication.
// Règle d'or (philosophie de l'app) : on ne sort un € que lorsque le calcul est solide
// (TVA énergie avec ta facture, minimum de pension, flat tax avec tes revenus du capital,
// barème IR via le vrai calcul). Sinon : MANQUE (on demande) ou QUALITATIF (on explique),
// jamais un chiffre inventé.
import { estimeTMI, calcIR } from './engine.js';

const PS_CAPITAL = 0.172; // prélèvements sociaux sur les revenus du capital

// Champs de profil « essentiels » ajoutés pour l'impact (tous optionnels).
export const CHAMPS_IMPACT = {
  age: { label: 'Ton âge', hint: 'pour les mesures retraite', unit: 'ans' },
  pensionsAnnuelles: { label: 'Pensions de retraite (par an)', hint: 'si tu es retraité', unit: '€' },
  patrimoineImmobilierNet: { label: 'Patrimoine immobilier net', hint: 'biens − crédits', unit: '€' },
  patrimoineFinancier: { label: 'Patrimoine financier', hint: 'placements, hors résidence', unit: '€' },
  revenusCapitalAnnuels: { label: 'Revenus de placements (par an)', hint: 'dividendes, intérêts, plus-values', unit: '€' },
  factureEnergieAnnuelle: { label: "Facture d'énergie (par an)", hint: 'électricité + gaz', unit: '€' },
  successionAttendue: { label: 'Héritage attendu (ordre de grandeur)', hint: 'facultatif', unit: '€' },
};

const num = (v) => (typeof v === 'number' && isFinite(v) ? v : (v != null && v !== '' && isFinite(Number(v)) ? Number(v) : null));
const aChamp = (p, k) => num(p && p[k]) != null && num(p[k]) > 0;
const estRenseigne = (p, k) => num(p && p[k]) != null; // clé présente et finie (0 compris) = réponse donnée

function manque(champs) {
  return { etat: 'MANQUE', manque: champs.map((c) => ({ champ: c, ...CHAMPS_IMPACT[c] })) };
}

// Barème « modifié » : copie des tranches avec un facteur d'indexation.
function baremeIndexe(params, taux) {
  const b = params.bareme_ir;
  return {
    bareme_ir: {
      tranches: b.tranches.map((t) => ({ plafond: t.plafond === null ? null : Math.round(t.plafond * (1 + taux)), taux: t.taux })),
    },
  };
}

function partsDe(p) {
  if (typeof p.nombrePartsExact === 'number') return p.nombrePartsExact;
  const base = p.situationFamiliale === 'COUPLE' ? 2 : 1;
  const n = Math.max(0, Number(p.nbCharges) || 0);
  let parts = base + Math.min(n, 2) * 0.5 + Math.max(0, n - 2);
  if (p.situationFamiliale === 'PARENT_ISOLE' && n >= 1) parts += 0.5;
  return parts;
}

// Calcule l'impact d'UNE mesure pour le profil. `params` = fiscalParams.
export function impactMesure(mesure, profile, params) {
  const imp = mesure && mesure.impact;
  const p = profile || {};
  if (!imp || !imp.type || imp.type === 'qualitatif') {
    return { etat: 'QUALITATIF', note: (imp && imp.note) || 'Effet réel mais non chiffrable sur ton profil.' };
  }
  const tmi = estimeTMI(p);

  switch (imp.type) {
    // Indexation du barème IR (ex. +2,1 %) : économie vs un barème gelé, calcul exact.
    case 'ir_bareme_indexation': {
      if (typeof p.revenuNetImposableExact !== 'number') {
        return manque(['_avis']);
      }
      const parts = partsDe(p);
      const irActuel = calcIR(p.revenuNetImposableExact, parts, params);
      const irIndexe = calcIR(p.revenuNetImposableExact, parts, baremeIndexe(params, imp.taux || 0));
      const gain = Math.max(0, irActuel - irIndexe); // indexer réduit l'impôt vs gel
      return gain >= 1
        ? { etat: 'CHIFFRE', min: gain, max: gain, note: `Indexation ${Math.round((imp.taux || 0) * 1000) / 10} % : ${gain} € d'impôt en moins qu'avec un gel.` }
        : { etat: 'HORS_CIBLE', note: 'Tu n\'es pas (ou peu) imposable : l\'indexation ne change quasiment rien pour toi.' };
    }

    // Baisse de TVA sur l'énergie (ex. 20 % → 5,5 %) : calcul à partir de ta facture TTC.
    case 'tva_energie': {
      if (!estRenseigne(p, 'factureEnergieAnnuelle')) return manque(['factureEnergieAnnuelle']);
      const f = num(p.factureEnergieAnnuelle);
      if (f <= 0) return { etat: 'HORS_CIBLE', note: "Aucune facture d'énergie renseignée : rien à chiffrer pour cette mesure." };
      const de = imp.deTaux ?? 0.20;
      const a = imp.aTaux ?? 0.055;
      const ht = f / (1 + de);
      const gain = Math.round(f - ht * (1 + a));
      return { etat: 'CHIFFRE', min: gain, max: gain, note: `TVA énergie ${Math.round(de * 100)} % → ${Math.round(a * 1000) / 10} % : ~${gain} €/an sur ta facture.` };
    }

    // Minimum de pension (ex. 1 200 €/mois) : écart jusqu'au plancher, si retraité.
    case 'pension_minimum': {
      if (p.statut && p.statut !== 'RETRAITE') return { etat: 'HORS_CIBLE', note: 'Concerne les retraités.' };
      if (!aChamp(p, 'pensionsAnnuelles')) return manque(['pensionsAnnuelles']);
      const cible = (imp.montantMensuelCible || 1200) * 12;
      const pens = num(p.pensionsAnnuelles);
      const gain = Math.max(0, cible - pens);
      return gain >= 1
        ? { etat: 'CHIFFRE', min: gain, max: gain, note: `Portée à ${imp.montantMensuelCible || 1200} €/mois : jusqu'à ${gain} €/an de plus (selon conditions de carrière).` }
        : { etat: 'HORS_CIBLE', note: 'Ta pension est déjà au-dessus de ce minimum.' };
    }

    // Abattement de 10 % sur les pensions, plafond abaissé : surcroît d'IR.
    case 'abattement_pension_plafond': {
      if (p.statut && p.statut !== 'RETRAITE') return { etat: 'HORS_CIBLE', note: 'Concerne les retraités.' };
      if (!aChamp(p, 'pensionsAnnuelles')) return manque(['pensionsAnnuelles']);
      const pens = num(p.pensionsAnnuelles);
      const ancien = imp.ancienPlafond || 4399;
      const nouveau = imp.nouveauPlafond || 3000;
      const deltaBase = Math.max(0, Math.min(0.10 * pens, ancien) - Math.min(0.10 * pens, nouveau));
      const cout = Math.round(deltaBase * (tmi || 0.11));
      return cout >= 1
        ? { etat: 'CHIFFRE', min: -cout, max: -cout, note: `Plafond ${ancien} → ${nouveau} € : ~${cout} €/an d'impôt en plus (estimation).` }
        : { etat: 'HORS_CIBLE', note: 'Ta pension est trop basse pour être concernée par ce rabot.' };
    }

    // Suppression de la flat tax (PFU 30 %) : barème + PS sur tes revenus du capital.
    case 'flat_tax_suppression': {
      if (!estRenseigne(p, 'revenusCapitalAnnuels')) return manque(['revenusCapitalAnnuels']);
      const rc = num(p.revenusCapitalAnnuels);
      if (rc <= 0) return { etat: 'HORS_CIBLE', note: "Tu n'as pas de revenus de placements : la suppression de la flat tax ne change rien pour toi." };
      const actuel = rc * 0.30;
      const apres = rc * ((tmi || 0) + PS_CAPITAL);
      const delta = Math.round(actuel - apres); // + si tu gagnes (TMI basse), − si tu perds (TMI haute)
      return { etat: 'CHIFFRE', min: delta, max: delta, note: `Sur ${rc} € de revenus du capital : ${delta >= 0 ? '+' : ''}${delta} €/an (barème à ta TMI de ${Math.round((tmi || 0) * 100)} % + 17,2 % vs 30 %).` };
    }

    // Mesures « patrimoine » (IFI, ISF, succession) : on juge la PERTINENCE via le patrimoine,
    // sans chiffrer précisément (trop dépendant du détail) — honnête : concerne / ne concerne pas.
    case 'patrimoine_seuil': {
      const seuil = imp.seuil || 1300000;
      const total = (num(p.patrimoineImmobilierNet) || 0) + (num(p.patrimoineFinancier) || 0);
      if (!estRenseigne(p, 'patrimoineImmobilierNet') && !estRenseigne(p, 'patrimoineFinancier')) {
        return manque(['patrimoineImmobilierNet', 'patrimoineFinancier']);
      }
      return total >= seuil
        ? { etat: 'QUALITATIF', note: `Ton patrimoine dépasse ~${Math.round(seuil / 1000)} k€ : cette mesure te concerne — l'effet dépend de la composition (immobilier vs financier).` }
        : { etat: 'HORS_CIBLE', note: `Ton patrimoine est sous le seuil (~${Math.round(seuil / 1000)} k€) : sans effet pour toi.` };
    }

    case 'succession': {
      if (!estRenseigne(p, 'successionAttendue')) return manque(['successionAttendue']);
      if (num(p.successionAttendue) <= 0) return { etat: 'HORS_CIBLE', note: 'Aucun héritage attendu renseigné : la réforme des droits de succession ne te concerne pas.' };
      return { etat: 'QUALITATIF', note: 'Un héritage est attendu : la réforme des droits de succession te concernerait (montant selon le lien de parenté et les abattements).' };
    }

    // Âge légal / durée de cotisation : effet réel mais non monétisable simplement.
    case 'retraite_age': {
      if (p.statut === 'RETRAITE') return { etat: 'HORS_CIBLE', note: 'Tu es déjà retraité : peu ou pas d\'effet sur ta liquidation.' };
      if (!aChamp(p, 'age')) return manque(['age']);
      return { etat: 'QUALITATIF', note: `À ${num(p.age)} ans et en activité, cette mesure touche ton âge ou ta durée de cotisation (impact non chiffrable en €).` };
    }

    case 'gel_aides': {
      return { etat: 'QUALITATIF', note: 'Si tu perçois cette aide, un gel freine sa revalorisation (légère perte de pouvoir d\'achat à inflation positive).' };
    }

    default:
      return { etat: 'QUALITATIF', note: (imp.note) || 'Effet non chiffrable sur ton profil.' };
  }
}

// Agrège par force (source) : total € des mesures chiffrées, et compte des non chiffrables.
export function impactParForce(mesures, profile, params) {
  const parSource = {};
  (mesures || []).forEach((m) => {
    const r = impactMesure(m, profile, params);
    const s = m.source || '—';
    if (!parSource[s]) parSource[s] = { source: s, min: 0, max: 0, chiffre: false, nonChiffrables: 0, manque: 0 };
    const agg = parSource[s];
    if (r.etat === 'CHIFFRE' || r.etat === 'FOURCHETTE') {
      agg.min += (r.min || 0);
      agg.max += (r.max || 0);
      agg.chiffre = true;
    } else if (r.etat === 'MANQUE') {
      agg.manque += 1;
    } else {
      agg.nonChiffrables += 1;
    }
  });
  return Object.values(parSource);
}
