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
const S = {view: 'prod', dpto: 'all', dest: 'all', prod: 'all', year: null, detail: 'p4', color: 'cat', period: 'full', zoom: null, hidden: new Set(), find: ''};
let M, SUB, P4, CAP, SEC, years, maxY, series = null;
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
  return r => r[0] <= mc && (d < 0 || r[1] === d) && (!destSet || destSet.has(r[2])) && (!prodF || prodF(r[3]));
}
// clave jerárquica [grupo, (intermedio), hoja] según la vista
function pathOf(r) {
  if (S.view === 'dest') { const p = M.paises[r[2]]; return [p.cont, 'x' + r[2]]; }
  if (S.view === 'dpto') { const d = M.dptos[r[1]]; return [d.r, 'd' + r[1]]; }
  const s = SUB[r[3]];
  if (S.detail === 'sec') return ['s' + s.sec];
  if (S.detail === 'cap') return ['s' + s.sec, 'c' + s.cap];
  if (S.detail === 'p6') return ['s' + s.sec, 'p' + s.p4, 'u' + s.c];
  return ['s' + s.sec, 'p' + s.p4];
}
function info(key) {
  const t = key[0], v = key.slice(1);
  if (t === 's') { const s = SEC[v]; return {name: s.n, short: s.n, code: 'Sector', color: s.color, grp: v}; }
  if (t === 'c') { const c = CAP[v]; return {name: c.n, short: c.n, code: 'Capítulo ' + v, sec: c.sec}; }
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
    tm.innerHTML = '<div class="empty">No hay exportaciones registradas con estos filtros.</div>';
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
}

// ---------- tooltip (sin re-render: se escribe directo al DOM) ----------
const topCache = new Map();
function topBreakdown(L) {
  const k = cur.y + '|' + L.id + '|' + JSON.stringify([S.view, S.dpto, S.dest, S.prod, S.period, S.detail]);
  if (topCache.has(k)) return topCache.get(k);
  const pass = makePass(cur.y), id = L.id, other = S.view === 'dest' ? 3 : 2;
  const m = new Map();
  for (const r of cur.rows) { if (!pass(r) || pathOf(r).join('|') !== id) continue; const j = other === 2 ? r[2] : r[3]; m.set(j, (m.get(j) || 0) + r[4]); }
  const t = [...m].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([j, v]) => (other === 2 ? M.paises[j].n : (P4[SUB[j].p4]?.s ?? SUB[j].c)) + ' ' + pct(v / L.value, 0));
  const out = (other === 2 ? 'Destinos: ' : 'Productos: ') + t.join(' · ');
  topCache.set(k, out); return out;
}
tm.addEventListener('mousemove', e => {
  const el = e.target.closest('.nd'); if (!el) { tip.hidden = true; return; }
  const d = leaves[+el.dataset.i], L = d.data, inf = info(L.key), g = growth(L);
  const kgline = S.view === 'prod' && L.kg > 0 ? `<dt>Kilos netos</dt><dd>${num(L.kg)}</dd><dt>US$/kg</dt><dd>${(L.value / L.kg).toLocaleString('es-CO', {maximumFractionDigits: 2})}</dd>` : '';
  const pciline = inf.pci != null ? `<dt>Complejidad (PCI)</dt><dd>${inf.pci.toFixed(2)}</dd>` : '';
  tip.innerHTML = `<h3>${esc(inf.name)}</h3><div class="cd">${esc(inf.code)}</div><dl><dt>Valor FOB</dt><dd>${fmt(L.value)}</dd><dt>Participación</dt><dd>${pct(L.value / layoutRoot.value)}</dd><dt>Variación anual</dt><dd class="${g > 0 ? 'up' : g < 0 ? 'dn' : ''}">${gro(g)}</dd>${kgline}${pciline}</dl>` + (S.view === 'dpto' ? '' : `<div class="top3">${esc(topBreakdown(L))}</div>`);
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
  const anc = d.ancestors().reverse(); // [raíz actual, …, hoja]
  for (let i = 1; i < anc.length - 1; i++) if (anc[i - 1].children.length > 1) { S.zoom = anc[i].data.id; tip.hidden = true; return render(); }
  // ya en el nivel más bajo: saltar a la vista complementaria con el ítem como filtro
  const k = d.data.key, t = k[0], v = k.slice(1);
  if (t === 'p' || t === 'c' || t === 'u' || t === 's') { S.prod = t + ':' + v; S.view = 'dest'; }
  else if (t === 'x') { S.dest = v; S.view = 'prod'; }
  else if (t === 'd') { S.dpto = v; S.view = 'prod'; }
  S.zoom = null; S.hidden.clear(); tip.hidden = true; syncControls(); render();
});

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
    $('legend').innerHTML = groups.filter(g => present.has(g)).map(g => `<button data-g="${esc(g)}" class="${S.hidden.has(g) ? 'off' : ''}" title="Clic: ocultar/mostrar · doble clic: aislar"><i style="background:${groupColor(g)}"></i>${esc(groupName(g))}</button>`).join('');
  } else {
    const lo = S.color === 'pci' ? 'Baja complejidad' : '−60% o menos', hi = S.color === 'pci' ? 'Alta complejidad' : '+60% o más';
    $('legend').innerHTML = `<div class="ramp">${lo}<span class="bar" style="background:linear-gradient(90deg,${[0, .25, .5, .75, 1].map(RAMP).join(',')})"></span>${hi}<span>· gris: sin dato</span></div>`;
  }
  // tabla
  const rows = leaves.slice().sort((a, b) => b.value - a.value);
  $('rank').tBodies[0].innerHTML = rows.slice(0, 15).map((d, i) => { const inf = info(d.data.key), g2 = growth(d.data);
    return `<tr><td class="n">${i + 1}</td><td><span class="sw" style="background:${nodeColor(d)}"></span>${esc(inf.short)}</td><td class="n">${fmt(d.value)}</td><td class="n">${pct(d.value / total)}</td><td class="n ${g2 > 0 ? 'up' : g2 < 0 ? 'dn' : ''}">${gro(g2)}</td></tr>`; }).join('');
  $('find-list').innerHTML = rows.slice(0, 400).map(d => `<option value="${esc(info(d.data.key).short)}">`).join('');
  drawSeries();
}
function drawSeries() {
  if (!series) return;
  const d = S.dpto === 'all' ? -1 : +S.dpto;
  let dset = null;
  if (S.dest.startsWith('c:')) dset = new Set(M.paises.map((p, i) => p.cont === S.dest.slice(2) ? i : -1));
  else if (S.dest !== 'all') dset = new Set([+S.dest]);
  const sec = S.prod === 'all' ? null : S.prod[0] === 's' ? S.prod.slice(2) : (S.prod[0] === 'p' ? P4[S.prod.slice(2)]?.sec : S.prod[0] === 'c' ? CAP[S.prod.slice(2)]?.sec : P4[S.prod.slice(2, 6)]?.sec);
  const tot = new Map(years.map(y => [y, 0]));
  for (const r of series.rows) if ((d < 0 || r[1] === d) && (!dset || dset.has(r[2])) && (!sec || r[3] === sec)) tot.set(r[0], tot.get(r[0]) + r[4]);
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
  const byReg = d3.group(M.dptos.map((d, i) => ({...d, i})), d => d.r);
  $('f-dpto').innerHTML = opt('all', 'Todo el país') + [...byReg].map(([r, ds]) => `<optgroup label="${esc(r)}">${ds.sort((a, b) => a.n.localeCompare(b.n)).map(d => opt(d.i, d.n)).join('')}</optgroup>`).join('');
  const conts = [...new Set(M.paises.map(p => p.cont))].sort();
  $('f-dest').innerHTML = opt('all', 'Todo el mundo') + `<optgroup label="Regiones">${conts.map(c => opt('c:' + c, c)).join('')}</optgroup><optgroup label="Países">${M.paises.map((p, i) => ({p, i})).sort((a, b) => a.p.n.localeCompare(b.p.n)).map(({p, i}) => opt(i, p.n)).join('')}</optgroup>`;
  $('f-prod').innerHTML = opt('all', 'Todos los productos') + `<optgroup label="Sectores">${M.sectores.map(s => opt('s:' + s.id, s.n)).join('')}</optgroup><optgroup label="Capítulos">${M.capitulos.map(c => opt('c:' + c.c, c.c + ' ' + c.n.slice(0, 60))).join('')}</optgroup><optgroup label="Partidas">${M.partidas.map(p => opt('p:' + p.c, p.c + ' ' + p.s)).join('')}</optgroup>`;
  $('f-year').innerHTML = years.slice().reverse().map(y => opt(y, M.lastMonth[y] < 12 ? `${y} (ene–${MES[M.lastMonth[y]]})` : y)).join('');
}
function syncControls() {
  const fp = $('f-prod');
  fp.querySelector('option[data-tmp]')?.remove();
  if (S.prod !== 'all' && ![...fp.options].some(o => o.value === S.prod)) {
    const o = new Option(S.prod.slice(2) + ' ' + nameProd(), S.prod); o.dataset.tmp = '1'; fp.add(o, 1);
  }
  $('f-dpto').value = S.dpto; $('f-dest').value = S.dest; fp.value = S.prod; $('f-year').value = S.year;
  document.querySelectorAll('.views button').forEach(b => b.setAttribute('aria-selected', b.dataset.view === S.view));
  for (const [id, key] of [['f-detail', 'detail'], ['f-color', 'color'], ['f-period', 'period']])
    $(id).querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === S[key]));
  $('detail-box').hidden = S.view !== 'prod';
  $('c-pci').disabled = S.view !== 'prod';
  if (S.view !== 'prod' && S.color === 'pci') S.color = 'cat';
  $('p-ytd').disabled = M.lastMonth[maxY] >= 12;
  try { const u = new URLSearchParams({view: S.view, dpto: S.dpto, dest: S.dest, prod: S.prod, year: S.year, detail: S.detail, color: S.color, period: S.period}); history.replaceState(null, '', '?' + u); } catch (e) {}
}
function readURL() {
  try { const u = new URLSearchParams(location.search); for (const k of ['view', 'dpto', 'dest', 'prod', 'detail', 'color', 'period']) if (u.get(k)) S[k] = u.get(k); if (u.get('year')) S.year = +u.get('year'); } catch (e) {}
}
let token = 0;
async function render() {
  const my = ++token;
  syncControls();
  try {
    const res = await compute();
    if (my !== token) return;
    cur = res; topCache.clear(); draw();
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
on('play', 'click', async () => {
  const b = $('play');
  if (playT) { clearInterval(playT); playT = null; b.setAttribute('aria-pressed', 'false'); b.textContent = '▶'; return; }
  b.setAttribute('aria-pressed', 'true'); b.textContent = '❚❚';
  if (S.year === maxY) S.year = years[0];
  await render();
  playT = setInterval(() => { const i = years.indexOf(S.year); if (i >= years.length - 1) return b.click(); S.year = years[i + 1]; render(); }, 1800);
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
const ro = new ResizeObserver(() => draw()); ro.observe(tm);

// ---------- arranque ----------
(async () => {
  try {
    M = await getJSON('data/meta.json', 'Cargando catálogo');
    years = M.years; maxY = years[years.length - 1];
    SEC = Object.fromEntries(M.sectores.map(s => [s.id, s]));
    CAP = Object.fromEntries(M.capitulos.map(c => [c.c, c]));
    P4 = Object.fromEntries(M.partidas.map(p => [p.c, p]));
    SUB = M.subpartidas.map(s => ({c: s.c, p4: s.c.slice(0, 4), cap: s.c.slice(0, 2), sec: P4[s.c.slice(0, 4)]?.sec ?? '10'}));
    SUBI = Object.fromEntries(M.subpartidas.map((s, i) => [s.c, i]));
    $('src').textContent = M.demo || M.fuente; if (M.demo) $('foot-src').textContent = 'Datos de prueba (Atlas, Harvard Growth Lab). Fuente final: DANE, EXPO.';
    readURL();
    if (!years.includes(S.year)) S.year = M.lastMonth[maxY] < 12 && years.length > 1 ? years[years.length - 2] : maxY;
    fillSelects();
    getJSON('data/series.json').then(s => { series = s; if (cur) drawSeries(); }).catch(() => {});
    await render();
  } catch (e) { $('title').textContent = 'No se pudieron cargar los datos'; $('msg').textContent = e.message; }
})();
}
