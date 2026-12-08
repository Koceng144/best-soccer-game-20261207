// Seeded RNG (mulberry32) so a screenshot seed replays the same match:
// the crowd, the kick-off bounce and every AI wobble come from this stream.
export function makeRng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Read ?seed= from the page URL; fall back to a fixed seed so the default
// match is deterministic too.
export function seedFromUrl() {
  try {
    const q = new URLSearchParams(window.location.search);
    const s = parseInt(q.get('seed') || '7', 10);
    return Number.isFinite(s) ? s : 7;
  } catch {
    return 7;
  }
}
