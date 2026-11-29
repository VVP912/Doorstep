export function haversineKm(a, b) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

// Rough London door-to-door public transport estimate (~19 km/h incl. waiting).
export function estimateMinutes(a, b) {
  return Math.round(6 + haversineKm(a, b) * 3.2);
}

export function walkMinutes(a, b) {
  return Math.round(haversineKm(a, b) * 13);
}

// "Nobody gets screwed": minimise the longest journey, penalise unevenness.
export function fairnessScore(times) {
  const max = Math.max(...times);
  const min = Math.min(...times);
  return max + 0.3 * (max - min);
}

export function centroid(points) {
  const n = points.length || 1;
  return {
    lat: points.reduce((s, p) => s + p.lat, 0) / n,
    lng: points.reduce((s, p) => s + p.lng, 0) / n,
  };
}
