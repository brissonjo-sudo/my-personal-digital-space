// Module PDF — panneau des miniatures : une par page du modèle (rendu paresseux, case à cocher
// de sélection, glisser-déposer pour réordonner). Dépend de commun/pdfjs.js (PDF.js déjà chargé).
// Publie MPDS.pdfMiniatures.creer(ctx).
// Mode fusion : miniatures groupées par lot (pages voisines d'un même fichier), chaque lot déplaçable en entier.
//   ctx = { modele, conteneur, aller(n), deplacer(page, index), parLots(), deplacerLot(page, rang), surSelection() }
(() => {
  'use strict';
  const LARGEUR = 120, HAUTEUR = 170;   // largeur CSS d'une miniature ; hauteur provisoire (A4) avant rendu
  const TYPE_GLISSE = 'application/x-mpds-page';

  function creer(ctx) {
    const { modele, conteneur } = ctx;
    const items = new Map();   // page du modèle → { page, el, btn, cv, num, coche, rendu, v, tache }
    let observateur = null, glisse = null, cible = null;   // glisse : { page, lot (tout le fichier), el } ; cible : élément survolé

    const viser = el => {
      if (cible) cible.classList.remove('pdf-cible');
      cible = el;
      if (el) el.classList.add('pdf-cible');
    };
    const finir = () => { if (glisse) glisse.el.classList.remove('pdf-glisse'); glisse = null; viser(null); };
    // `prise` se glisse (la page, ou son lot) ; `el` reçoit ce qui est du même genre : deposer(page glissée)
    function glissable(prise, el, page, lot, deposer) {
      prise.draggable = true;
      prise.addEventListener('dragstart', e => {
        e.stopPropagation();
        finir();
        glisse = { page, lot, el }; e.dataTransfer.setData(TYPE_GLISSE, ''); e.dataTransfer.effectAllowed = 'move'; el.classList.add('pdf-glisse');
      });
      prise.addEventListener('dragend', finir);
      // type vérifié : un élément recréé pendant le geste n'a pas de dragend, et un fichier glissé ensuite n'est pas lui
      const admis = e => glisse && glisse.lot === lot && e.dataTransfer.types.includes(TYPE_GLISSE);
      el.addEventListener('dragover', e => { if (admis(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; viser(glisse.page === page ? null : el); } });
      el.addEventListener('drop', e => {
        if (!admis(e)) return;
        e.preventDefault(); e.stopPropagation();
        const p = glisse.page; finir();
        deposer(p);
      });
    }

    // Dessine la miniature dans un NOUVEAU canvas, mis en place une fois prêt (jamais deux rendus
    // sur le même canvas) ; `rendu` mémorise la rotation dessinée pour détecter un pivotement.
    function dessiner(it) {
      const v = ++it.v, rotation = it.page.rotation;
      if (it.tache) { try { it.tache.cancel(); } catch { /* déjà terminée */ } it.tache = null; }
      it.page.source.doc.getPage(it.page.index + 1).then(p => {
        if (v !== it.v) return null;
        const dpr = window.devicePixelRatio || 1, r = (p.rotate + rotation) % 360;
        const vue = p.getViewport({ scale: LARGEUR / p.getViewport({ scale: 1, rotation: r }).width * dpr, rotation: r });
        const cv = document.createElement('canvas');
        cv.width = Math.floor(vue.width); cv.height = Math.floor(vue.height);
        it.tache = p.render({ canvasContext: cv.getContext('2d'), viewport: vue });
        return it.tache.promise.then(() => {
          if (v !== it.v) return;
          it.tache = null; it.rendu = rotation;
          it.cv.replaceWith(cv); it.cv = cv;
          if (it.page.rotation !== rotation) dessiner(it);   // pivotée pendant le rendu : `rafraichir` n'a pas pu relancer
        });
      }).catch(() => { /* annulé, ou document fermé entre-temps */ });
    }

    const observer = () => observateur || (observateur = new IntersectionObserver(entrees => {
      for (const e of entrees) if (e.isIntersecting) { observateur.unobserve(e.target); dessiner(items.get(e.target.__page)); }
    }, { root: conteneur, rootMargin: '200px 0px' }));

    function creerItem(page) {
      const el = document.createElement('div');
      el.className = 'pdf-mini-item';
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'pdf-mini';
      const cv = document.createElement('canvas');
      cv.width = LARGEUR; cv.height = HAUTEUR;
      const num = document.createElement('span');
      btn.append(cv, num);
      const coche = document.createElement('input');
      coche.type = 'checkbox'; coche.className = 'pdf-coche';
      el.append(btn, coche);
      const it = { page, el, btn, cv, num, coche, rendu: null, v: 0, tache: null };
      btn.__page = page;
      btn.addEventListener('click', () => ctx.aller(modele.liste.indexOf(page) + 1));
      coche.addEventListener('change', () => { modele.cocher(page, coche.checked); ctx.surSelection(); });
      glissable(el, el, page, false, p => ctx.deplacer(p, modele.liste.indexOf(page)));
      items.set(page, it);
      observer().observe(btn);
      return it;
    }

    // Lot n° i sur n : titre (poignée pour glisser le lot entier), flèches, puis ses miniatures
    function creerLot(pages, i, n, elements) {
      const nom = pages[0].source.nom, el = document.createElement('div'), tete = document.createElement('div');
      el.className = 'pdf-lot'; tete.className = 'pdf-lot-tete';
      el.setAttribute('role', 'group');
      el.setAttribute('aria-label', 'Fichier ' + (i + 1) + ' sur ' + n + ' : ' + nom);
      const titre = document.createElement('span');
      titre.className = 'pdf-lot-nom'; titre.textContent = nom;
      tete.title = nom + ' (' + pages.length + (pages.length === 1 ? ' page)' : ' pages)');
      const fleche = (icone, sens) => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'pdf-btn pdf-btn-icone'; b.dataset.sens = String(sens);
        b.setAttribute('aria-label', 'Placer « ' + nom + ' » ' + (sens < 0 ? 'avant' : 'après'));
        b.disabled = i + sens < 0 || i + sens >= n;
        b.append(MPDS.icones.creer(icone));
        b.addEventListener('click', () => {
          ctx.deplacerLot(pages[0], i + sens);   // les lots sont recréés : le focus suit celui qu'on déplace
          const lot = items.get(pages[0]).el.closest('.pdf-lot');
          (lot.querySelector('[data-sens="' + sens + '"]:enabled') || lot.querySelector('[data-sens]:enabled') || items.get(pages[0]).btn).focus({ preventScroll: true });
        });
        return b;
      };
      tete.append(titre, fleche('precedent', -1), fleche('suivant', 1));
      const planche = document.createElement('div');
      planche.className = 'pdf-lot-pages';
      planche.append(...elements);
      el.append(tete, planche);
      glissable(tete, el, pages[0], true, p => ctx.deplacerLot(p, i));
      return el;
    }

    // Aligne le panneau sur le modèle : crée, retire, renumérote, redessine les pages pivotées
    function rafraichir() {
      const presentes = new Set(modele.liste);
      for (const [p, it] of items) if (!presentes.has(p)) { it.v++; if (observateur) observateur.unobserve(it.btn); items.delete(p); }
      const elements = modele.liste.map((p, i) => {
        const it = items.get(p) || creerItem(p);
        it.btn.dataset.page = String(i + 1);
        it.btn.setAttribute('aria-label', 'Page ' + (i + 1));
        it.num.textContent = String(i + 1);
        it.coche.checked = modele.selection.has(p);
        it.coche.setAttribute('aria-label', 'Sélectionner la page ' + (i + 1));
        if (it.rendu !== null && it.rendu !== p.rotation) dessiner(it);
        return it.el;
      });
      let k = 0;
      conteneur.replaceChildren(...(ctx.parLots()
        ? modele.lots().map((pages, i, lots) => creerLot(pages, i, lots.length, elements.slice(k, k += pages.length)))
        : elements));
    }

    // Amène la miniature dans le panneau sans faire défiler la fenêtre (scrollIntoView le ferait : sur
    // téléphone, le panneau est sous le document et la page partirait hors de l'écran)
    function montrer(el) {
      const b = el.getBoundingClientRect(), r = conteneur.getBoundingClientRect();
      if (b.top < r.top) conteneur.scrollTop += b.top - r.top; else if (b.bottom > r.bottom) conteneur.scrollTop += b.bottom - r.bottom;
      if (b.left < r.left) conteneur.scrollLeft += b.left - r.left; else if (b.right > r.right) conteneur.scrollLeft += b.right - r.right;
    }

    function marquer(n) {
      for (const it of items.values()) {
        if (+it.btn.dataset.page === n) { it.btn.setAttribute('aria-current', 'page'); montrer(it.btn); }
        else it.btn.removeAttribute('aria-current');
      }
    }

    function fermer() {
      if (observateur) { observateur.disconnect(); observateur = null; }
      for (const it of items.values()) it.v++;
      items.clear(); conteneur.replaceChildren();
    }

    return { rafraichir, marquer, fermer };
  }

  MPDS.pdfMiniatures = { creer };
})();
