// Transparent, structured score. Each part is 0–10; the overall is a weighted average.
const clamp = (x, lo = 0, hi = 10) => Math.max(lo, Math.min(hi, x));
const r1 = (x) => Math.round(x * 10) / 10;

export const WEIGHTS = { commute: 0.4, value: 0.25, safety: 0.15, transport: 0.1, listing: 0.1 };

// Price vs typical rent for this size of home in this area.
// 20% under → 10 · on par → 7.5 · 20% over → 5 · 40% over → 2.5 · 60% over → 0
export function valueScore(price, benchmark) {
  if (!price || !benchmark) return null;
  const ratio = price / benchmark;
  return { score: r1(clamp(10 - (ratio - 0.8) * 12.5)), ratio };
}

// Average door-to-door time to your places (public transport or walking, whichever is faster; cycling excluded).
// ≤10 min → 10 · 30 min → 5 · 50 min → 0
export const proximityMinutes = (c) => Math.min(...[c.minutes, c.walkMinutes].filter(Number.isFinite));
export function commuteScore(commutes) {
  if (!commutes.length) return null;
  const best = commutes.map(proximityMinutes);
  const avg = best.reduce((s, m) => s + m, 0) / best.length;
  return { score: r1(clamp(10 - (avg - 10) / 4)), avg: Math.round(avg) };
}

// Walk to the nearest station, plus a bonus for how many lines are nearby.
export function transportScore(stations) {
  if (!stations.length) return { score: 3, walk: null, lines: 0 };
  const walk = stations[0].walk;
  const lines = new Set(stations.flatMap((s) => s.lines)).size;
  return { score: r1(clamp(10 - (walk - 3) * 0.9 + Math.min(2, (lines - 1) * 0.4))), walk, lines };
}

export function overall(parts) {
  let sum = 0, w = 0;
  for (const [k, weight] of Object.entries(WEIGHTS)) {
    if (parts[k] != null) { sum += parts[k] * weight; w += weight; }
  }
  return w ? r1(sum / w) : null;
}

export function priceLabel(ratio) {
  if (ratio == null) return 'Hard to say';
  if (ratio < 0.92) return 'Good value';
  if (ratio <= 1.05) return 'Fair';
  if (ratio <= 1.2) return 'Above average';
  return 'Pricey';
}

// Reported crimes within ~1 mile in a month, on a log scale.
// ~150 → 10 · 500 → 6.3 · 1,000 → 4.2 · 2,000 → 2.1 · 3,000+ → ~1
export function safetyScore(crime) {
  if (!crime || !crime.total) return null;
  return r1(clamp(10 - (Math.log10(crime.total) - Math.log10(150)) * 7));
}
