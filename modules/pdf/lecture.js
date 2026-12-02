// Module PDF — couches de lecture de la page affichée : texte sélectionnable (Ctrl+C) et liens cliquables, actifs avec
// l'outil Sélection (pdf.css). Texte : couche de PDF.js 3.11 (renderTextLayer), sous le calque d'annotations ;
// liens : au-dessus, sans prendre le pointeur (voir brancher). Lien web : http, https et mailto seulement, nouvel
// onglet, sans référent. Lien interne : la page visée du même fichier, si elle est encore dans le document (suivre :
// aussi pour les signets, signets.js). Rien n'est stocké. Publie MPDS.pdfLecture.creer(ctx).
//   ctx = { modele, aller(n), message(texte, erreur) }
(() => {
  'use strict';
  const PROTOCOLES = ['http:', 'https:', 'mailto:'];

  // Adresse web sûre, sinon null
  function adresse(url) {
    try { const u = new URL(url); return PROTOCOLES.includes(u.protocol) ? u.href : null; } catch { return null; }
  }

  function creer(ctx) {
    // Index (0-based) de la page visée par une destination PDF.js, dans le fichier d'origine ; -1 si introuvable
    async function cible(doc, dest) {
      const d = typeof dest === 'string' ? await doc.getDestination(dest) : dest;
      const ref = Array.isArray(d) ? d[0] : null;
      if (ref && typeof ref === 'object') return doc.getPageIndex(ref);
      return Number.isInteger(ref) ? ref : -1;
    }

    async function suivre(source, dest) {
      try {
        const i = await cible(source.doc, dest);
        const n = ctx.modele.liste.findIndex(p => p.source === source && p.index === i);
        if (n >= 0) { ctx.aller(n + 1); return; }
      } catch { /* destination illisible : même message */ }
      ctx.message('La page visée par ce lien n\'est pas dans le document.', true);
    }

    async function texte(feuille, p, vue) {
      const contenu = await p.getTextContent();
      if (!feuille.isConnected) return;
      const couche = document.createElement('div');
      couche.className = 'pdf-texte';
      couche.style.setProperty('--scale-factor', String(vue.scale));
      feuille.firstChild.after(couche);   // juste après le canvas : sous le calque d'annotations
      await pdfjsLib.renderTextLayer({ textContentSource: contenu, container: couche, viewport: vue }).promise;
    }

    async function liens(feuille, entree, p, base) {
      const liste = (await p.getAnnotations()).filter(a => a.subtype === 'Link' && (a.url || a.dest));
      if (!feuille.isConnected || !liste.length) return;
      const couche = document.createElement('div');
      couche.className = 'pdf-liens';
      for (const a of liste) {
        const url = a.url ? adresse(a.url) : null;
        if (a.url && !url) continue;
        // Zones actives : celles du lien (QuadPoints, [haut-gauche, haut-droit, bas-gauche, bas-droit]), sinon son rectangle
        const zones = a.quadPoints ? a.quadPoints.map(q => [q[2].x, q[2].y, q[1].x, q[1].y]) : [a.rect];
        zones.forEach((zone, k) => {
          const [x0, y0, x1, y1] = pdfjsLib.Util.normalizeRect(base.convertToViewportRectangle(zone));
          let el;
          if (url) {
            el = Object.assign(document.createElement('a'), { href: url, target: '_blank', rel: 'noopener noreferrer', title: url });
            el.setAttribute('aria-label', 'Lien : ' + url);
          } else {
            el = Object.assign(document.createElement('button'), { type: 'button', title: 'Aller à la page visée' });
            el.setAttribute('aria-label', 'Aller à la page visée');
            el.addEventListener('click', () => suivre(entree.source, a.dest));
          }
          if (k) { el.tabIndex = -1; el.setAttribute('aria-hidden', 'true'); }   // une seule étape au clavier par lien
          el.className = 'pdf-lien';
          Object.assign(el.style, { left: x0 / base.width * 100 + '%', top: y0 / base.height * 100 + '%',
            width: (x1 - x0) / base.width * 100 + '%', height: (y1 - y0) / base.height * 100 + '%' });
          couche.append(el);
        });
      }
      if (!couche.childElementCount) return;
      feuille.append(couche);
      brancher(feuille, couche);
    }

    // Les liens ne prennent pas le pointeur (pdf.css) : le texte qu'ils couvrent se sélectionne en glissant et les
    // annotations passent devant. Un clic sans glisser (moins de 4 px), hors annotation, sur la zone d'un lien le suit.
    // Couche masquée (autre outil que Sélection) : rien, ni à la souris ni au clavier.
    function brancher(feuille, couche) {
      const sous = e => {
        if (getComputedStyle(couche).visibility !== 'visible' || e.target.closest('.pdf-calque')) return null;
        return [...couche.children].find(el => {
          const r = el.getBoundingClientRect();
          return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
        }) || null;
      };
      const survoler = el => {
        for (const x of couche.children) x.classList.toggle('pdf-lien-survol', x === el);
        feuille.classList.toggle('pdf-sur-lien', !!el);
        if (el) feuille.title = el.title; else feuille.removeAttribute('title');
      };
      let appui = null;
      feuille.addEventListener('pointerdown', e => { appui = [e.clientX, e.clientY]; });
      feuille.addEventListener('click', e => {
        // glisser (sélection du texte), ou clic venu du clavier ou de el.click() ci-dessous (coordonnées 0, 0) : ignoré
        if (!appui || Math.hypot(e.clientX - appui[0], e.clientY - appui[1]) > 4) return;
        const el = sous(e);
        if (el) el.click();
      });
      feuille.addEventListener('pointermove', e => survoler(sous(e)));
      feuille.addEventListener('pointerleave', () => survoler(null));
    }

    // Pose les deux couches sur la page qui vient d'être affichée (asynchrone ; abandonné si la page a changé).
    // base : viewport à l'échelle 1 ; vue : même rotation, à l'échelle affichée
    function poser(feuille, entree, p, base, vue) {
      const erreur = err => console.warn('Couche de lecture non posée :', (err && err.message) || err);
      texte(feuille, p, vue).catch(erreur);
      liens(feuille, entree, p, base).catch(erreur);
    }

    return { poser, suivre };
  }

  MPDS.pdfLecture = { creer, adresse };
})();
