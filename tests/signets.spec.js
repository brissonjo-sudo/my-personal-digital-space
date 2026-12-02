// Module PDF — signets (signets.js) : sommaire du PDF dans le panneau Pages.
'use strict';

const { test, expect, ouvrirApp } = require('./aide');
const P = require('@cantoo/pdf-lib');

test.beforeEach(async ({ page }) => { await ouvrirApp(page); });

const bouton = (page, nom) => page.getByRole('button', { name: nom, exact: true });
const zone = page => page.locator('#pdf-signets');

// n pages ; signets : [titre, action, enfants?], action = numéro de page (1-based, /Fit), adresse web,
// { page, y } (/XYZ, y en points depuis le bas) ou { nom } (destination nommée, voir noms : { nom: page })
async function pdf(n, signets, noms) {
  const doc = await P.PDFDocument.create(), ctx = doc.context;
  const pp = Array.from({ length: n }, () => doc.addPage([595, 842]));
  if (signets) {
    const racine = ctx.obj({ Type: 'Outlines' }), refRacine = ctx.register(racine);
    const niveau = (liste, parent, refParent) => {
      const refs = liste.map(([titre, action, enfants]) => {
        const o = ctx.obj({ Title: P.PDFHexString.fromText(titre), Parent: refParent });
        if (typeof action === 'number') o.set(P.PDFName.of('Dest'), ctx.obj([pp[action - 1].ref, 'Fit']));
        else if (typeof action === 'string') o.set(P.PDFName.of('A'), ctx.obj({ S: 'URI', URI: P.PDFString.of(action) }));
        else if (action.nom) o.set(P.PDFName.of('Dest'), P.PDFString.of(action.nom));
        else o.set(P.PDFName.of('Dest'), ctx.obj([pp[action.page - 1].ref, 'XYZ', null, action.y, null]));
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
  if (noms) doc.catalog.set(P.PDFName.of('Dests'), ctx.obj(Object.fromEntries(Object.entries(noms).map(([k, p]) => [k, [pp[p - 1].ref, 'Fit']]))));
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

const liste = page => page.locator('#pdf-signets-liste');
const num = page => page.locator('#pdf-num');

test('signets : l\'endroit visé dans la page (/XYZ) arrive en haut de la scène, même sur la page affichée', async ({ page }) => {
  await ouvrir(page, [['xyz.pdf', await pdf(2, [['Milieu', { page: 1, y: 400 }], ['Suite', 2]])]]);
  await liste(page).getByRole('button', { name: 'Milieu' }).click();
  await expect(num(page)).toHaveValue('1');
  const ecart = () => page.evaluate(() => {
    const cv = document.querySelector('#pdf-canvas').getBoundingClientRect(), sc = document.querySelector('#pdf-scene').getBoundingClientRect();
    return Math.abs(cv.top + (842 - 400) * cv.height / 842 - sc.top);   // le point visé, au bord haut de la scène
  });
  await expect.poll(ecart).toBeLessThan(3);
  await liste(page).getByRole('button', { name: 'Suite' }).click();         // /Fit : haut de la page
  await expect(num(page)).toHaveValue('2');
  await expect.poll(() => page.locator('#pdf-scene').evaluate(e => e.scrollTop)).toBe(0);
  await liste(page).getByRole('button', { name: 'Milieu' }).click();        // autre page : rendue puis placée
  await expect(num(page)).toHaveValue('1');
  await expect.poll(ecart).toBeLessThan(3);
});

test('signets sur téléphone : la page visée revient à l\'écran', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await ouvrir(page, [['tel.pdf', await pdf(3, Array.from({ length: 12 }, (_, i) => ['Signet ' + (i + 1), i % 3 + 1]))]]);
  await liste(page).getByRole('button', { name: 'Signet 12' }).click();     // bas du panneau, sous la page
  await expect(num(page)).toHaveValue('3');
  await expect.poll(() => page.locator('#pdf-scene').evaluate(e => e.getBoundingClientRect().top)).toBeGreaterThanOrEqual(0);
  expect(await page.locator('#pdf-scene').evaluate(e => e.getBoundingClientRect().top < innerHeight / 2)).toBe(true);
});

// Destinations nommées retenues jusqu'au signal du test (getDestination de PDF.js)
async function retenirNommees(page) {
  await page.evaluate(() => {
    window.__attente = new Promise((ok, ko) => { window.__libre = ok; window.__rater = ko; });
    const ouvrir = MPDS.pdfjs.ouvrir;
    MPDS.pdfjs.ouvrir = async (...a) => {
      const t = await ouvrir(...a);
      return { promise: t.promise.then(d => { const g = d.getDestination.bind(d); d.getDestination = async n => { await __attente; return g(n); }; return d; }) };
    };
  });
}

test('signets : un clic plus récent ou la fermeture abandonne une destination encore en cours de lecture', async ({ page }) => {
  await page.evaluate(() => { location.hash = '#/pdf'; });
  await retenirNommees(page);
  const octets = await pdf(3, [['Nommé', { nom: 'chap2' }], ['Trois', 3]], { chap2: 2 });
  await ouvrir(page, [['noms.pdf', octets]]);
  await liste(page).getByRole('button', { name: 'Nommé' }).click();         // retenu
  await liste(page).getByRole('button', { name: 'Trois' }).click();
  await expect(num(page)).toHaveValue('3');
  await page.evaluate(() => __libre());
  await page.waitForTimeout(500);
  await expect(num(page)).toHaveValue('3');                                 // le clic le plus récent reste
  await page.evaluate(() => { window.__attente = new Promise((ok, ko) => { window.__libre = ok; window.__rater = ko; }); });
  await liste(page).getByRole('button', { name: 'Nommé' }).click();         // retenu, puis document fermé
  await page.locator('#pdf-fermer').click();
  await expect(page.locator('.pdf-module')).toHaveAttribute('data-etat', 'vide');
  await page.evaluate(() => __rater(new Error('document détruit')));       // lecture en échec, comme sur un document détruit
  await page.waitForTimeout(500);
  await expect(page.locator('#pdf-etat')).toHaveText('');                   // pas d'alerte sur l'écran vidé
  await page.evaluate(() => { window.__attente = Promise.resolve(); });
  await ouvrir(page, [['noms.pdf', octets]]);
  await liste(page).getByRole('button', { name: 'Nommé' }).click();         // destination nommée suivie
  await expect(num(page)).toHaveValue('2');
});

test('signets : un fichier réuni garde son nom même seul à avoir des signets ; ses pages retirées, ses signets aussi', async ({ page }) => {
  await ouvrir(page, [['un.pdf', await pdf(1, [['Un', 1]])], ['sans.pdf', await pdf(2)]]);
  await expect(page.locator('.pdf-mini')).toHaveCount(3);
  await expect(liste(page).locator('.pdf-signets-fichier')).toHaveText(['un.pdf']);
  const signet = await liste(page).getByRole('button', { name: 'Un' }).elementHandle();
  await page.getByRole('button', { name: 'Tout sélectionner', exact: true }).click();   // action sans effet sur les fichiers
  await page.waitForTimeout(300);                                          // une reconstruction est asynchrone
  expect(await signet.evaluate(e => e.isConnected)).toBe(true);           // panneau gardé tel quel (défilement, focus)
  await page.getByRole('button', { name: 'Tout désélectionner', exact: true }).click();
  await page.locator('.pdf-mini[data-page="1"]').click();
  await page.getByRole('button', { name: 'Supprimer', exact: true }).click();   // la seule page de un.pdf
  await expect(page.locator('.pdf-mini')).toHaveCount(2);
  await expect(zone(page)).toBeHidden();
});

test('signets : un long sommaire laisse leur place aux miniatures dans une fenêtre basse', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 600 });
  await ouvrir(page, [['long.pdf', await pdf(3, Array.from({ length: 60 }, (_, i) => ['Signet ' + (i + 1), 1]))]]);
  await expect(liste(page).locator('.pdf-signet')).toHaveCount(60);
  const [mini, panneau, signets] = await page.evaluate(() => ['.pdf-miniatures', '.pdf-pages', '#pdf-signets']
    .map(s => document.querySelector(s).getBoundingClientRect()).map(r => ({ height: r.height, bottom: r.bottom })));
  expect(mini.height).toBeGreaterThan(60);                                  // avant : 8 px
  expect(signets.height).toBeGreaterThan(60);                               // titre et au moins un signet visibles
  expect(signets.height).toBeLessThanOrEqual(panneau.height * 0.4 + 1);
  expect(mini.bottom).toBeLessThanOrEqual(panneau.bottom);                  // rien ne déborde du panneau
  await zone(page).evaluate(e => { e.scrollTop = e.scrollHeight; });         // le titre reste visible en bas de liste
  const [titre, z] = await page.evaluate(() => [document.querySelector('#pdf-signets > summary'), document.querySelector('#pdf-signets')]
    .map(e => e.getBoundingClientRect().top));
  expect(titre).toBeGreaterThan(z - 5);                                     // sans titre collant : 1 500 px plus haut
  await page.setViewportSize({ width: 1366, height: 800 });                // fenêtre ordinaire : 40 % du panneau au plus
  await expect.poll(() => page.evaluate(() => document.querySelector('#pdf-signets').getBoundingClientRect().height /
    document.querySelector('.pdf-pages').getBoundingClientRect().height)).toBeLessThanOrEqual(0.4);
});
