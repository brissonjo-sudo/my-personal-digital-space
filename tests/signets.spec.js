// Module PDF — signets (signets.js) : sommaire du PDF dans le panneau Pages.
'use strict';

const { test, expect, ouvrirApp } = require('./aide');
const P = require('@cantoo/pdf-lib');

test.beforeEach(async ({ page }) => { await ouvrirApp(page); });

const bouton = (page, nom) => page.getByRole('button', { name: nom, exact: true });
const zone = page => page.locator('#pdf-signets');

// n pages ; signets : [titre, action, enfants?], action = numéro de page (1-based) ou adresse web
async function pdf(n, signets) {
  const doc = await P.PDFDocument.create(), ctx = doc.context;
  const pp = Array.from({ length: n }, () => doc.addPage([595, 842]));
  if (signets) {
    const racine = ctx.obj({ Type: 'Outlines' }), refRacine = ctx.register(racine);
    const niveau = (liste, parent, refParent) => {
      const refs = liste.map(([titre, action, enfants]) => {
        const o = ctx.obj({ Title: P.PDFHexString.fromText(titre), Parent: refParent });
        if (typeof action === 'number') o.set(P.PDFName.of('Dest'), ctx.obj([pp[action - 1].ref, 'Fit']));
        else o.set(P.PDFName.of('A'), ctx.obj({ S: 'URI', URI: P.PDFString.of(action) }));
        const ref = ctx.register(o);
        if (enfants) niveau(enfants, o, ref);
        return [o, ref];
      });
      refs.forEach(([o], i) => {
        if (i > 0) o.set(P.PDFName.of('Prev'), refs[i - 1][1]);
        if (i < refs.length - 1) o.set(P.PDFName.of('Next'), refs[i + 1][1]);
      });
      parent.set(P.PDFName.of('First'), refs[0][1]);
      parent.set(P.PDFName.of('Last'), refs[refs.length - 1][1]);
      parent.set(P.PDFName.of('Count'), ctx.obj(refs.length));
    };
    niveau(signets, racine, refRacine);
    doc.catalog.set(P.PDFName.of('Outlines'), refRacine);
  }
  return Buffer.from(await doc.save());
}
const SOMMAIRE = [['Introduction', 1], ['Chapitre 2', 2, [['Section 2.1', 3]]], ['Site', 'https://exemple.fr/'], ['Piège', 'javascript:alert(1)'], ['FTP', 'ftp://exemple.fr/x']];

async function ouvrir(page, fichiers) {
  await page.evaluate(() => { location.hash = '#/pdf'; });
  await page.locator('#pdf-fichier').setInputFiles(fichiers.map(([name, buffer]) => ({ name, mimeType: 'application/pdf', buffer })));
  await expect(page.locator('#pdf-canvas')).toBeVisible();
}

test('signets : arbre affiché, un clic mène à la page, suivie après suppression ; page retirée signalée', async ({ page }) => {
  await ouvrir(page, [['sommaire.pdf', await pdf(3, SOMMAIRE)]]);
  await expect(zone(page)).toBeVisible();
  await expect(zone(page)).toHaveAttribute('open', '');
  const liste = page.locator('#pdf-signets-liste');
  expect(await liste.locator('.pdf-signet').allTextContents()).toEqual(['Introduction', 'Chapitre 2', 'Section 2.1', 'Site', 'Piège', 'FTP']);
  await expect(liste.locator('li li .pdf-signet')).toHaveText(['Section 2.1']);    // sous-niveau imbriqué
  await liste.getByRole('button', { name: 'Section 2.1' }).click();
  await expect(page.locator('#pdf-num')).toHaveValue('3');
  await page.locator('.pdf-mini[data-page="2"]').click();
  await bouton(page, 'Supprimer').click();                                  // la page 2 est retirée
  await liste.getByRole('button', { name: 'Section 2.1' }).click();         // la page 3 est maintenant la 2e
  await expect(page.locator('#pdf-num')).toHaveValue('2');
  await liste.getByRole('button', { name: 'Chapitre 2' }).click();          // vers la page retirée
  await expect(page.locator('#pdf-etat')).toContainText('n\'est pas dans le document');
  await expect(page.locator('#pdf-num')).toHaveValue('2');
});

test('signets web : http(s) en nouvel onglet sans référent, javascript: et ftp: en simple texte', async ({ page }) => {
  await ouvrir(page, [['sommaire.pdf', await pdf(3, SOMMAIRE)]]);
  const liste = page.locator('#pdf-signets-liste');
  const site = liste.getByRole('link', { name: 'Site' });
  expect(await site.evaluate(a => [a.getAttribute('href'), a.target, a.rel])).toEqual(['https://exemple.fr/', '_blank', 'noopener noreferrer']);
  const piege = liste.locator('.pdf-signet', { hasText: 'Piège' });
  expect(await piege.evaluate(e => e.tagName)).toBe('SPAN');
  expect(await liste.locator('.pdf-signet', { hasText: 'FTP' }).evaluate(e => e.tagName)).toBe('SPAN');   // laissé passer par PDF.js, refusé ici
  await expect(liste.locator('a')).toHaveCount(1);
});

test('signets : masqués sans sommaire et après « Fermer » ; plusieurs fichiers : un sommaire par fichier', async ({ page }) => {
  await ouvrir(page, [['sans.pdf', await pdf(2)]]);
  await expect(page.locator('.pdf-mini')).toHaveCount(2);
  await expect(zone(page)).toBeHidden();
  await ouvrir(page, [['un.pdf', await pdf(2, [['Un', 2]])], ['sans.pdf', await pdf(1)], ['deux.pdf', await pdf(2, [['Deux', 2]])]]);
  await expect(page.locator('.pdf-mini')).toHaveCount(5);
  const liste = page.locator('#pdf-signets-liste');
  await expect(liste.locator('.pdf-signets-fichier')).toHaveText(['un.pdf', 'deux.pdf']);
  await liste.getByRole('button', { name: 'Deux' }).click();                // 2e page de deux.pdf : 5e du document
  await expect(page.locator('#pdf-num')).toHaveValue('5');
  await liste.getByRole('button', { name: 'Un' }).click();
  await expect(page.locator('#pdf-num')).toHaveValue('2');
  page.once('dialog', d => d.accept());                                     // fichiers réunis : document modifié, fermeture confirmée
  await page.locator('#pdf-fermer').click();
  await expect(zone(page)).toBeHidden();
  await expect(liste.locator('li')).toHaveCount(0);
});
