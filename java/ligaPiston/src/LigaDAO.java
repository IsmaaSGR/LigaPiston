import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.List;

/**
 * Guarda en MySQL la liga completa: equipos, jugadores por equipo,
 * clasificación inicial y calendario de partidos.
 *
 * Antes de insertar borra la liga anterior para que se pueda regenerar
 * sin duplicar datos. El calendario se genera después de insertar los
 * equipos, para poder usar los ids reales de MySQL.
 */
public class LigaDAO {

    private LigaDAO() {
    }

    public static List<Jornada> guardarLiga(List<Equipo> equipos) {
        try (Connection conexion = ConexionBD.obtenerConexion()) {
            if (conexion == null) {
                System.err.println("No se pudo guardar la liga: no hay conexión con la BBDD.");
                return null;
            }

            conexion.setAutoCommit(false);

            try {
                limpiarLigaAnterior(conexion);
                insertarEquipos(conexion, equipos);

                List<Jornada> jornadas = GeneradorCalendario.generar(equipos);
                insertarCalendario(conexion, jornadas);

                conexion.commit();

                System.out.println("Liga guardada en MySQL: "
                        + equipos.size() + " equipos y " + jornadas.size() + " jornadas.");
                return jornadas;
            } catch (SQLException e) {
                conexion.rollback();
                throw e;
            } finally {
                conexion.setAutoCommit(true);
            }
        } catch (SQLException e) {
            System.err.println("Error al guardar la liga: " + e.getMessage());
            return null;
        }
    }

    private static void limpiarLigaAnterior(Connection conexion) throws SQLException {
        System.out.println("Borrando la liga anterior (equipos, plantillas y calendario)...");

        try (Statement sentencia = conexion.createStatement()) {
            sentencia.executeUpdate("DELETE FROM eventos");
            sentencia.executeUpdate("DELETE FROM alineaciones");
            sentencia.executeUpdate("DELETE FROM partidos");
            sentencia.executeUpdate("DELETE FROM jornadas");
            sentencia.executeUpdate("DELETE FROM clasificacion");
            sentencia.executeUpdate("DELETE FROM equipo_jugadores");
            sentencia.executeUpdate("DELETE FROM equipos");
        }

        System.out.println("Liga anterior eliminada. Insertando la nueva...");
    }

    private static void insertarEquipos(Connection conexion, List<Equipo> equipos) throws SQLException {
        String sqlEquipo = "INSERT INTO equipos (nombre) VALUES (?)";

        try (PreparedStatement insertarEquipo = conexion.prepareStatement(
                sqlEquipo, Statement.RETURN_GENERATED_KEYS)) {

            for (Equipo equipo : equipos) {
                insertarEquipo.setString(1, equipo.getNombre());
                insertarEquipo.executeUpdate();

                try (ResultSet claves = insertarEquipo.getGeneratedKeys()) {
                    if (claves.next()) {
                        equipo.setId(claves.getInt(1));
                    }
                }
            }
        }

        String sqlJugador = "INSERT INTO equipo_jugadores (id_jugador, id_equipo) VALUES (?, ?)";
        String sqlClasificacion = "INSERT INTO clasificacion (id_equipo) VALUES (?)";

        try (PreparedStatement insertarJugador = conexion.prepareStatement(sqlJugador);
             PreparedStatement insertarClasificacion = conexion.prepareStatement(sqlClasificacion)) {

            for (Equipo equipo : equipos) {
                for (Jugador jugador : equipo.getJugadores()) {
                    insertarJugador.setInt(1, jugador.getId());
                    insertarJugador.setInt(2, equipo.getId());
                    insertarJugador.addBatch();
                }

                insertarClasificacion.setInt(1, equipo.getId());
                insertarClasificacion.addBatch();
            }

            insertarJugador.executeBatch();
            insertarClasificacion.executeBatch();
        }
    }

    private static void insertarCalendario(Connection conexion, List<Jornada> jornadas) throws SQLException {
        String sqlJornada = "INSERT INTO jornadas (numero_jornada) VALUES (?)";
        String sqlPartido = "INSERT INTO partidos (id_jornada, id_local, id_visitante, fecha, estado) " +
                "VALUES (?, ?, ?, ?, 'PENDIENTE')";

        try (PreparedStatement insertarJornada = conexion.prepareStatement(
                sqlJornada, Statement.RETURN_GENERATED_KEYS);
             PreparedStatement insertarPartido = conexion.prepareStatement(sqlPartido)) {

            for (Jornada jornada : jornadas) {
                insertarJornada.setInt(1, jornada.getNumero());
                insertarJornada.executeUpdate();

                int idJornada;
                try (ResultSet claves = insertarJornada.getGeneratedKeys()) {
                    if (!claves.next()) {
                        throw new SQLException("No se pudo obtener el id de la jornada.");
                    }
                    idJornada = claves.getInt(1);
                }

                for (PartidoCalendario partido : jornada.getPartidos()) {
                    insertarPartido.setInt(1, idJornada);
                    insertarPartido.setInt(2, partido.getIdLocal());
                    insertarPartido.setInt(3, partido.getIdVisitante());
                    insertarPartido.setObject(4, partido.getFecha());
                    insertarPartido.addBatch();
                }
            }

            insertarPartido.executeBatch();
        }
    }
}
