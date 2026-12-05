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
- Inicio (hub de accesos): http://localhost:3000/index.html
- Tierlist de jugadores: http://localhost:3000/tierlist.html
- Admin Unificado (todo junto): http://localhost:3000/admin.html
- Tabla en directo: http://localhost:3000/tabla.html
- Equipos/Calendario: http://localhost:3000/equipos.html
- Sustitutos / votación: http://localhost:3000/sustitutos.html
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

## Hub de inicio

`index.html` ya no es la votación de la tierlist: es un **centro de accesos** con tarjetas a la tierlist de jugadores, la tabla de clasificación, el panel del árbitro y la administración. También enlaza las herramientas de sustitutos, equipos/calendario, asignación de partidos y correcciones. La tierlist de jugadores vive ahora en `tierlist.html`.

## Funciones del Admin Unificado

- **Temporadas/BBDD**: crear BBDD vacía desde `schema.sql`, activar temporada y resetear la temporada activa. El reset conserva **solo jugadores y sustitutos** (nombre, foto y ficha); borra equipos, calendario, partidos, eventos, alineaciones, clasificación, votos, participantes y claves. Las estadísticas y tiers de los jugadores vuelven a cero y las tierlists quedan de nuevo **abiertas**. También se puede cambiar de temporada desde el selector superior.
- **Tierlist (abrir / cerrar)**: cada tierlist (jugadores y sustitutos) muestra su estado en el admin. Mientras está **abierta**, los votantes entran con su clave. Al pulsar **Cerrar y publicar definitiva** se calcula y guarda la tierlist con los votos aprobados y la web pública pasa a mostrar la definitiva **sin pedir clave**; además se bloquean nuevos votos y nuevos accesos. **Abrir votación** vuelve a habilitar el flujo normal. El admin puede ver la tierlist definitiva completa en un modal con el mismo tablero, tarjetas y avatares grandes y cuadrados que ve el votante.
- **Equipos**: ver cada equipo con su plantilla. Crear 4 equipos por defecto, renombrar equipos y repartir la **plantilla** de cada equipo (máximo 6 jugadores) desde el botón *Plantilla*. Si un jugador estaba en otro equipo, se mueve al equipo elegido. La web pública de **Equipos y calendario** incluye un **sorteo de prueba** con revelado jugador a jugador que reparte la tierlist definitiva en 4 equipos equilibrados (un jugador por tier y los porteros repartidos); se puede regenerar todas las veces que quieras y **nunca se guarda en la base de datos**, así que cualquiera puede probarlo sin romper nada. El admin tiene una **copia exacta** de ese sorteo con el mismo suspense; solo al pulsar **Guardar equipos en BBDD** se persisten los equipos. La duración de la carga falsa se puede ajustar con un control de **0 a 2000 ms** y queda guardada en el navegador. Si ya hay calendario, guardar pide confirmación porque lo regenera para evitar datos incoherentes.
- **Participantes**: apartado para añadir nombres de personas que pueden arbitrar sin tener ficha de jugador. Se pueden marcar/desmarcar como disponibles para arbitrar.
- **Calendario**: generar 12/15/18 jornadas para 4 equipos, 2 partidos por jornada.
- **Corrección de partidos**: editar marcador, estado, minuto, fecha; añadir/eliminar eventos (GOL/ASISTENCIA/AMARILLA/ROJA/PENALTI/PENALTI_NO_GOL); asignar árbitro/PIN, pausar/reanudar, **finalizar o cancelar partidos en juego**. `FINALIZADO` guarda el resultado en la clasificación; `CANCELADO` deja el acta pero no cuenta para la clasificación. Recalcula clasificación. Los eventos se añaden desde un menú superpuesto, sin desplegables. En el panel del árbitro la asistencia no es un evento independiente: solo se pregunta después de anotar un gol.
- **Resetear cancelado**: un partido `CANCELADO` se puede dejar como si nunca se hubiera jugado (vuelve a `PENDIENTE`, 0-0, minuto 0, sin eventos, sin alineaciones y sin árbitro).
- **Asignación de árbitro**: en la pestaña **Calendario & Asignar** del admin se elige primero el tipo de árbitro en un menú superpuesto: **participante**, **jugador** o **sustituto**. Cada partido tiene un botón **Gestionar** con las acciones agrupadas (árbitro, estado, fecha y cambios). Se puede filtrar por *Partido en curso*, *Pausados*, *Pendientes*, etc.
- **Cambios**: dentro de *Gestionar* → **Cambios** se elige el equipo, el jugador que sale y el sustituto que entra, con su minuto. El cambio queda guardado en la BBDD (`sustituciones`) y el sustituto pasa a la convocatoria del partido.
- **Cambiar árbitro en juego**: botón específico para partidos `EN_CURSO`/`PAUSADO`. Pausa el partido, conserva marcador, minuto, eventos y alineaciones, asigna el nuevo árbitro (participante, jugador o sustituto) y cambia la clave. El árbitro anterior deja de poder anotar; después se pulsa **Reanudar**. Solo se puede hacer desde el panel de administración.
- **Preparar rápido**: botón por partido que asigna árbitro, genera PIN si falta y carga 6 jugadores por equipo. No hace falta poner fecha/hora.

## Tabla en directo

Web pública en `http://localhost:3000/tabla.html` (endpoint `GET /api/tabla`). Estilo Sofascore/Besoccer: puesto, equipo, PJ, G/E/P, GF/GC/DG, últimos 5 y puntos. Los partidos **EN_CURSO/PAUSADO** cuentan al momento (ganar = 3 pts, empate = 1 pt por equipo). Se refresca automáticamente cada 5 segundos y muestra una franja de partidos en directo. **Al pulsar un equipo** se abre un detalle con las estadísticas de cada jugador de ese equipo (PJ, goles, asistencias, amarillas, rojas y MVP), calculadas desde los eventos reales del partido.

## Panel del árbitro (móvil)

Pantalla mínima con solo **TIEMPO**, **RESULTADO**, **PAUSAR / CONTINUAR** y **ANOTAR EVENTO**. El encuentro se juega en **dos partes de 25 minutos**. Al llegar al **minuto 23 de cada parte** aparece un aviso no bloqueante: el cronómetro **sigue corriendo** hasta el minuto 25. Al llegar a 25 se detiene la parte; al pulsar *CONTINUAR* empieza la segunda. Al finalizar el tiempo, el administrador puede **finalizar** el partido (guarda estadísticas) o **cancelarlo** (no cuenta para la clasificación).

La pausa se guarda en la base de datos y puede durar días (por ejemplo, por lluvia): el panel del árbitro permanece pausado hasta que el administrador lo reanude. Al reanudar se puede usar otro árbitro: desde admin, **Cambiar árbitro** pausa, cambia la clave y conserva todo el acta; el árbitro antiguo queda fuera.

Al pulsar *Anotar evento* el cronómetro se para y sale siempre un menú superpuesto (nunca desplegables). Primero eliges **el equipo** y después el tipo de evento. Los jugadores se filtran siempre por ese equipo. Si el evento es **GOL**, después de elegir al goleador se pregunta **¿HAY ASISTENCIA?**; solo si respondes **SÍ** se elige al asistente (también del mismo equipo). Para un **PENALTI** eliges el equipo a favor y después al **jugador del equipo contrario que lo cometió**, y por último **GOL** o **NO GOL**. El resultado se guarda en la BBDD (`PENALTI` o `PENALTI_NO_GOL`) con el equipo a favor y el infractor; solo `PENALTI` suma al marcador. Si un jugador ya tiene amarilla, antes de registrar la segunda aparece un aviso para **sacarla o cancelar**. Si no se cambian jugadores, al empezar se cargan automáticamente los 6 de cada equipo.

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
└── resources/players/       # Fotos
```

## Notas

- Las temporadas/BBDD creadas desde admin son bases MySQL nuevas con el esquema vacío.
- El admin unificado usa `config/runtime.json` para saber qué BBDD está activa.
- Al arrancar, los servidores aplican migraciones seguras: crean la tabla `participante` si falta y añaden `PARTICIPANTE` al enum `partidos.tipo_arbitro`. Así las BBDD antiguas siguen funcionando.
- Para corregir errores humanos del árbitro: usa la pestaña **Correcciones** del admin unificado.
- Para dejar la temporada limpia y lista: pulsa *Resetear temporada*, luego *Crear 4 equipos por defecto*, reparte las plantillas con *Plantilla* y genera el calendario.
