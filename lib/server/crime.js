// Street-level crime from data.police.uk (official, free, no key).
// Latest available month, within ~1 mile of the flat.
const NICE = {
  'anti-social-behaviour': 'Anti-social behaviour', 'violent-crime': 'Violence', 'theft-from-the-person': 'Theft from the person',
  'other-theft': 'Other theft', 'shoplifting': 'Shoplifting', 'burglary': 'Burglary', 'vehicle-crime': 'Vehicle crime',
  'criminal-damage-arson': 'Criminal damage', 'robbery': 'Robbery', 'drugs': 'Drugs', 'public-order': 'Public order',
  'bicycle-theft': 'Bicycle theft', 'possession-of-weapons': 'Weapons', 'other-crime': 'Other',
};

async function get(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(10000), cache: 'no-store' });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}

export async function crimeNearby(lat, lng) {
  let crimes, scale = 1, radius = '1 mile';
  try {
    crimes = await get(`https://data.police.uk/api/crimes-street/all-crime?lat=${lat}&lng=${lng}`);
  } catch {
    // Very busy areas (e.g. West End) exceed the API's limit → sample a ~1.6 km square and scale up.
    try {
      const dLat = 800 / 111200, dLng = 800 / (111200 * Math.cos((lat * Math.PI) / 180));
      const poly = [[lat - dLat, lng - dLng], [lat - dLat, lng + dLng], [lat + dLat, lng + dLng], [lat + dLat, lng - dLng]]
        .map(([a, b]) => `${a.toFixed(5)},${b.toFixed(5)}`).join(':');
      crimes = await get(`https://data.police.uk/api/crimes-street/all-crime?poly=${poly}`);
      scale = 8.13 / 2.56; // 1-mile circle area / sampled square area
      radius = '1 mile (estimated)';
    } catch {
      return null;
    }
  }
  if (!Array.isArray(crimes)) return null;
  const counts = {};
  for (const c of crimes) counts[c.category] = (counts[c.category] || 0) + 1;
  const total = Math.round(crimes.length * scale);
  const violent = Math.round(((counts['violent-crime'] || 0) + (counts['robbery'] || 0) + (counts['possession-of-weapons'] || 0)) * scale);
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 3)
    .map(([k, n]) => ({ name: NICE[k] || k, count: Math.round(n * scale) }));
  const month = crimes[0]?.month || null; // "YYYY-MM"
  return { total, violent, top, month, radius };
}
