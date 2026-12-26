@echo off
cd /d "%~dp0"
cargo build --offline --manifest-path engine/Cargo.toml --bin market
if errorlevel 1 cargo build --manifest-path engine/Cargo.toml --bin market
if errorlevel 1 goto failed
node app/launch.mjs
if errorlevel 1 goto failed
exit /b 0
:failed
echo Could not start BoilerMarket. See the error above.
pause
exit /b 1
