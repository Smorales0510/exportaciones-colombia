"""Extrae capítulos (2 díg.), partidas (4 díg.) y subpartidas (6 díg.) en español del Arancel de Aduanas
(Decreto 1881 de 2021, HTML del normograma DIAN). Uso: python parse_arancel.py <html> <salida.json>"""
import re, html, json, sys
raw = open(sys.argv[1], 'rb').read().decode('cp1252', errors='replace')
clean = lambda s: re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', s)).replace('\xa0', ' ')).strip()
partidas, sub6, caps = {}, {}, {}
for tr in re.findall(r'<tr[^>]*>(.*?)</tr>', raw, flags=re.S | re.I):
    cells = [clean(c) for c in re.findall(r'<td[^>]*>(.*?)</td>', tr, flags=re.S | re.I)]
    if len(cells) < 2:
        continue
    c0, c1 = cells[0], cells[1]
    if re.fullmatch(r'\d{2}\.\d{2}', c0):
        partidas.setdefault(c0.replace('.', ''), c1.rstrip('.').strip())
    m = re.fullmatch(r'(\d{4})\.(\d{2})(?:\.\d{2}\.\d{2})?', c0)
    if m and not c1.startswith('-') and m.group(2) == '00':
        partidas.setdefault(m.group(1), c1.rstrip('.').strip())   # partida sin desdoblamiento (p.ej. 2709.00.00.00)
    if m and c1.startswith('-'):
        sub6.setdefault(m.group(1) + m.group(2), re.sub(r'^(- ?)+', '', c1).rstrip(':').strip())
# Capítulos: "Capítulo N" seguido del título
plain = [clean(p) for p in re.findall(r'<p[^>]*>(.*?)</p>', raw, flags=re.S | re.I)]
for i, p in enumerate(plain):
    m = re.fullmatch(r'CAP[ÍI]TULO (\d{1,2})\.?', p, flags=re.I)
    if m and i + 1 < len(plain):
        t = plain[i + 1]
        caps.setdefault(m.group(1).zfill(2), t[:1] + t[1:].lower() if t.isupper() else t)
json.dump({'capitulos': caps, 'partidas': partidas, 'subpartidas': sub6},
          open(sys.argv[2], 'w', encoding='utf-8'), ensure_ascii=False)
print(len(caps), 'capitulos', len(partidas), 'partidas', len(sub6), 'subpartidas')
