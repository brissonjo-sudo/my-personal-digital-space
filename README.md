# My Personal Digital Space

[![Tests](https://github.com/brissonjo-sudo/my-personal-digital-space/actions/workflows/tests.yml/badge.svg)](https://github.com/brissonjo-sudo/my-personal-digital-space/actions/workflows/tests.yml)

Une boîte à outils numérique personnelle — **100 % locale, sans installation, sans serveur.** Vos fichiers ne quittent jamais votre appareil.

> 🚧 **En développement.** « My Personal Digital Space » (MPDS) est le nom définitif. Issu de [convert-to-markdown](https://github.com/brissonjo-sudo/convert-to-markdown), qui reste disponible tel quel.

| Module | État |
| --- | --- |
| 📝 **Convertir** : documents bureautiques → Markdown | ✅ disponible |
| 📝 **Convertir** : Markdown → Word (`.docx`) ou PDF (impression), aperçu mis en forme | ✅ disponible |
| 📑 **PDF** : visionneuse (pages, miniatures, zoom) | ✅ disponible |
| 📑 **PDF** : gérer les pages (tout sélectionner, pivoter, supprimer, réordonner, extraire, enregistrer) ; **imprimer** (bouton ou Ctrl+P) ; **copier le texte** et **suivre les liens** avec l'outil Sélection ; « Fermer » vide l'écran ; **liseuse par défaut** possible (voir « Hors ligne ») ; **mode fusion** (« Fusionner des PDF ») : les PDF glissés à la chaîne s'ajoutent au lieu de remplacer le document, et leur ordre se choisit sur une planche de petites miniatures, par fichier ou par page | ✅ disponible |
| 📑 **PDF** : annoter (surligneur, texte, dessin, gomme, annuler/rétablir), figé dans la page à l'export | ✅ disponible |
| 📑 **PDF** : signer (dessin ou image au fond retiré ; enregistrable sur l'appareil, chiffrée par une phrase secrète) et tamponner (10 tampons), figés dans la page à l'export | ✅ disponible |
| 📑 **PDF** : caviarder (zones tracées à la main, posées par recherche d'un mot ou sur les données personnelles repérées : e-mail, téléphone, NIR, IBAN, plaque ; la page caviardée devient une image : le texte masqué n'existe plus dans le fichier) | ✅ disponible |
| 📑 **PDF** : compresser (sans perte, contenu inchangé ; ou pages en image, pour les scans), poids avant / après affichés | ✅ disponible |
| 📑 **PDF** : remplir les formulaires (AcroForm : texte, cases, boutons radio, listes), aplatis à l'export ; PDF chiffrés sans mot de passe d'ouverture pris en charge (testé sur fichiers générés, pas encore sur de vrais Cerfa) | ✅ disponible |
| 📑 → 📝 **Passerelle** : « Convertir en Markdown » envoie le PDF tel qu'affiché (pages, annotations, formulaire) au module Convertir, en mémoire | ✅ disponible |
| 🔤 **Texte** : compter, nettoyer une copie de PDF, changer la casse, trier et dédoublonner des lignes, rechercher et remplacer (expressions régulières comprises), comparer deux versions mot à mot | ✅ disponible |
| 🖼️ **Images** : retirer les métadonnées sans perte (position GPS, appareil, dates, vidéo cachée), redimensionner, compresser, convertir (JPEG, PNG, WebP ; photos HEIC de l'iPhone lues), par lot en `.zip` ; « Créer un PDF » (une page A4 par image, sans métadonnées) ; « Lire le texte » envoie l'image au module Convertir (OCR) | ✅ disponible |

---

## 📝 Module Convertir

### ✨ Comment l'utiliser

1. **Ouvrez** l'application et choisissez **Convertir** dans la barre latérale
2. **Ajoutez** vos documents : glissez-les dans la zone de dépôt, cliquez pour les choisir, ou **collez** (Ctrl+V) un texte copié depuis Word, un mail ou une page web
3. *(Facultatif)* **Cochez** « En-tête Obsidian » si vous rangez vos notes dans Obsidian
4. **Récupérez** vos `.md` — un par un, ou tous en `.zip`

PDF scanné ou photo de document : cliquez sur **« Reconnaître le texte (OCR) »** dans le journal de conversion.

### 📄 Markdown → Word / PDF (sens inverse)

1. **Déposez** un fichier `.md`, **collez** un texte, ou partez d'un document déjà converti : chaque ligne du journal porte les boutons **Word** et **PDF**.
2. **Word** enregistre un `.docx` : titres (styles Titre 1 à 6 de Word), gras, italique, barré, code, listes à puces et numérotées imbriquées (chaque liste numérotée repart de son premier numéro), listes de tâches (☐ / ☒), tableaux (ligne d'en-tête répétée sur chaque page, alignement des colonnes), liens, citations, séparateurs, images (celles extraites par la conversion, ou intégrées en `data:` ; PNG, JPEG, GIF, les autres formats passent en PNG). Aucune métadonnée (auteur, dates) n'est écrite.
3. **PDF** ouvre la fenêtre d'impression du navigateur avec le document seul, mis en page (A4, marges 2 cm) : choisissez **« Enregistrer au format PDF »**. Le texte reste sélectionnable.
4. Dans l'**aperçu**, le bouton **« Mis en forme »** affiche le document comme il sera exporté.

Le HTML présent dans le Markdown est montré comme du texte, jamais interprété ; seuls les liens `http`, `https` et `mailto` restent cliquables. Un en-tête YAML (propriétés Obsidian) n'est pas repris dans le document.

---

## 🖼️ Module Images

1. **Choisissez** Images dans la barre latérale, puis **ajoutez** vos images (clic ou glisser-déposer, jusqu'à 100 à la fois).
2. **Choisissez** le traitement :
   - **Retirer les métadonnées seulement** : l'image n'est pas réencodée, sa qualité ne change pas. JPEG et PNG : seul ce qui sert à l'affichage est gardé (liste blanche : tables de l'image, profil de couleur) ; tout le reste est retiré, y compris la vidéo ou les images cachées après la fin du fichier (« photos animées », profondeur). Autres formats : réencodés en PNG.
   - **Redimensionner, compresser ou convertir** : côté le plus long ou pourcentage (jamais agrandie), format JPEG, WebP ou PNG (pour les captures d'écran et les logos : une photo en PNG pèse 5 à 15 fois plus, sans regagner la qualité perdue), qualité réglable. Un résultat plus lourd que l'original s'affiche en orange, avec un avis. Le réencodage retire aussi toutes les métadonnées et redresse la photo selon son orientation. Résultat plus lourd que l'original à taille et format égaux : l'original est gardé, sans ses métadonnées.
3. **Traitez**, puis **téléchargez** chaque image, ou tout en `.zip`.
4. Ou bien **Créer un PDF** : une page A4 par image, dans l'ordre de la liste, en portrait ou en paysage selon l'image, agrandie ou réduite pour remplir la page (marge de 10 mm). Les photos sont redressées et réencodées en JPEG, les captures et logos (PNG, GIF, BMP) gardés sans perte en PNG ; aucune métadonnée ne passe dans le PDF ; au plus 300 ppp, une image plus fine est réduite. Le PDF s'ouvre dans le module **PDF** : réordonnez, compressez, enregistrez. Une image illisible est sautée et nommée.

Photo tournée par son EXIF (portrait pris au téléphone) : en retrait sans perte, un EXIF minimal ne contenant **que l'orientation** est réécrit, pour qu'elle reste droite ; rien d'autre ne subsiste (ni position, ni appareil, ni date).

**Photos HEIC (iPhone)** : lues dans l'application. Safari les décode lui-même ; ailleurs, la bibliothèque libheif (≈ 2 Mo) est téléchargée au premier HEIC traité, vérifiée par son empreinte, puis gardée pour l'usage hors ligne. La photo est redressée selon la rotation enregistrée dans le fichier, et les photos 10 bits sont prises en charge. Le navigateur ne sait pas écrire le HEIC : la photo sort en JPEG, sans aucune métadonnée (le retrait sans perte est impossible pour ce format). Pas d'aperçu dans la liste hors Safari : l'image est lue au traitement.

---

## 🔤 Module Texte

Collez, tapez ou ouvrez un `.txt` / `.md` (encodage détecté), puis :
- **Compteur** : caractères (avec et sans espaces), mots (« l'état » et « porte-monnaie » comptent pour un), lignes, paragraphes, temps de lecture.
- **Nettoyer** : recoller les lignes d'un copier-coller de PDF (paragraphes et listes respectés ; une césure suivie d'une minuscule est retirée), espaces en double, lignes vides en trop ; en option, espaces insécables françaises (fine avant `; ! ?`, insécable avant `:` et `»`, après `«`), posées seulement à la place d'une espace existante (`10:30` et `https://` restent intacts).
- **Casse** : MAJUSCULES, minuscules, début de phrase, Chaque Mot.
- **Lignes** : trier (ordre français, nombres dans l'ordre numérique : 2 avant 10), retirer les doublons, inverser.
- **Rechercher et remplacer** : texte littéral (par défaut) ou expression régulière (`^` et `$` en début et fin de ligne, `$1`, `$<nom>` dans le remplacement), avec ou sans respect des majuscules. Une expression trop coûteuse est interrompue au bout de 5 s, le texte reste intact.
- **Comparer** avec une autre version : différences mot à mot, ajouts soulignés en vert, retraits barrés en rouge.

**Annuler** revient sur les 20 dernières opérations, tant que le texte n'a pas été retouché à la main. **Copier** et **Télécharger** portent sur le texte entier. Rien n'est conservé : fermer l'onglet efface le texte.

---

## ⬛ Caviarder un PDF

1. Ouvrez le PDF dans le module **PDF**.
2. **Caviarder (R)** : tracez des rectangles noirs sur ce qui doit disparaître. Ou **Rechercher et caviarder** : saisissez un nom, une adresse, un numéro ; la recherche ignore majuscules, accents, espaces et tirets, trouve un mot coupé en fin de ligne (avec ou sans trait d'union), et regarde aussi les commentaires, les champs de formulaire et les adresses des liens. Ou **Repérer les données personnelles**, dans le même panneau : e-mails, téléphones français, NIR (numéro de sécurité sociale) et IBAN dont la clé de contrôle est juste, plaques d'immatriculation (AB-123-CD) ; le résultat les compte par type avant que rien ne soit posé. Un numéro en forme de NIR dont la clé est fausse est signalé « à vérifier » mais pas noirci : à vous de trancher. **Les noms, adresses et organisations ne sont pas repérés** (il faudrait un modèle de reconnaissance de langue, absent du navigateur) : cherchez-les par leur nom. Vérifiez chaque page : une zone en trop se retire (Sélection puis Suppr), Ctrl+Z retire tout le lot.
3. **Enregistrez** : le fichier s'appelle « … (caviardé).pdf ».

Ce qui est garanti : chaque page qui porte une zone noire est **reconstruite en image** (200 ppp), zones noircies dans les pixels. Le texte, les polices, les liens et les annotations d'origine de cette page **ne sont plus dans le fichier** : copier-coller ou chercher ne retrouve rien. Le fichier exporté est relu avant d'être proposé ; s'il restait du texte sur une page caviardée, l'export serait refusé. Les métadonnées du document (titre, auteur…) ne sont jamais recopiées.

Limites : le texte des pages caviardées n'est plus sélectionnable et le fichier grossit ; les pages sans texte (scans) ne peuvent pas être cherchées, la recherche le signale : caviardez-les à la main ; les valeurs saisies dans un formulaire ne figurent pas sur une page caviardée (enregistrez d'abord le formulaire rempli, rouvrez-le, puis caviardez). Un terme cherché qui reste lisible ailleurs (zone retirée exprès) est signalé à l'enregistrement.

---

## 🗜️ Compresser un PDF

1. Ouvrez le PDF dans le module **PDF**, puis **Compresser**.
2. Choisissez la résolution (150, 100 ou 72 ppp) et la qualité des pages en image, puis **Calculer**. Les deux modes sont calculés, leur poids est affiché à côté de celui du document.
3. **Enregistrez** le mode qui vous convient : le fichier s'appelle « … (compressé).pdf ». Sans gain, rien n'est proposé.

- **Sans perte** : le fichier est réécrit à l'identique, flux non compressés passés en compression sans perte, objets regroupés. Signets, formulaires, pièces jointes et métadonnées restent ; le fichier produit est relu (mêmes pages, mêmes dimensions) avant d'être proposé. Gain souvent faible (mesuré sur 26 PDF réels : 1,7 % en médiane, au plus 11 %), fort sur un fichier aux images non compressées (78 % sur l'un d'eux). Disponible seulement pour le fichier tel qu'ouvert : après une modification (pages, annotations, formulaire), enregistrez, rouvrez le fichier enregistré, puis compressez. La protection d'un PDF à mot de passe propriétaire n'est pas conservée, et une signature électronique ne serait plus valide : c'est signalé.
- **Pages en image** : chaque page devient une image JPEG, comme au caviardage (zones caviardées comprises). Très efficace sur les scans (47 à 93 % à 100 ppp sur 7 PDF réels sur 8) ; le texte n'est plus sélectionnable ni cherchable, et les signets ne sont pas conservés. Sur un document surtout textuel, le résultat est souvent plus lourd : c'est dit, et rien n'est proposé.

---

## 🔒 Confidentialité — 100 % local

**Vos fichiers ne quittent jamais votre appareil.**

Toute la conversion s'effectue dans votre navigateur, y compris la reconnaissance de texte (OCR). Aucun fichier n'est envoyé sur un serveur, aucune donnée n'est collectée, aucun cookie n'est posé.

**Signature enregistrée** : seulement si vous cochez « Enregistrer sur cet appareil ». Elle est alors chiffrée dans le navigateur (AES-GCM 256 bits, clé tirée de votre phrase secrète par PBKDF2-SHA-256, 600 000 itérations) puis rangée dans le stockage local de ce navigateur, sur cet appareil uniquement. La phrase n'est jamais conservée : oubliée, la signature est perdue (redessinez-la). « Oublier la signature enregistrée » l'efface ; vider les données du site aussi.

Cette promesse n'est pas seulement tenue par le code : **le navigateur l'impose**.
- Il **bloque toute connexion** vers un autre serveur que ceux qui fournissent les composants de l'outil, en lecture seule. Même un composant piraté ne pourrait pas envoyer vos documents ailleurs.
- Chaque composant téléchargé est **vérifié** : s'il a été modifié, il est refusé et ne s'exécute pas.

Détails techniques : voir [Sécurité](#sécurité).

✅ Adapté pour : arrêtés municipaux, rapports internes, documents administratifs, données RH, courriers confidentiels.

---

## 📋 Formats pris en charge

| Catégorie | Extensions | Ce qui est restitué | Moteur |
| --- | --- | --- | --- |
| Markdown | `.md`, `.markdown` | Repris tel quel, pour l'exporter en Word ou en PDF | — |
| Word | `.docx` | Titres, listes, tableaux (cellules fusionnées comprises), images (extraites en fichiers), notes de bas de page | mammoth.js + Turndown |
| LibreOffice Writer | `.odt` | Titres, mise en forme, listes, tableaux, images, notes de bas de page | JSZip |
| PDF (texte) | `.pdf` | Titres, paragraphes, listes ; en-têtes et pieds de page répétés retirés | PDF.js |
| PDF scanné | `.pdf` | Texte reconnu par **OCR** (français), à la demande, sur votre appareil — document entier ou seulement les pages scannées d'un PDF texte (annexe signée, courrier numérisé) | PDF.js + Tesseract.js |
| Tableur (Excel, LibreOffice Calc) | `.xlsx`, `.xls`, `.ods` | Une section par feuille, valeurs telles qu'affichées (dates, montants, %) | SheetJS 0.20 |
| Données tabulaires | `.csv`, `.tsv` | Tableau ; séparateur et encodage détectés | PapaParse |
| PowerPoint | `.pptx` | Titres, puces, tableaux, images, notes de l'orateur, dans l'ordre réel | JSZip |
| LibreOffice Impress | `.odp` | Titres, puces, tableaux, images, notes de l'orateur | JSZip |
| Photo de document | `.png`, `.jpg`, `.jpeg`, `.webp` | Texte reconnu par **OCR** (français), à la demande | Tesseract.js |
| Texte | `.txt` | Texte brut | Natif |
| Page web | `.html`, `.htm` | Structure, tableaux, images intégrées (extraites en fichiers) | Turndown |
| Courriel | `.eml` | Expéditeur, destinataires, date, objet, corps (version HTML de préférence), images intégrées ; pièces jointes extraites dans `pieces-jointes/<document>/` | Natif + Turndown |
| Livre numérique | `.epub` | Chapitres dans l'ordre de lecture, titres, images | JSZip + Turndown |

Les **images** des documents sont enregistrées à côté du Markdown, dans `images/<document>/`, avec des liens relatifs : un document qui contient des images se télécharge en `.zip` (le `.md` et son dossier d'images).

---

## 🔧 Fonctionnalités

- ✅ **Plusieurs fichiers à la fois** : glisser-déposer ou sélecteur classique, jusqu'à 4 conversions en parallèle
- ✅ **Coller (Ctrl+V)** un texte copié depuis Word, un mail ou une page web : converti directement en Markdown (une capture d'écran collée passe par l'OCR)
- ✅ **OCR des PDF scannés et des photos de documents** : reconnaissance du texte sur votre appareil, à la demande
- ✅ **Aperçu** avant téléchargement (limité au début des très gros fichiers, pour rester instantané) et **copie en un clic** — toujours le fichier complet
- ✅ **Téléchargement individuel** ou archive `.zip` complète, images comprises
- ✅ **Markdown → Word (.docx) ou PDF** : un `.md`, un texte collé ou un document converti, mis en forme
- ✅ **En-tête Obsidian** (case à cocher) : propriétés `title`, `source` et `date` en tête de chaque `.md`, choix mémorisé
- ✅ **Hors ligne** : après une première visite, l'outil fonctionne sans connexion, et peut s'installer comme une application
- ✅ **Liseuse PDF par défaut** (Chrome ou Edge sur ordinateur) : installer MPDS (icône d'installation dans la barre d'adresse), puis clic droit sur un PDF → *Ouvrir avec* → MPDS, et cocher « Toujours » pour en faire la liseuse par défaut. Au premier fichier, le navigateur demande d'autoriser MPDS à ouvrir les PDF. Plusieurs PDF ouverts ensemble sont réunis en un seul document. Non disponible sur téléphone, Firefox ni Safari. Les **signets** (sommaire du PDF) s'affichent au-dessus des miniatures ; un clic mène à la page.
- ✅ **Interface fluide**, même pendant la conversion de gros tableurs
- ✅ **Encodage détecté automatiquement** (UTF-8, UTF-16, Windows-1252) pour les CSV et TXT
- ✅ **Formats LibreOffice** (`.odt`, `.ods`, `.odp`) au même titre que Microsoft Office
- ✅ **Mode sombre** : l'interface suit le réglage de votre système
- ✅ **Utilisable entièrement au clavier**

---

## ⚠️ Limites connues

- **Formats anciens (`.doc` / `.ppt`, avant 2007)** : non pris en charge. Ouvrez-les dans Word/PowerPoint et enregistrez en `.docx` / `.pptx`.
- **OCR** : français uniquement. La qualité dépend de celle du scan ou de la photo : le texte reconnu est signalé « à relire », avec la confiance moyenne. Les lignes illisibles (texte des captures d'écran) sont retirées et leur nombre est indiqué ; le texte en gros caractères d'une capture reste parfois lu, comme un titre. Une page est reconnue comme scannée si elle contient une image et presque pas de texte : une page mêlant texte et passage scanné n'est pas détectée. Sur une photo de quelques lignes, la séparation entre paragraphes est approximative.
- **Structure des PDF** : un PDF ne contient que du texte positionné ; titres et paragraphes sont déduits de la mise en page (taille de police, interlignes). Les mises en page complexes (plusieurs colonnes, tableaux) sont restituées imparfaitement. Un mot coupé en fin de ligne garde son trait d'union (« collec-tivités ») : sans dictionnaire, impossible de le distinguer d'un mot composé (« porte-monnaie »).
- **Courriels** : format `.eml` uniquement, produit par Thunderbird, Outlook sur le web et le nouvel Outlook (*Télécharger*). L'Outlook classique enregistre en `.msg`, format non pris en charge. Les images distantes d'un courriel (souvent des pixels de suivi) ne sont pas recopiées, seul leur texte alternatif est gardé.
- **Livres numériques** : les `.epub` protégés par DRM ne sont pas lisibles.
- **Texte, recoller les lignes** : une copie de PDF n'a souvent pas de ligne vide entre les paragraphes ; titres et paragraphes d'une même page sont alors réunis en un seul (option décochée par défaut, annulable). Pour garder la structure d'un PDF, passez plutôt par Convertir.
- **Markdown → Word / PDF** : les notes de bas de page restent du texte (`[^1]` et `[^1]: …`) ; une image distante (adresse `https://…`) n'est pas téléchargée, seul son texte alternatif est gardé. Les `.docx` produits (25 essais, dont 20 tirés de vrais documents) s'ouvrent dans Word 16 (build 20326) sans être signalés endommagés ; LibreOffice n'a pas été essayé. Notes de bas de page : appels et textes gardés en texte (`[^1]`). Le PDF passe par la fenêtre d'impression, à valider soi-même.
- **Images `.emf` / `.wmf`** (fréquentes dans les documents Office anciens) : extraites telles quelles, mais la plupart des lecteurs Markdown ne les affichent pas.
- **Images animées** : un GIF, un APNG ou un WebP animé réencodé perd son animation : une seule image fixe est conservée (avis affiché ; pour un APNG, le navigateur peut garder une image de couverture distincte de l'animation) ; un AVIF animé n'est pas détecté, il est réencodé sans avis.
- **Première visite** : une connexion internet est nécessaire pour télécharger les composants de l'outil (environ 3 Mo, une seule fois), plus environ 5 Mo au premier usage de l'OCR. Tout reste ensuite disponible hors ligne. Après une mise à jour de l'outil, le moteur OCR est recopié dans le nouveau cache (après vérification de son empreinte) ; les données de langue, qui n'ont pas encore d'empreinte (prévu), sont relues par Tesseract depuis son propre cache. Quand `sw.js` change sans changement de version du cache, l'installation retélécharge le précache sans toucher au cache actif tant qu'elle n'a pas réussi, puis supprime les entrées d'empreinte inconnue ou non conforme (dont les données de langue).

---

## 🚀 Hébergement local (optionnel)

Si vous préférez héberger l'outil sur votre propre serveur ou en local :

```bash
# Cloner le repo
git clone https://github.com/brissonjo-sudo/my-personal-digital-space.git
cd my-personal-digital-space

# Aucune dépendance à installer : servir le dossier suffit
python -m http.server 8000   # puis ouvrir http://localhost:8000
```

Ouvert directement (double-clic sur `index.html` dans le dossier complet, sans serveur), l'outil fonctionne aussi, mais **sans mode hors ligne garanti** : celui-ci repose sur un service worker, que les navigateurs n'activent qu'à travers un serveur (le lien en ligne, ou un serveur local comme ci-dessus).

---

## 🏗️ Architecture technique

- **Un dossier, zéro build** :
  - `index.html` — coquille : sécurité (CSP), bibliothèques, barre latérale
  - `commun/` — routeur entre modules (`#/convertir`…), passerelle de fichiers en mémoire, jetons et styles communs (`style.css`, identité « Registre » : marine sobre, thème sombre automatique), icônes SVG au trait (`icones.js`, aucune bibliothèque) et `polices/` (voir ci-dessous)
  - `modules/<nom>/` — un dossier par module (scripts et styles). Module PDF : `pages.js` (modèle des pages affichées), `export.js` (reconstruit un PDF neuf), `miniatures.js`, `actions.js`, `annotations.js` (annotations par page, en points PDF, pile d'annulation), `calque.js` (calque SVG et gestes), `outils.js` (barre d'outils, raccourcis), `detourage.js` (contrôle et détourage de l'image de signature), `signature.js` (fenêtre de signature), `coffre.js` (signature enregistrée, chiffrée), `tampons.js` (catalogue, rendu, export des tampons), `formulaire.js` (détection, valeurs et couche de saisie des formulaires), `formulaire-export.js` (valeurs appliquées puis aplaties à l'export), `gabarit.js` (balisage de l'écran), `visionneuse.js`, `fusion.js` (ajout de PDF et mode fusion), `depot.js` (lecture et contrôle des fichiers, glisser-déposer), `molette.js` (zoom et changement de page à la molette), `coordonnees.js` (point d'affichage ↔ point PDF), `texte.js` (contrôle de l'encodage WinAnsi du texte dessiné), `trame.js` (page rendue en image, zones caviardées noircies dans les pixels), `donnees-perso.js` (motifs des données personnelles repérables à leur forme, clés NIR et IBAN), `recherche.js` (recherche de texte pour le caviardage et contrôle du fichier exporté), `caviardage.js` (panneau « Rechercher et caviarder »), `optimisation.js` (réécriture sans perte), `compression.js` (panneau « Compresser ») `impression.js` (pages rendues en images pour la fenêtre d'impression, à la taille de chaque page) `lecture.js` (texte sélectionnable et liens de la page affichée) et `signets.js` (sommaire du PDF dans le panneau Pages). Module Convertir, sens inverse : `markdown-dom.js` (analyse du Markdown, aperçu mis en forme et impression, sans `innerHTML`), `vers-word.js` (Markdown → WordprocessingML) et `word-parties.js` (styles, numérotation et parties fixes du `.docx`). Module Texte : `outils.js` (fonctions pures ; rechercher/remplacer et comparer dans un worker interruptible) et `texte.js` (interface). Module Images : `metadonnees.js` (format reconnu aux premiers octets, retrait sans perte des métadonnées JPEG et PNG par liste blanche), `traitement.js` (décodage, redimensionnement, encodage par Canvas, contrôle du fichier produit, `.zip`), `vers-pdf.js` (une page A4 par image, pdf-lib), `heic.js` (lecture des photos HEIC, libheif) et `images.js` (interface)
  - Le dossier complet fonctionne aussi ouvert depuis le disque (`file://`), sans le mode hors ligne : scripts classiques uniquement, pas de modules ES
  - `sw.js` — service worker : cache hors ligne (fichier séparé obligatoire, doit être servi en HTTP(S) même-origine)
  - `manifest.webmanifest` — manifeste PWA (installation)
  - `icone.svg` — icône de l'application
- **Zéro framework** : JavaScript vanilla, pas de webpack, pas de build
- **Conversions lourdes déléguées** : les tableurs / CSV / PowerPoint / OpenDocument sont parsés dans un **Web Worker** (construit à partir de la fonction `codePartage()` de `modules/convertir/partage.js`, sans duplication de code), avec repli automatique sur le fil principal si le worker ne peut pas démarrer
- **Hors ligne (PWA)** : le service worker met en cache les bibliothèques à la première visite, et les fichiers de l'OCR à son premier usage
- **Bibliothèques tierces** : chargées depuis [cdnjs.cloudflare.com](https://cdnjs.com), [cdn.sheetjs.com](https://cdn.sheetjs.com) pour SheetJS (plus publié sur cdnjs depuis la 0.18.5, vulnérable) et [jsDelivr](https://www.jsdelivr.com) pour l'OCR, l'écriture de PDF et l'analyse du Markdown ([marked](https://marked.js.org) 18.2.0, chargé à la demande, ≈ 50 Ko), versions épinglées, empreintes SRI vérifiées
- **Écriture de PDF** : [`@cantoo/pdf-lib`](https://github.com/cantoo-scribe/pdf-lib) 2.11.1 (fork maintenu de pdf-lib, qui n'est plus publié depuis 2021 et ne sait pas ouvrir un PDF chiffré, comme beaucoup de Cerfa). Chargée **à la demande** au premier enregistrement (≈ 600 Ko) : `MPDS.chargerScript` télécharge le fichier, vérifie son empreinte SRI, puis l'exécute depuis une URL `blob:`. Elle n'a donc pas de balise dans la page et la CSP est inchangée
- **Lecture HEIC** : [libheif-js](https://github.com/catdad-experiments/libheif-js) 1.23.5 (libheif compilé en WebAssembly, binaire inclus dans le fichier `libheif-wasm/libheif-bundle.js`, ≈ 2 Mo). Chargée à la demande au premier HEIC, comme pdf-lib (empreinte SRI, URL `blob:`) ; une seule requête, aucun `.wasm` séparé, CSP inchangée (`'wasm-unsafe-eval'` y figurait déjà pour l'OCR). Mise en cache hors ligne au premier usage
- **Polices auto-hébergées** : Source Serif 4 (titres) et Source Sans 3 (texte), sous-ensemble latin en woff2 dans `commun/polices/`, installées depuis les paquets npm `@fontsource/*` 5.3.1. Aucune requête vers un service de polices (la CSP n'autorise que `font-src 'self'`). Licence SIL Open Font License 1.1 : `commun/polices/LICENCE-OFL.txt`
- **Accessibilité** : navigation clavier complète, contrastes vérifiés par un test (4,5:1 pour le texte, 3:1 pour les contrôles et le focus, thèmes clair et sombre), cibles d'au moins 36 px, focus visible, focus piégé dans la fenêtre d'aperçu, attributs ARIA, journal annoncé aux lecteurs d'écran (`aria-live`)
- **Compatibilité** : Chrome, Edge et Firefox récents ; tests automatisés sous Chromium

### Sécurité

- ✅ Conversion 100 % côté client (zéro requête réseau pour les fichiers)
- ✅ CSP : les connexions réseau (fetch, XHR, WebSocket) de la page sont limitées à elle-même et aux trois CDN ci-dessus (vérifié par des tests qui tentent des fuites) ; ni scripts ni gestionnaires en ligne (`script-src` sans `'unsafe-inline'`), et cdnjs et SheetJS n'y sont autorisés que pour les fichiers réellement chargés
- ⚠️ Limites de la CSP : placée dans une balise `<meta>`, elle ne couvre **pas la navigation** (un script qui s'exécuterait dans la page pourrait encore envoyer des données en changeant son adresse) ni `frame-ancestors` (affichage de la page dans le cadre d'un autre site). Elle ne protège donc pas, à elle seule, contre une bibliothèque compromise : c'est l'empreinte (SRI, ci-dessous) qui refuse un fichier modifié. jsDelivr reste autorisé en entier pour l'OCR, en attendant que celui-ci soit chargé avec vérification d'empreinte
- ✅ Cache hors ligne : une bibliothèque lue dans le cache du service worker est comparée à son empreinte ; une entrée altérée est supprimée et retéléchargée. Au changement de version, seuls les fichiers d'empreinte connue et conforme sont recopiés. Limite : une page de la même adresse (github.io) peut toujours réécrire ce cache ; le vrai remède est un changement d'origine, prévu plus tard
- ✅ SRI : toute bibliothèque, y compris celles chargées par les workers, l'OCR et l'écriture de PDF, est vérifiée par son empreinte ; la CI compare ces empreintes aux fichiers réellement servis par les CDN
- ✅ Données de langue de l'OCR : ce sont des données, pas du code, et elles ne sont pas vérifiées par empreinte ; la CSP garantit qu'elles ne peuvent venir que de jsDelivr
- ✅ Construction DOM sécurisée (pas d'`innerHTML` avec données externes → pas de XSS)
- ✅ HTML malveillant neutralisé (DOMParser inerte, `<script>`/`<style>` retirés)
- ✅ Liens exécutables (`javascript:`, `vbscript:`, `data:`) retirés du Markdown produit : un clic dans votre éditeur ne peut rien exécuter
- ✅ Pièces jointes des courriels : noms rendus sûrs (un nom piégé « ../ » ne peut pas sortir de son dossier à l'extraction du ZIP) ; images distantes non recopiées
- ✅ Polices servies par l'application elle-même : aucun domaine de polices externe, vérifié par un test
- ✅ Validation par tests automatisés en navigateur (Playwright), à chaque modification

### Tests

Une suite de tests Playwright (`tests/`) vérifie chaque format de bout en bout dans Chromium : fichiers générés à la volée (PDF, PDF scanné, photo, Word, PowerPoint, Excel, LibreOffice, courriel, EPUB), fichiers réels produits par LibreOffice et pandoc (`tests/fichiers/`, régénérables par `generer.sh`), contenu exact du Markdown produit, archives ZIP téléchargées, Web Worker et repli, OCR, collage, fonctionnement hors ligne, confidentialité (CSP et SRI). Tout test échoue s'il provoque une violation de la CSP ou un échec de vérification d'empreinte. Elle tourne **sans réseau** : un petit serveur de test (`tests/serveur.js`) sert l'application en remplaçant les CDN par les mêmes versions des bibliothèques, installées via npm.

Les tests se lancent automatiquement sur GitHub à chaque pull request et à chaque modification de `main`, avec une vérification des empreintes SRI contre les fichiers réellement servis par les CDN (`tests/verifier-cdn.js`). Pour les lancer localement :

```bash
npm install                          # outillage de test uniquement
npx playwright install chromium
npm test
```

---

## 🛠️ Contribuer

Pour modifier l'outil :

1. **Modification rapide via GitHub** : cliquez sur le crayon ✏️ sur le fichier concerné, éditez, commit. L'URL se met à jour en 1-2 min.
2. **Modification locale** : `git clone`, modifier, `git push`. Idem.

L'application ne demande ni compilation ni dépendance : `package.json` ne sert qu'aux tests (voir ci-dessus), qui vérifient automatiquement chaque pull request.

> **Note (bibliothèques et service worker)** : modifier `index.html`, `commun/` ou `modules/` ne demande rien de particulier — ces fichiers sont servis « réseau d'abord », la nouvelle version s'affiche au rechargement suivant. En revanche, si vous **changez la version d'une bibliothèque CDN** :
> 1. mettez à jour son URL **et son empreinte** dans `index.html` (attribut `integrity` de la balise) ou dans la table `INTEGRITE` (`modules/convertir/convertir.js`) ; `node tests/verifier-cdn.js` donne l'empreinte réelle ;
> 2. mettez à jour l'URL dans `sw.js` (`PRECACHE`, et `EMPREINTES` pour les fichiers chargés à la demande), dans le `script-src` de la CSP d'`index.html`, et incrémentez la constante `VERSION` de `sw.js` pour purger l'ancien cache ;
> 3. pour les tests, épinglez la même version dans `package.json` (SheetJS : archive `https://cdn.sheetjs.com/xlsx-<version>/xlsx-<version>.tgz`, l'éditeur ne publiant plus sur npm).

---

## 📅 Roadmap (idées, non engageant)

- ✅ Module PDF : visionneuse, pages, annotations
- ✅ Module PDF : signer, tamponner
- ✅ Module PDF : formulaires
- ✅ Images : compresser, redimensionner, convertir, retirer les métadonnées
- ✅ PDF : caviarder
- ✅ PDF : compresser
- ✅ Markdown → Word / PDF
- ✅ Outils texte : compter, nettoyer, casse, lignes, rechercher/remplacer, comparer
- 🔭 Texte : anonymiser
- 🔭 OCR dans d'autres langues que le français
- 🔭 Courriels Outlook `.msg`
- 🔭 Interface mobile optimisée (actuellement responsive mais perfectible)

---

## 📜 Licence

MIT — voir le fichier `LICENSE`. Utilisez, modifiez, partagez librement.

### Bibliothèques tierces

Aucune n'est copiée dans ce dépôt : chacune est chargée telle quelle, comme un fichier séparé, depuis son CDN officiel, à une version épinglée (empreinte SRI). Chacune reste remplaçable par une version modifiée en changeant son adresse et son empreinte (`index.html`, ou la table `INTEGRITE` de `commun/pdfjs.js`).

| Bibliothèque | Version | Licence | Sources |
|---|---|---|---|
| mammoth | 1.6.0 | BSD-2-Clause | [github.com/mwilliamson/mammoth.js](https://github.com/mwilliamson/mammoth.js) |
| Turndown | 7.1.2 | MIT | [github.com/mixmark-io/turndown](https://github.com/mixmark-io/turndown) |
| PDF.js | 3.11.174 | Apache-2.0 | [github.com/mozilla/pdf.js](https://github.com/mozilla/pdf.js) |
| SheetJS | 0.20.3 | Apache-2.0 | [git.sheetjs.com/sheetjs/sheetjs](https://git.sheetjs.com/sheetjs/sheetjs) |
| PapaParse | 5.4.1 | MIT | [github.com/mholt/PapaParse](https://github.com/mholt/PapaParse) |
| JSZip | 3.10.1 | MIT (double licence MIT ou GPL-3.0, utilisée sous MIT) | [github.com/Stuk/jszip](https://github.com/Stuk/jszip) |
| @cantoo/pdf-lib | 2.11.1 | MIT | [github.com/cantoo-scribe/pdf-lib](https://github.com/cantoo-scribe/pdf-lib) |
| marked | 18.2.0 | MIT | [github.com/markedjs/marked](https://github.com/markedjs/marked) |
| Tesseract.js et tesseract.js-core | 7.0.0 | Apache-2.0 | [github.com/naptha/tesseract.js](https://github.com/naptha/tesseract.js) |
| Données de langue française (@tesseract.js-data/fra) | 1.0.0 | MIT | [npmjs.com/package/@tesseract.js-data/fra](https://www.npmjs.com/package/@tesseract.js-data/fra) |
| libheif-js (libheif) | 1.23.5 | **LGPL-3.0** | [github.com/catdad-experiments/libheif-js](https://github.com/catdad-experiments/libheif-js) (version 1.23.5) et [github.com/strukturag/libheif](https://github.com/strukturag/libheif) |

libheif est sous licence LGPL-3.0 : elle n'est ni modifiée ni fusionnée au code de l'application, qui l'appelle seulement ; le fichier chargé est celui publié sur npm (`libheif-js@1.23.5`).

---

*Outil développé pour faciliter la rédaction et l'archivage de documents administratifs.*
