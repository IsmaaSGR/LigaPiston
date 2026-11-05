import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;

public class JugadorDAO {

    private static final String COLUMNAS =
            "id_jugador, nombre, foto_url, tier, posicion_tier, " +
            "goles, asistencias, amarillas, rojas, mvp";

    private JugadorDAO() {
    }


    public static List<Jugador> obtenerTodos() {
        String sql = "SELECT " + COLUMNAS + " FROM jugadores " +
                "ORDER BY (tier IS NULL) ASC, " +
                "FIELD(tier, '1', '2', '3', '4', '5', '6') ASC, " +
                "posicion_tier ASC, nombre ASC";
        return consultarLista(sql, null);
    }


    public static Jugador obtenerPorId(int idJugador) {
        String sql = "SELECT " + COLUMNAS + " FROM jugadores WHERE id_jugador = ?";
        List<Jugador> resultado = consultarLista(sql, idJugador);
        return resultado.isEmpty() ? null : resultado.get(0);
    }


    public static Jugador obtenerPorNombre(String nombre) {
        String sql = "SELECT " + COLUMNAS + " FROM jugadores WHERE nombre = ?";
        List<Jugador> resultado = consultarLista(sql, nombre);
        return resultado.isEmpty() ? null : resultado.get(0);
    }


    public static List<Jugador> obtenerPorTier(int tier) {
        String sql = "SELECT " + COLUMNAS + " FROM jugadores WHERE tier = ? " +
                "ORDER BY posicion_tier ASC";
        return consultarLista(sql, String.valueOf(tier));
    }

    public static List<Jugador> obtenerTier1() { return obtenerPorTier(1); }

    public static List<Jugador> obtenerTier2() { return obtenerPorTier(2); }

    public static List<Jugador> obtenerTier3() { return obtenerPorTier(3); }

    public static List<Jugador> obtenerTier4() { return obtenerPorTier(4); }

    public static List<Jugador> obtenerTier5() { return obtenerPorTier(5); }

    public static List<Jugador> obtenerPorteros() { return obtenerPorTier(6); }

    private static List<Jugador> consultarLista(String sql, Object parametro) {
        List<Jugador> jugadores = new ArrayList<>();

        try (Connection conexion = ConexionBD.obtenerConexion()) {
            if (conexion == null) {
                System.err.println("No se pudieron cargar los jugadores: no hay conexión con la BBDD.");
                return jugadores;
            }

            try (PreparedStatement sentencia = conexion.prepareStatement(sql)) {
                if (parametro != null) {
                    sentencia.setObject(1, parametro);
                }

                try (ResultSet rs = sentencia.executeQuery()) {
                    while (rs.next()) {
                        jugadores.add(mapearJugador(rs));
                    }
                }
            }
        } catch (SQLException e) {
            System.err.println("Error al consultar los jugadores: " + e.getMessage());
        }

        return jugadores;
    }

    private static Jugador mapearJugador(ResultSet rs) throws SQLException {
        int tier = rs.getInt("tier");
        int posicionTier = rs.getInt("posicion_tier");


        return new Jugador(
                rs.getInt("id_jugador"),
                rs.getString("nombre"),
                rs.getString("foto_url"),
                tipoTier(tier),
                tier,
                posicionTier,
                rs.getInt("goles"),
                rs.getInt("asistencias"),
                rs.getInt("amarillas"),
                rs.getInt("rojas"),
                rs.getInt("mvp")
        );
    }

    private static String tipoTier(int tier) {
        if (tier >= 1 && tier <= 5) {
            return "TIER " + tier;
        }
        if (tier == 6) {
            return "PORTERO";
        }
        return "SIN TIER";
    }
}
