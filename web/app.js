/* Ghant - local Gantt chart editor. No external dependencies. */
(() => {
"use strict";

// ---------------------------------------------------------------- utilities
const $ = (s, el = document) => el.querySelector(s);
const store = window.GhantStore;
const DAY = 864e5;
const ZOOM = { day: 30, week: 14, month: 4 };            // px per day
const ROW = 32;
const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const STATUSES = ["On Track", "Off Track", "Complete", "Not Required"];
const GATES = ["R0", "R1", "R2", "R3", "D1", "D2", "D3", "Post-Launch"];
const canonGate = v => { const s = String(v || "").trim().slice(0, 24);
  return GATES.find(g => g.toLowerCase() === s.toLowerCase()) || s; };
const STATUS_CLASS = { "Complete": "complete", "On Track": "ontrack", "Off Track": "offtrack", "Not Required": "notreq" };
const SWATCHES = [
  ["#4f7cff", "Blue"], ["#0ea5b7", "Teal"], ["#16a37f", "Green"], ["#65a30d", "Lime"],
  ["#e0a100", "Amber"], ["#f97316", "Orange"], ["#d9485f", "Red"], ["#db2777", "Pink"],
  ["#8b5cf6", "Purple"], ["#4f46e5", "Indigo"], ["#92400e", "Brown"], ["#64748b", "Slate"],
];
const PALETTE = SWATCHES.map(s => s[0]);

const dnum = s => { const [y,m,d] = String(s).split("-").map(Number); return Math.round(Date.UTC(y, m - 1, d) / DAY); };
const dstr = n => new Date(n * DAY).toISOString().slice(0, 10);
const todayN = () => { const t = new Date(); return Math.round(Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) / DAY); };
const dow = n => new Date(n * DAY).getUTCDay();          // 0 = Sun
const fmtShort = s => { const d = new Date(dnum(s) * DAY); return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`; };
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
const uid = () => "t" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------------------------------------------------------------- work calendar
// Durations, dragging, auto-scheduling and slip all count WORKING days:
// the project's working weekdays, minus its holidays. (Can be switched to calendar days.)
const DEFAULT_CAL = { useWorkdays: true, workdays: [1, 2, 3, 4, 5], holidays: [] };
let holCacheFor = null, holCache = new Set();
const cal = () => S.project.calendar || DEFAULT_CAL;
function holidaySet() {
  const h = cal().holidays;
  if (holCacheFor !== h) { holCacheFor = h; holCache = new Set(h.map(x => dnum(x.date))); }
  return holCache;
}
function isWork(n) {
  const c = cal();
  if (!c.useWorkdays || !c.workdays.length) return true;
  return c.workdays.includes(dow(n)) && !holidaySet().has(n);
}
function nextWork(n) { for (let i = 0; i < 3700 && !isWork(n); i++) n++; return n; }
function prevWork(n) { for (let i = 0; i < 3700 && !isWork(n); i++) n--; return n; }
function addWork(n, k) {                 // move k working days from working day n (k may be negative)
  let x = n, c = Math.abs(k);
  const dir = k < 0 ? -1 : 1;
  for (let i = 0; c > 0 && i < 40000; i++) { x += dir; if (isWork(x)) c--; }
  return x;
}
function workDur(s, e) {                 // working days in [s, e]
  if (!cal().useWorkdays) return e - s + 1;
  let n = 0; for (let d = s; d <= e && d - s < 40000; d++) if (isWork(d)) n++;
  return n;
}
const endFromDur = (s, d) => addWork(nextWork(s), Math.max(1, d) - 1);
const startFromDur = (e, d) => addWork(prevWork(e), -(Math.max(1, d) - 1));
const durOf = t => { const [s, e] = span(t); return t.milestone ? 0 : workDur(s, e); };
function holidayName(n) { const h = cal().holidays.find(x => dnum(x.date) === n); return h ? h.name || "Holiday" : ""; }
// US federal holidays for a year (observed: Saturday -> Friday, Sunday -> Monday)
function usHolidays(y) {
  const D = (m, d) => Math.round(Date.UTC(y, m - 1, d) / DAY);
  const nth = (m, wd, k) => { let d = D(m, 1); while (dow(d) !== wd) d++; return d + 7 * (k - 1); };
  const last = (m, wd) => { let d = D(m + 1, 1) - 1; while (dow(d) !== wd) d--; return d; };
  const obs = d => dow(d) === 6 ? d - 1 : dow(d) === 0 ? d + 1 : d;
  return [
    [obs(D(1, 1)), "New Year's Day"], [nth(1, 1, 3), "Martin Luther King Jr. Day"], [nth(2, 1, 3), "Presidents' Day"],
    [last(5, 1), "Memorial Day"], [obs(D(6, 19)), "Juneteenth"], [obs(D(7, 4)), "Independence Day"],
    [nth(9, 1, 1), "Labor Day"], [nth(10, 1, 2), "Columbus / Indigenous Peoples' Day"], [obs(D(11, 11)), "Veterans Day"],
    [nth(11, 4, 4), "Thanksgiving"], [obs(D(12, 25)), "Christmas Day"],
  ].map(([n, name]) => ({ date: dstr(n), name }));
}
function normCalendar(c) {
  c = c && typeof c === "object" ? c : {};
  const wd = Array.isArray(c.workdays) ? [...new Set(c.workdays.map(Number).filter(x => x >= 0 && x <= 6))].sort() : DEFAULT_CAL.workdays;
  const hol = (Array.isArray(c.holidays) ? c.holidays : []).filter(h => h && /^\d{4}-\d{2}-\d{2}$/.test(h.date))
    .map(h => ({ date: h.date, name: String(h.name || "").slice(0, 80) }))
    .filter((h, i, a) => a.findIndex(x => x.date === h.date) === i).sort((a, b) => a.date.localeCompare(b.date));
  return { useWorkdays: c.useWorkdays !== false, workdays: wd, holidays: hol };
}
function calSummary() {
  const c = cal();
  if (!c.useWorkdays) return "Calendar days";
  const N = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const wd = c.workdays.join() === "1,2,3,4,5" ? "Mon–Fri" : c.workdays.map(d => N[d]).join(" ");
  return `${wd}${c.holidays.length ? ` · ${c.holidays.length} holiday${c.holidays.length === 1 ? "" : "s"}` : ""}`;
}


let toastTimer;
function toast(msg, err = false) {
  const t = $("#toast");
  t.textContent = msg; t.className = "toast" + (err ? " err" : ""); t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), err ? 5000 : 2600);
}

// ---------------------------------------------------------------- state
const S = {
  project: { name: null, tasks: [] },
  saved: false,          // has a file on disk
  dirty: false,
  sel: null,
  zoom: "week",
  info: null,
  undo: [], redo: [],
};
let autosaveTimer = null;

function snapshot() { return JSON.stringify(S.project.tasks); }
function commit(before) {
  if (before !== undefined && before !== snapshot()) {
    S.undo.push(before); if (S.undo.length > 150) S.undo.shift();
    S.redo = [];
  }
  if ($("#autoSched").checked) autoSchedule();
  markDirty();
  render();
}
function markDirty(stamp = true) {
  S.dirty = true; updateTitle();
  const today = dstr(todayN());
  if (stamp && S.project.header && S.project.header.lastUpdate !== today) {
    S.project.header.lastUpdate = today; renderHeader(false);
  }
  if (S.saved && S.info?.preferences?.autosave !== false) {
    clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(() => save(false, true), 1500);
  }
}
function updateTitle() {
  const nm = S.project.name || S.project.header?.projectName || "";
  $("#chartName").textContent = nm ? nm + (S.saved ? "" : " (not saved yet)") : "Untitled (not saved yet)";
  $("#dirty").hidden = !S.dirty;
  document.title = (S.dirty ? "● " : "") + (nm || "Untitled") + " — Ghant";
}
function setStatus(t) { $("#status").textContent = t; $("#status").title = t; }

// ---------------------------------------------------------------- model helpers
const byId = id => S.project.tasks.find(t => t.id === id);
const children = id => S.project.tasks.filter(t => t.parent === id);
function depth(t) { let d = 0, p = t.parent; while (p && d < 20) { d++; p = byId(p)?.parent; } return d; }
function descendants(id) {
  const out = []; const stack = [id];
  while (stack.length) { const c = children(stack.pop()); out.push(...c); stack.push(...c.map(x => x.id)); }
  return out;
}
function span(t) {                       // effective [start,end] day numbers
  if (t.group) {
    const kids = descendants(t.id).filter(k => !k.group);
    if (kids.length) return [Math.min(...kids.map(k => dnum(k.start))), Math.max(...kids.map(k => dnum(k.end)))];
  }
  const s = dnum(t.start);
  return [s, t.milestone ? s : Math.max(s, dnum(t.end))];
}
const ownerKey = o => String(o || "").trim().toLowerCase();
const UNASSIGNED = "\u0000unassigned";
function ownsTask(t, f) { return f === UNASSIGNED ? !t.group && !ownerKey(t.owner) : ownerKey(t.owner) === f; }
function visibleTasks() {
  if (narrowing()) {                        // owner tab / filters: matching tasks + the phases they sit in
    const keep = new Set(), matched = new Set();
    const q = S.filters.q.toLowerCase();
    for (const t of S.project.tasks) {
      let hit;
      if (t.group) hit = !!q && !S.ownerFilter && t.name.toLowerCase().includes(q) && !S.filters.status.size && !S.filters.func.size && !S.filters.gate.size && !S.filters.pastDue && !S.filters.critOnly;
      else hit = taskMatches(t);
      if (!hit) continue;
      matched.add(t.id); keep.add(t.id);
      if (t.group) for (const d of descendants(t.id)) { matched.add(d.id); keep.add(d.id); }
      let p = t.parent, n = 0; while (p && n++ < 20) { keep.add(p); p = byId(p)?.parent; }
    }
    S.matched = matched;
    return S.project.tasks.filter(t => keep.has(t.id));
  }
  const hidden = new Set();
  for (const t of S.project.tasks) if (t.collapsed) descendants(t.id).forEach(d => hidden.add(d.id));
  return S.project.tasks.filter(t => !hidden.has(t.id));
}
const isContextRow = t => narrowing() && !S.matched.has(t.id);
// project header: one per chart
const HEADER_KEYS = ["projectName", "sku", "launchDate", "lastUpdate", "description", "channels"];
function blankHeader() { return { projectName: "", sku: "", launchDate: "", lastUpdate: dstr(todayN()), description: "", channels: [] }; }
function normHeader(h) {
  h = { ...blankHeader(), lastUpdate: "", ...(h && typeof h === "object" ? h : {}) };
  for (const k of ["projectName", "sku", "description"]) h[k] = String(h[k] ?? "");
  for (const k of ["launchDate", "lastUpdate"]) if (!/^\d{4}-\d{2}-\d{2}$/.test(h[k])) h[k] = "";
  h.channels = (Array.isArray(h.channels) ? h.channels : String(h.channels || "").split(/[;,]/))
    .map(c => String(c).trim()).filter((c, i, a) => c && a.indexOf(c) === i);
  return h;
}
function normalize(p) {
  const tasks = Array.isArray(p.tasks) ? p.tasks : [];
  const ids = new Set();
  const today = dstr(todayN());
  for (const t of tasks) {
    if (!t.id || ids.has(t.id)) t.id = uid();
    ids.add(t.id);
    t.name = String(t.name ?? "Task");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(t.start)) t.start = today;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(t.end) || dnum(t.end) < dnum(t.start)) t.end = t.start;
    t.progress = clamp(Number(t.progress) || 0, 0, 100);
    t.color = /^#[0-9a-f]{6}$/i.test(t.color) ? t.color : PALETTE[0];
    t.deps = Array.isArray(t.deps) ? t.deps : [];
    t.depMeta = t.depMeta && typeof t.depMeta === "object" ? t.depMeta : {};  // { predId: { type: "FS" | "SS", lag } }
    t.owner = String(t.owner || ""); t.notes = String(t.notes || "");
    t.func = String(t.func || "");                   // Function / team
    t.gate = canonGate(t.gate);                                                                 // Stage Gate
    t.risk = String(t.risk || "");                   // Risk / blocker
    if (!STATUSES.includes(t.status)) t.status = t.progress >= 100 ? "Complete" : "On Track";
  }
  for (const t of tasks) {
    t.deps = t.deps.filter((d, i, a) => ids.has(d) && d !== t.id && a.indexOf(d) === i);
    const meta = {};
    for (const d of t.deps) {
      const m = t.depMeta[d];
      if (m && (m.type === "SS" || Number(m.lag))) meta[d] = { type: m.type === "SS" ? "SS" : "FS", lag: clamp(Math.round(Number(m.lag) || 0), -365, 365) };
    }
    t.depMeta = meta;
    if (t.parent && !ids.has(t.parent)) t.parent = null;
  }
  const L = p.lists && typeof p.lists === "object" ? p.lists : {};
  const uniqList = a => (Array.isArray(a) ? a : []).map(x => String(x).trim()).filter((x, i, arr) => x && arr.findIndex(y => y.toLowerCase() === x.toLowerCase()) === i);
  return { ...p, tasks, header: normHeader(p.header), calendar: normCalendar(p.calendar),
    baselines: normBaselines(p.baselines), baselineId: p.baselineId || null, lists: { owners: uniqList(L.owners), funcs: uniqList(L.funcs), gates: uniqList(L.gates).filter(g => !GATES.includes(canonGate(g))) } };
}
const linkOf = (t, predId) => t.depMeta?.[predId] || { type: "FS", lag: 0 };
const lagLabel = m => (m.type === "SS" ? "start together" : "") + (m.lag ? `${m.type === "SS" ? " " : ""}${m.lag > 0 ? "+" : "−"}${Math.abs(m.lag)}d` : "");
// earliest start a link allows: FS = the next working day after the predecessor finishes
// (a milestone predecessor: the same day), SS = when the predecessor starts; then +/- lag working days
function linkNeed(t, predId) {
  const d = byId(predId); if (!d) return -Infinity;
  const m = linkOf(t, predId), [ds, de] = span(d);
  const base = m.type === "SS" ? nextWork(ds) : d.milestone ? nextWork(de) : nextWork(de + 1);
  return m.lag ? addWork(base, m.lag) : base;
}
function needOf(t) { return t.deps.length ? Math.max(...t.deps.map(id => linkNeed(t, id))) : -Infinity; }
// Push successors later so every link is satisfied (keeps each task's working-day length).
function autoSchedule() {
  const tasks = S.project.tasks;
  for (let pass = 0; pass < tasks.length + 1; pass++) {
    let moved = false;
    for (const t of tasks) {
      if (!t.deps.length || t.group) continue;
      const need = needOf(t), s = dnum(t.start);
      if (nextWork(s) < need) {
        const dur = t.milestone ? 0 : workDur(s, dnum(t.end));
        const ns = nextWork(need);
        t.start = dstr(ns); t.end = dstr(t.milestone ? ns : endFromDur(ns, Math.max(1, dur))); moved = true;
      }
    }
    if (!moved) break;
  }
}
function isLate(t) { return !t.group && t.deps.length > 0 && nextWork(span(t)[0]) < needOf(t); }

// ---------------------------------------------------------------- critical path
// Classic critical-path method on working days, run on the dates as planned:
// how far can each task slip before it pushes a successor or the launch date?
// Tasks with the least slack form the chain that drives the launch (or the project end).
const critMemo = { rev: -1, val: null };
function criticalInfo() {
  if (critMemo.rev === S.rev && critMemo.val) return critMemo.val;
  const tasks = S.project.tasks.filter(t => !t.group && t.status !== "Not Required");
  const out = { set: new Set(), float: new Map(), buffer: null, target: null, toLaunch: false };
  if (!tasks.length) return (critMemo.rev = S.rev, critMemo.val = out);
  const L = S.project.header?.launchDate ? dnum(S.project.header.launchDate) : null;
  let lo = Infinity, hi = -Infinity;
  for (const t of tasks) { const [s, e] = span(t); lo = Math.min(lo, s); hi = Math.max(hi, e); }
  if (L != null) { lo = Math.min(lo, L); hi = Math.max(hi, L); }
  lo -= 10; hi += 10;
  const Wi = new Map(); let c = 0;                         // working-day ordinal of each date
  for (let n = lo; n <= hi; n++) { if (isWork(n)) c++; Wi.set(n, c); }
  const W = n => Wi.get(clamp(n, lo, hi));
  const info = new Map();
  for (const t of tasks) {
    const [s, e] = span(t);
    const ES = W(nextWork(s)), EF = t.milestone ? ES : W(prevWork(e));
    info.set(t.id, { t, ES, EF, dur: t.milestone ? 0 : Math.max(1, EF - ES + 1) });
  }
  const projEnd = Math.max(...[...info.values()].map(x => x.EF));
  const tgtLaunch = L != null ? W(L) : null;
  out.toLaunch = tgtLaunch != null;
  const succ = new Map();                                    // pred id -> [{ q, m }]
  for (const q of tasks) for (const d of q.deps) if (info.has(d)) {
    if (!succ.has(d)) succ.set(d, []);
    succ.get(d).push({ q: info.get(q.id), m: linkOf(q, d) });
  }
  // Everything must be done by launch, except post-launch work: tasks gated "Post-Launch",
  // and stand-alone tasks (nothing follows them) planned to start after the launch date.
  const postLaunch = t => !t.milestone && (t.gate === "Post-Launch" || (!succ.has(t.id) && span(t)[0] > L));
  for (const x of info.values()) x.LF = tgtLaunch != null && !postLaunch(x.t) ? tgtLaunch : projEnd;
  for (let pass = 0; pass < tasks.length + 2; pass++) {
    let changed = false;
    for (const [id, list] of succ) {
      const p = info.get(id);
      for (const { q, m } of list) {
        const LSq = q.LF - (q.dur ? q.dur - 1 : 0);
        let lim;
        if (m.type === "SS") lim = LSq - m.lag + (p.dur ? p.dur - 1 : 0);
        else lim = p.t.milestone ? LSq - m.lag : LSq - 1 - m.lag;
        if (lim < p.LF) { p.LF = lim; changed = true; }
      }
    }
    if (!changed) break;
  }
  let minF = Infinity;
  for (const x of info.values()) { x.float = x.LF - x.EF; out.float.set(x.t.id, x.float); minF = Math.min(minF, x.float); }
  for (const x of info.values()) if (x.float === minF) out.set.add(x.t.id);
  out.buffer = minF;
  critMemo.rev = S.rev; critMemo.val = out;
  return out;
}
const isCritical = t => {
  if (!S.showCritical) return false;
  const set = criticalInfo().set;
  return t.group ? descendants(t.id).some(k => set.has(k.id)) : set.has(t.id);
};

// ---------------------------------------------------------------- baselines (plan as approved vs. now)
function normBaselines(b) {
  return (Array.isArray(b) ? b : []).filter(x => x && x.id && x.tasks && typeof x.tasks === "object").map(x => ({
    id: String(x.id), name: String(x.name || "Baseline").slice(0, 80), savedAt: String(x.savedAt || ""),
    tasks: Object.fromEntries(Object.entries(x.tasks).filter(([, v]) => v && /^\d{4}-\d{2}-\d{2}$/.test(v.start) && /^\d{4}-\d{2}-\d{2}$/.test(v.end))
      .map(([k, v]) => [k, { start: v.start, end: v.end, ms: !!v.ms }])),
  }));
}
const activeBaseline = () => (S.project.baselines || []).find(b => b.id === S.project.baselineId) || null;
function baseOf(t, B = activeBaseline()) {
  if (!B) return null;
  if (t.group) {
    const ks = descendants(t.id).filter(k => !k.group).map(k => B.tasks[k.id]).filter(Boolean);
    return ks.length ? { start: dstr(Math.min(...ks.map(k => dnum(k.start)))), end: dstr(Math.max(...ks.map(k => dnum(k.end)))) } : null;
  }
  return B.tasks[t.id] || null;
}
function slipOf(t, B = activeBaseline()) {         // working days the finish has moved since the baseline (+ = later)
  const b = baseOf(t, B); if (!b) return null;
  const be = dnum(b.end), ae = span(t)[1];
  if (ae === be) return 0;
  return ae > be ? workDur(be + 1, ae) : -workDur(ae + 1, be);
}
const slipText = v => v == null ? "new" : v === 0 ? "0" : `${v > 0 ? "+" : "−"}${Math.abs(v)}d`;
function saveBaseline(name) {
  const tasks = {};
  for (const t of S.project.tasks) if (!t.group) tasks[t.id] = { start: t.start, end: t.end, ms: !!t.milestone };
  const b = { id: "b" + Date.now().toString(36), name, savedAt: localIsoNow(), tasks };
  (S.project.baselines || (S.project.baselines = [])).push(b);
  S.project.baselineId = b.id;
  markDirty(false); render();
  return b;
}
const localIsoNow = () => { const d = new Date(), p = x => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };

// ---------------------------------------------------------------- filters + search (combine with owner tabs)
S.filters = { q: "", status: new Set(), func: new Set(), gate: new Set(), pastDue: false, critOnly: false };
S.matched = new Set();
const filterActive = () => { const f = S.filters; return !!(f.q || f.status.size || f.func.size || f.gate.size || f.pastDue || f.critOnly); };
const narrowing = () => !!S.ownerFilter || filterActive();
function isPastDue(t) { return !t.group && span(t)[1] < todayN() && !["Complete", "Not Required"].includes(t.status); }
function taskMatches(t) {
  const f = S.filters;
  if (S.ownerFilter && !ownsTask(t, S.ownerFilter)) return false;
  if (f.status.size && !f.status.has(statusOf(t))) return false;
  if (f.func.size && !f.func.has(t.func || "")) return false;
  if (f.gate.size && !f.gate.has(t.gate || "")) return false;
  if (f.pastDue && !isPastDue(t)) return false;
  if (f.critOnly && !criticalInfo().set.has(t.id)) return false;
  if (f.q) {
    const hay = [t.name, t.owner, t.func, t.gate, t.notes, t.risk, statusOf(t)].join(" \u0001 ").toLowerCase();
    if (!f.q.toLowerCase().split(/\s+/).filter(Boolean).every(w => hay.includes(w))) return false;
  }
  return true;
}

// ---------------------------------------------------------------- rendering
let range = [0, 0];
function computeRange() {
  const ts = S.project.tasks;
  const t0 = todayN();
  let a = t0, b = t0;
  for (const t of ts) { const [s, e] = span(t); a = Math.min(a, s); b = Math.max(b, e); }
  const L = S.project.header?.launchDate;
  if (L) { a = Math.min(a, dnum(L)); b = Math.max(b, dnum(L)); }
  const pad = S.zoom === "month" ? 45 : S.zoom === "week" ? 14 : 5;
  a -= pad; b += pad * 2;
  if (S.zoom !== "day") a -= ((dow(a) + 6) % 7);           // start on Monday
  if (b - a < 90) b = a + 90;
  range = [a, b];
}
const px = () => ZOOM[S.zoom];
const xOf = n => (n - range[0]) * px();

let headerShownFor = null;
function render() {
  S.rev = (S.rev || 0) + 1;
  if (headerShownFor !== S.project) { headerShownFor = S.project; renderHeader(true); S.ownerFilter = null; clearFilters(false); S.selSet = new Set(); }
  computeRange();
  renderOwnerTabs();
  renderViewBar();
  renderGrid();
  renderTimeline();
  updateTitle();
  for (const b of document.querySelectorAll("[data-zoom]")) b.classList.toggle("on", b.dataset.zoom === S.zoom);
  $('[data-act="undo"]').disabled = !S.undo.length;
  $('[data-act="redo"]').disabled = !S.redo.length;
}

function renderGrid() {
  const rows = visibleTasks();
  const B = activeBaseline();
  $("#grid").classList.toggle("with-base", !!B);
  const html = rows.map(t => {
    const [s, e] = span(t);
    const hasKids = children(t.id).length > 0;
    const twist = hasKids ? (t.collapsed ? "▸" : "▾") : "";
    const idx = S.project.tasks.indexOf(t) + 1;
    const st = statusOf(t), risks = risksIn(t);
    const slip = B ? slipOf(t, B) : null;
    return `<div class="grid-row${isSel(t.id) ? " sel" : ""}${t.group ? " is-group" : ""}${isContextRow(t) ? " ctx" : ""}${isCritical(t) ? " crit" : ""}" data-id="${t.id}">
      <div class="c-gate">${t.gate ? `<span class="gate g-${GATES.includes(t.gate) ? t.gate.toLowerCase().replace(/[^a-z0-9]/g, "") : "custom"}" title="${esc(t.gate)}">${esc(t.gate)}</span>` : ""}</div>
      <div class="c-id">${idx}</div>
      <div class="c-name" style="padding-left:${6 + depth(t) * 16}px">
        <span class="twist" data-twist="${hasKids ? t.id : ""}">${twist}</span>
        <span class="dot${t.milestone ? " ms" : ""}" style="background:${t.color}"></span>
        <span class="nm${st === "Not Required" ? " notreq" : ""}" title="${esc(t.name)}">${esc(t.name)}</span>
        ${risks.length ? `<span class="risk" title="${esc("Risk / blocker:\n" + risks.join("\n"))}">⚠</span>` : ""}</div>
      <div class="c-owner" title="${esc(t.owner)}">${esc(t.owner)}</div>
      <div class="c-func" title="${esc(t.func)}">${esc(t.func)}</div>
      <div class="c-status">${statusPill(st)}</div>
      <div class="c-date">${fmtShort(dstr(s))}</div>
      <div class="c-date">${fmtShort(dstr(e))}</div>
      <div class="c-dur">${t.milestone ? "◆" : workDur(s, e)}</div>
      <div class="c-pct">${t.group ? groupProgress(t) : t.progress}%</div>
      <div class="c-slip ${slip == null ? "new" : slip > 0 ? "late" : slip < 0 ? "early" : "zero"}" title="${B ? esc(slip == null ? "Not in the baseline (added later)" : `Finish vs. baseline “${B.name}”: ${slip > 0 ? slip + " working days later" : slip < 0 ? -slip + " working days earlier" : "on plan"}`) : ""}">${B ? slipText(slip) : ""}</div></div>`;
  }).join("");
  $("#gridBody").innerHTML = html + `<div style="height:${ROW * 3}px"></div>`;
}
// a group's status rolls up from its sub-tasks: any Off Track -> Off Track,
// everything Complete / Not Required -> Complete, otherwise On Track
function statusOf(t) {
  if (!t.group) return t.status;
  const kids = descendants(t.id).filter(k => !k.group && k.status !== "Not Required");
  if (!kids.length) return descendants(t.id).length ? "Not Required" : t.status;
  if (kids.some(k => k.status === "Off Track")) return "Off Track";
  if (kids.every(k => k.status === "Complete")) return "Complete";
  return "On Track";
}
function risksIn(t) {                                    // risk text for a task, or its sub-tasks for a group
  if (!t.group) return t.risk ? [t.risk] : [];
  return [t.risk, ...descendants(t.id).map(k => k.risk)].filter(Boolean);
}
const statusPill = st => `<span class="st st-${STATUS_CLASS[st]}">${st}</span>`;
function groupProgress(g) {
  const kids = descendants(g.id).filter(k => !k.group && k.status !== "Not Required");
  if (!kids.length) return g.progress;
  let w = 0, p = 0;
  for (const k of kids) { const [s, e] = span(k); const d = Math.max(1, workDur(s, e)); w += d; p += d * k.progress; }
  return Math.round(p / w);
}

function renderTimeline() {
  const rows = visibleTasks();
  const [a, b] = range, w = (b - a + 1) * px(), h = Math.max(rows.length + 3, 1) * ROW;
  const canvas = $("#tlCanvas");
  canvas.style.width = w + "px"; canvas.style.height = h + "px";

  // header + background columns
  let top = "", bot = "", bg = "";
  const t0 = todayN();
  if (S.zoom === "month") {
    let y = -1;
    for (let n = a; n <= b; n++) {
      const d = new Date(n * DAY);
      if (d.getUTCDate() === 1 || n === a) {
        bot += `<div class="cell" style="left:${xOf(n)}px;width:${31 * px()}px">${MONTHS[d.getUTCMonth()]}</div>`;
        bg += `<div class="col" style="left:${xOf(n)}px"></div>`;
      }
      if (d.getUTCFullYear() !== y) { y = d.getUTCFullYear(); top += `<div class="cell" style="left:${xOf(n)}px;width:300px">${y}</div>`; }
    }
  } else {
    let m = -1;
    for (let n = a; n <= b; n++) {
      const d = new Date(n * DAY);
      if (d.getUTCMonth() !== m) { m = d.getUTCMonth();
        top += `<div class="cell" style="left:${xOf(n)}px;width:${31 * px()}px">${MONTHS[m]} ${d.getUTCFullYear()}</div>`; }
      const wd = dow(n), hol = holidaySet().has(n);
      const off = cal().useWorkdays ? !isWork(n) : (wd === 0 || wd === 6);
      if (off) bg += `<div class="col weekend${hol ? " holiday" : ""}" style="left:${xOf(n)}px;width:${px()}px"${hol ? ` title="${esc(holidayName(n))}"` : ""}></div>`;
      if (S.zoom === "day") {
        bot += `<div class="cell${n === t0 ? " today" : ""}" style="left:${xOf(n)}px;width:${px()}px;padding-left:0;text-align:center">${d.getUTCDate()}</div>`;
      } else if (wd === 1) {
        bot += `<div class="cell" style="left:${xOf(n)}px;width:${7 * px()}px">${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}</div>`;
        bg += `<div class="col" style="left:${xOf(n)}px"></div>`;
      }
    }
  }
  $("#tlHead").innerHTML = `<div class="hrow top" style="width:${w}px">${top}</div><div class="hrow bot" style="width:${w}px">${bot}</div>`;
  rows.forEach((t, i) => { bg += `<div class="rowline${isSel(t.id) ? " sel" : ""}" style="top:${i * ROW}px"></div>`; });
  if (t0 >= a && t0 <= b) bg += `<div class="today" style="left:${xOf(t0) + px() / 2}px" title="Today"></div>`;
  const L = S.project.header?.launchDate;
  if (L) bg += `<div class="launch" style="left:${xOf(dnum(L)) + px() / 2}px" title="Launch date: ${fmtLong(dnum(L))}"><span>🚀 Launch ${fmtShort(L)}</span></div>`;
  $("#tlBg").innerHTML = bg;

  // bars
  const pos = {}, B = activeBaseline();
  let ghosts = "";
  $("#tlBars").innerHTML = rows.map((t, i) => {
    const [s, e] = span(t);
    const y = i * ROW;
    const sel = (isSel(t.id) ? " sel" : "") + (isCritical(t) ? " crit" : "");
    const bb = B && baseOf(t, B);
    if (bb) {                                   // the plan as it was baselined: a faded bar under the actual one
      const bs = dnum(bb.start), be = dnum(bb.end), sl = slipOf(t, B);
      const tip = `Baseline “${B.name}”: ${fmtShort(bb.start)} → ${fmtShort(bb.end)} · finish ${slipText(sl) === "0" ? "on plan" : slipText(sl)}`;
      ghosts += (t.milestone || bb.ms)
        ? `<div class="ghost ms" style="left:${xOf(bs) + px() / 2 - 6}px;top:${y + 10}px" title="${esc(tip)}"></div>`
        : `<div class="ghost" style="left:${xOf(bs)}px;top:${y + 27}px;width:${Math.max((be - bs + 1) * px(), 3)}px" title="${esc(tip)}"></div>`;
    }
    const late = (!$("#autoSched").checked && isLate(t) ? " late" : "") + (isContextRow(t) ? " ctx" : "");
    if (t.milestone) {
      const x = xOf(s) + px() / 2 - 9;
      pos[t.id] = { x1: x, x2: x + 18, y: y + ROW / 2, ms: true };
      return `<div class="bar ms${sel}${late} st-${STATUS_CLASS[statusOf(t)]}" data-id="${t.id}" style="left:${x}px;top:${y + 7}px;--c:${t.color}" title="${esc(`${t.name} · ${dstr(s)}\nStatus: ${statusOf(t)}${t.risk ? "\n⚠ " + t.risk : ""}`)}"><span class="diamond"></span><span class="lbl">${esc(t.name)}</span></div>`;
    }
    const x = xOf(s), bw = Math.max((e - s + 1) * px(), 4);
    pos[t.id] = { x1: x, x2: x + bw, y: y + ROW / 2 };
    if (t.group) {
      return `<div class="bar group${sel}${late}" data-id="${t.id}" style="left:${x}px;top:${y + 9}px;width:${bw}px;background:${t.color};color:${t.color}" title="${esc(t.name)}"><span class="lbl">${esc(t.name)}</span></div>`;
    }
    const st = statusOf(t);
    const fl = S.showCritical ? criticalInfo().float.get(t.id) : undefined;
    const sl = B ? slipOf(t, B) : undefined;
    const tip = `${t.name}\n${dstr(s)} → ${dstr(e)} (${workDur(s, e)} ${cal().useWorkdays ? "working " : ""}days) · ${t.progress}%\nStatus: ${st}` +
      `${t.owner ? "\nOwner: " + t.owner : ""}${t.func ? "\nFunction: " + t.func : ""}${t.risk ? "\n⚠ Risk / blocker: " + t.risk : ""}` +
      `${fl !== undefined ? `\nSlack: ${fl} working day${Math.abs(fl) === 1 ? "" : "s"}${isCritical(t) ? " (critical path)" : ""}` : ""}` +
      `${sl !== undefined ? `\nVs. baseline: ${sl == null ? "new task" : slipText(sl)}` : ""}`;
    return `<div class="bar${sel}${late} st-${STATUS_CLASS[st]}" data-id="${t.id}" style="left:${x}px;top:${y + 6}px;width:${bw}px;background:${t.color}" title="${esc(tip)}">
      <div class="fill" style="width:${t.progress}%"></div><div class="h l" data-h="l"></div><div class="h r" data-h="r"></div>
      <span class="lbl">${t.risk ? '<span class="risk">⚠</span> ' : ""}${esc(t.name)}${t.owner ? ` <span style="color:var(--muted)">· ${esc(t.owner)}</span>` : ""}${sl ? ` <span class="slipchip ${sl > 0 ? "late" : "early"}">${slipText(sl)}</span>` : ""}</span></div>`;
  }).join("") + ghosts;

  // dependency arrows
  let svg = `<defs><marker id="arw" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0L8,4L0,8z" style="fill:var(--link)"/></marker>
    <marker id="arwBad" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0L8,4L0,8z" style="fill:var(--danger)"/></marker>
    <marker id="arwCrit" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0L8,4L0,8z" style="fill:var(--crit)"/></marker></defs>`;
  const crit = S.showCritical ? criticalInfo().set : null;
  for (const t of rows) for (const d of t.deps) {
    const A = pos[d], B = pos[t.id]; if (!A || !B) continue;
    const m = linkOf(t, d);
    const bad = nextWork(span(t)[0]) < linkNeed(t, d);
    const hot = crit && crit.has(d) && crit.has(t.id);
    const cls = `link${bad ? " bad" : ""}${hot ? " crit" : ""}${m.type === "SS" ? " ss" : ""}`;
    const mk = `marker-end="url(#${bad ? "arwBad" : hot ? "arwCrit" : "arw"})"`;
    let path, lx, ly;
    if (m.type === "SS") {                       // start-to-start: out of the left end, into the left end
      const x1 = A.x1, y1 = A.y, x2 = B.x1 - 1, y2 = B.y, xl = Math.min(x1, x2) - 10;
      path = `M${x1},${y1} H${xl} V${y2} H${x2}`; lx = xl - 4; ly = (y1 + y2) / 2;
    } else {
      const x1 = A.x2, y1 = A.y, x2 = B.x1 - 1, y2 = B.y;
      path = x2 - 16 >= x1 ? `M${x1},${y1} H${x1 + 8} V${y2} H${x2}` : `M${x1},${y1} h8 V${(y1 + y2) / 2} H${x2 - 10} V${y2} H${x2}`;
      lx = x1 + 12; ly = y1 + (y2 > y1 ? 13 : -5);
    }
    svg += `<path class="${cls}" d="${path}" ${mk}/>`;
    if (m.lag || m.type === "SS") svg += `<text class="lag${hot ? " crit" : ""}" x="${lx}" y="${ly}" text-anchor="${m.type === "SS" ? "end" : "start"}">${esc(m.type === "SS" ? (m.lag ? (m.lag > 0 ? "+" : "−") + Math.abs(m.lag) + "d" : "SS") : (m.lag > 0 ? "+" : "−") + Math.abs(m.lag) + "d")}</text>`;
  }
  const links = $("#tlLinks");
  links.setAttribute("width", w); links.setAttribute("height", h);
  links.innerHTML = svg;
}

function scrollToDay(n) {
  const body = $("#tlBody");
  body.scrollLeft = Math.max(0, xOf(n) - body.clientWidth / 3);
}
S.selSet = new Set();
const isSel = id => S.selSet.has(id) || (S.selSet.size === 0 && id === S.sel && id != null);
function select(id, scroll = false, ev = null) {
  // Ctrl/Cmd+click adds or removes a task; Shift+click selects a run of rows
  if (ev && (ev.ctrlKey || ev.metaKey) && id) {
    if (!S.selSet.size && S.sel) S.selSet.add(S.sel);
    S.selSet.has(id) ? S.selSet.delete(id) : S.selSet.add(id);
    S.sel = S.selSet.has(id) ? id : [...S.selSet].at(-1) || null;
  } else if (ev && ev.shiftKey && id && S.anchor) {
    const v = visibleTasks().map(t => t.id), a = v.indexOf(S.anchor), b = v.indexOf(id);
    if (a >= 0 && b >= 0) { S.selSet = new Set(v.slice(Math.min(a, b), Math.max(a, b) + 1)); S.sel = id; }
  } else {
    S.sel = id; S.selSet = new Set(id ? [id] : []); S.anchor = id;
  }
  if (!(ev && ev.shiftKey)) S.anchor = id || S.anchor;
  // update highlight in place (re-rendering would break double-click)
  const rows = visibleTasks();
  document.querySelectorAll(".grid-row").forEach(r => r.classList.toggle("sel", isSel(r.dataset.id)));
  document.querySelectorAll("#tlBars .bar").forEach(b => b.classList.toggle("sel", isSel(b.dataset.id)));
  document.querySelectorAll("#tlBg .rowline").forEach((r, i) => r.classList.toggle("sel", !!rows[i] && isSel(rows[i].id)));
  renderBulkBar();
  if (scroll && id) {
    const i = visibleTasks().findIndex(t => t.id === id);
    const body = $("#tlBody");
    if (i >= 0 && (i * ROW < body.scrollTop || (i + 1) * ROW > body.scrollTop + body.clientHeight)) body.scrollTop = i * ROW - 60;
  }
}

// ---------------------------------------------------------------- task ops
function newTask(milestone = false) {
  const ref = byId(S.sel);
  const start = nextWork(ref ? span(ref)[ref.milestone ? 0 : 1] + (ref.milestone ? 0 : 1) : todayN());
  const used = new Set(S.project.tasks.map(t => t.color));
  return {
    id: uid(), name: milestone ? "New milestone" : "New task",
    start: dstr(start), end: dstr(milestone ? start : endFromDur(start, 5)), progress: 0,
    color: milestone ? "#e0a100" : (ref && !ref.group ? ref.color : PALETTE.find(c => !used.has(c)) || PALETTE[0]),
    deps: [], milestone, group: false, parent: ref ? (ref.group && !ref.collapsed ? ref.id : ref.parent) : null,
    owner: S.ownerFilter && S.ownerFilter !== UNASSIGNED ? ownerNames().find(o => ownerKey(o) === S.ownerFilter) || "" : ref && !ref.group ? ref.owner : "", func: ref ? ref.func : "", gate: ref ? ref.gate || "" : "", status: "On Track", risk: "", notes: "",
  };
}
function insertAfterSel(t) {
  const ts = S.project.tasks;
  const ref = byId(S.sel);
  let at = ts.length;
  if (ref) {
    const block = [ref, ...descendants(ref.id)];
    at = Math.max(...block.map(x => ts.indexOf(x))) + 1;
    if (ref.group && !ref.collapsed) at = ts.indexOf(ref) + 1 + descendants(ref.id).length;
  }
  ts.splice(at, 0, t);
}
function addTask(milestone) {
  const t = newTask(milestone);
  openEditor(t, true);
}
function deleteTask(id) {
  const before = snapshot();
  const kill = new Set([id, ...descendants(id).map(d => d.id)]);
  S.project.tasks = S.project.tasks.filter(t => !kill.has(t.id));
  for (const t of S.project.tasks) { t.deps = t.deps.filter(d => !kill.has(d)); for (const k of kill) delete t.depMeta?.[k]; }
  S.sel = null;
  commit(before);
}
function moveBlock(id, dir) {
  const ts = S.project.tasks, t = byId(id); if (!t) return;
  const sibs = ts.filter(x => x.parent === t.parent);
  const si = sibs.indexOf(t), other = sibs[si + dir];
  if (!other) return;
  const before = snapshot();
  const blockOf = x => [x, ...descendants(x.id)].sort((p, q) => ts.indexOf(p) - ts.indexOf(q));
  const A = blockOf(dir < 0 ? other : t), B = blockOf(dir < 0 ? t : other);
  const startIdx = ts.indexOf(A[0]);
  ts.splice(startIdx, A.length + B.length, ...B, ...A);
  commit(before);
}
function indent(id) {
  const ts = S.project.tasks, t = byId(id); if (!t) return;
  const sibs = ts.filter(x => x.parent === t.parent);
  const prev = sibs[sibs.indexOf(t) - 1];
  if (!prev || prev.milestone) return toast("Nothing above to nest under", true);
  const before = snapshot();
  t.parent = prev.id; prev.group = true; prev.collapsed = false;
  // keep the block directly after the new parent's existing children
  const block = [t, ...descendants(t.id)].sort((p, q) => ts.indexOf(p) - ts.indexOf(q));
  for (const b of block) ts.splice(ts.indexOf(b), 1);
  const tail = [prev, ...descendants(prev.id).filter(d => !block.includes(d))];
  const at = Math.max(...tail.map(x => ts.indexOf(x))) + 1;
  ts.splice(at, 0, ...block);
  commit(before);
}
function outdent(id) {
  const ts = S.project.tasks, t = byId(id); if (!t || !t.parent) return;
  const before = snapshot();
  const parent = byId(t.parent);
  t.parent = parent.parent;
  // move block after the old parent's whole subtree
  const block = [t, ...descendants(t.id)].sort((p, q) => ts.indexOf(p) - ts.indexOf(q));
  for (const b of block) ts.splice(ts.indexOf(b), 1);
  const sub = [parent, ...descendants(parent.id)];
  ts.splice(Math.max(...sub.map(x => ts.indexOf(x))) + 1, 0, ...block);
  if (!children(parent.id).length) parent.group = false;
  commit(before);
}
function undo() { if (!S.undo.length) return; S.redo.push(snapshot()); S.project.tasks = JSON.parse(S.undo.pop()); markDirty(); render(); }
function redo() { if (!S.redo.length) return; S.undo.push(snapshot()); S.project.tasks = JSON.parse(S.redo.pop()); markDirty(); render(); }

// ---------------------------------------------------------------- editor dialog
let editing = null, editingIsNew = false;
function openEditor(t, isNew = false) {
  editing = t; editingIsNew = isNew;
  const f = $("#taskForm");
  $("#taskDlgTitle").textContent = isNew ? (t.milestone ? "New milestone" : "New task") : "Edit task";
  f.name.value = t.name; f.start.value = t.start; f.end.value = t.end;
  f.days.value = t.milestone ? 0 : workDur(dnum(t.start), dnum(t.end));
  $("#daysUnit").textContent = cal().useWorkdays ? "working days" : "days";
  f.progress.value = t.progress; setSwatch(t.color);
  f.milestone.checked = !!t.milestone; f.group.checked = !!t.group; f.notes.value = t.notes || "";
  f.risk.value = t.risk || "";
  fillCombo("owner", choices("owner"), t.owner || "", "— no owner —", "＋ Add a new name…");
  fillCombo("func", choices("func"), t.func || "", "— no function —", "＋ Add a new function…");
  fillCombo("gate", [...GATES, ...choices("gate")], t.gate || "", "—", "＋ Add a new gate…");
  f.status.value = STATUSES.includes(t.status) ? t.status : "On Track";
  const rolled = t.group && descendants(t.id).length > 0;
  f.status.disabled = rolled;
  $("#statusNote").hidden = !rolled;
  if (rolled) f.status.value = statusOf(t);
  $("#taskDelete").hidden = isNew; $("#taskDup").hidden = isNew;
  const blocked = new Set([t.id, ...descendants(t.id).map(d => d.id)]);
  // forbid choosing a task that already depends (directly/indirectly) on this one
  const dependsOn = (a, b, seen = new Set()) => { if (a === b) return true; if (seen.has(a)) return false; seen.add(a);
    const x = byId(a); return !!x && x.deps.some(d => dependsOn(d, b, seen)); };
  const opts = S.project.tasks.filter(o => !blocked.has(o.id) && !dependsOn(o.id, t.id));
  $("#depList").innerHTML = opts.length ? opts.map(o => {
    const on = t.deps.includes(o.id), m = linkOf(t, o.id);
    return `<div class="dep-row${on ? " on" : ""}"><label><input type="checkbox" value="${o.id}"${on ? " checked" : ""}> ${S.project.tasks.indexOf(o) + 1}. ${esc(o.name)}</label>` +
      `<span class="dep-how"><select data-type="${o.id}" title="How this task follows it"><option value="FS"${m.type === "FS" ? " selected" : ""}>after it finishes</option><option value="SS"${m.type === "SS" ? " selected" : ""}>starts together</option></select>` +
      `<input type="number" data-lag="${o.id}" value="${m.lag}" step="1" min="-365" max="365" title="Lag in working days (negative = overlap)"> <span class="muted">days lag</span></span></div>`;
  }).join("") : `<span style="color:var(--muted)">No other tasks yet.</span>`;
  syncEditorFields();
  $("#taskDlg").showModal();
  f.name.select();
}
function syncEditorFields() {
  const f = $("#taskForm");
  const ms = f.milestone.checked;
  f.end.disabled = ms; f.days.disabled = ms;
  if (ms) f.end.value = f.start.value;
}
// Owner / Function / Stage Gate: real dropdowns with every known choice + "Add new…"
const LIST_OF = { owner: "owners", func: "funcs", gate: "gates" };
function choices(field) {           // every value in the project's lists and on its tasks, A-Z (gates: extras only)
  const seen = new Map();
  const add = v => { v = String(v || "").trim(); if (v && !seen.has(v.toLowerCase())) seen.set(v.toLowerCase(), v); };
  (S.project.lists?.[LIST_OF[field]] || []).forEach(add);
  S.project.tasks.forEach(t => add(t[field]));
  let out = [...seen.values()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  if (field === "gate") out = out.filter(g => !GATES.includes(canonGate(g)));
  return out;
}
function rememberChoice(list, v) {
  v = String(v || "").trim(); if (!v) return;
  const L = S.project.lists || (S.project.lists = { owners: [], funcs: [], gates: [] });
  if (!L[list].some(x => x.toLowerCase() === v.toLowerCase())) L[list].push(v);
}
function fillCombo(name, values, current, noneLabel, newLabel) {
  const sel = $(`#taskForm [name="${name}Sel"]`), inp = $(`#taskForm [name="${name}"]`);
  if (current && !values.some(v => v.toLowerCase() === current.toLowerCase())) values = [...values, current];
  sel.innerHTML = `<option value="">${noneLabel}</option>` + values.map(v => `<option value="${esc(v)}">${esc(v)}</option>`).join("") +
    `<option value="__new">${newLabel}</option>`;
  sel.value = values.find(v => v.toLowerCase() === String(current).toLowerCase()) || "";
  inp.value = ""; inp.hidden = true;
}
function comboValue(name) {
  const sel = $(`#taskForm [name="${name}Sel"]`), inp = $(`#taskForm [name="${name}"]`);
  return (sel.value === "__new" ? inp.value : sel.value).trim();
}
for (const name of ["owner", "func", "gate"]) {
  $(`#taskForm [name="${name}Sel"]`).addEventListener("change", e => {
    const inp = $(`#taskForm [name="${name}"]`);
    inp.hidden = e.target.value !== "__new";
    if (!inp.hidden) inp.focus();
  });
}

// colour grid in the task window (4 across x 3 down)
function setSwatch(color) {
  $("#taskForm").color.value = color;
  for (const b of document.querySelectorAll("#swatches .sw")) {
    const on = b.dataset.color.toLowerCase() === String(color).toLowerCase();
    b.classList.toggle("on", on); b.setAttribute("aria-checked", on);
  }
}
$("#swatches").innerHTML = SWATCHES.map(([c, n]) =>
  `<button type="button" class="sw" role="radio" aria-checked="false" data-color="${c}" title="${n}" aria-label="${n}" style="background:${c}"></button>`).join("");
$("#swatches").addEventListener("click", e => { const b = e.target.closest(".sw"); if (b) setSwatch(b.dataset.color); });
$("#swatches").addEventListener("keydown", e => {        // arrow keys move around the grid
  const all = [...document.querySelectorAll("#swatches .sw")], i = all.indexOf(document.activeElement);
  const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 4, ArrowUp: -4 }[e.key];
  if (i < 0 || !step) return;
  e.preventDefault();
  const n = all[clamp(i + step, 0, all.length - 1)]; n.focus(); setSwatch(n.dataset.color);
});
(function wireEditor() {
  const f = $("#taskForm");
  f.milestone.addEventListener("change", syncEditorFields);
  f.status.addEventListener("change", () => { if (f.status.value === "Complete") f.progress.value = 100; });
  f.progress.addEventListener("change", () => {
    if (Number(f.progress.value) >= 100 && f.status.value === "On Track") f.status.value = "Complete";
    if (Number(f.progress.value) < 100 && f.status.value === "Complete") f.status.value = "On Track";
  });
  f.start.addEventListener("change", () => {
    if (!f.start.value) return;
    if (f.milestone.checked) { f.end.value = f.start.value; return; }
    const d = Math.max(1, Number(f.days.value) || 1);
    f.end.value = dstr(endFromDur(dnum(f.start.value), d));
    f.days.value = workDur(dnum(f.start.value), dnum(f.end.value));
  });
  f.end.addEventListener("change", () => {
    if (!f.end.value || !f.start.value) return;
    if (dnum(f.end.value) < dnum(f.start.value)) f.end.value = f.start.value;
    f.days.value = workDur(dnum(f.start.value), dnum(f.end.value));
  });
  f.days.addEventListener("input", () => {
    const d = Math.max(1, Math.round(Number(f.days.value) || 1));
    if (f.start.value) f.end.value = dstr(endFromDur(dnum(f.start.value), d));
  });
  $("#taskForm").addEventListener("keydown", e => {
  if (e.key === "Enter" && !["TEXTAREA", "BUTTON", "SELECT"].includes(e.target.tagName)) { e.preventDefault(); $("#taskDlg").close("ok"); }
});
$("#depList").addEventListener("change", e => {
    const row = e.target.closest(".dep-row"); if (!row) return;
    const cb = row.querySelector("input[type=checkbox]");
    if (e.target !== cb && !cb.checked) cb.checked = true;      // touching type/lag ticks the box
    row.classList.toggle("on", cb.checked);
  });
  $("#taskDlg").addEventListener("close", () => {
    const rv = $("#taskDlg").returnValue, t = editing;
    editing = null;
    if (!t) return;
    if (rv === "delete") { if (!editingIsNew) deleteTask(t.id); return; }
    if (rv !== "ok" && rv !== "duplicate") return;
    const before = snapshot();
    t.name = f.name.value.trim() || "Untitled task";
    t.start = f.start.value || dstr(todayN());
    t.milestone = f.milestone.checked;
    t.end = t.milestone ? t.start : (f.end.value && dnum(f.end.value) >= dnum(t.start) ? f.end.value : t.start);
    if (cal().useWorkdays && !t.milestone) {
      const ns = nextWork(dnum(t.start)), ne = Math.max(ns, prevWork(dnum(t.end)));
      t.start = dstr(ns); t.end = dstr(ne);
    }
    t.owner = comboValue("owner");
    t.func = comboValue("func");
    t.gate = canonGate(comboValue("gate"));
    rememberChoice("owners", t.owner); rememberChoice("funcs", t.func);
    if (t.gate && !GATES.includes(t.gate)) rememberChoice("gates", t.gate);
    if (!f.status.disabled) t.status = STATUSES.includes(f.status.value) ? f.status.value : "On Track";
    t.risk = f.risk.value.trim();
    t.progress = clamp(Math.round(Number(f.progress.value) || 0), 0, 100);
    t.color = f.color.value;
    t.group = f.group.checked && !t.milestone;
    t.notes = f.notes.value;
    t.deps = [...$("#depList").querySelectorAll("input[type=checkbox]:checked")].map(i => i.value);
    t.depMeta = {};
    for (const id of t.deps) {
      const type = $(`#depList [data-type="${id}"]`).value, lag = clamp(Math.round(Number($(`#depList [data-lag="${id}"]`).value) || 0), -365, 365);
      if (type === "SS" || lag) t.depMeta[id] = { type, lag };
    }
    if (editingIsNew) insertAfterSel(t);
    S.sel = t.id; S.selSet = new Set([t.id]);
    commit(before);
    if (rv === "duplicate") duplicateSelected();
  });
})();

// ---------------------------------------------------------------- dragging bars
let drag = null;
$("#tlBars").addEventListener("pointerdown", e => {
  const bar = e.target.closest(".bar"); if (!bar || e.button !== 0) return;
  const t = byId(bar.dataset.id); if (!t) return;
  if (e.ctrlKey || e.metaKey || e.shiftKey) { select(t.id, false, e); return; }
  if (!isSel(t.id) || S.selSet.size > 1) select(t.id);
  if (t.group) return;
  e.preventDefault();
  drag = { t, mode: e.target.dataset.h || "move", x0: e.clientX, s0: dnum(t.start), e0: dnum(t.end), before: snapshot(), moved: false, bar,
    dur: t.milestone ? 0 : workDur(dnum(t.start), dnum(t.end)) };
  bar.setPointerCapture(e.pointerId);
  document.body.classList.add("dragging");
});
$("#tlBars").addEventListener("pointermove", e => {
  if (!drag) return;
  const dd = Math.round((e.clientX - drag.x0) / px());
  const { t, mode, s0, e0 } = drag;
  if (dd !== 0) drag.moved = true;
  const W = cal().useWorkdays;
  if (t.milestone) { t.start = t.end = dstr(s0 + dd); }
  else if (mode === "move") { const ns = W ? nextWork(s0 + dd) : s0 + dd; t.start = dstr(ns); t.end = dstr(W ? endFromDur(ns, drag.dur) : e0 + dd); }
  else if (mode === "l") { const ns = Math.min(s0 + dd, e0); t.start = dstr(W ? Math.min(nextWork(ns), prevWork(e0)) : ns); }
  else if (mode === "r") { const ne = Math.max(e0 + dd, s0); t.end = dstr(W ? Math.max(prevWork(ne), nextWork(s0)) : ne); }
  const [s, en] = span(t);
  drag.bar.style.left = (t.milestone ? xOf(s) + px() / 2 - 9 : xOf(s)) + "px";
  if (!t.milestone) drag.bar.style.width = (en - s + 1) * px() + "px";
  setStatus(`${t.name}: ${dstr(s)} → ${dstr(en)} (${t.milestone ? "milestone" : workDur(s, en) + (W ? " working days" : " days")})`);
});
function endDrag() {
  if (!drag) return;
  const d = drag; drag = null;
  document.body.classList.remove("dragging");
  if (d.moved) { commit(d.before); showPaths(); }
}
$("#tlBars").addEventListener("pointerup", endDrag);
$("#tlBars").addEventListener("pointercancel", endDrag);
$("#tlBars").addEventListener("dblclick", e => {
  const bar = e.target.closest(".bar"); if (bar) openEditor(byId(bar.dataset.id));
});
$("#tlCanvas").addEventListener("click", e => {
  if (e.target.closest(".bar")) return;
  const rect = $("#tlCanvas").getBoundingClientRect();
  const t = visibleTasks()[Math.floor((e.clientY - rect.top) / ROW)];
  select(t ? t.id : null);
});

// ---------------------------------------------------------------- grid events
$("#gridBody").addEventListener("click", e => {
  const tw = e.target.closest("[data-twist]");
  if (tw && tw.dataset.twist) { const t = byId(tw.dataset.twist); t.collapsed = !t.collapsed; markDirty(); render(); return; }
  const row = e.target.closest(".grid-row");
  select(row ? row.dataset.id : null, false, e);
});
$("#gridBody").addEventListener("dblclick", e => {
  const row = e.target.closest(".grid-row"); if (row) openEditor(byId(row.dataset.id));
});

// scroll sync
const gb = $("#gridBody"), tb = $("#tlBody");
let syncing = false;
tb.addEventListener("scroll", () => {
  $("#tlHead").scrollLeft = tb.scrollLeft;
  if (!syncing) { syncing = true; gb.scrollTop = tb.scrollTop; requestAnimationFrame(() => (syncing = false)); }
});
gb.addEventListener("scroll", () => {
  if (!syncing) { syncing = true; tb.scrollTop = gb.scrollTop; requestAnimationFrame(() => (syncing = false)); }
});

// splitter
$("#splitter").addEventListener("pointerdown", e => {
  const grid = $("#grid"), x0 = e.clientX, w0 = grid.offsetWidth;
  const mv = ev => (grid.style.width = clamp(w0 + ev.clientX - x0, 260, window.innerWidth - 300) + "px");
  const up = () => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up);
    store.setPrefs({ gridWidth: grid.offsetWidth }).catch(() => {}); };
  addEventListener("pointermove", mv); addEventListener("pointerup", up);
});

// ---------------------------------------------------------------- files
const BROWSER = store.mode === "browser";
const prefs = p => store.setPrefs(p).then(r => { if (S.info) S.info.preferences = r; }).catch(() => {});

function showPaths() {
  if (!S.info) return;
  updateWhere();
  if (BROWSER && S.file) {
    setStatus(S.fileNeedsPerm ? `⚠ Click Save to let Ghant keep saving to ${S.file.fileName}`
                              : `Saved to the file ${S.file.fileName} on this computer`);
    return;
  }
  if (BROWSER && S.info.folder.state !== "connected") {
    setStatus(S.saved ? `Saved on this computer (in this browser)` : `Charts save on this computer, in this browser`);
    return;
  }
  const sep = S.info.data_dir?.includes("\\") ? "\\" : "/";
  setStatus(S.saved ? `Saved locally: ${S.info.paths.projects}${sep}${S.project.name}.ghant.json`
                    : `Charts save to: ${S.info.paths.projects}`);
}
function whereText() {
  return BROWSER && S.info.folder.state !== "connected"
    ? "Saved on this computer, in this browser's private storage."
    : `Saved to your local folder:\n<code>${esc(S.info.paths.projects)}</code>`;
}

function ask(title, body, { input = null, ok = "OK", cancel = "Cancel" } = {}) {
  return new Promise(res => {
    const d = $("#msgDlg");
    $("#msgTitle").textContent = title;
    $("#msgBody").innerHTML = body;
    const inp = $("#msgInput");
    inp.hidden = input === null; inp.value = input ?? "";
    $("#msgOk").textContent = ok;
    $("#msgCancel").textContent = cancel; $("#msgCancel").hidden = cancel === null;
    d.returnValue = "";
    d.onclose = () => res(d.returnValue === "ok" ? (input === null ? true : inp.value.trim()) : null);
    d.showModal();
    if (input !== null) inp.select();
  });
}
async function confirmDiscard() {
  if (!S.dirty) return true;
  if (S.saved) { await save(false, true); return true; }
  return !!(await ask("Discard changes?", "This chart hasn't been saved yet. Continue without saving?", { ok: "Discard" }));
}
async function saveToFile(rec, gesture) {
  try {
    S.file = await store.writeFile(rec, { ...S.project, name: rec.name, zoom: S.zoom }, gesture);
    S.project.name = S.file.name; S.saved = true; S.dirty = false; S.fileNeedsPerm = false;
    updateTitle(); showPaths();
    return true;
  } catch (err) {
    if (err.code === "perm") {
      S.file = rec; S.fileNeedsPerm = true; showPaths();
      if (gesture) toast("Ghant wasn't given permission to save to that file", true);
      return false;
    }
    toast("Save failed: " + err.message, true); return false;
  }
}
async function saveBrowser(saveAs, quiet) {
  const gesture = !quiet;                       // a real click / Ctrl+S (needed for permission prompts)
  if (S.file && !saveAs) {
    const ok = await saveToFile(S.file, gesture);
    if (ok && !quiet) toast("Saved");
    return ok;
  }
  const useFolder = S.info.folder.state === "connected" && !saveAs;
  if ((saveAs || !S.saved) && store.canPickFile && !useFolder) {
    // the normal "Save As" window: pick any folder and file name on this computer
    let handle;
    try { handle = await store.pickSaveFile(store.safeName(S.project.name || S.project.header?.projectName || "My project") + ".ghant.json"); }
    catch (err) { if (err.name !== "AbortError") toast("Couldn't save: " + err.message, true); return false; }
    const ok = await saveToFile(store.newFileRecord(handle), true);
    if (ok) toast(`Saved to ${handle.name}`);
    return ok;
  }
  if (saveAs && !store.canPickFile) {
    const name = await ask("Save as", `This browser can't choose a save location directly.

` +
      `Ghant will keep the chart in this browser on this computer, <b>and</b> download a copy as a file ` +
      `(your browser puts it in Downloads, or asks you where if that's switched on in its settings).`,
      { input: S.project.name || "My project", ok: "Save" });
    if (!name) return false;
    const ok = await saveStore(name, quiet, true);
    if (ok) store.downloadFile(store.safeName(name) + ".ghant.json", JSON.stringify({ ...S.project, zoom: S.zoom }, null, 2));
    return ok;
  }
  return saveStore(null, quiet, saveAs);
}
async function save(saveAs = false, quiet = false) {
  clearTimeout(autosaveTimer);
  if (BROWSER) return saveBrowser(saveAs, quiet);
  return saveStore(null, quiet, saveAs);
}
async function saveStore(presetName, quiet, saveAs) {
  let name = presetName || S.project.name;
  if (!presetName && (!name || saveAs || !S.saved)) {
    name = await ask(saveAs ? "Save as" : "Save chart", whereText(), { input: name || S.project.header?.projectName || "My project", ok: "Save" });
    if (!name) return false;
    const exists = (await store.list()).projects.some(p => p.name.toLowerCase() === store.safeName(name).toLowerCase());
    if (exists && (saveAs || !S.saved || name !== S.project.name)) {
      if (!(await ask("Replace?", `A chart named “${esc(name)}” already exists. Replace it?\n(The old version is kept in backups.)`, { ok: "Replace" }))) return false;
    }
  }
  try {
    const r = await store.save(name, { ...S.project, name, zoom: S.zoom });
    S.project.name = r.name; S.saved = true; S.dirty = false; S.file = null; S.fileNeedsPerm = false;
    updateTitle(); showPaths();
    if (!quiet) toast("Saved");
    return true;
  } catch (err) { toast("Save failed: " + err.message, true); return false; }
}
async function loadProject(name, fromTemplate = false) {
  const data = fromTemplate ? await store.loadTemplate(name) : await store.load(name);
  S.project = normalize(data);
  S.saved = !fromTemplate; S.dirty = fromTemplate; S.sel = null; S.undo = []; S.redo = [];
  S.file = null; S.fileNeedsPerm = false;
  if (fromTemplate) S.project.name = null;
  if (data.zoom && ZOOM[data.zoom]) S.zoom = data.zoom;
  render(); showPaths();
  scrollToDay(S.project.tasks.length ? Math.min(...S.project.tasks.map(t => span(t)[0])) : todayN());
}
function showChart(data) {
  S.project = normalize(data);
  S.sel = null; S.undo = []; S.redo = [];
  if (data.zoom && ZOOM[data.zoom]) S.zoom = data.zoom;
  render();
  scrollToDay(S.project.tasks.length ? Math.min(...S.project.tasks.map(t => span(t)[0])) : todayN());
}
// open a chart that was saved as a file (gesture=true when the user clicked)
async function openFileRecord(rec, gesture) {
  let data = await store.readFile(rec, gesture).catch(() => null);
  const needsPerm = !data;
  if (!data) data = rec.data;                       // last saved copy, until the user allows access
  if (!data) throw new Error("couldn't read " + rec.fileName);
  showChart({ ...data, name: rec.name });
  S.project.name = rec.name; S.saved = true; S.dirty = false;
  S.file = needsPerm ? rec : await store.rememberFile(rec, S.project);
  S.fileNeedsPerm = needsPerm;
  updateTitle(); showPaths();
}
async function openFromComputer() {
  if (!store.canPickFile) return $("#importFile").click();
  let handle;
  try { handle = await store.pickOpenFile(); } catch (err) { if (err.name !== "AbortError") toast(err.message, true); return; }
  let rec = null;
  for (const r of await store.fileRecords()) if (await r.handle.isSameEntry?.(handle).catch(() => false)) { rec = { ...r, handle }; break; }
  try { await openFileRecord(rec || store.newFileRecord(handle), true); toast(`Opened ${handle.name}`); }
  catch (err) { toast("Couldn't open: " + err.message, true); }
}
async function openDialog() {
  const { projects, templates } = await store.list();
  const files = BROWSER ? await store.fileRecords() : [];
  $("#openPick").hidden = !BROWSER;
  $("#openPick").textContent = store.canPickFile ? "Open a file from your computer…" : "Open a .ghant.json file…";
  $("#fileHead").hidden = $("#fileList").hidden = !files.length;
  $("#fileList").innerHTML = files.map(f =>
    `<button type="button" data-file="${esc(f.id)}"><span>📄 ${esc(f.fileName)}</span><small>${String(f.modified || "").replace("T", " ")}</small></button>`).join("");
  $("#storeHead").textContent = !BROWSER ? "Saved charts" : S.info.folder.state === "connected" ? `In your folder “${S.info.folder.name}”` : "Kept in this browser";
  $("#openList").innerHTML = projects.length ? projects.map(p =>
    `<button type="button" data-open="${esc(p.name)}"><span>${esc(p.name)}</span><small>${String(p.modified).replace("T", " ")}</small></button>`).join("")
    : `<div class="empty">No saved charts yet.</div>`;
  $("#tplList").innerHTML = templates.map(t => `<button type="button" data-tpl="${esc(t)}"><span>${esc(t)}</span><small>template</small></button>`).join("")
    + `<button type="button" data-blank="1"><span>Blank chart</span><small>empty</small></button>`;
  $("#openDlg").showModal();
}
$("#openDlg").addEventListener("click", async e => {
  const b = e.target.closest("button"); if (!b || b.value === "cancel") return;
  if (!(b.dataset.open || b.dataset.tpl || b.dataset.blank || b.dataset.file || b.id === "openPick")) return;
  $("#openDlg").close();
  if (!(await confirmDiscard())) return;
  try {
    if (b.id === "openPick") await openFromComputer();
    else if (b.dataset.file) await openFileRecord(await store.fileRecord(b.dataset.file), true);
    else if (b.dataset.open) await loadProject(b.dataset.open);
    else if (b.dataset.tpl) await loadProject(b.dataset.tpl, true);
    else newChart();
  } catch (err) { toast("Couldn't open: " + err.message, true); }
});
function newChart() {
  S.project = { name: null, tasks: [], header: blankHeader(), calendar: normCalendar(S.info?.preferences?.defaultCalendar), baselines: [], baselineId: null }; S.saved = false; S.dirty = false; S.sel = null; S.undo = []; S.redo = [];
  S.file = null; S.fileNeedsPerm = false;
  render(); showPaths(); scrollToDay(todayN());
  setHeaderOpen(true);
  setTimeout(() => $("#hProjectName").focus(), 50);
}

function depText(t, sep = " ") {
  const idx = id => S.project.tasks.findIndex(x => x.id === id) + 1;
  return t.deps.map(d => { const m = linkOf(t, d);
    return idx(d) + (m.type === "SS" || m.lag ? `${m.type}${m.lag ? (m.lag > 0 ? "+" : "") + m.lag + "d" : ""}` : ""); }).join(sep);
}
function toCSV() {
  const q = v => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const idx = id => S.project.tasks.findIndex(t => t.id === id) + 1;
  const B = activeBaseline();
  const rows = [["Stage Gate", "#", "Name", "Owner", "Function", "Status", "Start", "End", "Days", "Progress %", "Milestone", "Group", "Parent #", "Dependencies #", "Risk / Blocker", "Notes",
    ...(B ? ["Baseline Start", "Baseline End", "Slip (working days)"] : [])]];
  S.project.tasks.forEach((t, i) => {
    const [s, e] = span(t), b = B && baseOf(t, B), sl = B ? slipOf(t, B) : null;
    rows.push([t.gate, i + 1, t.name, t.owner, t.func, statusOf(t), dstr(s), dstr(e), durOf(t), t.group ? groupProgress(t) : t.progress,
      t.milestone ? "yes" : "", t.group ? "yes" : "", t.parent ? idx(t.parent) : "", depText(t), t.risk, t.notes,
      ...(B ? [b ? b.start : "", b ? b.end : "", b ? sl : "new"] : [])]);
  });
  const h = S.project.header || blankHeader();
  const top = [["Project Name", h.projectName], ["SKU", h.sku], ["Launch Date", h.launchDate], ["Confirmed Channels", h.channels.join("; ")],
    ["Last Update", h.lastUpdate], ["Description", h.description], ["Work Calendar", calSummary()],
    ...(B ? [["Baseline", `${B.name} (saved ${B.savedAt.replace("T", " ")})`]] : []), []];
  return [...top, ...rows].map(r => r.map(q).join(",")).join("\r\n");
}
function toXlsx() {
  const B = activeBaseline();
  const tasks = S.project.tasks.map((t, i) => {
    const [s, e] = span(t);
    const b = B && baseOf(t, B);
    return { num: i + 1, name: t.name, depth: depth(t), owner: t.owner, start: s, end: e, days: durOf(t),
      progress: t.group ? groupProgress(t) : t.progress, milestone: !!t.milestone, group: !!t.group,
      deps: depText(t), notes: t.notes, color: t.color,
      func: t.func, status: statusOf(t), risk: t.risk, gate: t.gate,
      critical: S.showCritical ? isCritical(t) : undefined,
      base: B ? (b ? { start: dnum(b.start), end: dnum(b.end), slip: slipOf(t, B) } : { slip: null }) : undefined };
  });
  const h = S.project.header || blankHeader();
  return window.GhantXlsx.build({ title: h.projectName || S.project.name || "Untitled", tasks, today: todayN(),
    header: { ...h, launch: h.launchDate ? dnum(h.launchDate) : null, updated: h.lastUpdate ? dnum(h.lastUpdate) : null,
      calendar: calSummary(), baseline: B ? `${B.name} (saved ${B.savedAt.replace("T", " ")})` : "",
      critical: S.showCritical ? (() => { const ci = criticalInfo(); return ci.set.size ? `${ci.set.size} tasks on the critical path` + (ci.toLaunch ? `, ${ci.buffer >= 0 ? ci.buffer + " working days of slack before launch" : -ci.buffer + " working days late for launch"}` : "") : ""; })() : "" } });
}
async function exportAs(fmt) {
  const content = fmt === "csv" ? toCSV() : fmt === "xlsx" ? toXlsx()
    : JSON.stringify({ ...S.project, name: S.project.name || "Untitled" }, null, 2);
  try {
    const r = await store.exportFile(S.project.name || "Untitled", fmt, content);
    if (r.downloaded) return toast(`Downloaded ${r.downloaded}`);
    if (BROWSER) return ask("Exported", `Saved to:\n<code>${esc(r.path)}</code>`, { cancel: null });
    await ask("Exported", `Saved to:\n<code>${esc(r.path)}</code>`, { ok: "Open folder", cancel: "Close" })
      && store.openFolder("exports");
  } catch (err) { toast("Export failed: " + err.message, true); }
}
$("#importFile").addEventListener("change", async e => {
  const f = e.target.files[0]; e.target.value = "";
  if (!f || !(await confirmDiscard())) return;
  try {
    const data = JSON.parse(await f.text());
    if (!Array.isArray(data.tasks)) throw new Error("no 'tasks' list in file");
    S.project = normalize(data);
    S.project.name = null; S.saved = false; S.dirty = true; S.undo = []; S.redo = []; S.sel = null;
    render(); toast(`Imported ${S.project.tasks.length} tasks — click Save to keep it`);
  } catch (err) { toast("Import failed: " + err.message, true); }
});

// ---------------------------------------------------------------- upload CSV (spreadsheet -> chart)
let csvState = null;                       // { file, read, map }
function openCsvPicker() { $("#csvFile").click(); }
function downloadCsvTemplate() {
  const blob = new Blob([window.GhantCSV.template()], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: "Ghant CSV template.csv" });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  toast("Downloaded the CSV template");
}
$("#csvFile").addEventListener("change", async e => {
  const f = e.target.files[0]; e.target.value = "";
  if (!f) return;
  if (/\.(xlsx|xls|xlsm|numbers|ods)$/i.test(f.name)) {
    return ask("Save it as CSV first", `“${esc(f.name)}” is a spreadsheet file. Ghant reads CSV files.\n\n` +
      `In Excel: <b>File → Save As</b>, choose <b>CSV UTF-8 (Comma delimited)</b>, then upload that file.\n` +
      `In Google Sheets: <b>File → Download → Comma-separated values (.csv)</b>.`, { cancel: null });
  }
  let text;
  try {
    const buf = await f.arrayBuffer();
    text = new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    text = new TextDecoder("windows-1252").decode(await f.arrayBuffer());   // older Excel "CSV" exports
  }
  const read = window.GhantCSV.read(text);
  if (!read.rows.length) return toast("That file has no rows to import", true);
  csvState = { file: f.name, read, map: window.GhantCSV.guess(read.headers) };
  const d = $("#csvForm");
  d.dateFormat.value = window.GhantCSV.detectDateFormat(read.rows, csvState.map);
  d.mode.value = "new";
  // one dropdown per Ghant field, pre-set to the guessed column
  const opts = `<option value="-1">— not used —</option>` + read.headers.map((h, i) => `<option value="${i}">${esc(h)}</option>`).join("");
  const MORE = ["wbs", "id", "milestone", "group", "color"];       // rarely needed: tucked under "More columns"
  const row = fl => `<label class="csv-row"><span>${esc(fl.label)}${fl.key === "name" ? " *" : ""}</span><select data-field="${fl.key}">${opts}</select></label>`;
  $("#csvMap").innerHTML = window.GhantCSV.FIELDS.filter(fl => !MORE.includes(fl.key)).map(row).join("");
  $("#csvMapMore").innerHTML = window.GhantCSV.FIELDS.filter(fl => MORE.includes(fl.key)).map(row).join("");
  for (const sel of $("#csvDlg").querySelectorAll(".csv-map select")) sel.value = String(csvState.map[sel.dataset.field] ?? -1);
  $("#csvFileName").textContent = f.name;
  csvPreview();
  $("#csvDlg").returnValue = "";
  $("#csvDlg").showModal();
});
function rememberImported(tasks) {
  for (const t of tasks) {
    rememberChoice("owners", t.owner); rememberChoice("funcs", t.func);
    if (t.gate && !GATES.includes(canonGate(t.gate))) rememberChoice("gates", t.gate);
  }
}
function csvConvert() {
  const d = $("#csvForm");
  for (const sel of $("#csvDlg").querySelectorAll(".csv-map select")) csvState.map[sel.dataset.field] = Number(sel.value);
  return window.GhantCSV.toTasks(csvState.read.rows, csvState.map, { dateFormat: d.dateFormat.value, today: dstr(todayN()),
    endFromDays: (st, n) => dstr(endFromDur(dnum(st), n)), startFromDays: (en, n) => dstr(startFromDur(dnum(en), n)) });
}
function csvPreview() {
  if (!csvState) return;
  if (Number($('#csvMap select[data-field="name"]').value) < 0) {
    $("#csvPreview").innerHTML = `<p class="csv-warn">Choose which column holds the task names.</p>`;
    $("#csvGo").disabled = true; $("#csvGo").textContent = "Import";
    return;
  }
  const { tasks, warnings, skipped } = csvConvert();
  const show = tasks.slice(0, 8);
  const byId = new Map(tasks.map(t => [t.id, t]));
  const depthOf = t => { let d = 0, p = t.parent; while (p && d < 10) { d++; p = byId.get(p)?.parent; } return d; };
  $("#csvPreview").innerHTML =
    `<table class="csv-table"><thead><tr><th>Gate</th><th>Task</th><th>Start</th><th>End</th><th>Owner</th><th>Function</th><th>Status</th></tr></thead><tbody>` +
    show.map(t => `<tr><td>${esc(t.gate || "")}</td><td style="padding-left:${6 + depthOf(t) * 12}px"><span class="dot${t.milestone ? " ms" : ""}" style="background:${t.color}"></span>${t.group ? "<b>" : ""}${esc(t.name)}${t.group ? "</b>" : ""}</td>` +
      `<td>${fmtShort(t.start)}</td><td>${fmtShort(t.end)}</td><td>${esc(t.owner)}</td><td>${esc(t.func)}</td><td>${statusPill(t.status)}</td></tr>`).join("") +
    `</tbody></table>` +
    (tasks.length > show.length ? `<p class="note">…and ${tasks.length - show.length} more.</p>` : "") +
    (skipped.length ? `<p class="note">${skipped.length} row${skipped.length > 1 ? "s" : ""} with no task name will be skipped.</p>` : "") +
    (warnings.length ? `<details class="csv-warn"><summary>${warnings.length} thing${warnings.length > 1 ? "s" : ""} to check</summary><ul>${warnings.slice(0, 50).map(w => `<li>${esc(w)}</li>`).join("")}</ul></details>` : "");
  $("#csvGo").disabled = !tasks.length;
  $("#csvGo").textContent = `Import ${tasks.length} task${tasks.length === 1 ? "" : "s"}`;
}
$("#csvForm").addEventListener("change", csvPreview);
$("#csvTemplateLink").addEventListener("click", e => { e.preventDefault(); downloadCsvTemplate(); });
$("#csvDlg").addEventListener("close", async () => {
  if ($("#csvDlg").returnValue !== "import" || !csvState) { csvState = null; return; }
  const { tasks, warnings } = csvConvert();
  const mode = $("#csvForm").mode.value, file = csvState.file;
  const csvState0 = { ...csvState, dateFormat: $("#csvForm").dateFormat.value };
  csvState = null;
  if (!tasks.length) return;
  if (mode === "add") {
    const before = snapshot();
    S.project.tasks.push(...tasks);
    S.project = normalize(S.project);
    rememberImported(tasks);
    commit(before);
  } else {
    if (!(await confirmDiscard())) return;
    const header = window.GhantCSV.readHeader(csvState0.read.pre, csvState0.dateFormat);
    S.project = normalize({ name: null, tasks, header });
    rememberImported(S.project.tasks);
    if (!S.project.header.projectName) S.project.header.projectName = file.replace(/\.(csv|tsv|txt)$/i, "");
    S.project.header.lastUpdate = dstr(todayN());
    S.project.name = store.safeName(S.project.header.projectName);
    S.saved = false; S.dirty = true; S.sel = null; S.undo = []; S.redo = []; S.file = null; S.fileNeedsPerm = false;
    render(); showPaths();
    scrollToDay(Math.min(...S.project.tasks.map(t => span(t)[0])));
  }
  updateTitle();
  toast(`Imported ${tasks.length} task${tasks.length === 1 ? "" : "s"}${warnings.length ? ` (${warnings.length} to check)` : ""}. Click Save to keep it`);
});

// ---------------------------------------------------------------- view bar: search, filters, critical path, baseline, calendar
const FILTER_DEFS = {
  status: { label: "Status", options: () => STATUSES.map(s => [s, s]) },
  func: { label: "Function", options: () => [...choices("func").map(v => [v, v]), ["", "(no function)"]] },
  gate: { label: "Stage Gate", options: () => [...[...GATES, ...choices("gate")].map(v => [v, v]), ["", "(no gate)"]] },
};
function clearFilters(redraw = true) {
  S.filters = { q: "", status: new Set(), func: new Set(), gate: new Set(), pastDue: false, critOnly: false };
  const q = $("#fSearch"); if (q) q.value = "";
  if (redraw) render();
}
function renderViewBar() {
  const f = S.filters;
  for (const k of Object.keys(FILTER_DEFS)) {
    const b = $(`.fdrop[data-f="${k}"] .fbtn`), n = f[k].size;
    b.textContent = `${FILTER_DEFS[k].label}${n ? ` (${n})` : ""} ▾`;
    b.classList.toggle("on", n > 0);
  }
  $("#fPastDue").checked = f.pastDue; $("#fCrit").checked = f.critOnly;
  $("#fClear").hidden = !filterActive();
  if (narrowing()) {
    const total = S.project.tasks.filter(t => !t.group).length;
    visibleTasks();
    const shown = [...S.matched].filter(id => !byId(id)?.group).length;
    $("#fCount").textContent = `Showing ${shown} of ${total} tasks`;
  } else $("#fCount").textContent = "";
  // critical path summary
  $("#critBtn").classList.toggle("on", !!S.showCritical);
  if (S.showCritical) {
    const ci = criticalInfo(), n = ci.set.size;
    $("#critNote").innerHTML = !n ? "No tasks to analyse" :
      `${n} task${n === 1 ? "" : "s"} on the critical path · ` + (ci.toLaunch
        ? (ci.buffer > 0 ? `<b>${ci.buffer}</b> working day${ci.buffer === 1 ? "" : "s"} of slack before launch`
          : ci.buffer === 0 ? `<b>no slack</b> before launch` : `<b class="bad">${-ci.buffer} working day${ci.buffer === -1 ? "" : "s"} late</b> for launch`)
        : `drives the project end date`);
    $("#critNote").title = $("#critNote").textContent;
    $("#critNote").hidden = false;
  } else $("#critNote").hidden = true;
  // baseline picker
  const bs = S.project.baselines || [];
  $("#baseSel").innerHTML = `<option value="">No baseline</option>` +
    bs.map(b => `<option value="${esc(b.id)}">Baseline: ${esc(b.name)}</option>`).join("") +
    `<option value="__save">＋ Save current plan as a baseline…</option>` +
    (bs.length ? `<option value="__del">Delete a baseline…</option>` : "");
  $("#baseSel").value = activeBaseline() ? S.project.baselineId : "";
  $("#calBtn").textContent = `📅 ${calSummary()}`;
}
$("#fSearch").addEventListener("input", e => { S.filters.q = e.target.value.trim(); render(); });
$("#fPastDue").addEventListener("change", e => { S.filters.pastDue = e.target.checked; render(); });
$("#fCrit").addEventListener("change", e => { S.filters.critOnly = e.target.checked; render(); });
$("#fClear").addEventListener("click", () => clearFilters());
// multi-choice filter menus
document.querySelectorAll(".fdrop").forEach(drop => {
  const k = drop.dataset.f, pop = drop.querySelector(".fpop");
  drop.querySelector(".fbtn").addEventListener("click", e => {
    e.stopPropagation();
    const open = pop.hidden;
    document.querySelectorAll(".fpop").forEach(p => (p.hidden = true));
    if (!open) return;
    pop.innerHTML = FILTER_DEFS[k].options().map(([v, label]) =>
      `<label class="fopt"><input type="checkbox" value="${esc(v)}"${S.filters[k].has(v) ? " checked" : ""}> ${esc(label)}</label>`).join("") +
      `<div class="fpop-foot"><button type="button" data-clear="1">Clear</button></div>`;
    pop.hidden = false;
  });
  pop.addEventListener("click", e => e.stopPropagation());
  pop.addEventListener("change", e => {
    const v = e.target.value; e.target.checked ? S.filters[k].add(v) : S.filters[k].delete(v); render();
  });
  pop.addEventListener("click", e => { if (e.target.dataset.clear) { S.filters[k].clear(); pop.hidden = true; render(); } });
});
document.addEventListener("click", () => document.querySelectorAll(".fpop").forEach(p => (p.hidden = true)));
$("#critBtn").addEventListener("click", () => { S.showCritical = !S.showCritical; prefs({ showCritical: S.showCritical }); render(); });
$("#baseSel").addEventListener("change", async e => {
  const v = e.target.value;
  if (v === "__save") {
    const gateNow = (() => { const g = S.project.tasks.filter(t => t.gate && span(t)[0] <= todayN()).map(t => t.gate);
      return g.length ? g.at(-1) : ""; })();
    const name = await ask("Save a baseline", "Freezes today's plan so you can see how dates move from here. " +
      "Faded bars show the baselined dates, and a Slip column shows how many working days each task has moved.\n\nName it after the approval, for example:", { input: `${gateNow ? gateNow + " approval" : "Baseline"} · ${fmtShort(dstr(todayN()))}`, ok: "Save baseline" });
    if (name) { saveBaseline(name); toast(`Baseline “${name}” saved`); } else renderViewBar();
    return;
  }
  if (v === "__del") {
    const bs = S.project.baselines;
    const name = await ask("Delete a baseline", `Type the name of the baseline to delete:\n${bs.map(b => `• ${esc(b.name)}`).join("\n")}`, { input: activeBaseline()?.name || bs[0].name, ok: "Delete" });
    const b = name && bs.find(x => x.name.toLowerCase() === name.toLowerCase());
    if (b) { S.project.baselines = bs.filter(x => x !== b); if (S.project.baselineId === b.id) S.project.baselineId = null; markDirty(false); toast(`Deleted baseline “${b.name}”`); }
    else if (name) toast("No baseline with that name", true);
    render(); return;
  }
  S.project.baselineId = v || null; markDirty(false); render();
});

// ---------------------------------------------------------------- work calendar window
function openCalendar() {
  const c = cal(), f = $("#calForm");
  f.useWorkdays.checked = c.useWorkdays;
  for (const b of f.querySelectorAll("[name=wd]")) b.checked = c.workdays.includes(Number(b.value));
  calDraft = c.holidays.map(h => ({ ...h }));
  renderHolidays();
  f.newDate.value = ""; f.newName.value = "";
  const y = new Date().getFullYear();
  $("#calUS").textContent = `＋ Add US federal holidays ${y}–${y + 1}`;
  $("#calDlg").returnValue = ""; $("#calDlg").showModal();
}
let calDraft = [];
function renderHolidays() {
  calDraft.sort((a, b) => a.date.localeCompare(b.date));
  $("#holList").innerHTML = calDraft.length ? calDraft.map((h, i) =>
    `<div class="hol"><span class="hd">${fmtLong(dnum(h.date))}</span><span class="hn">${esc(h.name || "Holiday")}</span><button type="button" class="chip-x" data-i="${i}" title="Remove">×</button></div>`).join("")
    : `<div class="muted">No holidays yet.</div>`;
}
$("#holList").addEventListener("click", e => { const x = e.target.closest(".chip-x"); if (x) { calDraft.splice(Number(x.dataset.i), 1); renderHolidays(); } });
$("#calAdd").addEventListener("click", () => {
  const f = $("#calForm");
  if (!f.newDate.value) return toast("Pick a date first", true);
  if (!calDraft.some(h => h.date === f.newDate.value)) calDraft.push({ date: f.newDate.value, name: f.newName.value.trim() || "Holiday" });
  f.newDate.value = ""; f.newName.value = ""; renderHolidays();
});
$("#calUS").addEventListener("click", () => {
  const y = new Date().getFullYear();
  for (const h of [...usHolidays(y), ...usHolidays(y + 1)]) if (!calDraft.some(x => x.date === h.date)) calDraft.push(h);
  renderHolidays();
});
$("#calDlg").addEventListener("close", () => {
  if ($("#calDlg").returnValue !== "ok") return;
  const f = $("#calForm");
  S.project.calendar = normCalendar({
    useWorkdays: f.useWorkdays.checked,
    workdays: [...f.querySelectorAll("[name=wd]:checked")].map(b => Number(b.value)),
    holidays: calDraft,
  });
  if (f.makeDefault.checked) prefs({ defaultCalendar: S.project.calendar });
  const before = snapshot();
  if ($("#autoSched").checked) autoSchedule();
  if (before !== snapshot()) { S.undo.push(before); S.redo = []; }
  markDirty(); render();
  toast(`Work calendar: ${calSummary()}`);
});

// ---------------------------------------------------------------- several tasks at once: bulk edit, duplicate, delete
function selectedIds() { return S.selSet.size ? [...S.selSet] : S.sel ? [S.sel] : []; }
function renderBulkBar() {
  const n = S.selSet.size;
  $("#bulkBar").hidden = n < 2;
  if (n >= 2) $("#bulkCount").textContent = `${n} tasks selected`;
}
function openBulk() {
  const ids = selectedIds(); if (!ids.length) return;
  const f = $("#bulkForm");
  const fill = (name, values, none) => {
    f[name].innerHTML = `<option value="__keep">— keep as is —</option><option value="">${none}</option>` +
      values.map(v => `<option value="${esc(v)}">${esc(v)}</option>`).join("") + `<option value="__new">＋ Add new…</option>`;
    f[name].value = "__keep"; f[name + "New"].hidden = true; f[name + "New"].value = "";
  };
  fill("owner", choices("owner"), "— no owner —");
  fill("func", choices("func"), "— no function —");
  fill("gate", [...GATES, ...choices("gate")], "— no gate —");
  f.status.value = "__keep"; f.progress.value = ""; f.shift.value = "0"; f.color.value = "__keep";
  $("#bulkTitle").textContent = `Edit ${ids.length} task${ids.length === 1 ? "" : "s"} together`;
  $("#bulkDlg").returnValue = ""; $("#bulkDlg").showModal();
}
for (const name of ["owner", "func", "gate"]) $(`#bulkForm [name=${name}]`).addEventListener("change", e => {
  const inp = $(`#bulkForm [name=${name}New]`); inp.hidden = e.target.value !== "__new"; if (!inp.hidden) inp.focus();
});
$("#bulkDlg").addEventListener("close", () => {
  if ($("#bulkDlg").returnValue !== "ok") return;
  const f = $("#bulkForm"), ids = selectedIds(), before = snapshot();
  const val = name => f[name].value === "__new" ? f[name + "New"].value.trim() : f[name].value;
  const shift = Math.round(Number(f.shift.value) || 0);
  for (const id of ids) {
    const t = byId(id); if (!t) continue;
    if (f.owner.value !== "__keep" && !t.group) { t.owner = val("owner"); rememberChoice("owners", t.owner); }
    if (f.func.value !== "__keep") { t.func = val("func"); rememberChoice("funcs", t.func); }
    if (f.gate.value !== "__keep") { t.gate = canonGate(val("gate")); if (t.gate && !GATES.includes(t.gate)) rememberChoice("gates", t.gate); }
    if (f.status.value !== "__keep" && !t.group) { t.status = f.status.value; if (t.status === "Complete") t.progress = 100; }
    if (f.progress.value !== "" && !t.group) { t.progress = clamp(Math.round(Number(f.progress.value)), 0, 100); if (t.progress >= 100 && t.status === "On Track") t.status = "Complete"; }
    if (f.color.value !== "__keep") t.color = f.color.value;
    if (shift && !t.group) {
      const s0 = dnum(t.start), dur = t.milestone ? 0 : workDur(s0, dnum(t.end));
      const ns = cal().useWorkdays ? addWork(nextWork(s0), shift) : s0 + shift;
      t.start = dstr(ns); t.end = dstr(t.milestone ? ns : cal().useWorkdays ? endFromDur(ns, dur) : dnum(t.end) + shift);
    }
  }
  commit(before);
  toast(`Updated ${ids.length} task${ids.length === 1 ? "" : "s"}`);
});
// copies of the selected tasks (a phase comes with everything inside it); links between copied tasks are kept
function duplicateSelected() {
  const ids = selectedIds(); if (!ids.length) return toast("Select a task to duplicate", true);
  const ts = S.project.tasks, before = snapshot();
  const chosen = new Set();
  for (const id of ids) { chosen.add(id); for (const d of descendants(id)) chosen.add(d.id); }
  const tops = ts.filter(t => chosen.has(t.id) && !(t.parent && chosen.has(t.parent)));
  const map = new Map();
  for (const t of ts) if (chosen.has(t.id)) map.set(t.id, uid() + Math.random().toString(36).slice(2, 4));
  const copies = [];
  for (const top of tops) {
    const block = [top, ...descendants(top.id)].sort((a, b) => ts.indexOf(a) - ts.indexOf(b));
    const clone = block.map(t => {
      const c = JSON.parse(JSON.stringify(t));
      c.id = map.get(t.id);
      if (t === top) c.name = `${t.name} (copy)`;
      c.parent = t.parent && map.has(t.parent) ? map.get(t.parent) : t.parent;
      c.deps = t.deps.map(d => map.get(d) || d);
      c.depMeta = Object.fromEntries(Object.entries(t.depMeta || {}).map(([k, v]) => [map.get(k) || k, v]));
      return c;
    });
    const at = Math.max(...block.map(x => ts.indexOf(x))) + 1;
    ts.splice(at, 0, ...clone);
    copies.push(...clone);
  }
  S.selSet = new Set(tops.map(t => map.get(t.id))); S.sel = [...S.selSet].at(-1);
  commit(before);
  renderBulkBar();
  toast(`Duplicated ${copies.length} task${copies.length === 1 ? "" : "s"}`);
}
function deleteSelected() {
  const ids = selectedIds(); if (!ids.length) return;
  if (ids.length === 1) return deleteTask(ids[0]);
  const before = snapshot();
  const kill = new Set();
  for (const id of ids) { kill.add(id); for (const d of descendants(id)) kill.add(d.id); }
  S.project.tasks = S.project.tasks.filter(t => !kill.has(t.id));
  for (const t of S.project.tasks) { t.deps = t.deps.filter(d => !kill.has(d)); for (const k of kill) delete t.depMeta?.[k]; }
  S.sel = null; S.selSet = new Set();
  commit(before);
  renderBulkBar();
  toast(`Deleted ${kill.size} tasks (Ctrl+Z to undo)`);
}
$("#bulkForm").color.innerHTML += SWATCHES.map(([c, n]) => `<option value="${c}">${n}</option>`).join("");
$("#bulkEdit").addEventListener("click", openBulk);
$("#bulkDup").addEventListener("click", duplicateSelected);
$("#bulkDel").addEventListener("click", deleteSelected);
$("#bulkClear").addEventListener("click", () => select(null));

// ---------------------------------------------------------------- run code against another chart (templates, portfolio)
function withProject(p, fn) {
  const prev = S.project, prevRev = S.rev;
  S.project = p; S.rev = (S.rev || 0) + 1000;
  try { return fn(); } finally { S.project = prev; S.rev = prevRev + 1; }
}
const clone = o => JSON.parse(JSON.stringify(o));
function myCalendar() { return normCalendar(S.info?.preferences?.defaultCalendar); }

// ---------------------------------------------------------------- templates
// A built-in template (rows of name / working days / function / links) laid out on the working-day calendar.
function builtinData(def) {
  const p = { name: def.name, tasks: [], header: { ...blankHeader(), ...(def.header || {}) }, calendar: myCalendar() };
  return withProject(p, () => {
    const base = nextWork(dnum("2027-01-04"));
    let phase = null, launchId = null;
    for (const [id, name, days, func, deps, o = {}] of def.rows) {
      if (o.phase) { phase = id; p.tasks.push({ id, name, group: true, start: dstr(base), end: dstr(base), parent: null, deps: [], func, gate: o.gate || "", color: def.colors[func] || "#64748b" }); continue; }
      if (o.top) phase = null;
      const t = { id, name, milestone: days === 0, start: dstr(base), end: dstr(base), parent: phase, func, gate: o.gate || (phase && p.tasks.find(x => x.id === phase).gate) || "",
        color: days === 0 ? "#e0a100" : def.colors[func] || "#4f7cff", deps: [], depMeta: {}, _days: days };
      for (const tok of deps.split(/\s+/).filter(Boolean)) {
        const [ref, how] = tok.split(":");
        t.deps.push(ref);
        const m = (how || "").match(/^(FS|SS)([+-]\d+)?$/);
        if (m && (m[1] === "SS" || m[2])) t.depMeta[ref] = { type: m[1], lag: Number(m[2] || 0) };
      }
      if (o.launch) launchId = id;
      p.tasks.push(t);
    }
    for (const t of p.tasks) {                         // forward pass: each task starts when its links allow
      if (t.group) continue;
      const s = t.deps.length ? nextWork(needOf(t)) : base;
      t.start = dstr(s); t.end = dstr(t.milestone ? s : endFromDur(s, t._days)); delete t._days;
    }
    for (const t of p.tasks) if (t.group) { const [s, e] = span(t); t.start = dstr(s); t.end = dstr(e); }
    if (launchId) p.header.launchDate = byId(launchId).start;
    p.template = { anchor: def.anchor, launchTask: launchId, description: def.description, builtin: def.id };
    return p;
  });
}
function launchTaskOf(p) {
  const L = p.header?.launchDate;
  return p.tasks.find(t => t.id === p.template?.launchTask) ||
    p.tasks.find(t => t.milestone && L && t.start === L) ||
    p.tasks.find(t => t.milestone && /launch|on.?shelf|go.?live|release/i.test(t.name)) || null;
}
// Move a template's plan so its launch lands on `date` (mode "launch") or so it starts on `date` (mode "start"),
// keeping every task's working-day length and spacing.
function scheduleTemplate(tpl, mode, date, { keepOwners = false } = {}) {
  const p = normalize(clone(tpl));
  p.calendar = myCalendar();
  return withProject(p, () => {
    const real = p.tasks.filter(t => !t.group);
    if (!real.length) return p;
    const lt = launchTaskOf(p);
    const oldAnchor = mode === "launch" && (lt || p.header.launchDate) ? dnum(lt ? lt.start : p.header.launchDate) : Math.min(...real.map(t => dnum(t.start)));
    const lo = Math.min(oldAnchor, ...real.map(t => dnum(t.start))) - 30, hi = Math.max(oldAnchor, ...real.map(t => dnum(t.end))) + 30;
    const ord = new Map(); let c = 0;
    for (let n = lo; n <= hi; n++) { if (isWork(n)) c++; ord.set(n, c); }
    const O = n => ord.get(nextWork(n)) ?? 0;
    const plan = real.map(t => ({ t, off: O(dnum(t.start)) - O(oldAnchor), dur: t.milestone ? 0 : workDur(dnum(t.start), dnum(t.end)) }));
    const newAnchor = nextWork(dnum(date));
    for (const { t, off, dur } of plan) {
      const s = addWork(newAnchor, off);
      t.start = dstr(s); t.end = dstr(t.milestone ? s : endFromDur(s, Math.max(1, dur)));
    }
    for (const t of p.tasks) {
      t.progress = 0; t.status = "On Track"; t.risk = ""; t.collapsed = false;
      if (!keepOwners) t.owner = "";
    }
    p.baselines = []; p.baselineId = null;
    const lt2 = launchTaskOf(p);
    p.header = { ...blankHeader(), description: p.header?.description || "", channels: p.header?.channels || [],
      launchDate: mode === "launch" ? dstr(newAnchor) : lt2 ? lt2.start : "" };
    delete p.template; delete p.saved; delete p.zoom;
    return p;
  });
}
const planSpan = p => { const r = p.tasks.filter(t => !t.group); return r.length ? [Math.min(...r.map(t => dnum(t.start))), Math.max(...r.map(t => dnum(t.end)))] : null; };

let tplChosen = null;           // { name, data, kind: "builtin" | "yours" }
async function openTemplatePicker() {
  const mine = await store.listUserTemplates().catch(() => []);
  const card = (kind, key, name, desc, extra = "") => `<button type="button" class="tcard" data-kind="${kind}" data-key="${esc(key)}">
      <span class="tname">${esc(name)}</span><span class="tdesc">${esc(desc)}</span>${extra}</button>`;
  $("#tplBuiltin").innerHTML = window.GhantTemplates.map(d => card("builtin", d.id, d.name, d.description)).join("");
  $("#tplMine").innerHTML = mine.length ? mine.map(t => `<div class="tcard-wrap">${card("yours", t.name, t.name, t.description || `${t.tasks} tasks`)}` +
    `<button type="button" class="chip-x tdel" data-del="${esc(t.name)}" title="Delete this template">×</button></div>`).join("")
    : `<p class="muted">None yet. Open any chart and use <b>More → Save as template…</b> to reuse its tasks, links and durations.</p>`;
  $("#tplPickDlg").returnValue = ""; $("#tplPickDlg").showModal();
}
$("#tplPickDlg").addEventListener("click", async e => {
  const del = e.target.closest("[data-del]");
  if (del) {
    if (await ask("Delete template?", `Delete your template “${esc(del.dataset.del)}”? Charts made from it are not affected.`, { ok: "Delete" })) {
      await store.deleteUserTemplate(del.dataset.del); toast("Template deleted");
    }
    if (!$("#tplPickDlg").open) openTemplatePicker(); else openTemplatePicker();
    return;
  }
  const c = e.target.closest(".tcard"); if (!c) return;
  $("#tplPickDlg").close();
  try {
    if (c.dataset.kind === "builtin") {
      const def = window.GhantTemplates.find(d => d.id === c.dataset.key);
      if (def.example) { if (await confirmDiscard()) { await loadProject("Sample Project", true); S.dirty = false; updateTitle(); } return; }
      tplChosen = { name: def.name, data: builtinData(def), kind: "builtin" };
    } else {
      tplChosen = { name: c.dataset.key, data: await store.loadUserTemplate(c.dataset.key), kind: "yours" };
    }
    openTemplateSetup();
  } catch (err) { toast("Couldn't open that template: " + err.message, true); }
});
function openTemplateSetup() {
  const f = $("#tplSetupForm"), d = tplChosen.data;
  const hasLaunch = !!(launchTaskOf(normalize(clone(d))) || d.header?.launchDate);
  $("#tplSetupTitle").textContent = `New project from “${tplChosen.name}”`;
  f.projectName.value = ""; f.sku.value = "";
  $("#tplModeLaunch").hidden = !hasLaunch;
  f.mode.value = hasLaunch && d.template?.anchor !== "start" ? "launch" : "start";
  const len = (() => { const sp = withProject(normalize(clone(d)), () => planSpan(S.project)); return sp ? sp[1] - sp[0] : 60; })();
  f.date.value = f.mode.value === "launch" ? dstr(nextWork(todayN() + len + 14)) : dstr(nextWork(todayN()));
  const owners = d.tasks.some(t => t.owner);
  $("#tplKeepOwners").hidden = !owners; f.keepOwners.checked = false;
  tplPreview();
  $("#tplSetupDlg").returnValue = ""; $("#tplSetupDlg").showModal();
  setTimeout(() => f.projectName.focus(), 30);
}
function tplPreview() {
  const f = $("#tplSetupForm");
  $("#tplDateLabel").textContent = f.mode.value === "launch" ? "Launch date" : "Start date";
  if (!f.date.value) { $("#tplPreview").textContent = ""; return; }
  const p = scheduleTemplate(tplChosen.data, f.mode.value, f.date.value);
  const sp = withProject(p, () => planSpan(p));
  if (!sp) { $("#tplPreview").textContent = ""; return; }
  const weeks = Math.round((sp[1] - sp[0]) / 7);
  const n = p.tasks.filter(t => !t.group).length;
  let msg = `${n} tasks · runs <b>${fmtLong(sp[0])}</b> → <b>${fmtLong(sp[1])}</b> (about ${weeks} weeks)` +
    (p.header.launchDate ? ` · launch <b>${fmtLong(dnum(p.header.launchDate))}</b>` : "");
  if (sp[0] < todayN()) msg += `<br><span class="bad">⚠ That would have started ${fmtLong(sp[0])}, which has already passed. Pick a later launch date, or plan to shorten some tasks.</span>`;
  $("#tplPreview").innerHTML = msg;
}
$("#tplSetupForm").addEventListener("input", tplPreview);
$("#tplSetupForm").addEventListener("change", tplPreview);
$("#tplSetupDlg").addEventListener("close", async () => {
  if ($("#tplSetupDlg").returnValue !== "ok" || !tplChosen) return;
  const f = $("#tplSetupForm");
  if (!(await confirmDiscard())) return;
  const p = scheduleTemplate(tplChosen.data, f.mode.value, f.date.value || dstr(todayN()), { keepOwners: f.keepOwners.checked });
  p.header.projectName = f.projectName.value.trim() || tplChosen.name;
  p.header.sku = f.sku.value.trim();
  p.header.lastUpdate = dstr(todayN());
  S.project = p;
  S.project.name = store.safeName(p.header.projectName);
  S.saved = false; S.dirty = true; S.sel = null; S.selSet = new Set(); S.undo = []; S.redo = []; S.file = null; S.fileNeedsPerm = false;
  render(); showPaths(); setHeaderOpen(true);
  const sp = planSpan(p); if (sp) scrollToDay(sp[0]);
  toast(`Created “${p.header.projectName}” from the template. Click Save to keep it`);
});
$("#tplSetupForm").addEventListener("keydown", e => {
  if (e.key === "Enter" && e.target.tagName === "INPUT") { e.preventDefault(); $("#tplSetupDlg").close("ok"); }
});
// save the open chart's tasks, links and durations as a reusable template
async function saveAsTemplate() {
  if (!S.project.tasks.length) return toast("Add some tasks first", true);
  const f = $("#saveTplForm");
  f.tname.value = S.project.header?.projectName ? `${S.project.header.projectName} template` : "My template";
  f.tdesc.value = ""; f.keepOwners.checked = false;
  $("#saveTplDlg").returnValue = ""; $("#saveTplDlg").showModal();
  setTimeout(() => f.tname.select(), 30);
}
$("#saveTplDlg").addEventListener("close", async () => {
  if ($("#saveTplDlg").returnValue !== "ok") return;
  const f = $("#saveTplForm"), name = f.tname.value.trim();
  if (!name) return;
  const d = clone(S.project);
  for (const t of d.tasks) { t.progress = 0; t.status = "On Track"; t.risk = ""; t.collapsed = false; if (!f.keepOwners.checked) t.owner = ""; }
  const lt = launchTaskOf(S.project);
  const data = { name, schema: 1, tasks: d.tasks, calendar: d.calendar, lists: f.keepOwners.checked ? d.lists : { ...d.lists, owners: [] },
    header: { ...blankHeader(), lastUpdate: "", description: d.header?.description || "", channels: d.header?.channels || [], launchDate: d.header?.launchDate || "" },
    template: { description: f.tdesc.value.trim(), saved: localIsoNow(), anchor: d.header?.launchDate ? "launch" : "start", launchTask: lt ? lt.id : null } };
  try {
    const exists = (await store.listUserTemplates()).some(t => t.name.toLowerCase() === store.safeName(name).toLowerCase());
    if (exists && !(await ask("Replace template?", `You already have a template called “${esc(name)}”. Replace it?`, { ok: "Replace" }))) return;
    await store.saveUserTemplate(name, data);
    toast(`Saved template “${name}”. Find it under New → Start from a template`);
  } catch (err) { toast("Couldn't save the template: " + err.message, true); }
});

// ---------------------------------------------------------------- start screen (shown when Ghant opens, and for New)
async function recentCharts() {
  const out = [];
  if (BROWSER) for (const r of await store.fileRecords().catch(() => [])) out.push({ kind: "file", id: r.id, name: r.header?.projectName || r.data?.header?.projectName || r.name, file: r.fileName, modified: String(r.modified || "") });
  for (const p of (await store.list().catch(() => ({ projects: [] }))).projects) out.push({ kind: "store", id: p.name, name: p.name, file: "", modified: String(p.modified || "") });
  return out.sort((a, b) => b.modified.localeCompare(a.modified));
}
async function openStart() {
  const rec = await recentCharts();
  $("#startRecent").innerHTML = rec.length ? rec.slice(0, 8).map(r =>
    `<button type="button" class="srec" data-kind="${r.kind}" data-id="${esc(r.id)}"><span>${r.kind === "file" ? "📄" : "💾"} ${esc(r.name)}${r.file ? ` <small class="muted">${esc(r.file)}</small>` : ""}</span><small class="muted">${esc(r.modified.replace("T", " ").slice(0, 16))}</small></button>`).join("")
    : `<p class="muted">Nothing saved yet. Your recent charts will show here.</p>`;
  $("#startOpenFile").hidden = !BROWSER;
  $("#startSkip").checked = !!S.info?.preferences?.skipStart;
  $("#startDlg").returnValue = ""; $("#startDlg").showModal();
}
$("#startDlg").addEventListener("click", async e => {
  const b = e.target.closest("button"); if (!b) return;
  const go = b.dataset.go, r = b.closest(".srec");
  if (!go && !r && b.id !== "startOpenFile" && b.id !== "startPortfolio") return;
  $("#startDlg").close();
  if (go === "template") return openTemplatePicker();
  if (go === "blank") { if (await confirmDiscard()) newChart(); return; }
  if (go === "csv") return openCsvPicker();
  if (b.id === "startPortfolio") return openPortfolio();
  if (b.id === "startOpenFile") { if (await confirmDiscard()) await openFromComputer(); return; }
  if (r) {
    if (!(await confirmDiscard())) return;
    try {
      if (r.dataset.kind === "file") await openFileRecord(await store.fileRecord(r.dataset.id), true);
      else await loadProject(r.dataset.id);
    } catch (err) { toast("Couldn't open: " + err.message, true); }
  }
});
$("#startSkip").addEventListener("change", e => prefs({ skipStart: e.target.checked }));

// ---------------------------------------------------------------- portfolio: every saved project in one view
let portRows = [], portSort = { key: "launch", dir: 1 }, portExtra = [];
function projectMetrics(data, src) {
  const p = normalize(clone(data));
  return withProject(p, () => {
    const h = p.header, real = p.tasks.filter(t => !t.group), live = real.filter(t => t.status !== "Not Required");
    const L = h.launchDate ? dnum(h.launchDate) : null;
    let w = 0, pr = 0;
    for (const t of live) { const [s, e] = span(t); const d = t.milestone ? 1 : Math.max(1, workDur(s, e)); w += d; pr += d * t.progress; }
    const open = live.filter(t => t.status !== "Complete").sort((a, b) => dnum(a.start) - dnum(b.start));
    const gate = (open.find(t => t.gate) || [...live].reverse().find(t => t.gate) || {}).gate || "";
    const off = live.filter(t => t.status === "Off Track").length, due = real.filter(isPastDue).length, risks = real.filter(t => t.risk).length;
    const ci = live.length ? criticalInfo() : null;
    const B = activeBaseline();
    let slip = null;
    if (B) { const ends = real.map(t => B.tasks[t.id]).filter(Boolean).map(b => dnum(b.end)); const sp = planSpan(p);
      if (ends.length && sp) { const be = Math.max(...ends), ae = sp[1]; slip = ae === be ? 0 : ae > be ? workDur(be + 1, ae) : -workDur(ae + 1, be); } }
    const sp = planSpan(p);
    const allDone = live.length && live.every(t => t.status === "Complete");
    const health = allDone ? "Complete" : (L != null && ci && ci.toLaunch && ci.buffer < 0) ? "Late" : (off || due) ? "At risk" : "On track";
    return { src, name: h.projectName || p.name || "Untitled", sku: h.sku, launch: L, gate, progress: w ? Math.round(pr / w) : 0,
      total: real.length, off, due, risks, slip, baseline: B ? B.name : "", buffer: ci && ci.toLaunch ? ci.buffer : null,
      updated: h.lastUpdate || (p.saved || "").slice(0, 10), start: sp ? sp[0] : null, end: sp ? sp[1] : null, health,
      channels: h.channels.join(", ") };
  });
}
async function gatherPortfolio() {
  const rows = [], seen = new Set();
  const cur = S.project.tasks.length ? S.project : null;
  if (BROWSER) for (const r of await store.fileRecords().catch(() => [])) {
    let data = null; try { data = await store.readFile(r, false); } catch { /* use the copy */ }
    data = data || r.data; if (!data) continue;
    if (S.file && S.file.id === r.id) data = S.project;
    seen.add("file:" + r.id);
    rows.push(projectMetrics(data, { kind: "file", id: r.id, label: r.fileName }));
  }
  for (const p of (await store.list().catch(() => ({ projects: [] }))).projects) {
    let data; try { data = await store.peek(p.name); } catch { continue; }
    if (!S.file && S.saved && S.project.name === p.name) data = S.project;
    rows.push(projectMetrics(data, { kind: "store", id: p.name, label: BROWSER ? (S.info.folder.state === "connected" ? "in your folder" : "in this browser") : "saved" }));
  }
  for (const x of portExtra) rows.push(projectMetrics(x.data, { kind: "extra", id: x.id, label: x.label }));
  if (cur && !S.saved) rows.unshift(projectMetrics(S.project, { kind: "current", id: "", label: "open now, not saved" }));
  return rows;
}
async function openPortfolio() {
  $("#portBody").innerHTML = `<tr><td colspan="12" class="muted">Gathering your projects…</td></tr>`;
  $("#portDlg").returnValue = ""; $("#portDlg").showModal();
  portRows = await gatherPortfolio();
  renderPortfolio();
}
const healthCls = h => ({ "Complete": "complete", "On track": "ontrack", "At risk": "atrisk", "Late": "offtrack" })[h];
function renderPortfolio() {
  const k = portSort.key, dir = portSort.dir;
  const val = r => k === "health" ? ["Late", "At risk", "On track", "Complete"].indexOf(r.health) : r[k] ?? (typeof r[k] === "number" ? -1e9 : "");
  const rows = [...portRows].sort((a, b) => { const x = val(a), y = val(b);
    return (x == null || x === "" ? 1 : y == null || y === "" ? -1 : x < y ? -1 : x > y ? 1 : 0) * dir; });
  $("#portCount").textContent = `${rows.length} project${rows.length === 1 ? "" : "s"}`;
  const ts = rows.flatMap(r => [r.start, r.end, r.launch]).filter(v => v != null);
  const t0 = todayN(), lo = Math.min(t0, ...ts) - 7, hi = Math.max(t0, ...ts) + 7, pct = n => ((n - lo) / (hi - lo) * 100).toFixed(2) + "%";
  document.querySelectorAll("#portDlg th[data-k]").forEach(th => th.dataset.sort = th.dataset.k === k ? (dir > 0 ? "asc" : "desc") : "");
  $("#portBody").innerHTML = rows.length ? rows.map((r, i) => {
    const dTo = r.launch != null ? r.launch - t0 : null;
    return `<tr data-i="${portRows.indexOf(r)}" tabindex="0" title="Open ${esc(r.name)}">
      <td><b>${esc(r.name)}</b>${r.sku ? `<br><small class="muted">SKU ${esc(r.sku)}</small>` : ""}<br><small class="muted">${esc(r.src.label || "")}</small></td>
      <td>${r.gate ? `<span class="gate g-${GATES.includes(r.gate) ? r.gate.toLowerCase().replace(/[^a-z0-9]/g, "") : "custom"}">${esc(r.gate)}</span>` : ""}</td>
      <td>${r.launch != null ? `${fmtShort(dstr(r.launch))}<br><small class="muted">${dTo > 0 ? `in ${dTo} days` : dTo === 0 ? "today" : `${-dTo} days ago`}</small>` : `<span class="muted">—</span>`}</td>
      <td><span class="st st-${healthCls(r.health)}">${r.health}</span></td>
      <td><div class="pbar"><i style="width:${r.progress}%"></i></div><small>${r.progress}%</small></td>
      <td class="num${r.off ? " bad" : ""}">${r.off}</td><td class="num${r.due ? " bad" : ""}">${r.due}</td><td class="num">${r.risks ? "⚠ " + r.risks : 0}</td>
      <td class="num ${r.slip > 0 ? "bad" : r.slip < 0 ? "good" : ""}" title="${esc(r.baseline ? "vs. baseline " + r.baseline : "No baseline saved")}">${r.slip == null ? `<span class="muted">—</span>` : slipText(r.slip)}</td>
      <td class="num ${r.buffer < 0 ? "bad" : ""}" title="Working days of slack before launch">${r.buffer == null ? `<span class="muted">—</span>` : r.buffer < 0 ? `${r.buffer}d` : `${r.buffer}d`}</td>
      <td><small>${r.updated ? fmtShort(r.updated) : ""}</small></td>
      <td class="ptl">${r.start != null ? `<div class="ptrack"><span class="ptoday" style="left:${pct(t0)}"></span>
        <span class="pspan h-${healthCls(r.health)}" style="left:${pct(r.start)};width:calc(${pct(r.end + 1)} - ${pct(r.start)})"></span>
        ${r.launch != null ? `<span class="plaunch" style="left:${pct(r.launch)}" title="Launch ${fmtShort(dstr(r.launch))}"></span>` : ""}</div>` : ""}</td></tr>`;
  }).join("") : `<tr><td colspan="12" class="muted">No saved projects yet. Save a chart, or use <b>Add project files…</b> to bring some in.</td></tr>`;
  $("#portRange").textContent = rows.length ? `${fmtShort(dstr(lo + 7))} – ${fmtShort(dstr(hi - 7))}` : "";
}
$("#portDlg").addEventListener("click", async e => {
  const th = e.target.closest("th[data-k]");
  if (th) { portSort = { key: th.dataset.k, dir: portSort.key === th.dataset.k ? -portSort.dir : (["name", "gate", "health"].includes(th.dataset.k) ? 1 : th.dataset.k === "launch" ? 1 : -1) }; renderPortfolio(); return; }
  const tr = e.target.closest("tr[data-i]");
  if (tr) openFromPortfolio(portRows[Number(tr.dataset.i)]);
});
$("#portDlg").addEventListener("keydown", e => { const tr = e.target.closest("tr[data-i]"); if (tr && e.key === "Enter") openFromPortfolio(portRows[Number(tr.dataset.i)]); });
async function openFromPortfolio(r) {
  $("#portDlg").close();
  if (r.src.kind === "current") return;
  if (!(await confirmDiscard())) return;
  try {
    if (r.src.kind === "file") await openFileRecord(await store.fileRecord(r.src.id), true);
    else if (r.src.kind === "store") await loadProject(r.src.id);
    else { const x = portExtra.find(e => e.id === r.src.id); showChart(x.data); S.project.name = null; S.saved = false; S.dirty = true; S.file = null; updateTitle(); showPaths();
      toast("Opened a copy. Use Save as to keep it"); }
  } catch (err) { toast("Couldn't open: " + err.message, true); }
}
$("#portAdd").addEventListener("click", async () => {
  if (BROWSER && store.canPickFile && window.showOpenFilePicker) {
    const keepLast = localStorage.getItem("ghant.last");
    let hs; try { hs = await window.showOpenFilePicker({ id: "ghant-file", multiple: true, types: [{ description: "Ghant chart", accept: { "application/json": [".json"] } }] }); }
    catch { return; }
    for (const h of hs) {
      let rec = null;
      for (const r of await store.fileRecords()) if (await r.handle?.isSameEntry?.(h).catch(() => false)) { rec = r; break; }
      try { const data = JSON.parse(await (await h.getFile()).text()); await store.rememberFile(rec || store.newFileRecord(h), normalize(data)); }
      catch { toast(`${h.name} isn't a Ghant chart`, true); }
    }
    try { if (keepLast) localStorage.setItem("ghant.last", keepLast); } catch { /* private mode */ }
  } else { $("#portFiles").click(); return; }
  portRows = await gatherPortfolio(); renderPortfolio();
});
$("#portFiles").addEventListener("change", async e => {
  for (const f of e.target.files) {
    try { const data = JSON.parse(await f.text()); if (!Array.isArray(data.tasks)) throw 0; portExtra.push({ id: "x" + Date.now() + Math.random(), label: f.name + " (added)", data }); }
    catch { toast(`${f.name} isn't a Ghant chart`, true); }
  }
  e.target.value = ""; portRows = await gatherPortfolio(); renderPortfolio();
});
$("#portRefresh").addEventListener("click", async () => { portRows = await gatherPortfolio(); renderPortfolio(); toast("Portfolio refreshed"); });
$("#portCsv").addEventListener("click", async () => {
  const q = v => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const head = ["Project", "SKU", "Current gate", "Launch date", "Days to launch", "Health", "Progress %", "Tasks", "Off track", "Past due", "Risks", "Slip vs baseline (working days)", "Baseline", "Slack before launch (working days)", "Start", "Finish", "Channels", "Last update"];
  const lines = [head, ...portRows.map(r => [r.name, r.sku, r.gate, r.launch != null ? dstr(r.launch) : "", r.launch != null ? r.launch - todayN() : "", r.health, r.progress, r.total, r.off, r.due, r.risks,
    r.slip ?? "", r.baseline, r.buffer ?? "", r.start != null ? dstr(r.start) : "", r.end != null ? dstr(r.end) : "", r.channels, r.updated])];
  const res = await store.exportFile("Portfolio", "csv", lines.map(l => l.map(q).join(",")).join("\r\n"));
  toast(res.downloaded ? `Downloaded ${res.downloaded}` : `Saved to ${res.path}`);
});

// ---------------------------------------------------------------- owner tabs (bottom of the app)
function ownerNames() {
  const seen = new Map();
  for (const t of S.project.tasks) { const k = ownerKey(t.owner); if (k && !seen.has(k)) seen.set(k, t.owner.trim()); }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}
function ownerStats(f) {
  const mine = S.project.tasks.filter(t => !t.group && (f ? ownsTask(t, f) : true));
  const off = mine.filter(t => t.status === "Off Track").length;
  const open = mine.filter(t => !["Complete", "Not Required"].includes(t.status));
  const next = open.map(t => span(t)[1]).filter(e => e >= todayN()).sort((a, b) => a - b)[0];
  const overdue = open.filter(t => span(t)[1] < todayN()).length;
  const risks = mine.filter(t => t.risk).length;
  return { n: mine.length, off, open: open.length, next, overdue, risks };
}
function renderOwnerTabs() {
  const names = ownerNames();
  if (S.ownerFilter && S.ownerFilter !== UNASSIGNED && !names.some(n => ownerKey(n) === S.ownerFilter)) S.ownerFilter = null;
  const un = S.project.tasks.filter(t => ownsTask(t, UNASSIGNED)).length;
  if (S.ownerFilter === UNASSIGNED && !un) S.ownerFilter = null;
  const tab = (key, label, f) => {
    const st = ownerStats(f), on = (S.ownerFilter || "") === key;
    return `<button type="button" class="otab${on ? " on" : ""}" data-owner="${esc(key)}" role="tab" aria-selected="${on}"` +
      ` title="${esc(label)}: ${st.n} task${st.n === 1 ? "" : "s"}${st.off ? `, ${st.off} off track` : ""}">` +
      `${st.off ? '<span class="odot" aria-label="has off-track work"></span>' : ""}${esc(label)} <span class="ocount">${st.n}</span></button>`;
  };
  $("#ownerTabsList").innerHTML = tab("", "All tasks", null) + names.map(n => tab(ownerKey(n), n, ownerKey(n))).join("") +
    (un && names.length ? tab(UNASSIGNED, "Unassigned", UNASSIGNED) : "");
  // quick snapshot for the selected person
  const f = S.ownerFilter;
  if (!f) { $("#ownerSnap").innerHTML = names.length ? `<span class="muted">Click a name for that person's tasks</span>` : `<span class="muted">Add owners to tasks to get a tab per person</span>`; return; }
  const st = ownerStats(f);
  const bits = [`<b>${st.open}</b> open`];
  if (st.off) bits.push(`<b class="bad">${st.off}</b> off track`);
  if (st.overdue) bits.push(`<b class="bad">${st.overdue}</b> past due`);
  if (st.risks) bits.push(`⚠ ${st.risks} with risks`);
  if (st.next != null) bits.push(`next finish ${fmtShort(dstr(st.next))}`);
  $("#ownerSnap").innerHTML = bits.join(" · ");
}
$("#ownerTabsList").addEventListener("click", e => {
  const b = e.target.closest(".otab"); if (!b) return;
  S.ownerFilter = b.dataset.owner || null;
  if (S.sel && !visibleTasks().some(t => t.id === S.sel)) S.sel = null;
  render();
  $("#tlBody").scrollTop = 0;
  const v = visibleTasks().filter(t => !isContextRow(t));
  if (v.length) scrollToDay(Math.min(...v.map(t => span(t)[0])));
});

// ---------------------------------------------------------------- project header panel
const CHANNEL_SUGGESTIONS = ["Amazon", "Best Buy", "Costco", "Home Depot", "Lowe's", "Sam's Club", "Target", "Walmart", "Wayfair", "Direct-to-consumer website", "Retail stores", "Wholesale / distributors"];
function headerSummary(h) {
  const bits = [];
  if (h.sku) bits.push(`SKU <b>${esc(h.sku)}</b>`);
  if (h.launchDate) {
    const days = dnum(h.launchDate) - todayN();
    const when = days > 0 ? `in ${days} day${days === 1 ? "" : "s"}` : days === 0 ? "today" : `${-days} day${days === -1 ? "" : "s"} ago`;
    bits.push(`🚀 Launch <b>${fmtLong(dnum(h.launchDate))}</b> <span class="muted">(${when})</span>`);
  }
  if (h.channels.length) bits.push(`Channels: ${h.channels.map(esc).join(", ")}`);
  if (h.lastUpdate) bits.push(`<span class="muted">Updated ${fmtLong(dnum(h.lastUpdate))}</span>`);
  return `<b class="pn">${esc(h.projectName || "Untitled project")}</b>` + (bits.length ? " · " + bits.join(" · ") : ` <span class="muted">· add the SKU, launch date and channels</span>`);
}
function renderHeader(fillInputs) {
  const h = S.project.header || (S.project.header = blankHeader());
  if (fillInputs) {
    for (const el of document.querySelectorAll("#projBody [data-h]")) if (el !== document.activeElement) el.value = h[el.dataset.h] || "";
  } else {
    const lu = $("#hLastUpdate"); if (lu !== document.activeElement) lu.value = h.lastUpdate || "";
  }
  $("#chanChips").innerHTML = h.channels.map((c, i) =>
    `<span class="chip">${esc(c)}<button type="button" class="chip-x" data-i="${i}" aria-label="Remove ${esc(c)}" title="Remove">×</button></span>`).join("");
  $("#projSummary").innerHTML = headerSummary(h);
}
function setHeaderOpen(open, persist = false) {
  $("#proj").classList.toggle("closed", !open);
  $("#projToggle").setAttribute("aria-expanded", open);
  $("#projToggle").textContent = open ? "▾" : "▸";
  if (persist) prefs({ headerOpen: open });
}
function headerChanged(key) {
  // editing Last Update by hand should not be overwritten by the automatic stamp
  markDirty(key !== "lastUpdate");
  renderHeader(false);
  if (key === "launchDate") render();
  if (key === "projectName") updateTitle();
}
$("#projBody").addEventListener("input", e => {
  const el = e.target.closest("[data-h]"); if (!el) return;
  S.project.header[el.dataset.h] = el.value;
  headerChanged(el.dataset.h);
});
$("#projToggle").addEventListener("click", () => setHeaderOpen($("#proj").classList.contains("closed"), true));
$("#projSummary").addEventListener("click", () => { if ($("#proj").classList.contains("closed")) setHeaderOpen(true, true); });
function addChannel(v) {
  const h = S.project.header;
  for (const c of String(v).split(/[;,]/).map(x => x.trim()).filter(Boolean))
    if (!h.channels.some(x => x.toLowerCase() === c.toLowerCase())) h.channels.push(c);
  $("#chanInput").value = "";
  headerChanged("channels");
}
$("#chanInput").addEventListener("keydown", e => {
  if ((e.key === "Enter" || e.key === ",") && e.target.value.trim()) { e.preventDefault(); addChannel(e.target.value); }
  else if (e.key === "Backspace" && !e.target.value && S.project.header.channels.length) { S.project.header.channels.pop(); headerChanged("channels"); }
});
$("#chanInput").addEventListener("change", e => { if (e.target.value.trim()) addChannel(e.target.value); });   // picked from suggestions
$("#chanChips").addEventListener("click", e => {
  const x = e.target.closest(".chip-x"); if (!x) return;
  S.project.header.channels.splice(Number(x.dataset.i), 1); headerChanged("channels");
});
$("#chanList").innerHTML = CHANNEL_SUGGESTIONS.map(c => `<option value="${esc(c)}">`).join("");

// ---------------------------------------------------------------- printing
// Builds a print-only page (#printView): the whole timeline fitted to the paper width,
// split across pages, plus an optional task table. Fixed light colours, even in dark mode.
const PAPER = { letter: [8.5, 11], a4: [8.27, 11.69], legal: [8.5, 14], tabloid: [11, 17] };
let printOpts = { orient: "landscape", paper: "letter", chart: true, table: true };
function fmtLong(n) { const d = new Date(n * DAY); return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`; }
function buildPrintView(o = printOpts) {
  const tasks = o.mine && S.ownerFilter ? visibleTasks() : S.project.tasks;
  const who = o.mine && S.ownerFilter ? (S.ownerFilter === UNASSIGNED ? "Unassigned tasks" : `${ownerNames().find(n => ownerKey(n) === S.ownerFilter)}'s tasks`) : "";
  const [pw, ph] = PAPER[o.paper] || PAPER.letter;
  const [W_in, H_in] = o.orient === "landscape" ? [ph, pw] : [pw, ph];
  const margin = 0.4, W = Math.floor((W_in - 2 * margin) * 96), H = Math.floor((H_in - 2 * margin) * 96);
  $("#pageStyle").textContent = `@page { size: ${o.paper} ${o.orient}; margin: ${margin}in; }`;
  const spans = tasks.map(span);
  const LD = S.project.header?.launchDate ? dnum(S.project.header.launchDate) : null;
  let a = Math.min(todayN(), ...spans.map(x => x[0]), LD ?? Infinity), b = Math.max(todayN(), ...spans.map(x => x[1]), LD ?? -Infinity);
  if (!tasks.length) { a = Math.min(todayN(), LD ?? Infinity); b = Math.max(a + 30, (LD ?? 0) + 7); }
  a -= 1; b += 2;
  const H0 = S.project.header || blankHeader();
  const title = esc(H0.projectName || S.project.name || "Untitled") + (who ? ` <span style="font-weight:400;color:#6b7385">· ${esc(who)}</span>` : "");
  const facts = [H0.sku && `SKU ${esc(H0.sku)}`, H0.launchDate && `Launch ${fmtLong(dnum(H0.launchDate))}`,
    H0.channels.length && `Channels: ${H0.channels.map(esc).join(", ")}`, H0.lastUpdate && `Last update ${fmtLong(dnum(H0.lastUpdate))}`].filter(Boolean).join(" · ");
  const sub = tasks.length ? `${fmtLong(Math.min(...spans.map(x => x[0])))} – ${fmtLong(Math.max(...spans.map(x => x[1])))} · ${tasks.length} task${tasks.length === 1 ? "" : "s"}` : "No tasks";
  const printed = `Printed ${new Date().toLocaleDateString()}`;
  const header = `<div class="pv-head"><div><div class="pv-title">${title}</div><div class="pv-sub">${facts ? facts + "<br>" : ""}${sub}</div></div><div class="pv-sub">${printed}</div></div>`;
  const descBlock = H0.description ? `<div class="pv-desc">${esc(H0.description)}</div>` : "";
  let html = "";

  if (o.chart) {
    const NAME = Math.min(260, Math.round(W * 0.27)), TL = W - NAME, ROWH = 22, HEAD = 34;
    const perPage = Math.max(5, Math.floor((H - 70 - HEAD - (H0.description ? 60 : 0) - 14) / ROWH));
    const ppd = TL / (b - a + 1);                                   // pixels per day
    const x = n => NAME + (n - a) * ppd;
    const t0 = todayN();
    // header ticks
    let grid = "", top = "", bot = "";
    for (let n = a; n <= b; n++) {
      const d = new Date(n * DAY), wd = d.getUTCDay();
      if (d.getUTCDate() === 1 || n === a) {
        grid += `<line x1="${x(n)}" y1="0" x2="${x(n)}" y2="100%" stroke="#c9cfdb"/>`;
        // label the month only if it has room before the next month starts
        const left = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)) / DAY - n;
        const room = Math.min(left, b - n + 1) * ppd;
        const label = room > 62 ? `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}` : room > 26 ? MONTHS[d.getUTCMonth()] : "";
        if (label) top += `<text x="${x(n) + 3}" y="13" class="m">${label}</text>`;
      }
      if (ppd >= 12) {
        if (wd === 0 || wd === 6) grid += `<rect x="${x(n)}" y="${HEAD}" width="${ppd}" height="100%" fill="#f3f4f8"/>`;
        bot += `<text x="${x(n) + ppd / 2}" y="29" class="d" text-anchor="middle">${d.getUTCDate()}</text>`;
      } else if (wd === 1 && ppd * 7 >= 18) {
        grid += `<line x1="${x(n)}" y1="${HEAD - 12}" x2="${x(n)}" y2="100%" stroke="#eef0f5"/>`;
        bot += `<text x="${x(n) + 2}" y="29" class="d">${d.getUTCDate()}</text>`;
      }
    }
    const today = (t0 >= a && t0 <= b ? `<line x1="${x(t0) + ppd / 2}" y1="${HEAD}" x2="${x(t0) + ppd / 2}" y2="100%" stroke="#d9485f" stroke-width="1.5"/>` : "") +
      (LD != null ? `<line x1="${x(LD) + ppd / 2}" y1="${HEAD}" x2="${x(LD) + ppd / 2}" y2="100%" stroke="#e0a100" stroke-width="2" stroke-dasharray="5 3"/>` +
        `<text x="${x(LD) + ppd / 2 + 4}" y="${HEAD + 11}" class="l" style="font-weight:700;fill:#a16207">Launch</text>` : "");
    for (let p = 0; p < Math.max(1, Math.ceil(tasks.length / perPage)); p++) {
      const chunk = tasks.slice(p * perPage, (p + 1) * perPage);
      const h = HEAD + chunk.length * ROWH + 6;
      const pos = {};
      let rows = "", bars = "", links = "";
      chunk.forEach((t, i) => {
        const y = HEAD + i * ROWH, [s, e] = span(t), cy = y + ROWH / 2;
        if (i % 2) rows += `<rect x="0" y="${y}" width="${W}" height="${ROWH}" fill="#fafbfd"/>`;
        const nm = String(t.name).length > 40 ? String(t.name).slice(0, 39) + "…" : t.name;
        rows += `<text x="${6 + depth(t) * 12}" y="${cy + 4}" class="${t.group ? "n g" : "n"}">${esc(nm)}</text>`;
        if (t.milestone) {
          const cx = x(s) + ppd / 2;
          pos[t.id] = { x1: cx - 6, x2: cx + 6, y: cy };
          bars += `<path d="M${cx},${cy - 7}L${cx + 7},${cy}L${cx},${cy + 7}L${cx - 7},${cy}Z" fill="${t.color}"/>`;
          bars += `<text x="${cx + 10}" y="${cy + 4}" class="l">${fmtShort(dstr(s))}</text>`;
        } else {
          const bx = x(s), bw = Math.max(3, (e - s + 1) * ppd);
          pos[t.id] = { x1: bx, x2: bx + bw, y: cy };
          if (t.group) {
            bars += `<rect x="${bx}" y="${cy - 3}" width="${bw}" height="6" fill="${t.color}"/>` +
              `<path d="M${bx},${cy + 3}l5,0l-5,5z M${bx + bw},${cy + 3}l-5,0l5,5z" fill="${t.color}"/>`;
          } else {
            const pct = t.progress / 100;
            const pb = activeBaseline() && baseOf(t);
            if (pb) bars += `<rect x="${x(dnum(pb.start))}" y="${cy + 8}" width="${Math.max(3, (dnum(pb.end) - dnum(pb.start) + 1) * ppd)}" height="3" rx="1.5" fill="#8a93a8" fill-opacity=".55"/>`;
            if (isCritical(t)) bars += `<rect x="${bx - 2}" y="${cy - 9}" width="${bw + 4}" height="18" rx="4" fill="none" stroke="#e8590c" stroke-width="2"/>`;
            bars += `<rect x="${bx}" y="${cy - 7}" width="${bw}" height="14" rx="3" fill="${t.color}"/>` +
              (pct ? `<rect x="${bx}" y="${cy - 7}" width="${bw * pct}" height="14" rx="3" fill="#000" fill-opacity=".22"/>` : "");
          }
          const PBl = activeBaseline(), psl = PBl ? slipOf(t, PBl) : undefined;
          const lbl = `${t.risk ? "⚠ " : ""}${t.group ? groupProgress(t) : t.progress}% · ${statusOf(t)}${t.owner ? " · " + t.owner : ""}${psl ? " · " + slipText(psl) : ""}`;
          if (bx + bw + 60 < W) bars += `<text x="${bx + bw + 4}" y="${cy + 4}" class="l">${esc(lbl)}</text>`;
        }
      });
      for (const t of chunk) for (const d of t.deps) {
        const A = pos[d], B = pos[t.id]; if (!A || !B) continue;
        const late = A.x2 > B.x1 + 1, col = late ? "#d9485f" : "#8a93a8";
        links += `<path d="M${A.x2},${A.y} h4 V${B.y} H${B.x1 - 1}" fill="none" stroke="${col}" stroke-width="1"${late ? ' stroke-dasharray="3 2"' : ""} marker-end="url(#pa${late ? "b" : ""})"/>`;
      }
      html += `<section class="pv-page">${header}${p === 0 ? descBlock : ""}
        <svg class="pv-chart" width="${W}" height="${h}" viewBox="0 0 ${W} ${h}" xmlns="http://www.w3.org/2000/svg">
          <defs><marker id="pa" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0L8,4L0,8z" fill="#8a93a8"/></marker>
          <marker id="pab" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0L8,4L0,8z" fill="#d9485f"/></marker></defs>
          ${rows}<g>${grid}</g>${today}
          <rect x="0" y="0" width="${W}" height="${HEAD}" fill="#f4f6fa"/>${top}${bot}
          <line x1="0" y1="${HEAD}" x2="${W}" y2="${HEAD}" stroke="#c9cfdb"/>
          <line x1="${NAME}" y1="0" x2="${NAME}" y2="${h}" stroke="#c9cfdb"/>
          <text x="6" y="22" class="m">Task</text>
          ${links}${bars}
          <rect x="0.5" y="0.5" width="${W - 1}" height="${h - 1}" fill="none" stroke="#c9cfdb"/>
        </svg>
        <div class="pv-foot">Page ${p + 1}${chunk.length < tasks.length ? ` · tasks ${p * perPage + 1}–${p * perPage + chunk.length} of ${tasks.length}` : ""}</div></section>`;
    }
  }
  if (o.table) {
    const idx = id => S.project.tasks.findIndex(t => t.id === id) + 1;
    const PB = activeBaseline();
    html += `<section class="pv-page pv-table">${header}${o.chart ? "" : descBlock}<table><thead><tr><th>Gate</th><th>#</th><th>Task</th><th>Owner</th><th>Function</th><th>Status</th><th>Start</th><th>End</th><th>Days</th><th>%</th><th>Dependencies</th>${PB ? "<th>Slip</th>" : ""}<th>Risk / Blocker</th><th>Notes</th></tr></thead><tbody>` +
      tasks.map((t, i) => { const [s, e] = span(t);
        return `<tr class="${t.group ? "g" : ""}${o.mine && isContextRow(t) ? " ctx" : ""}"><td>${esc(t.gate)}</td><td>${idx(t.id)}</td><td style="padding-left:${6 + depth(t) * 12}px"><span class="sw" style="background:${t.color}"></span>${esc(t.name)}</td>` +
          `<td>${esc(t.owner)}</td><td>${esc(t.func)}</td><td><span class="pst pst-${STATUS_CLASS[statusOf(t)]}">${statusOf(t)}</span></td><td>${fmtShort(dstr(s))}</td><td>${fmtShort(dstr(e))}</td><td>${t.milestone ? "◆" : durOf(t)}</td>` +
          `<td>${t.group ? groupProgress(t) : t.progress}%</td><td>${esc(depText(t, ", "))}</td>${PB ? `<td class="${(slipOf(t, PB) || 0) > 0 ? "late" : ""}">${slipText(slipOf(t, PB))}</td>` : ""}<td class="rk">${esc(risksIn(t).join("; "))}</td><td>${esc(t.notes)}</td></tr>`; }).join("") +
      `</tbody></table></section>`;
  }
  $("#printView").innerHTML = html;
}
function openPrint() {
  const f = $("#printForm");
  f.orient.value = printOpts.orient; f.paper.value = printOpts.paper;
  f.chart.checked = printOpts.chart; f.table.checked = printOpts.table;
  const name = S.ownerFilter === UNASSIGNED ? "unassigned" : ownerNames().find(n => ownerKey(n) === S.ownerFilter);
  $("#printMine").hidden = !S.ownerFilter;
  if (S.ownerFilter) { f.mine.checked = true; $("#printMineName").textContent = S.ownerFilter === UNASSIGNED ? "the unassigned tasks" : `${name}'s tasks`; }
  $("#printDlg").returnValue = "";
  $("#printDlg").showModal();
}
$("#printDlg").addEventListener("close", () => {
  if ($("#printDlg").returnValue !== "print") return;
  const f = $("#printForm");
  printOpts = { orient: f.orient.value, paper: f.paper.value, chart: f.chart.checked, table: f.table.checked, mine: !!S.ownerFilter && f.mine.checked };
  if (!printOpts.chart && !printOpts.table) printOpts.chart = true;
  prefs({ print: printOpts });
  buildPrintView(printOpts);
  setTimeout(() => window.print(), 50);
});
// browser menu / Ctrl+P also get the print layout
addEventListener("beforeprint", () => { if (!$("#printView").innerHTML) buildPrintView(printOpts); });
addEventListener("afterprint", () => { $("#printView").innerHTML = ""; });

// ---------------------------------------------------------------- local folder (web version)
function updateFolderBar() {
  const bar = $("#folderBar");
  if (!BROWSER) { bar.hidden = true; return; }
  const f = S.info.folder, p = S.info.preferences || {};
  if (f.state === "needs-permission") {
    $("#folderText").innerHTML = `Ghant needs your OK to keep using your folder <b>${esc(f.name)}</b> on this computer.`;
    $("#folderGo").textContent = "Allow"; $("#folderLater").hidden = true; bar.hidden = false;
  } else if (f.state === "none" && f.supported && !p.folderPromptDismissed && !S.file) {
    $("#folderText").innerHTML = `Choose a folder on your computer for your charts, for example <b>Documents\\Ghant</b>. ` +
      `Your charts stay on this computer. Nothing is uploaded.`;
    $("#folderGo").textContent = "Choose folder…"; $("#folderLater").hidden = false; bar.hidden = false;
  } else bar.hidden = true;
}
async function chooseFolder() {
  try {
    const r = S.info.folder.state === "needs-permission" ? await store.reconnectFolder() : await store.connectFolder();
    S.info = { ...S.info, ...r };
    updateFolderBar();
    if (S.saved) await save(false, true);   // the open chart now lives in the folder too
    else if (!S.dirty && S.info.recent?.[0]) {  // e.g. after "Allow": reopen the last chart
      try { await loadProject(S.info.recent[0]); } catch { /* not in this folder */ }
    }
    showPaths();
    toast(`Saving to “${r.folder.name}”${r.moved ? ` (copied ${r.moved} chart${r.moved > 1 ? "s" : ""} in)` : ""}`);
  } catch (err) {
    if (err.name !== "AbortError") toast(err.message, true);
  }
}
$("#folderGo").addEventListener("click", chooseFolder);
$("#folderLater").addEventListener("click", () => { prefs({ folderPromptDismissed: true }); $("#folderBar").hidden = true; });

// "Saved in: …" button in the title bar (web version)
function updateWhere() {
  const b = $("#whereBtn");
  if (!S.info) return;
  if (!BROWSER) { b.textContent = "📁 " + S.info.data_dir; b.title = "Open the folder your charts are saved in"; return; }
  b.textContent = S.file ? `📄 ${S.file.fileName}` : S.info.folder.state === "connected" ? `📁 ${S.info.folder.name}` : "💻 This browser";
  b.title = "Where this chart is saved. Click to change";
}
function openWhere() {
  if (!BROWSER) return store.openFolder("projects");
  const f = S.info.folder;
  const now = S.file ? `the file <b>${esc(S.file.fileName)}</b> on this computer`
            : f.state === "connected" ? `your folder <b>${esc(f.name)}</b> on this computer`
            : `this browser's private storage on this computer`;
  $("#whereNow").innerHTML = `This chart is saved in ${now}. Nothing is uploaded.`;
  $("#whereFile").hidden = !store.canPickFile;
  $("#whereFolder").hidden = !f.supported;
  $("#whereFolder").textContent = f.state === "connected" ? "Use a different Ghant folder…" : "Keep all charts in one folder…";
  $("#whereNone").hidden = store.canPickFile || f.supported;
  $("#whereDlg").returnValue = "";
  $("#whereDlg").showModal();
}
$("#whereDlg").addEventListener("close", async () => {
  const v = $("#whereDlg").returnValue;
  if (v === "file") save(true);
  else if (v === "folder") {
    if (S.info.folder.state === "connected") { S.info = { ...S.info, ...(await store.forgetFolder()) }; }
    chooseFolder();
  } else if (v === "download") {
    store.downloadFile(store.safeName(S.project.name || "My project") + ".ghant.json", JSON.stringify({ ...S.project, zoom: S.zoom }, null, 2));
    toast("Downloaded a copy");
  }
});
$("#whereBtn").addEventListener("click", openWhere);

// "Install" (desktop icon) for the web version in Chrome / Edge
let installEvt = null;
addEventListener("beforeinstallprompt", e => { e.preventDefault(); installEvt = e; $("#installBtn").hidden = false; });
addEventListener("appinstalled", () => { $("#installBtn").hidden = true; toast("Ghant installed — open it from your desktop or Start menu"); });

// ---------------------------------------------------------------- toolbar
const actions = {
  new: () => openStart(),
  blank: async () => { if (await confirmDiscard()) newChart(); },
  portfolio: () => openPortfolio(),
  "save-template": () => saveAsTemplate(),
  templates: () => openTemplatePicker(),
  open: openDialog,
  save: () => save(false),
  saveas: () => save(true),
  add: () => addTask(false),
  addms: () => addTask(true),
  indent: () => S.sel && indent(S.sel),
  outdent: () => S.sel && outdent(S.sel),
  up: () => S.sel && moveBlock(S.sel, -1),
  down: () => S.sel && moveBlock(S.sel, 1),
  undo, redo,
  today: () => scrollToDay(todayN()),
  "export-csv": () => exportAs("csv"),
  "export-xlsx": () => exportAs("xlsx"),
  "upload-csv": () => openCsvPicker(),
  calendar: () => openCalendar(),
  duplicate: () => duplicateSelected(),
  bulk: () => openBulk(),
  "csv-template": () => downloadCsvTemplate(),
  "export-json": () => exportAs("json"),
  import: () => $("#importFile").click(),
  print: () => openPrint(),
  folder: () => openWhere(),
  install: async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice; installEvt = null; $("#installBtn").hidden = true; },
  rename: async () => {
    if (!S.saved || S.file) return save(true);
    const n = await ask("Rename chart", "", { input: S.project.name, ok: "Rename" });
    if (!n || n === S.project.name) return;
    try { S.project.name = await store.rename(S.project.name, n); updateTitle(); showPaths(); toast("Renamed"); }
    catch (err) { toast(err.message, true); }
  },
  "delete-chart": async () => {
    if (!S.saved) return toast("This chart isn't saved, nothing to delete");
    if (S.file) {
      if (!(await ask("Remove from Ghant?", `Remove “${esc(S.file.fileName)}” from Ghant's recent files?\nThe file itself stays on your computer.`, { ok: "Remove" }))) return;
      await store.forgetFile(S.file.id); newChart(); return toast("Removed from recent files");
    }
    if (!(await ask("Delete chart?", `Delete “${esc(S.project.name)}”?\nA copy stays in the backups.`, { ok: "Delete" }))) return;
    await store.del(S.project.name); newChart(); toast("Deleted");
  },
  about: () => {
    const p = S.info.paths, f = S.info.folder;
    if (BROWSER && f.state !== "connected") {
      return ask("Where are my files?", `Your charts are stored <b>only on this computer</b>, in this browser's private storage. Nothing is uploaded, and this page isn't allowed to send data anywhere.\n\n` +
        (f.supported ? `To keep them as real files instead, for example in Documents\\Ghant, choose a folder.`
                     : `This browser can't save to a folder. Use <b>Export JSON</b> to keep a file copy, or open Ghant in Chrome or Edge to save charts in a folder.`),
        f.supported ? { ok: "Choose folder…", cancel: "Close" } : { cancel: null }).then(ok => ok && f.supported && chooseFolder());
    }
    ask("Where are my files?", `Everything is stored <b>only on this computer</b>. Nothing is uploaded.\n\n` +
      `Charts:     <code>${esc(p.projects)}</code>\nBackups:    <code>${esc(p.backups)}</code>\n` +
      `Exports:    <code>${esc(p.exports)}</code>\nTemplates:  <code>${esc(p.templates)}</code>\n` +
      `Settings:   <code>${esc(S.info.settings_file)}</code>\n\nThese folders are created automatically each time Ghant starts.` +
      (BROWSER ? "" : `\nTo use a different folder, edit "data_dir" in settings.json.`),
      BROWSER ? { ok: "Change folder…", cancel: "Close" } : { ok: "Open folder", cancel: "Close" })
      .then(ok => ok && (BROWSER ? store.forgetFolder().then(() => chooseFolder()) : store.openFolder("projects")));
  },
  quit: async () => {
    if (S.dirty && !(await confirmDiscard())) return;
    if (S.dirty && S.saved) await save(false, true);
    quitting = true;
    await store.quit().catch(() => {});
    document.body.innerHTML = `<div style="margin:auto;text-align:center;color:#6b7385"><h2>Ghant closed</h2>You can close this tab.</div>`;
  },
  manual: () => {                     // opens in a new tab so the chart stays open
    const v = document.querySelector('meta[name="ghant-version"]')?.content || "";
    window.open("manual.html?v=" + encodeURIComponent(v), "_blank", "noopener");
  },
  theme: () => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark", true),
  menu: () => { const m = $(".menu-list"); m.hidden = !m.hidden; },
};
let quitting = false;
function setTheme(theme, persist) {
  document.documentElement.dataset.theme = theme;
  const b = $("#themeBtn");
  b.textContent = theme === "dark" ? "☀" : "☾";
  b.title = (theme === "dark" ? "Light mode" : "Dark mode") + " (Ctrl+Shift+D)";
  if (persist) {
    prefs({ theme });
    try { localStorage.setItem("ghant.theme", theme); } catch { /* ignore */ }
  }
}
setTheme(document.documentElement.dataset.theme, false);
// until the user picks a theme, follow the OS light/dark setting live
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", e => {
  if (!["light", "dark"].includes(S.info?.preferences?.theme)) setTheme(e.matches ? "dark" : "light", false);
});
document.addEventListener("click", e => {
  const b = e.target.closest("button[data-act], button[data-zoom]");
  if (!e.target.closest(".menu")) $(".menu-list").hidden = true;
  if (!b) return;
  if (b.closest(".menu-list")) $(".menu-list").hidden = true;
  if (b.dataset.zoom) {
    const mid = range[0] + ($("#tlBody").scrollLeft + $("#tlBody").clientWidth / 2) / px();
    S.zoom = b.dataset.zoom; render();
    $("#tlBody").scrollLeft = xOf(mid) - $("#tlBody").clientWidth / 2;
    prefs({ zoom: S.zoom });
    return;
  }
  actions[b.dataset.act]?.();
});
$("#autoSched").addEventListener("change", e => {
  prefs({ autoSchedule: e.target.checked });
  if (e.target.checked) commit(snapshot()); else render();
});

document.addEventListener("keydown", e => {
  if (e.key === "F1") { e.preventDefault(); actions.manual(); return; }
  if (document.querySelector("dialog[open]")) return;
  const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) {
    // file shortcuts still work while typing in a field (e.g. the project header)
    if (mod && k === "s") { e.preventDefault(); e.target.blur(); save(e.shiftKey); }
    else if (mod && k === "p") { e.preventDefault(); openPrint(); }
    else if (mod && k === "o") { e.preventDefault(); openDialog(); }
    return;
  }
  if (mod && e.shiftKey && k === "d") { e.preventDefault(); actions.theme(); }
  else if (mod && k === "p") { e.preventDefault(); openPrint(); }
  else if (mod && k === "s") { e.preventDefault(); save(e.shiftKey); }
  else if (mod && k === "o") { e.preventDefault(); openDialog(); }
  else if (mod && k === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
  else if (mod && (k === "y" || (k === "z" && e.shiftKey))) { e.preventDefault(); redo(); }
  else if (mod && e.altKey && k === "n") { e.preventDefault(); actions.new(); }
  else if (e.key === "Insert" || (!mod && k === "n")) { e.preventDefault(); addTask(false); }
  else if (!mod && k === "m") { e.preventDefault(); addTask(true); }
  else if (mod && k === "a") { e.preventDefault(); const v = visibleTasks().filter(t => !isContextRow(t)); S.selSet = new Set(v.map(t => t.id)); S.sel = v.at(-1)?.id || null; render(); renderBulkBar(); }
  else if (mod && k === "f") { e.preventDefault(); $("#fSearch").focus(); }
  else if (mod && k === "d") { e.preventDefault(); duplicateSelected(); }
  else if (mod && k === "e" && (S.selSet.size > 1)) { e.preventDefault(); openBulk(); }
  else if (!S.sel) return;
  else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); deleteSelected(); }
  else if (e.key === "Enter" || e.key === "F2") { e.preventDefault(); S.selSet.size > 1 ? openBulk() : openEditor(byId(S.sel)); }
  else if (e.key === "Tab") { e.preventDefault(); e.shiftKey ? outdent(S.sel) : indent(S.sel); }
  else if (e.altKey && e.key === "ArrowUp") { e.preventDefault(); moveBlock(S.sel, -1); }
  else if (e.altKey && e.key === "ArrowDown") { e.preventDefault(); moveBlock(S.sel, 1); }
  else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
    e.preventDefault();
    const v = visibleTasks(), i = v.findIndex(t => t.id === S.sel);
    const n = v[clamp(i + (e.key === "ArrowUp" ? -1 : 1), 0, v.length - 1)];
    if (n) select(n.id, true);
  }
  else if (e.key === "Escape") { if (filterActive() && !S.sel) clearFilters(); else select(null); }
});

// ---------------------------------------------------------------- lifecycle
if (!BROWSER) {
  setInterval(() => { if (!quitting) store.heartbeat().catch(() => setStatus("⚠ Lost connection to Ghant — relaunch it from your desktop icon")); }, 15000);
  addEventListener("pagehide", () => { if (!quitting) store.bye(); });
} else {
  // the web version: no Quit, works offline once loaded
  $('[data-act="quit"]').hidden = true; $('[data-act="quit"]').previousElementSibling.hidden = true;
  $('[data-act="folder"]').textContent = "Choose save folder…";
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then(reg => reg.update()).catch(() => {});
    // a newer Ghant was published while this tab was open
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadController) return;
      const t = $("#toast");
      t.innerHTML = 'Ghant was updated. <button type="button" id="reloadNow">Reload</button>';
      t.className = "toast"; t.hidden = false; clearTimeout(toastTimer);
      $("#reloadNow").onclick = async () => { if (S.dirty && S.saved) await save(false, true); location.reload(); };
    });
  }
}
addEventListener("beforeunload", e => { if (S.dirty && !quitting) { if (S.saved) save(false, true); else { e.preventDefault(); e.returnValue = ""; } } });

(async function start() {
  try {
    if (!BROWSER) store.heartbeat().catch(() => {});
    S.info = await store.init();
    const prefsNow = S.info.preferences || {};
    if (ZOOM[prefsNow.zoom]) S.zoom = prefsNow.zoom;
    if (prefsNow.gridWidth) $("#grid").style.width = prefsNow.gridWidth + "px";
    if (prefsNow.autoSchedule === false) $("#autoSched").checked = false;
    if (["light", "dark"].includes(prefsNow.theme)) setTheme(prefsNow.theme, false);
    if (prefsNow.print) printOpts = { ...printOpts, ...prefsNow.print };
    setHeaderOpen(prefsNow.headerOpen !== false);
    S.showCritical = !!prefsNow.showCritical;
    updateFolderBar();
    if (prefsNow.skipStart) {                 // "reopen my last chart" instead of the start screen
      const last = BROWSER ? store.lastOpened() : null;
      if (last?.kind === "file") {
        const rec = await store.fileRecord(last.id);
        if (rec) { try { await openFileRecord(rec, false); updateFolderBar(); return; } catch { /* fall through */ } }
      }
      const recent = S.info.recent?.[0];
      if (recent) { try { await loadProject(recent); return; } catch { /* fall through */ } }
    }
    S.project = { name: null, tasks: [], header: blankHeader(), calendar: myCalendar(), baselines: [], baselineId: null };
    S.saved = false; S.dirty = false;
    render(); showPaths(); scrollToDay(todayN());
    openStart();
  } catch (err) {
    toast("Couldn't start: " + err.message, true);
  }
})();
})();
