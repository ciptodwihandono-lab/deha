/* Daftar nama tempat yang disimpan di HP (data-nama/, dari BIG dan GeoNames), sehingga bisa dicari tanpa sinyal.
   Diunduh sekali ke simpanan tersendiri, jadi tidak ikut terunduh ulang saat aplikasi diperbarui.
   Dipakai sama di Peta Survei dan Survei KEHATI. Tiap perubahan keadaan mengirim peristiwa "namatempat".
   window.NamaLokal.cari(u, pusat) → { desa, rupa }, atau null selama daftar belum dimuat. */
(() => {
const DIR = new URL('data-nama/', document.currentScript.src).href;
const SIMPAN = 'nama-tempat';
const status = { tahap: '', selesai: 0, total: 0 };
let data = null, janjiUnduh = null, janjiMuat = null;

const kabar = isi => { Object.assign(status, isi); window.dispatchEvent(new Event('namatempat')); };
const rapat = s => String(s || '').toUpperCase().replace(/[^\p{L}\p{N}]/gu, '');
const jeda = () => new Promise(r => setTimeout(r));
const KATA_ALAM = /^(PANTAI|MUARA|KUALA|SUNGAI|PULAU|TANJUNG|UJUNG|TELUK|GUNUNG|BUKIT|DANAU|RAWA|HUTAN|MANGROVE|KAWASAN|TAMAN|NASIONAL|SUAKA|MARGASATWA|CAGAR|ALAM|WISATA|PELABUHAN|DERMAGA|AIR|TERJUN|PASIR|KEE)$/;
const PERMUKIMAN = /^(Kampung|Dusun|Desa|Permukiman|Kota|Ibu ?kota|Bagian)/i;

/* Pastikan semua bagian daftar tersimpan. Versi baru dipakai hanya setelah seluruh bagiannya terunduh. */
async function siapkan() {
  const cache = await caches.open(SIMPAN), kunci = DIR + 'daftar.json';
  const lama = await cache.match(kunci).then(r => r && r.json());
  let baru = null;
  try { const r = await fetch(kunci, { cache: 'no-store' }); if (r.ok) baru = await r.json(); } catch (e) { /* tanpa sinyal */ }
  const url = (d, b) => `${DIR}${b}?v=${d.versi}`;
  for (const daftar of [baru, lama]) {
    if (!daftar) continue;
    try {
      let n = 0;
      for (const b of daftar.bagian) {
        if (!(await cache.match(url(daftar, b)))) {
          kabar({ tahap: 'mengunduh', selesai: n, total: daftar.bagian.length });
          const r = await fetch(url(daftar, b), { cache: 'no-cache' });
          if (!r.ok) throw new Error('HTTP ' + r.status);
          await cache.put(url(daftar, b), r);
        }
        n++;
      }
      await cache.put(kunci, new Response(JSON.stringify(daftar), { headers: { 'content-type': 'application/json' } }));
      for (const q of await cache.keys()) if (q.url.startsWith(DIR) && q.url !== kunci && !q.url.endsWith('?v=' + daftar.versi)) await cache.delete(q);
      return { cache, daftar, url: b => url(daftar, b) };
    } catch (e) { /* coba versi yang sudah tersimpan */ }
  }
  throw new Error('daftar nama belum terunduh');
}
function unduh() {
  if (!janjiUnduh) janjiUnduh = siapkan().then(
    s => { kabar({ tahap: data ? 'siap' : 'tersimpan' }); return s; },
    e => { janjiUnduh = null; kabar({ tahap: 'gagal' }); throw e; });
  return janjiUnduh;
}

async function baca() {
  const { cache, daftar, url } = await unduh();
  kabar({ tahap: 'memuat' });
  const nama = [], lat = [], lon = [], wil = [], kode = [], kunci = [], wilayah = [['', '', '', '']];
  for (const b of daftar.bagian) {
    const teks = await (await cache.match(url(b))).text();
    let w = 0, lat0 = 0, lon0 = 0;
    for (const baris of teks.split('\n')) {
      if (!baris) continue;
      if (baris[0] === '@') {
        const [kec, kab, prov, a, o] = baris.slice(1).split('|');
        lat0 = +a; lon0 = +o;
        w = wilayah.push([kec, kab, prov, `${rapat(kec)}|${rapat(kab)}|${rapat(prov)}`]) - 1;
        continue;
      }
      const [n, a, o, k] = baris.split('|');
      nama.push(n); lat.push(lat0 + +a); lon.push(lon0 + +o); wil.push(w);
      // Desa: nomor OBJECTID BIG (positif). Lainnya: nomor jenis (negatif atau nol).
      kode.push(!k ? 0 : k[0] === '#' ? +k.slice(1) : -k);
      kunci.push(rapat(n));
    }
    await jeda();
  }
  const awal = new Int32Array(kunci.length + 1);
  for (let i = 0; i < kunci.length; i++) awal[i + 1] = awal[i] + kunci[i].length + 1;
  data = { nama, lat: Int32Array.from(lat), lon: Int32Array.from(lon), wil: Int32Array.from(wil), kode: Int32Array.from(kode), semua: kunci.join('\n') + '\n', awal, wilayah, jenis: daftar.jenis };
  kabar({ tahap: 'siap' });
}
function muat() {
  if (data) return Promise.resolve();
  if (!janjiMuat) janjiMuat = baca().catch(e => { janjiMuat = null; kabar({ tahap: 'gagal' }); throw e; });
  return janjiMuat;
}

const kunciBaris = i => data.semua.slice(data.awal[i], data.awal[i + 1] - 1);
function barisDi(p) {
  let a = 0, b = data.awal.length - 2;
  while (a < b) { const t = (a + b + 1) >> 1; if (data.awal[t] <= p) a = t; else b = t - 1; }
  return a;
}
const diDaerah = (i, daerah) => daerah.every(a => data.wilayah[data.wil[i]][3].includes(a));

/* Nama yang memuat semua kata secara berurutan; spasi boleh ada atau tidak ("Sungai Jaya" = "Sungaijaya"). */
function temukan(kata, daerah, desa) {
  const utama = kata.reduce((a, b) => (b.length > a.length ? b : a)), hasil = [];
  for (let p = data.semua.indexOf(utama); p >= 0;) {
    const i = barisDi(p);
    p = data.semua.indexOf(utama, data.awal[i + 1]);
    if ((data.kode[i] > 0) !== desa) continue;
    if (kata.length > 1) {
      const k = kunciBaris(i);
      let q = 0;
      if (!kata.every(w => { const j = k.indexOf(w, q); q = j + w.length; return j >= 0; })) continue;
    }
    if (diDaerah(i, daerah)) hasil.push(i);
  }
  return hasil;
}

/* Tanpa koma, satu atau dua kata terakhir boleh jadi nama daerah: "wonorejo pasuruan". */
function pilihan(kata, daerah) {
  const semua = [[kata, daerah]];
  if (!daerah.length) for (let k = 1; k <= 2 && k < kata.length; k++) {
    const depan = kata.slice(0, -k), belakang = kata.slice(-k).join('');
    if (depan.join('').length >= 3 && belakang.length >= 3) semua.push([depan, [belakang]]);
  }
  return semua;
}

/* Urutan: sama persis, berawalan, memuat; lalu permukiman; lalu yang dekat tampilan peta. */
function urutkan(daftar, desa, pusat) {
  const semua = [], sudah = new Set();
  for (const [kata, daerah] of daftar) {
    const dicari = kata.join('');
    for (const i of temukan(kata, daerah, desa)) {
      if (sudah.has(i)) continue;
      sudah.add(i);
      const k = kunciBaris(i).replace(/^(DUSUN|KAMPUNG|DESA)(?=.)/, '');
      const cocok = k === dicari ? 0 : k.startsWith(dicari) ? 1 : k.includes(dicari) ? 2 : 3;
      const jenis = data.jenis[-data.kode[i]] || '';
      const bukanKampung = desa || !jenis || PERMUKIMAN.test(jenis) ? 0 : 1;
      const jarak = pusat ? Math.hypot(data.lat[i] / 1e4 - pusat.lat, data.lon[i] / 1e4 - pusat.lng) : 0;
      semua.push([cocok, bukanKampung, jarak, i]);
    }
  }
  return semua.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]).map(x => x[3]);
}

function isiHasil(i) {
  const [kec, kab, prov] = data.wilayah[data.wil[i]];
  const h = { label: data.nama[i], lat: data.lat[i] / 1e4, lon: data.lon[i] / 1e4 };
  const desa = data.kode[i] > 0;
  if (desa) h.oid = data.kode[i];
  h.sub = [desa ? 'Desa/kel.' : data.jenis[-data.kode[i]] || 'Nama rupabumi', kec && 'Kec. ' + kec, kab, prov].filter(Boolean).join(' · ');
  return h;
}

/* u = { nama: [kata], area: [[kata]], kecamatan } seperti hasil urai() di cari-big.js. */
function cari(u, pusat) {
  if (!data) return null;
  const kata = u.nama.map(rapat).filter(Boolean), daerah = u.area.map(a => rapat(a.join(''))).filter(Boolean);
  if (kata.join('').length < 3) return { desa: { hasil: [] }, rupa: { hasil: [] }, pendek: true };
  let desa, rupa = [], mirip = false;
  if (u.kecamatan) {
    const dicari = kata.join('');
    desa = [];
    for (let i = 0; i < data.kode.length; i++) if (data.kode[i] > 0 && rapat(data.wilayah[data.wil[i]][0]).includes(dicari) && diDaerah(i, daerah)) desa.push(i);
  } else {
    desa = urutkan([[kata, daerah]], true, pusat);
    rupa = urutkan([[kata, daerah]], false, pusat);
    // Kata terakhir baru dianggap nama daerah bila nama lengkapnya tidak ada.
    if (!desa.length && !rupa.length) {
      desa = urutkan(pilihan(kata, daerah).slice(1), true, pusat);
      rupa = urutkan(pilihan(kata, daerah).slice(1), false, pusat);
    }
    let awal = 0;
    while (awal < kata.length - 1 && KATA_ALAM.test(kata[awal])) awal++;
    if (awal && desa.length < 3 && !rupa.length) {
      const sisa = urutkan(pilihan(kata.slice(awal), daerah), true, pusat);
      mirip = !desa.length && sisa.length > 0;
      desa = [...new Set(desa.concat(sisa))];
    }
  }
  const maks = u.kecamatan ? 60 : 20;
  return {
    desa: { mirip, lebih: Math.max(0, desa.length - maks), hasil: desa.slice(0, maks).map(isiHasil) },
    rupa: { lebih: Math.max(0, rupa.length - 30), hasil: rupa.slice(0, 30).map(isiHasil) }
  };
}

/* Keterangan singkat keadaan daftar, untuk ditampilkan di panel pencarian. */
function ket() {
  if (status.tahap === 'mengunduh') return `Mengunduh daftar nama tempat: bagian ${status.selesai + 1} dari ${status.total}…`;
  if (status.tahap === 'memuat') return 'Membuka daftar nama tempat…';
  return '';
}
const SUMBER = 'Nama tempat: <a href="https://www.big.go.id" target="_blank" rel="noopener">BIG</a> dan <a href="https://www.geonames.org" target="_blank" rel="noopener">GeoNames</a> (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>)';

window.NamaLokal = { cari, muat, unduh, ket, status, SUMBER, get siap() { return !!data; } };

// Diunduh diam-diam beberapa detik setelah aplikasi dibuka, kecuali HP diatur hemat data.
setTimeout(() => { if (navigator.onLine && window.caches && !(navigator.connection && navigator.connection.saveData)) unduh().catch(() => {}); }, 8000);
})();
