@echo off
setlocal
cd /d "%~dp0"
if exist "ml\.venv\Scripts\python.exe" (
    "ml\.venv\Scripts\python.exe" ml\setup_inference.py %*
) else (
    py -3.11 ml\setup_inference.py %*
)
exit /b %errorlevel%
