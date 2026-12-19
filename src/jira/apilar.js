// Datos de Jira apilados por issue: .qach/jira/<KEY>.json. Cada corrida terminada actualiza su feature.
import path from 'node:path';
import { leerJson, escribirJson, escribirTexto, leerTexto } from '../util/fs.js';
import { parsearFeature, variantes, regexNombreOutline } from '../gherkin.js';
import { esFalla } from '../allure.js';
import { renderizar, nombreCompacto } from './render.js';
import { generarAllure } from '../reporte.js';
import { nombreDeValor } from '../entorno.js';
import { leerVeredictos } from '../veredictos.js';

// Pasó, pero no en el primer intento. Con el reintento del archivo entero, los que pasaron las dos veces no cuentan.
const recuperado = (r) => !esFalla(r.estado) && r.intentos.some((i) => i !== 'passed');

export const rutaDatos = (repo, key) => path.join(repo.rutas.jira, `${key}.json`);
export const rutaTexto = (repo, key) => path.join(repo.rutas.jira, `${key}.md`);
export const leerDatos = (repo, key) => leerJson(rutaDatos(repo, key), { key, features: {}, orden: [], corridas: [] });

const claveDe = (texto, patron) => {
  const re = new RegExp(`^@?(${patron})$`);
  return texto.map((t) => re.exec(t)?.[1]).find(Boolean) ?? null;
};

// Etiqueta corta de una variante: el valor del parámetro y la palabra que le sigue en el nombre ("30 días").
function etiquetaVariante(plantilla, valores) {
  const partes = [];
  for (const m of plantilla.matchAll(/<([^<>]+)>(\s+[^\s<>]+)?/g)) if (m[1] in valores) partes.push(`${valores[m[1]]}${m[2] ?? ''}`.trim());
  if (partes.length) return partes.join(', ');
  return Object.values(valores)[0] ?? '';
}

// Agrupa los escenarios de un resumen por escenario del feature (los Outline quedan en un solo caso).
export function casosDeFeature(repo, rutaFeature, resumen) {
  const patron = repo.config.jira.patronKey;
  const texto = leerTexto(path.join(repo.raiz, rutaFeature.split(/:(?=\d+$)/)[0]), '');
  const feature = parsearFeature(texto, rutaFeature);
  const resultados = [...resumen.escenarios];
  const casos = [];
  for (const esc of feature.escenarios) {
    const vars = variantes(esc);
    const re = esc.tipo === 'outline' ? regexNombreOutline(esc.nombre) : null;
    const propios = [];
    for (const v of vars) {
      const i = resultados.findIndex((r) => r.nombre === v.nombre || (re && re.test(r.nombre)));
      if (i >= 0) propios.push({ v, r: resultados.splice(i, 1)[0] });
    }
    if (!propios.length) continue;
    const fallidos = propios.filter((p) => esFalla(p.r.estado));
    casos.push({
      clave: esc.nombre,
      caso: claveDe(esc.tags, patron),
      escenario: esc.nombre,
      variantes: esc.tipo === 'outline' ? propios.map((p) => etiquetaVariante(esc.nombre, p.v.valores)) : [],
      valores: propios.map((p) => p.v.valores),
      resultado: fallidos.length ? 'falla' : 'ok',
      intentos: Math.max(...propios.map((p) => p.r.intentos.length)),
      conReintento: propios.filter((p) => recuperado(p.r)).map((p) => (esc.tipo === 'outline' ? etiquetaVariante(esc.nombre, p.v.valores) : '')),
      fallidos: fallidos.map((p) => ({ nombre: p.r.nombre, variante: esc.tipo === 'outline' ? etiquetaVariante(esc.nombre, p.v.valores) : '', causa: p.r.causa, mensaje: p.r.mensaje })),
      usuarios: propios.filter((p) => p.r.usuario).map((p) => ({ variante: esc.tipo === 'outline' ? etiquetaVariante(esc.nombre, p.v.valores) : '', texto: p.r.usuario })),
    });
  }
  // Resultados que no se pudieron mapear al archivo (por ejemplo importados de otra versión del feature)
  for (const r of resultados) {
    casos.push({
      clave: r.nombre,
      caso: claveDe(r.etiquetas ?? [], patron),
      escenario: r.nombre,
      variantes: [],
      valores: [],
      resultado: esFalla(r.estado) ? 'falla' : 'ok',
      intentos: r.intentos.length,
      conReintento: recuperado(r) ? [''] : [],
      fallidos: esFalla(r.estado) ? [{ nombre: r.nombre, variante: '', causa: r.causa, mensaje: r.mensaje }] : [],
      usuarios: r.usuario ? [{ variante: '', texto: r.usuario }] : [],
    });
  }
  return { feature, casos };
}

export function apilarResumen(repo, key, resumen, extra = {}) {
  const datos = leerDatos(repo, key);
  if (datos.corridas.includes(resumen.run)) return datos;
  const { feature, casos } = casosDeFeature(repo, resumen.feature, resumen);
  const previo = datos.features[resumen.feature];
  const fecha = resumen.fin ?? new Date().toISOString();
  for (const c of casos) {
    const anterior = previo?.casos.find((x) => x.clave === c.clave);
    c.historial = [...(anterior?.historial ?? []), { fecha, resultado: c.resultado }].slice(-3);
    c.nombreCompacto = nombreCompacto(c.escenario, c.valores);
  }
  // Casos que no se volvieron a correr en esta corrida (por ejemplo, corrida de un solo escenario): se conservan
  const conservados = (previo?.casos ?? []).filter((x) => !casos.some((c) => c.clave === x.clave));
  const todos = [...casos, ...conservados];
  datos.features[resumen.feature] = {
    ruta: resumen.feature,
    nombre: feature.nombre || path.basename(resumen.feature),
    keyFeature: claveDe(feature.tags, repo.config.jira.patronKey),
    app: resumen.appNombre ?? nombreDeValor(repo, resumen.app) ?? resumen.app,
    target: resumen.target,
    fecha,
    builds: resumen.buildUrl ? [resumen.buildUrl] : extra.build ? [extra.build] : [],
    // La etiqueta interna de qach no es un build de BrowserStack: solo se muestra el nombre que pasó el usuario al importar.
    buildNombre: extra.buildNombre ?? (resumen.importada ? resumen.build : null) ?? null,
    run: resumen.run,
    lote: resumen.lote,
    casos: todos,
    tituloRenderizado: previo?.tituloRenderizado ?? null,
    titulos: previo?.titulos ?? [],
  };
  if (!datos.orden.includes(resumen.feature)) datos.orden.push(resumen.feature);
  datos.corridas = [...datos.corridas, resumen.run].slice(-500);
  escribirJson(rutaDatos(repo, key), datos);
  return datos;
}

// Veredictos de la última corrida de cada feature, por "run|escenario".
export function veredictosDe(repo, datos) {
  const veredictos = {};
  for (const f of Object.values(datos.features)) {
    for (const [nombre, v] of Object.entries(leerVeredictos(repo, f.lote, f.run))) veredictos[`${f.run}|${nombre}`] = v;
  }
  return veredictos;
}

export function regenerarTexto(repo, key) {
  const datos = leerDatos(repo, key);
  const titulos = leerJson(repo.rutas.titulos, {});
  const { texto, titulosUsados } = renderizar(datos, { titulos, ambiente: repo.config.jira.ambiente, veredictos: veredictosDe(repo, datos) });
  // Guardamos todos los títulos con que se publicó cada feature: la fusión los reconoce aunque cambie la traducción.
  for (const [ruta, titulo] of Object.entries(titulosUsados)) {
    const f = datos.features[ruta];
    if (!f) continue;
    f.tituloRenderizado = titulo;
    f.titulos = [...new Set([...(f.titulos ?? []), titulo])].slice(-10);
  }
  escribirJson(rutaDatos(repo, key), datos);
  escribirTexto(rutaTexto(repo, key), texto);
  return { datos, texto };
}

export async function actualizarJiraConCorrida(repo, key, resumen) {
  apilarResumen(repo, key, resumen);
  return regenerarTexto(repo, key);
}

// Allure de un solo archivo para el issue: combina la última corrida de cada feature.
export function generarAllureIssue(repo, key) {
  const datos = leerDatos(repo, key);
  const dirs = Object.values(datos.features).map((f) => path.join(repo.rutas.runs, f.lote ?? '', f.run ?? '', 'allure-results'));
  return generarAllure(repo, dirs, path.join(repo.rutas.jira, `${key}_allure.html`));
}
