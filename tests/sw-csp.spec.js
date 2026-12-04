// Service worker : intégrité du cache ; CSP sans 'unsafe-inline' en script-src et chemins restreints.
'use strict';

const fs = require('fs');
const path = require('path');
const { test, expect, ouvrirApp } = require('./aide');

const CACHE = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8').match(/const VERSION = '([^']+)'/)[1];
const INDEX = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');   // brut : les CDN n'y sont pas réécrits

test.use({ serviceWorkers: 'allow' });

async function pret(page) {
  await ouvrirApp(page);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await expect.poll(() => page.evaluate(async c => (await (await caches.open(c)).keys()).length > 50, CACHE)).toBe(true);
}

// ---- C2 : une entrée empoisonnée du cache est évincée, pas servie ----

test('une entrée empoisonnée de pdf.min.js et du worker est remplacée : PDF.js fonctionne au chargement suivant', async ({ page }) => {
  await pret(page);
  const urls = await page.evaluate(async c => (await (await caches.open(c)).keys()).map(r => r.url).filter(u => /pdf(\.worker)?\.min\.js$/.test(u)), CACHE);
  expect(urls).toHaveLength(2);
  await page.evaluate(async ([c, urls]) => {
    const cache = await caches.open(c);
    for (const u of urls) await cache.put(u, new Response('window.__faux = 1;', { headers: { 'Content-Type': 'text/javascript', 'Access-Control-Allow-Origin': '*' } }));
  }, [CACHE, urls]);

  await page.reload();
  await page.waitForFunction(() => window.pdfjsLib && document.getElementById('zone-depot'), null, { timeout: 15_000 });
  await page.evaluate(() => MPDS.envoyer(Fab.pdf('sain.pdf', [[{ t: 'Sain', x: 72, y: 700 }]]), 'pdf'));
  await expect(page.locator('#pdf-canvas')).toBeVisible();
  expect(await page.evaluate(() => window.__faux)).toBeUndefined();
  await expect.poll(() => page.evaluate(async ([c, urls]) => {
    const cache = await caches.open(c);
    return Promise.all(urls.map(async u => { const r = await cache.match(u); return r ? (await r.text()).includes('__faux') : null; }));
  }, [CACHE, urls]), { timeout: 10_000 }).toEqual([false, false]);
});

// ---- C2 : migrer ne recopie que ce dont l'empreinte est connue et conforme ----

test('un changement de VERSION ne recopie pas une entrée empoisonnée ni une entrée sans empreinte', async ({ page, context }) => {
  await pret(page);
  const [sw] = context.serviceWorkers();
  const [heif, lib] = await page.evaluate(() => ['libheif-bundle.js', 'pdf-lib.min.js'].map(f => Object.keys(MPDS.pdfjs.INTEGRITE).find(u => u.endsWith(f))));
  const r = await sw.evaluate(async ([c, heif, lib]) => {
    const tesseract = OCR_PREFIXES[0] + '9.9.9/worker.min.js';
    const courant = await caches.open(c);
    await courant.delete(lib);   // absente du cache courant : seule la migration pourrait la recopier
    const vieux = await caches.open('mpds-v0');
    await vieux.put(heif, await fetch(heif));                 // conforme
    await vieux.put(lib, new Response('POISON'));             // empoisonnée
    await vieux.put(tesseract, new Response('ocr'));          // aucune empreinte connue
    self.dispatchEvent(new ExtendableEvent('activate'));
    for (let i = 0; i < 100 && (await caches.keys()).includes('mpds-v0'); i++) await new Promise(r => setTimeout(r, 100));
    const texte = async u => { const x = await courant.match(u); return x ? (await x.text()).slice(0, 6) : null; };
    return { vieux: (await caches.keys()).includes('mpds-v0'), heif: !!(await courant.match(heif)), lib: await texte(lib), tesseract: await texte(tesseract) };
  }, [CACHE, heif, lib]);
  expect(r).toEqual({ vieux: false, heif: true, lib: null, tesseract: null });
});

// ---- C9 : une réponse opaque n'est pas mise en cache ----

test('réponse opaque d\'un fichier OCR : non mise en cache ; réponse ok : mise en cache', async ({ page, context }) => {
  await pret(page);
  const [sw] = context.serviceWorkers();
  const origine = new URL(page.url()).origin.replace('localhost', '127.0.0.1');   // autre origine : no-cors donne une réponse opaque
  const base = `${origine}/__npm__/tesseract.js@7.0.0/dist/worker.min.js`;
  await sw.evaluate(o => { OCR_PREFIXES.push(o + '/__npm__/'); }, origine);
  await page.goto('inexistant.txt');   // page 404 sans CSP, contrôlée par le worker : la requête vers l'autre origine n'est pas bloquée
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  const r = await page.evaluate(async b => {
    const opaque = await fetch(b + '?a', { mode: 'no-cors' });
    const ok = await fetch(b + '?b', { mode: 'cors' });
    return { type: opaque.type, ok: ok.ok };
  }, base);
  expect(r).toEqual({ type: 'opaque', ok: true });
  await expect.poll(() => sw.evaluate(async ([c, b]) => ({ opaque: !!(await (await caches.open(c)).match(b + '?a')), ok: !!(await (await caches.open(c)).match(b + '?b')) }), [CACHE, base])).toEqual({ opaque: false, ok: true });
});

// ---- C7 : script-src sans 'unsafe-inline' ----

test('CSP : pas de \'unsafe-inline\' en script-src, un gestionnaire en ligne injecté ne s\'exécute pas', async ({ page }) => {
  page.securiteAttendue = true;   // la violation est provoquée exprès
  await ouvrirApp(page);
  const csp = await page.evaluate(() => document.querySelector('meta[http-equiv="Content-Security-Policy"]').content);
  const scriptSrc = csp.split(';').map(s => s.trim()).find(s => s.startsWith('script-src '));
  expect(scriptSrc).not.toContain("'unsafe-inline'");
  await page.evaluate(() => {
    const b = document.createElement('button');
    b.setAttribute('onclick', 'window.__xss = 1');
    document.body.append(b);
    b.click();
  });
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
  await expect.poll(() => page.evaluate(() => window.__violationsCsp.map(v => v.directive))).toContain('script-src-attr');
});

// L'avertissement des balises CDN (qui passait par des attributs onerror=) : conservé, bibliothèque absente ou altérée
const BIBLIOTHEQUES = [
  ['mammoth', '**/__libs__/mammoth/**'], ['Turndown', '**/__libs__/turndown/**'], ['PDF.js', '**/__libs__/pdf.js/3.11.174/pdf.min.js'],
  ['SheetJS', '**/__sheetjs__/dist/xlsx.full.min.js'], ['PapaParse', '**/__libs__/PapaParse/**'], ['JSZip', '**/__libs__/jszip/**'],
];

for (const [nom, motif] of BIBLIOTHEQUES) {
  for (const mode of ['bloquée', 'altérée']) {
    test(`avertissement « CDN : ${nom} introuvable ou altéré » quand la bibliothèque est ${mode}`, async ({ page }) => {
      page.securiteAttendue = true;   // l'échec du SRI est provoqué exprès
      const messages = [];
      page.on('console', m => { if (m.type() === 'warning') messages.push(m.text()); });
      await page.route(motif, r => mode === 'bloquée' ? r.abort() : r.fulfill({ status: 200, contentType: 'text/javascript', body: '/* altéré */' }));
      await page.goto('index.html');
      await expect.poll(() => messages).toContain(`CDN : ${nom} introuvable ou altéré`);
    });
  }
}

// ---- C8 : script-src ne couvre que les fichiers réellement chargés sur cdnjs et SheetJS ----
// (le serveur de test réécrit ces URLs vers localhost : la politique est donc éprouvée sur une page vide
// qui reçoit la CSP brute d'index.html, et sur de vraies URLs de CDN interceptées)

test('CSP : cdnjs et SheetJS limités aux fichiers chargés ; jsDelivr inchangé', async ({ page }) => {
  page.securiteAttendue = true;   // les blocages sont provoqués exprès
  const csp = INDEX.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  const balises = [...INDEX.matchAll(/<script\b[^>]*\bsrc="(https:[^"]+)"/g)].map(m => m[1]);
  expect(balises).toHaveLength(6);
  await page.route('**/app/csp-essai.html', r => r.fulfill({ contentType: 'text/html', body: `<!DOCTYPE html><meta http-equiv="Content-Security-Policy" content="${csp}"><body>` }));
  await page.route(/^https:\/\/(cdnjs\.cloudflare\.com|cdn\.sheetjs\.com|cdn\.jsdelivr\.net)\//, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
  await page.goto('csp-essai.html');
  const essai = url => page.evaluate(u => new Promise(ok => {
    const s = document.createElement('script');
    s.onload = () => ok('chargé'); s.onerror = () => ok('bloqué'); s.src = u; document.head.append(s);
  }), url);

  for (const url of balises) expect(await essai(url), url).toBe('chargé');
  expect(await essai('https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.min.js')).toBe('chargé');
  expect(await essai('https://cdnjs.cloudflare.com/ajax/libs/autre/1.0.0/autre.min.js')).toBe('bloqué');
  expect(await essai('https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/autre.js')).toBe('bloqué');
  expect(await essai('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js')).toBe('bloqué');   // chargé par fetch + blob:, pas par balise
  expect(await essai('https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/autre.js')).toBe('bloqué');
});

// ---- D1 : le moteur OCR (empreintes connues) survit à un changement de VERSION ----

test('un changement de VERSION recopie les vrais fichiers du moteur OCR (Tesseract 7.0.0), pas les données de langue', async ({ page, context }) => {
  await pret(page);
  const [sw] = context.serviceWorkers();
  const [urls, langue] = await page.evaluate(() => [Object.keys(INTEGRITE).filter(u => u.includes('tesseract')), OCR.langues + '/fra.traineddata.gz']);
  expect(urls).toHaveLength(4);   // tesseract.min.js, worker.min.js, deux tesseract-core*.wasm.js
  const r = await sw.evaluate(async ([c, urls, langue]) => {
    const courant = await caches.open(c), vieux = await caches.open('mpds-v0');
    for (const u of urls) { await courant.delete(u); await vieux.put(u, await fetch(u)); }
    await vieux.put(langue, new Response('donnees'));   // aucune empreinte : non recopiée
    self.dispatchEvent(new ExtendableEvent('activate'));
    for (let i = 0; i < 100 && (await caches.keys()).includes('mpds-v0'); i++) await new Promise(r => setTimeout(r, 100));
    return { vieux: (await caches.keys()).includes('mpds-v0'), moteur: await Promise.all(urls.map(async u => !!(await courant.match(u)))), langue: !!(await courant.match(langue)) };
  }, [CACHE, urls, langue]);
  expect(r).toEqual({ vieux: false, moteur: [true, true, true, true], langue: false });
});

// ---- D2 / D4 : réinstallation sans changement de VERSION (sw.js modifié, même nom de cache) ----
// L'installation est rejouée par un événement 'install' sur le worker actif : le cache actif est celui qu'elle met à jour.

test('réinstallation sans changer VERSION : le moteur OCR et libheif (empreinte conforme) restent en cache, la langue part', async ({ page, context }) => {
  await pret(page);
  const [sw] = context.serviceWorkers();
  const [urls, langue] = await page.evaluate(() => [
    [...Object.keys(INTEGRITE).filter(u => u.includes('tesseract')), Object.keys(MPDS.pdfjs.INTEGRITE).find(u => u.endsWith('libheif-bundle.js'))], OCR.langues + '/fra.traineddata.gz']);
  expect(urls).toHaveLength(5);
  const r = await sw.evaluate(async ([c, urls, langue]) => {
    let cache = await caches.open(c);
    for (const u of urls) await cache.put(u, await fetch(u));   // comme après un premier usage en ligne
    await cache.put(langue, new Response('donnees'));
    const attente = ExtendableEvent.prototype.waitUntil; let p;
    ExtendableEvent.prototype.waitUntil = function (x) { p = x; return attente.call(this, x); };
    self.dispatchEvent(new ExtendableEvent('install'));
    let erreur = null; await p.catch(e => { erreur = String(e); });
    ExtendableEvent.prototype.waitUntil = attente;
    cache = await caches.open(c);   // nouvelle poignée : l'ancienne verrait encore un cache supprimé
    return { erreur, gardes: await Promise.all(urls.map(async u => !!(await cache.match(u)))), langue: !!(await cache.match(langue)), total: (await cache.keys()).length };
  }, [CACHE, urls, langue]);
  expect(r.erreur).toBeNull();
  expect(r.gardes).toEqual([true, true, true, true, true]);
  expect(r.langue).toBe(false);
  expect(r.total).toBeGreaterThan(50);
});

// Rejoue l'installation sur le worker actif ; renvoie l'erreur éventuelle
const REINSTALLER = async () => {
  const attente = ExtendableEvent.prototype.waitUntil; let p;
  ExtendableEvent.prototype.waitUntil = function (x) { p = x; return attente.call(this, x); };
  self.dispatchEvent(new ExtendableEvent('install'));
  let erreur = null; await p.catch(e => { erreur = String(e); });
  ExtendableEvent.prototype.waitUntil = attente;
  return erreur;
};
// Empreinte de chaque entrée du cache : url, type de la réponse et SHA-256 du corps
const INSTANTANE = async c => {
  const cache = await caches.open(c), r = {};
  for (const k of await cache.keys()) {
    const rep = await cache.match(k);
    r[k.url] = rep.type + ' ' + [...new Uint8Array(await crypto.subtle.digest('SHA-256', await rep.arrayBuffer()))].map(x => x.toString(16).padStart(2, '0')).join('');
  }
  return r;
};

test('réinstallation en échec (CDN du précache injoignable) : le cache actif n\'est pas modifié, l\'application se charge hors ligne', async ({ page, context }) => {
  await pret(page);
  const [sw] = context.serviceWorkers();
  const avant = await sw.evaluate(INSTANTANE, CACHE);
  // un fichier du précache injoignable (connexion refusée), propre à ce worker : ne gêne pas les tests lancés en parallèle
  await sw.evaluate(() => { PRECACHE.push('http://127.0.0.1:9/injoignable.js'); });
  const erreur = await sw.evaluate(REINSTALLER);
  expect(erreur).not.toBeNull();
  expect(await sw.evaluate(INSTANTANE, CACHE)).toEqual(avant);
  await context.setOffline(true);
  await page.reload();
  await ouvrirApp(page);
});

test('réinstallation en échec d\'écriture (quota dépassé en cours de route) : cache actif identique octet pour octet, application hors ligne', async ({ page, context }) => {
  test.setTimeout(90_000);
  await pret(page);
  const [sw] = context.serviceWorkers();
  // état « ancien » reconnaissable : index.html et un script locaux portent un marqueur que la nouvelle version n'a pas ;
  // le worker PDF.js (1 Mo, écrit après eux) est réduit à presque rien, pour que sa réécriture dépasse le quota
  await sw.evaluate(async c => {
    const cache = await caches.open(c);
    for (const u of ['index.html', 'commun/coeur.js']) {
      const k = (await cache.keys()).find(r => r.url.endsWith('/' + u));
      await cache.put(k, new Response((await (await cache.match(k)).text()) + '\n<!-- ANCIEN -->', { headers: (await cache.match(k)).headers }));
    }
    const worker = (await cache.keys()).find(r => r.url.endsWith('/pdf.worker.min.js'));
    await cache.put(worker, new Response('/* ancien */', { headers: (await cache.match(worker)).headers }));
  }, CACHE);
  const avant = await sw.evaluate(INSTANTANE, CACHE);
  const cdp = await context.newCDPSession(page);
  const origine = new URL(page.url()).origin;
  const { usage } = await cdp.send('Storage.getUsageAndQuota', { origin: origine });
  // marge inférieure à la croissance du worker : index.html et les scripts s'écrivent avant, puis une écriture dépasse le quota
  await cdp.send('Storage.overrideQuotaForOrigin', { origin: origine, quotaSize: usage + 30_000 });
  let erreur;
  try { erreur = await sw.evaluate(REINSTALLER); } finally { await cdp.send('Storage.overrideQuotaForOrigin', { origin: origine }); }
  expect(erreur, 'le dépassement de quota doit faire échouer l\'installation').toMatch(/quota/i);
  expect(await sw.evaluate(INSTANTANE, CACHE)).toEqual(avant);
  await context.setOffline(true);
  await page.reload();
  await ouvrirApp(page);
  expect(await page.evaluate(async () => (await (await fetch('commun/coeur.js')).text()).endsWith('<!-- ANCIEN -->'))).toBe(true);
});

test('réinstallation sans changer VERSION : poison posé d\'avance (précache, entrées à empreinte) remplacé ou supprimé', async ({ page, context }) => {
  await pret(page);
  const [sw] = context.serviceWorkers();
  const hors = await page.evaluate(() => [Object.keys(MPDS.pdfjs.INTEGRITE).find(u => u.endsWith('libheif-bundle.js')), Object.keys(INTEGRITE).find(u => u.endsWith('tesseract/dist/worker.min.js') || u.endsWith('dist/worker.min.js'))]);
  const r = await sw.evaluate(async ([c, hors]) => {
    let cache = await caches.open(c);
    const cibles = [...(await cache.keys()).map(k => k.url).filter(u => /(pdf-lib\.min\.js|commun\/coeur\.js|icone\.svg|pdf\.min\.js)$/.test(u)), ...hors];
    for (const u of cibles) await cache.put(u, new Response('POISON'));
    const attente = ExtendableEvent.prototype.waitUntil; let p;
    ExtendableEvent.prototype.waitUntil = function (x) { p = x; return attente.call(this, x); };
    self.dispatchEvent(new ExtendableEvent('install')); await p;
    ExtendableEvent.prototype.waitUntil = attente;
    cache = await caches.open(c);   // nouvelle poignée : l'ancienne verrait encore un cache supprimé
    const empoisonnees = [];
    for (const k of await cache.keys()) if ((await (await cache.match(k)).clone().text()).slice(0, 6) === 'POISON') empoisonnees.push(k.url);
    return { cibles: cibles.length, empoisonnees, hors: await Promise.all(hors.map(async u => !!(await cache.match(u)))), total: (await cache.keys()).length };
  }, [CACHE, hors]);
  expect(r.cibles).toBe(6);
  expect(r.empoisonnees).toEqual([]);
  expect(r.hors).toEqual([false, false]);   // supprimées : retéléchargées au prochain usage
  expect(r.total).toBeGreaterThan(50);
  await page.reload();   // l'application repart du cache réparé
  await ouvrirApp(page);
});

test("addAll (mode cors) stocke les réponses d'un CDN d'une autre origine en type cors", async ({ page, context }) => {
  await pret(page);
  const [sw] = context.serviceWorkers();
  const url = new URL(page.url()).origin.replace('localhost', '127.0.0.1') + '/__libs__/pdf.js/3.11.174/pdf.min.js';   // autre origine, comme un CDN
  const type = await sw.evaluate(async u => {
    const cache = await caches.open('essai-cors');
    await cache.addAll([new Request(u, { mode: 'cors', cache: 'no-cache' })]);
    const t = (await cache.match(u)).type;
    await caches.delete('essai-cors');
    return t;
  }, url);
  expect(type).toBe('cors');
});
