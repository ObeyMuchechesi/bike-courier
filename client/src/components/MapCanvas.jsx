import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { Circle, MapContainer, Marker, Polyline, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import useSystemTheme from '../lib/useSystemTheme';

export const HARARE = [-17.8292, 31.0522];

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (char) => {
    const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return map[char];
  });

const pinIcon = ({ tone = 'brand', label = '', dark = false, isCurrentLocation = false }) => {
  if (isCurrentLocation) {
    return L.divIcon({
      className: 'map-pin',
      iconSize: [42, 56],
      iconAnchor: [21, 48],
      html: '<span class="relative grid h-10 w-10 place-items-center rounded-xl border-2 border-white bg-white shadow-float"><svg viewBox="0 0 24 24" class="h-6 w-6" fill="none" stroke="#111827" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="7" r="3"/><path d="M5.5 20c.5-4 2.7-6 6.5-6s6 2 6.5 6"/></svg></span><span class="absolute left-[17px] top-[43px] h-2.5 w-2.5 rounded-full border-2 border-white bg-blue-500 shadow"></span>',
    });
  }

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
    html: `<span class="flex h-[34px] w-[34px] items-center justify-center rounded-full border-[3px] border-white text-[12px] font-bold shadow-float ${tones[tone] || tones.brand}">${
      initial || '<span class="h-2 w-2 rounded-full bg-current"></span>'
    }</span>`,
  });
};

function ViewController({
  points,
  routePath,
  zoom,
  center,
  fitBounds,
  followLocation,
  onMapDrag,
}) {
  const map = useMap();
  const previousView = useRef(null);
  const boundsPoints = [
    ...points.map((point) => [point.lat, point.lng]),
    ...routePath,
  ];
  const key = boundsPoints.map(([lat, lng]) => `${lat.toFixed(5)},${lng.toFixed(5)}`).join('|');

  useEffect(() => {
    const timer = setTimeout(() => map.invalidateSize(), 80);
    return () => clearTimeout(timer);
  }, [map]);

  useEffect(() => {
    if (!onMapDrag) return undefined;
    map.on('dragstart', onMapDrag);
    return () => map.off('dragstart', onMapDrag);
  }, [map, onMapDrag]);

  useEffect(() => {
    const centerKey = `${center[0].toFixed(5)},${center[1].toFixed(5)}`;
    const previous = previousView.current;
    if (!fitBounds || !boundsPoints.length) {
      if (followLocation) {
        const shouldSetView =
          !previous || previous.fitBounds !== fitBounds || previous.zoom !== zoom;
        if (shouldSetView) {
          map.setView(center, zoom);
        } else if (!previous.followLocation || previous.centerKey !== centerKey) {
          map.panTo(center, { animate: true, duration: 0.35 });
        }
      }
      previousView.current = { fitBounds, zoom, followLocation, centerKey };
      return;
    }
    if (boundsPoints.length === 1) {
      map.setView(boundsPoints[0], zoom);
      previousView.current = { fitBounds, zoom, followLocation, centerKey };
      return;
    }
    map.fitBounds(L.latLngBounds(boundsPoints), {
      padding: [52, 52],
      maxZoom: 15,
    });
    previousView.current = { fitBounds, zoom, followLocation, centerKey };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitBounds, followLocation, key, map, zoom, center[0], center[1]]);

  return null;
}

function MapControls({ zoom, location, onLocate }) {
  const map = useMap();
  const preventMapGesture = (event) => event.stopPropagation();

  return (
    <div
      className="pointer-events-none absolute bottom-3 right-3 z-[1000] flex flex-col gap-2"
      onMouseDown={preventMapGesture}
      onTouchStart={preventMapGesture}
    >
      <div className="map-control pointer-events-auto overflow-hidden rounded-xl border border-white/10 bg-[#1c1c1e]/95 text-white shadow-xl">
        <button
          type="button"
          aria-label="Zoom in"
          onClick={() => map.zoomIn()}
          className="grid h-11 w-11 place-items-center text-xl font-semibold hover:bg-white/10"
        >
          +
        </button>
        <div className="mx-2 border-t border-white/10" />
        <button
          type="button"
          aria-label="Zoom out"
          onClick={() => map.zoomOut()}
          className="grid h-11 w-11 place-items-center text-xl font-semibold hover:bg-white/10"
        >
          −
        </button>
      </div>
      {location && (
        <button
          type="button"
          aria-label="Center map on current location"
          title="Center map on current location"
          onClick={() => {
            onLocate?.();
            map.flyTo(
              [location.lat, location.lng],
              Math.max(map.getZoom(), zoom),
              { duration: 0.45 }
            );
          }}
          className="map-control pointer-events-auto grid h-11 w-11 place-items-center rounded-xl border border-white/10 bg-[#1c1c1e]/95 text-white shadow-xl hover:bg-white/10"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5" aria-hidden="true">
            <circle cx="12" cy="12" r="7" />
            <circle cx="12" cy="12" r="2.5" />
            <path d="M12 2v3M12 19v3M2 12h3M19 12h3" strokeLinecap="round" />
          </svg>
        </button>
      )}
    </div>
  );
}

function PinPickerControl({ onPickLocation }) {
  const map = useMap();
  useMapEvents({
    click({ latlng }) {
      map.panTo(latlng);
    },
  });

  const chooseCenter = () => {
    const { lat, lng } = map.getCenter();
    onPickLocation({ lat, lng });
  };

  return (
    <div className="pointer-events-none absolute inset-0 z-[1000]">
      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-full" aria-hidden="true">
        <svg viewBox="0 0 32 40" className="h-10 w-8 drop-shadow-lg">
          <path d="M16 1C7.7 1 1 7.7 1 16c0 10 15 23 15 23s15-13 15-23C31 7.7 24.3 1 16 1Z" fill="#059669" stroke="white" strokeWidth="2" />
          <circle cx="16" cy="16" r="5" fill="white" />
        </svg>
      </div>
      <button
        type="button"
        onClick={chooseCenter}
        className="pointer-events-auto absolute bottom-4 left-1/2 -translate-x-1/2 rounded-2xl bg-brand-600 px-5 py-3 text-sm font-bold text-white shadow-xl"
      >
        Use this point
      </button>
    </div>
  );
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
  fitBounds = true,
  routeCoordinates = [],
  location,
  locationAccuracy,
  showControls = false,
  followLocation = true,
  onLocate,
  onMapDrag,
  onPickLocation,
}) {
  const dark = useSystemTheme();
  const points = markers.filter((marker) => Number.isFinite(marker.lat) && Number.isFinite(marker.lng));
  const fallback = center || [HARARE[0], HARARE[1]];
  const initial = fitBounds && points.length ? [points[0].lat, points[0].lng] : fallback;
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
        className="h-full w-full"
      >
        <TileLayer
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          maxZoom={19}
          detectRetina
          updateWhenZooming={false}
        />
        <ViewController
          points={points}
          routePath={routePath}
          zoom={zoom}
          center={fallback}
          fitBounds={fitBounds}
          followLocation={followLocation}
          onMapDrag={onMapDrag}
        />
        {location && Number.isFinite(locationAccuracy) && locationAccuracy > 0 && locationAccuracy <= 1000 && (
          <Circle
            center={[location.lat, location.lng]}
            radius={locationAccuracy}
            pathOptions={{
              color: dark ? '#60a5fa' : '#2563eb',
              weight: 1,
              fillColor: dark ? '#60a5fa' : '#2563eb',
              fillOpacity: 0.12,
            }}
          />
        )}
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
        {showControls && <MapControls zoom={zoom} location={location} onLocate={onLocate} />}
        {onPickLocation && <PinPickerControl onPickLocation={onPickLocation} />}
      </MapContainer>
    </div>
  );
}
