/* =====================================================================
   GUSTOO COFFEE - Sistem Inventori Stok
   Front-end statis (GitHub Pages) + database Supabase.
   ===================================================================== */
(function () {
'use strict';

var CFG = window.GUSTOO_CONFIG || {};
var SB_URL = (CFG.supabaseUrl || '').trim().replace(/\/+$/, '');
var SB_KEY = (CFG.supabaseAnonKey || '').trim();
var HAS_CRED = /^https?:\/\//.test(SB_URL) && SB_KEY.length > 30;
var LS_KEY = 'gustoo-inventori-v1';

var state = {
  mode: HAS_CRED ? 'supabase' : 'demo',
  sb: null,
  session: null,
  data: { bahan: [], menu: [], resep: [], pesanan: [], items: [], mutasi: [] },
  cart: [],
  tab: 'kasir',
  kat: 'SEMUA',
  q: '',
  filterStok: 'semua',
  period: 'hari',
  cartOpen: false
};

/* ---------------- util ---------------- */
function $(s) { return document.querySelector(s); }
function rp(n) { return 'Rp ' + Math.round(Number(n) || 0).toLocaleString('id-ID'); }
function nf(n) {
  var v = Math.round((Number(n) || 0) * 100) / 100;
  return v.toLocaleString('id-ID');
}
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function uid() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
  return 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}
function fmtWaktu(d) {
  return new Date(d).toLocaleString('id-ID', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
  });
}
function fmtTanggal(d) {
  return new Date(d).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}
function toast(msg, isErr) {
  var t = $('#toast');
  t.textContent = msg;
  t.className = 'toast show' + (isErr ? ' err' : '');
  clearTimeout(toast._t);
  toast._t = setTimeout(function () { t.className = 'toast'; }, 3200);
}

/* ---------------- data helpers ---------------- */
function bahanById(id) { return state.data.bahan.filter(function (b) { return b.id === id; })[0]; }
function menuById(id) { return state.data.menu.filter(function (m) { return m.id === id; })[0]; }
function hargaSatuan(b) { return b && b.isi_kemasan ? Number(b.harga_beli) / Number(b.isi_kemasan) : 0; }
function resepOf(menuId) { return state.data.resep.filter(function (r) { return r.menu_id === menuId; }); }
function hppOf(menuId) {
  return resepOf(menuId).reduce(function (s, r) {
    var b = bahanById(r.bahan_id);
    return s + (b ? hargaSatuan(b) * Number(r.qty) : 0);
  }, 0);
}
function stokStatus(b) {
  if (Number(b.stok) <= 0) return 'habis';
  if (Number(b.stok) <= Number(b.stok_min)) return 'menipis';
  return 'aman';
}
function porsiTersedia(menuId) {
  var rs = resepOf(menuId);
  if (!rs.length) return null;
  var min = Infinity;
  rs.forEach(function (r) {
    var b = bahanById(r.bahan_id);
    if (!b || Number(r.qty) <= 0) return;
    min = Math.min(min, Math.floor(Number(b.stok) / Number(r.qty)));
  });
  return min === Infinity ? null : Math.max(0, min);
}
function bahanKritis() {
  return state.data.bahan.filter(function (b) { return b.aktif !== false && stokStatus(b) !== 'aman'; });
}
function kategoriMenu() {
  var out = [];
  state.data.menu.forEach(function (m) {
    if (m.aktif === false) return;
    if (out.indexOf(m.kategori) < 0) out.push(m.kategori);
  });
  return out;
}

/* ---------------- DEMO BACKEND (localStorage) ---------------- */
var Demo = {
  read: function () {
    var raw = localStorage.getItem(LS_KEY);
    if (!raw) { this.seed(); raw = localStorage.getItem(LS_KEY); }
    return JSON.parse(raw);
  },
  write: function (db) { localStorage.setItem(LS_KEY, JSON.stringify(db)); },
  seed: function () {
    var S = window.SEED || { bahan: [], menu: [], resep: [] };
    var db = { bahan: [], menu: [], resep: [], pesanan: [], items: [], mutasi: [] };
    var bmap = {};
    S.bahan.forEach(function (b, i) {
      var id = 'b' + (i + 1);
      bmap[b.nama] = id;
      db.bahan.push({
        id: id, nama: b.nama, satuan: b.satuan, harga_beli: b.harga_beli,
        isi_kemasan: b.isi_kemasan, stok: Number(b.isi_kemasan) * 3, stok_min: b.stok_min, aktif: true
      });
    });
    var mmap = {};
    S.menu.forEach(function (m, i) {
      var id = 'm' + (i + 1);
      mmap[m.nama] = id;
      db.menu.push({ id: id, nama: m.nama, kategori: m.kategori, harga_jual: m.harga_jual, aktif: true, urutan: m.urutan });
    });
    S.resep.forEach(function (r, i) {
      if (!mmap[r.menu] || !bmap[r.bahan]) return;
      db.resep.push({ id: 'r' + (i + 1), menu_id: mmap[r.menu], bahan_id: bmap[r.bahan], qty: r.qty });
    });
    this.write(db);
  },
  load: function () {
    var db = this.read();
    return {
      bahan: db.bahan, menu: db.menu, resep: db.resep,
      pesanan: db.pesanan.slice().sort(function (a, b) { return new Date(b.waktu) - new Date(a.waktu); }),
      items: db.items, mutasi: db.mutasi.slice().sort(function (a, b) { return new Date(b.waktu) - new Date(a.waktu); })
    };
  },
  simpanPesanan: function (lines, catatan) {
    var db = this.read();
    var now = new Date().toISOString();
    var kode = 'GC-' + now.slice(2, 10).replace(/-/g, '') + '-' + String(db.pesanan.length + 1).padStart(3, '0');
    var p = { id: uid(), kode: kode, waktu: now, total: 0, hpp: 0, catatan: catatan || null, status: 'selesai' };
    lines.forEach(function (l) {
      p.total += Number(l.harga) * Number(l.qty);
      p.hpp += Number(l.hpp) * Number(l.qty);
      db.items.push({
        id: uid(), pesanan_id: p.id, menu_id: l.menu_id, nama_menu: l.nama,
        qty: Number(l.qty), harga_satuan: Number(l.harga), hpp_satuan: Number(l.hpp)
      });
      var rs = db.resep.filter(function (r) { return r.menu_id === l.menu_id; });
      rs.forEach(function (r) {
        var b = db.bahan.filter(function (x) { return x.id === r.bahan_id; })[0];
        if (!b) return;
        var pakai = Number(r.qty) * Number(l.qty);
        b.stok = Number(b.stok) - pakai;
        db.mutasi.push({
          id: uid(), bahan_id: b.id, waktu: now, tipe: 'keluar', qty: pakai,
          harga_satuan: hargaSatuan(b), ref_id: p.id, catatan: 'Pesanan ' + kode
        });
      });
    });
    db.pesanan.push(p);
    this.write(db);
    return p;
  },
  batalkanPesanan: function (id) {
    var db = this.read();
    var p = db.pesanan.filter(function (x) { return x.id === id; })[0];
    if (!p || p.status === 'batal') throw new Error('Pesanan tidak ditemukan atau sudah dibatalkan');
    var now = new Date().toISOString();
    db.mutasi.filter(function (m) { return m.ref_id === id && m.tipe === 'keluar'; }).forEach(function (m) {
      var b = db.bahan.filter(function (x) { return x.id === m.bahan_id; })[0];
      if (b) b.stok = Number(b.stok) + Number(m.qty);
      db.mutasi.push({
        id: uid(), bahan_id: m.bahan_id, waktu: now, tipe: 'masuk', qty: m.qty,
        harga_satuan: m.harga_satuan, ref_id: id, catatan: 'Pembatalan ' + p.kode
      });
    });
    p.status = 'batal';
    this.write(db);
  },
  tambahStok: function (bahanId, qty, hargaBeli, catatan) {
    var db = this.read();
    var b = db.bahan.filter(function (x) { return x.id === bahanId; })[0];
    if (!b) throw new Error('Bahan tidak ditemukan');
    b.stok = Number(b.stok) + Number(qty);
    if (hargaBeli) b.harga_beli = Number(hargaBeli);
    db.mutasi.push({
      id: uid(), bahan_id: b.id, waktu: new Date().toISOString(), tipe: 'masuk', qty: Number(qty),
      harga_satuan: hargaSatuan(b), ref_id: null, catatan: catatan || 'Pembelian'
    });
    this.write(db);
  },
  koreksiStok: function (bahanId, stokBaru, catatan) {
    var db = this.read();
    var b = db.bahan.filter(function (x) { return x.id === bahanId; })[0];
    if (!b) throw new Error('Bahan tidak ditemukan');
    var selisih = Number(stokBaru) - Number(b.stok);
    b.stok = Number(stokBaru);
    db.mutasi.push({
      id: uid(), bahan_id: b.id, waktu: new Date().toISOString(), tipe: 'koreksi', qty: Math.abs(selisih),
      harga_satuan: hargaSatuan(b), ref_id: null,
      catatan: (catatan || 'Koreksi stok opname') + ' (' + (selisih >= 0 ? '+' : '-') + nf(Math.abs(selisih)) + ')'
    });
    this.write(db);
  },
  simpanBahan: function (b) {
    var db = this.read();
    if (b.id) {
      var cur = db.bahan.filter(function (x) { return x.id === b.id; })[0];
      if (!cur) throw new Error('Bahan tidak ditemukan');
      Object.assign(cur, b);
    } else {
      if (db.bahan.some(function (x) { return x.nama.toLowerCase() === b.nama.toLowerCase(); })) {
        throw new Error('Nama bahan sudah ada');
      }
      b.id = uid();
      db.bahan.push(b);
    }
    this.write(db);
  },
  simpanMenu: function (m) {
    var db = this.read();
    if (m.id) {
      var cur = db.menu.filter(function (x) { return x.id === m.id; })[0];
      if (!cur) throw new Error('Menu tidak ditemukan');
      Object.assign(cur, m);
    } else {
      m.id = uid();
      m.urutan = db.menu.length;
      db.menu.push(m);
    }
    this.write(db);
  },
  simpanResep: function (menuId, rows) {
    var db = this.read();
    db.resep = db.resep.filter(function (r) { return r.menu_id !== menuId; });
    rows.forEach(function (r) {
      if (Number(r.qty) > 0) db.resep.push({ id: uid(), menu_id: menuId, bahan_id: r.bahan_id, qty: Number(r.qty) });
    });
    this.write(db);
  },
  reset: function () { localStorage.removeItem(LS_KEY); this.seed(); }
};

/* ---------------- SUPABASE BACKEND ---------------- */
var SB = {
  init: async function () {
    var mod = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
    state.sb = mod.createClient(SB_URL, SB_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
    var s = await state.sb.auth.getSession();
    state.session = s.data.session || null;
    state.sb.auth.onAuthStateChange(function (_e, sess) { state.session = sess; });
  },
  login: async function (email, pass) {
    var r = await state.sb.auth.signInWithPassword({ email: email, password: pass });
    if (r.error) throw new Error(r.error.message);
    state.session = r.data.session;
  },
  logout: async function () { await state.sb.auth.signOut(); state.session = null; },
  q: function (t, sel, order, limit) {
    var qq = state.sb.from(t).select(sel || '*');
    if (order) qq = qq.order(order, { ascending: false });
    if (limit) qq = qq.limit(limit);
    return qq;
  },
  load: async function () {
    var res = await Promise.all([
      SB.q('bahan'), SB.q('menu'), SB.q('resep'),
      SB.q('pesanan', '*', 'waktu', 1000),
      SB.q('pesanan_item'),
      SB.q('mutasi_stok', '*', 'waktu', 2000)
    ]);
    res.forEach(function (r) { if (r.error) throw new Error(r.error.message); });
    return {
      bahan: res[0].data, menu: res[1].data, resep: res[2].data,
      pesanan: res[3].data, items: res[4].data, mutasi: res[5].data
    };
  },
  simpanPesanan: async function (lines, catatan) {
    var r = await state.sb.rpc('catat_pesanan', { p_items: lines, p_catatan: catatan || null });
    if (r.error) throw new Error(r.error.message);
    return r.data;
  },
  batalkanPesanan: async function (id) {
    var r = await state.sb.rpc('batalkan_pesanan', { p_id: id });
    if (r.error) throw new Error(r.error.message);
  },
  tambahStok: async function (bahanId, qty, hargaBeli, catatan) {
    var r = await state.sb.rpc('tambah_stok', {
      p_bahan: bahanId, p_qty: Number(qty),
      p_harga: hargaBeli ? Number(hargaBeli) : null, p_catatan: catatan || null
    });
    if (r.error) throw new Error(r.error.message);
  },
  koreksiStok: async function (bahanId, stokBaru, catatan) {
    var r = await state.sb.rpc('koreksi_stok', { p_bahan: bahanId, p_stok: Number(stokBaru), p_catatan: catatan || null });
    if (r.error) throw new Error(r.error.message);
  },
  simpanBahan: async function (b) {
    var r;
    if (b.id) {
      r = await state.sb.from('bahan').update(b).eq('id', b.id);
    } else {
      delete b.id;
      r = await state.sb.from('bahan').insert(b);
    }
    if (r.error) throw new Error(r.error.message);
  },
  simpanMenu: async function (m) {
    var r;
    if (m.id) {
      r = await state.sb.from('menu').update(m).eq('id', m.id);
    } else {
      delete m.id;
      r = await state.sb.from('menu').insert(m);
    }
    if (r.error) throw new Error(r.error.message);
  },
  simpanResep: async function (menuId, rows) {
    var d = await state.sb.from('resep').delete().eq('menu_id', menuId);
    if (d.error) throw new Error(d.error.message);
    var clean = rows.filter(function (r) { return Number(r.qty) > 0; }).map(function (r) {
      return { menu_id: menuId, bahan_id: r.bahan_id, qty: Number(r.qty) };
    });
    if (clean.length) {
      var i = await state.sb.from('resep').insert(clean);
      if (i.error) throw new Error(i.error.message);
    }
  }
};

var API = {
  load: async function () {
    state.data = state.mode === 'supabase' ? await SB.load() : Demo.load();
    return state.data;
  },
  simpanPesanan: function (lines, catatan) {
    return state.mode === 'supabase' ? SB.simpanPesanan(lines, catatan) : Demo.simpanPesanan(lines, catatan);
  },
  batalkanPesanan: function (id) {
    return state.mode === 'supabase' ? SB.batalkanPesanan(id) : Demo.batalkanPesanan(id);
  },
  tambahStok: function (a, b, c, d) {
    return state.mode === 'supabase' ? SB.tambahStok(a, b, c, d) : Demo.tambahStok(a, b, c, d);
  },
  koreksiStok: function (a, b, c) {
    return state.mode === 'supabase' ? SB.koreksiStok(a, b, c) : Demo.koreksiStok(a, b, c);
  },
  simpanBahan: function (b) {
    return state.mode === 'supabase' ? SB.simpanBahan(b) : Demo.simpanBahan(b);
  },
  simpanMenu: function (m) {
    return state.mode === 'supabase' ? SB.simpanMenu(m) : Demo.simpanMenu(m);
  },
  simpanResep: function (id, rows) {
    return state.mode === 'supabase' ? SB.simpanResep(id, rows) : Demo.simpanResep(id, rows);
  }
};

/* ---------------- gate (login / setup) ---------------- */
var ICONS = {
  kasir: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 10h18l-1.5 9.5a2 2 0 0 1-2 1.7H6.5a2 2 0 0 1-2-1.7L3 10Z"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
  stok: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3.5 8 12 4l8.5 4v8L12 20l-8.5-4V8Z"/><path d="M3.5 8 12 12l8.5-4M12 12v8"/></svg>',
  menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M5 4h14v16l-7-4-7 4V4Z"/><path d="M9 9h6M9 13h4"/></svg>',
  laporan: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 20V6M4 20h16"/><path d="M8 16v-4M12.5 16V8M17 16v-6"/></svg>',
  setelan: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2 2 2 0 1 1-4 0 1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 15a2 2 0 1 1 0-4 1.7 1.7 0 0 0 1.4-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 10 4a2 2 0 1 1 4 0 1.7 1.7 0 0 0 2.9 1.4l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1A1.7 1.7 0 0 0 21 11a2 2 0 1 1 0 4Z"/></svg>'
};
var TABS = [
  { id: 'kasir', label: 'Kasir', title: 'Kasir', sub: 'Pilih menu, stok bahan otomatis berkurang' },
  { id: 'stok', label: 'Stok', title: 'Stok Bahan', sub: 'Stok, pembelian masuk, dan koreksi opname' },
  { id: 'menu', label: 'Menu', title: 'Menu & Resep', sub: 'HPP dan komposisi tiap menu' },
  { id: 'laporan', label: 'Laporan', title: 'Laporan', sub: 'Penjualan, pemakaian bahan, stok kritis' },
  { id: 'setelan', label: 'Setelan', title: 'Setelan', sub: 'Koneksi database, backup, catatan data' }
];

function showGate(html) {
  $('#app').classList.add('hidden');
  $('#gate').classList.remove('hidden');
  $('#gate-body').innerHTML = html;
}
function hideGate() {
  $('#gate').classList.add('hidden');
  $('#app').classList.remove('hidden');
}

function gateLogin() {
  showGate(
    '<h2>Masuk</h2>' +
    '<p>Pakai email dan password staff yang sudah dibuat di Supabase.</p>' +
    '<form id="form-login">' +
    '<div class="field"><label>Email</label><input type="email" id="lg-email" autocomplete="username" required></div>' +
    '<div class="field"><label>Password</label><input type="password" id="lg-pass" autocomplete="current-password" required></div>' +
    '<button class="btn btn-primary btn-block" type="submit">Masuk</button>' +
    '</form>' +
    '<div class="gate-note">Data stok, resep, dan riwayat pesanan tersimpan di database Supabase, bukan di browser.</div>'
  );
  $('#form-login').addEventListener('submit', async function (e) {
    e.preventDefault();
    var btn = e.target.querySelector('button');
    btn.disabled = true; btn.textContent = 'Memeriksa...';
    try {
      await SB.login($('#lg-email').value.trim(), $('#lg-pass').value);
      await startApp();
    } catch (err) {
      toast('Gagal masuk: ' + err.message, true);
      btn.disabled = false; btn.textContent = 'Masuk';
    }
  });
}

function gateDemo() {
  showGate(
    '<h2>Mode demo</h2>' +
    '<p>Database Supabase belum disambungkan. Semua perubahan di mode ini hanya tersimpan di browser ini.</p>' +
    '<button class="btn btn-primary btn-block" id="btn-demo">Coba tampilan (mode demo)</button>' +
    '<div class="gate-note"><b>Untuk memakai data server:</b> buka <code>assets/config.js</code> lalu isi <code>supabaseUrl</code> dan <code>supabaseAnonKey</code> dari dashboard Supabase (Project Settings &gt; API).</div>'
  );
  $('#btn-demo').addEventListener('click', function () { startApp(); });
}

/* ---------------- shell ---------------- */
function renderNav() {
  var kritis = bahanKritis().length;
  var html = TABS.map(function (t) {
    var dot = (t.id === 'stok' && kritis) ? '<span class="dot">' + kritis + '</span>' : '';
    return '<button class="nav-item' + (state.tab === t.id ? ' active' : '') + '" data-tab="' + t.id + '">' +
      ICONS[t.id] + '<span>' + t.label + '</span>' + dot + '</button>';
  }).join('');
  $('#nav-desktop').innerHTML = html;
  $('#nav-mobile').innerHTML = TABS.map(function (t) {
    var dot = (t.id === 'stok' && kritis) ? '<span class="dot">' + kritis + '</span>' : '';
    return '<button class="tab' + (state.tab === t.id ? ' active' : '') + '" data-tab="' + t.id + '">' +
      ICONS[t.id] + '<span>' + t.label + '</span>' + dot + '</button>';
  }).join('');
  Array.prototype.forEach.call(document.querySelectorAll('[data-tab]'), function (b) {
    b.addEventListener('click', function () {
      state.tab = b.getAttribute('data-tab');
      state.cartOpen = false;
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });
}

function renderChrome() {
  var t = TABS.filter(function (x) { return x.id === state.tab; })[0];
  $('#page-title').textContent = t.title;
  $('#page-sub').textContent = state.tab === 'kasir' ? fmtTanggal(new Date()) : t.sub;
  var mb = $('#mode-badge');
  if (state.mode === 'supabase') {
    mb.className = 'badge-soft live';
    mb.textContent = 'Terhubung Supabase';
    $('#btn-logout').hidden = false;
  } else {
    mb.className = 'badge-soft';
    mb.textContent = 'Mode demo (browser)';
    $('#btn-logout').hidden = true;
  }
  var kritis = bahanKritis().length;
  var pill = $('#pill-low');
  if (kritis) { pill.hidden = false; pill.textContent = kritis + ' bahan menipis'; }
  else { pill.hidden = true; }
}

function render() {
  renderNav();
  renderChrome();
  var v = $('#view');
  if (state.tab === 'kasir') v.innerHTML = viewKasir();
  else if (state.tab === 'stok') v.innerHTML = viewStok();
  else if (state.tab === 'menu') v.innerHTML = viewMenu();
  else if (state.tab === 'laporan') v.innerHTML = viewLaporan();
  else v.innerHTML = viewSetelan();
  bindView();
}

async function startApp() {
  hideGate();
  try {
    await API.load();
  } catch (e) {
    toast('Gagal memuat data: ' + e.message, true);
  }
  var qp = new URLSearchParams(location.search);
  var tb = qp.get('tab');
  if (tb && TABS.some(function (t) { return t.id === tb; })) state.tab = tb;
  if (state.mode === 'demo' && qp.get('contoh') === '1' && !state.data.pesanan.length) {
    buatContohPesanan();
    await API.load();
  }
  render();
}

function buatContohPesanan() {
  var menus = state.data.menu;
  var pola = [
    [0, 1], [2, 2], [6, 1], [10, 1], [19, 2], [13, 1],
    [1, 1], [7, 1], [16, 1], [21, 2], [4, 1], [12, 1]
  ];
  var i = 0;
  var mk = function (idx, qty) {
    var m = menus[idx % menus.length];
    return { menu_id: m.id, nama: m.nama, qty: qty, harga: Number(m.harga_jual), hpp: hppOf(m.id) };
  };
  for (var hari = 2; hari >= 0; hari--) {
    var n = hari === 0 ? 4 : 6;
    for (var k = 0; k < n; k++) {
      var p = pola[i % pola.length]; i++;
      var lines = [mk(p[0], p[1])];
      if (k % 2 === 0) { var p2 = pola[(i + 3) % pola.length]; lines.push(mk(p2[0], 1)); i++; }
      Demo.simpanPesanan(lines, null);
    }
  }
}

/* ---------------- KASIR ---------------- */
function titleCase(s) {
  return String(s).toLowerCase().replace(/\b\w/g, function (c) { return c.toUpperCase(); });
}
function cartQty(menuId) {
  var l = state.cart.filter(function (x) { return x.menu_id === menuId; })[0];
  return l ? l.qty : 0;
}
function addToCart(menuId) {
  var m = menuById(menuId);
  if (!m) return;
  var line = state.cart.filter(function (x) { return x.menu_id === menuId; })[0];
  if (line) line.qty += 1;
  else state.cart.push({ menu_id: m.id, nama: m.nama, harga: Number(m.harga_jual), hpp: hppOf(m.id), qty: 1 });
  refreshCart();
}
function setQty(menuId, delta) {
  var line = state.cart.filter(function (x) { return x.menu_id === menuId; })[0];
  if (!line) return;
  line.qty += delta;
  if (line.qty <= 0) state.cart = state.cart.filter(function (x) { return x.menu_id !== menuId; });
  refreshCart();
}
function cartTotals() {
  var total = 0, hpp = 0, qty = 0;
  state.cart.forEach(function (l) { total += l.harga * l.qty; hpp += l.hpp * l.qty; qty += l.qty; });
  return { total: total, hpp: hpp, qty: qty, laba: total - hpp };
}

function menuGridHtml() {
  var menus = state.data.menu.filter(function (m) {
    return m.aktif !== false && (state.kat === 'SEMUA' || m.kategori === state.kat);
  });
  if (!menus.length) return '<div class="empty">Belum ada menu di kategori ini.</div>';
  return menus.map(function (m) {
    var hpp = hppOf(m.id), porsi = porsiTersedia(m.id), q = cartQty(m.id);
    var meta = 'HPP ' + rp(hpp);
    if (porsi !== null) meta += ' · sisa ' + porsi + ' porsi';
    return '<button class="menu-card" data-add="' + esc(m.id) + '">' +
      (q ? '<span class="qty-badge">' + q + '</span>' : '') +
      '<div class="mname">' + esc(m.nama) + '</div>' +
      '<div class="mprice">' + rp(m.harga_jual) + '</div>' +
      '<div class="mmeta">' + esc(meta) + '</div></button>';
  }).join('');
}

function cartLinesHtml() {
  if (!state.cart.length) return '<div class="empty">Belum ada item.<br>Klik menu di sebelah kiri.</div>';
  return state.cart.map(function (l) {
    var short = 0;
    resepOf(l.menu_id).forEach(function (r) {
      var b = bahanById(r.bahan_id);
      if (b && Number(b.stok) < Number(r.qty) * l.qty) short++;
    });
    return '<div class="cart-line">' +
      '<div style="flex:1;min-width:0">' +
      '<div class="cn">' + esc(l.nama) + '</div>' +
      '<div class="cp">' + rp(l.harga) + (short ? ' · <span style="color:var(--warn)">stok kurang</span>' : '') + '</div></div>' +
      '<div class="stepper"><button data-dec="' + esc(l.menu_id) + '">−</button>' +
      '<span>' + l.qty + '</span><button data-inc="' + esc(l.menu_id) + '">+</button></div></div>';
  }).join('');
}

function cartFootHtml() {
  var t = cartTotals();
  return '<div class="sum-row"><span>Item</span><span>' + t.qty + '</span></div>' +
    '<div class="sum-row"><span>HPP</span><span>' + rp(t.hpp) + '</span></div>' +
    '<div class="sum-row"><span>Laba kotor</span><span>' + rp(t.laba) + '</span></div>' +
    '<div class="sum-row total"><span>Total</span><span>' + rp(t.total) + '</span></div>' +
    '<button class="btn btn-primary btn-block" id="btn-simpan"' + (state.cart.length ? '' : ' disabled') + '>Simpan pesanan</button>';
}

function refreshCart() {
  var grid = $('#menu-grid');
  if (grid) grid.innerHTML = menuGridHtml();
  var lines = $('#cart-lines');
  if (lines) lines.innerHTML = cartLinesHtml();
  var foot = $('#cart-foot');
  if (foot) foot.innerHTML = cartFootHtml();
  var handle = $('#cart-sum');
  if (handle) handle.textContent = cartTotals().qty + ' item · ' + rp(cartTotals().total);
  var box = $('#cart-box');
  if (box) box.classList.toggle('open', state.cartOpen);
  bindCart();
}

function viewKasir() {
  var cats = ['SEMUA'].concat(kategoriMenu());
  var chips = cats.map(function (c) {
    return '<button class="chip' + (state.kat === c ? ' active' : '') + '" data-kat="' + esc(c) + '">' +
      esc(c === 'SEMUA' ? 'Semua' : titleCase(c)) + '</button>';
  }).join('');
  return '<div class="cols"><div>' +
    '<div class="chips">' + chips + '</div>' +
    '<div class="menu-grid" id="menu-grid">' + menuGridHtml() + '</div>' +
    '</div>' +
    '<div class="cart card" id="cart-box">' +
    '<div class="cart-handle" id="cart-toggle"><b>Pesanan</b><span id="cart-sum" class="small muted">' +
    cartTotals().qty + ' item · ' + rp(cartTotals().total) + '</span></div>' +
    '<div class="cart-body" id="cart-lines">' + cartLinesHtml() + '</div>' +
    '<div class="cart-foot" id="cart-foot">' + cartFootHtml() + '</div>' +
    '</div></div>';
}

/* ---------------- STOK ---------------- */
function stokListHtml() {
  var q = state.q.toLowerCase();
  var rows = state.data.bahan.filter(function (b) {
    if (q && b.nama.toLowerCase().indexOf(q) < 0) return false;
    var st = stokStatus(b);
    if (state.filterStok === 'menipis') return st !== 'aman';
    if (state.filterStok === 'habis') return st === 'habis';
    return true;
  }).sort(function (a, b) { return a.nama.localeCompare(b.nama); });

  if (!rows.length) return '<div class="empty">Tidak ada bahan yang cocok.</div>';
  return '<div style="overflow-x:auto"><table class="tbl"><thead><tr>' +
    '<th>Bahan</th><th class="num">Stok</th><th class="num">Min</th>' +
    '<th class="num">Harga / satuan</th><th class="num">Nilai stok</th><th>Status</th><th></th>' +
    '</tr></thead><tbody>' +
    rows.map(function (b) {
      var st = stokStatus(b);
      var tag = st === 'habis' ? '<span class="tag bad">Habis</span>' :
        st === 'menipis' ? '<span class="tag warn">Menipis</span>' : '<span class="tag ok">Aman</span>';
      return '<tr><td><div style="font-weight:600">' + esc(b.nama) + '</div>' +
        '<div class="small muted">' + rp(b.harga_beli) + ' / ' + nf(b.isi_kemasan) + ' ' + esc(b.satuan) + '</div></td>' +
        '<td class="num"><b>' + nf(b.stok) + '</b> <span class="small muted">' + esc(b.satuan) + '</span></td>' +
        '<td class="num small muted">' + nf(b.stok_min) + '</td>' +
        '<td class="num">' + rp(hargaSatuan(b)) + '</td>' +
        '<td class="num">' + rp(hargaSatuan(b) * Number(b.stok)) + '</td>' +
        '<td>' + tag + '</td>' +
        '<td class="num"><button class="btn btn-ghost btn-sm" data-masuk="' + esc(b.id) + '">Masuk</button> ' +
        '<button class="btn btn-ghost btn-sm" data-koreksi="' + esc(b.id) + '">Koreksi</button></td></tr>';
    }).join('') + '</tbody></table></div>';
}

function viewStok() {
  var totalNilai = state.data.bahan.reduce(function (s, b) { return s + hargaSatuan(b) * Number(b.stok); }, 0);
  var kritis = bahanKritis().length;
  var fbtn = function (id, label) {
    return '<button class="chip' + (state.filterStok === id ? ' active' : '') + '" data-filter="' + id + '">' + label + '</button>';
  };
  return '<div class="grid" style="grid-template-columns:repeat(3,1fr);margin-bottom:16px">' +
    '<div class="kpi"><div class="label">Nilai stok</div><div class="value">' + rp(totalNilai) + '</div>' +
    '<div class="sub">' + state.data.bahan.length + ' jenis bahan</div></div>' +
    '<div class="kpi"><div class="label">Perlu perhatian</div><div class="value">' + kritis + '</div>' +
    '<div class="sub">stok menipis atau habis</div></div>' +
    '<div class="kpi accent"><div class="label">Total pembelian</div><div class="value">' +
    rp(state.data.mutasi.filter(function (m) { return m.tipe === 'masuk' && m.catatan !== 'Pembatalan pesanan'; })
      .reduce(function (s, m) { return s + Number(m.qty) * Number(m.harga_satuan || 0); }, 0)) + '</div>' +
    '<div class="sub">dari mutasi stok masuk</div></div></div>' +
    '<div class="card"><div class="card-head"><h3>Daftar bahan</h3>' +
    '<div class="row"><input id="q-stok" placeholder="Cari bahan..." value="' + esc(state.q) + '" ' +
    'style="border:1px solid var(--line-2);border-radius:11px;padding:8px 12px;background:#FFFDFA;min-width:180px">' +
    '<button class="btn btn-ghost btn-sm" id="btn-bahan-baru">+ Bahan</button></div></div>' +
    '<div style="padding:12px 20px 0">' + fbtn('semua', 'Semua') + ' ' + fbtn('menipis', 'Menipis / habis') +
    ' ' + fbtn('habis', 'Habis') + '</div>' +
    '<div id="stok-list" style="padding:6px 0 10px">' + stokListHtml() + '</div></div>';
}

/* ---------------- MENU & RESEP ---------------- */
function viewMenu() {
  var cats = kategoriMenu();
  var html = cats.map(function (cat) {
    var items = state.data.menu.filter(function (m) { return m.aktif !== false && m.kategori === cat; });
    if (!items.length) return '';
    return '<div class="card" style="margin-bottom:16px"><div class="card-head"><h3>' + esc(titleCase(cat)) +
      '</h3><span class="small muted">' + items.length + ' menu</span></div><div class="card-pad"><div class="menu-grid">' +
      items.map(function (m) {
        var hpp = hppOf(m.id), margin = Number(m.harga_jual) - hpp;
        var pct = Number(m.harga_jual) ? Math.round(margin / Number(m.harga_jual) * 100) : 0;
        return '<button class="menu-card" data-resep="' + esc(m.id) + '">' +
          '<div class="mname">' + esc(m.nama) + '</div>' +
          '<div class="mprice">' + rp(m.harga_jual) + '</div>' +
          '<div class="mmeta">HPP ' + rp(hpp) + ' · margin ' + pct + '%</div>' +
          '<div class="mmeta">' + resepOf(m.id).length + ' bahan</div></button>';
      }).join('') + '</div></div></div>';
  }).join('');
  return '<div class="between" style="margin-bottom:14px"><div class="small muted">' +
    state.data.menu.length + ' menu · ' + state.data.bahan.length + ' bahan · ' + state.data.resep.length + ' baris resep</div>' +
    '<button class="btn btn-ghost btn-sm" id="btn-menu-baru">+ Menu</button></div>' + html;
}

/* ---------------- LAPORAN ---------------- */
function rangeStart(period) {
  var n = new Date(), s = new Date(n);
  if (period === 'hari') { s.setHours(0, 0, 0, 0); }
  else if (period === '7') { s.setDate(s.getDate() - 6); s.setHours(0, 0, 0, 0); }
  else if (period === '30') { s.setDate(s.getDate() - 29); s.setHours(0, 0, 0, 0); }
  else { s.setDate(1); s.setHours(0, 0, 0, 0); }
  return s;
}
function laporanData() {
  var start = rangeStart(state.period);
  var ps = state.data.pesanan.filter(function (p) {
    return p.status !== 'batal' && new Date(p.waktu) >= start;
  });
  var ids = {};
  ps.forEach(function (p) { ids[p.id] = true; });
  var items = state.data.items.filter(function (i) { return ids[i.pesanan_id]; });
  var omzet = ps.reduce(function (s, p) { return s + Number(p.total); }, 0);
  var hpp = ps.reduce(function (s, p) { return s + Number(p.hpp); }, 0);
  var qty = items.reduce(function (s, i) { return s + Number(i.qty); }, 0);
  var perMenu = {};
  items.forEach(function (i) {
    var k = i.nama_menu;
    perMenu[k] = perMenu[k] || { nama: k, qty: 0, omzet: 0 };
    perMenu[k].qty += Number(i.qty);
    perMenu[k].omzet += Number(i.qty) * Number(i.harga_satuan);
  });
  var top = Object.keys(perMenu).map(function (k) { return perMenu[k]; })
    .sort(function (a, b) { return b.qty - a.qty; }).slice(0, 8);
  var pakai = {};
  state.data.mutasi.filter(function (m) { return m.tipe === 'keluar' && new Date(m.waktu) >= start; })
    .forEach(function (m) {
      pakai[m.bahan_id] = pakai[m.bahan_id] || { qty: 0, nilai: 0 };
      pakai[m.bahan_id].qty += Number(m.qty);
      pakai[m.bahan_id].nilai += Number(m.qty) * Number(m.harga_satuan || 0);
    });
  return { ps: ps, items: items, omzet: omzet, hpp: hpp, qty: qty, top: top, pakai: pakai };
}

function viewLaporan() {
  var d = laporanData();
  var per = [['hari', 'Hari ini'], ['7', '7 hari'], ['30', '30 hari'], ['bulan', 'Bulan ini']]
    .map(function (p) {
      return '<button class="chip' + (state.period === p[0] ? ' active' : '') + '" data-periode="' + p[0] + '">' + p[1] + '</button>';
    }).join('');
  var topMax = d.top.length ? d.top[0].qty : 1;
  var topHtml = d.top.length ? d.top.map(function (t) {
    return '<div class="list-row"><div class="grow"><div class="name">' + esc(t.nama) + '</div>' +
      '<div class="bar" style="margin-top:6px"><i style="width:' + Math.round(t.qty / topMax * 100) + '%"></i></div></div>' +
      '<div style="text-align:right"><b>' + t.qty + '</b><div class="small muted">' + rp(t.omzet) + '</div></div></div>';
  }).join('') : '<div class="empty">Belum ada penjualan di periode ini.</div>';

  var pakaiKeys = Object.keys(d.pakai).sort(function (a, b) { return d.pakai[b].nilai - d.pakai[a].nilai; }).slice(0, 10);
  var pakaiHtml = pakaiKeys.length ? pakaiKeys.map(function (id) {
    var b = bahanById(id); if (!b) return '';
    return '<div class="list-row"><div class="grow"><div class="name">' + esc(b.nama) + '</div>' +
      '<div class="meta">' + rp(d.pakai[id].nilai) + '</div></div>' +
      '<div style="text-align:right"><b>' + nf(d.pakai[id].qty) + '</b> <span class="small muted">' + esc(b.satuan) + '</span></div></div>';
  }).join('') : '<div class="empty">Belum ada pemakaian bahan.</div>';

  var kritis = bahanKritis().sort(function (a, b) { return (a.stok / (a.stok_min || 1)) - (b.stok / (b.stok_min || 1)); });
  var kritisHtml = kritis.length ? kritis.slice(0, 8).map(function (b) {
    return '<div class="list-row"><div class="grow"><div class="name">' + esc(b.nama) + '</div>' +
      '<div class="meta">min ' + nf(b.stok_min) + ' ' + esc(b.satuan) + '</div></div>' +
      '<span class="tag ' + (Number(b.stok) <= 0 ? 'bad' : 'warn') + '">' + nf(b.stok) + ' ' + esc(b.satuan) + '</span></div>';
  }).join('') : '<div class="empty">Semua stok aman.</div>';

  var riwayat = state.data.pesanan.slice(0, 20).map(function (p) {
    var its = state.data.items.filter(function (i) { return i.pesanan_id === p.id; });
    var ringkas = its.map(function (i) { return i.qty + 'x ' + i.nama_menu; }).join(', ');
    return '<tr><td><div style="font-weight:600">' + esc(p.kode) + '</div>' +
      '<div class="small muted">' + fmtWaktu(p.waktu) + '</div></td>' +
      '<td class="small">' + esc(ringkas) + '</td>' +
      '<td class="num">' + rp(p.total) + '</td>' +
      '<td class="num">' + rp(Number(p.total) - Number(p.hpp)) + '</td>' +
      '<td>' + (p.status === 'batal' ? '<span class="tag neutral">Batal</span>' :
        '<button class="btn btn-ghost btn-sm" data-batal="' + esc(p.id) + '">Batalkan</button>') + '</td></tr>';
  }).join('');

  return '<div class="chips">' + per + '</div>' +
    '<div class="grid kpi-grid" style="margin-bottom:16px">' +
    '<div class="kpi accent"><div class="label">Omzet</div><div class="value">' + rp(d.omzet) + '</div>' +
    '<div class="sub">' + d.ps.length + ' pesanan</div></div>' +
    '<div class="kpi"><div class="label">HPP</div><div class="value">' + rp(d.hpp) + '</div>' +
    '<div class="sub">' + (d.omzet ? Math.round(d.hpp / d.omzet * 100) : 0) + '% dari omzet</div></div>' +
    '<div class="kpi"><div class="label">Laba kotor</div><div class="value">' + rp(d.omzet - d.hpp) + '</div>' +
    '<div class="sub">' + (d.omzet ? Math.round((d.omzet - d.hpp) / d.omzet * 100) : 0) + '% margin</div></div>' +
    '<div class="kpi"><div class="label">Item terjual</div><div class="value">' + d.qty + '</div>' +
    '<div class="sub">porsi</div></div></div>' +
    '<div class="cols"><div class="grid" style="gap:16px">' +
    '<div class="card"><div class="card-head"><h3>Menu terlaris</h3><span class="small muted">periode ini</span></div>' + topHtml + '</div>' +
    '<div class="card"><div class="card-head"><h3>Riwayat pesanan</h3><span class="small muted">20 terakhir</span></div>' +
    '<div style="overflow-x:auto"><table class="tbl"><thead><tr><th>Kode</th><th>Item</th><th class="num">Total</th>' +
    '<th class="num">Laba</th><th></th></tr></thead><tbody>' +
    (riwayat || '<tr><td colspan="5"><div class="empty">Belum ada pesanan.</div></td></tr>') +
    '</tbody></table></div></div></div>' +
    '<div class="grid" style="gap:16px">' +
    '<div class="card"><div class="card-head"><h3>Bahan terpakai</h3></div>' + pakaiHtml + '</div>' +
    '<div class="card"><div class="card-head"><h3>Stok kritis</h3></div>' + kritisHtml + '</div></div></div>';
}

/* ---------------- SETELAN ---------------- */
function viewSetelan() {
  var isSB = state.mode === 'supabase';
  return '<div class="grid" style="grid-template-columns:1fr 1fr;gap:16px">' +
    '<div class="card"><div class="card-head"><h3>Koneksi data</h3></div><div class="card-pad">' +
    '<div class="between" style="margin-bottom:10px"><span class="small muted">Mode</span>' +
    '<span class="tag ' + (isSB ? 'ok' : 'warn') + '">' + (isSB ? 'Supabase (server)' : 'Demo (browser)') + '</span></div>' +
    (isSB ? '<div class="small" style="word-break:break-all"><b>Project URL</b><br>' + esc(SB_URL) +
      '<br><br><b>Login</b><br>' + esc(state.session && state.session.user ? state.session.user.email : '-') + '</div>' :
      '<div class="small muted">Belum tersambung ke Supabase. Isi <code>assets/config.js</code> dengan Project URL dan anon key, lalu muat ulang halaman.</div>') +
    '</div></div>' +
    '<div class="card"><div class="card-head"><h3>Backup data</h3></div><div class="card-pad">' +
    '<p class="small muted" style="margin-top:0">Unduh semua data (bahan, menu, resep, pesanan, mutasi) ke satu file JSON.</p>' +
    '<div class="row"><button class="btn btn-ghost btn-sm" id="btn-export">Unduh backup</button>' +
    '<label class="btn btn-ghost btn-sm" style="cursor:pointer">Impor backup<input type="file" id="file-import" accept="application/json" hidden></label></div>' +
    '</div></div>' +
    '<div class="card"><div class="card-head"><h3>Data awal</h3></div><div class="card-pad">' +
    '<div class="between small" style="margin-bottom:6px"><span class="muted">Bahan</span><b>' + state.data.bahan.length + '</b></div>' +
    '<div class="between small" style="margin-bottom:6px"><span class="muted">Menu</span><b>' + state.data.menu.length + '</b></div>' +
    '<div class="between small" style="margin-bottom:12px"><span class="muted">Baris resep</span><b>' + state.data.resep.length + '</b></div>' +
    (isSB ? '<div class="small muted">Data awal diisi lewat file <code>supabase/seed.sql</code>.</div>' :
      '<button class="btn btn-danger btn-sm" id="btn-reset">Reset data demo</button>') +
    '</div></div>' +
    '<div class="card"><div class="card-head"><h3>Catatan data</h3></div><div class="card-pad small muted" style="line-height:1.6">' +
    'Sumber: file <b>COST GUSTOO COFFE. 2026.xlsx</b> (tab PRICE, RECIPE COFFEE, COFFEE COST, SISTEM MAJO).<br>' +
    'Harga bahan = harga per kemasan dari file, dibagi isi kemasan.<br>' +
    'HPP memakai harga bahan di file dan belum termasuk garnish/susut 10%.<br>' +
    'Resep <b>KLEPON</b> disusun dari tab RECIPE COFFEE karena belum ada di tab COFFEE COST.<br>' +
    'Resep <b>TANGARINE</b> di file sumber memakai bahan PINEAPLE, perlu dicek ke dapur.<br>' +
    'Stok awal semua bahan 0, isi lewat tombol Masuk / Koreksi di halaman Stok.' +
    '</div></div></div>' +
    '<div class="card" style="margin-top:16px"><div class="card-head"><h3>Cara pakai</h3></div><div class="card-pad small" style="line-height:1.8">' +
    '<b>1.</b> Stok → tombol <b>Masuk</b> setiap kali belanja bahan (isi jumlah + harga kemasan).<br>' +
    '<b>2.</b> Kasir → klik menu sesuai pesanan, lalu <b>Simpan pesanan</b>. Stok bahan otomatis berkurang sesuai resep.<br>' +
    '<b>3.</b> Stok → tombol <b>Koreksi</b> untuk opname (samakan dengan hitungan fisik).<br>' +
    '<b>4.</b> Laporan → omzet, HPP, laba kotor, bahan terpakai, stok kritis.' +
    '</div></div>';
}

/* ---------------- MODAL ---------------- */
function openModal(title, bodyHtml, footHtml) {
  $('#modal-root').innerHTML = '<div class="modal-backdrop" id="mb"><div class="modal">' +
    '<div class="modal-head"><h3>' + esc(title) + '</h3><button class="x-btn" id="mx">×</button></div>' +
    '<div class="modal-body">' + bodyHtml + '</div>' +
    '<div class="modal-foot">' + (footHtml || '') + '</div></div></div>';
  $('#mx').addEventListener('click', closeModal);
  $('#mb').addEventListener('click', function (e) { if (e.target.id === 'mb') closeModal(); });
  return $('#modal-root').firstChild;
}
function closeModal() { $('#modal-root').innerHTML = ''; }

function modalMasuk(b) {
  openModal('Stok masuk — ' + b.nama,
    '<div class="field"><label>Jumlah masuk (' + esc(b.satuan) + ')</label>' +
    '<input type="number" id="m-qty" step="any" min="0" placeholder="misal ' + nf(b.isi_kemasan) + '">' +
    '<span class="hint">1 kemasan = ' + nf(b.isi_kemasan) + ' ' + esc(b.satuan) + '</span></div>' +
    '<div class="field"><label>Harga per kemasan (opsional)</label>' +
    '<input type="number" id="m-harga" step="any" min="0" value="' + Number(b.harga_beli) + '">' +
    '<span class="hint">Ubah kalau harga beli berubah, HPP menu ikut menyesuaikan.</span></div>' +
    '<div class="field"><label>Catatan</label><input id="m-cat" placeholder="misal beli di Supplier X"></div>',
    '<button class="btn btn-ghost" id="m-cancel">Batal</button><button class="btn btn-primary" id="m-save">Simpan</button>');
  $('#m-cancel').addEventListener('click', closeModal);
  $('#m-save').addEventListener('click', async function () {
    var qty = Number($('#m-qty').value);
    if (!qty || qty <= 0) return toast('Jumlah belum diisi', true);
    var harga = Number($('#m-harga').value) || null;
    try {
      await API.tambahStok(b.id, qty, harga, $('#m-cat').value || 'Pembelian');
      closeModal(); await API.load(); render();
      toast('Stok ' + b.nama + ' ditambah ' + nf(qty) + ' ' + b.satuan);
    } catch (e) { toast('Gagal: ' + e.message, true); }
  });
}

function modalKoreksi(b) {
  openModal('Koreksi stok — ' + b.nama,
    '<div class="field"><label>Stok hasil hitung fisik (' + esc(b.satuan) + ')</label>' +
    '<input type="number" id="m-stok" step="any" min="0" value="' + Number(b.stok) + '">' +
    '<span class="hint">Stok sekarang tercatat ' + nf(b.stok) + ' ' + esc(b.satuan) + '</span></div>' +
    '<div class="field"><label>Catatan</label><input id="m-cat" placeholder="misal opname akhir bulan"></div>',
    '<button class="btn btn-ghost" id="m-cancel">Batal</button><button class="btn btn-primary" id="m-save">Simpan</button>');
  $('#m-cancel').addEventListener('click', closeModal);
  $('#m-save').addEventListener('click', async function () {
    var v = Number($('#m-stok').value);
    if (isNaN(v) || v < 0) return toast('Angka stok tidak valid', true);
    try {
      await API.koreksiStok(b.id, v, $('#m-cat').value || 'Koreksi stok opname');
      closeModal(); await API.load(); render();
      toast('Stok ' + b.nama + ' dikoreksi ke ' + nf(v) + ' ' + b.satuan);
    } catch (e) { toast('Gagal: ' + e.message, true); }
  });
}

function modalResep(m) {
  var rows = resepOf(m.id).map(function (r) { return { bahan_id: r.bahan_id, qty: Number(r.qty) }; });
  if (!rows.length) rows = [{ bahan_id: state.data.bahan[0] ? state.data.bahan[0].id : '', qty: 0 }];
  function rowHtml(r, i) {
    var opts = state.data.bahan.slice().sort(function (a, b) { return a.nama.localeCompare(b.nama); })
      .map(function (b) {
        return '<option value="' + esc(b.id) + '"' + (b.id === r.bahan_id ? ' selected' : '') + '>' + esc(b.nama) + '</option>';
      }).join('');
    var b = bahanById(r.bahan_id);
    return '<div class="row" style="margin-bottom:8px" data-row="' + i + '">' +
      '<select class="r-bahan" style="flex:2;border:1px solid var(--line-2);border-radius:10px;padding:8px;background:#FFFDFA">' + opts + '</select>' +
      '<input class="r-qty" type="number" step="any" min="0" value="' + r.qty + '" style="width:78px;border:1px solid var(--line-2);border-radius:10px;padding:8px">' +
      '<span class="small muted" style="width:34px">' + (b ? esc(b.satuan) : '') + '</span>' +
      '<button class="x-btn r-del" data-del="' + i + '">×</button></div>';
  }
  var body = '<div class="field"><label>Harga jual</label><input type="number" id="r-harga" step="any" value="' + Number(m.harga_jual) + '"></div>' +
    '<div style="font-size:12.5px;font-weight:600;color:var(--ink-2);margin:10px 0 6px">Bahan per 1 porsi</div>' +
    '<div id="r-rows">' + rows.map(rowHtml).join('') + '</div>' +
    '<button class="btn btn-ghost btn-sm" id="r-add">+ Tambah bahan</button>' +
    '<div class="small muted" id="r-hpp" style="margin-top:12px"></div>';
  openModal('Resep — ' + m.nama, body,
    '<button class="btn btn-ghost" id="m-cancel">Batal</button><button class="btn btn-primary" id="m-save">Simpan</button>');

  function collect() {
    var out = [];
    Array.prototype.forEach.call(document.querySelectorAll('#r-rows [data-row]'), function (row) {
      var bid = row.querySelector('.r-bahan').value;
      var q = Number(row.querySelector('.r-qty').value);
      if (bid && q > 0) out.push({ bahan_id: bid, qty: q });
    });
    return out;
  }
  function refreshHpp() {
    var h = collect().reduce(function (s, r) {
      var b = bahanById(r.bahan_id);
      return s + (b ? hargaSatuan(b) * r.qty : 0);
    }, 0);
    $('#r-hpp').textContent = 'HPP sekarang: ' + rp(h) + ' per porsi';
  }
  refreshHpp();
  $('#r-add').addEventListener('click', function () {
    rows.push({ bahan_id: state.data.bahan[0] ? state.data.bahan[0].id : '', qty: 0 });
    $('#r-rows').innerHTML = rows.map(rowHtml).join('');
    bindRows();
  });
  function bindRows() {
    Array.prototype.forEach.call(document.querySelectorAll('#r-rows .r-del'), function (btn) {
      btn.onclick = function () {
        var i = Number(btn.getAttribute('data-del'));
        rows.splice(i, 1);
        $('#r-rows').innerHTML = rows.map(rowHtml).join('');
        bindRows(); refreshHpp();
      };
    });
    Array.prototype.forEach.call(document.querySelectorAll('#r-rows .r-qty, #r-rows .r-bahan'), function (el) {
      el.oninput = refreshHpp; el.onchange = refreshHpp;
    });
  }
  bindRows();
  $('#m-cancel').addEventListener('click', closeModal);
  $('#m-save').addEventListener('click', async function () {
    try {
      await API.simpanMenu({ id: m.id, nama: m.nama, kategori: m.kategori, harga_jual: Number($('#r-harga').value) || 0, aktif: true, urutan: m.urutan });
      await API.simpanResep(m.id, collect());
      closeModal(); await API.load(); render();
      toast('Resep ' + m.nama + ' disimpan');
    } catch (e) { toast('Gagal: ' + e.message, true); }
  });
}

function modalBahanBaru() {
  openModal('Bahan baru',
    '<div class="field"><label>Nama bahan</label><input id="b-nama" placeholder="misal FRESH MILK GREENFIELD"></div>' +
    '<div class="field"><label>Satuan</label><select id="b-satuan"><option>GR</option><option>ML</option><option>PCS</option></select></div>' +
    '<div class="field"><label>Harga per kemasan</label><input type="number" id="b-harga" step="any" min="0" value="0"></div>' +
    '<div class="field"><label>Isi kemasan (dalam satuan)</label><input type="number" id="b-isi" step="any" min="1" value="1000"></div>' +
    '<div class="field"><label>Stok minimum</label><input type="number" id="b-min" step="any" min="0" value="0"></div>',
    '<button class="btn btn-ghost" id="m-cancel">Batal</button><button class="btn btn-primary" id="m-save">Simpan</button>');
  $('#m-cancel').addEventListener('click', closeModal);
  $('#m-save').addEventListener('click', async function () {
    var nama = $('#b-nama').value.trim();
    if (!nama) return toast('Nama bahan belum diisi', true);
    try {
      await API.simpanBahan({
        nama: nama, satuan: $('#b-satuan').value, harga_beli: Number($('#b-harga').value) || 0,
        isi_kemasan: Number($('#b-isi').value) || 1, stok: 0, stok_min: Number($('#b-min').value) || 0, aktif: true
      });
      closeModal(); await API.load(); render(); toast('Bahan ditambahkan');
    } catch (e) { toast('Gagal: ' + e.message, true); }
  });
}

/* ---------------- BINDINGS ---------------- */
function bindView() {
  if (state.tab === 'kasir') bindKasir();
  else if (state.tab === 'stok') bindStok();
  else if (state.tab === 'menu') bindMenu();
  else if (state.tab === 'laporan') bindLaporan();
  else bindSetelan();
}

function bindCart() {
  Array.prototype.forEach.call(document.querySelectorAll('[data-inc]'), function (b) {
    b.onclick = function (e) { e.stopPropagation(); setQty(b.getAttribute('data-inc'), 1); };
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-dec]'), function (b) {
    b.onclick = function (e) { e.stopPropagation(); setQty(b.getAttribute('data-dec'), -1); };
  });
  var s = $('#btn-simpan');
  if (s) s.onclick = simpanPesanan;
}

function bindKasir() {
  Array.prototype.forEach.call(document.querySelectorAll('[data-kat]'), function (b) {
    b.onclick = function () { state.kat = b.getAttribute('data-kat'); render(); };
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-add]'), function (b) {
    b.onclick = function () { addToCart(b.getAttribute('data-add')); };
  });
  var t = $('#cart-toggle');
  if (t) t.onclick = function () {
    state.cartOpen = !state.cartOpen;
    var box = $('#cart-box');
    if (box) box.classList.toggle('open', state.cartOpen);
  };
  bindCart();
}

async function simpanPesanan() {
  if (!state.cart.length) return;
  var btn = $('#btn-simpan');
  if (btn) { btn.disabled = true; btn.textContent = 'Menyimpan...'; }
  var lines = state.cart.map(function (l) {
    return { menu_id: l.menu_id, nama: l.nama, qty: l.qty, harga: l.harga, hpp: l.hpp };
  });
  try {
    await API.simpanPesanan(lines, null);
    state.cart = [];
    state.cartOpen = false;
    await API.load();
    render();
    toast('Pesanan tersimpan. Stok bahan sudah dipotong.');
  } catch (e) {
    toast('Gagal menyimpan: ' + e.message, true);
    if (btn) { btn.disabled = false; btn.textContent = 'Simpan pesanan'; }
  }
}

function bindStok() {
  var q = $('#q-stok');
  if (q) q.oninput = function () {
    state.q = q.value;
    var list = $('#stok-list');
    if (list) list.innerHTML = stokListHtml();
    bindStokButtons();
  };
  Array.prototype.forEach.call(document.querySelectorAll('[data-filter]'), function (b) {
    b.onclick = function () {
      state.filterStok = b.getAttribute('data-filter');
      render();
    };
  });
  var nb = $('#btn-bahan-baru');
  if (nb) nb.onclick = modalBahanBaru;
  bindStokButtons();
}

function bindStokButtons() {
  Array.prototype.forEach.call(document.querySelectorAll('[data-masuk]'), function (b) {
    b.onclick = function () { modalMasuk(bahanById(b.getAttribute('data-masuk'))); };
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-koreksi]'), function (b) {
    b.onclick = function () { modalKoreksi(bahanById(b.getAttribute('data-koreksi'))); };
  });
}

function bindMenu() {
  Array.prototype.forEach.call(document.querySelectorAll('[data-resep]'), function (b) {
    b.onclick = function () { modalResep(menuById(b.getAttribute('data-resep'))); };
  });
  var nb = $('#btn-menu-baru');
  if (nb) nb.onclick = function () {
    openModal('Menu baru',
      '<div class="field"><label>Nama menu</label><input id="mn-nama"></div>' +
      '<div class="field"><label>Kategori</label><input id="mn-kat" placeholder="misal FRAPPE" value="FRAPPE"></div>' +
      '<div class="field"><label>Harga jual</label><input type="number" id="mn-harga" step="any" min="0" value="0"></div>',
      '<button class="btn btn-ghost" id="m-cancel">Batal</button><button class="btn btn-primary" id="m-save">Simpan</button>');
    $('#m-cancel').onclick = closeModal;
    $('#m-save').onclick = async function () {
      var nama = $('#mn-nama').value.trim();
      if (!nama) return toast('Nama menu belum diisi', true);
      try {
        await API.simpanMenu({ nama: nama, kategori: ($('#mn-kat').value || 'LAINNYA').toUpperCase(), harga_jual: Number($('#mn-harga').value) || 0, aktif: true, urutan: state.data.menu.length });
        closeModal(); await API.load(); render(); toast('Menu ditambahkan');
      } catch (e) { toast('Gagal: ' + e.message, true); }
    };
  };
}

function bindLaporan() {
  Array.prototype.forEach.call(document.querySelectorAll('[data-periode]'), function (b) {
    b.onclick = function () { state.period = b.getAttribute('data-periode'); render(); };
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-batal]'), function (b) {
    b.onclick = function () {
      var id = b.getAttribute('data-batal');
      var p = state.data.pesanan.filter(function (x) { return x.id === id; })[0];
      openModal('Batalkan pesanan?',
        '<p class="small" style="margin:0 0 6px">Pesanan <b>' + esc(p ? p.kode : '') + '</b> akan dibatalkan dan stok bahan dikembalikan seperti sebelum pesanan.</p>',
        '<button class="btn btn-ghost" id="m-cancel">Tidak</button><button class="btn btn-primary" id="m-save">Ya, batalkan</button>');
      $('#m-cancel').onclick = closeModal;
      $('#m-save').onclick = async function () {
        try {
          await API.batalkanPesanan(id);
          closeModal(); await API.load(); render(); toast('Pesanan dibatalkan, stok dikembalikan');
        } catch (e) { toast('Gagal: ' + e.message, true); }
      };
    };
  });
}

function bindSetelan() {
  var ex = $('#btn-export');
  if (ex) ex.onclick = function () {
    var blob = new Blob([JSON.stringify({ versi: 1, waktu: new Date().toISOString(), data: state.data }, null, 1)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'backup-gustoo-' + new Date().toISOString().slice(0, 10) + '.json';
    a.click();
    toast('Backup diunduh');
  };
  var fi = $('#file-import');
  if (fi) fi.onchange = function () {
    var f = fi.files[0];
    if (!f) return;
    if (state.mode !== 'demo') { toast('Impor backup hanya tersedia di mode demo', true); return; }
    var rd = new FileReader();
    rd.onload = function () {
      try {
        var j = JSON.parse(rd.result);
        var d = j.data || j;
        localStorage.setItem(LS_KEY, JSON.stringify({
          bahan: d.bahan || [], menu: d.menu || [], resep: d.resep || [],
          pesanan: d.pesanan || [], items: d.items || [], mutasi: d.mutasi || []
        }));
        API.load().then(function () { render(); toast('Backup dipulihkan'); });
      } catch (e) { toast('File backup tidak valid', true); }
    };
    rd.readAsText(f);
  };
  var rs = $('#btn-reset');
  if (rs) rs.onclick = function () {
    openModal('Reset data demo?', '<p class="small" style="margin:0">Semua data di browser ini dihapus dan dikembalikan ke data awal.</p>',
      '<button class="btn btn-ghost" id="m-cancel">Tidak</button><button class="btn btn-primary" id="m-save">Ya, reset</button>');
    $('#m-cancel').onclick = closeModal;
    $('#m-save').onclick = function () {
      Demo.reset();
      API.load().then(function () { closeModal(); render(); toast('Data demo direset'); });
    };
  };
}

/* ---------------- BOOT ---------------- */
async function boot() {
  var lo = $('#btn-logout');
  if (lo) lo.onclick = async function () {
    try { await SB.logout(); } catch (e) {}
    state.session = null;
    gateLogin();
  };
  var pill = $('#pill-low');
  if (pill) pill.onclick = function () { state.tab = 'stok'; state.filterStok = 'menipis'; render(); };

  if (state.mode === 'supabase') {
    try {
      await SB.init();
    } catch (e) {
      state.mode = 'demo';
      showGate('<h2>Gagal memuat database</h2><p>' + esc(e.message) + '</p>' +
        '<button class="btn btn-primary btn-block" id="btn-demo">Lanjut mode demo</button>');
      $('#btn-demo').onclick = function () { startApp(); };
      return;
    }
    if (state.session) startApp();
    else gateLogin();
  } else {
    if (/[?&]demo=1/.test(location.search)) { startApp(); return; }
    gateDemo();
  }
}

document.addEventListener('DOMContentLoaded', boot);

})();
