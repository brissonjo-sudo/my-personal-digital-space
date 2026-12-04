// Module Images : retrait des métadonnées sans perte (liste blanche JPEG / PNG), redimensionnement,
// compression, conversion, lot en .zip, erreurs, passerelle vers Convertir.
'use strict';

const fs = require('fs');
const { test, expect, ouvrirApp, sansIcc, validerIcc } = require('./aide');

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
    const n = await MPDS.imgMeta.nettoyer(new Uint8Array(await f.arrayBuffer()));
    return { sortie: [...n.octets], attendu: [...f.attendu], retires: n.retires, orientation: n.orientation, gps: n.gps };
  });
  const sortie = Buffer.from(r.sortie);
  for (const s of SECRETS_JPEG) expect(contient(sortie, s), s).toBe(false);
  expect(contient(sortie, 'icc-garde')).toBe(true);
  expect(sansIcc(r.sortie)).toEqual(sansIcc(r.attendu));   // octet pour octet : segments retirés, EXIF réduit à l'orientation (profils ICC de plus de 132 octets comparés à part)
  expect(r.retires).toEqual(['EXIF', 'XMP', 'MPF (images multiples)', 'JUMBF / C2PA (provenance)', 'IPTC', 'commentaire',
    'données cachées après la fin de l\'image (vidéo, profondeur, autres images)']);   // le profil sRGB du navigateur perd sa date sans signalement
  expect([r.orientation, r.gps]).toEqual([6, true]);
});

test('PNG : blocs critiques et de couleur gardés, texte, EXIF, date, bloc privé et suite après IEND retirés', async ({ page }) => {
  await ouvrirApp(page);
  const r = await page.evaluate(async () => {
    const f = await Fab.pngAvecMeta('p.png');
    const n = await MPDS.imgMeta.nettoyer(new Uint8Array(await f.arrayBuffer()));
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
    const essai = async o => { try { await MPDS.imgMeta.nettoyer(o); return 'accepté'; } catch (e) { return e.name + ' : ' + e.message; } };
    const jpeg = new Uint8Array(await (await Fab.jpegAvecMeta('p.jpg')).arrayBuffer());
    const png = new Uint8Array(await (await Fab.pngAvecMeta('p.png')).arrayBuffer());
    const sos = jpeg.findIndex((x, i) => x === 0xFF && jpeg[i + 1] === 0xDA);
    const inconnu = new Uint8Array([...jpeg.subarray(0, 2), ...Fab.segmentJpeg(0xF7, 'x'), ...jpeg.subarray(2)]);
    const critique = new Uint8Array([...png.subarray(0, 33), ...Fab.blocPng('ABCD', 'x'), ...png.subarray(33)]);
    const ftyp = marques => new Uint8Array([0, 0, 0, 8 + 4 * marques.length, ...'ftyp'.split('').map(c => c.charCodeAt(0)),
      ...marques.flatMap(m => m.split('').map(c => c.charCodeAt(0)))]);
    return {
      tronque: await essai(jpeg.subarray(0, sos + 30)),
      marqueur: await essai(inconnu),
      critique: await essai(critique),
      sansIend: await essai(png.subarray(0, png.length - 30)),
      formats: [ftyp(['heic', '\0\0\0\0', 'mif1']), ftyp(['mif1', '\0\0\0\0', 'avif']), ftyp(['isom', '\0\0\0\0', 'mp41']),
        new TextEncoder().encode('GIF89a'), new TextEncoder().encode('bonjour')].map(MPDS.imgMeta.format),
      webp: await MPDS.imgMeta.nettoyer(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 ')),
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

// ---- Profil ICC : ne garder que les données de couleur (tout le reste du profil effacé) ----
const zlib = require('zlib');
const MARQUES_ICC = ['Apple Inc.', 'iPhone 15 Pro de Jo', 'APPLiP15', 'id-secret-123456', 'Profil iPhone de Jo', 'desc-secret', 'cprt-secret',
  'prive-icc-secret', 'fin-icc-secret', 'JPEG-ICC-DMDD-SECRET', 'SERIAL-0042', 'Bureau de Jo', 'xyz-extra-12', 'curv-extra-sec', 'para-extra-sec', 'rsv!'];
const DATE_ICC = Buffer.from([0x07, 0xEA, 0, 11, 0, 30]);   // 2026-11-30
const MESSAGE_ICC = 'profil couleur (appareil, date)';
const COLORI_TEST = ['wtpt', 'rXYZ', 'gXYZ', 'bXYZ', 'rTRC', 'gTRC', 'bTRC'];
// Profil matrice / courbes valide (gamma 1,0) dont le rouge et le vert sont permutés : le navigateur l'applique (le rouge devient vert),
// ce qui rend la comparaison avant / après significative. mode :
//  'marques' : fabricant, modèle, date, créateur, identifiant, dmnd, dmdd, desc et cprt personnalisés, balise privée, texte en fin de profil ;
//  'usuel'   : date et textes usuels (desc « sRGB », cprt « Google Inc. 2016 »), rien qui identifie ; 'vierge' : aucun champ non nul ;
//  'iec' : profil sRGB de HP / IEC (en-tête « IEC sRGB », créateur « HP », dmnd, dmdd, desc, cprt, vued usuels) ; 'p3' : desc du canvas P3 de Chrome.
//  'marques' ajoute aussi mmod (fabricant, modèle, série de l'écran), vued, des octets réservés non nuls et du texte derrière XYZ et curv.
function profilICC(mode = 'marques') {
  const xyz = (x, y, z) => { const b = Buffer.alloc(20); b.write('XYZ ', 0); [x, y, z].forEach((v, i) => b.writeInt32BE(Math.round(v * 65536), 8 + 4 * i)); return b; };
  const courbe = (extra = '') => { const b = Buffer.alloc(14); b.write('curv', 0); b.writeUInt32BE(1, 8); b.writeUInt16BE(0x0100, 12); return Buffer.concat([b, Buffer.from(extra)]); };   // gamma 1,0
  const para = extra => { const b = Buffer.alloc(16); b.write('para', 0); b.writeInt32BE(65536, 12); return Buffer.concat([b, Buffer.from(extra)]); };   // fonction de type 0, gamma 1,0
  const plus = (b, extra) => Buffer.concat([b, Buffer.from(extra)]);
  const marq = mode === 'marques';
  // desc v2 complète (compte ASCII, Unicode et ScriptCode à zéro, 67 octets Macintosh) ; mluc (v4) à un enregistrement ; text
  const desc = s => { const b = Buffer.alloc(12 + s.length + 1 + 4 + 4 + 3 + 67); b.write('desc', 0); b.writeUInt32BE(s.length + 1, 8); b.write(s, 12); return b; };
  const mluc = s => { const u = Buffer.from(s, 'utf16le').swap16(), b = Buffer.alloc(28 + u.length); b.write('mluc', 0); b.writeUInt32BE(1, 8); b.writeUInt32BE(12, 12);
    b.write('enUS', 16); b.writeUInt32BE(u.length, 20); b.writeUInt32BE(28, 24); u.copy(b, 28); return b; };
  const texte = s => { const b = Buffer.alloc(8 + s.length + 1); b.write('text', 0); b.write(s, 8); return b; };
  const wtpt = xyz(0.9642, 1, 0.8249); if (marq) wtpt.write('rsv!', 4);   // octets réservés non nuls
  const balises = [['wtpt', wtpt], ['rXYZ', marq ? plus(xyz(0.3851, 0.7169, 0.0971), 'xyz-extra-12') : xyz(0.3851, 0.7169, 0.0971)],
    ['gXYZ', xyz(0.4360, 0.2225, 0.0139)], ['bXYZ', xyz(0.1431, 0.0606, 0.7141)], ['rTRC', courbe()], ['gTRC', marq ? para('para-extra-sec') : courbe()],
    ['bTRC', courbe(marq ? 'curv-extra-sec' : '')]];
  if (mode === 'marques') balises.push(['dmnd', desc('Apple Inc.')], ['dmdd', desc('iPhone 15 Pro de Jo')], ['desc', desc('desc-secret')],
    ['cprt', mluc('cprt-secret')], ['prVt', texte('prive-icc-secret')], ['mmod', Buffer.concat([Buffer.from('mmod\0\0\0\0APPL'), Buffer.from('SERIAL-0042')])],
    ['vued', desc('Bureau de Jo')]);
  if (mode === 'iec') balises.push(['dmnd', desc('IEC http://www.iec.ch')], ['dmdd', desc('IEC 61966-2.1 Default RGB colour space - sRGB')],
    ['desc', desc('sRGB IEC61966-2.1')], ['cprt', texte('Copyright (c) 1998 Hewlett-Packard Company')], ['vued', desc('Reference Viewing Condition in IEC61966-2.1')]);
  if (mode === 'p3') balises.push(['desc', mluc('Display P3 Gamut with sRGB Transfer')], ['cprt', mluc('Google Inc. 2016')]);
  if (mode === 'usuel') balises.push(['desc', mluc('sRGB')], ['cprt', mluc('Google Inc. 2016')]);
  if (mode === 'vierge') balises.push(['desc', desc('ICC')], ['cprt', texte('ICC')]);   // exactement ce que produit le nettoyage
  const table = Buffer.alloc(4 + 12 * balises.length); table.writeUInt32BE(balises.length, 0);
  let off = 128 + table.length;
  const corps = balises.map(([sig, d], i) => {
    const p = Buffer.concat([d, Buffer.alloc((4 - d.length % 4) % 4)]);
    table.write(sig, 4 + 12 * i); table.writeUInt32BE(off, 8 + 12 * i); table.writeUInt32BE(d.length, 12 + 12 * i); off += p.length; return p;
  });
  const ent = Buffer.alloc(128); ent.writeUInt32BE(0x04200000, 8); ent.write('mntrRGB XYZ ', 12); ent.write('acsp', 36);
  [0.9642, 1, 0.8249].forEach((v, i) => ent.writeInt32BE(Math.round(v * 65536), 68 + 4 * i));
  if (mode === 'marques') {
    ent.write('appl', 4); [2026, 11, 30, 9, 41, 0].forEach((v, i) => ent.writeUInt16BE(v, 24 + 2 * i));
    ent.write('APPL', 40); ent.write('APPLiP15', 48); ent.write('APPL', 80); ent.write('id-secret-123456', 84);
  }
  if (mode === 'usuel' || mode === 'p3') ent.writeUInt16BE(2016, 24);
  if (mode === 'iec') { ent.writeUInt16BE(1998, 24); ent.write('IEC sRGB', 48); ent.write('HP  ', 80); }
  const icc = Buffer.concat([ent, table, ...corps, ...(mode === 'marques' ? [Buffer.from('fin-icc-secret')] : [])]); icc.writeUInt32BE(icc.length, 0);
  return icc;
}
// Marqueurs cherchés en latin-1 et en UTF-16 gros-boutiste (textes mluc)
const sansMarques = o => MARQUES_ICC.every(m => !contient(Buffer.from(o), m) && !Buffer.from(o).includes(Buffer.from(m, 'utf16le').swap16()))
  && !Buffer.from(o).includes(DATE_ICC);
// Ce qui doit rester d'un profil nettoyé : les données colorimétriques identiques, le même poids, la même table
function verifierProfil(nettoye, original) {
  expect(validerIcc(nettoye), 'profil nettoyé conforme').toEqual([]);
  expect(nettoye.length).toBe(original.length);
  expect(nettoye.subarray(0, 24)).toEqual(original.subarray(0, 24));
  const n = original.readUInt32BE(128);
  const balises = b => Object.fromEntries(Array.from({ length: b.readUInt32BE(128) }, (_, k) => { const e = 132 + 12 * k; return [b.toString('latin1', e, e + 4), [b.readUInt32BE(e + 4), b.readUInt32BE(e + 8)]]; }));
  const [t0, t1] = [balises(original), balises(nettoye)];
  for (const sig of ['mmod', 'prVt']) expect(t1[sig], sig + ' retirée de la table').toBeUndefined();
  for (const sig of Object.keys(t1)) expect(t1[sig], sig + ' : décalage et taille inchangés').toEqual(t0[sig]);
  let vues = 0;
  for (let k = 0; k < n; k++) {
    const e = 132 + 12 * k, sig = original.toString('latin1', e, e + 4), o = original.readUInt32BE(e + 4), s = original.readUInt32BE(e + 8);
    if (COLORI_TEST.includes(sig)) {
      const utile = { rXYZ: 20, bTRC: 14, }[sig] || (original.toString('latin1', o, o + 4) === 'para' ? 16 : s);   // texte derrière XYZ et curv : hors zone utile, effacé
      expect(nettoye.subarray(o, o + 4), sig).toEqual(original.subarray(o, o + 4));
      expect(nettoye.subarray(o + 4, o + 8), sig + ' : octets réservés').toEqual(Buffer.alloc(4));
      expect(nettoye.subarray(o + 8, o + utile), sig).toEqual(original.subarray(o + 8, o + utile));
      expect(nettoye.subarray(o + utile, o + s), sig + ' : au-delà de la zone utile').toEqual(Buffer.alloc(s - utile));
      vues++;
    }
  }
  expect(vues).toBe(COLORI_TEST.length);
}
// Dans la page : décode les octets (profil appliqué par le navigateur) et renvoie la taille et la couleur du pixel (0, 0)
const decoder = (page, octets, type) => page.evaluate(async ({ o, type }) => {
  const b = await createImageBitmap(new Blob([new Uint8Array(o)], { type }));
  const c = Object.assign(document.createElement('canvas'), { width: b.width, height: b.height }), x = c.getContext('2d');
  x.drawImage(b, 0, 0);
  return { w: b.width, h: b.height, px: [...x.getImageData(0, 0, 1, 1).data] };
}, { o: [...octets], type });
const proche = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 2);
const MESSAGE_REFUS = 'Profil de couleur impossible à nettoyer sans changer les couleurs : utilisez Redimensionner/Convertir, qui convertit en sRGB.';
// Message de l'erreur levée par nettoyer (null si l'image est acceptée)
const refus = (page, octets, format) => page.evaluate(async ({ o, format }) => {
  try { await MPDS.imgMeta.nettoyer(new Uint8Array(o), format); return null; } catch (e) { return e.name === 'Image' ? e.message : 'autre erreur : ' + e.message; }
}, { o: [...octets], format });
const nettoyerOctets = (page, octets, format) => page.evaluate(async ({ o, format }) => {
  const r = await MPDS.imgMeta.nettoyer(new Uint8Array(o), format); return { octets: [...r.octets], retires: r.retires };
}, { o: [...octets], format });

// JPEG : un canvas rouge, encodé par le navigateur, auquel on ajoute le profil en `morceaux` segments APP2 (coupés à `coupe`)
// coupe : un point de coupe ou une liste ; ordre : numéros des segments dans l'ordre où on les écrit (défaut 1..n, un numéro omis = segment manquant)
const jpegAvecIcc = (page, icc, morceaux, coupe, ordre) => page.evaluate(async ({ icc, morceaux, coupe, ordre }) => {
  const c = Object.assign(document.createElement('canvas'), { width: 8, height: 8 }), x = c.getContext('2d');
  x.fillStyle = '#f00'; x.fillRect(0, 0, 8, 8);
  let base = new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/jpeg', 0.95))).arrayBuffer());
  for (let i = 2; base[i] === 0xFF && base[i + 1] !== 0xDA;) {   // le navigateur y met déjà son propre profil sRGB : retiré, pour ne comparer que le nôtre
    const n = 2 + ((base[i + 2] << 8) | base[i + 3]);
    if (base[i + 1] === 0xE2) base = Uint8Array.from([...base.subarray(0, i), ...base.subarray(i + n)]); else i += n;
  }
  const apres = 4 + ((base[4] << 8) | base[5]);   // juste après JFIF (APP0)
  const coupes = morceaux === 1 ? [] : [].concat(coupe), parts = [], bornes = [0, ...coupes, icc.length];
  for (let i = 0; i + 1 < bornes.length; i++) parts.push(icc.slice(bornes[i], bornes[i + 1]));
  const segs = (ordre || parts.map((_, i) => i + 1)).flatMap(num => {
    const d = parts[num - 1], n = d.length + 16;
    return [0xFF, 0xE2, n >> 8, n & 255, ...'ICC_PROFILE'.split('').map(c => c.charCodeAt(0)), 0, num, parts.length, ...d];
  });
  return { avec: [...base.subarray(0, apres), ...segs, ...base.subarray(apres)], sans: [...base] };
}, { icc: [...icc], morceaux, coupe, ordre });

for (const [titre, morceaux, coupe] of [['un segment', 1], ['deux segments (en-tête, puis balises)', 2, 150]]) {
  test(`JPEG : profil ICC en ${titre}, tout sauf les données de couleur effacé, image et couleurs intactes`, async ({ page }) => {
    await ouvrirApp(page);
    const icc = profilICC(), { avec, sans } = await jpegAvecIcc(page, icc, morceaux, coupe);
    expect(sansMarques(avec)).toBe(false);                   // le témoin : les marqueurs sont bien dans l'entrée
    const n = await nettoyerOctets(page, avec);
    expect(sansMarques(n.octets)).toBe(true);
    expect(n.retires).toContain(MESSAGE_ICC);
    const i = n.octets.findIndex((v, k) => v === 0xFF && n.octets[k + 1] === 0xE2), nb = n.octets.length;
    verifierProfil(Buffer.from(n.octets.slice(i + 18, i + 18 + (morceaux === 1 ? icc.length : coupe)).concat(
      morceaux === 1 ? [] : n.octets.slice(i + 18 + coupe + 18, i + 18 + coupe + 18 + icc.length - coupe))), icc);
    const [a, b, s] = [await decoder(page, avec, 'image/jpeg'), await decoder(page, n.octets, 'image/jpeg'), await decoder(page, sans, 'image/jpeg')];
    expect([b.w, b.h]).toEqual([a.w, a.h]);
    expect(proche(a.px, s.px), 'le profil de test doit changer la couleur').toBe(false);
    expect(proche(b.px, a.px), 'couleur après nettoyage = couleur avec le profil d\'origine').toBe(true);
    expect(nb).toBe(avec.length);                            // profil effacé en place : mêmes tailles, rien de recollé
  });
}

test('JPEG : profil ICC vierge ou aux champs usuels (date, « sRGB », « Google Inc. 2016 ») : rien à signaler, couleurs intactes', async ({ page }) => {
  await ouvrirApp(page);
  const { avec: vierge } = await jpegAvecIcc(page, profilICC('vierge'), 1);
  const n = await nettoyerOctets(page, vierge);
  expect(n.octets).toEqual(vierge);
  expect(n.retires).not.toContain(MESSAGE_ICC);
  const { avec } = await jpegAvecIcc(page, profilICC('usuel'), 1);
  const u = await nettoyerOctets(page, avec);
  expect(u.octets).not.toEqual(avec);                        // la date et les textes sont bien effacés...
  expect(u.retires).toEqual([]);                             // ...sans rien signaler
  const i = u.octets.findIndex((v, k) => v === 0xFF && u.octets[k + 1] === 0xE2);
  expect(validerIcc(Buffer.from(u.octets.slice(i + 18, i + 18 + profilICC('usuel').length)))).toEqual([]);
  expect(proche((await decoder(page, u.octets, 'image/jpeg')).px, (await decoder(page, avec, 'image/jpeg')).px)).toBe(true);
});

test('JPEG : profil ICC en plusieurs segments mal numérotés : profil retiré, jamais gardé tel quel', async ({ page }) => {
  await ouvrirApp(page);
  const { avec } = await jpegAvecIcc(page, profilICC(), 2, 150);
  const i = avec.findIndex((v, k) => v === 0xFF && avec[k + 1] === 0xE2);
  avec[i + 4 + 12] = 2;                                      // le premier segment se dit « numéro 2 sur 2 » : séquence incohérente
  const n = await nettoyerOctets(page, avec);
  expect(sansMarques(n.octets)).toBe(true);
  expect(contient(Buffer.from(n.octets), 'ICC_PROFILE')).toBe(false);
  expect(n.retires).toContain(MESSAGE_ICC);
  // Le navigateur ignore une suite incohérente : mêmes couleurs avec et sans elle, donc la retirer ne change rien
  const [a, s] = [await decoder(page, avec, 'image/jpeg'), await decoder(page, (await jpegAvecIcc(page, profilICC(), 1)).sans, 'image/jpeg')];
  expect(proche(a.px, s.px)).toBe(true);
});

// PNG : 2 × 1 pixels (rouge, rouge), IDAT et iCCP faits avec zlib côté Node
const crc = b => { const c = Buffer.alloc(4); c.writeUInt32BE(zlib.crc32(b)); return c; };
const blocPng = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t, 'latin1'), d]); return Buffer.concat([l, td, crc(td)]); };
const contenuIccp = (profil, nom = 'Profil iPhone de Jo') => Buffer.concat([Buffer.from(nom + '\0\0', 'latin1'), zlib.deflateSync(profil)]);
function pngIcc(...iccBlocs) {   // iccBlocs : contenus de blocs iCCP
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(2, 0); ihdr.writeUInt32BE(1, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), blocPng('IHDR', ihdr), ...iccBlocs.map(b => blocPng('iCCP', b)),
    blocPng('IDAT', zlib.deflateSync(Buffer.from([0, 255, 0, 0, 255, 0, 0]))), blocPng('IEND', Buffer.alloc(0))]);
}
const iccpDe = (png) => {   // → { mot, profil } du premier bloc iCCP, avec contrôle du CRC
  const i = png.indexOf('iCCP'), n = png.readUInt32BE(i - 4), corps = png.subarray(i + 4, i + 4 + n), z = corps.indexOf(0);
  expect(png.readUInt32BE(i + 4 + n), 'CRC du bloc iCCP').toBe(zlib.crc32(png.subarray(i, i + 4 + n)));
  expect(corps[z + 1], 'méthode de compression').toBe(0);
  return { mot: corps.subarray(0, z).toString('latin1'), profil: zlib.inflateSync(corps.subarray(z + 2)) };
};
const compte = (png, mot) => { let n = 0; for (let i = png.indexOf(mot); i >= 0; i = png.indexOf(mot, i + 1)) n++; return n; };
const nettoyerPng = (page, png) => nettoyerOctets(page, png, 'png');

test('PNG : profil iCCP renommé et recompressé, tout sauf les données de couleur effacé, image et couleurs intactes', async ({ page }) => {
  await ouvrirApp(page);
  const icc = profilICC(), png = pngIcc(contenuIccp(icc));
  expect(sansMarques(icc), 'témoin : marqueurs présents dans l\'entrée').toBe(false);
  const n = await nettoyerPng(page, png), sortie = Buffer.from(n.octets), { mot, profil: p } = iccpDe(sortie);
  expect(sansMarques(sortie)).toBe(true);
  expect(sansMarques(p)).toBe(true);
  expect(mot).toBe('ICC');
  verifierProfil(p, icc);
  expect(n.retires).toContain(MESSAGE_ICC);
  const [a, b, s] = [await decoder(page, png, 'image/png'), await decoder(page, n.octets, 'image/png'), await decoder(page, pngIcc(), 'image/png')];
  expect([b.w, b.h]).toEqual([2, 1]);
  expect(proche(a.px, s.px), 'le profil de test doit changer la couleur').toBe(false);
  expect(proche(b.px, a.px), 'couleur après nettoyage = couleur avec le profil d\'origine').toBe(true);
});

test('PNG : profil usuel (nom « sRGB », date, textes usuels) : nettoyé sans rien signaler', async ({ page }) => {
  await ouvrirApp(page);
  const n = await nettoyerPng(page, pngIcc(contenuIccp(profilICC('usuel'), 'sRGB')));
  expect(n.retires).toEqual([]);
  expect(iccpDe(Buffer.from(n.octets)).mot).toBe('ICC');
});

test('PNG : profil iCCP illisible (zlib invalide, somme fausse, tronqué) : retiré, jamais réparé ni gardé', async ({ page }) => {
  await ouvrirApp(page);
  const bon = zlib.deflateSync(profilICC());
  const adlerFaux = Buffer.from(bon); adlerFaux[adlerFaux.length - 1] ^= 0xFF;
  for (const corps of [Buffer.from('pas du zlib, iPhone 15 Pro de Jo'), adlerFaux, bon.subarray(0, bon.length - 20)]) {
    const png = pngIcc(Buffer.concat([Buffer.from('Profil iPhone de Jo\0\0'), corps]));
    const n = await nettoyerPng(page, png), sortie = Buffer.from(n.octets);
    expect(sortie.includes('iCCP')).toBe(false);
    expect(sansMarques(sortie)).toBe(true);
    expect(n.retires).toContain(MESSAGE_ICC);
  }
});

test('PNG : plusieurs iCCP « bombes » : refusé vite, sans gonfler la mémoire ; deux profils valides : un seul gardé', async ({ page }) => {
  await ouvrirApp(page);
  const bombe = contenuIccp(Buffer.alloc(64 << 20)), png = pngIcc(bombe, bombe, bombe, bombe, bombe, bombe);   // 64 Mo gonflés chacun, quelques dizaines de ko compressés
  const { duree, message } = await page.evaluate(async o => {   // durée mesurée dans la page : le transfert du fichier n'en fait pas partie
    const t0 = performance.now();
    try { await MPDS.imgMeta.nettoyer(new Uint8Array(o), 'png'); return { duree: performance.now() - t0, message: null }; }
    catch (e) { return { duree: performance.now() - t0, message: e.message }; }
  }, [...png]);
  expect(duree).toBeLessThan(1000);
  expect(message).toBe(MESSAGE_REFUS);   // valide mais trop gros : le retirer changerait peut-être les couleurs
  // Deux profils valides : le premier est gardé (nettoyé), le second retiré
  const deux = await nettoyerPng(page, pngIcc(contenuIccp(profilICC('usuel'), 'sRGB'), contenuIccp(profilICC('usuel'), 'sRGB')));
  expect(compte(Buffer.from(deux.octets), 'iCCP')).toBe(1);
});

test('PNG : une image qui n\'avait que son profil ICC n\'affiche plus « Aucune métadonnée trouvée »', async ({ page }) => {
  await ouvrirImages(page);
  await page.locator('#img-fichier').setInputFiles({ name: 'p.png', mimeType: 'image/png', buffer: pngIcc(contenuIccp(profilICC())) });
  await traiter(page);
  await expect(page.locator('.img-retires')).toContainText(MESSAGE_ICC);
  await expect(page.locator('.img-retires')).not.toContainText('Aucune métadonnée trouvée');
});

test('JPEG et PNG : profils sRGB de HP / IEC et P3 de Chrome (champs usuels) : nettoyés sans rien signaler', async ({ page }) => {
  await ouvrirApp(page);
  for (const mode of ['iec', 'p3']) {
    const icc = profilICC(mode);
    const { avec } = await jpegAvecIcc(page, icc, 1);
    const j = await nettoyerOctets(page, avec);
    expect(j.retires, mode).toEqual([]);
    const p = await nettoyerPng(page, pngIcc(contenuIccp(icc, mode === 'iec' ? 'sRGB IEC61966-2.1' : 'Display P3')));
    expect(p.retires, mode).toEqual([]);
    verifierProfil(iccpDe(Buffer.from(p.octets)).profil, icc);
  }
});

test('JPEG : profil ICC fabriqué (balise dans l\'en-tête, dans la table, ou plus grande que le profil) : image refusée, rien de produit', async ({ page }) => {
  await ouvrirApp(page);
  for (const [champ, valeur] of [[136, 0], [136, 140], [140, 0xFFFF]]) {   // offset 0, offset dans la table, taille démesurée de la 1re balise
    const icc = profilICC(); icc.writeUInt32BE(valeur, champ);
    const { avec } = await jpegAvecIcc(page, icc, 1);
    expect(await refus(page, avec), String([champ, valeur])).toBe(MESSAGE_REFUS);
  }
});

test('JPEG : le profil sRGB du navigateur (courbes « para ») garde ses couleurs après nettoyage', async ({ page }) => {
  await ouvrirApp(page);
  const r = await page.evaluate(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 8, height: 8 }), x = c.getContext('2d');
    x.fillStyle = '#3366cc'; x.fillRect(0, 0, 8, 8);
    const o = new Uint8Array(await (await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.95))).arrayBuffer());
    const n = await MPDS.imgMeta.nettoyer(o), lire = async b => {
      const m = await createImageBitmap(new Blob([b], { type: 'image/jpeg' })), k = Object.assign(document.createElement('canvas'), { width: 8, height: 8 }).getContext('2d');
      k.drawImage(m, 0, 0); return [...k.getImageData(4, 4, 1, 1).data];
    };
    return { avant: await lire(o), apres: await lire(n.octets), profil: new TextDecoder('latin1').decode(n.octets).includes('ICC_PROFILE'), retires: n.retires };
  });
  expect(r.profil).toBe(true);
  expect(r.apres).toEqual(r.avant);
  expect(r.retires).toEqual([]);
});

// ---- Refus quand le profil ne peut pas être nettoyé sans changer les couleurs ----
const iccDeJpeg = o => {   // profil recollé d'un JPEG (segments APP2 triés par numéro, comme Chromium)
  const b = Buffer.from(o), morceaux = [];
  for (let i = b.indexOf(Buffer.from('ICC_PROFILE\0', 'latin1')); i >= 0; i = b.indexOf(Buffer.from('ICC_PROFILE\0', 'latin1'), i + 1)) morceaux.push([b[i + 12], b.subarray(i + 14, i - 2 + b.readUInt16BE(i - 2))]);
  return Buffer.concat(morceaux.sort((x, y) => x[0] - y[0]).map(m => m[1]));
};
const profilsWindows = ['sRGB Color Space Profile.icm', 'rtings-icc-profile.icm'].map(f => 'C:/Windows/System32/spool/drivers/color/' + f).filter(f => fs.existsSync(f));

test('conformité : le profil sRGB du navigateur, ceux de Windows (HP / IEC, rtings) et les fabriqués restent des profils valides, avec les mêmes couleurs', async ({ page }) => {
  await ouvrirApp(page);
  const chrome = await page.evaluate(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 8, height: 8 }); c.getContext('2d').fillRect(0, 0, 8, 8);
    const o = new Uint8Array(await (await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.95))).arrayBuffer());
    return { avant: [...o], apres: [...(await MPDS.imgMeta.nettoyer(o)).octets] };
  });
  expect(validerIcc(iccDeJpeg(chrome.avant)), 'profil du navigateur avant (témoin du validateur)').toEqual([]);
  expect(validerIcc(iccDeJpeg(chrome.apres)), 'profil du navigateur après').toEqual([]);
  for (const mode of ['marques', 'usuel', 'iec', 'p3', 'vierge']) {
    const icc = profilICC(mode), { avec } = await jpegAvecIcc(page, icc, 1);
    const n = await nettoyerOctets(page, avec);
    if (mode !== 'marques') expect(validerIcc(icc), mode + ' : le profil de test est lui-même valide').toEqual([]);   // « marques » a des octets réservés non nuls exprès
    expect(validerIcc(iccDeJpeg(n.octets)), mode).toEqual([]);
    expect(proche((await decoder(page, n.octets, 'image/jpeg')).px, (await decoder(page, avec, 'image/jpeg')).px), mode + ' : couleurs').toBe(true);
  }
  for (const f of profilsWindows) {
    const icc = fs.readFileSync(f), { avec } = await jpegAvecIcc(page, icc, 1), n = await nettoyerOctets(page, avec);
    expect(validerIcc(icc), f + ' (témoin)').toEqual([]);
    expect(validerIcc(iccDeJpeg(n.octets)), f).toEqual([]);
    expect(proche((await decoder(page, n.octets, 'image/jpeg')).px, (await decoder(page, avec, 'image/jpeg')).px), f + ' : couleurs').toBe(true);
    if (/sRGB Color Space/.test(f)) expect(n.retires, 'profil HP / IEC silencieux').toEqual([]);
  }
});

for (const absentes of [['DecompressionStream', 'CompressionStream'], ['CompressionStream']]) test(`PNG Display P3 réel, ${absentes.join(' et ')} absent(s) : image refusée avec le message, rien produit, les autres images du lot traitées`, async ({ page }) => {
  await ouvrirImages(page);
  const p3 = await page.evaluate(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 4, height: 2 }), x = c.getContext('2d', { colorSpace: 'display-p3' });
    x.fillStyle = 'color(display-p3 0 1 0)'; x.fillRect(0, 0, 4, 2);
    return [...new Uint8Array(await (await new Promise(ok => c.toBlob(ok, 'image/png'))).arrayBuffer())];
  });
  expect(Buffer.from(p3).includes('iCCP'), 'le navigateur écrit bien un iCCP pour un canvas P3').toBe(true);
  await page.evaluate(noms => { for (const n of noms) delete window[n]; }, absentes);   // navigateur ancien
  await page.locator('#img-fichier').setInputFiles([{ name: 'p3.png', mimeType: 'image/png', buffer: Buffer.from(p3) },
    { name: 'simple.png', mimeType: 'image/png', buffer: pngIcc() }]);
  await traiter(page);
  await expect(page.locator('#img-etat')).toContainText('1 image traitée, 1 en échec');
  await expect(page.locator('.img-erreur')).toHaveText(MESSAGE_REFUS);
  await expect(page.locator('.img-resultat')).toHaveCount(1);
  await expect(page.getByRole('button', { name: /^Télécharger/ })).toHaveCount(1);   // pas de fichier pour l'image refusée
});

test('PNG : profil de plus de 2 Mo (lisible) ou fabriqué : image refusée, jamais retirée en silence', async ({ page }) => {
  await ouvrirApp(page);
  const gros = Buffer.concat([profilICC('vierge'), Buffer.alloc(3 << 20)]); gros.writeUInt32BE(gros.length, 0);
  expect(await refus(page, pngIcc(contenuIccp(gros, 'ICC')), 'png')).toBe(MESSAGE_REFUS);
  const fabrique = profilICC('vierge'); fabrique.writeUInt32BE(0, 136);   // offset de la 1re balise dans l'en-tête
  expect(await refus(page, pngIcc(contenuIccp(fabrique, 'ICC')), 'png')).toBe(MESSAGE_REFUS);
  const petit = profilICC('vierge');   // desc obligatoire trop petite pour une structure valide : profil irréparable
  for (let k = 0; k < petit.readUInt32BE(128); k++) if (petit.toString('latin1', 132 + 12 * k, 136 + 12 * k) === 'desc') petit.writeUInt32BE(20, 140 + 12 * k);
  expect(await refus(page, pngIcc(contenuIccp(petit, 'ICC')), 'png')).toBe(MESSAGE_REFUS);
  expect(await refus(page, pngIcc(contenuIccp(profilICC('vierge'), 'ICC')), 'png'), 'témoin : profil sain accepté').toBeNull();
});

// ---- Ordre des segments ICC d'un JPEG : Chromium trie par numéro ; il ignore tout le profil si la suite est incohérente ----
const SEGMENT_ICC = (profil, num, total) => { const n = profil.length + 16, h = Buffer.alloc(18); h.writeUInt16BE(0xFFE2, 0); h.writeUInt16BE(n, 2); h.write('ICC_PROFILE', 4, 'latin1'); h[16] = num; h[17] = total; return Buffer.concat([h, profil]); };
for (const [ordre, coupes] of [[[2, 1], 150], [[1, 3, 2], [100, 200]], [[3, 2, 1], [100, 200]]]) {
  test(`JPEG : segments ICC dans l'ordre ${ordre.join(', ')} : profil lu par le navigateur, donc nettoyé et gardé, couleurs identiques`, async ({ page }) => {
    await ouvrirApp(page);
    const icc = profilICC(), { avec, sans } = await jpegAvecIcc(page, icc, ordre.length, coupes, ordre);
    const n = await nettoyerOctets(page, avec);
    expect(sansMarques(n.octets)).toBe(true);
    expect(n.retires).toContain(MESSAGE_ICC);
    verifierProfil(iccDeJpeg(n.octets), icc);
    const [a, b, s] = [await decoder(page, avec, 'image/jpeg'), await decoder(page, n.octets, 'image/jpeg'), await decoder(page, sans, 'image/jpeg')];
    expect(proche(a.px, s.px), 'le navigateur applique ce profil (témoin)').toBe(false);
    expect(proche(b.px, a.px), 'couleurs identiques avant et après').toBe(true);
  });
}

test('JPEG : suites de segments ICC que Chromium ignore (manquant, doublon, numéro 0, total 0, total faux, 1/1 parasite) : profil retiré ou nettoyé, couleurs identiques', async ({ page }) => {
  await ouvrirApp(page);
  const icc = profilICC();
  const cas = {
    manquant: await jpegAvecIcc(page, icc, 3, [100, 200], [1, 3]),
    doublon: null, numero0: null, total0: null, totalFaux: null, parasite: null,
  };
  const deux = await jpegAvecIcc(page, icc, 2, 150), i = deux.avec.findIndex((v, k) => v === 0xFF && deux.avec[k + 1] === 0xE2);
  const second = i + 2 + ((deux.avec[i + 2] << 8) | deux.avec[i + 3]);
  const variante = (f) => { const a = [...deux.avec]; f(a); return a; };
  cas.doublon = variante(a => { a[second + 16] = 1; });                 // 1/2 puis 1/2
  cas.numero0 = variante(a => { a[i + 16] = 0; });                      // 0/2 puis 2/2
  cas.total0 = variante(a => { a[i + 17] = 0; a[second + 17] = 0; });   // total 0
  cas.totalFaux = variante(a => { a[i + 17] = 3; a[second + 17] = 3; }); // 1/3 puis 2/3 : il en manque un
  cas.parasite = [...deux.avec.slice(0, i), ...SEGMENT_ICC(profilICC('vierge'), 1, 1), ...deux.avec.slice(i)];   // 1/1 puis la suite 1/2, 2/2
  cas.manquant = cas.manquant.avec;
  for (const [nom, avec] of Object.entries(cas)) {
    const n = await nettoyerOctets(page, avec);
    expect(sansMarques(n.octets), nom).toBe(true);
    const [a, b, s] = [await decoder(page, avec, 'image/jpeg'), await decoder(page, n.octets, 'image/jpeg'), await decoder(page, deux.sans, 'image/jpeg')];
    if (nom !== 'parasite') expect(proche(a.px, s.px), nom + ' : le navigateur ignore ce profil (témoin)').toBe(true);   // 1/1 parasite : Chromium en applique une partie ; tout est gardé, nettoyé
    expect(proche(b.px, a.px), nom + ' : couleurs identiques').toBe(true);
  }
});

test('PNG : nom d\'iCCP de plus de 80 octets : Chromium ignore le profil, retiré en silence ; à 80 octets il l\'applique, gardé (renommé) ; couleurs identiques', async ({ page }) => {
  await ouvrirApp(page);
  const icc = profilICC('vierge'), long = pngIcc(contenuIccp(icc, 'x'.repeat(81))), limite = pngIcc(contenuIccp(icc, 'x'.repeat(80)));
  const [n, m] = [await nettoyerPng(page, long), await nettoyerPng(page, limite)];
  expect(compte(Buffer.from(n.octets), 'iCCP')).toBe(0);
  expect(compte(Buffer.from(m.octets), 'iCCP')).toBe(1);
  const [a, b, s, c, d] = [await decoder(page, long, 'image/png'), await decoder(page, n.octets, 'image/png'), await decoder(page, pngIcc(), 'image/png'),
    await decoder(page, limite, 'image/png'), await decoder(page, m.octets, 'image/png')];
  expect(proche(a.px, s.px), '81 octets : le navigateur ignore ce profil (témoin)').toBe(true);
  expect(proche(b.px, a.px), '81 octets : couleurs identiques').toBe(true);
  expect(proche(c.px, s.px), '80 octets : le navigateur applique ce profil (témoin)').toBe(false);
  expect(proche(d.px, c.px), '80 octets : couleurs identiques').toBe(true);
});

test('JPEG et PNG : profil que le navigateur rejette (acsp absent, nombre de balises impossible) : retiré en silence, sans refus', async ({ page }) => {
  await ouvrirApp(page);
  const sansAcsp = profilICC(); sansAcsp.write('xxxx', 36);
  const absurde = Buffer.concat([Buffer.alloc(128), Buffer.from('desc' + 'JPEG-ICC-DMDD-SECRET')]);   // 128 zéros puis du texte (essai secu-C)
  for (const icc of [sansAcsp, absurde]) {
    const { avec } = await jpegAvecIcc(page, icc, 1), j = await nettoyerOctets(page, avec);
    expect(contient(Buffer.from(j.octets), 'ICC_PROFILE')).toBe(false);
    expect(sansMarques(j.octets)).toBe(true);
    const p = await nettoyerPng(page, pngIcc(contenuIccp(icc, 'ICC')));
    expect(compte(Buffer.from(p.octets), 'iCCP')).toBe(0);
  }
});
