import { claudeJSON } from '@/lib/server/claude';
import { fetchListing } from '@/lib/server/listing';
import { locateListing } from '@/lib/server/locate';
import { travelOptions, nearestStations } from '@/lib/server/tfl';
import { nearestSupermarkets } from '@/lib/server/amenities';
import { crimeNearby } from '@/lib/server/crime';
import { boroughAverage, LONDON_AVERAGE, RENT_SOURCE } from '@/lib/server/rents';
import { valueScore, commuteScore, transportScore, safetyScore, overall, priceLabel, WEIGHTS } from '@/lib/server/score';
import { estimateMinutes } from '@/lib/geo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const EXTRACT_SYSTEM = `You extract UK rental listing details. Reply with ONLY a JSON object, no prose:
{
 "address": string|null,          // most specific address in the listing, e.g. "Leighton Road, London NW5"
 "postcode": string|null,         // full postcode if present, else outcode (e.g. "NW5"), else null
 "price_pcm": number|null,        // monthly rent in GBP AS LISTED; convert weekly with ×52/12
 "price_text": string|null,       // as written, e.g. "£2,450 pcm"
 "price_basis": "whole_property"|"per_room"|"per_person"|null,  // is the listed price for the whole home, or for each room/person (common in student and house-share listings)?
 "bedrooms": number|null, "bathrooms": number|null,
 "property_type": string|null,    // e.g. "Flat", "Room in shared house"
 "furnished": string|null,
 "bills_included": boolean|null,
 "deposit_text": string|null,
 "available_from": string|null,
 "epc": string|null,
 "council_tax_band": string|null,
 "key_features": string[],        // up to 8, short
 "description": string            // the listing description transcribed, max 1500 chars
}
Never invent values: use null when the listing doesn't say.`;

const ANALYSE_SYSTEM = `You are Doorstep, a sharp, honest friend who has rented in London for years and reads listings like a hawk.
Write in British English. Be specific to THIS listing: quote or reference its actual details. No generic filler, no hedging waffle.

Useful facts you may rely on:
- Tenant Fees Act 2019 (England): holding deposit max 1 week's rent; security deposit max 5 weeks' rent when annual rent is under £50,000 (6 weeks if £50k+). Weekly rent = monthly × 12 / 52. Flag a deposit above the cap.
- Letting agents can't charge tenants admin/referencing/viewing fees.
- Missing info that matters: bills, council tax band, EPC rating, deposit, furnishing, availability date, floor/lift, outdoor space.
- Estate-agent euphemisms: "cosy/compact" = small, "characterful" = old/worn, "vibrant" = noisy, "moments from transport" with no station named.

Reply with ONLY JSON:
{
 "benchmark_pcm": integer,           // typical TOTAL monthly rent for the WHOLE property of this size and type in THIS area (compare against total_pcm, not the per-room price) (e.g. a 2-bed flat in Kentish Town). Start from the borough average given, then adjust for bedrooms, property type (room in a share is far cheaper), and how premium the neighbourhood is.
 "benchmark_note": "short phrase, e.g. 'typical 2-bed flat in Kentish Town'",
 "listing_score": 0-10 integer,      // listing quality & transparency ONLY: deposit legality, missing key info (bills, council tax, EPC, availability), euphemisms, condition signals. 10 = clear, complete, fair terms.
 "listing_reason": "one short sentence explaining the listing score",
 "verdict": "3-6 word headline",
 "summary": "2 short sentences: the honest take on value, commute and the listing. Do not state a numeric overall score.",
 "commute_take": "one sentence on the commutes, using the real minutes given",
 "red_flags": [{"title": "short", "detail": "one sentence, specific"}],   // 0-4, only real issues
 "good_signs": [{"title": "short", "detail": "one sentence"}],            // 0-3
 "questions": ["specific question to ask at the viewing"]                 // 4-6
}}`;

const beds_cap = (L) => Math.max(2.5, (Number(L.bedrooms) || 1) * 1.2);

function err(message, status = 400) {
  return Response.json({ error: message }, { status });
}

export async function POST(req) {
  let body;
  try { body = await req.json(); } catch { return err('Bad request'); }
  const { text = '', url = '', image = null, places = [] } = body;

  // 1. Get listing content
  let pageText = '';
  let structured = {};
  const link = url || (text.trim().match(/^https?:\/\/\S+$/) ? text.trim() : '');
  if (link) {
    try {
      const page = await fetchListing(link);
      pageText = page.text;
      structured = page.structured || {};
    } catch (e) {
      if (!text.trim() || text.trim() === link) {
        return err(`${e.message}. Paste the listing text or upload a screenshot instead.`, 422);
      }
    }
  }
  const listingText = [pageText, text.trim() === link ? '' : text].filter(Boolean).join('\n\n').slice(0, 14000);
  if (!listingText && !image) return err('Paste a listing link, the listing text, or a screenshot.');

  // 2. Extract
  const content = [];
  if (image?.data) content.push({ type: 'image', source: { type: 'base64', media_type: image.type || 'image/jpeg', data: image.data } });
  content.push({ type: 'text', text: `Listing:\n${listingText || '(see screenshot)'}` });
  let listing;
  try {
    listing = await claudeJSON({ system: EXTRACT_SYSTEM, content, maxTokens: 1500 });
  } catch (e) {
    console.error(e);
    return err('Couldn’t read that listing — try pasting the text.', 502);
  }

  // Normalise rent: always know the total for the whole property and the per-room figure.
  {
    const listed = Number(listing.price_pcm) || null;
    const beds = Number(listing.bedrooms) || null;
    const perRoom = listing.price_basis === 'per_room' || listing.price_basis === 'per_person';
    listing.total_pcm = listed ? Math.round(perRoom && beds ? listed * beds : listed) : null;
    listing.per_room_pcm = listing.total_pcm && beds ? Math.round(listing.total_pcm / beds) : null;
  }

  // 3. Locate
  const loc = await locateListing({
    lat: structured.lat,
    lng: structured.lng,
    address: structured.address || listing.address,
    postcode: structured.postcode || listing.postcode,
  });
  if (!loc) return err('Couldn’t find where this flat is. Add the street or postcode to the text and try again.', 422);

  // 4. Commutes + stations in parallel
  const [commutes, stations, supermarkets, crime] = await Promise.all([
    Promise.all(
      places.slice(0, 4).map(async (p) => {
        const o = await travelOptions(loc, p);
        const t = o.transit;
        return {
          label: p.label,
          color: p.color,
          minutes: t?.minutes ?? estimateMinutes(loc, p),
          route: t?.route ?? 'Estimate',
          fare: t?.fare ?? null,
          path: t?.path ?? o.walkPath ?? null,
          walkMinutes: o.walkMinutes,
          cycleMinutes: o.cycleMinutes,
          source: t ? 'tfl' : 'estimate',
        };
      })
    ),
    nearestStations(loc.lat, loc.lng),
    nearestSupermarkets(loc.lat, loc.lng),
    crimeNearby(loc.lat, loc.lng),
  ]);
  const anchor = boroughAverage(loc.borough);

  // 5. Analyse
  let analysis;
  try {
    analysis = await claudeJSON({
      system: ANALYSE_SYSTEM,
      maxTokens: 1800,
      content: [
        {
          type: 'text',
          text: `LISTING (extracted):\n${JSON.stringify(listing, null, 1)}

LOCATION: ${loc.ward ? loc.ward + ', ' : ''}${loc.borough || 'London'} (located to ${loc.precision} precision)
AREA RENT ANCHOR: ${anchor ? `${loc.borough} average £${anchor}/month across all property types` : `London average £${LONDON_AVERAGE}/month across all property types`} (ONS)
CRIME (police.uk, within ${crime?.radius || '1 mile'}, ${crime?.month || 'latest month'}): ${crime ? `${crime.total} reported, ${crime.violent} violent/robbery; top: ${crime.top.map((t) => `${t.name} ${t.count}`).join(', ')}` : 'unavailable'}
NEAREST SUPERMARKETS: ${supermarkets == null ? 'lookup unavailable (do not comment on shops)' : supermarkets.map((m) => `${m.name} ${m.walk} min walk`).join('; ') || 'none found within ~1.3 km'}
NEAREST STATIONS: ${stations.map((s) => `${s.name} ${s.walk} min walk (${s.lines.join(', ')})`).join('; ') || 'unknown'}
COMMUTES (weekday, arriving 8:45): ${commutes.map((c) => `${c.label}: ${c.minutes} min via ${c.route}${c.walkMinutes ? `, walk ${c.walkMinutes} min` : ''}${c.cycleMinutes ? `, cycle ${c.cycleMinutes} min` : ''}`).join('; ') || 'renter added no places'}`,
        },
      ],
    });
  } catch (e) {
    console.error(e);
    return err('Analysis failed — try again.', 502);
  }

  // 6. Structured score (computed here, not by the model)
  const anchorUsed = anchor || LONDON_AVERAGE;
  let benchmark = Number(analysis.benchmark_pcm) || null;
  {
    const perRoomListing = listing.price_basis === 'per_room' || listing.price_basis === 'per_person';
    const beds = Number(listing.bedrooms) || 1;
    // Guard: if the model benchmarked a single room, scale it up to the whole property.
    if (benchmark && perRoomListing && beds > 1 && listing.per_room_pcm && benchmark < 1.8 * listing.per_room_pcm) benchmark *= beds;
  }
  if (benchmark) benchmark = Math.round(Math.max(0.35 * anchorUsed, Math.min(beds_cap(listing) * anchorUsed, benchmark)));
  const price = Number(listing.total_pcm) || Number(listing.price_pcm) || null;
  const v = valueScore(price, benchmark);
  const c = commuteScore(commutes);
  const t = transportScore(stations);
  const listingScore = Number.isFinite(Number(analysis.listing_score)) ? Math.max(0, Math.min(10, Number(analysis.listing_score))) : null;
  const safety = safetyScore(crime);
  const parts = { commute: c?.score ?? null, value: v?.score ?? null, safety, transport: t.score, listing: listingScore };
  const total = overall(parts);
  const pct = v ? Math.round((v.ratio - 1) * 100) : null;
  if (analysis.benchmark_note) analysis.benchmark_note = analysis.benchmark_note.replace(/^(a |the )?typical\s+/i, '');
  const scores = {
    overall: total,
    weights: WEIGHTS,
    parts: [
      { key: 'commute', label: 'Proximity', score: parts.commute, weight: WEIGHTS.commute,
        reason: c ? `Average ${c.avg} min to your places by tube/bus or on foot` : 'Add your places to score proximity' },
      { key: 'value', label: 'Value for area', score: parts.value, weight: WEIGHTS.value,
        reason: v ? `£${price.toLocaleString('en-GB')}/month total vs ~£${benchmark.toLocaleString('en-GB')} for a ${analysis.benchmark_note || 'similar home nearby'} (${pct > 0 ? '+' : ''}${pct}%)` : 'No price found in the listing' },
      { key: 'safety', label: 'Safety', score: parts.safety, weight: WEIGHTS.safety,
        reason: crime ? `${crime.total.toLocaleString('en-GB')} crimes reported within ${crime.radius}${crime.month ? ` in ${new Date(crime.month + '-01').toLocaleString('en-GB', { month: 'long', year: 'numeric' })}` : ''} · ${crime.violent} violent` : 'Crime data unavailable' },
      { key: 'transport', label: 'Transport links', score: parts.transport, weight: WEIGHTS.transport,
        reason: t.walk != null ? `${stations[0].name} is a ${t.walk} min walk · ${t.lines} line${t.lines === 1 ? '' : 's'} nearby` : 'No station within 1.5 km' },
      { key: 'listing', label: 'Listing & terms', score: parts.listing, weight: WEIGHTS.listing,
        reason: analysis.listing_reason || '' },
    ],
    benchmark,
    anchor: anchorUsed,
    anchorSource: anchor ? `${loc.borough} · ${RENT_SOURCE}` : `London · ${RENT_SOURCE}`,
  };
  analysis.score = total;
  analysis.price_check = {
    label: priceLabel(v?.ratio),
    detail: v
      ? `${pct > 0 ? `${pct}% above` : pct < 0 ? `${-pct}% below` : 'In line with'} the typical ${analysis.benchmark_note || 'rent for this area'} (~£${benchmark.toLocaleString('en-GB')}/month). Borough average across all homes: £${anchorUsed.toLocaleString('en-GB')}.`
      : 'The listing doesn’t give a clear monthly price.',
  };

  return Response.json({
    scores,
    id: Math.random().toString(36).slice(2, 10),
    computedAt: new Date().toISOString(),
    sourceUrl: link || null,
    image: structured.image || null,
    listing,
    location: loc,
    commutes,
    stations,
    supermarkets,
    crime,
    analysis,
  });
}
