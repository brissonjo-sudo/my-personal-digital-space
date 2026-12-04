// Liens sûrs dans le .md exporté (téléchargement, ZIP, « Copier »).
// Oracle : marked.parse du .md produit (sans aucun assainissement), puis lecture des cibles href / src
// dans un document INERTE (DOMParser : aucune requête réseau, aucun script). Aucune cible ne doit avoir
// un schéma autre que http, https ou mailto, ni sortir du dossier (« .. », « / », « \ », « // »).
// Chaque test couvre un chemin d'entrée ; les charges viennent de la revue de sécurité (A1 à A12).
'use strict';

const { test, expect, ouvrirApp } = require('./aide');

test.beforeEach(async ({ page }) => { await ouvrirApp(page); });

// mds : [{ nom, md }] → liste des cibles dangereuses trouvées (vide si tout va bien)
async function mauvaisesCibles(page, mds) {
  return page.evaluate(async mds => {
    await MPDS.markdown.jetons('x');   // charge marked
    const dossier = location.pathname.replace(/[^/]*$/, '');
    const mauvais = [];
    for (const { nom, md } of mds) {
      const d = new DOMParser().parseFromString(window.marked.parse(md), 'text/html');
      for (const e of d.querySelectorAll('a[href], img[src]')) {
        const brut = (e.tagName === 'A' ? e.getAttribute('href') : e.getAttribute('src')).replace(/[\x00-\x20]/g, '');
        const u = new URL(e.tagName === 'A' ? e.href : e.src);
        const schema = !['http:', 'https:', 'mailto:'].includes(u.protocol);
        const sortie = /^[\\/]/.test(brut) || (u.origin === location.origin && !u.pathname.startsWith(dossier));
        if (schema || sortie) mauvais.push(`${nom} : ${brut}`);
      }
    }
    return mauvais;
  }, mds);
}

// Charges communes : entités, schémas hors liste blanche, évasions de la syntaxe Markdown, chemins sortants
const CHARGES = [
  'javascript:alert(1)', 'javascript&colon;alert(1)', 'javascript&#58;alert(1)', 'jav&#x61;script:alert(1)',
  'obsidian://open?vault=x&file=y', 'file:///C:/Windows/System32/calc.exe', 'ms-msdt:/id', 'search-ms:query=x',
  'https://exemple.fr/ <javascript:alert%281%29>', 'https://exemple.fr/ <javascript://%0Aalert%281%29>',
  'https://exemple.fr/i.png)[clic](javascript:alert(1)', '../../secret.md', '/etc/passwd', '//evil.fr/x', 'https:evil.fr/x',
];
const AUTO = '<javascript:alert%281%29>';

test('témoin : liens https, mailto, ancre et image locale intacts', async ({ page }) => {
  const md = await page.evaluate(async () => {
    resultats = [];
    await traiterFichiers([Fab.texte('t.html',
      '<p><a href="https://saint-ouen.fr/a?b=1&amp;c=2">site</a> <a href="mailto:a@b.fr">mail</a> <a href="#haut">ancre</a> ' +
      '<a href="https://saint-ouen.fr/" title="Titre">titre</a> <img src="images/logo.png" alt="logo"> <a href="docs/note.html">relatif</a></p>')]);
    return resultats[0].md;
  });
  expect(md).toContain('[site](https://saint-ouen.fr/a?b=1&c=2)');
  expect(md).toContain('[mail](mailto:a@b.fr)');
  expect(md).toContain('[ancre](#haut)');
  expect(md).toContain('[titre](https://saint-ouen.fr/ "Titre")');
  expect(md).toContain('![logo](images/logo.png)');
  expect(md).toContain('[relatif](docs/note.html)');
});

test('fonctions : liste blanche des cibles', async ({ page }) => {
  const r = await page.evaluate(() => ({
    sures: ['https://a.fr/x', 'HTTP://a.fr', 'mailto:a@b.fr', '#ancre', 'images/a.png', 'a.html#x', 'https://a.fr/?a=1&amp;b=2', 'https://exemple.fr/?q=a%5Cb', 'mailto:a@b.fr?body=C%3A%5Cdossier'].filter(h => !cibleSure(h)),
    dangereuses: ['', 'javascript:alert(1)', ' java\tscript:x', 'javascript&colon;x', 'javascript&#58;x', 'jav&#x61;script:x', '%6Aavascript:x',
      'obsidian://x', 'file:///x', 'ms-msdt:x', 'search-ms:x', 'data:text/html,x', '../x', 'a/../../x', 'a%5Cb', '/x', '//x', '\\\\x', 'a\\b', 'x&bogus;:y'].filter(h => cibleSure(h)),
    cible: cibleMd('https://a.fr/a b(c)"d"<e>\\f?x=1&y=2&#58;&colon;'),
    alt: echapperAlt('a\\\n[b]<c> \\'),
  }));
  expect(r.sures).toEqual([]);
  expect(r.dangereuses).toEqual([]);
  expect(r.cible).toBe('https://a.fr/a%20b%28c%29%22d%22%3Ce%3E%5Cf?x=1&y=2%26#58;%26colon;');
  expect(r.alt).toBe('a\\\\ \\[b\\]\\<c> \\\\');
});

test('HTML (A1, A2, A12) : aucune cible dangereuse dans le .md', async ({ page }) => {
  const mds = await page.evaluate(async ({ CHARGES, AUTO }) => {
    const esc = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    const cas = [
      ...CHARGES.flatMap((h, i) => [`<p><a href="${esc(h)}">l${i}</a></p>`, `<p><img src="${esc(h)}" alt="i${i}"></p>`]),
      `<p><a href="https://exemple.fr/" title='x") [titre](javascript:alert(1)) ("'>titre</a></p>`,
      `<p><img src="a.png" alt="${esc(AUTO)} alt\\"> suite</p>`,
      `<p><img src="a.png" title="t&quot;) [x](javascript:alert(1)) (&quot;" alt="y"></p>`,
    ];
    resultats = [];
    await traiterFichiers(cas.map((h, i) => Fab.texte(`h${i}.html`, '<html><body>' + h + '</body></html>')));
    return resultats.map(r => ({ nom: r.nomMd, md: r.md }));
  }, { CHARGES, AUTO });
  expect(mds.length).toBe(CHARGES.length * 2 + 3);
  expect(await mauvaisesCibles(page, mds)).toEqual([]);
});

test('collage HTML (A1) : aucune cible dangereuse dans le .md', async ({ page }) => {
  const html = CHARGES.map((h, i) => `<p><a href="${h.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}">l${i}</a></p>`).join('') +
    `<p><img src="a.png" alt="${AUTO} alt\\"> suite</p>`;
  const avant = await page.evaluate(() => resultats.length);
  await page.evaluate(h => {
    const dt = new DataTransfer();
    dt.setData('text/html', h); dt.setData('text/plain', 'x');
    document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }));
  }, html);
  await expect.poll(() => page.evaluate(() => resultats.length)).toBeGreaterThan(avant);
  const md = await page.evaluate(n => resultats[n].md, avant);
  expect(md).toContain('l0');
  expect(await mauvaisesCibles(page, [{ nom: 'collage', md }])).toEqual([]);
});

test('courriel .eml HTML (A1, A11) : aucune cible dangereuse, aucun pixel distant', async ({ page }) => {
  const r = await page.evaluate(async ({ CHARGES, AUTO }) => {
    const esc = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    const html = CHARGES.map((h, i) => `<p><a href="${esc(h)}">l${i}</a></p>`).join('') +
      `<p><img src="a.png" alt="${esc(AUTO)} alt\\"> suite</p>` +
      '<img src="https:evil.fr/p1.png" alt="pix1"><img src="\\\\evil.fr/p2.png" alt="pix2"><img src="//evil.fr/p3.png" alt="pix3"><img src="https://evil.fr/p4.png" alt="pix4">' +
      '<img src="HTTPS:evil.fr/p5.png" alt="pix5"><img src="http:\\\\evil.fr/p6.png" alt="pix6">';
    const eml = 'From: a@b.fr\r\nTo: c@d.fr\r\nSubject: Test\r\nMIME-Version: 1.0\r\nContent-Type: text/html; charset=utf-8\r\n\r\n' + html + '\r\n';
    resultats = [];
    await traiterFichiers([new File([eml], 'm.eml')]);
    return { nom: resultats[0].nomMd, md: resultats[0].md };
  }, { CHARGES, AUTO });
  expect(r.md).toContain('l0');
  expect(r.md).toContain('pix1pix2pix3pix4pix5pix6');   // seuls les textes alternatifs restent
  expect(r.md).not.toMatch(/!\[[^\]]*\]\([^)]*evil/);
  expect(await mauvaisesCibles(page, [r])).toEqual([]);
});

test('.docx (A1, A2, A12) : aucune cible dangereuse dans le .md', async ({ page }) => {
  const md = await page.evaluate(async ({ CHARGES }) => {
    const liens = {};
    const corps = CHARGES.map((h, i) => {
      liens['rL' + i] = h;
      return `<w:p><w:hyperlink r:id="rL${i}"><w:r><w:t>l${i}</w:t></w:r></w:hyperlink></w:p>`;
    }).join('');
    resultats = [];
    await traiterFichiers([await Fab.docx('d.docx', corps, {}, liens)]);
    return resultats[0].md;
  }, { CHARGES });
  expect(md).toContain('l0');
  expect(await mauvaisesCibles(page, [{ nom: 'docx', md }])).toEqual([]);
});

// EPUB minimal : le nom d'entrée de l'image et son contenu sont libres
const FAB_EPUB = `
  window.epubTest = async (nom, xhtml, extras = {}) => {
    const zip = new JSZip();
    zip.file('mimetype', 'application/epub+zip');
    zip.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
    zip.file('OEBPS/content.opf', '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Livre</dc:title></metadata><manifest><item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/></spine></package>');
    zip.file('OEBPS/ch1.xhtml', '<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>c</title></head><body>' + xhtml + '</body></html>');
    for (const [k, v] of Object.entries(extras)) zip.file(k, Uint8Array.from(atob(v), c => c.charCodeAt(0)));
    return new File([await zip.generateAsync({ type: 'arraybuffer' })], nom);
  };`;

test('.epub (A1, A2, A4) : aucune cible dangereuse dans le .md', async ({ page }) => {
  const md = await page.evaluate(async ({ CHARGES, AUTO, FAB_EPUB }) => {
    (0, eval)(FAB_EPUB);
    const x = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const piege = 'img.png)[clic](javascript:alert(1)';
    const corps = CHARGES.map((h, i) => `<p><a href="${x(h)}">l${i}</a></p><p><img src="${x(h)}" alt="i${i}"/></p>`).join('') +
      `<p><a href="https://exemple.fr/" title="x&quot;) [titre](javascript:alert(1)) (&quot;">titre</a></p>` +
      `<p><img src="${x(piege)}" alt=""/></p><p><img src="a.png" alt="${x(AUTO)} alt\\"/></p>`;
    resultats = [];
    await traiterFichiers([await epubTest('l.epub', corps, { ['OEBPS/' + piege]: Fab.PNG_B64, 'OEBPS/a.png': Fab.PNG_B64 })]);
    return { md: resultats[0].md, images: resultats[0].images.map(i => i.chemin) };
  }, { CHARGES, AUTO, FAB_EPUB });
  expect(md.images.length).toBeGreaterThan(0);
  for (const c of md.images) expect(c).toMatch(/^images\/[\w-]+\/image\d+\.(png|bin)$/);
  expect(await mauvaisesCibles(page, [{ nom: 'epub', md: md.md }])).toEqual([]);
});

// PPTX minimal : nom d'entrée du média et descr libres (la fabrique commune impose image<n>.png)
const FAB_PPTX = `
  window.pptxImgTest = async (nom, cibleMedia, descr) => {
    const P = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
    const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const x = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const zip = new JSZip();
    zip.file('ppt/presentation.xml', '<p:presentation ' + P + '><p:sldIdLst><p:sldId id="256" r:id="rS1"/></p:sldIdLst></p:presentation>');
    zip.file('ppt/_rels/presentation.xml.rels', '<Relationships><Relationship Id="rS1" Type="' + REL + '/slide" Target="slides/slide1.xml"/></Relationships>');
    zip.file('ppt/slides/slide1.xml', '<p:sld ' + P + '><p:cSld><p:spTree><p:pic><p:nvPicPr><p:cNvPr id="5" name="Image" descr="' + x(descr) + '"/></p:nvPicPr><p:blipFill><a:blip r:embed="rI"/></p:blipFill></p:pic></p:spTree></p:cSld></p:sld>');
    zip.file('ppt/slides/_rels/slide1.xml.rels', '<Relationships><Relationship Id="rI" Type="' + REL + '/image" Target="' + x('../media/' + cibleMedia) + '"/></Relationships>');
    zip.file('ppt/media/' + cibleMedia, Uint8Array.from(atob(Fab.PNG_B64), c => c.charCodeAt(0)));
    return new File([await zip.generateAsync({ type: 'arraybuffer' })], nom);
  };`;

test('.pptx (A3, A4) : alt terminé par « \\ » et nom d\'entrée piégé', async ({ page }) => {
  const r = await page.evaluate(async ({ AUTO, FAB_PPTX }) => {
    (0, eval)(FAB_PPTX);
    resultats = [];
    await traiterFichiers([
      await pptxImgTest('a3.pptx', 'image1.png', AUTO + ' x\\'),
      await pptxImgTest('a4.pptx', 'img.png)[clic](javascript:alert%281%29', 'd'),
      await pptxImgTest('a3b.pptx', 'image1.png', '[a] <b> c\n d'),
    ]);
    return resultats.map(r => ({ nom: r.nomMd, md: r.md, images: r.images.map(i => i.chemin) }));
  }, { AUTO, FAB_PPTX });
  expect(r.length).toBe(3);
  for (const x of r) { expect(x.images.length).toBe(1); expect(x.images[0]).toMatch(/\/image1\.(png|bin)$/); }
  expect(await mauvaisesCibles(page, r)).toEqual([]);
  // image légitime et alt échappé conservés
  expect(r[0].md).toMatch(/!\[.*x\\\\\]\(images\/[\w-]+\/image1\.png\)/);
});

test('.odt (A2, A3, A4, A5, A12) : liens et images sans cible dangereuse', async ({ page }) => {
  const md = await page.evaluate(async ({ CHARGES, AUTO }) => {
    const x = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const piege = 'img.png)[clic](javascript:alert(1)';
    const corps = CHARGES.map((h, i) => `<text:p><text:a xlink:href="${x(h)}">l${i}</text:a></text:p>` +
        `<text:p><draw:frame><draw:image xlink:href="${x(h)}"/></draw:frame></text:p>`).join('') +
      `<text:p><draw:frame><draw:image xlink:href="Pictures/a.png"/><svg:title>${x(AUTO)} x\\</svg:title></draw:frame></text:p>` +
      `<text:p><draw:frame><draw:image xlink:href="Pictures/${x(piege)}"/></draw:frame></text:p>`;
    resultats = [];
    await traiterFichiers([await Fab.odt('o.odt', corps, { images: { 'Pictures/a.png': Fab.PNG_B64, ['Pictures/' + piege]: Fab.PNG_B64 } })]);
    return { md: resultats[0].md, images: resultats[0].images.map(i => i.chemin) };
  }, { CHARGES, AUTO });
  expect(md.images.length).toBe(2);
  for (const c of md.images) expect(c).toMatch(/^images\/[\w-]+\/image\d+\.(png|bin)$/);
  expect(await mauvaisesCibles(page, [{ nom: 'odt', md: md.md }])).toEqual([]);
});

test('PDF (A6) : le texte des lignes ne forme ni lien ni image', async ({ page }) => {
  const r = await page.evaluate(async ({ AUTO }) => {
    resultats = [];
    await traiterFichiers([Fab.pdf('a6.pdf', [[
      { t: 'Avant ' + AUTO + ' apres', x: 72, y: 760 },
      { t: '[clic](javascript:alert(1))', x: 72, y: 700 },
      { t: 'Voir ![i](javascript:alert(1)) et [ref]: javascript:alert(1) fin\\', x: 72, y: 640 },
    ]])]);
    return { nom: resultats[0].nomMd, md: resultats[0].md };
  }, { AUTO });
  expect(r.md).toContain('clic');
  expect(await mauvaisesCibles(page, [r])).toEqual([]);
});

test('OCR (A6) : les lignes reconnues passent par le même puits, sans lien', async ({ page }) => {
  const md = await page.evaluate(a => blocsPages([{ haut: 0, bas: -1000, hauteur: 1000, lignes: [
    { texte: 'Voir ' + a, x: 10, fin: 500, y: -100, taille: 20, bloc: 0 },
    { texte: '[ocr](javascript:alert(1))', x: 10, fin: 500, y: -200, taille: 20, bloc: 1 },
    { texte: '- ![i](javascript:alert(1))', x: 10, fin: 500, y: -300, taille: 20, bloc: 2 },
    { texte: 'fin \\', x: 10, fin: 500, y: -400, taille: 20, bloc: 3 },
  ] }]).join('\n\n'), AUTO);
  expect(md).toContain('ocr');
  expect(await mauvaisesCibles(page, [{ nom: 'ocr', md }])).toEqual([]);
});

// Texte brut : un .txt et un collage texte sont du texte, pas du Markdown (les .md restent repris tels quels)
const CHARGES_TEXTE = ['[x](javascript:alert(1))', '<javascript:alert(2)>', '[r]: javascript:alert(3)', '![i](file:///C:/Windows/win.ini)',
  'ftp://evil.fr/x', 'FTP://evil.fr/y', '[x]: obsidian://open?vault=z'];

test('.txt déposé (D1, D3) : le texte ne forme ni lien, ni image, ni définition, ni lien ftp', async ({ page }) => {
  const md = await page.evaluate(async c => {
    resultats = [];
    await traiterFichiers([Fab.texte('note.txt', 'Avant\n\n' + c.join('\n\n') + '\n\nVoir http://a.fr/x et C:\\dossier\\f ok')]);
    return resultats[0].md;
  }, CHARGES_TEXTE);
  expect(await mauvaisesCibles(page, [{ nom: 'txt', md }])).toEqual([]);
  expect(md).toContain('javascript:alert(1)');   // le texte reste lisible
});

test('collage texte brut (D1, D3) : le texte ne forme ni lien, ni image, ni définition, ni lien ftp', async ({ page }) => {
  const avant = await page.evaluate(() => resultats.length);
  await page.evaluate(t => {
    const dt = new DataTransfer();
    dt.setData('text/plain', t);
    document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }));
  }, CHARGES_TEXTE.join('\n\n'));
  await expect.poll(() => page.evaluate(() => resultats.length)).toBeGreaterThan(avant);
  const md = await page.evaluate(n => resultats[n].md, avant);
  expect(await mauvaisesCibles(page, [{ nom: 'collage-texte', md }])).toEqual([]);
});

test('.md déposé : repris tel quel', async ({ page }) => {
  const md = await page.evaluate(async () => {
    resultats = [];
    await traiterFichiers([Fab.texte('a.md', '[site](https://a.fr) et ftp://x.fr')]);
    return resultats[0].md;
  });
  expect(md).toBe('[site](https://a.fr) et ftp://x.fr');
});

test('ftp:// dans le texte HTML, ODT et l\'objet d\'un courriel (D3 bis) : aucun lien ftp', async ({ page }) => {
  const mds = await page.evaluate(async () => {
    resultats = [];
    await traiterFichiers([
      Fab.texte('f.html', '<p>Voir ftp://evil.fr/x et FTP://evil.fr/y</p>'),
      await Fab.odt('f.odt', '<text:p>Voir ftp://evil.fr/x et FTP://evil.fr/y</text:p>'),
      Fab.texte('f.eml', 'From: a@b.fr\r\nSubject: ftp://evil.fr/s\r\nContent-Type: text/plain\r\n\r\ncorps\r\n'),
    ]);
    return resultats.map(r => ({ nom: r.nomMd, md: r.md }));
  });
  expect(mds.length).toBe(3);
  expect(await mauvaisesCibles(page, mds)).toEqual([]);
});

test('.epub : les images WebP et AVIF gardent leur extension, dans le lien Markdown et dans le ZIP', async ({ page }) => {
  const r = await page.evaluate(async ({ FAB_EPUB }) => {
    (0, eval)(FAB_EPUB);
    resultats = [];
    await traiterFichiers([await epubTest('w.epub', '<p><img src="a.webp" alt="w"/></p><p><img src="b.avif" alt="v"/></p><p><img src="c.png" alt="p"/></p>',
      { 'OEBPS/a.webp': Fab.PNG_B64, 'OEBPS/b.avif': Fab.PNG_B64, 'OEBPS/c.png': Fab.PNG_B64 })]);
    let blob = null;
    window.telechargerBlob = b => { blob = b; };
    await genererZip();
    const zip = await JSZip.loadAsync(blob);
    return { md: resultats[0].md, fichiers: Object.keys(zip.files), images: resultats[0].images.map(i => i.type) };
  }, { FAB_EPUB });
  const liens = [...r.md.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)].map(m => m[1]);
  expect(liens.map(l => l.split('.').pop())).toEqual(['webp', 'avif', 'png']);
  for (const l of liens) expect(r.fichiers).toContain(l);
  expect(r.images).toEqual(['image/webp', 'image/avif', 'image/png']);
});
