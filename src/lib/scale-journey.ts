/**
 * Where the reader is on the /scale journey, from the scroll position alone. One source for the distance counter,
 * the 3D backdrop and the stops' own appearing and disappearing, so they cannot disagree.
 *
 * The page is a path with pins. At a pin the view rests and the stop's text and picture are shown; scroll on and
 * they fade away, the view travels to the next pin, and only the scene is on screen.
 *
 * `pos` runs from −1 (top of the page) through 0 … n−1 (resting at stop i) to n (the epilogue).
 */
export type Journey = {
  /** continuous station index: −1 hero, i = stop i, n = epilogue */
  pos: number;
  /** log10 of the distance in km, interpolated between the two nearest stops */
  logkm: number;
  /** the journey's sections are on screen (used to show the counter) */
  inView: boolean;
  /** horizontal place of the picture column at this point, −1 … 1 across the viewport (0 on a phone) */
  focusX: number;
  /** 1 while the journey or its epilogue is on screen, falling to 0 as the page's footer takes over */
  fade: number;
  /** how far the scene should step back behind a stop's text and picture right now, 0 … 1 */
  cover: number;
};

const ease = (t: number) => t * t * (3 - 2 * t);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const ramp = (a: number, b: number, x: number) => ease(clamp01((x - a) / (b - a)));

/** Share of a pinned stop's scroll length spent resting on it; the rest is travel to the next one. */
const HOLD = 0.36;

export function createJourney() {
  let pins: HTMLElement[] = [];
  let root: HTMLElement | null = null;
  let pinned = false;
  /** scroll positions between which the view rests on each stop */
  let from: number[] = [];
  let to: number[] = [];
  /** scroll length of each stop */
  let span: number[] = [];
  let logs: number[] = [];
  let fx: number[] = [];
  /** stops that bring their own picture: the scene steps back behind them */
  let pictured: boolean[] = [];
  let top = 0;
  let bottom = 0;
  let endY = 0;
  let endBottom = 0;

  const measure = () => {
    const journey = document.querySelector<HTMLElement>("[data-journey]");
    const epilogue = document.querySelector<HTMLElement>("[data-epilogue]");
    const stops = Array.from(document.querySelectorAll<HTMLElement>("[data-stop]"));
    if (!journey || !stops.length) return;
    root = journey;
    // pins need a screen tall and wide enough to hold a whole stop; the styles key on this attribute
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    pinned = vw >= 768 && vh >= 620;
    journey.dataset.pins = pinned ? "on" : "off";
    const sy = window.scrollY;
    pins = stops.map((el) => el.querySelector<HTMLElement>("[data-pin]") ?? el);
    // a pinned stop must fit the screen whole: on a short one its contents are scaled down to fit
    pins.forEach((pin) => {
      const inner = pin.firstElementChild as HTMLElement | null;
      if (!inner) return;
      inner.style.transform = "";
      if (!pinned) return;
      const cs = getComputedStyle(pin);
      const room = pin.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      const k = Math.min(1, room / Math.max(1, inner.offsetHeight));
      if (k < 0.995) inner.style.transform = `scale(${k.toFixed(3)})`;
    });
    from = [];
    to = [];
    span = [];
    stops.forEach((el, i) => {
      const r = el.getBoundingClientRect();
      if (pinned) {
        const L = Math.max(1, r.height - vh);
        from.push(r.top + sy);
        to.push(r.top + sy + HOLD * L);
        span.push(L);
      } else {
        const c = pins[i].getBoundingClientRect();
        const centre = c.top + sy + c.height / 2 - vh / 2;
        from.push(centre - vh * 0.12);
        to.push(centre + vh * 0.12);
        span.push(vh);
      }
    });
    logs = stops.map((el) => Number(el.dataset.logkm));
    pictured = stops.map((el) => el.querySelector<HTMLElement>("[data-visual]")?.dataset.visual === "image");
    fx = stops.map((el) => {
      const v = el.querySelector<HTMLElement>("[data-visual]");
      if (!v || !pinned) return 0;
      const r = v.getBoundingClientRect();
      const x = ((r.left + r.width / 2) / vw) * 2 - 1;
      // a stop with its own picture leaves the scene in the middle: it is seen whole on the way in and out
      return v.dataset.visual === "scene" ? x : 0;
    });
    const jr = journey.getBoundingClientRect();
    top = jr.top + sy;
    bottom = jr.bottom + sy;
    if (epilogue) {
      const r = epilogue.getBoundingClientRect();
      endY = r.top + sy + r.height * 0.5 - vh * 0.5;
      endBottom = r.bottom + sy;
    }
  };

  /** How far a pinned stop has risen into place, and how far it has lifted away again, at scroll position y. */
  const presence = (i: number, y: number, vh: number) => ({
    arrive: ramp(from[i] - vh * 0.16, from[i], y),
    leave: ramp(to[i] - span[i] * 0.03, to[i] + span[i] * 0.07, y),
  });

  const read = (): Journey | null => {
    const n = from.length;
    if (!n) return null;
    const vh = window.innerHeight;
    const y = window.scrollY;
    const heroX = window.innerWidth >= 768 ? 0.42 : 0.15;
    let pos: number;
    let focusX: number;
    if (y <= from[0]) {
      const e = ease(from[0] > 0 ? clamp01(y / from[0]) : 1);
      pos = -1 + e;
      focusX = heroX + (fx[0] - heroX) * e;
    } else if (y >= to[n - 1]) {
      const e = ease(endY > to[n - 1] ? clamp01((y - to[n - 1]) / (endY - to[n - 1])) : 0);
      pos = n - 1 + e;
      focusX = fx[n - 1] * (1 - e);
    } else {
      let i = 0;
      while (i < n - 2 && y >= from[i + 1]) i++;
      const e = y <= to[i] ? 0 : ease(clamp01((y - to[i]) / (from[i + 1] - to[i])));
      pos = i + e;
      focusX = fx[i] + (fx[i + 1] - fx[i]) * e;
    }
    const k = Math.min(n - 1, Math.max(0, Math.floor(pos)));
    const f = Math.min(1, Math.max(0, pos - k));
    const logkm = k >= n - 1 ? logs[n - 1] : logs[k] + (logs[k + 1] - logs[k]) * f;
    if (root?.dataset.cards === "off") focusX = 0; // nothing to make room for
    const inView = top - y < vh * 0.6 && bottom - y > vh * 0.4;
    const fade = endBottom ? clamp01((endBottom - y - vh * 0.2) / (vh * 0.5)) : 1;
    let cover = 0;
    if (root?.dataset.cards !== "off")
      for (let i = 0; i < n; i++) {
        if (pinned) {
          // behind a stop with its own picture the scene steps back; elsewhere the scene is the picture
          if (!pictured[i]) continue;
          const { arrive, leave } = presence(i, y, vh);
          cover = Math.max(cover, arrive * (1 - leave));
        } else cover = Math.max(cover, ramp(from[i] - vh * 0.45, from[i], y) * (1 - ramp(to[i], to[i] + vh * 0.45, y)));
      }
    // the epilogue's words are read over the last sphere
    if (pos > n - 1) cover = Math.max(cover, (pos - (n - 1)) * 0.75);
    return { pos, logkm, inView, focusX, fade, cover };
  };

  /**
   * Show each pinned stop while the view rests on it: it rises into place as the view arrives, and lifts away as
   * the view sets off again. Where stops are not pinned they simply scroll by, and this clears any leftover styles.
   */
  const apply = () => {
    const y = window.scrollY;
    const vh = window.innerHeight;
    pins.forEach((el, i) => {
      if (!pinned) {
        if (el.style.opacity || el.style.visibility) el.style.cssText = "";
        return;
      }
      const { arrive, leave } = presence(i, y, vh);
      const a = arrive * (1 - leave);
      const shown = a > 0.004;
      el.style.visibility = shown ? "visible" : "hidden";
      if (!shown) return;
      el.style.opacity = a.toFixed(3);
      el.style.transform = `translate3d(0, ${((1 - arrive) * 22 - leave * 18).toFixed(1)}px, 0) scale(${(0.985 + 0.015 * arrive).toFixed(4)})`;
    });
  };

  return { measure, read, apply, count: () => from.length };
}
