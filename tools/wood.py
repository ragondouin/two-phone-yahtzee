# Draws art/wood.webp, the table the dice land on: python3 tools/wood.py (needs numpy, pillow)
import numpy as np
from PIL import Image

W, H, PLANKS = 1080, 800, 4
rng = np.random.default_rng(11)

def noise(w, h, cx, cy):
    """Smooth random field with about cx by cy bumps."""
    g = rng.random((cy + 3, cx + 3)).astype(np.float32)
    return np.asarray(Image.fromarray(g).resize((w, h), Image.BICUBIC))

out = np.zeros((H, W, 3))
dark, mid, light = (np.array(c, float) for c in ((92, 62, 41), (134, 95, 64), (166, 124, 87)))
ph = H // PLANKS
for p in range(PLANKS):
    y = np.linspace(0, 1, ph)[:, None]
    bend = noise(W, ph, 3, 2) * 1.5 + noise(W, ph, 7, 3) * 0.35
    rings = 0.5 + 0.5 * np.sin((y * rng.uniform(2.2, 3.4) + bend) * 2 * np.pi * 2.6)
    fibre = noise(W, ph, 14, 110) * 0.6 + noise(W, ph, 40, ph // 2) * 0.4
    pores = (noise(W, ph, 60, ph - 3) > 0.86) * 0.10
    t = np.clip(0.5 * rings ** 1.6 * 0.7 + 0.55 * fibre + 0.08 * noise(W, ph, 4, 2) - pores + rng.uniform(-0.07, 0.07), 0, 1)[..., None]
    plank = np.where(t < 0.5, dark + (mid - dark) * t * 2, mid + (light - mid) * (t - 0.5) * 2)
    edge = np.minimum(np.arange(ph), np.arange(ph)[::-1])[:, None, None]
    plank = plank * np.clip(0.5 + edge / 5, 0.5, 1)  # seam between planks
    out[p * ph:(p + 1) * ph] = plank
Image.fromarray(out.clip(0, 255).astype('uint8')).save('art/wood.webp', quality=62, method=6)
