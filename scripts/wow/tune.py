"""
Calibrate the look against the official pictures.

The observations ESA/Webb already published as official pictures (jobs.json "references") are never shown as ours;
they are the reference: for each, the official picture is resampled onto our pixel grid through both sky
placements, and the look settings (brightness, softening, colour strength, contrast, sharpening, ...) are fitted
with CMA-ES so our rendering of the same data comes as close as possible, separately for frames a nebula or galaxy
fills and for mostly empty sky. Distributions are compared, not pixels (official pictures are cropped, retouched
and sometimes use other filters): brightness percentiles, colour strength and hue mix, detail at three scales, and
colour difference on a heavily blurred version. Nothing of the official pictures goes into ours: only the settings.

  .venv/Scripts/python scripts/wow/tune.py [--refs 40] [--gens 18] [--size 512]   → scripts/wow/look.json
"""
from __future__ import annotations

import argparse
import json
import math
import os
import re
import sys
import time
from concurrent.futures import ProcessPoolExecutor

import numpy as np
import requests
from PIL import Image
from scipy import ndimage as ndi
from skimage.color import rgb2lab

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wow  # noqa: E402

ROOT = ".cache/wow"
ESA = "https://cdn.esawebb.org/archives/images/screen/{}.jpg"
# name: (low, high, log scale)
PARAMS = {
    "median": (0.06, 0.40, False),
    "k": (2.0, 40.0, True),
    "pc": (0.0, 1.0, False),
    "sat": (0.8, 2.4, False),
    "white": (0.0, 0.35, False),
    "local": (0.0, 1.5, False),
    "local_r": (4.0, 40.0, True),
    "sharp": (0.0, 2.5, False),
    "floor": (0.0, 0.06, False),
    "gamma": (0.6, 1.8, False),
    "h65": (40.0, 110.0, False),
    "h80": (10.0, 60.0, False),
    "h100": (0.0, 40.0, False),
}


def to_params(z: np.ndarray) -> dict:
    out = {}
    for (name, (lo, hi, lg)), v in zip(PARAMS.items(), np.clip(z, 0, 1)):
        out[name] = float(math.exp(math.log(lo) + v * (math.log(hi) - math.log(lo))) if lg else lo + v * (hi - lo))
    return out


def from_params(p: dict) -> np.ndarray:
    z = []
    for name, (lo, hi, lg) in PARAMS.items():
        v = p[name]
        z.append((math.log(v) - math.log(lo)) / (math.log(hi) - math.log(lo)) if lg else (v - lo) / (hi - lo))
    return np.clip(np.array(z), 0, 1)


# ───────────────────────── geometry ─────────────────────────

R = math.pi / 180


def vec(ra, dec):
    a, d = np.asarray(ra) * R, np.asarray(dec) * R
    return np.stack([np.cos(d) * np.cos(a), np.sin(d), -np.cos(d) * np.sin(a)], axis=-1)


def our_sky(corners: list[float], H: int, W: int) -> np.ndarray:
    """Sky direction (H,W,3) of each pixel of our picture (row 0 = top), from its 4 corners BL, BR, TR, TL."""
    c = [vec(corners[2 * i], corners[2 * i + 1]) for i in range(4)]
    u = (np.arange(W) + 0.5) / W
    v = 1 - (np.arange(H) + 0.5) / H  # from the bottom
    U, Vv = np.meshgrid(u, v)
    P = (c[0] * ((1 - U) * (1 - Vv))[..., None] + c[1] * (U * (1 - Vv))[..., None] + c[2] * (U * Vv)[..., None] + c[3] * ((1 - U) * Vv)[..., None])
    return P / np.linalg.norm(P, axis=-1, keepdims=True)


def esa_coords(P: np.ndarray, pic: dict, Wp: int, Hp: int) -> tuple[np.ndarray, np.ndarray]:
    """Column/row in the official picture of sky directions P (same geometry as the sky map's pictureCorners)."""
    a, d, t = pic["ra"] * R, pic["dec"] * R, pic["rot"] * R
    C = vec(pic["ra"], pic["dec"])
    E = np.array([-math.sin(a), 0, -math.cos(a)])
    N = np.array([-math.sin(d) * math.cos(a), math.cos(d), math.sin(d) * math.sin(a)])
    up = N * math.cos(t) - E * math.sin(t)
    right = -E * math.cos(t) - N * math.sin(t)
    hw, hh = math.tan(pic["w"] / 2 * R), math.tan(pic["h"] / 2 * R)
    dc = P @ C
    x = (P @ right) / dc / hw
    y = (P @ up) / dc / hh
    return (x + 1) / 2 * Wp - 0.5, (1 - y) / 2 * Hp - 0.5


# ───────────────────────── data ─────────────────────────


def official_filters() -> dict[str, list[float]]:
    rows = json.load(open(os.path.join(ROOT, "official-filters.json"), encoding="utf-8"))
    out = {}
    for r in rows:
        ums = []
        for f in r["filters"]:
            m = re.search(r"([\d.]+)\s*(nm|μm|µm|um|micron)", f.get("wavelength") or "")
            if m:
                v = float(m.group(1)) / (1000 if m.group(2) == "nm" else 1)
                ums.append(v / 1000 if v > 40 else v)
        out[r["id"]] = ums
    return out


def downsample(layers: list[np.ndarray], size: int) -> tuple[list[np.ndarray], int]:
    H, W = layers[0].shape
    f = max(1, math.ceil(max(H, W) / size))
    if f == 1:
        return layers, 1
    h, w = -(-H // f), -(-W // f)
    out = []
    for L in layers:
        pad = np.full((h * f, w * f), np.nan, np.float32)
        pad[:H, :W] = L
        blk = pad.reshape(h, f, w, f)
        cnt = np.isfinite(blk).sum(axis=(1, 3))
        s = np.nansum(blk, axis=(1, 3))
        out.append(np.where(cnt >= 0.5 * f * f, s / np.maximum(cnt, 1), np.nan).astype(np.float32))
    return out, f


def load_ref(ref: dict, size: int) -> dict | None:
    """Our normalised layers at ≤size px + the official picture on the same grid (display orientation)."""
    z = np.load(os.path.join(ROOT, "layers", f"{ref['g']}.npz"), allow_pickle=True)
    want = {f["obs_id"] for f in ref["filters"]}
    pairs = [(L, u) for L, u in zip(z["layers"], z["used"]) if u["obs_id"] in want] or list(zip(z["layers"], z["used"]))
    pairs.sort(key=lambda p: p[1]["um"])
    layers, used = [p[0] for p in pairs], [p[1] for p in pairs]
    H0, W0 = layers[0].shape
    scale0 = ref["size"] * 3600 / math.sqrt(H0 * W0)
    small, f = downsample(layers, size)
    N = wow.normalise(small, used, scale0 * f)
    H, W = small[0].shape
    # the official picture
    path = os.path.join(ROOT, "esa", f"{ref['esa']}.jpg")
    if not os.path.exists(path):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        r = requests.get(ESA.format(ref["esa"]), timeout=60)
        r.raise_for_status()
        open(path, "wb").write(r.content)
    esa = np.asarray(Image.open(path).convert("RGB"), np.float32) / 255
    Hp, Wp = esa.shape[:2]
    P = our_sky(ref["corners"], H, W)
    cx, cy = esa_coords(P, ref["pic"], Wp, Hp)
    inside = (cx >= 0) & (cx <= Wp - 1) & (cy >= 0) & (cy <= Hp - 1)
    E = np.stack([ndi.map_coordinates(esa[..., c], [cy, cx], order=1, mode="constant", cval=0) for c in range(3)], axis=-1)
    ours_valid = np.flipud(N["V"])
    M = inside & ours_valid & (E.max(axis=-1) > 0.005)  # skip the official picture's own black borders
    if M.mean() < 0.25:
        return None
    return {"g": ref["g"], "esa": ref["esa"], "N": N, "E": E, "M": M, "cls": wow.frame_class(N)}


# ───────────────────────── loss ─────────────────────────


def mblur(x: np.ndarray, M: np.ndarray, s: float) -> np.ndarray:
    w = M.astype(np.float32)
    return ndi.gaussian_filter(np.where(M, x, 0), s) / np.maximum(ndi.gaussian_filter(w, s), 1e-6)


def stats(img: np.ndarray, M: np.ndarray) -> dict:
    lab = rgb2lab(np.clip(img, 0, 1))
    L, a, b = lab[..., 0], lab[..., 1], lab[..., 2]
    C, h = np.hypot(a, b), np.arctan2(b, a)
    hist = np.histogram(h[M], bins=12, range=(-math.pi, math.pi), weights=C[M])[0]
    bands = []
    for s1, s2 in ((0.7, 1.5), (1.5, 3.0), (3.0, 6.0)):
        d = ndi.gaussian_filter(L, s1) - ndi.gaussian_filter(L, s2)
        bands.append(float(np.std(d[M])) + 1e-3)
    sb = max(L.shape) / 50
    return {
        "pct": np.percentile(L[M], [1, 5, 25, 50, 75, 95, 99]),
        "C": float(C[M].mean()),
        "hist": hist / max(hist.sum(), 1e-9),
        "bands": np.array(bands),
        "blur": np.stack([mblur(lab[..., i], M, sb) for i in range(3)], axis=-1),
    }


def loss(ours: dict, ref: dict) -> float:
    M = ref["M"]
    return float(
        1.5 * np.abs(ours["pct"] - ref["pct"]).mean()
        + 0.5 * abs(ours["C"] - ref["C"])
        + 12 * min(1.0, ref["C"] / 12) * np.abs(ours["hist"] - ref["hist"]).sum()  # hue mix matters where there is colour
        + 10 * np.abs(np.log(ours["bands"] / ref["bands"])).sum()
        + 0.5 * np.linalg.norm(ours["blur"] - ref["blur"], axis=-1)[M].mean()
    )


# ───────────────────────── evaluation (worker processes) ─────────────────────────

_REFS: list[dict] = []


def _init(refs_meta: list[dict], size: int) -> None:
    global _REFS
    import warnings
    warnings.simplefilter("ignore")
    _REFS = []
    for m in refs_meta:
        r = load_ref(m, size)
        if r:
            r["stats"] = stats(r["E"], r["M"])
            _REFS.append(r)


def _score(args: tuple[int, dict]) -> float:
    i, look = args
    r = _REFS[i]
    out = wow.colourise(r["N"], look)["out"]
    img = np.flipud(np.moveaxis(out, 0, -1))  # display orientation, like the official picture on our grid
    return loss(stats(img, r["M"]), {**r["stats"], "M": r["M"]})


def main() -> None:
    global _REFS
    ap = argparse.ArgumentParser()
    ap.add_argument("--refs", type=int, default=40, help="calibration pairs per class")
    ap.add_argument("--gens", type=int, default=18)
    ap.add_argument("--size", type=int, default=512)
    ap.add_argument("--workers", type=int, default=4)
    a = ap.parse_args()
    import cma

    jobs = json.load(open(os.path.join(ROOT, "jobs.json")))
    offi = official_filters()
    # pairs with cached layers whose filters the official picture also used (within 6%), one per official picture
    cands = []
    for ref in jobs["references"]:
        if not os.path.exists(os.path.join(ROOT, "layers", f"{ref['g']}.npz")):
            continue
        ums = [f["um"] for f in ref["filters"]]
        off = offi.get(ref["esa"], [])
        match = sum(any(abs(u - o) / u < 0.06 for o in off) for u in ums) / max(1, len(ums))
        back = sum(any(abs(u - o) / o < 0.06 for u in ums) for o in off) / max(1, len(off))  # theirs in ours too
        match = min(match, back)
        if len(ums) >= 2 and match >= 0.66:
            cands.append((match, len(ums), ref))
    cands.sort(key=lambda c: (-c[0], -c[1]))
    seen, metas = set(), []
    for _, _, ref in cands:
        if ref["esa"] in seen:
            continue
        seen.add(ref["esa"])
        metas.append(ref)
    print(f"{len(metas)} candidate pairs (filters matching the official picture's)", flush=True)

    # load once to classify and drop pairs that don't overlap enough
    _init(metas, a.size)
    all_refs = list(_REFS)
    by_g = {m["g"]: m for m in metas}
    by_cls: dict[str, list[dict]] = {"nebula": [], "mixed": [], "sparse": []}
    for r in _REFS:
        by_cls[r["cls"]].append(by_g[r["g"]])
    for c in by_cls:
        by_cls[c] = by_cls[c][: a.refs]
        print(f"{c}: {len(by_cls[c])} pairs: {', '.join(m['esa'] for m in by_cls[c])}", flush=True)

    result = {}
    for cls, metas_c in by_cls.items():
        if len(metas_c) < 3:
            continue
        nref = len(metas_c)
        single = a.workers <= 1  # one process: reuse the pairs already loaded (half the memory)
        if single:
            keep = {m["g"] for m in metas_c}
            _REFS = [r for r in all_refs if r["g"] in keep]
        with ProcessPoolExecutor(max_workers=max(1, a.workers), initializer=_init, initargs=([] if single else metas_c, a.size)) as ex:

            def f(look: dict) -> float:
                args = [(i, look) for i in range(nref)]
                return float(np.mean([_score(x) for x in args] if single else list(ex.map(_score, args))))

            base = dict(wow.LOOKS[cls])
            x0 = from_params(base)
            f0 = f(base)
            print(f"[{cls}] current look: loss {f0:.2f}", flush=True)
            es = cma.CMAEvolutionStrategy(list(x0), 0.25, {"bounds": [0, 1], "popsize": 10, "maxiter": a.gens, "verbose": -9, "seed": 1})
            best, fbest = base, f0
            t0 = time.time()
            while not es.stop():
                xs = es.ask()
                fs = [f({**base, **to_params(np.array(x))}) for x in xs]
                es.tell(xs, fs)
                i = int(np.argmin(fs))
                if fs[i] < fbest:
                    fbest, best = fs[i], {**base, **to_params(np.array(xs[i]))}
                print(f"[{cls}] gen {es.countiter}: best {fbest:.2f} ({time.time() - t0:.0f}s)", flush=True)
            result[cls] = {k: round(v, 4) for k, v in best.items() if k in PARAMS}
            print(f"[{cls}] {f0:.2f} → {fbest:.2f}: {result[cls]}", flush=True)
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "look.json")
    json.dump(result, open(path, "w"), indent=2)
    print("saved", path)


if __name__ == "__main__":
    main()
