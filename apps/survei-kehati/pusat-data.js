/* Pusat Data: modul bersama Peta Survei dan Survei KEHATI (salinan identik di kedua repo).
   Empat alat yang berjalan penuh di perangkat, tanpa internet:
   1. Kualitas data   : memeriksa data kosong, koordinat salah, ganda, pencilan, lalu menunjukkan letaknya.
   2. Data sensitif   : tingkat Publik / Internal / Terbatas / Rahasia per catatan, plus ekspor aman
                        (koordinat dikaburkan atau disembunyikan sesuai tingkatnya).
   3. Dashboard       : angka ringkas dan grafik yang bisa dipilih sendiri, bisa dicetak.
   4. Tanya data      : pertanyaan bahasa biasa ("berapa burung dilindungi di Pantai Cemara"), dijawab dengan
                        aturan sederhana di perangkat (bukan AI online).
   Aplikasi memasang "adapter": PusatData.pasang({ app, judul, records(), map(), bukaPeta(), ... }).
   Setiap catatan hasil records(): { id, grup, lokasi, tipe, nama, ilmiah, jenis, kategori, lat, lon, acc,
   tanggal (YYYY-MM-DD), waktu, oleh, jumlah, iucn, p (dilindungi), habitat, kondisi, ancaman[], catatan, geom, n }. */
(function () {
  'use strict';
  const KOTAK = { latMin: -11.5, latMax: 6.5, lonMin: 94, lonMax: 141.5 };   // Indonesia (dengan sedikit ruang)
  const KELAS = [
    { k: 0, l: 'Publik', en: 'Public', c: '#2b7a4b', info: 'boleh dibagikan terbuka' },
    { k: 1, l: 'Internal', en: 'Internal', c: '#2a6f8c', info: 'untuk tim dan mitra proyek' },
    { k: 2, l: 'Terbatas', en: 'Confidential', c: '#b9770e', info: 'lokasi jenis rentan; bagikan dengan koordinat dikaburkan' },
    { k: 3, l: 'Rahasia', en: 'Restricted', c: '#b03636', info: 'jenis dilindungi / terancam punah; lokasi jangan dibagikan' },
  ];
  const BULAN = ['januari', 'februari', 'maret', 'april', 'mei', 'juni', 'juli', 'agustus', 'september', 'oktober', 'november', 'desember'];
  const STOP = new Set(['survei', 'lapisan', 'peta', 'data', 'lokasi', 'kawasan', 'yang', 'dengan', 'untuk', 'pada', 'dari', 'apa', 'saja', 'berapa', 'jumlah', 'tampilkan', 'daftar', 'semua', 'adalah', 'ada', 'tahun', 'bulan', 'hari', 'minggu', 'jenis', 'catatan']);

  let A = null;           // adapter
  let R = [];             // catatan ternormalisasi
  let OV = {};            // pengaturan tingkat manual: id -> 0..3
  let tab = 'kualitas';
  let QC = null;          // hasil pemeriksaan kualitas
  let root = null;
  const ST = { buka: {}, tanya: { q: '', hasil: null }, kelasFilter: -1, perlakuan: null, widget: null };

  /* ---------- alat kecil ---------- */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => { const n = parseFloat(String(v == null ? '' : v).replace(',', '.')); return isFinite(n) ? n : NaN; };
  const fmt = n => Number(n).toLocaleString('id-ID');
  const hariIni = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const iso = t => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const ada = v => v != null && v !== '' && !Number.isNaN(v);
  const punyaXY = r => ada(r.lat) && ada(r.lon) && isFinite(r.lat) && isFinite(r.lon);
  function hav(a, b, c, d) {
    const R6 = 6371000, p = Math.PI / 180, dLa = (c - a) * p, dLo = (d - b) * p;
    const x = Math.sin(dLa / 2) ** 2 + Math.cos(a * p) * Math.cos(c * p) * Math.sin(dLo / 2) ** 2;
    return 2 * R6 * Math.asin(Math.min(1, Math.sqrt(x)));
  }
  const median = a => { const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const kunci = () => 'pusat-data-' + (A ? A.app : 'app');
  function baca(k, d) { try { const v = localStorage.getItem(kunci() + '-' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
  function tulis(k, v) { try { localStorage.setItem(kunci() + '-' + k, JSON.stringify(v)); } catch (e) {} }

  /* ---------- tingkat sensitivitas ---------- */
  function kelasAuto(r) {
    const ic = (r.iucn || '').toUpperCase();
    if (r.p) return { k: 3, alasan: 'jenis dilindungi (P.106/2018)' };
    if (ic === 'CR' || ic === 'EN') return { k: 3, alasan: 'status IUCN ' + ic };
    if (ic === 'VU' || ic === 'NT') return { k: 2, alasan: 'status IUCN ' + ic };
    if ((r.ancaman || []).some(a => /buru/i.test(a))) return { k: 2, alasan: 'ada ancaman perburuan' };
    return { k: 1, alasan: 'data survei biasa' };
  }
  const kelasOf = r => (OV[r.id] != null ? OV[r.id] : kelasAuto(r).k);

  /* ---------- pemeriksaan kualitas ---------- */
  function periksa(recs) {
    const hasil = [];
    const tambah = (kode, tingkat, judul, info, ids) => { if (ids.length) hasil.push({ kode, tingkat, judul, info, ids }); };
    const luar = [], nolnol = [], tanpaXY = [], acc = [], kosong = {}, jumlah = [], tgl = [], oleh = [], geom = [];
    const kini = hariIni(), wajib = (A && A.wajib) || [];
    const kunciGanda = new Map(), perGrup = new Map();
    for (const r of recs) {
      const titik = r.tipe === 'titik' || r.tipe === 'pengamatan';
      if (punyaXY(r)) {
        if (r.lat === 0 && r.lon === 0) nolnol.push(r.id);
        else if (r.lat < KOTAK.latMin || r.lat > KOTAK.latMax || r.lon < KOTAK.lonMin || r.lon > KOTAK.lonMax) luar.push(r.id);
        else if (r.grup != null) { if (!perGrup.has(r.grup)) perGrup.set(r.grup, []); perGrup.get(r.grup).push(r); }
        if (ada(r.acc) && num(r.acc) > 50) acc.push(r.id);
      } else if (titik) tanpaXY.push(r.id);
      for (const [f, label] of wajib) {
        const v = r[f]; const kosongV = v == null || v === '' || (Array.isArray(v) && !v.length);
        if (kosongV && (!A.wajibKecuali || !A.wajibKecuali(r, f))) (kosong[f] = kosong[f] || { label, ids: [] }).ids.push(r.id);
      }
      if (ada(r.jumlah) && r.jumlah !== '') { const n = num(r.jumlah); if (!(n > 0) || n > 100000) jumlah.push(r.id); }
      if (!r.tanggal || !/^\d{4}-\d{2}-\d{2}$/.test(r.tanggal) || r.tanggal > kini || r.tanggal < '2000-01-01') tgl.push(r.id);
      if (!r.oleh) oleh.push(r.id);
      if (r.n != null && ((r.tipe === 'garis' && r.n < 2) || (r.tipe === 'area' && r.n < 3))) geom.push(r.id);
      const nm = (r.ilmiah || r.nama || r.jenis || '').toString().toLowerCase().trim();
      if (nm && punyaXY(r)) {
        const kd = [nm, r.tanggal, r.waktu || '', r.lat.toFixed(5), r.lon.toFixed(5)].join('|');
        if (!kunciGanda.has(kd)) kunciGanda.set(kd, []);
        kunciGanda.get(kd).push(r.id);
      }
    }
    tambah('luar', 'galat', 'Koordinat di luar Indonesia', 'Lintang/bujur di luar wilayah Indonesia. Sering karena lintang dan bujur tertukar atau tanda minus hilang.', luar);
    tambah('nolnol', 'galat', 'Koordinat 0, 0', 'GPS belum terkunci saat disimpan; titik berada di Samudra Atlantik.', nolnol);
    tambah('jumlah', 'galat', 'Jumlah tidak valid', 'Jumlah individu nol, negatif, bukan angka, atau tidak masuk akal.', jumlah);
    tambah('geom', 'galat', 'Bentuk terlalu pendek', 'Garis butuh minimal 2 titik dan area minimal 3 titik sudut.', geom);
    tambah('tanpaxy', 'peringatan', 'Belum punya koordinat', 'Catatan tidak bisa dipetakan atau dianalisis sebarannya.', tanpaXY);
    Object.keys(kosong).forEach(f => tambah('kosong-' + f, 'peringatan', `${kosong[f].label} belum diisi`, 'Isian wajib yang masih kosong.', kosong[f].ids));
    tambah('tanggal', 'peringatan', 'Tanggal kosong atau tidak masuk akal', 'Tanggal kosong, di masa depan, atau sebelum tahun 2000.', tgl);
    tambah('acc', 'peringatan', 'Akurasi GPS rendah (lebih dari 50 m)', 'Posisi bisa meleset jauh dari tempat sebenarnya. Pertimbangkan mengambil ulang titik.', acc);
    const ganda = []; kunciGanda.forEach(ids => { if (ids.length > 1) ids.slice(1).forEach(i => ganda.push(i)); });
    tambah('ganda', 'peringatan', 'Kemungkinan ganda', 'Nama, tanggal, jam, dan posisi sama persis dengan catatan lain.', ganda);
    const out = [];
    perGrup.forEach(list => {
      if (list.length < 5) return;
      const ml = median(list.map(r => r.lat)), mo = median(list.map(r => r.lon));
      list.forEach(r => { if (hav(ml, mo, r.lat, r.lon) > 50000) out.push(r.id); });
    });
    tambah('pencilan', 'peringatan', 'Jauh dari kelompoknya (lebih dari 50 km)', 'Posisinya jauh dari titik lain dalam survei/lapisan yang sama; mungkin salah ketik atau salah lokasi.', out);
    tambah('oleh', 'info', 'Tanpa nama pengamat', 'Sulit dilacak siapa yang mencatat.', oleh);
    const bermasalah = new Set(); hasil.forEach(h => { if (h.tingkat !== 'info') h.ids.forEach(i => bermasalah.add(i)); });
    const skor = recs.length ? Math.round(100 * (1 - bermasalah.size / recs.length)) : 100;
    return { hasil, skor, bermasalah, total: recs.length };
  }

  /* ---------- ekspor aman ---------- */
  const PERLAKUAN = [['penuh', 'Tampilkan penuh'], ['kabur0.01', 'Kaburkan ±1 km'], ['kabur0.1', 'Kaburkan ±11 km'], ['kabur1', 'Kaburkan ±110 km'], ['sembunyi', 'Sembunyikan koordinat'], ['buang', 'Jangan sertakan baris']];
  const PERLAKUAN_BAWAAN = ['penuh', 'penuh', 'kabur0.01', 'kabur0.1'];
  const snap = (v, step) => +(Math.floor(v / step) * step + step / 2).toFixed(5);
  function terapkan(r, p) {
    if (p === 'penuh') return { lat: r.lat, lon: r.lon, geom: r.geom || null, presisi: 'asli' };
    if (p === 'sembunyi') return { lat: null, lon: null, geom: null, presisi: 'disembunyikan' };
    const step = +p.slice(5);
    if (!punyaXY(r)) return { lat: null, lon: null, geom: null, presisi: 'tanpa koordinat' };
    const la = snap(r.lat, step), lo = snap(r.lon, step);
    return { lat: la, lon: lo, geom: { type: 'Point', coordinates: [lo, la] }, presisi: `kotak ${String(step).replace('.', ',')}°` };
  }
  function barisAman(perlakuan) {
    const out = [], hitung = { dibuang: 0, diubah: 0, penuh: 0 };
    for (const r of R) {
      const k = kelasOf(r), p = perlakuan[k] || 'penuh';
      if (p === 'buang') { hitung.dibuang++; continue; }
      const g = terapkan(r, p);
      if (p === 'penuh') hitung.penuh++; else hitung.diubah++;
      out.push({ r, k, g, catatan: p === 'penuh' ? r.catatan || '' : '' });
    }
    return { out, hitung };
  }
  function csvSel(v) { const s = v == null ? '' : String(v); return /[",\n\r;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function buatCSV(baris) {
    const kop = ['grup', 'tipe', 'nama', 'nama_ilmiah', 'kategori', 'tanggal', 'pengamat', 'jumlah', 'IUCN', 'dilindungi', 'habitat', 'tingkat', 'presisi_koordinat', 'lat', 'lon', 'catatan'];
    const rows = [kop].concat(baris.map(({ r, k, g, catatan }) => [r.grup, r.tipe, r.nama, r.ilmiah, r.kategori, r.tanggal, r.oleh, r.jumlah, r.iucn, r.p ? 'ya' : '', r.habitat, KELAS[k].l, g.presisi, g.lat == null ? '' : g.lat, g.lon == null ? '' : g.lon, catatan]));
    return '﻿' + rows.map(x => x.map(csvSel).join(',')).join('\r\n') + '\r\n';
  }
  function buatGeoJSON(baris) {
    return JSON.stringify({
      type: 'FeatureCollection', name: 'ekspor_aman',
      features: baris.map(({ r, k, g, catatan }) => ({ type: 'Feature', properties: { grup: r.grup, tipe: r.tipe, nama: r.nama || '', nama_ilmiah: r.ilmiah || '', kategori: r.kategori || '', tanggal: r.tanggal || '', pengamat: r.oleh || '', jumlah: r.jumlah == null ? null : r.jumlah, IUCN: r.iucn || '', dilindungi: !!r.p, habitat: r.habitat || '', tingkat: KELAS[k].l, presisi_koordinat: g.presisi, catatan }, geometry: g.geom })),
    });
  }
  function unduh(nama, isi, mime) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([isi], { type: mime })); a.download = nama;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2500);
  }

  /* ---------- tanya data (aturan sederhana) ---------- */
  const kataKunci = label => String(label).toLowerCase().replace(/\(.*?\)/g, ' ').split(/[\s/;,]+/).filter(w => w.length >= 4);
  function labelBagian(label) { return String(label).toLowerCase().replace(/\(.*?\)/g, ' ').split('/').map(s => s.trim()).filter(s => s.length >= 4); }
  const jerumput = r => [r.grup, r.lokasi, r.nama, r.ilmiah, r.jenis, r.habitat, r.catatan].join(' ').toLowerCase();
  function tanya(q) {
    const t = ' ' + q.toLowerCase().replace(/[?!.,;:()"]/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
    let rows = R.slice(); const syarat = [];
    const tg = hariIni(), kemarin = iso(Date.now() - 864e5), pekan = iso(Date.now() - 6 * 864e5);
    const tahun = (/\b(20\d\d)\b/.exec(t) || [])[1];
    const bln = BULAN.findIndex(b => t.includes(' ' + b + ' '));
    if (t.includes(' hari ini ')) { rows = rows.filter(r => r.tanggal === tg); syarat.push('hari ini'); }
    else if (t.includes(' kemarin ')) { rows = rows.filter(r => r.tanggal === kemarin); syarat.push('kemarin'); }
    else if (t.includes(' minggu ini ')) { rows = rows.filter(r => r.tanggal >= pekan && r.tanggal <= tg); syarat.push('7 hari terakhir'); }
    else if (t.includes(' bulan ini ')) { rows = rows.filter(r => (r.tanggal || '').slice(0, 7) === tg.slice(0, 7)); syarat.push('bulan ini'); }
    else if (t.includes(' tahun ini ')) { rows = rows.filter(r => (r.tanggal || '').slice(0, 4) === tg.slice(0, 4)); syarat.push('tahun ini'); }
    else if (bln >= 0) { const bb = String(bln + 1).padStart(2, '0'); rows = rows.filter(r => (r.tanggal || '').slice(5, 7) === bb && (!tahun || (r.tanggal || '').slice(0, 4) === tahun)); syarat.push(BULAN[bln] + (tahun ? ' ' + tahun : '')); }
    else if (tahun) { rows = rows.filter(r => (r.tanggal || '').slice(0, 4) === tahun); syarat.push('tahun ' + tahun); }
    if (/ dilindungi /.test(t)) { rows = rows.filter(r => r.p); syarat.push('dilindungi'); }
    if (/ (terancam|langka) /.test(t)) { rows = rows.filter(r => r.p || ['CR', 'EN', 'VU'].includes((r.iucn || '').toUpperCase())); syarat.push('terancam / dilindungi'); }
    if (/ (sensitif|rahasia) /.test(t)) { rows = rows.filter(r => kelasOf(r) >= 3); syarat.push('tingkat Rahasia'); }
    if (/ tanpa koordinat | belum (ada|punya) koordinat /.test(t)) { rows = rows.filter(r => !punyaXY(r)); syarat.push('tanpa koordinat'); }
    if (/ (bermasalah|galat|kesalahan) /.test(t)) { const q2 = QC || (QC = periksa(R)); rows = rows.filter(r => q2.bermasalah.has(r.id)); syarat.push('bermasalah'); }
    const kats = [...new Set(R.map(r => r.kategori).filter(Boolean))];
    const kHit = kats.filter(k => kataKunci(k).some(w => t.includes(' ' + w)));
    if (kHit.length) { rows = rows.filter(r => kHit.includes(r.kategori)); syarat.push(kHit.join(' / ')); }
    const habs = [...new Set(R.flatMap(r => String(r.habitat || '').split(';').map(s => s.trim()).filter(Boolean)))];
    const hHit = habs.filter(h => labelBagian(h).some(p => t.includes(' ' + p)));
    if (hHit.length) { rows = rows.filter(r => hHit.some(h => String(r.habitat || '').includes(h))); syarat.push('habitat ' + hHit.join(' / ')); }
    const nama = [...new Set(R.flatMap(r => [r.nama, r.ilmiah]).filter(n => n && n.length >= 4).map(n => n.toLowerCase()))].sort((a, b) => b.length - a.length);
    const nHit = nama.find(n => t.includes(' ' + n + ' ') || t.includes(' ' + n));
    if (nHit) { rows = rows.filter(r => (r.nama || '').toLowerCase() === nHit || (r.ilmiah || '').toLowerCase() === nHit); syarat.push('jenis ' + nHit); }
    /* Kata yang sudah dipakai sebagai kelompok/habitat/jenis tidak dihitung lagi sebagai nama survei atau lokasi. */
    let sisa = t; const buang = w => { sisa = sisa.split(' ' + w).join(' '); };
    kHit.forEach(k => kataKunci(k).forEach(buang)); hHit.forEach(h => labelBagian(h).forEach(buang)); if (nHit) buang(nHit);
    const grups = [...new Set(R.flatMap(r => [r.grup, r.lokasi]).filter(Boolean))];
    const gHit = grups.filter(g => {
      const lw = String(g).toLowerCase(); if (sisa.includes(' ' + lw + ' ')) return true;
      const w = [...new Set(lw.split(/[^a-z0-9]+/).filter(x => x.length >= 4 && !STOP.has(x)))]; if (!w.length) return false;
      const k = w.filter(x => sisa.includes(' ' + x)).length; return w.length === 1 ? k === 1 : k >= 2;
    });
    if (gHit.length) { rows = rows.filter(r => gHit.includes(r.grup) || gHit.includes(r.lokasi)); syarat.push('di ' + gHit.slice(0, 3).join(' / ')); }
    else {
      const m = / di ([a-z0-9 ]{3,40}?)(?= pada | tahun | bulan | yang | ada |$| )/.exec(sisa + '$');
      const w = m ? m[1].split(' ').filter(x => x.length >= 4 && !STOP.has(x)) : [];
      if (w.length) { rows = rows.filter(r => { const h = jerumput(r); return w.every(x => h.includes(x)); }); syarat.push('mengandung "' + w.join(' ') + '"'); }
    }
    const ket = syarat.length ? 'Syarat yang dipakai: ' + syarat.join('; ') + '.' : 'Tanpa syarat khusus (semua data).';
    const pakaiJenis = / jenis /.test(t), pakaiInd = / (individu|ekor) /.test(t), pakaiSurvei = / (survei|lapisan) /.test(t);
    const unik = () => { const m = new Map(); rows.forEach(r => { const n = r.ilmiah || r.nama; if (!n) return; const k = n.toLowerCase(); const x = m.get(k) || { n: r.nama || n, il: r.ilmiah || '', c: 0, ind: 0, ids: [] }; x.c++; const j = num(r.jumlah); if (j > 0) x.ind += j; x.ids.push(r.id); m.set(k, x); }); return [...m.values()]; };
    let teks = '', tabel = null;
    if (!rows.length) { teks = 'Tidak ada catatan yang cocok. ' + ket; }
    else if (/ (terbanyak|tersering|dominan|paling banyak) /.test(t)) {
      const u = unik().sort((a, b) => b.ind - a.ind || b.c - a.c).slice(0, 10);
      teks = `10 jenis terbanyak dari ${fmt(rows.length)} catatan. ` + ket;
      tabel = { head: ['Jenis', 'Nama ilmiah', 'Catatan', 'Individu'], rows: u.map(x => [x.n, x.il, fmt(x.c), x.ind ? fmt(x.ind) : '-']) };
    } else if (/ (berapa|jumlah|banyak) /.test(t)) {
      if (pakaiSurvei) teks = `${fmt(new Set(rows.map(r => r.grup)).size)} survei/lapisan memuat ${fmt(rows.length)} catatan. ` + ket;
      else if (pakaiInd) teks = `Jumlah individu tercatat: ${fmt(rows.reduce((a, r) => a + (num(r.jumlah) > 0 ? num(r.jumlah) : 0), 0))} (dari ${fmt(rows.length)} catatan). ` + ket;
      else if (pakaiJenis) teks = `${fmt(unik().length)} jenis berbeda dari ${fmt(rows.length)} catatan. ` + ket;
      else teks = `${fmt(rows.length)} catatan. ` + ket;
    } else if (/ (jenis apa|apa saja|daftar|sebutkan) /.test(t) && unik().length) {
      const u = unik().sort((a, b) => b.c - a.c).slice(0, 60);
      teks = `${fmt(unik().length)} jenis dari ${fmt(rows.length)} catatan. ` + ket;
      tabel = { head: ['Jenis', 'Nama ilmiah', 'Catatan', 'Individu'], rows: u.map(x => [x.n, x.il, fmt(x.c), x.ind ? fmt(x.ind) : '-']) };
    } else {
      teks = `${fmt(rows.length)} catatan cocok. ` + ket;
      tabel = { head: ['Catatan', 'Survei / lapisan', 'Tanggal', 'Jumlah'], rows: rows.slice(0, 40).map(r => [r.nama || r.ilmiah || r.jenis || r.habitat || r.tipe, r.grup, r.tanggal || '-', ada(r.jumlah) ? r.jumlah : '-']) };
    }
    return { teks, tabel, ids: rows.map(r => r.id) };
  }

  /* ---------- tampilan ---------- */
  const CSS = `
#pd-root{position:fixed;inset:0;z-index:6000;display:flex;flex-direction:column;background:var(--bg,#eef2f1);color:var(--fg,#13201a);font:14px/1.45 var(--font-ui,system-ui,sans-serif)}
#pd-root *{box-sizing:border-box}
.pd-top{display:flex;align-items:center;gap:8px;padding:10px 12px;background:var(--bar,#23443a);color:var(--bar-fg,#fff)}
.pd-top h1{flex:1;margin:0;font-size:16px;font-weight:700}
.pd-top button{background:transparent;color:inherit;border:1px solid rgba(255,255,255,.4);border-radius:8px;padding:6px 12px;font:inherit;cursor:pointer}
.pd-tabs{display:flex;gap:4px;padding:6px 8px;overflow-x:auto;background:var(--surface,#fff);border-bottom:1px solid var(--line,#cfd7cf)}
.pd-tabs button{flex:none;border:1px solid var(--line,#cfd7cf);background:var(--surface-2,#f4f6f1);color:inherit;border-radius:999px;padding:7px 14px;font:inherit;cursor:pointer}
.pd-tabs button[aria-selected=true]{background:var(--accent,#2b6a4f);color:var(--accent-fg,#fff);border-color:var(--accent,#2b6a4f)}
.pd-body{flex:1;overflow:auto;padding:12px;width:100%;max-width:1000px;margin:0 auto}
.pd-card{background:var(--surface,#fff);border:1px solid var(--line,#cfd7cf);border-radius:12px;padding:12px;margin:0 0 12px}
.pd-card h2{margin:0 0 6px;font-size:15px}.pd-card h3{margin:10px 0 4px;font-size:13px}
.pd-note{color:var(--muted,#58665d);font-size:12.5px;margin:4px 0}
.pd-kpi{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px}
.pd-kpi div{background:var(--surface-2,#f4f6f1);border-radius:10px;padding:8px 10px}.pd-kpi b{display:block;font-size:22px;font-variant-numeric:tabular-nums}.pd-kpi span{font-size:12px;color:var(--muted,#58665d)}
.pd-btn{border:1px solid var(--line,#cfd7cf);background:var(--surface,#fff);color:inherit;border-radius:8px;padding:7px 12px;font:inherit;cursor:pointer}
.pd-btn.p{background:var(--accent,#2b6a4f);color:var(--accent-fg,#fff);border-color:var(--accent,#2b6a4f)}.pd-btn.s{padding:3px 9px;font-size:12px}
.pd-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:6px 0}
.pd-chip{border:1px solid var(--line,#cfd7cf);background:var(--surface-2,#f4f6f1);color:inherit;border-radius:999px;padding:4px 11px;font:inherit;font-size:12.5px;cursor:pointer}
.pd-chip[aria-pressed=true]{background:var(--accent-soft,#dcebe2);border-color:var(--accent,#2b6a4f);font-weight:600}
.pd-tbl{width:100%;border-collapse:collapse;font-size:13px}.pd-tbl th,.pd-tbl td{padding:5px 6px;border-bottom:1px solid var(--line,#cfd7cf);text-align:left;vertical-align:top}
.pd-tag{display:inline-block;border-radius:999px;padding:1px 9px;font-size:11.5px;font-weight:700;color:#fff;white-space:nowrap}
.pd-sev{display:inline-block;border-radius:6px;padding:1px 8px;font-size:11.5px;font-weight:700}
.pd-sev.galat{background:#b03636;color:#fff}.pd-sev.peringatan{background:#e0a21a;color:#2a1c00}.pd-sev.info{background:var(--accent-soft,#dcebe2);color:var(--fg,#13201a)}
.pd-bar{display:grid;grid-template-columns:minmax(80px,32%) 1fr auto;gap:8px;align-items:center;margin:3px 0;font-size:13px}
.pd-bar i{display:block;height:14px;border-radius:7px;background:var(--accent,#2b6a4f)}.pd-bar em{font-style:normal;color:var(--muted,#58665d);font-variant-numeric:tabular-nums}
.pd-bar span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pd-in{width:100%;border:1px solid var(--line,#cfd7cf);background:var(--surface,#fff);color:inherit;border-radius:8px;padding:9px 10px;font:inherit}
.pd-sel{border:1px solid var(--line,#cfd7cf);background:var(--surface,#fff);color:inherit;border-radius:6px;padding:4px;font:inherit;font-size:12.5px}
.pd-toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:#222;color:#fff;border-radius:8px;padding:8px 14px;z-index:6100;font-size:13px}
@media print{body>*:not(#pd-root){display:none!important}#pd-root{position:static;display:block;background:#fff}.pd-top button,.pd-tabs,.pd-noprint{display:none!important}.pd-body{overflow:visible;max-width:none}.pd-card{break-inside:avoid}}`;

  function toast(m) { const d = document.createElement('div'); d.className = 'pd-toast'; d.textContent = m; document.body.appendChild(d); setTimeout(() => d.remove(), 2600); }
  const tagKelas = k => `<span class="pd-tag" style="background:${KELAS[k].c}" title="${esc(KELAS[k].en)}">${KELAS[k].l}</span>`;
  const lihatBtn = id => `<button type="button" class="pd-btn s" data-pd="lihat" data-id="${esc(id)}">Lihat di peta</button>`;
  const byId = id => R.find(r => r.id === id);
  const namaR = r => r.nama || r.ilmiah || r.jenis || (r.kode ? r.kode + (r.habitat ? ' · ' + r.habitat : '') : r.habitat || (r.tipe === 'pengamatan' ? '' : r.tipe)) || '(belum bernama)';

  function bars(items, maks) {
    if (!items.length) return '<p class="pd-note">Belum ada data.</p>';
    const m = maks || Math.max(...items.map(i => i[1]), 1);
    return items.map(([l, v]) => `<div class="pd-bar"><span title="${esc(l)}">${esc(l)}</span><div><i style="width:${Math.max(2, Math.round(100 * v / m))}%"></i></div><em>${fmt(v)}</em></div>`).join('');
  }
  function hitungPer(fn, top) {
    const m = new Map(); R.forEach(r => { const ks = [].concat(fn(r)).filter(x => x != null && x !== ''); ks.forEach(k => m.set(k, (m.get(k) || 0) + 1)); });
    const l = [...m.entries()].sort((a, b) => b[1] - a[1]); return top ? l.slice(0, top) : l;
  }

  /* --- Kualitas --- */
  function tabKualitas() {
    QC = periksa(R);
    const warna = QC.skor >= 90 ? '#2b7a4b' : QC.skor >= 70 ? '#b9770e' : '#b03636';
    let h = `<div class="pd-card"><h2>Kualitas data</h2>
      <div class="pd-kpi"><div><b style="color:${warna}">${QC.skor}%</b><span>catatan tanpa masalah</span></div><div><b>${fmt(QC.total)}</b><span>catatan diperiksa</span></div><div><b>${fmt(QC.bermasalah.size)}</b><span>catatan perlu dicek</span></div><div><b>${fmt(QC.hasil.length)}</b><span>jenis masalah</span></div></div>
      <p class="pd-note">Pemeriksaan berjalan di perangkat ini, tanpa internet. Klik "Lihat di peta" untuk memperbaiki catatannya langsung.</p></div>`;
    if (!QC.total) h += '<div class="pd-card">Belum ada data untuk diperiksa.</div>';
    else if (!QC.hasil.length) h += '<div class="pd-card">✅ Tidak ada masalah yang ditemukan.</div>';
    QC.hasil.forEach((x, i) => {
      const buka = ST.buka['q' + i] !== undefined ? ST.buka['q' + i] : (i === 0 && x.tingkat !== 'info');
      h += `<div class="pd-card"><div class="pd-row"><span class="pd-sev ${x.tingkat}">${x.tingkat}</span><b>${esc(x.judul)}</b><span class="pd-note">${fmt(x.ids.length)} catatan</span><button type="button" class="pd-btn s" data-pd="buka" data-k="q${i}">${buka ? 'Tutup' : 'Rincian'}</button></div><p class="pd-note">${esc(x.info)}</p>`;
      if (buka) h += `<table class="pd-tbl">${x.ids.slice(0, 50).map(id => { const r = byId(id); return r ? `<tr><td>${esc(namaR(r))}</td><td>${esc(r.grup || '')}</td><td>${esc(r.tanggal || '')}</td><td style="text-align:right">${punyaXY(r) ? lihatBtn(id) : ''}</td></tr>` : ''; }).join('')}</table>${x.ids.length > 50 ? `<p class="pd-note">Menampilkan 50 pertama dari ${fmt(x.ids.length)}.</p>` : ''}`;
      h += '</div>';
    });
    return h;
  }

  /* --- Sensitif --- */
  function tabSensitif() {
    const hit = [0, 0, 0, 0]; R.forEach(r => hit[kelasOf(r)]++);
    const f = ST.kelasFilter;
    if (!ST.perlakuan) ST.perlakuan = baca('perlakuan', PERLAKUAN_BAWAAN.slice());
    const per = ST.perlakuan;
    const { out, hitung } = barisAman(per);
    let h = `<div class="pd-card"><h2>Klasifikasi data sensitif</h2>
      <p class="pd-note">Setiap catatan punya tingkat: <b>Publik</b>, <b>Internal</b>, <b>Terbatas</b> (Confidential), atau <b>Rahasia</b> (Restricted). Tingkat awal otomatis dari status perlindungan dan IUCN, atau ancaman perburuan; Anda bisa mengubahnya per catatan. Koordinat jenis dilindungi sebaiknya tidak dibagikan utuh.</p>
      <div class="pd-kpi">${KELAS.map(k => `<div><b style="color:${k.c}">${fmt(hit[k.k])}</b><span>${k.l} (${k.en})</span></div>`).join('')}</div></div>
      <div class="pd-card"><h2>Ekspor aman</h2>
        <p class="pd-note">Pilih perlakuan koordinat untuk setiap tingkat, lalu unduh. Catatan teks catatan lapangan juga dikosongkan untuk baris yang koordinatnya diubah.</p>
        ${KELAS.map(k => `<div style="padding:6px 0;border-bottom:1px solid var(--line,#cfd7cf)"><div class="pd-row" style="justify-content:space-between;margin:0">${tagKelas(k.k)}<select class="pd-sel" style="flex:1;min-width:170px;max-width:260px" data-pd="perl" data-k="${k.k}">${PERLAKUAN.map(([v, l]) => `<option value="${v}" ${per[k.k] === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div><div class="pd-note">${esc(k.info)}</div></div>`).join('')}
        <p class="pd-note">Hasil: ${fmt(out.length)} baris disertakan (${fmt(hitung.penuh)} utuh, ${fmt(hitung.diubah)} koordinat diubah), ${fmt(hitung.dibuang)} baris dibuang.</p>
        <div class="pd-row"><button type="button" class="pd-btn p" data-pd="csv">Unduh CSV aman</button><button type="button" class="pd-btn p" data-pd="geojson">Unduh GeoJSON aman</button></div>
        <p class="pd-note">⚠️ Paket ZIP, KML, GPX, dan Shapefile bawaan aplikasi tetap berisi koordinat asli. Untuk dibagikan keluar tim, pakai ekspor aman ini.</p></div>
      <div class="pd-card"><h2>Daftar catatan</h2><div class="pd-row"><button type="button" class="pd-chip" data-pd="filter" data-k="-1" aria-pressed="${f === -1}">Semua</button>${KELAS.map(k => `<button type="button" class="pd-chip" data-pd="filter" data-k="${k.k}" aria-pressed="${f === k.k}">${k.l} (${fmt(hit[k.k])})</button>`).join('')}</div>`;
    const rows = R.filter(r => f === -1 || kelasOf(r) === f).slice(0, 80);
    h += rows.length ? `<table class="pd-tbl"><tr><th>Catatan</th><th>Alasan awal</th><th>Tingkat</th></tr>${rows.map(r => `<tr><td>${esc(namaR(r))}<br><span class="pd-note">${esc(r.grup || '')} · ${esc(r.tanggal || '')}</span></td><td class="pd-note">${esc(kelasAuto(r).alasan)}</td><td><select class="pd-sel" data-pd="kelas" data-id="${esc(r.id)}">${KELAS.map(k => `<option value="${k.k}" ${kelasOf(r) === k.k ? 'selected' : ''}>${k.l}</option>`).join('')}</select>${OV[r.id] != null ? ' <span class="pd-note">manual</span>' : ''}</td></tr>`).join('')}</table>${R.filter(r => f === -1 || kelasOf(r) === f).length > 80 ? '<p class="pd-note">Menampilkan 80 pertama; pilih tingkat tertentu untuk mempersempit.</p>' : ''}` : '<p class="pd-note">Tidak ada catatan pada tingkat ini.</p>';
    return h + '</div>';
  }

  /* --- Dashboard --- */
  function sebaranSVG() {
    const p = R.filter(r => punyaXY(r) && r.lat !== 0 && r.lon !== 0 && r.lat >= KOTAK.latMin && r.lat <= KOTAK.latMax && r.lon >= KOTAK.lonMin && r.lon <= KOTAK.lonMax);
    if (!p.length) return '<p class="pd-note">Belum ada titik berkoordinat.</p>';
    let la0 = Math.min(...p.map(r => r.lat)), la1 = Math.max(...p.map(r => r.lat)), lo0 = Math.min(...p.map(r => r.lon)), lo1 = Math.max(...p.map(r => r.lon));
    const pad = Math.max(0.0005, (la1 - la0) * 0.08, (lo1 - lo0) * 0.08); la0 -= pad; la1 += pad; lo0 -= pad; lo1 += pad;
    const kos = Math.cos((la0 + la1) / 2 * Math.PI / 180), w = (lo1 - lo0) * kos, hh = la1 - la0, W = 560, H = Math.max(120, Math.min(420, Math.round(W * hh / w)));
    const dots = p.map(r => `<circle cx="${(((r.lon - lo0) / (lo1 - lo0)) * W).toFixed(1)}" cy="${((1 - (r.lat - la0) / (la1 - la0)) * H).toFixed(1)}" r="3.4" fill="${KELAS[kelasOf(r)].c}" fill-opacity=".8" stroke="#fff" stroke-width=".6"/>`).join('');
    return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;max-height:420px;background:var(--surface-2,#f4f6f1);border-radius:8px" role="img" aria-label="Sebaran titik"><rect width="${W}" height="${H}" fill="none" stroke="currentColor" stroke-opacity=".25"/>${dots}</svg>
      <p class="pd-note">Lintang ${la0.toFixed(4)} s/d ${la1.toFixed(4)}; bujur ${lo0.toFixed(4)} s/d ${lo1.toFixed(4)}. Warna = tingkat: ${KELAS.map(k => `<span style="color:${k.c}">●</span> ${k.l}`).join(' ')}. ${fmt(p.length)} titik.</p>`;
  }
  function waktuSVG() {
    const m = new Map(); R.forEach(r => { if (/^\d{4}-\d{2}-\d{2}$/.test(r.tanggal || '')) m.set(r.tanggal, (m.get(r.tanggal) || 0) + 1); });
    const l = [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(-40);
    if (!l.length) return '<p class="pd-note">Belum ada tanggal.</p>';
    const mx = Math.max(...l.map(x => x[1])), W = 560, H = 140, bw = W / l.length;
    return `<svg viewBox="0 0 ${W} ${H + 18}" style="width:100%" role="img" aria-label="Catatan per tanggal">${l.map(([d, v], i) => `<rect x="${(i * bw + 1).toFixed(1)}" y="${(H - H * v / mx).toFixed(1)}" width="${Math.max(2, bw - 2).toFixed(1)}" height="${(H * v / mx).toFixed(1)}" rx="2" fill="var(--accent,#2b6a4f)"><title>${d}: ${v}</title></rect>`).join('')}<text x="0" y="${H + 14}" font-size="11" fill="currentColor">${l[0][0]}</text><text x="${W}" y="${H + 14}" font-size="11" text-anchor="end" fill="currentColor">${l[l.length - 1][0]}</text></svg>`;
  }
  function widgetList() {
    const w = [['kpi', 'Angka ringkas'], ['kategori', A.kategoriLabel || 'Kelompok']];
    if (R.some(r => r.ilmiah || r.nama)) w.push(['jenis', 'Jenis terbanyak']);
    if (R.some(r => r.kondisi)) w.push(['kondisi', 'Kondisi']);
    if (R.some(r => (r.ancaman || []).length)) w.push(['ancaman', 'Ancaman']);
    w.push(['grup', 'Per ' + (A.grupLabel || 'survei')], ['waktu', 'Catatan per tanggal'], ['sebaran', 'Sebaran titik']);
    return w;
  }
  function tabDashboard() {
    const wl = widgetList();
    if (!ST.widget) ST.widget = baca('widget', null) || wl.map(x => x[0]);
    const on = new Set(ST.widget);
    const q = QC || (QC = periksa(R));
    const jenisUnik = new Set(R.map(r => (r.ilmiah || r.nama || '').toLowerCase()).filter(Boolean)).size;
    const ind = R.reduce((a, r) => a + (num(r.jumlah) > 0 ? num(r.jumlah) : 0), 0);
    const dlp = R.filter(r => r.p || ['CR', 'EN', 'VU'].includes((r.iucn || '').toUpperCase())).length;
    const kartu = (id, judul, isi) => on.has(id) ? `<div class="pd-card"><h2>${esc(judul)}</h2>${isi}</div>` : '';
    let h = `<div class="pd-card pd-noprint"><div class="pd-row"><b>Tampilkan:</b>${wl.map(([id, l]) => `<button type="button" class="pd-chip" data-pd="widget" data-k="${id}" aria-pressed="${on.has(id)}">${esc(l)}</button>`).join('')}<button type="button" class="pd-btn p" data-pd="cetak">Cetak / PDF</button></div></div>`;
    h += `<div class="pd-card" style="border:0;background:none;padding:0"><h2 style="margin:0">${esc(A.judul || 'Dashboard')}</h2><p class="pd-note">Dibuat ${new Date().toLocaleString('id-ID')}</p></div>`;
    h += kartu('kpi', 'Angka ringkas', `<div class="pd-kpi"><div><b>${fmt(R.length)}</b><span>catatan</span></div>${jenisUnik ? `<div><b>${fmt(jenisUnik)}</b><span>jenis berbeda</span></div>` : ''}${ind ? `<div><b>${fmt(ind)}</b><span>individu</span></div>` : ''}<div><b>${fmt(new Set(R.map(r => r.grup)).size)}</b><span>${esc(A.grupLabel || 'survei')}</span></div>${dlp ? `<div><b>${fmt(dlp)}</b><span>dilindungi / terancam</span></div>` : ''}<div><b>${q.skor}%</b><span>kualitas data</span></div></div>`);
    h += kartu('kategori', A.kategoriLabel || 'Kelompok', bars(hitungPer(r => r.kategori, 12)));
    h += kartu('jenis', 'Jenis terbanyak', bars(hitungPer(r => r.nama || r.ilmiah, 10)));
    h += kartu('kondisi', 'Kondisi', bars(hitungPer(r => r.kondisi)));
    h += kartu('ancaman', 'Ancaman', bars(hitungPer(r => r.ancaman || [], 10)));
    h += kartu('grup', 'Catatan per ' + (A.grupLabel || 'survei'), bars(hitungPer(r => r.grup, 12)));
    h += kartu('waktu', 'Catatan per tanggal', waktuSVG());
    h += kartu('sebaran', 'Sebaran titik', sebaranSVG());
    return h;
  }

  /* --- Tanya --- */
  function tabTanya() {
    const hs = ST.tanya.hasil, contoh = (A.contoh && A.contoh.length ? A.contoh : ['berapa jumlah catatan', 'jenis apa saja', 'catatan bermasalah']);
    let h = `<div class="pd-card"><h2>Tanya data</h2>
      <p class="pd-note">Tulis pertanyaan seperti bicara biasa. Dijawab dari data di perangkat ini dengan aturan sederhana (tanpa internet, bukan AI online): bisa memakai kelompok, jenis, habitat, nama survei, lokasi, dan waktu (hari ini, bulan Mei, tahun 2026).</p>
      <div class="pd-row"><input class="pd-in" id="pd-q" type="search" placeholder="mis. ${esc(contoh[0])}" value="${esc(ST.tanya.q)}" style="flex:1;min-width:200px"><button type="button" class="pd-btn p" data-pd="tanya">Tanya</button></div>
      <div class="pd-row">${contoh.map(c => `<button type="button" class="pd-chip" data-pd="contoh" data-q="${esc(c)}">${esc(c)}</button>`).join('')}</div></div>`;
    if (hs) {
      h += `<div class="pd-card"><p style="margin:0 0 8px"><b>${esc(hs.teks)}</b></p>`;
      if (hs.tabel) h += `<div style="overflow:auto"><table class="pd-tbl"><tr>${hs.tabel.head.map(x => `<th>${esc(x)}</th>`).join('')}</tr>${hs.tabel.rows.map(rw => `<tr>${rw.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table></div>`;
      if (hs.ids.length && R.some(r => hs.ids.includes(r.id) && punyaXY(r))) h += `<div class="pd-row"><button type="button" class="pd-btn p" data-pd="sorot">Tampilkan ${fmt(hs.ids.length)} catatan di peta</button></div>`;
      h += '</div>';
    }
    return h;
  }

  /* --- kerangka --- */
  const TABS = [['kualitas', 'Kualitas data'], ['sensitif', 'Data sensitif'], ['dashboard', 'Dashboard'], ['tanya', 'Tanya data']];
  function gambar() {
    if (!root) return;
    const fok = document.activeElement && document.activeElement.id === 'pd-q';
    let isi = '';
    try { isi = tab === 'kualitas' ? tabKualitas() : tab === 'sensitif' ? tabSensitif() : tab === 'dashboard' ? tabDashboard() : tabTanya(); } catch (e) { isi = `<div class="pd-card">Gagal menampilkan: ${esc(e.message)}</div>`; }
    const sc = root.querySelector('.pd-body') ? root.querySelector('.pd-body').scrollTop : 0;
    root.innerHTML = `<div class="pd-top"><h1>${esc((A && A.judul) || 'Pusat Data')}</h1><button type="button" data-pd="tutup">Tutup</button></div>
      <div class="pd-tabs" role="tablist">${TABS.map(([k, l]) => `<button type="button" role="tab" data-pd="tab" data-k="${k}" aria-selected="${tab === k}">${l}</button>`).join('')}</div>
      <div class="pd-body">${isi}</div>`;
    const b = root.querySelector('.pd-body'); if (b) b.scrollTop = sc;
    if (fok) { const q = root.querySelector('#pd-q'); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); } }
  }
  function lihat(ids) {
    const rs = (Array.isArray(ids) ? ids : [ids]).map(byId).filter(r => r && punyaXY(r));
    if (!rs.length) { toast('Catatan ini belum punya koordinat.'); return; }
    tutup();
    try { A.bukaPeta && A.bukaPeta(); } catch (e) {}
    setTimeout(() => {
      const m = A.map && A.map(); if (!m || !window.L) return;
      const b = window.L.latLngBounds(rs.map(r => [r.lat, r.lon]));
      if (rs.length === 1 || b.getSouthWest().equals(b.getNorthEast())) m.setView([rs[0].lat, rs[0].lon], Math.max(m.getZoom(), 18));
      else m.fitBounds(b.pad(0.2), { maxZoom: 18 });
      const g = window.L.layerGroup(rs.slice(0, 300).map(r => window.L.circleMarker([r.lat, r.lon], { radius: 14, color: '#ff3b30', weight: 3, fill: false, interactive: false }))).addTo(m);
      setTimeout(() => g.remove(), 12000);
    }, 160);
  }
  function klik(ev) {
    const el = ev.target.closest('[data-pd]'); if (!el) return;
    const a = el.dataset.pd, k = el.dataset.k;
    if (a === 'tutup') tutup();
    else if (a === 'tab') { tab = k; gambar(); }
    else if (a === 'buka') { const i = +k.slice(1), asal = QC && QC.hasil[i] ? (i === 0 && QC.hasil[i].tingkat !== 'info') : false; ST.buka[k] = !(ST.buka[k] !== undefined ? ST.buka[k] : asal); gambar(); }
    else if (a === 'lihat') lihat(el.dataset.id);
    else if (a === 'filter') { ST.kelasFilter = +k; gambar(); }
    else if (a === 'widget') { const s = new Set(ST.widget); if (s.has(k)) s.delete(k); else s.add(k); ST.widget = [...s]; tulis('widget', ST.widget); gambar(); }
    else if (a === 'cetak') window.print();
    else if (a === 'csv') { const { out } = barisAman(ST.perlakuan); unduh(`ekspor-aman-${hariIni()}.csv`, buatCSV(out), 'text/csv;charset=utf-8'); toast(`${out.length} baris diunduh.`); }
    else if (a === 'geojson') { const { out } = barisAman(ST.perlakuan); unduh(`ekspor-aman-${hariIni()}.geojson`, buatGeoJSON(out), 'application/geo+json'); toast(`${out.length} objek diunduh.`); }
    else if (a === 'tanya') jalankanTanya();
    else if (a === 'contoh') { ST.tanya.q = el.dataset.q; jalankanTanya(); }
    else if (a === 'sorot') lihat(ST.tanya.hasil.ids);
  }
  function jalankanTanya() {
    const inp = root.querySelector('#pd-q'); if (inp) ST.tanya.q = inp.value;
    if (!ST.tanya.q.trim()) return;
    try { ST.tanya.hasil = tanya(ST.tanya.q); } catch (e) { ST.tanya.hasil = { teks: 'Pertanyaan belum bisa dipahami: ' + e.message, tabel: null, ids: [] }; }
    gambar();
  }
  function ubah(ev) {
    const el = ev.target.closest('[data-pd]'); if (!el) return;
    if (el.dataset.pd === 'perl') { ST.perlakuan[+el.dataset.k] = el.value; tulis('perlakuan', ST.perlakuan); gambar(); }
    else if (el.dataset.pd === 'kelas') {
      const r = byId(el.dataset.id), v = +el.value;
      if (r) { if (v === kelasAuto(r).k) delete OV[r.id]; else OV[r.id] = v; tulis('kelas', OV); }
      gambar();
    }
  }
  function tombol(ev) { if (ev.key === 'Escape' && root) tutup(); else if (ev.key === 'Enter' && ev.target && ev.target.id === 'pd-q') jalankanTanya(); }

  function buka(awal) {
    if (!A) return;
    try { R = (A.records() || []).filter(Boolean); } catch (e) { R = []; }
    OV = baca('kelas', {}); ST.perlakuan = null; ST.widget = null; ST.buka = {}; QC = null;
    if (awal) tab = awal;
    if (!document.getElementById('pd-css')) { const s = document.createElement('style'); s.id = 'pd-css'; s.textContent = CSS; document.head.appendChild(s); }
    if (!root) {
      root = document.createElement('div'); root.id = 'pd-root'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true');
      root.addEventListener('click', klik); root.addEventListener('change', ubah); document.addEventListener('keydown', tombol);
      document.body.appendChild(root);
    }
    gambar();
  }
  function tutup() { if (!root) return; document.removeEventListener('keydown', tombol); root.remove(); root = null; }

  window.PusatData = {
    pasang(adapter) { A = adapter; },
    buka, tutup,
    _uji: { periksa, kelasAuto, terapkan, snap, buatCSV, tanya: q => { return tanya(q); }, pakai(adapter, recs) { A = adapter; R = recs; OV = {}; QC = null; return true; }, KOTAK },
  };
})();
