@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
set "PYTHONUTF8=1"
call "运行环境.cmd"
if errorlevel 1 goto failed
"%PYTHON_EXE%" -B launch.py
if not errorlevel 1 exit /b 0
:failed
if not defined SAIG_HEADLESS pause
exit /b 1
