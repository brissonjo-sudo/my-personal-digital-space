// Conversion de chaque format + comportement du journal et du ZIP.
'use strict';

const fs = require('fs');
const JSZip = require('jszip');
const { test, expect, ouvrirApp } = require('./aide');

test.beforeEach(async ({ page }) => { await ouvrirApp(page); });

// Convertit les fichiers produits par `fabrique` (exécutée dans la page) et
// renvoie le résumé journal + résultats.
async function convertir(page, fabrique, arg) {
  return page.evaluate(async ({ src, arg }) => {
    const fichiers = await (0, eval)('(' + src + ')')(arg);
    await traiterFichiers(fichiers);
    return __resume();
  }, { src: fabrique.toString(), arg });
}

test.describe('CSV / TSV', () => {
  test('virgule, tableau Markdown', async ({ page }) => {
    const r = await convertir(page, () => [Fab.texte('ventes.csv', 'a,b,c\n1,2,3\n4,5,6\n')]);
    expect(r.resultats[0].md).toBe('# ventes\n\n| a | b | c |\n| --- | --- | --- |\n| 1 | 2 | 3 |\n| 4 | 5 | 6 |\n');
  });

  test('point-virgule détecté automatiquement (export Excel français)', async ({ page }) => {
    const r = await convertir(page, () => [Fab.texte('fr.csv', 'nom;ville\nDupont;Saint-Ouen\n')]);
    expect(r.resultats[0].md).toContain('| Dupont | Saint-Ouen |');
  });

  test('TSV', async ({ page }) => {
    const r = await convertir(page, () => [Fab.texte('t.tsv', 'x\ty\n1\t2\n')]);
    expect(r.resultats[0].md).toContain('| 1 | 2 |');
  });

  test('barres verticales échappées et retours à la ligne en <br>', async ({ page }) => {
    const r = await convertir(page, () => [Fab.texte('e.csv', 'a,b\n"x|y","l1\nl2"\n')]);
    expect(r.resultats[0].md).toContain('| x\\|y | l1<br>l2 |');
  });

  test('encodage Windows-1252 et UTF-8 avec BOM', async ({ page }) => {
    const r = await convertir(page, () => [
      Fab.texte('w.csv', 'commune\nÉpinay\n', 'windows-1252'),
      Fab.texte('b.csv', 'commune\nÉpinay\n', 'utf-8-bom'),
    ]);
    for (const res of r.resultats) expect(res.md).toContain('| Épinay |');
  });
});

test('TXT : titre + contenu', async ({ page }) => {
  const r = await convertir(page, () => [Fab.texte('note.txt', '  Bonjour\nLigne 2  \n', 'windows-1252')]);
  expect(r.resultats[0].md).toBe('# note\n\nBonjour\nLigne 2\n');
});

test('HTML : titres et tableaux convertis, scripts et styles retirés', async ({ page }) => {
  const r = await convertir(page, () => [Fab.texte('page.html',
    '<html><head><style>p{color:red}</style></head><body><h1>Titre</h1><script>alert(1)</script>' +
    '<p>Texte <strong>gras</strong></p><table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table></body></html>')]);
  const md = r.resultats[0].md;
  expect(md).toContain('# Titre');
  expect(md).toContain('Texte **gras**');
  expect(md).toContain('| A | B |\n| --- | --- |\n| 1 | 2 |');
  expect(md).not.toMatch(/alert|color:red/);
});

test('DOCX : titres et paragraphes', async ({ page }) => {
  const r = await convertir(page, async () => [await Fab.docx('rapport.docx',
    Fab.docxPara('Introduction', 'Heading1') + Fab.docxPara('Premier paragraphe.'))]);
  expect(r.journal[0].statut).toBe('ok');
  expect(r.resultats[0].md).toContain('# Introduction');
  expect(r.resultats[0].md).toContain('Premier paragraphe.');
});

test('DOCX : lien sans adresse (relation sans Target) : texte gardé, autres liens intacts, pas d\'erreur', async ({ page }) => {
  const r = await convertir(page, async () => {
    const lien = (rId, t) => `<w:hyperlink r:id="${rId}"><w:r><w:t>${t}</w:t></w:r></w:hyperlink>`;
    return [await Fab.docx('liens.docx',
      `<w:p><w:r><w:t xml:space="preserve">Voir </w:t></w:r>${lien('rIdVide', 'le site')}<w:r><w:t xml:space="preserve"> et </w:t></w:r>${lien('rIdBon', 'la mairie')}<w:r><w:t>.</w:t></w:r></w:p>`
      + `<w:p><w:hyperlink r:id="rIdVide2"><w:r><w:t xml:space="preserve">imbriqué </w:t></w:r>${lien('rIdVide', 'interne')}</w:hyperlink></w:p>`
      + `<w:p><w:hyperlink w:anchor="haut"><w:r><w:t>ancre</w:t></w:r></w:hyperlink></w:p>`,
      {}, { rIdVide: null, rIdVide2: null, rIdBon: 'https://exemple.fr/' })];
  });
  expect(r.journal[0].statut).toBe('ok');
  expect(r.resultats[0].md).toContain('Voir le site et [la mairie](https://exemple.fr/).');
  expect(r.resultats[0].md).toContain('imbriqué interne');
  expect(r.resultats[0].md).toContain('[ancre](#haut)');
});

test.describe('PDF', () => {
  test('texte extrait page par page', async ({ page }) => {
    const r = await convertir(page, () => [Fab.pdf('arrete.pdf', [
      [{ t: 'Arrêté municipal n° 42', x: 72, y: 760 }],
      [{ t: 'Article 2 – dispositions', x: 72, y: 760 }],
    ])]);
    const md = r.resultats[0].md;
    expect(r.journal[0].statut).toBe('ok');
    expect(md).toMatch(/^# arrete\n/);
    expect(md).toContain('Arrêté municipal n° 42');
    expect(md).toContain('Article 2 – dispositions');
    expect(md.indexOf('Arrêté')).toBeLessThan(md.indexOf('Article 2'));
  });

  // Essai réel : un PDF sans texte ni image (ou de moins de 20 caractères) était annoncé « scan », OCR proposé en vain
  test('PDF sans texte ni image : signalé vide, pas de scan, pas d\'OCR proposé', async ({ page }) => {
    const r = await convertir(page, () => [Fab.pdf('vide.pdf', [[]])]);
    expect(r.journal[0].statut).toBe('warn');
    expect(r.journal[0].msg).toBe('PDF sans texte ni image : rien à convertir.');
    expect(r.resultats[0].md).toContain('ni texte extractible ni image');
    expect(r.resultats[0].md).not.toContain('scan');
    await expect(page.locator('.journal-actions-item button', { hasText: 'OCR' })).toHaveCount(0);
  });

  test('PDF très court sans image (< 20 caractères) : converti tel quel', async ({ page }) => {
    const r = await convertir(page, () => [Fab.pdf('visa.pdf', [[{ t: 'Vu le 12/03', x: 72, y: 700 }]])]);
    expect(r.journal[0].statut).toBe('ok');
    expect(r.resultats[0].md).toContain('Vu le 12/03');
    expect(r.resultats[0].md).not.toContain('scan');
  });

  test('PDF scanné presque sans texte (image) : toujours signalé scan, OCR proposé', async ({ page }) => {
    const r = await convertir(page, async () => [await Fab.pdfScanne('scan.pdf', [['Courrier']])]);
    expect(r.journal[0].statut).toBe('warn');
    expect(r.resultats[0].md).toContain('semble être un scan');
    await expect(page.locator('.journal-actions-item button', { hasText: 'OCR' })).toHaveCount(1);
  });
});

test('XLSX : une section par feuille, feuille vide signalée', async ({ page }) => {
  const r = await convertir(page, async () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Nom', 'Âge'], ['Alice', 'trente']]), 'Agents');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([]), 'Vide');
    return [await Fab.classeur('rh.xlsx', wb)];
  });
  const md = r.resultats[0].md;
  expect(md).toContain('## Feuille : Agents');
  expect(md).toContain('| Nom | Âge |\n| --- | --- |\n| Alice | trente |');
  expect(md).toContain('## Feuille : Vide');
  expect(md).toContain('_(feuille vide)_');
});

test('PPTX : texte de chaque diapositive', async ({ page }) => {
  const r = await convertir(page, async () => [await Fab.pptx('pres.pptx', [
    { formes: [Fab.pptxTitre('Bilan'), Fab.pptxCorps(['Point A & B'])] },
    { formes: [Fab.pptxTitre('Suite')] },
  ])]);
  const md = r.resultats[0].md;
  expect(r.journal[0].statut).toBe('ok');
  expect(md).toContain('Bilan');
  expect(md).toContain('Point A & B');
  expect(md.indexOf('Bilan')).toBeLessThan(md.indexOf('Suite'));
});

test.describe('formats refusés', () => {
  test('ancien Word (.doc) : message d\'orientation', async ({ page }) => {
    const r = await convertir(page, () => [Fab.texte('vieux.doc', 'x')]);
    expect(r.journal[0].statut).toBe('err');
    expect(r.journal[0].msg).toContain('enregistrez en .docx');
    expect(r.resultats).toHaveLength(0);
  });

  test('extension inconnue', async ({ page }) => {
    const r = await convertir(page, () => [Fab.texte('image.bmp', 'x')]);
    expect(r.journal[0].msg).toBe('Format non pris en charge : .bmp');
  });

  test('fichier corrompu : erreur dans le journal, les autres fichiers continuent', async ({ page }) => {
    const r = await convertir(page, () => [Fab.texte('casse.pptx', 'pas un zip'), Fab.texte('ok.txt', 'ok')]);
    expect(r.journal.find(j => j.nom === 'casse.pptx').statut).toBe('err');
    expect(r.journal.find(j => j.nom === 'ok.txt').statut).toBe('ok');
  });
});

test('journal dans l\'ordre de dépôt malgré la conversion parallèle', async ({ page }) => {
  const r = await convertir(page, () => ['a', 'b', 'c', 'd', 'e', 'f'].map(n => Fab.texte(n + '.txt', n)));
  expect(r.journal.map(j => j.nom)).toEqual(['a.txt', 'b.txt', 'c.txt', 'd.txt', 'e.txt', 'f.txt']);
});

test('ZIP : un .md par fichier, homonymes renommés', async ({ page }) => {
  await convertir(page, () => [Fab.texte('rapport.txt', 'un'), Fab.texte('rapport.csv', 'a\n1\n')]);
  await expect(page.locator('#btn-zip')).toBeVisible();
  const [telechargement] = await Promise.all([page.waitForEvent('download'), page.click('#btn-zip')]);
  const zip = await JSZip.loadAsync(fs.readFileSync(await telechargement.path()));
  expect(Object.keys(zip.files).sort()).toEqual(['rapport.md', 'rapport_2.md']);
});

test('Vider réinitialise le journal et les résultats', async ({ page }) => {
  await convertir(page, () => [Fab.texte('a.txt', 'a'), Fab.texte('b.txt', 'b')]);
  await page.click('#btn-vider');
  await expect(page.locator('#journal-section')).toBeHidden();
  expect(await page.evaluate(() => resultats.length)).toBe(0);
});

test('liens javascript: dans les cellules CSV/Excel, le texte PowerPoint et le courriel : aucune cible dangereuse, même contournée', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const charges = [
      '[x](javascript:alert(1))', '[x](JaVaScRiPt:alert(1))', '[x]( \tjavascript:alert(1))', '[x](<java\tscript:alert(1)>)',
      '[x](&#106;avascript:alert(1))', '[x](&#x6A;avascript:alert(1))', '[x](javascript&colon;alert(1))',
      '<javascript:alert(1)>', '<JaVaScRiPt:alert(1)>', '[x](data:text/html;base64;PHNjcmlwdD4=)', '[x](vbscript:msgbox(1))',
      '[x](javascript:alert((1)))', '![i](javascript:alert(1))', '[a [b] c](javascript:alert(1))', '[a\\]b](javascript:alert(1))',
      '[a\\\\](javascript:alert(1))', 'a\\[x\\](javascript:alert(1))', '[x](javascript:alert(1) "t")', '[![i](a.png)](javascript:alert(1))', '[x][r] [r]: javascript:alert(1)',
    ];
    await MPDS.markdown.jetons('x');   // charge marked
    // rendu par marked.parse, sans aucun assainissement ; cibles résolues comme le ferait un navigateur
    const dangereux = md => {
      const d = new DOMParser().parseFromString(window.marked.parse(md), 'text/html');
      return [...d.querySelectorAll('a[href], img[src]')].map(e => e.getAttribute('href') || e.getAttribute('src'))
        .filter(h => /^(javascript|vbscript|data):/i.test(new DOMParser().parseFromString('<a href="' + h.replace(/"/g, '&quot;') + '">', 'text/html').querySelector('a').href.replace(/[\x00-\x20]/g, '')));
    };
    const mauvais = [];
    for (const c of charges) {
      const eml = 'From: a@b.fr\r\nSubject: t\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nA ' + c + ' B\r\n\r\n[r]: javascript:alert(1)\r\n';
      const pptx = await Fab.pptx('p.pptx', [{ formes: [Fab.pptxTitre('T'), Fab.pptxZone(['A ' + c + ' B', '[r]: javascript:alert(1)']), Fab.pptxTableau([['c'], [c]])] }]);
      resultats = [];
      await traiterFichiers([Fab.texte('t.csv', 'H\n"A ' + c.replace(/"/g, '""') + ' B"\n'), Fab.texte('m.eml', eml), pptx]);
      if (resultats.length !== 3) mauvais.push('3 résultats attendus : ' + c);
      for (const x of resultats) if (dangereux(x.md).length) mauvais.push(x.nom + ' : ' + c);
    }
    // texte normal avec crochets, chevrons et barres obliques : affiché à l'identique dans l'aperçu
    const normal = 'Voir [1] et [note] puis <b> dans C:\\dossier\\fichier.txt et a\\[b';
    resultats = [];
    await traiterFichiers([Fab.texte('n.csv', 'H\n"' + normal + '"\n'), Fab.texte('n.eml', 'From: a@b.fr\r\nSubject: t\r\nContent-Type: text/plain\r\n\r\n' + normal + '\r\n'),
      await Fab.pptx('n.pptx', [{ formes: [Fab.pptxTitre('T'), Fab.pptxZone([normal])] }])]);
    const affiches = [];
    for (const x of resultats) {
      const { fragment } = await MPDS.markdown.dom(x.md, []);
      const z = document.createElement('div'); z.append(fragment);
      affiches.push(z.textContent.includes(normal));
    }
    // 100 000 crochets : temps linéaire
    const t0 = performance.now();
    echapperLiens('['.repeat(100000));
    return { mauvais, affiches, ms: performance.now() - t0 };
  });
  expect(r.mauvais).toEqual([]);
  expect(r.affiches).toEqual([true, true, true]);
  expect(r.ms).toBeLessThan(200);
});

// Les titres générés (nom de fichier, nom de feuille, titre de diapositive, sujet et expéditeur de courriel) viennent du fichier : ils ne doivent pas former de lien dans le .md
test('liens javascript: dans les titres générés (nom de fichier, feuille, diapositive, courriel, EPUB) : échappés, aucun lien dans l\'aperçu', async ({ page }) => {
  const r = await page.evaluate(async () => {
    await MPDS.markdown.jetons('x');
    const dangereux = md => {
      const d = new DOMParser().parseFromString(window.marked.parse(md), 'text/html');
      return [...d.querySelectorAll('a[href], img[src]')].map(e => e.getAttribute('href') || e.getAttribute('src'))
        .filter(h => /^(javascript|vbscript|data):/i.test(h.replace(/[\x00-\x20]/g, '')))
        .concat([...d.querySelectorAll('[onerror]')].map(() => 'onerror'));
    };
    const P = ['[x](javascript:alert(1))', '<javascript:alert(1)>', '<a href="javascript:alert(1)">x</a>', '<img src=x onerror=alert(1)>'];
    const sortie = {};
    for (const [i, c] of P.entries()) {
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, { A1: { t: 's', v: 'a' }, '!ref': 'A1' }, 'Feuille' + i);
      // SheetJS refuse ces noms à l'écriture, un fichier forgé peut les porter : on les pose dans workbook.xml
      const zip = await JSZip.loadAsync(await (await Fab.classeur('z.xlsx', wb)).arrayBuffer());
      zip.file('xl/workbook.xml', (await zip.file('xl/workbook.xml').async('text')).replace('name="Feuille' + i + '"', 'name="' + c.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;') + '"'));
      const xlsx = new File([await zip.generateAsync({ type: 'blob' })], 'z.xlsx');
      const eml = 'From: ' + c + '\r\nTo: ' + c + '\r\nSubject: ' + c + '\r\nContent-Type: text/plain\r\n\r\ncorps\r\n';
      const pptx = await Fab.pptx('p.pptx', [{ formes: [Fab.pptxTitre(c), Fab.pptxZone(['x'])] }]);
      const odp = await Fab.odp('o.odp', '<draw:page draw:name="p1"><draw:frame presentation:class="title"><draw:text-box><text:p>' + c.replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</text:p></draw:text-box></draw:frame></draw:page>');
      const zipe = new JSZip();
      zipe.file('META-INF/container.xml', '<container><rootfiles><rootfile full-path="c.opf"/></rootfiles></container>');
      zipe.file('c.opf', '<package><metadata><dc:title xmlns:dc="http://purl.org/dc/elements/1.1/">' + c.replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</dc:title></metadata><manifest><item id="a" href="a.xhtml"/></manifest><spine><itemref idref="a"/></spine></package>');
      zipe.file('a.xhtml', '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title></head><body><p>x</p></body></html>');
      const epub = new File([await zipe.generateAsync({ type: 'blob' })], 'e.epub');
      resultats = [];
      const nom = i < 2 ? c : 'f' + i;   // « / » et « " » sont refusés dans un nom de fichier
      await traiterFichiers([Fab.texte(nom + '.csv', 'H\nv\n'), Fab.texte(nom + '.txt', 'v'), Fab.texte(nom + '.eml', 'From: a@b.fr\r\nContent-Type: text/plain\r\n\r\nx\r\n'),
        xlsx, Fab.texte('m.eml', eml), pptx, odp, epub, new File([''], nom + '.png')]);
      sortie[i] = resultats.map(x => ({ nom: x.nom, md: x.md, danger: dangereux(x.md) }));
    }
    return sortie;
  });
  const P = ['[x](javascript:alert(1))', '<javascript:alert(1)>', '<a href="javascript:alert(1)">x</a>', '<img src=x onerror=alert(1)>'];
  for (const i of [0, 1, 2, 3]) {
    const attendu = P[i].replace(/[[\]<]/g, '\\$&');
    expect(r[i].length).toBe(9);
    for (const x of r[i]) {
      expect(x.danger, x.nom).toEqual([]);
      if (i < 2 && /^[[<].*\.(csv|txt|png|eml)$/.test(x.nom)) expect(x.md, x.nom).toContain('# ' + attendu);
    }
    const md = nom => r[i].find(x => x.nom === nom).md;
    expect(md('z.xlsx')).toContain('## Feuille : ' + attendu);
    expect(md('m.eml')).toContain('# ' + attendu);
    expect(md('m.eml')).toContain('- **De :** ' + attendu);
    expect(md('p.pptx')).toContain('## Diapositive 1 : ' + attendu);
    expect(md('o.odp')).toContain('## Diapositive 1 : ' + attendu);
    expect(md('e.epub')).toContain('# ' + attendu);
  }
});

// Texte de LibreOffice et HTML : « < » coupé entre deux nœuds texte ou écrit en entité ne doit former ni lien automatique ni HTML brut
test('<javascript:…> et HTML brut dans le texte d\'un .odt, d\'un .odp, d\'un .html et d\'un .docx : aucun lien ni attribut actif dans l\'aperçu', async ({ page }) => {
  const r = await page.evaluate(async () => {
    await MPDS.markdown.jetons('x');
    const dangereux = md => {
      const d = new DOMParser().parseFromString(window.marked.parse(md), 'text/html');
      return [...d.querySelectorAll('a[href], img[src]')].map(e => e.getAttribute('href') || e.getAttribute('src'))
        .filter(h => /^(javascript|vbscript|data):/i.test(h.replace(/[\x00-\x20]/g, '')))
        .concat([...d.querySelectorAll('[onerror]')].map(() => 'onerror'));
    };
    const coupe = '<text:p>&lt;<text:span>javascript:alert(1)&gt;</text:span></text:p>';
    const html = '<p>&lt;javascript:alert(1)&gt; et &lt;a href="javascript:alert(1)"&gt;x&lt;/a&gt; et &lt;img src=x onerror=alert(1)&gt;</p>';
    resultats = [];
    await traiterFichiers([
      await Fab.odt('t.odt', coupe),
      await Fab.odp('p.odp', '<draw:page draw:name="p1"><draw:frame presentation:class="outline"><draw:text-box>' + coupe + '</draw:text-box></draw:frame></draw:page>'),
      Fab.texte('h.html', html),
      await Fab.docx('d.docx', Fab.docxPara(html.replace(/&lt;/g, '<').replace(/&gt;/g, '>'))),
    ]);
    return resultats.map(x => ({ nom: x.nom, md: x.md, danger: dangereux(x.md) })).sort((a, b) => a.nom.localeCompare(b.nom));
  });
  expect(r.map(x => x.nom)).toEqual(['d.docx', 'h.html', 'p.odp', 't.odt']);
  for (const x of r) expect(x.danger, x.nom + '\n' + x.md).toEqual([]);
});

test('« Vider » pendant une conversion : le résultat tardif est écarté et ne prend pas le nom d\'un autre', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const reel = convertir;
    let ouvrir; const porte = new Promise(res => { ouvrir = res; });
    let bloquer = true;
    window.convertir = async (...a) => { if (bloquer) await porte; return reel(...a); };
    const premiere = traiterFichiers([Fab.texte('a.txt', 'ancien')]);
    await new Promise(res => setTimeout(res, 50));
    document.getElementById('btn-vider').click();
    bloquer = false;
    await traiterFichiers([Fab.texte('a.txt', 'nouveau')]);
    ouvrir();
    await premiere;
    window.convertir = reel;
    return { liste: resultats.map(x => [x.nomMd, /nouveau/.test(x.md) ? 'nouveau' : 'ancien']), noms: [...nomsSortie], dossiers: [...dossiersImages] };
  });
  expect(r.liste).toEqual([['a.md', 'nouveau']]);
  expect(r.noms).toEqual(['a']);
  expect(r.dossiers).toEqual(['a']);
});
