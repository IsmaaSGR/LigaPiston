import java.util.ArrayList;
import java.util.List;

public class Equipo {
    private int id;
    private String nombre;
    private final List<Jugador> jugadores;

    public Equipo(int id, String nombre) {
        this.id = id;
        this.nombre = nombre;
        this.jugadores = new ArrayList<>();
    }

    public Equipo(String nombre) {
        this(0, nombre);
    }

    public void agregarJugador(Jugador jugador) {
        jugadores.add(jugador);
    }

    public int getCantidadJugadores() {
        return jugadores.size();
    }

    public int getId() {
        return id;
    }

    public void setId(int id) {
        this.id = id;
    }

    public String getNombre() {
        return nombre;
    }

    public void setNombre(String nombre) {
        this.nombre = nombre;
    }

    public List<Jugador> getJugadores() {
        return jugadores;
    }

    @Override
    public String toString() {
        return nombre + " (" + jugadores.size() + " jugadores)";
    }
}
