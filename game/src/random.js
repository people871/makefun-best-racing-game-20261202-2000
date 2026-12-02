// A small seeded random number generator (xorshift32): the same seed gives
// the same game, which is what makes the screenshot scenes repeatable.
export function createRandom(seed) {
  let a = (seed | 0) || 0x9e3779b9;
  return function random() {
    a ^= a << 13;
    a ^= a >>> 17;
    a ^= a << 5;
    a >>>= 0;
    return a / 4294967296;
  };
}

/** Pick one item from a weighted list of [value, weight] pairs. */
export function pickWeighted(rng, pairs) {
  let total = 0;
  for (const [, w] of pairs) total += w;
  let roll = rng() * total;
  for (const [value, w] of pairs) {
    roll -= w;
    if (roll <= 0) return value;
  }
  return pairs[pairs.length - 1][0];
}

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

/** Smooth ease-in (slow start) from 0 to 1. */
export function easeIn(t) {
  return t * t;
}

/** Smooth ease-in-out from 0 to 1. */
export function easeInOut(t) {
  return t * t * (3 - 2 * t);
}

/** Ease-out (fast start, slow end) from 0 to 1. */
export function easeOut(t) {
  return 1 - (1 - t) * (1 - t);
}

/** Format seconds as M:SS.cc */
export function formatTime(t) {
  if (!Number.isFinite(t) || t < 0) return '--:--.--';
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  const c = Math.floor((t * 100) % 100);
  return `${m}:${String(s).padStart(2, '0')}.${String(c).padStart(2, '0')}`;
}

/** Format a race position as "3rd" / "1st". */
export function ordinal(n) {
  if (n === 1) return '1st';
  if (n === 2) return '2nd';
  if (n === 3) return '3rd';
  return `${n}th`;
}
