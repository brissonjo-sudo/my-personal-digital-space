// Module Convertir — Markdown → Word (.docx), écrit à la main avec JSZip (aucune bibliothèque de plus) :
// jetons de marked (markdown-dom.js) → WordprocessingML. Titres 1 à 6, gras, italique, barré, code, listes
// imbriquées (chaque liste numérotée repart de son premier numéro), tableaux, liens, citations, séparateurs,
// images intégrées (PNG, JPEG, GIF ; les autres formats lisibles par le navigateur passent en PNG).
// Aucune métadonnée (auteur, dates) n'est écrite. Parties fixes (styles, numérotation) : word-parties.js.
// Publie MPDS.versWord.{ xml(texte), docx(md, images) → Promise<Blob> }.
(() => {
  'use strict';
  const LARGEUR = 9070;                     // largeur utile A4, marges 2,5 cm (twips)
  const EMU_MAX = LARGEUR * 635;            // la même, en EMU (1 twip = 635 EMU)

  // Caractères interdits en XML 1.0 (contrôles, surrogats isolés) : retirés, sinon Word refuse le fichier
  // (une paire de surrogats valide est gardée ; sans lookbehind, pour les Safari anciens)
  const INTERDITS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g;
  const xml = s => String(s).replace(INTERDITS, c => c.length === 2 ? c : '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  // Run de texte ; f = { b, i, s, code, lien }. Ordre des enfants de rPr imposé par le schéma.
  function run(t, f = {}) {
    const pr = (f.lien ? '<w:rStyle w:val="Hyperlink"/>' : f.code ? '<w:rStyle w:val="CodeCar"/>' : '')
      + (f.b ? '<w:b/>' : '') + (f.i ? '<w:i/>' : '') + (f.s ? '<w:strike/>' : '');
    const corps = String(t).replace(/\n/g, ' ').split('\t').map(m => m && '<w:t xml:space="preserve">' + xml(m) + '</w:t>').join('<w:tab/>');
    return corps ? '<w:r>' + (pr && '<w:rPr>' + pr + '</w:rPr>') + corps + '</w:r>' : '';
  }

  // p = { style, num: [numId, niveau], ind, bordure, jc } ; ordre des enfants de pPr imposé par le schéma
  function para(runs, p = {}) {
    const pr = (p.style ? `<w:pStyle w:val="${p.style}"/>` : '') + (p.num ? `<w:numPr><w:ilvl w:val="${p.num[1]}"/><w:numId w:val="${p.num[0]}"/></w:numPr>` : '')
      + (p.bordure ? '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="auto"/></w:pBdr>' : '')
      + (p.ind ? `<w:ind w:left="${p.ind}"/>` : '') + (p.jc ? `<w:jc w:val="${p.jc}"/>` : '');
    return '<w:p>' + (pr && '<w:pPr>' + pr + '</w:pPr>') + runs + '</w:p>';
  }

  // Nature réelle de l'image (octets), pas son extension
  function nature(o) {
    const b = new Uint8Array(o, 0, Math.min(8, o.byteLength));
    if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47) return 'png';
    if (b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return 'jpeg';
    if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return 'gif';
    return null;
  }

  function creerContexte(images) {
    const ctx = { images, rels: [], medias: [], nums: [], idDessin: 0, cache: new Map() };
    ctx.rel = (type, cible, externe) => {
      const id = 'rId' + (ctx.rels.length + 10);
      ctx.rels.push(`<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${xml(cible)}"${externe ? ' TargetMode="External"' : ''}/>`);
      return id;
    };
    return ctx;
  }

  // Image → run <w:drawing>, ou null si elle n'est pas lisible
  async function dessin(href, alt, ctx) {
    const img = MPDS.markdown.image(href, ctx.images);
    if (!img) return null;
    if (!ctx.cache.has(img)) {
      ctx.cache.set(img, (async () => {
        let bmp;
        try { bmp = await createImageBitmap(new Blob([img.data], { type: img.type || '' })); } catch { return null; }
        let ext = nature(img.data), data = img.data;
        if (!ext) {   // WebP, BMP… : réencodés en PNG, lu partout par Word
          const cv = Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height });
          cv.getContext('2d').drawImage(bmp, 0, 0);
          data = await (await new Promise(ok => cv.toBlob(ok, 'image/png'))).arrayBuffer();
          ext = 'png';
        }
        const nom = 'image' + (ctx.medias.length + 1) + '.' + ext;
        ctx.medias.push({ nom, data });
        const r = { id: ctx.rel('image', 'media/' + nom), l: bmp.width * 9525, h: bmp.height * 9525 };
        bmp.close();
        return r;
      })());
    }
    const m = await ctx.cache.get(img);
    if (!m) return null;
    const k = Math.min(1, EMU_MAX / m.l), cx = Math.round(m.l * k), cy = Math.round(m.h * k), n = ++ctx.idDessin;
    return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/>`
      + `<wp:docPr id="${n}" name="Image ${n}" descr="${xml(alt)}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">`
      + '<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">'
      + `<pic:nvPicPr><pic:cNvPr id="${n}" name="Image ${n}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${m.id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>`
      + `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
  }

  async function enLigne(liste, ctx, f = {}) {
    let s = '';
    for (const j of liste || []) {
      switch (j.type) {
        case 'strong': s += await enLigne(j.tokens, ctx, { ...f, b: true }); break;
        case 'em': s += await enLigne(j.tokens, ctx, { ...f, i: true }); break;
        case 'del': s += await enLigne(j.tokens, ctx, { ...f, s: true }); break;
        case 'codespan': s += run(j.text, { ...f, code: true }); break;
        case 'br': s += '<w:r><w:br/></w:r>'; break;
        case 'html': s += MPDS.markdown.estSaut(j) ? '<w:r><w:br/></w:r>' : run(MPDS.markdown.texte(j), f); break;
        case 'link': {
          const href = MPDS.markdown.lienSur(j.href), contenu = await enLigne(j.tokens, ctx, href ? { ...f, lien: true } : f);
          s += href ? `<w:hyperlink r:id="${ctx.rel('hyperlink', href, true)}" w:history="1">${contenu}</w:hyperlink>` : contenu;
          break;
        }
        case 'image': {
          const alt = MPDS.markdown.texte({ type: 'text', text: j.text || '' });
          s += (await dessin(j.href, alt, ctx)) || run('[image : ' + (alt || j.href || '') + ']', { ...f, i: true });
          break;
        }
        case 'checkbox': s += run(j.checked ? '☒ ' : '☐ ', f); break;
        default: s += j.tokens ? await enLigne(j.tokens, ctx, f) : run(MPDS.markdown.texte(j), f);
      }
    }
    return s;
  }

  // Nouvelle numérotation (w:num) : chaque liste numérotée repart de son premier numéro
  function numero(ctx, ordonnee, niveau, debut) {
    if (!ordonnee) return 1;   // puces : une seule numérotation partagée
    const id = ctx.nums.length + 2;
    ctx.nums.push(`<w:num w:numId="${id}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="${niveau}"><w:startOverride w:val="${debut}"/></w:lvlOverride></w:num>`);
    return id;
  }

  // e = { cit (profondeur de citation), liste: [numId, niveau] du paragraphe en cours, niveau (listes imbriquées) }
  async function blocs(liste, ctx, e = { cit: 0, niveau: -1 }) {
    let s = '';
    const p = (runs, o = {}) => {
      const num = e.liste;
      e.liste = null;   // seul le premier paragraphe d'un élément porte la puce ou le numéro
      const ind = num ? null : e.niveau >= 0 ? 720 * (e.niveau + 1) : e.cit ? 567 * e.cit : null;
      return para(runs, { style: e.cit && !o.style ? 'Quote' : null, ...o, num, ind });
    };
    for (const j of liste || []) {
      switch (j.type) {
        case 'heading': s += p(await enLigne(j.tokens, ctx), { style: 'Heading' + j.depth }); break;
        case 'paragraph': case 'text': s += p(j.tokens ? await enLigne(j.tokens, ctx) : run(MPDS.markdown.texte(j))); break;
        case 'code': s += p(j.text.split('\n').map(l => run(l)).join('<w:r><w:br/></w:r>'), { style: 'Code' }); break;
        case 'html': s += p(run(j.text)); break;
        case 'hr': s += p('', { bordure: true }); break;
        case 'blockquote': s += await blocs(j.tokens, ctx, { ...e, cit: e.cit + 1, liste: null }); break;
        case 'list': {
          const niveau = Math.min(e.niveau + 1, 8), id = numero(ctx, j.ordered, niveau, Number(j.start) || 1);
          for (const item of j.items) {
            const sous = { ...e, niveau, liste: [id, niveau] };
            s += await blocs(item.tokens, ctx, sous);
            if (sous.liste) s += para('', { num: sous.liste });   // élément vide
          }
          break;
        }
        case 'table': {
          const n = j.header.length, l = Math.floor(LARGEUR / n);
          const cellule = async (c, entete) => `<w:tc><w:tcPr><w:tcW w:w="${l}" w:type="dxa"/></w:tcPr>`
            + para(await enLigne(c.tokens, ctx, { b: entete }), { jc: { left: 'left', right: 'right', center: 'center' }[c.align] }) + '</w:tc>';
          const ligne = async (cs, entete) => '<w:tr>' + (entete ? '<w:trPr><w:tblHeader/></w:trPr>' : '')
            + (await Promise.all(cs.map(c => cellule(c, entete)))).join('') + '</w:tr>';
          const bord = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(b => `<w:${b} w:val="single" w:sz="4" w:space="0" w:color="A0A0A0"/>`).join('');
          s += `<w:tbl><w:tblPr><w:tblW w:w="${l * n}" w:type="dxa"/><w:tblBorders>${bord}</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr>`
            + '<w:tblGrid>' + `<w:gridCol w:w="${l}"/>`.repeat(n) + '</w:tblGrid>'
            + await ligne(j.header, true) + (await Promise.all(j.rows.map(r => ligne(r, false)))).join('') + '</w:tbl>' + para('');
          break;
        }
        case 'space': case 'def': break;
        default: if (j.raw && j.raw.trim()) s += p(run(j.raw));
      }
    }
    return s;
  }

  async function docx(md, images = []) {
    const P = MPDS.wordParties, ctx = creerContexte(images);
    const corps = await blocs(await MPDS.markdown.jetons(md), ctx);
    const zip = new JSZip();
    zip.file('[Content_Types].xml', P.TYPES);
    zip.file('_rels/.rels', P.RELS);
    zip.file('word/document.xml', P.document(corps + para('')));
    zip.file('word/styles.xml', P.STYLES);
    zip.file('word/numbering.xml', P.numerotation(ctx.nums));
    zip.file('word/_rels/document.xml.rels', P.relations(ctx.rels));
    for (const m of ctx.medias) zip.file('word/media/' + m.nom, m.data);
    return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  }

  MPDS.versWord = { xml, docx };
})();
