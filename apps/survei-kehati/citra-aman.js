/* Di pelosok, citra satelit tidak tersedia sampai zoom tertinggi, sehingga peta tampak polos saat diperbesar.
   Potongan yang tidak ada diganti potongan di tingkat atasnya yang diperbesar.
   Pakai: CitraAman(layer) sebelum layer ditambahkan ke peta. Dipakai sama di Peta Survei dan Survei KEHATI. */
(() => {
const MULAI = 17; // dari zoom ini server Esri diminta menjawab "tidak ada", bukan gambar kosong bertulisan
const tandai = (u, z) => (z >= MULAI && /arcgis/i.test(u) ? u + '?blankTile=false' : u);
const ingat = new Map();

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

async function isi(layer, gambar, c) {
  for (let k = 1; k <= 6 && c.z - k >= 0; k++) {
    const z = c.z - k, x = c.x >> k, y = c.y >> k;
    try {
      const induk = await muat(tandai(layer._url.replace('{z}', z).replace('{x}', x).replace('{y}', y), z));
      const s = induk.naturalWidth / (1 << k), kanvas = document.createElement('canvas');
      kanvas.width = kanvas.height = 256;
      kanvas.getContext('2d').drawImage(induk, (c.x - (x << k)) * s, (c.y - (y << k)) * s, s, s, 0, 0, 256, 256);
      gambar.src = kanvas.toDataURL('image/jpeg', 0.85);
      return;
    } catch (e) { /* coba satu tingkat lagi */ }
  }
}

window.CitraAman = layer => {
  const asli = layer.getTileUrl;
  layer.getTileUrl = function (c) { return tandai(asli.call(this, c), this._getZoomForUrl()); };
  layer.on('tileerror', e => {
    if (e.tile.dataset.induk) return;
    e.tile.dataset.induk = '1';
    isi(layer, e.tile, e.coords);
  });
  return layer;
};
})();
