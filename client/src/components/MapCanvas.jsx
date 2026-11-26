import { useEffect } from 'react';
import L from 'leaflet';
import { Circle, MapContainer, Marker, TileLayer, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';

export const HARARE = [-17.8292, 31.0522];

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (char) => {
    const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return map[char];
  });

const pinIcon = ({ tone = 'brand', label = '' }) => {
  const tones = {
    brand: 'bg-brand-600',
    ink: 'bg-ink-900',
    rose: 'bg-rose-500',
  };
  const initial = label ? escapeHtml(String(label).charAt(0).toUpperCase()) : '';
  return L.divIcon({
    className: 'map-pin',
    iconSize: [34, 34],
    iconAnchor: [17, 17],
    html: `<span class="flex h-[34px] w-[34px] items-center justify-center rounded-full border-[3px] border-white text-[12px] font-bold text-white shadow-float ${
      tones[tone] || tones.brand
    }">${initial || '<span class="h-2 w-2 rounded-full bg-white"></span>'}</span>`,
  });
};

function ViewController({ points, zoom }) {
  const map = useMap();
  const key = points.map((point) => `${point.lat.toFixed(5)},${point.lng.toFixed(5)}`).join('|');

  useEffect(() => {
    const timer = setTimeout(() => map.invalidateSize(), 80);
    return () => clearTimeout(timer);
  }, [map]);

  useEffect(() => {
    if (!points.length) {
      map.setView(HARARE, zoom);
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
  }, [key, map, zoom]);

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
}) {
  const points = markers.filter((marker) => Number.isFinite(marker.lat) && Number.isFinite(marker.lng));
  const fallback = center || [HARARE[0], HARARE[1]];
  const initial = points.length ? [points[0].lat, points[0].lng] : fallback;

  return (
    <div className={`relative h-full w-full ${className}`} style={height ? { height } : undefined}>
      <MapContainer
        center={initial}
        zoom={zoom}
        scrollWheelZoom={false}
        zoomControl={false}
        className="h-full w-full"
      >
        <TileLayer
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          maxZoom={19}
        />
        <ViewController points={points} zoom={zoom} />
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
            icon={pinIcon(marker)}
            eventHandlers={onSelect ? { click: () => onSelect(marker) } : undefined}
          />
        ))}
      </MapContainer>
    </div>
  );
}
