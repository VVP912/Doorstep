// Fetch a listing URL and pull out whatever structured data we can.
// Rightmove embeds a PAGE_MODEL JSON blob (address, price, lat/lng, photos).
// Anything else: og tags + JSON-LD + visible text, handed to Claude.

const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

function extractJsonAfter(html, marker) {
  const i = html.indexOf(marker);
  if (i < 0) return null;
  const start = html.indexOf('{', i);
  if (start < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let j = start; j < html.length; j++) {
    const c = html[j];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) {
        try { return JSON.parse(html.slice(start, j + 1)); } catch { return null; }
      }
    }
  }
  return null;
}

function rightmove(html) {
  const model = extractJsonAfter(html, 'window.PAGE_MODEL');
  const p = model?.propertyData;
  if (!p) return null;
  const strip = (s) => (s || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  return {
    structured: {
      address: p.address?.displayAddress || null,
      postcode: [p.address?.outcode, p.address?.incode].filter(Boolean).join(' ') || null,
      lat: p.location?.latitude ?? null,
      lng: p.location?.longitude ?? null,
      image: p.images?.[0]?.url || null,
    },
    text: [
      `Address: ${p.address?.displayAddress || ''}`,
      `Price: ${p.prices?.primaryPrice || ''} ${p.prices?.secondaryPrice || ''}`,
      `Type: ${p.propertySubType || ''} · ${p.bedrooms ?? '?'} bed · ${p.bathrooms ?? '?'} bath`,
      p.lettings ? `Lettings: ${JSON.stringify(p.lettings)}` : '',
      `Key features: ${(p.keyFeatures || []).join('; ')}`,
      `Description: ${strip(p.text?.description).slice(0, 4000)}`,
    ].join('\n'),
  };
}

function generic(html) {
  const meta = [...html.matchAll(/<meta[^>]+(?:property|name)="(og:[^"]+|description)"[^>]+content="([^"]*)"/g)]
    .map((m) => `${m[1]}: ${m[2]}`)
    .join('\n');
  const ld = [...html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g)]
    .map((m) => m[1].trim())
    .join('\n')
    .slice(0, 6000);
  const image = html.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/)?.[1] || null;
  const visible = html
    .replace(/<script[\s\S]*?<\/script>/g, ' ')
    .replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .slice(0, 9000);
  return { structured: { image }, text: `${meta}\n${ld}\n${visible}` };
}

export async function fetchListing(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'en-GB,en;q=0.9' },
    signal: AbortSignal.timeout(10000),
    cache: 'no-store',
    redirect: 'follow',
  });
  if (!res.ok) throw new Error(`The site blocked us (${res.status})`);
  const html = await res.text();
  if (html.length < 2000 || /captcha|access denied|are you a robot/i.test(html.slice(0, 5000))) {
    throw new Error('The site blocked us');
  }
  return rightmove(html) || generic(html);
}
