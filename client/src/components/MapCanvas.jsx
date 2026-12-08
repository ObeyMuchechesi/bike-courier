import { useEffect } from 'react';
import L from 'leaflet';
import { Circle, MapContainer, Marker, Polyline, TileLayer, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';

export const HARARE = [-17.8292, 31.0522];

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (char) => {
    const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return map[char];
  });

const pinIcon = ({ tone = 'brand', label = '', dark = false }) => {
  const tones = dark
    ? {
        brand: 'bg-brand-500 text-white',
        ink: 'bg-white text-ink-900',
        rose: 'bg-rose-500 text-white',
      }
    : {
        brand: 'bg-brand-600 text-white',
        ink: 'bg-ink-900 text-white',
        rose: 'bg-rose-500 text-white',
      };
  const initial = label ? escapeHtml(String(label).charAt(0).toUpperCase()) : '';
  return L.divIcon({
    className: 'map-pin',
    iconSize: [34, 34],
    iconAnchor: [17, 17],
    html: `<span class="flex h-[34px] w-[34px] items-center justify-center rounded-full border-[3px] ${
      dark ? 'border-[#17181c]' : 'border-white'
    } text-[12px] font-bold shadow-float ${tones[tone] || tones.brand}">${
      initial || '<span class="h-2 w-2 rounded-full bg-current"></span>'
    }</span>`,
  });
};

function ViewController({ points, zoom, center }) {
  const map = useMap();
  const key = points.map((point) => `${point.lat.toFixed(5)},${point.lng.toFixed(5)}`).join('|');

  useEffect(() => {
    const timer = setTimeout(() => map.invalidateSize(), 80);
    return () => clearTimeout(timer);
  }, [map]);

  useEffect(() => {
    if (!points.length) {
      map.setView(center, zoom);
      return;
    }
    if (points.length === 1) {
      map.setView([points[0].lat, points[0].lng], zoom);
      return;
    }
    map.fitBounds(L.latLngBounds(points.map((point) => [point.lat, point.lng])), {
      padding: [52, 52],
      maxZoom: 15,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, map, zoom, center[0], center[1]]);

  return null;
}

/**
 * OSM map with no API key. Markers are plain divs so the app controls their look,
 * and jobs whose addresses are still masked simply have no pin to plot.
 */
export default function MapCanvas({
  markers = [],
  center,
  zoom = 14,
  radiusKm,
  height,
  className = '',
  onSelect,
  dark = false,
  routeCoordinates = [],
}) {
  const points = markers.filter((marker) => Number.isFinite(marker.lat) && Number.isFinite(marker.lng));
  const fallback = center || [HARARE[0], HARARE[1]];
  const initial = points.length ? [points[0].lat, points[0].lng] : fallback;
  const routePath = routeCoordinates
    .filter((coordinate) => Array.isArray(coordinate) && Number.isFinite(coordinate[0]) && Number.isFinite(coordinate[1]))
    .map(([lng, lat]) => [lat, lng]);

  return (
    <div className={`relative h-full w-full ${className}`} style={height ? { height } : undefined}>
      <MapContainer
        center={initial}
        zoom={zoom}
        scrollWheelZoom={false}
        zoomControl={false}
        className={`h-full w-full ${dark ? 'map-dark' : ''}`}
      >
        <TileLayer
          url={
            dark
              ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
              : 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
          }
          attribution={
            dark
              ? '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/">CARTO</a>'
              : '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          }
          maxZoom={19}
        />
        <ViewController points={points} zoom={zoom} center={fallback} />
        {routePath.length > 1 && (
          <Polyline
            positions={routePath}
            pathOptions={{
              color: dark ? '#34d399' : '#059669',
              weight: 5,
              opacity: 0.9,
              lineCap: 'round',
              lineJoin: 'round',
            }}
          />
        )}
        {radiusKm && points.length === 1 && (
          <Circle
            center={[points[0].lat, points[0].lng]}
            radius={radiusKm * 1000}
            pathOptions={{ color: '#059669', weight: 1, fillColor: '#10b981', fillOpacity: 0.08 }}
          />
        )}
        {points.map((marker) => (
          <Marker
            key={marker.id}
            position={[marker.lat, marker.lng]}
            icon={pinIcon({ ...marker, dark })}
            eventHandlers={onSelect ? { click: () => onSelect(marker) } : undefined}
          />
        ))}
      </MapContainer>
    </div>
  );
}
