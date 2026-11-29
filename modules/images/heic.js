// Module Images — lecture des photos HEIC / HEIF (iPhone). Le navigateur les décode lui-même s'il le sait
// (Safari) ; sinon libheif (libheif-js, LGPL-3.0, wasm intégré au fichier, ≈ 2 Mo), chargée à la demande et
// vérifiée par SRI (table INTEGRITE de commun/pdfjs.js), décode l'image principale. libheif applique la rotation
// et le miroir enregistrés dans le fichier (irot, imir) : l'orientation EXIF n'est pas réappliquée.
// Dépend de commun/pdfjs.js (MPDS.chargerScript). Publie MPDS.imgHeic.{ bitmap, URL_LIB }.
(() => {
  'use strict';
  const URL_LIB = 'https://cdn.jsdelivr.net/npm/libheif-js@1.23.5/libheif-wasm/libheif-bundle.js';
  const echec = texte => Object.assign(new Error(texte), { name: 'Image' });
  let module = null;   // promesse du module libheif initialisé (une fois par session)

  function bibliotheque() {
    if (!module) {
      module = MPDS.chargerScript(URL_LIB).then(() => libheif()).catch(err => {
        module = null;   // nouvel essai possible (connexion revenue)
        throw echec('Le composant de lecture HEIC est inaccessible ou altéré (' + err.message + '). Vérifiez votre connexion, puis réessayez.');
      });
    }
    return module;
  }

  // Image principale décodée par libheif → ImageBitmap. maxPixels : refus avant d'allouer les pixels
  async function parLibheif(octets, maxPixels) {
    const lib = await bibliotheque();
    const decodeur = new lib.HeifDecoder();
    const images = decodeur.decode(octets);
    try {
      const im = images.find(i => i.is_primary()) || images[0];
      if (!im) throw echec('Photo HEIC illisible (fichier abîmé ou incomplet).');
      if (im.get_width() * im.get_height() > maxPixels) throw echec('Image trop grande (plus de 100 mégapixels) : le navigateur ne peut pas la traiter sans risque.');
      // Appel direct (pas display(), qui avale les exceptions et n'appelle alors jamais son rappel) ; RGBA 8 bits, 10 bits compris
      const r = await lib.heif_js_decode_image2(im.handle, lib.heif_colorspace.heif_colorspace_RGB, lib.heif_chroma.heif_chroma_interleaved_RGBA);
      if (!r || r.code) throw echec('Photo HEIC illisible (décodage impossible).');
      try {
        const c = r.channels.find(x => x.id === lib.heif_channel.heif_channel_interleaved);
        if (!c) throw echec('Photo HEIC illisible (décodage impossible).');
        const px = new Uint8ClampedArray(c.width * c.height * 4);
        for (let y = 0; y < c.height; y++) px.set(c.data.subarray(y * c.stride, y * c.stride + c.width * 4), y * c.width * 4);
        return await createImageBitmap(new ImageData(px, c.width, c.height));
      } finally { lib.heif_image_release(r.image); }
    } finally {
      for (const i of images) i.free();
      if (decodeur.decoder) lib.heif_context_free(decodeur.decoder);
    }
  }

  // fichier (Blob) → ImageBitmap droite ; maxPixels : plafond de pixels
  async function bitmap(fichier, maxPixels) {
    try { return await createImageBitmap(fichier, { imageOrientation: 'from-image' }); }   // Safari : décodeur du système
    catch { return parLibheif(new Uint8Array(await fichier.arrayBuffer()), maxPixels); }
  }

  MPDS.imgHeic = { bitmap, URL_LIB };
})();
