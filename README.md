# LigaPiston — Gestor de liga de fútbol sala

Aplicación web para gestionar una liga de fútbol sala de **4 equipos**: panel de administración unificado, tierlist de jugadores, tabla de clasificación en directo y panel de árbitro para móvil.

Proyecto full stack con frontend en **HTML/CSS/JavaScript** y backend en **Node.js + Express + MySQL**, preparado para ejecutarse con Docker o en local.

## Funcionalidades

### Panel de administración
- Gestión de temporadas y bases de datos: crear, activar y reiniciar una temporada.
- Equipos y plantillas (hasta 6 jugadores por equipo), con sorteo equilibrado por tiers.
- Calendario de 12, 15 o 18 jornadas (2 partidos por jornada).
- Corrección de partidos: marcador, estado, minuto, fecha y eventos.
- Asignación de árbitro (participante, jugador o sustituto) y cambio de árbitro en juego.
- Registro de cambios de jugador y gestión de sanciones.

### Tierlist
- Votación de jugadores y sustitutos mediante clave de acceso.
- Apertura y cierre de votaciones.
- Cálculo y publicación de la tierlist definitiva.
- Moderación de votos desde el panel de administración.

### Panel del árbitro
- Acta en directo desde el móvil: goles, asistencias, tarjetas y penaltis.
- Partidos en dos partes de 25 minutos, con pausa y reanudación.
- La pausa se guarda en base de datos, por lo que puede retomarse otro día.
- Control de acceso por clave por partido.

### Tabla en directo
- Clasificación estilo Sofascore: PJ, G/E/P, GF/GC/DG, últimos 5 y puntos.
- Los partidos en curso cuentan al momento.
- Actualización automática cada 5 segundos.
- Detalle de estadísticas por jugador al pulsar un equipo.

## Stack

| Capa | Tecnología |
|------|------------|
| Frontend | HTML5, CSS3, JavaScript (vanilla) |
| Backend | Node.js 20, Express 4, mysql2, multer, cors, dotenv |
| Base de datos | MySQL 8 |
| Infraestructura | Docker Compose, PM2 (despliegue en GCP) |

## Estructura del proyecto

```text
LigaPiston/
├── config/
│   ├── admin.example.json      # Plantilla de credenciales del admin
│   └── runtime.example.json    # Plantilla de estado de temporadas
├── deploy/gcp/                 # Scripts de despliegue en Google Cloud
├── resources/players/          # Fotos de jugadores
├── webs/
│   ├── tier/                   # Puerto 3000: tierlist + admin unificado
│   └── ref/                    # Puerto 3001: panel del árbitro
├── schema.sql                  # Esquema completo de MySQL
├── docker-compose.yml
├── iniciar_todo.bat            # Arranque local en Windows
└── parar_todo.bat
```

## Puesta en marcha con Docker (recomendado)

Requisitos: **Docker** y **Docker Compose**.

```bash
cp .env.example .env
# Edita .env y define una contraseña para DB_PASSWORD
docker compose up -d --build
```

En Windows:

```bat
copy .env.example .env
notepad .env
docker compose up -d --build
```

Servicios disponibles:

| URL | Descripción |
|-----|-------------|
| http://localhost:3000/index.html | Hub de accesos |
| http://localhost:3000/admin.html | Panel de administración |
| http://localhost:3000/tierlist.html | Tierlist de jugadores |
| http://localhost:3000/sustitutos.html | Tierlist de sustitutos |
| http://localhost:3000/tabla.html | Tabla en directo |
| http://localhost:3000/equipos.html | Equipos y calendario |
| http://localhost:3001/index.html | Panel del árbitro |

Para parar:

```bash
docker compose down
```

## Puesta en marcha en local (sin Docker)

Requisitos: **Node.js 20+** y **MySQL 8**.

1. Importa el esquema:

   ```bash
   mysql -u root -p < schema.sql
   ```

   En Windows también puedes usar `importar_base_de_datos.bat`.

2. Crea los archivos de configuración:

   ```bat
   copy .env.example .env
   copy webs\tier\backEnd\.env.example webs\tier\backEnd\.env
   copy webs\ref\backEnd\.env.example webs\ref\backEnd\.env
   copy config\admin.example.json config\admin.json
   ```

3. Ajusta las credenciales de MySQL en los dos `.env` y cambia la contraseña de `config/admin.json`.

4. Instala dependencias:

   ```bat
   cd webs\tier\backEnd && npm install
   cd ..\..\ref\backEnd && npm install
   ```

5. Arranca los servidores:

   ```bat
   iniciar_todo.bat
   ```

## Variables de entorno

| Variable | Descripción | Ejemplo |
|----------|-------------|---------|
| `DB_HOST` | Host de MySQL | `localhost` |
| `DB_PORT` | Puerto de MySQL | `3306` |
| `DB_USER` | Usuario de MySQL | `root` |
| `DB_PASSWORD` | Contraseña de MySQL | `tu_contraseña` |
| `DB_NAME` | Base de datos inicial | `liga_futbol` |
| `PORT` | Puerto del servidor | `3000` / `3001` |

## Credenciales de administración

- `config/admin.json` **no se sube al repositorio**.
- Crea tu copia a partir de `config/admin.example.json` y cambia la contraseña.
- Las credenciales se muestran en la consola al arrancar los servidores.

## Seguridad

- `.env`, `config/admin.json` y `config/runtime.json` están excluidos mediante `.gitignore`.
- No subas credenciales reales al repositorio.
- Si sospechas que una contraseña ha quedado expuesta, cámbiala y revisa el historial de Git.

## Despliegue en Google Cloud

### Opción A: Compute Engine + Docker

1. Crea una VM Ubuntu en Compute Engine.
2. Abre los puertos TCP `22`, `3000` y `3001`.
3. Instala Docker, clona el proyecto y ejecuta:

   ```bash
   docker compose up -d --build
   ```

4. Accede a `http://IP_EXTERNA:3000/admin.html`.

### Opción B: Compute Engine + Node/PM2

```bash
bash deploy/gcp/setup-vm.sh
sudo mysql < schema.sql
bash deploy/gcp/start-pm2.sh
```

También puedes usar **Cloud SQL para MySQL** cambiando las variables `DB_*` en los `.env`.

## Roadmap

- [ ] Añadir capturas de pantalla al README.
- [ ] Tests automatizados del cálculo de clasificación y tierlist.
- [ ] Migrar el frontend a un framework con componentes.

## Licencia

Proyecto personal sin licencia definida. Si quieres publicarlo como open source, una opción habitual es la licencia MIT.
