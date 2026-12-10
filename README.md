# Treemap de exportaciones de Colombia · Colombia Compite

Réplica funcional del *Tree Map* del Atlas of Economic Complexity, adaptada a Colombia:
productos, destinos y departamentos de origen. **En línea:** https://smorales0510.github.io/exportaciones-colombia/ (GitHub Pages, carpeta `docs/`).

La portada (`index.html`) deja elegir entre dos herramientas. Los enlaces antiguos a `index.html?...` con filtros redirigen al explorador.
- **`explorador.html`**: **2006 a ene–oct 2026**. Desde 2011 usa los microdatos EXPO del DANE, con todos los cruces departamento × producto (hasta subpartida) × país. Para 2006–2010 usa los anexos estadísticos, con cruces parciales (sección 3); esos años solo están en la composición comercial.
- **`perfiles.html`**: perfiles de los 33 departamentos (sección 6).
- **`anexos.html`**: era la serie larga; ahora redirige al explorador, conservando la vista, el año, el detalle y el color.

## 1. Ingeniería inversa del Atlas (observada en vivo, Atlas v24.4.5, dic. 2026)

| Aspecto | Lo que hace el Atlas realmente |
|---|---|
| Framework | React + **React Router v7 (framework mode, Vite)**, Emotion (CSS-in-JS), MUI, downshift (autocompletar) |
| Datos | **Apollo Client 4** → `POST /api/graphql` (API pública, sin autenticación) |
| Consultas del treemap | `CPY` = `countryProductYear(countryId, productClass, productLevel, yearMin, yearMax)` → `exportValue, importValue, exportRca, cog, distance…`; `GetProductYearData` = `productYear(...)` → `pci, exportValue` (para colorear por complejidad). Catálogos: `productHs92/Hs12/Hs22`, `locationCountry`, `locationGroup` |
| Render | **SVG, no Canvas**: ~1.100 `<rect>` (un `<g>` por partida a 4 díg.) + etiquetas en `<foreignObject>` con `<p>` HTML (para que el texto haga *word-wrap*). Borde blanco 1px |
| Layout | `d3-hierarchy` (`stratify` + `treemap`) empaquetado en el bundle; hoja = producto, agrupado por sector |
| Tooltip | Componente `TooltipStateBridge`: puente de estado para no re-renderizar el árbol al mover el mouse |
| Estado | En la URL: `?exporter=country-170&importer=group-1&year=2022&productClass=HS92` |
| Sectores | 11 (10 de bienes + Servicios), color fijo por sector |

## 2. Revisión del documento de la otra IA

Acierta en lo general (SPA React, GraphQL, D3, estado en URL, squarify, tooltip sin re-render, esquema estrella). Correcciones:

- **No usa Canvas** en el treemap ni `react-canvas-treemap`: es SVG + `foreignObject`. Para ~1.200 nodos SVG basta; Canvas solo se justifica con >5.000.
- No es Next.js sino **React Router v7 + Vite**; los estilos son **Emotion**, no styled-components.
- El nivel 1 (sector) **no se dibuja como bloque con borde grueso**: se dibujan solo las hojas; el sector se percibe por color y contigüidad. (Aquí sí agregué un contorno de grupo de 2px para leerlo mejor.)
- `view=markets` y el *swap* exportador/importador no aplican al treemap actual; el Atlas usa `importer=group-1` (Mundo).
- "Dólares constantes" no aparece en el treemap actual.
- Datlas Colombia ya no está operativo; la fuente subnacional correcta son los **microdatos EXPO del DANE (ANDA)**, catálogos 472 (2011–2024) y 859 (2025–2026). Su descarga exige **reCAPTCHA** (no se puede automatizar).
- La NANDINA (10 díg.) coincide con el SA a 6 díg., pero **cambia de versión** (SA 2012 → 2017 → 2022): para series largas hay que tener en cuenta las correlativas.

## 3. Datos en uso: anexos estadísticos del DANE (2006–2026)

Fuente: https://www.dane.gov.co/index.php/estadisticas-por-tema/comercio-internacional/exportaciones. Los anexos no tienen captcha.
Se usa el anexo de diciembre de cada año (2006–2025) y el de octubre de 2026. El anexo de octubre de 2025 sirve de base para comparar ene–oct 2026 con el mismo período.

```
python scripts/build_from_anexos.py CARPETA_ANEXOS_DIC anex-EXPORTACIONES-oct2026.xlsx --prev anex-EXPORTACIONES-oct2025.xls
```
El script escribe `docs/data/anexos.json`, de unos 0,4 MB. Los cuadros se ubican por el texto del título, porque la numeración cambia entre años.

| Cuadro del anexo | Uso | Cobertura |
|---|---|---|
| Según capítulos del arancel | total nacional por capítulo | todos los capítulos, 2006–2026 |
| Principales capítulos × principales partidas | partidas a 4 dígitos (código asignado por nombre con el Arancel de Aduanas) | 2008–2026; lo no listado va a "Demás" de cada capítulo |
| Según países de destino | vista Destinos | 42–61 países por año; grupos y "resto de países" van a "Otros destinos" |
| Principales países × principales capítulos | Productos filtrado por destino, Destinos filtrado por producto, tooltip | 2007–2026; solo los destinos principales |
| Según departamento de origen | vista Departamentos | 2012+ excluye petróleo y derivados; 2006–2011 solo exportaciones no tradicionales |

Limitaciones de los anexos:
- No cruzan departamento con producto ni con destino, y tampoco publican subpartidas a 6 dígitos.
- Algunos cuadros del DANE de un mismo año salen con cortes de revisión distintos. Cuando las partidas suman más que su capítulo, se escalan para que el total nacional cuadre (por ejemplo, 2011–2012: entre 0,95 y 0,99).

El explorador usa los anexos solo para los años anteriores a los microdatos (2006–2010); desde 2011 manda el cruce completo de los microdatos EXPO (sección 5). En 2008–2010, el cruce país × capítulo trae repetido el total de cada país como «demás capítulos»: el explorador quita esa fila al cargar los datos. `docs/app-anexos.js` era el motor de la antigua página de la serie larga y ya no se usa. Los datos de prueba del Atlas quedaron en `data/demo/`.

## 4. Qué hace esta versión

Menú lateral de visualizaciones, como el del Atlas (botón **Menú** para ver la descripción de cada una):

| Vista | Qué muestra | Datos |
|---|---|---|
| Composición comercial | Treemap por producto, destino o departamento | Microdatos DANE |
| Mapa comercial | Mapa de Colombia por departamento de origen, o del mundo por destino (escala logarítmica). Clic: qué exporta ese lugar | Microdatos DANE |
| Comercio en el tiempo | Áreas apiladas por sector, destino o departamento; valor o participación | Microdatos DANE (años completos) |
| Participación global | Cuota de Colombia en las exportaciones mundiales de 10 sectores, 1995–2024 | Atlas (HS92) |
| Espacio de productos | Red del Atlas; en color los productos con ventaja comparativa revelada (VCR ≥ 1). Por departamento, la VCR se calcula con los microdatos frente al comercio mundial del Atlas | Atlas + DANE |
| Oportunidades de crecimiento | Distancia vs. complejidad (o ganancia de oportunidad) de los productos sin VCR, y ranking balanceado | Atlas (HS92) |

Los datos del Atlas se descargan con `python scripts/fetch_atlas_views.py` (escribe `docs/data/atlas.json`). Mapas: `docs/data/col.geo.json` (departamentos, simplificado) y `docs/data/world-110m.json` (world-atlas, Natural Earth).

En la composición comercial:

- Vistas: **Productos** (sector → capítulo / partida / subpartida), **Destinos** (región → país), **Departamentos** (región → departamento).
- Filtros: destino (país o región), producto (sector, capítulo o partida principal) y año.
- Pregunta dinámica como título (*¿Qué exportó Antioquia a Estados Unidos en 2025?*), valor FOB total, variación anual e ítems.
- Color por grupo, por **complejidad (PCI del Atlas)** o por **variación anual**.
- Clic: hace zoom al grupo; en el último nivel salta a la vista complementaria (producto → a dónde va; país → qué compra; departamento → qué exporta).
- Buscador dentro del gráfico, leyenda que oculta/aísla (clic / doble clic), barras de evolución anual (clic = cambiar de año), reproducción de años, ranking de los 15 primeros, copiar CSV y descargar SVG.
- Año parcial (2026 ene–oct): la variación se compara con ene–oct de 2025.
- Tooltip con valor, participación, variación, PCI y los 3 principales destinos o capítulos.

## 5. Microdatos EXPO (página principal)

1. Descargar a mano (tiene reCAPTCHA) todos los `Expo_AAAA.zip` de
   - https://microdatos.dane.gov.co/index.php/catalog/472/get-microdata (2011–2024)
   - https://microdatos.dane.gov.co/index.php/catalog/859/get-microdata (2025–2026)
2. Revisar el formato y luego construir:
   ```
   python scripts/build_data.py --inspect RUTA_A_LOS_ZIPS
   python scripts/build_data.py RUTA_A_LOS_ZIPS
   ```
   Escribe `docs/data/meta.json`, `docs/data/series.json`, `docs/data/yAAAA.json` y `data/processed/expo.parquet`.
3. Servir `docs/` (cualquier servidor estático): `python -m http.server 8765 --directory docs`.

Detalles del pipeline:
- El DANE publica cada mes en varios formatos (csv, txt, dta, sav). Se toma uno solo, en este orden de preferencia: dta, sav, csv, txt.
- Algunos zips repiten meses anidados dentro de otros meses (por ejemplo 2026). Se omiten las repeticiones.
- Algunos meses traen los números como texto en formato español ("8.499,90"). Se convierten.
- Totales obtenidos, en miles de millones de US$: 2011 56,91 · 2015 36,02 · 2020 31,06 · 2024 49,56 · 2025 50,20 · 2026 (ene–oct) 47,42. Coinciden con los anexos con diferencias menores al 1%.
- El departamento "No diligenciado / otros" (DPTO1 = 0) concentra sobre todo el petróleo crudo.
- En julio y octubre–diciembre de 2024 el código ISO del país (`COD_PAI4`) viene vacío. El destino se recupera con el código numérico DANE (`PAIS`), cuya equivalencia se aprende de los meses que traen ambos códigos (los códigos DANE cambian entre años, así que manda la tabla del mismo año).
- Los códigos de departamento 0 y 1 son ambos "No diligenciado / otros"; la app los une y los muestra al final de la lista.

Variables usadas de EXPO: `FECH` (AAMM), `DPTO1` (departamento de origen, DIVIPOLA), `PAIS`/`COD_PAI4` (destino), `POSAR` (subpartida 10 díg.), `FOBDOL` (US$ FOB), `PNK` (kilos netos).

## 6. Perfiles departamentales (`perfiles.html`)

Adaptación de los *Country Profiles* del Atlas (p. ej. `atlas.hks.harvard.edu/countries/124`) a los 33 departamentos. Tiene la misma estructura: selector, cuatro grupos (estructura económica, dinámica de mercado, espacio estratégico, oportunidades), navegación anterior/siguiente (también con ↑/↓) y estado en la URL (`#d=<DIVIPOLA>&s=<sección>`).

| Sección | Contenido |
|---|---|
| Introducción | Exportaciones, puesto exportador y en complejidad, crecimiento anual, mapa |
| Canasta exportadora | Treemap por partida del último año completo y principales destinos |
| Destinos | Treemap por continente y país del último año, concentración frente al total nacional y cambios desde hace cinco años (dinámica de mercado) |
| Complejidad exportadora | La canasta coloreada por PCI del Atlas |
| Dinámica de crecimiento | Crecimiento anual de los últimos 5 años frente a ICE (todos los departamentos) |
| Participación | Participación del departamento en las exportaciones nacionales por sector |
| Nuevos productos | Productos con VCR < 0,5 en los tres primeros años y ≥ 1 en los tres últimos (≥ US$1 M/año) |
| Espacio de productos | Red del Atlas con los productos con VCR ≥ 1 del departamento |
| Enfoque estratégico | ICE frente a ICO, con cuadrantes por la mediana (toque ligero, política parsimoniosa, apuestas estratégicas, frontera tecnológica) |
| Oportunidades y tabla | Distancia frente a PCI de los productos sin VCR, y ranking ponderado según el enfoque |
| Resumen | Hallazgos con enlaces a cada sección |

Indicadores (`python scripts/build_perfiles.py`, escribe `docs/data/perfiles.json`):
- VCR = (x_dp / X_d) / (w_p / W), sobre los tres últimos años completos. w_p y W salen del comercio mundial de bienes del Atlas (`productYear`, último año disponible). W excluye los servicios que el Atlas incluye en el mismo catálogo (TIC, viajes, transporte, financieros, no especificados, unos US$17 billones). Con ese ajuste, la VCR calculada con los microdatos para Colombia coincide con la del Atlas en el 98% de las partidas en las que ambas fuentes reportan exportaciones.
- ICE departamental = PCI promedio de los productos con VCR ≥ 1. Es una aproximación: el Atlas calcula el ICE con el método de reflexiones sobre todos los países.
- Distancia = Σ K (1 − M) / Σ K, con K un núcleo gaussiano (ancho 1,5) sobre la posición de cada producto en el espacio de productos del Atlas. La red publicada (`top_edges_pruned.json`) solo trae de 3 a 5 vecinos por producto, y con ella la distancia queda en pocos valores y se correlaciona apenas 0,38 con la distancia oficial del Atlas para Colombia; con el núcleo, 0,78.
- En el explorador, las oportunidades por departamento usan la misma distancia, y la ganancia de oportunidad = Σ_q [K_pq / Σ_r K_qr] (1 − M_q) PCI_q, con un núcleo de ancho 0,7 (correlación 0,83 con la del Atlas para Colombia).
- Participación global por departamento: exportaciones del departamento (DANE) / exportaciones mundiales del sector. Estas últimas se obtienen como exportaciones de Colombia (Atlas) / cuota de Colombia (Atlas). Se excluye «Otros», que el Atlas y el DANE clasifican distinto.
- ICO = Σ (1 − distancia) · PCI sobre los productos sin VCR.
- Los rankings de complejidad solo incluyen departamentos con exportaciones medias de al menos US$50 M al año (24 departamentos). En los más pequeños, pocos productos sesgan el ICE.
- El petróleo crudo sin departamento de origen ("No diligenciado") queda fuera de los perfiles, pero sí cuenta en el total nacional.

## 7. Referencias auxiliares (`data/ref/`)

- `arancel_es.json`: nombres oficiales en español de capítulos, partidas y subpartidas, extraídos del Arancel de Aduanas (Decreto 1881 de 2021, normograma DIAN) con `scripts/parse_arancel.py`.
- `atlas_products.json`, `atlas_pci.json`, `paises.json`: sectores, PCI y países (M49/ISO) del API público del Atlas (`scripts/fetch_taxonomy.py`, `scripts/fetch_countries.py`). Citar: Growth Lab at Harvard University, *The Atlas of Economic Complexity*.
- `scripts/demo_from_atlas.py`: genera un set de **prueba** con el mismo esquema (solo para desarrollo; se reemplaza al correr el pipeline con los zips del DANE).
