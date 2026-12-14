/* Menyusun daftar layer dari server penyedia (file yang sama di Peta Survei dan Survei KEHATI).
   Aplikasi memakainya untuk memeriksa layer baru atau diperbarui; layer-katalog.js bawaan juga
   dibuat dengan fungsi yang sama. Server yang tidak menjawab tidak mengubah daftarnya. */
(function () {
'use strict';

const AKAR_K = 'https://geoportal.planologi.kehutanan.go.id/server/rest/services';
const FOLDER_K = 'Peta_Interaktif_2026'; // alamat layanan Kemenhut di katalog relatif ke folder ini
const AKAR_B = 'https://kspservices.big.go.id/satupeta/rest/services/PUBLIK';
const RBI = 'BASEMAP/Rupabumi_Indonesia/MapServer';
const URL_RBI = 'https://geoservices.big.go.id/rbi/rest/services/' + RBI;
const S2 = 'https://ic.imagery1.arcgis.com/arcgis/rest/services/Sentinel2_10m_LandCover/ImageServer';

// Nama yang mudah dibaca, tanpa tanggal: tanggalnya dibaca dari nama data di server.
const KEMENHUT = {
  Areal_Kebakaran_Hutan_dan_Lahan_2025: 'Areal kebakaran hutan & lahan 2025',
  Areal_Kebakaran_Hutan_dan_Lahan_Periode_Berjalan: 'Areal kebakaran periode berjalan',
  BATAS_KABKOTA_AR: 'Batas kabupaten/kota', BATAS_PROV_AR: 'Batas provinsi', BLOK_KK_AR_50K: 'Blok kawasan konservasi',
  DAS_AR_50K: 'Daerah aliran sungai (DAS)', DEFORESTASI_2023_2024_AR_250K: 'Deforestasi 2023–2024', DEFORESTASI_2024_2025_AR_50K: 'Deforestasi 2024–2025',
  HUTAN_ADAT_AR_50K: 'Hutan adat', KHDTK_AR_50K: 'Kawasan hutan dengan tujuan khusus (KHDTK)', KHKP_AR_50K: 'KHKP 1:50.000',
  KLASIFIKASI_DAS_AR_50K: 'Klasifikasi DAS', KLASTERIHN_PNT_250K: 'Klaster inventarisasi hutan nasional (titik)',
  KPHK_AR_250K: 'KPH Konservasi', KPHP_KPHL: 'KPH Produksi & KPH Lindung', KWSHUTAN_AR_250K: 'Kawasan hutan',
  LAHAN_KRITIS_AR_50K: 'Lahan kritis', NSDH_AR_250K: 'Neraca sumber daya hutan', PAPH_AR_250K: 'PAPH',
  PBPH_AR_50K: 'Perizinan berusaha pemanfaatan hutan (PBPH)', PERSEMAIAN_PNT_250K: 'Persemaian permanen (titik)',
  PIAPS_AR_250K: 'Indikatif areal perhutanan sosial (PIAPS)', PIPPIB_AR_250K: 'PIPPIB', PKK_AR_50K: 'Persetujuan kemitraan kehutanan',
  PL2024_AR_50K: 'Penutupan lahan 2024', PL_AR_250K: 'Penutupan lahan terbaru', PLSKWSHUTAN_AR_50K: 'Pelepasan kawasan hutan',
  PPHD_AR_50K: 'Persetujuan pengelolaan hutan desa', PPHKm_AR_50K: 'Persetujuan hutan kemasyarakatan', PPHTR_AR_50K: 'Persetujuan hutan tanaman rakyat',
  PPKH_AR_50K_012026: 'Penggunaan kawasan hutan (PPKH)', PPTPKH_AR_250K_REV_IV: 'Penyelesaian penguasaan tanah dalam kawasan hutan (PPTPKH rev. IV)',
  Rawan_Erosi_Skala_1_50_000: 'Rawan erosi', RAWAN_KARHUTLA_AR_250K: 'Rawan kebakaran hutan & lahan', RAWAN_LIMPASAN_AR_50K: 'Rawan limpasan',
  RBI50K_ADMINISTRASI_KAB_KOTA_202512: 'Batas administrasi kabupaten/kota (RBI)', RBI50K_ADMINISTRASI_PROVINSI_202512: 'Batas administrasi provinsi (RBI)',
  REFORESTASI_2023_2024_AR_250K: 'Reforestasi 2023–2024', REFORESTASI_2024_2025_AR_50K: 'Reforestasi 2024–2025', RENJA_FOLU_2030_AR_250K_051224: 'Rencana FOLU Net Sink 2030',
  RKTN_AR_250K: 'Rencana kehutanan tingkat nasional (RKTN)', SATWA_DILINDUNGI_AR_250K: 'Sebaran satwa dilindungi',
  SEBARAN_HOTSPOT_JANUARI_DESEMBER_2025_PNT_250K: 'Titik panas Januari–Desember 2025', SEBARAN_HOTSPOT_KAWASAN_HUTAN_BULANAN: 'Titik panas di kawasan hutan',
  ZONA_TN_AR_50K: 'Zona taman nasional',
};
const BIGJUDUL = {
  BATAS_WILAYAH: 'BIG: Batas wilayah', KAWASAN_KHUSUS_DAN_TRANSMIGRASI: 'BIG: Kawasan khusus & transmigrasi', KEHUTANAN: 'BIG: Kehutanan',
  PERENCANAAN_RUANG: 'BIG: Perencanaan ruang', PERIZINAN_DAN_PERTANAHAN: 'BIG: Perizinan & pertanahan', SARANA_PRASARANA: 'BIG: Sarana & prasarana',
  SUMBER_DAYA_ALAM_DAN_LINGKUNGAN: 'BIG: Sumber daya alam & lingkungan',
};
/* Rupabumi: satu pilihan per unsur, mencakup kelompoknya di semua skala (server memilih skala yang cocok). */
const UNSUR = [
  ['Nama tempat (toponim)', /^toponim/i],
  ['Batas negara, daerah & garis pantai', /^Batas dan Garis/i],
  ['Jalan, rel & transportasi', /^Transportasi/i],
  ['Titik transportasi (terminal, dermaga, stasiun)', /^Lokasi Transportasi/i],
  ['Bangunan & lingkungan terbangun', /^Lingkungan Terbangun/i],
  ['Titik bangunan & fasilitas', /^Lokasi (Lingkungan|Bangunan)/i],
  ['Jaringan utilitas (listrik, pipa)', /^Util+itas/i],
  ['Titik utilitas', /^Lokasi Utilitas/i],
  ['Sungai & garis perairan', /^Garis Hidrografi/i],
  ['Perairan (sungai lebar, danau, rawa)', /^Hidrografi/i],
  ['Titik perairan (mata air, air terjun)', /^Lokasi Hidrografi/i],
  ['Vegetasi', /^Vegetasi/i],
  ['Penutupan lahan', /^(Penutupan Lahan|Lahan Area)/i],
  ['Geologi & tanah', /^(Geologi|Tanah|Lokasi Geologi)$/i],
  ['Nama laut & gunung bawah laut', /^Laut dan Gunung/i],
];

const BULAN = ['JAN', 'FEB', 'MAR', 'APR', 'MEI', 'JUN', 'JUL', 'AGU', 'SEP', 'OKT', 'NOV', 'DES'];
const NAMA_BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
/* Tanggal data dari nama di server, misalnya KPHK_AR_250K_102026 atau PIPPIB_2026_II_AR_250K. */
function tanggal(nama) {
  const s = String(nama || '').toUpperCase().replace(/ /g, '_');
  let m;
  if ((m = s.match(/JANJUN_?(20\d\d)/))) return 'Jan–Jun ' + m[1];
  if ((m = s.match(new RegExp(`(${BULAN.join('|')})[A-Z]{0,6}_?(20\\d\\d)`)))) return `${NAMA_BULAN[BULAN.indexOf(m[1])]} ${m[2]}`;
  if ((m = s.match(/(?:^|_)(0[1-9]|1[0-2])_?(20\d\d)(?=_|$)/))) return `${NAMA_BULAN[m[1] - 1]} ${m[2]}`;
  if ((m = s.match(/(20\d\d)_(II|I)(?=_|$)/))) return `${m[1]} periode ${m[2]}`;
  if ((m = s.match(/(20\d\d)/))) return m[1];
  return '';
}

const rapi = s => String(s).replace(/_/g, ' ').replace(/\*/g, '').replace(/\bPeta\b\s*/gi, '').replace(/\blzin\b/g, 'Izin').replace(/\s+/g, ' ').trim().replace(/^./, c => c.toUpperCase());
const lapisan = j => (j.layers || []).map(l => ({ id: l.id, n: l.name, induk: l.parentLayerId, anak: !!(l.subLayerIds && l.subLayerIds.length), min: l.minScale }));
// Skala terkecil tempat layer mulai tergambar: batas sendiri atau batas kelompok induknya.
const batas = (semua, l) => { const v = []; for (let x = l; x; x = semua.find(y => y.id === x.induk)) if (x.min) v.push(x.min); return v.length ? Math.round(Math.min(...v)) : 0; };
const antre = async (daftar, n, kerja) => { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < daftar.length) await kerja(daftar[i++]); })); };

/* lama: daftar sekarang (boleh kosong). ambil(url): mengembalikan isi JSON. */
async function susun(lama, ambil) {
  const baca = async u => { const j = await ambil(u + '?f=json'); if (!j || j.error) throw new Error(u); return j; };
  const gagal = new Set();
  const lamaGrup = s => lama.filter(g => g.s === s);

  async function kemenhut() {
    const simpanan = lamaGrup('k').flatMap(g => g.item);
    const folder = ((await baca(AKAR_K)).folders || []).filter(f => /^Peta_Interaktif_20\d\d$/.test(f)).sort().pop();
    if (!folder) throw new Error('folder');
    const layanan = ((await baca(`${AKAR_K}/${folder}`)).services || []).filter(s => s.type === 'MapServer').map(s => s.name.split('/').pop());
    if (!layanan.length) throw new Error('kosong');
    const item = [];
    await antre(layanan, 3, async nama => {
      const svc = `${folder === FOLDER_K ? '' : `../${folder}/`}${nama}/MapServer`;
      try {
        const semua = lapisan(await baca(`${AKAR_K}/${folder}/${nama}/MapServer`)), daun = semua.filter(l => !l.anak);
        daun.forEach(l => {
          const pokok = KEMENHUT[nama] || rapi(nama), t = tanggal(l.n) || tanggal(nama);
          const label = pokok + (daun.length > 1 && /EKSPLORASI/.test(l.n) ? ' – eksplorasi' : '') + (t && !pokok.includes(t.slice(-4)) ? ` (${t})` : '');
          item.push([label, svc, l.id, batas(semua, l), l.n]);
        });
      } catch (e) { gagal.add('Kementerian Kehutanan'); item.push(...simpanan.filter(x => x[1] === svc)); }
    });
    item.sort((a, b) => a[0].localeCompare(b[0], 'id') || String(a[1]).localeCompare(String(b[1])) || a[2] - b[2]);
    return [{ n: 'Kementerian Kehutanan (Peta Interaktif)', s: 'k', item }];
  }

  async function big() {
    const layanan = ((await baca(AKAR_B)).services || []).filter(s => s.type === 'MapServer').map(s => s.name.split('/').pop());
    if (!layanan.length) throw new Error('kosong');
    const hasil = [];
    await antre(layanan, 3, async nama => {
      const judul = BIGJUDUL[nama] || 'BIG: ' + rapi(nama), svc = nama + '/MapServer';
      try {
        const semua = lapisan(await baca(`${AKAR_B}/${svc}`));
        hasil.push({ n: judul, s: 'b', item: semua.filter(l => !l.anak).map(l => {
          const induk = semua.find(y => y.id === l.induk);
          const label = induk && !rapi(l.n).toLowerCase().includes(rapi(induk.n).toLowerCase()) ? `${rapi(induk.n)} › ${rapi(l.n)}` : rapi(l.n);
          return [label, svc, l.id, batas(semua, l)];
        }) });
      } catch (e) { gagal.add('BIG'); hasil.push(...lamaGrup('b').filter(g => g.n === judul)); }
    });
    return hasil.sort((a, b) => a.n.localeCompare(b.n, 'id'));
  }

  async function rupabumi() {
    const semua = lapisan(await baca(URL_RBI));
    const atas = semua.filter(l => l.induk === -1), kedua = atas.flatMap(a => semua.filter(l => l.induk === a.id));
    if (!kedua.length) throw new Error('kosong');
    const item = UNSUR.map(([nama, pola]) => [nama, RBI, kedua.filter(l => pola.test(l.n)).map(l => l.id).join(','), 0]).filter(x => x[2]);
    item.unshift(['Semua unsur rupabumi sekaligus', RBI, atas.map(l => l.id).join(','), 0]);
    return [{ n: 'Unsur peta dasar (Rupabumi BIG)', s: 'r', item }];
  }

  const atau = async (kerja, sumber, s) => { try { return await kerja(); } catch (e) { gagal.add(sumber); return lamaGrup(s); } };
  const [r, k, b, tahunS2] = await Promise.all([
    atau(rupabumi, 'Rupabumi BIG', 'r'), atau(kemenhut, 'Kementerian Kehutanan', 'k'), atau(big, 'BIG', 'b'),
    // Sentinel-2: tahun penuh terakhir yang tersedia.
    baca(S2).then(j => new Date(j.timeInfo.timeExtent[1] - 2 * 864e5).getUTCFullYear()).catch(() => 0),
  ]);
  return { grup: [...r, ...k, ...b], gagal: [...gagal], tahunS2 };
}

const kunci = (s, x) => `${s}|${x[1]}|${x[2]}`;
/* Layer yang baru, yang berganti nama/tanggal data, dan yang sudah tidak ada. */
function banding(lama, baru) {
  const isi = d => new Map(d.flatMap(g => g.item.map(x => [kunci(g.s, x), x])));
  const a = isi(lama), b = isi(baru);
  return {
    baru: [...b.keys()].filter(k => !a.has(k)),
    berubah: [...b.keys()].filter(k => a.has(k) && (a.get(k)[0] !== b.get(k)[0] || a.get(k)[4] !== b.get(k)[4])),
    hilang: [...a.keys()].filter(k => !b.has(k)),
  };
}

window.PembaruanLayer = { susun, banding, kunci, tanggal };
})();
