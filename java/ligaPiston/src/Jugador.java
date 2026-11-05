public class Jugador extends Participante {
    private int tier;
    private int puntos;
    private int goles;
    private int asistencias;
    private int amarillas;
    private int rojas;
    private int mvp;



    public Jugador(int id, String nombre, String foto, String tipoTier, int tier, int puntos, int goles, int asistencias, int amarillas, int rojas, int mvp) {
        super(id, nombre, foto, tipoTier);
        this.tier=tier;
        this.puntos = puntos;
        this.goles = goles;
        this.asistencias = asistencias;
        this.amarillas = amarillas;
        this.rojas = rojas;
        this.mvp = mvp;
    }

    public int getPuntos() { return puntos; }
    public void setPuntos(int puntos) { this.puntos = puntos; }

    public int getGoles() { return goles; }
    public void setGoles(int goles) { this.goles = goles; }

    public int getAsistencias() { return asistencias; }
    public void setAsistencias(int asistencias) { this.asistencias = asistencias; }

    public int getAmarillas() { return amarillas; }
    public void setAmarillas(int amarillas) { this.amarillas = amarillas; }

    public int getRojas() { return rojas; }
    public void setRojas(int rojas) { this.rojas = rojas; }

    public int getMvp() { return mvp; }
    public void setMvp(int mvp) { this.mvp = mvp; }

    public int getTier() {return tier;}
    public void setTier(int tier) {this.tier = tier;}
}
