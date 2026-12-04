// Module PDF — caviardage : ce que les ressources des pages gardées laissent passer (ressources.js). Chaque cas fabrique un
// PDF de 2 pages dont la page 2 porte une image secrète (« SECRETIMG ») ; on exporte la page 2 caviardée, puis la page 1 seule
// (extraction), et on cherche le secret objet par objet dans le fichier produit. La page 1 doit rester affichable.
'use strict';

const { test, expect, ouvrirApp } = require('./aide');

test.beforeEach(async ({ page }) => {
  await ouvrirApp(page);
  await page.evaluate(() => {
    // Assistant dans la page : window.ATT.exporter(nom) → { orig, cav, ext, avis, textes }
    const ATT = window.ATT = {};
    const H = 'BT /F1 12 Tf 10 100 Td (VISIBLE) Tj ET';
    const img = (ctx, m) => ctx.register(ctx.stream(m.padEnd(64, '.'), { Type: 'XObject', Subtype: 'Image', Width: 8, Height: 8, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }));
    const form = (ctx, c, extra = {}) => ctx.register(ctx.stream(c, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 200, 200], ...extra }));
    const cs = (ctx, c) => ctx.register(ctx.stream(c));
    const nom = PDFLib => PDFLib.PDFName.of.bind(PDFLib.PDFName);
    // pages : ressources du nœud /Pages, contenus : page 1 affiche « VISIBLE », page 2 montre l'image secrète
    const heritees = (d, ctx, p1, p2, res, c1, c2) => {
      const N = nom(PDFLib);
      d.catalog.Pages().set(N('Resources'), res);
      p1.node.delete(N('Resources')); p2.node.delete(N('Resources'));
      p1.node.set(N('Contents'), cs(ctx, c1)); p2.node.set(N('Contents'), cs(ctx, c2 || 'q /Im2 Do Q'));
    };
    ATT.docs = {
      // formulaire de la page 1 dont /Resources est le dictionnaire partagé qui porte aussi l'image secrète
      form: ({ d, ctx, f, p1, p2 }) => {
        const N = nom(PDFLib), r = ctx.register(ctx.obj({ Font: { F1: f.ref } }));
        ctx.lookup(r).set(N('XObject'), ctx.obj({ Fk: form(ctx, H, { Resources: r }), Im2: img(ctx, 'SECRETIMG') }));
        heritees(d, ctx, p1, p2, r, '/Fk Do');
      },
      pattern: ({ d, ctx, f, p1, p2 }) => {
        const N = nom(PDFLib), r = ctx.register(ctx.obj({ Font: { F1: f.ref }, XObject: { Im2: img(ctx, 'SECRETIMG') } }));
        const pat = ctx.register(ctx.stream('0 0 5 5 re f', { Type: 'Pattern', PatternType: 1, PaintType: 1, TilingType: 1, BBox: [0, 0, 10, 10], XStep: 10, YStep: 10, Resources: r }));
        ctx.lookup(r).set(N('Pattern'), ctx.obj({ P1: pat }));
        heritees(d, ctx, p1, p2, r, H + ' /Pattern cs /P1 scn 0 0 50 50 re f');
      },
      masque: ({ d, ctx, f, p1, p2 }) => {   // masque doux : groupe /G à /Resources partagées
        const N = nom(PDFLib), r = ctx.register(ctx.obj({ Font: { F1: f.ref }, XObject: { Im2: img(ctx, 'SECRETIMG') } }));
        const g = form(ctx, '0 0 50 50 re f', { Group: { S: 'Transparency', CS: 'DeviceGray' }, Resources: r });
        ctx.lookup(r).set(N('ExtGState'), ctx.obj({ GS1: { Type: 'ExtGState', SMask: { Type: 'Mask', S: 'Luminosity', G: g } } }));
        heritees(d, ctx, p1, p2, r, '/GS1 gs ' + H);
      },
      type3: ({ d, ctx, p1, p2 }) => {
        const N = nom(PDFLib), r = ctx.register(ctx.obj({ XObject: { Im2: img(ctx, 'SECRETIMG') } }));
        const t3 = ctx.register(ctx.obj({ Type: 'Font', Subtype: 'Type3', FontBBox: [0, 0, 1, 1], FontMatrix: [0.001, 0, 0, 0.001, 0, 0], FirstChar: 65, LastChar: 65, Widths: [1000],
          Encoding: { Type: 'Encoding', Differences: [65, 'a'] }, CharProcs: { a: cs(ctx, '1000 0 d0 0 0 500 500 re f') }, Resources: r }));
        ctx.lookup(r).set(N('Font'), ctx.obj({ T3: t3 }));
        heritees(d, ctx, p1, p2, r, 'BT /T3 12 Tf 10 100 Td (AAA) Tj ET');
      },
      ap: ({ d, ctx, f, p1, p2 }) => {   // apparence /AP d'une annotation de la page gardée, /Resources partagées
        const N = nom(PDFLib), r = ctx.register(ctx.obj({ XObject: { Im2: img(ctx, 'SECRETIMG') }, Font: { F1: f.ref } }));
        const ap = form(ctx, '0 0 10 10 re f', { Resources: r });
        p1.node.set(N('Annots'), ctx.obj([ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Square', Rect: [0, 0, 20, 20], AP: { N: ap } }))]));
        heritees(d, ctx, p1, p2, r, H);
      },
      hide: ({ ctx, f, p1, p2 }) => {   // action /Hide d'une annotation gardée vers une annotation de la page 2 sans /P
        const N = nom(PDFLib), m = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Text', Rect: [0, 0, 10, 10], Contents: PDFLib.PDFString.of('SECRETIMG') }));
        p2.node.set(N('Annots'), ctx.obj([m]));
        p1.node.set(N('Annots'), ctx.obj([ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 10, 10], A: { S: 'Hide', T: m } }))]));
        p1.node.set(N('Contents'), cs(ctx, H)); p1.node.set(N('Resources'), ctx.obj({ Font: { F1: f.ref } }));
      },
      // formulaire de la page 2 (sans /Resources : il lit celles du parent et peint l'image secrète) accroché à une clé qui ne
      // dessine rien : /PieceInfo d'un formulaire gardé, ou /OC d'une image gardée (via un dictionnaire de contenu optionnel)
      pieceInfo: ({ d, ctx, f, p1, p2 }) => {
        const fx2 = form(ctx, '/Im2 Do'), fk = form(ctx, H, { PieceInfo: { App: { LastModified: PDFLib.PDFString.of('D:2026'), Private: fx2 } } });
        heritees(d, ctx, p1, p2, ctx.obj({ XObject: { Fk: fk, Fx2: fx2, Im2: img(ctx, 'SECRETIMG') }, Font: { F1: f.ref } }), '/Fk Do', '/Fx2 Do');
      },
      ocPerso: ({ d, ctx, f, p1, p2 }) => {
        const fx2 = form(ctx, '/Im2 Do'), ocg = ctx.register(ctx.obj({ Type: 'OCG', Name: PDFLib.PDFString.of('c'), Extra: fx2 }));
        const im1 = ctx.register(ctx.stream('IMAGEPUBLIQUE'.padEnd(64, '.'), { Type: 'XObject', Subtype: 'Image', Width: 8, Height: 8, ColorSpace: 'DeviceGray', BitsPerComponent: 8, OC: ocg }));
        heritees(d, ctx, p1, p2, ctx.obj({ XObject: { Im1: im1, Fx2: fx2, Im2: img(ctx, 'SECRETIMG') }, Font: { F1: f.ref } }), H + ' q 9 0 0 9 0 0 cm /Im1 Do Q', '/Fx2 Do');
      },
      // motif de dégradé (dictionnaire, sans contenu) dont /ExtGState → masque doux → groupe /G à /Resources partagées ; le secret est du TEXTE (formulaire)
      degrade: ({ d, ctx, f, p1, p2 }) => {
        const N = nom(PDFLib), fx = ctx.register(ctx.stream('BT /F1 12 Tf 10 100 Td (SECRETIMG) Tj ET', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 200, 200], Resources: { Font: { F1: f.ref } } }));
        const r = ctx.register(ctx.obj({ Font: { F1: f.ref }, XObject: { Fx2: fx } }));
        const g = form(ctx, '0 0 50 50 re f', { Group: { S: 'Transparency', CS: 'DeviceGray' }, Resources: r });
        const sh = ctx.obj({ ShadingType: 2, ColorSpace: 'DeviceRGB', Coords: [0, 0, 200, 0], Function: { FunctionType: 2, Domain: [0, 1], C0: [1, 0, 0], C1: [0, 0, 1], N: 1 } });
        ctx.lookup(r).set(N('Pattern'), ctx.obj({ P1: ctx.register(ctx.obj({ Type: 'Pattern', PatternType: 2, Shading: sh, ExtGState: { SMask: { Type: 'Mask', S: 'Luminosity', G: g } } })) }));
        heritees(d, ctx, p1, p2, r, H + ' /Pattern cs /P1 scn 0 0 100 100 re f', '/Fx2 Do');
      },
      // même chemin, mais le groupe peint une image LÉGITIME : le caviardage ne doit pas être refusé
      degradeLegitime: ({ ctx, f, p1 }) => {
        const N = nom(PDFLib), r = ctx.register(ctx.obj({ XObject: { ImG: img(ctx, 'IMAGEPUBLIQUE') } }));
        const g = form(ctx, 'q 50 0 0 50 0 0 cm /ImG Do Q', { Group: { S: 'Transparency', CS: 'DeviceGray' }, Resources: r });
        const sh = ctx.obj({ ShadingType: 2, ColorSpace: 'DeviceRGB', Coords: [0, 0, 200, 0], Function: { FunctionType: 2, Domain: [0, 1], C0: [1, 0, 0], C1: [0, 0, 1], N: 1 } });
        p1.node.set(N('Resources'), ctx.obj({ Font: { F1: f.ref }, Pattern: { P1: ctx.register(ctx.obj({ Type: 'Pattern', PatternType: 2, Shading: sh, ExtGState: { SMask: { Type: 'Mask', S: 'Luminosity', G: g } } })) } }));
        p1.node.set(N('Contents'), cs(ctx, H + ' /Pattern cs /P1 scn 0 0 100 100 re f'));
      },
      // /ExtGState /Font [police Type3 taille] : la police Type3 porte les /Resources partagées ; le secret est du TEXTE
      policeGs: ({ d, ctx, f, p1, p2 }) => {
        const N = nom(PDFLib), fx = ctx.register(ctx.stream('BT /F1 12 Tf 10 100 Td (SECRETIMG) Tj ET', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 200, 200], Resources: { Font: { F1: f.ref } } }));
        const r = ctx.register(ctx.obj({ XObject: { Fx2: fx } }));
        const t3 = ctx.register(ctx.obj({ Type: 'Font', Subtype: 'Type3', FontBBox: [0, 0, 1, 1], FontMatrix: [0.001, 0, 0, 0.001, 0, 0], FirstChar: 65, LastChar: 65, Widths: [1000],
          Encoding: { Type: 'Encoding', Differences: [65, 'a'] }, CharProcs: { a: cs(ctx, '1000 0 d0 0 0 500 500 re f') }, Resources: r }));
        ctx.lookup(r).set(N('ExtGState'), ctx.obj({ GF: { Type: 'ExtGState', Font: [t3, 12] } }));
        heritees(d, ctx, p1, p2, r, 'BT /GF gs 10 100 Td (AAA) Tj ET', '/Fx2 Do');
      },
      alternates: ({ ctx, f, p1 }) => {   // image avec /Alternates : l'image de remplacement est légitime
        const N = nom(PDFLib), alt = img(ctx, 'IMAGEALT');
        p1.node.set(N('Resources'), ctx.obj({ Font: { F1: f.ref }, XObject: { Im: ctx.register(ctx.stream('IMAGEPRINC'.padEnd(64, '.'), { Type: 'XObject', Subtype: 'Image', Width: 8, Height: 8, ColorSpace: 'DeviceGray', BitsPerComponent: 8, Alternates: [{ Image: alt, DefaultForPrinting: true }] })) } }));
        p1.node.set(N('Contents'), cs(ctx, H + ' q 20 0 0 20 0 0 cm /Im Do Q'));
      },
      apIllisible: ({ ctx, f, p1 }) => {   // apparence d'annotation dont le flux ne se décode pas
        const N = nom(PDFLib), ap = ctx.register(PDFLib.PDFRawStream.of(ctx.obj({ Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 20, 20], Filter: 'FlateDecode', Resources: {} }), new TextEncoder().encode('casse')));
        p1.node.set(N('Annots'), ctx.obj([ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Square', Rect: [10, 10, 30, 30], AP: { N: ap } }))]));
        p1.node.set(N('Contents'), cs(ctx, H)); p1.node.set(N('Resources'), ctx.obj({ Font: { F1: f.ref } }));
      },
      cleForme: ({ ctx, f, p1 }) => {   // formulaire (XObject) sur une clé inconnue de la page gardée
        const N = nom(PDFLib);
        p1.node.set(N('Xyz'), form(ctx, '0 0 5 5 re f'));
        p1.node.set(N('Contents'), cs(ctx, H)); p1.node.set(N('Resources'), ctx.obj({ Font: { F1: f.ref } }));
      },
      cle: ({ ctx, f, p1 }) => {   // chemin que le filtrage ne connaît pas : image sur une clé privée de la page gardée
        const N = nom(PDFLib);
        p1.node.set(N('Xyz'), img(ctx, 'SECRETIMG'));
        p1.node.set(N('Contents'), cs(ctx, H)); p1.node.set(N('Resources'), ctx.obj({ Font: { F1: f.ref } }));
      },
      illisible: ({ d, ctx, f, p1, p2 }) => {   // contenu de la page gardée : Flate cassé
        const N = nom(PDFLib);
        d.catalog.Pages().set(N('Resources'), ctx.obj({ XObject: { Im2: img(ctx, 'SECRETIMG') }, Font: { F1: f.ref } }));
        p1.node.delete(N('Resources')); p2.node.delete(N('Resources'));
        p1.node.set(N('Contents'), ctx.register(PDFLib.PDFRawStream.of(ctx.obj({ Filter: 'FlateDecode' }), new TextEncoder().encode('pas du zlib'))));
        p2.node.set(N('Contents'), cs(ctx, 'q /Im2 Do Q'));
      },
      // la page gardée cite /Im2 comme étiquette (BMC, BDC), comme nom de propriétés (BDC) et comme nom de police (Tf) : ce n'est pas l'image /Im2 (secrète) de la page retirée
      etiquette: ({ d, ctx, f, p1, p2 }) => {
        heritees(d, ctx, p1, p2, ctx.obj({ Font: { F1: f.ref, Im2: f.ref }, XObject: { Im2: img(ctx, 'SECRETIMG') } }),
          '/Im2 BMC /Im2 <</MCID 0>> BDC /Span /Im2 BDC BT /Im2 9 Tf 10 100 Td (VISIBLE) Tj ET EMC EMC EMC');
      },
      // le secret SECRETIMG (image /Im2 de la page retirée) face à des contenus de la page gardée qui citent /Im2 sans l'afficher
      // coupure entre deux flux : le nom reste en fin de flux (la norme coupe entre deux jetons), son opérateur ouvre le flux suivant
      coupe: ({ d, ctx, f, p1, p2 }) => {
        heritees(d, ctx, p1, p2, ctx.obj({ Font: { F1: f.ref }, XObject: { Im2: img(ctx, 'SECRETIMG') } }), H);
        p1.node.set(nom(PDFLib)('Contents'), ctx.obj([cs(ctx, H + ' /Im2'), cs(ctx, 'BMC EMC')]));
      },
      coupeRi: ({ d, ctx, f, p1, p2 }) => {
        heritees(d, ctx, p1, p2, ctx.obj({ Font: { F1: f.ref }, XObject: { Im2: img(ctx, 'SECRETIMG') } }), H);
        p1.node.set(nom(PDFLib)('Contents'), ctx.obj([cs(ctx, H + ' /Im2'), cs(ctx, 'ri')]));
      },
      // flux collés sans séparateur, comme PDF.js : un commentaire non terminé avale le flux suivant (/Im2 Do jamais peint)
      commentaireColle: ({ d, ctx, f, p1, p2 }) => {
        heritees(d, ctx, p1, p2, ctx.obj({ Font: { F1: f.ref }, XObject: { Im2: img(ctx, 'SECRETIMG') } }), H);
        p1.node.set(nom(PDFLib)('Contents'), ctx.obj([cs(ctx, H + ' % note'), cs(ctx, 'q 50 0 0 50 0 0 cm /Im2 Do Q')]));
      },
      // … et un nom coupé entre deux flux se recolle : « /Im » + « 2 Do » est /Im2 (image publique), pas /Im (secrète)
      nomColle: ({ d, ctx, f, p1, p2 }) => {
        heritees(d, ctx, p1, p2, ctx.obj({ Font: { F1: f.ref }, XObject: { Im: img(ctx, 'SECRETIMG'), Im2: img(ctx, 'PUBLIQUE') } }), H, '/Im Do');
        p1.node.set(nom(PDFLib)('Contents'), ctx.obj([cs(ctx, H + ' q 50 0 0 50 0 0 cm /Im'), cs(ctx, '2 Do Q')]));
      },
      // dictionnaire d'une image en ligne : /CS /Im2 est un espace colorimétrique, /F /AHx un filtre abrégé : pas des images
      biCs: ({ d, ctx, f, p1, p2 }) => {
        heritees(d, ctx, p1, p2, ctx.obj({ Font: { F1: f.ref }, XObject: { Im2: img(ctx, 'SECRETIMG') }, ColorSpace: { Im2: PDFLib.PDFName.of('DeviceGray') } }),
          H + ' q 9 0 0 9 0 0 cm BI /W 1 /H 1 /CS /Im2 /BPC 8 ID x EI Q');
      },
      biFiltre: ({ d, ctx, f, p1, p2 }) => {
        heritees(d, ctx, p1, p2, ctx.obj({ Font: { F1: f.ref }, XObject: { AHx: img(ctx, 'SECRETIMG') } }),
          H + ' q 9 0 0 9 0 0 cm BI /W 1 /H 1 /CS /G /BPC 8 /F /AHx ID 7F> EI Q', '/AHx Do');
      },
      // replis « garder en cas de doute » : le filtre garde l'image, le contrôle (mode strict) ne la compte pas et refuse
      inconnu: ({ d, ctx, f, p1, p2 }) => {
        heritees(d, ctx, p1, p2, ctx.obj({ Font: { F1: f.ref }, XObject: { Im2: img(ctx, 'SECRETIMG') } }), H + ' BX /Im2 zz EX');
      },
      sansOperateur: ({ d, ctx, f, p1, p2 }) => {
        heritees(d, ctx, p1, p2, ctx.obj({ Font: { F1: f.ref }, XObject: { Im2: img(ctx, 'SECRETIMG') } }), H + ' /Im2 0 0 m 10 10 l S');
      },
      avantBI: ({ d, ctx, f, p1, p2 }) => {
        heritees(d, ctx, p1, p2, ctx.obj({ Font: { F1: f.ref }, XObject: { Im2: img(ctx, 'SECRETIMG') } }), H + ' /Im2 BI /W 1 /H 1 /CS /G /BPC 8 ID x EI');
      },
      // pages « importées » (embedPdf, comme pdfpages ou iText) : chaque page devient un formulaire dont /Resources est le dictionnaire hérité entier
      embed: async ({ d }) => {
        const { PDFDocument, PDFName } = PDFLib, s = await PDFDocument.create(), c = s.context, f = await s.embedFont(PDFLib.StandardFonts.Helvetica);
        const a = s.addPage([200, 200]), b = s.addPage([200, 200]);
        s.catalog.Pages().set(PDFName.of('Resources'), c.obj({ XObject: { Im1: img(c, 'IMAGEPUBLIQUE'), Im2: img(c, 'SECRETIMG') }, Font: { F1: f.ref } }));
        a.node.delete(PDFName.of('Resources')); b.node.delete(PDFName.of('Resources'));
        a.node.set(PDFName.of('Contents'), cs(c, 'BT /F1 12 Tf 10 100 Td (VISIBLE) Tj ET q 9 0 0 9 0 0 cm /Im1 Do Q')); b.node.set(PDFName.of('Contents'), cs(c, 'q /Im2 Do Q'));
        const dd = await PDFDocument.create(), [e1, e2] = await dd.embedPdf(await s.save(), [0, 1]);
        dd.addPage([200, 200]).drawPage(e1); dd.addPage([200, 200]).drawPage(e2);
        return dd;
      },
    };
    // objet par objet : les objets des pages sont compressés dans des flux d'objets, invisibles dans les octets bruts
    const fuit = async o => {
      const dc = await PDFLib.PDFDocument.load(o, { ignoreEncryption: true });
      return dc.context.enumerateIndirectObjects().some(([, x]) => {
        let s; try { s = x.contents ? new TextDecoder('latin1').decode(PDFLib.decodePDFRawStream(x).decode()) : ''; } catch { s = new TextDecoder('latin1').decode(x.contents); }
        return s.includes('SECRETIMG') || String(x).includes('SECRETIMG');
      });
    };
    ATT.exporter = async n => {
      await MPDS.chargerScript(MPDS.pdfExport.URL_LIB);
      const d = await PDFLib.PDFDocument.create(), ctx = d.context, f = await d.embedFont(PDFLib.StandardFonts.Helvetica);
      const p1 = d.addPage([200, 200]), p2 = d.addPage([200, 200]);
      const dd = (await ATT.docs[n]({ d, ctx, f, p1, p2 })) || d, octets = await dd.save({ useObjectStreams: false });
      const source = { nom: 'a.pdf', octets: octets.slice().buffer, doc: await (await MPDS.pdfjs.ouvrir(octets.slice().buffer)).promise };
      const r = { orig: await fuit(octets) };
      const texte = async o => { const dc = await (await MPDS.pdfjs.ouvrir(o.slice().buffer)).promise; return (await (await dc.getPage(1)).getTextContent()).items.map(i => i.str).join(''); };
      const zone = { type: 'caviar', x: 0, y: 0, w: 200, h: 200 };
      for (const [m, pages] of [['cav', [{ source, index: 0, rotation: 0, annots: [] }, { source, index: 1, rotation: 0, annots: [zone] }]], ['ext', [{ source, index: 0, rotation: 0, annots: [] }]]]) {
        const avis = [];
        try { const o = await MPDS.pdfExport.construire(pages, avis, avis, []); r[m] = { fuite: await fuit(o), texte: await texte(o), avis }; }
        catch (e) { r[m] = { erreur: e.message }; }
      }
      return r;
    };
  });
});

const exporter = (page, nom) => page.evaluate(n => ATT.exporter(n), nom);
// secret absent des deux exports, page 1 toujours affichée
async function sansFuite(page, nom, texte = 'VISIBLE') {
  const r = await exporter(page, nom);
  expect(r.orig).toBe(true);   // le contrôle voit bien le secret dans le fichier d'origine
  expect(r.cav.erreur).toBeUndefined();
  expect(r.cav.fuite).toBe(false);
  expect(r.ext.fuite).toBe(false);
  if (texte !== null) expect([r.cav.texte, r.ext.texte]).toEqual([texte, texte]);
}

test('pages importées (embedPdf) : le formulaire de la page 1 porte les ressources héritées entières, l\'image de la page 2 n\'en sort pas', async ({ page }) => {
  await sansFuite(page, 'embed');
});
test('formulaire gardé dont /Resources est le dictionnaire partagé', async ({ page }) => { await sansFuite(page, 'form'); });
test('motif de pavage et masque doux : leurs /Resources partagées ne ramènent pas l\'image', async ({ page }) => {
  await sansFuite(page, 'pattern');
  await sansFuite(page, 'masque');
});
test('police Type3 à /Resources partagées', async ({ page }) => { await sansFuite(page, 'type3', 'aaa'); });
test('apparence (/AP) d\'une annotation gardée à /Resources partagées', async ({ page }) => { await sansFuite(page, 'ap'); });
test('action /Hide vers une annotation de la page retirée (sans /P) : la note ne revient pas', async ({ page }) => { await sansFuite(page, 'hide'); });

test("nom employé comme étiquette ou comme police : l'image homonyme de la page retirée n'est pas gardée (octets du fichier produit)", async ({ page }) => {
  await sansFuite(page, 'etiquette');
});

test('contenu illisible : le caviardage est refusé ; sans caviardage, ressources gardées et avis', async ({ page }) => {
  const r = await exporter(page, 'illisible');
  expect(r.cav.erreur).toContain('Caviardage impossible à garantir : le contenu de la page 1 de « a.pdf » ne peut pas être lu');
  expect(r.ext.erreur).toBeUndefined();
  expect(r.ext.avis.join(' ')).toContain('Page 1 de « a.pdf » : son contenu ne peut pas être lu');
});

test('motif de dégradé et police d\'un ExtGState : les /Resources partagées au bout de ces chemins ne ramènent pas le texte d\'un formulaire', async ({ page }) => {
  await sansFuite(page, 'degrade');
  await sansFuite(page, 'policeGs', null);
});

test('pas de faux refus : image légitime d\'un masque doux de motif de dégradé, image de remplacement (/Alternates)', async ({ page }) => {
  for (const n of ['degradeLegitime', 'alternates']) {
    const r = await exporter(page, n);
    expect([n, r.cav.erreur]).toEqual([n, undefined]);
    expect(r.cav.texte).toBe('VISIBLE');
  }
});

test('apparence d\'annotation illisible : le refus le dit (et non « le contenu de la page »)', async ({ page }) => {
  const r = await exporter(page, 'apIllisible');
  expect(r.cav.erreur).toContain('Caviardage impossible à garantir : l\'apparence d\'une annotation de la page 1 de « a.pdf » ne peut pas être lue');
  expect(r.ext.avis.join(' ')).toContain('l\'apparence d\'une annotation ne peut pas être lue');
});

test('formulaire de la page retirée accroché à /PieceInfo (retiré de la copie) ou /OC (clé qui ne dessine rien) : jamais dans le fichier, caviardage refusé pour /OC', async ({ page }) => {
  for (const n of ['pieceInfo', 'ocPerso']) {
    const r = await exporter(page, n);
    expect(r.orig).toBe(true);
    // /PieceInfo d'un objet retenu est retiré avant la copie : rien à refuser ; /OC reste, le flux qu'il tire fait refuser
    expect([n, r.cav.erreur]).toEqual([n, n === 'pieceInfo' ? undefined : expect.stringContaining('Caviardage impossible à garantir')]);
    expect([n, r.ext.fuite === true]).toEqual([n, false]);   // extraction : refusée (sans fuite) ou propre
  }
});

test('garde-fou étendu : un formulaire (XObject) qu\'aucune page n\'atteint fait refuser le caviardage', async ({ page }) => {
  const r = await exporter(page, 'cleForme');
  expect(r.cav.erreur).toContain('Caviardage impossible à garantir : le fichier contiendrait 1 formulaire');
});

test('image en ligne terminée sans blanc avant EI (« 7F> EI », « 7F>EI », « z~>EI ») : les ressources qui suivent sont gardées, la page s\'affiche comme l\'original', async ({ page }) => {
  const r = await page.evaluate(async () => {
    await MPDS.chargerScript(MPDS.pdfExport.URL_LIB);
    const { PDFDocument, PDFName, StandardFonts } = PDFLib, sortie = [];
    for (const fin of [' 7F> EI', ' 7F>EI', ' z~>EI']) {
      const d = await PDFDocument.create(), ctx = d.context, f = await d.embedFont(StandardFonts.Helvetica), p = d.addPage([200, 200]);
      const im = ctx.register(ctx.stream('A'.repeat(64), { Type: 'XObject', Subtype: 'Image', Width: 8, Height: 8, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }));
      p.node.set(PDFName.of('Resources'), ctx.obj({ Font: { F1: f.ref }, XObject: { Im1: im } }));
      p.node.set(PDFName.of('Contents'), ctx.register(ctx.stream('q 10 0 0 10 0 0 cm BI /W 1 /H 1 /BPC 8 /CS /G /F ' + (fin.includes('~') ? '/A85' : '/AHx') + ' ID' + fin + ' Q q 50 0 0 50 50 50 cm /Im1 Do Q BT /F1 12 Tf 10 10 Td (VISIBLE) Tj ET')));
      const octets = await d.save(), source = { nom: 'a.pdf', octets: octets.slice().buffer, doc: await (await MPDS.pdfjs.ouvrir(octets.slice().buffer)).promise };
      const o = await MPDS.pdfExport.construire([{ source, index: 0, rotation: 0, annots: [] }]);
      const res = (await PDFDocument.load(o)).getPage(0).node.Resources();
      const dc = await (await MPDS.pdfjs.ouvrir(o.slice().buffer)).promise, pg = await dc.getPage(1), ol = await pg.getOperatorList();
      sortie.push({ fin, cles: res.keys().map(String).sort(), polices: res.lookup(PDFName.of('Font')).keys().length, images: res.lookup(PDFName.of('XObject')).keys().length,
        texte: (await pg.getTextContent()).items.map(i => i.str).join(''), peints: ol.fnArray.length });
    }
    return sortie;
  });
  for (const x of r) {
    expect([x.fin, x.polices, x.images, x.texte]).toEqual([x.fin, 1, 1, 'VISIBLE']);
  }
});

test('garde-fou sur le fichier produit : une image sur une clé inconnue de la page gardée fait refuser le caviardage', async ({ page }) => {
  const r = await exporter(page, 'cle');
  expect(r.orig).toBe(true);
  expect(r.cav.erreur).toContain('Caviardage impossible à garantir : le fichier contiendrait 1 image');
});

test("lecteur de contenu : noms rangés par catégorie selon l'opérateur ; commentaires, chaînes, images en ligne et noms échappés", async ({ page }) => {
  const r = await page.evaluate(() => {
    const j = (s, strict) => Object.fromEntries(Object.entries(MPDS.pdfRessources.jetons(s, strict)).filter(([, v]) => v.size).map(([k, v]) => [k, [...v].sort()]));
    return [
      j('/A 1 Tf % /B (dans un commentaire)\n/C Do'),
      j('(voir /Im2 \\) /X (imbriqué /Y)) /Z Do'),
      j('<2F496D32> /W Do'),
      j('/Im#31 Do /F#20x gs /S0 sh /C1 cs /C2 CS 0.5 /P1 scn /P2 SCN'),
      j('/T BMC /T2 <</MCID 0 /K /Dans>> BDC /Span /Prop BDC /Point MP /Point2 <</A [/B]>> DP'),
      j('/Inconnu ri /Autre /Machin zz'),
      j('q BI /W 8 /CS /G ID \u0000 /Cache \u0001 EI Q /Apres Do'),
      j('BI /W 8 /CS /Seul ID sans fin /Cache Do'),
      j('BI /W 1 /CS [/I /Base 1 <00>] /F /AHx /Im2 ID x EI /Im2 BI /W 1 /ColorSpace /Cs2 ID x EI /Im3 0 0 m BX /Im4 zz EX', true),
    ];
  });
  const tous = (...n) => Object.fromEntries(['XObject', 'Font', 'ExtGState', 'Pattern', 'Shading', 'ColorSpace', 'Properties'].map(k => [k, n]));
  expect(r[0]).toEqual({ Font: ['A'], XObject: ['C'] });
  expect(r[1]).toEqual({ XObject: ['Z'] });
  expect(r[2]).toEqual({ XObject: ['W'] });
  expect(r[3]).toEqual({ XObject: ['Im1'], ExtGState: ['F x'], Shading: ['S0'], ColorSpace: ['C1', 'C2'], Pattern: ['P1', 'P2'] });
  expect(r[4]).toEqual({ Properties: ['Prop'] });   // étiquettes (BMC, MP) et noms des dictionnaires en ligne : aucune catégorie
  expect(r[5]).toEqual(tous('Autre', 'Machin'));   // opérateur inconnu : toutes catégories ; « ri » : aucune
  expect(r[6]).toEqual({ ColorSpace: ['G'], XObject: ['Apres'] });   // dictionnaire d'image en ligne : seule la valeur de /CS est un nom de ressource
  expect(r[7]).toEqual({ ...tous('Cache'), ColorSpace: ['Cache', 'Seul'] });   // EI introuvable : tout le reste compte
  expect(r[8]).toEqual({ ColorSpace: ['Base', 'Cs2', 'I'] });   // mode strict : ni /Im2, /Im3, /Im4 (replis), ni /AHx
});

test('garde-fou : une image qu\'aucune page n\'atteint dans le fichier produit est comptée', async ({ page }) => {
  const r = await page.evaluate(async () => {
    await MPDS.chargerScript(MPDS.pdfExport.URL_LIB);
    const { PDFDocument, PDFName } = PDFLib, d = await PDFDocument.create(), c = d.context, p = d.addPage([200, 200]);
    const im = m => c.register(c.stream(m.padEnd(64, '.'), { Type: 'XObject', Subtype: 'Image', Width: 8, Height: 8, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }));
    p.node.set(PDFName.of('Resources'), c.obj({ XObject: { Im1: im('A'), Im2: im('B') } }));
    p.node.set(PDFName.of('Contents'), c.register(c.stream('q /Im1 Do Q')));
    const avant = MPDS.pdfRessources.controler(c, d.getPages()).images;
    p.node.set(PDFName.of('Contents'), c.register(c.stream('q /Im1 Do /Im2 Do Q')));
    return [avant, MPDS.pdfRessources.controler(c, d.getPages()).images];
  });
  expect(r).toEqual([1, 0]);   // Im2 n'est pas citée : orpheline ; citée : plus aucune
});

test("contenu en deux flux et dictionnaire d'image en ligne : ni /Im2 en fin de flux avant BMC ou ri, ni /CS /Im2, ni /F /AHx ne font garder l'image homonyme", async ({ page }) => {
  for (const n of ['coupe', 'coupeRi', 'biCs', 'biFiltre', 'commentaireColle', 'nomColle']) {
    const r = await exporter(page, n);
    expect([n, r.orig]).toEqual([n, true]);
    expect([n, r.cav.erreur, r.cav.fuite, r.cav.texte]).toEqual([n, undefined, false, 'VISIBLE']);
    expect([n, r.ext.erreur, r.ext.fuite, r.ext.texte]).toEqual([n, undefined, false, 'VISIBLE']);
  }
});

test('garde-fou en mode strict : une image gardée seulement par un repli (opérateur inconnu, nom sans opérateur, nom avant BI) fait refuser le caviardage', async ({ page }) => {
  for (const n of ['inconnu', 'sansOperateur', 'avantBI']) {
    const r = await exporter(page, n);
    expect([n, r.orig]).toEqual([n, true]);
    expect([n, r.cav.erreur]).toEqual([n, expect.stringContaining('Caviardage impossible à garantir')]);
  }
});

test("garde-fou : une image nommée seulement comme étiquette ou comme police est orpheline ; affichée par Do, elle ne l'est plus", async ({ page }) => {
  const r = await page.evaluate(async () => {
    await MPDS.chargerScript(MPDS.pdfExport.URL_LIB);
    const { PDFDocument, PDFName, StandardFonts } = PDFLib, d = await PDFDocument.create(), c = d.context, f = await d.embedFont(StandardFonts.Helvetica), p = d.addPage([200, 200]);
    const im = c.register(c.stream('A'.padEnd(64, '.'), { Type: 'XObject', Subtype: 'Image', Width: 8, Height: 8, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }));
    p.node.set(PDFName.of('Resources'), c.obj({ Font: { Im1: f.ref }, XObject: { Im1: im } }));
    const n = contenu => { p.node.set(PDFName.of('Contents'), c.register(c.stream(contenu))); return MPDS.pdfRessources.controler(c, d.getPages()).images; };
    return [n('/Im1 BMC /Im1 <</MCID 0>> BDC BT /Im1 9 Tf 10 10 Td (x) Tj ET EMC EMC'), n('/Im1 BMC q /Im1 Do Q EMC')];
  });
  expect(r).toEqual([1, 0]);
});

test('métadonnées de la page gardée (/PieceInfo, /Thumb) et perles (/B) : absentes du fichier caviardé', async ({ page }) => {
  const r = await page.evaluate(async () => {
    await MPDS.chargerScript(MPDS.pdfExport.URL_LIB);
    const { PDFDocument, PDFName, PDFString } = PDFLib, d = await PDFDocument.create(), ctx = d.context, p1 = d.addPage([200, 200]);
    d.addPage([200, 200]);
    p1.node.set(PDFName.of('PieceInfo'), ctx.obj({ App: { LastModified: PDFString.of('D:2026'), Private: ctx.register(ctx.stream('SECRETIMG')) } }));
    p1.node.set(PDFName.of('Thumb'), ctx.register(ctx.stream('SECRETIMG', { Width: 1, Height: 1, ColorSpace: 'DeviceGray', BitsPerComponent: 8 })));
    const octets = await d.save(), source = { nom: 'a.pdf', octets: octets.slice().buffer, doc: await (await MPDS.pdfjs.ouvrir(octets.slice().buffer)).promise };
    const o = await MPDS.pdfExport.construire([{ source, index: 0, rotation: 0, annots: [] }, { source, index: 1, rotation: 0, annots: [{ type: 'caviar', x: 0, y: 0, w: 9, h: 9 }] }]);
    return [...o];
  });
  const texte = Buffer.from(r).toString('latin1');
  expect(texte).not.toContain('SECRETIMG');
});
