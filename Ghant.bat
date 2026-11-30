@echo off
REM Starts Ghant without installing a shortcut. (INSTALL-Windows.bat makes a desktop icon.)
cd /d "%~dp0"
where pyw >nul 2>nul && (start "" pyw -3 "%~dp0ghant.pyw" & exit /b)
where pythonw >nul 2>nul && (start "" pythonw "%~dp0ghant.pyw" & exit /b)
python "%~dp0ghant.pyw"
