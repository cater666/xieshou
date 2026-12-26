"use strict";
/* 携首 · 导出：PNG/JPG/PDF/ZIP（纯客户端生成，无第三方库） */
XS.exporters = (function () {
  const CRC_TABLE = (() => {
    const t = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c;
    }
    return t;
  })();
  function crc32(bytes) {
    let c = -1;
    for (let i = 0; i < bytes.length; i++) c = (c >>> 8) ^ CRC_TABLE[(c ^ bytes[i]) & 0xFF];
    return (c ^ -1) >>> 0;
  }
  /* ZIP（store 方式，图片本身已压缩） */
  function makeZip(files) { // [{name, bytes:Uint8Array}]
    const enc = new TextEncoder();
    const chunks = [], central = [];
    let offset = 0;
    const now = new Date();
    const dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xFFFF;
    const dosDate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xFFFF;
    for (const f of files) {
      const nameBytes = enc.encode(f.name);
      const crc = crc32(f.bytes);
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true);
      local.setUint16(6, 0x0800, true); // UTF-8 文件名
      local.setUint16(8, 0, true);
      local.setUint16(10, dosTime, true); local.setUint16(12, dosDate, true);
      local.setUint32(14, crc, true);
      local.setUint32(18, f.bytes.length, true); local.setUint32(22, f.bytes.length, true);
      local.setUint16(26, nameBytes.length, true);
      chunks.push(new Uint8Array(local.buffer), nameBytes, f.bytes);
      const cen = new DataView(new ArrayBuffer(46));
      cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true);
      cen.setUint16(8, 0x0800, true); cen.setUint16(10, 0, true);
      cen.setUint16(12, dosTime, true); cen.setUint16(14, dosDate, true);
      cen.setUint32(16, crc, true);
      cen.setUint32(20, f.bytes.length, true); cen.setUint32(24, f.bytes.length, true);
      cen.setUint16(28, nameBytes.length, true);
      cen.setUint32(42, offset, true);
      central.push(new Uint8Array(cen.buffer), nameBytes);
      offset += 30 + nameBytes.length + f.bytes.length;
    }
    const centralSize = central.reduce((s, c) => s + c.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, centralSize, true); end.setUint32(16, offset, true);
    return new Blob([...chunks, ...central, new Uint8Array(end.buffer)], { type: "application/zip" });
  }
  /* PDF：每页一张 JPEG 全幅图 */
  function makePdf(pages) { // [{jpeg:Uint8Array, w, h, pageWpt, pageHpt}]
    const enc = new TextEncoder();
    const parts = []; let length = 0;
    const offsets = [];
    const push = data => {
      const bytes = typeof data === "string" ? enc.encode(data) : data;
      parts.push(bytes); length += bytes.length;
    };
    push("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
    const nPages = pages.length;
    const catalogId = 1, pagesId = 2;
    const pageIds = pages.map((_, i) => 3 + i * 3);
    const contentIds = pages.map((_, i) => 4 + i * 3);
    const imageIds = pages.map((_, i) => 5 + i * 3);
    const total = 2 + nPages * 3;
    const writeObj = (id, body) => {
      offsets[id] = length;
      push(id + " 0 obj\n");
      if (typeof body === "function") body(); else push(body);
      push("\nendobj\n");
    };
    writeObj(catalogId, "<< /Type /Catalog /Pages " + pagesId + " 0 R >>");
    writeObj(pagesId, "<< /Type /Pages /Count " + nPages + " /Kids [" + pageIds.map(id => id + " 0 R").join(" ") + "] >>");
    pages.forEach((pg, i) => {
      writeObj(pageIds[i],
        "<< /Type /Page /Parent " + pagesId + " 0 R /MediaBox [0 0 " + pg.pageWpt.toFixed(2) + " " + pg.pageHpt.toFixed(2) + "]" +
        " /Resources << /XObject << /Im0 " + imageIds[i] + " 0 R >> >> /Contents " + contentIds[i] + " 0 R >>");
      const content = "q " + pg.pageWpt.toFixed(2) + " 0 0 " + pg.pageHpt.toFixed(2) + " 0 0 cm /Im0 Do Q";
      writeObj(contentIds[i], "<< /Length " + content.length + " >>\nstream\n" + content + "\nendstream");
      writeObj(imageIds[i], () => {
        push("<< /Type /XObject /Subtype /Image /Width " + pg.w + " /Height " + pg.h +
             " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " + pg.jpeg.length + " >>\nstream\n");
        push(pg.jpeg);
        push("\nendstream");
      });
    });
    const xrefPos = length;
    let xref = "xref\n0 " + (total + 1) + "\n0000000000 65535 f \n";
    for (let id = 1; id <= total; id++) {
      xref += String(offsets[id]).padStart(10, "0") + " 00000 n \n";
    }
    push(xref);
    push("trailer\n<< /Size " + (total + 1) + " /Root " + catalogId + " 0 R >>\nstartxref\n" + xrefPos + "\n%%EOF");
    return new Blob(parts, { type: "application/pdf" });
  }
  function canvasToBytes(canvas, type, quality) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(async blob => {
        if (!blob) return reject(new Error("图片生成失败（画布可能过大，请降低 DPI）"));
        resolve(new Uint8Array(await blob.arrayBuffer()));
      }, type, quality);
    });
  }
  return { makeZip, makePdf, canvasToBytes, crc32 };
})();
