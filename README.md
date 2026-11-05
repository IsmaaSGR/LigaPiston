# Ecosistema Web - Liga Fútbol Sala (ProyectoLiga)

Plataforma web completa para la gestión de la liga: votación de Tierlists por Drag & Drop con sistema anti-trolleos y aplicación en tiempo real para el arbitraje oficial.

---

## 🔑 Credenciales de Acceso

* **Administrador (Ambas Webs):**
  * **Usuario:** `ismael`
  * **Contraseña:** `profeta1234`
* **Base de Datos MySQL:**
  * **Usuario:** `root`
  * **Contraseña:** `2003`
  * **Base de datos:** `liga_futbol`

---

## 📁 Estructura del Proyecto

```text
ProyectoLiga/
├── resources/
│   └── players/               # Fotos de avatares subidas desde la web
├── webs/
│   ├── ref/                   # WEB 2: Webapp para el Árbitro
│   │   ├── backEnd/           # Servidor Node.js (Puerto 3001)
│   │   └── frontEnd/          # App móvil árbitro + Panel Admin de Partidos
│   └── tier/                  # WEB 1: Plataforma Votación Tierlist
│       ├── backEnd/           # Servidor Node.js (Puerto 3000)
│       └── frontEnd/          # Tablero Tierlist + Panel Admin de Jugadores/Sustitutos y Moderación
├── java/ligaPiston/           # App Java: lee la BBDD, genera equipos y calendario, y los guarda en MySQL
├── schema.sql                 # Esquema MySQL completo
├── migracion_sustitutos.sql   # Migración aditiva (tierlist de sustitutos + flag árbitro)
├── migracion_sustitutos_votantes.sql  # Votantes de sustitutos = jugadores (misma clave)
├── iniciar_todo.bat           # 🚀 Inicia ambas webs con un solo clic
├── iniciar_tierlist.bat       # Inicia Web 1 (Puerto 3000)
└── iniciar_arbitro.bat        # Inicia Web 2 (Puerto 3001)
```

---

## 🌐 Direcciones Web

| Aplicación | Vista Pública / Árbitro | Panel de Administración (`ismael` / `profeta1234`) |
| :--- | :--- | :--- |
| **Web 1: Tierlist** | [http://localhost:3000](http://localhost:3000) | [http://localhost:3000/admin.html](http://localhost:3000/admin.html) |
| **Web 1: Tierlist Sustitutos** | [http://localhost:3000/sustitutos.html](http://localhost:3000/sustitutos.html) | [http://localhost:3000/admin_sustitutos.html](http://localhost:3000/admin_sustitutos.html) |
| **Web 1: Equipos y Calendario** | [http://localhost:3000/equipos.html](http://localhost:3000/equipos.html) | — |
| **Web 2: Árbitro** | [http://localhost:3001](http://localhost:3001) | [http://localhost:3001/admin.html](http://localhost:3001/admin.html) |

> El panel de admin de la Web 1 incluye un selector arriba para cambiar entre **Tierlist Jugadores** y **Tierlist Sustitutos**.

---

## ⚽ Funcionalidades Destacadas

> 🔒 **Modo anti-capturas en la votación (`/index.html`):** al identificarse con la clave, la página bloquea los atajos de captura (Imprimir pantalla, Ctrl/Cmd+Shift+S, Ctrl/Cmd+Shift+3/4/5), la impresión y el guardado de la página, limpia el portapapeles y muestra un escudo si la ventana pierde el foco. Se desactiva al enviar la votación.

### 1. Panel de Administración de la Tierlist (`/admin.html`)
* **Subida en vivo de jugadores:** Solo el administrador puede subir avatares y nombres de jugadores.
* **Sistema Anti-Trolleos (Aceptar / Rechazar Votaciones):**
  * Cuando un jugador vota su tierlist desde la web pública, esta **NO entra directamente** a la base de datos definitiva.
  * Queda en una cola de moderación visible únicamente para ti en el panel de admin.
  * Puedes hacer clic en `👁️ Ver Elecciones` para ver qué jugadores puso en cada tier.
  * Si la tierlist es coherente, pulsas **`✅ Aceptar`** y se transfiere automáticamente a la tabla oficial `votos_tierlist` para que tu programa en Java la procese.
  * Si es una broma o trolleo, pulsas **`❌ Rechazar`** y se descarta de inmediato sin alterar la base de datos oficial.

### 2. Tierlist de Sustitutos y Flag de Árbitro (`/sustitutos.html` y `/admin_sustitutos.html`)
* **La votan los mismos jugadores y con la misma clave** que la tierlist normal; no hay claves propias para sustitutos.
* Cada jugador puede votar una vez cada tierlist (normal y sustitutos) de forma independiente (`voto_completado` y `voto_completado_sustitutos`).
* Los votos pasan por la misma cola de moderación (`envios_tierlist_sustitutos`, `votos_tierlist_sustitutos_borrador`) antes de llegar a `votos_tierlist_sustitutos`.
* **Flag `arbitro`:** columna booleana en `sustitutos`. Se gestiona desde la app Java (`UPDATE sustitutos SET arbitro = 1/0 WHERE ...`).
* Cuando `arbitro = 1`, el sustituto aparece automáticamente en el selector de árbitros de la Web 2, junto a los jugadores.
* Los partidos guardan `tipo_arbitro` (`JUGADOR` / `SUSTITUTO`) para saber a qué tabla pertenece `id_arbitro`.

### 3. Generación de Equipos y Calendario (`/equipos.html`)
* **App Java (`java/ligaPiston/src/Main.java`):**
  * Lee la tierlist definitiva de MySQL (`JugadorDAO.obtenerTier1()` … `obtenerPorteros()`).
  * Genera **4 equipos equilibrados**: cada equipo recibe un jugador de cada tier (1-5) y un portero, barajando el orden en cada ejecución.
  * Genera un **calendario ficticio a doble vuelta**: 6 jornadas y 12 partidos, un sábado por jornada (18:00 y 20:00).
  * Guarda todo en MySQL (`equipos`, `equipo_jugadores`, `clasificacion`, `jornadas`, `partidos`). Al regenerar, borra la liga anterior para no duplicar.
* **Web animada (`/equipos.html`):**
  * Muestra los 4 equipos en columnas. **No hay reproducción automática:** cada clic en **▶ Siguiente jugador** revela un único jugador, en orden Tier 1 → Tier 5 → Porteros, con carga ficticia y animación de entrada.
  * Botones **▶ Siguiente jugador**, **⚡ Revelar todo** y **↻ Reiniciar**.
  * Al terminar los 24 jugadores, se desbloquea el calendario con las 6 jornadas y sus partidos.
  * Datos servidos por `GET /api/equipos` y `GET /api/calendario` desde el backend del puerto 3000.

### 4. Panel Central de Partidos y Cambio de Árbitro a Mitad de Partido (`/admin.html`)
* **Asignar Árbitro:** Selecciona a cualquier jugador de la BBDD (o sustituto con `arbitro = 1`) desde un menú desplegable y genera un código PIN (aleatorio o manual).
* **Parar el Arbitraje:** Pulsa el botón `⏸ Parar Arbitraje` para congelar el partido. La aplicación del árbitro en el móvil queda pausada.
* **Reasignar a Mitad de Partido:** Si el árbitro se tiene que marchar, seleccionas al nuevo jugador de la BBDD, le generas una nueva clave de acceso y pulsas `Guardar y Asignar`.
* **Reanudar:** Pulsas `▶ Reanudar Arbitraje`. El nuevo árbitro inicia sesión con su nuevo PIN y:
  * El cronómetro se sitúa exactamente en el minuto en que se pausó.
  * El marcador (goles) y el historial de tarjetas se conservan al 100%.

