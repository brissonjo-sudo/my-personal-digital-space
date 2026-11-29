// Module PDF — caviardage par recherche : bouton « Rechercher et caviarder » dans la bande d'outils et
// panneau sous la barre. Cherche le terme dans tout le document (recherche.js), annonce les pages sans
// texte (scans : non cherchables), puis pose les zones noires en un seul geste, annulable d'un Ctrl+Z.
// « Repérer les données personnelles » : même parcours, avec les motifs de donnees-perso.js au lieu d'un terme.
// Publie MPDS.pdfCaviardage.creer(ctx) ; ctx = { modele, annotations, barre, aller(n), message(texte, erreur) }.
(() => {
  'use strict';
  const el = (nom, props, ...enfants) => {
    const e = Object.assign(document.createElement(nom), props);
    e.append(...enfants);
    return e;
  };
  const pages = l => (l.length > 1 ? 'pages ' : 'page ') + l.join(', ');
  const scans = l => (l.length ? ' Attention, ' + pages(l) + ' sans texte (image ou scan) : la recherche n\'y voit rien, caviardez à la main.' : '');
  // « 2 e-mails, 1 téléphone » dans l'ordre des types
  const decompte = trouvees => MPDS.pdfDonneesPerso.TYPES.map(t => [t, trouvees.filter(d => d.type === t.id).length])
    .filter(([, n]) => n).map(([t, n]) => n + ' ' + (n > 1 ? t.plusieurs : t.un)).join(', ');

  function creer(ctx) {
    const { modele, annotations, barre } = ctx;
    let trouve = null, jeton = 0;   // dernier résultat : { termes, poses: [[entrée de page, zone]] }

    const ouvrir = el('button', { type: 'button', className: 'pdf-btn', id: 'pdf-rechercher', title: 'Rechercher un mot et le caviarder partout' },
      MPDS.icones.creer('rechercher'), ' Rechercher et caviarder');
    barre.append(ouvrir);
    const champ = el('input', { type: 'search', id: 'pdf-cav-terme', autocomplete: 'off', spellcheck: false });
    const poser = el('button', { type: 'button', className: 'pdf-btn pdf-btn-primaire', id: 'pdf-cav-poser', hidden: true });
    const fermerBtn = el('button', { type: 'button', className: 'pdf-btn pdf-btn-icone', title: 'Fermer la recherche' }, MPDS.icones.creer('fermer'));
    fermerBtn.setAttribute('aria-label', 'Fermer la recherche');
    const resultat = el('p', { className: 'pdf-cav-resultat', id: 'pdf-cav-resultat' });
    resultat.setAttribute('role', 'status');
    const reperer = el('button', { type: 'button', className: 'pdf-btn', id: 'pdf-cav-perso',
      title: 'E-mails, téléphones, NIR, IBAN et plaques ; pas les noms ni les adresses' }, 'Repérer les données personnelles');
    const panneau = el('form', { className: 'pdf-cav', id: 'pdf-cav', hidden: true },
      el('label', { className: 'pdf-reglage' }, 'Mot ou expression à caviarder ', champ),
      el('button', { type: 'submit', className: 'pdf-btn' }, 'Chercher'), reperer, poser, fermerBtn, resultat);
    panneau.setAttribute('role', 'search');
    panneau.setAttribute('aria-label', 'Rechercher et caviarder');
    barre.after(panneau);

    function fermer() {
      jeton++; trouve = null;
      panneau.hidden = true; poser.hidden = true; champ.value = ''; resultat.textContent = '';
    }

    // Parcourt toutes les pages avec analyser(page PDF.js) → { zones, n, sansTexte, trouvees? } ; null si la
    // recherche a été dépassée (nouvelle recherche, panneau fermé ou document changé entre-temps) ou a échoué
    async function parcourir(analyser) {
      const mon = ++jeton;
      trouve = null; poser.hidden = true;
      resultat.textContent = 'Recherche en cours…';
      const b = { poses: [], avec: [], sans: [], n: 0, trouvees: [], douteux: 0, pagesDouteux: [] };
      try {
        for (const [k, entree] of modele.liste.slice().entries()) {
          const r = await analyser(await entree.source.doc.getPage(entree.index + 1));
          if (mon !== jeton) return null;
          if (r.sansTexte) b.sans.push(k + 1);
          if (r.n) { b.n += r.n; b.avec.push(k + 1); for (const z of r.zones) b.poses.push([entree, { type: 'caviar', ...z }]); }
          b.trouvees.push(...(r.trouvees || []));
          if (r.douteux) { b.douteux += r.douteux; b.pagesDouteux.push(k + 1); }
        }
      } catch (err) {
        if (mon === jeton) resultat.textContent = 'Recherche impossible (' + err.message + ').';
        return null;
      }
      return b;
    }
    const proposer = (n, termes, poses, un, plusieurs) => {
      trouve = { termes, poses };
      if (n) { poser.textContent = n > 1 ? 'Caviarder les ' + n + ' ' + plusieurs : 'Caviarder ' + un; poser.hidden = false; }
    };

    async function chercher() {
      const terme = champ.value.trim(), cible = MPDS.pdfRecherche.normaliser(terme);
      if (cible.length < 2) { jeton++; trouve = null; poser.hidden = true; resultat.textContent = 'Saisissez au moins 2 caractères.'; return; }
      const b = await parcourir(p => MPDS.pdfRecherche.chercherPage(p, cible));
      if (!b) return;
      // « 0 occurrence » n'est jamais présenté comme un document propre : les pages sans texte sont nommées
      resultat.textContent = (b.n ? '« ' + terme + ' » : ' + b.n + (b.n > 1 ? ' occurrences, ' : ' occurrence, ') + pages(b.avec) + '.'
        : 'Aucune occurrence de « ' + terme + ' » dans le texte du document.') + scans(b.sans);
      proposer(b.n, [terme], b.poses, 'l\'occurrence', 'occurrences');
    }

    // Les noms, adresses et organisations ne sont jamais repérés : le résultat le dit à chaque fois
    async function repererDonnees() {
      const b = await parcourir(p => MPDS.pdfRecherche.chercherDonnees(p));
      if (!b) return;
      resultat.textContent = (b.n ? 'Données personnelles repérées : ' + decompte(b.trouvees) + ', ' + pages(b.avec) + '.'
        : 'Aucune donnée personnelle repérée (e-mail, téléphone, NIR, IBAN, plaque).')
        + (b.douteux ? ' À vérifier : ' + b.douteux + (b.douteux > 1 ? ' numéros' : ' numéro') + ' en forme de NIR à clé invalide, '
          + pages(b.pagesDouteux) + (b.douteux > 1 ? ', non caviardés.' : ', non caviardé.') : '')
        + ' Les noms, adresses et organisations ne sont pas repérés : relisez le document.' + scans(b.sans);
      proposer(b.n, [...new Set(b.trouvees.map(d => d.valeur))], b.poses, 'la donnée', 'données');
    }

    ouvrir.addEventListener('click', () => {
      if (!panneau.hidden) { fermer(); return; }
      panneau.hidden = false; champ.focus();
    });
    fermerBtn.addEventListener('click', fermer);
    champ.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); fermer(); ouvrir.focus(); } });
    champ.addEventListener('input', () => { trouve = null; poser.hidden = true; });
    panneau.addEventListener('submit', e => { e.preventDefault(); chercher(); });
    reperer.addEventListener('click', repererDonnees);
    poser.addEventListener('click', () => {
      if (!trouve) return;
      const vivantes = trouve.poses.filter(([entree]) => modele.liste.includes(entree));
      for (const t of trouve.termes) modele.termes.add(t);   // contrôlés dans le fichier exporté (recherche.js, verifier)
      annotations.ajouterLot(vivantes);
      trouve = null; poser.hidden = true;
      resultat.textContent = vivantes.length + (vivantes.length > 1 ? ' zones noires posées.' : ' zone noire posée.')
        + ' Vérifiez chaque page : une zone en trop se retire avec l\'outil Sélection puis Suppr, Ctrl+Z retire tout le lot. À l\'enregistrement, chaque page caviardée devient une image.';
    });

    return { fermer };
  }

  MPDS.pdfCaviardage = { creer };
})();
