/* Layer tematik (Kementerian Kehutanan, BIG Satu Peta, dan sumber global) untuk Peta Survei dan
   Survei KEHATI (file yang sama di kedua aplikasi). Gambarnya diambil langsung dari server penyedia
   saat ditampilkan; bagian yang pernah tampil disimpan service worker untuk dipakai tanpa sinyal.
   Daftar layer diperiksa ulang ke server tiap hari (layer-pembaruan.js). */
(function () {
'use strict';

const R = 6378137, WORLD = 2 * Math.PI * R;
const bbox = (z, x, y) => { const s = WORLD / 2 ** z, x0 = x * s - WORLD / 2, y1 = WORLD / 2 - y * s; return `${x0},${y1 - s},${x0 + s},${y1}`; };
const xyz = t => (z, x, y) => t.replace('{z}', z).replace('{x}', x).replace('{y}', y);

const KEMENHUT = 'https://geoportal.planologi.kehutanan.go.id/server/rest/services/Peta_Interaktif_2026/';
const BIG = 'https://kspservices.big.go.id/satupeta/rest/services/PUBLIK/';
const GFW = 'https://tiles.globalforestwatch.org/';
const S2 = 'https://ic.imagery1.arcgis.com/arcgis/rest/services/Sentinel2_10m_LandCover/ImageServer';

/* Layanan peta ArcGIS: gambar diminta per kotak ubin. */
const arc = (svc, sub, ekstra) => (z, x, y, px = 256) => `${svc}/export?bbox=${bbox(z, x, y)}&bboxSR=3857&imageSR=3857&size=${px},${px}&format=png32&transparent=true&f=image&layers=show:${sub}${ekstra ? ekstra() : ''}`;
const wms = (u, layer, ekstra) => (z, x, y, px = 256) => `${u}${u.includes('?') ? '&' : '?'}service=WMS&request=GetMap&version=1.1.1&layers=${layer}&styles=&srs=EPSG:3857&bbox=${bbox(z, x, y)}&width=${px}&height=${px}&format=image/png&transparent=true${ekstra ? ekstra() : ''}`;
// Data yang berubah harian ditandai: service worker mengambil yang baru dulu, simpanan hanya saat tanpa sinyal.
const harian = () => '&segar=1';

const SIMPAN_KATALOG = 'layer-katalog-pembaruan';
const JEDA_PERIKSA = 864e5;
const BAWAAN = window.KATALOG_LAYER || [];
const WAKTU_BAWAAN = Date.parse(window.KATALOG_TANGGAL) || 0;
let simpanan = null; // hasil pemeriksaan terakhir, dipakai bila lebih baru daripada bawaan aplikasi
try { const s = JSON.parse(localStorage.getItem(SIMPAN_KATALOG)); if (s && s.grup && s.disusun > WAKTU_BAWAAN) simpanan = s; } catch (e) {}
let tahunS2 = simpanan && simpanan.tahunS2 || 2025;

/* Tile Global Forest Watch berisi data mentah, diterjemahkan menjadi warna transparan sebelum digambar. */
const decodeLoss = (d, z) => {
  const e = z < 13 ? 0.3 + (z - 3) / 20 : 1;
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3] && d[i + 2] ? Math.min(255, Math.pow(d[i] / 255, e) * 255) : 0;
    d[i] = 220; d[i + 1] = 102; d[i + 2] = 153; d[i + 3] = a;
  }
};
const decodeForest = d => {
  for (let i = 0; i < d.length; i += 4) {
    if (d[i] + d[i + 1] + d[i + 2] < 40) d[i + 3] = 0; else { d[i] = 58; d[i + 1] = 125; d[i + 2] = 68; }
  }
};

const GRUP = {
  kawasan: 'Kawasan & izin kehutanan',
  lahan: 'Tutupan lahan & perubahan',
  api: 'Kebakaran & titik panas',
  kehati: 'Keanekaragaman hayati & ekosistem',
  air: 'Air, laut & pesisir',
};

const kh = (g, l, ket, nama, attr, color, lain) => Object.assign({ g, l, ket, svc: KEMENHUT + nama + '/MapServer', sub: 0, url: arc(KEMENHUT + nama + '/MapServer', 0), max: 17, color, attr: 'Kementerian Kehutanan RI: ' + attr, lambat: true }, lain);
const big = (g, l, ket, nama, sub, attr, color) => ({ g, l, ket, svc: BIG + nama + '/MapServer', sub, url: arc(BIG + nama + '/MapServer', sub), max: 17, color, attr: 'BIG Satu Peta: ' + attr });
const SDA = 'SUMBER_DAYA_ALAM_DAN_LINGKUNGAN';

const LAYERS = {
  /* ---------- kawasan & izin ---------- */
  kawasanbig: big('kawasan', 'Kawasan hutan (BIG, cepat)', 'Penetapan s.d. 2022', 'KEHUTANAN', 0, 'penetapan kawasan hutan', '#2e7d32'),
  kawasan: kh('kawasan', 'Kawasan hutan 2026', 'Sampai Juni 2026', 'KWSHUTAN_AR_250K', 'kawasan hutan 1:250.000 (Juni 2026)', '#7b1fa2'),
  pippib: kh('kawasan', 'PIPPIB (penundaan izin baru)', '2026 periode II', 'PIPPIB_AR_250K', 'PIPPIB 2026 II', '#1565c0'),
  hutanadat: kh('kawasan', 'Hutan adat', 'Januari 2026', 'HUTAN_ADAT_AR_50K', 'hutan adat', '#8d6e63'),
  zonatn: kh('kawasan', 'Zona taman nasional', 'Peta interaktif 2026', 'ZONA_TN_AR_50K', 'zona taman nasional', '#c62828'),
  blokkk: kh('kawasan', 'Blok kawasan konservasi', 'Peta interaktif 2026', 'BLOK_KK_AR_50K', 'blok kawasan konservasi', '#ad1457'),
  wdpa: {
    g: 'kawasan', l: 'Kawasan lindung dunia (WDPA)', ket: 'Terbaru dari UNEP-WCMC', max: 16, color: '#4a9d5b', attr: 'WDPA: UNEP-WCMC & IUCN',
    url: (z, x, y, px = 256) => `https://data-gis.unep-wcmc.org/server/rest/services/ProtectedSites/The_World_Database_of_Protected_Areas/MapServer/export?bbox=${bbox(z, x, y)}&bboxSR=3857&imageSR=3857&size=${px},${px}&format=png32&transparent=true&f=image`,
  },

  /* ---------- tutupan lahan ---------- */
  pl2025: kh('lahan', 'Penutupan lahan 2025 (Kemenhut)', 'Citra 2025, 1:50.000', 'PL_AR_250K', 'penutupan lahan 2025', '#9ccc65'),
  s2: {
    g: 'lahan', l: 'Tutupan lahan Sentinel-2 (10 m)', ket: `Tahun ${tahunS2}, global`, max: 17, color: '#ef9a9a', ubin: 512,
    svc: S2, legendaSvc: S2, attr: `Land cover ${tahunS2}: Impact Observatory, Microsoft, Esri (CC BY 4.0)`,
    url: (z, x, y, px = 256) => `${S2}/exportImage?bbox=${bbox(z, x, y)}&bboxSR=3857&imageSR=3857&size=${px},${px}&format=png32&f=image&time=${Date.UTC(tahunS2, 0, 1)},${Date.UTC(tahunS2, 11, 31)}`,
  },
  deforestasi: kh('lahan', 'Deforestasi 2024–2025', 'Hutan menjadi bukan hutan', 'DEFORESTASI_2024_2025_AR_50K', 'deforestasi 2024-2025', '#d50000'),
  reforestasi: kh('lahan', 'Reforestasi 2024–2025', 'Bukan hutan menjadi hutan', 'REFORESTASI_2024_2025_AR_50K', 'reforestasi 2024-2025', '#00897b'),
  kritis: kh('lahan', 'Lahan kritis', 'Peta interaktif 2026', 'LAHAN_KRITIS_AR_50K', 'lahan kritis', '#ff8f00'),
  loss: { g: 'lahan', l: 'Kehilangan tutupan pohon (sejak 2001)', ket: 'Global Forest Watch', url: xyz(GFW + 'umd_tree_cover_loss/latest/dynamic/{z}/{x}/{y}.png'), decode: decodeLoss, max: 12, color: '#dc6699', attr: 'Tree cover loss: Hansen/UMD/Google/USGS/NASA (GFW)' },
  primer: { g: 'lahan', l: 'Hutan primer 2001', ket: 'Global Forest Watch', url: xyz(GFW + 'umd_regional_primary_forest_2001/latest/dynamic/{z}/{x}/{y}.png'), decode: decodeForest, max: 12, color: '#3a7d44', attr: 'Primary forest: UMD/GLAD (GFW)' },

  /* ---------- api ---------- */
  karhutla2025: kh('api', 'Bekas kebakaran hutan & lahan 2025', 'Tahun 2025', 'Areal_Kebakaran_Hutan_dan_Lahan_2025', 'areal karhutla 2025', '#e64a19'),
  karhutlakini: kh('api', 'Bekas kebakaran periode berjalan', '2026, diperbarui berkala', 'Areal_Kebakaran_Hutan_dan_Lahan_Periode_Berjalan', 'areal karhutla periode berjalan', '#ff6d00', { url: arc(KEMENHUT + 'Areal_Kebakaran_Hutan_dan_Lahan_Periode_Berjalan/MapServer', 0, harian), segar: true }),
  hotspot: kh('api', 'Titik panas di kawasan hutan', 'Januari–Juni 2026', 'SEBARAN_HOTSPOT_KAWASAN_HUTAN_BULANAN', 'sebaran hotspot Jan-Jun 2026', '#f4511e'),
  viirs: { g: 'api', l: 'Titik panas terbaru (satelit VIIRS)', ket: 'Harian, NASA', max: 17, color: '#ff1744', attr: 'Thermal anomalies VIIRS NOAA-20: NASA GIBS', url: wms('https://gibs.earthdata.nasa.gov/wms/epsg3857/best/wms.cgi', 'VIIRS_NOAA20_Thermal_Anomalies_375m_All', harian) },
  rawanapi: kh('api', 'Kerawanan kebakaran', 'Peta interaktif 2026', 'RAWAN_KARHUTLA_AR_250K', 'rawan karhutla', '#ffb300'),

  /* ---------- kehati & ekosistem ---------- */
  satwa: kh('kehati', 'Sebaran satwa dilindungi', 'Ditjen KSDAE', 'SATWA_DILINDUNGI_AR_250K', 'sebaran satwa dilindungi', '#6a1b9a'),
  mangrove: big('kehati', 'Mangrove 1:25.000', 'Data s.d. 2021', SDA, 57, 'mangrove', '#00695c'),
  gambutfungsi: big('kehati', 'Fungsi ekosistem gambut', '1:50.000', SDA, 48, 'fungsi ekosistem gambut', '#5c6bc0'),
  gambut: { g: 'kehati', l: 'Lahan gambut', ket: 'Global Forest Watch', url: xyz(GFW + 'gfw_peatlands/latest/dynamic/{z}/{x}/{y}.png'), max: 12, color: '#6f74b0', attr: 'Peatlands: GFW' },
  karst: big('kehati', 'Bentang alam karst', 'BIG Satu Peta', SDA, 23, 'kawasan bentang alam karst', '#a1887f'),
  gbif: { g: 'kehati', l: 'Kepadatan catatan spesies (GBIF)', ket: 'Diperbarui terus', url: xyz('https://api.gbif.org/v2/map/occurrence/density/{z}/{x}/{y}@1x.png?style=classic.poly&bin=hex&hexPerTile=40&srs=EPSG:3857'), max: 14, color: '#e8a020', attr: 'Occurrence density: GBIF.org' },

  /* ---------- air, laut, pesisir ---------- */
  das: kh('air', 'Daerah aliran sungai (DAS)', 'Maret 2025', 'DAS_AR_50K', 'DAS', '#0277bd'),
  karang: big('air', 'Terumbu karang & lamun 1:50.000', 'COREMAP CTI', SDA, 41, 'terumbu karang', '#ff7043'),
  atlaskarang: { g: 'air', l: 'Terumbu karang (Allen Coral Atlas)', ket: 'Zona geomorfik, global', max: 16, color: '#26a69a', ubin: 512, attr: 'Allen Coral Atlas (CC BY 4.0)', url: wms('https://allencoralatlas.org/geoserver/ows', 'coral-atlas:geomorphic_data_verbose') },
  batimetri: { g: 'air', l: 'Kedalaman laut (GEBCO)', ket: 'Grid GEBCO terbaru', max: 12, color: '#3f7fbf', ubin: 512, attr: 'Bathymetry: GEBCO Compilation Group', url: wms('https://wms.gebco.net/mapserv', 'GEBCO_LATEST') },
  rambu: { g: 'air', l: 'Rambu laut (OpenSeaMap)', ket: 'OpenSeaMap', url: xyz('https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png'), max: 18, color: '#2b6cb0', attr: '© OpenSeaMap contributors' },
};
Object.values(LAYERS).forEach(d => { if (d.svc && !d.ubin) d.ubin = 512; });

/* Warna per kelas, dibaca dari legenda layanan resmi. Dipakai di daftar layer dan di Layout Peta. */
const KELAS = /*KELAS*/{"kawasan":[["#ad3fff","Kawasan Konservasi"],["#ad3fff","Kawasan Konservasi Laut"],["#02ad00","Hutan Lindung"],["#ffff00","Hutan Produksi Tetap"],["#8af200","Hutan Produksi Terbatas"],["#ff5eff","Hutan Produksi yang dapat di Konversi"],["#ffffff","Area Penggunaan Lain"],["#00c5ff","Tubuh Air"],["#ff0000","Tidak Terdefinisi"]],"pippib":[["#ff7f7f","PIPPIB GAMBUT"],["#00a884","PIPPIB KAWASAN"],["#00a884","PIPPIB PRIMER"]],"pl2025":[["#60e663","Hutan Lahan Kering Primer"],["#72ff00","Hutan Lahan Kering Sekunder"],["#60e663","Hutan Rawa Primer"],["#72ff00","Hutan Rawa Sekunder"],["#8ea704","Hutan Mangrove Primer"],["#c1a700","Hutan Mangrove Sekunder"],["#ebc0a7","Semak/Belukar"],["#ebc0a7","Semak/Belukar Rawa"],["#d5ff02","Savana"],["#d3e598","Hutan Tanaman Industri ( HTI )"],["#e5d298","Perkebunan"],["#f6fea7","Pertanian Lahan Kering"],["#edf500","Pertanian Lahan Kering Bercampur dgn Semak"],["#728ea7","Transmigrasi; Transmigrasi"],["#a8d5ff","Sawah"],["#7cf4f4","Tambak"],["#d50073","Tanah Terbuka"],["#a70400","Pertambangan"],["#4e4e4e","Permukiman"],["#d4fcf7","Tubuh Air"],["#d60073","Pelabuhan Udara/Laut"],["#98e5e5","Rawa; rawa"],["#d1d1d1","Awan"]],"kritis":[["#4f0000","Tidak Kritis"],["#a85200","Potensial Kritis"],["#cd8966","Agak Kritis"],["#f5ca7a","Kritis"],["#ffffbe","Sangat Kritis"]],"rawanapi":[["#0000ff","Rendah"],["#00ff00","Sedang"],["#ffff00","Tinggi"],["#ff0000","Sangat Tinggi"]],"zonatn":[["#ff0000","Inti"],["#e7e200","Rimba"],["#005ce6","Perlindungan Bahari"],["#94c800","Pemanfaatan"],["#00ffff","Rehabilitasi"],["#6600cc","Religi, Budaya dan Sejarah"],["#993300","Tradisional"],["#969696","Khusus"]],"blokkk":[["#969696","Khusus"],["#e7e200","Koleksi"],["#94c800","Pemanfaatan"],["#ff0000","Perlindungan / Inti"],["#005ce6","Perlindungan Bahari"],["#00ffff","Rehabilitasi"],["#6600cc","Religi"],["#993300","Tradisional"]],"mangrove":[["#ff00c5","Mangrove Lebat"],["#55ff00","Mangrove Sedang"],["#ffff00","Mangrove Jarang"]],"gambutfungsi":[["#37a800","Fungsi Lindung E.G."],["#ffff74","Fungsi Budidaya E.G."]],"karst":[["#d8b374","Level 1, delineasi sebaran batugamping"],["#9f7461","Level 2, delineasi KBAK hasil penyelidikan"],["#9a9361","Level 3, delineasi KBAK hasil verifikasi"],["#d38274","Level 3, delineasi KBAK hasil verifikasi, Rekomendasi tidak ditetapkan"],["#d39774","Level 4, delineasi KBAK yang telah ditetapkan"]],"s2":[["#1a5bab","Water"],["#358221","Trees"],["#87d19e","Flooded Vegetation"],["#ffdb5c","Crops"],["#ed022a","Built Area"],["#ede9e4","Bare Ground"],["#f2faff","Snow/Ice"],["#c8c8c8","Clouds"],["#efcfa8","Rangeland"]]}/*AKHIR*/;
Object.keys(KELAS).forEach(id => { if (LAYERS[id]) LAYERS[id].kelas = KELAS[id]; });

/* ---------- daftar lengkap (layer-katalog.js) ---------- */
const BASIS = { k: KEMENHUT, b: BIG, r: 'https://geoservices.big.go.id/rbi/rest/services/' };
const ASAL = { k: 'Kementerian Kehutanan RI', b: 'BIG Satu Peta', r: 'Rupabumi Indonesia, BIG' };
const WARNA = { k: '#6a1b9a', b: '#1565c0', r: '#6d4c41' };
const KATALOG = {};
let grupKatalog = BAWAAN;
const idKatalog = (s, svc, sub) => `${s}.${svc.replace('/MapServer', '').replace(/\W+/g, '_')}.${String(sub).replace(/,/g, '_')}`;
const alamat = (s, svc) => new URL(svc, BASIS[s]).href;
// Nama data di server ikut di alamat gambar, supaya data baru tidak tertutup simpanan lama.
const tandaData = (data, segar) => () => (data ? '&data=' + encodeURIComponent(data) : '') + (segar ? harian() : '');

/* Layer pilihan mengikuti daftar terbaru: data Kemenhut yang berganti, dan nomor layer BIG yang bergeser. */
const ASLI = {};
Object.entries(LAYERS).forEach(([id, d]) => { ASLI[id] = { svc: d.svc, sub: d.sub, url: d.url, ket: d.ket, attr: d.attr }; });
function sesuaikanPilihan() {
  const semua = daftarGrup => daftarGrup.flatMap(g => g.s === 'r' ? [] : g.item.map(x => ({ s: g.s, nama: x[0], svc: alamat(g.s, x[1]), sub: x[2], data: x[4] })));
  const lama = semua(BAWAAN), baru = semua(grupKatalog);
  const layanan = u => u.split('/').slice(-2)[0];
  Object.entries(ASLI).forEach(([id, a]) => {
    const d = LAYERS[id];
    const l = a.svc && lama.find(x => x.svc === a.svc && x.sub === a.sub);
    if (!l) return;
    const n = l.s === 'k'
      ? baru.find(x => x.s === 'k' && layanan(x.svc) === layanan(a.svc) && x.sub === a.sub)
      : baru.find(x => x.svc === a.svc && x.nama === l.nama);
    const berganti = n && (n.svc !== a.svc || n.sub !== a.sub || n.data !== l.data);
    Object.assign(d, a);
    if (!berganti) return;
    d.svc = n.svc; d.sub = n.sub; d.url = arc(n.svc, n.sub, tandaData(n.data, d.segar));
    if (l.s === 'k') {
      d.ket = 'Diperbarui: data ' + (window.PembaruanLayer && window.PembaruanLayer.tanggal(n.data) || 'terbaru');
      d.attr = 'Kementerian Kehutanan RI: ' + n.data;
    }
  });
}
function pakaiKatalog(grup) {
  grupKatalog = grup;
  Object.keys(KATALOG).forEach(id => delete KATALOG[id]);
  grup.forEach(g => g.item.forEach(([nama, svc, sub, skala, data]) => {
    KATALOG[idKatalog(g.s, svc, sub)] = { s: g.s, grup: g.n, nama, svc: alamat(g.s, svc), sub, skala, data };
  }));
  sesuaikanPilihan();
}
pakaiKatalog(simpanan ? simpanan.grup : BAWAAN);
const jumlahLayer = () => Object.keys(LAYERS).filter(id => LAYERS[id].g !== 'katalog').length + Object.keys(KATALOG).length;
// Layer dari daftar lengkap baru dimasukkan ke LAYERS saat dinyalakan, supaya panel Layout Peta tidak penuh.
function daftarkan(id) {
  const k = KATALOG[id];
  if (!k || LAYERS[id]) return;
  LAYERS[id] = { g: 'katalog', l: k.nama, ket: k.grup, svc: k.svc, sub: k.sub, url: arc(k.svc, k.sub, tandaData(k.data)), ubin: 512, max: 19, color: WARNA[k.s], attr: ASAL[k.s], lambat: k.s === 'k', skala: k.skala, unsur: k.s === 'r' };
  if (k.s !== 'r') LAYERS[id].muatLegenda = () => legenda(id);
}

/* Arti warna dari legenda resmi layanan: gambar kecil per kelas. Satu permintaan per layanan. */
const simpananLegenda = {};
function legenda(id) {
  const d = LAYERS[id];
  if (d.legenda) return Promise.resolve(true);
  const p = simpananLegenda[d.svc] || (simpananLegenda[d.svc] = fetch(d.svc + '/legend?f=json').then(r => r.json()).then(j => j.layers || null).catch(() => null)
    .then(v => { if (!v) delete simpananLegenda[d.svc]; return v; }));
  return p.then(layers => {
    const l = layers && layers.find(x => x.layerId === d.sub);
    if (!l || !l.legend) return false;
    d.legendaLebih = Math.max(0, l.legend.length - 40);
    d.legenda = l.legend.slice(0, 40).map(x => { const img = new Image(); img.src = `data:${x.contentType};base64,${x.imageData}`; return [img, x.label || d.l]; });
    return Promise.all(d.legenda.map(([img]) => img.decode().catch(() => {}))).then(() => true);
  });
}
Object.keys(LAYERS).forEach(id => { const d = LAYERS[id]; if (d.svc && !d.kelas && d.sub !== undefined && !d.legendaSvc) d.muatLegenda = () => legenda(id); });
// Zoom peta terkecil yang masih di dalam batas skala layer (skala 96 dpi pada zoom 0 = 1:591.657.550).
const zoomMulai = d => (d.skala ? Math.ceil(Math.log2(591657550 / d.skala)) : 0);
/* ---------- tampil di peta Leaflet ---------- */
function ubinLayer(L, d, opacity) {
  const px = d.ubin || 256;
  const Lapis = L.GridLayer.extend({
    createTile(c, done) {
      // Ubin 512 px pada zoom peta z mencakup wilayah ubin XYZ zoom z-1.
      const z = px === 512 ? c.z - 1 : c.z, url = d.url(z, c.x, c.y, px);
      const img = new Image(); img.crossOrigin = 'anonymous'; img.alt = '';
      if (!d.decode) { img.onload = () => done(null, img); img.onerror = () => done(new Error('gagal dimuat'), img); img.src = url; return img; }
      const cv = document.createElement('canvas'); cv.width = cv.height = px;
      img.onload = () => {
        const g = cv.getContext('2d'); g.drawImage(img, 0, 0, px, px);
        const data = g.getImageData(0, 0, px, px); d.decode(data.data, z); g.putImageData(data, 0, 0); done(null, cv);
      };
      img.onerror = () => done(new Error('gagal dimuat'), cv); img.src = url; return cv;
    },
  });
  return new Lapis({ pane: 'tematik', opacity, tileSize: px, minZoom: Math.max(px === 512 ? 1 : 0, zoomMulai(d)), maxNativeZoom: d.max + (px === 512 ? 1 : 0), maxZoom: 23, attribution: d.attr, updateWhenZooming: false, updateWhenIdle: true, keepBuffer: 1 });
}

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const CSS = `
.tm { position: fixed; left: 0; right: 0; bottom: 0; margin: 0 auto; max-width: 520px; max-height: 68vh; z-index: 3000; display: flex; flex-direction: column;
  background: var(--surface, #fff); color: var(--fg, #15211c); border: 1px solid var(--line, #d5ddd8); border-radius: 16px 16px 0 0; box-shadow: 0 -6px 24px rgba(0,0,0,.35); font-size: 14px; }
.tm[hidden] { display: none; }
.tm-kepala { display: flex; align-items: center; gap: 8px; padding: 10px 14px; border-bottom: 1px solid var(--line, #d5ddd8); }
.tm-kepala b { flex: 1; font-size: 16px; }
.tm-kepala { cursor: move; touch-action: none; user-select: none; -webkit-user-select: none; }
.tm.lepas { right: auto; bottom: auto; margin: 0; width: min(520px, 100%); border-radius: 16px; }
.tm.kecil { bottom: 190px; width: max-content; max-width: calc(100% - 16px); border-radius: 14px; box-shadow: 0 2px 10px rgba(0,0,0,.35); }
.tm.kecil.lepas { bottom: auto; width: max-content; }
.tm.kecil .tm-isi, .tm.kecil [data-a="tembus"] { display: none; }
.tm.kecil .tm-kepala { padding: 6px 8px 6px 14px; border-bottom: 0; }
.tm.tembus { background: color-mix(in srgb, var(--surface, #fff) var(--tm-a), transparent); box-shadow: 0 0 0 1px var(--line, #d5ddd8); text-shadow: 0 0 3px var(--surface, #fff), 0 0 6px var(--surface, #fff); }
.tm.tembus button, .tm.tembus input[type=search], .tm.tembus .tm-hasil { background: color-mix(in srgb, var(--surface-2, #eef2ef) var(--tm-a), transparent); }
.tm button { font: inherit; color: inherit; background: var(--surface-2, #eef2ef); border: 1px solid var(--line, #d5ddd8); border-radius: 10px; padding: 8px 12px; cursor: pointer; }
.tm-isi { overflow: auto; padding: 6px 14px calc(14px + env(safe-area-inset-bottom)); -webkit-overflow-scrolling: touch; }
.tm h3 { margin: 12px 0 4px; font-size: 12px; text-transform: uppercase; letter-spacing: .04em; color: var(--muted, #5c6b63); }
.tm-baris { border-top: 1px solid var(--line, #d5ddd8); padding: 7px 0; }
.tm-baris label { display: flex; gap: 10px; align-items: center; cursor: pointer; }
.tm-baris input[type=checkbox] { width: 20px; height: 20px; flex: none; accent-color: var(--accent, #1f6f50); }
.tm-baris .w { width: 12px; height: 12px; border-radius: 3px; flex: none; }
.tm-baris .n { flex: 1; min-width: 0; line-height: 1.25; }
.tm-baris small { display: block; color: var(--muted, #5c6b63); font-size: 12px; }
.tm-atur { margin: 6px 0 0 30px; }
.tm-atur input[type=range] { width: 100%; accent-color: var(--accent, #1f6f50); }
.tm-atur details summary { cursor: pointer; font-size: 12px; color: var(--muted, #5c6b63); }
.tm-kls { display: flex; gap: 6px; align-items: center; font-size: 12px; padding: 1px 0; }
.tm-kls i { width: 14px; height: 10px; border-radius: 2px; flex: none; border: 1px solid rgba(0,0,0,.25); }
.tm-st { font-size: 12px; color: var(--muted, #5c6b63); }
.tm-st.galat { color: var(--bad, #b3372f); }
.tm-aksi { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 8px; }
.tm-aksi button { flex: 1; }
.tm-hasil { background: var(--surface-2, #eef2ef); border-radius: 10px; padding: 8px 10px; margin-top: 8px; font-size: 13px; }
.tm-hasil h4 { margin: 6px 0 2px; font-size: 13px; }
.tm-hasil div { overflow-wrap: anywhere; }
.tm input[type=search] { width: 100%; box-sizing: border-box; font: inherit; color: inherit; background: var(--surface-2, #eef2ef); border: 1px solid var(--line, #d5ddd8); border-radius: 10px; padding: 9px 12px; margin-top: 8px; }
.tm details.tm-grup { border-top: 1px solid var(--line, #d5ddd8); }
.tm details.tm-grup > summary { cursor: pointer; padding: 11px 0; font-weight: 600; }
.tm details.tm-grup .tm-baris { padding-left: 8px; }
.tm-chip { position: absolute; z-index: 1000; top: 64px; left: 50%; transform: translateX(-50%); width: max-content; max-width: calc(100% - 120px); text-align: left; font: inherit; font-size: 12px; line-height: 1.35; cursor: pointer;
  background: var(--surface, #fff); color: var(--fg, #15211c); border: 1px solid var(--line, #d5ddd8); border-radius: 10px; padding: 6px 10px; box-shadow: 0 2px 8px rgba(0,0,0,.35); }
.tm-chip[hidden] { display: none; }
.tm-st button { padding: 3px 9px; font-size: 12px; }
.tm-baru { display: flex; gap: 8px; align-items: center; margin-top: 8px; }
.tm-baru span { flex: 1; }
.tm-kls img { width: 16px; height: 16px; flex: none; object-fit: contain; background: #fff; border-radius: 2px; }`;

// Kolom teknis disembunyikan; singkatan kolom yang sering muncul diberi nama yang terbaca.
const BUANG = /^(objectid|object_?id|shape|globalid|fid|orig_fid|st_|id$)|objectid|shape[._]|^fid_|^(metadata|srs_?id|fcode|lcode|kode_?prov|kodezona)$/i;
const NAMA = { nkws: 'Nama kawasan', namobj: 'Nama', nprov: 'Provinsi', nupt: 'Pengelola', fgskws: 'Fungsi', remark: 'Catatan', nosktap: 'Nomor SK', nosksah: 'Nomor SK', noskpnjk: 'Nomor SK', tglsktap: 'Tanggal SK', tsksah: 'Tanggal SK', tglskpnjk: 'Tanggal SK', lzona: 'Luas zona (ha)', wadmpr: 'Provinsi', wadmkk: 'Kabupaten/kota', keterangan: 'Keterangan' };

function pasang(L, map, opsi) {
  const kunci = 'layer-tematik:' + (opsi && opsi.app || 'app');
  let aktif = {};
  try { aktif = JSON.parse(localStorage.getItem(kunci) || '{}') || {}; } catch (e) { aktif = {}; }
  const lapis = {}, status = {};
  if (!map.getPane('tematik')) { const p = map.createPane('tematik'); p.style.zIndex = 250; p.style.pointerEvents = 'none'; }
  const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
  const el = document.createElement('div'); el.className = 'tm'; el.hidden = true; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Layer tematik');
  el.innerHTML = '<div class="tm-kepala"><b>Layer tematik</b><button type="button" data-a="tembus">◐</button><button type="button" data-a="kecil">Kecilkan</button><button type="button" data-a="tutup">Tutup</button></div><div class="tm-isi"></div>';
  document.body.appendChild(el);
  const isi = el.querySelector('.tm-isi'), kepala = el.querySelector('.tm-kepala');

  // Panel bisa digeser lewat judulnya, dikecilkan, dan dibuat tembus pandang supaya peta tetap terlihat.
  const TEMBUS = [100, 80, 55], posisi = { buka: null, kecil: null };
  let tembus = +localStorage.getItem(kunci + ':tembus') || 100, geser = null;
  const mode = () => el.classList.contains('kecil') ? 'kecil' : 'buka';
  function letak() {
    const p = posisi[mode()];
    el.classList.toggle('lepas', !!p);
    el.style.left = el.style.top = el.style.maxHeight = '';
    if (!p) return;
    const y = Math.max(0, Math.min(p.y, window.innerHeight - kepala.offsetHeight));
    el.style.left = Math.max(0, Math.min(p.x, window.innerWidth - el.offsetWidth)) + 'px';
    el.style.top = y + 'px';
    if (mode() === 'buka') el.style.maxHeight = Math.min(window.innerHeight * 0.68, window.innerHeight - y) + 'px';
  }
  function aturKecil(ya) {
    el.classList.toggle('kecil', ya);
    const k = el.querySelector('[data-a="kecil"]'), t = el.querySelector('[data-a="tutup"]');
    k.textContent = ya ? 'Buka' : 'Kecilkan'; t.textContent = ya ? '✕' : 'Tutup'; t.setAttribute('aria-label', 'Tutup');
    letak();
  }
  function aturTembus(v) {
    tembus = v;
    el.style.setProperty('--tm-a', v + '%'); el.classList.toggle('tembus', v < 100);
    const b = el.querySelector('[data-a="tembus"]'), ket = `Tembus pandang (sekarang ${100 - v}%)`;
    b.title = ket; b.setAttribute('aria-label', ket);
    try { localStorage.setItem(kunci + ':tembus', v); } catch (e) { /* penyimpanan penuh */ }
  }
  aturTembus(tembus);
  kepala.addEventListener('pointerdown', ev => {
    if (ev.button || ev.target.closest('button')) return;
    const r = el.getBoundingClientRect();
    geser = { dx: ev.clientX - r.left, dy: ev.clientY - r.top, x0: ev.clientX, y0: ev.clientY };
    try { kepala.setPointerCapture(ev.pointerId); } catch (e) { /* penunjuk sudah lepas */ }
  });
  kepala.addEventListener('pointermove', ev => {
    if (!geser || (!geser.jalan && Math.hypot(ev.clientX - geser.x0, ev.clientY - geser.y0) < 6)) return;
    geser.jalan = true;
    posisi[mode()] = { x: ev.clientX - geser.dx, y: ev.clientY - geser.dy };
    letak();
  });
  ['pointerup', 'pointercancel'].forEach(n => kepala.addEventListener(n, () => { geser = null; }));
  window.addEventListener('resize', () => { if (!el.hidden) letak(); });
  let penanda = null, hasil = '';

  const simpan = () => { try { localStorage.setItem(kunci, JSON.stringify(aktif)); } catch (e) {} };
  const ULANG = [20000, 60000, 180000]; // jeda coba lagi otomatis saat server gagal
  const chip = L.DomUtil.create('button', 'tm-chip', map.getContainer());
  chip.type = 'button'; chip.hidden = true; L.DomEvent.disableClickPropagation(chip);
  function pesan(id) {
    const st = status[id] || {}, d = LAYERS[id];
    if (d.skala && map.getZoom() < zoomMulai(d)) return { teks: `perbesar peta untuk melihat (tampil mulai skala 1:${d.skala.toLocaleString('id-ID')})`, ringkas: 'Perbesar peta' };
    const luas = d.svc && map.getZoom() < 7; // server Kemenhut dan BIG bisa sangat lambat menggambar wilayah seluas ini
    if (st.muat) {
      if (st.lama && luas) return { teks: 'memuat… pada tampilan seluas ini server bisa butuh 1–2 menit; perbesar peta agar cepat', ringkas: 'Masih memuat, perbesar peta agar cepat' };
      return { teks: d.lambat ? 'memuat… server ini bisa lambat (sampai 1 menit)' : 'memuat…', ringkas: st.lama ? 'Masih memuat' : '' };
    }
    if (st.galat) {
      if (!navigator.onLine) return { teks: 'tanpa internet: hanya bagian yang pernah tampil', ringkas: 'Tanpa internet', galat: true };
      return { teks: 'server penyedia sedang gagal menggambar layer ini' + (luas ? '; perbesar peta' : '') + ((st.ulang || 0) < ULANG.length ? '; dicoba lagi otomatis.' : '; coba lagi nanti.'), ringkas: luas ? 'Server gagal, coba perbesar peta' : 'Server gagal', galat: true, ulang: true };
    }
    if (st.kosong) return { teks: 'tidak ada data di area ini; geser atau perkecil peta', ringkas: 'Tidak ada data di area ini' };
    if (d.unsur) return { teks: 'sebagian unsur baru tampil saat peta diperbesar', ringkas: '' };
    return { teks: '', ringkas: '' };
  }
  // Keterangan di atas peta, supaya sebabnya terlihat walau panel sudah ditutup.
  function tulisChip() {
    const per = new Map();
    Object.keys(aktif).forEach(id => { if (!LAYERS[id]) return; const r = pesan(id).ringkas; if (r) per.set(r, [...(per.get(r) || []), LAYERS[id].l]); });
    const isiChip = [...per].map(([r, n]) => `<b>${esc(r)}:</b> ${esc(n.join(', '))}`).join('<br>');
    if (chip.innerHTML !== isiChip) chip.innerHTML = isiChip;
    chip.hidden = !isiChip || (!el.hidden && !el.classList.contains('kecil'));
  }
  const tulisStatus = id => {
    tulisChip();
    const s = el.querySelector(`[data-st="${id}"]`); if (!s) return;
    const p = pesan(id);
    s.innerHTML = esc(p.teks) + (p.ulang ? ` <button type="button" data-ulang="${id}">Coba lagi</button>` : '');
    s.className = 'tm-st' + (p.galat ? ' galat' : '');
  };
  // Benar bila semua ubin yang sudah dimuat tembus pandang: server menjawab, tetapi tidak ada data di sana.
  function kosong(l) {
    const ubin = Object.values(l._tiles || {}).filter(x => x.current).map(x => x.el);
    if (!ubin.length) return false;
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const g = cv.getContext('2d', { willReadFrequently: true });
    try {
      return ubin.every(x => {
        g.clearRect(0, 0, 64, 64); g.drawImage(x, 0, 0, 64, 64);
        const px = g.getImageData(0, 0, 64, 64).data;
        for (let i = 3; i < px.length; i += 4) if (px[i]) return false;
        return true;
      });
    } catch (e) { return false; }
  }
  function cobaLagi(id, dariPengguna) {
    const st = status[id]; if (!st || !lapis[id]) return;
    clearTimeout(st.tUlang); st.tUlang = 0;
    st.ulang = dariPengguna ? 0 : (st.ulang || 0) + 1;
    lapis[id].redraw();
  }
  function nyalakan(id) {
    if (lapis[id] || !LAYERS[id]) return;
    const l = ubinLayer(L, LAYERS[id], aktif[id]);
    const st = status[id] = {};
    l.on('loading', () => {
      st.muat = true; st.galat = st.kosong = st.lama = false; clearTimeout(st.tLama);
      st.tLama = setTimeout(() => { st.lama = true; tulisStatus(id); }, 4000);
      tulisStatus(id);
    });
    l.on('tileerror', () => { st.galat = true; tulisStatus(id); });
    l.on('load', () => {
      st.muat = st.lama = false; clearTimeout(st.tLama);
      if (!st.galat) { st.ulang = 0; st.kosong = kosong(l); }
      else if (navigator.onLine && !st.tUlang && (st.ulang || 0) < ULANG.length) st.tUlang = setTimeout(() => cobaLagi(id), ULANG[st.ulang || 0]);
      tulisStatus(id);
    });
    lapis[id] = l.addTo(map);
    const d = LAYERS[id];
    if (d.muatLegenda && !d.legenda) d.muatLegenda().then(ok => { if (ok && !el.hidden && aktif[id]) susun(); });
  }
  map.on('zoomend', () => Object.keys(aktif).forEach(tulisStatus));
  function matikan(id) {
    const st = status[id]; if (st) { clearTimeout(st.tLama); clearTimeout(st.tUlang); }
    if (lapis[id]) { map.removeLayer(lapis[id]); delete lapis[id]; }
    delete status[id]; tulisChip();
  }

  let kata = '';
  const terbuka = new Set();

  /* ---------- periksa pembaruan daftar layer ---------- */
  let memeriksa = false, kabar = '';
  const jadwal = () => (simpanan ? simpanan.lagi : WAKTU_BAWAAN + JEDA_PERIKSA);
  const ambil = async u => {
    const c = new AbortController(), t = setTimeout(() => c.abort(), 120000);
    try { return await (await fetch(u, { signal: c.signal, cache: 'no-store' })).json(); } finally { clearTimeout(t); }
  };
  function barisPembaruan() {
    const t = simpanan ? simpanan.disusun : WAKTU_BAWAAN;
    return `<div class="tm-baru"><span class="tm-st">${esc(kabar || `Daftar layer per ${new Date(t).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}. Diperiksa otomatis tiap hari.`)}</span><button type="button" data-a="periksa"${memeriksa ? ' disabled' : ''}>Periksa pembaruan</button></div>`;
  }
  // Hanya bagian ini dan daftarnya yang digambar ulang, supaya kotak cari tidak kehilangan fokus.
  function segarkanPanel() {
    const p = el.querySelector('[data-perbarui]'), dft = el.querySelector('[data-daftar]'), c = el.querySelector('[data-cari]');
    if (el.hidden || !p) return;
    p.innerHTML = barisPembaruan(); dft.innerHTML = daftar(); c.placeholder = `Cari di ${jumlahLayer()} layer: jalan, sawit, banjir…`;
    Object.keys(aktif).forEach(tulisStatus);
  }
  function terapkan(grup) {
    const dulu = {}; Object.keys(aktif).forEach(id => { if (LAYERS[id]) dulu[id] = LAYERS[id].url(0, 0, 0); });
    pakaiKatalog(grup);
    Object.keys(LAYERS).forEach(id => { if (LAYERS[id].g === 'katalog') delete LAYERS[id]; });
    Object.keys(aktif).forEach(id => {
      daftarkan(id);
      if (!LAYERS[id]) { matikan(id); delete aktif[id]; return; }
      if (LAYERS[id].url(0, 0, 0) !== dulu[id]) { matikan(id); delete LAYERS[id].legenda; nyalakan(id); }
    });
    simpan();
  }
  async function periksa() {
    const P = window.PembaruanLayer;
    if (memeriksa || !P) return;
    if (!navigator.onLine) { kabar = 'Perlu internet untuk memeriksa pembaruan.'; segarkanPanel(); return; }
    memeriksa = true; kabar = 'Memeriksa server… kadang lebih dari 1 menit; aplikasi tetap bisa dipakai.'; segarkanPanel();
    try {
      const h = await P.susun(grupKatalog, ambil);
      if (h.gagal.length >= 3) kabar = 'Server belum menjawab; daftar lama dipakai. Coba lagi nanti.';
      else {
        const b = P.banding(grupKatalog, h.grup), ada = b.baru.length + b.berubah.length + b.hilang.length;
        const sebelum = simpanan || {}, s2Baru = h.tahunS2 > tahunS2;
        if (s2Baru) {
          tahunS2 = h.tahunS2;
          ASLI.s2.ket = `Tahun ${tahunS2}, global`; ASLI.s2.attr = `Land cover ${tahunS2}: Impact Observatory, Microsoft, Esri (CC BY 4.0)`;
        }
        simpanan = {
          disusun: Date.now(), lagi: Date.now() + (h.gagal.length ? 36e5 : JEDA_PERIKSA), grup: h.grup, tahunS2,
          baru: ada ? b.baru : sebelum.baru || [], berubah: ada ? b.berubah : sebelum.berubah || [],
        };
        try { localStorage.setItem(SIMPAN_KATALOG, JSON.stringify(simpanan)); } catch (e) {}
        terapkan(h.grup);
        kabar = (ada || s2Baru ? `Daftar diperbarui: ${b.baru.length} layer baru, ${b.berubah.length} berganti, ${b.hilang.length} dihapus${s2Baru ? `, Sentinel-2 ${tahunS2}` : ''}.` : 'Sudah yang terbaru.') +
          (h.gagal.length ? ` Belum menjawab: ${h.gagal.join(', ')}.` : '');
      }
    } catch (e) { kabar = 'Pemeriksaan gagal; daftar lama dipakai.'; }
    memeriksa = false; segarkanPanel();
  }
  const periksaBilaWaktunya = () => { if (navigator.onLine && Date.now() > jadwal()) periksa(); };
  // Layer yang baru atau berganti pada pembaruan terakhir ditampilkan selama 30 hari.
  function kabarBaru() {
    if (!simpanan || Date.now() - simpanan.disusun > 30 * 864e5) return '';
    const ids = [...(simpanan.baru || []), ...(simpanan.berubah || [])].map(k => idKatalog(...k.split('|'))).filter(id => KATALOG[id] && !aktif[id]);
    if (!ids.length) return '';
    return `<h3>Baru atau diperbarui (${ids.length})</h3>` + ids.slice(0, 30).map(id => barisKatalog(id, true)).join('');
  }
  function artiWarna(d) {
    if (d.kelas && d.kelas.length) return `<details><summary>Arti warna (${d.kelas.length})</summary>${d.kelas.map(([c, n]) => `<div class="tm-kls"><i style="background:${c}"></i>${esc(n)}</div>`).join('')}</details>`;
    if (d.legenda && d.legenda.length) return `<details><summary>Arti warna (${d.legenda.length + d.legendaLebih})</summary>${d.legenda.map(([img, n]) => `<div class="tm-kls"><img src="${img.src}" alt="">${esc(n)}</div>`).join('')}${d.legendaLebih ? `<div class="tm-kls">+${d.legendaLebih} kelas lain</div>` : ''}</details>`;
    return '';
  }
  function baris(id) {
    const d = LAYERS[id], on = !!aktif[id];
    return `<div class="tm-baris"><label><input type="checkbox" data-id="${id}"${on ? ' checked' : ''}><span class="w" style="background:${d.color}"></span><span class="n">${esc(d.l)}<small>${esc(d.ket)}</small></span></label>${on ? `<div class="tm-atur"><input type="range" min="0.2" max="1" step="0.1" value="${aktif[id]}" data-pekat="${id}" aria-label="Kepekatan ${esc(d.l)}">${artiWarna(d)}<div data-st="${id}" class="tm-st"></div></div>` : ''}</div>`;
  }
  // Baris ringkas untuk daftar lengkap; pengatur layer yang aktif ada di bagian atas panel.
  const barisKatalog = (id, denganGrup) => `<div class="tm-baris"><label><input type="checkbox" data-id="${id}"${aktif[id] ? ' checked' : ''}><span class="n">${esc(KATALOG[id].nama)}${denganGrup ? `<small>${esc(KATALOG[id].grup)}</small>` : ''}</span></label></div>`;
  const semuaGrup = () => grupKatalog.map(g => [g.n, Object.keys(KATALOG).filter(id => KATALOG[id].grup === g.n)]);
  function daftar() {
    const cari = kata.toLowerCase().split(/\s+/).filter(Boolean);
    if (cari.length) {
      const cocok = s => cari.every(w => s.toLowerCase().includes(w));
      const pokok = Object.keys(LAYERS).filter(id => LAYERS[id].g !== 'katalog' && cocok(`${LAYERS[id].l} ${LAYERS[id].ket} ${GRUP[LAYERS[id].g]}`));
      const lain = Object.keys(KATALOG).filter(id => cocok(`${KATALOG[id].nama} ${KATALOG[id].grup}`));
      return `<h3>${pokok.length + lain.length} layer cocok</h3>` + pokok.map(baris).join('') + lain.slice(0, 80).map(id => barisKatalog(id, true)).join('') +
        (lain.length > 80 ? `<p class="tm-st">${lain.length - 80} lagi belum ditampilkan; tambah kata pencarian.</p>` : '') +
        (pokok.length + lain.length ? '' : '<p class="tm-st">Tidak ada yang cocok. Coba kata lain, misalnya jalan, sungai, sawit, banjir.</p>');
    }
    const aktifLain = Object.keys(aktif).filter(id => LAYERS[id] && LAYERS[id].g === 'katalog');
    return (aktifLain.length ? '<h3>Aktif dari daftar lengkap</h3>' + aktifLain.map(baris).join('') : '') + kabarBaru() +
      Object.entries(GRUP).map(([g, judul]) => `<h3>${esc(judul)}</h3>` + Object.keys(LAYERS).filter(id => LAYERS[id].g === g).map(baris).join('')).join('') +
      (Object.keys(KATALOG).length ? `<h3>Daftar lengkap (${Object.keys(KATALOG).length} layer)</h3>` + semuaGrup().map(([n, ids]) => `<details class="tm-grup" data-grup="${esc(n)}"${terbuka.has(n) ? ' open' : ''}><summary>${esc(n)} (${ids.length})</summary><div>${terbuka.has(n) ? ids.map(id => barisKatalog(id)).join('') : ''}</div></details>`).join('') : '');
  }
  function susun() {
    const y = isi.scrollTop;
    const n = Object.keys(aktif).length;
    isi.innerHTML = `<div class="tm-aksi"><button type="button" data-a="cek"${n ? '' : ' disabled'}>Cek data di tengah peta</button><button type="button" data-a="mati"${n ? '' : ' disabled'}>Matikan semua</button></div>${hasil}` +
      `<input type="search" data-cari placeholder="Cari di ${jumlahLayer()} layer: jalan, sawit, banjir…" value="${esc(kata)}" aria-label="Cari layer"><div data-perbarui>${barisPembaruan()}</div><div data-daftar>${daftar()}</div>` +
      '<p class="tm-st">Butuh internet. Sumber data tertulis di tiap layer; periksa kembali ke instansinya sebelum dipakai untuk keputusan resmi.</p>';
    Object.keys(aktif).forEach(tulisStatus);
    isi.scrollTop = y;
  }
  el.addEventListener('input', ev => {
    if (!ev.target.matches('[data-cari]')) return;
    kata = ev.target.value;
    el.querySelector('[data-daftar]').innerHTML = daftar();
    Object.keys(aktif).forEach(tulisStatus);
  });
  el.addEventListener('toggle', ev => {
    const g = ev.target.dataset && ev.target.dataset.grup;
    if (!g) return;
    if (!ev.target.open) { terbuka.delete(g); ev.target.lastElementChild.innerHTML = ''; return; }
    terbuka.add(g);
    const ids = (semuaGrup().find(x => x[0] === g) || [g, []])[1];
    ev.target.lastElementChild.innerHTML = ids.map(id => barisKatalog(id)).join('');
  }, true);

  function hapusPenanda() { if (penanda) { map.removeLayer(penanda); penanda = null; } }
  async function cek() {
    const c = map.getCenter(), b = map.getBounds(), s = map.getSize();
    hapusPenanda(); penanda = L.circleMarker(c, { radius: 9, color: '#fff', weight: 3, fillColor: '#d50000', fillOpacity: 0.9 }).addTo(map);
    const ids = Object.keys(aktif).filter(id => LAYERS[id].svc && LAYERS[id].sub !== undefined);
    const bagian = {};
    const tampil = () => { hasil = `<div class="tm-hasil"><b>Di titik ${c.lat.toFixed(5)}, ${c.lng.toFixed(5)}</b>${ids.map(id => `<h4>${esc(LAYERS[id].l)}</h4>${bagian[id] || `<div class="tm-st">${LAYERS[id].lambat ? 'memeriksa… server Kementerian Kehutanan bisa butuh 1–2 menit' : 'memeriksa…'}</div>`}`).join('')}${ids.length ? '' : '<div>Layer yang aktif tidak menyediakan data titik; nyalakan layer Kemenhut atau BIG.</div>'}</div>`; susun(); };
    tampil();
    await Promise.all(ids.map(async id => {
      const d = LAYERS[id], ctl = new AbortController(), t = setTimeout(() => ctl.abort(), d.lambat ? 120000 : 45000);
      const q = new URLSearchParams({ f: 'json', geometry: `${c.lng},${c.lat}`, geometryType: 'esriGeometryPoint', sr: '4326', layers: 'all:' + d.sub, tolerance: '6', mapExtent: `${b.getWest()},${b.getSouth()},${b.getEast()},${b.getNorth()}`, imageDisplay: `${s.x},${s.y},96`, returnGeometry: 'false' });
      try {
        const j = await (await fetch(`${d.svc}/identify?${q}`, { signal: ctl.signal })).json();
        if (j.error) throw new Error(j.error.message);
        const res = (j.results || []).slice(0, 3);
        bagian[id] = res.length ? res.map(r => Object.entries(r.attributes || {}).filter(([k, v]) => !BUANG.test(k) && v != null && !['', ' ', '-', 'Null', '0'].includes(String(v))).slice(0, 10).map(([k, v]) => `<div><b>${esc(NAMA[k.toLowerCase()] || k)}</b>: ${esc(v)}</div>`).join('')).join('<hr>') : '<div class="tm-st">Tidak ada data di titik ini.</div>';
      } catch (e) {
        bagian[id] = /not supported/i.test(e.message)
          ? `<div class="tm-st">Layanan ini hanya menyediakan gambar; data titiknya tidak dibuka oleh server.${/^Kawasan hutan/.test(d.l) && id !== 'kawasanbig' ? ' Untuk fungsi kawasan, nyalakan "Kawasan hutan (BIG, cepat)".' : ''}</div>`
          : '<div class="tm-st galat">Server belum menjawab (sedang lambat). Tekan "Cek data" lagi beberapa saat.</div>';
      }
      clearTimeout(t); tampil();
    }));
  }

  el.addEventListener('change', ev => {
    const t = ev.target;
    if (t.dataset.id) {
      const id = t.dataset.id, dariDaftar = !!t.closest('details.tm-grup'), dulu = t.getBoundingClientRect().top;
      if (t.checked) { daftarkan(id); aktif[id] = 0.7; nyalakan(id); } else { delete aktif[id]; matikan(id); }
      hasil = ''; hapusPenanda(); simpan(); susun();
      const kini = dariDaftar && el.querySelector(`details.tm-grup input[data-id="${id}"]`);
      if (kini) isi.scrollTop += kini.getBoundingClientRect().top - dulu;
    }
    else if (t.dataset.pekat) { aktif[t.dataset.pekat] = +t.value; if (lapis[t.dataset.pekat]) lapis[t.dataset.pekat].setOpacity(+t.value); simpan(); }
  });
  el.addEventListener('click', ev => {
    ev.stopPropagation();
    const u = ev.target.closest('[data-ulang]'); if (u) { cobaLagi(u.dataset.ulang, true); return; }
    const b = ev.target.closest('[data-a]'); if (!b) return;
    if (b.dataset.a === 'tutup') tutup();
    else if (b.dataset.a === 'tembus') aturTembus(TEMBUS[(TEMBUS.indexOf(tembus) + 1) % TEMBUS.length]);
    else if (b.dataset.a === 'kecil') { aturKecil(mode() === 'buka'); tulisChip(); }
    else if(b.dataset.a === 'mati') { Object.keys(aktif).forEach(matikan); aktif = {}; hasil = ''; hapusPenanda(); simpan(); susun(); }
    else if (b.dataset.a === 'cek') cek();
    else if (b.dataset.a === 'periksa') periksa();
  });
  function tutup() { el.hidden = true; hasil = ''; hapusPenanda(); tulisChip(); }
  const buka = () => { el.hidden = false; posisi.buka = null; susun(); aturKecil(false); tulisChip(); periksaBilaWaktunya(); };
  chip.addEventListener('click', buka);
  Object.keys(aktif).forEach(id => { daftarkan(id); if (LAYERS[id]) nyalakan(id); else delete aktif[id]; });

  // Saat aplikasi dibuka, hanya pemakai layer yang memeriksa; lainnya saat panel dibuka.
  if (Object.keys(aktif).length) setTimeout(periksaBilaWaktunya, 8000);

  return { buka, tutup, aktif: () => Object.assign({}, aktif), periksa };
}

window.LayerTematik = { LAYERS, GRUP, pasang };
})();
