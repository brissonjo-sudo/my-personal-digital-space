// Module PDF — optimisation sans perte : le fichier ouvert est relu par pdf-lib et réécrit à l'identique,
// avec les flux non compressés passés en Flate (zlib : CompressionStream du navigateur) et les objets
// regroupés en flux d'objets. Rien n'est retiré (signets, formulaires, pièces jointes et métadonnées restent), sauf les liens
// /URI refusés par le filtre des liens affichés (MPDS.pdfLecture.adresse : http, https, mailto) ; les liens acceptés restent tels quels.
// Mesure du 2026-11-28 sur 26 PDF réels (contenu relu identique pour tous) : médiane 1,7 %, au plus 11 %, sauf 78 % sur un fichier aux flux bruts.
// Publie MPDS.pdfOptimisation.{ identique(modele), optimiser(source, avis) }.
(() => {
  'use strict';

  async function deflate(octets) {
    const flux = new Blob([octets]).stream().pipeThrough(new CompressionStream('deflate'));
    return new Uint8Array(await new Response(flux).arrayBuffer());
  }

  // Le document affiché est-il exactement le fichier ouvert ? Sinon, optimiser ce fichier perdrait les
  // modifications (et rendrait le texte d'une zone caviardée). « modifie » ne suffit pas : il s'éteint à l'enregistrement.
  // Terme caviardé par recherche puis zones annulées : passage par l'export normal, qui signale le terme resté lisible.
  function identique(modele) {
    const s = modele.sources[0];
    return modele.sources.length === 1 && modele.liste.length === s.doc.numPages && !(s.valeurs && s.valeurs.size) && !modele.termes.size
      && modele.liste.every((p, k) => p.source === s && p.index === k && !p.rotation && !p.annots.length);
  }

  // Liens /URI de tout le document (annotations /A et /PA, signets, ouverture, /Next…), où qu'ils soient : une action dont
  // l'adresse n'est ni web (http, https) ni courriel (mailto) perd son adresse, et la clé ou l'entrée qui la désigne est retirée
  // (dans un tableau, l'entrée reste, vidée, pour ne pas décaler un arbre de noms). Une adresse acceptée n'est pas réécrite :
  // sans perte. Renvoie le nombre d'actions refusées.
  function filtrerLiens(ctx) {
    const { PDFDict, PDFArray, PDFStream, PDFRef, PDFName, PDFString, PDFHexString } = PDFLib;
    const S = PDFName.of('S'), URI = PDFName.of('URI'), vus = new Set(), verdicts = new Map();
    const action = v => { const x = v instanceof PDFRef ? ctx.lookup(v) : v; return x instanceof PDFDict && String(x.get(S)) === '/URI' ? x : null; };
    const sure = a => {   // vrai : action gardée
      if (!verdicts.has(a)) {
        const u = a.lookup(URI), t = u instanceof PDFString || u instanceof PDFHexString ? u.decodeText() : null;
        const ok = !!(t && MPDS.pdfLecture.adresse(t));
        if (!ok) a.delete(URI);   // même orpheline, l'action ne garde pas l'adresse refusée
        verdicts.set(a, ok);
      }
      return verdicts.get(a);
    };
    const visiter = x => {
      if (x instanceof PDFStream) x = x.dict;
      if (!(x instanceof PDFDict || x instanceof PDFArray) || vus.has(x)) return;
      vus.add(x);
      if (x instanceof PDFDict) {
        for (const [k, v] of x.entries()) { const a = action(v); if (a && !sure(a)) x.delete(k); else if (!(v instanceof PDFRef)) visiter(v); }
      } else {
        x.asArray().forEach(v => { const a = action(v); if (a) sure(a); else if (!(v instanceof PDFRef)) visiter(v); });
      }
    };
    for (const [, o] of ctx.enumerateIndirectObjects()) { const a = action(o); if (a) sure(a); visiter(o); }
    return [...verdicts.values()].filter(ok => !ok).length;
  }

  // source : { nom, doc (PDF.js), octets } → Uint8Array ; avis reçoit ce que la réécriture ne conserve pas
  async function optimiser(source, avis) {
    const { PDFDocument, PDFName, PDFRawStream } = await MPDS.pdfExport.bibliotheque();
    let doc;
    try {
      // mêmes options que l'export : Cerfa (mot de passe propriétaire seul), XFA gardé
      doc = await PDFDocument.load(source.octets, { password: '', updateMetadata: false, preserveXFA: true });
    } catch (err) {
      throw new Error('« ' + source.nom + ' » ne peut pas être relu (' + err.message + ').');
    }
    const refuses = filtrerLiens(doc.context);
    if (refuses) avis.push((refuses > 1 ? refuses + ' liens vers des adresses autres que web (http, https) ou courriel (mailto) retirés.' : '1 lien vers une adresse autre que web (http, https) ou courriel (mailto) retiré.'));
    if (typeof CompressionStream === 'function') {
      const n = k => PDFName.of(k);
      for (const [ref, o] of doc.context.enumerateIndirectObjects()) {
        // seulement les flux sans filtre ; XMP laissé en clair (lisible par les outils d'archivage)
        if (!(o instanceof PDFRawStream) || ['Filter', 'DecodeParms', 'F'].some(k => o.dict.has(n(k)))) continue;
        if (String(o.dict.get(n('Type'))) === '/Metadata') continue;
        const z = await deflate(o.contents);
        if (z.length >= o.contents.length) continue;
        o.dict.set(n('Filter'), n('FlateDecode'));
        doc.context.assign(ref, PDFRawStream.of(o.dict, z));   // /Length recalculé à l'écriture
      }
    }
    const info = (await source.doc.getMetadata()).info || {};
    if (info.EncryptFilterName) avis.push('La protection du fichier (mot de passe propriétaire, restrictions d\'usage) n\'est pas conservée.');
    if (info.IsSignaturesPresent) avis.push('Le document porte une signature électronique : elle ne sera plus valide dans le fichier optimisé.');
    const octets = await doc.save({ useObjectStreams: true });
    // Contrôle : le fichier produit se relit, avec les mêmes pages aux mêmes dimensions
    const relu = await (await MPDS.pdfjs.ouvrir(octets.slice().buffer)).promise;
    try {
      if (relu.numPages !== source.doc.numPages) throw new Error('nombre de pages différent');
      for (let i = 1; i <= relu.numPages; i++) {
        const [a, b] = [await relu.getPage(i), await source.doc.getPage(i)];
        if (a.view.join() !== b.view.join() || a.rotate !== b.rotate) throw new Error('page ' + i + ' différente');
      }
    } catch (err) {
      throw new Error('optimisation refusée, le fichier produit ne correspond pas à l\'original (' + err.message + ').');
    } finally { relu.destroy(); }
    return octets;
  }

  MPDS.pdfOptimisation = { identique, optimiser };
})();
