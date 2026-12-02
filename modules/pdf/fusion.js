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
    // premier s'ouvre s'y ajoute au lieu de l'annuler). Chacune a un numéro. Un remplacement du document (remplacer)
    // en cours fait attendre toutes les arrivées ; s'il aboutit (ou Fermer), celles arrivées AVANT lui sont abandonnées
    // (seuil), celles d'après s'ajoutent au nouveau document ; refusé ou raté, il ne touche à aucune.
    let arrivees = Promise.resolve(), numero = 0, seuil = 0;
    const remplacements = new Set();
    function enchainer(fichiers) {
      const k = ++numero;
      arrivees = arrivees.then(async () => {
        while (remplacements.size) await Promise.all(remplacements);   // un remplacement lancé pendant l'attente compte aussi
        if (k <= seuil) return null;
        return modele.liste.length ? ajouter(fichiers) : ctx.ouvrirTous(fichiers);
      }).catch(messageErreur);
    }
    // ouvrir(abandonner) : doit appeler abandonner() au moment où le document est effectivement remplacé ou fermé
    function remplacer(ouvrir) {
      const avant = numero;
      const p = ouvrir(() => { seuil = Math.max(seuil, avant); });
      const fin = p.catch(() => {}).then(() => remplacements.delete(fin));   // l'erreur va à l'appelant ; la chaîne continue
      remplacements.add(fin);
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
      deposer: fichiers => (actif ? enchainer(fichiers) : remplacer(a => ctx.ouvrirTous(fichiers, a))),
    };
  }

  MPDS.pdfFusion = { creer };
})();
