@echo off
:: ========================================================
:: Backup de base de datos para LigaPiston (Windows)
:: Guarda un dump completo de la base de datos activa
:: ========================================================

setlocal enabledelayedexpansion

set "PROJECT_DIR=%~dp0.."
cd /d "%PROJECT_DIR%"

set "RUNTIME_FILE=config\runtime.json"
set "BACKUP_DIR=backups"
for /f "tokens=*" %%a in ('powershell -command "Get-Date -Format yyyyMMdd_HHmmss"') do set "TIMESTAMP=%%a"

:: Leer base de datos activa desde runtime.json
if not exist "%RUNTIME_FILE%" (
  echo ❌ No se encuentra %RUNTIME_FILE%
  exit /b 1
)

for /f "tokens=*" %%a in ('node -e "try{console.log(require(\'%RUNTIME_FILE%\').activeDatabase || \'liga_futbol\')}catch(e){console.log(\'liga_futbol\')}"') do set "ACTIVE_DB=%%a"

:: Credenciales MySQL (desde .env o valores por defecto)
if exist ".env" (
  for /f "usebackq delims=" %%i in (".env") do (
    set "line=%%i"
    if not "!line:~0,1!"=="#" if not "!line!"=="" (
      for /f "tokens=1,* delims==" %%j in ("!line!") do set "%%j=%%k"
    )
  )
)

set "DB_HOST=%DB_HOST:~1,-1%"
set "DB_PORT=%DB_PORT:~1,-1%"
set "DB_USER=%DB_USER:~1,-1%"
set "DB_PASSWORD=%DB_PASSWORD:~1,-1%"

if not defined DB_HOST set "DB_HOST=localhost"
if not defined DB_PORT set "DB_PORT=3306"
if not defined DB_USER set "DB_USER=root"

:: Crear directorio de backups
if not exist "%BACKUP_DIR%" mkdir "%BACKUP_DIR%"

set "BACKUP_FILE=%BACKUP_DIR%\backup_%ACTIVE_DB%_%TIMESTAMP%.sql.gz"

echo ========================================================
echo Backup de base de datos: %ACTIVE_DB%
echo Host: %DB_HOST%:%DB_PORT%
echo Usuario: %DB_USER%
echo Archivo: %BACKUP_FILE%
echo ========================================================

:: Ejecutar mysqldump
if defined DB_PASSWORD (
  set "MYSQL_PWD=%DB_PASSWORD%"
  mysqldump -h %DB_HOST% -P %DB_PORT% -u %DB_USER% --single-transaction --routines --triggers --events %ACTIVE_DB% 2>nul | gzip > "%BACKUP_FILE%"
) else (
  mysqldump -h %DB_HOST% -P %DB_PORT% -u %DB_USER% --single-transaction --routines --triggers --events %ACTIVE_DB% 2>nul | gzip > "%BACKUP_FILE%"
)

if %errorlevel% equ 0 if exist "%BACKUP_FILE%" (
  echo.
  echo ✅ Backup completado: %BACKUP_FILE%
  echo   Tamaño: %BACKUP_FILE%
else
  echo.
  echo ❌ Error durante el backup
  del "%BACKUP_FILE%" 2>nul
  exit /b 1
)

:: Mantener solo los últimos 30 backups
set "MAX_BACKUPS=30"
for /f "skip=%MAX_BACKUPS% delims=" %%a in ('dir /b /o-d "%BACKUP_DIR%\backup_*.sql.gz" 2^>nul') do (
  del "%BACKUP_DIR%\%%a"
  echo   Eliminado: %%a
)

echo.
echo 🎉 Backup finalizado con éxito.
endlocal
