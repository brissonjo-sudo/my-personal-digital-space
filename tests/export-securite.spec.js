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
    V.rendu = async (octets, n = 1) => {   // pixels de la page n à l'échelle 1
      const d = await (await MPDS.pdfjs.ouvrir(octets.slice().buffer)).promise, p = await d.getPage(n), vue = p.getViewport({ scale: 1 });
      const cv = Object.assign(document.createElement('canvas'), { width: Math.round(vue.width), height: Math.round(vue.height) }), g = cv.getContext('2d');
      await p.render({ canvasContext: g, viewport: vue }).promise;
      d.destroy(); return Array.from(g.getImageData(0, 0, cv.width, cv.height).data);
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
});

test('B2 : pas de faux refus sur un PDF ordinaire (image à /Metadata, espace ICC, motif, police Type0 à /CIDSet, apparence d\'annotation)', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { d, ctx, N, S, police, p1 } = await V.base();
    const icc = ctx.register(ctx.flateStream('x'.repeat(36) + 'acsp' + 'ICCPROFIL', { N: 1 }));
    const meta = ctx.register(ctx.flateStream('<x:xmpmeta>XMPIMG</x:xmpmeta>', { Type: 'Metadata', Subtype: 'XML' }));
    const im = V.image(ctx, 'IMAGEOK', { ColorSpace: [N('ICCBased'), icc], Metadata: meta });
    const sm = V.image(ctx, 'MASQUE');
    ctx.lookup(im).dict.set(N('SMask'), sm);
    const fm = ctx.register(ctx.flateStream('0 0 5 5 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10], PieceInfo: { App: { Private: ctx.register(ctx.flateStream('PIECEFORME')) } }, Group: { S: 'Transparency', CS: [N('ICCBased'), icc] } }));
    const ap = ctx.register(ctx.flateStream('0 0 5 5 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10] }));
    const fd = ctx.register(ctx.obj({ Type: 'FontDescriptor', FontName: 'X', Flags: 4, FontFile2: ctx.register(ctx.flateStream('\x00\x01\x00\x00FONTE')), CIDSet: ctx.register(ctx.flateStream('CIDSET')) }));
    const f0 = ctx.register(ctx.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: 'X', Encoding: 'Identity-H', ToUnicode: ctx.register(ctx.flateStream('/CIDInit begincmap TOUNI endcmap')),
      DescendantFonts: [ctx.obj({ Type: 'Font', Subtype: 'CIDFontType2', BaseFont: 'X', FontDescriptor: fd, CIDToGIDMap: ctx.register(ctx.flateStream('GIDMAP')) })] }));
    p1.node.set(N('Resources'), ctx.obj({ Font: { F1: police, F0: f0 }, XObject: { Im1: im, Fm1: fm }, ColorSpace: { Cs1: [N('ICCBased'), icc] } }));
    p1.node.set(N('Contents'), ctx.register(ctx.flateStream('BT /F1 12 Tf 10 150 Td (VISIBLE) Tj ET BT /F0 12 Tf 10 100 Td <0001> Tj ET q 20 0 0 20 10 20 cm /Im1 Do Q /Fm1 Do /Cs1 cs 0.5 sc 0 0 5 5 re f')));
    p1.node.set(N('Annots'), ctx.obj([ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Stamp', Rect: [50, 50, 60, 60], AP: { N: ap } }))]));
    const src = await V.source(d), res = {};
    for (const [m, pages] of [['cav', [V.p(src, 0), V.p(src, 1, [V.zone])]], ['ext', [V.p(src, 0)]]]) {
      const e = await V.exp(pages);
      res[m] = { erreur: e.erreur, pages: e.o ? (await (await MPDS.pdfjs.ouvrir(e.o.slice().buffer)).promise).numPages : 0,
        gardes: e.o ? V.restes(await V.fuites(e.o, ['ICCPROFIL', 'MASQUE', 'FONTE', 'CIDSET', 'TOUNI', 'GIDMAP', 'IMAGEOK'])).length : 0, retires: e.o ? V.restes(await V.fuites(e.o, ['XMPIMG', 'PIECEFORME'])) : null };
    }
    return res;
  });
  // les flux légitimes (ICC, masque, police) restent ; les métadonnées et /PieceInfo ne voyagent pas
  expect(r).toEqual({ cav: { pages: 2, gardes: 7, retires: [] }, ext: { pages: 1, gardes: 7, retires: [] } });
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

test('B2 : dernier recours, controler() compte tout objet que le schéma n\'atteint pas depuis une page (flux, dictionnaire, chaîne)', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const sortie = {};
    for (const cas of ['temoin', 'fluxPrive', 'dictPrive', 'imagePrivee', 'cleConnueMalTypee']) {
      const { d, ctx, N, S, police, p1 } = await V.base();
      if (cas === 'fluxPrive') p1.node.set(N('Xyz'), ctx.register(ctx.flateStream('S_PRIVE')));
      if (cas === 'dictPrive') p1.node.set(N('Xyz'), ctx.register(ctx.obj({ Texte: S('S_PRIVE') })));
      if (cas === 'imagePrivee') p1.node.set(N('Xyz'), V.image(ctx, 'S_PRIVE'));
      if (cas === 'cleConnueMalTypee') ctx.lookup(police).set(N('FontDescriptor'), ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 1, 1], Contents: S('S_PRIVE') })));
      sortie[cas] = MPDS.pdfRessources.controler(ctx, d.getPages());
    }
    return sortie;
  });
  expect(r.temoin).toEqual({ images: 0, formes: 0, autres: 0 });
  expect(r.fluxPrive.autres).toBe(2);   // le flux, et la clé qui y mène
  expect(r.dictPrive.autres).toBe(2);
  expect(r.imagePrivee.images).toBe(1);
  expect(r.cleConnueMalTypee.autres).toBeGreaterThan(0);
});

test('B2 (contournements du vérificateur) : clés de structure détournées vers le contenu ou l\'image de la page retirée : la clé est retirée', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const out = {};
    const cas = [
      ['police/N', (o, v, N, ctx) => ctx.lookup(o.police).set(N('N'), v)], ['police/D', (o, v, N, ctx) => ctx.lookup(o.police).set(N('D'), v)],
      ['police/R', (o, v, N, ctx) => ctx.lookup(o.police).set(N('R'), v)], ['police/G', (o, v, N, ctx) => ctx.lookup(o.police).set(N('G'), v)],
      ['police/Font', (o, v, N, ctx) => ctx.lookup(o.police).set(N('Font'), v)], ['police/Function', (o, v, N, ctx) => ctx.lookup(o.police).set(N('Function'), v)],
      ['police/Encoding', (o, v, N, ctx) => ctx.lookup(o.police).set(N('Encoding'), v)], ['police/ToUnicode', (o, v, N, ctx) => ctx.lookup(o.police).set(N('ToUnicode'), v)],
      ['police/N-imbrique', (o, v, N, ctx) => ctx.lookup(o.police).set(N('N'), ctx.obj({ X: { Y: v } }))],
      ['image/Mask', (o, v, N, ctx) => ctx.lookup(o.im1).dict.set(N('Mask'), v)], ['image/SMask', (o, v, N, ctx) => ctx.lookup(o.im1).dict.set(N('SMask'), v)],
      ['page/Group', (o, v, N, ctx) => o.p1.node.set(N('Group'), ctx.obj({ S: 'Transparency', CS: v }))],
      ['police/FontDescriptor', (o, v, N, ctx) => ctx.lookup(o.police).set(N('FontDescriptor'), ctx.obj({ FontFile2: v }))],
      ['apparence-etat', (o, v, N, ctx) => o.p1.node.set(N('Annots'), ctx.obj([ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Square', Rect: [50, 50, 60, 60], AP: { N: { On: o.ap, Off: v } }, AS: 'On' }))]))],
    ];
    for (const [nom, poser] of cas) for (const cible of ['contenuP2', 'imageP2']) {
      const { d, ctx, N, police, p1, p2 } = await V.base();
      const im1 = V.image(ctx, 'PUBLIQUE'), im2 = V.image(ctx, 'S_A_IMG');
      const ap = ctx.register(ctx.flateStream('0 0 5 5 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10] }));
      p1.node.set(N('Resources'), ctx.obj({ Font: { F1: police }, XObject: { Im1: im1 } }));
      p1.node.set(N('Contents'), ctx.register(ctx.flateStream('BT /F1 12 Tf 10 150 Td (VISIBLE) Tj ET q 20 0 0 20 10 20 cm /Im1 Do Q')));
      const c2 = ctx.register(ctx.flateStream('BT /F1 12 Tf 10 100 Td (S_A_TXT) Tj ET q 20 0 0 20 100 20 cm /Im2 Do Q'));
      p2.node.set(N('Resources'), ctx.obj({ Font: { F1: police }, XObject: { Im2: im2 } }));
      p2.node.set(N('Contents'), c2);
      poser({ police, im1, p1, ap }, cible === 'contenuP2' ? c2 : im2, N, ctx);
      const m = await V.deuxModes(await V.source(d), ['S_A_TXT', 'S_A_IMG']);
      out[nom + '→' + cible] = V.sans({ cav: m.cav.erreur || m.cav.restes, ext: m.ext.erreur || m.ext.restes });
    }
    return out;
  });
  expect(Object.keys(r).length).toBe(28);
  for (const [n, x] of Object.entries(r)) for (const m of ['cav', 'ext']) expect([n, m, Array.isArray(x[m]) ? x[m] : 'refus']).toEqual([n, m, Array.isArray(x[m]) ? [] : 'refus']);
});

test('B2 (contournements) : annotation, dictionnaire ou calque de la page retirée désignés par une clé privée ; motif de dégradé à /Resources', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const out = {};
    for (const variante of ['annotSansP', 'annotAvecP', 'dictPrive', 'ocgP2']) {
      const { d, ctx, N, S, police, p1, p2 } = await V.base();
      let cible;
      if (variante.startsWith('annot')) {
        cible = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Text', Rect: [0, 0, 10, 10], Contents: S('S_B_NOTE_P2'), ...(variante === 'annotAvecP' ? { P: p2.ref } : {}) }));
        p2.node.set(N('Annots'), ctx.obj([cible]));
      } else if (variante === 'dictPrive') {
        cible = ctx.register(ctx.obj({ Private: S('S_B_PRIVE_P2') }));
        p2.node.set(N('PieceInfo'), ctx.obj({ App: { LastModified: S('D:2026'), Private: cible } }));
      } else {
        cible = ctx.register(ctx.obj({ Type: 'OCG', Name: S('S_B_CALQUE_P2') }));
        p2.node.set(N('Resources'), ctx.obj({ Font: { F1: police }, Properties: { oc2: cible } }));
        p2.node.set(N('Contents'), ctx.register(ctx.flateStream('/OC /oc2 BDC 0 0 0 rg 50 20 80 40 re f EMC')));
        d.catalog.set(N('OCProperties'), ctx.obj({ OCGs: [cible], D: { OFF: [cible] } }));
      }
      ctx.lookup(police).set(N('Xyz'), cible);
      const m = await V.deuxModes(await V.source(d), ['S_B_NOTE_P2', 'S_B_PRIVE_P2', 'S_B_CALQUE_P2']);
      out[variante] = V.sans({ cav: m.cav.erreur || m.cav.restes, ext: m.ext.erreur || m.ext.restes });
    }
    const { d, ctx, N, police, p1, p2 } = await V.base();
    const im2 = V.image(ctx, 'S_C_IMG');
    const sh = ctx.obj({ ShadingType: 2, ColorSpace: 'DeviceRGB', Coords: [0, 0, 200, 0], Function: { FunctionType: 2, Domain: [0, 1], C0: [1, 0, 0], C1: [0, 0, 1], N: 1 } });
    const pat = ctx.register(ctx.obj({ Type: 'Pattern', PatternType: 2, Shading: sh, Resources: { XObject: { Im2: im2 } } }));
    p1.node.set(N('Resources'), ctx.obj({ Font: { F1: police }, Pattern: { P0: pat } }));
    p1.node.set(N('Contents'), ctx.register(ctx.flateStream('BT /F1 12 Tf 10 150 Td (VISIBLE) Tj ET /Pattern cs /P0 scn 0 0 50 50 re f')));
    p2.node.set(N('Resources'), ctx.obj({ Font: { F1: police }, XObject: { Im2: im2 } }));
    p2.node.set(N('Contents'), ctx.register(ctx.flateStream('q 50 0 0 50 0 0 cm /Im2 Do Q')));
    const m = await V.deuxModes(await V.source(d), ['S_C_IMG']);
    out.degrade = V.sans({ cav: m.cav.erreur || m.cav.restes, ext: m.ext.erreur || m.ext.restes });
    return out;
  });
  for (const [n, x] of Object.entries(r)) for (const m of ['cav', 'ext']) expect([n, m, x[m]]).toEqual([n, m, []]);
});

test('défaut 6 : un contenu illisible ne désactive pas le contrôle des autres pages', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const sortie = {};
    for (const propres of [false, true]) {   // propres : la page illisible a ses propres ressources (elle ne déclare pas l'image)
      const { d, ctx, N, police, p1, p2 } = await V.base();
      const p3 = d.addPage([200, 200]);
      d.catalog.Pages().set(N('Resources'), ctx.obj({ Font: { F1: police }, XObject: { Im2: V.image(ctx, 'S_D_IMG') } }));
      for (const p of [p1, p2, p3]) p.node.delete(N('Resources'));
      if (propres) p3.node.set(N('Resources'), ctx.obj({}));
      p1.node.set(N('Contents'), ctx.register(ctx.flateStream('BT /F1 12 Tf 10 150 Td (VISIBLE) Tj ET BX /Im2 zz EX')));
      p2.node.set(N('Contents'), ctx.register(ctx.flateStream('q 50 0 0 50 0 0 cm /Im2 Do Q')));
      p3.node.set(N('Contents'), ctx.register(ctx.stream('xx', { Filter: 'FiltreInconnu' })));
      const src = await V.source(d), e = await V.exp([V.p(src, 0), V.p(src, 2)]);
      sortie[propres ? 'propres' : 'heritees'] = { erreur: e.erreur, avis: e.avis.join(' '), restes: e.o ? V.restes(await V.fuites(e.o, ['S_D_IMG'])) : null };
    }
    return sortie;
  });
  expect(r.propres.erreur).toContain('impossible à garantir');   // la page 1 garde Im2 par un repli : refusé malgré la page 3 illisible
  expect(r.heritees.erreur).toBeUndefined();   // la page 3 déclare Im2 et son contenu ne se lit pas : ses ressources sont gardées, avec avis
  expect(r.heritees.avis).toContain('ne peut pas être lu');
});

test('E : signature dont le widget est séparé du champ (/Kids) : pas d\'aplat, avis, aucun marqueur', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { d, ctx, N, S, p1 } = await V.base();
    const sig = ctx.register(ctx.obj({ Type: 'Sig', Filter: 'Adobe.PPKLite', SubFilter: 'adbe.pkcs7.detached', Name: S('S_E_SIGNATAIRE'), Cert: PDFLib.PDFHexString.fromText('S_E_CERTX'),
      Contents: PDFLib.PDFHexString.fromText('S_E_CERT'), ByteRange: [0, 10, 20, 10], M: S('D:20261201') }));
    const ap = ctx.register(ctx.flateStream('0 0 0 rg 0 0 100 40 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 40] }));
    const champ = ctx.nextRef();
    const w = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Widget', Parent: champ, Rect: [20, 20, 120, 60], P: p1.ref, F: 4, AP: { N: ap } }));
    ctx.assign(champ, ctx.obj({ FT: 'Sig', T: S('Signature1'), V: sig, Kids: [w] }));
    p1.node.set(N('Annots'), ctx.obj([w]));
    d.catalog.set(N('AcroForm'), ctx.obj({ Fields: [champ], SigFlags: 3 }));
    const src = await V.source(d), res = {};
    for (const [m, pages] of [['enregistrer', [V.p(src, 0), V.p(src, 1)]], ['extraire', [V.p(src, 0)]]]) {
      const e = await V.exp(pages);
      res[m] = { erreur: e.erreur, avis: e.avis.join(' '), sortie: (await V.pixels(e.o, 1, [[70, 160]]))[0], restes: V.restes(await V.fuites(e.o, ['S_E_SIGNATAIRE', 'S_E_CERT'])) };
    }
    return res;
  });
  for (const m of ['enregistrer', 'extraire']) {
    expect([m, r[m].erreur, r[m].restes]).toEqual([m, undefined, []]);
    expect(r[m].sortie.every(v => v > 200)).toBe(true);
    expect(r[m].avis).toContain('signature électronique');
  }
});

test('F : fichiers incorporés par d\'autres voies (/AF d\'un XObject, du catalogue, d\'une annotation, /FS, clé de page) : jamais dans le fichier', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const out = {};
    for (const variante of ['formeAF', 'imageAF', 'catalogueAF', 'collection', 'annotSquareAF', 'annotSquareFS', 'pageXyzFilespec']) {
      const { d, ctx, N, S, police, p1 } = await V.base();
      const ef = ctx.register(ctx.flateStream('Joint : S_F_' + variante, { Type: 'EmbeddedFile' }));
      const fsp = ctx.register(ctx.obj({ Type: 'Filespec', F: S('j.txt'), UF: S('j.txt'), EF: { F: ef }, AFRelationship: 'Data' }));
      const fm = ctx.register(ctx.flateStream('0 0 5 5 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10] }));
      const im1 = V.image(ctx, 'PUBLIQUE');
      p1.node.set(N('Resources'), ctx.obj({ Font: { F1: police }, XObject: { Fm1: fm, Im1: im1 } }));
      p1.node.set(N('Contents'), ctx.register(ctx.flateStream('BT /F1 12 Tf 10 150 Td (VISIBLE) Tj ET /Fm1 Do q 9 0 0 9 0 0 cm /Im1 Do Q')));
      if (variante === 'formeAF') ctx.lookup(fm).dict.set(N('AF'), ctx.obj([fsp]));
      if (variante === 'imageAF') ctx.lookup(im1).dict.set(N('AF'), ctx.obj([fsp]));
      if (variante === 'catalogueAF') d.catalog.set(N('AF'), ctx.obj([fsp]));
      if (variante === 'collection') { d.catalog.set(N('Collection'), ctx.obj({ Type: 'Collection', D: fsp })); d.catalog.set(N('Names'), ctx.obj({ EmbeddedFiles: { Names: [S('j.txt'), fsp] } })); }
      if (variante === 'annotSquareAF') p1.node.set(N('Annots'), ctx.obj([ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Square', Rect: [5, 5, 9, 9], AF: [fsp] }))]));
      if (variante === 'annotSquareFS') p1.node.set(N('Annots'), ctx.obj([ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Square', Rect: [5, 5, 9, 9], FS: fsp }))]));
      if (variante === 'pageXyzFilespec') p1.node.set(N('Xyz'), fsp);
      const src = await V.source(d), M = ['S_F_' + variante], res = { source: V.restes(await V.fuites(src.brut, M)) };
      for (const [m, pages] of [['enregistrer', [V.p(src, 0), V.p(src, 1)]], ['extraire', [V.p(src, 0)]], ['cav', [V.p(src, 0), V.p(src, 1, [V.zone])]]]) {
        const e = await V.exp(pages);
        res[m] = e.erreur ? 'REFUS' : V.restes(await V.fuites(e.o, M));
      }
      out[variante] = res;
    }
    return out;
  });
  for (const [n, x] of Object.entries(r)) {
    expect([n, x.source.length]).toEqual([n, 1]);
    for (const m of ['enregistrer', 'extraire', 'cav']) expect([n, m, x[m] === 'REFUS' ? [] : x[m]]).toEqual([n, m, []]);
  }
});

test('B2 : pas de faux refus, même rendu (/Properties à /Metadata, /Metadata de contenu et d\'apparence, /RC en flux, /Colorants, /OutputIntents, /AF et /Ref d\'un XObject)', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const out = {};
    for (const variante of ['proprietesPage', 'proprietesForme', 'contenuMetadata', 'apparenceMetadata', 'apparencePieceInfo', 'annotRC', 'deviceNColorants', 'pageOutputIntents', 'formeAF', 'formeRef', 'proprietesOCG', 'temoin']) {
      const { d, ctx, N, S, police, p1 } = await V.base();
      const flux = m => ctx.register(ctx.flateStream(m));
      const meta = () => ctx.register(ctx.flateStream('<x:xmpmeta/>', { Type: 'Metadata', Subtype: 'XML' }));
      const fsp = () => ctx.register(ctx.obj({ Type: 'Filespec', F: S('x.pdf'), EF: { F: ctx.register(ctx.flateStream('%PDF', { Type: 'EmbeddedFile' })) } }));
      let contenu = 'BT /F1 12 Tf 10 150 Td (VISIBLE) Tj ET 0.5 g 20 20 30 30 re f', res = { Font: { F1: police } }, annots = null;
      const cDict = {}, formeRes = {};
      if (variante === 'proprietesPage') { res.Properties = { MC0: { MCID: 0, Xyz: meta() }, MC1: ctx.register(ctx.obj({ Lang: S('fr') })) }; contenu += ' /Span /MC0 BDC EMC /Span /MC1 BDC EMC'; }
      if (variante === 'proprietesOCG') { const ocg = ctx.register(ctx.obj({ Type: 'OCG', Name: S('Calque'), Usage: { CreatorInfo: { Creator: S('x'), Subtype: 'Artwork' } } })); res.Properties = { OC0: ocg }; contenu += ' /OC /OC0 BDC 0 0 0 rg 60 60 20 20 re f EMC'; }
      if (variante === 'proprietesForme') { formeRes.Properties = { MC0: { Metadata: meta() } }; }
      if (variante === 'contenuMetadata') cDict.Metadata = meta();
      if (variante.startsWith('apparence')) {
        const ap = ctx.register(ctx.flateStream('1 0 0 rg 0 0 5 5 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10], ...(variante === 'apparenceMetadata' ? { Metadata: meta() } : { PieceInfo: { App: { LastModified: S('D:2026'), Private: flux('x') } } }) }));
        annots = [ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Stamp', Rect: [50, 50, 60, 60], AP: { N: ap } }))];
      }
      if (variante === 'annotRC') annots = [ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'FreeText', Rect: [50, 50, 90, 60], DA: S('/Helv 10 Tf 0 g'), RC: flux('<body>x</body>') }))];
      if (variante === 'deviceNColorants') {
        const fn = () => ctx.register(ctx.flateStream('{ pop 0 0 0 }', { FunctionType: 4, Domain: [0, 1], Range: [0, 1, 0, 1, 0, 1] }));
        const sep = ctx.obj([N('Separation'), N('Spot'), N('DeviceRGB'), fn()]);
        res.ColorSpace = { CsN: [N('DeviceN'), [N('Spot')], N('DeviceRGB'), fn(), { Subtype: 'NChannel', Colorants: { Spot: sep } }] };
        contenu += ' /CsN cs 0.5 scn 70 70 5 5 re f';
      }
      if (variante === 'pageOutputIntents') p1.node.set(N('OutputIntents'), ctx.obj([{ Type: 'OutputIntent', S: 'GTS_PDFX', DestOutputProfile: ctx.register(ctx.flateStream('ICC', { N: 3 })) }]));
      if (variante === 'formeAF' || variante === 'formeRef' || variante === 'proprietesForme') {
        const fm = ctx.register(ctx.flateStream('1 0 0 rg 80 80 10 10 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 200, 200], Resources: formeRes,
          ...(variante === 'formeAF' ? { AF: [fsp()] } : variante === 'formeRef' ? { Ref: { F: fsp(), Page: 0 } } : {}) }));
        res.XObject = { Fm: fm }; contenu += ' /Fm Do';
      }
      p1.node.set(N('Resources'), ctx.obj(res));
      p1.node.set(N('Contents'), ctx.register(ctx.flateStream(contenu, cDict)));
      if (annots) p1.node.set(N('Annots'), ctx.obj(annots));
      const src = await V.source(d), o = {}, avant = await V.rendu(src.brut);
      for (const [m, pages] of [['extraire', [V.p(src, 0)]], ['cav', [V.p(src, 0), V.p(src, 1, [V.zone])]], ['enregistrer', [V.p(src, 0), V.p(src, 1)]]]) {
        const e = await V.exp(pages);
        if (e.erreur) { o[m] = 'REFUS ' + e.erreur; continue; }
        const apres = await V.rendu(e.o); let diff = 0; for (let i = 0; i < avant.length; i++) if (avant[i] !== apres[i]) diff++;
        o[m] = diff ? 'RENDU ' + diff : 'ok';
      }
      out[variante] = o;
    }
    return out;
  });
  for (const [n, x] of Object.entries(r)) expect([n, x]).toEqual([n, { extraire: 'ok', cav: 'ok', enregistrer: 'ok' }]);
});

test('AP : une apparence qui n\'est pas un flux Form (flux sans /BBox, dictionnaire privé, état mal typé) est retirée', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const out = {};
    for (const variante of ['fluxSansBBox', 'dictPrive', 'etatFlux', 'temoinForm']) {
      const { d, ctx, N, S, p1 } = await V.base();
      const prive = ctx.register(ctx.flateStream('S_AP_PRIVE'));
      const form = ctx.register(ctx.flateStream('1 0 0 rg 0 0 5 5 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10] }));
      const N_ = { fluxSansBBox: prive, dictPrive: ctx.register(ctx.obj({ Texte: S('S_AP_PRIVE') })), etatFlux: { On: form, Off: prive }, temoinForm: { On: form, Off: form } }[variante];
      p1.node.set(N('Annots'), ctx.obj([ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Square', Rect: [50, 50, 60, 60], AP: { N: N_ }, AS: 'On' }))]));
      const m = await V.deuxModes(await V.source(d), ['S_AP_PRIVE']);
      out[variante] = V.sans({ cav: m.cav.erreur || m.cav.restes, ext: m.ext.erreur || m.ext.restes });
    }
    return out;
  });
  for (const [n, x] of Object.entries(r)) for (const m of ['cav', 'ext']) expect([n, m, x[m]]).toEqual([n, m, []]);
});

// Page 2 : /Fx Do ; Fx → Fy (formulaire imbriqué, texte secret) et ImS (image imbriquée secrète) ; /PieceInfo privé (flux et dictionnaire secrets)
const FABRIQUE = async () => {
  const b = await V.base(), { d, ctx, N, S, police, p1, p2 } = b;
  const fy = ctx.register(ctx.flateStream('BT /F1 12 Tf 10 100 Td (S_S_FY) Tj ET', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 200, 200], Resources: { Font: { F1: police } } }));
  const ims = V.image(ctx, 'S_S_IMS');
  const fx = ctx.register(ctx.flateStream('/Fy Do q 50 0 0 50 0 0 cm /ImS Do Q', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 200, 200], Resources: { XObject: { Fy: fy, ImS: ims } } }));
  const priv = ctx.register(ctx.flateStream('S_S_PRIVFLUX texte prive de la page 2'));
  const privd = ctx.register(ctx.obj({ Registry: S('S_S_PRIVDICT'), Ordering: S('x'), Supplement: 0 }));
  p2.node.set(N('Resources'), ctx.obj({ Font: { F1: police }, XObject: { Fx: fx } }));
  p2.node.set(N('Contents'), ctx.register(ctx.flateStream('/Fx Do')));
  p2.node.set(N('PieceInfo'), ctx.obj({ App: { LastModified: S('D:2026'), Private: priv, PrivD: privd } }));
  return { ...b, fy, ims, fx, priv, privd, im1: V.image(ctx, 'PUBLIQUE') };
};

test('B2 (schéma) : objets non racines de la page retirée placés dans un emplacement typé de la page gardée : la clé est retirée', async ({ page }) => {
  const r = await page.evaluate(async FAB => {
    const fabrique = (0, eval)('(' + FAB + ')'), out = {};
    const M = ['S_S_FY', 'S_S_IMS', 'S_S_PRIVFLUX', 'S_S_PRIVDICT'];
    const cas = {
      'ToUnicode→flux privé': o => o.ctx.lookup(o.police).set(o.N('ToUnicode'), o.priv), 'Encoding→flux privé': o => o.ctx.lookup(o.police).set(o.N('Encoding'), o.priv),
      'ToUnicode→formulaire imbriqué': o => o.ctx.lookup(o.police).set(o.N('ToUnicode'), o.fy), 'ToUnicode→dict privé': o => o.ctx.lookup(o.police).set(o.N('ToUnicode'), o.privd),
      'SMask→image imbriquée': o => o.ctx.lookup(o.im1).dict.set(o.N('SMask'), o.ims), 'Mask→image imbriquée': o => o.ctx.lookup(o.im1).dict.set(o.N('Mask'), o.ims),
      'AP état→formulaire imbriqué': o => o.p1.node.set(o.N('Annots'), o.ctx.obj([o.ctx.register(o.ctx.obj({ Type: 'Annot', Subtype: 'Square', Rect: [50, 50, 60, 60], AS: 'On', AP: { N: { On: o.ctx.register(o.ctx.flateStream('0 0 5 5 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10] })), Off: o.fy } } }))])),
      'FontFile2→formulaire imbriqué': o => o.ctx.lookup(o.police).set(o.N('FontDescriptor'), o.ctx.obj({ Type: 'FontDescriptor', FontName: 'X', Flags: 32, FontFile2: o.fy })),
      'FontFile2→flux privé': o => o.ctx.lookup(o.police).set(o.N('FontDescriptor'), o.ctx.obj({ Type: 'FontDescriptor', FontName: 'X', Flags: 32, FontFile2: o.priv })),
      'CIDSystemInfo→dict privé': o => o.ctx.lookup(o.police).set(o.N('CIDSystemInfo'), o.privd),
      'CIDSystemInfo valide (police CID de la page gardée seule)→dict privé': o => { o.res.Font.F0 = o.ctx.register(o.ctx.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: 'X', Encoding: 'Identity-H', DescendantFonts: [o.ctx.obj({ Type: 'Font', Subtype: 'CIDFontType2', BaseFont: 'X', CIDSystemInfo: o.privd })] })); o.contenu += ' BT /F0 12 Tf 10 100 Td <0001> Tj ET'; },
      'CIDSystemInfo direct à clé en trop': o => { o.res.Font.F0 = o.ctx.register(o.ctx.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: 'X', Encoding: 'Identity-H', DescendantFonts: [o.ctx.obj({ Type: 'Font', Subtype: 'CIDFontType2', BaseFont: 'X', CIDSystemInfo: { Registry: o.S('Adobe'), Ordering: o.S('Identity'), Supplement: 0, Extra: o.S('S_S_PRIVDICT') } })] })); o.contenu += ' BT /F0 12 Tf 10 100 Td <0001> Tj ET'; },
      'Style→dict privé': o => o.ctx.lookup(o.police).set(o.N('FontDescriptor'), o.ctx.obj({ Type: 'FontDescriptor', FontName: 'X', Flags: 32, Style: o.privd })),
      'Function→formulaire imbriqué': o => { o.res.Shading = { Sh0: { ShadingType: 2, ColorSpace: 'DeviceRGB', Coords: [0, 0, 200, 0], Function: o.fy } }; o.contenu += ' /Sh0 sh'; },
      'Function→flux privé': o => { o.res.Shading = { Sh0: { ShadingType: 2, ColorSpace: 'DeviceRGB', Coords: [0, 0, 200, 0], Function: o.priv } }; o.contenu += ' /Sh0 sh'; },
      'ICC→flux privé': o => { o.res.ColorSpace = { Cs0: [o.N('ICCBased'), o.priv] }; o.contenu += ' /Cs0 cs 0.5 sc 0 0 5 5 re f'; },
      'Indexed→flux privé': o => { o.res.ColorSpace = { Cs0: [o.N('Indexed'), o.N('DeviceRGB'), 1, o.priv] }; o.contenu += ' /Cs0 cs 0 sc 0 0 5 5 re f'; },
      'Indexed→flux de bonne taille hors page retirée': o => { o.res.ColorSpace = { Cs0: [o.N('Indexed'), o.N('DeviceRGB'), 1, o.ctx.register(o.ctx.flateStream('S_S_TABLE'))] }; o.contenu += ' /Cs0 cs 0 sc 0 0 5 5 re f'; },
      'propriétés BDC → dict privé': o => { o.res.Properties = { MC0: { Xyz: o.privd } }; o.contenu += ' /Span /MC0 BDC EMC'; },
    };
    for (const [nom, poser] of Object.entries(cas)) {
      const o = await fabrique();
      o.res = { Font: { F1: o.police }, XObject: { Im1: o.im1 } };
      o.contenu = 'BT /F1 12 Tf 10 150 Td (VISIBLE) Tj ET q 20 0 0 20 10 20 cm /Im1 Do Q';
      poser(o);
      o.p1.node.set(o.N('Resources'), o.ctx.obj(o.res));
      o.p1.node.set(o.N('Contents'), o.ctx.register(o.ctx.flateStream(o.contenu)));
      const m = await V.deuxModes(await V.source(o.d), M);
      out[nom] = V.sans({ source: V.restes(m.source).length, cav: m.cav.erreur || m.cav.restes, ext: m.ext.erreur || m.ext.restes });
    }
    return out;
  }, FABRIQUE.toString());
  for (const [n, x] of Object.entries(r)) { expect([n, x.source > 0]).toEqual([n, true]); for (const m of ['cav', 'ext']) expect([n, m, x[m]]).toEqual([n, m, []]); }
});

test('B2 (schéma) : non-régression, objets partagés avec la page retirée (police et fichier de police, image, états d\'une apparence)', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { d, ctx, N, S, police, p1, p2 } = await V.base();
    const ff = ctx.register(ctx.flateStream('\x00\x01\x00\x00FONTE_PARTAGE')), fd = ctx.register(ctx.obj({ Type: 'FontDescriptor', FontName: 'X', Flags: 32, FontFile2: ff }));
    ctx.lookup(police).set(N('FontDescriptor'), fd);
    const police2 = ctx.register(ctx.obj({ Type: 'Font', Subtype: 'TrueType', BaseFont: 'Y', Encoding: 'WinAnsiEncoding', FontDescriptor: fd }));   // fichier de police commun aux deux pages
    const im = V.image(ctx, 'IMAGE_PARTAGEE'), on = ctx.register(ctx.flateStream('0 1 0 rg 0 0 5 5 re f APON', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10] })), off = ctx.register(ctx.flateStream('1 0 0 rg 0 0 5 5 re f APOFF', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10] }));
    p1.node.set(N('Resources'), ctx.obj({ Font: { F1: police }, XObject: { Im: im } }));
    p1.node.set(N('Contents'), ctx.register(ctx.flateStream('BT /F1 12 Tf 10 150 Td (VISIBLE) Tj ET q 20 0 0 20 10 20 cm /Im Do Q')));
    p1.node.set(N('Annots'), ctx.obj([ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Stamp', Rect: [50, 50, 60, 60], AS: 'On', AP: { N: { On: on, Off: off } } }))]));
    p2.node.set(N('Resources'), ctx.obj({ Font: { F1: police2 }, XObject: { Im: im } }));
    p2.node.set(N('Contents'), ctx.register(ctx.flateStream('BT /F1 12 Tf 10 100 Td (PAGE2) Tj ET q 20 0 0 20 100 20 cm /Im Do Q')));
    const src = await V.source(d), M = ['FONTE_PARTAGE', 'IMAGE_PARTAGEE', 'APON', 'APOFF'], out = {};
    for (const [m, pages] of [['ext', [V.p(src, 0)]], ['cav', [V.p(src, 0), V.p(src, 1, [V.zone])]]]) {
      const e = await V.exp(pages);
      out[m] = { erreur: e.erreur, restes: e.o ? V.restes(await V.fuites(e.o, M)) : null, texte: e.o ? (await (await (await MPDS.pdfjs.ouvrir(e.o.slice().buffer)).promise.then(x => x.getPage(1))).getTextContent()).items.map(i => i.str).join('') : null };
    }
    return out;
  });
  for (const m of ['ext', 'cav']) expect([m, r[m].erreur, r[m].restes, r[m].texte]).toEqual([m, undefined, ['FONTE_PARTAGE', 'IMAGE_PARTAGEE', 'APON', 'APOFF'], 'VISIBLE']);
});

test('B2 (schéma) : formats vérifiés des flux typés (CMap, police, ICC, fonction, table Indexed) : un contenu étranger retire la clé, un contenu conforme reste', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const out = {};
    for (const bon of [false, true]) {
      const { d, ctx, N, police, p1 } = await V.base();
      const fl = (c, e = {}) => ctx.register(ctx.flateStream(c, e));
      const M = bon ? { cm: '/CIDInit begincmap M_CM endcmap', ff1: '%!PS-AdobeFont M_FF1', ff2: '\x00\x01\x00\x00M_FF2', icc: 'x'.repeat(36) + 'acsp' + 'M_ICC', fn: '{ M_FN }', fn0: 'M_FN0', ix: 'M_IXAB' } : { cm: 'M_CM', ff1: 'M_FF1', ff2: 'M_FF2', icc: 'M_ICC', fn: 'M_FN', fn0: 'M_FN0', ix: 'M_IXXXXX' };
      ctx.lookup(police).set(N('ToUnicode'), fl(M.cm));
      ctx.lookup(police).set(N('FontDescriptor'), ctx.obj({ Type: 'FontDescriptor', FontName: 'X', Flags: 32, FontFile: fl(M.ff1), FontFile2: fl(M.ff2) }));
      const sh = f => ({ ShadingType: 2, ColorSpace: 'DeviceRGB', Coords: [0, 0, 200, 0], Function: f });
      p1.node.set(N('Resources'), ctx.obj({ Font: { F1: police }, ColorSpace: { Cs0: [N('ICCBased'), fl(M.icc, { N: 3 })], Cs1: [N('Indexed'), N('DeviceRGB'), 1, fl(M.ix)] },
        Shading: { Sh0: sh(fl(M.fn, { FunctionType: 4, Domain: [0, 1], Range: [0, 1, 0, 1, 0, 1] })), Sh1: sh(fl(M.fn0, { FunctionType: 2, Domain: [0, 1], N: 1 })) } }));
      p1.node.set(N('Contents'), ctx.register(ctx.flateStream('BT /F1 12 Tf 10 150 Td (VISIBLE) Tj ET /Cs0 cs 0.5 0.5 0.5 sc 0 0 5 5 re f /Cs1 cs 0 sc 5 5 5 5 re f /Sh0 sh /Sh1 sh')));
      const src = await V.source(d), e = await V.exp([V.p(src, 0)]);
      out[bon ? 'conformes' : 'etrangers'] = e.erreur || V.restes(await V.fuites(e.o, ['M_CM', 'M_FF1', 'M_FF2', 'M_ICC', 'M_FN', 'M_FN0', 'M_IX'])).sort();
    }
    return out;
  });
  expect(r.etrangers).toEqual([]);
  expect(r.conformes).toEqual(['M_CM', 'M_FF1', 'M_FF2', 'M_FN', 'M_ICC', 'M_IX'].sort());   // M_FN0 : fonction de type 2 sans flux (dictionnaire direct), M_FN0 absent
});

test('B2 (schéma) : non-régression, image partagée avec son /SMask, /DecodeParms à flux /JBIG2Globals', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { d, ctx, N, police, p1, p2 } = await V.base();
    const masque = V.image(ctx, 'MASQUE_PARTAGE'), glob = ctx.register(ctx.flateStream('GLOBALS_JBIG2'));
    const im = V.image(ctx, 'IMAGE_A', { SMask: masque, DecodeParms: ctx.register(ctx.obj({ JBIG2Globals: glob })) }), seul = V.image(ctx, 'IMAGE_SEULE_P2');
    p1.node.set(N('Resources'), ctx.obj({ Font: { F1: police }, XObject: { Im: im } }));
    p1.node.set(N('Contents'), ctx.register(ctx.flateStream('BT /F1 12 Tf 10 150 Td (VISIBLE) Tj ET q 20 0 0 20 10 20 cm /Im Do Q')));
    p2.node.set(N('Resources'), ctx.obj({ Font: { F1: police }, XObject: { Im: im, Is: seul } }));
    p2.node.set(N('Contents'), ctx.register(ctx.flateStream('q 20 0 0 20 100 20 cm /Im Do Q q 20 0 0 20 100 100 cm /Is Do Q')));
    const src = await V.source(d), out = {};
    for (const [m, pages] of [['ext', [V.p(src, 0)]], ['cav', [V.p(src, 0), V.p(src, 1, [V.zone])]]]) {
      const e = await V.exp(pages);
      out[m] = e.erreur || V.restes(await V.fuites(e.o, ['MASQUE_PARTAGE', 'GLOBALS_JBIG2', 'IMAGE_A', 'IMAGE_SEULE_P2']));
    }
    return out;
  });
  for (const m of ['ext', 'cav']) expect([m, r[m]]).toEqual([m, ['MASQUE_PARTAGE', 'GLOBALS_JBIG2', 'IMAGE_A']]);
});

test('AP : l\'apparence affichée d\'une annotation gardée, partagée avec une page retirée ou orpheline, reste (tampon rouge) ; un état non affiché détourné est retiré', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const out = {};
    for (const v of ['apPartagee', 'apPropre', 'orpheline', 'etatAffiche']) {
      const { d, ctx, N, p1, p2 } = await V.base();
      const forme = (c = '1 0 0 rg 0 0 40 40 re f') => ctx.register(ctx.flateStream(c, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 40, 40] }));
      const ap = forme(), ap2 = v === 'apPropre' ? forme() : ap, off = forme('S_AP_OFF');
      const a1 = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Stamp', Rect: [100, 100, 140, 140], AP: v === 'etatAffiche' ? { N: { On: ap, Off: off } } : { N: ap }, AS: 'On', P: p1.ref }));
      p1.node.set(N('Annots'), ctx.obj([a1]));
      p2.node.set(N('Annots'), ctx.obj([ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Stamp', Rect: [100, 100, 140, 140], AP: { N: ap2 }, P: p2.ref }))]));
      if (v === 'etatAffiche') { p2.node.set(N('Resources'), ctx.obj({ XObject: { Fo: off } })); p2.node.set(N('Contents'), ctx.register(ctx.flateStream('/Fo Do'))); }   // l'état /Off est un formulaire de la page 2
      if (v === 'orpheline') ctx.register(ctx.obj({ Type: 'Page', Parent: d.catalog.get(N('Pages')), MediaBox: [0, 0, 200, 200], Contents: p1.node.get(N('Contents')), Resources: p1.node.get(N('Resources')), Annots: [a1] }));
      const src = await V.source(d), pt = [[120, 80]], res = {};
      for (const [m, pages] of [['enr', [V.p(src, 0), V.p(src, 1)]], ['ext', [V.p(src, 0)]], ['cav', [V.p(src, 0), V.p(src, 1, [V.zone])]]]) {
        const e = await V.exp(pages);
        res[m] = e.erreur ? 'REFUS' : { px: (await V.pixels(e.o, 1, pt))[0], off: V.restes(await V.fuites(e.o, ['S_AP_OFF'])).length };
      }
      out[v] = res;
    }
    return out;
  });
  for (const [v, x] of Object.entries(r)) for (const m of ['enr', 'ext', 'cav']) expect([v, m, x[m]]).toEqual([v, m, { px: [255, 0, 0], off: v === 'etatAffiche' && m === 'enr' ? 1 : 0 }]);   // enregistrer : la page 2 est gardée et dessine l'état /Off
});

test('B4 (calques) : règles d\'affichage conservées, filtrées (/Usage Print, View, Export, Zoom en valeurs directes ; /AS limité aux calques gardés) ; même rendu écran et impression', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { d, ctx, N, S, police, p1, p2 } = await V.base();
    // a : visible à l'écran, masqué à l'impression ; b : masqué à l'écran, imprimé ; c : calque de la page 2 seule
    const a = ctx.register(ctx.obj({ Type: 'OCG', Name: S('Ecran'), Usage: { Print: { Subtype: 'Print', PrintState: 'OFF' }, View: { ViewState: 'ON' }, Zoom: { min: 0.5, max: 4 }, CreatorInfo: { Creator: S('S_OC_AUTEUR'), Subtype: 'Artwork' }, Language: { Lang: S('S_OC_LANG'), Preferred: 'ON' }, User: { Type: 'Ind', Name: [S('S_OC_USER')] }, PageElement: { Subtype: 'HF' } } }));
    const b = ctx.register(ctx.obj({ Type: 'OCG', Name: S('Papier'), Usage: { Print: { Subtype: 'Print', PrintState: 'ON' }, View: { ViewState: 'OFF' }, Export: { ExportState: 'OFF' } } }));
    const c = ctx.register(ctx.obj({ Type: 'OCG', Name: S('P2') }));
    p1.node.set(N('Resources'), ctx.obj({ Font: { F1: police }, Properties: { oa: a, ob: b } }));
    p1.node.set(N('Contents'), ctx.register(ctx.flateStream('BT /F1 12 Tf 10 150 Td (VISIBLE) Tj ET /OC /oa BDC 1 0 0 rg 20 20 40 40 re f EMC /OC /ob BDC 0 0 1 rg 100 20 40 40 re f EMC')));
    p2.node.set(N('Resources'), ctx.obj({ Properties: { oc: c } }));
    p2.node.set(N('Contents'), ctx.register(ctx.flateStream('/OC /oc BDC 0 0 0 rg 50 50 40 40 re f EMC')));
    d.catalog.set(N('OCProperties'), ctx.obj({ OCGs: [a, b, c], D: { OFF: [b], AS: [{ Event: 'Print', Category: ['Print'], OCGs: [a, b] }, { Event: 'View', Category: ['View'], OCGs: [a, c] }, { Event: 'Export', Category: ['Export'], OCGs: [c] }] } }));
    const src = await V.source(d), out = {};
    const rendre = async (octets, intent) => {
      const doc = await (await MPDS.pdfjs.ouvrir(octets.slice().buffer)).promise, pg = await doc.getPage(1), vue = pg.getViewport({ scale: 1 });
      const cv = Object.assign(document.createElement('canvas'), { width: Math.round(vue.width), height: Math.round(vue.height) }), g = cv.getContext('2d');
      await pg.render({ canvasContext: g, viewport: vue, intent, optionalContentConfigPromise: doc.getOptionalContentConfig() }).promise;
      const px = [[40, 160], [120, 160]].map(([x, y]) => [...g.getImageData(x, y, 1, 1).data].slice(0, 3).join());
      doc.destroy(); return px;
    };
    out.rendu = { source: { display: await rendre(src.brut, 'display'), print: await rendre(src.brut, 'print') } };
    for (const [m, pages] of [['ext', [V.p(src, 0)]], ['cav', [V.p(src, 0), V.p(src, 1, [V.zone])]], ['enr', [V.p(src, 0), V.p(src, 1)]]]) {
      const e = await V.exp(pages);
      const dc = await PDFLib.PDFDocument.load(e.o), oc = dc.catalog.lookup(N('OCProperties')), D = oc.lookup(N('D')), as = D.lookup(N('AS'));
      const usage = oc.lookup(N('OCGs')).asArray().map(x => { const o = dc.context.lookup(x); return o.lookup(N('Name')).decodeText() + ':' + (o.lookup(N('Usage')) ? String(o.lookup(N('Usage'))).replace(/\s+/g, '') : ''); });
      out[m] = { usage, as: as ? as.asArray().map(x => { const o = dc.context.lookup(x); return String(o.lookup(N('Event'))) + ':' + o.lookup(N('OCGs')).size(); }) : null,
        fuites: V.restes(await V.fuites(e.o, ['S_OC_AUTEUR', 'S_OC_LANG', 'S_OC_USER', 'Artwork'])),
        rendu: { display: await rendre(e.o, 'display'), print: await rendre(e.o, 'print') } };
    }
    return out;
  });
  for (const m of ['ext', 'cav', 'enr']) {
    expect([m, r[m].fuites]).toEqual([m, []]);
    expect(r[m].usage.find(u => u.startsWith('Ecran'))).toContain('/Print<</Subtype/Print/PrintState/OFF>>');
    expect(r[m].usage.find(u => u.startsWith('Ecran'))).toContain('/Zoom');
    expect(r[m].usage.find(u => u.startsWith('Ecran'))).not.toContain('CreatorInfo');
    expect(r[m].usage.find(u => u.startsWith('Papier'))).toContain('/PrintState/ON');
    expect(r[m].usage.find(u => u.startsWith('Papier'))).toContain('/ExportState/OFF');
    expect(m === 'enr' || !r[m].usage.some(u => u.startsWith('P2'))).toBe(true);
    // /AS : Print (a, b) et View (a seul, c retiré) ; Export (c seul) disparaît
    expect([m, r[m].as]).toEqual([m, m === 'enr' ? ['/Print:2', '/View:2', '/Export:1'] : ['/Print:2', '/View:1']]);
    // PDF.js 3.11 ne lit ni /Usage ni /AS : le rendu suit l'état par défaut (a visible, b masqué), identique à la source dans les deux intents
    expect([m, r[m].rendu]).toEqual([m, r.rendu.source]);
  }
});

test('B4 (calques) : contenu masqué par une expression /VE (OCMD), simple, imbriquée ou sur un calque partagé avec la page retirée : reste masqué', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const out = {};
    for (const cas of ['simple', 'imbriquee', 'partage', 'partageOCGs', 'partageImage', 'temoinVisible']) {
      const { d, ctx, N, S, police, p1, p2 } = await V.base();
      const a = ctx.register(ctx.obj({ Type: 'OCG', Name: S('A') })), b = ctx.register(ctx.obj({ Type: 'OCG', Name: S('B') }));
      const ve = { simple: ['Not', a], imbriquee: ['And', b, ['Not', a]], partage: ['Not', a], temoinVisible: ['Or', a, b] }[cas];
      const ocmd = ctx.register(ctx.obj(cas === 'partageOCGs' ? { Type: 'OCMD', OCGs: [a], P: 'AllOff' } : { Type: 'OCMD', VE: ve || ['Not', a] }));
      // partageImage : image noire soumise à l'OCMD par sa clé /OC
      const img = ctx.register(ctx.flateStream(new Uint8Array(64), { Type: 'XObject', Subtype: 'Image', Width: 8, Height: 8, ColorSpace: 'DeviceGray', BitsPerComponent: 8, OC: ocmd }));
      p1.node.set(N('Resources'), ctx.obj({ Font: { F1: police }, Properties: { M0: ocmd }, XObject: { Im0: img } }));
      p1.node.set(N('Contents'), ctx.register(ctx.flateStream('BT /F1 12 Tf 10 150 Td (VISIBLE) Tj ET ' + (cas === 'partageImage' ? 'q 100 0 0 60 50 50 cm /Im0 Do Q' : '/OC /M0 BDC 0 0 0 rg 50 50 100 60 re f EMC'))));
      if (cas.startsWith('partage')) {   // la page retirée utilise le même calque directement
        p2.node.set(N('Resources'), ctx.obj({ Font: { F1: police }, Properties: { P0: a } }));
        p2.node.set(N('Contents'), ctx.register(ctx.flateStream('/OC /P0 BDC 0 0 0 rg 0 0 10 10 re f EMC BT /F1 12 Tf 10 150 Td (PAGE2) Tj ET')));
      }
      d.catalog.set(N('OCProperties'), ctx.obj({ OCGs: [a, b], D: { BaseState: 'ON' } }));
      const src = await V.source(d), pt = [[100, 120]];   // dans le rectangle soumis au calque
      const cav = await V.exp([V.p(src, 0), V.p(src, 1, [V.zone])]), ext = await V.exp([V.p(src, 0)]);
      out[cas] = { erreurs: [cav.erreur, ext.erreur], source: (await V.pixels(src.brut, 1, pt))[0][0],
        cav: cav.o && (await V.pixels(cav.o, 1, pt))[0][0], ext: ext.o && (await V.pixels(ext.o, 1, pt))[0][0] };
    }
    return out;
  });
  for (const cas of ['simple', 'imbriquee', 'partage', 'partageOCGs', 'partageImage']) expect([cas, r[cas]]).toEqual([cas, { erreurs: [undefined, undefined], source: 255, cav: 255, ext: 255 }]);
  expect(r.temoinVisible).toEqual({ erreurs: [undefined, undefined], source: 0, cav: 0, ext: 0 });   // témoin : une expression vraie reste visible
});

test('B5 : champ signé sans /SigFlags dans le formulaire : avis qui nomme la signature et dit que son cadre visible est retiré', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const out = {};
    for (const flags of [false, true]) {
      const { d, ctx, N, S, p1 } = await V.base();
      const sig = ctx.register(ctx.obj({ Type: 'Sig', Filter: 'Adobe.PPKLite', Contents: PDFLib.PDFHexString.fromText('x'), ByteRange: [0, 1, 2, 1] }));
      const ap = ctx.register(ctx.flateStream('0 0 0 rg 0 0 100 40 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 40] }));
      const w = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Sig', T: S('Signature1'), V: sig, Rect: [20, 20, 120, 60], P: p1.ref, F: 4, AP: { N: ap } }));
      p1.node.set(N('Annots'), ctx.obj([w]));
      d.catalog.set(N('AcroForm'), ctx.obj(flags ? { Fields: [w], SigFlags: 3 } : { Fields: [w] }));
      const src = await V.source(d), e = await V.exp([V.p(src, 0), V.p(src, 1)]), ext = await V.exp([V.p(src, 1)]);
      out[flags] = { erreur: e.erreur, avis: e.avis.join(' | '), avisExt: ext.avis.join(' | ') };
    }
    return out;
  });
  for (const k of ['false', 'true']) {
    expect(r[k].erreur).toBeUndefined();
    expect(r[k].avis).toContain('signature électronique');
    expect(r[k].avis).toContain('« Signature1 »');
    expect(r[k].avis).toContain('cadre visible');
  }
  expect(r.false.avisExt).not.toContain('signature');   // page de la signature retirée, sans /SigFlags : rien à signaler
  expect(r.true.avisExt).toContain('ne sera plus valide');   // /SigFlags : avis général, sans cadre retiré
  expect(r.true.avisExt).not.toContain('cadre visible');
});

test('B4 (calques) : l\'organisation des calques gardés (/Order, /RBGroups, /Configs) n\'est pas recopiée : avis ; sans organisation, aucun avis', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const out = {};
    for (const cas of ['ordre', 'groupes', 'configs', 'aucune', 'calqueRetire']) {
      const { d, ctx, N, S, police, p1, p2 } = await V.base();
      const a = ctx.register(ctx.obj({ Type: 'OCG', Name: S('A') })), b = ctx.register(ctx.obj({ Type: 'OCG', Name: S('B') }));
      const sur = cas === 'calqueRetire' ? p2 : p1;   // le calque n'est utilisé que par la page retirée
      sur.node.set(N('Resources'), ctx.obj({ Font: { F1: police }, Properties: { OC0: a } }));
      sur.node.set(N('Contents'), ctx.register(ctx.flateStream('/OC /OC0 BDC 0 0 0 rg 50 50 20 20 re f EMC BT /F1 12 Tf 10 150 Td (VISIBLE) Tj ET')));
      const D = { BaseState: 'ON', ...(cas === 'ordre' || cas === 'calqueRetire' ? { Order: [a, b] } : {}), ...(cas === 'groupes' ? { RBGroups: [[a, b]] } : {}) };
      d.catalog.set(N('OCProperties'), ctx.obj({ OCGs: [a, b], D, ...(cas === 'configs' ? { Configs: [{ Name: S('Impression'), OFF: [a] }] } : {}) }));
      const src = await V.source(d), e = await V.exp([V.p(src, 0)]);
      out[cas] = { erreur: e.erreur, organisation: e.avis.some(x => x.includes('organisation des calques')) };
    }
    return out;
  });
  expect(r).toEqual({ ordre: { erreur: undefined, organisation: true }, groupes: { erreur: undefined, organisation: true }, configs: { erreur: undefined, organisation: true },
    aucune: { erreur: undefined, organisation: false }, calqueRetire: { erreur: undefined, organisation: false } });
});

test('revue Copilot : chaîne indirecte privée de la page retirée visée par une clé typée ; espace de couleur partagé refusé une fois, refusé toujours', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const out = {};
    { // /ToUnicode d'une police gardée → chaîne indirecte du /PieceInfo de la page retirée
      const { d, ctx, N, p1, p2 } = await V.base();
      const ch = ctx.register(PDFLib.PDFString.of('S_CHAINE_PRIVEE'));
      p2.node.set(N('PieceInfo'), ctx.obj({ App: { Private: ch } }));
      p1.node.set(N('Resources'), ctx.obj({ Font: { F1: ctx.register(ctx.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Courier', ToUnicode: ch })) } }));
      out.chaine = V.sans(await V.deuxModes(await V.source(d), ['S_CHAINE_PRIVEE']));
    }
    for (const sorte of ['ICCBased', 'Indexed']) {   // deux images gardées partagent un espace dont le flux vient du /PieceInfo de la page retirée
      const { d, ctx, N, police, p1, p2 } = await V.base();
      // table /Indexed d'un octet (taille juste) : le marqueur est dans son dictionnaire
      const prive = ctx.register(sorte === 'Indexed' ? ctx.flateStream('S', { Marque: PDFLib.PDFString.of('S_CS_PRIVE') }) : ctx.flateStream('S_CS_PRIVE'.padEnd(64, '.'), { N: 1 }));
      p2.node.set(N('PieceInfo'), ctx.obj({ App: { Private: prive } }));
      const cs = ctx.register(ctx.obj(sorte === 'Indexed' ? ['Indexed', 'DeviceGray', 0, prive] : ['ICCBased', prive]));
      p1.node.set(N('Resources'), ctx.obj({ Font: { F1: police }, XObject: { A: V.image(ctx, 'IMG1', { ColorSpace: cs }), B: V.image(ctx, 'IMG2', { ColorSpace: cs }) } }));
      p1.node.set(N('Contents'), ctx.register(ctx.flateStream('BT /F1 12 Tf 10 150 Td (VISIBLE) Tj ET q 10 0 0 10 0 0 cm /A Do Q q 10 0 0 10 20 0 cm /B Do Q')));
      out[sorte] = V.sans(await V.deuxModes(await V.source(d), ['S_CS_PRIVE']));
    }
    return out;
  });
  for (const k of ['chaine', 'ICCBased', 'Indexed']) {
    expect([k, r[k].source[k === 'chaine' ? 'S_CHAINE_PRIVEE' : 'S_CS_PRIVE'].length > 0]).toEqual([k, true]);   // témoin : le marqueur est dans la source
    expect([k, r[k].cav.erreur, r[k].cav.restes, r[k].ext.erreur, r[k].ext.restes]).toEqual([k, undefined, [], undefined, []]);
  }
});

test('revue Copilot : extraction d\'une page illisible à /Resources et /Font indirects : pas de refus à tort, avis ; clé privée des ressources toujours refusée', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const out = {};
    for (const cas of ['indirectes', 'clePrivee']) {
      const { d, ctx, N, S, police, p1 } = await V.base();
      const res = ctx.obj({ Font: ctx.register(ctx.obj({ F1: police })), ProcSet: ctx.register(ctx.obj(['PDF', 'Text'])) });
      p1.node.set(N('Resources'), ctx.register(res));
      p1.node.set(N('Contents'), ctx.register(ctx.stream('xx', { Filter: 'FiltreInconnu' })));
      const src = await V.source(d), e = await V.exp([V.p(src, 0)]);
      let ecarts = null;
      if (cas === 'clePrivee' && e.o) {   // contrôle direct : une clé hors schéma dans des ressources gardées entières compte comme écart
        const dc = await PDFLib.PDFDocument.load(e.o), rr = dc.getPage(0).node.Resources();
        rr.set(N('Xyz'), dc.context.register(PDFLib.PDFString.of('S')));
        ecarts = MPDS.pdfRessources.controler(dc.context, dc.getPages()).autres;
      }
      out[cas] = { erreur: e.erreur, avis: e.avis.join(' '), ecarts };
    }
    return out;
  });
  expect(r.indirectes.erreur).toBeUndefined();
  expect(r.indirectes.avis).toContain('ne peut pas être lu');
  expect(r.clePrivee.erreur).toBeUndefined();
  expect(r.clePrivee.ecarts).toBeGreaterThan(0);
});

test('revue Copilot (D) : champ signé sur une page convertie en image (caviardage partiel ou « pages en image »), sans /SigFlags : avis, le cadre reste dans l\'image', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const out = {};
    for (const cas of ['caviardagePartiel', 'pagesEnImage', 'pageRetiree']) {
      const { d, ctx, N, S, p1 } = await V.base();
      const sig = ctx.register(ctx.obj({ Type: 'Sig', Filter: 'Adobe.PPKLite', Contents: PDFLib.PDFHexString.fromText('x'), ByteRange: [0, 1, 2, 1] }));
      const ap = ctx.register(ctx.flateStream('0 0 0 rg 0 0 100 40 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 40] }));
      const w = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Sig', T: S('Signature1'), V: sig, Rect: [20, 20, 120, 60], P: p1.ref, F: 4, AP: { N: ap } }));
      p1.node.set(N('Annots'), ctx.obj([w]));
      d.catalog.set(N('AcroForm'), ctx.obj({ Fields: [w] }));
      const src = await V.source(d), petite = { type: 'caviar', x: 150, y: 150, w: 20, h: 20 }, avis = [];
      let o, erreur;
      try {
        if (cas === 'caviardagePartiel') o = await MPDS.pdfExport.construire([V.p(src, 0, [petite]), V.p(src, 1)], avis, avis, []);
        if (cas === 'pagesEnImage') o = await MPDS.pdfExport.construire([V.p(src, 0), V.p(src, 1)], avis, avis, [], { trame: { dpi: 72, qualite: 0.8 } });
        if (cas === 'pageRetiree') o = await MPDS.pdfExport.construire([V.p(src, 1, [petite])], avis, avis, []);   // la page signée n'est pas exportée
      } catch (e) { erreur = e.message; }
      out[cas] = { erreur, avis: avis.join(' | '), pixel: o && (await V.pixels(o, 1, [[70, 160]]))[0][0] };
    }
    return out;
  });
  for (const cas of ['caviardagePartiel', 'pagesEnImage']) {
    expect([cas, r[cas].erreur]).toEqual([cas, undefined]);
    expect(r[cas].avis).toContain('convertie en image, son cadre (« Signature1 ») n\'est pas retiré');
    expect(r[cas].avis).not.toContain('est retiré du fichier exporté');
    expect([cas, r[cas].pixel < 60]).toEqual([cas, true]);   // le cadre noir est bien dans l'image : l'avis dit vrai
  }
  expect(r.pageRetiree.erreur).toBeUndefined();
  expect(r.pageRetiree.avis).not.toContain('signature');   // page signée non exportée : rien à signaler
});

test('liens /URI : seuls http, https et mailto restent, réécrits sous la forme validée (hexadécimal, parenthèses comprises) ; /A et /PA ; avis', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { d, ctx, N, S, p1 } = await V.base();
    const refuses = ['javascript:alert("S_URI_JS")', 'JaVaScRiPt:S_URI_CASSE', ' javascript:S_URI_ESPACE', 'jav\tascript:S_URI_TAB', 'file:///S_URI_FILE', 'data:text/html,S_URI_DATA', 'smb://S_URI_SMB/x', 'S_URI_RELATIF.html'];
    const lien = (cle, uri, hex) => ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 10, 10], [cle]: { S: 'URI', URI: hex ? PDFLib.PDFHexString.fromText(uri) : S(uri) } }));
    p1.node.set(N('Annots'), ctx.obj([
      ...refuses.map(u => lien('A', u)), lien('PA', 'javascript:S_URI_PA'), lien('A', 'javascript:S_URI_HEX', true),
      lien('A', 'HTTPS://Exemple.FR'), lien('A', 'https://exemple.fr/a)b(c?q=\\(', true), lien('A', 'mailto:a@b.fr'), lien('PA', 'https://pa.example/x'), lien('A', 'https://hex.example/', true),
    ]));
    // /URI de toutes les actions du fichier, lues objet par objet (directes comprises)
    const uris = async o => {
      const dc = await PDFLib.PDFDocument.load(o), r = [];
      const voir = x => {
        if (x instanceof PDFLib.PDFDict) { const u = x.get(N('URI')); if (u && u.decodeText) r.push(u.decodeText()); x.values().forEach(voir); }
        else if (x instanceof PDFLib.PDFArray) x.asArray().forEach(voir);
      };
      dc.context.enumerateIndirectObjects().forEach(([, x]) => voir(x));
      return [...new Set(r)].sort();
    };
    const pdfjs = async o => { const dc = await (await MPDS.pdfjs.ouvrir(o.slice().buffer)).promise; return (await (await dc.getPage(1)).getAnnotations()).map(a => a.url).filter(Boolean).sort(); };
    const M = ['S_URI_JS', 'S_URI_CASSE', 'S_URI_ESPACE', 'S_URI_TAB', 'S_URI_FILE', 'S_URI_DATA', 'S_URI_SMB', 'S_URI_RELATIF', 'S_URI_PA', 'S_URI_HEX'];
    const m = await V.deuxModes(await V.source(d), M), out = { source: V.restes(m.source).length };
    for (const k of ['cav', 'ext']) out[k] = { erreur: m[k].erreur, restes: m[k].restes, avis: m[k].avis.join(' '), uris: await uris(m[k].octets), pdfjs: await pdfjs(m[k].octets) };
    return out;
  });
  expect(r.source).toBe(10);   // témoin : chaque adresse refusée est dans la source
  for (const k of ['cav', 'ext']) {
    expect([k, r[k].erreur, r[k].restes]).toEqual([k, undefined, []]);
    expect(r[k].avis).toContain('les liens vers des adresses autres que web (http, https) ou courriel (mailto)');
    expect([k, r[k].uris]).toEqual([k, ['https://exemple.fr/', 'https://exemple.fr/a)b(c?q=\\(', 'https://hex.example/', 'https://pa.example/x', 'mailto:a@b.fr']]);
    expect([k, r[k].pdfjs]).toEqual([k, ['https://exemple.fr/', 'https://exemple.fr/a)b(c?q=\\(', 'https://hex.example/', 'mailto:a@b.fr']]);   // fichier lisible ; /PA n'est pas un lien pour PDF.js
  }
});


test('liens /URI : enregistrement de toutes les pages, vérification après copie', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { d, ctx, N, S, p1 } = await V.base();
    const adresse = 'HTTP://Exemple.FR/a', canonique = 'http://exemple.fr/a';
    const a = ctx.register(ctx.obj({ S: 'URI', URI: S(adresse) }));
    const annot = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 10, 10], A: a }));
    p1.node.set(N('Annots'), ctx.obj([annot]));
    const src = await V.source(d), pages = [V.p(src, 0), V.p(src, 1)];
    const { o, erreur } = await V.exp(pages);
    if (!o) return { erreur };
    const dc = await PDFLib.PDFDocument.load(o);
    const lien = dc.getPage(0).node.lookup(N('Annots')).lookup(0).lookup(N('A')).lookup(N('URI'));
    const originale = MPDS.pdfLecture.adresse;
    let refuse;
    try {
      // Simule un contrôle final qui invalide la valeur copiée, sans modifier la source.
      MPDS.pdfLecture.adresse = texte => texte === canonique ? null : originale(texte);
      refuse = await V.exp(pages);
    } finally { MPDS.pdfLecture.adresse = originale; }
    return { pages: dc.getPageCount(), adresse: lien.decodeText(), refus: refuse.erreur, octetsRefuses: !!refuse.o };
  });
  expect(r).toEqual({ pages: 2, adresse: 'http://exemple.fr/a', refus: expect.stringContaining('Export refusé'), octetsRefuses: false });
});
