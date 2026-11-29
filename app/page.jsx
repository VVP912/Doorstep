'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import CityMap from '@/components/CityMap';
import { colorFor } from '@/lib/colors';

const SAMPLE_PLACES = [
  { id: 's1', label: 'Uni', where: 'UCL', lat: 51.5246, lng: -0.134 },
  { id: 's2', label: 'Work', where: 'Shoreditch', lat: 51.5294, lng: -0.0838 },
  { id: 's3', label: 'Partner', where: 'Clapham Common', lat: 51.4618, lng: -0.1384 },
].map((p, i) => ({ ...p, color: colorFor(i) }));

// Sample listing written for the demo (not a real advert).
const SAMPLE_LISTING = `2 bedroom flat to rent — Leighton Road, Kentish Town, London NW5
£2,600 pcm (£600 pw)
Key features: Two double bedrooms · Recently refurbished kitchen · Moments from transport · Wooden floors · Available immediately · Furnished
A characterful and cosy two bedroom flat on the second floor of a period conversion, moments from vibrant Kentish Town High Street. Bright reception room, modern kitchen and family bathroom.
Deposit: 7 weeks. Council tax: ask agent. Viewings highly recommended — won't last!`;

const STEPS = ['Reading the listing…', 'Finding it on the map…', 'Checking your commutes on TfL…', 'Hunting for red flags…', 'Writing your viewing questions…'];

// Bring saved flats up to date: monthly totals, whole-property benchmark,
// current weights (Proximity 40 · Value 25 · Safety 15 · Transport 10 · Listing 10).
const W = { commute: 0.4, value: 0.25, safety: 0.15, transport: 0.1, listing: 0.1 };
const LABELS = { commute: 'Proximity', value: 'Value for area', safety: 'Safety', transport: 'Transport links', listing: 'Listing & terms' };
const clamp10 = (x) => Math.round(Math.max(0, Math.min(10, x)) * 10) / 10;
function migrate(r) {
  const L = r?.listing;
  if (!L || r._v >= 2) return r;
  const beds = Number(L.bedrooms) || 1;
  const text = [L.price_text, L.property_type, L.description, ...(L.key_features || [])].join(' ').toLowerCase();
  let bench = r.scores?.benchmark || null;
  let perRoom = L.price_basis === 'per_room' || L.price_basis === 'per_person';
  if (!L.price_basis) {
    const says = /per room|per person|pppw|pppm|each room|per bedroom|room in|house ?share|flat ?share/.test(text);
    perRoom = beds >= 2 && (says || (bench && L.price_pcm < 0.45 * bench));
  }
  const listed = Number(L.price_pcm) || null;
  const total = listed ? Math.round(perRoom ? listed * beds : listed) : L.total_pcm ?? null;
  const perRoomPcm = total ? Math.round(total / beds) : null;
  if (bench && perRoom && beds > 1 && perRoomPcm && bench < 1.8 * perRoomPcm) bench = bench * beds;
  const listing = { ...L, price_basis: perRoom ? 'per_room' : L.price_basis || 'whole_property', total_pcm: total, per_room_pcm: perRoomPcm };
  let scores = r.scores;
  if (scores?.parts) {
    const old = Object.fromEntries(scores.parts.map((p) => [p.key, p]));
    const parts = Object.keys(W).map((k) => ({ key: k, label: LABELS[k], weight: W[k], score: old[k]?.score ?? null, reason: old[k]?.reason || '' }));
    const v = parts.find((p) => p.key === 'value');
    if (bench && total) {
      const ratio = total / bench;
      const pct = Math.round((ratio - 1) * 100);
      v.score = clamp10(10 - (ratio - 0.8) * 12.5);
      v.reason = `£${total.toLocaleString('en-GB')}/month total vs ~£${Math.round(bench).toLocaleString('en-GB')} typical for the whole place (${pct > 0 ? '+' : ''}${pct}%)`;
    }
    const sf = parts.find((p) => p.key === 'safety');
    if (sf.score == null) sf.reason = 'Re-check this flat to add crime data';
    let sum = 0, w = 0;
    for (const p of parts) if (p.score != null) { sum += p.score * p.weight; w += p.weight; }
    scores = { ...scores, parts, weights: W, benchmark: bench, overall: w ? Math.round((sum / w) * 10) / 10 : scores.overall };
  }
  return { ...r, _v: 2, listing, scores, analysis: { ...r.analysis, score: scores?.overall ?? r.analysis?.score } };
}

// Never leave a score blank: neutral estimates (clearly marked) until real data arrives.
const DEFAULTS = {
  commute: [5, 'Add your places to score proximity'],
  value: [5, 'No clear monthly price in the listing'],
  safety: [5, 'Crime data unavailable: London-average assumed'],
  transport: [3, 'No station found within 1.5 km'],
  listing: [5, 'Not enough detail to judge the listing'],
};
const safetyFrom = (crime) => (crime?.total ? clamp10(10 - (Math.log10(crime.total) - Math.log10(150)) * 7) : null);
function rescore(r) {
  if (!r?.scores?.parts) return r;
  const prox = r.commutes?.length ? proximityPart(r.commutes) : null;
  const parts0 = r.scores.parts.map((p) => (p.key === 'commute' && prox ? { ...p, score: prox.score, reason: prox.reason, estimated: false } : p));
  const parts = parts0.map((p) => (p.score == null ? { ...p, score: DEFAULTS[p.key]?.[0] ?? 5, reason: DEFAULTS[p.key]?.[1] ?? p.reason, estimated: true } : p));
  let sum = 0, w = 0;
  for (const p of parts) { const wt = W[p.key] ?? p.weight ?? 0; sum += p.score * wt; w += wt; }
  const overall = w ? Math.round((sum / w) * 10) / 10 : r.scores.overall;
  return { ...r, scores: { ...r.scores, parts, overall }, analysis: { ...r.analysis, score: overall } };
}
function withCrime(r, crime) {
  if (!r?.scores?.parts || !crime) return r;
  const month = crime.month ? ` in ${new Date(crime.month + '-01').toLocaleString('en-GB', { month: 'long', year: 'numeric' })}` : '';
  const parts = r.scores.parts.map((p) => (p.key === 'safety'
    ? { ...p, score: safetyFrom(crime), estimated: false, reason: `${crime.total.toLocaleString('en-GB')} crimes reported within ${crime.radius}${month} · ${crime.violent} violent` }
    : p));
  return rescore({ ...r, crime, scores: { ...r.scores, parts } });
}

// Proximity: public transport or walking (no cycling). ≤10 min → 10 · 30 → 5 · 50 → 0
function proximityPart(commutes) {
  const best = commutes.map((c) => Math.min(...[c.minutes, c.walkMinutes].filter(Number.isFinite))).filter(Number.isFinite);
  if (!best.length) return null;
  const avg = Math.round(best.reduce((a, b) => a + b, 0) / best.length);
  return { score: clamp10(10 - (avg - 10) / 4), reason: `Average ${avg} min to your places by tube/bus or on foot` };
}
function withCommutes(r, commutes) {
  if (!r?.scores?.parts || !commutes?.length) return r;
  return rescore({ ...r, commutes });
}

// A score for every section.
const partScore = (r, k) => r?.scores?.parts?.find((p) => p.key === k)?.score ?? null;
const tripScore = (c) => {
  const best = Math.min(...[c.minutes, c.walkMinutes, c.cycleMinutes].filter(Number.isFinite));
  return Number.isFinite(best) ? clamp10(10 - (best - 20) / 4) : null;
};
const shopScore = (list) => (list == null ? null : !list.length ? 2 : clamp10(10 - (list[0].walk - 3) * 0.7));
const flagScore = (n) => clamp10(10 - n * 2);

function ScoreBadge({ s, title }) {
  if (s == null) return null;
  const tone = s >= 7.5 ? 'hi' : s >= 5 ? 'mid' : 'lo';
  return <span className={`sbadge ${tone}`} title={title}>{Number(s).toFixed(1)}<i>/10</i></span>;
}

const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

async function resizeImage(file) {
  const url = URL.createObjectURL(file);
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
  const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  URL.revokeObjectURL(url);
  const dataUrl = c.toDataURL('image/jpeg', 0.85);
  return { preview: dataUrl, data: dataUrl.split(',')[1], type: 'image/jpeg' };
}

const money = (n) => (n ? `£${Math.round(n).toLocaleString('en-GB')}` : null);
const totalRent = (L = {}) => L.total_pcm ?? L.price_pcm ?? null;
const rentTitle = (L = {}) => (totalRent(L) ? `${money(totalRent(L))} pcm` : L.price_text || 'Price not listed');
const rentSub = (L = {}) => {
  const per = L.per_room_pcm;
  const isPerRoom = L.price_basis === 'per_room' || L.price_basis === 'per_person';
  if (isPerRoom && per) return `total · ${money(per)}/room × ${L.bedrooms}`;
  if (per && L.bedrooms > 1) return `total · ${money(per)}/room`;
  return 'total';
};

export default function Home() {
  const [places, setPlaces] = useState([]);
  const [history, setHistory] = useState([]);
  const [label, setLabel] = useState('');
  const [where, setWhere] = useState('');
  const [placeErr, setPlaceErr] = useState('');
  const [addingPlace, setAddingPlace] = useState(false);
  const [input, setInput] = useState('');
  const [image, setImage] = useState(null);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(0);
  const [err, setErr] = useState('');
  const [result, setResult] = useState(null);
  const [copied, setCopied] = useState(false);
  const [view, setView] = useState('street');
  const [light, setLight] = useState('dusk');
  const [autoOrbit, setAutoOrbit] = useState(true);
  const [cinema, setCinema] = useState(false);
  const [picked, setPicked] = useState([]);
  const [compare, setCompare] = useState(null);
  const fileRef = useRef(null);

  useEffect(() => {
    setPlaces(load('doorstep:places', []));
    const h = load('doorstep:history', []).map(migrate).map(rescore);
    setHistory(h); save('doorstep:history', h);
    // Backfill real TfL commutes for flats checked before any places were saved.
    const pl = load('doorstep:places', []);
    if (pl.length) {
      h.filter((x) => !x.commutes?.length && x.location).forEach(async (x) => {
        try {
          const commutes = (await Promise.all(pl.map(async (p) => {
            const res = await fetch('/api/journey', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from: { lat: x.location.lat, lng: x.location.lng }, q: p.where || p.label }) });
            if (!res.ok) return null;
            const j = await res.json();
            return { ...j, label: p.label, color: p.color };
          }))).filter(Boolean);
          if (!commutes.length) return;
          setHistory((prev) => { const nh = prev.map((y) => (y.id === x.id ? withCommutes(y, commutes) : y)); save('doorstep:history', nh); return nh; });
          setResult((cur) => (cur?.id === x.id ? withCommutes(cur, commutes) : cur));
        } catch {}
      });
    }
    // Backfill real crime data for flats checked before Safety existed.
    h.filter((x) => !x.crime && x.location).forEach(async (x) => {
      try {
        const res = await fetch('/api/crime', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lat: x.location.lat, lng: x.location.lng }) });
        if (!res.ok) return;
        const crime = await res.json();
        setHistory((prev) => { const nh = prev.map((y) => (y.id === x.id ? withCrime(y, crime) : y)); save('doorstep:history', nh); return nh; });
        setResult((cur) => (cur?.id === x.id ? withCrime(cur, crime) : cur));
      } catch {}
    });
  }, []);
  useEffect(() => {
    if (!busy) return;
    setStep(0);
    const t = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 2300);
    return () => clearInterval(t);
  }, [busy]);

  const updatePlaces = (p) => { setPlaces(p); save('doorstep:places', p); };

  async function addPlace(e) {
    e.preventDefault();
    setPlaceErr('');
    if (!where.trim()) return;
    setAddingPlace(true);
    try {
      const r = await fetch('/api/geocode', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q: where }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      const p = { id: Math.random().toString(36).slice(2), label: label.trim() || where.trim(), where: where.trim(), lat: j.lat, lng: j.lng, color: colorFor(places.length) };
      updatePlaces([...places, p].slice(0, 4));
      setLabel(''); setWhere('');
    } catch (e) { setPlaceErr(e.message || 'Couldn’t find that'); }
    setAddingPlace(false);
  }

  async function pickFile(file) {
    if (!file || !file.type.startsWith('image/')) return;
    try { setImage(await resizeImage(file)); setErr(''); } catch { setErr('Couldn’t read that image.'); }
  }

  async function check(e, override, placesOverride) {
    e?.preventDefault();
    const text = override ?? input;
    if (!text.trim() && !image) return setErr('Paste a listing link or text, or add a screenshot.');
    setBusy(true); setErr(''); setResult(null); setCopied(false);
    try {
      const r = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, image: override ? null : image && { data: image.data, type: image.type }, places: (placesOverride || places).map(({ label, lat, lng, color }) => ({ label, lat, lng, color })) }),
      });
      let j = await r.json();
      if (!r.ok) throw new Error(j.error || 'Something went wrong');
      j._v = 2;
      j = rescore(j);
      setResult(j);
      const h = [j, ...history.filter((x) => x.id !== j.id)].slice(0, 8);
      setHistory(h); save('doorstep:history', h);
    } catch (e) { setErr(e.message); }
    setBusy(false);
  }

  function trySample() {
    const pl = places.length ? places : SAMPLE_PLACES;
    if (!places.length) updatePlaces(SAMPLE_PLACES);
    setInput(SAMPLE_LISTING);
    setImage(null);
    check(null, SAMPLE_LISTING, pl);
  }

  const mapPeople = useMemo(
    () => [
      ...places.map((p) => ({ id: p.id, name: p.label, lat: p.lat, lng: p.lng, color: p.color })),
      ...((result?.extras || []).map((x, i) => ({ id: `x${i}`, name: x.label, lat: x.to.lat, lng: x.to.lng, color: x.color }))),
    ],
    [places, result]
  );

  function addJourney(j) {
    setResult((r) => {
      if (!r) return r;
      const extras = [...(r.extras || []), { ...j, color: colorFor(4 + (r.extras || []).length) }];
      const next = { ...r, extras };
      setHistory((h) => { const nh = h.map((x) => (x.id === r.id ? next : x)); save('doorstep:history', nh); return nh; });
      return next;
    });
  }
  const mapResult = useMemo(
    () =>
      result && {
        computedAt: result.computedAt + result.id,
        venue: { lat: result.location.lat, lng: result.location.lng, name: totalRent(result.listing) ? `${money(totalRent(result.listing))} pcm` : 'This flat' },
        pois: (result.supermarkets || []).map((m) => ({ name: `${m.name} · ${m.walk}m`, lat: m.lat, lng: m.lng })),
        routes: [...(result.commutes || []), ...(result.extras || [])]
          .filter((c) => c.path?.length > 1)
          .map((c) => {
            const path = [...c.path].reverse(); // flow from your place into the flat
            const d = [0];
            for (let i = 1; i < path.length; i++) d.push(d[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
            const total = d[d.length - 1] || 1;
            return { label: c.label, color: c.color, path, ts: d.map((x) => (x / total) * 1000) };
          }),
      },
    [result]
  );
  const status = busy ? 'solving' : result ? 'done' : 'idle';

  return (
    <main className="host">
      <CityMap participants={mapPeople} result={mapResult} status={status} mode="host" orbit={autoOrbit && view === 'street'} view={view} light={light} />

      <section className={`panel glass ${cinema ? 'hidden' : ''}`}>
        <div>
          <div className="brand hud-brand">DOORSTEP</div>
          <div className="muted small" style={{ letterSpacing: '.04em' }}>Know the flat before you view it</div>
        </div>

        <div className="scroll-area">
          <div className="section-title">Places you go</div>
          {places.map((p) => (
            <div className="person" key={p.id}>
              <span className="swatch" style={{ background: p.color, color: p.color }} />
              <span>{p.label}</span>
              <span className="where">{p.where}</span>
              <button className="x" aria-label={`Remove ${p.label}`} onClick={() => updatePlaces(places.filter((x) => x.id !== p.id))}>×</button>
            </div>
          ))}
          {places.length < 4 && (
            <form className="place-form" onSubmit={addPlace}>
              <input className="input sm" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Uni" />
              <input className="input sm" value={where} onChange={(e) => setWhere(e.target.value)} placeholder="UCL or WC1E 6BT" />
              <button className="btn sm" disabled={addingPlace}>{addingPlace ? '…' : 'Add'}</button>
            </form>
          )}
          {placeErr && <div className="error">{placeErr}</div>}
          {!places.length && <button className="linkish" onClick={() => updatePlaces(SAMPLE_PLACES)}>Use sample places</button>}

          <div className="section-title" style={{ marginTop: 18 }}>Check a flat</div>
          <form onSubmit={check}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); pickFile(e.dataTransfer.files?.[0]); }}>
            <textarea
              className="input listing"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onPaste={(e) => { const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith('image/')); if (f) { e.preventDefault(); pickFile(f); } }}
              placeholder="Paste a Rightmove, Zoopla or SpareRoom link, or the listing text. You can paste a screenshot too."
            />
            {image ? (
              <div className="shot">
                <img src={image.preview} alt="Listing screenshot" />
                <button type="button" className="x" onClick={() => setImage(null)} aria-label="Remove screenshot">×</button>
              </div>
            ) : (
              <button type="button" className="btn ghost sm" style={{ width: '100%', marginBottom: 10 }} onClick={() => fileRef.current?.click()}>
                Upload a screenshot
              </button>
            )}
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => pickFile(e.target.files?.[0])} />
            <button className="btn big" disabled={busy}>{busy ? 'Checking…' : 'Check this flat →'}</button>
            {err && <div className="error">{err}</div>}
          </form>
          <button className="linkish" onClick={trySample} disabled={busy}>Try a sample listing</button>

          {history.length > 0 && (
            <>
              <div className="section-title" style={{ marginTop: 18 }}>Flats you’ve checked</div>
              {history.length >= 2 && (
                <button className="btn sm compare-btn" disabled={picked.length !== 2}
                  onClick={() => setCompare({ a: history.find((x) => x.id === picked[0]), b: history.find((x) => x.id === picked[1]) })}>
                  {picked.length === 2 ? 'Compare these 2 →' : `Tick 2 flats to compare (${picked.length}/2)`}
                </button>
              )}
              {history.map((h) => (
                <div className="hist-row" key={h.id}>
                <input type="checkbox" className="pick" aria-label="Select to compare" checked={picked.includes(h.id)}
                  onChange={() => setPicked((p) => (p.includes(h.id) ? p.filter((x) => x !== h.id) : [...p, h.id].slice(-2)))} />
                <button className={`hist ${result?.id === h.id ? 'on' : ''}`} onClick={() => { setResult(rescore(migrate(h))); setErr(''); }}>
                  <span className={`score-chip s${Math.round((h.scores?.overall ?? h.analysis?.score ?? 5) / 3.4)}`}>{h.scores?.overall ?? h.analysis?.score ?? '–'}</span>
                  <span className="hist-main">
                    <b>{rentTitle(h.listing)} <span className="muted small" style={{ fontWeight: 400 }}>{rentSub(h.listing)}</span></b>
                    <span className="muted small">{[h.listing?.bedrooms && `${h.listing.bedrooms} bed`, h.location?.ward || h.location?.borough].filter(Boolean).join(' · ')}</span>
                  </span>
                </button>
                </div>
              ))}
            </>
          )}
        </div>
      </section>

      {busy && (
        <div className="thinking glass">
          <div className="spinner" />
          <span>{STEPS[step]}</span>
        </div>
      )}

      {result && !busy && !cinema && <Report r={result} copied={copied} setCopied={setCopied} onClose={() => setResult(null)} onJourney={addJourney} />}

      {result && !busy && (
        <div className="hud">
          <div className="hud-chip"><span>Score</span><b>{result.scores?.overall ?? result.analysis?.score ?? '–'}<i>/10</i></b></div>
          <div className="hud-chip"><span>Rent / month</span><b>{money(totalRent(result.listing)) || '—'}</b></div>
          {result.scores?.parts?.find((p) => p.key === 'safety')?.score != null && (
            <div className="hud-chip"><span>Safety</span><b>{result.scores.parts.find((p) => p.key === 'safety').score.toFixed(1)}<i>/10</i></b></div>
          )}
          {result.commutes?.length > 0 && (
            <div className="hud-chip"><span>Longest commute</span><b>{Math.max(...result.commutes.map((c) => c.minutes))}<i> min</i></b></div>
          )}
          <div className="hud-chip"><span>Red flags</span><b className={result.analysis?.red_flags?.length ? 'warn' : ''}>{result.analysis?.red_flags?.length ?? 0}</b></div>
        </div>
      )}

      {compare && <Compare a={compare.a} b={compare.b} onClose={() => setCompare(null)} />}

      <div className="controlbar glass">
        <div className="seg">
          <button className={view === 'overview' ? 'on' : ''} onClick={() => setView('overview')}>Overview</button>
          <button className={view === 'street' ? 'on' : ''} onClick={() => setView('street')}>3D Street</button>
        </div>
        <span className="ctl-div" />
        <button className="ctl" onClick={() => setLight({ dusk: 'night', night: 'day', day: 'dusk' }[light])}>
          {{ dusk: '🌆 Dusk', night: '🌙 Night', day: '☀️ Day' }[light]}
        </button>
        <button className="ctl" onClick={() => setAutoOrbit(!autoOrbit)}>Orbit: {autoOrbit ? 'on' : 'off'}</button>
        {result && (
          <a className="ctl" target="_blank" rel="noreferrer"
            href={`https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${result.location.lat},${result.location.lng}`}>
            Street View ↗
          </a>
        )}
        <span className="ctl-div" />
        <button className="ctl" onClick={() => setCinema(!cinema)}>{cinema ? 'Show panels' : 'Cinema'}</button>
      </div>
    </main>
  );
}

function ScoreRing({ score }) {
  const s = Math.max(0, Math.min(10, score || 0));
  const C = 2 * Math.PI * 26;
  const color = s >= 7.5 ? '#06D6A0' : s >= 5 ? '#FFD166' : '#FF5D73';
  return (
    <svg width="68" height="68" viewBox="0 0 68 68" className="ring">
      <circle cx="34" cy="34" r="26" fill="none" stroke="rgba(20,20,40,.1)" strokeWidth="7" />
      <circle cx="34" cy="34" r="26" fill="none" stroke={color} strokeWidth="7" strokeLinecap="round"
        strokeDasharray={`${(C * s) / 10} ${C}`} transform="rotate(-90 34 34)" className="ring-arc" />
      <text x="34" y="40" textAnchor="middle" fontSize="20" fontWeight="700" fill="#1d1b2e">{s}</text>
    </svg>
  );
}

function Report({ r, copied, setCopied, onClose, onJourney }) {
  const L = r.listing || {};
  const A = r.analysis || {};
  const maxMin = Math.max(...r.commutes.map((c) => c.minutes), 1);
  const priceClass = { 'Good value': 'good', Fair: 'ok', 'Above average': 'warn', Pricey: 'bad' }[A.price_check?.label] || 'ok';

  async function copyQuestions() {
    try { await navigator.clipboard.writeText((A.questions || []).map((q, i) => `${i + 1}. ${q}`).join('\n')); setCopied(true); } catch {}
  }

  return (
    <aside className="result glass report">
      <button className="x close" onClick={onClose} aria-label="Close">×</button>
      {r.image && <img className="hero-img" src={r.image} alt="" />}
      <div className="report-head">
        <ScoreRing score={r.scores?.overall ?? A.score} />
        <div>
          <div className="kicker">{A.verdict}</div>
          <h3>{rentTitle(L)}</h3>
          <div className="muted small">{rentSub(L)}{L.price_text ? ` · listed as ${L.price_text}` : ''}</div>
          <div className="meta">
            {[L.bedrooms && `${L.bedrooms} bed`, L.bathrooms && `${L.bathrooms} bath`, L.property_type, L.furnished].filter(Boolean).join(' · ')}
          </div>
        </div>
      </div>
      <div className="addr">
        📍 {L.address || 'Address not given'}
        {r.location.precision === 'area' && <span className="muted small"> (approximate: listing only gives the area)</span>}
      </div>
      <div className="block c-cream"><div className="section-title">The verdict <ScoreBadge s={r.scores?.overall ?? A.score} title="Overall" /></div><p className="reason" style={{ margin: 0 }}>{A.summary}</p></div>

      {r.scores?.parts && (
        <div className="block c-lilac">
          <div className="section-title">How it scores <ScoreBadge s={r.scores?.overall} title="Overall" /></div>
          {r.scores.parts.map((p) => (
            <div className="part" key={p.key}>
              <div className="part-top">
                <b>{p.label}</b>
                <span className="muted small">{Math.round(p.weight * 100)}%</span>
                {p.estimated && <span className="est">est.</span>}
                <span className="part-score">{p.score != null ? p.score.toFixed(1) : '—'}</span>
              </div>
              <div className="bar"><i style={{ width: `${(p.score ?? 0) * 10}%`, background: p.score == null ? 'transparent' : p.score >= 7.5 ? '#06D6A0' : p.score >= 5 ? '#FFD166' : '#FF5D73' }} /></div>
              <div className="muted small">{p.reason}</div>
            </div>
          ))}
          <div className="muted small" style={{ marginTop: 4 }}>Area rents: {r.scores.anchorSource}</div>
        </div>
      )}

      {r.commutes.length > 0 && (
        <div className="block c-sky">
          <div className="section-title">Your commutes <span className="muted small">· weekday, arriving 8:45</span> <ScoreBadge s={partScore(r, 'commute')} title="Proximity" /></div>
          {r.commutes.map((c, i) => <TripRow key={c.label} c={c} i={i} maxMin={maxMin} />)}
          {A.commute_take && <p className="muted small" style={{ margin: '6px 0 0' }}>{A.commute_take}</p>}
        </div>
      )}

      <JourneyCheck r={r} onJourney={onJourney} maxMin={maxMin} />

      {r.stations?.length > 0 && (
        <div className="block c-periwinkle">
          <div className="section-title">Nearest stations <ScoreBadge s={partScore(r, 'transport')} title="Transport links" /></div>
          {r.stations.map((s) => (
            <div className="station" key={s.name}><b>{s.name}</b><span className="muted small">{s.walk} min walk · {s.lines.join(', ')}</span></div>
          ))}
        </div>
      )}

      {r.crime && (
        <div className="block c-peach">
          <div className="section-title">Crime nearby <span className="muted small">· police.uk</span> <ScoreBadge s={partScore(r, 'safety')} title="Safety" /></div>
          <div className="crime-row">
            <div className="stat"><b>{r.crime.total.toLocaleString('en-GB')}</b><span>crimes within {r.crime.radius}{r.crime.month ? `, ${new Date(r.crime.month + '-01').toLocaleString('en-GB', { month: 'short', year: 'numeric' })}` : ''}</span></div>
            <div className="stat"><b>{r.crime.violent.toLocaleString('en-GB')}</b><span>violence, robbery, weapons</span></div>
          </div>
          {r.crime.top.map((t) => (
            <div className="station" key={t.name}><b>{t.name}</b><span className="muted small">{t.count.toLocaleString('en-GB')} reports</span></div>
          ))}
          <div className="muted small" style={{ marginTop: 4 }}>Busy commercial areas show higher counts because of footfall.</div>
        </div>
      )}

      {r.supermarkets !== undefined && (
        <div className="block c-mint">
          <div className="section-title">Nearest supermarkets <ScoreBadge s={shopScore(r.supermarkets)} title="Shops nearby" /></div>
          {r.supermarkets == null ? <div className="muted small">Couldn’t load shop data just now.</div> : r.supermarkets.length ? r.supermarkets.map((m) => (
            <div className="station shop" key={m.name + m.lat}>
              <span className="shop-dot" />
              <b>{m.name}</b>
              <span className="muted small">{m.walk} min walk{m.big ? ' · big shop' : ''}</span>
            </div>
          )) : <div className="muted small">None found within a 15-minute walk.</div>}
        </div>
      )}

      {A.price_check && (
        <div className={`price ${priceClass}`}>
          <div className="section-title">Price check <ScoreBadge s={partScore(r, 'value')} title="Value for area" /></div>
          <b>{A.price_check.label}</b>
          <span>{A.price_check.detail}</span>
        </div>
      )}

      {A.red_flags?.length > 0 && (
        <div className="block c-rose">
          <div className="section-title">Red flags <ScoreBadge s={partScore(r, 'listing') ?? flagScore(A.red_flags.length)} title="Listing & terms" /></div>
          {A.red_flags.map((f) => (
            <div className="flag bad" key={f.title}><b>{f.title}</b><span>{f.detail}</span></div>
          ))}
        </div>
      )}
      {A.good_signs?.length > 0 && (
        <div className="block c-green">
          <div className="section-title">Good signs <ScoreBadge s={clamp10(5 + A.good_signs.length * 1.7)} title="Positives" /></div>
          {A.good_signs.map((f) => (
            <div className="flag good" key={f.title}><b>{f.title}</b><span>{f.detail}</span></div>
          ))}
        </div>
      )}
      {A.questions?.length > 0 && (
        <div className="block c-butter">
          <div className="section-title" style={{ display: 'flex', justifyContent: 'space-between' }}>
            Ask at the viewing
            <button className="linkish" style={{ margin: 0 }} onClick={copyQuestions}>{copied ? 'Copied ✓' : 'Copy'}</button>
          </div>
          <ol className="qs">{A.questions.map((q) => <li key={q}>{q}</li>)}</ol>
        </div>
      )}

      <div className="badges">
        <span className="badge">Live TfL journeys</span>
        <span className="badge">Read by Claude</span>
        {r.location.borough && <span className="badge">{r.location.borough}</span>}
        {r.sourceUrl && <a className="badge" href={r.sourceUrl} target="_blank" rel="noreferrer">Open listing ↗</a>}
      </div>
      <p className="muted small" style={{ marginTop: 10 }}>Price comparison is an AI estimate. Check anything important with the agent.</p>
    </aside>
  );
}

function TripRow({ c, i, maxMin }) {
  return (
    <div className="commute">
      <span className="swatch" style={{ background: c.color, color: c.color }} />
      <div className="c-main">
        <div className="c-top"><b>{c.label}</b><span className="c-min">{c.minutes} min <ScoreBadge s={tripScore(c)} title="Journey score" /></span></div>
        <div className="bar"><i style={{ width: `${Math.min(100, (c.minutes / maxMin) * 100)}%`, background: c.color, animationDelay: `${i * 80}ms` }} /></div>
        <div className="muted small">{c.route}{c.fare ? ` · £${c.fare.toFixed(2)}` : ''}{c.source === 'estimate' ? ' (TfL unavailable, estimate)' : ''}</div>
        {Number.isFinite(c.walkMinutes) && c.walkMinutes + 3 < c.minutes && <div className="hint-fast">Walking is quicker: {c.walkMinutes} min</div>}
        {!(Number.isFinite(c.walkMinutes) && c.walkMinutes + 3 < c.minutes) && Number.isFinite(c.cycleMinutes) && c.cycleMinutes + 5 < c.minutes && <div className="hint-fast">Cycling is quicker: {c.cycleMinutes} min</div>}
        <div className="modes">
          <span className="mode">🚇 {c.minutes}m</span>
          {Number.isFinite(c.walkMinutes) && <span className={`mode ${c.walkMinutes <= c.minutes ? 'best' : ''}`}>🚶 {c.walkMinutes}m</span>}
          {Number.isFinite(c.cycleMinutes) && <span className={`mode ${c.cycleMinutes < c.minutes ? 'best' : ''}`}>🚲 {c.cycleMinutes}m</span>}
        </div>
      </div>
    </div>
  );
}

function JourneyCheck({ r, onJourney, maxMin }) {
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function go(e) {
    e.preventDefault();
    if (!q.trim()) return;
    setBusy(true); setErr('');
    try {
      const res = await fetch('/api/journey', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from: { lat: r.location.lat, lng: r.location.lng }, q }) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error);
      onJourney(j); setQ('');
    } catch (e) { setErr(e.message || 'Couldn’t work that out'); }
    setBusy(false);
  }
  return (
    <div className="block c-aqua">
      <div className="section-title">How long to…?</div>
      {(r.extras || []).map((x, i) => <TripRow key={x.label + i} c={x} i={i} maxMin={Math.max(maxMin, x.minutes)} />)}
      <form className="journey-form" onSubmit={go}>
        <input className="input sm" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Any address, station or postcode" />
        <button className="btn sm" disabled={busy}>{busy ? '…' : 'Go'}</button>
      </form>
      {err && <div className="error">{err}</div>}
    </div>
  );
}

function Compare({ a, b, onClose }) {
  const [ai, setAi] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let live = true;
    fetch('/api/compare', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ a, b }) })
      .then((r) => r.json().then((j) => (r.ok ? j : Promise.reject(new Error(j.error)))))
      .then((j) => live && setAi(j))
      .catch((e) => live && setErr(e.message || 'Comparison failed'));
    return () => { live = false; };
  }, [a, b]);

  const part = (r, k) => r.scores?.parts?.find((p) => p.key === k)?.score;
  const longest = (r) => (r.commutes?.length ? Math.max(...r.commutes.map((c) => c.minutes)) : null);
  const rows = [
    ['Overall', (r) => r.scores?.overall, 'high', (v) => `${v}/10`],
    ['Rent (total / month)', (r) => totalRent(r.listing), 'low', (v) => `£${Math.round(v).toLocaleString('en-GB')}`],
    ['Per room', (r) => r.listing?.per_room_pcm, 'low', (v) => `£${Math.round(v).toLocaleString('en-GB')}`],
    ['Proximity', (r) => part(r, 'commute'), 'high', (v) => v.toFixed(1)],
    ['Value for area', (r) => part(r, 'value'), 'high', (v) => v.toFixed(1)],
    ['Safety', (r) => part(r, 'safety'), 'high', (v) => v.toFixed(1)],
    ['Transport links', (r) => part(r, 'transport'), 'high', (v) => v.toFixed(1)],
    ['Listing & terms', (r) => part(r, 'listing'), 'high', (v) => v.toFixed(1)],
    ['Longest commute', longest, 'low', (v) => `${v} min`],
    ['Crimes nearby', (r) => r.crime?.total, 'low', (v) => v.toLocaleString('en-GB')],
    ['Nearest shop', (r) => r.supermarkets?.[0]?.walk, 'low', (v) => `${v} min walk`],
  ];
  const title = (r) => rentTitle(r.listing);
  const sub = (r) => [r.listing?.bedrooms && `${r.listing.bedrooms} bed`, r.location?.ward || r.location?.borough].filter(Boolean).join(' · ');

  return (
    <div className="compare-wrap" onClick={onClose}>
      <div className="compare glass" onClick={(e) => e.stopPropagation()}>
        <button className="x close" onClick={onClose} aria-label="Close">×</button>
        <div className="section-title">Head to head</div>
        <h3 className="cmp-head">{ai?.headline || 'Comparing…'}</h3>

        <div className="cmp-grid">
          <div />
          {[a, b].map((r, i) => (
            <div key={i} className={`cmp-col-head ${ai?.winner === (i ? 'B' : 'A') ? 'win' : ''}`}>
              <span className="cmp-tag">{i ? 'B' : 'A'}</span>
              <b>{title(r)}</b>
              <span className="muted small">{sub(r)}</span>
              {ai?.winner === (i ? 'B' : 'A') && <span className="win-badge">Pick</span>}
            </div>
          ))}
          {rows.map(([label, get, better, fmt]) => {
            const va = get(a), vb = get(b);
            const best = va == null || vb == null || va === vb ? null : (better === 'high' ? va > vb : va < vb) ? 0 : 1;
            return [
              <div key={label} className="cmp-label muted small">{label}</div>,
              ...[va, vb].map((v, i) => (
                <div key={label + i} className={`cmp-cell ${best === i ? 'best' : ''}`}>{v == null ? '—' : fmt(v)}</div>
              )),
            ];
          })}
        </div>

        {err && <div className="error">{err}</div>}
        {!ai && !err && <div className="muted small" style={{ marginTop: 12 }}><span className="spinner inline" /> Claude is weighing them up…</div>}
        {ai && (
          <>
            <p className="reason" style={{ marginTop: 16 }}>{ai.verdict}</p>
            <div className="cmp-pc">
              {[['A', ai.pros_a, ai.cons_a], ['B', ai.pros_b, ai.cons_b]].map(([k, pros, cons]) => (
                <div key={k}>
                  <div className="section-title">Flat {k}</div>
                  {(pros || []).map((t) => <div className="flag good" key={t}><span>+ {t}</span></div>)}
                  {(cons || []).map((t) => <div className="flag bad" key={t}><span>− {t}</span></div>)}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
