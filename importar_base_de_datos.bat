@echo off
chcp 65001 > nul
echo ========================================================
echo   IMPORTAR ESQUEMA SQL - LIGA DE FUTBOL SALA (liga_futbol)
echo ========================================================
echo.

set "MYSQL=mysql"
where mysql >nul 2>&1 || set "MYSQL=C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe"

"%MYSQL%" -u root -p < "%~dp0schema.sql"

if %ERRORLEVEL% equ 0 (
    echo.
    echo ========================================================
    echo  Base de datos y tablas creadas correctamente.
    echo ========================================================
) else (
    echo.
    echo [ERROR] No se pudo importar el esquema. Revisa MySQL y la contrasena.
)
echo.
pause
