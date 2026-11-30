// Text Block BG — generates adjustable black/white blocks behind each line of a text layer.
const KEY = 'tbg';
const DEFAULTS = {
  color: 'black', customHex: '#000000', opacity: 100,
  padX: 8, padY: 2, radius: 0,
  mode: 'line', merge: false, skipEmpty: true,
  invertText: true, live: true
};

let settings = Object.assign({}, DEFAULTS);
let busy = false;
const pending = new Set();
const pendingFrames = new Set();
let pendingTimer = null;

figma.showUI(__html__, { width: 320, height: 720, themeColors: true });

(async () => {
  const saved = await figma.clientStorage.getAsync('settings');
  if (saved) settings = Object.assign({}, DEFAULTS, saved);
  const savedFrame = await figma.clientStorage.getAsync('frame');
  if (savedFrame) frameSettings = Object.assign({}, FRAME_DEFAULTS, savedFrame);
  figma.ui.postMessage({ type: 'settings', settings });
  figma.ui.postMessage({ type: 'frame-settings', frame: frameSettings });
  const savedPixel = await figma.clientStorage.getAsync('pixel');
  if (savedPixel) pixelSettings = Object.assign({}, PX_DEFAULTS, savedPixel);
  figma.ui.postMessage({ type: 'pixel-settings', params: pixelSettings });
  const savedGrid = await figma.clientStorage.getAsync('pxgrid-state');
  if (savedGrid) figma.ui.postMessage({ type: 'grid-state', state: savedGrid });
  sendSelectionInfo();
  sendPixelInfo();
})();

// ---------- helpers ----------
function hexToRgb(hex) {
  let h = String(hex || '').replace('#', '').trim();
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  const n = parseInt(h, 16);
  if (isNaN(n) || h.length !== 6) return { r: 0, g: 0, b: 0 };
  return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 };
}
function bgColor(s) {
  if (s.color === 'white') return { r: 1, g: 1, b: 1 };
  if (s.color === 'highlight') return hexToRgb('#D7E94B');
  if (s.color === 'custom') return hexToRgb(s.customHex);
  return { r: 0, g: 0, b: 0 };
}
function contrastColor(c) {
  const lum = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  return lum > 0.5 ? { r: 0, g: 0, b: 0 } : { r: 1, g: 1, b: 1 };
}
function readLink(node) {
  const raw = node.getPluginData(KEY);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (e) { return null; }
}
function writeLink(node, data) {
  node.setPluginData(KEY, data ? JSON.stringify(data) : '');
}

const CJK = '\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF\u3000-\u303F';
const TOKEN_RE = new RegExp('[' + CJK + ']\\s*|[^\\s' + CJK + ']+\\s*|\\s+', 'g');

function wrapPara(para, widthOf, maxW) {
  const tokens = para.match(TOKEN_RE) || [para];
  const out = [];
  let cur = '';
  const pushTok = (tok) => {
    const cand = cur + tok;
    if (cur === '' || widthOf(cand.replace(/\s+$/, '')) <= maxW) { cur = cand; return; }
    out.push(cur);
    cur = tok;
  };
  for (const tok of tokens) {
    if (widthOf(tok.replace(/\s+$/, '')) > maxW) {
      for (const ch of Array.from(tok)) pushTok(ch);
    } else {
      pushTok(tok);
    }
  }
  if (cur !== '') out.push(cur);
  return out;
}

// ---------- layout measurement ----------
async function measureLayout(node) {
  const len = node.characters.length;
  if (len > 0) {
    const fonts = node.getRangeAllFontNames(0, len);
    await Promise.all(fonts.map(f => figma.loadFontAsync(f)));
  } else {
    return [];
  }

  const tmp = node.clone();
  figma.currentPage.appendChild(tmp);
  try {
    tmp.setPluginData(KEY, '');
    tmp.opacity = 0;
    tmp.rotation = 0;
    try { tmp.textTruncation = 'DISABLED'; } catch (e) {}
    try { tmp.maxLines = null; } catch (e) {}
    tmp.textAutoResize = 'WIDTH_AND_HEIGHT';

    const cache = new Map();
    const width = (s) => {
      if (!s) return 0;
      if (cache.has(s)) return cache.get(s);
      tmp.characters = s;
      const w = tmp.width;
      cache.set(s, w);
      return w;
    };

    const wraps = node.textAutoResize !== 'WIDTH_AND_HEIGHT';
    const maxW = node.width + 0.5;
    const paragraphs = node.characters.split(/\r\n|\r|\n|\u2028|\u2029/);
    const lines = []; // { text, lastOfPara }

    for (const para of paragraphs) {
      if (!wraps || para === '' || width(para.replace(/\s+$/, '')) <= maxW) {
        lines.push({ text: para, lastOfPara: true });
        continue;
      }
      const out = wrapPara(para, width, maxW);
      out.forEach((t, i) => lines.push({ text: t, lastOfPara: i === out.length - 1 }));
    }

    // vertical positions: cumulative height of the first i+1 lines
    const tops = [];
    const bottoms = [];
    let prev = 0;
    for (let i = 0; i < lines.length; i++) {
      tmp.characters = lines.slice(0, i + 1).map(l => l.text === '' ? ' ' : l.text).join('\n');
      const h = tmp.height;
      tops.push(prev);
      bottoms.push(h);
      prev = h;
    }
    const totalH = prev;

    let offY = 0;
    if (node.textAutoResize === 'NONE' || node.textAutoResize === 'TRUNCATE') {
      if (node.textAlignVertical === 'CENTER') offY = (node.height - totalH) / 2;
      else if (node.textAlignVertical === 'BOTTOM') offY = node.height - totalH;
    }

    const boxW = node.width;
    const align = node.textAlignHorizontal;
    return lines.map((l, i) => {
      const trimmedEnd = l.text.replace(/\s+$/, '');
      const trimmed = trimmedEnd.replace(/^\s+/, '');
      let w = width(trimmedEnd);
      const lead = trimmed ? w - width(trimmed) : 0;
      if (align === 'JUSTIFIED' && wraps && !l.lastOfPara) w = boxW;
      let x0 = 0;
      if (align === 'CENTER') x0 = (boxW - w) / 2;
      else if (align === 'RIGHT') x0 = boxW - w;
      return {
        text: l.text,
        empty: trimmed === '',
        x: x0 + lead,
        w: w - lead,
        y: offY + tops[i],
        h: bottoms[i] - tops[i]
      };
    });
  } finally {
    tmp.remove();
  }
}

// ---------- rendering ----------
function makeRect(lx, ly, w, h, s, fill) {
  const r = figma.createRectangle();
  figma.currentPage.appendChild(r);
  r.x = lx;
  r.y = ly;
  r.resize(Math.max(0.01, w), Math.max(0.01, h));
  r.cornerRadius = s.radius;
  r.fills = [{ type: 'SOLID', color: fill }];
  r.strokes = [];
  return r;
}

async function ownedBg(node) {
  const link = readLink(node);
  if (!link || !link.bgId) return null;
  const bg = await figma.getNodeByIdAsync(link.bgId);
  if (!bg || bg.removed || bg.getPluginData(KEY + '_text') !== node.id) return null;
  return bg;
}

async function removeBg(node) {
  const bg = await ownedBg(node);
  if (bg) bg.remove();
}

async function render(node, s) {
  if (node.hasMissingFont) {
    figma.notify('「' + node.name + '」缺少字体，已跳过');
    return false;
  }
  const parent = node.parent;
  if (!parent) return false;
  const t = node.relativeTransform;

  const lines = await measureLayout(node);
  await removeBg(node);

  const fill = bgColor(s);
  const used = lines.filter(l => !(s.skipEmpty && l.empty) && l.w > 0);
  if (used.length === 0) { writeLink(node, null); return false; }

  const boxes = [];
  if (s.mode === 'block') {
    const auto = node.textAutoResize === 'WIDTH_AND_HEIGHT';
    const minX = auto ? 0 : Math.min.apply(null, used.map(l => l.x));
    const maxX = auto ? node.width : Math.max.apply(null, used.map(l => l.x + l.w));
    const minY = used[0].y, maxY = used[used.length - 1].y + used[used.length - 1].h;
    boxes.push({ x: minX, y: minY, w: maxX - minX, h: maxY - minY });
  } else {
    for (const l of used) boxes.push(l);
  }

  // build in the text's local space on the page, then move next to the text
  const rects = boxes.map(b =>
    makeRect(b.x - s.padX, b.y - s.padY, b.w + 2 * s.padX, b.h + 2 * s.padY, s, fill)
  );
  let bg;
  if (s.merge && rects.length > 1) {
    bg = figma.union(rects, figma.currentPage);
    bg.fills = [{ type: 'SOLID', color: fill }];
  } else {
    bg = figma.group(rects, figma.currentPage);
  }
  const bx = bg.x, by = bg.y;
  bg.name = 'BG · ' + node.name;
  bg.opacity = Math.max(0, Math.min(1, s.opacity / 100));
  bg.setPluginData(KEY + '_text', node.id);

  parent.insertChild(parent.children.indexOf(node), bg);
  if ('layoutMode' in parent && parent.layoutMode !== 'NONE') {
    try { bg.layoutPositioning = 'ABSOLUTE'; } catch (e) {}
  }
  bg.relativeTransform = [
    [t[0][0], t[0][1], t[0][2] + t[0][0] * bx + t[0][1] * by],
    [t[1][0], t[1][1], t[1][2] + t[1][0] * bx + t[1][1] * by]
  ];

  const prevLink = readLink(node) || {};
  const link = { bgId: bg.id, settings: s, origFills: prevLink.origFills };
  if (s.invertText) {
    if (link.origFills === undefined && node.fills !== figma.mixed) link.origFills = node.fills;
    node.fills = [{ type: 'SOLID', color: contrastColor(fill) }];
  } else if (link.origFills !== undefined) {
    node.fills = link.origFills;
    link.origFills = undefined;
  }
  writeLink(node, link);
  return true;
}

async function unlink(node) {
  const link = readLink(node);
  if (!link) return;
  await removeBg(node);
  if (link.origFills !== undefined) {
    try { node.fills = link.origFills; } catch (e) {}
  }
  writeLink(node, null);
}


// ---------- ASCII frame: generates a separate framed text layer ----------
const FKEY = 'tframe';
const PRESETS = {
  ascii:  { tl: '+', t: '-', tr: '+', l: '|', r: '|', bl: '+', b: '-', br: '+' },
  single: { tl: '┌', t: '─', tr: '┐', l: '│', r: '│', bl: '└', b: '─', br: '┘' },
  double: { tl: '╔', t: '═', tr: '╗', l: '║', r: '║', bl: '╚', b: '═', br: '╝' },
  hash:   { tl: '#', t: '#', tr: '#', l: '#', r: '#', bl: '#', b: '#', br: '#' }
};
const FRAME_DEFAULTS = {
  sides: 'all', preset: 'ascii', corner: '+', h: '-', v: '|',
  title: '', titleAlign: 'center', prefix: '', suffix: '',
  padX: 1, padY: 0, cols: 0, cjkWide: true, autoBg: true, gap: 40, live: true
};
let frameSettings = Object.assign({}, FRAME_DEFAULTS);

const WIDE_RE = /[\u1100-\u115F\u2E80-\u303E\u3041-\u33FF\u3400-\u4DBF\u4E00-\u9FFF\uA000-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]/;
function strWidth(str, cjkWide) {
  let w = 0;
  for (const ch of Array.from(str)) w += cjkWide && WIDE_RE.test(ch) ? 2 : 1;
  return w;
}
function frameChars(f) {
  if (f.preset === 'custom') {
    return { tl: f.corner, t: f.h, tr: f.corner, l: f.v, r: f.v, bl: f.corner, b: f.h, br: f.corner };
  }
  return PRESETS[f.preset] || PRESETS.ascii;
}

// Rows are laid out by measured width (adv = rendered width of a string in the frame's own font),
// so the frame lines up with proportional fonts too. Each row is a list of [text, leftover] parts:
// "leftover" is the width a run of spaces / border characters still has to absorb through letter
// spacing so that every row ends at exactly the same x. With a monospace font all leftovers are 0.
function buildFrame(lines, f, adv, unit) {
  const EPS = 0.01;
  const c = frameChars(f);
  const padX = Math.max(0, Math.round(f.padX));
  const padY = Math.max(0, Math.round(f.padY));
  const content = lines.map(l => l.replace(/\s+$/, ''));
  for (let i = 0; i < padY; i++) { content.unshift(''); content.push(''); }

  const hasTB = f.sides !== 'lr';
  const hasLR = f.sides !== 'tb';
  const title = hasTB ? (f.title || '') : '';
  const pre = hasTB ? (f.prefix || '') : '';
  const suf = hasTB ? (f.suffix || '') : '';
  const pad = ' '.repeat(padX);
  const spaceW = unit(' ') || 1;
  const blank = (w) => {
    if (w <= EPS) return ['', 0];
    const n = Math.max(1, Math.round(w / spaceW));
    return [' '.repeat(n), w - n * spaceW];
  };
  const fill = (ch, w) => {
    const cw = unit(ch);
    if (cw <= EPS || w <= EPS) return ['', 0];
    const n = Math.max(1, Math.round(w / cw));
    return [ch.repeat(n), w - n * cw];
  };

  // side characters sit centred under the corners
  const sL = hasTB && hasLR ? Math.max(0, (adv(c.tl) - adv(c.l)) / 2) : 0;
  const sR = hasTB && hasLR ? Math.max(0, (adv(c.tr) - adv(c.r)) / 2) : 0;
  const leadW = adv(pre) + (hasLR ? sL : adv(c.tl));
  const lead = blank(leadW);
  const sideL = hasLR ? c.l : '', sideR = hasLR ? c.r : '';
  const rightW = hasLR ? sR : adv(c.tr);

  // right edge of the frame = widest row
  const nat = content.map(line => leadW + adv(sideL + pad + line + pad + sideR));
  let E = Math.max.apply(null, nat.concat([0])) + rightW;
  if (hasTB) {
    const cw = unit(c.t);
    E = Math.max(E, adv(pre + c.tl + title + c.tr) + (title ? 6 : 1) * cw);
  }

  const rows = [];
  const border = (cl, ch, cr, withTitle) => {
    const row = [[pre + cl, 0]];
    if (withTitle) {
      const cw = unit(ch);
      const avail = E - adv(pre + cl + title + cr);
      const n = cw > EPS ? Math.max(2, Math.round(avail / cw)) : 0;
      const nl = f.titleAlign === 'center' ? Math.floor(n / 2) : Math.min(3, n);
      const each = n ? (avail - n * cw) / n : 0;
      row.push([ch.repeat(nl), each * nl], [title, 0], [ch.repeat(n - nl), each * (n - nl)]);
    } else {
      row.push(fill(ch, E - adv(pre + cl + cr)));
    }
    row.push([cr + suf, 0]);
    return row;
  };

  if (hasTB) rows.push(border(c.tl, c.t, c.tr, !!title));
  content.forEach((line, i) => {
    if (!hasLR) { rows.push(line ? [lead, [pad + line, 0]] : []); return; }
    const avail = E - rightW - nat[i];
    let k = Math.round(avail / spaceW);
    if (k < 1 && padX === 0 && avail > EPS) k = 1;
    k = Math.max(0, k);
    rows.push([lead, [sideL + pad + line, 0], [' '.repeat(padX + k), avail - k * spaceW], [sideR, 0]]);
  });
  if (hasTB) rows.push(border(c.bl, c.b, c.br, false));

  let text = '';
  const spans = [];
  rows.forEach((row, r) => {
    if (r) text += '\n';
    for (const part of row) {
      let start = text.length;
      text += part[0];
      if (start === 0) start = 1;   // the first character keeps the layer's own letter spacing
      const n = text.length - start;
      if (n > 0 && Math.abs(part[1]) > EPS) spans.push({ start, end: text.length, extra: part[1] / n });
    }
  });
  return { text, spans, width: E };
}

async function loadFonts(node) {
  const len = node.characters.length;
  if (!len) return;
  await Promise.all(node.getRangeAllFontNames(0, len).map(fn => figma.loadFontAsync(fn)));
}

// Measures strings in the style of the first character of `node`.
// Figma rounds the size of auto-width text to whole pixels, so strings are measured at a much
// larger font size and scaled back; fonts whose glyph widths change with size are measured 1:1.
function frameMeasurer(node, basePct, size) {
  const tmp = node.clone();
  figma.currentPage.appendChild(tmp);
  tmp.setPluginData(KEY, ''); tmp.setPluginData(FKEY, ''); tmp.setPluginData(FKEY + '_src', ''); tmp.setPluginData(FKEY + '_sig', '');
  tmp.opacity = 0;
  tmp.rotation = 0;
  try { tmp.textTruncation = 'DISABLED'; } catch (e) {}
  try { tmp.maxLines = null; } catch (e) {}
  try { tmp.paragraphIndent = 0; } catch (e) {}
  tmp.textAutoResize = 'WIDTH_AND_HEIGHT';
  tmp.characters = '||';
  tmp.setRangeLetterSpacing(0, 2, { unit: 'PERCENT', value: basePct });
  let scale = 1, edge = tmp.width;
  const raw = (str) => { tmp.characters = '|' + str + '|'; return (tmp.width - edge) / scale; };
  const REF = 'Hamburgefonstiv 0123456789 +-|#=';
  const ref1 = raw(REF);
  const big = Math.max(1, Math.floor(2000 / size));
  if (big > 1) {
    try {
      tmp.characters = '||';
      tmp.fontSize = size * big;
      scale = big; edge = tmp.width;
      if (Math.abs(raw(REF) - ref1) > 1.5) throw new Error('not linear');
    } catch (e) {
      tmp.characters = '||';
      tmp.fontSize = size;
      scale = 1; edge = tmp.width;
    }
  }
  const cache = new Map();
  const adv = (str) => {
    if (!str) return 0;
    if (cache.has(str)) return cache.get(str);
    const w = raw(str);
    cache.set(str, w);
    return w;
  };
  return {
    adv,
    // average advance of one `ch` inside a run of the same character
    unit(ch) { return ch ? (adv(ch.repeat(96)) - adv(ch.repeat(32))) / 64 : 0; },
    done() { tmp.remove(); }
  };
}

async function frameFontOf(t) {
  try {
    const fn = t.getRangeAllFontNames(0, t.characters.length)[0];
    const size = t.characters.length ? t.getRangeFontSize(0, t.characters.length) : 0;
    if (!fn || !fn.family || typeof size !== 'number') return null;
    return { font: fn.family + (fn.style && fn.style !== 'Regular' ? ' ' + fn.style : ''), size };
  } catch (e) { return null; }
}

function readFrameLink(node) {
  const raw = node.getPluginData(FKEY);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (e) { return null; }
}
async function ownedFrame(src) {
  const link = readFrameLink(src);
  if (!link || !link.frameId) return null;
  const fr = await figma.getNodeByIdAsync(link.frameId);
  if (!fr || fr.removed || fr.type !== 'TEXT' || fr.getPluginData(FKEY + '_src') !== src.id) return null;
  return fr;
}

async function generateFrame(src, f, bgSettings, force) {
  if (src.hasMissingFont) { figma.notify('「' + src.name + '」缺少字体，已跳过'); return false; }
  if (!src.parent || !src.characters.trim()) return false;

  const layout = await measureLayout(src);
  let lines = layout.map(l => l.text);
  if (f.cols > 0) {
    const sw = (x) => strWidth(x, f.cjkWide);
    lines = [];
    for (const para of src.characters.split(/\r\n|\r|\n|\u2028|\u2029/)) {
      if (para === '' || sw(para.replace(/\s+$/, '')) <= f.cols) lines.push(para);
      else lines.push.apply(lines, wrapPara(para, sw, f.cols));
    }
  }

  let fr = await ownedFrame(src);
  const created = !fr;
  if (!fr) {
    force = true;
    fr = src.clone();
    fr.setPluginData(KEY, '');
    fr.setPluginData(FKEY, '');
    const srcLink = readLink(src);
    if (srcLink && srcLink.origFills !== undefined) fr.fills = srcLink.origFills;
    const parent = src.parent;
    parent.insertChild(parent.children.indexOf(src) + 1, fr);
    try { fr.textTruncation = 'DISABLED'; } catch (e) {}
    try { fr.maxLines = null; } catch (e) {}
    try { fr.paragraphIndent = 0; } catch (e) {}
    fr.textAlignHorizontal = 'LEFT';
    fr.textAutoResize = 'WIDTH_AND_HEIGHT';
    const t = src.relativeTransform;
    const dx = src.width + f.gap;
    fr.relativeTransform = [
      [t[0][0], t[0][1], t[0][2] + t[0][0] * dx],
      [t[1][0], t[1][1], t[1][2] + t[1][0] * dx]
    ];
    fr.name = 'ASCII · ' + src.name;
    fr.setPluginData(FKEY + '_src', src.id);
  } else {
    if (fr.hasMissingFont) { figma.notify('「' + fr.name + '」缺少字体，已跳过'); return false; }
    await loadFonts(fr);   // the frame layer may have been given another font than its source
    if (!fr.characters.length) fr.characters = ' ';
  }

  try {
    // measure in the frame layer's own font, so changing its font and regenerating keeps it aligned
    let base = fr.getRangeLetterSpacing(0, 1);
    let size = fr.getRangeFontSize(0, 1);
    if (typeof size !== 'number' || !(size > 0)) size = 12;
    if (!base || typeof base.value !== 'number') base = { unit: 'PERCENT', value: 0 };
    // spacing is stored in percent so the frame stays aligned when the font size changes
    const basePct = base.unit === 'PERCENT' ? base.value : base.value / size * 100;
    const m = frameMeasurer(fr, basePct, size);
    let built;
    try { built = buildFrame(lines, f, m.adv, m.unit); } finally { m.done(); }

    const spans = built.spans
      .map(sp => [sp.start, sp.end, Math.round(sp.extra / size * 100000) / 1000])
      .filter(sp => sp[2] !== 0);
    const sig = JSON.stringify([built.text, spans, base.unit, base.value]);
    if (force || fr.characters !== built.text || fr.getPluginData(FKEY + '_sig') !== sig) {
      fr.characters = built.text;
      fr.setRangeLetterSpacing(0, built.text.length, base);
      for (const sp of spans) fr.setRangeLetterSpacing(sp[0], sp[1], { unit: 'PERCENT', value: basePct + sp[2] });
      fr.setPluginData(FKEY + '_sig', sig);
    }
  } catch (e) {
    if (created) fr.remove();
    throw e;
  }

  const frBg = readLink(fr);
  if (frBg && frBg.settings && (await ownedBg(fr))) {
    await render(fr, Object.assign({}, DEFAULTS, frBg.settings));
  } else if (f.autoBg) {
    await render(fr, Object.assign({}, DEFAULTS, bgSettings, { mode: 'block', merge: false }));
  }

  src.setPluginData(FKEY, JSON.stringify({ frameId: fr.id, settings: f }));
  return true;
}

async function removeFrame(src) {
  const fr = await ownedFrame(src);
  if (fr) {
    await removeBg(fr);
    fr.remove();
  }
  src.setPluginData(FKEY, '');
}

async function resolveSources(nodes) {
  const texts = await resolveTexts(nodes);
  const out = new Map();
  for (const t of texts) {
    const sid = t.getPluginData(FKEY + '_src');
    if (sid) {
      const s = await figma.getNodeByIdAsync(sid);
      if (s && s.type === 'TEXT' && !s.removed) { out.set(s.id, s); continue; }
    }
    out.set(t.id, t);
  }
  return Array.from(out.values());
}

// ---------- Pixel image: fill layer + outline layer generated from any layer ----------
const PKEY = 'tpx';
const PX_DEFAULTS = {
  subject: 'auto', bgTol: 12, bgInner: false,
  cell: 6, thr: 50, invert: false, minIsland: 6,
  noise: 30, grain: 4, seed: 7, noiseEdge: false, edgeW: 8,
  showFill: true, fillColor: '#000000', fillOpacity: 100,
  showLine: true, lineColor: '#3F74E0', lineWeight: 2, offX: -30, offY: 20, expand: 0,
  lineFrom: 'subject', lineOwn: false, lineCell: 10, lineThr: 50
};
let pixelSettings = Object.assign({}, PX_DEFAULTS);
let pxPending = null;
let pxRunning = false;

const IDENT = [[1, 0, 0], [0, 1, 0]];
function tShift(T, dx, dy) {
  return [
    [T[0][0], T[0][1], T[0][2] + T[0][0] * dx + T[0][1] * dy],
    [T[1][0], T[1][1], T[1][2] + T[1][0] * dx + T[1][1] * dy]
  ];
}
function tInv(T) {
  const a = T[0][0], b = T[0][1], c = T[1][0], d = T[1][1];
  const det = (a * d - b * c) || 1;
  const ia = d / det, ib = -b / det, ic = -c / det, id = a / det;
  return [[ia, ib, -(ia * T[0][2] + ib * T[1][2])], [ic, id, -(ic * T[0][2] + id * T[1][2])]];
}
function tMul(A, B) {
  return [
    [A[0][0] * B[0][0] + A[0][1] * B[1][0], A[0][0] * B[0][1] + A[0][1] * B[1][1], A[0][0] * B[0][2] + A[0][1] * B[1][2] + A[0][2]],
    [A[1][0] * B[0][0] + A[1][1] * B[1][0], A[1][0] * B[0][1] + A[1][1] * B[1][1], A[1][0] * B[0][2] + A[1][1] * B[1][2] + A[1][2]]
  ];
}
function rgbToHex(c) {
  const h = (v) => ('0' + Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16)).slice(-2);
  return ('#' + h(c.r) + h(c.g) + h(c.b)).toUpperCase();
}
function round2(v) { return Math.round(v * 100) / 100; }

function readPx(group) {
  try { return JSON.parse(group.getPluginData(PKEY)); } catch (e) { return null; }
}
function pxLayers(group) {
  const out = { fill: null, line: null };
  if (!group || !('children' in group)) return out;
  for (const c of group.children) {
    const role = c.getPluginData(PKEY + '_role');
    if ((role === 'fill' || role === 'line') && !out[role]) out[role] = c;
  }
  return out;
}
function pxOrigin(n) {
  try { const q = JSON.parse(n.getPluginData(PKEY + '_o')); return [q[0] || 0, q[1] || 0]; } catch (e) { return [0, 0]; }
}
// offset of the outline layer relative to the fill layer, read from the canvas
function pxActualOffset(layers) {
  if (!layers.fill || !layers.line) return null;
  const qf = pxOrigin(layers.fill), ql = pxOrigin(layers.line);
  const M = tShift(layers.fill.relativeTransform, -qf[0], -qf[1]);
  const L = tShift(layers.line.relativeTransform, -ql[0], -ql[1]);
  const inv = tInv([[M[0][0], M[0][1], 0], [M[1][0], M[1][1], 0]]);
  const vx = L[0][2] - M[0][2], vy = L[1][2] - M[1][2];
  return [round2(inv[0][0] * vx + inv[0][1] * vy), round2(inv[1][0] * vx + inv[1][1] * vy)];
}
// pull values the user may have changed directly on the canvas back into the params
function pxSyncParams(group, params) {
  const p = Object.assign({}, PX_DEFAULTS, params);
  const layers = pxLayers(group);
  const off = pxActualOffset(layers);
  if (off) { p.offX = off[0]; p.offY = off[1]; }
  const solid = (paints) => Array.isArray(paints) && paints.length === 1 && paints[0].type === 'SOLID' ? rgbToHex(paints[0].color) : null;
  if (layers.fill) {
    const c = solid(layers.fill.fills);
    if (c) p.fillColor = c;
    p.fillOpacity = Math.round(layers.fill.opacity * 100);
  }
  if (layers.line) {
    const c = solid(layers.line.strokes);
    if (c) p.lineColor = c;
    if (typeof layers.line.strokeWeight === 'number') p.lineWeight = round2(layers.line.strokeWeight);
  }
  return p;
}

async function resolvePixel(node) {
  if (!node || node.removed) return null;
  let group = null;
  if (node.getPluginData(PKEY)) group = node;
  else if (node.parent && node.parent.type !== 'PAGE' && node.parent.getPluginData(PKEY)) group = node.parent;
  if (group) {
    const link = readPx(group) || {};
    const src = link.srcId ? await figma.getNodeByIdAsync(link.srcId) : null;
    return { group, src: src && !src.removed ? src : null, params: link.params };
  }
  const gid = node.getPluginData(PKEY + '_out');
  if (gid) {
    const g = await figma.getNodeByIdAsync(gid);
    const link = g && !g.removed ? readPx(g) : null;
    if (link && link.srcId === node.id) return { group: g, src: node, params: link.params };
  }
  return { group: null, src: node, params: null };
}

async function sendPixelInfo(seq) {
  const sel = figma.currentPage.selection;
  if (sel.length !== 1) {
    figma.ui.postMessage({ type: 'pixel-selection', srcId: null, linked: false, reason: sel.length ? 'multi' : 'empty' });
    return;
  }
  const r = await resolvePixel(sel[0]);
  const usable = r && r.src && r.src.absoluteBoundingBox && 'exportAsync' in r.src;
  figma.ui.postMessage({
    type: 'pixel-selection',
    srcId: usable ? r.src.id : null,
    name: usable ? r.src.name : '',
    linked: !!(r && r.group),
    reason: r && r.group && !r.src ? 'nosrc' : (usable ? '' : 'unsupported'),
    params: r && r.group ? pxSyncParams(r.group, r.params) : null,
    seq: seq
  });
}

async function loadPixelSource() {
  const sel = figma.currentPage.selection;
  if (sel.length !== 1) return;
  const r = await resolvePixel(sel[0]);
  if (!r || !r.src) return;
  const src = r.src;
  const abb = src.absoluteBoundingBox;
  if (!abb || abb.width < 1 || abb.height < 1) return;
  const scale = Math.min(2, 1000 / Math.max(abb.width, abb.height));
  const hidden = src.visible === false;
  let bytes;
  try {
    if (hidden) src.visible = true;
    bytes = await src.exportAsync({ format: 'PNG', constraint: { type: 'SCALE', value: scale }, useAbsoluteBounds: true });
  } catch (e) {
    figma.notify('读取图层失败：' + (e && e.message ? e.message : e), { error: true });
    return;
  } finally {
    if (hidden) src.visible = false;
  }
  figma.ui.postMessage({ type: 'pixel-image', srcId: src.id, bytes: bytes, w: abb.width, h: abb.height });
}

function pxStyle(n, role, p, changed) {
  const all = !changed;
  if (role === 'fill') {
    if (all) n.strokes = [];
    if (all || changed.has('fillColor')) n.fills = [{ type: 'SOLID', color: hexToRgb(p.fillColor) }];
    if (all || changed.has('fillOpacity')) n.opacity = Math.max(0, Math.min(1, p.fillOpacity / 100));
  } else {
    if (all) { n.fills = []; n.strokeAlign = 'CENTER'; n.strokeJoin = 'MITER'; }
    if (all || changed.has('lineColor')) n.strokes = [{ type: 'SOLID', color: hexToRgb(p.lineColor) }];
    if (all || changed.has('lineWeight')) n.strokeWeight = Math.max(0.1, p.lineWeight);
  }
}

async function applyPixel(msg) {
  const sel = figma.currentPage.selection;
  if (sel.length !== 1) return;
  const r = await resolvePixel(sel[0]);
  if (!r || !r.src || r.src.id !== msg.srcId) return;
  const src = r.src;
  let group = r.group;
  if (!group && !msg.create) return;
  if (!msg.fill && !msg.line) {
    if (msg.create) figma.notify('当前参数下没有内容，试试调高阈值或打开反相');
    return;
  }

  const p = Object.assign({}, PX_DEFAULTS, msg.params);
  const changed = new Set(msg.changed || []);
  const layers = pxLayers(group);

  // where the grid origin sits, in the coordinate space of the containing frame
  let M;
  if (layers.fill) {
    const q = pxOrigin(layers.fill);
    M = tShift(layers.fill.relativeTransform, -q[0], -q[1]);
  } else if (layers.line) {
    const q = pxOrigin(layers.line);
    const old = Object.assign({}, PX_DEFAULTS, r.params);
    M = tShift(layers.line.relativeTransform, -q[0] - old.offX, -q[1] - old.offY);
  } else {
    let c = src.parent;
    while (c && (c.type === 'GROUP' || c.type === 'BOOLEAN_OPERATION')) c = c.parent;
    const C = c && c.type !== 'PAGE' && 'absoluteTransform' in c ? c.absoluteTransform : IDENT;
    const abb = src.absoluteBoundingBox;
    M = tMul(tInv(C), [[1, 0, abb.x], [0, 1, abb.y]]);
  }

  // keep an offset the user made by dragging the outline layer on the canvas
  const actual = pxActualOffset(layers);
  if (actual) {
    if (!changed.has('offX')) p.offX = actual[0];
    if (!changed.has('offY')) p.offY = actual[1];
  }

  const created = [];
  const put = (role, shape, dx, dy) => {
    let n = layers[role];
    const isNew = !n;
    if (isNew) {
      n = figma.createVector();
      n.name = role === 'fill' ? '填充' : '描线';
      n.setPluginData(PKEY + '_role', role);
      created.push(n);
      layers[role] = n;
    }
    n.vectorPaths = [{ windingRule: 'NONZERO', data: shape.data }];
    pxStyle(n, role, p, isNew ? null : changed);
    n.setPluginData(PKEY + '_o', JSON.stringify([shape.x, shape.y]));
    return () => { n.relativeTransform = tShift(M, shape.x + dx, shape.y + dy); };
  };
  const place = [];
  if (msg.fill) place.push(put('fill', msg.fill, 0, 0));
  if (msg.line) place.push(put('line', msg.line, p.offX, p.offY));

  if (!group) {
    const parent = src.parent;
    group = figma.group(created, parent, parent.children.indexOf(src) + 1);
    if ('layoutMode' in parent && parent.layoutMode !== 'NONE') {
      try { group.layoutPositioning = 'ABSOLUTE'; } catch (e) {}
    }
  } else {
    for (const n of created) {
      if (n.getPluginData(PKEY + '_role') === 'fill') group.insertChild(0, n);
      else group.appendChild(n);
    }
  }
  place.forEach(fn => fn());
  if (!msg.fill && layers.fill) layers.fill.remove();
  if (!msg.line && layers.line) layers.line.remove();

  group.name = 'Pixel · ' + src.name;
  group.setPluginData(PKEY, JSON.stringify({ srcId: src.id, params: p }));
  try { src.setPluginData(PKEY + '_out', group.id); } catch (e) {}
  await sendPixelInfo(msg.seq);
}

function queuePixel(msg) {
  if (pxPending) {
    msg.changed = Array.from(new Set((pxPending.changed || []).concat(msg.changed || [])));
    msg.create = msg.create || pxPending.create;
  }
  pxPending = msg;
  if (!pxRunning) drainPixel();
}
async function drainPixel() {
  pxRunning = true;
  try {
    while (pxPending) {
      const m = pxPending;
      pxPending = null;
      try { await applyPixel(m); }
      catch (e) { figma.notify('出错：' + (e && e.message ? e.message : e), { error: true }); }
    }
  } finally { pxRunning = false; }
}

async function removePixel() {
  const sel = figma.currentPage.selection;
  if (sel.length !== 1) return;
  const r = await resolvePixel(sel[0]);
  if (!r || !r.group) return;
  if (r.src) { try { r.src.setPluginData(PKEY + '_out', ''); } catch (e) {} }
  r.group.remove();
  if (r.src) figma.currentPage.selection = [r.src];
  await sendPixelInfo();
}

// ---------- Pixel grid: gradient-mapped pixel mesh over any layer ----------
const GKEY = 'pxgrid';
const G_MAX_CELLS = 4096;
const G_EXPORT_MAX = 256; // 采样最多 64×64，256px 导出足够
const G_MODE_LABEL = { map: '映射', spatial: '渐变', color: '原色', bar: '百分条' };
let gridSeq = 0;
let gridTimer = null;
let gridLastId = null;   // 上次生成的节点 id，用于"原地更新"
let gridActive = false;  // 「像素渐变」页签在前台时才跟随选中自动读取

// 8 位 hex（可带 alpha 通道）→ RGBA 0-1
function parseHexA(h) {
  h = String(h || '#000').replace('#', '');
  if (h.length === 3 || h.length === 4) h = h.split('').map(c => c + c).join('');
  const r = parseInt(h.slice(0, 2), 16) / 255;
  const g = parseInt(h.slice(2, 4), 16) / 255;
  const b = parseInt(h.slice(4, 6), 16) / 255;
  const a = h.length >= 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1;
  return { r: r || 0, g: g || 0, b: b || 0, a: isNaN(a) ? 1 : a };
}

// 向上遍历父级：选中生成结果内部的任何节点都视为"我们自己的产物"
function gridIsOurs(n) {
  for (let p = n; p; p = p.parent) {
    if (p.getPluginData && p.getPluginData(GKEY) === '1') return true;
  }
  return false;
}

async function gridGrab(force) {
  const seq = ++gridSeq;
  const n = figma.currentPage.selection[0];
  if (!n) {
    figma.ui.postMessage({ type: 'grid-nosel' });
    return;
  }
  if (!force && gridIsOurs(n)) return; // 自动读取跳过自己的生成物；手动点"读取"仍可采样
  figma.ui.postMessage({ type: 'grid-grabbing' });
  try {
    const maxDim = Math.max(n.width, n.height) || 1;
    const scale = Math.min(1, G_EXPORT_MAX / maxDim);
    const bytes = await n.exportAsync({ format: 'PNG', constraint: { type: 'SCALE', value: scale } });
    if (seq !== gridSeq) return;
    const bb = n.absoluteBoundingBox;
    figma.ui.postMessage({
      type: 'grid-img',
      bytes: bytes,
      w: n.width, h: n.height,
      x: bb ? bb.x : n.x, y: bb ? bb.y : n.y,
      aw: bb ? bb.width : n.width,
      name: n.name,
      n: figma.currentPage.selection.length,
    });
  } catch (e) {
    if (seq !== gridSeq) return;
    figma.notify('这个图层导不出图片，换一个再试');
    figma.ui.postMessage({ type: 'grid-nosel', err: true });
  }
}

function gridPlace(node, x, y) {
  if (typeof x === 'number' && typeof y === 'number') {
    node.x = x; node.y = y;
  } else {
    const c = figma.viewport.center;
    node.x = c.x - node.width / 2;
    node.y = c.y - node.height / 2;
  }
}

// 每个颜色合并为一条 path（同行连续格合并成长条），createNodeFromSvg 一次生成
function buildGridFlat(cells, cols, rows, cell, gap, colors, prefix) {
  const s = Math.max(0.5, cell * (1 - gap));
  const byRow = colors.map(() => new Map());
  for (const [cx, cy, k] of cells) {
    let a = byRow[k].get(cy);
    if (!a) byRow[k].set(cy, (a = []));
    a.push(cx);
  }
  const used = [];
  let paths = '';
  colors.forEach((hex, k) => {
    const m = byRow[k];
    if (!m.size) return;
    used.push(k);
    let d = '';
    for (const [ry, xs] of m) {
      xs.sort((a, b) => a - b);
      let x0 = xs[0], prev = xs[0];
      const emit = (a, b) => {
        const w = (b - a) * cell + s;
        d += `M${round2(a * cell)} ${round2(ry * cell)}h${round2(w)}v${round2(s)}h${round2(-w)}z`;
      };
      for (let i = 1; i < xs.length; i++) {
        const xv = xs[i];
        if (xv === prev + 1) { prev = xv; continue; }
        emit(x0, prev); x0 = xv; prev = xv;
      }
      emit(x0, prev);
    }
    const op = hex.length > 7 ? parseInt(hex.slice(7, 9), 16) / 255 : 1;
    paths += `<path d="${d}" fill="${hex.slice(0, 7)}"${op < 1 ? ` fill-opacity="${round2(op)}"` : ''}/>`;
  });
  if (!paths) return null;
  const W = round2(cols * cell), H = round2(rows * cell);
  const node = figma.createNodeFromSvg(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${paths}</svg>`
  );
  node.name = 'Pixel Grid';
  node.fills = [];
  node.clipsContent = false;
  used.forEach((k, i) => {
    const ch = node.children[i];
    if (ch) ch.name = prefix + ' ' + (k + 1) + ' ' + colors[k];
  });
  node.setPluginData(GKEY, '1');
  return node;
}

// 备用方案：每格一个矩形（颜色数 ≤32 时按颜色分组）。cell 取 0.5 的下限保证小格不消失
function buildGridRects(cells, cols, rows, cell, gap, colors, prefix) {
  const s = Math.max(0.5, cell * (1 - gap));
  const frame = figma.createFrame();
  frame.name = 'Pixel Grid';
  frame.fills = [];
  frame.clipsContent = false;
  frame.resize(cols * cell, rows * cell);
  frame.setPluginData(GKEY, '1');
  const groups = colors.map(() => []);
  for (const [cx, cy, k] of cells) {
    const r = figma.createRectangle();
    r.resize(s, s);
    r.x = cx * cell;
    r.y = cy * cell;
    const col = parseHexA(colors[k]);
    r.fills = [{ type: 'SOLID', color: { r: col.r, g: col.g, b: col.b }, opacity: col.a }];
    r.strokes = [];
    frame.appendChild(r);
    groups[k].push(r);
  }
  if (colors.length <= 32) {
    try {
      groups.forEach((g, k) => {
        if (g.length) {
          const grp = figma.group(g, frame);
          grp.name = prefix + ' ' + (k + 1) + ' ' + colors[k];
        }
      });
    } catch (e) {}
  }
  return frame;
}

async function applyGridBuild(msg) {
  const fail = (t) => { figma.notify(t); figma.ui.postMessage({ type: 'grid-built', ok: false, msg: t }); };
  if (!msg.cells || msg.cells.length === 0) { fail('没有格子可生成'); return; }
  if (msg.cells.length > G_MAX_CELLS) { fail('格子超过 ' + G_MAX_CELLS + '，请减少列数'); return; }
  const prefix = msg.mode === 'color' ? 'color' : 'stop';
  try {
    let px = msg.x, py = msg.y;
    if (msg.upd && gridLastId) { // 原地更新：沿用旧位置，替换旧节点
      try {
        const old = await figma.getNodeByIdAsync(gridLastId);
        if (old && !old.removed && old.parent && old.getPluginData(GKEY) === '1') {
          const bb = old.absoluteBoundingBox;
          px = bb ? bb.x : old.x; py = bb ? bb.y : old.y;
          old.remove();
        }
      } catch (e) {}
    }
    let node = null, flat = false;
    if (msg.out !== 'cells') {
      try { node = buildGridFlat(msg.cells, msg.cols, msg.rows, msg.cell, msg.gap, msg.colors, prefix); flat = !!node; }
      catch (e) {}
    }
    if (!node) node = buildGridRects(msg.cells, msg.cols, msg.rows, msg.cell, msg.gap, msg.colors, prefix);
    node.name = 'Pixel Grid · ' + (G_MODE_LABEL[msg.mode] || '') + ' ' + msg.cols + '×' + msg.rows;
    gridPlace(node, px, py);
    gridLastId = node.id;
    figma.currentPage.selection = [node];
    figma.viewport.scrollAndZoomIntoView([node]);
    figma.notify('生成了 ' + msg.cells.length + ' 个格子' + (flat ? '（已合并为矢量）' : ''));
    figma.ui.postMessage({ type: 'grid-built', ok: true, count: msg.cells.length, flat: flat });
  } catch (e) {
    const t = '生成失败：' + ((e && e.message) || e);
    figma.notify(t);
    figma.ui.postMessage({ type: 'grid-built', ok: false, msg: t });
  }
}

// ---------- selection ----------
async function resolveTexts(nodes) {
  const out = new Map();
  for (const n of nodes) {
    if (n.type === 'TEXT') { out.set(n.id, n); continue; }
    const tid = n.getPluginData(KEY + '_text');
    if (tid) {
      const t = await figma.getNodeByIdAsync(tid);
      if (t && t.type === 'TEXT') { out.set(t.id, t); continue; }
    }
    if ('findAllWithCriteria' in n) {
      for (const t of n.findAllWithCriteria({ types: ['TEXT'] })) out.set(t.id, t);
    }
  }
  return Array.from(out.values());
}

async function sendSelectionInfo() {
  const texts = await resolveTexts(figma.currentPage.selection);
  const linked = texts.filter(t => readLink(t));
  const sources = await resolveSources(figma.currentPage.selection);
  const framed = [];
  for (const t of sources) if (await ownedFrame(t)) framed.push(t);
  figma.ui.postMessage({ type: 'selection', count: texts.length, linked: linked.length, framed: framed.length });
  if (framed.length) {
    const fl = readFrameLink(framed[0]);
    if (fl && fl.settings) {
      const ft = await frameFontOf(framed[0]);
      if (ft) frameSettings = Object.assign(frameSettings, ft);
      frameSettings = Object.assign({}, FRAME_DEFAULTS, fl.settings);
      figma.ui.postMessage({ type: 'frame-settings', frame: frameSettings, font: ft ? ft.font : null, size: ft ? ft.size : null });
    }
  }
  if (linked.length) {
    const l = readLink(linked[0]);
    if (l && l.settings) {
      settings = Object.assign({}, DEFAULTS, l.settings);
      figma.ui.postMessage({ type: 'settings', settings, fromSelection: true });
    }
  }
}

// operations run one after another; live slider updates keep only the newest
let chain = Promise.resolve();
let applySeq = 0;
let frameSeq = 0;
function run(fn) {
  chain = chain.then(async () => {
    busy = true;
    try { await fn(); } catch (e) { figma.notify('出错：' + (e && e.message ? e.message : e), { error: true }); }
    finally { busy = false; }
  });
  return chain;
}

figma.on('selectionchange', () => {
  sendSelectionInfo();
  sendPixelInfo();
  // 像素渐变页签在前台时，跟随选中自动重采样（跳过自己的生成物）
  if (gridActive) {
    if (gridTimer) clearTimeout(gridTimer);
    gridTimer = setTimeout(() => gridGrab(false), 120);
  }
});

figma.ui.onmessage = (msg) => {
  if (msg.type === 'settings') {
    settings = Object.assign({}, DEFAULTS, msg.settings);
    figma.clientStorage.setAsync('settings', settings);
    if (msg.apply) {
      const seq = ++applySeq;
      run(async () => {
        if (msg.onlyLinked && seq !== applySeq) return;
        const texts = await resolveTexts(figma.currentPage.selection);
        const targets = msg.onlyLinked ? texts.filter(t => readLink(t)) : texts;
        if (!targets.length && !msg.onlyLinked) figma.notify('请先选中文本图层');
        for (const t of targets) await render(t, settings);
        await sendSelectionInfo();
      });
    }
  } else if (msg.type === 'frame-settings') {
    frameSettings = Object.assign({}, FRAME_DEFAULTS, msg.frame);
    figma.clientStorage.setAsync('frame', frameSettings);
    if (msg.apply) {
      const seq = ++frameSeq;
      run(async () => {
        if (msg.onlyLinked && seq !== frameSeq) return;
        const sources = await resolveSources(figma.currentPage.selection);
        const targets = [];
        for (const t of sources) if (!msg.onlyLinked || (await ownedFrame(t))) targets.push(t);
        if (!targets.length && !msg.onlyLinked) figma.notify('请先选中文本图层');
        for (const t of targets) await generateFrame(t, frameSettings, settings, !msg.onlyLinked);
        if (!msg.onlyLinked) await sendSelectionInfo();
      });
    }
  } else if (msg.type === 'pixel-settings') {
    pixelSettings = Object.assign({}, PX_DEFAULTS, msg.params);
    figma.clientStorage.setAsync('pixel', pixelSettings);
  } else if (msg.type === 'pixel-load') {
    loadPixelSource();
  } else if (msg.type === 'pixel-apply') {
    pixelSettings = Object.assign({}, PX_DEFAULTS, msg.params);
    figma.clientStorage.setAsync('pixel', pixelSettings);
    queuePixel(msg);
  } else if (msg.type === 'pixel-remove') {
    removePixel();
  } else if (msg.type === 'grid-active') {
    gridActive = !!msg.active;
    if (gridActive) gridGrab(false);
  } else if (msg.type === 'grid-grab') {
    gridGrab(true);
  } else if (msg.type === 'grid-save') {
    try { figma.clientStorage.setAsync('pxgrid-state', msg.state); } catch (e) {}
  } else if (msg.type === 'grid-ready') {
    figma.clientStorage.getAsync('pxgrid-state').then(function (st) {
      figma.ui.postMessage({ type: 'grid-state', state: st || null });
    });
  } else if (msg.type === 'grid-build') {
    applyGridBuild(msg);
  } else if (msg.type === 'frame-remove') {
    run(async () => {
      const sources = await resolveSources(figma.currentPage.selection);
      for (const t of sources) await removeFrame(t);
      sendSelectionInfo();
    });
  } else if (msg.type === 'remove') {
    run(async () => {
      const texts = await resolveTexts(figma.currentPage.selection);
      for (const t of texts) await unlink(t);
      sendSelectionInfo();
    });
  } else if (msg.type === 'refresh-all') {
    run(async () => {
      const texts = figma.currentPage.findAllWithCriteria({ types: ['TEXT'] }).filter(t => readLink(t));
      for (const t of texts) {
        const l = readLink(t);
        await render(t, Object.assign({}, DEFAULTS, l.settings));
      }
      const sources = figma.currentPage.findAllWithCriteria({ types: ['TEXT'] }).filter(t => readFrameLink(t));
      let nFrames = 0;
      for (const t of sources) {
        const fl = readFrameLink(t);
        if (!(await ownedFrame(t))) continue;
        await generateFrame(t, Object.assign({}, FRAME_DEFAULTS, fl.settings), settings, false);
        nFrames++;
      }
      figma.notify('已刷新 ' + texts.length + ' 个背景、' + nFrames + ' 个边框');
    });
  }
};

// ---------- live follow: re-render when a linked text changes ----------
const FRAME_STYLE_PROPS = new Set(['fontName', 'fontSize', 'fontWeight', 'letterSpacing', 'textCase', 'openTypeFeatures', 'styledTextSegments']);
const IGNORED_PROPS = new Set(['pluginData', 'fills', 'name', 'parent', 'locked', 'visible', 'opacity']);
figma.currentPage.on('nodechange', (event) => {
  for (const ch of event.nodeChanges) {
    if (ch.type !== 'PROPERTY_CHANGE') continue;
    const n = ch.node;
    if (n.removed || n.type !== 'TEXT') continue;
    if (!ch.properties.some(p => !IGNORED_PROPS.has(p))) continue;
    const link = readLink(n);
    if (link && link.settings && link.settings.live !== false) pending.add(n.id);
    const fl = readFrameLink(n);
    if (fl && fl.settings && fl.settings.live !== false) pendingFrames.add(n.id);
    // font / size / spacing changed on the generated frame layer itself: re-align it
    const sid = n.getPluginData(FKEY + '_src');
    if (sid && ch.properties.some(p => FRAME_STYLE_PROPS.has(p))) pendingFrames.add(sid);
  }
  if ((pending.size || pendingFrames.size) && !pendingTimer) {
    pendingTimer = setTimeout(flushPending, 120);
  }
});

async function flushPending() {
  pendingTimer = null;
  const ids = Array.from(pending);
  pending.clear();
  const frameIds = Array.from(pendingFrames);
  pendingFrames.clear();
  await run(async () => {
    for (const id of frameIds) {
      const n = await figma.getNodeByIdAsync(id);
      if (!n || n.removed || n.type !== 'TEXT') continue;
      const fl = readFrameLink(n);
      if (!fl || !fl.settings || fl.settings.live === false || !(await ownedFrame(n))) continue;
      await generateFrame(n, Object.assign({}, FRAME_DEFAULTS, fl.settings), settings, false);
    }
    for (const id of ids) {
      const n = await figma.getNodeByIdAsync(id);
      if (!n || n.removed || n.type !== 'TEXT') continue;
      const l = readLink(n);
      if (!l) continue;
      if (!(await ownedBg(n))) continue; // bg deleted, or text is a duplicate
      await render(n, Object.assign({}, DEFAULTS, l.settings));
    }
  });
}
