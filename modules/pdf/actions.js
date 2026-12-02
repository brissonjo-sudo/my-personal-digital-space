// Module PDF — barre d'actions sur les pages : tout (dé)sélectionner, pivoter, supprimer, monter/descendre, extraire la
// sélection, imprimer, enregistrer ; bouton du mode fusion (fusion.js). Dépend de pages.js (modèle) et export.js. Publie
// MPDS.pdfActions.creer(ctx).
//   ctx = { modele, barre (panneau Pages), barreDoc (en-tête), modif (élément d'état), courante(), nom(), rafraichir({ rendre }), message(texte, erreur) }
(() => {
  'use strict';
  // [clé, libellé (= nom accessible), icône, zone : 'pages' (panneau, icône seule) ou 'doc' (en-tête, avec libellé), classe]
  const BOUTONS = [
    ['tout', 'Tout sélectionner', 'tout-cocher', 'pages'], ['aucune', 'Tout désélectionner', 'tout-decocher', 'pages'],
    ['gauche', 'Pivoter à gauche', 'pivoter-gauche', 'pages'], ['droite', 'Pivoter à droite', 'pivoter-droite', 'pages'],
    ['monter', 'Monter la page', 'monter', 'pages'], ['descendre', 'Descendre la page', 'descendre', 'pages'],
    ['supprimer', 'Supprimer', 'supprimer', 'pages'], ['extraire', 'Extraire la sélection', 'extraire', 'pages'],
    // juste après « Ouvrir un PDF », comme dans une liseuse ; icône seule sur téléphone (pdf.css)
    ['imprimer', 'Imprimer', 'imprimer', 'doc', 'pdf-btn-compact'],
    // à côté d'« Ouvrir un PDF », qui remplace le document : la fusion doit se voir (bascule : fusion.js)
    ['fusion', 'Fusionner des PDF', 'ajouter', 'doc'],
    ['compresser', 'Compresser', 'compresser', 'doc'],
    ['markdown', 'Convertir en Markdown', 'markdown', 'doc'],
    ['enregistrer', 'Enregistrer le PDF', 'enregistrer', 'doc', 'pdf-btn-primaire'],
  ];

  function creer(ctx) {
    const { modele, barre, barreDoc, modif } = ctx;
    const b = {};
    let occupe = false, jeton = 0;   // jeton : incrémenté quand le document est fermé ou remplacé
    for (const [cle, libelle, icone, zone, classe] of BOUTONS) {
      const el = document.createElement('button');
      el.type = 'button'; el.className = 'pdf-btn ' + (classe || ''); el.id = 'pdf-act-' + cle;
      el.append(MPDS.icones.creer(icone));
      if (zone === 'pages') { el.classList.add('pdf-btn-icone'); el.setAttribute('aria-label', libelle); el.title = libelle; }
      else if (classe === 'pdf-btn-compact') {   // libellé masquable : le nom accessible reste
        const t = document.createElement('span');
        t.className = 'pdf-btn-texte'; t.textContent = libelle;
        el.setAttribute('aria-label', libelle); el.append(t);
      } else el.append(' ' + libelle);
      b[cle] = el; (zone === 'pages' ? barre : barreDoc).append(el);
    }
    b.fusion.title = 'Mode fusion : les PDF glissés s\'ajoutent au document ; ordre à choisir sur de petites miniatures';

    function maj() {
      const n = modele.liste.length, ouvert = n > 0, cur = ctx.courante();
      const toutes = ouvert && modele.cibles(cur).length >= n;
      for (const k of ['gauche', 'droite', 'compresser', 'markdown', 'imprimer', 'enregistrer']) b[k].disabled = !ouvert || occupe;
      b.supprimer.disabled = !ouvert || occupe || toutes;
      b.supprimer.title = toutes ? 'Impossible de supprimer toutes les pages du document' : 'Supprimer';
      b.monter.disabled = !ouvert || occupe || cur <= 1;
      b.descendre.disabled = !ouvert || occupe || cur >= n;
      b.extraire.disabled = occupe || modele.selection.size === 0;
      b.tout.disabled = !ouvert || occupe || modele.selection.size >= n;
      b.aucune.disabled = occupe || modele.selection.size === 0;
      modif.textContent = ouvert && modele.modifie ? '● Modifications non enregistrées' : '';
    }

    // Le focus clavier ne doit pas tomber sur <body> quand le bouton activé se désactive (action en cours, bout de
    // liste, plus qu'une page). Il revient au bouton, sinon au bouton de repli ci-dessous. Jamais « Supprimer » ni
    // « Enregistrer » en repli : une touche Entrée de plus ne doit rien détruire.
    const REPLI = { tout: 'aucune', aucune: 'tout', gauche: 'droite', droite: 'gauche', monter: 'descendre', descendre: 'monter',
      supprimer: 'droite', extraire: 'aucune', imprimer: 'enregistrer', enregistrer: 'imprimer' };
    function garderFocus(avant) {
      const a = document.activeElement;
      if (!avant || avant === document.body || (a && a !== document.body && !a.disabled)) return;   // un champ pris entre-temps reste à l'utilisateur
      const cle = Object.keys(b).find(k => b[k] === avant);
      const cible = [avant, b[REPLI[cle]], b.droite, b.gauche].find(x => x && x.isConnected && !x.disabled);
      if (cible) cible.focus();
    }
    // avant : l'élément qui avait le focus au départ (le bouton cliqué, ou le champ d'où part Ctrl+P)
    const sur = (el, f) => el.addEventListener('click', async () => {
      const avant = document.activeElement;
      try { await f(); } finally { garderFocus(avant); }
    });

    // Les actions de page visent la sélection, sinon la page courante
    const agir = f => () => {
      try { f(); } catch (err) { ctx.message(err.message, true); }
      ctx.rafraichir({ rendre: true });
    };
    sur(b.gauche, agir(() => modele.pivoter(modele.cibles(ctx.courante()), -90)));
    sur(b.droite, agir(() => modele.pivoter(modele.cibles(ctx.courante()), 90)));
    sur(b.supprimer, agir(() => modele.supprimer(modele.cibles(ctx.courante()))));
    const deplacer = sens => () => { const c = ctx.courante(); modele.deplacer(modele.liste[c - 1], c - 1 + sens); ctx.rafraichir({}); };
    // Le bouton cliqué se désactive : le focus passe à l'autre
    const cocher = (oui, suivant) => () => { modele.toutCocher(oui); ctx.rafraichir({}); suivant().focus(); };
    b.tout.addEventListener('click', cocher(true, () => b.aucune));
    b.aucune.addEventListener('click', cocher(false, () => b.tout));
    sur(b.monter, deplacer(-1));
    sur(b.descendre, deplacer(1));
    // Compresser : panneau sous l'en-tête (compression.js)
    const compression = MPDS.pdfCompression.creer({ modele, apres: barreDoc.closest('.pdf-entete'), nom: ctx.nom, message: ctx.message });
    b.compresser.addEventListener('click', () => compression.basculer());

    // Construit le PDF des pages données et le livre (téléchargement par défaut, peut être asynchrone) ; erreurs
    // (bibliothèque, export) affichées. fait : fin du message de réussite. livrer reçoit valide() : faux si le document
    // a été fermé ou remplacé entre-temps ; on se tait alors (l'écran montre un autre document, ou rien)
    async function exporter(pages, suffixe, livrer = MPDS.pdfExport.telecharger, fait = suffixe ? 'enregistré.' : 'envoyé au module Convertir.') {
      const mon = jeton, valide = () => mon === jeton;
      occupe = true; maj();
      ctx.message('Préparation du PDF…');
      try {
        const nom = suffixe ? MPDS.pdfExport.nomSortie(ctx.nom(), suffixe) : ctx.nom();
        const avis = [], avisFichier = [];   // sur le contenu (suivent le fichier) ; sur le fichier PDF seulement
        await livrer(await MPDS.pdfExport.construire(pages, avis, avisFichier, modele.termes), nom, avis, valide);
        if (!valide()) return false;
        const tous = [...avis, ...avisFichier];   // un terme caviardé encore lisible : affiché comme une erreur
        ctx.message('« ' + nom + ' » ' + fait + tous.map(a => ' ' + a).join(''),
          tous.some(a => a.includes(MPDS.pdfRecherche.LISIBLE)));
        return true;
      } catch (err) {
        if (!valide()) return false;
        ctx.message('L\'export a échoué : ' + (err.message || err), true);
        return false;
      } finally { occupe = false; maj(); }
    }
    sur(b.enregistrer, async () => {
      const v = modele.version;   // une modification faite pendant l'export laisse l'indicateur allumé
      const caviarde = modele.liste.some(p => p.annots.some(a => a.type === 'caviar'));
      if (await exporter(modele.liste.slice(), caviarde ? 'caviardé' : 'modifié')) { modele.enregistre(v); maj(); }
    });
    sur(b.extraire, () => exporter(modele.liste.filter(p => modele.selection.has(p)), 'extrait'));
    // Passerelle : le document tel qu'affiché (pages, annotations, formulaire) part au convertisseur,
    // en mémoire, sous le nom d'origine (le .md portera ce nom)
    b.markdown.addEventListener('click', () => exporter(modele.liste.slice(), '',
      // le convertisseur choisit d'après l'extension : un PDF nommé « Scan_0001 » ou « x.txt » doit finir en .pdf
      // les avis sur le contenu (XFA abandonné, champ non figé) suivent le fichier : le module PDF est masqué à l'envoi
      (octets, nom, avis) => MPDS.envoyer(new File([octets], nom.replace(/\.pdf$/i, '') + '.pdf', { type: 'application/pdf' }), 'convertir', { avis })));

    // Imprimer : le document tel qu'il serait enregistré (impression.js) ; titre sans « .pdf » (le navigateur l'ajoute)
    sur(b.imprimer, () => exporter(modele.liste.slice(), '',
      (octets, nom, avis, valide) => MPDS.pdfImpression.imprimer(octets, nom.replace(/\.pdf$/i, ''),
        (k, n) => ctx.message('Préparation de l\'impression : page ' + k + ' / ' + n + '…'), valide),
      'envoyé à l\'impression.'));

    // Document fermé ou remplacé (visionneuse.js, fermerDocument) : exports et impression en cours abandonnés
    function fermer() { jeton++; compression.fermer(); }

    return { maj, fermer, boutonFusion: b.fusion, imprimer() { if (!b.imprimer.disabled) b.imprimer.click(); } };
  }

  MPDS.pdfActions = { creer };
})();
