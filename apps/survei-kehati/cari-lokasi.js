/* Pencarian lokasi di peta: nama tempat (OpenStreetMap), koordinat (desimal, DMS, UTM), dan catatan, survei,
   serta titik milik sendiri. Koordinat dan data sendiri bisa dicari tanpa sinyal.
   Memakai MAP, S, addTitik, surveyName, fmtCoord, fmtLen, distBear, esc, dan toast dari index.html. */
(() => {
const wrap = document.getElementById('mapWrap');
if (!wrap) return;

const style = document.createElement('style');
style.textContent = `
.mapcari { position: absolute; z-index: 1100; left: 60px; right: 60px; top: 10px; max-width: 420px; }
.mapcari input { width: 100%; height: 42px; box-sizing: border-box; margin: 0; padding: 0 12px; font: inherit; font-size: 16px; background: var(--surface); color: var(--fg); border: 1px solid var(--line); border-radius: 10px; box-shadow: var(--shadow); }
.mapcari .hasil { margin-top: 6px; max-height: min(48vh, 360px); overflow: auto; background: var(--surface); color: var(--fg); border: 1px solid var(--line); border-radius: 10px; box-shadow: var(--shadow); }
.mapcari .hasil:empty { display: none; }
.mapcari .hasil button { display: block; width: 100%; text-align: left; padding: 9px 12px; background: none; border: 0; border-bottom: 1px solid var(--line); color: inherit; font: inherit; font-size: 14px; line-height: 1.3; cursor: pointer; }
.mapcari small { display: block; color: var(--muted); font-size: 12px; overflow-wrap: anywhere; }
.mapcari .grp { padding: 7px 12px 2px; font-size: 11px; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); }
.mapcari .ket { padding: 9px 12px; font-size: 13px; color: var(--muted); }
.cari-pop .row { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; }`;
document.head.appendChild(style);

const box = document.createElement('div'); box.className = 'mapcari';
box.innerHTML = '<input type="search" placeholder="Cari lokasi atau koordinat" aria-label="Cari lokasi atau koordinat" autocomplete="off" enterkeyhint="search"><div class="hasil"></div>';
wrap.appendChild(box);
const input = box.querySelector('input'), list = box.querySelector('.hasil');

/* UTM → WGS 84 (kebalikan seri Krüger), untuk koordinat UTM dari GPS genggam atau peta. */
const D2R = Math.PI / 180;
function fromUTM(zone, south, E, N) {
  const a = 6378137, f = 1 / 298.257223563, k0 = 0.9996, n = f / (2 - f);
  const A = a / (1 + n) * (1 + n * n / 4 + n ** 4 / 64);
  const be = [0, n / 2 - 2 * n * n / 3 + 37 * n ** 3 / 96, n * n / 48 + n ** 3 / 15, 17 * n ** 3 / 480];
  const de = [0, 2 * n - 2 * n * n / 3 - 2 * n ** 3, 7 * n * n / 3 - 8 * n ** 3 / 5, 56 * n ** 3 / 15];
  const xi = (N - (south ? 10000000 : 0)) / (k0 * A), eta = (E - 500000) / (k0 * A);
  let xp = xi, ep = eta;
  for (let j = 1; j <= 3; j++) { xp -= be[j] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta); ep -= be[j] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta); }
  const chi = Math.asin(Math.sin(xp) / Math.cosh(ep));
  let phi = chi; for (let j = 1; j <= 3; j++) phi += de[j] * Math.sin(2 * j * chi);
  const lam0 = ((zone - 1) * 6 - 180 + 3) * D2R;
  return [phi / D2R, (lam0 + Math.atan2(Math.sinh(ep), Math.cos(xp))) / D2R];
}
/* Mengenali koordinat yang diketik: "-1.17, 104.37", "1°10'12" LS 104°22' BT", "S1 10.2 E104 22.5", "48M 412345 9870654". */
function parseCoord(q) {
  q = q.trim(); if (!q) return null;
  const um = q.match(/^(\d{1,2})\s*([C-HJ-NP-X])?\s+(\d{5,7}(?:[.,]\d+)?)\s*(?:m\s*)?(?:[TE]\b)?[\s,;]+(\d{6,8}(?:[.,]\d+)?)\s*(?:m\s*)?(?:[UN]\b)?$/i);
  if (um) {
    const zone = +um[1], E = +um[3].replace(',', '.'), N = +um[4].replace(',', '.');
    if (zone < 1 || zone > 60) return null;
    const south = um[2] ? um[2].toUpperCase() < 'N' : N > 5000000;
    const [lat, lon] = fromUTM(zone, south, E, N);
    return isFinite(lat) && Math.abs(lat) <= 84 ? { lat, lon } : null;
  }
  const t = q.toUpperCase().replace(/\bL([US])\b/g, '$1').replace(/\bBT\b/g, 'T').replace(/\bBB\b/g, 'B');
  if (!/^[\d\s.,;:°'′"″\-+NSEWUTB]+$/.test(t) || !/\d/.test(t)) return null;
  const toks = t.match(/-?\d+(?:[.,]\d+)?|[NSEWUTB]/g) || [];
  const isL = x => /^[A-Z]$/.test(x), H = { N: 'N', U: 'N', S: 'S', E: 'E', T: 'E', W: 'W', B: 'W' };
  const groups = []; let cur = { nums: [], h: null };
  const prefix = toks.length && isL(toks[0]);
  for (const k of toks) {
    if (isL(k)) {
      if (prefix) { if (cur.nums.length || cur.h) groups.push(cur); cur = { nums: [], h: H[k] }; }
      else { cur.h = H[k]; groups.push(cur); cur = { nums: [], h: null }; }
    } else cur.nums.push(+k.replace(',', '.'));
  }
  if (cur.nums.length || cur.h) groups.push(cur);
  let g = groups.filter(x => x.nums.length);
  if (g.length === 1 && !g[0].h && [2, 4, 6].includes(g[0].nums.length)) { const n = g[0].nums, h = n.length / 2; g = [{ nums: n.slice(0, h) }, { nums: n.slice(h) }]; }
  if (g.length !== 2 || g.some(x => x.nums.length > 3)) return null;
  const val = x => { const [d, m = 0, sec = 0] = x.nums; if (m >= 60 || sec >= 60 || m < 0 || sec < 0) return NaN; let v = Math.abs(d) + m / 60 + sec / 3600; if (d < 0 || String(d).startsWith('-') || x.h === 'S' || x.h === 'W') v = -v; return v; };
  let [a, b] = g;
  if ((a.h === 'E' || a.h === 'W') || (b.h === 'N' || b.h === 'S')) [a, b] = [b, a];
  let lat = val(a), lon = val(b);
  if (!a.h && !b.h && Math.abs(lat) > 90 && Math.abs(lon) <= 90) [lat, lon] = [lon, lat];
  if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon };
}

let hits = [], online = { q: '', hasil: null, sibuk: false }, penanda = null, timer = null;

function milikSendiri(q) {
  const cocok = s => String(s || '').toLowerCase().includes(q), out = [];
  for (const t of S.titik) if (cocok(`${t.nama} ${t.ket || ''}`)) out.push({ grp: 'Titik saya', lat: t.lat, lon: t.lon, label: t.nama || 'Titik', sub: t.ket || '' });
  for (const s of Object.values(S.surveys)) {
    const pos = s.mulai && s.mulai.lat != null ? s.mulai : Object.values(s.obs || {}).find(o => o.lat != null);
    if (pos && cocok(`${surveyName(s)} ${s.lokasi || ''}`)) out.push({ grp: 'Survei saya', lat: pos.lat, lon: pos.lon, label: surveyName(s), sub: s.lokasi || '' });
    for (const o of Object.values(s.obs || {})) if (o.lat != null && cocok(`${o.nama || ''} ${o.ilmiah || ''}`)) out.push({ grp: 'Catatan saya', lat: o.lat, lon: o.lon, label: o.nama || o.ilmiah, sub: surveyName(s) });
  }
  return out.slice(0, 20);
}

function tampil() {
  const q = input.value.trim(), ql = q.toLowerCase(); hits = [];
  if (!q) { list.innerHTML = ''; return; }
  const k = parseCoord(q);
  let html = '', grup = '';
  const tambah = h => {
    if (h.grp !== grup) { grup = h.grp; html += `<div class="grp">${esc(grup)}</div>`; }
    hits.push(h);
    html += `<button type="button" data-i="${hits.length - 1}">${esc(h.label)}${h.sub ? `<small>${esc(h.sub)}</small>` : ''}</button>`;
  };
  if (k) tambah({ grp: 'Koordinat', lat: k.lat, lon: k.lon, label: fmtCoord(k.lat, k.lon), sub: 'Ketuk untuk ke titik ini' });
  else {
    milikSendiri(ql).forEach(tambah);
    if (online.q === q && online.hasil) {
      online.hasil.forEach(tambah);
      if (!online.hasil.length) html += '<div class="ket">Tempat tidak ditemukan. Coba nama lain atau tambahkan nama kabupatennya.</div>';
    } else if (!navigator.onLine) html += '<div class="ket">Tanpa sinyal: hanya koordinat dan data Anda sendiri yang bisa dicari.</div>';
    else if (q.length < 3) html += '<div class="ket">Ketik minimal 3 huruf.</div>';
    else if (online.sibuk) html += '<div class="ket">Mencari…</div>';
    else html += `<button type="button" data-online="1">Cari tempat “${esc(q)}”<small>Desa, sungai, pantai, kota (OpenStreetMap)</small></button>`;
  }
  list.innerHTML = html;
}

// Server OpenStreetMap meminta pencarian hanya atas perintah pengguna, bukan tiap huruf diketik.
async function cariTempat() {
  const q = input.value.trim();
  if (q.length < 3 || online.sibuk || !navigator.onLine || parseCoord(q)) { tampil(); return; }
  if (online.q === q && online.hasil) { tampil(); return; }
  online = { q, hasil: null, sibuk: true }; tampil();
  try {
    const c = MAP.m.getCenter();
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=10&accept-language=id&countrycodes=id&viewbox=${c.lng - 1},${c.lat + 1},${c.lng + 1},${c.lat - 1}&q=${encodeURIComponent(q)}`);
    if (!r.ok) throw new Error(r.status);
    online.hasil = (await r.json()).map(p => {
      const bb = p.boundingbox && p.boundingbox.map(Number);
      return { grp: 'Tempat (OpenStreetMap)', lat: +p.lat, lon: +p.lon, label: p.name || String(p.display_name).split(',')[0], sub: p.display_name, batas: bb && bb[1] - bb[0] > 0.002 ? [[bb[0], bb[2]], [bb[1], bb[3]]] : null };
    });
  } catch (e) { toast('Pencarian tempat gagal. Periksa sinyal lalu coba lagi.'); }
  online.sibuk = false; tampil();
}

function hapusPenanda() { if (penanda) { penanda.remove(); penanda = null; } }
function pergi(h) {
  list.innerHTML = ''; input.blur(); hapusPenanda();
  const isi = document.createElement('div'); isi.className = 'cari-pop';
  let jarak = '';
  if (LAST_POS) { const [dm, arah] = distBear(LAST_POS.latitude, LAST_POS.longitude, h.lat, h.lon); jarak = `<br>Dari posisi saya: ${fmtLen(dm)}, arah ${Math.round(arah)}°`; }
  isi.innerHTML = `<b>${esc(h.label)}</b>${h.sub && h.grp !== 'Koordinat' ? `<br>${esc(h.sub)}` : ''}<br>${esc(fmtCoord(h.lat, h.lon))}${jarak}
    <div class="row"><button type="button" class="btn sm" data-c="simpan">Simpan sebagai titik</button><button type="button" class="btn ghost sm" data-c="hapus">Hapus penanda</button></div>`;
  isi.querySelector('[data-c="simpan"]').addEventListener('click', () => {
    hapusPenanda(); addTitik(h.lat, h.lon);
    const t = S.titik[S.titik.length - 1];
    if (h.grp === 'Tempat (OpenStreetMap)') { t.nama = h.label; t.u = Date.now(); save(); drawTitik(); }
  });
  isi.querySelector('[data-c="hapus"]').addEventListener('click', hapusPenanda);
  const icon = L.divIcon({ className: '', iconSize: [30, 40], iconAnchor: [15, 39], popupAnchor: [0, -34], html: '<svg width="30" height="40" viewBox="0 0 30 40"><path d="M15 1C7.3 1 1.5 6.9 1.5 14.3 1.5 24.5 15 39 15 39s13.5-14.5 13.5-24.7C28.5 6.9 22.7 1 15 1z" fill="#6a3fb5" stroke="#fff" stroke-width="2"/><circle cx="15" cy="14.5" r="5" fill="#fff"/></svg>' });
  penanda = L.marker([h.lat, h.lon], { icon, zIndexOffset: 600 }).addTo(MAP.m).bindPopup(isi, { minWidth: 220, autoPanPaddingTopLeft: [10, 70] });
  if (h.batas) MAP.m.fitBounds(h.batas, { maxZoom: 17, animate: false }); else MAP.m.setView([h.lat, h.lon], Math.max(MAP.m.getZoom(), 16), { animate: false });
  penanda.openPopup();
}

input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(tampil, 150); });
input.addEventListener('focus', tampil);
input.addEventListener('keydown', ev => {
  if (ev.key === 'Escape') { list.innerHTML = ''; input.blur(); return; }
  if (ev.key !== 'Enter') return;
  ev.preventDefault(); clearTimeout(timer);
  if (parseCoord(input.value)) { tampil(); if (hits[0]) pergi(hits[0]); } else cariTempat();
});
list.addEventListener('click', ev => {
  ev.stopPropagation();
  if (ev.target.closest('[data-online]')) { cariTempat(); return; }
  const b = ev.target.closest('[data-i]'); if (b && hits[+b.dataset.i]) pergi(hits[+b.dataset.i]);
});
document.addEventListener('pointerdown', ev => { if (!box.contains(ev.target)) list.innerHTML = ''; });
})();
