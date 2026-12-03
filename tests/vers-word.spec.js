// Module Convertir — sens inverse : Markdown → Word (.docx écrit à la main) et PDF (impression du navigateur).
// Ce qui est vérifié est le fichier produit : parties XML bien formées, relu par mammoth et reconverti par
// Convertir (aller-retour), numérotation, liens filtrés, caractères interdits retirés, images intégrées ;
// le HTML du Markdown n'est jamais interprété ; l'impression ne montre que le document, sur plusieurs pages.
'use strict';

const fs = require('fs');
const { test, expect, ouvrirApp } = require('./aide');

test.beforeEach(async ({ page }) => { await ouvrirApp(page); });

const SAUT_DE_PAGE = String.fromCharCode(12);   // interdit en XML, fréquent dans un texte tiré d'un PDF
const MD = [
  '# Titre & <b>gras</b>', '',
  `Texte a < b & "c" &amp; d, **gras**, *italique*, ~~barré~~, \`co<de>\`, ${SAUT_DE_PAGE} saut.`, '',
  '## Listes', '',
  '1. un', '2. deux', '   - sous-puce', '   - autre', '3. trois', '',
  'Entre deux.', '',
  '4. quatre', '5. cinq', '',
  '- [x] faite', '- [ ] à faire', '',
  '### Tableau', '',
  '| Nom | Montant |', '|:-|-:|', '| Alice | **12** |', '| Bob & Cie | 3 |', '',
  '> Citation', '> > imbriquée', '',
  '---', '',
  '[Service public](https://www.service-public.fr/ "titre") [piège](javascript:alert(1)) <mailto:a@b.fr>', '',
  '```', 'var a = 1 < 2;', '\tindenté', '```', '',
].join('\n');

// Dépose un fichier Markdown dans Convertir, clique « Word » et renvoie les octets du .docx
async function versWord(page, nom, md) {
  await page.evaluate(([n, m]) => traiterFichiers([Fab.texte(n, m)]), [nom, md]);
  const ligne = page.locator('.journal-item', { hasText: nom }).last();
  const [dl] = await Promise.all([page.waitForEvent('download'), ligne.getByRole('button', { name: 'Word', exact: true }).click()]);
  return { nom: dl.suggestedFilename(), octets: [...fs.readFileSync(await dl.path())] };
}
// Parties du .docx : chacune passée au parseur XML ; texte des parties et HTML de mammoth
const lireDocx = (page, octets) => page.evaluate(async o => {
  const zip = await JSZip.loadAsync(new Uint8Array(o)), parties = {}, erreurs = [];
  for (const nom of Object.keys(zip.files)) {
    if (!/\.(xml|rels)$/.test(nom)) continue;
    parties[nom] = await zip.file(nom).async('string');
    if (new DOMParser().parseFromString(parties[nom], 'application/xml').querySelector('parsererror')) erreurs.push(nom);
  }
  const html = (await mammoth.convertToHtml({ arrayBuffer: new Uint8Array(o).buffer })).value;
  return { fichiers: Object.keys(zip.files).sort(), parties, erreurs, html };
}, octets);

test('Word : parties bien formées, titres, listes, tableau, liens, citation, code, caractères spéciaux', async ({ page }) => {
  const { nom, octets } = await versWord(page, 'essai.md', MD);
  expect(nom).toBe('essai.docx');
  const d = await lireDocx(page, octets);
  expect(d.erreurs).toEqual([]);
  expect(d.fichiers).toEqual(['[Content_Types].xml', '_rels/', '_rels/.rels', 'word/', 'word/_rels/', 'word/_rels/document.xml.rels',
    'word/document.xml', 'word/numbering.xml', 'word/styles.xml']);
  const doc = d.parties['word/document.xml'];
  // caractères interdits en XML retirés, spéciaux échappés, entité décodée, HTML en texte
  expect(doc).not.toContain(SAUT_DE_PAGE);
  expect(doc).toContain('Texte a &lt; b &amp; &quot;c&quot; &amp; d, ');
  expect(doc.replace(/<[^>]+>/g, '')).toContain('Titre &amp; &lt;b&gt;gras&lt;/b&gt;');
  // surrogat isolé (le fichier de test, encodé en UTF-8, l'aurait déjà remplacé) : retiré ; paire valide gardée
  expect(await page.evaluate(() => {
    const c = String.fromCharCode;
    return MPDS.versWord.xml('a' + c(0xD800) + 'b' + c(0xDC00) + 'c' + c(0xD83D, 0xDE00) + c(1) + c(11) + '<') === 'abc' + c(0xD83D, 0xDE00) + '&lt;';
  })).toBe(true);
  // titres en styles intégrés ; seconde liste numérotée : nouvelle numérotation qui reprend à 4
  for (const n of [1, 2, 3]) expect(doc).toContain(`<w:pStyle w:val="Heading${n}"/>`);
  const numIds = [...doc.matchAll(/<w:ilvl w:val="(\d)"\/><w:numId w:val="(\d+)"\/>/g)].map(m => m[1] + ':' + m[2]);
  expect(numIds).toEqual(['0:2', '0:2', '1:1', '1:1', '0:2', '0:3', '0:3', '0:1', '0:1']);
  expect(d.parties['word/numbering.xml']).toContain('<w:num w:numId="3"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="4"/>');
  // liens : http(s) et mailto seulement, en relations externes
  const rels = d.parties['word/_rels/document.xml.rels'];
  expect(rels).toContain('Target="https://www.service-public.fr/" TargetMode="External"');
  expect(rels).toContain('Target="mailto:a@b.fr" TargetMode="External"');
  expect(rels).not.toContain('javascript');
  // relu par mammoth (bibliothèque de Convertir) : structure attendue
  const html = await page.evaluate(h => {
    const b = new DOMParser().parseFromString(h, 'text/html').body;
    const t = s => [...b.querySelectorAll(s)].map(e => e.textContent);
    return { h1: t('h1'), h2: t('h2'), h3: t('h3'), li: t('li'), th: [...b.querySelectorAll('table tr')[0].children].map(e => e.tagName + ':' + e.textContent),
      td: t('table tr:last-child td'), liens: [...b.querySelectorAll('a')].map(a => a.getAttribute('href')), gras: t('strong'), texte: b.textContent };
  }, d.html);
  expect(html.h1).toEqual(['Titre & <b>gras</b>']);
  expect(html.h2).toEqual(['Listes']);
  expect(html.h3).toEqual(['Tableau']);
  expect(html.li).toEqual(expect.arrayContaining(['un', 'trois', 'sous-puce', 'cinq', '☒ faite', '☐ à faire']));
  expect(html.th).toEqual(['TH:Nom', 'TH:Montant']);   // ligne d'en-tête répétée (tblHeader)
  expect(html.td).toEqual(['Bob & Cie', '3']);
  expect(html.liens).toEqual(['https://www.service-public.fr/', 'mailto:a@b.fr']);
  expect(html.gras).toEqual(expect.arrayContaining(['gras', '12']));
  expect(html.texte).toContain('piège');
  expect(html.texte).toContain('var a = 1 < 2;');
});

test('Word : aller-retour Markdown → .docx → Convertir → Markdown', async ({ page }) => {
  const { octets } = await versWord(page, 'aller.md', MD);
  const md = await page.evaluate(async o => {
    await traiterFichiers([new File([new Uint8Array(o)], 'retour.docx')]);
    return __resume().resultats.find(r => r.nom === 'retour.docx').md;
  }, octets);
  expect(md).toMatch(/^# Titre & /m);
  expect(md).toMatch(/^## Listes$/m);
  expect(md).toMatch(/^1\.\s+un$/m);
  expect(md).toMatch(/^\s+[-*]\s+sous-puce$/m);
  expect(md).toContain('[Service public](https://www.service-public.fr/)');
  expect(md).toMatch(/\|\s*Alice\s*\|\s*\*\*12\*\*\s*\|/);
  expect(md).toContain('**gras**');
});

test('Word : images intégrées (conversion HTML, data: PNG et WebP), image distante en texte', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 40, height: 20 });
    c.getContext('2d').fillRect(0, 0, 20, 20);
    const url = t => c.toDataURL(t);
    return { png: url('image/png'), webp: url('image/webp') };
  });
  // la conversion d'une page HTML range son image dans images/page/… : le .docx doit la reprendre
  await page.evaluate(src => traiterFichiers([Fab.texte('page.html', `<h1>Page</h1><p><img src="${src}" alt="carré"></p>`)]), r.png);
  const ligne = page.locator('.journal-item', { hasText: 'page.html' });
  const [dl] = await Promise.all([page.waitForEvent('download'), ligne.getByRole('button', { name: 'Word', exact: true }).click()]);
  const a = await lireDocx(page, [...fs.readFileSync(await dl.path())]);
  expect(a.erreurs).toEqual([]);
  expect(a.fichiers).toContain('word/media/image1.png');
  expect(a.parties['word/document.xml']).toContain('<wp:extent cx="381000" cy="190500"/>');   // 40 × 20 px à 96 ppp
  expect(a.html).toContain('<img');
  const { octets } = await versWord(page, 'images.md', `![webp](${r.webp})\n\n![png](${r.png})\n\n![loin](https://exemple.fr/a.png)\n`);
  const b = await lireDocx(page, octets);
  expect(b.fichiers.filter(f => f.startsWith('word/media/'))).toEqual(['word/media/', 'word/media/image1.png', 'word/media/image2.png']);
  expect(b.parties['word/document.xml']).toContain('[image : loin]');
  expect(b.parties['word/document.xml']).not.toContain('exemple.fr');
});

test('HTML du Markdown jamais interprété : aperçu mis en forme et Word', async ({ page }) => {
  const md = '# Essai\n\n<script>window.__pwn = 1</script>\n\nTexte <img src=x onerror="window.__pwn = 2"> fin [x](javascript:window.__pwn=3)\n\n| A |\n|-|\n| <b>b</b> |\n';
  await page.evaluate(m => traiterFichiers([Fab.texte('piege.md', m)]), md);
  const ligne = page.locator('.journal-item', { hasText: 'piege.md' });
  await ligne.getByRole('button', { name: 'Aperçu' }).click();
  await page.getByRole('button', { name: 'Mis en forme' }).click();
  const mef = page.locator('#apercu-mef');
  await expect(mef.locator('h1')).toHaveText('Essai');
  await expect(mef).toContainText('<script>window.__pwn = 1</script>');
  await expect(mef).toContainText('Texte <img src=x onerror="window.__pwn = 2"> fin x');
  await expect(mef.locator('td')).toHaveText('<b>b</b>');
  expect(await mef.locator('script, img, b, a').count()).toBe(0);
  expect(await page.evaluate(() => window.__pwn)).toBeUndefined();
  await expect(page.getByRole('button', { name: 'Mis en forme' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Mis en forme' }).click();
  await expect(page.locator('#apercu-contenu')).toBeVisible();
  await expect(mef).toBeHidden();
  await page.keyboard.press('Escape');
  const { octets } = await versWord(page, 'piege2.md', md);
  const d = await lireDocx(page, octets);
  expect(d.parties['word/document.xml']).toContain('&lt;script&gt;window.__pwn = 1&lt;/script&gt;');
  expect(d.parties['word/_rels/document.xml.rels']).not.toContain('javascript');
  expect(await page.evaluate(() => window.__pwn)).toBeUndefined();
});

test('PDF : impression du document seul, sur plusieurs pages, puis tout remis en place', async ({ page }) => {
  const lignes = Array.from({ length: 120 }, (_, k) => `Paragraphe numéro ${k + 1} : du texte pour remplir la page.`);
  const md = '# Rapport long\n\n' + lignes.join('\n\n') + '\n\nDernier paragraphe du rapport.\n';
  await page.evaluate(m => traiterFichiers([Fab.texte('rapport.md', m)]), md);
  // bouton PDF : window.print remplacé pour observer ce qui serait imprimé
  await page.evaluate(() => {
    window.print = () => {
      const z = document.getElementById('mpds-impression');
      window.__imprime = { titre: document.title, h1: z.querySelector('h1').textContent, classe: document.documentElement.className };
      setTimeout(() => dispatchEvent(new Event('afterprint')));
    };
  });
  await page.locator('.journal-item', { hasText: 'rapport.md' }).getByRole('button', { name: 'PDF', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__imprime)).toEqual({ titre: 'rapport', h1: 'Rapport long', classe: 'mpds-imprime' });
  await expect(page.locator('#mpds-impression')).toHaveCount(0);
  expect(await page.title()).toBe('My Personal Digital Space');
  // rendu d'impression réel : rail et journal masqués, document sur plusieurs pages, dernier paragraphe présent
  await page.evaluate(m => MPDS.markdown.preparerImpression(m, [], 'rapport'), md);
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.rail')).toBeHidden();
  await expect(page.locator('#journal-section')).toBeHidden();
  await expect(page.locator('#mpds-impression h1')).toBeVisible();
  const pdf = await page.pdf({ format: 'A4' });
  const r = await page.evaluate(async o => {
    const d = await (await MPDS.pdfjs.ouvrir(new Uint8Array(o).buffer)).promise, t = [];
    for (let i = 1; i <= d.numPages; i++) t.push((await (await d.getPage(i)).getTextContent()).items.map(x => x.str).join(''));
    return { pages: d.numPages, premier: t[0], dernier: t[t.length - 1] };
  }, [...pdf]);
  expect(r.pages).toBeGreaterThan(1);
  expect(r.premier).toContain('Rapport long');
  expect(r.premier).not.toContain('Convertir en Markdown');
  expect(r.dernier).toContain('Dernier paragraphe du rapport.');
});

test('Word : en-tête YAML (propriétés Obsidian) non repris dans le document', async ({ page }) => {
  const { octets } = await versWord(page, 'notes.md', '---\ntitle: "Secret"\ntags: [a]\n---\n# Notes\n\nCorps.\n');
  const doc = (await lireDocx(page, octets)).parties['word/document.xml'];
  expect(doc).toContain('Notes');
  expect(doc).not.toContain('Secret');
  // un texte simplement encadré de deux séparateurs n'est pas un en-tête : il reste
  const b = await versWord(page, 'cadre.md', '---\nTexte encadré\n---\nSuite.\n');
  expect((await lireDocx(page, b.octets)).parties['word/document.xml']).toContain('Texte encadré');
});

test('Notes de bas de page (produites par Convertir) : appels et textes gardés, Word et aperçu', async ({ page }) => {
  const md = 'Fin[^1] et suite[^2], encore[^3].\n\n[^1]: Ibid.\n[^2]: Voir "Le Monde"\n[^3]: https://exemple.fr/source\n';
  const { octets } = await versWord(page, 'notes2.md', md);
  const d = await lireDocx(page, octets), texte = d.parties['word/document.xml'].replace(/<[^>]+>/g, '');
  for (const t of ['Fin[^1] et suite[^2], encore[^3].', '[^1]: Ibid.', '[^2]: Voir &quot;Le Monde&quot;', '[^3]: https://exemple.fr/source']) expect(texte).toContain(t);
  expect(d.parties['word/_rels/document.xml.rels']).not.toContain('Ibid');
  await page.locator('.journal-item', { hasText: 'notes2.md' }).getByRole('button', { name: 'Aperçu' }).click();
  await page.getByRole('button', { name: 'Mis en forme' }).click();
  const mef = page.locator('#apercu-mef');
  await expect(mef).toContainText('Fin[^1] et suite[^2], encore[^3].');
  await expect(mef).toContainText('[^1]: Ibid.');
  await expect(mef).toContainText('[^2]: Voir "Le Monde"');
});

// Retours à la ligne : <br> des cellules (Excel Alt+Entrée, CSV) et sauts simples (adresses, signatures)
// doivent être de vrais sauts dans l'aperçu mis en forme, le PDF (même rendu) et le Word.
test('cellule sur plusieurs lignes (<br>) : vrai saut dans l\'aperçu et le Word, autre HTML laissé en texte', async ({ page }) => {
  const r = await page.evaluate(async () => {
    await traiterFichiers([Fab.texte('cell.csv', 'A,B\n"ligne 1\nligne 2",<b>gras</b>\n')]);
    const md = resultats[0].md + '\n\nX<BR />Y <br  > Z\n';
    const { fragment } = await MPDS.markdown.dom(md, []);
    const zone = document.createElement('div'); zone.append(fragment);
    const z = await JSZip.loadAsync(await MPDS.versWord.docx(md, []));
    const doc = await z.file('word/document.xml').async('text');
    return { md, brCellule: zone.querySelectorAll('td br').length, brTotal: zone.querySelectorAll('br').length, texte: zone.textContent,
      wbr: (doc.match(/<w:br\/>/g) || []).length, brEchappe: doc.includes('&lt;br') };
  });
  expect(r.md).toContain('ligne 1<br>ligne 2');
  expect(r.brCellule).toBe(1);
  expect(r.brTotal).toBe(3);
  expect(r.texte).not.toMatch(/<br/i);
  expect(r.texte).toContain('<b>gras</b>');
  expect(r.wbr).toBe(3);
  expect(r.brEchappe).toBe(false);
});

test('saut de ligne simple : saut dans l\'aperçu, l\'impression PDF et le Word ; paragraphe ordinaire non haché', async ({ page }) => {
  const r = await page.evaluate(async () => {
    await traiterFichiers([Fab.texte('src.html', '<p>Un texte écrit\n   sur deux lignes dans le source.</p>')]);
    const ordinaire = resultats[0].md;
    const md = 'Jean Dupont\n12 rue X\n75000 Paris\n\n' + ordinaire + '\n';
    const { fragment } = await MPDS.markdown.dom(md, []);
    const zone = document.createElement('div'); zone.append(fragment);
    const fin = await MPDS.markdown.preparerImpression(md, [], 'essai');
    const brImpression = document.querySelectorAll('#mpds-impression br').length;
    fin();
    const z = await JSZip.loadAsync(await MPDS.versWord.docx(md, []));
    const doc = await z.file('word/document.xml').async('text');
    return { ordinaire, brApercu: zone.querySelectorAll('br').length, brImpression, premier: zone.querySelector('p').innerHTML,
      wbr: (doc.match(/<w:br\/>/g) || []).length, fusionne: doc.includes('Dupont 12') };
  });
  expect(r.ordinaire).toBe('Un texte écrit sur deux lignes dans le source.');
  expect(r.premier).toBe('Jean Dupont<br>12 rue X<br>75000 Paris');
  expect(r.brApercu).toBe(2);
  expect(r.brImpression).toBe(2);
  expect(r.wbr).toBe(2);
  expect(r.fusionne).toBe(false);
});
