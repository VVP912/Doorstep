import { geocodePlace } from '@/lib/server/locate';
import { travelOptions } from '@/lib/server/tfl';
import { estimateMinutes } from '@/lib/geo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// "How long from this flat to …?" — any address, station, postcode or place name.
export async function POST(req) {
  const { from, q } = await req.json().catch(() => ({}));
  if (!from || !Number.isFinite(from.lat) || !q?.trim()) return Response.json({ error: 'Type somewhere' }, { status: 400 });
  const to = await geocodePlace(q.trim());
  if (!to) return Response.json({ error: `Couldn’t find “${q}”. Try a postcode.` }, { status: 404 });
  const o = await travelOptions(from, to);
  return Response.json({
    label: q.trim(),
    to: { lat: to.lat, lng: to.lng, label: to.label || q.trim() },
    minutes: o.transit?.minutes ?? estimateMinutes(from, to),
    route: o.transit?.route ?? 'Estimate',
    fare: o.transit?.fare ?? null,
    path: o.transit?.path ?? o.walkPath ?? null,
    walkMinutes: o.walkMinutes,
    cycleMinutes: o.cycleMinutes,
    source: o.transit ? 'tfl' : 'estimate',
  });
}
