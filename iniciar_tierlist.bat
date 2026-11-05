@echo off
title Tierlist - Liga Futbol Sala
set "NODE_BIN=%ProgramFiles%\nodejs\node.exe"
if not exist "%NODE_BIN%" set "NODE_BIN=node"

echo ========================================================
echo   Iniciando Plataforma de Votacion Tierlist (Web 1)
echo   Liga Futbol Sala - Puerto: 3000
echo ========================================================
echo.
start http://localhost:3000
cd /d "%~dp0webs\tier\backEnd"
"%NODE_BIN%" server.js
pause
