// Upload Overdue from CM — reads the MIS file off the page's main thread
// (owner, 30/12/2026). Gets { file }, sends back progress, then
// { check, rows }: rows are MIS A..BW as read, down to the last row with
// MIS A filled in (Excel uploads down to the last row of Overdue B). The
// file is only read here, in this browser; nothing is stored.
importScripts("/CM_Pro/assets/js/os-upload/xlsx-read.js", "/CM_Pro/assets/js/overdue-upload/overdue-sheet.js");

self.onmessage = async (e) => {
  const { file } = e.data || {};
  try {
    const book = await XlsxRead.open(file);
    const top = [];
    let header = null;
    const data = [];
    let last = 0;
    let lastPct = -1;
    const n = OverdueSheet.MIS_COLS;
    await book.eachRow((r, cells) => {
      if (r <= 5) top[r - 1] = cells;
      else if (r === 7) header = cells;
      else if (r >= 8) {
        const row = new Array(n);
        for (let i = 0; i < n; i++) {
          const v = cells[i];
          row[i] = v === undefined || v === "" ? null : v;
        }
        data[r - 8] = row;
        const a = cells[0];
        if (a !== undefined && a !== null && a !== "") last = r - 7;
      }
    }, (seen, total) => {
      const pct = total ? Math.min(99, Math.floor((seen / total) * 100)) : 0;
      if (pct !== lastPct) { lastPct = pct; self.postMessage({ type: "progress", pct }); }
    });

    const check = OverdueSheet.checkMis(top, header || []);
    check.rows = last;
    const stop = check.problems.some(p => p.code === "title" || p.code === "header") || !last;
    const rows = stop ? [] : Array.from({ length: last }, (_, i) => data[i] || new Array(n).fill(null));
    self.postMessage({ type: "done", check, rows });
  } catch (err) {
    self.postMessage({ type: "error", code: (err && err.code) || "readFail" });
  }
};
