@echo off
title Detener Servidores Liga Futbol Sala
echo Cerrando todos los servidores Node.js...
taskkill /F /IM node.exe > nul 2>&1
echo.
echo ========================================================
echo   Todos los servidores han sido detenidos con exito.
echo ========================================================
echo.
pause
