// File builders: CSV, vCard, JSON, XLSX and ZIP. No dependencies, nothing leaves the page.
(function (root) {
  const enc = new TextEncoder();

  // ---------- CSV ----------
  // Cells that start with = + - @ could be run as formulas by spreadsheet apps.
  // Phone numbers legitimately start with "+", so only non-phone columns are guarded.
  function csvCell(v, guard) {
    let s = v === null || v === undefined ? '' : String(v);
    if (guard && /^[=+\-@\t\r]/.test(s) && !/^\+\d[\d ]*$/.test(s)) s = "'" + s;
    if (/[",\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }
  function toCSV(columns, rows) {
    const lines = [columns.map((c) => csvCell(c.label, false)).join(',')];
    for (const r of rows) lines.push(columns.map((c) => csvCell(r[c.id], c.id !== 'phone')).join(','));
    return '\ufeff' + lines.join('\r\n') + '\r\n'; // BOM so Excel reads UTF-8 names correctly
  }

  // ---------- vCard 3.0 ----------
  const vEsc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/;/g, '\\;').replace(/,/g, '\\,');
  function fold(line) {
    // Fold at 75 bytes without splitting a UTF-8 character.
    const out = [];
    let cur = '', bytes = 0;
    for (const ch of line) {
      const b = enc.encode(ch).length;
      if (bytes + b > 73) { out.push(cur); cur = ' '; bytes = 1; }
      cur += ch; bytes += b;
    }
    out.push(cur);
    return out.join('\r\n');
  }
  // rows: export rows (need name, phone, business_name, all_groups/group). One card per phone number.
  function toVCF(rows, opts) {
    opts = opts || {};
    const seen = new Set();
    const cards = [];
    for (const r of rows) {
      if (!r.phone || seen.has(r.phone)) continue;
      seen.add(r.phone);
      const name = (r.name && r.name !== r.phone ? r.name : '') || r.phone;
      const lines = ['BEGIN:VCARD', 'VERSION:3.0', 'FN:' + vEsc(name), 'N:;' + vEsc(name) + ';;;', 'TEL;TYPE=CELL:' + r.phone];
      if (r.business_name && r.business_name !== name) lines.push('ORG:' + vEsc(r.business_name));
      const groups = r.all_groups || r.group;
      if (opts.includeGroupsNote !== false && groups) lines.push('NOTE:' + vEsc('WhatsApp groups: ' + groups));
      lines.push('END:VCARD');
      cards.push(lines.map(fold).join('\r\n'));
    }
    return { text: cards.join('\r\n') + (cards.length ? '\r\n' : ''), count: cards.length };
  }

  // ---------- JSON ----------
  function toJSON(columns, rows, meta) {
    const data = rows.map((r) => { const o = {}; for (const c of columns) o[c.id] = r[c.id] === undefined ? '' : r[c.id]; return o; });
    return JSON.stringify(Object.assign({}, meta || {}, { count: data.length, rows: data }), null, 2);
  }

  // ---------- ZIP ----------
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  const toBytes = (d) => (typeof d === 'string' ? enc.encode(d) : d);
  async function deflate(bytes) {
    if (typeof CompressionStream === 'undefined' || bytes.length < 64) return null;
    try {
      const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
      const out = new Uint8Array(await new Response(stream).arrayBuffer());
      return out.length < bytes.length ? out : null;
    } catch (e) { return null; }
  }
  // files: [{ name, data: string | Uint8Array }] -> Promise<Uint8Array>
  // Compresses with the browser's built-in deflate when available, otherwise stores the files as they are.
  async function makeZip(files, date) {
    const d = date || new Date();
    const dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const dosDate = ((Math.max(d.getFullYear(), 1980) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    const parts = [], central = [];
    let offset = 0;
    for (const f of files) {
      const name = enc.encode(f.name), data = toBytes(f.data), crc = crc32(data);
      const packed = await deflate(data);
      const body = packed || data, method = packed ? 8 : 0;
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true);
      local.setUint16(8, method, true); local.setUint16(10, dosTime, true); local.setUint16(12, dosDate, true);
      local.setUint32(14, crc, true); local.setUint32(18, body.length, true); local.setUint32(22, data.length, true);
      local.setUint16(26, name.length, true); local.setUint16(28, 0, true);
      parts.push(new Uint8Array(local.buffer), name, body);
      const cen = new DataView(new ArrayBuffer(46));
      cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true); cen.setUint16(8, 0x0800, true);
      cen.setUint16(10, method, true); cen.setUint16(12, dosTime, true); cen.setUint16(14, dosDate, true);
      cen.setUint32(16, crc, true); cen.setUint32(20, body.length, true); cen.setUint32(24, data.length, true);
      cen.setUint16(28, name.length, true); cen.setUint32(42, offset, true);
      central.push(new Uint8Array(cen.buffer), name);
      offset += 30 + name.length + body.length;
    }
    const cenSize = central.reduce((n, p) => n + p.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, cenSize, true); end.setUint32(16, offset, true);
    const all = parts.concat(central, [new Uint8Array(end.buffer)]);
    const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
    let pos = 0;
    for (const p of all) { out.set(p, pos); pos += p.length; }
    return out;
  }

  // ---------- XLSX ----------
  const xEsc = (s) => String(s === null || s === undefined ? '' : s)
    .replace(/[^\x09\x0A\x0D\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  function colRef(i) { let s = ''; i += 1; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
  function sheetName(name, used) {
    let base = String(name || 'Sheet').replace(/[\\/?*\[\]:]/g, ' ').replace(/^'+|'+$/g, '').trim().slice(0, 31) || 'Sheet';
    let n = base, i = 2;
    while (used.has(n.toLowerCase())) { const suffix = ' (' + i++ + ')'; n = base.slice(0, 31 - suffix.length) + suffix; }
    used.add(n.toLowerCase());
    return n;
  }
  function sheetXml(columns, rows) {
    const cell = (ref, v, style) => '<c r="' + ref + '" t="inlineStr"' + (style ? ' s="' + style + '"' : '') + '><is><t xml:space="preserve">' + xEsc(v) + '</t></is></c>';
    const lastCol = colRef(Math.max(columns.length - 1, 0));
    let xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
      '<cols>' + columns.map((c, i) => '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + (c.width || 18) + '" customWidth="1"/>').join('') + '</cols>' +
      '<sheetData><row r="1">' + columns.map((c, i) => cell(colRef(i) + '1', c.label, 1)).join('') + '</row>';
    rows.forEach((r, ri) => {
      const n = ri + 2;
      xml += '<row r="' + n + '">' + columns.map((c, i) => cell(colRef(i) + n, r[c.id], 0)).join('') + '</row>';
    });
    xml += '</sheetData>';
    if (columns.length) xml += '<autoFilter ref="A1:' + lastCol + (rows.length + 1) + '"/>';
    return xml + '</worksheet>';
  }
  // sheets: [{ name, columns, rows }] -> Promise<Uint8Array> (.xlsx). All cells are written as text so
  // phone numbers keep their "+" and are never turned into 6.14E+10.
  function toXLSX(sheets) {
    const used = new Set();
    const named = sheets.map((s) => Object.assign({}, s, { name: sheetName(s.name, used) }));
    const files = [
      { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' + named.map((s, i) => '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('') + '</Types>' },
      { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
      { name: 'xl/workbook.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' + named.map((s, i) => '<sheet name="' + xEsc(s.name) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>').join('') + '</sheets></workbook>' },
      { name: 'xl/_rels/workbook.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + named.map((s, i) => '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>').join('') + '<Relationship Id="rId' + (named.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>' },
      { name: 'xl/styles.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE6F2EF"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="49" fontId="1" fillId="2" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>' },
    ];
    named.forEach((s, i) => files.push({ name: 'xl/worksheets/sheet' + (i + 1) + '.xml', data: sheetXml(s.columns, s.rows) }));
    return makeZip(files);
  }

  const api = { toCSV, toVCF, toJSON, toXLSX, makeZip, crc32 };
  root.WAX = Object.assign(root.WAX || {}, api);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
