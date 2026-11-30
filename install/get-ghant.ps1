# One-line installer / updater for Windows (no git needed):
#   irm https://raw.githubusercontent.com/Blastpheem/ghant/main/install/get-ghant.ps1 | iex
#
# Downloads the latest Ghant from GitHub into %LOCALAPPDATA%\Ghant\app and
# creates the desktop shortcut. Your charts live in a separate folder
# (Documents\Ghant) so updating never touches them.

$ErrorActionPreference = "Stop"
$Repo = "Blastpheem/ghant"
$Dest = Join-Path $env:LOCALAPPDATA "Ghant\app"
$Tmp  = Join-Path $env:TEMP ("ghant-" + [guid]::NewGuid())
New-Item -ItemType Directory -Force -Path $Tmp | Out-Null

Write-Host "Downloading Ghant from github.com/$Repo ..."
Invoke-WebRequest -UseBasicParsing "https://github.com/$Repo/archive/refs/heads/main.zip" -OutFile "$Tmp\ghant.zip"
Expand-Archive "$Tmp\ghant.zip" -DestinationPath $Tmp -Force
$Src = Get-ChildItem $Tmp -Directory | Select-Object -First 1

if (Test-Path $Dest) { Remove-Item $Dest -Recurse -Force }
New-Item -ItemType Directory -Force -Path (Split-Path $Dest -Parent) | Out-Null
Move-Item $Src.FullName $Dest
Remove-Item $Tmp -Recurse -Force

& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Dest "install\install-windows.ps1")
