# Ghant

A simple, fast Gantt chart app. Use it in your browser or install it on your computer. Your charts are **saved only on your machine**. Nothing gets uploaded, there's no account, and it never makes a network request.

<img src="web/icon.svg" width="64" alt="Ghant icon">

## Use it in your browser (nothing to install)

**Open: https://blastpheem.github.io/ghant/**

Anyone with the link can use Ghant right away. **Every chart someone makes stays on their own computer:**

* **Chrome / Edge:**
  * **Save** or **Save as…** opens the normal Windows/Mac "Save As" window, so you can pick any folder and file name. After that, Save and autosave keep writing to that file. **Open → Open a file from your computer…** opens any saved chart.
  * Or, if you'd rather keep every chart together, choose **Keep all charts in one folder…** (for example `Documents\Ghant`). Ghant creates `projects/`, `backups/`, `exports/` and `templates/` inside it, and checks they're there every time it starts.
  * The button next to the chart name (📄 / 📁 / 💻) always shows where the chart is saved. Click it to change.
  * After a browser restart, Chrome may ask you to click **Allow** (or **Save**) once before Ghant can write to the file or folder again.
* **Firefox / Safari / phones:** these browsers don't let websites choose save locations. Charts are kept in the browser's private storage on that computer, and **Save as…** also downloads a `.ghant.json` copy.
* The page has a security rule (Content-Security-Policy) that only lets it talk to the site it came from. It can't send your charts to any server.
* **Desktop icon:** in Chrome or Edge, click **Install app** in the toolbar, or use the install icon in the address bar. Ghant then opens from your desktop or Start menu like a normal app, and works offline.

> GitHub Pages hosts the app's code only. Your charts are never on GitHub.

## Or install the desktop version (runs fully offline with Python)


> **If this repo is private,** the one-line installers below won't work. Instead, either
> `git clone https://github.com/Blastpheem/ghant.git` (Git asks you to sign in to GitHub), or on GitHub choose **Code → Download ZIP** and unzip it.
> Then double-click the installer for your system, as described below.

You need **Python 3.9 or newer** (free from python.org). The Windows installer can install it for you.

### Windows
**Option A: no git needed.** Paste this into PowerShell:
```powershell
irm https://raw.githubusercontent.com/Blastpheem/ghant/main/install/get-ghant.ps1 | iex
```
**Option B:** Download or clone this repo, then double-click **`INSTALL-Windows.bat`**.

Either way you get a **Ghant** icon on your desktop and in the Start menu.

### macOS
```bash
curl -fsSL https://raw.githubusercontent.com/Blastpheem/ghant/main/install/get-ghant.sh | bash
```
Or clone the repo and double-click **`INSTALL-macOS.command`**. The first time, macOS may ask you to right-click → Open. This puts **Ghant.app** on your Desktop.

### Linux
```bash
curl -fsSL https://raw.githubusercontent.com/Blastpheem/ghant/main/install/get-ghant.sh | bash
# or, from a clone:  bash install-linux.sh
```

**Updating:** run the same one-liner again, or `git pull` in your clone. Updating never touches your charts.

## Where your files are saved

Every time Ghant starts, it checks that these local folders exist and creates any that are missing:

```
Documents/Ghant/          (or ~/Ghant if you have no Documents folder)
├── projects/             your charts  →  <name>.ghant.json
├── backups/              last 20 versions of each chart, made automatically on save
├── exports/              CSV / JSON exports
├── templates/            starter charts (a sample is included)
└── settings.json         folder paths, recently opened charts, preferences
```

* To use a different local folder, change `"data_dir"` in `settings.json`, or set the `GHANT_HOME` environment variable.
* In the app, **More → Where are my files?** shows the exact paths and opens the folder.
* The app code (this repo) and your data are kept separate. Reinstalling or updating the app leaves your charts alone.

## Using it

| Action | How |
|---|---|
| Manual | **More → 📖 Manual** (or `F1`) opens the full user manual in a new tab: every feature and tool, step-by-step how-tos, keyboard shortcuts and troubleshooting. It also works offline and prints to PDF |
| Start screen | When Ghant opens you choose **Start from a template**, **Blank Ghant** or **Upload existing CSV**, or reopen a recent chart. **New** brings the same screen back. Tick *Next time, reopen my last chart instead* to skip it |
| Templates | Built in: **Stage-gate product launch** (R0 → D3 → launch → post-launch, 32 tasks across 11 functions, linked and with typical durations), **Simple project** and a filled-in example. Give a launch date and Ghant plans backwards from it on working days (or give a start date and it plans forwards). It warns you if the plan would have had to start in the past. **More → Save as template…** turns any chart into your own template (tasks, phases, gates, links and lengths; progress, status and risks are left out; owners optional) |
| Portfolio | **▦** in the toolbar (or More → Portfolio view) lists every chart saved on this computer: current gate, launch date and days to go, health (Late / At risk / On track / Complete), progress, off-track, past-due and risk counts, slip against the baseline, slack before launch, and a mini timeline. Click a column to sort it or a row to open the chart. **Add project files…** brings in charts saved elsewhere. **Export CSV** saves the table |
| Project header | Every project has a header panel above the chart with **Project Name**, **SKU**, **Launch Date**, **Confirmed Channels** (type a channel and press Enter) and **Description**. **Last Update** stamps today's date automatically whenever the chart changes, and you can also set it yourself. The launch date shows as a dashed 🚀 line on the timeline. Click ▾ to fold the panel to a one-line summary. The header is included in Excel (a **Project** sheet), printouts and CSV exports |
| Owner tabs | Tabs along the bottom: **All tasks**, one per owner, and **Unassigned**, each with a task count (a red dot means that person has Off Track work). Click a name for that person's tasks, with their phases shown greyed for context, plus a snapshot: open, off track, past due, risks, next finish. New tasks added on a person's tab are assigned to them. **Print** on their tab offers a personal snapshot |
| Add task / milestone | **+ Task**, **+ Milestone**, or the `N` / `M` keys |
| Edit | Double-click a row or a bar, or press `Enter` |
| Dropdowns | In the task window, **Owner**, **Function** and **Stage Gate** are dropdowns listing every name, team and gate already in the project, including everything from an uploaded spreadsheet. **＋ Add new…** adds one. Choices stay in the list even after nobody is assigned them |
| Task details | Each task has a **Stage Gate** (R0, R1, R2, R3, D1, D2, D3, Post-Launch; shown in the first column), **Owner** (name), **Function** (team), **Status** (On Track, Off Track, Complete, Not Required) and a **Risk / Blocker** box. Groups roll up status from their sub-tasks: any Off Track makes the group Off Track, and all Complete makes it Complete. Tasks with a risk show ⚠. Off Track bars get a red outline, Not Required bars are faded and left out of progress |
| Move / change dates | Drag a bar. Drag its left or right edge to resize |
| Sub-tasks | `Tab` nests a task under the one above it, `Shift+Tab` moves it back out. Group bars span their sub-tasks automatically |
| Dependencies | In the task window, under **Dependencies** |
| Color | Pick one of 12 preset colors from the grid in the task window |
| Auto-schedule | When it's on, moving a task pushes everything that depends on it later. When it's off, conflicts show in red |
| Reorder | `Alt+↑` / `Alt+↓` |
| Zoom | Day / Week / Month, plus **Today** |
| Dark mode | The ☾ / ☀ button in the toolbar, or `Ctrl+Shift+D`. Your choice is remembered in `settings.json`. Until you pick one, Ghant follows your computer's light/dark setting |
| Working days & holidays | Durations, dragging, links and slip count **working days**. Set the working weekdays and holidays under **📅** in the view bar (or **More → Work calendar & holidays**). **＋ Add US federal holidays** fills in this year and next, and you can add company shutdowns. Days off are shaded on the timeline, and holidays are striped. Switch to plain calendar days there if you prefer |
| Dependency lag | In the task window, each dependency can be **after it finishes** or **starts together**, plus a lag in working days (negative = overlap). Lags show on the chart (+2d), and start-together links are dashed. CSV and Excel use the Microsoft Project format: `3FS+2d`, `4SS` |
| Critical path | **⚡ Critical path** outlines the chain of tasks that drives the launch date (or the project end if no launch date is set), with the slack or lateness in working days. Each task's slack is shown when you hover over it. Post-launch work (gate Post-Launch, or stand-alone tasks after launch) is measured to the project end instead |
| Baselines | **＋ Save current plan as a baseline…** (in the baseline menu) freezes today's plan, for example as "D1 approval". Faded bars show the baselined dates, and a **Slip** column shows how many working days each finish has moved (+ later, − earlier). Keep several baselines and pick which one to compare against. Slip is included in Excel, CSV and printouts |
| Filter & search | Search box (Ctrl+F), **Status**, **Function** and **Stage Gate** filters (pick several), **Past due**, **Critical only**. Filters combine with the owner tabs, and the phases around matching tasks stay visible for context |
| Select several | Ctrl/⌘+click to add tasks, Shift+click for a run, Ctrl+A for all. **Edit together…** changes owner, function, status, gate, progress or color, or moves dates by N working days, on all of them at once. **⧉ Duplicate** (Ctrl+D) copies a task or a whole phase, keeping the links inside it. Delete removes the whole selection, and Ctrl+Z undoes it |
| Undo / Redo | `Ctrl+Z` / `Ctrl+Y` |
| Save | `Ctrl+S`. After the first save, changes autosave |
| Excel | **Excel** button: an `.xlsx` workbook with a **Tasks** sheet (real dates, % progress, filters) and a colored **Gantt** timeline sheet |
| Print / PDF | **🖨 Print** button or `Ctrl+P`. Choose landscape/portrait, paper size, and whether to include the timeline and the task table. The whole project is fitted to the page width, and long charts split across pages. Pick **Save as PDF** as the printer to make a PDF |
| Upload CSV | **Upload CSV** brings in a schedule from any spreadsheet saved as CSV (Excel, Google Sheets, Smartsheet, MS Project). Ghant matches the columns for you (Task, Start, End, Days, Owner, Function, Status, Progress, Risk, Dependencies, Parent/WBS…), shows a preview, and lets you fix any column before importing into a new chart or the open one. It handles US or European dates, semicolons, title rows above the header, and phases shown by indenting task names. **More → Download CSV template** gives a ready-made starting file |
| Other exports | **More → Export CSV / JSON** |

On launch, Ghant reopens the chart you used last. Launching it a second time just brings the existing window back. When you close the browser tab, Ghant shuts itself down.

## How it works

* `ghant.pyw`: the entry point the desktop shortcut runs (on Windows it runs with no console window)
* `ghant/storage.py`: creates the local folders and handles save, load, backup and export
* `ghant/server.py`: a small web server that listens on `127.0.0.1` only and needs a random token for every launch
* `web/`: the chart editor (plain HTML, CSS and JS, no dependencies). `manual.html` is the user manual. `xlsx.js` builds Excel files in the browser. `store.js` saves either through the desktop server or straight to a folder on your computer from the browser
* `index.html`: sends GitHub Pages visitors to `web/`
* `ghant/icons.py`: the app icons stored as text (the installers write them to `assets/`)
* `install/`: installers for each OS, plus the one-line download scripts

It only uses the Python standard library, so there's nothing to `pip install`.

Run the tests: `python -m unittest discover -s tests`
Run without a shortcut: `python ghant.pyw` (options: `--port 9000`, `--stay-open`, `--no-browser`)
