// Livres numériques .epub : chapitres dans l'ordre de lecture, images extraites.
'use strict';

const { test, expect, ouvrirApp } = require('./aide');

test.beforeEach(async ({ page }) => { await ouvrirApp(page); });

// EPUB minimal : le chapitre « b » est lu avant « a » (ordre du spine, pas des noms)
async function convertirEpub(page, { sansOpf = false } = {}) {
  return page.evaluate(async sansOpf => {
    const zip = new JSZip();
    zip.file('mimetype', 'application/epub+zip');
    zip.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">' +
      '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
    if (!sansOpf) {
      zip.file('OEBPS/content.opf', '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0">' +
        '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Guide du stationnement</dc:title></metadata>' +
        '<manifest><item id="a" href="texte/a.xhtml" media-type="application/xhtml+xml"/>' +
        '<item id="b" href="texte/b%20regles.xhtml" media-type="application/xhtml+xml"/>' +
        '<item id="plan" href="img/plan.png" media-type="image/png"/></manifest>' +
        '<spine><itemref idref="b"/><itemref idref="a"/></spine></package>');
    }
    const page = corps => '<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title>' +
      '<style>p{color:red}</style></head><body>' + corps + '</body></html>';
    zip.file('OEBPS/texte/b regles.xhtml', page('<h1>Les règles</h1><p>Stationnement <b>interdit</b> ici.</p>' +
      '<p><img src="../img/plan.png" alt="Plan"/></p><p><img src="../img/absente.png" alt="Absente"/></p>'));
    zip.file('OEBPS/texte/a.xhtml', page('<h1>Annexe</h1><h2>Contacts</h2><p>Voir <a href="b%20regles.xhtml#r">les règles</a> ' +
      'et le <a href="https://saint-ouen.fr">site</a>, pas <a href="javascript:alert(1)">ceci</a>.</p>'));
    zip.file('OEBPS/img/plan.png', Fab.PNG_B64, { base64: true });
    await traiterFichiers([new File([await zip.generateAsync({ type: 'blob' })], 'guide.epub')]);
    return __resume();
  }, sansOpf);
}

test('chapitres dans l\'ordre de lecture, titres sous celui du livre, image extraite', async ({ page }) => {
  const r = await convertirEpub(page);
  expect(r.journal[0].msg).toBe('Converti → guide.md (+ 1 image)');
  expect(r.resultats[0].md).toBe(
    '# Guide du stationnement\n\n' +
    '## Les règles\n\nStationnement **interdit** ici.\n\n![Plan](images/guide/image1.png)\n\n' +
    '## Annexe\n\n### Contacts\n\nVoir les règles et le [site](https://saint-ouen.fr), pas ceci.\n');
  expect(r.resultats[0].images).toEqual([{ chemin: 'images/guide/image1.png', octets: 70 }]);
});

test('titre de chapitre sur deux lignes (<br/>, comme Calibre) : un seul titre Markdown', async ({ page }) => {
  const md = await page.evaluate(async () => {
    await traiterFichiers([Fab.texte('titres.html', '<h1>III<br/><br/>L’AFFÛT DANS LA NUIT</h1><p>Immobile.</p>')]);
    return resultats[0].md;
  });
  expect(md).toBe('# III L’AFFÛT DANS LA NUIT\n\nImmobile.');
});

test('EPUB sans description du livre (content.opf) : erreur claire', async ({ page }) => {
  const r = await convertirEpub(page, { sansOpf: true });
  expect(r.journal[0].statut).toBe('err');
  expect(r.journal[0].msg).toBe('Erreur : Fichier EPUB invalide (description du livre introuvable).');
});

// Chapitre XHTML : <title/>, <script/> ou <style/> auto-fermants ne doivent pas avaler la suite du fichier
test('chapitre XHTML avec élément auto-fermant (<title/>, <script/>, <style/>) ou mal formé : contenu conservé', async ({ page }) => {
  const mds = await page.evaluate(async () => {
    const cas = ['<title/>', '<script type="text/javascript" src="x.js"/>', '<style type="text/css"/>', '<title>a</title><meta charset="utf-8">'];
    const out = [];
    for (const [i, tete] of cas.entries()) {
      const zip = new JSZip();
      zip.file('META-INF/container.xml', '<container><rootfiles><rootfile full-path="c.opf"/></rootfiles></container>');
      zip.file('c.opf', '<package><manifest><item id="a" href="a.xhtml"/></manifest><spine><itemref idref="a"/></spine></package>');
      zip.file('a.xhtml', '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head>' + tete + '</head>' +
        '<body><h1>Chapitre</h1><p>Texte important' + (i === 3 ? '&nbsp;' : ' ') + 'ici.</p></body></html>');
      await traiterFichiers([new File([await zip.generateAsync({ type: 'blob' })], `livre${i}.epub`)]);
      const r = resultats.find(x => x.nom === `livre${i}.epub`);
      out.push(r ? r.md : document.querySelector('.journal-item:last-child .journal-msg').textContent);
    }
    return out;
  });
  for (const md of mds) expect(md).toContain('## Chapitre\n\nTexte important');
});

test('EPUB : les lignes « # » d\'un bloc de code ne sont pas décalées, les vrais titres le sont', async ({ page }) => {
  const md = await page.evaluate(async () => {
    const zip = new JSZip();
    zip.file('META-INF/container.xml', '<container><rootfiles><rootfile full-path="c.opf"/></rootfiles></container>');
    zip.file('c.opf', '<package><manifest><item id="a" href="a.xhtml"/></manifest><spine><itemref idref="a"/></spine></package>');
    zip.file('a.xhtml', '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title></head><body>' +
      '<h1>Un</h1><h5>Cinq <i>fort</i></h5><h6>Six</h6><pre><code># commentaire\n## autre\nx = 1</code></pre></body></html>');
    await traiterFichiers([new File([await zip.generateAsync({ type: 'blob' })], 'code.epub')]);
    return resultats[0].md;
  });
  expect(md).toBe('# code\n\n## Un\n\n###### Cinq *fort*\n\n###### Six\n\n```\n# commentaire\n## autre\nx = 1\n```\n');
});

// Quand l'analyse XML échoue, le repli en text/html ne doit pas non plus perdre le chapitre à cause d'un <title/>
test('chapitre qui ne s\'analyse pas en XML (BOM, &nbsp; sans DTD, DOCTYPE html, sans espace de noms) avec <title/> : contenu conservé', async ({ page }) => {
  const mds = await page.evaluate(async () => {
    const NS = ' xmlns="http://www.w3.org/1999/xhtml"';
    const corps = '<body><h1>Chapitre</h1><p>Texte important.</p></body></html>';
    const cas = [
      '﻿<?xml version="1.0" encoding="utf-8"?><html' + NS + '><head><title/></head>' + corps,
      '<?xml version="1.0"?><html' + NS + '><head><title/><script src="a.js"/><style type="text/css"/></head>' + corps.replace('important', 'important&nbsp;ici'),
      '<?xml version="1.0"?><!DOCTYPE html><html' + NS + '><head><title/></head>' + corps.replace('important', 'important&nbsp;ici'),
      '<?xml version="1.0"?><html><head><title/></head>' + corps,
    ];
    const out = [];
    for (const [i, x] of cas.entries()) {
      const zip = new JSZip();
      zip.file('META-INF/container.xml', '<container><rootfiles><rootfile full-path="c.opf"/></rootfiles></container>');
      zip.file('c.opf', '<package><manifest><item id="a" href="a.xhtml"/></manifest><spine><itemref idref="a"/></spine></package>');
      zip.file('a.xhtml', x);
      await traiterFichiers([new File([await zip.generateAsync({ type: 'blob' })], `xml${i}.epub`)]);
      const r = resultats.find(y => y.nom === `xml${i}.epub`);
      out.push(r ? r.md : document.querySelector('.journal-item:last-child .journal-msg').textContent);
    }
    return out;
  });
  for (const md of mds) expect(md).toMatch(/^## Chapitre\n\nTexte important/m);
  for (const md of mds) expect(md).not.toContain('<');
});

// Le repli en text/html réécrit <title/>, <script/>, <style/> : un « > » dans la valeur d'un attribut ne doit pas arrêter la réécriture
test('repli HTML : élément auto-fermant dont un attribut contient « > », entité non déclarée dans le chapitre : texte suivant conservé', async ({ page }) => {
  const mds = await page.evaluate(async () => {
    const cas = ['<script data-x="a>b"/>', '<style title=\'a>b\'/>', '<title data-x="a>b" data-y=\'c>d\'/>'];
    const out = [];
    for (const [i, tete] of cas.entries()) {
      const zip = new JSZip();
      zip.file('META-INF/container.xml', '<container><rootfiles><rootfile full-path="c.opf"/></rootfiles></container>');
      zip.file('c.opf', '<package><manifest><item id="a" href="a.xhtml"/></manifest><spine><itemref idref="a"/></spine></package>');
      zip.file('a.xhtml', '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title></head>' +
        '<body><h1>Chapitre</h1><p>Avant&nbsp;ici.</p>' + tete + '<p>Texte conservé.</p></body></html>');
      await traiterFichiers([new File([await zip.generateAsync({ type: 'blob' })], `attr${i}.epub`)]);
      const r = resultats.find(y => y.nom === `attr${i}.epub`);
      out.push(r ? r.md : document.querySelector('.journal-item:last-child .journal-msg').textContent);
    }
    return out;
  });
  for (const md of mds) expect(md).toContain('Texte conservé.');
});

test('repli HTML : entrée hostile de 50 000 caractères convertie en moins d\'une seconde', async ({ page }) => {
  const ms = await page.evaluate(async () => {
    const zip = new JSZip();
    zip.file('META-INF/container.xml', '<container><rootfiles><rootfile full-path="c.opf"/></rootfiles></container>');
    zip.file('c.opf', '<package><manifest><item id="a" href="a.xhtml"/></manifest><spine><itemref idref="a"/></spine></package>');
    zip.file('a.xhtml', '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title></head><body><p>x&nbsp;</p>' +
      '<script "'.repeat(5500) + '</body></html>');
    const t0 = performance.now();
    await traiterFichiers([new File([await zip.generateAsync({ type: 'blob' })], 'hostile.epub')]);
    return performance.now() - t0;
  });
  expect(ms).toBeLessThan(1000);
});
