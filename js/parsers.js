"use strict";
/* 携首 · 文档与字体解析（纯浏览器本地处理，不上传文件） */
XS.parsers = (function () {
  async function inflate(bytes, format) {
    const ds = new DecompressionStream(format || "deflate-raw");
    const stream = new Blob([bytes]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  /* ---- ZIP 读取（供 DOCX） ---- */
  async function unzip(arrayBuffer) {
    const buf = new Uint8Array(arrayBuffer);
    const view = new DataView(arrayBuffer);
    let eocd = -1;
    for (let i = buf.length - 22; i >= 0 && i > buf.length - 66000; i--) {
      if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error("不是有效的 ZIP/DOCX 文件");
    const count = view.getUint16(eocd + 10, true);
    let off = view.getUint32(eocd + 16, true);
    const files = {};
    const dec = new TextDecoder();
    for (let n = 0; n < count; n++) {
      if (view.getUint32(off, true) !== 0x02014b50) break;
      const method = view.getUint16(off + 10, true);
      const compSize = view.getUint32(off + 20, true);
      const nameLen = view.getUint16(off + 28, true);
      const extraLen = view.getUint16(off + 30, true);
      const commentLen = view.getUint16(off + 32, true);
      const localOff = view.getUint32(off + 42, true);
      const name = dec.decode(buf.slice(off + 46, off + 46 + nameLen));
      const lNameLen = view.getUint16(localOff + 26, true);
      const lExtraLen = view.getUint16(localOff + 28, true);
      const dataStart = localOff + 30 + lNameLen + lExtraLen;
      const comp = buf.slice(dataStart, dataStart + compSize);
      files[name] = { method, comp };
      off += 46 + nameLen + extraLen + commentLen;
    }
    return {
      names: Object.keys(files),
      async read(name) {
        const f = files[name]; if (!f) return null;
        if (f.method === 0) return f.comp;
        if (f.method === 8) return inflate(f.comp, "deflate-raw");
        throw new Error("不支持的压缩方式: " + f.method);
      }
    };
  }
  /* ---- DOCX ---- */
  async function parseDocx(arrayBuffer) {
    const zip = await unzip(arrayBuffer);
    const xmlBytes = await zip.read("word/document.xml");
    if (!xmlBytes) throw new Error("DOCX 中未找到正文（word/document.xml）");
    const xml = new TextDecoder().decode(xmlBytes);
    const doc = new DOMParser().parseFromString(xml, "text/xml");
    const paras = [];
    const pNodes = doc.getElementsByTagName("w:p");
    for (const p of pNodes) {
      let line = "";
      const walk = node => {
        for (const child of node.childNodes) {
          const tag = child.nodeName;
          if (tag === "w:t") line += child.textContent;
          else if (tag === "w:tab") line += "\t";
          else if (tag === "w:br" || tag === "w:cr") line += "\n";
          else if (child.childNodes && child.childNodes.length) walk(child);
        }
      };
      walk(p);
      paras.push(line);
    }
    const hasTables = doc.getElementsByTagName("w:tbl").length > 0;
    const hasMath = xml.includes("m:oMath");
    const warnings = [];
    if (hasTables) warnings.push("文档含表格，已按段落顺序提取文字，表格结构未保留，请校对。");
    if (hasMath) warnings.push("文档含公式，公式内容无法可靠提取，请手动补写。");
    if (zip.names.some(n => n.startsWith("word/media/"))) warnings.push("文档含图片，图片未导入。");
    return { text: paras.join("\n"), warnings };
  }
  /* ---- PDF 可选文本（尽力提取） ---- */
  function decodePdfString(s) {
    return s.replace(/\\([nrtbf()\\])/g, (m, c) => ({ n: "\n", r: "", t: "\t", b: "", f: "", "(": "(", ")": ")", "\\": "\\" }[c]))
            .replace(/\\([0-7]{1,3})/g, (m, o) => String.fromCharCode(parseInt(o, 8)));
  }
  async function pdfStreams(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    const latin = new TextDecoder("latin1").decode(bytes);
    const streams = [];
    let idx = 0;
    while (true) {
      const s = latin.indexOf("stream", idx); if (s < 0) break;
      if (latin.slice(s - 3, s) === "end") { idx = s + 6; continue; }
      let start = s + 6;
      if (latin[start] === "\r") start++;
      if (latin[start] === "\n") start++;
      const end = latin.indexOf("endstream", start); if (end < 0) break;
      const dict = latin.slice(Math.max(0, s - 600), s);
      let data = bytes.slice(start, end);
      if (data.length && data[data.length - 1] === 10) data = data.slice(0, -1);
      if (data.length && data[data.length - 1] === 13) data = data.slice(0, -1);
      streams.push({ dict, data });
      idx = end + 9;
    }
    return streams;
  }
  async function parsePdfText(arrayBuffer) {
    const streams = await pdfStreams(arrayBuffer);
    const pages = [];
    for (const st of streams) {
      if (!/FlateDecode/.test(st.dict) && !/BT/.test(new TextDecoder("latin1").decode(st.data.slice(0, 2000)))) continue;
      let content;
      try {
        content = /FlateDecode/.test(st.dict)
          ? new TextDecoder("latin1").decode(await inflate(st.data, "deflate"))
          : new TextDecoder("latin1").decode(st.data);
      } catch (e) { continue; }
      if (!content.includes("BT")) continue;
      let text = "";
      const tokenRe = /\((?:\\.|[^()\\])*\)\s*Tj|\[(?:[^\]])*\]\s*TJ|T\*|Td|TD|<([0-9A-Fa-f\s]+)>\s*Tj/g;
      let m;
      while ((m = tokenRe.exec(content))) {
        const tok = m[0];
        if (tok === "T*" || tok === "Td" || tok === "TD") { text += "\n"; continue; }
        if (m[1] != null) {
          const hex = m[1].replace(/\s/g, "");
          for (let i = 0; i + 3 < hex.length; i += 4) {
            const code = parseInt(hex.slice(i, i + 4), 16);
            if (code > 31) text += String.fromCharCode(code);
          }
          continue;
        }
        const strs = tok.match(/\((?:\\.|[^()\\])*\)/g) || [];
        for (const s of strs) text += decodePdfString(s.slice(1, -1));
        if (/Tj$/.test(tok)) text += "";
      }
      text = text.replace(/\n{3,}/g, "\n\n").trim();
      if (text) pages.push(text);
    }
    return pages.join("\n\n");
  }
  /* ---- PDF 图纸：提取内嵌 JPEG 页面图（尽力而为） ---- */
  async function parsePdfImages(arrayBuffer) {
    const streams = await pdfStreams(arrayBuffer);
    // 大文件分块转 base64，避免栈溢出
    const out = [];
    for (const st of streams) {
      if (!/DCTDecode/.test(st.dict) || st.data.length <= 2000) continue;
      let bin = "";
      for (let i = 0; i < st.data.length; i += 32768) {
        bin += String.fromCharCode.apply(null, st.data.subarray(i, i + 32768));
      }
      out.push("data:image/jpeg;base64," + btoa(bin));
    }
    return out;
  }
  /* ---- 字体 cmap 解析（TTF/OTF 缺字检测） ---- */
  function parseFontCoverage(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    const tag = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
    if (tag === "wOFF" || tag === "wOF2") return { supported: false, reason: tag === "wOF2" ? "WOFF2 压缩字体无法在浏览器内解析 cmap，缺字检测不可用" : "WOFF 字体缺字检测不可用" };
    if (tag === "ttcf") return { supported: false, reason: "字体集合（TTC）缺字检测不可用" };
    const numTables = view.getUint16(4);
    let cmapOff = -1, nameOff = -1;
    for (let i = 0; i < numTables; i++) {
      const rec = 12 + i * 16;
      const t = String.fromCharCode(view.getUint8(rec), view.getUint8(rec + 1), view.getUint8(rec + 2), view.getUint8(rec + 3));
      if (t === "cmap") cmapOff = view.getUint32(rec + 8);
      if (t === "name") nameOff = view.getUint32(rec + 8);
    }
    let family = "";
    if (nameOff > 0) {
      try {
        const count = view.getUint16(nameOff + 2), storage = nameOff + view.getUint16(nameOff + 4);
        for (let i = 0; i < count; i++) {
          const rec = nameOff + 6 + i * 12;
          const platform = view.getUint16(rec), nameId = view.getUint16(rec + 6);
          const len = view.getUint16(rec + 8), off = storage + view.getUint16(rec + 10);
          if (nameId === 1 && len > 0 && len < 200) {
            if (platform === 3 || platform === 0) {
              let s = ""; for (let j = 0; j < len; j += 2) s += String.fromCharCode(view.getUint16(off + j));
              family = s; break;
            } else if (platform === 1) {
              let s = ""; for (let j = 0; j < len; j++) s += String.fromCharCode(view.getUint8(off + j));
              family = s;
            }
          }
        }
      } catch (e) { /* ignore */ }
    }
    if (cmapOff < 0) return { supported: false, reason: "字体无 cmap 表", family };
    const nSub = view.getUint16(cmapOff + 2);
    let best = -1, bestScore = -1;
    for (let i = 0; i < nSub; i++) {
      const rec = cmapOff + 4 + i * 8;
      const platform = view.getUint16(rec), enc = view.getUint16(rec + 2);
      const sub = cmapOff + view.getUint32(rec + 4);
      const format = view.getUint16(sub);
      let score = -1;
      if (format === 12) score = 3; else if (format === 4) score = 2;
      if (platform === 3 && enc === 10) score += 2;
      if (platform === 3 && enc === 1) score += 1;
      if (score > bestScore) { bestScore = score; best = sub; }
    }
    if (best < 0) return { supported: false, reason: "cmap 格式不受支持", family };
    const format = view.getUint16(best);
    const covered = new Set();
    if (format === 4) {
      const segCount = view.getUint16(best + 6) / 2;
      const endOff = best + 14, startOff = endOff + segCount * 2 + 2;
      const deltaOff = startOff + segCount * 2, rangeOff = deltaOff + segCount * 2;
      for (let s = 0; s < segCount; s++) {
        const end = view.getUint16(endOff + s * 2), start = view.getUint16(startOff + s * 2);
        if (start === 0xFFFF) continue;
        const delta = view.getInt16(deltaOff + s * 2), ro = view.getUint16(rangeOff + s * 2);
        for (let c = start; c <= end && c < 0x10000; c++) {
          let glyph = 0;
          if (ro === 0) glyph = (c + delta) & 0xFFFF;
          else {
            const gi = rangeOff + s * 2 + ro + (c - start) * 2;
            glyph = view.getUint16(gi);
            if (glyph) glyph = (glyph + delta) & 0xFFFF;
          }
          if (glyph) covered.add(c);
        }
      }
    } else if (format === 12) {
      const nGroups = view.getUint32(best + 12);
      for (let g = 0; g < nGroups; g++) {
        const rec = best + 16 + g * 12;
        const start = view.getUint32(rec), end = view.getUint32(rec + 4);
        for (let c = start; c <= end && c - start < 200000; c++) covered.add(c);
      }
    }
    return { supported: true, covered, family };
  }
  return { unzip, parseDocx, parsePdfText, parsePdfImages, parseFontCoverage };
})();
