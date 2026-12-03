@echo off
rem Starter Hama perlemonster paa denne PC-en. Krever Python 3 (python.org).
cd /d "%~dp0"
where py >nul 2>nul
if %errorlevel%==0 (
  py -3 server.py %*
) else (
  python server.py %*
)
if errorlevel 1 (
  echo.
  echo Fant ikke Python, eller serveren stoppet med en feil.
  echo Installer Python 3 fra https://www.python.org/downloads/ og huk av for "Add python.exe to PATH".
)
pause
