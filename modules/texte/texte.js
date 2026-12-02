// Module Texte — interface : une zone de texte (collée, tapée ou ouverte depuis un .txt / .md), son compteur,
// et les outils d'outils.js : nettoyer, casse, lignes, rechercher et remplacer, comparer avec un autre texte.
// Chaque opération peut être annulée (« Annuler », jusqu'à 20 pas) tant que le texte n'a pas été retouché à la main.
// Rien n'est stocké : le texte reste en mémoire, le temps de la session.
(() => {
  'use strict';
  const ID = 'texte', MAX_OCTETS = 5 * 1024 * 1024, PAS_ANNULER = 20;
  const O = () => MPDS.texteOutils;
  const nombre = new Intl.NumberFormat('fr-FR');
  let q, pile = [], nomFichier = '', minuterie = 0;

  const el = (nom, props, ...enfants) => {
    const e = Object.assign(document.createElement(nom), props);
    e.append(...enfants);
    return e;
  };

  // Gabarit statique : aucune donnée de l'utilisateur
  const GABARIT = () => `
<div class="txt-module">
  <header class="txt-entete">
    <h1>Texte</h1>
    <p class="txt-intro">Compter, nettoyer, changer la casse, trier, rechercher et remplacer, comparer deux versions. Le texte reste sur votre appareil et n'est pas conservé.</p>
  </header>
  <div class="txt-barre">
    <button type="button" class="txt-btn" id="txt-ouvrir">${MPDS.icones.svg('ouvrir', 18)} Ouvrir un fichier</button>
    <button type="button" class="txt-btn" id="txt-copier">${MPDS.icones.svg('copier', 18)} Copier</button>
    <button type="button" class="txt-btn" id="txt-telecharger">${MPDS.icones.svg('telecharger', 18)} Télécharger</button>
    <button type="button" class="txt-btn" id="txt-annuler" disabled>${MPDS.icones.svg('annuler', 18)} Annuler</button>
    <button type="button" class="txt-btn" id="txt-effacer">${MPDS.icones.svg('supprimer', 18)} Effacer</button>
    <input type="file" id="txt-fichier" accept=".txt,.md,.markdown,.csv,.tsv,.log,text/plain" hidden>
  </div>
  <label class="sr-seul" for="txt-source">Texte</label>
  <textarea id="txt-source" class="txt-zone" rows="14" spellcheck="false" placeholder="Collez ou tapez votre texte ici, ou ouvrez un fichier .txt ou .md."></textarea>
  <p class="txt-compteur" id="txt-compteur"></p>
  <p class="txt-etat" id="txt-etat" role="status" aria-live="polite"></p>
  <div class="txt-outils">
    <fieldset class="txt-groupe"><legend>Nettoyer</legend>
      <label><input type="checkbox" id="txt-n-lignes"> Recoller les lignes coupées (copie d'un PDF), césures retirées</label>
      <label><input type="checkbox" id="txt-n-espaces" checked> Espaces en double</label>
      <label><input type="checkbox" id="txt-n-vides" checked> Lignes vides en trop</label>
      <label><input type="checkbox" id="txt-n-insecables"> Espaces insécables françaises (avant ; : ! ? », après «)</label>
      <button type="button" class="txt-btn txt-btn-primaire" id="txt-nettoyer">Nettoyer</button>
    </fieldset>
    <fieldset class="txt-groupe"><legend>Casse</legend>
      <div class="txt-rangee">
        <button type="button" class="txt-btn" data-casse="majuscules">MAJUSCULES</button>
        <button type="button" class="txt-btn" data-casse="minuscules">minuscules</button>
        <button type="button" class="txt-btn" data-casse="phrase">Début de phrase</button>
        <button type="button" class="txt-btn" data-casse="titre">Chaque Mot</button>
      </div>
    </fieldset>
    <fieldset class="txt-groupe"><legend>Lignes</legend>
      <div class="txt-rangee">
        <button type="button" class="txt-btn" data-lignes="trier">Trier (A → Z)</button>
        <button type="button" class="txt-btn" data-lignes="dedoublonner">Retirer les doublons</button>
        <button type="button" class="txt-btn" data-lignes="inverser">Inverser l'ordre</button>
      </div>
    </fieldset>
    <fieldset class="txt-groupe"><legend>Rechercher et remplacer</legend>
      <label class="txt-champ">Rechercher <input type="text" id="txt-motif" autocomplete="off" spellcheck="false"></label>
      <label class="txt-champ">Remplacer par <input type="text" id="txt-par" autocomplete="off" spellcheck="false"></label>
      <label><input type="checkbox" id="txt-casse"> Respecter majuscules et minuscules</label>
      <label><input type="checkbox" id="txt-regex"> <span>Expression régulière <span class="txt-aide">(^ et $ : début et fin de ligne ; $1, $&lt;nom&gt; dans le remplacement)</span></span></label>
      <button type="button" class="txt-btn txt-btn-primaire" id="txt-remplacer">Tout remplacer</button>
    </fieldset>
    <fieldset class="txt-groupe txt-groupe-large"><legend>Comparer avec une autre version</legend>
      <label class="sr-seul" for="txt-autre">Autre version du texte</label>
      <textarea id="txt-autre" class="txt-zone" rows="6" spellcheck="false" placeholder="Collez ici l'autre version : les différences avec le texte ci-dessus s'affichent mot à mot."></textarea>
      <button type="button" class="txt-btn txt-btn-primaire" id="txt-comparer">Comparer</button>
      <div class="txt-diff" id="txt-diff" tabindex="0" hidden aria-label="Différences"></div>
    </fieldset>
  </div>
</div>`;

  function message(t, erreur) {
    q.etat.textContent = t;
    q.etat.classList.toggle('txt-erreur', !!erreur);
  }

  function majCompteur() {
    clearTimeout(minuterie);
    const c = O().compter(q.source.value), n = x => nombre.format(x);
    const lecture = c.mots === 0 ? '' : c.minutes < 1 ? ' · lecture : moins d\'une minute' : ` · lecture : ${n(Math.round(c.minutes))} min`;
    q.compteur.textContent = `${n(c.caracteres)} caractères (${n(c.sansEspaces)} sans espaces) · ${n(c.mots)} mots · ${n(c.lignes)} lignes · ${n(c.paragraphes)} paragraphes${lecture}`;
  }

  // Remplace le texte par le résultat d'une opération, annulable
  function appliquer(nouveau, texteMessage) {
    if (nouveau === q.source.value) { message('Aucun changement.'); return; }
    pile.push(q.source.value);
    if (pile.length > PAS_ANNULER) pile.shift();
    q.source.value = nouveau;
    q.annuler.disabled = false;
    majCompteur();
    message(texteMessage);
  }

  const MODIFIE = 'Texte ou réglages modifiés pendant le calcul : relancez.';

  // Opération longue (worker) : boutons désactivés pendant le calcul ; l'erreur est affichée, jamais levée
  async function enWorker(bouton, travail) {
    bouton.disabled = true;
    try { await travail(); } catch (err) { message(err.message.charAt(0).toUpperCase() + err.message.slice(1), true); } finally { bouton.disabled = false; }
  }

  async function ouvrir(fichier) {
    if (fichier.size > MAX_OCTETS) { message(`« ${fichier.name} » dépasse 5 Mo : trop long pour être modifié ici.`, true); return; }
    const texte = detecterEtDecoder(await fichier.arrayBuffer());   // modules/convertir/partage.js : UTF-8, UTF-16, Windows-1252
    nomFichier = fichier.name;
    appliquer(texte, `« ${fichier.name} » ouvert.`);
  }

  async function copier() {
    try { await navigator.clipboard.writeText(q.source.value); message('Texte copié.'); return; } catch { /* repli ci-dessous */ }
    q.source.select();
    message(document.execCommand('copy') ? 'Texte copié.' : 'Copie refusée par le navigateur : sélectionnez le texte et copiez-le (Ctrl+C).', true);
  }

  function telecharger() {
    const ext = /\.(md|markdown|txt)$/i.exec(nomFichier), nom = (nomFichier ? nomFichier.replace(/\.[^.]+$/, '') : 'texte') + (ext ? ext[0] : '.txt');
    const url = URL.createObjectURL(new Blob([q.source.value], { type: 'text/plain;charset=utf-8' }));
    el('a', { href: url, download: nom }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    message(`« ${nom} » téléchargé.`);
  }

  async function comparer() {
    const a = q.source.value, b = q.autre.value;
    const ops = await O().executer('difference', [a, b]);
    if (q.source.value !== a || q.autre.value !== b) { message('Texte modifié pendant la comparaison : relancez.', true); return; }   // la comparaison ne serait plus celle des textes affichés
    const ajouts = ops.filter(o => o[0] === '+').length, retraits = ops.filter(o => o[0] === '-').length;
    q.diff.replaceChildren(...ops.map(([op, s]) => op === '=' ? document.createTextNode(s) : el(op === '+' ? 'ins' : 'del', { textContent: s })));
    q.diff.hidden = false;
    message(ajouts + retraits ? `${ajouts} ajout(s), ${retraits} retrait(s) : ajouts soulignés en vert, retraits barrés en rouge.` : 'Les deux textes sont identiques.');
  }

  function monter(module) {
    module.innerHTML = GABARIT();   // gabarit constant, sans donnée
    const $ = id => module.querySelector('#txt-' + id);
    q = { source: $('source'), autre: $('autre'), compteur: $('compteur'), etat: $('etat'), annuler: $('annuler'), diff: $('diff'), fichier: $('fichier') };
    majCompteur();
    // retouche à la main : l'annulation ne doit pas effacer ce qui vient d'être tapé
    q.source.addEventListener('input', () => {
      pile = []; q.annuler.disabled = true;
      clearTimeout(minuterie);
      minuterie = setTimeout(majCompteur, q.source.value.length > 1e5 ? 400 : 60);
    });
    $('ouvrir').addEventListener('click', () => q.fichier.click());
    q.fichier.addEventListener('change', () => { if (q.fichier.files[0]) ouvrir(q.fichier.files[0]); q.fichier.value = ''; });
    $('copier').addEventListener('click', copier);
    $('telecharger').addEventListener('click', telecharger);
    q.annuler.addEventListener('click', () => {
      if (!pile.length) return;
      q.source.value = pile.pop();
      q.annuler.disabled = !pile.length;
      majCompteur();
      message('Opération annulée.');
    });
    $('effacer').addEventListener('click', () => appliquer('', 'Texte effacé (« Annuler » le rétablit).'));
    $('nettoyer').addEventListener('click', () => {
      const o = { lignes: $('n-lignes').checked, espaces: $('n-espaces').checked, vides: $('n-vides').checked, insecables: $('n-insecables').checked };
      appliquer(O().nettoyer(q.source.value, o), 'Texte nettoyé.');
    });
    for (const b of module.querySelectorAll('[data-casse]')) {
      b.addEventListener('click', () => appliquer(O().casse(q.source.value, b.dataset.casse), 'Casse modifiée.'));
    }
    for (const b of module.querySelectorAll('[data-lignes]')) {
      b.addEventListener('click', () => {
        const r = O().lignes(q.source.value, b.dataset.lignes);
        appliquer(r.texte, b.dataset.lignes === 'dedoublonner' ? `${nombre.format(r.retirees)} ligne(s) en double retirée(s).` : 'Lignes réordonnées.');
      });
    }
    $('remplacer').addEventListener('click', e => enWorker(e.currentTarget, async () => {
      const entrees = () => [q.source.value, $('motif').value, $('par').value, $('regex').checked, $('casse').checked];
      const avant = entrees();
      const r = await O().executer('remplacer', [avant[0], avant[1], avant[2], { regex: avant[3], casse: avant[4] }]);
      if (entrees().some((v, i) => v !== avant[i])) { message(MODIFIE, true); return; }   // texte ou réglage retouché pendant le calcul : résultat périmé
      if (!r.n) message('Aucune occurrence trouvée.'); else appliquer(r.texte, `${nombre.format(r.n)} remplacement(s).`);
    }));
    $('comparer').addEventListener('click', e => enWorker(e.currentTarget, comparer));
    // dépôt d'un fichier texte sur la zone
    q.source.addEventListener('dragover', e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); });
    q.source.addEventListener('drop', e => { if (e.dataTransfer.files[0]) { e.preventDefault(); ouvrir(e.dataTransfer.files[0]); } });
  }

  MPDS.enregistrer({ id: ID, titre: 'Texte', icone: 'texte', monter, demonter() {}, surFichier: f => ouvrir(f) });
})();
