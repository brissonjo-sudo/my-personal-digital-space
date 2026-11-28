// Module Texte : compteur, nettoyage (copie de PDF, espaces, insécables), casse, lignes, rechercher/remplacer
// (littéral, expression régulière, expression invalide, expression pathologique interrompue), comparaison mot
// à mot, annulation, fichier ouvert (encodage détecté) et téléchargé, texte de 1 Mo.
'use strict';

const fs = require('fs');
const { test, expect, ouvrirApp } = require('./aide');

const NBSP = String.fromCharCode(0xA0), FINE = String.fromCharCode(0x202F);
const zone = page => page.locator('#txt-source');
const etat = page => page.locator('#txt-etat');
const bouton = (page, nom) => page.getByRole('button', { name: nom, exact: true });

test.beforeEach(async ({ page }) => {
  await ouvrirApp(page);
  await page.locator('.rail-lien[data-module="texte"]').click();
  await expect(zone(page)).toBeVisible();
});

test('compteur : caractères, mots, lignes, paragraphes, temps de lecture', async ({ page }) => {
  await expect(page.locator('#txt-compteur')).toHaveText('0 caractères (0 sans espaces) · 0 mots · 0 lignes · 0 paragraphes');
  await zone(page).fill("L'état, le porte-monnaie : 3 mots ?\n\nDeux 👍🏽.");
  await expect(page.locator('#txt-compteur')).toHaveText('44 caractères (35 sans espaces) · 6 mots · 3 lignes · 2 paragraphes · lecture : moins d\'une minute');
});

test('nettoyer une copie de PDF, puis annuler ; une retouche à la main vide l\'annulation', async ({ page }) => {
  const source = 'Le conseil muni-\ncipal a voté\nle budget  primitif.   \n- premier point\n- second point\n\n\n\nQuestion ?\nRéponse : « oui » ; fin !\nhttps://exemple.fr à 10:30';
  await zone(page).fill(source);
  await page.locator('#txt-n-lignes').check();   // décochée par défaut : une liste collée ne doit pas être recollée par surprise
  await page.locator('#txt-n-insecables').check();
  await bouton(page, 'Nettoyer').click();
  await expect(etat(page)).toHaveText('Texte nettoyé.');
  expect(await zone(page).inputValue()).toBe('Le conseil municipal a voté le budget primitif.\n- premier point\n- second point\n\n'
    + `Question${FINE}? Réponse${NBSP}: «${NBSP}oui${NBSP}»${FINE}; fin${FINE}! https://exemple.fr à 10:30`);
  await bouton(page, 'Annuler').click();
  expect(await zone(page).inputValue()).toBe(source);
  await expect(bouton(page, 'Annuler')).toBeDisabled();
  await bouton(page, 'Nettoyer').click();
  await expect(bouton(page, 'Annuler')).toBeEnabled();
  await zone(page).press('End');
  await zone(page).pressSequentially(' ajout');
  await expect(bouton(page, 'Annuler')).toBeDisabled();   // l'annulation n'efface pas ce qui vient d'être tapé
});

test('casse et lignes', async ({ page }) => {
  await zone(page).fill("l'ÉTAT de la ville. bonjour ! ça va");
  const cas = { 'MAJUSCULES': "L'ÉTAT DE LA VILLE. BONJOUR ! ÇA VA", 'minuscules': "l'état de la ville. bonjour ! ça va",
    'Début de phrase': "L'état de la ville. Bonjour ! Ça va", 'Chaque Mot': "L'État De La Ville. Bonjour ! Ça Va" };
  for (const [nom, attendu] of Object.entries(cas)) {
    await bouton(page, nom).click();
    expect(await zone(page).inputValue()).toBe(attendu);
  }
  await zone(page).fill('poire\nÉcole\nabricot\n10 rue\n2 rue\npoire\necole');
  await bouton(page, 'Trier (A → Z)').click();
  expect(await zone(page).inputValue()).toBe('2 rue\n10 rue\nabricot\nÉcole\necole\npoire\npoire');
  await bouton(page, 'Retirer les doublons').click();
  await expect(etat(page)).toHaveText('1 ligne(s) en double retirée(s).');
  expect(await zone(page).inputValue()).toBe('2 rue\n10 rue\nabricot\nÉcole\necole\npoire');
  await bouton(page, 'Inverser l\'ordre').click();
  expect(await zone(page).inputValue()).toBe('poire\necole\nÉcole\nabricot\n10 rue\n2 rue');
  // texte collé terminé par un saut de ligne : il reste à la fin, pas de ligne vide en tête
  await zone(page).fill('b\na\n');
  await bouton(page, 'Trier (A → Z)').click();
  expect(await zone(page).inputValue()).toBe('a\nb\n');
  await bouton(page, 'Inverser l\'ordre').click();
  expect(await zone(page).inputValue()).toBe('b\na\n');
});

test('comparer : les différences reconstruisent exactement les deux textes (300 cas aléatoires)', async ({ page }) => {
  const erreurs = await page.evaluate(() => {
    const mots = ['le', 'la', 'chat', 'chien', 'mange', 'dort', ' ', '  ', '\n', 'é'], alea = n => Array.from({ length: n }, () => mots[Math.floor(Math.random() * mots.length)]).join('');
    let ko = 0;
    for (let i = 0; i < 300; i++) {
      const a = alea(Math.floor(Math.random() * 40)), b = i % 2 ? alea(Math.floor(Math.random() * 40)) : a.replace(/chat/g, 'chien');
      const d = MPDS.texteOutils.difference(a, b);
      if (d.filter(([o]) => o !== '+').map(x => x[1]).join('') !== a || d.filter(([o]) => o !== '-').map(x => x[1]).join('') !== b) ko++;
    }
    return ko;
  });
  expect(erreurs).toBe(0);
});

test('rechercher et remplacer : littéral, expression régulière, erreurs, expression pathologique interrompue', async ({ page }) => {
  const motif = page.locator('#txt-motif'), par = page.locator('#txt-par'), remplacer = bouton(page, 'Tout remplacer');
  await zone(page).fill('Prix : 3.50 € ; prix (TTC) : 4.20 €');
  await motif.fill('prix'); await par.fill('$1 Tarif');
  await remplacer.click();
  await expect(etat(page)).toHaveText('2 remplacement(s).');
  expect(await zone(page).inputValue()).toBe('$1 Tarif : 3.50 € ; $1 Tarif (TTC) : 4.20 €');   // littéral : « $1 » non interprété
  await motif.fill(' (TTC) : 4.'); await par.fill(' : 9.');   // parenthèses et point : caractères littéraux
  await remplacer.click();
  await expect(zone(page)).toHaveValue('$1 Tarif : 3.50 € ; $1 Tarif : 9.20 €');
  await zone(page).fill('Jean Dupont\nMarie Durand');
  await page.locator('#txt-regex').check(); await page.locator('#txt-casse').check();
  await motif.fill('^(\\p{Lu}\\p{Ll}+) (?<nom>\\p{Lu}\\w+)$'); await par.fill('$<nom>, $1 ($$)');
  await remplacer.click();
  await expect(zone(page)).toHaveValue('Dupont, Jean ($)\nDurand, Marie ($)');
  // $2 sans second groupe : laissé tel quel (jamais la position ni le texte entier)
  await zone(page).fill('abc');
  await motif.fill('(a)'); await par.fill('[$2|$1]');
  await remplacer.click();
  await expect(zone(page)).toHaveValue('[$2|a]bc');
  await motif.fill('(');
  await remplacer.click();
  await expect(etat(page)).toHaveClass(/txt-erreur/);
  await expect(etat(page)).toContainText('Expression régulière invalide');
  await motif.fill('');
  await remplacer.click();
  await expect(etat(page)).toHaveText('Indiquez le texte à rechercher.');
  // retour arrière catastrophique : le worker est interrompu, la page reste utilisable, le texte intact
  const texte = 'a'.repeat(40) + '!';
  await zone(page).fill(texte);
  await motif.fill('^(a+)+$');
  await remplacer.click();
  expect(await page.evaluate(() => 1 + 1)).toBe(2);
  await expect(etat(page)).toContainText('Opération interrompue au bout de 5 s', { timeout: 10000 });
  expect(await zone(page).inputValue()).toBe(texte);
  await expect(remplacer).toBeEnabled();
});

test('comparer : différences mot à mot, HTML affiché en texte, textes identiques', async ({ page }) => {
  await zone(page).fill('Le chat dort sur le canapé.\nFin.');
  await page.locator('#txt-autre').fill('Le chien dort sur le <img src=x onerror="window.__pwn=1"> canapé.\nFin.');
  await bouton(page, 'Comparer').click();
  await expect(etat(page)).toHaveText('2 ajout(s), 1 retrait(s) : ajouts soulignés en vert, retraits barrés en rouge.');
  const diff = page.locator('#txt-diff');
  await expect(diff.locator('del')).toHaveText(['chat']);
  await expect(diff.locator('ins')).toHaveText(['chien', '<img src=x onerror="window.__pwn=1"> ']);
  await expect(diff).toHaveText('Le chatchien dort sur le <img src=x onerror="window.__pwn=1"> canapé.\nFin.');
  expect(await diff.locator('img').count()).toBe(0);
  expect(await page.evaluate(() => window.__pwn)).toBeUndefined();
  await page.locator('#txt-autre').fill('Le chat dort sur le canapé.\nFin.');
  await bouton(page, 'Comparer').click();
  await expect(etat(page)).toHaveText('Les deux textes sont identiques.');
  // trop différents : message, pas d'exception
  await zone(page).fill(Array.from({ length: 3000 }, (_, k) => 'a' + k).join(' '));
  await page.locator('#txt-autre').fill(Array.from({ length: 3000 }, (_, k) => 'b' + k).join(' '));
  await bouton(page, 'Comparer').click();
  await expect(etat(page)).toContainText('Textes trop différents');
});

test('fichier ouvert (Windows-1252 détecté), téléchargé sous son nom ; passerelle MPDS.envoyer', async ({ page }) => {
  // « Été à Noël » en Windows-1252
  const octets = Buffer.from([0xC9, 0x74, 0xE9, 0x20, 0xE0, 0x20, 0x4E, 0x6F, 0xEB, 0x6C]);
  await page.locator('#txt-fichier').setInputFiles({ name: 'notes.md', mimeType: 'text/markdown', buffer: octets });
  await expect(etat(page)).toHaveText('« notes.md » ouvert.');
  expect(await zone(page).inputValue()).toBe('Été à Noël');
  await bouton(page, 'MAJUSCULES').click();
  const [dl] = await Promise.all([page.waitForEvent('download'), bouton(page, 'Télécharger').click()]);
  expect(dl.suggestedFilename()).toBe('notes.md');
  expect(fs.readFileSync(await dl.path(), 'utf8')).toBe('ÉTÉ À NOËL');
  await page.locator('.rail-lien[data-module="convertir"]').click();
  await page.evaluate(() => MPDS.envoyer(Fab.texte('autre.txt', 'Envoyé par un autre module'), 'texte'));
  expect(await zone(page).inputValue()).toBe('Envoyé par un autre module');
  await bouton(page, 'Annuler').click();
  expect(await zone(page).inputValue()).toBe('ÉTÉ À NOËL');
});

test('texte de 1 Mo : compteur, nettoyage et remplacement sans blocage', async ({ page }) => {
  const ligne = 'Ligne de texte avec quelques  espaces en trop et une césu-\nre au milieu.\n';
  const gros = ligne.repeat(Math.ceil(1e6 / ligne.length));
  await page.evaluate(t => { const z = document.getElementById('txt-source'); z.value = t; z.dispatchEvent(new Event('input')); }, gros);
  await expect(page.locator('#txt-compteur')).toContainText(`${new Intl.NumberFormat('fr-FR').format(gros.length)} caractères`);
  await page.locator('#txt-n-lignes').check();
  await bouton(page, 'Nettoyer').click();
  await expect(etat(page)).toHaveText('Texte nettoyé.');
  await page.locator('#txt-motif').fill('césure');
  await page.locator('#txt-par').fill('coupure');
  await bouton(page, 'Tout remplacer').click();
  await expect(etat(page)).toHaveText(`${new Intl.NumberFormat('fr-FR').format(Math.ceil(1e6 / ligne.length))} remplacement(s).`);
});
