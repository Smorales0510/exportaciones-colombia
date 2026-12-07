"""Construye docs/data/anexos.json a partir de los anexos estadísticos de exportaciones del DANE.

Uso:  python scripts/build_from_anexos.py CARPETA_O_ARCHIVOS... [--out docs/data]

Entradas: los anexos de diciembre de cada año (anexos_export_dicAA.xls, anex-EXPORTACIONES-dicAAAA.xls, …)
y el último anexo mensual del año en curso (p. ej. anex-EXPORTACIONES-oct2026.xlsx), descargados de
https://www.dane.gov.co/index.php/estadisticas-por-tema/comercio-internacional/exportaciones

Los cuadros se ubican por el texto del título (la numeración cambia entre 2006 y 2026):
  · según capítulos del arancel                → total nacional por capítulo (todos)
  · según países de destino                    → total por país
  · según departamento de origen               → excluye petróleo (2012+) / solo no tradicionales (2006–2011)
  · principales países × principales capítulos → cruce país × capítulo (principales; resto en "Demás")
  · principales capítulos × principales partidas → partidas a 4 dígitos (principales; resto en "Demás")
Para cada año se usan los cuadros del anexo de ese mismo año (misma vintage); los cruces que el anexo
del año no trae se toman del anexo posterior más cercano que sí los traiga.
"""
import argparse, json, os, pathlib, re, sys, unicodedata, warnings
from collections import defaultdict
import pandas as pd

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from build_data import catalog_refs, short, load_paises, ROOT  # noqa: E402
from ref_colombia import DEPARTAMENTOS, SIN_DPTO, SECTORES  # noqa: E402

warnings.filterwarnings("ignore")
MESES = {m: i + 1 for i, m in enumerate(["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"])}


def nz(s):
    s = "".join(c for c in unicodedata.normalize("NFD", str(s)) if unicodedata.category(c) != "Mn").lower()
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def file_period(p):
    m = re.search(r"(ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)[a-z]*[-_ ]?(\d{4}|\d{2})(?!\d)", p.stem, re.I)
    y = int(m.group(2)); y = y + 2000 if y < 100 else y
    return y, MESES[m.group(1).lower()[:3]]


def year_of(v):
    m = re.fullmatch(r"\s*(\d{4})(?:\.0)?\s*[p*]?\s*\*?\s*p?\s*", str(v))
    return int(m.group(1)) if m and 1990 < int(m.group(1)) < 2100 else None


def num(v):
    try:
        f = float(v)
        return f if f == f else None
    except (TypeError, ValueError):
        return None


# ---------- localizar cuadros ----------
def classify(df):
    t = re.sub(r"\s+", " ", " ".join(str(v) for v in df.iloc[:14].values.ravel() if isinstance(v, str)))
    tn = nz(t)
    if "cuadro" not in tn: return None, t
    if "partidas" in tn and "capitulo" in tn: return "cp", t
    if "principales paises" in tn and "capitulo" in tn: return "pc", t
    if re.search(r"exportaciones (totales )?segun capitulos? del arancel", tn) and "principales" not in tn: return "cap", t
    if re.search(r"exportaciones (totales )?segun paises de destino", tn) and not re.search(r"petroleo|grupo|principales|sistema|subgrupo|ampliado", tn): return "pais", t
    if "departamento" in tn and "segun" in tn: return "dpto", t
    return None, t


def find_tables(path):
    out = {}
    for name, df in pd.read_excel(path, sheet_name=None, header=None).items():
        if re.search(r"ndice|contenido", name, re.I): continue
        k, t = classify(df)
        if k and k not in out: out[k] = (name, df, t)
    return out


def year_cols(df, upto=20):
    """(fila, {año: primera columna}) de la fila de encabezado con más años."""
    best = (None, {})
    for r in range(min(upto, len(df))):
        ys = {}
        for c, v in enumerate(df.iloc[r]):
            y = year_of(v)
            if y and y not in ys: ys[y] = c
        if len(ys) > len(best[1]): best = (r, ys)
    return best


# ---------- cuadros resumen: (nombre, valor año, valor año anterior) ----------
def parse_summary(df, Y, code_col=False):
    r0, ys = year_cols(df)
    if Y not in ys: raise ValueError(f"sin columna {Y}")
    cy, cp = ys[Y], ys.get(Y - 1)
    pv = lambda row: num(row.iloc[cp]) if cp is not None else None
    rows, total = [], None
    for r in range(r0 + 1, len(df)):
        row = df.iloc[r]
        v = num(row.iloc[cy])
        if v is None: continue
        if code_col:
            code, name = num(row.iloc[0]), str(row.iloc[1]).strip()
            if code is None:
                if "total" in name.lower() and total is None: total = (v, pv(row))
                continue
            rows.append((f"{int(code):02d}", name, v, pv(row)))
        else:
            name = str(row.iloc[0]).strip()
            if name in ("", "nan"): continue
            if re.fullmatch(r"total\s*(nacional)?", name, re.I):
                if total is None: total = (v, pv(row))
                continue
            rows.append((name, v, pv(row)))
    return rows, total


# ---------- cuadros matriz (varios años en columnas) ----------
def parse_matrix(df, kind):
    """pc: [(país, cap|None, desc, {año: v})]; cp: [(capítulo, partida_desc, {año: v})]"""
    r0, ys = year_cols(df)
    out, cur = [], None
    first_val = min(ys.values())
    for r in range(r0 + 1, len(df)):
        row = df.iloc[r]
        a = str(row.iloc[0]).strip() if pd.notna(row.iloc[0]) else ""
        if re.match(r"(fuente|nota|p:|\*|actualizado|fecha)", a, re.I): break
        has = [num(row.iloc[c]) for c in ys.values()]
        if all(h is None for h in has):
            if a and not a.lower().startswith("total"): cur = a
            continue
        if a.lower().startswith("total"): continue
        if a: cur = a
        if cur is None: continue
        vals = {y: (num(row.iloc[c]) or 0.0) for y, c in ys.items()}
        if kind == "pc":
            code = num(row.iloc[1])
            desc = " ".join(str(x).strip() for x in row.iloc[1:first_val] if pd.notna(x) and num(x) is None)
            out.append((cur, f"{int(code):02d}" if code is not None else None, desc, vals))
        else:
            desc = " ".join(str(x).strip() for x in row.iloc[1:first_val] if pd.notna(x))
            out.append((cur, desc, vals))
    return out, ys


# ---------- mapeos ----------
ALIAS_PAIS = {
    "estados unidos": 840, "estados unidos de america": 840, "paises bajos": 528, "holanda": 528,
    "corea republica de": 410, "corea del sur": 410, "corea sur": 410, "republica de corea": 410,
    "emiratos arabes unidos": 784, "reino unido": 826, "rusia": 643, "federacion de rusia": 643, "rusia federacion de": 643,
    "china": 156, "corea": 410, "puerto rico": 630, "taiwan": 158, "taiwan provincia de china": 158, "hong kong": 344, "turquia": 792, "turkiye": 792,
    "republica dominicana": 214, "republica checa": 203, "chequia": 203, "viet nam": 704, "vietnam": 704,
    "iran": 364, "venezuela": 862, "bolivia": 68, "brasil": 76, "peru": 604,
    "antillas holandesas": 531, "curazao": 531, "curacao": 531, "aruba": 533, "puerto rico": 630, "panama": 591,
    "mexico": 484, "japon": 392, "canada": 124, "espana": 724, "belgica": 56, "suiza": 756, "suecia": 752,
    "alemania": 276, "francia": 250, "italia": 380, "india": 356, "singapur": 702, "malasia": 458, "tailandia": 764,
    "filipinas": 608, "indonesia": 360, "egipto": 818, "marruecos": 504, "arabia saudita": 682, "arabia saudi": 682,
    "sudafrica": 710, "nueva zelandia": 554, "nueva zelanda": 554, "dinamarca": 208, "noruega": 578, "finlandia": 246,
    "irlanda": 372, "polonia": 616, "grecia": 300, "portugal": 620, "austria": 40, "hungria": 348, "rumania": 642,
    "ucrania": 804, "israel": 376, "libano": 422, "jordania": 400, "argelia": 12, "tunez": 788, "ghana": 288,
    "nigeria": 566, "costa de marfil": 384, "cote d ivoire": 384, "trinidad y tabago": 780, "trinidad y tobago": 780,
    "bahamas": 44, "barbados": 52, "jamaica": 388, "haiti": 332, "cuba": 192, "guatemala": 320, "honduras": 340,
    "el salvador": 222, "nicaragua": 558, "costa rica": 188, "belice": 84, "guyana": 328, "surinam": 740, "suriname": 740,
    "uruguay": 858, "paraguay": 600, "argentina": 32, "chile": 152, "ecuador": 218, "australia": 36,
    "pakistan": 586, "bangladesh": 50, "sri lanka": 144, "kazajstan": 398, "qatar": 634, "kuwait": 414, "oman": 512,
    "bahrein": 48, "irak": 368, "siria": 760, "luxemburgo": 442, "eslovenia": 705, "eslovaquia": 703, "croacia": 191,
    "lituania": 440, "letonia": 428, "estonia": 233, "bulgaria": 100, "serbia": 688, "islandia": 352, "malta": 470,
    "chipre": 196, "georgia": 268, "camerun": 120, "senegal": 686, "angola": 24, "kenia": 404, "mauritania": 478,
    "guinea ecuatorial": 226, "togo": 768, "benin": 204, "liberia": 430, "sierra leona": 694, "gabon": 266,
    "islas virgenes britanicas": 92, "islas virgenes estadounidenses": 850, "islas caiman": 136, "bermudas": 60,
    "san martin": 534, "sint maarten": 534, "bonaire san eustaquio y saba": 535, "guadalupe": 312, "martinica": 474,
    "guayana francesa": 254, "antigua y barbuda": 28, "san vicente y las granadinas": 670, "santa lucia": 662,
    "granada": 308, "dominica": 212, "san cristobal y nieves": 659, "anguila": 660,
    "turcas y caicos": 796, "islas turcas y caicos": 796, "montserrat": 500, "mongolia": 496, "myanmar": 104,
    "camboya": 116, "macao": 446, "brunei": 96, "brunei darussalam": 96, "nepal": 524, "uzbekistan": 860,
    "azerbaiyan": 31, "armenia": 51, "belarus": 112, "bielorrusia": 112, "moldavia": 498, "albania": 8,
    "macedonia": 807, "macedonia del norte": 807, "bosnia y herzegovina": 70, "montenegro": 499, "andorra": 20,
    "monaco": 492, "liechtenstein": 438, "gibraltar": 292, "groenlandia": 304, "etiopia": 231, "tanzania": 834,
    "mozambique": 508, "zambia": 894, "zimbabue": 716, "namibia": 516, "botswana": 72, "madagascar": 450,
    "mauricio": 480, "uganda": 800, "sudan": 729, "libia": 434, "yemen": 887, "afganistan": 4, "nueva caledonia": 540,
    "polinesia francesa": 258, "fiyi": 242, "papua nueva guinea": 598, "congo": 178, "republica democratica del congo": 180,
    "corea del norte": 408, "islas marshall": 584, "cabo verde": 132, "guinea": 324, "guinea bissau": 624,
    "mali": 466, "niger": 562, "burkina faso": 854, "chad": 148, "gambia": 270, "djibouti": 262, "yibuti": 262,
    "somalia": 706, "eritrea": 232, "ruanda": 646, "burundi": 108, "malawi": 454, "lesoto": 426, "esuatini": 748,
    "suazilandia": 748, "seychelles": 690, "comoras": 174, "maldivas": 462, "butan": 64, "laos": 418,
    "kirguistan": 417, "tayikistan": 762, "turkmenistan": 795, "timor oriental": 626, "samoa": 882, "tonga": 776,
    "vanuatu": 548, "islas salomon": 90, "kiribati": 296, "micronesia": 583, "palaos": 585, "nauru": 520, "tuvalu": 798,
    "san marino": 674, "islas feroe": 234, "reunion": 638, "santo tome y principe": 678, "palestina": 275,
}


class Mapper:
    def __init__(self):
        self.paises = load_paises()
        self.by = {nz(p["name"]): p["m49"] for p in self.paises}
        self.by.update(ALIAS_PAIS)
        if not any(p["m49"] == 630 for p in self.paises):  # el catálogo del Atlas no trae Puerto Rico
            self.paises.append({"m49": 630, "iso2": "PR", "iso3": "PRI", "name": "Puerto Rico", "cont": "Centroamérica y Caribe"})
        self.pmap = {p["m49"]: p for p in self.paises}
        self.miss = defaultdict(float)

    def pais(self, name, v=0):
        k = re.sub(r"\s*\d+$", "", nz(name))
        m = self.by.get(k)
        if m is None: m = self.by.get(re.sub(r" (republica|rep|estado|federacion) .*$", "", k))
        if m is not None and m not in self.pmap: m = None
        if m is None: self.miss[name.strip()] += v
        return m


def dpto_code(name):
    k = nz(name)
    for code, (n, _) in DEPARTAMENTOS.items():
        if nz(n) == k: return code
    for pat, code in [(r"bogota", 11), (r"san andres|archipielago", 88), (r"norte (de )?santander", 54), (r"^santander", 68),
                      (r"valle", 76), (r"guajira", 44), (r"narino", 52), (r"quindio", 63), (r"atlantico", 8), (r"bolivar", 13),
                      (r"boyaca", 15), (r"caqueta", 18), (r"choco", 27), (r"cordoba", 23), (r"guainia", 94), (r"vaupes", 97)]:
        if re.search(pat, k): return code
    return None


# ---------- productos ----------
class Products:
    def __init__(self):
        self.ar, self.sector_of, _, self.pci = catalog_refs()
        self.by_cap = defaultdict(list)
        for c, n in self.ar["partidas"].items():
            self.by_cap[c[:2]].append((c, nz(n)))
        self.items, self.idx, self.unmatched = [], {}, set()

    def cap_name(self, c): return self.ar["capitulos"].get(c, f"Capítulo {c}").rstrip(".")
    def cap_sec(self, c): return self.sector_of.get(c) or "10"

    def item(self, k, **kw):
        if k not in self.idx:
            self.idx[k] = len(self.items); self.items.append({"k": k, **kw})
        return self.idx[k]

    def chapter_item(self, c):
        return self.item("C" + c, lvl="c", cap=c, n=self.cap_name(c), s=short(self.cap_name(c), 48), sec=self.cap_sec(c))

    def rest_item(self, c):
        return self.item("R" + c, lvl="r", cap=c, n=f"Demás productos del capítulo {int(c)} ({self.cap_name(c).lower()})",
                         s="Demás: " + short(self.cap_name(c), 40).lower(), sec=self.cap_sec(c))

    def other_caps(self):
        return self.item("Z", lvl="z", cap="ZZ", n="Demás capítulos (sin desagregar en el anexo)", s="Demás capítulos", sec="10")

    def partida(self, c, desc):
        d = nz(desc)
        best, score = None, 0
        for code, n in self.by_cap.get(c, []):
            pre = len(os.path.commonprefix([d, n]))
            td, tn = set(d.split()), set(n.split())
            s = max(pre / max(1, min(len(d), len(n))), len(td & tn) / max(1, len(td | tn)))
            if pre >= 18: s = max(s, .9)
            if s > score: best, score = code, s
        if best and score >= .55:
            name = self.ar["partidas"][best]
            return self.item(best, lvl="p", cap=c, n=name, s=short(name, 48),
                             sec=self.sector_of.get(best) or self.cap_sec(c), pci=self.pci.get(best))
        self.unmatched.add((c, desc.strip()))
        return self.item(f"Q{c}-{d[:24]}", lvl="p", cap=c, n=desc.strip().rstrip("."), s=short(desc.strip(), 48), sec=self.cap_sec(c))


def match_cap_name(name, cap_rows, P):
    """capítulo cuyo nombre mejor coincide (prefijo común + contención de palabras)."""
    k = nz(name); tk = {w for w in k.split() if len(w) > 2}
    best, score = None, 0
    cands = [(c, n) for c, n, *_ in cap_rows] + list(P.ar["capitulos"].items())
    for code, n in cands:
        a = nz(n); ta = {w for w in a.split() if len(w) > 2}
        s = len(os.path.commonprefix([k, a])) / max(1, len(k)) + len(tk & ta) / max(1, len(tk))
        if s > score: best, score = code, s
    return best if score >= .7 else None


# ---------- principal ----------
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("inputs", nargs="+")
    ap.add_argument("--out", default=str(ROOT / "docs" / "data"))
    ap.add_argument("--prev", help="anexo del mismo mes del año anterior (p. ej. oct2025) para comparar el año en curso con el mismo período")
    a = ap.parse_args()
    files = []
    for i in a.inputs:
        p = pathlib.Path(i)
        files += sorted(x for x in p.iterdir() if x.suffix.lower() in (".xls", ".xlsx")) if p.is_dir() else [p]
    by_year = {}  # un archivo por año: diciembre si existe; si no, el mes más reciente
    for f in files:
        y, m = file_period(f)
        if y not in by_year or m > by_year[y][1]: by_year[y] = (f, m)
    print("Archivos:", {y: f"{f.name} (mes {m})" for y, (f, m) in sorted(by_year.items())})

    M, P = Mapper(), Products()
    tables = {y: find_tables(f) for y, (f, _) in sorted(by_year.items())}
    for y, T in tables.items():
        falt = [k for k in ("cap", "pais", "dpto") if k not in T]
        if falt: sys.exit(f"{y}: no se encontraron los cuadros {falt}")
    # año en curso (parcial): matrices del mismo mes del año anterior para tener la base comparable
    prev_cp, prev_pc, prev_for = {}, {}, None
    if a.prev:
        pf = pathlib.Path(a.prev); yp, mp = file_period(pf)
        if by_year.get(yp + 1, (None, 0))[1] == mp:
            prev_for = yp + 1
            Tp = find_tables(pf)
            ycap = parse_summary(Tp["cap"][1], yp, code_col=True)[0]
            if "cp" in Tp:
                for capname, desc, vals in parse_matrix(Tp["cp"][1], "cp")[0]:
                    c = match_cap_name(capname, ycap, P)
                    if c and desc.strip() and not re.fullmatch(r"(los )?dem[aá]s\.?", desc.strip(), re.I):
                        prev_cp[(c, nz(desc))] = vals.get(yp, 0) * 1000
            if "pc" in Tp:
                for pname, c, desc, vals in parse_matrix(Tp["pc"][1], "pc")[0]:
                    m = M.pais(pname)
                    if m is not None: prev_pc[(m, c or "Z")] = vals.get(yp, 0) * 1000
            print(f"Base comparable de {prev_for}: {pf.name} ({len(prev_cp)} partidas, {len(prev_pc)} país×capítulo)")
    pc_src, cp_src = {}, {}
    for y in sorted(tables):
        for kind, src in (("pc", pc_src), ("cp", cp_src)):
            if kind in tables[y]:
                rows, ys = parse_matrix(tables[y][kind][1], kind)
                for yy in ys:  # prioridad: el anexo del mismo año; si no, el posterior más cercano
                    if yy not in src or yy == y: src[yy] = (y, rows, ys)
    # departamentos: el cuadro puede traer el año anterior (p. ej. anexo dic. 2012 → 2011); se ubica por su propio año
    dpto_src = {}
    for y in sorted(tables):
        df, tn = tables[y]["dpto"][1], nz(tables[y]["dpto"][2])
        note = "nt" if "no tradicionales" in tn else "sp" if "petroleo" in tn else ""
        yd = max(year_cols(df)[1])
        rows, tot = parse_summary(df, yd)
        if yd not in dpto_src or yd == y: dpto_src[yd] = (rows, tot, note)
        if yd - 1 not in dpto_src:  # solo valores (sin variación) del año anterior
            dpto_src[yd - 1] = ([(n, pv, None) for n, _, pv in rows if pv is not None], (tot[1], None) if tot and tot[1] else None, note)
    OTROS = -1
    paises_used, dptos_used, out_years = set(), set(), {}
    for y in sorted(tables):
        T, lastm = tables[y], by_year[y][1]
        full = lastm == 12
        rec = {"m": lastm}
        cap_rows, cap_tot = parse_summary(T["cap"][1], y, code_col=True)
        caps = defaultdict(lambda: [0.0, 0.0, True])
        for c, _, v, pv in cap_rows:
            caps[c][0] += v * 1000; caps[c][1] += (pv or 0) * 1000; caps[c][2] = caps[c][2] and pv is not None
        # --- partidas principales + resto de cada capítulo ---
        Prows, listed = [], defaultdict(lambda: [0.0, 0.0, True])
        cp = cp_src.get(y)
        if cp:
            fy, rows, ys = cp
            src_caprows = parse_summary(tables[fy]["cap"][1], fy, code_col=True)[0]
            prev_ok = full and (y - 1) in ys
            for capname, desc, vals in rows:
                if re.fullmatch(r"(los )?dem[aá]s\.?", desc.strip(), re.I) or not desc.strip(): continue
                c = match_cap_name(capname, src_caprows, P)
                if c is None or c not in caps: print(f"  ! {y}: capítulo sin ubicar '{capname}'"); continue
                v = vals.get(y, 0) * 1000
                if v <= 0: continue
                pv = vals.get(y - 1, 0) * 1000 if prev_ok else prev_cp.get((c, nz(desc))) if y == prev_for else None
                Prows.append([P.partida(c, desc), round(v), round(pv) if pv is not None else None])
                L = listed[c]; L[0] += v; L[1] += pv or 0; L[2] = L[2] and pv is not None
        # DANE publica algunos cuadros con cortes distintos: si las partidas de un capítulo suman más que el
        # capítulo (cuadro de capítulos), se escalan para que el total nacional cuadre.
        for c, L in listed.items():
            if L[0] > caps[c][0] > 0:
                f = caps[c][0] / L[0]
                for r in Prows:
                    if P.items[r[0]]["cap"] == c: r[1] = round(r[1] * f)
                if f < .995: print(f"  · {y} cap {c}: partidas escaladas ×{f:.3f} (cortes distintos entre cuadros del DANE)")
                L[0] = caps[c][0]
        for c, (v, pv, pok) in sorted(caps.items()):
            pv = pv if pok and pv > 0 else None
            if c in listed:
                rv = v - listed[c][0]
                rp = pv - listed[c][1] if pv is not None and listed[c][2] else None
                if rv > 1000: Prows.append([P.rest_item(c), round(rv), round(rp) if rp and rp > 0 else None])
            elif v > 0:
                Prows.append([P.chapter_item(c), round(v), round(pv) if pv is not None else None])
        rec["P"] = Prows
        rec["capPrev"] = {c: round(pv) for c, (v, pv, pok) in caps.items() if pok and pv > 0}
        rec["total"] = round(cap_tot[0] * 1000) if cap_tot else round(sum(r[1] for r in Prows))
        # --- países ---
        prow, ptot = parse_summary(T["pais"][1], y)
        X, seen = {}, set()
        for name, v, pv in prow:
            m = M.pais(name, v)
            if m is None or m in seen: continue
            seen.add(m); X[m] = [v * 1000, pv * 1000 if pv else 0]
        tot = ptot[0] * 1000 if ptot else rec["total"]
        totp = ptot[1] * 1000 if ptot and ptot[1] else 0
        resto = tot - sum(v for v, _ in X.values())
        if resto > 1000: X[OTROS] = [resto, max(0, totp - sum(p for _, p in X.values()))]
        rec["X"] = [[m, round(v), round(p) if p > 0 else None] for m, (v, p) in X.items() if v > 0]
        paises_used |= set(X)
        # --- departamentos ---
        if y not in dpto_src: print(f"  ! {y}: sin cuadro de departamentos"); continue
        drow, dtot, dnote = dpto_src[y]
        D = defaultdict(lambda: [0.0, 0.0])
        for name, v, pv in drow:
            c = dpto_code(name)
            if c is None and re.search(r"total", name, re.I): continue
            c = c or 0
            D[c][0] += v * 1000; D[c][1] += (pv or 0) * 1000
        if dtot:
            r = dtot[0] * 1000 - sum(v for v, _ in D.values())
            if r > 1000: D[0][0] += r; D[0][1] += max(0, (dtot[1] or 0) * 1000 - sum(p for _, p in D.values()))
        rec["D"] = [[c, round(v), round(p) if p > 0 else None] for c, (v, p) in D.items() if v > 0]
        dptos_used |= set(D)
        rec["dnote"] = dnote
        # --- país × capítulo (principales destinos) ---
        XC, pc = [], pc_src.get(y)
        if pc:
            fy, rows, ys = pc
            prev_ok = full and (y - 1) in ys
            for pname, c, desc, vals in rows:
                m = M.pais(pname)
                v = vals.get(y, 0) * 1000
                if m is None or v <= 0: continue
                pv = vals.get(y - 1, 0) * 1000 if prev_ok else prev_pc.get((m, c or "Z")) if y == prev_for else None
                XC.append([m, P.chapter_item(c) if c else P.other_caps(), round(v), round(pv) if pv is not None else None])
                paises_used.add(m)
        rec["XC"] = XC
        nP = sum(1 for r in Prows if P.items[r[0]]["lvl"] == "p")
        print(f"{y} (mes {lastm:>2}): total {rec['total']/1e9:6.2f} | prod {sum(r[1] for r in Prows)/1e9:6.2f} | "
              f"países {sum(r[1] for r in rec['X'])/1e9:6.2f} ({len(rec['X'])}) | dptos {sum(r[1] for r in rec['D'])/1e9:6.2f} [{rec['dnote']}] | "
              f"partidas {nP} (anexo {cp[0] if cp else '—'}) | país×cap {len(XC)} (anexo {pc[0] if pc else '—'})")
        out_years[y] = rec

    if M.miss:
        print("\nDestinos sin mapear (agregados de grupo u otros; su valor queda en 'Otros destinos'):")
        for k, v in sorted(M.miss.items(), key=lambda t: -t[1])[:50]: print(f"   {v:14,.0f}  {k}")
    if P.unmatched:
        print(f"\n{len(P.unmatched)} descripciones de partida sin código (quedan como seudopartidas):")
        for c, d in sorted(P.unmatched)[:60]: print("  ", c, d[:90])

    pais_ids = sorted(paises_used)
    pidx = {m: i for i, m in enumerate(pais_ids)}
    paises = [{"id": -1, "n": "Otros destinos / no identificados", "iso": "", "cont": "Otros"} if m == OTROS else
              {"id": m, "n": M.pmap[m]["name"], "iso": M.pmap[m]["iso3"], "cont": M.pmap[m]["cont"]} for m in pais_ids]
    dids = sorted(dptos_used)
    didx = {d: i for i, d in enumerate(dids)}
    dptos = [{"id": d, "n": DEPARTAMENTOS.get(d, SIN_DPTO)[0], "r": DEPARTAMENTOS.get(d, SIN_DPTO)[1]} for d in dids]
    for rec in out_years.values():
        rec["X"] = [[pidx[m], v, p] for m, v, p in rec["X"]]
        rec["XC"] = [[pidx[m], i, v, p] for m, i, v, p in rec["XC"]]
        rec["D"] = [[didx[d], v, p] for d, v, p in rec["D"]]
    caps_all = sorted(P.ar["capitulos"])
    meta = {
        "modo": "anexos",
        "fuente": "DANE, Exportaciones: anexos estadísticos (cuadros de diciembre de cada año y último mes publicado). Valor FOB en US$.",
        "years": sorted(out_years), "lastMonth": {y: r["m"] for y, r in out_years.items()},
        "sectores": [{"id": k, "n": v[0], "color": v[1]} for k, v in SECTORES.items()],
        "capitulos": [{"c": c, "n": P.cap_name(c), "sec": P.cap_sec(c)} for c in caps_all] + [{"c": "ZZ", "n": "Demás capítulos", "sec": "10"}],
        "items": P.items, "paises": paises, "dptos": dptos,
    }
    out = pathlib.Path(a.out); out.mkdir(parents=True, exist_ok=True)
    f = out / "anexos.json"
    f.write_text(json.dumps({"meta": meta, "data": out_years}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"\nOK -> {f} ({f.stat().st_size/1e6:.2f} MB), {len(P.items)} ítems, {len(paises)} países, {len(dptos)} departamentos")


if __name__ == "__main__":
    main()
