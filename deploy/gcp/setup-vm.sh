#!/usr/bin/env bash
set -euo pipefail

# Setup para VM Ubuntu/Debian en Google Cloud Compute Engine
# Ejecutar desde la raíz del proyecto: bash deploy/gcp/setup-vm.sh

if [ "${EUID}" -eq 0 ]; then
  SUDO=""
else
  SUDO="sudo"
fi

$SUDO apt update
$SUDO apt install -y curl git mysql-server

# Node.js LTS (NodeSource)
if ! command -v node >/dev/null 2>&1; then
  curl -fsSL https://deb.nodesource.com/setup_lts.x | $SUDO -E bash -
  $SUDO apt install -y nodejs
fi

$SUDO npm i -g pm2

# Instalar dependencias del proyecto
(cd webs/tier/backEnd && npm install)
(cd webs/ref/backEnd && npm install)

# Crear .env si no existen
[ -f webs/tier/backEnd/.env ] || cp webs/tier/backEnd/.env.example webs/tier/backEnd/.env
[ -f webs/ref/backEnd/.env ] || cp webs/ref/backEnd/.env.example webs/ref/backEnd/.env
[ -f config/admin.json ] || cp config/admin.example.json config/admin.json
[ -f config/runtime.json ] || cp config/runtime.example.json config/runtime.json

echo ""
echo "Setup base completado."
echo "1) Configura MySQL y crea/importa schema.sql"
echo "2) Revisa webs/tier/backEnd/.env y webs/ref/backEnd/.env"
echo "3) Cambia la contrasena de config/admin.json"
echo "4) Arranca con: bash deploy/gcp/start-pm2.sh"
