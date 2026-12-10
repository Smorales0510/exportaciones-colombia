"""Perfiles departamentales (al estilo de los Country Profiles del Atlas).

Lee docs/data/meta.json, docs/data/yAAAA.json (microdatos DANE), docs/data/atlas.json (comercio mundial y PCI)
y data/ref/atlas/top_edges_pruned.json (proximidades del espacio de productos), y escribe docs/data/perfiles.json.

Indicadores por departamento (partidas a 4 dígitos):
  VCR_dp   = (x_dp / X_d) / (w_p / W), con w el comercio mundial del último año del Atlas.
  M_dp     = 1 si VCR >= 1 en los tres últimos años completos sumados.
  ICE      = PCI promedio de los productos con M = 1 (aproximación al índice de complejidad económica).
  distancia_dp = sum_{p'} K_pp' (1 - M_dp') / sum_{p'} K_pp', con K un núcleo gaussiano (ancho 1,5) sobre la posición de los
             productos en el espacio de productos del Atlas. Para Colombia se correlaciona 0,78 con la distancia del Atlas
             (con solo los 5 vecinos de la red, 0,38).
  ICO      = sum_p (1 - distancia_dp) (1 - M_dp) PCI_p   (índice de complejidad de oportunidades).
  Destinos: valor por país en el último año y en Y5 (= último − 5), para cada departamento y para el país.
  Nuevos productos: VCR < 0,5 en los tres primeros años y VCR >= 1 en los tres últimos, con al menos US$1 M al año.
"""
import json, pathlib, statistics
from collections import defaultdict

ROOT = pathlib.Path(__file__).resolve().parent.parent
D = ROOT / "docs" / "data"
meta = json.loads((D / "meta.json").read_text(encoding="utf-8"))
atl = json.loads((D / "atlas.json").read_text(encoding="utf-8"))
edges = json.loads((ROOT / "data" / "ref" / "atlas" / "top_edges_pruned.json").read_text(encoding="utf-8"))

years = [y for y in meta["years"] if meta["lastMonth"][str(y)] >= 12]  # solo años completos
LAST, BASE, RECENT = years[-1], years[:3], years[-3:]
Y5 = LAST - 5
sub4 = [s["c"][:4] for s in meta["subpartidas"]]
sec4 = {p["c"]: p["sec"] for p in meta["partidas"]}
dptos = meta["dptos"]
canon = [next(j for j, x in enumerate(dptos) if x["n"] == d["n"] and x["r"] == d["r"]) for d in dptos]
real = sorted({canon[i] for i, d in enumerate(dptos) if d["r"] != "Sin región"}, key=lambda i: dptos[i]["n"])

world = {k: v[0] for k, v in atl["world"].items() if v[0] and k.isdigit()}  # solo bienes (el Atlas incluye servicios)
pci = {k: v[1] for k, v in atl["world"].items() if v[1] is not None}
W = sum(world.values())

# x[d][año][p4], destinos y totales por sector
x = defaultdict(lambda: defaultdict(lambda: defaultdict(float)))
dest = defaultdict(lambda: defaultdict(float))
dest5 = defaultdict(lambda: defaultdict(float))  # destinos en el año base de la dinámica (Y5)
natdest = defaultdict(float)
nat = defaultdict(lambda: defaultdict(float))
for y in years:
    rows = json.loads((D / f"y{y}.json").read_text(encoding="utf-8"))["rows"]
    for mes, dp, pa, s6, fob, kg in rows:
        d, p = canon[dp], sub4[s6]
        x[d][y][p] += fob
        nat[y][sec4.get(p, "10")] += fob
        if y == LAST: dest[d][pa] += fob; natdest[pa] += fob
        if y == Y5: dest5[d][pa] += fob
    print(y, "ok")


def rca(d, ys):
    xs = defaultdict(float)
    for y in ys:
        for p, v in x[d][y].items(): xs[p] += v
    X = sum(xs.values())
    return {p: (v / X) / (world[p] / W) for p, v in xs.items() if X > 0 and p in world}, xs


# proximidades (simétricas) de la red del Atlas
nb = defaultdict(dict)
for e in edges:
    a, b, f = e["source"], e["target"], float(e["proximity"])
    nb[a][b] = max(f, nb[a].get(b, 0)); nb[b][a] = max(f, nb[b].get(a, 0))
ps_codes = [n[0] for n in atl["ps"]]
import math
KER = {p: {q: math.exp(-((a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2) / (2 * 1.5 ** 2)) for q, b in zip(ps_codes, atl["ps"]) if q != p} for p, a in zip(ps_codes, atl["ps"])}

out = []
for d in real:
    r_now, x_now = rca(d, RECENT)
    r_base, x_base = rca(d, BASE)
    M = {p for p, v in r_now.items() if v >= 1}
    tot = [round(sum(x[d][y].values())) for y in years]
    sec = defaultdict(lambda: [0] * len(years))
    for i, y in enumerate(years):
        for p, v in x[d][y].items(): sec[sec4.get(p, "10")][i] += v
    eci = statistics.mean([pci[p] for p in M if p in pci]) if any(p in pci for p in M) else None
    M0 = {p for p, v in r_base.items() if v >= 1}
    eci0 = statistics.mean([pci[p] for p in M0 if p in pci]) if any(p in pci for p in M0) else None
    dist = {}
    for p in ps_codes:
        ws = KER[p]
        den = sum(ws.values())
        if den: dist[p] = sum(f for q, f in ws.items() if q not in M) / den
    coi = sum((1 - dist[p]) * pci[p] for p in dist if p not in M and p in pci)
    nyr = len(RECENT)
    new = [(p, x_now[p] / nyr) for p in M if r_base.get(p, 0) < 0.5 and x_now[p] / nyr >= 1e6]
    new.sort(key=lambda t: -t[1])
    last = {p: round(v) for p, v in x[d][LAST].items() if v >= 1}
    out.append({
        "i": d, "id": dptos[d]["id"], "n": dptos[d]["n"], "r": dptos[d]["r"],
        "tot": tot, "sec": {s: [round(v) for v in a] for s, a in sec.items()},
        "p4": last, "dest": sorted(([int(k), round(dest[d].get(k, 0)), round(dest5[d].get(k, 0))] for k in set(dest[d]) | set(dest5[d]) if dest[d].get(k, 0) >= 1 or dest5[d].get(k, 0) >= 1), key=lambda t: (-t[1], -t[2])),
        "eci": None if eci is None else round(eci, 3), "eci0": None if eci0 is None else round(eci0, 3), "coi": round(coi, 2), "nrca": len(M), "nrca0": len(M0),
        "rca": {p: round(v, 2) for p, v in r_now.items() if v >= 0.05},
        "dist": {p: round(v, 3) for p, v in dist.items()},
        "new": [[p, round(v)] for p, v in new],
    })

natsec = {s: [round(nat[y].get(s, 0)) for y in years] for s in sorted({s for y in years for s in nat[y]})}
res = {"years": years, "last": LAST, "base": BASE, "recent": RECENT, "y5": Y5, "worldYear": atl["worldYear"],
       "nat": {"tot": [round(sum(nat[y].values())) for y in years], "sec": natsec, "dest": sorted(([int(k), round(v)] for k, v in natdest.items() if v >= 1), key=lambda t: -t[1])}, "dptos": out}
f = D / "perfiles.json"
f.write_text(json.dumps(res, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print("ok", len(out), "departamentos", f.stat().st_size // 1024, "KB")
for o in sorted(out, key=lambda o: -(o["eci"] or -9))[:8]:
    print(o["n"], o["eci"], o["coi"], o["nrca"], len(o["new"]), round(o["tot"][-1] / 1e9, 2))
