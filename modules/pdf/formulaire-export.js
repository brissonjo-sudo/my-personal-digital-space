// Module PDF — export des formulaires : applique les valeurs saisies (copie de source.valeurs) à la source relue
// avec pdf-lib, puis aplatit le formulaire (form.flatten) AVANT copyPages : les valeurs sont figées dans
// la page, comme les annotations. Les textes passent par MPDS.pdfTexte.verifier (le fork remplace sinon
// en silence un caractère hors WinAnsi par « ? »). Publie MPDS.pdfFormulaireExport.remplir.
(() => {
  'use strict';

  // PDF.js donne la valeur d'export d'une option de liste, pdf-lib la désigne par son texte affiché
  const affiche = (champ, v) => {
    const o = champ.acroField.getOptions().find(x => x.value.decodeText() === v);
    return MPDS.pdfTexte.verifier(o ? (o.display || o.value).decodeText() : v);
  };
  // Radio sans état correspondant : l'option de pdf-lib (/Opt), désignée par indice ou par texte
  const option = (champ, v) => { const o = champ.getOptions(); return o.includes(v) ? v : (o[Number(v)] ?? v); };
  // Cases et radios : la valeur saisie est le nom d'état « coché » d'un widget (PDF.js : exportValue,
  // buttonValue), 'Off' pour rien. On pose /V et l'état de chaque widget directement : check() et
  // select() ne savent viser que le premier widget, ou passent par /Opt.
  function etat(champ, v) {
    const { PDFName, PDFCheckBox } = PDFLib, af = champ.acroField, off = PDFName.of('Off');
    const on = v && v !== 'Off' ? af.getWidgets().map(w => w.getOnValue()).find(n => n && n.decodeText() === v) : off;
    if (!on) {   // aucun widget n'a cet état (case sans apparence : PDF.js invente « Yes ») : API de pdf-lib, comme avant
      if (champ instanceof PDFCheckBox) champ.check(); else champ.select(option(champ, v));
      return;
    }
    af.dict.set(PDFName.of('V'), on);
    for (const w of af.getWidgets()) w.setAppearanceState(w.getOnValue() === on ? on : off);
  }

  function appliquer(form, nom, v) {
    const { PDFTextField, PDFCheckBox, PDFRadioGroup, PDFDropdown, PDFOptionList } = PDFLib;
    const champ = form.getField(nom);       // NoSuchFieldError si le champ n'existe plus dans le fichier
    if (champ instanceof PDFTextField) champ.setText(v === '' ? undefined : MPDS.pdfTexte.verifier(v));
    else if (champ instanceof PDFCheckBox || champ instanceof PDFRadioGroup) etat(champ, v);
    else if (champ instanceof PDFDropdown || champ instanceof PDFOptionList) { if (v.length) champ.select(champ instanceof PDFDropdown ? affiche(champ, v[0]) : v.map(x => affiche(champ, x))); else champ.clear(); }
    else throw new Error('type de champ non pris en charge');
  }

  // lecteur : PDFDocument de la source ; valeurs : Map nom → valeur saisie ; avis : avertissements sur le
  // contenu ; avisFichier : ceux qui ne concernent que le fichier PDF (non transmis à la passerelle).
  // Tout formulaire est aplati, même sans saisie : sinon ses widgets seraient copiés sans AcroForm
  // (orphelins, encore modifiables dans certains lecteurs) et les valeurs déjà présentes perdues au texte.
  // gardees : indices (base 0) des pages qui restent dans le fichier ; seuls les champs qui y ont un widget sont contrôlés
  // tramees : indices des pages converties en image. Renvoie { retires, images } : noms des champs signés dont le cadre
  // est retiré (page gardée) ou dessiné dans l'image (page convertie).
  function remplir(lecteur, src, valeurs, avis, avisFichier = avis, gardees, tramees = []) {
    const { PDFName } = PDFLib, signees = { retires: [], images: [] };
    if (!lecteur.catalog.has(PDFName.of('AcroForm'))) return signees;
    if (!valeurs.size) {   // sans saisie, un formulaire mal formé ne doit pas empêcher l'export du document
      try { if (aplatir(lecteur.getForm(), src, avis, gardees, signees, tramees)) avisFichier.push('Le formulaire de « ' + src.nom + ' » est figé dans le fichier exporté : ses champs n\'y sont plus modifiables.'); }
      catch (err) { avis.push('Le formulaire de « ' + src.nom + ' » n\'a pas pu être figé (' + (err.message || err) + ') : ses champs sont copiés tels quels.'); }
      return signees;
    }
    const form = lecteur.getForm();
    if (form.hasXFA()) {    // formulaire XFA hybride : la partie XFA ne serait plus cohérente avec les valeurs
      form.deleteXFA();
      avis.push('« ' + src.nom + ' » contient aussi un formulaire XFA : seule sa partie classique est remplie, la partie XFA est abandonnée.');
    }
    for (const [nom, v] of valeurs) {
      try { appliquer(form, nom, v); }
      catch (err) { throw new Error('Champ « ' + nom + ' » de « ' + src.nom + ' » : ' + (err.message || err)); }
    }
    try { aplatir(form, src, avis, gardees, signees, tramees); }
    catch (err) { throw new Error('Le formulaire de « ' + src.nom + ' » ne peut pas être aplati (' + (err.message || err) + ').'); }
    return signees;
  }
  // Aplatit comme PDFForm.flatten du fork, dont il reprend la boucle (2.11.1, figée par SRI : les méthodes
  // internes ne changent pas sans changer l'empreinte), mais signale les champs dont un widget n'a pas pu
  // être figé (page introuvable, apparence absente) : le fork les retire en silence. Vrai s'il y avait des champs.
  // Le widget montrait-il quelque chose ? Non : sur aucune page, signature vide, case ou bouton radio
  // non choisi (le fork lève alors une erreur sans rien perdre : état « Off » absent de l'apparence)
  function montrait(form, champ, w) {
    const { PDFSignature, PDFCheckBox, PDFRadioGroup } = PDFLib;
    try { form.findWidgetPage(w); } catch { return false; }
    if (champ instanceof PDFSignature) return false;
    if (champ instanceof PDFCheckBox || champ instanceof PDFRadioGroup) return !!w.getOnValue() && champ.acroField.getValue() === w.getOnValue();
    return true;
  }

  // Valeurs qu'updateFieldAppearances régénérerait en Helvetica (champs sans /AP) : texte, ou options choisies d'une liste
  const valeursAffichees = champ => {
    const { PDFTextField, PDFDropdown, PDFOptionList } = PDFLib;
    if (champ instanceof PDFTextField) return [champ.getText()];
    return champ instanceof PDFDropdown || champ instanceof PDFOptionList ? champ.getSelected() : [];
  };
  // Un caractère hors WinAnsi y devient « ? » en silence : signalé d'abord (jamais remplacé sans avis)
  function avertirWinAnsi(form, champ, src, avis, refs) {
    if (!champ.needsAppearancesUpdate || !champ.needsAppearancesUpdate()) return;
    const pages = champ.acroField.getWidgets().map(w => { try { return form.findWidgetPage(w).ref; } catch { return null; } });
    if (refs && !pages.some(r => r && refs.has(r))) return;   // champ sur une page retirée ou caviardée
    let valeurs; try { valeurs = valeursAffichees(champ); } catch { return; }
    for (const v of valeurs) {
      if (!v) continue;
      try { MPDS.pdfTexte.verifier(v); }
      catch (err) { avis.push('Champ « ' + champ.getName() + ' » de « ' + src.nom + ' » : ' + (err.message || err) + ' Dans le fichier exporté, ces caractères sont remplacés par « ? ».'); return; }
    }
  }

  // signees : { retires, images } reçoit le nom des champs signés dont un widget est sur une page gardée (cadre retiré)
  // ou sur une page convertie en image, tramees (cadre dessiné dans l'image) ; export.js avertit
  function aplatir(form, src, avis, gardees, signees, tramees = []) {
    const champs = form.getFields();
    if (!champs.length) return false;
    const refs = gardees && new Set(gardees.map(i => form.doc.getPage(i).ref)), images = new Set(tramees.map(i => form.doc.getPage(i).ref));
    for (const champ of champs) avertirWinAnsi(form, champ, src, avis, refs);
    form.updateFieldAppearances();
    const perdus = new Set();
    const { PDFSignature, PDFName } = PDFLib;
    for (const champ of champs) {
      // signature signée : son apparence n'est pas aplatie (elle ne serait plus qu'une image, sans valeur) ; le champ est retiré, export.js avertit
      const signe = champ instanceof PDFSignature && champ.acroField.dict.has(PDFName.of('V'));
      if (signe && signees) {
        const pagesW = champ.acroField.getWidgets().map(w => { try { return form.findWidgetPage(w).ref; } catch { return null; } }).filter(Boolean);
        if (pagesW.some(r => !refs || refs.has(r))) signees.retires.push(champ.getName());
        if (pagesW.some(r => images.has(r))) signees.images.push(champ.getName());
      }
      for (const w of signe ? [] : champ.acroField.getWidgets()) {
        try { form.flattenWidgetOntoPage(form.findWidgetPage(w), w, form.findWidgetAppearanceRef(champ, w)); }
        catch { if (montrait(form, champ, w)) perdus.add(champ.getName()); }
      }
      form.removeField(champ);
    }
    form.flattenOrphanWidgets();
    if (perdus.size) {
      const noms = [...perdus].map(n => '« ' + n + ' »').join(', ');
      avis.push((perdus.size > 1 ? 'Champs ' + noms + ' de « ' + src.nom + ' » non figés : retirés' : 'Champ ' + noms + ' de « ' + src.nom + ' » non figé : retiré') + ' du fichier exporté.');
    }
    return true;
  }

  MPDS.pdfFormulaireExport = { remplir };
})();
