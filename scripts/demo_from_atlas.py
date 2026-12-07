"""SOLO PARA PRUEBAS: genera un zip con el mismo esquema EXPO (FECH, PAIS, COD_PAI4, DPTO1, POSAR, FOBDOL, PNK)
a partir del API del Atlas (Colombia, HS12, 6 díg., 40 principales destinos). Sin departamento (DPTO1=0).
Se reemplaza por los microdatos DANE reales al correr build_data.py sobre los Expo_AAAA.zip."""
import json, urllib.request, urllib.error, time, zipfile, io, csv, pathlib, sys
API = "https://atlas.hks.harvard.edu/api/graphql"
def q(query, tries=6):
    for i in range(tries):
        try:
            return _q(query)
        except urllib.error.HTTPError as e:
            if e.code != 429: raise
            time.sleep(15 * (i + 1))
    raise RuntimeError("API saturada")
def _q(query):
    req = urllib.request.Request(API, json.dumps({"query": query}).encode(), {"Content-Type": "application/json", "User-Agent": "treemap-colombia"})
    return json.load(urllib.request.urlopen(req, timeout=120))["data"]
ROOT = pathlib.Path(__file__).resolve().parent.parent
atlas = json.loads((ROOT / "data/ref/atlas_products.json").read_text(encoding="utf-8"))
code = {r["productId"]: r["code"] for r in atlas["Hs12"]}
paises = {p["m49"]: p for p in json.loads((ROOT / "data/ref/paises.json").read_text(encoding="utf-8"))}
out = pathlib.Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
for y in [int(a) for a in sys.argv[2:]] or [2023, 2024]:
    partners = q(f"{{ countryCountryYear(countryId:170, yearMin:{y}, yearMax:{y}, productClass:HS12, servicesClass:unilateral){{ partnerCountryId exportValue }} }}")["countryCountryYear"]
    partners = sorted(partners, key=lambda r: -(r["exportValue"] or 0))[:40]
    buf = io.StringIO(); w = csv.writer(buf, delimiter=";")
    w.writerow(["FECH", "PAIS", "COD_PAI4", "DPTO1", "POSAR", "FOBDOL", "PNK"])
    for p in partners:
        pid = int(p["partnerCountryId"].split("-")[1])
        rows = q(f"{{ countryCountryProductYear(countryId:170, partnerCountryId:{pid}, yearMin:{y}, yearMax:{y}, productClass:HS12, servicesClass:unilateral, productLevel:6){{ productId exportValue }} }}")["countryCountryProductYear"]
        for r in rows:
            c = code.get(r["productId"], "")
            if len(c) == 6 and c.isdigit() and (r["exportValue"] or 0) > 0:
                w.writerow([f"{y%100:02d}12", paises.get(pid, {}).get("name", ""), paises.get(pid, {}).get("iso2", ""), 0, c + "0000", round(r["exportValue"]), 0])
        time.sleep(1.5)
    with zipfile.ZipFile(out / f"Expo_{y}.zip", "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr(f"Expo_{y}.csv", buf.getvalue())
    print(y, len(partners), "socios")
