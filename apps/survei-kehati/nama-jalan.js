/* Nama jalan, sungai, tempat, dan garis jalan tipis di atas citra satelit.
   Datanya OpenStreetMap (ubin vektor OpenFreeMap, gratis tanpa kunci) dan digambar di HP, jadi tulisannya tajam.
   Ubin yang pernah dilihat disimpan, sehingga tetap tampil tanpa sinyal.
   Pakai: NamaJalan.lapisan({ cadangan: lapisanLain }).addTo(map). Dipakai sama di Peta Survei dan Survei KEHATI. */
(() => {
const SUMBER = 'https://tiles.openfreemap.org/planet';
const SIMPAN = 'nama-jalan', BATAS = 400, BASI = 60 * 864e5, DALAM = 14;
const DIPAKAI = ['transportation', 'transportation_name', 'place', 'water_name', 'waterway', 'poi'];

/* ---------- Pembaca ubin vektor (protobuf) ---------- */
function baca(buf) {
  let p = 0;
  const utf = new TextDecoder();
  const angka = () => { let n = 0, k = 1, b; do { b = buf[p++]; n += (b & 127) * k; k *= 128; } while (b > 127); return n; };
  const isi = (akhir, cb) => {
    while (p < akhir) {
      const t = angka(), no = t >>> 3, jenis = t & 7;
      if (cb(no, jenis)) continue;
      if (jenis === 0) angka(); else if (jenis === 2) { const n = angka(); p += n; } else p += jenis === 5 ? 4 : 8;
    }
  };
  const teks = () => { const n = angka(), s = utf.decode(buf.subarray(p, p + n)); p += n; return s; };
  const nilai = () => {
    const akhir = angka() + p;
    let v = null;
    isi(akhir, no => { if (no === 1) { v = teks(); return true; } if (no === 4 || no === 5) { v = angka(); return true; } return false; });
    return v;
  };
  const bentuk = (akhir, extent) => {
    const garis = [];
    let x = 0, y = 0, g = null;
    const zz = () => { const n = angka(); return n % 2 ? -(n + 1) / 2 : n / 2; };
    while (p < akhir) {
      const perintah = angka(), id = perintah & 7;
      for (let i = perintah >>> 3; i > 0 && id !== 7; i--) {
        x += zz(); y += zz();
        if (id === 1) { g = []; garis.push(g); }
        g.push([x / extent, y / extent]);
      }
    }
    return garis;
  };
  const lapis = {};
  const lapisan = akhir => {
    let nama = '', extent = 4096;
    const fitur = [], kunci = [], nilai2 = [];
    isi(akhir, no => {
      if (no === 1) { nama = teks(); return true; }
      if (no === 2) { const n = angka(); fitur.push([p, p + n]); p += n; return true; }
      if (no === 3) { kunci.push(teks()); return true; }
      if (no === 4) { nilai2.push(nilai()); return true; }
      if (no === 5) { extent = angka(); return true; }
      return false;
    });
    if (!DIPAKAI.includes(nama)) return;
    lapis[nama] = fitur.map(([awal, habis]) => {
      p = awal;
      const f = { jenis: 0, sifat: {}, garis: [] };
      isi(habis, (no, j) => {
        if (no === 2 && j === 2) { const s = angka() + p; while (p < s) { const k = kunci[angka()], v = nilai2[angka()]; f.sifat[k] = v; } return true; }
        if (no === 3) { f.jenis = angka(); return true; }
        if (no === 4) { const s = angka() + p; f.garis = bentuk(s, extent); return true; }
        return false;
      });
      return f;
    });
    p = akhir;
  };
  isi(buf.length, no => { if (no !== 3) return false; const akhir = angka() + p; lapisan(akhir); p = akhir; return true; });
  return lapis;
}

/* ---------- Ambil dan simpan ubin ---------- */
let pola = null, janjiPola = null;
function cariPola(baru) {
  if (baru) { pola = null; janjiPola = null; }
  if (pola) return Promise.resolve(pola);
  if (!janjiPola) {
    janjiPola = fetch(SUMBER, { cache: 'no-cache' }).then(r => r.json()).then(j => {
      pola = j.tiles[0];
      try { localStorage.setItem('nama-jalan-pola', pola); } catch (e) {}
      return pola;
    }).catch(e => {
      janjiPola = null;
      let lama = null;
      try { lama = localStorage.getItem('nama-jalan-pola'); } catch (x) {}
      if (lama) return lama;
      throw e;
    });
  }
  return janjiPola;
}

async function unduh(z, x, y, ulang) {
  const r = await fetch((await cariPola(ulang)).replace('{z}', z).replace('{x}', x).replace('{y}', y));
  if (!r.ok) { if (!ulang) return unduh(z, x, y, true); throw new Error('ubin ' + r.status); }
  return r.arrayBuffer();
}

let hitungSimpan = 0;
async function simpan(c, kunci, data) {
  await c.put(kunci, new Response(data, { headers: { 'x-waktu': String(Date.now()) } }));
  if (++hitungSimpan % 40) return;
  const semua = await c.keys();
  for (const k of semua.slice(0, Math.max(0, semua.length - BATAS))) await c.delete(k);
}

async function ambil(z, x, y) {
  const kunci = new URL(`nama-jalan-ubin/${z}/${x}/${y}`, location.href).href;
  let c = null, ada = null;
  try { c = await caches.open(SIMPAN); ada = await c.match(kunci); } catch (e) {}
  if (ada) {
    if (Date.now() - Number(ada.headers.get('x-waktu')) > BASI) unduh(z, x, y).then(d => simpan(c, kunci, d)).catch(() => {});
    return baca(new Uint8Array(await ada.arrayBuffer()));
  }
  const data = await unduh(z, x, y);
  if (c) simpan(c, kunci, data.slice(0)).catch(() => {});
  return baca(new Uint8Array(data));
}

const ubin = new Map();   // kunci → { data } sesudah terbaca, atau { janji }
function minta(z, x, y, selesai) {
  const k = `${z}/${x}/${y}`;
  let u = ubin.get(k);
  if (u) { ubin.delete(k); ubin.set(k, u); return u; }
  u = {};
  ubin.set(k, u);
  u.janji = ambil(z, x, y).then(d => { u.data = d; selesai(true); }).catch(() => { ubin.delete(k); selesai(false); });
  return u;
}

/* ---------- Geometri ---------- */
// Potong garis pada kotak ubin, supaya tepi ubin tidak tergambar dua kali dan bisa disambung.
function potong(g) {
  const hasil = [];
  let cur = null;
  for (let i = 1; i < g.length; i++) {
    const [x1, y1] = g[i - 1], dx = g[i][0] - x1, dy = g[i][1] - y1;
    let a = 0, b = 1;
    const sisi = [[-dx, x1], [dx, 1 - x1], [-dy, y1], [dy, 1 - y1]];
    let luar = false;
    for (const [pp, q] of sisi) {
      if (pp === 0) { if (q < 0) luar = true; continue; }
      const t = q / pp;
      if (pp < 0) a = Math.max(a, t); else b = Math.min(b, t);
    }
    if (luar || a > b) { cur = null; continue; }
    if (!cur || a > 0) { cur = [[x1 + a * dx, y1 + a * dy]]; hasil.push(cur); }
    cur.push([x1 + b * dx, y1 + b * dy]);
    if (b < 1) cur = null;
  }
  return hasil;
}

// Sambung potongan bernama sama yang ujungnya bertemu, supaya namanya muat ditulis sekali.
function sambung(daftar) {
  const k = q => Math.round(q[0] / 3) + ':' + Math.round(q[1] / 3);
  const ujung = new Map(), jadi = [];
  for (let g of daftar) {
    for (let lagi = true; lagi;) {
      lagi = false;
      for (const [titik, balik] of [[g[0], true], [g[g.length - 1], false]]) {
        const h = ujung.get(k(titik));
        if (!h || h === g) continue;
        ujung.delete(k(h[0])); ujung.delete(k(h[h.length - 1]));
        jadi.splice(jadi.indexOf(h), 1);
        const a = balik ? g.slice().reverse() : g;
        const b = k(h[0]) === k(titik) ? h : h.slice().reverse();
        g = a.concat(b.slice(1));
        lagi = true;
        break;
      }
    }
    ujung.set(k(g[0]), g); ujung.set(k(g[g.length - 1]), g);
    jadi.push(g);
  }
  return jadi;
}

/* ---------- Gambar ---------- */
const HURUF = 'px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const GARIS = {
  motorway: ['#ffc94d', 3.2, 0], trunk: ['#ffc94d', 3.2, 0], primary: ['#ffd966', 3, 0],
  secondary: ['#ffe999', 2.4, 11], tertiary: ['#fff2bf', 2, 12], minor: ['#ffffff', 1.4, 14],
  service: ['#ffffff', 0.8, 18], track: ['#ffffff', 1, 15], path: ['#ffffff', 0.8, 18],
};
const BESAR = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'];
const URUT_TEMPAT = { city: 0, town: 1, village: 2, suburb: 3, quarter: 4, neighbourhood: 5, hamlet: 6, island: 7, islet: 8, isolated_dwelling: 9 };
const WARNA_TEMPAT = '#ffffff', WARNA_AIR = '#a9dcff', WARNA_POI = '#d7ffd9';
const namanya = f => f.sifat['name:latin'] || f.sifat.name;

function ruang() {
  const sel = new Map();
  const kunci = (b, cb) => { for (let i = b[0] >> 6; i <= b[2] >> 6; i++) for (let j = b[1] >> 6; j <= b[3] >> 6; j++) if (cb(i + ':' + j)) return true; return false; };
  return {
    bentrok: b => kunci(b, k => (sel.get(k) || []).some(a => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1])),
    isi: b => { kunci(b, k => { (sel.get(k) || sel.set(k, []).get(k)).push(b); return false; }); },
  };
}

function tulis(g, teks, x, y, warna) {
  g.strokeText(teks, x, y);
  g.fillStyle = warna;
  g.fillText(teks, x, y);
}

/* Tulisan mendatar di sebuah titik; dilewati bila menabrak tulisan lain. */
function diTitik(g, r, teks, x, y, ukuran, tebal, warna, titik) {
  g.font = `${tebal} ${ukuran}${HURUF}`;
  g.lineWidth = 3;
  const w = g.measureText(teks).width, yy = titik ? y - ukuran * 0.8 : y;
  const b = [x - w / 2 - 3, yy - ukuran / 2 - 2, x + w / 2 + 3, yy + ukuran / 2 + 2 + (titik ? ukuran * 0.8 : 0)];
  if (r.bentrok(b)) return;
  r.isi(b);
  if (titik) { g.beginPath(); g.arc(x, y, 2.5, 0, 7); g.fillStyle = warna; g.fill(); }
  tulis(g, teks, x, yy, warna);
}

/* Tulisan mengikuti lekuk jalan atau sungai. */
function diJalur(g, r, teks, jalur, ukuran, warna, sudah, ukur) {
  const panjang = [0];
  for (let i = 1; i < jalur.length; i++) panjang.push(panjang[i - 1] + Math.hypot(jalur[i][0] - jalur[i - 1][0], jalur[i][1] - jalur[i - 1][1]));
  const L = panjang[panjang.length - 1];
  g.font = `600 ${ukuran}${HURUF}`;
  g.lineWidth = 3;
  const huruf = [...teks], lebar = huruf.map(c => g.measureText(c).width), W = lebar.reduce((a, b) => a + b, 0);
  if (L < W + 6) return;
  const pada = s => {
    let i = 1;
    while (i < jalur.length - 1 && panjang[i] < s) i++;
    const a = jalur[i - 1], b = jalur[i], t = (s - panjang[i - 1]) / (panjang[i] - panjang[i - 1] || 1);
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  };
  const tengah = (L - W) / 2, coba = [tengah];
  for (let d = 90; d <= tengah; d += 90) coba.push(tengah - d, tengah + d);
  let dipasang = 0;
  for (const s of coba) {
    if (dipasang >= 3) return;
    const A = pada(s), B = pada(s + W), balik = B[0] < A[0];
    const mx = (A[0] + B[0]) / 2, my = (A[1] + B[1]) / 2;
    if (mx < 0 || my < 0 || mx > ukur.x || my > ukur.y) continue;
    if (sudah.some(q => Math.hypot(q[0] - mx, q[1] - my) < 260)) continue;
    const letak = [], kotak = [];
    let jalan = 0, sudutLalu = null, patah = false;
    for (let i = 0; i < huruf.length && !patah; i++) {
      const di = s + (balik ? W - jalan - lebar[i] / 2 : jalan + lebar[i] / 2);
      const c = pada(di), d1 = pada(Math.max(0, di - 4)), d2 = pada(Math.min(L, di + 4));
      let sudut = Math.atan2(d2[1] - d1[1], d2[0] - d1[0]);
      if (balik) sudut += Math.PI;
      if (sudutLalu !== null && Math.abs(Math.atan2(Math.sin(sudut - sudutLalu), Math.cos(sudut - sudutLalu))) > 0.6) patah = true;
      sudutLalu = sudut;
      letak.push([c[0], c[1], sudut]);
      const h = ukuran * 0.55;
      kotak.push([c[0] - h, c[1] - h, c[0] + h, c[1] + h]);
      jalan += lebar[i];
    }
    if (patah || kotak.some(b => r.bentrok(b))) continue;
    kotak.forEach(r.isi);
    sudah.push([mx, my]);
    dipasang++;
    for (const gores of [true, false]) {
      letak.forEach(([x, y, sudut], i) => {
        g.save();
        g.translate(x, y);
        g.rotate(sudut);
        if (gores) g.strokeText(huruf[i], 0, 0); else { g.fillStyle = warna; g.fillText(huruf[i], 0, 0); }
        g.restore();
      });
    }
  }
}

const Lapisan = L.Renderer.extend({
  options: { padding: 0.2, pane: 'namaJalan', attribution: 'Nama jalan: © OpenStreetMap, OpenFreeMap' },

  onAdd(map) {
    if (!map.getPane(this.options.pane)) {
      const p = map.createPane(this.options.pane);
      p.style.zIndex = 390;
      p.style.pointerEvents = 'none';
    }
    this._tampak = 0;   // jumlah ubin yang berisi di layar
    L.Renderer.prototype.onAdd.call(this, map);
  },

  onRemove(map) {
    clearTimeout(this._tunda);
    if (this.options.cadangan) map.removeLayer(this.options.cadangan);
    L.Renderer.prototype.onRemove.call(this, map);
  },

  _initContainer() { this._container = document.createElement('canvas'); },
  _destroyContainer() { L.DomUtil.remove(this._container); L.DomEvent.off(this._container); delete this._container; },

  _update() {
    if (this._map._animatingZoom && this._bounds) return;
    L.Renderer.prototype._update.call(this);
    L.DomUtil.setPosition(this._container, this._bounds.min);
    this._gambar();
  },

  _tibaUbin(berhasil) {
    const map = this._map;
    if (!map) return;
    const { cadangan } = this.options;
    if (!berhasil) {   // server tak terjangkau dan daerah ini belum ada simpanannya
      if (cadangan && !this._tampak) cadangan.addTo(map);
      return;
    }
    clearTimeout(this._tunda);
    this._tunda = setTimeout(() => { if (this._map && !this._map._animatingZoom) this._gambar(); }, 120);
  },

  _gambar() {
    const map = this._map, b = this._bounds, ukur = b.getSize(), rasio = Math.min(3, window.devicePixelRatio || 1);
    const kanvas = this._container, zoom = map.getZoom(), z = Math.max(0, Math.min(DALAM, Math.floor(zoom)));
    const asal = map.getPixelOrigin().add(b.min), sisi = 256 * Math.pow(2, zoom - z), n = 1 << z;
    const siap = [];
    let tampil = 0;
    for (let tx = Math.floor(asal.x / sisi); tx * sisi < asal.x + ukur.x; tx++) {
      for (let ty = Math.max(0, Math.floor(asal.y / sisi)); ty < n && ty * sisi < asal.y + ukur.y; ty++) {
        const u = minta(z, ((tx % n) + n) % n, ty, ok => this._tibaUbin(ok));
        tampil++;
        if (u.data) siap.push({ d: u.data, x: tx * sisi - asal.x, y: ty * sisi - asal.y });
        else u.janji.then(() => this._map && u.data && this._tibaUbin(true));
      }
    }
    // Yang baru dipakai ada di ujung belakang; yang dibuang selalu yang paling lama tidak tampil.
    while (ubin.size > Math.max(48, tampil)) ubin.delete(ubin.keys().next().value);
    this._tampak = siap.length;
    if (siap.length && this.options.cadangan) map.removeLayer(this.options.cadangan);
    kanvas.width = ukur.x * rasio; kanvas.height = ukur.y * rasio;
    kanvas.style.width = ukur.x + 'px'; kanvas.style.height = ukur.y + 'px';
    const g = kanvas.getContext('2d');
    g.scale(rasio, rasio);
    const layar = (t, q) => [t.x + q[0] * sisi, t.y + q[1] * sisi];

    // Garis jalan
    g.lineCap = g.lineJoin = 'round';
    for (const kelas of Object.keys(GARIS).reverse()) {
      const [warna, tebal, mulai] = GARIS[kelas];
      if (zoom < mulai) continue;
      g.beginPath();
      for (const t of siap) {
        for (const f of t.d.transportation || []) {
          if (f.jenis !== 2 || f.sifat.class !== kelas) continue;
          for (const garis of f.garis) for (const bagian of potong(garis)) bagian.forEach((q, i) => { const [x, y] = layar(t, q); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
        }
      }
      g.setLineDash(kelas === 'path' || kelas === 'track' ? [4, 4] : []);
      g.lineWidth = tebal; g.strokeStyle = warna; g.globalAlpha = BESAR.includes(kelas) ? 0.65 : 0.5;
      g.stroke();
    }
    g.setLineDash([]); g.globalAlpha = 1;

    // Tulisan
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.strokeStyle = 'rgba(10,15,20,.85)';
    const r = ruang();
    const titik = (nama, saring, cb) => {
      const hasil = [];
      for (const t of siap) {
        for (const f of t.d[nama] || []) {
          if (f.jenis !== 1 || !namanya(f) || !saring(f)) continue;
          const q = f.garis[0] && f.garis[0][0];
          if (!q || q[0] < 0 || q[0] >= 1 || q[1] < 0 || q[1] >= 1) continue;
          const [x, y] = layar(t, q);
          if (x >= 0 && y >= 0 && x <= ukur.x && y <= ukur.y) hasil.push({ f, x, y });
        }
      }
      cb(hasil);
    };
    const jalur = (nama, saring, ukuran, warna) => {
      const kumpulan = new Map();
      for (const t of siap) {
        for (const f of t.d[nama] || []) {
          const teks = namanya(f);
          if (f.jenis !== 2 || !teks || !saring(f)) continue;
          let daftar = kumpulan.get(teks);
          if (!daftar) kumpulan.set(teks, daftar = []);
          for (const garis of f.garis) for (const bagian of potong(garis)) daftar.push(bagian.map(q => layar(t, q)));
        }
      }
      for (const [teks, daftar] of kumpulan) {
        const sudah = [];
        for (const j of sambung(daftar)) diJalur(g, r, teks, j, ukuran, warna, sudah, ukur);
      }
    };

    titik('place', f => f.sifat.class in URUT_TEMPAT, hasil => {
      hasil.sort((a, b2) => URUT_TEMPAT[a.f.sifat.class] - URUT_TEMPAT[b2.f.sifat.class]);
      for (const h of hasil) {
        const u = URUT_TEMPAT[h.f.sifat.class];
        diTitik(g, r, namanya(h.f), h.x, h.y, u < 2 ? 16 : u < 4 ? 14 : 12.5, 700, WARNA_TEMPAT, false);
      }
    });
    if (zoom >= 12) jalur('transportation_name', f => BESAR.includes(f.sifat.class), 13, '#ffe9a0');
    if (zoom >= 12) jalur('waterway', () => true, 12.5, WARNA_AIR);
    titik('water_name', () => true, hasil => hasil.forEach(h => diTitik(g, r, namanya(h.f), h.x, h.y, 12.5, 600, WARNA_AIR, false)));
    if (zoom >= 14) jalur('transportation_name', f => !BESAR.includes(f.sifat.class), 12, '#ffffff');
    if (zoom >= 17) {
      titik('poi', () => true, hasil => {
        hasil.sort((a, b2) => (a.f.sifat.rank || 99) - (b2.f.sifat.rank || 99));
        for (const h of hasil) diTitik(g, r, namanya(h.f), h.x, h.y, 11.5, 600, WARNA_POI, true);
      });
    }
  },
});

window.NamaJalan = { lapisan: opsi => new Lapisan(opsi), baca };
})();
