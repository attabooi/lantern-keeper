# promo/frames/*.png → promo/gameplay.gif (Pillow 필요: pip install pillow)
import json, pathlib
from PIL import Image

root = pathlib.Path(__file__).resolve().parent.parent / "promo"
frames_dir = root / "frames"
times = json.loads((frames_dir / "frames.json").read_text())
files = sorted(frames_dir.glob("f*.png"))
imgs = [Image.open(f).convert("RGB").resize((480, 270), Image.LANCZOS) for f in files]
durs = [max(40, (times[i + 1] - times[i])) for i in range(len(times) - 1)] + [100]
pal = [im.quantize(colors=96, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE) for im in imgs]
pal[0].save(root / "gameplay.gif", save_all=True, append_images=pal[1:], duration=durs, loop=0, optimize=True)
print("gameplay.gif", len(imgs), "frames", (root / "gameplay.gif").stat().st_size // 1024, "KB")
