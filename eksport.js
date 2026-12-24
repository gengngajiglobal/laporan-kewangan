// Penulis fail .xlsx ringkas (tanpa pustaka luar). Teks ditulis sebagai inlineStr, jadi tidak pernah dibaca sebagai formula.
// helaian: [{ nama, lebar: [..], baris: [[sel, ..], ..] }]; sel: teks | nombor | null | { v, s } dengan s = GAYA.*
(function () {
  'use strict';
  var GAYA = { biasa: 0, kepala: 1, rm: 2, peratus: 3, rmTebal: 4, tarikh: 5, tajuk: 6, peratusTebal: 7 };
  var enc = new TextEncoder(), JADUAL = [];
  for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; JADUAL[n] = c >>> 0; }
  function crc(b) { var c = 0xFFFFFFFF; for (var i = 0; i < b.length; i++) c = JADUAL[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function zip(fail) {
    var bahagian = [], pusat = [], ofs = 0;
    function kepala(sah, saiz) { return new DataView(new ArrayBuffer(saiz)); }
    fail.forEach(function (f) {
      var nm = enc.encode(f[0]), d = enc.encode(f[1]), h = crc(d);
      var a = kepala(0, 30); a.setUint32(0, 0x04034b50, true); a.setUint16(4, 20, true); a.setUint16(6, 0x0800, true); a.setUint16(12, 0x21, true);
      a.setUint32(14, h, true); a.setUint32(18, d.length, true); a.setUint32(22, d.length, true); a.setUint16(26, nm.length, true);
      var p = kepala(0, 46); p.setUint32(0, 0x02014b50, true); p.setUint16(4, 20, true); p.setUint16(6, 20, true); p.setUint16(8, 0x0800, true); p.setUint16(14, 0x21, true);
      p.setUint32(16, h, true); p.setUint32(20, d.length, true); p.setUint32(24, d.length, true); p.setUint16(28, nm.length, true); p.setUint32(42, ofs, true);
      bahagian.push(a.buffer, nm, d); pusat.push(p.buffer, nm); ofs += 30 + nm.length + d.length;
    });
    var saizPusat = pusat.reduce(function (s, x) { return s + x.byteLength; }, 0), e = kepala(0, 22);
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, fail.length, true); e.setUint16(10, fail.length, true); e.setUint32(12, saizPusat, true); e.setUint32(16, ofs, true);
    return new Blob(bahagian.concat(pusat, [e.buffer]), { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  function esc(s) { return String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function lajur(i) { var s = ''; for (i++; i; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; }
  function siri(t) { var p = t.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]) / 864e5 + 25569; }
  function helaian(h) {
    var x = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols>' +
      h.lebar.map(function (w, i) { return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>'; }).join('') + '</cols><sheetData>';
    h.baris.forEach(function (b, r) {
      x += '<row r="' + (r + 1) + '">';
      b.forEach(function (c, i) {
        if (c === null || c === undefined) return;
        var v = typeof c === 'object' ? c.v : c, s = typeof c === 'object' ? c.s : 0, rf = lajur(i) + (r + 1);
        if (v === null || v === undefined) return;
        if (s === GAYA.tarikh) v = siri(v);
        x += typeof v === 'number' ? '<c r="' + rf + '" s="' + s + '"><v>' + v + '</v></c>' : '<c r="' + rf + '" s="' + s + '" t="inlineStr"><is><t xml:space="preserve">' + esc(v) + '</t></is></c>';
      });
      x += '</row>';
    });
    return x + '</sheetData></worksheet>';
  }
  function xlsx(hs) {
    var R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', K = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    function xf(n, f, l) { return '<xf numFmtId="' + n + '" fontId="' + f + '" fillId="' + l + '" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/>'; }
    var gaya = K + '<styleSheet xmlns="' + M + '"><numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0.00"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/></numFmts>' +
      '<fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font></fonts>' +
      '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF7EED3"/><bgColor indexed="64"/></patternFill></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="8">' + [xf(0, 0, 0), xf(0, 1, 2), xf(164, 0, 0), xf(9, 0, 0), xf(164, 1, 0), xf(165, 0, 0), xf(0, 2, 0), xf(9, 1, 0)].join('') + '</cellXfs></styleSheet>';
    return zip([
      ['[Content_Types].xml', K + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        hs.map(function (h, i) { return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'; }).join('') + '</Types>'],
      ['_rels/.rels', K + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' + R + '/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
      ['xl/workbook.xml', K + '<workbook xmlns="' + M + '" xmlns:r="' + R + '"><sheets>' + hs.map(function (h, i) { return '<sheet name="' + esc(h.nama) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join('') + '</sheets></workbook>'],
      ['xl/_rels/workbook.xml.rels', K + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + hs.map(function (h, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="' + R + '/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>'; }).join('') + '<Relationship Id="rId' + (hs.length + 1) + '" Type="' + R + '/styles" Target="styles.xml"/></Relationships>'],
      ['xl/styles.xml', gaya]
    ].concat(hs.map(function (h, i) { return ['xl/worksheets/sheet' + (i + 1) + '.xml', helaian(h)]; })));
  }
  window.LK_XLSX = { buat: xlsx, GAYA: GAYA };
})();
