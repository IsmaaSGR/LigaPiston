import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.temporal.TemporalAdjusters;
import java.util.ArrayList;
import java.util.List;

/**
 * Genera calendario para 4 equipos en ciclos de 3 jornadas.
 * En cada ciclo se juegan todos contra todos sin repetir enfrentamientos:
 *   J1: 1v2, 3v4
 *   J2: 1v3, 2v4
 *   J3: 1v4, 2v3
 * A partir de J4 se repite el ciclo (alternando local/visitante por ciclo).
 * Configuraciones válidas: 12, 15 o 18 jornadas (2 partidos por jornada).
 */
public class GeneradorCalendario {

    private static final LocalTime PRIMER_HORARIO = LocalTime.of(18, 0);
    private static final LocalTime SEGUNDO_HORARIO = LocalTime.of(20, 0);
    public static final int JORNADAS_POR_DEFECTO = 12;

    private GeneradorCalendario() {
    }

    public static List<Jornada> generar(List<Equipo> equipos) {
        return generar(equipos, proximoSabado(), JORNADAS_POR_DEFECTO);
    }

    public static List<Jornada> generar(List<Equipo> equipos, LocalDate primeraFecha) {
        return generar(equipos, primeraFecha, JORNADAS_POR_DEFECTO);
    }

    public static List<Jornada> generar(List<Equipo> equipos, LocalDate primeraFecha, int totalJornadas) {
        if (equipos.size() != 4) {
            throw new IllegalArgumentException("Se requieren exactamente 4 equipos.");
        }
        if (totalJornadas != 12 && totalJornadas != 15 && totalJornadas != 18) {
            throw new IllegalArgumentException("Las jornadas deben ser 12, 15 o 18.");
        }

        List<Integer> ids = new ArrayList<>();
        for (Equipo equipo : equipos) ids.add(equipo.getId());
        int t1 = ids.get(0), t2 = ids.get(1), t3 = ids.get(2), t4 = ids.get(3);

        List<int[][]> rondasBase = new ArrayList<>();
        rondasBase.add(new int[][]{{t1, t2}, {t3, t4}});
        rondasBase.add(new int[][]{{t1, t3}, {t2, t4}});
        rondasBase.add(new int[][]{{t1, t4}, {t2, t3}});

        List<Jornada> jornadas = new ArrayList<>();
        for (int j = 1; j <= totalJornadas; j++) {
            int cycleIndex = (j - 1) / 3;
            int roundIndex = (j - 1) % 3;
            boolean swap = cycleIndex % 2 == 1;
            int[][] base = rondasBase.get(roundIndex);

            LocalDate fecha = primeraFecha.plusWeeks(j - 1);
            Jornada jornada = new Jornada(j, fecha);

            for (int p = 0; p < base.length; p++) {
                int local = base[p][0];
                int visitante = base[p][1];
                if (swap) {
                    int tmp = local;
                    local = visitante;
                    visitante = tmp;
                }
                LocalTime hora = (p == 0) ? PRIMER_HORARIO : SEGUNDO_HORARIO;
                jornada.agregarPartido(new PartidoCalendario(local, visitante, fecha.atTime(hora)));
            }
            jornadas.add(jornada);
        }
        return jornadas;
    }

    private static LocalDate proximoSabado() {
        return LocalDate.now().with(TemporalAdjusters.next(DayOfWeek.SATURDAY));
    }
}
