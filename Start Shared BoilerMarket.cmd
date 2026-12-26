@echo off
cd /d "%~dp0"
node app/preflight.mjs
if "%errorlevel%"=="10" (
  start "" "http://localhost:3000"
  exit /b 0
)
if errorlevel 1 goto failed
node --env-file=.env.local -e "for(const k of ['SUPABASE_SECRET_KEY','SUPABASE_URL','NEXT_PUBLIC_APP_URL','SEPOLIA_RPC_URL'])if(!process.env[k]){console.error('Missing '+k+' in .env.local');process.exit(1)}"
if errorlevel 1 goto failed
cargo build --offline --manifest-path engine/Cargo.toml --bin market
if errorlevel 1 cargo build --manifest-path engine/Cargo.toml --bin market
if errorlevel 1 goto failed
call corepack pnpm@10.34.0 install --frozen-lockfile --prefer-offline
if errorlevel 1 goto failed
echo Open http://localhost:3000 when ready. Keep this window open.
node app/supervise.mjs
if errorlevel 1 goto failed
exit /b 0
:failed
echo Shared startup failed. Review the message above.
pause
exit /b 1
