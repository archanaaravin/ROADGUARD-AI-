@echo off
setlocal EnableExtensions
REM ===================================================================
REM  ROADGUARD AI - one-click launcher for Windows
REM  First run: creates .venv and installs packages (internet needed).
REM  Later runs start in a few seconds and work offline.
REM  Options:  run.bat --no-ai   skip the YOLO / PyTorch install
REM            run.bat --test    run the automated test suite and exit
REM ===================================================================
cd /d "%~dp0"
title ROADGUARD AI
echo.
echo   ROADGUARD AI  ^|  Context-aware safety intelligence (research prototype)
echo   -------------------------------------------------------------------
echo.

set "PY="
where py >nul 2>nul && set "PY=py -3"
if not defined PY where python >nul 2>nul && set "PY=python"
if not defined PY (
  echo [X] Python was not found. Install Python 3.11 or 3.12 from https://www.python.org/downloads/
  echo     and tick "Add python.exe to PATH" during setup. Then run this file again.
  pause & exit /b 1
)
%PY% -c "import sys; sys.exit(0 if (3,10)<=sys.version_info[:2]<=(3,13) else 1)"
if errorlevel 1 (
  echo [X] Python 3.10 to 3.13 is required. Found:
  %PY% --version
  pause & exit /b 1
)

if not exist ".venv\Scripts\python.exe" (
  echo [1/3] Creating a private Python environment in .venv ...
  %PY% -m venv .venv || goto :fail
)
set "VPY=%CD%\.venv\Scripts\python.exe"

if not exist ".venv\core.ok" (
  echo [2/3] Installing core packages ^(first run only^) ...
  "%VPY%" -m pip install --upgrade pip >nul
  "%VPY%" -m pip install -r backend\requirements.txt || goto :fail
  echo ok> ".venv\core.ok"
)

if /I "%~1"=="--no-ai" goto :skipai
if not exist ".venv\ai.ok" (
  echo [3/3] Installing YOLO11n + ByteTrack ^(Ultralytics + PyTorch CPU, about 1 GB, first run only^) ...
  "%VPY%" -m pip install -r backend\requirements-ai.txt
  if errorlevel 1 (
    echo [!] The AI packages could not be installed. The synthetic demo, simulator, assistant and map still work.
    echo     Try again later with internet, or run:  .venv\Scripts\python -m pip install -r backend\requirements-ai.txt
  ) else (
    echo ok> ".venv\ai.ok"
  )
)
:skipai

if /I "%~1"=="--test" (
  pushd backend
  "%VPY%" -m pytest
  popd
  pause & exit /b
)

if not exist "backend\.env" copy "backend\.env.example" "backend\.env" >nul

echo.
echo   Starting server at  http://127.0.0.1:8000
echo   API documentation:  http://127.0.0.1:8000/docs
echo   Close this window or press Ctrl+C to stop.
echo.
start "" cmd /c "timeout /t 4 /nobreak >nul & start "" http://127.0.0.1:8000/"
pushd backend
"%VPY%" -m uvicorn app.main:app --host 127.0.0.1 --port 8000
popd
pause
exit /b 0

:fail
echo.
echo [X] Setup failed. Check your internet connection and the messages above, then run run.bat again.
echo     If it keeps failing, delete the .venv folder and retry.
pause
exit /b 1
