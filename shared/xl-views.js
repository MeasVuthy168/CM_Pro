// =========================================================
// xl-views.js — Saved views for an Excel-like table (shared/xl-grid.js),
// owner 12/2026. First Loan Completed's, shared since with Spot Check.
// A view keeps the table's layout (what the page puts in it: hidden
// columns, sort, the grid's Headings / widths / frozen panes) on this
// device, newest first; apply one, or go back to the default layout.
//
//   XLViews.create({
//     prefix,            ids: <prefix>ViewsSheet, <prefix>ViewName, <prefix>ViewsList,
//                        <prefix>ViewDefault, <prefix>ViewsClose (the sheet is built here)
//     key, max,          localStorage key (e.g. "cp_views"), how many kept (20)
//     current(),         the layout now: an object (its name is added)
//     apply(v),          put a view's layout back (null = the default layout)
//     summary(v),        a few words about a view (["2 hidden", "Date ▼", "❄"])
//     t(key, vars), toast(msg, type)
//   })  →  { open(), close() }
// =========================================================
(function () {
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function create(cfg) {
    const P = cfg.prefix, MAX = cfg.max || 20;
    const t = (k, v) => cfg.t(`grid.views.${k}`, v);
    const load = () => { try { const v = JSON.parse(localStorage.getItem(cfg.key) || "[]"); return Array.isArray(v) ? v.filter(x => x && typeof x.name === "string") : []; } catch (e) { return []; } };
    const save = list => { try { localStorage.setItem(cfg.key, JSON.stringify(list.slice(0, MAX))); } catch (e) { /* not kept */ } };

    const dim = document.createElement("div");
    dim.className = "xv-dim";
    dim.id = `${P}ViewsDim`;
    dim.hidden = true;
    const sheet = document.createElement("div");
    sheet.className = "xv-sheet";
    sheet.id = `${P}ViewsSheet`;
    sheet.setAttribute("role", "dialog");
    sheet.setAttribute("aria-modal", "true");
    sheet.hidden = true;
    sheet.innerHTML = `
<div class="xv-grab" aria-hidden="true"></div>
<div class="xv-head"><span class="xv-title"></span><button type="button" id="${P}ViewsClose" class="xv-x">✕</button></div>
<div class="xv-body">
  <p class="xv-hint"></p>
  <form class="xv-save" id="${P}ViewForm" autocomplete="off">
    <input type="text" id="${P}ViewName" maxlength="40" required>
    <button type="submit" class="xv-save-btn"></button>
  </form>
  <div id="${P}ViewsList" class="xv-list"></div>
</div>
<div class="xv-foot"><button type="button" id="${P}ViewDefault" class="xv-default"></button></div>`;
    document.body.append(dim, sheet);
    const $ = s => sheet.querySelector(s);
    const list = $(".xv-list"), input = $(`#${P}ViewName`);

    function paintText() {
      $(".xv-title").textContent = t("menu");
      $(".xv-hint").textContent = t("hint");
      input.placeholder = t("namePh");
      $(".xv-save-btn").textContent = t("save");
      $(".xv-default").textContent = t("default");
      $(".xv-x").setAttribute("aria-label", t("close"));
    }
    function render() {
      const views = load();
      if (!views.length) { list.innerHTML = `<div class="xv-empty">${esc(t("empty"))}</div>`; return; }
      list.innerHTML = views.map((v, i) => {
        const bits = cfg.summary ? cfg.summary(v) : [];
        return `<div class="xv-item"><button type="button" class="xv-apply" data-view="${i}"><b>${esc(v.name)}</b><small>${esc(bits.join(" · "))}</small></button>` +
          `<button type="button" class="xv-del" data-del="${i}" aria-label="${esc(t("delete"))}" title="${esc(t("delete"))}">✕</button></div>`;
      }).join("");
    }
    function open() {
      paintText();
      render();
      dim.hidden = sheet.hidden = false;
      document.body.classList.add("xv-open");
      setTimeout(() => input.focus(), 50);
    }
    function close() {
      dim.hidden = sheet.hidden = true;
      document.body.classList.remove("xv-open");
    }
    $(".xv-x").addEventListener("click", close);
    dim.addEventListener("click", close);
    document.addEventListener("keydown", e => { if (e.key === "Escape" && !sheet.hidden) close(); });
    window.addEventListener("cm-language-changed", () => { if (!sheet.hidden) { paintText(); render(); } });
    $(".xv-save").addEventListener("submit", e => {
      e.preventDefault();
      const name = input.value.trim().slice(0, 40);
      if (!name) return;
      const views = load().filter(v => v.name !== name);   // the same name: replaced, to the top
      views.unshift({ ...cfg.current(), name, at: Date.now() });
      save(views);
      input.value = "";
      render();
      cfg.toast(t("saved", { name }), "success");
    });
    list.addEventListener("click", e => {
      const del = e.target.closest("[data-del]");
      if (del) { const views = load(); views.splice(Number(del.dataset.del), 1); save(views); render(); return; }
      const b = e.target.closest("[data-view]");
      const v = b && load()[Number(b.dataset.view)];
      if (!v) return;
      close();
      cfg.apply(v);
      cfg.toast(t("applied", { name: v.name }), "success");
    });
    $(".xv-default").addEventListener("click", () => {
      close();
      cfg.apply(null);
      cfg.toast(t("applied", { name: t("default") }), "success");
    });
    return { open, close };
  }

  window.XLViews = { create };
})();
