"""
Step 2 of the offline sky-tile pipeline: build colour pictures from Webb's science data.

For each job from scripts/wow/jobs.mts this does what the people who make Webb's public images do, automatically:
  1. read each filter's calibrated level-3 mosaic (the SCI array of the *_i2d.fits, streamed with a byte-range
     request from STScI's public S3 mirror, ~30x faster than MAST; error/weight maps are never downloaded) and
     average it down to screen size while it streams,
  2. put every filter on the reference product's pixel grid using the files' own sky coordinates (WCS), so the
     layers line up exactly and the sky map can place the picture with the corners it already has,
  3. subtract each filter's sky background and balance the filters on their bright structures,
  4. fill the narrow detector gaps of one filter from its neighbours (keeps colour, avoids coloured seams),
  5. colour by wavelength (shortest blue -> longest red, chromatic order), white stays white,
  6. one arcsinh stretch on the combined brightness that keeps the colour of bright cores (Lupton et al.),
  7. noise reduction where the signal is faint (luminance and, more strongly, colour noise),
  8. score the result and reject what is only noise.

Output: <out>/<g>/{256,1024,2048}.webp (row 0 = top of the sky image, like MAST previews) and one JSON line per
job in <out>/results.jsonl. Resumable: jobs already in results.jsonl are skipped.

  .venv/Scripts/python scripts/wow/wow.py [--workers 4] [--only g1,g2] [--limit N]
"""
from __future__ import annotations

import argparse
import json
import math
import os
import sys
import time
import traceback
import warnings
from concurrent.futures import ProcessPoolExecutor, as_completed

import numpy as np
import requests
from astropy.io import fits
from astropy.wcs import WCS, FITSFixedWarning
from astropy.wcs.utils import proj_plane_pixel_scales
from PIL import Image
from requests.adapters import HTTPAdapter
from scipy import ndimage as ndi
from urllib3.util.retry import Retry

warnings.simplefilter("ignore", FITSFixedWarning)
warnings.simplefilter("ignore", RuntimeWarning)

S3 = "https://stpubdata.s3.amazonaws.com/jwst/public"
MAST = "https://mast.stsci.edu/portal/Download/file?uri=mast:JWST/product"
BLOCK = 2880
SIZES = (2048, 1024, 256)
VERSION = 2

# ───────────────────────── download ─────────────────────────

_session: requests.Session | None = None


def session() -> requests.Session:
    global _session
    if _session is None:
        s = requests.Session()
        retry = Retry(total=5, backoff_factor=2, status_forcelist=(429, 500, 502, 503, 504), allowed_methods=("GET",))
        s.mount("https://", HTTPAdapter(max_retries=retry))
        s.headers["User-Agent"] = "deepframe-sky-tiles/1"
        _session = s
    return _session


def sources(obs_id: str) -> list[str]:
    """S3 mirror first (jwst/public/<prog>/L3/<t|c...>/<o001|c1012>/), then MAST."""
    head, assoc = obs_id.split("_")[:2]
    prog, obs = head.split("-")
    return [f"{S3}/{prog}/L3/{assoc[0]}/{obs}/{obs_id}_i2d.fits", f"{MAST}/{obs_id}_i2d.fits"]


def get_range(url: str, lo: int, hi: int) -> bytes:
    r = session().get(url, headers={"Range": f"bytes={lo}-{hi}"}, timeout=(15, 120))
    if r.status_code == 206:
        return r.content
    raise IOError(f"HTTP {r.status_code} for {url}")


def read_sci_header(url: str) -> tuple[fits.Header, int]:
    """Header of the SCI extension and the byte offset of its data, from a few range requests."""
    buf = bytearray()

    def need(n: int) -> None:
        while len(buf) < n:
            lo = len(buf)
            buf.extend(get_range(url, lo, lo + max(BLOCK * 24, n - lo) - 1))

    def header_at(pos: int) -> tuple[fits.Header, int]:
        i = pos
        while True:
            need(i + 80)
            card = bytes(buf[i : i + 80])
            i += 80
            if card[:8] == b"END     ":
                break
            if i - pos > BLOCK * 600:
                raise IOError("no END card")
        return fits.Header.fromstring(bytes(buf[pos:i]).decode("ascii", "replace")), -(-i // BLOCK) * BLOCK

    def data_size(h: fits.Header) -> int:
        n = h.get("NAXIS", 0)
        size = abs(h.get("BITPIX", 8)) // 8 * math.prod(h[f"NAXIS{k}"] for k in range(1, n + 1)) if n else 0
        return -(-size // BLOCK) * BLOCK

    hdr, pos = header_at(0)
    pos += data_size(hdr)
    for _ in range(4):
        hdr, data_at = header_at(pos)
        if str(hdr.get("EXTNAME", "")).strip().upper() == "SCI":
            return hdr, data_at
        pos = data_at + data_size(hdr)
    raise IOError("no SCI extension")


def stream(url: str, start: int, length: int):
    """Yield the bytes [start, start+length) in chunks, resuming after a dropped connection."""
    pos, tries = 0, 0
    while pos < length:
        try:
            with session().get(url, headers={"Range": f"bytes={start + pos}-{start + length - 1}"}, stream=True, timeout=(15, 120)) as r:
                if r.status_code != 206:
                    raise IOError(f"HTTP {r.status_code}")
                for chunk in r.iter_content(1 << 20):
                    chunk = chunk[: length - pos]
                    pos += len(chunk)
                    yield chunk
                    if pos >= length:
                        return
        except (requests.RequestException, IOError):
            tries += 1
            if tries > 6:
                raise
            time.sleep(3 * tries)


def read_binned(url: str, off: int, n1: int, n2: int, b: int) -> np.ndarray:
    """SCI array averaged in b×b blocks while it streams (row 0 = FITS row 1, the bottom). NaN = no data."""
    rows_out, cols_out = -(-n2 // b), -(-n1 // b)
    out = np.full((rows_out, cols_out), np.nan, np.float32)
    rowbytes = n1 * 4
    it = stream(url, off, rowbytes * n2)
    pend = bytearray()
    for k in range(rows_out):
        nrows = min(b, n2 - k * b)
        need = nrows * rowbytes
        while len(pend) < need:
            pend.extend(next(it))
        a = np.frombuffer(bytes(pend[:need]), dtype=">f4").reshape(nrows, n1).astype(np.float32)
        del pend[:need]
        a[a == 0] = np.nan  # older pipeline versions leave unexposed pixels at 0
        if cols_out * b != n1:
            a = np.pad(a, ((0, 0), (0, cols_out * b - n1)), constant_values=np.nan)
        blk = a.reshape(nrows, cols_out, b)
        cnt = np.isfinite(blk).sum(axis=(0, 2))
        s = np.nansum(blk, axis=(0, 2))
        out[k] = np.where(cnt >= 0.5 * nrows * b, s / np.maximum(cnt, 1), np.nan)
    return out


def fetch(obs_id: str) -> tuple[str, fits.Header, int]:
    err = None
    for url in sources(obs_id):
        try:
            hdr, off = read_sci_header(url)
            return url, hdr, off
        except Exception as e:  # noqa: BLE001 - try the next source
            err = e
    raise IOError(f"{obs_id}: {err}")


# ───────────────────────── image maths ─────────────────────────


def nsmooth(x: np.ndarray, valid: np.ndarray, s: float) -> np.ndarray:
    """Gaussian smoothing that ignores invalid pixels (normalised convolution)."""
    w = valid.astype(np.float32)
    return ndi.gaussian_filter(np.where(valid, x, 0).astype(np.float32), s) / np.maximum(ndi.gaussian_filter(w, s), 1e-6)


def nsmooth_wide(x: np.ndarray, valid: np.ndarray, s: float) -> np.ndarray:
    """nsmooth for large s, computed on a grid reduced by ~s/3 (same result, a fraction of the time)."""
    f = int(s // 3)
    if f < 2:
        return nsmooth(x, valid, s)
    H, W = x.shape
    gh, gw = -(-H // f), -(-W // f)
    def red(a):
        pad = np.zeros((gh * f, gw * f), np.float32)
        pad[:H, :W] = a
        return pad.reshape(gh, f, gw, f).sum(axis=(1, 3))
    num = ndi.gaussian_filter(red(np.where(valid, x, 0)), s / f)
    den = ndi.gaussian_filter(red(valid.astype(np.float32)), s / f)
    return upsample(num / np.maximum(den, 1e-6), x.shape, f, order=1)


def noise_sigma(x: np.ndarray, lag: int = 3) -> float:
    """Pixel noise from differences of pixels `lag` apart (drizzled mosaics correlate direct neighbours;
    robust to stars and to smooth structure)."""
    d = np.concatenate([(x[:, lag:] - x[:, :-lag]).ravel(), (x[lag:, :] - x[:-lag, :]).ravel()])
    d = d[np.isfinite(d)]
    if d.size < 200:
        return float("nan")
    return float(1.4826 * np.median(np.abs(d - np.median(d))) / math.sqrt(2))


def closing(mask: np.ndarray, r: float) -> np.ndarray:
    """Morphological closing with a disk of radius r (distance transforms: fast for any r)."""
    dil = ndi.distance_transform_edt(~mask) <= r
    return ndi.distance_transform_edt(dil) > r


def block_reduce(x: np.ndarray, valid: np.ndarray, c: int, q: float) -> np.ndarray:
    """q-th percentile of valid pixels in c×c cells (NaN where a cell is mostly empty)."""
    H, W = x.shape
    gh, gw = -(-H // c), -(-W // c)
    pad = np.full((gh * c, gw * c), np.nan, np.float32)
    pad[:H, :W] = np.where(valid, x, np.nan)
    cells = pad.reshape(gh, c, gw, c).transpose(0, 2, 1, 3).reshape(gh, gw, c * c)
    ok = np.isfinite(cells).sum(axis=2) >= 0.25 * c * c
    out = np.nanpercentile(cells, q, axis=2)
    return np.where(ok, out, np.nan).astype(np.float32)


def upsample(grid: np.ndarray, shape: tuple[int, int], c: int, order: int = 3) -> np.ndarray:
    """Cell grid back to pixels (holes filled from neighbours), smooth."""
    g = grid.copy()
    if np.isnan(g).all():
        return np.zeros(shape, np.float32)
    if np.isnan(g).any():
        idx = ndi.distance_transform_edt(np.isnan(g), return_distances=False, return_indices=True)
        g = g[tuple(idx)]
    H, W = shape
    yy = (np.arange(H) + 0.5) / c - 0.5
    xx = (np.arange(W) + 0.5) / c - 0.5
    Y, X = np.meshgrid(np.clip(yy, 0, g.shape[0] - 1), np.clip(xx, 0, g.shape[1] - 1), indexing="ij")
    return ndi.map_coordinates(g, [Y, X], order=order, mode="nearest").astype(np.float32)


def mesh_background(x: np.ndarray, valid: np.ndarray, cells: float = 6, q: float = 10) -> np.ndarray:
    """Sky level on a mesh of cells (q-th percentile of the valid pixels in each), smooth between cells."""
    H, W = x.shape
    c = int(max(32, min(H, W) / cells))
    grid = block_reduce(x, valid, c, q)
    if np.isnan(grid).all():
        return np.zeros(x.shape, np.float32)
    idx = ndi.distance_transform_edt(np.isnan(grid), return_distances=False, return_indices=True)
    grid = ndi.median_filter(grid[tuple(idx)], size=3, mode="nearest")
    return upsample(ndi.gaussian_filter(grid, 0.6, mode="nearest"), x.shape, c)


def sky_background(x: np.ndarray, valid: np.ndarray) -> np.ndarray:
    """Background to subtract. A coarse mesh (1/6 of the frame, darkest tenth) keeps nebulae that fill the frame;
    when the frame is mostly empty sky, a fine mesh (1/14) on the sky between masked sources also removes the
    steps between exposures of a mosaic (MIRI's warm background changes from one exposure to the next)."""
    bg = mesh_background(x, valid, 6, 10)
    r = x - bg
    sig = noise_sigma(r)
    if not math.isfinite(sig) or sig <= 0:
        return bg
    det = valid & (nsmooth(r, valid, 1.5) > 0.8 * sig)
    det = ndi.binary_dilation(det, iterations=3)
    if det[valid].mean() > 0.3:
        return bg
    return mesh_background(x, valid & ~det, 14, 50)


def local_noise(x: np.ndarray, valid: np.ndarray, sig: float, lag: int = 3) -> np.ndarray:
    """How deep the data is across the frame (mosaic edges with fewer exposures are noisier), as a noise level
    between 1× and 6× sig. Measured on dark sky only and carried under bright objects from around them:
    a bright nebula's own photon noise is not shallowness."""
    d = np.full(x.shape, np.nan, np.float32)
    d[:, lag:] = np.abs(x[:, lag:] - x[:, :-lag])
    faint = valid & (nsmooth(x, valid, 1.5) < 3 * sig)
    ok = faint & np.roll(faint, lag, axis=1) & np.isfinite(d)
    c = 24
    grid = block_reduce(d, ok, c, 50) * 1.4826 / math.sqrt(2)
    if np.isnan(grid).all():
        return np.full(x.shape, sig, np.float32)
    idx = ndi.distance_transform_edt(np.isnan(grid), return_distances=False, return_indices=True)
    grid = ndi.median_filter(grid[tuple(idx)], size=3, mode="nearest")
    return np.clip(upsample(ndi.gaussian_filter(grid, 0.7, mode="nearest"), x.shape, c), sig, 6 * sig)


def small_holes(mask: np.ndarray, max_px: int) -> np.ndarray:
    """Enclosed holes in a mask smaller than max_px pixels (saturated star cores)."""
    holes = ndi.binary_fill_holes(mask) & ~mask
    if not holes.any():
        return holes
    lab, n = ndi.label(holes)
    sizes = ndi.sum(holes, lab, index=np.arange(1, n + 1))
    return np.isin(lab, np.flatnonzero(sizes <= max_px) + 1)


def smoothstep(x: np.ndarray, a: float, b: float) -> np.ndarray:
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def hue_rgb(h: float) -> np.ndarray:
    """Fully saturated colour for a hue in degrees."""
    k = lambda n: (n + h / 60) % 6  # noqa: E731
    return np.array([1 - max(0, min(k(5), 4 - k(5), 1)), 1 - max(0, min(k(3), 4 - k(3), 1)), 1 - max(0, min(k(1), 4 - k(1), 1))], np.float32)


def palette(ums: list[float]) -> np.ndarray:
    """Chromatic order: shortest wavelength blue → longest red. Rows sum per channel to 1, so equal light is white."""
    n = len(ums)
    if n == 1:
        # one filter: a gentle tint that encodes the wavelength (blue ~1 μm → amber ~20 μm)
        t = min(1.0, max(0.0, math.log(ums[0] / 0.9) / math.log(21 / 0.9)))
        tint = 0.72 + 0.28 * hue_rgb(215 - 185 * t)
        return (tint / tint.max())[None, :]
    if n == 2:
        cols = np.stack([hue_rgb(205), hue_rgb(30)])
    else:  # blue → orange-gold, the range Webb's image makers use (pure red reads as harsh)
        cols = np.stack([hue_rgb(18 + 207 * (1 - i / (n - 1))) for i in range(n)])
    cols = 0.78 * cols + 0.22  # overlapping, not pure primaries: softer, more natural colour
    return cols / cols.sum(axis=0, keepdims=True)


# ───────────────────────── one picture ─────────────────────────


def build(job: dict, out_dir: str, maxside: int = SIZES[0], log=print) -> dict:
    g = job["g"]
    t0 = time.time()
    ref = job["ref"]
    ref_url, ref_hdr, _ = fetch(ref["obs_id"])
    n1, n2 = ref_hdr["NAXIS1"], ref_hdr["NAXIS2"]
    wcs_ref = WCS(ref_hdr).celestial
    B = max(1, math.ceil(max(n1, n2) / maxside))
    W, H = -(-n1 // B), -(-n2 // B)
    scale_ref = float(np.mean(proj_plane_pixel_scales(wcs_ref)))
    X, Y = np.meshgrid(np.arange(W) * B + (B - 1) / 2, np.arange(H) * B + (B - 1) / 2)
    ra, dec = wcs_ref.wcs_pix2world(X, Y, 0)
    del X, Y

    layers, used, nbytes = [], [], 0
    cache = os.environ.get("WOW_LAYER_CACHE")
    cfile = os.path.join(cache, f"{g}.npz") if cache else None
    if cfile and os.path.exists(cfile):
        z = np.load(cfile, allow_pickle=True)
        layers, used = list(z["layers"]), list(z["used"])
    for f in ([] if layers else job["filters"]):
        try:
            url, hdr, off = (ref_url, ref_hdr, None) if f["obs_id"] == ref["obs_id"] else fetch(f["obs_id"])
            if off is None:
                _, off = read_sci_header(url)
            if hdr.get("BITPIX") != -32:
                raise IOError(f"BITPIX {hdr.get('BITPIX')}")
            m1, m2 = hdr["NAXIS1"], hdr["NAXIS2"]
            wcs = WCS(hdr).celestial
            scale = float(np.mean(proj_plane_pixel_scales(wcs)))
            b = max(1, int(B * scale_ref / scale + 1e-6))
            A = read_binned(url, off, m1, m2, b)
            nbytes += m1 * m2 * 4
            if f["obs_id"] == ref["obs_id"] and b == B:
                L = A  # same grid
            else:
                xs, ys = wcs.wcs_world2pix(ra, dec, 0)
                xb, yb = (xs - (b - 1) / 2) / b, (ys - (b - 1) / 2) / b
                ok = np.isfinite(A)
                v = ndi.map_coordinates(np.where(ok, A, 0).astype(np.float32), [yb, xb], order=1, mode="constant", cval=0)
                m = ndi.map_coordinates(ok.astype(np.float32), [yb, xb], order=1, mode="constant", cval=0)
                L = np.where(m > 0.7, v / np.maximum(m, 1e-6), np.nan).astype(np.float32)
            if np.isfinite(L).mean() < 0.02:
                continue
            layers.append(L)
            used.append(f)
        except Exception as e:  # noqa: BLE001 - a missing filter is not fatal
            log(f"  {g}: skipped {f['filter']}: {e}")
    if not layers:
        raise IOError("no usable filter")
    if cfile and not os.path.exists(cfile):
        os.makedirs(cache, exist_ok=True)
        np.savez(cfile, layers=np.stack(layers), used=np.array(used, dtype=object))
    marks = {"read": round(time.time() - t0, 1)}

    # ── per filter: sky background (coarse mesh), noise ──
    subs, sigs = [], []
    for L in layers:
        # detector and mosaic edges are unreliable (glow, partial exposures): trim ~1″ (but not around the
        # small holes of saturated star cores)
        fin = np.isfinite(L)
        V = (ndi.distance_transform_edt(fin | small_holes(fin, max(3000, int(0.006 * fin.size)))) > max(2.0, 1.0 / (scale_ref * B * 3600))) & fin
        x = np.where(V, L, np.nan)
        x = x - sky_background(x, V)
        sg = noise_sigma(x)
        sg = sg if math.isfinite(sg) and sg > 0 else 1.0
        # far below the sky noise is not light: saturated star centres can come out strongly negative
        x[x < -6 * sg] = np.nan
        sigs.append(sg)
        subs.append(x)
    # ── balance, like a photographer: stars and compact galaxies (sharp peaks seen in every filter) come out white
    # on average and the nebulae take their colour from that; without enough of them, whatever is bright in every
    # filter is balanced instead ──
    Vs = [np.isfinite(x) for x in subs]
    hps = [nsmooth(x, v, 0.8) - nsmooth(x, v, 4) for x, v in zip(subs, Vs)]
    peaks = np.logical_and.reduce([np.nan_to_num(h / s) > 25 for h, s in zip(hps, sigs)])
    common = np.logical_and.reduce([np.nan_to_num(x / s) > 12 for x, s in zip(subs, sigs)])
    balance = "stars" if peaks.sum() >= 40 else "bright" if common.sum() >= 50 else "noise"
    norm = []
    for x, s, h in zip(subs, sigs, hps):
        if balance == "stars":
            ref_level = float(np.median(h[peaks]))
        elif balance == "bright":
            ref_level = float(np.median(x[common]))
        else:
            ref_level = max(float(np.nanpercentile(x, 99.5)), 30 * s)
        norm.append(x / max(ref_level, 1e-12))
    n = len(norm)
    marks["bg"] = round(time.time() - t0, 1)
    valid = [np.isfinite(x) for x in norm]
    anyv = np.logical_or.reduce(valid)

    # ── fill one filter's narrow gaps (detector gaps, chip edges) from the others ──
    if n > 1:
        r = min(40, max(3, round(6.0 / (scale_ref * B * 3600))))  # gaps up to ~12″ wide
        for i in range(n):
            V = valid[i]
            holes = closing(V, r) & ~V & anyv
            if not holes.any():
                continue
            others = [j for j in range(n) if j != i]
            cnt = sum(valid[j].astype(np.float32) for j in others)
            A = sum(np.where(valid[j], norm[j], 0) for j in others) / np.maximum(cnt, 1)
            both = V & (cnt > 0)
            ratio = nsmooth_wide(np.where(both, norm[i], 0), both, r) / np.maximum(np.abs(nsmooth_wide(np.where(both, A, 0), both, r)), 1e-3)
            ratio = np.clip(ratio, 0, 2.5)
            norm[i] = np.where(holes & (cnt > 0), A * ratio, norm[i])
            valid[i] = np.isfinite(norm[i])
    V = np.logical_and.reduce(valid)
    frac_valid = float(V.mean())
    if frac_valid < 0.02:
        raise IOError("filters do not overlap")

    marks["fill"] = round(time.time() - t0, 1)
    # ── colour ──
    pal = palette([f["um"] for f in used])
    stack = np.stack([np.where(V, x, 0) for x in norm])  # n,H,W
    rgb = np.einsum("nc,nhw->chw", pal, stack)
    I = rgb.mean(axis=0) if n > 1 else stack[0]
    sig = noise_sigma(np.where(V, I, np.nan))
    if not math.isfinite(sig) or sig <= 0:
        sig = float(np.std(I[V])) or 1.0
    t = I / sig  # brightness in units of the noise

    # ── noise reduction: smooth where faint, keep detail where bright ──
    V = ndi.binary_erosion(V, iterations=1)
    Is = nsmooth(I, V, 1.1)
    m = smoothstep(t, 3, 25)
    Id = m * I + (1 - m) * Is
    pos = np.maximum(I, 0)
    cs = np.stack([nsmooth(c, V, 2.5) for c in rgb]) / np.maximum(nsmooth(pos, V, 2.5), 1e-6)[None]
    c = rgb / np.maximum(I, 1e-6)[None]
    mc = smoothstep(t, 8, 60)[None]
    chroma = np.where(I[None] > 0, mc * c + (1 - mc) * cs, 1.0) if n > 1 else np.ones_like(rgb)
    chroma = np.clip(chroma, 0, 4)

    # ── stretch (one curve on the brightness, colours kept) ──
    sl = local_noise(I, V, sig)
    x = np.maximum(Id - 2.5 * sl, 0) / sig  # black point 2.5× the local noise: noisy edges go dark
    T = max(float(np.percentile(x[V], 99.95)), 30.0)
    med = float(np.median(x[V]))
    f = lambda k: np.arcsinh(med / k) / np.arcsinh(T / k)  # noqa: E731
    k = 8.0
    if f(k) > 0.22:  # filled frame (nebula, galaxy): soften so the bright parts keep their contrast
        lo, hi = k, T
        for _ in range(40):
            mid = math.sqrt(lo * hi)
            lo, hi = (mid, hi) if f(mid) > 0.22 else (lo, mid)
        k = hi
    lum = np.arcsinh(x / k) / np.arcsinh(T / k)
    depth = smoothstep(-(sl / sig), -3.0, -1.8)  # 1 where the noise is normal, 0 where ≥3× (few exposures)
    lum = lum * depth
    out = chroma * lum[None]
    peak = out.max(axis=0)
    out = np.where(peak[None] > 1, out / np.maximum(peak, 1e-6)[None], out)  # bright cores keep their colour
    L = out.mean(axis=0, keepdims=True)
    out = np.clip(L + 1.2 * (out - L), 0, 1)  # a little more colour
    out[:, ~V] = 0
    # saturated star cores come as "no data" holes: fill small enclosed ones from their bright rim
    core = small_holes(V, max(3000, int(0.006 * V.size)))
    if core.any():
        idx = ndi.distance_transform_edt(~V, return_distances=False, return_indices=True)
        out[:, core] = out[:, idx[0][core], idx[1][core]]
        V = V | core

    marks["stretch"] = round(time.time() - t0, 1)
    # ── score: is there anything to look at? ──
    det = nsmooth(t, V, 1.0) > 5
    lab, nsrc = ndi.label(det)
    if nsrc:
        sizes = ndi.sum(det, lab, index=np.arange(1, nsrc + 1))
        nsrc = int((sizes >= 3).sum())
    fill = float(det[V].mean())
    # share of the visible picture where one filter alone makes the light: real objects mix filters, detector
    # artefacts (a glowing amplifier block, a background step in one filter) usually don't
    mono = 0.0
    if n > 1:
        pos = [nsmooth(np.maximum(np.where(V, x, 0), 0), V, 3) for x in norm]
        tot = np.maximum(sum(pos), 1e-9)
        lead = np.max(np.stack(pos), axis=0) / tot
        seen = V & (nsmooth(lum, V, 3) > 0.08)
        if seen.sum() > 0.01 * V.sum():
            mono = float((lead[seen] > 0.8).mean())
    reason = None
    if frac_valid < 0.08:
        reason = "almost no data"
    elif nsrc < 20 and fill < 0.01:
        reason = "nearly empty (noise only)"

    # ── write ──
    img = Image.fromarray((np.flipud(np.moveaxis(out, 0, -1)) * 255 + 0.5).astype(np.uint8), "RGB")
    os.makedirs(os.path.join(out_dir, g), exist_ok=True)
    files = {}
    for size in SIZES:
        w = min(size, img.width) if img.width >= img.height else max(1, round(img.width * min(size, img.height) / img.height))
        h = max(1, round(img.height * w / img.width))
        im = img if (w, h) == img.size else img.resize((w, h), Image.LANCZOS)
        p = os.path.join(out_dir, g, f"{size}.webp")
        im.save(p + ".tmp", "WEBP", quality=82 if size > 256 else 75, method=6)
        os.replace(p + ".tmp", p)
        files[size] = os.path.getsize(p)
    return {
        "g": g,
        "status": "rejected" if reason else "ok",
        "reason": reason,
        "v": VERSION,
        "w": img.width,
        "h": img.height,
        "filters": [f["filter"] for f in used],
        "score": {"sources": nsrc, "fill": round(fill, 5), "valid": round(frac_valid, 3), "stretch": round(k, 2), "balance": balance, "mono": round(mono, 3)},
        "files": files,
        "mb": round(nbytes / 1e6),
        "s": round(time.time() - t0, 1),
        "t": marks,
    }


def run_one(args: tuple[dict, str]) -> dict:
    job, out_dir = args
    try:
        return build(job, out_dir)
    except Exception as e:  # noqa: BLE001
        return {"g": job["g"], "status": "error", "reason": f"{type(e).__name__}: {e}"[:300], "trace": traceback.format_exc()[-800:]}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--jobs", default=".cache/wow/jobs.json")
    ap.add_argument("--out", default=".cache/wow/out")
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--only", default="")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--redo", action="store_true", help="rebuild jobs already in results.jsonl")
    a = ap.parse_args()
    jobs = json.load(open(a.jobs))["jobs"]
    if a.only:
        want = set(a.only.split(","))
        jobs = [j for j in jobs if j["g"] in want]
    os.makedirs(a.out, exist_ok=True)
    res_path = os.path.join(a.out, "results.jsonl")
    done = set()
    if os.path.exists(res_path) and not a.redo:
        for line in open(res_path):
            r = json.loads(line)
            if r["status"] != "error" and r.get("v") == VERSION:
                done.add(r["g"])
    todo = [j for j in jobs if j["g"] not in done]
    if a.limit:
        todo = todo[: a.limit]
    print(f"{len(todo)} to build ({len(done)} already done), {sum(j['bytes'] for j in todo) / 1e9:.0f} GB, {a.workers} workers", flush=True)
    t0, k, gb = time.time(), 0, 0.0
    with ProcessPoolExecutor(max_workers=a.workers) as ex, open(res_path, "a") as res:
        futs = {ex.submit(run_one, (j, a.out)): j for j in todo}
        for fut in as_completed(futs):
            r = fut.result()
            k += 1
            gb += r.get("mb", 0) / 1000
            res.write(json.dumps(r) + "\n")
            res.flush()
            el = time.time() - t0
            print(f"[{k}/{len(todo)}] {r['g']} {r['status']}{' (' + r['reason'] + ')' if r.get('reason') else ''} "
                  f"{','.join(r.get('filters', []))} {r.get('s', '')}s · {gb:.1f} GB in {el / 60:.0f} min ({gb * 1000 / max(el, 1):.0f} MB/s)", flush=True)


if __name__ == "__main__":
    main()
