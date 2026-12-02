// Module PDF — caviardage : zones tracées à la main ou posées par recherche ; à l'export, chaque page
// caviardée devient une page neuve ne contenant que son image (zones noircies dans les pixels). Ce qui
// est vérifié est le fichier produit, relu par PDF.js et pdf-lib : texte, annotations, métadonnées, pixels.
'use strict';

const fs = require('fs');
const { test, expect, ouvrirApp } = require('./aide');

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1300, height: 1300 });
  await ouvrirApp(page);
});

const bouton = (page, nom) => page.getByRole('button', { name: nom, exact: true });
const pret = page => page.waitForFunction(() => {
  const s = document.querySelector('.pdf-calque'), z = parseFloat(document.getElementById('pdf-zoom').textContent) / 100;
  return s && Math.abs(s.getBoundingClientRect().width - s.viewBox.baseVal.width * z) < 3;
});
// Affiche le document ouvert à 100 % : 1 point = 1 pixel
async function cent(page) {
  await pret(page);
  while (parseInt(await page.locator('#pdf-zoom').textContent(), 10) > 100) { await bouton(page, 'Zoom arrière').click(); await pret(page); }
}
const ecran = (page, x, y) => page.evaluate(([x, y]) => {
  const s = document.querySelector('.pdf-calque'), b = s.getBoundingClientRect(), v = s.viewBox.baseVal;
  return { x: b.left + x * b.width / v.width, y: b.top + y * b.height / v.height };
}, [x, y]);
async function tracer(page, x0, y0, x1, y1) {
  const a = await ecran(page, x0, y0), b = await ecran(page, x1, y1);
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 6 }); await page.mouse.up();
}
async function exporter(page) {
  const [dl] = await Promise.all([page.waitForEvent('download'), bouton(page, 'Enregistrer le PDF').click()]);
  return { nom: dl.suggestedFilename(), octets: fs.readFileSync(await dl.path()) };
}
// Relit le fichier : par page, texte, annotations, rotation ; métadonnées du document
const relire = (page, octets) => page.evaluate(async o => {
  const d = await (await MPDS.pdfjs.ouvrir(new Uint8Array(o).buffer)).promise, pages = [];
  for (let i = 1; i <= d.numPages; i++) {
    const p = await d.getPage(i);
    pages.push({ texte: (await p.getTextContent()).items.map(t => t.str).join(''), annots: (await p.getAnnotations()).length, rotation: p.rotate, view: p.view });
  }
  const { info } = await d.getMetadata();
  return { pages, auteur: info.Author || null, titre: info.Title || null };
}, [...octets]);
// Pixels (RGB) du rendu à l'échelle 1 de la page n (rotation de la page comprise)
const pixels = (page, octets, n, pts) => page.evaluate(async ({ o, n, pts }) => {
  const d = await (await MPDS.pdfjs.ouvrir(new Uint8Array(o).buffer)).promise, p = await d.getPage(n), vue = p.getViewport({ scale: 1 });
  const cv = Object.assign(document.createElement('canvas'), { width: Math.round(vue.width), height: Math.round(vue.height) }), g = cv.getContext('2d');
  await p.render({ canvasContext: g, viewport: vue }).promise;
  return pts.map(([x, y]) => [...g.getImageData(Math.round(x), Math.round(y), 1, 1).data].slice(0, 3));
}, { o: [...octets], n, pts });
const noir = px => px.every(v => v < 60), blanc = px => px.every(v => v > 200);
// Structure d'une page du fichier : clés de /Resources non vides, nombre d'images, polices
const structure = (page, octets, n) => page.evaluate(async ({ o, n }) => {
  await MPDS.chargerScript(MPDS.pdfExport.URL_LIB);
  const { PDFDocument, PDFDict, PDFName } = PDFLib, d = await PDFDocument.load(new Uint8Array(o)), res = d.getPage(n - 1).node.Resources();
  const taille = k => { const v = res.lookup(PDFName.of(k)); return v instanceof PDFDict ? v.keys().length : 0; };
  return { polices: taille('Font'), images: taille('XObject') };
}, { o: [...octets], n });

// Document de recherche (pdf-lib) : nom en capitales (p. 1), dans l'adresse d'un lien (p. 2), coupé sur deux
// lignes avec un accent (p. 3), absent (p. 4), page sans texte (p. 5, image seule) ; auteur et titre renseignés
async function ouvrirDossier(page) {
  await page.evaluate(async () => {
    await MPDS.chargerScript(MPDS.pdfExport.URL_LIB);
    const { PDFDocument, StandardFonts, PDFName, PDFString } = PDFLib;
    const d = await PDFDocument.create();
    d.setAuthor('Jean Dupont'); d.setTitle('Dossier Dupont');
    const f = await d.embedFont(StandardFonts.Helvetica);
    const ecrire = (p, t, y) => p.drawText(t, { x: 72, y, size: 14, font: f });
    ecrire(d.addPage([595, 842]), 'Monsieur Jean DUPONT demeure ici.', 760);
    const p2 = d.addPage([595, 842]);
    ecrire(p2, 'Contact : voir le site.', 760);
    const lien = d.context.register(d.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [72, 700, 300, 720], Border: [0, 0, 0],
      A: { Type: 'Action', S: 'URI', URI: PDFString.of('https://exemple.fr/JeanDupont') } }));
    p2.node.set(PDFName.of('Annots'), d.context.obj([lien]));
    const p3 = d.addPage([595, 842]);
    ecrire(p3, 'Signé : Jéan Du', 760); ecrire(p3, 'pont, agent.', 740);
    ecrire(d.addPage([595, 842]), 'Rien à signaler.', 760);
    const img = await d.embedPng(Uint8Array.from(atob(Fab.PNG_B64), c => c.charCodeAt(0)));
    d.addPage([595, 842]).drawImage(img, { x: 72, y: 600, width: 200, height: 100 });
    await MPDS.envoyer(new File([await d.save()], 'dossier.pdf'), 'pdf');
  });
  await expect(page.locator('.pdf-mini')).toHaveCount(5);
  await cent(page);
}

test('outil Caviarder : la page devient une image noircie, sans texte ni police ; les autres pages restent intactes', async ({ page }) => {
  await page.evaluate(() => MPDS.envoyer(Fab.pdf('a.pdf', [[{ t: 'Secret page un', x: 72, y: 760, taille: 30 }, { t: 'Public', x: 72, y: 600, taille: 30 }],
    [{ t: 'Page deux', x: 72, y: 760, taille: 30 }]]), 'pdf'));
  await expect(page.locator('.pdf-mini')).toHaveCount(2);
  await cent(page);
  await bouton(page, 'Caviarder (R)').click();
  await tracer(page, 60, 50, 330, 95);   // ligne « Secret page un » (base à y = 842 − 760 = 82)
  await expect(page.locator('.pdf-calque [data-type="caviar"]')).toHaveCount(1);
  const { nom, octets } = await exporter(page);
  expect(nom).toBe('a (caviardé).pdf');
  const r = await relire(page, octets);
  expect(r.pages.map(p => p.texte)).toEqual(['', 'Page deux']);   // page 1 : plus aucun texte, même « Public »
  expect(await structure(page, octets, 1)).toEqual({ polices: 0, images: 1 });
  expect((await structure(page, octets, 2)).polices).toBeGreaterThan(0);
  const [cache, garde, fond] = await pixels(page, octets, 1, [[150, 72], [80, 252], [400, 450]]);
  expect(noir(cache)).toBe(true);
  expect(noir(garde)).toBe(false);   // « Public » reste visible (en image)
  expect(blanc(fond)).toBe(true);
  await expect(page.locator('#pdf-etat')).toContainText('« a (caviardé).pdf » enregistré.');
  await expect(page.locator('#pdf-etat')).not.toHaveClass(/pdf-erreur/);
});

test('recherche : casse, accents, coupure de ligne, adresse de lien ; pages sans texte signalées ; métadonnées retirées', async ({ page }) => {
  await ouvrirDossier(page);
  await page.getByRole('button', { name: 'Rechercher et caviarder' }).click();
  await page.getByLabel('Mot ou expression à caviarder').fill('jean dupont');
  await page.getByRole('button', { name: 'Chercher', exact: true }).click();
  await expect(page.locator('#pdf-cav-resultat')).toHaveText('« jean dupont » : 3 occurrences, pages 1, 2, 3. Attention, page 5 sans texte (image ou scan) : la recherche n\'y voit rien, caviardez à la main.');
  await page.getByRole('button', { name: 'Caviarder les 3 occurrences' }).click();
  await expect(page.locator('#pdf-cav-resultat')).toContainText('zones noires posées');
  const { octets } = await exporter(page);
  const r = await relire(page, octets);
  expect(r.pages.map(p => p.texte)).toEqual(['', '', '', 'Rien à signaler.', '']);
  expect(r.pages[1].annots).toBe(0);   // le lien vers l'adresse portant le nom a disparu avec la page
  expect([r.auteur, r.titre]).toEqual([null, null]);
  // « Jean DUPONT » (Helvetica 14 : de x ≈ 133,5 à 226,9, ligne de base y = 82) entièrement noirci, marge comprise ;
  // le reste de la page est blanc
  const px = await pixels(page, octets, 1, [[134, 78], [150, 78], [170, 78], [200, 72], [226, 80], [400, 450]]);
  expect(px.slice(0, 5).every(noir)).toBe(true);
  expect(blanc(px[5])).toBe(true);
  // Rien ne reste lisible : pas d'avertissement « reste lisible »
  await expect(page.locator('#pdf-etat')).not.toContainText('reste lisible');
});

test('zone retirée exprès : le terme encore lisible est signalé ; Ctrl+Z retire tout le lot', async ({ page }) => {
  await ouvrirDossier(page);
  await page.getByRole('button', { name: 'Rechercher et caviarder' }).click();
  await page.getByLabel('Mot ou expression à caviarder').fill('Jean Dupont');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Caviarder les 3 occurrences' }).click();
  // Page 1 affichée : sa zone est retirée (sélection + Suppr)
  await expect(page.locator('.pdf-calque [data-type="caviar"]')).toHaveCount(1);
  await bouton(page, 'Sélection (V)').click();
  const z = await page.locator('.pdf-calque [data-type="caviar"] rect').boundingBox();
  await page.mouse.click(z.x + z.width / 2, z.y + z.height / 2);
  await page.keyboard.press('Delete');
  await expect(page.locator('.pdf-calque [data-type="caviar"]')).toHaveCount(0);
  const { octets } = await exporter(page);
  expect((await relire(page, octets)).pages[0].texte).toBe('Monsieur Jean DUPONT demeure ici.');
  await expect(page.locator('#pdf-etat')).toContainText('« Jean Dupont » reste lisible en clair, page 1.');
  await expect(page.locator('#pdf-etat')).toHaveClass(/pdf-erreur/);   // affiché comme une erreur, pas une simple information
  // Ctrl+Z : la suppression, puis tout le lot de zones
  await page.keyboard.press('Control+z');
  await expect(page.locator('.pdf-calque [data-type="caviar"]')).toHaveCount(1);
  await page.keyboard.press('Control+z');
  expect(await page.evaluate(() => document.querySelectorAll('.pdf-calque [data-type="caviar"]').length)).toBe(0);
});

test('page tournée (source à 90° puis pivotée) : rotation gardée, zone au bon endroit ; aucune occurrence sur un scan', async ({ page }) => {
  await page.evaluate(async () => {
    await MPDS.chargerScript(MPDS.pdfExport.URL_LIB);
    const { PDFDocument, StandardFonts, degrees } = PDFLib, d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica);
    const p = d.addPage([595, 842]); p.drawText('Haut gauche', { x: 40, y: 780, size: 20, font: f }); p.setRotation(degrees(90));
    await MPDS.envoyer(new File([await d.save()], 'tourne.pdf'), 'pdf');
  });
  await expect(page.locator('.pdf-mini')).toHaveCount(1);
  await bouton(page, 'Pivoter à droite').click();   // 90 + 90 = 180 à l'affichage
  await cent(page);
  // À 180°, le coin haut-gauche de la page apparaît en bas à droite : zone de 100 × 60 points en bas à droite
  await bouton(page, 'Caviarder (R)').click();
  await tracer(page, 595 - 120, 842 - 80, 595 - 20, 842 - 20);
  const { octets } = await exporter(page);
  const r = await relire(page, octets);
  expect(r.pages[0].rotation).toBe(180);
  expect(r.pages[0].texte).toBe('');
  const [dedans, dehors] = await pixels(page, octets, 1, [[595 - 70, 842 - 50], [100, 100]]);
  expect(noir(dedans)).toBe(true);
  expect(blanc(dehors)).toBe(true);
  // Recherche sur un document sans texte : jamais « document propre »
  await page.evaluate(async () => MPDS.envoyer(await Fab.pdfScanne('scan.pdf', [['Jean Dupont']]), 'pdf'));
  await expect(page.locator('#pdf-nom')).toHaveText('scan.pdf');
  await page.getByRole('button', { name: 'Rechercher et caviarder' }).click();
  await page.getByLabel('Mot ou expression à caviarder').fill('Dupont');
  await page.keyboard.press('Enter');
  await expect(page.locator('#pdf-cav-resultat')).toHaveText('Aucune occurrence de « Dupont » dans le texte du document. Attention, page 1 sans texte (image ou scan) : la recherche n\'y voit rien, caviardez à la main.');
  await expect(page.getByRole('button', { name: /^Caviarder l/ })).toBeHidden();
});

test('grande page : résolution réduite et signalée, page sans texte', async ({ page }) => {
  await page.evaluate(async () => {
    await MPDS.chargerScript(MPDS.pdfExport.URL_LIB);
    const { PDFDocument, StandardFonts } = PDFLib, d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica);
    d.addPage([5000, 5000]).drawText('Plan', { x: 100, y: 4800, size: 100, font: f });
    await MPDS.envoyer(new File([await d.save()], 'plan.pdf'), 'pdf');
  });
  await expect(page.locator('.pdf-mini')).toHaveCount(1);
  await pret(page);
  // Zone posée directement dans le modèle (la page entière ne tient pas à l'écran à 100 %)
  await page.evaluate(() => document.querySelector('#pdf-outil-caviar').click());
  const b = await page.locator('.pdf-calque').boundingBox();
  await page.mouse.move(b.x + 5, b.y + 5); await page.mouse.down(); await page.mouse.move(b.x + 60, b.y + 40, { steps: 4 }); await page.mouse.up();
  const { octets } = await exporter(page);
  expect((await relire(page, octets)).pages[0].texte).toBe('');
  await expect(page.locator('#pdf-etat')).toContainText('Page 1 : grande page, caviardée à 91 ppp au lieu de 200.');
});

// Point PDF → pixel du rendu à l'échelle 1 (rotation et décalage du cadre compris)
const pixelsPdf = (page, octets, n, pts) => page.evaluate(async ({ o, n, pts }) => {
  const d = await (await MPDS.pdfjs.ouvrir(new Uint8Array(o).buffer)).promise, p = await d.getPage(n), vue = p.getViewport({ scale: 1 });
  const cv = Object.assign(document.createElement('canvas'), { width: Math.round(vue.width), height: Math.round(vue.height) }), g = cv.getContext('2d');
  await p.render({ canvasContext: g, viewport: vue }).promise;
  return pts.map(([x, y]) => { const [u, v] = vue.convertToViewportPoint(x, y); return [...g.getImageData(Math.floor(u), Math.floor(v), 1, 1).data].slice(0, 3); });
}, { o: [...octets], n, pts });

test('recherche : le nom entier est noirci en Courier, en Times, sur une page tournée, sur un cadre décalé, entre des « W » et des « i » en Courier', async ({ page }) => {
  // Pour chaque page : police, cadre, rotation, texte ; renvoie la position exacte du nom (pdf-lib la connaît)
  const noms = await page.evaluate(async () => {
    await MPDS.chargerScript(MPDS.pdfExport.URL_LIB);
    const { PDFDocument, StandardFonts, degrees } = PDFLib, d = await PDFDocument.create(), NOM = 'Jean DUPONT', T = 14;
    const cas = [['Courier', 'MMMMMMMMMM ', ' iiiiiiiiii', [0, 0], 0], ['TimesRoman', 'WWWWWW ', ' llllll', [0, 0], 0],
      ['Helvetica', 'Page tournée : ', ' fin', [0, 0], 90], ['Helvetica', 'Cadre décalé : ', ' fin', [100, 100], 0],
      ['Courier', 'W'.repeat(20), 'i'.repeat(20), [0, 0], 0]];   // en sans empattement, W large et i étroit ; en Courier, tous égaux : la famille compte
    const r = [];
    for (const [police, avant, apres, [dx, dy], rot] of cas) {
      const f = await d.embedFont(StandardFonts[police]), p = d.addPage([595, 842]);
      p.setMediaBox(dx, dy, 595, 842);
      const x = dx + 72, y = dy + 700;
      p.drawText(avant + NOM + apres, { x, y, size: T, font: f });
      if (rot) p.setRotation(degrees(rot));
      const x0 = x + f.widthOfTextAtSize(avant, T);
      r.push({ x0, x1: x0 + f.widthOfTextAtSize(NOM, T), y });
    }
    await MPDS.envoyer(new File([await d.save()], 'polices.pdf'), 'pdf');
    return r;
  });
  await expect(page.locator('.pdf-mini')).toHaveCount(5);
  await pret(page);
  await page.getByRole('button', { name: 'Rechercher et caviarder' }).click();
  await page.getByLabel('Mot ou expression à caviarder').fill('Jean Dupont');
  await page.keyboard.press('Enter');
  await expect(page.locator('#pdf-cav-resultat')).toHaveText('« Jean Dupont » : 5 occurrences, pages 1, 2, 3, 4, 5.');
  await page.getByRole('button', { name: 'Caviarder les 5 occurrences' }).click();
  const { octets } = await exporter(page);
  expect((await relire(page, octets)).pages.map(p => p.texte)).toEqual(['', '', '', '', '']);
  for (const [k, { x0, x1, y }] of noms.entries()) {
    const pts = [];   // tout le nom, du pied des lettres au haut des capitales, tous les 2 points
    for (let x = x0 + 0.5; x <= x1 - 0.5; x += 2) for (const h of [0.5, 5, 9.5]) pts.push([x, y + h]);
    const px = await pixelsPdf(page, octets, k + 1, pts);
    expect(px.filter(v => !noir(v)).length, 'page ' + (k + 1) + ' : pixels du nom non noircis').toBe(0);
  }
});

test('zone et annotation de texte sur la même page : seule l\'annotation reste en texte ; fichier entièrement caviardé sans police ni texte', async ({ page }) => {
  await page.evaluate(() => MPDS.envoyer(Fab.pdf('b.pdf', [[{ t: 'Confidentiel', x: 72, y: 760, taille: 30 }]]), 'pdf'));
  await expect(page.locator('.pdf-mini')).toHaveCount(1);
  await cent(page);
  await bouton(page, 'Caviarder (R)').click();
  await tracer(page, 60, 50, 300, 95);
  await bouton(page, 'Texte (T)').click();
  const p = await ecran(page, 72, 300);
  await page.mouse.click(p.x, p.y);
  await page.keyboard.type('Visé');
  await page.keyboard.press('Enter');
  const { octets } = await exporter(page);
  expect((await relire(page, octets)).pages[0].texte).toBe('Visé');
  expect(await structure(page, octets, 1)).toEqual({ polices: 1, images: 1 });   // Helvetica de l'annotation, image de la page
  // Contrôle indépendant de PDF.js : sans l'annotation, aucun objet police ni opérateur de texte dans tout le fichier
  await page.keyboard.press('Control+z');
  const { octets: o2 } = await exporter(page);
  const bilan = await page.evaluate(async o => {
    const { PDFDocument, PDFDict, PDFRawStream, PDFName, decodePDFRawStream } = PDFLib, d = await PDFDocument.load(new Uint8Array(o));
    let polices = 0, texte = 0;
    for (const [, x] of d.context.enumerateIndirectObjects()) {
      const dict = x instanceof PDFDict ? x : x instanceof PDFRawStream ? x.dict : null;
      if (dict && String(dict.get(PDFName.of('Type'))) === '/Font') polices++;
      if (x instanceof PDFRawStream && String(x.dict.get(PDFName.of('Subtype'))) !== '/Image') {
        const s = new TextDecoder('latin1').decode(decodePDFRawStream(x).decode());
        if (/(^|\s)(BT|Tj|TJ)(\s|$)/.test(s) || s.includes('Confidentiel')) texte++;
      }
    }
    return { polices, texte };
  }, [...o2]);
  expect(bilan).toEqual({ polices: 0, texte: 0 });
});

test('passerelle Markdown après caviardage : le nom n\'est pas transmis au module Convertir', async ({ page }) => {
  await ouvrirDossier(page);
  await page.getByRole('button', { name: 'Rechercher et caviarder' }).click();
  await page.getByLabel('Mot ou expression à caviarder').fill('Jean Dupont');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Caviarder les 3 occurrences' }).click();
  await bouton(page, 'Convertir en Markdown').click();
  await expect(page).toHaveURL(/#\/convertir$/);
  await expect(page.locator('.journal-item')).toHaveCount(1);
  await page.waitForFunction(() => !document.querySelector('.journal-item.en-cours'));
  const md = await page.evaluate(() => __resume().resultats.map(r => r.md).join('\n'));
  expect(md).not.toMatch(/dupont/i);
});

// Données personnelles (donnees-perso.js) : page 1 = une de chaque, téléphone coupé entre deux morceaux de texte ;
// page 2 = e-mail dans l'adresse d'un lien ; page 3 = scan ; page 4 = pièges (date, montant, numéro de 15 chiffres
// à clé fausse, IBAN à clé fausse, plaques impossibles). Renvoie les abscisses des valeurs de la page 1 (Helvetica 12).
async function ouvrirDonnees(page) {
  const x = await page.evaluate(async () => {
    await MPDS.chargerScript(MPDS.pdfExport.URL_LIB);
    const { PDFDocument, StandardFonts, PDFName, PDFString } = PDFLib;
    const d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica), l = t => f.widthOfTextAtSize(t, 12);
    const ecrire = (p, t, y, x = 72) => p.drawText(t, { x, y, size: 12, font: f });
    const p1 = d.addPage([595, 842]);
    ecrire(p1, 'Contact : jean.dupont@exemple.fr', 760);
    ecrire(p1, 'Tel. 06 12 34 56 78 ou +33 6 12 34 56 79', 740);
    ecrire(p1, 'Fax 01 23 45', 720); ecrire(p1, '67 89', 720, 72 + l('Fax 01 23 45 '));
    ecrire(p1, 'NIR 1 85 05 78 006 084 91 ; Corse 2 69 05 2A 012 345 37', 700);
    ecrire(p1, 'IBAN FR76 3000 6000 0112 3456 7890 189', 680);
    ecrire(p1, 'Vehicule AB-123-CD', 660);
    // Fin de ligne sur un nombre : sans espace ajoutée entre les lignes, « 2024 » collé à « 06… » masquerait le numéro
    ecrire(p1, 'Dossier 2024', 640); ecrire(p1, '06 98 76 54 32 (portable)', 620);
    const p2 = d.addPage([595, 842]);
    ecrire(p2, 'Ecrire par le lien ci-dessous.', 760);
    const lien = d.context.register(d.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [72, 700, 300, 720], Border: [0, 0, 0],
      A: { Type: 'Action', S: 'URI', URI: PDFString.of('mailto:marie.curie@exemple.org') } }));
    p2.node.set(PDFName.of('Annots'), d.context.obj([lien]));
    const img = await d.embedPng(Uint8Array.from(atob(Fab.PNG_B64), c => c.charCodeAt(0)));
    d.addPage([595, 842]).drawImage(img, { x: 72, y: 600, width: 200, height: 100 });
    const p4 = d.addPage([595, 842]);
    ecrire(p4, 'Le 01.02.2024, 1 234,56 EUR, page 12, ref. 185057800608492,', 760);
    ecrire(p4, 'FR76 3000 6000 0112 3456 7890 188, AB-000-CD, IJ-123-KL.', 740);
    await MPDS.envoyer(new File([await d.save()], 'donnees.pdf'), 'pdf');
    return { mail: [72 + l('Contact : '), 72 + l('Contact : jean.dupont@exemple.fr')], iban: [72 + l('IBAN '), 72 + l('IBAN FR76 3000 6000 0112 3456 7890 189')] };
  });
  await expect(page.locator('.pdf-mini')).toHaveCount(4);
  await cent(page);
  return x;
}
const PIEGES = 'Le 01.02.2024, 1 234,56 EUR, page 12, ref. 185057800608492,FR76 3000 6000 0112 3456 7890 188, AB-000-CD, IJ-123-KL.';   // deux lignes, relues bout à bout

test('données personnelles : e-mail, téléphones, NIR, IBAN, plaque repérés et noircis ; pièges intacts ; limite annoncée', async ({ page }) => {
  const x = await ouvrirDonnees(page);
  await page.getByRole('button', { name: 'Rechercher et caviarder' }).click();
  await page.getByRole('button', { name: 'Repérer les données personnelles' }).click();
  await expect(page.locator('#pdf-cav-resultat')).toHaveText('Données personnelles repérées : 2 e-mails, 4 téléphones, 2 NIR, 1 IBAN, 1 plaque, pages 1, 2.'
    + ' À vérifier : 1 numéro en forme de NIR à clé invalide, page 4, non caviardé.'   // la référence piège : signalée, pas noircie
    + ' Les noms, adresses et organisations ne sont pas repérés : relisez le document.'
    + ' Attention, page 3 sans texte (image ou scan) : la recherche n\'y voit rien, caviardez à la main.');
  await page.getByRole('button', { name: 'Caviarder les 10 données' }).click();
  // Page 1 affichée : une barre par valeur, le téléphone coupé en deux morceaux soudé en une seule
  await expect(page.locator('.pdf-calque [data-type="caviar"]')).toHaveCount(9);
  const { octets } = await exporter(page);
  const r = await relire(page, octets);
  expect(r.pages.map(p => p.texte)).toEqual(['', '', '', PIEGES]);
  expect(r.pages[1].annots).toBe(0);   // le lien mailto a disparu avec la page
  await expect(page.locator('#pdf-etat')).not.toContainText('reste lisible');
  // E-mail et IBAN noircis d'un bout à l'autre (ligne de base y = 842 − 760 = 82 et 842 − 680 = 162), « Contact » blanc
  const px = await pixels(page, octets, 1, [[x.mail[0] + 1, 78], [(x.mail[0] + x.mail[1]) / 2, 78], [x.mail[1] - 1, 78],
    [x.iban[0] + 1, 158], [x.iban[1] - 1, 158], [80, 78]]);
  expect(px.slice(0, 5).every(noir)).toBe(true);
  expect(blanc(px[5])).toBe(true);
});

test('données personnelles : aucune trouvée, les noms ne sont pas repérés et le document n\'est pas dit « propre »', async ({ page }) => {
  await ouvrirDossier(page);
  await page.getByRole('button', { name: 'Rechercher et caviarder' }).click();
  await page.getByRole('button', { name: 'Repérer les données personnelles' }).click();
  await expect(page.locator('#pdf-cav-resultat')).toHaveText('Aucune donnée personnelle repérée (e-mail, téléphone, NIR, IBAN, plaque).'
    + ' Les noms, adresses et organisations ne sont pas repérés : relisez le document.'
    + ' Attention, page 5 sans texte (image ou scan) : la recherche n\'y voit rien, caviardez à la main.');
  await expect(page.locator('#pdf-cav-poser')).toBeHidden();
});

test('motifs de données personnelles : clés NIR et IBAN, formats, chevauchement ; texte hostile traité en moins d\'une seconde', async ({ page }) => {
  const r = await page.evaluate(() => {
    const voir = t => MPDS.pdfDonneesPerso.trouver(t).map(d => d.type + ':' + t.slice(d.debut, d.fin));
    const hostiles = ['a'.repeat(50000), 'a@'.repeat(25000), '@a'.repeat(25000), 'a@a.'.repeat(12500), '1 '.repeat(25000),
      'fr76 '.repeat(10000), 'FR76' + ' 1234'.repeat(12000), '+33 '.repeat(12500), '06 '.repeat(16000), 'AB-'.repeat(16000)];
    const lent = hostiles.map(h => { const t0 = performance.now(); MPDS.pdfDonneesPerso.trouver(h); return performance.now() - t0; });
    return {
      cas: [
        voir('jean.dupont@exemple.fr, 0612345678, 00 33 6 12 34 56 78, 06.12.34.56.78 accueil@ville.frContact JEAN@VILLE.FR'),
        voir('1850578006084 91 | 185057800608492 | 2 69 05 2B 012 345 37 | 2 69 05 2A 012 345 37'),
        voir('FR7630006000011234567890189 suite ; FR76 3000 6000 0112 3456 7890 189 FR14 2004 1010 0505 0001 3M02 606 FR14 2004'),
        voir('AB-123-CD AB123CD AB 123 CD ab-123-cd AI-123-CD le 123 de'),
        voir('01.02.2024 01/02/2024 0612 345 678 9 1 234,56'),
      ],
      lent: Math.max(...lent),
      // clé fausse, mois plausible : signalé ; mois 00 ou 13 : rien ; un NIR valide n'est pas signalé
      douteux: ['1850578006084 92', '2 69 05 2B 012 345 37', '1850078006084 92', '1851378006084 92', '1850578006084 91 x 2691378006084 92']
        .map(t => MPDS.pdfDonneesPerso.douteux(t).map(d => t.slice(d.debut, d.fin))),
    };
  });
  expect(r.cas).toEqual([
    ['email:jean.dupont@exemple.fr', 'telephone:0612345678', 'telephone:00 33 6 12 34 56 78', 'telephone:06.12.34.56.78',
      'email:accueil@ville.fr', 'email:JEAN@VILLE.FR'],   // collé au mot suivant (vu sur des PDF réels) ; tout en capitales
    ['nir:1850578006084 91', 'nir:2 69 05 2A 012 345 37'],
    ['iban:FR7630006000011234567890189', 'iban:FR76 3000 6000 0112 3456 7890 189', 'iban:FR14 2004 1010 0505 0001 3M02 606'],   // IBAN voisins : le second n'est pas avalé par le premier
    ['plaque:AB-123-CD', 'plaque:AB123CD', 'plaque:AB 123 CD'],
    [],
  ]);
  expect(r.douteux).toEqual([['1850578006084 92'], ['2 69 05 2B 012 345 37'], [], [], []]);
  expect(r.lent).toBeLessThan(1000);
});

test('téléphones au format international : parenthèses, points et tirets repérés ; texte hostile toujours rapide', async ({ page }) => {
  const r = await page.evaluate(() => {
    const voir = t => MPDS.pdfDonneesPerso.trouver(t).map(d => t.slice(d.debut, d.fin));
    const hostiles = ['(+33) '.repeat(10000), '+33-'.repeat(12500), '+33.'.repeat(12500), '(+33)(+33)'.repeat(5000), '+33 6.'.repeat(8000)];
    const lent = hostiles.map(h => { const t0 = performance.now(); MPDS.pdfDonneesPerso.trouver(h); return performance.now() - t0; });
    return {
      cas: ['(+33) 6 12 34 56 78', '+33.6.12.34.56.78', '+33-6-12-34-56-78', '+33 6.12.34.56.78', '+33 (0)6 12 34 56 78', '(+33) (0)6.12.34.56.78'].map(voir),
      // pas des numéros : séparateurs mélangés, date, chiffre en trop
      non: ['+33.6 12-34 56 78', '01.02.2024 01', '(+33) 6 12 34 56 789'].map(voir),
      lent: Math.max(...lent),
    };
  });
  expect(r.cas).toEqual([['(+33) 6 12 34 56 78'], ['+33.6.12.34.56.78'], ['+33-6-12-34-56-78'], ['+33 6.12.34.56.78'],
    ['+33 (0)6 12 34 56 78'], ['(+33) (0)6.12.34.56.78']]);
  expect(r.non).toEqual([[], [], []]);
  expect(r.lent).toBeLessThan(1000);
});

// Revue : une page caviardée ou non extraite ne doit laisser aucun de ses objets dans le fichier produit
// (relu objet par objet : les objets des pages sont compressés dans des flux d'objets, invisibles dans les octets bruts)
const contient = (page, octets, mot) => page.evaluate(async ({ o, mot }) => {
  await MPDS.chargerScript(MPDS.pdfExport.URL_LIB);
  const d = await PDFLib.PDFDocument.load(new Uint8Array(o));
  return d.context.enumerateIndirectObjects().some(([, x]) => {
    try { return (x.contents ? new TextDecoder('latin1').decode(PDFLib.decodePDFRawStream(x).decode()) : '') .includes(mot) || String(x).includes(mot); } catch { return false; }
  });
}, { o: [...octets], mot });

test('ressources héritées du nœud /Pages : l\'image d\'une page caviardée ou non extraite ne reste pas dans le fichier', async ({ page }) => {
  const r = await page.evaluate(async () => {
    await MPDS.chargerScript(MPDS.pdfExport.URL_LIB);
    const { PDFDocument, PDFName, StandardFonts } = PDFLib, d = await PDFDocument.create(), ctx = d.context, f = await d.embedFont(StandardFonts.Helvetica);
    const p1 = d.addPage([200, 200]), p2 = d.addPage([200, 200]);
    // Fx1 (page 1) et Fx2 (page 2, « SECRETNOM »), sans /Resources propres : ils lisent la police dans celles de la page, héritées du nœud /Pages
    const fx = t => ctx.register(ctx.stream(`BT /F1 12 Tf 10 100 Td (${t}) Tj ET`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 200, 200] }));
    d.catalog.Pages().set(PDFName.of('Resources'), ctx.obj({ XObject: { Fx1: fx('VISIBLE'), Fx2: fx('SECRETNOM') }, Font: { F1: f.ref } }));
    for (const [p, n] of [[p1, 'Fx1'], [p2, 'Fx2']]) { p.node.delete(PDFName.of('Resources')); p.node.set(PDFName.of('Contents'), ctx.register(ctx.stream(`/${n} Do`))); }
    const octets = await d.save(), buf = () => octets.slice().buffer;
    const source = { nom: 'h.pdf', octets: buf(), doc: await (await MPDS.pdfjs.ouvrir(buf())).promise };
    const texte = async o => (await (await (await (await MPDS.pdfjs.ouvrir(o.slice().buffer)).promise).getPage(1)).getTextContent()).items.map(i => i.str).join('');
    const avis = [];
    const cav = await MPDS.pdfExport.construire([{ source, index: 0, rotation: 0, annots: [] }, { source, index: 1, rotation: 0, annots: [{ type: 'caviar', x: 0, y: 0, w: 200, h: 200 }] }], avis, avis, ['SECRETNOM']);
    const ext = await MPDS.pdfExport.construire([{ source, index: 0, rotation: 0, annots: [] }]);
    return { octets: [...octets], cav: [...cav], ext: [...ext], avis, texteCav: await texte(cav), texteExt: await texte(ext) };
  });
  expect(await contient(page, r.octets, 'SECRETNOM')).toBe(true);   // le contrôle voit bien le mot dans le fichier d'origine
  expect(await contient(page, r.cav, 'SECRETNOM')).toBe(false);
  expect(await contient(page, r.ext, 'SECRETNOM')).toBe(false);
  expect(r.avis).toEqual([]);
  expect([r.texteCav, r.texteExt]).toEqual(['VISIBLE', 'VISIBLE']);   // la page gardée s'affiche toujours : police héritée retrouvée
});

test('réponse (/IRT) ou fenêtre (/Popup, /Parent) sans /P : le commentaire de la page retirée ne revient pas', async ({ page }) => {
  const r = await page.evaluate(async () => {
    await MPDS.chargerScript(MPDS.pdfExport.URL_LIB);
    const { PDFDocument, PDFName, PDFString } = PDFLib, d = await PDFDocument.create(), ctx = d.context, p1 = d.addPage([200, 200]), p2 = d.addPage([200, 200]);
    // mère sur la page 2, sans /P ; sur la page 1 : une réponse (/IRT) et une fenêtre (/Parent)
    const mere = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Text', Rect: [10, 10, 30, 30], Contents: PDFString.of('SECRETNOM') }));
    const rep = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Text', Rect: [50, 10, 70, 30], Contents: PDFString.of('reponse'), IRT: mere }));
    const fen = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Popup', Rect: [80, 10, 120, 60], Parent: mere }));
    p1.node.set(PDFName.of('Annots'), ctx.obj([rep, fen])); p2.node.set(PDFName.of('Annots'), ctx.obj([mere]));
    const octets = await d.save(), source = { nom: 'c.pdf', octets: octets.slice().buffer, doc: await (await MPDS.pdfjs.ouvrir(octets.slice().buffer)).promise };
    const cav = await MPDS.pdfExport.construire([{ source, index: 0, rotation: 0, annots: [] }, { source, index: 1, rotation: 0, annots: [{ type: 'caviar', x: 0, y: 0, w: 200, h: 200 }] }]);
    const ext = await MPDS.pdfExport.construire([{ source, index: 0, rotation: 0, annots: [] }]);
    const nb = async o => (await (await (await MPDS.pdfjs.ouvrir(o.slice().buffer)).promise).getPage(1)).getAnnotations().then(a => a.length);
    return { octets: [...octets], cav: [...cav], ext: [...ext], nbExt: await nb(ext) };
  });
  expect(await contient(page, r.octets, 'SECRETNOM')).toBe(true);
  expect(await contient(page, r.cav, 'SECRETNOM')).toBe(false);
  expect(await contient(page, r.ext, 'SECRETNOM')).toBe(false);
  expect(r.nbExt).toBeGreaterThan(0);   // la réponse reste sur sa page : seul le renvoi vers la mère disparaît
});

test('mot coupé par un trait d\'union en fin de ligne : trouvé, zone sur les deux morceaux, signalé s\'il reste lisible', async ({ page }) => {
  const r = await page.evaluate(async () => {
    await MPDS.chargerScript(MPDS.pdfExport.URL_LIB);
    const { PDFDocument, StandardFonts } = PDFLib, d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica), q = d.addPage([595, 842]);
    q.drawText('Signé : Jean DU-', { x: 72, y: 760, size: 14, font: f }); q.drawText('PONT, agent.', { x: 72, y: 740, size: 14, font: f });
    q.drawText('Témoin : Jean DUPONT.', { x: 72, y: 700, size: 14, font: f });
    const octets = await d.save(), doc = await (await MPDS.pdfjs.ouvrir(octets.slice().buffer)).promise, pg = await doc.getPage(1);
    const t = await MPDS.pdfRecherche.chercherPage(pg, MPDS.pdfRecherche.normaliser('dupont'));
    const t2 = await MPDS.pdfRecherche.chercherPage(pg, MPDS.pdfRecherche.normaliser('du-pont'));   // terme saisi avec le trait d'union
    const w = s => f.widthOfTextAtSize(s, 14);
    const avis = [], source = { nom: 'm.pdf', octets: octets.slice().buffer, doc };
    await MPDS.pdfExport.construire([{ source, index: 0, rotation: 0, annots: [] }], avis, avis, ['dupont']);
    const autres = MPDS.pdfRecherche.normaliser('Du' + String.fromCharCode(0xAD, 0x2010, 0x2011, 0x2013, 0x2014) + '-Pont');   // trait d'union conditionnel, tirets typographiques
    return { autres, n: t.n, n2: t2.n, zones: t.zones, debutDU: 72 + w('Signé : Jean '), finDU: 72 + w('Signé : Jean DU'), finPONT: 72 + w('PONT'), avis };
  });
  expect([r.n, r.n2]).toEqual([2, 2]);   // « DU- ⏎ PONT » et « DUPONT »
  expect(r.autres).toBe('dupont');
  // zones en points PDF (y vers le haut) : ligne 1 (base 760) couvre « DU » ; ligne 2 (base 740) couvre « PONT » ; ligne 3 (base 700)
  const couvre = (y, x0, x1) => r.zones.some(z => z.y <= y + 5 && z.y + z.h >= y + 5 && z.x <= x0 + 1 && z.x + z.w >= x1 - 1);
  expect(couvre(760, r.debutDU, r.finDU)).toBe(true);
  expect(couvre(740, 72, r.finPONT)).toBe(true);
  expect(r.avis.join('|')).toContain('reste lisible');
});

test('caractère hors plan multilingue avant le terme (😀) : la zone couvre l\'occurrence entière, recherche et données personnelles', async ({ page }) => {
  const r = await page.evaluate(async () => {
    // Faux page PDF.js : un morceau de texte, police générique sans-serif
    const faux = str => ({ getAnnotations: async () => [], getTextContent: async () => ({ items: [{ str, transform: [12, 0, 0, 12, 50, 100], width: 200, height: 12, fontName: 'f', hasEOL: false }], styles: { f: { fontFamily: 'sans-serif' } } }) });
    const c = document.createElement('canvas').getContext('2d'); c.font = '100px sans-serif';
    const w = ch => c.measureText(ch).width;
    const R = MPDS.pdfRecherche, mail = 'jean@exemple.fr';
    const a = await R.chercherPage(faux('😀dupont'), R.normaliser('dupont')), b = await R.chercherDonnees(faux('😀' + mail));
    const att = (s, zs) => { const tot = [...s].reduce((t, ch) => t + w(ch), 0), g = 200 * w('😀') / tot; return { x0: 50 + g - 3, x1: 250 + 3, zs }; };
    return { a: att('😀dupont', a.zones), n: a.n, b: att('😀' + mail, b.zones), nb: b.n };
  });
  // le rectangle commence au début de l'occurrence (juste après l'emoji, marge de 3 pt comprise) et va jusqu'au bout du morceau
  for (const [k, v] of [['recherche', r.a], ['données', r.b]]) {
    expect([k, v.zs.length]).toEqual([k, 1]);
    expect([k, Math.abs(v.zs[0].x - v.x0) < 1]).toEqual([k, true]);
    expect([k, Math.abs(v.zs[0].x + v.zs[0].w - v.x1) < 1]).toEqual([k, true]);
  }
  expect([r.n, r.nb]).toEqual([1, 1]);
});
