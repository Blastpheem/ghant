/* Ghant storage layer.
 *
 * Two modes, same interface:
 *   server  - the desktop launcher's localhost server writes files (ghant/storage.py)
 *   browser - the web version (e.g. GitHub Pages). Everything stays on the visitor's
 *             own computer:
 *               * Chrome / Edge: a real folder they choose (e.g. Documents\Ghant).
 *                 projects/ backups/ exports/ templates/ are created on every startup.
 *               * Other browsers: the browser's private storage (IndexedDB) on that
 *                 computer, plus Export/Import for files.
 *             The page's Content-Security-Policy forbids sending data anywhere.
 */
(() => {
"use strict";

const EXT = ".ghant.json";
const SUBDIRS = ["projects", "backups", "exports", "templates"];
const MAX_BACKUPS = 20;
const PREF_KEY = "ghant.prefs";
const RECENT_KEY = "ghant.recent";

const safeName = n => (String(n || "").trim()
  .replace(/[^\w\- .()]+/g, "_").replace(/\s+/g, " ").replace(/^[ .]+|[ .]+$/g, "").slice(0, 80)) || "Untitled";
// local date-time, e.g. 2026-11-30T13:05:12 (shown to the user in the Open list)
const localIso = (d = new Date()) => { const p = x => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; };
const nowIso = () => localIso();
const stamp = () => { const d = new Date(), p = x => String(x).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${String(d.getMilliseconds()).padStart(3, "0")}`; };

function sampleProject() {
  const t = new Date(); t.setHours(0, 0, 0, 0);
  const monday = new Date(t); monday.setDate(t.getDate() - ((t.getDay() + 6) % 7));
  const d = o => { const x = new Date(monday); x.setDate(monday.getDate() + o);
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };
  const T = (id, name, s, e, progress, color, deps, extra = {}) =>
    ({ id, name, start: d(s), end: d(e), progress, color, deps, parent: null, owner: "", func: "", status: "On Track", risk: "", ...extra });
  return { name: "Sample Project", schema: 1,
    header: { projectName: "Sample Project: website launch", sku: "WEB-2026-01", launchDate: d(25), lastUpdate: localIso(t).slice(0, 10),
      description: "Example project. Replace these details with your own, or click New to start a blank project.",
      channels: ["Direct-to-consumer website", "Amazon"] },
    tasks: [
    T("t1", "Planning", 0, 4, 100, "#4f7cff", [], { group: true, func: "PMO", gate: "R0" }),
    T("t2", "Gather requirements", 0, 2, 100, "#4f7cff", [], { parent: "t1", owner: "Alex", func: "Product", status: "Complete", gate: "R0" }),
    T("t3", "Scope sign-off", 4, 4, 100, "#e0a100", ["t2"], { milestone: true, parent: "t1", owner: "Alex", func: "Product", status: "Complete", gate: "R1" }),
    T("t4", "Build", 7, 18, 35, "#16a37f", [], { group: true, func: "Engineering", gate: "D1" }),
    T("t5", "Design", 7, 10, 80, "#16a37f", ["t3"], { parent: "t4", owner: "Sam", func: "Design", status: "On Track", gate: "D1" }),
    T("t6", "Implementation", 11, 18, 20, "#16a37f", ["t5"], { parent: "t4", owner: "Jo", func: "Engineering", status: "Off Track", risk: "Waiting on API access from the vendor", gate: "D2" }),
    T("t7", "Testing", 21, 23, 0, "#d9485f", ["t6"], { owner: "Alex", func: "QA", status: "On Track", gate: "D3" }),
    T("t8", "Launch", 25, 25, 0, "#e0a100", ["t7"], { milestone: true, owner: "Alex", func: "PMO", status: "On Track", gate: "Post-Launch" }),
  ] };
}

function validate(data) {
  if (!data || typeof data !== "object" || !Array.isArray(data.tasks)) throw new Error("chart must have a 'tasks' list");
}

// ===================================================================== server mode
function ServerStore(token) {
  async function api(path, body) {
    const opts = { headers: { "X-Ghant-Token": token } };
    if (body !== undefined) { opts.method = "POST"; opts.headers["Content-Type"] = "application/json"; opts.body = JSON.stringify(body); }
    const r = await fetch(path, opts);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || r.statusText);
    return j;
  }
  let info;
  return {
    mode: "server",
    async init() {
      const i = await api("/api/info");
      info = { ...i, mode: "server", where: i.data_dir, folder: { state: "server" } };
      return info;
    },
    info: () => info,
    list: () => api("/api/projects"),
    load: name => api("/api/project?name=" + encodeURIComponent(name)),
    peek: name => api("/api/project?peek=1&name=" + encodeURIComponent(name)),
    loadTemplate: name => api("/api/template?name=" + encodeURIComponent(name)),
    async listUserTemplates() { return (await api("/api/templates")).templates; },
    loadUserTemplate: name => api("/api/template?name=" + encodeURIComponent(name)),
    saveUserTemplate: (name, data) => api("/api/template/save", { name, data }),
    deleteUserTemplate: name => api("/api/template/delete", { name }),
    async save(name, data) { const r = await api("/api/save", { name, data }); return { ...r, where: r.path }; },
    del: name => api("/api/delete", { name }),
    async rename(o, n) { return (await api("/api/rename", { old: o, new: n })).name; },
    async exportFile(name, format, content) {
      if (content instanceof Uint8Array) {                 // xlsx: send as base64 text
        let bin = ""; for (let i = 0; i < content.length; i += 0x8000) bin += String.fromCharCode(...content.subarray(i, i + 0x8000));
        content = btoa(bin);
      }
      return { path: (await api("/api/export", { name, format, content })).path };
    },
    canPickFile: false,
    async setPrefs(p) { const r = await api("/api/preferences", { preferences: p }); info.preferences = r; return r; },
    openFolder: which => api("/api/open-folder", { which }),
    heartbeat: () => api("/api/heartbeat", {}),
    bye: () => navigator.sendBeacon("/api/bye?token=" + encodeURIComponent(token)),
    quit: () => api("/api/quit", {}),
  };
}

// ===================================================================== browser mode
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open("ghant", 3);
    r.onupgradeneeded = e => {
      const db = r.result;
      if (e.oldVersion < 1) {
        db.createObjectStore("projects", { keyPath: "name" });
        db.createObjectStore("backups", { autoIncrement: true }).createIndex("name", "name");
        db.createObjectStore("meta");
      }
      // charts the user saved as a file somewhere on their computer (Save as...)
      if (e.oldVersion < 2) db.createObjectStore("files", { keyPath: "id" });
      // the person's own templates (when no folder is connected)
      if (e.oldVersion < 3) db.createObjectStore("templates", { keyPath: "name" });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
function tx(db, store, mode, fn) {
  return new Promise((res, rej) => {
    const t = db.transaction(store, mode);
    const out = fn(t.objectStore(store));
    t.oncomplete = () => res(out && "result" in out ? out.result : out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  });
}

function BrowserStore() {
  let db, dir = null, sub = {}, folderState = "none", folderName = "";
  const fsSupported = typeof window.showDirectoryPicker === "function";
  const filePickSupported = typeof window.showSaveFilePicker === "function";
  const FILE_TYPES = [{ description: "Ghant chart", accept: { "application/json": [".json"] } }];
  const fileTitle = n => n.replace(/\.ghant\.json$|\.json$/i, "");
  const lsGet = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };

  // ---- folder (File System Access API) ----
  async function writeText(dirH, fname, text) {
    const fh = await dirH.getFileHandle(fname, { create: true });
    const w = await fh.createWritable();
    await w.write(text); await w.close();
  }
  async function readText(dirH, fname) { return (await (await dirH.getFileHandle(fname)).getFile()).text(); }
  async function exists(dirH, fname) { try { await dirH.getFileHandle(fname); return true; } catch { return false; } }

  // Create projects/ backups/ exports/ templates/ (and settings.json) - runs on every startup.
  async function ensureFolders() {
    for (const s of SUBDIRS) sub[s] = await dir.getDirectoryHandle(s, { create: true });
    if (!(await exists(sub.templates, "Sample Project" + EXT)))
      await writeText(sub.templates, "Sample Project" + EXT, JSON.stringify(sampleProject(), null, 2));
    const settings = { app: "Ghant", schema: 1, folder: dir.name,
      paths: Object.fromEntries(SUBDIRS.map(s => [s, `${dir.name}/${s}`])),
      last_started: nowIso(), preferences: lsGet(PREF_KEY, {}), recent: lsGet(RECENT_KEY, []) };
    await writeText(dir, "settings.json", JSON.stringify(settings, null, 2));
  }
  async function useHandle(h, ask) {
    let perm = await h.queryPermission?.({ mode: "readwrite" }) ?? "granted";
    if (perm !== "granted" && ask) perm = await h.requestPermission({ mode: "readwrite" });
    if (perm !== "granted") { dir = null; folderState = "needs-permission"; folderName = h.name; return false; }
    dir = h; folderName = h.name;
    await ensureFolders();
    folderState = "connected";
    return true;
  }

  async function backupFolder(name, text) {
    const bdir = await sub.backups.getDirectoryHandle(name, { create: true });
    await writeText(bdir, stamp() + EXT, text);
    const names = [];
    for await (const [n, h] of bdir.entries()) if (h.kind === "file" && n.endsWith(EXT)) names.push(n);
    names.sort();
    for (const n of names.slice(0, -MAX_BACKUPS)) await bdir.removeEntry(n).catch(() => {});
  }
  async function backupIdb(name, data) {
    await tx(db, "backups", "readwrite", s => s.add({ name, data, saved: nowIso() }));
    const keys = await tx(db, "backups", "readonly", s => s.index("name").getAllKeys(name));
    for (const k of keys.slice(0, -MAX_BACKUPS)) await tx(db, "backups", "readwrite", s => s.delete(k));
  }

  function touchRecent(name) { lsSet(RECENT_KEY, [name, ...lsGet(RECENT_KEY, []).filter(r => r !== name)].slice(0, 10)); }
  function dropRecent(name, repl) {
    lsSet(RECENT_KEY, lsGet(RECENT_KEY, []).map(r => (r === name ? repl : r)).filter(Boolean));
  }

  function info() {
    const connected = folderState === "connected";
    const base = connected ? folderName : "this browser's private storage on this computer";
    return {
      mode: "browser",
      where: base,
      data_dir: base,
      paths: connected ? Object.fromEntries(SUBDIRS.map(s => [s, `${folderName}${"/"}${s}`]))
                       : { projects: base, backups: base, exports: "your Downloads folder", templates: "built in" },
      settings_file: connected ? `${folderName}/settings.json` : "this browser's local storage",
      recent: lsGet(RECENT_KEY, []),
      preferences: lsGet(PREF_KEY, {}),
      folder: { state: folderState, name: folderName, supported: fsSupported },
      files: { supported: filePickSupported },
    };
  }

  const api = {
    mode: "browser",
    async init() {
      db = await idb();
      try { navigator.storage?.persist?.(); } catch { /* best effort */ }
      const h = fsSupported ? await tx(db, "meta", "readonly", s => s.get("folder")) : null;
      if (h) { try { await useHandle(h, false); } catch { folderState = "needs-permission"; folderName = h.name; } }
      return info();
    },
    info,
    // Must be called from a click (browser rule). Lets the user pick e.g. Documents\Ghant.
    async connectFolder() {
      if (!fsSupported) throw new Error("This browser can't save to a folder. Use Chrome or Edge, or Export/Import files.");
      const h = await window.showDirectoryPicker({ id: "ghant", mode: "readwrite", startIn: "documents" });
      if (!(await useHandle(h, true))) throw new Error("Permission to use that folder was not given");
      await tx(db, "meta", "readwrite", s => s.put(h, "folder"));
      // move charts that were kept in the browser into the folder (never overwrite)
      const inBrowser = await tx(db, "projects", "readonly", s => s.getAll());
      let moved = 0;
      for (const p of inBrowser) {
        if (!(await exists(sub.projects, p.name + EXT))) {
          await writeText(sub.projects, p.name + EXT, JSON.stringify(p.data, null, 2)); moved++;
        }
      }
      return { ...info(), moved };
    },
    async reconnectFolder() {
      const h = await tx(db, "meta", "readonly", s => s.get("folder"));
      if (!h) return api.connectFolder();
      if (!(await useHandle(h, true))) throw new Error("Permission to use the folder was not given");
      return info();
    },
    async forgetFolder() {
      await tx(db, "meta", "readwrite", s => s.delete("folder"));
      dir = null; sub = {}; folderState = "none"; folderName = "";
      return info();
    },
    async list() {
      const projects = [];
      if (folderState === "connected") {
        for await (const [n, h] of sub.projects.entries()) {
          if (h.kind !== "file" || !n.endsWith(EXT)) continue;
          const f = await h.getFile();
          projects.push({ name: n.slice(0, -EXT.length), modified: localIso(new Date(f.lastModified)), size: f.size });
        }
      } else {
        for (const p of await tx(db, "projects", "readonly", s => s.getAll()))
          projects.push({ name: p.name, modified: p.modified, size: JSON.stringify(p.data).length });
      }
      projects.sort((a, b) => b.modified.localeCompare(a.modified));
      const templates = ["Sample Project"];
      if (folderState === "connected") {
        for await (const [n, h] of sub.templates.entries())
          if (h.kind === "file" && n.endsWith(EXT) && n !== "Sample Project" + EXT) templates.push(n.slice(0, -EXT.length));
      }
      return { projects, templates };
    },
    // read a saved chart without marking it as the one last opened (portfolio, start screen)
    async peek(name) {
      name = safeName(name);
      if (folderState === "connected") return JSON.parse(await readText(sub.projects, name + EXT));
      const rec = await tx(db, "projects", "readonly", s => s.get(name));
      if (!rec) throw new Error("not found");
      return rec.data;
    },
    // ---- the person's own templates: the templates/ folder when one is connected, else this browser
    async listUserTemplates() {
      const out = [];
      if (folderState === "connected") {
        for await (const [n, h] of sub.templates.entries()) {
          if (h.kind !== "file" || !n.endsWith(EXT) || n === "Sample Project" + EXT) continue;
          let d = {}; try { d = JSON.parse(await (await h.getFile()).text()); } catch { continue; }
          out.push({ name: n.slice(0, -EXT.length), description: d.template?.description || "", saved: d.template?.saved || "", tasks: (d.tasks || []).length });
        }
      } else {
        for (const r of await tx(db, "templates", "readonly", s => s.getAll()))
          out.push({ name: r.name, description: r.data?.template?.description || "", saved: r.saved, tasks: (r.data?.tasks || []).length });
      }
      return out.sort((a, b) => a.name.localeCompare(b.name));
    },
    async loadUserTemplate(name) {
      name = safeName(name);
      if (folderState === "connected") return JSON.parse(await readText(sub.templates, name + EXT));
      const r = await tx(db, "templates", "readonly", s => s.get(name));
      if (!r) throw new Error("template not found");
      return r.data;
    },
    async saveUserTemplate(name, data) {
      name = safeName(name);
      if (folderState === "connected") await writeText(sub.templates, name + EXT, JSON.stringify(data, null, 2));
      else await tx(db, "templates", "readwrite", s => s.put({ name, data, saved: nowIso() }));
      return { name };
    },
    async deleteUserTemplate(name) {
      name = safeName(name);
      if (folderState === "connected") await sub.templates.removeEntry(name + EXT).catch(() => {});
      else await tx(db, "templates", "readwrite", s => s.delete(name));
    },
    async load(name) {
      name = safeName(name);
      let data;
      if (folderState === "connected") data = JSON.parse(await readText(sub.projects, name + EXT));
      else {
        const rec = await tx(db, "projects", "readonly", s => s.get(name));
        if (!rec) throw new Error("not found");
        data = rec.data;
      }
      touchRecent(name); lsSet("ghant.last", { kind: "store", name });
      return data;
    },
    async loadTemplate(name) {
      if (folderState === "connected") {
        try { return JSON.parse(await readText(sub.templates, safeName(name) + EXT)); } catch { /* fall back */ }
      }
      if (name === "Sample Project") return sampleProject();
      throw new Error("template not found");
    },
    async save(name, data) {
      validate(data);
      name = safeName(name);
      const out = { ...data, name, schema: 1, saved: nowIso() };
      const text = JSON.stringify(out, null, 2);
      if (folderState === "connected") {
        if (await exists(sub.projects, name + EXT)) await backupFolder(name, await readText(sub.projects, name + EXT));
        await writeText(sub.projects, name + EXT, text);
      } else {
        const prev = await tx(db, "projects", "readonly", s => s.get(name));
        if (prev) await backupIdb(name, prev.data);
        await tx(db, "projects", "readwrite", s => s.put({ name, data: out, modified: out.saved }));
      }
      touchRecent(name); lsSet("ghant.last", { kind: "store", name });
      return { name, saved: out.saved, where: folderState === "connected" ? `${folderName}/projects/${name}${EXT}` : "this browser's storage" };
    },
    async del(name) {
      name = safeName(name);
      if (folderState === "connected") {
        if (await exists(sub.projects, name + EXT)) {
          await backupFolder(name, await readText(sub.projects, name + EXT));
          await sub.projects.removeEntry(name + EXT);
        }
      } else {
        const prev = await tx(db, "projects", "readonly", s => s.get(name));
        if (prev) { await backupIdb(name, prev.data); await tx(db, "projects", "readwrite", s => s.delete(name)); }
      }
      dropRecent(name, null);
    },
    async rename(o, n) {
      o = safeName(o); n = safeName(n);
      const { projects } = await api.list();
      if (projects.some(p => p.name.toLowerCase() === n.toLowerCase() && p.name !== o)) throw new Error(`a chart named '${n}' already exists`);
      const data = await api.load(o);
      data.name = n;
      if (folderState === "connected") {
        await writeText(sub.projects, n + EXT, JSON.stringify(data, null, 2));
        if (n !== o) await sub.projects.removeEntry(o + EXT);
      } else {
        await tx(db, "projects", "readwrite", s => { s.put({ name: n, data, modified: nowIso() }); if (n !== o) s.delete(o); });
      }
      dropRecent(o, n);
      return n;
    },
    async exportFile(name, format, content) {
      const fname = `${safeName(name)}-${stamp().slice(0, 15)}.${format}`;
      if (folderState === "connected") {
        await writeText(sub.exports, fname, content);
        return { path: `${folderName}/exports/${fname}` };
      }
      const MIME = { csv: "text/csv", json: "application/json", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };
      const url = URL.createObjectURL(new Blob([content], { type: MIME[format] || "application/octet-stream" }));
      const a = Object.assign(document.createElement("a"), { href: url, download: fname });
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      return { downloaded: fname };
    },
    // ---- charts saved as files anywhere on the computer (Save as… / Open file…) ----
    get canPickFile() { return typeof window.showSaveFilePicker === "function"; },
    async pickSaveFile(suggested) {
      let startIn = "documents";
      if (folderState === "connected") startIn = sub.projects;
      return window.showSaveFilePicker({ id: "ghant-file", suggestedName: suggested, startIn, types: FILE_TYPES });
    },
    async pickOpenFile() {
      const [h] = await window.showOpenFilePicker({ id: "ghant-file", startIn: "documents", types: FILE_TYPES, multiple: false });
      return h;
    },
    // Save to a file the user chose. ask=true only from a click (browser rule for permission prompts).
    async writeFile(rec, data, ask) {
      let perm = await rec.handle.queryPermission?.({ mode: "readwrite" }) ?? "granted";
      if (perm !== "granted" && ask) perm = await rec.handle.requestPermission({ mode: "readwrite" });
      if (perm !== "granted") { const e = new Error("needs-permission"); e.code = "perm"; throw e; }
      const out = { ...data, schema: 1, saved: nowIso() };
      const w = await rec.handle.createWritable();
      await w.write(JSON.stringify(out, null, 2)); await w.close();
      const full = { ...rec, name: data.name, fileName: rec.handle.name, data: out, modified: out.saved };
      await tx(db, "files", "readwrite", s => s.put(full));
      lsSet("ghant.last", { kind: "file", id: rec.id });
      return full;
    },
    async readFile(rec, ask) {
      let perm = await rec.handle.queryPermission?.({ mode: "read" }) ?? "granted";
      if (perm !== "granted" && ask) perm = await rec.handle.requestPermission({ mode: "read" });
      if (perm !== "granted") return null;
      const data = JSON.parse(await (await rec.handle.getFile()).text());
      validate(data);
      return data;
    },
    newFileRecord(handle) {
      return { id: "f" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), handle, fileName: handle.name, name: fileTitle(handle.name) };
    },
    async fileRecords() {
      const all = await tx(db, "files", "readonly", s => s.getAll());
      return all.sort((a, b) => String(b.modified).localeCompare(String(a.modified)));
    },
    async fileRecord(id) { return tx(db, "files", "readonly", s => s.get(id)); },
    async rememberFile(rec, data) {
      const full = { ...rec, name: data.name || rec.name, data, modified: nowIso() };
      await tx(db, "files", "readwrite", s => s.put(full));
      lsSet("ghant.last", { kind: "file", id: rec.id });
      return full;
    },
    async forgetFile(id) { await tx(db, "files", "readwrite", s => s.delete(id)); },
    lastOpened: () => lsGet("ghant.last", null),
    markLastStore: name => lsSet("ghant.last", { kind: "store", name }),
    // a copy for browsers that can't write files directly
    downloadFile(fname, content) {
      const url = URL.createObjectURL(new Blob([content], { type: "application/json" }));
      const a = Object.assign(document.createElement("a"), { href: url, download: fname });
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    },
    fileTitle,
    async setPrefs(p) { const m = { ...lsGet(PREF_KEY, {}), ...p }; lsSet(PREF_KEY, m); return m; },
    openFolder: async () => { throw new Error("Browsers can't open folders. Find it in File Explorer / Finder."); },
    heartbeat: async () => {}, bye: () => {}, quit: async () => {},
  };
  return api;
}

const token = document.querySelector('meta[name="ghant-token"]')?.content || "";
window.GhantStore = token && !token.startsWith("__") ? ServerStore(token) : BrowserStore();
window.GhantStore.safeName = safeName;
})();
