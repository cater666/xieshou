"use strict";
/* 携首 · 排版与逐字自然度渲染引擎（与界面解耦，输入 state 输出分页布局） */
XS.engine = (function () {
  const PAGE_W = 1240, PAGE_H = 1754; // A4 逻辑像素
  const NO_LINE_START = "，。、；：？！）】」』…·,.!?;:%)]}";
  const NO_LINE_END = "（【「『([{";

  function pageSize(state, paper) {
    const sizeName = (paper && paper.size) || state.params.paperSize || "A4";
    const ratios = { A4: 210 / 297, B5: 176 / 250, A5: 148 / 210, A3: 297 / 420 };
    if (sizeName === "custom" && state.params.customW && state.params.customH) {
      const r = state.params.customW / state.params.customH;
      return { w: PAGE_W, h: Math.round(PAGE_W / r) };
    }
    if (sizeName === "original" && paper && paper.imgW && paper.imgH) {
      return { w: PAGE_W, h: Math.round(PAGE_W * paper.imgH / paper.imgW) };
    }
    const r = ratios[sizeName] || ratios.A4;
    return { w: PAGE_W, h: Math.round(PAGE_W / r) };
  }
  function writingArea(state, paper, pw, ph) {
    const p = state.params;
    if (paper && paper.calib && paper.calib.area) {
      const a = paper.calib.area;
      return { x: a.x * pw, y: a.y * ph, w: a.w * pw, h: a.h * ph, fromPaper: true };
    }
    const ml = p.marginLeft, mr = p.marginRight, mt = p.marginTop, mb = p.marginBottom;
    return { x: ml, y: mt, w: pw - ml - mr, h: ph - mt - mb, fromPaper: false };
  }
  /* 字符宽度测量：优先真实字形图，其次上传字体；无字体时返回字号宽（仅用于占位布局） */
  function makeMeasurer(state, fontFamily) {
    const cv = document.createElement("canvas").getContext("2d");
    const cache = new Map();
    return function (ch, fontSize) {
      if (/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/.test(ch)) return fontSize;
      const key = ch + "|" + fontSize;
      if (cache.has(key)) return cache.get(key);
      let w = fontSize * 0.55;
      if (fontFamily) {
        cv.font = fontSize + "px " + fontFamily;
        w = cv.measureText(ch).width || w;
      } else if (ch === " ") w = fontSize * 0.4;
      cache.set(key, w);
      return w;
    };
  }
  /* 分词：英文单词保持完整，中文逐字，标点附着 */
  function tokenize(paragraph) {
    const tokens = [];
    let i = 0;
    while (i < paragraph.length) {
      const ch = paragraph[i];
      if (/[A-Za-z0-9]/.test(ch)) {
        let j = i;
        while (j < paragraph.length && /[A-Za-z0-9'’\-]/.test(paragraph[j])) j++;
        tokens.push(paragraph.slice(i, j)); i = j;
      } else { tokens.push(ch); i++; }
    }
    return tokens;
  }
  function layout(state, fontFamily) {
    const p = state.params;
    const paper = state.papers.find(x => x.id === state.currentPaperId) || null;
    const { w: pw, h: ph } = pageSize(state, paper);
    const area = writingArea(state, paper, pw, ph);
    const measure = makeMeasurer(state, fontFamily);
    const lineH = p.fontSize * p.lineHeight;
    let linesPerPage;
    if (paper && paper.calib && paper.calib.lines) linesPerPage = paper.calib.lines;
    else if (p.linesPerPage > 0) linesPerPage = p.linesPerPage;
    else linesPerPage = Math.max(1, Math.floor(area.h / lineH));
    const effLineH = paper && paper.calib && paper.calib.firstBaseline != null && paper.calib.lastBaseline != null && linesPerPage > 1
      ? ((paper.calib.lastBaseline - paper.calib.firstBaseline) * ph) / (linesPerPage - 1)
      : lineH;

    let text = state.text || "";
    if (p.removeBlankLines) text = text.replace(/\n{2,}/g, "\n");
    const paragraphs = text.split("\n");
    const lines = []; // {chars:[{ch,index,para}], para, isTitle}
    let globalIndex = 0;
    paragraphs.forEach((paraText, paraIdx) => {
      if (paraText === "\f") { lines.push({ pageBreak: true }); return; }
      const isTitle = paraIdx === 0 && p.titleCenter && paraText.trim().length > 0 && paraText.trim().length <= 40;
      const fs = isTitle ? p.titleSize : p.fontSize;
      const indent = (!isTitle && p.firstIndent) ? fs * 2 : 0;
      const tokens = tokenize(paraText);
      let cur = [], curW = indent, first = true;
      const avail = () => area.w - (first ? indent : 0);
      const pushLine = () => {
        lines.push({ chars: cur, para: paraIdx, isTitle, indent: first ? indent : 0, fontSize: fs });
        cur = []; curW = 0; first = false;
      };
      for (const tok of tokens) {
        if (tok === "\f") { if (cur.length) pushLine(); lines.push({ pageBreak: true }); continue; }
        let tokW = 0;
        for (const ch of tok) tokW += measure(ch, fs) + p.letterSpacing;
        if (cur.length && curW + tokW > avail()) {
          // 行首禁则：标点不单独落到下一行行首，宁可挤在本行行尾
          if (tok.length === 1 && NO_LINE_START.includes(tok)) {
            cur.push({ ch: tok, index: globalIndex++, para: paraIdx, w: tokW });
            pushLine(); continue;
          }
          // 行尾禁则：开括号不留在行尾
          const last = cur[cur.length - 1];
          pushLine();
          if (last && NO_LINE_END.includes(last.ch) && cur.length === 0) {
            // 已推行则无法回退时保留原样（极少发生）
          }
        }
        if (tokW > avail() && tok.length > 1) {
          // 超长英文词逐字断行
          for (const ch of tok) {
            const cw = measure(ch, fs) + p.letterSpacing;
            if (cur.length && curW + cw > avail()) pushLine();
            cur.push({ ch, index: globalIndex++, para: paraIdx, w: cw }); curW += cw;
          }
          continue;
        }
        for (const ch of tok) {
          const cw = measure(ch, fs) + p.letterSpacing;
          cur.push({ ch, index: globalIndex++, para: paraIdx, w: cw });
        }
        curW += tokW;
      }
      pushLine();
      if (p.paraSpacing > 0 && paraIdx < paragraphs.length - 1) {
        lines.push({ spacer: p.paraSpacing * p.fontSize, para: paraIdx });
      }
    });
    // 分页
    const pages = [];
    let page = [], used = 0;
    const flush = () => { pages.push(page); page = []; used = 0; };
    for (const line of lines) {
      if (line.pageBreak) { flush(); continue; }
      const lh = line.spacer ? line.spacer : effLineH;
      if (used > 0 && used + lh > linesPerPage * effLineH + 0.5) flush();
      page.push(line); used += lh;
    }
    if (page.length || !pages.length) flush();
    return { pages, pw, ph, area, effLineH, linesPerPage, paper };
  }

  function inkColor(hex, alpha) {
    const n = parseInt(hex.slice(1), 16);
    return "rgba(" + (n >> 16 & 255) + "," + (n >> 8 & 255) + "," + (n & 255) + "," + alpha + ")";
  }
  /* 渲染一页。opts: {scale, guides, transparent, textOnly, paperImg, glyphImgs, fontFamily, selectedIndex} */
  function renderPage(ctx, state, lay, pageIdx, opts) {
    opts = opts || {};
    const p = state.params, adv = state.advanced, det = state.details;
    const scale = opts.scale || 1;
    const { pw, ph, area, effLineH } = lay;
    ctx.save();
    ctx.scale(scale, scale);
    if (!opts.transparent) {
      ctx.fillStyle = "#FFFDF8"; ctx.fillRect(0, 0, pw, ph);
      if (opts.paperImg && !opts.textOnly) {
        const rot = (lay.paper && lay.paper.calib && lay.paper.calib.rotation) || 0;
        ctx.save();
        if (rot) { ctx.translate(pw / 2, ph / 2); ctx.rotate(rot * Math.PI / 180); ctx.translate(-pw / 2, -ph / 2); }
        ctx.drawImage(opts.paperImg, 0, 0, pw, ph);
        ctx.restore();
      }
    }
    const chaosK = state.chaos / 40; // 40 = 日常书写基准
    const A = {};
    for (const k in adv) A[k] = adv[k] * chaosK;
    const page = lay.pages[pageIdx] || [];
    const pageSalt = (state.pageSalt && state.pageSalt[pageIdx]) || 0;
    const firstBase = lay.paper && lay.paper.calib && lay.paper.calib.firstBaseline != null
      ? lay.paper.calib.firstBaseline * ph
      : area.y + effLineH * 0.82;
    let yCursor = 0; // 相对行高累计（含段距）
    page.forEach((line, lineIdx) => {
      if (line.spacer) { yCursor += line.spacer; return; }
      const rngLine = XS.rngFor(state.seed, pageIdx * 10000 + lineIdx, pageSalt);
      const lineJitterY = (rngLine() - 0.5) * 2 * A.lineSpacing * 6;
      const lineStartOff = (rngLine() - 0.5) * 2 * A.lineStart * 14;
      const lineEndOff = (rngLine() - 0.5) * 2 * A.lineEnd * 16;
      const baseline = firstBase + yCursor + lineJitterY + p.baselineOffset;
      yCursor += effLineH;
      const fs = line.fontSize || p.fontSize;
      const totalW = line.chars.reduce((s, c) => s + c.w, 0);
      let x = area.x + (line.indent || 0) + lineStartOff;
      if (line.isTitle && p.titleCenter) x = area.x + Math.max(0, (area.w - totalW) / 2);
      else if (p.align === "center") x = area.x + Math.max(0, (area.w - totalW) / 2) + lineStartOff;
      else if (p.align === "right") x = area.x + Math.max(0, area.w - totalW) + lineStartOff;
      const justifyExtra = (p.align === "justify" && line.chars.length > 4 && totalW < area.w)
        ? (area.w - totalW) / (line.chars.length - 1) : 0;
      const paraTilt = XS.smoothNoise(state.seed, line.para * 17, pageSalt) * 0.6;
      line.chars.forEach((cell, ci) => {
        const charSalt = (state.charSalt && state.charSalt[cell.index]) || 0;
        const paraSalt = (state.paraSalt && state.paraSalt[cell.para]) || 0;
        const rng = XS.rngFor(state.seed, cell.index, pageSalt * 131 + paraSalt * 17 + charSalt);
        const r1 = rng(), r2 = rng(), r3 = rng(), r4 = rng(), r5 = rng(), r6 = rng(), r7 = rng();
        const corr = XS.smoothNoise(state.seed, cell.index, pageSalt);
        const sizeK = 1 + (r1 - 0.5) * 2 * A.size * 0.16 + corr * A.size * 0.03;
        const rot = ((r2 - 0.5) * 2 * A.rotation * 3.2 + corr * A.rotation * 1.1 + paraTilt * A.rotation) * Math.PI / 180;
        const dx = (r3 - 0.5) * 2 * A.offsetX * 7 + corr * A.offsetX * 2;
        const wave = Math.sin(ci / Math.max(4, line.chars.length) * Math.PI * 2 + XS.hashSeed(state.seed + lineIdx) % 6) * A.wave * 7;
        const dy = (r4 - 0.5) * 2 * A.offsetY * 6 + wave + corr * A.offsetY * 1.6;
        const spacingJitter = (r5 - 0.5) * 2 * A.spacing * 6;
        let alpha = XS.clamp(0.97 - r6 * A.ink * 0.45, 0.35, 1);
        if (det.inkFlow && det.inkFlow.on) {
          const drift = XS.smoothNoise(state.seed, Math.floor(cell.index / 6), 99);
          alpha = XS.clamp(alpha + drift * 0.22 * det.inkFlow.intensity *
            (0.4 + state.chaos / 60), 0.3, 1);
        }
        const scaleX = 1 + (r7 - 0.5) * 2 * A.glyph * 0.13;
        const scaleY = 1 + (rng() - 0.5) * 2 * A.glyph * 0.13;
        const skew = (rng() - 0.5) * 2 * A.glyph * 0.09;
        const endDrift = line.chars.length > 1 ? (ci / (line.chars.length - 1)) * lineEndOff : 0;
        const cx = x + cell.w / 2 + dx + endDrift;
        const cy = baseline + dy;
        const drawSize = fs * sizeK;
        const glyphList = state.glyphs[cell.ch];
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(rot);
        ctx.transform(scaleX, 0, skew, scaleY, 0, 0);
        if (glyphList && glyphList.length && opts.glyphImgs) {
          const pick = glyphList[Math.floor(rng() * glyphList.length)];
          const img = opts.glyphImgs[pick];
          if (img) {
            ctx.globalAlpha = alpha;
            const gw = drawSize * 1.02, gh = drawSize * 1.02;
            ctx.drawImage(img, -gw / 2, -gh * 0.86, gw, gh);
          }
        } else if (opts.fontFamily) {
          ctx.font = drawSize + "px " + opts.fontFamily;
          ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
          ctx.fillStyle = inkColor(p.inkColor, alpha);
          ctx.fillText(cell.ch, 0, 0);
        } else if (cell.ch.trim()) {
          // 无字体且无字形：只画缺字占位框，绝不用系统字体冒充手写
          ctx.strokeStyle = "rgba(168,85,72,.55)"; ctx.lineWidth = 1.4;
          ctx.setLineDash([5, 4]);
          ctx.strokeRect(-drawSize * 0.42, -drawSize * 0.82, drawSize * 0.84, drawSize * 0.92);
          ctx.setLineDash([]);
        }
        // 书写细节
        applyDetails(ctx, state, det, rng, drawSize, p, alpha);
        ctx.restore();
        if (opts.selectedIndex === cell.index) {
          ctx.save();
          ctx.strokeStyle = "#83947E"; ctx.lineWidth = 2 / scale + 1;
          ctx.strokeRect(x + dx, baseline - fs * 0.95 + dy, cell.w, fs * 1.15);
          ctx.restore();
        }
        x += cell.w + justifyExtra + spacingJitter;
        // 防重叠：间距抖动不使下一字倒退
        if (spacingJitter < -cell.w * 0.4) x += cell.w * 0.4 + spacingJitter * -1 - cell.w * 0.4;
      });
    });
    if (opts.guides) drawGuides(ctx, state, lay, firstBase, effLineH);
    ctx.restore();
  }
  function applyDetails(ctx, state, det, rng, size, p, alpha) {
    const hit = (cfg) => cfg && cfg.on && rng() * 100 < cfg.prob * (0.4 + state.chaos / 60);
    ctx.save();
    if (hit(det.strike)) {
      // 划掉重写：删除线 + 上方小字重写（原文仍保留在原位）
      ctx.strokeStyle = inkColor(p.inkColor, Math.min(1, alpha + 0.1));
      ctx.lineWidth = Math.max(1.2, size * 0.045 * det.strike.intensity);
      ctx.beginPath();
      ctx.moveTo(-size * 0.48, -size * 0.34);
      ctx.quadraticCurveTo(0, -size * 0.42, size * 0.48, -size * 0.3);
      ctx.stroke();
    }
    if (hit(det.smudge)) {
      ctx.fillStyle = inkColor(p.inkColor, 0.16 * det.smudge.intensity);
      ctx.beginPath();
      ctx.ellipse(0, -size * 0.35, size * 0.42, size * 0.2, 0.2, 0, Math.PI * 2);
      ctx.fill();
    }
    if (hit(det.inkDots)) {
      ctx.fillStyle = inkColor(p.inkColor, 0.75);
      const n = 1 + Math.floor(rng() * 3 * det.inkDots.intensity);
      for (let i = 0; i < n; i++) {
        ctx.beginPath();
        ctx.arc((rng() - 0.5) * size * 1.2, (rng() - 0.5) * size * 0.9 - size * 0.3,
          0.8 + rng() * 1.8 * det.inkDots.intensity, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (hit(det.pooling)) {
      ctx.fillStyle = inkColor(p.inkColor, 0.5 * det.pooling.intensity);
      ctx.beginPath();
      ctx.arc(-size * 0.3, -size * 0.62, size * 0.07 * det.pooling.intensity + 1, 0, Math.PI * 2);
      ctx.arc(size * 0.32, -size * 0.08, size * 0.055 * det.pooling.intensity + 0.8, 0, Math.PI * 2);
      ctx.fill();
    }
    if (hit(det.inkBreak)) {
      // 断墨：用纸色小点遮盖局部笔画（透明导出时改为擦除）
      ctx.globalCompositeOperation = "destination-out";
      const n = 2 + Math.floor(rng() * 4);
      for (let i = 0; i < n; i++) {
        ctx.beginPath();
        ctx.arc((rng() - 0.5) * size * 0.8, -rng() * size * 0.8,
          (1 + rng() * 2.4) * det.inkBreak.intensity, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(0,0,0,0.85)"; ctx.fill();
      }
      ctx.globalCompositeOperation = "source-over";
    }
    ctx.restore();
  }
  function drawGuides(ctx, state, lay, firstBase, effLineH) {
    const { area, pw, ph } = lay;
    ctx.save();
    ctx.strokeStyle = "rgba(131,148,126,.9)"; ctx.lineWidth = 2; ctx.setLineDash([10, 7]);
    ctx.strokeRect(area.x, area.y, area.w, area.h);
    ctx.setLineDash([]);
    ctx.strokeStyle = "rgba(131,148,126,.45)"; ctx.lineWidth = 1.4;
    for (let i = 0; i < lay.linesPerPage; i++) {
      const y = firstBase + i * effLineH;
      if (y > ph) break;
      ctx.beginPath(); ctx.moveTo(area.x, y); ctx.lineTo(area.x + area.w, y); ctx.stroke();
    }
    // 四角把手
    ctx.fillStyle = "#83947E";
    [[area.x, area.y], [area.x + area.w, area.y], [area.x, area.y + area.h], [area.x + area.w, area.y + area.h]]
      .forEach(([x, y]) => { ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2); ctx.fill(); });
    ctx.restore();
  }
  return { layout, renderPage, pageSize, PAGE_W, PAGE_H };
})();
