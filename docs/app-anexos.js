{
'use strict';
// Explorador de exportaciones · datos: anexos estadísticos del DANE (data/anexos.json, scripts/build_from_anexos.py)
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const MES = ['','ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
// Paleta de datos Colombia Compite
const CONT_COL = {'Norteamérica':'#02285E','Centroamérica y Caribe':'#2476C5','Suramérica':'#FDDD00','Europa':'#715793','Asia':'#FA7303','África':'#E5A949','Oceanía':'#B10B4F','Otros':'#B6B6B7'};
const REG_COL = {'Andina':'#02285E','Caribe':'#FDDD00','Pacífica':'#2476C5','Orinoquía':'#FA7303','Amazonía':'#715793','Insular':'#B10B4F','Sin región':'#B6B6B7'};
const RAMP = d3.interpolateRgbBasis(['#b10b4f','#d8735a','#f4ece2','#2476c5','#02285e']);
const NODATA = '#d9d9d9';

const fmt = v => {
  if (v == null || !isFinite(v)) return '—';
  const a = Math.abs(v);
  if (a >= 1e9) return 'US$' + (v / 1e9).toLocaleString('es-CO', {maximumFractionDigits: 1}) + ' mil M';
  if (a >= 1e6) return 'US$' + (v / 1e6).toLocaleString('es-CO', {maximumFractionDigits: a >= 1e8 ? 0 : 1}) + ' M';
  if (a >= 1e3) return 'US$' + (v / 1e3).toLocaleString('es-CO', {maximumFractionDigits: 0}) + ' mil';
  return 'US$' + Math.round(v).toLocaleString('es-CO');
};
const pct = (v, d = 1) => v == null || !isFinite(v) ? '—' : (v * 100).toLocaleString('es-CO', {maximumFractionDigits: d}) + '%';
const gro = v => v == null || !isFinite(v) ? '—' : (v > 0 ? '+' : '') + pct(v, 1);
const num = v => Math.round(v).toLocaleString('es-CO');

// ---------- estado ----------
const S = {view: 'prod', dest: 'all', prod: 'all', year: null, detail: 'p4', color: 'cat', zoom: null, hidden: new Set(), find: ''};
let M, D, IT, CAP, SEC, years, maxY, ZI, OTROS;

// ---------- filtros ----------
function destSet() {
  if (S.dest === 'all') return null;
  if (S.dest.startsWith('c:')) { const c = S.dest.slice(2); return new Set(M.paises.map((p, i) => p.cont === c ? i : -1).filter(i => i >= 0)); }
  return new Set([+S.dest]);
}
const secOf = i => CAP[IT[i].cap]?.sec ?? '10';
// filtro de producto; fine=false: a nivel de capítulo (los cruces con destino solo existen por capítulo)
function prodFilter(fine) {
  if (S.prod === 'all') return null;
  const k = S.prod[0], v = S.prod.slice(2);
  if (k === 's') return i => secOf(i) === v;
  if (k === 'c') return i => IT[i].cap === v;
  return fine ? i => IT[i].k === v : i => IT[i].cap === v.slice(0, 2);
}
const coarse = () => S.prod.startsWith('p:');

// filas genéricas [dpto, país, ítem, valor, valor comparable anterior|null] según vista y filtros
function rowsFor(y) {
  const Y = D[y], out = [], ds = destSet();
  if (!Y) return out;
  if (S.view === 'dpto') { for (const [d, v, p] of Y.D) out.push([d, -1, -1, v, p]); return out; }
  if (S.view === 'prod') {
    if (!ds) { const pf = prodFilter(true); for (const [i, v, p] of Y.P) if (!pf || pf(i)) out.push([-1, -1, i, v, p]); return out; }
    const pf = prodFilter(false), known = new Map(), knownP = new Map();
    for (const [x, i, v, p] of Y.XC) if (ds.has(x)) { known.set(x, (known.get(x) || 0) + v); knownP.set(x, p == null || knownP.get(x) === null ? null : (knownP.get(x) || 0) + p); if (!pf || pf(i)) out.push([-1, x, i, v, p]); }
    if (!pf) for (const [x, v, p] of Y.X) if (ds.has(x)) { const r = v - (known.get(x) || 0), rp = p == null || knownP.get(x) === null ? null : p - (knownP.get(x) || 0); if (r > 500) out.push([-1, x, ZI, r, rp != null && rp > 0 ? rp : null]); }
    return out;
  }
  // destinos
  const pf = prodFilter(false);
  if (!pf) { for (const [x, v, p] of Y.X) if (!ds || ds.has(x)) out.push([-1, x, -1, v, p]); return out; }
  let tot = 0, totP = 0, kn = 0, knP = 0;
  for (const [i, v, p] of Y.P) if (pf(i)) { tot += v; totP = p == null || totP === null ? null : totP + p; }
  for (const [x, i, v, p] of Y.XC) if (pf(i)) { kn += v; knP = p == null || knP === null ? null : knP + p; if (!ds || ds.has(x)) out.push([-1, x, -1, v, p]); }
  if (tot - kn > 500 && (!ds || ds.has(OTROS))) out.push([-1, OTROS, -1, tot - kn, totP != null && knP != null && totP - knP > 0 ? totP - knP : null]);
  return out;
}
function pathOf(r) {
  if (S.view === 'dest') { const p = M.paises[r[1]]; return [p.cont, 'x' + r[1]]; }
  if (S.view === 'dpto') { const d = M.dptos[r[0]]; return [d.r, 'd' + r[0]]; }
  const it = IT[r[2]], s = 's' + secOf(r[2]);
  if (S.detail === 'sec') return [s];
  if (S.detail === 'cap' || it.lvl === 'c' || it.lvl === 'z') return [s, 'c' + it.cap];
  return [s, 'i' + r[2]];
}
function info(key) {
  const t = key[0], v = key.slice(1);
  if (t === 's') { const s = SEC[v]; return {name: s.n, short: s.n, code: 'Sector', color: s.color}; }
  if (t === 'c') { const c = CAP[v]; return {name: c?.n ?? v, short: c?.n ?? v, code: v === 'ZZ' ? 'Sin desagregar' : 'Capítulo ' + +v, cap: v}; }
  if (t === 'i') { const it = IT[+v]; return {name: it.n, short: it.s, code: it.lvl === 'r' ? 'Resto del capítulo ' + +it.cap : /^\d{4}$/.test(it.k) ? 'Partida ' + it.k.slice(0, 2) + '.' + it.k.slice(2) : 'Capítulo ' + +it.cap, pci: it.pci, cap: it.cap, item: it}; }
  if (t === 'x') { const p = M.paises[+v]; return {name: p.n, short: p.n, code: p.iso || '', cont: p.cont}; }
  if (t === 'd') { const d = M.dptos[+v]; return {name: d.n, short: d.n, code: d.id ? 'DIVIPOLA ' + String(d.id).padStart(2, '0') : '', reg: d.r}; }
  return {name: key, short: key, code: ''};
}
const groupName = g => S.view === 'prod' ? SEC[g.slice(1)].n : g;
const groupColor = g => S.view === 'prod' ? SEC[g.slice(1)].color : S.view === 'dest' ? (CONT_COL[g] || '#B6B6B7') : (REG_COL[g] || '#B6B6B7');

// ---------- agregación ----------
function aggregate(rows) {
  const m = new Map();
  for (const r of rows) {
    const p = pathOf(r), k = p.join('|');
    let o = m.get(k);
    if (!o) m.set(k, o = {path: p, v: 0, p: 0});
    o.v += r[3];
    o.p = r[4] == null || o.p === null ? null : o.p + r[4];
  }
  return m;
}
let cur = null;
function compute() {
  const y = S.year, rows = rowsFor(y);
  return {y, rows, now: aggregate(rows), partial: M.lastMonth[y] < 12};
}

// ---------- treemap ----------
const tm = $('tm'), tip = $('tip');
let leaves = [], layoutRoot = null;
function buildTree(res) {
  const root = {id: 'root', children: []}, idx = new Map([['root', root]]);
  for (const o of res.now.values()) {
    if (o.v <= 0 || S.hidden.has(o.path[0])) continue;
    let parent = root;
    o.path.forEach((key, i) => {
      const id = o.path.slice(0, i + 1).join('|');
      let n = idx.get(id);
      if (!n) { n = {id, key, depth: i + 1}; if (i < o.path.length - 1) n.children = []; idx.set(id, n); parent.children.push(n); }
      if (i === o.path.length - 1) { n.value = o.v; n.prev = o.p; }
      parent = n;
    });
  }
  let top = root;
  if (S.zoom) top = idx.get(S.zoom) || (S.zoom = null, root);
  return top;
}
const growth = L => L.prev == null || L.prev <= 0 ? null : L.value / L.prev - 1;
function nodeColor(d) {
  const L = d.data, top = L.id.split('|')[0];
  if (S.color === 'pci' && S.view === 'prod') { const p = info(L.key).pci; return p == null ? NODATA : RAMP((Math.max(-2.5, Math.min(2.5, p)) + 2.5) / 5); }
  if (S.color === 'gro') { const g = growth(L); return g == null ? NODATA : RAMP((Math.max(-.6, Math.min(.6, g)) + .6) / 1.2); }
  return groupColor(top);
}
const lum = hex => { const c = d3.rgb(hex); return (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255; };

function draw() {
  if (!cur) return;
  const W = tm.clientWidth, H = tm.clientHeight;
  const top = buildTree(cur);
  if (!top.children || !top.children.length) {
    tm.innerHTML = '<div class="empty">No hay exportaciones registradas con estos filtros.</div>';
    leaves = []; layoutRoot = null; updateSide(0); return;
  }
  const h = d3.hierarchy(top).sum(d => d.children ? 0 : d.value).sort((a, b) => b.value - a.value);
  d3.treemap().tile(d3.treemapSquarify.ratio(1)).size([W, H]).round(true)(h);
  layoutRoot = h; leaves = h.leaves();
  const total = h.value, q = S.find.trim().toLowerCase();
  let html = '';
  leaves.forEach((d, n) => {
    const w = d.x1 - d.x0, ht = d.y1 - d.y0, inf = info(d.data.key), col = nodeColor(d);
    const fs = Math.max(10, Math.min(26, Math.sqrt(w * ht) / 9));
    const ink = lum(col) > 0.55 ? '#213541' : '#ffffff';
    const hit = q && (inf.name.toLowerCase().includes(q) || inf.code.toLowerCase().includes(q));
    let lab = '';
    if (w > 46 && ht > fs * 1.3 + 8) {
      const showP = ht > fs * 3.4 + 8, lines = Math.max(1, Math.floor((ht - 8 - (showP ? fs * 1.15 : 0)) / (fs * 1.1)));
      lab = `<div class="lb" style="font-size:${fs.toFixed(1)}px;color:${ink}"><b style="-webkit-line-clamp:${lines}">${esc(inf.short)}</b>`;
      if (showP) lab += `<i>${fmt(d.value)}</i>`;  // como el Atlas: valor en la etiqueta, % en el tooltip
      lab += '</div>';
    }
    html += `<div class="nd${q ? (hit ? ' hit' : ' dim') : ''}" data-i="${n}" style="left:${d.x0}px;top:${d.y0}px;width:${w}px;height:${ht}px;background:${col}">${lab}</div>`;
  });
  for (const g of h.children || []) if (g.children) html += `<div class="grp" style="left:${g.x0}px;top:${g.y0}px;width:${g.x1 - g.x0}px;height:${g.y1 - g.y0}px"></div>`;
  tm.innerHTML = html;
  updateSide(total);
}

// ---------- tooltip: 3 principales del cruce país × capítulo ----------
function topBreakdown(L) {
  const Y = D[cur.y], inf = info(L.key);
  if (S.view === 'dpto' || !Y.XC.length) return '';
  const m = new Map();
  if (S.view === 'dest') {
    const x = +L.key.slice(1);
    for (const [xx, i, v] of Y.XC) if (xx === x && IT[i].lvl !== 'z') m.set(IT[i].cap, (m.get(IT[i].cap) || 0) + v);
    if (!m.size) return 'Sin desglose por capítulo en el anexo (destino no principal).';
    const t = [...m].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([c, v]) => CAP[c].n.split(/[,;]/)[0] + ' ' + pct(v / L.value, 0));
    return 'Capítulos: ' + t.join(' · ');
  }
  const cap = inf.cap; if (!cap || cap === 'ZZ') return '';
  let capTot = 0; for (const [i, v] of Y.P) if (IT[i].cap === cap) capTot += v;
  for (const [x, i, v] of Y.XC) if (IT[i].cap === cap && (S.dest === 'all' || destSet().has(x))) m.set(x, (m.get(x) || 0) + v);
  if (!m.size) return '';
  const t = [...m].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([x, v]) => M.paises[x].n + ' ' + pct(v / capTot, 0));
  return (inf.item && inf.item.lvl !== 'c' ? `Destinos del capítulo ${+cap}: ` : 'Destinos: ') + t.join(' · ');
}
tm.addEventListener('mousemove', e => {
  const el = e.target.closest('.nd'); if (!el) { tip.hidden = true; return; }
  const d = leaves[+el.dataset.i], L = d.data, inf = info(L.key), g = growth(L);
  const pciline = inf.pci != null ? `<dt>Complejidad (PCI)</dt><dd>${inf.pci.toFixed(2)}</dd>` : '';
  const tb = topBreakdown(L);
  tip.innerHTML = `<h3>${esc(inf.name)}</h3><div class="cd">${esc(inf.code)}</div><dl><dt>Valor FOB</dt><dd>${fmt(L.value)}</dd><dt>Participación</dt><dd>${pct(L.value / layoutRoot.value)}</dd><dt>Variación anual</dt><dd class="${g > 0 ? 'up' : g < 0 ? 'dn' : ''}">${gro(g)}</dd>${pciline}</dl>` + (tb ? `<div class="top3">${esc(tb)}</div>` : '');
  tip.hidden = false;
  const fr = $('fig').getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
  let x = e.clientX - fr.left + 14, y = e.clientY - fr.top + 14;
  if (x + tw > fr.width) x = e.clientX - fr.left - tw - 14;
  if (y + th > fr.height) y = Math.max(4, e.clientY - fr.top - th - 14);
  tip.style.left = Math.max(4, x) + 'px'; tip.style.top = y + 'px';
});
tm.addEventListener('mouseleave', () => tip.hidden = true);
tm.addEventListener('click', e => {
  const el = e.target.closest('.nd'); if (!el) return;
  const d = leaves[+el.dataset.i];
  const anc = d.ancestors().reverse();
  for (let i = 1; i < anc.length - 1; i++) if (anc[i - 1].children.length > 1) { S.zoom = anc[i].data.id; tip.hidden = true; return render(); }
  // último nivel: vista complementaria con el ítem como filtro
  const k = d.data.key, t = k[0], v = k.slice(1);
  if (t === 's') { S.prod = 's:' + v; S.view = 'dest'; }
  else if (t === 'c' && v !== 'ZZ') { S.prod = 'c:' + v; S.view = 'dest'; }
  else if (t === 'i') { const it = IT[+v]; S.prod = /^\d{4}$/.test(it.k) ? 'p:' + it.k : 'c:' + it.cap; S.view = 'dest'; }
  else if (t === 'x' && M.paises[+v].id !== -1) { S.dest = v; S.view = 'prod'; }
  else return;
  S.zoom = null; S.hidden.clear(); tip.hidden = true; render();
});

// ---------- títulos, KPIs, notas, leyenda, tabla, serie ----------
function nameDest() { return S.dest === 'all' ? '' : S.dest.startsWith('c:') ? S.dest.slice(2) : M.paises[+S.dest].n; }
function nameProd() {
  if (S.prod === 'all') return '';
  const t = S.prod[0], v = S.prod.slice(2);
  if (t === 's') return SEC[v].n;
  if (t === 'c') return CAP[v].n.split(/[;]/)[0];
  const i = IT.findIndex(it => it.k === v); return i >= 0 ? IT[i].s : v;
}
function periodLabel(y) { const m = M.lastMonth[y]; return m < 12 ? `ene–${MES[m]} ${y}` : String(y); }
function notes() {
  const n = [], Y = D[S.year];
  if (S.view === 'dpto') n.push(Y.dnote === 'nt' ? 'Departamentos: el DANE solo publica las exportaciones no tradicionales por departamento para este año.' : 'Departamentos: excluye petróleo y sus derivados (así lo publica el DANE).');
  if (S.view === 'prod' && S.dest !== 'all') n.push('Por destino, el anexo trae los principales capítulos de los principales destinos; el resto queda en "Demás capítulos".');
  if (S.view === 'dest' && S.prod !== 'all') n.push('Por producto, el anexo trae los principales destinos; el resto queda en "Otros destinos".' + (coarse() ? ' Los destinos no se publican por partida: se muestra su capítulo.' : ''));
  if (S.view === 'prod' && S.dest === 'all' && S.detail === 'p4') n.push(Y.P.some(([i]) => IT[i].lvl === 'p') ? 'Partidas: el DANE publica las principales de cada capítulo; el resto va en "Demás".' : 'Para este año el anexo no trae partidas: se muestran capítulos.');
  if (S.view !== 'dpto' && !Y.XC.length && (S.dest !== 'all' || S.prod !== 'all')) n.push('Este año no tiene cruce país × capítulo en los anexos.');
  return n.join(' ');
}
function updateSide(total) {
  const y = cur.y, per = periodLabel(y), dn = nameDest(), pn = nameProd();
  const B = t => `<b>${esc(t)}</b>`, dT = dn ? ` a ${B(dn)}` : '', pT = pn ? ' ' + B(pn.toLowerCase()) : '';
  $('title').innerHTML = S.view === 'prod' ? `¿Qué exportó ${B('Colombia')}${pn ? ' de' + pT : ''}${dT} en ${B(per)}?`
    : S.view === 'dest' ? `¿A dónde exportó ${B('Colombia')}${pT} en ${B(per)}?`
    : `¿Qué departamentos exportaron en ${B(per)}?`;
  // variación agregada: sobre los ítems con base comparable, si cubren al menos el 97% del valor
  let pv = 0, vk = 0;
  for (const [k, o] of cur.now) if (o.v > 0 && !S.hidden.has(o.path[0]) && (!S.zoom || k.startsWith(S.zoom + '|') || k === S.zoom) && o.p != null) { pv += o.p; vk += o.v; }
  let g = pv > 0 && vk >= total * .97 ? vk / pv - 1 : null;
  // sin base por partida (p. ej. 2008: el anexo de partidas no trae 2007): se usa la base por capítulo completo
  if (g == null && S.view === 'prod' && S.dest === 'all' && !coarse() && D[y].capPrev) {
    const caps = new Set(); let vt = 0;
    for (const r of cur.rows) { const k = pathOf(r).join('|'); if (!S.hidden.has(pathOf(r)[0]) && (!S.zoom || k.startsWith(S.zoom + '|'))) { caps.add(IT[r[2]].cap); vt += r[3]; } }
    let cp = 0, ok = true; for (const c of caps) { const v = D[y].capPrev[c]; if (v == null) ok = false; else cp += v; }
    if (ok && cp > 0) g = vt / cp - 1;
  }
  $('k-total').textContent = fmt(total);
  $('k-gro').textContent = gro(g); $('k-gro').className = g > 0 ? 'up' : g < 0 ? 'dn' : '';
  $('k-gro-l').textContent = cur.partial ? `vs. ${periodLabel(y).replace(y, y - 1)}` : `vs. ${y - 1}`;
  $('k-n').textContent = num(leaves.length);
  $('note').textContent = notes();
  $('crumbs').innerHTML = S.zoom ? `<button data-z="">Todo</button><span>›</span><span>${esc(groupName(S.zoom.split('|')[0]))}</span>` : '';
  if (S.color === 'cat') {
    const groups = S.view === 'prod' ? M.sectores.map(s => 's' + s.id) : S.view === 'dest' ? Object.keys(CONT_COL) : Object.keys(REG_COL);
    const present = new Set([...cur.now.values()].map(o => o.path[0]));
    $('legend').innerHTML = groups.filter(g => present.has(g)).map(g => `<button data-g="${esc(g)}" class="${S.hidden.has(g) ? 'off' : ''}" title="Clic: ocultar/mostrar · doble clic: aislar"><i style="background:${groupColor(g)}"></i>${esc(groupName(g))}</button>`).join('');
  } else {
    const lo = S.color === 'pci' ? 'Baja complejidad' : '−60% o menos', hi = S.color === 'pci' ? 'Alta complejidad' : '+60% o más';
    $('legend').innerHTML = `<div class="ramp">${lo}<span class="bar" style="background:linear-gradient(90deg,${[0, .25, .5, .75, 1].map(RAMP).join(',')})"></span>${hi}<span>· gris: sin dato</span></div>`;
    if (S.color === 'gro' && leaves.length && leaves.every(d => growth(d.data) == null)) $('legend').innerHTML = `<p class="warn">No hay datos del año anterior comparables con ${S.year}${S.view === 'dpto' ? ' para los departamentos' : ''}, así que la variación anual no se puede calcular. Elija otro año o cambie el color a Grupo.</p>`;
  }
  const rows = leaves.slice().sort((a, b) => b.value - a.value);
  $('rank').tBodies[0].innerHTML = rows.slice(0, 15).map((d, i) => { const inf = info(d.data.key), g2 = growth(d.data);
    return `<tr><td class="n">${i + 1}</td><td><span class="sw" style="background:${nodeColor(d)}"></span>${esc(inf.short)}</td><td class="n">${fmt(d.value)}</td><td class="n">${pct(d.value / total)}</td><td class="n ${g2 > 0 ? 'up' : g2 < 0 ? 'dn' : ''}">${gro(g2)}</td></tr>`; }).join('');
  $('find-list').innerHTML = rows.slice(0, 400).map(d => `<option value="${esc(info(d.data.key).short)}">`).join('');
  drawSeries();
}
function drawSeries() {
  const tot = new Map(years.map(y => [y, rowsFor(y).reduce((s, r) => s + r[3], 0)]));
  const mx = Math.max(...tot.values(), 1);
  const what = S.view === 'dpto' ? 'Departamentos (sin petróleo)' : [nameProd(), nameDest() && '→ ' + nameDest()].filter(Boolean).join(' ') || 'Total nacional';
  $('s-title').textContent = `Evolución anual · ${what}`;
  $('bars').innerHTML = years.map(y => { const v = tot.get(y), h = v / mx * 100;
    return `<button data-y="${y}" class="${y === S.year ? 'on' : ''}" title="${periodLabel(y)}: ${fmt(v)}"><em style="bottom:calc(${h}% + 2px)">${y === S.year ? esc(fmt(v)) : ''}</em><i style="height:${h}%"></i><span>${String(y).slice(2)}</span></button>`; }).join('');
  const note = $('bnote') || Object.assign(document.createElement('p'), {id: 'bnote', className: 'bnote'});
  const parts = [];
  if (M.lastMonth[maxY] < 12) parts.push(`${maxY}: ene–${MES[M.lastMonth[maxY]]}.`);
  if (S.view === 'dpto') parts.push('Hasta 2011 el DANE publicaba por departamento solo las exportaciones no tradicionales.');
  if (S.view !== 'dpto' && (S.dest !== 'all' || S.prod !== 'all')) parts.push('Con filtros, la serie suma lo que los anexos desagregan cada año.');
  note.textContent = parts.join(' ');
  $('bars').after(note);
}

// ---------- controles ----------
function opt(v, t, sel) { return `<option value="${esc(v)}"${sel ? ' selected' : ''}>${esc(t)}</option>`; }
function fillSelects() {
  const conts = [...new Set(M.paises.map(p => p.cont))].sort();
  $('f-dest').innerHTML = opt('all', 'Todo el mundo') + `<optgroup label="Regiones">${conts.map(c => opt('c:' + c, c)).join('')}</optgroup><optgroup label="Países">${M.paises.map((p, i) => ({p, i})).filter(({p}) => p.id !== -1).sort((a, b) => a.p.n.localeCompare(b.p.n)).map(({p, i}) => opt(i, p.n)).join('')}</optgroup>`;
  const parts = IT.filter(it => /^\d{4}$/.test(it.k)).sort((a, b) => a.k.localeCompare(b.k));
  $('f-prod').innerHTML = opt('all', 'Todos los productos') + `<optgroup label="Sectores">${M.sectores.map(s => opt('s:' + s.id, s.n)).join('')}</optgroup><optgroup label="Capítulos">${M.capitulos.filter(c => c.c !== 'ZZ').map(c => opt('c:' + c.c, c.c + ' ' + c.n.slice(0, 60))).join('')}</optgroup><optgroup label="Partidas principales">${parts.map(p => opt('p:' + p.k, p.k + ' ' + p.s)).join('')}</optgroup>`;
  $('f-year').innerHTML = years.slice().reverse().map(y => opt(y, M.lastMonth[y] < 12 ? `${y} (ene–${MES[M.lastMonth[y]]})` : y)).join('');
}
function syncControls() {
  $('f-dest').value = S.dest; $('f-prod').value = S.prod; $('f-year').value = S.year;
  if ($('f-prod').value !== S.prod) { S.prod = 'all'; $('f-prod').value = 'all'; }
  if ($('f-dest').value !== S.dest) { S.dest = 'all'; $('f-dest').value = 'all'; }
  document.querySelectorAll('.views button').forEach(b => b.setAttribute('aria-selected', b.dataset.view === S.view));
  for (const [id, key] of [['f-detail', 'detail'], ['f-color', 'color']])
    $(id).querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === S[key]));
  const dpto = S.view === 'dpto';
  $('f-dest').disabled = $('f-prod').disabled = dpto;
  $('f-dest').title = $('f-prod').title = dpto ? 'Los anexos del DANE no cruzan departamentos con productos ni destinos' : '';
  $('detail-box').hidden = S.view !== 'prod';
  $('c-pci').disabled = S.view !== 'prod';
  if (S.view !== 'prod' && S.color === 'pci') S.color = 'cat';
  try { history.replaceState(null, '', '?' + new URLSearchParams({view: S.view, dest: S.dest, prod: S.prod, year: S.year, detail: S.detail, color: S.color})); } catch (e) {}
}
function readURL() {
  try { const u = new URLSearchParams(location.search); for (const k of ['view', 'dest', 'prod', 'detail', 'color']) if (u.get(k)) S[k] = u.get(k); if (u.get('year')) S.year = +u.get('year'); } catch (e) {}
  if (!['prod', 'dest', 'dpto'].includes(S.view)) S.view = 'prod';
  if (!['sec', 'cap', 'p4'].includes(S.detail)) S.detail = 'p4';
}
function render() { syncControls(); cur = compute(); draw(); }
const on = (id, ev, f) => $(id).addEventListener(ev, f);
document.querySelectorAll('.views button').forEach(b => b.addEventListener('click', () => { S.view = b.dataset.view; S.zoom = null; S.hidden.clear(); render(); }));
on('f-dest', 'change', e => { S.dest = e.target.value; S.zoom = null; render(); });
on('f-prod', 'change', e => { S.prod = e.target.value; S.zoom = null; render(); });
on('f-year', 'change', e => { S.year = +e.target.value; render(); });
for (const [id, key] of [['f-detail', 'detail'], ['f-color', 'color']])
  on(id, 'click', e => { const b = e.target.closest('button'); if (!b || b.disabled) return; S[key] = b.dataset.v; if (key === 'detail') S.zoom = null; render(); });
on('crumbs', 'click', e => { if (e.target.closest('button')) { S.zoom = null; render(); } });
on('bars', 'click', e => { const b = e.target.closest('button'); if (b) { S.year = +b.dataset.y; render(); } });
let clickT = null;
on('legend', 'click', e => { const b = e.target.closest('button[data-g]'); if (!b) return; clearTimeout(clickT);
  clickT = setTimeout(() => { const g = b.dataset.g; S.hidden.has(g) ? S.hidden.delete(g) : S.hidden.add(g); S.zoom = null; draw(); }, 220); });
on('legend', 'dblclick', e => { const b = e.target.closest('button[data-g]'); if (!b) return; clearTimeout(clickT);
  const all = [...$('legend').querySelectorAll('button[data-g]')].map(x => x.dataset.g), g = b.dataset.g;
  const isolated = all.every(x => x === g ? !S.hidden.has(x) : S.hidden.has(x));
  S.hidden = new Set(isolated ? [] : all.filter(x => x !== g)); S.zoom = null; draw(); });
on('find', 'input', e => { S.find = e.target.value; draw(); });
let playT = null;
on('play', 'click', () => {
  const b = $('play');
  if (playT) { clearInterval(playT); playT = null; b.setAttribute('aria-pressed', 'false'); b.textContent = '▶'; return; }
  b.setAttribute('aria-pressed', 'true'); b.textContent = '❚❚';
  if (S.year === maxY) S.year = years[0];
  render();
  playT = setInterval(() => { const i = years.indexOf(S.year); if (i >= years.length - 1) return b.click(); S.year = years[i + 1]; render(); }, 1600);
});
function csv() {
  const t = layoutRoot ? layoutRoot.value : 0, q = s => '"' + String(s).replace(/"/g, '""') + '"';
  const lines = [['codigo', 'nombre', 'grupo', 'valor_fob_usd', 'participacion', 'variacion_anual'].join(',')];
  for (const d of leaves.slice().sort((a, b) => b.value - a.value)) { const inf = info(d.data.key);
    lines.push([q(inf.code), q(inf.name), q(groupName(d.data.id.split('|')[0])), Math.round(d.value), (d.value / t).toFixed(5), growth(d.data)?.toFixed(4) ?? ''].join(',')); }
  return lines.join('\n');
}
on('copy-csv', 'click', async () => { try { await navigator.clipboard.writeText(csv()); $('msg').textContent = 'CSV copiado.'; } catch (e) { $('msg').textContent = 'No se pudo copiar.'; } });
on('dl-svg', 'click', () => {
  const W = tm.clientWidth, H = tm.clientHeight;
  const body = leaves.map(d => { const w = d.x1 - d.x0, h = d.y1 - d.y0, inf = info(d.data.key), c = nodeColor(d), fs = Math.max(9, Math.min(22, Math.sqrt(w * h) / 10));
    return `<rect x="${d.x0}" y="${d.y0}" width="${w}" height="${h}" fill="${c}" stroke="#fff"/>` + (w > 50 && h > fs + 8 ? `<text x="${d.x0 + 4}" y="${d.y0 + fs + 2}" font-size="${fs}" fill="${lum(c) > .55 ? '#213541' : '#fff'}">${esc(inf.short.slice(0, Math.floor(w / (fs * .55))))}</text>` : ''); }).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H + 40}" font-family="Barlow,Arial"><text x="4" y="24" font-size="18" font-weight="700" fill="#213541">${esc($('title').textContent)} ${esc($('k-total').textContent)}</text><g transform="translate(0,36)">${body}</g></svg>`;
  try { const a = Object.assign(document.createElement('a'), {href: URL.createObjectURL(new Blob([svg], {type: 'image/svg+xml'})), download: 'treemap-exportaciones.svg'}); document.body.append(a); a.click(); a.remove(); $('msg').textContent = 'SVG generado.'; }
  catch (e) { $('msg').textContent = 'Este visor no permite descargas.'; }
});
new ResizeObserver(() => draw()).observe(tm);

// ---------- arranque ----------
(async () => {
  try {
    const r = await fetch('data/anexos.json');
    if (!r.ok) throw new Error('data/anexos.json → ' + r.status);
    const A = await r.json();
    M = A.meta; D = A.data; IT = M.items;
    years = M.years; maxY = years[years.length - 1];
    SEC = Object.fromEntries(M.sectores.map(s => [s.id, s]));
    CAP = Object.fromEntries(M.capitulos.map(c => [c.c, c]));
    ZI = IT.findIndex(it => it.lvl === 'z'); OTROS = M.paises.findIndex(p => p.id === -1);
    $('src').textContent = M.fuente;
    readURL();
    if (!years.includes(S.year)) S.year = maxY;
    fillSelects();
    render();
  } catch (e) { $('title').textContent = 'No se pudieron cargar los datos'; $('msg').textContent = e.message; }
})();
}
