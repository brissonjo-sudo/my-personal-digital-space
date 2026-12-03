// Module PDF — gestion des pages : chaque action est vérifiée sur le PDF EXPORTÉ (intercepté au
// téléchargement puis relu avec PDF.js : nombre de pages, ordre, rotation).
'use strict';

const fs = require('fs');
const { test, expect, ouvrirApp } = require('./aide');
const { pdfChiffre, pdfChiffreAes256 } = require('./pdf-chiffre');
const P = require('@cantoo/pdf-lib');

test.use({ launchOptions: { args: ['--js-flags=--expose-gc'] } });   // gc() : test de libération des octets
test.beforeEach(async ({ page }) => { await ouvrirApp(page); });

const bouton = (page, nom) => page.getByRole('button', { name: nom, exact: true });
const mini = (page, n) => page.locator(`.pdf-mini[data-page="${n}"]`);
const coche = (page, n) => page.getByLabel(`Sélectionner la page ${n}`);

// Envoie un PDF dont la page k porte le texte « <préfixe> k »
async function ouvrirDoc(page, nom, n, prefixe = 'Page') {
  await page.evaluate(({ nom, n, prefixe }) => MPDS.envoyer(Fab.pdf(nom, Array.from({ length: n }, (_, i) =>
    [{ t: prefixe + ' ' + (i + 1), x: 72, y: 700, taille: 48, gras: true }])), 'pdf'), { nom, n, prefixe });
  await expect(page.locator('#pdf-canvas')).toBeVisible();
  await expect(page.locator('.pdf-mini')).toHaveCount(n);
}
// Texte et rotation de chaque page d'un PDF (octets), lus par PDF.js
const lire = (page, octets) => page.evaluate(async o => {
  const d = await (await MPDS.pdfjs.ouvrir(new Uint8Array(o).buffer)).promise, sortie = [];
  for (let i = 1; i <= d.numPages; i++) {
    const p = await d.getPage(i);
    sortie.push({ texte: (await p.getTextContent()).items.map(x => x.str).join(''), rotation: p.rotate });
  }
  return sortie;
}, [...octets]);
// Clique sur un bouton qui télécharge un PDF ; renvoie son nom et son contenu relu
async function exporter(page, nomBouton) {
  const [dl] = await Promise.all([page.waitForEvent('download'), bouton(page, nomBouton).click()]);
  const octets = fs.readFileSync(await dl.path());
  expect(octets.subarray(0, 5).toString()).toBe('%PDF-');
  return { nom: dl.suggestedFilename(), pages: await lire(page, octets) };
}
const textes = r => r.pages.map(p => p.texte);
const rotations = r => r.pages.map(p => p.rotation);

test('actions désactivées sans document, activées avec', async ({ page }) => {
  await page.evaluate(() => { location.hash = '#/pdf'; });
  for (const n of ['Pivoter à gauche', 'Pivoter à droite', 'Monter la page', 'Descendre la page', 'Supprimer', 'Extraire la sélection', 'Enregistrer le PDF']) {
    await expect(bouton(page, n), n).toBeDisabled();
  }
  await expect(bouton(page, 'Fusionner des PDF')).toBeEnabled();            // le mode peut être activé d'abord
  await expect(page.locator('#pdf-modif')).toHaveText('');
  await ouvrirDoc(page, 'a.pdf', 3);
  for (const n of ['Pivoter à gauche', 'Pivoter à droite', 'Descendre la page', 'Supprimer', 'Fusionner des PDF', 'Enregistrer le PDF']) {
    await expect(bouton(page, n), n).toBeEnabled();
  }
  await expect(bouton(page, 'Monter la page')).toBeDisabled();          // page 1
  await expect(bouton(page, 'Extraire la sélection')).toBeDisabled();   // rien de coché
  await expect(page.locator('#pdf-modif')).toHaveText('');
  await expect(page.getByRole('toolbar', { name: 'Actions sur les pages' })).toBeVisible();
});

test('pivoter : page courante, puis sélection ; affichage et export', async ({ page }) => {
  await ouvrirDoc(page, 'rot.pdf', 3);
  const dims = () => page.evaluate(() => { const c = document.getElementById('pdf-canvas'); return c.width > c.height ? 'paysage' : 'portrait'; });
  expect(await dims()).toBe('portrait');
  await bouton(page, 'Pivoter à droite').click();
  await expect.poll(dims).toBe('paysage');                                  // la visionneuse applique la rotation
  await expect(page.locator('#pdf-modif')).toHaveText('● Modifications non enregistrées');
  await page.waitForTimeout(300);
  await expect.poll(() => page.evaluate(() => { const c = document.querySelector('.pdf-mini[data-page="1"] canvas'); return c.width > c.height; })).toBe(true);   // miniature aussi
  expect(rotations(await exporter(page, 'Enregistrer le PDF'))).toEqual([90, 0, 0]);

  await coche(page, 2).check(); await coche(page, 3).check();               // la sélection prime sur la page courante
  await bouton(page, 'Pivoter à gauche').click();                           // 0 − 90 = 270
  expect(rotations(await exporter(page, 'Enregistrer le PDF'))).toEqual([90, 270, 270]);
  await bouton(page, 'Pivoter à droite').click();                           // 270 + 90 = retour à 0
  expect(rotations(await exporter(page, 'Enregistrer le PDF'))).toEqual([90, 0, 0]);
});

test('supprimer : page courante, sélection, jamais la dernière', async ({ page }) => {
  await ouvrirDoc(page, 'sup.pdf', 4);
  await page.keyboard.press('ArrowRight');                                  // page 2
  await bouton(page, 'Supprimer').click();
  await expect(page.locator('.pdf-mini')).toHaveCount(3);
  await expect(page.locator('#pdf-nb')).toHaveText('3 pages');
  await expect(page.locator('#pdf-num')).toHaveValue('2');                  // la page suivante prend la place
  expect(textes(await exporter(page, 'Enregistrer le PDF'))).toEqual(['Page 1', 'Page 3', 'Page 4']);

  await coche(page, 1).check(); await coche(page, 3).check();
  await bouton(page, 'Supprimer').click();
  expect(textes(await exporter(page, 'Enregistrer le PDF'))).toEqual(['Page 3']);
  await expect(page.locator('#pdf-nb')).toHaveText('1 page');
  await expect(bouton(page, 'Supprimer')).toBeDisabled();                   // dernière page
  await expect(bouton(page, 'Supprimer')).toHaveAttribute('title', /toutes les pages/);
  await expect(bouton(page, 'Enregistrer le PDF')).toBeEnabled();
});

test('supprimer toute la sélection est interdit (bouton inactif)', async ({ page }) => {
  await ouvrirDoc(page, 'tout.pdf', 2);
  await coche(page, 1).check(); await coche(page, 2).check();
  await expect(bouton(page, 'Supprimer')).toBeDisabled();
  await coche(page, 2).uncheck();
  await expect(bouton(page, 'Supprimer')).toBeEnabled();
});

test('réordonner : boutons monter / descendre (clavier)', async ({ page }) => {
  await ouvrirDoc(page, 'ordre.pdf', 3);
  await bouton(page, 'Descendre la page').focus();
  await page.keyboard.press('Enter');                                       // page 1 → position 2
  await expect(page.locator('#pdf-num')).toHaveValue('2');                  // la page courante suit son déplacement
  await expect(bouton(page, 'Descendre la page')).toBeFocused();
  await page.keyboard.press('Enter');                                       // → position 3
  await expect(bouton(page, 'Descendre la page')).toBeDisabled();
  await expect(page.locator('#pdf-modif')).toHaveText('● Modifications non enregistrées');
  expect(textes(await exporter(page, 'Enregistrer le PDF'))).toEqual(['Page 2', 'Page 3', 'Page 1']);
  await bouton(page, 'Monter la page').click();
  expect(textes(await exporter(page, 'Enregistrer le PDF'))).toEqual(['Page 2', 'Page 1', 'Page 3']);
});

test('réordonner : glisser-déposer des miniatures', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1500 });                // pas de défilement du panneau sous le pointeur
  await ouvrirDoc(page, 'dnd.pdf', 3);
  await mini(page, 3).dragTo(mini(page, 1));                                // la page 3 prend la place de la page 1
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.pdf-mini')].map(b => b.dataset.page).join())).toBe('1,2,3');
  expect(textes(await exporter(page, 'Enregistrer le PDF'))).toEqual(['Page 3', 'Page 1', 'Page 2']);
  await expect(page.locator('.pdf-module')).not.toHaveClass(/pdf-survol/);  // pas pris pour un dépôt de fichier
  await expect(page.locator('#pdf-etat')).not.toHaveClass(/pdf-erreur/);
  await mini(page, 1).dragTo(mini(page, 3));
  expect(textes(await exporter(page, 'Enregistrer le PDF'))).toEqual(['Page 1', 'Page 2', 'Page 3']);
});

test('fusionner un à un : bouton à libellé visible dans l\'en-tête (téléphone compris), deux ajouts de suite', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await ouvrirDoc(page, 'a.pdf', 1, 'Alpha');
  const fusionner = page.locator('.pdf-entete').getByRole('button', { name: 'Fusionner des PDF', exact: true });
  await expect(fusionner).toHaveText('Fusionner des PDF');                  // libellé écrit, pas seulement un nom accessible
  await expect(fusionner).toBeInViewport({ ratio: 1 });                     // sans défiler
  await fusionner.click();
  const ajouter = bouton(page, 'Ajouter des PDF');
  await expect(ajouter).toBeInViewport({ ratio: 1 });
  for (const [k, nom] of ['Beta', 'Gamma'].entries()) {
    const b = await page.evaluate(nom => Fab.pdf(nom, [[{ t: nom, x: 72, y: 700, taille: 48 }]]).arrayBuffer().then(ab => [...new Uint8Array(ab)]), nom);
    const [choix] = await Promise.all([page.waitForEvent('filechooser'), ajouter.click()]);
    await choix.setFiles({ name: nom + '.pdf', mimeType: 'application/pdf', buffer: Buffer.from(b) });
    await expect(page.locator('.pdf-mini')).toHaveCount(k + 2);
  }
  expect(textes(await exporter(page, 'Enregistrer le PDF'))).toEqual(['Alpha 1', 'Beta', 'Gamma']);
});

test('fusionner : les pages ajoutées vont à la fin, un fichier refusé laisse le document intact', async ({ page }) => {
  await ouvrirDoc(page, 'a.pdf', 2, 'Alpha');
  const b = await page.evaluate(() => Fab.pdf('b.pdf', [[{ t: 'Beta 1', x: 72, y: 700, taille: 48 }], [{ t: 'Beta 2', x: 72, y: 700, taille: 48 }], [{ t: 'Beta 3', x: 72, y: 700, taille: 48 }]]).arrayBuffer().then(ab => [...new Uint8Array(ab)]));
  await page.locator('#pdf-ajout').setInputFiles({ name: 'b.pdf', mimeType: 'application/pdf', buffer: Buffer.from(b) });
  await expect(page.locator('.pdf-mini')).toHaveCount(5);
  await expect(page.locator('#pdf-nb')).toHaveText('5 pages');
  await expect(page.locator('#pdf-etat')).toContainText('3 pages ajoutées depuis « b.pdf »');
  await expect(page.locator('#pdf-nom')).toHaveText('a.pdf');
  await mini(page, 4).click();                                              // la page ajoutée s'affiche
  await expect(page.locator('#pdf-num')).toHaveValue('4');
  await bouton(page, 'Pivoter à droite').click();                           // action sur une page du 2e document
  const r = await exporter(page, 'Enregistrer le PDF');
  expect(r.nom).toBe('a (modifié).pdf');
  expect(textes(r)).toEqual(['Alpha 1', 'Alpha 2', 'Beta 1', 'Beta 2', 'Beta 3']);
  expect(rotations(r)).toEqual([0, 0, 0, 90, 0]);
  await page.locator('#pdf-ajout').setInputFiles({ name: 'x.pdf', mimeType: 'application/pdf', buffer: Buffer.from('pas un pdf') });
  await expect(page.locator('#pdf-etat')).toContainText('n\'est pas un PDF');   // refus : le document reste intact
  await expect(page.locator('.pdf-mini')).toHaveCount(5);
});

test('fusionner plusieurs PDF d\'un coup : ordre du choix gardé, un fichier refusé nommé sans bloquer les autres', async ({ page }) => {
  await ouvrirDoc(page, 'a.pdf', 1, 'Alpha');
  const pdf = (nom, prefixe, n) => page.evaluate(({ nom, prefixe, n }) => Fab.pdf(nom, Array.from({ length: n }, (_, i) =>
    [{ t: prefixe + ' ' + (i + 1), x: 72, y: 700, taille: 48 }])).arrayBuffer().then(ab => [...new Uint8Array(ab)]), { nom, prefixe, n });
  const fichier = async (nom, prefixe, n) => ({ name: nom, mimeType: 'application/pdf', buffer: Buffer.from(await pdf(nom, prefixe, n)) });
  // c.pdf (1 page) est le plus court à lire : un traitement en parallèle le placerait avant b.pdf
  await page.locator('#pdf-ajout').setInputFiles([await fichier('b.pdf', 'Beta', 3),
    { name: 'faux.pdf', mimeType: 'application/pdf', buffer: Buffer.from('pas un pdf') },
    { name: 'casse.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\nrien') },
    await fichier('c.pdf', 'Gamma', 1)]);
  const etat = page.locator('#pdf-etat');
  await expect(etat).toContainText('4 pages ajoutées depuis 2 fichiers.');
  await expect(etat).toContainText('« faux.pdf » n\'est pas un PDF.');
  await expect(etat).toContainText('« casse.pdf » : Ce PDF est corrompu ou illisible.');
  await expect(etat).toHaveAttribute('role', 'alert');
  await expect(page.locator('.pdf-mini')).toHaveCount(5);
  await expect(page.locator('#pdf-nom')).toHaveText('a.pdf');
  expect(textes(await exporter(page, 'Enregistrer le PDF'))).toEqual(['Alpha 1', 'Beta 1', 'Beta 2', 'Beta 3', 'Gamma 1']);

  // deux ajouts rapprochés (le second lancé avant la fin du premier) : pas de mélange
  await page.evaluate(() => {
    const champ = document.getElementById('pdf-ajout');
    const choisir = fichiers => { const dt = new DataTransfer(); fichiers.forEach(f => dt.items.add(f)); champ.files = dt.files; champ.dispatchEvent(new Event('change')); };
    choisir([Fab.pdf('d.pdf', Array.from({ length: 4 }, (_, i) => [{ t: 'Delta ' + (i + 1), x: 72, y: 700, taille: 48 }]))]);
    choisir([Fab.pdf('e.pdf', [[{ t: 'Epsilon 1', x: 72, y: 700, taille: 48 }]])]);
  });
  await expect(page.locator('.pdf-mini')).toHaveCount(10);
  await expect(etat).toContainText('1 page ajoutée depuis « e.pdf »');
  expect(textes(await exporter(page, 'Enregistrer le PDF')).slice(5)).toEqual(['Delta 1', 'Delta 2', 'Delta 3', 'Delta 4', 'Epsilon 1']);
});

test('ajout en attente quand un autre document est ouvert : rien n\'arrive dans le nouveau', async ({ page }) => {
  await ouvrirDoc(page, 'a.pdf', 1, 'Alpha');
  await page.evaluate(() => {
    // « lent.pdf » ne se lit qu'au signal : l'ajout suivant reste en file pendant l'ouverture d'un autre document
    const lireOctets = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = function () {
      return this.name === 'lent.pdf' ? new Promise(r => { window.__lacher = () => r(lireOctets.call(this)); }) : lireOctets.call(this);
    };
    window.__choisir = fichiers => {
      const champ = document.getElementById('pdf-ajout'), dt = new DataTransfer();
      fichiers.forEach(f => dt.items.add(f)); champ.files = dt.files; champ.dispatchEvent(new Event('change'));
    };
    __choisir([Fab.pdf('lent.pdf', [[{ t: 'Lent', x: 72, y: 700 }]])]);
    __choisir([Fab.pdf('attente.pdf', [[{ t: 'Attente', x: 72, y: 700 }]])]);
  });
  await page.evaluate(() => MPDS.envoyer(Fab.pdf('neuf.pdf', [[{ t: 'Neuf 1', x: 72, y: 700, taille: 48 }], [{ t: 'Neuf 2', x: 72, y: 700, taille: 48 }]]), 'pdf'));
  await expect(page.locator('#pdf-nom')).toHaveText('neuf.pdf');
  await page.evaluate(() => {
    __lacher();
    __choisir([Fab.pdf('fin.pdf', [[{ t: 'Fin', x: 72, y: 700, taille: 48 }]])]);   // passe après les deux en attente
  });
  await expect(page.locator('#pdf-etat')).toContainText('depuis « fin.pdf »');
  expect(textes(await exporter(page, 'Enregistrer le PDF'))).toEqual(['Neuf 1', 'Neuf 2', 'Fin']);
});

// ---- Mode fusion (fusion.js) ----
const modeFusion = page => bouton(page, 'Fusionner des PDF');
// Dépose des PDF sur le module, un événement par groupe : [[['a.pdf', 2]], [['b.pdf', 1]]] → « a 1 », « a 2 », puis « b 1 »
const deposer = (page, ...depots) => page.evaluate(depots => {
  for (const specs of depots) {
    const dt = new DataTransfer();
    for (const [nom, n] of specs) {
      dt.items.add(n ? Fab.pdf(nom, Array.from({ length: n }, (_, i) => [{ t: nom.replace('.pdf', '') + ' ' + (i + 1), x: 72, y: 700, taille: 48 }]))
        : new File(['pas un pdf'], nom));
    }
    document.querySelector('.pdf-module').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }
}, depots);
// Les fichiers nommés « lent… » ne se lisent qu'au signal __lacher()
const retenirLents = page => page.evaluate(() => {
  const lireOctets = File.prototype.arrayBuffer, feu = new Promise(r => { window.__lacher = r; });
  File.prototype.arrayBuffer = function () { return this.name.startsWith('lent') ? feu.then(() => lireOctets.call(this)) : lireOctets.call(this); };
});
const lots = page => page.locator('.pdf-lot').evaluateAll(l => l.map(e => e.querySelector('.pdf-lot-nom').textContent + ':' + e.querySelectorAll('.pdf-mini').length));

test('mode fusion : PDF glissés à la chaîne sans attendre, document vide compris ; un fichier refusé ne bloque rien', async ({ page }) => {
  await page.evaluate(() => { location.hash = '#/pdf'; });
  await expect(modeFusion(page)).toHaveAttribute('aria-pressed', 'false');
  await modeFusion(page).click();                                           // possible sans document
  await expect(modeFusion(page)).toHaveAttribute('aria-pressed', 'true');
  const dialogues = [];
  page.on('dialog', d => { dialogues.push(d.message()); d.accept(); });
  await retenirLents(page);
  // le premier s'ouvre encore quand les autres arrivent : aucun ne l'annule
  await deposer(page, [['lent.pdf', 2]], [['faux.pdf', 0]], [['b.pdf', 1], ['c.pdf', 1]], [['d.pdf', 1]]);
  await expect(page.locator('#pdf-etat')).toContainText('Chargement de « lent.pdf »');
  await page.evaluate(() => __lacher());
  await expect(page.locator('.pdf-mini')).toHaveCount(5);
  await expect(page.locator('#pdf-etat')).toContainText('1 page ajoutée depuis « d.pdf »');
  expect(await lots(page)).toEqual(['lent.pdf:2', 'b.pdf:1', 'c.pdf:1', 'd.pdf:1']);
  await expect(page.locator('#pdf-num')).toHaveValue('5');                  // le dernier ajouté est à l'écran
  expect(textes(await exporter(page, 'Enregistrer le PDF'))).toEqual(['lent 1', 'lent 2', 'b 1', 'c 1', 'd 1']);
  expect(dialogues).toEqual([]);

  await modeFusion(page).click();                                           // mode coupé : glisser remplace, comme avant
  await expect(modeFusion(page)).toHaveAttribute('aria-pressed', 'false');
  await deposer(page, [['seul.pdf', 1]]);
  await expect(page.locator('#pdf-nom')).toHaveText('seul.pdf');
  await expect(page.locator('.pdf-mini')).toHaveCount(1);
});

test('mode fusion : activé pendant l\'ouverture d\'un document, le PDF glissé s\'y ajoute ; le premier illisible laisse la place', async ({ page }) => {
  await page.evaluate(() => { location.hash = '#/pdf'; });
  await retenirLents(page);
  await deposer(page, [['lent.pdf', 1]]);                                   // hors mode : ouverture en cours
  await modeFusion(page).click();
  await deposer(page, [['b.pdf', 1]]);
  await page.evaluate(() => __lacher());
  await expect(page.locator('.pdf-mini')).toHaveCount(2);
  expect(await lots(page)).toEqual(['lent.pdf:1', 'b.pdf:1']);

  await modeFusion(page).click();
  page.on('dialog', d => d.accept());                                       // fusion non enregistrée : on la quitte
  await page.goto('about:blank');
  await ouvrirApp(page);
  await page.evaluate(() => { location.hash = '#/pdf'; });
  await modeFusion(page).click();
  await deposer(page, [['faux.pdf', 0]], [['x.pdf', 1]], [['y.pdf', 1]]);
  await expect(page.locator('.pdf-mini')).toHaveCount(2);
  await expect(page.locator('#pdf-nom')).toHaveText('x.pdf');
});

test('mode fusion : un document ouvert exprès annule les PDF encore en attente', async ({ page }) => {
  await page.evaluate(() => { location.hash = '#/pdf'; });
  await modeFusion(page).click();
  await retenirLents(page);
  await deposer(page, [['lent.pdf', 1]], [['attente.pdf', 1]]);
  await page.evaluate(() => MPDS.envoyer(Fab.pdf('neuf.pdf', [[{ t: 'neuf 1', x: 72, y: 700, taille: 48 }]]), 'pdf'));
  await expect(page.locator('#pdf-nom')).toHaveText('neuf.pdf');
  await page.evaluate(() => __lacher());
  await deposer(page, [['fin.pdf', 1]]);                                    // passe après ceux en attente
  await expect(page.locator('#pdf-etat')).toContainText('depuis « fin.pdf »');
  expect(textes(await exporter(page, 'Enregistrer le PDF'))).toEqual(['neuf 1', 'fin 1']);
});

test('mode fusion : ordre des fichiers (flèches, titre glissé) et des pages, sur de petites miniatures', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 1000 });
  await ouvrirDoc(page, 'a.pdf', 2, 'a');
  const largeur = () => page.locator('.pdf-mini canvas').first().evaluate(e => e.getBoundingClientRect().width);
  const avant = { mini: await largeur(), panneau: (await page.locator('.pdf-pages').boundingBox()).width };
  await modeFusion(page).click();
  await deposer(page, [['<b>.pdf', 3]], [['c.pdf', 1]]);
  await expect(page.locator('.pdf-mini')).toHaveCount(6);
  expect(await lots(page)).toEqual(['a.pdf:2', '<b>.pdf:3', 'c.pdf:1']);    // nom de fichier écrit en texte
  expect(await largeur()).toBeLessThan(avant.mini * 0.6);
  expect((await page.locator('.pdf-pages').boundingBox()).width).toBeGreaterThan(avant.panneau * 2);
  await expect(page.locator('#pdf-canvas')).toBeInViewport();               // l'aperçu reste à côté

  // flèches : le fichier entier se déplace, le focus le suit (bout de liste : l'autre flèche)
  await expect(bouton(page, 'Placer « a.pdf » avant')).toBeDisabled();
  await expect(bouton(page, 'Placer « c.pdf » après')).toBeDisabled();
  await bouton(page, 'Placer « a.pdf » après').focus();
  await page.keyboard.press('Enter');
  expect(await lots(page)).toEqual(['<b>.pdf:3', 'a.pdf:2', 'c.pdf:1']);
  await expect(bouton(page, 'Placer « a.pdf » après')).toBeFocused();
  await page.keyboard.press('Enter');
  expect(await lots(page)).toEqual(['<b>.pdf:3', 'c.pdf:1', 'a.pdf:2']);
  await expect(bouton(page, 'Placer « a.pdf » avant')).toBeFocused();
  await expect(page.locator('#pdf-num')).toHaveValue('5');                  // sa première page est affichée
  await expect(page.getByRole('group', { name: 'Fichier 3 sur 3 : a.pdf', exact: true })).toBeVisible();

  // titre glissé sur un autre fichier : il prend sa place, dans les deux sens, même lâché sur une miniature
  const titre = n => page.locator('.pdf-lot-nom').nth(n);
  await titre(2).dragTo(mini(page, 2));
  expect(await lots(page)).toEqual(['a.pdf:2', '<b>.pdf:3', 'c.pdf:1']);
  await titre(0).dragTo(titre(1));
  expect(await lots(page)).toEqual(['<b>.pdf:3', 'a.pdf:2', 'c.pdf:1']);
  await expect(page.locator('.pdf-cible, .pdf-glisse')).toHaveCount(0);

  // page glissée chez un autre fichier : elle le coupe en deux lots, chacun déplaçable
  await mini(page, 6).dragTo(mini(page, 2));
  expect(await lots(page)).toEqual(['<b>.pdf:1', 'c.pdf:1', '<b>.pdf:2', 'a.pdf:2']);
  expect(textes(await exporter(page, 'Enregistrer le PDF'))).toEqual(['<b> 1', 'c 1', '<b> 2', '<b> 3', 'a 1', 'a 2']);
  await bouton(page, 'Placer « c.pdf » avant').click();                     // les deux moitiés se rejoignent
  expect(await lots(page)).toEqual(['c.pdf:1', '<b>.pdf:3', 'a.pdf:2']);
  await expect(page.locator('#pdf-modif')).toHaveText('● Modifications non enregistrées');
  expect(textes(await exporter(page, 'Enregistrer le PDF'))).toEqual(['c 1', '<b> 1', '<b> 2', '<b> 3', 'a 1', 'a 2']);

  await modeFusion(page).click();                                           // retour au panneau habituel, ordre gardé
  await expect(page.locator('.pdf-lot')).toHaveCount(0);
  await expect(page.locator('.pdf-mini')).toHaveCount(6);
  expect(await largeur()).toBe(avant.mini);
  await expect(bouton(page, 'Ajouter des PDF')).toBeHidden();
});

test('mode fusion : un fichier glissé après un déplacement interrompu est ajouté, pas pris pour ce déplacement', async ({ page }) => {
  await ouvrirDoc(page, 'a.pdf', 1, 'a');
  await modeFusion(page).click();
  await deposer(page, [['b.pdf', 1]]);
  await expect(page.locator('.pdf-lot')).toHaveCount(2);
  await page.evaluate(() => {   // dragstart sans dragend, puis un fichier lâché sur l'autre lot
    document.querySelector('.pdf-lot-tete').dispatchEvent(new DragEvent('dragstart', { dataTransfer: new DataTransfer(), bubbles: true }));
    const dt = new DataTransfer();
    dt.items.add(Fab.pdf('c.pdf', [[{ t: 'c 1', x: 72, y: 700, taille: 48 }]]));
    document.querySelectorAll('.pdf-lot')[1].dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  });
  await expect(page.locator('.pdf-lot')).toHaveCount(3);
  expect(await lots(page)).toEqual(['a.pdf:1', 'b.pdf:1', 'c.pdf:1']);
});

test('mode fusion sur téléphone : planche avant le document, dans sa propre zone de défilement', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await ouvrirDoc(page, 'a.pdf', 40, 'a');
  await modeFusion(page).click();
  await deposer(page, [['b.pdf', 1]]);
  await expect(page.locator('.pdf-mini')).toHaveCount(41);
  const m = await page.evaluate(() => {
    const p = document.getElementById('pdf-miniatures');
    return { pages: document.querySelector('.pdf-pages').getBoundingClientRect().top, scene: document.getElementById('pdf-scene').getBoundingClientRect().top,
      haut: p.clientHeight, contenu: p.scrollHeight, ecran: innerHeight, deborde: document.documentElement.scrollWidth - innerWidth, debordePanneau: p.scrollWidth - p.clientWidth };
  });
  expect(m.pages).toBeLessThan(m.scene);
  expect(m.haut).toBeLessThanOrEqual(m.ecran * 0.6 + 1);                    // toutes les miniatures ne sont pas dessinées d'un coup
  expect(m.contenu).toBeGreaterThan(m.haut);
  expect(m.deborde).toBeLessThanOrEqual(0);
  expect(m.debordePanneau).toBeLessThanOrEqual(0);
  await bouton(page, 'Placer « b.pdf » avant').click();                     // sans glisser
  expect(await lots(page)).toEqual(['b.pdf:1', 'a.pdf:40']);
});

test('extraire : seulement les pages cochées, dans l\'ordre affiché ; le document n\'est pas modifié', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1500 });                // les 5 miniatures visibles : le glisser-déposer a besoin des deux cibles
  await ouvrirDoc(page, 'gros.pdf', 5);
  await expect(bouton(page, 'Extraire la sélection')).toBeDisabled();
  await coche(page, 4).check(); await coche(page, 2).check();
  await expect(bouton(page, 'Extraire la sélection')).toBeEnabled();
  const r = await exporter(page, 'Extraire la sélection');
  expect(r.nom).toBe('gros (extrait).pdf');
  expect(textes(r)).toEqual(['Page 2', 'Page 4']);
  await expect(page.locator('.pdf-mini')).toHaveCount(5);
  await expect(page.locator('#pdf-modif')).toHaveText('');                  // l'extraction ne modifie pas le document
  await mini(page, 4).dragTo(mini(page, 1));                                // et suit l'ordre affiché
  expect(textes(await exporter(page, 'Extraire la sélection'))).toEqual(['Page 4', 'Page 2']);
  await coche(page, 1).uncheck(); await coche(page, 3).uncheck();           // décocher tout désactive à nouveau
  await expect(bouton(page, 'Extraire la sélection')).toBeDisabled();
});

test('indicateur de modifications : apparaît, disparaît à l\'enregistrement ; garde-fou à l\'ouverture', async ({ page }) => {
  await ouvrirDoc(page, 'un.pdf', 2);
  const indic = page.locator('#pdf-modif');
  await expect(indic).toHaveText('');
  await bouton(page, 'Pivoter à droite').click();
  await expect(indic).toHaveText('● Modifications non enregistrées');
  const dialogues = [];
  page.on('dialog', d => { dialogues.push(d.message()); d.dismiss(); });
  await page.evaluate(() => MPDS.envoyer(Fab.pdf('deux.pdf', [[{ t: 'Autre', x: 72, y: 700 }]]), 'pdf'));
  await expect.poll(() => dialogues.length).toBe(1);                        // refusé : le travail en cours n'est pas perdu
  expect(dialogues[0]).toContain('Des modifications ne sont pas enregistrées');
  await expect(page.locator('#pdf-nom')).toHaveText('un.pdf');
  await exporter(page, 'Enregistrer le PDF');
  await expect(indic).toHaveText('');
  await expect(page.locator('#pdf-etat')).toContainText('« un (modifié).pdf » enregistré');
  await bouton(page, 'Pivoter à gauche').click();
  page.removeAllListeners('dialog');
  page.on('dialog', d => d.accept());
  await page.evaluate(() => MPDS.envoyer(Fab.pdf('trois.pdf', [[{ t: 'Nouveau', x: 72, y: 700 }]]), 'pdf'));
  await expect(page.locator('#pdf-nom')).toHaveText('trois.pdf');
  await expect(page.locator('.pdf-mini')).toHaveCount(1);
  await expect(indic).toHaveText('');
});

test('PDF chiffré (mot de passe propriétaire seulement) : pivoter, fusionner, enregistrer, relire', async ({ page }) => {
  await page.evaluate(o => MPDS.envoyer(new File([new Uint8Array(o)], 'cerfa.pdf'), 'pdf'), [...pdfChiffre(['Cerfa un', 'Cerfa deux'], 'rc4_128')]);
  await expect(page.locator('#pdf-canvas')).toBeVisible();
  await bouton(page, 'Pivoter à droite').click();
  await page.locator('#pdf-ajout').setInputFiles({ name: 'cerfa2.pdf', mimeType: 'application/pdf', buffer: pdfChiffre(['AES'], 'aes_128') });
  await expect(page.locator('.pdf-mini')).toHaveCount(3);
  const r = await exporter(page, 'Enregistrer le PDF');
  expect(r.pages).toEqual([{ texte: 'Cerfa un', rotation: 90 }, { texte: 'Cerfa deux', rotation: 0 }, { texte: 'AES', rotation: 0 }]);
});

test('échec du chargement de la bibliothèque : message clair, modèle intact, nouvel essai possible', async ({ page }) => {
  await ouvrirDoc(page, 'e.pdf', 2);
  await bouton(page, 'Pivoter à droite').click();
  await page.route('**/__npm__/@cantoo/**', route => route.abort());
  await bouton(page, 'Enregistrer le PDF').click();
  await expect(page.locator('#pdf-etat')).toContainText('L\'export a échoué');
  await expect(page.locator('#pdf-etat')).toContainText('composant d\'écriture PDF est inaccessible');
  await expect(page.locator('#pdf-etat')).toHaveAttribute('role', 'alert');
  await expect(bouton(page, 'Enregistrer le PDF')).toBeEnabled();
  await expect(page.locator('#pdf-modif')).toHaveText('● Modifications non enregistrées');
  await page.unroute('**/__npm__/@cantoo/**');
  expect(rotations(await exporter(page, 'Enregistrer le PDF'))).toEqual([90, 0]);   // l'échec n'a pas été mémorisé
});

test('échec de l\'export : message, aucun téléchargement, boutons rendus', async ({ page }) => {
  await ouvrirDoc(page, 'f.pdf', 2);
  await page.evaluate(() => MPDS.chargerScript(MPDS.pdfExport.URL_LIB));
  await page.evaluate(() => { PDFLib.PDFDocument.create = () => { throw new Error('mémoire insuffisante'); }; });
  let telecharge = false;
  page.on('download', () => { telecharge = true; });
  await bouton(page, 'Enregistrer le PDF').click();
  await expect(page.locator('#pdf-etat')).toContainText('L\'export a échoué : mémoire insuffisante');
  await expect(bouton(page, 'Enregistrer le PDF')).toBeEnabled();
  expect(telecharge).toBe(false);
});

// Revue PR #2 : copyPages recopiait toute page visée par un lien ou un widget, même supprimée
test('une page supprimée ne reste pas dans le fichier, même visée par un lien ou un champ', async ({ page }) => {
  const P = require('@cantoo/pdf-lib');
  const doc = await P.PDFDocument.create(), ctx = doc.context, f = await doc.embedFont(P.StandardFonts.Helvetica);
  const pp = ['Garde un', 'Garde deux', 'SECRET'].map(t => { const p = doc.addPage([595, 842]); p.drawText(t, { x: 72, y: 700, size: 24, font: f }); return p; });
  const lien = (p, y, cible, action) => p.node.addAnnot(ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [72, y, 200, y + 20],
    ...(action ? { A: { S: 'GoTo', D: [cible.ref, 'Fit'] } } : { Dest: [cible.ref, 'Fit'] }) })));
  lien(pp[0], 640, pp[2]); lien(pp[0], 600, pp[2], true); lien(pp[0], 560, pp[1]);   // sommaire : vers la page retirée et vers une gardée
  // note (hors formulaire) dont /P vise la page retirée : chemin générique, sans aplatissement
  pp[0].node.addAnnot(ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Text', Rect: [400, 700, 420, 720], Contents: P.PDFString.of('note'), P: pp[2].ref })));
  const champ = doc.getForm().createTextField('reference');                         // même champ sur les pages 1 et 3 (/Kids)
  champ.setText('Valeur'); champ.addToPage(pp[0], { x: 72, y: 500, width: 200, height: 20 }); champ.addToPage(pp[2], { x: 72, y: 500, width: 200, height: 20 });
  await page.evaluate(o => MPDS.envoyer(new File([new Uint8Array(o)], 'sommaire.pdf'), 'pdf'), [...await doc.save()]);
  await expect(page.locator('.pdf-mini')).toHaveCount(3);
  await mini(page, 3).click();
  await bouton(page, 'Supprimer').click();
  await expect(page.locator('.pdf-mini')).toHaveCount(2);

  const [dl] = await Promise.all([page.waitForEvent('download'), bouton(page, 'Enregistrer le PDF').click()]);
  const octets = fs.readFileSync(await dl.path());
  const sortie = await P.PDFDocument.load(octets);
  const objets = sortie.context.enumerateIndirectObjects().map(([, o]) => o);
  const flux = objets.filter(o => o instanceof P.PDFRawStream).map(o => Buffer.from(P.decodePDFRawStream(o).decode()).toString('latin1')).join('\n');
  expect(flux).not.toMatch(/SECRET|534543524554/i);   // ni en clair ni en hexadécimal (encodage de drawText)
  const TYPE = P.PDFName.of('Type');
  expect(objets.filter(o => o instanceof P.PDFDict && String(o.get(TYPE)) === '/Page')).toHaveLength(2);   // aucun doublon de page
  // le lien vers la page gardée vise bien la page 2 du fichier exporté
  const dest = sortie.getPage(0).node.Annots().asArray().map(r => sortie.context.lookup(r)).map(a => a.lookup(P.PDFName.of('Dest'))).filter(Boolean);
  expect(dest).toHaveLength(1);
  expect(dest[0].get(0)).toBe(sortie.getPage(1).ref);
  expect(textes({ pages: await lire(page, octets) }).join(' ')).toContain('Valeur');   // valeur du champ aplatie
});

// Vrai pour chaque page où pdf-lib a dessiné (aplatissement) : il enveloppe alors /Contents dans un tableau (q … Q + ajout)
const dessinees = async o => { const P = require('@cantoo/pdf-lib'), d = await P.PDFDocument.load(o);
  return d.getPages().map(p => p.node.Contents() instanceof P.PDFArray); };
test('une modification faite pendant l\'export n\'est pas perdue : l\'indicateur reste allumé', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1500 });
  await ouvrirDoc(page, 'lent.pdf', 2);
  let liberer;
  const bloque = new Promise(r => { liberer = r; });
  await page.route('**/pdf-lib.min.js', async r => { await bloque; await r.continue(); });   // premier export : bibliothèque lente
  const telechargement = page.waitForEvent('download');
  await bouton(page, 'Enregistrer le PDF').click();
  await expect(page.locator('#pdf-etat')).toContainText('Préparation');
  await page.keyboard.press('h');                                           // surligneur sur la page affichée
  const c = await page.locator('#pdf-canvas').boundingBox();
  await page.mouse.move(c.x + 50, c.y + 50); await page.mouse.down(); await page.mouse.move(c.x + 200, c.y + 90, { steps: 5 }); await page.mouse.up();
  await expect(page.locator('.pdf-calque [data-type="surlig"]')).toHaveCount(1);
  await mini(page, 2).dragTo(mini(page, 1));                                // réordonné pendant l'export
  liberer();
  const octets = fs.readFileSync(await (await telechargement).path());
  expect(textes({ pages: await lire(page, octets) })).toEqual(['Page 1', 'Page 2']);   // état au moment du clic
  expect(await dessinees(octets)).toEqual([false, false]);                  // le surlignage n'y est pas non plus
  await expect(page.locator('#pdf-modif')).toHaveText('● Modifications non enregistrées');
  const [dl] = await Promise.all([page.waitForEvent('download'), bouton(page, 'Enregistrer le PDF').click()]);
  const apres = fs.readFileSync(await dl.path());
  expect(textes({ pages: await lire(page, apres) })).toEqual(['Page 2', 'Page 1']);   // le travail fait pendant l'export est bien là
  expect(await dessinees(apres)).toEqual([false, true]);
  await expect(page.locator('#pdf-modif')).toHaveText('');
});

// Revue PR #2 n° 8 : Cerfa récent, AES-256 (R6), flux d'objets et chaînes de champ chiffrées
test('PDF chiffré AES-256 (propriétaire seul) : champ lu, modifié, exporté', async ({ page }) => {
  const octets = await pdfChiffreAes256('Texte chiffre AES', 'dossier.numero', 'Valeur chiffree 42');
  expect(octets.toString('latin1')).not.toContain('Valeur chiffree');   // vraiment chiffré
  await page.evaluate(o => MPDS.envoyer(new File([new Uint8Array(o)], 'cerfa-aes.pdf'), 'pdf'), [...octets]);
  await expect(page.locator('#pdf-canvas')).toBeVisible();
  const champ = page.getByLabel('dossier.numero', { exact: true });
  await expect(champ).toHaveValue('Valeur chiffree 42');
  await champ.fill('Modifiee 43');
  await bouton(page, 'Pivoter à droite').click();
  const r = await exporter(page, 'Enregistrer le PDF');
  expect(rotations(r)).toEqual([90]);
  expect(r.pages[0].texte).toContain('Texte chiffre AES');
  expect(r.pages[0].texte).toContain('Modifiee 43');
});

// Revue PR #2 n° 5 : pivoter pendant le premier rendu de la miniature
test('miniature pivotée pendant son premier rendu : redessinée à la bonne rotation', async ({ page }) => {
  await page.evaluate(() => {   // le premier rendu de miniature (petit canvas) attend un feu vert
    const feu = new Promise(r => { window.__vert = r; });
    let retenu = false;
    const ombre = (o, nom, v) => Object.defineProperty(o, nom, { value: v });
    const ouvrir = MPDS.pdfjs.ouvrir;
    MPDS.pdfjs.ouvrir = async (...a) => {
      const t = await ouvrir(...a), p0 = t.promise;
      ombre(t, 'promise', p0.then(d => {
        const getPage = d.getPage.bind(d);
        d.getPage = n => getPage(n).then(pg => {
          const render = pg.render.bind(pg);
          pg.render = args => {
            const tache = render(args);
            if (!retenu && args.canvasContext.canvas.width < 400) { retenu = window.__retenu = true; const pr = tache.promise; ombre(tache, 'promise', feu.then(() => pr)); }
            return tache;
          };
          return pg;
        });
        return d;
      }));
      return t;
    };
  });
  await ouvrirDoc(page, 'm.pdf', 1);
  await page.waitForFunction(() => window.__retenu);
  await bouton(page, 'Pivoter à droite').click();
  await page.evaluate(() => window.__vert());
  await page.waitForFunction(() => { const c = document.querySelector('.pdf-mini canvas'); return c && c.width > c.height; }, null, { timeout: 5000 });
});

// ---- Fermer, tout (dé)sélectionner, liseuse par défaut ----
test('fermer : retour à l\'écran vide ; garde-fou des modifications ; rouvrir ensuite', async ({ page }) => {
  await ouvrirDoc(page, 'a.pdf', 2);
  await bouton(page, 'Pivoter à droite').click();
  const dialogues = [];
  page.on('dialog', d => { dialogues.push(d.message()); d.dismiss(); });
  await bouton(page, 'Fermer').click();
  await expect.poll(() => dialogues.length).toBe(1);                        // refusé : le travail en cours reste
  expect(dialogues[0]).toContain('Fermer le document et les perdre');
  await expect(page.locator('#pdf-nom')).toHaveText('a.pdf');
  await expect(page.locator('.pdf-mini')).toHaveCount(2);
  page.removeAllListeners('dialog');
  page.on('dialog', d => d.accept());
  await bouton(page, 'Fermer').click();
  await expect(page.locator('.pdf-module')).toHaveAttribute('data-etat', 'vide');
  await expect(page.locator('#pdf-vide')).toBeFocused();
  await expect(page.locator('.pdf-mini')).toHaveCount(0);
  await expect(page.locator('#pdf-canvas')).toHaveCount(0);
  await expect(page.locator('#pdf-outils')).toBeHidden();
  await expect(bouton(page, 'Fermer')).toBeHidden();
  await expect(bouton(page, 'Enregistrer le PDF')).toBeDisabled();
  await expect(page.locator('#pdf-modif')).toHaveText('');
  await ouvrirDoc(page, 'b.pdf', 1);
  await expect(page.locator('#pdf-nom')).toHaveText('b.pdf');
  expect(textes(await exporter(page, 'Enregistrer le PDF'))).toEqual(['Page 1']);
});

test('fermer en mode fusion : l\'ajout en cours et les PDF en attente n\'arrivent pas ; le mode reste actif', async ({ page }) => {
  await page.evaluate(() => { location.hash = '#/pdf'; });
  await modeFusion(page).click();
  await deposer(page, [['a.pdf', 2]]);
  await expect(page.locator('.pdf-mini')).toHaveCount(2);
  await retenirLents(page);
  await deposer(page, [['lent.pdf', 1]], [['attente.pdf', 1]]);
  await expect(page.locator('#pdf-etat')).toContainText('Ajout de « lent.pdf »');
  page.on('dialog', d => d.accept());
  await bouton(page, 'Fermer').click();
  await expect(page.locator('.pdf-module')).toHaveAttribute('data-etat', 'vide');
  await page.evaluate(() => __lacher());
  await page.waitForTimeout(500);                                          // laisse finir la lecture abandonnée
  await expect(page.locator('.pdf-mini')).toHaveCount(0);                  // rien n'arrive dans l'écran vide
  await expect(page.locator('#pdf-etat')).toHaveText('');
  await deposer(page, [['b.pdf', 1]]);                                      // nouvelle série
  await expect(page.locator('#pdf-nom')).toHaveText('b.pdf');
  await deposer(page, [['c.pdf', 1]]);                                      // passe après l'ajout abandonné
  await expect(page.locator('#pdf-etat')).toContainText('depuis « c.pdf »');
  await expect(modeFusion(page)).toHaveAttribute('aria-pressed', 'true');
  expect(await lots(page)).toEqual(['b.pdf:1', 'c.pdf:1']);
});

test('tout sélectionner, tout désélectionner : cases, boutons, focus, extraire', async ({ page }) => {
  await page.evaluate(() => { location.hash = '#/pdf'; });
  await expect(bouton(page, 'Tout sélectionner')).toBeDisabled();
  await expect(bouton(page, 'Tout désélectionner')).toBeDisabled();
  await ouvrirDoc(page, 'a.pdf', 3);
  await expect(bouton(page, 'Tout désélectionner')).toBeDisabled();
  await bouton(page, 'Tout sélectionner').click();
  for (const n of [1, 2, 3]) await expect(coche(page, n)).toBeChecked();
  await expect(bouton(page, 'Tout sélectionner')).toBeDisabled();
  await expect(bouton(page, 'Tout désélectionner')).toBeFocused();
  await expect(bouton(page, 'Supprimer')).toBeDisabled();                    // toutes les pages visées
  expect(textes(await exporter(page, 'Extraire la sélection'))).toEqual(['Page 1', 'Page 2', 'Page 3']);
  await coche(page, 2).uncheck();
  await expect(bouton(page, 'Tout sélectionner')).toBeEnabled();
  await bouton(page, 'Tout désélectionner').click();
  for (const n of [1, 2, 3]) await expect(coche(page, n)).not.toBeChecked();
  await expect(bouton(page, 'Tout sélectionner')).toBeFocused();
  await expect(bouton(page, 'Extraire la sélection')).toBeDisabled();
  await expect(page.locator('#pdf-modif')).toHaveText('');                  // cocher n'est pas modifier
});

test('liseuse par défaut : PDF ouverts depuis l\'explorateur (launchQueue), plusieurs réunis', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'launchQueue', { value: { setConsumer(f) { window.__lancer = f; } } }));   // Chromium a le sien, en lecture seule
  await ouvrirApp(page);
  await page.evaluate(() => __lancer({ files: ['x.pdf', 'y.pdf'].map(nom => ({ getFile: async () => Fab.pdf(nom, [[{ t: nom, x: 72, y: 700, taille: 48 }]]) })) }));
  await expect(page).toHaveURL(/#\/pdf$/);
  await expect(page.locator('#pdf-nom')).toHaveText('x.pdf');
  await expect(page.locator('.pdf-mini')).toHaveCount(2);
  expect(textes(await exporter(page, 'Enregistrer le PDF'))).toEqual(['x.pdf', 'y.pdf']);
});

// ---- Imprimer (impression.js) ----
// Remplace la fenêtre d'impression : relève ce qui serait imprimé (feuilles, images, pixels sombres par image)
const intercepterImpression = page => page.evaluate(() => {
  window.__impressions = [];
  window.print = () => {
    const sombres = i => {
      const cv = document.createElement('canvas'); cv.width = i.naturalWidth; cv.height = i.naturalHeight;
      const c = cv.getContext('2d'); c.drawImage(i, 0, 0);
      const d = c.getImageData(0, 0, cv.width, cv.height).data; let n = 0;
      for (let k = 0; k < d.length; k += 4) if (d[k] < 100) n++;
      return n;
    };
    window.__impressions.push({
      titre: document.title, classe: document.documentElement.classList.contains('pdf-imprime'),
      feuilles: [...document.querySelectorAll('#pdf-impression .pdf-impression-feuille')].map(f => [f.style.width, f.style.height, f.style.getPropertyValue('page')]),
      images: [...document.querySelectorAll('#pdf-impression img')].map(i => [i.naturalWidth, i.naturalHeight, sombres(i)]),
      regles: document.getElementById('pdf-impression-pages').textContent,
    });
  };
});

test('imprimer : le document tel qu\'enregistré, une feuille par page à sa taille ; tout est rangé après', async ({ page }) => {
  await page.evaluate(() => { location.hash = '#/pdf'; });
  await expect(bouton(page, 'Imprimer')).toBeDisabled();
  await ouvrirDoc(page, 'Rapport.pdf', 2);
  const titre = await page.title();
  await bouton(page, 'Pivoter à droite').click();                            // page 1 en paysage
  await intercepterImpression(page);
  await bouton(page, 'Imprimer').click();
  await expect(page.locator('#pdf-etat')).toContainText('« Rapport.pdf » envoyé à l\'impression.');
  const [imp] = await page.evaluate(() => __impressions);
  expect(imp.titre).toBe('Rapport');                                         // nom proposé par « Enregistrer au format PDF »
  expect(imp.classe).toBe(true);
  // A4 (595 × 842 pt) ; hauteur de feuille 0,5 mm sous celle de la page (pas de page blanche par arrondi)
  expect(imp.feuilles).toEqual([['297mm', '209.4mm', 'pdf-page-0'], ['209.9mm', '296.5mm', 'pdf-page-1']]);
  expect(imp.regles).toBe('@page pdf-page-0 { size: 297.0mm 209.9mm; margin: 0; }\n@page pdf-page-1 { size: 209.9mm 297.0mm; margin: 0; }');
  expect(imp.images.map(([l, h]) => [l, h])).toEqual([[2338, 1652], [1652, 2338]]);   // 200 ppp
  for (const [, , n] of imp.images) expect(n).toBeGreaterThan(1000);        // le texte de la page est là
  await page.emulateMedia({ media: 'print' });                               // à l'impression : les pages seules
  await expect(page.locator('#pdf-impression')).toBeVisible();
  await expect(page.locator('.pdf-module')).toBeHidden();
  await page.emulateMedia({ media: 'screen' });
  await expect(page.locator('#pdf-impression')).toBeHidden();                // à l'écran : rien ne change
  await page.emulateMedia({ media: null });                                  // sinon page.pdf garderait « screen »
  // Impression réelle de Chromium (page.pdf) : autant de feuilles que de pages, chacune à la taille de sa page ;
  // elle se termine par « afterprint », qui range tout
  const imprime = await page.pdf({ preferCSSPageSize: true });
  expect(await page.evaluate(async o => {
    const d = await (await MPDS.pdfjs.ouvrir(new Uint8Array(o).buffer)).promise, r = [];
    for (let i = 1; i <= d.numPages; i++) { const v = (await d.getPage(i)).getViewport({ scale: 1 }); r.push([Math.round(v.width), Math.round(v.height)]); }
    return r;
  }, [...imprime])).toEqual([[842, 595], [595, 842]]);
  await expect(page.locator('#pdf-impression')).toHaveCount(0);
  await expect(page.locator('#pdf-impression-pages')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.classList.contains('pdf-imprime'))).toBe(false);
  expect(await page.title()).toBe(titre);
  await expect(page.locator('#pdf-modif')).toHaveText('● Modifications non enregistrées');   // imprimer n'est pas enregistrer
});

test('imprimer : Ctrl+P imprime le document, même depuis un champ ; sans document, le navigateur garde Ctrl+P', async ({ page }) => {
  await page.evaluate(() => { location.hash = '#/pdf'; });
  await intercepterImpression(page);
  await page.locator('#pdf-vide').focus();
  await page.keyboard.press('Control+p');                                    // aucun document : rien d'intercepté
  expect(await page.evaluate(() => __impressions.length)).toBe(0);
  await ouvrirDoc(page, 'a.pdf', 1);
  await page.locator('#pdf-scene').focus();
  await page.keyboard.press('Control+p');
  await expect(page.locator('#pdf-etat')).toContainText('« a.pdf » envoyé à l\'impression.');
  await page.evaluate(() => dispatchEvent(new Event('afterprint')));
  await page.locator('#pdf-num').focus();                                    // champ du numéro de page
  await page.keyboard.press('Control+p');
  await expect.poll(() => page.evaluate(() => __impressions.length)).toBe(2);
  expect(await page.evaluate(() => __impressions.map(i => i.images.length))).toEqual([1, 1]);
});

// Une page A4, deux carrés noirs dessinés par des annotations : à gauche « imprimer, ne pas afficher » (F = Print | NoView),
// à droite « afficher, ne pas imprimer » (F = 0)
async function pdfDrapeaux() {
  const doc = await P.PDFDocument.create(), ctx = doc.context, p = doc.addPage([595, 842]);
  const ap = ctx.register(ctx.stream('0 0 0 rg 0 0 100 100 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 100] }));
  for (const [x, F] of [[50, 4 | 32], [445, 0]]) {
    p.node.addAnnot(ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Square', Rect: [x, 400, x + 100, 500], F, AP: { N: ap } })));
  }
  return [...await doc.save()];
}

test('imprimer : les annotations du PDF suivent leurs règles d\'impression (à imprimer présente, écran seulement absente)', async ({ page }) => {
  await page.evaluate(o => MPDS.envoyer(new File([new Uint8Array(o)], 'drapeaux.pdf'), 'pdf'), await pdfDrapeaux());
  await expect(page.locator('#pdf-canvas')).toBeVisible();
  await intercepterImpression(page);
  await bouton(page, 'Imprimer').click();
  await expect(page.locator('#pdf-etat')).toContainText('envoyé à l\'impression.');
  // pixels sombres de chaque moitié de l'image imprimée (zone restée en place : « afterprint » n'a pas eu lieu)
  const [gauche, droite] = await page.locator('#pdf-impression img').evaluate(i => {
    const cv = document.createElement('canvas'); cv.width = i.naturalWidth; cv.height = i.naturalHeight;
    const c = cv.getContext('2d'); c.drawImage(i, 0, 0);
    const moitie = x => { const d = c.getImageData(x, 0, cv.width / 2, cv.height).data; let n = 0; for (let k = 0; k < d.length; k += 4) if (d[k] < 100) n++; return n; };
    return [moitie(0), moitie(cv.width / 2)];
  });
  expect(gauche).toBeGreaterThan(50000);                                    // carré de 100 pt à 200 ppp : ≈ 77 000 px
  expect(droite).toBe(0);
});

test('imprimer : « Fermer » pendant la préparation abandonne l\'impression ; rien ne reste', async ({ page }) => {
  await page.evaluate(() => { location.hash = '#/pdf'; });
  await ouvrirDoc(page, 'a.pdf', 2);
  await intercepterImpression(page);
  // le rendu d'impression attend un signal du test (PDF.js relit le document à imprimer : getPage retenu)
  await page.evaluate(() => {
    window.__attente = new Promise(ok => { window.__libre = ok; });
    const ouvrir = MPDS.pdfjs.ouvrir;
    MPDS.pdfjs.ouvrir = async (...a) => {
      const t = await ouvrir(...a);   // tâche de chargement PDF.js
      return { promise: t.promise.then(d => { const g = d.getPage.bind(d); d.getPage = async i => { await __attente; return g(i); }; return d; }) };
    };
  });
  await bouton(page, 'Imprimer').click();
  await expect(page.locator('#pdf-etat')).toContainText('Préparation de l\'impression');
  await page.locator('#pdf-fermer').click();
  await expect(page.locator('.pdf-module')).toHaveAttribute('data-etat', 'vide');
  await page.evaluate(() => __libre());
  await page.waitForTimeout(1000);
  expect(await page.evaluate(() => __impressions.length)).toBe(0);
  await expect(page.locator('#pdf-impression')).toHaveCount(0);
  await expect(page.locator('#pdf-etat')).toHaveText('');
  expect(await page.evaluate(() => document.documentElement.classList.contains('pdf-imprime'))).toBe(false);
});

// ---- Fusion tronquée, focus clavier, source sans page ----
test('fusion en cours : un fichier refusé ou une ouverture annulée ne tronque pas la fusion', async ({ page }) => {
  await page.evaluate(() => { location.hash = '#/pdf'; });
  await retenirLents(page);
  await deposer(page, [['base.pdf', 1], ['b.pdf', 1], ['lent.pdf', 1]]);     // ouvre base, ajoute b puis lent
  await expect(page.locator('#pdf-etat')).toContainText('Ajout de « lent.pdf »');
  await deposer(page, [['notes.txt', 0]]);                                   // refusé : le document n'est pas remplacé
  await expect(page.locator('#pdf-etat')).toContainText('n\'est pas un PDF');
  const dialogues = [];
  page.on('dialog', d => { dialogues.push(d.message()); d.dismiss(); });
  await deposer(page, [['autre.pdf', 1]]);                                   // modifications à garder : ouverture refusée
  await expect.poll(() => dialogues.length).toBe(1);
  await page.evaluate(() => __lacher());
  await expect(page.locator('.pdf-mini')).toHaveCount(3);
  await expect(page.locator('#pdf-etat')).toContainText('2 pages ajoutées depuis 2 fichiers');
  expect(textes(await exporter(page, 'Enregistrer le PDF'))).toEqual(['base 1', 'b 1', 'lent 1']);
});

test('focus clavier : il reste dans la barre après Enregistrer, Imprimer, Extraire, Supprimer, Monter', async ({ page }) => {
  await ouvrirDoc(page, 'foc.pdf', 3);
  const telecharger = async nom => {
    await bouton(page, nom).focus();
    await Promise.all([page.waitForEvent('download'), page.keyboard.press('Enter')]);
    await expect(page.locator('#pdf-etat')).toContainText('« ');
  };
  await telecharger('Enregistrer le PDF');
  await expect(bouton(page, 'Enregistrer le PDF')).toBeFocused();
  await coche(page, 1).check();
  await telecharger('Extraire la sélection');
  await expect(bouton(page, 'Extraire la sélection')).toBeFocused();
  await intercepterImpression(page);
  await bouton(page, 'Imprimer').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#pdf-etat')).toContainText('envoyé à l\'impression');
  await expect(bouton(page, 'Imprimer')).toBeFocused();
  await coche(page, 1).uncheck();
  // bout de liste : le bouton cliqué se désactive, le focus passe au voisin actif
  await bouton(page, 'Descendre la page').click();                           // page 2
  await bouton(page, 'Monter la page').focus();
  await page.keyboard.press('Enter');                                        // page 1 : « Monter » inactif
  await expect(bouton(page, 'Monter la page')).toBeDisabled();
  await expect(bouton(page, 'Descendre la page')).toBeFocused();
  await bouton(page, 'Supprimer').focus();
  await page.keyboard.press('Enter');
  await bouton(page, 'Supprimer').focus();
  await page.keyboard.press('Enter');                                        // reste une page : « Supprimer » inactif
  await expect(page.locator('#pdf-nb')).toHaveText('1 page');
  await expect(bouton(page, 'Supprimer')).toBeDisabled();
  await expect(bouton(page, 'Pivoter à droite')).toBeFocused();
});

test('supprimer toutes les pages d\'un fichier ajouté : sa source est retirée, « Sans perte » redevient possible', async ({ page }) => {
  await ouvrirDoc(page, 'a.pdf', 2);
  await modeFusion(page).click();
  await deposer(page, [['b.pdf', 1]]);
  await expect(page.locator('.pdf-mini')).toHaveCount(3);
  await coche(page, 1).check(); await coche(page, 2).check();               // les deux pages de a.pdf
  await bouton(page, 'Supprimer').click();
  await expect(page.locator('.pdf-mini')).toHaveCount(1);
  await bouton(page, 'Compresser').click();
  await bouton(page, 'Calculer').click();
  await expect(page.locator('#pdf-comp-image')).toBeVisible({ timeout: 30000 });
  await expect(page.locator('#pdf-comp-sans-perte')).toContainText('Sans perte');
  await expect(page.locator('#pdf-comp-sans-perte')).not.toContainText('indisponible');
  expect(textes(await exporter(page, 'Enregistrer le PDF'))).toEqual(['b 1']);
});

test('focus clavier : le repli ne tombe jamais sur « Supprimer » ; Entrée répétée ne détruit rien', async ({ page }) => {
  await ouvrirDoc(page, 'f6.pdf', 3);
  await bouton(page, 'Descendre la page').focus();
  await page.keyboard.press('Enter'); await page.keyboard.press('Enter');   // bas de liste : « Descendre » inactif
  await expect(bouton(page, 'Descendre la page')).toBeDisabled();
  await expect(bouton(page, 'Monter la page')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#pdf-nb')).toHaveText('3 pages');
  page.on('dialog', d => d.accept());                                        // remplacer le document modifié
  await ouvrirDoc(page, 'f7.pdf', 4);
  for (let i = 0; i < 3; i++) await bouton(page, 'Descendre la page').click();   // page 4
  await bouton(page, 'Monter la page').focus();
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => document.activeElement.id)).not.toBe('pdf-act-supprimer');
  }
  await expect(page.locator('#pdf-nb')).toHaveText('4 pages');
});

test('Ctrl+P : le focus reste sur le bouton de la barre qui l\'avait, ou dans le champ de page', async ({ page }) => {
  await ouvrirDoc(page, 'a.pdf', 2);
  await intercepterImpression(page);
  await bouton(page, 'Pivoter à gauche').focus();
  await page.keyboard.press('Control+p');
  await expect(page.locator('#pdf-etat')).toContainText('envoyé à l\'impression');
  await expect(bouton(page, 'Pivoter à gauche')).toBeFocused();
  await page.locator('#pdf-num').focus();
  await page.keyboard.press('Control+p');
  await expect.poll(() => page.evaluate(() => __impressions.length)).toBe(2);
  await expect(page.locator('#pdf-num')).toBeFocused();
});

test('fichier dont toutes les pages sont supprimées (annoté) : ses octets sont libérés', async ({ page }) => {
  await page.evaluate(() => {
    window.__refs = {};
    const lireOctets = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = async function () { const o = await lireOctets.call(this); window.__refs[this.name] = new WeakRef(o); return o; };
  });
  await ouvrirDoc(page, 'a.pdf', 1);
  await modeFusion(page).click();
  // chaque rendu pose un nouveau canvas : on marque celui posé quand la page 2 est affichée (un rendu périmé n'est jamais posé)
  await page.evaluate(() => (document.getElementById('pdf-canvas').dataset.num = 'avant', new MutationObserver(() => {
    const cv = document.getElementById('pdf-canvas');
    if (cv && !cv.dataset.num) cv.dataset.num = document.getElementById('pdf-num').value;
  }).observe(document.body, { childList: true, subtree: true })));
  await deposer(page, [['b.pdf', 1]]);
  await expect(page.locator('.pdf-mini')).toHaveCount(2);
  await expect(page.locator('#pdf-num')).toHaveValue('2');                  // b.pdf est à l'écran
  await page.keyboard.press('h');                                           // surligneur : un geste sur sa page
  await expect(page.locator('#pdf-canvas[data-num="2"]')).toBeVisible();          // page 2 dessinée, pas l'ancien canvas
  const c = await page.locator('#pdf-canvas').boundingBox();
  await page.mouse.move(c.x + 50, c.y + 50); await page.mouse.down(); await page.mouse.move(c.x + 200, c.y + 90, { steps: 5 }); await page.mouse.up();
  await expect(page.locator('.pdf-calque [data-type="surlig"]')).toHaveCount(1);
  await coche(page, 2).check();
  await bouton(page, 'Supprimer').click();
  await expect(page.locator('.pdf-mini')).toHaveCount(1);
  await expect.poll(async () => {
    await page.evaluate(() => gc());
    return page.evaluate(() => [!!__refs['a.pdf'].deref(), !!__refs['b.pdf'].deref()]);
  }, { timeout: 15000 }).toEqual([true, false]);
});

test('fichier supprimé pendant la pose de la couche formulaire : aucune erreur dans la page', async ({ page }) => {
  await page.evaluate(() => {
    const ouvrir = MPDS.pdfjs.ouvrir;
    MPDS.pdfjs.ouvrir = async ab => {   // getAnnotations de chaque page retardé : la source disparaît pendant l'attente
      const t = await ouvrir(ab), p = t.promise.then(doc => {
        const gp = doc.getPage.bind(doc);
        doc.getPage = async i => { const pg = await gp(i), ga = pg.getAnnotations.bind(pg); pg.getAnnotations = (...a) => new Promise(r => setTimeout(r, 400)).then(() => ga(...a)); return pg; };
        return doc;
      });
      Object.defineProperty(t, 'promise', { value: p });
      return t;
    };
  });
  await page.evaluate(() => { location.hash = '#/pdf'; });
  await deposer(page, [['a.pdf', 1], ['b.pdf', 1]]);
  await expect(page.locator('.pdf-mini')).toHaveCount(2);
  await page.waitForTimeout(1000);
  await mini(page, 2).click();                                              // affiche b : la pose attend getAnnotations
  await expect(page.locator('#pdf-num')).toHaveValue('2');
  await expect(page.locator('#pdf-canvas')).toBeVisible();
  await bouton(page, 'Supprimer').click();                                  // détruit b pendant l'attente
  await page.waitForTimeout(1200);                                          // un rejet non rattrapé ferait échouer le test (pageerror)
  await expect(page.locator('.pdf-mini')).toHaveCount(1);
});

// ---- Arrivées en attente du mode fusion : seule un remplacement effectif ou Fermer les abandonne ----
// Document modifié, mode fusion : « lent.pdf » se lit (ajout en cours), « b.pdf » attend derrière lui.
async function deuxDepotsEnAttente(page) {
  await ouvrirDoc(page, 'base.pdf', 1);
  await modeFusion(page).click();
  await bouton(page, 'Pivoter à droite').click();                           // modifications à garder : remplacer demande confirmation
  await retenirLents(page);
  await deposer(page, [['lent.pdf', 1]], [['b.pdf', 1]]);
  await expect(page.locator('#pdf-etat')).toContainText('Ajout de « lent.pdf »');
}
test('deux dépôts en attente : « Ouvrir un PDF » refusé ou raté ne fait disparaître aucun des deux', async ({ page }) => {
  await deuxDepotsEnAttente(page);
  const dialogues = [];
  page.on('dialog', d => { dialogues.push(d.message()); d.dismiss(); });
  const octets = await page.evaluate(async () => [...new Uint8Array(await Fab.pdf('x', [[{ t: 'X', x: 72, y: 700 }]]).arrayBuffer())]);
  await page.locator('#pdf-fichier').setInputFiles({ name: 'autre.pdf', mimeType: 'application/pdf', buffer: Buffer.from(octets) });   // refusé
  await expect.poll(() => dialogues.length).toBe(1);
  await page.locator('#pdf-fichier').setInputFiles({ name: 'faux.pdf', mimeType: 'application/pdf', buffer: Buffer.from('pas un pdf') });   // raté
  await expect(page.locator('#pdf-etat')).toContainText('faux.pdf');
  await page.evaluate(() => __lacher());
  await expect(page.locator('.pdf-mini')).toHaveCount(3);
  expect(textes(await exporter(page, 'Enregistrer le PDF'))).toEqual(['Page 1', 'lent 1', 'b 1']);
});

for (const [cas, agir] of [
  ['remplacement accepté', async page => {
    const octets = await page.evaluate(async () => [...new Uint8Array(await Fab.pdf('x', [[{ t: 'X', x: 72, y: 700 }]]).arrayBuffer())]);
    await page.locator('#pdf-fichier').setInputFiles({ name: 'neuf.pdf', mimeType: 'application/pdf', buffer: Buffer.from(octets) });
    await expect(page.locator('#pdf-nom')).toHaveText('neuf.pdf');
  }],
  ['Fermer', async page => { await bouton(page, 'Fermer').click(); await expect(page.locator('#pdf-vide')).toBeVisible(); }],
]) {
  test('deux dépôts en attente : ' + cas + ' les abandonne, sans PDF fantôme', async ({ page }) => {
    await deuxDepotsEnAttente(page);
    page.on('dialog', d => d.accept());
    await agir(page);
    await page.evaluate(() => __lacher());
    await page.waitForTimeout(800);
    await expect(page.locator('.pdf-mini')).toHaveCount(cas === 'Fermer' ? 0 : 1);
    if (cas !== 'Fermer') await expect(page.locator('#pdf-nom')).toHaveText('neuf.pdf');
  });
}

// Chronologie : arrivées déposées avant le remplacement (abandonnées s'il aboutit), après lui (ajoutées au nouveau document)
const octetsPdf = (page, t) => page.evaluate(async t => [...new Uint8Array(await Fab.pdf('x', [[{ t, x: 72, y: 700, taille: 48 }]]).arrayBuffer())], t);
const choisir = async (page, nom) => page.locator('#pdf-fichier').setInputFiles({ name: nom, mimeType: 'application/pdf', buffer: Buffer.from(await octetsPdf(page, nom)) });

test('dépôt hors mode fusion : il remplace le document et abandonne les arrivées en attente', async ({ page }) => {
  await ouvrirDoc(page, 'base.pdf', 1);
  await modeFusion(page).click();
  await retenirLents(page);
  await deposer(page, [['lent.pdf', 1]], [['b.pdf', 1]]);
  await expect(page.locator('#pdf-etat')).toContainText('Ajout de « lent.pdf »');
  await modeFusion(page).click();                                           // mode coupé
  await deposer(page, [['neuf.pdf', 1]]);
  await expect(page.locator('#pdf-nom')).toHaveText('neuf.pdf');
  await page.evaluate(() => __lacher());
  await page.waitForTimeout(800);
  await expect(page.locator('.pdf-mini')).toHaveCount(1);
});

test('« Ouvrir un PDF » (visionneuse vide, mode fusion) : un PDF glissé pendant le chargement s\'y ajoute', async ({ page }) => {
  await page.evaluate(() => { location.hash = '#/pdf'; });
  await modeFusion(page).click();
  await retenirLents(page);
  await choisir(page, 'lent.pdf');
  await expect(page.locator('#pdf-etat')).toContainText('Chargement de « lent.pdf »');
  await deposer(page, [['c.pdf', 1]]);
  await page.evaluate(() => __lacher());
  await expect(page.locator('#pdf-nom')).toHaveText('lent.pdf');
  await expect(page.locator('.pdf-mini')).toHaveCount(2);
});

test('« Ouvrir un PDF » accepté sur un document ouvert : un PDF glissé pendant le chargement s\'ajoute au nouveau', async ({ page }) => {
  await ouvrirDoc(page, 'base.pdf', 1);
  await modeFusion(page).click();
  await retenirLents(page);
  await choisir(page, 'lent.pdf');
  await expect(page.locator('#pdf-etat')).toContainText('Chargement de « lent.pdf »');
  await deposer(page, [['c.pdf', 1]]);
  await page.evaluate(() => __lacher());
  await expect(page.locator('#pdf-nom')).toHaveText('lent.pdf');
  await expect(page.locator('.pdf-mini')).toHaveCount(2);
  await expect(page.locator('#pdf-etat')).toContainText('1 page ajoutée depuis « c.pdf »');
});

test('« Ouvrir un PDF » choisi après deux dépôts en attente : le fichier choisi s\'ouvre, les dépôts d\'avant sont abandonnés', async ({ page }) => {
  await page.evaluate(() => { location.hash = '#/pdf'; });
  await modeFusion(page).click();
  await retenirLents(page);
  await deposer(page, [['lent.pdf', 1]], [['b.pdf', 1]]);
  await expect(page.locator('#pdf-etat')).toContainText('Chargement de « lent.pdf »');
  await page.evaluate(() => {   // le fichier choisi ne se lit qu'après « lent.pdf » : b.pdf passe avant lui s'il n'attend pas
    const lireOctets = File.prototype.arrayBuffer, feu = new Promise(r => { window.__lacher2 = r; });
    File.prototype.arrayBuffer = function () { return this.name === 'xchoisi.pdf' ? feu.then(() => lireOctets.call(this)) : lireOctets.call(this); };
  });
  await choisir(page, 'xchoisi.pdf');
  await page.evaluate(() => __lacher());
  await page.waitForTimeout(500);
  await page.evaluate(() => __lacher2());
  await expect(page.locator('#pdf-nom')).toHaveText('xchoisi.pdf');
  await page.waitForTimeout(800);
  await expect(page.locator('.pdf-mini')).toHaveCount(1);
  await expect(page.locator('#pdf-nom')).toHaveText('xchoisi.pdf');
});

test('deux « Ouvrir un PDF » avec un dépôt entre les deux : le dernier fichier choisi s\'ouvre, le dépôt est abandonné', async ({ page }) => {
  await page.evaluate(() => { location.hash = '#/pdf'; });
  await modeFusion(page).click();
  await page.evaluate(() => {   // lecture de chaque fichier choisi retenue jusqu'à son feu
    const lireOctets = File.prototype.arrayBuffer, feux = {};
    for (const n of ['xun.pdf', 'xdeux.pdf']) feux[n] = new Promise(r => { window['__feu_' + n.slice(0, -4)] = r; });
    File.prototype.arrayBuffer = function () { return feux[this.name] ? feux[this.name].then(() => lireOctets.call(this)) : lireOctets.call(this); };
  });
  await choisir(page, 'xun.pdf');
  await expect(page.locator('#pdf-etat')).toContainText('Chargement de « xun.pdf »');
  await deposer(page, [['c.pdf', 1]]);
  await choisir(page, 'xdeux.pdf');
  await expect(page.locator('#pdf-etat')).toContainText('Chargement de « xdeux.pdf »');
  await page.evaluate(() => __feu_xun());
  await page.waitForTimeout(800);
  await page.evaluate(() => __feu_xdeux());
  await expect(page.locator('#pdf-nom')).toHaveText('xdeux.pdf');
  await page.waitForTimeout(800);
  await expect(page.locator('.pdf-mini')).toHaveCount(1);
  await expect(page.locator('#pdf-nom')).toHaveText('xdeux.pdf');
});
