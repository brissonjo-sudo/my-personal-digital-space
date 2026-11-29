// Module PDF — glisser-déposer de fichiers sur tout le module. Compteur d'entrées : pas de
// clignotement quand le pointeur passe sur les enfants ; les miniatures qu'on réordonne ne
// comptent pas (pas de type « Files »). Dépend de commun/coeur.js (MPDS). Utilisé par visionneuse.js.
(() => {
  'use strict';
  // recevoir(fichiers) : tableau des fichiers déposés, dans l'ordre du dépôt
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

  MPDS.pdfDepot = { brancher };
})();
