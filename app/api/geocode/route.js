import { geocodePlace } from '@/lib/server/locate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req) {
  const { q } = await req.json().catch(() => ({}));
  if (!q || !q.trim()) return Response.json({ error: 'Type a place' }, { status: 400 });
  const r = await geocodePlace(q.trim());
  if (!r) return Response.json({ error: `Couldn’t find “${q}”. Try a postcode.` }, { status: 404 });
  return Response.json(r);
}
