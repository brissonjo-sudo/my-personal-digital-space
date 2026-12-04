// Outils communs aux tests.
'use strict';

const path = require('path');
const { test: base, expect } = require('@playwright/test');

// Chaque page reçoit les fabriques de fichiers. Font échouer le test : toute
// erreur JS non attrapée, toute violation de la CSP et tout échec de
// vérification d'intégrité (SRI) — sauf si le test les provoque exprès
// (page.securiteAttendue = true). Les violations sont aussi relevées dans
// window.__violationsCsp pour les tests de confidentialité.
const test = base.extend({
  page: async ({ page }, use) => {
    const erreurs = [], securite = [];
    page.on('pageerror', e => erreurs.push(e.message));
    page.on('console', m => {
      if (/Content Security Policy|integrity/i.test(m.text())) securite.push(m.text());
    });
    await page.addInitScript(() => {
      window.__violationsCsp = [];
      document.addEventListener('securitypolicyviolation', e =>
        window.__violationsCsp.push({ directive: e.effectiveDirective, url: e.blockedURI }));
    });
    await page.addInitScript({ path: path.join(__dirname, 'fabriques.js') });
    await use(page);
    expect(erreurs, 'erreurs JavaScript dans la page').toEqual([]);
    if (!page.securiteAttendue) expect(securite, 'violations CSP ou échecs SRI').toEqual([]);
  },
});

// Ouvre l'application et attend que toutes les bibliothèques soient chargées et
// que le module Convertir soit monté.
async function ouvrirApp(page) {
  await page.goto('index.html');
  await page.waitForFunction(() =>
    window.mammoth && window.TurndownService && window.pdfjsLib && window.XLSX && window.Papa && window.JSZip
    && document.getElementById('zone-depot'));
}

// Les JPEG du navigateur portent un profil sRGB (date, textes) que le nettoyage efface en partie : pour comparer octet pour octet,
// le contenu des profils ICC de plus de 131 octets est mis à zéro des deux côtés (les profils courts des fixtures restent comparés).
function sansIcc(octets) {
  const b = Buffer.from(octets), marque = Buffer.from('ICC_PROFILE\0', 'latin1');
  for (let i = b.indexOf(marque); i >= 0; i = b.indexOf(marque, i + 1)) {
    const n = b.readUInt16BE(i - 2) - 16;   // segment : longueur, nom (12), numéro, total, profil
    if (n >= 132) b.fill(0, i + 14, i + 14 + n);
  }
  return [...b];
}

// Validateur de profil ICC (tests seulement) : renvoie la liste des non-conformités, vide si le profil est valide.
// Vérifie l'en-tête (taille, « acsp »), la table (décalages et tailles dans les bornes), la structure de chaque balise mluc, desc et text,
// et la présence de desc, cprt et wtpt (ICC.1:2022, tables des balises obligatoires et types texte).
function validerIcc(profil) {
  const b = Buffer.from(profil), e = [];
  if (b.length < 132) return ['profil trop court'];
  if (b.readUInt32BE(0) !== b.length) e.push('taille de l\'en-tête ≠ taille du profil');
  if (b.toString('latin1', 36, 40) !== 'acsp') e.push('signature acsp absente');
  const n = b.readUInt32BE(128), debut = 132 + 12 * n, vues = new Set();
  if (debut > b.length) return [...e, 'table hors du profil'];
  for (let k = 0; k < n; k++) {
    const t = 132 + 12 * k, sig = b.toString('latin1', t, t + 4), o = b.readUInt32BE(t + 4), s = b.readUInt32BE(t + 8);
    if (o < debut || s < 8 || o + s > b.length) { e.push(sig + ' : décalage ou taille hors bornes'); continue; }
    vues.add(sig);
    const type = b.toString('latin1', o, o + 4);
    if (b.readUInt32BE(o + 4) !== 0) e.push(sig + ' : octets réservés non nuls');
    if (type === 'mluc') {
      const nb = b.readUInt32BE(o + 8);
      if (b.readUInt32BE(o + 12) !== 12) e.push(sig + ' : taille d\'enregistrement mluc ≠ 12');
      else if (nb < 1 || 16 + 12 * nb > s) e.push(sig + ' : enregistrements mluc hors balise');
      else for (let i = 0; i < nb; i++) {
        const r = o + 16 + 12 * i, len = b.readUInt32BE(r + 4), dec = b.readUInt32BE(r + 8);
        if (len % 2 || dec < 16 + 12 * nb || dec + len > s) e.push(sig + ' : texte mluc hors balise');
      }
    } else if (type === 'desc') {
      const c = b.readUInt32BE(o + 8);
      if (c < 1 || 12 + c + 4 + 4 + 3 > s || b[o + 12 + c - 1] !== 0) e.push(sig + ' : desc invalide');
    } else if (type === 'text') {
      if (!b.subarray(o + 8, o + s).includes(0)) e.push(sig + ' : text sans nul final');
    }
  }
  for (const sig of ['desc', 'cprt', 'wtpt']) if (!vues.has(sig)) e.push(sig + ' absente');
  return e;
}

module.exports = { test, expect, ouvrirApp, sansIcc, validerIcc };
