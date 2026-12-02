/**
 * Masks for MAST preview JPEGs, shared by the Lab build script and the frame renderer.
 * MAST paints pixels with no data white; saturated star cores are white too, so "no data" is only the
 * white area connected to the image border (detector gaps, the MIRI coronagraph corner, mosaic edges).
 */

/** Grey level at or above which a preview pixel may be "no data". */
export const INVALID = 250;

/**
 * Blocks of k×k pixels that are mostly white AND connected to the border (flood fill).
 * Returns a W×H grid (1 = outside the data).
 */
export function outsideMask(u8: Uint8Array, w: number, h: number, k = 4, invalid = INVALID) {
  const W = Math.floor(w / k), H = Math.floor(h / k);
  const white = new Uint8Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let n = 0;
      for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) if (u8[(y * k + j) * w + x * k + i] >= invalid) n++;
      white[y * W + x] = n >= (k * k) / 2 ? 1 : 0;
    }
  const out = new Uint8Array(W * H);
  const stack: number[] = [];
  const push = (i: number) => { if (white[i] && !out[i]) { out[i] = 1; stack.push(i); } };
  for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); }
  for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
  while (stack.length) {
    const i = stack.pop()!, x = i % W, y = (i / W) | 0;
    if (x > 0) push(i - 1);
    if (x < W - 1) push(i + 1);
    if (y > 0) push(i - W);
    if (y < H - 1) push(i + W);
  }
  return { out, W, H, k };
}

/** Largest axis-aligned rectangle of zeros in a binary grid (histogram method). */
export function maxRect(bad: Uint8Array, W: number, H: number) {
  const hgt = new Int32Array(W);
  let best = { area: 0, x: 0, y: 0, w: W, h: H };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) hgt[x] = bad[y * W + x] ? 0 : hgt[x] + 1;
    const st: number[] = [];
    for (let x = 0; x <= W; x++) {
      const cur = x === W ? 0 : hgt[x];
      while (st.length && hgt[st[st.length - 1]] >= cur) {
        const top = st.pop()!;
        const left = st.length ? st[st.length - 1] + 1 : 0;
        const area = hgt[top] * (x - left);
        if (area > best.area) best = { area, x: left, y: y - hgt[top] + 1, w: x - left, h: hgt[top] };
      }
      st.push(x);
    }
  }
  return best;
}
