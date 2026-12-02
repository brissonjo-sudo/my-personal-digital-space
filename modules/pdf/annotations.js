// Module PDF — annotations : modèle et pile d'annulation (une par document). Les annotations sont
// rattachées à l'entrée de page du modèle (page.annots) : elles suivent la page quand on la déplace,
// la pivote ou la supprime. Coordonnées en POINTS PDF (espace utilisateur, voir coordonnees.js) :
//   surlig : { type, x, y, w, h (coin bas-gauche, w/h > 0), couleur '#rrggbb', opacite 0–1 }
//   texte  : { type, x, y (début de la ligne de base), texte, police (clé de StandardFonts), taille,
//              couleur, angle (sens de lecture, degrés anti-horaires : celui de la rotation affichée) }
//   dessin : { type, pts [[x, y], …], couleur, epaisseur }
//   signature : { type, x, y (coin bas-gauche), w, h, png (data URL), angle } ; tampon : voir tampons.js (même repère, + w, h, taille, incl)
//   caviar : { type, x, y, w, h } (comme surlig) : zone noircie ; la page qui en porte devient une image à l'export (trame.js)
// Publie MPDS.pdfAnnotations.creer(modele, surChangement(page)).
(() => {
  'use strict';

  function creer(modele, surChangement) {
    // commandes : { op: 'ajout'|'suppr'|'dep', page, a, i | avant, apres } ; lot : { op: 'lot', page (la 1re), cmds }
    let faits = [], defaits = [], suivant = 0;
    const vivante = c => c.op === 'lot' ? c.cmds.some(vivante) : modele.liste.includes(c.page);

    // sens > 0 : exécuter la commande ; sens < 0 : la défaire
    function appliquer(c, sens) {
      if (c.op === 'lot') { for (const x of sens > 0 ? c.cmds : c.cmds.slice().reverse()) appliquer(x, sens); return; }
      const liste = c.page.annots;
      if (c.op === 'dep') { Object.assign(c.a, sens > 0 ? c.apres : c.avant); return; }
      if ((c.op === 'ajout') === (sens > 0)) liste.splice(Math.min(c.i, liste.length), 0, c.a);
      else { const i = liste.indexOf(c.a); if (i >= 0) liste.splice(i, 1); }
    }
    function terminer(c) { modele.marquerModifie(); surChangement(c.page); }
    function faire(c) { appliquer(c, 1); faits.push(c); defaits = []; terminer(c); }

    // Rejoue la dernière commande dont la page existe encore (une page supprimée est ignorée)
    function rejouer(de, vers, sens) {
      let c;
      do c = de.pop(); while (c && !vivante(c));
      if (!c) return false;
      appliquer(c, sens); vers.push(c); terminer(c);
      return true;
    }

    return {
      ajouter(page, a) { a.id = ++suivant; faire({ op: 'ajout', page, a, i: page.annots.length }); return a; },
      // Plusieurs ajouts (pages éventuellement différentes), annulés d'un seul coup ; entrees : [[page, a], …]
      ajouterLot(entrees) {
        if (!entrees.length) return;
        const cmds = entrees.map(([page, a]) => { a.id = ++suivant; return { op: 'ajout', page, a, i: Infinity }; });
        faire({ op: 'lot', page: cmds[0].page, cmds });
      },
      supprimer(page, a) { const i = page.annots.indexOf(a); if (i >= 0) faire({ op: 'suppr', page, a, i }); },
      // avant/apres : géométrie ({ x, y } ou { pts }) ; l'annotation vient d'être déplacée en direct
      deplacer(page, a, avant, apres) { faire({ op: 'dep', page, a, avant, apres }); },
      annuler: () => rejouer(faits, defaits, -1),
      retablir: () => rejouer(defaits, faits, 1),
      peutAnnuler: () => faits.some(vivante),
      peutRetablir: () => defaits.some(vivante),
      vider() { faits = []; defaits = []; },
      // Page retirée : ses commandes ne seront jamais rejouées ; on les oublie pour ne pas retenir son fichier
      purger() {
        for (const pile of [faits, defaits]) {
          for (const c of pile) if (c.op === 'lot') {
            c.cmds = c.cmds.filter(vivante);
            if (c.cmds.length) c.page = c.cmds[0].page;   // la tête du lot ne doit pas retenir une page supprimée
          }
          pile.splice(0, pile.length, ...pile.filter(vivante));
        }
      },
    };
  }

  MPDS.pdfAnnotations = { creer };
})();
