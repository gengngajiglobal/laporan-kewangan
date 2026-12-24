(function () {
  'use strict';
  var CFG = window.LK_CONFIG;
  var sb = window.supabase.createClient(CFG.URL, CFG.KEY);
  // Jabatan datang dari database ikut tahun; lihat applyYear()
  var DEPTS = [], KEYS = {}, STREAMS = {}, BYKEY = {};
  var streamFilter = 'all';
  var SP = 'Special Project', TETAPAN = 'Tetapan';
  // ---------- state ----------
  var sesi = null, akses = null, isOwner = false; // isOwner = pengurus GNG-Hub
  var loadState = 'loading';  // loading | ready | nodb | tiada
  var state = { depts: [], targets: [], log: [], projects: [] };
  var activeTab = 'Overview';
  var chartMode = 'daily';

  // ---------- helpers ----------
  var rmFmt = new Intl.NumberFormat('ms-MY', { style: 'currency', currency: 'MYR', minimumFractionDigits: 0, maximumFractionDigits: 0 });
  var rmSen = new Intl.NumberFormat('ms-MY', { style: 'currency', currency: 'MYR' });
  function rm(v) { v = v || 0; return (Math.round(v * 100) % 100 ? rmSen : rmFmt).format(v); }
  function rmShort(v) {
    if (v >= 1000) { var k = v / 1000; return 'RM' + (k >= 10 || k % 1 === 0 ? k.toFixed(0) : k.toFixed(1)) + 'k'; }
    return 'RM' + Math.round(v);
  }
  function el(tag, props, children) {
    var n = document.createElement(tag);
    if (props) for (var k in props) {
      if (k === 'class') n.className = props[k];
      else if (k === 'text') n.textContent = props[k];
      else if (k.indexOf('on') === 0) n.addEventListener(k.slice(2), props[k]);
      else n.setAttribute(k, props[k]);
    }
    (children || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }
  var SVGNS = 'http://www.w3.org/2000/svg';
  function sv(tag, attrs, text) {
    var n = document.createElementNS(SVGNS, tag);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    if (text != null) n.textContent = text;
    return n;
  }
  function svgIcon(path) {
    var s = sv('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2.4', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' });
    s.appendChild(sv('path', { d: path })); return s;
  }
  var ICON_UP = 'M3 17l6-6 4 4 8-8M15 7h6v6';
  var ICON_WARN = 'M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z';
  function toast(msg) {
    var t = document.getElementById('toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }
  function wfail(e) {
    toast(e && (e.code === '42501' || e.code === '23514') ? 'Tidak dapat simpan: akses anda tidak membenarkan perubahan ini' : 'Tidak dapat simpan. Cuba lagi sebentar.');
  }


  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  // ---------- akses (disemak semula oleh RLS dalam database) ----------
  function punya(kod) { return !!akses && akses.jabatan.indexOf(kod) >= 0; }
  function canEditDept(dept) { return isOwner || punya(KEYS[dept]); }
  function canEditTarget(dept) { return isOwner || (!!akses && akses.ubah_target && punya(KEYS[dept])); }
  function canEditProjects() { return isOwner || (!!akses && akses.edit_projek); }
  function canSeeOverview() { return isOwner || (!!akses && akses.lihat_semua); }
  function myDeptName() { return isOwner ? null : DEPTS.filter(canEditDept)[0] || null; }
  function ensureTab() {
    if (activeTab === TETAPAN && isOwner) return;
    if ((activeTab === SP && projekTahun().length) || DEPTS.indexOf(activeTab) >= 0) return;
    if (activeTab === 'Overview' && canSeeOverview()) return;
    activeTab = canSeeOverview() ? 'Overview' : myDeptName() || DEPTS[0] || (projekTahun().length ? SP : '');
  }

  // Senarai jabatan berbeza ikut tahun: 2026 kekal walaupun 2027 diubah
  function applyYear() {
    var th = +viewMonth.slice(0, 4), kodAktif = KEYS[activeTab];
    var rows = state.depts.filter(function (d) { return d.tahun === th; });
    DEPTS = []; KEYS = {}; STREAMS = {}; BYKEY = {};
    rows.sort(function (a, b) { return a.susunan - b.susunan || (a.kod < b.kod ? -1 : 1); }).forEach(function (d) {
      DEPTS.push(d.nama); KEYS[d.nama] = d.kod; BYKEY[d.kod] = d.nama;
      if (d.aliran && d.aliran.length) STREAMS[d.kod] = d.aliran;
    });
    if (kodAktif) activeTab = BYKEY[kodAktif] || 'Overview';
    streamFilter = 'all';
  }
  function namaTerakhir(kod) {
    var d = state.depts.filter(function (x) { return x.kod === kod; }).sort(function (a, b) { return b.tahun - a.tahun; })[0];
    return d ? d.nama : kod;
  }
  // Special Project hanya dipaparkan bagi tahun projek itu berjalan (projek buku: 2026)
  function projekTahun(th) {
    th = String(th || viewMonth.slice(0, 4));
    return state.projects.filter(function (p) { return p.start && p.target && p.start.slice(0, 4) <= th && p.target.slice(0, 4) >= th; });
  }
  function setMonth(m) { viewMonth = m; applyYear(); renderAll(); }

  // ---------- bulan & arkib ----------
  // Jualan dan target dikira ikut bulan. Bulan tanpa target sendiri guna target bulan terdekat sebelumnya.
  var BULAN = ['Januari', 'Februari', 'Mac', 'April', 'Mei', 'Jun', 'Julai', 'Ogos', 'September', 'Oktober', 'November', 'Disember'];
  function curMonth() { return todayStr().slice(0, 7); }
  var viewMonth = curMonth();
  function isArchiveView() { return viewMonth !== curMonth(); }
  function inView(e) { return !!e.date && e.date.slice(0, 7) === viewMonth; }
  function monthName(m) { var p = m.split('-'); return BULAN[parseInt(p[1], 10) - 1] + ' ' + p[0]; }
  function nextMonth(m) { var p = m.split('-'); return p[1] === '12' ? (+p[0] + 1) + '-01' : p[0] + '-' + pad2(+p[1] + 1); }
  // Staf boleh ubah hingga 7 hari selepas bulan tamat (2026: hingga 7 Januari 2027). Disemak semula oleh RLS.
  function hariKunci(m) { return m < '2027-01' ? '2027-01-07' : nextMonth(m) + '-07'; }
  function bulanTerbuka(m) { return todayStr() <= hariKunci(m); }
  function bolehUbahBulan() { return isOwner || bulanTerbuka(viewMonth); }
  function monthsAvailable() {
    var set = {}, cm = curMonth(); set[cm] = 1;
    state.log.forEach(function (e) { if (e.date && e.date.slice(0, 7) <= cm) set[e.date.slice(0, 7)] = 1; });
    state.targets.forEach(function (t) { if (t.bulan <= cm) set[t.bulan] = 1; });
    return Object.keys(set).sort().reverse();
  }
  function targetVal(kod, aliran, bulan) {
    var best = null;
    state.targets.forEach(function (t) {
      if (t.jabatan === kod && t.aliran === aliran && t.bulan <= bulan && (!best || t.bulan > best.bulan)) best = t;
    });
    return best ? Number(best.jumlah) || 0 : 0;
  }

  // ---------- jualan ----------
  function jumlahkan(list) { return Math.round(list.reduce(function (a, e) { return a + Math.round((Number(e.amount) || 0) * 100); }, 0)) / 100; }
  function sumFor(dept) {
    var k = KEYS[dept];
    return jumlahkan(state.log.filter(function (e) { return e.dept === k && inView(e); }));
  }
  function streamsOf(d) { return STREAMS[KEYS[d]] || null; }
  function entryStream(e) { return e.stream || null; }
  function streamLabel(e) {
    var th = +e.date.slice(0, 4);
    var d = state.depts.filter(function (x) { return x.tahun === th && x.kod === e.dept; })[0];
    var s = d && (d.aliran || []).filter(function (x) { return x.k === e.stream; })[0];
    return s ? s.label : e.stream;
  }
  function streamTarget(d, s) { return targetVal(KEYS[d], s.k, viewMonth); }
  function streamSum(d, s) {
    var k = KEYS[d];
    return jumlahkan(state.log.filter(function (e) { return e.dept === k && inView(e) && entryStream(e) === s.k; }));
  }
  function targetOf(d) {
    var ss = streamsOf(d);
    if (ss) return ss.reduce(function (a, s) { return a + streamTarget(d, s); }, 0);
    return targetVal(KEYS[d], '', viewMonth);
  }
  function currentOf(d) { return sumFor(d); }

  function totals() {
    return DEPTS.reduce(function (a, d) { a.target += targetOf(d); a.current += currentOf(d); return a; }, { target: 0, current: 0 });
  }
  function figures(tab) { return tab === 'Overview' ? totals() : { target: targetOf(tab), current: currentOf(tab) }; }
  function levelOf(pct) {
    if (pct >= 80) return { cls: 'good', label: 'Hampir / capai target', icon: ICON_UP };
    if (pct >= 50) return { cls: 'warn', label: 'Sederhana', icon: ICON_UP };
    return { cls: 'bad', label: 'Perlu perhatian', icon: ICON_WARN };
  }
  function scopedLog(tab) {
    if (tab === 'Overview') return state.log;
    var k = KEYS[tab], sf = streamsOf(tab) ? streamFilter : 'all';
    return state.log.filter(function (e) { return e.dept === k && (sf === 'all' || entryStream(e) === sf); });
  }

  // ---------- tarikh ----------
  var MONTHS = ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ogo', 'Sep', 'Okt', 'Nov', 'Dis'];
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function ymd(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function todayStr() { return ymd(new Date()); }
  function parseD(s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function dayDiff(s) {
    var n = new Date(); n = new Date(n.getFullYear(), n.getMonth(), n.getDate());
    return Math.round((parseD(s) - n) / 86400000);
  }
  function fmtDate(s) { if (!s) return ''; var p = s.split('-'); return parseInt(p[2], 10) + ' ' + MONTHS[parseInt(p[1], 10) - 1] + ' ' + p[0]; }
  function fmtShort(s) { var p = s.split('-'); return parseInt(p[2], 10) + ' ' + MONTHS[parseInt(p[1], 10) - 1]; }
  function weekStart(d) { var x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); var wd = (x.getDay() + 6) % 7; x.setDate(x.getDate() - wd); return x; }
  function monthKey(s) { return s.slice(0, 7); }
  function longToday() {
    try { return new Date().toLocaleDateString('ms-MY', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); }
    catch (e) { return fmtDate(todayStr()); }
  }

  // Baldi untuk carta: harian 30 hari, mingguan 12 minggu, bulanan 12 bulan
  function buckets(entries, mode) {
    var out = [], idx = {}, now = new Date(), i, d, key;
    if (mode === 'daily') {
      for (i = 29; i >= 0; i--) {
        d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
        key = ymd(d);
        idx[key] = out.length;
        out.push({ key: key, label: fmtShort(key), tip: fmtDate(key), v: 0 });
      }
    } else if (mode === 'weekly') {
      var ws = weekStart(now);
      for (i = 11; i >= 0; i--) {
        d = new Date(ws.getFullYear(), ws.getMonth(), ws.getDate() - i * 7);
        key = ymd(d);
        var end = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 6);
        idx[key] = out.length;
        out.push({ key: key, label: fmtShort(key), tip: 'Minggu ' + fmtShort(key) + ' – ' + fmtShort(ymd(end)), v: 0 });
      }
    } else {
      for (i = 11; i >= 0; i--) {
        d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        key = d.getFullYear() + '-' + pad2(d.getMonth() + 1);
        idx[key] = out.length;
        out.push({ key: key, label: MONTHS[d.getMonth()], tip: MONTHS[d.getMonth()] + ' ' + d.getFullYear(), v: 0 });
      }
    }
    entries.forEach(function (e) {
      if (!e.date) return;
      var k = mode === 'daily' ? e.date : mode === 'weekly' ? ymd(weekStart(parseD(e.date))) : monthKey(e.date);
      if (k in idx) out[idx[k]].v += Number(e.amount) || 0;
    });
    return out;
  }
  function periodSums(entries) {
    var t = todayStr(), wk = ymd(weekStart(new Date())), mk = monthKey(t);
    var r = { day: 0, week: 0, month: 0 };
    entries.forEach(function (e) {
      if (!e.date) return;
      var a = Number(e.amount) || 0;
      if (e.date === t) r.day += a;
      if (e.date >= wk && e.date <= t) r.week += a;
      if (monthKey(e.date) === mk) r.month += a;
    });
    return r;
  }
  function niceMax(v) {
    if (v <= 0) return 1000;
    var p = Math.pow(10, Math.floor(Math.log10(v))), f = v / p;
    var n = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
    return n * p;
  }

  // ---------- hero ----------
  function renderHero() {
    var ok = loadState === 'ready';
    var tot = totals(), baki = Math.max(0, tot.target - tot.current);
    var box = document.getElementById('stats');
    box.textContent = '';
    if (!DEPTS.length) return;
    [
      [ok ? (tot.target > 0 ? (tot.current / tot.target * 100).toFixed(0) : '0') + '%' : '–', 'Pencapaian ' + monthName(viewMonth), false],
      [ok ? rm(tot.current) : '–', 'Jumlah jualan', false],
      [ok ? rm(baki) : '–', 'Baki ke target', false]
    ].forEach(function (s) {
      box.appendChild(el('div', { class: 'stat' + (s[2] ? ' alert' : '') }, [el('div', { class: 'n', text: s[0] }), el('div', { class: 'l', text: s[1] })]));
    });
  }

  function renderRole() {
    var r = document.getElementById('role');
    r.textContent = '';
    if (!sesi || document.body.classList.contains('luar')) return;
    if (loadState !== 'ready') { if (loadState !== 'loading') r.appendChild(el('span', { class: 'rolechip' }, [el('span', { text: sesi.user.email }), el('button', { type: 'button', text: 'Log keluar', onclick: function () { sb.auth.signOut({ scope: 'local' }); } })])); return; }
    var nama = isOwner ? 'Pengurus' : akses.nama || akses.email;
    r.appendChild(el('span', { class: 'rolechip' }, [
      el('span', { text: nama }),
      akses && akses.tel && !isOwner ? null : el('button', { type: 'button', text: 'Kata laluan', onclick: function () { tunjukLogin('pwPanel'); } }),
      el('button', { type: 'button', text: 'Log keluar', onclick: function () { sb.auth.signOut({ scope: 'local' }); } })
    ]));
  }

  // ---------- tabs ----------
  function renderTabs() {
    var wrap = document.getElementById('tabs');
    wrap.textContent = '';
    if (loadState !== 'ready') return;
    (canSeeOverview() ? ['Overview'] : []).concat(DEPTS, projekTahun().length ? [SP] : [], isOwner ? [TETAPAN] : []).forEach(function (d) {
      var b = el('button', { class: 'tab', type: 'button', role: 'tab', 'aria-selected': String(d === activeTab), onclick: function () { activeTab = d; streamFilter = 'all'; renderAll(); } }, [el('span', { text: d })]);
      wrap.appendChild(b);
    });
  }

  // ---------- simpan ----------
  function semak(r) { if (r.error) throw r.error; return r.data; }
  // RLS menolak ubah/padam secara senyap (0 baris), jadi bilangan baris disemak
  function semakBaris(r) { var d = semak(r); if (!d || !d.length) throw { code: '42501' }; return d; }
  function addEntry(dept, date, amount, note, stream) {
    return sb.from('lk_jualan').insert({ jabatan: KEYS[dept], aliran: stream || '', tarikh: date, jumlah: amount, nota: note || '' })
      .then(semak).then(function () { toast('Jualan ' + rm(amount) + ' direkod'); return muat(); });
  }
  function deleteEntry(e) {
    return sb.from('lk_jualan').delete().eq('id', e.id).select('id').then(semakBaris)
      .then(function () { toast('Rekod dipadam'); return muat(); }).catch(wfail);
  }
  // items: [{ aliran, jumlah }] bagi bulan yang sedang dilihat
  function saveTargets(dept, items) {
    var kod = KEYS[dept], bulan = viewMonth, nx = nextMonth(bulan), rows = [];
    items.forEach(function (it) {
      // Betulkan bulan lepas tanpa mengubah bulan selepasnya
      var ada = state.targets.some(function (t) { return t.jabatan === kod && t.aliran === it.aliran && t.bulan === nx; });
      if (bulan < curMonth() && !ada) rows.push({ bulan: nx, jabatan: kod, aliran: it.aliran, jumlah: targetVal(kod, it.aliran, nx) });
      rows.push({ bulan: bulan, jabatan: kod, aliran: it.aliran, jumlah: it.jumlah });
    });
    return sb.from('lk_target').upsert(rows, { onConflict: 'bulan,jabatan,aliran' }).select('bulan').then(semakBaris)
      .then(function () { toast('Target ' + monthName(bulan) + ' disimpan'); return muat(); }).catch(wfail);
  }

  // ---------- jualan: paparan ----------
  function progressTrack(pct, cls) {
    var shown = Math.min(pct, 100);
    return el('div', {}, [
      el('div', { class: 'track', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': shown.toFixed(0) }, [
        el('div', { class: 'fill ' + cls, style: 'width:' + shown + '%' }),
        el('div', { class: 'tick', style: 'left:50%' }), el('div', { class: 'tick', style: 'left:80%' })
      ]),
      el('div', { class: 'scale', 'aria-hidden': 'true' }, [el('span', { style: 'left:50%', text: '50%' }), el('span', { style: 'left:80%', text: '80%' })])
    ]);
  }
  function remainText(target, current) {
    var r = target - current;
    return target <= 0 ? 'Target belum ditetapkan oleh pemilik.' : (r > 0 ? 'Baki untuk capai target: ' + rm(r) : 'Target dicapai. Lebihan: ' + rm(-r));
  }
  function streamCard(dept, s) {
    var tg = streamTarget(dept, s), cu = streamSum(dept, s);
    var pc = tg > 0 ? cu / tg * 100 : 0, lv = levelOf(pc);
    return el('div', { class: 'stream' }, [
      el('div', { class: 'stream-top' }, [
        el('h3', { text: s.label }),
        el('span', { class: 'muted', text: 'Target ' + rm(tg) })
      ]),
      el('div', { class: 'sales-figure' }, [
        el('span', { class: 'big', text: rm(cu) }),
        el('span', { class: 'badge ' + lv.cls }, [svgIcon(lv.icon), el('span', { text: pc.toFixed(1) + '%' })])
      ]),
      progressTrack(pc, lv.cls),
      el('div', { class: 'remain', text: remainText(tg, cu) })
    ]);
  }
  // ---------- prestasi bulanan (Overview) ----------
  var prestasiMod = 'pct'; // pct | rm
  function angkaBulan(kod, m) {
    var s = STREAMS[kod], semua = state.log.filter(function (e) { return e.dept === kod && e.date.slice(0, 7) === m; });
    return { jual: jumlahkan(semua), sasar: s ? s.reduce(function (a, x) { return a + targetVal(kod, x.k, m); }, 0) : targetVal(kod, '', m) };
  }
  function panelBulanan() {
    var th = viewMonth.slice(0, 4), cm = curMonth(), ada = monthsAvailable().filter(function (m) { return m.slice(0, 4) === th; });
    var bulan = [], mula = +ada[ada.length - 1].slice(5);
    for (var i = mula; i <= 12; i++) bulan.push(th + '-' + pad2(i));
    var penuh = bulan.filter(function (m) { return m < cm; }); // bulan semasa belum lengkap, jadi tidak masuk purata dan trend
    function pct(x) { return x.sasar > 0 ? x.jual / x.sasar * 100 : null; }
    function tanda(v) { return v === null ? '\u2013' : v.toFixed(0) + '%'; }
    function baris(nama, ambil, dept) {
      var data = {}; bulan.forEach(function (m) { if (m <= cm) data[m] = ambil(m); });
      var j = penuh.reduce(function (a, m) { a.jual += data[m].jual; a.sasar += data[m].sasar; return a; }, { jual: 0, sasar: 0 });
      var a = pct(data[penuh[penuh.length - 2]] || {}), b = pct(data[penuh[penuh.length - 1]] || {});
      if (a === undefined) a = null; if (b === undefined) b = null;
      var beza = penuh.length > 1 && a !== null && b !== null ? Math.round(b) - Math.round(a) : null;
      var tr = el('tr', { class: dept ? '' : 'jumlah' }, [el('th', { scope: 'row', text: nama })]);
      bulan.forEach(function (m) {
        var x = data[m]; if (!x) { tr.appendChild(el('td', { class: 'kosong', text: '\u00b7' })); return; }
        var v = pct(x), teks = prestasiMod === 'rm' ? rmShort(x.jual) : tanda(v);
        var cls = m === cm ? 'semasa' : v === null ? 'muted' : levelOf(v).cls;
        var tajuk = nama + ', ' + monthName(m) + ': ' + rm(x.jual) + ' daripada ' + rm(x.sasar) + ' (' + tanda(v) + ')';
        tr.appendChild(el('td', {}, [el('button', { type: 'button', class: 'sel ' + cls, title: tajuk, 'aria-label': tajuk, text: teks, onclick: function () {
          if (dept) activeTab = dept;
          setMonth(m); window.scrollTo({ top: 0, behavior: 'smooth' });
        } })]));
      });
      tr.appendChild(el('td', { class: 'ringkas', text: penuh.length ? (prestasiMod === 'rm' ? rmShort(j.jual) : tanda(pct(j))) : '\u2013' }));
      tr.appendChild(el('td', { class: 'ringkas' }, [beza === null ? el('span', { class: 'muted', text: '\u2013' }) :
        el('span', { class: 'st ' + (beza > 0 ? 'good' : beza < 0 ? 'bad' : 'muted'), text: beza > 0 ? '\u25B2 naik ' + beza : beza < 0 ? '\u25BC turun ' + (-beza) : 'sama' })]));
      return tr;
    }
    var seg = el('div', { class: 'seg', role: 'group', 'aria-label': 'Unit prestasi' });
    [['pct', '% target'], ['rm', 'RM']].forEach(function (u) {
      seg.appendChild(el('button', { type: 'button', text: u[1], 'aria-pressed': String(prestasiMod === u[0]), onclick: function () { prestasiMod = u[0]; renderSales(); } }));
    });
    var tb = el('tbody', {}, DEPTS.map(function (d) { return baris(d, function (m) { return angkaBulan(KEYS[d], m); }, d); }));
    tb.appendChild(baris('Keseluruhan', function (m) {
      return DEPTS.reduce(function (a, d) { var x = angkaBulan(KEYS[d], m); a.jual = Math.round((a.jual + x.jual) * 100) / 100; a.sasar += x.sasar; return a; }, { jual: 0, sasar: 0 });
    }, null));
    var kepala = el('tr', {}, [el('th', { scope: 'col', text: 'Jabatan' })].concat(bulan.map(function (m) {
      return el('th', { scope: 'col', class: m === cm ? 'kini' : '', text: MONTHS[+m.slice(5) - 1] });
    }), [el('th', { scope: 'col', text: prestasiMod === 'rm' ? 'Jumlah' : 'Purata' }), el('th', { scope: 'col', text: 'Trend' })]));
    var dua = penuh.slice(-2).map(function (m) { return MONTHS[+m.slice(5) - 1]; });
    return el('div', { class: 'log' }, [
      el('div', { class: 'topbar' }, [el('div', {}, [el('h3', { text: 'Prestasi bulanan ' + th }), el('div', { class: 'muted', text: 'Tekan mana-mana bulan untuk lihat butiran jabatan itu.' })]), el('div', { class: 'ctrls' }, [seg, el('button', { class: 'btn small', type: 'button', text: 'Muat turun Excel ' + th, onclick: function () { muatExcel(th); } })])]),
      el('div', { class: 'pb-scroll' }, [el('table', { class: 'pb' }, [el('thead', {}, [kepala]), tb])]),
      el('div', { class: 'legend pb-nota' }, [
        el('span', {}, [el('i', { class: 'pg' }), document.createTextNode('80% ke atas')]), el('span', {}, [el('i', { class: 'pw2' }), document.createTextNode('50% hingga 79%')]),
        el('span', {}, [el('i', { class: 'pb2' }), document.createTextNode('Bawah 50%')]), el('span', {}, [el('i', { class: 'ps' }), document.createTextNode('Bulan semasa, belum lengkap')]),
        dua.length === 2 ? el('span', { text: 'Trend: beza mata peratus ' + dua[0] + ' ke ' + dua[1] }) : null
      ])
    ]);
  }

  function renderSales() {
    var p = document.getElementById('salesPanel');
    p.textContent = '';
    var f = figures(activeTab);
    var pct = f.target > 0 ? (f.current / f.target) * 100 : 0;
    var shown = Math.min(pct, 100);
    var st = levelOf(pct);
    var entries = scopedLog(activeTab);

    var arch = isArchiveView();
    var mSel = el('select', { id: 'monthSel', 'aria-label': 'Pilih bulan' });
    monthsAvailable().forEach(function (m) {
      mSel.appendChild(el('option', { value: m, text: monthName(m) + (m === curMonth() ? ' (semasa)' : ' (arkib)') }));
    });
    mSel.value = viewMonth;
    mSel.addEventListener('change', function () { setMonth(mSel.value); });
    document.getElementById('subtitle').textContent = activeTab + ' \u00b7 ' + monthName(viewMonth);
    p.appendChild(el('div', { class: 'sales-head' }, [
      el('div', {}, [
        el('h2', { text: 'Prestasi jualan: ' + activeTab }),
        el('div', { class: 'muted', text: (activeTab === 'Overview' ? 'Jumlah semua jabatan' : 'Jumlah rekod jualan jabatan ini') + ' bagi ' + monthName(viewMonth) })
      ]),
      el('div', { class: 'month-box' }, [
        el('div', { class: 'field' }, [el('label', { for: 'monthSel', text: 'Bulan' }), mSel]),
        el('div', { class: 'target-box' }, [el('div', { class: 'muted', text: 'Target' }), el('div', { class: 'v', text: rm(f.target) })])
      ])
    ]));
    if (arch) {
      p.appendChild(el('div', { class: 'arch-note' }, [
        el('span', { class: 'chip gold', text: 'Arkib' }),
        el('span', { text: 'Anda sedang melihat ' + monthName(viewMonth) + (bulanTerbuka(viewMonth) ? '. Rekod masih boleh dibetulkan hingga ' + fmtDate(hariKunci(viewMonth)) + '.' : isOwner ? '. Bulan ini dikunci untuk staf. Hanya pengurus boleh membetulkannya.' : '. Bulan ini sudah dikunci. Minta pengurus jika ada pembetulan.') }),
        el('button', { class: 'btn small', type: 'button', text: 'Kembali ke ' + monthName(curMonth()), onclick: function () { setMonth(curMonth()); } })
      ]));
    }
    var streams = activeTab !== 'Overview' ? streamsOf(activeTab) : null;
    if (streams) {
      p.appendChild(el('div', { class: 'remain', text: 'Jumlah ' + rm(f.current) + ' daripada ' + rm(f.target) + ' (' + pct.toFixed(1) + '%)' }));
      var grid = el('div', { class: 'streams' });
      streams.forEach(function (s) { grid.appendChild(streamCard(activeTab, s)); });
      p.appendChild(grid);
    } else {
      p.appendChild(el('div', { class: 'sales-figure' }, [
        el('span', { class: 'big', text: rm(f.current) }),
        el('span', { class: 'of', text: 'daripada ' + rm(f.target) }),
        el('span', { class: 'badge ' + st.cls }, [svgIcon(st.icon), el('span', { text: pct.toFixed(1) + '% · ' + st.label })])
      ]));
      p.appendChild(progressTrack(pct, st.cls));
      var remain = f.target - f.current;
      p.appendChild(el('div', { class: 'remain', text: remainText(f.target, f.current) }));
    }
    var deptEntries = activeTab === 'Overview' ? state.log : state.log.filter(function (e) { return e.dept === KEYS[activeTab]; });
    var ps = periodSums(deptEntries);
    if (!arch) p.appendChild(el('div', { class: 'periods' }, [
      el('div', {}, [document.createTextNode('Hari ini '), el('b', { text: rm(ps.day) })]),
      el('div', {}, [document.createTextNode('Minggu ini '), el('b', { text: rm(ps.week) })]),
      el('div', {}, [document.createTextNode('Bulan ini '), el('b', { text: rm(ps.month) })])
    ]));

    // Borang rekod jualan
    if (activeTab !== 'Overview' && canEditDept(activeTab) && bolehUbahBulan()) {
      var vmP = viewMonth.split('-'), vmFirst = viewMonth + '-01', vmLast = ymd(new Date(+vmP[0], +vmP[1], 0));
      var dMax = arch ? vmLast : todayStr();
      var dIn = el('input', { type: 'date', id: 'entDate', value: dMax, min: vmFirst, max: dMax });
      var aIn = el('input', { type: 'number', id: 'entAmt', min: '0', step: '0.01', placeholder: '0' });
      var nIn = el('input', { type: 'text', id: 'entNote', maxlength: '120', placeholder: 'Contoh: Closing Surau Al-Huda' });
      var sSel = null;
      if (streams) {
        sSel = el('select', { id: 'entStream' });
        streams.forEach(function (s) { sSel.appendChild(el('option', { value: s.k, text: s.label })); });
        if (streamFilter !== 'all') sSel.value = streamFilter;
      }
      var btnRekod = el('button', { class: 'btn primary', type: 'button', text: 'Rekod jualan' });
      var submit = function () {
        if (btnRekod.disabled) return;
        var a = parseFloat(aIn.value);
        if (!dIn.value) { toast('Pilih tarikh jualan'); return; }
        if (dIn.value.slice(0, 7) !== viewMonth) { toast('Tarikh mesti dalam bulan ' + monthName(viewMonth)); return; }
        if (isNaN(a) || a <= 0) { toast('Masukkan jumlah jualan lebih daripada 0'); aIn.focus(); return; }
        a = Math.round(a * 100) / 100;
        btnRekod.disabled = true;
        var kosong = function () { aIn.value = ''; nIn.value = ''; btnRekod.disabled = false; };
        addEntry(activeTab, dIn.value, a, nIn.value.trim(), sSel ? sSel.value : null).then(function () { kosong(); renderSales(); }, function (e) { btnRekod.disabled = false; wfail(e); });
      };
      btnRekod.addEventListener('click', submit);
      aIn.addEventListener('keydown', function (e) { if (e.key === 'Enter') submit(); });
      nIn.addEventListener('keydown', function (e) { if (e.key === 'Enter') submit(); });
      p.appendChild(el('div', { class: 'edit-row' }, [
        sSel ? el('div', { class: 'field' }, [el('label', { for: 'entStream', text: 'Jenis' }), sSel]) : null,
        el('div', { class: 'field' }, [el('label', { for: 'entDate', text: 'Tarikh' }), dIn]),
        el('div', { class: 'field' }, [el('label', { for: 'entAmt', text: 'Duit diterima (RM)' }), aIn]),
        el('div', { class: 'field grow' }, [el('label', { for: 'entNote', text: 'Nota (pilihan)' }), nIn]),
        btnRekod
      ]));
      p.appendChild(el('div', { class: 'ro-note', style: 'margin-top:8px', text: 'Rekod hanya duit yang sudah diterima. Jangan tulis nama atau no. telefon pelanggan dalam nota.' }));
    }
    if (activeTab !== 'Overview' && canEditTarget(activeTab) && bolehUbahBulan()) {
      var tRow = el('div', { class: 'edit-row' });
      var medan = (streams || [{ k: '', label: '' }]).map(function (s) {
        var inp = el('input', { type: 'number', id: 'tgtIn-' + s.k, min: '0', step: '100', value: String(s.k ? streamTarget(activeTab, s) : f.target) });
        tRow.appendChild(el('div', { class: 'field' }, [el('label', { for: 'tgtIn-' + s.k, text: 'Target ' + (s.label ? s.label + ' ' : '') + '(RM)' }), inp]));
        return { aliran: s.k, inp: inp };
      });
      tRow.appendChild(el('button', { class: 'btn', type: 'button', text: 'Simpan target', onclick: function () {
        var items = medan.map(function (m) { return { aliran: m.aliran, jumlah: parseFloat(m.inp.value) }; });
        if (items.some(function (i) { return isNaN(i.jumlah) || i.jumlah < 0; })) { toast('Masukkan nombor yang sah'); return; }
        saveTargets(activeTab, items);
      } }));
      tRow.appendChild(el('span', { class: 'ro-note', text: 'Untuk ' + monthName(viewMonth) + (arch ? ' sahaja' : ' dan bulan seterusnya') }));
      p.appendChild(tRow);
    }

    // Trend
    var seg = el('div', { class: 'seg', role: 'group', 'aria-label': 'Tempoh carta' });
    [['daily', 'Harian'], ['weekly', 'Mingguan'], ['monthly', 'Bulanan']].forEach(function (m) {
      seg.appendChild(el('button', { type: 'button', text: m[1], 'aria-pressed': String(chartMode === m[0]), onclick: function () { chartMode = m[0]; renderSales(); } }));
    });
    var sub = chartMode === 'daily' ? '30 hari terakhir' : chartMode === 'weekly' ? '12 minggu terakhir (Isnin hingga Ahad)' : '12 bulan terakhir';
    var ctrls = el('div', { class: 'ctrls' }, [seg]);
    if (streams) {
      var sseg = el('div', { class: 'seg', role: 'group', 'aria-label': 'Jenis jualan' });
      [['all', 'Semua']].concat(streams.map(function (s) { return [s.k, s.label]; })).forEach(function (m) {
        sseg.appendChild(el('button', { type: 'button', text: m[1], 'aria-pressed': String(streamFilter === m[0]), onclick: function () { streamFilter = m[0]; renderSales(); } }));
      });
      ctrls.insertBefore(sseg, seg);
    }
    var trend = el('div', { class: 'log' }, [
      el('div', { class: 'topbar' }, [el('div', {}, [el('h3', { text: 'Trend jualan' + (streams && streamFilter !== 'all' ? ': ' + streams.filter(function (s) { return s.k === streamFilter; })[0].label : '') }), el('div', { class: 'muted', text: sub })]), ctrls])
    ]);
    var box = el('div', { class: 'chart-box', id: 'chartBox' });
    trend.appendChild(box);
    p.appendChild(trend);
    drawChart(box, buckets(entries, chartMode));

    // Rekod terkini
    var recent = entries.filter(inView).sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return (b.at || 0) - (a.at || 0);
    });
    var lg = el('div', { class: 'log' }, [el('h3', { text: (arch ? 'Rekod jualan ' : 'Rekod jualan terkini · ') + monthName(viewMonth) + ' (' + recent.length + ' rekod)' })]);
    if (!recent.length) {
      lg.appendChild(el('div', { class: 'chart-empty', text: canEditDept(activeTab) ? 'Belum ada rekod. Isi tarikh dan jumlah di atas untuk rekod jualan pertama.' : 'Belum ada rekod jualan untuk paparan ini.' }));
    } else {
      var list = el('div', { style: 'margin-top:8px;max-height:460px;overflow-y:auto' });
      recent.forEach(function (e) {
        var dept = BYKEY[e.dept] || e.dept;
        var noteEl = el('div', { class: 'note' }, [
          activeTab === 'Overview' ? el('span', { class: 'tag', text: dept }) : null,
          e.stream ? el('span', { class: 'tag', text: streamLabel(e) }) : null,
          el('span', { text: e.note })
        ]);
        var who = el('span', { class: 'who', text: e.nama ? 'oleh ' + e.nama : '' });
        var mayDel = isOwner || (bolehUbahBulan() && punya(e.dept) && (e.lama || e.by === akses.email));
        list.appendChild(el('div', { class: 'log-row' }, [
          el('span', { class: 'd', text: fmtShort(e.date) }),
          el('div', {}, [noteEl, who]),
          el('span', { class: 'amt', text: rm(e.amount) }),
          mayDel ? el('button', { class: 'x', type: 'button', title: 'Padam rekod', 'aria-label': 'Padam rekod ' + rm(e.amount), text: '×', onclick: function (ev) {
            // Dua tekan untuk padam, kerana rekod tidak boleh dipulihkan
            var b = ev.currentTarget;
            if (b.dataset.pasti === '1') { b.disabled = true; deleteEntry(e).then(function () { b.disabled = false; }); return; }
            b.dataset.pasti = '1'; b.textContent = 'Padam?'; b.classList.add('pasti');
            setTimeout(function () { b.dataset.pasti = ''; b.textContent = '\u00d7'; b.classList.remove('pasti'); }, 4000);
          } }) : el('span', {})
        ]));
      });
      lg.appendChild(list);
    }
    // Pecahan (Overview sahaja), diletak selepas trend dan sebelum rekod terkini
    if (activeTab === 'Overview') {
      var bd = el('div', { class: 'breakdown' }, [el('h3', { text: 'Pecahan ikut jabatan' })]);
      DEPTS.forEach(function (d) {
        var tg = targetOf(d), cu = currentOf(d);
        var pc = tg > 0 ? (cu / tg) * 100 : 0;
        var ds = levelOf(pc);
        bd.appendChild(el('button', { class: 'brow', type: 'button', 'aria-label': 'Buka ' + d, onclick: function () { activeTab = d; streamFilter = 'all'; renderAll(); window.scrollTo({ top: 0, behavior: 'smooth' }); } }, [
          el('span', { class: 'nm', text: d }),
          el('div', { class: 'track thin' }, [el('div', { class: 'fill ' + ds.cls, style: 'width:' + Math.min(pc, 100) + '%' })]),
          el('span', { class: 'val', text: pc.toFixed(0) + '% · ' + rm(cu) })
        ]));
      });
      p.appendChild(bd);
      p.appendChild(panelBulanan());
    }
    p.appendChild(lg);
  }



  function drawChart(box, data) {
    box.textContent = '';
    var total = data.reduce(function (a, b) { return a + b.v; }, 0);
    if (total <= 0) {
      box.appendChild(el('div', { class: 'chart-empty', text: 'Belum ada jualan direkod dalam tempoh ini. Setiap rekod jualan harian akan muncul sebagai bar di sini.' }));
      return;
    }
    var W = Math.max(300, Math.round(box.clientWidth || 640)), H = 220;
    var padL = 46, padR = 6, padT = 12, padB = 26;
    var iw = W - padL - padR, ih = H - padT - padB;
    var max = niceMax(Math.max.apply(null, data.map(function (d) { return d.v; })));
    var svg = sv('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': 'Carta bar jualan' });
    [0, 0.5, 1].forEach(function (f) {
      var y = padT + ih - ih * f;
      svg.appendChild(sv('line', { class: f === 0 ? 'baseline' : 'gridline', x1: padL, x2: W - padR, y1: y, y2: y }));
      svg.appendChild(sv('text', { class: 'axis', x: padL - 8, y: y + 4, 'text-anchor': 'end' }, rmShort(max * f)));
    });
    var n = data.length, slot = iw / n, gap = Math.max(2, slot * 0.25), bw = Math.max(2, slot - gap);
    var every = Math.ceil(n / Math.max(2, Math.floor(iw / 64)));
    var tip = el('div', { class: 'tip', hidden: 'hidden' });
    data.forEach(function (d, i) {
      var x = padL + i * slot + gap / 2;
      var h = d.v > 0 ? Math.max(2, ih * d.v / max) : 0;
      var y = padT + ih - h;
      var r = Math.min(4, bw / 2, h);
      var hit = sv('rect', { class: 'hit', x: padL + i * slot, y: padT, width: slot, height: ih, tabindex: '-1' });
      var bar = sv('path', { class: 'barmark', d: h > 0 ? ('M' + x + ',' + (padT + ih) + 'V' + (y + r) + 'Q' + x + ',' + y + ' ' + (x + r) + ',' + y + 'H' + (x + bw - r) + 'Q' + (x + bw) + ',' + y + ' ' + (x + bw) + ',' + (y + r) + 'V' + (padT + ih) + 'Z') : 'M0,0' });
      var show = function () {
        bar.classList.add('on');
        tip.textContent = '';
        tip.appendChild(el('b', { text: rm(d.v) }));
        tip.appendChild(document.createTextNode(d.tip));
        tip.hidden = false;
        var px = (x + bw / 2) / W * box.clientWidth, py = (Math.min(y, padT + ih - 2)) / H * box.clientWidth * (H / W);
        tip.style.left = Math.min(Math.max(px, 60), box.clientWidth - 60) + 'px';
        tip.style.top = py + 'px';
      };
      var hide = function () { bar.classList.remove('on'); tip.hidden = true; };
      hit.addEventListener('mouseenter', show); hit.addEventListener('mouseleave', hide);
      hit.addEventListener('touchstart', show, { passive: true });
      svg.appendChild(hit); svg.appendChild(bar);
      if (i % every === (n - 1) % every) {
        svg.appendChild(sv('text', { class: 'axis', x: x + bw / 2, y: H - 8, 'text-anchor': 'middle' }, d.label));
      }
    });
    box.appendChild(svg);
    box.appendChild(tip);
  }

  // ---------- special project: roadmap penerbitan (pemilik sahaja ubah) ----------
  function phaseStatus(p) {
    var t = todayStr();
    if (p.done) return 'done';
    if (p.end && p.end < t) return 'late';
    if (p.start && p.start <= t) return 'now';
    return 'next';
  }
  var STATUS_TXT = { done: 'Siap', now: 'Sedang berjalan', late: 'Lewat', next: 'Akan datang' };
  var STATUS_CLS = { done: 'good', now: 'gold', late: 'bad', next: 'muted' };
  function daysBetween(a, b) { return Math.round((parseD(b) - parseD(a)) / 86400000); }
  function durLabel(p) {
    var d = daysBetween(p.start, p.end) + 1;
    if (d >= 7 && d % 7 === 0) return (d / 7) + ' minggu';
    return d + ' hari';
  }
  function fmtRange(p) { return fmtShort(p.start) + ' – ' + fmtShort(p.end); }
  function currentPhase(pr) {
    for (var i = 0; i < pr.phases.length; i++) if (!pr.phases[i].done) return i;
    return -1;
  }
  function bookHealth(pr) {
    if (currentPhase(pr) === -1) return { cls: 'good', text: 'Siap' };
    var late = pr.phases.concat(pr.parallel || []).some(function (p) { return phaseStatus(p) === 'late'; });
    return late ? { cls: 'bad', text: 'Lewat jadual' } : { cls: 'good', text: 'Ikut jadual' };
  }
  // Pemilik simpan terus ke projects/<id>. Orang yang dibenarkan simpan salinan dalam spEdits/<id mereka>;
  // paparan guna versi paling baru (ikut masa `at`) bagi setiap projek.
  function saveProject(pr) {
    var doc = clone(pr); delete doc.id;
    return sb.from('lk_projek').update({ data: doc, updated_at: new Date().toISOString() }).eq('id', pr.id).select('id').then(semakBaris).catch(function (e) { wfail(e); cap = ''; muat(); });
  }

  function renderSummary(projs) {
    var target = projs.map(function (p) { return p.target; }).sort()[0];
    var start = projs.map(function (p) { return p.start; }).sort()[0];
    var left = dayDiff(target);
    var books = el('div', { class: 'rm-books' });
    projs.forEach(function (pr) {
      var ci = currentPhase(pr), h = bookHealth(pr);
      var seg = el('div', { class: 'segbar', 'aria-hidden': 'true' });
      pr.phases.forEach(function (p) { var s = phaseStatus(p); seg.appendChild(el('span', { class: s === 'next' ? '' : s, title: p.label })); });
      var doneN = pr.phases.filter(function (p) { return p.done; }).length;
      var cur = ci === -1 ? null : pr.phases[ci];
      books.appendChild(el('div', { class: 'rm-book' }, [
        el('div', { class: 'rm-book-top' }, [el('h3', { text: pr.name }), el('span', { class: 'chip ' + h.cls, text: h.text })]),
        el('div', { class: 'now-line' }, cur
          ? [document.createTextNode('Fasa ' + (ci + 1) + ' daripada ' + pr.phases.length + ': '), el('b', { text: cur.label.replace(/^Fasa /, '') })]
          : [el('b', { text: 'Semua fasa siap' })]),
        seg,
        el('div', { class: 'muted', text: cur ? doneN + ' fasa siap · fasa semasa tamat ' + fmtDate(cur.end) : 'Buku fizikal diterima' })
      ]));
    });
    return el('div', { class: 'panel' }, [
      el('div', { class: 'rm-top' }, [
        el('div', {}, [
          el('div', { class: 'rm-eyebrow', text: 'Special Project' }),
          el('h2', { text: 'Roadmap Penerbitan Buku' }),
          el('div', { class: 'rm-range', text: projs.length + ' buku · ' + fmtDate(start) + ' hingga ' + fmtDate(target) })
        ]),
        el('div', { class: 'rm-count' }, [
          el('div', { class: 'n', text: left > 0 ? String(left) : left === 0 ? 'Hari ini' : String(-left) }),
          el('div', { class: 'l', text: left > 0 ? 'hari lagi ke buku fizikal' : left === 0 ? 'tarikh buku fizikal' : 'hari selepas tarikh sasaran' })
        ])
      ]),
      books
    ]);
  }

  function renderGantt(projs) {
    var all = [];
    projs.forEach(function (pr) { all = all.concat(pr.phases, pr.parallel || []); });
    var minS = all.map(function (p) { return p.start; }).sort()[0];
    var maxE = all.map(function (p) { return p.end; }).sort().pop();
    var r0 = weekStart(parseD(minS));
    var r1 = weekStart(parseD(maxE)); r1.setDate(r1.getDate() + 7);
    var total = Math.round((r1 - r0) / 86400000);
    function pos(s) { return (Math.round((parseD(s) - r0) / 86400000) / total) * 100; }
    var tPos = pos(todayStr()), showToday = tPos >= 0 && tPos <= 100;
    function grid(track, withToday) {
      for (var d = 0; d < total; d += 7) track.appendChild(el('div', { class: 'rm-wk', style: 'left:' + (d / total * 100) + '%' }));
      if (withToday && showToday) track.appendChild(el('div', { class: 'rm-today', style: 'left:' + tPos + '%' }));
      return track;
    }
    var rm = el('div', { class: 'rm' });
    // Paksi: bulan dan minggu
    var axis = el('div', { class: 'rm-track' });
    var lastMon = -1;
    for (var d = 0; d < total; d += 7) {
      var dt = new Date(r0.getFullYear(), r0.getMonth(), r0.getDate() + d);
      var left = d / total * 100;
      axis.appendChild(el('div', { class: 'rm-wk', style: 'left:' + left + '%' }));
      axis.appendChild(el('div', { class: 'rm-tick', style: 'left:' + left + '%', text: String(dt.getDate()) }));
      if (dt.getMonth() !== lastMon) {
        lastMon = dt.getMonth();
        axis.appendChild(el('div', { class: 'rm-mon', style: 'left:' + left + '%', text: MONTHS[lastMon] + ' ' + dt.getFullYear() }));
      }
    }
    if (showToday) {
      axis.appendChild(el('div', { class: 'rm-today', style: 'left:' + tPos + '%;top:auto;height:12px;bottom:0' }));
      axis.appendChild(el('div', { class: 'rm-tlabel', style: 'left:' + tPos + '%', text: 'Hari ini' }));
    }
    rm.appendChild(el('div', { class: 'rm-row rm-axis' }, [el('div', { class: 'rm-lab muted', text: 'Minggu bermula (Isnin)' }), axis]));

    function barRow(p, i, isPar) {
      var s = phaseStatus(p);
      var track = grid(el('div', { class: 'rm-track' }), true);
      var l = pos(p.start), w = pos(ymd(new Date(parseD(p.end).getTime() + 86400000))) - l;
      track.appendChild(el('div', { class: 'rm-bar ' + s + (isPar ? ' thin' : ''), style: 'left:' + l + '%;width:' + w + '%', title: p.label + ': ' + fmtRange(p) + ' (' + durLabel(p) + ') · ' + STATUS_TXT[s] }));
      if (p.milestone) {
        var mp = pos(ymd(new Date(parseD(p.end).getTime() + 86400000)));
        track.appendChild(el('div', { class: 'rm-ms' + (p.done ? ' done' : ''), style: 'left:' + mp + '%', title: 'Milestone: ' + p.milestone + ' (' + fmtDate(p.end) + ')' }));
      }
      var name = el('div', { class: 'pn' }, [isPar ? null : el('span', { class: 'num', text: String(i + 1) }), document.createTextNode(p.label.replace(/^Fasa /, ''))]);
      return el('div', { class: 'rm-row' + (isPar ? ' rm-par' : '') }, [
        el('div', { class: 'rm-lab' }, [name, el('div', { class: 'pd', text: fmtRange(p) + ' · ' + durLabel(p) })]),
        track
      ]);
    }
    projs.forEach(function (pr) {
      var h = bookHealth(pr);
      var gt = el('div', { class: 'rm-track' }, [el('span', { class: 'chip ' + h.cls, text: h.text }), el('span', { class: 'muted', text: 'Sasaran buku fizikal: ' + fmtDate(pr.target) })]);
      rm.appendChild(el('div', { class: 'rm-row rm-group' }, [el('div', { class: 'rm-lab' }, [el('h3', { text: pr.name })]), gt]));
      pr.phases.forEach(function (p, i) { rm.appendChild(barRow(p, i, false)); });
      if (pr.parallel && pr.parallel.length) {
        rm.appendChild(el('div', { class: 'rm-row rm-sub' }, [el('div', { class: 'rm-lab', text: 'Kerja selari' }), grid(el('div', { class: 'rm-track' }), true)]));
        pr.parallel.forEach(function (p) { rm.appendChild(barRow(p, 0, true)); });
      }
    });
    var legend = el('div', { class: 'legend' }, [
      el('span', {}, [el('i', { class: 'done' }), document.createTextNode('Siap')]),
      el('span', {}, [el('i', { class: 'now' }), document.createTextNode('Sedang berjalan')]),
      el('span', {}, [el('i', { class: 'late' }), document.createTextNode('Lewat')]),
      el('span', {}, [el('i', { class: 'next' }), document.createTextNode('Akan datang')]),
      el('span', {}, [el('i', { class: 'ms' }), document.createTextNode('Milestone')]),
      el('span', {}, [el('i', { class: 'today' }), document.createTextNode('Hari ini')])
    ]);
    return el('div', { class: 'panel' }, [
      el('div', { class: 'topbar' }, [el('div', {}, [el('h2', { text: 'Garis masa fasa' }), el('div', { class: 'muted', text: 'Halakan tetikus pada bar untuk lihat tarikh dan tempoh.' })]), legend]),
      el('div', { class: 'rm-scroll' }, [rm])
    ]);
  }

  function renderMilestones(projs) {
    // Kumpul milestone yang sama (tarikh + nama) merentas buku
    var map = {}, order = [];
    projs.forEach(function (pr) {
      pr.phases.forEach(function (p) {
        if (!p.milestone) return;
        var k = p.end + '|' + p.milestone;
        if (!map[k]) { map[k] = { date: p.end, label: p.milestone, critical: !!p.critical, note: p.note || '', books: [] }; order.push(k); }
        map[k].books.push({ name: pr.name, done: p.done });
      });
    });
    order.sort();
    var list = el('div', { class: 'ms-list' });
    order.forEach(function (k) {
      var m = map[k], allDone = m.books.every(function (b) { return b.done; });
      var d = dayDiff(m.date);
      var chip = allDone ? { cls: 'good', text: 'Selesai' }
        : d < 0 ? { cls: 'bad', text: 'Lewat ' + (-d) + ' hari' }
        : d === 0 ? { cls: 'warn', text: 'Hari ini' }
        : d <= 7 ? { cls: 'warn', text: 'Dalam ' + d + ' hari' }
        : { cls: 'muted', text: 'Dalam ' + d + ' hari' };
      var who = m.books.length === projs.length && projs.length > 1 ? 'Semua buku' : m.books.map(function (b) { return b.name; }).join(', ');
      var pend = m.books.filter(function (b) { return !b.done; });
      if (!allDone && pend.length < m.books.length) who += ' (belum: ' + pend.map(function (b) { return b.name; }).join(', ') + ')';
      var dayName = '';
      try { dayName = parseD(m.date).toLocaleDateString('ms-MY', { weekday: 'long' }); } catch (e) {}
      list.appendChild(el('div', { class: 'ms-row' + (m.critical && !allDone ? ' critical' : '') }, [
        el('div', { class: 'ms-date' }, [document.createTextNode(fmtShort(m.date)), el('small', { text: dayName })]),
        el('div', { class: 'ms-what' }, [
          el('div', { class: 't', text: m.label + (m.critical ? ' ★' : '') }),
          el('div', { class: 'd', text: (m.note ? m.note + ' · ' : '') + who })
        ]),
        el('span', { class: 'chip ' + chip.cls, text: chip.text })
      ]));
    });
    return el('div', { class: 'panel' }, [
      el('div', { class: 'topbar' }, [el('div', {}, [el('h2', { text: 'Key milestones' }), el('div', { class: 'muted', text: '★ Titik kritikal: lewat di sini akan menolak tarikh buku fizikal.' })])]),
      list
    ]);
  }

  function renderEditor(pr) {
    var tb = el('tbody');
    function row(p, idx, key) {
      var sId = 'ed-' + pr.id + '-' + key + idx;
      var sIn = el('input', { type: 'date', id: sId + '-s', value: p.start || '', 'aria-label': 'Tarikh mula: ' + p.label });
      var eIn = el('input', { type: 'date', id: sId + '-e', value: p.end || '', 'aria-label': 'Tarikh tamat: ' + p.label });
      var cb = el('input', { type: 'checkbox', id: sId + '-d', 'aria-label': 'Tanda siap: ' + p.label });
      cb.checked = !!p.done;
      function commit() {
        if (sIn.value && eIn.value && eIn.value < sIn.value) { toast('Tarikh tamat mesti selepas tarikh mula'); eIn.value = p.end; return; }
        p.start = sIn.value || p.start; p.end = eIn.value || p.end;
        renderProjects(); renderHero(); saveProject(pr);
      }
      sIn.addEventListener('change', commit); eIn.addEventListener('change', commit);
      cb.addEventListener('change', function () {
        p.done = cb.checked; p.doneOn = cb.checked ? todayStr() : '';
        renderProjects(); renderHero(); saveProject(pr);
        toast(p.label + (p.done ? ' ditanda siap' : ' dibuka semula'));
      });
      var s = phaseStatus(p);
      return el('tr', {}, [
        el('td', { text: (key === 'p' ? (idx + 1) + '. ' : '') + p.label }),
        el('td', {}, [sIn]), el('td', {}, [eIn]),
        el('td', {}, [el('span', { class: 'chip ' + STATUS_CLS[s], text: STATUS_TXT[s] })]),
        el('td', { class: 'c' }, [cb])
      ]);
    }
    pr.phases.forEach(function (p, i) { tb.appendChild(row(p, i, 'p')); });
    if (pr.parallel && pr.parallel.length) {
      tb.appendChild(el('tr', { class: 'grp' }, [el('td', { colspan: '5', text: 'Kerja selari' })]));
      pr.parallel.forEach(function (p, i) { tb.appendChild(row(p, i, 'x')); });
    }
    var tbl = el('table', { class: 'ed' }, [
      el('thead', {}, [el('tr', {}, [el('th', { text: 'Fasa' }), el('th', { text: 'Mula' }), el('th', { text: 'Tamat' }), el('th', { text: 'Status' }), el('th', { text: 'Siap' })])]),
      tb
    ]);
    var det = el('details', { class: 'rm-edit', id: 'ed-' + pr.id }, [
      el('summary', { text: 'Kemas kini fasa dan tarikh: ' + pr.name }),
      el('div', { class: 'ed-wrap' }, [tbl])
    ]);
    if (openEditors[pr.id]) det.open = true;
    det.addEventListener('toggle', function () { openEditors[pr.id] = det.open; });
    return det;
  }
  var openEditors = {};

  function renderProjects() {
    var sec = document.getElementById('projectSection');
    sec.textContent = '';
    var projs = projekTahun();
    if (!projs.length) {
      sec.appendChild(el('div', { class: 'panel notice' }, [el('h2', { text: 'Belum ada projek buku' }), el('p', { text: 'Roadmap penerbitan akan dipaparkan di sini sebaik sahaja projek ditambah.' })]));
      document.getElementById('subtitle').textContent = SP;
      return;
    }
    sec.appendChild(renderSummary(projs));
    sec.appendChild(renderGantt(projs));
    sec.appendChild(renderMilestones(projs));
    if (canEditProjects()) projs.forEach(function (pr) { sec.appendChild(renderEditor(pr)); });
    document.getElementById('subtitle').textContent = SP + ': ' + projs.length + ' buku dalam proses' + (canEditProjects() ? '' : ' (paparan sahaja)');
  }

  // ---------- render ----------
  var NOTICES = {
    loading: ['Memuatkan data', 'Sebentar sahaja.'],
    nodb: ['Data tidak dapat dimuatkan', 'Semak sambungan internet, kemudian muat semula halaman ini.'],
    tiada: ['Akses belum diberi', 'Anda sudah log masuk, tetapi e-mel ini belum didaftarkan atau sudah dinyahaktifkan. Hubungi pengurus.']
  };
  function renderAll() {
    var ok = loadState === 'ready';
    if (ok) ensureTab();
    var tet = activeTab === TETAPAN, sp = activeTab === SP || tet;
    var kosong = ok && !activeTab;
    if (kosong) ok = false;
    var notice = document.getElementById('notice');
    notice.hidden = ok;
    if (!ok) {
      var m = kosong ? ['Belum ada jabatan untuk bulan ini', 'Jabatan anda bermula pada Januari 2027. Jika sepatutnya sudah ada, hubungi pengurus.'] : NOTICES[loadState] || NOTICES.loading;
      document.getElementById('noticeTitle').textContent = m[0];
      document.getElementById('noticeText').textContent = m[1];
    }
    document.getElementById('salesPanel').hidden = !ok || sp;
    document.getElementById('projectSection').hidden = !ok || !sp || tet;
    document.getElementById('settingsSection').hidden = !ok || !tet;
    renderTabs(); renderHero(); renderRole();
    if (!ok) { document.getElementById('subtitle').textContent = ''; return; }
    if (tet) renderTetapan();
    else if (sp) renderProjects();
    else renderSales();
  }

  var liveTimer = null;
  function scheduleRender() { clearTimeout(liveTimer); liveTimer = setTimeout(renderLive, 40); }
  function renderLive() {
    if (loadState !== 'ready') { renderAll(); return; }
    ensureTab();
    if (activeTab === TETAPAN) { renderHero(); return; }
    renderHero();
    var ae = document.activeElement;
    var typingSales = ae && ae.tagName === 'INPUT' && document.getElementById('salesPanel').contains(ae);
    var typingProj = ae && ae.tagName === 'INPUT' && document.getElementById('projectSection').contains(ae);
    if (activeTab === SP) { if (!typingProj) renderProjects(); }
    else if (!typingSales) renderSales();
  }
  var rsT = null;
  window.addEventListener('resize', function () {
    clearTimeout(rsT);
    rsT = setTimeout(function () {
      var b = document.getElementById('chartBox');
      if (b && loadState === 'ready' && activeTab !== SP && activeTab !== TETAPAN) drawChart(b, buckets(scopedLog(activeTab), chartMode));
    }, 120);
  });

  // ---------- tetapan (pengurus sahaja) ----------
  var tahunTetapan = null, tetapanMesej = null;
  function kotak(label, checked) {
    var cb = el('input', { type: 'checkbox' }); cb.checked = !!checked;
    return { cb: cb, node: el('label', { class: 'perm' }, [cb, el('span', { text: label })]) };
  }
  function jabatanPilihan() {
    var th = +curMonth().slice(0, 4), m = {}, out = [];
    state.depts.filter(function (d) { return d.tahun >= th; }).sort(function (a, b) { return a.tahun - b.tahun || a.susunan - b.susunan; })
      .forEach(function (d) { if (!m[d.kod]) { m[d.kod] = { kod: d.kod, nama: d.nama }; out.push(m[d.kod]); } else m[d.kod].nama = d.nama; });
    return out;
  }
  function renderTetapan() {
    var sec = document.getElementById('settingsSection');
    sec.textContent = '';
    document.getElementById('subtitle').textContent = 'Tetapan: akses staf dan jabatan';
    Promise.all([sb.from('lk_akses').select('*').order('nama').then(semak), sb.rpc('lk_pin_status').then(semak),
      sb.from('lk_log').select('*').order('id', { ascending: false }).limit(200).then(semak), sb.rpc('lk_status_sandaran').then(semak)]).then(function (r) {
      var staf = r[0], pin = {};
      (r[1] || []).forEach(function (p) { pin[p.email] = p; });
      staf.forEach(function (a) { a.pin = pin[a.email] || null; });
      if (activeTab !== TETAPAN) return;
      sec.textContent = '';
      sec.appendChild(panelStaf(staf));
      sec.appendChild(panelJabatan());
      sec.appendChild(panelSandaran(r[3]));
      sec.appendChild(panelLog(r[2]));
    }).catch(wfail);
  }
  // Staf tanpa e-mel diberi id dalaman, kerana akaun Supabase memerlukan e-mel
  var DOMAIN_TEL = '@laporan-kewangan.invalid';
  function emelTiruan(e) { return (e || '').slice(-DOMAIN_TEL.length) === DOMAIN_TEL; }
  function normTel(t) { var d = String(t || '').replace(/\D/g, ''); return /^60/.test(d) ? '0' + d.slice(2) : /^1/.test(d) ? '0' + d : d; }
  function paparTel(t) { return t ? t.slice(0, 3) + '-' + t.slice(3, -4) + ' ' + t.slice(-4) : ''; }
  function statusPin(a) {
    if (!a.tel) return ['muted', 'Belum ada no. telefon'];
    var p = a.pin;
    if (p && p.dikunci) return ['bad', 'Dikunci: PIN salah terlalu banyak kali'];
    if (p && p.diset_pada) return ['good', 'PIN diset ' + fmtDate(ymd(new Date(p.diset_pada)))];
    if (p && p.buka_hingga && new Date(p.buka_hingga) > new Date()) return ['warn', 'Belum set PIN, boleh diset hingga ' + fmtDate(ymd(new Date(p.buka_hingga)))];
    return ['bad', 'Tempoh set PIN tamat, tekan Reset PIN'];
  }
  function borangStaf(a, baru) {
    var nama = el('input', { type: 'text', value: a.nama || '', maxlength: '60', placeholder: 'Nama', 'aria-label': 'Nama staf' });
    var telIn = el('input', { type: 'tel', value: paparTel(a.tel), maxlength: '20', placeholder: 'No. telefon, contoh 012-345 6789', 'aria-label': 'No. telefon staf', autocomplete: 'off' });
    var emel = el('input', { type: 'email', value: emelTiruan(a.email) ? '' : a.email || '', placeholder: 'E-mel (pilihan)', 'aria-label': 'E-mel staf', autocomplete: 'off' });
    var jab = jabatanPilihan().map(function (d) { var k = kotak(d.nama, (a.jabatan || []).indexOf(d.kod) >= 0); k.kod = d.kod; return k; });
    var semua = kotak('Lihat semua jabatan', a.lihat_semua), tgt = kotak('Ubah target', a.ubah_target), prj = kotak('Edit Special Project', a.edit_projek);
    prj.node.hidden = !projekTahun(curMonth().slice(0, 4)).length;
    var aktif = kotak('Aktif', baru || a.aktif);
    function simpan() {
      var e = emel.value.trim().toLowerCase() || (!baru && emelTiruan(a.email) ? a.email : ''), t = normTel(telIn.value);
      if (!nama.value.trim()) { toast('Isi nama staf'); nama.focus(); return; }
      if (t && !/^01\d{8,9}$/.test(t)) { toast('No. telefon tidak betul, contoh 012-345 6789'); telIn.focus(); return; }
      if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) { toast('E-mel tidak betul'); emel.focus(); return; }
      if (!e && !t) { toast('Isi no. telefon staf'); telIn.focus(); return; }
      if (!e) e = 'staf-' + Array.prototype.map.call(crypto.getRandomValues(new Uint8Array(6)), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('') + DOMAIN_TEL;
      var lama = (a.jabatan || []).filter(function (k) { return !jab.some(function (j) { return j.kod === k; }); });
      var row = { email: e, tel: t || null, nama: nama.value.trim(), jabatan: lama.concat(jab.filter(function (j) { return j.cb.checked; }).map(function (j) { return j.kod; })),
        lihat_semua: semua.cb.checked, ubah_target: tgt.cb.checked, edit_projek: prj.cb.checked, aktif: aktif.cb.checked };
      var q = baru ? sb.from('lk_akses').insert(row) : sb.from('lk_akses').update(row).eq('email', a.email);
      return q.select('email').then(semakBaris).then(function () { toast('Akses ' + row.nama + ' disimpan' + (!baru && e !== a.email ? '. Staf perlu log masuk semula.' : '')); return muat(); }).then(renderTetapan)
        .catch(function (err) { if (err && err.code === '23505') toast('No. telefon atau e-mel ini sudah didaftarkan'); else wfail(err); });
    }
    var tindakan = [el('button', { class: 'btn small primary', type: 'button', text: baru ? 'Tambah staf' : 'Simpan', onclick: simpan })];
    if (!baru && a.tel) tindakan.push(el('button', { class: 'btn small', type: 'button', text: 'Reset PIN', onclick: function (ev) {
      var b = ev.currentTarget;
      if (b.dataset.pasti !== '1') { b.dataset.pasti = '1'; b.textContent = 'Pasti reset PIN?'; return; }
      b.disabled = true;
      sb.rpc('lk_pin_reset', { p_email: a.email }).then(semak).then(function (ok) {
        if (!ok) throw { code: '42501' };
        toast('PIN ' + a.nama + ' direset. Staf pilih PIN baru semasa log masuk.'); renderTetapan();
      }).catch(function (e) { b.disabled = false; wfail(e); });
    } }));
    else if (!baru) tindakan.push(el('button', { class: 'btn small', type: 'button', text: 'Beri kata laluan baru', onclick: function (ev) {
      var b = ev.currentTarget; b.disabled = true;
      sb.functions.invoke('lk-staf', { body: { email: a.email } }).then(function (r) {
        b.disabled = false;
        if (r.error || !r.data || !r.data.kata_laluan) { toast('Tidak dapat cipta kata laluan. Cuba lagi.'); return; }
        tetapanMesej = { email: a.email, nama: a.nama, pw: r.data.kata_laluan }; renderTetapan();
      });
    } }));
    var hasil = null;
    if (!baru && tetapanMesej && tetapanMesej.email === a.email) {
      hasil = el('div', { class: 'arch-note' }, [
        el('span', { text: 'Kata laluan sementara: ' }), el('b', { class: 'pw', text: tetapanMesej.pw }),
        el('span', { class: 'muted', text: 'Dipaparkan sekali sahaja. Staf perlu menukarnya semasa log masuk pertama.' })
      ]);
      tetapanMesej = null;
    }
    return el('div', { class: 'staf' + (!baru && !a.aktif ? ' mati' : '') }, [
      !baru && !a.aktif ? el('div', {}, [el('span', { class: 'chip bad', text: 'Tidak aktif: tidak boleh log masuk' })]) : null,
      el('div', { class: 'staf-id' }, [['Nama', nama], ['No. telefon', telIn], ['E-mel (pilihan)', emel]].map(function (m) { return el('label', { class: 'field' }, [el('span', { text: m[0] }), m[1]]); })),
      el('div', { class: 'perm-boxes' }, jab.map(function (j) { return j.node; })),
      el('div', { class: 'perm-boxes khas' }, [semua.node, tgt.node, prj.node, baru ? null : aktif.node]),
      el('div', { class: 'k-actions' }, tindakan.concat(baru ? [] : [el('span', { class: 'chip ' + statusPin(a)[0], text: statusPin(a)[1] })])), hasil
    ]);
  }
  function panelStaf(staf) {
    var p = el('div', { class: 'panel' }, [
      el('h2', { text: 'Akses staf' }),
      el('div', { class: 'muted', text: 'Isi no. telefon dan tandakan jabatan, kemudian hantar link page ini kepada staf. Staf pilih PIN 6 digit sendiri dalam masa 7 hari.' })
    ]);
    staf.forEach(function (a) { p.appendChild(borangStaf(a, false)); });
    p.appendChild(el('h3', { class: 'anak', text: 'Tambah staf' }));
    p.appendChild(borangStaf({}, true));
    return p;
  }
  function panelJabatan() {
    var kini = +curMonth().slice(0, 4), set = {};
    state.depts.forEach(function (d) { set[d.tahun] = 1; });
    var tahunAda = Object.keys(set).map(Number).sort();
    if (!tahunTetapan) tahunTetapan = tahunAda[tahunAda.length - 1] || kini;
    var sel = el('select', { id: 'thSel' });
    tahunAda.forEach(function (t) { sel.appendChild(el('option', { value: String(t), text: String(t) })); });
    sel.value = String(tahunTetapan);
    sel.addEventListener('change', function () { tahunTetapan = +sel.value; renderTetapan(); });
    var akhir = tahunAda[tahunAda.length - 1] || kini;
    var p = el('div', { class: 'panel' }, [
      el('div', { class: 'sales-head' }, [
        el('div', {}, [el('h2', { text: 'Jabatan ' + tahunTetapan }), el('div', { class: 'muted', text: 'Perubahan hanya terpakai untuk tahun ini. Tahun lain tidak terjejas.' })]),
        el('div', { class: 'month-box' }, [
          el('div', { class: 'field' }, [el('label', { for: 'thSel', text: 'Tahun' }), sel]),
          akhir <= kini ? el('button', { class: 'btn', type: 'button', text: 'Sediakan ' + (akhir + 1), onclick: function () {
            var rows = state.depts.filter(function (d) { return d.tahun === akhir; }).map(function (d) { return { tahun: akhir + 1, kod: d.kod, nama: d.nama, susunan: d.susunan, aliran: d.aliran }; });
            sb.from('lk_jabatan').insert(rows).select('kod').then(semakBaris).then(function () { tahunTetapan = akhir + 1; return muat(); }).then(renderTetapan).catch(wfail);
          } }) : null
        ])
      ])
    ]);
    var rows = state.depts.filter(function (d) { return d.tahun === tahunTetapan; }).sort(function (a, b) { return a.susunan - b.susunan; });
    function pecah(s) {
      var guna = {};
      return s.split(',').map(function (x) { return x.trim(); }).filter(Boolean).map(function (l) {
        var k = kodDari(l), asal = k, n = 2; while (guna[k]) k = (asal + n++).slice(0, 20); guna[k] = 1; return { k: k, label: l };
      });
    }
    function kodDari(s) { var k = s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 18); return k.length < 2 ? 'j_' + k : k; }
    function adaJualan(kod) { return state.log.some(function (e) { return e.dept === kod && +e.date.slice(0, 4) === tahunTetapan; }); }
    function namaSah(n, kod) {
      if (!n || ['overview', SP.toLowerCase(), TETAPAN.toLowerCase()].indexOf(n.toLowerCase()) >= 0) { toast('Masukkan nama jabatan yang sah'); return false; }
      if (rows.some(function (r) { return r.kod !== kod && r.nama.toLowerCase() === n.toLowerCase(); })) { toast('Nama jabatan sudah digunakan'); return false; }
      return true;
    }
    rows.forEach(function (d) {
      var n = el('input', { type: 'text', value: d.nama, maxlength: '40', 'aria-label': 'Nama jabatan' });
      var s = el('input', { type: 'number', value: String(d.susunan), min: '1', step: '1', 'aria-label': 'Susunan', class: 'susun' });
      p.appendChild(el('div', { class: 'jab-row' }, [s, n,
        el('span', { class: 'muted', text: d.aliran.length ? 'Jenis: ' + d.aliran.map(function (x) { return x.label; }).join(', ') : 'Satu target' }),
        el('div', { class: 'k-actions' }, [
          el('button', { class: 'btn small primary', type: 'button', text: 'Simpan', onclick: function () {
            var nm = n.value.trim(); if (!namaSah(nm, d.kod)) return;
            sb.from('lk_jabatan').update({ nama: nm, susunan: parseInt(s.value, 10) || 0 }).eq('tahun', d.tahun).eq('kod', d.kod).select('kod').then(semakBaris)
              .then(function () { toast('Jabatan disimpan'); return muat(); }).then(renderTetapan).catch(wfail);
          } }),
          el('button', { class: 'btn small', type: 'button', text: 'Buang', onclick: function (ev) {
            if (adaJualan(d.kod)) { toast(d.nama + ' sudah ada jualan ' + tahunTetapan + ', jadi tidak boleh dibuang'); return; }
            var b = ev.currentTarget; if (b.dataset.pasti !== '1') { b.dataset.pasti = '1'; b.textContent = 'Pasti buang?'; return; }
            sb.from('lk_jabatan').delete().eq('tahun', d.tahun).eq('kod', d.kod).select('kod').then(semakBaris)
              .then(function () { toast('Jabatan dibuang'); return muat(); }).then(renderTetapan).catch(wfail);
          } })
        ])]));
    });
    var bn = el('input', { type: 'text', id: 'jabBaru', maxlength: '40', placeholder: 'Contoh: Outreach' });
    var ba = el('input', { type: 'text', id: 'jabJenis', maxlength: '120', placeholder: 'Contoh: Kutipan yuran, Program' });
    p.appendChild(el('div', { class: 'edit-row' }, [
      el('div', { class: 'field' }, [el('label', { for: 'jabBaru', text: 'Jabatan baru' }), bn]),
      el('div', { class: 'field grow' }, [el('label', { for: 'jabJenis', text: 'Pecahan jenis jualan (pilihan, asingkan dengan koma)' }), ba]),
      el('button', { class: 'btn primary', type: 'button', text: 'Tambah jabatan', onclick: function () {
        var nm = bn.value.trim(); if (!namaSah(nm, null)) return;
        var kod = kodDari(nm), asal = kod, i = 2;
        while (state.depts.some(function (x) { return x.kod === kod; })) kod = (asal + '_' + i++).slice(0, 20);
        var max = rows.reduce(function (a, r) { return Math.max(a, r.susunan); }, 0);
        sb.from('lk_jabatan').insert({ tahun: tahunTetapan, kod: kod, nama: nm, susunan: max + 1, aliran: pecah(ba.value) }).select('kod').then(semakBaris)
          .then(function () { toast('Jabatan ditambah'); return muat(); }).then(renderTetapan).catch(wfail);
      } })
    ]));
    return p;
  }

  // ---------- Excel, sandaran dan log perubahan ----------
  function simpanFail(blob, nama, jenis) {
    var a = el('a', { href: URL.createObjectURL(blob), download: nama });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 30000);
    return sb.rpc('lk_catat_muat_turun', { p_jenis: jenis }).then(semak).catch(function () {});
  }
  function muatExcel(th) {
    var G = window.LK_XLSX.GAYA, cm = curMonth();
    var bulan = monthsAvailable().filter(function (m) { return m.slice(0, 4) === th; }).reverse();
    function K(v) { return { v: v, s: G.kepala }; }
    var ring = [[{ v: 'Laporan Kewangan Geng Ngaji Global ' + th, s: G.tajuk }], ['Dijana ' + fmtDate(todayStr()) + '. Jualan = duit yang sudah diterima.' + (bulan.indexOf(cm) >= 0 ? ' ' + monthName(cm) + ' belum lengkap.' : '')], [],
      [K('Jabatan'), K('Perkara')].concat(bulan.map(function (m) { return K(monthName(m)); }), [K('Jumlah')])];
    var semua = { j: bulan.map(function () { return 0; }), t: bulan.map(function () { return 0; }) };
    function kumpul(nama, j, t, tebal) {
      var rm = tebal ? G.rmTebal : G.rm, pc = tebal ? G.peratusTebal : G.peratus, tambah = function (a, b) { return Math.round((a + b) * 100) / 100; };
      var sj = j.reduce(tambah, 0), st = t.reduce(tambah, 0), S = function (v, s) { return { v: v, s: s }; };
      ring.push([nama, 'Jualan (RM)'].concat(j.map(function (v) { return S(v, rm); }), [S(sj, G.rmTebal)]));
      ring.push([null, 'Target (RM)'].concat(t.map(function (v) { return S(v, rm); }), [S(st, G.rmTebal)]));
      ring.push([null, 'Pencapaian'].concat(j.map(function (v, i) { return t[i] > 0 ? S(v / t[i], pc) : null; }), [st > 0 ? S(sj / st, G.peratusTebal) : null]));
    }
    DEPTS.forEach(function (d) {
      var x = bulan.map(function (m) { return angkaBulan(KEYS[d], m); });
      x.forEach(function (v, i) { semua.j[i] = Math.round((semua.j[i] + v.jual) * 100) / 100; semua.t[i] += v.sasar; });
      kumpul(d, x.map(function (v) { return v.jual; }), x.map(function (v) { return v.sasar; }));
    });
    kumpul('KESELURUHAN', semua.j, semua.t, true);
    var rekod = [[K('Tarikh'), K('Jabatan'), K('Jenis'), K('Jumlah (RM)'), K('Nota'), K('Direkod oleh')]].concat(
      state.log.filter(function (e) { return e.date.slice(0, 4) === th; }).sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; }).map(function (e) {
        return [{ v: e.date, s: G.tarikh }, BYKEY[e.dept] || e.dept, e.stream ? streamLabel(e) : '', { v: e.amount, s: G.rm }, e.note || '', e.nama || ''];
      }));
    var blob = window.LK_XLSX.buat([{ nama: 'Ringkasan', lebar: [20, 14].concat(bulan.map(function () { return 16; }), [16]), baris: ring }, { nama: 'Rekod jualan', lebar: [12, 18, 16, 14, 46, 22], baris: rekod }]);
    simpanFail(blob, 'Laporan-Kewangan-GNG-' + th + '.xlsx', 'Excel ' + th); toast('Excel ' + th + ' dimuat turun');
  }
  function masaPendek(s) { var d = new Date(s); return fmtShort(ymd(d)) + ', ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  function panelSandaran(s) {
    s = s || {};
    var lama = !s.muat_turun || new Date() - new Date(s.muat_turun) > 30 * 864e5;
    return el('div', { class: 'panel' }, [
      el('h2', { text: 'Sandaran data' }),
      el('div', { class: 'muted', text: 'Salinan automatik dibuat setiap hari, 2:30 pagi, dan disimpan 60 hari.' + (s.terakhir ? ' Terakhir: ' + masaPendek(s.terakhir) + '.' : '') }),
      el('div', { class: 'k-actions', style: 'justify-content:flex-start;margin-top:14px' }, [
        el('button', { class: 'btn primary', type: 'button', text: 'Muat turun sandaran penuh', onclick: function (ev) {
          var b = ev.currentTarget, nama = ['lk_jualan', 'lk_target', 'lk_jabatan', 'lk_projek', 'lk_akses']; b.disabled = true;
          Promise.all([semuaBaris('lk_jualan', ['tarikh', 'id']), semuaBaris('lk_target', ['bulan', 'jabatan', 'aliran']), semuaBaris('lk_jabatan', ['tahun', 'kod']), semuaBaris('lk_projek', ['id']), semuaBaris('lk_akses', ['email']), semuaBaris('lk_log', ['id'])]).then(function (r) {
            var o = { dijana: new Date().toISOString() }; nama.concat('lk_log').forEach(function (n, i) { o[n] = r[i]; });
            return simpanFail(new Blob([JSON.stringify(o, null, 1)], { type: 'application/json' }), 'Sandaran-Laporan-Kewangan-' + todayStr() + '.json', 'sandaran');
          }).then(function () { toast('Sandaran dimuat turun. Simpan di tempat selamat.'); renderTetapan(); }).catch(function (e) { b.disabled = false; wfail(e); });
        } }),
        el('span', { class: 'chip ' + (lama ? 'warn' : 'good'), text: s.muat_turun ? 'Kali terakhir ' + fmtDate(ymd(new Date(s.muat_turun))) : 'Belum pernah dimuat turun' })
      ]),
      el('div', { class: 'ro-note', style: 'margin-top:10px', text: 'Muat turun sekali sebulan dan simpan di luar sistem ini. Fail mengandungi no. telefon staf, jadi jangan kongsi.' })
    ]);
  }
  var logJenis = 'semua';
  function ayatLog(x) {
    var b = x.butiran || {}, l = b.lama || {}, n = b.baru || {}, d = b.baru || b.lama || {};
    var kata = { tambah: 'menambah', ubah: 'mengubah', padam: 'memadam', pulih: 'memulihkan' }[x.tindakan] || x.tindakan;
    function jab(k, th) { var r = state.depts.filter(function (z) { return z.kod === k && (!th || z.tahun === +th); })[0]; return r ? r.nama : namaTerakhir(k); }
    if (x.tindakan === 'pin_set') return 'menetapkan PIN';
    if (x.tindakan === 'pin_reset') return 'mereset PIN ' + (b.staf || '');
    if (x.tindakan === 'muat_turun') return 'memuat turun ' + (b.jenis || 'fail');
    if (x.jadual === 'lk_jualan') return kata + ' jualan ' + rm(Number(d.jumlah)) + ' \u00b7 ' + jab(d.jabatan, String(d.tarikh).slice(0, 4)) + ' \u00b7 ' + fmtDate(d.tarikh) + (d.nota ? ' \u00b7 ' + d.nota : '');
    if (x.jadual === 'lk_target') return 'menetapkan target ' + jab(d.jabatan, d.bulan.slice(0, 4)) + (d.aliran ? ' (' + streamLabel({ date: d.bulan + '-01', dept: d.jabatan, stream: d.aliran }) + ')' : '') + ' ' + monthName(d.bulan) + ': ' + (b.lama ? rm(Number(l.jumlah)) + ' \u2192 ' : '') + rm(Number(n.jumlah));
    if (x.jadual === 'lk_akses') {
      var u = [];
      if (b.lama && b.baru) {
        if (l.nama !== n.nama) u.push('nama'); if (n.tel_ditukar) u.push('no. telefon'); if (n.emel_ditukar) u.push('e-mel');
        if (JSON.stringify(l.jabatan) !== JSON.stringify(n.jabatan)) u.push('jabatan: ' + ((n.jabatan || []).map(function (k) { return jab(k); }).join(', ') || 'tiada'));
        [['lihat_semua', 'lihat semua'], ['ubah_target', 'ubah target'], ['edit_projek', 'edit projek'], ['aktif', 'aktif']].forEach(function (p) { if (l[p[0]] !== n[p[0]]) u.push(p[1] + ': ' + (n[p[0]] ? 'ya' : 'tidak')); });
      }
      return kata + ' akses staf ' + (d.nama || '') + (u.length ? ' (' + u.join('; ') + ')' : '');
    }
    if (x.jadual === 'lk_jabatan') return kata + ' jabatan ' + (d.nama || '') + ' ' + (d.tahun || '');
    return kata + ' projek ' + ((d.data || {}).name || d.id || '');
  }
  function panelLog(log) {
    var p = el('div', { class: 'panel' }), isi = el('div', { class: 'jejak' });
    var J = [['semua', 'Semua'], ['lk_jualan', 'Jualan'], ['lk_target', 'Target'], ['lain', 'Akses & lain-lain']];
    var seg = el('div', { class: 'seg', role: 'group', 'aria-label': 'Jenis log' });
    function lukis() {
      seg.textContent = ''; isi.textContent = '';
      J.forEach(function (j) { seg.appendChild(el('button', { type: 'button', text: j[1], 'aria-pressed': String(logJenis === j[0]), onclick: function () { logJenis = j[0]; lukis(); } })); });
      var senarai = log.filter(function (x) { return logJenis === 'semua' || (logJenis === 'lain' ? ['lk_jualan', 'lk_target'].indexOf(x.jadual) < 0 : x.jadual === logJenis); });
      if (!senarai.length) isi.appendChild(el('div', { class: 'chart-empty', text: 'Belum ada perubahan direkod.' }));
      senarai.forEach(function (x) {
        var hilang = x.jadual === 'lk_jualan' && x.tindakan === 'padam' && !state.log.some(function (e) { return e.id === x.butiran.lama.id; });
        isi.appendChild(el('div', { class: 'jejak-row' }, [
          el('span', { class: 'd', text: masaPendek(x.masa) }),
          el('span', { class: x.tindakan === 'padam' ? 'st bad' : '' }, [el('b', { text: x.nama + ' ' }), document.createTextNode(ayatLog(x))]),
          hilang ? el('button', { class: 'btn small', type: 'button', text: 'Pulihkan', onclick: function (ev) {
            var b = ev.currentTarget; b.disabled = true;
            sb.rpc('lk_pulih', { p_id: x.id }).then(semak).then(function (ok) { if (!ok) throw {}; toast('Rekod dipulihkan'); return muat(); }).then(renderTetapan).catch(function (e) { b.disabled = false; wfail(e); });
          } }) : null
        ]));
      });
    }
    p.appendChild(el('div', { class: 'topbar' }, [el('div', {}, [el('h2', { text: 'Log perubahan' }), el('div', { class: 'muted', text: '200 perubahan terkini. Log tidak boleh diubah atau dipadam oleh sesiapa dalam sistem ini.' })]), seg]));
    p.appendChild(isi); lukis(); return p;
  }

  // ---------- data ----------
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  // PostgREST memulangkan paling banyak 1000 baris setiap panggilan
  function semuaBaris(jadual, susun) {
    var out = [];
    function hal(n) {
      var q = sb.from(jadual).select('*');
      susun.forEach(function (c) { q = q.order(c); });
      return q.range(n, n + 999).then(semak).then(function (d) { out = out.concat(d); return d.length === 1000 ? hal(n + 1000) : out; });
    }
    return hal(0);
  }
  var cap = '', giliran = 0;
  function muat() {
    var g = ++giliran;
    return Promise.all([
      semuaBaris('lk_jabatan', ['tahun', 'susunan', 'kod']), semuaBaris('lk_jualan', ['tarikh', 'id']),
      semuaBaris('lk_target', ['bulan', 'jabatan', 'aliran']), semuaBaris('lk_projek', ['id'])
    ]).then(function (r) {
      if (g !== giliran || !sesi) return;
      var baru = JSON.stringify(r);
      if (baru === cap && loadState === 'ready') return;
      cap = baru;
      state.depts = r[0];
      state.log = r[1].map(function (x) {
        return { id: x.id, dept: x.jabatan, stream: x.aliran || null, date: x.tarikh, amount: Number(x.jumlah), note: x.nota, by: x.oleh_email, nama: x.oleh_nama, lama: !!x.id_lama, at: Date.parse(x.created_at) };
      });
      state.targets = r[2];
      state.projects = r[3].map(function (x) { var v = clone(x.data); v.id = x.id; v.parallel = Array.isArray(v.parallel) ? v.parallel : []; return v; })
        .filter(function (v) { return Array.isArray(v.phases) && v.phases.length; })
        .sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
      var pertama = loadState !== 'ready', f = streamFilter;
      loadState = 'ready';
      applyYear(); if (!pertama) streamFilter = f;
      if (pertama) renderAll(); else { renderTabs(); renderLive(); }
    }).catch(function (e) {
      if (g !== giliran) return;
      if (loadState !== 'ready') { loadState = 'nodb'; renderAll(); } else toast('Sambungan terputus. Data mungkin belum terkini.');
    });
  }
  // App di telefon boleh terbuka berhari-hari: tarikh borang dan bulan semasa mesti ikut hari sebenar
  var hariAkhir = todayStr();
  function semakHari() {
    var h = todayStr(); if (h === hariAkhir) return;
    var ikut = viewMonth === hariAkhir.slice(0, 7); hariAkhir = h;
    document.getElementById('today').textContent = longToday();
    document.getElementById('trialNote').hidden = h >= CFG.MULA;
    if (ikut) setMonth(curMonth()); else renderAll();
  }
  function segar() { if (sesi && loadState === 'ready' && !document.hidden) { semakHari(); muat(); } }
  setInterval(segar, 45000);
  document.addEventListener('visibilitychange', segar);

  // ---------- log masuk ----------
  function tunjukLogin(mod) {
    document.body.classList.toggle('luar', !!mod);
    if (mod === 'loginPanel') pinBaru(false);
    ['loginPanel', 'pwPanel'].forEach(function (id) { document.getElementById(id).hidden = id !== mod; });
  }
  // Kali pertama: PIN ditaip dua kali sebelum disimpan
  function pinBaru(ya) {
    var pf = document.getElementById('pinForm');
    document.getElementById('masukTajuk').textContent = ya ? 'Set PIN anda' : 'Log masuk';
    document.getElementById('masukNota').textContent = ya ? 'Ini kali pertama anda log masuk. Taip semula PIN yang sama untuk sahkan, dan ingat PIN ini.' : 'Guna no. telefon yang didaftarkan oleh pengurus. Kali pertama, pilih sendiri PIN 6 digit.';
    document.getElementById('ulangKotak').hidden = document.getElementById('pinBatal').hidden = !ya;
    document.getElementById('pinBtn').textContent = ya ? 'Simpan PIN dan masuk' : 'Masuk';
    pf.tel.readOnly = pf.pin.readOnly = ya;
    pf.pinUlang.value = ''; if (!ya) pf.pin.value = '';
    document.getElementById('pinMsg').textContent = '';
  }
  function setupPin() {
    var pf = document.getElementById('pinForm'), lf = document.getElementById('loginForm'), msg = document.getElementById('pinMsg'), btn = document.getElementById('pinBtn');
    pf.tel.value = lsGet('lk-tel') || '';
    document.getElementById('keEmel').addEventListener('click', function () { pinBaru(false); pf.hidden = true; lf.hidden = false; });
    document.getElementById('keTel').addEventListener('click', function () { lf.hidden = true; pf.hidden = false; });
    document.getElementById('pinBatal').addEventListener('click', function () { pinBaru(false); pf.tel.focus(); });
    pf.addEventListener('submit', function (e) {
      e.preventDefault();
      if (btn.disabled) return;
      var ulang = document.getElementById('ulangKotak').hidden ? null : pf.pinUlang.value.trim(), pin = pf.pin.value.trim(), tel = pf.tel.value.trim();
      msg.textContent = !tel ? 'Isi no. telefon.' : !/^\d{6}$/.test(pin) ? 'PIN mesti 6 digit nombor.' : ulang !== null && ulang !== pin ? 'PIN tidak sama. Taip semula.' : '';
      if (msg.textContent) return;
      btn.disabled = true;
      sb.functions.invoke('lk-masuk', { body: { tel: tel, pin: pin, ulang: ulang } }).then(function (r) {
        var d = r.data || {};
        if (r.error || !(d.token || d.pin_baru || d.ralat)) throw r.error || new Error();
        if (d.pin_baru) { pinBaru(true); pf.pinUlang.focus(); return; }
        if (d.ralat) { msg.textContent = d.ralat; return; }
        lsSet('lk-tel', tel);
        return sb.auth.verifyOtp({ token_hash: d.token, type: 'email' }).then(function (v) { if (v.error) throw v.error; });
      }).catch(function () { msg.textContent = 'Tidak dapat log masuk. Semak internet dan cuba lagi.'; }).then(function () { btn.disabled = false; });
    });
  }
  function mula(s) {
    var uid = s && s.user ? s.user.id : null;
    if (uid && sesi && sesi.user.id === uid) { sesi = s; return; }
    sesi = s; cap = ''; giliran++;
    akses = null; isOwner = false; activeTab = 'Overview'; viewMonth = curMonth();
    state.depts = []; state.log = []; state.targets = []; state.projects = []; DEPTS = [];
    loadState = 'loading'; renderAll();
    ['salesPanel', 'projectSection', 'settingsSection'].forEach(function (id) { document.getElementById(id).textContent = ''; });
    if (!uid) { tunjukLogin('loginPanel'); return; }
    if (s.user.user_metadata && s.user.user_metadata.tukar) { tunjukLogin('pwPanel'); return; }
    masuk();
  }
  function masuk() {
    tunjukLogin(null);
    var saya = sesi;
    Promise.all([sb.rpc('is_manager').then(semak), sb.rpc('lk_akses_saya').then(semak)]).then(function (r) {
      if (sesi !== saya && !(sesi && sesi.user.id === saya.user.id)) return;
      isOwner = r[0] === true;
      akses = r[1] && r[1].email ? r[1] : null;
      if (!isOwner && !akses) { loadState = 'tiada'; renderAll(); return; }
      return muat();
    }).catch(function () { loadState = 'nodb'; renderAll(); });
  }
  // ---------- simpan di telefon ----------
  var ajakan = null; // tawaran pasang daripada Chrome / Edge
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); ajakan = e; });
  function setupPasang() {
    var b = document.getElementById('pasangBtn'), p = document.getElementById('pasangPanel');
    if (navigator.standalone || matchMedia('(display-mode: standalone)').matches) { document.getElementById('pasang').hidden = true; return; }
    var ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);
    b.addEventListener('click', function () {
      if (ajakan) { var a = ajakan; ajakan = null; a.prompt(); return; }
      p.hidden = !p.hidden; b.setAttribute('aria-expanded', String(!p.hidden));
    });
    window.addEventListener('appinstalled', function () { document.getElementById('pasang').hidden = true; toast('App disimpan di skrin utama'); });
    if (ios) p.insertBefore(document.getElementById('caraIos'), p.firstChild);
  }
  function init() {
    document.getElementById('today').textContent = longToday();
    document.getElementById('trialNote').hidden = todayStr() >= CFG.MULA;
    setupPin();
    setupPasang();
    var f = document.getElementById('loginForm'), msg = document.getElementById('loginMsg');
    f.addEventListener('submit', function (e) {
      e.preventDefault(); msg.textContent = '';
      var b = document.getElementById('loginBtn'); b.disabled = true;
      sb.auth.signInWithPassword({ email: f.email.value.trim().toLowerCase(), password: f.password.value }).then(function (r) {
        b.disabled = false; f.password.value = '';
        if (r.error) msg.textContent = r.error.status === 429 ? 'Terlalu banyak percubaan. Tunggu beberapa minit.' : 'E-mel atau kata laluan tidak betul.';
      });
    });
    document.getElementById('linkBtn').addEventListener('click', function () {
      var em = f.email.value.trim().toLowerCase();
      if (!em) { msg.textContent = 'Isi e-mel dahulu.'; f.email.focus(); return; }
      sb.auth.signInWithOtp({ email: em, options: { shouldCreateUser: false, emailRedirectTo: location.origin + location.pathname } }).then(function (r) {
        msg.textContent = r.error ? 'Pautan tidak dapat dihantar. Minta kata laluan baru daripada pengurus.' : 'Semak e-mel anda untuk pautan log masuk.';
      });
    });
    var pf = document.getElementById('pwForm'), pm = document.getElementById('pwMsg');
    pf.addEventListener('submit', function (e) {
      e.preventDefault();
      if (pf.baru.value.length < 10) { pm.textContent = 'Sekurang-kurangnya 10 aksara.'; return; }
      if (pf.baru.value !== pf.ulang.value) { pm.textContent = 'Kedua-dua kata laluan tidak sama.'; return; }
      sb.auth.updateUser({ password: pf.baru.value, data: { tukar: false } }).then(function (r) {
        if (r.error) { pm.textContent = 'Tidak dapat simpan. Guna kata laluan yang lain, atau log masuk semula.'; return; }
        pf.reset(); pm.textContent = ''; toast('Kata laluan disimpan');
        if (loadState === 'ready') tunjukLogin(null); else masuk();
      });
    });
    document.getElementById('pwBatal').addEventListener('click', function () { if (loadState === 'ready') tunjukLogin(null); else sb.auth.signOut({ scope: 'local' }); });
    sb.auth.onAuthStateChange(function (_e, s) { setTimeout(function () { mula(s); }, 0); });
  }

  init();
})();
