// Module Images — métadonnées : reconnaît le format d'après les premiers octets et retire, SANS
// réencoder, tout ce qui n'est pas nécessaire à l'affichage d'un JPEG ou d'un PNG (liste blanche) :
// EXIF (position GPS, appareil, dates), XMP, IPTC, commentaires, images ou vidéo cachées après la fin.
// Le profil de couleur ICC est gardé sans l'appareil ni la date. Seule l'orientation EXIF est conservée (EXIF minimal réécrit), pour qu'une photo reste droite.
// Structure inattendue : refus (erreur name 'Image'), jamais de fichier tronqué en silence.
// Publie MPDS.imgMeta.{ format(octets), nettoyer(octets, format), animee(octets, format) }.
(() => {
  'use strict';
  const echec = texte => Object.assign(new Error(texte), { name: 'Image' });
  const ascii = (o, debut, n) => String.fromCharCode(...o.subarray(debut, debut + n));
  const commence = (o, s) => o.length >= s.length && ascii(o, 0, s.length) === s;
  const assembler = morceaux => {
    const r = new Uint8Array(morceaux.reduce((n, m) => n + m.length, 0));
    let p = 0;
    for (const m of morceaux) { r.set(m, p); p += m.length; }
    return r;
  };
  const APRES_FIN = 'données cachées après la fin de l\'image (vidéo, profondeur, autres images)';

  function format(o) {
    if (o[0] === 0xFF && o[1] === 0xD8 && o[2] === 0xFF) return 'jpeg';
    if (commence(o, '\x89PNG\r\n\x1a\n')) return 'png';
    if (commence(o, 'GIF8')) return 'gif';
    if (commence(o, 'BM')) return 'bmp';
    if (commence(o, 'RIFF') && ascii(o, 8, 4) === 'WEBP') return 'webp';
    if (ascii(o, 4, 4) === 'ftyp') {   // conteneur ISO (HEIF) : marque principale puis marques compatibles
      const taille = Math.min(o.length, ((o[0] << 24) | (o[1] << 16) | (o[2] << 8) | o[3]) >>> 0);
      const marques = [ascii(o, 8, 4)];
      for (let p = 16; p + 4 <= taille; p += 4) marques.push(ascii(o, p, 4));
      if (marques.some(m => m === 'avif' || m === 'avis')) return 'avif';
      if (marques.some(m => /^(heic|heix|hevc|hevx|heim|heis|mif1|msf1)$/.test(m))) return 'heic';
    }
    return null;
  }

  // ---- JPEG ----
  // Segments gardés : tables et trames (C0-CF : SOF, DHT, DAC), DQT, DNL, DRI, DHP, EXP, balayages ;
  // parmi les APPn, seulement JFIF (APP0) et Adobe (APP14, couleurs CMJN) réduits à leur en-tête fixe (vignette et
  // octets ajoutés derrière retirés), et le profil de couleur ICC (APP2), débarrassé de ce qui identifie l'appareil.
  const technique = m => (m >= 0xC0 && m <= 0xCF) || (m >= 0xDB && m <= 0xDF);
  const appGarde = (m, d) => m === 0xE2 && commence(d, 'ICC_PROFILE\0');
  function nomSegment(m, d) {
    if (m === 0xFE) return 'commentaire';
    if (m === 0xE1) return commence(d, 'Exif\0') ? 'EXIF' : commence(d, 'http://ns.adobe.com/') ? 'XMP' : 'APP1';
    if (m === 0xED) return 'IPTC';
    if (m === 0xE2 && commence(d, 'MPF\0')) return 'MPF (images multiples)';
    if (m === 0xEB) return 'JUMBF / C2PA (provenance)';
    if (m === 0xE0 && commence(d, 'JFXX')) return 'miniature JFXX';
    return 'APP' + (m - 0xE0);
  }

  // EXIF : orientation (0x0112) et présence d'une position GPS (0x8825) dans le premier répertoire
  function lireExif(t, info) {   // t : en-tête TIFF (JPEG : après « Exif\0\0 » ; PNG : contenu du bloc eXIf)
    if (t.length < 8) return;
    const le = t[0] === 0x49 && t[1] === 0x49;
    if (!le && !(t[0] === 0x4D && t[1] === 0x4D)) return;
    const u16 = i => le ? t[i] | (t[i + 1] << 8) : (t[i] << 8) | t[i + 1];
    const u32 = i => (le ? t[i] | (t[i + 1] << 8) | (t[i + 2] << 16) | (t[i + 3] << 24) : (t[i] << 24) | (t[i + 1] << 16) | (t[i + 2] << 8) | t[i + 3]) >>> 0;
    const ifd = u32(4);
    if (ifd + 2 > t.length) return;
    for (let k = 0, n = u16(ifd); k < n; k++) {
      const e = ifd + 2 + 12 * k;
      if (e + 12 > t.length) break;
      const tag = u16(e);
      if (tag === 0x0112 && !info.vu) {   // la PREMIÈRE entrée compte (le navigateur ignore les suivantes) ; la lecture continue pour le GPS
        const v = u16(e + 8); if (v >= 1 && v <= 8) { info.orientation = v; info.vu = true; }   // une valeur invalide ne compte pas
      }
      if (tag === 0x8825) info.gps = true;
    }
  }

  function jpeg(o) {
    const garde = [o.subarray(0, 2)], retires = new Set(), info = { orientation: 1, gps: false }, icc = [];
    const illisible = () => echec('Structure JPEG inattendue : image non modifiée.');
    let p = 2;
    for (;;) {
      if (p + 1 >= o.length || o[p] !== 0xFF) throw illisible();
      while (o[p + 1] === 0xFF && p + 2 < o.length) p++;   // octets de remplissage entre segments
      const m = o[p + 1];
      if (m === 0xD9) {   // fin de l'image : tout ce qui suit est retiré
        garde.push(o.subarray(p, p + 2));
        if (p + 2 < o.length) retires.add(APRES_FIN);
        break;
      }
      if (p + 4 > o.length) throw illisible();
      const fin = p + 2 + ((o[p + 2] << 8) | o[p + 3]);
      if (fin < p + 4 || fin > o.length) throw illisible();
      const d = o.subarray(p + 4, fin);
      if (m === 0xDA) {   // balayage : données compressées jusqu'au prochain marqueur (ni FF00, ni RSTn)
        let q = fin;
        while (q + 1 < o.length && !(o[q] === 0xFF && o[q + 1] !== 0x00 && o[q + 1] !== 0xFF && (o[q + 1] < 0xD0 || o[q + 1] > 0xD7))) q++;
        if (q + 1 >= o.length) throw illisible();   // fichier tronqué
        garde.push(o.subarray(p, q));
        p = q;
        continue;
      }
      if ((m === 0xE0 && commence(d, 'JFIF\0')) || (m === 0xEE && commence(d, 'Adobe'))) {
        // en-tête fixe : JFIF 14 octets (vignette 0 × 0), Adobe 12 octets ; le reste (vignette, texte) est retiré
        const jfif = m === 0xE0, n = jfif ? 14 : 12;
        const court = d.length < n ? null : new Uint8Array(4 + n);   // segment trop court : facultatif, retiré (pas de refus)
        if (court) {
          court.set([0xFF, m, 0, n + 2]); court.set(d.subarray(0, n), 4);
          if (jfif) court.fill(0, 16, 18);   // largeur et hauteur de la vignette
          garde.push(court);
        }
        if (!court || d.length > n || (jfif && (d[12] || d[13]))) retires.add(jfif ? 'vignette ou données ajoutées (JFIF)' : 'données ajoutées (Adobe)');
      } else if (technique(m)) garde.push(o.subarray(p, fin));
      else if (appGarde(m, d)) { const c = o.slice(p, fin); garde.push(c); icc.push(c); }   // copie : nettoyée plus bas
      else if ((m >= 0xE0 && m <= 0xEF) || m === 0xFE) {
        if (m === 0xE1 && commence(d, 'Exif\0') && !info.app1) { info.app1 = true; lireExif(d.subarray(6), info); }   // seul le premier APP1 Exif compte
        retires.add(nomSegment(m, d));
      } else throw illisible();
      p = fin;
    }
    iccJpeg(icc, garde, retires);
    // Photo tournée par son EXIF (portrait de téléphone) : un EXIF minimal ne gardant QUE l'orientation est
    // réécrit, après JFIF s'il existe, pour que la photo reste droite sans réencodage
    if (info.orientation !== 1) garde.splice(garde[1] && garde[1][1] === 0xE0 ? 2 : 1, 0, exifOrientation(info.orientation));
    return { octets: assembler(garde), type: 'image/jpeg', retires: [...retires], ...info };
  }
  // APP1 « Exif » : en-tête TIFF gros-boutiste, un seul répertoire, une seule entrée (0x0112, SHORT)
  const exifOrientation = v => new Uint8Array([0xFF, 0xE1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0,
    0x4D, 0x4D, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, v, 0, 0, 0, 0, 0, 0]);

  // ---- Profil ICC (JPEG APP2, PNG iCCP) ----
  // Gardé pour les couleurs, mais l'en-tête et deux balises disent quel appareil l'a produit : on y met des zéros, sans changer ni
  // tailles ni positions (les données de couleur ne sont pas touchées) : date (octets 24-35), fabricant et modèle (48-55),
  // créateur (80-83), identifiant (84-99), et le texte des balises dmnd / dmdd (le type et la taille restent).
  // shortcut : la balise « desc » (description libre) est gardée, elle sert à nommer le profil ; à effacer si un profil d'appareil y met son modèle.
  // Un profil de moins de 128 octets (en-tête incomplet) n'est pas reconnu comme tel : gardé tel quel.
  const MSG_ICC = 'profil couleur (appareil, date)';
  const u32 = (p, i) => ((p[i] << 24) | (p[i + 1] << 16) | (p[i + 2] << 8) | p[i + 3]) >>> 0;
  function effacerIcc(p) {   // modifie p (Uint8Array, profil entier) ; true si quelque chose a été effacé
    let change = false;
    const zero = (a, b) => { for (let i = a; i < b && i < p.length; i++) if (p[i]) { p[i] = 0; change = true; } };
    if (p.length < 132) return false;
    for (const [a, b] of [[24, 36], [48, 56], [80, 100]]) zero(a, b);
    for (let k = 0, n = u32(p, 128); k < n && 144 + 12 * k <= p.length; k++) {
      const e = 132 + 12 * k, sig = ascii(p, e, 4);
      if (sig === 'dmnd' || sig === 'dmdd') zero(u32(p, e + 4) + 8, u32(p, e + 4) + u32(p, e + 8));
    }
    return change;
  }

  // JPEG : un profil est découpé en segments APP2 « ICC_PROFILE\0 », numéro, total, morceau. Chaque profil (suite de segments 1 à n) est
  // recollé, nettoyé, remis en place. Une suite incohérente et tout ce qui la suit sont retirés, jamais gardés sans nettoyage.
  function iccJpeg(segments, garde, retires) {
    for (let i = 0; i < segments.length;) {
      const n = segments[i][17], profil = segments.slice(i, i + n);
      if (!(n >= 1 && profil.length === n && profil.every((c, k) => c.length >= 18 && c[16] === k + 1 && c[17] === n))) {
        for (const c of segments.slice(i)) garde.splice(garde.indexOf(c), 1);
        retires.add(MSG_ICC);
        return;
      }
      const tout = assembler(profil.map(c => c.subarray(18)));
      if (effacerIcc(tout)) {
        let q = 0;
        for (const c of profil) { c.set(tout.subarray(q, q + c.length - 18), 18); q += c.length - 18; }
        retires.add(MSG_ICC);
      }
      i += n;
    }
  }

  // PNG : iCCP = nom du profil (en clair), 0, méthode 0, profil compressé (zlib). Le nom devient « ICC » et le profil nettoyé est
  // recompressé sans compression (blocs « stockés ») : il n'y a pas de compresseur synchrone. Illisible : bloc retiré.
  const TABLE_CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc32 = b => { let c = -1; for (const x of b) c = TABLE_CRC[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
  const LB = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  const LE = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  const DE = Array.from({ length: 30 }, (_, i) => i < 4 ? 0 : (i >> 1) - 1);
  const DB = DE.map((_, i) => 1 + DE.slice(0, i).reduce((s, e) => s + (1 << e), 0));
  function gonfler(z, max = 8 << 20) {   // flux zlib → octets ; lève une erreur si invalide ou plus grand que max
    let b = 16;   // position en bits, après l'en-tête zlib
    const out = [], bit = () => { if ((b >> 3) >= z.length) throw 0; return (z[b >> 3] >> (b++ & 7)) & 1; };
    const bits = n => { let v = 0; for (let i = 0; i < n; i++) v |= bit() << i; return v; };
    const table = L => {   // codes de Huffman canoniques : nombre par longueur, symboles dans l'ordre
      const cnt = new Array(16).fill(0), sym = [], off = new Array(17).fill(0);
      for (const l of L) cnt[l]++;
      cnt[0] = 0;
      for (let i = 1; i < 16; i++) off[i + 1] = off[i] + cnt[i];
      L.forEach((l, s) => { if (l) sym[off[l]++] = s; });
      return { cnt, sym };
    };
    const lire = t => {
      let code = 0, first = 0, index = 0;
      for (let l = 1; l < 16; l++) {
        code |= bit();
        const c = t.cnt[l];
        if (code - c < first) return t.sym[index + code - first];
        index += c; first = (first + c) << 1; code <<= 1;
      }
      throw 0;
    };
    const fixe = { lit: table([...Array(144).fill(8), ...Array(112).fill(9), ...Array(24).fill(7), ...Array(8).fill(8)]), dist: table(Array(30).fill(5)) };
    for (let fin = 0; !fin;) {
      fin = bit();
      const type = bits(2);
      if (type === 0) {
        b = (b + 7) & ~7;
        const n = z[b >> 3] | (z[(b >> 3) + 1] << 8);
        if ((b >> 3) + 4 + n > z.length) throw 0;
        for (let i = 0; i < n; i++) out.push(z[(b >> 3) + 4 + i]);
        b += 32 + 8 * n;
      } else if (type < 3) {
        let t = fixe;
        if (type === 2) {
          const nl = bits(5) + 257, nd = bits(5) + 1, nc = bits(4) + 4, lg = new Array(19).fill(0), l = [];
          [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15].slice(0, nc).forEach(i => { lg[i] = bits(3); });
          const tl = table(lg);
          while (l.length < nl + nd) {
            const s = lire(tl);
            if (s < 16) l.push(s);
            else { if (s === 16 && !l.length) throw 0; l.push(...Array(s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7)).fill(s === 16 ? l[l.length - 1] : 0)); }
          }
          if (l.length > nl + nd) throw 0;
          t = { lit: table(l.slice(0, nl)), dist: table(l.slice(nl)) };
        }
        for (;;) {
          let s = lire(t.lit);
          if (s < 256) out.push(s);
          else if (s === 256) break;
          else {
            s -= 257;
            if (s > 28) throw 0;
            const len = LB[s] + bits(LE[s]), d = lire(t.dist);
            if (d > 29) throw 0;
            const dist = DB[d] + bits(DE[d]);
            if (dist > out.length) throw 0;
            for (let i = 0; i < len; i++) out.push(out[out.length - dist]);
          }
          if (out.length > max) throw 0;
        }
      } else throw 0;
    }
    return Uint8Array.from(out);
  }
  function zlibStocke(d) {   // blocs « stockés » de 65 535 octets au plus, somme Adler-32 à la fin
    const m = [new Uint8Array([0x78, 0x01])];
    let a = 1, s = 0;
    for (const x of d) { a = (a + x) % 65521; s = (s + a) % 65521; }
    for (let q = 0; q === 0 || q < d.length; q += 65535) {
      const n = Math.min(65535, d.length - q);
      m.push(new Uint8Array([q + n >= d.length ? 1 : 0, n & 255, n >> 8, ~n & 255, (~n >> 8) & 255]), d.subarray(q, q + n));
    }
    const ad = u => new Uint8Array([u >>> 24, (u >>> 16) & 255, (u >>> 8) & 255, u & 255]);
    m.push(ad(s * 65536 + a));
    return assembler(m);
  }
  function iccPng(c) {   // contenu du bloc iCCP → { bloc: Uint8Array (bloc complet) | null, change }
    try {
      const z = c.indexOf(0);
      if (z < 1 || c[z + 1] !== 0) throw 0;
      const profil = gonfler(c.subarray(z + 2)), change = effacerIcc(profil) || ascii(c, 0, z) !== 'ICC';
      if (!change) return { bloc: null, change: false };
      const type = new Uint8Array([0x69, 0x43, 0x43, 0x50]), corps = assembler([type, new Uint8Array([0x49, 0x43, 0x43, 0, 0]), zlibStocke(profil)]);
      const n = corps.length - 4, crc = crc32(corps);
      return { bloc: assembler([new Uint8Array([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]), corps,
        new Uint8Array([crc >>> 24, (crc >>> 16) & 255, (crc >>> 8) & 255, crc & 255])]), change: true };
    } catch { return { bloc: null, change: true, retire: true }; }
  }

  // ---- PNG ----
  // Blocs gardés : critiques, couleur et rendu (transparence, gamma, profil nettoyé, HDR, résolution), animation APNG
  const GARDES = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'sBIT', 'bKGD', 'pHYs',
    'cICP', 'mDCv', 'cLLi', 'acTL', 'fcTL', 'fdAT']);
  const NOMS_PNG = { tEXt: 'texte (auteur, logiciel, commentaire…)', zTXt: 'texte (auteur, logiciel, commentaire…)',
    iTXt: 'texte ou XMP', eXIf: 'EXIF', tIME: 'date de modification' };

  function png(o) {
    const garde = [o.subarray(0, 8)], retires = new Set(), info = { orientation: 1, gps: false };
    const illisible = () => echec('Structure PNG inattendue : image non modifiée.');
    let p = 8, premier = true, avantIdat = true, exifVu = false;
    for (;;) {
      if (p + 12 > o.length) throw illisible();   // pas de bloc IEND : fichier tronqué
      const n = ((o[p] << 24) | (o[p + 1] << 16) | (o[p + 2] << 8) | o[p + 3]) >>> 0, type = ascii(o, p + 4, 4);
      const fin = p + 12 + n;
      if (!/^[A-Za-z]{4}$/.test(type) || fin > o.length || (premier && type !== 'IHDR')) throw illisible();
      premier = false;
      if (type === 'IDAT') avantIdat = false;
      if (type === 'eXIf' && avantIdat && !exifVu) { exifVu = true; lireExif(o.subarray(p + 8, p + 8 + n), info); }   // seul le premier eXIf, avant IDAT, est appliqué
      if (type === 'iCCP') {
        const r = iccPng(o.subarray(p + 8, p + 8 + n));
        if (r.bloc) garde.push(r.bloc); else if (!r.retire) garde.push(o.subarray(p, fin));
        if (r.change) retires.add(MSG_ICC);
      } else if (GARDES.has(type)) garde.push(o.subarray(p, fin));
      else if (o[p + 4] & 0x20) retires.add(NOMS_PNG[type] || 'bloc ' + type);   // bloc auxiliaire (minuscule)
      else throw echec('Bloc PNG indispensable inconnu (' + type + ') : image non modifiée.');
      p = fin;
      if (type === 'IEND') { if (p < o.length) retires.add(APRES_FIN); break; }
    }
    // Le navigateur applique l'orientation de l'eXIf (pas celle d'un EXIF réécrit à la main : le PNG n'en garde aucun) :
    // retirer le bloc redresserait ou renverserait l'image. Réencodage par l'appelant, orientation appliquée.
    if (info.orientation !== 1) return null;
    return { octets: assembler(garde), type: 'image/png', retires: [...retires], orientation: 1, gps: info.gps };
  }

  // Image animée : APNG (bloc acTL avant les données) ou WebP animé (drapeau d'animation de VP8X, ou bloc ANIM)
  function animee(o, f = format(o)) {
    if (f === 'png') {
      for (let p = 8; p + 12 <= o.length;) {
        const t = ascii(o, p + 4, 4);
        if (t === 'acTL') return true;
        if (t === 'IDAT' || t === 'IEND') return false;
        p += 12 + (((o[p] << 24) | (o[p + 1] << 16) | (o[p + 2] << 8) | o[p + 3]) >>> 0);
      }
    } else if (f === 'webp') {
      for (let p = 12; p + 8 <= o.length;) {
        const t = ascii(o, p, 4), n = (o[p + 4] | (o[p + 5] << 8) | (o[p + 6] << 16) | (o[p + 7] << 24)) >>> 0;
        if (t === 'ANIM' || (t === 'VP8X' && (o[p + 8] & 2))) return true;
        p += 8 + n + (n & 1);
      }
    }
    return false;
  }

  // null : format sans retrait sans perte (WebP, GIF, BMP, AVIF, PNG tourné par son eXIf) → réencodage par l'appelant
  const nettoyer = (o, f = format(o)) => f === 'jpeg' ? jpeg(o) : f === 'png' ? png(o) : null;

  MPDS.imgMeta = { format, nettoyer, animee };
})();
