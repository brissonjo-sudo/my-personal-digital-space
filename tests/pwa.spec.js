// PWA : précache par le service worker, puis fonctionnement hors-ligne.
'use strict';

const fs = require('fs');
const path = require('path');
const { test, expect, ouvrirApp } = require('./aide');

// Nom du cache lu dans sw.js : il change à chaque mise à jour de bibliothèque
const CACHE = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8').match(/const VERSION = '([^']+)'/)[1];

test.use({ serviceWorkers: 'allow' });

test('hors-ligne après la première visite', async ({ page, context }) => {
  await ouvrirApp(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(async c => (await (await caches.open(c)).keys()).length >= 11, CACHE)).toBe(true);

  const cache = await page.evaluate(async c => (await (await caches.open(c)).keys()).map(r => r.url), CACHE);
  for (const attendu of ['/app/index.html', '/app/manifest.webmanifest', '/app/icone.svg',
    'xlsx.full.min.js', 'pdf.worker.min.js', 'mammoth.browser.min.js']) {
    expect(cache.some(u => u.endsWith(attendu)), `${attendu} en cache`).toBe(true);
  }

  await context.setOffline(true);
  await page.reload();
  await page.waitForFunction(() => window.XLSX && window.Papa && window.pdfjsLib && window.mammoth);
  const r = await page.evaluate(async () => {
    await traiterFichiers([Fab.texte('hors-ligne.csv', 'a,b\n1,2\n')]);
    return __resume();
  });
  expect(r.journal[0].statut).toBe('ok');
  expect(r.resultats[0].md).toContain('| 1 | 2 |');
});

// Essai réel (Ctrl + molette) : après un déploiement, le rechargement montrait encore l'ancien
// script, servi par le cache HTTP du navigateur (GitHub Pages : max-age=600)
test('page et scripts locaux redemandés au serveur (revalidation), pas pris dans le cache HTTP', async ({ page, context }) => {
  await ouvrirApp(page);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  const [sw] = context.serviceWorkers();
  await sw.evaluate(() => {
    const f = self.fetch; self.__modes = [];
    self.fetch = (r, i) => { self.__modes.push([new URL(r.url || r).pathname, (i && i.cache) || r.cache]); return f.call(self, r, i); };
  });
  await page.goto('index.html');   // navigation ordinaire (un rechargement force déjà la page)
  await expect(page.locator('#zone-depot')).toBeVisible();
  const modes = Object.fromEntries(await sw.evaluate(() => self.__modes));
  expect(modes['/app/index.html']).toBe('no-cache');
  expect(modes['/app/modules/pdf/visionneuse.js']).toBe('no-cache');
  expect(modes['/app/commun/style.css']).toBe('no-cache');
});

test('une page d\'erreur visitée ne remplace pas l\'application hors-ligne', async ({ page, context }) => {
  await ouvrirApp(page);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  const reponse = await page.goto('inexistant.html');   // 404, servie par le SW (réseau d'abord)
  expect(reponse.status()).toBe(404);

  await context.setOffline(true);
  await page.goto('index.html');
  await expect(page.locator('#zone-depot')).toBeVisible();
});

// L'ancien outil (même origine github.io) purge à son activation les caches qui ne sont pas les siens.
// Fichiers qui doivent revenir dans notre cache, dont ceux qu'aucun chargement de page ne demande (worker, pdf-lib, marked)
const RECONSTITUES = ['mammoth.browser.min.js', 'pdf.min.js', 'pdf.worker.min.js', 'xlsx.full.min.js', 'pdf-lib.min.js', 'marked.umd.js', 'icone.svg', 'manifest.webmanifest'];
// (expect.poll : waitForFunction attend bien la promesse d'un prédicat async, mais accepte sa valeur même fausse, sans réessayer)
const reconstitue = page => expect.poll(() => page.evaluate(async ([c, fichiers]) => {
  const u = (await (await caches.open(c)).keys()).map(r => r.url);
  return fichiers.every(f => u.some(x => x.endsWith(f)));
}, [CACHE, RECONSTITUES]), { timeout: 15_000 }).toBe(true);

// Hors ligne : les bibliothèques se chargent et un PDF s'ouvre (worker PDF.js compris)
async function horsLigneOuvrePdf(page, context) {
  await context.setOffline(true);
  await page.reload();
  await page.waitForFunction(() => window.pdfjsLib && window.XLSX && window.mammoth && typeof MPDS !== 'undefined');
  await page.evaluate(() => MPDS.envoyer(Fab.pdf('purge.pdf', [[{ t: 'Apres purge', x: 72, y: 700 }]]), 'pdf'));
  await expect(page.locator('#pdf-canvas')).toBeVisible();
}

test('hors-ligne reconstruit après une purge de tous les caches', async ({ page, context }) => {
  await ouvrirApp(page);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await reconstitue(page);   // précache de départ complet
  await page.evaluate(async () => { for (const n of await caches.keys()) await caches.delete(n); });
  await page.reload();   // en ligne : le SW doit tout remettre en cache
  await reconstitue(page);
  await horsLigneOuvrePdf(page, context);
});

test('hors-ligne reconstruit même si le cache de l\'ancien outil contient les mêmes bibliothèques', async ({ page, context }) => {
  await ouvrirApp(page);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await reconstitue(page);
  await page.evaluate(async c => {   // l'ancien outil précache les mêmes URL de CDN dans son propre cache
    const nous = await caches.open(c), eux = await caches.open('conv-md-v2');
    for (const req of await nous.keys()) if (/\/(__libs__|__sheetjs__)\//.test(req.url)) await eux.put(req, await nous.match(req));
    await caches.delete(c);
  }, CACHE);
  // en ligne, sans recharger la page : « cache d'abord » ne doit pas se contenter du cache de l'autre outil
  const lib = await page.evaluate(async () => (await (await caches.open('conv-md-v2')).keys()).map(r => r.url).find(u => u.endsWith('pdf.min.js')));
  await page.evaluate(u => fetch(u), lib);
  await expect.poll(() => page.evaluate(async ([c, u]) => !!(await (await caches.open(c)).match(u)), [CACHE, lib]), { timeout: 10_000 }).toBe(true);
  await page.reload();
  await reconstitue(page);
  await page.evaluate(() => caches.delete('conv-md-v2'));   // l'ancien outil change de version
  await horsLigneOuvrePdf(page, context);
});

test('un changement de VERSION garde les fichiers vérifiés mis en cache au premier usage (HEIC…), pas les autres', async ({ page, context }) => {
  await ouvrirApp(page);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  const [sw] = context.serviceWorkers();
  const heif = await page.evaluate(() => Object.keys(MPDS.pdfjs.INTEGRITE).find(u => u.endsWith('libheif-bundle.js')));   // fichier à empreinte connue, mis en cache au premier usage
  const garde = await sw.evaluate(async ([v, heif]) => {
    const ocr = OCR_PREFIXES[0] + 'ancien/worker.min.js', autre = 'https://exemple.test/autre.js';   // sans empreinte connue : non recopiés
    const vieux = await caches.open('mpds-v0'); await vieux.put(heif, await fetch(heif)); await vieux.put(ocr, new Response('ocr')); await vieux.put(autre, new Response('x'));
    await caches.open('autre-outil');
    self.dispatchEvent(new ExtendableEvent('activate'));   // rejoue l'activation de la nouvelle version
    for (let i = 0; i < 50 && (await caches.keys()).includes('mpds-v0'); i++) await new Promise(r => setTimeout(r, 100));
    const cache = await caches.open(v);
    return { heif: !!(await cache.match(heif)), ocr: !!(await cache.match(ocr)), autre: !!(await cache.match(autre)), vieux: (await caches.keys()).includes('mpds-v0'), tiers: (await caches.keys()).includes('autre-outil') };
  }, [CACHE, heif]);
  expect(garde).toEqual({ heif: true, ocr: false, autre: false, vieux: false, tiers: true });
});

test('la page d\'un sous-dossier ne remplace pas index.html en cache', async ({ page, context }) => {
  await ouvrirApp(page);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  const [sw] = context.serviceWorkers();
  // le serveur de test renvoie 404 pour un dossier : on simule un listing 200 (python -m http.server)
  await sw.evaluate(() => {
    const f = self.fetch;
    self.fetch = (r, i) => new URL(r.url || r).pathname.endsWith('/commun/') ? Promise.resolve(new Response('<h1>Listing</h1>', { headers: { 'Content-Type': 'text/html' } })) : f.call(self, r, i);
  });
  const reponse = await page.goto('commun/');
  expect(await reponse.text()).toContain('Listing');
  const index = await sw.evaluate(async c => (await (await caches.open(c)).match('./index.html')).text(), CACHE);
  expect(index).not.toContain('Listing');
  expect(index).toContain('mpds-contenu');
});

// Stockage qui refuse d'écrire (quota) : la réponse du réseau doit être servie quand même, l'entretien du cache est secondaire
const QUOTA = "Cache.prototype.put = () => Promise.reject(new DOMException('quota', 'QuotaExceededError')); Cache.prototype.addAll = Cache.prototype.put;";

test('écriture impossible dans le cache : la page en ligne s\'affiche quand même', async ({ page, context }) => {
  await ouvrirApp(page);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  const [sw] = context.serviceWorkers();
  await sw.evaluate(async ([c, quota]) => { await caches.delete(c); (0, eval)(quota); }, [CACHE, QUOTA]);   // cache vide : aucun repli possible
  const reponse = await page.goto('index.html');
  expect(reponse.status()).toBe(200);
  await expect(page.locator('#zone-depot')).toBeVisible();
});

test('écriture impossible dans le cache : une bibliothèque « cache d\'abord » absente se charge quand même', async ({ page, context }) => {
  await ouvrirApp(page);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await expect.poll(() => page.evaluate(async c => (await (await caches.open(c)).keys()).some(r => r.url.endsWith('pdf.min.js')), CACHE)).toBe(true);
  const [sw] = context.serviceWorkers();
  const lib = await sw.evaluate(async ([c, quota]) => {
    const cache = await caches.open(c), req = (await cache.keys()).find(r => r.url.endsWith('pdf.min.js'));
    await cache.delete(req); (0, eval)(quota);
    return req.url;
  }, [CACHE, QUOTA]);
  expect(await page.evaluate(async u => (await fetch(u)).status, lib)).toBe(200);
});

test('une copie impossible à l\'activation ne la bloque pas et garde l\'ancien cache', async ({ page, context }) => {
  await ouvrirApp(page);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  const [sw] = context.serviceWorkers();
  const heif = await page.evaluate(() => Object.keys(MPDS.pdfjs.INTEGRITE).find(u => u.endsWith('libheif-bundle.js')));   // fichier à empreinte connue, mis en cache au premier usage
  const r = await sw.evaluate(async ([c, ocr]) => {
    const vieux = await caches.open('mpds-v0'); await vieux.put(ocr, await fetch(ocr));
    // rejoue l'activation en capturant sa promesse (waitUntil) et en notant l'appel à clients.claim()
    const attente = ExtendableEvent.prototype.waitUntil, claim = Clients.prototype.claim, put = Cache.prototype.put;
    let promesse, claimed = false;
    ExtendableEvent.prototype.waitUntil = function (p) { promesse = p; return attente.call(this, p); };
    Clients.prototype.claim = function () { claimed = true; return claim.call(this); };
    const activer = async () => { claimed = false; self.dispatchEvent(new ExtendableEvent('activate')); let erreur = null; await promesse.catch(e => { erreur = String(e); }); return erreur; };
    Cache.prototype.put = () => Promise.reject(new DOMException('quota', 'QuotaExceededError'));
    const echec = { erreur: await activer(), claimed, garde: (await caches.keys()).includes('mpds-v0') };
    Cache.prototype.put = put;   // stockage rétabli : l'activation suivante réussit
    const reprise = { erreur: await activer(), claimed, garde: (await caches.keys()).includes('mpds-v0'), copie: !!(await (await caches.open(c)).match(ocr)) };
    ExtendableEvent.prototype.waitUntil = attente; Clients.prototype.claim = claim;
    return { echec, reprise };
  }, [CACHE, heif]);
  expect(r.echec).toEqual({ erreur: null, claimed: true, garde: true });
  expect(r.reprise).toEqual({ erreur: null, claimed: true, garde: false, copie: true });
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
});

test('une migration restée incomplète est reprise à la navigation suivante : OCR lisible hors ligne', async ({ page, context }) => {
  await ouvrirApp(page);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  const [sw] = context.serviceWorkers();
  const heif = await page.evaluate(() => Object.keys(MPDS.pdfjs.INTEGRITE).find(u => u.endsWith('libheif-bundle.js')));   // fichier à empreinte connue, mis en cache au premier usage
  const ocr = await sw.evaluate(async ([c, url]) => {
    await (await caches.open('mpds-v0')).put(url, await fetch(url));
    const put = Cache.prototype.put;
    Cache.prototype.put = () => Promise.reject(new DOMException('quota', 'QuotaExceededError'));
    const attente = ExtendableEvent.prototype.waitUntil; let p;
    ExtendableEvent.prototype.waitUntil = function (x) { p = x; return attente.call(this, x); };
    self.dispatchEvent(new ExtendableEvent('activate')); await p;   // activation : la copie échoue
    ExtendableEvent.prototype.waitUntil = attente; Cache.prototype.put = put;   // stockage rétabli
    return url;
  }, [CACHE, heif]);
  await page.goto('index.html');   // navigation racine en ligne : la migration reprend
  await expect.poll(() => sw.evaluate(async ([c, u]) => ({ copie: !!(await (await caches.open(c)).match(u)), vieux: (await caches.keys()).includes('mpds-v0') }), [CACHE, ocr])).toEqual({ copie: true, vieux: false });
  await context.setOffline(true);
  expect((await page.evaluate(async u => (await (await fetch(u)).text()), ocr)).length).toBeGreaterThan(10_000);
});

test('navigation : le cache d\'une version plus récente (en cours d\'installation) n\'est ni vidé ni supprimé', async ({ page, context }) => {
  await ouvrirApp(page);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  const [sw] = context.serviceWorkers();
  const url = await sw.evaluate(async () => {
    const u = OCR_PREFIXES[0] + '9.9.9/recent.js';
    await (await caches.open('mpds-v999')).put(u, new Response('recent'));
    return u;
  });
  await page.goto('index.html');   // navigation racine servie par le worker actuel, plus ancien
  await page.waitForTimeout(1000);
  expect(await sw.evaluate(async u => ({ garde: (await caches.keys()).includes('mpds-v999'), entree: !!(await (await caches.open('mpds-v999')).match(u)) }), url)).toEqual({ garde: true, entree: true });
});

test('OCR disponible hors-ligne après un premier usage', async ({ page, context }) => {
  test.setTimeout(240_000);
  await ouvrirApp(page);
  await page.waitForFunction(() => navigator.serviceWorker.controller);   // requêtes servies par le SW

  const ocrUnScan = async () => {
    await page.evaluate(async () => traiterFichiers([await Fab.pdfScanne('scan.pdf', [['Bonjour Saint-Ouen']])]));
    await page.locator('.journal-actions-item button', { hasText: 'OCR' }).last().click();
    await expect(page.locator('.journal-item').last()).toHaveClass(/ok/, { timeout: 100_000 });
    return page.evaluate(() => resultats[resultats.length - 1].md);
  };

  expect(await ocrUnScan()).toContain('Bonjour Saint-Ouen');   // en ligne : fichiers OCR mis en cache
  const cache = await page.evaluate(async c => (await (await caches.open(c)).keys()).map(r => r.url), CACHE);
  for (const f of ['tesseract.min.js', 'worker.min.js', '.wasm.js']) {
    expect(cache.some(u => u.includes(f)), `${f} en cache`).toBe(true);
  }

  await context.setOffline(true);
  await page.reload();
  await page.waitForFunction(() => window.pdfjsLib && window.JSZip);
  expect(await ocrUnScan()).toContain('Bonjour Saint-Ouen');   // hors-ligne
});

test('écriture de PDF disponible hors-ligne après un premier export', async ({ page, context }) => {
  await ouvrirApp(page);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  const exporter = async () => {
    await page.evaluate(() => MPDS.envoyer(Fab.pdf('h.pdf', [[{ t: 'Hors ligne', x: 72, y: 700 }]]), 'pdf'));
    await expect(page.locator('#pdf-canvas')).toBeVisible();
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Enregistrer le PDF', exact: true }).click()]);
    expect(fs.readFileSync(await dl.path()).subarray(0, 5).toString()).toBe('%PDF-');
  };
  await exporter();   // en ligne : pdf-lib téléchargée puis mise en cache à la volée
  const cache = await page.evaluate(async c => (await (await caches.open(c)).keys()).map(r => r.url), CACHE);
  expect(cache.some(u => u.includes('@cantoo/pdf-lib') && u.endsWith('pdf-lib.min.js'))).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await page.waitForFunction(() => window.pdfjsLib && document.querySelector('#pdf-ouvrir'));   // rechargé sur #/pdf : module PDF monté
  await exporter();   // hors-ligne : la bibliothèque vient du cache
});

test('écriture de PDF hors-ligne dès la première visite (pdf-lib précachée)', async ({ page, context }) => {
  await ouvrirApp(page);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await expect.poll(() => page.evaluate(async c => (await (await caches.open(c)).keys()).some(r => r.url.endsWith('pdf-lib.min.js')), CACHE)).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await page.waitForFunction(() => window.pdfjsLib && typeof MPDS !== 'undefined');
  await page.evaluate(() => MPDS.envoyer(Fab.pdf('premier.pdf', [[{ t: 'Jamais exporte en ligne', x: 72, y: 700 }]]), 'pdf'));
  await expect(page.locator('#pdf-canvas')).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Enregistrer le PDF', exact: true }).click()]);
  expect(fs.readFileSync(await dl.path()).subarray(0, 5).toString()).toBe('%PDF-');
});

test('Markdown vers Word hors-ligne dès la première visite (marked précachée)', async ({ page, context }) => {
  await ouvrirApp(page);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await expect.poll(() => page.evaluate(async c => (await (await caches.open(c)).keys()).some(r => r.url.endsWith('marked.umd.js')), CACHE)).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await ouvrirApp(page);
  await page.evaluate(() => traiterFichiers([Fab.texte('hors-ligne.md', '# Titre\n\nTexte.\n')]));
  const [dl] = await Promise.all([page.waitForEvent('download'),
    page.locator('.journal-item', { hasText: 'hors-ligne.md' }).getByRole('button', { name: 'Word', exact: true }).click()]);
  expect(dl.suggestedFilename()).toBe('hors-ligne.docx');
  expect(fs.readFileSync(await dl.path()).subarray(0, 2).toString()).toBe('PK');
});

test('manifeste installable', async ({ page }) => {
  await ouvrirApp(page);
  const manifeste = await page.evaluate(async () => {
    const href = document.querySelector('link[rel=manifest]').href;
    return (await fetch(href)).json();
  });
  expect(manifeste).toMatchObject({ start_url: './', scope: './', display: 'standalone' });
  expect(manifeste.icons.length).toBeGreaterThan(0);
  // liseuse par défaut (PWA installée, Chrome et Edge sur ordinateur) : « Ouvrir avec » un PDF
  expect(manifeste.file_handlers).toEqual([{ action: './', accept: { 'application/pdf': ['.pdf'] } }]);
});
