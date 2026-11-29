// Module Images — créer un PDF : une page A4 par image, dans l'ordre de la liste, en portrait ou en paysage
// selon l'image, agrandie ou réduite pour remplir la page dans une marge de 10 mm, centrée. Chaque image est
// décodée (orientation EXIF appliquée) puis réencodée : aucune métadonnée (EXIF, position GPS…) ne passe dans
// le PDF. Photos (JPEG, WebP, AVIF, HEIC…) en JPEG ; images sans perte (PNG, GIF, BMP : captures, logos) en PNG, pour
// un texte net. Au plus 300 ppp à la taille affichée : une image plus fine est réduite (poids du PDF).
// Dépend de traitement.js (MPDS.imgTraitement), metadonnees.js (MPDS.imgMeta) et de pdf-lib (MPDS.pdfExport).
// Publie MPDS.imgVersPdf.{ creer, cadre }.
(() => {
  'use strict';
  const A4 = [595.28, 841.89], MARGE = 28.35, PPP = 300, QUALITE = 0.92;   // points PDF (1/72 po) ; 10 mm
  const SANS_PERTE = new Set(['png', 'gif', 'bmp']);

  // Page (pw × ph) et emplacement de l'image (x, y, dw × dh), en points, pour une image de w × h pixels
  function cadre(w, h) {
    const [pw, ph] = w > h ? [A4[1], A4[0]] : A4;
    const f = Math.min((pw - 2 * MARGE) / w, (ph - 2 * MARGE) / h), dw = w * f, dh = h * f;
    return { pw, ph, x: (pw - dw) / 2, y: (ph - dh) / 2, dw, dh };
  }

  // Une image → une page du document `doc` (pdf-lib)
  async function page(doc, fichier) {
    const T = MPDS.imgTraitement;
    const fmt = MPDS.imgMeta.format(new Uint8Array(await fichier.slice(0, 64).arrayBuffer())), png = SANS_PERTE.has(fmt);
    const bmp = await T.image(fichier, fmt);
    try {
      const c = cadre(bmp.width, bmp.height), r = Math.min(1, c.dw / 72 * PPP / bmp.width);
      const blob = await T.encoder(bmp, Math.max(1, Math.round(bmp.width * r)), Math.max(1, Math.round(bmp.height * r)),
        png ? 'image/png' : 'image/jpeg', QUALITE);
      const octets = new Uint8Array(await blob.arrayBuffer());
      const image = png ? await doc.embedPng(octets) : await doc.embedJpg(octets);
      doc.addPage([c.pw, c.ph]).drawImage(image, { x: c.x, y: c.y, width: c.dw, height: c.dh });
    } finally { bmp.close(); }
  }

  // fichiers → { octets (PDF, ou null si aucune image lisible), pages, erreurs: [texte nommant le fichier] }
  // suivi(k, n) : appelé avant chaque image
  async function creer(fichiers, suivi = () => {}) {
    const { PDFDocument } = await MPDS.pdfExport.bibliotheque();
    const doc = await PDFDocument.create({ updateMetadata: false });   // ni producteur, ni dates
    const erreurs = [];
    for (const [k, f] of fichiers.entries()) {
      suivi(k + 1, fichiers.length);
      try { await page(doc, f); }
      catch (err) { erreurs.push('« ' + f.name + ' » non ajoutée : ' + (err.name === 'Image' ? err.message : 'erreur inattendue (' + err.message + ').')); }
    }
    const pages = doc.getPageCount();
    return { octets: pages ? await doc.save() : null, pages, erreurs };
  }

  MPDS.imgVersPdf = { creer, cadre };
})();
