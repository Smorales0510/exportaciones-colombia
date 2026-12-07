"""Tablas de referencia: departamentos (DIVIPOLA), regiones y macro-sectores."""

# código DIVIPOLA -> (nombre, región)
DEPARTAMENTOS = {
    5: ("Antioquia", "Andina"), 8: ("Atlántico", "Caribe"), 11: ("Bogotá D.C.", "Andina"),
    13: ("Bolívar", "Caribe"), 15: ("Boyacá", "Andina"), 17: ("Caldas", "Andina"),
    18: ("Caquetá", "Amazonía"), 19: ("Cauca", "Pacífica"), 20: ("Cesar", "Caribe"),
    23: ("Córdoba", "Caribe"), 25: ("Cundinamarca", "Andina"), 27: ("Chocó", "Pacífica"),
    41: ("Huila", "Andina"), 44: ("La Guajira", "Caribe"), 47: ("Magdalena", "Caribe"),
    50: ("Meta", "Orinoquía"), 52: ("Nariño", "Pacífica"), 54: ("Norte de Santander", "Andina"),
    63: ("Quindío", "Andina"), 66: ("Risaralda", "Andina"), 68: ("Santander", "Andina"),
    70: ("Sucre", "Caribe"), 73: ("Tolima", "Andina"), 76: ("Valle del Cauca", "Pacífica"),
    81: ("Arauca", "Orinoquía"), 85: ("Casanare", "Orinoquía"), 86: ("Putumayo", "Amazonía"),
    88: ("San Andrés y Providencia", "Insular"), 91: ("Amazonas", "Amazonía"),
    94: ("Guainía", "Amazonía"), 95: ("Guaviare", "Amazonía"), 97: ("Vaupés", "Amazonía"),
    99: ("Vichada", "Orinoquía"),
}
SIN_DPTO = ("No diligenciado / otros", "Sin región")

# Macro-sectores (10 sectores de bienes del Atlas, nombres en español). El color es propio.
SECTORES = {  # paleta de datos de Colombia Compite (manual de color CPC 2026)
    "1": ("Textiles y confecciones", "#715793"),
    "2": ("Agropecuario y alimentos", "#FDDD00"),
    "3": ("Piedra, vidrio y joyería", "#E5A949"),
    "4": ("Minería y energía", "#02285E"),
    "5": ("Metales", "#727272"),
    "6": ("Químicos y plásticos", "#B10B4F"),
    "7": ("Vehículos y transporte", "#FA7303"),
    "8": ("Maquinaria", "#2476C5"),
    "9": ("Electrónica", "#92BBE2"),
    "10": ("Otros", "#B6B6B7"),
}

# Centroamérica y Caribe (M49) — se separa de Norteamérica, más útil para Colombia
CENTROAMERICA_CARIBE = {
    28, 44, 52, 60, 84, 92, 136, 188, 192, 212, 214, 222, 238, 308, 320, 332, 340, 388, 474,
    500, 531, 533, 534, 535, 558, 591, 630, 652, 659, 660, 662, 663, 670, 780, 796, 850,
}

NOMBRES_PAIS = {  # ajustes de nombres para lectura en español
    840: "Estados Unidos", 591: "Panamá", 528: "Países Bajos", 410: "Corea del Sur", 643: "Rusia",
    826: "Reino Unido", 784: "Emiratos Árabes Unidos", 76: "Brasil", 604: "Perú", 724: "España",
    392: "Japón", 756: "Suiza", 862: "Venezuela", 484: "México", 124: "Canadá", 152: "Chile",
    214: "República Dominicana", 188: "Costa Rica", 380: "Italia", 276: "Alemania", 250: "Francia",
    56: "Bélgica", 792: "Turquía", 356: "India", 158: "Taiwán", 344: "Hong Kong", 702: "Singapur",
}
