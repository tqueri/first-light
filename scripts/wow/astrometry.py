"""Is a built picture where its header says it is? Compares the stars of the picture, placed through the reference
product's header (the placement the sky map uses), with the 2MASS catalogue, and prints the offset.

  .venv/Scripts/python -I scripts/wow/astrometry.py jw10678-o040_t040_nircam [more ids] [--radius 60]

A picture is misplaced when one offset stands far above every other (first peak several times the second) and the
four halves of the picture agree: then east/north go into src/lib/frames/tile-fixes.ts, with the corners printed
here. Several peaks of similar height, or halves that are missing or disagree, mean the test cannot tell (a bright
nebula makes many false "stars"): leave that picture alone.

2MASS suits crowded or dusty fields seen in the infrared; far from the Milky Way it has too few stars per frame to
decide anything. Queries go to VizieR (CfA mirror), one at a time.
"""
import argparse
import json
import math
import os
import sys
import urllib.parse
import urllib.request

import numpy as np
from astropy.wcs import WCS
from astropy.wcs.utils import proj_plane_pixel_scales
from PIL import Image
from scipy import ndimage as ndi

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wow  # noqa: E402


def catalogue(ra: float, dec: float, radius: float) -> np.ndarray:
    q = {"-source": "II/246/out", "-c": f"{ra:.5f} {dec:+.5f}", "-c.rd": f"{radius:.4f}", "-out": "RAJ2000,DEJ2000,Kmag",
         "Kmag": "<13.5", "-out.max": "20000", "-oc.form": "dec"}
    url = "https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?" + urllib.parse.urlencode(q)
    txt = urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "python-urllib"}), timeout=90).read().decode("utf-8", "replace")
    rows = []
    for line in txt.splitlines():
        f = line.split("\t")
        if len(f) >= 3:
            try:
                rows.append([float(f[-3]), float(f[-2]), float(f[-1])])
            except ValueError:
                pass
    return np.array(rows)


def measure(job: dict, out_dir: str, R: int) -> None:
    g = job["g"]
    _, h, _ = wow.fetch(job["ref"]["obs_id"])
    w = WCS(h).celestial
    n1, n2 = h["NAXIS1"], h["NAXIS2"]
    im = np.asarray(Image.open(f"{out_dir}/{g}/2048.webp").convert("L"), dtype=np.float32)
    H, W = im.shape
    sm = ndi.gaussian_filter(im, 1.5)
    ys, xs = np.where((sm == ndi.maximum_filter(sm, 9)) & (sm > 60))
    order = np.argsort(-sm[ys, xs])[:600]
    ys, xs = ys[order], xs[order]
    # picture pixel (row 0 at the top) → array pixel → sky
    ra, dec = w.wcs_pix2world((xs + 0.5) / W * n1 - 0.5, (H - (ys + 0.5)) / H * n2 - 0.5, 0)
    c0 = w.wcs_pix2world([[n1 / 2, n2 / 2]], 0)[0]
    C = catalogue(c0[0], c0[1], 0.5 * math.hypot(n1, n2) * float(np.mean(proj_plane_pixel_scales(w))) + R / 3600)
    print(f"{g}: {len(xs)} stars in the picture, {len(C)} in 2MASS")
    if len(C) < 30 or len(xs) < 30:
        print("  too few stars to tell")
        return
    C = C[np.argsort(C[:, 2])][:1000]
    cd = math.cos(math.radians(c0[1]))
    px, py = (ra - c0[0]) * cd * 3600, (dec - c0[1]) * 3600
    qx, qy = (C[:, 0] - c0[0]) * cd * 3600, (C[:, 1] - c0[1]) * 3600
    # every picture star against every catalogue star: the true offset is where the differences pile up
    dx, dy = (qx[None, :] - px[:, None]).ravel(), (qy[None, :] - py[:, None]).ravel()
    k = (np.abs(dx) < R) & (np.abs(dy) < R)
    hist, ex, ey = np.histogram2d(dx[k], dy[k], bins=2 * R, range=[[-R, R], [-R, R]])
    hs = ndi.uniform_filter(hist, 3) * 9
    rest = hs.copy()
    for n in range(3):
        i, j = np.unravel_index(np.argmax(rest), rest.shape)
        near = k & (np.hypot(dx - (ex[i] + 0.5), dy - (ey[j] + 0.5)) < 1.5)
        print(f"  peak {n + 1}: east {np.median(dx[near]):+.2f}\" north {np.median(dy[near]):+.2f}\"  ({int(near.sum())} pairs; typical bin {np.median(hs):.0f})")
        rest[max(0, i - 6):i + 7, max(0, j - 6):j + 7] = 0
    i, j = np.unravel_index(np.argmax(hs), hs.shape)
    cx, cy = ex[i] + 0.5, ey[j] + 0.5
    star = np.repeat(np.arange(len(px)), len(qx))
    for name, sel in (("east half ", px > 0), ("west half ", px <= 0), ("north half", py > 0), ("south half", py <= 0)):
        m = k & (np.hypot(dx - cx, dy - cy) < 2.0) & sel[star]
        print(f"  {name}: " + (f"east {np.median(dx[m]):+.2f}\" north {np.median(dy[m]):+.2f}\"  ({int(m.sum())} pairs)" if m.sum() > 10 else "too few pairs"))
    px0 = np.array([[0.5, 0.5], [n1 + 0.5, 0.5], [n1 + 0.5, n2 + 0.5], [0.5, n2 + 0.5]])
    cr, cdec = w.wcs_pix2world(px0[:, 0], px0[:, 1], 1)
    print("  corners: " + json.dumps([round(float(v), 6) for pair in zip(cr, cdec) for v in pair]))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("ids", nargs="+")
    ap.add_argument("--jobs", default=".cache/wow/jobs.json")
    ap.add_argument("--out", default=".cache/wow/out")
    ap.add_argument("--radius", type=int, default=60, help="largest offset looked for, arcseconds")
    a = ap.parse_args()
    jobs = {j["g"]: j for j in json.load(open(a.jobs))["jobs"]}
    for g in a.ids:
        if g not in jobs:
            print(f"{g}: not in {a.jobs}", file=sys.stderr)
            continue
        measure(jobs[g], a.out, a.radius)
