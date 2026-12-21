// Moteur d'orientation + calcul (PWA) — SPEC §5/§6.
// Miroir buildless de shared/engine/engine.ts. Aucun paramètre fiscal codé en dur :
// tout vient de `params` (fiscal-params.json). Les seuls nombres ici sont des
// HYPOTHÈSES ILLUSTRATIVES de montants utilisateur, clairement signalées.

// Version de build affichable dans l'app (Réglages). À incrémenter avec le cache du
// service worker (sw.js) pour que l'utilisateur puisse vérifier qu'il est bien à jour.
export const BUILD = 'v40';

const euros = (n) => Math.round(n).toLocaleString('fr-FR') + ' €';
const pct = (t) => Math.round(t * 100) + ' %';

export function estimeTMI(p) {
  // v2 (SPEC §5/§12) : si l'utilisateur a chargé son avis d'impôt, on utilise la TMI
  // exacte qui y figure plutôt que l'heuristique grossière par tranche de revenu.
  if (p.sourceAvis && typeof p.tmiExacte === 'number') return p.tmiExacte;
  if (p.estImposable === 'NON') return 0;
  switch (p.revenuMensuelFoyer) {
    case '<1500': return 0;
    case '1500-2500': return 0.11;
    case '2500-4000': return 0.3;
    case '4000-6000': return 0.3; // 30–41 % : prudence par défaut
    case '>6000': return 0.41;
    default: return 0;
  }
}

export function tmiIncertaine(p) {
  // Plus d'incertitude si la TMI vient de l'avis (valeur exacte).
  if (p.sourceAvis && typeof p.tmiExacte === 'number') return false;
  return p.revenuMensuelFoyer === '4000-6000' && p.estImposable !== 'NON';
}

function epargneMensuelleIllustrative(p) {
  switch (p.capaciteEpargne) {
    case '>300': return 400;
    case '100-300': return 200;
    case '<100': return 75;
    default: return 0;
  }
}

function plafondCreditDomicile(p, c) {
  const majoration = Math.min(c.majoration_par_enfant * p.nbCharges, c.majorations_cumul_max);
  return Math.min(c.plafond_depense_base + majoration, c.plafond_depense_majore_max);
}

// Éligibilité « aides non réclamées » : le non-recours concerne les RESSOURCES modestes,
// pas la composition du foyer seule. On la conditionne donc au revenu :
//  - revenus modestes (< 2 500 €/mois pour le foyer), sans emploi, ou non imposable -> oui ;
//  - revenus moyens (2 500–4 000 €) -> seulement si non imposable (beaucoup de parts) OU
//    famille nombreuse (≥ 3 enfants), qui relèvent nettement les plafonds ;
//  - revenus confortables (> 4 000 €) -> non, même avec enfants ou parent isolé
//    (au-dessus des plafonds des aides sous conditions de ressources).
function eligibleAidesNonReclamees(p) {
  if (p.statut === 'SANS_EMPLOI') return true;
  if (p.estImposable === 'NON') return true;
  if (p.revenuMensuelFoyer === '<1500' || p.revenuMensuelFoyer === '1500-2500') return true;
  if (p.revenuMensuelFoyer === '2500-4000' && (Number(p.nbCharges) || 0) >= 3) return true;
  return false;
}

export const CATALOGUE = [
  {
    id: 'credit_domicile',
    titre: "Crédit d'impôt emploi à domicile",
    coutNet: 'GRATUIT',
    moduleId: 'credit_domicile',
    prioriteBase: 1,
    eligible: (p) => p.emploiDomicile === 'OUI' || p.emploiDomicile === 'POSSIBLE',
    ouAgir: ['Déclarer via Cesu (cesu.urssaf.fr)', "Activer l'avance immédiate", 'Reporter en case dédiée'],
    sources: ['service-public.fr', 'Urssaf Cesu'],
    calcule: (p, params) => {
      const c = params.credit_emploi_domicile;
      const depense = 2400; // exemple : 200 €/mois
      const base = Math.min(depense, plafondCreditDomicile(p, c));
      const gain = base * c.taux;
      return {
        leverId: 'credit_domicile', coutNet: 'GRATUIT', gainEstimeEuros: gain,
        texteCalcul: `Exemple : 200 €/mois (${euros(depense)}/an) → ${euros(gain)} rendus (${pct(c.taux)}, crédit remboursable même si non imposable).`,
      };
    },
  },
  {
    id: 'frais_reels',
    titre: 'Frais réels plutôt que 10 %',
    coutNet: 'GRATUIT',
    moduleId: 'frais_reels',
    prioriteBase: 2,
    eligible: (p) => (p.statut === 'SALARIE' || p.statut === 'FONCTIONNAIRE') && p.fraisProEleves === 'OUI',
    ouAgir: ["Cocher l'option dans la déclaration", 'Détailler les frais', 'Conserver les justificatifs'],
    sources: ['impots.gouv.fr', 'Barème kilométrique annuel'],
    calcule: (p) => {
      const tmi = estimeTMI(p);
      const surplus = 1500; // exemple : frais réels - forfait 10 %
      const gain = surplus * tmi;
      return {
        leverId: 'frais_reels', coutNet: 'GRATUIT', gainEstimeEuros: tmi > 0 ? gain : 0,
        texteCalcul: tmi > 0
          ? `Exemple : ${euros(surplus)} de base imposable en moins → ~${euros(gain)} d'IR à ta TMI de ${pct(tmi)}.`
          : `Sans IR à payer, déduire des frais ne rapporte rien : à garder en tête si ta situation change.`,
        avertissement: tmi === 0 ? "Inutile tant que tu n'es pas imposable." : undefined,
      };
    },
  },
  {
    id: 'aides_non_reclamees',
    titre: 'Aides non réclamées (budget)',
    coutNet: 'GRATUIT',
    moduleId: 'aides_non_reclamees',
    prioriteBase: 3,
    // Le non-recours aux aides sociales dépend des RESSOURCES (cf. eligibleAidesNonReclamees) :
    // un foyer à revenu confortable n'est pas concerné, même avec enfants ou en parent isolé.
    eligible: (p) => eligibleAidesNonReclamees(p),
    ouAgir: ['Simuler sur mesdroitssociaux.gouv.fr', 'Faire la demande CAF/organisme'],
    sources: ['mesdroitssociaux.gouv.fr', 'service-public.fr'],
    // Pas de montant forfaitaire : le droit (et son montant) dépend de la situation exacte.
    // On renvoie au simulateur officiel plutôt que d'afficher un chiffre inventé.
    calcule: () => ({
      leverId: 'aides_non_reclamees', coutNet: 'GRATUIT', gainEstimeEuros: null,
      texteCalcul: "Selon tes ressources, la composition de ton foyer et ton logement, des aides existent peut-être (RSA, prime d'activité, APL, chèque énergie, CSS…). Le non-recours est fréquent, mais le montant dépend de ta situation exacte : estime-le sur le simulateur officiel. Aucun lien avec l'impôt.",
    }),
  },
  {
    id: 'parts_fiscales',
    titre: 'Parts de quotient familial',
    coutNet: 'GRATUIT',
    moduleId: 'module_0_boussole',
    prioriteBase: 4,
    eligible: (p) => p.nbCharges >= 1 || p.situationFamiliale === 'PARENT_ISOLE',
    ouAgir: ["Vérifier le nombre de parts sur l'avis d'impôt", 'Déclarer enfants / parent isolé (case T)'],
    sources: ['service-public.fr', 'impots.gouv.fr'],
    calcule: () => ({
      leverId: 'parts_fiscales', coutNet: 'GRATUIT', gainEstimeEuros: null,
      texteCalcul: "Le bon nombre de parts (enfants, parent isolé) abaisse l'impôt. Le gain dépend de ton revenu exact : vérifie tes parts sur ton avis.",
    }),
  },
  {
    id: 'epargne_salariale_pee',
    titre: 'Abondement épargne salariale (PEE)',
    coutNet: 'REORIENTATION',
    moduleId: 'epargne_salariale_pee',
    prioriteBase: 5,
    eligible: (p) => p.epargneSalariale === 'OUI' || p.epargneSalariale === 'INCONNU',
    ouAgir: ['Demander au service RH/paie (action #1)', 'Choisir au moment du versement (délai court)'],
    sources: ['service-public.fr'],
    calcule: (p) => {
      const tmi = estimeTMI(p);
      const prime = 1000; // exemple
      const abondement = prime * 0.5; // hypothèse abondement 50 %
      const impotEvite = prime * tmi;
      const gain = abondement + impotEvite;
      return {
        leverId: 'epargne_salariale_pee', coutNet: 'REORIENTATION', gainEstimeEuros: gain,
        texteCalcul: `Exemple : ${euros(prime)} d'intéressement placé → +${euros(abondement)} d'abondement (hyp. 50 %)${tmi > 0 ? ` + ${euros(impotEvite)} d'IR évité` : ''}.`,
        avertissement: 'Argent bloqué ~5 ans (sauf cas de déblocage).',
      };
    },
  },
  {
    id: 'deficit_foncier',
    titre: 'Déficit foncier (travaux)',
    coutNet: 'REORIENTATION',
    moduleId: 'module_0_boussole',
    prioriteBase: 6,
    eligible: (p) => p.logement === 'PROPRIO_BAILLEUR',
    ouAgir: ['Regrouper les travaux déductibles', 'Tenir la comptabilité des charges'],
    sources: ['impots.gouv.fr'],
    calcule: () => ({
      leverId: 'deficit_foncier', coutNet: 'REORIENTATION', gainEstimeEuros: null,
      texteCalcul: 'Si tu as des travaux nécessaires sur un bien loué, ils peuvent réduire ton revenu foncier imposable. Le gain dépend de tes loyers et travaux.',
    }),
  },
  {
    id: 'per',
    titre: 'PER (épargne retraite déductible)',
    coutNet: 'REORIENTATION',
    moduleId: 'module_0_boussole',
    prioriteBase: 7,
    eligible: (p) => p.epargnePrecaution === 'OUI' && (p.capaciteEpargne === '100-300' || p.capaciteEpargne === '>300') && estimeTMI(p) >= 0.3,
    ouAgir: ["Vérifier ton plafond de déduction sur ton avis d'impôt", 'Ne verser que ce que tu peux bloquer'],
    sources: ['service-public.fr'],
    calcule: (p) => {
      const tmi = estimeTMI(p);
      let versement = epargneMensuelleIllustrative(p) * 12;
      let note = '';
      // v2 : si l'avis a été chargé, on borne l'exemple au plafond de déduction RÉEL
      // de l'usager (jamais codé en dur — il vient de l'avis). SPEC §4.1.
      if (p.sourceAvis && typeof p.plafondPERExact === 'number' && p.plafondPERExact > 0) {
        versement = Math.min(versement, p.plafondPERExact);
        note = ` Ton plafond de déduction disponible est de ${euros(p.plafondPERExact)} (avis d'impôt).`;
      }
      const gain = versement * tmi;
      return {
        leverId: 'per', coutNet: 'REORIENTATION', gainEstimeEuros: gain,
        texteCalcul: `Exemple : ${euros(versement)} versés → ~${euros(gain)} d'IR en moins à ta TMI de ${pct(tmi)}.${note}`,
        avertissement: "Argent bloqué jusqu'à la retraite (sauf cas de déblocage)." + (note ? '' : " Ton plafond exact figure sur ton avis d'impôt."),
      };
    },
  },
  {
    id: 'assurance_vie',
    titre: 'Assurance-vie (enveloppe)',
    coutNet: 'REORIENTATION',
    moduleId: 'module_0_boussole',
    prioriteBase: 8,
    eligible: (p) => p.epargnePrecaution === 'OUI' && (p.capaciteEpargne === '100-300' || p.capaciteEpargne === '>300'),
    ouAgir: ["Comparer les frais d'entrée et de gestion", 'Prendre date tôt (le compteur des 8 ans tourne)'],
    sources: ['service-public.fr'],
    calcule: (p, params) => {
      const av = params.assurance_vie;
      const ab = p.situationFamiliale === 'COUPLE' ? av.abattement_annuel_couple : av.abattement_annuel_solo;
      return {
        leverId: 'assurance_vie', coutNet: 'REORIENTATION', gainEstimeEuros: null,
        texteCalcul: `Après ${av.seuil_anciennete_annees} ans, les retraits bénéficient d'un abattement annuel de ${euros(ab)} sur les gains. Une enveloppe souple, pas une réduction immédiate.`,
      };
    },
  },
  {
    id: 'pea',
    titre: 'PEA (actions, exonération à 5 ans)',
    coutNet: 'REORIENTATION',
    moduleId: 'module_0_boussole',
    prioriteBase: 9,
    eligible: (p) => p.epargnePrecaution === 'OUI' && p.capaciteEpargne === '>300' && (p.objectif === 'PROJET' || p.objectif === 'RETRAITE'),
    ouAgir: ['Ouvrir le PEA tôt (le compteur des 5 ans tourne)', 'Investir progressivement'],
    sources: ['service-public.fr'],
    calcule: (p, params) => ({
      leverId: 'pea', coutNet: 'REORIENTATION', gainEstimeEuros: null,
      texteCalcul: `Après ${params.pea.seuil_exoneration_ir_annees} ans, les gains sont exonérés d'IR (les prélèvements sociaux restent dus). Pour un horizon long et un matelas déjà constitué.`,
      avertissement: 'Capital soumis aux marchés ; à réserver à un horizon long.',
    }),
  },
  {
    id: 'dons',
    titre: 'Dons (66 % ou 75 % rendus)',
    coutNet: 'DEPENSE',
    moduleId: 'dons',
    prioriteBase: 10,
    eligible: (p) => (p.dons === 'REGULIER' || p.dons === 'OCCASIONNEL') && p.estImposable === 'OUI',
    ouAgir: ['Reporter en case dédiée', 'Conserver les reçus fiscaux'],
    sources: ['impots.gouv.fr'],
    calcule: (p, params) => {
      const d = params.dons;
      const don = 300; // exemple
      const gain = don * d.taux_interet_general;
      return {
        leverId: 'dons', coutNet: 'DEPENSE', gainEstimeEuros: gain,
        texteCalcul: `Exemple : ${euros(don)} d'intérêt général → ${euros(gain)} de réduction (${pct(d.taux_interet_general)}) ; ${pct(d.taux_aide_personnes_difficulte)} pour l'aide aux personnes en difficulté (plafond ${euros(d.plafond_aide_difficulte_montant)}).`,
        avertissement: "Rappel Module 0 : c'est une dépense partiellement remboursée, pas un gain net.",
      };
    },
  },
  {
    id: 'renovation_energetique',
    titre: 'Rénovation énergétique',
    coutNet: 'DEPENSE',
    moduleId: 'module_0_boussole',
    prioriteBase: 11,
    eligible: (p) => p.logement === 'PROPRIO_RP',
    ouAgir: ["Simuler les aides (MaPrimeRénov') avant les travaux", 'Faire établir des devis par des artisans RGE'],
    sources: ['service-public.fr', 'france-renov.gouv.fr'],
    calcule: () => ({
      leverId: 'renovation_energetique', coutNet: 'DEPENSE', gainEstimeEuros: null,
      texteCalcul: "Des aides existent pour l'isolation/chauffage. Rentable seulement si les travaux sont voulus : c'est une dépense subventionnée.",
    }),
  },
];

const ORDRE_COUT = { GRATUIT: 0, REORIENTATION: 1, DEPENSE: 2 };

export function orienter(p, params, veille) {
  const tmi = estimeTMI(p);
  const bannieres = [];
  let retenus = CATALOGUE.filter((l) => l.eligible(p));

  const boost = new Set();
  if (p.estImposable === 'NON' || tmi === 0) {
    retenus = retenus.filter((l) => l.id !== 'per' && l.id !== 'dons');
    ['aides_non_reclamees', 'credit_domicile', 'epargne_salariale_pee'].forEach((id) => boost.add(id));
  }

  if (p.epargnePrecaution !== 'OUI') {
    retenus = retenus.filter((l) => l.id !== 'per' && l.id !== 'pea');
    bannieres.push("Avant d'investir, on sécurise : matelas de précaution d'abord.");
  }

  const encartPro = p.situationParticuliere !== 'AUCUNE';
  if (tmiIncertaine(p)) {
    bannieres.push('À ce niveau de revenu, ta tranche peut être de 30 % ou 41 % : les montants sont des estimations prudentes.');
  }

  const computed = retenus.map((lever) => {
    const result = lever.calcule(p, params);
    const surveillance = (veille.surveillances || []).find(
      (s) => (s.leviers || []).includes(lever.id) && (s.probabilite_evolution === 'ELEVEE' || s.probabilite_evolution === 'RECURRENTE'),
    );
    const prioriteEffective = boost.has(lever.id) ? -1 : lever.prioriteBase;
    return { lever, result, surveillance, prioriteEffective };
  });

  let filtres = computed;
  if (p.filtreZeroDepense) filtres = computed.filter((c) => c.result.coutNet !== 'DEPENSE');

  filtres.sort((a, b) => {
    const byCout = ORDRE_COUT[a.result.coutNet] - ORDRE_COUT[b.result.coutNet];
    if (byCout !== 0) return byCout;
    const byPrio = a.prioriteEffective - b.prioriteEffective;
    if (byPrio !== 0) return byPrio;
    const ga = a.result.gainEstimeEuros, gb = b.result.gainEstimeEuros;
    if (ga === null && gb === null) return 0;
    if (ga === null) return 1;
    if (gb === null) return -1;
    return gb - ga;
  });

  return {
    leviers: filtres.slice(0, 6).map(({ lever, result, surveillance }) => ({ lever, result, surveillance })),
    bannieres,
    encartPro,
  };
}

// Calcul d'IR par le barème réel (quotient familial simplifié) — lit fiscal-params.json.
// Sert à la vérification du RUNBOOK (célibataire 1 part, 30 000 € → ≈ 2 104 €) et à la v2
// (chiffrage fin avec revenu exact). Aucun seuil codé en dur : tout vient des tranches.
export function calcIR(revenuNetImposable, nbParts, params) {
  const parPart = revenuNetImposable / nbParts;
  let impot = 0;
  let bas = 0;
  for (const tr of params.bareme_ir.tranches) {
    const plafond = tr.plafond === null ? Infinity : tr.plafond;
    if (parPart > bas) impot += (Math.min(parPart, plafond) - bas) * tr.taux;
    bas = plafond;
    if (parPart <= plafond) break;
  }
  return Math.round(impot * nbParts);
}

// Adéquation des niches fiscales au profil. Pour chaque niche, on s'appuie sur
// l'éligibilité du levier correspondant (CATALOGUE) + les garde-fous (matelas, TMI,
// imposable) pour classer : ADAPTEE / SOUS_CONDITIONS / SANS_OBJET / A_EXPLORER. Indicatif.
// Idée directrice : élargir l'éventail des solutions possibles (panorama), sans jamais
// pousser un produit nommé. Beaucoup de dispositifs n'ont pas de calcul dédié -> A_EXPLORER.
export function adequationNiches(profile, niches, params) {
  const tmi = estimeTMI(profile);
  const matelas = profile.epargnePrecaution === 'OUI';
  const imposable = profile.estImposable !== 'NON' && tmi > 0;

  return (niches || []).map((niche) => {
    const lever = niche.leverId ? CATALOGUE.find((l) => l.id === niche.leverId) : null;

    let statut;
    let raison;

    // Cas 1 : niche AVEC levier moteur -> on calcule l'adéquation fine.
    if (lever) {
      const eligible = lever.eligible(profile);
      const sansEffetSiNonImposable = ['per', 'dons', 'frais_reels', 'deficit_foncier'].includes(niche.leverId);
      if (sansEffetSiNonImposable && !imposable) {
        statut = 'SANS_OBJET';
        raison = "Sans impôt à payer, cette déduction/réduction ne rapporte rien.";
      } else if (eligible) {
        if ((niche.leverId === 'per' || niche.leverId === 'pea') && !matelas) {
          statut = 'SOUS_CONDITIONS';
          raison = "Sécurise d'abord ton épargne de précaution avant d'immobiliser de l'argent.";
        } else {
          statut = 'ADAPTEE';
          raison = "Correspond à ta situation déclarée.";
        }
      } else {
        statut = 'SOUS_CONDITIONS';
        raison = "Possible si ta situation remplit les conditions (voir le détail).";
      }
      return { niche, statut, raison };
    }

    // Cas 2 : niche SANS levier (panorama). On donne un aiguillage simple selon le type
    // et le profil, sans prétendre à un chiffrage : on élargit le champ des possibles.
    const reductionOuDeduction = ['REDUCTION', 'DEDUCTION'].includes(niche.type);
    if (reductionOuDeduction && !imposable) {
      statut = 'SANS_OBJET';
      raison = "Réduction/déduction sans effet tant que tu n'es pas imposable.";
    } else {
      statut = 'A_EXPLORER';
      raison = "Dispositif à connaître : vérifie les conditions si ta situation s'y prête.";
    }
    return { niche, statut, raison };
  });
}

// Ordre ordinal des paliers de revenu mensuel du foyer (du plus bas au plus haut).
const REV_ORDRE = { '<1500': 0, '1500-2500': 1, '2500-4000': 2, '4000-6000': 3, '>6000': 4 };

// Adéquation des DROITS SOCIAUX au profil (panorama mesdroitssociaux/CAF/…).
// Logique distincte des niches fiscales : ici l'éligibilité dépend des RESSOURCES
// (faibles), de la composition du foyer et du statut, pas de l'impôt. On ne calcule
// AUCUN montant : seul le simulateur officiel (ou le chiffrage OpenFisca opt-in) le fait.
// Statuts : PRIORITAIRE (profil dans la cible) / A_EXPLORER (dépend de critères non
// mesurés : handicap, âge, ressources exactes) / PEU_PROBABLE (hors cible apparente).
export function adequationDroits(profile, aides) {
  const revIdx = REV_ORDRE[profile.revenuMensuelFoyer] ?? 99;
  const nbCharges = Number(profile.nbCharges) || 0;

  return (aides || []).map((aide) => {
    const cr = aide.criteres || {};
    let hasCritere = false;
    let bloquant = false;

    if (cr.revenuMax !== undefined) {
      hasCritere = true;
      if (revIdx > (REV_ORDRE[cr.revenuMax] ?? 99)) bloquant = true; // revenu au-dessus de la cible
    }
    if (cr.minCharges !== undefined) {
      hasCritere = true;
      if (nbCharges < cr.minCharges) bloquant = true;
    }
    if (cr.statuts) {
      hasCritere = true;
      if (!cr.statuts.includes(profile.statut)) bloquant = true;
    }
    if (cr.situations) {
      hasCritere = true;
      if (!cr.situations.includes(profile.situationFamiliale)) bloquant = true;
    }
    if (cr.locataire) {
      hasCritere = true;
      if (profile.logement !== 'LOCATAIRE') bloquant = true;
    }
    if (cr.retraite) {
      hasCritere = true;
      if (profile.statut !== 'RETRAITE') bloquant = true;
    }

    let statut;
    let raison;
    if (!hasCritere) {
      statut = 'A_EXPLORER';
      raison = "Dépend de critères que l'app ne mesure pas (handicap, âge, ressources exactes) : à vérifier sur le simulateur officiel.";
    } else if (bloquant) {
      statut = 'PEU_PROBABLE';
      raison = "Peu probable au vu de ton profil déclaré — mais seul le simulateur officiel tranche.";
    } else {
      statut = 'PRIORITAIRE';
      raison = "Ton profil entre dans la cible : à simuler en priorité sur le simulateur officiel.";
    }
    return { aide, statut, raison };
  });
}

export function badgeFraicheur(params, veille) {
  const texte = `Données fiscales à jour au ${params.date_maj}`;
  const moisEcoules = (Date.now() - new Date(params.date_maj).getTime()) / (1000 * 60 * 60 * 24 * 30.4);
  let alerte = null;
  if (veille.plf_en_cours) alerte = 'Le budget est en discussion — certaines règles peuvent changer.';
  else if (moisEcoules > 14) alerte = 'Ces données datent de plus de 14 mois — une mise à jour est probablement nécessaire.';
  return { texte, alerte };
}
