@echo off
title Annie AI Desktop Assistant - Smart Launcher
echo ===================================================
echo   ANNIE AI // RTX 4050 Smart Desktop Launcher
echo ===================================================
cd /d "%~dp0"

:: Clear any inherited Electron environment variables (fixes Electron crash if launched from IDE/terminal)
set ELECTRON_RUN_AS_NODE=

echo [1/3] Closing any old hanging background sessions...
for /f "tokens=5" %%a in ('netstat -aon ^| findstr :5173 2^>nul') do taskkill /f /pid %%a 2>nul
for /f "tokens=5" %%a in ('netstat -aon ^| findstr :8055 2^>nul') do taskkill /f /pid %%a 2>nul
for /f "tokens=5" %%a in ('netstat -aon ^| findstr :8000 2^>nul') do taskkill /f /pid %%a 2>nul
taskkill /f /im electron.exe 2>nul
taskkill /f /im node.exe /fi "WINDOWTITLE eq Annie*" 2>nul

echo [2/3] Checking environment and building latest updates...
call npm run build

echo [3/3] Launching AI Servers and Annie Desktop Assistant...
echo Starting Backend AI Services (Whisper STT on Port 8055)...

set "ANNIE_PY=python"
if exist "%LOCALAPPDATA%\Programs\Python\Python311\python.exe" set "ANNIE_PY=%LOCALAPPDATA%\Programs\Python\Python311\python.exe"
set "FOR_DISABLE_CONSOLE_CTRL_HANDLER=1"

:: Start Whisper STT + Ultron Unified Backend with logging
start /b cmd /c ""%ANNIE_PY%" stt_server.py > stt_server.log 2>&1"
ping 127.0.0.1 -n 6 >nul

echo. Please wait while Electron launches on your screen...
call npm run dev
pause
