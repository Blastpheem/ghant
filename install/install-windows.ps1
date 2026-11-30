# Ghant installer for Windows
# Creates a Desktop + Start Menu shortcut that launches Ghant with one click,
# and creates the local folders where your charts are saved.

$ErrorActionPreference = "Stop"
$Root = Split-Path $PSScriptRoot -Parent
Write-Host ""
Write-Host "Installing Ghant from: $Root" -ForegroundColor Cyan

function Test-Python($exe) {
    try {
        $v = & $exe -c "import sys; print('%d.%d' % sys.version_info[:2]); print(sys.executable)" 2>$null
        if ($LASTEXITCODE -ne 0 -or -not $v) { return $null }
        $ver = [version]$v[0]
        if ($ver -lt [version]"3.9") { return $null }
        return $v[1]
    } catch { return $null }
}

function Find-Python {
    foreach ($cand in @("py -3", "python", "python3")) {
        $parts = $cand.Split(" ")
        if (-not (Get-Command $parts[0] -ErrorAction SilentlyContinue)) { continue }
        $pyArgs = @()
        if ($parts.Count -gt 1) { $pyArgs = $parts[1..($parts.Count - 1)] }
        try {
            $v = & $parts[0] @pyArgs -c "import sys; print('%d.%d' % sys.version_info[:2]); print(sys.executable)" 2>$null
            if ($LASTEXITCODE -eq 0 -and $v -and ([version]$v[0] -ge [version]"3.9") -and ($v[1] -notmatch "WindowsApps\\python")) { return $v[1] }
        } catch {}
    }
    # common install locations (PATH may not be refreshed yet)
    $globs = @("$env:LOCALAPPDATA\Programs\Python\Python3*\python.exe", "$env:ProgramFiles\Python3*\python.exe")
    foreach ($g in $globs) {
        $hit = Get-ChildItem $g -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | Select-Object -First 1
        if ($hit -and (Test-Python $hit.FullName)) { return $hit.FullName }
    }
    return $null
}

$Py = Find-Python
if (-not $Py) {
    Write-Host "Python 3.9+ was not found. Ghant needs it (free, from python.org)." -ForegroundColor Yellow
    if (Get-Command winget -ErrorAction SilentlyContinue) {
        $ans = Read-Host "Install Python now with winget? [Y/n]"
        if ($ans -eq "" -or $ans -match "^[Yy]") {
            winget install -e --id Python.Python.3.12 --scope user --accept-package-agreements --accept-source-agreements
            $Py = Find-Python
        }
    }
    if (-not $Py) {
        Write-Host "Please install Python from https://www.python.org/downloads/ then run this installer again." -ForegroundColor Red
        exit 1
    }
}
Write-Host "Using Python: $Py"

# pythonw.exe = no black console window
$PyW = Join-Path (Split-Path $Py -Parent) "pythonw.exe"
if (-not (Test-Path $PyW)) { $PyW = $Py }

# Create local data folders now (Ghant also re-creates them on every startup)
$DataDir = & $Py -c "import sys; sys.path.insert(0, r'$Root'); from ghant.icons import ensure_icons; ensure_icons(); from ghant.storage import Workspace; print(Workspace().ensure().data_dir)"
Write-Host "Charts will be saved locally in: $DataDir" -ForegroundColor Green

# Shortcuts
$Shell = New-Object -ComObject WScript.Shell
$targets = @(
    (Join-Path ([Environment]::GetFolderPath("Desktop")) "Ghant.lnk"),
    (Join-Path ([Environment]::GetFolderPath("Programs")) "Ghant.lnk")
)
foreach ($lnkPath in $targets) {
    $lnk = $Shell.CreateShortcut($lnkPath)
    $lnk.TargetPath = $PyW
    $lnk.Arguments = "`"$Root\ghant.pyw`""
    $lnk.WorkingDirectory = $Root
    $lnk.IconLocation = "$Root\assets\ghant.ico,0"
    $lnk.Description = "Ghant - Gantt charts (saved locally)"
    $lnk.Save()
    Write-Host "Created shortcut: $lnkPath"
}

Write-Host ""
Write-Host "Done! Double-click 'Ghant' on your desktop to start." -ForegroundColor Green
$ans = Read-Host "Launch Ghant now? [Y/n]"
if ($ans -eq "" -or $ans -match "^[Yy]") { Start-Process -FilePath $PyW -ArgumentList "`"$Root\ghant.pyw`"" -WorkingDirectory $Root }
