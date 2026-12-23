@echo off
chcp 65001 > nul
echo ========================================================
echo   IMPORTAR ESQUEMA SQL - LIGA FÚTBOL 7 (liga_futbol)
echo ========================================================
echo.
"C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe" -u root -p2003 < "%~dp0schema.sql"

if %ERRORLEVEL% equ 0 (
    echo.
    echo ========================================================
    echo  ¡Base de datos y tablas creadas exitosamente!
    echo ========================================================
) else (
    echo.
    echo [ERROR] Hubo un problema al importar con la contraseña configurada.
)
echo.
pause
