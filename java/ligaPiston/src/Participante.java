public class Participante {
    private int id;
    private String nombre;
    private String foto;
    private String tipoTier;

    public Participante(int id, String nombre, String foto, String tipoTier){
        this.id=id;
        this.nombre=nombre;
        this.foto=foto;
        this.tipoTier=tipoTier;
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

    public String getFoto() {
        return foto;
    }

    public void setFoto(String foto) {
        this.foto = foto;
    }

    public String getTipoTier() {
        return tipoTier;
    }

    public void setTipoTier(String tipoTier) {
        this.tipoTier = tipoTier;
    }
}
