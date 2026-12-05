// Module PDF — ressources des pages gardées à l'export : copier une page copie TOUT ce que ses /Resources
// désignent (héritées du nœud /Pages ou partagées avec la page caviardée : son image partirait avec). Ce module
// ne laisse à chaque « porteur » de ressources (page, formulaire, motif, police Type3, groupe d'un masque doux,
// apparence d'annotation… : tout dictionnaire ou flux qui porte /Resources) qu'une COPIE filtrée de ses /Resources :
// les noms cités dans SON contenu, rangés par catégorie d'après l'opérateur qui les emploie (Do, Tf, gs…), et dans celui des porteurs sans /Resources propres, qui lisent celles de leur
// parent. Les porteurs sont trouvés par un parcours générique des objets retenus, pas par une liste de chemins.
// Un dictionnaire partagé n'est jamais modifié en place. Garder trop est sans danger, retirer trop casserait
// l'affichage : en cas de doute, on garde.
// Schéma typé (SCHEMA) : assainir() retire des pages gardées, avant la copie, tout objet et toute clé hors des types de dessin,
// et toute clé de structure qui mène à ce que seule une page retirée désigne. controler() : garde-fou sur le fichier produit,
// même schéma, indépendant du filtrage : tout objet qu'aucune page n'atteint, toute image ou formulaire qu'aucun opérateur ne désigne.
// Dépend de PDFLib (chargé à la demande). Publie MPDS.pdfRessources.{ jetons, filtrerPage, assainir, controler, Illisible }.
(() => {
  'use strict';
  const BLANC = ' \t\r\n\f\0', DELIM = '()<>[]{}/%';
  const decoderNom = s => s.replace(/#([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
  const NOMS = /\/[^\s\/\[\]()<>{}%]+/g;   // recherche simple : tout /Nom, chaînes et commentaires compris (garde trop)

  const SOUS = ['XObject', 'Font', 'ExtGState', 'Pattern', 'Shading', 'ColorSpace', 'Properties'];
  // Catégorie de ressource que consomme chaque opérateur de ses noms (Do → XObject, Tf → Font…)
  const OPERATEURS = { Do: 'XObject', Tf: 'Font', gs: 'ExtGState', sh: 'Shading', cs: 'ColorSpace', CS: 'ColorSpace', scn: 'Pattern', SCN: 'Pattern' };
  const ETIQUETTES = ['BMC', 'MP', 'ri'];   // leur nom n'est pas une ressource (étiquette de contenu marqué, intention de rendu)

  // Noms (/Nom) cités dans un flux de contenu, PAR CATÉGORIE de ressource selon l'opérateur qui les consomme (un nom de balisage
  // ou de police ne désigne pas l'image homonyme). Sans ceux des commentaires, des chaînes ( ) et < >, des dictionnaires et tableaux
  // en ligne, ni des données d'image en ligne (BI … ID … EI). Un nom devant un opérateur inconnu, dans le dictionnaire d'une image
  // en ligne ou après un EI introuvable compte dans TOUTES les catégories (garder trop est sans danger) : ces replis « par précaution »
  // sont omis en mode `strict` (le garde-fou ne compte alors comme atteint que ce qu'un opérateur désigne vraiment).
  // Dans le dictionnaire d'une image en ligne, seul le nom de /CS ou /ColorSpace est un espace colorimétrique (ColorSpace) ;
  // les autres (clés, filtres abrégés) ne désignent aucune ressource. Noms décodés (#xx), texte en latin1.
  // Renvoie { XObject: Set, Font: Set, … }.
  function jetons(s, strict) {
    const noms = Object.fromEntries(SOUS.map(k => [k, new Set()])), n = s.length;
    const tous = x => { if (!strict) SOUS.forEach(k => noms[k].add(x)); };
    let i = 0, enLigne = false, prof = 0, pile = [];   // pile : opérandes de l'opérateur à venir (nom, ou null)
    const mot = j => { while (j < n && !BLANC.includes(s[j]) && !DELIM.includes(s[j])) j++; return j; };
    const operateur = op => {
      const cat = OPERATEURS[op];
      if (cat) pile.forEach(x => x && noms[cat].add(x));
      else if (op === 'BDC' || op === 'DP') pile.forEach((x, k) => { if (x && k === 1) noms.Properties.add(x); else if (x && k > 1) tous(x); });
      else if (!ETIQUETTES.includes(op)) pile.forEach(x => x && tous(x));
      pile = [];
    };
    while (i < n) {
      const c = s[i];
      if (BLANC.includes(c)) i++;
      else if (c === '%') { while (i < n && s[i] !== '\n' && s[i] !== '\r') i++; }
      else if (c === '(') {   // chaîne littérale : parenthèses imbriquées, échappements
        for (let p = 1, d; p && ++i < n;) { d = s[i]; if (d === '\\') i++; else if (d === '(') p++; else if (d === ')') p--; }
        i++;
        if (!prof) pile.push(null);
      } else if (c === '<') {   // « << » : début de dictionnaire ; sinon chaîne hexadécimale
        if (s[i + 1] === '<') { i += 2; if (!prof++) pile.push(null); } else { i = s.indexOf('>', i); i = i < 0 ? n : i + 1; if (!prof) pile.push(null); }
      } else if (c === '/') {
        const j = mot(i + 1), x = decoderNom(s.slice(i + 1, j));
        i = j;
        if (!prof) pile.push(x); else if (enLigne) noms.ColorSpace.add(x);   // nom dans un tableau d'image en ligne : base d'un espace colorimétrique
      } else if (c === '[') { i++; if (!prof++) pile.push(null); }
      else if (c === '>' && s[i + 1] === '>') { i += 2; if (prof) prof--; }
      else if (DELIM.includes(c)) { i++; if (c === ']' && prof) prof--; }
      else {
        const j = mot(i), m = s.slice(i, j);
        i = j;
        if (prof) continue;
        if (enLigne && m !== 'ID') { pile.push(null); continue; }   // valeur du dictionnaire d'image en ligne
        if (m === 'BI') { operateur(m); enLigne = true; }
        else if (m === 'ID' && enLigne) {   // données jusqu'à « EI » : après un blanc, ou collé à la fin d'un codage ASCII (« > » ou « ~> »)
          enLigne = false;
          for (let k = 0; k + 1 < pile.length; k += 2) if ((pile[k] === 'CS' || pile[k] === 'ColorSpace') && pile[k + 1]) noms.ColorSpace.add(pile[k + 1]);
          pile = [];
          const re = /(?:[ \t\r\n\f\0]|>)EI(?![^ \t\r\n\f\0])/g;
          re.lastIndex = i;
          const f = re.exec(s);
          if (f) i = f.index + f[0].length;
          else { for (const x of s.slice(i).match(NOMS) || []) tous(decoderNom(x.slice(1))); i = n; }   // fin introuvable : tout le reste compte
        } else if (/^[-+.\d]/.test(m) || ['true', 'false', 'null'].includes(m)) pile.push(null);   // opérande qui n'est pas un nom
        else operateur(m);
      }
    }
    pile.forEach(x => x && tous(x));   // noms sans opérateur (flux tronqué) : gardés
    return noms;
  }

  // Contenu d'un flux non lisible (filtre inconnu, Flate cassé) : les noms utilisés sont inconnus.
  // quoi / fem : ce qui est illisible, si ce n'est pas le contenu de la page (pour le message)
  class Illisible extends Error {}
  // s : un flux, ou la liste des flux d'un même contenu (page à plusieurs flux : la norme coupe entre deux jetons, donc on les lit à la suite)
  function nomsDuFlux(s, strict) {
    const texte = f => {
      try { return new TextDecoder('latin1').decode(f.getUnencodedContents ? f.getUnencodedContents() : PDFLib.decodePDFRawStream(f).decode()); }
      catch (err) { throw new Illisible('flux illisible (' + (err.message || err) + ')'); }
    };
    return jetons((Array.isArray(s) ? s : [s]).map(texte).join(''), strict);   // collés sans séparateur, comme PDF.js les lit
  }

  // Clés qui ne dessinent rien : le parcours générique du filtrage n'y descend pas
  const SANS_DESSIN = ['/PieceInfo', '/Metadata', '/Thumb', '/OC'];
  const nom = k => decoderNom(String(k).slice(1));

  // ---- Schéma typé des objets d'une page gardée (ISO 32000, ce que le rendu exige) ----
  // Type : [genre, clés]. genre : 's' flux, 'd' dictionnaire, '*' l'un ou l'autre. Clé : 'v' valeur simple (nombres, noms, chaînes,
  // tableaux de ces valeurs ; aucune référence vers un dictionnaire ou un flux), 'd' dictionnaire de valeurs simples, '-' laissée telle
  // quelle, 'dst' destination, 'Pg' page gardée, 'AnnotP' annotation d'une page gardée, ou un type : 'T' objet, 'T[]' objet ou
  // tableau d'objets, 'T{}' dictionnaire d'objets, 'T|{}' objet ou dictionnaire d'états ; 'T:v' ajoute le vérificateur v (VERIF) du contenu
  // d'un flux. Toute autre clé est retirée.
  const F = s => Object.fromEntries(s.split(' ').map(k => [k, 'v']));
  const STM = F('Type Subtype Length Length1 Length2 Length3 Filter');
  const SCHEMA = {
    Page: ['d', { ...F('Type MediaBox CropBox BleedBox TrimBox ArtBox Rotate UserUnit Tabs'), Parent: '-', Resources: 'Res', Contents: 'Stm[]', Group: 'Group', Annots: 'Annot[]' }],
    Stm: ['s', { ...STM, DecodeParms: 'DP[]' }],
    Res: ['d', { ProcSet: 'v', Font: 'Font{}', XObject: 'XObj{}', ExtGState: 'GS{}', Pattern: 'Pat{}', Shading: 'Sh{}', ColorSpace: 'CS{}', Properties: 'Prop{}' }],
    Image: ['s', { ...F('Type Subtype Width Height BitsPerComponent Filter Length Decode Interpolate ImageMask SMaskInData Intent Matte'), DecodeParms: 'DP[]', ColorSpace: 'CS', Mask: 'Image[]', SMask: 'Image', OC: 'OC' }],
    Form: ['s', { ...F('Type Subtype FormType BBox Matrix Filter Length'), DecodeParms: 'DP[]', Resources: 'Res', Group: 'Group', OC: 'OC' }],
    Group: ['d', { ...F('Type S I K'), CS: 'CS' }],
    // polices : un type par sous-type (une clé n'a de sens que dans le sien)
    Font1: ['d', { ...F('Type Subtype BaseFont FirstChar LastChar Widths Name'), FontDescriptor: 'FD', Encoding: 'Enc:cmap', ToUnicode: 'CMap:cmap' }],
    Font0: ['d', { ...F('Type Subtype BaseFont'), Encoding: 'Enc:cmap', ToUnicode: 'CMap:cmap', DescendantFonts: 'Font[]' }],
    FontC: ['d', { ...F('Type Subtype BaseFont DW W DW2 W2'), CIDSystemInfo: 'CIDInfo', FontDescriptor: 'FD', CIDToGIDMap: 'Stm' }],
    Font3: ['d', { ...F('Type Subtype FirstChar LastChar Widths FontBBox FontMatrix Name'), FontDescriptor: 'FD', Encoding: 'Enc:cmap', ToUnicode: 'CMap:cmap', CharProcs: 'Stm{}', Resources: 'Res' }],
    FD: ['d', { ...F('Type FontName FontFamily FontStretch FontWeight Flags FontBBox ItalicAngle Ascent Descent Leading CapHeight XHeight StemV StemH AvgWidth MaxWidth MissingWidth CharSet Lang'),
      FontFile: 'Stm:ff1', FontFile2: 'Stm:ff2', FontFile3: 'Stm:ff3', CIDSet: 'Stm' }],
    CIDInfo: ['d', F('Registry Ordering Supplement')],
    DP: ['d', { ...F('Type Name K EndOfLine EncodedByteAlign Columns Rows EndOfBlock BlackIs1 DamagedRowsBeforeError Predictor Colors BitsPerComponent EarlyChange ColorTransform'), JBIG2Globals: 'Stm' }],
    Enc: ['*', { ...F('Type BaseEncoding Differences CMapName WMode Filter Length'), CIDSystemInfo: 'CIDInfo', DecodeParms: 'DP[]', UseCMap: 'CMap:cmap' }],
    CMap: ['s', { ...F('Type CMapName WMode Filter Length'), CIDSystemInfo: 'CIDInfo', DecodeParms: 'DP[]', UseCMap: 'CMap:cmap' }],
    GS: ['d', { ...F('Type LW LC LJ ML D RI OP op OPM SA BM CA ca AIS TK SM FL'), Font: 'Font[]', BG: 'Fn[]', BG2: 'Fn[]', UCR: 'Fn[]', UCR2: 'Fn[]', TR: 'Fn[]', TR2: 'Fn[]', HT: 'd', SMask: 'SMask' }],
    SMask: ['d', { ...F('Type S BC'), G: 'Form', TR: 'Fn[]' }],
    Tiling: ['s', { ...F('Type PatternType PaintType TilingType BBox XStep YStep Matrix Filter Length'), DecodeParms: 'DP[]', Resources: 'Res' }],
    ShPat: ['d', { ...F('Type PatternType Matrix'), Shading: 'Sh', ExtGState: 'GS' }],
    Sh: ['*', { ...F('Type ShadingType Background BBox AntiAlias Coords Domain Extend VerticesPerRow BitsPerCoordinate BitsPerComponent BitsPerFlag Decode Matrix Filter Length'),
      DecodeParms: 'DP[]', ColorSpace: 'CS', Function: 'Fn[]' }],
    Fn: ['*', { ...F('FunctionType Domain Range Size BitsPerSample Order Encode Decode C0 C1 N Bounds Filter Length'), DecodeParms: 'DP[]', Functions: 'Fn[]' }],
    ICC: ['s', { ...F('N Range Filter Length'), Alternate: 'CS', DecodeParms: 'DP[]' }],
    DNA: ['d', { Subtype: 'v', Colorants: 'CS{}', Process: 'd', MixingHints: 'd' }],
    OC: ['d', { ...F('Type Name Intent P'), OCGs: 'OC[]', Usage: 'Usage', VE: 've' }],   // VE : expression de visibilité d'un OCMD (sans elle, le contenu deviendrait visible)
    // règles d'affichage d'un calque (impression, écran, export, zoom) : valeurs directes seulement ; ni CreatorInfo, ni Language, ni User, ni PageElement
    Usage: ['d', { Print: 'UsageP', View: 'UsageV', Export: 'UsageE', Zoom: 'UsageZ' }],
    UsageP: ['d', F('Subtype PrintState')], UsageV: ['d', F('ViewState')], UsageE: ['d', F('ExportState')], UsageZ: ['d', F('min max')],
    Libre: ['d', {}],   // propriétés d'un contenu marqué (cible de BDC) : valeurs directes seulement
    Annot: ['d', { ...F('Type Subtype Rect Contents NM M F AS Border C QuadPoints InkList Vertices L IC LE CA Q DA DS RC RD T Subj CreationDate FT Ff V DV Opt TU TM MaxLen Name Open State StateModel RT IT H Rotate'),
      BS: 'd', BE: 'd', AP: 'AP', MK: 'MK', OC: 'OC', A: 'Act', PA: 'Act', Dest: 'dst', Popup: 'AnnotP', IRT: 'AnnotP', Parent: 'AnnotP', P: 'Pg' }],
    AP: ['d', { N: 'Form|{}', R: 'Form|{}', D: 'Form|{}' }],
    MK: ['d', { ...F('R BC BG CA RC AC TP'), IF: 'd' }],
    Act: ['d', { ...F('Type S URI IsMap'), D: 'dst' }],
  };
  // Contenu décodé attendu d'un flux selon son emplacement (b : octets décodés, calculés à la demande) ; un échec retire la clé.
  // Par type : TV. shortcut : le format est reconnu, pas son contenu entier (un producteur hostile peut y cacher des octets).
  const ascii = (b, n = 8192) => (b ? new TextDecoder('latin1').decode(b.subarray(0, n)) : '');   // début du flux seulement
  const VERIF = {
    cmap: (x, b) => ascii(b()).includes('begincmap'),
    ff1: (x, b) => { const o = b(); return !!o && ((o[0] === 0x25 && o[1] === 0x21) || (o[0] === 0x80 && o[1] === 1)); },
    ff2: (x, b) => { const o = b(); return !!o && ['\0\x01\0\0', 'true', 'OTTO'].includes(ascii(o, 4)); },
    ff3: x => ['/Type1C', '/CIDFontType0C', '/OpenType'].includes(String(x.dict.get(PDFLib.PDFName.of('Subtype')))),
    icc: (x, b) => { const o = b(); return !!o && ascii(o.subarray(36), 4) === 'acsp'; },
    fn: (x, b) => { const t = String(x.dict.get(PDFLib.PDFName.of('FunctionType'))); return t === '0' || (t === '4' && ascii(b()).trimStart().startsWith('{')); },
  };
  const TV = { ICC: 'icc', Fn: 'fn' };
  const octets = x => { try { return x.getUnencodedContents ? x.getUnencodedContents() : PDFLib.decodePDFRawStream(x).decode(); } catch { return null; } };
  // Espaces de couleur en tableau : type de chaque position ('-' : valeur simple)
  const CSPOS = { ICCBased: ['-', 'ICC'], Indexed: ['-', 'CS', '-', 'Stm'], Separation: ['-', '-', 'CS', 'Fn'], DeviceN: ['-', '-', 'CS', 'Fn', 'DNA'], Pattern: ['-', 'CS'], CalGray: ['-', 'd'], CalRGB: ['-', 'd'], Lab: ['-', 'd'] };
  const CAT = { XObject: 'XObj', Pattern: 'Pat', Font: 'Font', ExtGState: 'GS', Shading: 'Sh', ColorSpace: 'CS', Properties: 'Prop' };   // catégorie de ressource → type

  // Parcours typé. o : { muter (retire les clés hors schéma, sinon les ignore), sansRes (ne suit pas /Resources : filtrées ailleurs),
  // pages (refs des pages gardées), sur (refs des annotations des pages gardées), atteints (Set commun), visite(objet, dict, genre),
  // interdits (objets que seule une page retirée désigne : une clé de structure ne peut pas y mener),
  // ecarts ({ n } : compte les clés hors schéma laissées en place quand on ne retire pas) }.
  // Renvoie { atteindre(valeur, type), vus }.
  function marcheur(ctx, o) {
    const { PDFDict, PDFArray, PDFStream, PDFRef, PDFName } = PDFLib, vus = new Map();
    const noter = (x, t) => { vus.set(x, t); if (o.atteints) o.atteints.add(x); };
    const resoudre = v => (v instanceof PDFRef ? ctx.lookup(v) : v);
    const conteneur = x => x instanceof PDFDict || x instanceof PDFArray || x instanceof PDFStream;
    const feuille = (v, p = 0) => {
      if (p > 8) return false;
      if (v instanceof PDFRef) { const x = ctx.lookup(v); if (x instanceof PDFDict || x instanceof PDFStream || (x && o.interdits && o.interdits.has(x))) return false; if (x) noter(x, 'v'); return feuille(x, p + 1); }
      if (v instanceof PDFArray) return v.asArray().every(x => feuille(x, p + 1));
      if (v instanceof PDFDict) return v.values().every(x => feuille(x, p + 1));
      return !(v instanceof PDFStream);
    };
    const feuilleDict = v => {
      const x = resoudre(v);
      if (x && o.interdits && o.interdits.has(x)) return false;
      if (v instanceof PDFRef && x) noter(x, 'v');
      return x instanceof PDFDict ? x.values().every(y => feuille(y, 1)) : x instanceof PDFArray ? x.asArray().every(feuilleDict) : feuille(v);
    };
    const dst = v => { const x = resoudre(v); if (x && o.interdits && o.interdits.has(x)) return false; if (v instanceof PDFRef && x) noter(x, 'v'); return x instanceof PDFArray ? x.asArray().every(e => o.pages.has(e) || feuille(e)) : feuille(v); };
    // type concret d'un objet attendu comme `t` (XObject : image ou formulaire ; motif : pavage ou dégradé ; propriétés : calque ou dictionnaire libre)
    const genre = (t, x) => {
      const d = x instanceof PDFStream ? x.dict : x instanceof PDFDict ? x : null, g = k => d && String(d.get(PDFName.of(k)));
      if (!d || (t !== 'Page' && ['/Page', '/Pages', '/Catalog'].includes(g('Type')))) return null;
      if (t === 'XObj') return { '/Image': 'Image', '/Form': 'Form' }[g('Subtype')] || null;
      if (t === 'Pat') return { 1: 'Tiling', 2: 'ShPat' }[g('PatternType')] || null;
      if (t === 'Prop') return ['/OCG', '/OCMD'].includes(g('Type')) ? 'OC' : 'Libre';
      if (t === 'Font') return { '/Type0': 'Font0', '/CIDFontType0': 'FontC', '/CIDFontType2': 'FontC', '/Type3': 'Font3' }[g('Subtype')] || 'Font1';
      if (t === 'Form') return x instanceof PDFStream && (g('Subtype') === '/Form' || d.has(PDFName.of('BBox'))) ? 'Form' : null;
      if (t === 'Image') return g('Subtype') === '/Image' ? 'Image' : null;
      if ((t === 'Enc' || t === 'CMap') && x instanceof PDFStream && (d.has(PDFName.of('Subtype')) || d.has(PDFName.of('BBox')))) return null;   // flux : un CMap, pas une image ni un formulaire
      return t;
    };
    const couleur = x => {
      if (!(x instanceof PDFArray)) return !conteneur(x);
      const a = x.asArray(), n = a[0] instanceof PDFName && nom(a[0]), pos = CSPOS[n];
      if (n === 'Indexed' && !tableOk(a)) return false;
      return !!pos && a.every((e, i) => ((pos[i] || '-') === '-' ? feuille(e) : garder(e, pos[i])));
    };
    // table d'un /Indexed en flux : exactement (hival + 1) × composantes octets décodés
    const composantes = b => {
      b = resoudre(b);
      if (b instanceof PDFName) return { DeviceGray: 1, CalGray: 1, DeviceRGB: 3, CalRGB: 3, Lab: 3, DeviceCMYK: 4 }[nom(b)];
      if (!(b instanceof PDFArray) || !(b.get(0) instanceof PDFName)) return undefined;
      const n = nom(b.get(0)), z = resoudre(b.get(1));
      return n === 'ICCBased' && z instanceof PDFStream ? z.dict.lookup(PDFName.of('N')).asNumber() : n === 'Separation' ? 1 : n === 'DeviceN' && z instanceof PDFArray ? z.size() : { CalGray: 1, CalRGB: 3, Lab: 3 }[n];
    };
    const tableOk = a => {
      const t = resoudre(a[3]);
      if (!(t instanceof PDFStream) || !o.muter) return true;
      const c = composantes(a[1]), h = resoudre(a[2]), b = octets(t);
      return !!b && (c === undefined || (h && h.asNumber && b.length === (h.asNumber() + 1) * c));
    };
    const objet = (v, t, tag) => {
      if (!(v instanceof PDFRef || conteneur(v))) return true;
      const x = resoudre(v);
      if (x && o.interdits && o.interdits.has(x)) return false;   // avant les valeurs simples : une chaîne indirecte privée de la page retirée
      if (!conteneur(x)) { if (x) noter(x, 'v'); return true; }   // nombre, chaîne, référence pendante
      if (t === 'CS') {   // un espace refusé le reste : sa 2e référence ne le fait pas accepter
        if (vus.has(x)) return vus.get(x) === 'CS';
        noter(x, 'CS');
        const ok = couleur(x);
        if (!ok) vus.set(x, 'CS refusé');
        return ok;
      }
      const g = genre(t, x);
      if (!g) return false;
      const [k, cles] = SCHEMA[g];
      if (k === 's' ? !(x instanceof PDFStream) : k === 'd' ? !(x instanceof PDFDict) : x instanceof PDFArray) return false;
      if (vus.has(x)) return vus.get(x) === g;
      const vf = VERIF[tag || TV[g]];
      if (vf && o.muter && x instanceof PDFStream && !vf(x, () => octets(x))) return false;
      noter(x, g);
      const d = x instanceof PDFStream ? x.dict : x;
      if (o.visite) o.visite(x, d, g);
      for (const [c, val] of d.entries()) {
        const n = nom(c);
        if (o.sansRes && n === 'Resources' && cles.Resources) continue;
        if (!(g === 'Libre' ? !(val instanceof PDFRef) && feuille(val) : cles[n] && garder(val, cles[n]))) { if (o.muter) d.delete(c); else if (o.ecarts) o.ecarts.n++; }
      }
      return true;
    };
    // expression de visibilité : [/And|/Or|/Not opérande…], opérande : calque (OCG) ou expression imbriquée
    const ve = (v, p = 0) => {
      const x = resoudre(v);
      if (p > 8 || !(x instanceof PDFArray) || x.size() < 2 || (o.interdits && o.interdits.has(x))) return false;
      if (v instanceof PDFRef) noter(x, 'coll');
      const [op, ...args] = x.asArray();
      if (!(op instanceof PDFName) || !['And', 'Or', 'Not'].includes(nom(op)) || (nom(op) === 'Not' && args.length !== 1)) return false;
      return args.every(e => {
        const y = resoudre(e);
        if (y instanceof PDFArray) return ve(e, p + 1);
        return e instanceof PDFRef && y instanceof PDFDict && String(y.get(PDFName.of('Type'))) === '/OCG' && objet(e, 'OC');
      });
    };
    const garder = (v, s) => {
      if (s === '-') return true;
      if (s === 've') return ve(v);
      if (s === 'v') return feuille(v);
      if (s === 'd') return feuilleDict(v);
      if (s === 'dst') return dst(v);
      if (s === 'Pg') return v instanceof PDFRef && o.pages.has(v);
      if (s === 'AnnotP') return v instanceof PDFRef && o.sur.has(v);
      const [, t, tag, mode] = /^(\w+)(?::(\w+))?(\[\]|\{\}|\|\{\})?$/.exec(s), x = resoudre(v);
      if (!mode || !conteneur(x)) return objet(v, t, tag);
      if (x instanceof PDFStream) return mode !== '{}' && objet(v, t, tag);
      if (x instanceof PDFArray) {
        if (mode !== '[]') return false;
        noter(x, 'coll');
        for (let i = x.size() - 1; i >= 0; i--) if (!objet(x.get(i), t, tag) && o.muter) x.remove(i);
        return true;
      }
      if (mode === '[]') return objet(v, t, tag);
      noter(x, 'coll');
      for (const [c, val] of x.entries()) {
        if (!(conteneur(resoudre(val)) && objet(val, t, tag)) && o.muter) x.delete(c);   // une valeur simple n'est pas un objet
      }
      return true;
    };
    return { atteindre: (v, t) => objet(v, t), vus };
  }

  // Refs des annotations posées sur les pages données
  function annotsDe(ctx, refs) {
    const { PDFArray, PDFName } = PDFLib, sur = new Set();
    for (const r of refs) { const a = ctx.lookup(r).lookup(PDFName.of('Annots')); if (a instanceof PDFArray) a.asArray().forEach(x => sur.add(x)); }
    return sur;
  }

  // Pages non gardées du document lu
  function pagesRetirees(ctx, gardees) {
    const { PDFDict, PDFName } = PDFLib;
    return ctx.enumerateIndirectObjects().filter(([ref, pg]) => pg instanceof PDFDict && String(pg.get(PDFName.of('Type'))) === '/Page' && !gardees.has(ref));
  }

  // Racines propres aux pages retirées : leurs contenus, annotations (avec apparences) et toutes leurs ressources déclarées
  function racinesRetirees(ctx, retirees) {
    const { PDFDict, PDFArray, PDFStream, PDFName } = PDFLib, r = new Set(), ajouter = v => { const x = v instanceof PDFLib.PDFRef ? ctx.lookup(v) : v; if (x instanceof PDFDict || x instanceof PDFArray || x instanceof PDFStream) r.add(x); return x; };
    for (const [, pg] of retirees) {
      const c = ajouter(pg.get(PDFName.of('Contents')));
      if (c instanceof PDFArray) c.asArray().forEach(ajouter);
      const res = pg.Resources && pg.Resources();
      if (res) for (const sd of res.values().map(ajouter)) if (sd instanceof PDFDict) sd.values().forEach(ajouter);
      const an = ajouter(pg.get(PDFName.of('Annots')));
      if (an instanceof PDFArray) for (const a of an.asArray()) {
        const d = ajouter(a), ap = d instanceof PDFDict && ajouter(d.get(PDFName.of('AP')));
        if (ap instanceof PDFDict) for (const e of ap.values().map(ajouter)) if (e instanceof PDFDict) e.values().forEach(ajouter);
      }
    }
    return r;
  }

  // Fermeture complète des pages retirées : tout ce qu'elles atteignent par n'importe quelle clé, privée comprise ; ni pages ni arbre ni catalogue
  function fermeture(ctx, retirees) {
    const { PDFDict, PDFArray, PDFStream, PDFRef, PDFName } = PDFLib, r = new Set(), pile = retirees.flatMap(([, pg]) => pg.values());
    while (pile.length) {
      let x = pile.pop();
      if (x instanceof PDFRef) x = ctx.lookup(x);
      if (!x || r.has(x)) continue;
      const d = x instanceof PDFStream ? x.dict : x instanceof PDFDict ? x : null;
      if (d && ['/Page', '/Pages', '/Catalog'].includes(String(d.get(PDFName.of('Type'))))) continue;
      r.add(x);
      if (x instanceof PDFArray) pile.push(...x.asArray()); else if (d) pile.push(...d.values());
    }
    return r;
  }

  // Ce que les pages gardées désignent : leurs contenus, annotations et apparences, toutes les entrées de leurs ressources, et celles des
  // porteurs qu'elles désignent (formulaires, motifs, polices Type3, groupes de masque doux) ; jamais par une clé hors des ressources
  function designes(ctx, refs, R) {
    const { PDFDict, PDFArray, PDFStream, PDFRef, PDFName } = PDFLib, d0 = new Set(), faits = new Set(), N = k => PDFName.of(k);
    // une image désignée que la page retirée utilise aussi : son /SMask et son /Mask sont partagés avec elle, donc légitimes
    const add = v => {
      const x = v instanceof PDFRef ? ctx.lookup(v) : v;
      if (x) d0.add(x);
      if (x instanceof PDFStream && R.has(x) && String(x.dict.get(N('Subtype'))) === '/Image') for (const k of ['SMask', 'Mask']) { const m = x.dict.lookup(N(k)); if (m instanceof PDFStream) d0.add(m); }
      return x;
    };
    const porteur = x => {
      const d = x instanceof PDFStream ? x.dict : x instanceof PDFDict ? x : null;
      if (!d || faits.has(d)) return;
      faits.add(d);
      res(d.lookup(N('Resources')));
      const sm = d.lookup(N('SMask')); if (sm instanceof PDFDict) porteur(add(sm.get(N('G'))));
      const gs = d.lookup(N('ExtGState')); if (gs instanceof PDFDict) porteur(gs);
      const f = d.lookup(N('Font')); if (f instanceof PDFArray) f.asArray().forEach(e => porteur(add(e)));
    };
    const res = r => { if (r instanceof PDFDict) for (const cat of SOUS) { const sd = r.lookup(N(cat)); if (sd instanceof PDFDict) sd.values().forEach(e => porteur(add(e))); } };
    for (const ref of refs) {
      const pg = ctx.lookup(ref), c = add(pg.get(N('Contents')));
      if (c instanceof PDFArray) c.asArray().forEach(add);
      res(pg.Resources());
      const an = add(pg.get(N('Annots')));
      if (an instanceof PDFArray) for (const a of an.asArray()) {
        const d = add(a), ap = d instanceof PDFDict && add(d.get(N('AP'))), lire = v => (v instanceof PDFRef ? ctx.lookup(v) : v);
        // seule l'apparence affichée (/N, ou /N[/AS]) est notée : les autres états pourraient être détournés ; les ressources de tous, si
        const n = ap instanceof PDFDict && lire(ap.get(N('N'))), as = d instanceof PDFDict && d.get(N('AS'));
        if (n instanceof PDFStream) add(n); else if (n instanceof PDFDict && as instanceof PDFName) add(n.get(as));
        if (ap instanceof PDFDict) for (const e of ap.values().map(lire)) { if (e instanceof PDFDict) e.values().forEach(z => porteur(lire(z))); else porteur(e); }
      }
    }
    return d0;
  }

  // Étape 1 : sur le document lu, avant la copie, retire de chaque page gardée tout objet et toute clé hors schéma, tout contenu d'un flux
  // qui n'est pas du format de son emplacement, et toute clé qui mène à ce que seule une page retirée désigne. Interdits : racines propres
  // aux pages retirées ; objets de leur fermeture que le schéma n'y atteint pas (sous-arbre privé : /PieceInfo, clés privées…) ; images
  // et formulaires de cette fermeture qu'aucune page gardée ne désigne. Renvoie les calques (OCG) que les pages gardées utilisent.
  function assainir(ctx, refs) {
    const { PDFName } = PDFLib, RES = PDFName.of('Resources'), pages = new Set(refs), retirees = pagesRetirees(ctx, pages);
    for (const r of refs) { const pg = ctx.lookup(r), res = pg.Resources(); if (res && !pg.has(RES)) pg.set(RES, res); }
    const R = fermeture(ctx, retirees), d0 = designes(ctx, refs, R), S = new Set();
    const lu = marcheur(ctx, { muter: false, pages, sur: annotsDe(ctx, retirees.map(([r]) => r)), atteints: S });   // ce que le schéma atteint depuis les pages retirées
    for (const [r] of retirees) lu.atteindre(r, 'Page');
    const imageOuForme = x => x instanceof PDFLib.PDFStream && ['/Image', '/Form'].includes(String(x.dict.get(PDFName.of('Subtype'))));
    // un calque (OCG, OCMD) n'est pas un contenu de page : objet du document, partagé, que le schéma réduit à un nom et à des règles
    // d'affichage. L'interdire retirerait la condition d'un contenu gardé, qui deviendrait visible.
    const calque = x => x instanceof PDFLib.PDFDict && ['/OCG', '/OCMD'].includes(String(x.get(PDFName.of('Type'))));
    const interdits = new Set([...racinesRetirees(ctx, retirees), ...[...R].filter(x => !S.has(x) || imageOuForme(x))].filter(x => !d0.has(x) && !calque(x)));
    const m = marcheur(ctx, { muter: true, pages, sur: annotsDe(ctx, refs), interdits });
    for (const r of refs) m.atteindre(r, 'Page');
    return new Set([...m.vus].filter(([, t]) => t === 'OC').map(([x]) => x));
  }

  // Porteur de /Resources : { dict (qui porte /Resources), flux (son contenu), tout (pas de contenu propre : tout reste) } ou null.
  // Une police Type3 lit ses CharProcs, même sans /Resources propres (elle lit alors celles du parent).
  function porteur(o, d) {
    const { PDFDict, PDFStream, PDFName } = PDFLib, st = k => String(d.get(PDFName.of(k)));
    if (o instanceof PDFStream && (st('Subtype') === '/Form' || st('PatternType') === '1')) return { dict: d, flux: [o] };   // formulaire, motif de pavage
    if (st('Subtype') === '/Type3') {
      const cp = d.lookup(PDFName.of('CharProcs'));
      return { dict: d, flux: cp instanceof PDFDict ? cp.values().map(v => d.context.lookup(v)).filter(v => v instanceof PDFStream) : [] };
    }
    return d.has(PDFName.of('Resources')) ? { dict: d, flux: [], tout: true } : null;   // ex. motif de dégradé : ses ressources restent, on y descend
  }

  // Image et formulaire atteints (garde-fou)
  function marquer(cx, o, d) {
    const sub = o instanceof PDFLib.PDFStream && String(d.get(PDFLib.PDFName.of('Subtype')));
    if (sub === '/Image') cx.images.add(o);
    if (sub === '/Form') cx.formes.add(o);
  }

  // Cœur : ressources `res` lues par `flux` (`tout` : toutes retenues). Renvoie le dictionnaire filtré (copie) ; si cx.modif,
  // les porteurs à /Resources propres reçoivent à leur tour leur copie filtrée. Objets retenus notés dans cx.images et cx.formes.
  // Mode strict (cx.strict) : les objets retenus sont parcourus selon le schéma typé (marcheur), et notés dans cx.atteints.
  // cx.souple : un contenu illisible garde alors toutes les ressources de son porteur au lieu de lever Illisible.
  function copieFiltree(cx, res, flux, tout) {
    const { PDFDict, PDFArray, PDFName, PDFStream, PDFRef } = PDFLib, ctx = cx.ctx, RES = PDFName.of('Resources'), TYPE = PDFName.of('Type'), SUBTYPE = PDFName.of('Subtype');
    const utiles = Object.fromEntries(SOUS.map(k => [k, new Set()])), vus = new Set(), racines = new Set(), propres = [];
    const lire = s => {   // noms utiles PAR catégorie
      try { const t = nomsDuFlux(s, cx.strict); SOUS.forEach(k => t[k].forEach(n => utiles[k].add(n))); }
      catch (err) { if (cx.souple && err instanceof Illisible) tout = true; else throw err; }
    };
    flux.forEach(lire);
    // contrôle : le dictionnaire de ressources et ses catégories, indirects quand un contenu illisible les a gardés entiers, sont atteints
    // (leurs entrées restent contrôlées une à une) ; une clé hors schéma compte comme écart
    if (cx.atteints && res instanceof PDFDict) {
      cx.atteints.add(res);
      for (const [k, v] of res.entries()) {
        const sd = v instanceof PDFRef ? ctx.lookup(v) : v;
        if (!SOUS.includes(nom(k)) && nom(k) !== 'ProcSet') cx.ecarts.n++;
        else if (sd instanceof PDFDict || sd instanceof PDFArray) cx.atteints.add(sd);
      }
    }
    // Parcours générique depuis une entrée retenue : tout dictionnaire, flux ou tableau atteint ; pages, arbre et catalogue exclus
    const traiter = (o, d) => {   // porteur de /Resources ? (vrai s'il a les siennes : on ne descend pas dans ses /Resources)
      const p = porteur(o, d), propre = p && d.has(RES);
      if (propre) propres.push(p); else if (p) p.flux.forEach(lire);   // sans /Resources : lit celles du parent, ses noms comptent ici
      return propre;
    };
    const W = cx.strict && marcheur(ctx, { muter: false, sansRes: true, pages: cx.pages, sur: cx.sur, atteints: cx.atteints, ecarts: cx.ecarts, visite: (o, d) => { marquer(cx, o, d); traiter(o, d); } });
    // Parcours générique du filtrage (en garder trop est sans danger) ; en mode strict, parcours typé
    const explorer = (racine, type) => {
      if (W) { W.atteindre(racine, type); return; }
      for (const pile = [racine]; pile.length;) {
        let o = pile.pop();
        if (o instanceof PDFRef) o = ctx.lookup(o);
        if (!o || vus.has(o)) continue;
        vus.add(o);
        if (o instanceof PDFArray) { pile.push(...o.asArray()); continue; }
        const d = o instanceof PDFStream ? o.dict : o instanceof PDFDict ? o : null;
        if (!d || ['/Page', '/Pages', '/Catalog'].includes(String(d.get(TYPE)))) continue;
        const propre = traiter(o, d);
        for (const [k, v] of d.entries()) if (!(propre && k === RES) && !SANS_DESSIN.includes(String(k))) pile.push(v);
      }
    };
    for (let change = !!res; change;) {
      change = false;
      for (const k of Object.keys(CAT)) {
        const sd = res.lookup(PDFName.of(k));
        if (sd instanceof PDFDict) for (const [n, v] of sd.entries()) {
          if (racines.has(v) || !(tout || utiles[k].has(nom(n)))) continue;
          racines.add(v); explorer(v, CAT[k]); change = true;
        }
      }
    }
    let neuf = res;
    if (!tout) {
      neuf = PDFDict.withContext(ctx);
      for (const [k, v] of res ? res.entries() : []) {
        const cat = nom(k), s = SOUS.includes(cat) ? ctx.lookup(v) : null;
        if (!(s instanceof PDFDict)) { neuf.set(k, v); continue; }
        const d = PDFDict.withContext(ctx);
        for (const [n, x] of s.entries()) if (utiles[cat].has(nom(n))) d.set(n, x);
        neuf.set(k, d);
      }
    }
    propres.forEach(p => porteurPropre(cx, p));
    return neuf;
  }

  function porteurPropre(cx, p) {
    const RES = PDFLib.PDFName.of('Resources');
    if (cx.faits.has(p.dict)) return;
    cx.faits.add(p.dict);
    const own = p.dict.lookup(RES);
    if (!(own instanceof PDFLib.PDFDict)) return;
    const neuf = copieFiltree(cx, own, p.flux, p.tout);
    if (cx.modif && !p.tout) p.dict.set(RES, neuf);
  }

  // Flux d'apparence (/AP : N, R, D et leurs sous-états) des annotations d'une page
  function apparences(ctx, page) {
    const { PDFDict, PDFArray, PDFStream, PDFName } = PDFLib, r = [];
    const a = page.lookup(PDFName.of('Annots'));
    if (!(a instanceof PDFArray)) return r;
    for (const x of a.asArray()) {
      const d = ctx.lookup(x), ap = d instanceof PDFDict && d.lookup(PDFName.of('AP'));
      if (!(ap instanceof PDFDict)) continue;
      for (const [, v] of ap.entries()) {
        const e = ctx.lookup(v);
        for (const s of e instanceof PDFDict ? e.values().map(w => ctx.lookup(w)) : [e]) if (s instanceof PDFStream) r.push(s);
      }
    }
    return r;
  }

  function parcourirPage(cx, page) {
    const { PDFArray, PDFStream, PDFName } = PDFLib, c = cx.ctx.lookup(page.get(PDFName.of('Contents')));
    const flux = (c instanceof PDFArray ? c.asArray().map(x => cx.ctx.lookup(x)) : [c]).filter(s => s instanceof PDFStream);
    // mode strict : contenu, groupe, annotations et apparences de la page selon le schéma (ses /Resources sont lues ci-dessous)
    if (cx.strict) marcheur(cx.ctx, { muter: false, sansRes: true, pages: cx.pages, sur: cx.sur, atteints: cx.atteints, ecarts: cx.ecarts, visite: (o, d) => marquer(cx, o, d) }).atteindre(page, 'Page');
    const res = page.Resources(), neuf = copieFiltree(cx, res, flux.length ? [flux] : []);   // les flux de la page : un seul contenu
    if (cx.modif && res) page.set(PDFName.of('Resources'), neuf);
    for (const s of apparences(cx.ctx, page)) {
      try { porteurPropre(cx, { dict: s.dict, flux: [s] }); }
      catch (err) { if (err instanceof Illisible) { err.quoi = 'l\'apparence d\'une annotation'; err.fem = true; } throw err; }
    }
  }

  // Page gardée de la copie lue : ses ressources (et celles de tout porteur retenu) sont remplacées par des copies filtrées.
  // Lève Illisible si un contenu ne peut pas être décodé ; les ressources restent alors entières.
  const filtrerPage = (ctx, page, faits) => parcourirPage({ ctx, faits, modif: true }, page);

  // Étape 2, garde-fou de dernier recours sur le fichier produit : le même schéma, et chaque objet du fichier (flux, dictionnaire,
  // tableau, chaîne) doit être atteint depuis une page ; les images et formulaires, par ce qu'un opérateur de contenu désigne (mode strict).
  // Un contenu illisible garde les ressources de son porteur, sans désactiver le contrôle des autres pages.
  // Renvoie { images, formes, autres } : nombres d'orphelins (0, 0 et 0 : conforme). `pages` : pages du fichier produit.
  function controler(ctx, pages) {
    const { PDFStream, PDFDict, PDFArray, PDFString, PDFHexString, PDFName } = PDFLib, refs = pages.map(p => p.ref);
    const cx = { ctx, faits: new Set(), modif: false, strict: true, images: new Set(), formes: new Set(), atteints: new Set(), ecarts: { n: 0 }, pages: new Set(refs), sur: annotsDe(ctx, refs) };
    for (const p of pages) {
      try { parcourirPage(cx, p.node); }
      catch (err) {
        if (!(err instanceof Illisible)) throw err;
        cx.faits = new Set(); cx.souple = true;
        try { parcourirPage(cx, p.node); } finally { cx.souple = false; }
      }
    }
    const sorte = o => o instanceof PDFStream && String(o.dict.get(PDFName.of('Subtype')));
    const racine = ctx.lookup(ctx.trailerInfo.Root), info = ctx.trailerInfo.Info && ctx.lookup(ctx.trailerInfo.Info);
    const tous = ctx.enumerateIndirectObjects().map(([, o]) => o);
    const propre = o => o === racine || o === info || (o instanceof PDFDict && ['/Catalog', '/Pages'].includes(String(o.get(PDFName.of('Type')))));   // catalogue, arbre des pages, informations
    const donnees = o => o instanceof PDFDict || o instanceof PDFArray || o instanceof PDFStream || o instanceof PDFString || o instanceof PDFHexString;
    return { images: tous.filter(o => sorte(o) === '/Image' && !cx.images.has(o)).length, formes: tous.filter(o => sorte(o) === '/Form' && !cx.formes.has(o)).length,
      autres: tous.filter(o => donnees(o) && !propre(o) && !['/Image', '/Form'].includes(sorte(o)) && !cx.atteints.has(o)).length + cx.ecarts.n };
  }

  MPDS.pdfRessources = { jetons, filtrerPage, assainir, controler, Illisible };
})();
