import { crimeNearby } from '@/lib/server/crime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req) {
  const { lat, lng } = await req.json().catch(() => ({}));
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return Response.json({ error: 'Bad location' }, { status: 400 });
  const crime = await crimeNearby(lat, lng);
  return crime ? Response.json(crime) : Response.json({ error: 'Crime data unavailable' }, { status: 502 });
}
