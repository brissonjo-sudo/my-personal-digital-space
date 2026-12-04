// Module Convertir — Markdown → document mis en forme : analyse par marked (lexer seul : chargé à la demande,
// vérifié par son empreinte), rendu en DOM par createElement pour l'aperçu mis en forme et l'impression (PDF).
// Aucun innerHTML : le HTML présent dans le Markdown est affiché comme du texte, jamais interprété.
// Liens : http, https et mailto seulement (javascript:, data:… restent du texte), comme cibleSure (partage.js).
// Publie MPDS.markdown.{ URL_LIB, jetons(md), texte(jeton), estSaut(jeton), lienSur(href), image(href, images),
//   dom(md, images), preparerImpression(md, images, titre), imprimer(md, images, titre) }.
(() => {
  'use strict';
  const URL_LIB = 'https://cdn.jsdelivr.net/npm/marked@18.2.0/lib/marked.umd.js';

  // En-tête YAML (option Obsidian) : ce sont des propriétés, pas du contenu ; reconnu à sa première ligne « clé: »
  // (un texte encadré de deux séparateurs --- reste du contenu)
  const sansEntete = md => md.replace(/^---\r?\n(?=[\w-]+[ \t]*:)[\s\S]*?\r?\n---\r?\n/, '');
  // Notes de bas de page (Convertir en produit depuis Word et ODT) : marked ne les connaît pas. Il prendrait
  // « [^1]: Ibid. » pour une définition de lien (jamais affichée) et « [^1] » pour un lien : les deux restent du texte.
  function notes(liste) {
    window.marked.walkTokens(liste, j => {
      if (j.type === 'link' && j.raw.startsWith('[^')) { j.type = 'text'; j.text = j.raw; delete j.tokens; }
    });
    return liste.map(j => j.type === 'def' && j.tag.startsWith('^')
      ? { type: 'paragraph', raw: j.raw, tokens: window.marked.Lexer.lexInline(j.raw.trim()) }
      : j.type === 'blockquote' ? { ...j, tokens: notes(j.tokens) } : j);
  }
  // Case à cocher d'une liste de tâches : marked la pose en bloc avant le texte ; replacée en tête de ce texte
  function cases(liste) {
    for (const j of liste) {
      if (j.type === 'list') {
        for (const item of j.items) {
          const [c, t] = item.tokens;
          if (c && c.type === 'checkbox' && t && t.tokens) { t.tokens.unshift(c); item.tokens.shift(); }
          cases(item.tokens);
        }
      } else if (j.type === 'blockquote') cases(j.tokens);
    }
    return liste;
  }
  async function jetons(md) {
    await MPDS.chargerScript(URL_LIB);
    // breaks : un retour simple (adresse, signature, OCR) reste un saut de ligne dans l'aperçu, le PDF et le Word
    return notes(cases(window.marked.lexer(sansEntete(md), { gfm: true, breaks: true })));
  }
  // <br> seul (saut de ligne d'une cellule de tableau, écrit ainsi par Convertir) : seul HTML rendu autrement qu'en texte
  const estSaut = j => j.type === 'html' && /^\s*<br\s*\/?>\s*$/i.test(j.text);

  // Entités nommées (&amp; &eacute;…) : marked ne décode que les numériques. Le parseur ne reçoit que l'entité.
  const entites = new Map();
  function decoder(t) {
    return t.replace(/&[a-zA-Z][a-zA-Z0-9]{1,31};/g, e => {
      if (!entites.has(e)) entites.set(e, new DOMParser().parseFromString('<p>' + e, 'text/html').body.textContent);
      return entites.get(e);
    });
  }
  // Texte affiché d'un jeton en ligne (texte, échappement, HTML brut montré tel quel)
  const texte = j => j.type === 'text' && !j.tokens ? decoder(j.text) : j.type === 'html' ? j.text : j.text || '';

  function lienSur(href) {
    try {
      const u = new URL(href);
      return ['http:', 'https:', 'mailto:'].includes(u.protocol) ? u.href : null;
    } catch { return null; }
  }

  // Image : fichier produit par la conversion (chemin relatif du Markdown) ou URL data: ; rien d'autre
  // (une image distante serait une requête vers un tiers, bloquée par la CSP). → { type, data } ou null
  function image(href, images = []) {
    const d = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(href || '');
    if (d) {
      try { return { type: d[1].toLowerCase(), data: Uint8Array.from(atob(d[2].replace(/\s/g, '')), c => c.charCodeAt(0)).buffer }; } catch { return null; }
    }
    let chemin = href || '';
    try { chemin = decodeURIComponent(chemin); } catch { /* chemin laissé tel quel */ }
    chemin = chemin.replace(/^\.\//, '');
    return images.find(i => i.chemin === chemin) || null;
  }

  const el = (nom, props, ...enfants) => {
    const e = Object.assign(document.createElement(nom), props);
    e.append(...enfants);
    return e;
  };

  function enLigne(liste, ctx) {
    const f = document.createDocumentFragment();
    for (const j of liste || []) {
      switch (j.type) {
        case 'strong': f.append(el('strong', {}, enLigne(j.tokens, ctx))); break;
        case 'em': f.append(el('em', {}, enLigne(j.tokens, ctx))); break;
        case 'del': f.append(el('del', {}, enLigne(j.tokens, ctx))); break;
        case 'codespan': f.append(el('code', { textContent: j.text })); break;
        case 'br': f.append(el('br')); break;
        case 'html': f.append(estSaut(j) ? el('br') : texte(j)); break;
        case 'link': {
          const href = lienSur(j.href), contenu = enLigne(j.tokens, ctx);
          f.append(href ? el('a', { href, rel: 'noopener noreferrer', target: '_blank' }, contenu) : contenu);
          break;
        }
        case 'image': {
          const img = image(j.href, ctx.images);
          if (img) {
            let url;
            const type = String(img.type || '').split(';')[0].trim().toLowerCase();
            // Liste blanche : seul un raster connu a un blob. Tout autre type (SVG, HTML…) aurait l'origine de l'appli
            // et exécuterait son script ouvert dans un onglet ; une URL data: a une origine opaque.
            if (/^image\/(png|jpeg|gif|webp|bmp|avif)$/.test(type)) {
              url = URL.createObjectURL(new Blob([img.data], { type }));
              ctx.urls.push(url);
            } else {
              const o = new Uint8Array(img.data);
              let b = '';
              for (let i = 0; i < o.length; i += 8192) b += String.fromCharCode.apply(null, o.subarray(i, i + 8192));
              url = 'data:' + (/^[a-z0-9.+\/-]+$/.test(type) ? type : 'application/octet-stream') + ';base64,' + btoa(b);
            }
            f.append(el('img', { src: url, alt: decoder(j.text || '') }));
          } else f.append(el('span', { className: 'md-image-absente', textContent: '[image : ' + decoder(j.text || j.href || '') + ']' }));
          break;
        }
        case 'checkbox': f.append(j.checked ? '☒ ' : '☐ '); break;
        default: f.append(j.tokens ? enLigne(j.tokens, ctx) : texte(j));
      }
    }
    return f;
  }

  function blocs(liste, ctx) {
    const f = document.createDocumentFragment();
    for (const j of liste || []) {
      switch (j.type) {
        case 'heading': f.append(el('h' + j.depth, {}, enLigne(j.tokens, ctx))); break;
        case 'paragraph': f.append(el('p', {}, enLigne(j.tokens, ctx))); break;
        case 'text': f.append(j.tokens ? enLigne(j.tokens, ctx) : decoder(j.text)); break;   // élément de liste serrée
        case 'code': f.append(el('pre', {}, el('code', { textContent: j.text }))); break;
        case 'blockquote': f.append(el('blockquote', {}, blocs(j.tokens, ctx))); break;
        case 'hr': f.append(el('hr')); break;
        case 'html': f.append(el('p', { className: 'md-html', textContent: j.text })); break;
        case 'list': {
          const l = el(j.ordered ? 'ol' : 'ul');
          if (j.ordered && j.start !== 1 && j.start !== '') l.start = Number(j.start);
          for (const item of j.items) l.append(el('li', {}, blocs(item.tokens, ctx)));
          f.append(l);
          break;
        }
        case 'table': {
          const cellule = (nom, c) => {
            const e = el(nom, {}, enLigne(c.tokens, ctx));
            if (c.align) e.style.textAlign = c.align;
            return e;
          };
          f.append(el('table', {},
            el('thead', {}, el('tr', {}, ...j.header.map(c => cellule('th', c)))),
            el('tbody', {}, ...j.rows.map(r => el('tr', {}, ...r.map(c => cellule('td', c)))))));
          break;
        }
        case 'space': case 'def': break;
        default: if (j.raw && j.raw.trim()) f.append(el('p', { textContent: j.raw }));
      }
    }
    return f;
  }

  // → { fragment, urls } ; l'appelant révoque les URLs blob: des images quand il n'en a plus besoin
  async function dom(md, images = []) {
    const ctx = { images, urls: [] };
    return { fragment: blocs(await jetons(md), ctx), urls: ctx.urls };
  }

  // Impression : le document seul, dans une zone ajoutée à <body> (convertir.css masque le reste à l'impression).
  // Le titre de la page devient le nom proposé pour le PDF. → fin() remet tout en place.
  async function preparerImpression(md, images, titre) {
    const { fragment, urls } = await dom(md, images);
    document.getElementById('mpds-impression')?.remove();
    const zone = el('div', { id: 'mpds-impression', className: 'md-doc' }, fragment);
    document.body.append(zone);
    document.documentElement.classList.add('mpds-imprime');
    const ancien = document.title;
    document.title = titre;
    await Promise.all([...zone.querySelectorAll('img')].map(i => i.decode().catch(() => {})));
    return function fin() {
      zone.remove();
      document.documentElement.classList.remove('mpds-imprime');
      document.title = ancien;
      urls.forEach(u => URL.revokeObjectURL(u));
    };
  }
  async function imprimer(md, images, titre) {
    const fin = await preparerImpression(md, images, titre);
    window.addEventListener('afterprint', fin, { once: true });
    window.print();
  }

  MPDS.markdown = { URL_LIB, jetons, texte, estSaut, lienSur, image, dom, preparerImpression, imprimer };
})();
