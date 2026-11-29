'use client';
import { useEffect, useRef } from 'react';
import mapboxgl from 'mapbox-gl';
import { MapboxOverlay } from '@deck.gl/mapbox';
import { buildLayers } from './mapLayers';

const LONDON = [-0.1, 51.513];

function padding(mode) {
  if (typeof window === 'undefined' || window.innerWidth < 900 || mode !== 'host') {
    return { top: 70, bottom: 70, left: 50, right: 50 };
  }
  return { top: 90, bottom: 140, left: 440, right: 460 };
}

/**
 * mode: 'ambient' (landing page, slow spin), 'host' (big screen), 'mini' (phone)
 */
export default function MapboxCityMap({ participants = [], result = null, status = 'gathering', mode = 'host', highlightId = null, orbit = false, view = 'street', light = 'dusk' }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const propsRef = useRef({});
  const anim = useRef({
    seen: new Map(),        // participant id -> first-seen time (pop-in animation)
    arcStart: null,         // when arcs started growing
    resultKey: undefined,   // computedAt of the result we've animated
    timers: [],
    busyCamera: false,
  });

  propsRef.current = { participants, result, status, mode, highlightId, orbit, view, light };

  // ---------------------------------------------------------------- init --
  useEffect(() => {
    const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
    if (!token) {
      console.warn('Missing NEXT_PUBLIC_MAPBOX_TOKEN');
      return;
    }
    mapboxgl.accessToken = token;
    const map = new mapboxgl.Map({
      container: containerRef.current,
      style: 'mapbox://styles/mapbox/standard',
      center: mode === 'host' ? [-0.0855, 51.5125] : LONDON,
      zoom: mode === 'mini' ? 10.8 : mode === 'ambient' ? 13.4 : 14.4,
      pitch: mode === 'mini' ? 45 : 64,
      bearing: -17,
      antialias: true,
      attributionControl: false,
      interactive: mode !== 'ambient',
    });
    map.addControl(new mapboxgl.AttributionControl({ compact: true }), 'bottom-right');
    map.on('style.load', () => {
      try {
        map.setConfigProperty('basemap', 'lightPreset', propsRef.current.light || 'dusk');
        map.setConfigProperty('basemap', 'showPointOfInterestLabels', false);
        map.setConfigProperty('basemap', 'showTransitLabels', mode !== 'ambient');
      } catch {}
      // Mapbox's own 3D buildings only appear from ~z15. This glowing layer from the
      // streets tileset fills the gap so the city reads as 3D when zoomed out too.
      try {
        map.addSource('streets3d', { type: 'vector', url: 'mapbox://mapbox.mapbox-streets-v8' });
        map.addLayer({
          id: 'city-3d',
          type: 'fill-extrusion',
          source: 'streets3d',
          'source-layer': 'building',
          minzoom: 12.8,
          maxzoom: 15.3,
          slot: 'middle',
          filter: ['==', ['get', 'extrude'], 'true'],
          paint: {
            'fill-extrusion-color': ['interpolate', ['linear'], ['get', 'height'], 0, '#262c5a', 30, '#3f4592', 90, '#7d6fd1', 200, '#ffb98a'],
            'fill-extrusion-height': ['get', 'height'],
            'fill-extrusion-base': ['get', 'min_height'],
            'fill-extrusion-opacity': ['interpolate', ['linear'], ['zoom'], 12.8, 0, 13.4, 0.9, 14.9, 0.9, 15.3, 0],
            'fill-extrusion-vertical-gradient': true,
            'fill-extrusion-emissive-strength': 0.75,
          },
        });
      } catch (e) {
        console.warn('3D city layer failed', e);
      }
    });

    const overlay = new MapboxOverlay({ interleaved: false, layers: [] });
    map.addControl(overlay);
    mapRef.current = map;

    let raf;
    const tick = (now) => {
      raf = requestAnimationFrame(tick);
      const p = propsRef.current;
      const a = anim.current;

      // Camera spin: always on the landing page, and while "thinking".
      const speed = p.mode === 'ambient' ? 0.035 : a.busyCamera ? 0 : p.status === 'solving' ? 0.12 : p.status === 'idle' ? 0.03 : p.status === 'done' && p.orbit ? 0.05 : 0;
      if (speed && !map.isMoving()) {
        map.setBearing(map.getBearing() + speed);
      }

      overlay.setProps({ layers: buildLayers(now, p, a) });
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      anim.current.timers.forEach(clearTimeout);
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ------------------------------------------- frame people as they join --
  const idsKey = participants.map((p) => p.id).join(',');
  useEffect(() => {
    const map = mapRef.current;
    if (!map || mode === 'ambient' || result || status === 'solving' || (mode === 'host' && view === 'street')) return;
    const t = setTimeout(() => {
      const pts = participants.map((p) => [p.lng, p.lat]);
      if (!pts.length) return;
      if (pts.length === 1) {
        map.flyTo({ center: pts[0], zoom: 13.5, pitch: 60, duration: 1600 });
        return;
      }
      const b = pts.reduce((bb, c) => bb.extend(c), new mapboxgl.LngLatBounds(pts[0], pts[0]));
      map.fitBounds(b, { padding: padding(mode), pitch: 58, duration: 1600, maxZoom: 14 });
    }, 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey, mode, !!result, status]);

  // --------------------------------------------- the big reveal sequence --
  const resultKey = result?.computedAt || null;
  useEffect(() => {
    const map = mapRef.current;
    const a = anim.current;
    if (!map || !result?.venue) {
      a.resultKey = resultKey;
      a.arcStart = null;
      return;
    }
    const firstRender = a.resultKey === undefined;
    if (a.resultKey === resultKey) return;
    a.resultKey = resultKey;
    a.timers.forEach(clearTimeout);
    a.timers = [];

    const venue = [result.venue.lng, result.venue.lat];

    // Page loaded with an existing result: just show the end state.
    if (firstRender) {
      a.arcStart = -1e9;
      const go = () => map.jumpTo({ center: venue, zoom: mode === 'mini' ? 13 : propsRef.current.view === 'overview' ? 12.6 : 16.6, pitch: propsRef.current.view === 'overview' ? 50 : 72, bearing: -30 });
      map.loaded() ? go() : map.once('load', go);
      return;
    }

    a.arcStart = null;
    a.busyCamera = true;
    const pts = [...participants.map((p) => [p.lng, p.lat]), venue];
    const b = pts.reduce((bb, c) => bb.extend(c), new mapboxgl.LngLatBounds(pts[0], pts[0]));
    map.fitBounds(b, { padding: padding(mode), pitch: 55, duration: 1300, maxZoom: 14 });

    a.timers.push(setTimeout(() => { a.arcStart = performance.now(); }, 1300));
    a.timers.push(
      setTimeout(() => {
        if (propsRef.current.view === 'overview') return;
        map.flyTo({
          center: venue,
          zoom: mode === 'mini' ? 14.2 : 16.6,
          pitch: 72,
          bearing: map.getBearing() + 40,
          duration: 4200,
          curve: 1.6,
          essential: true,
        });
      }, 1300 + 2500)
    );
    a.timers.push(setTimeout(() => { a.busyCamera = false; }, 8500));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resultKey]);

  // While solving, make sure we're framed on the group.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || status !== 'solving' || !participants.length) return;
    const mid = participants.reduce((s, p) => [s[0] + p.lng / participants.length, s[1] + p.lat / participants.length], [0, 0]);
    anim.current.busyCamera = true;
    map.easeTo({ center: mid, zoom: 11.8, pitch: 62, duration: 1200 });
    const t = setTimeout(() => { anim.current.busyCamera = false; }, 1250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  // Day / dusk / night
  useEffect(() => {
    try { mapRef.current?.setConfigProperty('basemap', 'lightPreset', light); } catch {}
  }, [light]);

  // Switch between the overview and the 3D street view
  useEffect(() => {
    const map = mapRef.current;
    const a = anim.current;
    if (!map || mode !== 'host' || status === 'solving') return;
    a.busyCamera = true;
    const done = setTimeout(() => { a.busyCamera = false; }, 2300);
    if (result?.venue) {
      const v = [result.venue.lng, result.venue.lat];
      if (view === 'street') {
        map.flyTo({ center: v, zoom: 16.6, pitch: 72, bearing: map.getBearing() + 25, duration: 2200, essential: true });
      } else {
        const pts = [...participants.map((p) => [p.lng, p.lat]), v, ...(result.routes || []).flatMap((r) => [r.path[0]])];
        const b = pts.reduce((bb, c) => bb.extend(c), new mapboxgl.LngLatBounds(pts[0], pts[0]));
        map.fitBounds(b, { padding: padding(mode), pitch: 50, duration: 2000, maxZoom: 13.8 });
      }
    } else if (view === 'street') {
      map.flyTo({ center: [-0.0855, 51.5125], zoom: 15.2, pitch: 70, duration: 2000, essential: true });
    } else if (participants.length) {
      const pts = participants.map((p) => [p.lng, p.lat]);
      const b = pts.reduce((bb, c) => bb.extend(c), new mapboxgl.LngLatBounds(pts[0], pts[0]));
      map.fitBounds(b, { padding: padding(mode), pitch: 50, duration: 2000, maxZoom: 13.8 });
    } else {
      map.flyTo({ center: [-0.11, 51.51], zoom: 12.4, pitch: 50, duration: 2000 });
    }
    return () => clearTimeout(done);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  return <div ref={containerRef} className="city-map" />;
}

