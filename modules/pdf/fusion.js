// Module PDF — fusion : ajout des pages d'autres PDF à la fin du document, et mode « Fusionner des PDF » (bouton de
// l'en-tête), où les PDF glissés à la chaîne s'ajoutent au lieu de remplacer le document, et où le panneau Pages
// devient une planche de petites miniatures groupées par fichier (pdf.css, miniatures.js). Rien n'est stocké.
// Dépend de depot.js. Publie MPDS.pdfFusion.creer(ctx).
//   ctx = { modele, module, zone (#pdf-fusion), bouton, jeton() (remplacement du document), ouvrirTous(fichiers),
//           surAjout(source, première page ajoutée), rafraichir(), message(texte, erreur) }
(() => {
  'use strict';

  function creer(ctx) {
    const { modele, module, zone, bouton, message } = ctx;
    const { lire, raison } = MPDS.pdfDepot;
    const messageErreur = err => message(raison(err), true);
    let actif = false;

    // Les pages d'autres PDF sont ajoutées à la fin, fichier après fichier dans l'ordre donné.
    // File d'attente : deux ajouts rapprochés ne se mélangent pas ; le document visé est celui du moment du choix
    // (un autre ouvert pendant l'attente ne reçoit rien). Un fichier refusé est nommé, les autres sont ajoutés.
    let ajouts = Promise.resolve();
    const ajouter = (fichiers, erreurs = [], mon = ctx.jeton()) => {
      const liste = [...(fichiers || [])];
      return (ajouts = ajouts.then(() => ajouterTous(liste, mon, erreurs)).catch(messageErreur));
    };
    async function ajouterTous(fichiers, mon, erreurs) {
      if (!modele.liste.length || mon !== ctx.jeton()) return;
      const noms = [];
      let pages = 0;
      for (const f of fichiers) {
        message('Ajout de « ' + f.name + ' »…');
        try {
          const source = await lire(f);
          if (mon !== ctx.jeton()) { source.doc.destroy().catch(() => {}); return; }   // autre document ouvert entre-temps
          const n = modele.liste.length;
          modele.ajouter(source);
          pages += source.doc.numPages; noms.push(f.name);
          ctx.surAjout(source, modele.liste[n]);
        } catch (err) {
          if (mon !== ctx.jeton()) return;
          erreurs.push(raison(err, f));
        }
      }
      const bilan = noms.length ? [pages + (pages === 1 ? ' page ajoutée' : ' pages ajoutées') + ' depuis '
        + (noms.length === 1 ? '« ' + noms[0] + ' »' : noms.length + ' fichiers') + '.'] : [];
      message([...bilan, ...erreurs].join(' '), erreurs.length > 0);
    }

    // Arrivées du mode, à la chaîne : chacune attend la précédente, ouverture comprise (un PDF glissé pendant que le
    // premier s'ouvre s'y ajoute au lieu de l'annuler). Un document ouvert exprès (remplacer) annule celles en attente,
    // mais seulement quand il remplace effectivement l'ancien (abandonner) : une ouverture refusée ou ratée n'y touche pas.
    let arrivees = Promise.resolve(), remplacements = 0;
    function enchainer(fichiers) {
      const r = remplacements;
      arrivees = arrivees.then(() => {
        if (r !== remplacements) return null;
        return modele.liste.length ? ajouter(fichiers) : ctx.ouvrirTous(fichiers);
      }).catch(messageErreur);
    }
    function remplacer(ouvrir) {
      const p = ouvrir(() => remplacements++);
      arrivees = Promise.all([arrivees, p.catch(() => {})]);   // l'erreur va à l'appelant ; la chaîne continue
      return p;
    }

    bouton.setAttribute('aria-pressed', 'false');
    bouton.addEventListener('click', () => {
      actif = !actif;
      bouton.setAttribute('aria-pressed', String(actif));
      module.classList.toggle('pdf-mode-fusion', actif);
      zone.hidden = !actif;
      ctx.rafraichir();
    });
    const fichier = zone.querySelector('#pdf-ajout');
    zone.querySelector('#pdf-fusion-ajouter').addEventListener('click', () => fichier.click());
    fichier.addEventListener('change', () => { const f = [...fichier.files]; fichier.value = ''; if (f.length) enchainer(f); });

    return {
      get actif() { return actif; },
      ajouter, remplacer,
      deposer: fichiers => (actif ? enchainer(fichiers) : remplacer(() => ctx.ouvrirTous(fichiers))),
    };
  }

  MPDS.pdfFusion = { creer };
})();
