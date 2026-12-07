"""Pipeline DANE EXPO -> datos del treemap.

Uso:
  python build_data.py --inspect <carpeta_zips>      # muestra archivos, columnas y ejemplos
  python build_data.py <carpeta_zips> [--out ../docs/data]

Lee Expo_AAAA.zip (microdatos anonimizados del ANDA-DANE), agrega a
año × mes × departamento de origen (DPTO1) × país destino × subpartida (6 díg.)
y escribe:
  docs/data/meta.json         catálogos (departamentos, países, productos, sectores, años)
  docs/data/y{AAAA}.json      filas compactas [mes, dpto, pais, sub6, fob_usd, kg_netos]
  data/processed/expo.parquet  agregado completo para análisis
"""
import sys, io, re, json, zipfile, pathlib, unicodedata, argparse
import pandas as pd

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from ref_colombia import DEPARTAMENTOS, SIN_DPTO, SECTORES, CENTROAMERICA_CARIBE, NOMBRES_PAIS

ROOT = pathlib.Path(__file__).resolve().parent.parent
REF = ROOT / "data" / "ref"
NEEDED = ["FECH", "PAIS", "COD_PAI4", "DPTO1", "POSAR", "FOBDOL", "PNK"]


# ---------- lectura de los zips ----------
def iter_tables(zpath):
    """Genera (nombre, DataFrame) para cada tabla dentro del zip (soporta zips anidados)."""
    PRIO = [".dta", ".sav", ".csv", ".txt", ".xlsx", ".xls"]

    def pick(names):
        """El DANE publica cada mes en varios formatos (csv/txt/dta/sav): se toma uno solo por mes."""
        best = {}
        for n in names:
            low = n.lower()
            if low.endswith("/"): continue
            if low.endswith(".zip"): best[n] = (n, -1); continue
            ext = next((e for e in PRIO if low.endswith(e)), None)
            if ext is None: continue
            stem = low[: -len(ext)]
            if stem not in best or PRIO.index(ext) < best[stem][1]: best[stem] = (n, PRIO.index(ext))
        return sorted(v[0] for v in best.values())

    def walk(zf, prefix):
        for name in pick(zf.namelist()):
            low = name.lower()
            data = zf.read(name)
            if low.endswith(".zip"):
                yield from walk(zipfile.ZipFile(io.BytesIO(data)), prefix + name + "!")
            elif low.endswith((".csv", ".txt")):
                head = data[:4096].decode("latin-1")
                sep = max([";", ",", "\t", "|"], key=head.count)
                yield prefix + name, pd.read_csv(io.BytesIO(data), sep=sep, dtype=str, encoding="latin-1", low_memory=False)
            elif low.endswith(".sav"):
                import pyreadstat, tempfile, os
                with tempfile.NamedTemporaryFile(suffix=".sav", delete=False) as t:
                    t.write(data)
                df, _ = pyreadstat.read_sav(t.name)
                os.unlink(t.name)
                yield prefix + name, df
            elif low.endswith(".dta"):
                yield prefix + name, pd.read_stata(io.BytesIO(data))
            elif low.endswith((".xlsx", ".xls")):
                yield prefix + name, pd.read_excel(io.BytesIO(data), dtype=str)
    with zipfile.ZipFile(zpath) as zf:
        yield from walk(zf, "")


def norm_cols(df):
    df.columns = [str(c).strip().upper() for c in df.columns]
    return df


def inspect(folder):
    for z in sorted(pathlib.Path(folder).glob("*.zip")):
        print("=" * 80, "\n", z.name)
        for name, df in iter_tables(z):
            df = norm_cols(df)
            print(f"  {name}: {df.shape}  cols={list(df.columns)}")
            print(df.head(3).to_string(max_cols=30)[:1500])
            for c in ["FECH", "PAIS", "COD_PAI4", "DPTO1"]:
                if c in df:
                    print(f"   {c}: {df[c].astype(str).value_counts().head(8).to_dict()}")
            break  # una tabla por zip basta para inspeccionar


# ---------- normalización ----------
MESES_ES = ["ENERO", "FEBRERO", "MARZO", "ABRIL", "MAYO", "JUNIO", "JULIO", "AGOSTO", "SEPTIEMBRE", "OCTUBRE", "NOVIEMBRE", "DICIEMBRE"]


def to_num(col):
    """Números que vienen como float o como texto en formato español ('8.499,90') o inglés ('8499.90')."""
    if pd.api.types.is_numeric_dtype(col):
        return col.fillna(0).astype(float)
    t = col.astype(str).str.strip()
    es = t.str.contains(",", regex=False)
    t = t.where(~es, t.str.replace(".", "", regex=False).str.replace(",", ".", regex=False))
    return pd.to_numeric(t, errors="coerce").fillna(0)


def strip_acc(s):
    return "".join(c for c in unicodedata.normalize("NFD", str(s)) if unicodedata.category(c) != "Mn").upper().strip()


def load_paises():
    ps = json.loads((REF / "paises.json").read_text(encoding="utf-8"))
    for p in ps:
        p["name"] = NOMBRES_PAIS.get(p["m49"], p["name"])
        if p["m49"] in CENTROAMERICA_CARIBE:
            p["cont"] = "Centroamérica y Caribe"
    return ps


def build_country_mapper(sample_iso, sample_name, paises):
    """Devuelve función fila->m49 usando COD_PAI4 (ISO-2/3 o M49) o, si no, el nombre."""
    by_iso2 = {p["iso2"]: p["m49"] for p in paises if p["iso2"]}
    by_iso3 = {p["iso3"]: p["m49"] for p in paises if p["iso3"]}
    by_m49 = {p["m49"]: p["m49"] for p in paises}
    by_name = {strip_acc(p["name"]): p["m49"] for p in paises}
    s = pd.Series(sample_iso).dropna().astype(str).str.strip()
    kind = None
    if len(s):
        if s.str.fullmatch(r"[A-Za-z]{2}").mean() > .8: kind = "iso2"
        elif s.str.fullmatch(r"[A-Za-z]{3}").mean() > .8: kind = "iso3"
        elif s.str.fullmatch(r"\d{1,3}").mean() > .8: kind = "m49"
    print("  Código de país detectado:", kind)

    def f(iso, name):
        if kind == "iso2": v = by_iso2.get(str(iso).strip().upper())
        elif kind == "iso3": v = by_iso3.get(str(iso).strip().upper())
        elif kind == "m49":
            try: v = by_m49.get(int(float(iso)))
            except (TypeError, ValueError): v = None
        else: v = None
        if v is None and name is not None:
            v = by_name.get(strip_acc(name))
        return v if v is not None else -1
    return f


DANE_PAIS = {}  # código de país DANE (PAIS, sin ceros a la izquierda) -> M49


def read_year(zpath, paises):
    frames, seen = [], set()
    for name, df in iter_tables(zpath):
        df = norm_cols(df)
        miss = [c for c in ["DPTO1", "POSAR", "FOBDOL"] if c not in df]
        if miss:
            print(f"  ! {name}: faltan columnas {miss}; se omite")
            continue
        leaf = strip_acc(name.split("!")[-1])  # el mes se toma del archivo final, no de los zips que lo contienen
        mm = [i + 1 for i, m in enumerate(MESES_ES) if m in leaf]
        if mm and mm[0] in seen:  # el DANE a veces repite meses anidados dentro de otros zips
            print(f"  · {name}: mes repetido, se omite"); continue
        if mm: seen.add(mm[0])
        if not mm and "FECH" not in df:
            print(f"  ! {name}: sin FECH ni mes en el nombre; se omite"); continue
        df = df[[c for c in NEEDED if c in df]].copy()
        df["_mes_archivo"] = mm[0] if mm else 0
        frames.append(df)
    df = pd.concat(frames, ignore_index=True)
    year = int(re.search(r"(\d{4})", zpath.stem).group(1))
    fech = (df["FECH"] if "FECH" in df else pd.Series([""] * len(df))).astype(str).str.replace(r"\.0$", "", regex=True).str.zfill(4)
    mes = pd.to_numeric(fech.str[-2:], errors="coerce")
    df["mes"] = mes.where(mes.between(1, 12), df["_mes_archivo"]).astype(int)
    df["anio"] = year
    df["dpto"] = pd.to_numeric(df["DPTO1"], errors="coerce").fillna(0).astype(int)
    pos = df["POSAR"].astype(str).str.replace(r"\.0$", "", regex=True).str.replace(r"\D", "", regex=True).str.zfill(10)
    df["sub6"] = pos.str[:6]
    df["fob"] = to_num(df["FOBDOL"])
    df["kg"] = to_num(df["PNK"]) if "PNK" in df else 0
    iso = df["COD_PAI4"] if "COD_PAI4" in df else pd.Series([None] * len(df))
    nm = df["PAIS"] if "PAIS" in df else pd.Series([None] * len(df))
    mapper = build_country_mapper(iso.head(5000), nm.head(5000), paises)
    keys = pd.DataFrame({"iso": iso.astype(str), "nm": nm.astype(str)}).drop_duplicates()
    keys["m49"] = [mapper(a, b) for a, b in zip(keys["iso"], keys["nm"])]
    # Algunos meses (p. ej. jul y oct–dic 2024) traen COD_PAI4 vacío pero sí el código numérico DANE en PAIS:
    # se aprende la tabla PAIS -> M49 de las filas que traen ambos y se aplica a las demás. Los códigos DANE cambian
    # entre años, así que manda la tabla del mismo año; la de años anteriores solo llena lo que falte.
    known = keys[(keys.m49 != -1) & keys.nm.str.strip().ne("")]
    local = {str(c): int(m) for c, m in known.groupby(known.nm.str.strip().str.lstrip("0")).m49.agg(lambda s: s.mode().iat[0]).items()}
    miss = keys.m49 == -1
    keys.loc[miss, "m49"] = [local.get(c, DANE_PAIS.get(c, -1)) for c in keys.loc[miss, "nm"].str.strip().str.lstrip("0")]
    DANE_PAIS.update(local)
    unk = keys[keys.m49 == -1]
    if len(unk):
        print(f"  ! {len(unk)} códigos de país sin mapear (van a 'No identificado'):", unk.head(15).values.tolist())
    df = df.assign(iso=iso.astype(str).values, nm=nm.astype(str).values).merge(keys, on=["iso", "nm"], how="left")
    agg = df.groupby(["anio", "mes", "dpto", "m49", "sub6"], as_index=False)[["fob", "kg"]].sum()
    print(f"  {zpath.name}: {len(df):,} registros -> {len(agg):,} filas agregadas; FOB total US$ {agg.fob.sum()/1e9:,.2f} mil M; meses {sorted(agg.mes.unique())}")
    return agg


# ---------- catálogos de producto ----------
def short(desc, n=60):
    d = re.sub(r"\s*\(.*?\)", "", desc).split(";")[0].strip().rstrip(",")
    return d if len(d) <= n else d[: n - 1].rsplit(" ", 1)[0] + "…"


def catalog_refs():
    """(arancel_es, sector por código HS, nombre corto en inglés, PCI por partida) — compartido con build_from_anexos."""
    ar = json.loads((REF / "arancel_es.json").read_text(encoding="utf-8"))
    atlas = json.loads((REF / "atlas_products.json").read_text(encoding="utf-8"))
    pci_raw = json.loads((REF / "atlas_pci.json").read_text(encoding="utf-8"))
    sector_of, en_short = {}, {}
    for cls in ["Hs92", "Hs12", "Hs22"]:
        idmap = {r["productId"]: r for r in atlas[cls]}
        for r in atlas[cls]:
            if r["productLevel"] in (2, 4, 6) and r["productType"] == "good":
                top = idmap.get((r.get("topParent") or {}).get("productId"), {})
                if top.get("code") in SECTORES:
                    sector_of[r["code"]] = top["code"]
                en_short[r["code"]] = r["nameShortEn"]
    code_by_id = {r["productId"]: r["code"] for cls in ["Hs12", "Hs22"] for r in atlas[cls]}
    pci = {}
    for cls in ["HS12", "HS22"]:
        for r in pci_raw[cls]:
            c = code_by_id.get(r["productId"])
            if c and r["pci"] is not None and (c not in pci or r["year"] >= pci[c][0]):
                pci[c] = (r["year"], round(r["pci"], 3))
    return ar, sector_of, en_short, {k: v[1] for k, v in pci.items()}


def product_catalog(sub6_codes):
    ar = json.loads((REF / "arancel_es.json").read_text(encoding="utf-8"))
    atlas = json.loads((REF / "atlas_products.json").read_text(encoding="utf-8"))
    pci_raw = json.loads((REF / "atlas_pci.json").read_text(encoding="utf-8"))
    sector_of, en_short = {}, {}
    for cls in ["Hs92", "Hs12", "Hs22"]:  # HS22 tiene prioridad (se escribe al final)
        idmap = {r["productId"]: r for r in atlas[cls]}
        for r in atlas[cls]:
            if r["productLevel"] in (2, 4, 6) and r["productType"] == "good":
                top = idmap.get((r.get("topParent") or {}).get("productId"), {})
                if top.get("code") in SECTORES:
                    sector_of[r["code"]] = top["code"]
                en_short[r["code"]] = r["nameShortEn"]
    # los productId del Atlas son internos; reconstruimos código desde catálogo
    code_by_id = {r["productId"]: r["code"] for cls in ["Hs12", "Hs22"] for r in atlas[cls]}
    pci_by_code = {}
    for cls, key in [("HS12", "Hs12"), ("HS22", "Hs22")]:
        for r in pci_raw[cls]:
            c = code_by_id.get(r["productId"])
            if c and r["pci"] is not None:
                prev = pci_by_code.get(c)
                if prev is None or r["year"] >= prev[0]:
                    pci_by_code[c] = (r["year"], round(r["pci"], 3))

    def short(desc, n=60):
        d = re.sub(r"\s*\(.*?\)", "", desc).split(";")[0].strip().rstrip(",")
        return d if len(d) <= n else d[: n - 1].rsplit(" ", 1)[0] + "…"

    p4s = sorted({c[:4] for c in sub6_codes})
    caps = sorted({c[:2] for c in sub6_codes})
    partidas = []
    for p in p4s:
        name = ar["partidas"].get(p) or en_short.get(p) or f"Partida {p}"
        sec = sector_of.get(p) or sector_of.get(p[:2]) or "10"
        partidas.append({"c": p, "n": name, "s": short(name), "sec": sec, "pci": pci_by_code.get(p, (None, None))[1]})
    subs = []
    for c in sorted(set(sub6_codes)):
        name = ar["subpartidas"].get(c) or (ar["partidas"].get(c[:4]) if c.endswith("00") else None)             or en_short.get(c) or f"Subpartida {c}"
        subs.append({"c": c, "n": name})
    capitulos = [{"c": c, "n": ar["capitulos"].get(c, f"Capítulo {c}").rstrip("."),
                  "sec": sector_of.get(c) or "10"} for c in caps]
    return partidas, subs, capitulos


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("folder")
    ap.add_argument("--inspect", action="store_true")
    ap.add_argument("--out", default=str(ROOT / "docs" / "data"))
    ap.add_argument("--demo", default="", help="nota visible en la app si los datos no son los microdatos DANE")
    a = ap.parse_args()
    if a.inspect:
        return inspect(a.folder)
    paises = load_paises()
    zips = sorted(pathlib.Path(a.folder).glob("[Ee]xpo_*.zip"))
    if not zips:
        sys.exit("No se encontraron Expo_AAAA.zip en " + a.folder)
    allagg = pd.concat([read_year(z, paises) for z in zips], ignore_index=True)
    proc = ROOT / "data" / "processed"
    proc.mkdir(parents=True, exist_ok=True)
    allagg.to_parquet(proc / "expo.parquet", index=False)

    partidas, subs, capitulos = product_catalog(allagg.sub6.unique())
    sub_idx = {s["c"]: i for i, s in enumerate(subs)}
    dptos = sorted(allagg.dpto.unique())
    dpto_list = [{"id": int(d), "n": DEPARTAMENTOS.get(d, SIN_DPTO)[0], "r": DEPARTAMENTOS.get(d, SIN_DPTO)[1]} for d in dptos]
    dpto_idx = {d: i for i, d in enumerate(dptos)}
    pmap = {p["m49"]: p for p in paises}
    m49s = sorted(allagg.m49.unique())
    pais_list = [{"id": int(m), "n": pmap[m]["name"] if m in pmap else "No identificado",
                  "iso": pmap[m]["iso3"] if m in pmap else "", "cont": pmap[m]["cont"] if m in pmap else "Otros"} for m in m49s]
    pais_idx = {m: i for i, m in enumerate(m49s)}

    out = pathlib.Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    years = sorted(allagg.anio.unique())
    months = {int(y): int(allagg[allagg.anio == y].mes.max()) for y in years}
    for y in years:
        d = allagg[(allagg.anio == y) & (allagg.fob > 0)]
        rows = [[int(m), dpto_idx[dp], pais_idx[pa], sub_idx[s], round(float(f)), round(float(k))]
                for m, dp, pa, s, f, k in zip(d.mes, d.dpto, d.m49, d.sub6, d.fob, d.kg)]
        (out / f"y{y}.json").write_text(json.dumps({"y": int(y), "cols": ["mes", "dpto", "pais", "sub6", "fob", "kg"], "rows": rows}, separators=(",", ":")), encoding="utf-8")
        print(f"  y{y}.json: {len(rows):,} filas, {(out / f'y{y}.json').stat().st_size/1e6:.1f} MB")
    meta = {
        "fuente": "DANE — Estadísticas de Exportaciones (EXPO), microdatos anonimizados ANDA. Valor FOB en US$.",
        "years": [int(y) for y in years], "lastMonth": months,
        "sectores": [{"id": k, "n": v[0], "color": v[1]} for k, v in SECTORES.items()],
        "capitulos": capitulos, "partidas": partidas, "subpartidas": subs,
        "dptos": dpto_list, "paises": pais_list,
    }
    if a.demo:
        meta["demo"] = a.demo
    # serie anual (año × dpto × país × sector) para la barra de evolución
    sec_of = {p["c"]: p["sec"] for p in partidas}
    allagg["sec"] = allagg.sub6.str[:4].map(sec_of).fillna("10")
    ser = allagg.groupby(["anio", "dpto", "m49", "sec"], as_index=False).fob.sum()
    ser = ser[ser.fob > 0]
    (out / "series.json").write_text(json.dumps({"cols": ["anio", "dpto", "pais", "sec", "fob"], "rows": [
        [int(y), dpto_idx[d], pais_idx[m], s, round(float(f))] for y, d, m, s, f in zip(ser.anio, ser.dpto, ser.m49, ser.sec, ser.fob)]},
        separators=(",", ":")), encoding="utf-8")
    (out / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print("OK ->", out)


if __name__ == "__main__":
    main()
