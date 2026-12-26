"use strict";
/* 携首 · 基础工具：种子随机、哈希、文件与下载 */
window.XS = window.XS || {};
XS.$ = (s, r) => (r || document).querySelector(s);
XS.$$ = (s, r) => Array.from((r || document).querySelectorAll(s));
XS.clamp = (v, a, b) => Math.min(b, Math.max(a, v));
XS.uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
XS.esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

/* 可复现随机：同一 (seed, index, salt) 永远得到同一序列 */
XS.hashSeed = function (str) {
  let h = 2166136261 >>> 0;
  str = String(str);
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
};
XS.rngFor = function (seed, index, salt) {
  let a = XS.hashSeed(seed + "|" + index + "|" + (salt || 0));
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
/* 平滑相关噪声：相邻字符共享相近趋势，逐渐变化 */
XS.smoothNoise = function (seed, index, salt) {
  const s = XS.hashSeed(seed + "~" + (salt || 0)) % 628 / 100;
  return (Math.sin(index * 0.37 + s) + Math.sin(index * 0.11 + s * 2.3) * 0.7) / 1.7; // -1..1
};

XS.readFileAsDataURL = file => new Promise((res, rej) => {
  const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file);
});
XS.readFileAsArrayBuffer = file => file.arrayBuffer();
XS.dataURLToBlob = function (dataURL) {
  const [head, b64] = dataURL.split(",");
  const mime = (head.match(/data:([^;]+)/) || [])[1] || "application/octet-stream";
  const bin = atob(b64); const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
};
XS.download = function (blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
};
XS.loadImage = src => new Promise((res, rej) => {
  const img = new Image(); img.onload = () => res(img); img.onerror = rej; img.src = src;
});
XS.toast = function (msg, isErr) {
  const el = document.createElement("div");
  el.className = "toast" + (isErr ? " err" : ""); el.textContent = msg;
  XS.$("#toast-root").appendChild(el);
  setTimeout(() => el.remove(), isErr ? 5200 : 3200);
};
XS.debounce = function (fn, ms) {
  let t; return function (...args) { clearTimeout(t); t = setTimeout(() => fn.apply(this, args), ms); };
};
XS.fmtBytes = function (n) {
  if (!n) return "0 B";
  const u = ["B", "KB", "MB", "GB"]; let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return n.toFixed(i ? 1 : 0) + " " + u[i];
};
