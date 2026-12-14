/* Pencarian nama tempat sampai pelosok dari server Badan Informasi Geospasial (BIG):
   seluruh desa/kelurahan (batas wilayah), dan nama dusun, kampung, serta unsur rupabumi di wilayah yang
   toponimnya bisa ditanya. Dipakai sama di Peta Survei dan Survei KEHATI.
   window.CariBIG.cari(q, pusat, kabar) → kabar({ desa, rupa }) tiap ada jawaban.
   window.CariBIG.batas(oid) → garis batas dan titik tengah satu desa. */
(() => {
const DASAR = 'https://geoservices.big.go.id/rbi/rest/services/';
const DESA = DASAR + 'BATASWILAYAH/BATAS_DESAKEL_AR/MapServer/0';

/* [layanan, nomor layer, kolom nama, wilayah, jenis skema]. Layer BIG lain tidak menjawab pencarian,
   jadi tidak dicantumkan. */
const RUPA = [
  ...[['ACEH05', 'Aceh'], ['ACEH08', 'Aceh'], ['ACEH09', 'Aceh'], ['AL_LAMPUNG', 'Aceh/Lampung'], ['LAMPUNG01', 'Lampung'], ['LAMPUNG03', 'Lampung'], ['LAMPUNG05', 'Lampung'], ['MUNABUTON01', 'Muna–Buton'], ['MUNABUTON02', 'Muna–Buton']]
    .map(([k, w]) => [`TOPONIMI/RBI_2014_25K_${k}_TOPONIM`, 0, 'TOPONIM', w, 'lama']),
  ['TOPONIMI/RBI_2014_25K_BABEL02_TOPONIM_PT', 0, 'TOPONIM', 'Bangka Belitung', 'lama'],
  ['TOPONIMI/RBI_2014_25K_SULAWESITENGGARA_TOPONIM', 0, 'TOPONIM', 'Sulawesi Tenggara', 'sultra'],
  ...[['KALIMANTAN02', 'TOPONIM'], ['KALIMANTAN04', 'TOPONIMI'], ['PAPUA01', 'TOPONIM'], ['PAPUA02', 'TOPONIM'], ['PAPUA04', 'TOPONIMI'], ['PAPUA06', 'TOPONIM'], ['PAPUA08', 'TOPONIMI'], ['PAPUA10', 'TOPONIM']]
    .map(([k, a]) => [`TOPONIMI/RBI_2016_25K_${k}_${a}`, 0, 'NAMOBJ', '', 'baru']),
  ...[1, 2].map(n => [`TOPONIMI/Gasetir_RI_2023_Penetapan_${n}`, 0, 'NAMMAP', 'Gasetir RI', 'gasetir'])
];

const AWALAN = /^(DESA|KELURAHAN|KEL|DS|DUSUN|DSN|KAMPUNG|KAMPONG|KP|GAMPONG|NAGARI|PEKON|TIYUH)\b\.?\s*/;
const KATA_WILAYAH = /^(KAB|KABUPATEN|KOTA|KEC|KECAMATAN|PROV|PROVINSI)\.?$/;
const bersih = s => String(s || '').toUpperCase().replace(/[^\p{L}\p{N} .'\-,]/gu, ' ').replace(/\s+/g, ' ').trim();
const sql = s => s.replace(/'/g, "''");
const rapat = s => String(s || '').toUpperCase().replace(/[^\p{L}\p{N}]/gu, '');
/* "Sungai Jaya" harus juga menemukan "SUNGAIJAYA": spasi boleh ada atau tidak. */
const cocok = (kolom, kata) => `UPPER(${kolom}) LIKE '%${sql(kata.join('%'))}%'`;
const diWilayah = kata => `(${['WADMKC', 'WADMKK', 'WADMPR'].map(k => cocok(k, kata)).join(' OR ')} OR UPPER(WADMKC) = '${sql([...kata.join('')].join(' '))}')`;
const rapikanNama = s => /^(\p{L} )+\p{L}$/u.test(String(s || '').trim()) ? String(s).replace(/ /g, '') : s;
/* Nama alam yang sering tidak tercatat (pantai, muara, pulau): desanya dicari dari kata sisanya. */
const KATA_ALAM = /^(PANTAI|MUARA|KUALA|SUNGAI|PULAU|TANJUNG|UJUNG|TELUK|GUNUNG|BUKIT|DANAU|RAWA|HUTAN|MANGROVE|KAWASAN|TAMAN|NASIONAL|SUAKA|MARGASATWA|CAGAR|ALAM|WISATA|PELABUHAN|DERMAGA|AIR|TERJUN|PASIR|KEE)$/;

/* "desa wonorejo, pasuruan" atau "wonorejo pasuruan" atau "kecamatan pekutatan". */
function urai(q) {
  let [nama, ...area] = bersih(q).split(',').map(s => s.trim()).filter(Boolean);
  nama = nama || '';
  const kecamatan = /^(KECAMATAN|KEC)\b\.?\s*/.test(nama);
  nama = nama.replace(/^(KECAMATAN|KEC)\b\.?\s*/, '').replace(AWALAN, '');
  const kata = s => s.split(' ').filter(w => w && !KATA_WILAYAH.test(w));
  return { nama: kata(nama), area: area.map(kata).filter(a => a.length), kecamatan };
}

function syaratDesa({ nama, area, kecamatan }) {
  const tambahan = area.map(diWilayah);
  if (kecamatan) return [cocok('WADMKC', nama), ...tambahan].join(' AND ');
  const pilihan = [cocok('WADMKD', nama)];
  if (!area.length) for (let k = 1; k <= 2 && k < nama.length; k++) {
    const depan = nama.slice(0, -k), belakang = nama.slice(-k);
    if (depan.join('').length >= 3 && belakang.join('').length >= 3) pilihan.push(`(${cocok('WADMKD', depan)} AND ${diWilayah(belakang)})`);
  }
  return [`(${pilihan.join(' OR ')})`, ...tambahan].join(' AND ');
}

async function tanya(url, isi, batas) {
  const putus = new AbortController(), waktu = setTimeout(() => putus.abort(), batas);
  try {
    const r = await fetch(`${url}/query?${new URLSearchParams({ f: 'json', ...isi })}`, { signal: putus.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    if (j.error) throw new Error(j.error.message || 'galat server');
    return j.features || [];
  } finally { clearTimeout(waktu); }
}

const peringkat = (nama, dicari) => { const a = rapat(nama); return a === dicari ? 0 : a.startsWith(dicari) ? 1 : a.includes(dicari) ? 2 : 3; };

async function cariDesa(u, pusat) {
  const dicari = rapat((u.kecamatan ? [] : u.nama).join('')) || '';
  const isi = { where: syaratDesa(u), outFields: 'OBJECTID,WADMKD,WADMKC,WADMKK,WADMPR', returnGeometry: false, resultRecordCount: 600 };
  let semua = await tanya(DESA, isi, 60000), mirip = false;
  let awal = 0;
  while (!u.kecamatan && awal < u.nama.length - 1 && KATA_ALAM.test(u.nama[awal])) awal++;
  if (awal && semua.length < 3) {
    const sisa = await tanya(DESA, { ...isi, where: syaratDesa({ ...u, nama: u.nama.slice(awal) }) }, 60000);
    const ada = new Set(semua.map(x => x.attributes.OBJECTID));
    mirip = !semua.length && sisa.length > 0;
    semua = semua.concat(sisa.filter(x => !ada.has(x.attributes.OBJECTID)));
  }
  const dekat = new Set();
  // Nama pasaran (Sukamaju, Wonorejo): yang dekat tampilan peta didahulukan.
  if (semua.length > 15 && pusat) {
    try {
      const f = await tanya(DESA, { ...isi, geometry: [pusat.lng - 1.5, pusat.lat - 1.5, pusat.lng + 1.5, pusat.lat + 1.5].join(','), geometryType: 'esriGeometryEnvelope', inSR: 4326, spatialRel: 'esriSpatialRelIntersects', resultRecordCount: 100 }, 20000);
      f.forEach(x => dekat.add(x.attributes.OBJECTID));
      const ada = new Set(semua.map(x => x.attributes.OBJECTID));
      semua = semua.concat(f.filter(x => !ada.has(x.attributes.OBJECTID)));
    } catch (e) { /* urutan biasa saja */ }
  }
  const nilai = a => (dicari ? peringkat(a.WADMKD, dicari) : 0) * 2 + (dekat.has(a.OBJECTID) ? 0 : 1);
  const urut = semua.map(f => f.attributes).filter(a => a.WADMKD)
    .sort((a, b) => nilai(a) - nilai(b) || String(a.WADMPR).localeCompare(b.WADMPR) || String(a.WADMKD).localeCompare(b.WADMKD));
  return {
    mirip, lebih: Math.max(0, urut.length - 20),
    hasil: urut.slice(0, 20).map(a => ({ oid: a.OBJECTID, label: a.WADMKD, sub: `Desa/kel. · Kec. ${rapikanNama(a.WADMKC) || '?'} · ${a.WADMKK || '?'} · ${a.WADMPR || '?'}` }))
  };
}

async function cariRupa(u, pusat, kabar) {
  if (u.kecamatan) return [];
  const temuan = [];
  let gagal = 0;
  // Hanya layer 2016 yang mencatat kabupaten; layer lain dipakai bila nama wilayahnya cocok dengan yang diketik.
  const sumber = u.area.length ? RUPA.filter(r => r[4] === 'baru' || u.area.every(a => rapat(r[3]).includes(rapat(a.join(''))))) : RUPA;
  await Promise.all(sumber.map(async ([layanan, layer, kolom, wilayah, skema]) => {
    let syarat = cocok(kolom, u.nama);
    if (skema === 'baru' && u.area.length) syarat = [syarat, ...u.area.map(diWilayah)].join(' AND ');
    const kolomLain = { lama: '', sultra: ',NAMA_UNSUR', baru: ',FTYPE,WADMKD,WADMKC,WADMKK', gasetir: ',FTYPE' }[skema];
    const isi = { where: syarat, outFields: kolom + kolomLain, returnGeometry: true, outSR: 4326, geometryPrecision: 5 };
    if (skema !== 'sultra') isi.resultRecordCount = 25;
    try {
      const fitur = await tanya(`${DASAR}${layanan}/MapServer/${layer}`, isi, 30000);
      for (const f of fitur.slice(0, 60)) {
        const a = f.attributes, g = f.geometry || {}, p = [g.x, g.y];
        const label = String(a[kolom] || '').trim();
        if (!label || !isFinite(p[0]) || !isFinite(p[1])) continue;
        const ket = [a.FTYPE || (skema === 'sultra' ? a.NAMA_UNSUR : ''), a.WADMKD && 'Desa ' + a.WADMKD, a.WADMKC && 'Kec. ' + a.WADMKC, a.WADMKK || wilayah].filter(x => x && String(x).trim());
        temuan.push({ lon: p[0], lat: p[1], label, sub: ket.join(' · ') || 'Rupabumi BIG' });
      }
      if (fitur.length) kabar(rapikan(temuan, u, pusat));
    } catch (e) { gagal++; }
  }));
  if (sumber.length && gagal === sumber.length) throw new Error('tidak terjangkau');
  return rapikan(temuan, u, pusat);
}

function rapikan(temuan, u, pusat) {
  const dicari = rapat(u.nama.join(''));
  const jarak = h => pusat ? Math.hypot(h.lat - pusat.lat, h.lon - pusat.lng) : 0;
  // Kampung dan dusun didahulukan daripada sekolah atau kantor yang memakai nama sama.
  const bukanKampung = h => /^(Kampung|Dusun|Desa|Ibukota|Permukiman)/i.test(h.sub) || /^(Dusun|Kampung|Desa) /i.test(h.label) ? 0 : 1;
  const urut = temuan.slice().sort((a, b) => peringkat(a.label.replace(/^(Dusun|Kampung|Desa) /i, ''), dicari) - peringkat(b.label.replace(/^(Dusun|Kampung|Desa) /i, ''), dicari) || bukanKampung(a) - bukanKampung(b) || jarak(a) - jarak(b));
  const hasil = [];
  for (const h of urut) {
    // Nama yang sama dari dua layer di tempat yang sama cukup sekali.
    if (!hasil.some(x => rapat(x.label) === rapat(h.label) && Math.abs(x.lat - h.lat) < 0.002 && Math.abs(x.lon - h.lon) < 0.002)) hasil.push(h);
    if (hasil.length === 25) break;
  }
  return hasil;
}

const simpanan = new Map();
/* Dari daftar nama di HP (nama-lokal.js): langsung, juga tanpa sinyal. null selama daftar belum dimuat. */
const lokal = (q, pusat) => (window.NamaLokal && !dariTautan(q) ? NamaLokal.cari(urai(q), pusat) : null);

function cari(q, pusat, kabar) {
  const ada = lokal(q, pusat);
  if (ada) { kabar(ada); return; }
  if (window.NamaLokal) NamaLokal.muat().catch(() => {});
  const u = urai(q);
  if (u.nama.join('').length < 3) { kabar({ desa: { hasil: [] }, rupa: { hasil: [] }, pendek: true }); return; }
  const kunci = bersih(q);
  if (simpanan.has(kunci)) { kabar(simpanan.get(kunci)); return; }
  const k = { desa: { hasil: [], sibuk: true }, rupa: { hasil: [], sibuk: true } };
  const lapor = () => {
    if (!k.desa.sibuk && !k.rupa.sibuk && !k.desa.galat && !k.rupa.galat) simpanan.set(kunci, k);
    kabar(k);
  };
  lapor();
  cariDesa(u, pusat).then(r => { k.desa = r; }, () => { k.desa = { hasil: [], galat: true }; }).then(lapor);
  cariRupa(u, pusat, hasil => { k.rupa = { hasil, sibuk: true }; lapor(); })
    .then(hasil => { k.rupa = { hasil }; }, () => { k.rupa = { hasil: [], galat: true }; }).then(lapor);
}

/* Titik tengah bidang terbesar (bukan sekadar tengah kotak pembatas, yang bisa jatuh di laut). */
function tengah(rings) {
  let terbaik = null;
  for (const r of rings) {
    let luas = 0, x = 0, y = 0;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const c = r[j][0] * r[i][1] - r[i][0] * r[j][1]; luas += c; x += (r[j][0] + r[i][0]) * c; y += (r[j][1] + r[i][1]) * c; }
    if (luas && (!terbaik || Math.abs(luas) > Math.abs(terbaik.luas))) terbaik = { luas, lon: x / (3 * luas), lat: y / (3 * luas) };
  }
  return terbaik;
}
async function batas(oid) {
  const [f] = await tanya(DESA, { objectIds: oid, outFields: 'LUASWH,REMARK', returnGeometry: true, outSR: 4326, maxAllowableOffset: 0.0002, geometryPrecision: 5 }, 60000);
  const rings = f.geometry.rings, t = tengah(rings);
  const xs = rings.flat().map(p => p[0]), ys = rings.flat().map(p => p[1]);
  return {
    lat: t ? t.lat : ys[0], lon: t ? t.lon : xs[0],
    kotak: [[Math.min(...ys), Math.min(...xs)], [Math.max(...ys), Math.max(...xs)]],
    bidang: rings.map(r => [r.map(p => [p[1], p[0]])]),
    luas: f.attributes.LUASWH, indikatif: /indikatif/i.test(f.attributes.REMARK || '')
  };
}

/* Tautan Google Maps atau Google Earth yang ditempel: ambil koordinatnya. Tautan pendek (maps.app.goo.gl)
   tidak memuat koordinat, jadi hanya ditandai supaya pengguna diberi tahu. */
function dariTautan(s) {
  s = String(s || '');
  const u = s.match(/https?:\/\/\S+/i);
  if (!u || !/google\.|goo\.gl/i.test(u[0])) return null;
  if (/goo\.gl\//i.test(u[0])) return { pendek: true };
  let t = u[0].replace(/\+/g, ' ');
  try { t = decodeURIComponent(t); } catch (e) { /* dipakai apa adanya */ }
  const a = '(-?\\d+(?:\\.\\d+)?)';
  // !3d!4d adalah penanda tempatnya; @ hanya tengah layar, jadi dipakai paling akhir.
  for (const pola of [`!3d${a}!4d${a}`, `[?&](?:q|query|ll|destination)=\\s*${a},\\s*${a}`, `/(?:search|place)/\\s*${a},\\s*${a}`, `@${a},${a}`]) {
    const m = t.match(new RegExp(pola));
    if (m && Math.abs(+m[1]) <= 90 && Math.abs(+m[2]) <= 180) return { lat: +m[1], lon: +m[2] };
  }
  return { pendek: true };
}
/* Pencarian di aplikasi Google sendiri (data mereka tidak boleh disalin ke sini). */
const luar = q => [['Cari di Google Earth', `https://earth.google.com/web/search/${encodeURIComponent(q)}`], ['Cari di Google Maps', `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`]];
const PESAN_PENDEK = 'Tautan itu tidak memuat koordinat. Di Google Maps, tekan lama titiknya, salin angka koordinatnya, lalu tempel di sini.';
const PESAN_LUAR = 'Belum ketemu? Cari di Google, salin koordinat atau tautannya, lalu tempel di kotak ini.';

window.CariBIG = { cari, lokal, batas, dariTautan, luar, PESAN_PENDEK, PESAN_LUAR };
})();
