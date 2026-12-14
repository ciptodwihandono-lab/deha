/* Layout Peta: penyusun lembar peta (judul, legenda, skala, arah utara, grid, inset, sumber, logo)
   dengan ekspor PDF/PNG/JPEG. Dipakai bersama oleh Peta Survei dan Survei KEHATI (file yang sama).

   Pratinjau dan hasil ekspor digambar oleh satu fungsi yang sama langsung ke kanvas (tanpa tangkapan
   layar), jadi posisi poligon di file unduhan selalu sama persis dengan yang terlihat di layar. */
(function () {
'use strict';

const PAPERS = { A4: [210, 297], A3: [297, 420], A2: [420, 594], A1: [594, 841], A0: [841, 1189] };
const ARC = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
const xyz = t => (z, x, y) => t.replace('{z}', z).replace('{x}', x).replace('{y}', y);
const BASEMAPS = {
  sat: { l: 'Citra satelit (Esri)', url: xyz(ARC + 'World_Imagery/MapServer/tile/{z}/{y}/{x}'), max: 18, attr: 'Citra: Esri, Maxar, Earthstar Geographics' },
  osm: { l: 'OpenStreetMap', url: xyz('https://tile.openstreetmap.org/{z}/{x}/{y}.png'), max: 19, text: true, attr: '© OpenStreetMap contributors' },
  topo: { l: 'OpenTopoMap', url: xyz('https://a.tile.opentopomap.org/{z}/{x}/{y}.png'), max: 17, text: true, attr: '© OpenStreetMap contributors, SRTM; © OpenTopoMap (CC-BY-SA)' },
  esritopo: { l: 'Esri topografi', url: xyz(ARC + 'World_Topo_Map/MapServer/tile/{z}/{y}/{x}'), max: 18, text: true, attr: 'Esri World Topographic Map' },
  esrijalan: { l: 'Esri jalan', url: xyz(ARC + 'World_Street_Map/MapServer/tile/{z}/{y}/{x}'), max: 18, text: true, attr: 'Esri World Street Map' },
  laut: { l: 'Esri laut', url: xyz(ARC + 'Ocean/World_Ocean_Base/MapServer/tile/{z}/{y}/{x}'), max: 13, text: true, attr: 'Esri World Ocean Base' },
  rbi: { l: 'BIG Rupabumi Indonesia', url: xyz('https://geoservices.big.go.id/rbi/rest/services/BASEMAP/Rupabumi_Indonesia/MapServer/tile/{z}/{y}/{x}'), max: 17, text: true, attr: 'Peta Rupabumi Indonesia © Badan Informasi Geospasial' },
  none: { l: 'Tanpa peta dasar', attr: '' },
};
const R = 6378137, WORLD = 2 * Math.PI * R, D2R = Math.PI / 180;
/* Katalog layer tematik ada di layer-tematik.js (dipakai juga oleh peta utama aplikasi). */
const OVERLAYS = (window.LayerTematik || { LAYERS: {} }).LAYERS;
const INSETS = { kabupaten: [800000, 'Sekitar kabupaten'], provinsi: [3000000, 'Sekitar provinsi'], pulau: [10000000, 'Pulau'], indonesia: [45000000, 'Indonesia'] };
const ELEMENTS = { title: 'Judul', legend: 'Legenda', scale: 'Arah utara & skala', inset: 'Peta inset', source: 'Sumber', logo: 'Logo', note: 'Teks bebas', analisis: 'Kotak analisis' };
/* Kotak analisis hanya ada bila aplikasi pemanggil mengirim data analisis. */
const adaKotak = id => id !== 'analisis' || !!(O && O.analysis && O.analysis.length);
const PALETTE =['#e6412f', '#1f78d1', '#f2a007', '#8e44ad', '#16a085', '#d81b60', '#795548', '#00acc1'];

/* ---------- koordinat ---------- */
const lon2X = lon => R * lon * D2R;
const lat2Y = lat => R * Math.log(Math.tan(Math.PI / 4 + Math.max(-85, Math.min(85, lat)) * D2R / 2));
const X2lon = X => X / R / D2R;
const Y2lat = Y => (2 * Math.atan(Math.exp(Y / R)) - Math.PI / 2) / D2R;

/* Transverse Mercator WGS 84 (seri Krüger): dipakai untuk grid UTM dan shapefile UTM/TM-3. */
const TM = (() => {
  const a = 6378137, f = 1 / 298.257223563, n = f / (2 - f), e = Math.sqrt(f * (2 - f));
  const A = a / (1 + n) * (1 + n * n / 4 + n ** 4 / 64);
  const al = [n / 2 - 2 * n * n / 3 + 5 * n ** 3 / 16, 13 * n * n / 48 - 3 * n ** 3 / 5, 61 * n ** 3 / 240];
  const be = [n / 2 - 2 * n * n / 3 + 37 * n ** 3 / 96, n * n / 48 + n ** 3 / 15, 17 * n ** 3 / 480];
  const de = [2 * n - 2 * n * n / 3 - 2 * n ** 3, 7 * n * n / 3 - 8 * n ** 3 / 5, 56 * n ** 3 / 15];
  return {
    fwd(lat, lon, p) {
      const phi = lat * D2R, lam = (lon - p.lon0) * D2R;
      const t = Math.sinh(Math.atanh(Math.sin(phi)) - e * Math.atanh(e * Math.sin(phi)));
      const xi = Math.atan2(t, Math.cos(lam)), eta = Math.atanh(Math.sin(lam) / Math.sqrt(1 + t * t));
      let E = eta, N = xi;
      al.forEach((c, i) => { const j = 2 * (i + 1); E += c * Math.cos(j * xi) * Math.sinh(j * eta); N += c * Math.sin(j * xi) * Math.cosh(j * eta); });
      return [p.fe + p.k0 * A * E, p.fn + p.k0 * A * N];
    },
    inv(E, N, p) {
      const xi = (N - p.fn) / (p.k0 * A), eta = (E - p.fe) / (p.k0 * A);
      let x = xi, y = eta;
      be.forEach((c, i) => { const j = 2 * (i + 1); x -= c * Math.sin(j * xi) * Math.cosh(j * eta); y -= c * Math.cos(j * xi) * Math.sinh(j * eta); });
      const chi = Math.asin(Math.sin(x) / Math.cosh(y));
      let phi = chi; de.forEach((c, i) => { phi += c * Math.sin(2 * (i + 1) * chi); });
      return [p.lon0 + Math.atan2(Math.sinh(y), Math.cos(x)) / D2R, phi / D2R];
    },
  };
})();
const utmZone = (lat, lon) => { const z = Math.min(60, Math.floor((lon + 180) / 6) + 1); return { z, south: lat < 0, lon0: (z - 1) * 6 - 177, k0: 0.9996, fe: 500000, fn: lat < 0 ? 1e7 : 0 }; };

/* ---------- impor data spasial (GeoJSON, KML, KMZ, GPX, Shapefile ZIP) ---------- */
async function unzip(buf) {
  const v = new DataView(buf), u = new Uint8Array(buf);
  let p = u.length - 22; while (p >= 0 && v.getUint32(p, true) !== 0x06054b50) p--;
  if (p < 0) throw new Error('File ZIP rusak.');
  const n = v.getUint16(p + 10, true); let c = v.getUint32(p + 16, true);
  const out = [];
  for (let i = 0; i < n; i++) {
    const method = v.getUint16(c + 10, true), size = v.getUint32(c + 20, true), nl = v.getUint16(c + 28, true), xl = v.getUint16(c + 30, true), cl = v.getUint16(c + 32, true), off = v.getUint32(c + 42, true);
    const name = new TextDecoder().decode(u.subarray(c + 46, c + 46 + nl));
    const start = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true);
    out.push({
      name,
      async bytes() {
        const d = u.slice(start, start + size);
        if (method === 0) return d;
        if (method !== 8) throw new Error('Kompresi ZIP tidak didukung.');
        return new Uint8Array(await new Response(new Blob([d]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
      },
    });
    c += 46 + nl + xl + cl;
  }
  return out;
}
function parseXML(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('File XML rusak.');
  const tags = (el, n) => [...el.getElementsByTagNameNS('*', n)];
  const name = el => ((tags(el, 'name')[0] || {}).textContent || '').trim();
  const coords = el => (el ? el.textContent : '').trim().split(/\s+/).map(c => c.split(',').map(Number)).filter(a => isFinite(a[0]) && isFinite(a[1])).map(a => [a[0], a[1]]);
  const out = [], add = (type, coordinates, label) => out.push({ type: 'Feature', properties: { name: label }, geometry: { type, coordinates } });
  tags(doc, 'Placemark').forEach(pm => {
    const l = name(pm);
    tags(pm, 'Point').forEach(g => { const c = coords(tags(g, 'coordinates')[0])[0]; if (c) add('Point', c, l); });
    tags(pm, 'LineString').forEach(g => add('LineString', coords(tags(g, 'coordinates')[0]), l));
    tags(pm, 'Polygon').forEach(g => {
      const rings = [tags(g, 'outerBoundaryIs')[0] || g, ...tags(g, 'innerBoundaryIs')].map(r => coords(tags(r, 'coordinates')[0])).filter(r => r.length > 2);
      if (rings.length) add('Polygon', rings, l);
    });
  });
  const pt = e => [+e.getAttribute('lon'), +e.getAttribute('lat')];
  tags(doc, 'trk').forEach(t => tags(t, 'trkseg').forEach(s => add('LineString', tags(s, 'trkpt').map(pt), name(t))));
  tags(doc, 'rte').forEach(t => add('LineString', tags(t, 'rtept').map(pt), name(t)));
  tags(doc, 'wpt').forEach(w => add('Point', pt(w), name(w)));
  return out;
}
function parsePrj(prj) {
  if (!prj || !/^\s*PROJCS/i.test(prj)) return null;
  if (!/Transverse_Mercator/i.test(prj)) throw new Error('Proyeksi shapefile ini belum didukung. Ubah ke WGS 84 atau UTM di QGIS.');
  const par = (n, d) => { const m = new RegExp('PARAMETER\\["' + n + '",\\s*([-\\d.]+)', 'i').exec(prj); return m ? +m[1] : d; };
  return { lon0: par('Central_Meridian', 0), k0: par('Scale_Factor', 1), fe: par('False_Easting', 0), fn: par('False_Northing', 0) };
}
function parseDbf(u) {
  if (!u) return [];
  const v = new DataView(u.buffer, u.byteOffset, u.byteLength), n = v.getUint32(4, true), head = v.getUint16(8, true), rec = v.getUint16(10, true);
  const td = new TextDecoder(), fields = [];
  for (let p = 32; p < head - 1 && u[p] !== 0x0d; p += 32) fields.push([td.decode(u.subarray(p, p + 11)).replace(/\0.*$/, ''), u[p + 16]]);
  const rows = [];
  for (let i = 0; i < n; i++) {
    let p = head + i * rec + 1; const o = {};
    fields.forEach(([k, len]) => { o[k] = td.decode(u.subarray(p, p + len)).replace(/\0/g, '').trim(); p += len; });
    rows.push(o);
  }
  return rows;
}
function parseShp(u, proj) {
  const v = new DataView(u.buffer, u.byteOffset, u.byteLength), geoms = [];
  const pt = p => { const x = v.getFloat64(p, true), y = v.getFloat64(p + 8, true); return proj ? TM.inv(x, y, proj) : [x, y]; };
  for (let p = 100; p + 8 <= u.length;) {
    const len = v.getInt32(p + 4) * 2, s = p + 8, type = v.getInt32(s, true) % 10;
    let g = null;
    if (type === 1) g = { type: 'Point', coordinates: pt(s + 4) };
    else if (type === 8) { const n = v.getInt32(s + 36, true); g = { type: 'MultiPoint', coordinates: Array.from({ length: n }, (_, i) => pt(s + 40 + i * 16)) }; }
    else if (type === 3 || type === 5) {
      const parts = v.getInt32(s + 36, true), n = v.getInt32(s + 40, true), base = s + 44 + parts * 4;
      const starts = Array.from({ length: parts }, (_, i) => v.getInt32(s + 44 + i * 4, true)).concat(n);
      const rings = []; for (let i = 0; i < parts; i++) rings.push(Array.from({ length: starts[i + 1] - starts[i] }, (_, j) => pt(base + (starts[i] + j) * 16)));
      g = type === 3 ? { type: 'MultiLineString', coordinates: rings } : { type: 'Polygon', coordinates: rings };
    }
    geoms.push(g); p = s + len;
  }
  return geoms;
}
async function readSpatial(file) {
  const ext = file.name.toLowerCase().split('.').pop();
  let feats = [];
  if (ext === 'kmz') {
    const kml = (await unzip(await file.arrayBuffer())).find(e => /\.kml$/i.test(e.name));
    if (!kml) throw new Error('KMZ tidak berisi KML.');
    feats = parseXML(new TextDecoder().decode(await kml.bytes()));
  } else if (ext === 'zip') {
    const es = await unzip(await file.arrayBuffer()), shps = es.filter(e => /\.shp$/i.test(e.name) && !/__MACOSX/.test(e.name));
    if (!shps.length) throw new Error('ZIP tidak berisi file .shp.');
    for (const shp of shps) {
      const base = shp.name.slice(0, -4).toLowerCase(), side = async x => { const e = es.find(f => f.name.toLowerCase() === base + x); return e ? e.bytes() : null; };
      const prj = await side('.prj'), rows = parseDbf(await side('.dbf'));
      parseShp(await shp.bytes(), prj ? parsePrj(new TextDecoder().decode(prj)) : null).forEach((g, i) => { if (g) feats.push({ type: 'Feature', properties: rows[i] || {}, geometry: g }); });
    }
  } else if (ext === 'kml' || ext === 'gpx') feats = parseXML(await file.text());
  else if (ext === 'geojson' || ext === 'json') {
    const g = JSON.parse(await file.text());
    feats = g.type === 'FeatureCollection' ? g.features : g.type === 'Feature' ? [g] : [{ type: 'Feature', properties: {}, geometry: g }];
  } else throw new Error('Format tidak didukung. Pakai GeoJSON, KML, KMZ, GPX, atau Shapefile (.zip).');
  feats = feats.filter(f => f && f.geometry && f.geometry.coordinates);
  if (!feats.length) throw new Error('Tidak ada objek di dalam file.');
  const flat = feats[0].geometry.coordinates.flat(Infinity);
  if (flat.some(n => Math.abs(n) > 360)) throw new Error('Koordinat bukan derajat lintang/bujur. Sertakan file .prj atau ubah ke WGS 84.');
  feats.forEach(f => { const p = f.properties || (f.properties = {}); if (p._label == null) p._label = p.kode || p.nama || p.name || p.NAMA || p.Name || p.NAME || ''; });
  return feats;
}

/* ---------- keadaan ---------- */
let O = null, K = 'layout-peta', CFG = null, ui = null, imported = [], logos = [], logoImgs = [], view = null, sel = null, raf = 0;
const defaults = () => ({ paper: 'A4', orient: 'landscape', tpl: 'auto', basemap: 'sat', grid: true, crs: 'geo', legendTitle: 'Legenda', title: '', note: '', source: '', credit: null, inset: 'provinsi', boxes: {}, off: { note: true }, layers: {}, over: {}, custom: [] });
const load = () => { try { return Object.assign(defaults(), JSON.parse(localStorage.getItem(K) || '{}')); } catch (e) { return defaults(); } };
const persist = () => { try { localStorage.setItem(K, JSON.stringify(CFG)); localStorage.setItem(K + ':logo', JSON.stringify(logos)); } catch (e) {} };

const allLayers = () => [...(O.layers || []), ...imported].map(l => Object.assign({}, l, CFG.layers[l.id] || {}));
const overlayDefs = () => { const o = Object.assign({}, OVERLAYS); CFG.custom.forEach(c => { o[c.id] = { l: c.name, max: 19, color: '#777', attr: c.name, url: customURL(c) }; }); return o; };
function customURL(c) {
  if (c.url.includes('{z}')) return xyz(c.url);
  return (z, x, y) => { const s = WORLD / 2 ** z, x0 = x * s - WORLD / 2, y1 = WORLD / 2 - y * s; return `${c.url}${c.url.includes('?') ? '&' : '?'}service=WMS&request=GetMap&version=1.1.1&layers=${encodeURIComponent(c.wms)}&styles=&srs=EPSG:3857&bbox=${x0},${y1 - s},${x0 + s},${y1}&width=256&height=256&format=image/png&transparent=true`; };
}

/* ---------- tata letak halaman (mm) ---------- */
function page() {
  const [a, b] = PAPERS[CFG.paper], W = CFG.orient === 'landscape' ? b : a, H = CFG.orient === 'landscape' ? a : b, k = a / 210;
  const tpl = CFG.tpl === 'auto' ? (CFG.orient === 'landscape' ? 'kanan' : 'bawah') : CFG.tpl;
  if (tpl === 'desa') return halamanDesa();
  const m = 9 * k, g = 3 * k;
  let map, box;
  if (tpl === 'kanan') {
    const sw = 74 * k, x = W - m - sw + 1.5 * k, w = sw - 1.5 * k;
    map = { x: m, y: m, w: W - 2 * m - sw - g, h: H - 2 * m };
    box = { title: [x, m, w, 30 * k], legend: [x, m + 32 * k, w, H - 2 * m - 32 * k - 108 * k], scale: [x, H - m - 106 * k, w, 27 * k], inset: [x, H - m - 77 * k, w, 40 * k], source: [x, H - m - 35 * k, w, 22 * k], logo: [x, H - m - 12 * k, w, 12 * k], note: [m + 4 * k, H - m - 24 * k, 70 * k, 18 * k], analisis: [m + 4 * k, m + 4 * k, 82 * k, 46 * k] };
  } else if (tpl === 'bawah') {
    const ph = 96 * k, y = H - m - ph + 1.5 * k, w = W - 2 * m, lw = w * 0.4, mw = w * 0.3, rw = w - lw - mw - 2 * g;
    map = { x: m, y: m, w, h: H - 2 * m - ph - g };
    box = { title: [m, y, w, 20 * k], legend: [m, y + 22 * k, lw, ph - 23.5 * k], scale: [m + lw + g, y + 22 * k, mw, 30 * k], source: [m + lw + g, y + 54 * k, mw, ph - 55.5 * k], inset: [m + lw + mw + 2 * g, y + 22 * k, rw, ph - 39.5 * k], logo: [m + lw + mw + 2 * g, y + ph - 15.5 * k, rw, 14 * k], note: [m + 4 * k, map.y + map.h - 24 * k, 70 * k, 18 * k], analisis: [map.x + map.w - 84 * k - 4 * k, map.y + 4 * k, 84 * k, 46 * k] };
  } else {
    map = { x: m, y: m, w: W - 2 * m, h: H - 2 * m };
    const r = W - m - 3 * k, t = m + 3 * k, bt = H - m - 3 * k, l = m + 3 * k;
    box = { title: [W / 2 - 60 * k, t, 120 * k, 22 * k], legend: [l, bt - 70 * k, 62 * k, 70 * k], scale: [r - 62 * k, bt - 27 * k, 62 * k, 27 * k], inset: [r - 55 * k, t, 55 * k, 40 * k], source: [l + 65 * k, bt - 18 * k, 75 * k, 18 * k], logo: [l, t, 45 * k, 13 * k], note: [l, t + 16 * k, 60 * k, 18 * k], analisis: [l, t + 40 * k, 80 * k, 46 * k] };
  }
  const key = CFG.paper + CFG.orient + tpl, saved = CFG.boxes[key] || {}, boxes = {};
  Object.keys(box).forEach(id => { const [x, y, w, h] = saved[id] || box[id]; boxes[id] = { x, y, w, h }; });
  return { W, H, k, map, boxes, key };
}

/* Peta Desa mengikuti Peraturan BIG No. 3 Tahun 2016 (Lampiran D): di A1 bidang peta 630 x 490 mm
   dengan muka peta 460 x 460 mm, di A0 1060 x 840 mm dengan muka peta 750 x 750 mm, informasi tepi di
   kanan. Ukuran kertas lain adalah perkecilan sebanding dari susunan A1. Selalu mendatar. */
function halamanDesa() {
  const [a, b] = PAPERS[CFG.paper], W = b, H = a, a0 = CFG.paper === 'A0', s = a0 ? 1 : W / 841;
  const [FW, FH, M, CW] = a0 ? [1060, 840, 750, 280] : [630, 490, 460, 135];
  const ox = (W - FW * s) / 2, oy = (H - FH * s) / 2, m = M * s, w = CW * s, k = w / 74;
  const map = { x: ox + 10 * s, y: oy + (FH - M) / 2 * s, w: m, h: m };
  const x = map.x + m + 15 * s, box = {};
  // Urutan kolom informasi: judul, skala & arah utara, diagram lokasi, keterangan, sumber, catatan, logo.
  let y = map.y;
  [['title', 0.15], ['scale', 0.11], ['inset', 0.16], ['legend', 0.31], ['source', 0.14], ['note', 0.05], ['logo', 0.08]].forEach(([id, bagian]) => { box[id] = [x, y, w, m * bagian - 2 * s]; y += m * bagian; });
  box.analisis = [map.x + 4 * s, map.y + 4 * s, m * 0.26, m * 0.15];
  const key = CFG.paper + 'desa', saved = CFG.boxes[key] || {}, boxes = {};
  Object.keys(box).forEach(id => { const [bx, by, bw, bh] = saved[id] || box[id]; boxes[id] = { x: bx, y: by, w: bw, h: bh }; });
  return { W, H, k, map, boxes, key };
}
/* Dipanggil saat susunan Peta Desa dipilih: kertas, grid UTM, dan skala baku (1:2.500, 5.000, 10.000). */
function siapkanDesa() {
  if (CFG.paper !== 'A0') CFG.paper = 'A1';
  CFG.orient = 'landscape'; CFG.grid = true; CFG.crs = 'utm'; delete CFG.off.note;
  ['paper', 'orient', 'crs'].forEach(k => { const el = ui.querySelector(`[data-c="${k}"]`); if (el) el.value = CFG[k]; });
  const g = ui.querySelector('[data-c="grid"]'); if (g) g.checked = true;
  if (!followScreen()) fit();
  // Sedikit di atas 1:10.000 (tampilan layar yang agak longgar) tetap dibulatkan ke 1:10.000.
  const baku = [2500, 5000, 10000].find(n => n >= view.n * 0.98) || (view.n <= 20000 ? 10000 : 0);
  if (baku) view.n = baku;
  st(baku ? `Peta Desa: kertas ${CFG.paper}, grid UTM, skala 1:${baku.toLocaleString('id-ID')}.` : 'Wilayah ini lebih luas dari skala 1:10.000. Geser dan isi skala 2500, 5000, atau 10000 untuk tiap lembar.');
}

/* ---------- tampilan peta ---------- */
/* Jarak Mercator per mm kertas; skala 1:N dihitung pada lintang tengah peta. */
const mercPerMm = () => view.n / 1000 / Math.cos(Y2lat(view.cy) * D2R);
const toPage = (map, X, Y) => [map.x + map.w / 2 + (X - view.cx) / mercPerMm(), map.y + map.h / 2 - (Y - view.cy) / mercPerMm()];
const toMerc = (map, x, y) => [view.cx + (x - map.x - map.w / 2) * mercPerMm(), view.cy - (y - map.y - map.h / 2) * mercPerMm()];
const niceScale = n => { const p = 10 ** Math.floor(Math.log10(n)), r = n / p; return [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 7.5, 10].find(s => s >= r - 1e-9) * p; };
function eachCoord(geom, fn) { if (!geom) return; if (geom.type === 'GeometryCollection') { geom.geometries.forEach(g => eachCoord(g, fn)); return; } (function walk(c) { if (typeof c[0] === 'number') fn(c); else c.forEach(walk); })(geom.coordinates); }
function fit() {
  const { map } = page(); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  allLayers().filter(l => !l.hide).forEach(l => l.geojson.features.forEach(f => eachCoord(f.geometry, c => { const X = lon2X(c[0]), Y = lat2Y(c[1]); x0 = Math.min(x0, X); x1 = Math.max(x1, X); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y); })));
  if (x0 > x1) {
    const v = O.view || { lat: -2.5, lon: 118, zoom: 5 };
    view = { cx: lon2X(v.lon), cy: lat2Y(v.lat), n: niceScale(WORLD / (256 * 2 ** v.zoom) * Math.cos(v.lat * D2R) * 1000 / 0.26) };
  } else {
    const cy = (y0 + y1) / 2, c = Math.cos(Y2lat(cy) * D2R);
    view = { cx: (x0 + x1) / 2, cy, n: niceScale(Math.max(250, (x1 - x0) * c / (map.w * 0.84 / 1000), (y1 - y0) * c / (map.h * 0.84 / 1000))) };
  }
}

/* Bingkai lembar memuat seluruh area yang sedang tampil di peta aplikasi. false = pakai fit():
   peta layar masih jauh (belum menunjuk satu lokasi) atau ukurannya belum ada. */
function followScreen() {
  const v = O.view, b = v && v.bounds;
  if (!b || v.zoom < 9 || !(b[2] > b[0] && b[3] > b[1])) return false;
  const { map } = page(), X0 = lon2X(b[0]), X1 = lon2X(b[2]), Y0 = lat2Y(b[1]), Y1 = lat2Y(b[3]);
  const cy = (Y0 + Y1) / 2, c = Math.cos(Y2lat(cy) * D2R);
  view = { cx: (X0 + X1) / 2, cy, n: niceScale(Math.max(100, (X1 - X0) * c / (map.w / 1000), (Y1 - Y0) * c / (map.h / 1000))) };
  return true;
}
/* Ada objek layer ini di dalam bingkai peta? (dipakai legenda) */
function inFrame(l, map) {
  const [X0, Y1] = toMerc(map, map.x, map.y), [X1, Y0] = toMerc(map, map.x + map.w, map.y + map.h);
  return l.geojson.features.some(f => {
    let a = 1e12, b = -1e12, c = 1e12, d = -1e12;
    eachCoord(f.geometry, p => { const X = lon2X(p[0]), Y = lat2Y(p[1]); a = Math.min(a, X); b = Math.max(b, X); c = Math.min(c, Y); d = Math.max(d, Y); });
    return b >= X0 && a <= X1 && d >= Y0 && c <= Y1;
  });
}

/* ---------- tile ---------- */
const TILES = new Map();
let onTile = () => {};
function decoded(img, decode, z) {
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height); decode(d.data, z); x.putImageData(d, 0, 0);
  return c;
}
function tile(url, decode, z, lama) {
  let t = TILES.get(url);
  if (t && !(t.fail && Date.now() - t.fail > 15000)) return t;
  const img = new Image(); t = { img, ok: false, fail: 0 };
  img.crossOrigin = 'anonymous';
  t.done = new Promise(res => {
    const end = ok => { clearTimeout(timer); t.ok = ok; if (!ok) t.fail = Date.now(); res(); onTile(); };
    const timer = setTimeout(() => end(false), lama ? 75000 : 20000);
    const item = t;
    img.onload = () => { if (decode) item.img = decoded(img, decode, z); end(true); }; img.onerror = () => end(false);
  });
  img.src = url; TILES.set(url, t);
  if (TILES.size > 5000) TILES.delete(TILES.keys().next().value);
  return t;
}
/* Daftar tile yang menutup bingkai `map` (mm) untuk lapisan `def` pada kerapatan `ppm` piksel per mm. */
function tilesFor(def, map, ppm, mpm, cx, cy) {
  const res = mpm / (def.text ? Math.min(ppm, 5.5) : ppm), sisi = def.ubin || 256;
  let z = Math.max(0, Math.min(def.max, Math.ceil(Math.log2(WORLD / (sisi * res)) - 0.4)));
  let list;
  for (;; z--) {
    const s = WORLD / 2 ** z, n = 2 ** z;
    const x0 = Math.floor((cx - map.w / 2 * mpm + WORLD / 2) / s), x1 = Math.floor((cx + map.w / 2 * mpm + WORLD / 2) / s);
    const y0 = Math.max(0, Math.floor((WORLD / 2 - cy - map.h / 2 * mpm) / s)), y1 = Math.min(n - 1, Math.floor((WORLD / 2 - cy + map.h / 2 * mpm) / s));
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 1200 && z > 0) continue;
    list = [];
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) list.push({ z, x: ((x % n) + n) % n, y, X: x * s - WORLD / 2, Y: WORLD / 2 - y * s, s });
    return list;
  }
}
function drawTiles(ctx, def, map, ppm, mpm, cx, cy, stats) {
  tilesFor(def, map, ppm, mpm, cx, cy).forEach(t => {
    const px = (map.x + map.w / 2 + (t.X - cx) / mpm) * ppm, py = (map.y + map.h / 2 - (t.Y - cy) / mpm) * ppm, d = t.s / mpm * ppm;
    const cur = tile(def.url(t.z, t.x, t.y, def.ubin), def.decode, t.z, def.lambat);
    if (cur.ok) { ctx.drawImage(cur.img, px, py, d + 0.6, d + 0.6); return; }
    // Tile belum ada: pakai potongan tile zoom lebih kecil yang sudah termuat.
    for (let up = 1; up <= 6 && up <= t.z; up++) {
      const p = TILES.get(def.url(t.z - up, t.x >> up, t.y >> up, def.ubin));
      if (p && p.ok) { const w = p.img.width / 2 ** up; ctx.drawImage(p.img, (t.x % 2 ** up) * w, (t.y % 2 ** up) * w, w, w, px, py, d + 0.6, d + 0.6); if (stats) stats.blur++; return; }
    }
    if (stats) stats.miss++;
  });
}

/* ---------- gambar ---------- */
const FONT = 'Arial, Helvetica, sans-serif';
function text(ctx, ppm, str, x, y, size, o = {}) {
  ctx.font = `${o.bold ? '700 ' : ''}${size * ppm}px ${FONT}`;
  ctx.fillStyle = o.color || '#111'; ctx.textAlign = o.align || 'left'; ctx.textBaseline = o.base || 'middle';
  if (o.halo) { ctx.strokeStyle = o.halo; ctx.lineWidth = size * ppm * 0.28; ctx.lineJoin = 'round'; ctx.strokeText(str, x * ppm, y * ppm); }
  ctx.fillText(str, x * ppm, y * ppm);
}
function wrap(ctx, ppm, str, size, width, bold) {
  ctx.font = `${bold ? '700 ' : ''}${size * ppm}px ${FONT}`;
  const out = [];
  String(str).split('\n').forEach(par => {
    let line = '';
    par.split(/\s+/).forEach(w => {
      const t = line ? line + ' ' + w : w;
      if (ctx.measureText(t).width > width * ppm && line) { out.push(line); line = w; } else line = t;
    });
    out.push(line);
  });
  return out;
}
const rect = (ctx, ppm, x, y, w, h, fill, stroke, lw) => { if (fill) { ctx.fillStyle = fill; ctx.fillRect(x * ppm, y * ppm, w * ppm, h * ppm); } if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw * ppm; ctx.strokeRect(x * ppm, y * ppm, w * ppm, h * ppm); } };
function marker(ctx, ppm, x, y, r, shape, fill, stroke, lw) {
  const X = x * ppm, Y = y * ppm, s = r * ppm; ctx.beginPath();
  if (shape === 'kotak') ctx.rect(X - s * 0.9, Y - s * 0.9, s * 1.8, s * 1.8);
  else if (shape === 'segitiga') { ctx.moveTo(X, Y - s * 1.2); ctx.lineTo(X + s * 1.1, Y + s * 0.8); ctx.lineTo(X - s * 1.1, Y + s * 0.8); ctx.closePath(); }
  else ctx.arc(X, Y, s, 0, 2 * Math.PI);
  ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = stroke; ctx.lineWidth = lw * ppm; ctx.stroke();
}
function drawLayer(ctx, ppm, map, k, l, labels) {
  const size = (l.size || 1.4) * k, lw = (l.width || 0.6) * k;
  const P = c => toPage(map, lon2X(c[0]), lat2Y(c[1]));
  const path = (pts, close) => { pts.forEach((c, i) => { const [x, y] = P(c); if (i) ctx.lineTo(x * ppm, y * ppm); else ctx.moveTo(x * ppm, y * ppm); }); if (close) ctx.closePath(); };
  const centre = pts => { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; pts.forEach(c => { const [x, y] = P(c); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }); return [(x0 + x1) / 2, (y0 + y1) / 2]; };
  const draw = (g, p) => {
    if (!g) return;
    const color = p._color || l.color, label = l.label !== false && p._label ? String(p._label) : '';
    if (g.type === 'GeometryCollection') return g.geometries.forEach(x => draw(x, p));
    if (g.type.startsWith('Multi')) return g.coordinates.forEach(c => draw({ type: g.type.slice(5), coordinates: c }, p));
    if (g.type === 'Point') {
      const [x, y] = P(g.coordinates); marker(ctx, ppm, x, y, size, l.shape, color, '#fff', 0.3 * k);
      if (label) labels.push([label, x + size + 0.8 * k, y, 'left']);
      return;
    }
    ctx.beginPath(); ctx.lineJoin = ctx.lineCap = 'round'; ctx.setLineDash(l.dashed ? [2.4 * k * ppm, 1.6 * k * ppm] : []);
    if (g.type === 'Polygon') {
      g.coordinates.forEach(r => path(r, true));
      ctx.globalAlpha = l.alpha == null ? 0.3 : l.alpha; ctx.fillStyle = color; ctx.fill('evenodd'); ctx.globalAlpha = 1;
    } else path(g.coordinates);
    ctx.strokeStyle = color; ctx.lineWidth = lw * ppm; ctx.stroke(); ctx.setLineDash([]);
    if (label && g.coordinates.length) { const [x, y] = centre(g.type === 'Polygon' ? g.coordinates[0] : g.coordinates); labels.push([label, x, y, 'center']); }
  };
  l.geojson.features.forEach(f => draw(f.geometry, f.properties || {}));
}
const DMS_STEPS = [1, 2, 5, 10, 15, 20, 30, 60, 120, 300, 600, 900, 1200, 1800, 3600, 7200, 18000, 36000].map(s => s / 3600);
const UTM_STEPS = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 200000, 500000];
function dms(v, pos, neg, step) {
  let s = Math.round(Math.abs(v) * 3600); const d = Math.floor(s / 3600); s -= d * 3600; const m = Math.floor(s / 60); s -= m * 60;
  const p = n => String(n).padStart(2, '0');
  return d + '°' + (step < 1 ? p(m) + '\'' : '') + (step < 1 / 60 ? p(s) + '"' : '') + ' ' + (v >= 0 ? pos : neg);
}
/* Grid: garis di dalam peta, label di margin luar bingkai (atas, bawah, kiri, kanan). */
function drawGrid(ctx, ppm, map, k) {
  const [X0, Y1] = toMerc(map, map.x, map.y), [X1, Y0] = toMerc(map, map.x + map.w, map.y + map.h);
  const lon0 = X2lon(X0), lon1 = X2lon(X1), lat0 = Y2lat(Y0), lat1 = Y2lat(Y1), lines = [];
  if (CFG.crs === 'utm' && lon1 - lon0 < 9) {
    const z = utmZone((lat0 + lat1) / 2, (lon0 + lon1) / 2);
    const cs = [[lat0, lon0], [lat0, lon1], [lat1, lon0], [lat1, lon1]].map(([a, o]) => TM.fwd(a, o, z));
    const e0 = Math.min(...cs.map(c => c[0])), e1 = Math.max(...cs.map(c => c[0])), n0 = Math.min(...cs.map(c => c[1])), n1 = Math.max(...cs.map(c => c[1]));
    const step = UTM_STEPS.find(s => (e1 - e0) / s <= 5) || 1e6, fmt = v => Math.round(v).toLocaleString('id-ID');
    for (let e = Math.ceil(e0 / step) * step; e <= e1; e += step) lines.push({ v: true, label: fmt(e) + ' mT', pts: Array.from({ length: 21 }, (_, i) => TM.inv(e, n0 + (n1 - n0) * i / 20, z)) });
    for (let n = Math.ceil(n0 / step) * step; n <= n1; n += step) lines.push({ v: false, label: fmt(n) + ' mU', pts: Array.from({ length: 21 }, (_, i) => TM.inv(e0 + (e1 - e0) * i / 20, n, z)) });
  } else {
    const step = DMS_STEPS.find(s => (lon1 - lon0) / s <= 5) || 20;
    for (let i = Math.ceil(lon0 / step); i * step <= lon1; i++) lines.push({ v: true, label: dms(i * step, 'BT', 'BB', step), pts: [[i * step, lat0], [i * step, lat1]] });
    for (let i = Math.ceil(lat0 / step); i * step <= lat1; i++) lines.push({ v: false, label: dms(i * step, 'LU', 'LS', step), pts: [[lon0, i * step], [lon1, i * step]] });
  }
  ctx.save(); ctx.beginPath(); ctx.rect(map.x * ppm, map.y * ppm, map.w * ppm, map.h * ppm); ctx.clip();
  const screen = lines.map(l => ({ l, p: l.pts.map(c => toPage(map, lon2X(c[0]), lat2Y(c[1]))) }));
  [['rgba(255,255,255,.7)', 0.45, []], ['rgba(20,20,20,.75)', 0.18, [1.6, 1.2]]].forEach(([c, w, dash]) => {
    ctx.strokeStyle = c; ctx.lineWidth = w * k * ppm; ctx.setLineDash(dash.map(d => d * k * ppm));
    screen.forEach(({ p }) => { ctx.beginPath(); p.forEach(([x, y], i) => i ? ctx.lineTo(x * ppm, y * ppm) : ctx.moveTo(x * ppm, y * ppm)); ctx.stroke(); });
  });
  ctx.restore(); ctx.setLineDash([]);
  const fs = 2.1 * k, off = 2.2 * k;
  screen.forEach(({ l, p }) => {
    const a = p[0], b = p[p.length - 1];
    if (l.v) [map.y - off, map.y + map.h + off].forEach(y => {
      const t = (y - a[1]) / (b[1] - a[1]), x = a[0] + (b[0] - a[0]) * Math.max(0, Math.min(1, t));
      if (x > map.x + 8 * k && x < map.x + map.w - 8 * k) text(ctx, ppm, l.label, x, y, fs, { align: 'center' });
    });
    else [map.x - off, map.x + map.w + off].forEach(x => {
      const t = (x - a[0]) / (b[0] - a[0]), y = a[1] + (b[1] - a[1]) * Math.max(0, Math.min(1, t));
      if (y > map.y + 8 * k && y < map.y + map.h - 8 * k) { ctx.save(); ctx.translate(x * ppm, y * ppm); ctx.rotate(-Math.PI / 2); text(ctx, ppm, l.label, 0, 0, fs, { align: 'center' }); ctx.restore(); }
    });
  });
}
function legendItems(map) {
  const items = allLayers().filter(l => !l.hide && inFrame(l, map)).map(l => ({ name: l.name, l }));
  Object.entries(overlayDefs()).forEach(([id, d]) => {
    if (!CFG.over[id]) return;
    // Legenda resmi layanan (gambar per kelas) diambil sekali; kotak legenda digambar ulang setelah tiba.
    if (!d.kelas && d.muatLegenda && !d.legenda && !d.menungguLegenda) { d.menungguLegenda = true; d.muatLegenda().then(ok => { if (ok && ui) redraw(); }); }
    if (!d.kelas && d.legenda && d.legenda.length) { items.push({ name: d.l, judul: true }); d.legenda.forEach(([img, name]) => items.push({ name, gambar: img })); return; }
    if (!d.kelas) { items.push({ name: d.l, overlay: d }); return; }
    items.push({ name: d.l, judul: true });
    d.kelas.forEach(([color, name]) => items.push({ name, overlay: { color } }));
  });
  return items;
}
const insetMpm = pg => Math.max(INSETS[CFG.inset][0], view.n * 8) / 1000 / Math.cos(Y2lat(view.cy) * D2R) * (55 * pg.k / Math.max(pg.boxes.inset.w, 1));
/* ---------- kotak analisis ---------- */
/* Indeks sudah dihitung aplikasi pemanggil (options.analysis) agar sama dengan tab Analisis.
   Kotak hanya menampilkan kelompok yang layernya tampil dan ada di dalam bingkai peta. */
const num2 = v => (typeof v === 'number' && isFinite(v)) ? v.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '–';
function analisisRows(map) {
  const layers = allLayers();
  return (O.analysis || []).filter(a => {
    const l = layers.find(x => x.id === a.id);
    return l ? !l.hide && inFrame(l, map) : true;
  });
}
/* Teks satu baris yang dipotong dengan elipsis bila lebih lebar dari ruangnya. */
function ellip(ctx, ppm, str, size, width, bold) {
  ctx.font = `${bold ? '700 ' : ''}${size * ppm}px ${FONT}`;
  let s = String(str ?? '');
  if (ctx.measureText(s).width <= width * ppm) return s;
  while (s.length > 2 && ctx.measureText(s + '…').width > width * ppm) s = s.slice(0, -1);
  return s.replace(/[\s,;]+$/, '') + '…';
}
function drawBox(ctx, ppm, pg, id, b, stats) {
  const k = pg.k, pad = 2 * k;
  // Aplikasi yang tidak mengirim data analisis tidak mendapat kotak kosong.
  if (id === 'analisis' && !(O.analysis || []).length) return;
  if (id !== 'logo') rect(ctx, ppm, b.x, b.y, b.w, b.h, '#fff', '#111', 0.3 * k);
  ctx.save(); ctx.beginPath(); ctx.rect(b.x * ppm, b.y * ppm, b.w * ppm, b.h * ppm); ctx.clip();
  if (id === 'title' || id === 'note') {
    const str = id === 'title' ? (CFG.title || O.title || 'PETA') : (CFG.note || 'Tulis teks di panel "Judul & teks".');
    let big = (id === 'title' ? 5 : 2.8) * k, lines;
    for (;; big *= 0.92) {
      lines = [];
      str.split('\n').forEach((par, i) => { const sub = id === 'title' && i; wrap(ctx, ppm, par, sub ? big * 0.66 : big, b.w - 2 * pad, id === 'title' && !i).forEach(s => lines.push([s, sub ? big * 0.66 : big, id === 'title' && !i])); });
      if (lines.reduce((t, l) => t + l[1] * 1.2, 0) <= b.h - pad || big < 1.8 * k) break;
    }
    let y = b.y + (id === 'title' ? (b.h - lines.reduce((t, l) => t + l[1] * 1.2, 0)) / 2 : pad);
    lines.forEach(([s, size, bold]) => { text(ctx, ppm, s, id === 'title' ? b.x + b.w / 2 : b.x + pad, y + size * 0.6, size, { bold, align: id === 'title' ? 'center' : 'left' }); y += size * 1.2; });
  } else if (id === 'legend') {
    text(ctx, ppm, CFG.legendTitle, b.x + pad, b.y + pad + 2 * k, 3.4 * k, { bold: true });
    const items = legendItems(pg.map), top = b.y + pad + 5.5 * k, avail = b.y + b.h - top - pad * 0.5;
    let fs = 2.6 * k, cols = 1, rows;
    for (let i = 0; i < 40; i++) { rows = Math.max(1, Math.floor(avail / (fs * 1.75))); cols = Math.max(1, Math.ceil(items.length / rows)); if (cols === 1 || (b.w / cols > fs * 13) || fs < 1.4 * k) break; fs *= 0.93; }
    const cw = (b.w - pad) / cols;
    if (!items.length) text(ctx, ppm, 'Tidak ada data di area ini.', b.x + pad, top + 2 * k, fs, { color: '#666' });
    items.forEach((it, i) => {
      const x = b.x + pad + Math.floor(i / rows) * cw, y = top + (i % rows) * fs * 1.75 + fs * 0.85, sw = fs * 1.9;
      if (it.judul) { text(ctx, ppm, ellip(ctx, ppm, it.name, fs, cw - 2 * k, true), x, y, fs, { bold: true }); return; }
      if (it.gambar) { if (it.gambar.naturalWidth) ctx.drawImage(it.gambar, (x + (sw - fs * 1.3) / 2) * ppm, (y - fs * 0.65) * ppm, fs * 1.3 * ppm, fs * 1.3 * ppm); }
      else if (it.overlay) rect(ctx, ppm, x, y - fs * 0.55, sw, fs * 1.1, it.overlay.color);
      else {
        const l = it.l;
        if (l.kind === 'point') marker(ctx, ppm, x + sw / 2, y, fs * 0.55, l.shape, l.color, '#fff', 0.2 * k);
        else if (l.kind === 'line') { ctx.setLineDash(l.dashed ? [1.4 * k * ppm, k * ppm] : []); ctx.beginPath(); ctx.moveTo(x * ppm, y * ppm); ctx.lineTo((x + sw) * ppm, y * ppm); ctx.strokeStyle = l.color; ctx.lineWidth = 0.8 * k * ppm; ctx.stroke(); ctx.setLineDash([]); }
        else { ctx.globalAlpha = Math.max(0.3, l.alpha == null ? 0.3 : l.alpha); rect(ctx, ppm, x, y - fs * 0.6, sw, fs * 1.2, l.color); ctx.globalAlpha = 1; rect(ctx, ppm, x, y - fs * 0.6, sw, fs * 1.2, null, l.color, 0.35 * k); }
      }
      let name = it.name; ctx.font = `${fs * ppm}px ${FONT}`;
      while (name.length > 4 && ctx.measureText(name).width > (cw - sw - 2.5 * k) * ppm) name = name.slice(0, -2) + '…';
      text(ctx, ppm, name, x + sw + 1.5 * k, y, fs);
    });
  } else if (id === 'scale') {
    const h = Math.min(b.h, b.w * 0.5), ax = b.x + pad + 4 * k, ay = b.y + b.h / 2 - h * 0.12;
    ctx.beginPath(); ctx.moveTo(ax * ppm, (ay - h * 0.3) * ppm); ctx.lineTo((ax + h * 0.13) * ppm, (ay + h * 0.2) * ppm); ctx.lineTo(ax * ppm, (ay + h * 0.09) * ppm); ctx.lineTo((ax - h * 0.13) * ppm, (ay + h * 0.2) * ppm); ctx.closePath(); ctx.fillStyle = '#111'; ctx.fill();
    text(ctx, ppm, 'U', ax, ay + h * 0.36, 3.2 * k, { bold: true, align: 'center' });
    const x = ax + h * 0.13 + 4 * k, wmax = b.x + b.w - x - pad - 4 * k, ground = view.n / 1000; // meter di lapangan per mm kertas
    let d = 10 ** Math.floor(Math.log10(wmax * ground)); d *= [5, 4, 2.5, 2, 1].find(m => m * d <= wmax * ground) || 1;
    const bw = d / ground, y = b.y + b.h * 0.52, seg = bw / 4;
    text(ctx, ppm, 'Skala 1 : ' + Math.round(view.n).toLocaleString('id-ID'), x, b.y + b.h * 0.24, 3 * k, { bold: true });
    for (let i = 0; i < 4; i++) rect(ctx, ppm, x + i * seg, y, seg, 1.6 * k, i % 2 ? '#fff' : '#111', '#111', 0.2 * k);
    const unit = d >= 1000 ? 'km' : 'm', val = v => (unit === 'km' ? v / 1000 : v).toLocaleString('id-ID');
    [0, 0.5, 1].forEach(f => text(ctx, ppm, val(d * f) + (f === 1 ? ' ' + unit : ''), x + bw * f, y + 4.2 * k, 2.3 * k, { align: 'center' }));
    text(ctx, ppm, CFG.crs === 'utm' ? `UTM zona ${utmZone(Y2lat(view.cy), X2lon(view.cx)).z}${view.cy < 0 ? 'S' : 'U'}, WGS 84` : 'Lintang/bujur, WGS 84', x, b.y + b.h - 2.8 * k, 2.1 * k, { color: '#333' });
  } else if (id === 'inset') {
    const mpm = insetMpm(pg);
    rect(ctx, ppm, b.x, b.y, b.w, b.h, '#dbe9f4');
    drawTiles(ctx, BASEMAPS.esritopo, b, ppm, mpm, view.cx, view.cy, stats);
    const main = mercPerMm(), w = pg.map.w * main / mpm, h = pg.map.h * main / mpm, cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    if (w > 2.5 * k) rect(ctx, ppm, cx - w / 2, cy - h / 2, w, h, 'rgba(230,40,40,.18)', '#d11', 0.5 * k);
    else marker(ctx, ppm, cx, cy, 1.6 * k, 'kotak', '#e22', '#fff', 0.4 * k);
    rect(ctx, ppm, b.x, b.y, b.w, b.h, null, '#111', 0.6 * k);
  } else if (id === 'source') {
    // Sumber data dan kredit peta bisa diubah pengguna: ketuk kotak ini, atau isi di panel "Sumber & kredit".
    const attr = [BASEMAPS[CFG.basemap].attr, ...Object.entries(overlayDefs()).filter(([i]) => CFG.over[i]).map(([, d]) => d.attr)].filter(Boolean);
    const kredit = CFG.credit == null ? attr.join('; ') : CFG.credit;
    const str = [(CFG.source || O.source || ''), kredit].filter(s => s && s.trim()).join('\n');
    let fs = 2.3 * k, lines;
    for (;; fs *= 0.92) { lines = wrap(ctx, ppm, str, fs, b.w - 2 * pad); if (lines.length * fs * 1.25 <= b.h - 5.5 * k || fs < 1.3 * k) break; }
    text(ctx, ppm, 'Sumber:', b.x + pad, b.y + pad + 1.2 * k, 2.7 * k, { bold: true });
    lines.forEach((s, i) => text(ctx, ppm, s, b.x + pad, b.y + pad + 4.6 * k + i * fs * 1.25, fs));
  } else if (id === 'analisis') {
    const list = analisisRows(pg.map), x0 = b.x + pad, w = b.w - 2 * pad, top = b.y + pad + 8.6 * k, bottom = b.y + b.h - pad * 0.7;
    text(ctx, ppm, 'Analisis keanekaragaman', x0, b.y + pad + 2.1 * k, 3.1 * k, { bold: true });
    text(ctx, ppm, 'Indeks dari catatan jenis di area peta', x0, b.y + pad + 5.4 * k, 1.9 * k, { color: '#555' });
    if (!list.length) text(ctx, ppm, 'Belum ada data jenis di area ini.', x0, top + 2 * k, 2.2 * k, { color: '#666' });
    else {
      const nameW = w * 0.3, cw = (w - nameW) / 6, cols = ['Taksa', 'S', 'N', "H'", 'E', 'D', 'R'];
      let fs = 2.2 * k;
      for (; fs > 1.15 * k; fs *= 0.93) if (list.length * fs * 1.5 + fs * 4.2 <= bottom - top) break;
      const rowH = fs * 1.55;
      let y = top + fs * 0.9;
      text(ctx, ppm, ellip(ctx, ppm, cols[0], fs * 0.95, nameW, true), x0, y, fs * 0.95, { bold: true });
      cols.slice(1).forEach((c, i) => text(ctx, ppm, c, x0 + nameW + cw * (i + 0.5), y, fs * 0.95, { bold: true, align: 'center' }));
      y += fs * 0.85;
      ctx.strokeStyle = '#111'; ctx.lineWidth = 0.25 * k * ppm;
      ctx.beginPath(); ctx.moveTo(x0 * ppm, y * ppm); ctx.lineTo((x0 + w) * ppm, y * ppm); ctx.stroke();
      list.forEach(a => {
        y += rowH;
        text(ctx, ppm, ellip(ctx, ppm, a.name, fs, nameW - 1.5 * k, false), x0, y, fs);
        [a.S, a.N, num2(a.H), num2(a.E), num2(a.D), num2(a.R)].forEach((v, i) => text(ctx, ppm, String(v ?? '–'), x0 + nameW + cw * (i + 0.5), y, fs, { align: 'center' }));
      });
      // Jenis terbanyak per kelompok dicetak bila masih ada ruang di bawah tabel.
      const sy = y + fs * 1.25;
      if (list.some(a => (a.top || []).length) && sy + list.length * fs * 1.1 <= bottom) {
        ctx.beginPath(); ctx.moveTo(x0 * ppm, (sy - fs * 0.5) * ppm); ctx.lineTo((x0 + w) * ppm, (sy - fs * 0.5) * ppm); ctx.stroke();
        list.forEach((a, i) => {
          const str = a.top && a.top.length ? `${a.name}: ${a.top.join(', ')}` : a.name;
          text(ctx, ppm, ellip(ctx, ppm, str, fs * 0.85, w, false), x0, sy + fs * 0.6 + i * fs * 1.1, fs * 0.85, { color: '#333' });
        });
      }
    }
  } else if (id === 'logo') {
    if (!logoImgs.length) { if (!stats) { rect(ctx, ppm, b.x, b.y, b.w, b.h, null, '#c33', 0.2 * k); text(ctx, ppm, 'LOGO (tambahkan di panel)', b.x + b.w / 2, b.y + b.h / 2, 2.4 * k, { align: 'center', color: '#c33' }); } }
    else {
      const gap = 2 * k, ws = logoImgs.map(i => i.width / i.height * b.h), total = ws.reduce((a, c) => a + c, 0) + gap * (ws.length - 1), f = Math.min(1, b.w / total);
      let x = b.x + (b.w - total * f) / 2;
      logoImgs.forEach((img, i) => { ctx.drawImage(img, x * ppm, (b.y + b.h * (1 - f) / 2) * ppm, ws[i] * f * ppm, b.h * f * ppm); x += (ws[i] + gap) * f; });
    }
  }
  ctx.restore();
}
/* Satu-satunya fungsi penggambar lembar: dipakai pratinjau (stats = null) dan ekspor. */
function render(ctx, ppm, stats) {
  const pg = page(), { map, k } = pg, mpm = mercPerMm();
  rect(ctx, ppm, 0, 0, pg.W, pg.H, '#fff');
  ctx.save(); ctx.beginPath(); ctx.rect(map.x * ppm, map.y * ppm, map.w * ppm, map.h * ppm); ctx.clip();
  rect(ctx, ppm, map.x, map.y, map.w, map.h, CFG.basemap === 'none' ? '#fff' : '#dbe3e8');
  if (CFG.basemap !== 'none') drawTiles(ctx, BASEMAPS[CFG.basemap], map, ppm, mpm, view.cx, view.cy, stats);
  Object.entries(overlayDefs()).forEach(([id, d]) => { if (CFG.over[id]) { ctx.globalAlpha = CFG.over[id]; drawTiles(ctx, d, map, ppm, mpm, view.cx, view.cy, stats); ctx.globalAlpha = 1; } });
  const labels = [], vis = allLayers().filter(l => !l.hide), order = { polygon: 0, line: 1, point: 2 };
  vis.sort((a, b) => (order[a.kind] ?? 1) - (order[b.kind] ?? 1)).forEach(l => drawLayer(ctx, ppm, map, k, l, labels));
  const used = [];
  labels.forEach(([s, x, y, align]) => {
    const fs = 2.3 * k; ctx.font = `700 ${fs * ppm}px ${FONT}`;
    const w = ctx.measureText(s).width / ppm, x0 = align === 'center' ? x - w / 2 : x;
    if (used.some(u => x0 < u[0] + u[2] && x0 + w > u[0] && y - fs / 2 < u[1] + fs && y + fs / 2 > u[1])) return;
    used.push([x0, y - fs / 2, w]); text(ctx, ppm, s, x, y, fs, { bold: true, align, halo: '#fff' });
  });
  ctx.restore();
  if (CFG.grid) drawGrid(ctx, ppm, map, k);
  rect(ctx, ppm, map.x, map.y, map.w, map.h, null, '#111', 0.5 * k);
  Object.keys(ELEMENTS).forEach(id => { if (!CFG.off[id]) drawBox(ctx, ppm, pg, id, pg.boxes[id], stats); });
  rect(ctx, ppm, 3 * k, 3 * k, pg.W - 6 * k, pg.H - 6 * k, null, '#111', 0.6 * k);
}

/* ---------- ekspor ---------- */
function exportSize() {
  const pg = page(), limit = navigator.maxTouchPoints > 0 ? 16e6 : 36e6;
  const ppm = Math.min(300 / 25.4, Math.sqrt(limit / (pg.W * pg.H)));
  return { pg, ppm, w: Math.round(pg.W * ppm), h: Math.round(pg.H * ppm), dpi: Math.round(ppm * 25.4) };
}
async function exportCanvas(progress) {
  const { pg, ppm, w, h } = exportSize(), c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Memori tidak cukup untuk ukuran ini. Pilih kertas yang lebih kecil.');
  // Semua tile resolusi cetak (peta, layer tematik, inset) dimuat dulu, baru lembar digambar.
  const urls = new Map();
  const need = (def, box, mpm) => tilesFor(def, box, ppm, mpm, view.cx, view.cy).forEach(t => urls.set(def.url(t.z, t.x, t.y, def.ubin), [def.decode, t.z, def.lambat]));
  if (CFG.basemap !== 'none') need(BASEMAPS[CFG.basemap], pg.map, mercPerMm());
  Object.entries(overlayDefs()).forEach(([id, d]) => { if (CFG.over[id]) need(d, pg.map, mercPerMm()); });
  if (!CFG.off.inset) need(BASEMAPS.esritopo, pg.boxes.inset, insetMpm(pg));
  const queue = [...urls], total = queue.length; let done = 0;
  await Promise.all(Array.from({ length: 8 }, async () => { while (queue.length) { const [url, [decode, z, lama]] = queue.pop(); await tile(url, decode, z, lama).done; progress(++done, total); } }));
  const stats = { miss: 0, blur: 0 };
  render(ctx, ppm, stats);
  return { canvas: c, stats, pg };
}
const toBlob = (c, type, q) => new Promise((ok, fail) => c.toBlob(b => b ? ok(b) : fail(new Error('Gagal membuat gambar.')), type, q));
/* PDF satu halaman berisi gambar JPEG, ukuran halaman sama dengan kertas. */
async function pdfBlob(canvas, wmm, hmm) {
  const jpg = new Uint8Array(await (await toBlob(canvas, 'image/jpeg', 0.93)).arrayBuffer());
  const W = (wmm * 72 / 25.4).toFixed(2), H = (hmm * 72 / 25.4).toFixed(2), enc = new TextEncoder(), parts = [], offs = [];
  let len = 0;
  const put = d => { const u = typeof d === 'string' ? enc.encode(d) : d; parts.push(u); len += u.length; };
  const obj = (n, body, stream) => { offs[n] = len; put(`${n} 0 obj\n${body}\n`); if (stream) { put('stream\n'); put(stream); put('\nendstream\n'); } put('endobj\n'); };
  const content = `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`;
  put('%PDF-1.4\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
  obj(4, `<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>`, jpg);
  obj(5, `<< /Length ${content.length} >>`, content);
  const xref = len;
  put('xref\n0 6\n0000000000 65535 f \n' + offs.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join(''));
  put(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
}
let lastFile = null;
async function doExport(kind) {
  const st = ui.querySelector('#lpStatus'), share = ui.querySelector('#lpShare');
  const buttons = ui.querySelectorAll('[data-export]');
  buttons.forEach(b => { b.disabled = true; }); share.hidden = true;
  try {
    st.textContent = 'Menyiapkan…';
    const { canvas, stats, pg } = await exportCanvas((d, t) => { st.textContent = `Memuat peta ${d}/${t}…`; });
    const blob = kind === 'pdf' ? await pdfBlob(canvas, pg.W, pg.H) : await toBlob(canvas, kind === 'png' ? 'image/png' : 'image/jpeg', 0.93);
    const d = new Date(), stamp = d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
    const base = (CFG.title || O.title || 'peta').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60).replace(/^-|-$/g, '') || 'peta';
    const name = `${base}_${CFG.paper}_${stamp}.${kind === 'jpeg' ? 'jpg' : kind}`;
    lastFile = new File([blob], name, { type: blob.type });
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name; ui.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    st.textContent = `${name} diunduh (${canvas.width} × ${canvas.height} px).` + (stats.miss || stats.blur ? ` Perhatian: ${stats.miss + stats.blur} potongan peta dasar tidak termuat penuh (periksa sinyal, lalu unduh ulang).` : '');
    share.hidden = !(navigator.canShare && navigator.canShare({ files: [lastFile] }));
    canvas.width = canvas.height = 0;
  } catch (e) { st.textContent = 'Gagal: ' + (e.message || e); }
  buttons.forEach(b => { b.disabled = false; });
}

/* ---------- antarmuka ---------- */
const CSS = `
.lp{position:fixed;inset:0;z-index:100000;display:flex;background:#e9edf0;color:#17232b;font:14px/1.4 system-ui,sans-serif;touch-action:pan-x pan-y}
.lp *{box-sizing:border-box}
.lp-side{width:330px;flex:none;display:flex;flex-direction:column;background:#fff;border-right:1px solid #cfd8dd;min-height:0}
.lp-head{display:flex;align-items:center;gap:8px;padding:10px 12px;background:#14332a;color:#fff}
.lp-head b{flex:1;font-size:16px}
.lp-scroll{overflow:auto;padding:4px 12px 24px;flex:1;-webkit-overflow-scrolling:touch}
.lp details{border-bottom:1px solid #e1e7ea;padding:6px 0}
.lp summary{font-weight:700;cursor:pointer;padding:6px 0}
.lp label{display:block;margin:6px 0 2px;font-size:12px;color:#4a5b66}
.lp input[type=text],.lp input[type=number],.lp input[type=url],.lp select,.lp textarea{width:100%;padding:7px 8px;border:1px solid #b9c6cd;border-radius:7px;background:#fff;color:#17232b;font:inherit}
.lp button{font:inherit;padding:8px 12px;border-radius:8px;border:1px solid #14332a;background:#fff;color:#14332a;cursor:pointer}
.lp button.go{background:#14332a;color:#fff}
.lp button:disabled{opacity:.5}
.lp-row{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin:6px 0}
.lp-row>.grow{flex:1;min-width:0}
.lp .lp-check{display:flex;gap:8px;align-items:center;font-size:13px;color:#17232b;margin:5px 0}
.lp-layer{display:grid;grid-template-columns:auto 34px 1fr auto;gap:6px;align-items:center;margin:6px 0}
.lp-layer input[type=color]{width:34px;height:30px;padding:0;border:0;background:none}
.lp-layer .lp-sub{grid-column:2/5;display:flex;gap:10px;align-items:center;font-size:12px}
.lp-layer .lp-sub select{width:auto;padding:3px}
.lp-stage{flex:1;min-width:0;min-height:0;display:flex;align-items:center;justify-content:center;padding:14px;overflow:hidden;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
.lp-stage canvas{background:#fff;box-shadow:0 3px 18px rgba(0,0,0,.25);cursor:grab}
.lp-hint{font-size:12px;color:#5a6b75;margin:6px 0}
.lp-stage{position:relative}
.lp-msg{position:absolute;left:12px;right:12px;bottom:12px;padding:10px 14px;border-radius:10px;background:#14332a;color:#fff;font-size:13px}
.lp-msg[hidden]{display:none}
/* Ubah sumber langsung dari lembar: kotak sumber diketuk lalu muncul isian. */
.lp-modal{position:fixed;inset:0;z-index:40;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(8,18,24,.55)}
.lp-card{width:100%;max-width:430px;max-height:90%;overflow:auto;background:#fff;color:#17232b;border-radius:12px;padding:14px 16px;box-shadow:0 10px 34px rgba(0,0,0,.35)}
.lp-card b{display:block;font-size:15px;margin:0 0 6px}
.lp-card label{display:block;font-size:12px;color:#5a6b75;margin:10px 0 3px}
.lp-card textarea{width:100%;box-sizing:border-box;padding:8px;border:1px solid #cfd8dd;border-radius:8px;font:13px/1.4 inherit;color:#17232b;background:#fff}
.lp-card .lp-row{margin-top:12px}
@media (max-width:760px){.lp{flex-direction:column-reverse}.lp-side{width:100%;height:52%;border-right:0;border-top:1px solid #cfd8dd}.lp-stage{padding:6px}}
`;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const opts = (map, cur, label) => Object.keys(map).map(k => `<option value="${k}"${k === cur ? ' selected' : ''}>${esc(label(map[k], k))}</option>`).join('');
function panelHTML() {
  return `
  <details open><summary>Kertas</summary>
    <div class="lp-row"><div class="grow"><label>Ukuran</label><select data-c="paper">${opts(PAPERS, CFG.paper, (v, k) => k)}</select></div>
      <div class="grow"><label>Orientasi</label><select data-c="orient">${opts({ landscape: 'Mendatar', portrait: 'Tegak' }, CFG.orient, v => v)}</select></div></div>
    <label>Susunan</label><select data-c="tpl">${opts({ auto: 'Otomatis', kanan: 'Keterangan di kanan', bawah: 'Keterangan di bawah', penuh: 'Peta penuh, kotak mengambang', desa: 'Peta Desa (Perka BIG 3/2016)' }, CFG.tpl, v => v)}</select>
  </details>
  <details open><summary>Peta</summary>
    <label>Peta dasar</label><select data-c="basemap">${opts(BASEMAPS, CFG.basemap, v => v.l)}</select>
    <label>Skala 1 :</label><div class="lp-row"><input type="number" class="grow" id="lpScale" min="100" step="100"><button type="button" data-a="scale">Terapkan</button><button type="button" data-a="fit">Pas data</button></div>
    <label class="lp-check"><input type="checkbox" data-c="grid"${CFG.grid ? ' checked' : ''}>Grid koordinat</label>
    <label>Sistem koordinat grid</label><select data-c="crs">${opts({ geo: 'Lintang/bujur', utm: 'UTM (zona otomatis)' }, CFG.crs, v => v)}</select>
    <p class="lp-hint">Geser peta untuk memindahkan, cubit atau gulir untuk memperbesar. Kotak judul, legenda, dll. bisa digeser; tarik titik biru di sudutnya untuk mengubah ukuran.</p>
  </details>
  <details open><summary>Layer data</summary><div id="lpLayers"></div>
    <div class="lp-row"><button type="button" data-a="import">+ Tambah data (GeoJSON, KML, KMZ, GPX, SHP .zip)</button></div>
  </details>
  <details><summary>Layer tematik (perlu sinyal)</summary><div id="lpOver"></div>
    <label>Tambah server: nama</label><input type="text" id="lpXName">
    <label>URL XYZ ({z}/{x}/{y}) atau WMS</label><input type="url" id="lpXUrl" placeholder="https://…">
    <label>Nama layer (khusus WMS)</label><input type="text" id="lpXWms">
    <div class="lp-row"><button type="button" data-a="addserver">Tambah server</button></div>
  </details>
  <details open><summary>Sumber &amp; kredit</summary>
    <label>Sumber data (bisa diedit; ketuk kotak Sumber di pratinjau untuk mengubah)</label><textarea rows="3" data-c="source" placeholder="Kosong karena belum ada data survei. Tulis bila perlu.">${esc(CFG.source || O.source)}</textarea>
    <label>Kredit peta (kosong = kredit peta dasar otomatis)</label><textarea rows="2" data-c="credit" placeholder="${esc(BASEMAPS[CFG.basemap].attr)}&#10;contoh: Survei lapangan 2026 (Tim KEHATI)">${esc(CFG.credit == null ? '' : CFG.credit)}</textarea>
    <div class="lp-row"><button type="button" data-a="creditauto">Pakai kredit otomatis</button></div>
  </details>
  <details><summary>Judul &amp; teks</summary>
    <label>Judul (baris pertama besar)</label><textarea rows="3" data-c="title">${esc(CFG.title || O.title)}</textarea>
    <label>Judul legenda</label><input type="text" data-c="legendTitle" value="${esc(CFG.legendTitle)}">
    <label>Teks bebas (tampilkan lewat "Isi lembar")</label><textarea rows="2" data-c="note">${esc(CFG.note)}</textarea>
    <label>Cakupan peta inset</label><select data-c="inset">${opts(INSETS, CFG.inset, v => v[1])}</select>
  </details>
  <details><summary>Logo</summary>
    <div class="lp-row"><button type="button" data-a="logo">+ Tambah logo</button><button type="button" data-a="nologo">Hapus semua logo</button></div>
  </details>
  <details><summary>Isi lembar</summary>${Object.entries(ELEMENTS).filter(([id]) => adaKotak(id)).map(([id, l]) =>`<label class="lp-check"><input type="checkbox" data-el="${id}"${CFG.off[id] ? '' : ' checked'}>${l}</label>`).join('')}
    <div class="lp-row"><button type="button" data-a="reset">Kembalikan posisi kotak</button></div>
  </details>
  <details open><summary>Unduh</summary>
    <div class="lp-row"><button type="button" class="go" data-export="pdf">PDF</button><button type="button" data-export="png">PNG</button><button type="button" data-export="jpeg">JPEG</button></div>
    <p class="lp-hint" id="lpSize"></p>
    <p class="lp-hint" id="lpStatus" role="status"></p>
    <button type="button" id="lpShare" data-a="share" hidden>Bagikan file</button>
  </details>`;
}
function renderLists() {
  ui.querySelector('#lpLayers').innerHTML = allLayers().map(l => `<div class="lp-layer" data-id="${esc(l.id)}">
      <input type="checkbox" data-l="show"${l.hide ? '' : ' checked'} aria-label="Tampilkan"><input type="color" data-l="color" value="${esc(l.color)}" aria-label="Warna">
      <input type="text" data-l="name" value="${esc(l.name)}" aria-label="Nama di legenda">${l.imported ? '<button type="button" data-a="dellayer" aria-label="Hapus layer">✕</button>' : '<span></span>'}
      <div class="lp-sub"><label class="lp-check"><input type="checkbox" data-l="label"${l.label !== false ? ' checked' : ''}>Label</label>
      ${l.kind === 'point' ? `<select data-l="shape" aria-label="Bentuk">${opts({ lingkaran: 'Lingkaran', kotak: 'Kotak', segitiga: 'Segitiga' }, l.shape || 'lingkaran', v => v)}</select>` : ''}
      <select data-l="${l.kind === 'point' ? 'size' : 'width'}" aria-label="Ukuran">${(l.kind === 'point' ? [[0.9, 'Kecil'], [1.4, 'Sedang'], [2.2, 'Besar']] : [[0.3, 'Tipis'], [0.6, 'Sedang'], [1.2, 'Tebal']]).map(([v, t]) => `<option value="${v}"${(l.kind === 'point' ? l.size || 1.4 : l.width || 0.6) === v ? ' selected' : ''}>${t}</option>`).join('')}</select></div></div>`).join('') || '<p class="lp-hint">Belum ada data.</p>';
  const barisOver = ([id, d]) => `<div class="lp-row"><label class="lp-check grow"><input type="checkbox" data-o="${id}"${CFG.over[id] ? ' checked' : ''}>${esc(d.l)}${d.ket ? ` <small>(${esc(d.ket)})</small>` : ''}</label>${CFG.over[id] ? `<input type="range" data-oa="${id}" min="0.2" max="1" step="0.1" value="${CFG.over[id]}" aria-label="Kepekatan" style="width:90px">` : ''}${OVERLAYS[id] ? '' : `<button type="button" data-a="delserver" data-id="${id}">✕</button>`}</div>`;
  const semua = Object.entries(overlayDefs()), grup = (window.LayerTematik || { GRUP: {} }).GRUP;
  ui.querySelector('#lpOver').innerHTML = Object.entries(grup).map(([g, judul]) => `<div class="lp-grup"><small><b>${esc(judul)}</b></small></div>` + semua.filter(([, d]) => d.g === g).map(barisOver).join('')).join('') +
    (semua.some(([id, d]) => d.g === 'katalog' && CFG.over[id]) ? '<div class="lp-grup"><small><b>Dari daftar lengkap</b></small></div>' + semua.filter(([id, d]) => d.g === 'katalog' && CFG.over[id]).map(barisOver).join('') : '') +
    semua.filter(([, d]) => !d.g).map(barisOver).join('');
}
/* ---------- pratinjau ---------- */
let ppmView = 3;
function paint() {
  raf = 0; if (!ui) return;
  const stage = ui.querySelector('.lp-stage'), c = stage.querySelector('canvas'), pg = page();
  const sw = stage.clientWidth - 14, sh = stage.clientHeight - 14;
  if (sw < 40 || sh < 40) return;
  ppmView = Math.min(sw / pg.W, sh / pg.H);
  const dpr = Math.min(2.5, window.devicePixelRatio || 1), w = Math.round(pg.W * ppmView * dpr), h = Math.round(pg.H * ppmView * dpr);
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; c.style.width = pg.W * ppmView + 'px'; c.style.height = pg.H * ppmView + 'px'; }
  const ctx = c.getContext('2d'), ppm = ppmView * dpr;
  render(ctx, ppm, null);
  if (sel && !CFG.off[sel]) {
    const b = pg.boxes[sel];
    rect(ctx, ppm, b.x, b.y, b.w, b.h, null, '#1976d2', 0.6 * pg.k);
    marker(ctx, ppm, b.x + b.w, b.y + b.h, 7 / ppmView, 'lingkaran', '#1976d2', '#fff', 2 / ppmView);
  }
  const inp = ui.querySelector('#lpScale'); if (document.activeElement !== inp) inp.value = Math.round(view.n);
  const s = exportSize(); ui.querySelector('#lpSize').textContent = `Hasil: ${s.w} × ${s.h} px (${s.dpi} dpi), kertas ${CFG.paper}.`;
}
const redraw = () => { if (!raf && ui) raf = requestAnimationFrame(paint); };

function pointer(c) {
  const pts = new Map(); let drag = null;
  const mm = e => { const r = c.getBoundingClientRect(), pg = page(); return [(e.clientX - r.left) / r.width * pg.W, (e.clientY - r.top) / r.height * pg.H]; };
  // Titik bumi di bawah (x0, y0) dipindah ke (x1, y1) sambil skala dikali f.
  const zoomMove = (x0, y0, x1, y1, f) => {
    const { map } = page(), [X, Y] = toMerc(map, x0, y0), n = Math.max(100, Math.min(8e7, view.n * f)), m = mercPerMm() * (n / view.n);
    view.n = n; view.cx = X - (x1 - map.x - map.w / 2) * m; view.cy = Y + (y1 - map.y - map.h / 2) * m; redraw();
  };
  const panFrom = (x, y) => ({ type: 'map', x, y, cx: view.cx, cy: view.cy });
  const saveBox = (pg, id, b) => { (CFG.boxes[pg.key] || (CFG.boxes[pg.key] = {}))[id] = [b.x, b.y, b.w, b.h]; };
  // Jari kedua berarti cubit: kotak yang sempat tergeser jari pertama dikembalikan.
  const undoBox = () => {
    if (!drag || !drag.moved || !drag.id) return;
    const key = page().key;
    if (drag.saved) CFG.boxes[key][drag.id] = drag.saved; else delete CFG.boxes[key][drag.id];
  };
  // Didengarkan di seluruh area pratinjau: di HP lembarnya kecil, jari sering jatuh di sekitarnya.
  const stage = c.parentElement;
  stage.addEventListener('pointerdown', e => {
    stage.setPointerCapture(e.pointerId); pts.set(e.pointerId, mm(e));
    if (pts.size > 1) { undoBox(); drag = { type: 'pinch' }; sel = null; redraw(); return; }
    const [x, y] = mm(e), pg = page(), tol = 12 / ppmView;
    const inside = b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
    if (sel && !CFG.off[sel]) { const b = pg.boxes[sel]; if (Math.hypot(x - b.x - b.w, y - b.y - b.h) < tol) { drag = { type: 'size', id: sel, b: { ...b }, x, y }; return; } }
    const id = Object.keys(ELEMENTS).reverse().find(i => !CFG.off[i] && adaKotak(i) && inside(pg.boxes[i]));
    sel = id || null;
    drag = id ? { type: 'box', id, b: { ...pg.boxes[id] }, x, y } : inside(pg.map) ? panFrom(x, y) : null;
    if (drag && drag.id) drag.saved = (CFG.boxes[pg.key] || {})[drag.id];
    redraw();
  });
  stage.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return;
    const before = [...pts.values()], p = mm(e); pts.set(e.pointerId, p);
    if (!drag) return;
    if (drag.type === 'pinch') {
      const after = [...pts.values()]; if (after.length < 2) return;
      const d = a => Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]);
      const mid = a => [(a[0][0] + a[1][0]) / 2, (a[0][1] + a[1][1]) / 2];
      if (d(before) > 1 && d(after) > 1) {
        const { map } = page(), [x0, y0] = mid(before), [x1, y1] = mid(after);
        const x = Math.max(map.x, Math.min(map.x + map.w, x0)), y = Math.max(map.y, Math.min(map.y + map.h, y0));
        zoomMove(x, y, x + x1 - x0, y + y1 - y0, d(before) / d(after));
      }
      return;
    }
    const dx = p[0] - drag.x, dy = p[1] - drag.y, pg = page();
    if (drag.type === 'map') { view.cx = drag.cx - dx * mercPerMm(); view.cy = drag.cy + dy * mercPerMm(); }
    else {
      const b = { ...drag.b };
      if (drag.type === 'box') { b.x = Math.max(0, Math.min(pg.W - b.w, b.x + dx)); b.y = Math.max(0, Math.min(pg.H - b.h, b.y + dy)); }
      else { b.w = Math.max(20 * pg.k, b.w + dx); b.h = Math.max(9 * pg.k, b.h + dy); }
      saveBox(pg, drag.id, b); drag.moved = true;
    }
    redraw();
  });
  const up = e => {
    if (!pts.delete(e.pointerId)) return;
    if (!pts.size) {
      // Ketukan (tanpa geser) pada kotak Sumber membuka isian sumber.
      if (drag && drag.type === 'box' && drag.id === 'source' && !drag.moved) editSource();
      drag = null; persist();
    }
    else if (pts.size === 1 && drag && drag.type === 'pinch') drag = panFrom(...pts.values().next().value);
  };
  stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
  c.addEventListener('wheel', e => { e.preventDefault(); const [x, y] = mm(e), { map } = page(); if (x >= map.x && x <= map.x + map.w && y >= map.y && y <= map.y + map.h) zoomMove(x, y, x, y, e.deltaY > 0 ? 1.18 : 1 / 1.18); }, { passive: false });
}
function loadLogos() {
  logoImgs = [];
  Promise.all(logos.map(src => new Promise(res => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; })))
    .then(list => { logoImgs = list.filter(Boolean); redraw(); });
}
function addLogo(file) {
  const im = new Image(), url = URL.createObjectURL(file);
  im.onload = () => {
    const f = Math.min(1, 500 / Math.max(im.width, im.height)), c = document.createElement('canvas');
    c.width = Math.round(im.width * f); c.height = Math.round(im.height * f); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
    logos.push(c.toDataURL('image/png')); URL.revokeObjectURL(url); persist(); loadLogos();
  };
  im.src = url;
}
function pick(accept, multiple, fn) { const i = document.createElement('input'); i.type = 'file'; if (accept) i.accept = accept; i.multiple = multiple; i.onchange = () => [...i.files].forEach(fn); i.click(); }
let msgTimer = 0;
/* Isian sumber di atas lembar: angka dan kredit bisa diubah tanpa mencari panel. */
function editSource() {
  if (!ui || ui.querySelector('.lp-modal')) return;
  const d = document.createElement('div');
  d.className = 'lp-modal';
  d.innerHTML = `<div class="lp-card" role="dialog" aria-label="Ubah sumber peta">
    <b>Ubah sumber peta</b>
    <label>Sumber data</label><textarea rows="4">${esc(CFG.source || O.source)}</textarea>
    <label>Kredit peta (kosongkan untuk kredit otomatis)</label><textarea rows="2" placeholder="${esc(BASEMAPS[CFG.basemap].attr)}">${esc(CFG.credit == null ? '' : CFG.credit)}</textarea>
    <div class="lp-row"><button type="button" class="go" data-ok>Simpan</button><button type="button" data-no>Tutup</button></div></div>`;
  ui.appendChild(d);
  const [a, b] = d.querySelectorAll('textarea');
  a.focus();
  d.querySelector('[data-ok]').addEventListener('click', () => {
    // Disimpan tanpa diubah = tetap mengikuti data, tidak dibekukan.
    CFG.source = a.value === (O.source || '') ? '' : a.value;
    CFG.credit = b.value.trim() ? b.value : null;
    const t = ui.querySelector('textarea[data-c="source"]'), c = ui.querySelector('textarea[data-c="credit"]');
    if (t) t.value = CFG.source || O.source || '';
    if (c) c.value = CFG.credit == null ? '' : CFG.credit;
    persist(); redraw(); d.remove();
  });
  d.querySelector('[data-no]').addEventListener('click', () => d.remove());
}
function st(m) {
  const el = ui && ui.querySelector('.lp-msg'); if (!el) return;
  el.textContent = m; el.hidden = false; clearTimeout(msgTimer); msgTimer = setTimeout(() => { el.hidden = true; }, 6000);
}
async function importFile(file) {
  try {
    const feats = await readSpatial(file), kinds = {};
    feats.forEach(f => { const t = f.geometry.type; const k = /Polygon/.test(t) ? 'polygon' : /Line/.test(t) ? 'line' : 'point'; (kinds[k] || (kinds[k] = [])).push(f); });
    Object.entries(kinds).forEach(([kind, features]) => {
      const n = imported.length;
      imported.push({ id: 'imp-' + Date.now() + '-' + n, imported: true, kind, name: file.name.replace(/\.[^.]+$/, '') + (Object.keys(kinds).length > 1 ? ` (${{ point: 'titik', line: 'garis', polygon: 'area' }[kind]})` : ''), color: PALETTE[n % PALETTE.length], label: features.length <= 60, geojson: { type: 'FeatureCollection', features } });
    });
    renderLists(); fit(); redraw(); st(`${feats.length} objek dari ${file.name} ditambahkan.`);
  } catch (e) { st('Gagal membaca file: ' + (e.message || e)); }
}
function onChange(e) {
  const t = e.target, d = t.dataset;
  if (d.c) { CFG[d.c] = t.type === 'checkbox' ? t.checked : t.value; if (d.c === 'paper' || d.c === 'orient' || d.c === 'tpl') sel = null; if (d.c === 'tpl' && t.value === 'desa') siapkanDesa(); }
  else if (d.el) CFG.off[d.el] = !t.checked;
  else if (d.l) {
    const id = t.closest('.lp-layer').dataset.id, c = CFG.layers[id] || (CFG.layers[id] = {});
    if (d.l === 'show') c.hide = !t.checked; else if (d.l === 'label') c.label = t.checked; else c[d.l] = d.l === 'size' || d.l === 'width' ? +t.value : t.value;
  } else if (d.o) { CFG.over[d.o] = t.checked ? 0.8 : 0; renderLists(); }
  else if (d.oa) CFG.over[d.oa] = +t.value;
  else return;
  persist(); redraw();
}
function onClick(e) {
  const x = e.target.closest('[data-export]'); if (x) return doExport(x.dataset.export);
  const b = e.target.closest('[data-a]'); if (!b) return;
  const a = b.dataset.a;
  if (a === 'close') return close();
  if (a === 'fit') { fit(); redraw(); }
  if (a === 'scale') { const n = +ui.querySelector('#lpScale').value; if (n >= 100) { view.n = Math.min(8e7, n); redraw(); } }
  if (a === 'import') pick('.geojson,.json,.kml,.kmz,.gpx,.zip', true, importFile);
  if (a === 'logo') pick('image/*', true, addLogo);
  if (a === 'nologo') { logos = []; logoImgs = []; persist(); redraw(); }
  if (a === 'reset') { delete CFG.boxes[page().key]; sel = null; persist(); redraw(); }
  if (a === 'dellayer') { const id = b.closest('.lp-layer').dataset.id; imported = imported.filter(l => l.id !== id); delete CFG.layers[id]; renderLists(); persist(); redraw(); }
  if (a === 'addserver') {
    const name = ui.querySelector('#lpXName').value.trim(), url = ui.querySelector('#lpXUrl').value.trim(), wms = ui.querySelector('#lpXWms').value.trim();
    if (!/^https:\/\//i.test(url) || (!url.includes('{z}') && !wms)) { st('Isi URL https berpola {z}/{x}/{y}, atau URL WMS beserta nama layernya.'); return; }
    const id = 'x' + Date.now(); CFG.custom.push({ id, name: name || 'Layer server', url, wms }); CFG.over[id] = 0.8; renderLists(); persist(); redraw();
  }
  if (a === 'delserver') { CFG.custom = CFG.custom.filter(c => c.id !== b.dataset.id); delete CFG.over[b.dataset.id]; renderLists(); persist(); redraw(); }
  if (a === 'creditauto') { CFG.credit = null; const c = ui.querySelector('textarea[data-c="credit"]'); if (c) c.value = ''; persist(); redraw(); }
  if (a === 'share' && lastFile) navigator.share({ files: [lastFile], title: lastFile.name }).catch(() => {});
}
const onResize = () => redraw();
const onKey = e => { if (e.key === 'Escape') close(); };
/* Tombol Kembali di HP menutup Layout, bukan memindahkan halaman di belakangnya. */
let pushed = false;
const onPop = () => { pushed = false; close(); };
function close() {
  if (!ui) return; persist();
  window.removeEventListener('resize', onResize); window.removeEventListener('keydown', onKey); window.removeEventListener('popstate', onPop);
  ui.remove(); ui = null; onTile = () => {};
  if (pushed) { pushed = false; history.back(); }
}
/* options: { app, title, source, layers:[{id,name,color,kind,geojson,dashed,shape,label}], view:{lat,lon,zoom,bounds},
   analysis:[{id,name,S,N,H,E,D,R,top:[string]}] }
   view.bounds [barat, selatan, timur, utara] = area peta di layar; bila diisi, lembar mengikutinya.
   analysis dipakai kotak "Analisis keanekaragaman"; id dicocokkan dengan id layer (mis. 'obs:burung'). */
function open(options) {
  if (ui) return;
  O = options; K = 'layout-peta:' + (O.app || 'umum'); CFG = load(); sel = null;
  try { logos = JSON.parse(localStorage.getItem(K + ':logo') || '[]'); } catch (e) { logos = []; }
  // Judul dan sumber yang tidak diubah pengguna mengikuti data aplikasi saat ini. Hasil edit disimpan
  // per judul peta, jadi tidak hilang saat pindah survei atau proyek lalu kembali.
  if (CFG.forTitle !== O.title) {
    const simpan = CFG.perJudul || (CFG.perJudul = {});
    if (CFG.forTitle) {
      if (CFG.title || CFG.source) simpan[CFG.forTitle] = { title: CFG.title, source: CFG.source };
      else delete simpan[CFG.forTitle];
    }
    const s = simpan[O.title] || {};
    CFG.title = s.title || ''; CFG.source = s.source || ''; CFG.forTitle = O.title;
  }
  // Kalimat otomatis lama yang ikut tersimpan padahal belum ada data survei dibuang.
  if (!O.source && /^Survei (lapangan|KEHATI)[^\n]*Koordinat GPS\/digitasi, datum WGS 84\.$/.test(CFG.source)) CFG.source = '';
  // Layer tematik yang menyala di peta aplikasi ikut ke lembar.
  if (O.over) { Object.keys(OVERLAYS).forEach(id => { delete CFG.over[id]; }); Object.assign(CFG.over, O.over); }
  if (!document.getElementById('lpStyle')) { const s = document.createElement('style'); s.id = 'lpStyle'; s.textContent = CSS; document.head.appendChild(s); }
  ui = document.createElement('div'); ui.className = 'lp'; ui.setAttribute('role', 'dialog'); ui.setAttribute('aria-label', 'Layout peta');
  ui.innerHTML = `<div class="lp-side"><div class="lp-head"><b>Layout Peta</b><button type="button" data-a="close">Tutup</button></div><div class="lp-scroll">${panelHTML()}</div></div><div class="lp-stage"><canvas aria-label="Pratinjau lembar peta"></canvas><div class="lp-msg" role="status" hidden></div></div>`;
  document.body.appendChild(ui);
  ui.addEventListener('change', onChange); ui.addEventListener('click', onClick);
  ui.addEventListener('input', e => { if (e.target.matches('textarea[data-c],input[type=text][data-c],input[type=color],input[type=range]')) onChange(e); });
  window.addEventListener('resize', onResize); window.addEventListener('keydown', onKey);
  onTile = redraw;
  history.pushState(history.state, ''); pushed = true; window.addEventListener('popstate', onPop);
  renderLists(); if (!followScreen()) fit(); loadLogos(); pointer(ui.querySelector('canvas'));
  requestAnimationFrame(paint);
}
window.LayoutPeta = { open, close };
})();
