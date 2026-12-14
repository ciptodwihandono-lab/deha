/* Citra satelit di zoom dekat: tidak polos dan setajam yang tersedia.
   1. Di layar HP yang rapat, diambil citra satu tingkat lebih dalam (detail asli bila server punya).
   2. Satelit tajam yang kosong di suatu tingkat dicoba dulu dari satelit biasa di tingkat yang sama.
   3. Bila tetap tidak ada, potongan di tingkat atasnya diperbesar lalu dipertajam. Ini tidak menambah detail baru.
   Pakai: CitraAman(layer) sebelum layer ditambahkan ke peta. Dipakai sama di Peta Survei dan Survei KEHATI. */
(() => {
const MULAI = 17;      // dari zoom ini server Esri diminta menjawab "tidak ada", bukan gambar kosong bertulisan
const DEKAT = 16;      // mulai zoom peta ini citra diambil lebih dalam (di zoom jauh tidak, supaya hemat kuota)
const PERTAJAM = 17;   // dari tingkat citra ini tepi-tepinya dipertajam
const satelit = u => /World_Imagery/.test(u);
const tandai = (u, z) => (z >= MULAI && /arcgis/i.test(u) ? u + '?blankTile=false' : u);
const alamat = (pola, z, x, y) => tandai(pola.replace('{z}', z).replace('{x}', x).replace('{y}', y), z);
const tingkat = (layer, c) => c.z + (layer.options.zoomOffset || 0);
const ingat = new Map(), tajamInduk = new WeakMap();

function muat(u) {
  if (!ingat.has(u)) {
    ingat.set(u, new Promise((ok, gagal) => {
      const g = new Image();
      g.crossOrigin = 'anonymous';
      g.onload = () => ok(g);
      g.onerror = () => { ingat.delete(u); gagal(); };
      g.src = u;
    }));
    if (ingat.size > 60) ingat.delete(ingat.keys().next().value);
  }
  return ingat.get(u);
}

/* Unsharp mask ringan: tiap titik dijauhkan sedikit dari rata-rata empat tetangganya. */
function tajamkan(gambar, kuat) {
  const w = gambar.naturalWidth, h = gambar.naturalHeight, kanvas = document.createElement('canvas');
  kanvas.width = w; kanvas.height = h;
  const g = kanvas.getContext('2d', { willReadFrequently: true });
  g.drawImage(gambar, 0, 0);
  const d = g.getImageData(0, 0, w, h), a = d.data, s = a.slice(), baris = w * 4;
  for (let y = 1; y < h - 1; y++) {
    for (let i = y * baris + 4, akhir = i + (w - 2) * 4; i < akhir; i += 4) {
      for (let j = i; j < i + 3; j++) a[j] = s[j] + kuat * (s[j] - (s[j - 4] + s[j + 4] + s[j - baris] + s[j + baris]) / 4);
    }
  }
  g.putImageData(d, 0, 0);
  return kanvas;
}

async function isi(layer, gambar, c) {
  const pola = layer._url, Z = tingkat(layer, c), sumber = [pola];
  if (pola.includes('//clarity.maptiles.')) sumber.push(pola.replace('//clarity.maptiles.arcgis.com/arcgis/', '//server.arcgisonline.com/ArcGIS/'));
  // Tiap tingkat dicoba di semua sumber sebelum naik, supaya yang dipakai citra sedetail mungkin.
  for (let k = 0; k <= 6 && Z - k >= 0; k++) {
    const x = c.x >> k, y = c.y >> k;
    for (const p of k ? sumber : sumber.slice(1)) {
      try {
        const induk = await muat(alamat(p, Z - k, x, y));
        if (!tajamInduk.has(induk)) tajamInduk.set(induk, satelit(p) ? tajamkan(induk, k ? 0.8 : 0.45) : induk);
        const s = induk.naturalWidth / (1 << k), kanvas = document.createElement('canvas');
        kanvas.width = kanvas.height = 256;
        const g = kanvas.getContext('2d');
        g.imageSmoothingQuality = 'high';
        g.drawImage(tajamInduk.get(induk), (c.x - (x << k)) * s, (c.y - (y << k)) * s, s, s, 0, 0, 256, 256);
        gambar.src = kanvas.toDataURL('image/jpeg', 0.9);
        return;
      } catch (e) { /* coba sumber atau tingkat berikutnya */ }
    }
  }
}

/* Ganti antara ubin biasa dan ubin lebih dalam (tileSize 128) sesuai zoom, jenis peta, dan layar. */
function aturDalam(layer) {
  const map = layer._map, o = layer.options;
  if (!map) return;
  const mau = satelit(layer._url) && window.devicePixelRatio > 1.25 && map.getZoom() >= DEKAT && !(navigator.connection && navigator.connection.saveData);
  if (mau === !!o.zoomOffset) return;
  if (o.nativeAsli === undefined) o.nativeAsli = o.maxNativeZoom;
  o.tileSize = mau ? 128 : 256;
  o.zoomOffset = mau ? 1 : 0;
  o.maxNativeZoom = o.nativeAsli - (mau ? 1 : 0);
  layer._removeAllTiles();
  layer._resetView();
}

window.CitraAman = layer => {
  const asliAlamat = layer.getTileUrl, asliGanti = layer.setUrl, atur = () => aturDalam(layer);
  layer.getTileUrl = function (c) { return tandai(asliAlamat.call(this, c), this._getZoomForUrl()); };
  layer.setUrl = function (u, diam) { asliGanti.call(this, u, diam); aturDalam(this); return this; };
  layer.on('add', () => { layer._map.on('zoomend', atur); atur(); });
  layer.on('remove', () => { if (layer._map) layer._map.off('zoomend', atur); });
  layer.on('tileerror', e => {
    if (e.tile.dataset.induk) return;
    e.tile.dataset.induk = '1';
    isi(layer, e.tile, e.coords);
  });
  layer.on('tileload', e => {
    const t = e.tile;
    if (t.dataset.induk || t.dataset.tajam || !satelit(layer._url) || tingkat(layer, e.coords) < PERTAJAM) return;
    t.dataset.tajam = '1';
    try { t.src = tajamkan(t, 0.45).toDataURL('image/jpeg', 0.92); } catch (err) { /* gambar tanpa izin lintas-situs: biarkan */ }
  });
  return layer;
};
})();
