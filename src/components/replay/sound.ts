/** One soft plucked note per observation: Webb's mid-infrared camera sings low, its near-infrared instruments higher. */
const SCALE = [0, 3, 5, 7, 10]; // minor pentatonic: any two notes sound well together
const BASE: Record<string, number> = { MIRI: 110, NIRSPEC: 220, NIRCAM: 220, NIRISS: 330, FGS: 330 };

export function createSound() {
  const ctx = new AudioContext();
  const out = ctx.createGain();
  out.gain.value = 0.5;
  const delay = ctx.createDelay(1);
  delay.delayTime.value = 0.31;
  const echo = ctx.createGain();
  echo.gain.value = 0.38;
  delay.connect(echo).connect(delay);
  delay.connect(out);
  out.connect(ctx.destination);
  let last = 0;
  return {
    note(instrument: string, ra: number, dec: number, loud: boolean) {
      const now = ctx.currentTime;
      if (now - last < (loud ? 0 : 0.09)) return;
      last = now;
      const step = Math.floor(((dec + 90) / 180) * 9.99);
      const f = (BASE[instrument] ?? 220) * 2 ** ((SCALE[step % 5] + 12 * Math.floor(step / 5)) / 12);
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, now);
      g.gain.linearRampToValueAtTime(loud ? 0.16 : 0.035, now + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, now + (loud ? 1.8 : 0.5));
      const pan = ctx.createStereoPanner();
      pan.pan.value = Math.sin((ra * Math.PI) / 180) * 0.7;
      osc.connect(g).connect(pan);
      pan.connect(out);
      pan.connect(delay);
      osc.start(now);
      osc.stop(now + 2);
    },
    close: () => void ctx.close(),
  };
}
