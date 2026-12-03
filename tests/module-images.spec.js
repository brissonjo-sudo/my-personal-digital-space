// Module Images : retrait des métadonnées sans perte (liste blanche JPEG / PNG), redimensionnement,
// compression, conversion, lot en .zip, erreurs, passerelle vers Convertir.
'use strict';

const fs = require('fs');
const { test, expect, ouvrirApp } = require('./aide');

// « Exif » n'y figure pas : une photo tournée garde un EXIF minimal (l'orientation seule), vérifié octet pour octet
const SECRETS_JPEG = ['Ville-Secrete', 'mpf-secret', 'c2pa-secret', 'iptc-secret', 'commentaire-secret', 'video-secrete'];
const SECRETS_PNG = ['png-secret', 'exif-secret', 'tIME', 'prive-secret', 'apres-secret'];

async function ouvrirImages(page) {
  await ouvrirApp(page);
  await page.locator('.rail-lien[data-module="images"]').click();
  await expect(page.locator('#img-depot')).toBeVisible();
}
const traiter = async page => {
  await page.getByRole('button', { name: 'Traiter les images' }).click();
  await expect(page.locator('#img-etat')).toContainText('Rien n\'a quitté votre appareil');
};
async function telecharger(page, declencheur) {
  const [dl] = await Promise.all([page.waitForEvent('download'), declencheur.click()]);
  return { nom: dl.suggestedFilename(), octets: fs.readFileSync(await dl.path()) };
}
const contient = (octets, s) => octets.includes(Buffer.from(s, 'latin1'));
// Couleur (RGBA) des pixels donnés, une fois l'image décodée par le navigateur (orientation EXIF appliquée)
const couleurs = (page, octets, points) => page.evaluate(async ({ o, points }) => {
  const b = await createImageBitmap(new Blob([new Uint8Array(o)]));
  const c = Object.assign(document.createElement('canvas'), { width: b.width, height: b.height }), x = c.getContext('2d');
  x.drawImage(b, 0, 0);
  return { w: b.width, h: b.height, px: points.map(([u, v]) => [...x.getImageData(u, v, 1, 1).data]) };
}, { o: [...octets], points });
const rouge = p => p[0] > 180 && p[2] < 80, bleu = p => p[2] > 180 && p[0] < 80;

test('JPEG : liste blanche, rien d\'autre ne reste, données d\'image intactes, orientation seule réécrite, GPS relevé', async ({ page }) => {
  await ouvrirApp(page);
  const r = await page.evaluate(async () => {
    const f = await Fab.jpegAvecMeta('p.jpg');
    const n = MPDS.imgMeta.nettoyer(new Uint8Array(await f.arrayBuffer()));
    return { sortie: [...n.octets], attendu: [...f.attendu], retires: n.retires, orientation: n.orientation, gps: n.gps };
  });
  const sortie = Buffer.from(r.sortie);
  for (const s of SECRETS_JPEG) expect(contient(sortie, s), s).toBe(false);
  expect(contient(sortie, 'icc-garde')).toBe(true);
  expect(r.sortie).toEqual(r.attendu);   // octet pour octet : segments retirés, EXIF réduit à l'orientation
  expect(r.retires).toEqual(['EXIF', 'XMP', 'MPF (images multiples)', 'JUMBF / C2PA (provenance)', 'IPTC', 'commentaire',
    'données cachées après la fin de l\'image (vidéo, profondeur, autres images)']);
  expect([r.orientation, r.gps]).toEqual([6, true]);
});

test('PNG : blocs critiques et de couleur gardés, texte, EXIF, date, bloc privé et suite après IEND retirés', async ({ page }) => {
  await ouvrirApp(page);
  const r = await page.evaluate(async () => {
    const f = await Fab.pngAvecMeta('p.png');
    const n = MPDS.imgMeta.nettoyer(new Uint8Array(await f.arrayBuffer()));
    return { sortie: [...n.octets], attendu: [...f.attendu], retires: n.retires };
  });
  for (const s of SECRETS_PNG) expect(contient(Buffer.from(r.sortie), s), s).toBe(false);
  expect(r.sortie).toEqual(r.attendu);
  expect(r.retires).toEqual(['texte (auteur, logiciel, commentaire…)', 'EXIF', 'date de modification', 'bloc prVt',
    'données cachées après la fin de l\'image (vidéo, profondeur, autres images)']);
});

test('structure inattendue : refus, jamais de fichier tronqué ; formats reconnus aux premiers octets', async ({ page }) => {
  await ouvrirApp(page);
  const r = await page.evaluate(async () => {
    const essai = o => { try { MPDS.imgMeta.nettoyer(o); return 'accepté'; } catch (e) { return e.name + ' : ' + e.message; } };
    const jpeg = new Uint8Array(await (await Fab.jpegAvecMeta('p.jpg')).arrayBuffer());
    const png = new Uint8Array(await (await Fab.pngAvecMeta('p.png')).arrayBuffer());
    const sos = jpeg.findIndex((x, i) => x === 0xFF && jpeg[i + 1] === 0xDA);
    const inconnu = new Uint8Array([...jpeg.subarray(0, 2), ...Fab.segmentJpeg(0xF7, 'x'), ...jpeg.subarray(2)]);
    const critique = new Uint8Array([...png.subarray(0, 33), ...Fab.blocPng('ABCD', 'x'), ...png.subarray(33)]);
    const ftyp = marques => new Uint8Array([0, 0, 0, 8 + 4 * marques.length, ...'ftyp'.split('').map(c => c.charCodeAt(0)),
      ...marques.flatMap(m => m.split('').map(c => c.charCodeAt(0)))]);
    return {
      tronque: essai(jpeg.subarray(0, sos + 30)),
      marqueur: essai(inconnu),
      critique: essai(critique),
      sansIend: essai(png.subarray(0, png.length - 30)),
      formats: [ftyp(['heic', '\0\0\0\0', 'mif1']), ftyp(['mif1', '\0\0\0\0', 'avif']), ftyp(['isom', '\0\0\0\0', 'mp41']),
        new TextEncoder().encode('GIF89a'), new TextEncoder().encode('bonjour')].map(MPDS.imgMeta.format),
      webp: MPDS.imgMeta.nettoyer(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 ')),
    };
  });
  expect(r.tronque).toBe('Image : Structure JPEG inattendue : image non modifiée.');
  expect(r.marqueur).toBe('Image : Structure JPEG inattendue : image non modifiée.');
  expect(r.critique).toBe('Image : Bloc PNG indispensable inconnu (ABCD) : image non modifiée.');
  expect(r.sansIend).toBe('Image : Structure PNG inattendue : image non modifiée.');
  expect(r.formats).toEqual(['heic', 'avif', null, 'gif', null]);
  expect(r.webp).toBeNull();   // pas de retrait sans perte : l'appelant réencode
});

test('dimensions de sortie : côté le plus long ou pourcentage, jamais agrandies', async ({ page }) => {
  await ouvrirApp(page);
  const r = await page.evaluate(() => {
    const d = MPDS.imgTraitement.dimensions;
    return [d(4000, 3000, { mode: 'cote', valeur: 1920 }), d(3000, 4000, { mode: 'cote', valeur: 1000 }), d(4000, 3000, { mode: 'pourcent', valeur: 50 }),
      d(4000, 3000, { mode: 'cote', valeur: 8000 }), d(4000, 3000, { mode: 'pourcent', valeur: 150 }), d(4000, 3000, { mode: 'origine' }), d(3, 1, { mode: 'pourcent', valeur: 1 })];
  });
  expect(r).toEqual([{ w: 1920, h: 1440 }, { w: 750, h: 1000 }, { w: 2000, h: 1500 }, { w: 4000, h: 3000 }, { w: 4000, h: 3000 }, { w: 4000, h: 3000 }, { w: 1, h: 1 }]);
});

test('interface, sans perte : photo en portrait (orientation 6) toujours droite, fichier téléchargé propre', async ({ page }) => {
  await ouvrirImages(page);
  const reseau = [];   // le traitement ne doit rien envoyer ni rien charger
  page.on('request', r => { if (/^https?:/.test(r.url())) reseau.push(r.url()); });
  await page.evaluate(async () => { const fichiers = await Promise.all([Fab.jpegAvecMeta("photo.jpg")]); for (const f of fichiers) await MPDS.envoyer(f, 'images'); });
  await expect(page.locator('.img-item')).toHaveCount(1);
  await expect(page.locator('.img-meta')).toContainText('20 × 40 px');   // dimensions affichées : orientation 6 appliquée
  await traiter(page);
  await expect(page.locator('.img-retires')).toContainText('Retiré : EXIF (dont la position GPS), XMP, MPF');
  await expect(page.locator('.img-resultat')).toContainText('20 × 40 px');
  await expect(page.locator('.img-avis')).toHaveText('Seule l\'orientation de la photo est gardée, pour qu\'elle reste droite.');
  const { nom, octets } = await telecharger(page, page.getByRole('button', { name: 'Télécharger « photo (sans métadonnées).jpg »' }));
  expect(nom).toBe('photo (sans métadonnées).jpg');
  for (const s of SECRETS_JPEG) expect(contient(octets, s), s).toBe(false);
  const attendu = await page.evaluate(async () => [...(await Fab.jpegAvecMeta('photo.jpg')).attendu].length);
  expect(octets.length).toBe(attendu);
  // Moitié gauche (rouge) de l'image stockée : en haut une fois la photo redressée
  const c = await couleurs(page, octets, [[10, 5], [10, 35]]);
  expect([c.w, c.h]).toEqual([20, 40]);
  expect(rouge(c.px[0]) && bleu(c.px[1])).toBe(true);
  expect(reseau).toEqual([]);
});

test('interface, réencodage : orientation appliquée, réduite, convertie en WebP, sans métadonnées', async ({ page }) => {
  await ouvrirImages(page);
  await page.evaluate(async () => { const fichiers = await Promise.all([Fab.jpegAvecMeta("grande.jpg", { w: 400, h: 200 })]); for (const f of fichiers) await MPDS.envoyer(f, 'images'); });
  await page.getByLabel('Redimensionner, compresser ou convertir').check();
  await page.getByLabel('Taille').selectOption('cote');
  await page.getByLabel('Pixels').fill('100');
  await page.getByLabel('Format').selectOption('webp');
  await traiter(page);
  await expect(page.locator('.img-resultat')).toContainText('50 × 100 px');   // 400 × 200 tournée d'un quart (orientation 6)
  await expect(page.locator('.img-avis')).toContainText('Converti en WebP.');
  await expect(page.locator('.img-resultat')).not.toHaveClass(/img-plus-lourd/);
  await expect(page.locator('.img-avis')).not.toContainText('plus lourd');
  const { nom, octets } = await telecharger(page, page.getByRole('button', { name: /^Télécharger « grande/ }));
  expect(nom).toBe('grande (optimisée).webp');
  expect(octets.subarray(8, 12).toString('latin1')).toBe('WEBP');
  for (const s of SECRETS_JPEG) expect(contient(octets, s), s).toBe(false);
  expect(contient(octets, 'Exif')).toBe(false);   // réencodé : aucun EXIF, pas même l'orientation
  // Orientation 6 : la moitié gauche (rouge) de la photo d'origine passe en haut
  const c = await couleurs(page, octets, [[25, 10], [25, 90]]);
  expect(rouge(c.px[0]) && bleu(c.px[1])).toBe(true);
});

test('photo JPEG convertie en PNG : averti au choix du format, résultat plus lourd signalé (pas en vert)', async ({ page }) => {
  await ouvrirImages(page);
  await page.evaluate(async () => MPDS.envoyer(await Fab.jpegAvecMeta('photo.jpg', { w: 300, h: 200, orientation: 1, bruit: true }), 'images'));
  await page.getByLabel('Redimensionner, compresser ou convertir').check();
  const aide = page.locator('#img-png-aide');
  await expect(aide).toBeHidden();
  await page.getByLabel('Format').selectOption('png');
  await expect(aide).toBeVisible();
  await expect(aide).toContainText('Pour une photo, choisissez JPEG ou WebP');
  await traiter(page);
  await expect(page.locator('.img-resultat')).toHaveClass(/img-plus-lourd/);
  await expect(page.locator('.img-resultat')).toContainText('(+');
  await expect(page.locator('.img-avis')).toHaveText(['Converti en PNG.',
    'Plus lourd que l\'original : le PNG convient aux captures d\'écran et aux logos ; pour une photo, choisissez JPEG ou WebP.']);
  const vert = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--ok').trim());
  expect(await page.locator('.img-resultat').evaluate(e => getComputedStyle(e).color)).not.toBe(await page.evaluate(v => { const s = document.createElement('span'); s.style.color = v; document.body.append(s); const c = getComputedStyle(s).color; s.remove(); return c; }, vert));
  await page.getByLabel('Format').selectOption('jpeg');
  await expect(aide).toBeHidden();
});

test('réencodage plus lourd que l\'original nettoyé : l\'original est gardé, sans ses métadonnées', async ({ page }) => {
  await ouvrirImages(page);
  // Photo animée : la vidéo cachée (200 Ko) rend le fichier brut plus lourd que le réencodage ; la comparaison
  // doit se faire avec l'original SANS ses métadonnées
  await page.evaluate(async () => { const fichiers = await Promise.all([Fab.jpegAvecMeta("droite.jpg", { w: 200, h: 100, orientation: 1, bruit: true, video: 200000 })]); for (const f of fichiers) await MPDS.envoyer(f, 'images'); });
  await page.getByLabel('Redimensionner, compresser ou convertir').check();
  await page.getByRole('slider', { name: 'Qualité' }).fill('100');
  await traiter(page);
  await expect(page.locator('.img-avis')).toContainText('l\'original est gardé, sans ses métadonnées');
  const { nom, octets } = await telecharger(page, page.getByRole('button', { name: /^Télécharger/ }));
  expect(nom).toBe('droite (sans métadonnées).jpg');
  for (const s of [...SECRETS_JPEG, 'Exif']) expect(contient(octets, s), s).toBe(false);   // orientation 1 : aucun EXIF
});

test('lot : .zip aux noms dédoublonnés ; réglages modifiés : résultats retirés ; champ masqué non bloquant', async ({ page }) => {
  await ouvrirImages(page);
  await page.evaluate(async () => { const fichiers = await Promise.all([Fab.jpegAvecMeta("a.jpg"), Fab.pngAvecMeta("a.png"), Fab.jpegAvecMeta("A.jpg")]); for (const f of fichiers) await MPDS.envoyer(f, 'images'); });
  await traiter(page);
  await expect(page.locator('.img-resultat')).toHaveCount(3);
  const { nom, octets } = await telecharger(page, page.getByRole('button', { name: 'Tout télécharger (.zip)' }));
  expect(nom).toBe('images traitées.zip');
  const noms = await page.evaluate(async o => Object.keys((await JSZip.loadAsync(new Uint8Array(o))).files), [...octets]);
  expect(noms).toEqual(['a (sans métadonnées).jpg', 'a (sans métadonnées).png', 'A (sans métadonnées) (2).jpg']);

  // Un réglage change : les résultats ne correspondent plus, ils disparaissent
  await page.getByLabel('Redimensionner, compresser ou convertir').check();
  await expect(page.locator('.img-resultat')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Tout télécharger (.zip)' })).toBeHidden();
  // Valeur vidée puis retour au retrait seul : le champ masqué ne bloque pas le traitement
  await page.getByLabel('Taille').selectOption('cote');
  await page.getByLabel('Pixels').fill('');
  await page.getByLabel('Retirer les métadonnées seulement').check();
  await expect(page.getByLabel('Pixels')).toBeHidden();
  await traiter(page);
  await expect(page.locator('.img-resultat')).toHaveCount(3);
  // Retirer une image, puis tout retirer
  await page.getByRole('button', { name: 'Retirer « A.jpg »', exact: true }).click();
  await expect(page.locator('.img-item')).toHaveCount(2);
  await page.getByRole('button', { name: 'Tout retirer' }).click();
  await expect(page.locator('.img-item')).toHaveCount(0);
  await expect(page.locator('#img-depot')).toBeVisible();
});

test('erreurs : HEIC tronqué, fichier qui n\'est pas une image, image abîmée ; les autres images sont traitées', async ({ page }) => {
  await ouvrirImages(page);
  await page.evaluate(async () => {
    const heic = new Uint8Array([0, 0, 0, 20, ...new TextEncoder().encode('ftypheic\0\0\0\0mif1')]);
    const jpeg = new Uint8Array(await (await Fab.jpegAvecMeta('x.jpg')).arrayBuffer());
    const fichiers = [new File([heic], 'iphone.HEIC'), Fab.texte('notes.txt', 'bonjour'), new File([jpeg.subarray(0, 400)], 'abimee.jpg'), await Fab.pngAvecMeta('bonne.png')];
    for (const f of fichiers) await MPDS.envoyer(f, 'images');
  });
  await traiter(page);
  await expect(page.locator('#img-etat')).toContainText('1 image traitée, 3 en échec');
  await expect(page.locator('.img-erreur')).toHaveText([
    'Photo HEIC illisible (fichier abîmé ou incomplet).',
    'Ce fichier n\'est pas une image reconnue (JPEG, PNG, WebP, GIF, BMP, AVIF, HEIC).',
    /^Image illisible par ce navigateur/,
  ]);
  await expect(page.locator('.img-resultat')).toHaveCount(1);
});

test('passerelle : « Lire le texte » envoie l\'image traitée au module Convertir', async ({ page }) => {
  await ouvrirImages(page);
  await page.evaluate(async () => { const fichiers = await Promise.all([Fab.pngAvecMeta("scan.png")]); for (const f of fichiers) await MPDS.envoyer(f, 'images'); });
  await traiter(page);
  await page.getByRole('button', { name: /^Lire le texte de « scan/ }).click();
  await expect(page).toHaveURL(/#\/convertir$/);
  await expect(page.locator('.journal-nom')).toHaveText(['scan (sans métadonnées).png']);
});

// ---- Créer un PDF ----
// Pages (taille, en points), images posées (dimensions en pixels) et couleur de deux points de chaque page, lues par PDF.js
const lirePdf = (page, octets, points) => page.evaluate(async ({ o, points }) => {
  const d = await (await MPDS.pdfjs.ouvrir(new Uint8Array(o).buffer)).promise, sortie = [];
  for (let i = 1; i <= d.numPages; i++) {
    const p = await d.getPage(i), v = p.getViewport({ scale: 0.5 });
    const ops = await p.getOperatorList(), images = [];
    ops.fnArray.forEach((fn, k) => { if (fn === pdfjsLib.OPS.paintImageXObject) images.push(ops.argsArray[k][0]); });
    const dims = await Promise.all(images.map(n => new Promise(r => p.objs.get(n, img => r([img.width, img.height])))));
    const c = Object.assign(document.createElement('canvas'), { width: v.width, height: v.height });
    await p.render({ canvasContext: c.getContext('2d'), viewport: v }).promise;
    const x = c.getContext('2d');
    sortie.push({ taille: [Math.round(v.width * 2), Math.round(v.height * 2)], images: dims,
      px: points.map(([u, w]) => [...x.getImageData(Math.round(u * v.width), Math.round(w * v.height), 1, 1).data]) });
  }
  return sortie;
}, { o: [...octets], points });

test('Créer un PDF : une page A4 par image dans l\'ordre, portrait ou paysage, photo droite, aucune métadonnée, illisible nommée', async ({ page }) => {
  await ouvrirImages(page);
  await page.evaluate(async () => {
    for (const f of [await Fab.jpegAvecMeta('portrait.jpg', { orientation: 6 }), new File(['pas une image'], 'abime.jpg'), await Fab.pngAvecMeta('capture.png')]) {
      await MPDS.envoyer(f, 'images');
    }
  });
  await page.getByRole('button', { name: 'Créer un PDF' }).click();
  await expect(page).toHaveURL(/#\/pdf$/);
  await expect(page.locator('#pdf-nom')).toHaveText('images.pdf');
  await expect(page.locator('#pdf-nb')).toHaveText('2 pages');
  await expect(page.locator('#pdf-etat')).toContainText('« abime.jpg » non ajoutée : Image illisible');
  await expect(page.locator('#pdf-modif')).toContainText('non enregistrées');   // créé en mémoire : à enregistrer
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Enregistrer le PDF', exact: true }).click()]);
  const octets = fs.readFileSync(await dl.path());
  for (const s of [...SECRETS_JPEG, ...SECRETS_PNG, 'Exif', 'icc-garde']) expect(contient(octets, s), s).toBe(false);
  expect(octets.toString('latin1').match(/\/DCTDecode/g)).toHaveLength(1);   // la photo en JPEG, la capture en PNG (sans perte)
  const [p1, p2] = await lirePdf(page, octets, [[0.5, 0.3], [0.5, 0.7]]);
  expect(p1.taille).toEqual([595, 842]);       // photo 40 × 20 tournée (orientation 6) : 20 × 40, page en portrait
  expect(p1.images).toEqual([[20, 40]]);       // petite image : jamais agrandie en pixels
  expect(rouge(p1.px[0]) && bleu(p1.px[1])).toBe(true);   // gauche rouge → haut après rotation : droite
  expect(p2.taille).toEqual([842, 595]);       // capture 40 × 20 : paysage
  expect(p2.images).toEqual([[40, 20]]);
});

test('Créer un PDF : une grande photo est réduite à 300 ppp ; une seule image donne son nom ; aucune lisible : rien envoyé', async ({ page }) => {
  await ouvrirImages(page);
  await page.evaluate(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 4000, height: 3000 }), x = c.getContext('2d');
    x.fillStyle = '#e00000'; x.fillRect(0, 0, 2000, 3000); x.fillStyle = '#0000e0'; x.fillRect(2000, 0, 2000, 3000);
    await MPDS.envoyer(new File([await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9))], 'grande.jpg', { type: 'image/jpeg' }), 'images');
  });
  await page.getByRole('button', { name: 'Créer un PDF' }).click();
  await expect(page.locator('#pdf-nom')).toHaveText('grande.pdf');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Enregistrer le PDF', exact: true }).click()]);
  const [p] = await lirePdf(page, fs.readFileSync(await dl.path()), [[0.25, 0.5], [0.75, 0.5]]);
  expect(p.taille).toEqual([842, 595]);
  expect(p.images).toEqual([[2992, 2244]]);    // 4:3 limitée par la hauteur utile (190 mm) : 2244 px à 300 ppp
  expect(rouge(p.px[0]) && bleu(p.px[1])).toBe(true);

  await page.locator('.rail-lien[data-module="images"]').click();
  await page.getByRole('button', { name: 'Tout retirer' }).click();
  await page.evaluate(() => MPDS.envoyer(new File(['rien'], 'x.png'), 'images'));
  await page.getByRole('button', { name: 'Créer un PDF' }).click();
  await expect(page.locator('#img-etat')).toContainText('Aucune image lisible : PDF non créé. « x.png » non ajoutée');
  await expect(page).toHaveURL(/#\/images$/);
});

// ---- HEIC (iPhone) ----
// Photos synthétiques de tests/fichiers (generer-heic.py) : moitié gauche rouge, moitié droite bleue, 80 × 40
const HEIC = ['portrait.heic', 'paysage.heic', 'dix-bits.heic', 'grain.heic'].map(n => ({ n, o: [...require('fs').readFileSync(require('path').join(__dirname, 'fichiers', n))] }));
const envoyerHeic = (page, noms) => page.evaluate(async fichiers => {
  for (const { n, o } of fichiers) await MPDS.envoyer(new File([new Uint8Array(o)], n), 'images');
}, HEIC.filter(h => noms.includes(h.n)));

test('HEIC : lu par libheif, photo droite (rotation du fichier), sortie JPEG sans aucune métadonnée, 10 bits compris', async ({ page }) => {
  await ouvrirImages(page);
  await envoyerHeic(page, ['portrait.heic', 'paysage.heic', 'dix-bits.heic']);
  await expect(page.locator('.img-meta').first()).toContainText('HEIC : aperçu indisponible, lu au traitement');   // Chromium : pas de décodeur HEIC
  await traiter(page);
  await expect(page.locator('#img-etat')).toContainText('3 images traitées');
  await expect(page.locator('.img-resultat')).toHaveText([/40 × 80 px/, /80 × 40 px/, /80 × 40 px/]);
  await expect(page.locator('.img-resultat').first()).toContainText('40 × 80 px');   // rotation enregistrée dans le fichier appliquée une fois
  await expect(page.locator('.img-avis').first()).toHaveText('HEIC : retrait sans perte impossible, photo réencodée en JPEG (qualité 92), sans aucune métadonnée.');
  const portrait = await telecharger(page, page.getByRole('button', { name: 'Télécharger « portrait (sans métadonnées).jpg »' }));
  expect(portrait.octets.subarray(0, 3)).toEqual(Buffer.from([0xFF, 0xD8, 0xFF]));
  for (const s of ['Ville-Secrete', 'Exif', 'GPS']) expect(contient(portrait.octets, s), s).toBe(false);
  const c = await couleurs(page, portrait.octets, [[20, 10], [20, 70]]);
  expect([c.w, c.h]).toEqual([40, 80]);
  expect(rouge(c.px[0]) && bleu(c.px[1])).toBe(true);           // gauche rouge → haut : tournée de 90° dans le bon sens
  const dix = await telecharger(page, page.getByRole('button', { name: 'Télécharger « dix-bits (sans métadonnées).jpg »' }));
  const d = await couleurs(page, dix.octets, [[10, 20], [70, 20]]);
  expect(rouge(d.px[0]) && bleu(d.px[1])).toBe(true);

  // réencoder, format « identique à l'original » : le navigateur n'écrit pas le HEIC → JPEG, annoncé
  await page.getByLabel(/Redimensionner, compresser ou convertir/).check();
  await traiter(page);
  await expect(page.locator('.img-resultat').first()).toContainText('40 × 80 px');
  await expect(page.locator('.img-item').first().locator('.img-avis')).toContainText(['Converti en JPEG.']);
  await expect(page.getByRole('button', { name: 'Télécharger « portrait (optimisée).jpg »' })).toBeVisible();

  // Créer un PDF : la photo HEIC donne une page en portrait, droite
  await page.getByRole('button', { name: 'Créer un PDF' }).click();
  await expect(page.locator('#pdf-nb')).toHaveText('3 pages');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Enregistrer le PDF', exact: true }).click()]);
  const pdf = fs.readFileSync(await dl.path());
  for (const s of ['Ville-Secrete', 'Exif']) expect(contient(pdf, s), s).toBe(false);
  const [p1, p2] = await lirePdf(page, pdf, [[0.5, 0.3], [0.5, 0.7]]);
  expect([p1.taille, p1.images]).toEqual([[595, 842], [[40, 80]]]);
  expect(rouge(p1.px[0]) && bleu(p1.px[1])).toBe(true);
  expect(p2.taille).toEqual([842, 595]);
});

test('HEIC : composant inaccessible, message clair, nouvel essai possible une fois la connexion revenue', async ({ page }) => {
  await ouvrirImages(page);
  await page.route('**/libheif-bundle.js', r => r.abort());
  await envoyerHeic(page, ['paysage.heic']);
  await traiter(page);
  await expect(page.locator('.img-erreur')).toContainText('Le composant de lecture HEIC est inaccessible ou altéré');
  await page.unroute('**/libheif-bundle.js');
  await traiter(page);
  await expect(page.locator('.img-resultat')).toContainText('80 × 40 px');
});

test('HEIC plus lourd une fois en JPEG : signalé et expliqué (c\'est normal), même en retrait des métadonnées', async ({ page }) => {
  await ouvrirImages(page);
  await envoyerHeic(page, ['grain.heic']);
  await traiter(page);
  await expect(page.locator('.img-resultat')).toHaveClass(/img-plus-lourd/);
  await expect(page.locator('.img-avis')).toHaveText([/^HEIC : retrait sans perte impossible/, /^Plus lourd que l'original : c'est normal, le HEIC compresse bien mieux que le JPEG/]);
  await page.getByLabel(/Redimensionner, compresser ou convertir/).check();
  await traiter(page);
  await expect(page.locator('.img-avis')).toHaveText(['Converti en JPEG.', /^Plus lourd que l'original : c'est normal/]);
});

test('vignette : un SVG n\'a pas de blob de même origine (aucune exécution dans l\'origine de MPDS), un PNG garde sa vignette', async ({ page, context }) => {
  await ouvrirImages(page);
  await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = c.height = 4;
    const png = await new Promise(ok => c.toBlob(ok, 'image/png'));
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>caches.open("img-pirate")</script></svg>';
    MPDS.envoyer(new File([svg], 'a.svg', { type: 'image/svg+xml' }), 'images');
    MPDS.envoyer(new File([png], 'b.png', { type: 'image/png' }), 'images');
  });
  await expect(page.locator('.img-item')).toHaveCount(2);
  const srcs = await page.locator('.img-item').evaluateAll(l => l.map(li => li.querySelector('img').getAttribute('src')));
  const [svg, png] = srcs;
  expect(png).toMatch(/^blob:/);
  expect(svg === null || !svg.startsWith('blob:')).toBe(true);
  if (svg) {
    const p2 = await context.newPage();
    await p2.goto(svg).catch(() => {});
    await p2.waitForTimeout(800);
  }
  expect(await page.evaluate(() => caches.has('img-pirate'))).toBe(false);
});

test('vignette : un vrai PNG sans type MIME garde sa vignette, un SVG sans type n\'obtient jamais de blob', async ({ page }) => {
  await ouvrirImages(page);
  await page.evaluate(async () => {
    window.__types = [];
    const orig = URL.createObjectURL.bind(URL);
    URL.createObjectURL = b => { window.__types.push(b.type); return orig(b); };
    const c = document.createElement('canvas'); c.width = c.height = 4;
    const png = await new Promise(ok => c.toBlob(ok, 'image/png'));
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>caches.open("img-pirate2")</script></svg>';
    MPDS.envoyer(new File([svg], 'a.svg', { type: '' }), 'images');
    MPDS.envoyer(new File([png], 'b.png', { type: '' }), 'images');
  });
  await expect(page.locator('.img-item')).toHaveCount(2);
  const src = i => page.locator('.img-item').nth(i).locator('img').getAttribute('src');
  await expect.poll(() => src(1)).toMatch(/^blob:/);
  expect(await src(0)).toBeNull();
  expect(await page.evaluate(() => window.__types)).toEqual(['image/png']);   // type canonique détecté, jamais celui d'origine
});

test('vignette : lecture des octets refusée (fichier devenu illisible) : aucune erreur de page, pas de vignette', async ({ page }) => {
  const erreurs = [];
  page.on('pageerror', e => erreurs.push(e.message));
  await ouvrirImages(page);
  await page.evaluate(() => {
    const f = new File(['x'], 'c.png', { type: '' });
    f.slice = () => ({ arrayBuffer: () => Promise.reject(new DOMException('illisible', 'NotReadableError')) });
    MPDS.envoyer(f, 'images');
  });
  await expect(page.locator('.img-item')).toHaveCount(1);
  await page.waitForTimeout(500);
  expect(await page.locator('.img-item img').getAttribute('src')).toBeNull();
  expect(erreurs).toEqual([]);
});
