"""Local-only storage for Ghant.

On startup `ensure_workspace()` creates the folder tree that holds every
saved chart. Nothing is ever written outside this tree, and nothing is sent
over the network.

Default layout (override with the GHANT_HOME environment variable or the
"data_dir" key in settings.json):

    ~/Documents/Ghant/            (or ~/Ghant if there is no Documents folder)
        projects/                 saved charts, one .ghant.json per chart
        backups/                  automatic copy of the previous version on save
        exports/                  CSV / JSON exports
        templates/                starter charts (a sample is created once)
        settings.json             paths, recent files, preferences
"""

from __future__ import annotations

import base64
import datetime as _dt
import json
import os
import re
import shutil
import tempfile
from pathlib import Path

APP_NAME = "Ghant"
PROJECT_EXT = ".ghant.json"
SUBDIRS = ("projects", "backups", "exports", "templates")
MAX_BACKUPS_PER_PROJECT = 20
SCHEMA_VERSION = 1


def default_home() -> Path:
    env = os.environ.get("GHANT_HOME")
    if env:
        return Path(env).expanduser()
    docs = Path.home() / "Documents"
    return (docs / APP_NAME) if docs.is_dir() else (Path.home() / APP_NAME)


def _atomic_write(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".tmp-", suffix=path.suffix)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(text)
        os.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def _now() -> str:
    return _dt.datetime.now().isoformat(timespec="seconds")


def safe_name(name: str) -> str:
    """Turn a user-supplied chart name into a safe file stem."""
    name = (name or "").strip()
    name = re.sub(r"[^\w\- .()]+", "_", name)       # no slashes, colons, etc.
    name = re.sub(r"\s+", " ", name).strip(" .")
    return name[:80] or "Untitled"


class Workspace:
    def __init__(self, home: Path | None = None):
        self.home = Path(home) if home else default_home()
        self.settings_path = self.home / "settings.json"
        self.settings: dict = {}

    # ---------- startup ----------
    def ensure(self) -> "Workspace":
        """Create every folder/file Ghant needs. Safe to call every launch."""
        self.home.mkdir(parents=True, exist_ok=True)
        self.settings = self._load_settings()

        # settings.json may point the data folder elsewhere (still local).
        data_dir = Path(self.settings.get("data_dir") or self.home).expanduser()
        self.data_dir = data_dir
        self.paths = {d: data_dir / d for d in SUBDIRS}
        for p in self.paths.values():
            p.mkdir(parents=True, exist_ok=True)

        self.settings.update({
            "app": APP_NAME,
            "schema": SCHEMA_VERSION,
            "data_dir": str(data_dir),
            "paths": {k: str(v) for k, v in self.paths.items()},
            "last_started": _now(),
        })
        self.settings.setdefault("recent", [])
        self.settings.setdefault("preferences", {"zoom": "week", "autosave": True, "theme": "system"})
        # drop recent entries whose files were deleted/moved
        self.settings["recent"] = [r for r in self.settings["recent"]
                                   if (self.paths["projects"] / (r + PROJECT_EXT)).exists()]
        self._save_settings()
        self._seed_sample()
        return self

    def _load_settings(self) -> dict:
        try:
            return json.loads(self.settings_path.read_text(encoding="utf-8"))
        except FileNotFoundError:
            return {}
        except (json.JSONDecodeError, OSError):
            # keep the broken file for the user, start fresh
            shutil.copy2(self.settings_path, self.settings_path.with_suffix(".broken.json"))
            return {}

    def _save_settings(self) -> None:
        _atomic_write(self.settings_path, json.dumps(self.settings, indent=2))

    def _seed_sample(self) -> None:
        tpl = self.paths["templates"] / ("Sample Project" + PROJECT_EXT)
        if not tpl.exists():
            _atomic_write(tpl, json.dumps(sample_project(), indent=2))

    # ---------- projects ----------
    def _project_path(self, name: str) -> Path:
        p = (self.paths["projects"] / (safe_name(name) + PROJECT_EXT)).resolve()
        if p.parent != self.paths["projects"].resolve():
            raise ValueError("invalid project name")
        return p

    def list_projects(self) -> list[dict]:
        out = []
        for f in sorted(self.paths["projects"].glob("*" + PROJECT_EXT)):
            st = f.stat()
            out.append({
                "name": f.name[: -len(PROJECT_EXT)],
                "modified": _dt.datetime.fromtimestamp(st.st_mtime).isoformat(timespec="seconds"),
                "size": st.st_size,
            })
        out.sort(key=lambda r: r["modified"], reverse=True)
        return out

    def list_templates(self) -> list[str]:
        return [f.name[: -len(PROJECT_EXT)] for f in sorted(self.paths["templates"].glob("*" + PROJECT_EXT))]

    def load_project(self, name: str, touch: bool = True) -> dict:
        data = json.loads(self._project_path(name).read_text(encoding="utf-8"))
        if touch:
            self._touch_recent(safe_name(name))
        return data

    # ---------- the person's own templates (templates/ folder) ----------
    def _template_path(self, name: str) -> Path:
        p = (self.paths["templates"] / (safe_name(name) + PROJECT_EXT)).resolve()
        if p.parent != self.paths["templates"].resolve():
            raise ValueError("invalid template name")
        return p

    def list_user_templates(self) -> list[dict]:
        out = []
        for f in sorted(self.paths["templates"].glob("*" + PROJECT_EXT)):
            name = f.name[: -len(PROJECT_EXT)]
            if name == "Sample Project":
                continue
            try:
                d = json.loads(f.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                continue
            t = d.get("template") or {}
            out.append({"name": name, "description": t.get("description", ""), "saved": t.get("saved", ""),
                        "tasks": len(d.get("tasks") or [])})
        return out

    def save_template(self, name: str, data: dict) -> dict:
        if not isinstance(data, dict) or not isinstance(data.get("tasks"), list):
            raise ValueError("template must be an object with a 'tasks' list")
        path = self._template_path(name)
        _atomic_write(path, json.dumps(data, indent=2))
        return {"name": safe_name(name)}

    def delete_template(self, name: str) -> None:
        path = self._template_path(name)
        if path.exists():
            path.unlink()

    def load_template(self, name: str) -> dict:
        p = (self.paths["templates"] / (safe_name(name) + PROJECT_EXT)).resolve()
        if p.parent != self.paths["templates"].resolve():
            raise ValueError("invalid template name")
        return json.loads(p.read_text(encoding="utf-8"))

    def save_project(self, name: str, data: dict) -> dict:
        if not isinstance(data, dict) or not isinstance(data.get("tasks"), list):
            raise ValueError("project must be an object with a 'tasks' list")
        name = safe_name(name)
        path = self._project_path(name)
        if path.exists():
            self._backup(path, name)
        data = dict(data)
        data["name"] = name
        data["schema"] = SCHEMA_VERSION
        data["saved"] = _now()
        _atomic_write(path, json.dumps(data, indent=2))
        self._touch_recent(name)
        return {"name": name, "path": str(path), "saved": data["saved"]}

    def delete_project(self, name: str) -> None:
        path = self._project_path(name)
        if path.exists():
            self._backup(path, safe_name(name))   # deleting still leaves a backup
            path.unlink()
        self.settings["recent"] = [r for r in self.settings["recent"] if r != safe_name(name)]
        self._save_settings()

    def rename_project(self, old: str, new: str) -> str:
        src, dst = self._project_path(old), self._project_path(new)
        if dst.exists():
            raise FileExistsError(f"a chart named '{safe_name(new)}' already exists")
        data = json.loads(src.read_text(encoding="utf-8"))
        data["name"] = safe_name(new)
        _atomic_write(dst, json.dumps(data, indent=2))
        src.unlink()
        self.settings["recent"] = [safe_name(new) if r == safe_name(old) else r
                                   for r in self.settings["recent"]]
        self._save_settings()
        return safe_name(new)

    def export(self, name: str, fmt: str, content: str) -> str:
        """Write an export. csv/json arrive as text; xlsx arrives base64-encoded."""
        if fmt not in ("csv", "json", "xlsx"):
            raise ValueError("format must be csv, json or xlsx")
        stamp = _dt.datetime.now().strftime("%Y%m%d-%H%M%S")
        path = self.paths["exports"] / f"{safe_name(name)}-{stamp}.{fmt}"
        if fmt == "xlsx":
            data = base64.b64decode(content, validate=True)
            if not data.startswith(b"PK"):
                raise ValueError("not an Excel file")
            tmp = path.with_suffix(".tmp")
            tmp.write_bytes(data)
            os.replace(tmp, path)
        else:
            _atomic_write(path, content)
        return str(path)

    def _backup(self, path: Path, name: str) -> None:
        bdir = self.paths["backups"] / name
        bdir.mkdir(parents=True, exist_ok=True)
        stamp = _dt.datetime.now().strftime("%Y%m%d-%H%M%S-%f")
        shutil.copy2(path, bdir / f"{stamp}{PROJECT_EXT}")
        old = sorted(bdir.glob("*" + PROJECT_EXT))
        for f in old[:-MAX_BACKUPS_PER_PROJECT]:
            f.unlink(missing_ok=True)

    def _touch_recent(self, name: str) -> None:
        rec = [r for r in self.settings.get("recent", []) if r != name]
        self.settings["recent"] = [name] + rec[:9]
        self._save_settings()

    def set_preferences(self, prefs: dict) -> dict:
        self.settings.setdefault("preferences", {}).update(prefs or {})
        self._save_settings()
        return self.settings["preferences"]

    def info(self) -> dict:
        return {
            "app": APP_NAME,
            "data_dir": str(self.data_dir),
            "paths": {k: str(v) for k, v in self.paths.items()},
            "settings_file": str(self.settings_path),
            "recent": self.settings.get("recent", []),
            "preferences": self.settings.get("preferences", {}),
        }


def sample_project() -> dict:
    today = _dt.date.today()
    monday = today - _dt.timedelta(days=today.weekday())

    def d(offset: int) -> str:
        return (monday + _dt.timedelta(days=offset)).isoformat()

    return {
        "name": "Sample Project",
        "schema": SCHEMA_VERSION,
        "header": {
            "projectName": "Sample Project: website launch", "sku": "WEB-2026-01", "launchDate": d(25),
            "lastUpdate": today.isoformat(), "channels": ["Direct-to-consumer website", "Amazon"],
            "description": "Example project. Replace these details with your own, or click New to start a blank project.",
        },
        "tasks": [
            {"id": "t1", "gate": "R0", "name": "Planning", "start": d(0), "end": d(4), "progress": 100,
             "color": "#4f7cff", "deps": [], "group": True, "parent": None, "owner": "", "func": "PMO"},
            {"id": "t2", "gate": "R0", "name": "Gather requirements", "start": d(0), "end": d(2), "progress": 100,
             "color": "#4f7cff", "deps": [], "parent": "t1", "owner": "Alex", "func": "Product", "status": "Complete"},
            {"id": "t3", "gate": "R1", "name": "Scope sign-off", "start": d(4), "end": d(4), "progress": 100,
             "color": "#e0a100", "deps": ["t2"], "milestone": True, "parent": "t1", "owner": "Alex", "func": "Product", "status": "Complete"},
            {"id": "t4", "gate": "D1", "name": "Build", "start": d(7), "end": d(18), "progress": 35,
             "color": "#16a37f", "deps": [], "group": True, "parent": None, "owner": "", "func": "Engineering"},
            {"id": "t5", "gate": "D1", "name": "Design", "start": d(7), "end": d(10), "progress": 80,
             "color": "#16a37f", "deps": ["t3"], "parent": "t4", "owner": "Sam", "func": "Design", "status": "On Track"},
            {"id": "t6", "gate": "D2", "name": "Implementation", "start": d(11), "end": d(18), "progress": 20,
             "color": "#16a37f", "deps": ["t5"], "parent": "t4", "owner": "Jo", "func": "Engineering",
             "status": "Off Track", "risk": "Waiting on API access from the vendor"},
            {"id": "t7", "gate": "D3", "name": "Testing", "start": d(21), "end": d(23), "progress": 0,
             "color": "#d9485f", "deps": ["t6"], "parent": None, "owner": "Alex", "func": "QA", "status": "On Track"},
            {"id": "t8", "gate": "Post-Launch", "name": "Launch", "start": d(25), "end": d(25), "progress": 0,
             "color": "#e0a100", "deps": ["t7"], "milestone": True, "parent": None, "owner": "Alex", "func": "PMO",
             "status": "On Track"},
        ],
    }
