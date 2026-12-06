"""
Step 2 of the offline sky-tile pipeline: build colour pictures from Webb's science data.

For each job from scripts/wow/jobs.mts this does what the people who make Webb's public images do, automatically:
  1. read each filter's calibrated level-3 mosaic (the SCI array of the *_i2d.fits, streamed with a byte-range
     request from STScI's public S3 mirror, ~30x faster than MAST; error/weight maps are never downloaded) and
     average it down to screen size while it streams,
  2. put every filter on the reference product's pixel grid using the files' own sky coordinates (WCS), so the
     layers line up exactly and the sky map can place the picture with the corners it already has,
  3. subtract each filter's sky background and its readout stripes, and balance the filters on their bright
     structures. Where the frame has empty sky, that sky is found once on all filters together and flattened
     with a fine mesh (this removes the steps between detectors and exposures); the body of a nebula or galaxy
     keeps the one sky level of the frame, so none of its glow is subtracted,
  4. fill the narrow detector gaps of one filter from its neighbours (keeps colour, avoids coloured seams),
  5. colour by wavelength (shortest blue -> longest red, chromatic order), white stays white,
  6. one arcsinh stretch on the combined brightness that keeps the colour of bright cores (Lupton et al.),
  7. noise reduction where the signal is faint: light that does not stand clear of the noise pixel by pixel is
     taken at a coarser scale before the stretch, empty sky is set dark, colour noise is smoothed more strongly,
  8. score the result and reject what is only noise,
  9. for the pictures that are kept and whose data is finer than that working grid: read the filters again close to
     Webb's own pixels and put their small-scale detail back (refine): the look stays the calibrated one, the
     sharpness is the telescope's. No upscaling: where the data has no fine detail the picture is just enlarged.

Output: <out>/<g>/{256,1024,2048}.webp, plus 4096.webp where Webb's data is that fine, and c<size>.webp (the clean
rectangle shown in the gallery); row 0 = top of the sky image, like MAST previews. One JSON line per job in
<out>/results.jsonl. Resumable: jobs already in results.jsonl are skipped.

  .venv/Scripts/python scripts/wow/wow.py [--workers 4] [--only g1,g2] [--limit N]
"""
from __future__ import annotations

import argparse
import json
import math
import os
import threading
import time
import traceback
import warnings
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor, as_completed

import numpy as np
import requests
from astropy.io import fits
from astropy.wcs import WCS, FITSFixedWarning
from astropy.wcs.utils import proj_plane_pixel_scales
from PIL import Image
from requests.adapters import HTTPAdapter
from scipy import ndimage as ndi
from scipy.interpolate import RectBivariateSpline
from skimage.color import lab2rgb, rgb2lab
from skimage.restoration import denoise_nl_means
from urllib3.util.retry import Retry

warnings.simplefilter("ignore", FITSFixedWarning)
warnings.simplefilter("ignore", RuntimeWarning)

S3 = "https://stpubdata.s3.amazonaws.com/jwst/public"
MAST = "https://mast.stsci.edu/portal/Download/file?uri=mast:JWST/product"
BLOCK = 2880
SIZES = (2048, 1024, 256)
DETAIL_SIDE = 4096  # the detail grid keeps at least this many pixels on the long side when Webb's data has them
DETAIL_PIXELS = 26e6  # … within this many pixels (memory)
BIG = 4096  # largest file written, when the data is that fine (pictures up to BIG_MIN px stay at SIZES[0])
BIG_MIN = 2560
FETCH_THREADS = 3  # filters of one picture downloaded at the same time
GRID = 32  # lattice (pixels) the mapping between two filters is worked out on
# The look: how far the picture is pushed (palette softness, brightness, colour, local contrast).
# Nebula-filled frames keep their faint glow (low black point), stars are shrunk and whitened, local contrast
# and saturation are pushed like the official pictures; empty-sky frames keep a dark, clean background.
OFFICIAL_POS = [0.0, 0.3, 0.5, 0.65, 0.8, 1.0]
OFFICIAL_HUE = [230.0, 185.0, 120.0, 70.0, 32.0, 0.0]

LOOK = {
    "white": 0.12,  # overlap between filter colours (softer, more natural colour)
    "h65": 70.0, "h80": 32.0, "h100": 0.0,  # hues toward the long-wavelength end (tunable; the rest is fixed)
    "nb": 0.6,  # weight of narrow-band filters (star balancing inflates line emission)
    "median": 0.30,  # where a nebula filling the frame puts its median brightness
    "k": 8.0,  # arcsinh softening, in noise units (larger = gentler)
    "pc": 0.7,  # share of the per-filter-stretched colour (vs linear colour ratios × one luminance curve)
    "sat": 1.15,  # vibrance
    "local": 0.2,  # shadows/highlights local contrast
    "local_r": 25.0,  # its scale: the frame's short side divided by this
    "sharp": 1.0,  # two-scale sharpening amount
    "floor": 0.02,  # sky level (never pure black)
    "gamma": 1.0,  # midtone contrast (>1 darker midtones, more contrast)
    "grade": 0.85,  # how far to grade toward the official pictures most like this one (scripts/wow/grade.py)
    "black": 0.5,  # black point in local-noise units (the soft toe starts there)
}
# separate looks for frames a nebula or galaxy fills and for mostly empty sky (scripts/wow/tune.py fits both
# against the official pictures and writes scripts/wow/look.json)
LOOKS = {"nebula": dict(LOOK), "mixed": dict(LOOK), "sparse": dict(LOOK)}
# mostly empty sky: keep it dark (noise, detector stripes and tile steps stay hidden), no brightening grade
LOOKS["sparse"].update(black=2.5, grade=0.0, local=0.15)
LOOKS["mixed"].update(black=2.5, grade=0.0, local=0.15)
_look_file = os.path.join(os.path.dirname(os.path.abspath(__file__)), "look.json")
if os.path.exists(_look_file):
    for _cls, _vals in json.load(open(_look_file, encoding="utf-8")).items():
        LOOKS[_cls].update(_vals)


REF_SIZE = 448  # the scale the look is calibrated at (scripts/wow/tune.py --size)


def snr_ref(t: np.ndarray, V: np.ndarray) -> np.ndarray:
    """Signal-to-noise smoothed at the calibration scale, whatever the picture's size: the colour and noise gates
    then behave the same in production (2048 px) as when the look was fitted (~448 px)."""
    H, W = t.shape
    f = max(1, round(max(H, W) / REF_SIZE))
    if f == 1:
        return nsmooth(t, V, 2.0)
    h, w = -(-H // f), -(-W // f)
    pad_t = np.zeros((h * f, w * f), np.float32)
    pad_v = np.zeros((h * f, w * f), np.float32)
    pad_t[:H, :W] = np.where(V, t, 0)
    pad_v[:H, :W] = V
    cnt = pad_v.reshape(h, f, w, f).sum(axis=(1, 3))
    tb = pad_t.reshape(h, f, w, f).sum(axis=(1, 3)) / np.maximum(cnt, 1) * f  # binning f×f raises the SNR f×
    vb = cnt >= 0.5 * f * f
    sm = nsmooth(tb, vb, 2.0)
    return upsample(np.where(vb, sm, 0).astype(np.float32), (H, W), f, order=1)


_grade_file = os.path.join(os.path.dirname(os.path.abspath(__file__)), "grade.json")
GRADE = json.load(open(_grade_file, encoding="utf-8")) if os.path.exists(_grade_file) else None
# pictures a galaxy fills from edge to edge (chosen by eye, scripts/wow/curation.json): there is no sky in them to
# fit a background on, and a fitted one digs dark bands into the galaxy's own glow
_curation_file = os.path.join(os.path.dirname(os.path.abspath(__file__)), "curation.json")
FLAT_SKY = set(json.load(open(_curation_file, encoding="utf-8")).get("flat_sky", [])) if os.path.exists(_curation_file) else set()


def apply_grade(out: np.ndarray, V: np.ndarray, amount: float, k: int = 7, sky: np.ndarray | None = None, dark: float = 0.0) -> np.ndarray:
    """Grade toward the official pictures whose (our) statistics are closest to this picture's: remap brightness
    (L*) to their distribution and colour strength to theirs at each brightness. Hues and structure stay ours.
    `sky`: the pixels of empty sky, when the frame has some. The official pictures are mostly filled with their
    nebula: a frame that is partly sky is compared with them on what is not sky, and since their darkest tones
    are brighter than an empty sky, the sky's level is then brought back down to where it was (by `dark`, 0..1),
    fading out over the tones above it. One curve for the whole picture: no shape is cut out of it."""
    if not GRADE or amount <= 0 or V.sum() < 1000:
        return out
    qs, bands = np.array(GRADE["qs"]), np.array(GRADE["lbands"])
    centres = (bands[:-1] + bands[1:]) / 2
    lab = rgb2lab(np.clip(np.moveaxis(out, 0, -1), 0, 1))
    L, A, Bb = lab[..., 0], lab[..., 1], lab[..., 2]
    S = V if sky is None else V & ~sky
    if S.sum() < 1000:
        return out
    Lv, Cv = L[S], np.hypot(A, Bb)[S]
    oq = np.percentile(Lv, qs)
    oc = np.array([Cv[(Lv >= bands[i]) & (Lv < bands[i + 1])].mean() if ((Lv >= bands[i]) & (Lv < bands[i + 1])).sum() >= 30 else np.nan for i in range(len(centres))])
    ok = np.isfinite(oc)
    if not ok.any():
        return out
    oc = np.interp(np.arange(len(oc)), np.flatnonzero(ok), oc[ok])
    lib = GRADE["pairs"]
    d = np.array([np.abs(oq - np.array(p["oq"])).mean() for p in lib])
    near = np.argsort(d)[:k]
    w = 1 / (d[near] + 0.5)
    tq = sum(wi * np.array(lib[i]["eq"]) for wi, i in zip(w, near)) / w.sum()
    tc = sum(wi * np.array(lib[i]["ec"]) for wi, i in zip(w, near)) / w.sum()
    src = np.maximum.accumulate(oq) + np.arange(len(oq)) * 1e-4
    Ln = np.interp(L, src, np.maximum.accumulate(tq))
    f = np.clip(np.interp(Ln, centres, tc) / np.maximum(np.interp(L, centres, oc), 0.5), 0.5, 3.0)
    Lg = L + amount * (Ln - L)
    if sky is not None and dark > 0 and (V & sky).sum() > 500:
        s0 = float(np.percentile(L[V & sky], 90))  # the top of the sky's own tones, before and after the grade
        s1 = s0 + amount * (float(np.interp(s0, src, np.maximum.accumulate(tq))) - s0)
        if s1 > s0:
            Lg = np.maximum(Lg - dark * (s1 - s0) * (1 - smoothstep(Lg, s1, s1 + 40.0)), 0)  # L* runs 0..100
    lab2 = np.stack([Lg, A * (1 + amount * (f - 1)), Bb * (1 + amount * (f - 1))], axis=-1)
    graded = np.moveaxis(lab2rgb(lab2), -1, 0).astype(np.float32)
    return np.where(V[None], np.clip(graded, 0, 1), out)


def deep_luminance(N: dict) -> tuple[np.ndarray, float]:
    """All filters averaged by inverse variance, and its noise."""
    nsig, norm, V = N["nsig"], N["norm"], N["V"]
    wts = np.array([1 / max(s, 1e-12) ** 2 for s in nsig])
    Lw = sum(w * np.where(V, x, 0) for w, x in zip(wts / wts.sum(), norm))
    return Lw, noise_sigma(np.where(V, Lw, np.nan)) or 1.0


def frame_class(N: dict) -> str:
    """'nebula' when the frame has bright large-scale structure (glowing gas, a big galaxy), else 'sparse'.
    Measured on a heavily smoothed image in noise units: detector stripes, leftover background and correlated
    noise stay below ~20σ there, real nebulae reach 30σ and more (checked on a random sample)."""
    V = N["V"]
    Lw, sig = deep_luminance(N)
    big = nsmooth_wide(Lw, V, max(8.0, min(Lw.shape) / 30))[V] / sig
    return "nebula" if big.size and float(np.percentile(big, 90)) > 25 else "sparse"


SKY_BLACK = 2.5  # black point of empty sky, in noise units (hides what the detectors leave there)
SKY_LEVEL = 6.0  # diffuse level (noise units above the frame's darkest sky) from which a patch is not sky
GRADE_SKY = 0.5  # share of the brightening grade a frame with empty sky takes (it lifts faint halos into a haze)
SKY_SHARE = (0.10, 0.25)  # share of the frame that is empty sky: below the first the frame counts as filled


def sky_mask(N: dict, bodies: bool = True) -> np.ndarray:
    """The pixels of empty sky, found once on all filters together (deeper than any one of them, so faint halos
    and wisps are left out too): what stands 0.8 noise units above a coarse background is a source; sources are
    widened, extended ones more. And nothing counts as sky where the level between the sources (the lower quartile
    of each small patch) stands well above the frame's darkest sky: that is the body of a nebula or of a galaxy,
    however smooth. What is left to chance: glow as faint as the steps the detectors leave (a few noise units)
    cannot be told from them, and goes with the sky. `bodies=False` for frames without bright large-scale
    structure: a smooth high level there is the telescope's own glow (MIRI's long wavelengths), not a nebula."""
    V = N["V"]
    Lw, sig0 = deep_luminance(N)
    c = max(12, min(Lw.shape) // 48)
    grid = block_reduce(Lw / sig0, V, c, 25)
    if np.isnan(grid).all():
        return np.zeros(V.shape, bool)
    grid = ndi.median_filter(grid[tuple(ndi.distance_transform_edt(np.isnan(grid), return_distances=False, return_indices=True))], size=3, mode="nearest")
    body = upsample(ndi.gaussian_filter(grid, 1.0, mode="nearest"), V.shape, c, order=1) > SKY_LEVEL
    x = np.where(V, Lw, np.nan)
    r = x - mesh_background(x, V, 6, 10)
    r = r - np.nanmedian(r[V])
    sig = noise_sigma(r)
    if not math.isfinite(sig) or sig <= 0:
        return np.zeros(V.shape, bool)
    det = V & (nsmooth(np.where(V, r, 0), V, 1.5) > 0.8 * sig)
    big = det & ndi.binary_opening(det, iterations=3)
    det = ndi.binary_dilation(det, iterations=3) | ndi.binary_dilation(big, iterations=10)
    return V & ~det & ~body if bodies else V & ~det


VERSION = 8

# ───────────────────────── download ─────────────────────────

_local = threading.local()
_align = threading.Lock()


def session() -> requests.Session:
    """One HTTP session per thread (the filters of a picture download side by side)."""
    s = getattr(_local, "session", None)
    if s is None:
        s = requests.Session()
        retry = Retry(total=5, backoff_factor=2, status_forcelist=(429, 500, 502, 503, 504), allowed_methods=("GET",))
        s.mount("https://", HTTPAdapter(max_retries=retry))
        s.headers["User-Agent"] = "deepframe-sky-tiles/1"
        _local.session = s
    return s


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


STREAM_MAX_S = 1200  # one file may not take longer than this (the picture then goes on without it)


def stream(url: str, start: int, length: int):
    """Yield the bytes [start, start+length) in chunks, resuming after a dropped connection. A connection that
    slows to a trickle (under 200 kB/s for a minute) is dropped and resumed; a file that still takes longer than
    STREAM_MAX_S fails (a stalled transfer once held a worker for hours)."""
    pos, tries, t_start = 0, 0, time.time()
    while pos < length:
        try:
            with session().get(url, headers={"Range": f"bytes={start + pos}-{start + length - 1}"}, stream=True, timeout=(15, 120)) as r:
                if r.status_code != 206:
                    raise IOError(f"HTTP {r.status_code}")
                t_conn, pos_conn = time.time(), pos
                for chunk in r.iter_content(1 << 20):
                    chunk = chunk[: length - pos]
                    pos += len(chunk)
                    yield chunk
                    if pos >= length:
                        return
                    now = time.time()
                    if now - t_start > STREAM_MAX_S:
                        raise TimeoutError(f"transfer over {STREAM_MAX_S} s")
                    if now - t_conn > 60:
                        if (pos - pos_conn) / (now - t_conn) < 200e3:
                            raise IOError("transfer too slow, reconnecting")
                        t_conn, pos_conn = now, pos
        except TimeoutError:
            raise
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


def inpaint(x: np.ndarray, valid: np.ndarray) -> np.ndarray:
    """Fill the invalid pixels smoothly from around them, however wide the hole (normalised convolution at
    doubling scales: plain smoothing fades to black in the middle of a wide hole)."""
    out = np.where(valid, x, 0).astype(np.float32)
    done = valid.copy()
    src = out.copy()
    w = valid.astype(np.float32)
    s = 2.0
    while not done.all() and s < 2 * max(x.shape):
        num, den = ndi.gaussian_filter(src, s), ndi.gaussian_filter(w, s)
        ok = ~done & (den > 1e-3)
        out[ok] = num[ok] / den[ok]
        done |= ok
        s *= 2
    return out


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


def mesh_background(x: np.ndarray, valid: np.ndarray, cells: float = 6, q: float = 10, order: int = 3, smooth_fill: bool = False) -> np.ndarray:
    """Sky level on a mesh of cells (q-th percentile of the valid pixels in each), smooth between cells."""
    H, W = x.shape
    c = int(max(32, min(H, W) / cells))
    grid = block_reduce(x, valid, c, q)
    if np.isnan(grid).all():
        return np.zeros(x.shape, np.float32)
    if smooth_fill:  # under a large source: a smooth surface from the sky all around it, not the nearest cell's level
        ok = np.isfinite(grid)
        grid = np.where(ok, ndi.median_filter(grid[tuple(ndi.distance_transform_edt(~ok, return_distances=False, return_indices=True))], size=3, mode="nearest"), np.nan)
        grid = inpaint(grid, ok)
    else:
        idx = ndi.distance_transform_edt(np.isnan(grid), return_distances=False, return_indices=True)
        grid = ndi.median_filter(grid[tuple(idx)], size=3, mode="nearest")
    return upsample(ndi.gaussian_filter(grid, 0.6, mode="nearest") if order == 3 else grid, x.shape, c, order=order)


def sky_background(x: np.ndarray, valid: np.ndarray, fine: bool = False) -> np.ndarray:
    """Background to subtract. Where a nebula or galaxy fills the frame: one sky pedestal for the whole frame (a
    mesh across it would subtract its own glow). Mostly empty sky: a fine mesh on the sky between masked sources,
    which also removes the steps between the exposures of a mosaic."""
    coarse = mesh_background(x, valid, 6, 10)
    r = x - coarse
    r = r - np.nanmedian(r[valid])  # the 10th-percentile mesh sits ~1.3σ under the sky
    sig = noise_sigma(r)
    if not math.isfinite(sig) or sig <= 0:
        return coarse
    det = valid & (nsmooth(np.where(valid, r, 0), valid, 1.5) > 0.8 * sig)
    big = det & ndi.binary_opening(det, iterations=3)  # extended sources get a wider mask
    det = ndi.binary_dilation(det, iterations=3) | ndi.binary_dilation(big, iterations=10)
    if det[valid].mean() > 0.3 and not fine:
        H, W = x.shape
        grid = block_reduce(x, valid, int(max(32, min(H, W) / 6)), 10)
        return np.full(x.shape, float(np.nanpercentile(grid, 5)) if np.isfinite(grid).any() else 0.0, np.float32)
    sky = valid & ~det
    if sky.mean() < 0.15:  # almost no clean sky between sources: mask only the brightest
        sky = valid & ~ndi.binary_dilation(valid & (nsmooth(np.where(valid, r, 0), valid, 1.5) > 3 * sig), iterations=3)
    return sky_mesh(x, sky)


def sky_mesh(x: np.ndarray, sky: np.ndarray) -> np.ndarray:
    """The sky level under the whole frame, from the pixels of empty sky: their median on a fine mesh (carried
    smoothly under the sources and nebulae from the sky around them), plus each row's and column's own offset."""
    bg = mesh_background(x, sky, 40, 50, order=1, smooth_fill=True)
    # detector stripes (rows/columns of slightly different level): remove each row's and column's sky median
    rr = np.where(sky, x - bg, np.nan)
    for axis in (1, 0):
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            med = np.nanmedian(rr, axis=axis)
        # only for rows and columns with enough sky to tell: a column that is mostly nebula, its few sky pixels
        # sitting on a star's diffraction spike, would be shifted as a whole and show as a line
        enough = sky.sum(axis=axis) >= 0.2 * sky.shape[axis]
        med = np.where(np.isfinite(med) & enough, med, 0).astype(np.float32)
        off = med[:, None] if axis == 1 else med[None, :]
        bg = bg + off
        rr = rr - off
    return bg


def stripes(x: np.ndarray, V: np.ndarray, sig: float, scale_px: float, length: float = 16.0) -> np.ndarray:
    """Readout stripes (NIRCam's 1/f noise: rows slightly brighter or darker than their neighbours, over the
    length of a readout channel, ~16″, or of a whole detector), as a map to subtract. Measured on a high-passed
    copy, on pixels that look like sky (stars and sharp structure left out, the rest clipped at ±2σ), as a running
    mean along each row; only the row-to-row part is kept, so large-scale light (a nebula, a gradient) is never
    touched. The estimate is made twice, on the even and on the odd columns: real stripes agree between the two,
    noise and nebula structure do not, and each place keeps only the share of the model the two halves agree on
    (a local Wiener filter), so nothing is removed where there are no stripes."""
    H, W = x.shape
    s = max(6.0, min(H, W) / 50)
    x0 = np.where(V, x, 0).astype(np.float32)
    # the large-scale light, worked out without the stars: a bright star's halo would otherwise leak into the
    # high-passed copy and its whole neighbourhood would be left out
    M = V
    for _ in range(2):
        r = x0 - nsmooth_wide(x0, M, s)
        M = V & ~ndi.binary_dilation(V & (np.abs(r) > 3 * sig), iterations=2)
    ok = M & (np.abs(r) < 2.5 * sig)
    rw = np.where(ok, np.clip(r, -2 * sig, 2 * sig), 0).astype(np.float32)
    L = min(max(31, int(length / scale_px)) | 1, (W // 2) | 1)

    def rows(sel: np.ndarray) -> np.ndarray:
        num = ndi.uniform_filter1d(np.where(sel, rw, 0), L, axis=1, mode="constant")
        den = ndi.uniform_filter1d(sel.astype(np.float32), L, axis=1, mode="constant")
        rowm = np.where(den > 0.08, num / np.maximum(den, 1e-3), 0).astype(np.float32)
        return rowm - ndi.gaussian_filter1d(rowm, s, axis=0, mode="nearest")

    even = np.zeros((1, W), bool)
    even[:, 0::2] = True
    a, b, m = rows(ok & even), rows(ok & ~even), rows(ok)
    box = lambda v: ndi.uniform_filter(v, (15, L), mode="nearest")  # noqa: E731
    agree = np.clip(box(a * b) / np.maximum(box(0.25 * (a + b) ** 2), 1e-30), 0, 1)
    return np.where(V, m * agree, 0).astype(np.float32)


def destripe(x: np.ndarray, V: np.ndarray, sig: float, scale_px: float) -> np.ndarray:
    """The stripes to subtract. They run along the detector's rows, which a mosaic can show either way up: the
    direction is the one across which neighbouring pixels differ more than along it (stripes add to the first
    only). Only that direction is treated, since the other holds Webb's long diffraction spikes, which are
    straight lines too. First over the length of a detector, then of a readout channel."""
    def mad(d: np.ndarray) -> float:
        d = d[np.isfinite(d)]
        return float(np.median(np.abs(d - np.median(d)))) if d.size > 200 else float("nan")

    xv = np.where(V, x, np.nan)
    across_rows, along_rows = mad(xv[3:, :] - xv[:-3, :]), mad(xv[:, 3:] - xv[:, :-3])
    total = np.zeros(x.shape, np.float32)
    if not (math.isfinite(across_rows) and math.isfinite(along_rows)) or min(across_rows, along_rows) <= 0:
        return total
    ratio = across_rows / along_rows
    if max(ratio, 1 / ratio) < 1.015:
        return total
    turn = ratio < 1
    for length in (64.0, 16.0):
        y = np.where(V, x - total, np.nan)
        total += stripes(y.T, V.T, sig, scale_px, length).T if turn else stripes(y, V, sig, scale_px, length)
    return total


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


def fill_cores(x: np.ndarray, holes: np.ndarray) -> np.ndarray:
    """Fill holes (saturated star centres) with 1.5× the brightest pixel of their rim, softened: a burnt-out core,
    not a black dot or a pinwheel."""
    lab, n = ndi.label(holes)
    if not n:
        return x
    ok = np.isfinite(x)
    rim = ndi.binary_dilation(holes, iterations=2) & ~holes & ok
    rim_lab = ndi.grey_dilation(lab, size=5) * rim
    mx = np.array(ndi.maximum(np.where(rim, x, -np.inf), labels=rim_lab, index=np.arange(1, n + 1)), dtype=np.float64)
    vals = np.where(np.isfinite(mx), 1.5 * mx, np.nan).astype(np.float32)
    y = x.copy()
    y[holes] = vals[lab[holes] - 1]
    fin = np.isfinite(y)
    sm = nsmooth(np.where(fin, y, 0), fin, 1.0)
    y[holes & fin] = sm[holes & fin]
    return y


def small_holes(mask: np.ndarray, max_px: int) -> np.ndarray:
    """Enclosed holes in a mask smaller than max_px pixels (saturated star cores)."""
    holes = ndi.binary_fill_holes(mask) & ~mask
    if not holes.any():
        return holes
    lab, n = ndi.label(holes)
    sizes = ndi.sum(holes, lab, index=np.arange(1, n + 1))
    return np.isin(lab, np.flatnonzero(sizes <= max_px) + 1)


def clean_rect(mask: np.ndarray, max_aspect: float = 2.0) -> tuple[int, int, int, int]:
    """Largest axis-aligned rectangle (x0, y0, x1, y1) of the mask with no gaps, aspect at most max_aspect:
    what the gallery shows, so a picture never looks unfinished (ragged mosaic edges, holes)."""
    ys, xs = np.nonzero(mask)
    if not len(ys):
        return 0, 0, mask.shape[1], mask.shape[0]
    by0, by1, bx0, bx1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    box = mask[by0:by1, bx0:bx1]
    if box.mean() >= 0.995 and (bx1 - bx0) <= max_aspect * (by1 - by0) and (by1 - by0) <= max_aspect * (bx1 - bx0):
        return int(bx0), int(by0), int(bx1), int(by1)
    f = max(1, round(max(mask.shape) / 400))
    h, w = mask.shape[0] // f, mask.shape[1] // f
    m = mask[: h * f, : w * f].reshape(h, f, w, f).all(axis=(1, 3))
    heights = np.zeros(w + 1, int)
    best = (0, 0, 0, 0, 0)
    for y in range(h):
        heights[:w] = np.where(m[y], heights[:w] + 1, 0)
        stack: list[tuple[int, int]] = []
        for x in range(w + 1):
            hx = int(heights[x])
            start = x
            while stack and stack[-1][1] >= hx:
                s0, sh = stack.pop()
                width = x - s0
                hh, ww = sh, width
                if ww > max_aspect * hh:
                    ww = int(max_aspect * hh)
                if hh > max_aspect * ww:
                    hh = int(max_aspect * ww)
                if hh * ww > best[0]:
                    cx0 = s0 + (width - ww) // 2
                    cy1 = y + 1 - (sh - hh) // 2
                    best = (hh * ww, cx0, cy1 - hh, cx0 + ww, cy1)
                start = s0
            stack.append((start, hx))
    _, x0, y0, x1, y1 = best
    return x0 * f, y0 * f, x1 * f, y1 * f


def smoothstep(x: np.ndarray, a: float, b: float) -> np.ndarray:
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def hue_rgb(h: float) -> np.ndarray:
    """Fully saturated colour for a hue in degrees."""
    k = lambda n: (n + h / 60) % 6  # noqa: E731
    return np.array([1 - max(0, min(k(5), 4 - k(5), 1)), 1 - max(0, min(k(3), 4 - k(3), 1)), 1 - max(0, min(k(1), 4 - k(1), 1))], np.float32)


def palette(ums: list[float], look: dict | None = None) -> np.ndarray:
    """Chromatic order: shortest wavelength blue → longest red. Rows sum per channel to 1, so equal light is white."""
    n = len(ums)
    if n == 1:
        # one filter: a gentle tint that encodes the wavelength (blue ~1 μm → amber ~20 μm)
        t = min(1.0, max(0.0, math.log(ums[0] / 0.9) / math.log(21 / 0.9)))
        tint = 0.72 + 0.28 * hue_rgb(215 - 185 * t)
        return (tint / tint.max())[None, :]
    if n == 2:
        cols = np.stack([hue_rgb(205), hue_rgb(30)])
    else:  # the rule of the official pictures, learned from the filter tables of 260 of them: position (half rank,
        # half log-wavelength) → shortest blue, then cyan, green in the middle, a quick turn through yellow and
        # orange, longest red
        lw = np.log(np.array(ums, float))
        pos = 0.5 * np.arange(n) / (n - 1) + 0.5 * (lw - lw.min()) / max(1e-9, lw.max() - lw.min())
        look = look or LOOK
        hues = OFFICIAL_HUE[:3] + [look.get("h65", OFFICIAL_HUE[3]), look.get("h80", OFFICIAL_HUE[4]), look.get("h100", OFFICIAL_HUE[5])]
        cols = np.stack([hue_rgb(float(np.interp(q, OFFICIAL_POS, hues))) for q in pos])
    look = look or LOOK
    cols = (1 - look["white"]) * cols + look["white"]  # a little overlap between filters: softer colour
    return cols / cols.sum(axis=0, keepdims=True)


# ───────────────────────── one picture ─────────────────────────


def bin_base(n1: int, n2: int, maxside: int = SIZES[0]) -> int:
    """Block size of the grid the look is worked out on (long side ≤ maxside)."""
    return max(1, math.ceil(max(n1, n2) / maxside))


def bin_detail(n1: int, n2: int) -> int:
    """Block size of the grid the fine detail is taken from: as close to Webb's own pixels as memory allows."""
    B = max(1, max(n1, n2) // DETAIL_SIDE)
    while (n1 / B) * (n2 / B) > DETAIL_PIXELS:
        B += 1
    return B


def prepare(job: dict, maxside: int = SIZES[0], log=print, detail: bool = False) -> dict:
    """Fetch and align: every filter on the reference grid (cached per filter in WOW_LAYER_CACHE; the detail grid,
    see bin_detail, only in WOW_DETAIL_CACHE when set: it is large)."""
    g = job["g"]
    ref = job["ref"]
    ref_url, ref_hdr, _ = fetch(ref["obs_id"])
    n1, n2 = ref_hdr["NAXIS1"], ref_hdr["NAXIS2"]
    wcs_ref = WCS(ref_hdr).celestial
    B = bin_detail(n1, n2) if detail else bin_base(n1, n2, maxside)
    W, H = -(-n1 // B), -(-n2 // B)
    scale_ref = float(np.mean(proj_plane_pixel_scales(wcs_ref)))
    # where each pixel of the grid falls in another filter's image: worked out exactly on a coarse lattice and
    # interpolated (both images are flat projections of the same patch of sky, so the mapping is very smooth)
    gy, gx = np.arange(0, H + GRID, GRID, dtype=float), np.arange(0, W + GRID, GRID, dtype=float)
    ky, kx = min(3, len(gy) - 1), min(3, len(gx) - 1)
    X, Y = np.meshgrid(gx * B + (B - 1) / 2, gy * B + (B - 1) / 2)
    ra, dec = wcs_ref.wcs_pix2world(X, Y, 0)
    del X, Y

    layers, used, nbytes = [], [], 0
    cache = os.environ.get("WOW_DETAIL_CACHE" if detail else "WOW_LAYER_CACHE")
    cfile = os.path.join(cache, f"{g}.npz") if cache else None
    cached: dict[str, tuple[np.ndarray, dict]] = {}
    if cfile and os.path.exists(cfile):
        with np.load(cfile, allow_pickle=True) as z:  # closed before the file is replaced (Windows)
            cached = {u["obs_id"]: (np.array(L), u) for L, u in zip(z["layers"], z["used"]) if L.shape == (H, W)}
    def one(f: dict) -> tuple[np.ndarray, int] | None:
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
            if f["obs_id"] == ref["obs_id"] and b == B:
                L = A  # same grid
            else:
                xs, ys = wcs.wcs_world2pix(ra, dec, 0)
                with _align:  # one at a time: the coordinate arrays are large
                    rows, cols = np.arange(H, dtype=float), np.arange(W, dtype=float)
                    xb = RectBivariateSpline(gy, gx, (xs - (b - 1) / 2) / b, kx=kx, ky=ky)(rows, cols).astype(np.float32)
                    yb = RectBivariateSpline(gy, gx, (ys - (b - 1) / 2) / b, kx=kx, ky=ky)(rows, cols).astype(np.float32)
                    ok = np.isfinite(A)
                    v = ndi.map_coordinates(np.where(ok, A, 0).astype(np.float32), [yb, xb], order=1, mode="constant", cval=0)
                    m = ndi.map_coordinates(ok.astype(np.float32), [yb, xb], order=1, mode="constant", cval=0)
                    del xb, yb
                    L = np.where(m > 0.7, v / np.maximum(m, 1e-6), np.nan).astype(np.float32)
            return (L, m1 * m2 * 4) if np.isfinite(L).mean() >= 0.02 else None
        except Exception as e:  # noqa: BLE001 - a missing filter is not fatal
            log(f"  {g}: skipped {f['filter']}: {e}")
            return None

    todo = [f for f in job["filters"] if f["obs_id"] not in cached]
    with ThreadPoolExecutor(max_workers=FETCH_THREADS) as ex:  # network-bound: side by side
        got = dict(zip([f["obs_id"] for f in todo], ex.map(one, todo)))
    fresh = False
    for f in job["filters"]:
        if f["obs_id"] in cached:
            L, u = cached[f["obs_id"]]
            layers.append(L)
            used.append(u)
        elif got.get(f["obs_id"]) is not None:
            L, nb = got[f["obs_id"]]
            layers.append(L)
            used.append(f)
            nbytes += nb
            fresh = True
    if not layers:
        raise IOError("no usable filter")
    if cfile and fresh:
        os.makedirs(cache, exist_ok=True)
        keep = [(L, u) for o, (L, u) in cached.items() if o not in {x["obs_id"] for x in used}]
        allL = layers + [L for L, _ in keep]
        allU = used + [u for _, u in keep]
        np.savez(cfile + ".tmp.npz", layers=np.stack(allL), used=np.array(allU, dtype=object))
        os.replace(cfile + ".tmp.npz", cfile)
    return {"layers": layers, "used": used, "nbytes": nbytes, "scale_px": scale_ref * B * 3600, "B": B, "n": (n1, n2),
            "spin": spike_spin(ref_hdr, wcs_ref, n1, n2, scale_ref)}


def spike_spin(hdr: fits.Header, wcs: WCS, n1: int, n2: int, scale: float) -> float:
    """Counter-clockwise rotation (degrees, within ±90) of the displayed picture that makes Webb's diffraction
    spikes upright: the six big spikes are set by the telescope's V3 axis (PA_V3 in the header, east of north),
    two of them along it. Webb's own picture makers keep the spikes vertical and horizontal in almost every
    release. 0 when the header has no PA_V3."""
    pa = hdr.get("PA_V3")
    if pa is None:
        return 0.0
    cx, cy = n1 / 2, n2 / 2
    r0, d0 = wcs.wcs_pix2world([[cx, cy]], 0)[0]
    step = 20 * scale
    r1 = r0 + step * math.sin(math.radians(pa)) / max(1e-6, math.cos(math.radians(d0)))
    d1 = d0 + step * math.cos(math.radians(pa))
    x1, y1 = wcs.wcs_world2pix([[r1, d1]], 0)[0]
    # display: x to the right, FITS +y up (pictures are flipped so row 0 is the top)
    phi = math.degrees(math.atan2(x1 - cx, y1 - cy))  # V3 from "up", clockwise
    return round(((phi + 90) % 180) - 90, 2)


def render(layers: list[np.ndarray], used: list[dict], scale_px: float, look: dict | None = None, flat: bool = False) -> dict:
    """layers: one array per filter on the same grid (row 0 = FITS bottom); scale_px: arcsec per pixel.
    `flat`: remove one sky level per filter instead of a fitted background (see FLAT_SKY).
    Returns the picture (3,H,W in 0..1) and what scoring needs."""
    N = normalise(layers, used, scale_px, quick=True, flat=flat)  # a first look: what kind of frame, and where its sky is
    cls = frame_class(N)
    # how much of the frame is empty sky. Where there is enough of it, the sky is flattened with a fine mesh fitted
    # on those pixels (the same ones for every filter), which removes the steps between detectors and exposures;
    # sources and nebulae keep their light above the sky around them. A frame filled with nebula has no sky to fit:
    # it keeps one sky level for the whole frame, so none of its glow is subtracted. In between, the two
    # backgrounds are mixed by one number for the whole frame (as are the black point and the grade further on).
    sky = sky_mask(N, bodies=cls == "nebula")
    share = float(sky[N["V"]].mean()) if N["V"].any() else 0.0
    del N  # its arrays are large, and the second pass needs the room
    mix = float(smoothstep(np.float32(share), *SKY_SHARE))
    N = normalise(layers, used, scale_px, fine=cls == "sparse", sky=sky if mix > 0 else None, mix=mix, flat=flat)
    N["cls"], N["sky_share"], N["sky"] = cls, share, sky
    return colourise(N, look)


def normalise(layers: list[np.ndarray], used: list[dict], scale_px: float, fine: bool = False, sky: np.ndarray | None = None,
              mix: float = 1.0, quick: bool = False, flat: bool = False) -> dict:
    """What does not depend on the look: background, noise, balance, gaps. `sky` (see sky_mask): the pixels the
    fine background is fitted on, the same for every filter; `mix` (0..1): how much of that background is used,
    the rest being the frame's ordinary one. `quick`: without the stripes and the gap filling (enough to tell
    what kind of frame this is)."""
    # ── per filter: sky background (coarse mesh), noise ──
    subs, sigs, bgs = [], [], []
    for L in layers:
        # detector and mosaic edges are unreliable (glow, partial exposures): trim ~1″ (but not around the
        # small holes of saturated star cores)
        fin = np.isfinite(L)
        cores = small_holes(fin, max(3000, int(0.006 * fin.size)))
        L = fill_cores(L, cores)
        fin = np.isfinite(L)
        V = (ndi.distance_transform_edt(fin) > max(2.0, 1.0 / (scale_px))) & fin
        x = np.where(V, L, np.nan)
        if flat:  # one level: the faintest smooth part of the frame
            sm = nsmooth(x, V, max(6.0, 0.004 * max(x.shape)))
            bg = np.full(x.shape, np.nanpercentile(np.where(V, sm, np.nan), 0.5), np.float32)
        elif sky is None:
            bg = sky_background(x, V, fine)
        elif mix >= 1:
            bg = sky_mesh(x, V & sky)
        else:
            bg = mix * sky_mesh(x, V & sky) + (1 - mix) * sky_background(x, V, fine)
        x = x - bg
        sg = noise_sigma(x)
        sg = sg if math.isfinite(sg) and sg > 0 else 1.0
        st = np.zeros(x.shape, np.float32) if quick else destripe(x, V, sg, scale_px)
        x, bg = x - st, bg + st
        bgs.append(bg)
        # far below the sky noise is not light: saturated star centres can come out strongly negative
        neg = ndi.binary_dilation(np.nan_to_num(x, nan=0) < -6 * sg, iterations=1) & V
        if neg.any():
            x = fill_cores(np.where(neg, np.nan, x), neg)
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
    def ap_flux(x: np.ndarray, v: np.ndarray) -> np.ndarray:  # 7×7 box minus the local annulus out to 15×15
        x0 = np.where(v, x, 0).astype(np.float32)
        s7, s15 = ndi.uniform_filter(x0, 7) * 49, ndi.uniform_filter(x0, 15) * 225
        return s7 - 49 * (s15 - s7) / (225 - 49)
    norm, nsig, gain = [], [], []
    for x, s, h, f in zip(subs, sigs, hps, used):
        if balance == "stars":
            ref_level = float(np.median(ap_flux(x, np.isfinite(x))[peaks]))
        elif balance == "bright":
            ref_level = float(np.median(x[common]))
        else:
            ref_level = max(float(np.nanpercentile(x, 99.5)), 30 * s)
        ref_level = max(ref_level, 1e-12)
        w = LOOK["nb"] if f["filter"].endswith("N") else 1.0
        norm.append(w * x / ref_level)
        gain.append(w / ref_level)
        nsig.append(w * s / ref_level)
    n = len(norm)
    valid = [np.isfinite(x) for x in norm]
    anyv = np.logical_or.reduce(valid)

    # ── fill one filter's narrow gaps (detector gaps, chip edges) from the others ──
    if n > 1 and not quick:
        r = min(40, max(3, round(6.0 / (scale_px))))  # gaps up to ~12″ wide
        for i in range(n):
            V = valid[i]
            # narrow gaps, and any gap enclosed by data (where the gaps between detectors cross, the dithers
            # often leave a patch wider than the gaps themselves)
            holes = closing(V, r) & ~V
            holes = (holes | small_holes(V | holes, int(0.03 * V.size))) & anyv  # once the gap lines are closed
            if not holes.any():
                continue
            # each other filter predicts this one (scaled by their local ratio around the gap), the nearest in
            # wavelength counting most; only the filters that have data at a given pixel are used there (inside
            # the gaps between NIRCam's short-wavelength detectors, the other short filters are missing too)
            est = np.zeros(V.shape, np.float32)
            wsum = np.zeros(V.shape, np.float32)
            near = sorted((j for j in range(n) if j != i), key=lambda j: abs(math.log(used[i]["um"] / used[j]["um"])))
            for j in near[:3]:
                use = holes & valid[j]
                both = V & valid[j]
                if not use.any() or both.sum() < 100:
                    continue
                num = nsmooth_wide(np.where(both, norm[i], 0), both, r)
                den = nsmooth_wide(np.where(both, norm[j], 0), both, r)
                ratio = np.clip(np.nan_to_num(num / np.maximum(np.abs(den), 1e-3), nan=1.0), 0, 2.5)
                wj = 1.0 / (1.0 + 5 * abs(math.log(used[i]["um"] / used[j]["um"])))
                est[use] += wj * norm[j][use] * ratio[use]
                wsum[use] += wj
            fill = holes & (wsum > 0)
            norm[i] = np.where(fill, est / np.maximum(wsum, 1e-9), norm[i])
            valid[i] = np.isfinite(norm[i])
    V = np.logical_and.reduce(valid)
    frac_valid = float(V.mean())
    if frac_valid < 0.02:
        raise IOError("filters do not overlap")

    return {"norm": norm, "nsig": nsig, "V": V, "n": n, "used": used, "frac_valid": frac_valid, "balance": balance, "bg": bgs, "gain": gain}


def neutral_sky(out: np.ndarray, V: np.ndarray, cells: int = 24) -> np.ndarray:
    """Make the empty sky neutral, as the people who make Webb's pictures do: the darkest pixels of each patch
    (~1/24 of the frame) give its sky level and colour; where that level is close to the frame's sky (a patch of
    mostly empty sky, not a nebula), its colour cast is removed. This hides the
    tinted rectangles a detector can leave. Only the colour changes, never the brightness (matching levels too
    turned faint glow into blotches), and only near the local sky level: anything clearly brighter (a galaxy, a
    wisp of nebula) keeps its colour."""
    H, W = V.shape
    c = max(16, min(H, W) // cells)
    gh, gw = -(-H // c), -(-W // c)

    def cellify(a: np.ndarray) -> np.ndarray:
        pad = np.full((gh * c, gw * c), np.nan, np.float32)
        pad[:H, :W] = np.where(V, a, np.nan)
        return pad.reshape(gh, c, gw, c).transpose(0, 2, 1, 3).reshape(gh, gw, c * c)

    Y = out.mean(axis=0)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        Yc = cellify(Y)
        cnt = np.isfinite(Yc).sum(axis=2)
        dark = Yc <= np.nanmedian(Yc, axis=2)[..., None]
        lvl = np.nanmedian(np.where(dark, Yc, np.nan), axis=2)
        meds = np.stack([np.nanmedian(np.where(dark, cellify(out[ch]), np.nan), axis=2) for ch in range(3)])
    ok = (cnt >= 0.3 * c * c) & np.isfinite(lvl)
    if ok.sum() < 4:
        return out
    Yg = float(np.percentile(lvl[ok], 25))  # the sky, even when a galaxy or a cloud fills most of the frame
    wc = np.where(ok, 1 - smoothstep(lvl - Yg, 0.03, 0.08), 0)
    tint = meds - meds.mean(axis=0, keepdims=True)
    # a patch's cast relative to the frame's own sky colour is a detector's doing; the frame-wide colour may be a
    # faint haze of real light (dust glowing over the whole field): only half of it is neutralised
    glob = np.array([np.median(t[ok]) for t in tint])[:, None, None]
    tint = ((tint - glob) + 0.5 * glob) * wc[None]
    up = lambda a: upsample(np.where(ok, a, np.nan).astype(np.float32), (H, W), c, order=1)  # noqa: E731
    L = up(lvl)
    # which pixels are "sky" is decided on a smoothed copy: deciding pixel by pixel turns the noise into blotches
    wp = 1 - smoothstep(ndi.gaussian_filter(Y, 3.0) - L, 0.03, 0.12)
    corr = np.stack([up(t) for t in tint])
    return np.clip(out - corr * wp[None], 0, None)


def colourise(N: dict, look: dict | None = None) -> dict:
    """The look proper, on normalise()'s output. Each filter is stretched with the same curve and coloured (the soft,
    many-toned look of the official pictures), blended with linear colour ratios × one luminance curve; a soft toe
    instead of a hard black; faint colour neutralised; luminance denoised (non-local means) where faint; gentle local
    contrast and clamped two-scale sharpening; burnt-out cores white."""
    cls = N.get("cls") or frame_class(N)
    look = look or LOOKS[cls]
    norm, nsig, V, n, used, frac_valid, balance = N["norm"], N["nsig"], N["V"], N["n"], N["used"], N["frac_valid"], N["balance"]
    pal = palette([f["um"] for f in used], look)
    V = ndi.binary_erosion(V, iterations=1)
    X = [np.where(V, x, 0).astype(np.float32) for x in norm]
    # deep luminance: filters weighted by inverse variance
    wts = np.array([1 / max(s, 1e-12) ** 2 for s in nsig])
    wts /= wts.sum()
    Lw = sum(w * x for w, x in zip(wts, X))
    sig = noise_sigma(np.where(V, Lw, np.nan))
    if not math.isfinite(sig) or sig <= 0:
        sig = float(np.std(Lw[V])) or 1.0
    t = Lw / sig  # brightness in units of the noise
    snr2 = snr_ref(t, V)
    sl = local_noise(Lw, V, sig)
    depth = smoothstep(-(sl / sig), -3.0, -1.8)  # 1 where the noise is normal, 0 where ≥3× (few exposures)
    # a frame with empty sky gets a dark sky whatever the look (2.5 noise units hide what the detectors leave
    # there); a frame filled with nebula keeps the look's own, lower black point and its faint glow. One value
    # for the whole picture: a black point that changed from place to place would cut shapes out of it.
    empty = float(smoothstep(np.float32(N.get("sky_share") or 0.0), *SKY_SHARE))
    black = look["black"] + max(0.0, SKY_BLACK - look["black"]) * empty

    # light that does not stand clear of the noise pixel by pixel is taken at a coarser scale instead (the same
    # way in every filter, so colours stay): the sky becomes smooth before it is stretched and set dark, and faint
    # halos fade out evenly instead of breaking into speckle. Whatever is sharp and significant is untouched.
    fine_s = nsmooth(Lw, V, 1.0) / sl
    quiet = V & (snr2 < 1.5)
    z1 = None  # how far each pixel stands above the noise at the pixel scale
    if quiet.sum() > 500:
        z1 = fine_s / max(1.4826 * float(np.median(np.abs(fine_s[quiet] - np.median(fine_s[quiet])))), 1e-6)
        faint = np.where(V, ndi.gaussian_filter((1 - smoothstep(z1, 2.5, 5.0)).astype(np.float32), 1.0), 0).astype(np.float32)
        # the coarser scale is made of the faint pixels only: a star's light must not be spread into a ring around it
        den = np.maximum(ndi.gaussian_filter(faint, 3.0), 1e-3)
        coarse = lambda a: ndi.gaussian_filter(a * faint, 3.0) / den  # noqa: E731
        Lw = Lw + faint * (coarse(Lw) - Lw)
        X = [xi + faint * (coarse(xi) - xi) for xi in X]

    def toe(v: np.ndarray, soft: float) -> np.ndarray:  # soft black: no clipping, the sky stays a little above 0
        return 0.5 * (v + np.sqrt(v * v + soft * soft))

    # stretch parameters, from the luminance (noise units)
    x = toe((Lw - black * sl) / sig, 1.0)
    T = max(float(np.percentile(x[V], 99.95)), 30.0)
    med = float(np.median(x[V]))
    f = lambda k: np.arcsinh(med / k) / np.arcsinh(T / k)  # noqa: E731
    k = look["k"]
    if f(k) > look["median"]:  # a nebula or galaxy filling the frame: soften so its bright parts keep contrast
        lo, hi = k, T
        for _ in range(40):
            mid = math.sqrt(lo * hi)
            lo, hi = (mid, hi) if f(mid) > look["median"] else (lo, mid)
        k = hi
    curve = lambda v: np.arcsinh(np.maximum(v, 0) / k) / np.arcsinh(T / k)  # noqa: E731
    lum = curve(x)
    # path 1: every filter through the same curve, then coloured (stars stay white, ratios are compressed)
    S = [curve(toe((xi - black * si) / sig, si / sig)) for xi, si in zip(X, nsig)]
    rgb_pc = np.einsum("nc,nhw->chw", pal, np.stack(S)) if n > 1 else np.repeat(S[0][None], 3, 0) * pal[0][:, None, None]
    # path 2: linear colour ratios × the luminance curve
    lin = np.einsum("nc,nhw->chw", pal, np.stack(X)) if n > 1 else np.repeat(X[0][None], 3, 0) * pal[0][:, None, None]
    Ilin = lin.mean(axis=0)
    chroma = np.where(Ilin[None] > 0, lin / np.maximum(Ilin, 1e-9)[None], 1.0).clip(0, 4)
    out = look["pc"] * rgb_pc + (1 - look["pc"]) * chroma * lum[None]

    # colour where faint is noise: neutral below SNR ~1.5, full colour above ~6; chroma smoothed below SNR 20
    Y = out.mean(axis=0)
    C = out / np.maximum(Y, 1e-6)[None]
    C = 1 + (C - 1) * smoothstep(snr2, 1.5, 6)[None]
    Cs = np.stack([nsmooth(c * Y, V, 4.0) for c in C]) / np.maximum(nsmooth(Y, V, 4.0), 1e-6)[None]
    mc = smoothstep(snr2, 8, 20)[None]
    C = (mc * C + (1 - mc) * Cs).clip(0, 4)
    # luminance noise: non-local means where faint (and where the data is shallow)
    Yv = np.where(V, Y, 0).astype(np.float32)
    sky = V & (snr2 < 2)
    s_est = float(np.std(Yv[sky])) if sky.sum() > 500 else float(np.std(Yv[V])) * 0.1
    Yd = denoise_nl_means(Yv, patch_size=5, patch_distance=6, h=0.8 * max(s_est, 1e-4), fast_mode=True)
    a = np.maximum(1 - smoothstep(snr2, 2, 10), 1 - depth)
    Y = a * Yd + (1 - a) * Yv
    # local contrast: compress the large scale, keep the detail
    if look["local"]:
        base = nsmooth_wide(Y, V, max(4.0, min(Y.shape) / look.get("local_r", 25.0)))
        Ylc = 0.5 + 0.85 * (base - 0.5) + 1.2 * np.clip(Y - base, -0.4 * base, None)
        Y = Y + look["local"] * (Ylc - Y)
    # sharpening at two scales where the signal is strong, without overshoot
    if look["sharp"]:
        d = 0.5 * (Y - ndi.gaussian_filter(Y, 0.8)) + 0.25 * (Y - ndi.gaussian_filter(Y, 2.5))
        # only where each pixel is well above the noise: a halo that is bright on the whole but faint pixel by
        # pixel would have its grain sharpened
        crisp = smoothstep(snr2, 5, 20) * (smoothstep(z1, 3.0, 8.0) if z1 is not None else 1.0)
        Ys = Y + look["sharp"] * d * crisp
        Y = np.clip(Ys, ndi.minimum_filter(Y, 5), ndi.maximum_filter(Y, 5))
    Y = np.clip(Y, 0, None) ** look["gamma"]
    # burnt-out cores go white
    wcore = smoothstep(Y, 0.8, 1.0)[None]
    C = C * (1 - wcore) + wcore
    out = C * Y[None]
    out = neutral_sky(out, V)
    # vibrance: more colour where there is little
    m = out.mean(axis=0, keepdims=True)
    satur = (out.max(axis=0, keepdims=True) - out.min(axis=0, keepdims=True)) / np.maximum(out.max(axis=0, keepdims=True), 1e-6)
    out = m + (out - m) * (1 + (look["sat"] - 1) * (1 - satur))
    out = np.clip(look["floor"] + (1 - look["floor"]) * out, 0, 1)
    out = apply_grade(out, V, look.get("grade", 0) * (1 - (1 - GRADE_SKY) * empty), sky=N.get("sky") if empty > 0 else None, dark=empty)
    out[:, ~V] = 0
    # any hole left (saturated in every filter, no data in any): smooth fill from around it, never black
    core = small_holes(V, max(3000, int(0.006 * V.size)))
    if core.any():
        for c in range(3):
            out[c][core] = inpaint(out[c], V)[core]
        V = V | core

    return {"out": out, "V": V, "depth": depth, "t": t, "norm": norm, "n": n, "lum": Y, "frac_valid": frac_valid, "k": k, "balance": balance, "cls": cls, "sky_share": N.get("sky_share"),
            "tone": {"sig": sig, "T": T, "k": k, "off": black * sl, "gamma": look["gamma"], "wts": wts, "snr": snr2, "bg": N.get("bg"), "gain": N.get("gain")}}


def to_grid(a: np.ndarray, shape: tuple[int, int], Bl: int, Bd: int, order: int = 3) -> np.ndarray:
    """An array of the base grid (blocks of Bl) on the detail grid (blocks of Bd): both start at the same corner."""
    H, W = shape
    yy = (np.arange(H) + 0.5) * Bd / Bl - 0.5
    xx = (np.arange(W) + 0.5) * Bd / Bl - 0.5
    Y, X = np.meshgrid(np.clip(yy, 0, a.shape[0] - 1), np.clip(xx, 0, a.shape[1] - 1), indexing="ij")
    return ndi.map_coordinates(a, [Y, X], order=order, mode="nearest").astype(np.float32)


def fill_nearest(a: np.ndarray) -> np.ndarray:
    bad = ~np.isfinite(a)
    if not bad.any():
        return a
    if bad.all():
        return np.zeros_like(a)
    return a[tuple(ndi.distance_transform_edt(bad, return_distances=False, return_indices=True))]


def refine(R: dict, used: list[dict], Pd: dict, Bl: int, psf: float = 2.0) -> np.ndarray:
    """The picture on the detail grid: the base picture (look, colour, noise handling: all decided at the base
    scale, where the look is calibrated) × the small-scale detail Webb really recorded. The detail is the ratio of
    the stretched fine luminance to its own blur at the base resolution, kept only where it stands clear of the
    noise, and taken mostly from the short-wavelength filters, which are the sharp ones (the telescope's blur
    grows with wavelength). Nothing is invented: where the data has no fine detail the base is simply enlarged."""
    tone = R["tone"]
    Bd = Pd["B"]
    ratio = Bl / Bd
    shape = Pd["layers"][0].shape
    ids = [u["obs_id"] for u in used]
    um = np.array([u["um"] for u in used])
    wts = np.array(tone["wts"], float) * (um.min() / um) ** psf
    acc = np.zeros(shape, np.float32)
    wsum = np.zeros(shape, np.float32)
    layers, fused = Pd["layers"], Pd["used"]
    while layers:  # each fine layer is released as soon as it is added
        L, u = layers.pop(), fused[len(layers)]
        if u["obs_id"] not in ids:
            continue
        i = ids.index(u["obs_id"])
        L -= to_grid(fill_nearest(tone["bg"][i]), shape, Bl, Bd, order=1)
        ok = np.isfinite(L)
        acc += np.where(ok, L, 0) * np.float32(wts[i] * tone["gain"][i])
        wsum += ok * np.float32(wts[i])
        del L, ok
    out = np.stack([np.clip(to_grid(c, shape, Bl, Bd), 0, 1) for c in R["out"]])
    Vd = to_grid(R["V"].astype(np.float32), shape, Bl, Bd, order=1) > 0.5
    full = wsum > 0.999 * wsum.max()
    if not full.any() or wsum.max() <= 0:
        out[:, ~Vd] = 0
        return out
    xd = np.where(full, acc / np.maximum(wsum, 1e-12), 0).astype(np.float32)
    del acc, wsum
    s = 0.5 * ratio
    wl = ndi.gaussian_filter(full.astype(np.float32), s)
    low = ndi.gaussian_filter(xd, s) / np.maximum(wl, 1e-3)
    d = np.where(full, xd - low, 0)
    del xd
    # keep what stands clear of the noise (measured locally: depth varies across a mosaic), with its surroundings
    m = ndi.gaussian_filter(d, 0.8)
    c = max(32, min(shape) // 24)
    sm = upsample(block_reduce(np.abs(m), full, c, 50), shape, c, order=1) * 1.4826
    z = np.abs(m) / np.maximum(sm, 1e-30)
    del m
    keep = ndi.gaussian_filter(ndi.maximum_filter(smoothstep(z, 3.0, 6.0), 5), 1.0)
    del z
    d *= keep
    # a single pixel far below all its neighbours is a bad pixel, not a hole in the sky
    ring = np.ones((3, 3), bool)
    ring[1, 1] = False
    nb = ndi.minimum_filter(d, footprint=ring)
    d = np.where(d < nb - 4 * sm, nb, d)
    del nb, keep, sm
    sig, T, k = tone["sig"], tone["T"], tone["k"]
    off = to_grid(fill_nearest(tone["off"].astype(np.float32)), shape, Bl, Bd, order=1)
    toe = lambda v: 0.5 * (v + np.sqrt(v * v + 1.0))  # noqa: E731
    curve = lambda v: np.arcsinh(np.maximum(v, 0) / k) / np.arcsinh(T / k)  # noqa: E731
    f_low = curve(toe((low - off) / sig))
    f_hi = curve(toe((low + d - off) / sig))
    del low, d, off
    G = np.where(full & (wl > 0.98), (f_hi + 1e-4) / (f_low + 1e-4), 1.0) ** tone["gamma"]
    G = np.clip(G, 0.5, 4.0).astype(np.float32)
    out *= G[None]
    mx = np.maximum(out.max(axis=0, keepdims=True), 1.0)  # brighter than white: towards white, not a clipped hue
    out = 1 - (1 - out / mx) / mx
    out[:, ~Vd] = 0
    return np.clip(out, 0, 1)


def build(job: dict, out_dir: str, maxside: int = SIZES[0], log=print, detail: bool = True) -> dict:
    g = job["g"]
    t0 = time.time()
    P = prepare(job, maxside, log)
    used, nbytes = P["used"], P["nbytes"]
    marks = {"read": round(time.time() - t0, 1)}
    Rr = render(P["layers"], used, P["scale_px"], flat=g in FLAT_SKY)  # the look of its class (LOOKS, calibrated in look.json)
    out, V, depth, t, norm, n, lum = Rr["out"], Rr["V"], Rr["depth"], Rr["t"], Rr["norm"], Rr["n"], Rr["lum"]
    frac_valid, k, balance = Rr["frac_valid"], Rr["k"], Rr["balance"]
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

    shown = np.flipud(V & (depth > 0.5)) if isinstance(depth, np.ndarray) else np.flipud(V)
    bw, bh = out.shape[2], out.shape[1]
    x0, y0, x1, y1 = clean_rect(shown)
    crop_frac = (x1 - x0) * (y1 - y0) / max(1, bw * bh)
    if not reason and crop_frac < 0.15:
        reason = "fragmented (little clean area)"

    # ── the fine detail, for pictures that will be shown and whose data is finer than the base grid ──
    fine = 1.0
    if detail and not reason and P["B"] / bin_detail(*P["n"]) >= 1.5:
        try:
            Pd = prepare(job, maxside, log, detail=True)
            out = refine(Rr, used, Pd, P["B"])
            nbytes += Pd["nbytes"]
            fine = P["B"] / Pd["B"]
            del Pd
        except Exception as e:  # noqa: BLE001 - the base picture still stands
            log(f"  {g}: no fine detail: {type(e).__name__}: {e}")
    marks["detail"] = round(time.time() - t0, 1)
    spin = float(P.get("spin") or 0.0)
    del Rr, P

    # gallery version: turned so the spikes are upright, when that costs little of the picture (as Webb's
    # picture makers weigh rotation against cropping); the sky map keeps the true orientation
    crop_box = (x0 / bw, y0 / bh, x1 / bw, y1 / bh)
    if abs(spin) >= 2 and crop_frac > 0:
        mr = np.asarray(Image.fromarray(shown.astype(np.uint8) * 255).rotate(spin, resample=Image.NEAREST, expand=True)) > 127
        rx0, ry0, rx1, ry1 = clean_rect(mr)
        if (rx1 - rx0) * (ry1 - ry0) >= 0.8 * (x1 - x0) * (y1 - y0):
            crop_box = (rx0 / mr.shape[1], ry0 / mr.shape[0], rx1 / mr.shape[1], ry1 / mr.shape[0])
        else:
            spin = 0.0
    else:
        spin = 0.0
    del shown

    # ── write ──
    img = Image.fromarray((np.flipud(np.moveaxis(out, 0, -1)) * 255 + 0.5).astype(np.uint8), "RGB")
    del out
    top = BIG if max(img.size) > BIG_MIN else SIZES[0]
    if max(img.size) > top:
        sc = top / max(img.size)
        img = img.resize((max(1, round(img.width * sc)), max(1, round(img.height * sc))), Image.LANCZOS)
    tiers = ((BIG,) if top == BIG else ()) + SIZES
    os.makedirs(os.path.join(out_dir, g), exist_ok=True)
    for old in (f"{BIG}.webp", f"c{BIG}.webp"):  # from a build with other settings
        if top != BIG and os.path.exists(os.path.join(out_dir, g, old)):
            os.remove(os.path.join(out_dir, g, old))
    files = {}
    for size in tiers:
        w = min(size, img.width) if img.width >= img.height else max(1, round(img.width * min(size, img.height) / img.height))
        h = max(1, round(img.height * w / img.width))
        im = img if (w, h) == img.size else img.resize((w, h), Image.LANCZOS)
        p = os.path.join(out_dir, g, f"{size}.webp")
        im.save(p + ".tmp", "WEBP", quality=82 if size > 256 else 75, method=4 if size == BIG else 6)
        os.replace(p + ".tmp", p)
        files[size] = os.path.getsize(p)
    # gallery / home versions: the largest clean rectangle (no ragged edges, no holes)
    crop = [round(v, 4) for v in crop_box]  # fractions of the (turned) frame
    frame = img.rotate(spin, resample=Image.BICUBIC, expand=True) if spin else img
    cbox = (round(crop[0] * frame.width), round(crop[1] * frame.height), round(crop[2] * frame.width), round(crop[3] * frame.height))
    cimg = frame.crop(cbox) if cbox[2] > cbox[0] and cbox[3] > cbox[1] else frame
    del frame
    shown_wh = None
    for size in tiers:
        sc = min(1.0, size / max(cimg.width, cimg.height))
        im = cimg if sc == 1 else cimg.resize((max(1, round(cimg.width * sc)), max(1, round(cimg.height * sc))), Image.LANCZOS)
        shown_wh = shown_wh or im.size  # the largest gallery file
        p = os.path.join(out_dir, g, f"c{size}.webp")
        im.save(p + ".tmp", "WEBP", quality=82 if size > 256 else 75, method=4 if size == BIG else 6)
        os.replace(p + ".tmp", p)
        files[f"c{size}"] = os.path.getsize(p)
    return {
        "g": g,
        "status": "rejected" if reason else "ok",
        "reason": reason,
        "v": VERSION,
        "w": img.width,
        "h": img.height,
        "crop": crop,
        "filters": [f["filter"] for f in used],
        "score": {"sources": nsrc, "fill": round(fill, 5), "valid": round(frac_valid, 3), "stretch": round(k, 2), "balance": balance, "mono": round(mono, 3), "crop": round(crop_frac, 3), "fine": round(fine, 2),
                  "spin": spin, "cw": shown_wh[0], "ch": shown_wh[1]},
        "files": files,
        "mb": round(nbytes / 1e6),
        "s": round(time.time() - t0, 1),
        "t": marks,
    }


def run_one(args: tuple[dict, str, bool, bool]) -> dict:
    job, out_dir, fetch_only, detail = args
    try:
        if fetch_only:
            t0 = time.time()
            P = prepare(job)
            return {"g": job["g"], "status": "fetched", "filters": [f["filter"] for f in P["used"]], "mb": round(P["nbytes"] / 1e6), "s": round(time.time() - t0, 1)}
        return build(job, out_dir, detail=detail)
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
    ap.add_argument("--match", default="", help="only jobs whose id contains one of these (comma separated)")
    ap.add_argument("--first", default="", help="file with one job id per line: those are built first")
    ap.add_argument("--no-detail", action="store_true", help="skip the fine-detail pass (no second download)")
    ap.add_argument("--fetch-only", action="store_true", help="only download and align into WOW_LAYER_CACHE")
    a = ap.parse_args()
    jobs = json.load(open(a.jobs))["jobs"]
    if a.only:
        want = set(a.only.split(","))
        jobs = [j for j in jobs if j["g"] in want]
    os.makedirs(a.out, exist_ok=True)
    res_path = os.path.join(a.out, "fetched.jsonl" if a.fetch_only else "results.jsonl")
    done = set()
    if os.path.exists(res_path) and not a.redo:
        for line in open(res_path):
            r = json.loads(line)
            if r["status"] != "error" and (a.fetch_only or r.get("v") == VERSION):
                done.add(r["g"])
    todo = [j for j in jobs if j["g"] not in done]
    if a.match:
        todo = [j for j in todo if any(m in j["g"] for m in a.match.split(","))]
    if a.first:
        first = {line.strip(): k for k, line in enumerate(open(a.first)) if line.strip()}
        todo.sort(key=lambda j: first.get(j["g"], len(first)))
    if a.limit:
        todo = todo[: a.limit]
    print(f"{len(todo)} to build ({len(done)} already done), {sum(j['bytes'] for j in todo) / 1e9:.0f} GB, {a.workers} workers", flush=True)
    t0, k, gb = time.time(), 0, 0.0
    with ProcessPoolExecutor(max_workers=a.workers) as ex, open(res_path, "a") as res:
        futs = {ex.submit(run_one, (j, a.out, a.fetch_only, not a.no_detail)): j for j in todo}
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
