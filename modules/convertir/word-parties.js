// Module Convertir — parties fixes du .docx écrit par vers-word.js : types de contenu, relations,
// styles (noms intégrés de Word : « heading 1 »… s'affichent « Titre 1 » dans un Word français),
// numérotation (puces et numéros sur 9 niveaux) et enveloppe du document (page A4, marges 2,5 cm).
// Publie MPDS.wordParties.{ TYPES, RELS, STYLES, document(corps), numerotation(nums), relations(rels) }.
(() => {
  'use strict';
  const ENTETE = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const OFFICE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.';

  const TYPES = ENTETE + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    + '<Default Extension="xml" ContentType="application/xml"/>'
    + '<Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="gif" ContentType="image/gif"/>'
    + `<Override PartName="/word/document.xml" ContentType="${OFFICE}document.main+xml"/>`
    + `<Override PartName="/word/styles.xml" ContentType="${OFFICE}styles+xml"/>`
    + `<Override PartName="/word/numbering.xml" ContentType="${OFFICE}numbering+xml"/></Types>`;

  const RELS = ENTETE + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + `<Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`;

  const relations = rels => ENTETE + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + `<Relationship Id="rId1" Type="${R}/styles" Target="styles.xml"/><Relationship Id="rId2" Type="${R}/numbering" Target="numbering.xml"/>`
    + rels.join('') + '</Relationships>';

  const document = corps => ENTETE + `<w:document xmlns:w="${W}" xmlns:r="${R}" `
    + 'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>' + corps
    + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1418" w:right="1418" w:bottom="1418" w:left="1418" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr>'
    + '</w:body></w:document>';

  // Style de paragraphe ; ppr et rpr : contenu de pPr et rPr, dans l'ordre du schéma
  const style = (id, nom, ppr = '', rpr = '', ui = '') => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${nom}"/>`
    + `<w:basedOn w:val="Normal"/><w:next w:val="Normal"/>${ui}<w:qFormat/>`
    + (ppr && '<w:pPr>' + ppr + '</w:pPr>') + (rpr && '<w:rPr>' + rpr + '</w:rPr>') + '</w:style>';
  const TAILLES = [32, 26, 24, 22, 22, 22];   // demi-points
  const titres = TAILLES.map((t, k) => style('Heading' + (k + 1), 'heading ' + (k + 1),
    `<w:keepNext/><w:keepLines/><w:spacing w:before="${k ? 200 : 360}" w:after="80"/><w:outlineLvl w:val="${k}"/>`,
    `<w:rFonts w:ascii="Calibri Light" w:hAnsi="Calibri Light"/><w:b/>${k > 2 ? '<w:i/>' : ''}<w:color w:val="1B2A4A"/><w:sz w:val="${t}"/><w:szCs w:val="${t}"/>`,
    `<w:uiPriority w:val="9"/>`)).join('');
  const CONSOLAS = '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>';

  const STYLES = ENTETE + `<w:styles xmlns:w="${W}">`
    + '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:eastAsia="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>'
    + '<w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="fr-FR" w:eastAsia="en-US" w:bidi="ar-SA"/></w:rPr></w:rPrDefault>'
    + '<w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>'
    + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>'
    + '<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/><w:unhideWhenUsed/></w:style>'
    + '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:unhideWhenUsed/>'
    + '<w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>'
    + '<w:style w:type="numbering" w:default="1" w:styleId="NoList"><w:name w:val="No List"/><w:uiPriority w:val="99"/><w:semiHidden/><w:unhideWhenUsed/></w:style>'
    + titres
    + style('Quote', 'Quote', '<w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="A0A0A0"/></w:pBdr><w:ind w:left="567"/>', '<w:i/><w:color w:val="404040"/>', '<w:uiPriority w:val="29"/>')
    + style('Code', 'Code', '<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/><w:spacing w:after="160" w:line="240" w:lineRule="auto"/>', CONSOLAS + '<w:sz w:val="19"/><w:szCs w:val="19"/>')
    + `<w:style w:type="character" w:customStyle="1" w:styleId="CodeCar"><w:name w:val="Code (caractères)"/><w:rPr>${CONSOLAS}<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/></w:rPr></w:style>`
    + '<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:basedOn w:val="DefaultParagraphFont"/><w:uiPriority w:val="99"/><w:unhideWhenUsed/>'
    + '<w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style></w:styles>';

  // Niveaux 0 à 8 : retrait 720 twips par niveau (même pas que vers-word.js pour les paragraphes suivants d'un élément)
  const PUCES = ['•', '◦', '▪'];
  const niveaux = numerote => Array.from({ length: 9 }, (_, k) => `<w:lvl w:ilvl="${k}"><w:start w:val="1"/>`
    + (numerote ? `<w:numFmt w:val="decimal"/><w:lvlText w:val="%${k + 1}."/>` : `<w:numFmt w:val="bullet"/><w:lvlText w:val="${PUCES[k % 3]}"/>`)
    + `<w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (k + 1)}" w:hanging="360"/></w:pPr></w:lvl>`).join('');
  // Tous les abstractNum avant tous les num (schéma)
  const numerotation = nums => ENTETE + `<w:numbering xmlns:w="${W}">`
    + `<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${niveaux(false)}</w:abstractNum>`
    + `<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${niveaux(true)}</w:abstractNum>`
    + '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>' + nums.join('') + '</w:numbering>';

  MPDS.wordParties = { TYPES, RELS, STYLES, document, numerotation, relations };
})();
