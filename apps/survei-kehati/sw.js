// Aplikasi dibuka dari cache (cepat, juga tanpa sinyal) lalu diperiksa ke server di latar belakang;
// file yang berubah diperbarui dan halaman diberi tahu. Potongan peta yang pernah tampil disimpan
// agar peta tetap tampil tanpa sinyal. Pustaka AI disimpan saat pertama dipakai.
const CACHE = 'kehati-app';
const TILES = 'kehati-tiles';
const AI_CACHE = 'kehati-ai-3.8.1';
const TILE_MAX = 6000;
const FILES = ['./index.html', './manifest.webmanifest', './icon.svg', './icon-192.png', './icon-512.png', './icon-maskable-512.png', './apple-touch-icon.png', './vendor/leaflet.js', './vendor/leaflet.css', './vendor/navtools.js', './vendor/pdf.min.js', './vendor/pdf.worker.min.js', './vendor/geotiff.js', './vendor/proj4.js', './vendor/sql-wasm.js', './vendor/sql-wasm.wasm', './layer-katalog.js', './layer-pembaruan.js', './cari-big.js', './nama-lokal.js', './citra-aman.js', './nama-jalan.js', './pusat-data.js', './cari-lokasi.js', './layer-tematik.js', './layout-peta.js', './peta-dunia.html', './peta-3d.html'];
const SCOPE = self.registration.scope;
const INDEX = new URL('./index.html', SCOPE).href;
const OWN = new Set(FILES.map((f) => new URL(f, SCOPE).href));
const AI_DIR = new URL('./vendor/ai/', SCOPE).href;
const DATA = 'kehati-data';
const MODEL = 'kehati-model';
const MODEL_DIR = new URL('./model/', SCOPE).href;
const DATA_DIR = new URL('./data/', SCOPE).href;
const TILE_HOSTS = ['server.arcgisonline.com', 'clarity.maptiles.arcgis.com', 'geoportal.planologi.kehutanan.go.id', 'kspservices.big.go.id', 'geoservices.big.go.id', 'ic.imagery1.arcgis.com', 'gibs.earthdata.nasa.gov', 'wms.gebco.net', 'allencoralatlas.org', 'tiles.globalforestwatch.org', 'data-gis.unep-wcmc.org', 'api.gbif.org', 'tiles.openseamap.org', 'tile.openstreetmap.org'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => { e.waitUntil(self.clients.claim()); });

async function refresh(key) {
  const cache = await caches.open(CACHE);
  const res = await fetch(key, { cache: 'no-store' });
  if (!res.ok) return false;
  const old = await cache.match(key);
  const [a, b] = await Promise.all([res.clone().arrayBuffer(), old ? old.arrayBuffer() : Promise.resolve(null)]);
  await cache.put(key, res);
  if (!b || a.byteLength !== b.byteLength) return !!b;
  const x = new Uint8Array(a), y = new Uint8Array(b);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return true;
  return false;
}
async function checkAll() {
  const changed = (await Promise.all([...OWN].map((k) => refresh(k).catch(() => false)))).some(Boolean);
  if (changed) (await self.clients.matchAll({ type: 'window' })).forEach((c) => c.postMessage({ type: 'updated' }));
  return changed;
}
let trimming = false;
async function trimTiles() {
  if (trimming) return; trimming = true;
  try { const c = await caches.open(TILES); const keys = await c.keys(); for (let i = 0; i < keys.length - TILE_MAX; i++) await c.delete(keys[i]); } finally { trimming = false; }
}
// Hanya gambar yang disimpan (jawaban data titik dan pesan galat tidak). Alamat bertanda segar=1
// (titik panas dan kebakaran terkini) diambil baru dulu; simpanan dipakai hanya saat tanpa sinyal.
// Layer tematik yang simpanannya lewat 7 hari tetap langsung tampil, lalu diambil ulang di belakang layar.
const TEMATIK_HOSTS = TILE_HOSTS.filter((h) => !['server.arcgisonline.com', 'clarity.maptiles.arcgis.com', 'tile.openstreetmap.org'].includes(h));
const UMUR_TEMATIK = 7 * 864e5;
const UMUR_KOSONG = 10 * 60e3;   // potongan tematik yang kosong diambil ulang setelah 10 menit
const UKURAN_KOSONG = 2400;      // PNG transparan: ±890 B (256 px) dan ±2.230 B (512 px)
async function simpanTile(c, url, res) {
  const headers = { 'content-type': res.headers.get('content-type'), 'x-disimpan': String(Date.now()) };
  await c.put(url, new Response(await res.blob(), { headers }));
  if (Math.random() < 0.05) await trimTiles();
}
async function tile(e) {
  const req = e.request;
  const c = await caches.open(TILES);
  const hit = await c.match(req.url);
  const ambil = () => fetch(req).then((res) => {
    if (res.ok && res.type !== 'opaque' && /^image\//.test(res.headers.get('content-type') || '')) e.waitUntil(simpanTile(c, req.url, res.clone()).catch(() => {}));
    return res;
  });
  const tema = TEMATIK_HOSTS.includes(new URL(req.url).hostname);
  // Potongan layer tematik yang kosong (transparan) hanya dipercaya sebentar: server penyedia kadang membalas
  // kosong saat sibuk, dan potongan kosong itu tidak boleh menutupi layer berhari-hari.
  const kosongLama = hit && tema && Date.now() - (hit.headers.get('x-disimpan') || 0) > UMUR_KOSONG && (await hit.clone().blob()).size < UKURAN_KOSONG;
  if (hit && !kosongLama && !req.url.includes('segar=1')) {
    if (tema && Date.now() - (hit.headers.get('x-disimpan') || 0) > UMUR_TEMATIK) e.waitUntil(ambil().catch(() => {}));
    return hit;
  }
  try { return await ambil(); } catch (err) { if (hit) return hit; throw err; }
}
async function aiFile(req, key, name = AI_CACHE) {
  const c = await caches.open(name);
  const hit = await c.match(key);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) await c.put(key, res.clone());
  return res;
}
// Daftar jenis (data/*.json): dipakai dari cache bila ada, lalu diperbarui diam-diam dari server.
async function dataFile(e, key) {
  const c = await caches.open(DATA);
  const hit = await c.match(key);
  const net = fetch(e.request, { cache: 'no-cache' }).then((res) => { if (res.ok) c.put(key, res.clone()); return res; });
  if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
  return net;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (TILE_HOSTS.includes(u.hostname)) { e.respondWith(tile(e)); return; }
  if (u.origin !== self.location.origin) return;
  const clean = u.origin + u.pathname;
  if (clean.startsWith(AI_DIR)) { e.respondWith(aiFile(req, clean)); return; }
  if (clean.startsWith(MODEL_DIR)) { e.respondWith(aiFile(req, clean, MODEL)); return; }
  if (clean.startsWith(DATA_DIR)) { e.respondWith(dataFile(e, clean)); return; }
  const isApp = req.mode === 'navigate' ? (clean === SCOPE || clean === INDEX) : OWN.has(clean);
  if (!isApp) return;
  const key = req.mode === 'navigate' || clean === SCOPE ? INDEX : clean;
  e.respondWith(caches.match(key).then((hit) => hit || fetch(req).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(key, copy)); }
    return res;
  })).catch(() => caches.match(INDEX)));
  if (key === INDEX) e.waitUntil(checkAll().catch(() => {}));
});
self.addEventListener('message', (e) => { if (e.data && e.data.type === 'check') e.waitUntil(checkAll().catch(() => null).then((changed) => { if (e.source) e.source.postMessage({ type: 'checked', changed, ok: changed !== null }); })); });
