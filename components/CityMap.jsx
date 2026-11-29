'use client';
import dynamic from 'next/dynamic';

// Photorealistic Google 3D Tiles when a Maps key is set; Mapbox otherwise.
const PhotoCityMap = dynamic(() => import('./PhotoCityMap'), { ssr: false });
const MapboxCityMap = dynamic(() => import('./MapboxCityMap'), { ssr: false });

export default function CityMap(props) {
  const usePhoto = !!process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY && process.env.NEXT_PUBLIC_MAP_ENGINE !== 'mapbox';
  return usePhoto ? <PhotoCityMap {...props} /> : <MapboxCityMap {...props} />;
}
