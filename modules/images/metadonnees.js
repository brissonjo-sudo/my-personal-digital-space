// Module Images — métadonnées : reconnaît le format d'après les premiers octets et retire, SANS
// réencoder, tout ce qui n'est pas nécessaire à l'affichage d'un JPEG ou d'un PNG (liste blanche) :
// EXIF (position GPS, appareil, dates), XMP, IPTC, commentaires, images ou vidéo cachées après la fin.
// Le profil de couleur ICC est gardé sans l'appareil ni la date. Seule l'orientation EXIF est conservée (EXIF minimal réécrit), pour qu'une photo reste droite.
// Structure inattendue : refus (erreur name 'Image'), jamais de fichier tronqué en silence.
// Publie MPDS.imgMeta.{ format(octets), nettoyer(octets, format) (asynchrone : le profil ICC d'un PNG passe par les flux du navigateur), animee(octets, format) }.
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
  // Gardé pour les couleurs seulement. Dans le profil, tout est mis à zéro (sans changer ni tailles ni positions) sauf :
  // l'en-tête (hors date 24-35, fabricant et modèle 48-55, créateur et identifiant 80-99, réservé 100-127), la table des balises,
  // les données des balises colorimétriques (COLORI, bornées à la taille utile de leur type pour XYZ, curv, para), et les balises texte
  // (desc, cprt, dmnd, dmdd, vued), réécrites avec une structure valide et le texte « ICC ». Les autres (mmod : fabricant, modèle, série de
  // l'écran ; balises privées) sont retirées de la table. Les octets 4-7 (réservés) des balises colorimétriques sont effacés. Octets non référencés, texte ajouté en fin de profil et remplissage sont effacés.
  // Une balise dont les données chevauchent l'en-tête ou la table, ou dépassent le profil : profil fabriqué, retiré en entier.
  // shortcut : les autres types colorimétriques (A2B0, B2A0, chad…) sont gardés entiers : un producteur hostile peut y cacher des données.
  // Un profil de moins de 132 octets (en-tête et nombre de balises incomplets) n'est pas reconnu comme tel : gardé tel quel.
  const MSG_ICC = 'profil couleur (appareil, date)';
  const COLORI = new Set(['wtpt', 'bkpt', 'rXYZ', 'gXYZ', 'bXYZ', 'rTRC', 'gTRC', 'bTRC', 'kTRC', 'chad', 'chrm', 'A2B0', 'A2B1', 'A2B2',
    'B2A0', 'B2A1', 'B2A2', 'gamt', 'lumi', 'meas', 'tech', 'view', 'cicp']);
  // Textes usuels de desc / cprt (profils sRGB, P3, Adobe, navigateurs) : les effacer ne signale rien, tout autre texte est signalé
  const TEXTE_STD = /^(srgb( iec61966-2\.1| built-in)?|display p3|adobe rgb \(1998\)|generic rgb profile|google inc\. 2016|display p3 gamut with srgb transfer|iec http:\/\/www\.iec\.ch|iec 61966-2\.1 default rgb colour space - srgb|reference viewing condition in iec ?61966-2\.1|no copyright, use freely|(copyright|\(c\)).{0,60}\b(hewlett-packard|apple|google|adobe|color\.org|international color consortium)\b.{0,40})$/i;
  const NOM_PNG_STD = /^(icc( profile)?|srgb( iec61966-2\.1| built-in)?|display p3|adobe rgb \(1998\))$/i;
  const u32 = (p, i) => ((p[i] << 24) | (p[i + 1] << 16) | (p[i + 2] << 8) | p[i + 3]) >>> 0;
  function texteIcc(p, o, s) {   // texte d'une balise desc / cprt (types desc, mluc, text), null si illisible
    if (o + s > p.length || s < 12) return null;
    const t = ascii(p, o, 4);
    if (t === 'text') return ascii(p, o + 8, s - 8).replace(/\0+$/, '');
    if (t === 'desc') return ascii(p, o + 12, Math.min(u32(p, o + 8), s - 12)).replace(/\0+$/, '');
    if (t === 'mluc' && s >= 28) {
      const n = u32(p, o + 20), d = u32(p, o + 24);
      if (d + n > s) return null;
      let r = '';
      for (let i = 0; i + 1 < n; i += 2) r += String.fromCharCode((p[o + d + i] << 8) | p[o + d + i + 1]);
      return r;
    }
    return null;
  }
  // Structure valide d'une balise texte (mluc, desc v2, text) contenant « ICC », dans une balise de s octets ; null si s est trop petit
  // ou le type inconnu. mluc : 1 enregistrement de 12 octets, en / US, UTF-16BE (34 octets) ; desc : compte et chaîne ASCII, Unicode et
  // ScriptCode à zéro, 67 octets Macintosh (n + 90 octets) ; text : chaîne ASCII terminée par un nul (n + 8 octets).
  function structureTexte(type, s) {
    const w32 = n => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255], t = [...type].map(c => c.charCodeAt(0)), icc = [0x49, 0x43, 0x43];
    if (type === 'mluc' && s >= 34) return Uint8Array.from([...t, 0, 0, 0, 0, ...w32(1), ...w32(12), 0x65, 0x6E, 0x55, 0x53, ...w32(6), ...w32(28), 0, 0x49, 0, 0x43, 0, 0x43]);
    if (type === 'desc' && s >= 91) { const n = Math.min(4, s - 90); return Uint8Array.from([...t, 0, 0, 0, 0, ...w32(n), ...icc.slice(0, n - 1), 0, ...w32(0), ...w32(0), 0, 0, 0, ...new Array(67).fill(0)]); }
    if (type === 'text' && s >= 9) { const n = Math.min(4, s - 8); return Uint8Array.from([...t, 0, 0, 0, 0, ...icc.slice(0, n - 1), 0]); }
    return null;
  }
  const TEXTES = ['desc', 'cprt', 'dmnd', 'dmdd', 'vued'], OBLIGATOIRES = ['desc', 'cprt'];
  // Modifie p (Uint8Array, profil entier) → { change : quelque chose effacé ou réécrit, ident : un champ qui identifie l'appareil ou la
  // personne en faisait partie, retirer : profil fabriqué ou balise obligatoire irréparable }. La date seule, ou un texte usuel, change sans identifier.
  // Balises texte : réécrites en place avec une structure valide et le texte « ICC » ; autres balises non colorimétriques : retirées de la table.
  function effacerIcc(p) {
    if (p.length < 132) return { change: false, ident: false };
    const n = u32(p, 128), debut = 132 + 12 * n;
    if (ascii(p, 36, 4) !== 'acsp' || debut > p.length) return { invalide: true };   // le navigateur rejette ce profil : sans effet sur les couleurs, retiré
    const garde = new Uint8Array(p.length), benin = new Uint8Array(p.length), reserves = [], gardees = [], textes = [];
    let change = false, ident = false;
    garde.fill(1, 0, 100);
    for (const [a, b] of [[24, 36], [48, 56], [80, 100]]) garde.fill(0, a, b);
    benin.fill(1, 24, 36);
    if (ascii(p, 48, 8) === 'IEC sRGB') benin.fill(1, 48, 56);   // profil sRGB de HP / IEC : fabricant « IEC », modèle « sRGB », créateur « HP »
    if (ascii(p, 80, 4) === 'HP  ') benin.fill(1, 80, 84);
    for (let k = 0; k < n; k++) {
      const e = 132 + 12 * k, sig = ascii(p, e, 4), o = u32(p, e + 4), s = u32(p, e + 8);
      if (o < debut || o + s > p.length) return { retirer: true };
      const type = s >= 8 ? ascii(p, o, 4) : '';
      if (COLORI.has(sig)) {
        let g = s;
        if (type === 'XYZ ') g = Math.min(s, 20);
        else if (type === 'curv' && s >= 12) g = Math.min(s, 12 + 2 * u32(p, o + 8));
        else if (type === 'para' && s >= 12) g = Math.min(s, 12 + 4 * ([1, 3, 4, 5, 7][(p[o + 8] << 8) | p[o + 9]] || 0));
        garde.fill(1, o, o + g);
        if (s >= 8) reserves.push(o + 4);
        gardees.push(p.slice(e, e + 12));
      } else if (TEXTES.includes(sig)) {
        const st = structureTexte(type, s);
        if (!st) { if (OBLIGATOIRES.includes(sig)) return { retirer: true }; ident = change = true; continue; }   // dmnd, dmdd, vued : facultatives, retirées
        const t = texteIcc(p, o, s);
        if (t !== null && TEXTE_STD.test(t.trim())) benin.fill(1, o, o + s);
        garde.fill(1, o, o + st.length);
        textes.push([o, st]);
        gardees.push(p.slice(e, e + 12));
      } else ident = change = true;   // mmod, balise privée ou inconnue : retirée de la table
    }
    if (gardees.length !== n) {   // table réécrite sans les balises retirées ; l'espace libéré à la fin de la table est mis à zéro
      p.fill(0, 128, debut);
      p.set([gardees.length >>> 24, (gardees.length >>> 16) & 255, (gardees.length >>> 8) & 255, gardees.length & 255], 128);
      gardees.forEach((g, j) => p.set(g, 132 + 12 * j));
    }
    garde.fill(1, 128, 132 + 12 * gardees.length);
    for (const r of reserves) garde.fill(0, r, r + 4);
    for (const [o, st] of textes) for (let i = 0; i < st.length; i++) if (p[o + i] !== st[i]) { change = true; if (!benin[o + i]) ident = true; p[o + i] = st[i]; }
    for (let i = 0; i < p.length; i++) if (!garde[i] && p[i]) { p[i] = 0; change = true; if (!benin[i]) ident = true; }
    return { change, ident };
  }

  // Le retrait pur et simple d'un profil que le navigateur lit changerait les couleurs : l'image est refusée en retrait sans perte
  const MSG_REFUS = 'Profil de couleur impossible à nettoyer sans changer les couleurs : utilisez Redimensionner/Convertir, qui convertit en sRGB.';

  // JPEG : un profil est découpé en segments APP2 « ICC_PROFILE\0 », numéro, total, morceau. Comme Chromium, les segments sont triés par
  // numéro (l'ordre dans le fichier n'importe pas) ; la suite doit être 1..n, une fois chacun, avec le même total n. Elle est alors recollée,
  // nettoyée, remise en place. Sinon Chromium ignore tout le profil (vérifié : mêmes couleurs que sans profil) : repli sur les suites
  // consécutives valides, nettoyées ; la première suite incohérente est retirée avec tout ce qui la suit. Profil rejeté par le navigateur
  // (acsp absent, nombre de balises impossible) : retiré. Profil fabriqué mais lisible : l'image est refusée.
  function iccJpeg(segments, garde, retires) {
    const retirer = cs => { for (const c of cs) garde.splice(garde.indexOf(c), 1); retires.add(MSG_ICC); };
    const suite = (cs, n) => n >= 1 && cs.length === n && cs.every((c, k) => c.length >= 18 && c[16] === k + 1 && c[17] === n);
    const nettoyerSuite = profil => {
      const tout = assembler(profil.map(c => c.subarray(18))), r = effacerIcc(tout);
      if (r.invalide) return retirer(profil);
      if (r.retirer) throw echec(MSG_REFUS);
      if (r.change) {
        let q = 0;
        for (const c of profil) { c.set(tout.subarray(q, q + c.length - 18), 18); q += c.length - 18; }
      }
      if (r.ident) retires.add(MSG_ICC);
    };
    const tri = segments.slice().sort((x, y) => (x[16] | 0) - (y[16] | 0));
    if (segments.length && suite(tri, tri.length)) return nettoyerSuite(tri);
    for (let i = 0; i < segments.length;) {
      const n = segments[i][17], profil = segments.slice(i, i + n);
      if (!suite(profil, n)) return retirer(segments.slice(i));
      nettoyerSuite(profil);
      i += n;
    }
  }

  // PNG : iCCP = nom du profil (en clair), 0, méthode 0, profil compressé (zlib). Le nom devient « ICC », le profil nettoyé est recompressé.
  // Décompression et compression par le navigateur (DecompressionStream / CompressionStream), profil décompressé borné à MAX_ICC.
  // Seul un flux invalide (somme fausse, tronqué, structure du bloc) est retiré en silence : le navigateur l'ignorait déjà. API absente,
  // profil trop gros ou fabriqué : image refusée (MSG_REFUS), le retirer changerait les couleurs d'un PNG dont l'espace n'est décrit que par iCCP.
  // Un seul iCCP est traité, les suivants sont retirés (le navigateur n'en lit qu'un).
  const TABLE_CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc32 = b => { let c = -1; for (const x of b) c = TABLE_CRC[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
  const MAX_ICC = 2 << 20;
  async function gonfler(z) {
    if (typeof DecompressionStream === 'undefined') throw echec(MSG_REFUS);
    const lecteur = new Blob([z]).stream().pipeThrough(new DecompressionStream('deflate')).getReader(), morceaux = [];
    for (let n = 0;;) {
      const { done, value } = await lecteur.read();
      if (done) break;
      n += value.length;
      if (n > MAX_ICC) { lecteur.cancel(); throw echec(MSG_REFUS); }
      morceaux.push(value);
    }
    return assembler(morceaux);
  }
  async function comprimer(d) {
    if (typeof CompressionStream === 'undefined') throw echec(MSG_REFUS);
    try { return new Uint8Array(await new Response(new Blob([d]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer()); }
    catch { throw echec(MSG_REFUS); }
  }
  async function iccPng(c) {   // contenu du bloc iCCP → { bloc : bloc complet | null (inchangé), retire : bloc à retirer, signal : à signaler }
    const z = c.indexOf(0);
    if (z < 1 || z > 80 || c[z + 1] !== 0) return { retire: true, signal: true };   // nom vide ou de plus de 80 octets : Chromium ignore le profil (à 80 il l'applique)
    let profil;
    try { profil = await gonfler(c.subarray(z + 2)); }
    catch (e) { if (e && e.name === 'Image') throw e; return { retire: true, signal: true }; }   // flux invalide ou tronqué
    const nom = ascii(c, 0, z), r = effacerIcc(profil);
    if (r.invalide) return { retire: true, signal: true };
    if (r.retirer) throw echec(MSG_REFUS);
    const signal = r.ident || !NOM_PNG_STD.test(nom);
    if (!r.change && nom === 'ICC') return { bloc: null, signal };
    const corps = assembler([new Uint8Array([0x69, 0x43, 0x43, 0x50, 0x49, 0x43, 0x43, 0, 0]), await comprimer(profil)]);
    const n = corps.length - 4, crc = crc32(corps);
    return { signal, bloc: assembler([new Uint8Array([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]), corps,
      new Uint8Array([crc >>> 24, (crc >>> 16) & 255, (crc >>> 8) & 255, crc & 255])]) };
  }

  // ---- PNG ----
  // Blocs gardés : critiques, couleur et rendu (transparence, gamma, profil nettoyé, HDR, résolution), animation APNG
  const GARDES = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'sBIT', 'bKGD', 'pHYs',
    'cICP', 'mDCv', 'cLLi', 'acTL', 'fcTL', 'fdAT']);
  const NOMS_PNG = { tEXt: 'texte (auteur, logiciel, commentaire…)', zTXt: 'texte (auteur, logiciel, commentaire…)',
    iTXt: 'texte ou XMP', eXIf: 'EXIF', tIME: 'date de modification' };

  async function png(o) {
    const garde = [o.subarray(0, 8)], retires = new Set(), info = { orientation: 1, gps: false };
    const illisible = () => echec('Structure PNG inattendue : image non modifiée.');
    let p = 8, premier = true, avantIdat = true, exifVu = false, iccVu = false;
    for (;;) {
      if (p + 12 > o.length) throw illisible();   // pas de bloc IEND : fichier tronqué
      const n = ((o[p] << 24) | (o[p + 1] << 16) | (o[p + 2] << 8) | o[p + 3]) >>> 0, type = ascii(o, p + 4, 4);
      const fin = p + 12 + n;
      if (!/^[A-Za-z]{4}$/.test(type) || fin > o.length || (premier && type !== 'IHDR')) throw illisible();
      premier = false;
      if (type === 'IDAT') avantIdat = false;
      if (type === 'eXIf' && avantIdat && !exifVu) { exifVu = true; lireExif(o.subarray(p + 8, p + 8 + n), info); }   // seul le premier eXIf, avant IDAT, est appliqué
      if (type === 'iCCP') {
        const r = iccVu ? { retire: true, signal: true } : await iccPng(o.subarray(p + 8, p + 8 + n));   // la norme n'en autorise qu'un : les suivants sont retirés
        iccVu = true;
        if (r.bloc) garde.push(r.bloc); else if (!r.retire) garde.push(o.subarray(p, fin));
        if (r.signal) retires.add(MSG_ICC);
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
  const nettoyer = async (o, f = format(o)) => f === 'jpeg' ? jpeg(o) : f === 'png' ? png(o) : null;

  MPDS.imgMeta = { format, nettoyer, animee };
})();
