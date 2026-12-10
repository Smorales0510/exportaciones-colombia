{
'use strict';
// Perfiles departamentales: misma estructura que los perfiles de país del Atlas de Complejidad Económica
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const fmt = v => {
  if (v == null || !isFinite(v)) return '—';
  const a = Math.abs(v);
  if (a >= 1e9) return 'US$' + (v / 1e9).toLocaleString('es-CO', {maximumFractionDigits: 1}) + ' mil M';
  if (a >= 1e6) return 'US$' + (v / 1e6).toLocaleString('es-CO', {maximumFractionDigits: a >= 1e8 ? 0 : 1}) + ' M';
  if (a >= 1e3) return 'US$' + (v / 1e3).toLocaleString('es-CO', {maximumFractionDigits: 0}) + ' mil';
  return 'US$' + Math.round(v).toLocaleString('es-CO');
};
const pct = (v, d = 1) => v == null || !isFinite(v) ? '—' : v > 0 && v * 100 < 0.5 * 10 ** -d ? `<${(10 ** -d).toLocaleString('es-CO')}%` : (v * 100).toLocaleString('es-CO', {maximumFractionDigits: d}) + '%';
const dec = (v, d = 2) => v == null || !isFinite(v) ? '—' : v.toLocaleString('es-CO', {minimumFractionDigits: d, maximumFractionDigits: d});
const ord = n => n + '.º';
const num = v => Math.round(v).toLocaleString('es-CO');
const B = t => `<b>${esc(t)}</b>`;
const RAMP = d3.interpolateRgbBasis(['#b10b4f', '#d8735a', '#f4ece2', '#2476c5', '#02285e']);
const CONT_COL = {'Norteamérica':'#02285E','Centroamérica y Caribe':'#2476C5','Suramérica':'#FDDD00','Europa':'#715793','Asia':'#FA7303','África':'#E5A949','Oceanía':'#B10B4F','Otros':'#B6B6B7'};
const NODATA = '#d9d9d9', PS_GRAY = 'light-dark(#e1e1e1,#3c5162)';
const lum = hex => { const c = d3.rgb(hex); return (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255; };
const MIN_RANK = 50e6;  // exportación media mínima (US$/año, últimos 3 años) para entrar en los rankings

const GROUPS = [
  {k: 'est', t: 'Estructura económica', i: '<rect x="4" y="6" width="24" height="20" rx="1"/><path d="M14 6v20M14 16h14M21 16v10"/>'},
  {k: 'din', t: 'Dinámica de mercado', i: '<path d="M4 26V6M4 26h24"/><path d="M6 21l6-6 5 4 9-10"/><path d="M21 9h5v5"/>'},
  {k: 'estr', t: 'Espacio estratégico', i: '<circle cx="8" cy="22" r="3"/><circle cx="16" cy="10" r="3"/><circle cx="25" cy="20" r="3"/><path d="M10 20l4-7M18 12l5 6"/>'},
  {k: 'opp', t: 'Oportunidades de crecimiento', i: '<path d="M4 26V6M4 26h24"/><circle cx="10" cy="19" r="2"/><circle cx="15" cy="12" r="3"/><circle cx="22" cy="17" r="2"/><circle cx="25" cy="9" r="2"/>'},
];
const SECTIONS = [
  {k: 'intro', g: null, t: () => 'Introducción'},
  {k: 'canasta', g: 'est', t: () => `Canasta exportadora en ${P.last}`},
  {k: 'complejidad', g: 'est', t: () => `Complejidad exportadora en ${P.last}`},
  {k: 'crecimiento', g: 'est', t: () => `Dinámica de crecimiento, ${P.y5}–${P.last}`},
  {k: 'destinos', g: 'din', t: () => `Destinos de exportación en ${P.last}`},
  {k: 'participacion', g: 'din', t: () => 'Participación en las exportaciones nacionales'},
  {k: 'nuevos', g: 'din', t: () => 'Diversificación en nuevos productos'},
  {k: 'espacio', g: 'estr', t: () => 'Espacio de productos'},
  {k: 'estrategia', g: 'estr', t: () => 'Enfoque estratégico recomendado'},
  {k: 'oportunidades', g: 'opp', t: () => 'Oportunidades de crecimiento'},
  {k: 'tabla', g: 'opp', t: () => 'Tabla de productos'},
  {k: 'resumen', g: 'opp', t: () => 'Resumen'},
];
const APPROACH = {
  ligero: {t: 'Enfoque de toque ligero', c: '#2476C5', d: 'Tiene amplio espacio para diversificar a partir de lo que ya sabe hacer. La política puede apoyar a los sectores existentes para que se muevan hacia productos más complejos.', w: [.5, .5]},
  parsimonioso: {t: 'Política industrial parsimoniosa', c: '#D8735A', d: 'Tiene oportunidades cercanas pero una canasta poco compleja. Conviene resolver cuellos de botella puntuales de sectores relacionados con lo que ya exporta.', w: [.7, .3]},
  apuestas: {t: 'Apuestas estratégicas', c: '#715793', d: 'Tiene pocas oportunidades cercanas. Diversificar exige apuestas coordinadas en sectores más lejanos de sus capacidades actuales.', w: [.35, .65]},
  frontera: {t: 'Frontera tecnológica', c: '#E5A949', d: 'Ya exporta buena parte de los productos cercanos a sus capacidades. Crecer exige innovar y abrir productos nuevos en la frontera.', w: [.4, .6]},
};

let M, P, ATL, GEO, P4, SEC, D, S = {d: null, s: 'intro'};

// ---------- cálculos ----------
const I = () => P.years.length - 1;
const i5 = () => P.years.indexOf(P.y5);
const cagr = (a, b, n) => a > 0 && b > 0 ? (b / a) ** (1 / n) - 1 : null;
const avg3 = d => d.tot.slice(-3).reduce((a, b) => a + b, 0) / 3;
let RANKED = [], MED = {};
function prep() {
  P4 = Object.fromEntries(M.partidas.map(p => [p.c, p]));
  SEC = Object.fromEntries(M.sectores.map(s => [s.id, s]));
  const byTot = P.dptos.slice().sort((a, b) => b.tot[I()] - a.tot[I()]);
  byTot.forEach((d, i) => d.rkX = i + 1);
  RANKED = P.dptos.filter(d => avg3(d) >= MIN_RANK && d.eci != null);
  const rk = (key, f) => RANKED.slice().sort((a, b) => f(b) - f(a)).forEach((d, i) => d[key] = i + 1);
  rk('rkE', d => d.eci); rk('rkE0', d => d.eci0 ?? -9); rk('rkC', d => d.coi);
  for (const d of P.dptos) {
    d.g5 = cagr(d.tot[i5()], d.tot[I()], P.last - P.y5);
    const ex4 = i => d.tot[i] - (d.sec['4']?.[i] || 0);
    d.g5n = cagr(ex4(i5()), ex4(I()), P.last - P.y5);
  }
  rk('rkG', d => d.g5 ?? -9);
  MED.eci = d3.median(RANKED, d => d.eci); MED.coi = d3.median(RANKED, d => d.coi);
  MED.nnew = d3.median(RANKED, d => d.new.length);
  for (const d of P.dptos) d.ap = d.eci == null ? 'apuestas' : (d.coi >= MED.coi ? (d.eci >= MED.eci ? 'ligero' : 'parsimonioso') : (d.eci >= MED.eci ? 'frontera' : 'apuestas'));
  P.natG5 = cagr(P.nat.tot[i5()], P.nat.tot[I()], P.last - P.y5);
  // PCI promedio ponderado de la canasta
  const wpci = obj => { let s = 0, w = 0; for (const [k, v] of Object.entries(obj)) { const p = ATL.world[k]?.[1]; if (p != null) { s += p * v; w += v; } } return w ? s / w : null; };
  const natP4 = {};
  for (const d of P.dptos) { d.wpci = wpci(d.p4); for (const [k, v] of Object.entries(d.p4)) natP4[k] = (natP4[k] || 0) + v; }
  P.natWpci = wpci(natP4);
}
const pname = k => P4[k]?.s ?? P4[k]?.n ?? 'Partida ' + k;
const psec = k => P4[k]?.sec ?? '10';
const pci = k => ATL.world[k]?.[1] ?? null;

// ---------- utilidades de gráficos ----------
const fig = $('pfig'), tip = $('ptip');
let hover = null, click = null;
fig.addEventListener('mousemove', e => { if (!hover) return (tip.hidden = true); const h = hover(e); if (!h) return (tip.hidden = true); tip.innerHTML = h; place(e); });
fig.addEventListener('mouseleave', () => tip.hidden = true);
fig.addEventListener('click', e => click && click(e));
function place(e) {
  tip.hidden = false;
  const r = fig.getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
  let x = e.clientX - r.left + 14, y = e.clientY - r.top + 14;
  if (x + tw > r.width) x = e.clientX - r.left - tw - 14;
  if (y + th > r.height) y = Math.max(4, e.clientY - r.top - th - 14);
  tip.style.left = Math.max(4, x) + 'px'; tip.style.top = y + 'px';
}
const tipHTML = (h, cd, rows) => `<h3>${esc(h)}</h3>${cd ? `<div class="cd">${esc(cd)}</div>` : ''}<dl>${rows.map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join('')}</dl>`;
function canvas(html) { fig.querySelector('.cv')?.remove(); const c = document.createElement('div'); c.className = 'cv'; c.innerHTML = html; fig.prepend(c); return c; }
const size = () => [fig.clientWidth, fig.clientHeight];
function secLegend(ids, extra = '') {
  $('plegend').innerHTML = M.sectores.filter(s => !ids || ids.has(s.id)).map(s => `<button tabindex="-1"><i style="background:${s.color}"></i>${esc(s.n)}</button>`).join('') + extra;
}
function rampLegend(lo, hi) {
  $('plegend').innerHTML = `<div class="ramp">${lo}<span class="bar" style="background:linear-gradient(90deg,${[0, .25, .5, .75, 1].map(RAMP).join(',')})"></span>${hi}<span>· gris: sin dato</span></div>`;
}

function treemap(items, colorOf) {
  const [W, H] = size(), tot = d3.sum(items, d => d.v);
  if (!items.length || !tot) { canvas('<div class="empty">Sin datos para mostrar.</div>'); hover = null; return; }
  const root = d3.hierarchy({children: d3.groups(items, d => psec(d.k)).map(([s, ch]) => ({s, children: ch}))}).sum(d => d.v || 0).sort((a, b) => b.value - a.value);
  d3.treemap().tile(d3.treemapSquarify.ratio(1)).size([W, H]).round(true)(root);
  const lv = root.leaves();
  let h = '';
  lv.forEach((d, i) => {
    const w = d.x1 - d.x0, ht = d.y1 - d.y0, col = colorOf(d.data), ink = lum(col) > .55 ? '#213541' : '#fff';
    const fs = Math.max(10, Math.min(24, Math.sqrt(w * ht) / 9));
    let lab = '';
    if (w > 46 && ht > fs * 1.3 + 8) {
      const showP = ht > fs * 3.2 + 8, lines = Math.max(1, Math.floor((ht - 8 - (showP ? fs * 1.15 : 0)) / (fs * 1.1)));
      lab = `<div class="lb" style="font-size:${fs.toFixed(1)}px;color:${ink}"><b style="-webkit-line-clamp:${lines}">${esc(pname(d.data.k))}</b>${showP ? `<i>${pct(d.value / tot)}</i>` : ''}</div>`;
    }
    h += `<div class="nd" data-i="${i}" style="left:${d.x0}px;top:${d.y0}px;width:${w}px;height:${ht}px;background:${col}">${lab}</div>`;
  });
  canvas(`<div class="tm" style="position:absolute;inset:0">${h}</div>`);
  hover = e => { const el = e.target.closest('.nd'); if (!el) return null; const d = lv[+el.dataset.i].data, p = pci(d.k);
    return tipHTML(pname(d.k), 'Partida ' + d.k + ' · ' + (SEC[psec(d.k)]?.n ?? ''), [['Valor FOB', fmt(d.v)], ['Participación', pct(d.v / tot)], ['Complejidad (PCI)', p == null ? '—' : dec(p)], ...(d.extra || [])]); };
}

function scatter({pts, x, y, xt, yt, r, color, label, tipf, quads}) {
  const [W, H] = size(), mg = {l: 70, r: 24, t: 20, b: 56}, nw = W < 600;
  const xs = d3.scaleLinear().domain(d3.extent(pts, x)).nice().range([mg.l, W - mg.r]);
  const ys = d3.scaleLinear().domain(d3.extent(pts, y)).nice().range([H - mg.b, mg.t]);
  let h = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(yt)} frente a ${esc(xt)}">`;
  h += ys.ticks(6).map(t => `<g class="ax"><line x1="${mg.l}" x2="${W - mg.r}" y1="${ys(t)}" y2="${ys(t)}"/><text x="${mg.l - 8}" y="${ys(t) + 4}" text-anchor="end">${esc(quads?.yf ? quads.yf(t) : dec(t, Math.abs(t) < 10 ? 1 : 0))}</text></g>`).join('');
  h += xs.ticks(nw ? 4 : 7).map(t => `<g class="ax"><text x="${xs(t)}" y="${H - mg.b + 18}" text-anchor="middle">${esc(quads?.xf ? quads.xf(t) : dec(t, Math.abs(t) < 10 ? 2 : 0))}</text></g>`).join('');
  h += `<text class="atitle" x="${(mg.l + W - mg.r) / 2}" y="${H - 10}" text-anchor="middle">${esc(xt)}</text><text class="atitle" transform="translate(18 ${(mg.t + H - mg.b) / 2}) rotate(-90)" text-anchor="middle">${esc(yt)}</text>`;
  if (quads) {
    const qx = xs(quads.x), qy = ys(quads.y);
    h += `<line x1="${qx}" x2="${qx}" y1="${mg.t}" y2="${H - mg.b}" stroke="var(--mut)" stroke-dasharray="4 4"/><line x1="${mg.l}" x2="${W - mg.r}" y1="${qy}" y2="${qy}" stroke="var(--mut)" stroke-dasharray="4 4"/>`;
    for (const [k, ax, ay, an] of [['parsimonioso', mg.l + 8, mg.t + 18, 'start'], ['ligero', W - mg.r - 8, mg.t + (nw ? 36 : 18), 'end'], ['apuestas', mg.l + 8, H - mg.b - 10, 'start'], ['frontera', W - mg.r - 8, H - mg.b - (nw ? 28 : 10), 'end']])
      h += `<text class="quad" x="${ax}" y="${ay}" text-anchor="${an}" fill="${APPROACH[k].c}">${esc(APPROACH[k].t)}</text>`;
  }
  const order = pts.map((p, i) => i).sort((a, b) => r(pts[b]) - r(pts[a]));
  for (const i of order) { const p = pts[i]; h += `<circle class="dot${p === D ? ' me' : ''}" data-i="${i}" cx="${xs(x(p)).toFixed(1)}" cy="${ys(y(p)).toFixed(1)}" r="${r(p).toFixed(1)}" fill="${color(p)}" fill-opacity="${p === D ? 1 : .8}"/>`; }
  for (const p of pts) { const l = label(p); if (l) h += `<text class="${p === D ? 'me-lbl' : 'lbl'}" x="${(xs(x(p)) + r(p) + 4).toFixed(1)}" y="${(ys(y(p)) + 4).toFixed(1)}">${esc(l)}</text>`; }
  canvas(h + '</svg>');
  hover = e => { const el = e.target.closest('circle[data-i]'); return el ? tipf(pts[+el.dataset.i]) : null; };
}

// ---------- secciones ----------
const R = {};
R.intro = () => {
  const d = D, n = d.n, share = d.tot[I()] / P.nat.tot[I()];
  const ranked = RANKED.includes(d);
  let t = `<p>${B(n)} exportó ${B(fmt(d.tot[I()]))} en ${P.last}, el ${B(pct(share))} del total nacional, y es el ${B(ord(d.rkX))} departamento exportador de 33. `;
  t += d.g5 == null ? '' : `Entre ${P.y5} y ${P.last} sus exportaciones ${d.g5 >= 0 ? 'crecieron' : 'cayeron'} en promedio ${B(pct(Math.abs(d.g5)))} al año, ${d.g5 >= P.natG5 ? 'por encima' : 'por debajo'} del promedio nacional (${pct(P.natG5)}).</p>`;
  if (ranked) {
    const dr = (d.rkE0 ?? d.rkE) - d.rkE;
    t += `<p>${B(n)} ocupa el puesto ${B(ord(d.rkE))} entre ${RANKED.length} departamentos en el índice de complejidad exportadora (ICE). Frente a ${P.base[0]}–${P.base.at(-1)}, su canasta se ha vuelto ${d.eci >= (d.eci0 ?? d.eci) ? 'más compleja' : 'menos compleja'}${dr ? `, ${dr > 0 ? 'subiendo' : 'bajando'} ${Math.abs(dr)} ${Math.abs(dr) === 1 ? 'posición' : 'posiciones'}` : ''}. Hoy exporta con ventaja comparativa revelada ${B(d.nrca)} productos (${d.nrca0} en ${P.base[0]}–${P.base.at(-1)}).</p>`;
    t += `<p>Su enfoque estratégico recomendado es la ${B(APPROACH[d.ap].t.toLowerCase())}: ${esc(APPROACH[d.ap].d.charAt(0).toLowerCase() + APPROACH[d.ap].d.slice(1))}</p>`;
  } else t += `<p>Sus exportaciones son pequeñas (menos de ${fmt(MIN_RANK)} al año en promedio), así que no entra en los rankings de complejidad: con tan pocos productos, el índice no es comparable.</p>`;
  $('ptext').innerHTML = t;
  const [W, H] = size();
  const spark = (title, v, sub, vals, fmtv) => {
    const w = 300, h = 46, xs = d3.scaleLinear().domain([0, vals.length - 1]).range([30, w - 30]), ys = d3.scaleLinear().domain(d3.extent(vals)).range([h - 6, 6]);
    const line = d3.line().x((_, i) => xs(i)).y(v => ys(v))(vals);
    return `<div class="spark"><h3>${esc(title)}</h3><div class="v">${esc(v)}</div><div class="r">${esc(sub)}</div><svg viewBox="0 0 ${w} ${h + 18}"><path d="${line}" fill="none" stroke="var(--navy)" stroke-width="2.5"/><circle cx="${xs(0)}" cy="${ys(vals[0])}" r="3.5" fill="var(--navy)"/><circle cx="${xs(vals.length - 1)}" cy="${ys(vals.at(-1))}" r="3.5" fill="var(--navy)"/><text x="${xs(0)}" y="${h + 14}" text-anchor="middle" font-size="12" fill="var(--mut)">${esc(fmtv[0])}</text><text x="${xs(vals.length - 1)}" y="${h + 14}" text-anchor="middle" font-size="12" fill="var(--mut)">${esc(fmtv[1])}</text></svg></div>`;
  };
  let s = spark(`Exportaciones, ${P.last}`, fmt(d.tot[I()]), `${ord(d.rkX)} de 33`, d.tot, [P.years[0] + ': ' + fmt(d.tot[0]), String(P.last)]);
  if (ranked) s += spark('Puesto en complejidad (ICE)', `${ord(d.rkE)} de ${RANKED.length}`, `${P.base[0]}–${P.base.at(-1)} → ${P.recent[0]}–${P.last}`, [-(d.rkE0 ?? d.rkE), -d.rkE], [ord(d.rkE0 ?? d.rkE), ord(d.rkE)]);
  s += `<div class="spark"><h3>Crecimiento anual ${P.y5}–${P.last}</h3><div class="v">${esc(pct(d.g5))}</div><div class="r">${ranked ? `${ord(d.rkG)} de ${RANKED.length} · ` : ''}Colombia: ${esc(pct(P.natG5))}</div></div>`;
  // mapa de Colombia con el departamento resaltado
  const mw = W * .52, proj = d3.geoMercator().fitExtent([[10, 10], [mw - 10, H - 30]], GEO), path = d3.geoPath(proj);
  const map = `<svg viewBox="0 0 ${mw} ${H - 20}" role="img" aria-label="Mapa de Colombia con ${esc(n)} resaltado"><g class="geo">${GEO.features.map(f => `<path d="${path(f)}" fill="${f.properties.id === d.id ? '#F3CD2F' : 'light-dark(#dfe7ef,#33495a)'}"${f.properties.id === d.id ? ' stroke="var(--ink)" stroke-width="1.5"' : ''}/>`).join('')}</g></svg>`;
  canvas(`<div class="intro"><div class="sparks">${s}</div><div>${map}</div></div>`);
  hover = null; $('plegend').innerHTML = '';
  $('pnote').textContent = 'El total nacional incluye las exportaciones sin departamento de origen (principalmente petróleo crudo). Rankings: departamentos con exportaciones medias de al menos US$50 M al año.';
};
R.canasta = () => {
  const d = D, items = Object.entries(d.p4).map(([k, v]) => ({k, v}));
  treemap(items, it => SEC[psec(it.k)]?.color ?? '#B6B6B7');
  secLegend(new Set(items.map(it => psec(it.k))));
  const tot = d.tot[I()], top = items.sort((a, b) => b.v - a.v)[0];
  $('ptext').innerHTML = `<p>${B(d.n)} exportó productos por ${B(fmt(tot))} en ${P.last}. ${d.g5 == null ? '' : `Sus exportaciones ${d.g5 >= 0 ? 'crecieron' : 'cayeron'} en promedio ${B(pct(Math.abs(d.g5)))} al año en los últimos cinco años, ${d.g5 >= P.natG5 ? 'por encima' : 'por debajo'} del total nacional (${pct(P.natG5)}).`} ${d.g5n == null ? '' : `Sin minería y energía, ${d.g5n >= 0 ? 'crecieron' : 'cayeron'} ${pct(Math.abs(d.g5n))} al año.`}</p>`
    + (top ? `<p>Su principal producto es ${B(pname(top.k).toLowerCase())}, con el ${B(pct(top.v / tot))} de lo exportado.</p>` : '');
  const t3 = d.dest.slice(0, 3);
  $('pextra').innerHTML = t3.length ? `<div class="top3"><span class="h">Principales destinos</span>${t3.map(([i, v]) => `<div><b>${pct(v / tot)}</b><span>${esc(M.paises[i]?.n ?? '—')}</span></div>`).join('')}</div>` : '';
  $('pnote').textContent = `Valor FOB ${P.last} por partida arancelaria (4 dígitos). Fuente: DANE, microdatos EXPO.`;
};
R.complejidad = () => {
  const d = D, items = Object.entries(d.p4).map(([k, v]) => ({k, v}));
  treemap(items, it => { const p = pci(it.k); return p == null ? NODATA : RAMP((Math.max(-2.5, Math.min(2.5, p)) + 2.5) / 5); });
  rampLegend('Baja complejidad', 'Alta complejidad');
  const tot = d3.sum(items, i => i.v), hi = d3.sum(items.filter(i => pci(i.k) > 0), i => i.v);
  $('ptext').innerHTML = `<p>Los departamentos cuyas exportaciones son más complejas tienden a crecer más rápido: el crecimiento viene de diversificar el conocimiento productivo hacia bienes cada vez más complejos.</p>`
    + `<p>La complejidad media de la canasta de ${B(d.n)} (PCI ponderado por valor) es ${B(dec(d.wpci))}, frente a ${dec(P.natWpci)} del conjunto de departamentos. El ${B(pct(hi / tot))} de lo que exporta está en productos más complejos que el promedio mundial (PCI &gt; 0).</p>`;
  $('pextra').innerHTML = '';
  $('pnote').textContent = 'Color: índice de complejidad del producto (PCI) del Atlas, último año disponible. Fuente: DANE y Atlas de Complejidad Económica.';
};
R.crecimiento = () => {
  const pts = RANKED.includes(D) ? RANKED : [...RANKED, D].filter(p => p.eci != null);
  const big = new Set(P.dptos.slice().sort((a, b) => b.tot[I()] - a.tot[I()]).slice(0, 8));
  const rmax = Math.sqrt(d3.max(pts, p => p.tot[I()]));
  scatter({pts, x: p => p.eci, y: p => Math.max(-.4, Math.min(.6, p.g5 ?? 0)), xt: 'Índice de complejidad exportadora (ICE) →', yt: `Crecimiento anual de las exportaciones, ${P.y5}–${P.last} →`,
    r: p => 4 + 22 * Math.sqrt(p.tot[I()]) / rmax, color: p => p === D ? '#F3CD2F' : '#2476C5', label: p => p === D || big.has(p) ? p.n : '',
    quads: {yf: t => pct(t, 0)}, tipf: p => tipHTML(p.n, p.r, [['Exportaciones ' + P.last, fmt(p.tot[I()])], ['Crecimiento anual', pct(p.g5)], ['ICE', dec(p.eci)]])});
  fig.querySelectorAll('.quad').forEach(e => e.remove());
  const above = D.eci >= MED.eci, fast = (D.g5 ?? 0) >= d3.median(RANKED, p => p.g5);
  $('ptext').innerHTML = `<p>Entre ${P.y5} y ${P.last} las exportaciones de ${B(D.n)} ${(D.g5 ?? 0) >= 0 ? 'crecieron' : 'cayeron'} ${B(pct(Math.abs(D.g5 ?? 0)))} al año. Su canasta es ${B(above ? 'más compleja' : 'menos compleja')} que la del departamento mediano y su crecimiento fue ${B(fast ? 'mayor' : 'menor')} que el mediano.</p><p>El gráfico ubica a cada departamento por la complejidad de lo que exporta y por cuánto crecieron sus exportaciones. El tamaño de cada círculo es el valor exportado en ${P.last}.</p>`;
  $('pextra').innerHTML = ''; $('plegend').innerHTML = '';
  $('pnote').textContent = 'Crecimiento acotado entre −40% y +60% para la escala. Rankings: departamentos con exportaciones medias de al menos US$50 M al año.';
};
R.destinos = () => {
  const d = D, tot = d.tot[I()], n5 = P.last - P.y5;
  const items = d.dest.filter(([, v]) => v > 0).map(([i, v, v5]) => ({i, v, v5, p: M.paises[i] || {n: '—', cont: 'Otros'}}));
  const known = items.filter(it => it.p.id !== -1), [W, H] = size();
  if (!items.length) { canvas('<div class="empty">Sin destinos registrados.</div>'); hover = null; $('plegend').innerHTML = ''; return; }
  // treemap por continente → país, coloreado como en el explorador
  const root = d3.hierarchy({children: d3.groups(items, it => it.p.cont).map(([c, ch]) => ({c, children: ch}))}).sum(x => x.v || 0).sort((a, b) => b.value - a.value);
  d3.treemap().tile(d3.treemapSquarify.ratio(1)).size([W, H]).round(true)(root);
  const lv = root.leaves();
  let h = '';
  lv.forEach((x, k) => {
    const w = x.x1 - x.x0, ht = x.y1 - x.y0, col = CONT_COL[x.data.p.cont] || '#B6B6B7', ink = lum(col) > .55 ? '#213541' : '#fff';
    const fs = Math.max(10, Math.min(24, Math.sqrt(w * ht) / 9));
    const lab = w > 46 && ht > fs * 1.3 + 8 ? `<div class="lb" style="font-size:${fs.toFixed(1)}px;color:${ink}"><b style="-webkit-line-clamp:2">${esc(x.data.p.n)}</b>${ht > fs * 3.2 + 8 ? `<i>${pct(x.value / tot)}</i>` : ''}</div>` : '';
    h += `<div class="nd" data-i="${k}" style="left:${x.x0}px;top:${x.y0}px;width:${w}px;height:${ht}px;background:${col}">${lab}</div>`;
  });
  canvas(`<div class="tm" style="position:absolute;inset:0">${h}</div>`);
  hover = e => { const el = e.target.closest('.nd'); if (!el) return null; const x = lv[+el.dataset.i].data, g = cagr(x.v5, x.v, n5);
    return tipHTML(x.p.n, x.p.cont, [['Valor FOB ' + P.last, fmt(x.v)], ['Participación', pct(x.v / tot)], ['Valor FOB ' + P.y5, fmt(x.v5)], [`Crecimiento anual ${P.y5}–${P.last}`, g == null ? '—' : pct(g)]]); };
  const conts = d3.rollups(items, v => d3.sum(v, x => x.v), x => x.p.cont).sort((a, b) => b[1] - a[1]);
  $('plegend').innerHTML = conts.map(([c]) => `<button tabindex="-1"><i style="background:${CONT_COL[c] || '#B6B6B7'}"></i>${esc(c)}</button>`).join('');
  // texto: concentración, regiones y cambios desde Y5
  const t3 = known.slice(0, 3), s3 = d3.sum(t3, x => x.v) / tot;
  const nat = P.nat.dest.filter(([i]) => M.paises[i]?.id !== -1), natTot = P.nat.tot[I()], ns3 = d3.sum(nat.slice(0, 3), x => x[1]) / natTot;
  const nd = known.filter(x => x.v >= 1e4).length;
  const ch = known.map(x => ({...x, dv: x.v - x.v5})).sort((a, b) => b.dv - a.dv), up = ch[0], dn = ch.at(-1);
  const nuevos = known.filter(x => x.v5 < 1e5 && x.v >= 1e6).length;
  let t = `<p>En ${P.last}, ${B(d.n)} vendió a ${B(num(nd))} ${nd === 1 ? 'país' : 'países'} (con al menos US$10 mil cada uno). ${t3.length === 1 ? `Su destino principal fue ${B(t3[0].p.n)} (${pct(t3[0].v / tot)}).` : ''}${t3.length > 1 ? `Sus principales destinos fueron ${(l => l.length > 1 ? l.slice(0, -1).join(', ') + ' y ' + l.at(-1) : l[0])(t3.map(x => `${B(x.p.n)} (${pct(x.v / tot)})`))}, que concentran el ${B(pct(s3))} de lo exportado, ${s3 > ns3 ? 'más' : 'menos'} que en el total nacional (${pct(ns3)}).` : ''}</p>`;
  t += `<p>Por regiones, ${conts.slice(0, 2).map(([c, v]) => `${B(c)} recibe el ${pct(v / tot)}`).join(' y ').replace(/ y (<b>[^<]*<\/b>) recibe/, ' y $1, ')}.</p>`;
  if (up && up.dv > 0) t += `<p>Entre ${P.y5} y ${P.last}, el destino que más creció fue ${B(up.p.n)} (${fmt(up.dv).replace('US$', '+US$')})${dn && dn.dv < 0 ? `, y el que más cayó, ${B(dn.p.n)} (−${fmt(-dn.dv)})` : ''}.${nuevos ? ` ${B(num(nuevos))} ${nuevos === 1 ? 'mercado pasó' : 'mercados pasaron'} de casi nada (menos de US$100 mil) a más de US$1 M al año.` : ''}</p>`;
  $('ptext').innerHTML = t;
  $('pextra').innerHTML = `<table class="dtab"><thead><tr><th>Destino</th><th class="n">%</th><th class="n">Crec. anual ${String(P.y5).slice(2)}–${String(P.last).slice(2)}</th></tr></thead><tbody>${known.slice(0, 8).map(x => { const g = cagr(x.v5, x.v, n5); return `<tr><td><i style="background:${CONT_COL[x.p.cont] || '#B6B6B7'}"></i>${esc(x.p.n)}</td><td class="n">${pct(x.v / tot)}</td><td class="n ${g > 0 ? 'up' : g < 0 ? 'dn' : ''}">${g == null ? '—' : pct(g)}</td></tr>`; }).join('')}</tbody></table>`;
  $('pnote').textContent = `Valor FOB ${P.last} por país de destino; crecimiento anual compuesto frente a ${P.y5}. Fuente: DANE, microdatos EXPO.`;
};
R.participacion = () => {
  const d = D, ys = P.years, [W, H] = size(), mg = {l: 60, r: 210, t: 20, b: 34};
  const secs = M.sectores.filter(s => (d.sec[s.id]?.[I()] || 0) / d.tot[I()] >= .01 || d3.max(d.sec[s.id] || [0]) / d3.max(d.tot) >= .02);
  const share = (s, i) => { const n = P.nat.sec[s]?.[i]; return n > 0 ? (d.sec[s]?.[i] || 0) / n : null; };
  const lines = [...secs.map(s => ({id: s.id, n: s.n, c: s.color, v: ys.map((_, i) => share(s.id, i))})), {id: 'tot', n: 'Total', c: 'var(--ink)', v: ys.map((_, i) => d.tot[i] / P.nat.tot[i]), dash: true}];
  const x = d3.scaleLinear().domain([ys[0], ys.at(-1)]).range([mg.l, W - mg.r]);
  const y = d3.scaleLinear().domain([0, d3.max(lines.flatMap(l => l.v)) || .01]).nice().range([H - mg.b, mg.t]);
  const ln = d3.line().defined(v => v != null).x((_, i) => x(ys[i])).y(v => y(v));
  let h = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Participación en las exportaciones nacionales por sector" style="color:var(--ink)">`;
  h += y.ticks(6).map(t => `<g class="ax"><line x1="${mg.l}" x2="${W - mg.r}" y1="${y(t)}" y2="${y(t)}"/><text x="${mg.l - 8}" y="${y(t) + 4}" text-anchor="end">${pct(t, 0)}</text></g>`).join('');
  h += ys.filter((_, i) => i % 2 === 0 || i === ys.length - 1).map(yy => `<g class="ax"><text x="${x(yy)}" y="${H - mg.b + 18}" text-anchor="middle">${yy}</text></g>`).join('');
  lines.forEach(l => { h += `<path d="${ln(l.v)}" fill="none" stroke="${l.c}" stroke-width="${l.dash ? 2 : 2.5}"${l.dash ? ' stroke-dasharray="6 4"' : ''}/>`; });
  const labs = lines.map(l => ({l, y: y(l.v.at(-1) ?? 0)})).sort((a, b) => a.y - b.y);
  for (let i = 1; i < labs.length; i++) labs[i].y = Math.max(labs[i].y, labs[i - 1].y + 15);
  labs.forEach(o => { h += `<text class="lbl" x="${x(ys.at(-1)) + 8}" y="${o.y + 4}" fill="currentColor">${esc(o.l.n)} ${pct(o.l.v.at(-1))}</text>`; });
  canvas(h + '</svg>'); hover = null;
  secLegend(new Set(secs.map(s => s.id)), `<div class="ramp"><i style="display:inline-block;width:18px;border-top:2px dashed var(--ink)"></i>Total</div>`);
  // qué sector explica el cambio de las exportaciones en los últimos cinco años
  const dT = d.tot[I()] - d.tot[i5()];
  const contrib = M.sectores.map(s => ({s, v: (d.sec[s.id]?.[I()] || 0) - (d.sec[s.id]?.[i5()] || 0)})).sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
  const top = contrib[0];
  $('ptext').innerHTML = `<p>${B(d.n)} genera el ${B(pct(d.tot[I()] / P.nat.tot[I()]))} de las exportaciones de Colombia (${pct(d.tot[0] / P.nat.tot[0])} en ${ys[0]}). Las líneas muestran qué parte de las exportaciones nacionales de cada sector sale del departamento.</p>`
    + (top && dT ? `<p>Entre ${P.y5} y ${P.last} sus exportaciones ${dT >= 0 ? 'aumentaron' : 'disminuyeron'} ${B(fmt(Math.abs(dT)))}. El sector que más pesó en ese cambio fue ${B(top.s.n.toLowerCase())}, cuyas ventas ${top.v >= 0 ? 'subieron' : 'bajaron'} ${fmt(Math.abs(top.v))}.</p>` : '');
  $('pextra').innerHTML = '';
  $('pnote').textContent = 'Participación = exportaciones del departamento en el sector / exportaciones nacionales del sector (incluye las que no tienen departamento de origen). Fuente: DANE.';
};
R.nuevos = () => {
  const d = D, items = d.new.map(([k, v]) => ({k, v, extra: [['VCR actual', dec(d.rca[k])]]}));
  treemap(items, it => SEC[psec(it.k)]?.color ?? '#B6B6B7');
  if (!items.length) canvas(`<div class="empty">${esc(d.n)} no registra productos nuevos con ventaja comparativa desde ${P.base[0]}–${P.base.at(-1)}.</div>`);
  secLegend(new Set(items.map(it => psec(it.k))));
  const sum = d3.sum(items, i => i.v);
  $('ptext').innerHTML = `<p>El crecimiento económico viene de diversificar hacia productos nuevos, cada vez un poco más complejos.</p><p>${B(d.n)} agregó ${B(items.length)} ${items.length === 1 ? 'producto nuevo' : 'productos nuevos'} desde ${P.base[0]}–${P.base.at(-1)}${items.length ? `, que hoy le generan ${B(fmt(sum))} al año (${pct(sum / avg3(d))} de sus exportaciones)` : ''}. El departamento mediano agregó ${MED.nnew}.</p>`;
  $('pextra').innerHTML = '';
  $('pnote').textContent = `Producto nuevo: ventaja comparativa revelada (VCR) menor a 0,5 en ${P.base[0]}–${P.base.at(-1)} y de al menos 1 en ${P.recent[0]}–${P.last}, con exportaciones de US$1 M o más al año. Valor: promedio anual ${P.recent[0]}–${P.last}.`;
};
R.espacio = () => {
  const d = D, [W, H] = size(), pad = 24, N = ATL.ps;
  const xs = d3.extent(N, n => n[1]), ys = d3.extent(N, n => n[2]);
  const k0 = Math.min((W - 2 * pad) / (xs[1] - xs[0]), (H - 2 * pad) / (ys[1] - ys[0])), ox = (W - k0 * (xs[1] - xs[0])) / 2, oy = (H - k0 * (ys[1] - ys[0])) / 2;
  const px = n => ox + (n[1] - xs[0]) * k0, py = n => H - oy - (n[2] - ys[0]) * k0;
  const wmax = d3.max(N, n => ATL.world[n[0]]?.[0] || 0) || 1;
  let ed = ''; for (const [a, b] of ATL.edges) ed += `M${px(N[a]).toFixed(1)},${py(N[a]).toFixed(1)}L${px(N[b]).toFixed(1)},${py(N[b]).toFixed(1)}`;
  let nd = '', n1 = 0;
  N.forEach((n, i) => { const on = (d.rca[n[0]] || 0) >= 1; n1 += on;
    nd += `<circle class="node" data-i="${i}" cx="${px(n).toFixed(1)}" cy="${py(n).toFixed(1)}" r="${(2.2 + 7 * Math.sqrt((ATL.world[n[0]]?.[0] || 0) / wmax)).toFixed(1)}" fill="${on ? SEC[n[3]]?.color ?? '#B6B6B7' : PS_GRAY}"/>`; });
  canvas(`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Espacio de productos de ${esc(d.n)}"><path class="edge" d="${ed}"/>${nd}</svg>`);
  hover = e => { const el = e.target.closest('circle[data-i]'); if (!el) return null; const n = N[+el.dataset.i];
    return tipHTML(pname(n[0]), 'Partida ' + n[0] + ' · ' + (SEC[n[3]]?.n ?? ''), [['VCR', dec(d.rca[n[0]] || 0)], ['Exportaciones ' + P.last, fmt(d.p4[n[0]] || 0)], ['Complejidad (PCI)', dec(pci(n[0]))]]); };
  secLegend(null, `<div class="ramp"><i style="display:inline-block;width:14px;height:14px;border-radius:50%;background:${PS_GRAY}"></i>Sin ventaja comparativa</div>`);
  const ranked = RANKED.includes(d);
  $('ptext').innerHTML = `<p>El espacio de productos muestra qué tan parecido es el conocimiento que requiere cada producto: dos productos están conectados cuando suelen exportarse juntos. Los departamentos se diversifican más fácil hacia productos conectados con los que ya exportan.</p><p>${B(d.n)} tiene ventaja comparativa en ${B(n1)} de los ${N.length} productos de la red${ranked ? `, y es ${B(ord(d.rkC))} de ${RANKED.length} en el índice de complejidad de oportunidades (qué tantos productos complejos tiene cerca)` : ''}.</p>`;
  $('pextra').innerHTML = '';
  $('pnote').textContent = `Color: productos con ventaja comparativa revelada (VCR ≥ 1) en ${P.recent[0]}–${P.last}, frente al comercio mundial ${P.worldYear}. Tamaño: comercio mundial. Red y ubicación: Atlas de Complejidad Económica.`;
};
R.estrategia = () => {
  const pts = RANKED.includes(D) ? RANKED : [...RANKED, D].filter(p => p.eci != null);
  const big = new Set(P.dptos.slice().sort((a, b) => b.tot[I()] - a.tot[I()]).slice(0, 8));
  scatter({pts, x: p => p.eci, y: p => p.coi, xt: '¿Qué tan compleja es su canasta? Índice de complejidad exportadora (ICE) →', yt: '¿Qué tan conectado está a nuevas oportunidades? (ICO) →',
    r: p => p === D ? 11 : 7, color: p => APPROACH[p.ap].c, label: p => p === D || big.has(p) ? p.n : '',
    quads: {x: MED.eci, y: MED.coi}, tipf: p => tipHTML(p.n, APPROACH[p.ap].t, [['ICE', dec(p.eci)], ['ICO', dec(p.coi)], ['Exportaciones ' + P.last, fmt(p.tot[I()])]])});
  const a = APPROACH[D.ap];
  $('ptext').innerHTML = `<p>Según el conocimiento productivo que ya tiene, en la diversificación de su economía ${B(D.n)} podría considerar:</p><div class="tag"><i style="background:${a.c}"></i>${esc(a.t)}</div><p>${esc(a.d)}</p>` + (RANKED.includes(D) ? '' : `<p><i>Ubicación indicativa: el departamento no entra en los rankings por sus exportaciones pequeñas.</i></p>`);
  $('pextra').innerHTML = ''; $('plegend').innerHTML = '';
  $('pnote').textContent = 'Los cuadrantes se separan por la mediana de los departamentos. ICO: suma de la complejidad de los productos que aún no exporta, ponderada por su cercanía a lo que ya exporta.';
};
function oppList(d) {
  const w = APPROACH[d.ap].w;
  const pts = Object.entries(d.dist).filter(([k]) => (d.rca[k] || 0) < 1 && pci(k) != null).map(([k, dist]) => ({k, dist, pci: pci(k), w: ATL.world[k]?.[0] || 0, rca: d.rca[k] || 0}));
  const z = f => { const v = pts.map(f), m = d3.mean(v), sd = d3.deviation(v) || 1; return p => (f(p) - m) / sd; };
  const zd = z(p => -p.dist), zp = z(p => p.pci);
  pts.forEach(p => p.sc = w[0] * zd(p) + w[1] * zp(p));
  return pts;
}
R.oportunidades = () => {
  const d = D, pts = oppList(d), best = new Set(pts.slice().sort((a, b) => b.sc - a.sc).slice(0, 25));
  const wmax = d3.max(pts, p => p.w) || 1;
  scatter({pts, x: p => p.dist, y: p => p.pci, xt: 'Distancia → (más lejos de las capacidades actuales)', yt: 'Complejidad del producto (PCI) →',
    r: p => 2.5 + 9 * Math.sqrt(p.w / wmax), color: p => best.has(p) ? SEC[psec(p.k)]?.color ?? '#B6B6B7' : PS_GRAY, label: () => '',
    tipf: p => tipHTML(pname(p.k), 'Partida ' + p.k + ' · ' + (SEC[psec(p.k)]?.n ?? ''), [['Distancia', dec(p.dist, 3)], ['Complejidad (PCI)', dec(p.pci)], ['VCR actual', dec(p.rca)], ['Comercio mundial', fmt(p.w)]])});
  secLegend(new Set([...best].map(p => psec(p.k))), `<div class="ramp"><i style="display:inline-block;width:14px;height:14px;border-radius:50%;background:${PS_GRAY}"></i>Otras oportunidades</div>`);
  const a = APPROACH[d.ap];
  $('ptext').innerHTML = `<p>Cada punto es un producto que ${B(d.n)} todavía no exporta con ventaja comparativa. Los más cercanos (a la izquierda) usan capacidades parecidas a las que ya tiene; los más altos son más complejos.</p><p>Con el enfoque de ${B(a.t.toLowerCase())}, se destacan en color las 25 oportunidades con mejor puntaje (${pct(a.w[0], 0)} cercanía, ${pct(a.w[1], 0)} complejidad).</p>`;
  $('pextra').innerHTML = '';
  $('pnote').textContent = 'Distancia aproximada con la cercanía de los productos en el espacio de productos del Atlas (para Colombia se correlaciona 0,78 con la distancia oficial). Tamaño: comercio mundial. Ver la tabla para el listado.';
};
R.tabla = () => {
  const d = D, pts = oppList(d).sort((a, b) => b.sc - a.sc).slice(0, 40);
  canvas(`<div class="tscroll"><table><thead><tr><th>#</th><th>Producto</th><th>Sector</th><th class="n">Distancia</th><th class="n">PCI</th><th class="n">Comercio mundial</th><th class="n">VCR</th></tr></thead><tbody>${pts.map((p, i) => `<tr><td class="n">${i + 1}</td><td>${esc(pname(p.k))} <small>${p.k}</small></td><td><span class="sw" style="background:${SEC[psec(p.k)]?.color}"></span>${esc(SEC[psec(p.k)]?.n ?? '')}</td><td class="n">${dec(p.dist, 3)}</td><td class="n">${dec(p.pci)}</td><td class="n">${fmt(p.w)}</td><td class="n">${dec(p.rca)}</td></tr>`).join('')}</tbody></table></div>`);
  hover = null; $('plegend').innerHTML = '';
  $('ptext').innerHTML = `<p>Las 40 oportunidades de diversificación con mejor puntaje para ${B(d.n)}, según el enfoque de ${B(APPROACH[d.ap].t.toLowerCase())}.</p>`;
  $('pextra').innerHTML = '';
  $('pnote').textContent = `Puntaje: ${pct(APPROACH[d.ap].w[0], 0)} cercanía y ${pct(APPROACH[d.ap].w[1], 0)} complejidad (puntajes estandarizados). Comercio mundial ${P.worldYear} del Atlas.`;
};
R.resumen = () => {
  const d = D, tot = d.tot[I()], top = Object.entries(d.p4).sort((a, b) => b[1] - a[1])[0], opp = oppList(d).sort((a, b) => b.sc - a.sc).slice(0, 3);
  const go = (k, t) => `<a href="#" data-go="${k}">${esc(t)}</a>`;
  const t = `<ul>
    <li>${B(d.n)} exportó ${B(fmt(tot))} en ${P.last} (${pct(tot / P.nat.tot[I()])} del país). ${go('canasta', 'Ver canasta')}</li>
    ${top ? `<li>Su principal producto es ${esc(pname(top[0]).toLowerCase())} (${pct(top[1] / tot)}). ${go('complejidad', 'Ver complejidad')}</li>` : ''}
    ${d.dest[0] ? `<li>Principal destino: ${esc(M.paises[d.dest[0][0]]?.n ?? '—')} (${pct(d.dest[0][1] / tot)}). ${go('destinos', 'Ver destinos')}</li>` : ''}
    <li>Crecimiento anual ${P.y5}–${P.last}: ${B(pct(d.g5))} (Colombia: ${pct(P.natG5)}). ${go('crecimiento', 'Ver dinámica')}</li>
    <li>Productos nuevos desde ${P.base[0]}–${P.base.at(-1)}: ${B(d.new.length)}. ${go('nuevos', 'Ver nuevos productos')}</li>
    <li>Enfoque recomendado: ${B(APPROACH[d.ap].t.toLowerCase())}. ${go('estrategia', 'Ver enfoque')}</li>
    ${opp.length ? `<li>Primeras oportunidades: ${opp.map(p => esc(pname(p.k).toLowerCase())).join('; ')}. ${go('tabla', 'Ver tabla')}</li>` : ''}
  </ul>`;
  R.canasta();  // el gráfico del resumen es la canasta exportadora
  $('ptext').innerHTML = t; $('pextra').innerHTML = '';
};

// ---------- navegación ----------
function go(s) { S.s = s; writeHash(); show(); window.scrollTo({top: 0}); }
function writeHash() { try { history.replaceState(null, '', `#d=${D.id}&s=${S.s}`); } catch (e) {} }
function readHash() { const h = new URLSearchParams(location.hash.slice(1)); return {d: +h.get('d') || null, s: h.get('s')}; }
function show() {
  const i = SECTIONS.findIndex(s => s.k === S.s), sec = SECTIONS[i];
  $('ptitle').textContent = sec.t();
  document.title = `${D.n} · ${sec.t()} · Perfiles departamentales`;
  $('groups').querySelectorAll('button').forEach(b => b.setAttribute('aria-current', b.dataset.g === sec.g));
  const pv = SECTIONS[i - 1], nx = SECTIONS[i + 1];
  $('prev').innerHTML = pv ? `↑ ${esc(pv.t())}` : ''; $('prev').dataset.s = pv?.k ?? '';
  $('next').innerHTML = nx ? `↓ ${esc(nx.t())}` : ''; $('next').dataset.s = nx?.k ?? '';
  const ranked = RANKED.includes(D);
  $('pkpis').innerHTML = `<div><span>Exportaciones ${P.last}</span><b>${fmt(D.tot[I()])}</b></div><div><span>Puesto exportador</span><b>${D.rkX}<sup>.º</sup></b> de 33</div><div><span>Participación nacional</span><b>${pct(D.tot[I()] / P.nat.tot[I()])}</b></div>` + (ranked ? `<div><span>Puesto en complejidad</span><b>${D.rkE}<sup>.º</sup></b> de ${RANKED.length}</div>` : '');
  tip.hidden = true; hover = null; click = null;
  R[S.s]();
}
$('groups').innerHTML = GROUPS.map(g => `<button data-g="${g.k}" title="${esc(g.t)}"><svg viewBox="0 0 32 32" aria-hidden="true">${g.i}</svg>${esc(g.t)}</button>`).join('');
$('groups').addEventListener('click', e => { const b = e.target.closest('button'); if (b) go(SECTIONS.find(s => s.g === b.dataset.g).k); });
for (const id of ['prev', 'next']) $(id).addEventListener('click', e => { const s = e.currentTarget.dataset.s; if (s) go(s); });
$('ptext').addEventListener('click', e => { const a = e.target.closest('a[data-go]'); if (a) { e.preventDefault(); go(a.dataset.go); } });
$('dpto').addEventListener('change', e => { D = P.dptos.find(d => d.id === +e.target.value); writeHash(); show(); });
document.addEventListener('keydown', e => { if (e.target.closest('select,input')) return; const i = SECTIONS.findIndex(s => s.k === S.s);
  if (e.key === 'ArrowDown' && SECTIONS[i + 1]) { e.preventDefault(); go(SECTIONS[i + 1].k); } if (e.key === 'ArrowUp' && SECTIONS[i - 1]) { e.preventDefault(); go(SECTIONS[i - 1].k); } });
window.addEventListener('hashchange', () => { if (!P) return; const h = readHash(), nd = P.dptos.find(d => d.id === h.d);
  if (nd) { D = nd; $('dpto').value = D.id; } if (SECTIONS.some(s => s.k === h.s)) S.s = h.s; show(); });
let rt; new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(() => D && show(), 120); }).observe(fig);

(async () => {
  try {
    const j = u => fetch(u).then(r => { if (!r.ok) throw new Error(u + ' → ' + r.status); return r.json(); });
    [M, P, ATL, GEO] = await Promise.all([j('data/meta.json'), j('data/perfiles.json?v=6'), j('data/atlas.json?v=2'), j('data/col.geo.json')]);
    prep();
    const REG = ['Andina', 'Caribe', 'Pacífica', 'Orinoquía', 'Amazonía', 'Insular'];
    $('dpto').innerHTML = REG.map(r => `<optgroup label="${r}">${P.dptos.filter(d => d.r === r).map(d => `<option value="${d.id}">${esc(d.n)}</option>`).join('')}</optgroup>`).join('');
    const h = readHash();
    D = P.dptos.find(d => d.id === h.d) || P.dptos.find(d => d.id === 5);
    S.s = SECTIONS.some(s => s.k === h.s) ? h.s : 'intro';
    $('dpto').value = D.id; writeHash(); show();
  } catch (e) { $('ptitle').textContent = 'No se pudieron cargar los datos'; $('ptext').textContent = e.message; }
})();
}
