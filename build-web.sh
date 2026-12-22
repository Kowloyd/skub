#!/bin/sh
# Compiles the core to WebAssembly and folds it into one self-contained page. Needs clang + lld + python3.
set -e; cd "$(dirname "$0")"; mkdir -p dist
clang++ --target=wasm32 -std=c++17 -O3 -ffp-contract=off -ffreestanding -nostdlib -fno-exceptions -fno-rtti -fno-threadsafe-statics \
  -Wl,--no-entry,--strip-all,-z,stack-size=65536 -o dist/skub.wasm core/skub_wasm.cpp
python3 - <<'P'
import base64
h=open('web/index.src.html').read()
for k,f in (('/*PRESETS*/','web/presets.js'),('/*APP*/','web/app.js')): h=h.replace(k,open(f).read())
h=h.replace('__WORKLET__',base64.b64encode(open('web/worklet.js','rb').read()).decode()).replace('__WASM__',base64.b64encode(open('dist/skub.wasm','rb').read()).decode())
open('dist/SKUB.html','w').write(h); print('dist/SKUB.html',len(h))
P
