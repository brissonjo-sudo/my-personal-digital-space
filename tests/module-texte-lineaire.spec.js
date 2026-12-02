// Module Texte : nettoyage et casse « phrase » en temps linéaire (longues suites d'espaces ou de lignes vides),
// résultat identique à l'ancienne version ; « Tout remplacer » ne doit pas écraser ce qui a été tapé pendant le calcul.
'use strict';

const fs = require('fs');
const vm = require('vm');
const { test, expect, ouvrirApp } = require('./aide');

const zone = page => page.locator('#txt-source');

test.beforeEach(async ({ page }) => {
  await ouvrirApp(page);
  await page.locator('.rail-lien[data-module="texte"]').click();
  await expect(zone(page)).toBeVisible();
});

test('équivalence : nettoyer (recoller, lignes vides) et casse « phrase » donnent le même résultat que l\'ancienne version', async ({ page }) => {
  const r = await page.evaluate(() => {
    // Anciennes versions (expressions régulières), recopiées telles quelles
    const PUCE = /^\s*([-•*–]|\d+[.)])\s/;
    const ancienLignes = t => t.replace(/\r\n?/g, '\n').split(/\n[ \t]*\n/).map(p => {
      const sorties = [];
      for (const l of p.split('\n')) {
        const cur = sorties[sorties.length - 1];
        if (!cur || PUCE.test(l)) { sorties.push([l]); continue; }
        const k = cur.length - 1, prec = cur[k];
        if (/\p{L}-$/u.test(prec) && /^\s*\p{Ll}/u.test(l)) { cur[k] = prec.slice(0, -1); cur.push(l.trimStart()); }
        else { cur[k] = prec.replace(/[ \t]+$/, ''); cur.push(' ' + l.trimStart()); }
      }
      return sorties.map(c => c.join('')).join('\n');
    }).join('\n\n');
    const ancienVides = t => t.replace(/\r\n?/g, '\n').replace(/\n[ \t]*(\n[ \t]*)+\n/g, '\n\n').replace(/^\s*\n/, '').replace(/\n\s*$/, '\n');
    const ancienPhrase = t => t.toLocaleLowerCase('fr').replace(/(^\s*|[.!?…]\s+|\n\s*)(\p{L})/gu, (m, avant, l) => avant + l.toLocaleUpperCase('fr'));

    const alphabet = ['a', 'b', 'É', 'é', 'ß', 'ǆ', '1', '-', '.', '!', '?', '…', '«', '•', ' ', ' ', '\t', '\n', '\n', '\n', '\r', ' ', ' ', ' ', '﻿', '🙂', '𝒜', '\ud83d', '́'];
    let graine = 12345;
    const hasard = n => { graine = (graine * 1103515245 + 12345) & 0x7fffffff; return graine % n; };
    const textes = ['', '\n', ' ', 'a', '\n\nbonjour. salut\n\n\nça va ?  oui…  non', '  .  \n  é', 'Le conseil muni-\ncipal a voté\nle budget  primitif.   \n- point\n\n\nfin',
      '. a', '\n \n x\n ', 'a \n \nb', 'x\n\n\n', '\n\n\nx', 'a-\n\tb', '𝒜. 🙂\n𝒜'];
    for (let i = 0; i < 1500; i++) textes.push(Array.from({ length: hasard(40) }, () => alphabet[hasard(alphabet.length)]).join(''));
    const O = MPDS.texteOutils, diff = [];
    for (const t of textes) {
      if (O.nettoyer(t, { lignes: true }) !== ancienLignes(t)) diff.push(['lignes', t]);
      if (O.nettoyer(t, { vides: true }) !== ancienVides(t)) diff.push(['vides', t]);
      if (O.casse(t, 'phrase') !== ancienPhrase(t)) diff.push(['phrase', t]);
    }
    return { n: textes.length, diff: diff.slice(0, 5).map(([op, t]) => op + ' ' + JSON.stringify(t)) };
  });
  expect(r.diff).toEqual([]);
  expect(r.n).toBeGreaterThan(1000);
});

test('temps : 40 000 lignes vides, 40 000 lignes d\'une espace insécable, une ligne de 40 000 espaces, chacune sous 300 ms', async ({ page }) => {
  const r = await page.evaluate(() => {
    const n = 4e4, tout = { lignes: true, espaces: true, vides: true, insecables: true };
    const cas = {
      'lignes vides': '\n'.repeat(n) + '1',
      'lignes d\'une espace insécable': 'x' + '\n '.repeat(n) + 'y',
      'ligne de 40 000 espaces': 'a' + ' '.repeat(n) + 'b\nc',
    };
    const O = MPDS.texteOutils, ms = {};
    for (const [nom, t] of Object.entries(cas)) {
      const d = performance.now();
      O.nettoyer(t, tout); O.nettoyer(t, { lignes: true }); O.nettoyer(t, { vides: true }); O.casse(t, 'phrase');
      ms[nom] = Math.round(performance.now() - d);
    }
    return ms;
  });
  for (const [nom, ms] of Object.entries(r)) expect(ms, nom + ' : ' + ms + ' ms').toBeLessThan(300);
});

// Même mesure dans Node (moteur V8 plus récent que celui du navigateur de test) : `/[ \t]+$/` y est quadratique
// sur une longue suite d'espaces, ce que ce navigateur-ci ne montre pas
test('temps, dans Node : mêmes cas sous 300 ms', () => {
  const ctx = { MPDS: {}, Intl, URL, Blob: class {} };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(require('path').join(__dirname, '..', 'modules', 'texte', 'outils.js'), 'utf8'), ctx);
  const O = ctx.MPDS.texteOutils, n = 4e4, tout = { lignes: true, espaces: true, vides: true, insecables: true };
  const cas = { 'lignes vides': '\n'.repeat(n) + '1', 'espaces insécables': 'x' + '\n\u00A0'.repeat(n) + 'y', '40 000 espaces': 'a' + ' '.repeat(n) + 'b\nc' };
  for (const [nom, t] of Object.entries(cas)) {
    const d = Date.now();
    O.nettoyer(t, tout); O.nettoyer(t, { lignes: true }); O.nettoyer(t, { vides: true }); O.casse(t, 'phrase');
    expect(Date.now() - d, nom).toBeLessThan(300);
  }
});

test('« Tout remplacer » : un texte modifié pendant le calcul n\'est pas écrasé', async ({ page }) => {
  await page.evaluate(() => {   // calcul ralenti : le temps de taper pendant que le worker travaille
    const executer = MPDS.texteOutils.executer;
    MPDS.texteOutils.executer = async (...a) => { const r = await executer(...a); await new Promise(ok => setTimeout(ok, 600)); return r; };
  });
  await zone(page).fill('un chat et un chien');
  await page.locator('#txt-motif').fill('chat'); await page.locator('#txt-par').fill('lapin');
  await page.getByRole('button', { name: 'Tout remplacer', exact: true }).click();
  await zone(page).fill('texte tapé pendant le calcul');
  await expect(page.locator('#txt-etat')).toHaveText('Texte ou réglages modifiés pendant le calcul : relancez.');
  await expect(zone(page)).toHaveValue('texte tapé pendant le calcul');
  // Sans modification pendant le calcul, le remplacement s'applique toujours
  await page.locator('#txt-motif').fill('tapé'); await page.locator('#txt-par').fill('écrit');
  await page.getByRole('button', { name: 'Tout remplacer', exact: true }).click();
  await expect(page.locator('#txt-etat')).toHaveText('1 remplacement(s).');
  await expect(zone(page)).toHaveValue('texte écrit pendant le calcul');
});

test('« Comparer » : un texte modifié pendant la comparaison, rien affiché', async ({ page }) => {
  await page.evaluate(() => {
    const executer = MPDS.texteOutils.executer;
    MPDS.texteOutils.executer = async (...a) => { const r = await executer(...a); await new Promise(ok => setTimeout(ok, 600)); return r; };
  });
  await zone(page).fill('un chat'); await page.locator('#txt-autre').fill('un chien');
  await page.getByRole('button', { name: 'Comparer', exact: true }).click();
  await page.locator('#txt-autre').fill('un lapin');
  await expect(page.locator('#txt-etat')).toHaveText('Texte modifié pendant la comparaison : relancez.');
  await expect(page.locator('#txt-diff')).toBeHidden();
});

// Même texte, mais un réglage corrigé pendant le calcul : l'ancien résultat ne doit pas être appliqué sous les nouveaux réglages
for (const [nom, corriger] of [
  ['« Remplacer par »', page => page.locator('#txt-par').fill('souris')],
  ['le motif', page => page.locator('#txt-motif').fill('chien')],
  ['« Expression régulière »', page => page.locator('#txt-regex').check()],
  ['« Respecter majuscules et minuscules »', page => page.locator('#txt-casse').check()],
]) {
  test('« Tout remplacer » : ' + nom + ' corrigé pendant le calcul → rien appliqué', async ({ page }) => {
    await page.evaluate(() => {
      const executer = MPDS.texteOutils.executer;
      MPDS.texteOutils.executer = async (...a) => { const r = await executer(...a); await new Promise(ok => setTimeout(ok, 600)); return r; };
    });
    await zone(page).fill('un chat et un chien');
    await page.locator('#txt-motif').fill('chat'); await page.locator('#txt-par').fill('lapin');
    await page.getByRole('button', { name: 'Tout remplacer', exact: true }).click();
    await corriger(page);
    await expect(page.locator('#txt-etat')).toHaveText('Texte ou réglages modifiés pendant le calcul : relancez.');
    await expect(zone(page)).toHaveValue('un chat et un chien');
  });
}
