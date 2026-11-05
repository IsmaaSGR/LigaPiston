import java.time.LocalDateTime;

public class PartidoCalendario {
    private final int idLocal;
    private final int idVisitante;
    private final LocalDateTime fecha;

    public PartidoCalendario(int idLocal, int idVisitante, LocalDateTime fecha) {
        this.idLocal = idLocal;
        this.idVisitante = idVisitante;
        this.fecha = fecha;
    }

    public int getIdLocal() {
        return idLocal;
    }

    public int getIdVisitante() {
        return idVisitante;
    }

    public LocalDateTime getFecha() {
        return fecha;
    }
}
