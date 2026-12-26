"use strict";
/* 携首 · 个人字迹真实字形提取：预处理 → 行/字分割 → 人工校对 → 字形库
   说明：这是真实的图像处理流程；字符识别不做虚假 OCR——由用户按顺序输入
   原文或逐字修正。AI 风格学习需外部模型服务，未配置时如实显示。 */
XS.glyphs = (function () {
  function toGrayCanvas(img, maxSide) {
    const scale = Math.min(1, (maxSide || 1800) / Math.max(img.width, img.height));
    const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
    const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
    const ctx = cv.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    return { cv, ctx, w, h };
  }
  /* 二值化：自适应阈值（局部均值近似）+ 去除长横线/竖线干扰 */
  function binarize(ctx, w, h, opts) {
    opts = opts || {};
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    const gray = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
      gray[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    }
    // 全局 Otsu
    const hist = new Array(256).fill(0);
    for (let i = 0; i < gray.length; i++) hist[Math.round(gray[i])]++;
    let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
    let sumB = 0, wB = 0, maxVar = 0, threshold = 160;
    for (let i = 0; i < 256; i++) {
      wB += hist[i]; if (!wB) continue;
      const wF = gray.length - wB; if (!wF) break;
      sumB += i * hist[i];
      const mB = sumB / wB, mF = (sum - sumB) / wF;
      const between = wB * wF * (mB - mF) * (mB - mF);
      if (between > maxVar) { maxVar = between; threshold = i; }
    }
    threshold = XS.clamp(threshold * (opts.thresholdK || 1), 60, 230);
    const ink = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) ink[i] = gray[i] < threshold ? 1 : 0;
    if (opts.removeLines !== false) {
      // 去除横贯整行的横线：某行墨迹占比极高且连续，则清除该行中长连续段
      for (let y = 0; y < h; y++) {
        let run = 0;
        for (let x = 0; x <= w; x++) {
          if (x < w && ink[y * w + x]) run++;
          else {
            if (run > w * 0.35) for (let k = x - run; k < x; k++) ink[y * w + k] = 0;
            run = 0;
          }
        }
      }
      for (let x = 0; x < w; x++) {
        let run = 0;
        for (let y = 0; y <= h; y++) {
          if (y < h && ink[y * w + x]) run++;
          else {
            if (run > h * 0.35) for (let k = y - run; k < y; k++) ink[k * w + x] = 0;
            run = 0;
          }
        }
      }
    }
    // 去噪：孤立像素
    const clean = new Uint8Array(ink);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      if (!ink[y * w + x]) continue;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) n += ink[(y + dy) * w + x + dx];
      if (n <= 2) clean[y * w + x] = 0;
    }
    return clean;
  }
  /* 投影分割：先分行，再在行内分字 */
  function segment(ink, w, h) {
    const rowCount = new Array(h).fill(0);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rowCount[y] += ink[y * w + x];
    const rows = [];
    let inRow = false, start = 0;
    for (let y = 0; y < h; y++) {
      const has = rowCount[y] > Math.max(2, w * 0.002);
      if (has && !inRow) { inRow = true; start = y; }
      if (!has && inRow) { inRow = false; if (y - start > 6) rows.push([start, y]); }
    }
    if (inRow) rows.push([start, h]);
    // 合并过近的行（上下结构汉字可能断开）
    const merged = [];
    for (const r of rows) {
      const last = merged[merged.length - 1];
      if (last && r[0] - last[1] < (last[1] - last[0]) * 0.35) last[1] = r[1];
      else merged.push([...r]);
    }
    const cells = [];
    for (const [y0, y1] of merged) {
      const colCount = new Array(w).fill(0);
      for (let y = y0; y < y1; y++) for (let x = 0; x < w; x++) colCount[x] += ink[y * w + x];
      const rowH = y1 - y0;
      let inCol = false, cs = 0;
      const cols = [];
      for (let x = 0; x < w; x++) {
        const has = colCount[x] > 0;
        if (has && !inCol) { inCol = true; cs = x; }
        if (!has && inCol) {
          inCol = false;
          if (x - cs > 3) cols.push([cs, x]);
        }
      }
      if (inCol) cols.push([cs, w]);
      // 合并间距很小的相邻片段（左右结构汉字）
      const mergedCols = [];
      for (const c of cols) {
        const last = mergedCols[mergedCols.length - 1];
        if (last && c[0] - last[1] < rowH * 0.16 && (c[1] - last[0]) < rowH * 1.25) last[1] = c[1];
        else mergedCols.push([...c]);
      }
      for (const [x0, x1] of mergedCols) {
        // 收紧上下边界
        let top = y1, bottom = y0;
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
          if (ink[y * w + x]) { if (y < top) top = y; if (y > bottom) bottom = y; }
        }
        if (bottom - top < 5) continue;
        cells.push({ x: x0, y: top, w: x1 - x0, h: bottom - top + 1, rowH });
      }
    }
    return cells;
  }
  /* 把单个字形裁成透明底 PNG（墨迹保留原灰度作 alpha） */
  function cropGlyph(sourceCanvas, cell, padRatio) {
    const pad = Math.round(Math.max(cell.w, cell.h) * (padRatio || 0.08));
    const size = Math.max(cell.w, cell.h) + pad * 2;
    const cv = document.createElement("canvas"); cv.width = size; cv.height = size;
    const ctx = cv.getContext("2d", { willReadFrequently: true });
    const dx = (size - cell.w) / 2, dy = (size - cell.h) / 2;
    ctx.drawImage(sourceCanvas, cell.x, cell.y, cell.w, cell.h, dx, dy, cell.w, cell.h);
    const img = ctx.getImageData(0, 0, size, size);
    const d = img.data;
    for (let i = 0; i < size * size; i++) {
      const gray = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
      const alpha = XS.clamp((235 - gray) / 200, 0, 1);
      d[i * 4] = 40; d[i * 4 + 1] = 34; d[i * 4 + 2] = 30;
      d[i * 4 + 3] = Math.round(alpha * 255);
    }
    ctx.putImageData(img, 0, 0);
    return cv.toDataURL("image/png");
  }
  async function extractFromImage(img, opts) {
    const { cv, ctx, w, h } = toGrayCanvas(img, 1800);
    const ink = binarize(ctx, w, h, opts);
    const cells = segment(ink, w, h);
    return cells.map(cell => ({ cell, dataURL: cropGlyph(cv, cell) }));
  }
  /* 纸张横线检测（图纸校准用）：找横贯的长线行 */
  function detectRuledLines(img) {
    const { ctx, w, h } = toGrayCanvas(img, 1200);
    const data = ctx.getImageData(0, 0, w, h).data;
    const rowDark = new Array(h).fill(0);
    for (let y = 0; y < h; y++) {
      let dark = 0, run = 0, maxRun = 0;
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        if (gray < 205) { dark++; run++; if (run > maxRun) maxRun = run; } else run = 0;
      }
      rowDark[y] = maxRun > w * 0.45 ? dark / w : 0;
    }
    const lines = [];
    let inLine = false, start = 0, peak = 0;
    for (let y = 0; y < h; y++) {
      if (rowDark[y] > 0.3 && !inLine) { inLine = true; start = y; peak = y; }
      if (inLine && rowDark[y] > rowDark[peak]) peak = y;
      if (rowDark[y] <= 0.3 && inLine) { inLine = false; lines.push(peak / h); }
    }
    if (inLine) lines.push(peak / h);
    return lines.filter((v, i, a) => i === 0 || v - a[i - 1] > 0.012);
  }
  return { extractFromImage, detectRuledLines, binarize, segment };
})();
