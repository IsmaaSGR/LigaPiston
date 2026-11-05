import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Random;

/**
 * Genera 4 equipos equilibrados a partir de la tierlist definitiva.
 *
 * Cada equipo recibe un jugador de cada tier (1-5) y los porteros se
 * reparten entre los equipos que haya disponibles. El orden dentro de
 * cada tier se baraja en cada generación.
 */
public class GeneradorEquipos {

    public static final int NUMERO_EQUIPOS = 4;
    public static final String[] NOMBRES_EQUIPOS = {
            "Equipo 1", "Equipo 2", "Equipo 3", "Equipo 4"
    };

    private GeneradorEquipos() {
    }

    public static List<Equipo> generar() {
        Random random = new Random();

        List<Equipo> equipos = new ArrayList<>();
        for (int i = 0; i < NUMERO_EQUIPOS; i++) {
            equipos.add(new Equipo(NOMBRES_EQUIPOS[i]));
        }

        List<List<Jugador>> tiers = new ArrayList<>();
        tiers.add(JugadorDAO.obtenerTier1());
        tiers.add(JugadorDAO.obtenerTier2());
        tiers.add(JugadorDAO.obtenerTier3());
        tiers.add(JugadorDAO.obtenerTier4());
        tiers.add(JugadorDAO.obtenerTier5());
        tiers.add(JugadorDAO.obtenerPorteros());

        for (List<Jugador> tier : tiers) {
            List<Jugador> mezclados = new ArrayList<>(tier);
            Collections.shuffle(mezclados, random);

            for (int i = 0; i < mezclados.size(); i++) {
                equipos.get(i % NUMERO_EQUIPOS).agregarJugador(mezclados.get(i));
            }
        }

        return equipos;
    }
}
