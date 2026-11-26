# ProyectoLiga - Liga Fútbol Sala

Proyecto completo para gestionar una liga de fútbol sala de **4 equipos** con:
- **Panel Admin Unificado** (temporadas/BBDD, equipos, horarios, partidos, corrección de goles/eventos).
- **Web Tierlist** (votación jugadores/sustitutos, moderación, cálculo de tierlist).
- **Web Árbitro** (acta en directo, goles/tarjetas, pausa/reanudación).
- **MySQL** como base de datos (compatible con despliegue en VM Oracle Cloud estudiante).

## Credenciales Admin

- El usuario/contraseña admin se genera en `config/admin.json`.
- También se muestra en consola al iniciar los servidores.
- **Usuario actual:** `admin`
- **Contraseña actual:** ver `config/admin.json` (generada aleatoriamente).

> Cambia la contraseña editando `config/admin.json` si lo necesitas.

## Arranque más fácil (Docker / recomendado)

Requisitos: **Docker** y **Docker Compose**.

```bash
docker compose up -d --build
```

Eso levanta MySQL, importa `schema.sql`, y arranca los dos servidores.

URLs:
- Admin Unificado: http://localhost:3000/admin.html
- Tierlist: http://localhost:3000/index.html
- Equipos/Calendario: http://localhost:3000/equipos.html
- Árbitro: http://localhost:3001/index.html

Para parar:
```bash
docker compose down
```

> Si quieres cambiar credenciales de BD antes de arrancar, copia `.env.example` a `.env`.

## Arranque en Windows (sin Docker)

1. Instala **Node.js LTS** y **MySQL/MariaDB**.
2. Importa `schema.sql` (`mysql -u root -p < schema.sql` o `importar_base_de_datos.bat`).
3. Revisa `.env` en `webs/tier/backEnd/.env` y `webs/ref/backEnd/.env` (puedes partir de `.env.example`).
4. Instala dependencias:
   ```bat
   cd webs\tier\backEnd && npm install
   cd ..\..\ref\backEnd && npm install
   ```
5. Ejecuta `iniciar_todo.bat`.

## Despliegue en Google Cloud (fácil)

### Opción A: Compute Engine + Docker (la más fácil)

1. Crea una VM Ubuntu en **Compute Engine**.
2. Abre firewall TCP: `22`, `3000`, `3001`.
3. Instala Docker en la VM.
4. Sube el proyecto y ejecuta:
   ```bash
   docker compose up -d --build
   ```
5. Entra a `http://IP_EXTERNA:3000/admin.html`.

### Opción B: Compute Engine + Node/PM2 (sin Docker)

1. Crea VM Ubuntu y abre puertos `22,3000,3001`.
2. Sube/clona el proyecto.
3. Ejecuta:
   ```bash
   bash deploy/gcp/setup-vm.sh
   sudo mysql < schema.sql
   # ajusta webs/*/backEnd/.env
   bash deploy/gcp/start-pm2.sh
   ```

> También puedes usar **Cloud SQL para MySQL**: solo cambia `DB_HOST/USER/PASSWORD/PORT` en los `.env`.

## Funciones del Admin Unificado

- **Temporadas/BBDD**: crear BBDD vacía desde `schema.sql`, activar temporada, resetear/vaciar BBDD activa.
- **Equipos**: crear 4 equipos por defecto y renombrar equipos.
- **Calendario**: generar 12/15/18 jornadas para 4 equipos, 2 partidos por jornada.
- **Corrección de partidos**: editar marcador, estado, minuto, fecha; añadir/eliminar eventos (GOL/ASISTENCIA/AMARILLA/ROJA); asignar árbitro/PIN, pausar/reanudar. Recalcula clasificación.

## Regla de calendario

4 equipos, todos juegan cada jornada, 2 partidos por jornada. No se repite enfrentamiento hasta completar todos contra todos:

- J1: 1 vs 2, 3 vs 4
- J2: 1 vs 3, 2 vs 4
- J3: 1 vs 4, 2 vs 3
- J4: repite ciclo (alternando local/visitante por ciclo)

12 jornadas = 4 ciclos · 15 = 5 ciclos · 18 = 6 ciclos.

## Estructura

```text
ProyectoLiga/
├── config/                  # admin.json (password random), runtime.json (BBDD activa)
├── schema.sql               # Esquema MySQL completo
├── webs/
│   ├── tier/                # Puerto 3000: tierlist + admin unificado
│   └── ref/                 # Puerto 3001: árbitro
├── java/ligaPiston/         # Generador Java (legacy/soporte)
└── resources/players/       # Fotos
```

## Notas

- Las temporadas/BBDD creadas desde admin son bases MySQL nuevas con el esquema vacío.
- El admin unificado usa `config/runtime.json` para saber qué BBDD está activa.
- Para corregir errores humanos del árbitro: usa **Partidos & Correcciones** en `admin.html`.
