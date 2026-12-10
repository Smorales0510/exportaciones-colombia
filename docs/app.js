{
'use strict';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const MES = ['','ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
// Paleta de datos Colombia Compite (manual de color 2026)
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
const S = {chart: 'treemap', tmode: 'v', oy: 'pci', sscale: 'lin', view: 'prod', dpto: 'all', dest: 'all', prod: 'all', year: null, detail: 'p4', color: 'cat', period: 'full', zoom: null, hidden: new Set(), find: ''};
let M, SUB, P4, CAP, SEC, years, maxY, series = null, DM = [];  // DM: índice canónico de departamento (une duplicados)
const cache = new Map();

async function getJSON(url, label) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + ' → ' + r.status);
  if (!r.body || !label) return r.json();
  const reader = r.body.getReader(); const parts = []; let got = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    parts.push(value); got += value.length;
    $('msg').textContent = `${label}: ${(got / 1e6).toFixed(1)} MB`;
  }
  $('msg').textContent = '';
  return JSON.parse(new TextDecoder().decode(await new Blob(parts).arrayBuffer()));
}
function loadYear(y) {
  if (!cache.has(y)) cache.set(y, getJSON(`data/y${y}.json`, `Cargando ${y}`).catch(e => { cache.delete(y); throw e; }));
  return cache.get(y);
}

// ---------- filtros ----------
function monthCap(y) {
  if (S.period === 'ytd') return M.lastMonth[maxY];
  return M.lastMonth[y] ?? 12;
}
function makePass(y) {
  const mc = monthCap(y);
  const d = S.dpto === 'all' ? -1 : +S.dpto;
  let destSet = null;
  if (S.dest.startsWith('c:')) { const c = S.dest.slice(2); destSet = new Set(M.paises.map((p, i) => p.cont === c ? i : -1).filter(i => i >= 0)); }
  else if (S.dest !== 'all') destSet = new Set([+S.dest]);
  let prodF = null;
  if (S.prod !== 'all') {
    const [k, v] = [S.prod[0], S.prod.slice(2)];
    prodF = k === 's' ? s => SUB[s].sec === v : k === 'c' ? s => SUB[s].cap === v : k === 'p' ? s => SUB[s].p4 === v : s => SUB[s].c === v;
  }
  return r => r[0] <= mc && (d < 0 || DM[r[1]] === d) && (!destSet || destSet.has(r[2])) && (!prodF || prodF(r[3]));
}
// clave jerárquica [grupo, (intermedio), hoja] según la vista
function pathOf(r) {
  if (S.view === 'dest') { const p = M.paises[r[2]]; return [p.cont, 'x' + r[2]]; }
  if (S.view === 'dpto') { const i = DM[r[1]]; return [M.dptos[i].r, 'd' + i]; }
  const s = SUB[r[3]];
  if (S.detail === 'sec') return ['s' + s.sec];
  if (S.detail === 'cap') return ['s' + s.sec, 'c' + s.cap];
  if (S.detail === 'p6') return ['s' + s.sec, 'p' + s.p4, 'u' + s.c];
  return ['s' + s.sec, 'p' + s.p4];
}
function info(key) {
  const t = key[0], v = key.slice(1);
  if (t === 's') { const s = SEC[v]; return {name: s.n, short: s.n, code: 'Sector', color: s.color, grp: v}; }
  if (t === 'c') { const c = CAP[v]; return {name: c?.n ?? v, short: c?.n ?? v, code: 'Capítulo ' + v, sec: c?.sec}; }
  if (t === 'r' || t === 'z') { const it = A.IT[+v]; return {name: it.n, short: it.s, code: t === 'z' ? 'Sin desagregar en el anexo' : 'Resto del capítulo ' + +it.cap, sec: it.sec}; }
  if (t === 'o') { const p = A.meta.paises[+v]; return {name: p.n, short: p.n, code: '', cont: 'Otros'}; }
  if (t === 'p') { const p = P4[v]; return {name: p ? p.n : v, short: p ? p.s : v, code: 'Partida ' + v, sec: p?.sec, pci: p?.pci}; }
  if (t === 'u') { const s = M.subpartidas[SUBI[v]]; const p = P4[v.slice(0, 4)]; const sn = s?.n ?? v, generic = sn.length < 34 || /^(L[oa]s dem[aá]s|Otr[oa]s|Con |Sin |De |En )/i.test(sn);
    return {name: (p ? p.s + ' — ' : '') + sn, short: generic && p ? p.s + ': ' + sn.charAt(0).toLowerCase() + sn.slice(1) : sn, code: 'Subpartida ' + v.slice(0, 4) + '.' + v.slice(4), sec: p?.sec, pci: p?.pci}; }
  if (t === 'x') { const p = M.paises[+v]; return {name: p.n, short: p.n, code: p.iso || '', cont: p.cont}; }
  if (t === 'd') { const d = M.dptos[+v]; return {name: d.n, short: d.n, code: 'DIVIPOLA ' + String(d.id).padStart(2, '0'), reg: d.r}; }
  return {name: key, short: key, code: ''};
}
const groupName = g => S.view === 'prod' ? SEC[g.slice(1)].n : g;
const groupColor = g => S.view === 'prod' ? SEC[g.slice(1)].color : S.view === 'dest' ? (CONT_COL[g] || '#B6B6B7') : (REG_COL[g] || '#B6B6B7');
let SUBI = {};

// ---------- 2006–2010: anexos estadísticos del DANE (antes de los microdatos; cruces parciales) ----------
let A = null, YALL = [];  // A: anexos con índices traducidos a los catálogos de los microdatos
const isOld = y => A && !M.years.includes(y);
const normN = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '');
function setupAnexos(raw) {
  const am = raw.meta, iso = new Map(), nm = new Map();
  M.paises.forEach((p, i) => { if (p.iso) iso.set(p.iso, i); nm.set(normN(p.n), i); });
  const X = am.paises.map(p => p.id === -1 ? -1 : iso.get(p.iso) ?? nm.get(normN(p.n)) ?? -1);
  const XR = new Map(); X.forEach((j, i) => { if (j >= 0) XR.set(j, i); });
  const dn = new Map(); M.dptos.forEach((d, i) => { if (DM[i] === i) dn.set(normN(d.n), i); });
  const nod = M.dptos.findIndex((d, i) => DM[i] === i && d.r === 'Sin región');
  const Dm = (am.dptos || []).map(d => dn.get(normN(d.n)) ?? nod);
  // 2008–2010: el cruce país × capítulo repite el total del país como «demás capítulos»; se quita para no contarlo dos veces
  const zi = am.items.findIndex(it => it.lvl === 'z');
  for (const Y of Object.values(raw.data)) if (Y.XC?.length) {
    const tx = new Map(Y.X.map(([x, v]) => [x, v]));
    Y.XC = Y.XC.filter(([x, i, v]) => !(i === zi && tx.get(x) > 0 && Math.abs(v - tx.get(x)) / tx.get(x) < 0.02));
  }
  A = {meta: am, data: raw.data, IT: am.items, X, XR, Dm, ZI: am.items.findIndex(it => it.lvl === 'z'), OTROS: am.paises.findIndex(p => p.id === -1),
    years: am.years.filter(y => y < M.years[0])};
  YALL = [...A.years, ...M.years];
}
function anxDest() {
  if (S.dest === 'all') return null;
  if (S.dest.startsWith('c:')) { const c = S.dest.slice(2); return new Set(A.meta.paises.map((p, i) => p.cont === c ? i : -1).filter(i => i >= 0)); }
  return new Set(A.XR.has(+S.dest) ? [A.XR.get(+S.dest)] : []);
}
function anxProd(fine) {  // fine=false: a nivel de capítulo (los cruces con destino solo existen por capítulo)
  if (S.prod === 'all') return null;
  const k = S.prod[0], v = S.prod.slice(2), IT = A.IT;
  if (k === 's') return i => IT[i].sec === v;
  if (k === 'c') return i => IT[i].cap === v;
  const p4 = v.slice(0, 4);
  return fine ? i => IT[i].k === p4 : i => IT[i].cap === p4.slice(0, 2);
}
// filas [dpto, país, ítem, valor, valor comparable del año anterior|null] (mismo criterio que la antigua página de la serie larga)
function anxRows(y) {
  const Y = A.data[y], out = [], ds = anxDest();
  if (!Y) return out;
  if (S.view === 'dpto') { if (S.dest === 'all' && S.prod === 'all') for (const [d, v, p] of Y.D) out.push([d, -1, -1, v, p]); return out; }
  if (S.view === 'prod') {
    if (!ds) { const pf = anxProd(true); for (const [i, v, p] of Y.P) if (!pf || pf(i)) out.push([-1, -1, i, v, p]); return out; }
    const pf = anxProd(false), known = new Map(), knownP = new Map();
    for (const [x, i, v, p] of Y.XC || []) if (ds.has(x)) { known.set(x, (known.get(x) || 0) + v); knownP.set(x, p == null || knownP.get(x) === null ? null : (knownP.get(x) || 0) + p); if (!pf || pf(i)) out.push([-1, x, i, v, p]); }
    if (!pf) for (const [x, v, p] of Y.X) if (ds.has(x)) { const r = v - (known.get(x) || 0), rp = p == null || knownP.get(x) === null ? null : p - (knownP.get(x) || 0); if (r > 500) out.push([-1, x, A.ZI, r, rp != null && rp > 0 ? rp : null]); }
    return out;
  }
  const pf = anxProd(false);
  if (!pf) { for (const [x, v, p] of Y.X) if (!ds || ds.has(x)) out.push([-1, x, -1, v, p]); return out; }
  let tot = 0, totP = 0, kn = 0, knP = 0;
  for (const [i, v, p] of Y.P) if (pf(i)) { tot += v; totP = p == null || totP === null ? null : totP + p; }
  for (const [x, i, v, p] of Y.XC || []) if (pf(i)) { kn += v; knP = p == null || knP === null ? null : knP + p; if (!ds || ds.has(x)) out.push([-1, x, -1, v, p]); }
  if (tot - kn > 500 && (!ds || ds.has(A.OTROS))) out.push([-1, A.OTROS, -1, tot - kn, totP != null && knP != null && totP - knP > 0 ? totP - knP : null]);
  return out;
}
function anxPath(r) {
  if (S.view === 'dest') { const j = A.X[r[1]]; return j >= 0 ? [M.paises[j].cont, 'x' + j] : ['Otros', 'o' + r[1]]; }
  if (S.view === 'dpto') { const j = A.Dm[r[0]]; return [M.dptos[j].r, 'd' + j]; }
  const it = A.IT[r[2]], s = 's' + it.sec;
  if (S.detail === 'sec') return [s];
  if (it.lvl === 'z') return [s, 'z' + r[2]];
  if (S.detail === 'cap' || it.lvl === 'c') return [s, 'c' + it.cap];
  if (it.lvl === 'r') return [s, 'r' + r[2]];
  return P4[it.k] ? [s, 'p' + it.k] : [s, 'c' + it.cap];
}
function anxCompute(y) {
  const res = {y, now: new Map(), prev: new Map(), rows: [], partial: false, old: true};
  if (S.dpto !== 'all') { res.msg = `Para ${y} solo hay anexos estadísticos del DANE, que no cruzan el departamento con productos ni destinos. Elija «Todo el país» o un año desde ${M.years[0]}.`; return res; }
  if (S.view === 'dpto' && (S.dest !== 'all' || S.prod !== 'all')) { res.msg = `Para ${y} los anexos no cruzan el departamento con productos ni destinos. Quite el filtro o elija un año desde ${M.years[0]}.`; return res; }
  for (const r of anxRows(y)) {
    const p = anxPath(r), k = p.join('|');
    let o = res.now.get(k); if (!o) res.now.set(k, o = {path: p, v: 0, kg: 0});
    o.v += r[3];
    let q = res.prev.get(k); if (!q) res.prev.set(k, q = {path: p, v: 0});
    q.v = r[4] == null || q.v === null ? null : q.v + r[4];
  }
  return res;
}
function anxNote() {
  if (!cur?.old) return '';
  const pre = A.meta.years.includes(2008) ? 2008 : M.years[0];
  return `${cur.y}: anexos estadísticos del DANE (los microdatos empiezan en ${M.years[0]}). Cruces parciales: productos por capítulo${cur.y >= pre ? ' y partidas principales' : ''}; destinos con los principales países; por departamento solo exportaciones no tradicionales.`;
}


// ---------- agregación ----------
function aggregate(rows, pass) {
  const m = new Map();
  for (const r of rows) {
    if (!pass(r)) continue;
    const p = pathOf(r), k = p.join('|');
    let o = m.get(k);
    if (!o) m.set(k, o = {path: p, v: 0, kg: 0});
    o.v += r[4]; o.kg += r[5];
  }
  return m;
}

let cur = null; // resultado vigente
async function compute() {
  const y = S.year;
  if (isOld(y)) return anxCompute(y);
  const [dy, dp] = await Promise.all([loadYear(y), years.includes(y - 1) ? loadYear(y - 1) : null]);
  const now = aggregate(dy.rows, makePass(y));
  // el año anterior se compara con los mismos meses del año actual
  const capPrev = monthCap(y), passPrev = makePass(y - 1);
  const prev = dp ? aggregate(dp.rows, r => r[0] <= capPrev && passPrev(r)) : null;
  return {y, now, prev, rows: dy.rows, partial: monthCap(y) < 12};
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
      if (i === o.path.length - 1) { n.value = o.v; n.kg = o.kg; n.prev = res.prev ? (res.prev.get(o.path.join('|'))?.v ?? 0) : null; }
      parent = n;
    });
  }
  let top = root;
  if (S.zoom) top = idx.get(S.zoom) || (S.zoom = null, root);
  return top;
}
function nodeColor(d) {
  const L = d.data, top = L.id.split('|')[0];
  if (S.color === 'pci' && S.view === 'prod') { const p = info(L.key).pci; return p == null ? NODATA : RAMP((Math.max(-2.5, Math.min(2.5, p)) + 2.5) / 5); }
  if (S.color === 'gro') { const g = growth(L); return g == null ? NODATA : RAMP((Math.max(-.6, Math.min(.6, g)) + .6) / 1.2); }
  return groupColor(top);
}
const growth = L => L.prev == null || L.prev <= 0 ? null : L.value / L.prev - 1;
const lum = hex => { const c = d3.rgb(hex); return (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255; };

function draw() {
  if (!cur) return;
  const W = tm.clientWidth, H = tm.clientHeight;
  const top = buildTree(cur);
  if (!top.children || !top.children.length) {
    tm.innerHTML = `<div class="empty">${esc(cur.msg || 'No hay exportaciones registradas con estos filtros.')}</div>`;
    leaves = []; layoutRoot = null; updateSide(0); return;
  }
  const h = d3.hierarchy(top).sum(d => d.children ? 0 : d.value).sort((a, b) => b.value - a.value);
  d3.treemap().tile(d3.treemapSquarify.ratio(1)).size([W, H]).round(true)(h);
  layoutRoot = h; leaves = h.leaves();
  const total = h.value, q = S.find.trim().toLowerCase();
  let html = '';
  for (const d of leaves) {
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
    html += `<div class="nd${q ? (hit ? ' hit' : ' dim') : ''}" data-i="${leaves.indexOf(d)}" style="left:${d.x0}px;top:${d.y0}px;width:${w}px;height:${ht}px;background:${col}">${lab}</div>`;
  }
  for (const g of h.children || []) if (g.children) html += `<div class="grp" style="left:${g.x0}px;top:${g.y0}px;width:${g.x1 - g.x0}px;height:${g.y1 - g.y0}px"></div>`;
  tm.innerHTML = html;
  updateSide(total);
  if (cur.old && S.chart === 'treemap') $('fignote').textContent = anxNote();
}

// ---------- tooltip (sin re-render: se escribe directo al DOM) ----------
const topCache = new Map();
function topBreakdown(L) {
  const k = cur.y + '|' + L.id + '|' + JSON.stringify([S.view, S.dpto, S.dest, S.prod, S.period, S.detail]);
  if (topCache.has(k)) return topCache.get(k);
  if (cur.old) return '';
  const pass = makePass(cur.y), id = L.id, other = S.view === 'dest' ? 3 : 2;
  const m = new Map();
  for (const r of cur.rows) { if (!pass(r) || pathOf(r).join('|') !== id) continue; const j = other === 2 ? r[2] : r[3]; m.set(j, (m.get(j) || 0) + r[4]); }
  const t = [...m].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([j, v]) => (other === 2 ? M.paises[j].n : (P4[SUB[j].p4]?.s ?? SUB[j].c)) + ' ' + pct(v / L.value, 0));
  const out = (other === 2 ? 'Destinos: ' : 'Productos: ') + t.join(' · ');
  topCache.set(k, out); return out;
}
function placeTip(e) {
  tip.hidden = false;
  const fr = $('fig').getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
  let x = e.clientX - fr.left + 14, y = e.clientY - fr.top + 14;
  if (x + tw > fr.width) x = e.clientX - fr.left - tw - 14;
  if (y + th > fr.height) y = Math.max(4, e.clientY - fr.top - th - 14);
  tip.style.left = Math.max(4, x) + 'px'; tip.style.top = y + 'px';
}
function tipFor(d) {
  const L = d.data, inf = info(L.key), g = growth(L);
  const kgline = S.view === 'prod' && L.kg > 0 ? `<dt>Kilos netos</dt><dd>${num(L.kg)}</dd><dt>US$/kg</dt><dd>${(L.value / L.kg).toLocaleString('es-CO', {maximumFractionDigits: 2})}</dd>` : '';
  const pciline = inf.pci != null ? `<dt>Complejidad (PCI)</dt><dd>${inf.pci.toFixed(2)}</dd>` : '';
  return `<h3>${esc(inf.name)}</h3><div class="cd">${esc(inf.code)}</div><dl><dt>Valor FOB</dt><dd>${fmt(L.value)}</dd><dt>Participación</dt><dd>${pct(L.value / layoutRoot.value)}</dd><dt>Variación anual</dt><dd class="${g > 0 ? 'up' : g < 0 ? 'dn' : ''}">${gro(g)}</dd>${kgline}${pciline}</dl>` + (S.view === 'dpto' || cur.old ? '' : `<div class="top3">${esc(topBreakdown(L))}</div>`);
}
let pinned = false;
const unpin = () => { pinned = false; tip.classList.remove('pin'); tip.hidden = true; };
// como el Atlas: el clic fija la ficha y ofrece ir a las vistas relacionadas con ese ítem
function cardActs(d) {
  const L = d.data, t = L.key[0], v = L.key.slice(1), s0 = info(L.key).short, sh = s0.length > 42 ? s0.slice(0, 40).replace(/[\s,;]+\S*$/, '') + '…' : s0, acts = [];
  const anc = d.ancestors().reverse();
  for (let i = 1; i < anc.length - 1; i++) if (anc[i - 1].children.length > 1) {
    const a = anc[i].data; acts.push([`Ver solo ${a.depth === 1 ? groupName(a.key) : info(a.key).short}`, {zoom: a.id}]); break;
  }
  let h = '';
  if ('scpu'.includes(t)) {
    h = 'Para este producto explore:';
    acts.push([`¿A dónde se exportó ${sh.toLowerCase()}?`, {view: 'dest', prod: t + ':' + v}], [`¿Qué departamentos lo exportaron?`, {view: 'dpto', prod: t + ':' + v}]);
    if (t !== 'u' && S.view === 'prod') acts.push([t === 's' ? 'Ver su evolución en el tiempo' : 'Ver la evolución de su sector en el tiempo', {chart: 'time', view: 'prod', prod: t === 's' ? 's:' + v : (t === 'p' ? 's:' + (P4[v]?.sec ?? '') : 's:' + (CAP[v]?.sec ?? ''))}]);
  } else if (t === 'x') {
    h = 'Para este destino explore:';
    acts.push([`¿Qué productos se exportaron a ${sh}?`, {view: 'prod', dest: v}], [`¿Qué departamentos exportaron a ${sh}?`, {view: 'dpto', dest: v}]);
  } else if (t === 'd') {
    h = 'Para este departamento explore:';
    acts.push([`¿Qué exportó ${sh}?`, {view: 'prod', dpto: v}], [`¿A dónde exportó ${sh}?`, {view: 'dest', dpto: v}], [`Ver su perfil departamental`, {href: `perfiles.html#d=${M.dptos[+v].id}`}]);
  }
  CARD = acts.map(a => a[1]);
  return acts.length ? `<div class="acts">${h ? `<div class="ah">${esc(h)}</div>` : ''}${acts.map((a, i) => `<button data-a="${i}">${esc(a[0])}</button>`).join('')}</div>` : '';
}
let CARD = [];
tm.addEventListener('mousemove', e => {
  if (pinned) return;
  const el = e.target.closest('.nd'); if (!el) { tip.hidden = true; return; }
  tip.innerHTML = tipFor(leaves[+el.dataset.i]);
  placeTip(e);
});
tm.addEventListener('mouseleave', () => { if (!pinned) tip.hidden = true; });
tm.addEventListener('click', e => {
  const el = e.target.closest('.nd'); if (!el) return;
  e.stopPropagation();
  const d = leaves[+el.dataset.i];
  tip.innerHTML = `<button class="x" data-a="x" aria-label="Cerrar">×</button>` + tipFor(d) + cardActs(d);
  pinned = true; tip.classList.add('pin'); placeTip(e);
});
tip.addEventListener('click', e => {
  e.stopPropagation();
  const b = e.target.closest('button[data-a]'); if (!b) return;
  if (b.dataset.a === 'x') return unpin();
  const a = CARD[+b.dataset.a]; unpin(); if (!a) return;
  if (a.href) { location.href = a.href; return; }
  if (a.zoom) { S.zoom = a.zoom; return render(); }
  const b2 = {...a}; if (b2.view && !b2.chart) { const ax = {prod: 'prod', dest: 'dest', dpto: 'dpto'}[b2.view]; if (!(ax in b2)) b2[ax] = 'all'; }  // la vista de destino no queda filtrada por su propio eje
  Object.assign(S, b2); S.zoom = null; S.hidden.clear(); syncControls(); render();
});
document.addEventListener('click', e => { if (pinned && !tip.contains(e.target)) unpin(); });

// ---------- títulos, KPIs, leyenda, tabla, serie ----------
function nameDpto() { return S.dpto === 'all' ? 'Colombia' : M.dptos[+S.dpto].n; }
function nameDest() { return S.dest === 'all' ? '' : S.dest.startsWith('c:') ? S.dest.slice(2) : M.paises[+S.dest].n; }
function nameProd() { if (S.prod === 'all') return ''; const t = S.prod[0], v = S.prod.slice(2); return info((t === 's' ? 's' : t) + v).short; }
function periodLabel(y) { const m = monthCap(y); return m < 12 ? `ene–${MES[m]} ${y}` : String(y); }
function updateSide(total) {
  const y = cur.y, per = periodLabel(y), dn = nameDest(), pn = nameProd();
    // titular con contraste de pesos (marca): palabras clave en ExtraBold
  const B = t => `<b>${esc(t)}</b>`, dT = dn ? ` a ${B(dn)}` : '', pT = pn ? ' ' + B(pn.toLowerCase()) : '';
  $('title').innerHTML = S.view === 'prod' ? `¿Qué exportó ${B(nameDpto())}${dT} en ${B(per)}?`
    : S.view === 'dest' ? `¿A dónde exportó ${B(nameDpto())}${pT} en ${B(per)}?`
    : `¿Qué departamentos exportaron${pT}${dT} en ${B(per)}?`;
  let pv = 0; if (cur.prev) for (const [k, o] of cur.prev) if (!S.hidden.has(o.path[0]) && (!S.zoom || k.startsWith(S.zoom + '|') || k === S.zoom)) pv += o.v;
  const g = cur.prev && pv > 0 ? total / pv - 1 : null;
  $('k-total').textContent = fmt(total);
  $('k-total-l').textContent = 'Valor FOB'; $('k-n-l').textContent = 'Ítems';
  $('k-gro').textContent = gro(g); $('k-gro').className = g > 0 ? 'up' : g < 0 ? 'dn' : '';
  $('k-gro-l').textContent = cur.partial ? `vs. ${periodLabel(y).replace(y, y - 1)}` : `vs. ${y - 1}`;
  $('k-n').textContent = num(leaves.length);
  // migas
  let cr = `<button data-z="">Todo</button>`;
  if (S.zoom) cr += `<span>›</span><span>${esc(groupName(S.zoom.split('|')[0]))}</span>`;
  $('crumbs').innerHTML = S.zoom ? cr : '';
  // leyenda
  if (S.color === 'cat') {
    const groups = S.view === 'prod' ? M.sectores.map(s => 's' + s.id) : S.view === 'dest' ? Object.keys(CONT_COL) : Object.keys(REG_COL);
    const present = new Set([...cur.now.values()].map(o => o.path[0]));
    $('legend').innerHTML = groups.filter(g => present.has(g)).map(g => `<button data-g="${esc(g)}" class="${S.hidden.has(g) ? 'off' : ''}" title="Clic: ocultar, mostrar solo o mostrar todo"><i style="background:${groupColor(g)}"></i>${esc(groupName(g))}</button>`).join('');
  } else {
    const lo = S.color === 'pci' ? 'Baja complejidad' : '−60% o menos', hi = S.color === 'pci' ? 'Alta complejidad' : '+60% o más';
    $('legend').innerHTML = `<div class="ramp">${lo}<span class="bar" style="background:linear-gradient(90deg,${[0, .25, .5, .75, 1].map(RAMP).join(',')})"></span>${hi}<span>· gris: sin dato</span></div>`;
    if (S.color === 'gro' && leaves.length && leaves.every(d => growth(d.data) == null)) $('legend').innerHTML = `<p class="warn">No hay datos del año anterior comparables con ${S.year}${S.view === 'dpto' ? ' para los departamentos' : ''}, así que la variación anual no se puede calcular. Elija otro año o cambie el color a Grupo.</p>`;
  }
  // tabla
  const rows = leaves.slice().sort((a, b) => b.value - a.value);
  $('rank').tBodies[0].innerHTML = rows.slice(0, 15).map((d, i) => { const inf = info(d.data.key), g2 = growth(d.data);
    return `<tr><td class="n">${i + 1}</td><td><span class="sw" style="background:${nodeColor(d)}"></span>${esc(inf.short)}</td><td class="n">${fmt(d.value)}</td><td class="n">${pct(d.value / total)}</td><td class="n ${g2 > 0 ? 'up' : g2 < 0 ? 'dn' : ''}">${gro(g2)}</td></tr>`; }).join('');
  $('find-list').innerHTML = rows.slice(0, 400).map(d => `<option value="${esc(info(d.data.key).short)}">`).join('');
}
function drawSeries() {
  if (!series || !$('bars')) return;
  const d = S.dpto === 'all' ? -1 : +S.dpto;
  let dset = null;
  if (S.dest.startsWith('c:')) dset = new Set(M.paises.map((p, i) => p.cont === S.dest.slice(2) ? i : -1));
  else if (S.dest !== 'all') dset = new Set([+S.dest]);
  const sec = S.prod === 'all' ? null : S.prod[0] === 's' ? S.prod.slice(2) : (S.prod[0] === 'p' ? P4[S.prod.slice(2)]?.sec : S.prod[0] === 'c' ? CAP[S.prod.slice(2)]?.sec : P4[S.prod.slice(2, 6)]?.sec);
  const tot = new Map(years.map(y => [y, 0]));
  for (const r of series.rows) if ((d < 0 || DM[r[1]] === d) && (!dset || dset.has(r[2])) && (!sec || r[3] === sec)) tot.set(r[0], tot.get(r[0]) + r[4]);
  const mx = Math.max(...tot.values(), 1);
  $('s-title').textContent = `Evolución anual · ${nameDpto()}${nameDest() ? ' → ' + nameDest() : ''}${sec ? ' · ' + SEC[sec].n : ''}`;
  $('bars').innerHTML = years.map(y => { const v = tot.get(y), h = v / mx * 100;
    return `<button data-y="${y}" class="${y === S.year ? 'on' : ''}" title="${y}: ${fmt(v)}${M.lastMonth[y] < 12 ? ' (ene–' + MES[M.lastMonth[y]] + ')' : ''}"><em style="bottom:calc(${h}% + 2px)">${y === S.year ? esc(fmt(v)) : ''}</em><i style="height:${h}%"></i><span>${String(y).slice(2)}</span></button>`; }).join('');
  const note = $('bnote') || Object.assign(document.createElement('p'), {id: 'bnote', className: 'bnote'});
  note.textContent = (S.prod !== 'all' && S.prod[0] !== 's' ? 'La serie muestra el sector del producto elegido. ' : '') + (M.lastMonth[maxY] < 12 ? `${maxY}: ene–${MES[M.lastMonth[maxY]]}.` : '');
  $('bars').after(note);
}

// ---------- controles ----------
function opt(v, t, sel) { return `<option value="${esc(v)}"${sel ? ' selected' : ''}>${esc(t)}</option>`; }
function fillSelects() {
  const REG_ORD = Object.keys(REG_COL), ord = r => r === 'Sin región' ? 99 : (REG_ORD.indexOf(r) + 1 || 98);  // «Sin región» al final
  const byReg = [...d3.group(M.dptos.map((d, i) => ({...d, i})).filter(d => DM[d.i] === d.i), d => d.r)]
    .sort((a, b) => ord(a[0]) - ord(b[0]));
  $('f-dpto').innerHTML = opt('all', 'Todo el país') + byReg.map(([r, ds]) => `<optgroup label="${esc(r)}">${ds.sort((a, b) => a.n.localeCompare(b.n)).map(d => opt(d.i, d.n)).join('')}</optgroup>`).join('');
  const conts = [...new Set(M.paises.map(p => p.cont))].sort();
  $('f-dest').innerHTML = opt('all', 'Todo el mundo') + `<optgroup label="Regiones">${conts.map(c => opt('c:' + c, c)).join('')}</optgroup><optgroup label="Países">${M.paises.map((p, i) => ({p, i})).sort((a, b) => a.p.n.localeCompare(b.p.n)).map(({p, i}) => opt(i, p.n)).join('')}</optgroup>`;
  $('f-prod').innerHTML = opt('all', 'Todos los productos') + `<optgroup label="Sectores">${M.sectores.map(s => opt('s:' + s.id, s.n)).join('')}</optgroup><optgroup label="Capítulos">${M.capitulos.map(c => opt('c:' + c.c, c.c + ' ' + c.n.slice(0, 60))).join('')}</optgroup><optgroup label="Partidas">${M.partidas.map(p => opt('p:' + p.c, p.c + ' ' + p.s)).join('')}</optgroup>`;
  $('f-year').innerHTML = YALL.slice().reverse().map(y => opt(y, M.lastMonth[y] < 12 ? `${y} (ene–${MES[M.lastMonth[y]]})` : isOld(y) ? `${y} (anexos)` : y)).join('');
}
function syncControls() {
  const fp = $('f-prod');
  fp.querySelector('option[data-tmp]')?.remove();
  if (S.prod !== 'all' && ![...fp.options].some(o => o.value === S.prod)) {
    const o = new Option(S.prod.slice(2) + ' ' + nameProd(), S.prod); o.dataset.tmp = '1'; fp.add(o, 1);
  }
  if (S.chart !== 'treemap' && isOld(S.year)) S.year = years[0];  // 2006–2010 solo en la composición comercial
  $('f-year').querySelectorAll('option').forEach(o => o.disabled = S.chart !== 'treemap' && isOld(+o.value));
  $('f-dpto').value = S.dpto; $('f-dest').value = S.dest; fp.value = S.prod; $('f-year').value = S.year;
  document.querySelectorAll('.views button').forEach(b => b.setAttribute('aria-selected', b.dataset.view === S.view));
  for (const [id, key] of [['f-detail', 'detail'], ['f-color', 'color'], ['f-period', 'period']])
    $(id).querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === S[key]));
  $('detail-box').hidden = S.view !== 'prod' || S.chart !== 'treemap';
  chartUI();
  $('c-pci').disabled = S.view !== 'prod';
  if (S.view !== 'prod' && S.color === 'pci') S.color = 'cat';
  $('p-ytd').disabled = M.lastMonth[maxY] >= 12;
  try { const u = new URLSearchParams({chart: S.chart, tmode: S.tmode, oy: S.oy, sscale: S.sscale, view: S.view, dpto: S.dpto, dest: S.dest, prod: S.prod, year: S.year, detail: S.detail, color: S.color, period: S.period}); history.replaceState(null, '', '?' + u); } catch (e) {}
}
function readURL() {
  try { const u = new URLSearchParams(location.search); for (const k of ['chart', 'tmode', 'oy', 'sscale', 'view', 'dpto', 'dest', 'prod', 'detail', 'color', 'period']) if (u.get(k)) S[k] = u.get(k); if (u.get('year')) S.year = +u.get('year'); } catch (e) {}
}
let token = 0;
async function render() {
  const my = ++token;
  syncControls();
  try {
    const res = await compute();
    if (my !== token) return;
    cur = res; topCache.clear(); redraw();
  } catch (e) { $('title').textContent = 'No se pudieron cargar los datos'; $('msg').textContent = e.message; }
}
const on = (id, ev, f) => $(id).addEventListener(ev, f);
document.querySelectorAll('.views button').forEach(b => b.addEventListener('click', () => { S.view = b.dataset.view; S.zoom = null; S.hidden.clear(); render(); }));
on('f-dpto', 'change', e => { S.dpto = e.target.value; render(); });
on('f-dest', 'change', e => { S.dest = e.target.value; render(); });
on('f-prod', 'change', e => { S.prod = e.target.value; S.zoom = null; render(); });
on('f-year', 'change', e => { S.year = +e.target.value; render(); });
for (const [id, key] of [['f-detail', 'detail'], ['f-color', 'color'], ['f-period', 'period']])
  on(id, 'click', e => { const b = e.target.closest('button'); if (!b || b.disabled) return; S[key] = b.dataset.v; if (key === 'detail') S.zoom = null; render(); });
on('crumbs', 'click', e => { if (e.target.closest('button')) { S.zoom = null; render(); } });
$('bars')?.addEventListener('click', e => { const b = e.target.closest('button'); if (b) { S.year = +b.dataset.y; render(); } });
const legendGroups = () => [...$('legend').querySelectorAll('button[data-g]')].map(x => x.dataset.g);
const closeLg = () => document.querySelector('.lgmenu')?.remove();
function legendAll() {  // «Mostrar todo» al final de la leyenda cuando hay grupos ocultos
  const lg = $('legend'); lg.querySelector('.lg-all')?.remove();
  if (S.hidden.size && lg.querySelector('button[data-g]')) lg.insertAdjacentHTML('beforeend', '<button class="lg-all" data-act="all">Mostrar todo</button>');
}
on('legend', 'click', e => {
  e.stopPropagation();
  if (e.target.closest('[data-act="all"]')) { S.hidden.clear(); S.zoom = null; closeLg(); return redraw(); }
  const b = e.target.closest('button[data-g]'); if (!b) return;
  const open = document.querySelector('.lgmenu'); closeLg(); if (open?.dataset.g === b.dataset.g) return;
  const g = b.dataset.g, off = S.hidden.has(g), all = legendGroups();
  const solo = all.every(x => x === g ? !S.hidden.has(x) : S.hidden.has(x));
  const m = document.createElement('div'); m.className = 'lgmenu'; m.dataset.g = g;
  m.innerHTML = `<div class="t">${esc(b.textContent)}</div><button data-act="${off ? 'show' : 'hide'}">${off ? 'Mostrar' : 'Ocultar'}</button>${solo ? '' : '<button data-act="only">Mostrar solo</button>'}${S.hidden.size ? '<button data-act="all">Mostrar todo</button>' : ''}`;
  document.body.append(m);
  const r = b.getBoundingClientRect();
  m.style.left = Math.max(8, Math.min(innerWidth - m.offsetWidth - 8, r.left + r.width / 2 - m.offsetWidth / 2)) + scrollX + 'px';
  m.style.top = r.top + scrollY - m.offsetHeight - 8 + 'px';
  m.onclick = ev => {
    ev.stopPropagation(); const a = ev.target.closest('[data-act]')?.dataset.act; if (!a) return;
    if (a === 'hide') S.hidden.add(g); else if (a === 'show') S.hidden.delete(g);
    else if (a === 'only') S.hidden = new Set(all.filter(x => x !== g)); else S.hidden.clear();
    closeLg(); S.zoom = null; redraw();
  };
});
document.addEventListener('click', e => { if (!e.target.closest('.lgmenu')) closeLg(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeLg(); if (pinned) unpin(); } });
let playT = null;
on('play', 'click', async () => {
  const b = $('play');
  if (playT) { clearInterval(playT); playT = null; b.setAttribute('aria-pressed', 'false'); b.textContent = '▶'; return; }
  b.setAttribute('aria-pressed', 'true'); b.textContent = '❚❚';
  const ys = S.chart === 'treemap' ? YALL : years;
  if (S.year === maxY || !ys.includes(S.year)) S.year = ys[0];
  await render();
  playT = setInterval(() => { const i = ys.indexOf(S.year); if (i >= ys.length - 1) return b.click(); S.year = ys[i + 1]; render(); }, 1800);
});
function csv() {
  const t = layoutRoot ? layoutRoot.value : 0;
  const lines = [['codigo', 'nombre', 'grupo', 'valor_fob_usd', 'participacion', 'variacion_anual', 'kilos_netos'].join(',')];
  for (const d of leaves.slice().sort((a, b) => b.value - a.value)) { const inf = info(d.data.key), q = s => '"' + String(s).replace(/"/g, '""') + '"';
    lines.push([q(inf.code), q(inf.name), q(groupName(d.data.id.split('|')[0])), Math.round(d.value), (d.value / t).toFixed(5), growth(d.data)?.toFixed(4) ?? '', Math.round(d.data.kg || 0)].join(',')); }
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
const ro = new ResizeObserver(() => redraw()); ro.observe($('fig'));

// ======================= Visualizaciones del menú lateral (como el Atlas) =======================
const cv = $('cv');
let ATL = null, atlP = null, seriesP = null, PIDX = new Map(), DIDX = new Map(), RANK_H = '';
const GEO = {}, GEOD = {};
const loadAtlas = () => atlP ||= getJSON('data/atlas.json?v=2', 'Cargando datos del Atlas').then(d => { ATL = d; return d; }).catch(e => { atlP = null; throw e; });
const loadGeo = k => GEO[k] ||= getJSON(k === 'col' ? 'data/col.geo.json' : 'data/world-110m.json').then(d => GEOD[k] = d).catch(e => { delete GEO[k]; throw e; });
const B = t => `<b>${esc(t)}</b>`;
const PS_GRAY = 'light-dark(#e1e1e1,#3c5162)';
let cvHover = null, cvClick = null;
cv.addEventListener('mousemove', e => cvHover ? cvHover(e) : (tip.hidden = true));
cv.addEventListener('mouseleave', () => { tip.hidden = true; cv.querySelector('.vline')?.setAttribute('opacity', 0); });
cv.addEventListener('click', e => cvClick && cvClick(e));

function ensure(ready, load) {
  if (ready) return true;
  cvHover = cvClick = null;
  cv.innerHTML = '<div class="loading">Cargando…</div>';
  load().then(() => redraw(), e => { cv.innerHTML = `<div class="loading">No se pudieron cargar los datos (${esc(e.message)}).</div>`; });
  return false;
}
function setK(a, b, c) {
  $('k-total-l').textContent = a[0]; $('k-total').textContent = a[1];
  $('k-gro-l').textContent = b[0]; $('k-gro').textContent = b[1]; $('k-gro').className = b[2] || '';
  $('k-n-l').textContent = c[0]; $('k-n').textContent = c[1];
}
function secLegend(extra = '') {
  $('legend').innerHTML = M.sectores.map(s => `<button data-g="s${s.id}" class="${S.hidden.has('s' + s.id) ? 'off' : ''}" title="Clic: ocultar, mostrar solo o mostrar todo"><i style="background:${s.color}"></i>${esc(s.n)}</button>`).join('') + extra;
}
const tipHTML = (h, cd, rows, foot = '') => `<h3>${esc(h)}</h3>${cd ? `<div class="cd">${esc(cd)}</div>` : ''}<dl>${rows.map(([a, b, c]) => `<dt>${esc(a)}</dt><dd class="${c || ''}">${esc(b)}</dd>`).join('')}</dl>${foot}`;
const note = t => { $('fignote').innerHTML = t || ''; return ''; };  // nota de fuente bajo el gráfico
const fmtS = v => fmt(v).replace('US$', '');
function yAxis(y, x0, x1, f, tk = y.ticks(5)) {
  return tk.map(t => `<g class="ax"><line x1="${x0}" x2="${x1}" y1="${y(t)}" y2="${y(t)}"/><text x="${x0 - 6}" y="${y(t) + 4}" text-anchor="end">${esc(f(t))}</text></g>`).join('');
}

function chartUI() {
  const c = S.chart, atl = c === 'share' || c === 'ps' || c === 'opp';
  document.querySelectorAll('#rail .ri').forEach(b => b.setAttribute('aria-current', b.dataset.chart === c));
  $('v-prod').hidden = c === 'geo';
  document.querySelector('.views').hidden = atl;
  tm.hidden = c !== 'treemap'; cv.hidden = c === 'treemap';
  $('color-box').hidden = c !== 'treemap';
  $('period-box').hidden = !(c === 'treemap' || c === 'geo');
  $('dest-box').hidden = atl;
  $('prod-box').hidden = atl;
  $('dpto-box').hidden = false;
  $('year-box').hidden = c === 'share' || c === 'time';
  $('find').hidden = !(c === 'treemap' || c === 'ps' || c === 'opp');
  $('copy-csv').hidden = !(c === 'treemap' || c === 'geo');
  $('dl-svg').hidden = c !== 'treemap';
  $('k-gro-box').hidden = $('k-n-box').hidden = c === 'treemap' || c === 'geo';  // como el Atlas: solo el total
  document.querySelector('.below').hidden = c !== 'opp';  // la tabla solo acompaña las oportunidades
  const opts = c === 'time' ? [['tmode', 'v', 'Valor'], ['tmode', 's', 'Participación']]
    : c === 'opp' ? [['oy', 'pci', 'Eje Y: complejidad'], ['oy', 'cog', 'Eje Y: ganancia de oportunidad']]
    : c === 'share' ? [['sscale', 'lin', 'Escala lineal'], ['sscale', 'log', 'Escala logarítmica']] : null;
  $('cbar').hidden = !opts;
  $('cbar').innerHTML = opts ? opts.map(([k, v, t]) => `<button data-k="${k}" data-v="${v}" aria-pressed="${S[k] === v}">${t}</button>`).join('') : '';
}

function redraw() {
  if (!cur) return;
  $('rank').tHead.innerHTML = RANK_H; $('r-title').textContent = 'Principales ítems'; $('fignote').innerHTML = '';
  if (pinned) unpin(); closeLg(); cv.onmouseleave = null;
  draw();  // composición (oculta en otras vistas): mantiene títulos, KPIs, leyenda y tabla al día
  const c = S.chart;
  if (c === 'treemap') cvHover = cvClick = null;
  else ({geo: drawGeo, time: drawTime, share: drawShare, ps: drawPS, opp: drawOpp})[c]();
  legendAll();
}

// ---------- mapa comercial: departamentos de Colombia o destinos en el mundo ----------
function drawGeo() {
  const world = S.view === 'dest', key = world ? 'world' : 'col';
  if (!ensure(GEOD[key], () => loadGeo(key))) return;
  const W = cv.clientWidth, H = cv.clientHeight, pass = makePass(cur.y), m = new Map();
  let tot = 0, nodpto = 0;
  for (const r of cur.rows) {
    if (!pass(r)) continue;
    const dd = M.dptos[DM[r[1]]], k = world ? M.paises[r[2]].id : dd.id;
    m.set(k, (m.get(k) || 0) + r[4]); tot += r[4];
    if (!world && dd.r === 'Sin región') nodpto += r[4];
  }
  const feats = world ? topojson.feature(GEOD.world, GEOD.world.objects.countries).features.filter(f => f.id !== '010') : GEOD.col.features;
  const fid = f => world ? +f.id : f.properties.id;
  const proj = (world ? d3.geoNaturalEarth1() : d3.geoMercator()).fitExtent([[14, 14], [W - 14, H - 14]], {type: 'FeatureCollection', features: feats});
  const path = d3.geoPath(proj);
  const vals = feats.map(f => m.get(fid(f)) || 0).filter(v => v > 0);
  const lo = 10 ** Math.floor(Math.log10(Math.max(1e3, d3.min(vals) || 1e3))), hi = Math.max(lo * 10, 10 ** Math.ceil(Math.log10(d3.max(vals) || 1e4)));
  const sc = d3.scaleLog().domain([lo, hi]).clamp(true), GR = d3.interpolateRgbBasis(['#e6eef7', '#92bbe2', '#2476c5', '#02285e']);
  let h = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Mapa de exportaciones"><g class="geo">`;
  feats.forEach((f, i) => { const id = fid(f), v = m.get(id) || 0, self = world && id === 170;
    h += `<path d="${path(f)}" data-i="${i}"${self ? ' class="self"' : ''} fill="${self ? '#F3CD2F' : v > 0 ? GR(sc(v)) : NODATA}"/>`; });
  h += '</g></svg>';
  cv.innerHTML = h + note(world ? '<b>Amarillo</b>: Colombia (país exportador). Gris: sin exportaciones registradas.'
    : nodpto > 0 ? `Sin departamento de origen asignado (incluye la mayor parte del petróleo crudo): <b>${fmt(nodpto)}</b> (${pct(nodpto / tot)} del total).` : '');
  const ticks = d3.range(Math.log10(lo), Math.log10(hi) + 1).map(e => fmt(10 ** e));
  $('legend').innerHTML = `<div class="lgscale">Valor FOB (escala logarítmica)<span class="bar" style="background:linear-gradient(90deg,${[0, .33, .66, 1].map(GR).join(',')})"></span><div class="tk">${ticks.map(t => `<span>${esc(t)}</span>`).join('')}</div></div>`;
  const nameOf = (id, f) => world ? (M.paises[PIDX.get(id)]?.n ?? f.properties?.name ?? '—') : (M.dptos[DIDX.get(id)]?.n ?? '—');
  cvHover = e => {
    const el = e.target.closest('path[data-i]'); if (!el) return (tip.hidden = true);
    const f = feats[+el.dataset.i], id = fid(f), v = m.get(id) || 0;
    tip.innerHTML = world && id === 170 ? tipHTML('Colombia', 'País exportador', []) : tipHTML(nameOf(id, f), world ? 'Destino' : 'Departamento de origen',
      [['Valor FOB', fmt(v)], ['Participación', pct(v / tot)]], v > 0 ? '<div class="top3">Clic: ver qué productos</div>' : '');
    placeTip(e);
  };
  cvClick = e => {
    const el = e.target.closest('path[data-i]'); if (!el) return;
    const id = fid(feats[+el.dataset.i]);
    if (!m.get(id)) return;
    if (world) { if (!PIDX.has(id)) return; S.dest = String(PIDX.get(id)); }
    else { if (!DIDX.has(id)) return; S.dpto = String(DM[DIDX.get(id)]); }
    S.chart = 'treemap'; S.view = 'prod'; S.zoom = null; S.hidden.clear(); tip.hidden = true; render();
  };
}

// ---------- comercio en el tiempo: áreas apiladas ----------
function drawTime() {
  if (!ensure(series, () => seriesP)) return;
  const yrs = years.filter(y => (M.lastMonth[y] ?? 12) >= 12), n = yrs.length, yi = new Map(yrs.map((y, i) => [y, i]));
  const d = S.dpto === 'all' ? -1 : +S.dpto;
  let dset = null;
  if (S.dest.startsWith('c:')) dset = new Set(M.paises.map((p, i) => p.cont === S.dest.slice(2) ? i : -1));
  else if (S.dest !== 'all') dset = new Set([+S.dest]);
  const sec = S.prod === 'all' ? null : S.prod[0] === 's' ? S.prod.slice(2) : (S.prod[0] === 'p' ? P4[S.prod.slice(2)]?.sec : S.prod[0] === 'c' ? CAP[S.prod.slice(2)]?.sec : P4[S.prod.slice(2, 6)]?.sec);
  const keyOf = S.view === 'prod' ? r => 's' + r[3] : S.view === 'dest' ? r => 'x' + r[2] : r => 'd' + DM[r[1]];
  const grpOf = k => k[0] === 'o' ? k.slice(1) : S.view === 'prod' ? k : S.view === 'dest' ? M.paises[+k.slice(1)].cont : M.dptos[+k.slice(1)].r;
  let tab = new Map();
  for (const r of series.rows) {
    const i = yi.get(r[0]); if (i === undefined) continue;
    if ((d >= 0 && DM[r[1]] !== d) || (dset && !dset.has(r[2])) || (sec && r[3] !== sec)) continue;
    const k = keyOf(r); if (S.hidden.has(grpOf(k))) continue;
    let a = tab.get(k); if (!a) tab.set(k, a = new Float64Array(n)); a[i] += r[4];
  }
  const sum = a => a.reduce((x, y) => x + y, 0);
  if (S.view === 'dest' && tab.size > 30) {  // los destinos pequeños se agrupan por región
    const keep = new Set([...tab].sort((a, b) => sum(b[1]) - sum(a[1])).slice(0, 30).map(e => e[0])), t2 = new Map();
    for (const [k, a] of tab) { const k2 = keep.has(k) ? k : 'o' + grpOf(k); let b = t2.get(k2); if (!b) t2.set(k2, b = new Float64Array(n)); a.forEach((v, i) => b[i] += v); }
    tab = t2;
  }
  if (!tab.size) { cv.innerHTML = '<div class="loading">No hay exportaciones registradas con estos filtros.</div>'; cvHover = cvClick = null; return; }
  const GO = S.view === 'prod' ? M.sectores.map(s => 's' + s.id) : Object.keys(S.view === 'dest' ? CONT_COL : REG_COL);
  const keys = [...tab.keys()].sort((a, b) => GO.indexOf(grpOf(a)) - GO.indexOf(grpOf(b)) || (a[0] === 'o') - (b[0] === 'o') || sum(tab.get(b)) - sum(tab.get(a)));
  const tots = yrs.map((_, i) => keys.reduce((s, k) => s + tab.get(k)[i], 0));
  const share = S.tmode === 's';
  const st = d3.stack().keys(keys).value((row, k) => tab.get(k)[row]).offset(share ? d3.stackOffsetExpand : d3.stackOffsetNone)(d3.range(n));
  const W = cv.clientWidth, H = cv.clientHeight, mg = {l: 78, r: 18, t: 16, b: 34};
  const x = d3.scaleLinear().domain([yrs[0], yrs[n - 1]]).range([mg.l, W - mg.r]);
  const y = d3.scaleLinear().domain([0, share ? 1 : d3.max(tots) || 1]).nice().range([H - mg.b, mg.t]);
  const area = d3.area().x((p, i) => x(yrs[i])).y0(p => y(p[0])).y1(p => y(p[1]));
  const nm = k => k[0] === 'o' ? 'Otros destinos — ' + k.slice(1) : info(k).short;
  let h = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Exportaciones en el tiempo">` + yAxis(y, mg.l, W - mg.r, share ? v => pct(v, 0) : fmtS);
  h += yrs.map(yy => `<g class="ax"><text x="${x(yy)}" y="${H - mg.b + 18}" text-anchor="middle">${yy}</text></g>`).join('');
  st.forEach((L, j) => { h += `<path class="lyr" data-j="${j}" d="${area(L)}" fill="${groupColor(grpOf(L.key))}"/>`; });
  st.forEach(L => {  // etiqueta donde la capa es más gruesa
    let bi = 0, bt = 0; L.forEach((p, i) => { const t = y(p[0]) - y(p[1]); if (t > bt) { bt = t; bi = i; } });
    const c = groupColor(grpOf(L.key)), lbl = nm(L.key), xx = Math.min(Math.max(x(yrs[bi]), mg.l + 70), W - mg.r - 70);
    if (bt > 16) h += `<text class="lbl" x="${xx}" y="${(y(L[bi][0]) + y(L[bi][1])) / 2 + 4}" text-anchor="middle" fill="${lum(c) > .55 ? '#213541' : '#fff'}">${esc(lbl.length > 28 ? lbl.slice(0, 27) + '…' : lbl)}</text>`;
  });
  h += `<line class="vline" y1="${mg.t}" y2="${H - mg.b}" opacity="0"/></svg>`;
  const partial = years.filter(yy => !yi.has(yy));
  cv.innerHTML = h + note((partial.length ? `${partial.join(', ')} no se incluye por estar incompleto. ` : '') + (S.prod !== 'all' && S.prod[0] !== 's' ? 'Con un producto elegido, la serie muestra su sector.' : ''));
  const y0 = yrs[0], y1 = yrs[n - 1], pT = sec ? ' ' + B(SEC[sec].n.toLowerCase()) : '', dT = nameDest() ? ` a ${B(nameDest())}` : '';
  $('title').innerHTML = S.view === 'prod' ? `¿Qué exportó ${B(nameDpto())}${dT} entre ${B(y0)} y ${B(y1)}?`
    : S.view === 'dest' ? `¿A dónde exportó ${B(nameDpto())}${pT} entre ${B(y0)} y ${B(y1)}?` : `¿Qué departamentos exportaron${pT}${dT} entre ${B(y0)} y ${B(y1)}?`;
  const cagr = tots[0] > 0 ? (tots[n - 1] / tots[0]) ** (1 / (n - 1)) - 1 : null;
  setK([`Valor FOB ${y1}`, fmt(tots[n - 1])], [`Crec. anual compuesto ${y0}–${y1}`, gro(cagr), cagr > 0 ? 'up' : cagr < 0 ? 'dn' : ''], ['Años', n]);
  cvHover = e => {
    const r = cv.getBoundingClientRect(), mx = (e.clientX - r.left) * W / r.width, i = Math.max(0, Math.min(n - 1, Math.round(x.invert(mx) - y0)));
    const vl = cv.querySelector('.vline'); vl.setAttribute('x1', x(yrs[i])); vl.setAttribute('x2', x(yrs[i])); vl.setAttribute('opacity', 1);
    const el = e.target.closest('path[data-j]'); if (!el) return (tip.hidden = true);
    const k = keys[+el.dataset.j], v = tab.get(k)[i], v0 = i > 0 ? tab.get(k)[i - 1] : 0, g = v0 > 0 ? v / v0 - 1 : null;
    tip.innerHTML = tipHTML(nm(k), String(yrs[i]), [['Valor FOB', fmt(v)], ['Participación', pct(v / tots[i])], ['Variación anual', gro(g), g > 0 ? 'up' : g < 0 ? 'dn' : '']]);
    placeTip(e);
  };
  cvClick = null;
}

// ---------- participación global por sector (Atlas; por departamento, con microdatos DANE) ----------
function worldBySector() {  // exportaciones mundiales por sector y año = exportaciones de Colombia (Atlas) / cuota de Colombia
  if (ATL.wsec) return ATL.wsec;
  const psec = Object.fromEntries(ATL.ps.map(n => [n[0], n[3]])), out = {};
  for (const yy of Object.keys(ATL.share)) {
    const c = ATL.cpy[yy]; if (!c) continue;
    const col = {}; for (const k in c) if (/^\d{4}$/.test(k)) { const s = psec[k] ?? P4[k]?.sec ?? '10'; col[s] = (col[s] || 0) + (c[k][0] || 0); }
    out[yy] = {}; for (const s in ATL.share[yy]) if (ATL.share[yy][s] > 0 && col[s] > 0) out[yy][s] = col[s] / ATL.share[yy][s];
  }
  return ATL.wsec = out;
}
function drawShare() {
  const dp = S.dpto !== 'all';
  if (!ensure(ATL && (!dp || series), () => Promise.all([loadAtlas(), seriesP]))) return;
  let ys, val;
  if (!dp) {
    ys = Object.keys(ATL.share).map(Number).sort((a, b) => a - b);
    val = (yy, s) => ATL.share[yy]?.[s.id] ?? null;
  } else {
    const ws = worldBySector(), d = +S.dpto, x = {};
    ys = years.filter(yy => (M.lastMonth[yy] ?? 12) >= 12 && ws[yy]);
    for (const r of series.rows) if (DM[r[1]] === d && ws[r[0]]) { const k = r[0] + '|' + r[3]; x[k] = (x[k] || 0) + r[4]; }
    val = (yy, s) => s.id === '10' || !ws[yy]?.[s.id] ? null : (x[yy + '|' + s.id] || 0) / ws[yy][s.id];
  }
  const y0 = ys[0], y1 = ys.at(-1);
  const secs = M.sectores.filter(s => !S.hidden.has('s' + s.id) && ys.some(yy => val(yy, s) > 0));
  const log = S.sscale === 'log';
  const W = cv.clientWidth, H = cv.clientHeight, narrow = W < 640, mg = {l: narrow ? 52 : 66, r: narrow ? 64 : 250, t: 18, b: 34};
  const x = d3.scaleLinear().domain([y0, y1]).range([mg.l, W - mg.r]);
  const all = secs.flatMap(s => ys.map(yy => val(yy, s))).filter(v => v > 0);
  const vmax = d3.max(all) || .01, vmin = d3.min(all) || vmax / 100;
  const y = log ? d3.scaleLog().domain([vmin * .8, vmax * 1.2]).range([H - mg.b, mg.t]).clamp(true) : d3.scaleLinear().domain([0, vmax]).nice().range([H - mg.b, mg.t]);
  const tk = log ? y.ticks().filter(t => { const m = t / 10 ** Math.floor(Math.log10(t) + 1e-9); return Math.abs(m - 1) < 1e-6 || Math.abs(m - 2) < 1e-6 || Math.abs(m - 5) < 1e-6; }) : y.ticks(5);
  const pf = v => pct(v, v < 1e-4 ? 4 : v < 1e-3 ? 3 : 2), Y = v => y(log ? Math.max(v, vmin * .8) : v);
  const line = d3.line().defined(p => p[1] != null && (!log || p[1] > 0)).x(p => x(p[0])).y(p => Y(p[1]));
  let h = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Participación en el mercado mundial" style="color:var(--ink)">` + yAxis(y, mg.l, W - mg.r, pf, tk);
  const step = Math.ceil(ys.length / Math.max(2, Math.floor((W - mg.l - mg.r) / 48)));
  h += ys.filter((yy, i) => (i % step === 0 && y1 - yy >= step) || yy === y1).map(yy => `<g class="ax"><text x="${x(yy)}" y="${H - mg.b + 18}" text-anchor="middle">${yy}</text></g>`).join('');
  h += `<line class="vline" y1="${mg.t}" y2="${H - mg.b}" opacity="0"/>`;
  secs.forEach(s => { h += `<path class="sl" data-s="${s.id}" d="${line(ys.map(yy => [yy, val(yy, s)]))}" stroke="${s.color}"/>`; });
  // etiquetas al final de cada línea, sin superponerse y sin salirse del área del gráfico
  const labs = secs.filter(s => val(y1, s) > 0).map(s => ({s, p: Y(val(y1, s)), y: Y(val(y1, s))})).sort((a, b) => a.y - b.y), gap = 16, bot = H - mg.b + 4;
  labs.forEach((l, i) => l.y = Math.max(l.y, i ? labs[i - 1].y + gap : mg.t + 4));
  if (labs.length && labs.at(-1).y > bot) { labs.at(-1).y = bot; for (let i = labs.length - 2; i >= 0; i--) labs[i].y = Math.min(labs[i].y, labs[i + 1].y - gap); }
  labs.forEach(l => { h += `<g class="sl-l" data-s="${l.s.id}"><circle cx="${x(y1)}" cy="${l.p}" r="4" fill="${l.s.color}"/><path d="M${x(y1) + 5},${l.p}L${x(y1) + 14},${l.y}" stroke="${l.s.color}" fill="none"/><text class="lbl" x="${x(y1) + 18}" y="${l.y + 4}" fill="currentColor">${narrow ? '' : esc(l.s.n) + ' '}<tspan font-weight="700">${esc(pf(val(y1, l.s)))}</tspan></text></g>`; });
  h += `<g class="hov"></g></svg>`;
  cv.innerHTML = h + note((dp ? `Exportaciones de ${esc(nameDpto())} (DANE, microdatos) como porcentaje de las exportaciones mundiales de cada sector. Las exportaciones mundiales por sector se obtienen del Atlas de Complejidad Económica (Harvard Growth Lab, HS92). Se excluye «Otros», que el Atlas y el DANE clasifican distinto. Solo años completos.`
    : 'Participación de Colombia en las exportaciones mundiales de cada sector. Fuente: Atlas de Complejidad Económica (Harvard Growth Lab), HS92, comercio espejo. Excluye servicios.') + ' Pase el cursor sobre una línea para resaltarla; la escala logarítmica separa los sectores pequeños.');
  $('title').innerHTML = `¿Qué participación tiene ${B(nameDpto())} en el mercado mundial, ${B(y0)}–${B(y1)}?`;
  const best = secs.slice().sort((a, b) => (val(y1, b) ?? 0) - (val(y1, a) ?? 0))[0];
  const dpp = best && val(y0, best) != null ? (val(y1, best) - val(y0, best)) * 100 : null;
  setK([`Mayor participación ${y1}`, best ? `${pf(val(y1, best))}` : '—'], [best ? `${best.n}: cambio desde ${y0}` : '—', dpp == null ? '—' : (dpp > 0 ? '+' : '') + dpp.toLocaleString('es-CO', {maximumFractionDigits: dp ? 4 : 2}) + ' pp', dpp > 0 ? 'up' : 'dn'], ['Años', ys.length]);
  secLegend();
  const svg = cv.querySelector('svg'), hov = svg.querySelector('.hov');
  const focus = id => { svg.classList.toggle('focus', id != null); svg.querySelectorAll('[data-s]').forEach(el => el.classList.toggle('on', el.dataset.s === id)); };
  cvHover = e => {
    const r = cv.getBoundingClientRect(), mx = (e.clientX - r.left) * W / r.width, my = (e.clientY - r.top) * H / r.height;
    const yy = Math.max(y0, Math.min(y1, Math.round(x.invert(mx)))), vl = svg.querySelector('.vline');
    vl.setAttribute('x1', x(yy)); vl.setAttribute('x2', x(yy)); vl.setAttribute('opacity', 1);
    const rows = secs.map(s => [s, val(yy, s)]).filter(p => p[1] != null).sort((a, b) => b[1] - a[1]);
    // la línea más cercana al cursor (o la etiqueta bajo el cursor) queda resaltada
    const lab = e.target.closest('.sl-l'); let near = lab ? lab.dataset.s : null;
    if (!near && mx <= x(y1) + 4) { let bd = 28; for (const [s, v] of rows) { const dd = Math.abs(Y(v) - my); if (dd < bd) { bd = dd; near = s.id; } } }
    focus(near);
    hov.innerHTML = rows.map(([s, v]) => `<circle cx="${x(yy)}" cy="${Y(v)}" r="${s.id === near ? 5 : 3.5}" fill="${s.color}" stroke="var(--card)" stroke-width="1.5"/>`).join('');
    tip.innerHTML = `<h3>${yy}</h3><dl>${rows.map(([s, v]) => `<dt${s.id === near ? ' class="on"' : ''}><span class="sw" style="display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:6px;background:${s.color}"></span>${esc(s.n)}</dt><dd${s.id === near ? ' class="on"' : ''}>${pf(v)}</dd>`).join('')}</dl>`;
    placeTip(e);
  };
  cv.onmouseleave = () => { focus(null); hov.innerHTML = ''; };
  cvClick = null;
}

// ---------- espacio de productos ----------
let psT = d3.zoomIdentity, psSel = null;
function atlasYear() { const ys = ATL.years; return ys.includes(S.year) ? S.year : S.year > ys.at(-1) ? ys.at(-1) : ys[0]; }
function rcaModel() {
  // Colombia: datos del Atlas cuando existen. Departamentos o años sin Atlas: VCR con microdatos DANE,
  // VCR = (x_dp / X_d) / (w_p / W), con el comercio mundial por producto del Atlas.
  if (S.dpto === 'all' && ATL.cpy[S.year]) { const c = ATL.cpy[S.year]; return {rca: k => c[k]?.[1] ?? 0, x: k => c[k]?.[0] ?? 0, src: `Atlas (comercio espejo), ${S.year}`}; }
  const mc = monthCap(cur.y), d = S.dpto === 'all' ? -1 : +S.dpto, xm = new Map(); let X = 0;
  for (const r of cur.rows) if (r[0] <= mc && (d < 0 || DM[r[1]] === d)) { const p = SUB[r[3]].p4; xm.set(p, (xm.get(p) || 0) + r[4]); X += r[4]; }
  let Wt = 0; for (const k in ATL.world) if (/^\d{4}$/.test(k)) Wt += ATL.world[k][0];  // solo bienes: el Atlas también trae servicios
  return {rca: k => X > 0 && ATL.world[k]?.[0] > 0 ? (xm.get(k) || 0) / X / (ATL.world[k][0] / Wt) : 0, x: k => xm.get(k) || 0,
    src: `DANE (microdatos ${periodLabel(cur.y)}) frente al comercio mundial ${ATL.worldYear} del Atlas`};
}
const pname = k => P4[k]?.s ?? P4[k]?.n ?? 'Partida ' + k;
function drawPS() {
  if (!ensure(ATL, loadAtlas)) return;
  const W = cv.clientWidth, H = cv.clientHeight, pad = 24, N = ATL.ps, md = rcaModel();
  const xs = d3.extent(N, n => n[1]), ys = d3.extent(N, n => n[2]);
  const k0 = Math.min((W - 2 * pad) / (xs[1] - xs[0]), (H - 2 * pad) / (ys[1] - ys[0]));
  const ox = (W - k0 * (xs[1] - xs[0])) / 2, oy = (H - k0 * (ys[1] - ys[0])) / 2;
  const px = n => ox + (n[1] - xs[0]) * k0, py = n => H - oy - (n[2] - ys[0]) * k0;
  const seg = (a, b) => `M${px(N[a]).toFixed(1)},${py(N[a]).toFixed(1)}L${px(N[b]).toFixed(1)},${py(N[b]).toFixed(1)}`;
  const wmax = d3.max(N, n => ATL.world[n[0]]?.[0] || 0) || 1, q = S.find.trim().toLowerCase();
  let ed = '', hl = '', nd = '', nR = 0, xR = 0, xT = 0;
  const nb = psSel != null ? new Set() : null;
  for (const [a, b] of ATL.edges) {
    ed += seg(a, b);
    if (nb && (a === psSel || b === psSel)) { hl += seg(a, b); nb.add(a === psSel ? b : a); }
  }
  N.forEach((n, i) => {
    const r = md.rca(n[0]), on = r >= 1 && !S.hidden.has('s' + n[3]), xv = md.x(n[0]);
    xT += xv; if (r >= 1) { nR++; xR += xv; }
    const hit = q && (pname(n[0]).toLowerCase().includes(q) || n[0].startsWith(q));
    const dim = (q && !hit) || (nb && i !== psSel && !nb.has(i));
    nd += `<circle class="node${dim ? ' dim' : ''}${hit || i === psSel ? ' hit' : ''}" data-i="${i}" cx="${px(n).toFixed(1)}" cy="${py(n).toFixed(1)}" r="${(2.2 + 7 * Math.sqrt((ATL.world[n[0]]?.[0] || 0) / wmax)).toFixed(1)}" fill="${on ? SEC[n[3]]?.color ?? '#B6B6B7' : PS_GRAY}"/>`;
  });
  cv.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Espacio de productos"><g id="psg" transform="${psT}"><path class="edge" d="${ed}"/>${hl ? `<path class="edge hl" d="${hl}"/>` : ''}${nd}</g></svg>`
    + `<div class="ctr"><button data-z="in" aria-label="Acercar">+</button><button data-z="out" aria-label="Alejar">−</button><button data-z="0" aria-label="Restablecer zoom">⟲</button></div>`
    + note(`Color: productos con ventaja comparativa revelada (VCR ≥ 1); gris: sin VCR. Tamaño: comercio mundial. Fuente: ${esc(md.src)}. Red y ubicación: Atlas de Complejidad Económica.`);
  const svg = d3.select(cv.querySelector('svg')), zm = d3.zoom().scaleExtent([1, 12]).on('zoom', ev => { psT = ev.transform; cv.querySelector('#psg').setAttribute('transform', psT); });
  svg.call(zm).call(zm.transform, psT).on('dblclick.zoom', null);
  cv.querySelector('.ctr').onclick = e => { e.stopPropagation(); const b = e.target.closest('button'); if (!b) return; b.dataset.z === '0' ? svg.transition().call(zm.transform, d3.zoomIdentity) : svg.transition().call(zm.scaleBy, b.dataset.z === 'in' ? 1.6 : 1 / 1.6); };
  $('title').innerHTML = `¿En qué productos tiene ${B(nameDpto())} ventaja comparativa en ${B(periodLabel(S.year))}?`;
  setK(['Productos con VCR ≥ 1', num(nR)], ['Peso en sus exportaciones', xT > 0 ? pct(xR / xT) : '—'], ['Productos en la red', num(N.length)]);
  secLegend(`<div class="ramp"><i style="display:inline-block;width:14px;height:14px;border-radius:50%;background:${PS_GRAY}"></i>Sin ventaja comparativa</div>`);
  cvHover = e => {
    const el = e.target.closest('circle[data-i]'); if (!el) return (tip.hidden = true);
    const n = N[+el.dataset.i], r = md.rca(n[0]), pci = ATL.world[n[0]]?.[1] ?? P4[n[0]]?.pci;
    tip.innerHTML = tipHTML(pname(n[0]), 'Partida ' + n[0] + ' · ' + (SEC[n[3]]?.n ?? ''), [['VCR', r ? r.toLocaleString('es-CO', {maximumFractionDigits: 2}) : '0', r >= 1 ? 'up' : ''], ['Exportaciones', fmt(md.x(n[0]))], ['Complejidad (PCI)', pci == null ? '—' : pci.toFixed(2)], ['Comercio mundial', fmt(ATL.world[n[0]]?.[0])]], '<div class="top3">Clic: resaltar productos conectados</div>');
    placeTip(e);
  };
  cvClick = e => { if (e.target.closest('.ctr')) return; const el = e.target.closest('circle[data-i]'); const i = el ? +el.dataset.i : null; psSel = i === psSel ? null : i; drawPS(); };
}

// ---------- oportunidades de crecimiento: distancia vs. complejidad ----------
function oppModel() {
  // Colombia: indicadores del Atlas. Departamento: VCR con microdatos DANE; la distancia y la ganancia de oportunidad se
  // aproximan con la cercanía en el mapa del espacio de productos del Atlas (núcleo gaussiano K): distancia_p = Σ_q K_pq (1 − M_q) / Σ_q K_pq,
  // ganancia_p = Σ_q [K_pq / Σ_r K_qr] (1 − M_q) PCI_q. Para Colombia, estas aproximaciones se correlacionan 0,78 y 0,83 con las del Atlas.
  if (S.dpto === 'all') {
    const ay = atlasYear(), c = ATL.cpy[ay];
    return {lbl: String(ay), kLbl: 'Año de referencia (Atlas)', who: 'Colombia', keys: Object.keys(c), rca: k => c[k][1], dist: k => c[k][2], cog: k => c[k][3],
      src: `Productos en los que Colombia aún no tiene ventaja comparativa (VCR < 1), ${ay}. Tamaño: comercio mundial. Fuente: Atlas de Complejidad Económica (Harvard Growth Lab), HS92. Total nacional.`};
  }
  const md = rcaModel(), N = ATL.ps, n = N.length;
  if (!ATL.ker) {
    const ker = bw => { const K = Array.from({length: n}, () => new Float64Array(n)), s = new Float64Array(n);
      for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) { const dx = N[a][1] - N[b][1], dy = N[a][2] - N[b][2], v = Math.exp(-(dx * dx + dy * dy) / (2 * bw * bw)); K[a][b] = K[b][a] = v; s[a] += v; s[b] += v; }
      return {K, s}; };
    ATL.ker = {d: ker(1.5), g: ker(0.7)};
  }
  const off = N.map(x => md.rca(x[0]) < 1), pc = N.map(x => ATL.world[x[0]]?.[1] ?? null), {d: kd, g: kg} = ATL.ker;
  const di = {}, cg = {};
  for (let a = 0; a < n; a++) {
    let dd = 0, g = 0; const Kd = kd.K[a], Kg = kg.K[a];
    for (let b = 0; b < n; b++) if (off[b]) { dd += Kd[b]; if (pc[b] != null) g += Kg[b] / kg.s[b] * pc[b]; }
    di[N[a][0]] = dd / kd.s[a]; cg[N[a][0]] = g;
  }
  return {lbl: periodLabel(cur.y), kLbl: 'Año de los datos', who: nameDpto(), keys: Object.keys(di), rca: k => md.rca(k), dist: k => di[k], cog: k => cg[k],
    src: `Productos del espacio de productos en los que ${esc(nameDpto())} aún no tiene ventaja comparativa (VCR < 1), ${periodLabel(cur.y)}. VCR con microdatos DANE frente al comercio mundial ${ATL.worldYear}. Distancia y ganancia de oportunidad aproximadas con la cercanía de los productos en el espacio de productos del Atlas de Complejidad Económica (Harvard Growth Lab). Tamaño: comercio mundial.`};
}
function drawOpp() {
  if (!ensure(ATL, loadAtlas)) return;
  const om = oppModel(), q = S.find.trim().toLowerCase();
  const psec = Object.fromEntries(ATL.ps.map(n => [n[0], n[3]]));
  const secOf = k => psec[k] ?? P4[k]?.sec ?? '10';
  const yv = k => S.oy === 'pci' ? (ATL.world[k]?.[1] ?? null) : om.cog(k);
  const pts = om.keys.filter(k => om.rca(k) != null && om.rca(k) < 1 && om.dist(k) != null && yv(k) != null)
    .map(k => ({k, d: om.dist(k), y: yv(k), pci: ATL.world[k]?.[1], cog: om.cog(k), w: ATL.world[k]?.[0] || 0, s: secOf(k)}))
    .filter(p => !S.hidden.has('s' + p.s)).sort((a, b) => b.w - a.w);
  if (!pts.length) { cv.innerHTML = '<div class="loading">Sin datos.</div>'; cvHover = cvClick = null; return; }
  const W = cv.clientWidth, H = cv.clientHeight, mg = {l: 64, r: 20, t: 18, b: 52};
  const x = d3.scaleLinear().domain(d3.extent(pts, p => p.d)).nice().range([mg.l, W - mg.r]);
  const y = d3.scaleLinear().domain(d3.extent(pts, p => p.y)).nice().range([H - mg.b, mg.t]);
  const wmax = d3.max(pts, p => p.w) || 1;
  let h = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Oportunidades de crecimiento">` + yAxis(y, mg.l, W - mg.r, v => v.toLocaleString('es-CO', {maximumFractionDigits: 1}));
  h += x.ticks(6).map(t => `<g class="ax"><text x="${x(t)}" y="${H - mg.b + 18}" text-anchor="middle">${t.toLocaleString('es-CO')}</text></g>`).join('');
  h += `<text class="atitle" x="${(mg.l + W - mg.r) / 2}" y="${H - 8}" text-anchor="middle">Distancia → (más lejos de las capacidades actuales)</text>`;
  h += `<text class="atitle" transform="translate(16 ${(mg.t + H - mg.b) / 2}) rotate(-90)" text-anchor="middle">${S.oy === 'pci' ? 'Complejidad del producto (PCI) →' : 'Ganancia de oportunidad (COG) →'}</text>`;
  pts.forEach((p, i) => { const hit = q && (pname(p.k).toLowerCase().includes(q) || p.k.startsWith(q));
    h += `<circle class="node${q && !hit ? ' dim' : ''}${hit ? ' hit' : ''}" data-i="${i}" cx="${x(p.d).toFixed(1)}" cy="${y(p.y).toFixed(1)}" r="${(2.5 + 9 * Math.sqrt(p.w / wmax)).toFixed(1)}" fill="${SEC[p.s]?.color ?? '#B6B6B7'}" fill-opacity=".8"/>`; });
  cv.innerHTML = h + '</svg>' + note(om.src);
  $('title').innerHTML = `¿Qué oportunidades de diversificación tiene ${B(om.who)} en ${B(om.lbl)}?`;
  const nR = om.keys.filter(k => om.rca(k) >= 1).length;
  // ranking balanceado: cercanía, complejidad y ganancia de oportunidad (puntajes z)
  const z = f => { const v = pts.map(f), m = d3.mean(v), sd = d3.deviation(v) || 1; return p => (f(p) - m) / sd; };
  const zd = z(p => -p.d), zp = z(p => p.pci ?? 0), zc = z(p => p.cog ?? 0);
  const best = pts.filter(p => p.pci != null).map(p => ({...p, sc: .5 * zd(p) + .25 * zp(p) + .25 * zc(p)})).sort((a, b) => b.sc - a.sc).slice(0, 15);
  setK(['Productos candidatos', num(pts.length)], [om.kLbl, om.lbl], ['Productos con VCR ≥ 1', num(nR)]);
  secLegend();
  $('r-title').textContent = 'Oportunidades con mejor balance (50% cercanía, 25% complejidad, 25% ganancia)';
  $('rank').tHead.innerHTML = '<tr><th>#</th><th>Producto</th><th class="n">Distancia</th><th class="n">PCI</th><th class="n">COG</th></tr>';
  $('rank').tBodies[0].innerHTML = best.map((p, i) => `<tr><td class="n">${i + 1}</td><td><span class="sw" style="background:${SEC[p.s]?.color}"></span>${esc(pname(p.k))} <small>${p.k}</small></td><td class="n">${p.d.toFixed(3)}</td><td class="n">${p.pci?.toFixed(2) ?? '—'}</td><td class="n">${p.cog?.toFixed(2) ?? '—'}</td></tr>`).join('');
  cvHover = e => {
    const el = e.target.closest('circle[data-i]'); if (!el) return (tip.hidden = true);
    const p = pts[+el.dataset.i];
    tip.innerHTML = tipHTML(pname(p.k), 'Partida ' + p.k + ' · ' + (SEC[p.s]?.n ?? ''), [['Distancia', p.d.toFixed(3)], ['Complejidad (PCI)', p.pci?.toFixed(2) ?? '—'], ['Ganancia de oportunidad', p.cog?.toFixed(2) ?? '—'], [`VCR de ${om.who}`, om.rca(p.k).toFixed(2)], ['Comercio mundial', fmt(p.w)]]);
    placeTip(e);
  };
  cvClick = null;
}
const closeRail = () => { $('rail').classList.remove('open'); $('menu').setAttribute('aria-expanded', 'false'); };
on('rail', 'click', e => {
  if (e.target.closest('#menu')) { const o = $('rail').classList.toggle('open'); $('menu').setAttribute('aria-expanded', o); return; }
  const b = e.target.closest('.ri'); if (!b) return;
  S.chart = b.dataset.chart; if (S.chart === 'geo' && S.view === 'prod') S.view = 'dpto';
  S.zoom = null; S.hidden.clear(); psSel = null; closeRail(); tip.hidden = true; render();
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeRail(); });
document.addEventListener('click', e => { if (!e.target.closest('#rail')) closeRail(); });
on('cbar', 'click', e => { const b = e.target.closest('button'); if (!b) return; S[b.dataset.k] = b.dataset.v; syncControls(); redraw(); });

// ---------- arranque ----------
(async () => {
  try {
    const anxP = getJSON('data/anexos.json').catch(() => null);
    M = await getJSON('data/meta.json', 'Cargando catálogo');
    years = M.years; maxY = years[years.length - 1];
    SEC = Object.fromEntries(M.sectores.map(s => [s.id, s]));
    CAP = Object.fromEntries(M.capitulos.map(c => [c.c, c]));
    P4 = Object.fromEntries(M.partidas.map(p => [p.c, p]));
    SUB = M.subpartidas.map(s => ({c: s.c, p4: s.c.slice(0, 4), cap: s.c.slice(0, 2), sec: P4[s.c.slice(0, 4)]?.sec ?? '10'}));
    SUBI = Object.fromEntries(M.subpartidas.map((s, i) => [s.c, i]));
    DM = M.dptos.map(d => M.dptos.findIndex(x => x.n === d.n && x.r === d.r));
    PIDX = new Map(M.paises.map((p, i) => [p.id, i])); DIDX = new Map(M.dptos.map((d, i) => [d.id, i])); RANK_H = $('rank').tHead.innerHTML;
    $('src').textContent = M.demo || M.fuente; if (M.demo) $('foot-src').textContent = 'Datos de prueba (Atlas, Harvard Growth Lab). Fuente final: DANE, EXPO.';
    YALL = years.slice();
    const anx = await anxP; if (anx) setupAnexos(anx);
    readURL();
    if (!['treemap', 'geo', 'time', 'share', 'ps', 'opp'].includes(S.chart)) S.chart = 'treemap';
    if (S.chart === 'geo' && S.view === 'prod') S.view = 'dpto';
    if (!YALL.includes(S.year)) S.year = M.lastMonth[maxY] < 12 && years.length > 1 ? years[years.length - 2] : maxY;
    fillSelects();
    seriesP = getJSON('data/series.json').then(s => { series = s; return s; });
    seriesP.catch(() => {});
    await render();
  } catch (e) { $('title').textContent = 'No se pudieron cargar los datos'; $('msg').textContent = e.message; }
})();
}
