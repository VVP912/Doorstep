// TfL Unified API: weekday-morning commutes and nearest stations.
const key = () => (process.env.TFL_APP_KEY ? `app_key=${encodeURIComponent(process.env.TFL_APP_KEY)}` : '');

function nextWeekday() {
  const d = new Date();
  do d.setDate(d.getDate() + 1); while (d.getDay() === 0 || d.getDay() === 6);
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}

// Commute arriving 8:45 on the next weekday.
export async function commute(from, to, mode = 'transit') {
  const modeParam = mode === 'walking' ? '&mode=walking' : mode === 'cycle' ? '&mode=cycle&cyclePreference=AllTheWay' : '';
  const url =
    `https://api.tfl.gov.uk/Journey/JourneyResults/${from.lat.toFixed(5)},${from.lng.toFixed(5)}/to/${to.lat.toFixed(5)},${to.lng.toFixed(5)}` +
    `?date=${nextWeekday()}&time=0845&timeIs=Arriving&journeyPreference=leasttime${modeParam}&${key()}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(9000), cache: 'no-store' });
    if (!res.ok) return null;
    const data = await res.json();
    const j = (data.journeys || []).sort((a, b) => a.duration - b.duration)[0];
    if (!j) return null;
    const parts = j.legs
      .filter((l) => l.mode?.id !== 'walking')
      .map((l) => {
        const line = l.routeOptions?.[0]?.name || '';
        switch (l.mode?.id) {
          case 'tube': return line;
          case 'bus': return `Bus ${line}`;
          case 'overground': return line ? `Overground (${line})` : 'Overground';
          case 'elizabeth-line': return 'Elizabeth line';
          case 'dlr': return 'DLR';
          case 'national-rail': return line || 'Rail';
          default: return line || l.mode?.name;
        }
      })
      .filter(Boolean);
    // Real route geometry (TfL gives [lat, lon] pairs per leg) → [lng, lat], downsampled
    let path = [];
    for (const l of j.legs) {
      try {
        const pts = JSON.parse(l.path?.lineString || '[]');
        for (const [la, lo] of pts) path.push([lo, la]);
      } catch {}
    }
    if (path.length > 400) {
      const step = Math.ceil(path.length / 400);
      path = path.filter((_, i) => i % step === 0 || i === path.length - 1);
    }
    return {
      path: path.length > 1 ? path : null,
      minutes: j.duration,
      route: parts.length ? parts.join(' → ') : 'Walk',
      fare: j.fare?.totalCost ? j.fare.totalCost / 100 : null,
    };
  } catch {
    return null;
  }
}

export async function nearestStations(lat, lng) {
  const url =
    `https://api.tfl.gov.uk/StopPoint?lat=${lat}&lon=${lng}&stopTypes=NaptanMetroStation,NaptanRailStation&radius=1500` +
    `&modes=tube,overground,elizabeth-line,dlr,national-rail&${key()}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(9000), cache: 'no-store' });
    if (!res.ok) return [];
    const data = await res.json();
    const seen = new Set();
    return (data.stopPoints || [])
      .sort((a, b) => a.distance - b.distance)
      .filter((s) => {
        const n = s.commonName.replace(/ (Underground|Rail|DLR|Overground)? ?Station$/i, '');
        if (seen.has(n)) return false;
        seen.add(n);
        s._name = n;
        return true;
      })
      .slice(0, 3)
      .map((s) => ({
        name: s._name,
        walk: Math.max(1, Math.round(s.distance / 80)),
        lines: [...new Set((s.lines || []).map((l) => l.name))].filter((n) => !/^\d+$/.test(n)).slice(0, 4),
      }));
  } catch {
    return [];
  }
}

// Public transport + walking + cycling, in parallel.
export async function travelOptions(from, to) {
  const [transit, walk, cycle] = await Promise.all([
    commute(from, to),
    commute(from, to, 'walking'),
    commute(from, to, 'cycle'),
  ]);
  const km = (() => { const r = Math.PI / 180, dLa = (to.lat - from.lat) * r, dLo = (to.lng - from.lng) * r;
    const h = Math.sin(dLa / 2) ** 2 + Math.cos(from.lat * r) * Math.cos(to.lat * r) * Math.sin(dLo / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); })();
  return {
    transit,
    walkMinutes: walk?.minutes ?? (km < 6 ? Math.round(km * 1.3 * 12) : null), // fallback: street detour ×1.3 at 5 km/h
    cycleMinutes: cycle?.minutes ?? null,
    walkPath: walk?.path ?? null,
  };
}
