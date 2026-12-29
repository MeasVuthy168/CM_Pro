"use strict";
// node --test tests/
// Upload OS from CM: the .xlsx reader and the OS build that mirrors
// Excel V 8.1.6 (Upload_OS). Made-up data only.
const test = require("node:test");
const assert = require("node:assert/strict");
const zlib = require("node:zlib");
const B = require("../assets/js/os-upload/os-build.js");
const X = require("../assets/js/os-upload/xlsx-read.js");

// ---------- a tiny .xlsx writer for the tests ----------
function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function zip(files) {
  const locals = [], centrals = [];
  let off = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text, "utf8");
    const comp = zlib.deflateRawSync(data);
    const nameB = Buffer.from(name);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(crc32(data), 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(nameB.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(crc32(data), 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(nameB.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, nameB, comp);
    centrals.push(ch, nameB);
    off += 30 + nameB.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(centrals.length / 2, 8); end.writeUInt16LE(centrals.length / 2, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return new Blob([Buffer.concat([...locals, cd, end])]);
}
function xlsx(sheetRows, strings) {
  const sst = strings.map(s => `<si><t xml:space="preserve">${s}</t></si>`).join("");
  return zip({
    "xl/workbook.xml": '<workbook><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/></Relationships>',
    "xl/sharedStrings.xml": `<sst>${sst}<si><r><t>Ri</t></r><r><t>ch</t></r><rPh><t>x</t></rPh></si></sst>`,
    "xl/worksheets/sheet1.xml": `<worksheet><sheetData>${sheetRows}</sheetData></worksheet>`
  });
}

test("reader: shared, inline, number, bool, error and escaped cells", async () => {
  const book = await X.open(xlsx(
    '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1"><v>1234.5599999999999</v></c><c r="D1" t="b"><v>1</v></c></row>' +
    '<row r="2"/>' +
    '<row r="3"><c r="B3" t="inlineStr"><is><t>a &amp; b_x000D_</t></is></c><c r="C3" t="e"><v>#N/A</v></c><c r="D3" t="s"><v>1</v></c><c r="E3" s="1"/></row>',
    ["Tom &lt;1&gt;"]
  ));
  const rows = [];
  await book.eachRow((r, cells) => rows.push([r, cells]));
  assert.equal(rows.length, 2);
  assert.equal(rows[0][0], 1);
  assert.deepEqual(Array.from(rows[0][1]), ["Tom <1>", undefined, 1234.5599999999999, true]);
  assert.equal(rows[1][0], 3);
  assert.deepEqual(rows[1][1].slice(1), ["a & b\r", "Error 2042", "Rich"]);
});

test("reader: refuses a file that is not .xlsx", async () => {
  await assert.rejects(X.open(new Blob([Buffer.from("not a zip file at all, just some text here")])), e => e.code === "notXlsx");
});

test("CStr numbers and MIS dates", () => {
  assert.equal(B.vbNum(1234.5599999999999), "1234.56");
  assert.equal(B.vbNum(0.1 + 0.2), "0.3");
  assert.equal(B.vbNum(-0.5), "-0.5");
  assert.equal(B.vbNum(120000), "120000");
  assert.equal(B.vbNum(1e15), "1E+15");
  assert.equal(B.vbCStr(true), "True");
  assert.equal(B.dmyToSerial("28/12/2026 12:00:00 PM"), 46384.5);
  assert.equal(B.dmyToSerial("13/01/2027"), 46400);
  assert.equal(B.dmyToSerial("01/13/2027"), null);
  assert.equal(B.vbNum(B.dmyToSerial("28/12/2026 10:30:15 AM")), "46384.4376736111");
});

test("MIS file check: title, period, header", () => {
  const top = [["ACLEDA"], ["NBC_LoanOutstanding(Gird)_Merge"], ["Office : KH0000001"], ["Currency : ALL"], ["Period : 20261228"]];
  const header = B.MIS_HEADERS.map((h, i) => (i === 70 ? "E type" : h.toLowerCase()));
  const ok = B.checkMis(top, header);
  assert.deepEqual([ok.period, ok.office, ok.problems], ["20261228", "KH0000001", []]);
  const shifted = ["X", ...B.MIS_HEADERS];
  const bad = B.checkMis([[""], ["Other report"], [""], [""], ["Period : 2026"]], shifted);
  assert.deepEqual(bad.problems.map(p => p.code), ["title", "period", "header"]);
  assert.equal(bad.problems[2].first[0].col, "A");
});

// ---------- OS build ----------
const RULES = {
  coBlankValue: "20000", coMergeFrom: ["90003", "90004", "90006", "90007", "90009"], coMergeTo: "90000",
  addressBranches: ["Hub"], hubBranch: "Hub", addressKBranches: ["Leaf"], officerJBranches: ["Leaf", "Stop Disburse"]
};
const LOOKUPS = {
  settings: {
    branches: [{ mis: "KH1", branch: "Hub", defaultCo: "Default Hub" }, { mis: "KH2", branch: "Leaf", defaultCo: "Default Leaf" }],
    products: [{ code: "PROD_A", name: "Product A" }],
    collaterals: [{ code: "LAND", name: "Land title" }, { code: "0", name: "Immovable" }],
    rules: RULES
  },
  // rowIndex, B district, C commune, D village, E, F branch, G officer
  address: [
    [4, "D1", "C1", "V1", "9", "Leaf", "Officer L"],
    [5, "D2", "C2", "V2", "9", "Far", "Officer F"],
    [2001, "D9", "C9", "V9", "9", "Leaf", "Officer L"]
  ],
  wrongAddress: [[4, "LD9-900", "Far", "Officer F"], [5, "LD8-800", "Leaf", ""]],
  // rowIndex, B id, C name, D kh, E team, F phone, G branch
  creditOfficer: [
    [4, "100", "Officer L", "", "TL1", "", "Leaf"],
    [5, "200", "Officer F", "", "TL2", "", "Far"],
    [6, "300", "Officer S", "", "FSRO", "", "Stop Disburse"]
  ],
  loanPayoff: [[4, "555", "321.5"]] // ignored: FU is not built
};
function mis(o) {
  const row = [];
  const set = (col, v) => { row[B.colIndex(col) - 1] = v; }; // MIS col = OS col - 1
  set("B", "KH1"); set("D", 555); set("E", "LD1"); set("K", 1000); set("N", 900); set("R", "USD");
  set("S", "28/12/2026 12:00:00 AM"); set("T", "28/12/2027 12:00:00 AM"); set("U", "Female");
  set("AA", "100"); set("AF", "D1"); set("AG", "C1"); set("AH", "V1"); set("AQ", 0);
  set("BE", "factory worker"); set("BI", "prod_a"); set("BJ", "Personal"); set("CP", "LAND"); set("C", "cleared");
  for (const [k, v] of Object.entries(o || {})) set(k, v);
  return row;
}
const at = (row, col) => row[B.colIndex(col)] ?? "";

test("one row: A, formulas, Clean_OS, U blank, dates as numbers", () => {
  const b = B.createBuilder(LOOKUPS);
  const r = b.build(mis());
  assert.equal(at(r, "A"), "LD1-555");
  assert.equal(at(r, "C"), ""); // cleared by Clean_OS
  assert.equal(at(r, "U"), ""); // not built
  assert.equal(at(r, "S"), "46384");
  assert.equal(at(r, "FM"), "Product A"); // VLOOKUP ignores case
  assert.equal(at(r, "FO"), "Up to_$50k");
  assert.equal(at(r, "FP"), "Worker");
  assert.equal(at(r, "FQ"), "D1 C1 V1");
  assert.equal(at(r, "FU"), ""); // not built
  assert.equal(at(r, "FV"), "Land title");
  assert.equal(at(b.build(mis({ CP: undefined })), "FV"), "Immovable"); // VLOOKUP of a blank looks up 0
  assert.equal(at(b.build(mis({ CP: "OTHER" })), "FV"), "");
  assert.equal(at(r, "FR"), "555");
  assert.equal(at(r, "FT"), "100");
  // Hub branch -> Address K: Leaf is a Level-B branch -> Hub
  assert.equal(at(r, "FK"), "Hub");
  // Address officer's branch (Leaf) differs from FK (Hub) -> NoCoRespone
  assert.equal(at(r, "FL"), "NoCoRespone");
  assert.equal(at(r, "FN"), "TL1"); // by AA
  assert.equal(r.length <= B.OS_COLS, true);
});

test("Excel compares text with numbers: text K is never <= 50000; AQ text 0 is not 0", () => {
  const b = B.createBuilder(LOOKUPS);
  const r = b.build(mis({ K: "1000", AQ: "0" }));
  assert.equal(at(r, "FO"), "Exceeds_$50k");
  assert.equal(at(r, "FP"), "-");
  assert.equal(at(b.build(mis({ K: undefined, N: undefined })), "FO"), "Up to_$50k");
  assert.equal(at(b.build(mis({ R: "KHR", BE: "", BJ: "personal" })), "FP"), "Gov");
});

test("AA rules, FK by area, Wrong Address first, FSRO, default CO", () => {
  const b = B.createBuilder(LOOKUPS);
  assert.equal(at(b.build(mis({ AA: undefined })), "AA"), "20000");
  // Excel reads CO text that looks like a number as a number
  assert.equal(at(b.build(mis({ AA: "0100" })), "AA"), "100");
  assert.equal(at(b.build(mis({ AA: "0100" })), "FN"), "TL1");
  assert.equal(at(b.build(mis({ AA: "A12" })), "AA"), "A12");
  // 90006 -> 90000; address known -> FK = Address F; FL by address officer (branch matches)
  let r = b.build(mis({ AA: "90006", AF: "D2", AG: "C2", AH: "V2" }));
  assert.deepEqual([at(r, "AA"), at(r, "FK"), at(r, "FL"), at(r, "FN")], ["90000", "Far", "Officer F", "TL2"]);
  // 90000 and address unknown -> FK = branch area, FL = branch default CO
  r = b.build(mis({ AA: "90003", AF: "X" }));
  assert.deepEqual([at(r, "FK"), at(r, "FL"), at(r, "FQ")], ["Hub", "Default Hub", "Other Address"]);
  // Wrong Address C and D win
  r = b.build(mis({ E: "LD9", D: 900 }));
  assert.deepEqual([at(r, "FK"), at(r, "FL")], ["Far", "Officer F"]);
  // Wrong Address with blank D: FK from it, FL falls through to the rules
  r = b.build(mis({ E: "LD8", D: 800, B: "KH2" }));
  assert.deepEqual([at(r, "FK"), at(r, "FL")], ["Leaf", "Officer L"]);
  // FSRO officer keeps the loan
  r = b.build(mis({ AA: "300", B: "KH2" }));
  assert.deepEqual([at(r, "FL"), at(r, "FN")], ["Officer S", "FSRO"]);
  // Hub branch, address not in Address -> FK from Credit Officer J (Leaf -> Hub)
  r = b.build(mis({ AF: "none" }));
  assert.equal(at(r, "FK"), "Hub");
  // Address beyond row 2000 still counts for FK/FL but not for FQ
  r = b.build(mis({ B: "KH2", AF: "D9", AG: "C9", AH: "V9" }));
  assert.deepEqual([at(r, "FK"), at(r, "FL"), at(r, "FQ")], ["Leaf", "Officer L", "Other Address"]);
});

test("unique CIF and CIF-CO are marked on their first row only", () => {
  const b = B.createBuilder(LOOKUPS);
  const r1 = b.build(mis({ D: 1 }));
  const r2 = b.build(mis({ D: 1 }));
  const r3 = b.build(mis({ D: 1, AA: "200" }));
  assert.deepEqual([at(r1, "FR"), at(r2, "FR"), at(r3, "FR")], ["1", "", ""]);
  assert.deepEqual([at(r1, "FS"), at(r2, "FS")], ["Hub", ""]);
  assert.deepEqual([at(r1, "FT"), at(r2, "FT"), at(r3, "FT")], ["100", "", "200"]);
});
