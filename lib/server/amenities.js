// Nearest supermarkets from OpenStreetMap (Overpass API, free, no key).
import { haversineKm } from '../geo';

const ENDPOINTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];

export async function nearestSupermarkets(lat, lng, radius = 1300) {
  const q = `[out:json][timeout:10];(
    nwr["shop"="supermarket"](around:${radius},${lat},${lng});
    nwr["shop"="convenience"]["brand"](around:${radius},${lat},${lng});
  );out center tags 60;`;
  for (const url of ENDPOINTS) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        body: 'data=' + encodeURIComponent(q),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'Doorstep/1.0 (London rental copilot; hackathon demo)', Accept: 'application/json' },
        signal: AbortSignal.timeout(9000),
        cache: 'no-store',
      });
      if (!res.ok) continue;
      const data = await res.json();
      const seen = new Set();
      return (data.elements || [])
        .map((e) => {
          const t = e.tags || {};
          const p = { lat: e.lat ?? e.center?.lat, lng: e.lon ?? e.center?.lon };
          if (!Number.isFinite(p.lat)) return null;
          const name = t.name || t.brand;
          if (!name) return null;
          const km = haversineKm({ lat, lng }, p);
          return {
            name,
            brand: t.brand || null,
            big: t.shop === 'supermarket' && !/express|local|metro|little|daily/i.test(name),
            ...p,
            walk: Math.max(1, Math.round(km * 1.25 * 12)), // straight line × detour factor, ~5 km/h
          };
        })
        .filter(Boolean)
        .sort((a, b) => a.walk - b.walk)
        .filter((s) => {
          const k = `${s.name}|${Math.round(s.lat * 2000)}|${Math.round(s.lng * 2000)}`;
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        })
        .slice(0, 5);
    } catch {}
  }
  return null; // lookup failed (distinct from 'none nearby')
}
