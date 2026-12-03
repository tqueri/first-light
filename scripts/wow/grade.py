"""
Colour grading by example, learned from the official pictures.

For every calibration pair (an observation ESA/Webb published as an official picture, see tune.py) this records
two things on the overlap: our rendering's brightness distribution (L* quantiles) and colour strength by brightness
(mean chroma per L* band), and the official picture's. wow.py then grades each new picture toward the official
pictures whose *ours* statistics look most like it: a dark galaxy field follows dark galaxy fields, a bright
nebula follows nebulae. Only statistics are kept: no pixel of an official picture goes into ours.

  .venv/Scripts/python scripts/wow/grade.py [--size 448]   → scripts/wow/grade.json
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
import warnings

import numpy as np
from skimage.color import rgb2lab

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import tune  # noqa: E402
import wow  # noqa: E402

QS = np.linspace(0, 100, 33)
LBANDS = np.linspace(0, 100, 11)


def describe(img: np.ndarray, M: np.ndarray) -> tuple[list[float], list[float]]:
    """L* quantiles and mean chroma per L* band (NaN-free: empty bands borrow from their neighbours)."""
    lab = rgb2lab(np.clip(img, 0, 1))
    L, C = lab[..., 0][M], np.hypot(lab[..., 1], lab[..., 2])[M]
    q = np.percentile(L, QS)
    cb = np.full(len(LBANDS) - 1, np.nan)
    for i in range(len(cb)):
        sel = (L >= LBANDS[i]) & (L < LBANDS[i + 1])
        if sel.sum() >= 30:
            cb[i] = C[sel].mean()
    ok = np.isfinite(cb)
    cb = np.interp(np.arange(len(cb)), np.flatnonzero(ok), cb[ok]) if ok.any() else np.zeros(len(cb))
    return [round(float(v), 3) for v in q], [round(float(v), 3) for v in cb]


def main() -> None:
    warnings.simplefilter("ignore")
    ap = argparse.ArgumentParser()
    ap.add_argument("--size", type=int, default=448)
    a = ap.parse_args()
    jobs = json.load(open(os.path.join(tune.ROOT, "jobs.json")))
    refs = [r for r in jobs["references"] if os.path.exists(os.path.join(tune.ROOT, "layers", f"{r['g']}.npz"))]
    lib, t0 = [], time.time()
    for k, ref in enumerate(refs):
        try:
            r = tune.load_ref(ref, a.size)
        except Exception as e:  # noqa: BLE001
            print(f"  {ref['g']}: {e}", flush=True)
            continue
        if not r:
            continue
        out = wow.colourise(r["N"], {**wow.LOOKS[r["cls"]], "grade": 0})["out"]
        ours = np.flipud(np.moveaxis(out, 0, -1))
        oq, oc = describe(ours, r["M"])
        eq, ec = describe(r["E"], r["M"])
        lib.append({"g": ref["g"], "esa": ref["esa"], "oq": oq, "oc": oc, "eq": eq, "ec": ec})
        if k % 10 == 0:
            print(f"[{k + 1}/{len(refs)}] {len(lib)} pairs ({time.time() - t0:.0f}s)", flush=True)
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "grade.json")
    json.dump({"qs": QS.tolist(), "lbands": LBANDS.tolist(), "pairs": lib}, open(path, "w"))
    print(f"{len(lib)} pairs → {path}")


if __name__ == "__main__":
    main()
