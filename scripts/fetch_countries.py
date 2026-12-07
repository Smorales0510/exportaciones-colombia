"""Países (M49, ISO2/ISO3, nombre ES) y continentes desde el API público del Atlas."""
import json, urllib.request, pathlib
API = "https://atlas.hks.harvard.edu/api/graphql"
OUT = pathlib.Path(__file__).resolve().parent.parent / "data" / "ref" / "paises.json"
def q(query):
    req = urllib.request.Request(API, json.dumps({"query": query}).encode(), {"Content-Type": "application/json", "User-Agent": "treemap-colombia"})
    return json.load(urllib.request.urlopen(req, timeout=120))["data"]
c = q("{ locationCountry { countryId iso3Code iso2Code nameEs nameShortEs nameShortEn } }")["locationCountry"]
g = q("{ locationGroup(groupType: continent){ groupId groupName members } }")["locationGroup"]
cont_es = {"North America": "Norteamérica", "South America": "Suramérica", "Europe": "Europa", "Asia": "Asia",
           "Africa": "África", "Oceania": "Oceanía", "Antarctica": "Antártida", "Other": "Otros"}
member = {m: cont_es.get(x["groupName"], x["groupName"]) for x in g for m in x["members"]}
out = [{"m49": int(r["countryId"].split("-")[1]), "iso2": r["iso2Code"], "iso3": r["iso3Code"],
        "name": r["nameShortEs"] or r["nameEs"] or r["nameShortEn"], "cont": member.get(r["countryId"], "Otros")} for r in c]
OUT.write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
print(len(out), sorted({x["cont"] for x in out}))
