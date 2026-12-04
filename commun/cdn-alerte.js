// Avertissement console quand la balise <script> d'une bibliothèque CDN échoue (fichier absent, ou
// empreinte SRI refusée). Remplace des attributs onerror=, interdits sans 'unsafe-inline' en script-src.
// L'événement error d'un <script> ne remonte pas : écoute en phase de capture. Script classique, sans
// defer, chargé avant les balises CDN (file:// compris). Le nom affiché vient de l'attribut data-nom.
window.addEventListener('error', e => {
  const s = e.target;
  if (s && s.tagName === 'SCRIPT' && s.dataset.nom) console.warn(`CDN : ${s.dataset.nom} introuvable ou altéré`);
}, true);
