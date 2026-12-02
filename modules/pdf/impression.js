// Module PDF — impression : le PDF tel qu'il serait enregistré (export.js : pivotements, annotations, champs,
// zones caviardées) est relu par PDF.js, chaque page rendue en image dans une zone ajoutée à <body>, puis la fenêtre
// d'impression du navigateur s'ouvre (pdf.css masque le reste à l'impression). Pas d'iframe : la CSP l'interdit.
// Chaque page imprimée garde la taille de la page du PDF (règles @page nommées, générées d'après les dimensions :
// aucune donnée de fichier). Annotations du PDF : règles d'impression (intent 'print'). Rien n'est stocké.
// Publie MPDS.pdfImpression.imprimer(octets, titre, progression(k, n), valide()) ; valide() faux (document fermé ou
// remplacé) : tout est abandonné, rien ne s'imprime, → false.
(() => {
  'use strict';
  const DPI = 200;               // compromis netteté du texte / mémoire (une page A4 : 1654 × 2339 px)
  const MAX_PIXELS = 16777216;   // plafond d'un canvas (comme visionneuse.js)
  const MM = 25.4 / 72;          // points PDF → millimètres

  // Rend chaque page en PNG ; → [{ url, l, h (mm) }], arrêté dès que valide() est faux. Le document PDF.js est détruit à la fin.
  async function rendre(octets, progression, valide) {
    const doc = await (await MPDS.pdfjs.ouvrir(octets)).promise, pages = [];
    try {
      for (let i = 1; i <= doc.numPages && valide(); i++) {
        progression(i, doc.numPages);
        const p = await doc.getPage(i), base = p.getViewport({ scale: 1 });
        const vue = p.getViewport({ scale: Math.min(DPI / 72, Math.sqrt(MAX_PIXELS / (base.width * base.height))) });
        const cv = document.createElement('canvas');
        cv.width = Math.floor(vue.width); cv.height = Math.floor(vue.height);
        // intent 'print' : annotations « à imprimer » présentes, « écran seulement » absentes ; fond blanc posé par PDF.js
        await p.render({ canvasContext: cv.getContext('2d'), viewport: vue, intent: 'print' }).promise;
        const blob = await new Promise(ok => cv.toBlob(ok, 'image/png'));
        cv.width = cv.height = 0;   // mémoire du canvas rendue tout de suite
        if (!blob) throw new Error('page ' + i + ' trop grande pour être rendue');
        pages.push({ url: URL.createObjectURL(blob), l: base.width * MM, h: base.height * MM });
      }
    } catch (err) { pages.forEach(x => URL.revokeObjectURL(x.url)); throw err; }
    finally { doc.destroy().catch(() => {}); }
    return pages;
  }

  // Met en place la zone et les règles @page ; → fin() remet tout en place
  async function preparer(pages, titre) {
    document.getElementById('pdf-impression')?.remove();
    document.getElementById('pdf-impression-pages')?.remove();
    const tailles = new Map(), zone = document.createElement('div');
    zone.id = 'pdf-impression';
    for (const { url, l, h } of pages) {
      const cle = l.toFixed(1) + 'mm ' + h.toFixed(1) + 'mm';
      if (!tailles.has(cle)) tailles.set(cle, 'pdf-page-' + tailles.size);
      const feuille = document.createElement('div');
      feuille.className = 'pdf-impression-feuille';
      feuille.style.setProperty('page', tailles.get(cle));
      feuille.style.width = l.toFixed(1) + 'mm';
      feuille.style.height = (h - 0.5).toFixed(1) + 'mm';   // un arrondi au-dessus de la page créerait une page blanche
      const img = new Image();
      img.alt = '';
      img.src = url;
      feuille.append(img);
      zone.append(feuille);
    }
    const style = document.createElement('style');
    style.id = 'pdf-impression-pages';
    style.textContent = [...tailles].map(([taille, nom]) => '@page ' + nom + ' { size: ' + taille + '; margin: 0; }').join('\n');
    document.head.append(style);
    document.body.append(zone);
    await Promise.all([...zone.querySelectorAll('img')].map(i => i.decode().catch(() => {})));
    document.documentElement.classList.add('pdf-imprime');
    const ancien = document.title;
    document.title = titre;   // nom proposé par « Enregistrer au format PDF »
    return function fin() {
      zone.remove(); style.remove();
      document.documentElement.classList.remove('pdf-imprime');
      document.title = ancien;
      pages.forEach(x => URL.revokeObjectURL(x.url));
    };
  }

  async function imprimer(octets, titre, progression = () => {}, valide = () => true) {
    const fin = await preparer(await rendre(octets, progression, valide), titre);
    if (!valide()) { fin(); return false; }   // document fermé ou remplacé : zone et images retirées, rien d'imprimé
    window.addEventListener('afterprint', fin, { once: true });
    window.print();
    return true;
  }

  MPDS.pdfImpression = { imprimer };
})();
