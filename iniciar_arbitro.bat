@echo off
title Arbitro - Liga Futbol Sala
set "NODE_BIN=%ProgramFiles%\nodejs\node.exe"
if not exist "%NODE_BIN%" set "NODE_BIN=node"

echo ========================================================
echo   Iniciando Webapp Oficial del Arbitro (Web 2)
echo   Liga Futbol Sala - Puerto: 3001
echo ========================================================
echo.
start http://localhost:3001
cd /d "%~dp0webs\ref\backEnd"
"%NODE_BIN%" server.js
pause
