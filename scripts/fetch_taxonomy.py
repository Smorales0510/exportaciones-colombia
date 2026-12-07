"""Descarga taxonomía HS (nombres ES, jerarquía, sectores) y PCI desde el API público del Atlas (Harvard Growth Lab)."""
import json, urllib.request, pathlib
API = "https://atlas.hks.harvard.edu/api/graphql"
OUT = pathlib.Path(__file__).resolve().parent.parent / "data" / "ref"

def q(query, variables=None):
    req = urllib.request.Request(API, json.dumps({"query": query, "variables": variables or {}}).encode(),
                                 {"Content-Type": "application/json", "User-Agent": "treemap-colombia"})
    return json.load(urllib.request.urlopen(req, timeout=120))["data"]

FIELDS = "productId productLevel code nameShortEs nameEs nameShortEn parent{productId} topParent{productId} productType naturalResource greenProduct"
out = {}
for cls in ["Hs22", "Hs12", "Hs92"]:
    rows = []
    for lvl in [1, 2, 4, 6]:
        rows += q(f"{{ product{cls}(productLevel:{lvl}, servicesClass: unilateral) {{ {FIELDS} }} }}")[f"product{cls}"]
    out[cls] = rows
    print(cls, len(rows))
pci = {}
for cls in ["HS12", "HS22"]:
    d = q("query($c:ProductClass!){ productYear(productClass:$c, productLevel:4, yearMin:2015, yearMax:2024, servicesClass:unilateral){ productId year pci } }", {"c": cls})
    pci[cls] = d["productYear"]
    print("pci", cls, len(d["productYear"]))
(OUT / "atlas_products.json").write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
(OUT / "atlas_pci.json").write_text(json.dumps(pci))
