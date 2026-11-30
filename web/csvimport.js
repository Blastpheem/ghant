/* Ghant CSV import: turns a spreadsheet (saved as CSV) into Ghant tasks.
 *
 *   GhantCSV.read(text)                  -> { headers, rows, headerRow, delimiter }
 *   GhantCSV.guess(headers)              -> { field: columnIndex | -1 }
 *   GhantCSV.detectDateFormat(rows, map) -> "mdy" | "dmy"
 *   GhantCSV.toTasks(rows, map, opts)    -> { tasks, warnings, skipped }
 *   GhantCSV.template()                  -> CSV text with headers + example rows
 *
 * Understands Ghant's own CSV export, plus common layouts from Excel, Smartsheet,
 * MS Project, Google Sheets etc. Nothing leaves the computer.
 */
(() => {
"use strict";

// ------------------------------------------------------------------ fields Ghant understands
const FIELDS = [
  // key, label, header names that mean this field (compared after lower-casing & stripping punctuation)
  ["name", "Task name", ["task", "task name", "name", "activity", "activity name", "title", "item", "deliverable", "work item", "task description", "summary"]],
  ["start", "Start", ["start", "start date", "begin", "begin date", "planned start", "baseline start", "from", "starts", "start on"]],
  ["end", "End", ["end", "end date", "finish", "finish date", "due", "due date", "planned finish", "baseline finish", "deadline", "to", "ends", "target date", "completion date"]],
  ["days", "Days", ["days", "duration", "duration days", "length", "work days", "workdays"]],
  ["owner", "Owner", ["owner", "assigned to", "assignee", "assigned", "resource", "resources", "resource names", "responsible", "person", "lead", "who"]],
  ["func", "Function", ["function", "team", "department", "dept", "workstream", "work stream", "functional area", "area", "org", "organization", "stream"]],
  ["gate", "Stage Gate", ["stage gate", "gate", "stage", "phase gate", "stage gate phase", "gate phase", "sg"]],
  ["status", "Status", ["status", "state", "rag", "rag status", "health", "task status"]],
  ["progress", "Progress %", ["progress", "progress %", "% complete", "percent complete", "complete %", "% done", "percent done", "pct complete", "completion", "% completed"]],
  ["risk", "Risk / Blocker", ["risk", "risks", "blocker", "blockers", "risk / blocker", "risk blocker", "risks / blockers", "issue", "issues", "risks and issues", "impediment", "impediments"]],
  ["notes", "Notes", ["notes", "note", "comments", "comment", "description", "details", "remarks"]],
  ["deps", "Dependencies", ["dependencies", "dependencies #", "dependency", "depends on", "depends on #", "predecessors", "predecessor", "prerequisites", "prerequisite", "blocked by", "after"]],
  ["parent", "Parent", ["parent", "parent #", "parent id", "parent task", "parent row", "summary task"]],
  ["wbs", "WBS / outline", ["wbs", "outline", "outline number", "wbs code", "level", "outline level"]],
  ["id", "Row # / ID", ["#", "id", "task id", "no", "no.", "number", "row", "ref", "task #", "task no", "unique id", "item #"]],
  ["milestone", "Milestone", ["milestone", "is milestone", "milestone?", "type"]],
  ["group", "Group", ["group", "summary task?", "is group", "is summary", "phase?"]],
  ["color", "Color", ["color", "colour", "bar color"]],
];
const norm = s => String(s ?? "").toLowerCase().replace(/ /g, " ").replace(/[^a-z0-9%#?]+/g, " ").trim();
const SYN = FIELDS.map(([k, , names]) => [k, names.map(norm)]);

// ------------------------------------------------------------------ CSV parsing
function sniffDelimiter(text) {
  const line = text.split(/\r?\n/).find(l => l.trim()) || "";
  let best = ",", bestN = -1;
  for (const d of [",", ";", "\t", "|"]) {
    let n = 0, q = false;
    for (const ch of line) { if (ch === '"') q = !q; else if (ch === d && !q) n++; }
    if (n > bestN) { best = d; bestN = n; }
  }
  return best;
}
function parseCSV(text, delim) {
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else if (ch === '"' && cell === "") q = true;
    else if (ch === delim) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
function read(text) {
  text = String(text || "").replace(/^﻿/, "");
  const delimiter = sniffDelimiter(text);
  const all = parseCSV(text, delimiter).map(r => r.map(c => c.replace(/\u00a0/g, " "))).filter(r => r.some(c => String(c).trim() !== ""));
  if (!all.length) return { headers: [], rows: [], pre: [], headerRow: 0, delimiter };
  // the header row is the first of the top 15 rows that names a task column (skips title rows)
  let headerRow = 0;
  for (let i = 0; i < Math.min(15, all.length); i++) {
    const cells = all[i].map(norm);
    if (cells.some(c => SYN[0][1].includes(c)) && cells.filter(Boolean).length >= 2) { headerRow = i; break; }
  }
  const width = Math.max(...all.map(r => r.length));
  const headers = Array.from({ length: width }, (_, i) => String(all[headerRow][i] ?? "").trim() || `Column ${i + 1}`);
  const rows = all.slice(headerRow + 1).map(r => Array.from({ length: width }, (_, i) => String(r[i] ?? "").replace(/\s+$/, "")));
  const pre = all.slice(0, headerRow).map(r => r.map(c => String(c).trim()));
  return { headers, rows, pre, headerRow, delimiter };
}

// ------------------------------------------------------------------ column guessing
function guess(headers) {
  const h = headers.map(norm), map = {}, used = new Set();
  for (const [key, names] of SYN) {                      // exact names first
    const i = h.findIndex((x, j) => !used.has(j) && names.includes(x));
    map[key] = i; if (i >= 0) used.add(i);
  }
  for (const [key, names] of SYN) {                      // then "contains" (e.g. "Task Owner", "Start Date (planned)")
    if (map[key] >= 0 || ["id", "group", "to"].includes(key)) continue;
    const i = h.findIndex((x, j) => !used.has(j) && names.some(n => n.length > 3 && x.includes(n)));
    map[key] = i; if (i >= 0) used.add(i);
  }
  if (map.name < 0) {                                    // fall back to the first mostly-text column
    const i = h.findIndex((_, j) => !used.has(j));
    map.name = i;
  }
  return map;
}

// ------------------------------------------------------------------ value parsing
const MON = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
const pad = n => String(n).padStart(2, "0");
const ymd = (y, m, d) => {                                // m is 1-based; validates the date
  if (y < 100) y += 2000;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d || y < 1900 || y > 2200) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
};
function parseDate(v, fmt) {
  v = String(v || "").trim().replace(/^(mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)[a-z]*[,.]?\s+/i, "");
  if (!v) return null;
  let m;
  if ((m = v.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/))) return ymd(+m[1], +m[2], +m[3]);           // 2026-12-04
  if ((m = v.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?:\s|$|T)/)) || (m = v.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/))) {
    const [a, b, y] = [+m[1], +m[2], +m[3]];
    return fmt === "dmy" ? ymd(y, b, a) : ymd(y, a, b);                                                  // 12/4/2026
  }
  if (/^\d{5}(\.\d+)?$/.test(v)) {                                                                       // Excel serial 46360
    const n = Math.floor(+v); if (n > 20000 && n < 80000) { const d = new Date((n - 25569) * 864e5);
      return ymd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()); }
  }
  const t = v.toLowerCase().replace(/^(mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)[a-z]*[,.]?\s+/, "").replace(/(\d)(st|nd|rd|th)\b/g, "$1");
  const mon = w => { const k = MON[w.slice(0, 4)]; return k !== undefined ? k : MON[w.slice(0, 3)]; };
  if ((m = t.match(/^([a-z]{3,9})\.?[\s-]+(\d{1,2}),?[\s-]+(\d{2,4})/)) && mon(m[1]) !== undefined)   // Dec 4, 2026
    return ymd(+m[3], mon(m[1]) + 1, +m[2]);
  if ((m = t.match(/^(\d{1,2})[\s-]+([a-z]{3,9})\.?,?[\s-]+(\d{2,4})/)) && mon(m[2]) !== undefined)   // 4-Dec-2026
    return ymd(+m[3], mon(m[2]) + 1, +m[1]);
  return null;
}
function detectDateFormat(rows, map) {
  let mdy = 0, dmy = 0;
  for (const r of rows) for (const k of ["start", "end"]) {
    const m = map[k] >= 0 && String(r[map[k]] || "").match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
    if (!m) continue;
    if (+m[1] > 12) dmy++;
    if (+m[2] > 12) mdy++;
  }
  return dmy > mdy ? "dmy" : "mdy";
}
function parseStatus(v, progress) {
  const s = norm(v);
  if (!s) return progress >= 100 ? "Complete" : "On Track";
  if (/^(complete|completed|done|finished|closed|delivered|100 ?%?)$/.test(s) || /\bcomplete/.test(s)) return "Complete";
  if (/not required|n a$|^na$|cancel|descop|not needed|dropped|removed|skip|wont do|won t do|obsolete/.test(s)) return "Not Required";
  if (/off track|behind|late|delay|overdue|blocked|at risk|red|amber|yellow|issue|slipp|stuck|critical/.test(s)) return "Off Track";
  return "On Track";                                     // on track, in progress, green, not started, open...
}
function parsePercent(v) {
  const s = String(v || "").replace(/[%\s]/g, "").replace(",", ".");
  if (s === "") return null;
  let n = Number(s);
  if (!isFinite(n)) return null;
  if (n > 0 && n <= 1 && !String(v).includes("%") && s.includes(".")) n *= 100;   // 0.8 -> 80
  return Math.max(0, Math.min(100, Math.round(n)));
}
const GATES = ["R0", "R1", "R2", "R3", "D1", "D2", "D3", "Post-Launch"];
function parseGate(v) {
  const s = String(v || "").trim().toUpperCase().replace(/\s+/g, " ");
  if (!s) return "";
  if (/^POST[\s-]?LAUNCH|^PL$/.test(s)) return "Post-Launch";
  const m = s.match(/^([RD])\s*-?\s*([0-3])$/);
  if (m && GATES.includes(m[1] + m[2])) return m[1] + m[2];
  return String(v).trim().slice(0, 24);              // a gate outside the standard eight: keep it as written
}
const truthy = v => /^(y|yes|true|1|x|✓|✔|milestone|summary|group|phase)$/i.test(String(v || "").trim());
// "3", "3FS+2 days", "4SS", "5SS-1d", "Design FS+3" -> { ref, type, lag (working days), note }
const listRefs = v => {
  const s = String(v || "").replace(/\s*([+-])\s*(\d+(?:\.\d+)?)\s*(e?days?|e?d|wks?|w|hrs?|h|mins?)\b/gi, "$1$2$3");
  return (/[,;]/.test(s) ? s.split(/[,;]+/) : s.split(/\s+/)).map(x => x.trim()).filter(Boolean).map(tok => {
    const m = tok.match(/^(.*?\S)\s*(fs|ss|ff|sf)?(?:([+-])(\d+(?:\.\d+)?)(e?days?|e?d|wks?|w|hrs?|h|mins?)?)?$/i);
    if (!m || (!m[2] && !m[3])) return { ref: tok, type: "FS", lag: 0 };
    let lag = m[3] ? Number(m[4]) * (m[3] === "-" ? -1 : 1) : 0;
    const unit = (m[5] || "d").toLowerCase();
    if (/^w/.test(unit)) lag *= 5; else if (/^(h|m)/.test(unit)) lag = lag / (unit[0] === "h" ? 8 : 480);
    const T = (m[2] || "FS").toUpperCase();
    return { ref: m[1], type: T === "SS" ? "SS" : "FS", lag: Math.round(lag), note: T === "FF" || T === "SF" ? T : "" };
  });
};

// ------------------------------------------------------------------ rows -> tasks
const COLORS = ["#4f7cff", "#0ea5b7", "#16a37f", "#65a30d", "#e0a100", "#f97316", "#d9485f", "#db2777", "#8b5cf6", "#4f46e5", "#92400e", "#64748b"];
function toTasks(rows, map, { dateFormat = "mdy", today, endFromDays, startFromDays } = {}) {
  const get = (r, k) => (map[k] >= 0 ? String(r[map[k]] ?? "").trim() : "");
  const warnings = [], skipped = [], tasks = [];
  const todayStr = today || new Date().toISOString().slice(0, 10);
  const dnum = s => Math.round(Date.parse(s + "T00:00:00Z") / 864e5);
  const dstr = n => new Date(n * 864e5).toISOString().slice(0, 10);
  const funcColor = {};
  let colorIdx = 0, uid = 0;
  const idSeed = Date.now().toString(36);
  const refs = new Map();            // "#"/ID value, WBS code, row number, name -> task id

  rows.forEach((r, i) => {
    const line = i + 1;              // row number within the data (shown to the user)
    const rawName = map.name >= 0 ? String(r[map.name] ?? "") : "";
    const name = rawName.trim();
    if (!name) { skipped.push(line); return; }
    const progress0 = parsePercent(get(r, "progress"));
    let start = parseDate(get(r, "start"), dateFormat), end = parseDate(get(r, "end"), dateFormat);
    const daysRaw = get(r, "days").match(/-?\d+(\.\d+)?/);
    const days = daysRaw ? Math.max(0, Math.round(+daysRaw[0])) : null;
    if (get(r, "start") && !start) warnings.push(`Row ${line} (“${name}”): couldn't read the start date “${get(r, "start")}”`);
    if (get(r, "end") && !end) warnings.push(`Row ${line} (“${name}”): couldn't read the end date “${get(r, "end")}”`);
    if (start && !end && days != null) end = endFromDays ? endFromDays(start, Math.max(1, days)) : dstr(dnum(start) + Math.max(0, days - 1));
    if (!start && end && days != null) start = startFromDays ? startFromDays(end, Math.max(1, days)) : dstr(dnum(end) - Math.max(0, days - 1));
    if (!start && end) start = end;
    if (start && !end) end = start;
    if (!start) { start = end = todayStr; warnings.push(`Row ${line} (“${name}”): no dates, so it was placed on today`); }
    if (dnum(end) < dnum(start)) { warnings.push(`Row ${line} (“${name}”): end was before start, so they were swapped`); [start, end] = [end, start]; }
    const typeVal = get(r, "milestone");
    const milestone = truthy(typeVal) || /milestone/i.test(typeVal) || (days === 0 && map.days >= 0);
    const status = parseStatus(get(r, "status"), progress0 ?? 0);
    const progress = progress0 ?? (status === "Complete" ? 100 : 0);
    const func = get(r, "func");
    let color = get(r, "color");
    if (!/^#[0-9a-f]{6}$/i.test(color)) {
      const key = func || "";
      color = funcColor[key] ??= COLORS[colorIdx++ % COLORS.length];   // one colour per team
    }
    const t = {
      id: `c${idSeed}${(uid++).toString(36)}`, name, start, end: milestone ? start : end,
      progress, color, deps: [], parent: null, owner: get(r, "owner"), func, status,
      risk: get(r, "risk"), notes: get(r, "notes"), gate: parseGate(get(r, "gate")), milestone, group: truthy(get(r, "group")),
      _line: line, _indent: rawName.length - rawName.trimStart().length,
      _id: get(r, "id"), _wbs: get(r, "wbs"), _parent: get(r, "parent"), _deps: get(r, "deps"),
    };
    tasks.push(t);
    if (t._id) refs.set("id:" + t._id.toLowerCase(), t.id);
    if (t._wbs) refs.set("wbs:" + t._wbs.replace(/\.0+$/, ""), t.id);
    refs.set("row:" + line, t.id);
    if (!refs.has("name:" + name.toLowerCase())) refs.set("name:" + name.toLowerCase(), t.id);
  });

  // a reference in the Parent / Dependencies columns can be an ID/#, a row number or a task name
  const resolve = ref => {
    const k = String(ref).trim().toLowerCase().replace(/(fs|ss|ff|sf)([+-]\d+\s*\w*)?$/i, "");  // MS Project "3FS+2d" -> "3"
    return refs.get("id:" + k) ?? refs.get("wbs:" + k) ?? (map.id < 0 ? refs.get("row:" + k) : undefined) ?? refs.get("name:" + k);
  };
  const byId = new Map(tasks.map(t => [t.id, t]));
  const hasWbs = tasks.some(t => /^\d+(\.\d+)+$/.test(t._wbs)), hasParent = tasks.some(t => t._parent);
  const indents = [...new Set(tasks.map(t => t._indent))].sort((a, b) => a - b);
  const stack = [];
  for (const t of tasks) {
    if (hasParent && t._parent) {
      const p = resolve(t._parent);
      if (p && p !== t.id) t.parent = p; else warnings.push(`Row ${t._line} (“${t.name}”): parent “${t._parent}” wasn't found`);
    } else if (hasWbs && /\./.test(t._wbs)) {
      const p = refs.get("wbs:" + t._wbs.replace(/\.\d+$/, ""));
      if (p && p !== t.id) t.parent = p;
    } else if (!hasParent && !hasWbs && indents.length > 1) {   // names indented with spaces
      const lvl = indents.indexOf(t._indent);
      while (stack.length && stack[stack.length - 1].lvl >= lvl) stack.pop();
      if (stack.length) t.parent = stack[stack.length - 1].id;
      stack.push({ lvl, id: t.id });
    }
    if (t._deps) {
      t.depMeta = {};
      for (const L of listRefs(t._deps)) {
        const d = resolve(L.ref);
        if (d && d !== t.id && !t.deps.includes(d)) {
          t.deps.push(d);
          if (L.type === "SS" || L.lag) t.depMeta[d] = { type: L.type, lag: L.lag };
          if (L.note) warnings.push(`Row ${t._line} (“${t.name}”): link “${L.ref}${L.note}” was read as “after it finishes”`);
        } else if (!d) warnings.push(`Row ${t._line} (“${t.name}”): dependency “${L.ref}” wasn't found`);
      }
    }
  }
  // break any parent loops, mark tasks with sub-tasks as groups
  for (const t of tasks) {
    const seen = new Set([t.id]); let p = t.parent;
    while (p) { if (seen.has(p)) { t.parent = null; break; } seen.add(p); p = byId.get(p)?.parent; }
  }
  for (const t of tasks) if (t.parent) { const p = byId.get(t.parent); p.group = true; p.milestone = false; }
  // keep sub-tasks directly under their parent
  const ordered = [], placed = new Set();
  const kids = id => tasks.filter(t => t.parent === id);
  const place = t => { if (placed.has(t.id)) return; placed.add(t.id); ordered.push(t); kids(t.id).forEach(place); };
  tasks.filter(t => !t.parent).forEach(place);
  tasks.forEach(place);
  for (const t of ordered) for (const k of Object.keys(t)) if (k.startsWith("_")) delete t[k];
  return { tasks: ordered, warnings, skipped };
}

// "Project Name, Kitchen launch" style lines above the task table -> project header
const HEADER_LINES = {
  projectName: ["project name", "project", "program", "program name", "product", "product name"],
  sku: ["sku", "sku #", "sku number", "model", "model number", "item number", "part number"],
  launchDate: ["launch date", "launch", "go live", "go live date", "release date", "ship date", "on shelf date"],
  channels: ["confirmed channels", "channels", "channel", "sales channels", "retailers", "customers", "accounts"],
  lastUpdate: ["last update", "last updated", "updated", "status date", "as of", "report date"],
  description: ["description", "project description", "summary", "overview", "scope"],
};
function readHeader(pre, dateFormat = "mdy") {
  const out = {};
  for (const r of pre || []) {
    const cells = r.filter(c => String(c).trim() !== "");
    if (cells.length < 2) continue;
    const key = norm(String(cells[0]).replace(/:$/, ""));
    const field = Object.keys(HEADER_LINES).find(k => HEADER_LINES[k].includes(key));
    if (!field || out[field] !== undefined) continue;
    const val = cells.slice(1).join(", ").trim();
    if (field === "launchDate" || field === "lastUpdate") { const d = parseDate(val, dateFormat); if (d) out[field] = d; }
    else if (field === "channels") out.channels = val.split(/[;,]/).map(x => x.trim()).filter(Boolean);
    else out[field] = val;
  }
  return out;
}

function template() {
  const rows = [
    ["Project Name", "Spring 2027 blender launch"],
    ["SKU", "BL-4400-US"],
    ["Launch Date", "1/15/2027"],
    ["Confirmed Channels", "Amazon; Target; Direct-to-consumer website"],
    ["Description", "New 1,400 W blender for the US market. These lines above the table are optional."],
    [],
    ["Stage Gate", "#", "Task", "Owner", "Function", "Status", "Start", "End", "Days", "Progress %", "Milestone", "Parent #", "Dependencies", "Risk / Blocker", "Notes"],
    ["R0", "1", "Planning", "", "PMO", "", "12/1/2026", "12/5/2026", "", "", "", "", "", "", "Phase: has sub-tasks below"],
    ["R0", "2", "Gather requirements", "Alex", "Product", "Complete", "12/1/2026", "12/3/2026", "3", "100", "", "1", "", "", ""],
    ["R1", "3", "Scope sign-off", "Alex", "Product", "On Track", "12/5/2026", "", "", "", "Yes", "1", "2", "", "Milestone: leave End blank"],
    ["D1", "4", "Design", "Sam", "Design", "On Track", "12/8/2026", "12/11/2026", "4", "50", "", "", "3", "", ""],
    ["D2", "5", "Build", "Jo", "Engineering", "Off Track", "12/14/2026", "", "10", "10", "", "", "4", "Waiting on API access", "End is worked out from Days"],
    ["Post-Launch", "6", "Launch", "Alex", "PMO", "Not Required", "12/28/2026", "", "", "", "Yes", "", "5", "", ""],
  ];
  const q = v => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return rows.map(r => r.map(q).join(",")).join("\r\n") + "\r\n";
}

window.GhantCSV = { FIELDS: FIELDS.map(([key, label]) => ({ key, label })), read, guess, detectDateFormat, toTasks, template, parseDate, parseStatus, readHeader };
})();
