// OptiBoussole — app PWA d'éducation & d'orientation à l'optimisation financière.
// SPEC : profilage (§5) → moteur d'orientation (§6) → micro-learning (§7).
import { loadData } from './data.js';
import { orienter, estimeTMI, badgeFraicheur, CATALOGUE, adequationNiches, adequationDroits, calcIR, BUILD } from './engine.js';
import { parseAvisText, profilDepuisAvis } from './avis.js';

const BANDEAU_LEGAL =
  "Informations pédagogiques fondées sur les règles fiscales en vigueur. Ce n'est pas un conseil personnalisé. Vérifie ta situation sur impots.gouv.fr ou auprès d'un professionnel.";

const TAGS = {
  GRATUIT: { emoji: '🟢', label: 'Gratuit' },
  REORIENTATION: { emoji: '🔵', label: 'Réorientation' },
  DEPENSE: { emoji: '🟠', label: 'Dépense' },
};

// ── Profilage : 15 questions (§5) ──
const QUESTIONS = [
  { field: 'situationFamiliale', q: 'Situation familiale ?', opts: [['CELIBATAIRE', 'Célibataire'], ['COUPLE', 'En couple'], ['PARENT_ISOLE', 'Parent isolé']] },
  { field: 'nbCharges', q: 'Enfants ou personnes à charge ?', opts: [[0, '0'], [1, '1'], [2, '2'], [3, '3 +']] },
  { field: 'estImposable', q: "Payez-vous de l'impôt sur le revenu ?", opts: [['OUI', 'Oui'], ['NON', 'Non'], ['INCONNU', 'Je ne sais pas']] },
  { field: 'revenuMensuelFoyer', q: 'Revenu net mensuel du foyer ?', opts: [['<1500', 'Moins de 1 500 €'], ['1500-2500', '1 500 – 2 500 €'], ['2500-4000', '2 500 – 4 000 €'], ['4000-6000', '4 000 – 6 000 €'], ['>6000', 'Plus de 6 000 €']] },
  { field: 'statut', q: 'Statut professionnel ?', opts: [['SALARIE', 'Salarié'], ['INDEPENDANT', 'Indépendant'], ['FONCTIONNAIRE', 'Fonctionnaire'], ['RETRAITE', 'Retraité'], ['SANS_EMPLOI', 'Sans emploi']] },
  { field: 'emploiDomicile', q: 'Employez-vous (ou pourriez) quelqu\'un à domicile ?', opts: [['OUI', 'Oui'], ['NON', 'Non'], ['POSSIBLE', 'Pas encore mais possible']] },
  { field: 'dons', q: 'Faites-vous des dons ?', opts: [['REGULIER', 'Régulièrement'], ['OCCASIONNEL', 'Occasionnellement'], ['NON', 'Non']] },
  { field: 'epargneSalariale', q: 'Épargne salariale proposée (PEE, intéressement) ?', opts: [['OUI', 'Oui'], ['NON', 'Non'], ['INCONNU', 'Je ne sais pas']] },
  { field: 'epargnePrecaution', q: 'Épargne de précaution (~3 mois de dépenses) ?', opts: [['OUI', 'Oui'], ['PARTIEL', 'Partiellement'], ['NON', 'Non']] },
  { field: 'capaciteEpargne', q: "Capacité d'épargne mensuelle ?", opts: [['AUCUNE', 'Aucune'], ['<100', 'Moins de 100 €'], ['100-300', '100 – 300 €'], ['>300', 'Plus de 300 €']] },
  { field: 'logement', q: 'Logement ?', opts: [['LOCATAIRE', 'Locataire'], ['PROPRIO_RP', 'Propriétaire (résidence principale)'], ['PROPRIO_BAILLEUR', 'Propriétaire bailleur']] },
  { field: 'loyer', q: 'Loyer mensuel (charges comprises) ?', opts: [['0', 'Je ne suis pas locataire'], ['<500', 'Moins de 500 €'], ['500-800', '500 – 800 €'], ['800-1200', '800 – 1 200 €'], ['>1200', 'Plus de 1 200 €']] },
  { field: 'fraisProEleves', q: 'Trajets longs / frais pro élevés ?', opts: [['OUI', 'Oui'], ['NON', 'Non']] },
  { field: 'creditsEnCours', q: 'Crédits en cours ?', opts: [['OUI', 'Oui'], ['NON', 'Non']] },
  { field: 'objectif', q: 'Objectif prioritaire ?', opts: [['SECURISER', 'Sécuriser'], ['PROJET', 'Projet 5–10 ans'], ['RETRAITE', 'Retraite'], ['IMPOTS', "Réduire l'impôt"]] },
  { field: 'situationParticuliere', q: 'Situation particulière en vue ?', opts: [['SUCCESSION', 'Succession'], ['EXPATRIATION', 'Expatriation'], ['CREATION_ENTREPRISE', "Création d'entreprise"], ['GROS_PATRIMOINE', 'Gros patrimoine'], ['AUCUNE', 'Aucune']] },
];

// ── État global + persistance ──
const store = {
  route: 'onboarding',
  data: null,
  profile: null,
  draft: {},
  step: 0,
  premium: false,
  progression: {},
  currentLeverId: null,
  currentModuleId: null,
  currentEventId: null,
  droitsRetour: 'bilan',
  estimationContexte: null,
  estimInputs: null,
  avis: null,
};

const K = { profile: 'boussole.profile', prog: 'boussole.progression', prem: 'boussole.premium' };
const save = () => {
  if (store.profile) localStorage.setItem(K.profile, JSON.stringify(store.profile));
  localStorage.setItem(K.prog, JSON.stringify(store.progression));
  localStorage.setItem(K.prem, JSON.stringify(store.premium));
};
const restore = () => {
  try { store.profile = JSON.parse(localStorage.getItem(K.profile)) || null; } catch (_) {}
  try { store.progression = JSON.parse(localStorage.getItem(K.prog)) || {}; } catch (_) {}
  try { store.premium = JSON.parse(localStorage.getItem(K.prem)) || false; } catch (_) {}
};

const app = document.getElementById('app');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// Navigation : on synchronise l'écran courant avec l'History API pour que le bouton
// « retour » (matériel Android / précédent du navigateur) revienne à l'écran précédent
// au lieu de quitter l'app. On ne mémorise que l'état de navigation (pas les saisies).
const NAV_KEYS = ['route', 'currentLeverId', 'currentModuleId', 'currentEventId', 'droitsRetour', 'estimationContexte'];
function navState() { const s = {}; NAV_KEYS.forEach((k) => { s[k] = store[k]; }); return s; }
const go = (route, extra = {}) => {
  Object.assign(store, extra);
  store.route = route;
  try { history.pushState(navState(), ''); } catch (_) { /* contexte sans History : on ignore */ }
  render();
  window.scrollTo(0, 0);
};
window.addEventListener('popstate', (e) => {
  const s = e.state;
  if (s && s.route) {
    NAV_KEYS.forEach((k) => { store[k] = s[k]; });
  } else {
    store.route = store.profile ? 'bilan' : 'onboarding';
  }
  render();
  window.scrollTo(0, 0);
});

// ── Composants réutilisables ──
function bandeauLegal() {
  return `<p class="legal">⚖️ ${BANDEAU_LEGAL}</p>`;
}
function badge() {
  const { texte, alerte } = badgeFraicheur(store.data.fiscalParams, store.data.veille);
  return `<div class="freshness">📅 ${esc(texte)} · données v${esc(store.data.fiscalParams.version)} · app ${esc(BUILD)}${alerte ? `<span class="freshness-alert">⚠️ ${esc(alerte)}</span>` : ''}</div>`;
}
function tag(c) { return `<span class="tag tag-${c}">${TAGS[c].emoji} ${TAGS[c].label}</span>`; }
function header(title, back) {
  return `<header class="topbar">${back ? `<button class="icon-btn" data-go="${back}">←</button>` : '<span class="icon-btn"></span>'}<h1>${esc(title)}</h1><button class="icon-btn" data-go="settings">⚙️</button></header>`;
}
function tabbar() {
  const tabs = [['bilan', '🎯', 'Bilan'], ['library', '📚', 'Apprendre'], ['checklist', '✓', 'Actions'], ['settings', '⚙️', 'Réglages']];
  return `<nav class="tabbar">${tabs.map(([r, e, l]) => `<button class="tab ${store.route === r ? 'active' : ''}" data-go="${r}">${e}<span>${l}</span></button>`).join('')}</nav>`;
}

// Rend une référence cliquable si son libellé correspond à une source officielle connue
// (registre sources.json, mis à jour OTA et surveillé par le cron anti-lien cassé). Sinon,
// texte simple. Liens https uniquement, ouverts dans un nouvel onglet (rel noopener).
function srcLink(s) {
  const idx = (store.data && store.data.sourcesIndex) || [];
  const low = String(s).toLowerCase();
  const hit = idx.find((e) => (e.alias || []).some((a) => a && low.includes(String(a).toLowerCase())));
  if (hit && /^https:\/\//.test(hit.url || '')) {
    return `<a class="src src-link" href="${esc(hit.url)}" target="_blank" rel="noopener">${esc(s)} ↗</a>`;
  }
  return `<span class="src">${esc(s)}</span>`;
}

// ── Écrans ──
function screenOnboarding() {
  const refaire = store.profile ? `<button class="btn-ghost" data-go="bilan">Revoir mon bilan</button>` : '';
  const feat = (e, t, d) => `<div class="accueil-feat"><span>${e}</span><strong>${t}</strong><p>${d}</p></div>`;
  return `<div class="screen accueil">
    <div class="scroll">
      <header class="accueil-hero">
        <div class="compass">🧭</div>
        <h1>OptiBoussole</h1>
        <p class="tagline">Réduis tes impôts <strong>sans dépenser un euro de plus</strong>.</p>
        <p class="sub">Un bilan d'orientation fiscale &amp; budgétaire en 15 questions (~3 min). On t'explique ce qui te revient déjà — on ne te vend rien, on ne conseille aucun produit.</p>
        <div class="accueil-cta">
          <button class="btn-primary" data-action="start">Commencer mon bilan</button>
          ${refaire}
        </div>
        <p class="accueil-confiance">🔒 100 % sur ton appareil · aucun compte · gratuit</p>
      </header>

      <section class="accueil-section">
        <h2 class="accueil-h2">Comment ça marche</h2>
        <ol class="accueil-steps">
          <li><span class="accueil-step-num">1</span><div><strong>Ton profil</strong><br><small>15 questions simples : situation, revenus, logement, objectifs.</small></div></li>
          <li><span class="accueil-step-num">2</span><div><strong>Ton bilan d'orientation</strong><br><small>Les leviers « zéro dépense » d'abord, chiffrés selon ta tranche.</small></div></li>
          <li><span class="accueil-step-num">3</span><div><strong>Apprendre &amp; agir</strong><br><small>Modules de 60 s, où agir, et tes échéances de l'année.</small></div></li>
        </ol>
      </section>

      <section class="accueil-section">
        <h2 class="accueil-h2">Ce que tu trouves</h2>
        <div class="accueil-features">
          ${feat('🎯', 'Leviers chiffrés', 'Ce qui te revient déjà : emploi à domicile, frais réels, dons…')}
          ${feat('🗂️', 'Niches fiscales', "Panorama classé selon ton profil, sources officielles à l'appui.")}
          ${feat('🤝', 'Droits sociaux', 'Estimation CAF / RSA / APL via le moteur public OpenFisca.')}
          ${feat('🔀', 'Événements de vie', "Naissance, déménagement, perte d'emploi, retraite…")}
          ${feat('🔮', 'Ce qui change', 'Les lois en cours et le budget à venir, avec leur degré de certitude.')}
          ${feat('🗳️', 'Programmes &amp; moi', 'L\'impact des mesures annoncées pour 2027, neutre et sourcé.')}
        </div>
      </section>

      <section class="accueil-section accueil-privacy">
        <h2 class="accueil-h2">Ta vie privée d'abord</h2>
        <p>Ton profil et ta progression restent <strong>sur cet appareil</strong>. Aucun compte, aucune donnée bancaire, aucun tracking. Ton avis d'impôt est lu <strong>localement</strong> (rien n'est envoyé). Seule l'estimation des droits sociaux interroge — <strong>à ta demande</strong> — le moteur public OpenFisca de l'État, sans aucune donnée nominative.</p>
      </section>

      <div class="accueil-cta accueil-cta-bas">
        <button class="btn-primary" data-action="start">Commencer mon bilan</button>
      </div>
      <p class="accueil-confiance" style="text-align:center"><a class="lien-inline" href="/guides">📚 Lire nos guides — réduire ses impôts, droits sociaux</a></p>
      ${bandeauLegal()}
    </div>
  </div>`;
}

function screenProfiling() {
  const i = store.step;
  const Q = QUESTIONS[i];
  const cur = store.draft[Q.field];
  const progress = Math.round((i / QUESTIONS.length) * 100);
  return `<div class="screen profiling">
    <div class="progress"><div class="progress-bar" style="width:${progress}%"></div></div>
    <div class="profiling-head">
      <span class="step-count">Question ${i + 1} / ${QUESTIONS.length}</span>
      <h2>${esc(Q.q)}</h2>
    </div>
    <div class="options">
      ${Q.opts.map(([v, l]) => `<button class="option ${cur === v ? 'selected' : ''}" data-pick="${esc(String(v))}">${esc(l)}</button>`).join('')}
    </div>
    <div class="profiling-nav">
      <button class="btn-ghost" data-action="prev" ${i === 0 ? 'disabled' : ''}>← Retour</button>
    </div>
  </div>`;
}

function leverCard(item, masque) {
  const { lever, result, surveillance } = item;
  const veilleChip = surveillance
    ? `<span class="veille-chip" title="${esc(surveillance.nature_risque)}">⚠️ Règle susceptible d'évoluer (${esc(surveillance.horizon)})</span>` : '';
  let gain = '';
  if (masque) {
    gain = `<div class="gain locked" data-go="paywall">🔒 Gain estimé — Premium</div>`;
  } else if (result.gainEstimeEuros !== null) {
    gain = `<div class="gain">≈ ${Math.round(result.gainEstimeEuros).toLocaleString('fr-FR')} € <span class="gain-note">/ an (estimation)</span></div>`;
  } else {
    gain = `<div class="gain gain-na">Gain à estimer selon ta situation</div>`;
  }
  return `<article class="lever-card" data-lever="${lever.id}">
    <div class="lever-top">${tag(result.coutNet)}${veilleChip}</div>
    <h3>${esc(lever.titre)}</h3>
    <p class="lever-calc">${esc(result.texteCalcul)}</p>
    ${result.avertissement ? `<p class="warn">⚠️ ${esc(result.avertissement)}</p>` : ''}
    ${gain}
    <div class="lever-actions">
      <button class="btn-small" data-module="${lever.moduleId}">Apprendre (60 s)</button>
      <button class="btn-small btn-small-ghost" data-lever-detail="${lever.id}">Où agir</button>
    </div>
  </article>`;
}

function screenBilan() {
  if (!store.profile) return screenOnboarding();
  const out = orienter(store.profile, store.data.fiscalParams, store.data.veille);
  const tmi = estimeTMI(store.profile);
  let body = '';

  const outComplet = orienter({ ...store.profile, filtreZeroDepense: false }, store.data.fiscalParams, store.data.veille);
  const nbDepense = outComplet.leviers.filter((it) => it.result.coutNet === 'DEPENSE').length;
  const depTxt = (n) => `${n} levier${n > 1 ? 's' : ''}`;
  const sousFiltre = store.profile.filtreZeroDepense
    ? (nbDepense > 0
        ? `Actif : ${depTxt(nbDepense)} « dépense » 🟠 masqué${nbDepense > 1 ? 's' : ''}. Désactive pour ${nbDepense > 1 ? 'les' : 'le'} voir.`
        : 'Actif — aucun levier « dépense » ne concerne ton profil, le filtre ne change donc rien ici.')
    : (nbDepense > 0
        ? `Inactif : ${depTxt(nbDepense)} 🟠 (dépense) ${nbDepense > 1 ? 'affichés' : 'affiché'} en plus.`
        : 'Inactif — aucun levier « dépense » ne concerne ton profil actuellement.');
  body += `<div class="filter-row">
    <label class="switch"><input type="checkbox" id="zeroDep" ${store.profile.filtreZeroDepense ? 'checked' : ''}><span class="slider"></span></label>
    <div><strong>Filtre « Zéro dépense supplémentaire »</strong><br><small>${sousFiltre}</small></div>
  </div>`;

  const tmiSource = store.profile.sourceAvis && typeof store.profile.tmiExacte === 'number'
    ? `<span class="tmi-exact">✓ d'après ton avis d'impôt</span>`
    : `<span class="tmi-est">estimée — <button class="lien-inline" data-go="avis-import">affiner avec mon avis</button></span>`;
  body += `<p class="tmi-line">Tranche marginale : <strong>${Math.round(tmi * 100)} %</strong> ${tmiSource}</p>`;

  if (out.encartPro) {
    body += `<div class="encart-pro">🧑‍⚖️ <strong>Situation particulière détectée.</strong> Pour ${esc(libelleSituation(store.profile.situationParticuliere))}, consulte un professionnel (notaire / CGP / expert-comptable). On ne simule pas ce cas.</div>`;
  }
  out.bannieres.forEach((b) => { body += `<div class="banniere">💡 ${esc(b)}</div>`; });

  if (out.leviers.length === 0) {
    body += `<p class="empty">Aucun levier « zéro dépense » ne ressort nettement pour ce profil. Désactive le filtre pour voir les options de dépense défiscalisée, ou explore la bibliothèque.</p>`;
  } else {
    const cards = out.leviers.map((item, idx) => {
      const masque = !store.premium && idx >= 3; // gratuit : top 3 chiffrés (§9)
      return leverCard(item, masque);
    }).join('');
    body += `<div class="lever-list">${cards}</div>`;
    if (!store.premium && out.leviers.length > 3) {
      body += `<button class="btn-primary" data-go="paywall">Débloquer tous les leviers chiffrés</button>`;
    }
  }

  body += `<button class="btn-ghost" data-go="niches">🗂️ Voir toutes les niches fiscales & leur adéquation</button>`;
  body += `<button class="btn-ghost" data-go="droits">🤝 Explorer mes droits sociaux (CAF, aides…)</button>`;
  body += `<button class="btn-ghost" data-go="chiffrage">💶 Chiffrer mes économies en euros réels</button>`;
  body += `<button class="btn-ghost" data-go="verif-declaration">✅ Vérifier ma déclaration avant de l'envoyer</button>`;
  body += `<button class="btn-ghost" data-go="evenements">🔀 J'ai un événement de vie (naissance, déménagement…)</button>`;
  body += `<button class="btn-ghost" data-go="prospective">🔮 Ce qui change — lois en cours & budget 2027</button>`;
  body += `<button class="btn-ghost" data-go="programmes">🗳️ Programmes 2027 : impact sur moi</button>`;

  return `<div class="screen">${header('Ton bilan d\'orientation')}
    <div class="scroll">
      ${badge()}
      ${body}
      ${bandeauLegal()}
    </div>
    ${tabbar()}
  </div>`;
}

function libelleSituation(s) {
  return { SUCCESSION: 'une succession', EXPATRIATION: 'une expatriation', CREATION_ENTREPRISE: "une création d'entreprise", GROS_PATRIMOINE: 'un patrimoine important' }[s] || 'cette situation';
}

function screenLeverDetail() {
  const lever = CATALOGUE.find((l) => l.id === store.currentLeverId);
  if (!lever) return screenBilan();
  const result = lever.calcule(store.profile, store.data.fiscalParams);
  const surv = (store.data.veille.surveillances || []).find((s) => (s.leviers || []).includes(lever.id));
  return `<div class="screen">${header(lever.titre, 'bilan')}
    <div class="scroll">
      <div class="detail-top">${tag(result.coutNet)}</div>
      <h2 class="detail-title">${esc(lever.titre)}</h2>
      <div class="calc-box"><span class="calc-label">Calcul illustratif</span><p>${esc(result.texteCalcul)}</p><small>Estimation, à vérifier sur impots.gouv.fr.</small></div>
      ${result.avertissement ? `<p class="warn">⚠️ ${esc(result.avertissement)}</p>` : ''}
      ${surv ? `<div class="veille-box">⚠️ <strong>Règle susceptible d'évoluer</strong> (${esc(surv.horizon)}).<br>${esc(surv.nature_risque)}<br><small>Montant à jour pour ${store.data.fiscalParams.annee_declaration}. Statut : ${esc(surv.statut_actuel)}.</small></div>` : ''}
      <h3 class="section-h">Où agir</h3>
      <ol class="ou-agir">${lever.ouAgir.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
      ${blocCases(lever.id)}
      <h3 class="section-h">Sources</h3>
      <p class="sources">${lever.sources.map(srcLink).join('')}</p>
      <button class="btn-primary" data-module="${lever.moduleId}">Apprendre en 60 s</button>
      ${bandeauLegal()}
    </div>
  </div>`;
}

function screenModule() {
  const m = store.data.modules.find((x) => x.id === store.currentModuleId);
  if (!m) return screenBilan();
  // Garde-fou : un module premium non débloqué renvoie au paywall.
  if (m.premium && !store.premium) return screenPaywall('Ce module avancé fait partie d\'OptiBoussole Premium.');
  const prog = store.progression[m.id] || {};
  return `<div class="screen">${header('Apprendre', store.currentLeverId ? 'lever-detail' : 'library')}
    <div class="scroll module">
      <div class="module-top">${tag(m.coutNet)}<span class="niveau">${esc(m.niveau)}</span></div>
      <h2>${esc(m.titre)}</h2>
      <p class="accroche">${esc(m.accroche)}</p>
      <div class="module-section"><span class="ms-label">En clair</span><p>${esc(m.contenu)}</p></div>
      ${m.piege ? `<div class="piege">⚠️ <strong>Le piège :</strong> ${esc(m.piege)}</div>` : ''}
      <div class="module-section"><span class="ms-label">Pour qui</span><p>${esc(m.pourQui)}</p></div>
      <div class="module-section"><span class="ms-label">Le calcul</span><p>${esc(m.calcul)}</p></div>
      <div class="module-section"><span class="ms-label">Où agir</span><ul>${m.ouAgir.map((s) => `<li>${esc(s)}</li>`).join('')}</ul></div>
      <p class="sources">${m.sources.map(srcLink).join('')}</p>

      <div class="quiz" id="quiz" data-answer="${m.quiz.bonneReponse}">
        <h3>Quiz éclair</h3>
        <p class="quiz-q">${esc(m.quiz.question)}</p>
        <div class="quiz-opts">${m.quiz.options.map((o, i) => `<button class="quiz-opt" data-quiz="${i}">${esc(o)}</button>`).join('')}</div>
        <p class="quiz-explain" hidden>${esc(m.quiz.explication)}</p>
      </div>

      <button class="btn-ghost" data-action="approfondir" data-module-id="${m.id}">💬 Demander des précisions</button>
      <div class="approfondir-out" id="approOut" hidden></div>

      ${prog.fait ? '<p class="done-flag">✓ Module terminé</p>' : ''}
      ${bandeauLegal()}
    </div>
  </div>`;
}

function screenLibrary() {
  const carte = (m) => {
    const prog = store.progression[m.id] || {};
    const verrou = m.premium && !store.premium;
    // Module premium non débloqué -> renvoie au paywall ; sinon ouvre le module.
    const action = verrou ? `data-go="paywall"` : `data-module="${m.id}"`;
    return `<button class="lib-card${verrou ? ' lib-card-prem' : ''}" ${action}>
        <div class="lib-top">${tag(m.coutNet)}${verrou ? '<span class="lock">🔒</span>' : (prog.fait ? '<span class="done-dot">✓</span>' : '')}</div>
        <h3>${esc(m.titre)}</h3>
        <p>${esc(m.accroche)}</p>
        <span class="niveau">${esc(m.niveau)}${m.premium ? ' · Premium' : ''}</span>
      </button>`;
  };
  const mods = store.data.modules.slice().sort((a, b) => a.ordre - b.ordre);
  const socle = mods.filter((m) => !m.premium).map(carte).join('');
  const avances = mods.filter((m) => m.premium).map(carte).join('');
  return `<div class="screen">${header('Bibliothèque')}
    <div class="scroll">
      ${badge()}
      <p class="lib-intro">Modules de 60 secondes. Le socle (0–5) est gratuit et disponible hors-ligne.</p>
      <div class="lib-grid">${socle}</div>
      <h3 class="section-h">Modules avancés ${store.premium ? '' : '· Premium'}</h3>
      <p class="lib-intro">PER, assurance-vie, PEA, frais réels (barème km), rénovation énergétique.${store.premium ? '' : ' Débloque-les avec Premium.'}</p>
      <div class="lib-grid">${avances}</div>
      ${bandeauLegal()}
    </div>
    ${tabbar()}
  </div>`;
}

function screenChecklist() {
  if (!store.premium) return screenPaywall('La checklist d\'actions datée et les rappels saisonniers sont une fonctionnalité Premium.');
  const out = orienter(store.profile, store.data.fiscalParams, store.data.veille);
  const items = out.leviers.flatMap((it) => it.lever.ouAgir.map((a) => ({ titre: it.lever.titre, action: a })));
  const moisRappels = rappelsSaisonniers();
  return `<div class="screen">${header('Ma checklist')}
    <div class="scroll">
      ${moisRappels ? `<div class="banniere">⏰ ${esc(moisRappels)}</div>` : ''}
      <h3 class="section-h">À faire pour mon profil</h3>
      <ul class="checklist">${items.map((it, i) => `<li><label><input type="checkbox" data-check="${i}"> <strong>${esc(it.titre)}</strong> — ${esc(it.action)}</label></li>`).join('')}</ul>
      <h3 class="section-h">Échéances de l'année</h3>
      <ul class="rappels">
        <li>📅 <strong>Avril–juin</strong> : campagne de déclaration → vérifie tes crédits/réductions (date limite selon ta zone).</li>
        <li>📅 <strong>31 décembre</strong> : dernier moment pour verser sur PER/PEE au titre de l'année.</li>
      </ul>
      <button class="btn-ghost" data-go="verif-declaration">✅ Vérifier ma déclaration avant de l'envoyer</button>
      <button class="btn-ghost" data-action="exportIcs">📅 Ajouter ces échéances à mon agenda (.ics)</button>
      <p class="case-verif">Le fichier .ics est généré sur ton appareil (aucun envoi). Les dates sont des rappels indicatifs.</p>
      ${bandeauLegal()}
    </div>
    ${tabbar()}
  </div>`;
}

function rappelsSaisonniers() {
  const m = new Date().getMonth() + 1;
  if (m >= 4 && m <= 6) return 'Campagne de déclaration en cours : vérifie que tu n\'oublies aucun crédit ni réduction.';
  if (m === 12) return 'Fin d\'année : dernier moment pour verser sur PER/PEE au titre de l\'année.';
  return null;
}

// ── Vérif pré-déclaration (Premium) : checklist personnalisée AVANT d'envoyer la 2042.
// 100 % pédagogique : on liste, selon le profil, ce qu'il ne faut pas oublier (revenus
// pré-remplis à vérifier, crédits/réductions et leurs cases, plafond PER, après-avis).
// On ne remplit ni ne transmet rien — la déclaration en ligne fait foi.
function screenVerifDeclaration() {
  if (!store.premium) return screenPaywall("La vérification pré-déclaration — une checklist personnalisée à passer avant d'envoyer ta déclaration — est une fonctionnalité Premium.");
  if (!store.profile) return screenOnboarding();
  const out = orienter({ ...store.profile, filtreZeroDepense: false }, store.data.fiscalParams, store.data.veille);
  const ci = (t) => `<li><label><input type="checkbox"> ${esc(t)}</label></li>`;
  const blocsLeviers = out.leviers.map(({ lever }) => {
    const actions = (lever.ouAgir || []).map((a) => `<li>${esc(a)}</li>`).join('');
    return `<article class="niche-card niche-ok">
      <h3>${esc(lever.titre)}</h3>
      ${actions ? `<ul class="ou-agir">${actions}</ul>` : ''}
      ${blocCases(lever.id)}
    </article>`;
  }).join('');
  const per = (store.profile.sourceAvis && typeof store.profile.plafondPERExact === 'number' && store.profile.plafondPERExact > 0)
    ? `Ton plafond de déduction PER disponible : <strong>${EURO(store.profile.plafondPERExact)}</strong> (lu sur ton avis). Un versement avant le 31/12 réduit l'impôt de cette année.`
    : `Vérifie ton plafond PER sur ton avis (cadre « Plafond épargne retraite ») avant tout versement déductible.`;
  return `<div class="screen">${header('Vérif pré-déclaration', 'checklist')}
    <div class="scroll">
      ${badge()}
      <p class="lib-intro">Une checklist à passer <strong>avant d'envoyer ta déclaration ${esc(String(store.data.fiscalParams.annee_declaration))}</strong>, personnalisée selon ton profil. On ne remplit rien à ta place : on t'évite les oublis.</p>

      <h3 class="section-h">1. Les bases à vérifier</h3>
      <ul class="checklist">
        ${ci('Situation de famille à jour (mariage, Pacs, séparation, décès, naissance).')}
        ${ci('Revenus pré-remplis (salaires, pensions, chômage) : comparer aux montants réels reçus.')}
        ${ci('Un changement en ' + String(store.data.fiscalParams.annee_revenus) + ' (déménagement, enfant, emploi) à répercuter.')}
        ${ci('RIB à jour pour un éventuel remboursement.')}
      </ul>

      <h3 class="section-h">2. Crédits & réductions à ne pas oublier (ton profil)</h3>
      <p class="lib-intro">D'après tes réponses, vérifie que ces leviers sont bien déclarés — beaucoup de cases sont pré-remplies, mais pas toutes.</p>
      ${blocsLeviers || '<p class="empty">Aucun levier spécifique détecté : vérifie quand même les crédits habituels (emploi à domicile, dons, frais de garde).</p>'}

      <h3 class="section-h">3. Épargne retraite (PER)</h3>
      <div class="veille-box">🔎 ${per}</div>

      <h3 class="section-h">4. Après réception de l'avis</h3>
      <ul class="checklist">
        ${ci('Vérifier que tes crédits/réductions apparaissent bien sur l\'avis.')}
        ${ci('Comparer l\'impôt calculé à ton estimation (écran « Mon chiffrage »).')}
        ${ci('Conserver justificatifs et reçus 3 ans (en cas de contrôle).')}
      </ul>

      <p class="case-verif">Checklist indicative et pédagogique — ta déclaration en ligne et impots.gouv.fr font foi. On ne transmet rien à ta place.</p>
      ${bandeauLegal()}
    </div>
    ${tabbar()}
  </div>`;
}

function screenPaywall(msg) {
  return `<div class="screen">${header('Premium', 'bilan')}
    <div class="scroll paywall">
      <div class="paywall-hero">🔓<h2>Passe à OptiBoussole Premium</h2><p>${esc(msg || 'Moins cher qu\'une heure de conseiller — pour passer de comprendre à agir.')}</p></div>
      <div class="compare">
        <div class="col"><h3>Gratuit</h3><ul><li>Modules 0–5</li><li>Bilan : top 3 leviers</li><li>Filtre zéro dépense</li><li>Simulateur PER (euros réels)</li><li>Droits sociaux (OpenFisca)</li></ul></div>
        <div class="col col-prem"><h3>Premium</h3><ul><li>Tous les leviers chiffrés</li><li>Bibliothèque complète (modules avancés)</li><li>Checklist + rappels saisonniers</li><li>Vérif pré-déclaration</li></ul></div>
      </div>
      <div class="paywall-cta">
        <button class="btn-primary" data-action="subscribe">Passer à Premium</button>
        <button class="btn-ghost" data-action="enterKey">J'ai déjà une clé d'activation</button>
      </div>
      <p class="paywall-note">💳 Paiement sécurisé par Stripe. La clé d'activation reçue fonctionne sur tous tes appareils (web et mobile). <a class="lien-inline" href="/cgv">CGV</a> · <a class="lien-inline" href="/mentions-legales">Mentions légales</a></p>
      ${bandeauLegal()}
    </div>
    ${tabbar()}
  </div>`;
}

// Écran d'activation par clé (après paiement, ou sur un nouvel appareil).
function screenLicence() {
  return `<div class="screen">${header('Activer Premium', 'paywall')}
    <div class="scroll">
      <h2 class="detail-title">Activer avec ma clé</h2>
      <p class="lib-intro">Saisis la clé d'activation reçue après ton paiement (format OB-XXXX-XXXX-XXXX-XXXX). Elle fonctionne sur tous tes appareils, web et mobile.</p>
      <div class="champs">
        <label class="champ-row"><span class="champ-label">Clé d'activation</span>
          <span class="champ-input"><input type="text" id="licKey" placeholder="OB-XXXX-XXXX-XXXX-XXXX" autocomplete="off" spellcheck="false" autocapitalize="characters"></span></label>
      </div>
      <button class="btn-primary" data-action="licValider">Activer</button>
      <div class="appro-card" id="licOut" hidden></div>
      <p class="case-verif">Pas encore de clé ? <button class="lien-inline" data-action="subscribe">Passer à Premium</button>. Clé perdue ? Vérifie l'email de confirmation reçu après l'achat.</p>
      ${bandeauLegal()}
    </div>
    ${tabbar()}
  </div>`;
}

// ── Import de l'avis d'imposition (v2, SPEC §5/§12) ──
// Tout se passe SUR L'APPAREIL : le fichier est lu en local (pdf.js / OCR), seuls
// quelques chiffres sont extraits, le document n'est jamais envoyé ni conservé.
function screenAvisImport() {
  return `<div class="screen">${header('Importer mon avis', 'settings')}
    <div class="scroll">
      <div class="avis-intro">
        <h2>Affine ton bilan avec ton avis d'impôt</h2>
        <p>En lisant ton avis, l'app remplace ses estimations par <strong>tes vrais chiffres</strong> :
        taux marginal exact, nombre de parts, et surtout ton <strong>plafond PER personnel</strong>.</p>
      </div>
      <div class="avis-privacy">
        🔒 <strong>Confidentialité.</strong> Ton document est analysé <strong>uniquement sur cet appareil</strong>.
        Rien n'est envoyé sur un serveur. On n'en garde que quelques chiffres ; le fichier est aussitôt oublié.
        Tu pourras tout vérifier et corriger avant validation.
      </div>
      <label class="avis-drop" for="avisFile">
        <span class="avis-drop-icon">📄</span>
        <span><strong>Choisir mon avis</strong><br><small>PDF (impots.gouv.fr) ou photo de l'avis papier</small></span>
        <input type="file" id="avisFile" accept="application/pdf,image/*" hidden>
      </label>
      <div id="avisStatus" class="avis-status" hidden></div>
      <p class="avis-or">— ou —</p>
      <button class="btn-ghost" data-action="avisManuel">Saisir mes chiffres à la main</button>
      ${bandeauLegal()}
    </div>
  </div>`;
}

function champRow(label, key, value, type = 'number', suffix = '', hint = '') {
  const v = value == null ? '' : (type === 'pct' ? Math.round(value * 100) : value);
  const vide = value == null;
  return `<label class="champ-row${vide ? ' champ-vide' : ''}">
    <span class="champ-label">${esc(label)}${hint ? `<small class="champ-hint">${esc(hint)}</small>` : ''}</span>
    <span class="champ-input"><input type="number" step="any" data-champ="${key}" data-type="${type}" value="${v}" inputmode="decimal" placeholder="${vide ? 'à saisir' : ''}">${suffix ? `<em>${esc(suffix)}</em>` : ''}</span>
  </label>`;
}

// Estimation INDICATIVE du nombre d'enfants/personnes à charge depuis les parts.
// Ambigu (une demi-part peut être un enfant, un parent isolé ou une invalidité) : sert
// uniquement de suggestion à confirmer, jamais de valeur imposée.
function enfantsDepuisParts(parts, sit) {
  if (typeof parts !== 'number') return null;
  const base = sit === 'COUPLE' ? 2 : 1;
  let extra = parts - base;
  if (sit === 'PARENT_ISOLE') extra -= 0.5;
  if (extra <= 0) return 0;
  if (extra <= 1) return Math.round(extra / 0.5); // 0,5 part / enfant pour les 2 premiers
  return 2 + Math.round(extra - 1); // 1 part / enfant au-delà du 2e
}

function screenAvisValidation() {
  const a = store.avis || { champs: {}, confiance: 'FAIBLE', avertissements: [] };
  const c = a.champs;
  const confBadge = { BONNE: '🟢 Bonne lecture', PARTIELLE: '🟠 Lecture partielle', FAIBLE: '🔴 Lecture difficile' }[a.confiance] || '';
  // Personnes à charge : pré-rempli (avis si lu, sinon réponse du profilage), avec une
  // suggestion déduite des parts. Met à jour nbCharges → adéquation des aides recalculée.
  const sit = store.profile && store.profile.situationFamiliale;
  const nbEnfPre = (c.personnesACharge != null) ? c.personnesACharge
    : (store.profile && typeof store.profile.nbCharges === 'number' ? store.profile.nbCharges : null);
  const sugg = enfantsDepuisParts(c.nombreParts, sit);
  const hintEnf = c.nombreParts != null
    ? `d'après tes ${c.nombreParts} part(s)${sugg != null ? `, ~${sugg} à charge` : ''} — vérifie`
    : 'enfants/personnes à charge — adapte les aides proposées';
  return `<div class="screen">${header('Vérifie tes chiffres', 'avis-import')}
    <div class="scroll">
      <div class="avis-conf avis-conf-${a.confiance}">${confBadge} — <strong>vérifie et corrige</strong> avant de valider. L'app ne devine jamais à ta place.</div>
      ${a.avertissements.map((w) => `<p class="warn">⚠️ ${esc(w)}</p>`).join('')}
      <div class="champs">
        ${champRow("Revenu net imposable", 'revenuNetImposable', c.revenuNetImposable, 'number', '€', 'ligne « Revenu imposable »')}
        ${champRow("Nombre de parts", 'nombreParts', c.nombreParts, 'number', 'parts', 'en haut de l\'avis')}
        ${champRow("Enfants / personnes à charge", 'personnesACharge', nbEnfPre, 'number', '', hintEnf)}
        ${champRow("Taux marginal (TMI)", 'tmi', c.tmi, 'pct', '%', 'cadre « Taux marginal d\'imposition »')}
        ${champRow("Plafond épargne retraite (PER)", 'plafondPER', c.plafondPER, 'number', '€', 'cadre « Plafond épargne retraite » → ligne « Plafond pour les cotisations versées »')}
        ${champRow("Impôt net", 'impotNet', c.impotNet, 'number', '€', 'ligne « Impôt net » / « Impôt sur le revenu net »')}
      </div>
      <button class="btn-primary" data-action="avisValider">Utiliser ces chiffres dans mon bilan</button>
      <button class="btn-ghost" data-action="avisAnnuler">Annuler</button>
      <p class="avis-privacy-mini">🔒 Ces valeurs restent sur ton appareil. Le document importé n'a pas été conservé.</p>
      ${bandeauLegal()}
    </div>
  </div>`;
}

// ── Niches fiscales : panorama + adéquation au profil ─────────────────────────
const NICHE_LABEL = {
  ADAPTEE: { txt: '✅ Adaptée à ton profil', cls: 'niche-ok', ordre: 0 },
  SOUS_CONDITIONS: { txt: '🟠 Sous conditions', cls: 'niche-cond', ordre: 1 },
  A_EXPLORER: { txt: '🔎 À explorer', cls: 'niche-expl', ordre: 2 },
  SANS_OBJET: { txt: '⚪️ Sans objet pour toi', cls: 'niche-na', ordre: 3 },
};
const NICHE_TYPE = {
  CREDIT: 'Crédit d\'impôt', REDUCTION: 'Réduction d\'impôt', DEDUCTION: 'Déduction du revenu',
  EXONERATION: 'Exonération', AIDE: 'Aide',
};

// ── Cases de déclaration (« À déclarer ») — données versionnées cases-declaration.json
// L'id du levier credit_domicile correspond à la niche credit_emploi_domicile.
const CASE_ALIAS = { credit_domicile: 'credit_emploi_domicile' };
function blocCases(id) {
  const map = (store.data && store.data.casesDeclaration) || {};
  const c = map[id] || map[CASE_ALIAS[id]];
  if (!c) return '';
  const form = c.form && c.form !== '—' ? `<span class="case-form">Formulaire ${esc(c.form)}</span>` : '';
  const lignes = (c.lignes || []).map((l) => `<li><span class="case-num">${esc(l.case)}</span><span>${esc(l.libelle)}</span></li>`).join('');
  const note = c.note ? `<p class="case-note">${esc(c.note)}</p>` : '';
  return `<div class="cases-decl">
    <div class="cases-head">📋 À déclarer ${form}</div>
    ${lignes ? `<ul class="cases-list">${lignes}</ul>` : ''}
    ${note}
    <p class="case-verif">Cases indicatives (campagne ${esc(store.data.casesVersion || '')}) — à vérifier sur ta déclaration en ligne ; beaucoup sont déjà pré-remplies.</p>
  </div>`;
}

function nicheCard({ niche, statut, raison }) {
  const L = NICHE_LABEL[statut] || NICHE_LABEL.A_EXPLORER;
  const aLevier = niche.leverId && CATALOGUE.find((l) => l.id === niche.leverId);
  return `<article class="niche-card ${L.cls}">
    <div class="niche-head">${tag(niche.coutNet)}<span class="niche-statut">${L.txt}</span>${niche.type ? `<span class="niche-type">${esc(NICHE_TYPE[niche.type] || niche.type)}</span>` : ''}</div>
    <h3>${esc(niche.titre)}</h3>
    <p class="niche-principe">${esc(niche.principe)}</p>
    <p class="niche-raison">${esc(raison)}</p>
    <ul class="niche-cond">${(niche.conditionsClefs || []).map((c) => `<li>${esc(c)}</li>`).join('')}</ul>
    ${niche.plafonnement_global ? '<p class="niche-plafond">↳ Entre dans le plafond global des niches (10 000 €/an).</p>' : ''}
    <div class="niche-actions">
      ${niche.moduleId ? `<button class="btn-small" data-module="${niche.moduleId}">Apprendre (60 s)</button>` : ''}
      ${aLevier ? `<button class="btn-small btn-small-ghost" data-lever-detail="${niche.leverId}">Où agir</button>` : ''}
    </div>
    ${blocCases(niche.id)}
    <p class="niche-src">${(niche.sources || []).map(srcLink).join('')}${niche.article ? `<span class="src src-cgi">${esc(niche.article)}</span>` : ''}</p>
  </article>`;
}

function screenNiches() {
  const niches = store.data.niches || [];
  if (!store.profile) return screenOnboarding();
  const res = adequationNiches(store.profile, niches, store.data.fiscalParams);
  const cats = store.data.nichesCategories || [];

  // Regroupement par catégorie (si dispo), tri interne par pertinence pour le profil.
  let corps = '';
  if (cats.length) {
    const byId = {};
    res.forEach((r) => { (byId[r.niche.categorie] = byId[r.niche.categorie] || []).push(r); });
    corps = cats.map((cat) => {
      const items = (byId[cat.id] || []).sort((a, b) => NICHE_LABEL[a.statut].ordre - NICHE_LABEL[b.statut].ordre);
      if (!items.length) return '';
      return `<h3 class="section-h">${esc(cat.titre)}</h3><div class="niche-list">${items.map(nicheCard).join('')}</div>`;
    }).join('');
  } else {
    const sorted = res.slice().sort((a, b) => NICHE_LABEL[a.statut].ordre - NICHE_LABEL[b.statut].ordre);
    corps = `<div class="niche-list">${sorted.map(nicheCard).join('')}</div>`;
  }

  const nbAdaptees = res.filter((r) => r.statut === 'ADAPTEE').length;

  return `<div class="screen">${header('Niches fiscales', 'bilan')}
    <div class="scroll">
      ${badge()}
      <p class="lib-intro">Panorama des principaux dispositifs accessibles aux particuliers (${res.length}), classés selon <strong>ton profil déclaré</strong>. <strong>${nbAdaptees}</strong> ressortent comme adaptées. Indicatif et non exhaustif — l'éligibilité exacte se vérifie sur impots.gouv.fr.</p>
      ${corps}
      ${bandeauLegal()}
    </div>
    ${tabbar()}
  </div>`;
}

// ── Droits sociaux : panorama + adéquation au profil + chiffrage opt-in ───
const DROIT_LABEL = {
  PRIORITAIRE: { txt: '🟢 À simuler en priorité', cls: 'niche-ok', ordre: 0 },
  A_EXPLORER: { txt: '🔎 À explorer', cls: 'niche-expl', ordre: 1 },
  PEU_PROBABLE: { txt: '⚪️ Peu probable', cls: 'niche-na', ordre: 2 },
};

function droitCard({ aide, statut, raison }) {
  const L = DROIT_LABEL[statut] || DROIT_LABEL.A_EXPLORER;
  return `<article class="niche-card ${L.cls}">
    <div class="niche-head"><span class="niche-statut">${L.txt}</span>${aide.organisme ? `<span class="niche-type">${esc(aide.organisme)}</span>` : ''}</div>
    <h3>${esc(aide.titre)}</h3>
    <p class="niche-principe">${esc(aide.principe)}</p>
    <p class="niche-raison">${esc(raison)}</p>
    <ul class="niche-cond">${(aide.conditionsClefs || []).map((c) => `<li>${esc(c)}</li>`).join('')}</ul>
    <div class="niche-actions">
      ${aide.lien ? `<a class="btn-small btn-small-ghost" href="${esc(aide.lien)}" target="_blank" rel="noopener">En savoir plus ↗</a>` : ''}
    </div>
    <p class="niche-src">${(aide.sources || []).map(srcLink).join('')}</p>
  </article>`;
}

function blocEstimationDroits() {
  const p = store.profile || {};
  // Pré-remplissage doux à partir du profil (jamais de valeur exacte devinée).
  const couple = p.situationFamiliale === 'COUPLE' ? 'COUPLE' : 'SEUL';
  const nbEnf = Number(p.nbCharges) || 0;
  // Contexte « événement de vie » : si on arrive depuis un parcours, on adapte le titre,
  // l'intro et le libellé du revenu (cf. estimation dans evenements-vie.json). L'estimation
  // OpenFisca porte toujours sur les RESSOURCES ACTUELLES — les libellés guident sans tromper.
  const ev = store.estimationContexte ? (store.data.evenements || []).find((x) => x.id === store.estimationContexte) : null;
  const ctx = (ev && ev.estimation) || {};
  // Pré-remplissage du revenu : milieu de la tranche déclarée au profil (jamais un montant
  // exact). Désactivé (noPrefill) pour les événements où le revenu courant a changé
  // (perte d'emploi, retraite, séparation) : la tranche du profil n'est plus pertinente.
  const REV_MID = { '<1500': 1200, '1500-2500': 2000, '2500-4000': 3200, '4000-6000': 5000, '>6000': 7000 };
  const revPre = ctx.noPrefill ? '' : (REV_MID[p.revenuMensuelFoyer] || '');
  const revHintBase = ctx.revenuHint || 'salaires nets, hors prestations';
  const revHint = revPre ? 'estimé depuis ta tranche de profil — ajuste avec ton montant exact' : revHintBase;
  const revenuLabel = ctx.revenuLabel || 'Revenu net mensuel du foyer';
  const titre = ctx.titre || "Estimer mes aides (RSA, prime d'activité, logement, prestations familiales…)";
  const banniereCtx = ctx.intro ? `<div class="banniere">🔀 ${esc(ctx.intro)}</div>` : '';
  // Loyer pré-rempli depuis la tranche du profil (milieu), modifiable.
  const LOYER_MID = { '<500': 400, '500-800': 650, '800-1200': 1000, '>1200': 1400 };
  const loyerPre = LOYER_MID[p.loyer] || '';
  return `<div class="droits-estim">
    <h3 class="section-h">${esc(titre)}</h3>
    ${banniereCtx}
    <div class="avis-conf avis-conf-PARTIELLE">
      ⚠️ <strong>Ce calcul sort de ton appareil.</strong> À ta demande, les éléments saisis ci-dessous
      (sans nom ni identité) sont envoyés au moteur public <strong>OpenFisca</strong> de l'État pour produire
      une estimation indicative. Le reste d'OptiBoussole, lui, ne transmet rien. Le simulateur officiel reste la référence.
    </div>
    <div class="champs">
      <label class="champ-row"><span class="champ-label">${esc(revenuLabel)}<small class="champ-hint">${esc(revHint)}</small></span>
        <span class="champ-input"><input type="number" step="any" inputmode="decimal" id="estRevenu" value="${revPre}" placeholder="ex : 1500"><em>€</em></span></label>
      <label class="champ-row"><span class="champ-label">Situation</span>
        <span class="champ-input"><select id="estSituation"><option value="SEUL"${couple === 'SEUL' ? ' selected' : ''}>Seul(e)</option><option value="COUPLE"${couple === 'COUPLE' ? ' selected' : ''}>En couple</option></select></span></label>
      <label class="champ-row"><span class="champ-label">Enfants à charge</span>
        <span class="champ-input"><input type="number" step="1" min="0" inputmode="numeric" id="estEnfants" value="${nbEnf}"></span></label>
      <label class="champ-row"><span class="champ-label">Loyer mensuel<small class="champ-hint">0 si tu n'es pas locataire</small></span>
        <span class="champ-input"><input type="number" step="any" inputmode="decimal" id="estLoyer" value="${loyerPre}" placeholder="ex : 700"><em>€</em></span></label>
      <label class="champ-row"><span class="champ-label">Code postal<small class="champ-hint">facultatif — affine la zone de l'aide au logement</small></span>
        <span class="champ-input"><input type="text" inputmode="numeric" id="estCodePostal" placeholder="ex : 75011" maxlength="5"></span></label>
    </div>
    <button class="btn-primary" data-action="estimerDroits">Estimer avec OpenFisca</button>
    <div class="approfondir-out" id="estimOut" hidden></div>
    <p class="avis-privacy-mini">🔒 Aucune donnée nominative n'est demandée ni conservée. Estimation indicative, non opposable.</p>
  </div>`;
}

// Tranche de revenu (clé de REV_ORDRE) depuis un montant mensuel exact.
function trancheRevenu(m) {
  const v = Number(m) || 0;
  if (v < 1500) return '<1500';
  if (v < 2500) return '1500-2500';
  if (v < 4000) return '2500-4000';
  if (v < 6000) return '4000-6000';
  return '>6000';
}

// Profil « effectif » pour l'adéquation des aides : le profil déclaré, surchargé par les
// éléments saisis dans l'estimateur (s'ils existent). C'est ce qui rend le panorama
// COHÉRENT avec ce que l'utilisateur vient de renseigner juste au-dessus.
function profilEffectif() {
  const base = store.profile || {};
  const e = store.estimInputs;
  if (!e) return base;
  // Statut professionnel déduit du parcours « événement de vie » (ex. perte d'emploi →
  // SANS_EMPLOI, retraite → RETRAITE), s'il est défini dans evenements-vie.json. Sinon on
  // conserve le statut déclaré au profil. Cela rend cohérents l'ASS, l'Aspa, l'APA…
  const ev = store.estimationContexte ? (store.data.evenements || []).find((x) => x.id === store.estimationContexte) : null;
  const statutCtx = ev && ev.estimation && ev.estimation.statut;
  return {
    ...base,
    revenuMensuelFoyer: trancheRevenu(e.revenuNetMensuel),
    // « Seul » ne distingue pas célibataire / parent isolé : on conserve le statut isolé du
    // profil s'il existe (il ouvre l'ASF), sinon célibataire.
    situationFamiliale: e.situation === 'COUPLE' ? 'COUPLE' : (base.situationFamiliale === 'PARENT_ISOLE' ? 'PARENT_ISOLE' : 'CELIBATAIRE'),
    nbCharges: Number(e.nbEnfants) || 0,
    logement: Number(e.loyer) > 0 ? 'LOCATAIRE' : (base.logement || ''),
    statut: statutCtx || base.statut,
  };
}

// Panorama des aides regroupées par NIVEAU DE PRIORITÉ (ordre global) : à simuler en
// priorité → à explorer → peu probable. Recalculable en place après une estimation
// (cf. estimerDroits) pour rester cohérent avec les éléments saisis.
function panoramaDroits(profil) {
  const aides = store.data.droits || [];
  const res = adequationDroits(profil, aides);
  const ordreStatuts = ['PRIORITAIRE', 'A_EXPLORER', 'PEU_PROBABLE'];
  const corps = ordreStatuts.map((st) => {
    const items = res.filter((r) => r.statut === st);
    if (!items.length) return '';
    return `<h3 class="section-h">${DROIT_LABEL[st].txt} (${items.length})</h3><div class="niche-list">${items.map(droitCard).join('')}</div>`;
  }).join('');
  const selon = store.estimInputs ? "d'après les éléments saisis" : 'pour ton profil';
  return `<h3 class="section-h">Panorama des aides (${res.length}) — classées par priorité ${selon}</h3>${corps}`;
}

function screenDroits() {
  if (!store.profile) return screenOnboarding();
  const simulateur = store.data.droitsSimulateur || 'https://www.mesdroitssociaux.gouv.fr';
  return `<div class="screen">${header('Droits sociaux', store.droitsRetour || 'bilan')}
    <div class="scroll">
      ${badge()}
      <p class="lib-intro">Renseigne tes montants pour estimer tes aides, puis explore le panorama des dispositifs. Pour beaucoup de profils, des droits non réclamés pèsent plus lourd que toute optimisation fiscale.</p>
      ${blocEstimationDroits()}
      <a class="btn-primary" href="${esc(simulateur)}" target="_blank" rel="noopener">🧮 Ouvrir le simulateur officiel ↗</a>
      <div id="droitsPanorama">${panoramaDroits(profilEffectif())}</div>
      ${bandeauLegal()}
    </div>
    ${tabbar()}
  </div>`;
}

// ── Parcours « événements de vie » : orientation à l'occasion d'un changement ──
// Données versionnées evenements-vie.json. 100 % pédagogique : on oriente sur les
// démarches, les impacts fiscaux et les droits à vérifier — aucun montant conseillé,
// aucune démarche faite à la place de l'utilisateur. Renvoie vers les outils existants
// (droits sociaux, « À déclarer ») et vers les sources officielles.
function screenEvenements() {
  if (!store.profile) return screenOnboarding();
  const events = store.data.evenements || [];
  if (!events.length) {
    return `<div class="screen">${header('Événements de vie', 'bilan')}
      <div class="scroll">${badge()}<p class="empty">Les parcours « événement de vie » ne sont pas disponibles hors-ligne pour le moment. Reconnecte-toi pour les charger.</p>${bandeauLegal()}</div>${tabbar()}</div>`;
  }
  const cards = events.map((ev) => `<button class="lib-card" data-event="${esc(ev.id)}">
      <div class="lib-top"><span class="event-emoji">${ev.emoji || '•'}</span></div>
      <h3>${esc(ev.titre)}</h3>
      <p>${esc(ev.accroche || '')}</p>
    </button>`).join('');
  return `<div class="screen">${header('Événements de vie', 'bilan')}
    <div class="scroll">
      ${badge()}
      <p class="lib-intro">Un changement de situation ? Choisis l'événement : OptiBoussole t'oriente sur les démarches, les impacts fiscaux et les droits à vérifier. On ne fait aucune démarche à ta place et on ne conseille aucun montant.</p>
      <div class="lib-grid">${cards}</div>
      ${bandeauLegal()}
    </div>
    ${tabbar()}
  </div>`;
}

function screenEvenementDetail() {
  const ev = (store.data.evenements || []).find((x) => x.id === store.currentEventId);
  if (!ev) return screenEvenements();
  const liste = (arr, cls) => (arr && arr.length) ? `<ul class="${cls}">${arr.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
  const cases = (ev.casesLiees || []).map((id) => blocCases(id)).join('');
  const droits = (ev.droitsLies && ev.droitsLies.length)
    ? `<h3 class="section-h">Droits à vérifier</h3>${liste(ev.droitsLies, 'niche-cond')}<button class="btn-ghost" data-action="droitsDepuisEvenement">🤝 Estimer mes droits sociaux${ev.estimation ? ' (adapté à ta situation)' : ''}</button>`
    : '';
  const aSavoir = (ev.aVerifier && ev.aVerifier.length)
    ? `<h3 class="section-h">Bon à savoir</h3>${ev.aVerifier.map((x) => `<div class="banniere">💡 ${esc(x)}</div>`).join('')}`
    : '';
  return `<div class="screen">${header(ev.titre, 'evenements')}
    <div class="scroll">
      <div class="detail-top"><span class="event-emoji">${ev.emoji || ''}</span></div>
      <h2 class="detail-title">${esc(ev.titre)}</h2>
      <p class="lib-intro">${esc(ev.intro || '')}</p>
      <h3 class="section-h">Démarches à prévoir</h3>
      ${liste(ev.demarches, 'ou-agir')}
      ${(ev.impactsFiscaux && ev.impactsFiscaux.length) ? `<h3 class="section-h">Ce que ça change côté impôts</h3>${liste(ev.impactsFiscaux, 'niche-cond')}` : ''}
      ${cases}
      ${droits}
      ${aSavoir}
      <p class="case-verif">Parcours indicatif (v${esc(store.data.evenementsVersion || '')}) — vérifie les délais et conditions sur service-public.fr et auprès des organismes.</p>
      ${bandeauLegal()}
    </div>
    ${tabbar()}
  </div>`;
}

// ── Prospective « Ce qui change » : lois en cours & budget à venir ────────────
// Données versionnées prospective-lois.json. 100 % pédagogique : on compile les mesures
// votées ou en discussion, leur DEGRÉ DE CERTITUDE et leur CONSÉQUENCE concrète pour
// l'utilisateur. Jamais de conseil, jamais de spéculation chiffrée sur un texte non voté :
// chaque item porte son statut et ses sources, à vérifier sur Légifrance / impots.gouv.fr.
const PROSP_SENS = {
  FAVORABLE: { txt: '↗ Plutôt favorable', cls: 'niche-ok' },
  DEFAVORABLE: { txt: '↘ Plutôt défavorable', cls: 'niche-cond' },
  NEUTRE: { txt: '→ Sans impact direct', cls: 'niche-na' },
};

function libelleCertitude(niveau) {
  const ech = (store.data.prospective && store.data.prospective.echelle_certitude) || [];
  const e = ech.find((x) => x.niveau === niveau);
  return e ? `${e.emoji} ${esc(e.label)}` : esc(niveau);
}

function prospCard(it) {
  const s = PROSP_SENS[it.sens] || PROSP_SENS.NEUTRE;
  return `<article class="niche-card ${s.cls}">
    <div class="niche-head"><span class="niche-statut">${libelleCertitude(it.certitude)}</span>${it.domaine ? `<span class="niche-type">${esc(it.domaine)}</span>` : ''}</div>
    <h3>${esc(it.titre)}</h3>
    <p class="niche-raison">📅 ${esc(it.dateEffet)} · <strong>${s.txt}</strong></p>
    <p class="niche-principe">${esc(it.resume)}</p>
    <div class="calc-box"><span class="calc-label">Pour toi</span><p>${esc(it.consequence)}</p></div>
    ${it.concernes ? `<p class="niche-raison">👥 ${esc(it.concernes)}</p>` : ''}
    <p class="niche-src">${(it.sources || []).map(srcLink).join('')}</p>
  </article>`;
}

function screenProspective() {
  const p = (store.data && store.data.prospective) || { items: [] };
  if (!p.items || !p.items.length) {
    return `<div class="screen">${header('Ce qui change', 'bilan')}
      <div class="scroll"><p class="empty">La veille des lois en cours n'est pas disponible hors-ligne pour le moment. Reconnecte-toi pour la charger.</p>${bandeauLegal()}</div>${tabbar()}</div>`;
  }
  const ctx = p.contexte;
  const ctxBloc = ctx
    ? `<div class="veille-box">🏛️ <strong>${esc(ctx.titre)}</strong><br>${esc(ctx.texte)}<br><span class="niche-src">${(ctx.source ? ctx.source.split(' ; ') : []).map(srcLink).join('')}</span></div>`
    : '';
  const legende = (p.echelle_certitude || [])
    .map((e) => `<li><strong>${e.emoji} ${esc(e.label)}</strong> — ${esc(e.sens)}</li>`).join('');
  const cards = p.items.map(prospCard).join('');
  return `<div class="screen">${header('Ce qui change', 'bilan')}
    <div class="scroll">
      <div class="freshness">🔮 Prospective — maj ${esc(p.date_maj)} · v${esc(p.version)}</div>
      <p class="lib-intro">Les évolutions fiscales et sociales <strong>en cours</strong>, leur <strong>degré de certitude</strong> et ce qu'elles changent concrètement pour toi. Ce n'est pas un conseil : c'est une veille, à vérifier aux sources officielles.</p>
      ${ctxBloc}
      ${legende ? `<details class="prosp-legende"><summary>Comment lire le degré de certitude ?</summary><ul class="niche-cond">${legende}</ul></details>` : ''}
      <div class="niche-list">${cards}</div>
      ${bandeauLegal()}
    </div>
    ${tabbar()}
  </div>`;
}

// ── Programmes & moi : impact des mesures annoncées pour 2027 ──────────────────
// Données versionnées programmes-2027.json. STRICTEMENT NEUTRE : aucune préférence, aucun
// conseil de vote, aucun jugement. On présente des mesures PUBLIQUEMENT ANNONCÉES, chacune
// avec sa PROVENANCE (programme / annonce / position de parti) et un impact factuel selon
// le profil. Tri alphabétique par source dans chaque thème pour éviter tout biais d'ordre.
function profilConcerne(profile) {
  const s = new Set(['tous']);
  if (profile) {
    if (profile.estImposable === 'OUI') s.add('imposable');
    if (profile.statut === 'RETRAITE' || profile.objectif === 'RETRAITE') s.add('retraite');
    if (profile.statut === 'SANS_EMPLOI' || profile.estImposable === 'NON'
      || profile.revenuMensuelFoyer === '<1500' || profile.revenuMensuelFoyer === '1500-2500') s.add('aides');
    if (profile.logement === 'PROPRIO_BAILLEUR' || profile.revenuMensuelFoyer === '>6000'
      || profile.situationParticuliere === 'GROS_PATRIMOINE') s.add('patrimoine');
  }
  return s;
}

function libelleProvenance(code) {
  const ech = (store.data.programmes && store.data.programmes.echelle_provenance) || [];
  const e = ech.find((x) => x.code === code);
  return e ? `${e.emoji} ${esc(e.label)}` : esc(code);
}

function programmeCard(m, tags) {
  const concerne = (m.concerne || []).some((c) => tags.has(c));
  const chip = concerne ? '<span class="niche-statut">⬤ Concerne ton profil</span>' : '';
  return `<article class="niche-card ${concerne ? 'niche-ok' : 'niche-na'}">
    <div class="niche-head"><span class="niche-type">${libelleProvenance(m.provenance)}</span>${chip}</div>
    <h3>${esc(m.source)}</h3>
    <p class="niche-principe">${esc(m.mesure)}</p>
    <div class="calc-box"><span class="calc-label">Pour toi</span><p>${esc(m.pourToi)}</p></div>
    ${m.statut ? `<p class="niche-raison">⚠️ ${esc(m.statut)}</p>` : ''}
    <p class="niche-src">${(m.sources || []).map(srcLink).join('')}</p>
  </article>`;
}

function screenProgrammes() {
  const pr = (store.data && store.data.programmes) || { mesures: [] };
  if (!pr.mesures || !pr.mesures.length) {
    return `<div class="screen">${header('Programmes & moi', 'bilan')}
      <div class="scroll"><p class="empty">Le panorama des programmes n'est pas disponible hors-ligne pour le moment. Reconnecte-toi pour le charger.</p>${bandeauLegal()}</div>${tabbar()}</div>`;
  }
  const tags = profilConcerne(store.profile);
  const themes = pr.themes || [];
  const byTheme = {};
  pr.mesures.forEach((m) => { (byTheme[m.theme] = byTheme[m.theme] || []).push(m); });
  const corps = themes.map((t) => {
    const items = (byTheme[t.id] || []).slice().sort((a, b) => String(a.source).localeCompare(String(b.source), 'fr'));
    if (!items.length) return '';
    return `<h3 class="section-h">${esc(t.titre)}</h3><div class="niche-list">${items.map((m) => programmeCard(m, tags)).join('')}</div>`;
  }).join('');
  const legende = (pr.echelle_provenance || [])
    .map((e) => `<li><strong>${e.emoji} ${esc(e.label)}</strong> — ${esc(e.sens)}</li>`).join('');
  return `<div class="screen">${header('Programmes & moi', 'bilan')}
    <div class="scroll">
      <div class="freshness">🗳️ Programmes 2027 — maj ${esc(pr.date_maj)} · ${esc(pr.version)}</div>
      ${pr.avertissement ? `<div class="encart-pro">⚖️ <strong>Neutralité.</strong> ${esc(pr.avertissement)}</div>` : ''}
      ${pr.neutralite ? `<p class="lib-intro">${esc(pr.neutralite)}</p>` : ''}
      ${legende ? `<details class="prosp-legende"><summary>Comment lire la provenance d'une mesure ?</summary><ul class="niche-cond">${legende}</ul></details>` : ''}
      ${corps}
      ${bandeauLegal()}
    </div>
    ${tabbar()}
  </div>`;
}

// ── Chiffrage personnel en euros réels ───────────────────────
// Quand l'avis est chargé, on dispose du revenu net imposable, des parts et de la TMI
// EXACTS : on recalcule l'IR par le barème (engine.calcIR) et on simule l'économie d'un
// versement PER par DIFFÉRENCE de barème (exact, gère le franchissement de tranche),
// bornée au plafond réel. Aucun montant n'est conseillé : l'utilisateur saisit le sien.

// Parts de quotient familial estimées depuis le profil, quand l'avis ne les a pas fournies
// (l'OCR rate souvent cette valeur). Règle standard : 1 (ou 2 en couple) + 0,5/enfant pour
// les deux premiers, +1 au-delà, +0,5 pour un parent isolé. Indicatif.
function partsFromProfile(p) {
  const base = p.situationFamiliale === 'COUPLE' ? 2 : 1;
  const n = Math.max(0, Number(p.nbCharges) || 0);
  let parts = base + Math.min(n, 2) * 0.5 + Math.max(0, n - 2) * 1;
  if (p.situationFamiliale === 'PARENT_ISOLE' && n >= 1) parts += 0.5;
  return parts;
}

function screenChiffrage() {
  if (!store.profile) return screenOnboarding();
  const p = store.profile;
  const params = store.data.fiscalParams;
  const aAvis = p.sourceAvis === true; // l'avis a été importé et gardé en mémoire
  const aRevenu = typeof p.revenuNetImposableExact === 'number';
  const partsAvis = typeof p.nombrePartsExact === 'number' ? p.nombrePartsExact : null;
  const parts = partsAvis != null ? partsAvis : partsFromProfile(p);

  let synth;
  if (aAvis && aRevenu) {
    const ir = calcIR(p.revenuNetImposableExact, parts, params);
    const tmi = estimeTMI(p);
    synth = `<div class="calc-box">
      <span class="calc-label">D'après ton avis d'impôt</span>
      <p>Revenu net imposable : <strong>${EURO(p.revenuNetImposableExact)}</strong> · ${parts} part(s)${partsAvis == null ? " <em>(estimées d'après ton profil)</em>" : ''} · tranche ${Math.round(tmi * 100)} %</p>
      <p>Impôt sur le revenu recalculé : <strong>${EURO(ir)}</strong></p>
      <small>Barème ${esc(params.version)}, quotient familial simplifié. Indicatif (hors crédits/réductions déjà acquis et cas particuliers) — ton avis fait foi.</small>
    </div>`;
  } else if (aAvis && !aRevenu) {
    synth = `<div class="avis-conf avis-conf-PARTIELLE">Ton avis est bien <strong>importé et gardé en mémoire</strong>, mais le <strong>revenu net imposable</strong> n'a pas été lu. <button class="lien-inline" data-go="avis-import">Compléter mes chiffres</button> pour un chiffrage exact — en attendant, on estime avec ta tranche (${Math.round(estimeTMI(p) * 100)} %).</div>`;
  } else {
    synth = `<div class="avis-conf avis-conf-PARTIELLE">Pour un chiffrage en <strong>euros réels</strong> (et non des exemples), <button class="lien-inline" data-go="avis-import">importe ton avis d'impôt</button>. Sans lui, on estime avec ta tranche déclarée (${Math.round(estimeTMI(p) * 100)} %).</div>`;
  }

  const plafondInfo = (typeof p.plafondPERExact === 'number' && p.plafondPERExact > 0)
    ? `Ton plafond de déduction disponible : <strong>${EURO(p.plafondPERExact)}</strong> — lu sur ton avis d'impôt, cadre « Plafond épargne retraite ».`
    : `<strong>Où trouver ton plafond ?</strong> Sur ton avis d'impôt, dernière page, cadre « Plafond épargne retraite » → ligne « Plafond pour les cotisations versées en ${store.data.fiscalParams.annee_declaration} ». <button class="lien-inline" data-go="avis-import">L'importer depuis mon avis</button>.`;

  return `<div class="screen">${header('Mon chiffrage', 'bilan')}
    <div class="scroll">
      ${badge()}
      ${synth}
      <h3 class="section-h">Simuler un versement PER</h3>
      <p class="lib-intro">Combien d'impôt un versement sur un PER te ferait-il économiser cette année ? ${plafondInfo}</p>
      <div class="champs">
        <label class="champ-row"><span class="champ-label">Montant que je verserais<small class="champ-hint">dans la limite de ton plafond (voir ci-dessus)</small></span>
          <span class="champ-input"><input type="number" step="any" inputmode="decimal" id="perMontant" placeholder="ex : 2000"><em>€</em></span></label>
      </div>
      <div class="appro-card" id="perOut">Saisis un montant pour voir l'économie d'impôt et ton effort d'épargne réel.</div>
      <p class="warn">⚠️ L'argent versé sur un PER est bloqué jusqu'à la retraite (sauf cas de déblocage). On ne te conseille aucun montant : à toi de décider ce que tu peux immobiliser.</p>
      ${blocCases('per')}
      ${bandeauLegal()}
    </div>
    ${tabbar()}
  </div>`;
}

// Recalcule l'économie d'IR d'un versement PER, en direct (sans re-rendre l'écran).
function simulerPER() {
  const inp = document.getElementById('perMontant');
  const out = document.getElementById('perOut');
  if (!inp || !out) return;
  const p = store.profile;
  const params = store.data.fiscalParams;
  let versement = Math.max(0, Number(inp.value) || 0);
  if (!versement) { out.innerHTML = 'Saisis un montant pour voir l\'économie d\'impôt et ton effort d\'épargne réel.'; return; }

  const plafond = (typeof p.plafondPERExact === 'number' && p.plafondPERExact > 0) ? p.plafondPERExact : null;
  let note = '';
  if (plafond && versement > plafond) { versement = plafond; note = ` (limité à ton plafond de ${EURO(plafond)})`; }

  let economie;
  if (typeof p.revenuNetImposableExact === 'number') {
    const r = p.revenuNetImposableExact;
    const parts = typeof p.nombrePartsExact === 'number' ? p.nombrePartsExact : partsFromProfile(p);
    economie = calcIR(r, parts, params) - calcIR(Math.max(0, r - versement), parts, params);
  } else {
    const tmi = typeof p.tmiExacte === 'number' ? p.tmiExacte : estimeTMI(p);
    economie = versement * tmi; // estimation par la TMI (avis si dispo, sinon tranche déclarée)
  }
  economie = Math.max(0, Math.round(economie));
  const effort = Math.max(0, Math.round(versement - economie));
  out.innerHTML = `Économie d'impôt estimée : <strong>${EURO(economie)}</strong>${note}.<br>`
    + `Ton effort d'épargne réel : <strong>${EURO(effort)}</strong> — le reste (${EURO(economie)}) est de l'impôt en moins, mais reste de l'épargne <em>à toi</em>, simplement bloquée.`;
}

function screenSettings() {
  const fp = store.data.fiscalParams;
  return `<div class="screen">${header('Réglages')}
    <div class="scroll">
      ${badge()}
      <div class="set-group">
        <button class="set-row" data-action="restart">🔄 Refaire mon profil</button>
        <button class="set-row" data-go="avis-import">📄 Importer mon avis d'impôt ${store.profile && store.profile.sourceAvis ? '<span class="set-flag">✓ chiffres exacts actifs</span>' : '<span class="set-flag set-flag-soft">affiner le bilan</span>'}</button>
        <button class="set-row" data-go="prospective">🔮 Ce qui change (lois en cours & budget 2027)</button>
        <button class="set-row" data-go="programmes">🗳️ Programmes 2027 : impact sur moi</button>
        <button class="set-row" data-go="paywall">${store.premium ? '⭐ Premium actif — gérer / autre appareil' : '🔓 Passer à Premium / activer une clé'}</button>
        <a class="set-row" href="/guides">📚 Nos guides (impôts, droits sociaux)</a>
      </div>
      <h3 class="section-h">Sources &amp; données fiscales</h3>
      <p class="set-meta">Cadre légal : ${esc(fp.cadre_legal)}<br>Revenus ${fp.annee_revenus} · déclaration ${fp.annee_declaration}<br>Données v${esc(fp.version)} · maj ${esc(fp.date_maj)} · chargé via <em>${esc(store.data.source)}</em><br>Version de l'app : <strong>${esc(BUILD)}</strong></p>
      <p class="set-meta">Sources officielles :</p>
      <p class="sources">${['Légifrance', 'BOFiP', 'service-public.fr', 'impots.gouv.fr', 'Urssaf', 'mesdroitssociaux.gouv.fr', 'caf.fr', 'France Travail'].map(srcLink).join('')}</p>
      <h3 class="section-h">Surveillance fiscale</h3>
      <ul class="surv-list">${(store.data.veille.surveillances || []).map((s) => `<li><strong>${esc(s.parametre)}</strong> — ${esc(s.statut_actuel)} <em>(${esc(s.probabilite_evolution)}, ${esc(s.horizon)})</em></li>`).join('')}</ul>
      <h3 class="section-h">Mentions légales</h3>
      <p class="set-meta">${BANDEAU_LEGAL}</p>
      <p class="set-meta"><a class="lien-inline" href="/cgv">CGV</a> · <a class="lien-inline" href="/mentions-legales">Mentions légales</a> · <a class="lien-inline" href="/accessibilite">Accessibilité</a></p>
      <p class="set-meta">Données stockées localement sur cet appareil (profil + progression). Aucune donnée bancaire, aucun compte, aucun tracking.</p>
    </div>
    ${tabbar()}
  </div>`;
}

// ── Rendu + délégation d'événements ──
function render() {
  const screens = {
    onboarding: screenOnboarding, profiling: screenProfiling, bilan: screenBilan,
    'lever-detail': screenLeverDetail, module: screenModule, library: screenLibrary,
    checklist: screenChecklist, paywall: () => screenPaywall(), settings: screenSettings,
    'avis-import': screenAvisImport, 'avis-validation': screenAvisValidation,
    niches: screenNiches, droits: screenDroits, chiffrage: screenChiffrage,
    evenements: screenEvenements, 'evenement-detail': screenEvenementDetail,
    prospective: screenProspective, programmes: screenProgrammes,
    'verif-declaration': screenVerifDeclaration, licence: screenLicence,
  };
  app.innerHTML = (screens[store.route] || screenOnboarding)();
}

function finProfilage() {
  store.draft.filtreZeroDepense = store.draft.filtreZeroDepense ?? true;
  store.draft.nbCharges = Number(store.draft.nbCharges);
  store.profile = { ...store.draft };
  save();
  go('bilan');
}

app.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-go],[data-action],[data-pick],[data-module],[data-lever],[data-lever-detail],[data-quiz],[data-event]');
  if (!t) return;

  // Accès « générique » aux droits (depuis le bilan) : on réinitialise le contexte d'estimation.
  if (t.dataset.go === 'droits') return go('droits', { droitsRetour: 'bilan', estimationContexte: null, estimInputs: null });
  if (t.dataset.go) return go(t.dataset.go);

  if (t.dataset.event) return go('evenement-detail', { currentEventId: t.dataset.event });

  if (t.dataset.pick !== undefined) {
    const Q = QUESTIONS[store.step];
    store.draft[Q.field] = Q.field === 'nbCharges' ? Number(t.dataset.pick) : t.dataset.pick;
    if (store.step < QUESTIONS.length - 1) { store.step++; render(); window.scrollTo(0, 0); }
    else finProfilage();
    return;
  }

  if (t.dataset.module) return go('module', { currentModuleId: t.dataset.module, currentLeverId: null });
  if (t.dataset.leverDetail) return go('lever-detail', { currentLeverId: t.dataset.leverDetail });
  if (t.dataset.lever) return go('lever-detail', { currentLeverId: t.dataset.lever });

  if (t.dataset.quiz !== undefined) return handleQuiz(t);

  const a = t.dataset.action;
  if (a === 'start') { store.draft = {}; store.step = 0; return go('profiling'); }
  if (a === 'prev') { if (store.step > 0) { store.step--; render(); } return; }
  if (a === 'restart') { store.draft = {}; store.step = 0; store.avis = null; return go('profiling'); }
  if (a === 'approfondir') return approfondir(t.dataset.moduleId);
  if (a === 'avisManuel') { store.avis = { champs: {}, confiance: 'FAIBLE', avertissements: [] }; return go('avis-validation'); }
  if (a === 'avisAnnuler') { store.avis = null; return go('settings'); }
  if (a === 'avisValider') return validerAvis();
  if (a === 'estimerDroits') return estimerDroits();
  if (a === 'droitsDepuisEvenement') return go('droits', { droitsRetour: 'evenement-detail', estimationContexte: store.currentEventId, estimInputs: null });
  if (a === 'exportIcs') return exportIcs();
  if (a === 'subscribe') return lancerCheckout();
  if (a === 'enterKey') return go('licence');
  if (a === 'licValider') return licValider();
});

// Simulateur PER : recalcul en direct à chaque frappe.
app.addEventListener('input', (e) => {
  if (e.target.id === 'perMontant') simulerPER();
});

// filtre zéro dépense (toggle) + import de fichier avis
app.addEventListener('change', (e) => {
  if (e.target.id === 'zeroDep') {
    store.profile.filtreZeroDepense = e.target.checked;
    save();
    render();
    return;
  }
  if (e.target.id === 'avisFile' && e.target.files && e.target.files[0]) {
    traiterFichierAvis(e.target.files[0]);
  }
});

// ── Paiement Premium (client) ─────────────────────────────────────────────────
// Parcours : « Passer à Premium » → /api/checkout → Stripe Checkout → page /merci qui
// active la clé localement. La clé est aussi saisissable à la main (autre appareil) via
// l'écran « licence ». Tant que Stripe n'est pas configuré, /api/premium-config répond
// enabled:false et on affiche un message « bientôt ».
async function lancerCheckout() {
  try {
    const cfg = await fetch('/api/premium-config', { cache: 'no-store' }).then((r) => r.json()).catch(() => ({ enabled: false }));
    if (!cfg || !cfg.enabled) {
      alert("Le paiement en ligne n'est pas encore activé. Reviens très bientôt — ou écris-nous pour être prévenu !");
      return;
    }
    const r = await fetch('/api/checkout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    const d = await r.json();
    if (d && d.url) { window.location.href = d.url; } else { alert('Paiement momentanément indisponible. Réessaie dans un instant.'); }
  } catch (_) {
    alert('Paiement indisponible (vérifie ta connexion).');
  }
}

async function licValider() {
  const inp = document.getElementById('licKey');
  const out = document.getElementById('licOut');
  if (!inp || !out) return;
  const key = (inp.value || '').trim().toUpperCase();
  out.hidden = false;
  if (!key) { out.textContent = 'Saisis ta clé d\'activation.'; return; }
  out.textContent = 'Vérification…';
  try {
    const r = await fetch('/api/license', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key }) });
    const d = await r.json();
    if (d && d.valid) {
      localStorage.setItem('boussole.licenseKey', key);
      store.premium = true;
      save();
      out.textContent = '✅ Premium activé. Merci !';
      setTimeout(() => go('bilan'), 800);
    } else if (d && d.configured === false) {
      out.textContent = "Le paiement n'est pas encore activé sur le site.";
    } else {
      out.textContent = 'Clé non reconnue ou inactive. Vérifie la saisie (ou l\'email reçu après l\'achat).';
    }
  } catch (_) {
    out.textContent = 'Vérification impossible (vérifie ta connexion).';
  }
}

// Revalidation de la licence au démarrage (best-effort). Garde l'accès hors-ligne grâce au
// drapeau local, et le confirme/invalide en ligne (ex. abonnement résilié).
function revaliderLicence() {
  let licKey = null;
  try { licKey = localStorage.getItem('boussole.licenseKey'); } catch (_) {}
  if (!licKey) return;
  fetch('/api/license', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: licKey }) })
    .then((r) => r.json())
    .then((d) => {
      if (d && typeof d.valid === 'boolean' && d.configured !== false) {
        if (store.premium !== d.valid) { store.premium = d.valid; save(); render(); }
      }
    })
    .catch(() => {});
}

// Extraction LOCALE du texte de l'avis (PDF via pdf.js, image via tesseract.js),
// chargées à la demande depuis un CDN. Aucune donnée n'est envoyée : les libs
// tournent dans le navigateur, le fichier ne quitte jamais l'appareil.
const CDN = {
  pdfjs: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.5.136/pdf.min.mjs',
  pdfWorker: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.5.136/pdf.worker.min.mjs',
  tesseract: 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.esm.min.js',
};

function setAvisStatus(html) {
  const el = document.getElementById('avisStatus');
  if (el) { el.hidden = false; el.innerHTML = html; }
}

async function extraireTextePDF(file) {
  const pdfjs = await import(/* @vite-ignore */ CDN.pdfjs);
  // Le worker est sur un autre domaine (CDN). On le charge en blob same-origin pour
  // éviter le blocage cross-origin du constructeur Worker (cause n°1 d'échec pdf.js v4).
  if (pdfjs.GlobalWorkerOptions) {
    try {
      const code = await (await fetch(CDN.pdfWorker)).text();
      pdfjs.GlobalWorkerOptions.workerSrc = URL.createObjectURL(
        new Blob([code], { type: 'text/javascript' }),
      );
    } catch (_) {
      pdfjs.GlobalWorkerOptions.workerSrc = CDN.pdfWorker; // repli : URL directe
    }
  }
  const buf = await file.arrayBuffer();
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(buf) }).promise;
  let texte = '';
  const max = Math.min(pdf.numPages, 4); // l'info utile est sur les 1res pages
  for (let i = 1; i <= max; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    texte += ' ' + content.items.map((it) => (it.str || '')).join(' ');
  }
  return texte;
}

async function extraireTexteImage(file) {
  const mod = await import(/* @vite-ignore */ CDN.tesseract);
  const Tesseract = mod.default || mod;
  setAvisStatus('🔍 Lecture de l\'image (OCR) en cours sur ton appareil… cela peut prendre quelques secondes.');
  const { data } = await Tesseract.recognize(file, 'fra');
  return data.text || '';
}

async function traiterFichierAvis(file) {
  try {
    setAvisStatus('⏳ Analyse du document sur ton appareil…');
    const isPDF = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    const texte = isPDF ? await extraireTextePDF(file) : await extraireTexteImage(file);
    // PDF scanné (image, sans couche texte) -> peu/pas de texte : on signale et on bascule.
    if (isPDF && texte.replace(/\s/g, '').length < 30) {
      throw new Error('PDF sans texte sélectionnable (probablement scanné). Réessaie avec une photo de l\'avis (lecture par OCR), ou saisis tes chiffres à la main.');
    }
    const res = parseAvisText(texte);
    store.avis = res; // on garde seulement le texte extrait/les champs, pas le fichier
    go('avis-validation');
  } catch (err) {
    const cause = !navigator.onLine
      ? 'Hors-ligne : la lecture PDF/photo nécessite une connexion la première fois (téléchargement de l\'outil de lecture).'
      : `Détail : ${esc(String(err && err.message ? err.message : err))}`;
    setAvisStatus(
      `⚠️ <strong>Lecture automatique impossible.</strong><br>${cause}<br>` +
        `Tu peux <strong>saisir tes chiffres à la main</strong> avec le bouton ci-dessous.`,
    );
  }
}

// Applique les chiffres validés au profil, puis recalcule le bilan.
function validerAvis() {
  // On relit les inputs (l'utilisateur a pu corriger).
  const champs = {};
  document.querySelectorAll('[data-champ]').forEach((input) => {
    const key = input.dataset.champ;
    const raw = input.value.trim();
    if (raw === '') { champs[key] = null; return; }
    let n = parseFloat(raw.replace(',', '.'));
    if (!Number.isFinite(n)) { champs[key] = null; return; }
    if (input.dataset.type === 'pct') n = n > 1 ? n / 100 : n; // % saisi -> fraction
    champs[key] = n;
  });
  const patch = profilDepuisAvis(champs);
  if (!store.profile) store.profile = {};
  Object.assign(store.profile, patch);
  store.avis = null;
  save();
  go('bilan');
}

function handleQuiz(btn) {
  const quiz = document.getElementById('quiz');
  const good = Number(quiz.dataset.answer);
  const picked = Number(btn.dataset.quiz);
  quiz.querySelectorAll('.quiz-opt').forEach((b, i) => {
    b.disabled = true;
    if (i === good) b.classList.add('correct');
    else if (i === picked) b.classList.add('wrong');
  });
  quiz.querySelector('.quiz-explain').hidden = false;
  const id = store.currentModuleId;
  store.progression[id] = { fait: true, quizOk: picked === good };
  save();
}

// Cache local des réponses « Approfondir » : une même demande (module + version des
// paramètres fiscaux) n'appelle l'API qu'une fois. Économise les appels facturés et
// permet de relire hors-ligne. Clé liée à la version des params : un changement de
// fiscal-params.json invalide naturellement le cache.
const APPRO_CACHE_KEY = 'boussole.approCache.v1';
function approCacheLire(k) {
  try { return (JSON.parse(localStorage.getItem(APPRO_CACHE_KEY)) || {})[k] || null; } catch (_) { return null; }
}
function approCacheEcrire(k, data) {
  try {
    const c = JSON.parse(localStorage.getItem(APPRO_CACHE_KEY)) || {};
    c[k] = data;
    localStorage.setItem(APPRO_CACHE_KEY, JSON.stringify(c));
  } catch (_) { /* quota plein : on ignore, ce n'est qu'un cache */ }
}

function inlineMd(t) {
  let s = esc(t);
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (m, txt, url) => `<a href="${url}" target="_blank" rel="noopener">${txt}</a>`);
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  return s;
}
function renderMarkdown(md) {
  const lines = String(md || '').split(/\r?\n/);
  const out = [];
  let inList = false;
  const closeList = () => { if (inList) { out.push('</ul>'); inList = false; } };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { closeList(); continue; }
    if (/^#{1,6}\s+/.test(line)) {
      closeList();
      out.push(`<h4>${inlineMd(line.replace(/^#{1,6}\s+/, ''))}</h4>`);
    } else if (/^([-*•‣·]|\d+[.)])\s+/.test(line)) {
      if (!inList) { out.push('<ul>'); inList = true; }
      out.push(`<li>${inlineMd(line.replace(/^([-*•‣·]|\d+[.)])\s+/, ''))}</li>`);
    } else if (/^(-{2,}|—|=+)$/.test(line)) {
      closeList();
      out.push('<hr>');
    } else if (/^[>›»]\s?/.test(line)) {
      closeList();
      out.push(`<p class="appro-quote">${inlineMd(line.replace(/^[>›»]\s?/, ''))}</p>`);
    } else {
      closeList();
      out.push(`<p>${inlineMd(line)}</p>`);
    }
  }
  closeList();
  return out.join('') || `<p>${inlineMd(md)}</p>`;
}

function renduAppro(out, data, cached) {
  const corps = renderMarkdown(data.reponse || '');
  const src = data.sources && data.sources.length
    ? `<p class="appro-sources">Sources : ${esc(data.sources.join(', '))}${cached ? ' · réponse mémorisée' : ''}</p>`
    : '';
  out.innerHTML = `<div class="appro-card appro-rich">${corps}${src}</div>`;
}

async function approfondir(moduleId) {
  const out = document.getElementById('approOut');
  out.hidden = false;
  const m = store.data.modules.find((x) => x.id === moduleId);
  const cacheKey = `${moduleId}@${store.data.fiscalParams.version}`;

  // 1) Cache : si déjà demandé, on réutilise (aucun appel API).
  const hit = approCacheLire(cacheKey);
  if (hit) { renduAppro(out, hit, true); return; }

  out.innerHTML = '<p class="loading">Recherche dans la base de connaissances…</p>';
  try {
    const res = await fetch('/api/approfondir', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        moduleId,
        question: `Donne une précision pédagogique sur : ${m.titre}`,
        fiscalParams: extraitPertinent(moduleId),
      }),
    });
    if (!res.ok) throw new Error('proxy indisponible');
    const data = await res.json();
    if (data.reponse) approCacheEcrire(cacheKey, { reponse: data.reponse, sources: data.sources || [] });
    renduAppro(out, data, false);
  } catch (err) {
    out.innerHTML = `<div class="appro-card appro-offline"><p>L'approfondissement à la demande nécessite une connexion et le proxy Claude (clé API côté serveur). Hors-ligne, le module ci-dessus reste complet et fiable.</p><small>Configure ANTHROPIC_API_KEY sur Vercel pour activer cette fonction.</small></div>`;
  }
}

// On ne transmet au proxy qu'un extrait pertinent des paramètres (bornage anti-hallucination §7.2)
function extraitPertinent(moduleId) {
  const fp = store.data.fiscalParams;
  const map = {
    credit_domicile: ['credit_emploi_domicile'], frais_reels: ['frais_reels', 'bareme_ir'],
    dons: ['dons'], epargne_salariale_pee: ['epargne_salariale'], aides_non_reclamees: [],
  };
  const keys = map[moduleId] || [];
  const sub = { version: fp.version, date_maj: fp.date_maj, cadre_legal: fp.cadre_legal };
  keys.forEach((k) => { sub[k] = fp[k]; });
  return sub;
}

// Chiffrage opt-in des droits sociaux via le proxy OpenFisca (/api/droits-estimation).
// Seul appel de l'app qui transmet des données — déclenché uniquement sur action explicite.
const EURO = (n) => Math.round(n).toLocaleString('fr-FR') + ' €';
const LIBELLE_AIDE = {
  rsa: 'RSA', prime_activite: "Prime d'activité", aide_logement: 'Aide au logement',
  allocations_familiales: 'Allocations familiales', complement_familial: 'Complément familial',
  asf: 'Allocation de soutien familial', ars: 'Allocation de rentrée scolaire',
};

async function estimerDroits() {
  const out = document.getElementById('estimOut');
  if (!out) return;
  const val = (id) => (document.getElementById(id) || {}).value;
  const payload = {
    revenuNetMensuel: Number(val('estRevenu')) || 0,
    situation: val('estSituation') || 'SEUL',
    nbEnfants: Number(val('estEnfants')) || 0,
    loyer: Number(val('estLoyer')) || 0,
    codePostal: (val('estCodePostal') || '').trim(),
  };
  // Le panorama d'adéquation reflète désormais les éléments saisis (cohérence avec l'estimation).
  store.estimInputs = payload;
  const pano = document.getElementById('droitsPanorama');
  if (pano) pano.innerHTML = panoramaDroits(profilEffectif());
  out.hidden = false;
  out.innerHTML = '<p class="loading">Estimation en cours via le moteur public OpenFisca…</p>';
  try {
    const res = await fetch('/api/droits-estimation', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !Array.isArray(data.estimations)) throw new Error(data.message || 'indisponible');
    const lignes = data.estimations.map(({ id, montant, periode }) => {
      const lib = LIBELLE_AIDE[id] || id;
      if (montant === null) return `<li>${esc(lib)} : <em>non calculable avec ces éléments</em></li>`;
      const par = periode === 'an' ? '/ an' : '/ mois';
      return `<li><strong>${esc(lib)}</strong> : ${montant > 0 ? '≈ ' + EURO(montant) + ' ' + par : 'aucun droit estimé'}</li>`;
    }).join('');
    out.innerHTML = `<div class="appro-card"><ul class="estim-list">${lignes}</ul><small>⚠️ ${esc(data.avertissement || '')} Source : ${esc(data.moteur || 'OpenFisca')}.</small></div>`;
  } catch (err) {
    out.innerHTML = `<div class="appro-card appro-offline"><p>${esc(String(err && err.message ? err.message : err))}</p><small>Le panorama ci-dessus et le simulateur officiel restent disponibles.</small></div>`;
  }
}

// Export des échéances fiscales au format iCalendar (.ics), généré SUR L'APPAREIL.
// Évènements « journée entière » avec rappel 7 jours avant. Aucune donnée transmise.
function icsEsc(s) {
  return String(s).replace(/[\\;,]/g, (c) => '\\' + c).replace(/\n/g, '\\n');
}
function exportIcs() {
  const an = new Date().getFullYear();
  const jour = (y, m, d) => `${y}${String(m).padStart(2, '0')}${String(d).padStart(2, '0')}`;
  const events = [
    { d: [an, 5, 15], titre: 'OptiBoussole : déclarer mes revenus', desc: "Campagne de déclaration en cours — vérifie tes crédits et réductions (emploi à domicile, dons, frais de garde…). Date limite exacte selon ta zone." },
    { d: [an, 12, 28], titre: 'OptiBoussole : versement PER/PEE avant le 31/12', desc: "Dernier moment pour verser au titre de l'année (déduction d'impôt pour le PER, dans la limite de ton plafond)." },
  ];
  const lignes = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//OptiBoussole//FR', 'CALSCALE:GREGORIAN'];
  events.forEach((e, i) => {
    lignes.push(
      'BEGIN:VEVENT',
      `UID:boussole-${an}-${i}@boussole.app`,
      `DTSTART;VALUE=DATE:${jour(...e.d)}`,
      `SUMMARY:${icsEsc(e.titre)}`,
      `DESCRIPTION:${icsEsc(e.desc)}`,
      'BEGIN:VALARM', 'TRIGGER:-P7D', 'ACTION:DISPLAY', `DESCRIPTION:${icsEsc(e.titre)}`, 'END:VALARM',
      'END:VEVENT',
    );
  });
  lignes.push('END:VCALENDAR');
  const blob = new Blob([lignes.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'optiboussole-echeances.ics';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ── Boot ──
async function boot() {
  restore();
  app.innerHTML = '<div class="boot">🧭<p>Chargement…</p></div>';
  store.data = await loadData();
  store.route = store.profile ? 'bilan' : 'onboarding';
  // Raccourcis du manifeste (Android / écran d'accueil) : /?ecran=droits, chiffrage, etc.
  const ecran = new URLSearchParams(location.search).get('ecran');
  const raccourcis = ['droits', 'chiffrage', 'evenements', 'niches', 'library', 'checklist', 'settings', 'prospective', 'programmes', 'verif-declaration'];
  if (store.profile && ecran && raccourcis.includes(ecran)) store.route = ecran;
  render();
  try { history.replaceState(navState(), ''); } catch (_) {}
  revaliderLicence();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
}
boot();
