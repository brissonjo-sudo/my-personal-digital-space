// Module PDF — signets (sommaire intégré au PDF) dans le panneau Pages. Un signet mène à sa page, retrouvée dans
// le modèle (lecture.js : juste après suppression ou réordonnancement) ; un signet web s'ouvre comme un lien
// (http, https, mailto seulement). Plusieurs fichiers réunis : un sommaire par fichier, sous son nom. Seuls
// comptent les fichiers dont une page est encore dans le document. Le panneau reste masqué si aucun n'a de signets.
// Rien n'est stocké. Publie MPDS.pdfSignets.creer(ctx) → { maj (après toute action), vider }.
//   ctx = { modele, zone (<details>), liste (conteneur), suivre(source, dest) }
(() => {
  'use strict';

  function creer(ctx) {
    let jeton = 0, affiches = [];   // affiches : fichiers du dernier panneau construit

    // shortcut: arbre toujours déplié, sans repli par niveau ; à revoir si un sommaire très long gêne
    function arbre(source, items) {
      const ul = document.createElement('ul');
      for (const s of items) {
        const li = document.createElement('li');
        const url = s.url && MPDS.pdfLecture.adresse(s.url);
        let el;
        if (url) el = Object.assign(document.createElement('a'), { href: url, target: '_blank', rel: 'noopener noreferrer', title: url });
        else if (s.dest) {
          el = Object.assign(document.createElement('button'), { type: 'button' });
          el.addEventListener('click', () => ctx.suivre(source, s.dest));
        } else el = document.createElement('span');
        el.className = 'pdf-signet';
        el.textContent = (s.title || '').trim() || '(sans titre)';
        li.append(el);
        if (s.items && s.items.length) li.append(arbre(source, s.items));
        ul.append(li);
      }
      return ul;
    }

    // Aligne le panneau sur les fichiers qui ont encore des pages ; reconstruit seulement s'ils ont changé (le
    // défilement et le focus du panneau restent). Asynchrone ; seul le dernier appel aboutit.
    async function maj() {
      const sources = ctx.modele.sources.filter(s => ctx.modele.liste.some(p => p.source === s));
      if (sources.length === affiches.length && sources.every((s, i) => s === affiches[i])) return;
      affiches = sources;
      const mon = ++jeton;
      const sommaires = await Promise.all(sources.map(s => s.doc.getOutline().catch(() => null)));
      if (mon !== jeton) return;
      const avec = sources.map((s, i) => [s, sommaires[i]]).filter(([, o]) => o && o.length);
      if (sources.length === 1 && avec.length) ctx.liste.replaceChildren(arbre(...avec[0]));   // un seul fichier : pas de nom
      else {
        const ul = document.createElement('ul');
        for (const [s, o] of avec) {
          const li = document.createElement('li'), nom = document.createElement('span');
          nom.className = 'pdf-signets-fichier';
          nom.textContent = s.nom;
          li.append(nom, arbre(s, o));
          ul.append(li);
        }
        ctx.liste.replaceChildren(ul);
      }
      ctx.zone.hidden = !avec.length;
    }

    function vider() { jeton++; affiches = []; ctx.liste.replaceChildren(); ctx.zone.hidden = true; }

    return { maj, vider };
  }

  MPDS.pdfSignets = { creer };
})();
