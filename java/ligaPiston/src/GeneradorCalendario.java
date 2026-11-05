import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.temporal.TemporalAdjusters;
import java.util.ArrayList;
import java.util.List;

/**
 * Genera un calendario ficticio de liga a doble vuelta (ida y vuelta).
 *
 * Con 4 equipos salen 6 jornadas y 2 partidos por jornada. Cada jornada
 * se juega un sábado, con partidos a las 18:00 y a las 20:00.
 */
public class GeneradorCalendario {

    private static final LocalTime PRIMER_HORARIO = LocalTime.of(18, 0);
    private static final LocalTime SEGUNDO_HORARIO = LocalTime.of(20, 0);

    private GeneradorCalendario() {
    }

    public static List<Jornada> generar(List<Equipo> equipos) {
        return generar(equipos, proximoSabado());
    }

    public static List<Jornada> generar(List<Equipo> equipos, LocalDate primeraFecha) {
        if (equipos.size() < 2 || equipos.size() % 2 != 0) {
            throw new IllegalArgumentException("Se necesitan un número par de equipos (mínimo 2).");
        }

        List<Integer> orden = new ArrayList<>();
        for (Equipo equipo : equipos) {
            orden.add(equipo.getId());
        }

        // Rondas de la primera vuelta (método del círculo)
        List<List<int[]>> rondas = new ArrayList<>();
        int numeroRondas = equipos.size() - 1;
        int partidosPorRonda = equipos.size() / 2;

        for (int ronda = 0; ronda < numeroRondas; ronda++) {
            List<int[]> partidos = new ArrayList<>();

            for (int i = 0; i < partidosPorRonda; i++) {
                int local = orden.get(i);
                int visitante = orden.get(equipos.size() - 1 - i);

                if (ronda % 2 == 1) {
                    int intercambio = local;
                    local = visitante;
                    visitante = intercambio;
                }

                partidos.add(new int[]{local, visitante});
            }

            rondas.add(partidos);

            // Rotar todos menos el primero
            orden.add(1, orden.remove(orden.size() - 1));
        }

        // Segunda vuelta: mismos emparejamientos con local y visitante invertidos
        int totalPrimeraVuelta = rondas.size();
        for (int ronda = 0; ronda < totalPrimeraVuelta; ronda++) {
            List<int[]> partidos = new ArrayList<>();
            for (int[] partido : rondas.get(ronda)) {
                partidos.add(new int[]{partido[1], partido[0]});
            }
            rondas.add(partidos);
        }

        List<Jornada> jornadas = new ArrayList<>();

        for (int i = 0; i < rondas.size(); i++) {
            LocalDate fecha = primeraFecha.plusWeeks(i);
            Jornada jornada = new Jornada(i + 1, fecha);

            List<int[]> partidos = rondas.get(i);
            for (int j = 0; j < partidos.size(); j++) {
                LocalTime hora = (j == 0) ? PRIMER_HORARIO : SEGUNDO_HORARIO;
                jornada.agregarPartido(new PartidoCalendario(
                        partidos.get(j)[0],
                        partidos.get(j)[1],
                        fecha.atTime(hora)
                ));
            }

            jornadas.add(jornada);
        }

        return jornadas;
    }

    private static LocalDate proximoSabado() {
        return LocalDate.now().with(TemporalAdjusters.next(DayOfWeek.SATURDAY));
    }
}
