import { ArcLayer, ColumnLayer, PathLayer, ScatterplotLayer, TextLayer } from '@deck.gl/layers';
import { TripsLayer } from '@deck.gl/geo-layers';
import { hexToRgb } from '@/lib/colors';

const GOLD = [255, 209, 102];
const FONT = 'Space Grotesk, Inter, system-ui, sans-serif';
const easeOutCubic = (x) => 1 - Math.pow(1 - x, 3);
const easeOutBack = (x) => {
  const c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};

// ------------------------------------------------------------- layers ----
// onTop: draw over 3D geometry (needed on photorealistic tiles, where the ground sits above z=0)
export function buildLayers(now, { participants, result, mode, highlightId }, a, onTop = false) {
  const P = onTop ? { parameters: { depthCompare: 'always', depthWriteEnabled: false } } : {};
  const people = participants.map((p, i) => {
    if (!a.seen.has(p.id)) a.seen.set(p.id, now);
    const age = now - a.seen.get(p.id);
    return {
      ...p,
      i,
      position: [p.lng, p.lat],
      rgb: hexToRgb(p.color),
      pop: easeOutBack(Math.min(1, age / 600)),
      fresh: Math.max(0, 1 - age / 2500),
    };
  });

  const layers = [];
  if (!people.length && !result) return layers;

  const venue = result?.venue ? [result.venue.lng, result.venue.lat] : null;
  let progress = 0;
  if (venue && a.arcStart != null) progress = easeOutCubic(Math.min(1, (now - a.arcStart) / 2200));
  const showNames = mode === 'host' || mode === 'mini';

  const routes = result?.routes || [];
  const routed = new Set(routes.map((r) => r.label));
  const t = a.arcStart != null ? now - a.arcStart : 0;

  // Real TfL routes: faint full path + bright animated trail flowing into the flat.
  if (venue && routes.length && a.arcStart != null) {
    const REVEAL = 2600;
    const cur = t < REVEAL ? (t / REVEAL) * 1000 : (((t - REVEAL) / 2400) * 1000) % 1500;
    layers.push(
      new PathLayer({
        ...P,
        id: 'route-glow',
        data: routes,
        getPath: (d) => d.path,
        getColor: (d) => [...hexToRgb(d.color), t < REVEAL ? 0 : 60],
        getWidth: 14,
        widthUnits: 'pixels',
        capRounded: true,
        jointRounded: true,
        updateTriggers: { getColor: t < REVEAL },
      }),
      new PathLayer({
        ...P,
        id: 'route-base',
        data: routes,
        getPath: (d) => d.path,
        getColor: (d) => [...hexToRgb(d.color), t < REVEAL ? 0 : 150],
        getWidth: 3,
        widthUnits: 'pixels',
        capRounded: true,
        jointRounded: true,
        updateTriggers: { getColor: t < REVEAL },
      }),
      new TripsLayer({
        ...P,
        id: 'route-trips',
        data: routes,
        getPath: (d) => d.path,
        getTimestamps: (d) => d.ts,
        getColor: (d) => hexToRgb(d.color),
        getWidth: 7,
        widthUnits: 'pixels',
        capRounded: true,
        jointRounded: true,
        fadeTrail: true,
        trailLength: t < REVEAL ? 1000 : 380,
        currentTime: cur,
      })
    );
  }

  // Light beam rising from the flat.
  if (venue && a.arcStart != null && progress > 0.6) {
    const rise = easeOutCubic(Math.min(1, Math.max(0, (t - 1400) / 1400)));
    layers.push(
      new ColumnLayer({
        ...P,
        id: 'beam-outer',
        data: [venue],
        getPosition: (d) => d,
        radius: 38,
        diskResolution: 32,
        extruded: true,
        getElevation: 420 * rise,
        getFillColor: [...GOLD, 45],
        material: false,
        updateTriggers: { getElevation: rise },
      }),
      new ColumnLayer({
        ...P,
        id: 'beam-core',
        data: [venue],
        getPosition: (d) => d,
        radius: 11,
        diskResolution: 24,
        extruded: true,
        getElevation: 460 * rise,
        getFillColor: [255, 236, 190, 200],
        material: false,
        updateTriggers: { getElevation: rise },
      })
    );
  }

  // Arcs (people without a real route): soft glow + bright core, growing toward the venue.
  const arcPeople = people.filter((d) => !routed.has(d.name));
  if (venue && progress > 0 && arcPeople.length) {
    const target = (d) => [
      d.position[0] + (venue[0] - d.position[0]) * progress,
      d.position[1] + (venue[1] - d.position[1]) * progress,
    ];
    layers.push(
      new ArcLayer({
        ...P,
        id: 'arc-glow',
        data: arcPeople,
        getSourcePosition: (d) => d.position,
        getTargetPosition: target,
        getSourceColor: (d) => [...d.rgb, 70],
        getTargetColor: [...GOLD, 70],
        getWidth: 12,
        widthUnits: 'pixels',
        getHeight: 0.55,
        updateTriggers: { getTargetPosition: progress },
      }),
      new ArcLayer({
        ...P,
        id: 'arc-core',
        data: arcPeople,
        getSourcePosition: (d) => d.position,
        getTargetPosition: target,
        getSourceColor: (d) => [...d.rgb, 255],
        getTargetColor: [...GOLD, 255],
        getWidth: 2.5,
        widthUnits: 'pixels',
        getHeight: 0.55,
        updateTriggers: { getTargetPosition: progress },
      })
    );
  }

  // People: pulsing halo + solid dot.
  layers.push(
    new ScatterplotLayer({
      ...P,
      id: 'halo',
      data: people,
      getPosition: (d) => d.position,
      getRadius: (d) => (16 + 5 * Math.sin(now / 420 + d.i) + 30 * d.fresh) * d.pop,
      radiusUnits: 'pixels',
      getFillColor: (d) => [...d.rgb, 45 + 80 * d.fresh],
      updateTriggers: { getRadius: now, getFillColor: now },
    }),
    new ScatterplotLayer({
      ...P,
      id: 'dot',
      data: people,
      getPosition: (d) => d.position,
      getRadius: (d) => (d.id === highlightId ? 9 : 6.5) * d.pop,
      radiusUnits: 'pixels',
      getFillColor: (d) => [...d.rgb, 255],
      stroked: true,
      getLineColor: [255, 255, 255, 230],
      lineWidthUnits: 'pixels',
      getLineWidth: (d) => (d.id === highlightId ? 3 : 1.5),
      updateTriggers: { getRadius: now },
    })
  );

  if (showNames && (mode === 'host' || people.length <= 12)) {
    layers.push(
      new TextLayer({
        ...P,
        id: 'names',
        data: people,
        getPosition: (d) => d.position,
        getText: (d) => (d.id === highlightId ? `${d.name} (you)` : d.name),
        getSize: 13,
        getColor: [255, 255, 255, 235],
        getPixelOffset: [0, -22],
        fontFamily: FONT,
        fontWeight: 600,
        characterSet: 'auto',
        background: true,
        getBackgroundColor: [12, 14, 28, 190],
        backgroundPadding: [6, 3],
      })
    );
  }

  // Nearby supermarkets (after the reveal lands).
  const pois = result?.pois || [];
  if (venue && pois.length && progress >= 0.98) {
    layers.push(
      new ScatterplotLayer({
        ...P,
        id: 'poi-dot',
        data: pois,
        getPosition: (d) => [d.lng, d.lat],
        radiusUnits: 'pixels',
        getRadius: 6,
        getFillColor: [6, 214, 160, 255],
        stroked: true,
        getLineColor: [255, 255, 255, 220],
        lineWidthUnits: 'pixels',
        getLineWidth: 1.5,
      }),
      new TextLayer({
        ...P,
        id: 'poi-name',
        data: pois,
        getPosition: (d) => [d.lng, d.lat],
        getText: (d) => `🛒 ${d.name}`,
        getSize: 12,
        getColor: [220, 255, 240, 240],
        getPixelOffset: [0, -16],
        fontFamily: FONT,
        fontWeight: 600,
        characterSet: 'auto',
        background: true,
        getBackgroundColor: [4, 40, 32, 200],
        backgroundPadding: [5, 2],
      })
    );
  }

  // Venue beacon once the arcs land.
  if (venue && progress >= 0.98) {
    const pulse = (now / 1400) % 1;
    layers.push(
      new ScatterplotLayer({
        ...P,
        id: 'venue-ring',
        data: [venue],
        getPosition: (d) => d,
        getRadius: 14 + pulse * 46,
        radiusUnits: 'pixels',
        getFillColor: [0, 0, 0, 0],
        stroked: true,
        getLineColor: [...GOLD, 255 * (1 - pulse)],
        getLineWidth: 2.5,
        lineWidthUnits: 'pixels',
        updateTriggers: { getRadius: now, getLineColor: now },
      }),
      new ScatterplotLayer({
        ...P,
        id: 'venue-dot',
        data: [venue],
        getPosition: (d) => d,
        getRadius: 11,
        radiusUnits: 'pixels',
        getFillColor: [...GOLD, 255],
        stroked: true,
        getLineColor: [255, 255, 255, 255],
        getLineWidth: 3,
        lineWidthUnits: 'pixels',
      }),
      new TextLayer({
        ...P,
        id: 'venue-name',
        data: [venue],
        getPosition: (d) => d,
        getText: () => result.venue.name,
        getSize: 17,
        getColor: [20, 16, 8, 255],
        getPixelOffset: [0, -32],
        fontFamily: FONT,
        fontWeight: 700,
        characterSet: 'auto',
        background: true,
        getBackgroundColor: [...GOLD, 245],
        backgroundPadding: [10, 6],
      })
    );
  }

  return layers;
}
