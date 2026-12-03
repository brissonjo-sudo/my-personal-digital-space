// Aperçu : rapide même pour les gros fichiers ; la copie porte sur tout le contenu.
'use strict';

const { test, expect, ouvrirApp } = require('./aide');

test.beforeEach(async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await ouvrirApp(page);
});

// Convertit un CSV de `n` lignes et renvoie la taille du Markdown produit.
async function convertirCsv(page, n) {
  return page.evaluate(async n => {
    const lignes = ['col1,col2,col3'];
    for (let i = 0; i < n; i++) lignes.push(`v${i},donnée ${i},${i}`);
    await traiterFichiers([Fab.texte('donnees.csv', lignes.join('\n'))]);
    return resultats[0].md.length;
  }, n);
}

test('gros fichier : aperçu tronqué, ouverture rapide, note affichée', async ({ page }) => {
  const taille = await convertirCsv(page, 100000);
  expect(taille).toBeGreaterThan(3_000_000);

  const duree = await page.evaluate(async () => {
    const t0 = performance.now();
    document.querySelector('.journal-actions-item button:nth-child(2)').click();   // « Aperçu »
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    return performance.now() - t0;
  });
  expect(duree).toBeLessThan(300);   // ≈ 1 500 ms avant correction

  await expect(page.locator('#apercu-note')).toBeVisible();
  await expect(page.locator('#apercu-note')).toContainText('premiers caractères');
  const affiche = await page.locator('#apercu-contenu').evaluate(el => el.textContent);
  expect(affiche.length).toBeLessThanOrEqual(1000000);
  expect(affiche.length).toBeGreaterThan(900000);
  expect(affiche.endsWith('|')).toBe(true);   // coupé en fin de ligne
});

test('roman entier (≈ 150 000 caractères) : aperçu complet, sans note', async ({ page }) => {
  const taille = await convertirCsv(page, 5000);
  expect(taille).toBeGreaterThan(140000);
  await page.locator('.journal-actions-item button', { hasText: 'Aperçu' }).click();
  await expect(page.locator('#apercu-note')).toBeHidden();
  expect(await page.locator('#apercu-contenu').evaluate(el => el.textContent.length)).toBe(taille);
});

test('« Copier » copie le fichier complet, pas seulement l\'aperçu', async ({ page }) => {
  const taille = await convertirCsv(page, 100000);
  await page.locator('.journal-actions-item button', { hasText: 'Aperçu' }).click();
  await page.click('#btn-copier');
  await expect(page.locator('#btn-copier')).toHaveText('Copié !');
  // Le presse-papiers de Windows convertit les fins de ligne en \r\n
  const copie = (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n');
  expect(copie.length).toBe(taille);
});

test('copie : repli quand l\'API presse-papiers est refusée', async ({ page }) => {
  await convertirCsv(page, 10);
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error('refusé'));
  });
  await page.locator('.journal-actions-item button', { hasText: 'Aperçu' }).click();
  await page.click('#btn-copier');
  await expect(page.locator('#btn-copier')).toHaveText('Copié !');
  const copie = await page.evaluate(() => navigator.clipboard.readText());
  expect(copie).toContain('| v9 | donnée 9 | 9 |');
});

test('petit fichier : aperçu complet, sans note', async ({ page }) => {
  await convertirCsv(page, 10);
  await page.locator('.journal-actions-item button', { hasText: 'Aperçu' }).click();
  await expect(page.locator('#apercu-overlay')).toBeVisible();
  await expect(page.locator('#apercu-note')).toBeHidden();
  await expect(page.locator('#apercu-contenu')).toContainText('| v9 | donnée 9 | 9 |');
});

// Liste blanche : seul un raster connu a une URL blob: ; tout autre type passe en data: (origine opaque).
const SVG_PIEGE = nom => '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>caches.open("' + nom + '")</script></svg>';

// Rend `md` avec le tableau `images` dans le DOM, renvoie l'URL et la largeur naturelle de la première image.
async function rendreImage(page, md, images) {
  return page.evaluate(async ([md, images]) => {
    const imgs = images.map(i => ({ chemin: i.chemin, type: i.type, data: new TextEncoder().encode(i.texte).buffer }));
    const { fragment } = await MPDS.markdown.dom(md, imgs);
    const d = document.createElement('div'); d.append(fragment); document.body.append(d);
    const img = d.querySelector('img');
    await img.decode().catch(() => {});
    return { src: img.src, largeur: img.naturalWidth };
  }, [md, images]);
}
async function ouvrirEtVerifier(page, context, src, nom) {
  const p2 = await context.newPage();
  await p2.goto(src).catch(() => {});   // navigation vers data: bloquée : tant mieux
  await p2.waitForTimeout(800);
  expect(await page.evaluate(n => caches.has(n), nom)).toBe(false);
}

const CAS_NON_RASTER = [
  ['data: dans le Markdown', 'p1', nom => ({ md: '![x](data:image/svg+xml;base64,BASE64)', images: [], b64: SVG_PIEGE(nom), svg: true })],
  ['tableau images, image/svg+xml', 'p2', nom => ({ md: '![x](i.svg)', images: [{ chemin: 'i.svg', type: 'image/svg+xml', texte: SVG_PIEGE(nom) }] })],
  ['tableau images, type avec paramètre', 'p3', nom => ({ md: '![x](i.svg)', images: [{ chemin: 'i.svg', type: 'image/svg+xml;charset=utf-8', texte: SVG_PIEGE(nom) }] })],
  ['tableau images, type en majuscules', 'p4', nom => ({ md: '![x](i.svg)', images: [{ chemin: 'i.svg', type: 'IMAGE/SVG+XML', texte: SVG_PIEGE(nom) }] })],
  ['tableau images, text/html', 'p5', nom => ({ md: '![x](i.html)', images: [{ chemin: 'i.html', type: 'text/html', texte: '<p>x</p><script>caches.open("' + nom + '")</script>' }] })],
];
for (const [titre, nom, fabrique] of CAS_NON_RASTER) {
  test('image non raster (' + titre + ') : URL data:, aucune exécution dans l\'origine de MPDS', async ({ page, context }) => {
    const c = fabrique('mpds-pirate-' + nom);
    const md = c.svg ? c.md.replace('BASE64', Buffer.from(c.b64).toString('base64')) : c.md;
    const r = await rendreImage(page, md, c.images);
    expect(r.src.startsWith('blob:')).toBe(false);
    expect(r.src.startsWith('data:')).toBe(true);
    if (c.svg || /svg/i.test(c.images[0].type)) expect(r.largeur).toBeGreaterThan(0);   // le SVG s'affiche toujours
    await ouvrirEtVerifier(page, context, r.src, 'mpds-pirate-' + nom);
  });
}

test('image raster (PNG) : garde son URL blob: et s\'affiche', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = c.height = 4;
    const png = await new Promise(ok => c.toBlob(ok, 'image/png'));
    const { fragment } = await MPDS.markdown.dom('![x](i.png)', [{ chemin: 'i.png', type: 'image/png', data: await png.arrayBuffer() }]);
    const d = document.createElement('div'); d.append(fragment); document.body.append(d);
    const img = d.querySelector('img'); await img.decode();
    return { src: img.src, largeur: img.naturalWidth };
  });
  expect(r.src.startsWith('blob:')).toBe(true);
  expect(r.largeur).toBe(4);
});
