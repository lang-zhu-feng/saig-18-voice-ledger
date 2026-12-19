@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
set "PYTHONUTF8=1"
call "运行环境.cmd"
if not errorlevel 1 "%PYTHON_EXE%" -B install_model.py %*
set "STATUS=%errorlevel%"
if not defined SAIG_HEADLESS pause
exit /b %STATUS%
