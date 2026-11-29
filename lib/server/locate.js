// Turn an address / postcode / place name into coordinates.
import { matchHub } from '../hubs';

const FULL_PC = /\b([A-Z]{1,2}\d[A-Z\d]?)\s*(\d[A-Z]{2})\b/i;
const OUTCODE = /\b([A-Z]{1,2}\d[A-Z\d]?)\b/i;

async function getJSON(url, opts = {}) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000), cache: 'no-store', ...opts });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function postcodeLookup(pc) {
  const d = await getJSON(`https://api.postcodes.io/postcodes/${encodeURIComponent(pc)}`);
  const r = d?.result;
  return r ? { lat: r.latitude, lng: r.longitude, borough: r.admin_district, ward: r.admin_ward, precision: 'postcode' } : null;
}

async function outcodeLookup(oc) {
  const d = await getJSON(`https://api.postcodes.io/outcodes/${encodeURIComponent(oc)}`);
  const r = d?.result;
  return r?.latitude ? { lat: r.latitude, lng: r.longitude, borough: r.admin_district?.[0] || null, ward: null, precision: 'area' } : null;
}

export async function reverseArea(lat, lng) {
  const d = await getJSON(`https://api.postcodes.io/postcodes?lon=${lng}&lat=${lat}&limit=1&radius=1000`);
  const r = d?.result?.[0];
  return r ? { borough: r.admin_district, ward: r.admin_ward, postcode: r.postcode } : {};
}

async function google(q) {
  const key = process.env.GOOGLE_GEOCODING_KEY || process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY;
  if (!key) return null;
  const d = await getJSON(
    `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(q)}&region=uk&components=country:GB&bounds=51.28,-0.51|51.69,0.33&key=${key}`
  );
  const r = d?.results?.[0];
  if (!r) return null;
  const t = r.geometry.location_type;
  return { lat: r.geometry.location.lat, lng: r.geometry.location.lng, label: r.formatted_address, precision: t === 'ROOFTOP' || t === 'RANGE_INTERPOLATED' ? 'exact' : 'street' };
}

async function mapbox(q) {
  const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
  if (!token) return null;
  const d = await getJSON(
    `https://api.mapbox.com/search/geocode/v6/forward?q=${encodeURIComponent(q)}&country=gb&proximity=-0.1276,51.5072&limit=1&access_token=${token}`
  );
  const f = d?.features?.[0];
  if (!f) return null;
  const [lng, lat] = f.geometry.coordinates;
  return { lat, lng, label: f.properties?.full_address || f.properties?.name, precision: 'street' };
}

// For "your places": UCL, a postcode, a station, an address.
export async function geocodePlace(q) {
  const pc = q.match(FULL_PC);
  if (pc) {
    const r = await postcodeLookup(`${pc[1]}${pc[2]}`);
    if (r) return { ...r, label: q };
  }
  const hub = matchHub(q);
  if (hub) return { lat: hub.lat, lng: hub.lng, label: hub.name, precision: 'station' };
  const q2 = /london/i.test(q) ? q : `${q}, London`;
  return (await google(q2)) || (await mapbox(q2));
}

// For a listing: best available precision.
export async function locateListing({ lat, lng, address, postcode }) {
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    return { lat, lng, precision: 'exact', ...(await reverseArea(lat, lng)) };
  }
  const pcText = `${postcode || ''} ${address || ''}`;
  const full = pcText.match(FULL_PC);
  if (full) {
    const r = await postcodeLookup(`${full[1]}${full[2]}`);
    if (r) return r;
  }
  if (address) {
    const g = (await google(address)) || (await mapbox(address));
    if (g) return { ...g, ...(await reverseArea(g.lat, g.lng)) };
  }
  const out = (postcode || '').match(OUTCODE) || (address || '').match(/\b([A-Z]{1,2}\d[A-Z\d]?)\b(?!.*\b[A-Z]{1,2}\d)/);
  if (out) {
    const r = await outcodeLookup(out[1]);
    if (r) return r;
  }
  return null;
}
