/* =====================================================
   admin-wallpaper.js
   Shows the current wallpaper (public endpoint, so a plain <img>
   works — no auth needed there, unlike user photos), its last
   updated status, and lets an admin upload a replacement.

   Owner, 29/11/2026: the new image is chosen by a tap or a drop, shown
   next to the current one, made at most 1920 px wide and saved as JPEG
   in the browser (the stored file is a .jpg, which the Excel client
   reads, and every user downloads it — a phone photo was several MB),
   and replaced only after a confirm.
   ===================================================== */
(function () {
  if (!window.CMAdmin) return; // admin-loader.js already redirected away

  const API_BASE = (window.API && window.API.BASE_URL) || "";
  const t = (key, vars) => (window.CMI18n ? CMI18n.t(key, vars) : key);
  const MAX_W = 1920;          // longest edge after resizing
  const QUALITY = 0.85;        // JPEG quality

  let prepared = null;         // { blob, url, w, h } — what will be uploaded

  const $ = id => document.getElementById(id);
  const el = {
    currentImg: $("wpCurrentImg"),
    currentDims: $("wpCurrentDims"),
    statusLoading: $("wpStatusLoading"),
    statusMeta: $("wpStatusMeta"),
    statusError: $("wpStatusError"),
    drop: $("wpDrop"),
    fileInput: $("wpFileInput"),
    compare: $("wpCompare"),
    compareNow: $("wpCompareNow"),
    newImg: $("wpNewImg"),
    info: $("wpInfo"),
    uploadStatus: $("wpUploadStatus"),
    actions: $("wpActions"),
    btnCancel: $("wpBtnCancel"),
    btnUpload: $("wpBtnUpload")
  };

  function authHeaders() {
    return { Authorization: `Bearer ${window.CMAdmin.token}` };
  }

  function timeAgo(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    const diff = Math.floor((Date.now() - d.getTime()) / 1000);
    if (diff < 60) return t("admin.common.timeJustNow");
    if (diff < 3600) return t("admin.common.timeMinAgo", { n: Math.floor(diff / 60) });
    if (diff < 86400) return t("admin.common.timeHrAgo", { n: Math.floor(diff / 3600) });
    if (diff < 604800) return t("admin.common.timeDaysAgo", { n: Math.floor(diff / 86400) });
    return d.toLocaleDateString();
  }
  const fmtSize = b => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // ---------- current wallpaper + status ----------
  function loadCurrentImage() {
    const src = `${API_BASE}/assets/wallpaper?t=${Date.now()}`;
    el.currentImg.src = src;
    el.compareNow.src = src;
  }
  el.currentImg.addEventListener("load", () => {
    el.currentDims.textContent = `${el.currentImg.naturalWidth} × ${el.currentImg.naturalHeight} px`;
  });

  async function loadStatus() {
    try {
      const res = await fetch(`${API_BASE}/api/wallpaper/status`, { headers: authHeaders() });
      const data = await res.json();
      el.statusLoading.hidden = true;
      if (!data.ok) {
        el.statusError.hidden = false;
        el.statusError.textContent = data.message || t("admin.wallpaper.couldNotLoadWallpaperStatus");
        return;
      }
      el.statusMeta.hidden = false;
      el.statusMeta.innerHTML = `<span>${esc(t("admin.wallpaper.metaUpdated", { time: timeAgo(data.updatedAt) }))}${data.updatedBy ? ` · ${esc(t("admin.wallpaper.metaBy", { by: data.updatedBy }))}` : ""}</span>${data.path ? `<small>${esc(data.path)}</small>` : ""}`;
    } catch (e) {
      console.error("loadStatus failed:", e);
      el.statusLoading.hidden = true;
      el.statusError.hidden = false;
      el.statusError.textContent = t("admin.wallpaper.couldNotReachServer");
    }
  }

  // ---------- choose (tap or drop) and prepare ----------
  function decode(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => resolve({ img, url });
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("not an image")); };
      img.src = url;
    });
  }

  // At most MAX_W on the longest edge, as JPEG (a transparent PNG gets a
  // white background, as JPEG has none).
  function toJpeg(img) {
    const scale = Math.min(1, MAX_W / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, w, h);
    return new Promise((resolve, reject) => c.toBlob(b => (b ? resolve({ blob: b, w, h }) : reject(new Error("encode failed"))), "image/jpeg", QUALITY));
  }

  async function choose(file) {
    if (!file) return;
    reset(false);
    el.uploadStatus.hidden = false;
    el.uploadStatus.textContent = t("admin.wallpaper.preparing");
    try {
      if (file.type && !file.type.startsWith("image/")) throw new Error("not an image");
      const { img, url } = await decode(file);
      let out = await toJpeg(img);
      URL.revokeObjectURL(url);
      // Already a JPEG that fits and that re-encoding wouldn't make smaller:
      // keep it as it is.
      const isJpeg = /jpe?g$/i.test(file.type || file.name || "");
      if (isJpeg && out.w === img.naturalWidth && out.h === img.naturalHeight && file.size <= out.blob.size) {
        out = { blob: file, w: img.naturalWidth, h: img.naturalHeight };
      }
      prepared = { ...out, url: URL.createObjectURL(out.blob) };
      el.newImg.src = prepared.url;
      el.compare.hidden = false;
      el.info.hidden = false;
      el.info.textContent = t("admin.wallpaper.info", { w: img.naturalWidth, h: img.naturalHeight, size: fmtSize(file.size), nw: out.w, nh: out.h, nsize: fmtSize(out.blob.size) });
      el.actions.hidden = false;
      el.btnUpload.disabled = false;
      el.uploadStatus.hidden = true;
      el.drop.classList.add("wp-drop-has");
    } catch (e) {
      console.error("wallpaper prepare failed:", e);
      el.uploadStatus.textContent = t("admin.wallpaper.notImage");
    }
  }

  function reset(all = true) {
    if (prepared) URL.revokeObjectURL(prepared.url);
    prepared = null;
    el.compare.hidden = true;
    el.info.hidden = true;
    el.actions.hidden = true;
    el.btnUpload.disabled = true;
    el.drop.classList.remove("wp-drop-has");
    if (all) { el.fileInput.value = ""; el.uploadStatus.hidden = true; }
  }

  el.fileInput.addEventListener("change", () => choose(el.fileInput.files && el.fileInput.files[0]));
  ["dragenter", "dragover"].forEach(ev => el.drop.addEventListener(ev, e => { e.preventDefault(); el.drop.classList.add("wp-drop-over"); }));
  ["dragleave", "drop"].forEach(ev => el.drop.addEventListener(ev, e => { e.preventDefault(); el.drop.classList.remove("wp-drop-over"); }));
  el.drop.addEventListener("drop", e => choose(e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]));
  el.btnCancel.addEventListener("click", () => reset(true));

  // ---------- upload ----------
  el.btnUpload.addEventListener("click", async () => {
    if (!prepared) return;
    const ok = await AdminUI.confirm({ title: t("admin.wallpaper.confirmTitle"), message: t("admin.wallpaper.confirmMessage"), confirmLabel: t("admin.wallpaper.uploadReplace") });
    if (!ok) return;

    el.btnUpload.disabled = true;
    el.btnCancel.disabled = true;
    el.btnUpload.textContent = t("admin.wallpaper.uploading");
    el.uploadStatus.hidden = false;
    el.uploadStatus.textContent = t("admin.wallpaper.uploadingToGithub");

    const fd = new FormData();
    fd.append("file", new File([prepared.blob], "wallpaper.jpg", { type: "image/jpeg" }));
    try {
      const res = await fetch(`${API_BASE}/api/wallpaper/upload`, {
        method: "POST",
        headers: authHeaders(), // no Content-Type — browser sets multipart boundary
        body: fd
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        el.uploadStatus.textContent = data.message || t("admin.wallpaper.uploadFailed");
        el.btnUpload.disabled = false;
        return;
      }
      AdminUI.toast(t("admin.wallpaper.updated"), "success");
      reset(true);
      loadCurrentImage();
      loadStatus();
    } catch (e) {
      console.error("wallpaper upload failed:", e);
      el.uploadStatus.textContent = t("admin.wallpaper.uploadFailedServer");
      el.btnUpload.disabled = false;
    } finally {
      el.btnUpload.textContent = t("admin.wallpaper.uploadReplace");
      el.btnCancel.disabled = false;
    }
  });

  // ---------- init ----------
  function init() {
    loadCurrentImage();
    loadStatus();
  }

  document.readyState === "loading"
    ? document.addEventListener("DOMContentLoaded", init)
    : init();
})();
