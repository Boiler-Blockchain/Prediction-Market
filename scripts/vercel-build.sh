#!/usr/bin/env bash
set -euo pipefail
work=$(mktemp -d)
if ! command -v cargo >/dev/null; then
  curl -fsSL https://sh.rustup.rs -o "$work/rustup.sh"
  sh "$work/rustup.sh" -y --profile minimal --default-toolchain 1.91.1
  source "$HOME/.cargo/env"
fi
cargo build --locked --release --manifest-path engine/Cargo.toml --bin market
mkdir -p engine/target/debug
install -m 755 engine/target/release/market engine/target/debug/market

# Ship a relocatable Python runtime with the Node functions that score trades.
python3 -m pip install --disable-pip-version-check --target "$work/tools" uv==0.9.18
"$work/tools/bin/uv" python install --install-dir "$work/python" --no-bin 3.12
python_home=$(find "$work/python" -type d -name 'cpython-3.12.*' -print -quit)
test -x "$python_home/bin/python3.12"
mkdir -p runtime-python/bin runtime-python/lib
cp "$python_home/bin/python3.12" runtime-python/bin/
cp -L "$python_home/lib/libpython3.12.so.1.0" runtime-python/lib/
cp -R "$python_home/lib/python3.12" runtime-python/lib/
VERCEL=1 node --test app/scores.test.mjs
node node_modules/next/dist/bin/next build
