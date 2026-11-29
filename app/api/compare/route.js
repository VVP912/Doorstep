import { claudeJSON } from '@/lib/server/claude';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const brief = (r) => ({
  total_rent_pcm: r.listing?.total_pcm ?? r.listing?.price_pcm,
  per_room_pcm: r.listing?.per_room_pcm,
  listed_as: r.listing?.price_text,
  beds: r.listing?.bedrooms,
  type: r.listing?.property_type,
  address: r.listing?.address,
  area: [r.location?.ward, r.location?.borough].filter(Boolean).join(', '),
  overall: r.scores?.overall,
  parts: (r.scores?.parts || []).map((p) => `${p.label} ${p.score ?? '—'}/10: ${p.reason}`),
  commutes: (r.commutes || []).map((c) => `${c.label} ${c.minutes} min (${c.route})`),
  crime: r.crime ? `${r.crime.total} crimes within ${r.crime.radius}, ${r.crime.violent} violent` : null,
  supermarket: r.supermarkets?.[0] ? `${r.supermarkets[0].name} ${r.supermarkets[0].walk} min` : null,
  red_flags: (r.analysis?.red_flags || []).map((f) => f.title),
  good_signs: (r.analysis?.good_signs || []).map((f) => f.title),
});

export async function POST(req) {
  const { a, b } = await req.json().catch(() => ({}));
  if (!a || !b) return Response.json({ error: 'Pick two flats' }, { status: 400 });
  try {
    const out = await claudeJSON({
      system: `You compare two London rental flats for one renter, like an honest friend. British English, specific, use the real numbers. Reply with ONLY JSON:
{"winner": "A"|"B"|"tie", "headline": "5-9 words", "verdict": "2 sentences: which to pick and why, and when the other would be better",
 "pros_a": ["..."], "cons_a": ["..."], "pros_b": ["..."], "cons_b": ["..."]}   // 2-4 items each, short`,
      content: [{ type: 'text', text: `FLAT A:\n${JSON.stringify(brief(a), null, 1)}\n\nFLAT B:\n${JSON.stringify(brief(b), null, 1)}` }],
      maxTokens: 1200,
    });
    return Response.json(out);
  } catch (e) {
    console.error(e);
    return Response.json({ error: 'Comparison failed, try again' }, { status: 502 });
  }
}
