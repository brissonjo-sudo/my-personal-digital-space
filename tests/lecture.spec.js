// Module PDF — couches de lecture (lecture.js) : texte sélectionnable et copiable, liens cliquables.
'use strict';

const { test, expect, ouvrirApp } = require('./aide');
const P = require('@cantoo/pdf-lib');

test.beforeEach(async ({ page }) => { await ouvrirApp(page); });

const bouton = (page, nom) => page.getByRole('button', { name: nom, exact: true });

// Trois pages ; page 1 : texte, liens web (dont un javascript: à ignorer), mailto, liens internes vers les pages 2 et 3
async function sommaire() {
  const doc = await P.PDFDocument.create(), ctx = doc.context, f = await doc.embedFont(P.StandardFonts.Helvetica);
  const pp = ['Bonjour MPDS', 'Deuxième page', 'Troisième page'].map(t => { const p = doc.addPage([595, 842]); p.drawText(t, { x: 72, y: 700, size: 24, font: f }); return p; });
  const annot = (y, quoi) => pp[0].node.addAnnot(ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [72, y, 300, y + 20], Border: [0, 0, 0], ...quoi })));
  const uri = u => ({ A: { S: 'URI', URI: P.PDFString.of(u) } });
  annot(600, uri('https://exemple.fr/a?b=1'));
  annot(560, uri('javascript:alert(1)'));
  annot(520, uri('mailto:contact@exemple.fr'));
  annot(480, { Dest: [pp[1].ref, 'Fit'] });
  annot(440, { A: { S: 'GoTo', D: [pp[2].ref, 'Fit'] } });
  return [...await doc.save()];
}
async function ouvrir(page) {
  await page.evaluate(o => MPDS.envoyer(new File([new Uint8Array(o)], 'sommaire.pdf'), 'pdf'), await sommaire());
  await expect(page.locator('#pdf-canvas')).toBeVisible();
  await expect(page.locator('.pdf-texte span', { hasText: 'Bonjour MPDS' })).toHaveCount(1);
}
// Clic de souris au centre d'un élément (les liens ne prennent pas le pointeur : la page reçoit le clic)
async function cliquerSur(page, loc) {
  await loc.scrollIntoViewIfNeeded();
  const b = await loc.boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
}
// Glisse la souris d'un bout à l'autre d'un élément
async function glisserSur(page, loc) {
  const b = await loc.boundingBox();
  await page.mouse.move(b.x + 1, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width - 1, b.y + b.height / 2, { steps: 5 });
  await page.mouse.up();
}

test('copier : le texte se sélectionne avec l\'outil Sélection et se copie (Ctrl+C) ; pas avec le dessin', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await ouvrir(page);
  const mot = page.locator('.pdf-texte span', { hasText: 'Bonjour MPDS' });
  await glisserSur(page, mot);
  expect(await page.evaluate(() => getSelection().toString())).toContain('Bonjour MPDS');
  await page.keyboard.press('Control+c');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('Bonjour MPDS');
  await page.evaluate(() => getSelection().removeAllRanges());
  await page.keyboard.press('d');                                           // Dessin : le geste trace, ne sélectionne pas
  await glisserSur(page, mot);
  expect(await page.evaluate(() => getSelection().toString())).toBe('');
  await expect(page.locator('.pdf-annot[data-type="dessin"]')).toHaveCount(1);
});

test('copier : le texte d\'une page pivotée reste sous les mots affichés', async ({ page }) => {
  await ouvrir(page);
  await bouton(page, 'Pivoter à droite').click();
  await expect(page.locator('.pdf-texte')).toHaveAttribute('data-main-rotation', '90');
  const mot = page.locator('.pdf-texte span', { hasText: 'Bonjour MPDS' });
  const b = await mot.boundingBox(), cv = await page.locator('#pdf-canvas').boundingBox();
  expect(b.height).toBeGreaterThan(b.width * 3);                            // texte vertical
  // pivotée à droite, le haut de la page passe à droite : la ligne (142 pt sous le haut, sur 842) est à ≈ 17 % du bord droit
  expect(Math.abs((cv.x + cv.width - b.x - b.width / 2) / cv.width - 142 / 842)).toBeLessThan(0.05);
  expect(b.y).toBeGreaterThan(cv.y); expect(b.y + b.height).toBeLessThan(cv.y + cv.height);
});

test('liens : web (http, https, mailto) en nouvel onglet sans référent, javascript: ignoré, à leur place', async ({ page, context }) => {
  await ouvrir(page);
  const web = page.locator('a.pdf-lien');
  await expect(web).toHaveCount(2);
  expect(await web.evaluateAll(l => l.map(a => [a.getAttribute('href'), a.target, a.rel]))).toEqual([
    ['https://exemple.fr/a?b=1', '_blank', 'noopener noreferrer'], ['mailto:contact@exemple.fr', '_blank', 'noopener noreferrer']]);
  await expect(page.getByRole('link', { name: 'Lien : https://exemple.fr/a?b=1' })).toBeVisible();
  const b = await web.first().boundingBox(), cv = await page.locator('#pdf-canvas').boundingBox(), k = cv.width / 595;
  expect(Math.abs(b.x - (cv.x + 72 * k))).toBeLessThan(2);
  expect(Math.abs(b.y - (cv.y + (842 - 620) * k))).toBeLessThan(2);
  expect(Math.abs(b.width - 228 * k)).toBeLessThan(2);
  expect(await web.first().evaluate(a => getComputedStyle(a).pointerEvents)).toBe('none');   // le clic passe par la page
  await expect(web.first()).toBeVisible();
  await context.route('https://exemple.fr/**', r => r.fulfill({ contentType: 'text/html', body: 'ok' }));
  const [onglet] = await Promise.all([context.waitForEvent('page'), cliquerSur(page, web.first())]);   // clic : nouvel onglet
  expect(onglet.url()).toBe('https://exemple.fr/a?b=1');
  await onglet.close();
  await page.keyboard.press('d');                                           // autre outil : liens masqués, souris et clavier
  await expect(web.first()).toBeHidden();
});

test('liens internes : vers la page visée, suivie après suppression ; page retirée signalée', async ({ page }) => {
  await ouvrir(page);
  const internes = page.getByRole('button', { name: 'Aller à la page visée' });
  await expect(internes).toHaveCount(2);
  await cliquerSur(page, internes.nth(1));                                            // vers la page 3
  await expect(page.locator('#pdf-num')).toHaveValue('3');
  await page.locator('.pdf-mini[data-page="2"]').click();
  await bouton(page, 'Supprimer').click();                                  // la page 2 est retirée
  await page.locator('.pdf-mini[data-page="1"]').click();
  await expect(page.locator('#pdf-num')).toHaveValue('1');
  await expect(internes).toHaveCount(2);
  await cliquerSur(page, internes.nth(1));                                            // la page 3 est maintenant la 2e
  await expect(page.locator('#pdf-num')).toHaveValue('2');
  await page.locator('.pdf-mini[data-page="1"]').click();
  await cliquerSur(page, internes.nth(0));                                            // vers la page retirée
  await expect(page.locator('#pdf-etat')).toContainText('La page visée par ce lien n\'est pas dans le document.');
  await expect(page.locator('#pdf-num')).toHaveValue('1');
});

test('adresse : seuls http, https et mailto passent', async ({ page }) => {
  expect(await page.evaluate(() => ['https://a.fr/x', 'http://a.fr', 'mailto:x@a.fr', 'javascript:alert(1)', 'data:text/html,x', 'file:///c:/x', 'tel:0102030405', 'pas une adresse']
    .map(MPDS.pdfLecture.adresse))).toEqual(['https://a.fr/x', 'http://a.fr/', 'mailto:x@a.fr', null, null, null, null, null]);
});

// Deux pages ; page 1 : « Lire la suite » (haut) et « entre deux » (milieu). Un seul lien interne vers la page 2, en deux
// zones (QuadPoints) : sur « Lire la suite » et sur une bande vide plus bas ; son rectangle englobant couvre « entre deux ».
async function suite() {
  const doc = await P.PDFDocument.create(), ctx = doc.context, f = await doc.embedFont(P.StandardFonts.Helvetica);
  const p1 = doc.addPage([595, 842]), p2 = doc.addPage([595, 842]);
  p1.drawText('Lire la suite', { x: 72, y: 700, size: 24, font: f });
  p1.drawText('entre deux', { x: 72, y: 600, size: 24, font: f });
  p2.drawText('Page deux', { x: 72, y: 700, size: 24, font: f });
  const quad = (x0, y0, x1, y1) => [x0, y1, x1, y1, x0, y0, x1, y0];
  p1.node.addAnnot(ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [72, 490, 260, 730], Border: [0, 0, 0],
    QuadPoints: [...quad(72, 690, 260, 730), ...quad(72, 490, 260, 530)], Dest: [p2.ref, 'Fit'] })));
  return [...await doc.save()];
}
async function ouvrirSuite(page) {
  await page.evaluate(o => MPDS.envoyer(new File([new Uint8Array(o)], 'suite.pdf'), 'pdf'), await suite());
  await expect(page.locator('.pdf-texte span', { hasText: 'Lire la suite' })).toHaveCount(1);
  await expect(page.locator('.pdf-lien')).toHaveCount(2);
}
const num = page => page.locator('#pdf-num');

test('liens : le texte d\'un lien se sélectionne en glissant ; un simple clic suit le lien', async ({ page }) => {
  await ouvrirSuite(page);
  const mot = page.locator('.pdf-texte span', { hasText: 'Lire la suite' });
  await glisserSur(page, mot);
  expect(await page.evaluate(() => getSelection().toString())).toContain('Lire la suite');
  await expect(num(page)).toHaveValue('1');
  await cliquerSur(page, mot);
  await expect(num(page)).toHaveValue('2');
});

test('liens en plusieurs zones (QuadPoints) : seules les zones répondent, une seule étape au clavier', async ({ page }) => {
  await ouvrirSuite(page);
  await cliquerSur(page, page.locator('.pdf-texte span', { hasText: 'entre deux' }));   // dans le rectangle, hors des zones
  await expect(num(page)).toHaveValue('1');
  expect(await page.locator('.pdf-lien').evaluateAll(l => l.map(e => e.tabIndex))).toEqual([0, -1]);
  await expect(page.getByRole('button', { name: 'Aller à la page visée' })).toHaveCount(1);
  const b = await page.locator('.pdf-lien').nth(1).boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);            // survol : repéré, adresse en info-bulle
  await expect(page.locator('.pdf-feuille')).toHaveClass(/pdf-sur-lien/);
  await expect(page.locator('.pdf-feuille')).toHaveAttribute('title', 'Aller à la page visée');
  await expect(page.locator('.pdf-lien').nth(1)).toHaveClass(/pdf-lien-survol/);
  await cliquerSur(page, page.locator('.pdf-lien').nth(1));                 // bande vide : 2e zone
  await expect(num(page)).toHaveValue('2');
});

test('liens : une annotation posée dessus passe devant ; au clavier, actifs avec Sélection seulement', async ({ page }) => {
  await ouvrirSuite(page);
  const zone = page.locator('.pdf-lien').nth(1), b = await zone.boundingBox();
  await page.keyboard.press('r');                                           // Caviarder : zone noire sur la 2e zone du lien
  await page.mouse.move(b.x + 5, b.y + 5); await page.mouse.down();
  await page.mouse.move(b.x + b.width - 5, b.y + b.height - 5, { steps: 5 }); await page.mouse.up();
  await expect(page.locator('.pdf-annot[data-type="caviar"]')).toHaveCount(1);
  await page.keyboard.press('v');
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await expect(page.locator('.pdf-contour')).toHaveCount(1);                // la zone noire est sélectionnée
  await expect(num(page)).toHaveValue('1');                                 // le lien n'est pas suivi
  // Chromium n'émet pas de « click » après un appui sur une annotation ; d'autres navigateurs le peuvent : simulé ici
  await page.locator('.pdf-annot[data-type="caviar"]').evaluate((g, [x, y]) => {
    g.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x, clientY: y }));   // au point de l'appui réel précédent
  }, [b.x + b.width / 2, b.y + b.height / 2]);
  await page.waitForTimeout(300);
  await expect(num(page)).toHaveValue('1');
  await page.keyboard.press('Escape');
  await page.keyboard.press('d');                                           // Dessin : le lien n'est plus atteignable
  const bouton = page.locator('.pdf-lien').first();
  await bouton.evaluate(e => e.focus());
  expect(await bouton.evaluate(e => document.activeElement === e)).toBe(false);
  await page.keyboard.press('v');
  await bouton.focus();
  await page.keyboard.press('Enter');
  await expect(num(page)).toHaveValue('2');
});
