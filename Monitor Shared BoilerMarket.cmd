@echo off
cd /d "%~dp0"
node --env-file=.env.local app/host.mjs --watch --backup
if errorlevel 1 pause
