'use client';
import { useEffect, useRef, useState } from 'react';
import { Deck, FlyToInterpolator, WebMercatorViewport } from '@deck.gl/core';
import { Tile3DLayer } from '@deck.gl/geo-layers';
import { buildLayers } from './mapLayers';

// Google Photorealistic 3D Tiles: real photographed 3D London at every zoom.
const TILESET_URL = 'https://tile.googleapis.com/v1/3dtiles/root.json';

const START = {
  ambient: { longitude: -0.0835, latitude: 51.5085, zoom: 15.4, pitch: 65, bearing: -30 }, // the City + Shard
  host: { longitude: -0.11, latitude: 51.51, zoom: 12.2, pitch: 58, bearing: -17 },
  mini: { longitude: -0.11, latitude: 51.51, zoom: 11.6, pitch: 50, bearing: -17 },
};

function padding(mode, w) {
  if (w < 900 || mode !== 'host') return { top: 70, bottom: 70, left: 50, right: 50 };
  return { top: 90, bottom: 140, left: 440, right: 460 };
}

export default function PhotoCityMap({ participants = [], result = null, status = 'gathering', mode = 'host', highlightId = null, orbit = false }) {
  const containerRef = useRef(null);
  const deckRef = useRef(null);
  const vsRef = useRef({ ...START[mode] });
  const propsRef = useRef({});
  const [credits, setCredits] = useState('');
  const anim = useRef({ seen: new Map(), arcStart: null, resultKey: undefined, timers: [], busyCamera: false, transUntil: 0 });

  propsRef.current = { participants, result, status, mode, highlightId, orbit };

  const setView = (vs) => {
    vsRef.current = vs;
    deckRef.current?.setProps({ viewState: vs });
  };
  const fly = (target, ms = 1500) => {
    anim.current.transUntil = performance.now() + ms + 60;
    setView({ ...vsRef.current, ...target, transitionDuration: ms, transitionInterpolator: new FlyToInterpolator({ curve: 1.6 }) });
  };
  const fit = (points, ms, { pitch = 58, maxZoom = 14.2 } = {}) => {
    const el = containerRef.current;
    if (!el || !points.length) return;
    if (points.length === 1) return fly({ longitude: points[0][0], latitude: points[0][1], zoom: 14, pitch }, ms);
    const lngs = points.map((p) => p[0]);
    const lats = points.map((p) => p[1]);
    try {
      const vp = new WebMercatorViewport({ width: el.clientWidth, height: el.clientHeight });
      const f = vp.fitBounds(
        [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]],
        { padding: padding(mode, el.clientWidth) }
      );
      // +0.4 zoom compensates for the tilt pushing the far edge back
      fly({ longitude: f.longitude, latitude: f.latitude, zoom: Math.min(maxZoom, f.zoom + 0.4), pitch }, ms);
    } catch {}
  };

  // ---------------------------------------------------------------- init --
  useEffect(() => {
    const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY;
    const tiles = new Tile3DLayer({
      id: 'google-3d-tiles',
      data: TILESET_URL,
      loadOptions: { fetch: { headers: { 'X-GOOG-API-KEY': key } } },
      operation: 'draw',
      onTilesetLoad: (tileset) => {
        // Google requires showing the data attributions for visible tiles.
        tileset.options.onTraversalComplete = (selected) => {
          const set = new Set();
          selected.forEach((t) => {
            const c = t.content?.gltf?.asset?.copyright;
            if (c) c.split(';').forEach((x) => set.add(x.trim()));
          });
          setCredits([...set].filter(Boolean).join('; '));
          return selected;
        };
      },
      onTileError: (e) => console.warn('3D tile error', e),
    });

    const deck = new Deck({
      parent: containerRef.current,
      viewState: vsRef.current,
      controller: mode === 'ambient' ? false : { dragRotate: true, touchRotate: true, maxPitch: 80 },
      onViewStateChange: ({ viewState, interactionState }) => {
        if (interactionState && (interactionState.isDragging || interactionState.isZooming || interactionState.isPanning || interactionState.isRotating)) {
          anim.current.transUntil = performance.now() + 1500;
        }
        vsRef.current = viewState;
        deck.setProps({ viewState });
      },
      layers: [tiles],
    });
    deckRef.current = deck;

    let raf;
    const tick = (now) => {
      raf = requestAnimationFrame(tick);
      const p = propsRef.current;
      const a = anim.current;
      const speed = p.mode === 'ambient' ? 0.05 : a.busyCamera ? 0 : p.status === 'solving' ? 0.14 : p.status === 'idle' ? 0.04 : p.status === 'done' && p.orbit ? 0.06 : 0;
      if (speed && now > a.transUntil) {
        const { transitionDuration, transitionInterpolator, ...rest } = vsRef.current;
        setView({ ...rest, bearing: rest.bearing + speed });
      }
      deck.setProps({ layers: [tiles, ...buildLayers(now, p, a, true)] });
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      anim.current.timers.forEach(clearTimeout);
      deck.finalize();
      deckRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ------------------------------------------- frame people as they join --
  const idsKey = participants.map((p) => p.id).join(',');
  useEffect(() => {
    if (mode === 'ambient' || result || status === 'solving') return;
    const t = setTimeout(() => fit(participants.map((p) => [p.lng, p.lat]), 1700), 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey, mode, !!result, status]);

  // --------------------------------------------- the big reveal sequence --
  const resultKey = result?.computedAt || null;
  useEffect(() => {
    const a = anim.current;
    if (!result?.venue) {
      a.resultKey = resultKey;
      a.arcStart = null;
      return;
    }
    const firstRender = a.resultKey === undefined;
    if (a.resultKey === resultKey) return;
    a.resultKey = resultKey;
    a.timers.forEach(clearTimeout);
    a.timers = [];
    const venue = { longitude: result.venue.lng, latitude: result.venue.lat };

    if (firstRender) {
      a.arcStart = -1e9;
      setView({ ...vsRef.current, ...venue, zoom: mode === 'mini' ? 14.5 : 16.2, pitch: 66, bearing: -30 });
      return;
    }

    a.arcStart = null;
    a.busyCamera = true;
    fit([...participants.map((p) => [p.lng, p.lat]), [venue.longitude, venue.latitude]], 1300, { pitch: 55 });
    a.timers.push(setTimeout(() => { a.arcStart = performance.now(); }, 1300));
    a.timers.push(
      setTimeout(() => {
        fly({ ...venue, zoom: mode === 'mini' ? 15 : 17.2, pitch: 70, bearing: vsRef.current.bearing + 40 }, 4500);
      }, 1300 + 2500)
    );
    a.timers.push(setTimeout(() => { a.busyCamera = false; }, 9000));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resultKey]);

  // While solving, frame the group and let the orbit run.
  useEffect(() => {
    if (status !== 'solving' || !participants.length) return;
    const n = participants.length;
    const mid = participants.reduce((s, p) => [s[0] + p.lng / n, s[1] + p.lat / n], [0, 0]);
    anim.current.busyCamera = true;
    fly({ longitude: mid[0], latitude: mid[1], zoom: 12.4, pitch: 62 }, 1200);
    const t = setTimeout(() => { anim.current.busyCamera = false; }, 1300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  return (
    <div className="city-map photo">
      <div ref={containerRef} style={{ position: 'absolute', inset: 0 }} />
      <div className="google-credit">
        <span className="google-logo">Google</span>
        {credits && <span>{credits}</span>}
      </div>
    </div>
  );
}
