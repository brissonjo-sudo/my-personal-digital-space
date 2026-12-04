// Module Images : JFIF et Adobe réduits à leur en-tête, orientation d'un PNG (eXIf), canvas refusé,
// animations (APNG, WebP animé) signalées.
'use strict';

const { test, expect, ouvrirApp, sansDateIcc } = require('./aide');

test.beforeEach(async ({ page }) => { await ouvrirApp(page); });

test('JPEG : vignette JFIF et octets ajoutés derrière JFIF / Adobe retirés, profil ICC gardé, image lisible', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 8, height: 8 });
    c.getContext('2d').fillRect(0, 0, 8, 8);
    const base = new Uint8Array(await (await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.9))).arrayBuffer());
    const txt = s => [...new TextEncoder().encode(s)];
    // APP0 JFIF : vignette 2×1 (6 octets) puis texte libre ; APP14 Adobe suivi de texte libre
    const app0 = d => [0xFF, 0xE0, (d.length + 2) >> 8, (d.length + 2) & 255, ...d];
    const jfif = [...txt('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1];
    const adobe = [...txt('Adobe'), 0, 100, 0, 0, 0, 0, 1];
    const icc = Fab.segmentJpeg(0xE2, 'ICC_PROFILE\0\x01\x01icc-garde');
    let reste = base.subarray(2);
    if (reste[0] === 0xFF && reste[1] === 0xE0) reste = reste.subarray(2 + ((reste[2] << 8) | reste[3]));
    const fichier = new Uint8Array([0xFF, 0xD8,
      ...app0([...jfif, 2, 1, 255, 0, 0, 0, 0, 255, ...txt('Rue des Lilas 12, Paris')]),
      0xFF, 0xEE, 0, 33, ...adobe, ...txt('auteur: Jean Dupont'),
      ...icc, ...reste]);
    const attendu = new Uint8Array([0xFF, 0xD8, ...app0([...jfif, 0, 0]), 0xFF, 0xEE, 0, 14, ...adobe, ...icc, ...reste]);
    const n = MPDS.imgMeta.nettoyer(fichier);
    const ui = await MPDS.imgTraitement.traiter(new File([fichier], 'x.jpg', { type: 'image/jpeg' }), { mode: 'meta' });
    return { sortie: [...n.octets], attendu: [...attendu], retires: n.retires, uiRetires: ui.retires, dims: [ui.w, ui.h] };
  });
  expect(r.sortie).toEqual(sansDateIcc(r.attendu));   // le profil sRGB du navigateur perd sa date
  expect(r.retires).toEqual(['vignette ou données ajoutées (JFIF)', 'données ajoutées (Adobe)', 'profil couleur (appareil, date)']);
  expect(r.uiRetires).toEqual(r.retires);
  expect(r.dims).toEqual([8, 8]);
});

// Pixels tels que l'affiche le navigateur (orientation de l'eXIf appliquée)
for (const [orientation, dims] of [[6, '2 × 4'], [3, '4 × 2'], [1, '4 × 2']]) {
  test(`PNG avec eXIf d'orientation ${orientation} : l'image garde l'aspect affiché, l'avis est exact`, async ({ page }) => {
    const r = await page.evaluate(async orientation => {
      const f = await Fab.pngExif('capture.png', orientation);
      const pixels = async b => {
        const bm = await createImageBitmap(b, { imageOrientation: 'from-image' });
        const c = Object.assign(document.createElement('canvas'), { width: bm.width, height: bm.height }), g = c.getContext('2d');
        g.drawImage(bm, 0, 0);
        return { w: bm.width, h: bm.height, px: [...g.getImageData(0, 0, bm.width, bm.height).data] };
      };
      const t = await MPDS.imgTraitement.traiter(f, { mode: 'meta' });
      return { affiche: await pixels(f), sortie: await pixels(t.blob), retires: t.retires, avis: t.avis, dims: t.w + ' × ' + t.h };
    }, orientation);
    expect(r.sortie).toEqual(r.affiche);   // mêmes dimensions et mêmes pixels que ce que le navigateur affichait
    expect(r.dims).toBe(dims);
    if (orientation === 1) {
      expect(r.retires).toEqual(['EXIF']);
      expect(r.avis).toEqual([]);
    } else {
      expect(r.retires).toEqual(['toutes les métadonnées (réencodage)']);
      expect(r.avis).toEqual(['PNG orienté par son EXIF : retrait sans perte impossible, image réencodée en PNG avec l\'orientation appliquée, sans aucune métadonnée.']);
    }
  });
}

test('canvas refusé par le navigateur (image trop grande) : message clair, pas « Erreur inattendue »', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 4, height: 4 });
    c.getContext('2d').fillRect(0, 0, 4, 4);
    const bmp = await createImageBitmap(c), vrai = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = () => null;
    try { await MPDS.imgTraitement.encoder(bmp, 4, 4, 'image/png', 0.9); return 'accepté'; }
    catch (e) { return e.name + ' : ' + e.message; }
    finally { HTMLCanvasElement.prototype.getContext = vrai; }
  });
  expect(r).toBe('Image : Encodage impossible : image trop grande pour ce navigateur.');
});

const AVIS_ANIMATION = 'Image animée : l\'animation est supprimée, une seule image fixe est conservée.';

test('animations : APNG et WebP animé réencodés → avis « animation supprimée » ; absent sinon', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { apng, anime, webpFixe } = await Fab.animees();
    const traiter = (o, nom, reglages) => MPDS.imgTraitement.traiter(new File([o], nom), reglages);
    const reenc = { mode: 'reencoder', taille: { mode: 'origine' }, format: 'webp', qualite: 0.8 };
    const meta = await MPDS.imgTraitement.traiter(new File([apng], 'a.png'), { mode: 'meta' });
    const metaOctets = new Uint8Array(await meta.blob.arrayBuffer());
    return {
      detection: [apng, anime, webpFixe].map(o => MPDS.imgMeta.animee(o, MPDS.imgMeta.format(o))),
      apngReencode: (await traiter(apng, 'a.png', { ...reenc, format: 'webp' })).avis,
      webpAnimeMeta: (await traiter(anime, 'b.webp', { mode: 'meta' })).avis,
      webpAnimeReencode: (await traiter(anime, 'b.webp', { ...reenc, format: 'png' })).avis,
      webpFixeMeta: (await traiter(webpFixe, 'c.webp', { mode: 'meta' })).avis,
      apngMeta: meta.avis,
      apngMetaGardeAnimation: new TextDecoder('latin1').decode(metaOctets).includes('acTL'),
    };
  });
  expect(r.detection).toEqual([true, true, false]);
  expect(r.apngReencode).toContain(AVIS_ANIMATION);
  expect(r.webpAnimeMeta).toContain(AVIS_ANIMATION);
  expect(r.webpAnimeReencode).toContain(AVIS_ANIMATION);
  expect(r.webpFixeMeta).not.toContain(AVIS_ANIMATION);
  // Retrait sans perte d'un APNG : les blocs d'animation sont gardés, l'animation reste, aucun avis à donner
  expect(r.apngMeta).toEqual([]);
  expect(r.apngMetaGardeAnimation).toBe(true);
});

test('animations : APNG à image de couverture hors animation → avis, image sortie fixe', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { apngCouverture } = await Fab.animees();
    const t = await MPDS.imgTraitement.traiter(new File([apngCouverture], 'c.png'), { mode: 'reencoder', taille: { mode: 'origine' }, format: 'png', qualite: 0.8 });
    const o = new Uint8Array(await t.blob.arrayBuffer());
    return { detection: MPDS.imgMeta.animee(apngCouverture, 'png'), avis: t.avis, type: t.blob.type, acTL: new TextDecoder('latin1').decode(o).includes('acTL'), w: t.w, h: t.h };
  });
  expect(r.detection).toBe(true);
  expect(r.avis).toContain(AVIS_ANIMATION);
  expect(r.type).toBe('image/png');
  expect(r.acTL).toBe(false);
  expect([r.w, r.h]).toEqual([4, 2]);
});

const AVIS_GIF = 'GIF : une éventuelle animation est supprimée, une seule image fixe est conservée.';

test('GIF (fixe ou animé) : avis propre au GIF, jamais « Image animée »', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const tete = [...'GIF89a'].map(c => c.charCodeAt(0)), lsd = [1, 0, 1, 0, 0x80, 0, 0, 0, 0, 0, 255, 255, 255];
    const img = [0x21, 0xF9, 4, 0, 10, 0, 0, 0, 0x2C, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 1, 0];
    const fixe = new Uint8Array([...tete, ...lsd, ...img, 0x3B]), anime = new Uint8Array([...tete, ...lsd, ...img, ...img, 0x3B]);
    const reenc = { mode: 'reencoder', taille: { mode: 'origine' }, format: 'png', qualite: 0.8 };
    return { fixe: (await MPDS.imgTraitement.traiter(new File([fixe], 'f.gif'), reenc)).avis, anime: (await MPDS.imgTraitement.traiter(new File([anime], 'a.gif'), reenc)).avis };
  });
  for (const avis of [r.fixe, r.anime]) {
    expect(avis).toContain(AVIS_GIF);
    expect(avis).not.toContain(AVIS_ANIMATION);
  }
});

test('PNG : un eXIf qui contient une position GPS est signalé comme tel', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const t = await MPDS.imgTraitement.traiter(await Fab.pngExifs('g.png', [[0x0112, 1], [0x8825, 0]]), { mode: 'meta' });
    return t.retires;
  });
  expect(r).toEqual(['EXIF (dont la position GPS)']);
});

// Deux orientations (3 puis 1) : le navigateur applique la première, et le fichier produit doit avoir le même aspect
for (const [nom, exifs] of [['deux blocs eXIf (3 puis 1)', [[[0x0112, 3]], [[0x0112, 1]]]], ['deux entrées 0x0112 dans un eXIf (3 puis 1)', [[[0x0112, 3], [0x0112, 1]]]],
  ['une orientation invalide (0) puis 3', [[[0x0112, 0], [0x0112, 3]]]], ['une orientation invalide (9) puis 6', [[[0x0112, 9], [0x0112, 6]]]]]) {
  test(`PNG avec ${nom} : même aspect que l'affichage`, async ({ page }) => {
    const r = await page.evaluate(async exifs => {
      const f = await Fab.pngExifs('d.png', ...exifs);
      const pixels = async b => {
        const bm = await createImageBitmap(b, { imageOrientation: 'from-image' });
        const c = Object.assign(document.createElement('canvas'), { width: bm.width, height: bm.height }), g = c.getContext('2d');
        g.drawImage(bm, 0, 0);
        return { w: bm.width, h: bm.height, px: [...g.getImageData(0, 0, bm.width, bm.height).data] };
      };
      const t = await MPDS.imgTraitement.traiter(f, { mode: 'meta' });
      return { affiche: await pixels(f), sortie: await pixels(t.blob) };
    }, exifs);
    expect(r.sortie).toEqual(r.affiche);
  });
}

test('JPEG : un JFIF de 10 octets (trop court) est retiré, le fichier produit reste lisible', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 8, height: 8 });
    c.getContext('2d').fillRect(0, 0, 8, 8);
    const base = new Uint8Array(await (await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.9))).arrayBuffer());
    let reste = base.subarray(2);
    if (reste[0] === 0xFF && reste[1] === 0xE0) reste = reste.subarray(2 + ((reste[2] << 8) | reste[3]));
    const court = new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 0, 12, 0x4A, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 0, ...reste]);
    const t = await MPDS.imgTraitement.traiter(new File([court], 'c.jpg', { type: 'image/jpeg' }), { mode: 'meta' });
    return { retires: t.retires, dims: [t.w, t.h] };
  });
  expect(r.retires).toEqual(['vignette ou données ajoutées (JFIF)', 'profil couleur (appareil, date)']);
  expect(r.dims).toEqual([8, 8]);
});

test('PNG : seul le premier eXIf compte ; l\'orientation d\'un second bloc est ignorée comme le fait le navigateur', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const f = await Fab.pngExifs('s.png', [[0x8825, 0]], [[0x0112, 3]]);
    const t = await MPDS.imgTraitement.traiter(f, { mode: 'meta' });
    const bm = await createImageBitmap(f, { imageOrientation: 'from-image' });
    return { retires: t.retires, avis: t.avis, aspect: [bm.width, bm.height], sortie: [t.w, t.h] };
  });
  expect(r.retires).toEqual(['EXIF (dont la position GPS)']);   // retrait sans perte : pas de réencodage inutile
  expect(r.avis).toEqual([]);
  expect(r.sortie).toEqual(r.aspect);
});
