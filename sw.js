/* Service worker — fonctionnement 100 % hors-ligne après la première visite.
 *
 * MISE À JOUR :
 *  - Modifier index.html, commun/ ou modules/ : rien à faire. Les navigations sont servies en
 *    « réseau d'abord » ; la nouvelle version s'affiche au rechargement suivant.
 *  - Changer la version d'une bibliothèque CDN : mettre à jour l'URL dans
 *    index.html ET dans PRECACHE ci-dessous, PUIS incrémenter VERSION. L'ancien
 *    cache est purgé à l'activation ; les nouvelles libs sont prises au rechargement.
 */
'use strict';

const VERSION = 'mpds-v8';                    // ← nom du cache ; bump si libs CDN changent
const PREFIXE = 'mpds-';                      // seuls les caches de ce préfixe nous appartiennent
const CDN = 'https://cdnjs.cloudflare.com/ajax/libs';
// SheetJS n'est plus publié sur cdnjs depuis 0.18.5 (version vulnérable)
const SHEETJS = 'https://cdn.sheetjs.com/xlsx-0.20.3/package';

// Coquille de l'application + 7 URLs CDN épinglées (6 libs + worker PDF.js).
const PRECACHE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icone.svg',
  './commun/style.css',
  './commun/coeur.js',
  './commun/icones.js',
  './commun/korpus.svg',
  './commun/polices/source-serif-4-latin-600-normal.woff2',
  './commun/polices/source-sans-3-latin-400-normal.woff2',
  './commun/polices/source-sans-3-latin-600-normal.woff2',
  './commun/pdfjs.js',
  './modules/convertir/convertir.css',
  './modules/convertir/partage.js',
  './modules/convertir/convertir.js',
  './modules/convertir/markdown-dom.js',
  './modules/convertir/word-parties.js',
  './modules/convertir/vers-word.js',
  './modules/pdf/pdf.css',
  './modules/pdf/pages.js',
  './modules/pdf/ressources.js',
  './modules/pdf/export.js',
  './modules/pdf/coordonnees.js',
  './modules/pdf/texte.js',
  './modules/pdf/miniatures.js',
  './modules/pdf/actions.js',
  './modules/pdf/annotations.js',
  './modules/pdf/calque.js',
  './modules/pdf/detourage.js',
  './modules/pdf/coffre.js',
  './modules/pdf/signature.js',
  './modules/pdf/tampons.js',
  './modules/pdf/trame.js',
  './modules/pdf/donnees-perso.js',
  './modules/pdf/recherche.js',
  './modules/pdf/caviardage.js',
  './modules/pdf/optimisation.js',
  './modules/pdf/compression.js',
  './modules/pdf/impression.js',
  './modules/pdf/lecture.js',
  './modules/pdf/signets.js',
  './modules/pdf/outils.js',
  './modules/pdf/formulaire.js',
  './modules/pdf/formulaire-export.js',
  './modules/pdf/gabarit.js',
  './modules/pdf/molette.js',
  './modules/pdf/depot.js',
  './modules/pdf/fusion.js',
  './modules/pdf/visionneuse.js',
  './modules/images/images.css',
  './modules/images/metadonnees.js',
  './modules/images/heic.js',
  './modules/images/traitement.js',
  './modules/images/vers-pdf.js',
  './modules/images/images.js',
  './modules/texte/texte.css',
  './modules/texte/outils.js',
  './modules/texte/texte.js',
  `${CDN}/mammoth/1.6.0/mammoth.browser.min.js`,
  `${CDN}/turndown/7.1.2/turndown.min.js`,
  `${CDN}/pdf.js/3.11.174/pdf.min.js`,
  `${CDN}/pdf.js/3.11.174/pdf.worker.min.js`,
  `${SHEETJS}/dist/xlsx.full.min.js`,
  `${CDN}/PapaParse/5.4.1/papaparse.min.js`,
  `${CDN}/jszip/3.10.1/jszip.min.js`,
];
// pdf-lib : précachée car « Enregistrer » est l'action centrale du module PDF (hors ligne dès la 1re
// visite), mais à part : jsDelivr bloqué (proxy) ne doit pas faire échouer tout le précache
// marked (Markdown vers Word et PDF) : même traitement
const PRECACHE_OPTIONNEL = ['https://cdn.jsdelivr.net/npm/@cantoo/pdf-lib@2.11.1/dist/pdf-lib.min.js', 'https://cdn.jsdelivr.net/npm/marked@18.2.0/lib/marked.umd.js'];

const LOCAUX = new Set(PRECACHE.filter(u => /^\.\/.+\.(js|css|woff2)$/.test(u)).map(u => new URL(u, self.location).href));
// Fichiers du précache hors coquille locale : remis en cache à la volée si un cache a été purgé (voir fetch)
const PRECACHES = new Set([...PRECACHE, ...PRECACHE_OPTIONNEL].map(u => new URL(u, self.location).href));

// OCR, lecture HEIC (et pdf-lib, déjà précachée : filet de sécurité) : mis en cache à la volée (voir le gestionnaire
// fetch) au premier usage, pas au préchargement
const NPM = 'https://cdn.jsdelivr.net/npm';
const OCR_PREFIXES = [`${NPM}/tesseract.js@`, `${NPM}/tesseract.js-core@`, `${NPM}/@tesseract.js-data/`, `${NPM}/@cantoo/pdf-lib@`, `${NPM}/marked@`, `${NPM}/libheif-js@`];

// Ajoute au cache les entrées du précache qui y manquent (toutes à l'installation ; les manquantes après
// une purge par l'ancien outil, même origine : les libs chargées à la demande ne seraient sinon jamais rechargées).
async function remplir(cache) {
  const present = new Set((await cache.keys()).map(r => r.url));
  const manque = u => !present.has(new URL(u, self.location).href);
  // mode:'cors' pour les URLs CDN : cdnjs envoie Access-Control-Allow-Origin:*,
  // donc addAll valide les statuts (échoue proprement sur 404) et la réponse
  // n'est pas opaque — les <script crossorigin> et importScripts la réutilisent.
  await cache.addAll(PRECACHE.filter(manque).map(u =>
    new Request(u, { mode: u.startsWith('http') ? 'cors' : 'same-origin' })
  ));
  await Promise.all(PRECACHE_OPTIONNEL.filter(manque).map(u => cache.add(new Request(u, { mode: 'cors' })).catch(() => {})));
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    await remplir(await caches.open(VERSION));
    await self.skipWaiting();
  })());
});

// L'ancien outil (convert-to-markdown) partage l'origine github.io : ne jamais
// toucher à ses caches, seulement aux anciennes versions des nôtres.
// Les fichiers mis en cache au premier usage (OCR, HEIC, marked, pdf-lib) ne sont pas dans le précache :
// on les recopie avant la suppression, sinon l'OCR hors-ligne échouerait après chaque mise à jour.
// shortcut: les anciennes versions de tesseract sont gardées aussi, faute de savoir laquelle servira ; à trier si le cache gonfle.
// Une copie qui échoue (quota…) laisse l'ancien cache en place : la migration est reprise à la navigation suivante (voir fetch).
// toutes : à l'activation, toute autre version ; à la navigation, seulement les plus anciennes (l'ancien worker
// ne doit pas vider le cache d'une version plus récente en cours d'installation). Nom non numérique : NaN, non touché.
const numero = n => Number(n.slice(PREFIXE.length + 1));   // 'mpds-v8' → 8
async function migrer(toutes) {
  const courant = await caches.open(VERSION);
  for (const n of (await caches.keys()).filter(n => n.startsWith(PREFIXE) && n !== VERSION && (toutes || numero(n) < numero(VERSION)))) {
    let complet = true;
    try {
      const ancien = await caches.open(n);
      for (const req of await ancien.keys()) {
        try {
          if (OCR_PREFIXES.some(p => req.url.startsWith(p)) && !(await courant.match(req))) {
            const rep = await ancien.match(req);
            if (rep) await courant.put(req, rep);
          }
        } catch { complet = false; }
      }
    } catch { complet = false; }
    if (complet) await caches.delete(n);
  }
}

self.addEventListener('activate', event => {
  // claim() dans tous les cas : un échec de migration ne doit pas empêcher l'activation
  event.waitUntil(migrer(true).catch(() => {}).finally(() => self.clients.claim()));
});

// Réseau d'abord, revalidé auprès du serveur : un fetch ordinaire passe par le cache HTTP
// du navigateur (GitHub Pages : max-age=600), et une mise à jour restait invisible jusqu'à
// 10 minutes après le déploiement malgré le rechargement.
const frais = req => fetch(req, { cache: 'no-cache' });

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  // Navigations : réseau d'abord (index.html à jour), repli cache hors-ligne.
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const reseau = await frais(req);
        // Seule la vraie page (racine de l'application) est conservée : une 404, un listing de dossier
        // ou une autre page visitée remplacerait sinon l'application hors-ligne.
        const chemin = new URL(req.url).pathname, racine = new URL('./', self.registration.scope).pathname;
        if (reseau.ok && (chemin === racine || chemin === racine + 'index.html')) {
          // Entretien du cache en arrière-plan : un stockage qui refuse d'écrire ne doit pas priver de la page reçue.
          const copie = reseau.clone();   // le corps ne se lit qu'une fois
          event.waitUntil((async () => {
            const cache = await caches.open(VERSION);
            await cache.put('./index.html', copie);   // avant remplir : sinon il la reprendrait du cache HTTP, peut-être périmée
            await remplir(cache);
          })().catch(() => {}));
          event.waitUntil(migrer().catch(() => {}));   // reprend une migration restée incomplète (quota à l'activation)
        }
        return reseau;
      } catch {
        return (await (await caches.open(VERSION)).match('./index.html')) || Response.error();
      }
    })());
    return;
  }

  // Fichiers locaux de l'application (scripts, styles) : réseau d'abord comme les
  // pages, sinon une modification resterait invisible jusqu'au prochain changement
  // de VERSION ; repli sur le cache hors-ligne.
  if (LOCAUX.has(req.url)) {
    event.respondWith((async () => {
      try {
        const reseau = await frais(req);
        if (reseau.ok) { const copie = reseau.clone(); event.waitUntil(caches.open(VERSION).then(c => c.put(req, copie)).catch(() => {})); }
        return reseau;
      } catch {
        return (await (await caches.open(VERSION)).match(req)) || Response.error();
      }
    })());
    return;
  }

  // Tout le reste (libs épinglées, icône, manifeste) : cache d'abord, repli réseau.
  event.respondWith((async () => {
    // Lecture dans NOTRE cache seulement : caches.match() verrait aussi celui de l'ancien outil, qui précache
    // les mêmes libs, et le nôtre ne se reconstruirait jamais.
    const cache = await caches.open(VERSION);
    const enCache = await cache.match(req);
    if (enCache) return enCache;
    const reponse = await fetch(req);
    // Fichiers de l'OCR (~5 Mo), pdf-lib et marked (versions épinglées) : téléchargés au premier
    // usage seulement, puis conservés pour un usage hors-ligne. Le précache est aussi reconstitué ici
    // (cache purgé par l'ancien outil, même origine) : sans cela, plus rien hors-ligne avant la prochaine VERSION.
    // Précache : réponse ok seulement (une erreur ou une réponse opaque en cache casserait un <script crossorigin>).
    if (OCR_PREFIXES.some(p => req.url.startsWith(p)) ? (reponse.ok || reponse.type === 'opaque') : PRECACHES.has(req.url) && reponse.ok) {
      event.waitUntil(cache.put(req, reponse.clone()).catch(() => {}));   // échec d'écriture (quota) : la réponse est servie quand même
    }
    return reponse;
  })());
});
