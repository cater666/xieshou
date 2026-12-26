"use strict";
/* 携首 · 主应用：状态、工作台界面、资源管理、导出与教程 */
(function () {
  const $ = XS.$, $$ = XS.$$;
  const DEFAULT_PARAMS = {
    fontSize: 44, inkColor: "#2B2622", letterSpacing: 2, lineHeight: 1.9, paraSpacing: 0.35,
    firstIndent: true, marginLeft: 110, marginRight: 110, marginTop: 120, marginBottom: 110,
    linesPerPage: 0, align: "left", baselineOffset: 0, titleSize: 58, titleCenter: true,
    removeBlankLines: false, paperSize: "A4", customW: 210, customH: 297
  };
  const DEFAULT_ADV = { size: 0.5, rotation: 0.5, offsetX: 0.5, offsetY: 0.5, spacing: 0.5,
    lineSpacing: 0.4, ink: 0.5, glyph: 0.5, wave: 0.4, lineStart: 0.5, lineEnd: 0.4 };
  const ADV_LABELS = { size: "大小变化", rotation: "字符旋转", offsetX: "水平偏移", offsetY: "垂直偏移",
    spacing: "字间距变化", lineSpacing: "行间距变化", ink: "墨水浓淡", glyph: "字形变化",
    wave: "行线波动", lineStart: "行首偏移", lineEnd: "行尾变化" };
  const DETAIL_DEFS = {
    strike: ["划掉重写", "部分文字出现删除线（原文保留）"],
    smudge: ["涂改效果", "模拟手写修改的墨迹晕染"],
    inkBreak: ["断墨效果", "局部笔画轻微缺失"],
    inkDots: ["漏墨效果", "少量自然小墨点"],
    pooling: ["墨水堆积", "起笔/收笔处墨水积累"],
    inkFlow: ["局部墨迹深浅", "连续书写中的浓淡漂移"]
  };
  const PRESETS = {
    "工整笔记": { chaos: 12 }, "日常作业": { chaos: 38 }, "课堂随记": { chaos: 55 },
    "随性书写": { chaos: 72 }, "快速书写": { chaos: 86 }
  };
  const INKS = [["#2B2622", "中性笔黑"], ["#1F3A6E", "深蓝"], ["#243447", "蓝黑"], ["#A63A2E", "红色"], ["#4A3728", "棕褐"]];
  let state = freshState();
  function freshState() {
    return {
      version: 1, projectId: XS.uid(), projectName: "未命名作品",
      text: "", params: { ...DEFAULT_PARAMS }, advanced: { ...DEFAULT_ADV },
      chaos: 38, seed: "xieshou-" + Math.random().toString(36).slice(2, 8),
      locked: false, pageSalt: {}, paraSalt: {}, charSalt: {},
      details: Object.fromEntries(Object.keys(DETAIL_DEFS).map(k => [k, { on: false, prob: 4, intensity: 0.7 }])),
      fonts: [], papers: [], currentFontId: null, currentPaperId: null,
      glyphs: {}, glyphName: "", projects: [], customPresets: [],
      settings: { aiEndpoint: "", ocrEndpoint: "", showGuides: true, previewText: "携首 · 永和九年岁在癸丑" },
      currentPage: 0, selectedIndex: -1, updatedAt: Date.now()
    };
  }
  let layout = null, fontFamily = null;
  const fontFaceCache = new Map(), paperImgCache = new Map(), glyphImgCache = {};
  let view = { zoom: 0.5, panX: 40, panY: 30, fit: true };
  let history = [], historyIdx = -1;
  let exportCancel = false;

  /* ---------- 持久化 ---------- */
  const saveSoon = XS.debounce(async () => {
    state.updatedAt = Date.now();
    try {
      const where = await XS.store.save(state);
      $("#save-text").textContent = "已自动保存到本机（" + where + "）" + new Date().toLocaleTimeString("zh-CN", { hour12: false });
    } catch (e) { XS.toast(e.message, true); }
  }, 600);
  function snapshot() {
    return JSON.stringify({ text: state.text, params: state.params, advanced: state.advanced,
      chaos: state.chaos, details: state.details, seed: state.seed });
  }
  const pushHistory = XS.debounce(() => {
    const snap = snapshot();
    if (history[historyIdx] === snap) return;
    history = history.slice(0, historyIdx + 1); history.push(snap);
    if (history.length > 80) history.shift();
    historyIdx = history.length - 1;
  }, 500);
  function applySnapshot(snap) {
    const s = JSON.parse(snap);
    Object.assign(state, s);
    syncPanel(); scheduleRender(); saveSoon();
  }

  /* ---------- 面板构建 ---------- */
  const ICONS = {
    text: "M5 6h14M5 12h14M5 18h8", font: "M6 19L12 5l6 14M8.5 13h7",
    paper: "M7 3h8l4 4v14H7zM15 3v4h4", layout: "M4 6h16M4 12h16M4 18h10",
    wave: "M3 12c3-6 6 6 9 0s6 6 9 0", detail: "M12 3l2 6 6 1-5 4 2 7-5-4-5 4 2-7-5-4 6-1z",
    page: "M7 3h11v18H7zM7 8h11M7 13h11", preset: "M5 7h14M5 12h14M5 17h14M9 5v4M15 10v4M8 15v4"
  };
  function icon(name) {
    return '<svg class="gicon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="' + ICONS[name] + '"/></svg>';
  }
  function paramRow(key, label, min, max, step, unit, note) {
    return '<div class="param"><label>' + label + '</label>' +
      '<input type="range" data-param="' + key + '" min="' + min + '" max="' + max + '" step="' + step + '">' +
      '<span class="val"><input type="number" data-param-num="' + key + '" min="' + min + '" max="' + max + '" step="' + step + '">' +
      '<span class="unit">' + (unit || "") + '</span></span>' +
      (note ? '<span class="param-note">' + note + '</span>' : "") + '</div>';
  }
  function advRow(key) {
    return '<div class="param"><label>' + ADV_LABELS[key] + '</label>' +
      '<input type="range" data-adv="' + key + '" min="0" max="1.6" step="0.05">' +
      '<span class="val"><input type="number" data-adv-num="' + key + '" min="0" max="1.6" step="0.05"></span></div>';
  }
  function group(num, iconName, title, body, open) {
    return '<section class="group' + (open ? "" : " closed") + '" data-group="' + num + '">' +
      '<button class="group-head"><span class="num">' + num + '</span>' + icon(iconName) +
      '<span class="gtitle">' + title + '</span><span class="chev">▾</span></button>' +
      '<div class="group-body">' + body +
      '<button class="group-reset" data-reset-group="' + num + '">恢复本组默认</button></div></section>';
  }
  function buildPanel() {
    const detailsHtml = Object.entries(DETAIL_DEFS).map(([k, [name, desc]]) =>
      '<div class="detail-row"><div class="detail-head"><label><b>' + name + '</b> <span class="hint">' + desc + '</span></label>' +
      '<span class="switch"><input type="checkbox" data-detail-on="' + k + '"><i></i></span></div>' +
      '<div class="param"><label>出现概率</label><input type="range" data-detail-prob="' + k + '" min="0" max="30" step="0.5">' +
      '<span class="val"><input type="number" data-detail-prob-num="' + k + '" min="0" max="30" step="0.5"><span class="unit">%</span></span></div>' +
      '<div class="param"><label>效果强度</label><input type="range" data-detail-int="' + k + '" min="0.1" max="2" step="0.1">' +
      '<span class="val"><input type="number" data-detail-int-num="' + k + '" min="0.1" max="2" step="0.1"></span></div></div>'
    ).join("");
    $("#panel-scroll").innerHTML =
      group("01", "text", "文字输入",
        '<textarea id="text-input" placeholder="在这里输入或粘贴文字…&#10;第一行可作标题（居中大字）。&#10;换行保留段落；单独一行的分页符可用插入分页按钮。"></textarea>' +
        '<div class="stats"><span>字数 <b id="stat-chars">0</b></span><span>段落 <b id="stat-paras">0</b></span><span>预计页数 <b id="stat-pages">1</b></span></div>' +
        '<div class="row"><button data-action="import-doc">上传 Word / PDF / TXT</button>' +
        '<button data-action="fullscreen-text">全屏编辑</button><button data-action="clear-text" class="danger">一键清空</button></div>' +
        '<div class="row"><input type="text" id="replace-from" placeholder="查找" style="flex:1">' +
        '<input type="text" id="replace-to" placeholder="替换为" style="flex:1">' +
        '<button data-action="replace-text">替换</button></div>' +
        '<label class="check"><input type="checkbox" data-param-check="removeBlankLines"> 自动删除多余空行</label>' +
        '<label class="check"><input type="checkbox" data-param-check="firstIndent"> 首行缩进两字</label>' +
        '<p class="hint">DOCX 提取正文与段落；PDF 提取可选文本，扫描版需 OCR（见设置中的服务状态）。公式、表格、图片无法可靠识别时会有明确提示。随机效果永不打乱字符顺序。</p>', true) +
      group("02", "font", "字体设置",
        '<div id="font-area"></div>' +
        '<div class="row"><button class="primary" data-action="upload-font">上传字体文件</button>' +
        '<button data-action="open-glyphs">AI 提取个人字迹</button>' +
        '<button data-action="tutorial-font">查看上传教程</button></div>' +
        '<div class="dropzone" id="font-drop">把 TTF / OTF / WOFF / WOFF2 字体拖到这里（可批量）</div>' +
        '<label>预览文字 <input type="text" id="font-preview-text" style="width:100%;margin-top:5px"></label>' +
        '<p class="hint">本站不内置任何手写字体。未上传字体时不会用系统字体冒充手写结果，预览只显示缺字占位框。</p>', true) +
      group("03", "paper", "图纸设置",
        '<div id="paper-area"></div>' +
        '<div class="row"><button class="primary" data-action="upload-paper">上传图纸</button>' +
        '<button data-action="tutorial-paper">查看上传教程</button></div>' +
        '<div class="dropzone" id="paper-drop">把 JPG / PNG / WEBP / PDF 图纸拖到这里</div>' +
        '<label>纸张尺寸 <select id="paper-size" style="width:100%;margin-top:5px">' +
        '<option value="A4">A4</option><option value="B5">B5</option><option value="A5">A5</option>' +
        '<option value="A3">A3</option><option value="custom">自定义</option><option value="original">原始图片比例</option></select></label>' +
        '<div class="row"><label style="flex:1">自定义宽 mm<input type="number" data-param-num="customW" style="width:100%"></label>' +
        '<label style="flex:1">自定义高 mm<input type="number" data-param-num="customH" style="width:100%"></label></div>' +
        '<div id="calib-area"></div>' +
        '<label class="check"><input type="checkbox" id="show-guides"> 显示校准辅助线（导出时自动隐藏，可直接拖动四角与边框）</label>' +
        '<p class="hint">本站不内置图纸。上传后可自动识别横线，并手动校准书写区域与首/末行基准线；校准结果随图纸保存。</p>', false) +
      group("04", "layout", "基础排版",
        paramRow("fontSize", "字体大小", 18, 110, 1, "px") +
        '<div><label>墨水颜色</label><div class="swatches" id="ink-swatches" style="margin-top:7px"></div></div>' +
        paramRow("letterSpacing", "字符间距", -8, 40, 0.5, "px") +
        paramRow("lineHeight", "行间距", 1.1, 3.2, 0.05, "倍") +
        paramRow("paraSpacing", "段落间距", 0, 2, 0.05, "行") +
        paramRow("marginLeft", "左边距", 0, 420, 2, "px") +
        paramRow("marginRight", "右边距", 0, 420, 2, "px") +
        paramRow("marginTop", "上边距", 0, 520, 2, "px") +
        paramRow("marginBottom", "下边距", 0, 520, 2, "px") +
        paramRow("linesPerPage", "每页行数", 0, 60, 1, "行", "0 = 按行距自动计算") +
        paramRow("baselineOffset", "基线偏移", -40, 40, 1, "px") +
        paramRow("titleSize", "标题字号", 24, 130, 1, "px") +
        '<label>对齐方式 <select id="align-select" style="width:100%;margin-top:5px">' +
        '<option value="left">左对齐</option><option value="center">居中</option>' +
        '<option value="right">右对齐</option><option value="justify">两端对齐</option></select></label>' +
        '<label class="check"><input type="checkbox" data-param-check="titleCenter"> 第一行作标题并居中</label>', false) +
      group("05", "wave", "书写自然度",
        '<div class="chaos-box"><div class="chaos-head"><b>书写混乱程度</b><span class="chaos-val" id="chaos-val">38</span></div>' +
        '<input type="range" id="chaos" min="0" max="100" step="1">' +
        '<div class="chaos-scale"><span>0 工整</span><span>20 规范</span><span>40 日常</span><span>60 随性</span><span>80 潦草</span><span>100 极度随性</span></div>' +
        '<p class="hint" id="chaos-desc" style="margin-top:6px"></p></div>' +
        '<div class="preset-grid">' + Object.keys(PRESETS).map(n =>
          '<button data-preset="' + n + '">' + n + '</button>').join("") + '</div>' +
        '<h4 style="margin:4px 0 0">高级自然度设置</h4>' +
        Object.keys(ADV_LABELS).map(advRow).join("") +
        '<label>随机种子 <input type="text" id="seed-input" style="width:100%;margin-top:5px"></label>' +
        '<div class="row"><button data-action="reroll-all">重新随机整篇</button>' +
        '<button data-action="reroll-page">重随机当前页</button>' +
        '<button data-action="toggle-lock">锁定/解锁</button></div>' +
        '<div class="row"><label style="flex:1">选中字符序号<input type="number" id="sel-index" min="0" style="width:100%"></label>' +
        '<button data-action="reroll-char">重随机该字</button>' +
        '<button data-action="reroll-para">重随机其段落</button></div>' +
        '<p class="hint">种子可复现：改颜色等无关参数不会让全文重新随机。相邻字符的变化带连续性，不会杂乱跳动；不同行行首自然错开，不会机械纵向对齐。</p>', true) +
      group("06", "detail", "书写细节", detailsHtml +
        '<p class="hint">默认关闭。划掉重写等效果保留最终原文，不丢失正文信息。</p>', false) +
      group("07", "page", "分页设置",
        '<div class="row"><button data-action="insert-break">插入分页符</button>' +
        '<button data-action="insert-blank">插入空白页</button></div>' +
        '<p class="hint">超出书写区域自动分页并继承图纸参数；修改前文后后续页面自动重排，不漏字、不重复。页码跳转与缩略图在右侧预览区。当前页可单独「重随机当前页」。</p>' +
        '<div id="page-info" class="hint"></div>', false) +
      group("08", "preset", "参数预设",
        '<div class="row"><input type="text" id="preset-name" placeholder="预设名称" style="flex:1">' +
        '<button data-action="save-preset">保存当前参数</button></div>' +
        '<div id="preset-list" class="res-list"></div>' +
        '<div class="row"><button data-action="backup">导出数据备份</button>' +
        '<button data-action="restore">恢复备份</button></div>' +
        '<p class="hint">备份包含项目、字体、图纸与字形库（JSON 文件），请妥善保管。</p>', false);
    bindPanel();
    syncPanel();
  }

  function chaosDesc(v) {
    if (v <= 5) return "工整书写：近乎打印般整齐，仅保留极轻微变化。";
    if (v <= 28) return "规范自然：像认真写的作业，整齐但不机械。";
    if (v <= 50) return "日常书写：自然的日常字迹，行首错落、墨色有浓淡。";
    if (v <= 70) return "随性书写：节奏松弛，倾斜与波动明显。";
    if (v <= 90) return "潦草书写：快速连写的感觉，仍保持可读。";
    return "极度随性：变化拉满，适合草稿与涂鸦感。";
  }
  function syncPanel() {
    const ta = $("#text-input"); if (ta && ta.value !== state.text) ta.value = state.text;
    $$("[data-param]").forEach(el => el.value = state.params[el.dataset.param]);
    $$("[data-param-num]").forEach(el => el.value = state.params[el.dataset.paramNum]);
    $$("[data-param-check]").forEach(el => el.checked = !!state.params[el.dataset.paramCheck]);
    $$("[data-adv]").forEach(el => el.value = state.advanced[el.dataset.adv]);
    $$("[data-adv-num]").forEach(el => el.value = state.advanced[el.dataset.advNum]);
    $$("[data-detail-on]").forEach(el => el.checked = state.details[el.dataset.detailOn].on);
    $$("[data-detail-prob]").forEach(el => el.value = state.details[el.dataset.detailProb].prob);
    $$("[data-detail-prob-num]").forEach(el => el.value = state.details[el.dataset.detailProbNum].prob);
    $$("[data-detail-int]").forEach(el => el.value = state.details[el.dataset.detailInt].intensity);
    $$("[data-detail-int-num]").forEach(el => el.value = state.details[el.dataset.detailIntNum].intensity);
    const chaos = $("#chaos"); if (chaos) { chaos.value = state.chaos; $("#chaos-val").textContent = state.chaos; $("#chaos-desc").textContent = chaosDesc(state.chaos); }
    const seed = $("#seed-input"); if (seed) seed.value = state.seed;
    const align = $("#align-select"); if (align) align.value = state.params.align;
    const ps = $("#paper-size"); if (ps) ps.value = state.params.paperSize;
    const guides = $("#show-guides"); if (guides) guides.checked = state.settings.showGuides;
    const fpt = $("#font-preview-text"); if (fpt) fpt.value = state.settings.previewText;
    $("#lock-btn").textContent = state.locked ? "已锁定随机" : "锁定随机";
    renderInkSwatches(); renderFontArea(); renderPaperArea(); renderPresetList();
  }
  function renderInkSwatches() {
    const box = $("#ink-swatches"); if (!box) return;
    box.innerHTML = INKS.map(([c, name]) =>
      '<button class="swatch' + (state.params.inkColor === c ? " active" : "") + '" data-ink="' + c +
      '" title="' + name + '" style="background:' + c + '"></button>').join("") +
      '<label class="row" style="gap:5px">自定义 <input type="color" id="ink-custom" value="' + state.params.inkColor + '"></label>';
    $$("[data-ink]", box).forEach(b => b.onclick = () => { state.params.inkColor = b.dataset.ink; changed(); renderInkSwatches(); });
    $("#ink-custom").oninput = e => { state.params.inkColor = e.target.value; changed(false); };
  }
  function changed(push = true) { scheduleRender(); saveSoon(); if (push) pushHistory(); }

  function bindPanel() {
    $$(".group-head").forEach(h => h.onclick = () => h.parentElement.classList.toggle("closed"));
    $$("[data-reset-group]").forEach(b => b.onclick = () => resetGroup(b.dataset.resetGroup));
    const ta = $("#text-input");
    ta.addEventListener("input", () => { state.text = ta.value; state.currentPage = 0; changed(); });
    const onParam = (key, val) => { state.params[key] = val; syncParamInputs(key); changed(); };
    $$("[data-param]").forEach(el => el.addEventListener("input", () => onParam(el.dataset.param, parseFloat(el.value))));
    $$("[data-param-num]").forEach(el => el.addEventListener("input", () => {
      const v = parseFloat(el.value); if (!isNaN(v)) onParam(el.dataset.paramNum, v);
    }));
    $$("[data-param-check]").forEach(el => el.addEventListener("change", () => onParam(el.dataset.paramCheck, el.checked)));
    $$("[data-adv]").forEach(el => el.addEventListener("input", () => {
      state.advanced[el.dataset.adv] = parseFloat(el.value);
      $$('[data-adv-num="' + el.dataset.adv + '"]').forEach(n => n.value = el.value); changed();
    }));
    $$("[data-adv-num]").forEach(el => el.addEventListener("input", () => {
      const v = parseFloat(el.value); if (isNaN(v)) return;
      state.advanced[el.dataset.advNum] = v;
      $$('[data-adv="' + el.dataset.advNum + '"]').forEach(n => n.value = v); changed();
    }));
    $$("[data-detail-on]").forEach(el => el.addEventListener("change", () => { state.details[el.dataset.detailOn].on = el.checked; changed(); }));
    $$("[data-detail-prob]").forEach(el => el.addEventListener("input", () => {
      state.details[el.dataset.detailProb].prob = parseFloat(el.value);
      $$('[data-detail-prob-num="' + el.dataset.detailProb + '"]').forEach(n => n.value = el.value); changed();
    }));
    $$("[data-detail-int]").forEach(el => el.addEventListener("input", () => {
      state.details[el.dataset.detailInt].intensity = parseFloat(el.value);
      $$('[data-detail-int-num="' + el.dataset.detailInt + '"]').forEach(n => n.value = el.value); changed();
    }));
    $("#chaos").addEventListener("input", e => {
      state.chaos = parseInt(e.target.value, 10);
      $("#chaos-val").textContent = state.chaos; $("#chaos-desc").textContent = chaosDesc(state.chaos);
      changed();
    });
    $$("[data-preset]").forEach(b => b.onclick = () => {
      state.chaos = PRESETS[b.dataset.preset].chaos;
      state.advanced = { ...DEFAULT_ADV };
      syncPanel(); changed(); XS.toast("已应用预设「" + b.dataset.preset + "」");
    });
    $("#seed-input").addEventListener("change", e => { state.seed = e.target.value || state.seed; changed(); });
    $("#align-select").addEventListener("change", e => onParam("align", e.target.value));
    $("#paper-size").addEventListener("change", e => onParam("paperSize", e.target.value));
    $("#show-guides").addEventListener("change", e => { state.settings.showGuides = e.target.checked; changed(false); });
    $("#font-preview-text").addEventListener("input", e => { state.settings.previewText = e.target.value; renderFontArea(); saveSoon(); });
    $("#sel-index").addEventListener("input", e => {
      state.selectedIndex = e.target.value === "" ? -1 : parseInt(e.target.value, 10);
      scheduleRender();
    });
    setupDropzone($("#font-drop"), files => addFontFiles(files));
    setupDropzone($("#paper-drop"), files => addPaperFiles(files));
  }
  function syncParamInputs(key) {
    $$('[data-param="' + key + '"]').forEach(el => el.value = state.params[key]);
    $$('[data-param-num="' + key + '"]').forEach(el => el.value = state.params[key]);
  }
  function resetGroup(num) {
    if (num === "04") Object.assign(state.params, { ...DEFAULT_PARAMS, inkColor: state.params.inkColor });
    else if (num === "05") { state.advanced = { ...DEFAULT_ADV }; state.chaos = 38; }
    else if (num === "06") Object.keys(state.details).forEach(k => state.details[k] = { on: false, prob: 4, intensity: 0.7 });
    else if (num === "01") { state.params.removeBlankLines = false; state.params.firstIndent = true; }
    else if (num === "03") { state.params.paperSize = "A4"; }
    syncPanel(); changed(); XS.toast("本组参数已恢复默认");
  }
  function setupDropzone(el, handler) {
    if (!el) return;
    ["dragenter", "dragover"].forEach(ev => el.addEventListener(ev, e => { e.preventDefault(); el.classList.add("over"); }));
    ["dragleave", "drop"].forEach(ev => el.addEventListener(ev, e => { e.preventDefault(); el.classList.remove("over"); }));
    el.addEventListener("drop", e => handler(Array.from(e.dataTransfer.files)));
    el.addEventListener("click", () => pickFiles(handler, true));
  }
  function pickFiles(handler, multiple, accept) {
    const input = $("#hidden-file");
    input.value = ""; input.multiple = !!multiple; input.accept = accept || "";
    input.onchange = () => handler(Array.from(input.files));
    input.click();
  }

  /* ---------- 字体 ---------- */
  async function ensureFontLoaded(font) {
    if (!font) { fontFamily = null; return; }
    if (fontFaceCache.has(font.id)) { fontFamily = fontFaceCache.get(font.id); return; }
    const family = "xieshou-font-" + font.id;
    try {
      const face = new FontFace(family, "url(" + font.dataURL + ")");
      await face.load();
      document.fonts.add(face);
      fontFaceCache.set(font.id, family);
      fontFamily = family;
    } catch (e) {
      fontFamily = null;
      XS.toast("字体「" + font.name + "」加载失败，文件可能已损坏", true);
    }
  }
  async function addFontFiles(files) {
    const ok = files.filter(f => /\.(ttf|otf|woff|woff2)$/i.test(f.name));
    if (!ok.length) return XS.toast("请选择 TTF / OTF / WOFF / WOFF2 字体文件", true);
    for (const file of ok) {
      try {
        const buf = await file.arrayBuffer();
        const cov = XS.parsers.parseFontCoverage(buf);
        const dataURL = await XS.readFileAsDataURL(file);
        const font = {
          id: XS.uid(), name: cov.family || file.name.replace(/\.[^.]+$/, ""),
          fileName: file.name, size: file.size, dataURL, favorite: false, isDefault: false,
          category: "我的字体库", lastUsed: Date.now(),
          coverageSupported: cov.supported, coverageNote: cov.reason || "",
          covered: cov.supported ? Array.from(cov.covered) : null
        };
        // 有效性检测：尝试用 FontFace 加载
        const testFace = new FontFace("xieshou-test-" + font.id, "url(" + dataURL + ")");
        await testFace.load();
        state.fonts.push(font);
        if (!state.currentFontId) state.currentFontId = font.id;
        XS.toast("字体「" + font.name + "」已添加" + (cov.supported ? "，覆盖 " + cov.covered.size + " 个字符" : "（" + cov.reason + "）"));
      } catch (e) {
        XS.toast("字体「" + file.name + "」无效或已损坏，已跳过", true);
      }
    }
    await ensureFontLoaded(currentFont());
    syncPanel(); changed(false);
  }
  function currentFont() { return state.fonts.find(f => f.id === state.currentFontId) || null; }
  function missingChars(font) {
    if (!font || !font.covered) return null;
    const set = new Set(font.covered);
    const missing = new Set();
    for (const ch of state.text) {
      if (ch.trim() && !set.has(ch.codePointAt(0)) && !(state.glyphs[ch] && state.glyphs[ch].length)) missing.add(ch);
    }
    return Array.from(missing);
  }
  function renderFontArea() {
    const box = $("#font-area"); if (!box) return;
    if (!state.fonts.length && !Object.keys(state.glyphs).length) {
      box.innerHTML = '<div class="empty-note"><b>还没有属于你的字迹</b><br>上传字体，开始你的第一次书写</div>';
      return;
    }
    const preview = XS.esc(state.settings.previewText || "携首");
    box.innerHTML = '<div class="res-list">' + state.fonts.map(f => {
      const missing = f.id === state.currentFontId ? missingChars(f) : null;
      return '<div class="res-item' + (f.id === state.currentFontId ? " active" : "") + '">' +
        '<div class="meta"><div class="name">' + XS.esc(f.name) +
        (f.favorite ? ' <span class="badge">收藏</span>' : "") +
        (f.isDefault ? ' <span class="badge ok">默认</span>' : "") + '</div>' +
        '<div class="font-preview" style="font-family:\'xieshou-font-' + f.id + '\'">' + preview + '</div>' +
        '<div class="sub">' + XS.esc(f.fileName) + " · " + XS.fmtBytes(f.size) + " · " + XS.esc(f.category) +
        (f.coverageSupported ? "" : " · " + XS.esc(f.coverageNote)) +
        (missing && missing.length ? ' · <span style="color:var(--danger)">缺字 ' + missing.length + " 个：" + XS.esc(missing.slice(0, 24).join("")) + (missing.length > 24 ? "…" : "") + "</span>" : "") +
        '</div></div><div class="ops">' +
        '<button data-font-use="' + f.id + '">应用</button>' +
        '<button data-font-fav="' + f.id + '">' + (f.favorite ? "取消收藏" : "收藏") + '</button>' +
        '<button data-font-default="' + f.id + '">设为默认</button>' +
        '<button data-font-rename="' + f.id + '">改名</button>' +
        '<button data-font-replace="' + f.id + '">替换</button>' +
        '<button data-font-del="' + f.id + '" class="danger">删除</button></div></div>';
    }).join("") + "</div>" +
      (Object.keys(state.glyphs).length
        ? '<p class="hint">个人字形库：' + Object.keys(state.glyphs).length + " 个不重复字符，" +
          Object.values(state.glyphs).reduce((s, a) => s + a.length, 0) + " 个字形样本（同字多样本随机调用）。" +
          '<button data-action="open-glyphs" style="margin-left:6px">管理字迹</button></p>' : "");
    $$("[data-font-use]", box).forEach(b => b.onclick = async () => {
      state.currentFontId = b.dataset.fontUse;
      const f = currentFont(); if (f) f.lastUsed = Date.now();
      await ensureFontLoaded(f); syncPanel(); changed(false);
    });
    $$("[data-font-fav]", box).forEach(b => b.onclick = () => {
      const f = state.fonts.find(x => x.id === b.dataset.fontFav); f.favorite = !f.favorite; syncPanel(); saveSoon();
    });
    $$("[data-font-default]", box).forEach(b => b.onclick = () => {
      state.fonts.forEach(x => x.isDefault = x.id === b.dataset.fontDefault); syncPanel(); saveSoon();
    });
    $$("[data-font-rename]", box).forEach(b => b.onclick = () => {
      const f = state.fonts.find(x => x.id === b.dataset.fontRename);
      const name = prompt("字体名称", f.name); if (name) { f.name = name; syncPanel(); saveSoon(); }
    });
    $$("[data-font-replace]", box).forEach(b => b.onclick = () => pickFiles(async files => {
      if (!files.length) return;
      const oldId = b.dataset.fontReplace;
      const before = state.fonts.length;
      await addFontFiles(files.slice(0, 1));
      if (state.fonts.length > before) {
        state.fonts = state.fonts.filter(x => x.id !== oldId);
        fontFaceCache.delete(oldId);
        syncPanel(); changed(false);
      }
    }, false, ".ttf,.otf,.woff,.woff2"));
    $$("[data-font-del]", box).forEach(b => b.onclick = () => {
      if (!confirm("删除这个字体？")) return;
      state.fonts = state.fonts.filter(x => x.id !== b.dataset.fontDel);
      if (state.currentFontId === b.dataset.fontDel) state.currentFontId = state.fonts[0] ? state.fonts[0].id : null;
      ensureFontLoaded(currentFont()).then(() => { syncPanel(); changed(false); });
    });
    // 预览需要字体已加载
    state.fonts.forEach(f => { if (!fontFaceCache.has(f.id)) ensureFontLoaded(f).then(() => { if (f.id === state.currentFontId) scheduleRender(); }); });
  }

  /* ---------- 图纸 ---------- */
  function currentPaper() { return state.papers.find(p => p.id === state.currentPaperId) || null; }
  async function addPaperFiles(files) {
    let added = 0;
    for (const file of files) {
      try {
        if (/\.pdf$/i.test(file.name)) {
          const buf = await file.arrayBuffer();
          const images = await XS.parsers.parsePdfImages(buf);
          if (!images.length) {
            XS.toast("PDF「" + file.name + "」未提取到内嵌图片页面（矢量/扫描混合 PDF 请先转成图片再上传）", true);
            continue;
          }
          for (let i = 0; i < images.length; i++) {
            await addPaperImage(images[i], file.name.replace(/\.pdf$/i, "") + " 第" + (i + 1) + "页", file.size);
            added++;
          }
        } else if (/^image\//.test(file.type) || /\.(jpe?g|png|webp)$/i.test(file.name)) {
          const dataURL = await XS.readFileAsDataURL(file);
          await addPaperImage(dataURL, file.name.replace(/\.[^.]+$/, ""), file.size);
          added++;
        } else XS.toast("不支持的图纸格式：" + file.name, true);
      } catch (e) { XS.toast("图纸「" + file.name + "」导入失败：" + e.message, true); }
    }
    if (added) { syncPanel(); changed(false); XS.toast("已添加 " + added + " 张图纸"); }
  }
  async function addPaperImage(dataURL, name, size) {
    const img = await XS.loadImage(dataURL);
    const paper = {
      id: XS.uid(), name, size: size || 0, dataURL, imgW: img.width, imgH: img.height,
      favorite: false, isDefault: false, category: "私人图纸库", sizeName: "A4",
      calib: { area: { x: 0.09, y: 0.07, w: 0.82, h: 0.86 }, firstBaseline: null, lastBaseline: null,
               lines: 0, rotation: 0, ruledLines: [] }
    };
    // 自动识别横线
    try {
      const lines = XS.glyphs.detectRuledLines(img);
      if (lines.length >= 3) {
        paper.calib.ruledLines = lines;
        paper.calib.firstBaseline = lines[0];
        paper.calib.lastBaseline = lines[lines.length - 1];
        paper.calib.lines = lines.length;
        paper.calib.area = { x: 0.09, y: Math.max(0.02, lines[0] - 0.045), w: 0.82,
          h: Math.min(0.96, lines[lines.length - 1] + 0.02) - Math.max(0.02, lines[0] - 0.045) };
      }
    } catch (e) { /* 识别失败保留手动校准 */ }
    state.papers.push(paper);
    if (!state.currentPaperId) state.currentPaperId = paper.id;
    paperImgCache.set(paper.id, img);
    return paper;
  }
  async function ensurePaperImg(paper) {
    if (!paper) return null;
    if (paperImgCache.has(paper.id)) return paperImgCache.get(paper.id);
    const img = await XS.loadImage(paper.dataURL);
    paperImgCache.set(paper.id, img);
    return img;
  }
  function renderPaperArea() {
    const box = $("#paper-area"); if (!box) return;
    if (!state.papers.length) {
      box.innerHTML = '<div class="empty-note"><b>还没有可用的纸张</b><br>上传一张纸，让文字落在你喜欢的位置</div>';
    } else {
      box.innerHTML = '<div class="res-list">' + state.papers.map(p =>
        '<div class="res-item' + (p.id === state.currentPaperId ? " active" : "") + '">' +
        '<img class="thumb-img" src="' + p.dataURL + '" alt="">' +
        '<div class="meta"><div class="name">' + XS.esc(p.name) +
        (p.favorite ? ' <span class="badge">收藏</span>' : "") +
        (p.isDefault ? ' <span class="badge ok">默认</span>' : "") + '</div>' +
        '<div class="sub">' + p.imgW + "×" + p.imgH + " · " + XS.esc(p.category) +
        (p.calib.ruledLines && p.calib.ruledLines.length ? " · 已识别 " + p.calib.ruledLines.length + " 条横线" : " · 未识别到横线") +
        '</div></div><div class="ops">' +
        '<button data-paper-use="' + p.id + '">应用</button>' +
        '<button data-paper-fav="' + p.id + '">' + (p.favorite ? "取消收藏" : "收藏") + '</button>' +
        '<button data-paper-default="' + p.id + '">设为默认</button>' +
        '<button data-paper-rename="' + p.id + '">改名</button>' +
        '<button data-paper-del="' + p.id + '" class="danger">删除</button></div></div>'
      ).join("") + "</div>";
      $$("[data-paper-use]", box).forEach(b => b.onclick = () => { state.currentPaperId = b.dataset.paperUse; syncPanel(); changed(false); });
      $$("[data-paper-fav]", box).forEach(b => b.onclick = () => {
        const p = state.papers.find(x => x.id === b.dataset.paperFav); p.favorite = !p.favorite; syncPanel(); saveSoon();
      });
      $$("[data-paper-default]", box).forEach(b => b.onclick = () => {
        state.papers.forEach(x => x.isDefault = x.id === b.dataset.paperDefault); syncPanel(); saveSoon();
      });
      $$("[data-paper-rename]", box).forEach(b => b.onclick = () => {
        const p = state.papers.find(x => x.id === b.dataset.paperRename);
        const name = prompt("图纸名称", p.name); if (name) { p.name = name; syncPanel(); saveSoon(); }
      });
      $$("[data-paper-del]", box).forEach(b => b.onclick = () => {
        if (!confirm("删除这张图纸？")) return;
        state.papers = state.papers.filter(x => x.id !== b.dataset.paperDel);
        if (state.currentPaperId === b.dataset.paperDel) state.currentPaperId = state.papers[0] ? state.papers[0].id : null;
        syncPanel(); changed(false);
      });
    }
    renderCalib();
  }
  function calibRow(label, key, min, max, step) {
    return '<div class="param"><label>' + label + '</label>' +
      '<input type="range" data-calib="' + key + '" min="' + min + '" max="' + max + '" step="' + step + '">' +
      '<span class="val"><input type="number" data-calib-num="' + key + '" min="' + min + '" max="' + max + '" step="' + step + '"></span></div>';
  }
  function renderCalib() {
    const box = $("#calib-area"); if (!box) return;
    const paper = currentPaper();
    if (!paper) { box.innerHTML = ""; return; }
    const c = paper.calib;
    box.innerHTML = "<h4 style='margin:2px 0'>图纸校准（当前图纸）</h4>" +
      calibRow("区域左", "area.x", 0, 0.6, 0.005) + calibRow("区域上", "area.y", 0, 0.6, 0.005) +
      calibRow("区域宽", "area.w", 0.2, 1, 0.005) + calibRow("区域高", "area.h", 0.2, 1, 0.005) +
      calibRow("首行基准", "firstBaseline", 0, 1, 0.002) + calibRow("末行基准", "lastBaseline", 0, 1, 0.002) +
      calibRow("每页行数", "lines", 0, 60, 1) + calibRow("旋转角度", "rotation", -10, 10, 0.1) +
      '<div class="row"><button data-action="redetect-lines">重新识别横线</button>' +
      '<button data-action="reset-calib">重置校准</button></div>' +
      '<p class="hint">也可在右侧预览直接拖动绿色四角/边框与基准线区域。行数 0 = 自动。校准随图纸保存，下次直接恢复。</p>';
    const get = key => key.startsWith("area.") ? c.area[key.slice(5)] : (c[key] == null ? 0 : c[key]);
    const set = (key, v) => {
      if (key.startsWith("area.")) c.area[key.slice(5)] = v;
      else c[key] = (key === "firstBaseline" || key === "lastBaseline") && v === 0 ? null : v;
    };
    $$("[data-calib]", box).forEach(el => {
      el.value = get(el.dataset.calib);
      el.addEventListener("input", () => { set(el.dataset.calib, parseFloat(el.value));
        $$('[data-calib-num="' + el.dataset.calib + '"]', box).forEach(n => n.value = el.value); changed(false); });
    });
    $$("[data-calib-num]", box).forEach(el => {
      el.value = get(el.dataset.calibNum);
      el.addEventListener("input", () => { const v = parseFloat(el.value); if (isNaN(v)) return;
        set(el.dataset.calibNum, v);
        $$('[data-calib="' + el.dataset.calibNum + '"]', box).forEach(n => n.value = v); changed(false); });
    });
    const rd = $('[data-action="redetect-lines"]', box);
    if (rd) rd.onclick = async () => {
      const img = await ensurePaperImg(paper);
      const lines = XS.glyphs.detectRuledLines(img);
      if (lines.length >= 3) {
        c.ruledLines = lines; c.firstBaseline = lines[0];
        c.lastBaseline = lines[lines.length - 1]; c.lines = lines.length;
        XS.toast("识别到 " + lines.length + " 条横线，已吸附基准线");
      } else XS.toast("未识别到足够横线，请手动校准", true);
      syncPanel(); changed(false);
    };
    const rc = $('[data-action="reset-calib"]', box);
    if (rc) rc.onclick = () => {
      paper.calib = { area: { x: 0.09, y: 0.07, w: 0.82, h: 0.86 }, firstBaseline: null,
        lastBaseline: null, lines: 0, rotation: 0, ruledLines: [] };
      syncPanel(); changed(false);
    };
  }
  function renderPresetList() {
    const box = $("#preset-list"); if (!box) return;
    box.innerHTML = state.customPresets.length ? state.customPresets.map((pr, i) =>
      '<div class="res-item"><div class="meta"><div class="name">' + XS.esc(pr.name) + '</div>' +
      '<div class="sub">混乱程度 ' + pr.chaos + '</div></div><div class="ops">' +
      '<button data-preset-apply="' + i + '">应用</button>' +
      '<button data-preset-del="' + i + '" class="danger">删除</button></div></div>').join("")
      : '<p class="hint">还没有自定义预设。</p>';
    $$("[data-preset-apply]", box).forEach(b => b.onclick = () => {
      const pr = state.customPresets[+b.dataset.presetApply];
      state.params = { ...DEFAULT_PARAMS, ...pr.params };
      state.advanced = { ...DEFAULT_ADV, ...pr.advanced };
      state.chaos = pr.chaos; state.details = JSON.parse(JSON.stringify(pr.details));
      syncPanel(); changed();
    });
    $$("[data-preset-del]", box).forEach(b => b.onclick = () => {
      state.customPresets.splice(+b.dataset.presetDel, 1); renderPresetList(); saveSoon();
    });
  }

  /* ---------- 预览渲染 ---------- */
  const scheduleRender = XS.debounce(render, 30);
  async function ensureGlyphImgs() {
    const jobs = [];
    for (const list of Object.values(state.glyphs)) for (const url of list) {
      if (!glyphImgCache[url]) jobs.push(XS.loadImage(url).then(img => glyphImgCache[url] = img).catch(() => {}));
    }
    if (jobs.length) await Promise.all(jobs);
  }
  async function render() {
    await ensureFontLoaded(currentFont());
    await ensureGlyphImgs();
    const paper = currentPaper();
    const paperImg = paper ? await ensurePaperImg(paper) : null;
    layout = XS.engine.layout(state, fontFamily);
    state.currentPage = XS.clamp(state.currentPage, 0, layout.pages.length - 1);
    const cv = $("#preview");
    cv.width = layout.pw; cv.height = layout.ph;
    const ctx = cv.getContext("2d");
    XS.engine.renderPage(ctx, state, layout, state.currentPage, {
      guides: state.settings.showGuides && !!paper, paperImg,
      glyphImgs: glyphImgCache, fontFamily, selectedIndex: state.selectedIndex
    });
    applyView();
    updateStats(); renderThumbs(paperImg); updateEmptyOverlay();
    $("#page-total").textContent = layout.pages.length;
    $("#page-input").value = state.currentPage + 1;
    const pi = $("#page-info");
    if (pi) pi.textContent = "共 " + layout.pages.length + " 页，每页约 " + layout.linesPerPage + " 行。";
    $("#status-text").textContent = state.locked ? "随机效果已锁定" :
      (fontFamily || Object.keys(state.glyphs).length ? "实时预览中" : "等待上传字体或字迹");
  }
  function updateStats() {
    const chars = state.text.replace(/\s/g, "").length;
    $("#stat-chars").textContent = chars;
    $("#stat-paras").textContent = state.text ? state.text.split("\n").filter(s => s.trim()).length : 0;
    $("#stat-pages").textContent = layout ? layout.pages.length : 1;
  }
  function updateEmptyOverlay() {
    const overlay = $("#empty-overlay");
    const hasFont = !!currentFont(), hasGlyph = Object.keys(state.glyphs).length > 0;
    if (hasFont || hasGlyph) { overlay.hidden = true; overlay.innerHTML = ""; return; }
    overlay.hidden = false;
    overlay.innerHTML = '<div class="card"><h2>还没有属于你的字迹</h2>' +
      '<p>上传字体，开始你的第一次书写。<br>本站不内置手写字体，也不会用系统字体冒充。</p>' +
      '<div class="row"><button class="primary" data-action="upload-font">上传字体文件</button>' +
      '<button data-action="open-glyphs">AI 提取个人字迹</button>' +
      '<button data-action="tutorial-font">查看上传教程</button></div></div>';
    bindActions(overlay);
  }
  function renderThumbs(paperImg) {
    const box = $("#thumbs");
    if (!layout || layout.pages.length <= 1) { box.innerHTML = ""; return; }
    box.innerHTML = "";
    layout.pages.forEach((_, i) => {
      const wrap = document.createElement("div");
      wrap.className = "thumb" + (i === state.currentPage ? " active" : "");
      const c = document.createElement("canvas");
      const s = 52 / layout.pw;
      c.width = 52; c.height = Math.round(layout.ph * s);
      XS.engine.renderPage(c.getContext("2d"), state, layout, i, {
        scale: s, paperImg, glyphImgs: glyphImgCache, fontFamily
      });
      wrap.appendChild(c);
      const label = document.createElement("div"); label.textContent = "第 " + (i + 1) + " 页";
      wrap.appendChild(label);
      wrap.onclick = () => { state.currentPage = i; render(); };
      box.appendChild(wrap);
    });
  }
  function applyView() {
    const wrap = $("#canvas-wrap"), cv = $("#preview");
    if (!layout) return;
    if (view.fit) {
      const s = Math.min((wrap.clientWidth - 48) / layout.pw, (wrap.clientHeight - 48) / layout.ph);
      view.zoom = Math.max(0.05, s);
      view.panX = (wrap.clientWidth - layout.pw * view.zoom) / 2;
      view.panY = Math.max(18, (wrap.clientHeight - layout.ph * view.zoom) / 2);
    }
    cv.style.transform = "translate(" + view.panX + "px," + view.panY + "px) scale(" + view.zoom + ")";
    $("#zoom-label").textContent = Math.round(view.zoom * 100) + "%";
  }

  /* ---------- 弹窗 ---------- */
  function openModal(title, bodyHtml, opts) {
    opts = opts || {};
    const root = $("#modal-root");
    root.innerHTML = '<div class="modal-back"><div class="modal' + (opts.wide ? " wide" : "") + '" role="dialog" aria-label="' + XS.esc(title) + '">' +
      '<div class="modal-head"><h2>' + XS.esc(title) + '</h2><button data-close>关闭 ✕</button></div>' +
      '<div class="modal-body">' + bodyHtml + '</div>' +
      (opts.foot ? '<div class="modal-foot">' + opts.foot + '</div>' : "") + '</div></div>';
    const back = root.firstElementChild;
    back.addEventListener("click", e => { if (e.target === back) closeModal(); });
    $$("[data-close]", root).forEach(b => b.onclick = closeModal);
    bindActions(root);
    return root;
  }
  function closeModal() { $("#modal-root").innerHTML = ""; }

  const TUTORIALS = {
    font: { title: "教程 · 字体文件上传", steps: [
      ["什么是字体文件", "字体文件决定每个汉字的字形。携首不内置手写字体，你上传的字体就是生成结果的笔迹来源。支持 TTF、OTF、WOFF、WOFF2。"],
      ["如何准备", "从你购买或合法获得的字体包中取出字体文件；个人手写字体可用造字工具制作。注意字体授权范围，商用前确认许可。"],
      ["如何上传", "点「上传字体文件」多选，或把文件拖到虚线框。上传后会自动检测文件有效性并解析字体名。"],
      ["检查缺字", "TTF/OTF 会解析 cmap 并在字体卡片上列出当前正文的缺字；WOFF2 因压缩格式无法在浏览器内检测，界面会明确标注。缺字可用个人字形库补齐。"],
      ["应用与管理", "点「应用」切换字体；可收藏、设为默认、改名、替换、删除。字体只保存在本机浏览器，不上传服务器。"],
      ["常见失败", "文件损坏、格式伪装（如把 .ttc 改名为 .ttf）、字体过大导致本地存储不足。换一个来源重新导出通常可解决。"]
    ]},
    glyph: { title: "教程 · AI 个人字迹提取", steps: [
      ["准备样本", "用平整的作业纸/练习纸，写常用字与你的正文用字。同一个字多写几次，生成时会随机调用不同写法，更自然。"],
      ["单张 B5 如何上传", "一张 B5 作业纸照片即可开始。样本有限时，未出现的汉字无法还原——这点界面会明确提示；继续补充样本可提高覆盖率。"],
      ["提高清晰度", "光线均匀、无阴影遮挡、镜头正对纸面、字迹与纸面对比明显。避免反光和手指入镜。"],
      ["裁剪与预处理", "系统自动二值化、去除横线/方格干扰与噪点，并按投影分割行与单字。分割不准时可删掉错误字形后重传更清晰的照片。"],
      ["校对识别结果", "把你写的那段原文按顺序粘贴进来一键对应，或逐个字形下方手动改字。校对后保存进个人字形库。"],
      ["补充与保存", "查看覆盖率与缺失字符，针对性补写缺字。AI 风格学习（生成未出现汉字）需配置外部模型服务，未配置时不会模拟生成。"]
    ]},
    paper: { title: "教程 · 图纸上传", steps: [
      ["准备空白图纸", "准备空白横线纸、方格纸或信纸。图纸决定背景与书写区域，本站不内置任何图纸。"],
      ["拍摄或扫描", "正对拍摄、四角完整、光线均匀。扫描件效果最佳。支持 JPG/PNG/WEBP；PDF 会提取内嵌图片页面，矢量 PDF 请先转图片。"],
      ["选择尺寸", "A4/B5/A5/A3、自定义毫米尺寸，或使用原始图片比例。"],
      ["上传图纸", "点「上传图纸」或拖拽到虚线框，可批量。上传后自动尝试识别横线。"],
      ["识别横线", "识别成功会显示横线条数并吸附首/末行基准线；不准时点「重新识别横线」或手动调整。"],
      ["校准书写区域", "拖动预览区绿色四角/边框，或用滑杆调整区域、首/末行基准线、每页行数与旋转。辅助线导出时自动隐藏。"],
      ["保存模板", "校准结果随图纸保存在本机，下次应用同一图纸直接恢复，无需重复校准。"]
    ]}
  };
  function openTutorial(key) {
    const tut = TUTORIALS[key];
    let idx = 0;
    const root = openModal(tut.title, '<div class="tut-steps"></div><div class="tut-figure"></div><h3 class="tut-h"></h3><p class="tut-p"></p>',
      { foot: '<span class="hint" style="align-self:center"></span><span class="spacer"></span>' +
        '<button data-tut="prev">上一步</button><button class="primary" data-tut="next">下一步</button>' });
    const draw = () => {
      $(".tut-steps", root).innerHTML = tut.steps.map((_, i) => '<i class="' + (i <= idx ? "on" : "") + '"></i>').join("");
      $(".tut-figure", root).innerHTML =
        '<svg width="120" height="72" viewBox="0 0 120 72"><rect x="14" y="6" width="92" height="60" rx="6" fill="#FFFDF8" stroke="#D8C3A5"/>' +
        [22, 36, 50].map(y => '<line x1="24" y1="' + y + '" x2="96" y2="' + y + '" stroke="#E7DED0"/>').join("") +
        '<path d="M30 ' + (20 + idx * 4) + ' q10 -8 20 0 t20 0 t20 0" fill="none" stroke="#493B32" stroke-width="2.4" stroke-linecap="round"/>' +
        '<circle cx="98" cy="14" r="9" fill="#83947E"/><text x="98" y="18" text-anchor="middle" font-size="11" fill="#fff">' + (idx + 1) + '</text></svg>';
      $(".tut-h", root).textContent = tut.steps[idx][0];
      $(".tut-p", root).textContent = tut.steps[idx][1];
      $(".modal-foot .hint", root).textContent = "第 " + (idx + 1) + " / " + tut.steps.length + " 步";
      $('[data-tut="prev"]', root).disabled = idx === 0;
      $('[data-tut="next"]', root).textContent = idx === tut.steps.length - 1 ? "完成" : "下一步";
    };
    $('[data-tut="prev"]', root).onclick = () => { idx = Math.max(0, idx - 1); draw(); };
    $('[data-tut="next"]', root).onclick = () => { if (idx >= tut.steps.length - 1) closeModal(); else { idx++; draw(); } };
    draw();
  }
  function openTutorialsHome() {
    openModal("使用教程",
      '<p>三套分步图文教程，随时可重新查看：</p>' +
      '<div class="row"><button data-action="tutorial-font">字体文件上传教程</button>' +
      '<button data-action="tutorial-glyph">AI 个人字迹提取教程</button>' +
      '<button data-action="tutorial-paper">图纸上传教程</button></div>');
  }

  /* ---------- 个人字迹提取 ---------- */
  let pendingGlyphs = []; // [{dataURL, ch}]
  function glyphStats() {
    const uniq = Object.keys(state.glyphs).length;
    const total = Object.values(state.glyphs).reduce((s, a) => s + a.length, 0);
    const textChars = Array.from(new Set(state.text.replace(/\s/g, "").split("")));
    const covered = textChars.filter(c => state.glyphs[c] && state.glyphs[c].length);
    const font = currentFont();
    const fontSet = font && font.covered ? new Set(font.covered) : null;
    const missing = textChars.filter(c => !(state.glyphs[c] && state.glyphs[c].length) &&
      !(fontSet && fontSet.has(c.codePointAt(0))));
    return { uniq, total, textUniq: textChars.length, covered: covered.length, missing };
  }
  function openGlyphModal() {
    const st = glyphStats();
    const aiConfigured = !!state.settings.aiEndpoint;
    const ocrConfigured = !!state.settings.ocrEndpoint;
    const root = openModal("AI 提取个人字迹",
      '<p>上传你写过的作业、笔记或手写信照片（JPG/PNG/WEBP，可多张，单张 B5 也可以）。系统在本机完成预处理、去横线、行/字分割；字符对应由你校对，不做虚假识别。</p>' +
      '<p class="hint">有限样本无法保证还原所有未出现的汉字。模式一「真实字形提取」只使用照片中真实出现的字；模式二「AI 字迹风格学习」需要外部中文手写生成模型服务。</p>' +
      '<dl class="kv"><dt>已提取字形</dt><dd>' + st.total + ' 个（不重复 ' + st.uniq + ' 字）</dd>' +
      '<dt>正文覆盖率</dt><dd>' + (st.textUniq ? Math.round(st.covered / st.textUniq * 100) + "%（" + st.covered + "/" + st.textUniq + "）" : "正文为空") + '</dd>' +
      '<dt>缺失字符</dt><dd>' + (st.missing.length ? XS.esc(st.missing.slice(0, 60).join(" ")) : "无") + '</dd>' +
      '<dt>OCR 服务</dt><dd>' + (ocrConfigured ? '<span class="badge ok">已配置</span> ' + XS.esc(state.settings.ocrEndpoint) : '<span class="badge warn">未配置</span> 扫描件自动识别不可用，可手动校对') + '</dd>' +
      '<dt>AI 风格学习</dt><dd>' + (aiConfigured ? '<span class="badge ok">已配置</span> ' + XS.esc(state.settings.aiEndpoint) : '<span class="badge warn">未配置</span> 无法补全未出现汉字，不会模拟生成') + '</dd></dl>' +
      '<div class="row"><button class="primary" id="glyph-upload">上传手写样本照片</button>' +
      '<button data-action="tutorial-glyph">查看教程</button>' +
      '<button id="glyph-export">导出字形图片包 ZIP</button>' +
      '<button id="glyph-clear" class="danger">清空字形库</button></div>' +
      '<div id="glyph-pending"></div>',
      { wide: true });
    $("#glyph-upload", root).onclick = () => pickFiles(async files => {
      pendingGlyphs = [];
      for (const file of files) {
        try {
          const url = await XS.readFileAsDataURL(file);
          const img = await XS.loadImage(url);
          const cells = await XS.glyphs.extractFromImage(img, {});
          cells.forEach(c => pendingGlyphs.push({ dataURL: c.dataURL, ch: "" }));
          XS.toast(file.name + "：分割出 " + cells.length + " 个字形，请校对");
        } catch (e) { XS.toast(file.name + " 处理失败：" + e.message, true); }
      }
      drawPendingGlyphs(root);
    }, true, "image/jpeg,image/png,image/webp");
    $("#glyph-export", root).onclick = async () => {
      const packed = [];
      for (const [ch, list] of Object.entries(state.glyphs)) {
        for (let i = 0; i < list.length; i++) {
          packed.push({ name: ch + "-" + (i + 1) + ".png",
            bytes: new Uint8Array(await XS.dataURLToBlob(list[i]).arrayBuffer()) });
        }
      }
      if (!packed.length) return XS.toast("字形库为空", true);
      XS.download(XS.exporters.makeZip(packed), (state.glyphName || "个人字形库") + ".zip");
      XS.toast("已导出字形图片包（位图字形无法直接生成字体文件，故以图片包交付）");
    };
    $("#glyph-clear", root).onclick = () => {
      if (!confirm("清空全部个人字形？")) return;
      state.glyphs = {}; syncPanel(); changed(false); openGlyphModal();
    };
    drawPendingGlyphs(root);
  }
  function drawPendingGlyphs(root) {
    const box = $("#glyph-pending", root); if (!box) return;
    if (!pendingGlyphs.length) { box.innerHTML = ""; return; }
    box.innerHTML = '<h3>待校对字形（' + pendingGlyphs.length + ' 个）</h3>' +
      '<div class="row"><input type="text" id="glyph-seq" placeholder="粘贴照片中按顺序写的原文，一键对应" style="flex:1">' +
      '<button id="glyph-apply-seq">一键对应</button></div>' +
      '<div class="glyph-grid">' + pendingGlyphs.map((g, i) =>
        '<div class="glyph-cell"><img src="' + g.dataURL + '" alt="字形' + (i + 1) + '">' +
        '<input type="text" maxlength="2" data-glyph-ch="' + i + '" value="' + XS.esc(g.ch) + '" placeholder="对应字">' +
        '<button data-glyph-del="' + i + '" class="danger" style="margin-top:5px;font-size:11.5px">删除</button></div>'
      ).join("") + '</div>' +
      '<div class="row"><label style="flex:1">个人字体命名<input type="text" id="glyph-name" value="' + XS.esc(state.glyphName) + '" placeholder="如：我的字迹" style="width:100%"></label>' +
      '<button class="primary" id="glyph-save">保存到字形库</button></div>';
    $$("[data-glyph-ch]", box).forEach(inp => inp.oninput = () => pendingGlyphs[+inp.dataset.glyphCh].ch = inp.value.trim());
    $$("[data-glyph-del]", box).forEach(b => b.onclick = () => { pendingGlyphs.splice(+b.dataset.glyphDel, 1); drawPendingGlyphs(root); });
    $("#glyph-apply-seq", box).onclick = () => {
      const seq = $("#glyph-seq", box).value.replace(/\s/g, "").split("");
      pendingGlyphs.forEach((g, i) => g.ch = seq[i] || "");
      drawPendingGlyphs(root);
      if (seq.length !== pendingGlyphs.length)
        XS.toast("原文 " + seq.length + " 字，分割 " + pendingGlyphs.length + " 个字形，数量不一致请逐个校对", true);
    };
    $("#glyph-save", box).onclick = () => {
      let saved = 0;
      for (const g of pendingGlyphs) {
        if (!g.ch) continue;
        (state.glyphs[g.ch] = state.glyphs[g.ch] || []).push(g.dataURL);
        saved++;
      }
      state.glyphName = $("#glyph-name", box).value.trim();
      pendingGlyphs = [];
      syncPanel(); changed(false);
      XS.toast("已保存 " + saved + " 个字形到个人字形库");
      openGlyphModal();
    };
  }

  /* ---------- 项目 ---------- */
  function projectSnapshot() {
    return {
      id: state.projectId, name: state.projectName, text: state.text,
      params: state.params, advanced: state.advanced, chaos: state.chaos, seed: state.seed,
      details: state.details, currentFontId: state.currentFontId, currentPaperId: state.currentPaperId,
      pageSalt: state.pageSalt, paraSalt: state.paraSalt, charSalt: state.charSalt,
      updatedAt: Date.now()
    };
  }
  function saveProjectToList() {
    const snap = projectSnapshot();
    const i = state.projects.findIndex(p => p.id === snap.id);
    if (i >= 0) state.projects[i] = snap; else state.projects.unshift(snap);
  }
  function openProjects() {
    saveProjectToList(); saveSoon();
    const root = openModal("我的作品",
      '<div class="row"><label style="flex:1">当前项目名称<input type="text" id="proj-name" value="' + XS.esc(state.projectName) + '" style="width:100%"></label>' +
      '<button class="primary" id="proj-save">保存</button></div>' +
      '<div class="res-list">' + (state.projects.length ? state.projects.map(p =>
        '<div class="res-item' + (p.id === state.projectId ? " active" : "") + '">' +
        '<div class="meta"><div class="name">' + XS.esc(p.name) + '</div>' +
        '<div class="sub">' + new Date(p.updatedAt).toLocaleString("zh-CN", { hour12: false }) + " · " +
        p.text.replace(/\s/g, "").length + ' 字</div></div><div class="ops">' +
        '<button data-proj-open="' + p.id + '">继续编辑</button>' +
        '<button data-proj-copy="' + p.id + '">复制</button>' +
        '<button data-proj-export="' + p.id + '">导出</button>' +
        '<button data-proj-del="' + p.id + '" class="danger">删除</button></div></div>').join("")
        : '<p class="hint">还没有保存的作品。</p>') + '</div>' +
      '<div class="row"><button id="proj-import">导入项目文件</button></div>' +
      '<p class="hint">项目、字体、图纸与字形都保存在本机浏览器（IndexedDB），刷新不丢失。换设备请用「参数预设」里的备份导出/恢复。</p>',
      { wide: true });
    $("#proj-save", root).onclick = () => {
      state.projectName = $("#proj-name", root).value.trim() || state.projectName;
      saveProjectToList(); saveSoon(); XS.toast("项目已保存"); openProjects();
    };
    $$("[data-proj-open]", root).forEach(b => b.onclick = () => {
      const p = state.projects.find(x => x.id === b.dataset.projOpen);
      if (!p) return;
      saveProjectToList();
      Object.assign(state, JSON.parse(JSON.stringify(p)));
      state.projectId = p.id; state.projectName = p.name; state.currentPage = 0;
      closeModal(); syncPanel(); changed(false); XS.toast("已打开「" + p.name + "」");
    });
    $$("[data-proj-copy]", root).forEach(b => b.onclick = () => {
      const p = state.projects.find(x => x.id === b.dataset.projCopy);
      const copy = JSON.parse(JSON.stringify(p));
      copy.id = XS.uid(); copy.name = p.name + " 副本"; copy.updatedAt = Date.now();
      state.projects.unshift(copy); saveSoon(); openProjects();
    });
    $$("[data-proj-export]", root).forEach(b => b.onclick = () => {
      const p = state.projects.find(x => x.id === b.dataset.projExport);
      XS.download(new Blob([JSON.stringify(p, null, 2)], { type: "application/json" }), p.name + ".xieshou.json");
    });
    $$("[data-proj-del]", root).forEach(b => b.onclick = () => {
      if (!confirm("删除这个项目？")) return;
      state.projects = state.projects.filter(x => x.id !== b.dataset.projDel);
      saveSoon(); openProjects();
    });
    $("#proj-import", root).onclick = () => pickFiles(async files => {
      if (!files.length) return;
      try {
        const p = JSON.parse(await files[0].text());
        if (!p || typeof p.text !== "string") throw new Error("不是有效的项目文件");
        p.id = XS.uid(); state.projects.unshift(p); saveSoon(); openProjects();
        XS.toast("项目已导入");
      } catch (e) { XS.toast("导入失败：" + e.message, true); }
    }, false, ".json");
  }
  function openSettings() {
    const root = openModal("设置",
      '<h3>外部服务（可选）</h3>' +
      '<p class="hint">核心编辑、排版与导出全部在本机运行。OCR 与 AI 字迹风格学习需要你自己的模型服务；未配置时相关入口会如实显示不可用，绝不模拟结果。密钥请勿写进前端——请通过你自己的后端代理转发。</p>' +
      '<label>OCR 服务地址<input type="url" id="set-ocr" placeholder="https://your-server.example/ocr" value="' + XS.esc(state.settings.ocrEndpoint) + '" style="width:100%;margin-top:5px"></label>' +
      '<label>AI 字迹风格学习服务地址<input type="url" id="set-ai" placeholder="https://your-server.example/handwriting" value="' + XS.esc(state.settings.aiEndpoint) + '" style="width:100%;margin-top:5px"></label>' +
      '<div class="row"><button id="set-test">检测服务连通性</button><span class="hint" id="set-test-result"></span></div>' +
      '<h3>数据</h3><div class="row"><button data-action="backup">导出全部数据备份</button>' +
      '<button data-action="restore">恢复备份</button></div>' +
      '<p class="hint">登录、云同步与广告模块为后续阶段预留，当前个人使用版默认关闭，不占页面空间。</p>',
      { foot: '<button class="primary" id="set-save">保存设置</button>' });
    $("#set-save", root).onclick = () => {
      state.settings.ocrEndpoint = $("#set-ocr", root).value.trim();
      state.settings.aiEndpoint = $("#set-ai", root).value.trim();
      saveSoon(); closeModal(); XS.toast("设置已保存");
    };
    $("#set-test", root).onclick = async () => {
      const urls = [["OCR", $("#set-ocr", root).value.trim()], ["AI", $("#set-ai", root).value.trim()]].filter(x => x[1]);
      const out = $("#set-test-result", root);
      if (!urls.length) { out.textContent = "尚未填写任何服务地址。"; return; }
      out.textContent = "检测中…";
      const results = [];
      for (const [name, url] of urls) {
        try {
          const r = await fetch(url, { method: "GET" });
          results.push(name + "：HTTP " + r.status);
        } catch (e) { results.push(name + "：无法连接（" + e.message + "）"); }
      }
      out.textContent = results.join("；");
    };
  }

  /* ---------- 导出 ---------- */
  function openExport() {
    if (!currentFont() && !Object.keys(state.glyphs).length) {
      XS.toast("还没有字体或字形，先上传字体再导出", true);
    }
    const total = layout ? layout.pages.length : 1;
    const root = openModal("导出图片",
      '<div class="row"><label style="flex:1">格式<select id="exp-format" style="width:100%">' +
      '<option value="png">PNG</option><option value="jpg">JPG</option>' +
      '<option value="pdf">PDF（多页合并）</option><option value="zip">ZIP 批量打包</option></select></label>' +
      '<label style="flex:1">范围<select id="exp-range" style="width:100%">' +
      '<option value="current">当前页</option><option value="all">全部页面</option>' +
      '<option value="custom">指定页码范围</option></select></label></div>' +
      '<div class="row"><label style="flex:1">起始页<input type="number" id="exp-from" min="1" max="' + total + '" value="1" style="width:100%"></label>' +
      '<label style="flex:1">结束页<input type="number" id="exp-to" min="1" max="' + total + '" value="' + total + '" style="width:100%"></label></div>' +
      '<div class="row"><label style="flex:1">分辨率<select id="exp-dpi" style="width:100%">' +
      '<option value="150">150 DPI</option><option value="300" selected>300 DPI</option>' +
      '<option value="600">600 DPI</option><option value="original">原始图纸分辨率</option></select></label>' +
      '<label style="flex:1">图片质量（JPG）<input type="number" id="exp-quality" min="0.5" max="1" step="0.05" value="0.92" style="width:100%"></label></div>' +
      '<label class="check"><input type="checkbox" id="exp-transparent"> 透明背景（仅 PNG/ZIP）</label>' +
      '<label class="check"><input type="checkbox" id="exp-textonly"> 仅导出手写文字图层（不含图纸）</label>' +
      '<label>文件名称<input type="text" id="exp-name" value="' + XS.esc(state.projectName) + '" style="width:100%;margin-top:5px"></label>' +
      '<div class="progress" hidden id="exp-progress-wrap"><i id="exp-progress"></i></div>' +
      '<p class="hint" id="exp-status">高清导出使用独立高分辨率渲染，与预览位置、随机效果、分页完全一致。默认无水印。</p>',
      { foot: '<button id="exp-cancel" hidden>取消导出</button><button class="primary" id="exp-go">开始导出</button>' });
    $("#exp-go", root).onclick = () => runExport(root);
    $("#exp-cancel", root).onclick = () => { exportCancel = true; };
  }
  async function runExport(root) {
    const format = $("#exp-format", root).value;
    const range = $("#exp-range", root).value;
    const dpiSel = $("#exp-dpi", root).value;
    const quality = XS.clamp(parseFloat($("#exp-quality", root).value) || 0.92, 0.5, 1);
    const transparent = $("#exp-transparent", root).checked && format !== "jpg" && format !== "pdf";
    const textOnly = $("#exp-textonly", root).checked;
    const baseName = ($("#exp-name", root).value.trim() || "携首").replace(/[\\/:*?"<>|]/g, "_");
    await render();
    const total = layout.pages.length;
    let from = 0, to = total - 1;
    if (range === "current") { from = to = state.currentPage; }
    if (range === "custom") {
      from = XS.clamp(parseInt($("#exp-from", root).value, 10) - 1 || 0, 0, total - 1);
      to = XS.clamp(parseInt($("#exp-to", root).value, 10) - 1 || 0, from, total - 1);
    }
    const paper = currentPaper();
    let targetW;
    if (dpiSel === "original" && paper) targetW = paper.imgW;
    else targetW = Math.round(210 / 25.4 * (parseInt(dpiSel, 10) || 300));
    const scale = targetW / layout.pw;
    if (layout.pw * scale > 12000 || layout.ph * scale > 16000) {
      XS.toast("输出尺寸过大，请降低 DPI", true); return;
    }
    const paperImg = paper ? await ensurePaperImg(paper) : null;
    await ensureGlyphImgs();
    exportCancel = false;
    $("#exp-cancel", root).hidden = false;
    $("#exp-progress-wrap", root).hidden = false;
    const status = $("#exp-status", root), bar = $("#exp-progress", root);
    const rendered = [];
    try {
      for (let i = from; i <= to; i++) {
        if (exportCancel) { status.textContent = "导出已取消。"; return; }
        status.textContent = "正在渲染第 " + (i + 1) + " / " + total + " 页…";
        bar.style.width = Math.round((i - from) / (to - from + 1) * 100) + "%";
        await new Promise(r => setTimeout(r, 10));
        const cv = document.createElement("canvas");
        cv.width = Math.round(layout.pw * scale); cv.height = Math.round(layout.ph * scale);
        XS.engine.renderPage(cv.getContext("2d"), state, layout, i, {
          scale, transparent, textOnly, paperImg, glyphImgs: glyphImgCache, fontFamily
        });
        rendered.push({ page: i, canvas: cv });
      }
      bar.style.width = "100%";
      if (format === "png" || format === "jpg") {
        const mime = format === "png" ? "image/png" : "image/jpeg";
        for (const r of rendered) {
          const bytes = await XS.exporters.canvasToBytes(r.canvas, mime, quality);
          XS.download(new Blob([bytes], { type: mime }),
            baseName + (rendered.length > 1 ? "-第" + (r.page + 1) + "页" : "") + "." + format);
        }
      } else if (format === "zip") {
        const files = [];
        for (const r of rendered) {
          files.push({ name: baseName + "-第" + (r.page + 1) + "页.png",
            bytes: await XS.exporters.canvasToBytes(r.canvas, "image/png") });
        }
        XS.download(XS.exporters.makeZip(files), baseName + ".zip");
      } else if (format === "pdf") {
        const pages = [];
        for (const r of rendered) {
          pages.push({
            jpeg: await XS.exporters.canvasToBytes(r.canvas, "image/jpeg", quality),
            w: r.canvas.width, h: r.canvas.height,
            pageWpt: 595.28, pageHpt: 595.28 * layout.ph / layout.pw
          });
        }
        XS.download(XS.exporters.makePdf(pages), baseName + ".pdf");
      }
      status.textContent = "导出完成。";
      XS.toast("导出完成");
    } catch (e) {
      status.textContent = "导出失败：" + e.message;
      XS.toast("导出失败：" + e.message, true);
    } finally {
      $("#exp-cancel", root).hidden = true;
    }
  }

  /* ---------- 文档导入 ---------- */
  async function importDocFiles(files) {
    if (!files.length) return;
    const file = files[0];
    try {
      let text = "", warnings = [];
      if (/\.docx$/i.test(file.name)) {
        const r = await XS.parsers.parseDocx(await file.arrayBuffer());
        text = r.text; warnings = r.warnings;
      } else if (/\.pdf$/i.test(file.name)) {
        text = await XS.parsers.parsePdfText(await file.arrayBuffer());
        if (!text.trim()) {
          XS.toast("该 PDF 未提取到可选文本，可能是扫描版。OCR 服务" +
            (state.settings.ocrEndpoint ? "已配置，请在设置中确认接口格式" : "未配置（设置中可填写），请先手动粘贴文字"), true);
          return;
        }
        warnings.push("PDF 文本为尽力提取，公式/表格/图片未保留，请校对顺序与换行。");
      } else if (/\.txt$/i.test(file.name) || file.type.startsWith("text/")) {
        text = await file.text();
      } else if (/\.doc$/i.test(file.name)) {
        XS.toast("旧版 .doc 不支持，请另存为 .docx 后再上传", true); return;
      } else { XS.toast("请选择 DOCX / PDF / TXT 文档", true); return; }
      state.text = text; state.currentPage = 0;
      syncPanel(); changed();
      XS.toast("已导入《" + file.name + "》，共 " + text.replace(/\s/g, "").length + " 字，可在生成前修改");
      warnings.forEach(w => setTimeout(() => XS.toast(w, true), 400));
    } catch (e) { XS.toast("文档解析失败：" + e.message, true); }
  }

  /* ---------- 全局动作 ---------- */
  function rerollGuard() {
    if (state.locked) { XS.toast("随机效果已锁定，先解锁再重新随机", true); return false; }
    return true;
  }
  const ACTIONS = {
    "new-project": () => {
      if (state.text && !confirm("新建项目？当前内容会先保存到「我的作品」。")) return;
      saveProjectToList();
      const keep = { fonts: state.fonts, papers: state.papers, glyphs: state.glyphs,
        projects: state.projects, customPresets: state.customPresets, settings: state.settings,
        currentFontId: state.currentFontId, currentPaperId: state.currentPaperId, glyphName: state.glyphName };
      state = Object.assign(freshState(), keep);
      history = []; historyIdx = -1;
      syncPanel(); changed(false); XS.toast("已新建项目");
    },
    "open-projects": openProjects,
    "open-fonts": () => { document.querySelector('[data-group="02"]').scrollIntoView({ behavior: "smooth" }); },
    "open-papers": () => { document.querySelector('[data-group="03"]').scrollIntoView({ behavior: "smooth" }); },
    "open-tutorials": openTutorialsHome,
    "open-settings": openSettings,
    "open-export": openExport,
    "open-glyphs": openGlyphModal,
    "tutorial-font": () => openTutorial("font"),
    "tutorial-glyph": () => openTutorial("glyph"),
    "tutorial-paper": () => openTutorial("paper"),
    "upload-font": () => pickFiles(addFontFiles, true, ".ttf,.otf,.woff,.woff2"),
    "upload-paper": () => pickFiles(addPaperFiles, true, "image/jpeg,image/png,image/webp,.pdf"),
    "import-doc": () => pickFiles(importDocFiles, false, ".docx,.pdf,.txt"),
    "clear-text": () => { if (confirm("清空全部文字？")) { state.text = ""; syncPanel(); changed(); } },
    "replace-text": () => {
      const from = $("#replace-from").value, to = $("#replace-to").value;
      if (!from) return XS.toast("请填写要查找的文字", true);
      const n = state.text.split(from).length - 1;
      state.text = state.text.split(from).join(to);
      syncPanel(); changed(); XS.toast("已替换 " + n + " 处");
    },
    "fullscreen-text": () => {
      const div = document.createElement("div");
      div.id = "fs-editor";
      div.innerHTML = '<div class="row" style="margin-bottom:12px"><b style="flex:1">全屏文本编辑</b>' +
        '<button class="primary">完成</button></div><textarea></textarea>';
      document.body.appendChild(div);
      const ta = div.querySelector("textarea");
      ta.value = state.text; ta.focus();
      div.querySelector("button").onclick = () => {
        state.text = ta.value; div.remove(); syncPanel(); changed();
      };
    },
    "zoom-in": () => { view.fit = false; view.zoom = XS.clamp(view.zoom * 1.2, 0.05, 4); applyView(); },
    "zoom-out": () => { view.fit = false; view.zoom = XS.clamp(view.zoom / 1.2, 0.05, 4); applyView(); },
    "zoom-fit": () => { view.fit = true; applyView(); },
    "zoom-100": () => { view.fit = false; view.zoom = 1; applyView(); },
    "fullscreen": () => {
      const el = $("#stage");
      if (document.fullscreenElement) document.exitFullscreen();
      else if (el.requestFullscreen) el.requestFullscreen();
    },
    "page-prev": () => { state.currentPage = Math.max(0, state.currentPage - 1); render(); },
    "page-next": () => { state.currentPage = Math.min((layout ? layout.pages.length : 1) - 1, state.currentPage + 1); render(); },
    "undo": () => { if (historyIdx > 0) applySnapshot(history[--historyIdx]); },
    "redo": () => { if (historyIdx < history.length - 1) applySnapshot(history[++historyIdx]); },
    "toggle-lock": () => { state.locked = !state.locked; syncPanel(); scheduleRender(); saveSoon();
      XS.toast(state.locked ? "已锁定当前随机效果" : "已解锁随机效果"); },
    "reroll-all": () => { if (!rerollGuard()) return;
      state.seed = "xieshou-" + Math.random().toString(36).slice(2, 10);
      state.pageSalt = {}; state.paraSalt = {}; state.charSalt = {};
      syncPanel(); changed(); },
    "reroll-page": () => { if (!rerollGuard()) return;
      state.pageSalt[state.currentPage] = (state.pageSalt[state.currentPage] || 0) + 1; changed(); },
    "reroll-char": () => { if (!rerollGuard()) return;
      if (state.selectedIndex < 0) return XS.toast("先填写选中字符序号", true);
      state.charSalt[state.selectedIndex] = (state.charSalt[state.selectedIndex] || 0) + 1; changed(); },
    "reroll-para": () => { if (!rerollGuard()) return;
      if (state.selectedIndex < 0) return XS.toast("先填写该段落中任意字符的序号", true);
      let idx = 0, para = 0;
      outer: for (const page of layout.pages) for (const line of page) {
        if (!line.chars) continue;
        for (const c of line.chars) if (c.index === state.selectedIndex) { para = c.para; break outer; }
      }
      state.paraSalt[para] = (state.paraSalt[para] || 0) + 1; changed(); },
    "insert-break": () => { state.text += "\n\f\n"; syncPanel(); changed(); XS.toast("已插入分页符"); },
    "insert-blank": () => { state.text += "\n\f\n\f\n"; syncPanel(); changed(); XS.toast("已插入空白页"); },
    "save-preset": () => {
      const name = $("#preset-name").value.trim() || ("预设 " + (state.customPresets.length + 1));
      state.customPresets.push({ name, params: { ...state.params }, advanced: { ...state.advanced },
        chaos: state.chaos, details: JSON.parse(JSON.stringify(state.details)) });
      renderPresetList(); saveSoon(); XS.toast("预设「" + name + "」已保存");
    },
    "backup": () => {
      saveProjectToList();
      XS.download(new Blob([JSON.stringify(state, null, 2)], { type: "application/json" }),
        "携首备份-" + new Date().toISOString().slice(0, 10) + ".json");
    },
    "restore": () => pickFiles(async files => {
      if (!files.length) return;
      try {
        const data = JSON.parse(await files[0].text());
        if (!data || data.version !== 1) throw new Error("不是有效的携首备份");
        state = Object.assign(freshState(), data);
        fontFaceCache.clear(); paperImgCache.clear();
        closeModal(); syncPanel(); changed(false);
        XS.toast("备份已恢复");
      } catch (e) { XS.toast("恢复失败：" + e.message, true); }
    }, false, ".json")
  };
  function bindActions(root) {
    $$("[data-action]", root || document).forEach(el => {
      if (el.dataset.bound) return;
      el.dataset.bound = "1";
      el.addEventListener("click", () => { const fn = ACTIONS[el.dataset.action]; if (fn) fn(); });
    });
  }

  /* ---------- 画布交互：拖动 / 缩放 / 校准拖拽 ---------- */
  function setupCanvas() {
    const wrap = $("#canvas-wrap");
    const pointers = new Map();
    let drag = null, pinchDist = 0;
    const toPage = e => {
      const rect = wrap.getBoundingClientRect();
      return { x: (e.clientX - rect.left - view.panX) / view.zoom,
               y: (e.clientY - rect.top - view.panY) / view.zoom };
    };
    wrap.addEventListener("pointerdown", e => {
      wrap.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const [a, b] = Array.from(pointers.values());
        pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
        drag = null; return;
      }
      const paper = currentPaper();
      if (paper && state.settings.showGuides && layout) {
        const pt = toPage(e);
        const a = paper.calib.area;
        const corners = [
          ["nw", a.x * layout.pw, a.y * layout.ph], ["ne", (a.x + a.w) * layout.pw, a.y * layout.ph],
          ["sw", a.x * layout.pw, (a.y + a.h) * layout.ph], ["se", (a.x + a.w) * layout.pw, (a.y + a.h) * layout.ph]
        ];
        const hit = corners.find(([, cx, cy]) => Math.hypot(pt.x - cx, pt.y - cy) < 26 / view.zoom + 14);
        if (hit) { drag = { type: "corner", corner: hit[0] }; return; }
        if (pt.x > a.x * layout.pw && pt.x < (a.x + a.w) * layout.pw &&
            pt.y > a.y * layout.ph && pt.y < (a.y + a.h) * layout.ph && e.altKey) {
          drag = { type: "area", start: pt, orig: { ...a } }; return;
        }
      }
      drag = { type: "pan", startX: e.clientX, startY: e.clientY, panX: view.panX, panY: view.panY };
      wrap.classList.add("dragging");
    });
    wrap.addEventListener("pointermove", e => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const [a, b] = Array.from(pointers.values());
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinchDist > 0) {
          view.fit = false;
          view.zoom = XS.clamp(view.zoom * d / pinchDist, 0.05, 4);
          applyView();
        }
        pinchDist = d; return;
      }
      if (!drag) return;
      const paper = currentPaper();
      if (drag.type === "pan") {
        view.fit = false;
        view.panX = drag.panX + e.clientX - drag.startX;
        view.panY = drag.panY + e.clientY - drag.startY;
        applyView();
      } else if (paper && layout) {
        const pt = toPage(e);
        const a = paper.calib.area;
        const rx = XS.clamp(pt.x / layout.pw, 0, 1), ry = XS.clamp(pt.y / layout.ph, 0, 1);
        if (drag.type === "corner") {
          if (drag.corner.includes("w")) { a.w += a.x - rx; a.x = rx; }
          if (drag.corner.includes("e")) a.w = rx - a.x;
          if (drag.corner.includes("n")) { a.h += a.y - ry; a.y = ry; }
          if (drag.corner.includes("s")) a.h = ry - a.y;
          a.w = XS.clamp(a.w, 0.15, 1); a.h = XS.clamp(a.h, 0.15, 1);
        } else if (drag.type === "area") {
          a.x = XS.clamp(drag.orig.x + (pt.x - drag.start.x) / layout.pw, 0, 0.9);
          a.y = XS.clamp(drag.orig.y + (pt.y - drag.start.y) / layout.ph, 0, 0.9);
        }
        scheduleRender();
      }
    });
    const endPointer = e => {
      pointers.delete(e.pointerId);
      if (drag && drag.type !== "pan") { renderCalib(); saveSoon(); }
      drag = null; wrap.classList.remove("dragging");
    };
    wrap.addEventListener("pointerup", endPointer);
    wrap.addEventListener("pointercancel", endPointer);
    wrap.addEventListener("wheel", e => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      view.fit = false;
      view.zoom = XS.clamp(view.zoom * (e.deltaY < 0 ? 1.1 : 0.9), 0.05, 4);
      applyView();
    }, { passive: false });
    $("#page-input").addEventListener("change", e => {
      const n = parseInt(e.target.value, 10);
      if (!isNaN(n) && layout) { state.currentPage = XS.clamp(n - 1, 0, layout.pages.length - 1); render(); }
    });
    // 面板宽度拖动
    const resizer = $("#panel-resizer");
    resizer.addEventListener("pointerdown", e => {
      e.preventDefault();
      const move = ev => {
        const w = XS.clamp(ev.clientX, 280, Math.min(640, innerWidth * 0.55));
        document.documentElement.style.setProperty("--panel-w", w + "px");
        view.fit = true; applyView();
      };
      const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); };
      addEventListener("pointermove", move); addEventListener("pointerup", up);
    });
    addEventListener("resize", XS.debounce(() => { if (view.fit) applyView(); }, 120));
    document.addEventListener("keydown", e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        if (e.target.tagName === "TEXTAREA" || e.target.tagName === "INPUT") return;
        e.preventDefault();
        ACTIONS[e.shiftKey ? "redo" : "undo"]();
      }
    });
  }

  /* ---------- 初始化 ---------- */
  async function init() {
    buildPanel();
    bindActions(document);
    setupCanvas();
    try {
      const saved = await XS.store.load();
      if (saved && saved.version === 1) {
        state = Object.assign(freshState(), saved);
        state.params = { ...DEFAULT_PARAMS, ...saved.params };
        state.advanced = { ...DEFAULT_ADV, ...saved.advanced };
        state.settings = { ...freshState().settings, ...saved.settings };
      }
    } catch (e) { /* 首次使用 */ }
    if (!state.currentFontId) {
      const def = state.fonts.find(f => f.isDefault) || state.fonts[0];
      if (def) state.currentFontId = def.id;
    }
    if (!state.currentPaperId) {
      const def = state.papers.find(p => p.isDefault) || state.papers[0];
      if (def) state.currentPaperId = def.id;
    }
    syncPanel();
    history = [snapshot()]; historyIdx = 0;
    await render();
    setInterval(() => { saveProjectToList(); saveSoon(); }, 60000);
  }
  document.addEventListener("DOMContentLoaded", init);
})();
