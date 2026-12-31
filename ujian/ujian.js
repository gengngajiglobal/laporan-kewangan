// Halaman ujian: app sebenar (../app.js) dengan pangkalan data tiruan dalam browser.
// Jualan ialah angka rekaan. Tiada apa-apa ditulis ke Supabase. Jika pengurus sudah log masuk
// di halaman utama, jabatan dan target 2027 sebenar dibaca (baca sahaja) supaya ujian lebih tepat.
(function () {
  'use strict';
  var q = new URLSearchParams(location.search);
  var bulan = Math.min(12, Math.max(1, parseInt(q.get('b'), 10) || 4)), siapa = q.get('s') || 'pengurus';
  var BULAN = ['Januari', 'Februari', 'Mac', 'April', 'Mei', 'Jun', 'Julai', 'Ogos', 'September', 'Oktober', 'November', 'Disember'];
  var KUNCI = 'lk-ujian3-' + bulan, D0 = window.Date;
  function dua(n) { return ('0' + n).slice(-2); }
  var hariIni = '2027-' + dua(bulan) + '-20';

  // Jangan ganggu no. telefon yang diingati oleh halaman utama
  var simpan = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) { if (k !== 'lk-tel') simpan.call(this, k, v); };

  function contoh() {
    var J = [['km', 'Kelas Mengaji', [['yuran', 'Kutipan yuran', 50000], ['intake', 'Intake', 5000]]], ['bpt', 'BPT', 20000], ['suloh', 'Suloh', 30000],
      ['hyb', 'HYB', [['yuran', 'Kutipan yuran', 10000], ['lain', 'Lain-Lain', 10000]]], ['usolli', 'Usolli', 30000], ['outreach', 'Outreach', 30000], ['tajaan', 'Tajaan', 5000]];
    var o = { jabatan: [], target: [], sebenar: false };
    J.forEach(function (j, i) {
      var a = Array.isArray(j[2]) ? j[2] : [];
      o.jabatan.push({ tahun: 2027, kod: j[0], nama: j[1], susunan: i + 1, aliran: a.map(function (x) { return { k: x[0], label: x[1] }; }) });
      (a.length ? a : [['', '', j[2]]]).forEach(function (x) { o.target.push({ bulan: '2027-01', jabatan: j[0], aliran: x[0], jumlah: x[2] }); });
    });
    return o;
  }
  function sebenar() {
    var c = window.supabase.createClient(window.LK_CONFIG.URL, window.LK_CONFIG.KEY, { auth: { autoRefreshToken: false, detectSessionInUrl: false } });
    return c.auth.getSession().then(function (r) {
      if (!r.data.session) return contoh();
      return Promise.all([c.rpc('is_manager'), c.from('lk_jabatan').select('*').eq('tahun', 2027), c.from('lk_target').select('*').gte('bulan', '2027-01')]).then(function (x) {
        if (x[0].data !== true || !x[1].data || !x[1].data.length || !x[2].data) return contoh();
        return { jabatan: x[1].data, target: x[2].data, sebenar: true };
      });
    }).catch(contoh);
  }

  function jana(asas) {
    var benih = 7; function rawak() { benih = (benih * 16807) % 2147483647; return benih / 2147483647; }
    var T = { lk_jabatan: asas.jabatan, lk_target: asas.target, lk_jualan: [], lk_projek: [], lk_akses: [], lk_log: [], pin: {}, sebenar: asas.sebenar };
    var nota = ['Contoh: bayaran penuh', 'Contoh: ansuran', 'Contoh: program hujung minggu', ''];
    asas.jabatan.forEach(function (j, n) {
      (j.aliran.length ? j.aliran : [{ k: '' }]).forEach(function (a) {
        var t = asas.target.filter(function (x) { return x.jabatan === j.kod && x.aliran === a.k; })[0], sasar = t ? Number(t.jumlah) || 0 : 0;
        for (var m = 1; m <= bulan; m++) {
          var capai = sasar * (0.35 + rawak() * 0.85) * (m === bulan ? 0.65 : 1), bil = 5 + Math.floor(rawak() * 5);
          for (var i = 0; i < bil; i++) {
            var jum = Math.round(capai / bil * (0.6 + rawak() * 0.8) / 10) * 10;
            if (jum > 0) T.lk_jualan.push({ id: 'c' + T.lk_jualan.length, jabatan: j.kod, aliran: a.k, tarikh: '2027-' + dua(m) + '-' + dua(1 + Math.floor(rawak() * (m === bulan ? 20 : 28))), jumlah: jum, nota: nota[Math.floor(rawak() * 4)], oleh_nama: 'Staf ' + j.nama, oleh_email: j.kod + '@ujian', created_at: '2027-01-01T00:00:00Z', id_lama: null });
          }
        }
      });
      if (j.kod !== 'tajaan') T.lk_akses.push({ email: j.kod + '@ujian', nama: 'Staf ' + j.nama, tel: '010000000' + (n + 1), jabatan: [j.kod], lihat_semua: false, ubah_target: j.kod === 'km', edit_projek: false, aktif: true });
      T.pin[j.kod + '@ujian'] = { hash: '482915', diset_pada: '2027-01-02T00:00:00Z' };
    });
    T.lk_akses.push({ email: 'semua@ujian', nama: 'Staf HQ (lihat semua, rekod Tajaan)', tel: '0100000009', jabatan: ['tajaan'], lihat_semua: true, ubah_target: false, edit_projek: false, aktif: true });
    return T;
  }

  function tiruan(T) {
    function catat() { try { sessionStorage.setItem(KUNCI, JSON.stringify(T)); } catch (e) {} }
    var bos = siapa === 'pengurus', A = T.lk_akses.filter(function (a) { return a.email === siapa && a.aktif; })[0] || null, cb = null;
    function lihat(k) { return bos || (!!A && (A.lihat_semua || A.jabatan.indexOf(k) >= 0)); }
    function tulis(k) { return bos || (!!A && A.jabatan.indexOf(k) >= 0); }
    function tarikhKini() { var d = new window.Date(); return d.getFullYear() + '-' + dua(d.getMonth() + 1) + '-' + dua(d.getDate()); }
    function log(tindakan, jadual, butiran, nama) { T.lk_log.push({ id: T.lk_log.length + 1, masa: new window.Date().toISOString(), nama: nama || (bos ? 'Pengurus' : A ? A.nama : 'Sistem'), tindakan: tindakan, jadual: jadual, butiran: butiran }); }
    var tolak = { data: null, error: { code: '42501' } };
    function dari(t) {
      var f = [], op = 's', v = null, r = null;
      function nampak(x) { return t === 'lk_akses' || t === 'lk_log' ? bos : t === 'lk_projek' ? true : lihat(t === 'lk_jabatan' ? x.kod : x.jabatan); }
      function buka(m) { var p = m.split('-'); return tarikhKini() <= (p[1] === '12' ? (+p[0] + 1) + '-01' : p[0] + '-' + dua(+p[1] + 1)) + '-07'; }
      function boleh(x) { if (!bos && (x.bulan || x.tarikh) && !buka((x.bulan || x.tarikh).slice(0, 7))) return false; return bos || (t === 'lk_jualan' && tulis(x.jabatan)) || (t === 'lk_target' && tulis(x.jabatan) && A.ubah_target); }
      function jalan() {
        var d = T[t].filter(function (x) { return nampak(x) && f.every(function (c) { return x[c[0]] === c[1]; }); });
        if (op === 'i' || op === 'p') {
          if (!v.every(boleh)) return tolak;
          d = v.map(function (n) {
            var sama = op === 'p' && T[t].filter(function (x) { return x.bulan === n.bulan && x.jabatan === n.jabatan && x.aliran === n.aliran; })[0];
            if (sama) { var asal = Object.assign({}, sama); Object.assign(sama, n); if (asal.jumlah !== sama.jumlah) log('ubah', t, { lama: asal, baru: Object.assign({}, sama) }); return sama; }
            if (t === 'lk_jualan') n = Object.assign({ id: 'b' + D0.now() + Math.random(), created_at: new window.Date().toISOString(), oleh_nama: bos ? 'Pengurus' : A.nama, oleh_email: bos ? 'pengurus@ujian' : A.email, id_lama: null }, n);
            if (t === 'lk_akses' && n.tel) T.pin[n.email] = { buka_hingga: '2027-12-31T00:00:00Z' };
            T[t].push(n); log('tambah', t, { baru: Object.assign({}, n) }); return n;
          });
        }
        if (op === 'u') { if (!d.every(boleh)) return tolak; d.forEach(function (x) { var asal = JSON.parse(JSON.stringify(x)); Object.assign(x, v); log('ubah', t, { lama: asal, baru: JSON.parse(JSON.stringify(x)) }); }); }
        if (op === 'd') { d = d.filter(function (x) { return bos || (boleh(x) && x.oleh_email === A.email); }); d.forEach(function (x) { log('padam', t, { lama: x }); }); T[t] = T[t].filter(function (x) { return d.indexOf(x) < 0; }); }
        if (op !== 's') catat();
        if (r) d = d.slice(r[0], r[1] + 1);
        if (t === 'lk_log') d = d.slice().reverse();
        return { data: JSON.parse(JSON.stringify(d)), error: null };
      }
      var o = {
        select: function () { return o; }, order: function () { return o; }, limit: function () { return o; }, eq: function (a, b) { f.push([a, b]); return o; }, range: function (a, b) { r = [a, b]; return o; },
        insert: function (x) { op = 'i'; v = [].concat(x); return o; }, upsert: function (x) { op = 'p'; v = [].concat(x); return o; },
        update: function (x) { op = 'u'; v = x; return o; }, delete: function () { op = 'd'; return o; },
        then: function (y, n) { return Promise.resolve().then(jalan).then(y, n); }
      };
      return o;
    }
    function sesi() { return bos || A ? { user: { id: siapa, email: bos ? 'pengurus@ujian' : A.email, user_metadata: {} } } : null; }
    function masuk(b) {
      var tel = String(b.tel).replace(/\D/g, '').replace(/^60/, '0'), a = T.lk_akses.filter(function (x) { return x.tel === tel && x.aktif; })[0];
      if (!a) return { ralat: 'No. telefon ini belum didaftarkan. Hubungi pengurus.' };
      var p = T.pin[a.email] || (T.pin[a.email] = {});
      if (!p.hash) {
        if (/^(\d)\1{5}$/.test(b.pin) || '01234567890'.indexOf(b.pin) >= 0) return { ralat: 'PIN terlalu mudah diteka. Pilih 6 digit lain.' };
        if (b.ulang == null) return { pin_baru: true };
        p.hash = b.pin; p.diset_pada = new window.Date().toISOString(); log('pin_set', 'lk_pin', {}, a.nama); catat();
      } else if (p.hash !== b.pin) return { ralat: 'PIN salah. Kalau lupa, minta pengurus reset PIN.' };
      return { token: a.email };
    }
    return {
      from: dari,
      rpc: function (n, a) {
        var d = null;
        if (n === 'is_manager') d = bos;
        if (n === 'lk_akses_saya') d = A;
        if (n === 'lk_pin_status') d = Object.keys(T.pin).map(function (e) { return { email: e, diset_pada: T.pin[e].diset_pada || null, buka_hingga: T.pin[e].buka_hingga || null, dikunci: false }; });
        if (n === 'lk_pin_reset') { T.pin[a.p_email] = { buka_hingga: '2027-12-31T00:00:00Z' }; log('pin_reset', 'lk_pin', { staf: (T.lk_akses.filter(function (x) { return x.email === a.p_email; })[0] || {}).nama }); catat(); d = true; }
        if (n === 'lk_catat_muat_turun') { log('muat_turun', 'fail', { jenis: a.p_jenis }); catat(); }
        if (n === 'lk_status_sandaran') d = { terakhir: tarikhKini() + 'T02:30:00', bilangan: 60, muat_turun: (T.lk_log.filter(function (x) { return x.butiran.jenis === 'sandaran'; }).pop() || {}).masa || null };
        if (n === 'lk_pulih') { var x = T.lk_log.filter(function (z) { return z.id === a.p_id; })[0]; T.lk_jualan.push(x.butiran.lama); log('pulih', 'lk_jualan', { baru: x.butiran.lama }); catat(); d = true; }
        return Promise.resolve({ data: JSON.parse(JSON.stringify(d)), error: null });
      },
      functions: { invoke: function (n, o) { return Promise.resolve({ data: n === 'lk-masuk' ? masuk(o.body) : { kata_laluan: 'Contoh-Sahaja' }, error: null }); } },
      auth: {
        onAuthStateChange: function (f) { cb = f; setTimeout(function () { cb('INITIAL_SESSION', sesi()); }, 0); },
        verifyOtp: function (o) { pergi(o.token_hash); return Promise.resolve({ error: null }); },
        signOut: function () { pergi('keluar'); return Promise.resolve({}); },
        signInWithPassword: function () { return Promise.resolve({ error: { status: 400 } }); }, signInWithOtp: function () { return Promise.resolve({ error: {} }); }, updateUser: function () { return Promise.resolve({}); }
      }
    };
  }
  function pergi(s, b) { location.search = '?b=' + (b || bulan) + '&s=' + encodeURIComponent(s); }

  function palang(T) {
    var bar = document.createElement('div'); bar.className = 'ujian-bar';
    function pilih(teks, opsyen, kini, tukar) {
      var l = document.createElement('label'), s = document.createElement('select'); l.append(teks, s);
      opsyen.forEach(function (o) { s.add(new Option(o[1], o[0], false, String(o[0]) === String(kini))); });
      s.addEventListener('change', function () { tukar(s.value); }); return l;
    }
    var b = document.createElement('b'); b.textContent = 'HALAMAN UJIAN: jualan rekaan' + (T.sebenar ? '' : ', target contoh');
    var ulang = document.createElement('button'); ulang.type = 'button'; ulang.textContent = 'Mula semula';
    ulang.addEventListener('click', function () { sessionStorage.removeItem(KUNCI); pergi('pengurus'); });
    bar.append(b,
      pilih('Lihat sebagai', [['pengurus', 'Pengurus']].concat(T.lk_akses.map(function (a) { return [a.email, a.nama]; }), [['keluar', 'Skrin log masuk']]), siapa, function (v) { pergi(v); }),
      pilih('Anggap sekarang', BULAN.map(function (m, i) { return [i + 1, '20 ' + m + ' 2027']; }), bulan, function (v) { pergi(siapa, v); }), ulang);
    document.body.prepend(bar);
  }

  function muatkan(T) {
    var asal = new D0(hariIni + 'T10:00:00').getTime() - D0.now();
    window.Date = class extends D0 { constructor() { if (arguments.length) super(...arguments); else super(D0.now() + asal); } static now() { return D0.now() + asal; } };
    window.supabase = { createClient: function () { return tiruan(T); } };
    return fetch('../index.html', { cache: 'no-cache' }).then(function (r) { return r.text(); }).then(function (h) {
      var d = new DOMParser().parseFromString(h, 'text/html'), skrip = [].slice.call(d.querySelectorAll('script')).map(function (s) { return s.getAttribute('src'); }).filter(function (s) { return /^(eksport|app)\.js/.test(s); });
      d.querySelectorAll('script').forEach(function (n) { n.remove(); });
      d.querySelectorAll('img').forEach(function (i) { i.setAttribute('src', '../' + i.getAttribute('src')); });
      while (d.body.firstChild) document.body.appendChild(document.adoptNode(d.body.firstChild));
      palang(T);
      skrip.forEach(function (n) { var s = document.createElement('script'); s.async = false; s.src = '../' + n; document.body.appendChild(s); });
    });
  }
  var ada = null; try { ada = JSON.parse(sessionStorage.getItem(KUNCI)); } catch (e) {}
  (ada ? Promise.resolve(ada) : Promise.race([Promise.resolve().then(sebenar).catch(contoh), new Promise(function (y) { setTimeout(function () { y(contoh()); }, 6000); })]).then(jana).then(function (T) { try { sessionStorage.setItem(KUNCI, JSON.stringify(T)); } catch (e) {} return T; }))
    .then(muatkan).catch(function (e) { document.body.append('Halaman ujian tidak dapat dimuatkan. ' + e.message); });
})();
