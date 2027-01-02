# Recorta os quadros do papel de parede (android/app/src/main/assets/cena) pro
# pôster da Home e junta cada cena num arquivo só, art/cena-<nome>.bin:
#   4 bytes: quantos quadros; 4 bytes por quadro: tamanho; depois os WebP em fila.
# Um arquivo por cena evita 97 downloads, e ler um quadro por vez evita uma folha
# gigante na memória do celular. Quem lê é js/scene.js.
#
#   python3 .claude/tools/monta-cenas.py
import io, os, struct
from PIL import Image
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
# Recorte (esquerda, topo, direita, base), sempre 6:5. A comemoração pega mais da
# figura e sobra à esquerda, pra contagem do objetivo não cobrir o rosto.
BOX = {'dia': (0, 110, 864, 830), 'noite': (0, 20, 864, 740), 'vitoria': (-180, -50, 864, 820)}
for name, box in BOX.items():
    folder = os.path.join(ROOT, 'android/app/src/main/assets/cena', name)
    frames = []
    for f in sorted(os.listdir(folder)):
        im = Image.open(os.path.join(folder, f)).convert('RGBA').crop(box).resize((816, 680), Image.LANCZOS)
        out = io.BytesIO()
        im.save(out, 'WEBP', quality=45, alpha_quality=60, method=6, use_sharp_yuv=True)
        frames.append(out.getvalue())
    data = struct.pack('<I', len(frames)) + b''.join(struct.pack('<I', len(f)) for f in frames) + b''.join(frames)
    with open(os.path.join(ROOT, 'art', 'cena-' + name + '.bin'), 'wb') as fh:
        fh.write(data)
    print(name, len(frames), 'quadros', len(data) // 1024, 'KB')
