import java.time.format.DateTimeFormatter;
import java.util.List;

void main() {
    DateTimeFormatter fechaTexto = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm");

    System.out.println();
    System.out.println("Generando equipos a partir de la tierlist de MySQL...");
    List<Equipo> equipos = GeneradorEquipos.generar();

    System.out.println("Guardando equipos y generando el calendario (12 jornadas, 4 equipos, ciclos sin repetir hasta completar todos contra todos)... ");
    List<Jornada> jornadas = LigaDAO.guardarLiga(equipos);

    if (jornadas == null) {
        System.out.println("No se pudo guardar la liga. Revisa la conexión con MySQL.");
        return;
    }

    System.out.println();
    System.out.println("=".repeat(90));
    System.out.println("EQUIPOS GENERADOS");
    System.out.println("=".repeat(90));

    for (Equipo equipo : equipos) {
        System.out.println();
        System.out.println("ID " + equipo.getId() + " | " + equipo.getNombre()
                + " (" + equipo.getCantidadJugadores() + " jugadores)");
        System.out.println("-".repeat(90));

        for (Jugador jugador : equipo.getJugadores()) {
            System.out.printf("  %-14s | %-9s | Pos %d%n",
                    jugador.getNombre(),
                    jugador.getTipoTier(),
                    jugador.getPuntos());
        }
    }

    System.out.println();
    System.out.println("=".repeat(90));
    System.out.println("CALENDARIO GENERADO");
    System.out.println("=".repeat(90));

    for (Jornada jornada : jornadas) {
        System.out.println();
        System.out.println("Jornada " + jornada.getNumero()
                + " — " + jornada.getFecha().format(DateTimeFormatter.ofPattern("dd/MM/yyyy")));
        System.out.println("-".repeat(90));

        for (PartidoCalendario partido : jornada.getPartidos()) {
            String local = nombreEquipo(equipos, partido.getIdLocal());
            String visitante = nombreEquipo(equipos, partido.getIdVisitante());

            System.out.printf("  %-28s vs %-28s | %s%n",
                    local,
                    visitante,
                    partido.getFecha().format(fechaTexto));
        }
    }

    System.out.println();
    System.out.println("=".repeat(90));
}

String nombreEquipo(List<Equipo> equipos, int idEquipo) {
    for (Equipo equipo : equipos) {
        if (equipo.getId() == idEquipo) {
            return equipo.getNombre();
        }
    }
    return "Equipo " + idEquipo;
}
