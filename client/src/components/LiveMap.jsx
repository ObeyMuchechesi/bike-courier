export default function LiveMap({ lat, lng, label = 'Rider location', height = 220 }) {
  if (lat == null || lng == null) return null;
  const pad = 0.008;
  const bbox = [lng - pad, lat - pad, lng + pad, lat + pad].map((value) => value.toFixed(5)).join('%2C');
  const src = `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat}%2C${lng}`;

  return (
    <figure className="overflow-hidden rounded-xl ring-1 ring-slate-200">
      <iframe
        title={label}
        src={src}
        style={{ height }}
        className="w-full border-0"
        loading="lazy"
        referrerPolicy="no-referrer"
      />
      <figcaption className="flex items-center justify-between gap-3 bg-slate-50 px-3 py-2 text-xs text-slate-500">
        <span>{label}</span>
        <a
          href={`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`}
          target="_blank"
          rel="noreferrer"
          className="font-semibold text-emerald-700 hover:underline"
        >
          Open larger map
        </a>
      </figcaption>
    </figure>
  );
}
