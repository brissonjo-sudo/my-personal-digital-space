# Régénère les photos HEIC de test (synthétiques : moitié gauche rouge, moitié droite bleue, 80 × 40).
# Nécessite pillow-heif (libheif + x265) : python -m pip install pillow-heif==1.1.1
# Usage : python tests/fichiers/generer-heic.py
#   portrait.heic : rotation enregistrée dans le fichier (irot, comme l'iPhone) + EXIF orientation 6,
#                   description « Ville-Secrete » et position GPS : rien de cela ne doit sortir du module Images
#   paysage.heic  : sans rotation ni métadonnée
#   dix-bits.heic : 10 bits par composante (photos HDR de l'iPhone)
#   grain.heic    : grain aléatoire (graine fixe), fortement compressé : plus lourd une fois en JPEG
import os, random, struct
from PIL import Image
import pillow_heif

ici = os.path.dirname(os.path.abspath(__file__))
w, h = 80, 40

def base():
    im = Image.new('RGB', (w, h), (224, 0, 0))
    im.paste((0, 0, 224), (w // 2, 0, w, h))
    return im

ex = Image.Exif()
ex[0x0112] = 6                                   # orientation : 90° horaire
ex[0x010E] = 'Ville-Secrete'                     # description
ex[0x8825] = {1: 'N', 2: (48.0, 54.0, 3.0)}      # GPS : latitude
pillow_heif.register_heif_opener()
base().save(os.path.join(ici, 'portrait.heic'), quality=90, exif=ex.tobytes())
base().save(os.path.join(ici, 'paysage.heic'), quality=90)

px = bytearray()
for y in range(h):
    for x in range(w):
        px += struct.pack('<HHH', *((57344, 0, 0) if x < w // 2 else (0, 0, 57344)))
pillow_heif.from_bytes(mode='RGB;16', size=(w, h), data=bytes(px)).save(os.path.join(ici, 'dix-bits.heic'), quality=90)

alea = random.Random(1)
grain = Image.frombytes('RGB', (200, 150), bytes(alea.randrange(256) for _ in range(200 * 150 * 3)))
grain.save(os.path.join(ici, 'grain.heic'), quality=20)
