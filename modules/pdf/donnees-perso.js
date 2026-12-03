// Module PDF — données personnelles reconnaissables à leur forme, pour le caviardage : e-mail, téléphone
// français, NIR et IBAN (clé de contrôle vérifiée : un long numéro de facture n'est pas pris pour un NIR),
// plaque d'immatriculation (SIV). Un numéro en forme de NIR à clé fausse est seulement signalé. Les noms, adresses et organisations ne sont PAS repérés : aucune
// reconnaissance d'entités dans le navigateur, l'interface le dit.
// Fonctions pures. Quantificateurs tous bornés et début de motif ancré par un regard arrière : pas de retour
// arrière explosif sur un texte hostile. Publie MPDS.pdfDonneesPerso.{ TYPES, trouver, douteux }.
(() => {
  'use strict';
  const compact = s => s.replace(/ /g, '').toUpperCase();
  // Reste modulo 97 d'une suite de chiffres de longueur quelconque, sans BigInt
  const mod97 = chiffres => [...chiffres].reduce((r, c) => (r * 10 + Number(c)) % 97, 0);

  // NIR : sexe, année, mois, département (2A et 2B pour la Corse), commune, ordre, puis clé = 97 − (numéro mod 97).
  // Corse : 2A compte pour 19, 2B pour 18 dans le calcul de la clé.
  function nir(m) {
    const s = compact(m), dep = s.slice(5, 7), corps = s.slice(0, 5) + ({ '2A': '19', '2B': '18' }[dep] || dep) + s.slice(7, 13);
    return /^\d{13}$/.test(corps) && Number(s.slice(13)) === 97 - mod97(corps) ? m.length : 0;
  }

  // IBAN : la correspondance déborde souvent sur le mot suivant (groupes de 1 à 4 caractères) ; on garde le plus
  // long début qui finit sur une fin de mot, fait 15 à 34 caractères et passe le contrôle mod 97 (ISO 13616).
  function iban(m, apres) {
    for (let l = m.length; l >= 15; l--) {
      const suivant = l < m.length ? m[l] : apres;
      if (/[a-z0-9]/i.test(suivant) || m[l - 1] === ' ') continue;
      const s = compact(m.slice(0, l));
      if (s.length < 15 || s.length > 34) continue;
      const chiffres = (s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, c => String(c.charCodeAt(0) - 55));
      if (mod97(chiffres) === 1) return l;
    }
    return 0;
  }

  // E-mail collé au mot suivant (deux morceaux de texte sans espace, vu sur des PDF réels : « …@site.frContact ») :
  // le domaine de premier niveau s'arrête à la majuscule qui suit une minuscule
  function email(m) {
    const k = m.lastIndexOf('.'), c = m.slice(k + 1).search(/(?<=[a-z])[A-Z]/);
    return c >= 2 ? k + 1 + c : m.length;
  }

  // Lettres de plaque SIV : ni I, ni O, ni U ; bloc 000 jamais attribué
  const L = '[A-HJ-NP-TV-Z]{2}';
  const TYPES = [
    { id: 'email', un: 'e-mail', plusieurs: 'e-mails', valider: email,
      re: /(?<![a-z0-9._%+-])[a-z0-9][a-z0-9._%+-]{0,63}@[a-z0-9][a-z0-9-]{0,62}(?:\.[a-z0-9][a-z0-9-]{0,62}){0,8}\.[a-z]{2,24}(?![a-z0-9-])/gi },
    { id: 'telephone', un: 'téléphone', plusieurs: 'téléphones',
      // même séparateur entre les groupes : « 01.02.2024 01 » n'est pas un numéro ; indicatif « (+33) », « +33. », « +33- » admis
      re: /(?<![\d+])(?:\(?(?:\+|00) ?33\)?[ .-]?(?:\(0\) ?)?|0)[1-9]([ .-]?)\d{2}(?:\1\d{2}){3}(?!\d)/g },
    { id: 'nir', un: 'NIR', plusieurs: 'NIR', valider: nir,
      re: /(?<![a-z0-9])[12] ?\d{2} ?\d{2} ?(?:\d{2}|2[ab]) ?\d{3} ?\d{3} ?\d{2}(?![a-z0-9])/gi },
    { id: 'iban', un: 'IBAN', plusieurs: 'IBAN', valider: iban,
      re: /(?<![a-z0-9])[a-z]{2}\d{2}(?: ?[a-z0-9]{1,4}){3,8}/gi },
    { id: 'plaque', un: 'plaque', plusieurs: 'plaques',
      re: new RegExp(`(?<![A-Za-z0-9])${L}(?:-(?!000)\\d{3}-| (?!000)\\d{3} |(?!000)\\d{3})${L}(?![A-Za-z0-9])`, 'g') },
  ];

  // texte : blancs réduits à une espace → [{ type, debut, fin }] dans l'ordre du texte. Deux trouvailles qui se
  // chevauchent (un IBAN contient des chiffres) : la plus longue l'emporte.
  function trouver(texte) {
    const tous = [];
    for (const t of TYPES) {
      t.re.lastIndex = 0;
      for (let m; (m = t.re.exec(texte));) {
        const l = t.valider ? t.valider(m[0], texte[m.index + m[0].length] || '') : m[0].length;
        if (l) tous.push({ type: t.id, debut: m.index, fin: m.index + l });
        t.re.lastIndex = m.index + Math.max(l, 1);   // reprise juste après ce qui est gardé (IBAN raccourci compris)
      }
    }
    tous.sort((a, b) => (b.fin - b.debut) - (a.fin - a.debut) || a.debut - b.debut);
    const gardes = [];
    for (const e of tous) if (!gardes.some(g => e.debut < g.fin && g.debut < e.fin)) gardes.push(e);
    return gardes.sort((a, b) => a.debut - b.debut);
  }

  // Forme de NIR, mois plausible, mais clé fausse : vrai NIR mal saisi ou autre numéro, impossible à trancher.
  // Signalé à l'utilisateur, jamais caviardé d'office → [{ debut, fin }]
  function douteux(texte) {
    const re = TYPES.find(t => t.id === 'nir').re, l = [];
    re.lastIndex = 0;
    for (let m; (m = re.exec(texte));) {
      if (!nir(m[0]) && /^(0[1-9]|1[0-2]|[2-9]\d)$/.test(compact(m[0]).slice(3, 5))) l.push({ debut: m.index, fin: m.index + m[0].length });
    }
    return l;
  }

  MPDS.pdfDonneesPerso = { TYPES, trouver, douteux };
})();
