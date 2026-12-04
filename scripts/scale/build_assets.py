"""
Builds the assets of the /scale backdrop (public/scale/) from public sources. Nothing here is drawn by hand: every
texture is a published picture or map, every point a catalogue entry. Sources, in .cache/scale/src/:

  earth_day.jpg        NASA Blue Marble Next Generation, December (topography + bathymetry)   public domain
                       https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-topography-bathymetry/december/world.topo.bathy.200412.3x5400x2700.jpg
  earth_night.jpg      NASA Black Marble 2016 (Suomi NPP VIIRS night lights)                    public domain
                       https://assets.science.nasa.gov/content/dam/science/esd/eo/images/imagerecords/144000/144898/BlackMarble_2016_3km.jpg
  moon.tif             NASA SVS CGI Moon Kit, LRO camera colour map                             public domain
                       https://svs.gsfc.nasa.gov/vis/a000000/a004700/a004720/lroc_color_poles_2k.tif
  sun_171.jpg          NASA SDO/AIA 171 Å, 25 Dec 2021 12:15:10 UT (five minutes before Webb's launch)
                       https://sdo.gsfc.nasa.gov/assets/img/browse/2021/12/25/20211225_121510_2048_0171.jpg
  milkyway_sky_4k.exr  NASA SVS Deep Star Maps 2020, Milky Way layer (from Gaia DR2)            public domain
                       https://svs.gsfc.nasa.gov/vis/a000000/a004800/a004851/milkyway_2020_4k.exr
  hyg_v41.csv          HYG database v4.1 (Hipparcos + Yale + Gliese), D. Nash                   CC BY-SA 4.0
                       https://raw.githubusercontent.com/astronexus/HYG-Database/main/hyg/CURRENT/hygdata_v41.csv
  milkyway_pia10748.jpg  NASA/JPL-Caltech/R. Hurt (SSC): artist's concept of the Milky Way (an illustration)
                       https://images-assets.nasa.gov/image/PIA10748/PIA10748~orig.jpg
  2mrs.tsv             2MASS Redshift Survey (Huchra et al. 2012), VizieR J/ApJS/199/26/table3
  dr16q.tsv            SDSS DR16 quasar catalogue (Lyke et al. 2020), VizieR VII/289
  cmb_planck_car.fits  Planck 2018 CMB temperature map (ESA/Planck Collaboration), via CDS hips2fits, CDS/P/PLANCK/R3/CMB
  gal/*.jpg            16 nearby galaxies, cut-outs from the Legacy Surveys viewer (see icons())

  .venv/Scripts/python -I scripts/scale/build_assets.py [--only earth,moon,sun,sky,stars,milkyway,galaxies,quasars,cmb]
"""
from __future__ import annotations

import argparse
import csv
import json
import math
import os
import struct
import zlib

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC = os.path.join(ROOT, ".cache", "scale", "src")
OUT = os.path.join(ROOT, "public", "scale")
Image.MAX_IMAGE_PIXELS = None

# Planck 2018, the same numbers as src/lib/cosmology.ts
H0, OM, C = 67.66, 0.3111, 299_792.458
OR = 2.4728e-5 / (H0 / 100) ** 2 * (1 + 0.2271 * 3.046)
OL = 1 - OM - OR
MPC_KM, GYR_S, LY_PER_MPC = 3.085_677_581e19, 3.155_76e16, 3.261_563_777e6
HUBBLE_GYR = MPC_KM / H0 / GYR_S

# equatorial (ICRS) from galactic: rows are the galactic axes in equatorial coordinates
GAL = np.array([
    [-0.0548755604162154, -0.8734370902348850, -0.4838350155487132],
    [+0.4941094278755837, -0.4448296299600112, +0.7469822444972189],
    [-0.8676661490190047, -0.1980763734312015, +0.4559837761750669],
])


def lookback_gyr(z: np.ndarray) -> np.ndarray:
    """Light-travel time to redshift z, by integration on a fine grid (the distance the page's counter shows)."""
    grid = np.concatenate([[0], np.logspace(-5, np.log10(1200), 6000)])
    E = np.sqrt(OR * (1 + grid) ** 4 + OM * (1 + grid) ** 3 + OL)
    f = 1 / ((1 + grid) * E)
    cum = np.concatenate([[0], np.cumsum(0.5 * (f[1:] + f[:-1]) * np.diff(grid))])
    return np.interp(z, grid, cum) * HUBBLE_GYR


def save(img: np.ndarray | Image.Image, name: str, size: tuple[int, int] | None = None, q: int = 84) -> None:
    im = img if isinstance(img, Image.Image) else Image.fromarray(img)
    if size and im.size != size:
        im = im.resize(size, Image.LANCZOS)
    path = os.path.join(OUT, name)
    im.save(path, "WEBP", quality=q, method=6)
    print(f"  {name}: {im.size[0]}x{im.size[1]}, {os.path.getsize(path) / 1e3:.0f} kB", flush=True)


def earth() -> None:
    day = Image.open(os.path.join(SRC, "earth_day.jpg")).convert("RGB")
    save(day, "earth-day-4k.webp", (4096, 2048), 86)
    save(day, "earth-day-2k.webp", (2048, 1024), 84)
    night = Image.open(os.path.join(SRC, "earth_night.jpg")).convert("RGB")
    save(night, "earth-night-4k.webp", (4096, 2048), 82)
    save(night, "earth-night-2k.webp", (2048, 1024), 82)


def moon() -> None:
    save(Image.open(os.path.join(SRC, "moon.tif")).convert("RGB"), "moon-2k.webp", (2048, 1024), 86)


def sun() -> None:
    """The SDO frame as a disc on black: the corona fades out before the frame's edge (and its time stamp)."""
    a = np.asarray(Image.open(os.path.join(SRC, "sun_171.jpg")).convert("RGB"), np.float32) / 255
    n = a.shape[0]
    yy, xx = np.mgrid[:n, :n]
    r = np.hypot(xx - (n - 1) / 2, yy - (n - 1) / 2) / (n / 2)
    lum = a.max(axis=2)
    # the limb: where the radial brightness falls fastest
    prof = np.array([lum[(r >= t) & (r < t + 0.004)].mean() for t in np.arange(0.6, 0.95, 0.004)])
    limb = 0.6 + 0.004 * (int(np.argmin(np.diff(ndi.gaussian_filter1d(prof, 2)))) + 1)
    fade = np.clip((0.925 - r) / 0.10, 0, 1) ** 1.5  # gone before the time stamp printed at the bottom of the frame
    out = (a * fade[..., None] * 255 + 0.5).astype(np.uint8)
    save(out, "sun-171.webp", (1024, 1024), 88)
    print(f"  sun: limb at {limb:.3f} of the half-width", flush=True)


def read_exr(path: str) -> np.ndarray:
    """A scan-line OpenEXR with ZIP compression and half-float channels, as (H, W, C) with channels in file order."""
    b = open(path, "rb").read()
    assert struct.unpack("<I", b[:4])[0] == 20000630
    p, attrs = 8, {}
    while b[p] != 0:
        e = b.index(b"\0", p)
        name = b[p:e].decode()
        p = e + 1
        e = b.index(b"\0", p)
        p = e + 1
        (size,) = struct.unpack("<i", b[p:p + 4])
        attrs[name] = b[p + 4:p + 4 + size]
        p += 4 + size
    p += 1
    comp = attrs["compression"][0]
    assert comp in (2, 3), f"compression {comp} not handled"
    x0, y0, x1, y1 = struct.unpack("<4i", attrs["dataWindow"])
    W, H = x1 - x0 + 1, y1 - y0 + 1
    chans, q = [], 0
    ch = attrs["channels"]
    while ch[q] != 0:
        e = ch.index(b"\0", q)
        chans.append(ch[q:e].decode())
        assert struct.unpack("<i", ch[e + 1:e + 5])[0] == 1, "half floats only"
        q = e + 1 + 16
    per = 16 if comp == 3 else 1
    nchunk = (H + per - 1) // per
    offs = struct.unpack(f"<{nchunk}Q", b[p:p + 8 * nchunk])
    out = np.zeros((H, W, len(chans)), np.float32)
    for o in offs:
        y, size = struct.unpack("<ii", b[o:o + 8])
        lines = min(per, y1 - y + 1)
        raw_len = lines * W * len(chans) * 2
        data = b[o + 8:o + 8 + size]
        if size < raw_len:
            d = np.frombuffer(zlib.decompress(data), np.uint8).astype(np.int64)
            d[1:] -= 128
            d = (np.cumsum(d) & 255).astype(np.uint8)
            half = (raw_len + 1) // 2
            t = np.empty(raw_len, np.uint8)
            t[0::2] = d[:half]
            t[1::2] = d[half:]
            data = t.tobytes()
        block = np.frombuffer(data, "<f2").reshape(lines, len(chans), W)
        out[y - y0:y - y0 + lines] = np.moveaxis(block, 1, 2)
    print(f"  exr {W}x{H}, channels {chans}", flush=True)
    return out[..., [chans.index(c) for c in "RGB"]]


def sky() -> None:
    """The Milky Way as seen from here, on a plate carrée with RA 0 at the left edge and RA growing to the right."""
    a = read_exr(os.path.join(SRC, "milkyway_sky_4k.exr"))
    H, W = a.shape[:2]
    lum = a.mean(axis=2)
    # The source is centred on RA 0 with RA growing to the left. Check it on the Large Magellanic Cloud, which a
    # mirrored map would put somewhere dark.
    def at(ra: float, dec: float) -> float:
        x = int(((0.5 - ra / 360) % 1) * W)
        y = int((90 - dec) / 180 * H)
        return float(lum[max(0, y - 12):y + 12, max(0, x - 12):x + 12].mean())
    lmc, mirror, pole = at(80.9, -69.76), at(360 - 80.9, -69.76), at(192.86, 27.13)
    centre = at(266.4, -28.94)
    print(f"  sky check: LMC {lmc:.4f}, its mirror position {mirror:.4f}, galactic centre {centre:.4f}, galactic pole {pole:.4f}", flush=True)
    assert lmc > 2 * mirror and centre > 5 * pole, "the sky map is not oriented as expected"
    a = np.roll(a[:, ::-1], W // 2 + 1, axis=1)  # column j now holds RA = j / W * 360
    # The map is photon-noisy where the sky is dark, and noise reads as false stars. Keep the glow only: smooth it
    # over a few pixels and take the dark-sky level away, so empty sky is black and the stars come from the catalogue.
    a = np.stack([ndi.gaussian_filter(a[..., c], 2.2, mode="wrap") for c in range(3)], axis=-1)
    floor = np.percentile(a.mean(axis=2), 55)
    a = np.clip(a - floor * 1.7, 0, None)
    k = np.percentile(a, 99.7)
    out = np.arcsinh(a / k * 5) / np.arcsinh(5)
    out = np.clip(out, 0, 1) ** 1.25
    img = (out * 255 + 0.5).astype(np.uint8)
    save(img, "sky-4k.webp", (4096, 2048), 76)
    save(img, "sky-2k.webp", (2048, 1024), 78)


def bv_rgb(bv: np.ndarray) -> np.ndarray:
    """Star colour from B−V, through the colour temperature (Ballesteros 2012) and a black-body fit."""
    bv = np.clip(bv, -0.4, 2.0)
    T = 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62))
    t = T / 100
    r = np.where(t <= 66, 255, 329.698727446 * np.maximum(t - 60, 1e-6) ** -0.1332047592)
    g = np.where(t <= 66, 99.4708025861 * np.log(t) - 161.1195681661, 288.1221695283 * np.maximum(t - 60, 1e-6) ** -0.0755148492)
    bl = np.where(t >= 66, 255, np.where(t <= 19, 0, 138.5177312231 * np.log(np.maximum(t - 10, 1e-6)) - 305.0447927307))
    rgb = np.clip(np.stack([r, g, bl], axis=-1) / 255, 0, 1)
    return 0.35 + 0.65 * rgb  # keep them near white: these are points of light, not paint


def stars() -> None:
    rows = []
    named = {}
    want = {"Sirius", "Proxima Centauri", "Rigil Kentaurus", "Barnard's Star", "Vega", "Arcturus", "Betelgeuse", "Rigel",
            "Polaris", "Canopus", "Altair", "Procyon", "Aldebaran", "Antares", "Deneb", "Capella"}
    with open(os.path.join(SRC, "hyg_v41.csv"), newline="", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            try:
                dist, mag, absmag = float(r["dist"]), float(r["mag"]), float(r["absmag"])
                x, y, z = float(r["x"]), float(r["y"]), float(r["z"])
            except ValueError:
                continue
            if r["proper"] == "Sol" or dist <= 0 or dist > 2000:
                continue
            if not (mag <= 7.3 or dist <= 22):
                continue
            ci = float(r["ci"]) if r["ci"] else 0.65
            rows.append((x, y, z, absmag, ci))
            if r["proper"] in want:
                named[r["proper"]] = [round(x, 4), round(y, 4), round(z, 4)]
    a = np.array(rows, np.float32)
    a = a[np.argsort(a[:, 3])]  # the most luminous first, so a phone can draw a prefix
    sun_row = np.array([[0, 0, 0, 4.83, 0.656]], np.float32)
    a = np.concatenate([sun_row, a])
    rgb = (bv_rgb(a[:, 4]) * 255 + 0.5).astype(np.uint8)
    n = len(a)
    with open(os.path.join(OUT, "stars.bin"), "wb") as f:
        f.write(struct.pack("<I", n))
        f.write(a[:, :4].astype("<f4").tobytes())  # x, y, z in parsecs (equatorial), absolute magnitude
        f.write(rgb.tobytes())
    # TRAPPIST-1 is too faint for the catalogue: Gaia DR3 position and parallax (80.21 mas)
    ra, dec, d = math.radians(346.6264), math.radians(-5.0435), 12.467
    named["TRAPPIST-1"] = [round(d * math.cos(dec) * math.cos(ra), 4), round(d * math.cos(dec) * math.sin(ra), 4), round(d * math.sin(dec), 4)]
    json.dump(named, open(os.path.join(OUT, "stars-named.json"), "w"))
    print(f"  stars.bin: {n} stars, {os.path.getsize(os.path.join(OUT, 'stars.bin')) / 1e3:.0f} kB; named {sorted(named)}", flush=True)


def milkyway() -> None:
    a = np.asarray(Image.open(os.path.join(SRC, "milkyway_pia10748.jpg")).convert("RGB"), np.float32) / 255
    n = a.shape[0]
    yy, xx = np.mgrid[:n, :n]
    r = np.hypot(xx - n / 2, yy - n / 2) / (n / 2)
    a = np.clip(a - 0.012, 0, 1) * np.clip((1.0 - r) / 0.08, 0, 1)[..., None]  # black stays black; no square edge
    img = (a * 255 + 0.5).astype(np.uint8)
    save(img, "milkyway-4k.webp", (4096, 4096), 82)
    save(img, "milkyway-2k.webp", (2048, 2048), 80)


def read_tsv(name: str, ncol: int) -> np.ndarray:
    out = []
    with open(os.path.join(SRC, name), encoding="utf-8", errors="replace") as f:
        for line in f:
            if not line or line[0] in "#-\n\r" or line[0].isalpha():
                continue
            p = line.rstrip("\n").split("\t")
            if len(p) < ncol:
                continue
            try:
                out.append([float(v) for v in p[:ncol]])
            except ValueError:
                continue
    return np.array(out, np.float64)


def galaxies() -> None:
    """2MRS: galactic l, b and cz → equatorial positions at their light-travel distance, in units of MAX Mly."""
    t = read_tsv("2mrs.tsv", 4)
    l, b, cz, k = np.radians(t[:, 0]), np.radians(t[:, 1]), t[:, 2], t[:, 3]
    ok = (cz > 400) & (cz < 32000) & np.isfinite(k)
    l, b, cz, k = l[ok], b[ok], cz[ok], k[ok]
    d_mly = lookback_gyr(cz / C) * 1000
    g = np.stack([np.cos(b) * np.cos(l), np.cos(b) * np.sin(l), np.sin(b)], axis=1)
    eq = g @ GAL  # rows of GAL are the galactic axes: v_eq = sum g_i * axis_i
    MAX = 1500.0
    xyz = eq * (d_mly / MAX)[:, None]
    absk = k - 5 * np.log10(d_mly * 1e6 / LY_PER_MPC * 1e6 / 10)
    lum = np.clip((-21.0 - absk) / 5.0 + 0.5, 0, 1)  # 0.5 at M_K = −21, brighter is larger
    q = np.concatenate([np.round(xyz * 32767), np.round(lum * 32767)[:, None]], axis=1).astype("<i2")
    with open(os.path.join(OUT, "galaxies.bin"), "wb") as f:
        f.write(struct.pack("<If", len(q), MAX))
        f.write(q.tobytes())
    print(f"  galaxies.bin: {len(q)} galaxies to {d_mly.max():.0f} Mly, {os.path.getsize(os.path.join(OUT, 'galaxies.bin')) / 1e3:.0f} kB", flush=True)


def quasars() -> None:
    """SDSS DR16Q: a random 1 in 8, at their light-travel distance in units of MAX Gly."""
    t = read_tsv("dr16q.tsv", 3)
    ra, dec, z = np.radians(t[:, 0]), np.radians(t[:, 1]), t[:, 2]
    ok = (z > 0.08) & (z < 7.2)
    ra, dec, z = ra[ok], dec[ok], z[ok]
    pick = np.random.default_rng(16).random(len(z)) < 0.125
    ra, dec, z = ra[pick], dec[pick], z[pick]
    d = lookback_gyr(z)
    MAX = 14.0
    xyz = np.stack([np.cos(dec) * np.cos(ra), np.cos(dec) * np.sin(ra), np.sin(dec)], axis=1) * (d / MAX)[:, None]
    q = np.round(xyz * 32767).astype("<i2")
    with open(os.path.join(OUT, "quasars.bin"), "wb") as f:
        f.write(struct.pack("<If", len(q), MAX))
        f.write(q.tobytes())
    print(f"  quasars.bin: {len(q)} of {len(t)} quasars, z to {z.max():.2f}, {os.path.getsize(os.path.join(OUT, 'quasars.bin')) / 1e3:.0f} kB", flush=True)


def cmb() -> None:
    """The Planck map on an equatorial plate carrée (RA 0 at the left edge), in the site's own colours."""
    from astropy.io import fits
    from astropy.wcs import WCS

    with fits.open(os.path.join(SRC, "cmb_planck_car.fits")) as hd:
        data = np.asarray(hd[0].data, np.float32)
        w = WCS(hd[0].header)
    data = np.nan_to_num(data)
    W, H = 2048, 1024
    ra = (np.arange(W) + 0.5) / W * 2 * np.pi
    dec = (0.5 - (np.arange(H) + 0.5) / H) * np.pi
    RA, DEC = np.meshgrid(ra, dec)
    eq = np.stack([np.cos(DEC) * np.cos(RA), np.cos(DEC) * np.sin(RA), np.sin(DEC)], axis=-1)
    g = eq @ GAL.T
    l = np.degrees(np.arctan2(g[..., 1], g[..., 0])) % 360
    b = np.degrees(np.arcsin(np.clip(g[..., 2], -1, 1)))
    px, py = w.all_world2pix(l.ravel(), b.ravel(), 0)
    # the plate carrée wraps in longitude: fold x back into the image
    px = np.mod(px, data.shape[1])
    v = ndi.map_coordinates(data, [py, px], order=1, mode="grid-wrap").reshape(H, W)
    # Planck's team filled the strip hidden by the Milky Way with a smooth estimate. At full sharpness that strip
    # stands out as a featureless band, so the whole map is shown at about 1 degree, the scale of the famous spots.
    gb = np.degrees(np.arcsin(np.clip(g[..., 2], -1, 1)))
    hp = v - ndi.gaussian_filter(v, 2, mode="wrap")
    rough = np.sqrt(ndi.uniform_filter(hp * hp, 9, mode="wrap"))
    smooth = rough < 0.45 * np.median(rough)
    print(f"  cmb: {smooth.mean() * 100:.1f} % of the sky is filled in; {np.mean(np.abs(gb[smooth & (np.abs(DEC) < 1.2)]) < 6) * 100:.0f} % of that within 6 deg of the galactic plane", flush=True)
    sig = 0.5 / (360 / W)  # 0.5 degree sigma
    v = np.stack([ndi.gaussian_filter1d(row, max(sig / max(math.cos(d), 0.05), 0.01), mode="wrap") for row, d in zip(v, dec)])
    v = ndi.gaussian_filter1d(v, sig, axis=0, mode="nearest")
    s = float(np.percentile(np.abs(v), 99.5))
    print(f"  cmb: values to ±{s * 1e6:.0f} µK", flush=True)
    t = np.clip(v / s, -1, 1)
    stops = np.array([-1.0, -0.55, -0.12, 0.12, 0.55, 1.0])
    cols = np.array([[0.36, 0.72, 1.0], [0.10, 0.30, 0.62], [0.035, 0.06, 0.13], [0.13, 0.085, 0.04], [0.74, 0.50, 0.18], [1.0, 0.86, 0.56]])
    rgb = np.stack([np.interp(t, stops, cols[:, c]) for c in range(3)], axis=-1)
    save((rgb * 255 + 0.5).astype(np.uint8), "cmb-2k.webp", (2048, 1024), 86)


GALAXY_ICONS = ["m100", "m101", "m106", "m109", "m51", "m61", "m63", "m74", "m77", "m87", "m94", "m95", "n2903", "n3628", "n4565", "n4631"]


def icons() -> None:
    """
    Sixteen real galaxies (spirals, barred spirals, edge-on discs, an elliptical) as a 4 x 4 sheet on black. The
    scene draws each catalogue galaxy with one of them, far larger than to scale, so a galaxy looks like a galaxy.
    Cut-outs from the Legacy Surveys viewer (DESI Legacy Imaging Surveys DR9 and SDSS), in .cache/scale/src/gal/:
      https://www.legacysurvey.org/viewer/jpeg-cutout?ra=..&dec=..&layer=ls-dr9|sdss&pixscale=..&size=256
    """
    cell = 128
    sheet = np.zeros((4 * cell, 4 * cell, 3), np.float32)
    yy, xx = np.mgrid[:256, :256]
    r = np.hypot(xx - 127.5, yy - 127.5) / 128
    for i, name in enumerate(GALAXY_ICONS):
        a = np.asarray(Image.open(os.path.join(SRC, "gal", f"{name}.jpg")).convert("RGB"), np.float32) / 255
        sky = np.median(a[(r > 0.9) & (r < 1.0)], axis=0)
        a = np.clip(a - sky - 0.02, 0, None)
        a = np.clip(a / max(float(np.percentile(a, 99.8)), 1e-3), 0, 1) ** 0.9
        a *= np.clip((0.86 - r) / 0.3, 0, 1)[..., None] ** 1.3  # nothing reaches the edge of its cell
        im = Image.fromarray((a * 255 + 0.5).astype(np.uint8)).resize((cell, cell), Image.LANCZOS)
        sheet[(i // 4) * cell:(i // 4 + 1) * cell, (i % 4) * cell:(i % 4 + 1) * cell] = np.asarray(im, np.float32)
    save(sheet.astype(np.uint8), "galaxy-icons.webp", None, 90)


STEPS = {"icons": icons, "earth": earth, "moon": moon, "sun": sun, "sky": sky, "stars": stars, "milkyway": milkyway,
         "galaxies": galaxies, "quasars": quasars, "cmb": cmb}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", default="")
    a = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)
    for name in (a.only.split(",") if a.only else STEPS):
        print(name, flush=True)
        STEPS[name]()


if __name__ == "__main__":
    main()
