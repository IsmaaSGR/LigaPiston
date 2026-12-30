# Servidores Liga Futbol Sala - Panel de Control (PowerShell)
Write-Host "========================================================"
Write-Host "  LIGA FUTBOL SALA - SERVIDORES WEB"
Write-Host "========================================================"
Write-Host ""
Write-Host "Iniciando servidores..."

# Detener instancias previas
Get-Process -Name "node" -ErrorAction SilentlyContinue | Stop-Process -Force

# Verificar PostgreSQL
Write-Host ""
Write-Host "[1/3] Verificando PostgreSQL..."
Write-Host "Saltando arranque automático. Asegurate de que PostgreSQL esté en puerto 5432."

# Lanzar servidores Node.js en segundo plano
Write-Host ""
Write-Host "[2/3] Iniciando servidores Node.js..."
$baseDir = Split-Path -Parent $MyInvocation.MyCommand.Definition

Start-Process -FilePath "node.exe" -ArgumentList "server.js" -WorkingDirectory "$baseDir\webs\tier\backEnd" -WindowStyle Hidden
Start-Process -FilePath "node.exe" -ArgumentList "server.js" -WorkingDirectory "$baseDir\webs\ref\backEnd" -WindowStyle Hidden
Start-Process -FilePath "node.exe" -ArgumentList "server.js" -WorkingDirectory "$baseDir\webs\administracion\backEnd" -WindowStyle Hidden

Start-Sleep -Seconds 5

Write-Host ""
Write-Host "========================================================"
Write-Host "  SERVIDORES ACTIVOS:"
Write-Host "  - Tierlist (web pública):     http://localhost:3000/"
Write-Host "  - Tierlist Jugadores:         http://localhost:3000/tierlist.html"
Write-Host "  - Tabla en directo:           http://localhost:3000/tabla.html"
Write-Host "  - Equipos y Calendario:       http://localhost:3000/equipos.html"
Write-Host "  - Arbitro (puerto 3001):      http://localhost:3001/"
Write-Host "  - Administracion (puerto 3002): http://localhost:3002/admin.html"
Write-Host ""
Write-Host "  Credenciales Admin: ver config/admin.json"
Write-Host ""
Write-Host "  Para APAGAR los servidores, ejecuta: parar_todo.bat"
Write-Host "========================================================"
Write-Host ""
Read-Host "Presione Enter para continuar..."