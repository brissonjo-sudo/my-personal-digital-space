// Vérifie les empreintes SRI d'index.html contre les fichiers réellement servis
// par les CDN (lancé par la CI, qui a accès à Internet), et que tout script venant
// d'un CDN en a une. Affiche l'empreinte réelle en cas d'écart.
//
//   node tests/verifier-cdn.js               contrôles + téléchargements
//   node tests/verifier-cdn.js --sans-reseau contrôles de cohérence seulement
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const RACINE = path.resolve(__dirname, '..');
// Sources de l'application : index.html + scripts locaux (tables INTEGRITE dans commun/pdfjs.js et
// modules/convertir/convertir.js) + sw.js (table EMPREINTES)
const fichiersApp = dossier => fs.readdirSync(path.join(RACINE, dossier), { withFileTypes: true })
  .flatMap(e => e.isDirectory() ? fichiersApp(path.join(dossier, e.name)) : e.name.endsWith('.js') ? [path.join(dossier, e.name)] : []);
const html = ['index.html', 'sw.js', ...fichiersApp('commun'), ...fichiersApp('modules')]
  .map(f => fs.readFileSync(path.join(RACINE, f), 'utf8')).join(String.fromCharCode(10));
const sw   = fs.readFileSync(path.join(RACINE, 'sw.js'), 'utf8');
const URL_CDN = /https:\/\/(?:cdnjs\.cloudflare\.com\/ajax\/libs|cdn\.jsdelivr\.net\/npm|cdn\.sheetjs\.com\/xlsx-[^/]+\/package)\/[^'"`\s]+/g;

let erreurs = 0;
const erreur = msg => { console.error('✘ ' + msg); erreurs++; };

// Empreinte déclarée pour chaque URL : une ligne qui porte à la fois l'URL et
// l'empreinte (balise <script integrity> ou entrée de la table INTEGRITE)
const empreintes = new Map();
for (const ligne of html.split('\n')) {
  const url = (ligne.match(URL_CDN) || [])[0];
  const sri = (ligne.match(/sha384-[A-Za-z0-9+/=]+/) || [])[0];
  if (!url || !sri) continue;
  if (empreintes.has(url) && empreintes.get(url) !== sri) erreur(`empreintes différentes pour ${url}`);
  empreintes.set(url, sri);
}

// Toute balise <script> externe porte une empreinte, et son URL exacte figure dans le script-src de la CSP
// (cdnjs et SheetJS y sont limités aux fichiers chargés : une balise ajoutée sans la CSP serait bloquée)
const csp = (fs.readFileSync(path.join(RACINE, 'index.html'), 'utf8').match(/http-equiv="Content-Security-Policy" content="([^"]+)"/) || [])[1] || '';
const sources = ((csp.match(/script-src ([^;]+)/) || [])[1] || '').split(/\s+/);
if (sources.includes("'unsafe-inline'")) erreur("script-src contient 'unsafe-inline'");
for (const balise of html.match(/<script\b[^>]*\bsrc="https:[^>]*>/g) || []) {
  if (!/\bintegrity="sha384-/.test(balise)) erreur(`balise sans empreinte : ${balise}`);
  const url = balise.match(/\bsrc="([^"]+)"/)[1];
  if (!sources.includes(url) && !sources.some(h => /^https:\/\/[^/]+$/.test(h) && url.startsWith(h + '/'))) erreur(`balise absente du script-src de la CSP : ${url}`);
}

// Table EMPREINTES du service worker : exactement les entrées des tables INTEGRITE de commun/pdfjs.js et de
// modules/convertir/convertir.js (sinon la migration perdrait des fichiers, ou en recopierait sans les vérifier)
const table = (texte, nom) => new Map([...(texte.match(new RegExp(`const ${nom} = \\{([\\s\\S]*?)\\};`)) || [, ''])[1].matchAll(/'(https:[^']+)': '(sha384-[^']+)'/g)].map(m => [m[1], m[2]]));
const tableSw = table(sw, 'EMPREINTES');
const tablesApp = new Map([...table(fs.readFileSync(path.join(RACINE, 'commun', 'pdfjs.js'), 'utf8'), 'INTEGRITE'), ...table(fs.readFileSync(path.join(RACINE, 'modules', 'convertir', 'convertir.js'), 'utf8'), 'INTEGRITE')]);
if (!tableSw.size) erreur('table EMPREINTES introuvable dans sw.js');
for (const [url, sri] of tablesApp) if (tableSw.get(url) !== sri) erreur(`INTEGRITE (pdfjs.js, convertir.js) absente ou différente dans EMPREINTES (sw.js) : ${url}`);
for (const [url, sri] of tableSw) if (tablesApp.get(url) !== sri) erreur(`EMPREINTES (sw.js) absente de INTEGRITE (pdfjs.js, convertir.js) ou différente : ${url}`);

// Tout script .js venant d'un CDN (dans la page ou le service worker) a une
// empreinte : sinon il pourrait s'exécuter sans vérification
const CDN_SW = Object.fromEntries([...sw.matchAll(/^const (CDN|NPM|SHEETJS) = '([^']+)'/gm)].map(m => [m[1], m[2]]));
const urlsSw = [...sw.matchAll(/`\$\{(CDN|NPM|SHEETJS)\}(\/[^`]+)`/g)].map(m => CDN_SW[m[1]] + m[2]);
for (const url of new Set([...(html.match(URL_CDN) || []), ...urlsSw])) {
  if (url.endsWith('.js') && !empreintes.has(url)) erreur(`script de CDN sans empreinte : ${url}`);
}

console.log(`${empreintes.size} fichiers avec empreinte`);

(async () => {
  if (!process.argv.includes('--sans-reseau')) {
    for (const [url, attendue] of empreintes) {
      const rep = await fetch(url);
      if (!rep.ok) { erreur(`${url} : HTTP ${rep.status}`); continue; }
      const reelle = 'sha384-' + crypto.createHash('sha384').update(Buffer.from(await rep.arrayBuffer())).digest('base64');
      if (reelle === attendue) console.log(`✔ ${url}`);
      else erreur(`${url}\n    déclarée : ${attendue}\n    réelle   : ${reelle}`);
    }
  }
  if (erreurs) { console.error(`\n${erreurs} problème(s)`); process.exit(1); }
  console.log('Empreintes conformes');
})();
