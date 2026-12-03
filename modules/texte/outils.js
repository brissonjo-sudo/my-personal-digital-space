// Module Texte — outils, en fonctions pures (aucun DOM) : compter, nettoyer, changer la casse, traiter les
// lignes, rechercher et remplacer, comparer deux textes mot à mot. Rechercher/remplacer et comparer tournent
// dans un worker interrompu au bout de quelques secondes : une expression régulière pathologique ou deux
// textes très différents ne peuvent pas figer la page (et faire perdre le texte saisi).
// Publie MPDS.texteOutils.{ compter, nettoyer, casse, lignes, remplacer, difference, executer }.
(() => {
  'use strict';
  const INSECABLE = String.fromCharCode(0xA0), FINE = String.fromCharCode(0x202F);
  const MOT = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;   // « l'état », « porte-monnaie » : un mot

  function compter(t) {
    const mots = (t.match(MOT) || []).length;
    const graphemes = typeof Intl.Segmenter === 'function' && t.length <= 2e6
      ? [...new Intl.Segmenter('fr', { granularity: 'grapheme' }).segment(t)].length : [...t].length;
    return {
      caracteres: graphemes,
      sansEspaces: graphemes - (t.match(/\s/g) || []).length,
      mots,
      lignes: t ? t.split('\n').length : 0,
      paragraphes: t.split(/\n\s*\n/).filter(p => p.trim()).length,
      minutes: mots / 230,   // lecture silencieuse d'un adulte, en français
    };
  }

  // Les trois traitements suivants remplacent des expressions régulières quadratiques sur de longues suites
  // d'espaces ou de lignes vides (40 000 lignes : plusieurs secondes, page figée) ; même résultat, en temps linéaire.
  const BLANC = /\s/;
  const sansFinEspaces = s => {   // = s.replace(/[ \t]+$/, '')
    let i = s.length;
    while (i > 0 && (s[i - 1] === ' ' || s[i - 1] === '\t')) i--;
    return s.slice(0, i);
  };
  const finVide = s => {   // = s.replace(/\n\s*$/, '\n') : le premier saut de ligne de la fin blanche, et tout ce qui suit, deviennent « \n »
    let i = s.length;
    while (i > 0 && BLANC.test(s[i - 1])) i--;
    const j = s.indexOf('\n', i);
    return j < 0 ? s : s.slice(0, j) + '\n';
  };
  // = bas.replace(/(^\s*|[.!?…]\s+|\n\s*)(\p{L})/gu, majuscule) : la première lettre qui suit une suite de blancs
  // passe en majuscule au début du texte, après « . ! ? … » et un blanc, ou après un saut de ligne
  const phrase = bas => {
    const morceaux = [];
    let i = 0, copie = 0;
    while (i < bas.length) {
      let j = i, saut = false;
      while (j < bas.length && BLANC.test(bas[j])) { if (bas[j] === '\n') saut = true; j++; }
      if (j === bas.length) break;
      const c = String.fromCodePoint(bas.codePointAt(j));
      if (/^\p{L}$/u.test(c) && (i === 0 || saut || (j > i && '.!?…'.includes(bas[i - 1])))) {
        morceaux.push(bas.slice(copie, j), c.toLocaleUpperCase('fr'));
        copie = j + c.length;
      }
      i = j + c.length;
    }
    morceaux.push(bas.slice(copie));
    return morceaux.join('');
  };

  // o = { lignes, espaces, vides, insecables } ; chaque option est indépendante
  const PUCE = /^\s*([-•*–]|\d+[.)])\s/;
  function nettoyer(t, o) {
    t = t.replace(/\r\n?/g, '\n');
    if (o.lignes) {
      // Copie d'un PDF : lignes d'un même paragraphe recollées, césure retirée devant une minuscule.
      // Les paragraphes (ligne vide) et les éléments de liste restent séparés.
      // Morceaux assemblés à la fin : recoller en allongeant une chaîne serait quadratique (texte de 1 Mo)
      t = t.split(/\n[ \t]*\n/).map(p => {
        const sorties = [];
        for (const l of p.split('\n')) {
          const cur = sorties[sorties.length - 1];
          if (!cur || PUCE.test(l)) { sorties.push([l]); continue; }
          const k = cur.length - 1, prec = cur[k];
          if (/\p{L}-$/u.test(prec) && /^\s*\p{Ll}/u.test(l)) { cur[k] = prec.slice(0, -1); cur.push(l.trimStart()); }
          else { cur[k] = sansFinEspaces(prec); cur.push(' ' + l.trimStart()); }
        }
        return sorties.map(c => c.join('')).join('\n');
      }).join('\n\n');
    }
    if (o.espaces) t = t.replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+$/gm, '');
    if (o.vides) t = finVide(t.replace(/\n[ \t]*(\n[ \t]*)+\n/g, '\n\n').replace(/^\s*\n/, ''));
    if (o.insecables) {
      // Seulement les espaces déjà présentes : « 10:30 » et « https:// » restent intacts
      t = t.replace(/ ([;!?])/g, FINE + '$1').replace(/ ([:»])/g, INSECABLE + '$1').replace(/« /g, '«' + INSECABLE);
    }
    return t;
  }

  function casse(t, mode) {
    const bas = t.toLocaleLowerCase('fr');
    if (mode === 'majuscules') return t.toLocaleUpperCase('fr');
    if (mode === 'minuscules') return bas;
    const maj = (m, avant, l) => avant + l.toLocaleUpperCase('fr');
    if (mode === 'phrase') return phrase(bas);
    return bas.replace(/(^|[\s\-'’«"(\[/])(\p{L})/gu, maj);   // titre : chaque mot
  }

  // → { texte, retirees }
  function lignes(t, mode) {
    t = t.replace(/\r\n?/g, '\n');
    const fin = t.endsWith('\n') ? '\n' : '', l = (fin ? t.slice(0, -1) : t).split('\n');   // saut final mis de côté
    if (mode === 'trier') return { texte: l.sort(new Intl.Collator('fr', { numeric: true, sensitivity: 'base' }).compare).join('\n') + fin, retirees: 0 };
    if (mode === 'inverser') return { texte: l.reverse().join('\n') + fin, retirees: 0 };
    const vues = new Set(), gardees = l.filter(x => !vues.has(x) && vues.add(x));
    return { texte: gardees.join('\n') + fin, retirees: l.length - gardees.length };
  }

  // ---- Exécutées dans le worker : fonctions AUTONOMES (recopiées par toString, aucune variable extérieure) ----

  // o = { regex, casse } → { texte, n } ; expression invalide : exception au message clair
  function remplacer(t, motif, par, o) {
    if (!motif) throw new Error('indiquez le texte à rechercher.');
    let re;
    try {
      re = new RegExp(o.regex ? motif : motif.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gmu' + (o.casse ? '' : 'i'));
    } catch (err) { throw new Error('expression régulière invalide (' + err.message + ').'); }
    // remplacement natif : $1, $<nom>, $$, $& ; un $n sans groupe reste tel quel. Texte littéral : « $1 » reste « $1 »
    const n = (t.match(re) || []).length;
    return { texte: n ? t.replace(re, o.regex ? par : () => par) : t, n };
  }

  // Différence mot à mot (algorithme de Myers, mots et espaces comme unités) → [[op, texte]…], op ∈ '=', '-', '+'.
  // Préfixe et suffixe communs retirés d'abord ; au-delà de MAX modifications : exception (textes trop différents).
  function difference(a, b) {
    const MAX = 2000, morceaux = t => t.match(/\s+|[^\s]+/g) || [];
    const A0 = morceaux(a), B0 = morceaux(b);
    let debut = 0, fa = A0.length, fb = B0.length;
    while (debut < fa && debut < fb && A0[debut] === B0[debut]) debut++;
    while (fa > debut && fb > debut && A0[fa - 1] === B0[fb - 1]) { fa--; fb--; }
    const A = A0.slice(debut, fa), B = B0.slice(debut, fb), n = A.length, m = B.length;
    const off = MAX + 1, V = new Int32Array(2 * MAX + 3), trace = [];
    let fin = -1;
    boucle: for (let d = 0; d <= MAX; d++) {
      trace.push(V.slice(off - d - 1, off + d + 2));   // état avant l'étape d, clés -d-1 … d+1
      for (let k = -d; k <= d; k += 2) {
        let x = k === -d || (k !== d && V[off + k - 1] < V[off + k + 1]) ? V[off + k + 1] : V[off + k - 1] + 1, y = x - k;
        while (x < n && y < m && A[x] === B[y]) { x++; y++; }
        V[off + k] = x;
        if (x >= n && y >= m) { fin = d; break boucle; }
      }
    }
    if (fin < 0) throw new Error('textes trop différents pour une comparaison mot à mot (plus de ' + MAX + ' modifications).');
    const ops = [];
    let x = n, y = m;
    for (let d = fin; d > 0; d--) {
      const lire = k => trace[d][k + d + 1], k = x - y;
      const pk = k === -d || (k !== d && lire(k - 1) < lire(k + 1)) ? k + 1 : k - 1, px = lire(pk), py = px - pk;
      while (x > px && y > py) { ops.push(['=', A[--x]]); y--; }
      if (x === px) ops.push(['+', B[--y]]); else ops.push(['-', A[--x]]);
    }
    while (x > 0) { ops.push(['=', A[--x]]); y--; }
    ops.reverse();
    const tout = [...A0.slice(0, debut).map(s => ['=', s]), ...ops, ...A0.slice(fa).map(s => ['=', s])], fusion = [];
    for (const [op, s] of tout) {
      if (fusion.length && fusion[fusion.length - 1][0] === op) fusion[fusion.length - 1][1] += s; else fusion.push([op, s]);
    }
    return fusion;
  }

  // Lance remplacer ou difference dans un worker neuf (blob:, autorisé par la CSP) ; interrompu après `delai` ms
  const SOURCE = remplacer.toString() + '\n' + difference.toString() + '\n'
    + 'const F = { remplacer, difference };\n'
    + 'self.onmessage = e => { try { self.postMessage({ ok: true, r: F[e.data.f](...e.data.args) }); }'
    + ' catch (err) { self.postMessage({ ok: false, message: err.message }); } };';
  function executer(f, args, delai = 5000) {
    const url = URL.createObjectURL(new Blob([SOURCE], { type: 'text/javascript' }));
    const w = new Worker(url);
    return new Promise((ok, ko) => {
      const fin = () => { clearTimeout(minuterie); w.terminate(); URL.revokeObjectURL(url); };
      const minuterie = setTimeout(() => { fin(); ko(new Error('opération interrompue au bout de ' + delai / 1000 + ' s (expression trop coûteuse ou texte trop long).')); }, delai);
      w.onmessage = e => { fin(); e.data.ok ? ok(e.data.r) : ko(new Error(e.data.message)); };
      w.onerror = e => { e.preventDefault(); fin(); ko(new Error(e.message || 'erreur du worker')); };
      w.postMessage({ f, args });
    });
  }

  MPDS.texteOutils = { compter, nettoyer, casse, lignes, remplacer, difference, executer };
})();
