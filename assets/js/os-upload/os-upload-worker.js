// Upload OS from CM — reads the MIS file and builds the OS rows off the
// page's main thread (owner, 29/12/2026). Gets { file, lookups }, sends
// back progress, then { check, rows, stats }. The file is only read here,
// in this browser; nothing is stored.
importScripts("/CM_Pro/assets/js/os-upload/xlsx-read.js", "/CM_Pro/assets/js/os-upload/os-build.js");

self.onmessage = async (e) => {
  const { file, lookups } = e.data || {};
  try {
    const book = await XlsxRead.open(file);
    const top = [];
    let header = null;
    let data = [];
    let last = 0;
    let lastPct = -1;
    await book.eachRow((r, cells) => {
      if (r <= 5) top[r - 1] = cells;
      else if (r === 7) header = cells;
      else if (r >= 8) {
        data[r - 8] = cells;
        // Excel uploads down to the last row with OS B (MIS A) filled in.
        const a = cells[0];
        if (a !== undefined && a !== null && a !== "") last = r - 7;
      }
    }, (seen, total) => {
      const pct = total ? Math.min(99, Math.floor((seen / total) * 100)) : 0;
      if (pct !== lastPct) { lastPct = pct; self.postMessage({ type: "progress", stage: "read", pct }); }
    });

    const check = OsBuild.checkMis(top, header || []);
    check.rows = last;
    if (check.problems.some(p => p.code === "title" || p.code === "header") || !last) {
      self.postMessage({ type: "done", check, rows: [], stats: null });
      return;
    }

    const builder = OsBuild.createBuilder(lookups);
    const rows = new Array(last);
    for (let i = 0; i < last; i++) {
      rows[i] = builder.build(data[i] || []);
      data[i] = null;
      if (i % 2000 === 0) self.postMessage({ type: "progress", stage: "build", pct: Math.floor((i / last) * 100) });
    }
    data = null;
    self.postMessage({ type: "done", check, rows, stats: builder.stats });
  } catch (err) {
    self.postMessage({ type: "error", code: (err && err.code) || "readFail" });
  }
};
