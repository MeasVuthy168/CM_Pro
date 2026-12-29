// =====================================================
// A small .xlsx reader for Upload OS (owner, 29/12/2026): reads the first
// sheet's cells as Excel holds them (number, text, TRUE/FALSE), with no
// third-party library and nothing sent anywhere. The sheet is unzipped and
// read as a stream, so a 20,000-row MIS file never sits in memory as one
// string. Guards: no ZIP64, at most MAX_UNZIPPED bytes unzipped per part.
//
//   const book = await XlsxRead.open(fileOrBlob);
//   await book.eachRow((rowNumber, cells) => { ... }, onProgress);
//   cells: sparse array, index 0 = column A
// =====================================================
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.XlsxRead = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const MAX_UNZIPPED = 1024 * 1024 * 1024; // 1 GB per part (zip-bomb guard)

  function fail(code) {
    const e = new Error(code);
    e.code = code;
    return e;
  }

  async function bytes(blob, start, end) {
    return new DataView(await blob.slice(start, end).arrayBuffer());
  }

  async function readZip(blob) {
    const size = blob.size;
    if (size < 22) throw fail("notXlsx");
    const tailLen = Math.min(size, 22 + 65535);
    const tail = await bytes(blob, size - tailLen, size);
    let eocd = -1;
    for (let i = tailLen - 22; i >= 0; i--) {
      if (tail.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw fail("notXlsx");
    const count = tail.getUint16(eocd + 10, true);
    const cdSize = tail.getUint32(eocd + 12, true);
    const cdOff = tail.getUint32(eocd + 16, true);
    if (count === 0xffff || cdOff === 0xffffffff || cdOff + cdSize > size) throw fail("notXlsx");
    const cd = await bytes(blob, cdOff, cdOff + cdSize);
    const dec = new TextDecoder();
    const entries = new Map();
    let p = 0;
    for (let n = 0; n < count; n++) {
      if (p + 46 > cd.byteLength || cd.getUint32(p, true) !== 0x02014b50) throw fail("notXlsx");
      const method = cd.getUint16(p + 10, true);
      const csize = cd.getUint32(p + 20, true);
      const usize = cd.getUint32(p + 24, true);
      const nlen = cd.getUint16(p + 28, true);
      const elen = cd.getUint16(p + 30, true);
      const clen = cd.getUint16(p + 32, true);
      const off = cd.getUint32(p + 42, true);
      const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nlen));
      entries.set(name, { method, csize, usize, off });
      p += 46 + nlen + elen + clen;
    }
    return entries;
  }

  // Unzipped text of one part, chunk by chunk.
  async function eachChunk(blob, entries, name, onChunk) {
    const e = entries.get(name);
    if (!e) throw fail("notXlsx");
    if (e.usize > MAX_UNZIPPED) throw fail("tooBig");
    const lh = await bytes(blob, e.off, e.off + 30);
    if (lh.getUint32(0, true) !== 0x04034b50) throw fail("notXlsx");
    const start = e.off + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
    let stream = blob.slice(start, start + e.csize).stream();
    if (e.method === 8) stream = stream.pipeThrough(new DecompressionStream("deflate-raw"));
    else if (e.method !== 0) throw fail("notXlsx");
    let seen = 0;
    const counter = new TransformStream({
      transform(chunk, ctl) {
        seen += chunk.byteLength;
        if (seen > MAX_UNZIPPED) throw fail("tooBig");
        ctl.enqueue(chunk);
      }
    });
    const reader = stream.pipeThrough(counter).pipeThrough(new TextDecoderStream()).getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      onChunk(value, seen, e.usize);
    }
  }

  async function readText(blob, entries, name) {
    let out = "";
    await eachChunk(blob, entries, name, t => { out += t; });
    return out;
  }

  const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
  function unescapeXml(s) {
    if (s.indexOf("&") >= 0) {
      s = s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g, (m, g) =>
        g[0] === "#" ? String.fromCodePoint(g[1] === "x" ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10)) : ENT[g]);
    }
    if (s.indexOf("_x") >= 0) s = s.replace(/_x([0-9A-Fa-f]{4})_/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
    return s;
  }

  // The text of an <si> or <is>: its <t> runs, without phonetic <rPh> runs.
  function runText(xml) {
    const body = xml.indexOf("<rPh") >= 0 ? xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "") : xml;
    let out = "";
    const re = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;
    let m;
    while ((m = re.exec(body))) out += m[1];
    return unescapeXml(out);
  }

  function attr(tag, name) {
    const m = tag.match(new RegExp("\\s" + name + '="([^"]*)"'));
    return m ? m[1] : null;
  }

  function colOf(ref) {
    let n = 0;
    for (let i = 0; i < ref.length; i++) {
      const c = ref.charCodeAt(i);
      if (c < 65 || c > 90) break;
      n = n * 26 + (c - 64);
    }
    return n - 1;
  }

  const ERR = { "#NULL!": "Error 2000", "#DIV/0!": "Error 2007", "#VALUE!": "Error 2015", "#REF!": "Error 2023",
    "#NAME?": "Error 2029", "#NUM!": "Error 2036", "#N/A": "Error 2042" };

  function parseRow(xml, sst) {
    const open = xml.slice(0, xml.indexOf(">") + 1);
    const r = Number(attr(open, "r"));
    const cells = [];
    const re = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let m;
    let next = 0;
    while ((m = re.exec(xml))) {
      const a = m[1];
      const ref = attr(a, "r");
      const col = ref ? colOf(ref) : next;
      next = col + 1;
      const inner = m[2];
      if (inner === undefined) continue;
      const t = attr(a, "t");
      if (t === "inlineStr") { cells[col] = runText(inner); continue; }
      const vm = inner.match(/<v>([\s\S]*?)<\/v>/);
      if (!vm) continue;
      const v = vm[1];
      if (t === "s") cells[col] = sst[Number(v)] ?? "";
      else if (t === "str" || t === "d") cells[col] = unescapeXml(v);
      else if (t === "b") cells[col] = v === "1";
      else if (t === "e") cells[col] = ERR[unescapeXml(v)] || "Error";
      else if (v !== "") cells[col] = Number(v);
    }
    return { r: Number.isFinite(r) && r > 0 ? r : null, cells };
  }

  function resolveTarget(target) {
    if (target[0] === "/") return target.slice(1);
    return "xl/" + target.replace(/^\.\//, "");
  }

  async function open(blob) {
    const entries = await readZip(blob);
    if (!entries.has("xl/workbook.xml")) throw fail("notXlsx");
    const wb = await readText(blob, entries, "xl/workbook.xml");
    const sheet = wb.match(/<sheet\b[^>]*>/);
    if (!sheet) throw fail("notXlsx");
    const rid = attr(sheet[0], "r:id");
    let part = "xl/worksheets/sheet1.xml";
    if (rid && entries.has("xl/_rels/workbook.xml.rels")) {
      const rels = await readText(blob, entries, "xl/_rels/workbook.xml.rels");
      const relRe = /<Relationship\b[^>]*>/g;
      let m;
      while ((m = relRe.exec(rels))) {
        if (attr(m[0], "Id") === rid) { part = resolveTarget(attr(m[0], "Target") || ""); break; }
      }
    }
    if (!entries.has(part)) throw fail("notXlsx");

    const sst = [];
    if (entries.has("xl/sharedStrings.xml")) {
      const xml = await readText(blob, entries, "xl/sharedStrings.xml");
      const re = /<si>([\s\S]*?)<\/si>|<si\/>/g;
      let m;
      while ((m = re.exec(xml))) sst.push(m[1] === undefined ? "" : runText(m[1]));
    }

    async function eachRow(onRow, onProgress) {
      let buf = "";
      let rowNo = 0;
      await eachChunk(blob, entries, part, (text, seen, total) => {
        buf += text;
        let from = 0;
        for (;;) {
          const end = buf.indexOf("</row>", from);
          if (end < 0) break;
          const start = buf.lastIndexOf("<row", end);
          if (start < from) throw fail("notXlsx");
          const row = parseRow(buf.slice(start, end), sst);
          rowNo = row.r || rowNo + 1;
          onRow(rowNo, row.cells);
          from = end + 6;
        }
        buf = buf.slice(from);
        if (onProgress) onProgress(seen, total);
      });
    }

    return { eachRow, sheetPart: part };
  }

  return { open, unescapeXml };
});
