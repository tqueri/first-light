/**
 * The skyline under a sky that goes all around: low hills and a forest of spruces, the same for everyone. Drawn as one
 * shape in the colour of the night. In millimetres; `W` is the whole turn, so the hills meet where the drawing ends.
 */
const n2 = (n: number) => n.toFixed(2);

/** The same numbers every time, or the print would not be what was approved. */
export function dice(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

/** How high the ground stands at `x`, over the horizon. */
function hill(x: number, W: number) {
  const a = (x / W) * 2 * Math.PI;
  return 1.35 + 0.75 * Math.sin(a * 2 + 0.6) + 0.42 * Math.sin(a * 5 + 1) + 0.2 * Math.sin(a * 11 + 2.3);
}

/** One spruce, `h` high with its foot at (x, y): a thin top, then tiers of uneven branches that hang a little. */
function spruce(x: number, y: number, h: number, roll: () => number) {
  const tiers = Math.round(6 + h * 1.5), half = h * (0.15 + 0.06 * roll()), lean = (roll() - 0.5) * 0.05 * h;
  const side = (k: 1 | -1) => {
    const out: string[] = [];
    for (let i = 1; i <= tiers; i++) {
      const q = i / tiers, wide = half * q ** 0.85 * (0.62 + 0.55 * roll()), at = y - h * (1 - 0.1 - 0.86 * q);
      // the tip of the branch, lower than where it leaves the tree
      out.push(`${n2(x + lean * (1 - q) + k * wide)} ${n2(at + h * 0.022)}`, `${n2(x + lean * (1 - q) + k * wide * (0.3 + 0.18 * roll()))} ${n2(at - h * 0.012)}`);
    }
    return out;
  };
  const right = side(1), left = side(-1).reverse();
  return `M${n2(x + lean)} ${n2(y - h)}L${right.join("L")}L${n2(x + h * 0.02)} ${n2(y)}L${n2(x - h * 0.02)} ${n2(y)}L${left.join("L")}Z`;
}

/** Everything under the sky, for a drawing `W` wide and `H` high with its horizon at `ground`. */
export function landscape(W: number, H: number, ground: number) {
  const roll = dice(20190720), y = (x: number) => ground - hill(x, W);
  let hills = `M0 ${n2(H)}`;
  for (let i = 0; i <= 320; i++) hills += `L${n2((W * i) / 320)} ${n2(y((W * i) / 320))}`;
  hills += `L${n2(W)} ${n2(H)}Z`;
  let trees = "";
  // a far forest that roughens the whole skyline, then nearer trees in groups with clearings between them
  for (let x = 0.5; x < W - 0.5; x += 0.45 + 0.5 * roll()) trees += spruce(x, y(x) + 0.35, 0.9 + 0.9 * roll(), roll);
  for (let x = 1.2; x < W - 1.2; ) {
    const thick = Math.sin((x / W) * 2 * Math.PI * 4 + 0.9) + 0.6 * Math.sin((x / W) * 2 * Math.PI * 9 + 2);
    if (thick > -0.35) trees += spruce(x, y(x) + 0.4, 2 + 2.6 * roll() + 1.1 * Math.max(0, thick), roll);
    x += thick > -0.35 ? 0.9 + 2.1 * roll() : 2.4;
  }
  return hills + trees;
}

/**
 * The same forest for something whose drawing has two ends, `big` times larger: hills and trees get smaller towards
 * both, over `ends` mm, and there is nothing under them. What stands over the ground is one shape, to be filled.
 */
export function woods(W: number, ground: number, big: number, ends: number) {
  const roll = dice(20190720), rest = (x: number) => Math.min(1, Math.max(0, Math.min(x, W - x) - 2) / ends), size = (x: number) => big * rest(x) ** 0.8;
  const y = (x: number) => ground - hill(x, W) * size(x);
  let shape = `M2 ${n2(ground)}`;
  for (let i = 0; i <= 320; i++) shape += `L${n2(2 + ((W - 4) * i) / 320)} ${n2(y(2 + ((W - 4) * i) / 320))}`;
  shape += `L${n2(W - 2)} ${n2(ground)}Z`;
  for (let x = 3; x < W - 3; x += big * (0.45 + 0.5 * roll())) shape += spruce(x, y(x) + 0.35 * size(x), size(x) * (0.9 + 0.9 * roll()), roll);
  for (let x = 4; x < W - 4; ) {
    const thick = Math.sin((x / W) * 2 * Math.PI * 4 + 0.9) + 0.6 * Math.sin((x / W) * 2 * Math.PI * 9 + 2);
    if (thick > -0.35) shape += spruce(x, y(x) + 0.4 * size(x), size(x) * (2 + 2.6 * roll() + 1.1 * Math.max(0, thick)), roll);
    x += big * (thick > -0.35 ? 0.9 + 2.1 * roll() : 2.4);
  }
  return shape;
}
