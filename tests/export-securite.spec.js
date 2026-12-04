// Module PDF — export : ce que les pages gardées laissent voyager (revue de sécurité du 2026-12-04, constats B1 à B9).
// Chaque cas fabrique un PDF dont les secrets sont des marqueurs uniques compressés en Flate (invisibles dans les
// octets bruts), exporte en caviardage (page 1 gardée, page 2 caviardée) puis en extraction (page 1 seule), recharge
// chaque objet du fichier produit et cherche le marqueur dans les flux DÉCODÉS et dans les valeurs directes.
'use strict';

const { test, expect, ouvrirApp } = require('./aide');
const { pdfChiffre } = require('./pdf-chiffre');

test.beforeEach(async ({ page }) => {
  await ouvrirApp(page);
  await page.evaluate(async () => {
    await MPDS.chargerScript(MPDS.pdfExport.URL_LIB);
    const L = PDFLib, V = window.V = {};
    const textes = (o, acc) => {   // flux décodé, dictionnaires et tableaux directs, chaînes et noms décodés
      if (o instanceof L.PDFRawStream) {
        let s; try { s = new TextDecoder('latin1').decode(L.decodePDFRawStream(o).decode()); } catch { s = new TextDecoder('latin1').decode(o.contents); }
        acc.push(s); textes(o.dict, acc);
      } else if (o instanceof L.PDFDict) for (const [k, v] of o.entries()) { acc.push(k.decodeText ? k.decodeText() : String(k)); textes(v, acc); }
      else if (o instanceof L.PDFArray) o.asArray().forEach(x => textes(x, acc));
      else if (o instanceof L.PDFString || o instanceof L.PDFHexString) { acc.push(o.decodeText()); acc.push(o.asString ? o.asString() : ''); }
      else if (o instanceof L.PDFName) acc.push(o.decodeText ? o.decodeText() : String(o));
      else if (o) acc.push(String(o));
      return acc;
    };
    // marqueurs retrouvés dans le fichier (objet par objet) : { marqueur: [n° d'objets] }
    V.fuites = async (octets, marques) => {
      const dc = await L.PDFDocument.load(octets, { ignoreEncryption: true }), r = {};
      for (const m of marques) r[m] = [];
      for (const [ref, o] of dc.context.enumerateIndirectObjects()) {
        const t = textes(o, []).join('\n');
        for (const m of marques) if (t.includes(m)) r[m].push(ref.objectNumber);
      }
      return r;
    };
    V.sans = r => JSON.parse(JSON.stringify(r, (k, v) => (k === 'octets' ? undefined : v)));
    V.restes = f => f && Object.keys(f).filter(k => f[k].length);
    V.source = async (d, nom = 'a.pdf') => {
      const o = await d.save({ useObjectStreams: false });
      return { nom, octets: o.slice().buffer, doc: await (await MPDS.pdfjs.ouvrir(o.slice().buffer)).promise, brut: o };
    };
    V.p = (source, index, annots = []) => ({ source, index, rotation: 0, annots });
    V.zone = { type: 'caviar', x: 0, y: 0, w: 200, h: 200 };
    V.exp = async pages => {
      const avis = [], avisFichier = [];
      try { return { o: await MPDS.pdfExport.construire(pages, avis, avisFichier, []), avis: avis.concat(avisFichier) }; }
      catch (e) { return { erreur: e.message, avis: avis.concat(avisFichier) }; }
    };
    // cav : page 1 gardée, page 2 caviardée en entier ; ext : page 1 seule
    V.deuxModes = async (src, marques) => {
      const r = { source: await V.fuites(src.brut, marques) };
      for (const [m, pages] of [['cav', [V.p(src, 0), V.p(src, 1, [V.zone])]], ['ext', [V.p(src, 0)]]]) {
        const e = await V.exp(pages);
        r[m] = { erreur: e.erreur, avis: e.avis, restes: e.o ? V.restes(await V.fuites(e.o, marques)) : null };
        if (e.o) r[m].octets = e.o;
      }
      return r;
    };
    V.pixels = async (octets, n, pts) => {
      const d = await (await MPDS.pdfjs.ouvrir(octets.slice().buffer)).promise, p = await d.getPage(n), vue = p.getViewport({ scale: 1 });
      const cv = Object.assign(document.createElement('canvas'), { width: Math.round(vue.width), height: Math.round(vue.height) }), g = cv.getContext('2d');
      await p.render({ canvasContext: g, viewport: vue }).promise;
      const r = pts.map(([x, y]) => [...g.getImageData(Math.round(x), Math.round(y), 1, 1).data].slice(0, 3));
      d.destroy(); return r;
    };
    V.base = async () => {   // 2 pages 200×200, police maison
      const d = await L.PDFDocument.create(), ctx = d.context, N = L.PDFName.of.bind(L.PDFName);
      const police = ctx.register(ctx.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding' }));
      const p1 = d.addPage([200, 200]), p2 = d.addPage([200, 200]);
      p1.node.set(N('Resources'), ctx.obj({ Font: { F1: police } }));
      p1.node.set(N('Contents'), ctx.register(ctx.flateStream('BT /F1 12 Tf 10 150 Td (VISIBLE) Tj ET')));
      p2.node.set(N('Resources'), ctx.obj({ Font: { F1: police } }));
      p2.node.set(N('Contents'), ctx.register(ctx.flateStream('BT /F1 12 Tf 10 150 Td (PAGE2) Tj ET')));
      return { d, ctx, N, S: s => L.PDFString.of(s), police, p1, p2 };
    };
    V.image = (ctx, m, extra = {}) => ctx.register(ctx.flateStream(m.padEnd(64, '.'), { Type: 'XObject', Subtype: 'Image', Width: 8, Height: 8, ColorSpace: 'DeviceGray', BitsPerComponent: 8, ...extra }));
  });
});


test('B1 : le fichier joint à une annotation (/FS, /EF) ne voyage ni en caviardage ni en extraction, et l\'avis le dit', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { d, ctx, N, S, p1 } = await V.base();
    const ef = ctx.register(ctx.flateStream('Contenu joint : S_B1_ANNOT', { Type: 'EmbeddedFile' }));
    const fsp = ctx.register(ctx.obj({ Type: 'Filespec', F: S('joint.txt'), UF: S('joint.txt'), EF: { F: ef } }));
    p1.node.set(N('Annots'), ctx.obj([ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'FileAttachment', Rect: [10, 10, 30, 30], FS: fsp, Contents: S('Note') }))]));
    return V.sans(await V.deuxModes(await V.source(d), ['S_B1_ANNOT']));
  });
  expect(r.source.S_B1_ANNOT.length).toBeGreaterThan(0);   // le marqueur est bien dans l'original
  for (const m of ['cav', 'ext']) {
    expect([m, r[m].erreur]).toEqual([m, undefined]);
    expect([m, r[m].restes]).toEqual([m, []]);
    expect([m, r[m].avis.join(' ')]).toEqual([m, expect.stringContaining('les fichiers joints aux annotations')]);
  }
});

test('B1 : annotations de son, de vidéo, de média riche, 3D ou écran retirées des pages gardées', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { d, ctx, N, S, p1 } = await V.base();
    const flux = m => ctx.register(ctx.flateStream(m));
    const an = (st, extra) => ctx.register(ctx.obj({ Type: 'Annot', Subtype: st, Rect: [10, 10, 30, 30], ...extra }));
    p1.node.set(N('Annots'), ctx.obj([an('Sound', { Sound: flux('S_B1_SON') }), an('Movie', { Movie: { F: S('S_B1_FILM') } }),
      an('RichMedia', { RichMediaContent: { Assets: { Names: [S('a.swf'), flux('S_B1_RICH')] } } }), an('3D', { '3DD': flux('S_B1_3D') }),
      an('Screen', { MK: { Cap: S('S_B1_ECRAN') } })]));
    return V.sans(await V.deuxModes(await V.source(d), ['S_B1_SON', 'S_B1_FILM', 'S_B1_RICH', 'S_B1_3D', 'S_B1_ECRAN']));
  });
  expect(Object.values(r.source).every(x => x.length)).toBe(true);
  for (const m of ['cav', 'ext']) expect([m, r[m].erreur, r[m].restes]).toEqual([m, undefined, []]);
});

test('B2 : une clé privée d\'une page, d\'une police, d\'une image ou d\'un formulaire retenus ne fait pas sortir le flux de la page retirée', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const sortie = {};
    for (const porteur of ['page', 'police', 'image', 'forme', 'formePieceInfo']) for (const cible of ['contenuP2', 'imageP2']) {
      const { d, ctx, N, police, p1, p2 } = await V.base();
      const im1 = V.image(ctx, 'PUBLIQUE'), im2 = V.image(ctx, 'S_B2_IMG');
      const fm = ctx.register(ctx.flateStream('0 0 5 5 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10] }));
      p1.node.set(N('Resources'), ctx.obj({ Font: { F1: police }, XObject: { Im1: im1, Fm1: fm } }));
      p1.node.set(N('Contents'), ctx.register(ctx.flateStream('BT /F1 12 Tf 10 150 Td (VISIBLE) Tj ET q 20 0 0 20 10 20 cm /Im1 Do Q /Fm1 Do')));
      const c2 = ctx.register(ctx.flateStream('BT /F1 12 Tf 10 100 Td (S_B2_TXT) Tj ET q 20 0 0 20 100 20 cm /Im2 Do Q'));
      p2.node.set(N('Resources'), ctx.obj({ Font: { F1: police }, XObject: { Im2: im2 } }));
      p2.node.set(N('Contents'), c2);
      const v = cible === 'contenuP2' ? c2 : im2;
      if (porteur === 'page') p1.node.set(N('Xyz'), v);
      if (porteur === 'police') ctx.lookup(police).set(N('Xyz'), v);
      if (porteur === 'image') ctx.lookup(im1).dict.set(N('Xyz'), v);
      if (porteur === 'forme') ctx.lookup(fm).dict.set(N('Xyz'), v);
      if (porteur === 'formePieceInfo') ctx.lookup(fm).dict.set(N('PieceInfo'), ctx.obj({ Illustrator: { LastModified: PDFLib.PDFString.of('D:2026'), Private: v } }));
      sortie[porteur + '→' + cible] = V.sans(await V.deuxModes(await V.source(d), ['S_B2_TXT', 'S_B2_IMG']));
    }
    return sortie;
  });
  expect(r['page→imageP2'].source.S_B2_IMG.length).toBeGreaterThan(0);
  for (const [n, x] of Object.entries(r)) for (const m of ['cav', 'ext']) {
    expect([n, m, x[m].erreur ? 'refus' : x[m].restes]).toEqual([n, m, x[m].erreur ? 'refus' : []]);
  }
  // sur une clé privée, le refus est la règle (le flux n'est justifié par aucun chemin de dessin)
  for (const n of ['page→contenuP2', 'police→imageP2', 'image→contenuP2', 'forme→imageP2']) for (const m of ['cav', 'ext']) expect([n, m, !!r[n][m].erreur]).toEqual([n, m, true]);
});

test('B2 : pas de faux refus sur un PDF ordinaire (image à /Metadata, espace ICC, motif, police Type0 à /CIDSet, apparence d\'annotation)', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { d, ctx, N, S, police, p1 } = await V.base();
    const icc = ctx.register(ctx.flateStream('ICCPROFIL'.padEnd(64, '.'), { N: 1 }));
    const meta = ctx.register(ctx.flateStream('<x:xmpmeta>XMPIMG</x:xmpmeta>', { Type: 'Metadata', Subtype: 'XML' }));
    const im = V.image(ctx, 'IMAGEOK', { ColorSpace: [N('ICCBased'), icc], Metadata: meta });
    const sm = V.image(ctx, 'MASQUE');
    ctx.lookup(im).dict.set(N('SMask'), sm);
    const fm = ctx.register(ctx.flateStream('0 0 5 5 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10], PieceInfo: { App: { Private: ctx.register(ctx.flateStream('PIECEFORME')) } }, Group: { S: 'Transparency', CS: [N('ICCBased'), icc] } }));
    const ap = ctx.register(ctx.flateStream('0 0 5 5 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10] }));
    const fd = ctx.register(ctx.obj({ Type: 'FontDescriptor', FontName: 'X', Flags: 4, FontFile2: ctx.register(ctx.flateStream('FONTE')), CIDSet: ctx.register(ctx.flateStream('CIDSET')) }));
    const f0 = ctx.register(ctx.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: 'X', Encoding: 'Identity-H', ToUnicode: ctx.register(ctx.flateStream('TOUNI')),
      DescendantFonts: [ctx.obj({ Type: 'Font', Subtype: 'CIDFontType2', BaseFont: 'X', FontDescriptor: fd, CIDToGIDMap: ctx.register(ctx.flateStream('GIDMAP')) })] }));
    p1.node.set(N('Resources'), ctx.obj({ Font: { F1: police, F0: f0 }, XObject: { Im1: im, Fm1: fm }, ColorSpace: { Cs1: [N('ICCBased'), icc] } }));
    p1.node.set(N('Contents'), ctx.register(ctx.flateStream('BT /F1 12 Tf 10 150 Td (VISIBLE) Tj ET q 20 0 0 20 10 20 cm /Im1 Do Q /Fm1 Do /Cs1 cs 0.5 sc 0 0 5 5 re f')));
    p1.node.set(N('Annots'), ctx.obj([ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Stamp', Rect: [50, 50, 60, 60], AP: { N: ap } }))]));
    const src = await V.source(d), res = {};
    for (const [m, pages] of [['cav', [V.p(src, 0), V.p(src, 1, [V.zone])]], ['ext', [V.p(src, 0)]]]) {
      const e = await V.exp(pages);
      res[m] = { erreur: e.erreur, pages: e.o ? (await (await MPDS.pdfjs.ouvrir(e.o.slice().buffer)).promise).numPages : 0 };
    }
    return res;
  });
  expect(r).toEqual({ cav: { pages: 2 }, ext: { pages: 1 } });
});

test('B3 : en extraction, un repli « garder en cas de doute » ne garde pas l\'image homonyme de la page retirée', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const sortie = {}, H = 'BT /F1 12 Tf 10 150 Td (VISIBLE) Tj ET';
    for (const [nom, c1] of [['temoin', H], ['inconnu', H + ' BX /Im2 zz EX'], ['sansOperateur', H + ' /Im2 0 0 m 10 10 l S'], ['finDeFlux', H + ' /Im2'], ['EIintrouvable', H + ' BI /W 1 /H 1 /CS /G /BPC 8 ID x /Im2']]) {
      const { d, ctx, N, police, p1, p2 } = await V.base();
      const im2 = V.image(ctx, 'S_B3_IMG');
      d.catalog.Pages().set(N('Resources'), ctx.obj({ Font: { F1: police }, XObject: { Im2: im2 } }));
      p1.node.delete(N('Resources')); p2.node.delete(N('Resources'));
      p1.node.set(N('Contents'), ctx.register(ctx.flateStream(c1)));
      p2.node.set(N('Contents'), ctx.register(ctx.flateStream('q 50 0 0 50 0 0 cm /Im2 Do Q')));
      sortie[nom] = V.sans(await V.deuxModes(await V.source(d), ['S_B3_IMG']));
    }
    return sortie;
  });
  expect(r.temoin.source.S_B3_IMG.length).toBeGreaterThan(0);
  expect([r.temoin.ext.erreur, r.temoin.ext.restes]).toEqual([undefined, []]);   // témoin : pas de faux refus
  for (const n of ['inconnu', 'sansOperateur', 'finDeFlux', 'EIintrouvable']) for (const m of ['cav', 'ext']) {
    expect([n, m, r[n][m].erreur ? 'refus' : r[n][m].restes]).toEqual([n, m, r[n][m].erreur ? 'refus' : []]);
  }
  for (const n of ['inconnu', 'sansOperateur', 'finDeFlux', 'EIintrouvable']) expect([n, !!r[n].ext.erreur]).toEqual([n, true]);   // le refus est la règle
});

test('B3 : Supprimer puis Enregistrer (fichier sans la page retirée) est contrôlé comme l\'extraction', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { d, ctx, N, police, p1, p2, p3 = null } = await V.base();
    const im2 = V.image(ctx, 'S_B3_IMG');
    d.catalog.Pages().set(N('Resources'), ctx.obj({ Font: { F1: police }, XObject: { Im2: im2 } }));
    p1.node.delete(N('Resources')); p2.node.delete(N('Resources'));
    p1.node.set(N('Contents'), ctx.register(ctx.flateStream('BT /F1 12 Tf 10 150 Td (VISIBLE) Tj ET BX /Im2 zz EX')));
    p2.node.set(N('Contents'), ctx.register(ctx.flateStream('q 50 0 0 50 0 0 cm /Im2 Do Q')));
    const src = await V.source(d), e = await V.exp([V.p(src, 0)]), tout = await V.exp([V.p(src, 0), V.p(src, 1)]);
    return { supprime: e.erreur || null, complet: tout.erreur || null };
  });
  expect(r.supprime).toContain('impossible à garantir');
  expect(r.complet).toBeNull();   // aucune page retirée : rien à contrôler, le fichier complet s'enregistre
});

test('B4 : un calque à OFF reste caché dans le fichier produit ; les calques de la page retirée n\'y figurent pas', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { d, ctx, N, S, police, p1, p2 } = await V.base();
    const ocg = ctx.register(ctx.obj({ Type: 'OCG', Name: S('Masque') })), seul = ctx.register(ctx.obj({ Type: 'OCG', Name: S('S_B4_CALQUE_P2') }));
    p1.node.set(N('Resources'), ctx.obj({ Font: { F1: police }, Properties: { oc1: ocg } }));
    p1.node.set(N('Contents'), ctx.register(ctx.flateStream('BT /F1 12 Tf 10 150 Td (VISIBLE) Tj ET /OC /oc1 BDC 0 0 0 rg 50 20 80 40 re f EMC')));
    p2.node.set(N('Resources'), ctx.obj({ Font: { F1: police }, Properties: { oc2: seul } }));
    p2.node.set(N('Contents'), ctx.register(ctx.flateStream('/OC /oc2 BDC 0 0 0 rg 50 20 80 40 re f EMC')));
    d.catalog.set(N('OCProperties'), ctx.obj({ OCGs: [ocg, seul], D: { OFF: [ocg, seul], Order: [ocg, seul] } }));
    const src = await V.source(d), pt = [[90, 160]];
    const m = await V.deuxModes(src, ['S_B4_CALQUE_P2']);
    if (m.cav.erreur || m.ext.erreur) return { erreurs: [m.cav.erreur, m.ext.erreur] };
    return { source: (await V.pixels(src.brut, 1, pt))[0], cav: (await V.pixels(m.cav.octets, 1, pt))[0], ext: (await V.pixels(m.ext.octets, 1, pt))[0], restes: [m.cav.restes, m.ext.restes], erreurs: [m.cav.erreur, m.ext.erreur] };
  });
  expect(r.erreurs).toEqual([undefined, undefined]);
  expect(r.source.every(v => v > 200)).toBe(true);   // dans l'original, le rectangle noir est caché
  expect(r.cav.every(v => v > 200)).toBe(true);
  expect(r.ext.every(v => v > 200)).toBe(true);
  expect(r.restes).toEqual([[], []]);
});

test('B5 : PDF signé enregistré, la signature n\'est plus valide : avis, et l\'apparence de la signature n\'est pas aplatie', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { d, ctx, N, S, p1 } = await V.base();
    const sig = ctx.register(ctx.obj({ Type: 'Sig', Filter: 'Adobe.PPKLite', SubFilter: 'adbe.pkcs7.detached', Name: S('S_B5_SIGNATAIRE'),
      Contents: PDFLib.PDFHexString.fromText('S_B5_CERT'), ByteRange: [0, 10, 20, 10], M: S('D:20261201') }));
    const ap = ctx.register(ctx.flateStream('0 0 0 rg 0 0 100 40 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 40] }));
    const w = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Sig', T: S('Signature1'), V: sig, Rect: [20, 20, 120, 60], P: p1.ref, F: 4, AP: { N: ap } }));
    p1.node.set(N('Annots'), ctx.obj([w]));
    d.catalog.set(N('AcroForm'), ctx.obj({ Fields: [w], SigFlags: 3 }));
    const src = await V.source(d), pt = [[70, 160]];
    const e = await V.exp([V.p(src, 0), V.p(src, 1)]);
    return { erreur: e.erreur, avis: e.avis, source: (await V.pixels(src.brut, 1, pt))[0], sortie: (await V.pixels(e.o, 1, pt))[0], restes: V.restes(await V.fuites(e.o, ['S_B5_SIGNATAIRE', 'S_B5_CERT'])) };
  });
  expect(r.erreur).toBeUndefined();
  expect(r.source.every(v => v < 60)).toBe(true);    // dans l'original, le cadre de signature est noir
  expect(r.sortie.every(v => v > 200)).toBe(true);   // dans le fichier produit, rien n'est aplati à sa place
  expect(r.avis.join(' ')).toContain('signature électronique');
  expect(r.restes).toEqual([]);
});

test('B6 : actions et scripts des pages gardées retirés (/AA, /Launch, /SubmitForm, /GoToR, JavaScript) ; les liens web et internes restent', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { d, ctx, N, S, p1 } = await V.base();
    const js = t => ctx.obj({ S: 'JavaScript', JS: S(t) });
    p1.node.set(N('AA'), ctx.obj({ O: js('app.alert("S_B6_PAGEAA")') }));
    const lien = a => ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 10, 10], A: a }));
    p1.node.set(N('Annots'), ctx.obj([
      lien(js('S_B6_JS')), lien(ctx.obj({ S: 'Launch', F: S('S_B6_LAUNCH.exe') })),
      lien(ctx.obj({ S: 'SubmitForm', F: { FS: 'URL', F: S('https://S_B6_SUBMIT.example') } })),
      lien(ctx.obj({ S: 'GoToR', F: S('S_B6_GOTOR.pdf'), D: [0, 'Fit'] })),
      lien(ctx.obj({ S: 'URI', URI: S('https://exemple.fr/garde'), Next: js('S_B6_NEXT') })),
      ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Square', Rect: [20, 20, 40, 40], AA: { E: js('S_B6_ANNAA') } })),
    ]));
    const M = ['S_B6_PAGEAA', 'S_B6_JS', 'S_B6_LAUNCH', 'S_B6_SUBMIT', 'S_B6_GOTOR', 'S_B6_NEXT', 'S_B6_ANNAA'];
    const m = await V.deuxModes(await V.source(d), M);
    const uri = async o => { const dc = await (await MPDS.pdfjs.ouvrir(o.slice().buffer)).promise; return (await (await dc.getPage(1)).getAnnotations()).map(a => a.url).filter(Boolean); };
    return { source: V.restes(m.source), cav: { erreur: m.cav.erreur, restes: m.cav.restes, avis: m.cav.avis, uri: await uri(m.cav.octets) }, ext: { erreur: m.ext.erreur, restes: m.ext.restes, avis: m.ext.avis, uri: await uri(m.ext.octets) } };
  });
  expect(r.source.length).toBe(7);
  for (const m of ['cav', 'ext']) {
    expect([m, r[m].erreur, r[m].restes]).toEqual([m, undefined, []]);
    expect([m, r[m].avis.join(' ')]).toEqual([m, expect.stringContaining('les actions et scripts')]);
    expect([m, r[m].uri]).toEqual([m, ['https://exemple.fr/garde']]);
  }
});

test('B8 : un PDF à mot de passe propriétaire est enregistré déchiffré, et l\'avis le dit', async ({ page }) => {
  const octets = pdfChiffre(['Formulaire chiffre', 'Page deux'], 'rc4_128');
  const r = await page.evaluate(async o => {
    const b = new Uint8Array(o);
    const src = { nom: 'c.pdf', octets: b.slice().buffer, doc: await (await MPDS.pdfjs.ouvrir(b.slice().buffer)).promise, brut: b };
    const res = {};
    for (const [m, pages] of [['enregistrer', [V.p(src, 0), V.p(src, 1)]], ['extraire', [V.p(src, 0)]]]) {
      const e = await V.exp(pages);
      res[m] = { erreur: e.erreur, avis: e.avis.join(' ') };
    }
    return res;
  }, [...octets]);
  for (const m of ['enregistrer', 'extraire']) {
    expect([m, r[m].erreur]).toEqual([m, undefined]);
    expect([m, r[m].avis]).toEqual([m, expect.stringContaining('La protection du fichier (mot de passe propriétaire, restrictions d\'usage) n\'est pas conservée.')]);
  }
});

test('B9 : /PieceInfo, /Metadata et /Thumb de la page gardée ne voyagent pas, même en extraction', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { d, ctx, N, S, p1 } = await V.base();
    p1.node.set(N('PieceInfo'), ctx.obj({ App: { LastModified: S('D:2026'), Private: ctx.register(ctx.flateStream('S_B9_PIECE')) } }));
    p1.node.set(N('Metadata'), ctx.register(ctx.flateStream('<x:xmpmeta>S_B9_XMP</x:xmpmeta>', { Type: 'Metadata', Subtype: 'XML' })));
    p1.node.set(N('Thumb'), ctx.register(ctx.flateStream('S_B9_THUMB'.padEnd(64, '.'), { Width: 8, Height: 8, ColorSpace: 'DeviceGray', BitsPerComponent: 8 })));
    return V.sans(await V.deuxModes(await V.source(d), ['S_B9_PIECE', 'S_B9_XMP', 'S_B9_THUMB']));
  });
  expect(Object.values(r.source).every(x => x.length)).toBe(true);
  for (const m of ['cav', 'ext']) expect([m, r[m].erreur, r[m].restes]).toEqual([m, undefined, []]);
});
