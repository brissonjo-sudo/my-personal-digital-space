// Module PDF — ressources des pages gardées à l'export : copier une page copie TOUT ce que ses /Resources
// désignent (héritées du nœud /Pages ou partagées avec la page caviardée : son image partirait avec). Ce module
// ne laisse à chaque « porteur » de ressources (page, formulaire, motif de pavage, police Type3, groupe d'un
// masque doux, apparence d'annotation) qu'une COPIE filtrée de ses /Resources : les noms cités dans SON contenu,
// et dans celui des porteurs sans /Resources propres, qui lisent celles de leur parent. Un dictionnaire partagé
// n'est jamais modifié en place. Garder trop est sans danger, retirer trop casserait l'affichage.
// controler() : garde-fou sur le fichier produit, indépendant du filtrage (aucune image qu'aucune page n'atteint).
// Dépend de PDFLib (chargé à la demande). Publie MPDS.pdfRessources.{ jetons, filtrerPage, controler, Illisible }.
(() => {
  'use strict';
  const BLANC = ' \t\r\n\f\0', DELIM = '()<>[]{}/%';
  const decoderNom = s => s.replace(/#([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));

  // Noms (/Nom) cités dans un flux de contenu, sans ceux des commentaires, des chaînes ( ) et < > ni des
  // données d'image en ligne (BI … ID … EI). Noms décodés (#xx). Texte en latin1.
  function jetons(s) {
    const noms = new Set(), n = s.length;
    let i = 0, enLigne = false;
    const mot = j => { while (j < n && !BLANC.includes(s[j]) && !DELIM.includes(s[j])) j++; return j; };
    while (i < n) {
      const c = s[i];
      if (BLANC.includes(c)) i++;
      else if (c === '%') { while (i < n && s[i] !== '\n' && s[i] !== '\r') i++; }
      else if (c === '(') {   // chaîne littérale : parenthèses imbriquées, échappements
        for (let prof = 1, d; prof && ++i < n;) { d = s[i]; if (d === '\\') i++; else if (d === '(') prof++; else if (d === ')') prof--; }
        i++;
      } else if (c === '<') {   // « << » : début de dictionnaire ; sinon chaîne hexadécimale
        if (s[i + 1] === '<') i += 2; else { i = s.indexOf('>', i); i = i < 0 ? n : i + 1; }
      } else if (c === '/') { const j = mot(i + 1); noms.add(decoderNom(s.slice(i + 1, j))); i = j; }
      else if (DELIM.includes(c)) i++;
      else {
        const j = mot(i), m = s.slice(i, j);
        i = j;
        if (m === 'BI') enLigne = true;
        else if (m === 'ID' && enLigne) {   // données binaires jusqu'à « EI » entouré de blancs
          enLigne = false;
          const re = /[ \t\r\n\f\0]EI(?![^ \t\r\n\f\0])/g;
          re.lastIndex = i;
          const f = re.exec(s);
          i = f ? f.index + f[0].length : n;
        }
      }
    }
    return noms;
  }

  // Contenu d'un flux non lisible (filtre inconnu, Flate cassé) : les noms utilisés sont inconnus
  class Illisible extends Error {}
  function nomsDuFlux(s) {
    let octets;
    try { octets = s.getUnencodedContents ? s.getUnencodedContents() : PDFLib.decodePDFRawStream(s).decode(); }
    catch (err) { throw new Illisible('flux illisible (' + (err.message || err) + ')'); }
    return jetons(new TextDecoder('latin1').decode(octets));
  }

  const SOUS = ['XObject', 'Font', 'ExtGState', 'Pattern', 'Shading', 'ColorSpace', 'Properties'];
  const nom = k => decoderNom(String(k).slice(1));

  // Porteur de /Resources désigné par un objet des ressources : { dict (qui porte /Resources), flux (son contenu) } ou null
  function porteur(o) {
    const { PDFDict, PDFStream, PDFName } = PDFLib, d = o instanceof PDFStream ? o.dict : o instanceof PDFDict ? o : null;
    if (!d) return null;
    const st = k => String(d.get(PDFName.of(k)));
    if (o instanceof PDFStream) return st('Subtype') === '/Form' || st('PatternType') === '1' ? { dict: d, flux: [o] } : null;   // formulaire, motif de pavage
    if (st('Subtype') === '/Type3') {
      const cp = d.lookup(PDFName.of('CharProcs'));
      return { dict: d, flux: cp instanceof PDFDict ? cp.values().map(v => d.context.lookup(v)).filter(v => v instanceof PDFStream) : [] };
    }
    const sm = d.lookup(PDFName.of('SMask')), g = sm instanceof PDFDict && sm.lookup(PDFName.of('G'));   // ExtGState : groupe du masque doux
    return g instanceof PDFStream ? { dict: g.dict, flux: [g] } : null;
  }

  // Cœur : ressources `res` lues par `flux`. Renvoie le dictionnaire filtré (copie) ; si cx.modif, les porteurs
  // à /Resources propres reçoivent à leur tour leur copie filtrée. Les images retenues sont notées dans cx.images.
  function copieFiltree(cx, res, flux) {
    const { PDFDict, PDFName, PDFStream } = PDFLib, ctx = cx.ctx, RES = PDFName.of('Resources');
    const utiles = new Set(), lus = new Set(), propres = [];
    const lire = s => nomsDuFlux(s).forEach(n => utiles.add(n));
    flux.forEach(lire);
    for (let change = !!res; change;) {
      change = false;
      for (const k of ['XObject', 'Pattern', 'Font', 'ExtGState']) {
        const sd = res.lookup(PDFName.of(k));
        if (sd instanceof PDFDict) for (const [n, v] of sd.entries()) {
          const o = ctx.lookup(v);
          if (!utiles.has(nom(n))) continue;
          if (cx.images && o instanceof PDFStream && String(o.dict.get(PDFName.of('Subtype'))) === '/Image') cx.images.add(o);
          const p = porteur(o);
          if (!p || lus.has(p.dict)) continue;
          lus.add(p.dict);
          if (p.dict.has(RES)) propres.push(p);   // lit ses propres ressources
          else { p.flux.forEach(lire); change = true; }   // lit celles de son parent : ses noms comptent ici
        }
      }
    }
    const neuf = PDFDict.withContext(ctx);
    for (const [k, v] of res ? res.entries() : []) {
      const s = SOUS.includes(nom(k)) ? ctx.lookup(v) : null;
      if (!(s instanceof PDFDict)) { neuf.set(k, v); continue; }
      const d = PDFDict.withContext(ctx);
      for (const [n, x] of s.entries()) if (utiles.has(nom(n))) d.set(n, x);
      neuf.set(k, d);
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
    const neuf = copieFiltree(cx, own, p.flux);
    if (cx.modif) p.dict.set(RES, neuf);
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
    for (const s of apparences(cx.ctx, page)) porteurPropre(cx, { dict: s.dict, flux: [s] });
  }

  // Page gardée de la copie lue : ses ressources (et celles de tout porteur retenu) sont remplacées par des copies filtrées.
  // Lève Illisible si un contenu ne peut pas être décodé ; les ressources restent alors entières.
  const filtrerPage = (ctx, page, faits) => parcourirPage({ ctx, faits, modif: true }, page);

  // Garde-fou : toute image du fichier produit (hors masques d'une image retenue) doit être atteinte par le contenu
  // d'une page. Renvoie le nombre d'images orphelines (0 : conforme). `pages` : pages du fichier produit.
  function controler(ctx, pages) {
    const { PDFStream, PDFName } = PDFLib, cx = { ctx, faits: new Set(), modif: false, images: new Set() };
    pages.forEach(p => parcourirPage(cx, p.node));
    const annexes = new Set();   // masques d'une image retenue
    for (const i of cx.images) for (const k of ['SMask', 'Mask']) { const m = ctx.lookup(i.dict.get(PDFName.of(k))); if (m instanceof PDFStream) annexes.add(m); }
    return ctx.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFStream && String(o.dict.get(PDFName.of('Subtype'))) === '/Image' && !cx.images.has(o) && !annexes.has(o)).length;
  }

  MPDS.pdfRessources = { jetons, filtrerPage, controler, Illisible };
})();
