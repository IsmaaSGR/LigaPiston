#!/bin/bash
# ========================================================
# Backup de base de datos para LigaPiston
# Guarda un dump completo de la base de datos activa definida en runtime.json
# ========================================================

set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUNTIME_FILE="$PROJECT_DIR/config/runtime.json"
BACKUP_DIR="$PROJECT_DIR/backups"
TIMESTAMP=$(date +%Y%m%d_%H%M%S)

# Leer base de datos activa desde runtime.json
if [ ! -f "$RUNTIME_FILE" ]; then
  echo "❌ No se encuentra $RUNTIME_FILE"
  exit 1
fi

ACTIVE_DB=$(node -e "try { console.log(require('$RUNTIME_FILE').activeDatabase || 'liga_futbol'); } catch(e) { console.log('liga_futbol'); }")

# Credenciales MySQL (desde .env o valores por defecto)
if [ -f "$PROJECT_DIR/.env" ]; then
  set -a; . "$PROJECT_DIR/.env"; set +a
fi
DB_HOST="${DB_HOST:-localhost}"
DB_PORT="${DB_PORT:-3306}"
DB_USER="${DB_USER:-root}"
DB_PASSWORD="${DB_PASSWORD:-}"

# Crear directorio de backups
mkdir -p "$BACKUP_DIR"

BACKUP_FILE="$BACKUP_DIR/backup_${ACTIVE_DB}_${TIMESTAMP}.sql.gz"

echo "📦 Iniciando backup de la base de datos: $ACTIVE_DB"
echo "   Host: $DB_HOST:$DB_PORT"
echo "   Usuario: $DB_USER"
echo "   Archivo: $BACKUP_FILE"

# Ejecutar mysqldump
if [ -n "$DB_PASSWORD" ]; then
  MYSQL_PWD="$DB_PASSWORD" mysqldump \
    -h "$DB_HOST" \
    -P "$DB_PORT" \
    -u "$DB_USER" \
    --single-transaction \
    --routines \
    --triggers \
    --events \
    "$ACTIVE_DB" 2>/dev/null | gzip > "$BACKUP_FILE"
else
  mysqldump \
    -h "$DB_HOST" \
    -P "$DB_PORT" \
    -u "$DB_USER" \
    --single-transaction \
    --routines \
    --triggers \
    --events \
    "$ACTIVE_DB" 2>/dev/null | gzip > "$BACKUP_FILE"
fi

if [ $? -eq 0 ] && [ -s "$BACKUP_FILE" ]; then
  echo "✅ Backup completado: $BACKUP_FILE"
  echo "   Tamaño: $(du -h "$BACKUP_FILE" | cut -f1)"
else
  echo "❌ Error durante el backup"
  rm -f "$BACKUP_FILE"
  exit 1
fi

# Mantener solo los últimos 30 backups (o configurable)
MAX_BACKUPS="${MAX_BACKUPS:-30}"
COUNT=$(ls -1 "$BACKUP_DIR"/backup_*.sql.gz 2>/dev/null | wc -l)
if [ "$COUNT" -gt "$MAX_BACKUPS" ]; then
  echo "🧹 Limpiando backups antiguos (manteniendo últimos $MAX_BACKUPS)..."
  ls -t "$BACKUP_DIR"/backup_*.sql.gz | tail -n +$((MAX_BACKUPS + 1)) | xargs rm -f
  echo "   Backups restantes: $(ls -1 "$BACKUP_DIR"/backup_*.sql.gz 2>/dev/null | wc -l)"
fi

echo "🎉 Backup finalizado con éxito."
