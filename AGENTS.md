# LigaPiston - Documentación Técnica para Agentes de IA

> **Versión:** 1.0 | **Fecha:** 2026-12-18 | **Proyecto:** Liga Fútbol Sala (4 equipos)

---

## 1. VISIÓN GENERAL

**LigaPiston** es un sistema full-stack para gestionar una liga de fútbol sala de 4 equipos. Consta de **3 microservicios independientes** (puertos 3000, 3001, 3002) con **base de datos MySQL compartida** y **código backend compartido**.

| Servicio | Puerto | Descripción | Frontend |
|----------|--------|-------------|----------|
| **Tier** | 3000 | Web pública: tierlist jugadores/sustitutos, tabla clasificación, equipos/calendario | `webs/tier/frontEnd/` |
| **Ref (Árbitro)** | 3001 | Panel árbitro móvil: acta en directo, gestión partidos | `webs/ref/frontEnd/` |
| **Administración** | 3002 | Panel admin completo: temporadas, equipos, jugadores, sustitutos, partidos, tierlists, participantes | `webs/administracion/frontEnd/` |

**Stack:** Node.js 20 + Express 4 + MySQL 8 + vanilla HTML/CSS/JS + Docker Compose

---

## 2. ARQUITECTURA Y ESTRUCTURA

```
LigaPiston/
├── config/
│   ├── admin.json              # Credenciales admin (NO en git, copiar de admin.example.json)
│   ├── admin.example.json      # Plantilla: { "username": "admin", "password": "2003" }
│   ├── runtime.json            # Estado multi-temporada (BBDD activa + lista temporadas)
│   └── runtime.example.json
├── deploy/gcp/                 # Scripts despliegue Google Cloud
├── resources/players/          # Fotos subidas (servidas en /resources/players/)
├── schema.sql                  # Esquema completo MySQL (15 tablas)
├── docker-compose.yml          # 4 servicios: mysql, tier(3000), ref(3001), admin(3002)
├── iniciar_todo.bat            # Arranque local Windows (3 servidores)
├── parar_todo.bat              # Parada local
├── webs/
│   ├── tier/                   # Puerto 3000 - Web Pública
│   │   ├── backEnd/
│   │   │   ├── server.js       # Servidor principal (410 líneas)
│   │   │   ├── sustitutos.js   # Router tierlist sustitutos
│   │   │   ├── package.json
│   │   │   └── .env
│   │   └── frontEnd/
│   │       ├── index.html      # Hub accesos
│   │       ├── tierlist.html   # Tierlist jugadores
│   │       ├── sustitutos.html # Tierlist sustitutos
│   │       ├── tabla.html      # Tabla clasificación
│   │       ├── equipos.html    # Equipos y calendario
│   │       ├── app.js          # Lógica hub
│   │       └── shared/         # CSS/JS compartidos
│   ├── ref/                    # Puerto 3001 - Panel Árbitro
│   │   ├── backEnd/server.js   # Servidor (1007 líneas)
│   │   └── frontEnd/           # index.html, app.js, shared/
│   ├── administracion/         # Puerto 3002 - Panel Admin
│   │   ├── backEnd/server.js   # Servidor (877 líneas)
│   │   └── frontEnd/           # admin.html, admin.js, shared/
│   └── code/backEnd/           # CÓDIGO COMPARTIDO BACKEND
│       ├── db.js               # Pool MySQL + multi-temporada (runtime.json)
│       ├── tierlistCore.js     # Lógica tierlist (estado, cálculo medias)
│       └── auth.js             # Auth admin (token 24h, PIN árbitro)
```

---

## 3. BASE DE DATOS - ESQUEMA (schema.sql)

### 3.1 Tablas Principales (15 tablas)

| Tabla | Descripción | Claves / Índices Importantes |
|-------|-------------|------------------------------|
| `jugadores` | Plantilla titulares | `id_jugador` PK, `nombre` UNIQUE, `clave_votacion` UNIQUE, `rol` ENUM('CAMPO','PORTERO'), `tier` ENUM('1'-'6'), `posicion_tier` 1-4, stats (goles, asistencias, amarillas, rojas, mvp), `voto_completado`, `voto_completado_sustitutos` |
| `sustitutos` | Sustitutos + árbitros | `id_sustituto` PK, `nombre` UNIQUE, `clave_votacion` UNIQUE, `rol`, `tier`, `posicion_tier`, `arbitro` TINYINT(1), stats iguales |
| `participante` | Árbitros externos | `id_participante` PK, `nombre` UNIQUE, `arbitro` TINYINT(1) |
| `equipos` | 4 equipos fijos | `id_equipo` PK, `nombre` UNIQUE |
| `equipo_jugadores` | Plantillas (máx 6/equipo) | PK `id_jugador`, FK `id_equipo` |
| `jornadas` | Jornadas calendario | `id_jornada` PK, `numero_jornada` UNIQUE |
| `partidos` | Partidos (2 por jornada) | `id_partido` PK, FK `id_jornada`, `id_local`, `id_visitante`, `id_arbitro`, `tipo_arbitro` ENUM('JUGADOR','SUSTITUTO','PARTICIPANTE'), `fecha`, `goles_local`, `goles_visitante`, `clave_acceso` (PIN árbitro), `minuto_actual`, `estado` ENUM('PENDIENTE','EN_CURSO','PAUSADO','FINALIZADO','CANCELADO') |
| `alineaciones` | Convocados por partido | `id_alineacion` PK, FK `id_partido`, `id_equipo`, `id_jugador` OR `id_sustituto` (XOR) |
| `eventos` | Goles, asistencias, tarjetas, penaltis | `id_evento` PK, FK `id_partido`, `id_alineacion`, `id_equipo`, `tipo` ENUM('GOL','ASISTENCIA','AMARILLA','ROJA','PENALTI','PENALTI_NO_GOL'), `minuto` |
| `sustituciones` | Cambios jugador→sustituto | `id_sustitucion` PK, FK `id_partido`, `id_equipo`, `id_jugador_sale`, `id_sustituto_entra`, `minuto` |
| `clasificacion` | Tabla calculada | PK `id_equipo`, PJ, PG, PE, PP, GF, GC, DG, puntos |
| `tierlist_estado` | Estado votación (1 fila) | `id` PK=1, `jugadores_abierta`, `sustitutos_abierta`, `jugadores_cerrada_en`, `sustitutos_cerrada_en` |
| `votos_tierlist` | Votos definitivos jugadores | PK (`id_votante`, `id_votado`), `tier`, `posicion`, UNIQUE slot por votante |
| `votos_tierlist_borrador` | Votos en moderación | FK `id_envio`, `id_votado`, `tier`, `posicion` |
| `envios_tierlist` | Envíos a moderar | `id_envio` PK, `id_votante`, `fecha_envio`, `estado` ENUM('PENDIENTE','APROBADO','RECHAZADO') |
| *(mismas 4 tablas para sustitutos: `votos_tierlist_sustitutos`, `votos_tierlist_sustitutos_borrador`, `envios_tierlist_sustitutos`)* |

### 3.2 Multi-temporada (runtime.json)

```json
{
  "activeDatabase": "TemporadaSiete",
  "seasons": [
    { "label": "Temporada principal", "name": "liga_futbol", "createdAt": "..." },
    { "name": "TemporadaSiete", "label": "Temporada7", "createdAt": "..." }
  ]
}
```
- **`activeDatabase`**: BBDD actualmente conectada
- **`seasons[]`**: Historial de temporadas creadas
- **Gestión**: Admin puede crear, activar, resetear (con/sin conservar roster), copiar datos entre temporadas

---

## 4. AUTENTICACIÓN Y SEGURIDAD

### 4.1 Admin (Panel Administración + Tierlist)

| Archivo | `webs/code/backEnd/auth.js` |
|---------|------------------------------|
| **Login** | `POST /api/admin/login` → `{ username, password }` → devuelve `{ token, user, expiresIn: 86400000 }` |
| **Token** | `admin-token-` + base64(`username:password:timestamp`) | Expira **24h** |
| **Header** | `Authorization: Bearer <token>` |
| **Middleware** | `requireAdmin(req,res,next)` valida token vs `getAdminToken()` |
| **Logout** | `POST /api/admin/logout` invalida caché |
| **Credenciales** | `config/admin.json` (por defecto `admin` / `2003`) |
| **Rate Limit** | 20 req / 15 min en `/api/admin/login` |

### 4.2 Árbitro (Panel Ref)

| Mecanismo | Detalle |
|-----------|---------|
| **Clave por partido** | `partidos.clave_acceso` (formato `ARB-XXXX`) |
| **Envío** | Header `X-Ref-Key`, body `claveAcceso`, o query `?clave=...` |
| **Validación** | `exigirClaveArbitro(req, res, idPartido)` → 401 si inválida/partido finalizado |
| **Token sesión** | `base64(idPartido:claveAcceso:timestamp)` devuelto en `/api/arbitro/login` |
| **Rate Limit** | 10 req / 15 min en `/api/arbitro/login` |

### 4.3 Votantes (Tierlist Pública)

| Mecanismo | Detalle |
|-----------|---------|
| **Clave única** | `jugadores.clave_votacion` / `sustitutos.clave_votacion` (formato `VOTE-XXXX`) |
| **Un solo uso** | `voto_completado` = TRUE tras votar |
| **Login** | `POST /api/votante/login` (jugadores) / `POST /api/sustitutos/votante/login` |
| **Rate Limit** | 24 votos / hora |

### 4.4 Seguridad Global (todos los backends)

- **Helmet** (CSP desactivado para desarrollo)
- **CORS** restrictivo: solo `localhost:3000|3001|3002` + `FRONTEND_URL` env
- **Rate Limit** global: 300 req / 15 min
- **Body limit** 1MB JSON/urlencoded
- **Multer** para subida fotos: 5MB máx, solo JPEG/PNG/WEBP/GIF

---

## 5. API ENDPOINTS - REFERENCIA COMPLETA

### 5.1 Puerto 3000 - Tier (Web Pública)

#### Públicos
| Método | Endpoint | Descripción |
|--------|----------|-------------|
| GET | `/api/equipos` | Equipos con plantillas (jugadores + tier/foto) |
| GET | `/api/calendario` | Jornadas con partidos, fechas, estados, marcadores |
| GET | `/api/tabla` | Clasificación en vivo + partidos en vivo (auto-refresh 5s) |
| GET | `/api/tabla/equipo/:id` | Stats equipo: PJ, G, A, 🟨, 🟥, MVP por jugador |
| GET | `/api/tierlist/estado` | `{ jugadores: {abierta, cerrada_en, definitiva_disponible}, sustitutos: {...} }` |
| GET | `/api/tierlist/definitiva` | Tierlist calculada jugadores (orden tier/posición) |
| GET | `/api/tierlist/definitiva-sustitutos` | Tierlist calculada sustitutos |

#### Votante (clave acceso)
| Método | Endpoint | Body | Respuesta |
|--------|----------|------|-----------|
| POST | `/api/votante/login` | `{ claveAcceso }` | `{ ok, jugador: {id_jugador, nombre, foto_url} }` |
| POST | `/api/sustitutos/votante/login` | `{ claveAcceso }` | `{ ok, sustituto: {...} }` |
| POST | `/api/votos` | `{ idVotante, claveAcceso, votos: [{idVotado, tier, posicion}] }` | Envía a moderación (`envios_tierlist`) |
| POST | `/api/sustitutos/votos` | `{ idVotante, claveAcceso, votos: [...] }` | Envía a moderación sustitutos |

#### Admin (Tierlist - requireAdmin)
| Método | Endpoint | Descripción |
|--------|----------|-------------|
| GET | `/api/admin/jugadores` | Lista con `clave_votacion`, `voto_completado` |
| POST | `/api/admin/jugador/:id/generar-clave` | Regenera clave voto |
| POST | `/api/admin/jugadores/generar-todas-claves` | Regenera todas |
| POST | `/api/admin/jugador` | Crear jugador (multipart: `nombre`, `rol`, `foto`) |
| PUT | `/api/admin/jugador/:id/rol` | Cambiar rol (reset tier) |
| DELETE | `/api/admin/jugador/:id` | Borrar jugador |
| GET | `/api/admin/tierlists/pendientes` | Envíos PENDIENTES con votante y nº votos |
| GET | `/api/admin/tierlists/:idEnvio` | Detalle votos borrador |
| POST | `/api/admin/tierlists/:idEnvio/aprobar` | Mueve a `votos_tierlist` definitivos |
| POST | `/api/admin/tierlists/:idEnvio/rechazar` | Marca RECHAZADO |
| POST | `/api/admin/tierlist/estado` | `{ tipo: 'jugadores'|'sustitutos', abierta: true|false }` - al cerrar calcula definitiva |
| POST | `/api/admin/calcular-tierlist` | Fuerza cálculo definitiva jugadores |

#### Tierlist Sustitutos (router `sustitutos.js` - mismos endpoints con prefijo `/sustitutos`)

---

### 5.2 Puerto 3001 - Ref (Panel Árbitro)

#### Admin (requireAdmin)
| Método | Endpoint | Descripción |
|--------|----------|-------------|
| GET | `/api/admin/jugadores` | Lista simple (id, nombre, foto) |
| GET | `/api/admin/arbitros-disponibles` | Jugadores + Sustitutos(arbitro=1) + Participantes(arbitro=1) |
| GET | `/api/admin/partidos` | Lista completa con árbitro asignado, clave, estado |
| POST | `/api/admin/partido/:id/asignar-arbitro` | `{ idJugador, claveAcceso, tipoArbitro }` |
| POST | `/api/admin/partido/:id/preparar` | Asigna árbitro + carga 6 jugadores/equipo por defecto |
| POST | `/api/admin/partido/:id/pausar` | `{ minuto? }` → PAUSADO |
| POST | `/api/admin/partido/:id/reanudar` | → EN_CURSO |
| POST | `/api/admin/partido/:id/alineacion` | `{ idEquipo, idJugador }` añade convocado |
| POST | `/api/admin/partido/:id/alineacion/default` | Carga 6 primeros de plantilla |

#### Árbitro (clave partido obligatoria en cada request)
| Método | Endpoint | Descripción |
|--------|----------|-------------|
| POST | `/api/arbitro/login` | `{ claveAcceso }` → `{ token, partido }` |
| GET | `/api/arbitro/partido/:id/alineaciones` | Convocados (jugador/sustituto) |
| GET | `/api/arbitro/partido/:id/jugadores-disponibles` | Plantilla completa por equipo para "Cambiar jugadores" |
| POST | `/api/arbitro/partido/:id/alineacion/default` | Carga por defecto desde panel árbitro |
| POST | `/api/arbitro/partido/:id/alineacion/reemplazar` | `{ jugadoresLocal:[], jugadoresVisitante:[], force:bool }` máx 6/equipo, `force` borra eventos |
| POST | `/api/arbitro/partido/:id/iniciar` | Estado EN_CURSO, minuto=1, carga alineación si vacía |
| GET | `/api/arbitro/partido/:id/eventos` | Eventos registrados + marcador/estado/minuto |
| POST | `/api/arbitro/evento` | Registrar evento: `{ idPartido, idAlineacion, idEquipo, tipo, minuto, idAlineacionAsistencia?, confirmarSegundaAmarilla? }` |
| POST | `/api/arbitro/partido/:id/minuto` | `{ minuto }` actualiza `minuto_actual` |
| DELETE | `/api/arbitro/evento/:id` | Deshacer evento (resta gol si procede) |
| POST | `/api/arbitro/partido/:id/estado` | `{ estado: 'EN_CURSO'|'PAUSADO'|'FINALIZADO' }` |

---

### 5.3 Puerto 3002 - Administración (Panel Completo)

#### Auth
| Método | Endpoint |
|--------|----------|
| POST | `/api/admin/login` |
| POST | `/api/admin/logout` |
| GET | `/health` |

#### Temporadas / BBDD (runtime.json)
| Método | Endpoint | Body | Descripción |
|--------|----------|------|-------------|
| GET | `/api/admin/temporadas` | - | Lista temporadas, activa, labels |
| POST | `/api/admin/temporadas/crear` | `{ nombre, label?, copiarDe? }` | Crea BBDD, aplica schema, opcional copia datos |
| POST | `/api/admin/temporadas/activar` | `{ nombre }` | Cambia `activeDatabase`, crea BBDD si no existe |
| POST | `/api/admin/temporadas/reset` | `{ nombre, conservarRoster? }` | TRUNCATE tablas partidas; opcional conserva jugadores/equipos |

#### Equipos y Calendario
| Método | Endpoint | Descripción |
|--------|----------|-------------|
| GET | `/api/equipos` | Plantillas completas |
| POST | `/api/admin/equipos/guardar` | `{ equipos: [{id_equipo, jugadores:[{id_jugador}]}] }` |
| GET | `/api/calendario` | Jornadas con partidos |
| POST | `/api/admin/calendario/generar` | `{ numJornadas: 12|15|18, fechaInicio? }` Round-robin 4 equipos |

#### Participantes (Árbitros externos)
| Método | Endpoint | Body |
|--------|----------|------|
| GET | `/api/admin/participantes` | Lista |
| POST | `/api/admin/participantes` | `{ nombre, arbitro: 0|1 }` |
| PUT | `/api/admin/participantes/:id` | `{ nombre, arbitro }` |
| DELETE | `/api/admin/participantes/:id` | - |

#### Árbitros Disponibles
| Método | Endpoint |
|--------|----------|
| GET | `/api/admin/arbitros-disponibles` | Jugadores + Sustitutos(arbitro=1) + Participantes(arbitro=1) |

#### Partidos (Admin)
| Método | Endpoint | Descripción |
|--------|----------|-------------|
| GET | `/api/admin/partidos` | Lista completa con info árbitro |
| POST | `/api/admin/partido/:id/asignar-arbitro` | Asigna árbitro + clave (conserva datos) |
| POST | `/api/admin/partido/:id/preparar` | Asigna árbitro + carga alineación por defecto |
| POST | `/api/admin/partido/:id/pausar` | `{ minuto? }` |
| POST | `/api/admin/partido/:id/reanudar` | - |
| POST | `/api/admin/partido/:id/finalizar` | Estado FINALIZADO + recalcula clasificación |
| POST | `/api/admin/partido/:id/cancelar` | Estado CANCELADO |
| POST | `/api/admin/partido/:id/reset` | Borra eventos/alineaciones/sustituciones → PENDIENTE |
| PUT | `/api/admin/partido/:id/fecha` | `{ fecha }` |

#### Correcciones Manuales (Eventos)
| Método | Endpoint | Descripción |
|--------|----------|-------------|
| GET | `/api/admin/partido/:id/eventos` | Eventos con jugador/equipo |
| POST | `/api/admin/partido/:id/evento` | Añade evento: `{ idAlineacion, idEquipo, tipo, minuto, idAlineacionAsistencia? }` - actualiza marcador si GOL/PENALTI |
| DELETE | `/api/admin/evento/:id` | Borra evento (resta gol, borra asistencia asociada) |

#### Sustituciones en Partido
| Método | Endpoint | Body |
|--------|----------|------|
| POST | `/api/admin/partido/:id/sustitucion` | `{ idAlineacion, idSustituto, minuto }` - mueve jugador a NULL, pone sustituto |

#### Jugadores (CRUD + Tierlist)
| Método | Endpoint | Descripción |
|--------|----------|-------------|
| GET | `/api/admin/jugadores` | Lista completa con tier, clave, voto |
| POST | `/api/admin/jugador` | Crear (multipart: `nombre`, `rol`, `foto`) → genera `clave_votacion` |
| PUT | `/api/admin/jugador/:id/rol` | Cambia rol (reset tier) |
| DELETE | `/api/admin/jugador/:id` | Borrar |
| POST | `/api/admin/jugador/:id/generar-clave` | Nueva clave voto |
| POST | `/api/admin/jugadores/generar-todas-claves` | Regenera todas |

#### Sustitutos (CRUD + Tierlist + Árbitro)
| Método | Endpoint | Descripción |
|--------|----------|-------------|
| GET | `/api/admin/sustitutos` | Lista con `arbitro`, `clave_votacion`, `voto_completado` |
| POST | `/api/admin/sustituto` | Crear (multipart: `nombre`, `rol`, `arbitro:0|1`, `foto`) |
| PUT | `/api/admin/sustituto/:id/rol` | Cambia rol |
| PUT | `/api/admin/sustituto/:id/arbitro` | Toggle `arbitro` 0/1 |
| DELETE | `/api/admin/sustituto/:id` | Borrar |
| POST | `/api/admin/sustituto/:id/generar-clave` | Nueva clave voto |
| POST | `/api/admin/sustitutos/generar-todas-claves` | Regenera todas |

#### Tierlist Estado y Cálculo (Admin)
| Método | Endpoint | Descripción |
|--------|----------|-------------|
| GET | `/api/tierlist/estado` | Público: `{ jugadores:{abierta,cerrada_en,definitiva_disponible}, sustitutos:{...} }` |
| POST | `/api/admin/tierlist/estado` | `{ tipo: 'jugadores'|'sustitutos', abierta: true|false }` - al cerrar calcula definitiva |
| POST | `/api/admin/calcular-tierlist` | Fuerza cálculo definitiva jugadores |
| POST | `/api/admin/calcular-tierlist-sustitutos` | Fuerza cálculo definitiva sustitutos |
| GET | `/api/tierlist/definitiva` | Tierlist jugadores calculada |
| GET | `/api/tierlist/definitiva-sustitutos` | Tierlist sustitutos calculada |

#### Moderación Tierlist Jugadores
| Método | Endpoint |
|--------|----------|
| GET | `/api/admin/tierlists/pendientes` |
| GET | `/api/admin/tierlists/:idEnvio` |
| POST | `/api/admin/tierlists/:idEnvio/aprobar` |
| POST | `/api/admin/tierlists/:idEnvio/rechazar` |

#### Moderación Tierlist Sustitutos
| Método | Endpoint |
|--------|----------|
| GET | `/api/admin/tierlists-sustitutos/pendientes` |
| GET | `/api/admin/tierlists-sustitutos/:idEnvio` |
| POST | `/api/admin/tierlists-sustitutos/:idEnvio/aprobar` |
| POST | `/api/admin/tierlists-sustitutos/:idEnvio/rechazar` |

#### Estadísticas Públicas (shared con Tier)
| Método | Endpoint |
|--------|----------|
| GET | `/api/tabla` |
| GET | `/api/tabla/equipo/:id` |

---

## 6. LÓGICA DE NEGOCIO CLAVE

### 6.1 Tierlist Definitiva (tierlistCore.js)

**Algoritmo:**
1. Recoge votos aprobados (`votos_tierlist` / `votos_tierlist_sustitutos`)
2. **Separación por rol:** Porteros (tier '6'/'PORTERO') vs Campo
3. **Campo:** `globalRank = (tier-1)*4 + posicion` → media aritmética → orden asc (mejor media = mejor tier)
4. **Porteros:** media de `posicion` (1-4) → orden asc
5. **Asignación:** Top 20 campo → Tiers 1-5 (4 por tier), Top 4 porteros → Tier 6 (PORTERO)
6. **Empates:** mejor media → más votos recibidos → menor ID

**Endpoints cálculo:**
- `POST /api/admin/calcular-tierlist` (jugadores)
- `POST /api/admin/calcular-tierlist-sustitutos` (sustitutos)
- Auto al cerrar votación: `POST /api/admin/tierlist/estado` con `abierta: false`

### 6.2 Moderación Votos (Anti-troll)

**Flujo:**
1. Votante envía tierlist → `envios_tierlist` (estado PENDIENTE) + `votos_tierlist_borrador`
2. `voto_completado = TRUE` (clave un solo uso)
3. Admin revisa en `/api/admin/tierlists/pendientes` y detalle
4. **Aprobar:** Borra votos previos del votante en `votos_tierlist`, inserta borrador → APROBADO
5. **Rechazar:** Solo marca RECHAZADO (votante ya no puede votar)

### 6.3 Clasificación en Vivo

- Calculada **on-the-fly** en `/api/tabla` (no se guarda salvo `FINALIZADO`)
- Incluye partidos `EN_CURSO` y `PAUSADO` como "en vivo"
- Recalculo automático al `FINALIZAR` partido (`recalcularClasificacion`)
- Stats jugador: PJ (partidos jugados), G, A, 🟨, 🟥, MVP (desde `eventos` + `alineaciones`)

### 6.4 Calendario Round-Robin (4 equipos)

- 6 combinaciones únicas (ida/vuelta = 12 jornadas base)
- `numJornadas`: 12 (1 vuelta), 15 (1.5 vueltas), 18 (2 vueltas)
- Alterna local/visitante cada vuelta
- 2 partidos por jornada (20:00 y 22:00)

### 6.5 Sustituciones en Partido

- Admin: `POST /api/admin/partido/:id/sustitucion` → inserta en `sustituciones`, actualiza `alineaciones` (jugador→NULL, sustituto→id)
- Árbitro no gestiona sustituciones (solo eventos)

---

## 7. FRONTEND - ESTRUCTURA Y COMPONENTES COMPARTIDOS

### 7.1 CSS Compartido (`shared/variables.css`)

**Nueva Paleta (Diciembre 2026 - Rediseño):**
```css
:root {
  --bg-color: #faf8f5;        /* Crema cálido */
  --card-bg: #ffffff;         /* Blanco puro */
  --card-border: #e8e0d8;     /* Gris cálido */
  --text-main: #1c1c1c;       /* Carbón profundo */
  --text-muted: #7a7a7a;      /* Gris medio */
  --accent-primary: #c65d3a;  /* Terracota (principal) */
  --accent-primary-hover: #a84a2e;
  --accent-secondary: #6b8e6b; /* Verde salvia (secundario) */
  --accent-secondary-hover: #5a7a5a;
  --danger: #b83a3a;
  --warning: #c9963a;
  --tier-1: #b83a3a; --tier-2: #c65d3a; --tier-3: #c9963a;
  --tier-4: #6b8e6b; --tier-5: #8b7db8; --tier-gk: #4a9b8e;
  --font-family: 'Outfit', system-ui, sans-serif;
  --shadow-sm: 0 1px 3px rgba(28,28,28,0.06);
  --shadow-md: 0 4px 12px rgba(28,28,28,0.08);
  --shadow-lg: 0 8px 24px rgba(28,28,28,0.1);
  --radius-sm: 8px; --radius-md: 12px; --radius-lg: 16px;
}
```
- **Archivos idénticos** en: `tier/frontEnd/shared/`, `ref/frontEnd/shared/`, `administracion/frontEnd/shared/`
- **Tema:** Ligero, editorial, sofisticado (opuesto al dark mode anterior)

### 7.2 JS Compartido (`shared/`)

| Archivo | Función |
|---------|---------|
| `variables.css` | Design tokens + base styles + componentes (botones, tablas, modales, toasts, tier-grid, tier-board, formularios) |
| `index.css` | Utilidades extra (animaciones, scrollbars, focus-visible) |
| `anti-capture.js` | Protección client-side: bloquea PrintScreen, Cmd+Shift+3/4/5, Ctrl+S/P, blur on blur, devtools detection |
| `voter-auth.js` | Login votante (clave acceso), guarda en sessionStorage, header `X-Voter-Key` |
| `tierBoard.js` | Componente reutilizable `TierBoard.render(container, players[])` - renderiza tierlist definitiva read-only |
| `tierBoard.js` (tier) | Lógica drag&drop tierlist votación |
| `index.js` | Utilidades: `SharedUtils.getInitials(nombre)`, `SharedUtils.showToast()`, `SharedUtils.fetchJson()` |

### 7.3 Páginas por Servicio

**Tier (3000):**
- `index.html` → Hub con 4 tarjetas navegación
- `tierlist.html` + `tierlist.js` → Votación jugadores (drag&drop, validación portero)
- `sustitutos.html` + `sustitutos.js` → Votación sustitutos
- `tabla.html` + `tabla.js` → Clasificación auto-refresh 5s, live strip, modal stats
- `equipos.html` + `equipos.js` → Plantillas + calendario + sorteo animado (revela 1 click, orden T1→T5→Porteros)

**Ref (3001):**
- `index.html` + `app.js` → Login clave → Acta en directo (timer 25min, eventos, cambiar jugadores, pausar)

**Administración (3002):**
- `admin.html` + `admin.js` → **10 pestañas**: Temporadas, Calendario, Equipos, Jugadores, Sustitutos, Participantes, Correcciones, Tierlist Jugadores, Tierlist Sustitutos
- Login admin → Token 24h → Carga paralela de todas las secciones

---

## 8. CONFIGURACIÓN Y DESPLIEGUE

### 8.1 Variables Entorno (`.env` por backend)

```env
DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=tu_password
DB_NAME=liga_futbol          # BBDD inicial (luego gestiona runtime.json)
PORT=3000                    # 3000 / 3001 / 3002 según servicio
FRONTEND_URL=                # Opcional: URL producción para CORS
```

### 8.2 Archivos Config No Versionados

| Archivo | Origen | Descripción |
|---------|--------|-------------|
| `config/admin.json` | `config/admin.example.json` | `{ "username": "admin", "password": "2003" }` |
| `config/runtime.json` | `config/runtime.example.json` | Estado multi-temporada |
| `webs/*/backEnd/.env` | `.env.example` | Credenciales MySQL por servicio |

### 8.3 Arranque Local (Windows)

```bat
:: 1. MySQL corriendo (puerto 3306)
:: 2. Importar schema.sql una vez
mysql -u root -p < schema.sql

:: 3. Configurar .env y config/admin.json
copy .env.example .env
copy webs\tier\backEnd\.env.example webs\tier\backEnd\.env
copy webs\ref\backEnd\.env.example webs\ref\backEnd\.env
copy webs\administracion\backEnd\.env.example webs\administracion\backEnd\.env
copy config\admin.example.json config\admin.json

:: 4. Instalar dependencias
cd webs\tier\backEnd && npm install
cd ..\..\ref\backEnd && npm install
cd ..\..\administracion\backEnd && npm install
cd ..\..\code\backEnd && npm install

:: 5. Arrancar (abre solo lobby 3000 en navegador)
iniciar_todo.bat
```

**`iniciar_todo.bat`** arranca 3 procesos Node ocultos (`Start-Process -WindowStyle Hidden`) y **solo abre** `http://localhost:3000` en navegador.

### 8.4 Docker Compose

```yaml
services:
  mysql:
    image: mysql:8
    environment:
      MYSQL_ROOT_PASSWORD: ${DB_PASSWORD}
      MYSQL_DATABASE: liga_futbol
    volumes:
      - mysql_data:/var/lib/mysql
      - ./schema.sql:/docker-entrypoint-initdb.d/schema.sql
    ports: ["3306:3306"]

  tier:
    build: ./webs/tier/backEnd
    ports: ["3000:3000"]
    depends_on: [mysql]
    environment: [DB_HOST=mysql, DB_PASSWORD=${DB_PASSWORD}, ...]

  ref:
    build: ./webs/ref/backEnd
    ports: ["3001:3001"]
    depends_on: [mysql]

  administracion:
    build: ./webs/administracion/backEnd
    ports: ["3002:3002"]
    depends_on: [mysql]
```

### 8.5 Despliegue GCP (Compute Engine + PM2)

```bash
bash deploy/gcp/setup-vm.sh      # Instala Node, PM2, MySQL, clona repo
sudo mysql < schema.sql
bash deploy/gcp/start-pm2.sh     # Inicia 3 procesos PM2
```
- `start-pm2.sh` usa `ecosystem.config.js` (no mostrado, genera PM2 para 3 servicios)
- Puertos firewall: 22, 3000, 3001, 3002
- Opcional: Cloud SQL cambiando `DB_HOST` en `.env`

---

## 9. TESTS

```bash
cd webs/tier/backEnd && npm test       # Jest + Supertest
cd webs/ref/backEnd && npm test
cd webs/administracion/backEnd && npm test
```
- `jest.config.js` en cada backend
- Tests: `tierlistCore.test.js`, `db.test.js`, `server.test.js`
- Cobertura básica: tierlistCore, auth, endpoints principales

---

## 10. FLUJOS DE TRABAJO HABITUALES (PARA AGENTES)

### 10.1 Nueva Temporada Completa

1. Admin → **Temporadas** → "Crear nueva temporada"
   - Nombre BBDD: `liga_futbol_2025` (solo alfanumérico + `_`)
   - Label: "Temporada 2024/25"
   - Copiar de: (opcional) temporada anterior para conservar jugadores
2. Se crea BBDD, aplica `schema.sql`, copia datos si se indicó, **activa** como `activeDatabase`
3. Admin → **Equipos** → Verificar 4 equipos existen (se crean vacíos en schema)
4. Admin → **Jugadores** → Crear plantilla (máx 6/equipo luego en Equipos)
   - Cada jugador: nombre, rol (CAMPO/PORTERO), foto opcional → genera `clave_votacion` auto
4b. Admin → **Sustitutos** → Crear sustitutos + marcar `arbitro=1` los que arbitren
5. Admin → **Participantes** → Crear árbitros externos
6. Admin → **Calendario** → "Generar Calendario" (12/15/18 jornadas, fecha inicio)
7. Admin → **Equipos** → Asignar 6 jugadores/equipo (drag&drop en UI)
8. Admin → **Tierlist Jugadores** → "Abrir Votación" → Jugadores votan en web 3000
9. Admin → **Tierlist Sustitutos** → "Abrir Votación" → Mismos votantes (jugadores) votan sustitutos
10. Admin → **Partidos** → Para cada jornada: "Preparar" (asigna árbitro + carga alineación) o "Asignar árbitro" manual

### 10.2 Día de Partido

1. Admin → **Partidos** → Buscar partido → "Preparar" (genera PIN `ARB-XXXX`)
2. Envía PIN al árbitro (WhatsApp/email)
3. Árbitro abre `http://IP:3001/` → Introduce PIN → Accede a acta
4. Árbitro: "Iniciar" → Timer 25min + aviso min 23
5. Árbitro registra: Goles (con asistencia), Amarillas, Rojas, Penaltis
6. Admin puede: Pausar/Reanudar (desde admin), Corregir eventos manualmente
7. Árbitro: "Finalizar" → Estado FINALIZADO → Clasificación se recalcula auto

### 10.3 Tierlist - Moderación

1. Jugadores votan en web 3000 → Envíos van a **PENDIENTE**
2. Admin → **Tierlist Jugadores** / **Tierlist Sustitutos** → Ve pendientes
3. Click "Aprobar" → Votos pasan a definitivos (`votos_tierlist`)
4. Cuando todos votaron (o admin decide): "Cerrar y Calcular" → Calcula definitiva + cierra votación
5. Web pública muestra tierlist definitiva read-only (`/api/tierlist/definitiva`)

### 10.4 Corrección Post-Partido

1. Admin → **Correcciones** → Selecciona partido
2. Ve eventos registrados (puede borrar)
3. "Añadir evento manual" → Selecciona jugador, equipo, tipo, minuto, asistencia opcional
4. Si es GOL/PENALTI → Marcador se actualiza auto
5. Clasificación se recalcula desde ese partido hacia adelante

---

## 11. PUNTOS CRÍTICOS Y GOTCHAS

| Tema | Detalle |
|------|---------|
| **Multi-temporada** | `pool.refresh(dbName)` recrea pool. `runtime.json` es fuente de verdad. `setActiveDatabase` actualiza runtime + pool. |
| **Claves voto** | Formato `VOTE-XXXX`. Único uso (`voto_completado`). Admin regenera individual o masivo. |
| **Claves árbitro** | Formato `ARB-XXXX`. Una por partido. Cambiar PIN invalida sesiones árbitro abiertas. |
| **Porteros en tierlist** | Solo tier '6' (PORTERO). Validación en backend: `rol === 'PORTERO' && tier !== '6'` → error. |
| **Máx 6 jugadores/equipo** | Validado en `equipo_jugadores` (PK `id_jugador` → 1 equipo) y en alineaciones (máx 6 INSERT por partido/equipo). |
| **Sustituciones** | Solo admin. Borra eventos si `force=true` en cambio alineación árbitro. |
| **Clasificación** | Se recalcula **solo** al finalizar partido (`recalcularClasificacion`). `/api/tabla` calcula on-the-fly incluyendo EN_CURSO/PAUSADO. |
| **Fotos** | Subidas a `resources/players/` → servidas en `/resources/players/` (static express). Nombre: `nombre_timestamp.ext`. |
| **CORS** | Restringido a 3000/3001/3002 + `FRONTEND_URL`. En producción añadir dominio real. |
| **Rate Limits** | Global 300/15min, Auth 20/15min, Vote 24/hr, Ref login 10/15min. Ajustar en producción. |
| **Token Admin 24h** | `admin-token-` + base64(user:pass:timestamp). `invalidateAdminToken()` en logout o cambio password. |
| **Schemas dinámicos** | `ensureTierlistEstado()` crea tabla si no existe. `ensureRefSchema()` añade `PARTICIPANTE` a ENUM `tipo_arbitro`. |

---

## 12. EXTENSIÓN Y MANTENIMIENTO

### Añadir Nuevo Endpoint Admin
1. Editar `webs/administracion/backEnd/server.js` (o `tier/backEnd/server.js` si es tierlist)
2. Usar `requireAdmin` middleware
3. Seguir patrón: `try/catch`, `pool.getConnection()` para transacciones, `conn.release()` en finally
4. Añadir handler en `admin.js` (`fetchJson` + toast + recarga)

### Añadir Columna a Tabla
1. `ALTER TABLE` en MySQL
2. Actualizar `schema.sql` (para nuevas instalaciones)
3. Actualizar SELECT/INSERT en backends afectados
4. Actualizar frontend (tabla admin, formularios)

### Cambiar Tema Visual
1. Editar **un solo archivo**: `webs/tier/frontEnd/shared/variables.css`
2. Copiar a `webs/ref/frontEnd/shared/variables.css` y `webs/administracion/frontEnd/shared/variables.css`
3. Variables CSS propagan a todos los componentes automáticamente

### Migración a Framework (React/Svelte/Vue)
- Backend listo: APIs REST estables, auth por token, CORS configurado
- Shared components: `TierBoard`, `voter-auth`, `anti-capture` → migrar a componentes
- CSS variables → Theme provider / Tailwind config

---

## 13. COMANDOS ÚTILES PARA DEBUG

```bash
# Ver logs servidor (si PM2)
pm2 logs tier
pm2 logs ref
pm2 logs administracion

# Verificar BD activa
mysql -u root -p -e "SELECT DATABASE();"
mysql -u root -p -e "USE TemporadaSiete; SHOW TABLES;"

# Ver runtime.json
cat config/runtime.json

# Ver token admin actual (desde backend)
node -e "console.log(require('./webs/code/backEnd/auth').getAdminToken())"

# Test endpoint manual
curl -X POST http://localhost:3002/api/admin/login -H "Content-Type: application/json" -d '{"username":"admin","password":"2003"}'
curl -H "Authorization: Bearer <token>" http://localhost:3002/api/admin/jugadores

# Reset BD limpia (cuidado: borra datos)
mysql -u root -p < schema.sql
```

---

## 14. RESUMEN DE ARCHIVOS CLAVE POR RESPONSABILIDAD

| Responsabilidad | Archivos Principales |
|-----------------|---------------------|
| **Pool MySQL + Multi-temporada** | `webs/code/backEnd/db.js` |
| **Auth Admin + Tokens + PIN árbitro** | `webs/code/backEnd/auth.js` |
| **Lógica Tierlist (estado + cálculo)** | `webs/code/backEnd/tierlistCore.js` |
| **API Web Pública (3000)** | `webs/tier/backEnd/server.js`, `sustitutos.js` |
| **API Árbitro (3001)** | `webs/ref/backEnd/server.js` |
| **API Admin Completa (3002)** | `webs/administracion/backEnd/server.js` |
| **Schema BD** | `schema.sql` |
| **Config Runtime** | `config/runtime.json` |
| **Credenciales Admin** | `config/admin.json` |
| **CSS Design System** | `webs/*/frontEnd/shared/variables.css` |
| **Componentes JS Shared** | `webs/*/frontEnd/shared/*.js` |
| **Frontend Admin** | `webs/administracion/frontEnd/admin.html`, `admin.js` |
| **Frontend Tier** | `webs/tier/frontEnd/*.html`, `*.js` |
| **Frontend Ref** | `webs/ref/frontEnd/index.html`, `app.js` |
| **Docker / Deploy** | `docker-compose.yml`, `deploy/gcp/*.sh` |
| **Arranque Local** | `iniciar_todo.bat`, `parar_todo.bat` |

---

## 15. CHECKLIST PARA NUEVOS AGENTES

- [ ] Leer `AI_AGENTS.md` (este archivo) completo
- [ ] Entender arquitectura 3 servicios + BD compartida + código compartido
- [ ] Revisar `schema.sql` para entender relaciones
- [ ] Ver `config/runtime.json` para multi-temporada
- [ ] Probar login admin: `admin` / `2003` en `http://localhost:3002/admin.html`
- [ ] Explorar pestañas admin: Temporadas, Equipos, Jugadores, Sustitutos, Partido, Tierlist
- [ ] Ver endpoints en `webs/*/backEnd/server.js`
- [ ] Entender flujo tierlist: votación → moderación → cálculo definitiva
- [ ] Ver componente `TierBoard` renderizado en admin + web pública
- [ ] Revisar `shared/variables.css` para design tokens
- [ ] Probar arranque con `iniciar_todo.bat` y verificar 3 puertos

---

**Fin de documentación.** Para dudas, consultar código fuente en `webs/code/backEnd/` (lógica compartida) y `webs/administracion/backEnd/server.js` (API más completa).