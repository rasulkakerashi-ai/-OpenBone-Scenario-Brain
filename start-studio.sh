#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
node --version
if [ ! -d node_modules ]; then npm install; fi
(node -e "setTimeout(()=>{const {exec}=require('node:child_process');exec(process.platform==='darwin'?'open http://127.0.0.1:4173':'xdg-open http://127.0.0.1:4173')},900)" >/dev/null 2>&1 || true) &
node web/server.js
