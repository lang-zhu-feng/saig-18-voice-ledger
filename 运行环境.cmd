@echo off
rem Called by scripts in this directory. Keep the chosen interpreter in the caller's setlocal.
if defined PYTHON_EXE goto validate
if exist "%~dp0.venv\Scripts\python.exe" set "PYTHON_EXE=%~dp0.venv\Scripts\python.exe"
if defined PYTHON_EXE goto validate
for /f "tokens=1" %%T in ('py -0p 2^>nul ^| findstr /L "3.12"') do (
    if not defined PYTHON_EXE for /f "delims=" %%P in ('py %%T -B -c "import sys;print(sys.executable)" 2^>nul') do set "PYTHON_EXE=%%P"
)
if not defined PYTHON_EXE set "PYTHON_EXE=python"
:validate
"%PYTHON_EXE%" -B -c "import sys;sys.exit(sys.version_info[:2] < (3, 10))" >nul 2>nul
if not errorlevel 1 exit /b 0
echo 请安装 Windows 64 位 Python 3.12 或设置 PYTHON_EXE 指向 python.exe。参阅 README.md。
exit /b 1
