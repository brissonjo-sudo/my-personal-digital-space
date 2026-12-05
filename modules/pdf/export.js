// Module PDF — export : reconstruit un PDF neuf à partir du modèle de pages (copie des pages,
// setRotation) et y aplatit les annotations (aplatir). Bibliothèque d'écriture chargée à la demande (≈ 600 Ko), vérifiée par SRI.
// Publie MPDS.pdfExport.
(() => {
  'use strict';
  // Empreinte dans la table INTEGRITE de commun/pdfjs.js
  const URL_LIB = 'https://cdn.jsdelivr.net/npm/@cantoo/pdf-lib@2.11.1/dist/pdf-lib.min.js';

  async function bibliotheque() {
    try { await MPDS.chargerScript(URL_LIB); }
    catch (err) {
      throw new Error('Le composant d\'écriture PDF est inaccessible ou altéré (' + err.message + '). Vérifiez votre connexion, puis réessayez.');
    }
    return PDFLib;
  }

  const hex = h => {   // '#rrggbb' → rgb() ; noir si invalide
    const n = /^#[0-9a-f]{6}$/i.test(h) ? parseInt(h.slice(1), 16) : 0;
    return PDFLib.rgb((n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
  };

  // Aplatit les annotations d'une page (coordonnées en points PDF, voir annotations.js)
  async function aplatir(sortie, c, annots, polices) {
    const { degrees, StandardFonts, LineCapStyle } = PDFLib;
    for (const a of annots) {
      const color = hex(a.couleur);
      if (a.type === 'surlig') {
        c.drawRectangle({ x: a.x, y: a.y, width: a.w, height: a.h, color, opacity: a.opacite, borderWidth: 0 });
      } else if (a.type === 'texte') {
        const nom = StandardFonts[a.police] ? a.police : 'Helvetica';
        if (!polices.has(nom)) polices.set(nom, await sortie.embedFont(StandardFonts[nom]));
        // verifier() : le fork remplace sinon en silence un caractère hors WinAnsi par « ? »
        c.drawText(MPDS.pdfTexte.verifier(a.texte), { x: a.x, y: a.y, size: a.taille, font: polices.get(nom), color, rotate: degrees(a.angle || 0) });
      } else if (a.type === 'signature') {   // PNG transparent : une seule incorporation par image, même posée plusieurs fois
        if (!polices.has(a.png)) polices.set(a.png, await sortie.embedPng(a.png));
        c.drawImage(polices.get(a.png), { x: a.x, y: a.y, width: a.w, height: a.h, rotate: degrees(a.angle || 0) });
      } else if (a.type === 'tampon') {
        await MPDS.pdfTampons.aplatir(PDFLib, sortie, c, a, polices, color);
      } else if (a.type === 'dessin') {
        for (let i = 1; i < a.pts.length; i++) {
          c.drawLine({ start: { x: a.pts[i - 1][0], y: a.pts[i - 1][1] }, end: { x: a.pts[i][0], y: a.pts[i][1] }, thickness: a.epaisseur, color, lineCap: LineCapStyle.Round });
        }
      }
    }
  }

  // copyPages suit toutes les références d'une page : une page retirée reste dans le fichier si un lien
  // (/Dest, /A), un widget (/P, /Parent) ou un article (/B) des pages gardées pointe vers elle.
  // On retire donc des pages gardées (dans la copie lue, jetée ensuite) toute entrée qui atteint une
  // page non gardée ou l'arbre des pages. Les liens vers les pages gardées restent (voir la copie).
  // Annotations qui portent un fichier, un son, une vidéo ou un média riche : retirées des pages gardées (leur fichier voyagerait avec elles).
  // Actions : seules /GoTo et /URI restent (sans chaîne /Next) ; /AA, /Launch, JavaScript, /SubmitForm, /GoToR… sont retirés. perdus : reçoit ce qui disparaît.
  const ANNOTS_RETIREES = ['/FileAttachment', '/Sound', '/Movie', '/RichMedia', '/3D', '/Screen'];
  const CLES_JOINTES = ['FS', 'AF'];   // les autres clés de fichier ou de média sont retirées par le schéma (ressources.js)
  const ACTIONS_SURES = ['/GoTo', '/URI'];
  const CLES_ACTIONS = ['A', 'PA'];
  function lireAdresse(a) {
    const { PDFName, PDFString, PDFHexString } = PDFLib;
    const u = a.lookup(PDFName.of('URI'));
    return u instanceof PDFString || u instanceof PDFHexString ? u.decodeText() : null;
  }

  // Contrôle sur les actions des pages et annotations du PDF reconstruit, même sans retrait de page.
  // Vérifie la valeur effectivement copiée ; ne la réécrit pas et n'affiche pas l'adresse refusée.
  function controlerLiens(sortie) {
    const { PDFDict, PDFArray, PDFName } = PDFLib;
    const S = PDFName.of('S'), Annots = PDFName.of('Annots'), cles = CLES_ACTIONS.map(k => PDFName.of(k));
    const verifier = d => {
      for (const cle of cles) {
        const a = d.lookup(cle);
        if (!(a instanceof PDFDict) || String(a.lookup(S)) !== '/URI') continue;
        const texte = lireAdresse(a);
        if (!texte || MPDS.pdfLecture.adresse(texte) !== texte) {
          throw new Error('Un lien du PDF reconstruit ne respecte pas le filtre des adresses web ou courriel. Export refusé.');
        }
      }
    };
    for (const p of sortie.getPages()) {
      verifier(p.node);
      const annots = p.node.lookup(Annots);
      if (annots instanceof PDFArray) for (const ref of annots.asArray()) {
        const d = sortie.context.lookup(ref);
        if (d instanceof PDFDict) verifier(d);
      }
    }
  }

  function isoler(lecteur, gardees, caviarde, avis, nom, perdus) {
    const { PDFDict, PDFArray, PDFRef, PDFName, PDFStream } = PDFLib, ctx = lecteur.context;
    const garde = new Map(gardees.map(i => [lecteur.getPage(i).ref, i]));   // page → numéro (base 0) dans la source
    const TYPE = PDFName.of('Type'), SUBTYPE = PDFName.of('Subtype'), RECT = PDFName.of('Rect'), INTERDITS = ['/Page', '/Pages', '/Catalog'];
    // avant tout le reste : une annotation retirée ne doit plus être « sur une page gardée » (un /Parent ou /Popup la ramènerait)
    for (const ref of garde.keys()) {
      const page = ctx.lookup(ref), a = page.lookup(PDFName.of('Annots'));
      if (!(a instanceof PDFArray)) continue;
      const restes = a.asArray().filter(x => {
        const d = ctx.lookup(x), st = d instanceof PDFDict ? String(d.get(SUBTYPE)) : '';
        if (ANNOTS_RETIREES.includes(st)) perdus.add(st === '/FileAttachment' ? 'les fichiers joints aux annotations' : 'les annotations de son, de vidéo, 3D et de média riche');
        return !ANNOTS_RETIREES.includes(st);
      });
      if (restes.length < a.size()) page.set(PDFName.of('Annots'), ctx.obj(restes));
    }
    const actif = d => {   // page ou annotation ; /PA : action de l'URL d'un lien (schéma : comme /A)
      if (d.has(PDFName.of('AA'))) { d.delete(PDFName.of('AA')); perdus.add('les actions et scripts'); }
      for (const cle of CLES_ACTIONS) {
        const A = PDFName.of(cle);
        const a = d.lookup(A);
        if (!d.has(A)) continue;
        if (!(a instanceof PDFDict && ACTIONS_SURES.includes(String(a.get(PDFName.of('S')))))) { d.delete(A); perdus.add('les actions et scripts'); continue; }
        if (a.has(PDFName.of('Next'))) { a.delete(PDFName.of('Next')); perdus.add('les actions et scripts'); }
        if (String(a.get(PDFName.of('S'))) !== '/URI') continue;
        const texte = lireAdresse(a), url = texte && MPDS.pdfLecture.adresse(texte);
        // en hexadécimal : PDFString.of n'échappe ni « ( » ni « ) » ni « \\ », qu'une adresse validée peut contenir ; href est en ASCII
        if (url) a.set(PDFName.of('URI'), PDFLib.PDFHexString.of([...url].map(c => c.charCodeAt(0).toString(16).padStart(2, '0')).join('')));
        else { d.delete(A); perdus.add('les liens vers des adresses autres que web (http, https) ou courriel (mailto)'); }
      }
    };
    // annotations des pages gardées (références)
    const sur = new Set();
    for (const ref of garde.keys()) { const a = ctx.lookup(ref).lookup(PDFName.of('Annots')); if (a instanceof PDFArray) a.asArray().forEach(x => sur.add(x)); }
    const estAnnot = o => o.get(TYPE) === PDFName.of('Annot') || (o.has(SUBTYPE) && o.has(RECT));
    // vrai si `v` mène à une page non gardée, à l'arbre des pages, au catalogue ou à une annotation qui n'est sur aucune
    // page gardée (/IRT, /Popup, /Parent, action /Hide… : ces annotations peuvent n'avoir pas de /P) ; parcours en
    // profondeur, sans descendre dans les pages ni les annotations gardées : elles sont nettoyées elles aussi
    const atteint = (v, vus = new Set()) => {
      if (v instanceof PDFRef) {
        if (vus.has(v)) return false;
        vus.add(v);
        if (sur.has(v)) return false;
        const o = ctx.lookup(v), t = o instanceof PDFDict && o.get(TYPE), n = t && t.toString();
        if (INTERDITS.includes(n)) return !(n === '/Page' && garde.has(v));
        if (o instanceof PDFDict && estAnnot(o)) return true;
        return atteint(o, vus);
      }
      if (v instanceof PDFStream) return atteint(v.dict, vus);
      if (v instanceof PDFArray) return v.asArray().some(x => atteint(x, vus));
      if (v instanceof PDFDict) return [...v.entries()].some(([, x]) => atteint(x, vus));
      return false;                              // nombres, noms, chaînes
    };
    const nettoyer = (d, sauf) => { for (const [k, x] of [...d.entries()]) if (!sauf.includes(k.toString()) && atteint(x)) d.delete(k); };

    const faits = new Set();
    for (const [ref, i] of garde) {
      const page = ctx.lookup(ref), annots = page.lookup(PDFName.of('Annots'));
      if (annots instanceof PDFArray) for (const a of annots.asArray()) {
        const d = ctx.lookup(a);
        if (!(d instanceof PDFDict)) continue;
        actif(d);
        for (const k of CLES_JOINTES) if (d.has(PDFName.of(k))) { d.delete(PDFName.of(k)); perdus.add('les fichiers joints aux annotations'); }
        nettoyer(d, ['/Subtype', '/Rect']);
      }
      try { MPDS.pdfRessources.filtrerPage(ctx, page, faits); }   // ressources : copies filtrées (ressources.js)
      catch (err) {
        if (!(err instanceof MPDS.pdfRessources.Illisible)) throw err;
        const n = i + 1;
        const e = err.fem ? 'e' : '';   // « l'apparence … ne peut pas être lue »
        if (caviarde) throw new Error('Caviardage impossible à garantir : ' + (err.quoi || 'le contenu') + ' de la page ' + n + ' de « ' + nom + ' » ne peut pas être lu' + e + ' (' + err.message + '). Export refusé.');
        avis.push('Page ' + n + ' de « ' + nom + ' » : ' + (err.quoi || 'son contenu') + ' ne peut pas être lu' + e + ', ses ressources sont gardées en entier (des images d\'autres pages peuvent rester dans le fichier).');
      }
      page.delete(PDFName.of('B'));   // perles d'articles : les fils ne sont pas recopiés, et une perle sans /P tire la page retirée
      // métadonnées propres à la page : orphelines après coup, mais pdf-lib écrit tous les objets du contexte
      for (const cle of ['Metadata', 'PieceInfo', 'Thumb']) page.delete(PDFName.of(cle));
      actif(page);
      if (page.has(PDFName.of('AF'))) { page.delete(PDFName.of('AF')); perdus.add('les pièces jointes'); }
      nettoyer(page, ['/Parent', '/Annots', '/Contents', '/Resources']);   // /Parent : retiré par copyPages lui-même
    }
    // Étape 1 du schéma : tout objet et toute clé hors des types de dessin connus sont retirés des pages gardées (ressources.js)
    return MPDS.pdfRessources.assainir(ctx, [...garde.keys()]);
  }

  // Garde-fou : une page caviardée ne contient QUE son image (ni police, ni texte, ni annotation, ni autre dessin)
  function controlerTrame(c, nom) {
    const { PDFName, PDFDict, PDFArray } = PDFLib, res = c.node.Resources(), contenu = c.node.Contents();
    const xo = res && res.lookup(PDFName.of('XObject'));
    const seulImages = res && res.keys().every(k => String(k) === '/XObject' || (res.lookup(k) instanceof PDFDict && !res.lookup(k).keys().length));
    const images = xo instanceof PDFDict ? xo.keys().map(k => xo.lookup(k)) : [];
    const ops = contenu instanceof PDFArray && contenu.size() === 1 ? c.doc.context.lookup(contenu.get(0)).operators : null;
    const annots = c.node.lookup(PDFName.of('Annots'));   // le fork crée parfois un tableau vide : admis
    const ok = seulImages && images.length === 1 && images[0] && String(images[0].dict.get(PDFName.of('Subtype'))) === '/Image'
      && Array.isArray(ops) && ops.every(o => ['q', 'Q', 'cm', 'Do'].includes(o.name)) && (!annots || (annots instanceof PDFArray && !annots.size()));
    if (!ok) throw new Error(nom + ' (page image) : contenu inattendu, export refusé.');
  }

  // Page caviardée (ou compressée en image) : page NEUVE (même cadre, même rotation affichée) qui ne porte que
  // l'image de la page, zones noircies dans les pixels (trame.js), puis les autres annotations de l'utilisateur.
  // La page d'origine n'est jamais copiée : ni son texte, ni ses polices, ni ses annotations ne voyagent dans le fichier.
  async function pageTrame(sortie, p, polices, avis, nom, reglages) {
    const pj = await p.source.doc.getPage(p.index + 1);
    const { jpeg, view } = await MPDS.pdfTrame.rendre(pj, p.annots.filter(a => a.type === 'caviar'), avis, nom, reglages);
    const [x0, y0, x1, y1] = view, c = sortie.addPage([x1 - x0, y1 - y0]);
    c.setMediaBox(x0, y0, x1 - x0, y1 - y0);   // même repère que la page d'origine : les autres annotations restent en place
    c.drawImage(await sortie.embedJpg(jpeg), { x: x0, y: y0, width: x1 - x0, height: y1 - y0 });
    await sortie.flush();
    controlerTrame(c, nom);
    c.setRotation(PDFLib.degrees((((pj.rotate + p.rotation) % 360) + 360) % 360));
    const v = p.source.valeurs;   // shortcut : valeurs saisies non reportées sur l'image ; à faire si le besoin se présente
    if (v && v.size && (await pj.getAnnotations()).some(a => a.fieldName && v.has(a.fieldName))) {
      avis.push(nom + ' : les valeurs saisies dans le formulaire n\'y figurent pas (la page devient une image). Enregistrez d\'abord le formulaire rempli, rouvrez-le, puis recommencez.');
    }
    await aplatir(sortie, c, p.annots.filter(a => a.type !== 'caviar'), polices);
  }

  // pages : [{ source, index, rotation, annots? }] → Uint8Array d'un nouveau PDF ; avis : reçoit les avertissements.
  // Tout est copié avant le premier await : une modification faite pendant l'export (chargement de
  // pdf-lib…) ne change pas le fichier en cours de construction.
  // avisFichier : avertissements qui ne concernent que le fichier PDF (par défaut avec les autres)
  // termes : termes caviardés par recherche, contrôlés dans le fichier produit (recherche.js)
  // options.trame = { dpi, qualite } : TOUTES les pages deviennent des images (compression.js)
  async function construire(pages, avis = [], avisFichier = avis, termes = [], options = {}) {
    pages = pages.map(p => ({ source: p.source, index: p.index, rotation: p.rotation, annots: structuredClone(p.annots || []) }));
    termes = [...termes];
    const reglages = options.trame && { dpi: options.trame.dpi, qualite: options.trame.qualite, verbe: 'convertie en image' };
    const trame = p => !!reglages || p.annots.some(a => a.type === 'caviar'), caviarde = pages.some(trame);
    const valeurs = new Map(pages.map(p => [p.source, new Map(p.source.valeurs || [])]));
    const { PDFDocument, PDFDict, PDFArray, PDFName, PDFObjectCopier, PDFPage, degrees } = await bibliotheque();
    const polices = new Map();
    const sortie = await PDFDocument.create();
    const copies = new Map();    // page du modèle → page copiée
    const perdus = new Set();    // éléments du document que l'export ne recopie pas
    const avisSource = new Set();   // avertissements propres à la source (protection, signature)
    const calques = [], calquesOff = [], calquesAS = [];   // /OCProperties du fichier produit : calques des pages gardées, et ceux qui sont à OFF
    for (const src of new Set(pages.map(p => p.source))) {
      let lecteur;
      try {
        // password '' : PDF chiffré par un mot de passe propriétaire seulement (cas des Cerfa) ;
        // preserveXFA : sinon le fork supprime le XFA en silence au chargement (remplir() avertit, lui)
        lecteur = await PDFDocument.load(src.octets, { password: '', updateMetadata: false, preserveXFA: true });
      } catch (err) {
        throw new Error('« ' + src.nom + ' » ne peut pas être relu pour l\'export (' + err.message + ').');
      }
      const miennes = pages.filter(p => p.source === src && !trame(p));   // page caviardée : jamais copiée
      const gardees = miennes.map(p => p.index);
      const tramees = pages.filter(p => p.source === src && trame(p)).map(p => p.index);
      const signees = MPDS.pdfFormulaireExport.remplir(lecteur, src, valeurs.get(src), avis, avisFichier, gardees, tramees) || { retires: [], images: [] };   // formulaire rempli puis aplati
      const calquesUtilises = isoler(lecteur, gardees, caviarde, avis, src.nom, perdus);
      const cat = lecteur.catalog;
      let info = {}; try { info = (await src.doc.getMetadata()).info || {}; } catch { /* source sans PDF.js : pas d'avis */ }
      if (info.EncryptFilterName) avisSource.add('La protection du fichier (mot de passe propriétaire, restrictions d\'usage) n\'est pas conservée.');
      // signature : avis dès que PDF.js la signale (/SigFlags) ou qu'un champ signé est sur une page exportée (même sans /SigFlags) ;
      // page gardée : cadre retiré ; page convertie en image : PDF.js l'y dessine, il reste, sans valeur de signature
      const liste = n => n.map(x => '« ' + x + ' »').join(', ');
      if (signees.retires.length) avisSource.add('« ' + src.nom + ' » porte une signature électronique : elle ne sera plus valide, et son cadre visible (' + liste(signees.retires) + ') est retiré du fichier exporté.');
      if (signees.images.length) avisSource.add('« ' + src.nom + ' » porte une signature électronique : elle ne sera plus valide ; sur une page convertie en image, son cadre (' + liste(signees.images) + ') n\'est pas retiré : il fait partie de l\'image, sans valeur de signature.');
      if (!signees.retires.length && !signees.images.length && info.IsSignaturesPresent) avisSource.add('Le document porte une signature électronique : elle ne sera plus valide dans le fichier exporté.');
      if (cat.has(PDFName.of('Outlines'))) perdus.add('les signets');
      if (cat.has(PDFName.of('StructTreeRoot'))) perdus.add("le balisage d'accessibilité");
      const noms = cat.lookup(PDFName.of('Names'));
      if (noms && noms.has && noms.has(PDFName.of('EmbeddedFiles'))) perdus.add('les pièces jointes');
      if (cat.has(PDFName.of('PageLabels'))) perdus.add('la numérotation des pages');
      if (lecteur.getTitle() || lecteur.getAuthor()) perdus.add('les métadonnées (titre, auteur)');
      // Copie par référence avec un seul copieur (ressources partagées) : un lien vers une page gardée
      // pointe ainsi sur SA copie, pas sur un doublon hors de l'arbre des pages (cas de copyPages)
      await lecteur.flush();
      const copieur = PDFObjectCopier.for(lecteur.context, sortie.context);
      for (const p of miennes) {
        const ref = copieur.copy(lecteur.getPage(p.index).ref);
        copies.set(p, PDFPage.of(sortie.context.lookup(ref), ref, sortie));
      }
      // Calques : copiés avec le même copieur, seulement ceux que le schéma atteint depuis les pages gardées ; l'état OFF est conservé
      // (sans cela, un calque caché devient visible), avec ses règles /Usage (schéma) et /AS. shortcut : /Order, /RBGroups et les configurations alternatives ne sont pas recopiés.
      const oc = cat.lookup(PDFName.of('OCProperties')), refs = (dic, cle) => { const a = dic instanceof PDFDict && dic.lookup(PDFName.of(cle)); return a instanceof PDFArray ? a.asArray() : []; };
      if (oc instanceof PDFDict) {
        const conf = oc.lookup(PDFName.of('D')), off = refs(conf, 'OFF'), on = refs(conf, 'ON'), base = conf instanceof PDFDict && String(conf.lookup(PDFName.of('BaseState')));
        const avant = calques.length;
        for (const r of refs(oc, 'OCGs').filter(x => calquesUtilises.has(lecteur.context.lookup(x)) && copieur.traversedObjects.has(x))) {
          const n = copieur.traversedObjects.get(r);
          calques.push(n);
          if (base === '/OFF' ? !on.includes(r) : off.includes(r)) calquesOff.push(n);
        }
        // /AS (événements View, Print, Export) : seulement les calques gardés ; une entrée qui n'en a plus est retirée
        for (const e of refs(conf, 'AS')) {
          const d = lecteur.context.lookup(e), ev = d instanceof PDFDict && d.lookup(PDFName.of('Event')), cat = d instanceof PDFDict && d.lookup(PDFName.of('Category'));
          const og = d instanceof PDFDict ? refs(d, 'OCGs').filter(r => calquesUtilises.has(lecteur.context.lookup(r)) && copieur.traversedObjects.has(r)).map(r => copieur.traversedObjects.get(r)) : [];
          if (ev instanceof PDFName && og.length) calquesAS.push(sortie.context.obj({ Event: ev, Category: cat instanceof PDFArray ? cat.asArray().filter(x => x instanceof PDFName) : [], OCGs: og }));
        }
        // l'organisation des calques (panneau du lecteur) n'est pas recopiée : avis, si des calques gardés en avaient une
        const organise = (conf instanceof PDFDict && ['Order', 'RBGroups', 'Locked'].some(k => refs(conf, k).length)) || refs(oc, 'Configs').length;
        if (calques.length > avant && organise) perdus.add('l\'organisation des calques (ordre, groupes exclusifs, verrous, configurations alternatives)');
      }
    }
    for (const [k, p] of pages.entries()) {
      if (trame(p)) { await pageTrame(sortie, p, polices, avis, 'Page ' + (k + 1), reglages); continue; }
      const c = copies.get(p);
      const r = c.getRotation().angle, base = r % 90 ? 0 : r;   // /Rotate invalide : ignoré, comme PDF.js l'affiche
      c.setRotation(degrees((((base + p.rotation) % 360) + 360) % 360));
      sortie.addPage(c);
      await aplatir(sortie, c, p.annots || [], polices);
    }
    if (calques.length) sortie.catalog.set(PDFName.of('OCProperties'), sortie.context.obj({ OCGs: calques, D: { BaseState: 'ON', OFF: calquesOff, ...(calquesAS.length ? { AS: calquesAS } : {}) } }));
    // Garde-fou indépendant du filtrage : tout flux du fichier doit être justifié par une page (ressources.js). Dès qu'une page d'une
    // source est retirée (caviardage, extraction, suppression), ses ressources ne doivent pas rester : les replis « garder en cas de doute » sont refusés.
    const retire = [...new Set(pages.map(p => p.source))].some(s => s.doc && new Set(pages.filter(p => p.source === s).map(p => p.index)).size < s.doc.numPages);
    if (caviarde || retire) {
      await sortie.flush();   // les images incorporées à l'instant (signature, tampon) existent dans le contexte
      const o = MPDS.pdfRessources.controler(sortie.context, sortie.getPages());   // un contenu illisible garde ses ressources, sans désactiver le contrôle
      const orphelins = [o.images && o.images + (o.images > 1 ? ' images' : ' image'), o.formes && o.formes + (o.formes > 1 ? ' formulaires' : ' formulaire'), o.autres && o.autres + (o.autres > 1 ? ' autres objets' : ' autre objet')].filter(Boolean);
      if (orphelins.length) throw new Error((caviarde ? 'Caviardage' : 'Retrait de pages') + ' impossible à garantir : le fichier contiendrait ' + orphelins.join(' et ') + ' qu\'aucune page n\'affiche. Export refusé.');
    }
    // Garde-fou de confidentialité : aucune page hors de celles demandées ne doit voyager dans le fichier
    const TYPE = PDFName.of('Type');
    const n = sortie.context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFDict && String(o.get(TYPE)) === '/Page').length;
    if (n !== pages.length) throw new Error('le fichier contiendrait ' + n + ' pages au lieu de ' + pages.length + ' (référence vers une page retirée).');
    controlerLiens(sortie);
    avisSource.forEach(a => avisFichier.push(a));
    if (perdus.size) { const l = [...perdus]; avisFichier.push('Non conservés dans le fichier exporté : ' + (l.length > 1 ? l.slice(0, -1).join(', ') + ' et ' : '') + l[l.length - 1] + '.'); }
    const octets = await sortie.save();
    // Caviardage : le fichier produit est relu (pages caviardées sans texte ; termes recherchés encore lisibles signalés)
    if (caviarde || termes.length) {
      await MPDS.pdfRecherche.verifier(octets, pages.map(p => ({ trame: trame(p), sansTexte: !p.annots.some(a => a.type === 'texte' || a.type === 'tampon') })), termes, avisFichier);
    }
    return octets;
  }

  // « dossier.pdf » + « modifié » → « dossier (modifié).pdf » (caractères interdits des noms de fichier retirés)
  const nomSortie = (nom, suffixe) => (nom.replace(/\.pdf$/i, '').replace(/[\/:*?"<>|\u0000-\u001f]/g, '_') || 'document') + ' (' + suffixe + ').pdf';

  function telecharger(octets, nom) {
    const url = URL.createObjectURL(new Blob([octets], { type: 'application/pdf' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: nom });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  MPDS.pdfExport = { URL_LIB, bibliotheque, construire, nomSortie, telecharger };
})();
