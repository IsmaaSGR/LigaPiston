import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

public class Jornada {
    private final int numero;
    private final LocalDate fecha;
    private final List<PartidoCalendario> partidos;

    public Jornada(int numero, LocalDate fecha) {
        this.numero = numero;
        this.fecha = fecha;
        this.partidos = new ArrayList<>();
    }

    public void agregarPartido(PartidoCalendario partido) {
        partidos.add(partido);
    }

    public int getNumero() {
        return numero;
    }

    public LocalDate getFecha() {
        return fecha;
    }

    public List<PartidoCalendario> getPartidos() {
        return partidos;
    }
}
