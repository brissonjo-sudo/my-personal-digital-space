// Module PDF — ressources des pages gardées à l'export : copier une page copie TOUT ce que ses /Resources
// désignent (héritées du nœud /Pages ou partagées avec la page caviardée : son image partirait avec). Ce module
// ne laisse à chaque « porteur » de ressources (page, formulaire, motif, police Type3, groupe d'un masque doux,
// apparence d'annotation… : tout dictionnaire ou flux qui porte /Resources) qu'une COPIE filtrée de ses /Resources :
// les noms cités dans SON contenu, rangés par catégorie d'après l'opérateur qui les emploie (Do, Tf, gs…), et dans celui des porteurs sans /Resources propres, qui lisent celles de leur
// parent. Les porteurs sont trouvés par un parcours générique des objets retenus, pas par une liste de chemins.
// Un dictionnaire partagé n'est jamais modifié en place. Garder trop est sans danger, retirer trop casserait
// l'affichage : en cas de doute, on garde.
// controler() : garde-fou sur le fichier produit, indépendant du filtrage (image ou formulaire qu'aucune page n'atteint).
// Dépend de PDFLib (chargé à la demande). Publie MPDS.pdfRessources.{ jetons, filtrerPage, controler, Illisible }.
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
  // en ligne ou après un EI introuvable compte dans TOUTES les catégories (garder trop est sans danger). Noms décodés (#xx), texte en latin1.
  // Renvoie { XObject: Set, Font: Set, … }.
  function jetons(s) {
    const noms = Object.fromEntries(SOUS.map(k => [k, new Set()])), n = s.length;
    const tous = x => SOUS.forEach(k => noms[k].add(x));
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
        if (!prof && !enLigne) pile.push(null);
      } else if (c === '<') {   // « << » : début de dictionnaire ; sinon chaîne hexadécimale
        if (s[i + 1] === '<') { i += 2; if (!prof++ && !enLigne) pile.push(null); } else { i = s.indexOf('>', i); i = i < 0 ? n : i + 1; if (!prof && !enLigne) pile.push(null); }
      } else if (c === '/') {
        const j = mot(i + 1), x = decoderNom(s.slice(i + 1, j));
        i = j;
        if (enLigne) tous(x); else if (!prof) pile.push(x);
      } else if (c === '[') { i++; if (!prof++ && !enLigne) pile.push(null); }
      else if (c === '>' && s[i + 1] === '>') { i += 2; if (prof) prof--; }
      else if (DELIM.includes(c)) { i++; if (c === ']' && prof) prof--; }
      else {
        const j = mot(i), m = s.slice(i, j);
        i = j;
        if (prof || (enLigne && m !== 'ID')) continue;
        if (m === 'BI') { operateur(m); enLigne = true; }
        else if (m === 'ID' && enLigne) {   // données jusqu'à « EI » : après un blanc, ou collé à la fin d'un codage ASCII (« > » ou « ~> »)
          enLigne = false;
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
  function nomsDuFlux(s) {
    let octets;
    try { octets = s.getUnencodedContents ? s.getUnencodedContents() : PDFLib.decodePDFRawStream(s).decode(); }
    catch (err) { throw new Illisible('flux illisible (' + (err.message || err) + ')'); }
    return jetons(new TextDecoder('latin1').decode(octets));
  }

  // Clés qui ne dessinent rien : le parcours n'y descend pas (un formulaire accroché là ne compte pas comme dessiné ;
  // en caviardage, le garde-fou refuse alors le fichier au lieu de le laisser passer)
  const SANS_DESSIN = ['/PieceInfo', '/Metadata', '/Thumb', '/OC'];
  const nom = k => decoderNom(String(k).slice(1));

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

  // Cœur : ressources `res` lues par `flux` (`tout` : toutes retenues). Renvoie le dictionnaire filtré (copie) ; si cx.modif,
  // les porteurs à /Resources propres reçoivent à leur tour leur copie filtrée. Objets retenus notés dans cx.images et cx.formes.
  function copieFiltree(cx, res, flux, tout) {
    const { PDFDict, PDFArray, PDFName, PDFStream, PDFRef } = PDFLib, ctx = cx.ctx, RES = PDFName.of('Resources'), TYPE = PDFName.of('Type'), SUBTYPE = PDFName.of('Subtype');
    const utiles = Object.fromEntries(SOUS.map(k => [k, new Set()])), vus = new Set(), racines = new Set(), propres = [];
    const lire = s => { const t = nomsDuFlux(s); SOUS.forEach(k => t[k].forEach(n => utiles[k].add(n))); };   // noms utiles PAR catégorie
    flux.forEach(lire);
    // Parcours générique depuis une entrée retenue : tout dictionnaire, flux ou tableau atteint ; pages, arbre et catalogue exclus
    const explorer = racine => {
      for (const pile = [racine]; pile.length;) {
        let o = pile.pop();
        if (o instanceof PDFRef) o = ctx.lookup(o);
        if (!o || vus.has(o)) continue;
        vus.add(o);
        if (o instanceof PDFArray) { pile.push(...o.asArray()); continue; }
        const d = o instanceof PDFStream ? o.dict : o instanceof PDFDict ? o : null;
        if (!d || ['/Page', '/Pages', '/Catalog'].includes(String(d.get(TYPE)))) continue;
        const sub = o instanceof PDFStream && String(d.get(SUBTYPE));
        if (sub === '/Image' && cx.images) cx.images.add(o);
        if (sub === '/Form' && cx.formes) cx.formes.add(o);
        const p = porteur(o, d), propre = p && d.has(RES);
        if (propre) propres.push(p); else if (p) p.flux.forEach(lire);   // sans /Resources : lit celles du parent, ses noms comptent ici
        for (const [k, v] of d.entries()) if (!(propre && k === RES) && !SANS_DESSIN.includes(String(k))) pile.push(v);
      }
    };
    for (let change = !!res; change;) {
      change = false;
      for (const k of ['XObject', 'Pattern', 'Font', 'ExtGState']) {
        const sd = res.lookup(PDFName.of(k));
        if (sd instanceof PDFDict) for (const [n, v] of sd.entries()) {
          if (racines.has(v) || !(tout || utiles[k].has(nom(n)))) continue;
          racines.add(v); explorer(v); change = true;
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
    const res = page.Resources(), neuf = copieFiltree(cx, res, flux);
    if (cx.modif && res) page.set(PDFName.of('Resources'), neuf);
    for (const s of apparences(cx.ctx, page)) {
      if (cx.formes) cx.formes.add(s);
      try { porteurPropre(cx, { dict: s.dict, flux: [s] }); }
      catch (err) { if (err instanceof Illisible) { err.quoi = 'l\'apparence d\'une annotation'; err.fem = true; } throw err; }
    }
  }

  // Page gardée de la copie lue : ses ressources (et celles de tout porteur retenu) sont remplacées par des copies filtrées.
  // Lève Illisible si un contenu ne peut pas être décodé ; les ressources restent alors entières.
  const filtrerPage = (ctx, page, faits) => parcourirPage({ ctx, faits, modif: true }, page);

  // Garde-fou : toute image et tout formulaire (XObject) du fichier produit doit être atteint par le contenu d'une page.
  // Renvoie { images, formes } : nombres d'orphelins (0 et 0 : conforme). `pages` : pages du fichier produit.
  function controler(ctx, pages) {
    const { PDFStream, PDFName } = PDFLib, cx = { ctx, faits: new Set(), modif: false, images: new Set(), formes: new Set() };
    pages.forEach(p => parcourirPage(cx, p.node));
    const sorte = o => o instanceof PDFStream && String(o.dict.get(PDFName.of('Subtype')));
    const tous = ctx.enumerateIndirectObjects().map(([, o]) => o);
    return { images: tous.filter(o => sorte(o) === '/Image' && !cx.images.has(o)).length, formes: tous.filter(o => sorte(o) === '/Form' && !cx.formes.has(o)).length };
  }

  MPDS.pdfRessources = { jetons, filtrerPage, controler, Illisible };
})();
