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
      alias: db.alias || [],
      majoo: db.majoo || { base_url: '', api_key: '', aktif: false, last_sync: null },
      pesanan: db.pesanan.slice().sort(function (a, b) { return new Date(b.waktu) - new Date(a.waktu); }),
      items: db.items, mutasi: db.mutasi.slice().sort(function (a, b) { return new Date(b.waktu) - new Date(a.waktu); })
    };
  },
  simpanPesananImpor: function (lines, waktu, kode, catatan, meta) {
    var db = this.read();
    var t = waktu || new Date().toISOString();
    meta = meta || {};
    var p = { id: uid(), kode: kode || ('IMP-' + t.slice(2, 10).replace(/-/g, '')), waktu: t, total: 0, hpp: 0, catatan: catatan || null, status: 'selesai',
      metode_bayar: meta.metode || null, jenis_order: meta.jenis || null, status_bayar: meta.status || null };
    lines.forEach(function (l) {
      p.total += Number(l.harga) * Number(l.qty);
      p.hpp += Number(l.hpp) * Number(l.qty);
      db.items.push({
        id: uid(), pesanan_id: p.id, menu_id: l.menu_id, nama_menu: l.nama,
        qty: Number(l.qty), harga_satuan: Number(l.harga), hpp_satuan: Number(l.hpp)
      });
      db.resep.filter(function (r) { return r.menu_id === l.menu_id; }).forEach(function (r) {
        var b = db.bahan.filter(function (x) { return x.id === r.bahan_id; })[0];
        if (!b) return;
        var pakai = Number(r.qty) * Number(l.qty);
        b.stok = Number(b.stok) - pakai;
        db.mutasi.push({
          id: uid(), bahan_id: b.id, waktu: t, tipe: 'keluar', qty: pakai,
          harga_satuan: hargaSatuan(b), ref_id: p.id, catatan: 'Impor penjualan'
        });
      });
    });
    db.pesanan.push(p);
    this.write(db);
    return p;
  },
  simpanAlias: function (alias, menuId) {
    var db = this.read();
    db.alias = db.alias || [];
    var key = String(alias).trim();
    db.alias = db.alias.filter(function (a) { return a.alias.toLowerCase() !== key.toLowerCase(); });
    if (menuId) db.alias.push({ id: uid(), alias: key, menu_id: menuId });
    this.write(db);
  },
  simpanMajoo: function (s) {
    var db = this.read();
    db.majoo = Object.assign({ base_url: '', api_key: '', aktif: false, last_sync: null }, db.majoo || {}, s);
    this.write(db);
  },
  catatImpor: function (row) {
    var db = this.read();
    db.impor = db.impor || [];
    db.impor.push(Object.assign({ id: uid(), waktu: new Date().toISOString() }, row));
    this.write(db);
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
      SB.q('mutasi_stok', '*', 'waktu', 2000),
      SB.q('menu_alias'),
      SB.q('majoo_settings')
    ]);
    res.forEach(function (r, i) { if (r.error && i < 6) throw new Error(r.error.message); });
    return {
      bahan: res[0].data, menu: res[1].data, resep: res[2].data,
      pesanan: res[3].data, items: res[4].data, mutasi: res[5].data,
      alias: (res[6] && res[6].data) || [],
      majoo: (res[7] && res[7].data && res[7].data[0]) || { base_url: '', api_key: '', aktif: false, last_sync: null }
    };
  },
  simpanPesananImpor: async function (items, waktu, kode, catatan, meta) {
    meta = meta || {};
    var r = await state.sb.rpc('catat_pesanan_impor', {
      p_items: items, p_waktu: waktu, p_kode: kode || null, p_catatan: catatan || null,
      p_metode: meta.metode || null, p_jenis: meta.jenis || null, p_status: meta.status || null
    });
    if (r.error) throw new Error(r.error.message);
    return r.data;
  },
  simpanAlias: async function (alias, menuId) {
    var key = String(alias).trim();
    await state.sb.from('menu_alias').delete().ilike('alias', key);
    if (menuId) {
      var r = await state.sb.from('menu_alias').insert({ alias: key, menu_id: menuId });
      if (r.error) throw new Error(r.error.message);
    }
  },
  simpanMajoo: async function (s) {
    var r = await state.sb.from('majoo_settings').upsert(Object.assign({ id: 1, updated_at: new Date().toISOString() }, s));
    if (r.error) throw new Error(r.error.message);
  },
  catatImpor: async function (row) {
    var r = await state.sb.from('impor_batch').insert(row);
    if (r.error) throw new Error(r.error.message);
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
  },
  simpanPesananImpor: function (items, waktu, kode, catatan, meta) {
    return state.mode === 'supabase'
      ? SB.simpanPesananImpor(items, waktu, kode, catatan, meta)
      : Demo.simpanPesananImpor(items, waktu, kode, catatan, meta);
  },
  simpanAlias: function (alias, menuId) {
    return state.mode === 'supabase' ? SB.simpanAlias(alias, menuId) : Demo.simpanAlias(alias, menuId);
  },
  simpanMajoo: function (s) {
    return state.mode === 'supabase' ? SB.simpanMajoo(s) : Demo.simpanMajoo(s);
  },
  catatImpor: function (row) {
    return state.mode === 'supabase' ? SB.catatImpor(row) : Demo.catatImpor(row);
  }
};

/* ---------------- gate (login / setup) ---------------- */
var ICONS = {
  kasir: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 10h18l-1.5 9.5a2 2 0 0 1-2 1.7H6.5a2 2 0 0 1-2-1.7L3 10Z"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
  stok: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3.5 8 12 4l8.5 4v8L12 20l-8.5-4V8Z"/><path d="M3.5 8 12 12l8.5-4M12 12v8"/></svg>',
  menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M5 4h14v16l-7-4-7 4V4Z"/><path d="M9 9h6M9 13h4"/></svg>',
  laporan: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 20V6M4 20h16"/><path d="M8 16v-4M12.5 16V8M17 16v-6"/></svg>',
  impor: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 15V4M8 11l4 4 4-4"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/></svg>',
  setelan: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2 2 2 0 1 1-4 0 1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 15a2 2 0 1 1 0-4 1.7 1.7 0 0 0 1.4-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 10 4a2 2 0 1 1 4 0 1.7 1.7 0 0 0 2.9 1.4l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1A1.7 1.7 0 0 0 21 11a2 2 0 1 1 0 4Z"/></svg>'
};
var TABS = [
  { id: 'kasir', label: 'Kasir', title: 'Kasir', sub: 'Pilih menu, stok bahan otomatis berkurang' },
  { id: 'stok', label: 'Stok', title: 'Stok Bahan', sub: 'Stok, pembelian masuk, dan koreksi opname' },
  { id: 'menu', label: 'Menu', title: 'Menu & Resep', sub: 'HPP dan komposisi tiap menu' },
  { id: 'laporan', label: 'Laporan', title: 'Laporan', sub: 'Penjualan, pemakaian bahan, stok kritis' },
  { id: 'impor', label: 'Impor', title: 'Impor Penjualan', sub: 'Tarik penjualan dari ekspor Majoo, stok ikut terpotong' },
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
  else if (state.tab === 'impor') v.innerHTML = viewImpor();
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
function ketCatatan(m) {
  /* "Resep belum diisi" sudah tampil sebagai label; yang ditampilkan di sini hanya catatan tambahannya */
  var k = String(m.keterangan || '');
  if (resepOf(m.id).length === 0) k = k.replace(/^Resep belum diisi\.?\s*/i, '');
  return k.trim();
}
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
        var nResep = resepOf(m.id).length;
        return '<button class="menu-card" data-resep="' + esc(m.id) + '">' +
          '<div class="mname">' + esc(m.nama) + '</div>' +
          '<div class="mprice">' + rp(m.harga_jual) + '</div>' +
          (nResep
            ? '<div class="mmeta">HPP ' + rp(hpp) + ' · margin ' + pct + '%</div>' +
              '<div class="mmeta">' + nResep + ' bahan</div>'
            : '<div class="mmeta"><span class="tag warn">Resep belum diisi</span></div>' +
              '<div class="mmeta">Stok belum terpotong</div>') +
          (ketCatatan(m) ? '<div class="mmeta">' + esc(ketCatatan(m)) + '</div>' : '') +
          '</button>';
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
    var info = [];
    if (p.metode_bayar) info.push(p.metode_bayar);
    if (p.jenis_order) info.push(p.jenis_order);
    if (p.status_bayar) info.push(p.status_bayar);
    return '<tr><td><div style="font-weight:600">' + esc(p.kode) + '</div>' +
      '<div class="small muted">' + fmtWaktu(p.waktu) + '</div>' +
      (info.length ? '<div class="small muted">' + esc(info.join(' · ')) + '</div>' : '') + '</td>' +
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
    '<div class="card" style="margin-top:16px"><div class="card-head"><h3>Integrasi Majoo Open API</h3>' +
    '<span class="tag ' + ((state.data.majoo && state.data.majoo.aktif) ? 'ok' : 'neutral') + '">' + ((state.data.majoo && state.data.majoo.aktif) ? 'Aktif' : 'Belum aktif') + '</span></div><div class="card-pad">' +
    '<div class="grid" style="grid-template-columns:1fr 1fr">' +
    '<div class="field"><label>Base URL</label><input id="mj-url" placeholder="https://..." value="' + esc((state.data.majoo && state.data.majoo.base_url) || '') + '"></div>' +
    '<div class="field"><label>API key</label><input id="mj-key" type="password" placeholder="belum diisi" value="' + esc((state.data.majoo && state.data.majoo.api_key) || '') + '"></div>' +
    '</div>' +
    '<div class="row" style="gap:14px;flex-wrap:wrap"><label class="small"><input type="checkbox" id="mj-aktif"' + ((state.data.majoo && state.data.majoo.aktif) ? ' checked' : '') + '> Aktifkan penarikan otomatis</label>' +
    '<button class="btn btn-ghost btn-sm" id="mj-save">Simpan</button>' +
    '<button class="btn btn-ghost btn-sm" id="mj-tarik">Tarik transaksi</button></div>' +
    '<div class="small muted" style="margin-top:10px;line-height:1.6">Kredensial disimpan di tabel <code>majoo_settings</code> (hanya bisa dibaca user yang login). Endpoint dan bentuk respons masih menunggu dokumentasi resmi Majoo, jadi penarikan otomatis belum dipakai sampai akses API disetujui. Selama itu, impor lewat file ekspor di tab <b>Impor</b> tetap jalan.</div>' +
    '</div></div>' +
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
  else if (state.tab === 'impor') bindImpor();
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
  var mjs = $('#mj-save');
  if (mjs) mjs.onclick = async function () {
    try {
      await API.simpanMajoo({
        base_url: ($('#mj-url').value || '').trim(),
        api_key: ($('#mj-key').value || '').trim(),
        aktif: !!($('#mj-aktif') && $('#mj-aktif').checked)
      });
      await API.load();
      render();
      toast('Setelan Majoo disimpan');
    } catch (e) { toast('Gagal menyimpan: ' + e.message, true); }
  };
  var mjt = $('#mj-tarik');
  if (mjt) mjt.onclick = tarikTransaksiMajoo;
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

/* ---------------- IMPOR PENJUALAN (MAJOO) ---------------- */
var SKIP = '__lewati__';   /* penanda: produk tidak ada di menu, stok tidak dipotong */
var IMP = {
  file: null, header: [], rows: [],
  map: { nama: -1, qty: -1, tanggal: -1, harga: -1, nota: -1, metode: -1, status: -1, jenis: -1 },
  tanggalManual: '', produk: [], total: 0, busy: false
};

function normNama(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
function lev(a, b) {
  a = a || ''; b = b || '';
  var m = a.length, n = b.length, i, j, prev = [], cur = [];
  if (!m) return n; if (!n) return m;
  for (j = 0; j <= n; j++) prev[j] = j;
  for (i = 1; i <= m; i++) {
    cur = [i];
    for (j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}
function mirip(a, b) {
  var s = 1 - lev(a, b) / Math.max(a.length, b.length, 1);
  var ta = a.split(' '), tb = b.split(' ');
  var sama = ta.filter(function (t) { return tb.indexOf(t) >= 0; }).length;
  var token = sama / Math.max(ta.length, tb.length, 1);
  return Math.max(s, token * 0.95);
}

/* --- parser CSV --- */
function parseCSV(text) {
  text = text.replace(/^\uFEFF/, '');
  var firstLine = text.split(/\r?\n/)[0] || '';
  var delim = ',';
  [[';', (firstLine.match(/;/g) || []).length], ['\t', (firstLine.match(/\t/g) || []).length], [',', (firstLine.match(/,/g) || []).length]]
    .forEach(function (p) { if (p[1] > (firstLine.split(delim).length - 1)) delim = p[0]; });
  var rows = [], row = [], cur = '', q = false;
  for (var i = 0; i < text.length; i++) {
    var c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') { q = false; }
      else cur += c;
    } else {
      if (c === '"') q = true;
      else if (c === delim) { row.push(cur); cur = ''; }
      else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
      else if (c === '\r') { }
      else cur += c;
    }
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows.filter(function (r) { return r.some(function (c) { return String(c).trim() !== ''; }); });
}

/* --- deteksi header & kolom --- */
function pilihHeader(rows) {
  /* ekspor Majoo menaruh ringkasan laporan di atas tabel, jadi header tabel
     bisa jauh dari baris pertama. Cari baris yang paling mirip header. */
  var pola = ['no transaksi', 'waktu', 'nama produk', 'nama menu', 'produk', 'quantity',
    'qty', 'jumlah', 'harga', 'sub total', 'subtotal', 'kategori', 'metode', 'status'];
  var best = 0, bestSkor = -1;
  for (var i = 0; i < Math.min(rows.length, 60); i++) {
    var teks = 0, kena = 0;
    (rows[i] || []).forEach(function (c) {
      var t = String(c == null ? '' : c).trim();
      if (!t || !isNaN(Number(t))) return;
      teks++;
      var n = t.toLowerCase();
      if (pola.some(function (q) { return n.indexOf(q) >= 0; })) kena++;
    });
    var skor = kena * 10 + Math.min(teks, 8);
    if (skor > bestSkor) { bestSkor = skor; best = i; }
  }
  return best;
}
function deteksiKolom(header) {
  var map = { nama: -1, qty: -1, tanggal: -1, harga: -1, nota: -1, metode: -1, status: -1, jenis: -1 };
  var pola = {
    nama: ['nama produk', 'nama menu', 'produk', 'product', 'menu', 'item', 'nama'],
    qty: ['qty', 'quantity', 'jumlah', 'terjual', 'jml', 'kuantitas'],
    tanggal: ['tanggal', 'tgl', 'date', 'waktu', 'jam'],
    harga: ['harga jual', 'harga', 'price', 'total', 'subtotal', 'penjualan', 'omzet', 'amount'],
    nota: ['no transaksi', 'nomor transaksi', 'no struk', 'invoice', 'receipt', 'nota', 'order', 'kode'],
    metode: ['metode pembayaran', 'metode bayar', 'metode', 'payment method', 'tipe bayar'],
    status: ['status pembayaran', 'status bayar', 'status'],
    jenis: ['jenis order', 'jenis pesanan', 'tipe order', 'order type', 'jenis transaksi']
  };
  header.forEach(function (h, i) {
    var t = normNama(h);
    Object.keys(pola).forEach(function (k) {
      if (map[k] >= 0) return;
      if (pola[k].some(function (p) { return t.indexOf(p) >= 0; })) map[k] = i;
    });
  });
  return map;
}

/* --- cocokkan nama produk ke menu --- */
function cocokkanProduk() {
  var menus = state.data.menu.filter(function (m) { return m.aktif !== false; });
  var alias = state.data.alias || [];
  var mapNama = {}, mapAlias = {};
  menus.forEach(function (m) { mapNama[normNama(m.nama)] = m; });
  alias.forEach(function (a) { mapAlias[normNama(a.alias)] = a.menu_id; });

  var hasil = [];
  IMP.rows.forEach(function (r, idx) {
    var raw = String(r[IMP.map.nama] == null ? '' : r[IMP.map.nama]).trim();
    if (!raw) return;
    var key = normNama(raw);
    if (hasil.some(function (h) { return h.key === key; })) return;
    var qty = 0;
    IMP.rows.forEach(function (rr) {
      if (normNama(String(rr[IMP.map.nama] || '')) !== key) return;
      var v = Number(String(rr[IMP.map.qty] || '0').replace(/[^0-9.,-]/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.'));
      if (!isNaN(v)) qty += v;
    });
    var item = { key: key, nama: raw, qty: qty, status: 'belum', menu_id: '', saran: '', skor: 0 };
    if (mapNama[key]) { item.status = 'cocok'; item.menu_id = mapNama[key].id; }
    else if (mapAlias[key]) { item.status = 'alias'; item.menu_id = mapAlias[key]; }
    else {
      var best = null, bestSkor = 0;
      menus.forEach(function (m) {
        var sk = mirip(key, normNama(m.nama));
        if (sk > bestSkor) { bestSkor = sk; best = m; }
      });
      if (best && bestSkor >= 0.72) { item.status = 'mirip'; item.saran = best.id; item.skor = bestSkor; }
      else if (best) { item.saran = best.id; item.skor = bestSkor; }
    }
    hasil.push(item);
  });
  IMP.produk = hasil;
}

/* --- baca PDF "Detail Penjualan" Majoo ---
   PDF hasil print Majoo tetap menyimpan koordinat tiap kata, jadi tabelnya bisa
   disusun ulang: kata dikelompokkan per baris (y), lalu per kolom (x). */
var PDF_HEADER = ['No Transaksi', 'Waktu Order', 'Waktu Bayar', 'Jenis Order', 'Nama Produk',
  'Deskripsi Produk', 'Kategori', 'Quantity', 'Harga Jual (Rp)', 'Harga Jual Ekstra (Rp)',
  'Sub Total', 'Dilayani Oleh', 'Metode Pembayaran', 'Dana Diterima (Rp)', 'Status Pembayaran', 'Bayar Order'];
/* batas kiri tiap kolom pada lebar halaman A4 landscape (842 pt) */
var PDF_X = [36, 94.8, 132, 169.2, 203, 254.5, 303.6, 367.2, 408.9, 453, 506.6, 549.8, 589.3, 647.7, 693.2, 751.6];
var PDF_LEBAR = 842;

/* halaman: [{ lebar, kata: [{x, y, teks}] }] -> array baris (array 16 kolom) */
function pdfKeBaris(halaman) {
  var hasil = [];
  halaman.forEach(function (hal) {
    var skala = (hal.lebar || PDF_LEBAR) / PDF_LEBAR;
    var kata = hal.kata.slice().sort(function (a, b) { return a.y - b.y || a.x - b.x; });
    var klaster = [];
    kata.forEach(function (w) {
      var akhir = klaster[klaster.length - 1];
      if (akhir && Math.abs(w.y - akhir.y0) <= 10) akhir.kata.push(w);
      else klaster.push({ y0: w.y, kata: [w] });
    });
    klaster.forEach(function (k) {
      var sel = {};
      k.kata.forEach(function (w) {
        var xs = w.x / skala, ci = 0;
        for (var i = 0; i < PDF_X.length; i++) if (xs >= PDF_X[i] - 2) ci = i;
        if (!sel[ci]) sel[ci] = [];
        sel[ci].push(w);
      });
      var baris = PDF_HEADER.map(function (_, i) {
        var arr = (sel[i] || []).slice().sort(function (a, b) { return a.y - b.y || a.x - b.x; });
        return arr.map(function (w) { return w.teks; }).join(' ').trim();
      });
      hasil.push(baris);
    });
  });
  return hasil;
}

/* buang header laporan + header tabel, sisakan baris item, rapikan angka Rp */
function rapikanBarisPDF(baris) {
  var rupiah = function (v) {
    var t = String(v || '').replace(/[^0-9.,]/g, '');
    if (!t) return '';
    if (/,\d{1,2}$/.test(t) && t.indexOf('.') >= 0) t = t.replace(/\./g, '').replace(',', '.');
    else t = t.replace(/,/g, '');
    var n = parseFloat(t);
    return isNaN(n) ? '' : String(Math.round(n));
  };
  var out = [], noTerakhir = '', waktuTerakhir = '', jenisTerakhir = '';
  baris.forEach(function (r) {
    var qty = String(r[7] || '').trim();
    if (!/^\d+$/.test(qty)) return;                 /* bukan baris item */
    if (!/^Rp/i.test(String(r[8] || '').trim())) return;
    var no = String(r[0] || '').trim();
    if (no) { noTerakhir = no; waktuTerakhir = String(r[1] || '').trim(); jenisTerakhir = String(r[3] || '').trim(); }
    out.push([
      no || noTerakhir, waktuTerakhir, String(r[2] || '').trim(), jenisTerakhir || String(r[3] || '').trim(),
      String(r[4] || '').trim(), String(r[5] || '').trim(), String(r[6] || '').trim(), qty,
      rupiah(r[8]), rupiah(r[9]), rupiah(r[10]), String(r[11] || '').trim(),
      String(r[12] || '').trim(), rupiah(r[13]), String(r[14] || '').trim(), String(r[15] || '').trim()
    ]);
  });
  return out;
}

/* ambil teks + koordinat dari file PDF lewat pdf.js (dimuat saat dibutuhkan) */
async function bacaPDF(file) {
  var lib;
  try {
    lib = await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.6.82/build/pdf.min.mjs');
    lib.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.6.82/build/pdf.worker.min.mjs';
  } catch (e) {
    toast('Pembaca PDF gagal dimuat (butuh internet). Ekspor ulang sebagai Excel/CSV.', true);
    return;
  }
  var buf = await file.arrayBuffer();
  var dok;
  try { dok = await lib.getDocument({ data: buf }).promise; }
  catch (e) { toast('PDF tidak bisa dibaca: ' + e.message, true); return; }

  toast('Membaca PDF ' + dok.numPages + ' halaman...');
  var halaman = [];
  for (var p = 1; p <= dok.numPages; p++) {
    var hal = await dok.getPage(p);
    var isi = await hal.getTextContent();
    var v = hal.view;
    var tinggi = v[3] - v[1];
    var kata = [];
    isi.items.forEach(function (it) {
      var t = String(it.str == null ? '' : it.str).trim();
      if (!t) return;
      kata.push({ x: it.transform[4] - v[0], y: tinggi - it.transform[5], teks: t });
    });
    halaman.push({ lebar: v[2] - v[0], kata: kata });
  }
  var semua = pdfKeBaris(halaman);
  var rows = rapikanBarisPDF(semua);
  if (!rows.length) {
    toast('Tidak ada baris penjualan yang terbaca. Pastikan file ekspor "Detail Penjualan" Majoo, bukan rekap.', true);
    return;
  }
  IMP.header = PDF_HEADER.slice();
  IMP.rows = rows;
  IMP.map = deteksiKolom(IMP.header);
  cocokkanProduk();
  render();
  toast(rows.length + ' baris penjualan terbaca dari PDF');
}

/* --- baca file --- */
function bacaFile(file) {
  IMP.file = file;
  var ext = (file.name.split('.').pop() || '').toLowerCase();
  if (ext === 'pdf') { bacaPDF(file); return; }
  var reader = new FileReader();
  reader.onload = function () {
    var rows = [];
    try {
      if (ext === 'xlsx' || ext === 'xls') {
        if (!window.XLSX) { toast('Pembaca Excel belum termuat. Simpan file sebagai CSV lalu ulangi.', true); return; }
        var wb = XLSX.read(new Uint8Array(reader.result), { type: 'array' });
        var ws = wb.Sheets[wb.SheetNames[0]];
        rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
        rows = rows.filter(function (r) { return r.some(function (c) { return String(c).trim() !== ''; }); });
      } else {
        rows = parseCSV(String(reader.result));
      }
    } catch (e) {
      toast('Gagal membaca file: ' + e.message, true);
      return;
    }
    if (!rows.length) { toast('File kosong atau formatnya tidak dikenali', true); return; }
    var hi = pilihHeader(rows);
    IMP.header = rows[hi].map(function (c) { return String(c).trim(); });
    IMP.rows = rows.slice(hi + 1);
    IMP.map = deteksiKolom(IMP.header);
    cocokkanProduk();
    render();
  };
  if (ext === 'xlsx' || ext === 'xls') reader.readAsArrayBuffer(file);
  else reader.readAsText(file);
}

/* --- eksekusi impor --- */
async function jalankanImpor() {
  var belum = IMP.produk.filter(function (p) { return !p.menu_id; });
  if (belum.length) return toast('Masih ada ' + belum.length + ' nama produk yang belum dipetakan', true);
  if (IMP.map.qty < 0) return toast('Kolom jumlah belum dipilih', true);
  if (IMP.busy) return;
  IMP.busy = true;
  var btn = $('#imp-go');
  if (btn) { btn.disabled = true; btn.textContent = 'Mengimpor...'; }

  var peta = {};
  IMP.produk.forEach(function (p) { peta[p.key] = p; });
  var grup = {}, urut = [];
  var pakaiTanggalManual = IMP.map.tanggal < 0;
  var kol = function (r, k) {
    var i = IMP.map[k];
    return i >= 0 ? String(r[i] == null ? '' : r[i]).trim() : '';
  };
  var dilewati = 0;

  IMP.rows.forEach(function (r) {
    var nama = String(r[IMP.map.nama] == null ? '' : r[IMP.map.nama]).trim();
    if (!nama) return;
    var p = peta[normNama(nama)];
    if (!p || !p.menu_id) return;
    if (p.menu_id === SKIP) { dilewati++; return; }
    var qty = Number(String(r[IMP.map.qty] || '0').replace(/[^0-9.,-]/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.'));
    if (!qty || qty <= 0) return;
    var status = kol(r, 'status');
    if (/batal|cancel|refund|void|gagal/i.test(status)) { dilewati++; return; }

    var tgl = '';
    if (!pakaiTanggalManual) tgl = String(r[IMP.map.tanggal] || '').trim();
    var t = parseTanggal(tgl) || parseTanggal(IMP.tanggalManual) || new Date();
    var kunciTgl = t.toISOString().slice(0, 10);
    var nota = IMP.map.nota >= 0 ? String(r[IMP.map.nota] || '').trim() : '';
    var kunci = kunciTgl + '|' + nota;
    if (!grup[kunci]) {
      grup[kunci] = {
        waktu: t.toISOString(),
        kode: 'IMP-' + kunciTgl.replace(/-/g, '') + (nota ? '-' + nota.replace(/\s+/g, '') : ''),
        items: [], total: 0,
        metode: kol(r, 'metode'), jenis: kol(r, 'jenis'), status: status
      };
      urut.push(kunci);
    }
    var harga = IMP.map.harga >= 0 ? Number(String(r[IMP.map.harga] || '0').replace(/[^0-9.,-]/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.')) : 0;
    var menu = menuById(p.menu_id);
    grup[kunci].items.push({
      menu_id: p.menu_id, nama: menu ? menu.nama : nama, qty: qty,
      harga: harga || (menu ? Number(menu.harga_jual) : 0), hpp: hppOf(p.menu_id)
    });
    grup[kunci].total += (harga || (menu ? Number(menu.harga_jual) : 0)) * qty;
  });

  var jumlahPesanan = 0, total = 0;
  try {
    for (var i = 0; i < urut.length; i++) {
      var g = grup[urut[i]];
      if (!g.items.length) continue;
      await API.simpanPesananImpor(g.items, g.waktu, g.kode, 'Impor Majoo' + (IMP.file ? ' (' + IMP.file.name + ')' : ''), {
        metode: g.metode, jenis: g.jenis, status: g.status
      });
      jumlahPesanan++; total += g.total;
    }
    await API.catatImpor({
      sumber: 'majoo', nama_file: IMP.file ? IMP.file.name : null,
      baris: IMP.rows.length, pesanan: jumlahPesanan, total: total
    });
    await API.load();
    IMP.file = null; IMP.rows = []; IMP.header = []; IMP.produk = [];
    IMP.map = { nama: -1, qty: -1, tanggal: -1, harga: -1, nota: -1, metode: -1, status: -1, jenis: -1 };
    IMP.busy = false;
    render();
    toast(jumlahPesanan + ' pesanan diimpor, stok sudah dipotong' + (dilewati ? ', ' + dilewati + ' baris batal dilewati' : ''));
  } catch (e) {
    IMP.busy = false;
    if (btn) { btn.disabled = false; btn.textContent = 'Impor sekarang'; }
    toast('Gagal impor: ' + e.message, true);
  }
}

function parseTanggal(v) {
  if (!v) return null;
  var s = String(v).trim();
  var d = new Date(s);
  if (!isNaN(d.getTime())) return d;
  var m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})(?:[ T](\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?)?/);
  if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]), Number(m[4] || 0), Number(m[5] || 0), Number(m[6] || 0));
  m = s.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})/);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return null;
}

/* --- tampilan --- */
function viewImpor() {
  var adaFile = IMP.rows.length > 0;
  var totalBaris = IMP.rows.length;
  var lewati = IMP.produk.filter(function (p) { return p.menu_id === SKIP; }).length;
  var belum = IMP.produk.filter(function (p) { return !p.menu_id; }).length;
  var cocok = IMP.produk.length - belum - lewati;

  var html = '<div class="card" style="margin-bottom:16px"><div class="card-head"><h3>1. Pilih file ekspor Majoo</h3>' +
    '<span class="small muted">CSV / XLSX / PDF</span></div><div class="card-pad">' +
    '<p class="small muted" style="margin-top:0">Di dashboard Majoo: <b>Penjualan &gt; Laporan &gt; Laporan Penjualan &gt; Detail Penjualan</b>, pilih periode, lalu Ekspor &rarr; Excel/CSV. ' +
    'File <b>PDF</b> hasil print Detail Penjualan juga bisa diunggah (tabelnya dibaca per kolom). ' +
    'Bisa juga <b>Laporan Produk &gt; Penjualan Produk</b> (rekap per produk) untuk periode tertentu.</p>' +
    '<div class="row"><label class="btn btn-ghost btn-sm" style="cursor:pointer">Pilih file<input type="file" id="imp-file" accept=".csv,.xlsx,.xls,.pdf,text/csv,application/pdf" hidden></label>' +
    (IMP.file ? '<span class="small"><b>' + esc(IMP.file.name) + '</b> · ' + totalBaris + ' baris</span>' : '<span class="small muted">Belum ada file</span>') +
    '</div></div></div>';

  if (adaFile) {
    var opsi = function (sel) {
      return IMP.header.map(function (h, i) {
        return '<option value="' + i + '"' + (Number(sel) === i ? ' selected' : '') + '>' + esc(h || ('Kolom ' + (i + 1))) + '</option>';
      }).join('');
    };
    html += '<div class="card" style="margin-bottom:16px"><div class="card-head"><h3>2. Cocokkan kolom</h3></div><div class="card-pad">' +
      '<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(180px,1fr))">' +
      '<div class="field"><label>Nama produk / menu *</label><select id="imp-m-nama"><option value="-1">— pilih —</option>' + opsi(IMP.map.nama) + '</select></div>' +
      '<div class="field"><label>Jumlah terjual *</label><select id="imp-m-qty"><option value="-1">— pilih —</option>' + opsi(IMP.map.qty) + '</select></div>' +
      '<div class="field"><label>Tanggal (opsional)</label><select id="imp-m-tanggal"><option value="-1">— tidak ada —</option>' + opsi(IMP.map.tanggal) + '</select></div>' +
      '<div class="field"><label>Harga / total (opsional)</label><select id="imp-m-harga"><option value="-1">— tidak ada —</option>' + opsi(IMP.map.harga) + '</select></div>' +
      '<div class="field"><label>No transaksi (opsional)</label><select id="imp-m-nota"><option value="-1">— tidak ada —</option>' + opsi(IMP.map.nota) + '</select></div>' +
      '<div class="field"><label>Metode bayar (opsional)</label><select id="imp-m-metode"><option value="-1">— tidak ada —</option>' + opsi(IMP.map.metode) + '</select></div>' +
      '<div class="field"><label>Status bayar (opsional)</label><select id="imp-m-status"><option value="-1">— tidak ada —</option>' + opsi(IMP.map.status) + '</select></div>' +
      '<div class="field"><label>Jenis order (opsional)</label><select id="imp-m-jenis"><option value="-1">— tidak ada —</option>' + opsi(IMP.map.jenis) + '</select></div>' +
      '</div>' +
      (IMP.map.tanggal < 0 ? '<div class="field" style="max-width:240px"><label>Tanggal transaksi untuk semua baris</label>' +
        '<input type="date" id="imp-tanggal" value="' + esc(IMP.tanggalManual) + '"></div>' : '') +
      '<div class="small muted">Contoh baris pertama: ' + esc((IMP.rows[0] || []).slice(0, 5).join(' | ')) + '</div>' +
      '</div></div>';

    html += '<div class="card" style="margin-bottom:16px"><div class="card-head"><h3>3. Cocokkan nama menu</h3>' +
      '<span class="small muted">' + cocok + ' cocok · ' + belum + ' belum' + (lewati ? ' · ' + lewati + ' dilewati' : '') + '</span></div>' +
      '<div style="overflow-x:auto"><table class="tbl"><thead><tr><th>Nama di file Majoo</th><th class="num">Qty</th><th>Status</th><th>Menu di sistem</th></tr></thead><tbody>' +
      IMP.produk.map(function (p, i) {
        var tag = p.menu_id === SKIP ? '<span class="tag neutral">Dilewati</span>' :
          p.status === 'cocok' ? '<span class="tag ok">Cocok</span>' :
          p.status === 'alias' ? '<span class="tag ok">Dari pemetaan</span>' :
            (p.menu_id ? '<span class="tag ok">Dipetakan</span>' :
              (p.status === 'mirip' ? '<span class="tag warn">Mirip ' + Math.round(p.skor * 100) + '%</span>' : '<span class="tag bad">Tidak cocok</span>'));
        var pilihan = '<option value="">— pilih menu —</option>' +
          '<option value="' + SKIP + '"' + (p.menu_id === SKIP ? ' selected' : '') + '>— lewati, stok tidak dipotong —</option>' +
          state.data.menu.map(function (m) {
          var sel = p.menu_id === m.id ? ' selected' : '';
          return '<option value="' + esc(m.id) + '"' + sel + '>' + esc(m.nama) + '</option>';
        }).join('');
        return '<tr><td>' + esc(p.nama) + '</td><td class="num">' + nf(p.qty) + '</td><td>' + tag + '</td>' +
          '<td><select data-map="' + i + '" style="border:1px solid var(--line-2);border-radius:9px;padding:6px 8px;background:#FFFDFA;max-width:230px">' +
          (p.menu_id ? pilihan : pilihan) + '</select>' +
          (p.status === 'mirip' && p.saran && !p.menu_id ? '<div class="small muted" style="margin-top:4px">Saran: ' + esc((menuById(p.saran) || {}).nama || '') + '</div>' : '') +
          '</td></tr>';
      }).join('') +
      '</tbody></table></div>' +
      '<div class="card-pad between"><span class="small muted">Pemetaan yang kamu ubah disimpan sebagai alias, jadi lain kali otomatis cocok.</span>' +
      '<span class="row"><button class="btn btn-ghost btn-sm" id="imp-skip-sisa">Lewati yang belum dipetakan</button>' +
      '<button class="btn btn-ghost btn-sm" id="imp-save-alias">Simpan pemetaan</button></span></div></div>';

    html += '<div class="card"><div class="card-pad between"><div class="small">' +
      '<b>' + cocok + '</b> produk dikenali' + (lewati ? ' · <b>' + lewati + '</b> dilewati' : '') +
      ' · <b>' + totalBaris + '</b> baris di file' +
      (belum ? '<div style="color:var(--bad)">Masih ada ' + belum + ' produk belum dipetakan.</div>' : '') +
      '</div><button class="btn btn-primary" id="imp-go"' + (belum || !cocok ? ' disabled' : '') + '>Impor sekarang</button></div></div>';
  }

  html += '<div class="card" style="margin-top:16px"><div class="card-head"><h3>Catatan</h3></div><div class="card-pad small muted" style="line-height:1.7">' +
    'Setiap baris jadi bagian dari pesanan pada tanggal transaksinya, dan stok bahan berkurang sesuai resep menu yang dipetakan. ' +
    'Kalau file tidak punya kolom tanggal, semua baris masuk ke tanggal yang kamu isi. ' +
    'Impor tidak menghapus pesanan lama; kalau terlanjur impor dua kali, batalkan pesanannya di halaman Laporan (stok otomatis kembali).' +
    '</div></div>';

  return html;
}

function bindImpor() {
  var f = $('#imp-file');
  if (f) f.onchange = function () { if (f.files[0]) bacaFile(f.files[0]); };
  ['nama', 'qty', 'tanggal', 'harga', 'nota', 'metode', 'status', 'jenis'].forEach(function (k) {
    var el = $('#imp-m-' + k);
    if (el) el.onchange = function () {
      IMP.map[k] = Number(el.value);
      cocokkanProduk();
      render();
    };
  });
  var tg = $('#imp-tanggal');
  if (tg) tg.onchange = function () { IMP.tanggalManual = tg.value; };
  Array.prototype.forEach.call(document.querySelectorAll('[data-map]'), function (sel) {
    sel.onchange = function () {
      var i = Number(sel.getAttribute('data-map'));
      IMP.produk[i].menu_id = sel.value;
      IMP.produk[i].status = sel.value ? 'manual' : 'belum';
      render();
    };
  });
  var sk = $('#imp-skip-sisa');
  if (sk) sk.onclick = function () {
    IMP.produk.forEach(function (p) { if (!p.menu_id) { p.menu_id = SKIP; p.status = 'lewati'; } });
    render();
  };
  var sa = $('#imp-save-alias');
  if (sa) sa.onclick = async function () {
    try {
      var n = 0;
      for (var i = 0; i < IMP.produk.length; i++) {
        var p = IMP.produk[i];
        if (p.menu_id && p.menu_id !== SKIP && p.status !== 'cocok') { await API.simpanAlias(p.nama, p.menu_id); n++; }
      }
      await API.load();
      toast(n + ' pemetaan disimpan');
      render();
    } catch (e) { toast('Gagal menyimpan pemetaan: ' + e.message, true); }
  };
  var go = $('#imp-go');
  if (go) go.onclick = jalankanImpor;
}

/* --- jalur Open API Majoo (belum aktif) --- */
async function tarikTransaksiMajoo() {
  var s = state.data.majoo || {};
  if (!s.aktif || !s.base_url || !s.api_key) {
    toast('API Majoo belum aktif. Isi base URL + API key dan aktifkan dulu.', true);
    return;
  }
  try {
    var res = await fetch(s.base_url.replace(/\/+$/, '') + '/orders', {
      headers: { 'Authorization': 'Bearer ' + s.api_key, 'Accept': 'application/json' }
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    var json = await res.json();
    var list = Array.isArray(json) ? json : (json.data || json.orders || []);
    toast(list.length + ' transaksi diterima. Sesuaikan pemetaan field dengan dokumentasi resmi Majoo.');
    IMP.rows = list.map(function (o) {
      return [o.date || o.created_at || o.tanggal, o.product_name || o.item || o.name, o.qty || o.quantity, o.price || o.total, o.invoice_no || o.id];
    });
    IMP.header = ['tanggal', 'nama produk', 'qty', 'harga', 'no transaksi'];
    IMP.map = { nama: 1, qty: 2, tanggal: 0, harga: 3, nota: 4 };
    cocokkanProduk();
    state.tab = 'impor';
    render();
  } catch (e) {
    toast('Gagal menarik data Majoo: ' + e.message, true);
  }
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
