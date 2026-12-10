"""Datos del Atlas (Harvard Growth Lab) para las vistas Participación global, Espacio de productos y
Oportunidades de crecimiento. Colombia = country-170, clasificación HS92 a 4 dígitos.

Salida: docs/data/atlas.json
  ps:     nodos del espacio de productos [código, x, y, sector]  (layout UMAP del Atlas)
  edges:  aristas [i, j, proximidad] (índices de nodos)
  years:  años disponibles
  cpy:    {año: {código: [valor_export, rca, distancia, cog, pci_normalizado, cuota_mundial]}}
  share:  {año: {sector: cuota_mundial}}
  world:  {código: [comercio mundial, pci]} del último año
"""
import json, urllib.request, pathlib, time
ROOT = pathlib.Path(__file__).resolve().parent.parent
REF = ROOT / "data" / "ref" / "atlas"
API = "https://atlas.hks.harvard.edu/api/graphql"
ASSETS = "https://atlas.hks.harvard.edu/assets/data/productspace/"
SEC = {"Textiles": "1", "Agriculture": "2", "Stone": "3", "Minerals": "4", "Metals": "5", "Chemicals": "6",
       "Vehicles": "7", "Machinery": "8", "Electronics": "9", "Other": "10"}


def get(url, body=None):
    for i in range(6):
        try:
            req = urllib.request.Request(url, json.dumps(body).encode() if body else None,
                                         {"Content-Type": "application/json", "User-Agent": "treemap-colombia"})
            return json.load(urllib.request.urlopen(req, timeout=300))
        except Exception as e:
            print("reintento", i, e); time.sleep(3 * (i + 1))
    raise RuntimeError(url)


def q(s):
    d = get(API, {"query": s})
    if d.get("errors"): raise RuntimeError(d["errors"])
    return d["data"]


def asset(name):
    REF.mkdir(parents=True, exist_ok=True)
    f = REF / name
    if not f.exists(): f.write_text(json.dumps(get(ASSETS + name)), encoding="utf-8")
    return json.loads(f.read_text(encoding="utf-8"))


nodes = asset("umap_ps_pruned.json")
edges = asset("top_edges_pruned.json")
idx = {n["product_code"]: i for i, n in enumerate(nodes)}
ps = [[n["product_code"], round(float(n["x"]), 4), round(float(n["y"]), 4), SEC.get(n["section_name"], "10")] for n in nodes]
prox = {}  # proximidad φ de cada arista (la mayor si viene repetida); sirve para la distancia por departamento
for e in edges:
    if e["source"] in idx and e["target"] in idx:
        k = tuple(sorted((idx[e["source"]], idx[e["target"]])))
        prox[k] = max(prox.get(k, 0), float(e["proximity"]))
E = [[a, b, round(f, 4)] for (a, b), f in sorted(prox.items())]

prods = q("{productHs92(productLevel:4, servicesClass: unilateral){productId code}}")["productHs92"]
pid2code = {p["productId"]: p["code"] for p in prods}
secs = q("{productHs92(productLevel:1, servicesClass: unilateral){productId nameShortEn}}")["productHs92"]
sec_of = {s["productId"]: SEC.get(s["nameShortEn"]) for s in secs}

cy = q("{countryYear(countryId:170, productClass:HS92, yearMin:1995, yearMax:2030){year exportValue}}")["countryYear"]
years = sorted(r["year"] for r in cy if r["exportValue"])
Y0 = 2011  # vistas de producto: desde el inicio de los microdatos
r6 = lambda v, n=4: None if v is None else round(v, n)
cpy = {}
for y in [y for y in years if y >= Y0]:
    rows = q(f"{{countryProductYear(countryId:170, productClass:HS92, productLevel:4, yearMin:{y}, yearMax:{y})"
             "{productId exportValue exportRca distance cog normalizedPci globalMarketShare}}")["countryProductYear"]
    cpy[y] = {pid2code[r["productId"]]: [round(r["exportValue"] or 0), r6(r["exportRca"]), r6(r["distance"]), r6(r["cog"]),
                                         r6(r["normalizedPci"]), r6(r["globalMarketShare"], 7)]
              for r in rows if r["productId"] in pid2code}
    print(y, len(cpy[y]))

lvl1 = q("{countryProductYear(countryId:170, productClass:HS92, productLevel:1, yearMin:1995, yearMax:2030)"
         "{productId year globalMarketShare}}")["countryProductYear"]
share = {}
for r in lvl1:
    s = sec_of.get(r["productId"])
    if s and r["globalMarketShare"] is not None: share.setdefault(r["year"], {})[s] = round(r["globalMarketShare"], 7)

last = max(cpy)
py = q(f"{{productYear(productClass:HS92, productLevel:4, yearMin:{last}, yearMax:{last}, servicesClass: unilateral){{productId exportValue pci}}}}")["productYear"]
world = {pid2code[r["productId"]]: [round(r["exportValue"] or 0), r6(r["pci"], 3)] for r in py if r["productId"] in pid2code}

out = {"fuente": "Atlas of Economic Complexity, Harvard Growth Lab (HS92, datos de comercio espejo).",
       "ps": ps, "edges": E, "years": sorted(cpy), "cpy": cpy,
       "share": {y: share[y] for y in sorted(share)}, "worldYear": last, "world": world}
f = ROOT / "docs" / "data" / "atlas.json"
f.write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
print("ok", len(ps), "nodos", len(E), "aristas", len(share), "años de cuota", f.stat().st_size // 1024, "KB")
