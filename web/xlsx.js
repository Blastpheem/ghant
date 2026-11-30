/* Ghant Excel export. Builds a real .xlsx workbook in the browser, with no libraries
 * and no network:
 *   Sheet "Tasks" - the task list (real Excel dates, % progress, filters, frozen header)
 *   Sheet "Gantt" - a timeline grid with each task's bar coloured in
 *
 * GhantXlsx.build({ title, today, tasks:[{num,name,depth,owner,func,status,risk,start,end,days,
 *                    progress,milestone,group,deps,notes,color}] }) -> Uint8Array
 * start / end / today are day numbers (days since 1970-01-01).
 */
(() => {
"use strict";

// ------------------------------------------------------------------ zip (stored, no compression)
const CRC = (() => { const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t; })();
function crc32(b) { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

function zip(files) {                                     // files: [{name, data(Uint8Array)}]
  const enc = new TextEncoder(), parts = [], central = [];
  let offset = 0;
  const d = new Date(), dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  for (const f of files) {
    const name = enc.encode(f.name), crc = crc32(f.data), size = f.data.length;
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, dosTime, true); h.setUint16(12, dosDate, true); h.setUint32(14, crc, true);
    h.setUint32(18, size, true); h.setUint32(22, size, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
    parts.push(new Uint8Array(h.buffer), name, f.data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
    c.setUint16(10, 0, true); c.setUint16(12, dosTime, true); c.setUint16(14, dosDate, true); c.setUint32(16, crc, true);
    c.setUint32(20, size, true); c.setUint32(24, size, true); c.setUint16(28, name.length, true);
    c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), name);
    offset += 30 + name.length + size;
  }
  const cdSize = central.reduce((n, p) => n + p.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
  e.setUint32(12, cdSize, true); e.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(e.buffer)];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let o = 0; for (const p of all) { out.set(p, o); o += p.length; }
  return out;
}

// ------------------------------------------------------------------ helpers
const xml = s => String(s ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const col = n => { let s = ""; n++; while (n) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
const ref = (c, r) => col(c) + (r + 1);                    // 0-based col/row -> "A1"
const serial = day => day + 25569;                         // day number -> Excel date
const argb = hex => "FF" + String(hex || "#4f7cff").replace("#", "").toUpperCase().padEnd(6, "0").slice(0, 6);
const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const dateOf = n => new Date(n * 864e5);

// ------------------------------------------------------------------ styles (deduplicated)
function Styles() {
  const fonts = ['<font><sz val="11"/><name val="Calibri"/></font>'];
  const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  const borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>'];
  const xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  const idx = (arr, x) => { const i = arr.indexOf(x); return i >= 0 ? i : arr.push(x) - 1; };
  const font = ({ bold, size = 11, color } = {}) => idx(fonts,
    `<font>${bold ? "<b/>" : ""}<sz val="${size}"/>${color ? `<color rgb="${color}"/>` : ""}<name val="Calibri"/></font>`);
  const fill = rgb => rgb ? idx(fills, `<fill><patternFill patternType="solid"><fgColor rgb="${rgb}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
  const border = b => b ? idx(borders, '<border><left style="thin"><color rgb="FFE3E6EE"/></left><right style="thin"><color rgb="FFE3E6EE"/></right>' +
    '<top style="thin"><color rgb="FFE3E6EE"/></top><bottom style="thin"><color rgb="FFE3E6EE"/></bottom><diagonal/></border>') : 0;
  return {
    xf({ bold, size, color, bg, grid, numFmt = 0, h, indent = 0, wrap } = {}) {
      const f = font({ bold, size, color }), fi = fill(bg), b = border(grid);
      const align = h || indent || wrap ? `<alignment${h ? ` horizontal="${h}"` : ""}${indent ? ` indent="${indent}"` : ""}${wrap ? ' wrapText="1"' : ""} vertical="center"/>` : "";
      return idx(xfs, `<xf numFmtId="${numFmt}" fontId="${f}" fillId="${fi}" borderId="${b}" xfId="0"` +
        `${numFmt ? ' applyNumberFormat="1"' : ""}${f ? ' applyFont="1"' : ""}${fi ? ' applyFill="1"' : ""}${b ? ' applyBorder="1"' : ""}` +
        (align ? ` applyAlignment="1">${align}</xf>` : "/>"));
    },
    toXml() {
      return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="${fonts.length}">${fonts.join("")}</fonts>
<fills count="${fills.length}">${fills.join("")}</fills>
<borders count="${borders.length}">${borders.join("")}</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="${xfs.length}">${xfs.join("")}</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
    },
  };
}

// ------------------------------------------------------------------ sheet writer
function Sheet() {
  const rows = new Map();                       // r -> Map(c -> cellXml)
  const merges = [];
  const set = (c, r, inner, s, type) => {
    if (!rows.has(r)) rows.set(r, new Map());
    rows.get(r).set(c, `<c r="${ref(c, r)}"${s ? ` s="${s}"` : ""}${type ? ` t="${type}"` : ""}>${inner}</c>`);
  };
  return {
    text(c, r, v, s) { if (v === "" || v == null) return this.blank(c, r, s); set(c, r, `<is><t xml:space="preserve">${xml(v)}</t></is>`, s, "inlineStr"); },
    num(c, r, v, s) { set(c, r, `<v>${Number(v)}</v>`, s); },
    blank(c, r, s) { if (s) set(c, r, "", s); },
    merge(c1, r1, c2, r2) { if (c2 > c1 || r2 > r1) merges.push(`${ref(c1, r1)}:${ref(c2, r2)}`); },
    toXml({ widths = [], freeze, filter, heights = {}, landscape = true }) {
      const cols = widths.length ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>` : "";
      const pane = freeze ? `<pane${freeze.c ? ` xSplit="${freeze.c}"` : ""}${freeze.r ? ` ySplit="${freeze.r}"` : ""} topLeftCell="${ref(freeze.c || 0, freeze.r || 0)}" activePane="bottomRight" state="frozen"/>` : "";
      const data = [...rows.keys()].sort((a, b) => a - b).map(r => {
        const cells = [...rows.get(r).entries()].sort((a, b) => a[0] - b[0]).map(e => e[1]).join("");
        return `<row r="${r + 1}"${heights[r] ? ` ht="${heights[r]}" customHeight="1"` : ""}>${cells}</row>`;
      }).join("");
      return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
<sheetViews><sheetView workbookViewId="0" showGridLines="${freeze && freeze.c ? 0 : 1}">${pane}</sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>${cols}<sheetData>${data}</sheetData>` +
        (filter ? `<autoFilter ref="${filter}"/>` : "") +
        (merges.length ? `<mergeCells count="${merges.length}">${merges.map(m => `<mergeCell ref="${m}"/>`).join("")}</mergeCells>` : "") +
        `<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>` +
        `<pageSetup orientation="${landscape ? "landscape" : "portrait"}" fitToWidth="1" fitToHeight="0"/></worksheet>`;
    },
  };
}

// ------------------------------------------------------------------ workbook
function build({ title, tasks, today, header = null }) {
  const st = Styles();
  const S = {
    title: st.xf({ bold: true, size: 14 }),
    sub: st.xf({ size: 9, color: "FF6B7385" }),
    head: st.xf({ bold: true, color: "FFFFFFFF", bg: "FF1F2A44", h: "left" }),
    headC: st.xf({ bold: true, color: "FFFFFFFF", bg: "FF1F2A44", h: "center" }),
    date: st.xf({ numFmt: 14, h: "left" }),
    dateB: st.xf({ numFmt: 14, h: "left", bold: true }),
    pct: st.xf({ numFmt: 9 }),
    pctB: st.xf({ numFmt: 9, bold: true }),
    num: st.xf({ h: "center" }),
    plain: 0,
    wrap: st.xf({ wrap: true }),
  };
  const nameStyle = (depth, bold) => st.xf({ indent: Math.min(depth, 8), bold });
  const STATUS = {
    "Complete": st.xf({ bold: true, color: "FF0F7A5C", bg: "FFDCF3EA", h: "center" }),
    "On Track": st.xf({ bold: true, color: "FF2F5BE0", bg: "FFE3EBFF", h: "center" }),
    "Off Track": st.xf({ bold: true, color: "FFC22F47", bg: "FFFDE2E6", h: "center" }),
    "Not Required": st.xf({ bold: true, color: "FF6B7385", bg: "FFECEEF3", h: "center" }),
  };
  const riskStyle = st.xf({ wrap: true, color: "FFB45309" });

  // ---- Sheet 0: Project (the project header)
  const pj = Sheet(), H0 = header || {};
  const label = st.xf({ bold: true, color: "FF6B7385" });
  const big = st.xf({ bold: true, size: 12 });
  pj.text(0, 0, title || "Untitled", S.title);
  pj.text(0, 1, `Exported from Ghant on ${new Date().toLocaleString()}`, S.sub);
  const info = [
    ["Project Name", () => pj.text(1, 3, H0.projectName || title || "", big)],
    ["SKU", () => pj.text(1, 4, H0.sku || "")],
    ["Launch Date", () => H0.launch != null ? pj.num(1, 5, serial(H0.launch), st.xf({ numFmt: 15, h: "left", bold: true })) : null],
    ["Confirmed Channels", () => pj.text(1, 6, (H0.channels || []).join(", "), S.wrap)],
    ["Last Update", () => H0.updated != null ? pj.num(1, 7, serial(H0.updated), st.xf({ numFmt: 15, h: "left" })) : null],
    ["Description", () => pj.text(1, 8, H0.description || "", S.wrap)],
  ];
  info.forEach(([lbl, put], i) => { pj.text(0, 3 + i, lbl, label); put(); });
  const n = tasks.filter(k => !k.group), cnt = st => n.filter(k => k.status === st).length;
  pj.text(0, 10, "Tasks", label); pj.text(1, 10, `${n.length} tasks: ${cnt("Complete")} complete, ${cnt("On Track")} on track, ${cnt("Off Track")} off track, ${cnt("Not Required")} not required`);
  const risks = tasks.filter(k => k.risk).length;
  pj.text(0, 11, "Open risks", label); pj.text(1, 11, risks ? `${risks} task${risks === 1 ? "" : "s"} with a risk or blocker (see the Tasks sheet)` : "None recorded");
  let pr = 12;
  if (H0.calendar) { pj.text(0, pr, "Work calendar", label); pj.text(1, pr++, H0.calendar); }
  if (H0.baseline) {
    pj.text(0, pr, "Compared with", label); pj.text(1, pr++, `Baseline ${H0.baseline}`);
    const late = tasks.filter(k => !k.group && k.base && k.base.slip > 0).length, early = tasks.filter(k => !k.group && k.base && k.base.slip < 0).length;
    pj.text(0, pr, "Slip", label); pj.text(1, pr++, `${late} task${late === 1 ? "" : "s"} finishing later than baselined, ${early} earlier`);
  }
  if (H0.critical) { pj.text(0, pr, "Critical path", label); pj.text(1, pr++, H0.critical); }
  const sheet0 = pj.toXml({ widths: [22, 90], heights: { 8: H0.description && H0.description.length > 90 ? 15 * Math.min(8, Math.ceil(H0.description.length / 90)) : 0 } });

  // ---- Sheet 1: Tasks
  const t = Sheet();
  const exported = new Date().toLocaleString();
  t.text(0, 0, title || "Untitled", S.title);
  t.text(0, 1, `Exported from Ghant on ${exported}`, S.sub);
  const hasBase = tasks.some(k => k.base !== undefined), hasCrit = tasks.some(k => k.critical !== undefined);
  const H = ["Stage Gate", "#", "Task", "Owner", "Function", "Status", "Start", "End", "Days", "Progress", "Milestone", "Group", "Dependencies #", "Risk / Blocker", "Notes",
    ...(hasBase ? ["Baseline Start", "Baseline End", "Slip (working days)"] : []), ...(hasCrit ? ["Critical path"] : [])];
  const centered = new Set([0, 1, 5, 8, 9, 10, 11, 12]);
  const gateStyle = st.xf({ bold: true, h: "center", color: "FF3C4A66", bg: "FFE8ECF4" });
  const slipLate = st.xf({ bold: true, h: "center", color: "FFC22F47" }), slipEarly = st.xf({ bold: true, h: "center", color: "FF0F7A5C" });
  const critStyle = st.xf({ bold: true, h: "center", color: "FFE8590C" });
  H.forEach((h, i) => t.text(i, 3, h, centered.has(i) ? S.headC : S.head));
  tasks.forEach((k, i) => {
    const r = 4 + i, b = !!k.group;
    t.text(0, r, k.gate || "", k.gate ? gateStyle : S.num);
    t.num(1, r, k.num, S.num);
    t.text(2, r, k.name, nameStyle(k.depth, b));
    t.text(3, r, k.owner);
    t.text(4, r, k.func);
    t.text(5, r, k.status || "", STATUS[k.status] || S.num);
    t.num(6, r, serial(k.start), b ? S.dateB : S.date);
    t.num(7, r, serial(k.end), b ? S.dateB : S.date);
    t.num(8, r, k.milestone ? 0 : k.days, S.num);
    t.num(9, r, k.progress / 100, b ? S.pctB : S.pct);
    t.text(10, r, k.milestone ? "Yes" : "", S.num);
    t.text(11, r, k.group ? "Yes" : "", S.num);
    t.text(12, r, k.deps, S.num);
    t.text(13, r, k.risk, riskStyle);
    t.text(14, r, k.notes, S.wrap);
    let cx = 15;
    if (hasBase) {
      const B = k.base || {};
      if (B.start != null) t.num(cx, r, serial(B.start), S.date); cx++;
      if (B.end != null) t.num(cx, r, serial(B.end), S.date); cx++;
      if (B.slip == null) t.text(cx, r, "new", S.num); else t.num(cx, r, B.slip, B.slip > 0 ? slipLate : B.slip < 0 ? slipEarly : S.num); cx++;
    }
    if (hasCrit) { t.text(cx, r, k.critical ? "Yes" : "", k.critical ? critStyle : S.num); cx++; }
  });
  const last = 4 + Math.max(tasks.length, 1) - 1;
  const lastCol = col(H.length - 1);
  const sheet1 = t.toXml({ widths: [12, 5, 42, 16, 16, 14, 12, 12, 7, 10, 10, 8, 13, 40, 40, ...(hasBase ? [13, 13, 12] : []), ...(hasCrit ? [11] : [])], freeze: { r: 4 }, filter: `A4:${lastCol}${last + 1}` });

  // ---- Sheet 2: Gantt timeline
  const g = Sheet();
  const LD = H0.launch ?? null;
  let a = Math.min(...tasks.map(k => k.start), today, LD ?? Infinity), b2 = Math.max(...tasks.map(k => k.end), today, LD ?? -Infinity);
  if (!isFinite(a)) { a = today; b2 = today + 30; }
  const weekly = b2 - a > 150;
  if (weekly) a -= (dateOf(a).getUTCDay() + 6) % 7;          // start on a Monday
  const step = weekly ? 7 : 1;
  const ncols = Math.ceil((b2 - a + 1) / step);
  const X = 3;                                               // A = stage gate, B = task, C = status, timeline from D
  g.text(0, 0, `${title || "Untitled"}: timeline`, S.title);
  g.text(0, 1, (weekly ? "One column per week" : "One column per day") + (LD != null ? " · launch date marked in amber" : ""), S.sub);
  g.text(0, 3, "Stage Gate", S.headC);
  g.text(1, 3, "Task", S.head);
  g.text(2, 3, "Status", S.headC);
  const headDay = st.xf({ size: 8, color: "FF6B7385", h: "center" });
  const headToday = st.xf({ size: 8, bold: true, color: "FFFFFFFF", bg: "FFD9485F", h: "center" });
  const headLaunch = st.xf({ size: 8, bold: true, color: "FF1D2433", bg: "FFE0A100", h: "center" });
  const launchCell = st.xf({ bg: "FFFFF3CD", grid: true });
  const monthHead = st.xf({ bold: true, size: 10 });
  const weekend = st.xf({ bg: "FFF3F4F8", grid: true });
  const empty = st.xf({ grid: true });
  // month labels: one merged cell per month, labelled only when there's room for the text
  const segs = [];
  for (let i = 0; i < ncols; i++) {
    const dt = dateOf(a + i * step), m = dt.getUTCMonth() + dt.getUTCFullYear() * 12;
    if (!segs.length || segs[segs.length - 1].m !== m) segs.push({ m, start: i, end: i, dt });
    else segs[segs.length - 1].end = i;
  }
  for (const sg of segs) {
    const cells = sg.end - sg.start + 1, label = `${MONTHS[sg.dt.getUTCMonth()]} ${sg.dt.getUTCFullYear()}`;
    const room = cells * (weekly ? 4.5 : 3);
    g.text(X + sg.start, 2, room >= 9 ? label : room >= 4.5 ? MONTHS[sg.dt.getUTCMonth()] : "", monthHead);
    g.merge(X + sg.start, 2, X + sg.end, 2);
  }
  for (let i = 0; i < ncols; i++) {
    const d0 = a + i * step, dt = dateOf(d0);
    const isToday = today >= d0 && today < d0 + step, isLaunch = LD != null && LD >= d0 && LD < d0 + step;
    g.text(X + i, 3, String(dt.getUTCDate()), isLaunch ? headLaunch : isToday ? headToday : headDay);
  }
  const barStyle = {}, msStyle = {};
  tasks.forEach((k, i) => {
    const r = 4 + i;
    g.text(0, r, k.gate || "", k.gate ? gateStyle : S.num);
    g.text(1, r, k.risk ? `⚠ ${k.name}` : k.name, nameStyle(k.depth, !!k.group));
    g.text(2, r, k.status || "", STATUS[k.status] || S.num);
    const color = argb(k.color);
    barStyle[color] ??= st.xf({ bg: color, grid: true });
    msStyle[color] ??= st.xf({ bg: color, grid: true, bold: true, color: "FFFFFFFF", h: "center" });
    for (let c = 0; c < ncols; c++) {
      const d0 = a + c * step, d1 = d0 + step - 1;
      const on = k.milestone ? (k.start >= d0 && k.start <= d1) : (k.start <= d1 && k.end >= d0);
      const wk = !weekly && [0, 6].includes(dateOf(d0).getUTCDay());
      if (on && k.milestone) g.text(X + c, r, "◆", msStyle[color]);
      else g.blank(X + c, r, on ? barStyle[color] : (LD != null && LD >= d0 && LD <= d1) ? launchCell : wk ? weekend : empty);
    }
  });
  const sheet2 = g.toXml({ widths: [11, 34, 13, ...Array(ncols).fill(weekly ? 4.5 : 3)], freeze: { c: 3, r: 4 } });

  const enc = new TextEncoder();
  const f = (name, s) => ({ name, data: enc.encode(s) });
  const safeTitle = xml(String(title || "Ghant chart").slice(0, 200));
  return zip([
    f("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet0.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
</Types>`),
    f("_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
</Relationships>`),
    f("docProps/core.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<dc:title>${safeTitle}</dc:title><dc:creator>Ghant</dc:creator>
<dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().slice(0, 19)}Z</dcterms:created>
</cp:coreProperties>`),
    f("xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<bookViews><workbookView/></bookViews>
<sheets><sheet name="Project" sheetId="3" r:id="rId4"/><sheet name="Tasks" sheetId="1" r:id="rId1"/><sheet name="Gantt" sheetId="2" r:id="rId2"/></sheets>
<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="1" hidden="1">Tasks!$A$4:$${col(Math.max(14, (tasks.some(k => k.base !== undefined) ? 17 : 14) + (tasks.some(k => k.critical !== undefined) ? 1 : 0)))}$${last + 1}</definedName></definedNames>
</workbook>`),
    f("xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
<Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet0.xml"/>
</Relationships>`),
    f("xl/styles.xml", st.toXml()),
    f("xl/worksheets/sheet0.xml", sheet0),
    f("xl/worksheets/sheet1.xml", sheet1),
    f("xl/worksheets/sheet2.xml", sheet2),
  ]);
}

window.GhantXlsx = { build };
})();
