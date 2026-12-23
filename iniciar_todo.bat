@echo off
title Servidores Liga Futbol Sala - Panel de Control
cd /d "%~dp0"

set "NODE_BIN=%ProgramFiles%\nodejs\node.exe"
if not exist "%NODE_BIN%" set "NODE_BIN=node"

echo ========================================================
echo   LIGA FUTBOL SALA - SERVIDORES WEB
echo ========================================================
echo.
echo Iniciando servidores...

:: Detener instancias previas para evitar colisiones
taskkill /F /IM node.exe > nul 2>&1

:: Lanzar en segundo plano sin abrir ventanas extra
start "" /B "%NODE_BIN%" "webs\tier\backEnd\server.js"
start "" /B "%NODE_BIN%" "webs\ref\backEnd\server.js"

ping 127.0.0.1 -n 3 > nul

echo.
echo Abriendo navegadores...
start http://localhost:3000
start http://localhost:3001

echo.
echo ========================================================
echo   SERVIDORES ACTIVOS:
echo   - Inicio (hub de accesos): http://localhost:3000/index.html
echo   - Admin Unificado (todo junto): http://localhost:3000/admin.html
echo   - Tierlist jugadores: http://localhost:3000/tierlist.html
echo   - Tierlist Sustitutos: http://localhost:3000/sustitutos.html
echo   - Asignar partidos: http://localhost:3000/asignar.html
echo   - Correcciones manuales: http://localhost:3000/correcciones.html
echo   - Tabla en directo: http://localhost:3000/tabla.html
echo   - Equipos y Calendario: http://localhost:3000/equipos.html
echo   - Arbitro:  http://localhost:3001/index.html
echo.
echo   (Credenciales Admin: ver config/admin.json - se muestran al iniciar)
echo.
echo   ESTA ES LA UNICA VENTANA DE CONTROL.
echo   Para APAGAR los servidores y salir, pulsa cualquier tecla.
echo ========================================================
echo.
pause

echo Deteniendo servidores...
taskkill /F /IM node.exe > nul 2>&1
echo Todo apagado correctamente.
