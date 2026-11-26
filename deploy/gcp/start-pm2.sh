#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT_DIR"

pm2 start webs/tier/backEnd/server.js --name liga-tier --cwd "$ROOT_DIR" --time
pm2 start webs/ref/backEnd/server.js --name liga-ref --cwd "$ROOT_DIR" --time
pm2 save

echo "Servicios iniciados."
echo "Admin: http://<IP_EXTERNA>:3000/admin.html"
echo "Arbitro: http://<IP_EXTERNA>:3001/index.html"
