// Module PDF — arrivée des fichiers : lecture et contrôle d'un PDF, textes d'erreur, glisser-déposer sur
// tout le module. Dépend de commun/coeur.js (MPDS) et commun/pdfjs.js (MPDS.pdfjs). Utilisé par visionneuse.js.
(() => {
  'use strict';
  const erreurPdfjs = err => {
    const n = err && err.name;
    if (n === 'PasswordException') return 'Ce PDF est protégé par mot de passe : non pris en charge pour l\'instant.';
    if (n === 'InvalidPDFException' || n === 'FormatError') return 'Ce PDF est corrompu ou illisible.';
    return 'Impossible d\'ouvrir ce PDF (' + ((err && err.message) || err) + ').';
  };
  const refus = texte => Object.assign(new Error(texte), { name: 'Refus' });   // texte déjà rédigé, nom du fichier compris

  // Texte d'erreur d'un fichier non lu ; avec `fichier`, préfixé de son nom (bilan de plusieurs fichiers)
  const raison = (err, fichier) => err.name === 'Refus' ? err.message
    : (fichier ? '« ' + fichier.name + ' » : ' : '') + erreurPdfjs(err);

  // Lit un fichier : vérifie qu'il s'agit d'un PDF, l'ouvre avec PDF.js (copie des octets : PDF.js
  // peut céder son tampon à son worker) et renvoie une source du modèle de pages.
  async function lire(fichier) {
    const ab = await fichier.arrayBuffer();
    if (!ab.byteLength) throw refus('« ' + fichier.name + ' » est vide.');
    if (!new TextDecoder('latin1').decode(ab.slice(0, 1024)).includes('%PDF-')) {
      throw refus('« ' + fichier.name + ' » n\'est pas un PDF.');
    }
    const tache = await MPDS.pdfjs.ouvrir(ab.slice(0));
    try { return { nom: fichier.name, doc: await tache.promise, octets: ab }; }
    catch (err) { tache.destroy().catch(() => {}); throw err; }   // sinon le worker PDF.js de la tâche reste en vie
  }

  // Glisser-déposer : compteur d'entrées (pas de clignotement quand le pointeur passe sur les enfants) ;
  // les miniatures qu'on réordonne ne comptent pas (pas de type « Files »). recevoir(fichiers) : dans l'ordre du dépôt.
  function brancher(module, recevoir) {
    let survols = 0;
    const fichiersGlisses = e => e.dataTransfer.types.includes('Files');
    module.addEventListener('dragenter', e => { if (!fichiersGlisses(e)) return; e.preventDefault(); survols++; module.classList.add('pdf-survol'); });
    module.addEventListener('dragleave', e => { if (fichiersGlisses(e) && --survols <= 0) { survols = 0; module.classList.remove('pdf-survol'); } });
    module.addEventListener('dragover', e => e.preventDefault());
    module.addEventListener('drop', e => {
      e.preventDefault(); survols = 0; module.classList.remove('pdf-survol');
      const fichiers = [...e.dataTransfer.files];
      if (fichiers.length) recevoir(fichiers);
    });
  }

  MPDS.pdfDepot = { brancher, lire, raison };
})();
