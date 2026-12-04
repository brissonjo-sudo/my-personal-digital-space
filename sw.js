/* Service worker — fonctionnement 100 % hors-ligne après la première visite.
 *
 * MISE À JOUR :
 *  - Modifier index.html, commun/ ou modules/ : rien à faire. Les navigations sont servies en
 *    « réseau d'abord » ; la nouvelle version s'affiche au rechargement suivant.
 *  - Changer la version d'une bibliothèque CDN : mettre à jour l'URL dans
 *    index.html (et dans la CSP) ET dans PRECACHE ci-dessous (et son empreinte dans EMPREINTES,
 *    si elle y figure), PUIS incrémenter VERSION. L'ancien
 *    cache est purgé à l'activation ; les nouvelles libs sont prises au rechargement.
 */
'use strict';

const VERSION = 'mpds-v9';                    // ← nom du cache ; bump si libs CDN changent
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
  './commun/cdn-alerte.js',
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
// Empreintes des fichiers chargés par script, copie des tables INTEGRITE de commun/pdfjs.js et de modules/convertir/convertir.js
// (tests/verifier-cdn.js exige l'égalité). La migration ne recopie un fichier que s'il y figure et lui correspond, et la lecture
// « cache d'abord » vérifie les mêmes fichiers. Seules les données de langue de l'OCR (fra.traineddata.gz) n'ont pas d'empreinte :
// elles ne sont pas migrées ; Tesseract les relit depuis son propre cache (IndexedDB) et la PR 7 leur donnera une empreinte.
const EMPREINTES = {
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js': 'sha384-SnzOobpRMLXZ52iJvZm/C0fYw0OQemTXzTjIsdsfMcrCtCEe9qgzxTd3RSklO5x2',
  'https://cdn.jsdelivr.net/npm/@cantoo/pdf-lib@2.11.1/dist/pdf-lib.min.js': 'sha384-BcRbGROz3cx4LSKcOw2L5YxAxiJPWIEmXRMrYbXu87aSiU5uMQ4qB9v8FEjrBhhq',
  'https://cdn.jsdelivr.net/npm/marked@18.2.0/lib/marked.umd.js': 'sha384-DDYDxilZ1LlqPSbaRHlrwh12h+3fUewuQj7HjscrZIWt5bGyQ+n0DHtIoZE3i3zU',
  'https://cdn.jsdelivr.net/npm/libheif-js@1.23.5/libheif-wasm/libheif-bundle.js': 'sha384-QYMUACFeOR9DQlmZGsI+VXolKAMA0hYyiOXLSyd8o5rgrg9L+aKyRZCiiY7RNhPF',
  'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js': 'sha384-EnyY0/GSHQGSxSgMwaIPzSESbqoOLSexfnSMN2AP+39Ckmn92stwABZynq1JyzdT',
  'https://cdnjs.cloudflare.com/ajax/libs/PapaParse/5.4.1/papaparse.min.js': 'sha384-D/t0ZMqQW31H3az8ktEiNb39wyKnS82iFY52QPACM+IjKW3jDUhyIgh2PApRqJZs',
  'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js': 'sha384-+mbV2IY1Zk/X1p/nWllGySJSUN8uMs+gUAN10Or95UBH0fpj6GfKgPmgC5EXieXG',
  'https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.min.js': 'sha384-2BQ3U3OdKOb0Uczxqr41I9UvZkzr4V9Hv8uSzMMZAlmhsFClvdZX5wi5fDCzG+tM',
  'https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/worker.min.js': 'sha384-iUyp1FxLBc4DYaSwxT1/G6elMdSh3vvQffNSmMiySoXDpk2XfS9ZcM4RjPSiqiw3',
  'https://cdn.jsdelivr.net/npm/tesseract.js-core@7.0.0/tesseract-core-simd-lstm.wasm.js': 'sha384-1PHRxr8cs/w6IDh6HZYHEHS+Li9cfjahWYKnioD1xvjs7wZD20qpwhD2+ZvhDmHU',
  'https://cdn.jsdelivr.net/npm/tesseract.js-core@7.0.0/tesseract-core-lstm.wasm.js': 'sha384-ljppwjVnA7rpAU/v9enQiR6pXDStaEAYw9I+7ddiEynJcmDNnjHCmcvizBeO3cSA',
};


// La réponse correspond-elle à l'une des empreintes sha384 de `integrity` (format de l'attribut integrity) ?
// shortcut: seul sha384 est employé par l'application ; sans empreinte sha384, il n'y a rien à vérifier (vrai).
async function verifie(rep, integrity) {
  const attendues = integrity.split(/\s+/).filter(t => t.startsWith('sha384-'));
  if (!attendues.length) return true;
  const h = new Uint8Array(await crypto.subtle.digest('SHA-384', await rep.clone().arrayBuffer()));
  return attendues.includes('sha384-' + btoa(String.fromCharCode(...h)));
}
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

// Installation (y compris quand sw.js change sans que VERSION change : le cache actif est alors celui qu'on met à jour).
// Jamais de suppression avant d'avoir réussi, et jamais de cache à moitié mis à jour :
// 1. tout le précache est téléchargé et écrit par UN SEUL cache.addAll, opération par lot, tout ou rien (spécification Service
//    Worker, « batch cache operations ») : si un téléchargement ou une écriture (quota) échoue, rien n'est modifié et les entrées
//    existantes restent en place ; sinon elles sont toutes remplacées, un poison posé d'avance est donc écrasé. addAll lit lui-même
//    les corps : pas de connexion retenue par un corps non lu. Les réponses CDN restent de type cors.
// 2. puis les autres entrées sont triées. Cette phase ne fait que supprimer : interrompue au milieu, elle laisse un cache sain
//    (au pire, des entrées de plus, retriées à la prochaine installation).
const ESSENTIELS = new Set(PRECACHE.map(u => new URL(u, self.location).href));
async function reinstaller(cache) {
  await cache.addAll(PRECACHE.map(u => new Request(u, { mode: u.startsWith('http') ? 'cors' : 'same-origin', cache: 'no-cache' })));
  // Hors précache, une entrée n'est gardée que si son empreinte est connue et conforme (moteur OCR, libheif, pdf-lib, marked).
  // Les données de langue de l'OCR, sans empreinte avant la PR 7, sont supprimées : Tesseract les relit depuis son IndexedDB.
  for (const req of await cache.keys()) {
    if (ESSENTIELS.has(req.url)) continue;
    const rep = await cache.match(req);
    if (!(EMPREINTES[req.url] && rep && await verifie(rep, EMPREINTES[req.url]))) await cache.delete(req);
  }
  await remplir(cache);   // pdf-lib et marked (précache optionnel) supprimées ci-dessus car altérées, ou jamais reçues
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    await reinstaller(await caches.open(VERSION));
    await self.skipWaiting();
  })());
});

// L'ancien outil (convert-to-markdown) partage l'origine github.io : ne jamais
// toucher à ses caches, seulement aux anciennes versions des nôtres.
// Les fichiers mis en cache au premier usage (HEIC, marked, pdf-lib) ne sont pas dans le précache :
// on les recopie avant la suppression, sinon l'écriture de PDF et l'OCR hors-ligne échoueraient après chaque mise à jour.
// Seuls sont recopiés ceux dont l'empreinte est connue (EMPREINTES : bibliothèques et moteur OCR) et conforme : une entrée
// empoisonnée ne passe pas d'une version à l'autre. Les données de langue de l'OCR, sans empreinte, ne sont pas recopiées.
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
          if (EMPREINTES[req.url] && !(await courant.match(req))) {
            const rep = await ancien.match(req);
            if (rep && await verifie(rep, EMPREINTES[req.url])) await courant.put(req, rep);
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
    // Une entrée altérée (cache réécrit par une page de même origine, corruption) est évincée et redemandée au réseau, au lieu
    // d'être servie : la page la refuserait (SRI) à chaque chargement, sans qu'elle soit jamais remplacée.
    if (enCache) {
      if (await verifie(enCache, req.integrity || EMPREINTES[req.url] || '')) return enCache;
      await cache.delete(req).catch(() => {});
    }
    const reponse = await fetch(req);
    // Fichiers de l'OCR (~5 Mo), pdf-lib et marked (versions épinglées) : téléchargés au premier
    // usage seulement, puis conservés pour un usage hors-ligne. Le précache est aussi reconstitué ici
    // (cache purgé par l'ancien outil, même origine) : sans cela, plus rien hors-ligne avant la prochaine VERSION.
    // Réponse ok seulement, pour tous : une erreur ou une réponse opaque (illisible, donc invérifiable) en cache casserait un <script crossorigin>.
    if ((OCR_PREFIXES.some(p => req.url.startsWith(p)) || PRECACHES.has(req.url)) && reponse.ok) {
      event.waitUntil(cache.put(req, reponse.clone()).catch(() => {}));   // échec d'écriture (quota) : la réponse est servie quand même
    }
    return reponse;
  })());
});
