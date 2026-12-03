// Module PDF — visionneuse : une page à la fois, pagination, zoom, clavier ; affiche le modèle de
// pages (pages.js) avec ses miniatures (miniatures.js) et ses actions (actions.js).
// Dépend de commun/coeur.js (MPDS) et commun/pdfjs.js (MPDS.pdfjs). Rien n'est stocké.
(() => {
  'use strict';
  const ID = 'pdf';
  const NIVEAUX = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];
  const ZOOM_MIN = NIVEAUX[0], ZOOM_MAX = NIVEAUX[NIVEAUX.length - 1];
  const MARGE = 32;            // marge horizontale de la scène (2 × 1rem, voir pdf.css)
  const MAX_PIXELS = 16777216; // plafond de pixels d'un canvas de rendu (valeur de PDF.js, maxCanvasPixels)

  let racine = null, module = null, q = null;   // section du module, son conteneur, éléments par nom
  const modele = MPDS.pdfPages.creer();          // pages affichées : [{ source, index, rotation }]
  let miniatures = null, actions = null, annot = null, formulaire = null, fusion = null, lecture = null, signets = null;   // annot : annotations (outils.js)
  let page = 1, courante = null, zoom = 1, ajuste = true;   // page : position (1-based) ; courante : sa page du modèle
  let baseAffichee = null;   // viewport (échelle 1) de la page à l'écran
  let tacheRendu = null, jetonRendu = 0, jetonOuverture = 0, jetonRemplacement = 0, tailleScene = 0, erreurRendu = false, arriveeVoulue = null;

  const bornes = (v, min, max) => Math.min(max, Math.max(min, v));
  const SAISIE = /^(INPUT|TEXTAREA|SELECT)$/;
  const etat = e => { module.dataset.etat = e; };

  function message(texte, erreur) {
    q.etat.textContent = texte || '';
    q.etat.classList.toggle('pdf-erreur', !!erreur);
    q.etat.setAttribute('role', erreur ? 'alert' : 'status');
  }

  function majBarre() {
    const n = modele.liste.length;
    q.num.max = String(n);
    q.num.value = String(page);
    q.total.textContent = '/ ' + n;
    q.prec.disabled = page <= 1;
    q.suiv.disabled = page >= n;
    q.zoom.textContent = Math.round(zoom * 100) + ' %';
    q.moins.disabled = zoom <= ZOOM_MIN + 1e-9;
    q.plus.disabled = zoom >= ZOOM_MAX - 1e-9;
    q.largeur.setAttribute('aria-pressed', String(ajuste));
    miniatures.marquer(page);
    actions.maj();
    if (annot) annot.maj();   // Annuler/Rétablir : une page supprimée emporte ses commandes
  }

  function annulerRendu() {
    if (tacheRendu) { try { tacheRendu.cancel(); } catch { /* déjà terminé */ } tacheRendu = null; }
  }

  // Dessine la page courante dans un NOUVEAU canvas, mis en place une fois prêt
  // (pas de clignotement, et jamais deux rendus sur le même canvas).
  async function afficher() {
    const entree = modele.liste[page - 1];
    if (!entree) return;
    const mon = ++jetonRendu;
    annulerRendu();
    majBarre();
    try {
      const p = await entree.source.doc.getPage(entree.index + 1);
      if (mon !== jetonRendu) return;
      const rotation = (p.rotate + entree.rotation) % 360;   // pivotement de l'utilisateur ajouté à celui de la page
      const base = p.getViewport({ scale: 1, rotation });
      if (ajuste && q.scene.clientWidth > MARGE + 50) zoom = bornes((q.scene.clientWidth - MARGE) / base.width, ZOOM_MIN, ZOOM_MAX);
      majBarre();
      // Définition du rendu plafonnée (limite des canvas, Safari surtout) ; la taille affichée ne change pas
      const dpr = window.devicePixelRatio || 1, echelle = Math.min(zoom * dpr, Math.sqrt(MAX_PIXELS / (base.width * base.height)));
      const vue = p.getViewport({ scale: echelle, rotation });
      const cv = document.createElement('canvas');
      cv.id = 'pdf-canvas';
      cv.width = Math.floor(vue.width); cv.height = Math.floor(vue.height);
      cv.style.width = Math.floor(base.width * zoom) + 'px'; cv.style.height = Math.floor(base.height * zoom) + 'px';
      const tache = p.render({ canvasContext: cv.getContext('2d'), viewport: vue });
      tacheRendu = tache;
      await tache.promise;
      if (mon !== jetonRendu) return;
      tacheRendu = null;
      const feuille = annot.poser(cv, entree, { view: p.view, rotation }, base);   // canvas + calque d'annotations
      q.scene.replaceChildren(feuille);
      baseAffichee = base;
      if (arriveeVoulue) { placer(arriveeVoulue); arriveeVoulue = null; }
      formulaire.poser(feuille, entree, p, base).catch(() => {});   // couche de saisie du formulaire (asynchrone ; source détruite entre-temps : rien)
      lecture.poser(feuille, entree, p, base, p.getViewport({ scale: zoom, rotation }));   // texte à copier, liens (asynchrone)
      tailleScene = q.scene.clientWidth;
      if (erreurRendu) { erreurRendu = false; message(''); }   // l'alerte d'une page illisible ne survit pas à la suivante
    } catch (err) {
      if (err && err.name === 'RenderingCancelledException') return;
      if (mon !== jetonRendu) return;
      q.scene.replaceChildren();   // pas l'ancienne page sous le nouveau numéro
      erreurRendu = true; arriveeVoulue = null;
      message('Cette page ne peut pas être affichée (' + ((err && err.message) || err) + ').', true);
    }
  }

  // Défile la scène : 'haut', 'bas', ou { x, y } (points PDF ; null : bord gauche ou haut) amené en haut à gauche
  function placer(arrivee) {
    const f = q.scene.firstChild;
    if (!f || !baseAffichee) return;
    if (arrivee === 'haut' || arrivee === 'bas') { q.scene.scrollTop = arrivee === 'bas' ? q.scene.scrollHeight : 0; return; }
    const [, , , haut] = baseAffichee.viewBox, [vx, vy] = baseAffichee.convertToViewportPoint(arrivee.x ?? baseAffichee.viewBox[0], arrivee.y ?? haut);
    const rf = f.getBoundingClientRect(), rs = q.scene.getBoundingClientRect();
    q.scene.scrollTop += rf.top + vy * zoom - rs.top;
    q.scene.scrollLeft += rf.left + vx * zoom - rs.left;
  }

  // arrivee : 'haut' ou 'bas' (molette), ou endroit visé par un lien ou un signet (placer) ; aussi sur la page affichée
  function allerA(n, arrivee) {
    if (!modele.liste.length) return;
    const v = Math.round(parseFloat(n));
    const cible = Number.isFinite(v) ? bornes(v, 1, modele.liste.length) : page;   // saisie invalide : on garde la page
    if (cible === page && q.scene.firstChild) { majBarre(); if (arrivee) placer(arrivee); return; }
    page = cible; courante = modele.liste[page - 1]; arriveeVoulue = arrivee;
    afficher();
  }

  function changerZoom(sens) {
    if (!modele.liste.length) return;
    const suivant = sens > 0 ? NIVEAUX.find(v => v > zoom + 1e-6) : [...NIVEAUX].reverse().find(v => v < zoom - 1e-6);
    if (!suivant) return;
    zoom = suivant; ajuste = false;
    afficher();
  }

  // Aligne tout l'affichage sur le modèle après une action ; la page courante est suivie
  // (même page, nouvelle position) ou, si elle a disparu, la position est bornée.
  function rafraichir({ rendre } = {}) {
    const i = modele.liste.indexOf(courante);
    page = i >= 0 ? i + 1 : bornes(page, 1, modele.liste.length);
    courante = modele.liste[page - 1];
    miniatures.rafraichir();
    annot.purger();   // les commandes d'annulation des pages retirées ne retiennent plus leur fichier
    signets.maj();   // un fichier dont toutes les pages sont retirées perd ses signets
    formulaire.maj();   // ... et son bandeau formulaire, sans attendre le rendu de la page affichée
    const n = modele.liste.length;
    q.nb.textContent = n === 1 ? '1 page' : n + ' pages';
    majBarre();
    if (rendre) afficher();
  }

  function fermerDocument() {
    jetonRendu++;
    jetonRemplacement++;   // le document est remplacé ou fermé : les ajouts du mode fusion en cours sont abandonnés
    annulerRendu();
    lecture.annuler();
    annot.vider(); formulaire.vider(); signets.vider(); miniatures.fermer(); actions.fermer(); q.scene.replaceChildren();
    modele.vider();      // détruit les documents PDF.js
    courante = null;
  }

  // « Fermer » : retour à l'écran vide. L'ouverture ou l'ajout en cours et les PDF en attente du mode fusion
  // sont abandonnés ; le mode fusion reste tel quel.
  function fermer() {
    if (modele.modifie && modele.liste.length && !confirm('Des modifications ne sont pas enregistrées. Fermer le document et les perdre ?')) return;
    fusion.remplacer(async abandonner => {
      jetonOuverture++;
      fermerDocument(); abandonner();
      page = 1; etat('vide'); message('');
      q.nom.textContent = ''; q.nb.textContent = ''; q.outils.hidden = true;
      actions.maj();
      q.vide.focus();   // le bouton Fermer disparaît
    });
  }

  // ---- Ouverture (lecture et contrôle du fichier : depot.js) ----
  const { lire, raison } = MPDS.pdfDepot;
  const messageErreur = err => message(raison(err), true);

  // erreurs (plusieurs fichiers) : un fichier illisible y est nommé, sans message, et ouvrir renvoie null
  // Renvoie le jeton de remplacement du document mis en place (les ajouts qui suivent ne visent que lui) : toujours > 0
  async function ouvrir(fichier, erreurs, abandonner) {
    if (!fichier || typeof fichier.arrayBuffer !== 'function') return false;
    const mon = ++jetonOuverture;
    etat(modele.liste.length ? 'pret' : 'chargement');
    message('Chargement de « ' + fichier.name + ' »…');
    let source;
    try { source = await lire(fichier); }
    catch (err) {
      if (mon !== jetonOuverture) return;
      etat(modele.liste.length ? 'pret' : 'vide');      // le document déjà ouvert reste affiché
      if (erreurs) { erreurs.push(raison(err, fichier)); return null; }
      messageErreur(err);
      return false;
    }
    if (mon !== jetonOuverture || (modele.modifie && !confirm('Des modifications ne sont pas enregistrées. Ouvrir « ' + fichier.name + ' » et les perdre ?'))) {
      source.doc.destroy().catch(() => {});
      if (mon === jetonOuverture) { etat('pret'); message(''); }
      return false;
    }
    fermerDocument();                    // détruit l'ancien document
    if (abandonner) abandonner();        // remplacement effectif : les arrivées en attente du mode fusion ne visent plus ce document
    const jeton = jetonRemplacement;
    modele.ouvrir(source); formulaire.detecter(source);
    page = 1; courante = modele.liste[0]; zoom = 1; ajuste = true;
    q.nom.textContent = fichier.name;
    q.outils.hidden = false;
    const invite = document.activeElement === q.vide;
    etat('pret');
    if (invite) q.scene.focus();          // l'invite disparaît : le focus passe à la page plutôt qu'au document
    message('');
    rafraichir();
    await afficher();
    return jeton;
  }

  // Plusieurs fichiers choisis ou déposés : le premier lisible s'ouvre (remplace le document), les suivants y sont
  // ajoutés ; les illisibles sont nommés. Ouverture refusée (modifications à garder) ou supplantée : rien de plus.
  async function ouvrirTous(fichiers, abandonner) {
    const erreurs = [];
    for (let i = 0; i < fichiers.length; i++) {
      const jeton = await ouvrir(fichiers[i], erreurs, abandonner);   // celui du document que CETTE ouverture met en place
      if (jeton === null) continue;
      if (jeton) await fusion.ajouter(fichiers.slice(i + 1), erreurs, jeton);
      return;
    }
    message(erreurs.join(' '), true);   // aucun fichier lisible
  }

  // Page ou fichier ajouté ou déplacé : en mode fusion, il devient la page courante (la planche le garde à l'écran)
  function suivre(p) {
    if (fusion.actif) courante = p;
    rafraichir({ rendre: fusion.actif });
  }

  // ---- Clavier : seulement si le module est affiché et hors champ de saisie ----
  function surTouche(e) {
    if (MPDS.actif() !== ID || !modele.liste.length || e.altKey || e.metaKey) return;
    // Ctrl+P : le document, pas l'écran de l'application (même depuis un champ)
    if (e.ctrlKey && !e.shiftKey && (e.key === 'p' || e.key === 'P')) { e.preventDefault(); actions.imprimer(); return; }
    const c = e.target;
    if (c && (SAISIE.test(c.tagName) || c.isContentEditable)) return;
    let fait = true;
    if (e.ctrlKey) {
      if (e.key === '+' || e.key === '=') changerZoom(1);
      else if (e.key === '-' || e.key === '_') changerZoom(-1);
      else fait = false;
    } else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && c === q.scene && q.scene.scrollWidth > q.scene.clientWidth) {
      fait = false;   // page plus large que la scène (zoom) : ←/→ la font défiler (WCAG 2.1.1) ; PageUp/PageDown changent de page
    } else if (e.key === 'ArrowRight' || e.key === 'PageDown') allerA(page + 1);
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') allerA(page - 1);
    else if (e.key === 'Home') allerA(1);
    else if (e.key === 'End') allerA(modele.liste.length);
    else fait = false;
    if (fait) e.preventDefault();
  }

  function monter(section) {
    racine = section;
    racine.innerHTML = MPDS.pdfGabarit();    // gabarit statique (gabarit.js) : aucune donnée de fichier
    module = racine.querySelector('.pdf-module');
    q = {};
    for (const n of ['ouvrir', 'fichier', 'nom', 'nb', 'outils', 'prec', 'num', 'total', 'suiv', 'moins', 'zoom', 'plus', 'largeur', 'etat', 'vide', 'miniatures', 'scene', 'barre-pages', 'barre-doc', 'barre-annot', 'bandeau-form', 'modif', 'fusion', 'fermer', 'signets', 'signets-liste']) {
      q[n] = racine.querySelector('#pdf-' + n);
    }
    miniatures = MPDS.pdfMiniatures.creer({
      modele, conteneur: q.miniatures,
      aller: allerA,
      deplacer: (p, vers) => { modele.deplacer(p, vers); suivre(p); },
      parLots: () => fusion.actif,
      deplacerLot: (p, vers) => { modele.deplacerLot(p, vers); suivre(p); },
      surSelection: () => actions.maj(),
    });
    actions = MPDS.pdfActions.creer({
      modele, barre: q['barre-pages'], barreDoc: q['barre-doc'], modif: q.modif, courante: () => page, nom: () => q.nom.textContent,
      rafraichir, message,
    });
    formulaire = MPDS.pdfFormulaire.creer({ modele, bandeau: q['bandeau-form'], message, majBarre, rafraichir });
    lecture = MPDS.pdfLecture.creer({ modele, aller: allerA, message });
    // Signet suivi : sur téléphone, le panneau est sous la page ; la scène revient à l'écran si elle en est sortie
    const montrerScene = () => { const r = q.scene.getBoundingClientRect(); if (r.top < 0 || r.top > innerHeight - 80) q.scene.scrollIntoView({ block: 'start' }); };
    signets = MPDS.pdfSignets.creer({ modele, zone: q.signets, liste: q['signets-liste'],
      suivre: async (source, dest) => { if (await lecture.suivre(source, dest)) montrerScene(); } });
    annot = MPDS.pdfOutils.creer({ modele, barre: q['barre-annot'], aller: allerA, majBarre, message });
    fusion = MPDS.pdfFusion.creer({
      modele, module, zone: q.fusion, bouton: actions.boutonFusion, message, ouvrirTous, jeton: () => jetonRemplacement,
      rafraichir: () => { if (modele.liste.length) rafraichir(); },
      surAjout: (source, premiere) => { formulaire.detecter(source); suivre(premiere); },
    });
    actions.maj();
    const choisir = () => q.fichier.click();
    q.ouvrir.addEventListener('click', choisir);
    q.vide.addEventListener('click', choisir);
    q.fichier.addEventListener('change', () => { const f = [...q.fichier.files]; q.fichier.value = ''; if (f.length) fusion.remplacer(a => ouvrirTous(f, a)); });
    q.prec.addEventListener('click', () => allerA(page - 1));
    q.suiv.addEventListener('click', () => allerA(page + 1));
    q.num.addEventListener('change', () => allerA(q.num.value));
    q.moins.addEventListener('click', () => changerZoom(-1));
    q.plus.addEventListener('click', () => changerZoom(1));
    q.largeur.addEventListener('click', () => { ajuste = true; afficher(); });
    q.fermer.addEventListener('click', fermer);
    MPDS.pdfMolette.brancher(q.scene, { zoomer: changerZoom, page: () => page, total: () => modele.liste.length, aller: allerA });

    MPDS.pdfDepot.brancher(module, fusion.deposer);

    document.addEventListener('keydown', surTouche);
    window.addEventListener('beforeunload', avantDepart);
    // « Ajuster à la largeur » suit le redimensionnement de la scène
    new ResizeObserver(() => {
      const l = q.scene.clientWidth;
      if (modele.liste.length && ajuste && l > MARGE + 50 && Math.abs(l - tailleScene) >= 2) afficher();
    }).observe(q.scene);
  }

  // Fermer l'onglet ou recharger avec des modifications non enregistrées : le navigateur demande confirmation
  function avantDepart(e) {
    if (modele.liste.length && modele.modifie) { e.preventDefault(); e.returnValue = ''; }
  }

  function demonter() {
    document.removeEventListener('keydown', surTouche);
    window.removeEventListener('beforeunload', avantDepart);
    jetonOuverture++;
    if (q) { annot.detruire(); fermerDocument(); }
  }

  // Passerelle : options.avis affichés à l'ouverture ; options.nonEnregistre (créé en mémoire) : signalé à enregistrer
  async function surFichier(fichier, options = {}) {
    const ok = await fusion.remplacer(a => ouvrir(fichier, undefined, a));
    if (!ok) return ok;
    if (options.nonEnregistre) { modele.marquerModifie(); actions.maj(); }
    if (options.avis && options.avis.length) message(options.avis.join(' '), true);
    return true;
  }

  MPDS.enregistrer({ id: ID, titre: 'PDF', icone: 'pdf', monter, demonter, surFichier });

  // Liseuse par défaut : PDF ouverts depuis l'explorateur dans la PWA installée (manifeste : file_handlers ;
  // Chrome et Edge sur ordinateur). Après le démarrage du cœur (son routeur irait sinon au module par défaut).
  // Plusieurs fichiers : le premier ouvert, les autres ajoutés à la suite.
  document.addEventListener('DOMContentLoaded', () => {
    if (!('launchQueue' in window)) return;
    window.launchQueue.setConsumer(async ({ files }) => {
      if (!files || !files.length) return;
      try {
        const fichiers = await Promise.all(files.map(f => f.getFile()));   // fichier déplacé ou supprimé entre-temps : refus
        if (await MPDS.envoyer(fichiers[0], ID) && fichiers.length > 1) await fusion.ajouter(fichiers.slice(1));
      } catch (err) {
        const texte = 'Le fichier n\'a pas pu être lu (' + ((err && err.message) || err) + ').';
        if (q) message(texte, true); else console.warn(texte);   // shortcut: module jamais affiché, message en console seulement (cas rare : fichier déplacé)
      }
    });
  });
})();
