// Accessibilité — couche non intrusive appliquée par-dessus l'app (SPA).
// Plutôt que d'alourdir app.js, on observe les changements d'écran (#app) et on
// (ré)applique les attributs ARIA manquants + on gère le focus clavier/lecteur d'écran.
// Conforme WCAG 2.1 AA : 1.3.1, 2.4.1, 2.4.3, 4.1.2.
(function () {
  'use strict';
  const app = document.getElementById('app');
  if (!app) return;

  let premierRendu = true;
  let dernierTitre = '';

  // (Ré)applique les attributs d'accessibilité sur l'écran courant.
  function enrichir() {
    // 1) Landmark principal + cible du lien d'évitement.
    const main = app.querySelector('.scroll');
    if (main && main.id !== 'contenu') {
      main.id = 'contenu';
      main.setAttribute('role', 'main');
      if (!main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1');
    }

    // 2) Boutons icônes (← retour, ⚙️ réglages) : nom accessible.
    app.querySelectorAll('.icon-btn').forEach((b) => {
      if (b.getAttribute('aria-label')) return;
      const t = (b.textContent || '').trim();
      if (b.hasAttribute('data-go')) {
        const go = b.getAttribute('data-go');
        b.setAttribute('aria-label', (t === '⚙️' || go === 'settings') ? 'Réglages' : 'Revenir à l’écran précédent');
      } else if (!t) {
        // Espaceur décoratif : masqué aux lecteurs d'écran.
        b.setAttribute('aria-hidden', 'true');
      }
    });

    // 3) Barre d'onglets : libellé de navigation + page courante.
    const nav = app.querySelector('.tabbar');
    if (nav) {
      if (!nav.getAttribute('aria-label')) nav.setAttribute('aria-label', 'Navigation principale');
      nav.querySelectorAll('.tab').forEach((t) => {
        if (t.classList.contains('active')) t.setAttribute('aria-current', 'page');
        else t.removeAttribute('aria-current');
      });
    }

    // 4) Interrupteur « zéro dépense » : nom accessible (le texte est hors du <label>).
    const cb = document.getElementById('zeroDep');
    if (cb && !cb.getAttribute('aria-label')) {
      cb.setAttribute('aria-label', 'Masquer les leviers qui demandent une dépense supplémentaire');
    }

    // 5) Lien vers la déclaration d'accessibilité, ajouté dans l'écran Réglages.
    const grp = app.querySelector('.set-group');
    if (grp && !grp.querySelector('.a11y-stmt-link')) {
      const a = document.createElement('a');
      a.href = '/accessibilite.html';
      a.className = 'set-row a11y-stmt-link';
      a.textContent = '♿ Déclaration d’accessibilité';
      grp.appendChild(a);
    }
  }

  // Déplace le focus en haut du nouvel écran pour que le lecteur d'écran annonce le
  // titre et que la navigation clavier reparte du bon endroit (WCAG 2.4.3).
  function focusEnTete() {
    const cible = app.querySelector('.topbar h1') || app.querySelector('.accueil-hero h1') || app.querySelector('.scroll');
    if (!cible) return;
    if (!cible.hasAttribute('tabindex')) cible.setAttribute('tabindex', '-1');
    try { cible.focus({ preventScroll: false }); } catch (_) { cible.focus(); }
  }

  const obs = new MutationObserver(() => {
    enrichir();
    const titre = ((app.querySelector('.topbar h1') || app.querySelector('.accueil-hero h1') || {}).textContent || '').trim();
    if (premierRendu) { premierRendu = false; dernierTitre = titre; return; }
    // On ne déplace le focus que lors d'un VRAI changement d'écran (titre différent),
    // pas lors d'un simple re-rendu (ex. bascule d'un filtre), pour ne pas gêner.
    if (titre && titre !== dernierTitre) { dernierTitre = titre; focusEnTete(); }
  });
  obs.observe(app, { childList: true });

  // Premier passage (le contenu peut déjà être rendu au moment du chargement).
  enrichir();

  // Lien d'évitement : focus explicite sur le contenu principal.
  document.addEventListener('click', (e) => {
    const sk = e.target.closest('.skip-link');
    if (!sk) return;
    const main = document.getElementById('contenu');
    if (main) {
      e.preventDefault();
      main.setAttribute('tabindex', '-1');
      main.focus();
      main.scrollIntoView();
    }
  });
})();
